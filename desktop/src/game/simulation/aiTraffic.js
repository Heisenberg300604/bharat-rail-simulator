// Other trains on the DOWN main (running towards New Delhi, i.e. towards lower
// route distance). Kinematic "AI drivers": accelerate to the line speed, obey
// the same speed restrictions as the player (over the whole train length),
// brake in time for lower limits ahead, stop at their platform — and, when the
// def lists `halts` ([{ front, dwell }]), call at intermediate stations on the
// down-side platform first, wait `dwell` seconds, then carry on.
// Pure logic — unit-tested in simulation.test.js.
import { speedLimitFor } from './trainSimulation.js';

const ACCEL = 0.35; // m/s²
const BRAKE = 0.6; // m/s² (actual)
const PLAN = 0.42; // m/s² (planning — less than actual, so they always make it)

export function createAiTrains(defs, lengthOf) {
  return defs.map((def) => ({
    ...def,
    dir: def.dir === 1 ? 1 : -1,
    priority: def.priority ?? 'regular',
    length: lengthOf(def),
    state: 'waiting', // waiting → running → arrived
    front: def.startFront, // leading end (lowest s for dir -1, highest s for dir +1)
    speed: 0,
    hornSounded: false,
    halts: (def.halts ?? []).filter((h) => h.front > def.stopFront && h.front < def.startFront).sort((a, b) => b.front - a.front),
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
  if (!route?.stations || route.stations.length < 3 || route.length < 6000) return null;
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
export function stepAiTrains(trains, dt, t, { limits, playerFront }) {
  for (const tr of trains) {
    const dir = tr.dir === 1 ? 1 : -1;
    if (tr.state === 'waiting') {
      if (dir === 1) {
        if (t >= tr.departAt && playerFront > tr.startFront + 350) tr.state = 'running';
      } else {
        // Only appear at Ghaziabad while the player is far away (out of sight).
        if (t >= tr.departAt && playerFront < tr.startFront - 2500) tr.state = 'running';
      }
      continue;
    }
    if (tr.state !== 'running') continue;
    if (dir === 1) {
      const rear = tr.front - tr.length;
      let target = Math.min(tr.maxKmh, speedLimitFor(limits, rear, tr.front)) / 3.6;
      const toStop = tr.stopFront - tr.front;
      target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, toStop)) + (toStop > 1 ? 0.3 : 0));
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
    while (tr.haltIndex < halts.length && tr.front < halts[tr.haltIndex].front - 1) tr.haltIndex++; // already past it
    const halt = halts[tr.haltIndex];
    const stopAt = halt ? halt.front : tr.stopFront;

    const rear = tr.front + tr.length;
    let target = Math.min(tr.maxKmh, speedLimitFor(limits, tr.front, rear)) / 3.6;
    // lower restrictions ahead (ahead = lower s for this direction)
    for (const l of limits) {
      if (l.to <= tr.front && l.kmh / 3.6 < target) {
        const d = tr.front - l.to;
        target = Math.min(target, Math.sqrt((l.kmh / 3.6) ** 2 + 2 * PLAN * d));
      }
    }
    // stop at the platform
    const toStop = tr.front - stopAt;
    target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, toStop)) + (toStop > 1 ? 0.3 : 0));

    // block separation: never run into an AI train ahead on the same line
    for (const other of trains) {
      if (other === tr || other.state === 'waiting') continue;
      if (other.front < tr.front) {
        const gap = tr.front - (other.front + other.length);
        if (gap < 1800) {
          target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, gap - 140)));
        }
      }
    }

    if (tr.speed < target) tr.speed = Math.min(target, tr.speed + ACCEL * dt);
    else tr.speed = Math.max(target, tr.speed - BRAKE * dt);
    tr.front -= tr.speed * dt;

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
export function aiSpan(tr) {
  if (tr.state === 'waiting') return null;
  return tr.dir === 1 ? [tr.front - tr.length, tr.front] : [tr.front, tr.front + tr.length];
}
