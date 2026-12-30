// The heartbeat of the game. Runs FIRST every frame (priority -3):
//   1. advance the train physics in fixed 1/60 s steps
//   2. update journey rules (stop zone, completion)
//   3. compute a smoothed "render distance" for drawing
//   4. feed the audio engine
//   5. publish a HUD snapshot ~10 times per second while driving (not every frame)
import { useFrame } from '@react-three/fiber';
import { Vector4 } from 'three';
import { useEffect, useMemo, useRef } from 'react';
import { game, publish, completeJourney, sceneReady, showToast, route, currentSpeedLimit, formation, journeyCfg } from './state/gameStore.js';
import { createSettle, settleStep, pendingLoads, trackLoad } from './state/loadSettle.js';
import { projectToRoute } from './components/Cameras/drone.js';
import { updateRunStats } from './simulation/runStats.js';
import { updateSignalling, nextSignal, nextStopSignalAfter } from './simulation/signalling.js';
import { updateIncidents, incidentInputs, startCautiousRun } from './simulation/incidents.js';
import { createHornReader, updateHornReader, hasLongBlast } from './simulation/hornCodes.js';
import { failJourney, emergencyBrake } from './state/gameStore.js';
import { difficultyFor } from './config/gameConfig.js';
import { updateLesson, lessonById } from './simulation/driverSchool.js';
import { markLessonDone } from './state/gameStore.js';
import { stepTrain, createFixedStepper, maxTractiveEffort, adhesionMu, applyEmergency, DIRECTION } from './simulation/trainSimulation.js';
import { createDiesel, stepDiesel } from './simulation/dieselEngine.js';
import { WELCOME_CODES } from './audio/announcementClips.js';
import { updateKavach } from './simulation/kavach.js';
import { updateVcd } from './simulation/vcd.js';
import { kavachActive, richWorldOn } from './state/gameStore.js';
import { updateJourney, JOURNEY_STATE, stopsOf } from './simulation/journeyManager.js';
import { boardingState } from './simulation/boarding.js';
import { TRAIN, JOURNEY, FIXED_TIMESTEP, MAX_FRAME_DELTA, STATIONS, SPEED_LIMITS, ROAD, ROUTE, LOCOMOTIVES, consistFor, rakeCount } from './config/gameConfig.js';
import { tunnelAt, bridgeAt } from './routes/activeRoute.js';
import { terrain } from './world/terrain.js';
import { sceneRefs } from './state/sceneRefs.js';
import { envState } from './world/environment.js';
import { weatherAt, weatherNews, viewHidden } from './simulation/weatherTimeline.js';
import { KID_SPOTS } from './components/People/Crowds.jsx';
import { stepAiTrains, mainSpan } from './simulation/aiTraffic.js';
import { stepTurnouts, stepDispatch, nearestTurnout, activeOffsetAt, syncLoopLimits } from './simulation/turnouts.js';
import { audioEngine } from './audio/audioEngine.js';
import { origin as originStation, destination as destinationStation } from './state/gameStore.js';

const HUD_INTERVAL = 0.1;

const ANNOUNCE_CTX = {};
const WELCOMES = new Set(WELCOME_CODES);
const DIESEL_INPUT = { lever: 0, cut: false, inGear: true };

/** Situation fed to the Hindi station announcer (309 pre-recorded clips). */
function announceContext(front, stn, freight) {
  if (game.settings.ambience === 'off' || !game.settings.spokenAnnouncements || !stn) return null;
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
  const lat = game.turnouts?.activeCount ? activeOffsetAt(game.turnouts, game.train.routeDistance) : 0;
  if (!list || Math.abs(lat) < 0.5) return list;
  // standing on a loop: the platform edges as seen from that track (nearest edge first)
  if (loopPlatforms.src !== list || Math.abs(loopPlatforms.lat - lat) > 0.05) {
    loopPlatforms.src = list;
    loopPlatforms.lat = lat;
    loopPlatforms.list = list.map((p) => ({ ...p, lat: (p.lat ?? []).map((e) => e - lat).sort((a, b) => Math.abs(a) - Math.abs(b)) }));
  }
  return loopPlatforms.list;
}
const loopPlatforms = { src: null, lat: 0, list: null };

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
const SIGNAL_CTX = { front: 0, speed: 0, dt: 0, stopIndex: 0, rightAway: null, dwellDone: false, aiSpans: AI_SPANS, aheadSpans: AHEAD_SPANS };
const INCIDENT_CTX = { front: 0, rear: 0, speed: 0, dt: 0, hornCode: null, waitingAtFailed: false };
const LESSON_CTX = { train: null, journey: null, signal: null };
const LESSON_SIGNAL = {}; // a copy of the next signal, kept for the lesson's checks

/** Copy every field of src into dst (both objects are reused; nothing is allocated). */
function copyFields(dst, src) {
  for (const key in src) dst[key] = src[key];
  return dst;
}
const AI_OPTS = { limits: null, playerFront: 0 };
const EMPTY = [];
const AUDIO_ENV = {};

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
      if (sig.s > front && sig.aspect === 'red' && !sig.authorised && sig.s - front < RED_AHEAD.distance) {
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
    const night = game.settings.timeOfDay === 'night';
    showToast(`Waited ${night ? '2 minutes (night)' : '1 minute'} at ${ev.signal.name}. GR 9.02: whistle '-----' (hold H ~3 s), then proceed with great caution to the next stop signal.`, 6000);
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
    runState = { resetVersion: version, horn: createHornReader(), depart: null, playing: 0, whistled: false, kids: new Set(), announced: new Set() };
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

const JUMP_VEIL_MAX_MS = 4000;
const _projP = {};

function warmupResidentWindow(gl, scene, camera, compile = true) {
  if (compile) {
    try {
      gl.compile(scene, camera);
    } catch {
      /* older three.js: shaders compile lazily instead */
    }
  }
  try {
    uploadScene(gl, scene, camera);
  } catch {
    /* uploads then happen lazily, as before */
  }
  try {
    sceneRefs.postFxWarmup?.();
  } catch {
    /* PostFX warms on first render frame if warmup throws */
  }
}

export default function SimulationDriver() {
  const stepper = useMemo(() => createFixedStepper(FIXED_TIMESTEP, MAX_FRAME_DELTA), []);
  // per mount (frame counters, smoothing); the run's own progress is in runFor()
  const timers = useRef({ hud: 0, fpsTime: 0, fpsFrames: 0, frames: 0, settle: createSettle(), resetVersion: game.resetVersion, water: 0, waterT: 0, tunnelCam: 0, tunnelTrain: 0 });
  const streamRef = useRef({
    warmedGen: -1,
    compiledGen: -1,
    lastS: null,
    camX: 0,
    camZ: 0,
    camS: null,
    veilResolve: null,
    veilTimer: null,
  });

  const closeJumpVeil = () => {
    const st = streamRef.current;
    if (st.veilTimer) {
      clearTimeout(st.veilTimer);
      st.veilTimer = null;
    }
    if (st.veilResolve) {
      const res = st.veilResolve;
      st.veilResolve = null;
      res();
    }
    sceneRefs.setJumpVeil?.(false);
  };

  const openJumpVeil = () => {
    const st = streamRef.current;
    sceneRefs.setJumpVeil?.(true);
    if (st.veilResolve) return;
    trackLoad(
      new Promise((resolve) => {
        st.veilResolve = resolve;
        st.veilTimer = setTimeout(() => {
          closeJumpVeil();
        }, JUMP_VEIL_MAX_MS);
      }),
    );
  };

  useEffect(() => {
    const projectCam = (cx, cz, sGuess) => {
      const st = streamRef.current;
      let guess = sGuess;
      if (guess == null) {
        if (!sceneRefs.debugCam && (game.screen === 'title' || game.screen === 'loading' || ['cab', 'interior', 'door', 'rear', 'chase', 'orbit'].includes(game.cameraMode))) {
          guess = game.renderDistance;
        } else if (!sceneRefs.debugCam && game.cameraMode === 'drone' && game.drone.ready) {
          guess = game.drone.s;
        } else if (st.camS !== null && Math.hypot(cx - st.camX, cz - st.camZ) < 150) {
          guess = st.camS;
        } else {
          // Coarse 250 m scan followed by local 50 m refinement around the winner.
          let best = 0;
          let bestD = Infinity;
          for (let s = 0; s <= route.length; s += 250) {
            route.sample(s, _projP);
            const d = (_projP.x - cx) * (_projP.x - cx) + (_projP.z - cz) * (_projP.z - cz);
            if (d < bestD) {
              bestD = d;
              best = s;
            }
          }
          const lo = Math.max(0, best - 250);
          const hi = Math.min(route.length, best + 250);
          for (let s = lo; s <= hi; s += 50) {
            route.sample(s, _projP);
            const d = (_projP.x - cx) * (_projP.x - cx) + (_projP.z - cz) * (_projP.z - cz);
            if (d < bestD) {
              bestD = d;
              best = s;
            }
          }
          guess = best;
        }
      }
      const res = projectToRoute(route, cx, cz, guess, _projP);
      st.camX = cx;
      st.camZ = cz;
      st.camS = res.s;
      return res;
    };
    sceneRefs.projectToRoute = projectCam;
    return () => {
      closeJumpVeil();
      if (sceneRefs.projectToRoute === projectCam) sceneRefs.projectToRoute = null;
      sceneRefs.cameraS = null;
    };
  }, []);

  useFrame((state, delta) => {
    const t = timers.current;
    if (t.resetVersion !== game.resetVersion) {
      t.resetVersion = game.resetVersion;
      stepper.reset();
    }
    const r = runFor(game.resetVersion);

    const train = game.train;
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
        env.targetSpeedMode = game.settings.drivingMode !== 'manual';
        stepTrain(train, game.input, dt, game.trainCfg, env);
        updateJourney(game.journey, train, dt, journeyCfg, currentSpeedLimit(train));
        // L4 boarding: doors and passengers at a halt (Train.jsx draws the doors and walkers from it)
        game.boarding = boardingState(game.journey, journeyCfg, platformsOf);
        updateRunStats(game.stats, train, dt);
        // horn codes (IRFCA notation) and the incidents that listen for them
        const hornCode = updateHornReader(r.horn, game.input.horn, dt);
        const fs = game.incidents?.failedSignal;
        const waitingAtFailed = !!fs && !fs.passed && fs.s - train.routeDistance > 0 && fs.s - train.routeDistance < 450 && train.speedMps < 0.5;
        const ic = INCIDENT_CTX;
        ic.front = train.routeDistance;
        ic.rear = train.routeDistance - formation.totalLength;
        ic.speed = train.speedMps;
        ic.dt = dt;
        ic.hornCode = hornCode;
        ic.waitingAtFailed = waitingAtFailed;
        for (const ev of updateIncidents(game.incidents, ic)) handleIncidentEvent(ev);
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
          for (const ai of game.aiTrains ?? EMPTY) {
            if (ai.state === 'waiting') continue;
            const span = (SPAN_POOL[n] ??= [0, 0]);
            span[0] = ai.front;
            span[1] = ai.front + ai.length;
            AI_SPANS[n++] = span;
          }
          // MT2/MT3: the parts of extra-line trains still on a main line (Rich scenery only; drawn only then)
          let m = 0;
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
          AI_SPANS.length = n;
          AHEAD_SPANS.length = m;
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
        }
        if (game.turnouts) {
          const rTurn = runFor(game.resetVersion);
          rTurn.dispatchTimer = (rTurn.dispatchTimer ?? 0) + dt;
          if (game.turnouts.animating || game.turnouts.activeCount || rTurn.dispatchTimer >= 0.5) {
            const pRear = train.routeDistance - (formation.totalLength ?? 200);
            const pSpan = (SPAN_POOL[AI_SPANS.length] ??= [0, 0]);
            pSpan[0] = pRear;
            pSpan[1] = train.routeDistance;
            AI_SPANS.push(pSpan);
            if (game.turnouts.animating) stepTurnouts(game.turnouts, dt, AI_SPANS);
            if (rTurn.dispatchTimer >= 0.5) {
              rTurn.dispatchTimer = 0;
              const disp = stepDispatch(game.turnouts, game.signalling, game.aiTrains, train.routeDistance, pRear, AI_SPANS, game.journey.elapsed);
              // 30 km/h over the points of a station loop (web reception.js figure)
              const limits = syncLoopLimits(game.turnouts, game.runLimits ?? SPEED_LIMITS, disp.changed, train.routeDistance);
              if (limits) {
                game.runLimits = limits;
                game.runLimitsVersion = (game.runLimitsVersion ?? 0) + 1;
                if (limits.some((l) => l.loop && l.from > train.routeDistance)) showToast('Points set for the loop line · 30 km/h over the turnout', 4500);
              }
              for (const d of disp.changed) {
                audioEngine.playPointMotor(d.sStart - train.routeDistance);
              }
              if (disp.expressHoldStarted) showToast('Express train priority — hold at red signal for overtaking express', 4500);
              if (disp.expressCleared) showToast('Express passed — signal cleared to proceed', 3000);
            }
            AI_SPANS.pop();
          }
        }
        if (game.aiTrains) {
          AI_OPTS.limits = SPEED_LIMITS;
          AI_OPTS.playerFront = train.routeDistance;
          AI_OPTS.playerLength = formation.totalLength ?? 0;
          AI_OPTS.playerOnMain = !(game.turnouts?.activeCount && Math.abs(activeOffsetAt(game.turnouts, train.routeDistance)) > 1.5);
          stepAiTrains(game.aiTrains, dt, game.journey.elapsed, AI_OPTS);
        }
        // MT2: trains on the extra running lines (their own lines: no signals or occupancy on ours)
        if (game.extraAi?.length && richWorldOn()) stepAiTrains(game.extraAi, dt, game.journey.elapsed, AI_OPTS);
        if (train.hitBufferStop && speedBefore > 0.5) showToast('End of the line — the train hit the buffer stop');
      });
      // Interpolate between the last two physics states for silky motion
      // even when the display refresh rate isn't exactly 60 Hz.
      game.renderDistance = train.previousRouteDistance + (train.routeDistance - train.previousRouteDistance) * alpha;
      // halts: arrival, the guard's right-away, missed stops
      const events = game.journey.events;
      while (events.length) {
        const ev = events.shift();
        const stops = stopsOf(JOURNEY);
        const i = game.journey.stopIndex;
        const st = ev === 'arrived' ? stops[i] : stops[Math.max(0, i - 1)];
        if (ev === 'rightAway') {
          audioEngine.playGuardWhistle(game.cameraMode === 'cab' ? 0.45 : 0.8);
          r.depart = { at: game.journey.elapsed, s: train.routeDistance };
          game.stats.guardSignals++;
          sceneRefs.guardSignal = { s: train.routeDistance - formation.totalLength, until: performance.now() + 14000 };
        }
        if (ev === 'arrived') audioEngine.playClick('switch');
        showToast(JOURNEY_TOASTS[ev](st, stops[i]), 3200);
      }
      // only the driver-school lesson reads the next signal (copying it is ~20 fields per frame)
      // nextSignal() returns a shared object, so the lesson keeps its own copy
      const ahead = game.lesson && game.signalling ? nextSignal(game.signalling, train.routeDistance) : null;
      sceneRefs.nextSignal = ahead ? copyFields(LESSON_SIGNAL, ahead) : null;
      if (game.lesson && game.signalling) game.lesson.passed = game.signalling.passed;
      // driver school: advance the lesson when its step condition holds
      if (game.lesson && !game.lesson.done) {
        const lc = LESSON_CTX;
        lc.train = train;
        lc.journey = game.journey;
        lc.signal = sceneRefs.nextSignal;
        const step = updateLesson(game.lesson, lc, delta);
        if (step) {
          audioEngine.playClick('lever');
          if (step === 'done') {
            markLessonDone(game.lesson.id);
            showToast(`Lesson complete: ${lessonById(game.lesson.id).title}`, 4000);
          }
          publish();
        }
      }
      if (game.journey.state === JOURNEY_STATE.COMPLETED) completeJourney();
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
          if (closing > 8) {
            const k = Math.min(1, closing / 45);
            audioEngine.playThump(game.cameraMode === 'interior' ? 0.45 * k : k);
            sceneRefs.shake = Math.max(sceneRefs.shake ?? 0, k);
          }
        }
        tr.lastRel = rel;
        if (rel > -tr.length - 30 && rel < 70) {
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
      // Hindi clip announcer handles station arrivals when enabled (fallback to Web Speech only when clips are absent)
      if (r.lastReset !== game.resetVersion) {
        r.lastReset = game.resetVersion;
        audioEngine.resetAnnouncements();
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
    a.lcDistance = lcDistance;
    a.passingAiTrain = passingAiTrain;
    a.aiTrains = game.aiTrains;
    a.extraAi = richWorldOn() ? game.extraAi : null; // MT2: trains on the extra running lines
    a.cameraMode = game.cameraMode;
    a.playerLat = activeOffsetAt(game.turnouts, game.renderDistance); // the train's own track, off the main in a loop
    a.listenerHintS = game.cameraMode === 'drone' && game.drone.ready ? game.drone.s : null; // the drone can be km from the train
    a.coachType = consist.type;
    a.coachCount = rakeCount(game.settings.coachLivery, game.settings); // the player's chosen rake length (no allocation per frame)
    a.coachIndex = sceneRefs.coachIndex ?? 1; // the vehicle the coach view sits in
    a.coachEyeX = sceneRefs.coachEye?.eye[0] ?? 0;
    a.curveRadius = k > 0 ? 1 / k : Infinity;
    const activeTurn = game.turnouts ? nearestTurnout(game.turnouts, front, 18) : null;
    const turnoutRun = runFor(game.resetVersion);
    a.onActiveTurnout = activeTurn?.state === 'reverse';
    if (a.onActiveTurnout && activeTurn.id !== turnoutRun.lastTurnoutAudioId && Math.abs(train.speedMps) > 1) {
      turnoutRun.lastTurnoutAudioId = activeTurn.id;
      audioEngine.playTurnoutImpact(Math.abs(train.speedMps));
    } else if (!activeTurn) {
      turnoutRun.lastTurnoutAudioId = null;
    }
    if (LOCOMOTIVES[game.settings.locomotive]?.sound === 'diesel') {
      game.diesel ??= createDiesel();
      DIESEL_INPUT.lever = train.throttle;
      DIESEL_INPUT.cut = train.tractionCut;
      DIESEL_INPUT.inGear = train.direction !== DIRECTION.NEUTRAL;
      if (game.screen === 'playing') stepDiesel(game.diesel, DIESEL_INPUT, Math.min(delta, 0.1));
    } else game.diesel = null;
    a.diesel = game.diesel;
    a.pathJoints = game.reception?.joints ?? null;
    a.announce = announceContext(front, nearSt, consist.passenger === false);
    a.env = envState;
    a.ambienceMode = game.settings.ambience;
    a.spokenAnnouncements = !!game.settings.spokenAnnouncements;
    a.hornChoice = hornChoice(game.settings);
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
  }, -3);

  // Streaming tick + windowed warm-up + jump veil at priority -0.5 (runs right after Train -2 and CameraRig -1,
  // before priority-0 scene components pack/cull and before PostFX +1).
  useFrame((state, delta) => {
    const t = timers.current;
    const st = streamRef.current;
    const pos = state.camera.position;
    const camS = sceneRefs.projectToRoute ? sceneRefs.projectToRoute(pos.x, pos.z).s : game.renderDistance;
    sceneRefs.cameraS = camS;

    const wg = sceneRefs.worldGen;
    const tickRes = wg ? wg.tick(camS) : { jumped: false, initialReady: true, generation: 0 };
    const jumped = tickRes.jumped || (st.lastS !== null && Math.abs(camS - st.lastS) > 150);
    st.lastS = camS;

    // Compile shaders once per route generation and run windowed uploadScene on resident initial cells.
    if (tickRes.initialReady && st.warmedGen !== tickRes.generation) {
      const shouldCompile = st.compiledGen !== tickRes.generation;
      st.compiledGen = tickRes.generation;
      st.warmedGen = tickRes.generation;
      warmupResidentWindow(state.gl, state.scene, state.camera, shouldCompile);
    }

    // Jump veil for > 150 m teleports / camera switches / restarts outside the loading screen.
    if (game.screen !== 'loading') {
      if (jumped && !tickRes.initialReady) openJumpVeil();
      else if (st.veilResolve && tickRes.initialReady) {
        const shouldCompile = st.compiledGen !== tickRes.generation;
        st.compiledGen = tickRes.generation;
        warmupResidentWindow(state.gl, state.scene, state.camera, shouldCompile);
        closeJumpVeil();
      }
    } else if (st.veilResolve) {
      closeJumpVeil();
    }

    // Leave the loading screen only once the initial streaming window is resident & warmed up
    // AND no model load is still in flight (state/loadSettle.js).
    const worldReady = tickRes.initialReady && st.warmedGen === tickRes.generation;
    if (++t.frames >= 3 && game.screen === 'loading') {
      if (settleStep(t.settle, delta, pendingLoads() + (worldReady ? 0 : 1))) sceneReady();
    }
  }, -0.5);

  return null;
}
