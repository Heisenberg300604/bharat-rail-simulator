// Kavach — Indian Railways' automatic train protection (TCAS), simplified.
// Pure logic, unit-tested in kavach.test.js.
//
// Source for the numbers: RDSO/SPN/196 (Kavach specification), Annexure A2
// "Onboard Kavach configurable parameters" (Amdt-3, 2024), defaults:
//   warning at 2 km/h over the permitted speed, then brake intervention;
//   normal service brake margin 5, full service 3, emergency 2 km/h (the
//   annexure lists each "beyond permitted speed"; we stack them as escalation
//   steps: +5 service, +8 full service, +10 emergency); 80 m overlap past the
//   end of authority; TRIP (emergency) 30 m past it.
// Annexure B (driver display): speed dial green within limits, orange when
// overspeeding, red while Kavach brakes; target distance bar up to 2,000 m.
//
// What Kavach supervises here: the line speed, lower restrictions ahead, and
// the end of movement authority = the first signal at danger ahead.
//
// Speed limits use the game's own margins (owner's rule, 2026-12-10; not the
// RDSO defaults): more than 5 km/h over the limit warns the driver; more than
// 10 km/h over, Kavach takes the throttle back to 0 and applies a service brake
// until the train is down to the limit (full service if it still gains past +15,
// e.g. down a ghat). The end of authority keeps the tight RDSO ladder above, so
// the train still stops before a red signal.

export const KAVACH = {
  // speed limits (line speed, restrictions ahead)
  limitWarnOver: 5,
  limitBrakeOver: 10,
  limitFullOver: 15,
  limitWarnClear: 3, // a warning clears only below +3, so hovering at +5 doesn't flicker the buzzer
  // end of authority (signal at danger, buffer stop): RDSO/SPN/196 defaults
  warnOver: 2,
  serviceOver: 5,
  fullOver: 8,
  emergencyOver: 10,
  tripPast: 30,
  planDecel: 0.45, // m/s² used for the braking curve (below the train's full service)
  reactionS: 6, // 2 s warning + 4 s driver reaction before the curve bites
  range: 2000, // metres the display looks ahead
};

export function createKavach() {
  return { state: 'normal', permittedKmh: Infinity, target: null, interventions: 0, brakeDemand: 0, throttleOff: false, emergency: false, tripped: false };
}

/** Permitted speed (km/h) now, given a target `distance` m ahead with speed `vTkmh`. */
export function curveSpeed(distance, vTkmh, speedMps, k = KAVACH) {
  const d = Math.max(0, distance - speedMps * k.reactionS);
  return Math.sqrt((vTkmh / 3.6) ** 2 + 2 * k.planDecel * d) * 3.6;
}

/**
 * ctx: { speedMps, front, lineLimitKmh, limitsAhead: [{ distance, kmh, label }],
 *        redAhead: { distance, name } | null (first signal at danger ahead),
 *        passedRedBy: metres past a red signal (0 if none) }
 * Sets k.brakeDemand (0…1 A9-equivalent), k.throttleOff (take the TE/BE lever back to 0),
 * k.emergency, k.state, k.permittedKmh, k.target.
 * Returns 'intervene' | 'trip' | 'warn' when that starts this step, else null.
 */
export function updateKavach(k, ctx, cfg = KAVACH) {
  const v = ctx.speedMps * 3.6;
  // permitted speed from the speed limits, and from the end of authority, kept apart:
  // each has its own margins (see the top of this file)
  let limitPermitted = ctx.lineLimitKmh;
  let eoaPermitted = Infinity;
  let target = null;
  const consider = (distance, kmh, label, name) => {
    if (distance > cfg.range || distance < 0 || kmh >= ctx.lineLimitKmh) return; // only lower targets matter
    const p = curveSpeed(distance, kmh, ctx.speedMps, cfg);
    if (!target || kmh < target.kmh || p < Math.min(limitPermitted, eoaPermitted)) target = { distance, kmh, label, name };
    if (label === 'EoA') eoaPermitted = Math.min(eoaPermitted, Math.max(kmh, p));
    else limitPermitted = Math.min(limitPermitted, Math.max(kmh, p));
  };
  for (const l of ctx.limitsAhead ?? []) consider(l.distance, l.kmh, 'PSR', l.label);
  if (ctx.redAhead) consider(ctx.redAhead.distance, 0, 'EoA', ctx.redAhead.name);
  const permitted = Math.min(limitPermitted, eoaPermitted);
  k.permittedKmh = permitted;
  k.target = target;

  const prev = k.state;
  let event = null;
  if ((ctx.passedRedBy ?? 0) > cfg.tripPast) {
    if (!k.tripped) event = 'trip';
    k.tripped = true;
  }
  if (k.tripped) {
    k.state = 'trip';
    k.emergency = true;
    k.brakeDemand = 1;
    k.throttleOff = true;
    return event;
  }
  const LEVELS = ['normal', 'warning', 'service', 'full', 'emergency'];
  // speed limits: warn past +5, service brake past +10, full service past +15 (never emergency)
  const overLimit = v - limitPermitted;
  const limitLevel = overLimit > cfg.limitFullOver ? 3 : overLimit > cfg.limitBrakeOver ? 2 : overLimit > cfg.limitWarnOver ? 1 : 0;
  // end of authority: the RDSO ladder, up to emergency
  const overEoa = v - eoaPermitted;
  const eoaLevel = overEoa > cfg.emergencyOver ? 4 : overEoa > cfg.fullOver ? 3 : overEoa > cfg.serviceOver ? 2 : overEoa > cfg.warnOver ? 1 : 0;
  let level = Math.max(limitLevel, eoaLevel);
  const prevLevel = LEVELS.indexOf(prev);
  if (prevLevel === 1 && level === 0 && overLimit > cfg.limitWarnClear) level = 1;
  // once braking, Kavach holds the brake (and the throttle at 0) until the speed is back at the permitted speed
  if (prevLevel >= 2 && v - permitted > 0) level = Math.max(level, prevLevel);
  const next = LEVELS[level];
  k.state = next;
  k.emergency = level === 4;
  k.brakeDemand = level === 2 ? 0.45 : level >= 3 ? 1 : 0;
  k.throttleOff = level >= 2;
  if (level >= 2 && prevLevel < 2) {
    k.interventions++;
    event = 'intervene';
  } else if (level === 1 && prevLevel === 0) event = 'warn';
  return event;
}
