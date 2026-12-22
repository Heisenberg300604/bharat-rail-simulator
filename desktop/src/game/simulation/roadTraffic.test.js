// Road traffic (IDM) tests (run with: npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTraffic, stepTraffic, placeAlongLane } from './roadTraffic.js';

// The original stepTraffic (before it reused scratch lists), kept as the reference:
// the allocation-free version must give bit-identical results.
const IDM = { a: 1.3, b: 2.2, T: 1.2, s0: 2.2 };
function idmAccel(v, v0, gap, dv) {
  const sStar = IDM.s0 + Math.max(0, v * IDM.T + (v * dv) / (2 * Math.sqrt(IDM.a * IDM.b)));
  const free = 1 - Math.pow(v / Math.max(v0, 0.1), 4);
  const inter = gap > 0.01 ? (sStar / gap) ** 2 : 100;
  return IDM.a * (free - inter);
}
function referenceStep(traffic, dt, stops = {}) {
  const byLane = new Map();
  for (const veh of traffic.vehicles) {
    if (!veh.active) continue;
    if (!byLane.has(veh.lane)) byLane.set(veh.lane, []);
    byLane.get(veh.lane).push(veh);
  }
  for (const lane of traffic.lanes) {
    const list = (byLane.get(lane.id) ?? []).sort((a, b) => b.d - a.d);
    const laneStops = stops[lane.id] ?? [];
    for (let i = 0; i < list.length; i++) {
      const veh = list[i];
      const leader = list[i - 1];
      let gap = leader ? leader.d - leader.length / 2 - (veh.d + veh.length / 2) : Infinity;
      let dv = leader ? veh.v - leader.v : 0;
      for (const sd of laneStops) {
        const toLine = sd - (veh.d + veh.length / 2);
        const canStop = toLine > (veh.v * veh.v) / (2 * 4.5) - 0.5;
        if (toLine > -0.5 && canStop && toLine < gap) {
          gap = Math.max(0.01, toLine + IDM.s0 * 0.4);
          dv = veh.v;
        }
      }
      const acc = Math.max(-7, idmAccel(veh.v, veh.v0, gap, dv));
      veh.v = Math.max(0, veh.v + acc * dt);
      veh.d += veh.v * dt;
      veh.waiting = veh.v < 0.3 ? veh.waiting + dt : 0;
    }
    for (const veh of list) {
      if (veh.d - veh.length / 2 <= lane.length) continue;
      const entryClear = list.every((o) => o === veh || o.d > veh.length + 12 + o.length / 2 || o.d > lane.length);
      if (entryClear) {
        veh.d = 0;
        veh.v = veh.v0 * 0.85;
      }
    }
  }
  return traffic;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A fleet like Road.jsx builds: a long highway pair and two short crossing lanes. */
function makeFleet(seed) {
  const rand = rng(seed);
  const lanes = [
    { id: 'up', length: 5200 },
    { id: 'down', length: 5200 },
    { id: 'x0A', length: 180 },
    { id: 'x0B', length: 180 },
  ];
  const vehicles = [];
  const counts = { up: 60, down: 60, x0A: 8, x0B: 8 };
  for (const l of lanes) {
    for (const d of placeAlongLane(l.length, counts[l.id], rand)) {
      vehicles.push({ lane: l.id, d, type: 'car', length: 3 + rand() * 9, v0: (20 + rand() * 60) / 3.6 });
    }
  }
  // two exact ties in d, so the tie order (vehicle order) is exercised
  vehicles.push({ lane: 'x0A', d: vehicles.find((v) => v.lane === 'x0A').d, type: 'bike', length: 2, v0: 9 });
  vehicles.push({ lane: 'up', d: 100, type: 'car', length: 4, v0: 15 }, { lane: 'up', d: 100, type: 'car', length: 4, v0: 16 });
  return createTraffic(lanes, vehicles);
}

const STOPS = { x0A: [80], x0B: [92] };

test('stepTraffic matches the original implementation exactly (gates opening and closing)', () => {
  for (const seed of [1, 7, 42]) {
    const a = makeFleet(seed);
    const b = makeFleet(seed);
    for (let i = 0; i < 6000; i++) {
      const dt = i % 97 === 0 ? 0.2 : 1 / 60; // a few long steps, like the reduced far-away rate
      const shut = Math.floor(i / 900) % 2 === 1;
      stepTraffic(a, dt, shut ? STOPS : undefined);
      referenceStep(b, dt, shut ? STOPS : undefined);
    }
    assert.deepStrictEqual(a.vehicles, b.vehicles);
  }
});

test('stepTraffic follows changes in membership (inactive vehicles) like the original', () => {
  const a = makeFleet(3);
  const b = makeFleet(3);
  for (let i = 0; i < 2000; i++) {
    if (i === 500) for (const t of [a, b]) t.vehicles[5].active = false;
    if (i === 1200) for (const t of [a, b]) t.vehicles[5].active = true;
    stepTraffic(a, 1 / 60, STOPS);
    referenceStep(b, 1 / 60, STOPS);
  }
  assert.deepStrictEqual(a.vehicles, b.vehicles);
});

test('vehicles queue behind a closed gate and keep their order', () => {
  const t = createTraffic(
    [{ id: 'x', length: 400 }],
    [0, 20, 40, 60].map((d) => ({ lane: 'x', d, type: 'car', length: 4, v0: 12 })),
  );
  for (let i = 0; i < 60 * 60; i++) stepTraffic(t, 1 / 60, { x: [200] });
  const ds = t.vehicles.map((v) => v.d).sort((p, q) => q - p);
  assert.ok(ds[0] + 2 <= 200.5, `leader stopped before the line (${ds[0]})`);
  for (let i = 1; i < ds.length; i++) assert.ok(ds[i - 1] - ds[i] > 4, 'no overlap in the queue');
  assert.ok(t.vehicles.every((v) => v.v < 0.3 && v.waiting > 1));
});

test('the reduced (5 Hz) rate stays stable: no overlaps, no negative speed', () => {
  const t = makeFleet(11);
  for (let i = 0; i < 5 * 600; i++) stepTraffic(t, 0.2, Math.floor(i / 150) % 2 ? STOPS : undefined);
  for (const v of t.vehicles) {
    assert.ok(Number.isFinite(v.d) && Number.isFinite(v.v) && v.v >= 0);
  }
  for (const id of ['up', 'down', 'x0A', 'x0B']) {
    const lane = t.vehicles.filter((v) => v.lane === id && v.d > 30).sort((p, q) => q.d - p.d);
    for (let i = 1; i < lane.length; i++) {
      const gap = lane[i - 1].d - lane[i - 1].length / 2 - (lane[i].d + lane[i].length / 2);
      assert.ok(gap > -0.5, `${id}: vehicles overlap (${gap.toFixed(2)} m)`);
    }
  }
});

test('kerbside vehicles: traffic passes a slow bullock cart, which still stops at a closed gate', () => {
  const t = createTraffic([{ id: 'x', length: 2000 }], [
    { type: 'cart', lane: 'x', d: 100, length: 5.5, v0: 8 / 3.6, kerb: true },
    { type: 'car', lane: 'x', d: 60, length: 3.9, v0: 60 / 3.6 },
  ]);
  for (let i = 0; i < 60 * 30; i++) stepTraffic(t, 1 / 60);
  const [cart, car] = t.vehicles;
  assert.ok(car.d > cart.d + 100, `the car went past (car ${car.d.toFixed(0)}, cart ${cart.d.toFixed(0)})`);
  assert.ok(car.v > 50 / 3.6, 'and kept its speed');
  const g = createTraffic([{ id: 'x', length: 2000 }], [{ type: 'cart', lane: 'x', d: 100, length: 5.5, v0: 8 / 3.6, kerb: true }]);
  for (let i = 0; i < 60 * 120; i++) stepTraffic(g, 1 / 60, { x: [150] });
  assert.ok(g.vehicles[0].d + 5.5 / 2 < 150.5 && g.vehicles[0].v < 0.1, 'stopped at the gate');
});
