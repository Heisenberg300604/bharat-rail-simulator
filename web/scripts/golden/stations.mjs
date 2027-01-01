#!/usr/bin/env node
// stations.mjs — golden data for the P3 port of the station world (mobile World/StationGeometry.cs,
// StationSigns.cs, StationBuilder.cs).
//
// Usage: cd web && node scripts/golden/stations.mjs [--dump <dir>]
//
// Imports the REAL web builders (src/game/world/stationBuild.js buildRealStation / buildStation,
// stationSigns.js buildSignAtlas, stationBuildings.js through them) and builds every station of a set of
// real Bharat Network routes. ModelBuilder.add is wrapped, so every shape the web adds is seen after its
// transform: geometry type, material key, colour, bounding box, vertex count. Written to
// ../shared/golden-tests/stations.json (copy to mobile/Assets/Tests/EditMode/TestData/):
//   per station: platforms (x/z extents, top), canopy pieces, FOB deck and look, building (facade) footprint, every sign
//   quad (atlas key, size, position, facing), the text lines on the name board, the atlas rects, the lamp
//   positions (sums) and, per geometry type + material, count / vertices / sums of the box centres and sizes /
//   sum of colours — for the realistic station (the default) and for the classic one.
// `--dump <dir>` also writes every single shape per station (for debugging the C# port; not part of the golden).
//
// The 2D canvas does not exist in Node: `document` is a stub whose canvases only remember their size. Nothing
// recorded here depends on pixels (the board is 1024 px wide and its height depends only on the lines it has).
// JsonUtility cannot read null / dictionaries / nested arrays: absent values are "" or flags, tables are flat.
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });
const dumpAt = process.argv.indexOf('--dump');
const dumpDir = dumpAt > 0 ? process.argv[dumpAt + 1] : null;
if (dumpDir) mkdirSync(dumpDir, { recursive: true });

// ---- canvas stub (see header)
const ctxStub = new Proxy(
  { measureText: () => ({ width: 0 }) },
  { get: (t, k) => (k in t ? t[k] : () => {}), set: () => true },
);
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };

const THREE = await import('three');
const { ModelBuilder } = await import('../../src/game/world/modelBuilder.js');
const { buildRealStation, buildStation, PLATFORM_TOP, CANOPY_H, FOB_DECK } = await import('../../src/game/world/stationBuild.js');
const { fobLook } = await import('../../src/game/world/stationFob.js');
const { buildSignAtlas } = await import('../../src/game/world/stationSigns.js');
const { boardNames, amenitiesFor } = await import('../../src/game/routes/stationRules.js');
const { getRouteDef } = await import('../../src/game/routes/index.js');
const { buildRoute } = await import('../../src/game/routes/buildRoute.js');

const r4 = (x) => Math.round(x * 1e4) / 1e4;

// ---- record every ModelBuilder.add (after its transform)
let rec = null;
const add = ModelBuilder.prototype.add;
ModelBuilder.prototype.add = function (geometry, opts = {}) {
  const type = geometry.type;
  const params = geometry.parameters ?? {};
  let uv = null;
  if (opts.mat === 'signs') {
    const a = geometry.attributes.uv;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < a.count; i++) {
      u0 = Math.min(u0, a.getX(i)); u1 = Math.max(u1, a.getX(i));
      v0 = Math.min(v0, a.getY(i)); v1 = Math.max(v1, a.getY(i));
    }
    uv = [u0, u1, v0, v1];
  }
  const out = add.call(this, geometry, opts);
  if (rec) {
    const mat = opts.mat ?? 'body';
    const list = this.groups.get(mat);
    const g = list[list.length - 1];
    g.computeBoundingBox();
    const bb = g.boundingBox;
    rec.push({
      type, mat, color: new THREE.Color(opts.color ?? '#ffffff').getHex(THREE.SRGBColorSpace), verts: g.attributes.position.count,
      min: [bb.min.x, bb.min.y, bb.min.z], max: [bb.max.x, bb.max.y, bb.max.z],
      params, uv, position: opts.position ?? [0, 0, 0], rotation: opts.rotation ?? [0, 0, 0],
    });
  }
  return out;
};

function groupsOf(prims) {
  const map = new Map();
  for (const p of prims) {
    const key = `${p.type}|${p.mat}`;
    if (!map.has(key)) map.set(key, { key, count: 0, verts: 0, colorSum: 0, cx: 0, cy: 0, cz: 0, sx: 0, sy: 0, sz: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
    const g = map.get(key);
    g.count++;
    g.verts += p.verts;
    g.colorSum += p.color;
    g.cx += (p.min[0] + p.max[0]) / 2; g.cy += (p.min[1] + p.max[1]) / 2; g.cz += (p.min[2] + p.max[2]) / 2;
    g.sx += p.max[0] - p.min[0]; g.sy += p.max[1] - p.min[1]; g.sz += p.max[2] - p.min[2];
    for (let k = 0; k < 3; k++) { g.min[k] = Math.min(g.min[k], p.min[k]); g.max[k] = Math.max(g.max[k], p.max[k]); }
  }
  return [...map.values()].sort((a, b) => (a.key < b.key ? -1 : 1)).map((g) => ({
    key: g.key, count: g.count, verts: g.verts, colorSum: g.colorSum,
    cx: r4(g.cx), cy: r4(g.cy), cz: r4(g.cz), sx: r4(g.sx), sy: r4(g.sy), sz: r4(g.sz),
    x0: r4(g.min[0]), y0: r4(g.min[1]), z0: r4(g.min[2]), x1: r4(g.max[0]), y1: r4(g.max[1]), z1: r4(g.max[2]),
  }));
}

function lightsOf(lights) {
  const sum = (list) => ({ count: list.length, x: r4(list.reduce((n, l) => n + l.x, 0)), y: r4(list.reduce((n, l) => n + l.y, 0)), z: r4(list.reduce((n, l) => n + l.z, 0)) });
  return { tubes: sum(lights.tubes), posts: sum(lights.posts), boards: sum(lights.boards), smallPosts: lights.posts.filter((l) => l.small).length };
}

const near = (a, b) => Math.abs(a - b) < 1e-6;

function recordStation(routeId, station) {
  // ---------------- realistic station (the default)
  const atlas = buildSignAtlas(station);
  rec = [];
  const real = buildRealStation(station, atlas, { modelBuilding: false });
  const prims = rec;
  rec = [];
  const L = station.platformEnd - station.platformStart;
  const classic = buildStation(L, station.layout, station.style, station.side, { modelBuilding: false });
  const classicPrims = rec;
  rec = null;

  // atlas rects by key (nested ones as "pf:<id>", "cg:<code>", "cgTrain:<pf>")
  const rects = [];
  for (const [k, r] of Object.entries(atlas.rects)) {
    // nested sets: platform numbers, ST3 coach codes and train numbers
    if (k === 'pf' || k === 'cg' || k === 'cgTrain') for (const [id, q] of Object.entries(r)) rects.push({ key: `${k}:${id}`, x: q.x, y: q.y, w: q.w, h: q.h });
    else rects.push({ key: k, x: r.x, y: r.y, w: r.w, h: r.h });
  }
  const [AW, AH] = atlas.size;
  const keyOfUv = (uv) => {
    for (const r of rects) {
      if (near(uv[0], r.x / AW) && near(uv[1], (r.x + r.w) / AW) && near(uv[3], 1 - r.y / AH) && near(uv[2], 1 - (r.y + r.h) / AH)) return r.key;
    }
    // a disc's UVs touch its rect's edges too (CircleGeometry spans 0..1), so this never happens
    throw new Error(`sign UV matches no atlas rect at ${station.id}`);
  };
  const signs = prims.filter((p) => p.mat === 'signs').map((p) => ({
    key: keyOfUv(p.uv),
    disc: p.type === 'CircleGeometry',
    w: r4(p.type === 'CircleGeometry' ? p.params.radius * 2 : p.params.width),
    h: r4(p.type === 'CircleGeometry' ? p.params.radius * 2 : p.params.height),
    x: r4(p.position[0]), y: r4(p.position[1]), z: r4(p.position[2]), rotY: r4(p.rotation[1]),
  }));

  // platforms: the body box of each (first 'platform' box per platform: colour #b9b1a4, from the ground)
  const bodies = prims.filter((p) => p.mat === 'platform' && p.color === 0xb9b1a4 && near(p.min[1], 0));
  const roofs = prims.filter((p) => p.mat === 'roof' && p.type === 'BoxGeometry' && near(p.min[1], CANOPY_H) && near(p.max[1], CANOPY_H + 0.18));
  if (bodies.length !== station.layout.platforms.length || roofs.length < bodies.length) throw new Error(`platform count at ${station.id}`);
  // a platform roof is cut where a bridge stair climbs through it: the pieces of each platform, in order
  const canopies = roofs.map((p) => ({ x0: r4(p.min[0]), x1: r4(p.max[0]), z0: r4(p.min[2]), z1: r4(p.max[2]), y: r4(p.min[1]) }));
  const platforms = bodies.map((p, i) => ({
    id: station.layout.platforms[i].id,
    x0: r4(p.min[0]), x1: r4(p.max[0]), z0: r4(p.min[2]), z1: r4(p.max[2]), top: r4(p.max[1] + 0.05),
  }));
  // foot-over-bridge (stationFob.js): its deck slab is the first body box whose top is FOB_DECK, 0.15 m thick, in the deck colour of a look
  const DECKS = { 0xb9b4a9: 'panel', 0xa9a69e: 'truss', 0xaeaaa1: 'girder' };
  const deck = prims.find((p) => p.mat === 'body' && DECKS[p.color] && near(p.max[1], FOB_DECK) && near(p.min[1], FOB_DECK - 0.15));
  const fob = deck
    ? { present: true, look: DECKS[deck.color], x: r4((deck.min[0] + deck.max[0]) / 2), width: r4(deck.max[0] - deck.min[0]), z0: r4(deck.min[2]), z1: r4(deck.max[2]), deckY: r4(deck.max[1]) }
    : { present: false, look: '', x: 0, width: 0, z0: 0, z1: 0, deckY: 0 };
  if (deck && fobLook(station.style) !== fob.look) throw new Error(`bridge look at ${station.id}`);
  // building: the first facade shape is the main block (signature / grand / office / hut); all facade shapes = footprint incl. sheds
  const facade = prims.filter((p) => p.mat === 'facade');
  const main = facade[0];
  const building = {
    kind: station.layout.building,
    x0: r4(main.min[0]), x1: r4(main.max[0]), y1: r4(main.max[1]), z0: r4(main.min[2]), z1: r4(main.max[2]),
    // the web always builds the realistic station's building behind platform 1 (z < 0 = left of the line)
    side: Math.sign(-(main.min[2] + main.max[2]) / 2),
  };

  const names = boardNames(station.name, station.hindi);
  const three = !!station.regional && station.regional !== station.hindi;
  const msl = Number.isFinite(station.msl) ? String(Math.round(station.msl * 100) / 100) : '';
  // stationSigns.js / textures.js drawStationBoard: the lines of the yellow name board, top to bottom
  const boardLines = [...(three ? [station.regional] : []), names.hi, names.en.toUpperCase(), ...(msl ? [`समुद्र तल से ऊँचाई ${msl} मी.  ·  MSL ${msl} M`] : [])];
  const am = amenitiesFor(station.category ?? null);

  if (dumpDir) {
    const line = (p) => `${p.type} ${p.mat} ${p.color.toString(16).padStart(6, '0')} ${p.verts} ${[...p.min, ...p.max].map((v) => v.toFixed(4)).join(' ')}`;
    writeFileSync(join(dumpDir, `${routeId}.${station.id}.real.txt`), prims.map(line).join('\n') + '\n');
    writeFileSync(join(dumpDir, `${routeId}.${station.id}.classic.txt`), classicPrims.map(line).join('\n') + '\n');
  }

  return {
    route: routeId, id: station.id, code: station.code, length: L,
    category: station.category ?? '', signature: station.signature ?? '', layoutId: station.layoutId,
    canopyMaxFinite: Number.isFinite(am.canopyMax), benchEvery: am.benchEvery,
    platforms, canopies, fob, building,
    boardLines, discRegional: three ? station.regional : '', food: station.food ? [station.food.hi, station.food.en.toUpperCase()] : [],
    atlasW: AW, atlasH: AH, rects, signs,
    clockTower: !!real.clockTower,
    shapes: prims.length, groups: groupsOf(prims), lights: lightsOf(real.lights),
    floorBlocks: real.floor.blocks.length, floorSums: [0, 1, 2, 3].map((k) => r4(real.floor.blocks.reduce((n, q) => n + q[k], 0))), seats: real.floor.seats.length, stalls: real.floor.stalls.length,
    classicShapes: classicPrims.length, classicGroups: groupsOf(classicPrims), classicLights: lightsOf(classic.lights),
  };
}

// Routes: Delhi–Agra, Mumbai–Pune, the Chennai coast, Howrah–Kharagpur (east) and enough others to cover every
// signature station, shed kind, script and layout (country halt, long PF1, ghat brake board in both directions).
const ROUTES = [
  'net-ndls-agc', 'net-csmt-pune', 'net-mas-gdr', 'net-hwh-kgp', 'net-bza-vskp', 'net-mmct-st', 'net-agc-vglj',
  'net-igp-kyn', 'net-igp-mmr', 'net-ctc-bls', 'net-bwt-sbc', 'net-gaya-gmo',
];
const stations = [];
for (const id of ROUTES) {
  const route = buildRoute(getRouteDef(id));
  for (const st of route.stations) stations.push(recordStation(id, st));
}
const out = {
  _generated: 'web/scripts/golden/stations.mjs — computed by the web station builders; do not edit',
  platformTop: PLATFORM_TOP, canopyH: CANOPY_H, fobDeck: FOB_DECK,
  routes: ROUTES, stations,
};
const looks = new Set(stations.map((s) => s.fob.look));
if (!['panel', 'truss', 'girder', ''].every((l) => looks.has(l))) throw new Error('not every bridge look is covered');
const file = join(sharedOut, 'stations.json');
writeFileSync(file, JSON.stringify(out));
console.log(`stations.json: ${stations.length} stations on ${ROUTES.length} routes, ${(JSON.stringify(out).length / 1e6).toFixed(2)} MB`);
