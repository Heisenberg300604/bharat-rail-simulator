#!/usr/bin/env node
// terrain.mjs — golden data for the P3 port of: terrain (heights, corridor, mesh grid, vertex colours,
// far plane, river water), time of day / weather environment numbers and the rain drop layout.
//
// Usage: cd web && node scripts/golden/terrain.mjs
//
// Imports the REAL web modules (src/game/world/{terrain,biomes,environment,geometry}.js, routes/buildRoute.js)
// and writes ../shared/golden-tests/terrain.json. Every expected value is COMPUTED here, never typed.
// Copy it to mobile/Assets/Tests/EditMode/TestData/ (Tests/EditMode/TerrainWorldTests.cs reads it there).
//
// components/Environment/Terrain.jsx is a React component and cannot be imported in Node: its pure
// builders (buildColumns l.29-38, buildRows l.40-50, buildTerrain l.52-209, buildWater l.212-232) are
// copied below with ROUTE/terrain passed in as arguments; nothing else is changed.
//
// JsonUtility rules: no nulls, no dictionaries, no nested arrays (tables are flat parallel arrays).
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import * as THREE from 'three';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

const { getRouteDef } = await import('../../src/game/routes/index.js');
const { buildRoute } = await import('../../src/game/routes/buildRoute.js');
const { createTerrain, CORRIDOR, BORE } = await import('../../src/game/world/terrain.js');
const { biomeFor } = await import('../../src/game/world/biomes.js');
const ENV = await import('../../src/game/world/environment.js');
const { seededRandom } = await import('../../src/game/world/geometry.js');

const r6 = (x) => Number(x.toFixed(6));
const r4 = (x) => Number(x.toFixed(4));

// ============================================================================ Terrain.jsx (copied)
const CHUNK_ROWS = 40;
const EXTEND = 1600;
const COLS = [0, 1.5, 3, 4.2, 5.6, 7.2, 9, 11.5, 14, 17, 21, 26, 32, 40, 50, 62, 76, 92, 110, 130, 152, 176, 202, 230, 262, 298, 338, 384, 436, 496, 566, 650, 750, 870, 1010, 1180, 1380, 1590, CORRIDOR];
const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

function buildColumns(ROUTE, T) {
  const set = [...COLS, ...COLS.map((c) => -c), T.formation[0], T.formation[1]];
  if (ROUTE.tunnels.length) {
    const { c, hw } = T.bore;
    set.push(c - hw, c + hw, c - hw - 1.4, c + hw + 1.4);
  }
  const sorted = set.sort((a, b) => b - a);
  return sorted.filter((v, i) => i === 0 || Math.abs(v - sorted[i - 1]) > 0.35);
}

function buildRows(ROUTE) {
  const L = ROUTE.length;
  const rows = [];
  for (let s = -EXTEND; s < 0; s += 40) rows.push(s);
  for (let s = 0; s <= L; s += 12) rows.push(s);
  for (let s = L + 40; s <= L + EXTEND; s += 40) rows.push(s);
  for (const t of ROUTE.tunnels) rows.push(t.from - 0.6, t.from, t.to, t.to + 0.6);
  for (const b of ROUTE.bridges) if (b.track !== false) rows.push(b.from, b.to);
  rows.sort((a, b) => a - b);
  return rows.filter((v, i) => i === 0 || v - rows[i - 1] > 0.2);
}

function buildTerrain(ROUTE, T) {
  const biome = biomeFor(ROUTE);
  const pal = Object.fromEntries(Object.entries(biome.ground).map(([k, v]) => [k, new THREE.Color(v)]));
  const rows = buildRows(ROUTE);
  const cols = buildColumns(ROUTE, T);
  const nr = rows.length;
  const nc = cols.length;
  const pos = new Float32Array(nr * nc * 3);
  const lats = new Float32Array(nr * nc);
  const tyRow = new Float32Array(nr);
  const p = {};
  for (let i = 0; i < nr; i++) {
    const s = rows[i];
    const ctx = T.row(Math.min(Math.max(s, 0), ROUTE.length));
    ctx.s = s;
    T.extSample(s, p);
    tyRow[i] = ctx.ty;
    const limL = T.corridorLimit(s, 1);
    const limR = T.corridorLimit(s, -1);
    for (let j = 0; j < nc; j++) {
      const lim = cols[j] >= 0 ? limL : limR;
      const lat = Math.max(-lim, Math.min(lim, cols[j]));
      const h = T.surfaceAt(ctx, lat, lim);
      const k = i * nc + j;
      pos[k * 3] = p.x + p.lx * lat;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = p.z + p.lz * lat;
      lats[k] = lat;
    }
  }
  const nrm = new Float32Array(nr * nc * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const n = new THREE.Vector3();
  const P = (i, j, v) => v.set(pos[(i * nc + j) * 3], pos[(i * nc + j) * 3 + 1], pos[(i * nc + j) * 3 + 2]);
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  for (let i = 0; i < nr; i++) {
    for (let j = 0; j < nc; j++) {
      P(Math.min(nr - 1, i + 1), j, pa);
      P(Math.max(0, i - 1), j, pb);
      a.subVectors(pa, pb);
      P(i, Math.max(0, j - 1), pa);
      P(i, Math.min(nc - 1, j + 1), pb);
      b.subVectors(pa, pb);
      n.crossVectors(b, a).normalize();
      if (n.y < 0) n.negate();
      if (!Number.isFinite(n.y)) n.set(0, 1, 0);
      const o = (i * nc + j) * 3;
      nrm[o] = n.x;
      nrm[o + 1] = n.y;
      nrm[o + 2] = n.z;
    }
  }
  const col = new Float32Array(nr * nc * 3);
  const c = new THREE.Color();
  const water = T.waterLevel;
  for (let i = 0; i < nr; i++) {
    for (let j = 0; j < nc; j++) {
      const k = i * nc + j;
      const h = pos[k * 3 + 1];
      const ny = nrm[k * 3 + 1];
      const lat = lats[k];
      const patch = 0.5 + 0.5 * Math.sin(pos[k * 3] * 0.0071 + Math.cos(pos[k * 3 + 2] * 0.0053) * 2.1) * Math.cos(pos[k * 3 + 2] * 0.0047);
      c.copy(pal.grass).lerp(pal.dust, patch * 0.8);
      const steep = smoothstep(0.86, 0.6, ny) * (1 - smoothstep(250, 450, Math.abs(lat)));
      if (steep > 0) c.lerp(Math.abs(lat) < 40 && Math.abs(h - tyRow[i]) < 25 ? pal.cut : pal.rock, steep * 0.85);
      if (water !== null) {
        c.lerp(pal.sand, smoothstep(water + 2.2, water + 0.3, h));
        if (h < water - 0.2) c.copy(pal.bed);
      }
      if (Math.abs(lat) < 5 && Math.abs(h - tyRow[i] + 0.05) < 0.02) c.lerp(pal.dust, 0.5);
      c.lerp(pal.far, smoothstep(900, CORRIDOR, Math.abs(lat)) * 0.8);
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
    }
  }
  for (const br of ROUTE.bridges) {
    if (!br.river || T.sea) continue;
    for (let i = 0; i < nr; i++) {
      if (rows[i] < br.from - 120 || rows[i] > br.to + 120) continue;
      for (let j = 0; j < nc; j++) {
        const k = i * nc + j;
        const h = pos[k * 3 + 1];
        const t = smoothstep(br.river.level + 2.5, br.river.level + 0.4, h);
        if (t > 0) {
          c.setRGB(col[k * 3], col[k * 3 + 1], col[k * 3 + 2]).lerp(h < br.river.level - 0.3 ? pal.bed : pal.sand, t);
          col[k * 3] = c.r;
          col[k * 3 + 1] = c.g;
          col[k * 3 + 2] = c.b;
        }
      }
    }
  }
  const holeRow = new Uint8Array(nr);
  for (const t of ROUTE.tunnels) {
    for (let i = 0; i < nr - 1; i++) {
      if ((rows[i] >= t.from - 0.7 && rows[i + 1] <= t.from + 0.01) || (rows[i] >= t.to - 0.01 && rows[i + 1] <= t.to + 0.7)) holeRow[i] = 1;
    }
  }
  const { c: bc, hw } = T.bore;
  const inBore = (j) => cols[j] <= bc + hw + 0.01 && cols[j + 1] >= bc - hw - 0.01;
  let chunks = 0;
  let quads = 0;
  let holes = 0;
  for (let r0 = 0; r0 < nr - 1; r0 += CHUNK_ROWS) {
    const r1 = Math.min(nr - 1, r0 + CHUNK_ROWS);
    chunks++;
    for (let i = r0; i < r1; i++) {
      for (let j = 0; j < nc - 1; j++) {
        if (holeRow[i] && inBore(j)) {
          holes++;
          continue;
        }
        quads++;
      }
    }
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let k = 0; k < nr * nc; k += 7) {
    minX = Math.min(minX, pos[k * 3]);
    maxX = Math.max(maxX, pos[k * 3]);
    minZ = Math.min(minZ, pos[k * 3 + 2]);
    maxZ = Math.max(maxZ, pos[k * 3 + 2]);
  }
  const size = Math.max(maxX - minX, maxZ - minZ) + 9000;
  return { rows, cols, nr, nc, pos, nrm, col, chunks, quads, holes, farColor: pal.far, bounds: { minX, maxX, minZ, maxZ, size } };
}

// ============================================================================ routes
// plains / ghat climb (zones rel 110) / tunnel + tight curves, east / coast, 4 rivers / Bengal
const ROUTES = ['net-ndls-agc', 'net-csmt-pune', 'net-gaya-dhn', 'net-bbs-vskp', 'net-hwh-kgp'];
const LATS = [-1795, -1500, -900, -520, -300, -170, -120, -75, -40, -25, -18, -13.5, -9.5, -7, -2.65, 0, 2, 4.2, 6, 8, 13, 18, 25, 40, 75, 120, 170, 300, 520, 900, 1500, 1795];

const terrainCases = ROUTES.map((id) => {
  const r = buildRoute(getRouteDef(id));
  if (r.id !== id) throw new Error(`route ${id} not found`);
  const T = createTerrain(r);
  const L = r.length;

  // where to sample heights: evenly along the line + around every feature
  const ss = new Set();
  for (let i = 0; i <= 48; i++) ss.add(Math.round((L * i) / 48));
  for (const b of r.bridges) for (const d of [-90, -30, 2, 40, 75]) ss.add(b.from + d), ss.add(b.to - d);
  for (const t of r.tunnels) for (const d of [-200, -100, -30, -0.3, 0.5, 30, 100, 160]) ss.add(t.from + d), ss.add(t.to - d);
  for (const st of r.stations) for (const d of [-650, -500, -200]) ss.add(st.platformStart + d), ss.add(st.platformEnd - d);
  for (const z of r.terrain.zones) for (const d of [-150, 0, 150]) ss.add(z.from + d), ss.add(z.to + d);
  const sList = [...ss].filter((s) => s >= 0 && s <= L).sort((a, b) => a - b);

  const hs = [];
  const hlat = [];
  const ground = [];
  const natural = [];
  const under = [];
  for (const s of sList) {
    const c = T.row(s);
    for (const lat of LATS) {
      hs.push(r6(s));
      hlat.push(lat);
      ground.push(r6(T.groundY(s, lat)));
      natural.push(r6(T.naturalAt(c, lat)));
      under.push(T.underwater(s, lat) ? 1 : 0);
    }
  }
  const limS = [];
  const limL = [];
  const limR = [];
  for (let i = 0; i <= 60; i++) {
    const s = -EXTEND + ((L + 2 * EXTEND) * i) / 60;
    limS.push(r6(s));
    limL.push(r6(T.corridorLimit(s, 1)));
    limR.push(r6(T.corridorLimit(s, -1)));
  }

  const built = buildTerrain(r, T);
  const { nr, nc, pos, nrm, col } = built;
  // sampled vertices: every 61st, plus whole rows at tunnel portals / bridge ends / the two line ends
  const pick = new Set();
  for (let k = 0; k < nr * nc; k += 61) pick.add(k);
  const wholeRow = (s) => {
    let bi = 0;
    for (let i = 0; i < nr; i++) if (Math.abs(built.rows[i] - s) < Math.abs(built.rows[bi] - s)) bi = i;
    for (let j = 0; j < nc; j++) pick.add(bi * nc + j);
  };
  for (const t of r.tunnels) [t.from - 0.6, t.from, t.from + 60, t.to, t.to + 0.6].forEach(wholeRow);
  for (const b of r.bridges.slice(0, 2)) [b.from, (b.from + b.to) / 2, b.to + 60].forEach(wholeRow);
  [-EXTEND, 0, L, L + EXTEND].forEach(wholeRow);
  const vk = [...pick].sort((a, b) => a - b);

  const water = r.bridges.filter((b) => b.river && !(T.sea && Math.abs(b.river.level - T.sea.level) < 0.5));
  const p = {};
  return {
    id,
    biome: r.scenery?.biome ?? 'plains',
    length: L,
    baseLevel: r6(T.baseLevel),
    roadBase: r6(T.roadBase),
    formationLo: T.formation[0],
    formationHi: T.formation[1],
    boreC: T.bore.c,
    boreHw: T.bore.hw,
    hasWater: T.hasWater ? 1 : 0,
    nr,
    nc,
    cols: built.cols,
    rowsEvery: 23,
    rows: built.rows.filter((_, i) => i % 23 === 0).map(r6),
    rowSum: r4(built.rows.reduce((a, b) => a + b, 0)),
    chunks: built.chunks,
    quads: built.quads,
    holes: built.holes,
    farSize: r4(built.bounds.size),
    farX: r4((built.bounds.minX + built.bounds.maxX) / 2),
    farZ: r4((built.bounds.minZ + built.bounds.maxZ) / 2),
    farY: r6(T.baseLevel - 0.25),
    farColor: [built.farColor.r, built.farColor.g, built.farColor.b].map(r6),
    waterColor: new THREE.Color(biomeFor(r).water).toArray().map(r6),
    // river strips (buildWater): centre, heading, length along the line (width is CORRIDOR * 2)
    waterX: water.map((b) => r4(r.geometry.sample((b.from + b.to) / 2, p).x)),
    waterZ: water.map((b) => r4(r.geometry.sample((b.from + b.to) / 2, p).z)),
    waterY: water.map((b) => b.river.level),
    waterHeading: water.map((b) => r6(r.geometry.sample((b.from + b.to) / 2, p).heading)),
    waterLen: water.map((b) => b.to - b.from + 220),
    hs,
    hlat,
    ground,
    natural,
    under,
    limS,
    limL,
    limR,
    vk,
    vx: vk.map((k) => r4(pos[k * 3])),
    vy: vk.map((k) => r4(pos[k * 3 + 1])),
    vz: vk.map((k) => r4(pos[k * 3 + 2])),
    vny: vk.map((k) => r4(nrm[k * 3 + 1])),
    vr: vk.map((k) => r6(col[k * 3])),
    vg: vk.map((k) => r6(col[k * 3 + 1])),
    vb: vk.map((k) => r6(col[k * 3 + 2])),
  };
});

// ============================================================================ environment
const envOut = (e) => ({
  sunDir: e.sunDir.toArray().map(r6),
  sunColor: e.sunColor.toArray().map(r6),
  sunIntensity: r6(e.sunIntensity),
  hemiSky: e.hemiSky.toArray().map(r6),
  hemiGround: e.hemiGround.toArray().map(r6),
  hemiIntensity: r6(e.hemiIntensity),
  horizon: e.horizon.toArray().map(r6),
  zenith: e.zenith.toArray().map(r6),
  fogColor: e.fogColor.toArray().map(r6),
  fogNear: r6(e.fogNear),
  fogFar: r6(e.fogFar),
  sunGlow: e.sunGlow.toArray().map(r6),
  sunVisible: r6(e.sunVisible),
  night: r6(e.night),
  lamps: r6(e.lamps),
  exposure: r6(e.exposure),
  stars: r6(e.stars),
  envIntensity: r6(e.envIntensity),
  rain: r6(e.rain),
  halo: r6(e.halo),
  speedLimitKmh: e.speedLimitKmh ?? 0, // 0 = none
  fog: r6(e.fog),
  cloud: r6(e.cloud),
});
const LIVE = [
  { fog: 0, rain: 0, cloud: 0 },
  { fog: 0.5, rain: 0, cloud: 0.3 },
  { fog: 0, rain: 0.7, cloud: 0.9 },
  { fog: 1, rain: 0, cloud: 0.2 },
  { fog: 0, rain: 0, cloud: 0.6 },
  { fog: 0.2, rain: 1, cloud: 1 },
];
const envCases = [];
for (const timeKey of ['morning', 'noon', 'evening', 'night']) {
  for (const far of [1000, 1500]) {
    for (const weatherKey of ['clear', 'fog', 'rain']) envCases.push({ timeKey, weatherKey, far, liveFog: 0, liveRain: 0, liveCloud: 0, env: envOut(ENV.computeEnvironment(timeKey, weatherKey, far)) });
    for (const w of LIVE) envCases.push({ timeKey, weatherKey: 'changing', far, liveFog: w.fog, liveRain: w.rain, liveCloud: w.cloud, env: envOut(ENV.computeEnvironment(timeKey, 'changing', far, w)) });
  }
}
// blending (Atmosphere.jsx EnvironmentController): snap to A, then blend towards B at 60 fps
const damp = (lambda, dt) => 1 - Math.exp(-lambda * dt); // Cameras/cameraConstants.js
const blendCases = [
  ['noon', 'clear', 'night', 'fog'],
  ['morning', 'rain', 'evening', 'clear'],
].map(([t0, w0, t1, w1]) => {
  ENV.snapEnvironment(ENV.computeEnvironment(t0, w0, 1500));
  const target = ENV.computeEnvironment(t1, w1, 1500);
  const k = damp(1.6, 1 / 60);
  const steps = [];
  let movingUntil = -1;
  for (let i = 1; i <= 900; i++) {
    const moving = ENV.blendEnvironment(target, k);
    if (moving) movingUntil = i;
    if (i === 1 || i === 30 || i === 120 || i === 400 || i === 900) steps.push({ step: i, moving: moving ? 1 : 0, env: envOut(ENV.envState) });
  }
  return { fromTime: t0, fromWeather: w0, toTime: t1, toWeather: w1, far: 1500, k, movingUntil, steps };
});

// ============================================================================ rain (Weather.jsx makeRain l.24-37)
const rand = seededRandom(5);
const rain = [];
for (let i = 0; i < 12; i++) rain.push(r6(rand() * 70), r6(rand() * 32), r6(rand() * 70)); // BOX 70, HEIGHT 32

const out = {
  _generated: new Date().toISOString(),
  _description: 'web world/terrain.js + Terrain.jsx builders, world/environment.js, Weather.jsx rain layout (scripts/golden/terrain.mjs)',
  corridor: CORRIDOR,
  boreSingle: BORE.single,
  boreDouble: BORE.double,
  terrain: terrainCases,
  environment: envCases,
  blends: blendCases,
  rainDrops: rain,
};
const file = join(sharedOut, 'terrain.json');
const json = JSON.stringify(out);
writeFileSync(file, json);
console.log(`terrain.json: ${terrainCases.length} routes, ${terrainCases.reduce((a, c) => a + c.ground.length, 0)} heights, ${terrainCases.reduce((a, c) => a + c.vk.length, 0)} vertices, ${envCases.length} environments, ${(json.length / 1e6).toFixed(2)} MB`);
for (const c of terrainCases) console.log(`  ${c.id}: ${c.nr} rows x ${c.nc} cols, ${c.chunks} chunks, ${c.quads * 2} triangles, ${c.holes} portal holes, base ${c.baseLevel}`);
