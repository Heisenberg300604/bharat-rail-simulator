// Rich scenery ("Scenery: Rich" setting): turns the classic, sparse lineside
// into a populous Indian landscape — real village clusters, dense towns round
// the big stations, apartment skylines, bazaars at level crossings, shops along
// the highway, slums on railway land in the cities, boundary walls with painted
// ads, electric poles and wires, mobile towers, brick kilns, haystacks, dung
// stacks, shrines and temples, region-specific trees, grazing animals and
// villagers.
//
// Per-cell generation (plan 1C): prepareRichScenery(opts) builds the reusable
// route context, and generateRichSceneryCell(ctx, cellIndex) generates a single
// 600 m route cell independently using hashSeed(routeId, 'rich', cellIndex), a
// per-cell Occupancy(2) grid, and strict border ownership so adjacent cells
// never overlap. Returns raw Transferable Kit buffers (far, near), cell people,
// and per-cell removed classic item indices.
//
// buildRichScenery(...) wraps all cells so existing callers (Scenery.jsx) keep
// working until Wave 1D wires streaming.
import { createPlacement, CROSS_HALF_WIDTH } from './placement.js';
import { biomeFor } from './biomes.js';
import { hashSeed, seededRandom } from './cellSeed.js';
import { Kit, yawFacing } from './kitCore.js';
import { Occupancy } from './occupancy.js';
import { generateSceneryCell, paletteFor, sceneryObjects } from './sceneryGen.js';
import { HOUSES } from './models/houses.js';
import * as P from './models/props.js';
import { PLANTS } from './models/plants.js';
import * as A from './models/animals.js';
import { randomPerson, ANIM } from './models/peopleRandom.js';
import { prepareLineside, reserveLineside, scatterLineside } from './lineside.js';

export const RICH_CELL = 600;
const BORDER_MARGIN = 1; // clearance inside [cs, ce) so adjacent cells leave a >= 2 m border gap

// Which houses each region builds (relative weights).
const MIX = {
  plains: { village: { flat: 0.4, brick: 0.35, hut: 0.15, shack: 0.1 }, town: { flat: 0.6, brick: 0.25, apartment: 0.15 } },
  ghats: { village: { tiled: 0.45, flat: 0.35, hut: 0.1, brick: 0.1 }, town: { flat: 0.55, tiled: 0.25, apartment: 0.2 } },
  konkan: { village: { tiled: 0.65, flat: 0.25, hut: 0.1 }, town: { flat: 0.5, tiled: 0.3, apartment: 0.2 } },
  coastal: { village: { flat: 0.45, hut: 0.3, tiled: 0.2, shack: 0.05 }, town: { flat: 0.7, tiled: 0.15, apartment: 0.15 } },
  bengal: { village: { brick: 0.35, flat: 0.3, hut: 0.3, shack: 0.05 }, town: { flat: 0.45, brick: 0.35, apartment: 0.2 } },
};
// Classic round / palm trees converted to regional species (share of each).
const TREE_MIX = {
  plains: { round: { peepal: 0.18, banyan: 0.06, mango: 0.18, neem: 0.18 }, palm: {} },
  ghats: { round: { mango: 0.3, peepal: 0.1, banyan: 0.05 }, palm: { areca: 0.3 } },
  konkan: { round: { mango: 0.35, peepal: 0.08, banyan: 0.04 }, palm: { areca: 0.35 } },
  coastal: { round: { neem: 0.15, scrub: 0.3, banyan: 0.05 }, palm: { palmyra: 0.5 } },
  bengal: { round: { mango: 0.3, peepal: 0.1, banyan: 0.06, bamboo: 0.15 }, palm: {} },
};
const WORSHIP = {
  plains: { temple: 0.7, mosque: 0.3 },
  ghats: { temple: 0.85, mosque: 0.15 },
  konkan: { chapel: 0.5, temple: 0.5 },
  coastal: { templeSouth: 0.6, chapel: 0.2, mosque: 0.2 },
  bengal: { temple: 0.6, mosque: 0.4 },
};
const HERD = {
  plains: { cow: 0.5, buffalo: 0.35, goat: 0.15 },
  ghats: { cow: 0.7, buffalo: 0.2, goat: 0.1 },
  konkan: { cow: 0.7, buffalo: 0.2, goat: 0.1 },
  coastal: { goat: 0.5, cow: 0.5 },
  bengal: { cow: 0.5, buffalo: 0.3, goat: 0.2 },
};

const CLASSIC_KEYS = ['fields', 'ponds', 'buildings', 'tanks', 'roundTrees', 'tallTrees', 'palms'];
const EMPTY_CLASSIC = Object.freeze({
  fields: [],
  ponds: [],
  buildings: [],
  tanks: [],
  roundTrees: [],
  tallTrees: [],
  palms: [],
});

function pickWeighted(rand, weights) {
  const entries = Object.entries(weights);
  const total = entries.reduce((n, [, w]) => n + w, 0);
  let r = rand() * total;
  for (const [k, w] of entries) if ((r -= w) <= 0) return k;
  return entries[0][0];
}
const pick = (rand, a) => a[Math.floor(rand() * a.length)];

function emptyCellBucket() {
  return { fields: [], ponds: [], buildings: [], tanks: [], roundTrees: [], tallTrees: [], palms: [] };
}

function bucketClassicByCell(classic) {
  const map = new Map();
  const bucket = (c) => {
    let entry = map.get(c);
    if (!entry) map.set(c, (entry = emptyCellBucket()));
    return entry;
  };
  for (const key of CLASSIC_KEYS) {
    if (key === 'tanks') continue;
    for (const item of classic[key] ?? []) {
      const c = Math.floor(item.s / RICH_CELL);
      bucket(c)[key].push(item);
    }
  }
  for (const t of classic.tanks ?? []) {
    const s = t.building?.s ?? t.s;
    bucket(Math.floor(s / RICH_CELL)).tanks.push(t);
  }
  return map;
}

/** Sagging wire over parametric sub-interval [t0, t1], so spans crossing a cell border split seamlessly. */
function wireSegment(kb, a, b, sag, t0 = 0, t1 = 1, color = '#262626') {
  if (t1 <= t0 + 1e-6) return;
  const pt = (t) => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t),
    a[2] + (b[2] - a[2]) * t,
  ];
  const steps = Math.max(1, Math.round((t1 - t0) * 4));
  let prev = pt(t0);
  for (let i = 1; i <= steps; i++) {
    const p = pt(t0 + ((t1 - t0) * i) / steps);
    kb.rod(prev[0], prev[1], prev[2], p[0], p[1], p[2], 0.035, color);
    prev = p;
  }
}

/**
 * Precompute the reusable route context for per-cell rich scenery generation.
 * classic is optional: when omitted (e.g. inside a worker), each cell generates
 * its own classic items on demand via sceneryGen.js.
 */
export function prepareRichScenery({ routeDef, route, terrain, branchLines = [], classic = null, density, quality = null, lines = [], extraLines = [] }) {
  const routeId = routeDef.id ?? 'route';
  const dens = density ?? quality?.sceneryDensity ?? 1;
  const placement = createPlacement({ routeDef, route, terrain, branchLines });
  const biome = biomeFor(routeDef);
  const biomeKey = biome.kit ?? routeDef.scenery?.biome ?? 'plains'; // network biomes borrow an existing kit
  const mix = MIX[biomeKey] ?? MIX.plains;
  const urban = biomeKey === 'plains' || biomeKey === 'bengal';
  const L = route.length;
  const minCell = Math.floor(-400 / RICH_CELL);
  const maxCell = Math.floor((L + 400) / RICH_CELL);

  // Deterministic macro layout for each village so cells straddling a village agree on side/lanes
  const villages = (routeDef.scenery?.villages ?? []).map((vs) => {
    const vr = seededRandom(hashSeed(routeId, 'village', vs));
    const side = vr() < 0.5 ? 1 : -1;
    const lat0 = side * (55 + vr() * 110);
    const lanes = 4 + Math.floor(vr() * 3);
    const edge = lat0 + side * (lanes * 22 + 18);
    return {
      vs,
      side,
      lat0,
      lanes,
      edge,
      worshipS: vs + 140 + vr() * 30,
      worshipLat: lat0 + side * 30,
      worshipKind: pickWeighted(vr, WORSHIP[biomeKey]),
      hasWaterTower: vr() < 0.6,
      towerS: vs - 150,
      towerLat: lat0 + side * 40,
      hasMobileTower: vr() < 0.6,
      mobileS: vs + (vr() - 0.5) * 200,
      mobileLat: edge + side * 20,
      mobileH: 28 + vr() * 12,
      ps: vs - 135 - vr() * 20,
      pl: lat0 + side * (10 + vr() * 30),
      transS: vs - 100,
      transLat: lat0 - side * 6,
    };
  });

  // Deterministic rural electric lines so cells along a span share the same alignment
  const lr = seededRandom(hashSeed(routeId, 'rich-lines', 0));
  const ruralLines = [];
  for (let k = 0; k < 2; k++) {
    const side = lr() < 0.5 ? 1 : -1;
    const lat = side * (70 + lr() * 150);
    const s0 = 600 + lr() * Math.max(1, L - 2400);
    const s1 = Math.min(L - 300, s0 + 800 + lr() * 700);
    ruralLines.push({ side, lat, s0, s1 });
  }

  // Trees nearer than this are desktop's own detailed 3D trees (Scenery.jsx); the rest become species below.
  const treeDetailLat = quality?.volumetricTrees ? quality.treeDetailLat ?? 120 : 0;
  const lineside = prepareLineside({ routeId, routeDef, route, terrain, placement, lines, extraLines, density: dens, denseGrass: (quality?.grassClumps ?? 0) > 0, biomeKey });

  return {
    routeId,
    routeDef,
    route,
    terrain,
    branchLines,
    density: dens,
    placement,
    biome,
    biomeKey,
    mix,
    urban,
    L,
    minCell,
    maxCell,
    villages,
    ruralLines,
    extraLines,
    treeDetailLat,
    lineside,
    classicByCell: classic ? bucketClassicByCell(classic) : null,
    sceneryPalette: classic ? null : paletteFor(routeDef),
    sceneryParams: classic ? null : { routeDef, route, terrain, quality: { sceneryDensity: dens }, settings: {}, branchLines },
  };
}

/**
 * Generate one 600 m rich scenery cell independently.
 * Returns { cell, s0, s1, far, near, people, removed } where far/near are raw
 * Kit buffers (or null if empty) and removed holds per-type Uint32Array indices
 * into the cell's classic items.
 */
export function generateRichSceneryCell(ctx, cellIndex) {
  const {
    routeId,
    routeDef: ROUTE,
    route,
    terrain: T,
    density,
    placement,
    biome,
    biomeKey,
    mix,
    urban,
    L,
    villages,
    ruralLines,
  } = ctx;
  const { inStationYard, townAt, onBridgeOrPortal, overTunnelOrBridge, place, footprint, highwayOffset, crossRoadSpan, onRoad } = placement;
  const STATIONS = ROUTE.stations ?? [];
  const ROAD = ROUTE.road ?? null;
  const LEVEL_CROSSINGS = ROUTE.levelCrossings ?? [];
  const cs = cellIndex * RICH_CELL;
  const ce = cs + RICH_CELL;

  const rand = seededRandom(hashSeed(routeId, 'rich', cellIndex));
  const occ = new Occupancy(2);
  const farKit = new Kit(2048);
  const nearKit = new Kit(1024);
  const people = [];
  const villageHouses = [];
  const shops = [];

  const cellClassic = ctx.classicByCell
    ? ctx.classicByCell.get(cellIndex) ?? EMPTY_CLASSIC
    : sceneryObjects({ ...generateSceneryCell(ctx.sceneryParams, cellIndex), palette: ctx.sceneryPalette });

  const removedIdx = { buildings: [], tanks: [], roundTrees: [], tallTrees: [], palms: [] };
  const removedTreeSets = {
    roundTrees: new Set(),
    tallTrees: new Set(),
    palms: new Set(),
  };
  const markRemovedTree = (type, index) => {
    if (removedTreeSets[type].has(index)) return;
    removedTreeSets[type].add(index);
    removedIdx[type].push(index);
  };

  /** Border ownership: centre inside [cs, ce) and footprint (+ margin) inside [cs, ce). */
  const within = (s, halfS = 0, margin = BORDER_MARGIN) =>
    s >= cs && s < ce && s - halfS - margin >= cs && s + halfS + margin < ce;

  const _p = {};
  const heading = (s) => route.sample(Math.max(0, Math.min(L, s)), _p).heading;
  /** World placement using terrain's extrapolated route alignment outside [0, L] so terminal outskirts don't stack at s=0/L. */
  const placeExt = (s, lat) => {
    if (s >= 0 && s <= L) return place(s, lat);
    if (T.extSample) {
      T.extSample(s, _p);
      return { x: _p.x + _p.lx * lat, z: _p.z + _p.lz * lat, yaw: -_p.heading };
    }
    const csClamp = s < 0 ? 0 : L;
    route.sample(csClamp, _p);
    const over = s - csClamp;
    return {
      x: _p.x + Math.cos(_p.heading) * over + _p.lx * lat,
      z: _p.z + Math.sin(_p.heading) * over + _p.lz * lat,
      yaw: -_p.heading,
    };
  };
  /** yaw for a front (local −z) facing 'track' | 'lat+' | 'lat-' | 's+' | 's-'. */
  const faceYaw = (s, lat, face) => {
    const h = heading(s);
    const f = face === 'track' ? (lat > 0 ? 'lat-' : 'lat+') : face;
    if (f === 'lat-') return -h + Math.PI;
    if (f === 'lat+') return -h;
    if (f === 's-') return -h + Math.PI / 2;
    return -h - Math.PI / 2;
  };
  const personYaw = (dx, dz) => Math.atan2(-dz, dx); // crowd figures face their local +X

  /** Corners and centre of a rectangle clear of every road (no radius fudge, so shops can line a road). */
  const clearOfRoads = (s, lat, ws, dl, verge = 1) => {
    for (const [i, j] of [
      [0, 0],
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      if (onRoad(s + (i * ws) / 2, lat + (j * dl) / 2, 0, verge)) return false;
    }
    return true;
  };

  /** Ground under the rectangle if something may be built there inside this cell, else null. */
  const fits = (s, lat, ws, dl, { pad = 0.8, slope = 2.5, level = 1, trackClear = 14, margin = BORDER_MARGIN } = {}) => {
    if (!within(s, ws / 2, margin)) return null;
    if (s < -250 || s > L + 250) return null;
    if (Math.abs(lat) - dl / 2 < trackClear) return null;
    // Keep clear of extra / down running lines as well as the main line (lat = 0).
    if (ctx.extraLines && ctx.extraLines.length > 0) {
      const halfDl = dl / 2;
      const halfWs = ws / 2;
      for (let i = 0; i < ctx.extraLines.length; i++) {
        const line = ctx.extraLines[i];
        if (s + halfWs > line.from - 10 && s - halfWs < line.to + 10) {
          const lineLat = line.offsetAt(s);
          if (Math.abs(lat - lineLat) - halfDl < Math.max(trackClear - 3.0, 6.2)) return null;
        }
      }
    }
    const nearEdge = lat - Math.sign(lat) * (dl / 2);
    if (inStationYard(s, lat) || inStationYard(s, nearEdge) || inStationYard(s - ws / 2, nearEdge) || inStationYard(s + ws / 2, nearEdge)) return null;
    if (onBridgeOrPortal(s, lat) || onBridgeOrPortal(s, nearEdge)) return null;
    if (!occ.free(s, lat, ws, dl, pad, level)) return null;
    if (!clearOfRoads(s, lat, ws, dl)) return null;
    const fp = footprint(s, lat, ws, dl);
    if (!fp || fp.max - fp.min > slope) return null;
    return fp;
  };

  /**
   * A house of `kind` centred at (s, lat). w = frontage, d = depth. face: see faceYaw.
   * Returns the placed record or null.
   */
  const house = (kind, s, lat, w, d, floors, opts = {}) => {
    const face = opts.face ?? 'track';
    const alongS = face === 's+' || face === 's-';
    const ws = alongS ? d : w;
    const dl = alongS ? w : d;
    const extra = kind === 'tiled' ? 2.4 : 0; // verandah in front
    const boxWs = ws + (alongS ? extra : 0);
    const boxDl = dl + (alongS ? 0 : extra);
    const roofMargin = opts.shop && alongS ? 1.8 : BORDER_MARGIN;
    if (!within(s, boxWs / 2, roofMargin)) return null;
    const fp = opts.fp ?? fits(s, lat, boxWs, boxDl, { pad: opts.pad ?? 0.8, slope: opts.slope ?? 2.5, trackClear: opts.trackClear ?? 14, margin: roofMargin });
    if (!fp) return null;
    const base = fp.min - 0.3;
    const plinth = fp.max - base;
    const pos = placeExt(s, lat);
    farKit.seed = rand();
    farKit.place(pos.x, base, pos.z, faceYaw(s, lat, face));
    const color = opts.color ?? pick(rand, biome.plaster);
    HOUSES[kind](farKit, {
      w,
      d,
      floors,
      color,
      plinth,
      rand,
      shop: opts.shop,
      grille: rand() < 0.4,
      laterite: biomeKey === 'konkan' && rand() < 0.3,
      roof: biomeKey === 'bengal' || biomeKey === 'coastal' ? (rand() < 0.55 ? 'thatch' : 'tin') : rand() < 0.4 ? 'tin' : 'thatch',
    });
    occ.mark(s, lat, boxWs, boxDl, 2);
    return { s, lat, w, d, face, kind, x: pos.x, z: pos.z, y: fp.max, yaw: faceYaw(s, lat, face) };
  };

  const floorsFor = (kind, town = false) => {
    if (kind === 'apartment') return 5 + Math.floor(rand() * 5);
    if (kind === 'flat') return town ? 2 + Math.floor(rand() * 3) : 1 + Math.floor(rand() * 2);
    if (kind === 'brick') return 1 + Math.floor(rand() * (town ? 3 : 2));
    if (kind === 'tiled') return rand() < 0.15 ? 2 : 1;
    return 1;
  };

  /** A prop at (s, lat) built by fn(kit); level-2 occupancy of w × d. */
  const prop = (layer, s, lat, w, d, fn, { face = null, yaw = null, mark = true, check = true, slope = 3, trackClear = 12 } = {}) => {
    if (!within(s, w / 2, BORDER_MARGIN)) return null;
    let fp;
    if (check) {
      fp = fits(s, lat, w, d, { pad: 0.3, slope, trackClear });
      if (!fp) return null;
    } else fp = { min: T.groundY(s, lat), max: T.groundY(s, lat) };
    const pos = placeExt(s, lat);
    const kit = layer === 'near' ? nearKit : farKit;
    kit.seed = rand();
    kit.place(pos.x, fp.min, pos.z, yaw ?? (face ? faceYaw(s, lat, face) : rand() * Math.PI * 2));
    fn(kit);
    if (mark) occ.mark(s, lat, w, d, 2);
    return { s, lat, x: pos.x, z: pos.z, y: fp.min };
  };

  const addPerson = (s, lat, kind, anim = ANIM.stand, faceDir = null, extra = {}) => {
    if (!within(s, 1, 0.5)) return;
    if (inStationYard(s, lat) || T.underwater(s, lat) || onRoad(s, lat, 0, 0.3)) return;
    const pos = placeExt(s, lat);
    let yaw;
    if (faceDir) yaw = personYaw(faceDir[0], faceDir[1]);
    else {
      route.sample(Math.max(0, Math.min(L, s)), _p);
      yaw = personYaw(-_p.lx * Math.sign(lat || 1), -_p.lz * Math.sign(lat || 1)) + (rand() - 0.5) * 1.2; // roughly towards the track
    }
    people.push({ x: pos.x, y: T.groundY(s, lat), z: pos.z, yaw, person: randomPerson(rand, kind), anim, phase: rand(), ...extra });
  };

  const animal = (s, lat, build, pose) => {
    if (!within(s, 1.5, 0.5)) return;
    if (T.underwater(s, lat) || onRoad(s, lat, 1, 0.5) || inStationYard(s, lat)) return;
    const pos = placeExt(s, lat);
    nearKit.seed = rand();
    nearKit.place(pos.x, T.groundY(s, lat), pos.z, rand() * Math.PI * 2);
    build(nearKit, pose);
  };

  const herdAnimal = (kind, s, lat) => {
    const pose = rand() < 0.7 ? 'graze' : rand() < 0.5 ? 'stand' : 'lie';
    if (kind === 'cow') animal(s, lat, (k) => A.cow(k, pick(rand, A.COW_COLOURS), pose));
    else if (kind === 'buffalo') animal(s, lat, (k) => A.buffalo(k, pose));
    else animal(s, lat, (k) => A.goat(k, pick(rand, A.GOAT_COLOURS), pose === 'lie' ? 'stand' : pose));
  };

  // ---- 0. what's already there: classic fields and ponds (soft), houses (solid)
  for (const f of cellClassic.fields) occ.mark(f.s, f.lat, f.sx, f.sz, 1);
  for (const pd of cellClassic.ponds) occ.mark(pd.s, pd.lat, pd.rad * 2.2, pd.rad * 2.2, 2);

  // ---- 1. classic houses become Indian houses where they stand
  const tankOf = new Map(cellClassic.tanks.map((t, i) => [t.building, i]));
  for (let i = 0; i < cellClassic.buildings.length; i++) {
    const b = cellClassic.buildings[i];
    const town = townAt(b.s);
    const keepBox = b.big ? rand() < 0.3 : rand() < 0.2;
    const kind = b.big && b.floors >= 3 ? (rand() < 0.5 ? 'apartment' : 'flat') : pickWeighted(rand, town ? mix.town : mix.village);
    const w = kind === 'hut' || kind === 'shack' ? Math.min(b.sx, 6) : b.sx;
    const d = kind === 'hut' || kind === 'shack' ? Math.min(b.sz, 5) : b.sz;
    if (keepBox || b.r >= density || !within(b.s, w / 2, 0.5)) {
      occ.mark(b.s, b.lat, b.sx, b.sz, 2);
      continue;
    }
    removedIdx.buildings.push(i);
    const ti = tankOf.get(b);
    if (ti !== undefined) removedIdx.tanks.push(ti);
    const fp = { min: b.base + 0.3, max: b.base + 0.3 + (b.sy - b.floors * 3 - 0.6) };
    const floors = kind === 'apartment' ? Math.max(b.floors, 4) : kind === 'tiled' || kind === 'hut' || kind === 'shack' ? 1 : b.floors;
    house(kind, b.s, b.lat, w, d, floors, { color: b.color, fp, shop: kind === 'flat' && town >= 1 && rand() < 0.3 });
  }

  // ---- 1b. signal cabins, power yards, track gangs and the extra lines claim their ground first
  const linesideCell = { cellIndex, cs, ce, occ, kit: nearKit, people, placeExt, heading, personYaw };
  reserveLineside(linesideCell, ctx.lineside);

  // ---- 2. railway boundary walls with painted ads near the big stations
  for (const st of STATIONS) {
    if (st.size !== 'major') continue;
    for (const [from, to] of [
      [st.platformEnd + 455, st.platformEnd + 1500],
      [st.platformStart - 1500, st.platformStart - 455],
    ]) {
      const a = Math.max(-200, from, cs);
      const b = Math.min(L + 200, to, ce);
      if (b <= a) continue;
      for (const side of [1, -1]) {
        let k = Math.max(0, Math.floor((a - from) / 3));
        for (let s = Math.max(a, cs + 0.5); s < b; ) {
          const ad = k % 9 === 4 ? Math.floor(rand() * 4) : -1;
          const len = ad >= 0 ? 6 : 3;
          const sc = s + len / 2;
          k++;
          s += len;
          if (!within(sc, len / 2, 0.5)) continue;
          // the wall stands beyond an extra running line (and its masts) on this side
          let lat = side * 19;
          for (const l of ctx.extraLines) if (sc > l.from && sc < l.to && Math.sign(l.extra.offset) === side) lat = side * Math.max(Math.abs(lat), Math.abs(l.offsetAt(sc)) + 6.2);
          if (overTunnelOrBridge(sc) || onBridgeOrPortal(sc, lat) || onRoad(sc, lat, len / 2, 1) || T.underwater(sc, lat)) continue;
          if (Math.abs(T.groundY(sc, lat) - T.groundY(sc, side * 8)) > 2.5) continue; // cutting / embankment
          const pos = placeExt(sc, lat);
          farKit.seed = rand();
          farKit.place(pos.x, T.groundY(sc, lat), pos.z, faceYaw(sc, lat, 'track'));
          P.boundaryWall(farKit, len, 2.1, ad);
          occ.mark(sc, lat, len, 1.2, 2);
        }
      }
    }
  }

  // ---- 3. towns round the big stations: streets of shops and houses, a skyline, slums
  for (const st of STATIONS) {
    if (st.size !== 'major') continue;
    const dens = 0.42 * density * Math.min(1.3, biome.buildingDensity);
    const townStart = Math.max(st.centerS - 1150, cs);
    const townEnd = Math.min(st.centerS + 1150, ce);
    if (townEnd > townStart) {
      for (const side of [1, -1]) {
        for (let row = 0; row < 7; row++) {
          const lat = side * (34 + row * 24);
          const face = row % 2 ? (side > 0 ? 'lat+' : 'lat-') : 'track';
          for (let s = townStart; s < townEnd; ) {
            const w = 7 + rand() * 7;
            const d = 9 + rand() * 4;
            if (rand() < dens) {
              const kind = pickWeighted(rand, mix.town);
              const shop = kind !== 'apartment' && kind !== 'tiled' && rand() < 0.3;
              const h = house(kind === 'brick' && shop ? 'flat' : kind, s + w / 2, lat, w, d, floorsFor(kind, true), { face, shop, pad: 0.4 });
              if (h && shop) shops.push(h);
            }
            s += w + 0.6 + rand() * 2;
          }
        }
      }
    }
    if (urban) {
      const aptA = Math.max(st.centerS - 1300, cs);
      const aptB = Math.min(st.centerS + 1300, ce);
      if (aptB > aptA) {
        const expected = (26 * density * (aptB - aptA)) / 2600;
        const count = Math.floor(expected) + (rand() < expected - Math.floor(expected) ? 1 : 0);
        for (let k = 0; k < count; k++) {
          const side = rand() < 0.5 ? 1 : -1;
          const s = aptA + rand() * (aptB - aptA);
          house('apartment', s, side * (230 + rand() * 420), 16 + rand() * 10, 13 + rand() * 5, 7 + Math.floor(rand() * 8), { slope: 3 });
        }
      }
      // slums on railway land just outside the yard
      for (const [from, to] of [
        [st.platformEnd + 470, st.platformEnd + 1050],
        [st.platformStart - 1050, st.platformStart - 470],
      ]) {
        const ovA = Math.max(from, cs);
        const ovB = Math.min(to, ce);
        if (ovB <= ovA) continue;
        for (const side of [1, -1]) {
          if (rand() < 0.35) continue;
          const a = ovA + rand() * Math.min(60, (ovB - ovA) * 0.25);
          const b = Math.min(ovB, a + 250 + rand() * 300);
          for (let row = 0; row < 3; row++) {
            for (let s = a; s < b; s += 3.4 + rand() * 0.8) {
              if (rand() > 0.85 * density + 0.1) continue;
              const h = house('shack', s, side * (22.5 + row * 4.2), 2.8 + rand() * 0.8, 3 + rand() * 0.5, 1, {
                pad: 0.15,
                trackClear: 18,
                face: row % 2 ? (side > 0 ? 'lat+' : 'lat-') : 'track',
              });
              if (h && rand() < 0.12) addPerson(s, side * (20.4 + row * 4.2), rand() < 0.5 ? 'child' : 'woman', rand() < 0.4 ? ANIM.wave : ANIM.stand);
            }
          }
        }
      }
    }
    // a temple / mosque / chapel and a couple of mobile towers in each town
    const poiA = Math.max(st.centerS - 1100, cs);
    const poiB = Math.min(st.centerS + 1100, ce);
    if (poiB > poiA) {
      const share = (2 * (poiB - poiA)) / 2200;
      const nPoi = Math.floor(share) + (rand() < share - Math.floor(share) ? 1 : 0);
      for (let k = 0; k < nPoi; k++) {
        const side = rand() < 0.5 ? 1 : -1;
        prop('far', poiA + rand() * (poiB - poiA), side * (60 + rand() * 180), 13, 13, (kit) => P.worship(kit, pickWeighted(rand, WORSHIP[biomeKey]), rand), { face: 'track' });
        prop('far', poiA + rand() * (poiB - poiA), side * (80 + rand() * 300), 17, 10, (kit) => P.mobileTower(kit, 30 + rand() * 12, rand), { face: 'track' });
      }
    }
  }

  // ---- 4. the highway: a ribbon of shops, dhabas and houses, with an electric line
  if (ROAD) {
    const roadA = Math.max(ROAD.from + 20, cs);
    const roadB = Math.min(ROAD.to - 20, ce);
    for (let s = roadA; s < roadB; ) {
      const off = highwayOffset(s);
      const sg = Math.sign(off) || 1;
      const town = townAt(s);
      const nearVillage = (ROUTE.scenery.villages ?? []).some((v) => Math.abs(v - s) < 400);
      const w = 6 + rand() * 6;
      const d = 7 + rand() * 4;
      const p = (town >= 1 ? 0.8 : nearVillage || town ? 0.5 : 0.16) * density;
      for (const sideOfRoad of [1, -1]) {
        if (rand() > p) continue;
        const lat = off + sg * sideOfRoad * (ROAD.width / 2 + 3 + d / 2);
        if (sideOfRoad < 0 && Math.abs(lat) - d / 2 < 15) continue;
        const face = sg * sideOfRoad > 0 ? 'lat-' : 'lat+';
        if (rand() < 0.08) {
          prop('far', s, lat, 3, 3, (kit) => P.chaiStall(kit), { face });
          addPerson(s, lat - sg * sideOfRoad * 2.2, 'man', ANIM.stand);
          continue;
        }
        const shop = rand() < (town ? 0.6 : 0.4);
        const kind = shop ? 'flat' : pickWeighted(rand, town ? mix.town : mix.village);
        const h = house(kind === 'apartment' ? 'flat' : kind, s + w / 2, lat, w, d, floorsFor(kind, town >= 1), { face, shop, pad: 0.5 });
        if (h && shop) shops.push(h);
      }
      s += w + 1 + rand() * 6;
    }

    // poles on the far verge, 40 m apart, three wires (split cleanly at cell borders)
    const poleEnds = (s) => {
      if (s < ROAD.from || s >= ROAD.to) return null;
      const off = highwayOffset(s);
      const lat = off + (Math.sign(off) || 1) * (ROAD.width / 2 + 1.6);
      if (inStationYard(s, lat) || onRoad(s, lat, 0, 0.5) || T.underwater(s, lat)) return null;
      const pos = place(s, lat);
      const y = T.groundY(s, lat);
      const h = heading(s);
      const top = 9 - 0.32; // P.psc(kit) default h = 9 returns h - 0.32
      const ends = [-0.8, 0, 0.8].map((o) => [pos.x + Math.sin(h) * o, y + top, pos.z - Math.cos(h) * o]);
      return { s, lat, pos, y, ends };
    };
    const kStart = Math.max(0, Math.ceil((cs - ROAD.from) / 40));
    for (let k = kStart; ; k++) {
      const s = ROAD.from + k * 40;
      if (s >= Math.min(ROAD.to, ce)) break;
      const cur = poleEnds(s);
      if (!cur) continue;
      if (within(s, 0.25, 0)) {
        farKit.place(cur.pos.x, cur.y, cur.pos.z, faceYaw(s, cur.lat, 's+'));
        P.psc(farKit);
        occ.mark(s, cur.lat, 1, 1, 2);
      }
      // Wire coming into this cell across cs (when prev pole is strictly in cellIndex - 1 and s > cs)
      if (s > cs && s - 40 < cs) {
        const prev = poleEnds(s - 40);
        if (prev) {
          const tSplit = (cs - (s - 40)) / 40;
          nearKit.place(0, 0, 0, 0);
          for (let i = 0; i < 3; i++) wireSegment(nearKit, prev.ends[i], cur.ends[i], 0.6, tSplit, 1);
        }
      }
      // Wire going forward from s to s + 40 (clipped at ce if s + 40 crosses ce)
      if (s + 40 < ROAD.to) {
        const next = poleEnds(s + 40);
        if (next) {
          const tEnd = s + 40 < ce ? 1 : (ce - s) / 40;
          nearKit.place(0, 0, 0, 0);
          for (let i = 0; i < 3; i++) wireSegment(nearKit, cur.ends[i], next.ends[i], 0.6, 0, tEnd);
        }
      }
    }
  }

  // ---- 5. level-crossing bazaars along the cross road
  for (const lc of LEVEL_CROSSINGS) {
    if (lc.s + 25 < cs || lc.s - 25 >= ce) continue;
    if (inStationYard(lc.s, 30) && inStationYard(lc.s, -30)) continue;
    const [lo, hi] = crossRoadSpan(lc);
    for (const latSide of [1, -1]) {
      const limit = latSide > 0 ? Math.min(hi - 4, 140) : Math.max(lo + 4, -140);
      for (const sSide of [1, -1]) {
        for (let a = 17; a < Math.abs(limit); ) {
          const w = 5 + rand() * 5;
          const d = 7 + rand() * 3;
          const lat = latSide * (a + w / 2);
          const s = lc.s + sSide * (CROSS_HALF_WIDTH + 2.6 + d / 2);
          if (rand() < (a < 60 ? 0.85 : 0.5) * density) {
            const shop = rand() < (a < 60 ? 0.7 : 0.35);
            const kind = shop ? 'flat' : pickWeighted(rand, mix.village);
            const h = house(kind === 'apartment' ? 'flat' : kind, s, lat, w, d, kind === 'flat' ? 1 + Math.floor(rand() * 2) : floorsFor(kind), {
              face: sSide > 0 ? 's-' : 's+',
              shop,
              pad: 0.4,
              trackClear: 15,
            });
            if (h && shop) shops.push(h);
          }
          a += w + 0.5 + rand() * 1.5;
        }
      }
      // walkers on the cross road: they start near the gate and pace AWAY from the
      // line and back, so they can never walk onto the track or through a train
      const room = Math.abs(limit) - 45;
      for (let k = 0; k < 2 && room > 10; k++) {
        const lat = latSide * (20 + rand() * 15);
        route.sample(lc.s, _p);
        const away = [_p.lx * latSide, _p.lz * latSide];
        addPerson(lc.s + (k ? 1 : -1) * (CROSS_HALF_WIDTH + 0.8), lat, undefined, ANIM.walk, away, {
          speed: 1.1 + rand() * 0.3,
          range: Math.min(room, 25 + rand() * 40),
        });
      }
    }
  }

  // ---- 6. villages: lanes of houses, a place of worship, a water tank, a tower,
  //         a peepal with its shrine, hay, dung cakes, hand pumps, cots, animals
  const villageMix = mix.village;
  const outskirts = [];
  for (const v of villages) {
    const { vs, side, lat0, lanes, edge } = v;
    if (vs + 200 < cs || vs - 200 >= ce) continue;
    const laneA = Math.max(vs - 150, cs);
    const laneB = Math.min(vs + 120, ce);
    if (laneB > laneA) {
      for (let row = 0; row < lanes; row++) {
        const lat = lat0 + side * row * 22;
        const face = row % 2 ? (side > 0 ? 'lat-' : 'lat+') : side > 0 ? 'lat+' : 'lat-';
        for (let s = laneA; s < laneB; ) {
          const kind = pickWeighted(rand, villageMix);
          const small = kind === 'hut' || kind === 'shack';
          const w = small ? 4 + rand() * 2 : 6 + rand() * 6;
          const d = small ? 4 + rand() : 7 + rand() * 4;
          if (rand() < 0.85 * Math.min(1.2, density + 0.15)) {
            const h = house(kind, s + w / 2, lat, w, d, floorsFor(kind), { face, pad: 0.6 });
            if (h) villageHouses.push(h);
          }
          s += w + 1.5 + rand() * 4;
        }
      }
    }
    if (within(v.worshipS, 6.5)) prop('far', v.worshipS, v.worshipLat, 13, 13, (kit) => P.worship(kit, v.worshipKind, rand), { face: 'track' });
    if (v.hasWaterTower && within(v.towerS, 5)) prop('far', v.towerS, v.towerLat, 10, 10, (kit) => P.waterTower(kit, rand));
    if (v.hasMobileTower && within(v.mobileS, 8.5)) prop('far', v.mobileS, v.mobileLat, 17, 10, (kit) => P.mobileTower(kit, v.mobileH, rand), { face: 'track' });
    if (within(v.ps, 12)) {
      if (prop('far', v.ps, v.pl, 24, 24, (kit) => PLANTS.peepal(kit, rand, 1.1)) && within(v.ps + 3.5, 2.0)) {
        prop('far', v.ps + 3.5, v.pl - side * 4, 2.2, 2.2, (kit) => P.shrine(kit, biomeKey === 'coastal' ? 'south' : 'north', rand), {
          face: 'track',
          check: false,
          mark: false,
        });
      }
    }
    if (within(v.transS, 1.5)) prop('far', v.transS, v.transLat, 3, 2, (kit) => P.transformer(kit), { face: 'track' });
    outskirts.push({ s: vs, lat: edge, side, lat0 });
  }

  // ---- 7. hamlets: a few houses, a haystack, a tethered cow, every so often (one candidate per 600 m cell)
  if (cs < L - 400 && ce > 500) {
    const hs = cs + 90 + rand() * (RICH_CELL - 180);
    if (hs >= 500 && hs < L - 400 && townAt(hs) === 0 && !(ROUTE.scenery.villages ?? []).some((v) => Math.abs(v - hs) < 450) && !overTunnelOrBridge(hs)) {
      if (rand() <= 0.45 * Math.min(1.2, biome.buildingDensity + 0.3)) {
        const side = rand() < 0.5 ? 1 : -1;
        const lat0 = side * (40 + rand() * 220);
        const n = 3 + Math.floor(rand() * 5 * density + 1);
        for (let k = 0; k < n; k++) {
          const kind = pickWeighted(rand, villageMix);
          const small = kind === 'hut' || kind === 'shack';
          const h = house(
            kind,
            hs + (rand() - 0.5) * 70,
            lat0 + (rand() - 0.5) * 40,
            small ? 4 + rand() * 2 : 6 + rand() * 5,
            small ? 4 + rand() : 7 + rand() * 3,
            floorsFor(kind),
            { face: rand() < 0.6 ? 'track' : side > 0 ? 'lat+' : 'lat-' },
          );
          if (h) villageHouses.push(h);
        }
        outskirts.push({ s: hs, lat: lat0 + side * 30, side, lat0 });
      }
    }
  }

  // haystacks, dung stacks, bananas and bamboo on village outskirts; pumps and cots by houses
  for (const o of outskirts) {
    const nHay = biomeKey === 'coastal' ? 1 : 3 + Math.floor(rand() * 4);
    for (let k = 0; k < nHay; k++) prop('far', o.s + (rand() - 0.5) * 220, o.lat + o.side * rand() * 30, 6, 6, (kit) => P.haystack(kit, rand));
    if (urban || biomeKey === 'ghats') for (let k = 0; k < 3 + rand() * 4; k++) prop('far', o.s + (rand() - 0.5) * 200, o.lat + o.side * (rand() - 0.3) * 30, 3.5, 3.5, (kit) => P.dungStack(kit, rand));
    if (biomeKey === 'bengal' || biomeKey === 'konkan' || biomeKey === 'coastal') for (let k = 0; k < 4 + rand() * 5; k++) prop('far', o.s + (rand() - 0.5) * 240, o.lat0 + o.side * (rand() * 90 - 15), 3, 3, (kit) => PLANTS.banana(kit, rand, 0.9 + rand() * 0.3));
    if (biomeKey !== 'coastal') for (let k = 0; k < 1 + rand() * 3; k++) prop('far', o.s + (rand() - 0.5) * 260, o.lat + o.side * rand() * 40, 8, 8, (kit) => PLANTS.bamboo(kit, rand));
  }
  for (const h of villageHouses) {
    const fwd = h.face === 'lat+' ? 1 : h.face === 'lat-' ? -1 : h.lat > 0 ? -1 : 1; // front direction in lat
    const fl = h.lat + fwd * (h.d / 2 + 2.2);
    const r = rand();
    if (r < 0.1) prop('near', h.s + (rand() - 0.5) * h.w, fl, 2, 2, (kit) => P.handPump(kit), { check: false });
    else if (r < 0.28) prop('near', h.s + (rand() - 0.5) * h.w, fl, 2.2, 1.2, (kit) => P.charpai(kit, rand), { check: false, face: 'track' });
    if (rand() < 0.2) herdAnimal(rand() < 0.6 ? 'cow' : 'buffalo', h.s + h.w / 2 + 2, h.lat + (rand() - 0.5) * h.d);
    if (rand() < 0.07) animal(h.s + (rand() - 0.5) * h.w, fl + fwd * 1.5, (k) => A.dog(k, pick(rand, A.DOG_COLOURS), 'lie'));
    if (rand() < 0.22 * density) addPerson(h.s + (rand() - 0.5) * h.w, fl + fwd * rand() * 2, rand() < 0.25 ? 'child' : rand() < 0.55 ? 'woman' : 'man', rand() < 0.3 ? ANIM.sit : ANIM.stand);
  }
  for (const h of shops) {
    const fwd = h.face === 'lat+' ? [1, 0] : h.face === 'lat-' ? [-1, 0] : h.face === 's+' ? [0, 1] : h.face === 's-' ? [0, -1] : [h.lat > 0 ? -1 : 1, 0];
    const fs = h.s + fwd[1] * (h.d / 2 + 0.9);
    const fl = h.lat + fwd[0] * (h.d / 2 + 0.9);
    if (rand() < 0.6 * density) addPerson(fs, fl, rand() < 0.6 ? 'man' : 'woman', ANIM.stand);
    if (rand() < 0.4 * density) addPerson(fs + (rand() - 0.5) * 3, fl + fwd[0] * 1.2, undefined, ANIM.stand);
    if (rand() < 0.06) animal(fs + 2, fl + fwd[0] * 1.5, (k) => A.dog(k, pick(rand, A.DOG_COLOURS), rand() < 0.6 ? 'lie' : 'stand'));
  }

  // ---- 8. rural electric lines across the fields, mobile towers, brick kilns
  for (const line of ruralLines) {
    if (line.s1 < cs || line.s0 >= ce) continue;
    const k0 = Math.max(0, Math.ceil((cs - line.s0) / 50));
    let last = null;
    for (let k = k0; ; k++) {
      const s = line.s0 + k * 50;
      if (s >= Math.min(line.s1, ce)) break;
      if (!fits(s, line.lat, 1.2, 1.2, { pad: 0, level: 2, trackClear: 8, slope: 4 })) {
        last = null;
        continue;
      }
      const pos = place(s, line.lat);
      const y = T.groundY(s, line.lat);
      farKit.place(pos.x, y, pos.z, faceYaw(s, line.lat, 's+'));
      const top = P.psc(farKit, 8.5);
      const h = heading(s);
      const ends = [-0.8, 0, 0.8].map((o) => [pos.x + Math.sin(h) * o, y + top, pos.z - Math.cos(h) * o]);
      if (last) {
        nearKit.place(0, 0, 0, 0);
        for (let i = 0; i < 3; i++) P.wire(nearKit, last[i], ends[i], 0.8);
      }
      last = ends;
      occ.mark(s, line.lat, 1.2, 1.2, 2);
    }
  }
  if (urban && cs >= 1500 && ce <= L - 900) {
    if (rand() < 0.16) {
      const ks = cs + 80 + rand() * (RICH_CELL - 160);
      if (townAt(ks) < 1) {
        const side = rand() < 0.5 ? 1 : -1;
        for (let t = 0; t < 4; t++) {
          const lat = side * (240 + rand() * 300);
          if (prop('far', ks + (rand() - 0.5) * 140, lat, 92, 58, (kit) => P.brickKiln(kit, rand), { face: 'track', slope: 2 })) break;
        }
      }
    }
  }
  const mtA = Math.max(900, cs + 10);
  const mtB = Math.min(L - 500, ce - 10);
  if (mtB > mtA && rand() < 0.2) {
    const side = rand() < 0.5 ? 1 : -1;
    prop('far', mtA + rand() * (mtB - mtA), side * (90 + rand() * 300), 17, 10, (kit) => P.mobileTower(kit, 30 + rand() * 10, rand), { face: 'track', slope: 2 });
  }

  // ---- 9. regional trees: convert classic ones, then fill in
  const tm = TREE_MIX[biomeKey] ?? TREE_MIX.plains;
  const convert = (type, idx, t, kind) => {
    markRemovedTree(type, idx);
    if (t.r >= density) return;
    const edgeClear = Math.min(t.s - cs, ce - t.s) - 0.5;
    let safeKind = kind;
    let scale = safeKind === 'banyan' ? 0.8 + rand() * 0.4 : t.sx;
    if (safeKind === 'banyan' && edgeClear < 14 * scale) safeKind = 'peepal';
    if (safeKind === 'peepal' && edgeClear < 9 * scale) safeKind = 'mango';
    if (safeKind === 'mango' && edgeClear < 6.5 * scale) safeKind = 'neem';
    if ((safeKind === 'neem' || safeKind === 'bamboo' || safeKind === 'scrub') && edgeClear < 5.5 * scale) {
      safeKind = 'scrub';
      scale = Math.min(scale, Math.max(0.45, edgeClear / 4.5));
    }
    if ((safeKind === 'areca' || safeKind === 'palmyra' || safeKind === 'banana') && edgeClear < 4.5 * scale) {
      scale = Math.min(scale, Math.max(0.45, edgeClear / 4.5));
    }
    const pos = t.s < 0 || t.s > L ? placeExt(t.s, t.lat) : t;
    farKit.seed = rand();
    farKit.place(pos.x, t.y, pos.z, t.yaw ?? rand() * 6.28);
    PLANTS[safeKind](farKit, rand, scale);
  };
  // Classic round/tall/palm trees stay in Scenery.jsx's GPU procedural tree pools
  // (only banana in Bengal swaps to the dedicated banana plant model).
  for (let i = 0; i < cellClassic.palms.length; i++) {
    const t = cellClassic.palms[i];
    if (t.short && biomeKey === 'bengal') {
      convert('palms', i, t, 'banana');
    }
  }
  // clumps of areca / palmyra / bamboo / scrub along the line
  const extra = { ghats: ['bamboo', 'mango'], konkan: ['areca', 'areca', 'bamboo'], coastal: ['palmyra', 'scrub', 'scrub'], bengal: ['bamboo', 'banana', 'mango'], plains: ['scrub', 'neem', 'peepal'] }[biomeKey] ?? ['neem'];
  const clumpStart = Math.max(-200, Math.ceil(cs / 70) * 70);
  const clumpEnd = Math.min(L + 200, ce);
  for (let s = clumpStart; s < clumpEnd; s += 70) {
    if (rand() > 0.45 * density) continue;
    const side = rand() < 0.5 ? 1 : -1;
    const lat = side * (18 + rand() * rand() * 320);
    const kind = pick(rand, extra);
    const n = kind === 'areca' || kind === 'palmyra' ? 2 + Math.floor(rand() * 5) : 1;
    const footprintSize =
      kind === 'peepal' ? 24
      : kind === 'mango' ? 18
      : kind === 'neem' || kind === 'bamboo' || kind === 'scrub' ? 12
      : 8;
    for (let k = 0; k < n; k++) {
      prop('far', s + (rand() - 0.5) * 12 * n, lat + (rand() - 0.5) * 10 * n, footprintSize, footprintSize, (kit) => PLANTS[kind](kit, rand, 0.85 + rand() * 0.35), {
        slope: 2.5,
        trackClear: 15,
      });
    }
  }

  // ---- 10. bushes and grass by the line (near layer)
  const grassCol = { bengal: '#7d9a45', konkan: '#7f9b48', ghats: '#6f8f40', coastal: '#a8a067', plains: '#9a9a5a' }[biomeKey] ?? '#8a9a52';
  const bushStart = Math.max(-100, Math.ceil(cs / 5) * 5);
  const bushEnd = Math.min(L + 100, ce);
  for (let s = bushStart; s < bushEnd; s += 5) {
    if (rand() > 0.55 * density || overTunnelOrBridge(s)) continue;
    if (!within(s, 2.5, 0.5)) continue;
    const side = rand() < 0.5 ? 1 : -1;
    const lat = side * (8.5 + rand() * rand() * 40);
    if (inStationYard(s, lat) || onRoad(s, lat, 1, 0.5) || T.underwater(s, lat) || occ.at(s, lat) >= 2) continue;
    const pos = placeExt(s, lat);
    nearKit.seed = rand();
    nearKit.place(pos.x, T.groundY(s, lat), pos.z, rand() * 6.28);
    if (rand() < 0.3) PLANTS.bush(nearKit, rand, 0.7 + rand() * 0.6);
    else PLANTS.grass(nearKit, rand, 0.8 + rand() * 0.6, grassCol);
  }

  // ---- 10b. verge grass, spare materials, litter, hoardings, drains (lineside.js)
  scatterLineside(linesideCell, ctx.lineside);

  // ---- 11. herds in the fields (with egrets and a herder), farmers at work, cows on the verge
  const herdMix = HERD[biomeKey] ?? HERD.plains;
  for (const f of cellClassic.fields) {
    if (f.r >= density) continue;
    const r = rand();
    if (r < (biomeKey === 'coastal' ? 0.05 : 0.12)) {
      const n = 2 + Math.floor(rand() * 5);
      const kind = pickWeighted(rand, herdMix);
      for (let k = 0; k < n; k++) herdAnimal(rand() < 0.8 ? kind : pickWeighted(rand, herdMix), f.s + (rand() - 0.5) * f.sx * 0.7, f.lat + (rand() - 0.5) * f.sz * 0.7);
      if (biomeKey !== 'coastal') for (let k = 0; k < 2 + rand() * 4; k++) animal(f.s + (rand() - 0.5) * f.sx * 0.7, f.lat + (rand() - 0.5) * f.sz * 0.7, (kit) => A.egret(kit));
      if (rand() < 0.7) addPerson(f.s + f.sx * 0.4, f.lat + (rand() - 0.5) * f.sz * 0.5, 'man', ANIM.stand);
    } else if (r < 0.2) {
      for (let k = 0; k < 1 + rand() * 3; k++) addPerson(f.s + (rand() - 0.5) * f.sx * 0.7, f.lat + (rand() - 0.5) * f.sz * 0.7, rand() < 0.5 ? 'woman' : 'man', ANIM.stand);
    }
  }
  if (ROAD) {
    const cowStart = Math.max(ROAD.from + 100, Math.ceil(cs / 180) * 180);
    const cowEnd = Math.min(ROAD.to - 100, ce);
    for (let s = cowStart; s < cowEnd; s += 180) {
      if (rand() > 0.3) continue;
      const off = highwayOffset(s);
      const lat = off + (Math.sign(off) || 1) * (rand() < 0.5 ? 1 : -1) * (ROAD.width / 2 + 1.9);
      herdAnimal('cow', s, lat);
      // and somebody walking along the road
      route.sample(s, _p);
      const dir = rand() < 0.5 ? [Math.cos(_p.heading), Math.sin(_p.heading)] : [-Math.cos(_p.heading), -Math.sin(_p.heading)];
      addPerson(s + 8, off + (Math.sign(off) || 1) * (ROAD.width / 2 + 1.2), undefined, ANIM.walk, dir, { speed: 1.1 + rand() * 0.3, range: 60 + rand() * 60 });
    }
  }

  // ---- 12. classic trees now standing inside a building are removed
  for (const type of ['roundTrees', 'tallTrees', 'palms']) {
    const list = cellClassic[type];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!removedTreeSets[type].has(i) && occ.at(t.s, t.lat) >= 2) markRemovedTree(type, i);
    }
  }

  // ---- 13. TR1: every plain tree still standing becomes a regional species: round trees by the
  // region's mix, tall ones as eucalyptus. Trees by the line stay: desktop draws those in full 3D.
  const roundMix = Object.fromEntries(Object.entries(tm.round).filter(([k]) => k !== 'bamboo'));
  for (const type of ['roundTrees', 'tallTrees']) {
    cellClassic[type].forEach((t, i) => {
      if (removedTreeSets[type].has(i) || Math.abs(t.lat) < ctx.treeDetailLat) return;
      convert(type, i, t, type === 'tallTrees' ? 'eucalyptus' : pickWeighted(rand, roundMix));
    });
  }

  return {
    cell: cellIndex,
    s0: cs,
    s1: ce,
    far: farKit.finishRaw(),
    near: nearKit.finishRaw(),
    people,
    removed: {
      buildings: Uint32Array.from(removedIdx.buildings),
      tanks: Uint32Array.from(removedIdx.tanks),
      roundTrees: Uint32Array.from(removedIdx.roundTrees),
      tallTrees: Uint32Array.from(removedIdx.tallTrees),
      palms: Uint32Array.from(removedIdx.palms),
    },
  };
}

// The villagers map is tracked per streamed cell so Crowds builds/disposes only changed cells.
const richPeopleCells = new Map();
let richPeopleVersion = 0;
const listeners = new Set();
function emitRichPeople() {
  richPeopleVersion++;
  for (const cb of listeners) cb();
}
export function setRichPeopleCell(cellIndex, list) {
  const people = Array.isArray(list) ? list : [];
  const had = richPeopleCells.get(cellIndex);
  if (!people.length) {
    if (!had || !had.length) return;
    richPeopleCells.delete(cellIndex);
    emitRichPeople();
    return;
  }
  richPeopleCells.set(cellIndex, people);
  emitRichPeople();
}
export function deleteRichPeopleCell(cellIndex) {
  if (!richPeopleCells.has(cellIndex)) return;
  richPeopleCells.delete(cellIndex);
  emitRichPeople();
}
export function clearRichPeople() {
  if (richPeopleCells.size === 0) return;
  richPeopleCells.clear();
  emitRichPeople();
}
export function getRichPeopleCells() {
  return richPeopleCells;
}
export function getRichPeopleVersion() {
  return richPeopleVersion;
}
export function subscribeRichPeople(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
