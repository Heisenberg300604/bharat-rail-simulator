// Other trains on the DOWN main (running towards New Delhi, i.e. towards lower
// route distance). Kinematic "AI drivers": accelerate to the line speed, obey
// the same speed restrictions as the player (over the whole train length),
// brake in time for lower limits ahead, stop at their platform — and, when the
// def lists `halts` ([{ front, dwell }]), call at intermediate stations on the
// down-side platform first, wait `dwell` seconds, then carry on.
// MT2: a def may set `dir: 1` to run UP (towards higher s, front = the highest-s end) — the extra
// slow lines use both directions. `appear: 'start'` puts it on the line at `departAt` wherever the
// player is (for a train already running when the journey begins, far ahead); `vanish: true` takes an
// arrived train off the line once the player is over 2.5 km away (state 'gone').
// Pure logic — unit-tested in simulation.test.js.
import { speedLimitFor } from './trainSimulation.js';

const ACCEL = 0.35; // m/s²
const BRAKE = 0.6; // m/s² (actual)
const PLAN = 0.42; // m/s² (planning — less than actual, so they always make it)

export function createAiTrains(defs, lengthOf) {
  return defs.map((def) => ({
    ...def,
    priority: def.priority ?? 'regular',
    length: lengthOf(def),
    state: 'waiting', // waiting → running → arrived
    front: def.startFront, // leading end (lowest s for dir -1, highest s for dir +1)
    speed: 0,
    hornSounded: false,
    dir: def.dir === 1 ? 1 : -1,
    halts: (def.dir === 1
      ? (def.halts ?? []).filter((h) => h.front < def.stopFront && h.front > def.startFront).sort((a, b) => a.front - b.front)
      : (def.halts ?? []).filter((h) => h.front > def.stopFront && h.front < def.startFront).sort((a, b) => b.front - a.front)),
    haltIndex: 0,
    dwellLeft: 0, // > 0 while standing at an intermediate halt
  }));
}

/**
 * Create an UP-direction AI Express train that starts behind the player on
 * routes with at least one intermediate passing/loop station so automatic
 * dispatch can hold the player to let the express overtake.
 */
export function createExpressOvertakeDef(route) {
  if (!route?.double || !route?.stations || route.stations.length < 3 || route.length < 6000) return null;
  const hasLoop = route.stations.slice(1, -1).some((st) => (st.layout?.tracks?.length ?? 0) > 0);
  if (!hasLoop) return null;
  return {
    id: 'ai-express-overtake',
    name: 'Rajdhani Express',
    dir: 1,
    priority: 'express',
    loco: 'wap7',
    type: 'lhb',
    livery: 'rajdhani',
    coaches: 8,
    maxKmh: 130,
    departAt: 20,
    startFront: Math.max(250, (route.journey?.startDistance ?? 300) - 900),
    stopFront: route.journey?.bufferStop ?? route.length - 100,
    halts: [],
  };
}

/**
 * @param trains  from createAiTrains (mutated)
 * @param dt      seconds
 * @param t       seconds since the journey started
 * @param ctx     { limits, playerFront }
 */
export function stepAiTrains(trains, dt, t, { limits, playerFront, playerLength = 0, playerOnMain = true }) {
  const playerRear = playerFront - playerLength;
  for (const tr of trains) {
    const dir = tr.dir === 1 ? 1 : -1;
    if (tr.state === 'waiting') {
      if (tr.priority === 'express' && dir === 1) {
        // Only spawn once the player's rear is well clear of the express starting position.
        if (t >= tr.departAt && playerRear > tr.startFront + 350) tr.state = 'running';
        continue;
      }
      // Only appear while the player is far away (out of sight), or at once when asked to
      // (still never spawn directly on top of the player on the UP main).
      const overlapsPlayer = dir > 0 && tr.startFront >= playerRear - 50 && tr.startFront - tr.length <= playerFront + 50;
      const away = dir < 0 ? playerFront < tr.startFront - 2500 : Math.abs(playerFront - tr.startFront) > 2500;
      if (t >= tr.departAt && !overlapsPlayer && (away || tr.appear === 'start')) tr.state = 'running';
      continue;
    }
    if (tr.state === 'arrived' && tr.vanish && Math.abs(playerFront - tr.front) > 2500) tr.state = 'gone';
    if (tr.state !== 'running') continue;
    if (dir === 1 && tr.priority === 'express') {
      const rear = tr.front - tr.length;
      let target = Math.min(tr.maxKmh, speedLimitFor(limits, rear, tr.front)) / 3.6;
      const toStop = tr.stopFront - tr.front;
      target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, toStop)) + (toStop > 1 ? 0.3 : 0));
      // Keep safe headway behind the player if they are still on the UP main.
      if (playerOnMain && playerRear > tr.front && playerRear - tr.front < 1800) {
        target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, playerRear - tr.front - 140)));
      }
      if (tr.speed < target) tr.speed = Math.min(target, tr.speed + ACCEL * dt);
      else tr.speed = Math.max(target, tr.speed - BRAKE * dt);
      tr.front += tr.speed * dt;
      if (toStop < 0.6 && tr.speed < 0.35) {
        tr.speed = 0;
        tr.front = tr.stopFront;
        tr.state = 'arrived';
      }
      continue;
    }
    if (tr.dwellLeft > 0) {
      // standing at a halt (state stays 'running': it still occupies the line)
      tr.speed = 0;
      tr.dwellLeft -= dt;
      if (tr.dwellLeft <= 0) {
        tr.dwellLeft = 0;
        tr.haltIndex++;
      }
      continue;
    }
    const halts = tr.halts ?? [];
    while (tr.haltIndex < halts.length && dir * (tr.front - halts[tr.haltIndex].front) > 1) tr.haltIndex++; // already past it
    const halt = halts[tr.haltIndex];
    const stopAt = halt ? halt.front : tr.stopFront;

    const lo = dir < 0 ? tr.front : tr.front - tr.length;
    let target = Math.min(tr.maxKmh, speedLimitFor(limits, lo, lo + tr.length)) / 3.6;
    // lower restrictions ahead (ahead = lower s going down, higher s going up)
    for (const l of limits) {
      const d = dir < 0 ? tr.front - l.to : l.from - tr.front;
      if (d >= 0 && l.kmh / 3.6 < target) target = Math.min(target, Math.sqrt((l.kmh / 3.6) ** 2 + 2 * PLAN * d));
    }
    // stop at the platform (or the signal at the end of the line)
    const toStop = dir * (stopAt - tr.front);
    target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, toStop)) + (toStop > 1 ? 0.3 : 0));

    // block separation: never run into an AI train ahead on the same line
    for (const other of trains) {
      // (the down main only: trains on the extra lines, `line` set, are spaced by their timetable as on the web)
      if (dir > 0 || tr.line != null || other === tr || other.dir === 1 || other.state === 'waiting' || other.state === 'gone') continue;
      if (other.front < tr.front) {
        const gap = tr.front - (other.front + other.length);
        if (gap < 1800) {
          target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, gap - 140)));
        }
      }
    }

    if (tr.speed < target) tr.speed = Math.min(target, tr.speed + ACCEL * dt);
    else tr.speed = Math.max(target, tr.speed - BRAKE * dt);
    tr.front += dir * tr.speed * dt;

    if (toStop < 0.6 && tr.speed < 0.35) {
      tr.speed = 0;
      tr.front = stopAt;
      if (halt) tr.dwellLeft = halt.dwell ?? 30;
      else tr.state = 'arrived';
    }
  }
  return trains;
}

/** Route-distance span [min, max] occupied by a train that is on the track. */
/**
 * MT3: an extra line shares its main line beyond its turnouts (world/trackLayout.js: offset smoothsteps
 * from the main over EXTRA_LINE.fan = 260 m). The tracks are clear of each other once 2.5 m apart,
 * about 0.64 × 260 m inside each end of the diverged span (the fouling point).
 */
export const EXTRA_FOUL_M = 170;

/**
 * The part of a train on an extra line that still stands on its main line (before the fouling point
 * where the line leaves, or after the one where it rejoins), as [sMin, sMax], or null.
 * `line` = { from, to } (the fully diverged span). Signals on that main treat this part as occupying.
 */
export function mainSpan(tr, line, out = [0, 0]) {
  const sp = aiSpan(tr);
  if (!sp) return null;
  const a = line.from - EXTRA_FOUL_M; // leaves the main here
  const b = line.to + EXTRA_FOUL_M; // back on the main from here
  if (sp[0] < a) {
    out[0] = sp[0];
    out[1] = Math.min(sp[1], a);
    return out;
  }
  if (sp[1] > b) {
    out[0] = Math.max(sp[0], b);
    out[1] = sp[1];
    return out;
  }
  return null;
}

export function aiSpan(tr) {
  if (tr.state === 'waiting' || tr.state === 'gone') return null;
  return tr.dir === 1 ? [tr.front - tr.length, tr.front] : [tr.front, tr.front + tr.length];
}
