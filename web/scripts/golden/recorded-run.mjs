#!/usr/bin/env node
// Recorded whole-run golden data for the mobile port: complete runs driven through the web
// game's simulation in EXACTLY the order of the game's frame loop (SimulationDriver.jsx),
// with the control timeline and the sampled state written out so the C# side can replay
// the same controls and compare. Spec: mobile/docs/RECORDED_RUN_SPEC.md.
//
// Usage: cd web && node scripts/golden/recorded-run.mjs
// Writes ../shared/golden-tests/recorded-runs.json and copies it to
// ../mobile/Assets/Tests/EditMode/TestData/recorded-runs.json.
//
// Only pure modules are imported (simulation/*, routes/*, config/gameConfig.js). The bits
// of the loop that live in SimulationDriver.jsx / gameStore.js (they import React/Three and
// cannot be loaded in Node) are re-implemented here line by line; each block cites its
// source lines ("SD" = src/game/SimulationDriver.jsx, "GS" = src/game/state/gameStore.js).
//
// One frame = one physics step (delta = FIXED_TIMESTEP), see the spec §2.
// Everything random is seeded: signalling seed and incidents seed per run (GS 556, 560);
// the weather-timeline seed (GS 579) is never used because the weather is fixed.

import { writeFileSync, mkdirSync, copyFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import * as AR from '../../src/game/routes/activeRoute.js';
import { FORMATION, COACH_TYPES, LOCOMOTIVES, consistFor, trainConfigFor, difficultyFor, locoLength, FIXED_TIMESTEP } from '../../src/game/config/gameConfig.js';
import { computeFormation } from '../../src/game/simulation/routeMath.js';
import { createTrainState, stepTrain, maxTractiveEffort, adhesionMu, applyEmergency, cycleDirection, speedLimitFor, estimateStoppingDistance } from '../../src/game/simulation/trainSimulation.js';
import { createJourney, updateJourney, JOURNEY_STATE, stopsOf } from '../../src/game/simulation/journeyManager.js';
import { createSignalling, updateSignalling, failSignal, nextSignal, nextStopSignalAfter } from '../../src/game/simulation/signalling.js';
import { createKavach, updateKavach } from '../../src/game/simulation/kavach.js';
import { createVcd, updateVcd } from '../../src/game/simulation/vcd.js';
import { planIncidents, updateIncidents, incidentInputs, incidentLimitAt, runSpeedLimits, startCautiousRun, summarizeIncidents } from '../../src/game/simulation/incidents.js';
import { createHornReader, updateHornReader, hasLongBlast } from '../../src/game/simulation/hornCodes.js';
import { createAiTrains, stepAiTrains, mainSpan } from '../../src/game/simulation/aiTraffic.js';
import { createRunStats, updateRunStats } from '../../src/game/simulation/runStats.js';
import { planReception, receptionOffset, receptionLimit, crossoverAvoid } from '../../src/game/simulation/reception.js';
import { boardingState } from '../../src/game/simulation/boarding.js';
import { rakeCount } from '../../src/game/config/gameConfig.js';
import { yardTrackSpans } from '../../src/game/routes/buildRoute.js';
import { DOWN_LINE_OFFSET } from '../../src/game/routes/stationLayouts.js';
import * as LAYOUT from '../../src/game/world/trackLayout.js';
import { viewHidden } from '../../src/game/simulation/weatherTimeline.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repo = join(__dirname, '..', '..', '..');
const DT = FIXED_TIMESTEP;
const SAMPLE_EVERY = 60; // physics steps = 1.0 s of game time
const HOLD_CHANCE = 0.35; // GS 556

// ============================================================ run setup (gameStore.js)

/** GS 53–60 formationFor */
function formationFor(consistId, locoId = 'wap7', settings = {}) {
  const c = { ...consistFor(consistId), count: rakeCount(consistId, settings) };
  const ct = COACH_TYPES[c.type] ?? COACH_TYPES.lhb;
  const f = computeFormation({ locomotive: { ...FORMATION.locomotive, length: locoLength(locoId) }, coach: ct, coachCount: c.count, couplingGap: ct.gap ?? FORMATION.couplingGap });
  if (c.brakeVan) f.totalLength += (ct.gap ?? FORMATION.couplingGap) + COACH_TYPES[c.brakeVan].length;
  return f;
}
/** GS 75–78 refreshJourneyCfg */
function journeyCfgFor(difficultyId) {
  const JOURNEY = AR.JOURNEY;
  const half = difficultyFor(difficultyId).stopZoneHalf;
  return half ? { ...JOURNEY, stopZoneHalfLength: half, stops: JOURNEY.stops.map((st) => ({ ...st, halfLength: half })) } : JOURNEY;
}
/** GS 81–85 kavachActive */
function kavachActive(settings) {
  if (settings.kavach === 'on') return true;
  if (settings.kavach === 'off') return false;
  return difficultyFor(settings.difficulty).kavach;
}
/** GS 91–95 lengthOfAiTrain */
function lengthOfAiTrain(def) {
  const ct = COACH_TYPES[def.type] || COACH_TYPES.lhb;
  const van = def.type === 'boxn' ? (ct.gap ?? 0.5) + COACH_TYPES.bvzi.length : 0;
  return locoLength(def.loco ?? 'wap7') + def.coaches * (ct.length + (ct.gap ?? 0.5)) + van;
}
/** GS 105–120 bankerFor + trainCfgWithBanker */
function bankerFor(cfg, consistId) {
  const b = AR.ROUTE.banker;
  if (!b) return null;
  const massT = cfg.loco.massT + consistFor(consistId).count * consistFor(consistId).massT; // (no recorded route has a banker)
  if (massT < (b.minTrainMassT ?? 0)) return null;
  const loco = { ...trainConfigFor('wap7'), ...(LOCOMOTIVES[b.loco]?.physics ?? {}) };
  return { ...b, massT: b.count * cfg.loco.massT, loco };
}
function trainCfgWithBanker(locoId, consistId) {
  const cfg = trainConfigFor(locoId, consistId);
  const b = bankerFor(cfg, consistId);
  return b ? { ...cfg, bankerMassT: b.massT } : cfg;
}

/**
 * A fresh run: gameStore.js module init + resetJourney() (GS 546–593) + setScreen('playing').
 * setup: { routeId, locomotive, coachLivery, difficulty, kavach, incidents, timeOfDay, weather,
 *          signalSeed, incidentSeed }
 */
function createGame(setup) {
  AR.setActiveRoute(setup.routeId);
  if (AR.routeId !== setup.routeId) throw new Error(`route ${setup.routeId} not found`);
  const settings = { ...setup };
  const G = { settings, screen: 'playing' };
  G.formation = formationFor(settings.coachLivery, settings.locomotive, settings); // GS 193 / 883
  G.journeyCfg = journeyCfgFor(settings.difficulty); // GS 191 / 890
  G.trainCfg = trainCfgWithBanker(settings.locomotive, settings.coachLivery); // GS 549
  G.banker = bankerFor(G.trainCfg, settings.coachLivery); // GS 550
  G.stats = createRunStats(); // GS 554
  G.signalling = createSignalling(AR.ROUTE, { seed: setup.signalSeed, holdChance: HOLD_CHANCE }); // GS 556 (seed fixed here)
  const consist = { ...consistFor(settings.coachLivery), count: rakeCount(settings.coachLivery, settings) };
  G.incidents = planIncidents(AR.ROUTE, {
    // GS 559–572 (seed fixed here)
    seed: setup.incidentSeed,
    mode: settings.incidents,
    passenger: !!consist.passenger,
    coachCount: consist.count,
    night: settings.timeOfDay === 'night',
    autoSignals: G.signalling.up.filter((x) => x.kind === 'auto'),
    blocked: (s) => !!AR.tunnelAt(s, 15) || !!AR.bridgeAt(s, 15),
    // siteOk (terrain, Three-free but world/) is only read in mode 'derailment', which is not recorded
  });
  if (G.incidents.failedSignal) failSignal(G.signalling, G.incidents.failedSignal.s, G.incidents.failedSignal.waitS); // GS 573
  G.runLimits = runSpeedLimits(AR.SPEED_LIMITS, G.incidents); // GS 574
  G.rich = !!setup.rich; // richWorldOn(): extra lines, their trains, loop reception (MT1–MT4)
  planPlayerReception(G);
  G.kavach = createKavach(); // GS 576
  G.vcd = createVcd(); // GS 577
  G.vcdAck = false; // GS 584
  G.train = createTrainState({
    // GS 122–130 newTrain
    // a long rake may not fit behind the usual start (GS newTrain)
    startDistance: Math.max(AR.JOURNEY.startDistance, G.formation.totalLength + 5),
    minDistance: G.formation.totalLength + 5,
    maxDistance: AR.JOURNEY.bufferStop,
    coachCount: consist.count,
    cfg: G.trainCfg,
  });
  G.journey = createJourney(); // GS 586
  G.aiTrains = createAiTrains(AR.AI_TRAINS, lengthOfAiTrain); // GS 97–99, 587
  G.extraAi = G.rich ? createAiTrains(AR.EXTRA_TRAFFIC ?? [], lengthOfAiTrain) : []; // GS initExtraAi
  G.input = { leverUp: false, leverDown: false, brakeApply: false, brakeRelease: false, horn: false, sand: false }; // GS 204
  // weather the physics sees (world/environment.js envState, blended inside a React
  // component): a recorded input here, see spec §6
  G.env = { rain: 0, fog: 0 };
  G.prev = { lever: 0 }; // SD 147 (module-level in the game; 0 on a fresh page load)
  G.r = { horn: createHornReader(), depart: null, playing: 0, whistled: false }; // SD 317–323 runFor
  G.step = 0; // physics steps done
  G.stepEvents = []; // events of the frame in progress
  return G;
}

/** GS planPlayerReception (Math.random → setup.receptionRand) */
function planPlayerReception(G) {
  G.reception = null;
  G.playerOffsetAt = () => 0;
  if (!G.rich) return;
  const stop = AR.JOURNEY.stops[AR.JOURNEY.stops.length - 1];
  const rearAt = (stop?.marker ?? 0) - G.formation.totalLength;
  const lineOf = (id) => LAYOUT.lines.find((l) => l.id === id);
  const rec = planReception({
    double: !!AR.ROUTE.double,
    stations: AR.STATIONS,
    destinationId: AR.JOURNEY.destinationId,
    yardSpans: yardTrackSpans(AR.ROUTE),
    avoid: crossoverAvoid(AR.ROUTE),
    parkedLines: new Set((AR.ROUTE.parkedTrains ?? []).map((p) => p.line)),
    rand: () => G.settings.receptionRand,
    fits: (y) => {
      const l = lineOf(`${y.station.id}-${y.track.id}`);
      return !!l && rearAt > y.fanStart && Math.abs(l.offsetAt(rearAt) - DOWN_LINE_OFFSET) >= 4.5;
    },
  });
  if (!rec) return;
  const at = receptionOffset(rec, DOWN_LINE_OFFSET, lineOf(rec.lineId).offsetAt);
  G.playerOffsetAt = (s) => (s >= rec.xFrom ? at(s) : 0); // trackLayout playerOffsetAt
  G.runLimits = [...G.runLimits, receptionLimit(rec)];
  G.reception = rec;
}
/** SD platformsOf */
function platformsOf(G, stationId) {
  const list = AR.STATIONS.find((st) => st.id === stationId)?.layout?.platforms ?? null;
  const rec = G.reception;
  if (!list || rec?.stationId !== stationId) return list;
  return list.map((p) => ({ ...p, lat: (p.lat ?? []).map((e) => e - rec.lat).sort((a, b) => Math.abs(a) - Math.abs(b)) }));
}
/** GS 300–303 currentSpeedLimit */
function currentSpeedLimit(G, train = G.train) {
  const route = speedLimitFor(G.runLimits ?? AR.SPEED_LIMITS, train.routeDistance - G.formation.totalLength, train.routeDistance);
  return Math.min(route, incidentLimitAt(G.incidents, train.routeDistance), G.trainCfg?.locoMaxKmh ?? Infinity);
}
/** GS 862–868 emergencyBrake (toast/audio dropped) */
function emergencyBrake(G) {
  if (!G.train.emergency) {
    applyEmergency(G.train);
    return true;
  }
  return false;
}
/** GS 697–719 failJourney, then GS 631–641 completeJourney */
function failJourney(G, reason) {
  const j = G.journey;
  if (j.state === JOURNEY_STATE.COMPLETED) return;
  j.state = JOURNEY_STATE.COMPLETED;
  j.result = {
    failed: true,
    reason,
    elapsed: j.elapsed,
    maxSpeedKmh: G.train.maxSpeedReachedMps * 3.6,
    stopOffset: 0,
    stopRating: '—',
    overspeedSeconds: j.overspeedSeconds,
    maxOverspeedKmh: j.maxOverspeedKmh,
    emergencyUsed: j.emergencyUsed,
    stops: j.stopResults.map((r) => ({ ...r })),
    missedStops: j.stopResults.filter((r) => r.missed).length,
    earlyDepartures: j.earlyDepartures,
    scheduled: null,
    lateSeconds: 0,
    score: 0,
  };
  completeJourney(G);
}
function completeJourney(G) {
  const result = G.journey.result;
  if (result) result.incidents = summarizeIncidents(G.incidents); // GS 635
  G.screen = 'completed'; // GS 640 (records, bests, trips: not simulation state)
}

// ============================================================ the frame loop (SimulationDriver.jsx)

const ev = (G, kind, name = '', signalId = -1, value = 0) => G.stepEvents.push({ step: G.step, kind, name, signalId, value });

/** SD 148–240 protection(): Kavach, VCD, adhesion → extra inputs for stepTrain. */
function protection(G, train, dt) {
  const diff = difficultyFor(G.settings.difficulty);
  const out = { curveRadius: Infinity, grade: 0, bankerTE_kN: 0, mu: undefined, extraBrake: undefined, cutTraction: undefined, throttleOff: undefined, ventBp: undefined }; // SD 130 STEP_ENV, reset SD 151–154
  // SD 156
  out.mu = diff.adhesion ? adhesionMu({ rain: G.env.rain ?? 0, fog: G.settings.weather === 'fog' ? 1 : (G.env.fog ?? 0), sanding: G.input.sand }) : undefined;

  const k = G.kavach;
  if (kavachActive(G.settings)) {
    // SD 160–207
    const front = train.routeDistance;
    const limitsAhead = [];
    for (const l of G.runLimits ?? AR.SPEED_LIMITS) {
      if (l.from > front && l.from - front < 2000) limitsAhead.push({ distance: l.from - front, kmh: l.kmh, label: l.reason });
    }
    const redAhead = { distance: AR.JOURNEY.bufferStop - front, name: 'Buffer stop' };
    let passedRedBy = 0;
    for (const sig of G.signalling?.up ?? []) {
      if (sig.spad) passedRedBy = Math.max(passedRedBy, front - sig.s);
      if (sig.s > front && sig.aspect === 'red' && !sig.authorised && sig.s - front < redAhead.distance) {
        redAhead.distance = sig.s - front;
        redAhead.name = sig.name;
        break;
      }
    }
    const before = k.state;
    const e = updateKavach(k, { speedMps: train.speedMps, front, lineLimitKmh: currentSpeedLimit(G, train), limitsAhead, redAhead, passedRedBy });
    if (e === 'intervene') G.stats.kavachInterventions++; // SD 192
    if (e) ev(G, 'kavach', e, -1, k.permittedKmh);
    if (k.state !== before) ev(G, 'kavachState', k.state, -1, k.permittedKmh); // recorder only: every state change
    if (k.emergency && !train.emergency) {
      applyEmergency(train); // SD 202
      ev(G, 'emergency', 'kavach');
    }
    if (k.brakeDemand > 0) {
      out.extraBrake = k.brakeDemand;
      out.cutTraction = true;
    }
    if (k.throttleOff) out.throttleOff = true;
  } else if (k.state !== 'normal') {
    // SD 208–212
    k.state = 'normal';
    k.brakeDemand = 0;
    k.throttleOff = false;
  }

  if (diff.vcd) {
    // SD 216–231
    const leverMoved = Math.abs(train.lever - G.prev.lever) > 0.03;
    if (leverMoved) G.prev.lever = train.lever;
    const ack = G.vcdAck || leverMoved || G.input.sand;
    G.vcdAck = false;
    const e = updateVcd(G.vcd, { speedKmh: train.speedMps * 3.6, ack, leverZero: Math.abs(train.lever) < 0.02, dt });
    if (e === 'penalty') {
      applyEmergency(train);
      G.stats.vcdPenalties++;
    }
    if (e) ev(G, 'vcd', e);
    if (G.vcd.phase === 'penalty') out.cutTraction = true;
  } else {
    // SD 232–236
    G.vcdAck = false;
    G.prev.lever = train.lever;
  }
  if (incidentInputs(G.incidents).ventBp) out.ventBp = true; // SD 238
  return out;
}

/** SD 251–254 viewObscured */
const viewObscured = (G) => G.settings.weather === 'fog' || viewHidden({ fog: G.env.fog ?? 0, rain: G.env.rain ?? 0 });

/** SD 285–308 handleSignalEvent (toasts/audio dropped) */
function handleSignalEvent(G, e) {
  if (e.type === 'spad') {
    G.stats.spads++;
    if (!G.train.emergency && emergencyBrake(G)) ev(G, 'emergency', 'spad');
    const mode = difficultyFor(G.settings.difficulty).spad;
    ev(G, 'spad', e.signal.name, e.signal.id);
    if (mode === 'end') {
      failJourney(G, `Signal passed at danger: ${e.signal.name}`);
      ev(G, 'failed', `Signal passed at danger: ${e.signal.name}`, e.signal.id);
      return;
    }
    if (mode === 'penalty') G.journey.spadPenalties++;
  } else if (e.type === 'authorised') {
    ev(G, 'authorised', e.signal.name, e.signal.id);
  } else if (e.type === 'passedAuthorised') {
    const next = nextStopSignalAfter(G.signalling, e.signal.s);
    const r = startCautiousRun(G.incidents, { signalS: e.signal.s, nextStopSignalS: next?.s, obscured: viewObscured(G) });
    ev(G, 'passedAuthorised', e.signal.name, e.signal.id, r.kmh);
  } else if (e.type === 'cleared') {
    ev(G, 'cleared', e.signal.name, e.signal.id); // (the game only toasts it within 1500 m)
  } else if (e.type === 'passed') {
    ev(G, 'passed', e.signal.name, e.signal.id);
  }
}

/** One physics step: SD 399–456, the callback given to stepper.advance. */
function physicsStep(G, dt) {
  const train = G.train;
  const route = AR.route;
  const r = G.r;
  G.step++;
  const speedBefore = train.speedMps;
  const kCurv = Math.abs(route.curvatureAt(train.routeDistance - 100)); // SD 401
  const len = G.formation.totalLength;
  const grade = (route.heightAt(train.routeDistance) - route.heightAt(train.routeDistance - len)) / len; // SD 404
  const b = G.banker;
  const bankerTE = b && train.routeDistance > b.from && train.routeDistance < b.to ? b.count * maxTractiveEffort(train.speedMps, b.loco) : 0; // SD 406
  const env = protection(G, train, dt); // SD 407
  env.curveRadius = kCurv > 0 ? 1 / kCurv : Infinity;
  env.grade = grade;
  env.bankerTE_kN = bankerTE;
  G.lastEnv = env;
  G.lastCurvature = kCurv;
  stepTrain(train, G.input, dt, G.trainCfg, env); // SD 411
  updateJourney(G.journey, train, dt, G.journeyCfg, currentSpeedLimit(G, train)); // SD 412
  G.boarding = boardingState(G.journey, G.journeyCfg, (id) => platformsOf(G, id)); // SD (L4)
  updateRunStats(G.stats, train, dt); // SD 413
  const hornCode = updateHornReader(r.horn, G.input.horn, dt); // SD 415
  if (hornCode) ev(G, 'hornCode', hornCode);
  const fs = G.incidents?.failedSignal;
  const waitingAtFailed = !!fs && !fs.passed && fs.s - train.routeDistance > 0 && fs.s - train.routeDistance < 450 && train.speedMps < 0.5; // SD 417
  for (const e of updateIncidents(G.incidents, { front: train.routeDistance, rear: train.routeDistance - G.formation.totalLength, speed: train.speedMps, dt, hornCode, waitingAtFailed })) ev(G, 'incident', e.type); // SD 418
  if (r.depart) {
    // SD 420–426
    if (hornCode && hasLongBlast(hornCode)) {
      G.stats.guardAcks++;
      r.depart = null;
      ev(G, 'guardAck', hornCode);
    } else if (G.journey.elapsed - r.depart.at > 30 && train.routeDistance - r.depart.s > 300) r.depart = null;
  }
  if (G.signalling) {
    // SD 427–449
    const j = G.journey;
    const aiSpans = [];
    for (const ai of G.aiTrains ?? []) {
      if (ai.state === 'waiting') continue;
      aiSpans.push([ai.front, ai.front + ai.length]);
    }
    // SD MT3/MT4: the parts of extra-line trains still on a main line; an opposing train over the crossover
    const aheadSpans = [];
    const rec = G.reception;
    if (rec && aiSpans.some(([lo, hi]) => hi > rec.xFrom - 60 && lo < rec.xTo + 300)) aheadSpans.push([rec.xFrom, rec.xTo]);
    for (const ai of G.extraAi) {
      const line = AR.ROUTE.extraLines?.[ai.line];
      const span = line && mainSpan(ai, line, [0, 0]);
      if (span) (ai.dir === 1 ? aheadSpans : aiSpans).push(span);
    }
    const sc = { front: train.routeDistance, speed: train.speedMps, dt, stopIndex: j.stopIndex, rightAway: j.rightAway, dwellDone: j.state === JOURNEY_STATE.DWELL && j.dwellTimer < 4, aiSpans, aheadSpans };
    const evs = updateSignalling(G.signalling, sc);
    for (const e of evs) handleSignalEvent(G, e);
  }
  if (G.aiTrains) stepAiTrains(G.aiTrains, dt, G.journey.elapsed, { limits: AR.SPEED_LIMITS, playerFront: train.routeDistance }); // SD 450–454
  if (G.extraAi.length) stepAiTrains(G.extraAi, dt, G.journey.elapsed, { limits: AR.SPEED_LIMITS, playerFront: train.routeDistance }); // SD (MT2)
  if (train.hitBufferStop && speedBefore > 0.5) ev(G, 'bufferStop'); // SD 455
}

/** The rest of the frame that touches simulation state: SD 460–475, 491, 522–531. */
function afterSteps(G, delta) {
  const train = G.train;
  const r = G.r;
  const events = G.journey.events;
  while (events.length) {
    const e = events.shift();
    const stops = stopsOf(AR.JOURNEY);
    const i = G.journey.stopIndex;
    const st = e === 'arrived' ? stops[i] : stops[Math.max(0, i - 1)];
    if (e === 'rightAway') {
      r.depart = { at: G.journey.elapsed, s: train.routeDistance };
      G.stats.guardSignals++;
    }
    ev(G, 'journey', e, -1, 0);
    G.stepEvents[G.stepEvents.length - 1].station = st?.stationId ?? '';
  }
  if (G.journey.state === JOURNEY_STATE.COMPLETED && G.screen === 'playing') {
    completeJourney(G); // SD 491
    ev(G, 'completed', G.journey.result?.stopRating ?? '', -1, G.journey.result?.score ?? 0);
  }
  if (G.screen === 'playing') {
    // SD 522–531: the guard's first right-away shortly after the start
    r.playing += delta;
    if (!r.whistled && r.playing > 2.5) {
      r.whistled = true;
      r.depart = { at: G.journey.elapsed, s: train.routeDistance };
      G.stats.guardSignals++;
      ev(G, 'guardWhistle', 'start');
    }
  }
}

// ============================================================ recorder

const p7 = (x) => (Number.isFinite(x) ? Number(x.toPrecision(7)) : -1); // 7 significant digits; ±Infinity → -1
const b01 = (x) => (x ? 1 : 0);
const AI_STATE = { waiting: 0, running: 1, arrived: 2, gone: 3 };

const SAMPLE_COLUMNS = [
  'step', 't', 'front', 'speedMps', 'lever', 'brakeHandle', 'bp', 'bc', 'brakeSignal', 'teActual', 'direction', 'emergency', 'tractionCut', 'slipping',
  'grade', 'curvature', 'mu', 'limitKmh',
  'kavachState', 'kavachPermittedKmh', 'kavachBrakeDemand', 'kavachThrottleOff', 'kavachTargetKind', 'kavachTargetDistance', 'kavachInterventionsK',
  'vcdPhase', 'vcdTimer', 'vcdWarnT', 'vcdPenaltyT',
  'journeyState', 'stopIndex', 'dwellTimer', 'stopTimer', 'elapsed', 'overspeedSeconds', 'maxOverspeedKmh', 'emergencyUsed', 'earlyDepartures', 'spadPenalties', 'rightAwayCount',
  'nextSignalId', 'nextSignalAspect', 'nextSignalDistance', 'signalsPassed',
  'acpPhase', 'acpResetLeft', 'restrictionKmh', 'tsrMaxOverKmh',
  'energyKWh', 'regenKWh', 'distanceM', 'peakAccel', 'peakDecel', 'peakJerk', 'spads', 'emergencies', 'vcdPenalties', 'kavachInterventions', 'slipSeconds', 'guardSignals', 'guardAcks',
];

function sampleRow(G) {
  const t = G.train;
  const k = G.kavach;
  const v = G.vcd;
  const j = G.journey;
  const st = G.stats;
  const ns = nextSignal(G.signalling, t.routeDistance);
  const inc = G.incidents;
  return {
    step: G.step,
    t: p7(G.step * DT),
    front: p7(t.routeDistance),
    speedMps: p7(t.speedMps),
    lever: p7(t.lever),
    brakeHandle: p7(t.brakeHandle),
    bp: p7(t.bp),
    bc: p7(t.bc),
    brakeSignal: p7(t.brakeSignal),
    teActual: p7(t.teActual),
    direction: t.direction,
    emergency: b01(t.emergency),
    tractionCut: b01(t.tractionCut),
    slipping: b01(t.slipping),
    grade: p7(G.lastEnv?.grade ?? 0),
    curvature: p7(G.lastCurvature ?? 0),
    mu: G.lastEnv?.mu === undefined ? -1 : p7(G.lastEnv.mu),
    limitKmh: p7(currentSpeedLimit(G, t)),
    kavachState: k.state,
    kavachPermittedKmh: p7(k.permittedKmh),
    kavachBrakeDemand: p7(k.brakeDemand),
    kavachThrottleOff: b01(k.throttleOff),
    kavachTargetKind: k.target?.label ?? '',
    kavachTargetDistance: k.target ? p7(k.target.distance) : -1,
    kavachInterventionsK: k.interventions,
    vcdPhase: v.phase,
    vcdTimer: p7(v.timer),
    vcdWarnT: p7(v.warnT),
    vcdPenaltyT: p7(v.penaltyT),
    journeyState: j.state,
    stopIndex: j.stopIndex,
    dwellTimer: p7(j.dwellTimer),
    stopTimer: p7(j.stopTimer),
    elapsed: p7(j.elapsed),
    overspeedSeconds: p7(j.overspeedSeconds),
    maxOverspeedKmh: p7(j.maxOverspeedKmh),
    emergencyUsed: b01(j.emergencyUsed),
    earlyDepartures: j.earlyDepartures,
    spadPenalties: j.spadPenalties,
    rightAwayCount: j.rightAway.length,
    nextSignalId: ns ? ns.id : -1,
    nextSignalAspect: ns ? ns.aspect : '',
    nextSignalDistance: ns ? p7(ns.distance) : -1,
    signalsPassed: G.signalling.passed,
    acpPhase: inc.acp?.phase ?? '',
    acpResetLeft: inc.acp ? p7(inc.acp.resetLeft) : -1,
    restrictionKmh: inc.restriction ? inc.restriction.kmh : -1,
    tsrMaxOverKmh: inc.tsr ? p7(inc.tsr.maxOverKmh) : -1,
    energyKWh: p7(st.energyKWh),
    regenKWh: p7(st.regenKWh),
    distanceM: p7(st.distanceM),
    peakAccel: p7(st.peakAccel),
    peakDecel: p7(st.peakDecel),
    peakJerk: p7(st.peakJerk),
    spads: st.spads,
    emergencies: st.emergencies,
    vcdPenalties: st.vcdPenalties,
    kavachInterventions: st.kavachInterventions,
    slipSeconds: p7(st.slipSeconds),
    guardSignals: st.guardSignals,
    guardAcks: st.guardAcks,
  };
}

const CONTROL_COLUMNS = ['step', 'leverUp', 'leverDown', 'brakeApply', 'brakeRelease', 'horn', 'sand', 'ack', 'emergency', 'reverser', 'rain', 'fog'];

/**
 * Run one recorded run.
 * driver(G, lastEvents) → { leverUp, leverDown, brakeApply, brakeRelease, horn, sand (held, bool),
 *                           ack, emergency, reverser (one-shot, bool), rain, fog (0…1) }
 * It is called BEFORE each physics step with the state after the previous one, exactly where
 * the browser delivers key events (between frames). What it returns is recorded; the C# side
 * replays the recording, never the driver.
 */
function record(def) {
  const G = createGame(def.setup);
  G.env.rain = def.rain ?? 0;
  G.env.fog = def.fog ?? 0;
  const driver = def.driver(G);
  const samples = Object.fromEntries(SAMPLE_COLUMNS.map((c) => [c, []]));
  const ai = G.aiTrains.map((a) => ({ id: a.id, length: p7(a.length), departAt: a.departAt, startFront: a.startFront, stopFront: a.stopFront, maxKmh: a.maxKmh, front: [], speed: [], state: [], dwellLeft: [], haltIndex: [] }));
  const aiRow = (a) => ({ id: a.id, length: p7(a.length), departAt: a.departAt, startFront: a.startFront, stopFront: a.stopFront, maxKmh: a.maxKmh, front: [], speed: [], state: [], dwellLeft: [], haltIndex: [] });
  const multi = { extraAi: G.extraAi.map(aiRow), playerOffset: [], boardPhase: [], boardSide: [], doors: [], alightFrac: [], boardFrac: [], openT: [] };
  const controls = Object.fromEntries(CONTROL_COLUMNS.map((c) => [c, []]));
  const events = [];
  const aspectChanges = [];
  const allSignals = [...G.signalling.up, ...G.signalling.down];
  const lastAspect = new Map(allSignals.map((s) => [s.id, s.aspect]));
  const pushSample = () => {
    const row = sampleRow(G);
    for (const c of SAMPLE_COLUMNS) samples[c].push(row[c]);
    G.aiTrains.forEach((a, i) => {
      ai[i].front.push(p7(a.front));
      ai[i].speed.push(p7(a.speed));
      ai[i].state.push(AI_STATE[a.state]);
      ai[i].dwellLeft.push(p7(a.dwellLeft));
      ai[i].haltIndex.push(a.haltIndex);
    });
    G.extraAi.forEach((a, i) => {
      const x = multi.extraAi[i];
      x.front.push(p7(a.front));
      x.speed.push(p7(a.speed));
      x.state.push(AI_STATE[a.state]);
      x.dwellLeft.push(p7(a.dwellLeft));
      x.haltIndex.push(a.haltIndex);
    });
    const bd = G.boarding;
    multi.playerOffset.push(p7(G.playerOffsetAt(G.train.routeDistance)));
    multi.boardPhase.push(bd?.phase ?? 'none');
    multi.boardSide.push(bd?.side ?? 0);
    multi.doors.push(bd?.doors ?? 0);
    multi.alightFrac.push(p7(bd?.alightFrac ?? 0));
    multi.boardFrac.push(p7(bd?.boardFrac ?? 0));
    multi.openT.push(p7(bd?.openT ?? 0));
  };

  // what the port must reproduce from the seeds, before the first step
  const initial = {
    formationLength: p7(G.formation.totalLength),
    trainStaticT: p7(G.train.mass.staticT),
    trainEffectiveT: p7(G.train.mass.effectiveT),
    startDistance: p7(G.train.routeDistance),
    minDistance: p7(G.train.minDistance),
    maxDistance: p7(G.train.maxDistance),
    stopZoneHalf: G.journeyCfg.stops[0].halfLength,
    kavachActive: kavachActive(G.settings),
    vcdActive: !!difficultyFor(G.settings.difficulty).vcd,
    adhesionActive: !!difficultyFor(G.settings.difficulty).adhesion,
    spadMode: difficultyFor(G.settings.difficulty).spad,
    fourAspect: !!G.signalling.fourAspect,
    signals: allSignals.map((s) => ({ id: s.id, s: p7(s.s), rev: s.rev, kind: s.kind, name: s.name, stationId: s.stationId ?? '', stopIdx: s.stopIdx, final: !!s.final, held: s.held, holdWait: p7(s.holdWait), failed: s.failed, failWait: p7(s.failWait) })),
    runLimits: G.runLimits.map((l) => ({ from: p7(l.from), to: p7(l.to), kmh: l.kmh, reason: l.reason ?? '' })),
    hasTsr: !!G.incidents.tsr,
    tsrFrom: G.incidents.tsr?.from ?? -1,
    tsrTo: G.incidents.tsr?.to ?? -1,
    tsrKmh: G.incidents.tsr?.kmh ?? -1,
    hasFailedSignal: !!G.incidents.failedSignal,
    failedSignalS: G.incidents.failedSignal ? p7(G.incidents.failedSignal.s) : -1,
    failedSignalWaitS: G.incidents.failedSignal?.waitS ?? -1,
    hasAcp: !!G.incidents.acp,
    acpS: G.incidents.acp?.s ?? -1,
    acpCoach: G.incidents.acp?.coach ?? -1,
    boards: G.incidents.boards.map((b) => ({ s: p7(b.s), kind: b.kind, label: b.label })),
  };

  pushSample(); // step 0: the state resetJourney leaves
  let held = null;
  const maxSteps = Math.round((def.maxSeconds ?? 3600) / DT);
  let lastEvents = [];
  while (G.screen === 'playing' && G.step < maxSteps) {
    // ---- between frames: key events (useKeyboardControls.js) --------------------
    const c = driver(G, lastEvents);
    const row = {
      step: G.step + 1, // takes effect for physics step number step (1-based)
      leverUp: b01(c.leverUp),
      leverDown: b01(c.leverDown),
      brakeApply: b01(c.brakeApply),
      brakeRelease: b01(c.brakeRelease),
      horn: b01(c.horn),
      sand: b01(c.sand),
      ack: b01(c.ack),
      emergency: b01(c.emergency),
      reverser: b01(c.reverser),
      rain: p7(c.rain ?? G.env.rain),
      fog: p7(c.fog ?? G.env.fog),
    };
    const heldKey = `${row.leverUp}${row.leverDown}${row.brakeApply}${row.brakeRelease}${row.horn}${row.sand}|${row.rain}|${row.fog}`;
    if (heldKey !== held || row.ack || row.emergency || row.reverser) {
      for (const col of CONTROL_COLUMNS) controls[col].push(row[col]);
      held = heldKey;
    }
    G.stepEvents = [];
    // held keys → game.input (useKeyboardControls HELD_KEYS)
    G.input.leverUp = !!row.leverUp;
    G.input.leverDown = !!row.leverDown;
    G.input.brakeApply = !!row.brakeApply;
    G.input.brakeRelease = !!row.brakeRelease;
    G.input.horn = !!row.horn;
    G.input.sand = !!row.sand;
    G.env.rain = row.rain;
    G.env.fog = row.fog;
    // press keys → store actions (PRESS_KEYS): V, E, F in that order
    if (row.ack) G.vcdAck = true; // GS 845–848 acknowledgeVcd
    if (row.emergency && emergencyBrake(G)) G.stepEvents.push({ step: G.step + 1, kind: 'emergency', name: 'driver', signalId: -1, value: 0 }); // GS 862
    if (row.reverser) {
      const res = cycleDirection(G.train, G.trainCfg); // GS 870–874
      G.stepEvents.push({ step: G.step + 1, kind: 'reverser', name: res.ok ? 'ok' : 'refused', signalId: -1, value: G.train.direction });
    }
    // ---- the frame: one fixed step, then the per-frame part ------------------------
    physicsStep(G, DT);
    afterSteps(G, DT);
    // ---- record ---------------------------------------------------------------------
    for (const s of allSignals) {
      if (lastAspect.get(s.id) !== s.aspect) {
        aspectChanges.push({ step: G.step, id: s.id, aspect: s.aspect });
        lastAspect.set(s.id, s.aspect);
      }
    }
    for (const e of G.stepEvents) events.push({ step: e.step, t: p7(e.step * DT), kind: e.kind, name: e.name ?? '', signalId: e.signalId ?? -1, value: p7(e.value ?? 0), station: e.station ?? '' });
    if (G.step % SAMPLE_EVERY === 0 || G.stepEvents.length || G.screen !== 'playing') pushSample();
    lastEvents = G.stepEvents;
  }

  const j = G.journey;
  const res = j.result;
  const result = {
    ended: G.screen === 'completed' ? (res?.failed ? 'failed' : 'completed') : 'timeLimit',
    steps: G.step,
    seconds: p7(G.step * DT),
    finalFront: p7(G.train.routeDistance),
    distanceTravelled: p7(G.train.distanceTravelled),
    maxSpeedKmh: p7(G.train.maxSpeedReachedMps * 3.6),
    hasResult: !!res,
    failed: !!res?.failed,
    reason: res?.reason ?? '',
    elapsed: p7(res?.elapsed ?? j.elapsed),
    stopOffset: p7(res?.stopOffset ?? 0),
    stopRating: res?.stopRating ?? '',
    overspeedSeconds: p7(res?.overspeedSeconds ?? j.overspeedSeconds),
    maxOverspeedKmh: p7(res?.maxOverspeedKmh ?? j.maxOverspeedKmh),
    emergencyUsed: !!(res?.emergencyUsed ?? j.emergencyUsed),
    missedStops: res?.missedStops ?? j.stopResults.filter((r) => r.missed).length,
    earlyDepartures: res?.earlyDepartures ?? j.earlyDepartures,
    spads: res?.spads ?? j.spadPenalties,
    lateSeconds: p7(res?.lateSeconds ?? 0),
    score: res?.score ?? -1,
    stops: (res?.stops ?? j.stopResults).map((r) => ({ stationId: r.stationId, name: r.name, missed: !!r.missed, offset: p7(r.offset ?? 0), rating: r.rating ?? '', arrivedAt: p7(r.arrivedAt ?? 0), scheduled: r.scheduled ?? 0, late: p7(r.late ?? 0) })),
    incidents: (res?.incidents ?? summarizeIncidents(G.incidents)).map((x) => ({ kind: x.kind, title: x.title, ok: !!x.ok, note: x.note })),
    hornLastCode: G.r.horn.lastCode ?? '',
  };
  return {
    id: def.id,
    description: def.description,
    setup: { ...def.setup, holdChance: HOLD_CHANCE, rain: def.rain ?? 0, fog: def.fog ?? 0, dt: DT, sampleEverySteps: SAMPLE_EVERY },
    initial,
    controls,
    samples,
    ai,
    multi,
    reception: { on: !!G.reception, ...(G.reception ? { ...G.reception, platform: G.reception.platform ?? '' } : {}) },
    aspectChanges,
    events,
    result,
  };
}

// ============================================================ the drivers (they only decide; the recording is the data)

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Horn presses as a queue of [seconds on, seconds off] (in steps). */
function hornPlayer() {
  const q = [];
  let left = 0;
  let on = false;
  return {
    busy: () => q.length > 0 || left > 0,
    play(pattern) {
      for (const [a, b] of pattern) q.push([Math.round(a / DT), true], [Math.round(b / DT), false]);
    },
    next() {
      while (left <= 0 && q.length) [left, on] = q.shift();
      if (left <= 0) return false;
      left--;
      return on;
    },
  };
}
const LONG = [[1.2, 0.2]]; // '--'
const LONGER = [[3.0, 0.2]]; // '-----'
const ACP_CODE = [[0.3, 0.4], [0.3, 0.4], [1.2, 0.2]]; // 'o o --'

/**
 * A simple rule-following driver: keeps under the limit, brakes to a curve for lower limits,
 * booked stops and signals at danger, waits for the right-away, whistles the codes.
 * opts: { margin (km/h under the limit), aPlan (m/s² planning deceleration), ackEvery (s; 0 = never),
 *         sandOnSlip (bool), rainUntil (s; rain value `rain` until then, 0 after) }
 */
function ruleDriver(opts = {}) {
  const { margin = 4, aPlan = 0.25, ackEvery = 0, sandOnSlip = false, rainUntil = 0, rain = 0 } = opts;
  return (G) => {
    const horn = hornPlayer();
    let finalBrake = false;
    let sandLeft = 0;
    let lastAckStep = 0;
    let leverGoal = 0;
    let brakeGoal = 1;
    return (_G, lastEvents) => {
      const t = G.train;
      const j = G.journey;
      const cfg = G.trainCfg;
      const v = t.speedMps;
      const front = t.routeDistance;
      const time = G.step * DT;
      // --- react to what just happened --------------------------------------------
      for (const e of lastEvents) {
        if (e.kind === 'guardWhistle' || (e.kind === 'journey' && e.name === 'rightAway')) horn.play(LONG);
        if (e.kind === 'incident' && e.name === 'acpPulled') horn.play(ACP_CODE);
        if (e.kind === 'authorised') horn.play(LONGER);
      }
      // --- how fast may we go here, and for what lies ahead -------------------------
      const limitNow = currentSpeedLimit(G, t);
      let vT = (limitNow - margin) / 3.6;
      for (const l of G.runLimits) {
        if (l.from > front && l.kmh < limitNow) {
          const vl = (l.kmh - margin) / 3.6;
          const d = Math.max(0, l.from - front - 40 - v * 4);
          vT = Math.min(vT, Math.sqrt(vl * vl + 2 * aPlan * d));
        }
      }
      // --- where must we stop -------------------------------------------------------
      const stop = stopsOf(G.journeyCfg)[j.stopIndex];
      let stopD = stop.marker - front;
      let atStation = true;
      if (stopD < -(stop.halfLength ?? 30)) stopD = Infinity; // ran past it: nothing to aim at
      let authorisedAhead = false;
      for (const sig of G.signalling.up) {
        if (sig.s <= front) continue;
        if (sig.aspect === 'red') {
          if (sig.authorised) {
            if (sig.s - front < 200) authorisedAhead = true; // GR 9.02: pass at great caution
          } else if (sig.s - 30 - front < stopD) {
            stopD = sig.s - 30 - front;
            atStation = false;
          }
        }
        break; // only the next signal ahead is acted on
      }
      const acp = G.incidents.acp?.phase;
      const acpActive = acp === 'venting' || acp === 'resetting';
      const waitingForCode = authorisedAhead && !G.incidents.failedSignal?.codeSounded; // whistle '-----' first
      if (authorisedAhead) vT = Math.min(vT, 11 / 3.6);
      const holding = j.state === JOURNEY_STATE.STOPPED || j.state === JOURNEY_STATE.DWELL || acpActive || waitingForCode;

      if (v < 0.05) finalBrake = false;
      if (!holding && stopD < 120 && v > 0.05 && estimateStoppingDistance(t, cfg) >= stopD - (atStation ? 1 : 0)) finalBrake = true;
      if (Number.isFinite(stopD)) {
        const creep = stopD > 4 ? 2 : 0;
        vT = Math.min(vT, Math.max(creep, Math.sqrt(2 * aPlan * Math.max(0, stopD - 25 - v * 3))));
      }

      // --- lever and brake goals ------------------------------------------------------
      if (holding || finalBrake || (stopD <= 4 && v < 0.05)) {
        leverGoal = 0;
        brakeGoal = 1;
      } else {
        const err = vT - v;
        const need = (t.forces.resistance - t.forces.gradient) / Math.max(1, maxTractiveEffort(v, cfg)); // lever that just holds the speed
        let lev;
        let brk = 0;
        if (err >= 0) lev = clamp(need + err / 3, 0, 1);
        else {
          lev = clamp(need + err / 1.2, -1, 1);
          if (err < -1.2) brk = clamp(0.2 + (-err - 1.2) / 3, 0, 1);
        }
        if (t.brakeHandle > 0.05 && lev > 0) lev = brk > 0 ? 0 : lev; // no power against the brake
        // move the goals in steps, so the keys are held and released like a person would
        if (Math.abs(lev - leverGoal) > 0.08 || (lev === 0) !== (leverGoal === 0) || Math.abs(lev) === 1) leverGoal = Math.round(lev * 20) / 20;
        if (Math.abs(brk - brakeGoal) > 0.12 || (brk === 0) !== (brakeGoal === 0)) brakeGoal = Math.round(brk * 10) / 10;
      }
      const c = { leverUp: false, leverDown: false, brakeApply: false, brakeRelease: false, horn: false, sand: false, ack: false, emergency: false, reverser: false };
      if (t.lever < leverGoal - 0.02) c.leverUp = true;
      else if (t.lever > leverGoal + 0.02) c.leverDown = true;
      if (t.brakeHandle < brakeGoal - 0.02) c.brakeApply = true;
      else if (t.brakeHandle > brakeGoal + 0.02 || (brakeGoal === 0 && t.brakeHandle > 0)) c.brakeRelease = true;
      // --- the rest of the desk ---------------------------------------------------------
      c.horn = horn.next();
      if (sandOnSlip) {
        if (t.slipping) sandLeft = Math.round(4 / DT);
        if (sandLeft > 0) {
          sandLeft--;
          c.sand = true;
        }
      }
      if (ackEvery && (G.step - lastAckStep) * DT >= ackEvery) {
        c.ack = true;
        lastAckStep = G.step;
      }
      c.rain = time < rainUntil ? rain : 0;
      return c;
    };
  };
}

/**
 * Run 3: a careless driver, scripted in phases (the phases read the state only to know when
 * to move on; what is recorded is the key timeline).
 *   A  release the A9, then hold the lever up through the 30 km/h yard → Kavach warns and brakes
 *   B  set a steady lever and touch nothing for > 68 s → VCD warning, then the penalty brake
 *   C  wait out the 160 s, acknowledge, release the brake
 *   D  hold the lever up towards the Faridabad starter at danger, never braking → Kavach brakes
 *      for the end of authority; keeps powering afterwards
 */
function carelessDriver() {
  return (G) => {
    let phase = 'A';
    let lastAckStep = 0;
    return () => {
      const t = G.train;
      const c = { leverUp: false, leverDown: false, brakeApply: false, brakeRelease: false, horn: false, sand: false, ack: false, emergency: false, reverser: false };
      const go = (p) => {
        phase = p;
      };
      const ackNow = (every) => {
        if ((G.step - lastAckStep) * DT >= every) {
          c.ack = true;
          lastAckStep = G.step;
        }
      };
      if (phase === 'A') {
        if (t.brakeHandle > 0) c.brakeRelease = true;
        c.leverUp = true;
        ackNow(20);
        if (t.routeDistance > 1150) go('B0');
      } else if (phase === 'B0') {
        // bring the lever to 0.2 and let go
        if (t.lever > 0.21) c.leverDown = true;
        else if (t.lever < 0.19) c.leverUp = true;
        else go('B');
      } else if (phase === 'B') {
        if (G.vcd.phase === 'penalty') go('C');
      } else if (phase === 'C') {
        if (G.vcd.phase === 'penalty') {
          if (G.vcd.penaltyT >= 162 && t.speedMps === 0) c.ack = true;
        } else {
          if (t.brakeHandle > 0) c.brakeRelease = true;
          else if (!t.emergency && t.bp > 4.9) go('D');
        }
      } else if (phase === 'D') {
        c.leverUp = true;
        if (t.brakeHandle > 0) c.brakeRelease = true; // also resets an emergency application once stopped
        ackNow(20);
      }
      return c;
    };
  };
}

// ============================================================ the runs

const RUNS = [
  {
    id: 'ndls-agc-wap7-pilot',
    description: 'net-ndls-agc, WAP-7 + red LHB rake, Loco Pilot, Kavach auto (off), incidents off: release, power up, obey limits and signals, stop at Faridabad, wait for the right-away, stop at Agra Cantt.',
    setup: { routeId: 'net-ndls-agc', locomotive: 'wap7', coachLivery: 'red', difficulty: 'pilot', kavach: 'auto', incidents: 'off', timeOfDay: 'noon', weather: 'clear', signalSeed: 12, incidentSeed: 1 },
    driver: ruleDriver({ margin: 4, aPlan: 0.25 }),
    maxSeconds: 2400,
  },
  {
    id: 'csmt-pune-wag9-freight-realistic',
    description: 'net-csmt-pune (Bhor Ghat incline), WAG-9 + 20 BOXN + brake van, Realistic (VCD, adhesion, ±15 m stop zone, SPAD ends the run), Kavach on, light rain at the start (wheel slip, sanding).',
    setup: { routeId: 'net-csmt-pune', locomotive: 'wag9', coachLivery: 'freight', difficulty: 'realistic', kavach: 'on', incidents: 'off', timeOfDay: 'noon', weather: 'clear', signalSeed: 4242, incidentSeed: 1 },
    driver: ruleDriver({ margin: 4, aPlan: 0.2, ackEvery: 40, sandOnSlip: true, rain: 0.3, rainUntil: 600 }),
    rain: 0.3,
    maxSeconds: 3600,
  },
  {
    id: 'ndls-agc-careless-kavach-vcd',
    description: 'net-ndls-agc, WAP-7 + red LHB, Realistic, Kavach on: overspeeds the 30 km/h yard (Kavach warning + brake), then no vigilance acknowledgement (VCD warning, penalty brake, 160 s reset), then runs at the Faridabad starter at danger without braking (Kavach end-of-authority braking).',
    setup: { routeId: 'net-ndls-agc', locomotive: 'wap7', coachLivery: 'red', difficulty: 'realistic', kavach: 'on', incidents: 'off', timeOfDay: 'noon', weather: 'clear', signalSeed: 5, incidentSeed: 1 },
    driver: carelessDriver(),
    maxSeconds: 600,
  },
  {
    id: 'ndls-agc-incidents-always',
    description: "net-ndls-agc, WAP-7 + red LHB, Loco Pilot, Kavach auto (off), incidents 'always': caution order (30 km/h), a failed automatic signal (GR 9.02 wait, '-----', cautious run) and the alarm chain ('o o --', 120 s reset).",
    setup: { routeId: 'net-ndls-agc', locomotive: 'wap7', coachLivery: 'red', difficulty: 'pilot', kavach: 'auto', incidents: 'always', timeOfDay: 'noon', weather: 'clear', signalSeed: 99, incidentSeed: 20261211 },
    driver: ruleDriver({ margin: 4, aPlan: 0.25 }),
    maxSeconds: 3000,
  },
  {
    id: 'rich-reception-long-rake',
    description: 'net-bsp-r, Rich scenery: 18-coach red rake, trains on the extra running lines (their parts on a main line hold signals), received on a loop at the destination (30 km/h over the points, boarding on the loop platform side).',
    setup: { routeId: 'net-bsp-r', locomotive: 'wap7', coachLivery: 'red', difficulty: 'pilot', kavach: 'on', incidents: 'off', timeOfDay: 'noon', weather: 'clear', signalSeed: 7, incidentSeed: 1, rich: true, coachCount: 18, receptionRand: 0 },
    driver: ruleDriver({ margin: 4, aPlan: 0.25 }),
    maxSeconds: 3600,
  },
];

const only = process.argv[2];
const runs = RUNS.filter((r) => !only || r.id === only).map(record);

const out = {
  _generated: new Date().toISOString(),
  _source: 'web/scripts/golden/recorded-run.mjs (spec: mobile/docs/RECORDED_RUN_SPEC.md)',
  fixedDt: DT,
  sampleColumns: SAMPLE_COLUMNS,
  controlColumns: CONTROL_COLUMNS,
  runs,
};

for (const r of runs) {
  const kinds = {};
  for (const e of r.events) kinds[`${e.kind}${e.kind === 'journey' || e.kind === 'incident' || e.kind === 'kavach' || e.kind === 'vcd' ? ':' + e.name : ''}`] = (kinds[`${e.kind}${e.kind === 'journey' || e.kind === 'incident' || e.kind === 'kavach' || e.kind === 'vcd' ? ':' + e.name : ''}`] ?? 0) + 1;
  console.log(`\n${r.id}: ${r.result.ended} after ${r.result.seconds} s, front ${r.result.finalFront} m, travelled ${r.result.distanceTravelled} m, max ${r.result.maxSpeedKmh} km/h, score ${r.result.score}`);
  console.log(`  samples ${r.samples.step.length}, control rows ${r.controls.step.length}, aspect changes ${r.aspectChanges.length}, events ${r.events.length}`);
  console.log('  ' + Object.entries(kinds).map(([k, n]) => `${k}×${n}`).join(', '));
  console.log('  stops: ' + r.result.stops.map((s) => `${s.stationId} ${s.missed ? 'MISSED' : `${s.offset} m ${s.rating} @${s.arrivedAt}s`}`).join(' | ') + (r.result.reason ? `  reason: ${r.result.reason}` : ''));
  if (r.result.incidents.length) console.log('  incidents: ' + r.result.incidents.map((i) => `${i.title} → ${i.note}`).join(' | '));
}

if (!only) {
  // one line per run and per column keeps the file diffable without pretty-printing every number
  const json = JSON.stringify(out);
  const outDir = join(repo, 'shared', 'golden-tests');
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, 'recorded-runs.json');
  writeFileSync(file, json + '\n');
  const mobileDir = join(repo, 'mobile', 'Assets', 'Tests', 'EditMode', 'TestData');
  mkdirSync(mobileDir, { recursive: true });
  copyFileSync(file, join(mobileDir, 'recorded-runs.json'));
  console.log(`\nwrote ${file} (${(json.length / 1024).toFixed(0)} kB) and the copy in ${mobileDir}`);
}
