#!/usr/bin/env node
// Golden data for the mobile port of signalling.js, journeyManager.js and incidents.js
// (mobile/Assets/_Game/Scripts/Simulation/Signalling.cs, JourneyManager.cs, Incidents.cs).
//
// Usage: cd web && node scripts/golden/signalling-journey.mjs
// Writes ../shared/golden-tests/signalling-journey.json (copy it to
// mobile/Assets/Tests/EditMode/TestData/; SignallingJourneyGoldenTests.cs replays it).
//
// Every expected value is COMPUTED here by the web modules. Inputs are exactly
// representable as 32-bit floats (Math.fround), and the route data each scenario uses
// is embedded in the JSON (also frounded), so C# (float inputs, double internals) and
// JS see identical numbers and must agree exactly.
//
// Runs mirror SimulationDriver.jsx step by step: updateJourney → updateIncidents →
// updateSignalling (ctx: front, speed, dt, stopIndex, rightAway, dwellDone =
// DWELL && dwellTimer < 4, aiSpans) → SPAD / passedAuthorised handling. The train's
// front/speed timeline comes from a simple scripted driver below (not the physics) and
// is recorded per step, so the C# test replays the same inputs.

import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getRouteDef, ROUTE_DEFS } from '../../src/game/routes/index.js';
import { buildRoute } from '../../src/game/routes/buildRoute.js';
import { createSignalling, updateSignalling, failSignal, nextSignal, nextStopSignalAfter } from '../../src/game/simulation/signalling.js';
import { createJourney, updateJourney, journeyHint, JOURNEY_STATE, latenessPenalty, rateStop, stopsOf, scoreJourney } from '../../src/game/simulation/journeyManager.js';
import { planIncidents, updateIncidents, runSpeedLimits, incidentLimitAt, startCautiousRun, tsrBoards, summarizeIncidents } from '../../src/game/simulation/incidents.js';
import { speedLimitFor } from '../../src/game/simulation/trainSimulation.js';
import { DIFFICULTY } from '../../src/game/config/gameConfig.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
const f = Math.fround;
const INF = -1; // JSON has no Infinity: -1 means "no limit"
const fin = (x) => (Number.isFinite(x) ? x : INF);
const q = (x, k) => f(Math.round(x * k) / k); // quantise to a float-exact grid

// ------------------------------------------------------------------ routes
const ROUTE_IDS = ['net-ndls-agc', 'net-csmt-pune', 'howrah-bandel', 'konkan', 'ndls-gzb', 'gatimaan'];
const built = Object.fromEntries(ROUTE_IDS.map((id) => [id, buildRoute(getRouteDef(id) ?? ROUTE_DEFS.find((d) => d.id === id))]));

function routeInput(key, r, journeyOverride = null) {
  const j = journeyOverride ?? r.journey;
  const stops = j.stops ?? [];
  return {
    id: key,
    double: !!r.double,
    signals: r.signals.map((s) => ({ s: f(s.s), lat: f(s.lat), rev: !!s.rev })),
    stations: r.stations.map((s) => ({ id: s.id, code: s.code, platformStart: f(s.platformStart), platformEnd: f(s.platformEnd) })),
    journey: {
      startDistance: f(j.startDistance),
      stopMarker: f(j.stopMarker),
      stopZoneHalfLength: f(j.stopZoneHalfLength),
      approachDistance: f(j.approachDistance),
      stopHoldSeconds: f(j.stopHoldSeconds),
      destinationId: j.destinationId,
      bufferStop: f(j.bufferStop),
      stops: stops.map((s) => ({ stationId: s.stationId, name: s.name, marker: f(s.marker), halfLength: f(s.halfLength), dwell: f(s.dwell), scheduled: f(s.scheduled ?? 0), final: !!s.final })),
    },
    speedLimits: r.speedLimits.map((l) => ({ from: f(l.from), to: f(l.to), kmh: f(l.kmh), reason: l.reason ?? '' })),
    levelCrossings: (r.levelCrossings ?? []).map((lc) => f(lc.s)),
    // web resetJourney: blocked(s) = tunnelAt(s, 15) || bridgeAt(s, 15) (open intervals)
    blocked: [...(r.tunnels ?? []), ...(r.bridges ?? []).filter((b) => b.track !== false)].map((t) => ({ a: f(t.from - 15), b: f(t.to + 15) })),
  };
}

/** The web-shaped route the JS modules see: built from the (frounded) input, so both sides match. */
function model(inp) {
  return {
    double: inp.double,
    signals: inp.signals.map((s) => ({ ...s })),
    stations: inp.stations.map((s) => ({ ...s })),
    journey: { ...inp.journey, stops: inp.journey.stops.map((s) => ({ ...s })) },
    speedLimits: inp.speedLimits.map((l) => ({ ...l })),
    levelCrossings: inp.levelCrossings.map((s) => ({ s })),
  };
}
const inSpan = (spans, s) => spans.some((b) => s > b.a && s < b.b);

const routes = [];
const routeIdx = {};
function addRoute(key, r, journeyOverride) {
  routeIdx[key] = routes.length;
  routes.push(routeInput(key, r, journeyOverride));
}
for (const id of ROUTE_IDS) addRoute(id, built[id]);
// difficulty variant: the trainee stop zone (gameStore refreshJourneyCfg)
{
  const r = built['net-ndls-agc'];
  const half = DIFFICULTY.trainee.stopZoneHalf;
  addRoute('net-ndls-agc#trainee', r, { ...r.journey, stopZoneHalfLength: half, stops: r.journey.stops.map((s) => ({ ...s, halfLength: half })) });
  // a journey config without stops (stopsOf fallback: one final stop at cfg.stopMarker)
  const g = built['ndls-gzb'];
  addRoute('ndls-gzb#nostops', g, { ...g.journey, stops: [] });
}

const kindOf = (sig) => sig.kind;
const ASP = { red: 'r', yellow: 'y', yy: 'd', green: 'g' };
const aspects = (list) => list.map((s) => ASP[s.aspect]).join('');

// ------------------------------------------------------------------ PRNG + creation
const prng = [];
{
  // mulberry32 exactly as signalling.js / incidents.js (via createSignalling's first draws is indirect,
  // so reproduce the function here and check it against createSignalling below)
  const seeded = (seed) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  for (const seed of [0, 1, 2, 3, 42, 123456789, 999999999, -5, -2147483648]) {
    const r = seeded(seed);
    prng.push({ seed, values: Array.from({ length: 12 }, () => r()) });
  }
}

const signalLists = routes.map((inp) => {
  const st = createSignalling(model(inp), { seed: 1, holdChance: 0 });
  const out = (s) => ({ id: s.id, s: s.s, lat: s.lat, rev: s.rev, kind: kindOf(s), stationId: s.stationId ?? '', name: s.name, stopIdx: s.stopIdx, final: !!s.final });
  return { route: inp.id, fourAspect: st.fourAspect, bufferStop: st.bufferStop, up: st.up.map(out), down: st.down.map(out) };
});

const creates = [];
for (let ri = 0; ri < routes.length; ri++) {
  for (const seed of [1, 2, 3, 7, 8, 42, 123456789, -5]) {
    for (const holdChance of [0.35, 1, 0]) {
      const st = createSignalling(model(routes[ri]), { seed, holdChance });
      creates.push({ route: ri, seed, holdChance, held: st.up.map((s) => (s.held ? '1' : '0')).join(''), holdWaits: st.up.filter((s) => s.held).map((s) => s.holdWait) });
    }
  }
}

// ------------------------------------------------------------------ nextSignal / nextStopSignalAfter
const nextCases = [];
for (let ri = 0; ri < routes.length; ri++) {
  const st = createSignalling(model(routes[ri]), { seed: 1, holdChance: 0 });
  const fronts = [0, routes[ri].journey.startDistance];
  for (const sg of st.up) fronts.push(f(sg.s - 0.5), sg.s, f(sg.s - 400.25), f(sg.s - 2600));
  fronts.push(f(routes[ri].journey.bufferStop));
  for (const front of fronts) {
    for (const range of [2500, 500]) {
      const n = nextSignal(st, front, range);
      nextCases.push({ route: ri, front, range, id: n ? n.id : -1, distance: n ? n.distance : 0 });
    }
    const ns = nextStopSignalAfter(st, front);
    nextCases.push({ route: ri, front, range: -1, id: ns ? ns.id : -1, distance: 0 });
  }
}

// ------------------------------------------------------------------ incident plans
function planOut(inc, base) {
  const lim = runSpeedLimits(base, inc);
  return {
    hasTsr: !!inc.tsr,
    tsr: inc.tsr ? { from: inc.tsr.from, to: inc.tsr.to, kmh: inc.tsr.kmh, reason: inc.tsr.reason, maxOverKmh: inc.tsr.maxOverKmh } : { from: 0, to: 0, kmh: 0, reason: '', maxOverKmh: 0 },
    boards: inc.boards.map((b) => ({ s: b.s, kind: b.kind, label: b.label })),
    hasFailed: !!inc.failedSignal,
    failed: inc.failedSignal ? { ...inc.failedSignal } : { s: 0, name: '', waitS: 0, codeSounded: false, passed: false },
    hasAcp: !!inc.acp,
    acp: inc.acp ? { ...inc.acp } : { s: 0, coach: 0, phase: '', resetLeft: 0, codeSounded: false },
    hasDerail: !!inc.derailment,
    derail: inc.derailment ? { ...inc.derailment } : { s: 0, from: 0, to: 0, lat: 0, seed: 0 },
    limitsCount: lim.length, // runSpeedLimits = the route's limits (+ the caution order last, checked via tsr)
    summary: summarizeIncidents(inc).map((x) => ({ ...x })),
  };
}

const plans = [];
for (let ri = 0; ri < routes.length; ri++) {
  const inp = routes[ri];
  const r = model(inp);
  const autos = createSignalling(r, { seed: 1, holdChance: 0 }).up.filter((x) => x.kind === 'auto');
  const len = inp.journey.stopMarker - inp.journey.startDistance;
  const badSite = [{ a: f(inp.journey.startDistance + 0.2 * len), b: f(inp.journey.startDistance + 0.55 * len) }];
  const variants = [
    { passenger: true, coachCount: 12, night: false, bad: false },
    { passenger: false, coachCount: 12, night: true, bad: false },
    { passenger: true, coachCount: 24, night: true, bad: true },
  ];
  for (const mode of ['off', 'occasional', 'always', 'derailment', 'bogus']) {
    for (const seed of [1, 2, 3, 4, 5, 7, 42, 99991, 123456789]) {
      for (let vi = 0; vi < variants.length; vi++) {
        if (vi > 0 && ![3, 42].includes(seed)) continue;
        const v = variants[vi];
        const bad = v.bad ? badSite : [];
        const inc = planIncidents(r, {
          seed,
          mode,
          passenger: v.passenger,
          coachCount: v.coachCount,
          night: v.night,
          autoSignals: autos,
          blocked: (s) => inSpan(inp.blocked, s),
          siteOk: (s) => !inSpan(bad, s),
        });
        plans.push({ route: ri, mode, seed, passenger: v.passenger, coachCount: v.coachCount, night: v.night, badSite: bad, expected: planOut(inc, r.speedLimits) });
      }
    }
  }
}

// ------------------------------------------------------------------ small pure cases
const boardCases = [
  { from: 3000, to: 3400, kmh: 30 },
  { from: 12345, to: 12890, kmh: 30 },
].map((t) => ({ tsr: t, boards: tsrBoards(t).map((b) => ({ ...b })) }));
const lateness = [-100, 0, 29.9, 30, 30.5, 45, 100, 179.99, 180, 181, 1e4].map((x) => ({ x, y: latenessPenalty(x) }));
const ratings = [0, 4.999, 5, 5.0001, 12, 15, 15.5, 30, 44].map((x) => ({ x, y: rateStop(x) }));
// summaries of hand-made states (exceeded caution order, km formatting ties, failed signal variants, ACP)
const summaryCases = [];
for (const st of [
  { tsr: { from: 12350, to: 12800, kmh: 30, maxOverKmh: 0.5 }, failedSignal: null, acp: null, derailment: null },
  { tsr: { from: 12250, to: 12800, kmh: 30, maxOverKmh: 14.5 }, failedSignal: { name: 'Automatic 8 km', passed: true, codeSounded: true }, acp: { phase: 'done', coach: 7, codeSounded: false }, derailment: null },
  { tsr: { from: 7449, to: 7900, kmh: 30, maxOverKmh: 1.0000001 }, failedSignal: { name: 'Automatic 13.5 km', passed: true, codeSounded: false }, acp: { phase: 'resetting', coach: 1, codeSounded: true }, derailment: { s: 1 } },
  { tsr: { from: 950, to: 1300, kmh: 30, maxOverKmh: 2.5 }, failedSignal: { name: 'Automatic 9.1 km', passed: false, codeSounded: false }, acp: { phase: 'pending', coach: 2, codeSounded: false }, derailment: null },
  { tsr: { from: 16050, to: 16500, kmh: 30, maxOverKmh: 3.5 }, failedSignal: null, acp: { phase: 'venting', coach: 3, codeSounded: false }, derailment: { s: 2 } },
]) {
  summaryCases.push({
    hasTsr: !!st.tsr,
    tsrFrom: st.tsr?.from ?? 0,
    tsrKmh: st.tsr?.kmh ?? 0,
    tsrMaxOver: st.tsr?.maxOverKmh ?? 0,
    derailment: !!st.derailment,
    hasFailed: !!st.failedSignal,
    failedName: st.failedSignal?.name ?? '',
    failedPassed: !!st.failedSignal?.passed,
    failedCode: !!st.failedSignal?.codeSounded,
    hasAcp: !!st.acp,
    acpPhase: st.acp?.phase ?? '',
    acpCoach: st.acp?.coach ?? 0,
    acpCode: !!st.acp?.codeSounded,
    summary: summarizeIncidents(st).map((x) => ({ ...x })),
  });
}

// ------------------------------------------------------------------ recorded runs
const CTRL = [
  // brake, direction, bp, throttle  (journeyHint's READY branch reads these)
  { brake: 1, direction: 1, bp: 3.5, throttle: 0 },
  { brake: 0, direction: 0, bp: 3.5, throttle: 0 },
  { brake: 0, direction: 1, bp: 4.5, throttle: 0 },
  { brake: 0, direction: 1, bp: 5, throttle: 0 },
  { brake: 0, direction: 1, bp: 5, throttle: 0.4 },
];
const DEFAULT_READY = [[0, 6], [1, 6], [2, 6], [3, 6], [4, 6]]; // [ctrl index, steps]

function runScenario(def) {
  const inp = routes[routeIdx[def.route]];
  const r = model(inp);
  const cfg = r.journey;
  const stops = stopsOf(cfg);
  const sg = createSignalling(r, { seed: def.seed, holdChance: def.holdChance ?? 0.35 });
  const blocked = (s) => inSpan(inp.blocked, s);
  const inc = planIncidents(r, {
    seed: def.incSeed ?? 1,
    mode: def.incMode ?? 'off',
    passenger: def.passenger ?? true,
    coachCount: def.coachCount ?? 12,
    night: !!def.night,
    autoSignals: sg.up.filter((x) => x.kind === 'auto'),
    blocked,
  });
  if (inc.failedSignal) failSignal(sg, inc.failedSignal.s, inc.failedSignal.waitS);
  const limits = runSpeedLimits(r.speedLimits, inc);
  const journey = createJourney();
  if (def.presetState) journey.state = def.presetState;
  const dt = f(def.dt);
  const L = def.trainLength ?? 400;
  const spadMode = def.spadMode ?? 'penalty';
  const ai = def.ai ?? [];
  const D = {
    vCap: def.vCap ?? 27,
    acc: 0.5,
    dec: 0.7,
    emergencyDec: 1.2,
  };

  // recorded inputs
  const speedIn = [];
  let ctrlIn = '';
  let emergIn = '';
  const horn = [];
  // expected outputs
  const samples = [];
  const events = [];

  let front = f(def.startFront ?? cfg.startDistance);
  let speed = f(def.startSpeed ?? 0);
  let maxSpeed = 0;
  let emergency = false;
  let emergencyHold = 0;
  let readyPlan = (def.ready ?? DEFAULT_READY).flatMap(([c, n]) => Array(n).fill(c));
  let ctrl = readyPlan.length ? readyPlan[0] : 4;
  let dwellSeconds = 0; // time standing in DWELL (early-departure scenario)
  const custom = (def.customStops ?? {});
  const customPos = {};
  let customHold = 0;
  let reverse = false;
  let failedWait = 0;
  let signalHornDone = false;
  let acpSince = -1;
  let acpHornDone = false;
  let lastState = null;
  let lastIdx = -1;
  let done = 0;
  const ignore = new Set(def.ignoreReds ?? []);
  const skip = new Set(def.skipStops ?? []);

  const lineV = (s) => {
    const base = def.ignoreTsr ? r.speedLimits : limits;
    let v = Math.min(D.vCap, speedLimitFor(base, s - L, s) / 3.6 - 0.8);
    for (const l of base) if (l.from > s) v = Math.min(v, Math.sqrt((l.kmh / 3.6 - 0.8) ** 2 + 2 * D.dec * Math.max(0, l.from - s - 30)));
    const il = incidentLimitAt(inc, s);
    if (il < Infinity) v = Math.min(v, il / 3.6 - 0.4);
    if (def.overspeed && s > def.overspeed.from && s < def.overspeed.to) v = (speedLimitFor(base, s - L, s) + def.overspeed.extraKmh) / 3.6;
    return v;
  };

  for (let k = 0; k < def.maxSteps; k++) {
    // ---------------- the scripted driver decides this step's front / speed (from last step's state)
    let hornCode = null;
    if (def.fixed) {
      // constant inputs (unit-test style runs)
    } else if (k < readyPlan.length) {
      ctrl = readyPlan[k];
      speed = f(0);
    } else {
      ctrl = 4;
      let target; // speed we want now
      const inDwell = journey.state === JOURNEY_STATE.DWELL;
      if (emergency) {
        target = 0;
        if (speed === 0) {
          emergencyHold += dt;
          if (emergencyHold >= 5) {
            emergency = false;
            emergencyHold = 0;
          }
        }
      }
      const acp = inc.acp;
      if (acp && acp.phase === 'venting' && acpSince < 0) acpSince = 0;
      if (acpSince >= 0) acpSince += dt;
      if (acp && acp.phase !== 'pending' && acp.phase !== 'done') target = 0;
      if (acp && !acpHornDone && acpSince > 2) {
        hornCode = 'o o --';
        acpHornDone = true;
      }
      if (inDwell) {
        dwellSeconds += dt;
        const e = def.early;
        target = e && e.stopIndex === journey.stopIndex && dwellSeconds >= e.after ? undefined : 0;
      } else dwellSeconds = 0;
      if (target === undefined || target === null || (!emergency && target !== 0)) {
        // where must we stop?
        let stopAt = Infinity;
        const idx = journey.stopIndex;
        if (journey.state !== JOURNEY_STATE.COMPLETED && journey.state !== JOURNEY_STATE.DWELL && !skip.has(idx)) {
          const list = custom[idx];
          if (list && (customPos[idx] ?? 0) < list.length) {
            const c = list[customPos[idx] ?? 0];
            stopAt = c.at;
            reverse = !!c.reverse;
          } else stopAt = stops[idx].marker + (def.stopBias ?? 1.5);
        }
        if (!reverse) {
          for (const s of sg.up) {
            if (s.s > front + 0.01 && s.aspect === 'red' && !s.authorised && !ignore.has(s.id)) {
              stopAt = Math.min(stopAt, s.s - 20);
              break;
            }
          }
        }
        if (def.endAt !== undefined && stopAt === Infinity) stopAt = Infinity;
        const dist = reverse ? front - stopAt : stopAt - front;
        if (dist <= 0.5) target = 0;
        else target = Math.min(reverse ? 0.8 : lineV(front), Math.max(0.5, Math.sqrt(2 * D.dec * dist)));
        // custom stop sequence: hold, then move on to the next target
        const list = custom[idx];
        if (list && (customPos[idx] ?? 0) < list.length && dist <= 0.5 && speed === 0) {
          customHold += dt;
          if (customHold >= list[customPos[idx] ?? 0].hold) {
            customPos[idx] = (customPos[idx] ?? 0) + 1;
            customHold = 0;
            reverse = false;
          }
        }
      }
      if (emergency) target = 0;
      // GR 9.02: standing at the failed signal, whistle '-----' after 5 s
      const fs = inc.failedSignal;
      if (fs && !fs.passed && speed === 0 && fs.s - front > 0 && fs.s - front < 450) {
        failedWait += dt;
        if (!signalHornDone && failedWait > 5) {
          hornCode = '-----';
          signalHornDone = true;
        }
      }
      // integrate (Euler), quantised to float-exact grids
      const dec = emergency ? D.emergencyDec : acp && acp.phase === 'venting' ? 1.0 : D.dec;
      let v = speed;
      if (target > v) v = Math.min(target, v + D.acc * dt);
      else v = Math.max(target, v - dec * dt);
      if (target === 0 && v < 0.3) v = 0;
      if (v < 0) v = 0;
      speed = q(v, 4096);
    }
    // every step: front = q(front ± speed·dt) on a 1/256 m grid (C# rebuilds it the same way)
    front = q(reverse ? front - speed * dt : front + speed * dt, 256);
    if (def.hornAt && def.hornAt[k]) hornCode = def.hornAt[k];
    maxSpeed = Math.max(maxSpeed, speed);
    speedIn.push(speed);
    ctrlIn += String(ctrl + (reverse ? 5 : 0));
    emergIn += emergency ? '1' : '0';
    if (hornCode) horn.push({ k, code: hornCode });

    // ---------------- the modules, in SimulationDriver order
    const c = CTRL[ctrl];
    const train = { routeDistance: front, speedMps: speed, emergency, maxSpeedReachedMps: maxSpeed, brake: emergency ? 1 : c.brake, direction: c.direction, bp: c.bp, throttle: c.throttle };
    const lim = Math.min(speedLimitFor(limits, front - L, front), incidentLimitAt(inc, front));
    updateJourney(journey, train, dt, cfg, lim);
    const fsg = inc.failedSignal;
    const waitingAtFailed = !!fsg && !fsg.passed && fsg.s - front > 0 && fsg.s - front < 450 && speed < 0.5;
    const ie = updateIncidents(inc, { front, rear: front - L, speed, dt, hornCode, waitingAtFailed });
    let n = 0;
    const spans = [];
    for (const a of ai) {
      if (k < a.departStep) continue;
      const af = f(a.startFront - a.speed * dt * (k - a.departStep));
      if (af + a.length < 0) continue;
      spans[n++] = [af, f(af + a.length)];
    }
    const se = updateSignalling(sg, {
      front,
      speed,
      dt,
      stopIndex: journey.stopIndex,
      rightAway: journey.rightAway,
      dwellDone: journey.state === JOURNEY_STATE.DWELL && journey.dwellTimer < 4,
      aiSpans: spans,
    });
    for (const e of ie) events.push({ k, src: 'inc', type: e.type, sig: -1 });
    for (const e of se) {
      events.push({ k, src: 'sig', type: e.type, sig: e.signal.id });
      if (e.type === 'spad') {
        emergency = true; // SimulationDriver: emergencyBrake() after a SPAD
        if (spadMode === 'penalty') journey.spadPenalties++;
      } else if (e.type === 'passedAuthorised') {
        const next = nextStopSignalAfter(sg, e.signal.s);
        startCautiousRun(inc, { signalS: e.signal.s, nextStopSignalS: next?.s, obscured: !!def.obscured });
      }
    }
    let hadJourneyEvent = false;
    while (journey.events.length) {
      events.push({ k, src: 'jour', type: journey.events.shift(), sig: -1 });
      hadJourneyEvent = true;
    }

    // ---------------- sample
    const changed = journey.state !== lastState || journey.stopIndex !== lastIdx;
    lastState = journey.state;
    lastIdx = journey.stopIndex;
    if (k < 40 || k % def.sampleEvery === 0 || ie.length || se.length || hadJourneyEvent || changed || hornCode) {
      const fsig = sg.up.find((x) => x.failed);
      samples.push({
        k,
        f: front,
        st: journey.state,
        si: journey.stopIndex,
        dw: journey.dwellTimer,
        sto: journey.stopTimer,
        el: journey.elapsed,
        os: journey.overspeedSeconds,
        mo: journey.maxOverspeedKmh,
        eu: journey.emergencyUsed,
        ed: journey.earlyDepartures,
        sp: journey.spadPenalties,
        nr: journey.stopResults.length,
        ra: journey.rightAway.join(','),
        h: journeyHint(journey, train, cfg),
        u: aspects(sg.up),
        d: aspects(sg.down),
        hd: sg.up.map((s) => (s.held ? '1' : '0')).join(''),
        sd: sg.up.map((s) => (s.spad ? '1' : '0')).join(''),
        ps: sg.passed,
        v: sg.version,
        fw: fsig ? fsig.failWaited : 0,
        au: fsig ? fsig.authorised : false,
        lm: fin(lim),
        il: fin(incidentLimitAt(inc, front)),
        rt: inc.restriction ? inc.restriction.to : INF,
        ap: inc.acp ? inc.acp.phase : '',
        ar: inc.acp ? inc.acp.resetLeft : 0,
        tm: inc.tsr ? inc.tsr.maxOverKmh : 0,
        fp: inc.failedSignal ? inc.failedSignal.passed : false,
        fc: inc.failedSignal ? inc.failedSignal.codeSounded : false,
        ac: inc.acp ? inc.acp.codeSounded : false,
      });
    }
    if (journey.state === JOURNEY_STATE.COMPLETED && ++done > 5) break;
    if (def.endAt !== undefined && front >= def.endAt) break;
  }

  const res = journey.result;
  return {
    name: def.name,
    route: routeIdx[def.route],
    seed: def.seed,
    holdChance: def.holdChance ?? 0.35,
    incMode: def.incMode ?? 'off',
    incSeed: def.incSeed ?? 1,
    passenger: def.passenger ?? true,
    coachCount: def.coachCount ?? 12,
    night: !!def.night,
    obscured: !!def.obscured,
    spadMode,
    presetState: def.presetState ?? '',
    trainLength: L,
    dt,
    steps: speedIn.length,
    startFront: f(def.startFront ?? cfg.startDistance),
    // speed per step, run-length encoded: speedVals[i] repeated speedRuns[i] times
    ...rle(speedIn),
    ctrl: ctrlIn,
    emergency: emergIn,
    horn,
    ai: ai.map((a) => ({ ...a })),
    ctrlTable: CTRL,
    samples,
    events,
    completed: !!res,
    result: res
      ? {
          elapsed: res.elapsed,
          maxSpeedKmh: res.maxSpeedKmh,
          stopOffset: res.stopOffset,
          stopRating: res.stopRating,
          overspeedSeconds: res.overspeedSeconds,
          maxOverspeedKmh: res.maxOverspeedKmh,
          emergencyUsed: res.emergencyUsed,
          missedStops: res.missedStops,
          earlyDepartures: res.earlyDepartures,
          spads: res.spads,
          scheduled: res.scheduled ?? 0,
          lateSeconds: res.lateSeconds,
          score: res.score,
        }
      : { elapsed: 0, maxSpeedKmh: 0, stopOffset: 0, stopRating: '', overspeedSeconds: 0, maxOverspeedKmh: 0, emergencyUsed: false, missedStops: 0, earlyDepartures: 0, spads: 0, scheduled: 0, lateSeconds: 0, score: 0 },
    stops: journey.stopResults.map((s) => ({ stationId: s.stationId, name: s.name, missed: !!s.missed, offset: s.offset ?? 0, rating: s.rating ?? '', arrivedAt: s.arrivedAt ?? 0, scheduled: s.scheduled ?? 0, late: s.late ?? 0 })),
    scoreNow: scoreJourney(0, journey),
    summary: summarizeIncidents(inc).map((x) => ({ ...x })),
  };
}

const sigOf = (routeKey, seed, pred) => createSignalling(model(routes[routeIdx[routeKey]]), { seed, holdChance: 0.35 }).up.find(pred);
const fdbStarter = sigOf('net-ndls-agc', 1, (s) => s.kind === 'starter' && s.stationId === 'fdb');
const fdbHome = sigOf('net-ndls-agc', 1, (s) => s.kind === 'home' && s.stationId === 'fdb');
const fdb = built['net-ndls-agc'].journey.stops[0];

const RUNS = [
  {
    // whole leg, both home signals held (seed 8), two AI trains on the down line
    name: 'ndls-agc full leg obeying signals, held homes, AI on the down line',
    route: 'net-ndls-agc',
    seed: 8,
    dt: 0.1,
    maxSteps: 20000,
    sampleEvery: 50,
    ai: [
      { startFront: 19300, speed: 30, length: 400, departStep: 0 },
      { startFront: 19300, speed: 22, length: 600, departStep: 3000 },
      { startFront: 12000, speed: 0, length: 300, departStep: 100 },
    ],
    overspeed: { from: 5000, to: 6500, extraKmh: 12 },
  },
  {
    name: 'ndls-agc halt at Faridabad at 1/60 s (stop, dwell, starter clears, right-away)',
    route: 'net-ndls-agc',
    seed: 7,
    dt: 1 / 60,
    startFront: 1700,
    startSpeed: 18,
    ready: [],
    maxSteps: 14000,
    sampleEvery: 120,
    endAt: 4400,
  },
  {
    name: 'early departure from Faridabad: early, starter red, SPAD',
    route: 'net-ndls-agc',
    seed: 5,
    dt: 0.1,
    startFront: 1700,
    startSpeed: 18,
    ready: [],
    maxSteps: 6000,
    sampleEvery: 10,
    early: { stopIndex: 0, after: 10 },
    ignoreReds: [fdbStarter.id],
    endAt: 5200,
  },
  {
    name: 'missed stop: runs through Faridabad (SPAD at its starter), completes the leg',
    route: 'net-ndls-agc',
    seed: 7,
    dt: 0.1,
    maxSteps: 20000,
    sampleEvery: 50,
    skipStops: [0],
    ignoreReds: [fdbStarter.id],
  },
  {
    name: 'stopped short, overshoot, back up into the zone at Faridabad',
    route: 'net-ndls-agc',
    seed: 5,
    dt: 0.1,
    startFront: 2100,
    startSpeed: 15,
    ready: [],
    maxSteps: 6000,
    sampleEvery: 10,
    customStops: { 0: [{ at: fdb.marker - fdb.halfLength - 40, hold: 4 }, { at: fdb.marker + 45, hold: 4 }, { at: fdb.marker + 2, hold: 0, reverse: true }] },
    endAt: 4800,
  },
  {
    name: 'SPAD at a held home signal (seed 7), emergency, then the halt',
    route: 'net-ndls-agc',
    seed: 7,
    dt: 0.1,
    startFront: 1200,
    startSpeed: 25,
    ready: [],
    maxSteps: 6000,
    sampleEvery: 10,
    ignoreReds: [fdbHome.id],
    endAt: 4400,
  },
  {
    name: 'trainee SPAD mode (warn: no penalty)',
    route: 'net-ndls-agc',
    seed: 7,
    dt: 0.1,
    startFront: 1200,
    startSpeed: 25,
    ready: [],
    maxSteps: 3000,
    sampleEvery: 50,
    ignoreReds: [fdbHome.id],
    spadMode: 'warn',
    endAt: 3200,
  },
  {
    name: 'GR 9.02 failed automatic signal + caution order + alarm chain (incidents always, seed 3)',
    route: 'net-ndls-agc',
    seed: 10,
    incMode: 'always',
    incSeed: 3,
    dt: 0.1,
    maxSteps: 22000,
    sampleEvery: 50,
  },
  {
    name: 'csmt-pune ghat leg, night: failed signal 2 min wait, obscured view 8 km/h (occasional seed 7)',
    route: 'net-csmt-pune',
    seed: 9,
    incMode: 'occasional',
    incSeed: 7,
    night: true,
    obscured: true,
    dt: 0.1,
    maxSteps: 24000,
    sampleEvery: 50,
  },
  {
    name: 'csmt-pune caution order exceeded (occasional seed 3), late arrival',
    route: 'net-csmt-pune',
    seed: 2,
    incMode: 'occasional',
    incSeed: 3,
    ignoreTsr: true,
    vCap: 18,
    dt: 0.1,
    maxSteps: 24000,
    sampleEvery: 50,
  },
  {
    name: 'howrah-bandel: four stops, three held homes (seed 6)',
    route: 'howrah-bandel',
    seed: 6,
    dt: 0.1,
    maxSteps: 22000,
    sampleEvery: 50,
  },
  {
    name: 'konkan single line (3-aspect) to Karmali and beyond',
    route: 'konkan',
    seed: 8,
    dt: 0.1,
    maxSteps: 12000,
    sampleEvery: 50,
    endAt: 9500,
    ai: [{ startFront: 15800, speed: 20, length: 500, departStep: 0 }],
  },
  {
    name: 'trainee stop zone: stops 40 m past the marker, inside the 45 m half zone',
    route: 'net-ndls-agc#trainee',
    seed: 5,
    dt: 0.1,
    startFront: 2100,
    startSpeed: 15,
    ready: [],
    maxSteps: 3000,
    sampleEvery: 10,
    stopBias: 40,
    endAt: 4000,
  },
  {
    name: 'no stops in the journey config: single final stop (ndls-gzb)',
    route: 'ndls-gzb#nostops',
    seed: 3,
    dt: 0.1,
    maxSteps: 12000,
    sampleEvery: 50,
    stopBias: -9,
  },
  {
    name: 'unit: completes only after holding the stop (APPROACHING preset, dt 1)',
    route: 'ndls-gzb',
    seed: 1,
    dt: 1,
    fixed: true,
    presetState: JOURNEY_STATE.APPROACHING,
    startFront: built['ndls-gzb'].journey.stopMarker - 2,
    startSpeed: 0,
    ready: [],
    maxSteps: 8,
    sampleEvery: 1,
  },
  {
    name: 'unit: standing outside the zone never completes (RUNNING preset, dt 1)',
    route: 'ndls-gzb',
    seed: 1,
    dt: 1,
    fixed: true,
    presetState: JOURNEY_STATE.RUNNING,
    startFront: built['ndls-gzb'].journey.stopMarker + 200,
    startSpeed: 0,
    ready: [],
    maxSteps: 20,
    sampleEvery: 1,
  },
];

function rle(xs) {
  const speedVals = [];
  const speedRuns = [];
  for (const x of xs) {
    if (speedVals.length && speedVals[speedVals.length - 1] === x) speedRuns[speedRuns.length - 1]++;
    else {
      speedVals.push(x);
      speedRuns.push(1);
    }
  }
  return { speedVals, speedRuns };
}

const runs = RUNS.map(runScenario);

// sanity: the scenarios exercise what they claim (fails loudly if the web changes under them)
const has = (run, type) => run.events.some((e) => e.type === type);
const byName = (s) => runs.find((r) => r.name.startsWith(s));
const checks = [
  [byName('ndls-agc full leg').completed && has(byName('ndls-agc full leg'), 'cleared') && byName('ndls-agc full leg').result.overspeedSeconds > 0, 'full leg completes with held homes + overspeed'],
  [has(byName('ndls-agc halt'), 'rightAway'), 'halt right-away'],
  [has(byName('early departure'), 'early') && has(byName('early departure'), 'spad'), 'early + spad'],
  [has(byName('missed stop'), 'missed') && byName('missed stop').completed, 'missed'],
  [byName('stopped short').samples.some((s) => s.h.startsWith('Overshot')) && byName('stopped short').samples.some((s) => s.h.startsWith('Move up')) && has(byName('stopped short'), 'arrived'), 'short + overshoot'],
  [has(byName('SPAD at a held'), 'spad') && byName('SPAD at a held').samples.at(-1).sp === 1, 'spad home'],
  [byName('trainee SPAD').samples.at(-1).sp === 0 && has(byName('trainee SPAD'), 'spad'), 'trainee spad'],
  [['authorised', 'passedAuthorised', 'restrictionEnded', 'acpPulled', 'acpReset', 'signalCode', 'acpCode'].every((t) => has(byName('GR 9.02'), t)) && byName('GR 9.02').completed, 'GR 9.02 + ACP'],
  [has(byName('csmt-pune ghat'), 'passedAuthorised') && byName('csmt-pune ghat').samples.some((s) => s.il === 8), 'night obscured'],
  [byName('csmt-pune caution').summary.some((s) => s.kind === 'tsr' && !s.ok) && byName('csmt-pune caution').result.lateSeconds > 30, 'tsr exceeded'],
  [byName('howrah-bandel').completed && byName('howrah-bandel').result.missedStops === 0 && byName('howrah-bandel').stops.length === 4, 'howrah 4 stops'],
  [!byName('konkan').samples.some((s) => s.u.includes('d')) && byName('konkan').samples.some((s) => s.d.includes('r')), 'konkan 3-aspect + AI'],
  [byName('ndls-agc full leg').samples.some((s) => s.d.includes('r')), 'AI red on down line'],
  [has(byName('trainee stop zone'), 'arrived'), 'trainee zone'],
  [byName('no stops').completed, 'no stops'],
  [byName('unit: completes').completed && !byName('unit: standing').completed, 'unit journey'],
];
const failed = checks.filter(([ok]) => !ok).map(([, what]) => what);
if (failed.length) {
  console.error('Scenario checks failed:', failed.join('; '));
  process.exit(1);
}


// Self-check: replay every run from its recorded inputs alone, exactly as the C# test does,
// so the JSON is known to carry everything needed (start, speeds, reverse flags, AI, horn).
function replayFromJson(o) {
  const q2 = q;
  const ASP2 = ASP;
let bad = 0;
for (const run of o.runs) {
  const inp = o.routes[run.route];
  const r = { double: inp.double, signals: inp.signals, stations: inp.stations, journey: inp.journey, speedLimits: inp.speedLimits, levelCrossings: inp.levelCrossings.map((s) => ({ s })) };
  const sg = createSignalling(r, { seed: run.seed, holdChance: run.holdChance });
  const inc = planIncidents(r, { seed: run.incSeed, mode: run.incMode, passenger: run.passenger, coachCount: run.coachCount, night: run.night, autoSignals: sg.up.filter((x) => x.kind === 'auto'), blocked: (s) => inp.blocked.some((b) => s > b.a && s < b.b) });
  if (inc.failedSignal) failSignal(sg, inc.failedSignal.s, inc.failedSignal.waitS);
  const limits = runSpeedLimits(r.speedLimits, inc);
  const j = createJourney();
  if (run.presetState) j.state = run.presetState;
  const speeds = run.speedVals.flatMap((v, i) => Array(run.speedRuns[i]).fill(v));
  const horn = Object.fromEntries(run.horn.map((h) => [h.k, h.code]));
  let front = run.startFront, max = 0, si = 0, ei = 0, err = null;
  for (let k = 0; k < run.steps && !err; k++) {
    const speed = speeds[k]; const c = +run.ctrl[k]; const rev = c >= 5; const ct = run.ctrlTable[c % 5]; const em = run.emergency[k] === '1';
    front = q2(rev ? front - speed * run.dt : front + speed * run.dt, 256);
    max = Math.max(max, speed);
    const hornCode = horn[k] ?? null;
    const train = { routeDistance: front, speedMps: speed, emergency: em, maxSpeedReachedMps: max, brake: em ? 1 : ct.brake, direction: ct.direction, bp: ct.bp, throttle: ct.throttle };
    const lim = Math.min(speedLimitFor(limits, front - run.trainLength, front), incidentLimitAt(inc, front));
    updateJourney(j, train, run.dt, r.journey, lim);
    const fs = inc.failedSignal;
    const ie = updateIncidents(inc, { front, rear: front - run.trainLength, speed, dt: run.dt, hornCode, waitingAtFailed: !!fs && !fs.passed && fs.s - front > 0 && fs.s - front < 450 && speed < 0.5 });
    const spans = [];
    for (const a of run.ai) { if (k < a.departStep) continue; const af = f(a.startFront - a.speed * run.dt * (k - a.departStep)); if (af + a.length < 0) continue; spans.push([af, f(af + a.length)]); }
    const se = updateSignalling(sg, { front, speed, dt: run.dt, stopIndex: j.stopIndex, rightAway: j.rightAway, dwellDone: j.state === 'dwell' && j.dwellTimer < 4, aiSpans: spans });
    const got = [...ie.map((e) => `inc:${e.type}:-1`)];
    for (const e of se) { got.push(`sig:${e.type}:${e.signal.id}`); if (e.type === 'spad' && run.spadMode === 'penalty') j.spadPenalties++; else if (e.type === 'passedAuthorised') startCautiousRun(inc, { signalS: e.signal.s, nextStopSignalS: nextStopSignalAfter(sg, e.signal.s)?.s, obscured: run.obscured }); }
    while (j.events.length) got.push(`jour:${j.events.shift()}:-1`);
    const want = []; while (ei < run.events.length && run.events[ei].k === k) { const e = run.events[ei++]; want.push(`${e.src}:${e.type}:${e.sig}`); }
    if (want.join(' ') !== got.join(' ')) err = `step ${k} events ${want} vs ${got}`;
    if (si < run.samples.length && run.samples[si].k === k) {
      const s = run.samples[si++];
      const chk = { f: front, st: j.state, si: j.stopIndex, dw: j.dwellTimer, el: j.elapsed, mo: j.maxOverspeedKmh, sp: j.spadPenalties, h: journeyHint(j, train, r.journey), u: sg.up.map((x) => ASP2[x.aspect]).join(''), d: sg.down.map((x) => ASP2[x.aspect]).join(''), v: sg.version, ar: inc.acp ? inc.acp.resetLeft : 0, tm: inc.tsr ? inc.tsr.maxOverKmh : 0 };
      for (const key in chk) if (chk[key] !== s[key]) { err = `step ${k} ${key}: ${s[key]} vs ${chk[key]}`; break; }
    }
  }
  if (!err && !!j.result !== run.completed) err = 'completed';
  if (!err && j.result && j.result.score !== run.result.score) err = 'score';
  if (err) console.error(`replay FAIL ${run.name}: ${err}`);
  if (err) bad++;
}
  return bad;
}

const out = {
  _generated: 'web/scripts/golden/signalling-journey.mjs — do not edit by hand',
  routes,
  prng,
  signalLists,
  creates,
  nextCases,
  plans,
  boardCases,
  lateness,
  ratings,
  summaryCases,
  runs,
};
if (replayFromJson(JSON.parse(JSON.stringify(out)))) process.exit(1);
mkdirSync(outDir, { recursive: true });
const file = join(outDir, 'signalling-journey.json');
writeFileSync(file, JSON.stringify(out));
const kb = (JSON.stringify(out).length / 1024).toFixed(0);
console.log(`wrote ${file} (${kb} KB): ${routes.length} routes, ${creates.length} create cases, ${nextCases.length} next-signal cases, ${plans.length} incident plans, ${runs.length} runs`);
for (const r of runs) console.log(`  ${r.name}: ${r.steps} steps, ${r.samples.length} samples, ${r.events.length} events${r.completed ? `, score ${r.result.score}` : ''}`);
