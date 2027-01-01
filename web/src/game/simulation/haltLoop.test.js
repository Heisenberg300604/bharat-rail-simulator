import test from 'node:test';
import assert from 'node:assert/strict';
import { haltLoopSites, planHaltLoop, haltPathOffset, loopOffset, haltLoopLimit, haltLoopJoints, haltLoopDiverge, haltCrossings, crossingBusy, crossingHold, stepCrossing, HALT_LOOP, planLoopOvertake, loopExpressDef, spawnLoopExpress, loopExpressSpans, expressHoldsStarter, LOOP_EXPRESS } from './haltLoop.js';
import { OVERTAKER } from './slowLine.js';
import { crossoverAvoid } from './reception.js';
import { createSignalling, updateSignalling } from './signalling.js';
import { createAiTrains, stepAiTrains } from './aiTraffic.js';
import { ROUTE_DEFS, getRouteDef } from '../routes/index.js';
import { buildRoute } from '../routes/buildRoute.js';
import { NETWORK } from '../network/indiaNetwork.js';
import { allLegs } from '../network/planner.js';
import { legId } from '../network/generateLeg.js';
import { DOWN_LINE_OFFSET } from '../routes/stationLayouts.js';

const sitesOf = (r) => haltLoopSites({ double: !!r.double, stations: r.stations, signals: r.signals, avoid: crossoverAvoid(r), extraLines: r.extraLines ?? [], downOffset: DOWN_LINE_OFFSET });

test('FB9 Khandala: a loop behind platform 2, entered just beyond the home signal and left beyond the starter', () => {
  const r = buildRoute(getRouteDef('bhor-ghat'));
  const [site] = sitesOf(r);
  const st = r.stations.find((s) => s.id === 'khi');
  assert.equal(site.stationId, 'khi');
  assert.equal(site.lat, -13.08 - 1.78, 'PF 2 back edge − 1.78 m');
  assert.ok(site.entry.from > site.homeS && site.entry.from - site.homeS <= 60, 'crossover just beyond the home');
  assert.ok(site.t1 <= st.platformStart && site.m0 > st.platformEnd, 'fully in the loop along the whole platform');
  assert.ok(site.m0 > site.starterS, 'the loop closes beyond its starter');
  const off = haltPathOffset(site, DOWN_LINE_OFFSET);
  assert.equal(off(site.entry.from - 1) + 0, 0);
  assert.equal(off(site.exit.to + 1) + 0, 0);
  assert.ok(Math.abs(off((st.platformStart + st.platformEnd) / 2) - site.lat) < 1e-9);
  for (let s = site.entry.from - 5; s < site.exit.to + 5; s += 0.5) assert.ok(Math.abs(off(s + 0.5) - off(s)) < 0.12, `smooth path at ${s}`);
  assert.ok(site.entryFoul.to > site.t0 && site.entryFoul.to < site.t1);
  assert.ok(Math.abs(loopOffset(site, DOWN_LINE_OFFSET)(site.entryFoul.to) - (DOWN_LINE_OFFSET - HALT_LOOP.foulLat)) < 0.01);
});

test('FB9 every route and leg: loops only at intermediate double-line halts, clear of bridges, tunnels, crossings, extra lines and neighbours', () => {
  const ids = ROUTE_DEFS.map((d) => d.id);
  for (const { leg } of allLegs(NETWORK)) ids.push(legId(leg.from, leg.to), legId(leg.to, leg.from));
  let n = 0;
  for (const id of ids) {
    const r = buildRoute(getRouteDef(id));
    const sites = sitesOf(r);
    if (!r.double) {
      assert.deepEqual(sites, [], `${id}: single line`);
      continue;
    }
    for (const site of sites) {
      n++;
      const i = r.stations.findIndex((s) => s.id === site.stationId);
      assert.ok(i > 0 && i < r.stations.length - 1, `${id}: intermediate`);
      const lo = site.entry.from - 20;
      const hi = site.exit.to + 20;
      assert.ok(!crossoverAvoid(r).some((a) => a.to > lo && a.from < hi), `${id}/${site.stationId}: clear of crossings and structures`);
      assert.ok(!(r.extraLines ?? []).some((x) => x.to + 260 > lo && x.from - 260 < hi), `${id}/${site.stationId}: clear of the 3rd/4th lines`);
      assert.ok(lo > r.stations[i - 1].platformEnd + 700 && hi < r.stations[i + 1].platformStart - 700, `${id}/${site.stationId}: neighbours`);
      assert.ok(!r.signals.some((x) => !x.rev && x.s > site.starterS && x.s < site.exit.to), `${id}/${site.stationId}: the starter guards the exit`);
      // the loop and its platform 2 never overlap: its centre stays 1.78 m beyond the back edge
      const st = r.stations[i];
      const back = Math.min(...st.layout.platforms.flatMap((p) => p.lat).filter((e) => e < DOWN_LINE_OFFSET));
      assert.ok(Math.abs(back - site.lat - 1.78) < 1e-9);
    }
  }
  assert.ok(n > 150, `${n} halt loops`);
});

test('FB9 plan: about half the runs, only at a halt the train stops at, only if the whole train fits clear of the points', () => {
  const r = buildRoute(getRouteDef('bhor-ghat'));
  const sites = sitesOf(r);
  const stops = r.journey.stops;
  const seq = (...xs) => () => xs.shift();
  assert.equal(planHaltLoop({ sites, stops, trainLength: 200, rand: seq(0.7, 0) }), null, 'dice: no');
  const plan = planHaltLoop({ sites, stops, trainLength: 200, rand: seq(0.1, 0) });
  assert.equal(plan.stationId, 'khi');
  assert.equal(plan.side, 1, 'platform on the left of the loop');
  const stop = stops.find((x) => x.stationId === 'khi');
  const maxLen = stop.marker - plan.entryFoul.to - HALT_LOOP.stopMargin;
  assert.equal(planHaltLoop({ sites, stops, trainLength: maxLen + 1, rand: seq(0.1, 0) }), null, 'too long for the loop');
  assert.ok(planHaltLoop({ sites, stops, trainLength: maxLen - 1, rand: seq(0.1, 0) }));
  assert.equal(planHaltLoop({ sites, stops: stops.filter((x) => x.stationId !== 'khi'), trainLength: 200, rand: seq(0.1, 0) }), null, 'not a stop');
  assert.equal(planHaltLoop({ sites, stops, trainLength: 200, avoid: [{ from: plan.entry.from - 100, to: plan.entry.from }], rand: seq(0.1, 0) }), null, 'another route of this run');
  const lim = haltLoopLimit(plan, 'Khandala');
  assert.deepEqual([lim.from, lim.to, lim.kmh, lim.reception], [plan.entry.from, plan.exit.to, 30, true]);
  const joints = haltLoopJoints(plan, DOWN_LINE_OFFSET);
  assert.equal(joints.length, 12, 'two crossovers and two turnouts');
  assert.ok(joints.every((j, k) => k === 0 || j.s >= joints[k - 1].s));
  assert.ok(joints[0].s > plan.entry.from && joints.at(-1).s < plan.exit.to);
});

test('FB9 signals: the home shows Caution with the indicator to the right, the starter Caution with it to the left', () => {
  const r = buildRoute(getRouteDef('bhor-ghat'));
  const plan = planHaltLoop({ sites: sitesOf(r), stops: r.journey.stops, trainLength: 200, rand: () => 0 });
  const st = createSignalling(r, { holdChance: 0 });
  const home = st.up.find((x) => x.s === plan.homeS);
  const starter = st.up.find((x) => x.s === plan.starterS);
  const khi = r.journey.stops.findIndex((x) => x.stationId === 'khi');
  const ctx = { front: plan.homeS - 900, speed: 15, dt: 1 / 60, stopIndex: khi, rightAway: [], dwellDone: false, aiSpans: [], aheadSpans: [], diverge: haltLoopDiverge(plan), ghostSpans: [] };
  updateSignalling(st, ctx);
  assert.equal(home.aspect, 'yellow');
  assert.equal(home.indicator, -1);
  // standing in the loop after the right-away
  updateSignalling(st, { ...ctx, front: plan.starterS - 50, speed: 0, rightAway: [...Array(khi + 1).keys()], dwellDone: true });
  assert.equal(starter.aspect, 'yellow');
  assert.equal(starter.indicator, 1);
  // a down train close to the exit crossover holds the starter (its block is occupied)
  updateSignalling(st, { ...ctx, front: plan.starterS - 50, speed: 0, rightAway: [...Array(khi + 1).keys()], dwellDone: true, aheadSpans: [[plan.exit.from, plan.exit.to]] });
  assert.equal(starter.aspect, 'red');
});

test('FB9 crossings: a down train near holds the route; once locked down trains wait short of it until the player is across', () => {
  const r = buildRoute(getRouteDef('bhor-ghat'));
  const plan = planHaltLoop({ sites: sitesOf(r), stops: r.journey.stops, trainLength: 200, rand: () => 0 });
  const [cin, cout] = haltCrossings(plan);
  assert.ok(crossingBusy(cin, [{ lo: cin.to + 400, hi: cin.to + 700, v: 20 }]), 'running in towards it');
  assert.ok(!crossingBusy(cin, [{ lo: cin.to + 40, hi: cin.to + 300, v: 0 }]), 'standing at platform 2: it will be held');
  assert.ok(!crossingBusy(cin, [{ lo: cin.to + 2000, hi: cin.to + 2300, v: 25 }]), 'far off: it will be held');
  assert.ok(!crossingBusy(cin, [{ lo: cin.from - 900, hi: cin.from - 600, v: 25 }]), 'already past');
  assert.equal(crossingHold(cin), null);
  stepCrossing(cin, { front: plan.homeS - 1000, rear: plan.homeS - 1200, speed: 15, aspect: 'yellow' });
  assert.ok(cin.locked, 'the home has cleared with the player close');
  assert.equal(crossingHold(cin), cin.to + HALT_LOOP.holdPad);
  // a down train standing at platform 2 (a meet) stays put while the player crosses
  const trains = createAiTrains([{ id: 'd', startFront: cin.to + 60, stopFront: 0, departAt: 0, maxKmh: 100 }], () => 250);
  for (let k = 0; k < 600; k++) stepAiTrains(trains, 0.1, k / 10, { limits: [{ from: 0, to: 20000, kmh: 100 }], playerFront: 0, holdAt: crossingHold(cin) });
  assert.ok(trains[0].front >= cin.to + 5, `held short: ${trains[0].front}`);
  stepCrossing(cin, { front: plan.starterS - 30, rear: cin.to + 1, speed: 3, aspect: 'yellow' });
  assert.ok(cin.cleared);
  assert.equal(crossingHold(cin), null);
  // the exit locks only when the train moves off under a clear starter
  stepCrossing(cout, { front: plan.starterS - 30, rear: plan.starterS - 230, speed: 0, aspect: 'yellow', needMove: cout.needMove });
  assert.ok(!cout.locked);
  stepCrossing(cout, { front: plan.starterS - 29, rear: plan.starterS - 229, speed: 0.5, aspect: 'yellow', needMove: cout.needMove });
  assert.ok(cout.locked);
  stepCrossing(cout, { front: plan.exit.to + 300, rear: plan.exit.to + 1, speed: 8, aspect: 'yellow', needMove: true });
  assert.ok(cout.cleared);
});

test('FB9 no loop where the ground beside it is not level with the track (Khandala, on the ghat gradient)', async () => {
  const { createTerrain } = await import('../world/terrain.js');
  for (const [id, want] of [['bhor-ghat', []], ['net-ndls-agc', ['fdb', 'pwl']]]) {
    const r = buildRoute(getRouteDef(id));
    const T = createTerrain(r);
    const sites = haltLoopSites({ double: true, stations: r.stations, signals: r.signals, avoid: crossoverAvoid(r), extraLines: r.extraLines ?? [], downOffset: DOWN_LINE_OFFSET, groundDev: (s, lat) => T.groundY(s, lat) - r.geometry.heightAt(s) });
    assert.deepEqual(sites.map((s) => s.stationId), want, id);
  }
});

// ---- FB10 ----
const EXPRESS_LEN = 420;
const overtakeOf = (r, plan) => planLoopOvertake(plan, { stations: r.stations, destinationId: r.journey.destinationId, bufferStop: r.journey.bufferStop, length: EXPRESS_LEN });

test('FB10 plan: the express leaves the world short of the next station, or inside the destination; none without room', () => {
  const r = buildRoute(getRouteDef('net-ndls-agc'));
  const plan = planHaltLoop({ sites: sitesOf(r), stops: r.journey.stops, trainLength: 200, rand: () => 0 });
  const ot = overtakeOf(r, plan);
  const next = r.stations.find((st) => st.platformStart > plan.exit.to);
  assert.equal(ot.kmh, LOOP_EXPRESS.kmh);
  assert.ok(ot.stopFront === next.platformStart - LOOP_EXPRESS.stationGap || next.id === r.journey.destinationId);
  assert.ok(ot.stopFront >= plan.exit.to + LOOP_EXPRESS.minRun);
  const cramped = { ...plan, exit: { ...plan.exit, to: next.platformStart - 900 } };
  assert.equal(planLoopOvertake(cramped, { stations: [next], destinationId: 'elsewhere', length: EXPRESS_LEN }), null);
  const def = loopExpressDef({ ...plan, overtake: ot }, OVERTAKER);
  assert.equal(def.dir, 1);
  assert.equal(def.onMain, true);
  assert.equal(def.departAt, Infinity);
});

test('FB10 spawn: once the whole train is clear of the down main (or standing), out of sight behind; not after a SPAD', () => {
  const r = buildRoute(getRouteDef('net-ndls-agc'));
  const plan = planHaltLoop({ sites: sitesOf(r), stops: r.journey.stops, trainLength: 200, rand: () => 0 });
  plan.overtake = overtakeOf(r, plan);
  const [tr] = createAiTrains([loopExpressDef(plan, OVERTAKER)], () => EXPRESS_LEN);
  assert.ok(expressHoldsStarter(plan, tr), 'held before it appears');
  assert.equal(spawnLoopExpress(plan, tr, { front: plan.entryFoul.to + 150, rear: plan.entryFoul.to - 50, dwelling: false, t: 5 }), false);
  assert.equal(spawnLoopExpress(plan, tr, { front: plan.entryFoul.to + 260, rear: plan.entryFoul.to + 60, dwelling: false, t: 6 }), true);
  assert.equal(tr.front, plan.entryFoul.to + 60 - LOOP_EXPRESS.sightM);
  assert.equal(tr.departAt, 6);
  const [late] = createAiTrains([loopExpressDef(plan, OVERTAKER)], () => EXPRESS_LEN);
  spawnLoopExpress(plan, late, { front: plan.starterS + 20, rear: plan.starterS - 180, dwelling: false, t: 9 });
  assert.equal(late.state, 'off');
  assert.ok(!expressHoldsStarter(plan, late));
  assert.deepEqual(loopExpressSpans(plan, late), { ahead: null, hold: null });
});

test('FB10 every halt loop with room: the express passes while the player stands, the starter clears only behind it, the wait is short', () => {
  const ids = ROUTE_DEFS.map((d) => d.id);
  for (const { leg } of allLegs(NETWORK)) ids.push(legId(leg.from, leg.to), legId(leg.to, leg.from));
  let runs = 0;
  let worst = 0;
  const len = 220; // WAP-7 + 8 LHB
  const dwell = 30;
  for (const id of ids) {
    const r = buildRoute(getRouteDef(id));
    if (!r.double) continue;
    for (const site of sitesOf(r)) {
      const plan = planHaltLoop({ sites: [site], stops: r.journey.stops, trainLength: len, rand: () => 0 });
      if (!plan) continue;
      plan.overtake = overtakeOf(r, plan);
      if (!plan.overtake) continue;
      runs++;
      const stopIdx = r.journey.stops.findIndex((x) => x.stationId === plan.stationId);
      const marker = r.journey.stops[stopIdx].marker;
      const st = createSignalling(r, { holdChance: 0 });
      const starter = st.up.find((x) => x.s === plan.starterS);
      const diverge = haltLoopDiverge(plan);
      const [tr] = createAiTrains([loopExpressDef(plan, OVERTAKER)], () => EXPRESS_LEN);
      let front = plan.entry.from - 100;
      let v = 8; // under 30 km/h through the loop
      let state = 'in'; // in → dwell → out
      let dwellT = 0;
      let waited = 0;
      const dt = 0.1;
      for (let t = 0; t < 900 && front < plan.exit.to + 300; t += dt) {
        spawnLoopExpress(plan, tr, { front, rear: front - len, dwelling: state === 'dwell', t });
        const sp = loopExpressSpans(plan, tr);
        const done = state === 'out';
        updateSignalling(st, { front, speed: v, dt, stopIndex: done ? stopIdx + 1 : stopIdx, rightAway: done ? [...Array(stopIdx + 1).keys()] : [...Array(stopIdx).keys()], dwellDone: state === 'dwell' && dwellT > dwell - 4, aiSpans: [], aheadSpans: [sp.ahead, sp.hold].filter(Boolean), diverge, ghostSpans: [] });
        if (state === 'in') {
          v = Math.min(8, Math.sqrt(2 * 0.4 * Math.max(0, marker - front)));
          if (marker - front < 0.5) {
            state = 'dwell';
            v = 0;
          }
        } else if (state === 'dwell') {
          dwellT += dt;
          if (dwellT >= dwell) state = 'out';
        } else {
          const red = st.up.find((x) => x.s > front && x.aspect === 'red');
          const toRed = red ? red.s - 20 - front : Infinity;
          v = Math.min(8, Math.sqrt(2 * 0.4 * Math.max(0, toRed)));
          if (v < 0.1) waited += dt;
          if (front > plan.starterS - 30 && front < plan.starterS + 5) assert.ok(tr.state === 'gone' || tr.front - tr.length > plan.exit.to + LOOP_EXPRESS.clearPad - 1 || starter.aspect === 'red', `${id}/${plan.stationId}: the starter cleared before the express was past`);
        }
        front += v * dt;
        stepAiTrains([tr], dt, t, { limits: [], playerFront: front });
        if (front > plan.exit.from) assert.ok(tr.state === 'gone' || tr.front - tr.length > front, `${id}/${plan.stationId}: the player rejoins the up main only behind the express`);
      }
      assert.ok(front >= plan.exit.to + 300, `${id}/${plan.stationId}: the player never left the loop`);
      assert.notEqual(starter.spad, true);
      worst = Math.max(worst, waited);
    }
  }
  assert.ok(runs > 100, `only ${runs} halt loops with room for the express`);
  assert.ok(worst < 75, `the longest wait at the starter after the dwell was ${worst.toFixed(0)} s`);
});
