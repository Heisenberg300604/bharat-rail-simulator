#!/usr/bin/env node
// scenery.mjs — golden data for the P3 port of the lineside scenery (classic + rich) and the road layout.
//
// Usage: cd web && node scripts/golden/scenery.mjs
// Writes ../shared/golden-tests/scenery.json, copies it to ../mobile/Assets/Tests/EditMode/TestData/scenery.json
// and regenerates ../mobile/Assets/_Game/Scripts/World/SceneryShapes.cs (the unit shapes kit.js gets from
// three.js: cylinder, cone, icosahedron, dome, sphere — written out as tables so C# has the same corners).
//
// Imports the REAL web modules: world/richScenery.js (buildRichScenery), world/kit.js, world/terrain.js,
// world/placement.js, world/roadLayout.js, world/biomes.js. The classic placement lives inside a React
// component (components/Environment/Scenery.jsx generate(), lines 30–141) and cannot be imported, so it is
// copied below line for line.
//
// What is recorded for each route (and scenery density):
//   classic  counts of every list, the first items of each list in full, and sums over the whole list
//   rich     every Kit.place() call in order (x, y, z, yaw, layer, and how many vertices that item added —
//            the vertex count identifies the model, its variant and its size): the first PLACE_HEAD calls
//            and every PLACE_STEP-th after; for EVERY 600 m cell of both layers the vertex count and the
//            sum of all vertex positions; the villagers; how many classic items were replaced
//   terrain  ground height / under-water at a grid of (s, lat) (the placement depends on it)
// JsonUtility-friendly: no nulls, dictionaries or nested arrays.
import { writeFileSync, mkdirSync, copyFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import * as THREE from 'three';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repo = join(__dirname, '..', '..', '..');

const AR = await import('../../src/game/routes/activeRoute.js');
const { Kit } = await import('../../src/game/world/kit.js');
const RS = await import('../../src/game/world/richScenery.js');
const TER = await import('../../src/game/world/terrain.js');
const PL = await import('../../src/game/world/placement.js');
const RL = await import('../../src/game/world/roadLayout.js');
const { biomeFor } = await import('../../src/game/world/biomes.js');
const { seededRandom } = await import('../../src/game/world/geometry.js');

const sig = (x, n = 10) => (Number.isFinite(x) ? Number(x.toPrecision(n)) : x);
const PLACE_HEAD = 400;
const PLACE_STEP = 23;
const CLASSIC_HEAD = 40;

// ============================================================ classic scenery (Scenery.jsx 23–141)

function pickWeighted(rand, weights) {
  const total = Object.values(weights).reduce((n, w) => n + w, 0);
  let r = rand() * total;
  for (const [k, w] of Object.entries(weights)) if ((r -= w) <= 0) return k;
  return Object.keys(weights)[0];
}

function generate() {
  const { ROUTE, route, TUNNELS, BRIDGES } = AR;
  const { inStationYard, townAt, onBridgeOrPortal, footprint } = PL;
  const { onRoad } = RL;
  const rand = seededRandom(2024);
  const biome = biomeFor(ROUTE);
  const L = route.length;
  const p = {};
  const out = { roundTrees: [], tallTrees: [], palms: [], fields: [], ponds: [], buildings: [], tanks: [], kmPosts: [], rocks: [] };
  const place = (s, lat) => {
    route.sample(s, p);
    return { x: p.x + p.lx * lat, z: p.z + p.lz * lat, yaw: -p.heading };
  };
  const leafTints = ['#ffffff', '#e8f5d8', '#f4ffe6', '#dbe9c8', '#fff8e0'];

  // trees
  const treeStep = 8;
  for (let s = -400; s < L + 400; s += treeStep) {
    const town = townAt(s);
    for (const side of [1, -1]) {
      if (rand() > biome.treeDensity * (town ? 0.4 : 0.6)) continue;
      const lat = side * (14 + rand() * rand() * 360);
      const ts = s + rand() * treeStep;
      if (inStationYard(ts, lat) || onRoad(ts, lat, 3.2) || onBridgeOrPortal(ts, lat)) continue;
      const fp = footprint(ts, lat, 2, 2);
      if (!fp || fp.max - fp.min > 2.2) continue; // no trees in water or on cliff faces
      const pos = place(ts, lat);
      const kind = pickWeighted(rand, biome.trees);
      const scale = 0.75 + rand() * 0.6;
      const list = kind === 'palm' ? out.palms : kind === 'tall' ? out.tallTrees : out.roundTrees;
      const short = kind === 'palm' && ROUTE.scenery.biome === 'bengal' && rand() < 0.35; // banana-like
      list.push({
        ...pos,
        y: fp.min,
        yaw: rand() * Math.PI * 2,
        sx: scale,
        sy: scale * (short ? 0.35 : 0.85 + rand() * 0.3),
        sz: scale,
        color: leafTints[Math.floor(rand() * leafTints.length)],
        r: rand(),
        s: ts,
        lat,
        kind,
        short,
      });
    }
  }

  // fields and ponds on level ground away from towns
  for (let s = -300; s < L + 300; s += 55) {
    if (townAt(s) >= 1) continue;
    for (const side of [1, -1]) {
      if (rand() > biome.fieldDensity) continue;
      const w = 40 + rand() * 90;
      const d = 30 + rand() * 80;
      const lat = side * (24 + d / 2 + rand() * 230);
      let blocked = inStationYard(s, lat) || onBridgeOrPortal(s, lat);
      for (let i = -2; i <= 2 && !blocked; i++) for (let j = -2; j <= 2 && !blocked; j++) blocked = onRoad(s + (i * w) / 4, lat + (j * d) / 4, 0, 4);
      if (blocked) continue;
      const fp = footprint(s, lat, w, d);
      if (!fp || fp.max - fp.min > 1.4) continue;
      const pond = rand() < biome.ponds;
      if (pond) {
        const r = Math.min(w, d) * 0.35;
        out.ponds.push({ ...place(s, lat), y: fp.max + 0.04, sx: r, sy: 1, sz: r * (0.7 + rand() * 0.5), r: rand(), s, lat, rad: r });
      } else {
        out.fields.push({ ...place(s, lat), y: (fp.min + fp.max) / 2 + 0.02, sx: w, sy: fp.max - fp.min + 0.12, sz: d, color: biome.fields[Math.floor(rand() * biome.fields.length)], r: rand(), s, lat });
      }
    }
  }

  const addBuilding = (s, lat, big) => {
    if (inStationYard(s, lat) || onBridgeOrPortal(s, lat)) return;
    const floors = big ? 2 + Math.floor(rand() * 4) : 1 + Math.floor(rand() * 2);
    const h = floors * 3 + 0.6;
    const w = 4 * (2 + Math.floor(rand() * (big ? 3 : 2)));
    const d = 6 + rand() * 8;
    if (onRoad(s, lat, Math.hypot(w, d) / 2, 3)) return; // never build on a road
    const fp = footprint(s, lat, w, d);
    if (!fp || fp.max - fp.min > 2.5) return;
    const pos = place(s, lat);
    const base = fp.min - 0.3;
    const hh = h + (fp.max - base);
    const building = { ...pos, y: base + hh / 2, sx: w, sy: hh, sz: d, color: biome.plaster[Math.floor(rand() * biome.plaster.length)], r: rand(), s, lat, floors, base, big };
    out.buildings.push(building);
    if (rand() < 0.6) {
      // the ubiquitous black plastic water tank on the roof
      route.sample(s, p);
      const off = (rand() - 0.5) * (w * 0.5);
      out.tanks.push({ x: pos.x + Math.cos(p.heading) * off, y: base + hh + 0.75, z: pos.z + Math.sin(p.heading) * off, r: rand(), building });
    }
  };
  // towns around stations
  for (let s = 0; s < L; s += 13) {
    const town = townAt(s);
    if (!town) continue;
    for (const side of [1, -1]) if (rand() < 0.75 * town * biome.buildingDensity) addBuilding(s, side * (26 + rand() * 280 * town), town >= 1);
  }
  // villages along the line
  for (const vs of ROUTE.scenery.villages ?? []) {
    for (let k = 0; k < 2; k++) {
      const side = rand() < 0.5 ? 1 : -1;
      const lat0 = 60 + rand() * 200;
      const n = Math.round((6 + Math.floor(rand() * 10)) * Math.min(1.4, biome.buildingDensity + 0.2));
      for (let j = 0; j < n; j++) addBuilding(vs + (rand() - 0.5) * 160, side * (lat0 + rand() * 80), false);
    }
  }

  // boulders on hillsides (basalt in the ghats, laterite in the Konkan)
  if (biome.rocks > 0) {
    const rockCols = ROUTE.scenery.biome === 'konkan' ? ['#8a4a32', '#9b5a3c', '#7a4330'] : ['#5b5850', '#6a665c', '#4f4c45'];
    for (let s = 0; s < L; s += 14) {
      if (rand() > biome.rocks) continue;
      const side = rand() < 0.5 ? 1 : -1;
      const lat = side * (10 + rand() * 260);
      if (inStationYard(s, lat) || onRoad(s, lat, 3) || onBridgeOrPortal(s, lat)) continue;
      const fp = footprint(s, lat, 3, 3);
      if (!fp) continue;
      const sc = 0.8 + rand() * rand() * 4;
      out.rocks.push({ ...place(s, lat), y: fp.min + sc * 0.3, yaw: rand() * 6.3, sx: sc * (0.8 + rand() * 0.6), sy: sc * (0.5 + rand() * 0.5), sz: sc, color: rockCols[Math.floor(rand() * rockCols.length)], r: rand() });
    }
  }

  for (let s = 1000; s < L; s += 1000) {
    if (TUNNELS.some((t) => s > t.from - 5 && s < t.to + 5) || BRIDGES.some((b) => b.track !== false && s > b.from - 5 && s < b.to + 5)) continue;
    out.kmPosts.push({ ...place(s, 3.4), y: route.heightAt(s) + 0.6, sx: 0.25, sy: 1.2, sz: 0.25 });
  }
  return out;
}

// ============================================================ recording

const CLASSIC_LISTS = ['roundTrees', 'tallTrees', 'palms', 'fields', 'ponds', 'buildings', 'tanks', 'rocks', 'kmPosts'];
const NUM = ['x', 'y', 'z', 'yaw', 'sx', 'sy', 'sz', 'r', 's', 'lat', 'floors', 'base', 'rad'];

function classicRecord(all) {
  const lists = [];
  for (const name of CLASSIC_LISTS) {
    const list = all[name];
    const sum = { x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0, r: 0 };
    for (const it of list) for (const k of Object.keys(sum)) sum[k] += it[k] ?? 0;
    lists.push({
      name,
      count: list.length,
      sumX: sig(sum.x), sumY: sig(sum.y), sumZ: sig(sum.z), sumSx: sig(sum.sx), sumSy: sig(sum.sy), sumSz: sig(sum.sz), sumR: sig(sum.r),
      head: list.slice(0, CLASSIC_HEAD).map((it) => {
        const o = { color: it.color ?? '', kind: it.kind ?? '', short: !!it.short, big: !!it.big };
        for (const k of NUM) o[k] = sig(it[k] ?? 0);
        return o;
      }),
    });
  }
  return lists;
}

/** Run buildRichScenery with every Kit.place() logged. */
function richRecord(all, density) {
  const log = [];
  let last = null;
  const origPlace = Kit.prototype.place;
  const near = new WeakSet();
  const close = () => {
    if (last) last.verts = last.kit.n - last.n0;
  };
  Kit.prototype.place = function (x, y, z, yaw = 0) {
    close();
    last = { kit: this, n0: this.n, x, y, z, yaw, verts: 0 };
    log.push(last);
    return origPlace.call(this, x, y, z, yaw);
  };
  let out;
  try {
    out = RS.buildRichScenery(all, density);
  } finally {
    Kit.prototype.place = origPlace;
  }
  // close() ran for every item but the last; finish() has dropped kit.n? No: n stays.
  close();
  for (const k of out.near.values()) near.add(k);
  const cells = (map) =>
    [...map.entries()]
      .map(([key, kit]) => {
        const [cx, cz] = key.split(',').map(Number);
        const g = kit.build();
        let sx = 0, sy = 0, sz = 0, sc = 0;
        if (g) {
          for (const c of g.attributes.color.array) sc += c; // linear light
          const p = g.attributes.position.array;
          for (let i = 0; i < p.length; i += 3) {
            sx += p[i];
            sy += p[i + 1];
            sz += p[i + 2];
          }
        }
        return { cx, cz, verts: kit.vertexCount, sumX: sig(sx), sumY: sig(sy), sumZ: sig(sz), sumC: sig(sc) };
      })
      .sort((a, b) => a.cx - b.cx || a.cz - b.cz);
  const places = [];
  log.forEach((e, i) => {
    if (i < PLACE_HEAD || i % PLACE_STEP === 0) places.push({ i, near: near.has(e.kit) ? 1 : 0, x: sig(e.x), y: sig(e.y), z: sig(e.z), yaw: sig(e.yaw), verts: e.verts });
  });
  const removedBy = CLASSIC_LISTS.map((name) => all[name].filter((it) => out.removed.has(it)).length);
  const people = out.people.map((pp) => ({
    x: sig(pp.x), y: sig(pp.y), z: sig(pp.z), yaw: sig(pp.yaw), anim: pp.anim, phase: sig(pp.phase), speed: sig(pp.speed ?? 0), range: sig(pp.range ?? 0),
    kind: pp.person.kind, top: pp.person.top, bottom: pp.person.bottom, skin: pp.person.skin, sari: pp.person.sari, headLoad: pp.person.headLoad, bag: pp.person.bag, scale: sig(pp.person.scale),
  }));
  return {
    placeCount: log.length,
    totalVerts: log.reduce((n, e) => n + e.verts, 0),
    places,
    far: cells(out.far),
    near: cells(out.near),
    removedTotal: out.removed.size,
    removedBy,
    peopleCount: people.length,
    people: people.filter((_, i) => i < 80 || i % 9 === 0),
    peopleIndex: people.map((_, i) => i).filter((i) => i < 80 || i % 9 === 0),
  };
}

function terrainRecord() {
  const T = TER.terrain;
  const L = AR.route.length;
  const rand = seededRandom(4242);
  const out = [];
  const lats = [0, 6, -11, 14.5, -22, 40, -75, 130, -260, 420, -700, 1100];
  for (let k = 0; k < 60; k++) {
    const s = -300 + rand() * (L + 600);
    const lat = lats[k % lats.length] + (rand() - 0.5) * 6;
    out.push({ s: sig(s, 12), lat: sig(lat, 12), y: 0, wet: false });
  }
  // and at every bridge and tunnel (the special cases)
  for (const b of AR.BRIDGES) for (const f of [0.1, 0.5]) for (const lat of [0, 9, -30, 120]) out.push({ s: sig(b.from + (b.to - b.from) * f, 12), lat, y: 0, wet: false });
  for (const t of AR.TUNNELS) for (const f of [-0.05, 0.02, 0.5]) for (const lat of [0, 12, -60, 300]) out.push({ s: sig(t.from + (t.to - t.from) * f, 12), lat, y: 0, wet: false });
  for (const o of out) {
    o.y = sig(T.groundY(o.s, o.lat), 12);
    o.wet = T.underwater(o.s, o.lat);
  }
  return out;
}

function routeCase(id, density) {
  AR.setActiveRoute(id);
  if (AR.routeId !== id) throw new Error(`route ${id} did not become active (${AR.routeId})`);
  const t0 = Date.now();
  const all = generate();
  const classic = classicRecord(all);
  const rich = richRecord(all, density);
  const c = { id, density, biome: AR.ROUTE.scenery.biome, length: AR.route.length, classic, rich, terrain: terrainRecord() };
  console.log(`   ${id} @${density}: classic ${classic.map((l) => l.count).join('/')}, rich ${rich.placeCount} items, ${rich.totalVerts} verts, ${rich.far.length}+${rich.near.length} cells, ${rich.peopleCount} people (${Date.now() - t0} ms)`);
  return c;
}

/** Road layout (world/roadLayout.js) on the classic routes that have a highway and level crossings. */
function roadCase(id) {
  AR.setActiveRoute(id);
  const { ROAD, LEVEL_CROSSINGS, STATIONS } = AR;
  const rand = seededRandom(31);
  const samples = [];
  const L = AR.route.length;
  for (let k = 0; k < 80; k++) {
    const s = -200 + rand() * (L + 400);
    const lat = (rand() - 0.5) * (k % 3 ? 700 : 80);
    const radius = k % 4 === 0 ? 3 : 0;
    samples.push({ s: sig(s, 12), lat: sig(lat, 12), radius, offset: sig(RL.highwayOffset(s), 12), clearance: Math.min(1e9, sig(RL.roadClearance(s, lat, radius), 12)), onRoad: RL.onRoad(s, lat, radius) });
  }
  return {
    id,
    hasRoad: !!ROAD,
    roadLateral: ROAD?.lateral ?? 0,
    roadFrom: ROAD?.from ?? 0,
    roadTo: ROAD?.to ?? 0,
    roadWidth: ROAD?.width ?? 0,
    crossings: LEVEL_CROSSINGS.map((lc) => {
      const [lo, hi] = RL.crossRoadSpan(lc);
      return { id: lc.id, s: lc.s, lo, hi };
    }),
    stations: STATIONS.map((st) => ({ platformStart: st.platformStart, platformEnd: st.platformEnd })),
    samples,
  };
}

// ============================================================ unit shapes (kit.js 30–48)

const SHAPE_KEYS = ['cyl:4', 'cyl:5', 'cyl:6', 'cyl:8', 'cyl:10', 'tube:8', 'cone:6', 'cone:8', 'cone:10', 'ico', 'dome:8', 'dome:10', 'sphere:6', 'sphere:8'];
function shapeTable(key) {
  let g;
  const [kind, n] = key.split(':');
  const segs = Number(n) || 6;
  if (kind === 'cyl') g = new THREE.CylinderGeometry(1, 1, 1, segs, 1, false);
  else if (kind === 'tube') g = new THREE.CylinderGeometry(1, 1, 1, segs, 1, true);
  else if (kind === 'cone') g = new THREE.ConeGeometry(1, 1, segs, 1, true);
  else if (kind === 'ico') g = new THREE.IcosahedronGeometry(1, segs === 6 ? 0 : segs);
  else if (kind === 'dome') g = new THREE.SphereGeometry(1, segs, Math.max(2, segs >> 1), 0, Math.PI * 2, 0, Math.PI / 2);
  else if (kind === 'sphere') g = new THREE.SphereGeometry(1, segs, Math.max(3, segs >> 1));
  else throw new Error('unknown shape ' + key);
  const ni = g.index ? g.toNonIndexed() : g;
  return { pos: Array.from(ni.attributes.position.array), uv: Array.from(ni.attributes.uv.array) };
}
function writeShapes() {
  const f = (v) => {
    const x = Math.fround(v);
    if (Object.is(x, -0)) return '-0f';
    let n = 1;
    while (n < 17 && Math.fround(Number(x.toPrecision(n))) !== x) n++;
    return `${Number(x.toPrecision(n))}f`;
  };
  let src = `// GENERATED by web/scripts/golden/scenery.mjs — do not edit by hand.
// The unit shapes web/src/game/world/kit.js takes from three.js (cylinder, open tube, cone, icosahedron,
// dome, sphere) as flat triangle lists: 9 position numbers and 6 uv numbers a triangle, float32 exactly as
// three.js r${THREE.REVISION} makes them (kit.js shape(), lines 30–48). SceneryModels.cs Kit.Shape() reads them.

namespace BharatRailSim.World
{
    public static class SceneryShapes
    {
        public static bool TryGet(string key, out float[] pos, out float[] uv)
        {
            switch (key)
            {
`;
  const names = [];
  for (const key of SHAPE_KEYS) {
    const name = key.replace(':', '_');
    names.push(name);
    src += `                case "${key}": pos = ${name}_pos; uv = ${name}_uv; return true;\n`;
  }
  src += `                default: pos = null; uv = null; return false;
            }
        }

`;
  SHAPE_KEYS.forEach((key, i) => {
    const t = shapeTable(key);
    src += `        static readonly float[] ${names[i]}_pos = { ${t.pos.map(f).join(', ')} };\n`;
    src += `        static readonly float[] ${names[i]}_uv = { ${t.uv.map(f).join(', ')} };\n`;
  });
  src += `    }
}
`;
  writeFileSync(join(repo, 'mobile', 'Assets', '_Game', 'Scripts', 'World', 'SceneryShapes.cs'), src);
  console.log(`   -> mobile/Assets/_Game/Scripts/World/SceneryShapes.cs (${SHAPE_KEYS.length} shapes)`);
}

// ============================================================ main

console.log('scenery golden:');
writeShapes();
const golden = {
  _generated: new Date().toISOString(),
  placeHead: PLACE_HEAD,
  placeStep: PLACE_STEP,
  cases: [
    routeCase('net-ndls-agc', 1),
    routeCase('net-ndls-agc', 0.45),
    routeCase('net-csmt-pune', 0.75),
    routeCase('net-mas-gdr', 0.75), // coastal, south
    routeCase('net-hwh-asn', 0.6), // Bengal, east
    routeCase('net-dhn-gaya', 0.3), // forest with a tunnel
  ],
  roads: [roadCase('ndls-gzb'), roadCase('howrah-bandel'), roadCase('gatimaan')],
};
const outDir = join(repo, 'shared', 'golden-tests');
mkdirSync(outDir, { recursive: true });
const text = JSON.stringify(golden);
writeFileSync(join(outDir, 'scenery.json'), text);
copyFileSync(join(outDir, 'scenery.json'), join(repo, 'mobile', 'Assets', 'Tests', 'EditMode', 'TestData', 'scenery.json'));
console.log(`   -> shared/golden-tests/scenery.json (${(text.length / 1e6).toFixed(2)} MB) + mobile TestData copy`);
