// FB11: single-line crossings with a running opposing train (pure: no Three.js / React; tested with node --test).
//
// Owner's choices (2026-12-25): with Traffic Busy or Trunk line, on a single line (Konkan, Pamban; every network leg is
// double) a train comes the other way on every run and crosses the player at the route's crossing station (Karmali, Pamban),
// instead of today's train parked in the loop. Which train takes the loop: the more important one keeps the main (game order
// after IRFCA faq-ops3), equal rank → a coin toss; both lines have a platform there, so a passenger train always gets one
// (zonal SR 3.39-4). The opposing train is picked per run: a Shatabdi (blue-grey LHB), a blue ICF express or a goods.
//
// Block rules (GR 14.11(4), GR 8.01(1)(c); docs/FEEDBACK_PLAN_2026-12.md §3.5): only one train in a single-line section, and
// a train waiting to cross gets no authority until the other has fully arrived. So:
// - opposing train in the loop: it must have stopped there before the player's home clears; it leaves (westwards, over the
//   section the player has just left) only once the player has fully arrived (rear clear of the west points);
// - player in the loop: the opposing train waits at its home signal until the player is clear in the loop, then runs through
//   on the main; the player's starter stays at danger until it has cleared the east points.
// Token / Line Clear paperwork is not shown (a simplification). Distances below are game values.

export const CROSSING = {
  leadM: 4500, // the opposing train appears once the player is this far short of the crossing station's home signal
  startBeyond: 2500, // ... this far beyond the station's down home signal (out of sight), already at speed
  foulLat: 4.5, // m off the main: where the loop is clear of it (fouling point)
  stopPad: 10, // the opposing train stops this far beyond the start of the loop platform (its front, going west)
  holdPad: 15, // ... or this far short of its home signal while the player takes the loop
  clearPad: 5, // margin beyond a fouling point
  leaveAfter: [8, 14], // s after the player has stopped at the station before the train in the loop leaves
  kmh: 30, // through the loop's turnouts (IRFCA faq-pway: most 1 in 12 turnouts)
  toldM: 1500, // the player is told this far before the home signal
};

/** Game precedence order (after IRFCA faq-ops3): higher keeps the main. */
export const RANK = { vandeBharat: 4, shatabdi: 4, premium: 4, superfast: 3, express: 2, goods: 1 };

/** The trains that may come the other way (one per run). */
export const OPPOSING_LOOKS = [
  { id: 'opp-shatabdi', type: 'lhb', livery: 'lhbBlue', loco: 'wap7', coaches: 12, kind: 'shatabdi', consistId: 'shatabdi', maxKmh: 100 },
  { id: 'opp-icf', type: 'icf', livery: 'icfBlue', loco: 'wap4', coaches: 14, kind: 'express', consistId: 'icfBlue', maxKmh: 100 },
  { id: 'opp-goods', type: 'boxn', livery: 'boxn', loco: 'wag9', coaches: 26, kind: 'goods', consistId: 'boxn', maxKmh: 75 },
];

const smooth = (a, b, s) => {
  const t = Math.min(1, Math.max(0, (s - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Crossing stations of a single line: intermediate stations with a loop 'L' (layout 'crossing'), with the loop's geometry
 * (as world/trackLayout.js buildLines draws it: fan `transition` m long at each end) and the signals that protect it.
 * @param r  built route; o.transition = YARD_TRANSITION
 */
export function crossingSites(r, { transition }) {
  if (r.double) return [];
  const ups = r.signals.filter((d) => !d.rev).map((d) => d.s).sort((a, b) => a - b);
  const downs = r.signals.filter((d) => d.rev).map((d) => d.s).sort((a, b) => a - b);
  const out = [];
  r.stations.forEach((st, i) => {
    if (i === 0 || i === r.stations.length - 1) return;
    const k = st.layout.tracks.findIndex((t) => t.id === 'L');
    if (k < 0) return;
    const track = st.layout.tracks[k];
    const stagger = k * 70;
    const fanStart = st.platformStart - 60 - stagger - transition;
    const fanEnd = st.platformEnd + 60 + stagger + transition;
    const a1 = fanStart + transition;
    const b0 = fanEnd - transition;
    const lat = track.offset;
    const offsetAt = (s) => lat * Math.min(smooth(fanStart, a1, s), 1 - smooth(b0, fanEnd, s));
    const find = (lo, hi, rising) => {
      for (let n = 0; n < 40; n++) {
        const mid = (lo + hi) / 2;
        if (Math.abs(offsetAt(mid)) < CROSSING.foulLat === rising) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    };
    const site = {
      stationId: st.id,
      name: st.name,
      lineId: `${st.id}-L`,
      lat,
      platformStart: st.platformStart,
      platformEnd: st.platformEnd,
      fanStart,
      a1,
      b0,
      fanEnd,
      westFoul: find(fanStart, a1, true), // west of here the loop fouls the main
      eastFoul: find(b0, fanEnd, false), // east of here it fouls it again
      upHome: [...ups].reverse().find((s) => s < fanStart) ?? null,
      upStarter: ups.find((s) => s > st.platformEnd - 5 && s < b0) ?? null,
      downHome: downs.find((s) => s > fanEnd) ?? null,
      downStarter: [...downs].reverse().find((s) => s < st.platformStart + 5 && s > fanStart) ?? null,
    };
    if (site.upHome == null || site.upStarter == null || site.downHome == null || site.downStarter == null) return;
    site.offsetAt = offsetAt;
    out.push(site);
  });
  return out;
}

/**
 * This run's crossing, or null.
 * @param o.sites        crossingSites(route)
 * @param o.stops        route.journey.stops (the player's stop marker at the station)
 * @param o.playerKind   trainNumber.js serviceKind of the player's train
 * @param o.playerLength m
 * @param o.lengthOf     (look) => m
 * @param o.origin, o.destination  first / last station ({ platformStart, platformEnd, name })
 * @param o.rand         () => [0, 1): first the train, then the coin
 */
export function planCrossing({ sites, stops = [], playerKind, playerLength, lengthOf, origin, destination, rand, looks = OPPOSING_LOOKS }) {
  const pick = rand();
  const coin = rand();
  const site = sites[0];
  if (!site) return null;
  const look = looks[Math.min(looks.length - 1, Math.floor(pick * looks.length))];
  const oppLength = lengthOf(look);
  const stop = stops.find((x) => x.stationId === site.stationId);
  const P = CROSSING;
  // who fits in the loop: the player's whole train clear of both fouling points at its stop (short of the starter);
  // the opposing train standing with its front just inside the platform
  const marker = stop?.marker ?? site.platformEnd - 25;
  const playerFits = marker - playerLength >= site.westFoul + P.clearPad && marker <= site.upStarter - 10;
  const oppStopFront = Math.max(site.platformStart + P.stopPad, site.downStarter + P.stopPad, site.westFoul + P.clearPad);
  const oppFits = oppStopFront + oppLength <= site.eastFoul - P.clearPad;
  const pr = RANK[playerKind] ?? 2;
  const or = RANK[look.kind] ?? 2;
  let playerLoop = pr === or ? coin < 0.5 : pr < or;
  if (playerLoop && !playerFits) playerLoop = false;
  if (!playerLoop && !oppFits) playerLoop = true;
  if (playerLoop && !playerFits) return null; // neither fits
  const startFront = Math.min(site.downHome + P.startBeyond, destination.platformStart - 200);
  if (startFront < site.downHome + 600) return null; // no room out of sight
  return {
    ...site,
    look,
    oppLength,
    playerLoop,
    oppStopFront,
    oppHoldFront: site.downHome + P.holdPad,
    startFront,
    stopFront: origin.platformEnd + 100, // leaves the world in the origin station, far behind the player
    kmh: P.kmh,
    platform: '2',
  };
}

/** The opposing train as an aiTraffic def (dir −1 on the main, through the loop when it takes it), waiting to be placed. */
export function opposingDef(plan) {
  const L = plan.look;
  return { id: L.id, type: L.type, livery: L.livery, loco: L.loco, coaches: L.coaches, dir: -1, maxKmh: L.maxKmh, startKmh: L.maxKmh, appear: 'start', passThrough: true, departAt: Infinity, startFront: plan.startFront, stopFront: plan.stopFront, crossing: true, planned: true };
}

/** The opposing train's path offset (aiTraffic trains sample a line by s): the main, or through the loop. */
export function opposingPathOffset(plan) {
  return plan.playerLoop ? () => 0 : plan.offsetAt;
}

/** The player's path through the loop, its speed limit and the turnout joints (only when the player takes the loop). */
export function playerLoopLimit(plan) {
  return { from: plan.fanStart, to: plan.fanEnd, kmh: plan.kmh, reception: true, reason: `Loop line · PF ${plan.platform} · ${plan.name}` };
}
export function crossingDiverge(plan) {
  return plan?.playerLoop ? [{ s: plan.fanStart, dir: -1 }, { s: plan.b0, dir: 1 }] : [];
}
export function crossingJoints(plan, gauge = 1.676) {
  const off = plan.offsetAt;
  const find = (lo, hi, rising) => {
    for (let n = 0; n < 40; n++) {
      const mid = (lo + hi) / 2;
      if (Math.abs(off(mid)) < gauge === rising) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  return [
    { s: plan.fanStart + 10, kind: 'heel' },
    { s: find(plan.fanStart, plan.a1, true), kind: 'frog' },
    { s: find(plan.b0, plan.fanEnd, false), kind: 'frog' },
    { s: plan.fanEnd - 10, kind: 'heel' },
  ];
}

/** Fresh run state of a crossing. */
export function crossingState() {
  return { spawned: false, oppIn: false, released: false, leaveIn: null, told: false, toldWait: false };
}

/**
 * One step of the crossing: places the opposing train, holds / releases it, and says which of the player's signals are held.
 * @param c   plan (+ state from crossingState, mutated)
 * @param tr  the opposing aiTraffic train (mutated: departAt, holdFront)
 * @param p   { front, rear, dwelling (at this station), dt, t }
 * @returns { holdHome, holdStarter, downRed: [s…] } for this step
 */
export function stepSingleCrossing(c, tr, { front, rear, dwelling, dt, t }) {
  const out = { holdHome: false, holdStarter: false, downRed: [] };
  if (!c || !tr || tr.state === 'off') return out;
  const P = CROSSING;
  if (!c.spawned && front >= c.upHome - P.leadM) {
    c.spawned = true;
    tr.departAt = t;
  }
  const arrived = rear > c.westFoul + P.clearPad || front > c.upStarter; // the player has fully arrived (clear of the west points)
  if (!c.playerLoop) {
    // the opposing train takes the loop
    if (!c.released) {
      tr.holdFront = c.oppStopFront;
      if (tr.state === 'running' && tr.front <= c.oppStopFront + 1 && tr.speed < 0.3) c.oppIn = true;
      if (c.oppIn && arrived) {
        if (c.leaveIn == null && (dwelling || front > c.upStarter)) c.leaveIn = front > c.upStarter ? 0 : P.leaveAfter[0] + (P.leaveAfter[1] - P.leaveAfter[0]) * 0.5;
        if (c.leaveIn != null) c.leaveIn -= dt;
        if (c.leaveIn != null && c.leaveIn <= 0) c.released = true;
      }
      if (c.released) tr.holdFront = null;
    }
    out.holdHome = !c.oppIn; // the player's home clears only once the other train has stopped in the loop
    if (!c.released) out.downRed.push(c.downStarter); // its starter out of the loop stays at danger until it may go
  } else {
    // the player takes the loop: the opposing train waits at its home until the player is clear in the loop
    if (!c.released) {
      tr.holdFront = c.oppHoldFront;
      if (arrived) c.released = true;
      if (c.released) tr.holdFront = null;
    }
    if (!c.released) out.downRed.push(c.downHome);
    const past = tr.state === 'gone' || (c.released && tr.state === 'running' && tr.front + tr.length < c.eastFoul - P.clearPad);
    out.holdStarter = !past;
  }
  return out;
}

/** Spans for updateSignalling `aheadSpans` that hold the player's home / starter (a short span just beyond the signal). */
export function crossingHoldSpans(c, step) {
  const out = [];
  if (!c || !step) return out;
  if (step.holdHome) out.push([c.upHome + 0.5, c.upHome + 1]);
  if (step.holdStarter) out.push([c.upStarter + 0.5, c.upStarter + 1]);
  return out;
}
