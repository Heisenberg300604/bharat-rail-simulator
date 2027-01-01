// The heartbeat of the game. Runs FIRST every frame (priority -3):
//   1. advance the train physics in fixed 1/60 s steps
//   2. update journey rules (stop zone, completion)
//   3. compute a smoothed "render distance" for drawing
//   4. feed the audio engine
//   5. publish a HUD snapshot ~10 times per second while driving (not every frame)
import { useFrame } from '@react-three/fiber';
import { Vector4 } from 'three';
import { useMemo, useRef } from 'react';
import { game, publish, completeJourney, sceneReady, showToast, route, currentSpeedLimit, formation, journeyCfg } from './state/gameStore.js';
import { createSettle, settleStep, pendingLoads } from './state/loadSettle.js';
import { updateRunStats } from './simulation/runStats.js';
import { updateSignalling, nextSignal, nextStopSignalAfter , authorisePilot } from './simulation/signalling.js';
import { updateIncidents, incidentInputs, startCautiousRun } from './simulation/incidents.js';
import { createHornReader, updateHornReader, hasLongBlast } from './simulation/hornCodes.js';
import { failJourney, emergencyBrake } from './state/gameStore.js';
import { difficultyFor } from './config/gameConfig.js';
import { updateLesson, lessonById } from './simulation/driverSchool.js';
import { markLessonDone } from './state/gameStore.js';
import { DIRECTION, stepTrain, createFixedStepper, maxTractiveEffort, adhesionMu, applyEmergency } from './simulation/trainSimulation.js';
import { createDiesel, stepDiesel } from './simulation/dieselEngine.js';
import { updateKavach } from './simulation/kavach.js';
import { updateVcd } from './simulation/vcd.js';
import { kavachActive, richWorldOn } from './state/gameStore.js';
import { updateJourney, JOURNEY_STATE, stopsOf } from './simulation/journeyManager.js';
import { boardingState } from './simulation/boarding.js';
import { playerOffsetAt } from './world/trackLayout.js';
import { TRAIN, JOURNEY, FIXED_TIMESTEP, MAX_FRAME_DELTA, STATIONS, SPEED_LIMITS, ROAD, ROUTE, LOCOMOTIVES, EXTRA_TRAFFIC, consistFor, rakeCount } from './config/gameConfig.js';
import { tunnelAt, bridgeAt } from './routes/activeRoute.js';
import { terrain } from './world/terrain.js';
import { sceneRefs } from './state/sceneRefs.js';
import { envState } from './world/environment.js';
import { divergePoints } from './simulation/reception.js';
import { haltLoopDiverge, crossingBusy, crossingHold, stepCrossing, loopExpressSpans, spawnLoopExpress } from './simulation/haltLoop.js';
import { stepSingleCrossing, crossingHoldSpans, crossingDiverge, CROSSING } from './simulation/singleLineCrossing.js';
import { stepWrongLine, sectionOccupied, holdDownTrains, wrongLineHoldSpans, wrongLineDownRed, WRONG_LINE } from './simulation/wrongLine.js';
import { weatherAt, weatherNews, viewHidden } from './simulation/weatherTimeline.js';
import { KID_SPOTS } from './components/People/Crowds.jsx';
import { stepAiTrains, mainSpan } from './simulation/aiTraffic.js';
import { expressSpans, spawnExpress } from './simulation/slowLine.js';
import { audioEngine } from './audio/audioEngine.js';
import { WELCOME_CODES } from './audio/announcementClips.js';
import { origin as originStation, destination as destinationStation } from './state/gameStore.js';
import { dwellToBooked } from './simulation/runTimetable.js';
import { formatRailClock } from './simulation/railClock.js';

const HUD_INTERVAL = 0.1;

const ANNOUNCE_CTX = {}; // reused every frame
const WELCOMES = new Set(WELCOME_CODES);
/** What the station near the train can announce (audio/stationAnnouncer.js), or null when announcements are off. */
function announceContext(front, stn, freight) {
  if (game.settings.announcements === 'off' || !stn) return null;
  const c = ANNOUNCE_CTX;
  const stop = stopsOf(JOURNEY)[game.journey.stopIndex];
  const speed = Math.abs(game.train.speedMps);
  c.code = stn.code;
  c.welcome = WELCOMES.has(stn.code);
  c.origin = originStation.code;
  c.destination = destinationStation.code;
  c.freight = freight;
  c.loop = game.reception?.stationId === stn.id;
  c.late = stop?.scheduled ? game.journey.elapsed - stop.scheduled : 0;
  c.state = null;
  if (stn.id === originStation.id) c.state = speed < 0.5 && front <= stn.platformEnd ? 'standing' : null;
  else if (stop?.stationId === stn.id && front < stn.platformEnd) c.state = speed < 0.5 ? 'standing' : 'approach';
  return c;
}

/**
 * 1 on a platform, fading to 0 about 400 m away (station ambience). s is where
 * the LISTENER is (cab, seat, doorway, outside camera) — not the rear of the
 * train, or a long train would still hear the platform from a kilometre away.
 */
const STATION_FADE_M = 400;
function stationProximity(s) {
  let best = 0;
  for (const st of STATIONS) {
    const d = Math.max(0, st.platformStart - s, s - st.platformEnd);
    const k = 1 - Math.min(1, d / STATION_FADE_M);
    best = Math.max(best, k * k); // falls away quickly once off the platform
  }
  return best;
}
const MAX_SPEED_MPS = TRAIN.sectionalSpeedKmh / 3.6;

/** Platform list of a station on the active route (L4 boarding: which side the doors open). */
function platformsOf(stationId) {
  const list = STATIONS.find((st) => st.id === stationId)?.layout?.platforms ?? null;
  const rec =
    game.reception?.stationId === stationId ? game.reception : game.departure?.stationId === stationId ? game.departure : game.haltLoop?.stationId === stationId ? game.haltLoop : game.crossing?.playerLoop && game.crossing.stationId === stationId ? game.crossing : null; // FB7: or leaving from one; FB9: a halt loop; FB11: a crossing loop
  if (!list || !rec) return list;
  // MT4: received on a loop: the platform edges as seen from that track (nearest edge first)
  if (loopPlatforms.rec !== rec) {
    loopPlatforms.rec = rec;
    loopPlatforms.list = list.map((p) => ({ ...p, lat: (p.lat ?? []).map((e) => e - rec.lat).sort((a, b) => Math.abs(a) - Math.abs(b)) }));
  }
  return loopPlatforms.list;
}
const loopPlatforms = { rec: null, list: null };

/** Which horn recording plays: the player's pick, or the locomotive's own. */
function hornChoice(settings) {
  return settings.horn && settings.horn !== 'auto' ? settings.horn : LOCOMOTIVES[settings.locomotive]?.horn ?? null;
}

function nearestStation(s) {
  let best = null;
  let bestD = Infinity;
  for (const st of STATIONS) {
    const d = Math.abs(s - (st.platformStart + st.platformEnd) / 2);
    if (d < bestD) {
      bestD = d;
      best = st;
    }
  }
  return best;
}

/** 0..1: how close the highway is to the train. */
function roadProximity(s) {
  if (!ROAD) return 0;
  const out = Math.max(0, ROAD.from - s, s - ROAD.to);
  return 0.75 * (1 - Math.min(1, out / 250));
}

/** 0..1: open water beside the line (sea, estuary) for the surf/wind ambience. */
function waterProximity(s) {
  if (!ROUTE.ambience.sea || !terrain.hasWater) return 0;
  let wet = 0;
  for (const lat of [-160, -70, 70, 160]) if (terrain.underwater(s, lat)) wet += 0.25;
  return wet * ROUTE.ambience.sea;
}

/** Route distance of the camera's viewpoint for on-train views (null = outside the train). */
function viewpointS(front) {
  switch (game.cameraMode) {
    case 'cab':
      return front - 2;
    case 'interior':
      return front - 33;
    case 'door':
      return front - 45;
    case 'rear':
      return front - formation.totalLength;
    default:
      return null;
  }
}

const JOURNEY_TOASTS = {
  arrived: (st) => `Arrived at ${st.name} — passengers boarding`,
  rightAway: (st, next) => `Right away! Guard's whistle — next stop ${next?.name ?? ''}`,
  missed: (st) => `Ran through ${st.name} without stopping (−20)`,
  early: (st) => `Left ${st.name} before the right-away (−8)`,
};

// Objects reused every physics step / frame instead of allocating new ones (no
// garbage-collection pauses). None of the receivers keeps a reference to them:
// stepTrain, updateKavach, updateSignalling, stepAiTrains and audioEngine.update
// only read them during the call. A field set to `undefined` reads exactly like
// a missing one there (`env.mu`, `env.extraBrake ?? 0`, `!!env.cutTraction`).
const STEP_ENV = { curveRadius: Infinity, grade: 0, bankerTE_kN: 0, mu: undefined, extraBrake: undefined, cutTraction: undefined, throttleOff: undefined, ventBp: undefined };
const LIMITS_AHEAD = [];
const LIMIT_POOL = [];
const RED_AHEAD = { distance: 0, name: '' };
const KAVACH_CTX = { speedMps: 0, front: 0, lineLimitKmh: 0, limitsAhead: LIMITS_AHEAD, redAhead: RED_AHEAD, passedRedBy: 0 };
const AI_SPANS = [];
const SPAN_POOL = [];
const AHEAD_SPANS = [];
const AHEAD_POOL = [];
const GHOST_SPANS = []; // FB8: the express on the main beside the player's slow line (the main's own signals show it)
const SIGNAL_CTX = { front: 0, speed: 0, dt: 0, stopIndex: 0, rightAway: null, dwellDone: false, aiSpans: AI_SPANS, aheadSpans: AHEAD_SPANS, diverge: null, ghostSpans: GHOST_SPANS };
const DIVERGE = { rec: undefined, dep: undefined, slow: undefined, halt: undefined, list: [] };
const DOWN_SPANS = []; // FB9: down-main occupancy with speeds, for the halt loop's crossings
const DOWN_POOL = []; // FB7/FB8: divergePoints of this run, rebuilt when the run's routes change
const AI_OPTS = { limits: null, playerFront: 0, follow: false, holdAt: null };
const EMPTY = [];

/** FB12: what the player is told as the wrong-line working moves on (simulation/wrongLine.js stepWrongLine events). */
function wrongLineEvent(wl, e) {
  if (e === 'waitLineClear') showToast(`Waiting for Line Clear: a down train is still in the section to ${wl.toName}`, 5000);
  else if (e === 'pilotOut') {
    authorisePilot(game.signalling, wl, true);
    if (wl.told.intro) showToast(`Line Clear. Piloted out on T/511: pass the starter at 'On' and cross to the down line · ${WRONG_LINE.kmh} km/h · flasher on (I)`, 6500);
  } else if (e === 'flasherOff') showToast('Switch the flasher light on (I) while you run on the wrong line', 5000);
  else if (e === 'pilotIn') {
    authorisePilot(game.signalling, wl, false);
    showToast(`Piloted in at ${wl.toName} on written authority: pass the home signal at 'On'`, 5000);
  } else if (e === 'clear') showToast(wl.pilotIn ? `Back on the up line at ${wl.toName}: the down line is free again` : `Back on the up line: stop at the home signal of ${wl.toName} for the pilot`, 5000);
}
const AUDIO_ENV = {};
const DIESEL_INPUT = { lever: 0, cut: false, inGear: true };

/**
 * Kavach, the vigilance device and adhesion, per difficulty/settings. Runs
 * every physics step; returns the extra inputs for stepTrain (STEP_ENV: the
 * same object every step, so use it before the next call).
 */
const prev = { lever: 0, buzz: false, kavachBuzz: false };
function protection(train, dt) {
  const diff = difficultyFor(game.settings.difficulty);
  const out = STEP_ENV;
  out.extraBrake = undefined;
  out.cutTraction = undefined;
  out.throttleOff = undefined;
  out.ventBp = undefined;
  // adhesion: wet rail in rain, damp in fog; sand restores grip
  out.mu = diff.adhesion ? adhesionMu({ rain: envState.rain ?? 0, fog: game.settings.weather === 'fog' ? 1 : (envState.fog ?? 0), sanding: game.input.sand }) : undefined;

  // Kavach: supervise the line speed, restrictions ahead and the end of authority
  const k = game.kavach;
  if (kavachActive()) {
    const front = train.routeDistance;
    let n = 0;
    for (const l of game.runLimits ?? SPEED_LIMITS) {
      if (l.from > front && l.from - front < 2000) {
        const o = (LIMIT_POOL[n] ??= { distance: 0, kmh: 0, label: null });
        o.distance = l.from - front;
        o.kmh = l.kmh;
        o.label = l.reason;
        LIMITS_AHEAD[n++] = o;
      }
    }
    LIMITS_AHEAD.length = n;
    RED_AHEAD.distance = JOURNEY.bufferStop - front;
    RED_AHEAD.name = 'Buffer stop';
    let passedRedBy = 0;
    for (const sig of game.signalling?.up ?? EMPTY) {
      if (sig.spad) passedRedBy = Math.max(passedRedBy, front - sig.s);
      // a failed automatic signal passed with GR 9.02 authority is no longer the end of authority
      if (sig.s > front && sig.aspect === 'red' && !sig.authorised && !sig.offPath && sig.s - front < RED_AHEAD.distance) {
        RED_AHEAD.distance = sig.s - front;
        RED_AHEAD.name = sig.name;
        break;
      }
    }
    const kc = KAVACH_CTX;
    kc.speedMps = train.speedMps;
    kc.front = front;
    kc.lineLimitKmh = currentSpeedLimit(train);
    kc.passedRedBy = passedRedBy;
    const ev = updateKavach(k, kc);
    if (ev === 'intervene') {
      game.stats.kavachInterventions++;
      showToast(`Kavach: overspeed — throttle off, brakes applied until ${Math.round(k.permittedKmh)} km/h`, 3000);
      audioEngine.playClick('heavy');
    } else if (ev === 'warn') {
      showToast(`Kavach warning: overspeed — slow down to ${Math.round(k.permittedKmh)} km/h`, 2600);
      audioEngine.playClick('lever');
    } else if (ev === 'trip') showToast('Kavach TRIP — emergency brake', 3000);
    // the cab buzzer sounds while Kavach warns or brakes (shared with VCD/ACP by key)
    const buzz = k.state !== 'normal';
    if (buzz !== prev.kavachBuzz) audioEngine.setBuzzer((prev.kavachBuzz = buzz), 'kavach');
    if (k.emergency && !train.emergency) applyEmergency(train);
    if (k.brakeDemand > 0) {
      out.extraBrake = k.brakeDemand;
      out.cutTraction = true;
    }
    if (k.throttleOff) out.throttleOff = true; // lever back to 0 until the speed is down to the limit
  } else if (k.state !== 'normal') {
    k.state = 'normal';
    k.brakeDemand = 0;
    k.throttleOff = false;
  }
  if (!kavachActive() && prev.kavachBuzz) audioEngine.setBuzzer((prev.kavachBuzz = false), 'kavach');

  // VCD: act every 60 s (button V, moving the throttle > 3 %, or sanding)
  if (diff.vcd) {
    const leverMoved = Math.abs(train.lever - prev.lever) > 0.03;
    if (leverMoved) prev.lever = train.lever;
    const ack = game.vcdAck || leverMoved || game.input.sand;
    game.vcdAck = false;
    const ev = updateVcd(game.vcd, { speedKmh: train.speedMps * 3.6, ack, leverZero: Math.abs(train.lever) < 0.02, dt });
    if (ev === 'warn') showToast('VCD — press V (vigilance) within 8 seconds', 3000);
    if (ev === 'penalty') {
      applyEmergency(train);
      game.stats.vcdPenalties++;
      showToast('VCD penalty brake! Throttle to 0, wait 160 s, then press V to reset.', 5000);
    }
    if (ev === 'reset') showToast('VCD reset', 1500);
    const buzz = game.vcd.phase === 'warning';
    if (buzz !== prev.buzz) audioEngine.setBuzzer((prev.buzz = buzz));
    if (game.vcd.phase === 'penalty') out.cutTraction = true;
  } else {
    game.vcdAck = false;
    prev.lever = train.lever;
    if (prev.buzz) audioEngine.setBuzzer((prev.buzz = false));
  }
  // alarm chain pulled: the coach's vent valve drains the brake pipe until reset
  if (incidentInputs(game.incidents).ventBp) out.ventBp = true;
  return out;
}

/** L2: move the run's weather along its timeline; tell the crew when a change begins. */
function updateWeather(w) {
  const t = w.clock + w.offset;
  weatherAt(w, t, w.live);
  if (t - w.told > 5 || t < w.told) w.told = t; // switched to Changing mid-run, or skipped ahead: no backlog of news
  for (const msg of weatherNews(w, w.told, t)) showToast(msg, 4500);
  w.told = t;
}

/** Is the weather hiding the line ahead? (GR 9.02(3): fog, rain, dust storm → 8 km/h) */
function viewObscured() {
  return game.settings.weather === 'fog' || viewHidden({ fog: envState.fog ?? 0, rain: envState.rain ?? 0 });
}

/** B5 incidents: what the crew does and hears. */
function handleIncidentEvent(ev) {
  const acp = game.incidents.acp;
  switch (ev.type) {
    case 'acpPulled':
      audioEngine.setBuzzer(true, 'acp');
      audioEngine.playClick('heavy');
      showToast(`ALARM CHAIN PULLED (coach ${acp.coach}) — brake pipe falling. Bring the train to a stand; whistle o o -- (short, short, long).`, 6000);
      break;
    case 'acpStopped':
      showToast(`At a stand. The guard and assistant loco pilot are going to coach ${acp.coach} to reset the alarm device…`, 5000);
      break;
    case 'acpReset':
      audioEngine.setBuzzer(false, 'acp');
      showToast(`Coach ${acp.coach} reset. Release the A9 (hold X) and recharge the brake pipe to 5.0 before starting.`, 5000);
      break;
    case 'acpCode':
      showToast("Whistle code 'o o --' — guard alerted to the loss of brake pressure", 2500);
      break;
    case 'signalCode':
      showToast("Whistle code '-----' — passing an automatic signal at 'On'", 2500);
      break;
    case 'restrictionEnded':
      showToast('Reached the next stop signal — obey its aspect', 2500);
      break;
  }
}

/** React to signals: SPAD consequences follow the difficulty; a cleared home is announced. */
function handleSignalEvent(ev) {
  if (ev.type === 'spad') {
    game.stats.spads++;
    if (!game.train.emergency) emergencyBrake(); // stop at once — what a loco pilot must do after a SPAD
    const mode = difficultyFor(game.settings.difficulty).spad;
    const name = ev.signal.name;
    if (mode === 'end') {
      failJourney(`Signal passed at danger: ${name}`);
      return;
    }
    if (mode === 'penalty') game.journey.spadPenalties++;
    showToast(mode === 'penalty' ? `SPAD — ${name} passed at danger (−25). Never pass a red signal.` : `SPAD — you passed ${name} at danger! Stop before a red signal.`, 5000);
    audioEngine.playClick('heavy');
  } else if (ev.type === 'authorised') {
    const night = envState.timeKey === 'night'; // FB5: follows the day cycle (the chosen preset when it is off)
    showToast(`Waited ${night ? '2 minutes (night)' : '1 minute'} at ${ev.signal.name}. GR 9.02: whistle '-----' (hold H ~3 s), then proceed with great caution to the next stop signal.`, 6000);
  } else if (ev.type === 'passedPilot') {
    // FB12: a departure signal passed at ON on T/511, or the far home on written authority
    const wl = game.wrongLine;
    showToast(wl && ev.signal.s === wl.homeB ? `Passing ${ev.signal.name} at 'On' with the pilot (written authority)${wl.outside ? '' : ': cross back to the up line'}` : `Passing ${ev.signal.name} at 'On' with the pilot (T/511)`, 4500);
  } else if (ev.type === 'passedAuthorised') {
    const next = nextStopSignalAfter(game.signalling, ev.signal.s);
    const r = startCautiousRun(game.incidents, { signalS: ev.signal.s, nextStopSignalS: next?.s, obscured: viewObscured() });
    showToast(`Passing ${ev.signal.name} at 'On' with authority — max ${r.kmh} km/h${next ? ` until ${next.name}` : ''}, ready to stop short of any obstruction.`, 5000);
  } else if (ev.type === 'cleared' && ev.signal.s - game.train.routeDistance < 1500) {
    showToast(`${ev.signal.name} cleared — proceed with caution`, 2800);
  }
}

/**
 * What this run has already done (guard's whistle, announcements, children,
 * horn reader). Kept outside the component and keyed by game.resetVersion, so a
 * <Canvas> remount mid-run (graphics change, GPU context restored) neither
 * replays the guard's whistle nor repeats an announcement. A new run (restart,
 * new route) bumps resetVersion and starts a fresh one.
 */
let runState = null;
function runFor(version) {
  if (!runState || runState.resetVersion !== version) {
    runState = { resetVersion: version, horn: createHornReader(), depart: null, playing: 0, whistled: false, kids: new Set() };
  }
  return runState;
}

/**
 * Upload every buffer and texture of the scene to the GPU now, behind the
 * loading screen. gl.compile() only builds shader programs; without this,
 * each scenery/terrain/instanced chunk uploads its geometry and textures the
 * first time it comes into view while driving (the mid-run 49–67 ms hitches).
 *
 * Draws the whole scene once, every object shown and frustum culling off, into
 * a 4×4 corner of the canvas (scissored). The canvas rather than a render
 * target on purpose: three.js builds different shader programs for a render
 * target (no tone mapping, linear output), so a render target would compile a
 * second copy of every shader. The real frame drawn right after covers the
 * corner, and the loading screen covers the canvas anyway.
 * Lights keep their real on/off state (a different light count would also
 * mean different shader programs), the shadow pass is skipped (only the
 * uploads matter), and every flag is restored exactly.
 */
const _viewport = new Vector4();
const _scissor = new Vector4();
function uploadScene(gl, scene, camera) {
  if (gl.getRenderTarget() !== null) return;
  const saved = []; // object, visible, frustumCulled — flat, in order
  const show = (o, parentShown) => {
    const shown = parentShown && o.visible;
    saved.push(o, o.visible, o.frustumCulled);
    o.visible = o.isLight ? shown : true; // a light stays exactly as lit as it is now
    o.frustumCulled = false;
    for (const c of o.children) show(c, shown);
  };
  const sm = gl.shadowMap;
  const autoUpdate = sm.autoUpdate;
  const needsUpdate = sm.needsUpdate;
  const scissorTest = gl.getScissorTest();
  gl.getViewport(_viewport);
  gl.getScissor(_scissor);
  try {
    show(scene, true);
    sm.autoUpdate = false;
    sm.needsUpdate = false;
    gl.setViewport(0, 0, 4, 4);
    gl.setScissor(0, 0, 4, 4);
    gl.setScissorTest(true);
    gl.render(scene, camera);
  } finally {
    for (let i = 0; i < saved.length; i += 3) {
      saved[i].visible = saved[i + 1];
      saved[i].frustumCulled = saved[i + 2];
    }
    sm.autoUpdate = autoUpdate;
    sm.needsUpdate = needsUpdate;
    gl.setViewport(_viewport);
    gl.setScissor(_scissor);
    gl.setScissorTest(scissorTest);
  }
}

export default function SimulationDriver() {
  const stepper = useMemo(() => createFixedStepper(FIXED_TIMESTEP, MAX_FRAME_DELTA), []);
  // per mount (frame counters, smoothing); the run's own progress is in runFor()
  const timers = useRef({ hud: 0, fpsTime: 0, fpsFrames: 0, frames: 0, settle: createSettle(), resetVersion: game.resetVersion, water: 0, waterT: 0, tunnelCam: 0, tunnelTrain: 0 });

  useFrame((state, delta) => {
    const t = timers.current;
    if (t.resetVersion !== game.resetVersion) {
      t.resetVersion = game.resetVersion;
      stepper.reset();
    }
    const r = runFor(game.resetVersion);

    const train = game.train;
    if (game.screen === 'playing' && game.railClock) game.railClock.played += Math.min(delta, MAX_FRAME_DELTA); // FB1: ticks at the platform too
    if (game.screen === 'playing' && game.weatherRun) {
      game.weatherRun.clock += Math.min(delta, MAX_FRAME_DELTA); // its own clock: weather moves even while standing at a platform
      if (game.settings.weather === 'changing') updateWeather(game.weatherRun);
    }
    if (game.screen === 'playing') {
      const { alpha } = stepper.advance(delta, (dt) => {
        const speedBefore = train.speedMps;
        const k = Math.abs(route.curvatureAt(train.routeDistance - 100));
        // average gradient under the whole train (rise over its length)
        const len = formation.totalLength;
        const grade = (route.heightAt(train.routeDistance) - route.heightAt(train.routeDistance - len)) / len;
        const b = game.banker;
        const bankerTE = b && train.routeDistance > b.from && train.routeDistance < b.to ? b.count * maxTractiveEffort(train.speedMps, b.loco) : 0;
        const env = protection(train, dt); // mu, extraBrake, cutTraction, ventBp
        env.curveRadius = k > 0 ? 1 / k : Infinity;
        env.grade = grade;
        env.bankerTE_kN = bankerTE;
        stepTrain(train, game.input, dt, game.trainCfg, env);
        updateJourney(game.journey, train, dt, journeyCfg, currentSpeedLimit(train));
        // L4 boarding: doors and passengers at a halt (Train.jsx draws the doors and walkers from it)
        game.boarding = boardingState(game.journey, journeyCfg, platformsOf);
        updateRunStats(game.stats, train, dt);
        // horn codes (IRFCA notation) and the incidents that listen for them
        const hornCode = updateHornReader(r.horn, game.input.horn, dt);
        const fs = game.incidents?.failedSignal;
        const waitingAtFailed = !!fs && !fs.passed && fs.s - train.routeDistance > 0 && fs.s - train.routeDistance < 450 && train.speedMps < 0.5;
        for (const ev of updateIncidents(game.incidents, { front: train.routeDistance, rear: train.routeDistance - formation.totalLength, speed: train.speedMps, dt, hornCode, waitingAtFailed })) handleIncidentEvent(ev);
        // MT4: the home signal ahead is set for the loop (told once, about 700 m before the crossover)
        const recp = game.reception;
        if (recp && !recp.told && train.routeDistance > recp.xFrom - 700 && train.routeDistance < recp.xFrom) {
          recp.told = true;
          showToast(`Home signal set for the loop line · PF ${recp.platform ?? recp.trackId} · ${recp.kmh} km/h over the points`, 5000);
        }
        // FB7: leaving from a loop platform: told once at the start
        const depp = game.departure;
        if (depp && !depp.told) {
          depp.told = true;
          showToast(`Departure from PF ${depp.platform ?? depp.trackId} (loop line) · the starter shows a route indicator · ${depp.kmh} km/h over the points to the up main`, 6000);
        }
        if (depp && !depp.cleared && train.routeDistance - formation.totalLength > depp.xTo) depp.cleared = true; // the whole train is on the up main
        // FB9: sent into a halt's loop: told once, about 1 km before the home signal
        const hlp = game.haltLoop;
        if (hlp && !hlp.told && train.routeDistance > hlp.homeS - 1000 && train.routeDistance < hlp.entry.from) {
          hlp.told = true;
          const otName = hlp.overtake?.identity ? `${hlp.overtake.identity.number} ${hlp.overtake.identity.name}` : null;
          showToast(`Home signal set for the loop line at ${hlp.name || 'the next halt'} · PF ${hlp.platform} · ${hlp.kmh} km/h through the loop${otName ? ` · ${otName} will overtake you on the main` : ''}`, 6500);
        }
        // FB10: held at the loop starter after the right-away while the express has not yet passed
        if (hlp?.overtake && !hlp.toldWait && train.routeDistance < hlp.starterS && game.journey.rightAway?.includes((hlp.stopIdx ??= stopsOf(JOURNEY).findIndex((x) => x.stationId === hlp.stationId)))) {
          const ex = game.extraAi?.[EXTRA_TRAFFIC.length];
          const st = game.signalling?.up.find((x) => x.s === hlp.starterS && !x.added);
          if (st?.aspect === 'red' && ex && (ex.state === 'waiting' || ex.state === 'running') && ex.front - ex.length < hlp.starterS + 1500) {
            hlp.toldWait = true;
            const id = hlp.overtake.identity;
            showToast(`Starter at danger: waiting for ${id ? `${id.number} ${id.name}` : 'the express'} to pass on the main`, 6000);
          }
        }
        // FB12: the authority is handed over at the first station; told again on the approach to the far home
        const wlt = game.wrongLine;
        if (wlt && !wlt.done) {
          const f = train.routeDistance;
          const A = STATIONS.find((x) => x.id === wlt.fromId);
          if (!wlt.told.intro && (wlt.origin || f > A.platformStart - 1200)) {
            wlt.told.intro = true;
            wlt.introAt = performance.now();
            showToast(`Up line blocked between ${wlt.fromName} and ${wlt.toName}: a failed train at km ${(wlt.failedRear / 1000).toFixed(1)}. Single-line working (SR 6.02, zonal): authority T/D 602 + caution order — run on the down line at ${WRONG_LINE.kmh} km/h, flasher light on (I).`, 9000);
          }
          if (!wlt.told.home && wlt.pilotOut && f > wlt.homeB - 1500 && f < wlt.homeB) {
            wlt.told.home = true;
            showToast(`Stop at the home signal of ${wlt.toName}: the pilot will take you in`, 5000);
          }
        }
        // FB11: a crossing on a single line: told about 1.5 km before the home signal, and when held at the home / starter
        const cxp = game.crossing;
        if (cxp) {
          const who = cxp.identity?.number ? `${cxp.identity.number} ${cxp.identity.name}` : cxp.identity?.name ?? 'the other train';
          if (!cxp.told && train.routeDistance > cxp.upHome - CROSSING.toldM && train.routeDistance < cxp.upHome) {
            cxp.told = true;
            showToast(cxp.playerLoop ? `Crossing at ${cxp.name}: home signal set for the loop line · PF ${cxp.platform} · ${cxp.kmh} km/h · ${who} runs through on the main` : `Crossing at ${cxp.name}: ${who} takes the loop · you keep the main`, 6500);
          }
          const st = cxp.lastStep;
          if (st && !cxp.toldWait) {
            if (st.holdHome && train.routeDistance > cxp.upHome - 700 && train.routeDistance < cxp.upHome) {
              cxp.toldWait = true;
              showToast(`Home signal at danger: waiting for ${who} to arrive in the loop at ${cxp.name}`, 5500);
            } else if (st.holdStarter && train.routeDistance < cxp.upStarter && train.routeDistance > cxp.upStarter - 600 && game.journey.rightAway?.includes((cxp.stopIdx ??= stopsOf(JOURNEY).findIndex((x) => x.stationId === cxp.stationId)))) {
              cxp.toldWait = true;
              showToast(`Starter at danger: waiting for ${who} to pass on the main`, 5500);
            }
          }
        }
        // FB8: sent onto the up slow line: told as the train passes the signal before the points, and again if held at its exit
        const slw = game.slowLine;
        if (slw && !slw.told && train.routeDistance > slw.enterS && train.routeDistance < slw.a0) {
          slw.told = true;
          showToast(`Signal set for the up slow line (route indicator) · ${slw.kmh} km/h over the points${slw.quiet ? '' : ' · an express will overtake you on the main'}`, 6000);
        }
        if (slw && !slw.quiet && !slw.toldExit && train.routeDistance > slw.exitS - 700 && train.routeDistance < slw.exitS) {
          const exitSig = game.signalling?.up.find((x) => x.id === slw.exitId);
          if (exitSig?.aspect === 'red') {
            slw.toldExit = true;
            showToast('Slow line exit signal at danger: wait for the express to pass on the main', 5000);
          }
        }
        // D1: the driver acknowledges the guard's right-away with a long blast ('--', IRFCA)
        if (r.depart) {
          if (hornCode && hasLongBlast(hornCode)) {
            game.stats.guardAcks++;
            r.depart = null;
            showToast("Horn '--' — right-away acknowledged", 1800);
          } else if (game.journey.elapsed - r.depart.at > 30 && train.routeDistance - r.depart.s > 300) r.depart = null;
        }
        if (game.signalling) {
          const j = game.journey;
          // opposing trains on the down line as [sMin, sMax] spans (pooled arrays)
          let n = 0;
          const busyLine = game.trafficLevel !== 'light'; // FB3: a vanished train no longer occupies the line
          for (const ai of game.aiTrains ?? EMPTY) {
            if (ai.state === 'waiting' || ai.state === 'off' || (busyLine && ai.state === 'gone')) continue;
            const span = (SPAN_POOL[n] ??= [0, 0]);
            span[0] = ai.front;
            span[1] = ai.front + ai.length;
            AI_SPANS[n++] = span;
          }
          const nMain = n; // FB9: AI_SPANS[nMain…] are extra-line trains
          // MT2/MT3: the parts of extra-line trains still on a main line (Rich scenery only; drawn only then)
          let m = 0;
          // MT4: an opposing train on the down main over the crossover holds the home signal before it
          const rec = game.reception;
          if (rec) {
            const a = rec.xFrom - 60;
            const b = rec.xTo + 300;
            for (let k = 0; k < n; k++) {
              if (AI_SPANS[k][1] > a && AI_SPANS[k][0] < b) {
                const span = (AHEAD_POOL[m] ??= [0, 0]);
                span[0] = rec.xFrom;
                span[1] = rec.xTo;
                AHEAD_SPANS[m++] = span;
                break;
              }
            }
          }
          if (game.extraAi?.length && richWorldOn()) {
            for (const ai of game.extraAi) {
              const line = ROUTE.extraLines?.[ai.line];
              const span = line && mainSpan(ai, line, (AHEAD_POOL[m] ??= [0, 0]));
              if (!span) continue;
              if (ai.dir === 1) AHEAD_SPANS[m++] = span; // on the player's line
              else {
                const copy = (SPAN_POOL[n] ??= [0, 0]); // on the down main: an opposing train
                copy[0] = span[0];
                copy[1] = span[1];
                AI_SPANS[n++] = copy;
              }
            }
          }
          // FB7: leaving from a loop: an oncoming train near the crossover holds the starter until it has passed; once the
          // route is set (the starter cleared or passed), oncoming trains are held short of it until the whole train is across
          const dep = game.departure;
          if (dep && !dep.cleared) {
            if (dep.starter === undefined) dep.starter = game.signalling.up.find((x) => x.kind === 'starter' && x.stationId === dep.stationId) ?? null;
            if (!dep.locked) {
              let near = false;
              for (let k = 0; k < n; k++) if (AI_SPANS[k][0] < dep.xTo + 1200 && AI_SPANS[k][1] > dep.foulFrom - 50) near = true;
              if (near) {
                const span = (AHEAD_POOL[m] ??= [0, 0]);
                span[0] = dep.xFrom;
                span[1] = dep.xTo;
                AHEAD_SPANS[m++] = span;
              }
            }
          }
          // FB8: the express on the main: beyond the junction it occupies the player's line, until it is past the junction the
          // slow line's exit signal stays at danger, and on the stretch the main's own signals show it (scenery)
          GHOST_SPANS.length = 0;
          const sl = game.slowLine;
          if (sl) {
            const es = expressSpans(sl, game.extraAi?.[EXTRA_TRAFFIC.length]);
            for (const sp of [es.ahead, es.hold]) {
              if (!sp) continue;
              const span = (AHEAD_POOL[m] ??= [0, 0]);
              span[0] = sp[0];
              span[1] = sp[1];
              AHEAD_SPANS[m++] = span;
            }
            if (es.ghost) GHOST_SPANS.push(es.ghost);
          }
          // FB10: the express overtaking the player standing in the halt loop holds the loop starter until it is past
          if (game.haltLoop?.overtake) {
            const es = loopExpressSpans(game.haltLoop, game.extraAi?.[EXTRA_TRAFFIC.length]);
            for (const sp of [es.ahead, es.hold]) {
              if (!sp) continue;
              const span = (AHEAD_POOL[m] ??= [0, 0]);
              span[0] = sp[0];
              span[1] = sp[1];
              AHEAD_SPANS[m++] = span;
            }
          }
          // FB9: the halt loop crosses the down main twice; a down train close to either stretch holds the signal before it
          // until it has passed, and once that signal has cleared for the player the stretch is locked (down trains held short)
          const hl = game.haltLoop;
          if (hl) {
            let q = 0;
            for (const ai of game.aiTrains ?? EMPTY) {
              if (ai.state !== 'running' && ai.state !== 'arrived') continue;
              if ((ai.dir ?? -1) !== -1) continue;
              const d = (DOWN_POOL[q] ??= { lo: 0, hi: 0, v: 0 });
              d.lo = ai.front;
              d.hi = ai.front + ai.length;
              d.v = ai.speed;
              DOWN_SPANS[q++] = d;
            }
            for (let k = nMain; k < n; k++) {
              // extra-line trains on the down main (no speed: always counted as moving)
              const d = (DOWN_POOL[q] ??= { lo: 0, hi: 0, v: 0 });
              d.lo = AI_SPANS[k][0];
              d.hi = AI_SPANS[k][1];
              d.v = 99;
              DOWN_SPANS[q++] = d;
            }
            DOWN_SPANS.length = q;
            for (const c of hl.crossings) {
              if (c.locked || c.cleared || !crossingBusy(c, DOWN_SPANS)) continue;
              const span = (AHEAD_POOL[m] ??= [0, 0]);
              span[0] = c.id === 'in' ? hl.entry.from : hl.exit.from;
              span[1] = c.id === 'in' ? hl.entry.to : hl.exit.to;
              AHEAD_SPANS[m++] = span;
            }
          }
          // FB11: a single-line crossing: places / holds / releases the train coming the other way and holds the player's
          // home (until it has stopped in the loop) or starter (until it has cleared the far points)
          SIGNAL_CTX.downRed = EMPTY;
          // FB12 wrong-line working: the first station's departure signals and the far home stay at ON (passed with the
          // pilot), the failed train holds the up line, and the down signals into the section stay at ON while it is in use
          const wl = game.wrongLine;
          if (wl) {
            const front = train.routeDistance;
            // at the origin the authority is read first (about 8 s), then Line Clear and the pilot
            const ra = wl.origin ? wl.introAt != null && performance.now() - wl.introAt > 8000 : game.journey.rightAway.includes((wl.idxA ??= stopsOf(JOURNEY).findIndex((x) => x.stationId === wl.fromId)));
            const evs = stepWrongLine(wl, { front, rear: front - formation.totalLength, speed: train.speedMps, dt, rightAway: ra, occupied: sectionOccupied(wl, game.aiTrains ?? EMPTY), flasher: wl.flasher });
            for (const e of evs) wrongLineEvent(wl, e);
            for (const sp of [...wrongLineHoldSpans(wl), [wl.failedRear, wl.failedFront]]) {
              const span = (AHEAD_POOL[m] ??= [0, 0]);
              span[0] = sp[0];
              span[1] = sp[1];
              AHEAD_SPANS[m++] = span;
            }
            SIGNAL_CTX.downRed = wrongLineDownRed(wl);
          }
          const cx = game.crossing;
          if (cx) {
            const stop = stopsOf(JOURNEY)[j.stopIndex];
            const step = stepSingleCrossing(cx, game.aiTrains[cx.aiIndex], { front: train.routeDistance, rear: train.routeDistance - formation.totalLength, dwelling: j.state === JOURNEY_STATE.DWELL && stop?.stationId === cx.stationId, dt, t: j.elapsed });
            for (const sp of crossingHoldSpans(cx, step)) {
              const span = (AHEAD_POOL[m] ??= [0, 0]);
              span[0] = sp[0];
              span[1] = sp[1];
              AHEAD_SPANS[m++] = span;
            }
            SIGNAL_CTX.downRed = step.downRed;
            cx.lastStep = step;
          }
          AI_SPANS.length = n;
          AHEAD_SPANS.length = m;
          if (DIVERGE.rec !== game.reception || DIVERGE.dep !== game.departure || DIVERGE.slow !== game.slowLine || DIVERGE.halt !== game.haltLoop || DIVERGE.cx !== game.crossing) {
            DIVERGE.rec = game.reception;
            DIVERGE.dep = game.departure;
            DIVERGE.slow = game.slowLine;
            DIVERGE.halt = game.haltLoop;
            DIVERGE.cx = game.crossing;
            DIVERGE.list = [...divergePoints(game.reception, game.departure, game.slowLine), ...haltLoopDiverge(game.haltLoop), ...crossingDiverge(game.crossing)].sort((a, b) => a.s - b.s);
          }
          SIGNAL_CTX.diverge = DIVERGE.list;
          const sc = SIGNAL_CTX;
          sc.front = train.routeDistance;
          sc.speed = train.speedMps;
          sc.dt = dt;
          sc.stopIndex = j.stopIndex;
          sc.rightAway = j.rightAway;
          // the starter clears a few seconds before the guard's whistle
          sc.dwellDone = j.state === JOURNEY_STATE.DWELL && j.dwellTimer < 4;
          const evs = updateSignalling(game.signalling, sc);
          for (const ev of evs) handleSignalEvent(ev);
          // the route is locked once the train moves off under a clear starter (or passes it): oncoming trains are then held short
          if (dep && !dep.cleared && !dep.locked && ((dep.starter?.aspect !== 'red' && train.speedMps > 0.3) || train.routeDistance > (dep.starter?.s ?? Infinity))) dep.locked = true;
          // FB9: lock / clear the halt loop's two down-main crossings
          const hlc = game.haltLoop;
          if (hlc) {
            for (const c of hlc.crossings) {
              if (c.cleared) continue;
              c.sig ??= game.signalling.up.find((x) => x.s === c.signalS && !x.added) ?? null;
              stepCrossing(c, { front: train.routeDistance, rear: train.routeDistance - formation.totalLength, speed: train.speedMps, aspect: c.sig?.aspect ?? 'red', needMove: c.needMove });
            }
          }
        }
        if (game.aiTrains) {
          AI_OPTS.limits = SPEED_LIMITS;
          AI_OPTS.playerFront = train.routeDistance;
          AI_OPTS.follow = game.trafficLevel !== 'light'; // FB3: trains keep their distance on a busy line
          // FB4: a train standing at a halt's other platform leaves a few seconds after the player stops there
          AI_OPTS.dwellAt = game.journey.state === JOURNEY_STATE.DWELL ? stopsOf(JOURNEY)[game.journey.stopIndex]?.stationId ?? null : null;
          const dp = game.departure;
          AI_OPTS.holdAt = dp && dp.locked && !dp.cleared ? dp.xTo + 150 : null; // FB7
          for (const c of game.haltLoop?.crossings ?? EMPTY) {
            const h = crossingHold(c); // FB9: down trains stay short of the stretch the player is crossing
            if (h != null) AI_OPTS.holdAt = AI_OPTS.holdAt == null ? h : Math.max(AI_OPTS.holdAt, h);
          }
          if (game.wrongLine) holdDownTrains(game.wrongLine, game.aiTrains, game.journey.elapsed); // FB12: none into the section
          stepAiTrains(game.aiTrains, dt, game.journey.elapsed, AI_OPTS);
          AI_OPTS.holdAt = null;
        }
        // MT2: trains on the extra running lines (their own lines: no signals or occupancy on ours)
        if (game.extraAi?.length && richWorldOn()) {
          // FB8: the express appears behind on the main once the player's whole train is on the slow line
          if (game.slowLine) spawnExpress(game.slowLine, game.extraAi[EXTRA_TRAFFIC.length], train.routeDistance, train.routeDistance - formation.totalLength, game.journey.elapsed);
          if (game.haltLoop?.overtake) spawnLoopExpress(game.haltLoop, game.extraAi[EXTRA_TRAFFIC.length], { front: train.routeDistance, rear: train.routeDistance - formation.totalLength, dwelling: game.journey.state === JOURNEY_STATE.DWELL, t: game.journey.elapsed }); // FB10
          AI_OPTS.follow = false;
          AI_OPTS.dwellAt = null; // their lines differ: never hold one for another (FB3 follows only on the down main)
          stepAiTrains(game.extraAi, dt, game.journey.elapsed, AI_OPTS);
        }
        if (train.hitBufferStop && speedBefore > 0.5) showToast('End of the line — the train hit the buffer stop');
      });
      // Interpolate between the last two physics states for silky motion
      // even when the display refresh rate isn't exactly 60 Hz.
      game.renderDistance = train.previousRouteDistance + (train.routeDistance - train.previousRouteDistance) * alpha;
      // halts: arrival, the guard's right-away, missed stops
      const events = game.journey.events;
      // FB2: actual times for the timetable card (seconds played; row 0 = origin, row k = stop k − 1)
      const tt = game.timetable;
      const played = game.railClock?.played ?? 0;
      if (tt && tt.actual.depart[0] == null && game.journey.state !== JOURNEY_STATE.READY) tt.actual.depart[0] = played;
      while (events.length) {
        const ev = events.shift();
        const stops = stopsOf(JOURNEY);
        const i = game.journey.stopIndex;
        const st = ev === 'arrived' ? stops[i] : stops[Math.max(0, i - 1)];
        let note = '';
        if (tt) {
          if (ev === 'arrived') {
            tt.actual.arrive[i + 1] = played;
            // GR 4.02 (with the railway clock on, passenger trains only): an early train waits for its booked departure
            const booked = tt.rows[i + 1]?.depart;
            if (game.settings.clockDisplay === 'time' && consistFor(game.settings.coachLivery).passenger !== false && booked != null) {
              const before = game.journey.dwellTimer;
              game.journey.dwellTimer = dwellToBooked(before, booked, played);
              if (game.journey.dwellTimer > before + 5) note = ` · early: right-away at ${formatRailClock(game.railClock.start + booked)}`;
            }
          } else if (ev === 'rightAway' || ev === 'early') tt.actual.depart[i] = played;
          else if (ev === 'missed') tt.actual.missed[i] = true;
        }
        if (ev === 'rightAway') {
          audioEngine.playGuardWhistle(game.cameraMode === 'cab' ? 0.45 : 0.8);
          r.depart = { at: game.journey.elapsed, s: train.routeDistance };
          game.stats.guardSignals++;
          sceneRefs.guardSignal = { s: train.routeDistance - formation.totalLength, until: performance.now() + 14000 };
        }
        if (ev === 'arrived') audioEngine.playClick('switch');
        showToast(JOURNEY_TOASTS[ev](st, stops[i]) + note, note ? 5000 : 3200);
      }
      // only the driver-school lesson reads the next signal (copying it is ~20 fields per frame)
      sceneRefs.nextSignal = game.lesson && game.signalling ? nextSignal(game.signalling, train.routeDistance) : null;
      if (game.lesson && game.signalling) game.lesson.passed = game.signalling.passed;
      // driver school: advance the lesson when its step condition holds
      if (game.lesson && !game.lesson.done) {
        const step = updateLesson(game.lesson, { train, journey: game.journey, signal: sceneRefs.nextSignal ?? null }, delta);
        if (step) {
          audioEngine.playClick('lever');
          if (step === 'done') {
            markLessonDone(game.lesson.id);
            showToast(`Lesson complete: ${lessonById(game.lesson.id).title}`, 4000);
          }
          publish();
        }
      }
      if (game.journey.state === JOURNEY_STATE.COMPLETED) {
        if (tt && tt.actual.arrive[tt.rows.length - 1] == null) tt.actual.arrive[tt.rows.length - 1] = played;
        completeJourney();
      }
    } else {
      game.renderDistance = train.routeDistance;
    }

    let passingAiTrain = false;
    if (game.aiTrains) {
      for (const tr of game.aiTrains) {
        if (tr.state !== 'running') continue;
        const rel = tr.front - train.routeDistance;
        // close pass: the opposing train's nose goes by the cab — pressure thump + a jolt
        if (tr.lastRel !== undefined && tr.lastRel > 0 && rel <= 0) {
          const closing = tr.speed + train.speedMps;
          if (closing > 8 && !tr.standing) {
            const k = Math.min(1, closing / 45);
            audioEngine.playThump(game.cameraMode === 'interior' ? 0.45 * k : k);
            sceneRefs.shake = Math.max(sceneRefs.shake ?? 0, k);
          }
        }
        tr.lastRel = rel;
        // FB4: a meet train standing or just pulling out is no pass-by
        if (rel > -tr.length - 30 && rel < 70 && !(tr.meet && tr.speed < 8)) {
          passingAiTrain = true;
          if (!tr.hornSounded && rel > -10 && rel < 40) {
            tr.hornSounded = true;
            audioEngine.playAiHorn();
          }
        }
      }
    }

    const front = train.routeDistance;
    if (game.screen === 'playing') {
      r.playing += delta;
      // the guard's "right away" whistle from the rear, shortly after the start
      if (!r.whistled && r.playing > 2.5) {
        r.whistled = true;
        audioEngine.playGuardWhistle(game.cameraMode === 'cab' ? 0.45 : 0.8);
        r.depart = { at: game.journey.elapsed, s: front };
        game.stats.guardSignals++;
        sceneRefs.guardSignal = { s: front - formation.totalLength, until: performance.now() + 14000 };
      }
      // village children shouting as the train goes by
      for (const ks of KID_SPOTS) {
        if (!r.kids.has(ks) && Math.abs(front - ks) < 1500) audioEngine.loadOnDemand('kids'); // fetch the shouts well before the first group (once)
        if (!r.kids.has(ks) && train.speedMps > 4 && Math.abs(front - 30 - ks) < 25) {
          r.kids.add(ks);
          audioEngine.playKids(game.cameraMode === 'interior' && consistFor(game.settings.coachLivery).type !== 'icf' ? 0.25 : 0.8);
        }
      }
    }

    // nearest level crossing (its bell rings while its gates are closing/closed)
    let lcBell = false;
    let lcDistance = Infinity;
    for (const lc of sceneRefs.lcState ?? EMPTY) {
      const d = Math.abs(front - lc.s);
      if (d < lcDistance) {
        lcDistance = d;
        lcBell = lc.closing;
      }
    }
    const k = Math.abs(route.curvatureAt(front - 60));
    // tunnels: the train's own sound (enclosure) and the light level of on-train views
    const d = Math.min(delta, 0.1);
    const inT = tunnelAt(front - 30) ? 1 : 0;
    t.tunnelTrain += (inT - t.tunnelTrain) * Math.min(1, d * 3);
    const vs = viewpointS(game.renderDistance);
    const camIn = vs !== null && tunnelAt(vs, -6) ? 1 : 0;
    t.tunnelCam += (camIn - t.tunnelCam) * Math.min(1, d * 2.5);
    sceneRefs.tunnelDark = t.tunnelCam;
    t.waterT -= delta;
    if (t.waterT <= 0) {
      t.waterT = 0.5;
      t.water = waterProximity(front);
    }
    if (LOCOMOTIVES[game.settings.locomotive]?.sound === 'diesel') {
      game.diesel ??= createDiesel();
      DIESEL_INPUT.lever = train.throttle;
      DIESEL_INPUT.cut = train.tractionCut;
      DIESEL_INPUT.inGear = train.direction !== DIRECTION.NEUTRAL;
      if (game.screen === 'playing') stepDiesel(game.diesel, DIESEL_INPUT, Math.min(delta, 0.1));
    } else game.diesel = null;
    const nearSt = nearestStation(front);
    const consist = consistFor(game.settings.coachLivery);
    const a = AUDIO_ENV; // same object every frame (the engine reads it only during the call)
    a.route = route;
    a.camera = state.camera;
    a.stationProximity = stationProximity(front);
    a.stationProximityAt = stationProximity; // evaluated at the listener's position by the engine
    a.roadProximityAt = roadProximity;
    a.stationBusy = nearSt?.sound === 'city' || nearSt === STATIONS[0];
    a.enclosure = game.cameraMode === 'orbit' || game.cameraMode === 'trackside' || game.cameraMode === 'bird' ? t.tunnelTrain * 0.5 : t.tunnelTrain;
    a.onBridge = !!bridgeAt(front - 40);
    a.water = t.water;
    a.roadProximity = roadProximity(front);
    a.lcBell = lcBell;
    a.diesel = game.diesel; // engine speed, load and turbo of a diesel loco, else null
    a.lcDistance = lcDistance;
    a.passingAiTrain = passingAiTrain;
    a.aiTrains = game.aiTrains;
    a.extraAi = richWorldOn() ? game.extraAi : null; // MT2: trains on the extra running lines
    a.cameraMode = game.cameraMode;
    a.playerLat = playerOffsetAt(game.renderDistance); // MT4: the train's own track, off the main in a loop
    a.pathJoints = game.pathJoints?.length ? game.pathJoints : null; // MT4/FB7: the crossovers' turnouts, only on runs that use them
    a.listenerHintS = game.cameraMode === 'drone' && game.drone.ready ? game.drone.s : null; // the drone can be km from the train
    a.coachType = consist.type;
    a.coachCount = rakeCount(game.settings.coachLivery, game.settings); // the player's chosen rake length (no allocation per frame)
    a.coachIndex = sceneRefs.coachIndex ?? 1; // the vehicle the coach view sits in
    a.coachEyeX = sceneRefs.coachEye?.eye[0] ?? 0;
    a.curveRadius = k > 0 ? 1 / k : Infinity;
    a.env = envState;
    a.ambienceMode = game.settings.ambience;
    a.hornChoice = hornChoice(game.settings);
    a.announce = announceContext(front, nearSt, consist.passenger === false);
    audioEngine.update(train, game.input, MAX_SPEED_MPS, a);

    // FPS counter (cheap)
    t.fpsFrames++;
    t.fpsTime += delta;
    if (t.fpsTime >= 0.5) {
      game.fps = Math.round(t.fpsFrames / t.fpsTime);
      t.fpsFrames = 0;
      t.fpsTime = 0;
    }

    // HUD snapshot ~10×/s, only while driving. Every other screen changes only
    // through actions that publish themselves (setScreen, updateSettings,
    // showToast, setLocoModelAvailable…); publishing there just re-rendered the
    // title screen 10×/s. (Paused/completed screens draw on demand: no frames.)
    if (game.screen === 'playing') {
      t.hud += delta;
      if (t.hud >= HUD_INTERVAL) {
        t.hud = 0;
        publish();
      }
    } else t.hud = 0;

    // Compile every shader now (behind the loading screen), including objects
    // that are culled or far down the line, so nothing hitches when it first
    // comes into view mid-journey. Runs before the chunk culling hides them.
    // Then upload every buffer and texture too (uploadScene), once per route
    // world / WebGL context: this component remounts with both.
    if (t.frames === 0) {
      try {
        state.gl.compile(state.scene, state.camera);
      } catch {
        /* older three.js: shaders compile lazily instead */
      }
      try {
        uploadScene(state.gl, state.scene, state.camera);
      } catch {
        /* uploads then happen lazily, as before */
      }
    }
    // Leave the loading screen only once the new world runs smoothly with no model still
    // loading (state/loadSettle.js), so its last hitches never show as a stutter.
    if (++t.frames >= 3 && game.screen === 'loading' && settleStep(t.settle, delta, pendingLoads())) sceneReady();
  }, -3);

  return null;
}
