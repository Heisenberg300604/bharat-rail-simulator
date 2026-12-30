// A tiny game store without extra libraries.
//
// `game` is a plain mutable object. The 3D frame loop reads and writes it
// directly every frame (fast, no React re-renders). React UI components read an
// immutable *snapshot* that we publish only when needed — ~10×/s for the HUD,
// immediately for menu/screen changes.
import { useSyncExternalStore } from 'react';
import { JOURNEY, FORMATION, COACH_TYPES, AI_TRAINS, EXTRA_TRAFFIC, STATIONS, QUALITY_PRESETS, SPEED_LIMITS, LOCOMOTIVES, CONSISTS, ROUTE, DIFFICULTY, consistFor, playerConsist, hasSaloon, hasCoachSeats, COACH_SEATS, RAKE_MIXES, trainConfigFor, difficultyFor, locoLength, firstCoachGap, pairTrain } from '../config/gameConfig.js';
import { createRunStats, summarizeRunStats } from '../simulation/runStats.js';
import { createRecords } from './records.js';
import { createTrips, timeOfDayAt } from '../network/trip.js';
import { createLessonState, lessonById } from '../simulation/driverSchool.js';
import { createSignalling, nextSignal as findNextSignal } from '../simulation/signalling.js';
import { createKavach } from '../simulation/kavach.js';
import { planIncidents, createIncidentState, runSpeedLimits, incidentLimitAt, summarizeIncidents, INCIDENT_MODES } from '../simulation/incidents.js';
import { failSignal } from '../simulation/signalling.js';
import { tunnelAt, bridgeAt, route as routeGeometry } from '../routes/activeRoute.js';
import { terrain } from '../world/terrain.js';
import { createVcd, vcdSecondsLeft } from '../simulation/vcd.js';
import { computeFormation } from '../simulation/routeMath.js';
import { setActiveRoute, routeId as activeRouteId } from '../routes/activeRoute.js';
import { isRouteId, DEFAULT_ROUTE_ID } from '../routes/index.js';
import { createAiTrains } from '../simulation/aiTraffic.js';
import { planReception, receptionOffset, receptionLimit, crossoverAvoid, crossoverJoints } from '../simulation/reception.js';
import { playerPath, lines as trackLines } from '../world/trackLayout.js';
import { yardTrackSpans } from '../routes/buildRoute.js';
import { DOWN_LINE_OFFSET } from '../routes/stationLayouts.js';
import { createDrone, nextDroneMode, DRONE_MODE_LABELS } from '../components/Cameras/drone.js';
import {
  createTrainState,
  trainMass,
  cycleDirection as simCycleDirection,
  applyEmergency,
  DIRECTION_LABEL,
  brakeHandleLabel,
  estimateStoppingDistance,
  speedLimitFor,
  nextSpeedLimit,
} from '../simulation/trainSimulation.js';
import {
  createJourney,
  journeyHint,
  journeyProgress,
  remainingDistance,
  currentStop,
  JOURNEY_STATE,
} from '../simulation/journeyManager.js';
import { audioEngine } from '../audio/audioEngine.js';
import { interiorFor } from './interiorDefault.js';
import { detectQuality } from './detectQuality.js';
import { TIME_OF_DAY, WEATHER } from '../world/environment.js';
import { createWeatherTimeline, weatherAt, climateFor } from '../simulation/weatherTimeline.js';

// The route geometry (live binding: changes with the selected route)
export { route } from '../routes/activeRoute.js';
/** Length/offsets of the player's train for a consist (passenger rake or freight). */
function formationFor(consistId, locoId = 'wap7', settings = {}) {
  const c = playerConsist({ ...settings, coachLivery: consistId });
  const ct = COACH_TYPES[c.type] ?? COACH_TYPES.lhb;
  const f = computeFormation({ locomotive: { ...FORMATION.locomotive, length: locoLength(locoId) }, coach: ct, coachCount: c.count, couplingGap: ct.gap ?? FORMATION.couplingGap });
  // goods trains end with a brake van (the guard's van)
  if (c.brakeVan) f.totalLength += (ct.gap ?? FORMATION.couplingGap) + COACH_TYPES[c.brakeVan].length;
  // trainsets (Vande Bharat) end with a second driving car
  if (c.rearCab) f.totalLength += firstCoachGap(c.rearCab, c.type) + locoLength(c.rearCab);
  return f;
}
export let formation = formationFor('red');
// live bindings, refreshed when the route changes
export let origin = STATIONS.find((s) => s.id === JOURNEY.originId);
export let destination = STATIONS.find((s) => s.id === JOURNEY.destinationId);
function refreshEnds() {
  origin = STATIONS.find((s) => s.id === JOURNEY.originId);
  destination = STATIONS.find((s) => s.id === JOURNEY.destinationId);
}

/**
 * The journey rules actually in force: the route's journey with the stop
 * zone of the chosen difficulty (live binding — read it, don't cache it).
 */
export let journeyCfg = JOURNEY;
function refreshJourneyCfg(difficultyId) {
  const half = difficultyFor(difficultyId).stopZoneHalf;
  journeyCfg = half ? { ...JOURNEY, stopZoneHalfLength: half, stops: JOURNEY.stops.map((st) => ({ ...st, halfLength: half })) } : JOURNEY;
}

/** Is Kavach active? The player's setting ('on' | 'off'), or the difficulty's default ('auto'). */
export function kavachActive(settings = game.settings) {
  if (settings.kavach === 'on') return true;
  if (settings.kavach === 'off') return false;
  return difficultyFor(settings.difficulty).kavach;
}

export const records = createRecords();
/** Bharat Network trip in progress (localStorage brs-network). */
export const trips = createTrips();

function lengthOfAiTrain(def) {
  const ct = COACH_TYPES[def.type] || COACH_TYPES.lhb;
  const van = def.type === 'boxn' ? (ct.gap ?? 0.5) + COACH_TYPES.bvzi.length : 0;
  return locoLength(def.loco ?? 'wap7') + def.coaches * (ct.length + (ct.gap ?? 0.5)) + van;
}

export function initAiTrains() {
  return createAiTrains(AI_TRAINS, lengthOfAiTrain);
}
/** MT2: AI trains on the extra running lines (stepped and drawn only with Rich scenery: richWorldOn). */
export function initExtraAi() {
  return createAiTrains(EXTRA_TRAFFIC ?? [], lengthOfAiTrain);
}
/** Rich scenery is drawn (the extra lines and their trains exist): setting + preset, read per frame. */
export function richWorldOn() {
  return game.settings.scenery !== 'classic' && !QUALITY_PRESETS[game.settings.quality]?.forceClassic;
}

/**
 * Banking locomotives (e.g. two WAG-9s on the Bhor Ghat) are attached at the
 * rear of heavy trains on routes that use them: extra mass + extra push.
 */
export function bankerFor(cfg, consistId, settings = game.settings) {
  const b = ROUTE.banker;
  if (!b) return null;
  const c = playerConsist({ ...settings, coachLivery: consistId });
  const massT = cfg.loco.massT + c.count * c.massT;
  if (massT < (b.minTrainMassT ?? 0)) return null;
  const loco = { ...TRAIN_DEFAULTS(), ...(LOCOMOTIVES[b.loco]?.physics ?? {}) };
  return { ...b, label: `${b.count} × ${LOCOMOTIVES[b.loco]?.label.split(' ')[0] ?? b.loco} banker${b.count > 1 ? 's' : ''}`, massT: b.count * cfg.loco.massT, loco };
}
function TRAIN_DEFAULTS() {
  return trainConfigFor('wap7');
}
function trainCfgWithBanker(locoId, consistId, settings = game.settings) {
  const cfg = trainConfigFor(locoId, consistId);
  const b = bankerFor(cfg, consistId, settings);
  return b ? { ...cfg, bankerMassT: b.massT } : cfg;
}

function newTrain(cfg = game.trainCfg, consistId = game.settings.coachLivery, settings = game.settings) {
  const minDistance = formation.totalLength + 5; // rear of the train can't pass the route start
  return createTrainState({
    // a long rake (chosen coach count) may not fit behind the usual start: it starts just far enough ahead
    startDistance: Math.max(JOURNEY.startDistance, minDistance),
    minDistance,
    maxDistance: JOURNEY.bufferStop,
    coachCount: playerConsist({ ...settings, coachLivery: consistId }).count,
    cfg,
  });
}

function loadSettings() {
  const defaults = {
    volume: 0.8,
    muted: false,
    quality: detectQuality(),
    showFps: false,
    fov: 65,
    coachLivery: 'red',
    timeOfDay: 'noon',
    weather: 'clear',
    kavach: 'auto', // Kavach ATP: 'auto' (follows the difficulty) | 'on' | 'off'
    difficulty: 'pilot', // see DIFFICULTY in gameConfig.js; 'pilot' = the standard game
    crowd: true,
    ambience: 'occasional', // background sounds: 'occasional' | 'always' | 'off'
    locomotive: 'wap7',
    horn: 'auto', // 'auto' = the locomotive's own horns, or a horn id from horns/horns.json
    route: DEFAULT_ROUTE_ID,
    showStandIns: false, // offer locos whose licensed 3D model isn't downloaded yet (procedural stand-in body)
    incidents: 'off', // B5: 'off' | 'occasional' | 'always' (caution orders, failed signals, alarm chain)
    announcements: 'on', // recorded Hindi station announcements (audio/stationAnnouncer.js): 'on' | 'off'
    scenery: 'rich', // 'rich' (dense Indian towns, villages, trees, animals) | 'classic' (the original sparse lineside)
    people: 'real', // 'real' (LIVING_WORLD_PLAN L1: detailed near people, lamp light, walkers that avoid things) | 'classic' (the original people)
    stations: 'real', // 'real' (STATION_REALISM_PLAN: RB signage, category amenities, signature buildings, sheds, food stalls) | 'classic' (the original stations)
    ...interiorFor({}, detectQuality()), // coach + door views: interior 'model' (default: the owner's Blender coach inside) | 'classic' (the original)
    autoQuality: 'on', // 'on' | 'off': step the graphics preset down by itself when the game can't hold its frame rate (lowerQualityAuto)
    coachCount: null, // passenger rake length chosen by the player (RAKE_LIMITS); null = the consist's own (8)
    icfRake: 'mixed', // blue ICF passenger coaches (RAKE_MIXES): 'mixed' | 'sleeper' | 'ac'
    wagonCount: null, // freight wagons chosen by the player; null = the consist's own (20)
  };
  try {
    const saved = JSON.parse(localStorage.getItem('brs-settings') || '{}');
    const merged = { ...defaults, ...saved };
    if (!QUALITY_PRESETS[merged.quality]) merged.quality = 'high';
    if (!TIME_OF_DAY[merged.timeOfDay]) merged.timeOfDay = defaults.timeOfDay;
    if (!WEATHER[merged.weather]) merged.weather = defaults.weather;
    if (!LOCOMOTIVES[merged.locomotive]) merged.locomotive = defaults.locomotive;
    if (!CONSISTS[merged.coachLivery]) merged.coachLivery = defaults.coachLivery; // e.g. the retired blue LHB option
    Object.assign(merged, pairTrain(merged.locomotive, merged.coachLivery, 'loco')); // a trainset only with its own cars
    if (!isRouteId(merged.route)) merged.route = defaults.route;
    if (!DIFFICULTY[merged.difficulty]) merged.difficulty = defaults.difficulty;
    if (!['auto', 'on', 'off'].includes(merged.kavach)) merged.kavach = 'auto'; // was an unused boolean
    if (!INCIDENT_MODES.includes(merged.incidents)) merged.incidents = defaults.incidents;
    delete merged.spokenAnnouncements; // the browser-speech setting, replaced by the recordings
    if (!['on', 'off'].includes(merged.announcements)) merged.announcements = defaults.announcements;
    if (!['rich', 'classic'].includes(merged.scenery)) merged.scenery = defaults.scenery;
    if (!['real', 'classic'].includes(merged.stations)) merged.stations = defaults.stations;
    if (!['real', 'classic'].includes(merged.people)) merged.people = defaults.people;
    Object.assign(merged, interiorFor(saved, merged.quality));
    if (!['on', 'off'].includes(merged.autoQuality)) merged.autoQuality = defaults.autoQuality;
    if (!Object.hasOwn(RAKE_MIXES, merged.icfRake)) merged.icfRake = defaults.icfRake;
    for (const k of ['coachCount', 'wagonCount']) if (!Number.isInteger(merged[k])) merged[k] = null; // clamped to RAKE_LIMITS where used
    return merged;
  } catch {
    return defaults;
  }
}
// The player's own Graphics choice while the frame-rate watchdog has lowered it for this session only
let chosenQuality = null;

function saveSettings() {
  try {
    localStorage.setItem('brs-settings', JSON.stringify(chosenQuality ? { ...game.settings, quality: chosenQuality } : game.settings));
  } catch {
    /* storage unavailable (private mode) — settings just won't persist */
  }
}

const initialSettings = loadSettings();
if (setActiveRoute(initialSettings.route)) refreshEnds();
refreshJourneyCfg(initialSettings.difficulty);
const initialTrainCfg = trainCfgWithBanker(initialSettings.locomotive, initialSettings.coachLivery, initialSettings);
formation = formationFor(initialSettings.coachLivery, initialSettings.locomotive, initialSettings);

export const game = {
  // 'loading' | 'title' | 'playing' | 'paused' | 'confirmRestart' | 'completed'
  screen: 'loading',
  trainCfg: initialTrainCfg, // TRAIN + the chosen locomotive's figures
  banker: bankerFor(initialTrainCfg, initialSettings.coachLivery, initialSettings),
  train: newTrain(initialTrainCfg, initialSettings.coachLivery, initialSettings),
  journey: createJourney(),
  aiTrains: initAiTrains(),
  extraAi: initExtraAi(),
  renderDistance: JOURNEY.startDistance, // smoothed distance used for drawing
  input: { leverUp: false, leverDown: false, brakeApply: false, brakeRelease: false, horn: false, sand: false },
  kavach: createKavach(), // ATP state (simulation/kavach.js)
  vcd: createVcd(), // vigilance control device (simulation/vcd.js)
  vcdAck: false, // set by the VCD button (V); consumed by the frame loop
  cameraMode: 'cab', // CAMERA_ORDER (cab, interior, door, rear, orbit, trackside) + EXTRA_CAMERAS (drone, chase)
  drone: createDrone(), // the drone camera's state (components/Cameras/drone.js); moved by CameraRig
  coachSeat: 'window', // which place the Coach camera uses (COACH_SEATS)
  cameraPicker: false, // the camera picker panel is open
  headlight: true,
  cabLight: false, // the cab's ceiling lamp (K) — for night running
  settings: initialSettings,
  toast: null, // { text, until }
  fps: 0,
  renderScale: 1,
  resetVersion: 0, // bumps on restart so the frame loop can reset its timers
  routeId: activeRouteId,
  bests: loadBests(), // best score per route id
  locoModels: {}, // loco id → true once its GLB has loaded (Train.jsx)
  stats: createRunStats(), // energy, comfort and safety counters for the run card
  signalling: null, // live signal aspects (simulation/signalling.js), created per run
  incidents: createIncidentState(), // this run's incidents (simulation/incidents.js)
  runLimits: SPEED_LIMITS, // the route's speed limits + this run's caution order
  runRecord: null, // what the finished run changed in the personal records
  lesson: null, // driver school: { id, step, done } while a lesson is running
  pendingLesson: null, // lesson to start once the Delhi route has loaded
  pendingStart: false, // launch directly into driving once the selected Bharat Network leg finishes loading
  openDispatchOnTitle: false, // jump straight into Dispatch view when returning from Bharat Network leg pick
  routeFade: false, // the screen is fading to dark before a route switch (selectRoute)
  schoolDone: loadSchool(), // ids of completed lessons
};

function loadSchool() {
  try {
    return JSON.parse(localStorage.getItem('brs-school') || '[]');
  } catch {
    return [];
  }
}
export function markLessonDone(id) {
  if (game.schoolDone.includes(id)) return;
  game.schoolDone = [...game.schoolDone, id];
  try {
    localStorage.setItem('brs-school', JSON.stringify(game.schoolDone));
  } catch {
    /* storage unavailable */
  }
}

function loadBests() {
  try {
    return JSON.parse(localStorage.getItem('brs-best') || '{}');
  } catch {
    return {};
  }
}
function saveBest(id, score) {
  if (!(score > (game.bests[id] ?? -1))) return false;
  game.bests = { ...game.bests, [id]: score };
  try {
    localStorage.setItem('brs-best', JSON.stringify(game.bests));
  } catch {
    /* storage unavailable */
  }
  return true;
}

// ------------------------------------------------------------ snapshot / subscribe
// Caches used by buildSnapshot(). Declared BEFORE the first buildSnapshot() call
// below (it runs while this module is still loading).
let snapSettings = null; // the snapshot's copy of game.settings, kept until a setting changes
let runSummary = { stats: null, value: null }; // summarizeRunStats of one run, computed once

/**
 * The snapshot's `settings`: the same object until a setting actually changes,
 * so `useGameValue(s => s.settings)`, memo and effects don't fire 10×/s. A copy,
 * so the UI can never mutate game.settings by accident.
 */
function settingsForSnapshot() {
  const cur = game.settings;
  if (snapSettings) {
    const keys = Object.keys(cur);
    if (keys.length === Object.keys(snapSettings).length && keys.every((k) => snapSettings[k] === cur[k])) return snapSettings;
  }
  snapSettings = { ...cur };
  return snapSettings;
}

/** The run card's stats: summarised once per run (game.stats is a new object each run). */
function runStatsSummary() {
  if (runSummary.stats !== game.stats) runSummary = { stats: game.stats, value: summarizeRunStats(game.stats) };
  return runSummary.value;
}

const listeners = new Set();
let snapshot = buildSnapshot();

/** Route speed limit over the whole train, capped by the locomotive's own maximum. */
export function currentSpeedLimit(train = game.train) {
  const route = speedLimitFor(game.runLimits ?? SPEED_LIMITS, train.routeDistance - formation.totalLength, train.routeDistance);
  return Math.min(route, incidentLimitAt(game.incidents, train.routeDistance), game.trainCfg?.locoMaxKmh ?? Infinity);
}

/** What the HUD shows about this run's incidents. */
function incidentSnapshot() {
  const inc = game.incidents;
  if (!inc) return null;
  const front = game.train.routeDistance;
  const out = {};
  if (inc.tsr && front < inc.tsr.to + 50) out.cautionOrder = { from: inc.tsr.from, to: inc.tsr.to, kmh: inc.tsr.kmh };
  if (inc.acp && (inc.acp.phase === 'venting' || inc.acp.phase === 'resetting')) out.acp = { phase: inc.acp.phase, coach: inc.acp.coach, left: inc.acp.resetLeft };
  if (inc.restriction) out.restriction = { kmh: inc.restriction.kmh, distance: inc.restriction.to - front };
  const f = inc.failedSignal;
  if (f && !f.passed && game.signalling) {
    const sig = game.signalling.up.find((x) => x.s === f.s);
    const d = sig.s - front;
    if (d > 0 && d < 1500) out.failedSignal = { name: sig.name, distance: d, waited: sig.failWaited, wait: sig.failWait, authorised: sig.authorised, codeSounded: f.codeSounded };
  }
  return out;
}

function publicSignal(sig) {
  return sig ? { name: sig.name, kind: sig.kind, aspect: sig.aspect, distance: sig.distance, held: sig.held } : null;
}

// The run's limits sorted by start, re-sorted only when the list itself is replaced
// (route change / new run), not on every ~10 Hz snapshot. `var`, not `let`: the
// first snapshot is built while this module is still loading (above), before
// this line runs; a `let` there throws "cannot access before initialization".
var sortedLimits; // eslint-disable-line no-var
function limitsByStart() {
  sortedLimits ??= { src: null, len: -1, list: [] };
  const src = game.runLimits ?? SPEED_LIMITS;
  if (sortedLimits.src !== src || sortedLimits.len !== src.length) sortedLimits = { src, len: src.length, list: [...src].sort((a, b) => a.from - b.from) };
  return sortedLimits.list;
}

function buildSnapshot() {
  const t = game.train;
  const now = performance.now();
  const limit = currentSpeedLimit(t);
  return {
    lever: t.lever,
    teKN: t.teActual,
    bp: t.bp,
    bc: t.bc,
    brakeHandle: t.brakeHandle,
    brakeLabel: brakeHandleLabel(t),
    emergency: t.emergency,
    tractionCut: t.tractionCut && t.lever > 0,
    speedLimit: limit,
    nextLimit: nextSpeedLimit(limitsByStart(), t.routeDistance, limit),
    incident: incidentSnapshot(),
    stoppingDistance: estimateStoppingDistance(t, game.trainCfg),
    screen: game.screen,
    routeFade: !!game.routeFade, // fading to dark before a route switch (selectRoute)
    speedKmh: t.speedMps * 3.6,
    throttle: t.throttle,
    brake: t.brake,
    brakeEffective: t.brakeEffective,
    direction: t.direction,
    directionLabel: DIRECTION_LABEL[t.direction],
    journeyState: game.journey.state,
    remaining: remainingDistance(t, journeyCfg, game.journey),
    progress: journeyProgress(t, JOURNEY),
    hint: difficultyFor(game.settings.difficulty).hints || game.journey.state === JOURNEY_STATE.READY ? journeyHint(game.journey, t, journeyCfg) : '',
    nextStop: currentStop(game.journey, journeyCfg),
    stopIndex: game.journey.stopIndex,
    dwell: game.journey.state === JOURNEY_STATE.DWELL ? Math.max(0, game.journey.dwellTimer) : null,
    grade: t.grade ?? 0,
    banker: game.banker?.label ?? null,
    routeId: game.routeId,
    bests: game.bests,
    locoModels: game.locoModels,
    difficulty: game.settings.difficulty,
    stats: game.screen === 'completed' ? runStatsSummary() : null,
    runRecord: game.runRecord,
    kavachOn: kavachActive(),
    kavach: { state: game.kavach.state, permitted: game.kavach.permittedKmh, target: game.kavach.target },
    vcdOn: difficultyFor(game.settings.difficulty).vcd,
    vcd: { phase: game.vcd.phase, left: vcdSecondsLeft(game.vcd) },
    adhesionOn: difficultyFor(game.settings.difficulty).adhesion,
    slipping: !!t.slipping,
    sanding: !!game.input.sand,
    stoppingHud: difficultyFor(game.settings.difficulty).stoppingHud,
    signal: game.signalling ? publicSignal(findNextSignal(game.signalling, t.routeDistance)) : null,
    lesson: game.lesson ? { id: game.lesson.id, step: game.lesson.step, done: game.lesson.done } : null,
    schoolDone: game.schoolDone,
    newBest: game.newBest ?? false,
    result: game.journey.result,
    elapsed: game.journey.elapsed,
    cameraMode: game.cameraMode,
    coachSeat: hasCoachSeats(game.settings) ? game.coachSeat : null, // null: this coach has one place only
    cameraPicker: game.cameraPicker && game.screen === 'playing',
    drone:
      game.cameraMode === 'drone'
        ? { mode: game.drone.mode, look: game.drone.look, height: game.drone.height, distance: game.drone.distance, speed: game.drone.speed }
        : null,
    headlight: game.headlight,
    cabLight: game.cabLight,
    horn: game.input.horn,
    held: {
      up: !!game.input.leverUp,
      down: !!game.input.leverDown,
      apply: !!game.input.brakeApply,
      release: !!game.input.brakeRelease,
    },
    toast: game.toast && game.toast.until > now ? game.toast.text : null,
    settings: settingsForSnapshot(),
    fps: game.fps,
    renderScale: game.renderScale,
    resetVersion: game.resetVersion,
    incidentsVersion: game.incidentsVersion ?? 0,
    // L2: coarse weather state, so slow consumers (reflections) refresh only on real changes
    weatherBand: game.settings.weather === 'changing' && game.weatherRun ? weatherBand(game.weatherRun.live) : '',
  };
}

const weatherBand = (w) => `${Math.round(w.fog * 3)}${Math.round(w.rain * 3)}${Math.round(w.cloud * 3)}`;

export function publish() {
  snapshot = buildSnapshot();
  listeners.forEach((l) => l());
}
function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function useGameSnapshot() {
  return useSyncExternalStore(subscribe, () => snapshot);
}
/**
 * Subscribe to ONE primitive value, e.g. useGameValue(s => s.screen).
 * The component only re-renders when that value changes — important for the
 * 3D scene, which must not re-render 10×/s along with the HUD.
 */
export function useGameValue(selector) {
  return useSyncExternalStore(subscribe, () => selector(snapshot));
}
/** The active graphics preset object (see QUALITY_PRESETS). */
export function useQuality() {
  return QUALITY_PRESETS[useGameValue((s) => s.settings.quality)];
}

// ------------------------------------------------------------ actions
let toastTimer = null;
export function showToast(text, ms = 2200) {
  game.toast = { text, until: performance.now() + ms };
  publish();
  // publish again when it expires, so it also disappears on screens without the timed 10 Hz publish (paused…)
  clearTimeout(toastTimer);
  toastTimer = setTimeout(publish, ms + 30);
}

let routeFadeTimer = null; // selectRoute's fade to dark, before the swap

function setScreen(screen) {
  game.screen = screen;
  // a route switch's dark veil (selectRoute) lifts with the screen that follows loading
  if (screen !== 'loading' && !routeFadeTimer) game.routeFade = false;
  releaseAllInputs();
  audioEngine.setPaused(screen !== 'playing');
  publish();
}

export function releaseAllInputs() {
  for (const key of Object.keys(game.input)) game.input[key] = false;
}

/** Safely toggle a held simulation input flag (used by HUD quick-action buttons). */
export function setInputFlag(key, active) {
  if (!(key in game.input)) return;
  const next = !!active;
  if (game.input[key] === next) return;
  game.input[key] = next;
  publish();
}

let loadStart = Date.now();
let firstLoad = true;

export function sceneReady() {
  if (game.screen === 'loading') {
    const elapsed = Date.now() - loadStart;
    // ms: time to enjoy the first loading animation. A route switch has none (a plain dark veil,
    // selectRoute) and the warm-up is already done: SimulationDriver calls this once settled.
    const minLoadingTime = firstLoad ? 1500 : 0;
    firstLoad = false;
    if (elapsed < minLoadingTime) {
      setTimeout(() => {
        if (game.screen === 'loading') afterLoad();
      }, minLoadingTime - elapsed);
    } else {
      afterLoad();
    }
  }
}

function afterLoad() {
  if (game.pendingLesson) {
    const id = game.pendingLesson;
    game.pendingLesson = null;
    startLesson(id);
  } else if (game.pendingStart) {
    game.pendingStart = false;
    startJourney();
  } else setScreen('title');
}

/**
 * Driver school: lessons run on the Delhi route. Places the train as the
 * lesson needs (position, speed, brakes released) and starts the guide.
 */
export function startLesson(id) {
  const lesson = lessonById(id);
  if (!lesson) return;
  game.pendingStart = false;
  if (game.routeId !== 'ndls-gzb') {
    game.pendingLesson = id;
    selectRoute('ndls-gzb');
    return;
  }
  startJourney();
  const t = game.train;
  const { s, kmh, released } = lesson.setup;
  t.routeDistance = t.previousRouteDistance = s;
  game.renderDistance = s;
  t.speedMps = kmh / 3.6;
  if (released) {
    t.brakeHandle = 0;
    t.bp = game.trainCfg.bpNormal;
    t.bc = 0;
    t.brakeSignal = 0;
  }
  if (kmh > 0) game.journey.state = JOURNEY_STATE.RUNNING;
  game.lesson = createLessonState(id);
  // lessons stay on the main line (MT4 reception is for ordinary runs)
  if (game.reception) {
    playerPath.diversions = [];
    game.runLimits = game.runLimits.filter((l) => !l.reception);
    game.reception = null;
  }
  game.cameraMode = 'cab';
  publish();
}
export function endLesson() {
  game.lesson = null;
  publish();
}

/**
 * MT4: whether the home signal takes this run's train into a platform loop at the destination
 * (Rich scenery, double line, a free loop beside a platform, the train clear of the down main once
 * it stands). Sets `game.reception`, the player's path and the 30 km/h limit over the points.
 */
function planPlayerReception() {
  playerPath.diversions = [];
  game.reception = null;
  if (!richWorldOn()) return;
  const stop = JOURNEY.stops[JOURNEY.stops.length - 1];
  const rearAt = (stop?.marker ?? 0) - formation.totalLength;
  const lineOf = (id) => trackLines.find((l) => l.id === id);
  const rec = planReception({
    double: !!ROUTE.double,
    stations: STATIONS,
    destinationId: JOURNEY.destinationId,
    yardSpans: yardTrackSpans(ROUTE),
    avoid: crossoverAvoid(ROUTE),
    parkedLines: new Set((ROUTE.parkedTrains ?? []).map((p) => p.line)),
    rand: Math.random,
    // standing at the platform, the rear must be ≥ 4.5 m from the down main (a coach is 3.2 m wide)
    fits: (y) => {
      const l = lineOf(`${y.station.id}-${y.track.id}`);
      return !!l && rearAt > y.fanStart && Math.abs(l.offsetAt(rearAt) - DOWN_LINE_OFFSET) >= 4.5;
    },
  });
  if (!rec) return;
  const yard = lineOf(rec.lineId);
  playerPath.diversions = [{ from: rec.xFrom, to: Infinity, offsetAt: receptionOffset(rec, DOWN_LINE_OFFSET, yard.offsetAt) }];
  game.runLimits = [...game.runLimits, receptionLimit(rec)];
  rec.joints = crossoverJoints({ from: rec.xFrom, to: rec.xTo }, DOWN_LINE_OFFSET);
  game.reception = rec;
}

export function resetJourney() {
  game.drone.ready = false; // the drone starts again from the camera on the next frame
  game.drone.follow = null;
  game.trainCfg = trainCfgWithBanker(game.settings.locomotive, game.settings.coachLivery);
  game.banker = bankerFor(game.trainCfg, game.settings.coachLivery);
  game.newBest = false;
  game.runRecord = null;
  game.lesson = null;
  game.stats = createRunStats();
  // a fresh random seed per run decides which home signals are held at danger
  game.signalling = createSignalling(ROUTE, { seed: (Math.random() * 1e9) | 0, holdChance: 0.35 });
  // B5 incidents (off by default): a caution order, a failed automatic signal, the alarm chain
  const consist = playerConsist(game.settings);
  game.incidents = planIncidents(ROUTE, {
    seed: (Math.random() * 1e9) | 0,
    mode: game.settings.incidents,
    passenger: !!consist.passenger,
    coachCount: consist.count,
    night: game.settings.timeOfDay === 'night',
    autoSignals: game.signalling.up.filter((x) => x.kind === 'auto'),
    blocked: (s) => !!tunnelAt(s, 15) || !!bridgeAt(s, 15),
    // derailment scenario: the loop beside the line needs level, dry ground
    siteOk: (s) => {
      const h = routeGeometry.heightAt(s);
      return [6, 9, 12, 24, 40].every((lat) => !terrain.underwater(s, lat) && Math.abs(terrain.groundY(s, lat) - h) < 1.6);
    },
  });
  if (game.incidents.failedSignal) failSignal(game.signalling, game.incidents.failedSignal.s, game.incidents.failedSignal.waitS);
  game.runLimits = runSpeedLimits(SPEED_LIMITS, game.incidents);
  planPlayerReception();
  game.incidentsVersion = (game.incidentsVersion ?? 0) + 1;
  game.kavach = createKavach();
  game.vcd = createVcd();
  // L2: this run's weather timeline (used when weather is 'changing'; cheap, so always made)
  game.weatherRun = createWeatherTimeline({ seed: (Math.random() * 1e9) | 0, climate: climateFor(game.routeId, ROUTE.scenery?.biome), timeKey: game.settings.timeOfDay });
  game.weatherRun.clock = 0; // seconds played this run (SimulationDriver)
  game.weatherRun.offset = 0; // seconds to skip ahead (dev: __BRS__.game.weatherRun.offset)
  game.weatherRun.told = 0;
  game.weatherRun.live = weatherAt(game.weatherRun, 0);
  game.vcdAck = false;
  game.train = newTrain();
  game.journey = createJourney();
  game.aiTrains = initAiTrains();
  game.extraAi = initExtraAi();
  game.aiTrains = initAiTrains();
  game.extraAi = initExtraAi();
  game.overtakeHold = null;

  const isPriorityTrain = ['vandeBharat', 'vbOrange', 'rajdhaniPushPull', 'rajdhani'].includes(game.settings.coachLivery);
  if (!isPriorityTrain && richWorldOn() && ROUTE.double) {
    const upIdx = (ROUTE.extraLines ?? []).findIndex((x) => x.side === 'up' && x.to - x.from > 1600);
    if (upIdx >= 0) {
      const xl = ROUTE.extraLines[upIdx];
      const loopLine = trackLines.find((l) => l.id === `extra-${upIdx}`) || trackLines.find((l) => l.extra && Math.abs(l.from - xl.from) < 5);
      const holdStopS = Math.round(xl.to - 120);
      const fan = 260;
      const offsetAt = (s) => {
        if (loopLine?.offsetAt) return loopLine.offsetAt(s);
        const uIn = Math.min(1, Math.max(0, (s - (xl.from - fan)) / fan));
        const uOut = Math.min(1, Math.max(0, (s - xl.to) / fan));
        const smooth = (t) => t * t * (3 - 2 * t);
        return 9.0 * (smooth(uIn) - smooth(uOut));
      };
      playerPath.diversions = [
        ...(playerPath.diversions ?? []),
        { from: xl.from - fan, to: xl.to + fan, offsetAt },
      ];
      game.runLimits = [
        ...game.runLimits,
        { from: xl.from - fan, to: xl.from + 40, kmh: 30, reason: 'Loop turnout', reception: true },
        { from: xl.from + 40, to: xl.to - 40, kmh: 60, reason: 'Loop line hold', reception: true },
        { from: xl.to - 40, to: xl.to + fan, kmh: 30, reason: 'Loop exit turnout', reception: true },
      ];
      game.overtakeHold = {
        from: xl.from - fan,
        holdS: holdStopS,
        to: xl.to + fan,
        cleared: false,
      };
      if (!game.signalling.up.some((s) => Math.abs(s.s - holdStopS) < 250)) {
        game.signalling.up.push({
          id: 9999,
          s: holdStopS,
          lat: 12.6,
          rev: false,
          kind: 'starter',
          stationId: null,
          name: 'Loop Starter · Priority Overtake',
          stopIdx: -1,
          final: false,
          aspect: 'red',
          held: false,
          holdWait: 0,
          waited: 0,
          approachTime: 0,
          spad: false,
          failed: false,
          failWait: 0,
          failWaited: 0,
          authorised: false,
        });
        game.signalling.up.sort((a, b) => a.s - b.s);
      }
      const useRajdhani = Math.random() < 0.5;
      const priorityTrain = useRajdhani
        ? {
            id: 'priority-rajdhani-overtake',
            line: upIdx,
            dir: 1,
            appear: 'start',
            departAt: 15,
            startFront: Math.max(120, Math.round(xl.from - 2400)),
            stopFront: Math.round(Math.min(ROUTE.length - 500, xl.to + 3500)),
            maxKmh: 150,
            type: 'lhb',
            livery: 'lhb',
            loco: 'wap7',
            coaches: 14,
            vanish: true,
          }
        : {
            id: 'priority-vb-overtake',
            line: upIdx,
            dir: 1,
            appear: 'start',
            departAt: 15,
            startFront: Math.max(120, Math.round(xl.from - 2400)),
            stopFront: Math.round(Math.min(ROUTE.length - 500, xl.to + 3500)),
            maxKmh: 150,
            type: 'vb',
            livery: 'vandeBharat',
            loco: 'vb',
            coaches: 6,
            vanish: true,
          };
      const extraDefs = [
        ...(ROUTE.extraTraffic ?? []).filter((t) => t.line !== upIdx),
        priorityTrain,
      ];
      game.extraAi = createAiTrains(extraDefs, lengthOfAiTrain);
    }
  }
}
  game.renderDistance = game.train.routeDistance;
  game.toast = null;
  audioEngine.resetAnnouncements();
  audioEngine.setBuzzer(false, 'acp');
  game.resetVersion++;


export function startJourney() {
  audioEngine.init(); // must happen inside a click: browsers block audio until a user gesture
  audioEngine.setVolume(game.settings.volume, game.settings.muted);
  resetJourney();
  records.noteStarted();
  setScreen('playing');
}

export function togglePause() {
  if (game.screen === 'playing') setScreen('paused');
  else if (game.screen === 'paused' || game.screen === 'confirmRestart') setScreen('playing');
}

export function requestRestart() {
  if (['playing', 'paused', 'completed'].includes(game.screen)) setScreen('confirmRestart');
}
export function confirmRestart() {
  resetJourney();
  setScreen('playing');
}
export function cancelRestart() {
  setScreen(game.journey.state === JOURNEY_STATE.COMPLETED ? 'completed' : 'playing');
}

export function returnToTitle() {
  game.pendingLesson = null;
  game.pendingStart = false;
  resetJourney();
  setScreen('title');
}

function recordKey() {
  const st = game.settings;
  return records.keyFor({ route: game.routeId, loco: st.locomotive, consist: st.coachLivery, difficulty: st.difficulty });
}

export function completeJourney() {
  const result = game.journey.result;
  const score = result?.score;
  game.newBest = score !== undefined && !result.failed && saveBest(game.routeId, score);
  if (result) result.incidents = summarizeIncidents(game.incidents);
  if (result) game.runRecord = { ...records.recordRun(recordKey(), result, game.stats), entry: records.entry(recordKey()) };
  // Bharat Network: arriving on the trip's current leg moves the trip (and its clock) on
  if (result && !result.failed && ROUTE.meta?.network && trips.currentLeg?.id === game.routeId) trips.completeLeg(game.routeId);
  runStatsSummary(); // the run card's stats, summarised once here and reused until the next run
  setScreen('completed');
}

/**
 * Bharat Network: load a leg (route id net-<from>-<to>) with the light of the
 * trip's clock, and launch straight into driving (or Dispatch when start is false).
 */
export function driveNetworkLeg(id, { start = true } = {}) {
  if (!isRouteId(id)) return false;
  const t = trips.trip;
  // the trip clock's light: applied with the route swap (after the fade), or now on the loaded leg
  const applyClock = () => {
    if (t && trips.currentLeg?.id === id) updateSettings({ timeOfDay: timeOfDayAt(t.clockMin) });
  };
  if (start) {
    // Unlock WebAudio inside the user click gesture before async route building completes.
    audioEngine.init();
    audioEngine.setVolume(game.settings.volume, game.settings.muted);
    if (id === game.routeId) {
      applyClock();
      startJourney();
      return true;
    }
    game.openDispatchOnTitle = false;
    game.pendingLesson = null;
    game.pendingStart = true;
    selectRoute(id, applyClock);
    return true;
  }
  game.openDispatchOnTitle = true;
  if (id === game.routeId) {
    applyClock();
    if (game.screen !== 'title') returnToTitle();
    else publish();
    return true;
  }
  selectRoute(id, applyClock);
  return true;
}

export function consumeDispatchOnTitle() {
  if (!game.openDispatchOnTitle) return false;
  game.openDispatchOnTitle = false;
  return true;
}

/** Ride the current leg as a passenger: the clock moves on and the next leg loads. */
export function skipNetworkLeg() {
  trips.skipLeg();
  const next = trips.currentLeg;
  if (next) driveNetworkLeg(next.id);
}

/**
 * End the run early (a signal passed at danger on Realistic). The run card
 * shows why; the run is logged but never becomes a record.
 */
export function failJourney(reason) {
  const j = game.journey;
  if (j.state === JOURNEY_STATE.COMPLETED) return;
  j.state = JOURNEY_STATE.COMPLETED;
  j.result = {
    failed: true,
    reason,
    elapsed: j.elapsed,
    maxSpeedKmh: game.train.maxSpeedReachedMps * 3.6,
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
  completeJourney();
}

/** How long the screen takes to fade to dark before a route switch (App's veil uses it too). */
export const ROUTE_FADE_MS = 260;

/**
 * Switch to another route. The 3D world is keyed by route id, so it rebuilds
 * (behind the loading screen) and the old route's GPU memory is released.
 *
 * In the browser the screen first fades to dark (game.routeFade, ROUTE_FADE_MS)
 * while the old world keeps running, and only then is the route swapped. It
 * stays plain dark (no animated loading card, which would freeze and jump)
 * while the page is busy rebuilding, until the new world has settled
 * (state/loadSettle.js); then setScreen lifts it and the new scene fades in.
 * `before` runs just before the swap (e.g. a network leg's time of day, so the
 * light doesn't change under a half-faded screen). Without a page (node tests)
 * or when the loading screen already covers everything, it swaps at once.
 */
export function selectRoute(id, before) {
  if (!isRouteId(id) || id === game.routeId) return;
  const canFade = typeof document !== 'undefined' && game.screen !== 'loading';
  if (!canFade) {
    before?.();
    swapRoute(id);
    return;
  }
  clearTimeout(routeFadeTimer); // a second click during the fade: the last route picked wins
  game.routeFade = true;
  publish();
  routeFadeTimer = setTimeout(() => {
    routeFadeTimer = null;
    before?.();
    swapRoute(id); // → 'loading': the veil stays until the new world has settled
    if (game.screen !== 'loading') {
      game.routeFade = false; // nothing swapped: lift the veil again
      publish();
    }
  }, ROUTE_FADE_MS);
}

function swapRoute(id) {
  if (!isRouteId(id) || id === game.routeId) return;
  if (!setActiveRoute(id)) return;
  if (game.screen === 'title' && !game.pendingLesson && !game.pendingStart) game.openDispatchOnTitle = true;
  refreshEnds();
  game.routeId = id;
  game.settings = { ...game.settings, route: id };
  saveSettings();
  refreshJourneyCfg(game.settings.difficulty);
  resetJourney();
  loadStart = Date.now();
  setScreen('loading');
}

/** Photo mode: the run freezes, the HUD hides and a free camera takes over. */
export function enterPhotoMode() {
  if (game.screen !== 'playing' && game.screen !== 'paused') return;
  setScreen('photo');
}
export function exitPhotoMode() {
  if (game.screen === 'photo') setScreen('playing');
}

const CAMERA_ORDER = ['cab', 'interior', 'door', 'rear', 'orbit', 'trackside']; // C cycles these
/** Cameras chosen by their own key or the camera picker, outside the C cycle. */
export const EXTRA_CAMERAS = ['drone', 'chase', 'bird'];
/** Cameras available with the current consist (no coach interior/doorway on a freight or all-AC train). */
function cameraAvailable(mode) {
  const c = consistFor(game.settings.coachLivery);
  if (mode === 'door' && c.noDoorView) return false; // Vande Bharat: no door camera (owner, 2026-12-17)
  return hasSaloon(game.settings) || (mode !== 'interior' && mode !== 'door');
}
export function toggleCamera() {
  let i = CAMERA_ORDER.indexOf(game.cameraMode);
  do i = (i + 1) % CAMERA_ORDER.length;
  while (!cameraAvailable(CAMERA_ORDER[i]));
  game.cameraMode = CAMERA_ORDER[i];
  publish();
}
export function setCamera(mode) {
  if ((CAMERA_ORDER.includes(mode) || EXTRA_CAMERAS.includes(mode)) && cameraAvailable(mode)) {
    game.cameraMode = mode;
    publish();
  }
}

let seatHintShown = false;
/** Sit or stand somewhere else in the coach (COACH_SEATS), going to the Coach camera if needed. */
export function setCoachSeat(id) {
  const seat = COACH_SEATS.find((x) => x.id === id);
  if (!seat || !hasCoachSeats(game.settings)) return;
  game.coachSeat = id;
  game.cameraMode = 'interior';
  seatHintShown = true;
  showToast(`${seat.label} · 2: next place`, 1800);
  publish();
}
/** Key 2: the Coach camera; again, the next place in the coach. */
export function coachCameraKey() {
  const seats = hasCoachSeats(game.settings);
  if (seats && game.cameraMode === 'interior') {
    const i = COACH_SEATS.findIndex((x) => x.id === game.coachSeat);
    setCoachSeat(COACH_SEATS[(i + 1) % COACH_SEATS.length].id);
    return;
  }
  setCamera('interior');
  if (seats && !seatHintShown) {
    seatHintShown = true;
    showToast('Press 2 again for the aisle, upper berth and side berth', 3200);
  }
}

/** Drone (G): Fly → Hover → Follow. Following starts from where the drone is now. */
export function cycleDroneMode() {
  if (game.cameraMode !== 'drone') return;
  const d = game.drone;
  d.mode = nextDroneMode(d.mode);
  d.follow = null;
  showToast(
    d.mode === 'fly'
      ? 'Drone: Fly — W A S D move · Q / Z up / down · Shift fast · ↑ / ↓ still drive'
      : d.mode === 'hover'
        ? 'Drone: Hover — parked here · all keys drive the train'
        : 'Drone: Follow — travels with the train · wheel: nearer / farther',
    3200,
  );
  publish();
}

/** Drone (T): keep the train in frame, or look freely with the mouse. */
export function toggleDroneLook(to) {
  if (game.cameraMode !== 'drone') return;
  const d = game.drone;
  const next = to ?? (d.look === 'train' ? 'free' : 'train');
  if (next === d.look) return;
  d.look = next;
  showToast(next === 'train' ? 'Drone: watching the train (T: free look)' : 'Drone: free look — drag to look (T: watch the train)', 2200);
  publish();
}
export { DRONE_MODE_LABELS };

/** Camera picker panel (Tab, or click "Camera" in the HUD). */
export function toggleCameraPicker(open) {
  const next = typeof open === 'boolean' ? open : !game.cameraPicker;
  if (next && game.screen !== 'playing') return;
  game.cameraPicker = next;
  publish();
}
/** Cameras the picker offers now (no coach views on a freight train). */
export function availableCameras() {
  return [...CAMERA_ORDER, ...EXTRA_CAMERAS].filter(cameraAvailable);
}

/** VCD acknowledge button (V): resets the vigilance timer, or the device after a penalty. */
export function acknowledgeVcd() {
  game.vcdAck = true;
  audioEngine.playClick('switch');
}

export function toggleCabLight() {
  game.cabLight = !game.cabLight;
  audioEngine.playClick('switch');
  showToast(game.cabLight ? 'Cab light on' : 'Cab light off', 1200);
}

export function toggleHeadlight() {
  game.headlight = !game.headlight;
  audioEngine.playClick('switch');
  publish();
}

export function emergencyBrake() {
  if (!game.train.emergency) {
    applyEmergency(game.train);
    audioEngine.playClick('heavy');
    showToast('EMERGENCY BRAKE — brake pipe vented. Stop, then hold X to reset.', 3500);
  }
}

export function cycleDirection() {
  const res = simCycleDirection(game.train, game.trainCfg);
  if (res.ok) audioEngine.playClick('heavy');
  showToast(res.message);
}

export function updateSettings(patch) {
  const prev = game.settings;
  if ('quality' in patch) chosenQuality = null; // a Graphics choice by the player is saved as usual
  // a trainset (Vande Bharat) and its own cars always go together (pairTrain); ordinary pairs are untouched
  if ('locomotive' in patch || 'coachLivery' in patch) {
    const changed = 'locomotive' in patch && patch.locomotive !== prev.locomotive ? 'loco' : 'consist';
    patch = { ...patch, ...pairTrain(patch.locomotive ?? prev.locomotive, patch.coachLivery ?? prev.coachLivery, changed) };
  }
  game.settings = { ...game.settings, ...patch };
  // driving physics follow the chosen loco and what it hauls
  game.trainCfg = trainCfgWithBanker(game.settings.locomotive, game.settings.coachLivery);
  game.banker = bankerFor(game.trainCfg, game.settings.coachLivery);
  const rakeChanged = prev.coachCount !== game.settings.coachCount || prev.wagonCount !== game.settings.wagonCount;
  if (rakeChanged || prev.coachLivery !== game.settings.coachLivery || prev.locomotive !== game.settings.locomotive) {
    formation = formationFor(game.settings.coachLivery, game.settings.locomotive, game.settings);
    const c = playerConsist(game.settings);
    game.train.mass = trainMass(game.trainCfg, c.count);
    game.train.minDistance = formation.totalLength + 5;
    if (c.noDoorView && game.cameraMode === 'door') game.cameraMode = 'interior';
  }
  // a freight train, or one of AC coaches only, has no coach to sit in or doorway to stand in
  if (!hasSaloon(game.settings) && (game.cameraMode === 'interior' || game.cameraMode === 'door')) game.cameraMode = 'cab';
  if (prev.difficulty !== game.settings.difficulty) refreshJourneyCfg(game.settings.difficulty);
  audioEngine.setVolume(game.settings.volume, game.settings.muted);
  saveSettings();
  publish();
}

/** Graphics presets from lightest to heaviest: lowerQualityAuto steps one place left. */
const QUALITY_ORDER = ['ultraLow', 'low', 'medium', 'high'];

/**
 * Setting `autoQuality` ('on' by default): called by the frame-rate watchdog when
 * the game stays slow. Steps the graphics preset one notch down, through the same
 * path as the player's Graphics select (everything reacts), and says so. It never goes
 * below Low on its own (Ultra Low swaps the whole world for Classic scenery mid-run) and
 * is not saved: the next visit starts on the player's own choice again.
 * Returns the new preset key, or null if it is off or already at the floor.
 */
export function lowerQualityAuto() {
  if (game.settings.autoQuality === 'off') return null;
  const i = QUALITY_ORDER.indexOf(game.settings.quality);
  if (i <= 1) return null; // already Low or lighter (or an unknown preset)
  const next = QUALITY_ORDER[i - 1];
  if (!QUALITY_PRESETS[next]) return null;
  const chosen = chosenQuality ?? game.settings.quality;
  updateSettings({ quality: next });
  chosenQuality = chosen;
  saveSettings();
  const label = QUALITY_PRESETS[next].label.split(' (')[0]; // 'Low (integrated GPUs)' → 'Low'
  showToast(`Graphics lowered to ${label} to keep the game smooth`, 4000);
  return next;
}

/** Train.jsx reports which loco models exist, so the pickers can offer them. */
export function setLocoModelAvailable(id, ok) {
  if (game.locoModels[id] === ok) return;
  game.locoModels = { ...game.locoModels, [id]: ok };
  publish();
}
