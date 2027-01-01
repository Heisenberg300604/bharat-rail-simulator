import test from 'node:test';
import assert from 'node:assert/strict';
import { planReception, platformSideAt, crossoverSpan, receptionOffset, receptionLimit, crossoverJoints, crossoverOffset, RECEPTION } from './reception.js';
import { ROUTE_DEFS } from '../routes/index.js';
import { buildRoute, yardTrackSpans } from '../routes/buildRoute.js';

const ndls = buildRoute(ROUTE_DEFS.find((r) => r.id === 'ndls-gzb'));
const base = () => ({
  double: true,
  stations: ndls.stations,
  destinationId: ndls.journey.destinationId,
  yardSpans: yardTrackSpans(ndls),
  parkedLines: new Set(ndls.parkedTrains.map((p) => p.line)),
  rand: () => 0,
});

test('reception: Ghaziabad takes the free loop next to the island platform, not the occupied one', () => {
  const rec = planReception(base());
  assert.equal(rec.stationId, 'gzb');
  assert.equal(rec.trackId, 'T3'); // T4 holds a parked rake
  assert.equal(rec.side, 1); // the island's edge is on the train's left
  assert.equal(rec.platform, '3');
  assert.equal(rec.kmh, RECEPTION.kmh);
  assert.ok(rec.xTo < Math.min(...base().yardSpans.filter((y) => y.station.id === 'gzb').map((y) => y.fanStart)));
  assert.ok(rec.limitTo >= ndls.stations.find((s) => s.id === 'gzb').platformEnd);
});

test('reception: none on a single line, when the dice say no, or when nothing fits', () => {
  assert.equal(planReception({ ...base(), double: false }), null);
  assert.equal(planReception({ ...base(), rand: () => 0.99 }), null);
  assert.equal(planReception({ ...base(), fits: () => false }), null);
  assert.equal(planReception({ ...base(), parkedLines: new Set(['gzb-T3', 'gzb-T4']) }), null);
});

test('reception: the path leaves the up main, crosses to the down main, then follows the loop', () => {
  const rec = planReception(base());
  const loop = (s) => (s < 7000 ? -5.3 : -17.86);
  const off = receptionOffset(rec, -5.3, loop);
  assert.ok(Math.abs(off(rec.xFrom)) < 1e-9);
  assert.ok(Math.abs(off(rec.xTo - 0.01) + 5.3) < 0.01);
  assert.equal(off(7300), -17.86);
  const mid = off((rec.xFrom + rec.xTo) / 2);
  assert.ok(mid < -2 && mid > -3.3, `half way across: ${mid}`);
  assert.equal(receptionLimit(rec).kmh, RECEPTION.kmh);
});

test('reception: platform side from either edge of an island', () => {
  const pf = [{ id: '1', lat: [1.78, 10.78] }, { id: '2 3', lat: [-7.08, -16.08] }];
  assert.equal(platformSideAt(pf, 0), 1);
  assert.equal(platformSideAt(pf, -5.3), -1);
  assert.equal(platformSideAt(pf, -17.86), 1);
  assert.equal(platformSideAt(pf, -30), 0);
  assert.deepEqual(crossoverSpan(1000), { from: 1000 - RECEPTION.xoGap - RECEPTION.xoLength, to: 1000 - RECEPTION.xoGap });
});

test('reception: every crossover on every route is clear of level crossings, bridges and tunnels', async () => {
  const { crossoverAvoid } = await import('./reception.js');
  for (const def of ROUTE_DEFS) {
    const r = buildRoute(def);
    if (!r.double) continue;
    const avoid = crossoverAvoid(r);
    for (const st of r.stations) {
      const fans = yardTrackSpans(r).filter((y) => y.station === st && y.track.offset < 0 && !y.atStart).map((y) => y.fanStart);
      if (!fans.length) continue;
      const xo = crossoverSpan(Math.min(...fans), avoid);
      for (const a of avoid) assert.ok(a.to < xo.from - 19 || a.from > xo.to + 19, `${r.id} ${st.id}: crossover ${xo.from}-${xo.to} hits ${a.from}-${a.to}`);
    }
  }
});

test('the crossover has two turnouts for the wheel sound: switch, nose, nose, switch, with the noses where the rails cross', () => {
  const span = { from: 6602, to: 6732 };
  const j = crossoverJoints(span, -5.3);
  assert.deepEqual(j.map((x) => x.kind), ['heel', 'frog', 'frog', 'heel']);
  for (let i = 1; i < 4; i++) assert.ok(j[i].s > j[i - 1].s);
  assert.ok(j[0].s >= span.from && j[3].s <= span.to);
  const off = crossoverOffset(span, -5.3);
  assert.ok(Math.abs(off(j[1].s) + 1.676) < 0.01, 'one gauge off the up main');
  assert.ok(Math.abs(off(j[2].s) + 5.3 - 1.676) < 0.01, 'one gauge from the down main');
});

// ---- FB7: leaving from a loop platform ----
import { planDeparture, departureAvoid, departureCrossoverSpan, departurePathOffset, departureLimit, divergePoints, DEPARTURE, departureSlideAvoid, slidDepartureSpan, departureSignalMove, freeableParkedLines } from './reception.js';
import { getRouteDef } from '../routes/index.js';
import { NETWORK } from '../network/indiaNetwork.js';
import { allLegs } from '../network/planner.js';
import { legId } from '../network/generateLeg.js';

const depBase = (r = ndls) => ({
  double: !!r.double,
  stations: r.stations,
  yardSpans: yardTrackSpans(r),
  parkedLines: new Set((r.parkedTrains ?? []).map((p) => p.line)),
  avoid: departureAvoid(r),
  rand: () => 0,
});

test('departure: New Delhi starts on the free loop (PF 4), never the occupied one, never platform 2', () => {
  const dep = planDeparture(depBase());
  assert.equal(dep.stationId, 'ndls');
  assert.equal(dep.trackId, 'T4'); // T3 holds a parked rake
  assert.equal(dep.platform, '4');
  assert.equal(dep.side, -1); // platform 4 is on the train's right
  assert.equal(dep.limitFrom, 0);
  assert.equal(dep.limitTo, dep.xTo);
  assert.equal(departureLimit(dep).kmh, RECEPTION.kmh);
  const last = Math.max(...yardTrackSpans(ndls).filter((y) => y.station.id === 'ndls' && y.track.offset < 0).map((y) => y.fanEnd));
  assert.ok(dep.xFrom > last, 'crossover beyond the last loop turnout');
  assert.ok(dep.foulFrom < dep.xFrom);
});

test('departure: none on a single line, when the dice say no, when nothing fits or every loop is occupied', () => {
  assert.equal(planDeparture({ ...depBase(), double: false }), null);
  assert.equal(planDeparture({ ...depBase(), rand: () => 0.99 }), null);
  assert.equal(planDeparture({ ...depBase(), fits: () => false }), null);
  const hwh = buildRoute(ROUTE_DEFS.find((r) => r.id === 'howrah-bandel'));
  assert.equal(planDeparture(depBase(hwh)), null); // both Howrah loops have parked rakes
  for (const id of ['konkan', 'pamban']) assert.equal(planDeparture(depBase(buildRoute(ROUTE_DEFS.find((r) => r.id === id)))), null);
  assert.equal(DEPARTURE.chance, 0.5);
});

test('departure: the path follows the loop, joins the down main, then crosses smoothly to the up main', () => {
  const dep = planDeparture(depBase());
  const loop = (s) => (s < 600 ? -23.16 : s < 830 ? -23.16 + (17.86 * (s - 600)) / 230 : -5.3);
  const off = departurePathOffset(dep, -5.3, loop);
  assert.equal(off(300), -23.16);
  assert.equal(off(dep.xFrom - 1), -5.3);
  assert.ok(Math.abs(off(dep.xTo)) < 1e-9);
  assert.ok(Math.abs(off(dep.xTo + 500)) < 1e-9);
  let prev = off(dep.xFrom - 5);
  for (let s = dep.xFrom - 5; s <= dep.xTo + 5; s += 0.5) {
    const o = off(s);
    assert.ok(Math.abs(o - prev) < 0.12, `step at ${s}: ${prev} → ${o}`);
    prev = o;
  }
});

test('departure: every exit crossover (classic routes and every network leg, both ways) is clear of crossings, bridges, tunnels and extra lines', () => {
  const ids = [...ROUTE_DEFS.map((d) => d.id)];
  for (const { leg } of allLegs(NETWORK)) ids.push(legId(leg.from, leg.to), legId(leg.to, leg.from));
  let planned = 0;
  for (const id of ids) {
    const r = buildRoute(getRouteDef(id));
    if (!r.double) continue;
    const avoid = departureAvoid(r);
    const dep = planDeparture(depBase(r));
    if (!dep) continue;
    planned++;
    for (const a of avoid) assert.ok(a.to < dep.xFrom - 19 || a.from > dep.xTo + 9, `${id}: crossover ${dep.xFrom}-${dep.xTo} hits ${a.from}-${a.to}`);
    assert.ok(dep.xTo < r.stations[1].platformStart - 1500, `${id}: too near the next station`);
  }
  assert.ok(planned > 20, `departures possible on ${planned} routes`);
  assert.equal(departureCrossoverSpan(1000, [{ from: 1100, to: 1200 }]), null);
});

test('divergePoints: a departure turns left (to the up main), a reception right', () => {
  assert.deepEqual(divergePoints({ xFrom: 7000 }, { xFrom: 900 }), [{ s: 900, dir: 1 }, { s: 7000, dir: -1 }]);
  assert.deepEqual(divergePoints(null, null), []);
});

// ---- V2: departure crossover slides out when its usual spot is blocked ----
test('V2: the slid crossover keeps clear of an extra line only at its fans', () => {
  const route = { double: true, extraLines: [{ side: 'up', from: 1210, to: 7638 }], levelCrossings: [], bridges: [], tunnels: [] };
  const whole = departureAvoid(route);
  const fans = departureSlideAvoid(route);
  assert.equal(departureCrossoverSpan(990, whole), null); // the usual spot sits in the fan
  const xo = slidDepartureSpan(990, fans);
  assert.ok(xo && xo.slid);
  assert.ok(xo.from >= 1210 + 20, 'past the fan');
  assert.ok(xo.from - 1030 <= DEPARTURE.slideM);
  assert.equal(slidDepartureSpan(990, [{ from: 900, to: 5000 }]), null); // nowhere free within the slide
});

test('V2: the first automatic stands beyond a slid crossover, or the departure is refused', () => {
  const xo = { from: 1250, to: 1380, slid: true };
  assert.deepEqual(departureSignalMove(xo, 990, [490, 1360, 2460]), { ok: true, move: { from: 1360, to: 1380 + DEPARTURE.signalPast } });
  assert.deepEqual(departureSignalMove(xo, 990, [490, 1729, 2749]), { ok: true, move: null }); // already clear beyond it
  assert.deepEqual(departureSignalMove(xo, 990, [490, 1360, 1560]), { ok: false }); // the next signal too close
  assert.deepEqual(departureSignalMove(xo, 990, [490, 1360, 2460], [{ from: 1470, to: 1500 }]), { ok: false }); // new place on a bridge
});

test('V2: planDeparture slides only with slideAvoid, and leaves an unblocked origin as it was', () => {
  const st = { id: 'a', platformStart: 0, platformEnd: 460, layout: { platforms: [{ id: '3 4', lat: [-15.5, -22] }] } };
  const next = { id: 'b', platformStart: 6000 };
  const yardSpans = [{ station: st, track: { id: 'T3', offset: -17.86 }, atStart: true, fanStart: 860, fanEnd: 990 }];
  const base = { double: true, stations: [st, next], yardSpans, rand: () => 0 };
  const blocked = [{ from: 950, to: 7900 }];
  assert.equal(planDeparture({ ...base, avoid: blocked }), null); // as before FB7 gives up
  const slid = planDeparture({ ...base, avoid: blocked, slideAvoid: [{ from: 950, to: 1210 }], upSignals: [490, 1360, 2460] });
  assert.ok(slid && slid.slid);
  assert.equal(slid.moveSignal.from, 1360);
  assert.equal(slid.moveSignal.to, slid.xTo + DEPARTURE.signalPast);
  const plain = planDeparture({ ...base, avoid: [], slideAvoid: [{ from: 950, to: 1210 }], upSignals: [490, 1360] });
  assert.equal(plain.slid, false);
  assert.equal(plain.moveSignal, null);
  assert.equal(plain.xFrom, 990 + RECEPTION.xoGap);
});

test('V5: only a parked rake at the origin may be left out, never a loop with bankers', () => {
  const parked = [
    { line: 'igp-T3', coaches: 12 },
    { line: 'igp-T4', coaches: 0, loco: 'wag9' },
    { line: 'igp-T4', coaches: 0, loco: 'wag9' },
    { line: 'kyn-T4', coaches: 10 },
  ];
  assert.deepEqual(freeableParkedLines(parked, 'igp'), ['igp-T3']);
  assert.deepEqual(freeableParkedLines(parked, 'kyn'), ['kyn-T4']);
  assert.deepEqual(freeableParkedLines([{ line: 'x-T3', coaches: 6 }, { line: 'x-T3', coaches: 0 }], 'x'), []);
  assert.deepEqual(freeableParkedLines([], 'igp'), []);
});
