#!/usr/bin/env node
// traffic-stats.mjs — golden data for the P2 port of: AI trains, road traffic, run stats, horn reader, weather.
//
// Usage: cd web && node scripts/golden/traffic-stats.mjs
//
// Imports the REAL web modules (src/game/simulation/{aiTraffic,roadTraffic,runStats,hornCodes,weatherTimeline}.js),
// runs scripted scenarios and writes ../shared/golden-tests/traffic-stats.json. Every expected value is COMPUTED
// here, never typed. Copy it to mobile/Assets/Tests/EditMode/TestData/ (the C# test reads it from there).
//
// Conventions (so the C# side sees exactly the same inputs):
//  - dt is Math.fround(1/60): the game's float step; C# promotes it to the identical double.
//  - inputs that C# reads into `float` fields are written with 9 significant digits (round-trips a float32).
//  - outputs are rounded to 12 significant digits to keep the file small (the C# tests allow >= 1e-9 relative).
//  - JsonUtility cannot read null / dictionaries / arrays of arrays: absent values are "" or flags, tables are flat.
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

const { createAiTrains, stepAiTrains, aiSpan } = await import('../../src/game/simulation/aiTraffic.js');
const { createTraffic, stepTraffic, placeAlongLane } = await import('../../src/game/simulation/roadTraffic.js');
const { createRunStats, updateRunStats, comfortRating, summarizeRunStats } = await import('../../src/game/simulation/runStats.js');
const { HORN_TIMING, HORN_CODE_MEANING, blastSymbol, createHornReader, updateHornReader, hasLongBlast } = await import('../../src/game/simulation/hornCodes.js');
const W = await import('../../src/game/simulation/weatherTimeline.js');
const { createTrainState, stepTrain, applyEmergency } = await import('../../src/game/simulation/trainSimulation.js');
const { TRAIN, COACH_TYPES, locoLength, FIXED_TIMESTEP } = await import('../../src/game/config/gameConfig.js');
const { getRouteDef } = await import('../../src/game/routes/index.js');
const { buildRoute } = await import('../../src/game/routes/buildRoute.js');

const f32 = Math.fround;
const DT = f32(FIXED_TIMESTEP); // 1/60 as the game's float
const sig = (x, n = 12) => (Number.isFinite(x) ? Number(x.toPrecision(n)) : x); // output rounding
const f9 = (x) => Number(f32(x).toPrecision(9)); // a float32 as shortest-safe decimal
const MAX_FRAME_DELTA = 0.1; // gameConfig.js (ignore larger browser hiccups)

// the web's own seeded PRNG (world/geometry.js seededRandom == weatherTimeline's rng), written out so this
// script does not need three.js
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

// ============================================================================ AI trains
// gameStore.js lengthOfAiTrain (not exported there): loco + coaches (+ van for freight)
function lengthOfAiTrain(def) {
  const ct = COACH_TYPES[def.type] || COACH_TYPES.lhb;
  const van = def.type === 'boxn' ? (ct.gap ?? 0.5) + COACH_TYPES.bvzi.length : 0;
  return locoLength(def.loco ?? 'wap7') + def.coaches * (ct.length + (ct.gap ?? 0.5)) + van;
}
const stateCode = (tr) => ({ waiting: 0, running: 1, arrived: 2 })[tr.state] * 10000 + tr.haltIndex;

/**
 * Step the trains over their whole run (until all arrived or maxSeconds), sampling every second.
 * defs: [{ id, type, livery, loco, coaches, startFront, stopFront, departAt, maxKmh, length, halts?: [{front, dwell?}] }]
 * playerAt(sec) -> player front (integer metres), held for each whole second.
 */
function aiScenario(name, defs, limits, playerAt, maxSeconds) {
  const lim = limits.map((l) => ({ from: f32(l.from), to: f32(l.to), kmh: f32(l.kmh) }));
  const trains = createAiTrains(defs, (d) => d.length);
  const cols = trains.map(() => ({ front: [], speed: [], dwell: [], code: [], spanHi: [] }));
  const player = [];
  let step = 0;
  let sec = 0;
  for (;;) {
    if (step % 60 === 0) {
      sec = step / 60;
      player.push(playerAt(sec));
      trains.forEach((tr, i) => {
        const c = cols[i];
        c.front.push(sig(tr.front, 11));
        c.speed.push(sig(tr.speed, 11));
        c.dwell.push(sig(tr.dwellLeft, 11));
        c.code.push(stateCode(tr));
        const sp = aiSpan(tr);
        if (sp) {
          if (sp[0] !== tr.front) throw new Error('aiSpan low != front');
        } else if (tr.state !== 'waiting') throw new Error('null span for a train on the track');
        // the span the signalling reads, every 10th second (0 = null span, a waiting train)
        if (sec % 10 === 0) c.spanHi.push(sp ? sig(sp[1], 11) : 0);
      });
      if (trains.every((t) => t.state === 'arrived') || sec >= maxSeconds) break;
    }
    stepAiTrains(trains, DT, step * DT, { limits: lim, playerFront: player[player.length - 1] });
    step++;
  }
  return {
    name,
    dt: DT,
    samples: player.length,
    limits: lim.map((l) => ({ from: f9(l.from), to: f9(l.to), kmh: f9(l.kmh) })),
    player,
    trains: defs.map((d, i) => ({
      id: d.id ?? '',
      type: d.type ?? '',
      livery: d.livery ?? '',
      loco: d.loco ?? '',
      coaches: d.coaches ?? 0,
      startFront: d.startFront,
      stopFront: d.stopFront,
      departAt: d.departAt,
      maxKmh: d.maxKmh,
      length: d.length,
      halts: (d.halts ?? []).map((h) => ({ front: h.front, dwell: h.dwell ?? 0, dwellGiven: h.dwell !== undefined })),
      // after createAiTrains' filter (stopFront < front < startFront) and sort (nearest the start first)
      keptHaltFronts: trains[i].halts.map((h) => h.front),
      keptHaltDwells: trains[i].halts.map((h) => h.dwell ?? 30),
      expect: cols[i],
    })),
  };
}

function aiRouteDefs(route) {
  return route.aiTrains.map((t) => ({ ...t, length: lengthOfAiTrain(t) }));
}

const aiScenarios = [];
{
  const ndls = buildRoute(getRouteDef('net-ndls-agc'));
  const L = ndls.length;
  // the player drives up the line at ~25 m/s, so the AI trains come out of Ghaziabad-end while he is far away
  aiScenarios.push(aiScenario('net-ndls-agc: all three trains, player drives up at 25 m/s', aiRouteDefs(ndls), ndls.speedLimits, (s) => Math.min(L - 100, 40 + 25 * s), 3000));
  // the player stays near the AI start (L-2000): every train must wait, then appear once he is far enough away
  aiScenarios.push(aiScenario('net-ndls-agc: trains wait while the player is near their start', aiRouteDefs(ndls), ndls.speedLimits, (s) => (s < 700 ? L - 2000 : 1000), 3000));
  const bza = buildRoute(getRouteDef('net-bza-vskp'));
  aiScenarios.push(aiScenario('net-bza-vskp: long route, halts (haltAt), 7 speed limits', aiRouteDefs(bza), bza.speedLimits, (s) => Math.min(bza.length - 100, 40 + 20 * s), 4000));
}
// scenarios from simulation.test.js
aiScenarios.push(
  aiScenario(
    'unit: waits until the player is far away, obeys limits, stops at its platform',
    [{ id: 'x', departAt: 5, startFront: 7880, stopFront: 120, maxKmh: 100, length: 240 }],
    [
      { from: 0, to: 500, kmh: 30 },
      { from: 500, to: 3000, kmh: 80 },
      { from: 3000, to: 5000, kmh: 45 },
      { from: 5000, to: 8000, kmh: 100 },
    ],
    (s) => (s < 30 ? 7000 : 400),
    1500,
  ),
  aiScenario('unit: calls at an intermediate halt, waits its dwell, carries on', [{ id: 'h', departAt: 0, startFront: 6000, stopFront: 200, maxKmh: 80, halts: [{ front: 3000, dwell: 20 }], length: 200 }], [], () => 0, 2000),
  // halt edge cases: two outside (front == startFront, front == stopFront) and one at 100 (below the stop) are dropped,
  // the rest are sorted nearest-the-start first, one has no dwell (-> 30 s), a restriction sits just beyond a halt
  aiScenario(
    'unit: halts filtered and sorted, default dwell, limits near a halt',
    [
      {
        id: 'e',
        departAt: 2,
        startFront: 9000,
        stopFront: 400,
        maxKmh: 120,
        length: 300,
        halts: [{ front: 2500, dwell: 12 }, { front: 9000, dwell: 5 }, { front: 6200 }, { front: 400, dwell: 7 }, { front: 100, dwell: 7 }, { front: 4300, dwell: 8 }, { front: 4300, dwell: 11 }], // two halts at the same front keep their order (stable sort)
      },
      { id: 'f', departAt: 100, startFront: 8800, stopFront: 600, maxKmh: 60, length: 450 },
    ],
    [
      { from: 0, to: 1000, kmh: 30 },
      { from: 1000, to: 2490, kmh: 90 },
      { from: 2490, to: 2700, kmh: 20 },
      { from: 2700, to: 6200, kmh: 110 },
      { from: 6200, to: 9000, kmh: 75 },
    ],
    (s) => (s < 50 ? 8500 : 0),
    2500,
  ),
);

// ============================================================================ road traffic (IDM)
const VEH_TYPES = [
  { type: 'car', length: 4.2, speed: [30, 60] },
  { type: 'suv', length: 4.7, speed: [30, 55] },
  { type: 'bike', length: 2.0, speed: [20, 45] },
  { type: 'truck', length: 9.5, speed: [25, 45] },
  { type: 'bus', length: 11.5, speed: [25, 40] },
];

function roadScenario(name, o) {
  const { lanes, vehicles, dt = DT, steps, longEvery = 0, longDt = 0.2, shutPeriod = 0, shutFrom = 0, shutTo = 0, stopLanes = [], stopPos = [], toggles = [], sampleEvery = 60 } = o;
  const traffic = createTraffic(lanes, vehicles);
  const stopsObj = {};
  stopLanes.forEach((id, k) => (stopsObj[id] ??= []).push(stopPos[k]));
  const d = [];
  const v = [];
  const w = [];
  const sample = () => {
    for (const veh of traffic.vehicles) {
      d.push(sig(veh.d, 11));
      v.push(sig(veh.v, 11));
      w.push(sig(veh.waiting, 11));
    }
  };
  let samples = 0;
  for (let i = 0; i <= steps; i++) {
    for (const t of toggles) if (t.step === i) traffic.vehicles[t.vehicle].active = !!t.active;
    if (i % sampleEvery === 0) {
      sample();
      samples++;
    }
    if (i === steps) break;
    const shut = shutPeriod ? Math.floor(i / shutPeriod) % 2 === 1 : i >= shutFrom && i < shutTo;
    const stepDt = longEvery && i % longEvery === 0 ? longDt : dt;
    stepTraffic(traffic, stepDt, shut && stopLanes.length ? stopsObj : undefined);
  }
  return {
    name,
    dt,
    steps,
    longEvery,
    longDt,
    shutPeriod,
    shutFrom,
    shutTo,
    sampleEvery,
    samples,
    lanes: lanes.map((l) => ({ id: l.id, length: l.length })),
    vehicles: vehicles.map((x) => ({ type: x.type, lane: x.lane, d: x.d, length: x.length, v0: x.v0, kerb: !!x.kerb })),
    stopLanes,
    stopPos,
    toggleStep: toggles.map((t) => t.step),
    toggleVehicle: toggles.map((t) => t.vehicle),
    toggleActive: toggles.map((t) => (t.active ? 1 : 0)),
    expectD: d,
    expectV: v,
    expectWaiting: w,
  };
}

/** A fleet built like Road.jsx buildFleet: placeAlongLane + seeded types/speeds. */
function buildFleet(laneDefs, seed) {
  const rand = mulberry(seed);
  const vehicles = [];
  for (const ld of laneDefs) {
    for (const dd of placeAlongLane(ld.length, ld.count, rand)) {
      const t = VEH_TYPES[Math.floor(rand() * VEH_TYPES.length)];
      vehicles.push({ type: t.type, lane: ld.id, d: dd, length: t.length, v0: (t.speed[0] + rand() * (t.speed[1] - t.speed[0])) / 3.6 });
    }
  }
  return vehicles;
}

const roadScenarios = [];
{
  // A3: bicycles, rickshaws and bullock carts at the kerb follow only each other; the rest passes them
  const laneDefs = [{ id: 'up', length: 1200, count: 14 }, { id: 'x0A', length: 420, count: 6 }];
  const slow = [{ type: 'bicycle', length: 1.75, v0: 4.2 }, { type: 'rickshaw', length: 2.7, v0: 3.1 }, { type: 'cart', length: 5.3, v0: 2 }];
  const vehicles = buildFleet(laneDefs, 57);
  [40, 200, 230, 700, 720, 1000].forEach((d, i) => vehicles.push({ ...slow[i % 3], lane: 'up', d, kerb: true }));
  vehicles.push({ ...slow[1], lane: 'x0A', d: 60, kerb: true });
  roadScenarios.push(
    roadScenario('kerbside slow vehicles', {
      lanes: laneDefs.map(({ id, length }) => ({ id, length })), vehicles, steps: 60 * 90, shutPeriod: 1500, stopLanes: ['x0A'], stopPos: [210],
    }),
  );
}
{
  // R1: seeded spawn, a highway pair and two level-crossing lanes; the gates shut from 20 s to 70 s of a 120 s run
  const laneDefs = [
    { id: 'up', length: 1500, count: 12 },
    { id: 'down', length: 1500, count: 12 },
    { id: 'x0A', length: 180, count: 6 },
    { id: 'x0B', length: 180, count: 6 },
  ];
  roadScenarios.push(
    roadScenario('seeded spawn, level crossing shut 20-70 s (120 s)', {
      lanes: laneDefs.map((l) => ({ id: l.id, length: l.length })),
      vehicles: buildFleet(laneDefs, 91),
      steps: 7200,
      shutFrom: 1200,
      shutTo: 4200,
      stopLanes: ['x0A', 'x0B'],
      stopPos: [80, 92],
      sampleEvery: 120,
    }),
  );
  // R2: the unit test "queue behind a closed gate" (four cars, one gate, one minute)
  roadScenarios.push(
    roadScenario('queue behind a closed gate keeps its order', {
      lanes: [{ id: 'x', length: 400 }],
      vehicles: [0, 20, 40, 60].map((dd) => ({ type: 'car', lane: 'x', d: dd, length: 4, v0: 12 })),
      steps: 3600,
      shutFrom: 0,
      shutTo: 1e9,
      stopLanes: ['x'],
      stopPos: [200],
      sampleEvery: 60,
    }),
  );
  // R3: production-sized fleet incl. exact ties in d, a few long steps, gates opening/closing, vehicles toggled inactive/active
  {
    const rnd = mulberry(3);
    const lanes = [
      { id: 'up', length: 5200 },
      { id: 'down', length: 5200 },
      { id: 'x0A', length: 180 },
      { id: 'x0B', length: 180 },
    ];
    const counts = { up: 60, down: 60, x0A: 8, x0B: 8 };
    const vehicles = [];
    for (const l of lanes) for (const dd of placeAlongLane(l.length, counts[l.id], rnd)) vehicles.push({ lane: l.id, d: dd, type: 'car', length: 3 + rnd() * 9, v0: (20 + rnd() * 60) / 3.6 });
    vehicles.push({ lane: 'x0A', d: vehicles.find((x) => x.lane === 'x0A').d, type: 'bike', length: 2, v0: 9 });
    vehicles.push({ lane: 'up', d: 100, type: 'car', length: 4, v0: 15 }, { lane: 'up', d: 100, type: 'car', length: 4, v0: 16 });
    roadScenarios.push(
      roadScenario('136 vehicles, ties, long steps every 97th, gates toggling, vehicles deactivated', {
        lanes,
        vehicles,
        steps: 6000,
        longEvery: 97,
        longDt: 0.2,
        shutPeriod: 900,
        stopLanes: ['x0A', 'x0B'],
        stopPos: [80, 92],
        toggles: [
          { step: 500, vehicle: 5, active: false },
          { step: 1200, vehicle: 5, active: true },
          { step: 2000, vehicle: 70, active: false },
        ],
        sampleEvery: 500,
      }),
    );
    // R4: the reduced 5 Hz rate used when the road is far away
    roadScenarios.push(
      roadScenario('5 Hz reduced rate with gates', {
        lanes,
        vehicles,
        dt: 0.2,
        steps: 3000,
        shutPeriod: 150,
        stopLanes: ['x0A', 'x0B'],
        stopPos: [80, 92],
        sampleEvery: 300,
      }),
    );
  }
  // R5: free-flow lane with a leader much slower than its follower (car following, no stops), the exit/re-entry rule
  roadScenarios.push(
    roadScenario('car following and re-entry at the lane end', {
      lanes: [{ id: 'a', length: 300 }],
      vehicles: [
        { type: 'truck', lane: 'a', d: 120, length: 10, v0: 6 },
        { type: 'car', lane: 'a', d: 60, length: 4, v0: 20 },
        { type: 'car', lane: 'a', d: 20, length: 4, v0: 25 },
        { type: 'bike', lane: 'a', d: 250, length: 2, v0: 14 },
      ],
      steps: 6000,
      sampleEvery: 100,
    }),
  );
}
const placeCases = [];
for (const [seed, len, count] of [
  [91, 5100, 44],
  [1, 180, 6],
  [123456789, 1200, 17],
  [7, 400, 0],
  [42, 50, 1],
]) {
  const rnd = mulberry(seed);
  placeCases.push({ seed, laneLength: len, count, expected: placeAlongLane(len, count, rnd).map((x) => sig(x, 15)), nextDraw: sig(rnd(), 15) });
}

// ============================================================================ run stats
function statsScenario(name, o) {
  const { dt = DT, speed, traction = [], regen = [], emergency = [], slip = [], zeroDt = [], sampleEvery = 60 } = o;
  const inRange = (ranges, i) => {
    for (let k = 0; k + 1 < ranges.length; k += 2) if (i >= ranges[k] && i < ranges[k + 1]) return true;
    return false;
  };
  const sp = speed.map(f32);
  const tr = traction.map(f32);
  const rg = regen.map(f32);
  const st = createRunStats();
  const cols = { energyKWh: [], regenKWh: [], distanceM: [], peakAccel: [], peakDecel: [], peakJerk: [], emergencies: [], slipSeconds: [], comfort: [] };
  const take = () => {
    cols.energyKWh.push(sig(st.energyKWh));
    cols.regenKWh.push(sig(st.regenKWh));
    cols.distanceM.push(sig(st.distanceM));
    cols.peakAccel.push(sig(st.peakAccel));
    cols.peakDecel.push(sig(st.peakDecel));
    cols.peakJerk.push(sig(st.peakJerk));
    cols.emergencies.push(st.emergencies);
    cols.slipSeconds.push(sig(st.slipSeconds));
    cols.comfort.push(comfortRating(st));
  };
  for (let i = 0; i < sp.length; i++) {
    updateRunStats(st, { speedMps: sp[i], forces: { traction: tr[i] ?? 0, regen: rg[i] ?? 0 }, emergency: inRange(emergency, i), slipping: inRange(slip, i) }, zeroDt.includes(i) ? 0 : dt);
    if ((i + 1) % sampleEvery === 0) take();
  }
  take(); // the end
  const sum = summarizeRunStats(st);
  return {
    name,
    dt,
    sampleEvery,
    steps: sp.length,
    speed: speed.map(f9),
    traction: traction.map(f9),
    regen: regen.map(f9),
    emergencyRanges: emergency,
    slipRanges: slip,
    zeroDtSteps: zeroDt,
    expect: { ...cols, finalComfort: sum.comfort, finalRegenShare: sig(sum.regenShare), finalEnergyKWh: sig(sum.energyKWh), finalRegenKWh: sig(sum.regenKWh), finalDistanceM: sig(sum.distanceM) },
  };
}

const statsScenarios = [];
{
  // recorded from the real web train sim: release the brake, power up, a wheelslip burst, coast, regen, service stop, emergency
  const train = createTrainState({ startDistance: 0, minDistance: 0, maxDistance: 1e7, coachCount: 8, cfg: TRAIN });
  const speed = [];
  const traction = [];
  const regen = [];
  const emergency = [];
  const slip = [];
  const N = 100 * 60;
  const begin = (arr, i) => arr.push(i);
  let emOpen = false;
  let slOpen = false;
  for (let i = 0; i < N; i++) {
    const t = i * DT;
    const input = {
      brakeRelease: t < 6,
      brakeApply: t >= 70 && t < 74,
      leverUp: t >= 2 && t < 30,
      leverDown: t >= 40 && t < 52,
    };
    if (i === Math.round(56 / DT) && train.speedMps > 0.5) applyEmergency(train);
    const env = t >= 14 && t < 17 ? { mu: 0.03 } : {};
    stepTrain(train, input, DT, TRAIN, env);
    speed.push(train.speedMps);
    traction.push(train.forces.traction);
    regen.push(train.forces.regen);
    if (train.emergency && !emOpen) (begin(emergency, i), (emOpen = true));
    if (!train.emergency && emOpen) (begin(emergency, i), (emOpen = false));
    if (train.slipping && !slOpen) (begin(slip, i), (slOpen = true));
    if (!train.slipping && slOpen) (begin(slip, i), (slOpen = false));
  }
  if (emOpen) emergency.push(N);
  if (slOpen) slip.push(N);
  statsScenarios.push(statsScenario('web train sim: power up, wheelslip, coast, regen, service stop, emergency (100 s at 1/60)', { speed, traction, regen, emergency, slip }));
}
{
  // a gentle stop (brakes build up over ~3 s) and a slam (simulation.test / runStats.test.js)
  const gentle = [];
  let v = 20;
  let t = 0;
  while (v > 0) {
    gentle.push(v);
    v = Math.max(0, v - 0.5 * Math.min(1, t / 3) * DT);
    t += DT;
  }
  statsScenarios.push(statsScenario('gentle stop is smooth', { speed: gentle, sampleEvery: 300 }));
  const slam = [];
  v = 20;
  for (let i = 0; i < 60; i++) slam.push(v);
  while (v > 0) {
    slam.push(v);
    v = Math.max(0, v - 2.5 * DT);
  }
  statsScenarios.push(statsScenario('slam stop is a rough ride', { speed: slam, sampleEvery: 60 }));
  // 300 kN at 20 m/s for an hour of 1 s steps = 6000 kWh; regen 100 kN at 10 m/s over one 36 s step = 10 kWh
  statsScenarios.push(statsScenario('energy: 300 kN at 20 m/s, dt = 1 s', { dt: 1, speed: Array(600).fill(20), traction: Array(600).fill(300), sampleEvery: 100 }));
  statsScenarios.push(statsScenario('regen is counted separately', { dt: 36, speed: [10], regen: [100], sampleEvery: 1 }));
  // emergency counted once each; one applied while crawling (v <= 0.5) is not counted; slip seconds
  const em = Array(60).fill(10);
  em.push(0.3, 0.3, 0.3, 0.3);
  statsScenarios.push(statsScenario('emergency applications are counted once each', { speed: em, emergency: [0, 30, 31, 32, 60, 62], slip: [5, 20], sampleEvery: 10 }));
  // teleports (> 4 m/s^2) are skipped, a zero dt step is skipped, standstill makes no jerk
  const tp = [];
  for (let i = 0; i < 120; i++) tp.push(10 + 0.02 * i); // gentle
  for (let i = 0; i < 60; i++) tp.push(30); // a jump of 17.6 m/s in one step
  for (let i = 0; i < 60; i++) tp.push(30 - 0.05 * i);
  for (let i = 0; i < 30; i++) tp.push(0);
  statsScenarios.push(statsScenario('teleports and zero dt are skipped, standstill is not jerk', { speed: tp, zeroDt: [10, 11, 200], sampleEvery: 30 }));
  // a coarse 0.1 s step with an aggressive acceleration profile: exercises min(1, dt/tau) and the 4 m/s^2 threshold
  const coarse = [];
  for (let i = 0; i < 120; i++) coarse.push(Math.min(25, 0.9 * i * 0.1 + (i % 17 === 0 ? 1.5 : 0)));
  statsScenarios.push(statsScenario('coarse 0.1 s steps with spikes', { dt: f32(0.1), speed: coarse, traction: coarse.map((x) => 40 + 3 * x), regen: coarse.map((x, i) => (i > 80 ? 5 * x : 0)), sampleEvery: 10 }));
}

// ============================================================================ horn reader
function hornScenario(name, runs, dt = DT, sampleEvery = 10) {
  const r = createHornReader();
  const events = [];
  const held = [];
  const silence = [];
  let step = 0;
  runs.forEach((n, k) => {
    const down = k % 2 === 0;
    for (let j = 0; j < n; j++, step++) {
      const code = updateHornReader(r, down, dt);
      if (code !== null) events.push({ step, code, hasLong: hasLongBlast(code) ? 1 : 0, meaning: HORN_CODE_MEANING[code] ?? '' });
      if ((step + 1) % sampleEvery === 0) {
        held.push(sig(r.held));
        silence.push(sig(r.silence));
      }
    }
  });
  return {
    name,
    dt,
    sampleEvery,
    runs,
    totalSteps: step,
    events,
    held,
    silence,
    finalOn: r.on ? 1 : 0,
    finalBlasts: r.blasts.join('|'),
    finalBlastCount: r.blasts.length,
    lastCode: r.lastCode ?? '',
  };
}
const SIL = 130; // 2.17 s of silence at 1/60: fires any pending code
const hornScenarios = [];
for (const n of [1, 30, 46, 47, 48, 49, 100, 148, 149, 150, 151, 200]) hornScenarios.push(hornScenario(`single blast of ${n} steps (1/60 s)`, [n, SIL]));
for (const gapSteps of [94, 95, 96, 97, 98]) hornScenarios.push(hornScenario(`two blasts, ${gapSteps} steps of silence between (1.6 s edge)`, [48, gapSteps, 20, SIL]));
hornScenarios.push(
  hornScenario('departure "--"', [90, SIL]),
  hornScenario('acknowledge "-----"', [200, SIL]),
  hornScenario('alarm chain "o o --"', [20, 25, 20, 25, 90, SIL]),
  hornScenario('call the guard "o o"', [20, 25, 20, SIL]),
  hornScenario('cannot proceed "o o o o"', [15, 20, 15, 20, 15, 20, 15, SIL]),
  hornScenario('two codes back to back', [90, SIL, 20, 20, 20, SIL, 150, SIL]),
  hornScenario('starts released, then silence only', [0, 300]),
  hornScenario('still holding at the end (no code yet)', [20, 20, 70]),
  hornScenario('dt = 0.25 (exact in binary): edges 0.75 / 1.0 / 2.5 s and 1.5 / 1.75 s gaps', [3, 6, 4, 7, 10, 8, 2, 7, 1, 8], 0.25, 1),
  hornScenario('dt = float(0.1) edges', [7, 5, 8, 15, 9, 16, 25, 16, 24, 20], f32(0.1), 1),
  hornScenario('dt = 0.05', [15, 5, 16, 32, 49, 33, 50, 40], f32(0.05), 5),
);
{
  // a "driver": 4000 random presses and releases, 0.1-3.5 s down, 0.1-2.4 s up
  const rnd = mulberry(2024);
  const runs = [];
  for (let k = 0; k < 120; k++) {
    runs.push(Math.round((0.1 + rnd() * 3.4) * 60));
    runs.push(Math.round((0.1 + rnd() * 2.3) * 60));
  }
  hornScenarios.push(hornScenario('random presses (seed 2024)', runs, DT, 60));
}
const blastDurations = [0, 0.1, 0.5, 0.79999, 0.8, 0.80001, 1.5, 2.49999, 2.5, 2.50001, 3, 10, 1e-9].map((s) => ({ seconds: s, symbol: blastSymbol(s) }));

// ============================================================================ weather
const climateCases = [];
{
  const biomes = ['plains', 'ravines', 'scrub', 'blacksoil', 'plateau', 'forest', 'ghats', 'konkan', 'coastal', 'bengal', 'delta', 'odisha', 'unknown', ''];
  for (const routeId of ['net-ndls-agc', 'gatimaan', 'konkan', 'ndls-gzb', 'net-x-y', ''])
    for (const biome of biomes) climateCases.push({ routeId, biome, hasBiome: biome !== '', expected: W.climateFor(routeId, biome === '' ? undefined : biome) });
}

function weatherCase(seed, climate, timeKey, lengthS) {
  const opts = { seed, climate, timeKey };
  if (lengthS !== undefined) opts.lengthS = lengthS;
  const tl = W.createWeatherTimeline(opts);
  const last = tl.keys[tl.keys.length - 1].t;
  const times = new Set();
  for (let t = 0; t <= Math.min(last + 120, 5400); t += 30) times.add(t);
  for (const k of tl.keys) {
    for (const dt of [-0.25, 0.25]) if (k.t + dt >= 0) times.add(sig(k.t + dt, 15));
  }
  times.add(last + 1e6);
  for (const k of tl.keys) times.add(sig(k.t, 15));
  const ts = [...times].sort((a, b) => a - b);
  const mix = {};
  const fog = [];
  const rain = [];
  const cloud = [];
  const hidden = [];
  for (const t of ts) {
    W.weatherAt(tl, t, mix);
    fog.push(sig(mix.fog));
    rain.push(sig(mix.rain));
    cloud.push(sig(mix.cloud));
    hidden.push(W.viewHidden(mix) ? 1 : 0);
  }
  // announcements, 0.5 s windows (t0, t1], over the planned run
  const newsStep = [];
  const newsMsg = [];
  const horizon = Math.min(Math.ceil(last + 30), 5400);
  for (let i = 0; i * 0.5 < horizon; i++) {
    for (const m of W.weatherNews(tl, i * 0.5, i * 0.5 + 0.5)) {
      newsStep.push(i);
      newsMsg.push(m);
    }
  }
  return {
    seed,
    climate,
    timeKey,
    hasLength: lengthS !== undefined,
    lengthS: lengthS ?? 0,
    keyT: tl.keys.map((k) => sig(k.t, 15)),
    keyFog: tl.keys.map((k) => sig(k.fog, 15)),
    keyRain: tl.keys.map((k) => sig(k.rain, 15)),
    keyCloud: tl.keys.map((k) => sig(k.cloud, 15)),
    keySay: tl.keys.map((k) => k.say ?? ''),
    times: ts,
    fog,
    rain,
    cloud,
    hidden,
    newsHorizon: horizon,
    newsStep,
    newsMsg,
    newsAll: W.weatherNews(tl, -1, 1e12),
  };
}
const weatherCases = [];
for (const climate of ['winter', 'monsoon', 'dry'])
  for (const timeKey of ['morning', 'noon', 'evening', 'night']) for (const seed of [1, 7, 4242]) weatherCases.push(weatherCase(seed, climate, timeKey));
weatherCases.push(
  weatherCase(0, 'monsoon', 'noon'),
  weatherCase(-5, 'winter', 'evening'),
  weatherCase(3000000000, 'dry', 'evening'),
  weatherCase(999999999, 'monsoon', 'night', 20 * 60),
  weatherCase(11, 'monsoon', 'morning', 3 * 3600),
  weatherCase(5, 'winter', 'noon'), // 'winter' day: haze / western disturbance
  weatherCase(9, 'winter', 'noon'),
  weatherCase(6, 'winter', 'noon'),
  weatherCase(31, 'dry', 'noon'), // rare light shower
  weatherCase(33, 'dry', 'morning'),
  weatherCase(2, 'no-such-climate', 'noon'), // anything else is the dry branch
);

// weatherParams on a grid, and the viewHidden thresholds
const pFog = [];
const pRain = [];
const pCloud = [];
{
  const grid = [0, 0.1, 0.3, 0.5, 0.65, 0.8, 1];
  for (const f of grid) for (const r of [0, 0.3, 0.6, 1]) for (const c of [0, 0.5, 1]) (pFog.push(f), pRain.push(r), pCloud.push(c));
  const rnd = mulberry(77);
  for (let i = 0; i < 40; i++) (pFog.push(rnd()), pRain.push(rnd()), pCloud.push(rnd()));
  // viewHidden edges (exactly on and just beyond the thresholds)
  for (const [f, r] of [[0.65, 0], [0.6500001, 0], [0.6499999, 0], [0, 0.3], [0, 0.3000001], [0, 0.2999999], [0.65, 0.3]]) (pFog.push(f), pRain.push(r), pCloud.push(0));
}
const params = { fogNear: [], fogFar: [], sunScale: [], hemiScale: [], haze: [], halo: [], rainTint: [], hidden: [] };
for (let i = 0; i < pFog.length; i++) {
  const p = W.weatherParams({ fog: pFog[i], rain: pRain[i], cloud: pCloud[i] });
  for (const k of ['fogNear', 'fogFar', 'sunScale', 'hemiScale', 'haze', 'halo', 'rainTint']) params[k].push(sig(p[k], 15));
  params.hidden.push(W.viewHidden({ fog: pFog[i], rain: pRain[i] }) ? 1 : 0);
}
const paramDefault = W.weatherParams({});
const sayKeys = Object.keys(W.WEATHER_SAY);

// frame deltas by rule (C# repeats it): every 211th frame a 0.6 s hiccup (clamped to 0.1), every 97th a zero frame, else 8-48 ms (a float)
function deltaList(n, seed) {
  const rnd = mulberry(seed);
  const d = [];
  for (let i = 0; i < n; i++) d.push(f32(i % 211 === 210 ? 0.6 : i % 97 === 96 ? 0 : 0.008 + rnd() * 0.04));
  return d;
}
// weather runs: the driver's per-frame update (SimulationDriver.jsx updateWeather + the clock in useFrame), copied faithfully
function weatherRunCase(name, { seed, climate, timeKey, frames, deltaSeed, changingFrom, offsetFrame, offsetValue, sampleEvery = 100 }) {
  const w = W.createWeatherTimeline({ seed, climate, timeKey });
  w.clock = 0;
  w.offset = 0;
  w.told = 0;
  w.live = W.weatherAt(w, 0);
  const initial = { ...w.live };
  const fog = [];
  const rain = [];
  const cloud = [];
  const clock = [];
  const told = [];
  const newsFrame = [];
  const newsMsg = [];
  deltaList(frames, deltaSeed).forEach((delta, i) => {
    if (i === offsetFrame) w.offset = offsetValue;
    // useFrame: w.clock += Math.min(delta, MAX_FRAME_DELTA); if weather === 'changing' updateWeather(w)
    w.clock += Math.min(delta, MAX_FRAME_DELTA);
    if (i >= changingFrom) {
      const t = w.clock + w.offset;
      W.weatherAt(w, t, w.live);
      if (t - w.told > 5 || t < w.told) w.told = t;
      for (const msg of W.weatherNews(w, w.told, t)) {
        newsFrame.push(i);
        newsMsg.push(msg);
      }
      w.told = t;
    }
    if ((i + 1) % sampleEvery === 0) {
      fog.push(sig(w.live.fog));
      rain.push(sig(w.live.rain));
      cloud.push(sig(w.live.cloud));
      clock.push(sig(w.clock, 15));
      told.push(sig(w.told, 15));
    }
  });
  return {
    name,
    seed,
    climate,
    timeKey,
    changingFrom,
    offsetFrame,
    offsetValue,
    sampleEvery,
    frames,
    deltaSeed,
    initialFog: sig(initial.fog),
    initialRain: sig(initial.rain),
    initialCloud: sig(initial.cloud),
    fog,
    rain,
    cloud,
    clock,
    told,
    newsFrame,
    newsMsg,
  };
}
const weatherRuns = [];
{
  weatherRuns.push(weatherRunCase('monsoon, changing from frame 0', { seed: 3, climate: 'monsoon', timeKey: 'noon', frames: 36000, deltaSeed: 5150, changingFrom: 0, offsetFrame: -1, offsetValue: 0, sampleEvery: 600 }));
  weatherRuns.push(weatherRunCase('winter morning: switched to changing mid-run, then skipped ahead 600 s', { seed: 8, climate: 'winter', timeKey: 'morning', frames: 30000, deltaSeed: 5150, changingFrom: 9000, offsetFrame: 18000, offsetValue: 600, sampleEvery: 600 }));
  weatherRuns.push(weatherRunCase('winter night, fog forming', { seed: 21, climate: 'winter', timeKey: 'night', frames: 60000, deltaSeed: 5150, changingFrom: 0, offsetFrame: 30000, offsetValue: 60, sampleEvery: 1000 }));
}

// ============================================================================ write
const out = {
  _generated: new Date().toISOString(),
  _source: 'web/scripts/golden/traffic-stats.mjs (runs src/game/simulation/{aiTraffic,roadTraffic,runStats,hornCodes,weatherTimeline}.js)',
  dt: DT,
  hornTiming: { shortMax: HORN_TIMING.shortMax, longMax: HORN_TIMING.longMax, gap: HORN_TIMING.gap },
  hornMeaningCodes: Object.keys(HORN_CODE_MEANING),
  hornMeaningTexts: Object.values(HORN_CODE_MEANING),
  blastDurations,
  ai: aiScenarios,
  road: roadScenarios,
  place: placeCases,
  stats: statsScenarios,
  horn: hornScenarios,
  climates: climateCases,
  weather: weatherCases,
  weatherParamFog: pFog,
  weatherParamRain: pRain,
  weatherParamCloud: pCloud,
  weatherParams: params,
  weatherParamDefault: { fogNear: sig(paramDefault.fogNear, 15), fogFar: sig(paramDefault.fogFar, 15), sunScale: paramDefault.sunScale, hemiScale: paramDefault.hemiScale, haze: paramDefault.haze, halo: paramDefault.halo, rainTint: paramDefault.rainTint },
  weatherSayKeys: sayKeys,
  weatherSayTexts: sayKeys.map((k) => W.WEATHER_SAY[k]),
  weatherRuns,
};
const json = JSON.stringify(out);
writeFileSync(join(sharedOut, 'traffic-stats.json'), json);
console.log(`wrote shared/golden-tests/traffic-stats.json (${(json.length / 1024).toFixed(0)} KB)`);
console.log(` ai: ${aiScenarios.map((s) => `${s.samples} s`).join(', ')}`);
console.log(` road: ${roadScenarios.length}, stats: ${statsScenarios.length}, horn: ${hornScenarios.length}, weather: ${weatherCases.length} timelines, ${weatherRuns.length} runs`);
const peek = statsScenarios[0].expect;
console.log(` stats[0] end: energy ${peek.energyKWh.at(-1)} regen ${peek.regenKWh.at(-1)} jerk ${peek.peakJerk.at(-1)} accel ${peek.peakAccel.at(-1)} decel ${peek.peakDecel.at(-1)} em ${peek.emergencies.at(-1)} slip ${peek.slipSeconds.at(-1)} ${peek.comfort.at(-1)}`);
