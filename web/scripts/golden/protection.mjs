#!/usr/bin/env node
// protection.mjs — golden data for the C# port of the train physics and its protection
// (trainSimulation.js, kavach.js, vcd.js, and how SimulationDriver.protection() couples them).
//
// Usage: cd web && node scripts/golden/protection.mjs
//
// Writes ../shared/golden-tests/
//   physics-run-cases.json  stepTrain timelines (inputs over time, state sampled), pure-function tables
//   kavach-run-cases.json   updateKavach call sequences + Kavach/stepTrain coupled timelines
//   vcd-run-cases.json      updateVcd sequences + VCD/adhesion/stepTrain coupled timelines
// Copy them to mobile/Assets/Tests/EditMode/TestData/ (ProtectionGoldenTests.cs replays them).
//
// Every expected value is computed here by the web modules themselves. Numbers the C# side
// holds as float (TrainConfig, dt, scenario inputs) are rounded to float32 (Math.fround) before
// the web code uses them, so both sides start from bit-identical inputs. The web code then runs
// unchanged in double precision, as in the game. Kavach/VCD constants are the web's own objects.
//
// Unity JsonUtility limits: no null, no Infinity, no nested arrays. Conventions:
//   curveRadius 0 = straight (web: Infinity); mu 0 = no adhesion model (web: undefined).

import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  createTrainState,
  stepTrain,
  applyEmergency,
  cycleDirection,
  estimateStoppingDistance,
  resistanceKN,
  maxTractiveEffort,
  maxRegenEffort,
  adhesionMu,
  brakeHandleLabel,
  createFixedStepper,
  speedLimitFor,
  nextSpeedLimit,
} from '../../src/game/simulation/trainSimulation.js';
import { createKavach, updateKavach, curveSpeed, KAVACH } from '../../src/game/simulation/kavach.js';
import { createVcd, updateVcd, vcdSecondsLeft, VCD } from '../../src/game/simulation/vcd.js';
import { trainConfigFor, consistFor, FIXED_TIMESTEP, MAX_FRAME_DELTA } from '../../src/game/config/gameConfig.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(outDir, { recursive: true });

const f = Math.fround;
const froundDeep = (o) =>
  Array.isArray(o) ? o.map(froundDeep) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, froundDeep(v)])) : typeof o === 'number' ? f(o) : o;
const DT = f(FIXED_TIMESTEP); // the C# FixedDt is 1f/60f
const KMH = 1 / 3.6;
const generated = new Date().toISOString();
const SOURCE = 'web/scripts/golden/protection.mjs (runs web/src/game/simulation/{trainSimulation,kavach,vcd}.js)';

// 9 significant digits round-trip a float32 exactly and keep the files small
const num = (x) => {
  if (typeof x !== 'number') return x;
  if (!Number.isFinite(x)) throw new Error(`non-finite number in golden data: ${x}`);
  return Number.isInteger(x) ? x : Number(x.toPrecision(9));
};
const write = (file, data) => {
  const json = JSON.stringify(data, (k, v) => (typeof v === 'number' ? num(v) : v));
  writeFileSync(join(outDir, file), json);
  console.log(`   -> shared/golden-tests/${file} (${(json.length / 1024).toFixed(0)} KB)`);
};

// ─────────────────────────────────────────────────────────────── timelines
// One harness for physics-only, Kavach and VCD timelines. The C# test replays it line by line
// (ProtectionGoldenTests.RunTimeline). The protection part mirrors SimulationDriver.protection().

const SEG_DEFAULTS = {
  steps: 0,
  leverUp: false,
  leverDown: false,
  brakeApply: false,
  brakeRelease: false,
  grade: 0,
  curveRadius: 0,
  banker: false,
  mu: 0,
  extraBrake: 0,
  cutTraction: false,
  throttleOff: false,
  ventBp: false,
  rain: 0,
  fog: 0,
  sand: false,
  vcdAckAtStart: false,
  vcdAckEvery: 0,
  emergencyAtStart: false,
  cycleDirectionAtStart: false,
  kavachOff: false,
  // builder only (resolved into `steps`, not written): run until a condition, then `extra` steps
  untilKmhAbove: 0,
  untilStopped: false,
  untilBrakeHandleAtLeast: 0,
  extra: 0,
  cap: 0,
};
const INIT_DEFAULTS = { speedMps: 0, routeDistance: 1000, minDistance: 0, maxDistance: 1e6, lever: 0, brakeHandle: 1, bp: -1, brakeSignal: -1, bc: -1, direction: 1, emergency: false, teActual: 0 };
const RELEASED = { brakeHandle: 0, bp: 5, brakeSignal: 0, bc: 0 };

function runTimeline(def) {
  const sc = {
    name: def.name,
    loco: def.loco ?? 'wap7',
    consist: def.consist ?? 'red',
    coachCount: def.coachCount ?? consistFor(def.consist ?? 'red').count,
    bankerCount: def.bankerCount ?? 0,
    bankerLoco: def.bankerLoco ?? 'wag9',
    trainLength: f(def.trainLength ?? 220),
    kavach: !!def.kavach,
    vcd: !!def.vcd,
    adhesion: !!def.adhesion,
    limits: (def.limits ?? []).map((l) => ({ from: f(l.from), to: f(l.to), kmh: f(l.kmh), reason: l.reason ?? '' })),
    redSignalS: f(def.redSignalS ?? 0),
    redSignalName: def.redSignalName ?? '',
    bufferStopS: f(def.bufferStopS ?? 1e6),
    init: froundDeep({ ...INIT_DEFAULTS, ...(def.init ?? {}) }),
    sampleEvery: def.sampleEvery ?? 30,
    segments: [],
    samples: [],
    events: [],
    reverser: [],
  };
  const cfg = trainConfigFor(sc.loco, sc.consist);
  if (sc.bankerCount > 0) cfg.bankerMassT = f(sc.bankerCount * cfg.loco.massT); // gameStore.bankerFor: count × the player's loco mass
  const bankerCfg = trainConfigFor(sc.bankerLoco);
  const init = sc.init;
  const train = createTrainState({ startDistance: init.routeDistance, minDistance: init.minDistance, maxDistance: init.maxDistance, coachCount: sc.coachCount, cfg });
  train.speedMps = init.speedMps;
  train.lever = init.lever;
  train.brakeHandle = init.brakeHandle;
  if (init.bp >= 0) train.bp = init.bp;
  if (init.brakeSignal >= 0) train.brakeSignal = init.brakeSignal;
  if (init.bc >= 0) train.bc = init.bc;
  train.direction = init.direction;
  train.emergency = init.emergency;
  train.teActual = init.teActual;

  const k = createKavach();
  const v = createVcd();
  const prev = { lever: 0 }; // SimulationDriver's module-level `prev.lever`
  const sig = sc.redSignalS > 0 ? { s: sc.redSignalS, name: sc.redSignalName, aspect: 'red', authorised: false, spad: false } : null;
  const locoMax = cfg.locoMaxKmh || Infinity;
  const ev = { curveRadius: Infinity, grade: 0, bankerTE_kN: 0, mu: undefined, extraBrake: undefined, cutTraction: undefined, throttleOff: undefined, ventBp: undefined };
  let lastMu = 0;
  let slipSteps = 0; // steps with the wheels slipping so far (a sample can miss a short slip)

  // kavach (k*) and vcd (v*) fields are written only when that system is on (the C# side
  // compares them only then); a sample is taken every `sampleEvery` steps and after every event
  const sample = (step) => {
    if (sc.samples.length && sc.samples[sc.samples.length - 1].step === step) return;
    const kt = k.target;
    const sm = {
      step,
      speedMps: train.speedMps,
      routeDistance: train.routeDistance,
      previousRouteDistance: train.previousRouteDistance,
      lever: train.lever,
      leverZeroDwell: train.leverZeroDwell,
      brakeHandle: train.brakeHandle,
      teActual: train.teActual,
      bp: train.bp,
      brakeSignal: train.brakeSignal,
      bc: train.bc,
      emergency: train.emergency,
      tractionCut: train.tractionCut,
      slipping: train.slipping,
      slipSteps,
      hitBufferStop: train.hitBufferStop,
      direction: train.direction,
      fTraction: train.forces.traction,
      fRegen: train.forces.regen,
      fResistance: train.forces.resistance,
      fAirBrake: train.forces.airBrake,
      fGradient: train.forces.gradient,
      distanceTravelled: train.distanceTravelled,
      maxSpeedReachedMps: train.maxSpeedReachedMps,
      stopDist: estimateStoppingDistance(train, cfg),
      brakeEffective: train.brakeEffective,
      brakeLabel: brakeHandleLabel(train),
      mu: lastMu,
    };
    if (sc.kavach) Object.assign(sm, {
      kState: k.state,
      kPermitted: Number.isFinite(k.permittedKmh) ? k.permittedKmh : -1,
      kBrakeDemand: k.brakeDemand,
      kThrottleOff: k.throttleOff,
      kEmergency: k.emergency,
      kTripped: k.tripped,
      kInterventions: k.interventions,
      kTargetLabel: kt ? kt.label : '',
      kTargetName: kt ? (kt.name ?? '') : '',
      kTargetKmh: kt ? kt.kmh : -1,
      kTargetDistance: kt ? kt.distance : -1,
    });
    if (sc.vcd) Object.assign(sm, {
      vPhase: v.phase,
      vTimer: v.timer,
      vWarnT: v.warnT,
      vPenaltyT: v.penaltyT,
      vPenalties: v.penalties,
      vSecondsLeft: vcdSecondsLeft(v),
    });
    sc.samples.push(sm);
  };

  let step = 0;
  for (const segDef of def.segments) {
    const seg = froundDeep({ ...SEG_DEFAULTS, ...segDef });
    const cond = seg.untilKmhAbove > 0 || seg.untilStopped || seg.untilBrakeHandleAtLeast > 0;
    let n = 0;
    let extraLeft = -1;
    for (;;) {
      if (!cond && n >= seg.steps) break;
      if (cond) {
        if (extraLeft === 0) break;
        if (n >= seg.cap) throw new Error(`${sc.name}: segment condition not met in ${seg.cap} steps`);
      }
      if (n === 0) {
        if (seg.emergencyAtStart) applyEmergency(train);
        if (seg.cycleDirectionAtStart) {
          const r = cycleDirection(train, cfg);
          sc.reverser.push({ step, ok: r.ok, message: r.message, direction: train.direction });
        }
      }
      const input = { leverUp: seg.leverUp, leverDown: seg.leverDown, brakeApply: seg.brakeApply, brakeRelease: seg.brakeRelease };
      const vcdAck = (seg.vcdAckAtStart && n === 0) || (seg.vcdAckEvery > 0 && n % seg.vcdAckEvery === seg.vcdAckEvery - 1);

      // ---- SimulationDriver.protection() ----
      const out = ev;
      out.extraBrake = seg.extraBrake || undefined;
      out.cutTraction = seg.cutTraction || undefined;
      out.throttleOff = seg.throttleOff || undefined;
      out.ventBp = undefined;
      out.mu = sc.adhesion ? adhesionMu({ rain: seg.rain, fog: seg.fog, sanding: seg.sand }) : seg.mu || undefined;
      lastMu = out.mu ?? 0;
      if (sc.kavach && !seg.kavachOff) {
        const front = train.routeDistance;
        const limitsAhead = [];
        for (const l of sc.limits) if (l.from > front && l.from - front < 2000) limitsAhead.push({ distance: l.from - front, kmh: l.kmh, label: l.reason });
        const redAhead = { distance: sc.bufferStopS - front, name: 'Buffer stop' };
        let passedRedBy = 0;
        for (const s of sig ? [sig] : []) {
          if (s.spad) passedRedBy = Math.max(passedRedBy, front - s.s);
          if (s.s > front && s.aspect === 'red' && !s.authorised && s.s - front < redAhead.distance) {
            redAhead.distance = s.s - front;
            redAhead.name = s.name;
            break;
          }
        }
        const lineLimitKmh = Math.min(speedLimitFor(sc.limits, train.routeDistance - sc.trainLength, train.routeDistance), locoMax);
        const e = updateKavach(k, { speedMps: train.speedMps, front, lineLimitKmh, limitsAhead, redAhead, passedRedBy });
        if (e) sc.events.push({ step, source: 'kavach', name: e });
        if (k.emergency && !train.emergency) applyEmergency(train);
        if (k.brakeDemand > 0) {
          out.extraBrake = k.brakeDemand;
          out.cutTraction = true;
        }
        if (k.throttleOff) out.throttleOff = true;
      } else if (k.state !== 'normal') {
        k.state = 'normal';
        k.brakeDemand = 0;
        k.throttleOff = false;
      }
      if (sc.vcd) {
        const leverMoved = Math.abs(train.lever - prev.lever) > 0.03;
        if (leverMoved) prev.lever = train.lever;
        const ack = vcdAck || leverMoved || seg.sand;
        const e = updateVcd(v, { speedKmh: train.speedMps * 3.6, ack, leverZero: Math.abs(train.lever) < 0.02, dt: DT });
        if (e) sc.events.push({ step, source: 'vcd', name: e });
        if (e === 'penalty') applyEmergency(train);
        if (v.phase === 'penalty') out.cutTraction = true;
      } else {
        prev.lever = train.lever;
      }
      if (seg.ventBp) out.ventBp = true;
      // ---- the rest of the step env (SimulationDriver's physics loop) ----
      out.curveRadius = seg.curveRadius > 0 ? seg.curveRadius : Infinity;
      out.grade = seg.grade;
      out.bankerTE_kN = seg.banker && sc.bankerCount > 0 ? sc.bankerCount * maxTractiveEffort(train.speedMps, bankerCfg) : 0;
      stepTrain(train, input, DT, cfg, out);
      // signalling marks a SPAD once the front passes a red signal (after the physics step)
      if (sig && !sig.spad && train.routeDistance > sig.s) sig.spad = true;
      if (train.slipping) slipSteps++;

      n++;
      step++;
      if (cond) {
        if (extraLeft > 0) extraLeft--;
        else if (extraLeft < 0) {
          const met =
            (seg.untilKmhAbove > 0 && train.speedMps * 3.6 >= seg.untilKmhAbove) ||
            (seg.untilStopped && train.speedMps === 0) ||
            (seg.untilBrakeHandleAtLeast > 0 && train.brakeHandle >= seg.untilBrakeHandleAtLeast);
          if (met) extraLeft = seg.extra;
        }
      }
      if (step % sc.sampleEvery === 0 || (sc.events.length && sc.events[sc.events.length - 1].step === step - 1)) sample(step);
    }
    // what the C# side replays: the resolved step count, no builder fields
    const { untilKmhAbove, untilStopped, untilBrakeHandleAtLeast, extra, cap, ...written } = seg;
    written.steps = n;
    sc.segments.push(written);
  }
  if (step % sc.sampleEvery !== 0) sample(step);
  sc.totalSteps = step;
  return sc;
}

// ─────────────────────────────────────────────────────────────── physics timelines
console.log('Physics timelines');
const releaseThenPower = (until, cap, grade = 0) => [
  { steps: 120, brakeRelease: true, grade },
  { leverUp: true, grade, untilKmhAbove: until, cap },
];
const physics = [
  { name: 'WAP-7 + 8 LHB: release, full power to 130 km/h, level', sampleEvery: 120, segments: releaseThenPower(130, 60 * 60 * 30) },
  { name: 'WAP-7 + 8 LHB: release, full power to 130 km/h, +1% (rising)', sampleEvery: 120, segments: releaseThenPower(130, 60 * 60 * 40, 0.01) },
  { name: 'WAP-7 + 8 LHB: release, full power to 130 km/h, -1% (falling)', sampleEvery: 120, segments: releaseThenPower(130, 60 * 60 * 30, -0.01) },
  {
    name: 'WAG-9 + 20 BOXN: release, full power 300 s on level (traction cuts at 100 km/h)',
    loco: 'wag9',
    consist: 'freight',
    sampleEvery: 120,
    segments: [{ steps: 180, brakeRelease: true }, { steps: 18000, leverUp: true }],
  },
  {
    name: 'WAG-9 + 20 BOXN: full power 300 s on +1%',
    loco: 'wag9',
    consist: 'freight',
    sampleEvery: 120,
    segments: [{ steps: 180, brakeRelease: true, grade: 0.01 }, { steps: 18000, leverUp: true, grade: 0.01 }],
  },
  {
    name: 'WAG-9 + 20 BOXN: full power 300 s on -1% (runs past its 100 km/h maximum)',
    loco: 'wag9',
    consist: 'freight',
    sampleEvery: 120,
    segments: [{ steps: 180, brakeRelease: true, grade: -0.01 }, { steps: 18000, leverUp: true, grade: -0.01 }],
  },
  {
    name: 'Train starts held: full power with the brake pipe low gives nothing (traction cut)',
    sampleEvery: 10,
    segments: [{ steps: 180, leverUp: true }],
  },
  {
    name: 'Coasting from 110 km/h for 120 s; reverser refused while moving',
    init: { ...RELEASED, speedMps: 110 * KMH },
    sampleEvery: 60,
    segments: [{ steps: 7200, cycleDirectionAtStart: true }],
  },
  {
    name: 'Service brake (handle ~0.55) from 110 km/h to a stand, then hold',
    init: { ...RELEASED, speedMps: 110 * KMH },
    sampleEvery: 30,
    segments: [{ steps: 60, brakeApply: true }, { untilStopped: true, extra: 300, cap: 60 * 300 }],
  },
  {
    name: 'Full service from 110 km/h to a stand, release and recharge',
    init: { ...RELEASED, speedMps: 110 * KMH },
    sampleEvery: 30,
    segments: [{ brakeApply: true, untilStopped: true, extra: 120, cap: 60 * 300 }, { steps: 300, brakeRelease: true }, { steps: 1800 }],
  },
  {
    name: 'Emergency from 110 km/h to a stand; handle released resets it',
    init: { ...RELEASED, speedMps: 110 * KMH },
    sampleEvery: 30,
    segments: [{ emergencyAtStart: true, untilStopped: true, extra: 60, cap: 60 * 300 }, { steps: 240, brakeRelease: true }, { steps: 1200 }],
  },
  {
    name: 'Regen: lever down from +0.5 at 100 km/h (stops at the 0 detent), regen fades below 10 km/h',
    init: { ...RELEASED, speedMps: 100 * KMH, lever: 0.5, teActual: 100 },
    sampleEvery: 30,
    segments: [{ steps: 400, leverDown: true }, { steps: 120 }, { leverDown: true, untilStopped: true, extra: 60, cap: 60 * 600 }],
  },
  {
    name: 'WAP-4 has no regen: lever down at 90 km/h gives no braking effort',
    loco: 'wap4',
    init: { ...RELEASED, speedMps: 90 * KMH },
    sampleEvery: 30,
    segments: [{ steps: 600, leverDown: true }],
  },
  {
    name: 'Reverser: neutral gives no traction, refused with power on, reverse runs back into the buffer stop',
    init: { ...RELEASED, routeDistance: 1000, minDistance: 970 },
    sampleEvery: 10,
    segments: [
      { steps: 300, cycleDirectionAtStart: true, leverUp: true },
      { steps: 140, cycleDirectionAtStart: true, leverDown: true },
      { steps: 900, cycleDirectionAtStart: true, leverUp: true },
      { steps: 200, cycleDirectionAtStart: true, leverDown: true },
      { steps: 120, cycleDirectionAtStart: true, brakeApply: true },
    ],
  },
  {
    name: 'Brake pipe below 4.75 cuts traction under power; recharging restores it',
    init: { ...RELEASED, speedMps: 60 * KMH, lever: 1, teActual: 200 },
    sampleEvery: 30,
    segments: [{ steps: 300, leverUp: true }, { steps: 30, leverUp: true, brakeApply: true }, { steps: 600, leverUp: true }, { steps: 90, leverUp: true, brakeRelease: true }, { steps: 900, leverUp: true }],
  },
  {
    name: 'Alarm chain vent drains the brake pipe at 80 km/h, then recharges',
    init: { ...RELEASED, speedMps: 80 * KMH },
    sampleEvery: 30,
    segments: [{ steps: 900, ventBp: true }, { steps: 1200 }],
  },
  {
    name: 'WAP-7 over its 140 km/h maximum down -1% at full power (traction cuts at 140)',
    init: { ...RELEASED, speedMps: 135 * KMH, lever: 1, teActual: 100 },
    sampleEvery: 30,
    segments: [{ steps: 7200, leverUp: true, grade: -0.01 }],
  },
  {
    name: 'WAP-5 + 4 LHB runs to 160 km/h',
    loco: 'wap5',
    consist: 'red',
    coachCount: 4,
    init: RELEASED,
    sampleEvery: 120,
    segments: [{ leverUp: true, untilKmhAbove: 159, extra: 600, cap: 60 * 900 }],
  },
  {
    name: 'Adhesion: wet rail (mu rain=1) full power from a stand slips; sand restores grip',
    sampleEvery: 10,
    segments: [
      { steps: 360, brakeRelease: true, mu: adhesionMu({ rain: 1 }) },
      { steps: 480, leverUp: true, mu: adhesionMu({ rain: 1 }) },
      { steps: 600, leverUp: true, mu: adhesionMu({ rain: 1, sanding: true }) },
    ],
  },
  {
    name: 'Adhesion: dry rail (mu 0.40) full power from a stand never slips',
    sampleEvery: 20,
    segments: [{ steps: 360, brakeRelease: true, mu: adhesionMu({}) }, { steps: 900, leverUp: true, mu: adhesionMu({}) }],
  },
  {
    name: 'Adhesion: WAG-9 on damp rail (fog) slips at its 460 kN start',
    loco: 'wag9',
    consist: 'freight',
    sampleEvery: 10,
    segments: [{ steps: 360, brakeRelease: true, mu: adhesionMu({ fog: 1 }) }, { steps: 600, leverUp: true, mu: adhesionMu({ fog: 1 }) }],
  },
  {
    name: 'Adhesion branch: regen slides when mu x loco weight is below the regen effort (mu 0.2)',
    init: { ...RELEASED, speedMps: 50 * KMH },
    sampleEvery: 10,
    segments: [{ steps: 900, leverDown: true, mu: 0.2 }],
  },
  {
    name: 'WAG-9 + 20 BOXN on +1% through a 600 m curve with 2 WAG-9 bankers',
    loco: 'wag9',
    consist: 'freight',
    bankerCount: 2,
    sampleEvery: 60,
    segments: [
      { steps: 180, brakeRelease: true, grade: 0.01, banker: true },
      { steps: 6000, leverUp: true, grade: 0.01, banker: true, curveRadius: 600 },
      { steps: 3000, leverUp: true, grade: 0.01, curveRadius: 600 },
    ],
  },
  {
    name: 'Env inputs: throttleOff winds the lever back and blocks notching up; regen allowed; extraBrake + cutTraction',
    init: { ...RELEASED, speedMps: 90 * KMH, lever: 0.8, teActual: 150 },
    sampleEvery: 10,
    segments: [
      { steps: 300, leverUp: true, throttleOff: true },
      { steps: 120, leverDown: true, throttleOff: true },
      { steps: 300, leverUp: true, extraBrake: 0.45, cutTraction: true },
      { steps: 300, extraBrake: 1, cutTraction: true },
      { steps: 600, leverUp: true },
    ],
  },
  {
    name: 'Stopped train on +2% is held (no roll-back) with the brakes released',
    init: RELEASED,
    sampleEvery: 30,
    segments: [{ steps: 600, grade: 0.02 }],
  },
  {
    name: 'Runs into the end of the track at 30 km/h',
    init: { ...RELEASED, speedMps: 30 * KMH, routeDistance: 7990, maxDistance: 8000 },
    sampleEvery: 5,
    segments: [{ steps: 180 }],
  },
];
const physicsCases = physics.map(runTimeline);

// pure functions
const LOCOS = ['wap7', 'wag9', 'wap5', 'wap4', 'wcam1'];
const SPEEDS_KMH = [0, 0.05, 2, 5, 8, 9.99, 10, 20, 45, 60, 90, 110, 130, 140, 160];
const effort = [];
for (const loco of LOCOS) {
  const cfg = trainConfigFor(loco, 'red');
  for (const kmh of SPEEDS_KMH) {
    const v = f(kmh * KMH);
    for (const [consist, count] of [
      ['red', 8],
      ['freight', 20],
    ]) {
      const c2 = trainConfigFor(loco, consist);
      const t = createTrainState({ startDistance: 0, minDistance: 0, maxDistance: 1, coachCount: count, cfg: c2 });
      t.speedMps = v;
      for (const r of [0, 300, 1200]) {
        effort.push({ loco, consist, coachCount: count, speedMps: v, curveRadius: r, resistance: resistanceKN(t, c2, r > 0 ? r : Infinity), maxTE: maxTractiveEffort(v, cfg), maxRegen: maxRegenEffort(v, cfg) });
      }
    }
  }
}
const adhesion = [];
for (const rain of [0, 0.3, 1, 1.5])
  for (const fog of [0, 0.5, 1])
    for (const sanding of [false, true]) adhesion.push({ rain: f(rain), fog: f(fog), sanding, mu: adhesionMu({ rain: f(rain), fog: f(fog), sanding }) });
const labels = [];
for (const h of [0, 0.03, 0.04, 0.1, 0.19, 0.2, 0.5, 0.94, 0.95, 1]) {
  const t = createTrainState({ startDistance: 0, minDistance: 0, maxDistance: 1, coachCount: 8, cfg: trainConfigFor('wap7') });
  t.brakeHandle = f(h);
  labels.push({ brakeHandle: f(h), emergency: false, label: brakeHandleLabel(t) });
}
labels.push({ brakeHandle: 0, emergency: true, label: brakeHandleLabel({ emergency: true, brakeHandle: 0 }) });
// fixed stepper (web test: huge frame delays are capped)
const stepper = createFixedStepper(DT, f(MAX_FRAME_DELTA));
const stepperCalls = [];
for (const d of [0.016, 0.017, 0.5, 0.004, 0.033, 0, -0.01, 0.1, 0.0166, 0.25]) {
  const r = stepper.advance(f(d), () => {});
  stepperCalls.push({ frameDelta: f(d), steps: r.steps, alpha: r.alpha });
}
// speed limits
const LIM = [
  { from: 0, to: 900, kmh: 110, reason: 'line' },
  { from: 900, to: 1100, kmh: 30, reason: 'yard' },
  { from: 1100, to: 5000, kmh: 110, reason: 'line' },
  { from: 2000, to: 2600, kmh: 75, reason: 'curve' },
].map((l) => ({ ...l, from: f(l.from), to: f(l.to), kmh: f(l.kmh) }));
const limitCalls = [];
for (const [rear, front] of [
  [800, 1013],
  [950, 1163],
  [1100, 1300],
  [1900, 2001],
  [-300, -100],
  [4900, 5200],
  [6000, 6200],
]) {
  const cur = speedLimitFor(LIM, f(rear), f(front));
  const nx = nextSpeedLimit(LIM, f(front), cur);
  limitCalls.push({ rear: f(rear), front: f(front), limit: Number.isFinite(cur) ? cur : -1, hasNext: !!nx, nextKmh: nx ? nx.kmh : -1, nextDistance: nx ? nx.distance : -1, nextReason: nx ? nx.reason : '' });
}

write('physics-run-cases.json', {
  _generated: generated,
  _source: SOURCE,
  dt: DT,
  timelines: physicsCases,
  effort,
  adhesion,
  labels,
  stepperFixedDt: DT,
  stepperMaxFrameDelta: f(MAX_FRAME_DELTA),
  stepper: stepperCalls,
  limits: LIM,
  limitCalls,
});

// ─────────────────────────────────────────────────────────────── Kavach
console.log('Kavach');
// (a) updateKavach call sequences (no physics): the web unit tests' scenarios + sweeps
function kavachSequence(name, calls) {
  const k = createKavach();
  const out = [];
  for (const c of calls) {
    const ctx = {
      speedMps: f(c.speedMps),
      front: f(c.front ?? 0),
      lineLimitKmh: f(c.lineLimitKmh),
      limitsAhead: (c.limitsAhead ?? []).map((l) => ({ distance: f(l.distance), kmh: f(l.kmh), label: l.label ?? '' })),
      redAhead: c.redAhead ? { distance: f(c.redAhead.distance), name: c.redAhead.name } : null,
      passedRedBy: f(c.passedRedBy ?? 0),
    };
    const e = updateKavach(k, ctx);
    const t = k.target;
    out.push({
      speedMps: ctx.speedMps,
      front: ctx.front,
      lineLimitKmh: ctx.lineLimitKmh,
      limitsAhead: ctx.limitsAhead,
      hasRed: !!ctx.redAhead,
      redDistance: ctx.redAhead ? ctx.redAhead.distance : 0,
      redName: ctx.redAhead ? ctx.redAhead.name : '',
      passedRedBy: ctx.passedRedBy,
      event: e ?? '',
      state: k.state,
      permittedKmh: Number.isFinite(k.permittedKmh) ? k.permittedKmh : -1,
      brakeDemand: k.brakeDemand,
      throttleOff: k.throttleOff,
      emergency: k.emergency,
      tripped: k.tripped,
      interventions: k.interventions,
      targetLabel: t ? t.label : '',
      targetName: t ? (t.name ?? '') : '',
      targetKmh: t ? t.kmh : -1,
      targetDistance: t ? t.distance : -1,
    });
  }
  return { name, calls: out };
}
const at = (kmh, line = 100, extra = {}) => ({ speedMps: kmh / 3.6, lineLimitKmh: line, ...extra });
const seqs = [];
seqs.push(kavachSequence('speed limit: up to +5 nothing, over +5 warns, over +10 intervenes, never emergency', [at(104), at(106), at(109), at(111), at(130)]));
seqs.push(kavachSequence('brakes until back at the limit', [at(112), at(103), at(99.5)]));
seqs.push(kavachSequence('a warning clears only below +3', [at(106), at(104), at(106), at(102)]));
{
  const over = (v) => v - curveSpeed(400, 0, v / 3.6);
  let v = 20;
  while (over(v) <= 5.5) v += 0.25;
  seqs.push(kavachSequence('red signal 400 m ahead keeps the RDSO margins (intervenes at +5 over the curve)', [at(v, 110, { redAhead: { distance: 400, name: 'Home' } })]));
}
seqs.push(
  kavachSequence('red signal ahead lowers the permitted speed along a braking curve to 0', [
    { speedMps: 25, lineLimitKmh: 110, redAhead: { distance: 300, name: 'Home' } },
    { speedMps: 0, lineLimitKmh: 110, redAhead: { distance: 0.5, name: 'Home' } },
  ]),
);
seqs.push(kavachSequence('trips 30 m past a red signal, and stays tripped', [{ speedMps: 5, lineLimitKmh: 30, passedRedBy: KAVACH.tripPast + 1 }, { speedMps: 0, lineLimitKmh: 30 }]));
{
  const calls = [];
  for (let kmh = 95; kmh <= 125; kmh += 0.25) calls.push(at(kmh));
  for (let kmh = 125; kmh >= 90; kmh -= 0.25) calls.push(at(kmh));
  for (let kmh = 90; kmh <= 104.5; kmh += 0.5) calls.push(at(kmh));
  for (let kmh = 104.5; kmh >= 101; kmh -= 0.25) calls.push(at(kmh));
  seqs.push(kavachSequence('sweep: line speed 100, 95 -> 125 -> 90 -> 104.5 -> 101 km/h (hysteresis and hold)', calls));
}
{
  // approaching a red signal at a constant 90 km/h, then slowing hard, past it, trip
  const calls = [];
  let d = 2100;
  let kmh = 90;
  while (d > -45) {
    calls.push({ speedMps: kmh / 3.6, lineLimitKmh: 110, front: 5000 - d, redAhead: d > 0 ? { distance: d, name: 'S-12 Home' } : null, passedRedBy: d < 0 ? -d : 0 });
    d -= 5;
    if (d < 900) kmh = Math.max(15, kmh - 1.1);
  }
  seqs.push(kavachSequence('sweep: end of authority, 90 km/h towards a red signal, slowing, overrun and trip', calls));
}
{
  // PSRs + EoA together: target selection, labels, range and >= line limit filters
  const calls = [];
  for (let i = 0; i <= 160; i++) {
    const front = i * 12.5;
    const kmh = 120 - Math.abs(80 - i) * 0.6;
    calls.push({
      speedMps: kmh / 3.6,
      front,
      lineLimitKmh: i < 120 ? 110 : 60,
      limitsAhead: [
        { distance: 800 - front, kmh: 60, label: 'Bridge 41' },
        { distance: 1500 - front, kmh: 30, label: 'Yard' },
        { distance: 2500 - front, kmh: 20, label: 'Beyond range' },
        { distance: 1200 - front, kmh: 110, label: 'Not lower' },
      ],
      redAhead: { distance: 1900 - front, name: 'Buffer stop' },
    });
  }
  seqs.push(kavachSequence('sweep: two PSRs and an end of authority ahead (targets, filters)', calls));
}
const curve = [];
for (const d of [0, 50, 100, 300, 800, 2000])
  for (const vt of [0, 30, 60])
    for (const kmh of [0, 40, 100, 130]) curve.push({ distance: f(d), vTkmh: f(vt), speedMps: f(kmh / 3.6), permitted: curveSpeed(f(d), f(vt), f(kmh / 3.6)) });

// (b) coupled timelines: Kavach + stepTrain exactly as SimulationDriver.protection() wires them
const S0 = 1000;
const line = (kmh) => [{ from: 0, to: 1e6, kmh, reason: 'Line speed' }];
const kavachTimelines = [
  {
    name: 'EoA: red signal 2.5 km ahead at 100 km/h, driver keeps power and never brakes',
    kavach: true,
    limits: line(110),
    redSignalS: S0 + 2500,
    redSignalName: 'S-12 Home',
    init: { ...RELEASED, routeDistance: S0, speedMps: 100 * KMH, lever: 0.6, teActual: 150 },
    sampleEvery: 30,
    segments: [{ leverUp: true, untilStopped: true, extra: 600, cap: 60 * 600 }],
  },
  {
    name: 'EoA: red signal 350 m ahead at 120 km/h, power held: emergency, overrun, trip',
    kavach: true,
    limits: line(130),
    redSignalS: S0 + 350,
    redSignalName: 'S-7 Starter',
    init: { ...RELEASED, routeDistance: S0, speedMps: 120 * KMH, lever: 0.8, teActual: 150 },
    sampleEvery: 30,
    segments: [{ leverUp: true, untilStopped: true, extra: 300, cap: 60 * 600 }, { steps: 300, brakeRelease: true }],
  },
  {
    name: 'EoA: buffer stop 1.2 km ahead at 60 km/h, driver coasts',
    kavach: true,
    limits: line(110),
    bufferStopS: S0 + 1200,
    init: { ...RELEASED, routeDistance: S0, speedMps: 60 * KMH, maxDistance: S0 + 1200 },
    sampleEvery: 30,
    segments: [{ untilStopped: true, extra: 300, cap: 60 * 600 }],
  },
  {
    name: 'PSR 60 ahead, approached and entered at about +6 km/h, coasting: warning only',
    kavach: true,
    limits: [
      { from: 0, to: S0 + 400, kmh: 110, reason: 'Line speed' },
      { from: S0 + 400, to: S0 + 1600, kmh: 60, reason: 'Bridge 41' },
      { from: S0 + 1600, to: 1e6, kmh: 110, reason: 'Line speed' },
    ],
    init: { ...RELEASED, routeDistance: S0, speedMps: 67.5 * KMH },
    sampleEvery: 30,
    segments: [{ steps: 60 * 75 }],
  },
  {
    name: 'PSR 60 ahead at about +12 km/h, driver holds power: throttle off + service brake until 60, repeatedly',
    kavach: true,
    limits: [
      { from: 0, to: S0 + 400, kmh: 110, reason: 'Line speed' },
      { from: S0 + 400, to: S0 + 2600, kmh: 60, reason: 'Bridge 41' },
      { from: S0 + 2600, to: 1e6, kmh: 110, reason: 'Line speed' },
    ],
    init: { ...RELEASED, routeDistance: S0, speedMps: 73 * KMH, lever: 0.3, teActual: 60 },
    sampleEvery: 30,
    segments: [{ steps: 60 * 90, leverUp: true }, { steps: 60 * 20, leverUp: true, kavachOff: true }],
  },
  {
    name: 'Line speed 100 down -1% at full power: warn > 105, service > 110, full service > 115, never emergency',
    kavach: true,
    limits: line(100),
    init: { ...RELEASED, routeDistance: S0, speedMps: 98 * KMH, lever: 1, teActual: 160 },
    sampleEvery: 30,
    segments: [{ steps: 60 * 120, leverUp: true, grade: -0.01 }],
  },
  {
    name: 'WAG-9 freight: line limit capped at its 100 km/h maximum, -1% at full power',
    kavach: true,
    loco: 'wag9',
    consist: 'freight',
    trainLength: 450,
    limits: line(110),
    init: { ...RELEASED, routeDistance: S0, speedMps: 95 * KMH, lever: 1, teActual: 200 },
    sampleEvery: 30,
    segments: [{ steps: 60 * 180, leverUp: true, grade: -0.01 }],
  },
];
write('kavach-run-cases.json', {
  _generated: generated,
  _source: SOURCE,
  kavach: { ...KAVACH },
  dt: DT,
  sequences: seqs,
  curve,
  timelines: kavachTimelines.map(runTimeline),
});

// ─────────────────────────────────────────────────────────────── VCD
console.log('VCD');
function vcdSequence(name, segments, sampleEvery = 1, init = null) {
  const v = createVcd();
  if (init) Object.assign(v, init);
  const out = { name, init: { phase: v.phase, timer: v.timer, warnT: v.warnT, penaltyT: v.penaltyT, penalties: v.penalties }, sampleEvery, segments: [], samples: [], events: [] };
  let call = 0;
  for (const s of segments) {
    const seg = { calls: s.calls, speedKmh: f(s.speedKmh), ack: !!s.ack, leverZero: !!s.leverZero, dt: f(s.dt) };
    out.segments.push(seg);
    for (let i = 0; i < seg.calls; i++) {
      const e = updateVcd(v, { speedKmh: seg.speedKmh, ack: seg.ack, leverZero: seg.leverZero, dt: seg.dt });
      if (e) out.events.push({ call, name: e });
      call++;
      if (call % sampleEvery === 0) out.samples.push({ call, phase: v.phase, timer: v.timer, warnT: v.warnT, penaltyT: v.penaltyT, penalties: v.penalties, secondsLeft: vcdSecondsLeft(v) });
    }
  }
  if (call % sampleEvery !== 0) out.samples.push({ call, phase: v.phase, timer: v.timer, warnT: v.warnT, penaltyT: v.penaltyT, penalties: v.penalties, secondsLeft: vcdSecondsLeft(v) });
  out.totalCalls = call;
  return out;
}
const vseqs = [
  vcdSequence('60 s without acting -> 8 s warning -> penalty; acting resets it (web unit test, dt 0.5)', [
    { calls: 119, speedKmh: 60, dt: 0.5 },
    { calls: 2, speedKmh: 60, dt: 0.5 },
    { calls: 2, speedKmh: 60, ack: true, dt: 0.5 },
    { calls: 137, speedKmh: 60, dt: 0.5 },
  ]),
  vcdSequence('idle at or below 1.5 km/h (web unit test)', [{ calls: 200, speedKmh: 1, dt: 1 }, { calls: 5, speedKmh: 1.5, dt: 1 }]),
  vcdSequence(
    'penalty reset needs 160 s, the lever at 0 and an acknowledgement (web unit test)',
    [
      { calls: 1, speedKmh: 0, ack: true, leverZero: true, dt: 100 },
      { calls: 1, speedKmh: 0, ack: true, leverZero: false, dt: 70 },
      { calls: 1, speedKmh: 0, ack: true, leverZero: true, dt: 1 },
    ],
    1,
    { phase: 'penalty', penaltyT: 0 },
  ),
  vcdSequence(
    'fixed 1/60 s steps: warn at 60 s, penalty 8 s later, reset after 160 s',
    [
      { calls: 60 * 70, speedKmh: 80, dt: DT },
      { calls: 60 * 100, speedKmh: 0, leverZero: true, dt: DT },
      { calls: 60 * 60, speedKmh: 0, ack: true, leverZero: false, dt: DT },
      { calls: 1, speedKmh: 0, ack: true, leverZero: true, dt: DT },
      { calls: 60 * 30, speedKmh: 40, dt: DT },
    ],
    60,
  ),
];
const vcdTimelines = [
  {
    name: 'Realistic: no acknowledgement at 80 km/h: warning at 60 s, penalty brake at 68 s, reset after 160 s',
    vcd: true,
    adhesion: true,
    init: { ...RELEASED, routeDistance: S0, speedMps: 80 * KMH },
    sampleEvery: 60,
    segments: [
      { steps: 60 * 120, grade: -0.002 },
      { steps: 300, brakeRelease: true, vcdAckAtStart: true },
      { steps: 60 * 100 },
      { steps: 600, vcdAckEvery: 60 },
      { steps: 600, leverUp: true },
    ],
  },
  {
    name: 'Realistic: periodic acknowledgements, ack during a warning, sanding and lever moves acknowledge',
    vcd: true,
    adhesion: true,
    init: { ...RELEASED, routeDistance: S0, speedMps: 80 * KMH },
    sampleEvery: 60,
    segments: [
      { steps: 60 * 45 * 5, grade: -0.002, vcdAckEvery: 60 * 45 },
      { steps: 60 * 63, grade: -0.002 },
      { steps: 60 * 30, grade: -0.002, vcdAckAtStart: true },
      { steps: 60 * 40, grade: -0.002, rain: 1, sand: true },
      { steps: 60 * 50, grade: -0.002, rain: 1 },
      { steps: 120, grade: -0.002, rain: 1, leverUp: true },
      { steps: 60 * 50, grade: -0.002, rain: 1 },
    ],
  },
  {
    name: 'Realistic: standing train with brakes held: VCD stays idle',
    vcd: true,
    adhesion: true,
    sampleEvery: 300,
    segments: [{ steps: 60 * 200 }],
  },
  {
    name: 'Realistic: wet-rail start with fog, slip, then sanding (adhesion from protection)',
    vcd: true,
    adhesion: true,
    sampleEvery: 10,
    segments: [
      { steps: 360, brakeRelease: true, rain: 1, fog: 1 },
      { steps: 480, leverUp: true, rain: 1, fog: 1 },
      { steps: 600, leverUp: true, rain: 1, fog: 1, sand: true },
      { steps: 600, leverUp: true, rain: 0.4, fog: 0.5 },
    ],
  },
  {
    name: 'Realistic + Kavach on: VCD penalty while Kavach supervises a PSR',
    vcd: true,
    adhesion: true,
    kavach: true,
    limits: [
      { from: 0, to: S0 + 2500, kmh: 110, reason: 'Line speed' },
      { from: S0 + 2500, to: 1e6, kmh: 50, reason: 'Station approach' },
    ],
    init: { ...RELEASED, routeDistance: S0, speedMps: 90 * KMH },
    sampleEvery: 60,
    segments: [{ steps: 60 * 75, grade: -0.003 }, { steps: 60 * 30, brakeRelease: true }],
  },
];
write('vcd-run-cases.json', {
  _generated: generated,
  _source: SOURCE,
  vcd: { ...VCD },
  dt: DT,
  sequences: vseqs,
  timelines: vcdTimelines.map(runTimeline),
});

// ─────────────────────────────────────────────────────────────── self-check
// Replay every timeline from the WRITTEN files (inputs as the C# side parses them) and compare
// with the recorded samples/events using the C# tolerances: proves the files carry every input.
console.log('Self-check: replaying the written timelines');
{
  const { readFileSync } = await import('fs');
  const tol = (a, b) => Math.abs(a - b) <= 1e-6 + 1e-6 * Math.abs(b);
  let worst = 0;
  let bad = 0;
  for (const file of ['physics-run-cases.json', 'kavach-run-cases.json', 'vcd-run-cases.json']) {
    const data = JSON.parse(readFileSync(join(outDir, file), 'utf8'));
    for (const t of data.timelines) {
      const again = runTimeline({ ...t, segments: t.segments.map((s) => ({ ...s })) });
      if (again.totalSteps !== t.totalSteps || again.samples.length !== t.samples.length || JSON.stringify(again.events) !== JSON.stringify(t.events) || JSON.stringify(again.reverser) !== JSON.stringify(t.reverser)) {
        console.log(`   MISMATCH (steps/events) ${t.name}`);
        bad++;
        continue;
      }
      t.samples.forEach((s, i) => {
        const a = again.samples[i];
        for (const [key, val] of Object.entries(s)) {
          if (typeof val === 'number') {
            const d = Math.abs(a[key] - val) / (1 + Math.abs(val));
            worst = Math.max(worst, d);
            if (!tol(a[key], val)) {
              bad++;
              console.log(`   MISMATCH ${t.name} step ${s.step} ${key}: ${val} vs ${a[key]}`);
            }
          } else if (val !== a[key]) {
            bad++;
            console.log(`   MISMATCH ${t.name} step ${s.step} ${key}: ${val} vs ${a[key]}`);
          }
        }
      });
    }
  }
  console.log(`   ${bad ? bad + ' mismatches' : 'all timelines reproduce'} (worst relative difference ${worst.toExponential(2)})`);
  if (bad) process.exitCode = 1;
}

console.log('\nDone. Copy to mobile/Assets/Tests/EditMode/TestData/:');
console.log('  cp ../shared/golden-tests/{physics,kavach,vcd}-run-cases.json ../mobile/Assets/Tests/EditMode/TestData/');
