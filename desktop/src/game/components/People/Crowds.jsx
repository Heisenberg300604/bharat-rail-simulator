// People: passengers waiting on every platform face, walkers pacing the
// platforms, people on the benches, red-shirted porters with head-loads,
// customers at the chai stall, bystanders waiting at the level-crossing gates,
// and village children who wave when the train goes by.
//
// Each group is a single InstancedMesh animated on the GPU (see
// world/models/people.js). The CPU only updates three uniforms per frame and
// hides groups that are far from the camera.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { game, route, useGameValue, useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { STATIONS, DOWN_LINE_OFFSET, DOUBLE_LINE, LEVEL_CROSSINGS, TUNNELS, BRIDGES } from '../../config/gameConfig.js';
import { mainLine } from '../../world/trackLayout.js';
import { terrain } from '../../world/terrain.js';
import { seededRandom } from '../../world/geometry.js';
import { onEnvironmentChange } from '../../world/environment.js';
import { buildPersonGeometry, createPeopleMaterial, makeCrowdMesh, beatEnds, randomPerson, ANIM, ANIM2, SEATED, PERSON_REACH } from '../../world/models/people.js';
import { buildPersonGeometryFar, buildPersonGeometryNear } from '../../world/models/peopleGeometry.js';
import { getFloorPlan } from '../../world/floorPlans.js';
import { amenitiesFor } from '../../routes/stationRules.js';
import { getRichPeopleCells, getRichPeopleVersion, subscribeRichPeople } from '../../world/richScenery.js';
import { PLATFORM_TOP } from '../Stations/Station.jsx';
import { platformSpan } from '../../routes/stationLayouts.js';

const zOf = (lat) => -lat; // station-local frame: x along the track, z to the right
const faceZ = (dir) => (dir > 0 ? -Math.PI / 2 : Math.PI / 2); // yaw that turns local +X towards ±Z

function stationPeople(station, density, seed) {
  const rand = seededRandom(seed);
  const L = station.platformEnd - station.platformStart;
  const canopy = Math.min(station.layout.canopy, L - 60);
  const busy = station.crowd ?? (station.size === 'major' ? 0.95 : 0.75);
  const out = [];
  const y = PLATFORM_TOP;
  const TRACK_Z = [0, ...(DOUBLE_LINE ? [DOWN_LINE_OFFSET] : []), ...station.layout.tracks.map((t) => t.offset)].map(zOf);
  const PLATFORMS = station.layout.platforms;

  for (const [pfIndex, pf] of PLATFORMS.entries()) {
    const [px0, px1] = platformSpan(station, pfIndex); // Kharagpur: only PF1 is the long one
    const z0 = Math.min(zOf(pf.lat[0]), zOf(pf.lat[1]));
    const z1 = Math.max(zOf(pf.lat[0]), zOf(pf.lat[1]));
    const zm = (z0 + z1) / 2;
    const edges = [z0, z1].filter((e) => TRACK_Z.some((tz) => Math.abs(tz - e) < 2.5));

    // 1. Waiting passengers in little groups behind the yellow line, facing the track
    for (const edge of edges) {
      const inward = edge === z0 ? 1 : -1;
      const groups = Math.round(18 * density * busy);
      for (let g = 0; g < groups; g++) {
        const cx = (rand() - 0.5) * canopy * 1.15;
        const n = 1 + Math.floor(rand() * 3);
        for (let k = 0; k < n; k++) {
          const person = randomPerson(rand);
          const chatting = n > 1 && rand() < 0.35;
          out.push({
            x: cx + (rand() - 0.5) * 2.2,
            y,
            z: edge + inward * (1.15 + rand() * 0.95),
            yaw: chatting ? rand() * Math.PI * 2 : faceZ(-inward) + (rand() - 0.5) * 0.7,
            person,
            anim: person.scale < 0.75 && rand() < 0.6 ? ANIM.wave : ANIM.stand,
            phase: rand(),
          });
        }
      }
    }

    // 2. Walkers (and porters) pacing up and down between the canopy posts and the edge
    const walkers = Math.round(13 * density * busy);
    for (let i = 0; i < walkers; i++) {
      const person = randomPerson(rand, rand() < 0.18 ? 'porter' : undefined);
      const range = 18 + rand() * 60;
      const forward = rand() < 0.5;
      const lo = px0 + 12;
      const hi = px1 - 12;
      const x = forward ? lo + rand() * Math.max(1, hi - lo - range) : hi - rand() * Math.max(1, hi - lo - range);
      out.push({
        x,
        y,
        z: zm + (rand() < 0.5 ? -1 : 1) * (1.5 + rand() * 0.55),
        yaw: forward ? 0 : Math.PI,
        person,
        anim: ANIM.walk,
        speed: person.headLoad ? 0.75 + rand() * 0.25 : 0.85 + rand() * 0.6,
        range,
        phase: rand(),
      });
    }

    // 3. People sitting on the back-to-back benches
    for (let x = -canopy / 2 + 15; x < canopy / 2; x += 28) {
      for (const side of [1, -1]) {
        if (rand() > 0.6 * Math.min(1, density + 0.3)) continue;
        const n = rand() < 0.4 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const person = randomPerson(rand, rand() < 0.5 ? 'woman' : 'man');
          person.headLoad = 0;
          person.bag = 0;
          out.push({ x: x + (n === 2 ? (k - 0.5) * 0.9 : (rand() - 0.5) * 0.8), y, z: zm + side * 0.22, yaw: faceZ(side), person, anim: ANIM.sit, phase: rand() });
        }
      }
    }

    // 4. Chai stall: vendor behind the counter, a few customers
    out.push({ x: -28, y, z: zm, yaw: faceZ(1), person: randomPerson(rand, 'man'), anim: ANIM.stand, phase: rand() });
    for (let k = 0; k < Math.round(3 * density + 0.5); k++) {
      const side = rand() < 0.5 ? 1 : -1;
      out.push({ x: -28 + (rand() - 0.5) * 3.2, y, z: zm + side * (1.8 + rand() * 0.4), yaw: faceZ(-side), person: randomPerson(rand), anim: ANIM.stand, phase: rand() });
    }
  }
  return out;
}


// ---------------------------------------------------------------- people v2
// LIVING_WORLD_PLAN L1 (setting people: 'real'). People stand and walk around
// what is on the platform (the station builder's floor plan), keep a personal
// gap, walk in lanes that never cross a bench, post, stall or stair, and get
// lamp light only where there are lamps (`light`, 0..1).

/** Free-space test on one platform: floor blocks (inflated) + people already placed. */
function platformSpace(blocks, zLo, zHi) {
  const placed = [];
  return {
    placed,
    free(x, z, r = 0.3) {
      if (z - r < zLo || z + r > zHi) return false;
      for (const [a, b, c, d] of blocks) if (x + r > a && x - r < b && z + r > c && z - r < d) return false;
      for (const p of placed) if ((p.x - x) ** 2 + (p.z - z) ** 2 < (r + p.r) ** 2) return false;
      return true;
    },
    take(x, z, r = 0.3) {
      placed.push({ x, z, r });
    },
  };
}

/** Free x-intervals of a walking lane at z (half-width hw), between x0 and x1. */
function laneIntervals(blocks, z, hw, x0, x1) {
  const cuts = blocks.filter(([, , c, d]) => z + hw > c && z - hw < d).map(([a, b]) => [a, b]).sort((p, q) => p[0] - q[0]);
  const out = [];
  let x = x0;
  for (const [a, b] of cuts) {
    if (a > x) out.push([x, Math.min(a, x1)]);
    x = Math.max(x, b);
    if (x >= x1) break;
  }
  if (x < x1) out.push([x, x1]);
  return out.filter(([a, b]) => b - a > 6);
}

const IDLE = [ANIM2.stand, ANIM2.stand, ANIM2.stand, ANIM2.stand, ANIM2.phone, ANIM2.hips, ANIM2.watch, ANIM2.stand];

function stationPeopleV2(station, density, seed, floor, real) {
  const rand = seededRandom(seed);
  const L = station.platformEnd - station.platformStart;
  const busy = station.crowd ?? (station.size === 'major' ? 0.95 : 0.75);
  const out = [];
  const y = PLATFORM_TOP;
  const TRACK_Z = [0, ...(DOUBLE_LINE ? [DOWN_LINE_OFFSET] : []), ...station.layout.tracks.map((t) => t.offset)].map(zOf);
  const am = amenitiesFor(real ? station.category ?? null : null);
  const blocksAll = (floor?.blocks ?? []).map(([a, b, c, d]) => [a - 0.3, b + 0.3, c - 0.3, d + 0.3]);

  for (const [pfIndex, pf] of station.layout.platforms.entries()) {
    const [px0, px1] = platformSpan(station, pfIndex);
    const z0 = Math.min(zOf(pf.lat[0]), zOf(pf.lat[1]));
    const z1 = Math.max(zOf(pf.lat[0]), zOf(pf.lat[1]));
    const zm = (z0 + z1) / 2;
    const W = z1 - z0;
    const C = real ? Math.max(20, Math.min(station.layout.canopy, px1 - px0 - 60, am.canopyMax)) : Math.min(station.layout.canopy, L - 60);
    const lightAt = (x) => (Math.abs(x) < C / 2 + 1 ? 1 : 0.55); // tube lights under the canopy, lamp posts beyond
    const edges = [z0, z1].filter((e) => TRACK_Z.some((tz) => Math.abs(tz - e) < 2.5));
    // keep 1.05 m from a track edge (behind the yellow line), 0.4 m from a wall side
    const zLo = z0 + (edges.includes(z0) ? 1.05 : 0.4);
    const zHi = z1 - (edges.includes(z1) ? 1.05 : 0.4);
    const blocks = blocksAll.filter(([a, b, c, d]) => d > z0 - 0.5 && c < z1 + 0.5 && b > px0 && a < px1);
    const space = platformSpace(blocks, zLo, zHi);
    const xMin = px0 + 10;
    const xMax = px1 - 10;

    // 1. Seated on the benches (both sides of the back-to-back bench)
    for (const seat of floor?.seats ?? []) {
      if (Math.abs(seat.z - zm) > 0.5 || seat.x < px0 || seat.x > px1) continue;
      for (const side of [1, -1]) {
        if (rand() > 0.6 * Math.min(1, density + 0.3)) continue;
        const n = rand() < 0.4 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const person = randomPerson(rand, rand() < 0.5 ? 'woman' : 'man');
          person.headLoad = 0;
          person.bag = 0;
          const x = seat.x + (n === 2 ? (k - 0.5) * 0.9 : (rand() - 0.5) * 0.8);
          out.push({ x, y, z: seat.z + side * 0.22, yaw: faceZ(side), person, anim: ANIM.sit, phase: rand(), light: lightAt(x) });
        }
      }
    }

    // 2. The stall: vendor inside, customers at the counter facing it
    for (const st of floor?.stalls ?? []) {
      if (Math.abs(st.z - zm) > 0.5 || st.x < px0 || st.x > px1) continue;
      out.push({ x: st.x + 0.3, y, z: st.z, yaw: faceZ(rand() < 0.5 ? 1 : -1), person: randomPerson(rand, 'man'), anim: ANIM.stand, phase: rand(), light: 1 });
      for (let k = 0; k < Math.round(3 * density + 0.5); k++) {
        const side = rand() < 0.5 ? 1 : -1;
        const x = st.x + (rand() - 0.5) * 3.4;
        const z = st.z + side * (1.6 + rand() * 0.3);
        if (!space.free(x, z)) continue;
        space.take(x, z);
        out.push({ x, y, z, yaw: faceZ(-side), person: randomPerson(rand), anim: rand() < 0.3 ? ANIM2.chat : ANIM.stand, phase: rand(), light: 1 });
      }
    }

    // 3. Walkers (and porters) in lanes that no furniture crosses; each has its own stretch
    const laneOff = W >= 7 ? [1.9, -1.9] : W >= 5 ? [1.25] : [];
    const lanes = laneOff
      .map((o) => zm + o)
      .filter((z) => z - 0.3 > zLo - 0.6 && z + 0.3 < zHi + 0.6)
      .map((z) => ({ z, free: laneIntervals(blocks, z, 0.3, xMin, xMax) }));
    const walkers = lanes.length ? Math.round(13 * density * busy) : 0;
    for (let i = 0; i < walkers; i++) {
      const lane = lanes[i % lanes.length];
      lane.free.sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
      const iv = lane.free[0];
      if (!iv) continue;
      const len = iv[1] - iv[0];
      const range = Math.min(len - 2, 18 + rand() * 60);
      if (range < 6) continue;
      const start = iv[0] + 1 + rand() * (len - 2 - range);
      lane.free.splice(0, 1, ...[[iv[0], start - 1], [start + range + 1, iv[1]]].filter(([a, b]) => b - a > 6));
      const person = randomPerson(rand, rand() < 0.18 ? 'porter' : undefined);
      const forward = rand() < 0.5;
      out.push({
        x: forward ? start : start + range,
        y,
        z: lane.z,
        yaw: forward ? 0 : Math.PI,
        person,
        anim: ANIM.walk,
        speed: person.headLoad ? 0.75 + rand() * 0.25 : 0.85 + rand() * 0.6,
        range,
        phase: rand(),
        light: 0.8,
      });
      blocks.push([start - 0.4, start + range + 0.4, lane.z - 0.35, lane.z + 0.35]); // nobody stands in a walker's lane
    }

    // 4. Waiting passengers in little groups behind the yellow line, facing the track
    for (const edge of edges) {
      const inward = edge === z0 ? 1 : -1;
      const zA = edge + inward * 1.05;
      const depth = Math.min(0.9, Math.max(0.3, W * 0.12));
      const groups = Math.round(18 * density * busy);
      for (let g = 0; g < groups; g++) {
        const cx = (rand() - 0.5) * C * 1.15;
        const n = 1 + Math.floor(rand() * 3);
        for (let k = 0; k < n; k++) {
          const person = randomPerson(rand);
          let placed = null;
          for (let tries = 0; tries < 8 && !placed; tries++) {
            const x = cx + (rand() - 0.5) * (2.2 + tries * 0.5);
            const z = zA + inward * (0.3 + rand() * depth);
            if (x > xMin && x < xMax && space.free(x, z)) placed = { x, z };
          }
          if (!placed) continue;
          space.take(placed.x, placed.z);
          const chatting = n > 1 && rand() < 0.35;
          const child = person.scale < 0.75;
          out.push({
            x: placed.x,
            y,
            z: placed.z,
            yaw: chatting ? rand() * Math.PI * 2 : faceZ(-inward) + (rand() - 0.5) * 0.7,
            person,
            anim: child && rand() < 0.6 ? ANIM.wave : chatting ? ANIM2.chat : IDLE[Math.floor(rand() * IDLE.length)],
            phase: rand(),
            light: lightAt(placed.x),
          });
        }
      }
    }

    // 5. ST2: families sitting on their luggage or on the floor beside it (floor.squats from the station
    //    builder). Own random stream, so the people above keep their places. The seated pose sits at bench
    //    height; on the floor it is lowered by 0.46 m (the legs then go into the platform, as if folded).
    const r5 = seededRandom(seed * 7919 + pfIndex * 131 + 5);
    for (const sq of floor?.squats ?? []) {
      if (sq.x < px0 || sq.x > px1 || sq.z < z0 || sq.z > z1) continue;
      if (r5() > Math.min(1, density + 0.35)) continue;
      const person = randomPerson(r5, r5() < 0.55 ? 'woman' : r5() < 0.3 ? 'child' : 'man');
      person.headLoad = 0;
      person.bag = 0;
      const pose = [ANIM.sit, SEATED.phone, SEATED.doze, SEATED.fold, ANIM.sit][Math.floor(r5() * 5)];
      out.push({ x: sq.x, y: sq.onLuggage ? y : y - 0.46, z: sq.z, yaw: faceZ(sq.side) + (r5() - 0.5) * 0.5, person, anim: pose, phase: r5(), light: lightAt(sq.x) });
    }
  }
  return out;
}

// --- near crowd: the people closest to the camera are drawn with the detailed model
const NEAR_MAX = 64;
const NEAR_IN = 55;
const NEAR_OUT = 65;

/** Where a person is now (local to its crowd), following the walker's beat as the shader does. */
function localNow(pp, t, out) {
  let travel = 0;
  if (pp.anim === ANIM.walk) {
    const sp = Math.max(pp.speed ?? 0, 0.1);
    const tw = (pp.range ?? 0) / sp;
    const tt = 0.9;
    const per = 2 * (tw + tt);
    const u = ((t + (pp.phase ?? 0) * 37) % per + per) % per;
    travel = u < tw ? u * sp : u < tw + tt ? pp.range : u < 2 * tw + tt ? pp.range - (u - tw - tt) * sp : 0;
  }
  const yaw = pp.yaw ?? 0;
  return out.set(pp.x + Math.cos(yaw) * travel, pp.y, pp.z - Math.sin(yaw) * travel);
}

/**
 * The near crowd. Its geometry holds the detailed person followed by the far (box) person: the
 * main pass draws the detailed one, the shadow pass only the far one (~600 instead of ~3.2k
 * triangles per person; the same codes and joints, so the same depth material animates it).
 */
function makeNearCrowd(nearGeometry, farGeometry, material) {
  const geometry = mergeGeometries([nearGeometry, farGeometry]);
  const nNear = nearGeometry.attributes.position.count;
  const nFar = farGeometry.attributes.position.count;
  geometry.setDrawRange(0, nNear);
  const mesh = new THREE.InstancedMesh(geometry, material, NEAR_MAX);
  const attr = (n) => new THREE.InstancedBufferAttribute(new Float32Array(NEAR_MAX * n), n);
  for (const [name, n] of [['aTop', 3], ['aBottom', 3], ['aSkin', 3], ['aAnim', 4], ['aFlags', 3], ['aStyle', 4], ['aHide', 1]]) {
    const a = attr(n);
    a.setUsage(THREE.DynamicDrawUsage);
    mesh.geometry.setAttribute(name, a);
  }
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.boundingSphere = new THREE.Sphere(); // empty until updateNearCrowd picks people (world space)
  mesh.castShadow = true; // real shadows for the nearest people (shadow box is 180 m)
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = material.userData.depth;
  mesh.onBeforeShadow = () => geometry.setDrawRange(nNear, nFar);
  mesh.onAfterShadow = () => geometry.setDrawRange(0, nNear);
  mesh.userData.slots = []; // [{ mesh, i, key }]
  mesh.userData.nextSlots = [];
  return mesh;
}

const KEY_STRIDE = 1048576;
const _v = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _m4b = new THREE.Matrix4();
const _box = new THREE.Box3();
const _ends = []; // scratch beat-end pairs for updateNearCrowd, one per chosen person
const _prevKeys = new Set();
const _touchedMeshes = new Set();
const _cand = [];
const _candPool = [];
const _cmpCand = (a, b) => a.d - b.d;

/** Pick the nearest people, hide them in their far crowd and draw them in the near one. */
function updateNearCrowd(near, groups, cam, t) {
  const slots = near.userData.slots;
  _prevKeys.clear();
  for (let s = 0; s < slots.length; s++) _prevKeys.add(slots[s].key);
  _cand.length = 0;
  let candCount = 0;
  const in2 = NEAR_IN * NEAR_IN;
  const out2 = NEAR_OUT * NEAR_OUT;
  for (const g of groups) {
    if (!g.visible) continue;
    const mesh = g.children[0];
    const people = mesh?.userData.people;
    if (!people) continue;
    if (g.userData.center && cam.distanceTo(g.userData.center) > (g.userData.extent ?? Infinity) + NEAR_OUT) continue;
    g.updateWorldMatrix(true, false);
    const baseKey = (mesh.userData.crowdId ?? 0) * KEY_STRIDE;
    for (let i = 0; i < people.length; i++) {
      localNow(people[i], t, _v).applyMatrix4(g.matrixWorld);
      const d = _v.distanceToSquared(cam);
      const key = baseKey + i;
      if (d < in2 || (d < out2 && _prevKeys.has(key))) {
        let entry = _candPool[candCount];
        if (!entry) entry = _candPool[candCount] = { mesh: null, i: 0, d: 0, key: 0 };
        entry.mesh = mesh;
        entry.i = i;
        entry.d = d;
        entry.key = key;
        _cand.push(entry);
        candCount++;
      }
    }
  }
  if (_cand.length > 1) _cand.sort(_cmpCand);
  const chosenCount = Math.min(NEAR_MAX, _cand.length);
  // same people in the same slots (the usual case between picks): nothing to upload
  if (chosenCount === slots.length) {
    let same = true;
    for (let k = 0; k < chosenCount; k++) {
      if (_cand[k].key !== slots[k].key) {
        same = false;
        break;
      }
    }
    if (same) return;
  }
  // un-hide the previous ones, hide the new ones
  _touchedMeshes.clear();
  for (let s = 0; s < slots.length; s++) {
    const sl = slots[s];
    sl.mesh.geometry.attributes.aHide.array[sl.i] = 0;
    _touchedMeshes.add(sl.mesh);
  }
  const ga = near.geometry.attributes;
  const nextSlots = near.userData.nextSlots;
  nextSlots.length = chosenCount;
  for (let k = 0; k < chosenCount; k++) {
    const c = _cand[k];
    const src = c.mesh.geometry.attributes;
    for (const name of ['aTop', 'aBottom', 'aSkin', 'aAnim', 'aFlags', 'aStyle']) {
      const n = src[name].itemSize;
      ga[name].array.set(src[name].array.subarray(c.i * n, c.i * n + n), k * n);
    }
    c.mesh.getMatrixAt(c.i, _m4);
    near.setMatrixAt(k, _m4b.multiplyMatrices(c.mesh.parent.matrixWorld, _m4));
    src.aHide.array[c.i] = 1;
    _touchedMeshes.add(c.mesh);
    let rec = nextSlots[k];
    if (!rec) rec = nextSlots[k] = { mesh: null, i: 0, key: 0 };
    rec.mesh = c.mesh;
    rec.i = c.i;
    rec.key = c.key;
  }
  for (const m of _touchedMeshes) m.geometry.attributes.aHide.needsUpdate = true;
  for (const name of ['aTop', 'aBottom', 'aSkin', 'aAnim', 'aFlags', 'aStyle']) ga[name].needsUpdate = true;
  near.instanceMatrix.needsUpdate = true;
  near.count = chosenCount;
  // bounds (world space) over every animated position of the chosen people, for frustum culling
  // in both the main and the shadow pass; they stay valid until the next change of people
  _box.makeEmpty();
  for (let k = 0; k < chosenCount; k++) {
    const c = _cand[k];
    if (!_ends[k]) _ends[k] = [new THREE.Vector3(), new THREE.Vector3()]; // scratch pair, grown once
    const [a, b] = _ends[k];
    const w = c.mesh.parent.matrixWorld;
    beatEnds(c.mesh.userData.people[c.i], a, b);
    a.applyMatrix4(w);
    b.applyMatrix4(w);
    _box.expandByPoint(a).expandByPoint(b);
  }
  const bs = near.boundingSphere;
  if (_box.isEmpty()) bs.makeEmpty();
  else {
    _box.getCenter(bs.center);
    let reach = 0;
    for (let k = 0; k < chosenCount; k++) reach = Math.max(reach, bs.center.distanceTo(_ends[k][0]), bs.center.distanceTo(_ends[k][1]));
    bs.radius = PERSON_REACH + reach;
  }
  near.userData.slots = nextSlots;
  near.userData.nextSlots = slots;
}

/** Route positions of waving children (the audio plays their shouts as the train passes). */
export const KID_SPOTS = [];

/** World-space people beside the line: level-crossing bystanders and waving village kids. */
function tracksidePeople(density) {
  const rand = seededRandom(404);
  const out = [];
  const p = {};
  const at = (s, lat, person, anim, light = 0.3) => {
    mainLine.sample(s, p);
    const x = p.x + p.lx * lat;
    const z = p.z + p.lz * lat;
    // face the track: local +X → towards lateral 0
    const dx = -p.lx * Math.sign(lat);
    const dz = -p.lz * Math.sign(lat);
    out.push({ x, y: terrain.groundY(s, lat), z, yaw: Math.atan2(-dz, dx) + (rand() - 0.5) * 0.5, person, anim, phase: rand(), light });
  };
  for (const lc of LEVEL_CROSSINGS) {
    // waiting at both gates, on both sides of the road
    for (const lat of [8.5, -14]) {
      for (const ds of [-5.5, 5.5]) {
        const n = 1 + Math.floor(rand() * 2 * density + 0.5);
        for (let k = 0; k < n; k++) at(lc.s + ds + (rand() - 0.5) * 2, lat + Math.sign(lat) * rand() * 2.5, randomPerson(rand), ANIM.stand);
      }
      at(lc.s + 7.5, lat, randomPerson(rand, 'child'), ANIM.wave);
    }
    // the gateman in his blue uniform, standing by the lodge facing the track
    at(lc.s - 9, 6.8, { top: '#2f4a7a', bottom: '#2f4a7a', skin: '#8d5524', sari: 0, headLoad: 0, bag: 0, scale: 1 }, ANIM.stand);
  }
  // village children by the line (never in a tunnel, on a bridge or in the sea)
  KID_SPOTS.length = 0;
  const L = mainLine.length;
  const spots = Math.round(7 * Math.max(0.5, density) * (L / 8000));
  for (let i = 0; i < spots; i++) {
    const s = 1500 + rand() * (L - 3000);
    const lat = (rand() < 0.5 ? 1 : -1) * (13 + rand() * 10);
    if (STATIONS.some((st) => s > st.platformStart - 500 && s < st.platformEnd + 500)) continue;
    if (TUNNELS.some((t) => s > t.from - 150 && s < t.to + 150) || BRIDGES.some((b) => s > b.from - 80 && s < b.to + 80)) continue;
    if (terrain.underwater(s, lat) || Math.abs(terrain.groundY(s, lat) - terrain.groundY(s, 0)) > 4) continue;
    const n = 2 + Math.floor(rand() * 3);
    if (!KID_SPOTS.includes(Math.round(s))) KID_SPOTS.push(Math.round(s));
    for (let k = 0; k < n; k++) at(s + (rand() - 0.5) * 6, lat + (rand() - 0.5) * 3, randomPerson(rand, rand() < 0.75 ? 'child' : undefined), ANIM.wave, 0.06);
  }
  return out;
}

const TRACKSIDE_CELL = 1000; // m
const TRACKSIDE_SEEN = 2000; // m: a person is under a pixel beyond this (1080p)

/** Furthest reach of a crowd from c (horizontal), walker beats included. */
const extentOf = (people, c) => people.reduce((m, pp) => Math.max(m, Math.hypot(pp.x - c.x, pp.z - c.z) + (pp.range ?? 0)), 0);

let _nextCrowdMeshId = 1;

function crowdMaker(geometry, material, v2) {
  const script = STATIONS[0]?.regionalScript;
  return (people, sc = script) => {
    const m = makeCrowdMesh(people, geometry, material, { v2, script: sc });
    m.receiveShadow = v2; // shaded under the canopy like the platform (no sunlit "glow")
    m.userData.crowdId = _nextCrowdMeshId++;
    return m;
  };
}

/** World-space people grouped by square cells of `size` metres. */
function cellsOf(people, size) {
  const cells = new Map();
  for (const pp of people) {
    const k = `${Math.floor(pp.x / size)},${Math.floor(pp.z / size)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(pp);
  }
  return cells.values();
}

/** A group holding one world-space crowd, with the centre and extent the distance culling uses. */
function cellGroup(people, mesh) {
  const g = new THREE.Group();
  g.add(mesh);
  const c = people.reduce((v, pp) => v.add(new THREE.Vector3(pp.x, pp.y, pp.z)), new THREE.Vector3()).multiplyScalar(1 / people.length);
  g.userData.center = c;
  g.userData.extent = extentOf(people, c);
  return g;
}

function disposeCrowds(groups) {
  for (const g of groups) for (const m of g.children) m.geometry.dispose();
}

export default function Crowds() {
  const quality = useQuality();
  const enabled = useGameValue((s) => s.settings.crowd);
  // people v2 (LIVING_WORLD_PLAN L1) unless the player chose the original people
  // or the preset forces Classic (Ultra Low)
  const v2 = useGameValue((s) => s.settings.people) !== 'classic' && !quality.forceClassic;
  const stationsMode = useGameValue((s) => s.settings.stations) !== 'classic' ? 'real' : 'classic';
  const geometry = useMemo(() => (v2 ? buildPersonGeometryFar() : buildPersonGeometry()), [v2]);
  const nearGeometry = useMemo(() => (v2 ? buildPersonGeometryNear() : null), [v2]);
  const material = useMemo(() => {
    const m = createPeopleMaterial({ v2 });
    sceneRefs.setupCsmMaterial?.(m);
    return m;
  }, [v2]);
  // near people: own program (no contact disc) + a shadow-map material, same uniforms
  const nearMaterial = useMemo(() => {
    if (!v2) return null;
    const m = createPeopleMaterial({ v2, near: true, uniforms: material.userData.uniforms });
    sceneRefs.setupCsmMaterial?.(m);
    return m;
  }, [v2, material]);
  useEffect(
    () =>
      onEnvironmentChange((env) => {
        const u = material.userData.uniforms;
        if (v2) {
          u.uFill.value = 0.07 - 0.04 * env.night; // soft bounce light by day, almost none at night
          u.uLamp.value = 0.34 * env.lamps * env.night; // lamp light, only where there are lamps (aStyle.w)
        } else u.uFill.value = 0.06 + 0.3 * env.lamps * env.night;
      }),
    [material, v2],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      nearGeometry?.dispose();
      material.dispose();
      nearMaterial?.userData.depth.dispose();
      nearMaterial?.dispose();
    },
    [geometry, nearGeometry, material, nearMaterial],
  );

  const villagerVer = useSyncExternalStore(subscribeRichPeople, getRichPeopleVersion);
  // Station and trackside crowds, and the villagers' crowds, are built separately: Scenery
  // publishes the villagers after mount, and that must not rebuild every station crowd.
  const stationGroups = useMemo(() => {
    const density = quality.crowdDensity;
    const crowd = crowdMaker(geometry, material, v2);
    const list = STATIONS.map((st, i) => {
      const centerS = (st.platformStart + st.platformEnd) / 2;
      const pose = route.sample(centerS, {});
      const g = new THREE.Group();
      g.position.set(pose.x, st.elevation, pose.z);
      g.rotation.set(0, -pose.heading, 0);
      const people = v2 ? stationPeopleV2(st, density, 100 + i, getFloorPlan(st.id, stationsMode), stationsMode === 'real') : stationPeople(st, density, 100 + i);
      g.add(crowd(people, st.regionalScript));
      g.userData.center = new THREE.Vector3(pose.x, st.elevation, pose.z);
      g.userData.radius = 900;
      g.userData.extent = extentOf(people, { x: 0, z: 0 });
      return g;
    });
    // level-crossing bystanders and village kids, one crowd per 1 km patch (they used to be one
    // route-long crowd, always drawn); a patch shows while anyone in it is within TRACKSIDE_SEEN
    for (const people of cellsOf(tracksidePeople(density), TRACKSIDE_CELL)) {
      const g = cellGroup(people, crowd(people));
      g.userData.radius = TRACKSIDE_SEEN + g.userData.extent;
      list.push(g);
    }
    return list;
  }, [quality.crowdDensity, geometry, material, v2, stationsMode]);
  // rich scenery: build and dispose ONLY the InstancedMesh group for each streamed cell that uploaded or evicted
  const villagerCellsRef = useRef({ geometry: null, material: null, v2: null, cells: new Map(), pendingDispose: [] });
  const villagerGroups = useMemo(() => {
    const state = villagerCellsRef.current;
    const styleChanged = state.geometry !== geometry || state.material !== material || state.v2 !== v2;
    if (styleChanged) {
      for (const rec of state.cells.values()) state.pendingDispose.push(rec.group);
      state.cells.clear();
      state.geometry = geometry;
      state.material = material;
      state.v2 = v2;
    }
    const richCells = getRichPeopleCells();
    const radius = Math.min(quality.detailDistance, 650) + 450;
    for (const [cellIdx, rec] of state.cells) {
      if (!richCells.has(cellIdx)) {
        state.pendingDispose.push(rec.group);
        state.cells.delete(cellIdx);
      }
    }
    let crowd = null;
    for (const [cellIdx, src] of richCells) {
      const existing = state.cells.get(cellIdx);
      if (existing && existing.src === src) {
        existing.group.userData.radius = radius;
        continue;
      }
      if (existing) {
        state.pendingDispose.push(existing.group);
        state.cells.delete(cellIdx);
      }
      const filtered = [];
      for (let i = 0; i < src.length; i++) {
        const pp = src[i];
        if (pp.anim === undefined) continue;
        filtered.push(v2 ? { ...pp, light: pp.light ?? 0.1 } : pp);
      }
      if (!filtered.length) continue;
      crowd ??= crowdMaker(geometry, material, v2);
      const g = cellGroup(filtered, crowd(filtered));
      g.userData.radius = radius;
      state.cells.set(cellIdx, { src, group: g });
    }
    return Array.from(state.cells.values(), (rec) => rec.group);
  }, [quality.detailDistance, geometry, material, villagerVer, v2]);
  const groups = useMemo(() => [...stationGroups, ...villagerGroups], [stationGroups, villagerGroups]);
  const near = useMemo(() => (nearGeometry ? makeNearCrowd(nearGeometry, geometry, nearMaterial) : null), [nearGeometry, geometry, nearMaterial]);
  // per-crowd geometries (their own instance attributes; the person mesh's buffers are shared and
  // freed with `geometry`). The near crowd may still list people of a disposed crowd: harmless,
  // the next pick (≤ 0.2 s) drops them.
  useEffect(() => () => disposeCrowds(stationGroups), [stationGroups]);
  useEffect(() => {
    const stale = villagerCellsRef.current.pendingDispose;
    if (stale.length) {
      villagerCellsRef.current.pendingDispose = [];
      disposeCrowds(stale);
    }
  }, [villagerGroups]);
  useEffect(() => {
    const ref = villagerCellsRef.current;
    return () => {
      disposeCrowds(ref.pendingDispose);
      ref.pendingDispose = [];
      for (const rec of ref.cells.values()) disposeCrowds([rec.group]);
      ref.cells.clear();
    };
  }, []);
  useEffect(() => () => near?.geometry.dispose(), [near]);

  const pick = useRef({ at: 0, cam: new THREE.Vector3(1e9, 0, 0) });
  useFrame((state) => {
    const u = material.userData.uniforms;
    u.uTime.value = state.clock.elapsedTime;
    const loco = sceneRefs.locomotive;
    if (loco) u.uTrainPos.value.copy(loco.position);
    u.uTrainMoving.value = game.train.speedMps > 2 ? 1 : 0;
    const cam = state.camera.position;
    // distance culling here; three frustum-culls each visible crowd (bounds include the GPU animation)
    for (const g of groups) g.visible = enabled && (g.userData.radius === Infinity || cam.distanceTo(g.userData.center) < g.userData.radius);
    // the nearest people get the detailed model; re-picked 5×/s (walkers move ~0.3 m in that time)
    if (near) {
      const p = pick.current;
      const t = state.clock.elapsedTime;
      if (t - p.at > 0.2 || cam.distanceToSquared(p.cam) > 25) {
        p.at = t;
        p.cam.copy(cam);
        updateNearCrowd(near, groups, cam, t);
      }
      near.visible = enabled;
    }
  });

  return (
    <>
      {groups.map((g) => (
        <primitive key={g.uuid} object={g} />
      ))}
      {near && <primitive object={near} />}
    </>
  );
}
