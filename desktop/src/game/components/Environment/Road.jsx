// Roadside world:
// 1. A highway beside the line (veering away at both ends so traffic enters
//    and leaves out of sight), with sodium streetlights.
// 2. A cross road through manned level crossing LC-42 — boom gates, flashers,
//    gatekeeper's gumti, whistle boards ("W/L", "सी/फा").
// 3. Indian road traffic — hatchbacks, SUVs, CNG autos, motorbikes, state
//    buses, painted trucks and tractor-trolleys — driven by the IDM
//    car-following model (simulation/roadTraffic.js): they keep their gaps,
//    queue at the closed gates and pull away when the booms lift.
// (Signals moved to Signals.jsx, with live aspects.)
// Performance: one InstancedMesh per vehicle type for bodies (per-vehicle paint
// colour via a shader mask) + one for lamps; streetlights are chunked
// instances; night headlights are one dynamic glow layer. Only vehicles within
// sceneryDistance of the camera are drawn (packed into the first instance
// slots); far from every road nothing is drawn and the traffic steps at 5 Hz.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { game, formation, useQuality, useGameValue } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { mainLine, extraLines } from '../../world/trackLayout.js';
import { DOWN_LINE_OFFSET } from '../../routes/stationLayouts.js';
import { ROAD, LEVEL_CROSSINGS, TRACK, STATIONS } from '../../config/gameConfig.js';
import { terrain } from '../../world/terrain.js';
import { highwayOffset, crossRoadSpan, ROAD_END_VEER, CROSS_HALF_WIDTH, crossingGates, crossingRoadY } from '../../world/roadLayout.js';
import { ModelBuilder } from '../../world/modelBuilder.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCrossing, buildBoom, buildDrops, buildWhistleBoardRich, crossingAtlas, HUMP_AT, PAVE } from '../../world/models/levelCrossing.js';
import { hashSeed, seededRandom } from '../../world/cellSeed.js';
import { ROUTE } from '../../routes/activeRoute.js';
import ChunkedInstances from '../../world/ChunkedInstances.jsx';
import { VEHICLE_TYPES, createVehicleMaterial } from '../../world/models/roadVehicles.js';
import { createTraffic, stepTraffic, placeAlongLane } from '../../simulation/roadTraffic.js';
import { createGlowMaterial, createPoolMaterial, makeGlowMesh, setGlow, disposeGlowMaterial } from '../../world/glow.js';
import { envState, onEnvironmentChange } from '../../world/environment.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { makeRoadPbrMaps } from '../../world/textures.js';

const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _qRot = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3();

const LANE = 1.8;
const KERB_SHIFT = 1.3; // kerbside vehicles (A3: bicycles, rickshaws, carts) ride this far left of the lane centre
const GATE_UP = 4.6; // boom post lateral on the up (left) side
const GATE_DOWN = -10.2; // and beyond the down line

// Drawing only the traffic near the camera (the IDM still runs for every vehicle).
const CULL_MARGIN = 60; // m beyond the preset's sceneryDistance, like the streetlights
const GLOW_RANGE = 1400; // m (|dx| + |dz|): vehicle lamps glow this far at night
const FAR_STEP = 0.2; // s: the traffic steps at 5 Hz while the camera is far from every road
const NO_STOPS = Object.freeze([]);

/**
 * Bounding circles [cx, cz, r, …] of every lane in runs of 16 points (runs share
 * their end point, so each circle holds whole segments): a cheap per-frame test
 * of how far the camera is from the nearest piece of road.
 */
function laneBounds(lanes) {
  const out = [];
  for (const lane of Object.values(lanes)) {
    const pts = lane.points;
    for (let i = 0; i < pts.length - 1 || i === 0; i += 15) {
      const end = Math.min(pts.length, i + 16);
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let k = i; k < end; k++) {
        minX = Math.min(minX, pts[k][0]);
        maxX = Math.max(maxX, pts[k][0]);
        minZ = Math.min(minZ, pts[k][1]);
        maxZ = Math.max(maxZ, pts[k][1]);
      }
      const cx = (minX + maxX) / 2;
      const cz = (minZ + maxZ) / 2;
      let r = 0;
      for (let k = i; k < end; k++) r = Math.max(r, Math.hypot(pts[k][0] - cx, pts[k][1] - cz));
      out.push(cx, cz, r);
    }
  }
  return new Float64Array(out);
}

/** Horizontal distance from (x, z) to the nearest lane (never more than the true distance). */
function distanceToRoad(bounds, x, z) {
  let best = Infinity;
  for (let i = 0; i < bounds.length; i += 3) {
    const d = Math.hypot(bounds[i] - x, bounds[i + 1] - z) - bounds[i + 2];
    if (d < best) best = d;
  }
  return best;
}

/**
 * Upload only the changed part of an instanced attribute. The pending range is
 * cleared when three actually uploads it (a hidden mesh is not uploaded, so its
 * changes wait until it is drawn again).
 */
function dirtyTracker(attr) {
  const t = { lo: Infinity, hi: -1, range: { start: 0, count: 0 } };
  attr.onUpload(() => {
    t.lo = Infinity;
    t.hi = -1;
  });
  return t;
}
function markDirty(t, lo, hi) {
  if (lo < t.lo) t.lo = lo;
  if (hi > t.hi) t.hi = hi;
}
function flushDirty(attr, t) {
  if (t.hi < 0) return;
  t.range.start = t.lo * attr.itemSize;
  t.range.count = (t.hi - t.lo + 1) * attr.itemSize;
  attr.updateRanges.length = 0;
  attr.updateRanges.push(t.range);
  attr.needsUpdate = true;
}

/** Write one vehicle lamp glow slot only if its transform or kind (colour) changed. */
function writeVehLamp(mesh, cache, gi, x, y, z, size, kind, color) {
  const j = gi * 4;
  const kindChanged = cache.kind[gi] !== kind;
  if (kindChanged || cache.last[j] !== x || cache.last[j + 1] !== y || cache.last[j + 2] !== z || cache.last[j + 3] !== size) {
    cache.last[j] = x;
    cache.last[j + 1] = y;
    cache.last[j + 2] = z;
    cache.last[j + 3] = size;
    if (kindChanged) {
      cache.kind[gi] = kind;
      markDirty(cache.dColor, gi, gi);
    }
    setGlow(mesh, gi, x, y, z, size, kindChanged ? color : undefined);
    markDirty(cache.dMatrix, gi, gi);
  }
}

/** Head and tail lamp of one side of a vehicle (dynamic glow layer). */
function vehicleLamps(mesh, cache, gi, x, y, z, c, sn, reach, offX, offZ) {
  writeVehLamp(mesh, cache, gi, x + c * reach + offX, y + 0.8, z + sn * reach + offZ, 1.6, 0, cache.head);
  writeVehLamp(mesh, cache, gi + 1, x - c * reach + offX, y + 0.85, z - sn * reach + offZ, 0.7, 1, cache.tail);
  return gi + 2;
}

/** A polyline with cumulative length and fast sampling. */
function makePath(points) {
  const n = points.length;
  const x = new Float64Array(n);
  const z = new Float64Array(n);
  const cum = new Float64Array(n);
  points.forEach((p, i) => {
    x[i] = p[0];
    z[i] = p[1];
    if (i) cum[i] = cum[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  });
  const length = cum[n - 1];
  function sample(d, out) {
    d = Math.min(Math.max(d, 0), length);
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= d) lo = mid;
      else hi = mid;
    }
    const t = (d - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo]);
    out.x = x[lo] + (x[hi] - x[lo]) * t;
    out.z = z[lo] + (z[hi] - z[lo]) * t;
    out.yaw = Math.atan2(-(z[hi] - z[lo]), x[hi] - x[lo]); // rotation that turns local +X along the path
    return out;
  }
  return { length, sample, points };
}

/** Offset a polyline sideways (positive = to the left of its direction of travel). */
function offsetPath(points, off) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    // left of travel direction (dx, dz) is (dz, −dx)/len
    return [p[0] + (dz / len) * off, p[1] + (-dx / len) * off];
  });
}

function ribbon(points, halfWidth, yFn) {
  const left = offsetPath(points, halfWidth);
  const right = offsetPath(points, -halfWidth);
  const pos = [];
  const uvs = [];
  const idx = [];
  let dist = 0;
  points.forEach((p, i) => {
    if (i) dist += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]);
    const y = yFn ? yFn(i) : 0.05;
    const u = dist / 6;
    pos.push(left[i][0], y, left[i][1], right[i][0], y, right[i][1]);
    uvs.push(u, 0, u, 1);
    if (i) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // make sure faces point up whatever the winding
  const n = geo.attributes.normal;
  if (n.count && n.getY(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  return geo;
}

/** Dashed centre line: every dash is a quad, all merged into ONE geometry (one draw call). */
function dashes(points, dash = 3, gap = 6) {
  const path = makePath(points);
  const pos = [];
  const idx = [];
  const a = {};
  const b = {};
  for (let d = 0; d < path.length - dash; d += dash + gap) {
    path.sample(d, a);
    path.sample(d + dash, b);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (dz / len) * 0.07;
    const nz = (-dx / len) * 0.07;
    const base = pos.length / 3;
    pos.push(a.x + nx, 0.065, a.z + nz, a.x - nx, 0.065, a.z - nz, b.x + nx, 0.065, b.z + nz, b.x - nx, 0.065, b.z - nz);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2); // counter-clockwise seen from above
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return [geo];
}

function buildStreetlight() {
  const b = new ModelBuilder();
  b.cylinder({ radius: 0.09, radiusTop: 0.06, length: 8, position: [0, 4, 0], color: '#8a9096', segments: 8 });
  b.add(new THREE.BoxGeometry(2.6, 0.08, 0.08), { color: '#8a9096', position: [1.2, 7.9, 0], rotation: [0, 0, 0.08] });
  b.box([2.2, 2.9], [7.72, 7.9], [-0.18, 0.18], '#5c6167');
  b.box([2.25, 2.85], [7.7, 7.73], [-0.15, 0.15], '#ffd18a', { mat: 'lamp' });
  b.box([-0.25, 0.25], [0, 0.4], [-0.25, 0.25], '#9c978d');
  return b.build();
}

// ---------------------------------------------------------------- Level crossing models
function buildGateCabin() {
  const b = new ModelBuilder();
  // Gatekeeper's gumti (cabin)
  b.box([-2.2, 2.2], [0, 3.2], [-1.8, 1.8], '#f2ecd8'); // cream walls
  b.box([-2.3, 2.3], [0, 0.6], [-1.9, 1.9], '#8a2c20'); // red base skirting
  b.box([-2.6, 2.6], [3.2, 3.65], [-2.1, 2.1], '#b8422e'); // terracotta tiled sloping roof
  // Observation window facing the track
  b.box([-1.2, 1.2], [1.2, 2.4], [-1.84, -1.78], '#1a242c');
  // Yellow board with black lettering: "LC-42 / फाटक ४२"
  b.box([-1.0, 1.0], [2.55, 2.95], [-1.84, -1.8], '#f3c623');
  return b.build().body;
}

function buildGateBoom() {
  const b = new ModelBuilder();
  // Striped level crossing boom barrier (red and white stripes, 9.5m long)
  const len = 9.5;
  const nStripes = 12;
  const segLen = len / nStripes;
  for (let i = 0; i < nStripes; i++) {
    const c = i % 2 === 0 ? '#cc1b1b' : '#ffffff';
    b.cylinder({ radius: 0.075, length: segLen, axis: 'x', position: [segLen * (i + 0.5), 0, 0], color: c, segments: 10 });
  }
  // Round red STOP sign in the middle
  b.cylinder({ radius: 0.32, length: 0.03, axis: 'z', position: [len * 0.5, 0, 0], color: '#cc1b1b' });
  b.cylinder({ radius: 0.12, length: 0.04, axis: 'z', position: [len * 0.5, 0, 0], color: '#ffffff' });
  return b.build().body;
}

function buildGatePost() {
  const b = new ModelBuilder();
  // Steel pivot post
  b.box([-0.3, 0.3], [0, 1.35], [-0.3, 0.3], '#33373b');
  b.cylinder({ radius: 0.12, length: 0.5, axis: 'z', position: [0, 1.2, 0], color: '#555b62' });
  // Twin flasher hood & red lamps
  b.box([-0.1, 0.1], [1.35, 2.2], [-0.08, 0.08], '#33373b');
  b.box([-0.5, 0.5], [2.15, 2.35], [-0.15, 0.15], '#1f2224');
  for (const z of [-0.35, 0.35]) {
    b.cylinder({ radius: 0.11, length: 0.08, axis: 'x', position: [0.08, 2.25, z], color: '#ff1744', mat: 'lamp' });
  }
  return b.build().body;
}

function buildWhistleBoard() {
  const b = new ModelBuilder();
  // Striped post
  b.cylinder({ radius: 0.06, length: 2.2, axis: 'y', position: [0, 1.1, 0], color: '#f0ece0' });
  b.cylinder({ radius: 0.062, length: 0.35, axis: 'y', position: [0, 0.7, 0], color: '#1a1a1a' });
  b.cylinder({ radius: 0.062, length: 0.35, axis: 'y', position: [0, 1.4, 0], color: '#1a1a1a' });
  // Yellow diamond plate
  b.box([-0.03, 0.03], [1.7, 2.5], [-0.4, 0.4], '#f2c222');
  b.box([-0.04, 0.04], [1.9, 2.3], [-0.2, 0.2], '#111111'); // "W/L" symbol
  return b.build().body;
}

/** Lanes (India drives on the left) and the road surfaces built from them. */
function buildRoadNetwork(rich = false) {
  const p = {};
  const lanes = {};
  const surfaces = [];
  const markings = [];
  if (ROAD) {
    const centre = [];
    for (let s = ROAD.from - ROAD_END_VEER; s <= ROAD.to + ROAD_END_VEER; s += 8) {
      mainLine.sample(s, p);
      const o = highwayOffset(s);
      centre.push([p.x + p.lx * o, p.z + p.lz * o]);
    }
    lanes.up = makePath(offsetPath(centre, LANE));
    lanes.down = makePath(offsetPath([...centre].reverse(), LANE));
    surfaces.push(ribbon(centre, ROAD.width / 2));
    markings.push(...dashes(centre));
  }
  const stops = {};
  const crossings = LEVEL_CROSSINGS.map((lc, i) => {
    const [lo, hi] = crossRoadSpan(lc);
    mainLine.sample(lc.s, p);
    const pts = [];
    const lats = [];
    for (let lat = hi; lat >= lo; lat -= 4) {
      pts.push([p.x + p.lx * lat, p.z + p.lz * lat]);
      lats.push(lat);
    }
    const a = `x${i}A`; // from the village side (hi) across the tracks
    const b = `x${i}B`;
    lanes[a] = makePath(offsetPath(pts, LANE));
    lanes[a].crossing = { lo, hi, dir: -1 };
    lanes[b] = makePath(offsetPath([...pts].reverse(), LANE));
    lanes[b].crossing = { lo, hi, dir: 1 };
    // MT1 (Rich scenery): the booms stand beyond any extra line that crosses here
    const gates = crossingGates(lc, rich ? extraLines : []);
    const { gateUp, gateDown, tracks } = gates;
    const yAt = rich ? richCrossingY(tracks, gateUp, gateDown) : crossingY;
    lanes[a].crossing.yAt = yAt;
    lanes[b].crossing.yAt = yAt;
    if (rich) {
      // asphalt up to the block paving (levelCrossing.js), in short steps where the road climbs
      const at = (lat) => [p.x + p.lx * lat, p.z + p.lz * lat];
      const road = (from, to) => {
        const l = [from];
        while (l[l.length - 1] > to + 1e-6) {
          const here = l[l.length - 1];
          l.push(Math.max(to, here - (here > gateUp + 16 || here < gateDown - 16 ? 4 : 0.5)));
        }
        surfaces.push(ribbon(l.map(at), CROSS_HALF_WIDTH, (k) => yAt(l[k])));
      };
      road(hi, Math.max(...tracks) + PAVE);
      road(Math.min(...tracks) - PAVE, lo);
      markings.push(crossingMarks(p, yAt, [...dashes(pts.filter((_, k) => lats[k] > gateUp + 14)), ...dashes(pts.filter((_, k) => lats[k] < gateDown - 14))], gateUp, gateDown));
    } else {
      surfaces.push(ribbon(pts, 3.8, (k) => crossingY(lats[k])));
      markings.push(...dashes(pts.filter((_, k) => Math.abs(lats[k]) > 14)));
    }
    // stop lines in front of each boom while the gates are down
    stops[a] = [hi - (gateUp + 3.2)];
    stops[b] = [-(gateDown - 3.2) + lo];
    return { ...lc, index: i, x: p.x, z: p.z, lx: p.lx, lz: p.lz, heading: p.heading, laneA: a, laneB: b, gateUp, gateDown, gates, yAt, span: [lo, hi] };
  });
  // streetlights on the track side of the highway, arm reaching over the road
  const lights = [];
  for (let s = (ROAD?.from ?? 0) + 20; ROAD && s <= ROAD.to; s += 45) {
    if (LEVEL_CROSSINGS.some((lc) => Math.abs(lc.s - s) < 10)) continue;
    mainLine.sample(s, p);
    const lat = highwayOffset(s) - ROAD.width / 2 - 1.1;
    lights.push({ x: p.x + p.lx * lat, z: p.z + p.lz * lat, yaw: Math.atan2(-p.lz, p.lx), lx: p.lx, lz: p.lz });
  }
  return { lanes, surfaces, markings, stops, lights, crossings };
}

const HUMP = 0.07;
/** Rich scenery: the road climbs evenly to the rails of every line it crosses, with a speed breaker before each gate. */
function richCrossingY(tracks, gateUp, gateDown) {
  const top = TRACK.railTop - 0.01;
  const bump = (d) => (Math.abs(d) < 1 ? HUMP * Math.cos((d * Math.PI) / 2) ** 2 : 0);
  return (lat) => crossingRoadY(lat, tracks, top) + bump(lat - gateUp - HUMP_AT) + bump(lat - gateDown + HUMP_AT);
}

/** Painted stop lines and speed-breaker stripes of one crossing, merged with its centre dashes (one draw call). */
function crossingMarks(p, yAt, dashGeos, gateUp, gateDown) {
  const pos = [];
  const tx = -p.lz;
  const tz = p.lx;
  const quad = (x0, x1, lat0, lat1) => {
    const v = [[x0, lat0], [x1, lat0], [x1, lat1], [x0, lat1]].map(([x, lat]) => [p.x + p.lx * lat + tx * x, yAt(lat) + 0.012, p.z + p.lz * lat + tz * x]);
    for (const i of [0, 1, 2, 0, 2, 3]) pos.push(...v[i]);
  };
  for (const [gate, s] of [[gateUp, 1], [gateDown, -1]]) {
    quad(Math.min(0.15 * s, 3.6 * s), Math.max(0.15 * s, 3.6 * s), gate + s * 2.2 - 0.17, gate + s * 2.2 + 0.17);
    const h = gate + s * HUMP_AT;
    for (let k = 0; k < 14; k++) quad(-3.5 + k * 0.5, -3 + k * 0.5, h + (k % 2 ? -0.5 : 0), h + (k % 2 ? 0 : 0.5));
  }
  const marks = new THREE.BufferGeometry();
  marks.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  marks.computeVertexNormals();
  if (marks.attributes.normal.getY(0) < 0) {
    for (let i = 0; i < pos.length; i += 9) for (let k = 0; k < 3; k++) [pos[i + 3 + k], pos[i + 6 + k]] = [pos[i + 6 + k], pos[i + 3 + k]];
    marks.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    marks.computeVertexNormals();
  }
  const parts = [marks, ...dashGeos.map((g) => g.toNonIndexed())];
  const out = mergeGeometries(parts, false);
  out.computeBoundingSphere();
  [...parts, ...dashGeos].forEach((g) => g.dispose());
  return out;
}

/** Road height across a level crossing: ramps up so the road meets the rail tops. */
function crossingY(lat) {
  if (lat < 3.5 && lat > -9) return TRACK.railTop - 0.01;
  if (lat < 6 && lat > -11.5) return 0.35;
  return 0.06;
}

function buildFleet(lanes, density, rich = false) {
  const rand = seededRandom(hashSeed(ROUTE.id ?? 'route', 'road', 0)); // per route, not one global stream
  const types = Object.entries(VEHICLE_TYPES);
  // Classic uses `weight` (the A3 types have weight 0, so its fleet is exactly as before); Rich uses richWeight
  const w = (t) => (rich ? t.richWeight ?? t.weight : t.weight);
  const total = types.reduce((n, [, t]) => n + w(t), 0);
  const pickType = () => {
    let r = rand() * total;
    for (const [id, t] of types) if ((r -= w(t)) <= 0) return id;
    return 'car';
  };
  const vehicles = [];
  const add = (lane, count) => {
    for (const d of placeAlongLane(lanes[lane].length, count, rand)) {
      const type = pickType();
      const t = VEHICLE_TYPES[type];
      vehicles.push({
        lane,
        d,
        type,
        length: t.length,
        v0: (t.speed[0] + rand() * (t.speed[1] - t.speed[0])) / 3.6,
        color: t.colors[Math.floor(rand() * t.colors.length)],
        ...(t.kerb ? { kerb: true } : {}),
      });
    }
  };
  if (lanes.up) add('up', Math.round(44 * density * ((ROAD.to - ROAD.from) / 5100)));
  if (lanes.down) add('down', Math.round(44 * density * ((ROAD.to - ROAD.from) / 5100)));
  for (const id of Object.keys(lanes)) {
    if (!lanes[id].crossing) continue;
    const short = lanes[id].length < 400;
    add(id, Math.max(3, Math.round((short ? 6 : 10) * density)));
  }
  return createTraffic(
    Object.entries(lanes).map(([id, l]) => ({ id, length: l.length })),
    vehicles,
  );
}

/** Static parts of every level crossing: lodge, whistle boards, boom posts. */
function crossingFurniture(crossings) {
  const p = {};
  const onPlatform = (s, lat) =>
    STATIONS.some((st) => s > st.platformStart - 5 && s < st.platformEnd + 5 && st.layout.platforms.some((pf) => lat <= Math.max(...pf.lat) + 1 && lat >= Math.min(...pf.lat) - 1));
  return crossings.map((lc) => {
    mainLine.sample(lc.s - 14, p);
    const cabinLat = Math.max(10.5, lc.gateUp + 5.9); // MT1: beyond an up slow line
    const cabin = { x: p.x + p.lx * cabinLat, z: p.z + p.lz * cabinLat, yaw: -p.heading + Math.PI / 2 };
    const boards = [];
    if (!onPlatform(lc.s - lc.whistleBoard, 3.8)) {
      mainLine.sample(lc.s - lc.whistleBoard, p);
      boards.push({ x: p.x + p.lx * 3.8, z: p.z + p.lz * 3.8, yaw: -p.heading });
    }
    if (!onPlatform(lc.s + lc.whistleBoard, -9.2)) {
      mainLine.sample(lc.s + lc.whistleBoard, p);
      boards.push({ x: p.x + p.lx * -9.2, z: p.z + p.lz * -9.2, yaw: -p.heading + Math.PI });
    }
    const fx = Math.cos(lc.heading);
    const fz = Math.sin(lc.heading);
    const postUp = { x: lc.x + lc.lx * lc.gateUp + fx * 3.5, z: lc.z + lc.lz * lc.gateUp + fz * 3.5, yaw: -lc.heading };
    const postDown = { x: lc.x + lc.lx * lc.gateDown - fx * 3.5, z: lc.z + lc.lz * lc.gateDown - fz * 3.5, yaw: -lc.heading + Math.PI };
    return { cabin, boards, postUp, postDown };
  });
}

export default function Road() {
  const quality = useQuality();

  const assets = useMemo(() => {
    const vc = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, ...o });
    const mats = {
      // road + marking are made below (`surface`), so a preset switch rebuilds only them
      vc: vc(),
      vehicle: createVehicleMaterial(),
      lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
    };
    sceneRefs.setupCsmMaterial?.(mats.vc);
    sceneRefs.setupCsmMaterial?.(mats.vehicle);
    const vehicles = Object.fromEntries(Object.entries(VEHICLE_TYPES).map(([id, t]) => [id, t.build()]));
    return {
      mats,
      vehicles,
      streetlight: buildStreetlight(),
      gateCabin: buildGateCabin(),
      gateBoom: buildGateBoom(),
      gatePost: buildGatePost(),
      whistleBoard: buildWhistleBoard(),
    };
  }, []);

  // road surface + markings: Lambert on presets with cheapMaterials (litMaterial.js);
  // pbr adds cached asphalt bump/roughness maps, wet adds rain sheen
  const cheap = cheapFor(quality);
  const pbr = !!quality.pbr;
  const wet = !!quality.wetSheen;
  const surface = useMemo(() => {
    const roadMaps = pbr && !cheap ? makeRoadPbrMaps() : null;
    const road = litMaterial(
      {
        color: '#2f3134',
        roughness: roadMaps ? 0.96 : 0.92,
        ...(roadMaps ? { ...roadMaps, bumpScale: 0.03 } : {}),
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      },
      cheap,
      { pbr, wet },
    );
    const marking = litMaterial({ color: '#ece8dc', roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, cheap, { pbr, wet });
    sceneRefs.setupCsmMaterial?.(road);
    sceneRefs.setupCsmMaterial?.(marking);
    return { road, marking };
  }, [cheap, pbr, wet]);
  useEffect(
    () => () => {
      surface.road.dispose();
      surface.marking.dispose();
    },
    [surface],
  );

  const rich = useGameValue((st) => st.settings.scenery) !== 'classic' && !quality.forceClassic;
  const net = useMemo(() => buildRoadNetwork(rich), [rich]);
  const furniture = useMemo(() => crossingFurniture(net.crossings), [net]);
  // Rich scenery: detailed manned crossing (levelCrossing.js), 1 sign atlas + booms/drops
  const crossings = useMemo(() => {
    if (!rich || !net.crossings.length) return null;
    return {
      list: net.crossings.map((lc, index) => buildCrossing({ gates: lc.gates, yAt: lc.yAt, half: CROSS_HALF_WIDTH, span: lc.span, index })),
      boom: buildBoom(),
      drops: buildDrops(),
      board: buildWhistleBoardRich(),
      map: crossingAtlas(net.crossings.map((lc) => lc.id), STATIONS[0]?.regionalScript),
    };
  }, [net, rich]);
  useEffect(
    () => () => {
      if (!crossings) return;
      for (const g of [...crossings.list.map((c) => c.fixed), crossings.boom, crossings.drops, crossings.board]) g.dispose();
      crossings.map.dispose();
    },
    [crossings],
  );
  const crossingMat = useMemo(() => {
    if (!crossings) return null;
    const m = litMaterial({ vertexColors: true, map: crossings.map, roughness: 0.75 }, cheap);
    sceneRefs.setupCsmMaterial?.(m);
    return m;
  }, [crossings, cheap]);
  useEffect(() => () => crossingMat?.dispose(), [crossingMat]);
  const traffic = useMemo(() => buildFleet(net.lanes, quality.sceneryDensity, rich), [net, quality.sceneryDensity, rich]);

  // One InstancedMesh per vehicle type. Only the vehicles near the camera are
  // drawn: they are packed into the first slots and mesh.count is set (a
  // zero-scaled instance still costs every vertex, CLAUDE.md §5).
  const fleet = useMemo(() => {
    const byType = {};
    traffic.vehicles.forEach((veh) => {
      byType[veh.type] ??= [];
      byType[veh.type].push(veh);
    });
    const c = new THREE.Color();
    return Object.entries(byType).map(([type, list]) => {
      const geos = assets.vehicles[type];
      const body = new THREE.InstancedMesh(geos.body, assets.mats.vehicle, list.length);
      const rgb = new Float32Array(list.length * 3); // each vehicle's paint, copied into whichever slot it gets
      list.forEach((veh, i) => {
        body.setColorAt(i, c.set(veh.color));
        c.toArray(rgb, i * 3);
      });
      body.instanceColor.needsUpdate = true;
      body.castShadow = true;
      body.receiveShadow = true;
      body.frustumCulled = false;
      body.count = 0; // filled by the frame loop (left visible so the first-frame compile sees it)
      const lamp = geos.lamp ? new THREE.InstancedMesh(geos.lamp, assets.mats.lamp, list.length) : null;
      if (lamp) {
        lamp.frustumCulled = false;
        lamp.count = 0;
      }
      return {
        type,
        body,
        lamp,
        list,
        rgb,
        slotVeh: new Int32Array(list.length).fill(-1), // which list entry each slot holds
        last: new Float64Array(list.length * 4), // x, y, z, yaw last written to each slot
        dBody: dirtyTracker(body.instanceMatrix),
        dColor: dirtyTracker(body.instanceColor),
        dLamp: lamp ? dirtyTracker(lamp.instanceMatrix) : null,
      };
    });
  }, [traffic, assets]);

  // the flasher pattern last written to night.flash (see the frame loop)
  const flashSig = useRef(-1);
  // night: streetlight glows + pools, flashing LC lamps, vehicle lamps
  const night = useMemo(() => {
    const glowItems = [];
    const poolItems = [];
    for (const l of net.lights) {
      const hx = l.x + l.lx * 2.55;
      const hz = l.z + l.lz * 2.55;
      glowItems.push({ x: hx, y: 7.6, z: hz, size: 4.5, color: '#ffb766' });
      poolItems.push({ x: hx, y: 0.08, z: hz, size: 16, color: '#ffb05a' });
    }
    // twin red flashers on each boom post (visible by day too)
    const flashItems = [];
    if (crossings) {
      net.crossings.forEach((lc, i) => {
        const c = crossings.list[i];
        const world = ({ x, y, z }) => ({ x: lc.x - lc.lz * x - lc.lx * z, y, z: lc.z + lc.lx * x - lc.lz * z });
        for (const f of c.flash) flashItems.push({ ...world(f), size: 1.4, color: '#ff2a1a' });
        for (const l of c.lamps) {
          glowItems.push({ ...world(l), size: 4, color: '#fff0d8' });
          poolItems.push({ ...world(l), y: lc.yAt(lc.gateUp) + 0.02, size: 15, color: '#ffe6c0' });
        }
        glowItems.push({ ...world(c.porch), size: 1.8, color: '#ffd9a0' });
        poolItems.push({ ...world(c.porch), y: 0.12, size: 9, color: '#ffd9a0' });
      });
    } else for (const f of furniture) {
      for (const post of [f.postUp, f.postDown]) {
        const c = Math.cos(post.yaw);
        const sn = -Math.sin(post.yaw);
        for (const z of [-0.35, 0.35]) flashItems.push({ x: post.x + sn * 0 + Math.sin(post.yaw) * z, y: 2.25, z: post.z + Math.cos(post.yaw) * z, size: 1.4, color: '#ff2a1a' });
        void c;
      }
    }
    const flashMat = createGlowMaterial({ manual: true });
    flashSig.current = -1; // a new flasher mesh must be written on the next shut (its matrices are fresh)
    return {
      glows: makeGlowMesh(glowItems, createGlowMaterial()),
      pools: makeGlowMesh(poolItems, createPoolMaterial({ strength: 0.6 }), { ground: true }),
      veh: makeGlowMesh([], createGlowMaterial({ day: 0.0, night: 1.1 }), { maxCount: traffic.vehicles.length * 4 }),
      flash: makeGlowMesh(flashItems, flashMat),
    };
  }, [net, traffic, furniture, crossings]);
  // vehicle lamp colours and per-slot cache (only upload ranges whose transforms/kinds changed)
  const vehLamps = useMemo(() => {
    const maxSlots = night.veh.instanceMatrix.count;
    return {
      head: new THREE.Color('#fff1cf'),
      tail: new THREE.Color('#ff2a14'),
      last: new Float64Array(maxSlots * 4),
      kind: new Int8Array(maxSlots).fill(-1),
      dMatrix: dirtyTracker(night.veh.instanceMatrix),
      dColor: dirtyTracker(night.veh.instanceColor),
    };
  }, [night]);

  useEffect(
    () =>
      onEnvironmentChange((env) => {
        // lamps look "off" by day and blaze at night
        assets.mats.lamp.color.setScalar(0.55 + 1.9 * env.lamps);
      }),
    [assets],
  );

  useEffect(
    () => () => {
      for (const m of Object.values(assets.mats)) m.dispose();
      for (const g of Object.values(assets.vehicles)) Object.values(g).forEach((x) => x.dispose());
      Object.values(assets.streetlight).forEach((x) => x.dispose());
      [assets.gateCabin, assets.gateBoom, assets.gatePost, assets.whistleBoard].forEach((g) => g.dispose());
    },
    [assets],
  );
  useEffect(
    () => () => {
      net.surfaces.forEach((g) => g.dispose());
      net.markings.forEach((g) => g.dispose());
    },
    [net],
  );
  useEffect(
    () => () => {
      for (const m of Object.values(night)) {
        disposeGlowMaterial(m.material);
        m.dispose();
      }
    },
    [night],
  );
  useEffect(
    () => () => {
      for (const f of fleet) {
        f.body.dispose();
        f.lamp?.dispose();
      }
    },
    [fleet],
  );

  const lightItems = useMemo(() => net.lights.map((l) => ({ x: l.x, y: 0, z: l.z, yaw: l.yaw })), [net]);

  const booms = useRef([]);
  const drops = useRef([]);
  const gates = useRef(net.crossings.map(() => ({ angle: 1.35, closing: false })));
  const o = useMemo(() => ({ x: 0, z: 0, yaw: 0 }), []);
  const bounds = useMemo(() => laneBounds(net.lanes), [net]);
  // reused every frame: the bell state the audio engine reads, and the stop lines handed to the IDM
  const gateOut = useMemo(
    () => ({
      lcState: net.crossings.map((lc) => ({ s: lc.s, closing: false })),
      stops: Object.fromEntries(net.crossings.flatMap((lc) => [[lc.laneA, NO_STOPS], [lc.laneB, NO_STOPS]])),
    }),
    [net],
  );
  // near = drawn and stepped every frame; far = not drawn, stepped at 5 Hz with the time saved up
  const rate = useRef({ saved: 0, hidden: null });

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const playerS = game.renderDistance;
    const { lcState, stops } = gateOut;
    let anyShut = false;
    for (let i = 0; i < net.crossings.length; i++) {
      const lc = net.crossings[i];
      // Is any train approaching or on this level crossing?
      let closing = false;
      // Gates stay shut until the REAR of the player's train has cleared the
      // crossing (it used to be the front only, so road traffic drove through
      // the coaches). Reversing, the rear is the end approaching the crossing.
      const playerRear = playerS - formation.totalLength;
      if (lc.s > playerRear - 30 && lc.s < playerS + lc.closeAhead) closing = true;
      if ((game.train.direction ?? 1) < 0 && lc.s > playerRear - lc.closeAhead && lc.s < playerS + 30) closing = true;
      if (game.aiTrains) {
        for (let a = 0; a < game.aiTrains.length; a++) {
          const ai = game.aiTrains[a];
          if (ai.state !== 'running') continue;
          const aiDist = ai.front - lc.s;
          if (aiDist > -ai.length - 30 && aiDist < lc.closeAhead) closing = true;
        }
      }
      // MT2: trains on the extra running lines (Rich scenery), either direction
      if (rich && game.extraAi) {
        for (let a = 0; a < game.extraAi.length; a++) {
          const ai = game.extraAi[a];
          if (ai.state !== 'running') continue;
          const ahead = ai.dir * (lc.s - ai.front); // the crossing's distance ahead of its front
          if (ahead > -ai.length - 30 && ahead < lc.closeAhead) closing = true;
        }
      }
      const g = gates.current[i];
      g.closing = closing;
      g.angle += ((closing ? 0 : 1.35) - g.angle) * Math.min(1, dt * 1.8);
      lcState[i].closing = closing;
      // gates count as a red light for road traffic from the moment they start to close
      if (closing || g.angle < 1.2) {
        anyShut = true;
        stops[lc.laneA] = net.stops[lc.laneA];
        stops[lc.laneB] = net.stops[lc.laneB];
      } else {
        stops[lc.laneA] = NO_STOPS;
        stops[lc.laneB] = NO_STOPS;
      }
      const fx = Math.cos(lc.heading);
      const fz = Math.sin(lc.heading);
      const pivot = crossings?.list[i].boom;
      const px = pivot ? pivot[0].x : 3.5;
      for (let k = 0; k < 2; k++) {
        const d = drops.current[i * 2 + k];
        if (!d) continue;
        d.visible = g.angle < 1; // red drops fold up as boom lifts
        d.scale.y = Math.max(0.05, 1 - g.angle);
      }
      const up = booms.current[i * 2];
      if (up) {
        up.position.set(lc.x + lc.lx * lc.gateUp + fx * px, pivot ? pivot[0].y : 1.25, lc.z + lc.lz * lc.gateUp + fz * px);
        _quat.setFromAxisAngle(_up, -lc.heading + Math.PI);
        _qRot.setFromAxisAngle(_zAxis, g.angle);
        up.quaternion.copy(_quat).multiply(_qRot);
      }
      const down = booms.current[i * 2 + 1];
      if (down) {
        down.position.set(lc.x + lc.lx * lc.gateDown - fx * px, pivot ? pivot[1].y : 1.25, lc.z + lc.lz * lc.gateDown - fz * px);
        _quat.setFromAxisAngle(_up, -lc.heading);
        _qRot.setFromAxisAngle(_zAxis, g.angle);
        down.quaternion.copy(_quat).multiply(_qRot);
      }
    }
    sceneRefs.lcState = lcState; // the audio engine rings the nearest crossing's bell
    // alternating red flashers while any gate is closing/closed
    const blink = Math.floor(state.clock.elapsedTime * 2.5) % 2;
    let flashIntensity = 0;
    if (anyShut) {
      // which crossings are shut, and which flasher lamp is lit: the sprites are rewritten
      // and uploaded only when that pattern changes (twice a second at most)
      let bits = 0;
      for (let i = 0; i < net.crossings.length; i++) {
        if (gates.current[i].closing || gates.current[i].angle < 1.2) bits |= 1 << i;
      }
      const sig = blink + 2 * bits;
      if (sig !== flashSig.current) {
        flashSig.current = sig;
        // per-crossing on/off by scaling the sprites (cheap: few instances)
        let k = 0;
        for (let i = 0; i < net.crossings.length; i++) {
          const on = ((bits >> i) & 1) === 1;
          for (let j = 0; j < 4; j++) {
            night.flash.getMatrixAt(k, _mat);
            _mat.decompose(_pos, _quat, _v);
            const lit = on && (j % 2 === blink);
            _v.setScalar(lit ? 1.4 : 0.0001);
            night.flash.setMatrixAt(k++, _mat.compose(_pos, _quat, _v));
          }
        }
        night.flash.instanceMatrix.needsUpdate = true;
      }
      flashIntensity = 0.9 + 1.2 * envState.lamps;
    } else {
      flashSig.current = -1; // rewrite on the next shut
    }
    night.flash.material.uniforms.uIntensity.value = flashIntensity;
    // additive layers at zero brightness add nothing: skip their draw calls (and overdraw) by day
    night.flash.material.visible = flashIntensity > 0.001;
    night.glows.visible = night.glows.material.uniforms.uIntensity.value > 0.001;
    night.pools.visible = night.pools.material.uniforms.uIntensity.value > 0.001;

    const shutStops = anyShut ? stops : undefined;
    const lit = envState.lamps > 0.05;
    const cam = state.camera.position;
    const drawR = quality.sceneryDistance + CULL_MARGIN;
    // Is any vehicle (or, at night, any vehicle lamp) possibly in view?
    const reach = lit ? Math.max(drawR, Math.min(GLOW_RANGE, state.camera.far)) : drawR;
    const r = rate.current;
    if (distanceToRoad(bounds, cam.x, cam.z) > reach) {
      // Far from every road: nothing to draw. Keep the traffic moving at 5 Hz
      // (same total time, saved up), so it is where it should be on return.
      r.saved += dt;
      if (r.saved >= FAR_STEP) {
        stepTraffic(traffic, r.saved, shutStops);
        r.saved = 0;
      }
      if (r.hidden !== fleet) {
        r.hidden = fleet; // hide once (again if the fleet is rebuilt while far)
        for (const f of fleet) {
          f.body.count = 0;
          f.body.visible = false;
          if (f.lamp) {
            f.lamp.count = 0;
            f.lamp.visible = false;
          }
        }
        night.veh.count = 0;
        night.veh.visible = false;
      }
      return;
    }
    r.hidden = null;
    stepTraffic(traffic, r.saved + dt, shutStops); // first frame back also uses up the saved time
    r.saved = 0;

    // Draw the vehicles within drawR (packed into the first slots); lamps glow at night
    const drawR2 = drawR * drawR;
    const glowMax = night.veh.instanceMatrix.count - 4;
    let gi = 0;
    for (let fi = 0; fi < fleet.length; fi++) {
      const f = fleet[fi];
      let n = 0;
      for (let vi = 0; vi < f.list.length; vi++) {
        const veh = f.list[vi];
        if (!veh.active) continue;
        const lane = net.lanes[veh.lane];
        if (veh.d - veh.length / 2 > lane.length) continue; // left the lane, waiting to re-enter
        lane.sample(veh.d, o);
        if (veh.kerb) {
          // to the left of the lane: local −Z in world is (−sin yaw, 0, −cos yaw)
          o.x -= Math.sin(o.yaw) * KERB_SHIFT;
          o.z -= Math.cos(o.yaw) * KERB_SHIFT;
        }
        let y = 0.05;
        if (lane.crossing) {
          const cr = lane.crossing;
          y = cr.yAt(cr.dir < 0 ? cr.hi - veh.d : cr.lo + veh.d);
        }
        if (lit && !veh.kerb && gi < glowMax && Math.abs(o.x - cam.x) + Math.abs(o.z - cam.z) < GLOW_RANGE) {
          const reachL = veh.length / 2 + 0.1;
          const c = Math.cos(o.yaw);
          const sn = -Math.sin(o.yaw); // local +X in world = (cos yaw, 0, −sin yaw)
          const sideX = -sn; // local +Z in world = (sin yaw, 0, cos yaw)
          const sideZ = c;
          const wide = veh.type === 'bike' || veh.type === 'auto' || veh.type === 'scooter' ? 0 : 0.7;
          if (wide) {
            gi = vehicleLamps(night.veh, vehLamps, gi, o.x, y, o.z, c, sn, reachL, -sideX * wide, -sideZ * wide);
            gi = vehicleLamps(night.veh, vehLamps, gi, o.x, y, o.z, c, sn, reachL, sideX * wide, sideZ * wide);
          } else {
            gi = vehicleLamps(night.veh, vehLamps, gi, o.x, y, o.z, c, sn, reachL, 0, 0);
          }
        }
        const dx = o.x - cam.x;
        const dz = o.z - cam.z;
        if (dx * dx + dz * dz > drawR2) continue;
        // slot n: rewrite only if it now holds another vehicle or the vehicle moved
        const j = n * 4;
        if (f.slotVeh[n] !== vi || f.last[j] !== o.x || f.last[j + 1] !== y || f.last[j + 2] !== o.z || f.last[j + 3] !== o.yaw) {
          if (f.slotVeh[n] !== vi) {
            f.slotVeh[n] = vi;
            const col = f.body.instanceColor.array;
            col[n * 3] = f.rgb[vi * 3];
            col[n * 3 + 1] = f.rgb[vi * 3 + 1];
            col[n * 3 + 2] = f.rgb[vi * 3 + 2];
            markDirty(f.dColor, n, n);
          }
          f.last[j] = o.x;
          f.last[j + 1] = y;
          f.last[j + 2] = o.z;
          f.last[j + 3] = o.yaw;
          _pos.set(o.x, y, o.z);
          _quat.setFromAxisAngle(_up, o.yaw);
          _mat.compose(_pos, _quat, _scale);
          f.body.setMatrixAt(n, _mat);
          markDirty(f.dBody, n, n);
          if (f.lamp) {
            f.lamp.setMatrixAt(n, _mat);
            markDirty(f.dLamp, n, n);
          }
        }
        n++;
      }
      f.body.count = n;
      f.body.visible = n > 0;
      flushDirty(f.body.instanceMatrix, f.dBody);
      flushDirty(f.body.instanceColor, f.dColor);
      if (f.lamp) {
        f.lamp.count = n;
        f.lamp.visible = n > 0;
        flushDirty(f.lamp.instanceMatrix, f.dLamp);
      }
    }
    night.veh.count = gi;
    night.veh.visible = gi > 0;
    if (gi) {
      flushDirty(night.veh.instanceMatrix, vehLamps.dMatrix);
      flushDirty(night.veh.instanceColor, vehLamps.dColor);
    }
  });

  const far = quality.sceneryDistance;
  return (
    <group>
      {/* the road network sits at its own (level) base height */}
      <group position={[0, terrain.roadBase, 0]}>
      {net.surfaces.map((geo, i) => (
        <mesh key={`road${i}`} geometry={geo} material={surface.road} receiveShadow />
      ))}
      {net.markings.map((geo, i) => (
        <mesh key={`mk${i}`} geometry={geo} material={surface.marking} />
      ))}
      <ChunkedInstances items={lightItems} geometry={assets.streetlight.body} material={assets.mats.vc} cellSize={600} maxDistance={far} />
      <ChunkedInstances items={lightItems} geometry={assets.streetlight.lamp} material={assets.mats.lamp} cellSize={600} maxDistance={far} />
      {Object.values(night).map((m, i) => (
        <primitive key={`n${i}`} object={m} />
      ))}

      {crossings && net.crossings.map((lc, i) => (
        <group key={`lcr${i}`}>
          <mesh position={[lc.x, 0, lc.z]} rotation={[0, -lc.heading, 0]} geometry={crossings.list[i].fixed} material={crossingMat} receiveShadow castShadow />
          {furniture[i].boards.map((wb, k) => (
            <mesh key={k} position={[wb.x, 0, wb.z]} rotation={[0, wb.yaw, 0]} geometry={crossings.board} material={crossingMat} />
          ))}
          {[0, 1].map((k) => (
            <group key={`b${k}`} ref={(el) => (booms.current[i * 2 + k] = el)}>
              <mesh geometry={crossings.boom} material={crossingMat} castShadow />
              <mesh ref={(el) => (drops.current[i * 2 + k] = el)} geometry={crossings.drops} material={crossingMat} />
            </group>
          ))}
        </group>
      ))}
      {!crossings && furniture.map((f, i) => (
        <group key={`lc${i}`}>
          <mesh position={[f.cabin.x, 0, f.cabin.z]} rotation={[0, f.cabin.yaw, 0]} geometry={assets.gateCabin} material={assets.mats.vc} receiveShadow castShadow />
          {f.boards.map((wb, k) => (
            <mesh key={k} position={[wb.x, 0, wb.z]} rotation={[0, wb.yaw, 0]} geometry={assets.whistleBoard} material={assets.mats.vc} />
          ))}
          <mesh position={[f.postUp.x, 0, f.postUp.z]} rotation={[0, f.postUp.yaw, 0]} geometry={assets.gatePost} material={assets.mats.vc} castShadow />
          <mesh position={[f.postDown.x, 0, f.postDown.z]} rotation={[0, f.postDown.yaw, 0]} geometry={assets.gatePost} material={assets.mats.vc} castShadow />
          {[0, 1].map((k) => (
            <group key={`b${k}`} ref={(el) => (booms.current[i * 2 + k] = el)}>
              <mesh geometry={assets.gateBoom} material={assets.mats.vc} castShadow />
            </group>
          ))}
        </group>
      ))}

      {fleet.map((f) => (
        <group key={f.type}>
          <primitive object={f.body} />
          {f.lamp && <primitive object={f.lamp} />}
        </group>
      ))}
      </group>
    </group>
  );
}
