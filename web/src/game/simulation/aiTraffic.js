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
// FB3 (`ctx.follow`, set only when the traffic setting is above 'light'): every train keeps FOLLOW_GAP_M behind the rear
// of the train ahead on its line and waits to appear until its start is clear, and an arrived train leaves the line once
// the player is far away. A def with `off: true` (a planned train outside this run's traffic level) never runs.
// Pure logic — unit-tested in simulation.test.js and trafficGraph.test.js.
import { speedLimitFor } from './trainSimulation.js';
import { FOLLOW_GAP_M, MEET } from './trafficGraph.js';

const ACCEL = 0.35; // m/s²
const BRAKE = 0.6; // m/s² (actual)
const PLAN = 0.42; // m/s² (planning — less than actual, so they always make it)

export function createAiTrains(defs, lengthOf) {
  return defs.map((def) => ({
    ...def,
    length: lengthOf(def),
    state: def.off ? 'off' : 'waiting', // waiting → running → arrived (→ gone); 'off' = not in this run
    front: def.startFront, // leading end (lowest route distance, since it runs towards s = 0)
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
 * @param trains  from createAiTrains (mutated)
 * @param dt      seconds
 * @param t       seconds since the journey started
 * @param ctx     { limits, playerFront, follow, dwellAt } (dwellAt: station id where the player is standing, FB4)
 */
export function stepAiTrains(trains, dt, t, { limits, playerFront, follow = false, dwellAt = null, holdAt = null }) {
  for (const tr of trains) {
    const dir = tr.dir ?? -1;
    if (tr.state === 'waiting') {
      // Only appear while the player is far away (out of sight), or at once when asked to.
      const away = dir < 0 ? playerFront < tr.startFront - 2500 : Math.abs(playerFront - tr.startFront) > 2500;
      if (tr.meet) {
        // FB4: appears standing at its halt, out of sight and not too early (or at the start of the run)
        const soon = tr.startFront - playerFront <= MEET.appearM + MEET.leadM; // claims its platform early (MEET.leadM)
        if (soon && (away || t <= 0) && playerFront < tr.startFront - 60 && !startBlocked(trains, tr) && !approachBlocked(trains, tr)) {
          tr.state = 'running';
          tr.standing = true;
        }
        continue;
      }
      if (t >= tr.departAt && (away || tr.appear === 'start') && !(follow && (startBlocked(trains, tr) || meetPending(trains, tr, playerFront)))) {
        tr.state = 'running';
        if (tr.startKmh) tr.speed = tr.startKmh / 3.6; // FB8: the express appears already at speed
      }
      continue;
    }
    if (tr.state === 'arrived' && (tr.vanish || follow) && Math.abs(playerFront - tr.front) > 2500) tr.state = 'gone';
    if (tr.state !== 'running') continue;
    if (tr.standing) {
      // FB4: at the platform until a while after the player has stopped here (or the deadline)
      tr.speed = 0;
      if (tr.leaveIn == null && dwellAt === tr.meet.station) tr.leaveIn = tr.meet.leaveAfter;
      if (tr.meet.approach && tr.startFront - playerFront <= tr.meet.approach) tr.leaveIn = 0; // destination: pulls out as the player runs in
      if (tr.leaveIn != null) tr.leaveIn -= dt;
      if ((tr.leaveIn != null && tr.leaveIn <= 0) || t >= tr.meet.latestAt) tr.standing = false;
      else continue;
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
    // FB8 `passThrough`: runs on at speed and leaves the world at stopFront (out of sight ahead) instead of stopping
    if (tr.passThrough && !halt) {
      if (toStop <= 0) {
        tr.state = 'gone';
        tr.speed = 0;
        continue;
      }
    } else target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, toStop)) + (toStop > 1 ? 0.3 : 0));
    // FB3: stay FOLLOW_GAP_M behind the train ahead
    if (follow) {
      const gap = gapAhead(trains, tr);
      if (gap < Infinity) target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, gap - FOLLOW_GAP_M)));
    }
    // FB7: the player's route is set across this line (a departure crossover): down trains stop short of `holdAt`
    if (holdAt != null && dir < 0 && tr.front > holdAt) {
      target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, tr.front - holdAt - 5)));
    }
    // FB11: this train is held short of its own point (a single-line crossing: in the loop, or at its home signal)
    if (tr.holdFront != null) {
      const d = dir < 0 ? tr.front - tr.holdFront : tr.holdFront - tr.front;
      target = Math.min(target, Math.sqrt(2 * PLAN * Math.max(0, d)));
    }

    if (tr.speed < target) tr.speed = Math.min(target, tr.speed + ACCEL * dt);
    else tr.speed = Math.max(target, tr.speed - BRAKE * dt);
    tr.front += dir * tr.speed * dt;

    if (toStop < 0.5 && tr.speed < 0.3) {
      tr.speed = 0;
      if (halt) tr.dwellLeft = halt.dwell ?? 30;
      else tr.state = 'arrived';
    }
  }
  return trains;
}

const onLine = (tr) => tr.state === 'running' || tr.state === 'arrived';

/** FB3: metres from this train's front to the rear of the nearest train ahead on the same line and direction (Infinity if none). */
export function gapAhead(trains, tr) {
  const dir = tr.dir ?? -1;
  let best = Infinity;
  for (const o of trains) {
    if (o === tr || !onLine(o) || (o.dir ?? -1) !== dir) continue;
    const gap = dir < 0 ? tr.front - (o.front + o.length) : o.front - o.length - tr.front;
    const ahead = dir < 0 ? o.front < tr.front : o.front > tr.front;
    if (ahead && gap < best) best = Math.max(0, gap);
  }
  return best;
}

/**
 * FB4: would a train appearing standing at `tr.startFront` leave a train already coming up behind it on the same line
 * too little room to stop FOLLOW_GAP_M short of its rear (its planning stopping distance + 50 m)?
 */
export function approachBlocked(trains, tr) {
  const dir = tr.dir ?? -1;
  const rear = dir < 0 ? tr.startFront + tr.length : tr.startFront - tr.length;
  for (const o of trains) {
    if (o === tr || o.state !== 'running' || (o.dir ?? -1) !== dir) continue;
    const behind = dir < 0 ? o.front - rear : rear - o.front;
    if (behind >= 0 && behind < FOLLOW_GAP_M + (o.speed * o.speed) / (2 * PLAN) + 50) return true;
  }
  return false;
}

/**
 * FB4: is a meet train waiting for its moment (player 2.5–4.5 km off) at a platform this train would start behind?
 * Then this train holds back, so the meet's platform is clear when it appears.
 */
export function meetPending(trains, tr, playerFront) {
  const dir = tr.dir ?? -1;
  for (const o of trains) {
    if (o === tr || !o.meet || o.state !== 'waiting' || (o.dir ?? -1) !== dir) continue;
    const toPlayer = dir < 0 ? o.startFront - playerFront : playerFront - o.startFront;
    if (toPlayer > 2500 && toPlayer <= MEET.appearM + MEET.holdM + 300 && (dir < 0 ? tr.startFront >= o.startFront : tr.startFront <= o.startFront)) return true;
  }
  return false;
}

/** FB3: would a waiting train appear on top of (or too close to) a train already on its line? */
export function startBlocked(trains, tr) {
  const dir = tr.dir ?? -1;
  const lo = (dir < 0 ? tr.startFront : tr.startFront - tr.length) - FOLLOW_GAP_M;
  const hi = (dir < 0 ? tr.startFront + tr.length : tr.startFront) + FOLLOW_GAP_M;
  for (const o of trains) {
    if (o === tr || !onLine(o) || (o.dir ?? -1) !== dir) continue;
    const oLo = dir < 0 ? o.front : o.front - o.length;
    if (oLo < hi && oLo + o.length > lo) return true;
  }
  return false;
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
  if (tr.state === 'waiting' || tr.state === 'gone' || tr.state === 'off') return null; // 'off': not in this run (FB4, FB8)
  return tr.dir === 1 ? [tr.front - tr.length, tr.front] : [tr.front, tr.front + tr.length];
}
