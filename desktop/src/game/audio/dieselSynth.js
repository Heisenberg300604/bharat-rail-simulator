// A generated ALCO-style diesel (pure, +test): one exhaust pulse per cylinder firing, each a little different, ringing in the
// exhaust. Original sound made in code; loops are exact whole engine cycles and wrap round, so they have no seam.
import { DIESEL } from '../simulation/dieselEngine.js';

/** The loops: engine speed and how hard it works there. Played faster or slower between them. */
export const DIESEL_BANDS = [
  { rpm: 400, load: 0 },
  { rpm: 560, load: 0.25 },
  { rpm: 770, load: 0.6 },
  { rpm: 1050, load: 1 },
];

// [Hz, level, decay s]: body and stack resonances; the upper ones carry it on phone and laptop speakers
const RINGS = [
  [68, 1, 0.05],
  [126, 0.85, 0.036],
  [212, 0.6, 0.024],
  [345, 0.42, 0.016],
  [590, 0.24, 0.01],
];
const TAIL_S = 0.16;

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Firings per second of a four-stroke engine. */
export const firingHz = (rpm) => (rpm / 120) * DIESEL.cylinders;

export function renderDieselLoop({ rpm, load }, rate = 22050, seconds = 4, seed = 251) {
  const rnd = random(seed + rpm);
  const cycles = Math.max(1, Math.round((seconds * rpm) / 120));
  const n = Math.round((cycles * 120 * rate) / rpm);
  const out = new Float32Array(n);
  const tail = Math.round(TAIL_S * rate);
  const rise = (time) => 1 - Math.exp(-time / 0.0016);
  // the ringing of each cylinder's pulse, and a few bursts of gas rush + valve clatter, made once and added per firing
  const cyl = Array.from({ length: DIESEL.cylinders }, (_, i) => {
    const pitch = 0.95 + 0.1 * rnd();
    const ring = new Float32Array(tail);
    for (const [f, g, d] of RINGS) for (let k = 0; k < tail; k++) ring[k] += g * Math.exp(-k / rate / d) * Math.sin((2 * Math.PI * f * pitch * k) / rate) * rise(k / rate);
    // uneven cylinders give the lope
    return { ring, level: 0.72 + 0.5 * rnd() + (i % 4 === 0 ? 0.3 : 0), shift: (rnd() - 0.5) * 0.22 };
  });
  const hiss = 0.16 + 0.34 * load;
  const knock = 0.3 * (1 - load) + 0.08;
  const bursts = Array.from({ length: 24 }, () => {
    const b = new Float32Array(Math.min(tail, Math.round(0.09 * rate)));
    let lp = 0;
    let prev = 0;
    for (let k = 0; k < b.length; k++) {
      const time = k / rate;
      const w = rnd() * 2 - 1;
      lp += (w - lp) * 0.28;
      b[k] = (lp * hiss * Math.exp(-time / 0.02) + (w - prev) * knock * Math.exp(-time / 0.0022)) * rise(time);
      prev = w;
    }
    return b;
  });
  const add = (pulse, start, level) => {
    for (let k = 0, at = ((start % n) + n) % n; k < pulse.length; k++) {
      out[at] += pulse[k] * level;
      if (++at === n) at = 0;
    }
  };
  const shots = cycles * cyl.length;
  for (let k = 0; k < shots; k++) {
    const c = cyl[k % cyl.length];
    const start = Math.round(((k + c.shift) / shots) * n);
    const level = c.level * (0.88 + 0.24 * rnd());
    add(c.ring, start, level);
    add(bursts[Math.floor(rnd() * bursts.length)], start, level);
  }
  // same loudness for every loop; soft peaks; no DC
  let mean = 0;
  for (const x of out) mean += x;
  mean /= n;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (out[i] -= mean) ** 2;
  const k = 0.2 / Math.sqrt(sum / n);
  for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * k);
  return out;
}

/** Equal-power weights of the loops at an engine speed. */
export function dieselWeights(rpm, out = []) {
  const b = DIESEL_BANDS;
  for (let i = 0; i < b.length; i++) out[i] = 0;
  if (rpm <= b[0].rpm) out[0] = 1;
  else if (rpm >= b.at(-1).rpm) out[b.length - 1] = 1;
  else {
    const i = b.findIndex((x) => x.rpm > rpm) - 1;
    const f = (rpm - b[i].rpm) / (b[i + 1].rpm - b[i].rpm);
    out[i] = Math.cos((f * Math.PI) / 2);
    out[i + 1] = Math.sin((f * Math.PI) / 2);
  }
  return out;
}
