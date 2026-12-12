// Classic trackside scenery, generated per cell (plan 1C).
//
// The line is cut into cells of SCENERY_CELL_M metres along s. Cell c draws its
// random numbers from its own stream hashSeed(routeId, 'scenery', c), so a cell
// gives the same items whatever order the cells are made in, and a cell can be
// regenerated alone.
//
// Border ownership: a candidate belongs to the cell that holds its centre s. It
// is kept only if its extent along s stays inside that cell, so items of two
// neighbouring cells can never overlap across their border.
// sceneryDensity is applied while generating: an item with r >= density is not emitted.
//
// Output is struct-of-arrays: one typed-array block per item type (see TYPE_SPEC).
// Pure: no three.js, no React, no live route bindings. Everything comes in as
// params = { routeDef, route, terrain, quality, settings, branchLines }.
//   routeDef: the built route (buildRoute output: id, scenery, stations, road, …)
//   route:    routeDef.geometry
//   terrain:  world/terrain.js object
//   quality:  the QUALITY_PRESETS entry (only sceneryDensity is read)
//   settings: accepted for API symmetry, not read here
//   branchLines: trackLayout.branchLines ([] if none)
import { hashSeed, seededRandom } from './cellSeed.js';
import { createPlacement } from './placement.js';
import { biomeFor } from './biomes.js';

export const SCENERY_CELL_M = 600;

const TREE_STEP = 8;
const FIELD_STEP = 55;
const TOWN_STEP = 13;
const ROCK_STEP = 14;
const KM_STEP = 1000;
// half-extents along s used for the border test (trees: canopy; rocks: rotated box)
const TREE_EXT = 4;
const ROCK_EXT = 5;

const LEAF_TINTS = ['#ffffff', '#e8f5d8', '#f4ffe6', '#dbe9c8', '#fff8e0'];
const ROCK_COLOURS_LATERITE = ['#8a4a32', '#9b5a3c', '#7a4330'];
const ROCK_COLOURS_BASALT = ['#5b5850', '#6a665c', '#4f4c45'];

const BASE_KEYS = ['x', 'y', 'z', 'yaw', 'sx', 'sy', 'sz', 'r', 's', 'lat'];
/** Per item type: which palette holds its colour, and its extra numeric columns. */
const TYPE_SPEC = {
  roundTrees: { color: 'leaf', extra: ['short'] },
  tallTrees: { color: 'leaf', extra: ['short'] },
  palms: { color: 'leaf', extra: ['short'] },
  fields: { color: 'field', extra: [] },
  ponds: { color: null, extra: ['rad'] },
  buildings: { color: 'plaster', extra: ['floors', 'base', 'big'] },
  tanks: { color: null, extra: ['building'] }, // building = index into the same buffer set
  kmPosts: { color: null, extra: [] },
  rocks: { color: 'rock', extra: [] },
};
const TYPES = Object.keys(TYPE_SPEC);

/** Colour lists the typed buffers refer to by index (fixed per route, so all cells agree). */
export function paletteFor(routeDef) {
  const biome = biomeFor(routeDef);
  const konkan = routeDef.scenery?.biome === 'konkan';
  return {
    leaf: LEAF_TINTS,
    field: biome.fields,
    plaster: biome.plaster,
    rock: konkan ? ROCK_COLOURS_LATERITE : ROCK_COLOURS_BASALT,
  };
}

function pickWeighted(rand, weights) {
  const entries = Object.entries(weights);
  const total = entries.reduce((n, [, w]) => n + w, 0);
  let r = rand() * total;
  for (const [k, w] of entries) if ((r -= w) <= 0) return k;
  return entries[0][0];
}

/** Object list → typed buffers. */
function toBuf(list, palette, type) {
  const spec = TYPE_SPEC[type];
  const n = list.length;
  const buf = { n, col: new Uint8Array(n), extra: {} };
  for (const k of BASE_KEYS) buf[k] = new Float32Array(n);
  for (const k of spec.extra) buf.extra[k] = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const it = list[i];
    for (const k of BASE_KEYS) buf[k][i] = it[k] ?? 0;
    for (const k of spec.extra) buf.extra[k][i] = it[k] ?? 0;
    if (spec.color) {
      const idx = palette[spec.color].indexOf(it.color);
      buf.col[i] = idx < 0 ? 0 : idx;
    }
  }
  return buf;
}

/**
 * Items of one cell. cellIndex may be negative. Returns { cell, s0, s1, <type>: buffers }.
 */
export function generateSceneryCell(params, cellIndex) {
  const { routeDef, route, terrain, quality, branchLines } = params;
  const density = quality?.sceneryDensity ?? 1;
  const biome = biomeFor(routeDef);
  const palette = paletteFor(routeDef);
  const rand = seededRandom(hashSeed(routeDef.id ?? 'route', 'scenery', cellIndex));
  const P = createPlacement({ routeDef, route, terrain, branchLines });
  const L = route.length;
  const cs = cellIndex * SCENERY_CELL_M;
  const ce = cs + SCENERY_CELL_M;
  const within = (s, ext) => s - ext >= cs && s + ext < ce;
  const keep = (it) => it.r < density;
  const first = (step) => Math.ceil(cs / step) * step;
  const hp = {};

  const roundTrees = [];
  const tallTrees = [];
  const palms = [];
  const fields = [];
  const ponds = [];
  const buildings = [];
  const tanks = [];
  const kmPosts = [];
  const rocks = [];

  // ---- trees (both sides of the line, on the absolute 8 m grid)
  for (let ss = first(TREE_STEP); ss < ce; ss += TREE_STEP) {
    const town = P.townAt(ss);
    for (const side of [1, -1]) {
      if (rand() > biome.treeDensity * (town ? 0.4 : 0.6)) continue;
      const lat = side * (14 + rand() * rand() * 360);
      const ts = ss + rand() * TREE_STEP;
      if (!within(ts, TREE_EXT)) continue;
      if (P.inStationYard(ts, lat) || P.onRoad(ts, lat, 3.2) || P.onBridgeOrPortal(ts, lat)) continue;
      const fp = P.footprint(ts, lat, 2, 2);
      if (!fp || fp.max - fp.min > 2.2) continue; // no trees in water or on cliff faces
      const pos = P.place(ts, lat);
      const kind = pickWeighted(rand, biome.trees);
      const scale = 0.75 + rand() * 0.6;
      const short = kind === 'palm' && routeDef.scenery?.biome === 'bengal' && rand() < 0.35; // banana-like
      const tree = {
        ...pos,
        y: fp.min,
        yaw: rand() * Math.PI * 2,
        sx: scale,
        sy: scale * (short ? 0.35 : 0.85 + rand() * 0.3),
        sz: scale,
        color: LEAF_TINTS[Math.floor(rand() * LEAF_TINTS.length)],
        r: rand(),
        s: ts,
        lat,
        short: short ? 1 : 0,
      };
      if (!keep(tree)) continue;
      if (kind === 'palm') palms.push(tree);
      else if (kind === 'tall') tallTrees.push(tree);
      else roundTrees.push(tree);
    }
  }

  // ---- fields and ponds on level ground away from towns
  for (let ss = first(FIELD_STEP); ss < ce; ss += FIELD_STEP) {
    if (P.townAt(ss) >= 1) continue;
    for (const side of [1, -1]) {
      if (rand() > biome.fieldDensity) continue;
      const w = 40 + rand() * 90;
      const d = 30 + rand() * 80;
      const lat = side * (24 + d / 2 + rand() * 230);
      let blocked = P.inStationYard(ss, lat) || P.onBridgeOrPortal(ss, lat);
      for (let i = -2; i <= 2 && !blocked; i++) for (let j = -2; j <= 2 && !blocked; j++) blocked = P.onRoad(ss + (i * w) / 4, lat + (j * d) / 4, 0, 4);
      if (blocked || !within(ss, w / 2)) continue;
      const fp = P.footprint(ss, lat, w, d);
      if (!fp || fp.max - fp.min > 1.4) continue;
      if (rand() < biome.ponds) {
        const rad = Math.min(w, d) * 0.35;
        const o = { ...P.place(ss, lat), y: fp.max + 0.04, sx: rad, sy: 1, sz: rad * (0.7 + rand() * 0.5), r: rand(), s: ss, lat, rad };
        if (keep(o)) ponds.push(o);
      } else {
        const o = {
          ...P.place(ss, lat),
          y: (fp.min + fp.max) / 2 + 0.02,
          sx: w,
          sy: fp.max - fp.min + 0.12,
          sz: d,
          color: biome.fields[Math.floor(rand() * biome.fields.length)],
          r: rand(),
          s: ss,
          lat,
        };
        if (keep(o)) fields.push(o);
      }
    }
  }

  // ---- buildings (and their roof tanks)
  const addBuilding = (ss, lat, big) => {
    if (P.inStationYard(ss, lat) || P.onBridgeOrPortal(ss, lat)) return;
    const floors = big ? 2 + Math.floor(rand() * 4) : 1 + Math.floor(rand() * 2);
    const h = floors * 3 + 0.6;
    const w = 4 * (2 + Math.floor(rand() * (big ? 3 : 2)));
    const d = 6 + rand() * 8;
    const ext = Math.hypot(w, d) / 2;
    if (P.onRoad(ss, lat, ext, 3) || !within(ss, ext)) return; // never build on a road
    const fp = P.footprint(ss, lat, w, d);
    if (!fp || fp.max - fp.min > 2.5) return;
    const pos = P.place(ss, lat);
    const base = fp.min - 0.3;
    const hh = h + (fp.max - base);
    const b = {
      ...pos,
      y: base + hh / 2,
      sx: w,
      sy: hh,
      sz: d,
      color: biome.plaster[Math.floor(rand() * biome.plaster.length)],
      r: rand(),
      s: ss,
      lat,
      floors,
      base,
      big: big ? 1 : 0,
    };
    const bIndex = keep(b) ? buildings.push(b) - 1 : -1;
    if (rand() < 0.6) {
      // the ubiquitous black plastic water tank on the roof
      route.sample(ss, hp);
      const off = (rand() - 0.5) * (w * 0.5);
      const tank = { x: pos.x + Math.cos(hp.heading) * off, y: base + hh + 0.75, z: pos.z + Math.sin(hp.heading) * off, r: rand(), s: ss, lat, building: bIndex };
      if (bIndex >= 0 && keep(tank)) tanks.push(tank);
    }
  };
  // towns around the stations
  for (let ss = first(TOWN_STEP); ss < ce; ss += TOWN_STEP) {
    if (ss < 0 || ss >= L) continue;
    const town = P.townAt(ss);
    if (!town) continue;
    for (const side of [1, -1]) if (rand() < 0.75 * town * biome.buildingDensity) addBuilding(ss, side * (26 + rand() * 280 * town), town >= 1);
  }
  // villages along the line (a village belongs to the cell holding its start s)
  for (const vs of routeDef.scenery?.villages ?? []) {
    if (vs < cs || vs >= ce) continue;
    for (let k = 0; k < 2; k++) {
      const side = rand() < 0.5 ? 1 : -1;
      const lat0 = 60 + rand() * 200;
      const n = Math.round((6 + Math.floor(rand() * 10)) * Math.min(1.4, biome.buildingDensity + 0.2));
      for (let j = 0; j < n; j++) addBuilding(vs + (rand() - 0.5) * 160, side * (lat0 + rand() * 80), false);
    }
  }

  // ---- boulders on hillsides (basalt in the ghats, laterite in the Konkan)
  if (biome.rocks > 0) {
    for (let ss = first(ROCK_STEP); ss < ce; ss += ROCK_STEP) {
      if (ss < 0 || ss >= L) continue;
      if (rand() > biome.rocks) continue;
      const side = rand() < 0.5 ? 1 : -1;
      const lat = side * (10 + rand() * 260);
      if (P.inStationYard(ss, lat) || P.onRoad(ss, lat, 3) || P.onBridgeOrPortal(ss, lat)) continue;
      const fp = P.footprint(ss, lat, 3, 3);
      if (!fp || !within(ss, ROCK_EXT)) continue;
      const sc = 0.8 + rand() * rand() * 4;
      const o = {
        ...P.place(ss, lat),
        y: fp.min + sc * 0.3,
        yaw: rand() * 6.3,
        sx: sc * (0.8 + rand() * 0.6),
        sy: sc * (0.5 + rand() * 0.5),
        sz: sc,
        color: palette.rock[Math.floor(rand() * palette.rock.length)],
        r: rand(),
        s: ss,
        lat,
      };
      if (keep(o)) rocks.push(o);
    }
  }

  // ---- km posts every kilometre (not in tunnels or on bridges)
  for (let ss = first(KM_STEP); ss < ce; ss += KM_STEP) {
    if (ss < KM_STEP || ss >= L) continue;
    if ((routeDef.tunnels ?? []).some((t) => ss > t.from - 5 && ss < t.to + 5) || (routeDef.bridges ?? []).some((b) => b.track !== false && ss > b.from - 5 && ss < b.to + 5)) continue;
    kmPosts.push({ ...P.place(ss, 3.4), y: route.heightAt(ss) + 0.6, sx: 0.25, sy: 1.2, sz: 0.25, s: ss, lat: 3.4 });
  }

  return {
    cell: cellIndex,
    s0: cs,
    s1: ce,
    roundTrees: toBuf(roundTrees, palette, 'roundTrees'),
    tallTrees: toBuf(tallTrees, palette, 'tallTrees'),
    palms: toBuf(palms, palette, 'palms'),
    fields: toBuf(fields, palette, 'fields'),
    ponds: toBuf(ponds, palette, 'ponds'),
    buildings: toBuf(buildings, palette, 'buildings'),
    tanks: toBuf(tanks, palette, 'tanks'),
    kmPosts: toBuf(kmPosts, palette, 'kmPosts'),
    rocks: toBuf(rocks, palette, 'rocks'),
  };
}

function concatBufs(parts, type) {
  const spec = TYPE_SPEC[type];
  const n = parts.reduce((a, b) => a + b.n, 0);
  const buf = { n, col: new Uint8Array(n), extra: {} };
  for (const k of BASE_KEYS) buf[k] = new Float32Array(n);
  for (const k of spec.extra) buf.extra[k] = new Float32Array(n);
  let o = 0;
  for (const part of parts) {
    for (const k of BASE_KEYS) buf[k].set(part[k], o);
    buf.col.set(part.col, o);
    for (const k of spec.extra) buf.extra[k].set(part.extra[k], o);
    o += part.n;
  }
  return buf;
}

/**
 * All cells that can hold items of this route (about −400 m … length + 400 m),
 * merged per type. Tank `extra.building` indexes the merged `buildings` buffer.
 */
export function generateScenery(params) {
  const L = params.route.length;
  const cells = [];
  for (let c = Math.floor(-400 / SCENERY_CELL_M); c <= Math.floor((L + 400) / SCENERY_CELL_M); c++) cells.push(generateSceneryCell(params, c));
  // shift each cell's tank → building links to merged building indices
  let offset = 0;
  for (const cell of cells) {
    const t = cell.tanks.extra.building;
    for (let i = 0; i < t.length; i++) t[i] += offset;
    offset += cell.buildings.n;
  }
  const out = { palette: paletteFor(params.routeDef), cells: cells.length };
  for (const type of TYPES) out[type] = concatBufs(cells.map((c) => c[type]), type);
  return out;
}

/**
 * Typed buffers → plain item objects with the names the components use
 * (x, y, z, yaw, sx, sy, sz, r, s, lat, color, …). Tanks link to their building object.
 */
export function sceneryObjects(gen) {
  const out = {};
  for (const type of TYPES) {
    const b = gen[type];
    const spec = TYPE_SPEC[type];
    const list = new Array(b.n);
    for (let i = 0; i < b.n; i++) {
      const o = {};
      for (const k of BASE_KEYS) o[k] = b[k][i];
      if (spec.color) o.color = gen.palette[spec.color][b.col[i]];
      for (const k of spec.extra) o[k] = b.extra[k][i];
      list[i] = o;
    }
    out[type] = list;
  }
  for (const b of out.buildings) b.big = b.big > 0.5;
  for (const t of out.tanks) t.building = out.buildings[t.building];
  for (const t of [...out.roundTrees, ...out.tallTrees, ...out.palms]) t.short = t.short > 0.5;
  return out;
}
