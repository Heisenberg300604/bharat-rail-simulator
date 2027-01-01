#!/usr/bin/env node
// audio.mjs — golden data for the P5 port of the pure audio logic (mobile Scripts/Audio/: RailSounds.cs,
// RailAcoustics.cs + JointScheduler, Announcements.cs, AudioManifest.cs).
//
// Usage: cd web && node scripts/golden/audio.mjs
//
// Runs the web's own modules: audio/railSounds.js (classifyRailSound, planRailSounds on the real rail/sounds.json and
// on edited copies), audio/railAcoustics.js (specialJoints, nextJoint walks over real network legs' railJoints and
// synthetic configs, trainAxles for several formations, inverterTone, bandWeights, dopplerFactor, nearestLineS on a
// real leg and on the curved test route of railAcoustics.test.js), audio/announcements.js (arrivalAnnouncement on real
// stations). audioEngine.js cannot be imported in Node (Web Audio), so the pure part of setFormation +
// scheduleJoints (lines 1095-1140) and the impact gain are re-written below LINE FOR LINE.
// Writes ../shared/golden-tests/audio.json; sync-shared.sh copies it to mobile/Assets/Tests/EditMode/TestData/
// (AudioGoldenTests.cs). Every expected value is COMPUTED here, never typed. JsonUtility cannot read null: absent
// strings are '', absent numbers 0.
import { writeFileSync, mkdirSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const webRoot = join(__dirname, '..', '..');
const sharedOut = join(webRoot, '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

const active = await import('../../src/game/routes/activeRoute.js');
const { classifyRailSound, planRailSounds } = await import('../../src/game/audio/railSounds.js');
const RA = await import('../../src/game/audio/railAcoustics.js');
const { arrivalAnnouncement } = await import('../../src/game/audio/announcements.js');
const { MIX } = await import('../../src/game/audio/audioManifest.js');
const { crossoverJoints } = await import('../../src/game/simulation/reception.js');
const { createDiesel, notchOf, stepDiesel } = await import('../../src/game/simulation/dieselEngine.js');
const { DIESEL_BANDS, dieselWeights, firingHz, renderDieselLoop } = await import('../../src/game/audio/dieselSynth.js');
const { FORMATION } = await import('../../src/game/config/gameConfig.js');

const ROUTES = ['net-ndls-agc', 'net-csmt-pune', 'net-bza-vskp'];

// deterministic PRNG (mulberry32)
let seed = 0x5eed1234;
const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------------------------------------------------------------- rail recordings
const INDEX = JSON.parse(readFileSync(join(webRoot, 'public', 'assets', 'audio', 'rail', 'sounds.json'), 'utf8'));
const probes = [
  ...INDEX.map((e) => e.file.replace(/\.[^.]+$/, '')),
  'loco-wap7-transformer', 'loco-blower-2', 'loco-fan', 'loco-x-compressor', 'brake-squeal-3', 'squealy', 'passby-9', 'roll-ext',
  'loco-traction-accel', 'rain', 'horn-alt-onboard-2', 'turnout', 'joint-int', 'loco-', 'Roll-ext-x', 'day-birds', 'honk-1',
];
const classify = probes.map((name) => ({ name, slot: classifyRailSound(name)?.slot ?? '' }));

const entryOut = (e) => ({ file: e?.file ?? '', recordedSpeedKmh: Number(e?.recordedSpeedKmh) || 0, containsHorn: e?.containsHorn === true });
const planOut = (plan) =>
  plan.map((p) => ({ file: p.file, name: p.name, slot: p.slot, speed: p.speed ?? 0, group: p.group ?? '', containsHorn: p.entry.containsHorn === true, alternates: p.alternates.map((a) => a.name) }));
const shuffled = [...INDEX];
for (let i = shuffled.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1));
  [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
}
const planIndices = {
  real: INDEX,
  reversed: [...INDEX].reverse(),
  shuffled,
  additions: [
    ...INDEX,
    { file: 'roll-ext-slow.ogg', recordedSpeedKmh: 30 },
    { file: 'rail/joint-ext-9.mp3', recordedSpeedKmh: 42 },
    { file: 'roll-int-mid.mp3' },
    { file: 'roll-int-mid-b.wav', recordedSpeedKmh: 70 }, // same key as the speedless bed (70): alphabetical wins
    { file: 'squeal-0.M4A' },
    { file: 'loco-wap7-transformer.mp3' },
    { file: 'notes.txt' },
    { file: 'mystery.mp3' },
    {},
  ],
  empty: [],
};
const plans = Object.entries(planIndices).map(([id, idx]) => ({ id, entries: idx.map(entryOut), items: planOut(planRailSounds(idx)) }));

// ---------------------------------------------------------------- joints
const cfgOut = (id, routeId, c) => ({
  id,
  routeId,
  spacing: c.spacing,
  lwr: c.lwr.map((r) => ({ from: r.from, to: r.to })),
  lwrSpacing: c.lwrSpacing,
  turnouts: c.turnouts.map(([a, b]) => ({ from: a, to: b })),
  levelCrossings: [...c.levelCrossings],
  pathJoints: pathOf[id] ?? [], // this run's own joints (the crossover into a loop), specialJoints' `extra`
});
const pathOf = {};
const specialsOf = (id) => RA.specialJoints(cfgById[id], pathOf[id] ?? null);
const configs = [];
const cfgById = {};
const addCfg = (id, routeId, c) => {
  configs.push(cfgOut(id, routeId, c));
  cfgById[id] = c;
};
addCfg('plain', '', { spacing: 13, lwr: [{ from: 1000, to: 1520 }], lwrSpacing: 260, turnouts: [[200, 222]], levelCrossings: [] });
addCfg('lc', '', {
  spacing: 13,
  lwr: [{ from: 650, to: 1310 }, { from: 2000.5, to: 2777 }],
  lwrSpacing: 260,
  turnouts: [[100, 122], [1290, 1312], [2600, 2622]],
  levelCrossings: [404, 1500.25, 2700],
});
pathOf['plain+crossover'] = crossoverJoints({ from: 600, to: 730 }, -5.3);
addCfg('plain+crossover', '', { spacing: 13, lwr: [{ from: 1000, to: 1520 }], lwrSpacing: 260, turnouts: [[200, 222], [760, 782]], levelCrossings: [710] });
const routeLengths = {};
const sampleOf = {};
for (const id of ROUTES) {
  if (!active.setActiveRoute(id) && active.routeId !== id) throw new Error('route not active: ' + id);
  addCfg(id, id, active.ROUTE.railJoints);
  routeLengths[id] = active.route.length;
  const r = active.route;
  sampleOf[id] = (s, p) => r.sample(s, p);
}

const specials = configs.map((c) => ({ config: c.id, joints: specialsOf(c.id).map((j) => ({ s: j.s, kind: j.kind })) }));

const walks = [];
for (const c of configs) {
  const cfg = cfgById[c.id];
  const sp = specialsOf(c.id);
  const end = routeLengths[c.id] ?? 3200;
  for (const [dir, start] of [
    [1, 0],
    [-1, end],
    [1, 611.3],
    [-1, 1999.99],
  ]) {
    const s = [];
    const kind = [];
    let x = start;
    for (let i = 0; i < 4000; i++) {
      const j = RA.nextJoint(x, dir, cfg, sp);
      s.push(j.s);
      kind.push(j.kind);
      x = j.s;
      if (x > end || x < 0) break;
    }
    walks.push({ config: c.id, dir, start, s, kind });
  }
}

const probesNJ = [];
for (const c of configs) {
  const cfg = cfgById[c.id];
  const sp = specialsOf(c.id);
  const end = routeLengths[c.id] ?? 3200;
  const pts = [];
  for (let i = 0; i < 120; i++) pts.push(rand() * end);
  for (const r of cfg.lwr) pts.push(r.from, r.to, r.from - 1e-7, r.to + 1e-7, r.from + 260, r.to - 0.5);
  for (const [a, b] of cfg.turnouts) pts.push(a, b, a - 0.3, b + 1e-9);
  for (const l of cfg.levelCrossings) pts.push(l - 4, l + 4, l);
  for (let k = 1; k < 30; k++) pts.push(k * 13, k * 13 + 1e-7, k * 13 - 1e-7);
  for (const s of pts)
    for (const dir of [1, -1]) {
      const j = RA.nextJoint(s, dir, cfg, sp);
      probesNJ.push({ config: c.id, s, dir, js: j.s, kind: j.kind });
    }
}

// ---------------------------------------------------------------- axles
const FORMATIONS = [
  ['lhb', -1],
  ['lhb', 8],
  ['lhb', 0],
  ['lhb', 1],
  ['icf', 12],
  ['boxn', 20],
  ['bcna', 20],
  ['btpn', 5],
  ['bvzi', 1],
  ['nosuch', 3],
];
const axles = FORMATIONS.map(([coachType, count]) => ({
  coachType,
  count,
  axles: RA.trainAxles(coachType, count < 0 ? FORMATION.coachCount : count).map((a) => ({ offset: a.offset, vehicle: a.vehicle, bogie: a.bogie, axle: a.axle, kind: a.kind, vehicleCenter: a.vehicleCenter })),
}));

// ---------------------------------------------------------------- joint schedule (audioEngine.js 1095-1140, pure part)
const LOOKAHEAD = 0.14;
class Scheduler {
  setFormation(coachType, count) {
    if (this.formationSet && coachType === this.coachType && count === this.coachCount) return;
    this.formationSet = true;
    this.coachCount = count;
    this.coachType = coachType;
    this.axles = RA.trainAxles(coachType, count);
    this.lastFront = null;
    this.axleState = this.axles.map(() => ({ next: null }));
    this.firstCoachCenter = this.axles.find((a) => a.vehicle === 1)?.vehicleCenter ?? 33;
    this.secondCoachCenter = this.axles.find((a) => a.vehicle === 2)?.vehicleCenter ?? 33; // coachIndex 2: the coach view behind an end van
  }
  schedule(front, v, dir, cfg, specials, out, frame) {
    const jumped = this.lastFront === null || Math.abs(front - this.lastFront) > 30 || dir !== this.lastDir;
    this.lastFront = front;
    this.lastDir = dir;
    if (v < 0.25) return;
    for (let i = 0; i < this.axles.length; i++) {
      const ax = this.axles[i];
      const st = this.axleState[i];
      const a = front - ax.offset;
      if (jumped || !st.next || (st.next.s - a) * dir < -0.05) st.next = RA.nextJoint(a, dir, cfg, specials);
      let guard = 0;
      while (guard++ < 4) {
        const t = RA.timeToJoint(a, st.next.s, v, dir);
        if (!(t < LOOKAHEAD)) break;
        const j = st.next;
        st.next = RA.nextJoint(j.s, dir, cfg, specials);
        out.push({ frame, axle: i, s: j.s, kind: j.kind, t });
      }
    }
  }
}
const SCENARIOS = [
  // id, config, coach type, count, start front, dir, seconds, speed profile (m/s at time t), jumps [{at frame, by m}]
  { id: 'ndls-agc lhb8 out of the yard', config: 'net-ndls-agc', coachType: 'lhb', count: 8, front: 560, dir: 1, seconds: 22, v: (t) => Math.min(28, 2 + t * 1.6), jumps: [] },
  { id: 'csmt-pune icf12 lwr', config: 'net-csmt-pune', coachType: 'icf', count: 12, front: 0, dir: 1, seconds: 14, v: (t) => 33 - t * 0.5, jumps: [{ frame: 300, by: 4000 }] },
  { id: 'lc boxn20 backwards', config: 'lc', coachType: 'boxn', count: 20, front: 2900, dir: -1, seconds: 18, v: (t) => 4 + 9 * Math.abs(Math.sin(t * 0.4)), jumps: [{ frame: 500, by: -25 }] },
  { id: 'plain lhb2 reverser', config: 'plain', coachType: 'lhb', count: 2, front: 180, dir: 1, seconds: 16, v: (t) => (t < 8 ? Math.max(0, 6 - t * 0.8) + 0.1 : 0.2 + (t - 8) * 2), dirAt: (t) => (t < 8 ? 1 : -1), jumps: [] },
  { id: 'crossover into a loop at 30 km/h', config: 'plain+crossover', coachType: 'lhb', count: 6, front: 590, dir: 1, seconds: 24, v: () => 30 / 3.6, jumps: [] },
];
const schedules = [];
for (const sc of SCENARIOS) {
  const cfg = cfgById[sc.config];
  const sp = specialsOf(sc.config);
  const S = new Scheduler();
  S.setFormation(sc.coachType, sc.count);
  const frames = [];
  const impacts = [];
  let front = sc.front;
  const dt = 1 / 60;
  const n = Math.round(sc.seconds / dt);
  for (let f = 0; f < n; f++) {
    const t = f * dt;
    const v = sc.v(t);
    const dir = sc.dirAt ? sc.dirAt(t) : sc.dir;
    const jump = sc.jumps.find((j) => j.frame === f);
    if (jump) front += jump.by;
    front += v * dir * dt;
    frames.push({ front, v, dir });
    S.schedule(front, v, dir, cfg, sp, impacts, f);
  }
  schedules.push({ id: sc.id, config: sc.config, coachType: sc.coachType, count: sc.count, firstCoachCenter: S.firstCoachCenter, secondCoachCenter: S.secondCoachCenter, lookahead: LOOKAHEAD, frames, impacts });
}

// impact gain (audioEngine.js scheduleJoints, lines 1137-1140)
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const gains = [];
for (let i = 0; i < 100; i++) {
  const kind = ['joint', 'heel', 'frog', 'lc', 'xing'][i % 5];
  const loco = i % 3 === 0;
  const v = rand() * 40;
  const along = (rand() - 0.5) * 300;
  const lat = (rand() - 0.5) * 40;
  const h = rand() * 6;
  const d = Math.hypot(along, lat, h);
  const kindGain = kind === 'frog' ? MIX.frog : kind === 'xing' ? MIX.xing : kind === 'heel' ? MIX.heel : kind === 'lc' ? MIX.lc : 1;
  const hard = 0.25 + 0.75 * smoothstep(0, 24, v);
  const heavy = loco ? 1.12 : 1;
  gains.push({ kind, loco, v, along, lat, h, g: (MIX.joint * kindGain * hard * heavy) / (1 + Math.pow(d / 4.5, 1.6)) });
}

// ---------------------------------------------------------------- tones, bands, doppler, time to joint
const tones = [];
for (let i = 0; i <= 460; i++) {
  const v = i * 0.1;
  const t = RA.inverterTone(v);
  tones.push({ v, freq: t.freq, pulses: t.pulses, motorHz: t.motorHz });
}
const BAND_SETS = [[30, 70, 110], [35, 90], [70], [70, 80, 100], [26, 42, 55, 100]];
const bands = [];
for (const speeds of BAND_SETS)
  for (const kmh of [1, 10, 26, 30, 35, 41.9, 50, 69.99, 70, 75, 80, 90, 99, 100, 110, 130]) bands.push({ speeds, kmh, w: [...RA.bandWeights(speeds.map((speed) => ({ speed })), kmh)] });
const doppler = [];
for (let i = 0; i < 60; i++) {
  const r = () => (rand() - 0.5) * 400;
  const vv = () => (rand() - 0.5) * 80;
  const c = { sx: r(), sz: r(), svx: vv(), svz: vv(), lx: r(), lz: r(), lvx: vv(), lvz: vv() };
  if (i === 0) Object.assign(c, { lx: c.sx, lz: c.sz });
  if (i === 1) Object.assign(c, { svx: 400, svz: 0, lx: c.sx + 10, lz: c.sz });
  doppler.push({ ...c, f: RA.dopplerFactor({ x: c.sx, z: c.sz }, { x: c.svx, z: c.svz }, { x: c.lx, z: c.lz }, { x: c.lvx, z: c.lvz }) });
}
const timeToJoint = [];
for (let i = 0; i < 40; i++) {
  const axleS = rand() * 100;
  const jointS = axleS + (rand() - 0.4) * 30;
  const v = i % 7 === 0 ? 0.05 : rand() * 40;
  const dir = i % 2 ? 1 : -1;
  const t = RA.timeToJoint(axleS, jointS, v, dir);
  timeToJoint.push({ axleS, jointS, v, dir, infinite: !Number.isFinite(t), t: Number.isFinite(t) ? t : 0 });
}

// ---------------------------------------------------------------- listener (nearestLineS)
// the curved route of railAcoustics.test.js (radius 600 m, then 400 m the other way, then straight)
const R1 = 600;
const R2 = 400;
const A = 900;
const B = 1500;
const testRoute = {
  sample(s, p) {
    let x;
    let z;
    let h;
    if (s < A) {
      x = R1 * Math.sin(s / R1);
      z = R1 * (1 - Math.cos(s / R1));
      h = s / R1;
    } else {
      const x0 = R1 * Math.sin(A / R1);
      const z0 = R1 * (1 - Math.cos(A / R1));
      const h0 = A / R1;
      const u = Math.min(s, B) - A;
      const cx = x0 + R2 * Math.sin(h0);
      const cz = z0 - R2 * Math.cos(h0);
      h = h0 - u / R2;
      x = cx - R2 * Math.sin(h);
      z = cz + R2 * Math.cos(h);
      if (s > B) {
        x += (s - B) * Math.cos(h);
        z += (s - B) * Math.sin(h);
      }
    }
    p.x = x;
    p.z = z;
    return p;
  },
};
const nearest = [];
const routesForNearest = { test: testRoute, 'net-ndls-agc': { sample: sampleOf['net-ndls-agc'] }, 'net-csmt-pune': { sample: sampleOf['net-csmt-pune'] } };
for (const [rid, route] of Object.entries(routesForNearest)) {
  const cams = [
    (t) => ({ s: 100 + t * 25, lat: 14 }),
    (t) => ({ s: 700 + t * 8, lat: -40 }),
    (t) => ({ s: 1200 + 60 * Math.sin(t), lat: 6 + 3 * Math.cos(t) }),
  ];
  for (let ci = 0; ci < cams.length; ci++) {
    let prev = null;
    const p = {};
    for (let i = 0; i < 400; i++) {
      const t = i / 60;
      const c = cams[ci](t);
      const front = c.s + 20 + 0.37 * i;
      route.sample(c.s, p);
      const q = {};
      route.sample(c.s + 1, q);
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const cx = p.x - ((q.z - p.z) / len) * c.lat;
      const cz = p.z + ((q.x - p.x) / len) * c.lat;
      const full = RA.nearestLineS(route, cx, cz, front, null, p);
      const inc = RA.nearestLineS(route, cx, cz, front, prev, p);
      if (i % 4 === 0) {
        nearest.push({ route: rid, cx, cz, around: front, hasFrom: false, from: 0, s: full });
        if (prev !== null) nearest.push({ route: rid, cx, cz, around: front, hasFrom: true, from: prev, s: inc });
      }
      prev = inc;
    }
    // far jumps: the window edge and the 300 m rule send it back to the full search
    for (const off of [-500, 40, 310]) {
      const cx = p.x + off * 0.3;
      const cz = p.z - off * 0.2;
      const front = 700;
      nearest.push({ route: rid, cx, cz, around: front, hasFrom: true, from: front + off, s: RA.nearestLineS(route, cx, cz, front, front + off, p) });
    }
  }
}

// ---------------------------------------------------------------- announcements
const announcements = [];
for (const id of ROUTES) {
  active.setActiveRoute(id);
  const st = active.STATIONS;
  const plain = (s) => ({ id: s.id, name: s.name, hindi: s.hindi ?? '' });
  const origin = st[0];
  const destination = st[st.length - 1];
  for (const [station, platform] of [
    [st[Math.floor(st.length / 2)], 1],
    [destination, 1],
    [destination, 4],
    [st[1] ?? destination, 12],
  ]) {
    const a = arrivalAnnouncement({ origin, destination, station, platform });
    announcements.push({ origin: plain(origin), destination: plain(destination), station: plain(station), platform, hindi: a.hindi, english: a.english });
  }
}
{
  // a station without a Hindi name (falls back to the English one)
  const o = { id: 'aaa', name: 'Alpha' };
  const d = { id: 'zzz', name: 'Zulu Junction', hindi: 'ज़ुलु जंक्शन' };
  for (const [station, platform] of [
    [{ id: 'mmm', name: 'Mid' }, 1],
    [d, 0],
    [d, 9],
  ]) {
    const a = arrivalAnnouncement({ origin: o, destination: d, station, platform });
    announcements.push({ origin: { ...o, hindi: '' }, destination: d, station: { hindi: '', ...station }, platform, hindi: a.hindi, english: a.english });
  }
}

// ---------------------------------------------------------------- the diesel engine and its sound (WDM-3D)
const dieselNotches = [];
for (let i = -5; i <= 105; i++) dieselNotches.push({ lever: i / 100, notch: notchOf(i / 100) });
const DIESEL_RUNS = [
  { id: 'notch by notch to full, back to idle', dt: 1 / 60, segments: [[60, 0], ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [240, n / 8]), [1800, 1], [900, 0.5], [1500, 0]] },
  { id: 'full at once, then a traction cut', dt: 1 / 60, segments: [[900, 1], [600, 1, true], [600, 1], [300, 0.37]] },
  { id: 'revving in neutral, then in gear', dt: 1 / 30, segments: [[600, 1, false, false], [600, 1], [200, 0.2, false, false]] },
  { id: 'a slow device: 0.1 s steps', dt: 0.1, segments: [[100, 0.8], [100, 0.05], [100, 0]] },
];
const dieselRuns = DIESEL_RUNS.map((r) => {
  const d = createDiesel();
  const row = { id: r.id, dt: r.dt, every: 20, segments: [], notch: [], rpm: [], load: [], turbo: [], smoke: [] };
  let k = 0;
  for (const [steps, lever, cut = false, inGear = true] of r.segments) {
    row.segments.push({ steps, lever, cut, inGear });
    for (let i = 0; i < steps; i++) {
      stepDiesel(d, { lever, cut, inGear }, r.dt);
      if (k++ % row.every === 0) for (const key of ['notch', 'rpm', 'load', 'turbo', 'smoke']) row[key].push(d[key]);
    }
  }
  return row;
});
const dieselWeightRows = [];
for (let rpm = 380; rpm <= 1080; rpm += 17.5) dieselWeightRows.push({ rpm, w: dieselWeights(rpm), firingHz: firingHz(rpm) });
const dieselLoops = DIESEL_BANDS.map((b) => {
  const x = renderDieselLoop(b);
  const samples = [];
  for (let i = 0; i < x.length; i += 61) samples.push(Number(x[i].toPrecision(9)));
  return { rpm: b.rpm, load: b.load, length: x.length, every: 61, samples };
});

const out = {
  _generated: new Date().toISOString(),
  _source: 'web/scripts/golden/audio.mjs (audio/railSounds.js, railAcoustics.js, announcements.js; audioEngine.js scheduleJoints pure part)',
  classify,
  plans,
  configs,
  specials,
  walks,
  nextJoint: probesNJ,
  axles,
  schedules,
  gains,
  tones,
  bands,
  doppler,
  timeToJoint,
  nearest,
  announcements,
  dieselNotches,
  dieselRuns,
  dieselWeights: dieselWeightRows,
  dieselLoops,
};
writeFileSync(join(sharedOut, 'audio.json'), JSON.stringify(out));
console.log(
  `audio.json: ${classify.length} names, ${plans.length} plans, ${configs.length} joint configs, ${walks.reduce((n, w) => n + w.s.length, 0)} walked joints, ` +
    `${probesNJ.length} nextJoint probes, ${axles.length} formations, ${schedules.reduce((n, s) => n + s.impacts.length, 0)} scheduled impacts, ` +
    `${tones.length} tones, ${bands.length} band cases, ${nearest.length} listener cases, ${announcements.length} announcements, ${dieselRuns.length} diesel runs, ${dieselLoops.length} diesel loops`,
);
