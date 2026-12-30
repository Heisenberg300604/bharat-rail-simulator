// Bridges and tunnels.
//  • Tunnels: an arched bore swept along the line (one merged mesh for every
//    tunnel on the route) and masonry portals whose headwall fills the gap
//    between the arch and the hillside above it.
//  • Bridges: concrete deck + parapets swept along the line, piers placed
//    per span down to the ground or sea bed (instanced), steel through-truss
//    spans (one instanced unit truss), the lift-span towers of the Pamban
//    bridge, the old bridge alongside and the road bridge beyond.
// Every route's structures cost ~8 draw calls in total (each bridge deck is its
// own mesh, so only decks in view are drawn).
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { ROUTE } from '../../config/gameConfig.js';
import { mainLine } from '../../world/trackLayout.js';
import { terrain } from '../../world/terrain.js';
import { buildRibbonGeometry, mergeGeometries } from '../../world/geometry.js';
import { ModelBuilder } from '../../world/modelBuilder.js';
import ChunkedInstances from '../../world/ChunkedInstances.jsx';
import { useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { makeNoiseTexture } from '../../world/textures.js';

const DECK_DEPTH = { girder: 2.6, viaduct: 2.4, sea: 1.8, truss: 1.4 };

/** Lateral extent [lo, hi] of the deck for the route's tracks. */
function deckLats(double) {
  return double ? [-5.3 - 3.4, 3.4] : [-3.4, 3.4];
}

function boreProfile(bore) {
  const { c, hw, wall, crown } = bore;
  const pts = [[c + hw, -0.1], [c + hw, wall]];
  for (let k = 1; k < 12; k++) {
    const a = (k / 12) * Math.PI;
    pts.push([c + hw * Math.cos(a), wall + (crown - wall) * Math.sin(a)]);
  }
  pts.push([c - hw, wall], [c - hw, -0.1]);
  return pts;
}

/** A line that follows the track in plan but at a height given by fn(s). */
function heightLine(fn, lateralShift = 0) {
  return {
    length: mainLine.length,
    sample(s, out = {}) {
      mainLine.sample(s, out);
      out.x += out.lx * lateralShift;
      out.z += out.lz * lateralShift;
      out.y = fn(s);
      return out;
    },
  };
}

function buildTunnels() {
  const T = terrain;
  const bore = T.bore;
  const tubes = [];
  const floors = [];
  const portals = new ModelBuilder();
  const p = {};
  for (const tn of ROUTE.tunnels) {
    tubes.push(buildRibbonGeometry(mainLine, boreProfile(bore), { from: tn.from - 0.4, to: tn.to + 0.4, step: 4, uvScale: 6 }));
    floors.push(buildRibbonGeometry(mainLine, [[bore.c + bore.hw, -0.03], [bore.c - bore.hw, -0.03]], { from: tn.from - 0.8, to: tn.to + 0.8, step: 6 }));
    // portal headwalls: vertical slices from the arch (or the ground) up to the hillside
    for (const [s, dir] of [
      [tn.from, -1],
      [tn.to, 1],
    ]) {
      mainLine.sample(s, p);
      const m = new THREE.Matrix4().makeRotationY(-p.heading).setPosition(p.x, p.y, p.z);
      const x0 = dir < 0 ? -1.4 : 0;
      const x1 = dir < 0 ? 0 : 1.4;
      const lo = bore.c - bore.hw - 1.4;
      const hi = bore.c + bore.hw + 1.4;
      const N = 18;
      let topMax = 0;
      for (let k = 0; k < N; k++) {
        const la = lo + ((hi - lo) * k) / N;
        const lb = lo + ((hi - lo) * (k + 1)) / N;
        const lm = (la + lb) / 2;
        const u = (lm - bore.c) / bore.hw;
        const yArch = Math.abs(u) < 1 ? bore.wall + (bore.crown - bore.wall) * Math.sqrt(1 - u * u) : -0.2;
        const top = Math.max(bore.crown + 2, T.groundY(s - dir * 3, lm) - p.y + 1.2);
        topMax = Math.max(topMax, top);
        portals.box([x0, x1], [yArch, top], [-lb, -la], '#7c7366', { matrix: m });
      }
      // stone pilasters, cornice and a dark name plate above the arch
      for (const lat of [bore.c + bore.hw + 0.7, bore.c - bore.hw - 0.7]) portals.box([x0 - dir * 0.35, x1 - dir * 0.35], [-0.2, bore.crown + 1.6], [-lat - 0.7, -lat + 0.7], '#948a7a', { matrix: m });
      portals.box(dir < 0 ? [x0 - 0.4, x1] : [x0, x1 + 0.4], [bore.crown + 1.5, bore.crown + 2.0], [-hi, -lo], '#a0968a', { matrix: m });
      portals.box(dir < 0 ? [x0 - 0.05, x0] : [x1, x1 + 0.05], [bore.crown + 0.4, bore.crown + 1.3], [-bore.c - 1.6, -bore.c + 1.6], '#2d2a26', { matrix: m });
    }
  }
  return {
    tube: tubes.length ? mergeGeometries(tubes) : null,
    floor: floors.length ? mergeGeometries(floors) : null,
    portals: ROUTE.tunnels.length ? portals.build() : null,
  };
}

/**
 * One through-truss span of the given length (Warren truss with verticals),
 * built at its real size so the diagonals keep their proportions.
 */
function buildTruss(lo, hi, length, height = 7.2) {
  const b = new ModelBuilder();
  const steel = '#6f7f86';
  const zs = [-(hi + 0.35), -(lo - 0.35)];
  const panels = Math.max(4, Math.round(length / 8));
  const dx = length / panels;
  const x0 = -length / 2;
  for (const z of zs) {
    b.box([x0, -x0], [-0.25, 0.35], [z - 0.28, z + 0.28], steel); // bottom chord
    b.box([x0 + dx, -x0 - dx], [height - 0.3, height + 0.25], [z - 0.3, z + 0.3], steel); // top chord
    for (let k = 1; k < panels; k++) {
      const x = x0 + k * dx;
      b.box([x - 0.12, x + 0.12], [0, height], [z - 0.2, z + 0.2], steel); // verticals
    }
    for (let k = 0; k < panels; k++) {
      // diagonals alternate direction (Warren); the end panels are the sloping end posts
      const xa = x0 + k * dx;
      const up = k % 2 === 0;
      const len = Math.hypot(dx, height);
      const ang = Math.atan2(height, dx) * (up ? 1 : -1);
      b.add(new THREE.BoxGeometry(len, 0.32, 0.36), { color: steel, position: [xa + dx / 2, height / 2, z], rotation: [0, 0, ang] });
    }
  }
  // overhead portal bracing between the two trusses
  for (let k = 1; k < panels; k++) {
    const x = x0 + k * dx;
    b.box([x - 0.1, x + 0.1], [height - 0.15, height + 0.15], [zs[0], zs[1]], steel);
  }
  return b.build().body;
}

function addBeam(builder, p0, p1, thick, color, matrix) {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.05) return;
  const g = new THREE.BoxGeometry(thick, len, thick);
  const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const localM = new THREE.Matrix4().compose(new THREE.Vector3((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2), q, new THREE.Vector3(1, 1, 1));
  if (matrix) localM.premultiply(matrix);
  builder.add(g, { color, matrix: localM });
}

/**
 * New Pamban-style vertical-lift navigation tower pair (open braced steel portal
 * towers over stepped marine pile-caps, guide rails, service catwalks, hoist
 * machinery house, pulley sheaves, counterweight slabs and obstruction lights).
 */
function buildLiftTower(extra, towerSteel, m, lo, hi, D, seaLevel, deckY) {
  const concLight = '#c4beb3';
  const concTrim = '#b2aba0';
  const wetBand = '#6b675f';
  const steelMain = '#909ca6';
  const steelDark = '#52606b';
  const steelRail = '#46525c';
  const houseWall = '#d7d3c9';
  const houseTrim = '#3c5468';
  const cableCol = '#2a3036';
  const redBand = '#b84232';
  const whiteBand = '#e6e4de';
  const lampRed = '#d82824';

  const zSides = [-(hi + 2.2), -(lo - 2.2)]; // outer centre of each tower leg (~-5.6, +5.6)
  const hwX = 1.95; // half-width along track
  const hwZ = 1.15; // half-depth laterally per leg cluster
  const topY = 31.5;
  const beamY0 = 29.8;
  const beamY1 = 32.8;
  const tideTop = Math.max(-D - 0.8, seaLevel - deckY + 1.35);

  for (const zc of zSides) {
    // Stepped marine concrete pile-cap + wet tidal collar + plinth rising to deck level
    extra.box([-3.6, 3.6], [-D - 4.5, Math.min(-D - 0.6, tideTop)], [zc - 2.5, zc + 2.5], wetBand, { matrix: m });
    extra.box([-3.2, 3.2], [-D - 1.2, -D + 0.6], [zc - 2.2, zc + 2.2], concTrim, { matrix: m });
    extra.box([-2.55, 2.55], [-D + 0.6, 1.8], [zc - 1.65, zc + 1.65], concLight, { matrix: m });
    // Subtle marine warning stripe near rail deck
    extra.box([-2.6, 2.6], [1.8, 2.35], [zc - 1.7, zc + 1.7], redBand, { matrix: m });
    extra.box([-2.6, 2.6], [2.35, 2.9], [zc - 1.7, zc + 1.7], whiteBand, { matrix: m });
    extra.box([-2.4, 2.4], [2.9, 3.4], [zc - 1.5, zc + 1.5], concTrim, { matrix: m });

    // Concrete counterweight suspended inside the lower/mid tower bay
    extra.box([-1.35, 1.35], [14.0, 17.6], [zc - 0.68, zc + 0.68], '#8d8880', { matrix: m });
    extra.box([-1.42, 1.42], [17.4, 17.85], [zc - 0.74, zc + 0.74], '#4e5862', { matrix: m });

    // 4 tapered corner steel box-columns
    const levels = [3.4, 9.8, 16.2, 22.6, 29.8];
    const legAt = (sx, sz, y) => {
      const t = (y - 3.4) / (29.8 - 3.4);
      const shrinkX = 1 - t * 0.14;
      const shrinkZ = 1 - t * 0.10;
      return [sx * hwX * shrinkX, y, zc + sz * hwZ * shrinkZ];
    };
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBeam(towerSteel, legAt(sx, sz, 3.4), legAt(sx, sz, topY), 0.56, steelMain, m);
      }
    }
    // Horizontal girts & X cross-bracing on all four faces of each tower
    for (let i = 0; i < levels.length - 1; i++) {
      const ya = levels[i];
      const yb = levels[i + 1];
      for (const sz of [-1, 1]) {
        const a0 = legAt(-1, sz, ya);
        const a1 = legAt(1, sz, ya);
        const b0 = legAt(-1, sz, yb);
        const b1 = legAt(1, sz, yb);
        addBeam(towerSteel, b0, b1, 0.28, steelDark, m);
        addBeam(towerSteel, a0, b1, 0.19, steelMain, m);
        addBeam(towerSteel, a1, b0, 0.19, steelMain, m);
      }
      for (const sx of [-1, 1]) {
        const a0 = legAt(sx, -1, ya);
        const a1 = legAt(sx, 1, ya);
        const b0 = legAt(sx, -1, yb);
        const b1 = legAt(sx, 1, yb);
        addBeam(towerSteel, b0, b1, 0.26, steelDark, m);
        addBeam(towerSteel, a0, b1, 0.18, steelMain, m);
        addBeam(towerSteel, a1, b0, 0.18, steelMain, m);
      }
    }
    // Service catwalk deck platforms + slim safety rail
    for (const py of [16.2, 22.6, 29.8]) {
      const p0 = legAt(-1, -1, py);
      const p1 = legAt(1, 1, py);
      towerSteel.box([p0[0] - 0.35, p1[0] + 0.35], [py - 0.12, py + 0.12], [p0[2] - 0.35, p1[2] + 0.35], steelDark, { matrix: m });
      for (const rz of [p0[2] - 0.32, p1[2] + 0.32]) {
        towerSteel.box([p0[0] - 0.35, p1[0] + 0.35], [py + 0.95, py + 1.03], [rz - 0.04, rz + 0.04], steelMain, { matrix: m });
      }
    }
    // Inner vertical lift-span guide rails facing the track
    const innerSign = zc < 0 ? 1 : -1;
    const zRail = zc + innerSign * (hwZ + 0.16);
    for (const gx of [-1.05, 1.05]) towerSteel.box([gx - 0.14, gx + 0.14], [-D + 1.0, 29.8], [zRail - 0.14, zRail + 0.14], steelRail, { matrix: m });

    // Dual counterweight hoist cables + top grooved pulley sheaves
    const sheaveZ = zc + innerSign * 0.25;
    for (const cx of [-0.75, 0.75]) {
      towerSteel.add(new THREE.CylinderGeometry(1.18, 1.18, 0.34, 16), { color: steelDark, position: [cx, 33.4, sheaveZ], rotation: [Math.PI / 2, 0, 0], matrix: m });
      towerSteel.add(new THREE.CylinderGeometry(0.95, 0.95, 0.42, 16), { color: '#3a4650', position: [cx, 33.4, sheaveZ], rotation: [Math.PI / 2, 0, 0], matrix: m });
      // Vertical steel wire ropes down to lift truss & counterweight
      towerSteel.box([cx - 0.045, cx + 0.045], [8.5, 33.4], [sheaveZ + innerSign * 0.92 - 0.045, sheaveZ + innerSign * 0.92 + 0.045], cableCol, { matrix: m });
      towerSteel.box([cx - 0.045, cx + 0.045], [17.6, 33.4], [sheaveZ - innerSign * 0.92 - 0.045, sheaveZ - innerSign * 0.92 + 0.045], cableCol, { matrix: m });
    }
    // Red aviation warning lamps at top corners
    for (const lx of [-1.45, 1.45]) {
      extra.add(new THREE.SphereGeometry(0.24, 8, 6), { color: lampRed, position: [lx, 35.1, zc], matrix: m });
    }
  }

  // Overhead cross-portal truss connecting the two towers
  const zMin = Math.min(zSides[0], zSides[1]);
  const zMax = Math.max(zSides[0], zSides[1]);
  const segs = 4;
  for (const bx of [-1.55, 1.55]) {
    towerSteel.box([bx - 0.24, bx + 0.24], [beamY0 - 0.22, beamY0 + 0.22], [zMin - 0.8, zMax + 0.8], steelMain, { matrix: m });
    towerSteel.box([bx - 0.24, bx + 0.24], [beamY1 - 0.22, beamY1 + 0.22], [zMin - 0.8, zMax + 0.8], steelMain, { matrix: m });
    for (let k = 0; k < segs; k++) {
      const za = zMin + ((zMax - zMin) * k) / segs;
      const zb = zMin + ((zMax - zMin) * (k + 1)) / segs;
      addBeam(towerSteel, [bx, beamY0, za], [bx, beamY1, za], 0.2, steelDark, m);
      addBeam(towerSteel, [bx, beamY0, za], [bx, beamY1, zb], 0.16, steelMain, m);
      addBeam(towerSteel, [bx, beamY1, za], [bx, beamY0, zb], 0.16, steelMain, m);
    }
    addBeam(towerSteel, [bx, beamY0, zMax], [bx, beamY1, zMax], 0.2, steelDark, m);
  }
  // Portal bottom & top horizontal wind struts
  for (let k = 0; k <= segs; k++) {
    const z = zMin + ((zMax - zMin) * k) / segs;
    towerSteel.box([-1.6, 1.6], [beamY0 - 0.16, beamY0 + 0.16], [z - 0.16, z + 0.16], steelDark, { matrix: m });
    towerSteel.box([-1.6, 1.6], [beamY1 - 0.16, beamY1 + 0.16], [z - 0.16, z + 0.16], steelDark, { matrix: m });
  }
  // Enclosed hoist machinery room perched neatly across the centre of the portal
  extra.box([-1.8, 1.8], [beamY1, beamY1 + 2.5], [-2.85, 2.85], houseWall, { matrix: m });
  extra.box([-2.0, 2.0], [beamY1 + 2.45, beamY1 + 2.85], [-3.05, 3.05], houseTrim, { matrix: m });
  // Small louvered machinery vents along the front/back faces
  for (const vx of [-1.83, 1.83]) {
    for (const vz of [-1.6, 0, 1.6]) {
      extra.box([vx - 0.04, vx + 0.04], [beamY1 + 0.85, beamY1 + 1.85], [vz - 0.48, vz + 0.48], steelDark, { matrix: m });
    }
  }
}

function buildBridges() {
  const T = terrain;
  const [lo, hi] = deckLats(ROUTE.double);
  const decks = []; // the current bridge's deck parts
  const deckMeshes = []; // one merged deck per bridge: each is culled on its own (also from the shadow pass)
  const piers = { concrete: [], stone: [], cap: [], wetBase: [] };
  const trusses = new Map(); // span length → instances
  const addTruss = (len, item) => {
    const key = Math.round(len * 10) / 10;
    if (!trusses.has(key)) trusses.set(key, []);
    trusses.get(key).push(item);
  };
  const extra = new ModelBuilder();
  const towerSteel = new ModelBuilder();
  const p = {};
  const seaLevel = T.sea?.level ?? 0;
  for (const b of ROUTE.bridges) {
    if (decks.length) deckMeshes.push(mergeGeometries(decks.splice(0)));
    if (b.track !== false) {
      const D = DECK_DEPTH[b.type] ?? 2.4;
      decks.push(
        buildRibbonGeometry(
          mainLine,
          [
            [hi + 0.6, 0.02],
            [hi + 0.6, -D],
            [lo - 0.6, -D],
            [lo - 0.6, 0.02],
            [hi + 0.6, 0.02],
          ],
          { from: b.from - 2, to: b.to + 2, step: 4 },
        ),
      );
      // parapets / railings
      for (const e of [hi + 0.6, lo - 0.6]) {
        const inward = e > 0 ? -0.18 : 0.18;
        decks.push(buildRibbonGeometry(mainLine, [[e, 0], [e, 1.05], [e + inward, 1.05], [e + inward, 0]], { from: b.from - 2, to: b.to + 2, step: 4 }));
      }
      // piers: down to the ground, river bed or sea bed
      const n = Math.max(1, Math.round((b.to - b.from) / b.span));
      for (let k = 0; k <= n; k++) {
        const s = b.from + ((b.to - b.from) * k) / n;
        mainLine.sample(s, p);
        const mid = (lo + hi) / 2;
        const ground = k === 0 || k === n ? p.y - D - 1 : Math.min(T.naturalAt(T.row(s), mid), p.y - D) - 3;
        const top = p.y - D;
        const h = Math.max(0.5, top - ground);
        const width = hi - lo + (b.type === 'viaduct' ? 0.4 : -0.6);
        const thick = b.type === 'viaduct' ? 3.2 : b.type === 'sea' ? 1.6 : 2.6;
        piers.concrete.push({ x: p.x + p.lx * mid, y: ground + h / 2, z: p.z + p.lz * mid, yaw: -p.heading, sx: thick, sy: h, sz: width });
        if (b.type === 'viaduct' && h > 25) {
          // tall viaduct piers flare out at the bottom
          piers.concrete.push({ x: p.x + p.lx * mid, y: ground + 6, z: p.z + p.lz * mid, yaw: -p.heading, sx: thick + 1.6, sy: 12, sz: width + 2.2 });
        }
        if (b.type === 'sea' && k > 0 && k < n) {
          // Stepped pier-cap corbel under the deck + darker marine pile-cap around the waterline
          piers.cap.push({ x: p.x + p.lx * mid, y: top - 0.55, z: p.z + p.lz * mid, yaw: -p.heading, sx: thick + 1.0, sy: 1.1, sz: width + 1.3 });
          if (T.sea) {
            const capTop = Math.min(top - 1.2, seaLevel + 1.25);
            const capH = 2.8;
            piers.wetBase.push({ x: p.x + p.lx * mid, y: capTop - capH / 2, z: p.z + p.lz * mid, yaw: -p.heading, sx: thick + 1.15, sy: capH, sz: width + 1.5 });
          }
        }
        if (k < n && b.type === 'truss') {
          const sm = b.from + ((b.to - b.from) * (k + 0.5)) / n;
          mainLine.sample(sm, p);
          addTruss((b.to - b.from) / n - 1, { x: p.x, y: p.y, z: p.z, yaw: -p.heading });
        }
      }
      // Pamban: vertical-lift navigation span — steel truss between two detailed portal lift towers
      if (b.liftSpan) {
        const { at, length } = b.liftSpan;
        mainLine.sample(at, p);
        addTruss(length - 1, { x: p.x, y: p.y, z: p.z, yaw: -p.heading, sy: 1.25 });
        for (const s of [at - length / 2, at + length / 2]) {
          mainLine.sample(s, p);
          const m = new THREE.Matrix4().makeRotationY(-p.heading).setPosition(p.x, p.y, p.z);
          buildLiftTower(extra, towerSteel, m, lo, hi, D, seaLevel, p.y);
        }
      }
    } else {
      // structures alongside: the old bridge and the road bridge
      const lat = b.lat ?? 30;
      const width = b.type === 'road' ? 12 : 4.6;
      const bump = (s) => {
        if (!b.arch) return 0;
        const m = (b.from + b.to) / 2;
        const half = (b.to - b.from) * 0.22;
        const x = Math.min(1, Math.abs(s - m) / half);
        return b.arch * (1 - x * x);
      };
      const line = heightLine((s) => b.deckY + bump(s), lat);
      const ranges = [[b.from, b.to]];
      for (const [a, z] of ranges) {
        decks.push(
          buildRibbonGeometry(
            line,
            [
              [width / 2, 0],
              [width / 2, -1.4],
              [-width / 2, -1.4],
              [-width / 2, 0],
              [width / 2, 0],
            ],
            { from: a, to: z, step: 5 },
          ),
        );
        if (b.type === 'road') {
          for (const e of [width / 2, -width / 2]) decks.push(buildRibbonGeometry(line, [[e, 0], [e, 1.1], [e * 0.97, 1.1], [e * 0.97, 0]], { from: a, to: z, step: 5 }));
        }
      }
      const n = Math.round((b.to - b.from) / b.span);
      for (let k = 0; k <= n; k++) {
        const s = b.from + ((b.to - b.from) * k) / n;
        if (b.scherzerAt && Math.abs(s - b.scherzerAt) < 30) continue;
        line.sample(s, p);
        const ground = T.naturalAt(T.row(s), lat) - 2;
        const top = p.y - 1.4;
        const h = Math.max(0.5, top - ground);
        (b.type === 'old' ? piers.stone : piers.concrete).push({ x: p.x, y: ground + h / 2, z: p.z, yaw: -p.heading, sx: b.type === 'road' ? 2.6 : 1.8, sy: h, sz: width - 0.6 });
        if (T.sea && k > 0 && k < n && (b.type === 'old' || b.type === 'road')) {
          const capTop = Math.min(top - 0.6, seaLevel + 1.0);
          piers.wetBase.push({ x: p.x, y: capTop - 1.1, z: p.z, yaw: -p.heading, sx: b.type === 'road' ? 3.4 : 2.5, sy: 2.2, sz: width + 0.3 });
        }
      }
      // the old bridge's Scherzer rolling-lift span (lowered): a riveted steel girder frame
      if (b.scherzerAt) {
        const len = 68;
        line.sample(b.scherzerAt, p);
        const m = new THREE.Matrix4().makeRotationY(-p.heading).setPosition(p.x, p.y, p.z);
        for (const z of [-width / 2 - 0.2, width / 2 + 0.2]) {
          extra.box([-len / 2, len / 2], [-0.2, 0.4], [z - 0.25, z + 0.25], '#6e4a36', { matrix: m });
          extra.box([-len / 2 + 6, len / 2 - 6], [4.6, 5.1], [z - 0.25, z + 0.25], '#6e4a36', { matrix: m });
          for (let k = 0; k < 8; k++) {
            const x0 = -len / 2 + 6 + ((len - 12) * k) / 8;
            const x1 = -len / 2 + 6 + ((len - 12) * (k + 1)) / 8;
            extra.box([x0 - 0.2, x0 + 0.2], [0, 5], [z - 0.2, z + 0.2], '#6e4a36', { matrix: m });
            addBeam(extra, [x0, k % 2 === 0 ? 0.1 : 4.8, z], [x1, k % 2 === 0 ? 4.8 : 0.1, z], 0.22, '#624130', m);
          }
          const xEnd = -len / 2 + 6 + (len - 12);
          extra.box([xEnd - 0.2, xEnd + 0.2], [0, 5], [z - 0.2, z + 0.2], '#6e4a36', { matrix: m });
          for (const sgn of [-1, 1]) extra.add(new THREE.BoxGeometry(8.2, 0.4, 0.4), { color: '#6e4a36', position: [sgn * (len / 2 - 3), 2.5, z], rotation: [0, 0, sgn * -0.66], matrix: m });
        }
        for (const x of [-len / 2, len / 2]) extra.box([x - 3, x + 3], [-7, -1.4], [-width / 2 - 0.6, width / 2 + 0.6], '#8a7f70', { matrix: m });
      }
    }
  }
  if (decks.length) deckMeshes.push(mergeGeometries(decks.splice(0)));
  const truss = [...trusses].map(([len, items]) => ({ geometry: buildTruss(lo, hi, len), items }));
  return {
    decks: deckMeshes,
    piers,
    truss,
    extra: extra.groups.size ? extra.build() : null,
    towerSteel: towerSteel.groups.size ? towerSteel.build() : null,
  };
}

export default function Structures() {
  const quality = useQuality();
  const tunnels = useMemo(buildTunnels, []);
  const bridges = useMemo(buildBridges, []);
  // rough stone/concrete: Lambert on presets with cheapMaterials (litMaterial.js); a preset
  // switch rebuilds only these materials. The truss steel stays MeshStandardMaterial.
  const cheap = cheapFor(quality);
  const rough = useMemo(() => {
    const concreteTex = makeNoiseTexture({ base: '#c6c1b7', speckles: ['#a9a399', '#d5d0c7', '#8e8980', '#bab4aa'], density: 1.4, seed: 29 });
    concreteTex.repeat.set(1, 1);
    const out = {
      tube: litMaterial({ color: '#4a463f', roughness: 1, side: THREE.DoubleSide, envMapIntensity: 0 }, cheap),
      floor: litMaterial({ color: '#2f2c28', roughness: 1, envMapIntensity: 0 }, cheap),
      stone: litMaterial({ vertexColors: true, roughness: 0.92 }, cheap),
      // Deck ribbons carry world-scaled UVs; stretched unitBox piers stay untextured to avoid vertical streaking.
      deckConcrete: litMaterial({ color: '#ffffff', map: concreteTex, roughness: 0.92, side: THREE.DoubleSide }, cheap),
      concrete: litMaterial({ color: '#bdb7ac', roughness: 0.92 }, cheap),
      oldStone: litMaterial({ color: '#8f8577', roughness: 1 }, cheap),
      wetConcrete: litMaterial({ color: '#6b665d', roughness: 0.65 }, cheap),
    };
    for (const m of Object.values(out)) sceneRefs.setupCsmMaterial?.(m);
    return out;
  }, [cheap]);
  useEffect(
    () => () => {
      rough.deckConcrete.map?.dispose();
      for (const m of Object.values(rough)) m.dispose();
    },
    [rough],
  );
  const mats = useMemo(() => {
    const steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.48 });
    sceneRefs.setupCsmMaterial?.(steel);
    return {
      steel,
      unitBox: new THREE.BoxGeometry(1, 1, 1),
    };
  }, []);
  useEffect(
    () => () => {
      [tunnels.tube, tunnels.floor, ...bridges.decks, mats.unitBox, ...bridges.truss.map((t) => t.geometry)].forEach((g) => g?.dispose());
      for (const set of [tunnels.portals, bridges.extra, bridges.towerSteel]) if (set) Object.values(set).forEach((g) => g.dispose());
      for (const m of Object.values(mats)) m.dispose?.();
    },
    [tunnels, bridges, mats],
  );

  const far = quality.sceneryDistance + 600;
  return (
    <group>
      {tunnels.tube && <mesh geometry={tunnels.tube} material={rough.tube} />}
      {tunnels.floor && <mesh geometry={tunnels.floor} material={rough.floor} />}
      {tunnels.portals && Object.entries(tunnels.portals).map(([k, g]) => <mesh key={k} geometry={g} material={rough.stone} receiveShadow />)}
      {bridges.decks.map((g) => (
        <mesh key={g.uuid} geometry={g} material={rough.deckConcrete} receiveShadow castShadow />
      ))}
      {bridges.extra && Object.entries(bridges.extra).map(([k, g]) => <mesh key={k} geometry={g} material={rough.stone} castShadow receiveShadow />)}
      {bridges.towerSteel && Object.entries(bridges.towerSteel).map(([k, g]) => <mesh key={k} geometry={g} material={mats.steel} castShadow receiveShadow />)}
      {bridges.piers.concrete.length > 0 && <ChunkedInstances items={bridges.piers.concrete} geometry={mats.unitBox} material={rough.concrete} cellSize={400} maxDistance={far} />}
      {bridges.piers.cap.length > 0 && <ChunkedInstances items={bridges.piers.cap} geometry={mats.unitBox} material={rough.concrete} cellSize={400} maxDistance={far} />}
      {bridges.piers.wetBase.length > 0 && <ChunkedInstances items={bridges.piers.wetBase} geometry={mats.unitBox} material={rough.wetConcrete} cellSize={400} maxDistance={far} />}
      {bridges.piers.stone.length > 0 && <ChunkedInstances items={bridges.piers.stone} geometry={mats.unitBox} material={rough.oldStone} cellSize={400} maxDistance={far} />}
      {bridges.truss.map((t) => (
        <ChunkedInstances key={t.geometry.uuid} items={t.items} geometry={t.geometry} material={mats.steel} cellSize={400} maxDistance={far} castShadow />
      ))}
    </group>
  );
}

