// Foot-over-bridges of the Realistic stations (docs/STATIONS_ROUND3_PLAN.md step 1).
//
// Three looks, after photographs (reference only, listed in docs/ASSET_CREDITS.md):
//   'panel'  New Delhi and the north: blue steel, coloured lower panels, light blue sheet roof
//   'truss'  Mumbai, the west and the east: grey through-truss, dark sheet roof
//   'girder' Chennai and the south: plate girders with stiffeners, pale steel, green sheet roof
// Which city gets which look away from the photographed places is a game assumption.
//
// Everything goes into the station's own ModelBuilder groups ('body' and 'roof'), so it adds no draw calls.
// Frame: x along the track, z to the right, y up (station-local). The deck runs along z.
import * as THREE from 'three';
import { STATION_STYLES } from '../routes/stationLayouts.js';

const RISER = 0.165;
const TREAD = 0.28;
const LANDING = 1.5;
const BAY = 3; // m between deck posts, cross-beams and roof frames
const EAVES = 2.7; // m, walking level to the roof edge
const HALF_LOOK = 1.35; // rail height of an open (unroofed) bridge

const LOOKS = {
  panel: { steel: '#2f6d9c', chord: '#2a628d', rail: '#8b9499', roof: '#86b4cf', stairRoof: '#86b4cf', deck: '#b9b4a9', panels: ['#cf9b3a', '#d8c9a2'] },
  truss: { steel: '#a7aeb3', chord: '#969ea4', rail: '#b9bfc3', roof: '#5a6268', stairRoof: '#4f86b0', deck: '#a9a69e' },
  girder: { steel: '#bfc5c8', chord: '#8fa3a5', rail: '#c8cdd0', roof: '#5f938d', stairRoof: '#5f938d', deck: '#aeaaa1' },
};
const LOOK_OF_STYLE = { delhi: 'panel', agra: 'panel', chennai: 'girder', coastal: 'girder', konkan: 'truss', stone: 'truss', bengal: 'truss', odisha: 'girder', gujarat: 'truss', deccan: 'girder' };

/** Which of the three looks a station's bridge has (by its regional building style). */
export function fobLook(style) {
  const id = Object.keys(STATION_STYLES).find((k) => STATION_STYLES[k].building === style.building);
  return LOOK_OF_STYLE[id] ?? 'truss';
}

/** Length along the platform of a stair climbing `rise` metres (two flights and a landing). */
export function fobStairRun(rise) {
  return Math.round(rise / RISER) * TREAD + LANDING;
}

/** The parts of [a, b] outside the `gaps` ([from, to] pairs). */
export function outside(a, b, gaps) {
  let parts = [[a, b]];
  for (const [g0, g1] of gaps) {
    parts = parts.flatMap(([p, q]) => (g1 <= p || g0 >= q ? [[p, q]] : [[p, Math.max(p, g0)], [Math.min(q, g1), q]])).filter(([p, q]) => q - p > 0.05);
  }
  return parts;
}

/** Ribbed steel sheet from p0 to p1 (ribs across the run), `across` = unit vector over its width. */
function sheet(b, p0, p1, across, width, color) {
  const from = new THREE.Vector3(...p0);
  const x = new THREE.Vector3(...p1).sub(from);
  const len = x.length();
  x.divideScalar(len);
  const z = new THREE.Vector3(...across).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  const flip = y.y < 0; // ribs always stand up
  if (flip) {
    z.negate();
    y.negate();
  }
  const n = Math.max(1, Math.round(len / 0.5));
  const d = len / n;
  const pts = [[0, 0]];
  for (let i = 0; i < n; i++) pts.push([(i + 0.55) * d, 0], [(i + 0.63) * d, 0.04], [(i + 0.87) * d, 0.04], [(i + 0.95) * d, 0]);
  pts.push([len, 0], [len, -0.03], [0, -0.03]);
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v))), { depth: width, bevelEnabled: false });
  geo.translate(0, 0, -width / 2);
  b.add(geo, { color, mat: 'roof', matrix: new THREE.Matrix4().makeBasis(x, y, z).setPosition(from) });
}

/** A braced four-leg tower (`deep` > 0) or a two-leg bent under the deck. */
function tower(b, x, z, halfX, deep, y0, y1, col) {
  const zs = deep ? [z - deep, z + deep] : [z];
  for (const lz of zs) {
    for (const s of [-1, 1]) {
      b.box([x + s * halfX - 0.13, x + s * halfX + 0.13], [y0, y1], [lz - 0.13, lz + 0.13], col);
      b.box([x + s * halfX - 0.32, x + s * halfX + 0.32], [y0, y0 + 0.35], [lz - 0.32, lz + 0.32], '#c3beb2'); // footing
    }
    b.box([x - halfX - 0.3, x + halfX + 0.3], [y1 - 0.28, y1], [lz - 0.12, lz + 0.12], col); // cap beam
  }
  const levels = [y0 + 2.6, y0 + 4.9, y1 - 0.4]; // the first brace is above head height
  for (let i = 0; i < levels.length; i++) {
    const y = levels[i];
    if (y > y1 - 0.3) break;
    for (const lz of zs) b.box([x - halfX, x + halfX], [y - 0.06, y + 0.06], [lz - 0.05, lz + 0.05], col);
    if (deep) for (const s of [-1, 1]) b.box([x + s * halfX - 0.05, x + s * halfX + 0.05], [y - 0.06, y + 0.06], [zs[0], zs[1]], col);
    const up = levels[i + 1];
    if (!up || up > y1) continue;
    for (const lz of zs) {
      b.beam([x - halfX, y, lz], [x, up, lz], 0.07, 0.09, col); // K-bracing, as on the photographed towers
      b.beam([x + halfX, y, lz], [x, up, lz], 0.07, 0.09, col);
    }
  }
}

/**
 * One stair: concrete steps on steel stringers with a landing half way, three-bar railings and (if `roof`) its own sheet roof.
 * It climbs from (foot, y0) to (foot ± run, y1); `dir` +1 = climbs towards +x.
 */
function stair(b, { foot, dir, z0, z1, y0, y1, roof, look }) {
  const n = Math.round((y1 - y0) / RISER);
  const r = (y1 - y0) / n;
  const n1 = Math.floor(n / 2);
  const run = n * TREAD + LANDING;
  const X = (u) => foot + dir * u;
  const steps = [];
  let u = 0;
  let y = y0;
  for (let i = 0; i < n; i++) {
    steps.push([X(u), y]);
    y += r;
    steps.push([X(u), y]);
    u += TREAD + (i === n1 - 1 ? LANDING : 0);
  }
  const u1 = n1 * TREAD;
  const yL = y0 + n1 * r;
  steps.push([X(run), y1], [X(run), y1 - 0.4], [X(u1 + LANDING), yL - 0.22], [X(u1), yL - 0.22], [X(0.45), y0]);
  b.prism(steps, z0, z1, '#cbc6bb');
  const path = [[0, y0], [u1, yL], [u1 + LANDING, yL], [run, y1]]; // the line of the step noses
  const at = (uu) => {
    for (let i = 1; i < path.length; i++) if (uu <= path[i][0]) return path[i - 1][1] + ((path[i][1] - path[i - 1][1]) * (uu - path[i - 1][0])) / (path[i][0] - path[i - 1][0]);
    return y1;
  };
  for (const z of [z0 + 0.06, z1 - 0.06]) {
    for (let i = 1; i < path.length; i++) {
      const [ua, ya] = path[i - 1];
      const [ub, yb] = path[i];
      b.beam([X(ua), ya - 0.3, z], [X(ub), yb - 0.3, z], 0.1, 0.34, look.steel); // stringer
      for (const [h, t] of [[0.36, 0.035], [0.68, 0.035], [1.02, 0.06]]) b.beam([X(ua), ya + h, z], [X(ub), yb + h, z], t, t, look.rail);
    }
    const m = Math.round(run / 1.4);
    for (let i = 0; i <= m; i++) {
      const uu = 0.1 + ((run - 0.2) * i) / m;
      b.box([X(uu) - 0.025, X(uu) + 0.025], [at(uu) - 0.1, at(uu) + 1.02], [z - 0.025, z + 0.025], look.rail);
    }
    if (!roof) continue;
    const k = Math.round(run / 2.9);
    for (let i = 0; i <= k; i++) {
      const uu = 0.25 + ((run - 0.5) * i) / k;
      b.box([X(uu) - 0.055, X(uu) + 0.055], [at(uu) - 0.1, at(uu) + 2.52], [z - 0.055, z + 0.055], look.steel);
      if (z < (z0 + z1) / 2) b.box([X(uu) - 0.05, X(uu) + 0.05], [at(uu) + 2.42, at(uu) + 2.52], [z0, z1], look.steel);
    }
  }
  // trestle under the landing
  const xl = X(u1 + LANDING / 2);
  for (const z of [z0 + 0.12, z1 - 0.12]) {
    b.box([xl - 0.1, xl + 0.1], [y0, yL - 0.2], [z - 0.1, z + 0.1], look.steel);
    b.box([xl - 0.25, xl + 0.25], [y0, y0 + 0.25], [z - 0.25, z + 0.25], '#c3beb2');
  }
  b.box([xl - 0.1, xl + 0.1], [yL - 0.42, yL - 0.2], [z0, z1], look.steel);
  if (roof) {
    const s1 = (path[1][1] - path[0][1]) / u1;
    const line = [[-0.7, y0 - 0.7 * s1], ...path.slice(1, 3), [run - 0.1, y1]];
    for (let i = 1; i < line.length; i++) {
      sheet(b, [X(line[i - 1][0]), line[i - 1][1] + 2.56, (z0 + z1) / 2], [X(line[i][0]), line[i][1] + 2.56, (z0 + z1) / 2], [0, 0, 1], z1 - z0 + 0.7, look.stairRoof);
    }
  }
}

/**
 * A whole bridge. `deckY` = walking level; `towers` [{ z, deep, y0 }]; `stairs` [{ side: ±1 (which edge of the deck), z0, z1, y0 }]
 * → { blocks: [x0, x1, z0, z1] floor areas people must keep clear of }
 */
export function buildStationFob(b, { x, width, deckY, z0, z1, covered, look: lookId, towers, stairs, lights }) {
  const look = LOOKS[lookId];
  const hw = width / 2;
  const top = deckY + (covered ? EAVES : HALF_LOOK);
  const mid = (z0 + z1) / 2;
  const blocks = [];
  // deck slab, cross-beams under it, the two main girders / bottom chords
  b.box([x - hw, x + hw], [deckY - 0.15, deckY], [z0, z1], look.deck);
  const nb = Math.max(1, Math.round((z1 - z0) / BAY));
  const bay = (z1 - z0) / nb;
  for (let i = 0; i <= nb; i++) {
    const z = z0 + bay * i;
    b.box([x - hw, x + hw], [deckY - 0.36, deckY - 0.15], [z - 0.07, z + 0.07], look.chord);
  }
  const deepGirder = lookId !== 'truss';
  for (const side of [-1, 1]) {
    const xs = x + side * hw;
    const X = (a, c) => (side > 0 ? [xs + a, xs + c] : [xs - c, xs - a]);
    const gaps = stairs.filter((s) => s.side === side).map((s) => [s.z0, s.z1]);
    const open = (z, m = 0) => gaps.some(([a, c]) => z > a - m && z < c + m);
    const runs = outside(z0, z1, gaps);
    // main girder: a plate girder with stiffeners, or a truss's bottom chord
    b.box(X(-0.02, 0.1), [deckY - 0.42, deckY + 0.02], [z0, z1], look.chord);
    b.box(X(-0.05, 0.2), [deckY - 0.45, deckY - 0.38], [z0, z1], look.chord);
    for (const [a, c] of runs) {
      if (deepGirder) {
        b.box(X(-0.02, 0.1), [deckY, deckY + 0.42], [a, c], look.chord);
        b.box(X(-0.05, 0.2), [deckY + 0.42, deckY + 0.5], [a, c], look.chord);
      } else b.box(X(-0.02, 0.12), [deckY, deckY + 0.12], [a, c], look.chord);
      // railing bars
      const bars = lookId === 'panel' ? [1.2, 1.5, 1.8, 2.1] : [0.6, 0.85, 1.1, 1.35];
      for (const h of bars) if (deckY + h < top - 0.05) b.box(X(0, 0.05), [deckY + h - 0.022, deckY + h + 0.022], [a, c], look.rail);
      if (covered || lookId !== 'panel') b.box(X(-0.04, 0.12), [top - 0.14, top], [a, c], look.chord);
    }
    for (const [a, c] of gaps) if (covered) b.box(X(-0.04, 0.12), [top - 0.14, top], [a, c], look.chord); // lintel over a stair head
    // posts, diagonals, panels
    for (let i = 0; i <= nb; i++) {
      const z = z0 + bay * i;
      if (!open(z, 0.15)) b.box(X(-0.05, 0.11), [deckY - 0.42, top], [z - 0.07, z + 0.07], look.steel);
      if (i === nb) break;
      const za = z;
      const zb = z + bay;
      if (deepGirder) for (const f of [0.33, 0.67]) b.box(X(0.1, 0.18), [deckY - 0.38, deckY + (open(za + bay * f) ? 0 : 0.42)], [za + bay * f - 0.025, za + bay * f + 0.025], look.chord);
      if (gaps.some(([a, c]) => zb > a - 0.1 && za < c + 0.1)) continue;
      if (lookId === 'truss') {
        const down = (za + zb) / 2 < mid;
        const xb = xs + side * 0.05;
        b.beam([xb, down ? top - 0.1 : deckY + 0.05, za], [xb, down ? deckY + 0.05 : top - 0.1, zb], 0.09, 0.11, look.steel);
        b.box(X(0, 0.07), [deckY, top - 0.1], [(za + zb) / 2 - 0.035, (za + zb) / 2 + 0.035], look.steel);
      } else if (lookId === 'panel') {
        b.box(X(0.01, 0.06), [deckY + 0.5, deckY + 1.12], [za + 0.12, zb - 0.12], look.panels[i % 5 === 2 ? 1 : 0]);
        b.box(X(0, 0.06), [deckY + 1.12, top - 0.1], [(za + zb) / 2 - 0.03, (za + zb) / 2 + 0.03], look.steel);
      }
    }
    for (const g of gaps) for (const z of g) b.box(X(-0.06, 0.12), [deckY - 0.42, top], [z - 0.08, z + 0.08], look.steel);
  }
  // closed ends
  for (const z of [z0, z1]) {
    for (const h of [0.12, 0.45, 0.8, 1.15]) b.box([x - hw, x + hw], [deckY + h - 0.03, deckY + h + 0.03], [z - 0.03, z + 0.03], look.rail);
    for (const f of [-0.33, 0, 0.33]) b.box([x + f * width - 0.03, x + f * width + 0.03], [deckY, deckY + 1.15], [z - 0.03, z + 0.03], look.rail);
  }
  // low pitched sheet roof on light frames
  if (covered) {
    const ridge = top + 0.24 + hw * 0.16;
    const over = 0.45;
    const eaveY = top + 0.1;
    for (let i = 0; i <= nb; i++) {
      const z = z0 + bay * i;
      for (const s of [-1, 1]) b.beam([x + s * hw, top - 0.03, z], [x, ridge - 0.12, z], 0.06, 0.1, look.steel);
      b.box([x - hw, x + hw], [top - 0.1, top - 0.02], [z - 0.04, z + 0.04], look.steel);
      if (i < nb && i % 2 === 0) {
        const zl = z + bay / 2;
        b.box([x - 0.05, x + 0.05], [top - 0.16, top - 0.1], [zl - 0.6, zl + 0.6], '#f4f1e6', { mat: 'lamp' });
        b.box([x - 0.02, x + 0.02], [top - 0.1, ridge - 0.1], [zl - 0.02, zl + 0.02], look.steel);
        lights?.posts.push({ x, y: top - 0.2, z: zl, small: true });
      }
    }
    for (const s of [-1, 1]) {
      const ex = hw + over;
      const drop = ((ridge - eaveY) * ex) / hw;
      const L = Math.hypot(ex, drop);
      const cx = x + (s * ex) / 2;
      const cy = ridge - drop / 2;
      sheet(b, [cx, cy, z0 - 0.4], [cx, cy, z1 + 0.4], [(s * ex) / L, -drop / L, 0], L, look.roof);
    }
    b.box([x - 0.16, x + 0.16], [ridge + 0.01, ridge + 0.06], [z0 - 0.4, z1 + 0.4], look.roof, { mat: 'roof' }); // ridge cap
  }
  for (const t of towers) {
    const halfX = t.deep ? hw - 0.35 : hw - 0.6;
    tower(b, x, t.z, halfX, t.deep ?? 0, t.y0, deckY - 0.45, look.steel);
    const d = (t.deep ?? 0) + 0.35;
    if (t.block !== false) blocks.push([x - hw, x + hw, t.z - d, t.z + d]);
  }
  for (const s of stairs) {
    const run = fobStairRun(deckY - s.y0);
    const foot = x + s.side * (hw + run);
    stair(b, { foot, dir: -s.side, z0: s.z0, z1: s.z1, y0: s.y0, y1: deckY, roof: covered, look });
    if (s.block !== false) blocks.push([Math.min(foot, x + s.side * hw) - 0.3, Math.max(foot, x + s.side * hw) + 0.3, s.z0, s.z1]);
  }
  return { blocks };
}
