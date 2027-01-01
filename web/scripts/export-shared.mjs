#!/usr/bin/env node
// export-shared.mjs — Generate shared/ data from the web game for the mobile port.
//
// Usage: cd web && node scripts/export-shared.mjs
//
// Outputs:
//   ../shared/config/game-config.json    — locomotive physics, consists, coach types
//   ../shared/routes/net-<from>-<to>.json — one per Bharat Network leg, both directions
//   ../shared/network/india-network.json  — hubs, corridors, legs, map layout
//   ../shared/golden-tests/*.json        — input/output pairs for C# validation
//   ../shared/audio/audio.json            — mix levels, ON_DEMAND groups, rail rules, every sound file the
//                                           web can load (mobile/scripts/convert-audio.mjs converts them)
//
// The mobile Unity project reads these from Assets/_Game/Data/.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const webRoot = join(__dirname, '..');
const sharedRoot = join(webRoot, '..', 'shared');

// Ensure output directories exist
for (const dir of ['config', 'routes', 'golden-tests', 'network', 'audio']) {
  mkdirSync(join(sharedRoot, dir), { recursive: true });
}

console.log('Exporting shared data from web game...\n');

// ── 1. Game config ──
// Read straight from src/game/config/gameConfig.js (it imports cleanly in Node), so the
// mobile app always gets the game's real figures. Never hand-copy numbers here.
console.log('1. Game config (train physics, locomotives, consists, coach types)');

const { TRAIN, LOCOMOTIVES, CONSISTS, COACH_TYPES, COACH_MODELS, COACH_MODEL_LOD_M, FORMATION, DIFFICULTY, LIVERIES, RAKE_LIMITS, RAKE_MIXES, COACH_SEATS, COACH_DOORS, locoLength, trainConfigFor } =
  await import('../src/game/config/gameConfig.js');
const { createTrainState, stepTrain } = await import('../src/game/simulation/trainSimulation.js');
const { HORN_CODE_MEANING } = await import('../src/game/simulation/hornCodes.js');

const configOut = {
  _generated: new Date().toISOString(),
  _source: 'web/scripts/export-shared.mjs (from src/game/config/gameConfig.js)',
  // TRAIN defaults; field names match the C# TrainConfig.
  train: TRAIN,
  locomotives: Object.entries(LOCOMOTIVES).map(([id, l]) => ({
    id,
    label: l.label,
    length: locoLength(id),
    standIn: Boolean(l.standIn),
    // drawing: GLB file in public/assets/models/locomotive/, coupler reach past each end, own bogies/wheels
    model: l.model ?? '',
    livery: l.livery ?? '',
    couplerReach: l.couplerReach ?? 0,
    ownRunningGear: Boolean(l.ownRunningGear),
    // lamp housings on the model, [x forward, y up, z right] (absent = the app measures the model's nose)
    lamps: l.lamps ? { head: l.lamps.head, markers: l.lamps.markers.map((at) => ({ at })), tails: l.lamps.tails.map((at) => ({ at })) } : undefined,
    // trainset = the only consist it runs with (Vande Bharat); bogieSpacing 0 = scaled from the WAP-7's by length
    trainset: l.trainset ?? '', isNew: Boolean(l.isNew), bogieSpacing: l.bogieSpacing ?? 0, treadDrop: l.treadDrop ?? 0,
    // 'diesel' = the engine sound and smoke of simulation/dieselEngine.js; '' = electric
    sound: l.sound ?? '',
    exhaust: l.exhaust ?? [], // the diesel's stack, [x forward, y up, z right]; [] = no smoke
    // TRAIN with this loco's figures applied (web trainConfigFor); the consist's coach mass is set at runtime.
    config: trainConfigFor(id),
  })),
  consists: Object.entries(CONSISTS).map(([id, c]) => ({
    id, label: c.label ?? id, type: c.type, livery: c.livery ?? '', count: c.count, massT: c.massT, passenger: Boolean(c.passenger),
    brakeVan: c.brakeVan ?? '',
    // trainsets: the loco it belongs to, the second driving car at the rear, no door camera
    loco: c.loco ?? '', rearCab: c.rearCab ?? '', noDoorView: Boolean(c.noDoorView), isNew: Boolean(c.isNew),
    seats: Boolean(c.seats), // the realistic saloon offers several places (COACH_SEATS)
    // the livery's body + band colours (LIVERIES), for the rake picker's swatch ('' for wagons)
    paint: LIVERIES[c.livery]?.paint ?? '', paint2: LIVERIES[c.livery]?.paint2 ?? '',
  })),
  coachTypes: Object.entries(COACH_TYPES).map(([id, t]) => ({
    id, length: t.length, gap: t.gap, bogieSpacing: t.bogieSpacing, wheelRadius: t.wheelRadius,
    axleOffsets: t.axleOffsets, couplerReach: t.couplerReach ?? 0, model: t.model ?? '',
  })),
  // FORMATION: default loco/coach dimensions and the coupling gap (drawing + physics length)
  formation: {
    locomotive: FORMATION.locomotive, coach: FORMATION.coach, coachCount: FORMATION.coachCount, couplingGap: FORMATION.couplingGap,
  },
  // COACH_MODELS: GLB coach bodies per variant key; recolour = hex list, swap = [{from, to}]
  coachModelLodM: COACH_MODEL_LOD_M,
  coachModels: Object.entries(COACH_MODELS).map(([id, m]) => ({
    id, file: m.file, treadDrop: m.treadDrop ?? 0, lodM: m.lodM ?? COACH_MODEL_LOD_M, livery: m.livery ?? '', interiorFile: m.interiorFile ?? '',
    vanOuter: m.vanOuter ?? 0, vanBody: Boolean(m.vanBody), lettering: Boolean(m.lettering), bayFile: m.bayFile ?? '', // luggage/generator vans: the closed end, a whole model of its own
    recolour: m.recolour ?? [], swap: (m.swap ?? []).map(([from, to]) => ({ from, to })),
  })),
  // how many coaches/wagons the player may choose (RAKE_LIMITS), and the boarding doors per coach type (COACH_DOORS)
  rakeLimits: Object.entries(RAKE_LIMITS).map(([id, l]) => ({ id, min: l.min, max: l.max })),
  // the blue ICF's coach mix (RAKE_MIXES) and the places in the realistic saloon (COACH_SEATS)
  rakeMixes: Object.entries(RAKE_MIXES).map(([id, m]) => ({ id, label: m.label, meta: m.meta })),
  coachSeats: COACH_SEATS.map((q) => ({ id: q.id, label: q.label })),
  coachDoors: Object.entries(COACH_DOORS).map(([id, d]) => ({
    id, xs: d.xs, w: d.w, y0: d.y0, y1: d.y1, z: d.z, style: d.style, plug: d.plug ?? 0, along: d.along ?? 0, maxDeg: d.maxDeg ?? 0, paint: d.paint ?? '',
  })),
  // DIFFICULTY flags (web gameConfig.js); stopZoneHalf null (use the stop's own zone) is exported as 0.
  difficulty: Object.entries(DIFFICULTY).map(([id, d]) => ({
    id, label: d.label, blurb: d.blurb ?? '', stopZoneHalf: d.stopZoneHalf ?? 0, spad: d.spad, kavach: d.kavach, vcd: d.vcd,
    adhesion: d.adhesion, stoppingHud: d.stoppingHud, hints: d.hints,
  })),
};

writeFileSync(
  join(sharedRoot, 'config', 'game-config.json'),
  JSON.stringify(configOut, null, 2)
);
console.log('   -> shared/config/game-config.json');

// ── 2. Golden tests (physics) ──
console.log('\n2. Golden tests (physics verification pairs)');

const goldenPhysics = {
  _generated: new Date().toISOString(),
  _description: 'C# simulation must produce identical outputs within 1e-6 tolerance',
  cases: [
    {
      name: 'stationary train stays stationary with brakes on',
      input: { speedMps: 0, lever: 0, brakeHandle: 1.0, bp: 3.4, bc: 3.8, dt: 1/60 },
      expected: { speedMps: 0, routeDistanceDelta: 0 }
    },
    {
      name: 'coasting at 110 km/h loses speed slowly',
      input: { speedMps: 110/3.6, lever: 0, brakeHandle: 0, bp: 5.0, bc: 0, dt: 10 },
      expected: { speedLossKmh: { min: 0.5, max: 3 } }
    },
    {
      name: 'emergency brake at 100 km/h: speed still > 97 after 1 second',
      input: { speedMps: 100/3.6, emergency: true, dt: 1 },
      expected: { speedKmhMin: 97 }
    },
    {
      name: 'speed limit: rear at 800, front at 1013 in 30 zone returns 30',
      input: { limits: [{ from: 0, to: 950, kmh: 30 }, { from: 950, to: 8000, kmh: 110 }], rear: 800, front: 1013 },
      expected: { speedLimitKmh: 30 }
    },
    {
      name: 'speed limit: rear at 950, front at 1163 returns 110 (cleared)',
      input: { limits: [{ from: 0, to: 950, kmh: 30 }, { from: 950, to: 8000, kmh: 110 }], rear: 950, front: 1163 },
      expected: { speedLimitKmh: 110 }
    }
  ]
};

// Expected values for the stepping cases come from running the web physics itself
// (WAP-7 + 8 LHB, 1/60 s steps), so the C# port is checked against the real game.
{
  const cfg = trainConfigFor('wap7', 'red');
  const run = (setup, secs) => {
    const t = createTrainState({ startDistance: 5000, minDistance: 0, maxDistance: 100000, coachCount: 8, cfg });
    setup(t);
    for (let i = 0; i < Math.round(secs * 60); i++) stepTrain(t, {}, 1 / 60, cfg);
    return t.speedMps * 3.6;
  };
  const coast = goldenPhysics.cases[1];
  const lossKmh = coast.input.speedMps * 3.6 - run((t) => Object.assign(t, coast.input, { dt: undefined }), coast.input.dt);
  coast.name = `coasting at 110 km/h for 10 s loses ${lossKmh.toFixed(2)} km/h (web)`;
  coast.expected = { speedLossKmh: { min: lossKmh - 0.1, max: lossKmh + 0.1 } };
  const emerg = goldenPhysics.cases[2];
  const kmh = run((t) => { t.speedMps = emerg.input.speedMps; t.emergency = true; }, emerg.input.dt);
  emerg.name = `emergency brake at 100 km/h: ${kmh.toFixed(2)} km/h after 1 s (web)`;
  emerg.expected = { speedKmhMin: kmh - 0.1 };
}

writeFileSync(
  join(sharedRoot, 'golden-tests', 'physics-cases.json'),
  JSON.stringify(goldenPhysics, null, 2)
);
console.log('   -> shared/golden-tests/physics-cases.json');

// ── 3–4. Kavach and VCD golden data: computed by scripts/golden/protection.mjs (web modules). ──

// ── 5. Golden tests (Horn codes) ──
const goldenHorn = {
  _generated: new Date().toISOString(),
  cases: [
    {
      name: 'short blast < 0.8s = "o"',
      input: { blastDuration: 0.5 },
      expected: { symbol: 'o' }
    },
    {
      name: 'long blast 0.8-2.5s = "--"',
      input: { blastDuration: 1.5 },
      expected: { symbol: '--' }
    },
    {
      name: 'very long blast >= 2.5s = "-----"',
      input: { blastDuration: 3.0 },
      expected: { symbol: '-----' }
    },
    {
      name: 'two shorts = "o o"',
      input: { sequence: [0.3, 0.3], gaps: [0.5] },
      expected: { code: 'o o', meaning: "Calling for the guard's signal" }
    },
    {
      name: 'one long = "--" (normal departure)',
      input: { sequence: [1.5], gaps: [] },
      expected: { code: '--' }
    }
  ]
};
// Meanings come from the game itself (hornCodes.js), never typed here.
for (const c of goldenHorn.cases) {
  if (c.expected.code) c.expected.meaning = HORN_CODE_MEANING[c.expected.code] ?? '';
}

writeFileSync(
  join(sharedRoot, 'golden-tests', 'horn-cases.json'),
  JSON.stringify(goldenHorn, null, 2)
);
console.log('   -> shared/golden-tests/horn-cases.json');

// ── 6. Bharat Network: routes, network graph, route golden tests ──
// Everything here is computed by importing the web modules (never hand-typed).
// Owner's decision: the Bharat Network legs only; the classic routes are NOT exported.
//
// JsonUtility-friendly conversions applied to every exported route / network JSON
// (the C# side uses Unity's JsonUtility: no dictionaries, no arrays of arrays,
// no mixed-type arrays):
//   * functions are dropped (route.geometry.sample/heightAt/gradeAt/curvatureAt are
//     NOT exported; geometry keeps length + segments[{type,length,curvature,startS,x0,z0,h0}]).
//   * null / undefined values are OMITTED (JsonUtility leaves the C# default):
//     route.road, route.banker (always null here), stations[].category (null for
//     some), timetable[].depart (null on the last row), corridor legs[].maxKmh
//     (null for GMO-ADRA; the generator then uses 110).
//   * arrays of arrays become arrays of objects:
//       route.railJoints.turnouts[] : [a,b] -> { "from": a, "to": b }   (metres along the route)
//       route.railJoints.bridges[]  : [a,b] -> { "from": a, "to": b }
//   * no object-as-map exists in a built network route (verified by scanning every
//     key), so there are no map -> array conversions beyond the two above.
//   * plain nested objects stay objects (e.g. stations[].layout, .style, .food, meta.*).
//   * `lat: [a, b]` (stations[].layout.platforms[].lat) stays a float[] pair.
console.log('\n6. Bharat Network (routes, network graph, route golden tests)');

const { NETWORK } = await import('../src/game/network/indiaNetwork.js');
const { allLegs, legLengthM, legMinutes, legHighlight } = await import('../src/game/network/planner.js');
const { getRouteDef, isRouteId } = await import('../src/game/routes/index.js');
const { buildRoute } = await import('../src/game/routes/buildRoute.js');
const { hubXY, MAP_W, MAP_H, INDIA_VIEWBOX, NETWORK_VIEWBOX, INDIA_MAINLAND_PATH, INDIA_ISLANDS_PATHS, LABEL_LEFT } =
  await import('../src/game/network/mapLayout.js');
const { legId } = await import('../src/game/network/generateLeg.js');

// Remove stale route files from earlier runs (only net-*.json).
import { readdirSync, unlinkSync } from 'fs';
const routesDir = join(sharedRoot, 'routes');
for (const f of readdirSync(routesDir)) if (/^net-.*\.json$/.test(f)) unlinkSync(join(routesDir, f));

/** Deep copy to a JsonUtility-safe plain value (see the header comment above). */
function plain(v, path = '') {
  if (v === null || v === undefined || typeof v === 'function') return undefined;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`Non-finite number at ${path}`);
    return v;
  }
  if (typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    if (path === '.railJoints.turnouts' || path === '.railJoints.bridges') {
      return v.map((p) => {
        if (!Array.isArray(p) || p.length !== 2) throw new Error(`Expected [from,to] pair at ${path}`);
        return { from: p[0], to: p[1] };
      });
    }
    const out = v.map((x) => plain(x, path + '[]'));
    if (out.some((x) => x === undefined)) throw new Error(`null/undefined array element at ${path}`);
    if (out.some((x) => Array.isArray(x))) throw new Error(`Array of arrays at ${path}: add a conversion`);
    const kinds = new Set(out.map((x) => typeof x));
    if (kinds.size > 1) throw new Error(`Mixed-type array at ${path}`);
    return out;
  }
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (/^[0-9]|[^A-Za-z0-9_]/.test(k)) throw new Error(`Map-like key "${k}" at ${path}: convert to an array`);
    const y = plain(x, path + '.' + k);
    if (y !== undefined) out[k] = y;
  }
  return out;
}

// Deterministic PRNG (mulberry32) seeded from a string.
function seeded(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const legsList = allLegs(NETWORK);
const routeIds = [];
for (const { leg } of legsList) {
  routeIds.push(legId(leg.from, leg.to), legId(leg.to, leg.from));
}
const generatedAt = new Date().toISOString();
const goldenRoutes = { _generated: generatedAt, cases: [] };
let routeBytes = 0;

for (const id of routeIds) {
  if (!isRouteId(id)) throw new Error(`Not a route id: ${id}`);
  const def = getRouteDef(id);
  if (def.id !== id) throw new Error(`getRouteDef(${id}) returned ${def.id}`);
  const route = buildRoute(def);
  const out = { _generated: generatedAt, ...plain(route) };
  const text = JSON.stringify(out);
  routeBytes += text.length;
  writeFileSync(join(routesDir, `${id}.json`), text);

  // Golden samples: the same geometry object the game uses (route.geometry.sample).
  const L = route.length;
  const rnd = seeded(id);
  const ss = [0, L / 4, L / 2, (3 * L) / 4, L, rnd() * L, rnd() * L, rnd() * L];
  goldenRoutes.cases.push({
    id,
    length: L,
    stationCount: route.stations.length,
    signalCount: route.signals.length,
    stopCount: route.journey.stops.length,
    startDistance: route.journey.startDistance,
    stopMarker: route.journey.stopMarker,
    double: route.double,
    samples: ss.map((s) => {
      const p = route.geometry.sample(s, {});
      return { s, x: p.x, y: p.y, z: p.z, heading: p.heading };
    }),
  });
}
console.log(`   -> shared/routes/net-*.json (${routeIds.length} routes, ${(routeBytes / 1e6).toFixed(1)} MB)`);

writeFileSync(join(sharedRoot, 'golden-tests', 'route-cases.json'), JSON.stringify(goldenRoutes, null, 2));
console.log('   -> shared/golden-tests/route-cases.json');

// Network file. legs[]: one entry per corridor leg (forward orientation as in the
// corridor); the route for either direction exists as net-<from>-<to> / net-<to>-<from>.
const hubCodes = Object.keys(NETWORK.hubs);
const networkLegs = legsList.map(({ leg, corridor }) => {
  const halts = Math.min(3, Math.max(1, Math.floor(legLengthM(leg.realKm) / 7000)));
  const hl = legHighlight(leg);
  return {
    id: `${leg.from}-${leg.to}`,
    routeId: legId(leg.from, leg.to),
    reverseRouteId: legId(leg.to, leg.from),
    from: leg.from,
    to: leg.to,
    corridorId: corridor.id,
    corridorName: corridor.name,
    realKm: leg.realKm,
    maxKmh: leg.maxKmh ?? 110, // generator default when the data has none
    double: !!leg.double,
    electrified: !!leg.electrified,
    terrain: leg.terrain,
    lengthM: legLengthM(leg.realKm),
    minutes: legMinutes(leg.realKm, Math.ceil(halts / 2)), // same call the planner's trips make
    highlight: hl ?? '', // planner legHighlight(): the ghat/tunnel/bridge name, '' when none
    isHighlight: hl != null,
  };
});

const networkOut = {
  _generated: generatedAt,
  _description: 'Bharat Network from web/src/game/network (indiaNetwork.js, planner.js, mapLayout.js)',
  hubs: plain(Object.values(NETWORK.hubs)),
  corridors: plain(NETWORK.corridors),
  legs: networkLegs,
  defaultTrip: [...NETWORK.defaultTrip],
  map: {
    w: MAP_W,
    h: MAP_H,
    viewBox: { x: NETWORK_VIEWBOX.x, y: NETWORK_VIEWBOX.y, w: NETWORK_VIEWBOX.w, h: NETWORK_VIEWBOX.h },
    indiaViewBox: { x: INDIA_VIEWBOX.x, y: INDIA_VIEWBOX.y, w: INDIA_VIEWBOX.w, h: INDIA_VIEWBOX.h },
    hubs: hubCodes.map((code) => {
      const xy = hubXY(code);
      if (!xy) throw new Error(`No map position for hub ${code}`);
      return { code, x: xy[0], y: xy[1], labelLeft: LABEL_LEFT.has(code) }; // labelLeft: name drawn left of the dot
    }),
    mainlandPath: INDIA_MAINLAND_PATH,
    islandsPaths: [...INDIA_ISLANDS_PATHS],
  },
};
writeFileSync(join(sharedRoot, 'network', 'india-network.json'), JSON.stringify(networkOut, null, 2));
console.log(`   -> shared/network/india-network.json (${hubCodes.length} hubs, ${networkLegs.length} legs)`);

// ── 6. Audio manifest ──
// From src/game/audio/audioManifest.js (MIX, ON_DEMAND, LOOPED, AUDIO_FILES, HORN), railSounds.js (RAIL_RULES,
// planRailSounds on the real rail/sounds.json) and horns/horns.json. A few engine constants are not exported by
// audioEngine.js (it builds a Web Audio graph), so they are read from its SOURCE TEXT (evaluated literals, never
// retyped): LOOKAHEAD, MAX_VOICES, RAIL_TOP, MIX_SEA, PERSPECTIVE, and the makeSeamless fade of every looped
// recording (loadBuffer + storeRailSound). mobile/scripts/convert-audio.mjs bakes those loops offline.
// JsonUtility cannot read null: absent strings are '', absent numbers 0.
console.log('6. Audio manifest (mix levels, on-demand groups, rail rules, sound files)');
{
  const audioRoot = join(webRoot, 'public', 'assets', 'audio');
  const { AUDIO_FILES, ON_DEMAND, LOOPED, MIX, HORN } = await import('../src/game/audio/audioManifest.js');
  const { WELCOME_CODES } = await import('../src/game/audio/announcementClips.js');
  const { RAIL_RULES, RAIL_AUDIO_EXT, planRailSounds } = await import('../src/game/audio/railSounds.js');
  const engineSrc = readFileSync(join(webRoot, 'src', 'game', 'audio', 'audioEngine.js'), 'utf8');

  // `const NAME = <literal>;` at the top level of audioEngine.js, evaluated
  const engineConst = (name) => {
    const m = new RegExp(`\\nconst ${name} = `).exec(engineSrc);
    if (!m) throw new Error(`audioEngine.js: const ${name} not found`);
    let i = m.index + m[0].length;
    let j = i;
    if (engineSrc[i] === '{') {
      let depth = 0;
      for (; j < engineSrc.length; j++) {
        if (engineSrc[j] === '{') depth++;
        else if (engineSrc[j] === '}' && --depth === 0) break;
      }
      j++;
    } else j = engineSrc.indexOf(';', i);
    return Function(`return (${engineSrc.slice(i, j)});`)();
  };
  // makeSeamless fades: loadBuffer (AUDIO_FILES loops) and storeRailSound (one per rail slot)
  const fixedFade = /LOOPED\.has\(key\) \? makeSeamless\(this\.ctx, buf, key === '(\w+)' \? ([\d.]+) : ([\d.]+)\)/.exec(engineSrc);
  if (!fixedFade) throw new Error('audioEngine.js: loadBuffer makeSeamless fade not found');
  const loopFade = (key) => (key === fixedFade[1] ? Number(fixedFade[2]) : Number(fixedFade[3]));
  const storeStart = engineSrc.indexOf('  storeRailSound(');
  const storeBody = engineSrc.slice(storeStart, engineSrc.indexOf('\n  }\n', storeStart));
  const slotFade = {};
  let pending = [];
  for (const line of storeBody.split('\n')) {
    const c = /case '(\w+)':/.exec(line);
    if (c) pending.push(c[1]);
    const f = /seamless\(([\d.]+)\)/.exec(line);
    if (f) for (const sl of pending) slotFade[sl] = Number(f[1]);
    if (/\bbreak;/.test(line)) pending = [];
  }
  for (const r of RAIL_RULES) if (!(r.slot in slotFade)) slotFade[r.slot] = 0; // stored as recorded (not looped)
  if (!slotFade.rollExt || !slotFade.locoIdle) throw new Error('audioEngine.js: storeRailSound fades not found');

  const AUDIO_PREFIX = '/assets/audio/';
  const webPath = (url) => url.slice(url.indexOf(AUDIO_PREFIX) + AUDIO_PREFIX.length).replace(/\?.*$/, '');
  const groupOf = {};
  for (const [g, keys] of Object.entries(ON_DEMAND)) for (const k of keys) groupOf[k] = g;
  const files = [];
  const add = (f) => {
    const dir = f.web.includes('/') ? f.web.slice(0, f.web.indexOf('/')) : '';
    const name = f.web.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
    const folder = dir || 'misc';
    files.push({ key: '', slot: '', group: '', looped: false, seamlessFade: 0, lossless: false, loopStart: 0, loopEnd: 0, ...f, folder, name, resource: `Audio/${folder}/${name}` });
  };
  for (const [key, url] of Object.entries(AUDIO_FILES)) {
    const looped = LOOPED.has(key);
    add({ key, web: webPath(url), role: 'fixed', group: groupOf[key] ?? '', looped, seamlessFade: looped ? loopFade(key) : 0 });
  }
  const railIndex = JSON.parse(readFileSync(join(audioRoot, 'rail', 'sounds.json'), 'utf8'));
  for (const p of planRailSounds(railIndex)) {
    for (const it of [p, ...p.alternates]) {
      const fade = slotFade[it.slot];
      add({ key: it.name, web: `rail/${it.file}`, role: it === p ? 'rail' : 'railAlternate', slot: it.slot, group: p.group ?? '', looped: fade > 0, seamlessFade: fade });
    }
  }
  const hornIndex = JSON.parse(readFileSync(join(audioRoot, 'horns', 'horns.json'), 'utf8')).horns;
  for (const h of hornIndex) {
    // player horns keep their loop points: converted from the lossless file, never baked
    const lossless = /\.(flac|wav)$/i.test(h.file);
    add({ key: h.id, web: `horns/${h.file}`, role: h.kind === 'distant' ? 'hornDistant' : 'hornPlayer', group: h.kind === 'distant' ? 'aiPass' : '', lossless, loopStart: Number(h.loopStart) || 0, loopEnd: Number(h.loopEnd) || 0 });
  }
  const seen = new Set();
  for (const f of files) {
    if (seen.has(f.resource)) throw new Error(`audio: two files map to ${f.resource}`);
    seen.add(f.resource);
    if (!existsSync(join(audioRoot, f.web))) throw new Error(`audio: missing ${f.web}`);
  }

  const audioOut = {
    _generated: generatedAt,
    _source: 'web/scripts/export-shared.mjs (src/game/audio/audioManifest.js, railSounds.js, audioEngine.js constants, horns.json)',
    mix: { ...MIX },
    mixKeys: Object.keys(MIX),
    mixLevels: Object.entries(MIX).map(([key, value]) => ({ key, value })),
    onDemand: Object.entries(ON_DEMAND).map(([group, keys]) => ({ group, keys: [...keys] })),
    looped: [...LOOPED],
    // stations with a recorded welcome (audio/stationAnnouncer.js); the recordings are announcements/<id>.mp3
    welcomeCodes: [...WELCOME_CODES],
    hornSynth: { loopStart: HORN.loopStart, loopEnd: HORN.loopEnd, synthFrequencies: [...HORN.synthFrequencies] },
    railAudioExt: RAIL_AUDIO_EXT.source,
    railRules: RAIL_RULES.map((r) => ({ slot: r.slot, multi: !!r.multi, bed: !!r.bed, group: r.group ?? '', seamlessFade: slotFade[r.slot] })),
    engine: {
      lookahead: engineConst('LOOKAHEAD'),
      maxVoices: engineConst('MAX_VOICES'),
      railTop: engineConst('RAIL_TOP'),
      mixSea: engineConst('MIX_SEA'),
      speedOfSound: engineConst('SPEED_OF_SOUND'),
      perspective: Object.entries(engineConst('PERSPECTIVE')).map(([id, p]) => ({ id, ...p })),
    },
    files,
  };
  writeFileSync(join(sharedRoot, 'audio', 'audio.json'), JSON.stringify(audioOut, null, 2));
  console.log(`   -> shared/audio/audio.json (${files.length} files, ${Object.keys(MIX).length} mix levels)`);
}

console.log('\nDone. Run mobile/scripts/sync-shared.sh to copy shared/ into the Unity project.');
