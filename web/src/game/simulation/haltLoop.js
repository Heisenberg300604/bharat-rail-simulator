// FB9: loops at intermediate halts, and being sent into one. Pure (no Three.js / React), tested with node --test.
//
// Owner's choices (2026-12-25): the loop lies behind platform 2 (which becomes an island: its back face is the loop
// platform, called PF 3); it is drawn only with Routing: Varied and Rich scenery; every halt with room gets one (which real
// halts have loops is not in the station data: a game assumption); on about half the Varied runs one halt the train stops at
// takes it into its loop. The path: just beyond the home signal a crossover from the up main to the down main, a turnout
// into the loop, stop at the platform, then after the starter a turnout back to the down main and a crossover to the up main.
// 30 km/h over the whole loop (RECEPTION.kmh; IRFCA faq-pway, docs/FEEDBACK_PLAN_2026-12.md §3.4). While the player's route
// crosses the down main, oncoming down trains are held short of it (as FB7); a down train already close holds the player's
// signal instead (§3.8). Distances below are game values.

const smooth = (a, b, s) => {
  const t = Math.min(1, Math.max(0, (s - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const HALT_LOOP = {
  chance: 0.5,
  kmh: 30,
  xoLength: 130, // each crossover between the up and down mains (5.3 m: about a 1 in 12 turnout and its curve)
  homeGap: 60, // the entry crossover starts this far beyond the home signal
  turnoutGap: 20, // between a crossover and the loop turnout
  fan: 130, // the loop turnout: down main ↔ loop
  beforePlatform: 40, // the loop is fully diverged this far before the platform
  afterStarter: 20, // the loop starts closing this far beyond the starter
  edge: 1.78, // track centre to platform edge (stationLayouts)
  foulLat: 4.5, // a train is clear of the down main once 4.5 m from it (a coach is 3.2 m wide)
  stationGap: 800, // the whole layout keeps this far from the neighbouring stations' platforms
  extraFan: 260, // fans of the 3rd/4th lines (EXTRA_LINE.fan)
  extraGap: 100,
  holdPad: 30, // down trains are held with their front this far short of the fouled stretch
  nearAhead: 1200, // a moving down train within this of the fouled stretch holds the player's signal
  sightM: 1500, // the route is locked once the home has cleared with the player within this of it
  stopMargin: 5, // the rear must stand this far clear of the fouling point
  levelTol: 0.15, // the ground beside the loop must be this level with the track (yards are not dug out: owner, 2026-12-25, Khandala)
};

const GAUGE = 1.676;

/** Solve offsetAt(s) crossing `target` between a and b (offsetAt monotonic there). */
function crossing(offsetAt, a, b, target) {
  let lo = a;
  let hi = b;
  const up = offsetAt(b) > offsetAt(a);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (offsetAt(mid) < target === up) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The halts of a built route where a loop fits (the same on every run: they are drawn whenever Routing: Varied is on).
 * o = { double, stations, signals (route.signals), avoid: [{from,to}] (level crossings, bridges, tunnels), extraLines, downOffset,
 *       groundDev(s, lat): ground height minus track height (optional; a loop on sloping ground would be buried) }
 * → [{ stationId, index, lat, homeS, starterS, entry: {from,to}, t0, t1, m0, m1, exit: {from,to}, entryFoul: {from,to},
 *      exitFoul: {from,to}, platform: '3' }]
 */
export function haltLoopSites({ double, stations, signals, avoid = [], extraLines = [], downOffset, groundDev = null }) {
  if (!double) return [];
  const H = HALT_LOOP;
  const up = signals.filter((x) => !x.rev).map((x) => x.s);
  const out = [];
  for (let i = 1; i < stations.length - 1; i++) {
    const st = stations[i];
    if (st.junction) continue;
    const edges = (st.layout?.platforms ?? []).flatMap((p) => p.lat ?? []).filter((e) => e < downOffset);
    if (!edges.length) continue;
    const lat = Math.min(...edges) - H.edge; // behind platform 2's back edge
    const homeS = Math.max(-Infinity, ...up.filter((s) => s < st.platformStart && s > st.platformStart - 700));
    const starterS = Math.min(Infinity, ...up.filter((s) => s >= st.platformEnd - 5 && s < st.platformEnd + 200));
    if (!Number.isFinite(homeS) || !Number.isFinite(starterS)) continue;
    const entry = { from: homeS + H.homeGap, to: homeS + H.homeGap + H.xoLength };
    const t0 = entry.to + H.turnoutGap;
    const t1 = st.platformStart - H.beforePlatform;
    if (t1 - t0 < 100) continue; // no room for the turnout between the home and the platform
    const m0 = starterS + H.afterStarter;
    const m1 = m0 + H.fan;
    const exit = { from: m1 + H.turnoutGap, to: m1 + H.turnoutGap + H.xoLength };
    const lo = entry.from - 20;
    const hi = exit.to + 20;
    if (avoid.some((a) => a.to > lo && a.from < hi)) continue;
    if (extraLines.some((x) => x.to + H.extraFan > lo - H.extraGap && x.from - H.extraFan < hi + H.extraGap)) continue;
    if (lo < stations[i - 1].platformEnd + H.stationGap || hi > stations[i + 1].platformStart - H.stationGap) continue;
    // the next up signal must lie beyond the exit crossover (the starter guards it)
    if (up.some((s) => s > starterS && s < exit.to + 20)) continue;
    const site = { stationId: st.id, index: i, lat, homeS, starterS, entry, t0, t1, m0, m1, exit, platform: '3' };
    const loopOff = loopOffset(site, downOffset);
    if (groundDev) {
      let level = true;
      for (let s = t0; s <= m1 && level; s += 10) {
        const o = loopOff(s);
        for (const dl of [-3, 0, 3]) if (o + dl < downOffset - 2.7 && Math.abs(groundDev(s, o + dl)) > H.levelTol) level = false;
      }
      if (!level) continue;
    }
    site.entryFoul = { from: entry.from, to: crossing(loopOff, t0, t1, downOffset - H.foulLat) };
    site.exitFoul = { from: crossing(loopOff, m0, m1, downOffset - H.foulLat), to: exit.to };
    out.push(site);
  }
  return out;
}

/** The loop track itself: from the down main at t0 out to the loop, back to the down main at m1. */
export function loopOffset(site, downOffset) {
  return (s) => downOffset + (site.lat - downOffset) * Math.min(smooth(site.t0, site.t1, s), 1 - smooth(site.m0, site.m1, s));
}

/** Entry crossover (up main → down main) and exit crossover (down main → up main) offsets. */
export function entryOffset(site, downOffset) {
  return (s) => downOffset * smooth(site.entry.from, site.entry.to, s);
}
export function exitOffset(site, downOffset) {
  return (s) => downOffset * (1 - smooth(site.exit.from, site.exit.to, s));
}

/** The player's whole path through the halt: up main → down main → loop → down main → up main. */
export function haltPathOffset(site, downOffset) {
  const loop = loopOffset(site, downOffset);
  const xin = entryOffset(site, downOffset);
  const xout = exitOffset(site, downOffset);
  return (s) => (s < site.t0 ? xin(s) : s <= site.m1 ? loop(s) : xout(s));
}

/**
 * This run's halt loop, or null. Draws its dice first. Only halts the train stops at, where the whole train stands in the
 * loop clear of the entry fouling point, away from this run's other routes (`avoid`).
 * o = { sites, stops: [{ stationId, marker }], trainLength, avoid: [{from,to}], rand, chance }
 */
export function planHaltLoop({ sites, stops = [], trainLength, avoid = [], rand, chance = HALT_LOOP.chance }) {
  const roll = rand();
  const fit = sites.filter((site) => {
    const stop = stops.find((x) => x.stationId === site.stationId);
    if (!stop || !Number.isFinite(stop.marker)) return false;
    if (stop.marker - trainLength < site.entryFoul.to + HALT_LOOP.stopMargin) return false;
    if (stop.marker > site.starterS - 10) return false;
    return !avoid.some((a) => a.to > site.entry.from - 200 && a.from < site.exit.to + 200);
  });
  const pick = rand();
  if (!fit.length || roll >= chance) return null;
  const site = fit[Math.min(fit.length - 1, Math.floor(pick * fit.length))];
  return { ...site, kmh: HALT_LOOP.kmh, side: 1 }; // the platform (PF 2's back face) is on the left of the loop
}

/** 30 km/h from the entry crossover until the rear has left the exit crossover. */
export function haltLoopLimit(plan, name = '') {
  return { from: plan.entry.from, to: plan.exit.to, kmh: plan.kmh, reception: true, reason: `Loop line · PF ${plan.platform}${name ? ` · ${name}` : ''}` };
}

/** The diversion points for the signals (reception.js divergePoints): into the loop to the right, out of it to the left. */
export function haltLoopDiverge(plan) {
  return plan ? [{ s: plan.entry.from, dir: -1 }, { s: plan.exit.from, dir: 1 }] : [];
}

/** Turnout joints along the path (wheel sound): each crossover's two switches and noses, and the loop's two turnouts. */
export function haltLoopJoints(plan, downOffset) {
  const out = [];
  const xo = (span, off) => {
    const nose = crossing(off, span.from, (span.from + span.to) / 2, downOffset > 0 ? GAUGE : -GAUGE) - span.from;
    const noseB = span.to - crossing(off, (span.from + span.to) / 2, span.to, downOffset > 0 ? downOffset - GAUGE : downOffset + GAUGE);
    out.push({ s: span.from + 10, kind: 'heel' }, { s: span.from + nose, kind: 'frog' }, { s: span.to - noseB, kind: 'frog' }, { s: span.to - 10, kind: 'heel' });
  };
  xo(plan.entry, entryOffset(plan, downOffset));
  const loop = loopOffset(plan, downOffset);
  const dirIn = Math.sign(plan.lat - downOffset);
  out.push({ s: plan.t0 + 10, kind: 'heel' }, { s: crossing(loop, plan.t0, plan.t1, downOffset + dirIn * GAUGE), kind: 'frog' });
  out.push({ s: crossing(loop, plan.m0, plan.m1, downOffset + dirIn * GAUGE), kind: 'frog' }, { s: plan.m1 - 10, kind: 'heel' });
  // the exit crossover runs from the down main back to the up main: same shape mirrored
  const ex = plan.exit;
  const exOff = exitOffset(plan, downOffset);
  const noseA = crossing(exOff, ex.from, (ex.from + ex.to) / 2, downOffset > 0 ? downOffset - GAUGE : downOffset + GAUGE) - ex.from;
  const noseB = ex.to - crossing(exOff, (ex.from + ex.to) / 2, ex.to, downOffset > 0 ? GAUGE : -GAUGE);
  out.push({ s: ex.from + 10, kind: 'heel' }, { s: ex.from + noseA, kind: 'frog' }, { s: ex.to - noseB, kind: 'frog' }, { s: ex.to - 10, kind: 'heel' });
  return out.sort((a, b) => a.s - b.s);
}

/**
 * A stretch of the down main the player's route crosses: c = { from, to, signalS, locked, cleared }.
 * `downSpans`: [{ lo, hi, v }] down-main occupancy (front, rear, speed m/s). Is a down train too close to let the route be set?
 * A train standing (or slow) with its front at least `holdPad` beyond the stretch will be held there, so it does not count.
 */
export function crossingBusy(c, downSpans) {
  const H = HALT_LOOP;
  for (const sp of downSpans) {
    if (sp.hi <= c.from - 60 || sp.lo >= c.to + H.nearAhead) continue;
    if (sp.v < 0.3 && sp.lo >= c.to + H.holdPad) continue;
    return true;
  }
  return false;
}

/** Where down trains are held once a crossing is locked (front kept beyond it), or null. */
export function crossingHold(c) {
  return c && c.locked && !c.cleared ? c.to + HALT_LOOP.holdPad : null;
}

/**
 * Advance one crossing's state: locked once its signal has cleared with the player close (or the player has passed it),
 * cleared once the player's rear is past the stretch. → c
 */
export function stepCrossing(c, { front, rear, speed, aspect, sight = HALT_LOOP.sightM, needMove = false }) {
  if (c.cleared) return c;
  if (!c.locked) {
    const clearNear = aspect !== 'red' && front > c.signalS - sight && (!needMove || speed > 0.3);
    if (clearNear || front > c.signalS) c.locked = true;
  }
  if (rear > c.to) c.cleared = true;
  return c;
}

/** The two crossings of a planned halt loop (fresh state). */
export function haltCrossings(plan) {
  return [
    { id: 'in', from: plan.entryFoul.from, to: plan.entryFoul.to, signalS: plan.homeS, locked: false, cleared: false },
    { id: 'out', from: plan.exitFoul.from, to: plan.exitFoul.to, signalS: plan.starterS, locked: false, cleared: false, needMove: true },
  ];
}

// ---- FB10: overtaken by an express while standing in the halt loop ----
// Owner's choices (2026-12-25): on every halt-loop run an express overtakes (the same 16-coach LHB express as FB8, a number
// and a name in the FB2 format). It appears out of sight behind the player on the up main once the whole train is clear of
// the down main, runs through at line speed and leaves the world short of the next station (or inside the destination, as
// FB8). The loop starter stays at danger until the express's rear is past the exit points, and then, by the block signalling,
// until it has cleared the starter's block. Precedence of a faster train over a slower one: plan §3.5. Distances are game values.
export const LOOP_EXPRESS = {
  kmh: 110, // = SLOW_LINE.express.kmh (capped at the line speed)
  sightM: 1500, // appears this far behind the player's rear, on the up main
  clearPad: 30, // its rear must be this far past the exit points before the starter may clear
  stationGap: 1200, // leaves the world this far short of the next station
  minRun: 800, // ... which must be at least this far beyond the exit points
  intoStation: 50, // or, when the next station is the destination, once the whole train is this far inside it
};

/**
 * Where the overtaking express leaves the world, or null when there is no room before the next station.
 * @param o.length  the express's length (m)
 */
export function planLoopOvertake(plan, { stations, destinationId = null, bufferStop = Infinity, lineSpeed = 110, length }) {
  const E = LOOP_EXPRESS;
  const next = stations.find((st) => st.platformStart > plan.exit.to);
  if (!next) return null;
  let stopFront = next.platformStart - E.stationGap;
  if (stopFront < plan.exit.to + E.minRun) {
    if (next.id !== destinationId) return null;
    stopFront = Math.min(next.platformStart + E.intoStation + length, bufferStop - 30);
    if (stopFront < plan.exit.to + E.minRun) return null;
  }
  return { kmh: Math.min(E.kmh, lineSpeed), stopFront };
}

/** The express as an aiTraffic def (dir +1 on the up main), waiting until `spawnLoopExpress` places it. */
export function loopExpressDef(plan, look) {
  const ot = plan.overtake;
  return { ...look, onMain: true, lat: 0, dir: 1, maxKmh: ot.kmh, startKmh: ot.kmh, appear: 'start', passThrough: true, departAt: Infinity, startFront: 0, stopFront: ot.stopFront };
}

/**
 * Place the express once the player's whole train is clear of the down main in the loop (or is standing at the halt).
 * If the player has run past the starter first (a SPAD) while the express is still out of sight, it stays out of this run.
 * Returns true when it was placed this step.
 */
export function spawnLoopExpress(plan, tr, { front, rear, dwelling, t }) {
  if (!plan?.overtake || !tr || tr.state !== 'waiting' || tr.departAt !== Infinity) return false;
  if (front > plan.starterS + 5) {
    tr.state = 'off';
    return false;
  }
  if (!(rear > plan.entryFoul.to || dwelling)) return false;
  tr.startFront = tr.front = Math.max(tr.length + 5, rear - LOOP_EXPRESS.sightM);
  tr.departAt = t;
  return true;
}

/** True while the express still holds the loop starter: not yet placed, or its rear not yet past the exit points. */
export function expressHoldsStarter(plan, tr) {
  if (!plan?.overtake || !tr) return false;
  if (tr.state === 'waiting') return true;
  if (tr.state !== 'running') return false;
  return tr.front - tr.length < plan.exit.to + LOOP_EXPRESS.clearPad;
}

/**
 * Occupancy for the player's signals: `hold` keeps the loop starter at danger (a short span just beyond it); `ahead` is the
 * express on the player's line beyond the starter (MT3 aheadSpans: the signals behind it follow the block rules).
 */
export function loopExpressSpans(plan, tr) {
  const out = { ahead: null, hold: null };
  if (!plan?.overtake || !tr) return out;
  if (expressHoldsStarter(plan, tr)) out.hold = [plan.starterS + 0.5, plan.starterS + 1];
  if (tr.state === 'running' && tr.front > plan.starterS) out.ahead = [Math.max(tr.front - tr.length, plan.starterS + 0.5), tr.front];
  return out;
}
