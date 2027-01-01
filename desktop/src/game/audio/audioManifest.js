// The game's sound files and mix levels. Licences and sources for every file:
// docs/ASSET_CREDITS.md, assets/audio/rail/CREDITS.md and
// assets/audio/ambience/CREDITS.md (assets live in desktop/assets/).
//
// Rail recordings (rolling beds per speed band, single wheel-over-joint
// impacts, turnouts, squeal, loco sounds) are DISCOVERED from
// rail/sounds.json at runtime, so adding a recording needs no code change:
// the engine groups files by name prefix (roll-ext-*, roll-int-*, joint-ext-*,
// joint-int-*, turnout-*, squeal-*, brake-squeal-*, loco-*) and reads each
// bed's recordedSpeedKmh for pitch mapping. The rules (and which files are
// worth downloading at all) live in railSounds.js. Anything missing falls back
// to a synthesized version.
import { assetUrl } from '../assetUrl.js';

/** URL of a file under assets/audio/ (versioned for caching, see assetUrl.js). */
export const audioUrl = (path) => assetUrl(`audio/${path}`);

export const RAIL_INDEX_URL = audioUrl('rail/sounds.json');

/** Horn library: player horns (high/low tone) and distant horns, with loop points. */
export const HORN_INDEX_URL = audioUrl('horns/horns.json');

/** Fixed files (always the same name). */
export const AUDIO_FILES = {
  horn: audioUrl('horn-india.mp3'),
  brakeRelease: audioUrl('brake-release.mp3'),
  station: audioUrl('station-new-delhi.mp3'),
  announcement: audioUrl('announcement-india.mp3'),
  passby: audioUrl('train-passby-india.mp3'),
  interiorRide: audioUrl('train_ride_inside-19373.mp3'),
  // ambience (see ambience/CREDITS.md)
  birds: audioUrl('ambience/day-birds.mp3'),
  insects: audioUrl('ambience/night-insects.mp3'),
  rain: audioUrl('ambience/rain-loop.mp3'),
  rainRoof: audioUrl('ambience/rain-roof.mp3'),
  thunder1: audioUrl('ambience/thunder-1.mp3'),
  thunder2: audioUrl('ambience/thunder-2.mp3'),
  traffic: audioUrl('ambience/road-traffic.mp3'),
  honk1: audioUrl('ambience/honk-1.mp3'),
  honk2: audioUrl('ambience/honk-2.mp3'),
  honk3: audioUrl('ambience/honk-3.mp3'),
  honk4: audioUrl('ambience/honk-4.mp3'),
  honk5: audioUrl('ambience/honk-5.mp3'),
  honk6: audioUrl('ambience/honk-6.mp3'),
  lcBell: audioUrl('ambience/lc-bell.mp3'),
  guardWhistle: audioUrl('ambience/guard-whistle-long.mp3'),
  stationBusy1: audioUrl('ambience/station-busy-1.mp3'),
  stationBusy2: audioUrl('ambience/station-busy-2.mp3'),
  click1: audioUrl('ambience/cab-click-1.mp3'),
  click2: audioUrl('ambience/cab-click-2.mp3'),
  click3: audioUrl('ambience/cab-click-3.mp3'),
  click4: audioUrl('ambience/cab-click-4.mp3'),
  buzzer: audioUrl('ambience/buzzer.mp3'),
  wind: audioUrl('ambience/wind-loop.mp3'),
  kids: audioUrl('ambience/kids-wave.mp3'),
};

/**
 * AUDIO_FILES fetched only when first needed instead of at Start (CDN budget).
 * Each group is requested once, by a trigger in audioEngine.requestOnDemand()
 * that fires before the sound can first be heard (requests made in the first
 * seconds wait until the rail recordings and the horn have been fetched):
 *  - rain:   rain > 0.5 % (or a thunder clap)
 *  - night:  night > 0.5 % (dusk), unless background sounds are off
 *  - day:    night < 99.5 % and the time of day is not 'night' (a normal run: at once)
 *  - wind:   the train moves (≥ 0.5 m/s; the wind is silent below ~4 m/s)
 *  - road:   a road within ~1.6 km of the listener, or a level crossing within 2 km / ringing
 *  - kids:   a waving-kids spot within 1.5 km of the train (SimulationDriver)
 *  - aiPass: a running opposing train within 4 km. Also loads the rail pass-by
 *            recordings (rail/sounds.json `passby-*`) and the `distant` horns;
 *            `passby` (the fallback recording) is fetched only if the rail index
 *            has no pass-by recording that loads.
 * Until a group arrives its beds are simply silent (gain 0); they fade in like
 * every other ambience bed. AUDIO_FILES.horn is the player-horn fallback: fetched
 * only when no horn from horns/horns.json can be loaded.
 */
export const ON_DEMAND = {
  rain: ['rain', 'rainRoof', 'thunder1', 'thunder2'],
  night: ['insects'],
  day: ['birds'],
  wind: ['wind'],
  road: ['traffic', 'honk1', 'honk2', 'honk3', 'honk4', 'honk5', 'honk6', 'lcBell'],
  kids: ['kids'],
  aiPass: ['passby'],
  interiorRide: ['interiorRide'],
};

/** Files that are loops (get a seamless crossfaded loop built at load time). */
export const LOOPED = new Set(['birds', 'insects', 'rain', 'rainRoof', 'traffic', 'lcBell', 'stationBusy1', 'stationBusy2', 'station', 'wind', 'buzzer', 'interiorRide']);

export const MIX = {
  master: 1.0,
  rolling: 0.9, // rolling bed at full speed
  joint: 0.85, // a single wheel-over-joint impact right under the listener
  // turnouts, relative to joint: crossing nose louder than plain track
  frog: 4.2, // crossing nose
  xing: 2.2, // joints before and after the crossing
  heel: 2,
  lc: 1.25,
  squeal: 0.22,
  brakeSqueal: 0.32,
  horn: 0.75,
  hornSynth: 0.3,
  brakeRelease: 0.6,
  brakeHiss: 0.1,
  announcement: 0.75,
  passby: 1.0,
  interiorRide: 0.42,
  aiRoll: 0.65, // D4: the opposing train's rolling noise (Doppler-shifted moving stereo source)
  diesel: 0.9, // ALCO diesel engine at full load
  hum: 0.05,
  blower: 0.22,
  inverter: 0.035,
  compressor: 0.16,
  wind: 0.55,
  station: 0.45,
  birds: 0.55,
  insects: 0.5,
  rain: 0.7,
  rainRoof: 0.6,
  traffic: 0.55,
  honk: 0.35,
  lcBell: 0.4,
  thunder: 0.9,
  whistle: 0.55,
  click: 0.35,
  buzzer: 0.9,
  kids: 0.6,
};

// Synth fallback for the horn (three-chime air horn)
export const HORN = { loopStart: 1.5, loopEnd: 6.8, synthFrequencies: [311, 370, 466] };
