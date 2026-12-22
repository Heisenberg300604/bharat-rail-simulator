// Lineside details of the Rich scenery, ported from the web game (web/src/game/world/richScenery.js
// sections 10b–11b) into desktop's per-cell form: verge grass and ballast weeds (T2), relay boxes, spare
// rails, sleeper stacks, ballast heaps and trackmen's huts (T3), track gangs with a lookout (A4), litter
// (A11), signal cabins (A6), hoardings (A12), culverts and side drains (A10), and the traction power yards (A7).
//
// The web version walks the whole route with one random stream. Here:
//   prepareLineside(opts)      decides once per route WHERE the sparse things are (cheap: mostly numbers);
//   reserveLineside(h, plan)   builds one cell's fixed structures before the houses claim the ground;
//   scatterLineside(h, plan)   builds the cell's loose items after everything else is placed.
// Every item has its own seed, so a cell comes out the same in any order. An item that would cross a cell
// border is moved a little along the line so that all of it belongs to one cell.
//
// Sizes follow the real items (13 m rails, 2.75 m BG PSC sleepers); how often and where they appear is a
// game assumption, as on the web. Pure: no DOM, no live route bindings (this runs in the worker).
import { hashSeed, seededRandom } from './cellSeed.js';
import { TILE, AD_COUNT } from './sceneryTiles.js';
import { PLANTS } from './models/plants.js';
import { randomPerson, ANIM } from './models/peopleRandom.js';
import { pickNeutralSection } from './neutralSection.js';
import { TRACK } from '../config/gameConfig.js';

const CELL = 600; // = RICH_CELL
const DOWN = -5.3;
const cellOf = (s) => Math.floor(s / CELL);
/** s moved so that ±half (+1 m) stays inside cell c. */
const clampTo = (s, c, half) => Math.min(Math.max(s, c * CELL + half + 1), (c + 1) * CELL - half - 1);

const VERGE = {
  bengal: ['#86ad4c', '#98b656', '#a9b862', '#b9b46e', '#7aa046'],
  konkan: ['#80b04a', '#90b853', '#a2bb5c', '#b2b46a', '#74a444'],
  ghats: ['#78a046', '#8aa84e', '#9eae5c', '#b0aa68', '#6c9440'],
  coastal: ['#b8b072', '#c4b87c', '#a6ac66', '#cbbd86', '#98a35e'],
  plains: ['#b0ae68', '#bfb474', '#cbbd84', '#9fa860', '#d2c28e'],
};
const ORANGE = ['#f26a1b', '#ff7a1a', '#e8601a'];
const BITS = ['#e8e6e0', '#e8e6e0', '#2f62b5', '#d9508a', '#1d1d1d', '#1d1d1d', '#3b8f3b', '#e4c43a', '#a8875a', '#b8322a', '#f0f0ea'];

export function prepareLineside({ routeId, routeDef, route, terrain: T, placement, lines = [], extraLines = [], density = 1, denseGrass = false, biomeKey }) {
  const L = route.length;
  const stations = routeDef.stations ?? [];
  const double = !!routeDef.double;
  const { townAt, overTunnelOrBridge, onRoad } = placement;
  // yard, loop, branch and extra lines: everything but the running lines and the crossovers between them
  const yards = [...lines.filter((l) => l.id !== 'main' && l.id !== 'down' && !l.turnout), ...extraLines];

  /** Offset of the outermost track on one side of the line at s. */
  const outerLat = (s, side) => {
    let lat = side > 0 || !double ? 0 : DOWN;
    for (const l of yards) if (s > l.from - 5 && s < l.to + 5) lat = side > 0 ? Math.max(lat, l.offsetAt(s)) : Math.min(lat, l.offsetAt(s));
    return lat;
  };
  const nearYard = (s, lat, d) => yards.some((l) => s > l.from - 10 && s < l.to + 10 && Math.abs(lat - l.offsetAt(s)) < d);
  /** Level, dry, off the roads and bridges (says nothing about what else stands there). */
  const groundFits = (s, lat, w, d, level = 0.5) => {
    if (overTunnelOrBridge(s - w / 2) || overTunnelOrBridge(s + w / 2)) return false;
    let min = Infinity;
    let max = -Infinity;
    for (const ds of [-w / 2, 0, w / 2]) {
      for (const dl of [-d / 2, 0, d / 2]) {
        if (onRoad(s + ds, lat + dl, 1, 0.8) || T.underwater(s + ds, lat + dl)) return false;
        const y = T.groundY(s + ds, lat + dl);
        min = Math.min(min, y);
        max = Math.max(max, y);
      }
    }
    return max - min < level;
  };

  // sparse items: only their positions, by cell (each cell then tries to fit its own)
  const byCell = new Map();
  const add = (kind, s, extra = {}) => {
    const c = cellOf(s);
    if (!byCell.has(c)) byCell.set(c, []);
    byCell.get(c).push({ kind, s, ...extra });
  };
  const sequence = (kind, start, startVar, end, step, stepVar) => {
    const r = seededRandom(hashSeed(routeId, `lineside-${kind}`, 0));
    let k = 0;
    for (let s = start + r() * startVar; s < end; s += step + r() * stepVar) add(kind, s, { seed: hashSeed(routeId, `lineside-${kind}`, ++k) });
  };
  sequence('rails', 400, 800, L - 100, 1400, 1600);
  sequence('sleepers', 900, 1500, L - 100, 2500, 2500);
  sequence('ballast', 600, 1200, L - 100, 1800, 2200);
  sequence('hut', 2000, 2500, L - 200, 4000, 3000);
  sequence('hoarding', 300, 400, L - 200, 300, 450);
  sequence('heap', 200, 200, L - 100, 120, 220);
  sequence('culvert', 300, 300, L - 200, 600, 600);

  // gangs: the men and the lookout 150 m away may be in different cells, so decide here for both
  const gangs = [];
  {
    const r = seededRandom(hashSeed(routeId, 'lineside-gang', 0));
    const clearOf = (s, lat) =>
      !overTunnelOrBridge(s) &&
      !stations.some((st) => s > st.platformStart - 300 && s < st.platformEnd + 300) &&
      !nearYard(s, lat, 8) &&
      !onRoad(s, lat, 3, 0.5) &&
      !T.underwater(s, lat);
    let k = 0;
    for (let s0 = 1500 + r() * 2000; s0 < L - 400; s0 += 3000 + r() * 3000) {
      const left = r() < 0.5;
      const s = clampTo(s0, cellOf(s0), 26);
      const out = left ? 1 : -1;
      const lat0 = (left || !double ? 0 : DOWN) + out * 3.3;
      let lookS = s + (left ? -150 : 150); // trains on this line come from here
      lookS = clampTo(lookS, cellOf(lookS), 2);
      const seed = hashSeed(routeId, 'lineside-gang', ++k);
      if (!clearOf(s, lat0) || !clearOf(s + 10, lat0) || !clearOf(lookS, lat0)) continue;
      gangs.push({ s, lookS, left });
      add('gang', s, { left, lat0, seed });
      add('lookout', lookS, { left, lat0, seed: seed ^ 0x5bd1e995 });
    }
  }

  // A6 signal cabins: one at each end of a station that has loop lines
  stations.forEach((st, i) => {
    if (!yards.some((l) => l.from < st.platformEnd && l.to > st.platformStart)) return;
    [[st.platformStart, -1], [st.platformEnd, 1]].forEach(([end, dir], e) => {
      const r = seededRandom(hashSeed(routeId, 'lineside-cabin', i * 2 + e));
      for (let tries = 0; tries < 8; tries++) {
        const s0 = end + dir * (70 + r() * 90);
        const off = 7.5 + r() * 3;
        const s = clampTo(s0, cellOf(s0), 5.5);
        if (s < 60 || s > L - 60) continue;
        const side = tries % 2 ? -1 : 1;
        const lat = outerLat(s, side) + side * off;
        if (!groundFits(s, lat, 9.5, 7, 0.6)) continue;
        add('cabin', s, { lat });
        break;
      }
    });
  });

  // A10 side drains (60–220 m long, so they may run through several cells)
  {
    const r = seededRandom(hashSeed(routeId, 'lineside-drain', 0));
    for (let s = 300 + r() * 300; s < L - 300; s += 250 + r() * 500) {
      const len = 60 + r() * 160;
      const side = r() < 0.5 ? 1 : -1;
      const off = 5.6 + r() * 0.8;
      const near = stations.some((st) => (s > st.platformStart - 500 && s < st.platformStart - 60) || (s > st.platformEnd + 60 && s < st.platformEnd + 500));
      if (!near && townAt(s) <= 0) continue;
      const lat = outerLat(s, side) + side * off;
      let ok = true;
      for (let ds = 0; ds <= len && ok; ds += 10) {
        const ss = s + ds;
        ok =
          !overTunnelOrBridge(ss) &&
          !onRoad(ss, lat, 1, 1) &&
          !T.underwater(ss, lat) &&
          Math.abs(T.groundY(ss, lat) - T.groundY(ss, lat - side * 2)) < 0.2 &&
          !stations.some((st) => ss > st.platformStart - 60 && ss < st.platformEnd + 60) &&
          Math.abs(outerLat(ss, side) - outerLat(s, side)) < 0.5; // no yard track swings over it
      }
      if (!ok) continue;
      for (let ds = 0, k = 0; ds < len; ds += 10, k++) add('drain', s + ds + 5, { lat, dark: k % 2 });
    }
  }

  // A7 traction power (AC Traction Manual): the sectioning post stands at the neutral section; one traction
  // substation per route stands near a station (which one, and the layout, are game assumptions)
  const nsAt = pickNeutralSection(route, {
    stations,
    signals: routeDef.signals ?? [],
    levelCrossings: routeDef.levelCrossings ?? [],
    bridges: routeDef.bridges ?? [],
    tunnels: routeDef.tunnels ?? [],
  });
  if (nsAt !== null) {
    const r = seededRandom(hashSeed(routeId, 'lineside-sp', 0));
    const s = clampTo(nsAt, cellOf(nsAt), 8);
    for (const side of [-1, 1]) {
      const lat = outerLat(s, side) + side * (9 + r() * 3);
      if (!groundFits(s, lat + side * 5, 15, 11, 0.6)) continue;
      add('sp', s, { lat, side });
      break;
    }
  }
  {
    const r = seededRandom(hashSeed(routeId, 'lineside-tss', 0));
    const order = stations.map((st) => [r(), st]).sort((a, b) => a[0] - b[0]);
    search: for (const [, st] of order) {
      for (const [end, dir] of [[st.platformEnd, 1], [st.platformStart, -1]]) {
        for (const side of [-1, 1]) {
          const s0 = end + dir * (250 + r() * 180); // ends before the town's boundary wall starts
          const s = clampTo(s0, cellOf(s0), 19);
          const lat = outerLat(s, side) + side * (14 + r() * 8);
          if (s < 100 || s > L - 100 || (nsAt !== null && Math.abs(s - nsAt) < 2000)) continue;
          if (!groundFits(s, lat + side * 13, 38, 27, 0.8)) continue;
          add('tss', s, { lat, side });
          break search;
        }
      }
    }
  }
  for (const [i, sig] of (routeDef.signals ?? []).entries()) add('relay', sig.s - 2.5, { sig, i });

  return { routeId, routeDef, route, T, L, stations, double, density, denseGrass, biomeKey, placement, yards, extraLines, outerLat, nearYard, groundFits, byCell, gangs, nsAt };
}

// ---------------------------------------------------------------- the structures (local metres)
const cabin = (k) => {
  k.box(-3.8, 3.8, 0, 0.45, -2.5, 2.5, '#8d8a82'); // plinth
  k.box(-3.6, 3.6, 0.45, 3.4, -2.3, 2.3, '#b9653f', { tile: TILE.BRICK, tw: 2 }); // relay room
  k.box(-3.75, 3.75, 3.4, 3.6, -2.45, 2.45, '#d9d4c7'); // floor slab
  k.box(-3.6, 3.6, 3.6, 4.3, -2.3, 2.3, '#e8dcc0'); // sill wall
  k.box(-3.55, 3.55, 4.3, 5.7, -2.25, 2.25, '#26343c'); // glazing all round
  for (const x of [-3.58, -1.8, 0, 1.8, 3.58]) for (const z of [-2.28, 2.28]) k.box(x - 0.06, x + 0.06, 4.3, 5.7, z - 0.04, z + 0.04, '#e8dcc0'); // mullions
  for (const z of [-1.1, 0, 1.1]) for (const x of [-3.58, 3.58]) k.box(x - 0.04, x + 0.04, 4.3, 5.7, z - 0.06, z + 0.06, '#e8dcc0');
  k.box(-3.6, 3.6, 5.7, 6.05, -2.3, 2.3, '#e8dcc0'); // lintel band
  k.box(-4.3, 4.3, 6.05, 6.2, -3.0, 3.0, '#7a3a2a'); // eaves
  k.hip(-4.3, 4.3, 6.2, 7.4, -3.0, 3.0, '#8a3e2c', TILE.ROOF_TILES, 1.5);
  for (let i = 0; i < 12; i++) {
    const x = -3.2 + i * 0.3;
    const y = 0.45 + i * 0.26;
    k.box(x, x + 0.32, y, y + 0.26, 2.3, 3.2, '#9a958b'); // outside stair
  }
  k.box(0.4, 1.9, 3.4, 3.6, 2.3, 3.3, '#9a958b'); // landing
  k.box(1.0, 1.9, 3.6, 5.6, 2.27, 2.31, '#5a3a24'); // door
  for (const x of [-3.2, 0.4, 1.9]) k.box(x - 0.03, x + 0.03, 0.45, 4.55, 3.22, 3.26, '#3f4448'); // handrail
  k.box(-3.2, 1.9, 4.5, 4.55, 3.22, 3.26, '#3f4448');
  k.box(-2.6, 2.6, 2.3, 2.9, -2.33, -2.3, '#f2c230'); // name board (plain)
  k.box(-2.4, 2.4, 2.4, 2.8, -2.34, -2.33, '#1d1d1d', { faces: 'z' });
};

const hoarding = (k, ad, h) => {
  const bottom = h - 3.2;
  for (const x of [-2.6, 2.6]) {
    k.box(x - 0.15, x + 0.15, 0, 0.3, -0.35, 0.35, '#8d8a82'); // footing
    k.box(x - 0.09, x + 0.09, 0, h, -0.09, 0.09, '#5d6266'); // post
    k.box(x - 0.05, x + 0.05, 0.3, bottom, 0.1, 1.4, '#5d6266', { faces: 'xX' }); // back strut
  }
  k.box(-3.3, 3.3, bottom - 0.12, h + 0.08, 0.1, 0.25, '#4b5054'); // steel frame
  k.box(-3.2, 3.2, bottom, h, -0.05, 0.1, '#ffffff', { front: TILE.AD + ad, frontColor: '#ffffff', faces: 'zXxY' });
  k.box(-3.3, 3.3, bottom - 0.35, bottom - 0.25, -0.55, 0.1, '#4b5054'); // walkway
  for (const x of [-2.2, 0, 2.2]) k.box(x - 0.03, x + 0.03, h + 0.08, h + 0.5, -0.5, -0.44, '#3f4448'); // lamp arms
};

const headwall = (k) => {
  k.box(-1.8, 1.8, 0, 1.3, -0.25, 0.1, '#a19c92', { tile: TILE.CONCRETE, tw: 2 });
  k.box(-0.5, 0.5, 0.15, 1.05, 0.08, 0.12, '#151515', { faces: 'Z' }); // pipe mouth
  k.box(-0.6, 0.6, 1.05, 1.2, 0.08, 0.14, '#8d8a82'); // lintel
  for (const x of [-1.8, 1.5]) k.box(x, x + 0.3, 0, 1.0, 0.1, 1.6, '#a19c92'); // wing walls
  k.box(-1.5, 1.5, 0, 0.08, 0.1, 2.4, '#7b7468'); // stone apron
  k.box(-0.55, 0.55, 0.0, 0.05, 2.4, 7, '#5f6a4f'); // drain channel, damp and weedy
};

const fence = (k, w, d) => {
  for (let x = -w / 2; x <= w / 2 + 0.01; x += 2.5) for (const z of [0, d]) k.box(x - 0.04, x + 0.04, 0, 2.2, z - 0.04, z + 0.04, '#4b5054');
  for (let z = 2.5; z < d; z += 2.5) for (const x of [-w / 2, w / 2]) k.box(x - 0.04, x + 0.04, 0, 2.2, z - 0.04, z + 0.04, '#4b5054');
  for (const y of [0.3, 1.25, 2.15]) {
    for (const z of [0, d]) k.box(-w / 2, w / 2, y, y + 0.03, z - 0.02, z + 0.02, '#6d7377');
    for (const x of [-w / 2, w / 2]) k.box(x - 0.02, x + 0.02, y, y + 0.03, 0, d, '#6d7377');
  }
  k.box(-w / 2, w / 2, 0, 0.06, 0, d, '#8f8b84', { faces: 'Y' }); // gravel yard
  k.box(-1.6, 1.6, 0.06, 1.9, -0.02, 0.02, '#c8a21c', { faces: 'zZ' }); // gate
  k.box(-0.5, 0.5, 2.25, 2.95, -0.05, -0.03, '#f2f2f2', { faces: 'z' }); // danger board
  k.box(-0.42, 0.42, 2.33, 2.87, -0.06, -0.05, '#c62828', { faces: 'z' });
};
const transformer = (k, x, z) => {
  k.box(x - 1.6, x + 1.6, 0, 0.5, z - 1.4, z + 1.4, '#9a958b'); // plinth
  k.box(x - 1.2, x + 1.2, 0.5, 3.2, z - 1.0, z + 1.0, '#6f7f70'); // tank
  for (let i = -3; i <= 3; i++) k.box(x - 1.55, x - 1.2, 0.8, 2.9, z + i * 0.28 - 0.05, z + i * 0.28 + 0.05, '#5f6f60'); // fins
  k.box(x - 0.6, x + 0.6, 3.2, 3.9, z - 0.4, z + 0.4, '#5f6f60'); // conservator
  for (const bz of [-0.6, 0, 0.6]) k.rod(x + 0.6, 3.2, z + bz, x + 0.6, 4.4, z + bz, 0.09, '#7a4a32'); // bushings
};
const gantry = (k, x0, x1, z, h) => {
  for (const x of [x0, x1]) k.box(x - 0.18, x + 0.18, 0, h, z - 0.18, z + 0.18, '#7b8186');
  k.box(x0 - 0.2, x1 + 0.2, h - 0.35, h, z - 0.15, z + 0.15, '#7b8186');
  for (let x = x0 + 1; x < x1; x += 1.6) k.rod(x, h - 0.35, z, x, h - 1.0, z, 0.07, '#7a4a32'); // insulators
};
const controlRoom = (k, x, z, w, d) => {
  k.box(x - w / 2, x + w / 2, 0, 3.2, z, z + d, '#e3dccb', { tile: TILE.WIN, tw: 4 });
  k.box(x - w / 2 - 0.3, x + w / 2 + 0.3, 3.2, 3.45, z - 0.3, z + d + 0.3, '#c9c2b2'); // roof slab
  k.box(x - 0.5, x + 0.5, 0, 2.2, z - 0.02, z, '#5a3a24', { faces: 'z' }); // door
};
const sectioningPost = (k) => {
  fence(k, 14, 10);
  for (const x of [-3.5, 1.5]) {
    k.box(x - 0.8, x + 0.8, 0, 0.4, 3, 5, '#9a958b');
    k.box(x - 0.5, x + 0.5, 0.4, 1.9, 3.4, 4.6, '#8d9aa3'); // interrupter tank
    k.rod(x, 1.9, 4, x, 3.0, 4, 0.1, '#7a4a32');
  }
  gantry(k, -5.5, 3.5, 2.2, 6.5);
  controlRoom(k, 4.8, 6.3, 3.6, 3);
};
const substation = (k) => {
  fence(k, 36, 26);
  transformer(k, -8, 14);
  transformer(k, 4, 14);
  gantry(k, -16, 16, 6, 9);
  gantry(k, -16, 16, 21, 9);
  for (const x of [-12, -2, 9]) k.box(x - 0.6, x + 0.6, 0, 2.1, 9.5, 10.3, '#8d9aa3'); // circuit breakers
  controlRoom(k, 12.5, 16, 7, 6);
  for (const x of [-10, 10]) {
    k.box(x - 0.15, x + 0.15, 0, 10.5, -1.5, -1.2, '#7b8186'); // feeder poles towards the line
    k.rod(x, 10.3, -1.35, x, 9.0, 6, 0.04, '#2a2a2a');
  }
};

/** Helpers bound to one cell. h = { cellIndex, cs, ce, occ, kit, people, placeExt, heading, personYaw }. */
function tools(h, plan) {
  const { T } = plan;
  /** Structure with the track on its local −z side (turned round on the left of the line). */
  const build = (s, lat, fn) => {
    const pos = h.placeExt(s, lat);
    let y = Infinity;
    for (const ds of [-3, 3]) for (const dl of [-2, 2]) y = Math.min(y, T.groundY(s + ds, lat + dl));
    h.kit.seed = 0.5;
    h.kit.place(pos.x, y, pos.z, -h.heading(s));
    h.kit.sub(0, 0, 0, lat > 0 ? Math.PI : 0, 0, 0, () => fn(h.kit));
  };
  /** Kit frame on the ground: local +x along the track, +z to its right. */
  const at = (s, lat, dy = 0, dyaw = 0) => {
    const pos = h.placeExt(s, lat);
    h.kit.seed = 0.5;
    h.kit.place(pos.x, T.groundY(s, lat) + dy, pos.z, -h.heading(s) + dyaw);
    return h.kit;
  };
  const occFree = (s, lat, w, d) => {
    for (const ds of [-w / 2, 0, w / 2]) for (const dl of [-d / 2, 0, d / 2]) if (h.occ.at(s + ds, lat + dl) >= 2) return false;
    return true;
  };
  return { build, at, occFree, items: plan.byCell.get(h.cellIndex) ?? [] };
}

/** One cell's structures that must have their ground: call after the classic houses, before new ones. */
export function reserveLineside(h, plan) {
  const { occ, people } = h;
  const { T, route } = plan;
  const { build, at, occFree, items } = tools(h, plan);

  // extra running lines (MT1): ballast and outer masts are solid ground for everything placed later
  for (const l of plan.extraLines) {
    const out = Math.sign(l.extra.offset - l.extra.base);
    for (let s = Math.max(l.from, h.cs + 3); s < Math.min(l.to, h.ce); s += 6) occ.mark(s, l.offsetAt(s) + out * 1.4, 7, 11, 2);
  }

  const p = {};
  const trackman = (r, s, lat, faceDir, anim = ANIM.stand, extra = {}, load = 0) => {
    const pos = h.placeExt(s, lat);
    const person = { ...randomPerson(r, 'man'), top: ORANGE[Math.floor(r() * 3)], bottom: r() < 0.6 ? '#2b3550' : '#4a4038', headLoad: load, bag: 0 };
    people.push({ x: pos.x, y: T.groundY(s, lat), z: pos.z, yaw: h.personYaw(faceDir[0], faceDir[1]), person, anim, phase: r(), ...extra });
    return pos;
  };

  for (const it of items) {
    if (it.kind === 'cabin') {
      build(it.s, it.lat, cabin);
      occ.mark(it.s, it.lat, 10, 7.5, 2);
    } else if (it.kind === 'tss') {
      build(it.s, it.lat, substation);
      occ.mark(it.s, it.lat + it.side * 13, 38, 28, 2);
    } else if (it.kind === 'sp') {
      if (!occFree(it.s, it.lat + it.side * 5, 15, 11)) continue;
      build(it.s, it.lat, sectioningPost);
      occ.mark(it.s, it.lat + it.side * 5, 15, 11, 2);
    } else if (it.kind === 'gang') {
      // a gang of trackmen in orange on the cess with their tools
      const { s, lat0, left } = it;
      const out = left ? 1 : -1;
      const r = seededRandom(it.seed);
      route.sample(s, p);
      const toTrack = [-p.lx * out, -p.lz * out];
      const along = [Math.cos(p.heading), Math.sin(p.heading)];
      const n = 4 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const ss = s + k * (2.2 + r() * 1.6);
        const ll = lat0 + out * r() * 1.3;
        if (k === n - 1 && r() < 0.8) {
          // carrying a basket of ballast along the cess
          trackman(r, ss, lat0 + out * 1.6, r() < 0.5 ? along : [-along[0], -along[1]], ANIM.walk, { speed: 0.7 + r() * 0.2, range: 10 + r() * 8 }, 1);
        } else trackman(r, ss, ll, toTrack);
      }
      for (let k = 0; k < 4; k++) {
        const kit = at(s + r() * n * 3, lat0 + out * (0.4 + r() * 1.2), 0, (r() - 0.5) * 0.8);
        if (k === 0) {
          kit.rod(-0.6, 0.03, 0, 0.45, 0.03, 0, 0.035, '#7a5a3a'); // shovel
          kit.box(0.45, 0.75, 0.01, 0.05, -0.13, 0.13, '#5c5f62');
        } else if (k === 1) kit.rod(-0.8, 0.03, 0, 0.8, 0.03, 0.05, 0.03, '#3b3d40'); // crowbar
        else if (k === 2) {
          kit.rod(-0.45, 0.03, 0, 0.45, 0.03, 0, 0.032, '#7a5a3a'); // pickaxe
          kit.box(0.4, 0.48, 0.0, 0.07, -0.32, 0.32, '#4a4c4f');
        } else kit.box(-0.35, 0.35, 0, 0.32, -0.2, 0.2, '#2f5d9b'); // tool box
      }
      occ.mark(s + n * 1.5, lat0 + out * 0.8, n * 3 + 4, 3, 2);
    } else if (it.kind === 'lookout') {
      // faces the oncoming trains, a flag in each hand (red in the right, green in the left)
      const lat = it.lat0 + (it.left ? 0.6 : -0.6);
      const r = seededRandom(it.seed);
      route.sample(it.s, p);
      const dir = it.left ? -1 : 1;
      const away = [Math.cos(p.heading) * dir, Math.sin(p.heading) * dir];
      const pos = trackman(r, it.s, lat, away);
      h.kit.place(pos.x, T.groundY(it.s, lat), pos.z, h.personYaw(away[0], away[1]));
      for (const [z, col] of [[0.27, '#d4231c'], [-0.27, '#2f9a3a']]) {
        h.kit.rod(0.02, 0.86, z, 0.06, 1.75, z * 1.15, 0.012, '#6b4a2a'); // stick
        h.kit.box(0.06, 0.4, 1.47, 1.73, z * 1.15 - 0.006, z * 1.15 + 0.006, col); // flag
      }
      occ.mark(it.s, lat, 1.5, 1.5, 2);
    }
  }
}

/** One cell's loose lineside items: call after houses, trees and bushes are placed. */
export function scatterLineside(h, plan) {
  const { occ, cs, ce } = h;
  const { T, L, stations, double, density, placement, yards, outerLat, nearYard, groundFits, routeId } = plan;
  const { townAt, overTunnelOrBridge, onRoad } = placement;
  const { build, at, occFree, items } = tools(h, plan);
  const c = h.cellIndex;
  const villages = plan.routeDef.scenery?.villages ?? [];
  const leftLat = 5.4; // beyond the up-side OHE masts (3.6 m)
  const rightLat = (double ? DOWN : 0) - 5.4;
  const sides = [leftLat, rightLat];

  const free = (s, lat, w, d) => {
    if (overTunnelOrBridge(s) || stations.some((st) => s > st.platformStart - 80 && s < st.platformEnd + 80)) return false;
    return !nearYard(s, lat, 6) && occFree(s, lat, w, d) && groundFits(s, lat, w, d, 0.25);
  };

  for (const it of items) {
    if (it.kind === 'drain') {
      const s = clampTo(it.s, c, 5.05);
      if (h.occ.at(it.s, it.lat) >= 2) continue;
      const kit = at(s, it.lat);
      kit.box(-5.05, 5.05, -0.1, 0.16, -0.62, -0.47, '#9b968c'); // kerbs
      kit.box(-5.05, 5.05, -0.1, 0.16, 0.47, 0.62, '#9b968c');
      kit.box(-5.05, 5.05, -0.1, 0.05, -0.47, 0.47, it.dark ? '#3c4232' : '#353b2d', { faces: 'Y' }); // water
      occ.mark(s, it.lat, 10, 1.4, 2);
      continue;
    }
    if (it.kind === 'relay') {
      // relay location box beside a signal, on the side away from the track
      const lat = it.sig.lat + (Math.sign(it.sig.lat) || 1) * 0.9;
      const s = clampTo(it.s, c, 0.5);
      if (!free(s, lat, 1, 1)) continue;
      const kit = at(s, lat);
      kit.box(-0.4, 0.4, 0, 0.15, -0.32, 0.32, '#8d8a82');
      kit.box(-0.32, 0.32, 0.15, 1.35, -0.24, 0.24, '#a7adb2');
      kit.box(-0.36, 0.36, 1.35, 1.42, -0.28, 0.28, '#8e949a');
      occ.mark(s, lat, 1, 1, 2);
      continue;
    }
    if (it.seed === undefined) continue;
    const r = seededRandom(it.seed);
    if (it.kind === 'rails') {
      // spare 13 m rails in two layers on timber blocks
      const s = clampTo(it.s, c, 7);
      const lat = sides[Math.floor(r() * 2)] + (r() - 0.5) * 0.6;
      if (!free(s, lat, 14, 1.2)) continue;
      const kit = at(s, lat);
      for (const bx of [-5.5, 0, 5.5]) kit.box(bx - 0.12, bx + 0.12, 0, 0.12, -0.5, 0.5, '#5b4532');
      const n = 3 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const layer = k < 3 ? 0 : 1;
        const z = -0.36 + (layer ? k - 3 + 0.5 : k) * 0.32;
        const y = 0.12 + layer * 0.16;
        kit.box(-6.5, 6.5, y, y + 0.156, z - 0.07, z + 0.07, r() < 0.5 ? '#6b4a36' : '#5e4636');
      }
      occ.mark(s, lat, 14, 1.4, 2);
    } else if (it.kind === 'sleepers') {
      const s = clampTo(it.s, c, 1.5);
      const l0 = sides[Math.floor(r() * 2)];
      const lat = l0 + (l0 > 0 ? 1.2 : -1.2);
      if (!free(s, lat, 3, 3)) continue;
      const kit = at(s, lat);
      const cols = 4 + Math.floor(r() * 3);
      const rows = 3 + Math.floor(r() * 3);
      for (let y = 0; y < rows; y++) {
        for (let k = 0; k < cols; k++) {
          const x = (k - (cols - 1) / 2) * 0.3;
          kit.box(x - 0.13, x + 0.13, y * 0.21, y * 0.21 + 0.2, -1.375, 1.375, y % 2 ? '#a29d93' : '#9a958b');
        }
      }
      occ.mark(s, lat, cols * 0.3 + 0.4, 3, 2);
    } else if (it.kind === 'ballast') {
      const len = 5 + r() * 6;
      const s = clampTo(it.s, c, len / 2);
      const l0 = sides[Math.floor(r() * 2)];
      const lat = l0 + (l0 > 0 ? 0.8 : -0.8);
      if (!free(s, lat, len, 2.8)) continue;
      at(s, lat).hip(-len / 2, len / 2, 0, 1.0 + r() * 0.5, -1.3, 1.3, r() < 0.5 ? '#5f5b56' : '#56534f');
      occ.mark(s, lat, len, 2.8, 2);
    } else if (it.kind === 'hut') {
      // trackman's hut: brick walls, a tin roof, a door towards the line
      const left = r() < 0.5;
      const s = clampTo(it.s, c, 2);
      const lat = left ? 10 + r() * 3 : rightLat - 4.5 - r() * 3;
      if (!free(s, lat, 3.4, 3)) continue;
      const kit = at(s, lat);
      kit.sub(0, 0, 0, left ? Math.PI : 0, 0, 0, () => {
        kit.box(-1.5, 1.5, 0, 0.25, -1.3, 1.3, '#8d8a82');
        kit.box(-1.4, 1.4, 0.25, 2.5, -1.2, 1.2, '#b05a3c', { tile: TILE.BRICK, tw: 2 });
        kit.box(-0.4, 0.4, 0.25, 2.1, -1.24, -1.2, '#3f3a36');
        kit.slope(-1.6, 1.6, -1.45, 2.75, 1.45, 2.45, '#8f969b', TILE.TIN, 1.2);
      });
      occ.mark(s, lat, 3.6, 3.2, 2);
    } else if (it.kind === 'hoarding') {
      // set back at least its height + 3 m from the track centre (clearance quoted after the Guindy accident,
      // see the web's docs/WORLD_AND_FLEET_PLAN.md); generic artwork only
      const s = clampTo(it.s, c, 4);
      if (townAt(s) <= 0 || stations.some((st) => s > st.platformStart - 60 && s < st.platformEnd + 60)) continue;
      const side0 = r() < 0.5 ? 1 : -1;
      const hgt = 6.5 + r() * 2;
      const ad = Math.floor(r() * AD_COUNT);
      const far = r() * 6;
      for (const [side, extra] of [[side0, far], [side0, far + 5], [-side0, far], [-side0, far + 5]]) {
        const lat = outerLat(s, side) + side * (hgt + 4 + extra);
        if (!occFree(s, lat, 7.5, 2.5) || !groundFits(s, lat, 7.5, 2.5, 1.2)) continue;
        // turned ~35° so the face looks towards the trains approaching on that side
        build(s, lat, (k) => k.sub(0, 0, 0, 0.6 * (lat > 0 ? -1 : 1), 0, 0, () => hoarding(k, ad, hgt)));
        occ.mark(s, lat, 7.5, 2.5, 2);
        break;
      }
    } else if (it.kind === 'culvert') {
      // a pipe culvert under the line where it runs on a bank over 0.6 m high: first spot that fits from here on
      const toeOf = (s, side) => {
        const base = side > 0 || !double ? 0 : DOWN;
        const yTrack = T.groundY(s, base + side * 3.5);
        for (let d = 4; d < 30; d += 0.5) {
          const lat = base + side * d;
          if (yTrack - T.groundY(s, lat) < 0.6) continue;
          if (Math.abs(T.groundY(s, lat + side * 1.5) - T.groundY(s, lat)) < 0.12) return lat + side * 0.6;
        }
        return null;
      };
      for (let s = clampTo(it.s, c, 4); s < ce - 5; s += 50) {
        if (overTunnelOrBridge(s - 20) || overTunnelOrBridge(s + 20) || stations.some((st) => s > st.platformStart - 150 && s < st.platformEnd + 150)) continue;
        const toes = [toeOf(s, 1), toeOf(s, -1)];
        if (toes.includes(null)) continue;
        if (!toes.every((lat) => occFree(s, lat + Math.sign(lat) * 2, 4, 5) && groundFits(s, lat + Math.sign(lat) * 2, 4, 5, 0.6))) continue;
        for (const lat of toes) {
          build(s, lat, headwall);
          occ.mark(s, lat + Math.sign(lat) * 2.5, 4, 6, 2);
        }
        break;
      }
    } else if (it.kind === 'heap') {
      // a low mound of refuse with bags and scraps pressed into it
      const s = clampTo(it.s, c, 4);
      const village = villages.some((v) => Math.abs(v - s) < 300);
      if (!(townAt(s) > 0 || (village && r() < 0.35))) continue;
      const right = double ? DOWN : 0;
      const [track, out] = r() < 0.5 ? [0, 1] : [right, -1];
      const lat = track + out * (6.5 + r() * 7);
      const w = 2.8 + r() * 2.8;
      const d = 2 + r() * 1.8;
      const hh = 0.5 + r() * 0.45;
      if (stations.some((st) => s > st.platformStart - 40 && s < st.platformEnd + 40) || nearYard(s, lat, 2.6 + d / 2)) continue;
      if (!occFree(s, lat, w, d) || !groundFits(s, lat, w, d, 0.3)) continue;
      const kit = at(s, lat, 0, (r() - 0.5) * 0.6);
      kit.hip(-w / 2, w / 2, 0, hh, -d / 2, d / 2, r() < 0.5 ? '#4b4136' : '#56493b');
      const ox = (r() - 0.5) * w * 0.5;
      const oz = (r() - 0.5) * d * 0.4;
      kit.hip(ox - w * 0.3, ox + w * 0.3, 0, hh * 0.75, oz - d * 0.3, oz + d * 0.3, '#3f372e');
      const inset = Math.min(w / 2 - 0.01, d / 2);
      for (let k = 18 + Math.floor(r() * 12); k > 0; k--) {
        const x = (r() - 0.5) * w * 0.85;
        const z = (r() - 0.5) * d * 0.85;
        const q = 0.1 + r() * 0.16;
        const y = hh * Math.max(0, Math.min(1 - Math.abs(z) / (d / 2), (w / 2 - Math.abs(x)) / inset));
        kit.hip(x - q, x + q, y - 0.05, y + q * 0.55, z - q * 0.8, z + q * 0.8, BITS[Math.floor(r() * BITS.length)]);
      }
      occ.mark(s, lat, w + 0.5, d + 0.5, 2);
    }
  }

  // ---- litter: bags, bottles and paper along the cess in towns and on station approaches
  {
    const r = seededRandom(hashSeed(routeId, 'lineside-litter', c));
    const approach = (s) => stations.some((st) => (s > st.platformStart - 250 && s < st.platformStart - 40) || (s > st.platformEnd + 40 && s < st.platformEnd + 250));
    const cess = double ? [[0, 1], [DOWN, -1]] : [[0, 1], [0, -1]];
    for (let s = Math.max(20, cs + 1); s < Math.min(L - 20, ce - 7); s += 5) {
      const near = approach(s);
      const dense = near ? 0.95 : townAt(s) > 0 ? 0.6 : 0;
      if (!dense) continue;
      for (const [track, out] of cess) {
        if (r() > dense) continue;
        const n = 2 + Math.floor(r() * (near ? 6 : 3));
        for (let k = 0; k < n; k++) {
          const ss = s + r() * 5;
          const lat = track + out * (2.9 + r() * 3);
          if (overTunnelOrBridge(ss) || stations.some((st) => ss > st.platformStart - 40 && ss < st.platformEnd + 40)) continue;
          if (nearYard(ss, lat, 2.6) || onRoad(ss, lat, 0.5, 0.3) || T.underwater(ss, lat) || occ.at(ss, lat) >= 2) continue;
          const kit = at(ss, lat, 0.02, r() * Math.PI * 2);
          const a = 0.12 + r() * 0.22;
          const b = 0.09 + r() * 0.15;
          const lift = r() * 0.05;
          const col = BITS[Math.floor(r() * BITS.length)];
          kit.tri(-a, 0, -b, a, 0, -b * 0.4, 0, lift, b, col);
          kit.tri(-a, 0, -b, 0, lift, b, a, 0, -b * 0.4, col);
        }
      }
    }
  }

  // ---- verge grass on the cess, densest at the ballast toe, and weeds rooted in the ballast shoulder.
  // Where the preset also draws the 3D grass round the camera (denseGrass), fewer of these are needed.
  {
    const r = seededRandom(hashSeed(routeId, 'lineside-verge', c));
    const cols = VERGE[plan.biomeKey] ?? ['#9aad5e', '#aab466', '#8ea456', '#bcb874', '#c8bc82'];
    const share = (plan.denseGrass ? 0.35 : 0.85) * density;
    const toes = [{ toe: 3.0, out: 1 }, { toe: (double ? DOWN : 0) - 3.0, out: -1 }];
    for (let s = Math.max(-50, cs + 1.6); s < Math.min(L + 50, ce - 1.6); s += 0.8) {
      if (overTunnelOrBridge(s) || stations.some((st) => s > st.platformStart - 60 && s < st.platformEnd + 60)) continue;
      const near = yards.filter((l) => s > l.from - 5 && s < l.to + 5);
      const ok = (lat) => !near.some((l) => Math.abs(lat - l.offsetAt(s)) < 3.6) && !onRoad(s, lat, 1, 0.5) && !T.underwater(s, lat) && occ.at(s, lat) < 2;
      for (const t of toes) {
        const out = t.out;
        let toe = t.toe;
        // beyond an extra line, where there is one
        for (const l of near) if (l.extra && Math.sign(l.extra.offset - l.extra.base) === out) toe = out > 0 ? Math.max(toe, l.offsetAt(s) + 3.0) : Math.min(toe, l.offsetAt(s) - 3.0);
        if (r() < share) {
          const d = 0.25 + Math.pow(r(), 1.4) * 6;
          const lat = toe + out * d;
          if (ok(lat)) {
            if (d > 2 && r() < 0.07) PLANTS.grass(at(s, lat, 0, r() * 6.28), r, 0.6 + r() * 0.5, cols[0]);
            else {
              const n = 1 + Math.floor(r() * 2);
              for (let k = 0; k < n; k++) PLANTS.verge(at(s + (r() - 0.5) * 0.6, lat + (r() - 0.5) * 0.6, 0, r() * 6.28), r, 0.8 + r() * 0.7, cols);
            }
          }
        }
        if (r() < 0.1 * density) {
          const up = 0.1 + r() * 0.8; // metres in from the toe, up the ballast slope
          const lat = toe - out * up;
          if (ok(lat)) PLANTS.verge(at(s, lat, (up / 1.15) * TRACK.ballastTop - 0.02, r() * 6.28), r, 0.55 + r() * 0.4, cols);
        }
      }
    }
  }
}
