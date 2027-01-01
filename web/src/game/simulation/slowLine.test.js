import test from 'node:test';
import assert from 'node:assert/strict';
import { planSlowLine, slowLineLimits, slowLineJoints, expressSpans, overtakerDef, spawnExpress, SLOW_LINE } from './slowLine.js';
import { createSignalling, updateSignalling, addRunSignal } from './signalling.js';
import { createAiTrains, stepAiTrains } from './aiTraffic.js';
import { divergePoints } from './reception.js';
import { ROUTE_DEFS, getRouteDef } from '../routes/index.js';
import { buildRoute } from '../routes/buildRoute.js';
import { NETWORK } from '../network/indiaNetwork.js';
import { allLegs } from '../network/planner.js';
import { legId } from '../network/generateLeg.js';
import { EXTRA_UP_OFFSET } from '../routes/stationLayouts.js';

const FAN = 260; // EXTRA_LINE.fan (world/trackLayout.js imports Three-free route data only, but keep this test light)
const ndls = buildRoute(ROUTE_DEFS.find((r) => r.id === 'ndls-gzb'));
const base = (r = ndls) => ({
  double: !!r.double,
  extraLines: r.extraLines ?? [],
  fan: FAN,
  stations: r.stations,
  signals: r.signals,
  startFront: r.journey.startDistance,
  destinationId: r.journey.destinationId,
  bufferStop: r.journey.bufferStop,
  rand: () => 0,
});
const smooth = (a, b, s) => {
  const t = Math.min(1, Math.max(0, (s - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// the slow line's lateral offset, as world/trackLayout.js buildExtraLines draws it
const offsetOf = (plan) => (s) => EXTRA_UP_OFFSET * Math.min(smooth(plan.a0, plan.from, s), 1 - smooth(plan.to, plan.b1, s));

test('slow line: Delhi sends the player onto the up slow line 2.45–5.55 km, its signals copied, with a new exit signal', () => {
  const plan = planSlowLine(base());
  assert.ok(plan);
  assert.equal(plan.from, 2450);
  assert.equal(plan.to, 5550);
  assert.equal(plan.a0, 2450 - FAN);
  assert.equal(plan.enterS, 920); // the automatic signal before the points shows the route
  assert.deepEqual(plan.copies, [2600, 4120]);
  assert.ok(plan.addExit);
  assert.equal(plan.exitS, 5550 - SLOW_LINE.exitBack);
  assert.ok(plan.exitS < plan.merge);
  assert.ok(plan.express.stopFront > plan.b1 + SLOW_LINE.express.minRun);
  const [on, off] = slowLineLimits(plan);
  assert.equal(on.kmh, 30);
  assert.equal(on.from, plan.a0);
  assert.equal(off.to, plan.b1);
});

test('slow line: none on a single line, when the dice say no, or near this run\u2019s crossovers', () => {
  assert.equal(planSlowLine({ ...base(), double: false }), null);
  assert.equal(planSlowLine({ ...base(), rand: () => 0.99 }), null);
  assert.equal(planSlowLine({ ...base(), avoid: [{ from: 2000, to: 2150 }] }), null);
  assert.equal(planSlowLine({ ...base(), startFront: 1000 }), null); // no signal left between the start and the points
});

test('slow line: every classic route and network leg (both ways) gives a sound plan wherever one is possible', () => {
  const ids = [...ROUTE_DEFS.map((d) => d.id)];
  for (const { leg } of allLegs(NETWORK)) ids.push(legId(leg.from, leg.to), legId(leg.to, leg.from));
  let planned = 0;
  for (const id of ids) {
    const r = buildRoute(getRouteDef(id));
    const plan = planSlowLine({ ...base(r), chance: 1 });
    if (!plan) continue;
    planned++;
    const x = r.extraLines[plan.lineIndex];
    assert.equal(x.side, 'up', id);
    assert.ok(x.to - x.from >= SLOW_LINE.quietMin, id);
    assert.equal(plan.quiet, x.to - x.from < SLOW_LINE.minLength, id); // V3: short lines are quiet runs
    assert.ok(plan.enterS < plan.a0 && plan.enterS > r.journey.startDistance, id);
    for (const s of plan.copies) assert.ok(s > plan.a0 && s < plan.b1, id);
    assert.ok(plan.exitS > plan.from && plan.exitS < plan.merge, `${id}: exit ${plan.exitS}`);
    for (const st of r.stations) assert.ok(st.platformEnd < plan.a0 || st.platformStart > plan.b1, `${id}: ${st.id} on the stretch`);
    if (plan.quiet) {
      assert.equal(plan.express, null, id);
      continue;
    }
    assert.ok(plan.express.stopFront >= plan.b1 + SLOW_LINE.express.minRun, id);
    const halt = plan.express.throughHalt && r.stations.find((s) => s.id === plan.express.throughHalt);
    if (halt) assert.ok(plan.express.stopFront > halt.platformEnd + SLOW_LINE.express.length, `${id}: the express vanishes beyond ${halt.id}`);
  }
  assert.ok(planned > 50, `only ${planned} routes can send the player onto a slow line`);
});

test('slow line: turnout joints sit at the heels and where the tracks are a gauge apart', () => {
  const plan = planSlowLine(base());
  const off = offsetOf(plan);
  const j = slowLineJoints(plan, off);
  assert.deepEqual(j.map((x) => x.kind), ['heel', 'frog', 'frog', 'heel']);
  assert.ok(Math.abs(off(j[1].s) - 1.676) < 0.01);
  assert.ok(Math.abs(off(j[2].s) - 1.676) < 0.01);
  assert.ok(j[0].s < j[1].s && j[1].s < plan.from && j[2].s > plan.to && j[2].s < j[3].s);
});

test('slow line: the express holds the exit signal until it is past the junction, then occupies the line ahead', () => {
  const plan = planSlowLine(base());
  const tr = { state: 'running', length: 400, front: plan.from };
  let sp = expressSpans(plan, tr);
  assert.ok(sp.hold && !sp.ahead && sp.ghost); // on the stretch, beside the player
  tr.front = plan.merge + 100;
  sp = expressSpans(plan, tr);
  assert.ok(sp.hold && sp.ahead); // straddling the junction
  assert.equal(sp.ahead[0], plan.merge);
  tr.front = plan.merge + 600;
  sp = expressSpans(plan, tr);
  assert.ok(!sp.hold && sp.ahead); // clear of it
  assert.deepEqual(expressSpans(plan, { ...tr, state: 'waiting' }), { ahead: null, hold: null, ghost: null });
});

test('slow line: the express appears out of sight behind once the whole train is on the slow line, or not at all if too late', () => {
  const plan = planSlowLine(base());
  const [tr] = createAiTrains([overtakerDef(plan)], () => 420);
  assert.equal(spawnExpress(plan, tr, plan.from + 300, plan.from - 100, 50), false); // rear still on the points
  assert.equal(spawnExpress(plan, tr, plan.from + 800, plan.from + 100, 60), true);
  assert.equal(tr.front, plan.from + 800 - SLOW_LINE.express.behind);
  assert.equal(tr.departAt, 60);
  const [late] = createAiTrains([overtakerDef(plan)], () => 420);
  spawnExpress(plan, late, plan.exitS - 100, plan.exitS - 600, 60);
  assert.equal(late.state, 'off');
});

test('slow line: the express starts at speed and leaves the world at its stop point without braking', () => {
  const plan = planSlowLine(base());
  const [tr] = createAiTrains([overtakerDef(plan)], () => 420);
  spawnExpress(plan, tr, plan.from + 800, plan.from + 100, 0);
  const opts = { limits: [], playerFront: plan.from + 800 };
  stepAiTrains([tr], 1 / 60, 1, opts);
  assert.equal(tr.state, 'running');
  assert.ok(Math.abs(tr.speed - plan.express.kmh / 3.6) < 0.5);
  let minSpeed = Infinity;
  for (let i = 0; i < 60 * 600 && tr.state === 'running'; i++) {
    stepAiTrains([tr], 1 / 60, 1 + i / 60, opts);
    if (tr.state === 'running') minSpeed = Math.min(minSpeed, tr.speed);
  }
  assert.equal(tr.state, 'gone');
  assert.ok(minSpeed > plan.express.kmh / 3.6 - 1);
});

test('slow line signals: route indicator at the signal before the points, copies, exit held, main posts show the express', () => {
  const plan = planSlowLine(base());
  const st = createSignalling(ndls, { holdChance: 0 });
  for (const sig of st.up) if (plan.copies.includes(sig.s)) sig.ghost = true;
  const exit = addRunSignal(st, ndls, { s: plan.exitS, lat: 12.8, name: 'Slow line exit' });
  assert.equal(exit.id, ndls.signals.length);
  assert.ok(st.up.every((x, i) => i === 0 || st.up[i - 1].s <= x.s));
  st.mainUp = st.up.filter((x) => !x.added);
  const ctx = { front: 500, speed: 20, dt: 1 / 60, stopIndex: 0, rightAway: [0], dwellDone: false, aiSpans: [], aheadSpans: [], diverge: divergePoints(null, null, plan), ghostSpans: [] };
  updateSignalling(st, ctx);
  const enter = st.up.find((x) => x.s === plan.enterS);
  assert.equal(enter.aspect, 'yellow');
  assert.equal(enter.indicator, 1);
  // express on the main beside the second copy: the exit is held, the copy before it shows yellow; the main's post at 4120 is red
  const tr = { state: 'running', length: 400, front: 4600 }; // the whole train beyond the post at 4120
  const sp = expressSpans(plan, tr);
  updateSignalling(st, { ...ctx, front: 3000, diverge: [], aheadSpans: [sp.hold], ghostSpans: [sp.ghost] });
  assert.equal(exit.aspect, 'red');
  assert.equal(st.up.find((x) => x.s === 4120).aspect, 'yellow');
  assert.equal(st.up.find((x) => x.s === 4120).ghostAspect, 'red');
  assert.equal(st.up.find((x) => x.s === 2600).ghostAspect, 'yellow');
});

test('slow line: a quick player waits at the exit and joins the main only behind the express', () => {
  const plan = planSlowLine(base());
  const st = createSignalling(ndls, { holdChance: 0 });
  const exit = addRunSignal(st, ndls, { s: plan.exitS, lat: 12.8 });
  st.mainUp = st.up.filter((x) => !x.added);
  const [tr] = createAiTrains([overtakerDef(plan)], () => 420);
  const len = 400;
  let front = plan.from + len + 10;
  let v = 25; // 90 km/h on the slow line
  let waited = 0;
  const dt = 1 / 10;
  for (let t = 0; t < 900 && front < plan.express.stopFront - 50; t += dt) {
    spawnExpress(plan, tr, front, front - len, t);
    const sp = expressSpans(plan, tr);
    updateSignalling(st, { front, speed: v, dt, stopIndex: 0, rightAway: [0], dwellDone: false, aiSpans: [], aheadSpans: [sp.ahead, sp.hold].filter(Boolean), diverge: [], ghostSpans: [] });
    const red = st.up.find((x) => x.s > front && x.aspect === 'red');
    const toRed = red ? red.s - 20 - front : Infinity;
    v = Math.min(25, Math.sqrt(2 * 0.5 * Math.max(0, toRed)));
    if (v < 0.1) waited += dt;
    front += v * dt;
    stepAiTrains([tr], dt, t, { limits: [], playerFront: front });
    if (front > plan.merge) assert.ok(tr.state === 'gone' || tr.front - tr.length > front, `the player is on the main beside or ahead of the express at ${front.toFixed(0)}`);
  }
  assert.ok(waited > 10, `waited only ${waited.toFixed(1)} s at the exit`);
  assert.ok(front > plan.merge);
  assert.notEqual(exit.spad, true);
});

// ---- V3: slow line on more legs ----
const synth = (extra, stations, signals = [{ s: 490 }, { s: 1500 }, { s: 4000 }, { s: 6000 }]) => ({
  double: true,
  extraLines: [extra],
  fan: 260,
  stations,
  signals,
  startFront: 430,
  rand: () => 0,
  destinationId: stations[stations.length - 1].id,
  bufferStop: stations[stations.length - 1].platformEnd + 200,
});
const st = (id, at) => ({ id, platformStart: at, platformEnd: at + 450 });

test('V3: an express runs on through a halt that is too close, and vanishes short of the station after', () => {
  const stations = [st('a', 0), st('halt', 4500), st('c', 12000), st('dest', 20000)];
  const plan = planSlowLine(synth({ side: 'up', from: 2000, to: 4200 }, stations));
  assert.ok(plan && !plan.quiet);
  assert.equal(plan.express.throughHalt, 'halt');
  assert.equal(plan.express.stopFront, 12000 - SLOW_LINE.express.stationGap);
  assert.ok(overtakerDef(plan).passThrough); // it never stops at the halt
});

test('V3: a 1.3–2 km slow line is a quiet run with no express; shorter ones are not used', () => {
  const stations = [st('a', 0), st('b', 9000), st('dest', 20000)];
  const quiet = planSlowLine(synth({ side: 'up', from: 2000, to: 3500 }, stations));
  assert.ok(quiet && quiet.quiet);
  assert.equal(quiet.express, null);
  const tr = { state: 'waiting', departAt: Infinity, front: 0, length: 400 };
  assert.equal(spawnExpress(quiet, tr, 3000, 2800, 10), false); // no express is ever placed
  assert.deepEqual(expressSpans(quiet, { state: 'running', front: 3000, length: 400 }), { ahead: null, hold: null, ghost: null });
  assert.equal(planSlowLine(synth({ side: 'up', from: 2000, to: 3200 }, stations)), null); // 1.2 km: too short
  const full = planSlowLine(synth({ side: 'up', from: 2000, to: 4100 }, stations));
  assert.ok(full && !full.quiet && full.express.throughHalt === null);
});
