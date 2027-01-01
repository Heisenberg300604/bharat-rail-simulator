// FB8: running on the up slow line through a 4-line stretch, overtaken by an express on the main (pure, +test).
//
// On some runs (setting `departure` = 'varied', "Routing: Varied"; Rich scenery) the signal before an up slow line
// (MT1 `extraLines`, side 'up') sends the player onto it: Caution with the junction route indicator lit to the left
// (FB7 `divergePoints`). The player runs on the slow line, its own copies of the stretch's signals standing beside it,
// and an express appears behind on the main and passes. The slow line's exit signal (the last one before it joins
// the main again) stays at danger until the express is clear of the junction, so a quick player waits there.
//
// Sources: route indicator and 30 km/h over most 1 in 12 turnouts (IRFCA faq-signal, faq-pway; plan §3.4); a slow
// train overtaken on a parallel line is normal practice (§3.5). Game values: the chance, where the points and the
// exit signal stand, the express's speed and how far behind it appears.

export const SLOW_LINE = {
  chance: 0.5, // of a run with Routing: Varied, when a stretch qualifies (game value)
  minLength: 2000, // m of fully diverged slow line for an overtake
  quietMin: 1300, // V3 (owner, 2026-12-25): 1.3–2 km lines are used too, as a quiet run with no express (game value)
  kmh: 30, // over the points at either end (IRFCA faq-pway, 1 in 12)
  pointsM: 120, // the turnout at each end: speed limit span from where the line leaves / until it is back
  clearM: 200, // keep this far from the run's departure / reception crossovers
  exitBack: 60, // a new exit signal stands this far before the end of the fully diverged line
  exitReach: 400, // an existing signal this far before that point serves as the exit signal instead
  signalSide: 3.8, // the player's signals stand this far left of the slow line (as on the main)
  foulM: 170, // = aiTraffic EXTRA_FOUL_M: where the slow line's train stops fouling the main
  express: { behind: 2600, kmh: 110, coaches: 16, stationGap: 1200, minRun: 800, intoStation: 50, length: 420 },
};

/**
 * Choose this run's slow-line stretch, or null.
 * @param opts.extraLines  route.extraLines ([{ side, from, to }])
 * @param opts.fan         EXTRA_LINE.fan (m over which a slow line leaves / joins its main)
 * @param opts.stations    route.stations
 * @param opts.signals     route.signals (only up signals are used)
 * @param opts.startFront  where the player's front starts
 * @param opts.avoid       [{ from, to }] spans to keep clear (this run's departure / reception crossovers)
 * @param opts.lineSpeed   the route's line speed in km/h (the express runs at most this)
 * @param opts.destinationId, opts.bufferStop  the journey's end (the express may run into the destination station)
 */
export function planSlowLine({ double, extraLines = [], fan, stations, signals, startFront, avoid = [], rand, chance = SLOW_LINE.chance, lineSpeed = 110, destinationId = null, bufferStop = Infinity }) {
  if (!double) return null;
  const dice = rand();
  const pick = rand();
  const ups = signals.filter((d) => !d.rev).map((d) => d.s).sort((a, b) => a - b);
  const ok = [];
  extraLines.forEach((x, index) => {
    if (x.side !== 'up' || x.to - x.from < SLOW_LINE.quietMin) return;
    const quiet = x.to - x.from < SLOW_LINE.minLength; // V3: too short for an express to get past: the player just runs along it
    const a0 = x.from - fan;
    const b1 = x.to + fan;
    if (avoid.some((a) => a.to > a0 - SLOW_LINE.clearM && a.from < b1 + SLOW_LINE.clearM)) return;
    const before = ups.filter((s) => s <= a0 - 20 && s > startFront + 50);
    if (!before.length) return; // no signal between the start and the points to show the route
    // where the express leaves the world: out of sight short of the next station, or (almost every slow line ends about
    // 1.4 km before the destination) once the whole train has run into the destination station on the main (game assumption)
    const E = SLOW_LINE.express;
    const ahead = stations.filter((st) => st.platformStart > b1);
    if (!ahead.length) return;
    // V3: an express does not stop at halts, so when the next station is a halt too close to vanish before, it runs on through
    // it on the main and vanishes short of the station after (or inside the destination)
    const stopAt = (st) => (st.id === destinationId ? Math.min(st.platformStart + E.intoStation + E.length, bufferStop - 30) : st.platformStart - E.stationGap);
    let stopFront = null;
    let throughHalt = null;
    if (!quiet) {
      if (ahead[0].platformStart - E.stationGap >= b1 + E.minRun) stopFront = ahead[0].platformStart - E.stationGap;
      else if (ahead[0].id === destinationId) stopFront = stopAt(ahead[0]);
      else if (ahead[1]) {
        stopFront = stopAt(ahead[1]);
        throughHalt = ahead[0].id;
      }
      if (stopFront == null || stopFront < b1 + E.minRun) return;
    }
    ok.push({ x, index, a0, b1, enterS: before[before.length - 1], stopFront, throughHalt, quiet });
  });
  if (!ok.length || dice >= chance) return null;
  const c = ok[Math.min(ok.length - 1, Math.floor(pick * ok.length))];
  const { x, a0, b1 } = c;
  const merge = x.to + SLOW_LINE.foulM; // the express must be past here before the player may rejoin
  const copies = ups.filter((s) => s > a0 && s < b1);
  const target = x.to - SLOW_LINE.exitBack;
  const usable = copies.filter((s) => s <= merge - 100 && s >= target - SLOW_LINE.exitReach);
  const exitS = usable.length ? usable[usable.length - 1] : target;
  return {
    slow: true,
    lineIndex: c.index,
    from: x.from,
    to: x.to,
    a0,
    b1,
    merge,
    enterS: c.enterS,
    copies, // s of the route's up signals on the stretch: the player's copies stand beside the slow line
    exitS,
    addExit: !usable.length, // a new signal for the run at exitS
    kmh: SLOW_LINE.kmh,
    quiet: c.quiet, // V3: a short line: no express, the exit signal clears for the player as usual
    express: c.quiet
      ? null
      : {
          kmh: Math.min(SLOW_LINE.express.kmh, lineSpeed),
          coaches: SLOW_LINE.express.coaches,
          stopFront: c.stopFront,
          throughHalt: c.throughHalt, // V3: the halt it runs through on the main (or null)
        },
  };
}

/** The player's speed limits over the points at both ends. */
export function slowLineLimits(plan) {
  return [
    { from: plan.a0, to: plan.a0 + SLOW_LINE.pointsM, kmh: plan.kmh, reception: true, reason: 'Points · up slow line' },
    { from: plan.b1 - SLOW_LINE.pointsM, to: plan.b1, kmh: plan.kmh, reception: true, reason: 'Points · back to the up main' },
  ];
}

/**
 * Turnout joints the wheels run over (heel, then the crossing nose where the two tracks are a gauge apart), at the
 * facing points off the main and the trailing points back on, from the slow line's lateral offset `offsetAt(s)`.
 */
export function slowLineJoints(plan, offsetAt, gauge = 1.676) {
  const find = (lo, hi, rising) => {
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (Math.abs(offsetAt(mid)) < gauge === rising) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  return [
    { s: plan.a0 + 10, kind: 'heel' },
    { s: find(plan.a0, plan.from, true), kind: 'frog' },
    { s: find(plan.to, plan.b1, false), kind: 'frog' },
    { s: plan.b1 - 10, kind: 'heel' },
  ];
}

/**
 * Express on the main this step: occupancy for the player's signals.
 * - beyond the junction (s ≥ merge) it is on the player's line ahead: `ahead` spans (MT3 aheadSpans);
 * - until its rear is past the junction, the exit signal is held (a short span just beyond it);
 * - on the stretch it occupies only the main: `ghost` spans for the main's own signals (scenery).
 * @param tr  the express (aiTraffic train, dir +1), or null
 */
export function expressSpans(plan, tr) {
  const out = { ahead: null, hold: null, ghost: null };
  if (!plan || plan.quiet || !tr || tr.state !== 'running') return out;
  const rear = tr.front - tr.length;
  if (tr.front > plan.merge) out.ahead = [Math.max(rear, plan.merge), tr.front];
  if (rear < plan.merge) out.hold = [plan.exitS + 0.5, plan.exitS + 1];
  if (tr.front > plan.a0 - 1500 && rear < plan.b1) out.ghost = [rear, tr.front];
  return out;
}

/** The overtaking express's look (drawn by Train.jsx after the route's extra-line trains, on the main). */
export const OVERTAKER = { id: 'overtaker', type: 'lhb', livery: 'lhb', loco: 'wap7', coaches: SLOW_LINE.express.coaches };

/**
 * The express as an aiTraffic def (dir +1 on the main, `onMain`), waiting until `spawnExpress` places it.
 * It runs through at speed and leaves the world at `express.stopFront`, short of the next station.
 */
export function overtakerDef(plan) {
  return { ...OVERTAKER, onMain: true, lat: 0, dir: 1, maxKmh: plan.express.kmh, startKmh: plan.express.kmh, appear: 'start', passThrough: true, departAt: Infinity, startFront: 0, stopFront: plan.express.stopFront };
}

/**
 * Once the player's whole train is on the slow line, the express appears `behind` m back on the main (out of sight) and
 * starts. If the player is already near the exit (the express could no longer get past first), it stays out of this run.
 * Returns true when it was placed this step.
 */
export function spawnExpress(plan, tr, playerFront, playerRear, t) {
  if (!plan || plan.quiet || !tr || tr.state !== 'waiting' || tr.departAt !== Infinity) return false;
  if (playerRear <= plan.from) return false;
  if (playerFront > plan.exitS - 300) {
    tr.state = 'off';
    return false;
  }
  tr.startFront = tr.front = Math.max(tr.length + 5, playerFront - SLOW_LINE.express.behind);
  tr.departAt = t;
  return true;
}
