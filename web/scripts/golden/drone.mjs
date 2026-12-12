#!/usr/bin/env node
// drone.mjs — golden data for the P7 port of the drone camera (mobile Cameras/Drone.cs = web
// src/game/components/Cameras/drone.js).
//
// Usage: cd web && node scripts/golden/drone.mjs
//
// Imports the REAL web modules (drone.js, simulation/routeMath.js createRoute) and writes
// ../shared/golden-tests/drone.json. Copy it to mobile/Assets/Tests/EditMode/TestData/ (DroneGoldenTests.cs reads
// it from there). Every expected value is COMPUTED here by running the web code, never typed.
//
// The test world: a route of straights and both-hand arcs with a vertical profile (createRoute), and three small
// functions the C# test rebuilds from the numbers written below (they are inputs, not expected values):
//   groundY(s, lat)       = route.heightAt(s) - G.drop + G.amp * sin(s / G.wave) * min(1, |lat| / G.ramp)
//   corridorLimit(s, side)= side > 0 ? C.left + C.swing * sin(s / C.wave) : C.right
//   railY(s)              = RAIL_TOP + route.sample(s).y
// JsonUtility cannot read arrays of arrays: steps are a flat list with a run index.
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

const { createRoute } = await import('../../src/game/simulation/routeMath.js');
const D = await import('../../src/game/components/Cameras/drone.js');

// the web's seeded PRNG (mulberry32, as world/geometry.js seededRandom), so this script is repeatable
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry(20261212);
const range = (lo, hi) => lo + (hi - lo) * rnd();

const segments = [
  { type: 'straight', length: 1500, radius: 0, turn: '' },
  { type: 'arc', length: 900, radius: 1100, turn: 'right' },
  { type: 'straight', length: 700, radius: 0, turn: '' },
  { type: 'arc', length: 1200, radius: 1600, turn: 'left' },
  { type: 'straight', length: 1800, radius: 0, turn: '' },
];
const profile = [
  { s: 0, z: 210 },
  { s: 1400, z: 214.5 },
  { s: 2600, z: 206.25 },
  { s: 4200, z: 222 },
  { s: 6100, z: 219 },
];
const G = { drop: 0.9, amp: 3.5, wave: 260, ramp: 60 };
const C = { left: 1650, swing: 220, wave: 700, right: 1200 };
const RAIL_TOP = 0.66;

const route = createRoute(
  segments.map((d) => (d.type === 'arc' ? { type: 'arc', length: d.length, radius: d.radius, turn: d.turn } : { type: 'straight', length: d.length })),
  {},
  profile,
);
const _p = {};
const ctx = {
  route,
  groundY: (s, lat) => route.heightAt(s) - G.drop + G.amp * Math.sin(s / G.wave) * Math.min(1, Math.abs(lat) / G.ramp),
  corridorLimit: (s, side) => (side > 0 ? C.left + C.swing * Math.sin(s / C.wave) : C.right),
  railY: (s) => RAIL_TOP + route.sample(s, _p).y,
};

const state = (d) => ({
  x: d.x, y: d.y, z: d.z, vx: d.vx, vy: d.vy, vz: d.vz, yaw: d.yaw, pitch: d.pitch, roll: d.roll,
  s: d.s, lat: d.lat, height: d.height, speed: d.speed,
  hasFollow: !!d.follow, fds: d.follow ? d.follow.ds : 0, flat: d.follow ? d.follow.lat : 0, fh: d.follow ? d.follow.h : 0,
});

// ---- route samples (the C# path must match createRoute.sample before anything else can)
const samples = [];
for (const s of [-50, 0, 1, 750, 1500, 1950.5, 2400, 2750, 3100, 3700, 4300, 5000, 6100, 6200]) {
  const p = route.sample(s, {});
  samples.push({ s, x: p.x, z: p.z, y: p.y, heading: p.heading, lx: p.lx, lz: p.lz });
}

// ---- projectToRoute / routePoint
const projections = [];
const routePoints = [];
for (let i = 0; i < 40; i++) {
  const s = range(0, route.length);
  const lat = range(-1300, 1300) * (i % 3 === 0 ? 0.05 : 1);
  const q = D.routePoint(route, s, lat);
  routePoints.push({ s, lat, x: q.x, z: q.z });
  const guess = s + range(-300, 300);
  const pr = D.projectToRoute(route, q.x, q.z, guess);
  projections.push({ x: q.x, z: q.z, guess, s: pr.s, lat: pr.lat });
}

// ---- confine: points everywhere (below ground, over the track, above the ceiling, outside the corridor)
const confines = [];
for (let i = 0; i < 40; i++) {
  const s = range(0, route.length);
  const lat = i % 5 === 0 ? range(-3, 3) : range(-2000, 2000);
  const q = D.routePoint(route, s, lat);
  const d = D.createDrone();
  d.x = q.x + range(-20, 20);
  d.z = q.z + range(-20, 20);
  d.y = route.heightAt(s) + range(-40, 320);
  d.vx = range(-20, 20);
  d.vy = range(-10, 10);
  d.vz = range(-20, 20);
  d.s = s + range(-80, 80);
  const before = state(d);
  D.confine(d, ctx);
  confines.push({ before, after: state(d) });
}

// ---- runs: a scripted sequence of fly / settle / follow steps from a start, every state recorded
const runs = [];
const phases = []; // one entry per plan phase: the op, its inputs and how many steps (n) of dt
const checks = []; // the expected state after step i (0-based) of a phase
const KEYS = ['fwd', 'back', 'left', 'right', 'up', 'down', 'boost'];
function run(name, start, plan) {
  const d = D.createDrone();
  const q = D.routePoint(route, start.s, start.lat);
  Object.assign(d, { x: q.x, z: q.z, y: start.y, s: start.s, yaw: start.yaw, pitch: start.pitch ?? 0 });
  D.confine(d, ctx);
  const index = runs.length;
  const trainS0 = start.trainS ?? start.s + 40;
  runs.push({ name, trainS: trainS0, start: state(d) });
  let trainS = trainS0;
  for (const st of plan) {
    const ph = {
      run: index, index: phases.length, op: st.op, n: st.n, dt: st.dt ?? 1 / 60, wheel: st.wheel ?? 0,
      trainSpeed: st.trainSpeed ?? 0, scale: st.scale ?? 1, tx: st.tx ?? 0, ty: st.ty ?? 0, tz: st.tz ?? 0, k: st.k ?? 0,
    };
    for (const k of KEYS) ph[k] = !!st[k];
    phases.push(ph);
    const input = { wheel: ph.wheel };
    for (const k of KEYS) input[k] = ph[k];
    for (let i = 0; i < st.n; i++) {
      const dt = ph.dt;
      if (st.op === 'fly') D.fly(d, input, dt, ctx);
      else if (st.op === 'settle') D.settle(d, dt, ctx);
      else if (st.op === 'capture') D.captureFollow(d, trainS, ctx);
      else if (st.op === 'follow') {
        trainS += ph.trainSpeed * dt;
        D.followTrain(d, trainS, dt, ctx, ph.scale);
      } else if (st.op === 'turn') {
        const a = D.aimAt(d, ph.tx, ph.ty, ph.tz);
        D.turnTowards(d, a.yaw, a.pitch, ph.k);
      }
      // every step of short phases, every 10th of long ones, and always the last
      if (st.n <= 12 || i % 10 === 9 || i === st.n - 1) checks.push({ phase: ph.index, i, trainS, after: state(d) });
    }
  }
}

// forward, strafe, climb, boost, wheel, then hover
run('cruise on the straight then hover', { s: 500, lat: 50, y: 230, yaw: 0 }, [
  { op: 'fly', n: 1, fwd: true },
  { op: 'fly', n: 300, fwd: true },
  { op: 'fly', n: 120, fwd: true, right: true },
  { op: 'fly', n: 90, up: true, left: true, boost: true },
  { op: 'fly', n: 6, wheel: 120 },
  { op: 'fly', n: 6, wheel: -300, back: true },
  { op: 'settle', n: 300 },
]);
// dive into the ground and over the track: confine lifts it to the clearance
run('dive onto the line on the curve', { s: 2000, lat: 30, y: 240, yaw: -1.2, pitch: -0.3 }, [
  { op: 'fly', n: 240, down: true, boost: true, left: true },
  { op: 'fly', n: 200, down: true, right: true },
  { op: 'fly', n: 30, down: true, dt: 0.1 },
]);
// fly sideways out of the corridor at boost: confine holds it at the limit
run('boost out to the corridor edge', { s: 4500, lat: 900, y: 300, yaw: 2.3 }, [
  { op: 'fly', n: 600, left: true, boost: true, fwd: true, dt: 1 / 30 },
  { op: 'fly', n: 200, up: true, boost: true, dt: 0.05 },
]);
// follow the moving train round both curves, nearer and farther (wheel scale)
run('follow round the curves', { s: 1300, lat: -25, y: 235, yaw: 0.5, trainS: 1340 }, [
  { op: 'capture', n: 1 },
  { op: 'follow', n: 600, trainSpeed: 33, dt: 1 / 30 },
  { op: 'follow', n: 10, trainSpeed: 33, scale: 1.1, dt: 1 / 30 },
  { op: 'follow', n: 10, trainSpeed: 33, scale: 0.85, dt: 1 / 30 },
  { op: 'follow', n: 2400, trainSpeed: 38, dt: 1 / 60 },
]);
// follow without capturing first (followTrain captures itself), with a zero step
run('follow from nothing', { s: 800, lat: 12, y: 222, yaw: 1, trainS: 760 }, [
  { op: 'follow', n: 1, trainSpeed: 20, dt: 0 },
  { op: 'follow', n: 120, trainSpeed: 20, scale: 3, dt: 1 / 60 },
  { op: 'follow', n: 60, trainSpeed: 20, scale: 0.2, dt: 1 / 60 },
]);
// turnTowards a target (the 'train' look), the short way round
run('turn to watch', { s: 3000, lat: 80, y: 250, yaw: 3.0, pitch: 0.2 }, [
  { op: 'turn', n: 30, tx: 2500, ty: 215, tz: -900, k: 0.07 },
  { op: 'turn', n: 1, tx: -400, ty: 260, tz: 1200, k: 1 },
]);

// ---- aimAt / turnTowards / nextDroneMode on plain numbers
const aims = [];
for (let i = 0; i < 20; i++) {
  const d = { x: range(-500, 500), y: range(0, 300), z: range(-500, 500), yaw: range(-7, 7), pitch: range(-1.5, 1) };
  const t = { x: range(-500, 500), y: range(0, 300), z: range(-500, 500) };
  const a = D.aimAt(d, t.x, t.y, t.z);
  const k = rnd();
  const before = { yaw: d.yaw, pitch: d.pitch };
  D.turnTowards(d, a.yaw, a.pitch, k);
  aims.push({ dx: d.x, dy: d.y, dz: d.z, tx: t.x, ty: t.y, tz: t.z, yaw0: before.yaw, pitch0: before.pitch, k, aimYaw: a.yaw, aimPitch: a.pitch, yaw: d.yaw, pitch: d.pitch });
}
const modes = D.DRONE_MODES.map((m) => ({ mode: m, next: D.nextDroneMode(m), label: D.DRONE_MODE_LABELS[m] }));

const out = {
  source: 'web/src/game/components/Cameras/drone.js via web/scripts/golden/drone.mjs',
  constants: { ...D.DRONE },
  railTop: RAIL_TOP,
  ground: G,
  corridor: C,
  segments,
  profile,
  routeLength: route.length,
  samples,
  routePoints,
  projections,
  confines,
  runs,
  phases,
  checks,
  aims,
  modes,
};
const file = join(sharedOut, 'drone.json');
writeFileSync(file, JSON.stringify(out, null, 1));
console.log(`drone.json: ${samples.length} samples, ${projections.length} projections, ${confines.length} confines, ${runs.length} runs / ${phases.length} phases (${checks.length} checked states), ${aims.length} aims -> ${file}`);
