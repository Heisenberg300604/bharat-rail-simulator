// Game audio (Web Audio API).
//
// How the train sound is built (and why it no longer sounds "cringe"):
//   1. ROLLING BEDS — steady wheel-on-rail recordings, one per speed band
//      (exterior and in-coach sets). They are crossfaded by speed with only a
//      small pitch change (±15 %), instead of one clip stretched 0.7–1.2× and
//      buried under white noise.
//   2. JOINT IMPACTS — every axle of the train is tracked against every rail
//      joint (railAcoustics.js). Each impact is scheduled on the audio clock a
//      few ms ahead, so the rhythm is sample-accurate: the loco's Co-Co bogies
//      go "da-da-dak", each LHB/ICF bogie "da-dak", joints far down the train
//      are quieter and later, turnouts give a heavy "clank", long-welded-rail
//      stretches go quiet apart from the odd joint.
//   3. PERSPECTIVE — cab, coach interior (AC LHB sealed vs. ICF open windows)
//      and outside views each get their own balance and muffling, and outside
//      the impacts are panned and delayed by their real distance.
//   4. LOCO — transformer hum, traction-motor blowers, compressor and the
//      three-phase converter's stepping "song" (railAcoustics.inverterTone).
//   5. WORLD — birds by day, crickets at night, rain, road traffic and horns,
//      the level-crossing bell, stations, thunder, waving kids, guard whistle.
// Recordings load in the background after the Start click; anything that is
// missing falls back to a synthesized version so the game is never silent.
// Only what this run can hear is downloaded: rail files are chosen from the
// index before fetching (railSounds.js), only the horn in use is loaded, and
// condition-only sounds (ON_DEMAND) wait for their trigger (requestOnDemand).
import { AUDIO_FILES, LOOPED, MIX, HORN, RAIL_INDEX_URL, HORN_INDEX_URL, ON_DEMAND, audioUrl } from './audioManifest.js';
import { trainAxles, nextJoint, specialJoints, timeToJoint, inverterTone, bandWeights, RAIL_JOINTS, dopplerFactor, nearestOnSpan, nearestLineS } from './railAcoustics.js';
import { planRailSounds } from './railSounds.js';
import { createAnnouncer, hasChime } from './stationAnnouncer.js';
import { createDieselVoice } from './dieselVoice.js';
import { onRouteChange } from '../routes/activeRoute.js';
import { isTauri } from '../../desktop/tauriBridge.js';

const JOINT_PAN_BINS = 9;
const MAX_JOINTS_PER_FRAME = 10;
const TAURI_AMBIENT_BATCHES = [['day', 'night'], ['wind', 'road'], ['rain', 'aiPass']];

let SPECIALS = [];
let TURNOUT_JOINTS = []; // the heels and frogs of SPECIALS (sorted), for the flange squeal
let pathJoints = null; // this run's crossover joints (game.reception.joints), null on the main line
function setSpecials(extra = null) {
  pathJoints = extra;
  SPECIALS = specialJoints(RAIL_JOINTS, extra);
  TURNOUT_JOINTS = SPECIALS.filter((j) => j.kind === 'frog' || j.kind === 'heel');
}
onRouteChange(() => setSpecials(pathJoints));
const MIX_SEA = 0.5;
const NO_ENV = { night: 0, rain: 0 };
// A looping voice whose target gain has been silent (below SILENT) for
// SLEEP_TAUS fade time constants stops its source; it restarts when needed.
const SILENT = 1e-5;
const SLEEP_TAUS = 5;
// setT skips a target within this fraction of the last one sent (gains and
// filters; pitch is kept tighter: 3e-4 ≈ 0.5 cent).
const REL_GAIN = 1e-3;
const REL_PITCH = 3e-4;

// The last target setT sent to each AudioParam: [value, tau] (tau −1: set exactly by setV).
const lastTarget = new WeakMap();

/**
 * param.setTargetAtTime(value, now, tau), skipped when the param is already
 * heading to (almost) the same value with the same time constant — re-sending
 * it would draw the same curve. Anything else that schedules a param setT
 * handles must go through setV, or call forgetT first.
 */
function setT(param, value, now, tau, rel = REL_GAIN) {
  let last = lastTarget.get(param);
  if (!last) lastTarget.set(param, (last = [NaN, 0]));
  else if ((last[1] === tau || last[1] < 0) && Math.abs(value - last[0]) <= rel * Math.abs(last[0])) return;
  last[0] = value;
  last[1] = tau;
  param.setTargetAtTime(value, now, tau);
}

/** param.setValueAtTime, remembered by setT. */
function setV(param, value, now) {
  let last = lastTarget.get(param);
  if (!last) lastTarget.set(param, (last = [0, 0]));
  last[0] = value;
  last[1] = -1;
  param.setValueAtTime(value, now);
}

/** Forget setT's last target (the param is about to be scheduled some other way). */
function forgetT(param) {
  lastTarget.delete(param);
}
const SPEED_OF_SOUND = 343;
const LOOKAHEAD = 0.14; // s: schedule joint impacts this far ahead
const MAX_VOICES = 48;
const RAIL_TOP = 0.66;

// Perspective balance: train = rolling + joints, loco = loco machinery,
// amb = outdoor ambience; lp = low-pass cutoff (muffling by walls/glass).
const PERSPECTIVE = {
  cab: { train: 0.65, trainLp: 6500, loco: 1.0, locoLp: 13000, amb: 0.62, ambLp: 8500, wind: 0.45, roof: 0.8 },
  interiorAc: { train: 0.92, trainLp: 7200, loco: 0.42, locoLp: 6500, amb: 0.72, ambLp: 7800, wind: 0.18, roof: 0.65 },
  interiorOpen: { train: 1.08, trainLp: 11000, loco: 0.48, locoLp: 8500, amb: 0.95, ambLp: 12000, wind: 0.75, roof: 0.45 },
  exterior: { train: 1.0, trainLp: 16000, loco: 0.88, locoLp: 16000, amb: 1.0, ambLp: 18000, wind: 0.35, roof: 0 },
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ helpers
function makeBrownNoise(ctx, seconds) {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
  return makeSeamless(ctx, buffer, 0.25);
}

function makeWhiteNoise(ctx, seconds) {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buffer;
}

/**
 * Turn any recording into a click-free loop: trim near-silent ends (MP3
 * encoder padding) and equal-power crossfade the tail into the head.
 */
function makeSeamless(ctx, buffer, fadeSeconds = 0.6) {
  const ch = buffer.numberOfChannels;
  const src = buffer.getChannelData(0);
  const thr = 0.0015;
  let a = 0;
  let b = src.length - 1;
  while (a < src.length && Math.abs(src[a]) < thr) a++;
  while (b > a && Math.abs(src[b]) < thr) b--;
  const n = b - a + 1;
  const X = Math.min(Math.floor(fadeSeconds * buffer.sampleRate), Math.floor(n / 3));
  if (n < 2048 || X < 64) return buffer;
  const L = n - X;
  const out = ctx.createBuffer(ch, L, buffer.sampleRate);
  for (let c = 0; c < ch; c++) {
    const s = buffer.getChannelData(c);
    const o = out.getChannelData(c);
    o.set(s.subarray(a + X, a + L)); // o[j] = s[a + j + X] up to the crossfade
    for (let j = L - X; j < L; j++) {
      const k = j - (L - X);
      const t = k / X;
      o[j] = s[a + j + X] * Math.cos(t * Math.PI * 0.5) + s[a + k] * Math.sin(t * Math.PI * 0.5);
    }
  }
  return out;
}

/** Fallback single wheel-over-joint impact: a hard steel transient + a short sleeper "thud". */
function makeSynthPointMotor(ctx) {
  const dur = 0.28;
  const len = Math.floor(ctx.sampleRate * dur);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  const sr = ctx.sampleRate;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    // Electric point-motor whine (0..0.21s) followed by heavy steel blade-lock clunk (0.21..0.28s)
    const motorEnv = t < 0.21 ? Math.sin((t / 0.21) * Math.PI) * 0.25 : 0;
    const motor = (Math.sin(2 * Math.PI * 195 * t) + 0.5 * Math.sin(2 * Math.PI * 390 * t)) * motorEnv;
    const clunkT = t - 0.21;
    const clunkEnv = clunkT >= 0 ? Math.exp(-clunkT * 42) : 0;
    const clunk = (Math.sin(2 * Math.PI * 115 * clunkT) * 0.65 + (Math.random() * 2 - 1) * 0.35) * clunkEnv;
    d[i] = Math.max(-1, Math.min(1, motor + clunk));
  }
  return buffer;
}

function makeSynthImpact(ctx, variant, heavy = false) {
  const len = Math.floor(ctx.sampleRate * 0.32);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  const sr = ctx.sampleRate;
  const f1 = [620, 560, 690, 590][variant % 4] * (heavy ? 0.8 : 1);
  const f2 = [1480, 1710, 1390, 1620][variant % 4] * (heavy ? 0.85 : 1);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const n = Math.random() * 2 - 1;
    lp += (n - lp) * 0.35; // softened noise for the impact body
    const crack = lp * Math.exp(-t * 160);
    const ring = (Math.sin(2 * Math.PI * f1 * t) * 0.5 + Math.sin(2 * Math.PI * f2 * t) * 0.22) * Math.exp(-t * 42);
    const thud = Math.sin(2 * Math.PI * (78 - 25 * t) * t) * Math.exp(-t * 26) * (heavy ? 1.3 : 0.95);
    d[i] = (crack * 0.9 + ring * 0.55 + thud) * 0.6;
  }
  return buffer;
}

function rand(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/** A failed audio call is logged, never left as an unhandled promise rejection. */
const warnFailure = (what) => (err) => console.warn(`Audio ${what} failed:`, err?.message ?? err);

// ------------------------------------------------------------------ engine
class AudioEngine {
  ctx = null;
  ready = false;
  buffers = {};
  demandLoaded = new Set(); // ON_DEMAND groups already requested (loadOnDemand)
  rail = { rollExt: [], rollInt: [], jointExt: [], jointInt: [], turnout: [], squeal: null, brakeSqueal: null, locoIdle: null, locoBlower: null, locoCompressor: null };
  voices = 0; // one-shots playing or scheduled (MAX_VOICES; see countVoice)
  // the one onended handler every counted one-shot shares (no closure per sound)
  voiceEnded = () => {
    this.voices--;
  };
  axles = [];
  axleState = [];
  lastFront = null;
  lastDir = 1;
  coachType = null;
  hornOn = false;
  hornVoice = null;
  horns = {}; // loaded horns by id (the player horn in use, plus the distant horns once an AI train is near)
  hornIndex = null; // every horns.json entry, with `order`, as soon as the index has loaded (pause-menu picker)
  lastBrake = 0;
  lastReleaseSound = -10;
  lastAnnouncementTime = -100;
  announcer = createAnnouncer();
  announcementChime = null;
  announcePending = false;
  announceRun = 0;
  diesel = null;
  lastPassbyTime = -100;
  lastAiHornTime = -100;
  nextHonk = 4;
  lastLever = 0;
  stopClunkArmed = false;
  pulses = 0;
  perspectiveKey = 'exterior';

  init() {
    if (this.ctx) {
      this.ctx.resume().catch(warnFailure('resume'));
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return; // very old browser: play silently
    const ctx = (this.ctx = new Ctx({ latencyHint: 'interactive' }));

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 6;
    limiter.ratio.value = 10;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    this.master.connect(limiter).connect(ctx.destination);

    const bus = (lp) => {
      const g = ctx.createGain();
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lp;
      f.Q.value = 0.5;
      g.connect(f).connect(this.master);
      return { in: g, gain: g, filter: f };
    };
    this.trainBus = bus(16000);
    this.locoBus = bus(16000);
    this.ambBus = bus(18000);
    // Stereo spatial panners for player loco/horn and passing AI trains
    if (ctx.createStereoPanner) {
      this.locoPan = ctx.createStereoPanner();
      this.locoPan.pan.value = 0;
      this.locoBus.filter.disconnect(this.master);
      this.locoBus.filter.connect(this.locoPan).connect(this.master);

      this.hornBus = ctx.createGain();
      this.hornBus.gain.value = 1;
      this.hornBus.connect(this.locoPan);

      this.aiPassPan = ctx.createStereoPanner();
      this.aiPassPan.pan.value = 0;
      this.aiPassPan.connect(this.ambBus.in);

      // Dedicated distance-attenuated gain for AI one-shots (horns & pass-by recordings)
      // so sounds fade out smoothly as soon as a passing train moves away or leaves sight.
      this.aiPassOneShotGain = ctx.createGain();
      this.aiPassOneShotGain.gain.value = 1;
      this.aiPassOneShotGain.connect(this.aiPassPan);
    } else {
      this.locoPan = null;
      this.hornBus = ctx.createGain();
      this.hornBus.gain.value = 1;
      this.hornBus.connect(this.master);
      this.aiPassPan = null;
      this.aiPassOneShotGain = ctx.createGain();
      this.aiPassOneShotGain.gain.value = 1;
      this.aiPassOneShotGain.connect(this.ambBus.in);
    }
    this.roofBus = ctx.createGain();
    this.roofBus.connect(this.master);
    // Tunnel echo: the train and loco buses feed a short slap-back delay
    this.echoSend = ctx.createGain();
    this.echoSend.gain.value = 0;
    const echo = ctx.createDelay(0.5);
    echo.delayTime.value = 0.075;
    const echoFb = ctx.createGain();
    echoFb.gain.value = 0.42;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = 'lowpass';
    echoLp.frequency.value = 2400;
    this.trainBus.filter.connect(this.echoSend);
    this.locoBus.filter.connect(this.echoSend);
    this.echoSend.connect(echo).connect(echoLp).connect(this.master);
    echoLp.connect(echoFb).connect(echo);
    this.uiBus = ctx.createGain();
    this.uiBus.connect(this.master);

    this.brown = makeBrownNoise(ctx, 4);
    this.white = makeWhiteNoise(ctx, 2);

    // Synth rolling fallback (brown noise = rumble, never hiss); stopped once exterior beds load
    this.synthRoll = this.loopVoice(this.brown, this.trainBus.in, { filter: 'lowpass', freq: 250 });

    // Sea surf: made on the first frame with water nearby (makeSea)

    // Loco machinery (synth layers; recordings replace them when available)
    // Transformer hum: 100 Hz and its harmonics. One oscillator with the same
    // partials as a PeriodicWave (unnormalized, so the levels are exactly these);
    // the prefixed webkitAudioContext may ignore disableNormalization, so it
    // keeps one sine oscillator per partial. Oscillators start/sleep on demand.
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    this.hum.connect(this.locoBus.in);
    const HUM = [
      [100, 0.55],
      [200, 0.3],
      [300, 0.16],
      [400, 0.06],
    ];
    if (Ctx === window.AudioContext && ctx.createPeriodicWave) {
      const real = new Float32Array(HUM.length + 1);
      const imag = new Float32Array(HUM.length + 1);
      HUM.forEach(([, g], i) => (imag[i + 1] = g)); // sine partials (k × 100 Hz)
      this.humWave = ctx.createPeriodicWave(real, imag, { disableNormalization: true });
      this.humBaseFreq = HUM[0][0];
      this.humPartials = null;
    } else {
      this.humWave = null;
      this.humPartials = HUM.map(([f, g]) => {
        const og = ctx.createGain();
        og.gain.value = g;
        og.connect(this.hum);
        return [f, og];
      });
    }
    this.humOscs = [];
    this.humQuietSince = null;
    this.blower = this.loopVoice(this.brown, this.locoBus.in, { filter: 'bandpass', freq: 420, q: 0.7 });
    this.compressor = this.loopVoice(this.brown, this.locoBus.in, { filter: 'lowpass', freq: 220 });
    this.compressorLfo = ctx.createOscillator();
    this.compressorLfo.type = 'square';
    this.compressorLfo.frequency.value = 6.5;
    this.compressorLfoGain = ctx.createGain();
    this.compressorLfoGain.gain.value = 0;
    this.compressorLfo.connect(this.compressorLfoGain).connect(this.compressor.gain.gain);
    this.compressorLfo.start();

    // three-phase converter tone: carrier + two sidebands (started when TE rises, slept when quiet)
    this.inverter = ctx.createGain();
    this.inverter.gain.value = 0;
    const invFilter = ctx.createBiquadFilter();
    invFilter.type = 'bandpass';
    invFilter.frequency.value = 900;
    invFilter.Q.value = 0.4;
    this.inverter.connect(invFilter).connect(this.locoBus.in);
    this.invChannelGains = [0.55, 0.22, 0.22].map((g) => {
      const og = ctx.createGain();
      og.gain.value = g;
      og.connect(this.inverter);
      return og;
    });
    this.invOsc = [];
    this.invQuietSince = null;
    this.jointPanBins = ctx.createStereoPanner
      ? Array.from({ length: JOINT_PAN_BINS }, (_, i) => {
          const p = ctx.createStereoPanner();
          p.pan.value = -1 + (2 * i) / (JOINT_PAN_BINS - 1);
          p.connect(this.trainBus.in);
          return p;
        })
      : null;

    // Brake air hiss (A9 exhaust) — high-passed noise
    this.hiss = this.loopVoice(this.white, this.locoBus.in, { filter: 'highpass', freq: 2600 });

    // Squeals (synth fallbacks): flange squeal and brake-block squeal; stopped once the recordings load
    this.flange = this.makeSqueal([2850, 4120, 5600]);
    this.brakeSq = this.makeSqueal([1930, 3870]);

    // Horn synth fallback: made on first use, only while no horn recording has loaded (hornSynth)

    this.announcementGain = ctx.createGain();
    this.announcementGain.gain.value = 0;
    this.announcementGain.connect(this.ambBus.in);

    this.synthJoints = [0, 1, 2, 3].map((v) => makeSynthImpact(ctx, v));
    this.synthFrog = [0, 1].map((v) => makeSynthImpact(ctx, v, true));
    this.synthPointMotor = makeSynthPointMotor(ctx);

    this.ready = true;
    this.burstHiss();
    this.loadSamples().catch(warnFailure('loadSamples'));
  }

  /**
   * A looping source → filter → gain (gain starts at 0). The source can be
   * stopped while silent and restarted (fadeVoice); `head` is the node it
   * feeds. fromStart: restart at the start of the loop instead of anywhere.
   */
  loopVoice(buffer, dest, { filter, freq = 1000, q = 0.7, rate = 1 } = {}) {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    let f = null;
    if (filter) {
      f = ctx.createBiquadFilter();
      f.type = filter;
      f.frequency.value = freq;
      f.Q.value = q;
      f.connect(gain);
    }
    gain.connect(dest);
    const voice = { src: null, gain, filter: f, head: f ?? gain, buffer, rate, fromStart: false, quietSince: null };
    this.wakeVoice(voice, rate);
    return voice;
  }

  /** (Re)start a loop voice's source, at a random point of the loop (or its start), at playback rate `rate`. */
  wakeVoice(voice, rate = voice.rate) {
    voice.onWake?.();
    const src = this.ctx.createBufferSource();
    src.buffer = voice.buffer;
    src.loop = true;
    src.playbackRate.value = rate;
    src.connect(voice.head);
    src.start(0, voice.fromStart ? 0 : Math.random() * Math.max(0, voice.buffer.duration - 0.1));
    voice.src = src;
    voice.quietSince = null;
  }

  /** Stop a loop voice's source (its gain has long been ~0); wakeVoice restarts it. */
  sleepVoice(voice) {
    try {
      voice.src.stop();
    } catch {
      /* already stopped */
    }
    voice.src.disconnect();
    voice.src = null;
    voice.quietSince = null;
    voice.onSleep?.();
  }

  wakeHum() {
    if (this.humOscs.length || !this.ctx) return;
    const ctx = this.ctx;
    if (this.humWave) {
      const o = ctx.createOscillator();
      o.setPeriodicWave(this.humWave);
      o.frequency.value = this.humBaseFreq;
      o.connect(this.hum);
      o.start();
      this.humOscs = [o];
    } else if (this.humPartials) {
      this.humOscs = this.humPartials.map(([f, og]) => {
        const o = ctx.createOscillator();
        o.frequency.value = f;
        o.connect(og);
        o.start();
        return o;
      });
    }
    this.humQuietSince = null;
  }

  sleepHum() {
    for (const o of this.humOscs) {
      try {
        o.stop();
      } catch {
        /* already stopped */
      }
      o.disconnect();
    }
    this.humOscs = [];
    this.humQuietSince = null;
  }

  wakeInv(f0, f1, f2) {
    if (this.invOsc.length || !this.ctx) return;
    const freqs = [f0, f1, f2];
    this.invOsc = this.invChannelGains.map((og, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freqs[i];
      o.connect(og);
      o.start();
      return o;
    });
    this.invQuietSince = null;
  }

  sleepInv() {
    for (const o of this.invOsc) {
      try {
        o.stop();
      } catch {
        /* already stopped */
      }
      o.disconnect();
    }
    this.invOsc = [];
    this.invQuietSince = null;
  }

  /**
   * Fade a loop voice to `level` (setTargetAtTime with time constant tau).
   * While the target stays silent for SLEEP_TAUS × tau the source is stopped;
   * when it rises again the source restarts (at `rate`) and fades in from
   * silence exactly as before.
   */
  fadeVoice(voice, level, now, tau, rate = voice?.rate) {
    if (!voice) return;
    if (level > SILENT) {
      voice.quietSince = null;
      if (!voice.src) this.wakeVoice(voice, rate);
    } else if (voice.src) {
      if (voice.quietSince === null) voice.quietSince = now;
      else if (now - voice.quietSince > SLEEP_TAUS * tau) this.sleepVoice(voice);
    }
    setT(voice.gain.gain, level, now, tau);
  }

  /** Stop a loop voice for good and unhook it. */
  dropVoice(voice) {
    if (voice.src) this.sleepVoice(voice);
    voice.gain.disconnect();
  }

  /**
   * A synth fallback that a recording has replaced: fade `gains` to 0 with
   * time constant tau (as update() did), then stop `sources` and unhook `outs`.
   */
  retire(sources, gains, outs, tau) {
    const now = this.ctx.currentTime;
    for (const g of gains) {
      forgetT(g);
      g.setTargetAtTime(0, now, tau);
    }
    const end = now + Math.max(0.5, tau * 10);
    sources.forEach((s, i) => {
      s.stop(end);
      if (i === 0)
        s.onended = () => {
          for (const n of [...sources, ...outs]) n.disconnect();
        };
    });
  }

  makeSqueal(freqs) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(this.trainBus.in);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.3;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 25;
    lfo.connect(lfoGain);
    lfo.start();
    const oscs = [lfo];
    freqs.forEach((f, i) => {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      lfoGain.connect(o.frequency);
      const og = ctx.createGain();
      og.gain.value = 0.5 / (i + 1);
      o.connect(og).connect(g);
      o.start();
      oscs.push(o);
    });
    return { gain: g, sample: null, oscs };
  }

  /** Sea surf (synthesized): low-passed rumble swelling with slow "waves". A loop voice (fadeVoice). */
  makeSea() {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const wave = ctx.createGain();
    wave.gain.value = 0.55;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 0.45;
    lfoAmt.connect(wave.gain);
    const level = ctx.createGain();
    level.gain.value = 0;
    f.connect(wave).connect(level).connect(this.ambBus.in);
    const voice = {
      src: null,
      gain: level,
      filter: f,
      head: f,
      buffer: this.brown,
      rate: 1,
      fromStart: false,
      quietSince: null,
      lfo: null,
      onWake: () => {
        if (voice.lfo) return;
        const o = ctx.createOscillator();
        o.frequency.value = 0.09;
        o.connect(lfoAmt);
        o.start();
        voice.lfo = o;
      },
      onSleep: () => {
        if (!voice.lfo) return;
        try {
          voice.lfo.stop();
        } catch {
          /* already stopped */
        }
        voice.lfo.disconnect();
        voice.lfo = null;
      },
    };
    this.wakeVoice(voice);
    return voice;
  }

  /** The synthesized three-chime horn (gain node), made the first time it is needed. */
  hornSynth() {
    if (this.hornGain) return this.hornGain;
    const ctx = this.ctx;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 2200;
    hornFilter.connect(this.hornGain).connect(this.locoBus.in);
    this.hornOscs = HORN.synthFrequencies.map((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.connect(hornFilter);
      osc.start();
      return osc;
    });
    return this.hornGain;
  }

  /** A horn recording is playing: the synth horn (if it was ever made) is not needed any more. */
  dropHornSynth() {
    if (!this.hornGain) return;
    this.retire(this.hornOscs, [this.hornGain.gain], [this.hornGain], 0.12);
    this.hornGain = null;
    this.hornOscs = null;
  }

  async fetchBuffer(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return this.ctx.decodeAudioData(await res.arrayBuffer());
  }

  /**
   * Fetch + decode without blocking the game. First wave: the rail recordings
   * and the player horn (most important). Then the fixed files every run needs
   * at once. Condition-only sounds (ON_DEMAND) wait for their trigger
   * (requestOnDemand); AUDIO_FILES.horn only if the horn library fails.
   */
  async loadSamples() {
    const index = (url, unwrap) =>
      fetch(url)
        .then((res) => (res.ok ? res.json() : []))
        .then((d) => (Array.isArray(d) ? d : unwrap(d)))
        .then((list) => (Array.isArray(list) ? list : []))
        .catch(() => []);
    this.railPlan = index(RAIL_INDEX_URL, (d) => d.sounds ?? d.files).then(planRailSounds);
    this.hornIndexReady = index(HORN_INDEX_URL, (d) => d.horns).then((list) => list.map((e, order) => ({ ...e, order })));
    this.firstWave = Promise.all([this.loadRail(), this.loadHorns()]);
    await this.firstWave;
    const onDemand = new Set(Object.values(ON_DEMAND).flat());
    const entries = Object.entries(AUDIO_FILES).filter(([key]) => key !== 'horn' && !onDemand.has(key));
    await Promise.all(entries.map(([key, url]) => this.loadBuffer(key, url)));
    this.amb = {};
    this.addLoopVoices([...LOOPED]); // includes any ON_DEMAND loop that arrived first
    if (isTauri()) this.preloadAmbientGroups();
  }

  /** Preload core ambient ON_DEMAND groups in staggered batches on desktop so mid-drive triggers never hitch. */
  preloadAmbientGroups() {
    const yieldBatch = () =>
      new Promise((resolve) => {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 250 });
        else setTimeout(resolve, 80);
      });
    (async () => {
      for (const batch of TAURI_AMBIENT_BATCHES) {
        if (!this.ctx || !this.ready) return;
        await Promise.all(batch.map((group) => this.loadOnDemand(group)));
        await yieldBatch();
      }
    })().catch((err) => console.warn('Ambient preload failed:', err?.message));
  }

  /** Start a (silent) loop voice for each looped recording that has loaded and has none yet. */
  addLoopVoices(keys) {
    const a = this.amb;
    if (!a) return; // loadSamples makes them all once the fixed files are in
    const dest = { rainRoof: this.roofBus, wind: this.trainBus.in, buzzer: this.uiBus };
    for (const key of keys) {
      if (!LOOPED.has(key) || a[key] || !this.buffers[key]) continue;
      a[key] = this.loopVoice(this.buffers[key], dest[key] ?? this.ambBus.in);
      // the bell and the buzzer start from the top when they restart after sleeping (fadeVoice)
      if (key === 'lcBell' || key === 'buzzer') a[key].fromStart = true;
    }
  }

  /** Fetch + decode one AUDIO_FILES entry into this.buffers (loops made seamless). */
  async loadBuffer(key, url) {
    try {
      const buf = await this.fetchBuffer(url);
      this.buffers[key] = LOOPED.has(key) ? makeSeamless(this.ctx, buf, key === 'buzzer' ? 0.05 : 0.8) : buf;
    } catch (err) {
      console.warn(`Audio "${key}" unavailable:`, err.message);
    }
  }

  /**
   * Load an ON_DEMAND group (audioManifest.js) the first time it is needed, so
   * players who never meet that condition never download those recordings.
   * Voices start at gain 0; updateAmbience fades them in as before.
   */
  loadOnDemand(group) {
    if (!this.ctx || !this.ready) return null;
    this.demandPromises ??= new Map();
    if (this.demandLoaded.has(group)) return this.demandPromises.get(group) ?? null;
    const keys = ON_DEMAND[group];
    if (!keys) return null;
    if (group === 'kids' && this.ambienceMode === 'off') return null; // playKids is silent then; asked again each frame
    this.demandLoaded.add(group);
    const p = (async () => {
      await this.firstWave; // asked in the first seconds: the rail recordings and the horn still go first
      if (group === 'aiPass') await this.loadAiPass();
      else await Promise.all(keys.map((key) => (this.buffers[key] ? null : this.loadBuffer(key, AUDIO_FILES[key]))));
      this.addLoopVoices(keys); // one-shots (thunder, honks, kids) need no voice
    })().catch((err) => console.warn(`Audio group "${group}" failed:`, err.message));
    this.demandPromises.set(group, p);
    return p;
  }

  /**
   * Fetch each ON_DEMAND group shortly before it can first be heard. Cheap: a
   * group's check stops once it has been requested. e = the live environment.
   */
  requestOnDemand(env, v, front, L, now) {
    const asked = this.demandLoaded;
    const e = env.env ?? NO_ENV;
    const quiet = env.ambienceMode === 'off'; // birds, insects and kids are silent then
    if (!asked.has('rain') && e.rain > 0.005) this.loadOnDemand('rain');
    if (!asked.has('night') && !quiet && e.night > 0.005) this.loadOnDemand('night');
    // birds are × (1 − night): a run that starts at night skips them until the sky lightens
    if (!asked.has('day') && !quiet && e.night < 0.995 && e.timeKey !== 'night') this.loadOnDemand('day');
    // the wind is silent below ~4 m/s: from 0.5 m/s it takes several seconds to get there
    if (!asked.has('wind') && v >= 0.5) this.loadOnDemand('wind');
    // traffic/honks/bell: a road within ~1.6 km of the listener, or a level crossing
    // within 2 km of the train (its gates close 600–650 m ahead) or already ringing
    if (!asked.has('road') && (env.lcBell || (env.lcDistance ?? Infinity) < 2000 || this.roadNear(env, L.s, now))) this.loadOnDemand('road');
    // pass-by recordings and distant horns: an opposing train within 4 km (it starts
    // running only ≥ 2.5 km from the train, so there are always tens of seconds to spare)
    if (!asked.has('aiPass') && (this.aiTrainNear(env.aiTrains, front, L.s, 4000) || this.aiTrainNear(env.extraAi, front, L.s, 4000))) this.loadOnDemand('aiPass');
    if (!asked.has('interiorRide') && env.cameraMode === 'interior') this.loadOnDemand('interiorRide');
  }

  /**
   * Is there a road within ~1.6 km of route position s? (roadProximity is > 0
   * within 250 m of the road.) The 9-point scan runs at most every 0.5 s
   * (audio clock `now`): a road is found ≥ 1.6 km out, far more than 0.5 s ahead.
   */
  roadNear(env, s, now) {
    if ((env.roadProximity ?? 0) > 0) return true;
    const at = env.roadProximityAt;
    if (!at) return false;
    if (now - (this.roadScanAt ?? -Infinity) < 0.5) return false;
    this.roadScanAt = now;
    // the non-zero zone is ≥ 500 m long, so samples 400 m apart cannot step over it
    for (let d = -1600; d <= 1600; d += 400) if (at(s + d) > 0) return true;
    return false;
  }

  /** Is a running AI train within `range` m (along the line) of the train or the listener? */
  aiTrainNear(trains, front, s, range) {
    for (const tr of trains ?? []) {
      if (tr.state !== 'running') continue;
      const a = tr.dir === 1 ? tr.front - tr.length : tr.front;
      const b = a + tr.length;
      if (Math.abs(s - nearestOnSpan(s, a, b)) < range || Math.abs(front - nearestOnSpan(front, a, b)) < range) return true;
    }
    return false;
  }

  /**
   * The rail recordings from rail/sounds.json (see audioManifest.js). Which
   * files to fetch is decided from the index first (railSounds.js): files that
   * match no rule, duplicate beds and spare copies of single sounds are never
   * downloaded; pass-by recordings wait for the aiPass group.
   */
  async loadRail() {
    const plan = await this.railPlan;
    const r = this.rail;
    await Promise.all(plan.filter((p) => !p.group).map((p) => this.loadRailSound(p)));
    // one bed per speed band (alphabetically first wins a tie, e.g. roll-ext-fast over -fast-b)
    const sortBands = (list) => {
      list.sort((a, b) => a.speed - b.speed || a.name.localeCompare(b.name));
      for (let i = list.length - 1; i > 0; i--) if (list[i].speed === list[i - 1].speed) list.splice(i, 1);
      return list;
    };
    sortBands(r.rollExt);
    sortBands(r.rollInt);
    // one looping voice per bed band, all running, crossfaded by speed
    const mk = (list) => list.map((band) => ({ ...band, voice: this.loopVoice(band.buffer, this.trainBus.in) }));
    this.bedsExt = mk(r.rollExt);
    this.bedsInt = mk(r.rollInt);
    if (r.squeal) this.flange.sample = this.loopVoice(r.squeal, this.trainBus.in);
    if (r.brakeSqueal) this.brakeSq.sample = this.loopVoice(r.brakeSqueal, this.trainBus.in);
    if (r.locoIdle) this.locoIdle = this.loopVoice(r.locoIdle, this.locoBus.in);
    if (r.locoBlower) this.locoBlower = this.loopVoice(r.locoBlower, this.locoBus.in);
    if (r.locoCompressor) this.locoCompressor = this.loopVoice(r.locoCompressor, this.locoBus.in);
    this.retireSynthFallbacks();
    if (r.rollExt.length || r.jointExt.length) {
      console.info(`Rail audio: ${r.rollExt.length} exterior beds, ${r.rollInt.length} interior beds, ${r.jointExt.length}+${r.jointInt.length} joint impacts, ${r.turnout.length} turnout`);
    }
  }

  /**
   * Stop each synth fallback whose recording has loaded (they used to run at
   * gain 0 all game). A recording that failed leaves its synth in place, so
   * the game is never silent. The fades are the ones update() used to apply.
   */
  retireSynthFallbacks() {
    if (this.synthRoll && this.bedsExt.length) {
      // (with exterior beds, every view has a bed set: the synth roll is never used again)
      const v = this.synthRoll;
      this.retire([v.src], [v.gain.gain], [v.gain], 0.3);
      this.synthRoll = null;
    }
    if (this.blower && this.locoBlower) {
      const v = this.blower;
      this.retire([v.src], [v.gain.gain], [v.gain], 0.5);
      this.blower = null;
    }
    if (this.compressor && this.locoCompressor) {
      // update() never faded this one out (it kept the level it had while the files loaded)
      const v = this.compressor;
      this.retire([v.src, this.compressorLfo], [v.gain.gain, this.compressorLfoGain.gain], [v.gain, this.compressorLfoGain], 0.6);
      this.compressor = this.compressorLfo = this.compressorLfoGain = null;
    }
    for (const sq of [this.flange, this.brakeSq]) {
      if (!sq.sample || !sq.oscs) continue;
      this.retire(sq.oscs, [sq.gain.gain], [sq.gain], 0.1);
      sq.oscs = null;
    }
  }

  /** Fetch + decode one planned rail recording into its slot; a single slot tries its alternates if it fails. */
  async loadRailSound(p) {
    for (const item of [p, ...p.alternates]) {
      try {
        this.storeRailSound(item, await this.fetchBuffer(audioUrl(`rail/${item.file}`)));
        return;
      } catch (err) {
        console.warn(`Rail sound "${item.file}" unavailable:`, err.message);
      }
    }
  }

  /** Store a decoded rail recording under the slot railSounds.js classified it as. */
  storeRailSound({ slot, name, speed, entry }, buf) {
    const r = this.rail;
    const seamless = (fade) => makeSeamless(this.ctx, buf, fade);
    switch (slot) {
      case 'rollExt':
      case 'rollInt':
        r[slot].push({ buffer: seamless(1.0), speed: speed ?? 70, name });
        break;
      case 'jointExt':
      case 'jointInt':
      case 'turnout':
        r[slot].push(buf);
        break;
      case 'brakeSqueal':
        r.brakeSqueal = seamless(0.3);
        break;
      case 'squeal':
        r.squeal = seamless(0.4);
        break;
      case 'passby':
        (r.passby ??= []).push({ name, buf, containsHorn: entry.containsHorn === true });
        break;
      case 'hornOnboard':
        this.buffers.hornOnboard = buf;
        break;
      case 'locoIdle':
      case 'locoBlower':
        r[slot] = seamless(0.6);
        break;
      case 'locoCompressor':
        r.locoCompressor = seamless(0.4);
        break;
    }
  }

  /**
   * The aiPass group: the rail pass-by recordings, the distant horns, and the
   * fallback train-passby-india.mp3 only if no rail pass-by recording loaded.
   */
  async loadAiPass() {
    const [plan, hornIndex] = await Promise.all([this.railPlan, this.hornIndexReady]);
    await Promise.all([...plan.filter((p) => p.group === 'aiPass').map((p) => this.loadRailSound(p)), ...hornIndex.filter((h) => h.kind === 'distant').map((h) => this.loadHorn(h))]);
    this.rail.passby?.sort((a, b) => a.name.localeCompare(b.name));
    if (!this.rail.passby?.length) await this.loadBuffer('passby', AUDIO_FILES.passby);
  }

  /** True when a one-shot may start now (MAX_VOICES): callers check before they build a source. */
  canVoice() {
    return this.voices < MAX_VOICES;
  }

  /** Count a started one-shot as a voice until it ends (one shared onended handler). */
  countVoice(src) {
    this.voices++;
    src.onended = this.voiceEnded;
  }

  playOneShot(buffer, level, dest = this.master, { rate = 1, when = 0, pan = 0 } = {}) {
    if (!this.ready || !buffer || !this.canVoice()) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = level;
    let node = src.connect(g);
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      node = node.connect(p);
    }
    node.connect(dest);
    src.start(when || ctx.currentTime);
    this.countVoice(src);
    return src;
  }

  // ----------------------------------------------------------- horns
  /**
   * The horn library index (horns/horns.json). Only the player horn in use is
   * loaded (syncHorn); distant horns come with the aiPass group. With no
   * player horn listed, the original recording (AUDIO_FILES.horn) is fetched.
   */
  async loadHorns() {
    this.hornIndex = await this.hornIndexReady;
    if (!this.hornIndex.some((h) => h.kind !== 'distant')) {
      await this.loadFallbackHorn();
      return;
    }
    this.syncHorn(); // the choice is known once the first update has run (normally long before the index arrives)
    await this.hornPending;
  }

  /** Make sure the horn hornRecording() wants is loaded or loading. Called when the index arrives and every update. */
  syncHorn() {
    if (!this.hornIndex || !this.updated) return;
    const id = this.wantedHornId();
    if (id === this.hornSyncedId) return;
    this.hornSyncedId = id;
    const e = this.hornIndex.find((h) => h.id === id);
    if (!e) return; // no player horn listed: loadHorns fetched the original recording
    this.hornPending = this.loadHorn(e)
      .then((ok) => {
        if (ok) this.evictHorns();
        // the wanted horn failed (both files) and no other player horn is loaded: the original recording
        else if (!Object.values(this.horns).some((h) => h.kind !== 'distant')) return this.loadFallbackHorn();
      })
      .catch(warnFailure('horn'));
  }

  /**
   * Free the buffers of player horns the player has switched away from (each is
   * several MB and used to stay in memory for the whole session). Runs once the
   * wanted horn has loaded, so until then the previous horn keeps playing. Distant
   * horns stay (aiPass). A sound already playing keeps its own reference.
   */
  evictHorns() {
    const keep = this.wantedHornId();
    const wanted = this.horns[keep];
    if (!wanted) return;
    for (const id of Object.keys(this.horns)) {
      if (id === keep || this.horns[id].kind === 'distant') continue;
      delete this.horns[id];
      this.hornLoads?.delete(id); // picking it again fetches it again
    }
    if (this.lastHorn && this.lastHorn !== wanted) this.lastHorn = null;
  }

  /**
   * Start loading a horn as it is picked in the pause menu (while paused update()
   * may not run until Resume). id = a horns.json id, or null for the default.
   */
  preloadHorn(id) {
    const e = this.hornIndex?.find((h) => h.id === id) ?? this.hornIndex?.find((h) => h.kind !== 'distant');
    if (e) this.loadHorn(e).catch(warnFailure('horn preload'));
  }

  /** Id of the horn the player should hear: the chosen one if listed, else the first `player` entry of horns.json. */
  wantedHornId() {
    const list = this.hornIndex ?? [];
    if (this.hornChoice != null && list.some((h) => h.id === this.hornChoice)) return this.hornChoice;
    return list.find((h) => h.kind !== 'distant')?.id ?? null;
  }

  /** Load one horns.json entry (once): `file`, else `fallbackFile` (e.g. the WAV if FLAC can't be decoded). Resolves true if loaded. */
  loadHorn(e) {
    this.hornLoads ??= new Map();
    if (!this.hornLoads.has(e.id)) this.hornLoads.set(e.id, this.fetchHorn(e));
    return this.hornLoads.get(e.id);
  }

  async fetchHorn(e) {
    const files = [e.file, e.fallbackFile].filter(Boolean);
    for (const file of files) {
      try {
        const buf = await this.fetchBuffer(audioUrl(`horns/${String(file).replace(/^.*\//, '')}`));
        const short = e.shortFile ? await this.fetchBuffer(audioUrl(`horns/${String(e.shortFile).replace(/^.*\//, '')}`)).catch(() => null) : null;
        const loopStart = Number(e.loopStart);
        const loopEnd = Number(e.loopEnd);
        const ok = Number.isFinite(loopStart) && Number.isFinite(loopEnd) && loopEnd - loopStart > 0.2 && loopEnd < buf.duration;
        this.horns[e.id] = { ...e, buf, short, loopStart: ok ? loopStart : buf.duration * 0.3, loopEnd: ok ? loopEnd : buf.duration * 0.7 };
        return true;
      } catch (err) {
        console.warn(`Horn "${e.id}" (${file}) unavailable:`, err.message);
      }
    }
    return false;
  }

  /** The original horn recording (horn-india.mp3), fetched only if the horn library cannot supply a player horn. */
  loadFallbackHorn() {
    return (this.fallbackHornLoad ??= this.loadBuffer('horn', AUDIO_FILES.horn));
  }

  /**
   * The player's horn recording: the wanted one (chosen, else the first player
   * horn of horns.json); while a newly picked horn is still loading, the one in
   * use so far; else any loaded player horn; else the original; else null (synth).
   */
  hornRecording() {
    const wanted = this.horns[this.wantedHornId()];
    if (wanted) return (this.lastHorn = wanted);
    if (this.lastHorn) return this.lastHorn;
    // the first loaded player horn in horns.json order (files load in parallel, so not insertion order)
    const player = Object.values(this.horns)
      .filter((h) => h.kind !== 'distant')
      .sort((a, b) => a.order - b.order)[0];
    if (player) return player;
    // the original recording: no measured release, so it simply fades out
    return this.buffers.horn ? { buf: this.buffers.horn, loopStart: HORN.loopStart, loopEnd: HORN.loopEnd, releaseS: 0 } : null;
  }

  /**
   * Start the horn. The recording plays its natural attack, then loops its
   * steady part for as long as H is held (see hornStop for the release).
   */
  hornStart(now) {
    if (this.hornVoice) this.hornStop(now);
    const inCoach = this.perspectiveKey.startsWith('interior');
    const hornDest = this.hornBus ?? this.locoPan ?? this.master;
    // Route all horns through hornBus so Camera 5 (orbit) and Camera 2 (interior)
    // hear loud, crisp horns with realistic long-range falloff instead of locoBus attenuation.
    if (inCoach && this.buffers.hornOnboard) {
      const buf = this.buffers.hornOnboard;
      this.hornVoice = this.startHornVoice(
        { buf, loopStart: Math.min(1.2, buf.duration * 0.2), loopEnd: Math.max(1.7, buf.duration - 1.0), releaseS: 0 },
        MIX.horn * 1.9,
        hornDest,
        now,
      );
      return;
    }
    const h = this.hornRecording();
    if (!h) {
      this.hornSynth().gain.setTargetAtTime(MIX.hornSynth * (inCoach ? 1.4 : 1), now, 0.03);
      return;
    }
    this.dropHornSynth();
    const baseLevel = MIX.horn * (Number(h.gain) || 1);
    const level = inCoach ? baseLevel * 1.15 : baseLevel;
    this.hornVoice = this.startHornVoice(h, level, hornDest, now);
  }

  startHornVoice(h, level, dest, now) {
    const src = this.ctx.createBufferSource();
    src.buffer = h.buf;
    src.loop = true;
    src.loopStart = h.loopStart;
    src.loopEnd = h.loopEnd;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, now);
    src.connect(g).connect(dest);
    src.start(now);
    return { src, g, h, level, dest };
  }

  /**
   * Release. A horn from the library has a measured natural decay right after
   * its loop (releaseS): crossfade into exactly that much of it and stop —
   * never into whatever else the recording contains. Otherwise a short fade.
   */
  hornStop(now) {
    this.hornGain?.gain.setTargetAtTime(0, now, 0.12);
    const v = this.hornVoice;
    if (!v) return;
    this.hornVoice = null;
    const release = Math.min(Number(v.h.releaseS) || 0, 1.5, v.h.buf.duration - v.h.loopEnd);
    const X = release > 0.05 ? 0.045 : 0.12;
    v.g.gain.cancelScheduledValues(now);
    v.g.gain.setValueAtTime(v.g.gain.value, now);
    v.g.gain.linearRampToValueAtTime(0, now + X);
    v.src.stop(now + X + 0.02);
    if (release > 0.05) {
      const src = this.ctx.createBufferSource();
      src.buffer = v.h.buf;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(v.level, now + X);
      g.gain.setValueAtTime(v.level, now + release * 0.8);
      g.gain.linearRampToValueAtTime(0, now + release);
      src.connect(g).connect(v.dest);
      src.start(now, v.h.loopEnd);
      src.stop(now + release + 0.02);
    }
  }

  /** Another train's horn: a distant recording when available. */
  playAiHorn(level = 0.65) {
    if (!this.ready) return;
    if (this.aiNearDist === undefined || this.aiNearDist > 420) return; // don't trigger horn for distant/passed trains
    const now = this.ctx.currentTime;
    if (now - this.lastAiHornTime < 10) return;
    if (now < (this.aiHornQuietUntil ?? 0)) return; // the pass-by recording already has a horn
    this.lastAiHornTime = now;
    const distant = Object.values(this.horns).filter((h) => h.kind === 'distant');
    const dest = this.aiPassOneShotGain ?? this.aiPassPan ?? this.ambBus.in;
    if (distant.length) {
      const h = distant[Math.floor(Math.random() * distant.length)];
      // a recording made as a train passed already carries its own Doppler: don't shift it again
      const src = this.playOneShot(h.buf, level * 1.2 * (Number(h.gain) || 1), dest, { rate: h.bakedDoppler ? 1 : (this.aiHornRate ?? 1) });
      this.aiHornSrc = h.bakedDoppler ? null : src;
      return;
    }
    const players = Object.values(this.horns).filter((h) => h.kind !== 'distant');
    const buf = players.length ? players[Math.floor(Math.random() * players.length)].buf : this.buffers.horn;
    if (!buf || !this.canVoice()) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = this.aiHornRate ?? 1;
    this.aiHornSrc = src;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(level, now + 0.08);
    g.gain.setValueAtTime(level, now + 1.2);
    g.gain.linearRampToValueAtTime(0, now + 1.8);
    src.connect(g).connect(dest);
    src.start(now);
    src.stop(now + 1.9);
    this.countVoice(src);
  }

  /** Short "pssh" of air (brake release), also played when the journey starts. */
  burstHiss() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const g = this.hiss.gain.gain;
    forgetT(g);
    g.cancelScheduledValues(now);
    g.setValueAtTime(MIX.brakeHiss * 2.5, now);
    // 0.3 s: update()'s own fade (it used to re-send it every frame, which overrode a different constant here)
    g.setTargetAtTime(0, now + 0.3, 0.3);
  }

  setVolume(volume, muted) {
    if (!this.ready) return;
    this.master.gain.setTargetAtTime(muted ? 0 : volume * MIX.master, this.ctx.currentTime, 0.1);
  }

  setPaused(paused) {
    this.paused = paused; // update() does no audio work while paused (every screen but 'playing')
    if (!this.ready) return;
    if (paused) this.ctx.suspend().catch(warnFailure('suspend'));
    else this.ctx.resume().catch(warnFailure('resume'));
  }

  /**
   * Close pass: the air-pressure "thump" when an opposing train's nose goes by
   * a few metres away — a short low rumble with a burst of rushing air.
   */
  playThump(level = 1) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const make = (buffer, type, freq, peak, decay) => {
      if (!this.canVoice()) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(peak * level, now + 0.03);
      g.gain.setTargetAtTime(0, now + 0.05, decay);
      src.connect(f).connect(g).connect(this.ambBus.in);
      src.start(now, Math.random());
      src.stop(now + decay * 6 + 0.2);
      this.countVoice(src);
    };
    make(this.brown, 'lowpass', 130, 0.9, 0.18);
    make(this.white, 'bandpass', 900, 0.22, 0.35);
  }

  playPassby(level = 1) {
    const list = this.rail.passby;
    const pick = list?.length ? list[Math.floor(Math.random() * list.length)] : null;
    const buf = pick ? pick.buf : this.buffers.passby;
    if (!this.ready || !buf) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPassbyTime < 12) return;
    this.lastPassbyTime = now;
    // Some pass-by recordings already carry the passing train's horn (sounds.json
    // "containsHorn"); then the separate AI horn stays quiet for this pass, or the
    // player hears two horns. (The fallback train-passby-india.mp3 has no horn.)
    if (pick?.containsHorn) this.aiHornQuietUntil = now + buf.duration;
    this.playOneShot(buf, MIX.passby * level, this.aiPassOneShotGain ?? this.aiPassPan ?? this.ambBus.in);
  }

  playAnnouncement() {
    if (!this.ready || !this.buffers.announcement) return;
    const now = this.ctx.currentTime;
    if (now - this.lastAnnouncementTime < 45) return;
    this.lastAnnouncementTime = now;
    try {
      this.announcementSource?.stop();
    } catch {
      /* already ended */
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers.announcement;
    src.connect(this.announcementGain);
    src.start();
    this.announcementSource = src;
  }

  /** Hindi station announcements (309 pre-recorded clips + chime, gated by stationAnnouncer.js). */
  updateHindiAnnouncements(ctx, station, now) {
    const dt = now - (this.lastHindiAnnounceTime ?? now);
    this.lastHindiAnnounceTime = now;
    const busy = this.announcePending || !!this.announcementSource;
    if (ctx) ctx.near = station;
    const id = this.announcer.update(dt, busy, ctx);
    if (id) this.playHindiAnnouncement(id);
    setT(this.announcementGain.gain, ctx && station > 0.04 ? MIX.announcement * Math.pow(station, 1.8) * (this.announcementDuck ?? 1) : 0, now, 0.25);
    if ((!ctx || station <= 0.02) && this.announcementSource) this.stopAnnouncement();
  }

  async playHindiAnnouncement(id) {
    const run = (this.announceRun = (this.announceRun ?? 0) + 1);
    this.announcePending = true;
    try {
      const chime = hasChime(id) ? (this.buffers.chime ??= await this.fetchBuffer(audioUrl('announcements/chime.mp3'))) : null;
      const buf = await this.fetchBuffer(audioUrl(`announcements/${id}.mp3`));
      if (run !== this.announceRun) return;
      const at = this.ctx.currentTime + 0.02;
      if (chime) {
        this.announcementChime = this.ctx.createBufferSource();
        this.announcementChime.buffer = chime;
        this.announcementChime.connect(this.announcementGain);
        this.announcementChime.start(at);
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.announcementGain);
      src.onended = () => {
        if (this.announcementSource === src) this.announcementSource = null;
      };
      src.start(at + (chime?.duration ?? 0));
      this.announcementSource = src;
      this.lastAnnouncement = id;
    } catch (err) {
      console.warn(`Announcement "${id}" unavailable:`, err.message);
    } finally {
      if (run === this.announceRun) this.announcePending = false;
    }
  }

  stopAnnouncement() {
    for (const src of [this.announcementChime, this.announcementSource]) {
      try {
        src?.stop();
      } catch {
        /* already ended */
      }
    }
    this.announcementChime = null;
    this.announcementSource = null;
  }

  resetAnnouncements() {
    this.announceRun = (this.announceRun ?? 0) + 1;
    this.announcePending = false;
    this.stopAnnouncement();
    this.lastHindiAnnounceTime = null;
    this.announcer.reset();
  }

  /** Thunder `delay` seconds from now (light travels faster than sound). */
  playThunder(delay = 3, level = 1) {
    if (!this.ready) return;
    this.loadOnDemand('rain'); // thunder recordings come with the rain group
    const buf = Math.random() < 0.5 ? this.buffers.thunder1 : this.buffers.thunder2;
    this.playOneShot(buf, MIX.thunder * level, this.master, { when: this.ctx.currentTime + delay, rate: 0.9 + Math.random() * 0.15 });
  }

  /** Guard's whistle from the rear of the train ("right away"). */
  playGuardWhistle(level = 1) {
    this.playOneShot(this.buffers.guardWhistle, MIX.whistle * level, this.ambBus.in);
  }

  /** Children shouting as the train passes (once per group). */
  playKids(level = 1) {
    if (this.ambienceMode === 'off') return;
    this.playOneShot(this.buffers.kids, MIX.kids * level, this.ambBus.in);
  }

  /** Cab control clicks: 'lever' | 'switch' | 'handle' | 'heavy'. */
  playClick(kind = 'switch') {
    const key = { switch: 'click1', lever: 'click3', handle: 'click2', heavy: 'click4' }[kind] ?? 'click1';
    this.playOneShot(this.buffers[key], MIX.click, this.uiBus, { rate: 0.95 + Math.random() * 0.1 });
  }

  /**
   * Cab alarm buzzer (looped while on). Several devices share it — the VCD
   * and the alarm-chain indication ('acp') — so it sounds while any is on.
   */
  setBuzzer(on, key = 'vcd') {
    this.buzzers ??= new Set();
    if (on) this.buzzers.add(key);
    else this.buzzers.delete(key);
    if (!this.ready || !this.amb?.buzzer) return;
    // (while off, updateAmbience keeps fading it so that it can sleep)
    this.fadeVoice(this.amb.buzzer, this.buzzers.size ? MIX.buzzer : 0, this.ctx.currentTime, 0.02);
  }

  /** Lower the background announcement recording while a spoken one plays (D1). */
  duckAnnouncement(on) {
    this.announcementDuck = on ? 0.12 : 1;
  }

  playHonk(level = 1, pan = 0) {
    const key = `honk${1 + Math.floor(Math.random() * 6)}`;
    this.playOneShot(this.buffers[key], MIX.honk * level, this.ambBus.in, { pan, rate: 0.96 + Math.random() * 0.08 });
  }

  // ----------------------------------------------------------- joints
  /** Rebuild the axle list when the coach type changes. */
  setFormation(coachType, count, coachIndex = 1) {
    if (this.formationSet && coachType === this.coachType && count === this.coachCount && coachIndex === this.coachIndex) return;
    this.formationSet = true;
    this.coachCount = count;
    this.coachType = coachType;
    this.coachIndex = coachIndex; // the coach the listener sits in (coach view)
    this.axles = trainAxles(coachType, count);
    this.lastFront = null; // re-seed every axle's next joint
    this.axleState = this.axles.map(() => ({ next: null }));
    this.firstCoachCenter = this.axles.find((a) => a.vehicle === coachIndex)?.vehicleCenter ?? 33;
  }

  jointPanDest(pan) {
    if (!pan || !this.jointPanBins) return this.trainBus.in;
    const idx = Math.round(((clamp(pan, -1, 1) + 1) * 0.5) * (JOINT_PAN_BINS - 1));
    return this.jointPanBins[idx];
  }

  /**
   * Schedule every axle's impacts that fall inside the lookahead window.
   * L = listener { s, lat, h, ext } in route coordinates. route/camera: for
   * panning in outside views (panFor).
   */
  scheduleJoints(front, v, dir, L, persp, route, camera) {
    const now = this.ctx.currentTime;
    // Restart/teleport or direction change → re-seed every axle's next joint
    const jumped = this.lastFront === null || Math.abs(front - this.lastFront) > 30 || dir !== this.lastDir;
    this.lastFront = front;
    this.lastDir = dir;
    if (v < 0.25) return;
    const r = this.rail;
    const interior = persp !== 'cab' && persp !== 'exterior';
    const joints = interior && r.jointInt.length ? r.jointInt : r.jointExt.length ? r.jointExt : this.synthJoints;
    const frogs = r.turnout.length ? r.turnout : this.synthFrog;
    const hard = 0.25 + 0.75 * smoothstep(0, 24, v);
    let scheduled = 0;
    for (let i = 0; i < this.axles.length; i++) {
      const ax = this.axles[i];
      const st = this.axleState[i];
      const a = front - ax.offset; // axle position (direction only changes which joint is next)
      if (jumped || !st.next || (st.next.s - a) * dir < -0.05) st.next = nextJoint(a, dir, RAIL_JOINTS, SPECIALS);
      let guard = 0;
      while (guard++ < 4) {
        const t = timeToJoint(a, st.next.s, v, dir);
        if (!(t < LOOKAHEAD)) break;
        const j = st.next;
        st.next = nextJoint(j.s, dir, RAIL_JOINTS, SPECIALS);
        // listener distance at the moment of impact
        const along = j.s - L.s;
        const d = Math.hypot(along, L.lat - (L.ext ? L.pLat ?? 0 : 0), L.h);
        const kindGain = j.kind === 'frog' ? MIX.frog : j.kind === 'heel' ? MIX.heel : j.kind === 'lc' ? MIX.lc : 1;
        const heavy = ax.kind === 'loco' ? 1.12 : 1;
        const g = (MIX.joint * kindGain * hard * heavy) / (1 + Math.pow(d / 4.5, 1.6));
        if (g < 0.012 || scheduled >= MAX_JOINTS_PER_FRAME || !this.canVoice()) continue;
        scheduled++;
        const delay = L.ext ? d / SPEED_OF_SOUND : 0;
        const buf = j.kind === 'frog' ? rand(frogs) : rand(joints);
        // loco axles are heavier (20.5 t vs ~13 t); the turnout recording is a tram, so lower it
        const rate = (ax.kind === 'loco' ? 0.9 : 1) * (j.kind === 'frog' && r.turnout.length ? 0.85 : 1) * (0.94 + Math.random() * 0.1);
        const pan = L.ext && route && camera ? this.panFor(route, camera, j.s) : 0;
        const dest = this.jointPanDest(pan);
        this.playOneShot(buf, g, dest, { when: now + t + delay, rate }); // pooled panner, zero StereoPannerNode churn
      }
    }
  }

  // ----------------------------------------------------------- per frame
  /**
   * Called every frame. Cheap: sets parameter targets and schedules impacts.
   * env: { route, camera, cameraMode, coachType, stationProximity, stationId,
   *        roadProximity, lcBell, lcDistance, passingAiTrain, env (environment),
   *        curveRadius, coachEyeX }
   */
  update(train, input, maxSpeedMps, env = {}) {
    if (!this.ready) return;
    // horn choice (even on silent screens: loadHorns waits for the first update to know it).
    // The wanted horn depends only on the choice and the index, and loadHorns syncs when the index arrives.
    const hornChoice = env.hornChoice ?? null;
    if (!this.updated || hornChoice !== this.hornChoice) {
      this.hornChoice = hornChoice;
      this.updated = true;
      this.syncHorn(); // loads a horn picked in the pause menu (the previous one plays until it arrives)
    }
    this.ambienceMode = env.ambienceMode;
    // horn (H, held): press/release events only, handled on every screen as before
    // (pausing releases every input, so a held horn is released as the game pauses)
    if (input.horn !== this.hornOn) {
      this.hornOn = input.horn;
      if (input.horn) this.hornStart(this.ctx.currentTime);
      else this.hornStop(this.ctx.currentTime);
    }
    // No per-frame audio work on silent screens: every screen but 'playing'
    // suspends the context (setPaused), so targets set now would only pile up
    // at a frozen time.
    if (this.paused || this.ctx.state !== 'running') return;
    this.frame = (this.frame ?? 0) + 1;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const v = train.speedMps;
    const vk = v * 3.6;
    const r = clamp(v / maxSpeedMps, 0, 1);
    const dir = train.direction === -1 ? -1 : 1;
    const front = train.routeDistance;
    const coachType = env.coachType ?? 'lhb';
    this.setFormation(coachType, env.coachCount, env.coachIndex);

    // ---- perspective & listener position (route coordinates)
    const mode = env.cameraMode;
    const pKey = mode === 'cab' ? 'cab' : mode === 'interior' ? (coachType === 'icf' ? 'interiorOpen' : 'interiorAc') : 'exterior';
    const P = PERSPECTIVE[pKey];
    const L = (this._L ??= { s: 0, lat: 0, h: 0, ext: false }); // reused every frame
    if (pKey === 'cab') {
      L.s = front - 1.4;
      L.lat = 0.4;
      L.h = 2.2;
      L.ext = false;
    } else if (pKey !== 'exterior') {
      L.s = front - this.firstCoachCenter + (env.coachEyeX ?? 0);
      L.lat = 0.6;
      L.h = 1.6;
      L.ext = false;
    } else this.projectListener(env.route, env.camera, front, env.listenerHintS, L);

    // the rest of the train relative to the listener (for outside views)
    const rear = front - (this.axles.at(-1)?.offset ?? 200);
    L.pLat = L.ext ? env.playerLat ?? 0 : 0; // MT4: the player's own track (off the main in a loop)
    const pLat = L.lat - L.pLat;
    const dTrain = L.ext ? Math.hypot(Math.max(0, L.s - front, rear - L.s), pLat) : 0;
    const dLoco = L.ext ? Math.hypot(L.s - (front - 10), pLat, L.h - 3) : 0;
    const trainAtten = L.ext ? 1 / (1 + dTrain / 22) : 1;
    const locoAtten = L.ext ? 1 / (1 + dLoco / 14) : 1;
    // Real locomotive air horns carry far: gentle falloff in Orbit (Camera 5) & Trackside
    const hornAtten = L.ext ? 1 / (1 + dLoco / 180) : 1;

    // smooth perspective changes
    if (pKey !== this.perspectiveKey) this.perspectiveKey = pKey;
    const k = 0.12;
    const encl = env.enclosure ?? 0; // 1 inside a tunnel: louder, echoing train, no outside world
    setT(this.trainBus.gain.gain, P.train * trainAtten * (1 + 0.85 * encl), now, k);
    setT(this.echoSend.gain, 0.5 * encl, now, 0.2);
    setT(this.trainBus.filter.frequency, L.ext ? P.trainLp / (1 + dTrain / 400) : P.trainLp, now, k);
    setT(this.locoBus.gain.gain, P.loco * locoAtten, now, k);
    setT(this.locoBus.filter.frequency, P.locoLp, now, k);
    if (this.hornBus) setT(this.hornBus.gain, hornAtten, now, k);
    if (this.locoPan) {
      const lPan = L.ext && env.route && env.camera ? this.panFor(env.route, env.camera, front - 10, env.playerLat ?? 0) : 0;
      setT(this.locoPan.pan, lPan, now, 0.06);
    }
    // New interior ride ambience (train_ride_inside-19373.mp3), active only in Camera 5
    if (this.buffers.interiorRide) {
      if (!this.interiorRideVoice) {
        this.interiorRideVoice = this.loopVoice(this.buffers.interiorRide, this.trainBus.in, { filter: 'lowpass', freq: 9000 });
      }
      const inRideLevel = pKey.startsWith('interior') ? MIX.interiorRide * smoothstep(0.5, 8, v) : 0;
      this.fadeVoice(this.interiorRideVoice, inRideLevel, now, 0.35);
    }
    setT(this.ambBus.gain.gain, P.amb * (1 - 0.88 * encl), now, k);
    setT(this.ambBus.filter.frequency, P.ambLp, now, k);
    setT(this.roofBus.gain, P.roof, now, k);

    // ---- 1. rolling beds, crossfaded by speed (a bed silent for a while sleeps: fadeVoice)
    const moving = smoothstep(0.3, 4, v);
    // open-deck bridges drum: the rolling sound swells while the train is on one
    const bedLevel = MIX.rolling * moving * (0.35 + 0.65 * smoothstep(0, 30, v)) * (env.onBridge ? 1.3 : 1);
    const beds = pKey.startsWith('interior') && this.bedsInt?.length ? this.bedsInt : this.bedsExt ?? [];
    const otherBeds = beds === this.bedsInt ? this.bedsExt ?? [] : this.bedsInt ?? [];
    for (const b of otherBeds) this.fadeVoice(b.voice, 0, now, 0.25);
    if (beds.length) {
      const w = bandWeights(beds, Math.max(vk, 1), (this._w ??= []));
      for (let i = 0; i < beds.length; i++) {
        const b = beds[i];
        const rate = clamp(Math.sqrt(Math.max(vk, 5) / b.speed), 0.82, 1.18);
        this.fadeVoice(b.voice, bedLevel * w[i], now, 0.2, rate);
        if (b.voice.src) setT(b.voice.src.playbackRate, rate, now, 0.3, REL_PITCH);
      }
      if (this.synthRoll) setT(this.synthRoll.gain.gain, 0, now, 0.3);
    } else if (this.synthRoll) {
      setT(this.synthRoll.gain.gain, bedLevel * 0.9, now, 0.2);
      setT(this.synthRoll.filter.frequency, 160 + 9 * vk, now, 0.2);
      setT(this.synthRoll.src.playbackRate, 0.7 + 0.5 * r, now, 0.3, REL_PITCH);
    }

    // ---- 2. joint impacts
    const extra = env.pathJoints ?? null;
    if (extra !== pathJoints) {
      setSpecials(extra);
      this.lastFront = null; // re-seed every axle's next joint
    }
    this.scheduleJoints(front, v, dir, L, pKey, env.route, env.camera);

    // ---- 3. squeals
    const curveR = env.curveRadius ?? Infinity;
    const onTurnout = this.onTurnout(front) || !!env.onActiveTurnout;
    const activeTurnoutBoost = env.onActiveTurnout ? MIX.squeal * smoothstep(1.2, 4.5, v) * (1 - smoothstep(14, 24, v)) * 0.85 : 0;
    const flange =
      MIX.squeal * (curveR < 1700 ? smoothstep(3, 8, v) * (1 - smoothstep(18, 28, v)) * 0.6 : 0) +
      (onTurnout ? MIX.squeal * smoothstep(1.5, 4, v) * (1 - smoothstep(9, 14, v)) : 0) +
      activeTurnoutBoost;
    this.setSqueal(this.flange, flange, now);
    const stopping = train.bc > 0.6 && v > 0.05 && v < 3.2;
    this.setSqueal(this.brakeSq, stopping ? MIX.brakeSqueal * (1 - v / 3.2) * smoothstep(0.05, 0.4, v) : 0, now);
    if (stopping) this.stopClunkArmed = true;
    if (this.stopClunkArmed && v === 0) {
      // the final stop: couplers settle with a soft clunk down the train
      this.stopClunkArmed = false;
      for (let i = 0; i < 4; i++) this.playOneShot(rand(this.synthFrog), 0.18 / (i + 1), this.trainBus.in, { when: now + i * 0.11, rate: 0.6 });
    }

    // ---- 4. loco machinery (ALCO diesel voice silences electric transformer/blower/converter tones)
    const te = Math.abs(train.teActual ?? 0) / 322;
    const electric = env.diesel ? 0 : 1;
    if (env.diesel) this.diesel ??= createDieselVoice(this, setT, this.locoBus.in);
    this.diesel?.update(env.diesel, MIX.diesel, (1 + dLoco / 14) / (1 + dLoco / 45), now);
    const humLevel = MIX.hum * (this.locoIdle ? 0.3 : 1) * electric;
    if (humLevel > SILENT) {
      this.humQuietSince = null;
      if (!this.humOscs.length) this.wakeHum();
    } else if (this.humOscs.length) {
      if (this.humQuietSince === null) this.humQuietSince = now;
      else if (now - this.humQuietSince > SLEEP_TAUS * 0.4) this.sleepHum();
    }
    setT(this.hum.gain, humLevel, now, 0.4);
    if (this.locoIdle) setT(this.locoIdle.gain.gain, 0.5 * electric, now, 0.4);
    const blowerLevel = MIX.blower * (0.55 + 0.45 * smoothstep(0, 0.4, te)) * electric;
    // (a synth fallback is faded out and stopped by retireSynthFallbacks once its recording loads)
    if (this.locoBlower) setT(this.locoBlower.gain.gain, blowerLevel * 1.6, now, 0.8);
    else if (this.blower) {
      setT(this.blower.gain.gain, blowerLevel, now, 0.8);
      setT(this.blower.filter.frequency, 380 + 160 * te, now, 0.8);
    }
    // compressor runs ~25 s in every 90 s (main reservoir topping up)
    const comp = (now % 90) < 25 ? 1 : 0;
    if (this.locoCompressor) setT(this.locoCompressor.gain.gain, comp * MIX.compressor * 2, now, 0.6);
    else if (this.compressor) {
      setT(this.compressor.gain.gain, comp * MIX.compressor * 0.5, now, 0.6);
      setT(this.compressorLfoGain.gain, comp * MIX.compressor * 0.5, now, 0.6);
    }
    // converter "song": discrete pulse-mode jumps, glide within a mode
    const tone = inverterTone(v, (this._tone ??= {}));
    const invLevel = MIX.inverter * smoothstep(0.02, 0.25, te) * (1 - smoothstep(30, 40, v) * 0.6) * electric;
    setT(this.inverter.gain, invLevel, now, 0.08);
    const f0 = tone.freq;
    const f1 = Math.max(30, tone.freq - 2 * tone.motorHz);
    const f2 = tone.freq + 2 * tone.motorHz;
    if (invLevel > SILENT) {
      this.invQuietSince = null;
      if (!this.invOsc.length) {
        this.wakeInv(f0, f1, f2);
      } else {
        const o0 = this.invOsc[0];
        const o1 = this.invOsc[1];
        const o2 = this.invOsc[2];
        if (tone.pulses !== this.pulses) {
          setV(o0.frequency, f0, now);
          setV(o1.frequency, f1, now);
          setV(o2.frequency, f2, now);
        } else {
          setT(o0.frequency, f0, now, 0.05, REL_PITCH);
          setT(o1.frequency, f1, now, 0.05, REL_PITCH);
          setT(o2.frequency, f2, now, 0.05, REL_PITCH);
        }
      }
    } else if (this.invOsc.length) {
      if (this.invQuietSince === null) this.invQuietSince = now;
      else if (now - this.invQuietSince > SLEEP_TAUS * 0.08) this.sleepInv();
    }
    this.pulses = tone.pulses;

    // brake hiss while the A9 handle moves; "pssh" on release
    const brakeMoving = Math.abs(train.brake - this.lastBrake) > 1e-4;
    const releasing = train.brake < this.lastBrake - 1e-4;
    if (releasing && this.buffers.brakeRelease && now - this.lastReleaseSound > 4) {
      this.playOneShot(this.buffers.brakeRelease, MIX.brakeRelease, this.locoBus.in);
      this.lastReleaseSound = now;
    }
    if (brakeMoving && Math.abs(this.lastBrake - train.brake) > 0 && !this.brakeWasMoving) this.playClick('handle');
    this.brakeWasMoving = brakeMoving;
    this.lastBrake = train.brake;
    setT(this.hiss.gain.gain, brakeMoving ? MIX.brakeHiss : 0, now, brakeMoving ? 0.05 : 0.3);
    // TE/BE lever detent clicks every 10 %
    const notch = Math.round((train.lever ?? 0) * 10);
    if (notch !== this.lastLever && pKey === 'cab') this.playClick('lever');
    this.lastLever = notch;

    // wind past the train
    this.fadeVoice(this.amb?.wind, MIX.wind * P.wind * Math.pow(smoothstep(4, 34, v), 1.6), now, 0.3);

    // ---- 5. world ambience
    this.requestOnDemand(env, v, front, L, now);
    this.updateAiPass(env, L, now, v * dir);
    this.updateAmbience(env, now, v, pKey, L);
  }

  /**
   * D4: the opposing train's rolling noise as a moving source, with real
   * Doppler shift (railAcoustics.dopplerFactor): higher pitch while it
   * approaches, lower as it goes away. The rolling noise comes from the part
   * of the train nearest the listener; the horn from its locomotive.
   * env.aiTrains: [{ state, front, length, speed }] on the down line (lat −5.3),
   * running towards lower s. vSigned: our speed along +s.
   */
  updateAiPass(env, L, now, vSigned) {
    const route = env.route;
    if (!route || !this.ctx) return;
    const LAT = -5.3;
    let best = null;
    let bestS = 0;
    let bestD = Infinity;
    // the down-line trains, then (MT2) those on the extra lines: each at its own lateral, either direction
    for (const list of [env.aiTrains, env.extraAi]) {
      for (const tr of list ?? []) {
        if (tr.state !== 'running' || tr.speed < 1) continue;
        const lo = tr.dir === 1 ? tr.front - tr.length : tr.front;
        const sN = nearestOnSpan(L.s, lo, lo + tr.length);
        const d = Math.hypot(L.s - sN, L.lat - (tr.lat ?? LAT), (L.h ?? 2) - 1);
        if (d < bestD) {
          bestD = d;
          best = tr;
          bestS = sN;
        }
      }
    }
    // start on synthesized noise; switch to a recorded rolling bed once the rail recordings have loaded
    if (this.aiRoll?.synthetic && this.rail.rollExt.length) {
      this.dropVoice(this.aiRoll);
      this.aiRoll = null;
    }
    if (!this.aiRoll) {
      const bed = this.rail.rollExt[Math.floor(this.rail.rollExt.length / 2)];
      const aiDest = this.aiPassPan ?? this.ambBus.in;
      this.aiRoll = bed ? this.loopVoice(bed.buffer, aiDest, { filter: 'lowpass', freq: 9000 }) : this.loopVoice(this.brown, aiDest, { filter: 'lowpass', freq: 480 });
      this.aiRoll.recordedKmh = bed?.speed ?? 80;
      this.aiRoll.synthetic = !bed;
    }
    if (!best || bestD > 700) {
      this.aiNearDist = Infinity;
      this.fadeVoice(this.aiRoll, 0, now, 0.4); // sleeps once silent
      if (this.aiPassOneShotGain) setT(this.aiPassOneShotGain.gain, 0, now, 0.25);
      this.aiHornRate = 1;
      return;
    }
    this.aiNearDist = bestD;
    // Fade out AI horns & pass-by one-shots quickly once the train recedes past the camera
    const oneShotAtten = (1 - smoothstep(140, 480, bestD)) / (1 + bestD / 140);
    if (this.aiPassOneShotGain) setT(this.aiPassOneShotGain.gain, oneShotAtten, now, 0.12);
    const lis = this.worldAt(route, L.s, L.lat, (this._dl ??= {}));
    const still = env.cameraMode === 'trackside';
    const lisVel = (this._lv ??= { x: 0, z: 0 });
    lisVel.x = still ? 0 : lis.fx * vSigned;
    lisVel.z = still ? 0 : lis.fz * vSigned;
    const bLat = best.lat ?? LAT;
    const bDir = best.dir ?? -1;
    const src = this.worldAt(route, bestS, bLat, (this._ds ??= {}));
    const vel = (this._sv ??= { x: 0, z: 0 });
    vel.x = bDir * src.fx * best.speed;
    vel.z = bDir * src.fz * best.speed;
    const doppler = dopplerFactor(src, vel, lis, lisVel);
    // the horn comes from the locomotive at the train's leading end
    const loco = this.worldAt(route, best.front, bLat, (this._dh ??= {}));
    vel.x = bDir * loco.fx * best.speed;
    vel.z = bDir * loco.fz * best.speed;
    this.aiHornRate = dopplerFactor(loco, vel, lis, lisVel);
    if (this.aiHornSrc) setT(this.aiHornSrc.playbackRate, this.aiHornRate, now, 0.03, REL_PITCH);
    const rate = clamp((best.speed * 3.6) / this.aiRoll.recordedKmh, 0.6, 1.4) * doppler;
    // Live stereo pan so passing trains sweep realistically left <-> center <-> right
    let panVal = bLat < L.lat ? -0.75 : 0.75;
    if (env.camera && route) {
      panVal = this.panFor(route, env.camera, bestS, bLat);
    }
    this.aiPanVal = panVal;
    if (this.aiPassPan) setT(this.aiPassPan.pan, panVal, now, 0.04);
    const level = (MIX.aiRoll ?? 0.65) * clamp(best.speed / 25, 0, 1.2) / (1 + bestD / 30) * (L.ext ? 1 : 0.85) * (1 - (env.enclosure ?? 0) * 0.55);
    this.fadeVoice(this.aiRoll, level, now, 0.08, rate); // (restarts at `rate` if it was asleep)
    if (this.aiRoll.src) setT(this.aiRoll.src.playbackRate, rate, now, 0.05, REL_PITCH);
  }

  /** Route point at distance s, `lat` metres to the left, with the forward vector (per metre) as fx, fz. */
  worldAt(route, s, lat, out) {
    const p = (this._dp ??= {});
    const q = (this._dq ??= {});
    route.sample(s, p);
    route.sample(s + 1, q);
    out.x = p.x + p.lx * lat;
    out.z = p.z + p.lz * lat;
    out.fx = q.x - p.x;
    out.fz = q.z - p.z;
    return out;
  }

  /** Squeal level: the recording when loaded (its synth was retired then), else the synth. */
  setSqueal(sq, level, now) {
    if (sq.sample) this.fadeVoice(sq.sample, level * 2.2, now, 0.15);
    else setT(sq.gain.gain, level * 0.25, now, 0.15);
  }

  /** Play procedural point-motor throw + blade-lock clunk when dispatch aligns a nearby turnout. */
  playPointMotor(distanceM = 0) {
    if (!this.ready || !this.synthPointMotor) return;
    const dist = Math.abs(distanceM);
    if (dist > 600) return;
    const gain = 0.35 * (1 - smoothstep(30, 600, dist));
    if (gain <= 0.01) return;
    this.playOneShot(this.synthPointMotor, gain, this.ambBus.in, { rate: 0.96 + Math.random() * 0.08 });
  }

  /** Play heavy frog/switch-blade impact when a bogie enters an active turnout. */
  playTurnoutImpact(speedMs = 10) {
    if (!this.ready || !this.synthFrog?.length) return;
    const frogs = this.rail.turnout.length ? this.rail.turnout : this.synthFrog;
    const g = 0.25 + 0.55 * smoothstep(1, 22, speedMs);
    this.playOneShot(frogs[Math.floor(Math.random() * frogs.length)], g, this.trainBus.in, { rate: 0.9 + Math.random() * 0.14 });
  }

  /**
   * Is the front between 5 m short of a turnout's heel/frog and 250 m past it
   * (the squeal zone)? A cursor into the sorted TURNOUT_JOINTS replaces a scan
   * of every special joint each frame.
   */
  onTurnout(front) {
    const T = TURNOUT_JOINTS;
    let i = Math.min(this.turnoutCursor ?? 0, T.length);
    // i = the first turnout joint with front − s < 250 (front − s falls as i rises)
    while (i < T.length && !(front - T[i].s < 250)) i++;
    while (i > 0 && front - T[i - 1].s < 250) i--;
    this.turnoutCursor = i;
    return i < T.length && front - T[i].s > -5;
  }

  /**
   * Background beds come and go in "episodes" instead of playing for the
   * whole journey: e.g. a bird chorus for 20–45 s, then quiet for a minute or
   * two. Returns a smoothed 0..1 factor per bed. mode: 'occasional' | 'always' | 'off'.
   */
  episode(key, mode, dt, on = [20, 45], off = [50, 120]) {
    if (mode === 'always') return 1;
    if (mode === 'off') return 0;
    const ep = (this.episodes ??= {});
    const st = (ep[key] ??= { on: Math.random() < 0.4, timer: 6 + Math.random() * 20 });
    st.timer -= dt;
    if (st.timer <= 0) {
      st.on = !st.on;
      const [lo, hi] = st.on ? on : off;
      st.timer = lo + Math.random() * (hi - lo);
    }
    return st.on ? 1 : 0;
  }

  updateAmbience(env, now, v, pKey, L) {
    const e = env.env ?? NO_ENV;
    const a = this.amb;
    const mode = env.ambienceMode ?? 'occasional';
    const dt = clamp(now - (this.lastAmbTime ?? now), 0, 0.25);
    this.lastAmbTime = now;
    // measured where the listener is (L.s), so station and road sounds fade as you leave them
    const station = env.stationProximityAt ? env.stationProximityAt(L.s) : (env.stationProximity ?? 0);
    const road = env.roadProximityAt ? env.roadProximityAt(L.s) : (env.roadProximity ?? 0);
    if (env.passingAiTrain) this.playPassby(L.ext ? 1 : 0.8);
    const announcementsOn = mode !== 'off' && !!env.spokenAnnouncements;
    if (announcementsOn && env.announce !== undefined) {
      this.updateHindiAnnouncements(env.announce, station, now);
    } else {
      if (announcementsOn && station > 0.65 && v < 12) this.playAnnouncement();
      setT(this.announcementGain.gain, announcementsOn && station > 0.04 ? MIX.announcement * Math.pow(station, 1.8) * (this.announcementDuck ?? 1) : 0, now, 0.25);
      if ((!announcementsOn || station <= 0.02) && this.announcementSource) this.stopAnnouncement();
    }
    if (!a) return;
    const rural = 1 - station;
    // every bed is a loop voice: fadeVoice stops it while silent and restarts it when it comes back
    // nature and road beds fade in and out over a few seconds per episode
    const birdsEp = this.episode('birds', mode, dt);
    const insectsEp = this.episode('insects', mode, dt, [25, 55], [40, 100]);
    const trafficEp = this.episode('traffic', mode, dt, [25, 50], [30, 80]);
    this.fadeVoice(a.birds, MIX.birds * birdsEp * (1 - e.night) * (1 - e.rain * 0.85) * (0.3 + 0.7 * rural) * (1 - road * 0.4), now, 3);
    this.fadeVoice(a.insects, MIX.insects * insectsEp * e.night * (1 - e.rain * 0.7) * (0.35 + 0.65 * rural), now, 3);
    this.fadeVoice(a.rain, MIX.rain * e.rain, now, 1.2);
    this.fadeVoice(a.rainRoof, MIX.rainRoof * e.rain * (pKey === 'exterior' ? 0 : 1), now, 1.2);
    this.fadeVoice(a.traffic, MIX.traffic * trafficEp * road * (1 - e.night * 0.5), now, 3);
    // stations: big city termini get the busy concourse recording, others the quieter platform
    const atOrigin = !!env.stationBusy;
    // the sea (Pamban, the Konkan estuaries): surf comes and goes like the other beds; made the first time it is heard
    const seaEp = this.episode('sea', mode, dt, [35, 75], [25, 60]);
    const seaLevel = MIX_SEA * (env.water ?? 0) * seaEp * (1 - e.rain * 0.4);
    if (!this.sea && seaLevel > SILENT) this.sea = this.makeSea();
    const ambScale = mode === 'off' ? 0 : 1;
    this.fadeVoice(this.sea, seaLevel, now, 2.5);
    this.fadeVoice(a.station, MIX.station * station * ambScale * (atOrigin ? 1 : 0.35), now, 1.2);
    this.fadeVoice(a.stationBusy1, MIX.station * 0.8 * station * ambScale * (atOrigin ? 0.7 : 0.2), now, 1.2);
    this.fadeVoice(a.stationBusy2, MIX.station * 0.9 * station * ambScale * (atOrigin ? 0.15 : 1), now, 1.2);
    // level-crossing bell while the gates close/are closed, by distance
    const lcD = env.lcDistance ?? Infinity;
    this.fadeVoice(a.lcBell, env.lcBell ? MIX.lcBell / (1 + lcD / 60) : 0, now, 0.15);
    // the cab buzzer is set by setBuzzer; while it is off, keep fading it here so that it can sleep
    if (a.buzzer && !this.buzzers?.size) this.fadeVoice(a.buzzer, 0, now, 0.02);
    // horns on the road: more often when traffic queues at the closed gates
    this.nextHonk -= dt;
    // casual honking only while the traffic bed is audible; queues at the gates always honk
    const honkRate = (mode === 'off' ? 0 : road * trafficEp * (1 - e.night * 0.6)) + (env.lcBell ? 1 / (1 + lcD / 120) : 0);
    if (this.nextHonk <= 0) {
      this.nextHonk = 2 + Math.random() * 7;
      if (honkRate > 0.08 && Math.random() < Math.min(1, honkRate * 1.4)) this.playHonk(Math.min(1, honkRate), (Math.random() - 0.5) * 1.2);
    }
  }

  /**
   * Nearest point on the line to the camera, as { s, lat, h, ext } written
   * into `out` (outside views). Searches ±24 m around last frame's answer
   * (railAcoustics.nearestLineS); the full ±320 m search runs on the first
   * frame, after the camera or `around` jumps more than 50 m, when the last
   * answer is from an earlier frame, and every 32nd frame.
   */
  projectListener(route, camera, front, hintS = null, out = {}) {
    out.ext = true;
    if (!route || !camera) {
      out.s = front - 40;
      out.lat = 12;
      out.h = 3;
      return out;
    }
    const p = (this._p ??= {});
    const cx = camera.position.x;
    const cz = camera.position.z;
    const around = hintS ?? front; // the drone knows where it is along the line
    const last = (this._lis ??= { s: 0, around: 0, cx: 0, cz: 0, frame: -10, n: 0 });
    const local = last.frame === this.frame - 1 && Math.abs(around - last.around) <= 50 && Math.hypot(cx - last.cx, cz - last.cz) <= 50 && ++last.n % 32 !== 0;
    const best = nearestLineS(route, cx, cz, around, local ? last.s : null, p);
    last.s = best;
    last.around = around;
    last.cx = cx;
    last.cz = cz;
    last.frame = this.frame;
    route.sample(best, p);
    out.s = best;
    out.lat = (cx - p.x) * p.lx + (cz - p.z) * p.lz;
    out.h = camera.position.y - RAIL_TOP;
    return out;
  }

  /** −1 (left) … +1 (right) for a point (s, lat) on or beside the line, as heard by the camera. */
  panFor(route, camera, s, lat = 0) {
    const p = this._pp ?? (this._pp = {});
    route.sample(s, p);
    const e = camera.matrixWorld.elements; // column 0 = camera right vector
    const wx = p.x + p.lx * lat;
    const wz = p.z + p.lz * lat;
    const dx = wx - camera.position.x;
    const dz = wz - camera.position.z;
    const dist = Math.hypot(dx, dz) || 1;
    return clamp(((dx * e[0] + dz * e[2]) / dist) * 0.9, -0.9, 0.9);
  }
}

export const audioEngine = new AudioEngine();
