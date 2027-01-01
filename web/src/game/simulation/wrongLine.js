// FB12: temporary single-line working on a double line ("wrong-line working"). Pure: no Three.js / React; tested with node --test.
//
// Owner's choices (2026-12-25): its own Incidents choice "Wrong-line working" (Off, Occasional and Always unchanged); the player is
// the FIRST train, so at most 25 km/h on the wrong line; a failed train blocks the up line; the player switches the flasher on.
//
// Rules (docs/FEEDBACK_PLAN_2026-12.md §3.6). GR 6.02 / 6.03(3)(g): trains run under special instructions, temporary single-line
// working on double lines; GR 9.13: in automatic territory only in the set direction unless special instructions allow otherwise.
// The working itself comes from a zonal Subsidiary Rule S.R. 6.02(iv) read on a crew-lobby staff blog (SECONDARY; the zone is not
// named on the page, the blog looks South Western Railway's; other zones differ):
// - between the two nearest stations with an up/down crossover each side of the obstruction;
// - the Station Master issues authority T/D 602 and a caution order (line to run on, km of the obstruction, speed);
// - departure signals for the wrong line stay at ON: the train is piloted out on T/511 once the points are secured;
// - the first train runs at most 25 km/h, later ones at booked speed; the loco pilot switches the flasher light on;
// - at the far station it stops at the first stop signal of the right line or the last stop signal of the wrong line, whichever
//   comes first, and is piloted in on written authority.
// GAME ASSUMPTIONS: the section chosen (the shortest with room for both crossovers and the failed train), where the crossovers
// lie, the 45 s for the pilot to come, that "Line Clear" is simply "no down train in the section", and how the flasher looks.

import { crossoverAvoid } from './reception.js';

export const WRONG_LINE = {
  kmh: 25, // first train (SR 6.02(iv), secondary)
  xoLength: 130, // a crossover between the mains, as reception.js
  gap: 20, // m clear of other turnouts, level crossings, bridges, tunnels
  pilotWait: 45, // s standing at the far station's home before the pilot has you in (game assumption)
  stopWithin: 450, // m short of the home that counts as standing at it
  failedMargin: 300, // m between the failed train and each crossover / the home
  holdPad: 15, // down trains are held this far short of the far station's down starter
  maxSection: 9000, // m from crossover to crossover
};

const smooth = (a, b, s) => {
  const t = Math.min(1, Math.max(0, (s - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Ranges the wrong-line crossovers keep off: level crossings, bridges, tunnels (reception.js `crossoverAvoid`), the turnouts at
 * both ends of each 3rd/4th line (a crossover between the two mains may lie beside a slow line, not on its turnouts), and any
 * other track joining the mains (`spans`: the reception and departure crossovers, halt loops).
 */
export function wrongLineAvoid(route, { fan = 260, spans = [] } = {}) {
  return [
    ...crossoverAvoid(route),
    ...(route.extraLines ?? []).flatMap((x) => [{ from: x.from - fan, to: x.from + fan }, { from: x.to - fan, to: x.to + fan }]),
    ...spans,
  ];
}

/** First free spot of `len` m at or after `from`, clear of the avoid ranges; null if it would end beyond `limit`. */
function placeSpan(from, len, avoid, limit = Infinity) {
  const G = WRONG_LINE.gap;
  for (let n = 0; n < 50; n++) {
    const to = from + len;
    if (to > limit) return null;
    const hit = avoid.find((a) => a.to > from - G && a.from < to + G);
    if (!hit) return { from, to };
    from = hit.to + G;
  }
  return null;
}

/** Last free spot of `len` m ending at or before `to`, clear of the avoid ranges; null if it would start before `lower`. */
function placeSpanBefore(to, len, avoid, lower = -Infinity) {
  const G = WRONG_LINE.gap;
  for (let n = 0; n < 50; n++) {
    const from = to - len;
    if (from < lower) return null;
    const hit = avoid.find((a) => a.to > from - G && a.from < to + G);
    if (!hit) return { from, to };
    to = hit.from - G;
  }
  return null;
}

/**
 * Where wrong-line working can happen on a double line: one site per section from a station the train stops at (or the origin)
 * to the next station, sorted shortest first.
 * @param o.stations, o.signals  built route
 * @param o.stops        journey stops (stationId) — the train must stand at the first station to be handed the authority
 * @param o.yardSpans    buildRoute yardTrackSpans(route)
 * @param o.avoid        ranges to keep the crossovers off: level crossings, bridges, tunnels, other crossovers, loop and slow-line turnouts
 * @param o.failedLength m, the failed train on the up line
 */
export function wrongLineSites({ double, stations, signals, stops = [], yardSpans = [], avoid = [], failedLength }) {
  if (!double) return [];
  const W = WRONG_LINE;
  const ups = signals.filter((d) => !d.rev).map((d) => d.s).sort((a, b) => a - b);
  const downs = signals.filter((d) => d.rev).map((d) => d.s).sort((a, b) => a - b);
  const stopIds = new Set(stops.map((x) => x.stationId));
  const out = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const A = stations[i];
    const B = stations[i + 1];
    if (i > 0 && !stopIds.has(A.id)) continue;
    const starterA = ups.find((s) => s >= A.platformEnd - 5);
    if (starterA == null) continue;
    const yardEndA = Math.max(A.platformEnd + 60, ...yardSpans.filter((sp) => sp.station === A && sp.fanEnd > A.platformEnd).map((sp) => sp.fanEnd));
    const homeB = [...ups].reverse().find((s) => s < B.platformStart - 5 && s > starterA);
    if (homeB == null) continue;
    const yardStartB = Math.min(B.platformStart - 60, ...yardSpans.filter((sp) => sp.station === B && sp.fanStart < B.platformStart).map((sp) => sp.fanStart));
    const downStarterB = [...downs].reverse().find((s) => s <= B.platformStart + 5);
    const xA = placeSpan(Math.max(yardEndA, starterA) + W.gap, W.xoLength, avoid, homeB - 1000);
    if (!xA) continue;
    if (downStarterB == null) continue;
    // the crossover back beyond the far home (the player stops at the home on the down line, as the rule says); where the home
    // stands inside the yard fan (Ghaziabad), just before the home instead: the player crosses back, then stops at the home
    const limitB = Math.min(yardStartB, downStarterB - 10) - W.gap;
    const xB = placeSpan(homeB + W.gap + 10, W.xoLength, avoid, limitB) ?? placeSpanBefore(Math.min(homeB, limitB) - W.gap, W.xoLength, avoid, xA.to + 2 * W.failedMargin + failedLength);
    if (!xB) continue;
    const outside = xB.to < homeB; // the crossover lies outside the home (game layout)
    if (xB.to - xA.from > W.maxSection) continue;
    const wrongEnd = Math.min(homeB, xB.from); // the player runs on the down line from xA up to here
    const room = wrongEnd - xA.to - 2 * W.failedMargin;
    if (room < failedLength) continue;
    const failedFront = Math.round((xA.to + wrongEnd) / 2 + failedLength / 2); // its loco faces the far station
    out.push({
      fromId: A.id,
      fromName: A.name,
      toId: B.id,
      toName: B.name,
      origin: i === 0,
      xA,
      xB,
      starterA,
      homeB,
      outside,
      downStarterB,
      holdB: downStarterB + W.holdPad,
      failedFront,
      failedRear: failedFront - failedLength,
      length: xB.to - xA.from,
      pilotSignals: ups.filter((s) => s >= A.platformEnd - 5 && s < xA.from), // passed at ON on T/511
      offPath: ups.filter((s) => s >= xA.from && s < wrongEnd), // up-line signals the player runs past on the down line: not the player's
      downRed: downs.filter((s) => s >= xA.from - 50 && s <= downStarterB), // down signals into and in the section: held at ON
    });
  }
  return out.sort((a, b) => a.length - b.length);
}

/** This run's wrong-line working (the shortest site), with its run state; null if the route has no room. */
export function planWrongLine(sites) {
  const s = sites[0];
  if (!s) return null;
  return { ...s, pilotOut: false, pilotIn: false, clear: false, done: false, front: -Infinity, homeWaited: 0, maxOverKmh: 0, wrongM: 0, flasherOffM: 0, spad: false, told: {} };
}

/** The player's path: over the up → down crossover beyond the first station, on the down main, back over the second crossover. */
export function wrongLineOffset(plan, downOffset) {
  const { xA, xB } = plan;
  return (s) => (s < xB.from ? downOffset * smooth(xA.from, xA.to, s) : downOffset * (1 - smooth(xB.from, xB.to, s)));
}

/** The 25 km/h of the first train, from the first crossover until the rear has cleared the second. */
export function wrongLineLimit(plan) {
  return { from: plan.xA.from, to: plan.xB.to, kmh: WRONG_LINE.kmh, reception: true, reason: `Wrong line · T/D 602 · ${plan.fromName} – ${plan.toName}` };
}

/** Where a down train occupies the single-line section (from the first crossover to the far station's down starter). */
export function sectionOccupied(plan, trains) {
  const a = plan.xA.from - 30;
  const b = plan.holdB - 2; // a held train stands at its hold point
  return trains.some((tr) => (tr.dir ?? -1) < 0 && (tr.state === 'running' || tr.state === 'arrived') && tr.front < b && tr.front + tr.length > a);
}

/**
 * Down trains while the block is in force: held short of the far station's down starter, and none appears inside the section.
 * Mutates the trains (holdFront, departAt); call every physics step before stepAiTrains.
 */
export function holdDownTrains(plan, trains, t) {
  for (const tr of trains) {
    if ((tr.dir ?? -1) >= 0) continue;
    if (plan.clear) {
      if (tr.holdFront === plan.holdB) tr.holdFront = null;
      continue;
    }
    if (tr.state === 'waiting' && tr.startFront < plan.holdB && tr.startFront + tr.length > plan.xA.from - 30) tr.departAt = Math.max(tr.departAt ?? 0, t + 1);
    if (tr.front >= plan.holdB - 1) tr.holdFront = plan.holdB;
    else if (tr.holdFront === plan.holdB) tr.holdFront = null;
  }
}

/**
 * One physics step of the working.
 * @param p { front, rear, speed (m/s), dt, rightAway (the guard's right-away at the first station has been given),
 *            occupied (sectionOccupied), flasher (bool) }
 * @returns events: 'waitLineClear' | 'pilotOut' | 'flasherOff' | 'pilotIn' | 'clear' (back on the up line: the down trains
 *          are released) | 'done' (clear and piloted in at the far home)
 */
export function stepWrongLine(plan, { front, rear, speed, dt, rightAway, occupied, flasher }) {
  const ev = [];
  if (!plan || plan.done) return ev;
  plan.front = front;
  const once = (k) => {
    if (plan.told[k]) return;
    plan.told[k] = true;
    ev.push(k);
  };
  if (!plan.pilotOut && rightAway) {
    if (occupied) once('waitLineClear');
    else {
      plan.pilotOut = true;
      ev.push('pilotOut');
    }
  }
  if (front > plan.xA.from && rear < plan.xB.to) {
    plan.maxOverKmh = Math.max(plan.maxOverKmh, speed * 3.6 - WRONG_LINE.kmh);
    plan.wrongM += speed * dt;
    if (!flasher) {
      plan.flasherOffM += speed * dt;
      if (front > plan.xA.to) once('flasherOff');
    }
  }
  if (plan.pilotOut && !plan.pilotIn) {
    const d = plan.homeB - front;
    if (d > 0 && d < WRONG_LINE.stopWithin && speed < 0.1) plan.homeWaited += dt;
    if (plan.homeWaited >= WRONG_LINE.pilotWait) {
      plan.pilotIn = true;
      ev.push('pilotIn');
    }
  }
  if (!plan.clear && rear > plan.xB.to + 5) {
    plan.clear = true;
    ev.push('clear');
  }
  if (plan.clear && plan.pilotIn) {
    plan.done = true;
    ev.push('done');
  }
  return ev;
}

/** Spans for updateSignalling `aheadSpans`: the first station's departure signals and the far home stay at ON while in force. */
export function wrongLineHoldSpans(plan) {
  if (!plan) return [];
  const out = [];
  if (!plan.clear) for (const s of plan.pilotSignals) if (plan.front < s + 50) out.push([s + 0.5, s + 1]);
  if (plan.front < plan.homeB + 50) out.push([plan.homeB + 0.5, plan.homeB + 1]); // passed at ON with the pilot
  return out;
}

/** Down signals held at ON while the down line is used for the single-line working. */
export function wrongLineDownRed(plan) {
  return plan && !plan.clear ? plan.downRed : [];
}

/** For the run card. */
export function summarizeWrongLine(plan) {
  if (!plan) return null;
  const over = plan.maxOverKmh;
  const flasherOk = plan.wrongM > 0 && plan.flasherOffM < 30;
  const notes = [];
  if (!plan.done) notes.push('not completed');
  notes.push(over > 1 ? `25 km/h exceeded by ${Math.round(over)} km/h` : '25 km/h kept');
  notes.push(flasherOk ? 'flasher on' : 'flasher not on');
  return { kind: 'wrongLine', title: `Wrong-line working · ${plan.fromName} – ${plan.toName} (T/D 602)`, ok: plan.done && over <= 1 && flasherOk && !plan.spad, note: notes.join(', ') };
}
