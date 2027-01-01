import test from 'node:test';
import assert from 'node:assert/strict';
import { crossingSites, planCrossing, opposingDef, crossingState, stepSingleCrossing, crossingHoldSpans, crossingDiverge, crossingJoints, playerLoopLimit, OPPOSING_LOOKS, CROSSING, RANK } from './singleLineCrossing.js';
import { createSignalling, updateSignalling } from './signalling.js';
import { createAiTrains, stepAiTrains } from './aiTraffic.js';
import { getRouteDef } from '../routes/index.js';
import { buildRoute, YARD_TRANSITION } from '../routes/buildRoute.js';
import { COACH_TYPES, locoLength } from '../config/gameConfig.js';

const lengthOf = (look) => {
  const ct = COACH_TYPES[look.type];
  return locoLength(look.loco) + look.coaches * (ct.length + (ct.gap ?? 0.5)) + (look.type === 'boxn' ? COACH_TYPES.bvzi.length + 0.3 : 0);
};
const routes = { konkan: buildRoute(getRouteDef('konkan')), pamban: buildRoute(getRouteDef('pamban')) };
const sitesOf = (r) => crossingSites(r, { transition: YARD_TRANSITION });
const planOf = (r, { pick = 0, coin = 0, kind = 'superfast', len = 220 } = {}) => {
  const seq = [pick, coin];
  return planCrossing({ sites: sitesOf(r), stops: r.journey.stops, playerKind: kind, playerLength: len, lengthOf, origin: r.stations[0], destination: r.stations[r.stations.length - 1], rand: () => seq.shift() });
};

test('FB11 sites: Karmali and Pamban, with the loop’s points, fouling points and the four signals around it', () => {
  const [k] = sitesOf(routes.konkan);
  assert.equal(k.stationId, 'kmi');
  assert.equal(k.upHome, 6520);
  assert.equal(k.upStarter, 7330);
  assert.equal(k.downHome, 7680);
  assert.equal(k.downStarter, 6870);
  assert.ok(k.fanStart < k.westFoul && k.westFoul < k.a1 && k.b0 < k.eastFoul && k.eastFoul < k.fanEnd);
  assert.ok(Math.abs(Math.abs(k.offsetAt(k.westFoul)) - CROSSING.foulLat) < 0.01);
  assert.equal(k.offsetAt((k.platformStart + k.platformEnd) / 2), -5.3);
  const [p] = sitesOf(routes.pamban);
  assert.equal(p.stationId, 'pbm');
  assert.deepEqual(sitesOf(buildRoute(getRouteDef('ndls-gzb'))), [], 'none on a double line');
});

test('FB11 who takes the loop: the more important train keeps the main, equal rank by the coin, and both must fit', () => {
  const r = routes.konkan;
  const idx = (id) => OPPOSING_LOOKS.findIndex((l) => l.id === id) / OPPOSING_LOOKS.length + 0.01;
  assert.equal(planOf(r, { pick: idx('opp-shatabdi'), kind: 'superfast' }).playerLoop, true, 'a Shatabdi keeps the main');
  assert.equal(planOf(r, { pick: idx('opp-goods'), kind: 'superfast' }).playerLoop, false, 'a goods takes the loop');
  assert.equal(planOf(r, { pick: idx('opp-icf'), kind: 'express', coin: 0.2 }).playerLoop, true, 'equal rank: coin');
  assert.equal(planOf(r, { pick: idx('opp-icf'), kind: 'express', coin: 0.8 }).playerLoop, false, 'equal rank: coin');
  assert.equal(planOf(r, { pick: idx('opp-shatabdi'), kind: 'superfast', len: 900 }).playerLoop, false, 'a train too long for the loop keeps the main');
  assert.ok(RANK.shatabdi > RANK.superfast && RANK.superfast > RANK.express && RANK.express > RANK.goods);
  const p = planOf(r, { pick: idx('opp-goods') });
  assert.ok(p.oppStopFront + p.oppLength <= p.eastFoul - CROSSING.clearPad, 'the goods fits clear of both points');
  const loop = planOf(r, { pick: idx('opp-shatabdi') });
  assert.deepEqual(crossingDiverge(loop).map((d) => d.dir), [-1, 1]);
  assert.equal(crossingJoints(loop).length, 4);
  assert.equal(playerLoopLimit(loop).kmh, 30);
});

for (const id of ['konkan', 'pamban']) {
  for (const look of OPPOSING_LOOKS) {
    for (const coin of [0.2, 0.8]) {
      test(`FB11 ${id}, ${look.id}, coin ${coin}: one train per section, the crossing always resolves`, () => {
        const r = routes[id];
        const pick = OPPOSING_LOOKS.indexOf(look) / OPPOSING_LOOKS.length + 0.01;
        const len = 220;
        const plan = planOf(r, { pick, coin, kind: 'express', len });
        assert.ok(plan, 'a crossing is planned');
        Object.assign(plan, crossingState());
        const [tr] = createAiTrains([opposingDef(plan)], () => plan.oppLength);
        const st = createSignalling(r, { holdChance: 0 });
        const stopIdx = r.journey.stops.findIndex((x) => x.stationId === plan.stationId);
        const marker = r.journey.stops[stopIdx].marker;
        const diverge = crossingDiverge(plan);
        let front = r.journey.startDistance;
        let v = 0;
        let state = 'run'; // run → dwell → on
        let dwellT = 0;
        let waited = 0;
        const dt = 0.1;
        const west = [r.stations[0].platformEnd, plan.westFoul]; // section origin – X
        const east = [plan.eastFoul, r.stations[r.stations.length - 1].platformStart]; // section X – destination
        const inSec = (a, b, [x, y]) => b > x && a < y;
        for (let t = 0; t < 1800 && front < plan.upStarter + 1500; t += dt) {
          const step = stepSingleCrossing(plan, tr, { front, rear: front - len, dwelling: state === 'dwell', dt, t });
          const aiSpans = tr.state === 'running' || tr.state === 'arrived' ? [[tr.front, tr.front + tr.length]] : [];
          const done = state === 'on';
          updateSignalling(st, { front, speed: v, dt, stopIndex: done ? stopIdx + 1 : stopIdx, rightAway: done ? [...Array(stopIdx + 1).keys()] : [...Array(stopIdx).keys()], dwellDone: state === 'dwell' && dwellT > 26, aiSpans, aheadSpans: crossingHoldSpans(plan, step), diverge, ghostSpans: [] });
          if (state === 'dwell') {
            dwellT += dt;
            if (dwellT >= 30) state = 'on';
          } else {
            const red = st.up.find((x) => x.s > front && x.aspect === 'red');
            const toRed = red ? red.s - 20 - front : Infinity;
            const toMarker = state === 'run' ? marker - front : Infinity;
            const lim = front > plan.fanStart - 300 && front - len < plan.fanEnd ? 8 : 22;
            v = Math.min(lim, Math.sqrt(2 * 0.4 * Math.max(0, Math.min(toRed, toMarker))));
            if (state === 'run' && toMarker < 0.5) {
              state = 'dwell';
              v = 0;
            }
            if (v < 0.1 && state !== 'dwell') waited += dt;
          }
          front += v * dt;
          stepAiTrains([tr], dt, t, { limits: r.speedLimits, playerFront: front });
          if (tr.state === 'running') {
            const [a, b] = [tr.front, tr.front + tr.length];
            for (const sec of [west, east]) assert.ok(!(inSec(a, b, sec) && inSec(front - len, front, sec)), `${id}: two trains in one section at t ${t.toFixed(0)} (player ${front.toFixed(0)}, other ${a.toFixed(0)}–${b.toFixed(0)})`);
            if (plan.playerLoop && state !== 'on') assert.ok(!(a < plan.westFoul && b > plan.westFoul && front - len < plan.westFoul), 'the other train passes the west points only with the player clear in the loop');
          }
        }
        assert.ok(front >= plan.upStarter + 1500, `${id}: the player never got away from the crossing (front ${front.toFixed(0)}, other ${tr.state} at ${tr.front.toFixed(0)})`);
        assert.ok(plan.released, "the other train was released");
        assert.ok(waited < 240, `waited ${waited.toFixed(0)} s at signals`);
        for (const sig of st.up) assert.notEqual(sig.spad, true, `SPAD at ${sig.s}`);
      });
    }
  }
}
