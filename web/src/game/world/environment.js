// Time of day + weather.
//
// computeEnvironment() turns the player's choice (e.g. "night" + "fog") into a
// flat set of numbers and colours: sun, sky, fog, exposure, how strongly lamps
// glow, rain amount… The EnvironmentController blends the live `envState`
// towards that target over ~2 s, then notifies subscribers.
//
// Performance: components never poll the environment every frame. They
// subscribe with onEnvironmentChange(cb); callbacks run only while a
// transition is in progress (and once on subscribe), so a steady scene costs
// nothing.
import * as THREE from 'three';
import { sunPosition } from './sunPosition.js';
import { weatherParams } from '../simulation/weatherTimeline.js';

const deg = Math.PI / 180;
function sunVector(elevationDeg, azimuthDeg) {
  const el = elevationDeg * deg;
  const az = azimuthDeg * deg;
  return new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
}

// clock: in-game time (seconds after midnight) when the journey starts.
export const TIME_OF_DAY = {
  morning: {
    label: 'Morning · 07:10',
    clock: 7 * 3600 + 10 * 60,
    sunDir: sunVector(14, -30),
    sunColor: '#ffd2a1',
    sunIntensity: 2.1,
    hemiSky: '#dbe3ee',
    hemiGround: '#7c7356',
    hemiIntensity: 0.62,
    horizon: '#efd7b7',
    zenith: '#7fa6d4',
    glowColor: '#ffcf9a',
    night: 0,
    lamps: 0.15,
    exposure: 1.0,
    stars: 0,
    envIntensity: 0.5,
  },
  noon: {
    label: 'Afternoon · 13:00',
    clock: 13 * 3600,
    sunDir: new THREE.Vector3(0.55, 0.78, 0.3).normalize(),
    sunColor: '#fff0d4',
    sunIntensity: 2.8,
    hemiSky: '#e3ebf2',
    hemiGround: '#7a7250',
    hemiIntensity: 0.75,
    horizon: '#d9dccf',
    zenith: '#6a9bd0',
    glowColor: '#fff1d6',
    night: 0,
    lamps: 0,
    exposure: 1.0,
    stars: 0,
    envIntensity: 0.55,
  },
  evening: {
    label: 'Evening · 17:50',
    clock: 17 * 3600 + 50 * 60,
    sunDir: sunVector(6, 160),
    sunColor: '#ffad66',
    sunIntensity: 1.7,
    hemiSky: '#c7b9c9',
    hemiGround: '#5e5242',
    hemiIntensity: 0.5,
    horizon: '#f2a96f',
    zenith: '#4a68a3',
    glowColor: '#ff9c52',
    night: 0.35,
    lamps: 0.75,
    exposure: 1.05,
    stars: 0,
    envIntensity: 0.4,
  },
  night: {
    label: 'Night · 22:15',
    clock: 22 * 3600 + 15 * 60,
    sunDir: sunVector(48, 110), // the moon
    sunColor: '#93a9e8',
    sunIntensity: 0.45,
    hemiSky: '#34466d',
    hemiGround: '#11141c',
    hemiIntensity: 0.5,
    horizon: '#262a3a', // a little urban sky-glow near the horizon
    zenith: '#03060f',
    glowColor: '#d6e0ff',
    night: 1,
    lamps: 1,
    exposure: 1.3,
    stars: 1,
    envIntensity: 0.08,
  },
};

// FB5 day cycle (setting `dayCycle`): two twilight looks between the presets, used only by `timeAtClock`.
// Not in TIME_OF_DAY, so the lighting picker is unchanged. Colours and strengths are game assumptions.
export const TWILIGHT = {
  dawn: {
    sunDir: sunVector(1.5, -35),
    sunColor: '#ff9a5c',
    sunIntensity: 0.6,
    hemiSky: '#8d8fb0',
    hemiGround: '#3a3530',
    hemiIntensity: 0.38,
    horizon: '#e8a27a',
    zenith: '#3b5487',
    glowColor: '#ff9a5c',
    night: 0.6,
    lamps: 0.85,
    exposure: 1.15,
    stars: 0.15,
    envIntensity: 0.22,
  },
  dusk: {
    sunDir: sunVector(2, 165),
    sunColor: '#ff8a4a',
    sunIntensity: 0.5,
    hemiSky: '#6f6a91',
    hemiGround: '#2c2620',
    hemiIntensity: 0.36,
    horizon: '#d9825a',
    zenith: '#26386b',
    glowColor: '#ff7a3d',
    night: 0.7,
    lamps: 1,
    exposure: 1.2,
    stars: 0.25,
    envIntensity: 0.18,
  },
};

const H = 3600;
/**
 * FB5: the looks the sky passes through in a day (seconds after midnight), in order. Between two the look is blended;
 * night holds from 19:30 to 04:45, so the Night preset (22:15) is exactly itself. At each preset's own clock the result
 * is exactly that preset. Dawn, dusk and the night hold are game assumptions (FB6 places them by the real sunrise/sunset).
 */
export const DAY_KEYS = [
  { at: 4 * H + 45 * 60, look: 'night' },
  { at: 5 * H + 45 * 60, look: 'dawn' },
  { at: TIME_OF_DAY.morning.clock, look: 'morning' },
  { at: TIME_OF_DAY.noon.clock, look: 'noon' },
  { at: TIME_OF_DAY.evening.clock, look: 'evening' },
  { at: 18 * H + 45 * 60, look: 'dusk' },
  { at: 19 * H + 30 * 60, look: 'night' },
];
const LOOKS = { ...TIME_OF_DAY, ...TWILIGHT };
const DAY_S = 24 * H;
const NUMS = ['sunIntensity', 'hemiIntensity', 'night', 'lamps', 'exposure', 'stars', 'envIntensity'];
const COLS = ['sunColor', 'hemiSky', 'hemiGround', 'horizon', 'zenith', 'glowColor'];

/** The two DAY_KEYS around a clock time and how far between them (0..1). */
function daySegment(sec) {
  const s = ((sec % DAY_S) + DAY_S) % DAY_S;
  const n = DAY_KEYS.length;
  for (let i = 0; i < n; i++) {
    const a = DAY_KEYS[i];
    const b = DAY_KEYS[(i + 1) % n];
    const bAt = b.at > a.at ? b.at : b.at + DAY_S;
    const sAt = s >= a.at ? s : s + DAY_S;
    if (sAt >= a.at && sAt < bAt) return { a: LOOKS[a.look], b: LOOKS[b.look], k: (sAt - a.at) / (bAt - a.at) };
  }
  return { a: LOOKS.night, b: LOOKS.night, k: 0 };
}

/**
 * FB6: the day of DAY_KEYS assumes sunrise 05:38, solar noon 12:15 and sunset 18:55 (where its dawn and dusk looks have the sun
 * 1.5–2° up). With a place (world/skyPlace.js `skyPlaceFor`), the real clock is mapped onto that day piece by piece: sunrise → 05:38,
 * noon → 12:15, sunset → 18:55, and the night between them stretched to fit. So a short winter day in Howrah gets dusk at its own
 * sunset. These reference times are game assumptions read off the FB5 looks.
 */
export const REF_SUN = { sunrise: 5 * H + 38 * 60, noon: 12 * H + 15 * 60, sunset: 18 * H + 55 * 60 };
/** FB6: the routes have no compass; the game's azimuth = the real one − 140° (game assumption: morning sun where the Morning preset had it). */
export const NORTH_OFFSET_DEG = 140;
const wrapDay = (s) => ((s % DAY_S) + DAY_S) % DAY_S;

/** FB6: the FB5 reference clock for a real clock time at a place (`sky` from skyPlaceFor); without one, the clock itself. */
export function refClockAt(sec, sky) {
  const t = sky?.times;
  const s = wrapDay(sec);
  if (!t || t.sunrise == null || t.sunset == null || t.noon == null) return s;
  const lin = (x, a, b, A, B) => A + ((x - a) * (B - A)) / (b - a);
  if (s >= t.sunrise && s < t.noon) return lin(s, t.sunrise, t.noon, REF_SUN.sunrise, REF_SUN.noon);
  if (s >= t.noon && s < t.sunset) return lin(s, t.noon, t.sunset, REF_SUN.noon, REF_SUN.sunset);
  const x = s >= t.sunset ? s : s + DAY_S;
  return wrapDay(lin(x, t.sunset, t.sunrise + DAY_S, REF_SUN.sunset, REF_SUN.sunrise + DAY_S));
}

/** Cheap: how much night (0..1) at a clock time, and the TIME_OF_DAY key that best describes it (for code that asks "is it night?"). */
export function nightAt(sec, sky = null) {
  const { a, b, k } = daySegment(refClockAt(sec, sky));
  return a.night + (b.night - a.night) * k;
}
export function skyKeyAt(sec, sky = null) {
  if (nightAt(sec, sky) >= 0.55) return 'night';
  const s = refClockAt(sec, sky);
  return s < 10 * H ? 'morning' : s < 16.5 * H ? 'noon' : 'evening';
}

/**
 * FB5: a TIME_OF_DAY-like look for any clock time (seconds after midnight), for computeEnvironment.
 * FB6: with `sky` (place + date), the look follows the real sunrise/sunset there, and by day the key light is the real sun
 * (world/sunPosition.js, NOAA), its height kept at least 1.5° so it never lights the ground from below; through twilight it hands
 * over to the look's own direction (the moon at night).
 */
export function timeAtClock(sec, sky = null) {
  const ref = refClockAt(sec, sky);
  const { a, b, k } = daySegment(ref);
  const out = { key: skyKeyAt(sec, sky), clock: sec };
  for (const key of NUMS) out[key] = a[key] + (b[key] - a[key]) * k;
  for (const key of COLS) out[key] = k === 0 ? new THREE.Color(a[key]) : new THREE.Color(a[key]).lerp(new THREE.Color(b[key]), k);
  out.sunDir = k === 0 ? a.sunDir.clone() : a.sunDir.clone().lerp(b.sunDir, k).normalize();
  if (sky?.date) {
    const pos = sunPosition(sky.lat, sky.lon, sky.date, wrapDay(sec));
    const w = THREE.MathUtils.smoothstep(pos.elevation, -8, 2);
    if (w > 0) out.sunDir.lerp(sunVector(Math.max(pos.elevation, 1.5), pos.azimuth - NORTH_OFFSET_DEG), w).normalize();
    out.sunElevation = pos.elevation;
  }
  return out;
}

export const WEATHER = {
  clear: { label: 'Clear', fogNear: 300, fogFar: Infinity, sunScale: 1, hemiScale: 1, haze: 0, rain: 0, halo: 1, speedLimitKmh: null },
  // Dense North-Indian winter fog: visibility ~150–250 m. Railways cap speeds in fog.
  fog: { label: 'Dense fog', fogNear: 8, fogFar: 240, sunScale: 0.3, hemiScale: 1.15, haze: 0.85, rain: 0, halo: 2.2, speedLimitKmh: 75 },
  rain: { label: 'Monsoon rain', fogNear: 40, fogFar: 650, sunScale: 0.25, hemiScale: 0.8, haze: 0.55, rain: 1, halo: 1.5, speedLimitKmh: null },
  // LIVING_WORLD_PLAN L2: follows the run's weather timeline (simulation/weatherTimeline.js)
  changing: { label: 'Changing', dynamic: true },
};

const FOG_TINT_DAY = new THREE.Color('#c8ccc9');
const FOG_TINT_NIGHT = new THREE.Color('#1d222c');
const RAIN_TINT_DAY = new THREE.Color('#8f979e');
const RAIN_TINT_NIGHT = new THREE.Color('#151a22');

/**
 * Target environment for a time/weather choice. `qualityFogFar` = the preset's view distance.
 * For 'changing', `live` = { fog, rain, cloud } from the run's weather timeline.
 */
export function computeEnvironment(timeKey, weatherKey, qualityFogFar = 1500, live = null) {
  // FB5: `timeKey` may also be a look from timeAtClock (the day cycle)
  const t = typeof timeKey === 'object' && timeKey ? timeKey : (TIME_OF_DAY[timeKey] ?? TIME_OF_DAY.noon);
  if (typeof timeKey === 'object' && timeKey) timeKey = timeKey.key;
  const dynamic = WEATHER[weatherKey]?.dynamic;
  const w = dynamic ? weatherParams(live ?? {}) : (WEATHER[weatherKey] ?? WEATHER.clear);
  const horizon = new THREE.Color(t.horizon);
  const zenith = new THREE.Color(t.zenith);
  const fogTint = FOG_TINT_DAY.clone().lerp(FOG_TINT_NIGHT, t.night);
  const rainTint = RAIN_TINT_DAY.clone().lerp(RAIN_TINT_NIGHT, t.night);
  const tint = dynamic ? fogTint.lerp(rainTint, w.rainTint) : weatherKey === 'rain' ? rainTint : fogTint;
  // Haze pulls the whole sky towards the fog colour
  horizon.lerp(tint, w.haze);
  zenith.lerp(tint, w.haze * 0.9);
  const fogFar = Math.min(qualityFogFar, w.fogFar);
  return {
    timeKey,
    weatherKey,
    sunDir: t.sunDir.clone(),
    sunColor: new THREE.Color(t.sunColor),
    sunIntensity: t.sunIntensity * w.sunScale,
    hemiSky: new THREE.Color(t.hemiSky).lerp(tint, w.haze * 0.5),
    hemiGround: new THREE.Color(t.hemiGround),
    hemiIntensity: t.hemiIntensity * w.hemiScale,
    horizon,
    zenith,
    fogColor: horizon.clone(),
    fogNear: Math.min(w.fogNear, fogFar * 0.3),
    fogFar,
    sunGlow: new THREE.Color(t.glowColor),
    sunVisible: 1 - w.haze,
    night: t.night,
    // docs/NIGHT_PLAN.md: strength of the realistic night. Exactly 0 in Morning, Afternoon and Evening, and (EnvironmentController)
    // with Classic scenery and on Ultra Low. Every new night effect is multiplied by it.
    nightFx: Math.min(1, Math.max(0, t.night * 2 - 1)),
    lamps: Math.max(t.lamps, w.haze > 0.5 ? 0.6 : 0), // lamps come on in fog/rain too
    exposure: t.exposure,
    stars: t.stars * (1 - w.haze),
    envIntensity: t.envIntensity * (1 - w.haze * 0.4),
    rain: w.rain,
    halo: w.halo,
    speedLimitKmh: w.speedLimitKmh ?? null,
    // fog amount (adhesion, GR 9.02) and cloud cover (sky); fixed presets: fog is all or nothing, no clouds
    fog: dynamic ? w.fog : weatherKey === 'fog' ? 1 : 0,
    cloud: dynamic ? w.cloud : 0,
  };
}

// ---------------------------------------------------------------- live state
/** Current (blended) environment. Replaced in place by the controller. */
export const envState = computeEnvironment('noon', 'clear');
envState.lightning = 0; // 0..1 flash, set by the rain system

const listeners = new Set();

/** Subscribe to environment changes. Called immediately, then on every change. Returns unsubscribe. */
export function onEnvironmentChange(cb) {
  listeners.add(cb);
  cb(envState);
  return () => listeners.delete(cb);
}

export function notifyEnvironment() {
  for (const cb of listeners) cb(envState);
}

const lerp = (a, b, k) => a + (b - a) * k;

/** Blend envState towards target by factor k (0..1). Returns true if anything is still changing. */
export function blendEnvironment(target, k) {
  let moving = false;
  const num = (key) => {
    const from = envState[key];
    const to = target[key];
    if (!Number.isFinite(to)) {
      envState[key] = to;
      return;
    }
    const next = lerp(from, to, k);
    if (Math.abs(next - to) > 1e-3 * Math.max(1, Math.abs(to))) moving = true;
    envState[key] = Math.abs(next - to) < 1e-4 ? to : next;
  };
  const col = (key) => {
    envState[key].lerp(target[key], k);
    const c = envState[key];
    const d = Math.abs(c.r - target[key].r) + Math.abs(c.g - target[key].g) + Math.abs(c.b - target[key].b);
    if (d > 2e-3) moving = true;
  };
  for (const key of ['sunIntensity', 'hemiIntensity', 'fogNear', 'fogFar', 'sunVisible', 'night', 'nightFx', 'lamps', 'exposure', 'stars', 'envIntensity', 'rain', 'halo', 'fog', 'cloud'])
    num(key);
  for (const key of ['sunColor', 'hemiSky', 'hemiGround', 'horizon', 'zenith', 'fogColor', 'sunGlow']) col(key);
  envState.sunDir.lerp(target.sunDir, k).normalize();
  if (envState.sunDir.distanceTo(target.sunDir) > 1e-3) moving = true;
  envState.timeKey = target.timeKey;
  envState.weatherKey = target.weatherKey;
  envState.speedLimitKmh = target.speedLimitKmh;
  return moving;
}

/** Snap instantly (first frame, or when a new journey starts). */
export function snapEnvironment(target) {
  blendEnvironment(target, 1);
}
