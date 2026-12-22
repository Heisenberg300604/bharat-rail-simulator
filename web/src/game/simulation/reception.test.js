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
