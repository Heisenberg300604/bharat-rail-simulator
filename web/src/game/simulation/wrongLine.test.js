import test from 'node:test';
import assert from 'node:assert/strict';
import { wrongLineAvoid, wrongLineSites, planWrongLine, wrongLineOffset, wrongLineLimit, sectionOccupied, holdDownTrains, stepWrongLine, wrongLineHoldSpans, wrongLineDownRed, summarizeWrongLine, WRONG_LINE } from './wrongLine.js';
import { createSignalling, updateSignalling, markWrongLine, authorisePilot, nextSignal } from './signalling.js';
import { createAiTrains, stepAiTrains } from './aiTraffic.js';
import { trafficForRun } from './trafficGraph.js';
import { getRouteDef, ROUTE_DEFS } from '../routes/index.js';
import { buildRoute, yardTrackSpans } from '../routes/buildRoute.js';
import { COACH_TYPES, locoLength } from '../config/gameConfig.js';

const FAILED = 404; // the overtaker look: WAP-7 + 16 LHB
const lengthOf = (d) => {
  const ct = COACH_TYPES[d.type] ?? COACH_TYPES.lhb;
  return locoLength(d.loco ?? 'wap7') + (d.coaches ?? 0) * (ct.length + (ct.gap ?? 0.5));
};
const sitesFor = (r) => wrongLineSites({ double: r.double, stations: r.stations, signals: r.signals, stops: r.journey.stops, yardSpans: yardTrackSpans(r), avoid: wrongLineAvoid(r), failedLength: FAILED });

test('FB12 sites: crossovers clear of the yards, the failed train between them, sorted shortest first', () => {
  const r = buildRoute(getRouteDef('net-ndls-agc'));
  const sites = sitesFor(r);
  assert.ok(sites.length >= 1);
  for (const s of sites) {
    assert.ok(s.xA.from > s.starterA && s.xA.to < s.failedRear - WRONG_LINE.failedMargin + 1, 'first crossover beyond the starter, short of the failed train');
    assert.ok((s.outside ? s.xB.to < s.homeB : s.xB.from > s.homeB) && s.xB.to < s.downStarterB, 'second crossover beside the home, short of the down starter');
    assert.ok(s.failedFront < Math.min(s.homeB, s.xB.from) - WRONG_LINE.failedMargin + 1);
    assert.ok(s.offPath.every((x) => x >= s.xA.from && x < Math.min(s.homeB, s.xB.from)));
  }
  for (let i = 1; i < sites.length; i++) assert.ok(sites[i].length >= sites[i - 1].length);
  assert.deepEqual(sitesFor(buildRoute(getRouteDef('konkan'))), [], 'none on a single line');
  const plan = planWrongLine(sites);
  const off = wrongLineOffset(plan, -5.3);
  assert.ok(Math.abs(off(plan.xA.from - 1)) < 1e-9);
  assert.equal(off((plan.xA.to + plan.xB.from) / 2), -5.3);
  assert.ok(Math.abs(off(plan.xB.to + 1)) < 1e-9);
  assert.equal(wrongLineLimit(plan).kmh, 25);
});

test('FB12: on most double-line routes there is room', () => {
  let n = 0;
  let k = 0;
  for (const d of ROUTE_DEFS) {
    const r = buildRoute(d);
    if (!r.double) continue;
    n++;
    if (sitesFor(r).length) k++;
  }
  assert.ok(k >= n - 1, `${k} of ${n} classic double-line routes`); // Gatimaan's only section is 20.6 km
});

const ROUTES = ['ndls-gzb', 'howrah-bandel', 'bhor-ghat', 'net-ndls-agc', 'net-agc-vglj', 'net-bpl-vglj'];
for (const id of ROUTES) {
  for (const seed of [1, 2]) {
    test(`FB12 ${id} (seed ${seed}): no down train in the section while the player is on the wrong line; the working always ends`, () => {
      const r = buildRoute(getRouteDef(id));
      const plan = planWrongLine(sitesFor(r));
      assert.ok(plan, 'a site');
      let x = seed * 7919;
      const rand = () => ((x = (x * 16807) % 2147483647) / 2147483647);
      const defs = trafficForRun([...(r.aiTrains ?? []), ...(r.plannedTraffic ?? []).filter((d) => d.level === 'busy')], 'busy', rand);
      const trains = createAiTrains(defs, lengthOf);
      const st = createSignalling(r, { holdChance: 0 });
      markWrongLine(st, plan);
      const len = 220;
      const stops = r.journey.stops;
      const idxA = stops.findIndex((s) => s.stationId === plan.fromId); // -1 at the origin
      let front = plan.origin ? r.journey.startDistance : stops[idxA].marker - 1;
      let v = 0;
      let dwell = plan.origin ? 30 : 30;
      let t = 0;
      const dt = 0.1;
      let sawPilotOut = false;
      for (; t < 3600 && !plan.done; t += dt) {
        const occupied = sectionOccupied(plan, trains);
        const ev = stepWrongLine(plan, { front, rear: front - len, speed: v, dt, rightAway: dwell <= 0, occupied, flasher: true });
        if (ev.includes('pilotOut')) {
          authorisePilot(st, plan, true);
          sawPilotOut = true;
        }
        if (ev.includes('pilotIn')) authorisePilot(st, plan, false);
        const aiSpans = trains.filter((tr) => tr.state === 'running' || tr.state === 'arrived').map((tr) => [tr.front, tr.front + tr.length]);
        const sevs = updateSignalling(st, { front, speed: v, dt, stopIndex: Math.max(0, idxA), rightAway: dwell <= 0 ? [...Array(idxA + 1).keys()] : [...Array(Math.max(0, idxA)).keys()], dwellDone: dwell <= 0, aiSpans, aheadSpans: [...wrongLineHoldSpans(plan), [plan.failedRear, plan.failedFront]], diverge: [], ghostSpans: [], downRed: wrongLineDownRed(plan) });
        for (const e of sevs) assert.notEqual(e.type, 'spad', `SPAD at ${e.signal?.s}`);
        if (dwell > 0) dwell -= dt;
        else {
          // drive: stop for a red that is the player's (authorised ones are passed), keep 25 km/h on the wrong line
          const red = st.up.find((g) => g.s > front && !g.offPath && g.aspect === 'red' && !g.authorised);
          const toRed = red ? red.s - 15 - front : Infinity;
          const lim = front > plan.xA.from - 50 && front - len < plan.xB.to ? WRONG_LINE.kmh / 3.6 - 0.2 : 25;
          v = Math.min(lim, Math.sqrt(2 * 0.4 * Math.max(0, toRed)));
          front += v * dt;
        }
        holdDownTrains(plan, trains, t);
        stepAiTrains(trains, dt, t, { limits: r.speedLimits, playerFront: front, follow: true });
        // the player on the down main (between the crossovers): no down train may be in the section
        if (front > plan.xA.from && front - len < plan.xB.to) assert.ok(!sectionOccupied(plan, trains), `${id}: a down train in the section at t ${t.toFixed(0)} (player ${front.toFixed(0)})`);
        for (const tr of trains) if (tr.dir < 0 && tr.state === 'running') assert.ok(!(tr.front < plan.holdB - 2 && tr.front > plan.xA.from && !plan.clear && front > plan.xA.from), 'held short of the far down starter');
      }
      assert.ok(sawPilotOut, 'piloted out');
      assert.ok(plan.pilotIn, 'piloted in');
      assert.ok(plan.done, `${id}: never got back on the up line (front ${front.toFixed(0)}, xB ${plan.xB.to})`);
      assert.ok(nextSignal(st, plan.xA.to + 1, 1e6)?.s >= Math.min(plan.homeB, plan.xB.from), 'no off-path signal is the next signal');
      // released: the held trains run again
      for (const tr of trains) assert.notEqual(tr.holdFront, plan.holdB);
      const card = summarizeWrongLine(plan);
      assert.equal(card.ok, true, card.note);
    });
  }
}

test('FB12 run card: speed and flasher are checked', () => {
  const plan = { fromName: 'A', toName: 'B', done: true, maxOverKmh: 6, wrongM: 3000, flasherOffM: 2000, spad: false };
  const c = summarizeWrongLine(plan);
  assert.equal(c.ok, false);
  assert.match(c.note, /exceeded by 6/);
  assert.match(c.note, /flasher not on/);
});

test('FB12: the far home loses a random hold (the pilot replaces it), the rest keep theirs', () => {
  const st = { up: [{ s: 100, held: true }, { s: 200, held: true }] };
  markWrongLine(st, { offPath: [], pilotSignals: [], homeB: 200 });
  assert.equal(st.up[0].held, true);
  assert.equal(st.up[1].held, false);
  assert.equal(st.up[1].pilot, true);
});
