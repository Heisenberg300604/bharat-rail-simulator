// Draws every rail vehicle in the world: our train (WAP-7 + 8 coaches),
// the dynamic AI trains on the DOWN line, and stationary parked trains.
//
// Performance design:
// - Each model is merged into one geometry per material (see ModelBuilder).
// - All coaches share InstancedMeshes per material, all bogies one, all
//   wheelsets one → the whole railway network is ~20 draw calls, independent of rake lengths.
// - Bogies and wheelsets are placed at their OWN position on the rails, so on
//   curves the wheels stay on the track while the body forms a chord.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { game, formation, useGameValue, useQuality, setLocoModelAvailable, kavachActive, setThrottleLever, setBrakeLever, toggleCabSwitch, cycleDirection, emergencyBrake, acknowledgeVcd, setInputFlag, richWorldOn } from '../../state/gameStore.js';
import { audioEngine } from '../../audio/audioEngine.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { COACH_DOORS, vanAt, vanTurned } from '../../config/gameConfig.js';
import { doorPose, planWalkers, walkerPose, alongPlatform, WALK } from '../../simulation/boarding.js';
import { FORMATION, COACH_TYPES, COACH_MODELS, COACH_MODEL_LOD_M, MODEL_LOAD_RADIUS_M, LIVERIES, PARKED_TRAINS, AI_TRAINS, EXTRA_TRAFFIC, TRACK, LOCOMOTIVES, STATIONS, consistFor, rakeCount, locoLength, firstCoachGap } from '../../config/gameConfig.js';
import { neededModelKeys, modelLoadRadius } from '../../state/modelNeeds.js';
import { useStickyKeys } from '../../state/useStickyKeys.js';
import { vehiclePose } from '../../simulation/routeMath.js';
import { lines, mainLine, downLine, extraLines, playerLine } from '../../world/trackLayout.js';
import { buildLocomotive, buildBogieFrame, buildWheelset, buildCoachExtras, buildRearEndIndicators, tailLampPosition, buildWagonProxy } from '../../world/models/trainModels.js';
import { getCoachVariants, coachVariantKey, vanModelParts, vanDecals } from '../../world/models/coaches.js';
import { buildCabInterior, buildCabMoving } from './CabInterior.jsx';
import { cheapFor } from '../../world/litMaterial.js';
import { buildCoachInterior, createInteriorMaterials, coachEye, COACH_LAYOUTS, INTERIOR_FLOOR, buildDoorway, doorEye, MODEL_LAYOUTS, modelCoachEye, modelDoorEye, modelSeats } from './CoachInterior.jsx';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildPersonGeometry, createPeopleMaterial, makeCrowdMesh, randomPerson, ANIM, SEATED, WALK_IN_PLACE } from '../../world/models/people.js';
import { buildPersonGeometryNear } from '../../world/models/peopleGeometry.js';
import { seededRandom } from '../../world/geometry.js';
import { loadMergedModel, measureLampAnchors, seatPantographToWire, ensureIndexed } from '../../world/models/loadGlbModel.js';
import { buildVbPantographRig, solveVbPantoRig, stepPantoLift, VB_PANTO_ARC_THRESHOLD } from '../../world/models/pantograph.js';
import { soloMaterials } from '../../world/models/soloMaterials.js';
import { trackLoad } from '../../state/loadSettle.js';
import { makeLiveryMaterial } from '../../world/models/coachLiveries.js';
import { createGlowMaterial, createBeamMesh, makeGlowMesh, setGlow, setStrip, createPoolMaterial, disposeGlowMaterial, headBeam } from '../../world/glow.js';
import { litAtStations, pickStation } from '../../world/stationLight.js';
import { bridgeAt } from '../../routes/activeRoute.js';
import { envState, onEnvironmentChange } from '../../world/environment.js';
import { assetUrl } from '../../assetUrl.js';

// Lamp positions in the locomotive's local frame (x forward, y up, z right)
// for the procedural stand-in; loaded models use LOCOMOTIVES[id].lamps (or measureLampAnchors).
const HEADLAMP = [10.3, 4.05, 0];
const MARKERS = [
  [10.32, 2.35, 1.05],
  [10.32, 2.35, -1.05],
];
const DEFAULT_ANCHORS = { head: HEADLAMP, markers: MARKERS };
const _v = new THREE.Vector3();
const MAX_STRIPS = 96; // coaches that can cast window light onto ballast at once (N5)
const STRIP_RANGE = 320;

/** Retro-reflective paint (the X and the LV board): a little glow in its own colour. */
function makeReflectiveMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0 });
  m.customProgramCacheKey = () => 'brs-reflective';
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= diffuseColor.rgb;');
  };
  return m;
}

// Licensed WAP-7 model (CC-BY-4.0, see docs/ASSET_CREDITS.md). Until it has
// loaded — or if it fails — the procedural locomotive is shown instead.
// Shadow-map stand-in: draws nothing in the main pass, casts the shadow of a detailed GLB coach
const SHADOW_ONLY_MAT = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const locoUrl = (id) => assetUrl(`models/locomotive/${LOCOMOTIVES[id].model}`);
const CAB_WARM = new THREE.Color('#ffd8a0'); // cab light tint on the walls
// Early-Z (opaque list order = renderOrder first): the cab / the coach you are in draw before
// everything, the rest of the train before the world (0), the sky last (10). Transparent
// meshes keep 0, so the order of glass, glows and rain among themselves is unchanged.
const ORDER_INSIDE = -2;
const ORDER_TRAIN = -1;
const opaqueOrder = (material, order) => (material?.transparent ? 0 : order);
const wrapCsmRef = (m) => {
  if (m) sceneRefs.setupCsmMaterial?.(m);
};
function wrapCsmMaterials(mats) {
  for (const m of mats) if (m) sceneRefs.setupCsmMaterial?.(m);
}

/** The next frame (or 50 ms, if frames are not running): spreads texture uploads over frames. */
const nextFrame = () =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, 50);
    requestAnimationFrame(() => {
      clearTimeout(t);
      resolve();
    });
  });

/**
 * Before a newly loaded model is first drawn (it can arrive mid-run): upload its textures, one
 * per frame, compile its shaders (plain and instanced, against the live scene's lights and
 * fog) with `compileAsync`, which waits for parallel compilation where the GPU supports it, then
 * upload its buffers with one off-screen draw. Without a renderer yet (loading screen) this does
 * nothing: SimulationDriver compiles and uploads the scene on its first frame. Never throws.
 */
async function warmModel(parts) {
  const { gl, scene, camera } = sceneRefs;
  if (!gl || !scene || !camera) return;
  try {
    const textures = new Set();
    for (const p of parts) for (const k of Object.keys(p.material)) if (p.material[k]?.isTexture) textures.add(p.material[k]);
    for (const t of textures) {
      gl.initTexture(t);
      await nextFrame();
    }
    const group = new THREE.Group();
    const instanced = [];
    const seenPairs = new Set();
    for (const p of parts) {
      if (p.shadowOnly || !p.geometry || !p.material) continue;
      const pairKey = `${p.geometry.id}:${p.material.id}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      sceneRefs.setupCsmMaterial?.(p.material);
      const im = new THREE.InstancedMesh(p.geometry, p.material, 1);
      instanced.push(im);
      for (const m of [new THREE.Mesh(p.geometry, p.material), im]) {
        m.receiveShadow = true;
        m.frustumCulled = false;
        group.add(m);
      }
    }
    if (gl.compileAsync) await gl.compileAsync(group, camera, scene);
    // Vertex/index buffers are uploaded on a first draw: draw it once, 100 km below the world (far
    // beyond the far plane, so no pixel), inside the real scene so the programs compiled above match
    group.position.y = -1e5;
    scene.add(group);
    try {
      await nextFrame();
      await nextFrame();
    } finally {
      scene.remove(group); // never left behind in the scene
      for (const im of instanced) im.dispose(); // frees only its instance buffer (geometry/material are the model's)
    }
  } catch (err) {
    console.info('Model warm-up skipped:', err?.message ?? err);
  }
}

// Per-vehicle matrix cache (updateAll): every recompute gets a new number from this counter, so a
// slot that still holds (vehicle, version) needs no rewrite, even across a rebuilt vehicle list
let poseVersion = 0;
const BIRD_LOD_FACTOR = 3.5; // bird's eye: detailed coaches to 350–525 m (player's train only)
const ZERO = new Float32Array(16); // a zero-scale matrix (cheap procedural parts hidden in place)

/**
 * Write a 16-float matrix into one instance slot, unless the slot already holds it: `token` says
 * whose matrix it is (vehicle and part), `ver` which pose. Marks the mesh dirty for upload.
 */
function writeSlot(mesh, slot, src, token, ver) {
  const u = mesh.userData;
  if (!u.slotTok) {
    const n = mesh.instanceMatrix.count;
    u.slotTok = new Float64Array(n).fill(-2);
    u.slotVer = new Float64Array(n);
  }
  if (u.slotTok[slot] === token && u.slotVer[slot] === ver) return;
  u.slotTok[slot] = token;
  u.slotVer[slot] = ver;
  mesh.instanceMatrix.array.set(src, slot * 16);
  u.dirty = true;
}
/** Write into the next free slot of a packed mesh (`userData.n`, reset every pass). */
function pushSlot(mesh, src, token, ver) {
  const u = mesh.userData;
  if (u.n >= mesh.instanceMatrix.count) return;
  writeSlot(mesh, u.n++, src, token, ver);
}

/**
 * Where everything is right now, for "load another train's model once it is near"
 * (state/modelNeeds.js). Read from the mutable `game` about once a second (useStickyKeys).
 */
function nearNow() {
  return {
    playerS: game.train.routeDistance,
    radius: modelLoadRadius(game.screen, MODEL_LOAD_RADIUS_M),
    aiFrontOf: (i) => game.aiTrains?.[i]?.front ?? AI_TRAINS[i]?.startFront,
  };
}

// L4 B2: boarding doors on the player's train (docs/LIVING_WORLD_PLAN.md §7). One instanced box mesh for the
// dark doorways and one for the door leaves (livery colour per instance): 2 draw calls, only while doors are open.
const DOOR_SLOTS = 80; // 4 doors × 18 ICF coaches (longest rake, RAKE_LIMITS) + spare
const DOOR_OPEN_S = 1.4; // seconds for a door to open or shut
const _dq = new THREE.Quaternion();
const _dp = new THREE.Vector3();
const _ds = new THREE.Vector3();
const _dm = new THREE.Matrix4();
const _dc = new THREE.Color();

/** COACH_DOORS entry of a vehicle of the player's train, or null (vans, wagons, ordinary locos). */
function boardingDoorsOf(v) {
  if (!v.isPlayer && !v.isRearCab) return null;
  if (v.kind === 'coach') {
    if (v.van === 'eog') return null;
    if (v.type === 'vb' && v.livery === 'vandeBharatOrange') return COACH_DOORS.vbOrange;
    return COACH_DOORS[v.van ? `${v.type}-${v.van}` : v.type] ?? null;
  }
  if (v.kind === 'locomotive' && LOCOMOTIVES[v.model]?.trainset) return v.model === 'vbOrange' ? COACH_DOORS.vbOrangeCab : COACH_DOORS.vbCab;
  return null;
}

export const FRAME_PRIORITY_TRAIN = -2; // after the simulation (-3), before cameras (-1)

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qs = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);
const _axis = new THREE.Vector3(0, 0, 1);
const _c = new THREE.Color();
const _qp = new THREE.Quaternion();
/** Yaw about +Y, then pitch about the vehicle's own Z (nose up on a rising gradient). */
function orient(q, yaw, pitch) {
  q.setFromAxisAngle(_up, yaw);
  if (pitch) q.multiply(_qp.setFromAxisAngle(_axis, pitch));
  return q;
}

/**
 * Running-gear spec of a loco model (FORMATION.locomotive with the bogie spacing scaled to the
 * model's length), made once per model instead of a new object per loco per frame. Keyed by the
 * FORMATION.locomotive object too, so a replaced base spec can never serve a stale copy.
 */
const _locoSpecs = new WeakMap();
function locoSpec(model) {
  const base = FORMATION.locomotive;
  let byModel = _locoSpecs.get(base);
  if (!byModel) _locoSpecs.set(base, (byModel = new Map()));
  let spec = byModel.get(model);
  // a loco may state its real bogie centres (VB: 14.9 m); otherwise scaled from the WAP-7's by length
  if (!spec) byModel.set(model, (spec = { ...base, bogieSpacing: LOCOMOTIVES[model]?.bogieSpacing ?? base.bogieSpacing * (locoLength(model) / base.length) }));
  return spec;
}

/** Extra fields of coach `i` in a rake of `count`: its van kind (vanAt) and heading (vans face outwards). */
function endVan(type, livery, i, count, reverse) {
  const van = vanAt(type, livery, i, count);
  return { van, reverseHeading: vanTurned(van, i) ? !reverse : reverse };
}

/**
 * Builds the list of all rail vehicles:
 * 1. Player train (locomotive + 8 coaches on UP main)
 * 2. Stationary parked trains at station platforms
 * 3. Dynamic AI trains operating on the DOWN main line
 */
function buildVehicleList(coachSetting, playerLoco = 'wap7', count = consistFor(coachSetting).count) {
  const list = [];
  const consist = { ...consistFor(coachSetting), count }; // count: the player's chosen rake length (rakeCount)
  const playerType = consist.type;
  const playerLivery = consist.livery;

  // 1. Player train on main line (locomotive + coaches with proper spacing per coach type)
  const L = locoLength(playerLoco);
  list.push({
    kind: 'locomotive',
    type: 'locomotive',
    line: playerLine ?? mainLine,
    offset: L / 2,
    dynamic: true,
    isPlayer: true,
    livery: 'wap7',
    model: playerLoco,
    reverseHeading: false,
  });

  const playerSpec = COACH_TYPES[playerType] || COACH_TYPES.lhb;
  const playerGap = playerSpec.gap ?? FORMATION.couplingGap;
  let playerBack = L;
  for (let i = 0; i < consist.count; i++) {
    playerBack += i === 0 ? firstCoachGap(playerLoco, playerType) : playerGap; // couplers meet the loco's
    list.push({
      kind: playerSpec.model ? 'glb' : 'coach', // wagons with a licensed model (e.g. BCNA) are drawn from it
      type: playerType,
      line: playerLine ?? mainLine,
      offset: playerBack + playerSpec.length / 2,
      dynamic: true,
      isPlayer: true,
      livery: playerLivery,
      ...endVan(playerType, playerLivery, i, consist.count, false), // luggage/generator vans at both ends
    });
    playerBack += playerSpec.length;
  }
  // a trainset (Vande Bharat) ends with a second driving car, turned round. Drawn like another train's
  // loco (instanced), so the player's own loco, cab and lamps are untouched; it shows red tail lamps.
  if (consist.rearCab) {
    const RL = locoLength(consist.rearCab);
    playerBack += firstCoachGap(consist.rearCab, playerType);
    list.push({ kind: 'locomotive', type: 'locomotive', line: playerLine ?? mainLine, offset: playerBack + RL / 2, dynamic: true, isRearCab: true, livery: LOCOMOTIVES[consist.rearCab].livery ?? 'wap7', model: consist.rearCab, reverseHeading: true });
    playerBack += RL;
  }
  // goods trains end with the guard's brake van
  if (consist.brakeVan) {
    const van = COACH_TYPES[consist.brakeVan];
    list.push({ kind: 'glb', isVan: true, type: consist.brakeVan, line: playerLine ?? mainLine, offset: playerBack + playerGap + van.length / 2, dynamic: true, isPlayer: true, reverseHeading: false });
  }

  // 2. Parked trains at station yards
  for (const pt of PARKED_TRAINS) {
    const line = lines.find((l) => l.id === pt.line);
    if (!line) continue;
    let back = 0;
    const L = locoLength(pt.loco ?? 'wap7');
    list.push({ kind: 'locomotive', type: 'locomotive', line, centerS: pt.frontS - L / 2, livery: 'wap7', model: pt.loco ?? 'wap7', reverseHeading: false });
    back = L;
    const ptType = pt.type || 'lhb';
    const ct = COACH_TYPES[ptType] || COACH_TYPES.lhb;
    const gap = ct.gap ?? FORMATION.couplingGap;
    for (let i = 0; i < pt.coaches; i++) {
      back += i === 0 ? firstCoachGap(pt.loco ?? 'wap7', ptType) : gap;
      let livery = pt.livery;
      if (livery === 'contrast') livery = playerLivery === 'lhb' ? 'lhbBlue' : 'lhb';
      list.push({
        kind: 'coach',
        type: ptType,
        line,
        centerS: pt.frontS - back - ct.length / 2,
        livery,
        ...endVan(ptType, livery, i, pt.coaches, false),
      });
      back += ct.length;
    }
    if (ptType === 'boxn') list.push({ kind: 'glb', isVan: true, type: 'bvzi', line, centerS: pt.frontS - back - gap - COACH_TYPES.bvzi.length / 2, reverseHeading: false });
  }

  // 3. AI Trains (DOWN main or UP express overtake on mainLine)
  const aiDefs = game.aiTrains ?? AI_TRAINS;
  aiDefs.forEach((def, aiIdx) => {
    const isUp = def.dir === 1;
    const aiLine = isUp ? mainLine : downLine;
    if (!aiLine) return;
    const ct = COACH_TYPES[def.type] || COACH_TYPES.lhb;
    const gap = ct.gap ?? 0.5;
    const L = locoLength(def.loco ?? 'wap7');

    // AI Locomotive (leading end)
    list.push({
      kind: 'locomotive',
      type: 'locomotive',
      line: aiLine,
      dynamic: true,
      isAi: true,
      aiDir: isUp ? 1 : -1,
      aiIndex: aiIdx,
      offsetFromFront: L / 2,
      livery: 'wap7',
      model: def.loco ?? 'wap7',
      reverseHeading: !isUp,
    });

    let back = L;
    for (let i = 0; i < def.coaches; i++) {
      back += i === 0 ? firstCoachGap(def.loco ?? 'wap7', def.type) : gap;
      list.push({
        kind: 'coach',
        type: def.type,
        line: aiLine,
        dynamic: true,
        isAi: true,
        aiDir: isUp ? 1 : -1,
        aiIndex: aiIdx,
        offsetFromFront: back + ct.length / 2,
        livery: def.livery,
        ...endVan(def.type, def.livery, i, def.coaches, !isUp),
      });
      back += ct.length;
    }
    if (def.type === 'boxn') list.push({ kind: 'glb', isVan: true, type: 'bvzi', line: aiLine, dynamic: true, isAi: true, aiDir: isUp ? 1 : -1, aiIndex: aiIdx, offsetFromFront: back + gap + COACH_TYPES.bvzi.length / 2, reverseHeading: !isUp });
  });

  // 4. MT2: AI trains on the extra running lines, either direction (drawn with Rich scenery only;
  // hidden while waiting/gone). `centerS` is only where modelNeeds looks for them.
  EXTRA_TRAFFIC.forEach((def, xi) => {
    const line = extraLines[def.line];
    if (!line) return;
    const ct = COACH_TYPES[def.type] || COACH_TYPES.lhb;
    const gap = ct.gap ?? 0.5;
    const loco = def.loco ?? 'wap7';
    const L = locoLength(loco);
    const rev = def.dir !== 1; // running down: turned round, like the down-line AI trains
    const common = { line, dynamic: true, isExtra: true, aiIndex: xi, centerS: def.startFront, reverseHeading: rev };
    list.push({ ...common, kind: 'locomotive', type: 'locomotive', offsetFromFront: L / 2, livery: 'wap7', model: loco });
    let back = L;
    for (let i = 0; i < def.coaches; i++) {
      back += i === 0 ? firstCoachGap(loco, def.type) : gap;
      list.push({ ...common, kind: 'coach', type: def.type, offsetFromFront: back + ct.length / 2, livery: def.livery, ...endVan(def.type, def.livery, i, def.coaches, rev) });
      back += ct.length;
    }
    if (def.type === 'boxn') list.push({ ...common, kind: 'glb', isVan: true, type: 'bvzi', offsetFromFront: back + gap + COACH_TYPES.bvzi.length / 2 });
  });

  return list;
}

function makeMaterials() {
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  return {
    paint: std({ roughness: 0.42, metalness: 0.15 }),
    paint2: std({ roughness: 0.45, metalness: 0.15 }),
    body: std({ roughness: 0.75, metalness: 0.2 }),
    glass: std({ roughness: 0.06, metalness: 0.75, envMapIntensity: 1.4 }),
    lamp: std({ emissive: '#fff3c4', emissiveIntensity: 0 }),
    running: std({ roughness: 0.6, metalness: 0.45 }),
    display: std({ emissive: '#58c8e8', emissiveIntensity: 0.35 }),
  };
}

// Outer painted carbody clearcoat upgrade (High/Ultra `quality.pbr`, player stock only).
const CLEARCOAT_SKIP_RE = /glass|window|lamp|light|booggy|bogie|wheel|axle|ironupper|coupler|buffer|rubber|shadow|interior|cab|seat|berth/i;
function isOuterPaintedCarbody(mat) {
  if (!mat || !mat.isMeshStandardMaterial || mat.transparent) return false;
  if ((mat.roughness ?? 1) < 0.15) return false;
  if (mat.userData?.lampIntensity != null) return false;
  if (mat.emissiveIntensity > 0 && !mat.emissiveMap) return false;
  return !CLEARCOAT_SKIP_RE.test(mat.name || '');
}
function upgradeToClearcoat(mat) {
  const phys = new THREE.MeshPhysicalMaterial();
  // Copy via MeshStandardMaterial prototype because MeshPhysicalMaterial.copy reads physical-only fields missing on Standard.
  THREE.MeshStandardMaterial.prototype.copy.call(phys, mat);
  phys.defines = { ...(mat.defines || {}), STANDARD: '', PHYSICAL: '' };
  phys.clearcoat = 0.45;
  phys.clearcoatRoughness = 0.22;
  if (Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile')) phys.onBeforeCompile = mat.onBeforeCompile;
  if (Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey')) phys.customProgramCacheKey = mat.customProgramCacheKey;
  phys.needsUpdate = true;
  return phys;
}
function applyClearcoatToParts(parts, map, created, eligibleFn = isOuterPaintedCarbody) {
  return parts.map((p) => {
    if (p.shadowOnly || !eligibleFn(p.material)) return p;
    let mat = map.get(p.material);
    if (!mat) {
      mat = upgradeToClearcoat(p.material);
      sceneRefs.setupCsmMaterial?.(mat);
      map.set(p.material, mat);
      created.push(mat);
    }
    return { ...p, material: mat };
  });
}


/**
 * The coach you are in, on the owner's model (plan I1/I2): drawn on its own in the
 * coach and door views. `fixed` = everything except the front-left door, merged by
 * material, with the middle berths FOLDED DOWN as backrests (as in the daytime on a
 * real 3-tier coach); `door` = the front-left door (it swings open in the door view);
 * its bounds and centre. Built once per model file; null without separate parts.
 */
const soloCoachCache = new WeakMap();
function soloCoachGeometry(m) {
  if (soloCoachCache.has(m)) return soloCoachCache.get(m);
  if (!m.nodes?.Door_FL || !m.rest) return null;
  const byMat = new Map();
  const add = (material, geometry) => {
    if (!byMat.has(material)) byMat.set(material, []);
    byMat.get(material).push(geometry);
  };
  for (const p of m.rest) add(p.material, p.geometry);
  for (const n of ['Door_FR', 'Door_RL', 'Door_RR']) for (const p of m.nodes[n] ?? []) add(p.material, p.geometry);
  for (const [name, parts] of Object.entries(m.nodes)) {
    if (!name.startsWith('Berth_M_')) continue;
    for (const p of parts) add(p.material, foldBerth(p.geometry, name.endsWith('_a')));
  }
  const fixed = [...byMat].map(([material, geos]) => {
    const geometry = mergeGeometries(geos, false);
    geometry.computeBoundingSphere();
    return { geometry, material };
  });
  const box = new THREE.Box3();
  for (const p of m.nodes.Door_FL) box.union((p.geometry.computeBoundingBox(), p.geometry.boundingBox));
  const out = { fixed, door: m.nodes.Door_FL, box, doorX: (box.min.x + box.max.x) / 2 };
  soloCoachCache.set(m, out);
  m.rest = null; // merged into `fixed`: don't keep a second copy of the coach
  return out;
}

/**
 * A middle berth folded down against its bay partition: it turns 90° about its
 * partition-side bottom edge (a = the front berth of a bay, its partition ahead).
 * The hangers above the slab (LHB) are left out: they hang loose on a real coach.
 */
function foldBerth(geo, front) {
  geo.computeBoundingBox();
  const b = geo.boundingBox;
  const src = geo.attributes;
  // triangle corners: through the index if there is one (the loader keeps models indexed)
  const index = geo.index;
  const vert = index ? (c) => index.getX(c) : (c) => c;
  const corners = index ? index.count : src.position.count;
  const keep = [];
  for (let t = 0; t < corners; t += 3) {
    if (Math.max(src.position.getY(vert(t)), src.position.getY(vert(t + 1)), src.position.getY(vert(t + 2))) < b.min.y + 0.12) keep.push(t);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src)) {
    const n = attr.itemSize;
    const a = new Float32Array(keep.length * 3 * n);
    keep.forEach((t, i) => {
      for (let v = 0; v < 3; v++) for (let c = 0; c < n; c++) a[(i * 3 + v) * n + c] = attr.getComponent(vert(t + v), c);
    });
    out.setAttribute(name, new THREE.BufferAttribute(a, n));
  }
  const xh = front ? b.max.x : b.min.x;
  const yh = b.min.y;
  out.applyMatrix4(new THREE.Matrix4().makeTranslation(xh, yh, 0).multiply(new THREE.Matrix4().makeRotationZ(front ? Math.PI / 2 : -Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(-xh, -yh, 0)));
  return ensureIndexed(out); // merged with the indexed rest of the coach (soloCoachGeometry)
}

/**
 * The passengers sitting around you. people 'real' (default): the detailed v2 person (faces, hair,
 * kurtas, saris folded over the lap), real shadows from the sun through the windows. 'classic': the
 * original v1 crowd, unchanged. Either way ONE draw call.
 */
function seatedCrowd(people, assets, peopleSetting) {
  if (peopleSetting === 'classic') return makeCrowdMesh(people, assets.personGeo, assets.personMat);
  // three to a berth (by day the middle- and upper-berth passengers sit on the lower one): shoulders
  // pulled in a little and each person a few cm forward or back, so neighbours' arms don't cross
  people = people.map((pp) => {
    const lean = (((Math.sin(pp.phase * 57.3 + 1.7) * 24634.6345) % 1) + 1) % 1;
    const dx = (lean - 0.5) * 0.09 * (Math.abs(pp.yaw ?? 0) > 1 ? -1 : 1);
    return { ...pp, x: pp.x + dx, squeeze: 0.88, anim: seatedPose(pp) };
  });
  const mesh = makeCrowdMesh(people, assets.personGeoV2, assets.personMatV2, { v2: true, script: STATIONS[0]?.regionalScript });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = assets.personMatV2.userData.depth;
  return mesh;
}
/**
 * What a passenger is doing (game assumption, from everyday sleeper-class journeys): about a third
 * sit with hands on the lap, a quarter read their phones, some watch the window, a few doze or fold
 * their arms. Picked from the person's phase, so no extra random draws and seats never move.
 * Window = the nearer side wall (|z|), seen in the person's own frame (yaw 0 faces +x).
 */
function seatedPose(pp) {
  const h = (Math.sin(pp.phase * 91.7 + 3.1) * 43758.5453) % 1;
  const r = h < 0 ? h + 1 : h;
  const windowLocal = Math.sign(pp.z || 1) * (Math.abs(pp.yaw ?? 0) > 1 ? -1 : 1);
  const lookWindow = windowLocal > 0 ? SEATED.lookRight : SEATED.lookLeft;
  if (pp.person.kind === 'child') return r < 0.55 ? lookWindow : ANIM.sit;
  if (r < 0.32) return ANIM.sit;
  if (r < 0.57) return SEATED.phone;
  if (r < 0.74) return lookWindow;
  if (r < 0.86) return SEATED.doze;
  return SEATED.fold;
}
/** Fill light for v2 passengers inside the coach (day light through the windows, tube lights at night). */
const COACH_PEOPLE_FILL = { day: 0.16, night: 0.1, lamp: 0.22 };

export default function Train() {
  const coachLivery = useGameValue((s) => s.settings.coachLivery);
  const playerLoco = useGameValue((s) => s.settings.locomotive) ?? 'wap7';
  const routeId = useGameValue((s) => s.routeId);
  const cameraMode = useGameValue((s) => s.cameraMode);
  const interiorSetting = useGameValue((s) => s.settings.interior) ?? 'classic';
  const peopleSetting = useGameValue((s) => s.settings.people) ?? 'real';
  // the active graphics preset, read by the frame loop through a ref (never React state per frame)
  const quality = useQuality();
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  const pbr = !!quality?.pbr && !quality?.cheapMaterials;
  const pbrRef = useRef(pbr);
  pbrRef.current = pbr;
  const rakeN = useGameValue((s) => rakeCount(s.settings.coachLivery, s.settings)); // coaches/wagons chosen in Settings
  const vehicles = useMemo(() => buildVehicleList(coachLivery, playerLoco, rakeN), [coachLivery, playerLoco, rakeN, routeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const playerVehicles = useMemo(() => vehicles.filter((v) => v.dynamic), [vehicles]);

  const assets = useMemo(() => {
    const loco = buildLocomotive();
    const out = {
      loco,
      cab: buildCabInterior(),
      interiors: { lhb: buildCoachInterior('lhb'), icf: buildCoachInterior('icf') },
      personGeo: buildPersonGeometry(),
      personMat: createPeopleMaterial(),
      // people v2 (setting people: 'real'): the detailed near person for the passengers around you
      personGeoV2: buildPersonGeometryNear(),
      personMatV2: createPeopleMaterial({ v2: true, near: true }),
      locoBogie: buildBogieFrame('loco'),
      lhbBogie: buildBogieFrame('coach'),
      icfBogie: buildBogieFrame('icf'),
      locoWheel: buildWheelset(FORMATION.locomotive.wheelRadius),
      coachWheel: buildWheelset(COACH_TYPES.lhb.wheelRadius),
      lhbExtras: buildCoachExtras(COACH_TYPES.lhb.gap, COACH_TYPES.lhb.length, 'lhb'),
      icfExtras: buildCoachExtras(COACH_TYPES.icf.gap, COACH_TYPES.icf.length, 'icf'),
      rearEnds: { lhb: buildRearEndIndicators('lhb'), icf: buildRearEndIndicators('icf'), boxn: buildRearEndIndicators('boxn'), van: buildRearEndIndicators('van'), ...Object.fromEntries(['lhb-eog', 'lhb-slr', 'icf-slr'].map((k) => [k, buildRearEndIndicators(k)])) },
      doorways: { lhb: buildDoorway('lhb'), icf: buildDoorway('icf') },
      reflectMat: makeReflectiveMaterial(),
      mats: makeMaterials(),
      locoMats: makeMaterials(),
      interiorMats: makeMaterials(),
    };
    wrapCsmMaterials([
      out.personMat,
      out.personMatV2,
      out.reflectMat,
      ...Object.values(out.mats),
      ...Object.values(out.locoMats),
      ...Object.values(out.interiorMats),
    ]);
    return out;
  }, []);

  // Night lighting: glow sprites + headlight beam for our loco, a flashing tail
  // lamp, and one dynamic glow layer for every other train's lamps.
  const lamps = useMemo(() => {
    const headMat = createGlowMaterial({ manual: true });
    const head = makeGlowMesh(
      [
        { x: HEADLAMP[0], y: HEADLAMP[1], z: HEADLAMP[2], size: 2.2, color: '#fff6e0' },
        ...MARKERS.map(([x, y, z]) => ({ x, y, z, size: 0.8, color: '#fff2d0' })),
      ],
      headMat,
    );
    head.frustumCulled = false;
    const tailMat = createGlowMaterial({ manual: true });
    const tail = makeGlowMesh([{ x: -0.1, y: 1.98, z: -0.8, size: 1.1, color: '#ff2a1a' }], tailMat);
    tail.frustumCulled = false;
    const beam = createBeamMesh(75, 10);
    beam.position.set(HEADLAMP[0] + 0.1, HEADLAMP[1] - 0.05, 0);
    beam.rotation.z = -0.05; // aimed slightly down at the track
    const othersMat = createGlowMaterial({ day: 0.15, night: 1.2 });
    const others = makeGlowMesh([], othersMat, { maxCount: 64 });
    others.frustumCulled = false;
    others.visible = false;
    const strips = makeGlowMesh([], createPoolMaterial({ strength: 0, fxStrength: 0.2, strip: true }), { ground: true, maxCount: MAX_STRIPS });
    for (let i = 0; i < MAX_STRIPS; i++) strips.instanceColor.setXYZ(i, 1, 0.74, 0.42);
    strips.instanceColor.needsUpdate = true;
    strips.frustumCulled = false;
    strips.visible = false;
    const othersCache = {
      vals: new Float32Array(64 * 4),
      colors: new Array(64).fill(''),
    };
    return { head, tail, beam, others, strips, othersCache };
  }, []);
  useEffect(
    () => () => {
      for (const m of [lamps.head, lamps.tail, lamps.others, lamps.strips]) {
        disposeGlowMaterial(m.material);
        m.dispose();
      }
      lamps.beam.geometry.dispose();
      lamps.beam.material.dispose();
    },
    [lamps],
  );

  useEffect(
    () => () => {
      const all = [
        assets.lhbExtras,
        assets.icfExtras,
        assets.locoBogie,
        assets.lhbBogie,
        assets.icfBogie,
        assets.locoWheel,
        assets.coachWheel,
        ...Object.values(assets.loco),
        ...Object.values(assets.cab),
        ...Object.values(assets.interiors.lhb),
        ...Object.values(assets.interiors.icf),
        assets.personGeo,
        assets.personGeoV2,
        ...Object.values(assets.rearEnds).flatMap((r) => Object.values(r)),
        ...Object.values(assets.doorways.lhb),
        ...Object.values(assets.doorways.icf),
      ];
      all.forEach((g) => g.dispose());
      [...Object.values(assets.mats), ...Object.values(assets.locoMats), ...Object.values(assets.interiorMats)].forEach((m) => m.dispose());
      [assets.personMat, assets.personMatV2, assets.personMatV2.userData.depth, assets.reflectMat].forEach((m) => m.dispose());
    },
    [assets],
  );

  // Coach-interior materials: their own memo, so the preset's cheapMaterials (Lambert body) can
  // change without rebuilding the train's geometry.
  const cheapInterior = cheapFor(quality);
  const interiorMaterials = useMemo(() => {
    const im = createInteriorMaterials({ cheap: cheapInterior });
    wrapCsmMaterials([im.body, im.glass, im.lamp]);
    return im;
  }, [cheapInterior]);
  useEffect(
    () => () => {
      const im = interiorMaterials;
      [im.body, im.glass, im.lamp].forEach((m) => m.dispose());
      im.dispose();
    },
    [interiorMaterials],
  );

  // Licensed GLB locomotives (see docs/ASSET_CREDITS.md). Until one has loaded
  // — or if it fails — the procedural locomotive stands in for it. Only the locos
  // this run draws (player, parked and AI trains) are downloaded: the player's at once,
  // another train's once it is within MODEL_LOAD_RADIUS_M (useStickyKeys, ~1×/s); a loco,
  // consist or route picked later loads what it newly needs (nothing is unloaded).
  const [glbModels, setGlbModels] = useState({});
  const neededLocos = useStickyKeys(
    () => neededModelKeys(vehicles, (v) => (v.kind === 'locomotive' && LOCOMOTIVES[v.model]?.model ? v.model : null), nearNow()),
    [vehicles],
  );
  const locoLoads = useRef(null);
  useEffect(() => {
    const st = { alive: true, requested: new Set(), disposables: [] };
    locoLoads.current = st;
    return () => {
      st.alive = false;
      st.disposables.forEach((d) => d.dispose());
    };
  }, []);
  useEffect(() => {
    const st = locoLoads.current;
    for (const id of neededLocos ? neededLocos.split(',') : []) {
      if (st.requested.has(id)) continue;
      st.requested.add(id);
      // tracked: the loading screen waits for it (state/loadSettle.js)
      trackLoad(
        loadMergedModel(locoUrl(id), { forwardAxis: 'z' })
          .then(async (m) => {
            if (!st.alive) return;
            // models that bring their own wheels (VB) set treadDrop like the GLB coaches: the treads on the
            // rail, not the flanges. Once only: the loader caches the parts.
            const drop = LOCOMOTIVES[id].treadDrop;
            if (drop) for (const p of m.parts) if (!p.geometry.userData.onTread) {
              p.geometry.translate(0, -drop, 0);
              p.geometry.computeBoundingBox();
              p.geometry.computeBoundingSphere();
              p.geometry.userData.onTread = true;
            }
            setLocoModelAvailable(id, true);
            // Seat raised pantograph head flush onto the 5.5 m overhead contact wire (body/wheels untouched).
            if (id !== 'wdm3d' && id !== 'vb' && id !== 'vbOrange') {
              const baseY = id === 'wcam1' ? 4.58 : id === 'wap4' ? 4.48 : 4.4;
              const anchor = seatPantographToWire(m.parts, { targetY: 5.5, baseY });
              if (anchor) sceneRefs.pantoAnchors[id] = anchor;
            }
            if (!LOCOMOTIVES[id].lamps) measureLampAnchors(m.parts); // measured (and cached) now, not in the render that shows it
            let clearcoatParts = null;
            let warmList = m.parts;
            if (pbrRef.current) {
              const ccMap = new Map();
              const rawParts = m.parts.map((p, i) => ({ key: `g${i}`, geometry: p.geometry, material: p.material, shared: p.material }));
              clearcoatParts = applyClearcoatToParts(rawParts, ccMap, st.disposables);
              warmList = [...m.parts, ...clearcoatParts];
            }
            await warmModel(warmList); // textures + shaders (including clearcoat MeshPhysicalMaterial) ready before first frame
            if (st.alive) setGlbModels((prev) => ({ ...prev, [id]: clearcoatParts ? { ...m, clearcoatParts } : m }));
          })
          // stand-in locos (e.g. WAP-5) have no file yet: they quietly keep the procedural body
          .catch((err) => !LOCOMOTIVES[id].standIn && console.warn(`${id} model failed to load, using procedural loco:`, err)),
      );
    }
  }, [neededLocos]);
  const allLocosLoaded = Object.keys(LOCOMOTIVES).every((id) => glbModels[id]);

  // Licensed rolling-stock models (BVZI brake van, BCNA covered wagon, BTPN tank wagon):
  // the COACH_TYPES entries with a `model` file that this run draws (once near), instanced per part
  const [stockModels, setStockModels] = useState({});
  const neededStock = useStickyKeys(
    () => neededModelKeys(vehicles, (v) => (v.kind === 'glb' && COACH_TYPES[v.type]?.model ? v.type : null), nearNow()),
    [vehicles],
  );
  const stockLoads = useRef(null);
  useEffect(() => {
    const st = { alive: true, requested: new Set() };
    stockLoads.current = st;
    return () => {
      st.alive = false;
    };
  }, []);
  useEffect(() => {
    const st = stockLoads.current;
    for (const type of neededStock ? neededStock.split(',') : []) {
      if (st.requested.has(type)) continue;
      st.requested.add(type);
      trackLoad(
        loadMergedModel(assetUrl(`models/stock/${COACH_TYPES[type].model}`), { forwardAxis: 'z' })
          .then(async (m) => {
            await warmModel(m.parts);
            if (st.alive) setStockModels((prev) => ({ ...prev, [type]: m }));
          })
          .catch((err) => console.warn(`${type} model failed to load:`, err)),
      );
    }
  }, [neededStock]);
  // each model's glows sit on its own lamp housings (LOCOMOTIVES[id].lamps); without them, a guess on its nose
  const anchors = useMemo(() => Object.fromEntries(Object.entries(glbModels).map(([id, m]) => [id, LOCOMOTIVES[id]?.lamps ?? measureLampAnchors(m.parts)])), [glbModels]);
  const playerAnchors = anchors[playerLoco] ?? DEFAULT_ANCHORS;
  useLayoutEffect(() => {
    const [hx, hy, hz] = playerAnchors.head;
    setGlow(lamps.head, 0, hx, hy, hz, 2.2, '#fff6e0');
    for (let i = 0; i < 2; i++) {
      const [x, y, z] = playerAnchors.markers[i] ?? playerAnchors.head;
      setGlow(lamps.head, i + 1, x, y, z, playerAnchors.markers[i] ? 0.8 : 0, '#fff2d0'); // size 0 = no such lamp (WDM-3D)
    }
    lamps.head.instanceMatrix.needsUpdate = true;
    lamps.head.computeBoundingSphere();
    lamps.beam.position.set(hx + 0.1, hy - 0.05, hz);
    light.current?.position.set(hx + 0.1, hy - 0.05, hz);
  }, [playerAnchors, lamps]);

  const coachVariants = useMemo(() => {
    const variants = getCoachVariants();
    for (const list of Object.values(variants)) {
      for (const p of list) sceneRefs.setupCsmMaterial?.(p.material);
    }
    return variants;
  }, []);

  // GLB coach bodies (COACH_MODELS) replace their procedural variant once loaded. Only the
  // variants this run draws are loaded, another train's once it is near (a later consist/route
  // adds what it newly needs).
  const [coachModels, setCoachModels] = useState({});
  const neededCoachVariants = useStickyKeys(
    () =>
      neededModelKeys(
        vehicles,
        (v) => {
          if (v.kind !== 'coach') return null;
          const k = coachVariantKey(v.type, v.livery, v.van);
          return COACH_MODELS[k] ? k : null;
        },
        nearNow(),
      ),
    [vehicles],
  );
  // per-mount load state: the listeners and materials made for the loaded coaches, freed on unmount
  const coachLoads = useRef(null);
  useEffect(() => {
    const st = { alive: true, unsubs: [], disposables: [], lit: new Set(), requested: new Set() };
    coachLoads.current = st;
    return () => {
      st.alive = false;
      st.unsubs.forEach((u) => u());
      st.disposables.forEach((d) => d.dispose());
    };
  }, []);
  useEffect(() => {
    const st = coachLoads.current;
    const { unsubs, disposables } = st;
    const lit = st.lit; // materials already following the lamps (two liveries share one model)
    for (const variant of neededCoachVariants ? neededCoachVariants.split(',') : []) {
      if (st.requested.has(variant)) continue;
      st.requested.add(variant);
      const spec = COACH_MODELS[variant];
      trackLoad(loadMergedModel(assetUrl(`models/stock/${spec.file}`), { forwardAxis: 'z', separate: /^(Door_|Berth_M_)/ })
        .then(async (m) => {
          if (!st.alive) return;
          for (const p of [...m.parts, ...(m.rest ?? []), ...Object.values(m.nodes ?? {}).flat()]) {
            // the loader sits the lowest point (the wheel flanges) on the rail; the treads belong
            // there, `treadDrop` higher (measured per model). Once only: the loader caches the parts.
            if (!p.geometry.userData.onTread) {
              p.geometry.translate(0, -spec.treadDrop, 0);
              p.geometry.computeBoundingBox();
              p.geometry.computeBoundingSphere();
              p.geometry.userData.onTread = true;
            }
            const mat = p.material;
            if (lit.has(mat)) continue;
            lit.add(mat);
            // saloon lights (emissive strength > 1) come on with the lamps at dusk, like the procedural windows
            if (mat.emissiveIntensity > 1) {
              mat.userData.lampIntensity ??= mat.emissiveIntensity;
              unsubs.push(onEnvironmentChange((env) => (mat.emissiveIntensity = mat.userData.lampIntensity * env.lamps)));
            } else if (mat.transparent || /Window/.test(mat.name)) {
              // window glass glows warm with the saloon lights after dark (seen from outside);
              // solid tinted panes (LHB) glow softer than see-through glass (ICF)
              const glow = mat.transparent ? 0.9 : 0.4;
              mat.emissiveMap = null;
              mat.emissive.set('#ffd49a');
              mat.needsUpdate = true;
              unsubs.push(onEnvironmentChange((env) => (mat.emissiveIntensity = glow * env.lamps)));
            }
          }
          // a luggage/generator van: a whole model of its own (vanBody), or the game's body on this model's running gear
          const vanSource = spec.vanOuter && (spec.recolour || spec.swap) ? m.parts.map((p) => {
            if (!p.material.map || p.material.transparent) return p;
            const material = makeLiveryMaterial(p.material, spec);
            disposables.push(material);
            return { ...p, material };
          }) : m.parts;
          let vanParts = null;
          if (spec.vanBody) {
            // the model is the whole van: only its lettering is added (a faint shine at night: reflective paint)
            const decals = vanDecals(variant);
            disposables.push(decals.geometry, decals.material, decals.material.map);
            unsubs.push(onEnvironmentChange((env) => (decals.material.emissiveIntensity = 0.1 * env.lamps)));
            vanParts = [...vanSource, decals];
          } else if (spec.vanOuter) {
            vanParts = vanModelParts(variant, vanSource, spec.vanOuter);
            disposables.push(...vanParts.map((p) => p.geometry));
          }
          // repaint chosen source colours (livery by position, or plain swaps) on every
          // opaque palette part; everything else keeps the model's own colours
          const matMap = new Map(); // the model's material → this livery's
          const parts = vanParts ?? m.parts.map((p) => {
            if (!(spec.recolour || spec.swap) || !p.material.map || p.material.transparent) return p;
            const material = makeLiveryMaterial(p.material, spec);
            disposables.push(material);
            matMap.set(p.material, material);
            return { ...p, material };
          });
          // the coach you are in (coach and door views), drawn on its own (plan I1/I2)
          const dc = vanParts ? null : soloCoachGeometry(m); // nobody rides in the vans
          const inside = dc && {
            fixed: dc.fixed.map((p) => ({ ...p, material: matMap.get(p.material) ?? p.material })),
            door: dc.door.map((p) => ({ ...p, material: matMap.get(p.material) ?? p.material })),
            // hinged on the edge towards the middle of the coach: on the outer face for an
            // door swinging outward (hinge: outer), the inner face for an inward one (LHB, ICF)
            // (a sliding plug door, Vande Bharat, has no hinge: the pivot stays at the origin and moves)
            hinge: spec.interiorFile ? [0, 0, 0] : [dc.box.min.x, 0, MODEL_LAYOUTS[spec.file.startsWith('icf') ? 'icf' : 'lhb'].hinge === 'outer' ? dc.box.min.z : dc.box.max.z],
            doorX: dc.doorX,
          };
          // the detailed body casts no shadow; an invisible coach-sized box tucked inside the shell
          // casts the ground shadow without self-shadowing a boxy slab onto the curved roof
          const box = new THREE.Box3();
          m.parts.forEach((p) => box.union(p.geometry.boundingBox));
          const sH = Math.max(1.2, box.max.y - 1.55);
          const shadowBox = new THREE.BoxGeometry(box.max.x - box.min.x - 1.4, sH, Math.min(box.max.z - box.min.z, 3.3) * 0.86);
          shadowBox.translate((box.max.x + box.min.x) / 2, 0.95 + sH / 2, 0);
          disposables.push(shadowBox);
          const shadowOnly = { geometry: shadowBox, material: SHADOW_ONLY_MAT, shadowOnly: true };
          let clearcoatParts = null;
          let clearcoatInside = null;
          const warmList = [...parts, ...(inside?.fixed ?? []), ...(inside?.door ?? [])];
          if (pbrRef.current) {
            const ccMap = new Map();
            clearcoatParts = applyClearcoatToParts(parts, ccMap, disposables);
            clearcoatInside = inside
              ? { ...inside, fixed: applyClearcoatToParts(inside.fixed, ccMap, disposables), door: applyClearcoatToParts(inside.door, ccMap, disposables) }
              : null;
            warmList.push(...clearcoatParts, ...(clearcoatInside?.fixed ?? []), ...(clearcoatInside?.door ?? []));
          }
          await warmModel(warmList); // textures + shaders (incl. livery repaints and clearcoat) before the first frame
          if (!st.alive) return;
          setCoachModels((prev) => ({
            ...prev,
            [variant]: {
              ...m,
              parts: [...parts, shadowOnly],
              inside,
              clearcoatParts: clearcoatParts ? [...clearcoatParts, shadowOnly] : null,
              clearcoatInside,
              shadowOnly,
            },
          }));
        })
        .catch((err) => console.warn(`${variant} coach model failed to load, using the procedural coach:`, err)));
    }
  }, [neededCoachVariants]);
  const camera = useThree((s) => s.camera);
  /**
   * GLB detail distance for a coach (per model, else COACH_MODEL_LOD_M); +10 m to switch back (no flicker).
   * Preset `coachModelLod: 0` (ultraLow): never near, always the procedural body + running gear (the
   * coach you sit in on the owner's model, `soloV`, is chosen explicitly and is not affected). A preset
   * switch needs no extra pass: every coach, parked or moving, is re-checked every frame (updateAll).
   */
  // Bird's eye (camera 8) looks at the whole train from 100–300 m: your own coaches keep their detailed body that far
  const lodLimit = (v) =>
    qualityRef.current?.coachModelLod === 0
      ? 0
      : (COACH_MODELS[v.variantKey]?.lodM ?? COACH_MODEL_LOD_M) * (v.isPlayer && game.cameraMode === 'bird' ? BIRD_LOD_FACTOR : 1) + (v.lodNear ? 10 : 0);

  // Inside the first coach: the interior for the chosen coach type, with
  // passengers sitting on the berths around you.
  const consist = useMemo(() => ({ ...consistFor(coachLivery), count: rakeN }), [coachLivery, rakeN]);
  const playerCoachType = consist.type === 'icf' ? 'icf' : 'lhb'; // which passenger interior to build
  const lastVan = vanAt(consist.type, consist.livery, rakeN - 1, rakeN); // luggage/generator van: X painted on it, LV disc, lamp on the X
  const lastVehicleType = consist.brakeVan ? 'van' : lastVan ? `${consist.type}-${lastVan}` : consist.type === 'vb' ? 'lhb' : consist.type; // what the X / LV board / tail lamp mount on (brake van: no X; VB: hidden, its rear cab has lamps)
  // the chair car you sit in on the model (coach/door views): Vande Bharat has its own; else the sleeper's
  const modelType = consist.type === 'vb' ? 'vb' : playerCoachType;
  const passengers = useMemo(() => {
    const c = COACH_LAYOUTS[playerCoachType];
    const rand = seededRandom(playerCoachType === 'icf' ? 71 : 72);
    const people = [];
    const seat = (x, z, yaw) => {
      const person = randomPerson(rand, rand() < 0.45 ? 'woman' : rand() < 0.15 ? 'child' : 'man');
      person.headLoad = 0;
      person.bag = 0;
      people.push({ x, y: INTERIOR_FLOOR, z, yaw, person, anim: ANIM.sit, phase: rand() });
    };
    for (let k = 0; k < c.bays; k++) {
      const xb = c.bayStart + k * c.bayPitch;
      const xf = xb + c.bayPitch;
      const mine = k === c.eye.bay;
      for (const z of [-1.1, -0.62, -0.15]) {
        // rear berth: in our bay the window seat is ours (and we keep some elbow room)
        if (mine ? z > -0.4 : rand() < 0.55) seat(xb + 0.32, z, 0);
        // the berth facing us is always occupied in our bay
        if (mine || rand() < 0.55) seat(xf - 0.32, z, Math.PI);
      }
      if (rand() < 0.6) seat(xb + 0.32, 1.12, 0);
      if (rand() < 0.5) seat(xf - 0.32, 1.12, Math.PI);
    }
    return seatedCrowd(people, assets, peopleSetting);
  }, [playerCoachType, assets, peopleSetting]);
  useEffect(() => () => passengers.geometry.dispose(), [passengers]);
  // the same, sitting on the owner's model's 9 bays (setting interior: 'model')
  const modelPassengers = useMemo(() => {
    const rand = seededRandom(modelType === 'icf' ? 73 : modelType === 'vb' ? 75 : 74);
    const floor = MODEL_LAYOUTS[modelType].floor;
    const people = modelSeats(modelType, rand).map(({ x, z, yaw }) => {
      const person = randomPerson(rand, rand() < 0.45 ? 'woman' : rand() < 0.15 ? 'child' : 'man');
      person.headLoad = 0;
      person.bag = 0;
      return { x, y: floor, z, yaw, person, anim: ANIM.sit, phase: rand() };
    });
    return seatedCrowd(people, assets, peopleSetting);
  }, [modelType, assets, peopleSetting]);
  useEffect(() => () => modelPassengers.geometry.dispose(), [modelPassengers]);
  const playerCoachRes = useMemo(() => {
    if (!pbr) return { byKey: coachModels, created: [] };
    const byKey = {};
    const created = [];
    for (const [key, m] of Object.entries(coachModels)) {
      if (m.clearcoatParts) {
        byKey[key] = { ...m, parts: m.clearcoatParts, inside: m.clearcoatInside };
        continue;
      }
      const map = new Map();
      const parts = applyClearcoatToParts(m.parts, map, created);
      const inside = m.inside
        ? {
          ...m.inside,
          fixed: applyClearcoatToParts(m.inside.fixed, map, created),
          door: applyClearcoatToParts(m.inside.door, map, created),
        }
        : null;
      byKey[key] = { ...m, parts, inside };
    }
    return { byKey, created };
  }, [coachModels, pbr]);
  useEffect(() => () => playerCoachRes.created.forEach((m) => m.dispose()), [playerCoachRes]);
  // the coach view and the door view use the first and second PASSENGER coach (the vans at the ends have no saloon)
  const [viewCoach, doorViewCoach] = useMemo(() => {
    const seats = vehicles.filter((v) => v.isPlayer && v.kind === 'coach' && !v.van);
    return [seats[0] ?? vehicles[1], seats[1] ?? vehicles[2]];
  }, [vehicles]);
  // Vande Bharat Trailer Cars (cars 2 and 7 of the 8-car rake) carry single-arm roof pantographs
  const isVbTrainset = !!LOCOMOTIVES[playerLoco]?.trainset;
  const [vbTcFront, vbTcRear] = useMemo(() => {
    if (!isVbTrainset) return [null, null];
    const mids = vehicles.filter((v) => v.isPlayer && v.kind === 'coach');
    if (mids.length < 2) return [mids[0] ?? null, null];
    return [mids[0], mids[mids.length - 1]];
  }, [isVbTrainset, vehicles]);
  const vbPanto = useMemo(() => {
    if (!isVbTrainset) return null;
    const rig = buildVbPantographRig();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.35 });
    sceneRefs.setupCsmMaterial?.(mat);
    return { rig, mat };
  }, [isVbTrainset]);
  useEffect(
    () => () => {
      if (!vbPanto) return;
      vbPanto.rig.base.dispose();
      vbPanto.rig.lowerArm.dispose();
      vbPanto.rig.upperArm.dispose();
      vbPanto.rig.head.dispose();
      vbPanto.mat.dispose();
      sceneRefs.activePantoObj = null;
      sceneRefs.pantoTouchObj = null;
    },
    [vbPanto],
  );
  // the owner's model for those two coaches, once loaded
  const modelOf = (v) => {
    const m = v && playerCoachRes.byKey[v.variantKey];
    if (!m?.inside) return null;
    if (COACH_MODELS[v.variantKey]?.interiorFile) return m.interiorParts ? m : null; // Vande Bharat: its own saloon, once loaded
    return interiorSetting === 'model' ? m : null;
  };
  // Vande Bharat saloon (COACH_MODELS[...].interiorFile): fetched the first time the coach or door camera is used
  const wantsInterior = (cameraMode === 'interior' || cameraMode === 'door') && viewCoach?.variantKey && COACH_MODELS[viewCoach.variantKey]?.interiorFile ? viewCoach.variantKey : null;
  const interiorLoads = useRef(new Set());
  useEffect(() => {
    if (!wantsInterior || interiorLoads.current.has(wantsInterior) || !coachModels[wantsInterior]) return;
    interiorLoads.current.add(wantsInterior);
    const spec = COACH_MODELS[wantsInterior];
    let alive = true;
    trackLoad(loadMergedModel(assetUrl(`models/stock/${spec.interiorFile}`), { forwardAxis: 'z' })
      .then(async (m) => {
        for (const p of m.parts) {
          if (!p.geometry.userData.onTread) {
            p.geometry.translate(0, -spec.treadDrop, 0); // same frame as the coach model (5 cm markers at its corners)
            p.geometry.computeBoundingSphere();
            p.geometry.userData.onTread = true;
          }
          // Blender's emission strengths (LED strips 8, reading lights 4) would burn white here
          if (p.material.emissiveIntensity > 1) p.material.emissiveIntensity = 1;
        }
        await warmModel(m.parts);
        if (alive) setCoachModels((prev) => ({ ...prev, [wantsInterior]: { ...prev[wantsInterior], interiorParts: m.parts } }));
      })
      .catch((err) => console.warn(`${spec.interiorFile} failed to load:`, err)));
    return () => {
      alive = false;
    };
  }, [wantsInterior, coachModels]);
  const insideCoach = modelOf(viewCoach);
  const doorCoach = modelOf(doorViewCoach);
  const soloModel = cameraMode === 'interior' ? insideCoach : cameraMode === 'door' ? doorCoach : null;
  const modelView = useRef({ interior: false, door: false, doorOpen: 0 });
  const boardDoors = useMemo(() => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const doorway = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: '#1c1d20' }), DOOR_SLOTS);
    const leafMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.45, metalness: 0.1 });
    const leaf = new THREE.InstancedMesh(box, leafMat, DOOR_SLOTS);
    leaf.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(DOOR_SLOTS * 3), 3);
    for (const m of [doorway, leaf]) {
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false; // spread along the whole train; only drawn while stopped at a platform
      m.renderOrder = ORDER_TRAIN;
    }
    return { doorway, leaf, open: 0 };
  }, []);
  useEffect(
    () => () => {
      boardDoors.doorway.geometry.dispose();
      boardDoors.doorway.material.dispose();
      boardDoors.leaf.material.dispose();
    },
    [boardDoors],
  );

  // B3: people getting off and on at the open doors. Their number follows the preset's crowd density
  // (Ultra Low 9 … High 36); ONE draw call (the detailed person mesh), no shadow, drawn only during a halt.
  const walkerMax = Math.round(36 * (quality.crowdDensity ?? 1));
  const boardWalkers = useMemo(() => {
    let doorCount = 0;
    for (const v of vehicles) doorCount += boardingDoorsOf(v)?.xs.length ?? 0;
    const rand = seededRandom(91);
    const plan = planWalkers(doorCount, walkerMax, rand);
    if (!plan.length) return null;
    const people = plan.map((w) => ({
      x: 0, y: 0, z: 0, yaw: 0, anim: ANIM.stand, speed: WALK.speed, range: 0, phase: rand(),
      person: randomPerson(rand, w.alight && rand() < 0.15 ? 'porter' : undefined),
    }));
    const mat = createPeopleMaterial({ v2: true, near: true });
    const mesh = makeCrowdMesh(people, assets.personGeoV2, mat, { v2: true, script: STATIONS[0]?.regionalScript });
    mesh.frustumCulled = false; // a few people along the train, only during a halt
    mesh.visible = false;
    mesh.count = 0;
    const attrs = ['aTop', 'aBottom', 'aSkin', 'aFlags', 'aStyle'].map((n) => mesh.geometry.getAttribute(n));
    const source = attrs.map((a) => a.array.slice()); // per walker; copied into the first slots when they show
    return { mesh, plan, people, attrs, source, active: '' };
  }, [vehicles, walkerMax, assets]);
  useEffect(
    () => () => {
      if (!boardWalkers) return;
      boardWalkers.mesh.geometry.dispose();
      boardWalkers.mesh.material.dispose();
    },
    [boardWalkers],
  );

  /** B3: place the walkers of this halt (game.boarding) beside the open doors. */
  function updateBoardingWalkers(time) {
    const bw = boardWalkers;
    if (!bw) return;
    const b = game.boarding;
    const mesh = bw.mesh;
    if (!b || b.phase === 'none' || !b.side) {
      if (mesh.visible) {
        mesh.visible = false;
        mesh.count = 0;
        bw.active = '';
      }
      return;
    }
    const anim = mesh.geometry.getAttribute('aAnim');
    const pfSt = STATIONS.find((st) => st.id === b.stationId); // a long rake at a short halt: only doors alongside it
    let doorIdx = 0;
    let n = 0;
    let ids = '';
    for (const v of vehicles) {
      const door = boardingDoorsOf(v);
      if (!door || !v.mat) continue;
      const zSign = -b.side * (v.reverseHeading ? -1 : 1);
      _m.fromArray(v.mat);
      for (const x of door.xs) {
        const along = alongPlatform(game.renderDistance - v.offset + (v.reverseHeading ? -x : x), pfSt);
        for (let i = 0; along && i < bw.plan.length; i++) {
          const w = bw.plan[i];
          if (w.door !== doorIdx) continue;
          const p = walkerPose(w, door, x, zSign, b);
          if (!p) continue;
          const sc = bw.people[i].person.scale;
          _dq.setFromAxisAngle(_up, p.yaw);
          _dm.compose(_dp.set(p.x, p.y, p.z), _dq, _ds.set(sc, sc, sc));
          mesh.setMatrixAt(n, _dm.premultiply(_m));
          anim.setXYZW(n, WALK.speed, 0, bw.people[i].phase, p.moving ? WALK_IN_PLACE : ANIM.stand);
          ids += i + ',';
          // this walker's colours and style into slot n (uploaded only when who is shown changes)
          bw.attrs.forEach((a, k) => {
            const size = a.itemSize;
            a.array.set(bw.source[k].subarray(i * size, i * size + size), n * size);
          });
          n++;
        }
        doorIdx++;
      }
    }
    if (bw.active !== ids) {
      bw.active = ids;
      bw.attrs.forEach((a) => (a.needsUpdate = true));
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    anim.needsUpdate = true;
    const u = mesh.material.userData.uniforms;
    u.uTime.value = time;
    u.uFill.value = 0.07 - 0.04 * envState.night;
    if (u.uLamp) u.uLamp.value = 0.34 * envState.lamps * envState.night;
  }

  // Vande Bharat plug doors drawn with the model's own leaves (vb-mid.glb Door_FL/FR/RL/RR, navy with the window):
  // one InstancedMesh per door node and material; the driving car's passenger door is the same leaf as the chair
  // car's rear door (same position and size), so it reuses Door_RL / Door_RR. Drawn only while open.
  const vbModel = coachModels['vb-white'];
  const vbLeaves = useMemo(() => {
    const nodes = vbModel?.nodes;
    if (!nodes?.Door_FL) return null;
    const out = {};
    for (const k of ['FL', 'FR', 'RL', 'RR']) {
      out[k] = (nodes[`Door_${k}`] ?? []).map((p) => {
        const mesh = new THREE.InstancedMesh(p.geometry, p.material, DOOR_SLOTS);
        mesh.count = 0;
        mesh.visible = false;
        mesh.frustumCulled = false;
        mesh.renderOrder = ORDER_TRAIN;
        return mesh;
      });
    }
    out.all = Object.values(out).flat();
    return out;
  }, [vbModel]);
  useEffect(() => () => vbLeaves?.all.forEach((m) => m.dispose()), [vbLeaves]); // geometry/material belong to the model

  /** B2: open/shut the platform-side doors of every coach of the player's train from game.boarding. */
  function updateBoardingDoors(delta, playing, isCab) {
    const b = game.boarding;
    const target = playing && b?.doors > 0 && b.side ? 1 : 0;
    const bd = boardDoors;
    sceneRefs.boardingDoors = bd; // dev inspection (the mounted one)
    const step = Math.min(delta, 0.1) / DOOR_OPEN_S;
    bd.open = target > bd.open ? Math.min(1, bd.open + step) : Math.max(0, bd.open - step);
    if (bd.open > 0.01 && b?.side) bd.side = b.side; // keep the side while the doors shut
    if (bd.open <= 0.01) {
      if (bd.doorway.visible) {
        bd.doorway.visible = bd.leaf.visible = false;
        bd.doorway.count = bd.leaf.count = 0;
        vbLeaves?.all.forEach((m) => ((m.visible = false), (m.count = 0)));
      }
      return;
    }
    const open = bd.open * bd.open * (3 - 2 * bd.open); // smoothstep
    let nW = 0;
    let nL = 0;
    const nReal = { FL: 0, FR: 0, RL: 0, RR: 0 };
    const pfSt = STATIONS.find((st) => st.id === b?.stationId); // a long rake at a short halt: only doors alongside it
    for (const v of vehicles) {
      const door = boardingDoorsOf(v);
      if (!door || !v.mat) continue;
      if (isCab && v.isPlayer && v.kind === 'locomotive') continue; // its body is hidden in the cab view
      // platform on the left of the track (positive lat) = the vehicle's −z, mirrored for a turned-round car
      const zSign = -bd.side * (v.reverseHeading ? -1 : 1);
      _m.fromArray(v.mat);
      const paint = door.paint ?? LIVERIES[v.livery]?.paint ?? '#6b6f75';
      for (const x of door.xs) {
        if (!alongPlatform(game.renderDistance - v.offset + (v.reverseHeading ? -x : x), pfSt)) continue;
        const p = doorPose(door, x, zSign, open);
        if (p.doorway && nW < DOOR_SLOTS) {
          _dm.compose(_dp.set(p.doorway.x, p.doorway.y, p.doorway.z), _dq.identity(), _ds.set(p.doorway.w, p.doorway.h, 0.012));
          bd.doorway.setMatrixAt(nW++, _dm.premultiply(_m));
        }
        if (p.leaf && door.style === 'slide' && vbLeaves) {
          // the model's own leaf, moved from where it sits closed (local frame) by the plug-and-slide offset
          const key = (x > 0 ? 'F' : 'R') + (zSign < 0 ? 'L' : 'R');
          const meshes = vbLeaves[key];
          if (meshes.length && nReal[key] < DOOR_SLOTS) {
            _dm.makeTranslation(p.leaf.x - x, 0, p.leaf.z - zSign * (door.z + 0.02)).premultiply(_m);
            for (const mesh of meshes) mesh.setMatrixAt(nReal[key], _dm);
            nReal[key]++;
            continue;
          }
        }
        if (p.leaf && nL < DOOR_SLOTS) {
          _dq.setFromAxisAngle(_up, p.leaf.yaw);
          _dm.compose(_dp.set(p.leaf.x, p.leaf.y, p.leaf.z), _dq, _ds.set(p.leaf.w, p.leaf.h, 0.045));
          bd.leaf.setMatrixAt(nL, _dm.premultiply(_m));
          bd.leaf.setColorAt(nL++, _dc.set(paint).multiplyScalar(0.8)); // a shade darker, so the open leaf reads against the body
        }
      }
    }
    bd.doorway.count = nW;
    bd.leaf.count = nL;
    if (vbLeaves) {
      for (const k of ['FL', 'FR', 'RL', 'RR']) {
        for (const mesh of vbLeaves[k]) {
          mesh.count = nReal[k];
          mesh.visible = nReal[k] > 0;
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
    bd.doorway.visible = nW > 0;
    bd.leaf.visible = nL > 0;
    bd.doorway.instanceMatrix.needsUpdate = true;
    bd.leaf.instanceMatrix.needsUpdate = true;
    if (bd.leaf.instanceColor) bd.leaf.instanceColor.needsUpdate = true;
  }
  modelView.current.interior = !!insideCoach;
  modelView.current.door = !!doorCoach;
  const soloCoachGroup = useRef();
  const doorPivot = useRef();
  useLayoutEffect(() => {
    sceneRefs.coachIndex = vehicles.indexOf(viewCoach); // where the coach view's listener sits (audio)
    sceneRefs.coachEye = insideCoach ? modelCoachEye(modelType) : coachEye(playerCoachType);
    sceneRefs.doorEye = doorCoach ? modelDoorEye(modelType, doorCoach.inside.doorX) : doorEye(playerCoachType);
    const [tx, ty, tz] = tailLampPosition(lastVehicleType);
    setGlow(lamps.tail, 0, tx - 0.05, ty, tz, 1.1, '#ff2a1a');
    lamps.tail.instanceMatrix.needsUpdate = true;
    if (tailLampRef.current) tailLampRef.current.position.set(tx + 0.03, ty, tz);
  }, [playerCoachType, modelType, lastVehicleType, lamps, insideCoach, doorCoach, vehicles, viewCoach]);

  // Parts to draw for each locomotive model: GLB parts if loaded, else procedural groups
  const partsByModel = useMemo(() => {
    const out = {};
    for (const id of Object.keys(LOCOMOTIVES)) {
      const glb = glbModels[id];
      out[id] = glb
        ? glb.parts.map((p, i) => ({ key: `g${i}`, geometry: p.geometry, material: p.material, shared: p.material }))
        : Object.entries(assets.loco).map(([key, geometry]) => ({ key, geometry, material: assets.locoMats[key], shared: assets.mats[key] }));
    }
    return out;
  }, [glbModels, assets]);
  const locoParts = partsByModel[playerLoco] ?? partsByModel.wap7;
  // High/Ultra (`pbr && !cheapMaterials`): subtle clearcoat on the player's locomotive outer painted carbody
  const playerLocoRes = useMemo(() => {
    if (!pbr) return { parts: locoParts, created: [] };
    const glb = glbModels[playerLoco];
    if (glb?.clearcoatParts) return { parts: glb.clearcoatParts, created: [] };
    const liv = LIVERIES[LOCOMOTIVES[playerLoco]?.livery ?? 'wap7'] ?? LIVERIES.wap7;
    const map = new Map();
    const created = [];
    const parts = locoParts.map((p) => {
      const eligible = glb ? isOuterPaintedCarbody(p.material) : p.key === 'paint' || p.key === 'paint2';
      if (!eligible) return p;
      let mat = map.get(p.material);
      if (!mat) {
        mat = upgradeToClearcoat(p.material);
        if (!glb) mat.color.set(p.key === 'paint' ? liv.paint : liv.paint2);
        sceneRefs.setupCsmMaterial?.(mat);
        map.set(p.material, mat);
        created.push(mat);
      }
      return { ...p, material: mat };
    });
    return { parts, created };
  }, [locoParts, pbr, glbModels, playerLoco]);
  useEffect(() => () => playerLocoRes.created.forEach((m) => m.dispose()), [playerLocoRes]);
  // Other trains' locos: the GLB parts once loaded (null before), and the procedural body, which is
  // drawn before the GLB loads and, with preset `locoModelLod`, beyond that distance from the camera
  const glbLocoParts = useMemo(() => Object.fromEntries(Object.keys(LOCOMOTIVES).map((id) => [id, glbModels[id] ? partsByModel[id] : null])), [glbModels, partsByModel]);
  const procLocoParts = useMemo(() => Object.entries(assets.loco).map(([key, geometry]) => ({ key, geometry, shared: assets.mats[key] })), [assets]);
  // Preset switches (missing = as before): other trains' GLB locos / GLB wagons only near the camera
  const locoLod = quality?.locoModelLod;
  const wagonLod = quality?.wagonModelLod;
  const wagonProxies = wagonLod != null; // distant (and not yet loaded) GLB wagons: a cheap procedural body
  // the player's GLB loco casts its shadow through a cheap procedural silhouette (presets with shadows)
  const locoShadowProxy = !!quality?.shadows && !!glbModels[playerLoco];

  const counts = useMemo(() => {
    const coaches = vehicles.filter((v) => v.kind === 'coach');
    const lhbCoaches = coaches.filter((v) => v.type === 'lhb' || v.type === 'vb'); // VB chair cars use the LHB fittings when procedural
    const icfCoaches = coaches.filter((v) => v.type === 'icf');
    const boxnWagons = coaches.filter((v) => v.type === 'boxn');

    const variantCounts = {};
    for (const v of coaches) {
      v.variantKey = coachVariantKey(v.type, v.livery, v.van);
      v.variant = `${v.variantKey}${v.isPlayer ? '-player' : v.dynamic ? '' : '-parked'}`;
      variantCounts[v.variant] = variantCounts[v.variant] ?? 0;
      v.variantIndex = variantCounts[v.variant]++;
    }

    // Index coaches per type for extras and bogies
    const typeIdx = { lhb: 0, icf: 0, boxn: 0 };
    for (const v of coaches) v.typeIndex = typeIdx[v.type in typeIdx ? v.type : 'lhb']++;
    coaches.forEach((v, i) => (v.coachIndex = i)); // wheelset slot

    const locos = vehicles.filter((v) => v.kind === 'locomotive');
    const otherLocos = locos.filter((v) => !v.isPlayer);
    const modelCounts = {};
    otherLocos.forEach((v, i) => {
      v.locoIndex = i; // running gear slot (all locos share bogies/wheels)
      modelCounts[v.model] = modelCounts[v.model] ?? 0;
      v.modelIndex = modelCounts[v.model]++; // slot within this model's body meshes
    });

    const glb = {};
    let glbAll = 0;
    for (const v of vehicles) {
      if (v.kind !== 'glb') continue;
      glb[v.type] ??= 0;
      v.glbIndex = glb[v.type]++;
      glbAll++;
    }
    return { coaches, lhbCoaches, icfCoaches, boxnWagons, locos, otherLocos, modelCounts, variantCounts, glb, glbAll };
  }, [vehicles]);

  // preset wagonModelLod: one procedural body per GLB wagon type (100–300 triangles, trainModels.js)
  const wagonProxyGeos = useMemo(
    () => (wagonProxies ? Object.fromEntries(Object.keys(counts.glb).map((type) => [type, buildWagonProxy(type, COACH_TYPES[type].length)])) : {}),
    [wagonProxies, counts],
  );
  useEffect(() => () => Object.values(wagonProxyGeos).forEach((g) => g.dispose()), [wagonProxyGeos]);
  // the player loco's shadow caster: the procedural loco in one geometry (position only), stretched to the model's length
  const locoShadowGeo = useMemo(() => {
    if (!locoShadowProxy) return null;
    const geos = Object.values(assets.loco).map((g) => new THREE.BufferGeometry().setAttribute('position', g.attributes.position));
    const geo = mergeGeometries(geos, false);
    geos.forEach((w) => w.dispose()); // temporary wrappers (never drawn): only the merged copy stays
    geo.scale(locoLength(playerLoco) / FORMATION.locomotive.length, 1, 1);
    geo.computeBoundingSphere();
    return geo;
  }, [locoShadowProxy, assets, playerLoco]);
  useEffect(() => () => locoShadowGeo?.dispose(), [locoShadowGeo]);

  const locoGroup = useRef();
  const cabGroup = useRef();
  // moving cab parts: live instrument canvas, TE/BE stick, reverser, A9 handle, horn stick, wipers, cab lamp
  const cabMoving = useMemo(() => {
    const cm = buildCabMoving();
    cm.group.traverse((o) => {
      if (o.material) sceneRefs.setupCsmMaterial?.(o.material);
    });
    return cm;
  }, []);
  useEffect(() => () => cabMoving.dispose(), [cabMoving]);
  // early-Z: the moving cab parts draw first, with the rest of the cab (opaque meshes only)
  useLayoutEffect(() => {
    cabMoving.group.traverse((o) => {
      if ((o.isMesh || o.isPoints || o.isLine) && o.renderOrder === 0) o.renderOrder = opaqueOrder(o.material, ORDER_INSIDE);
    });
  }, [cabMoving]);

  // Direct 3D raycast click/drag for all cab levers, switches, buttons, and pedals
  const { gl, camera: r3fCamera } = useThree();
  useEffect(() => {
    if (cameraMode !== 'cab' || !cabMoving.interactives?.length) return;
    const dom = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let drag = null; // { id, startY, startVal }
    let holdKey = null;

    const hitControl = (e) => {
      const rect = dom.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, r3fCamera);
      const hits = raycaster.intersectObjects(cabMoving.interactives, false);
      return hits[0]?.object?.userData?.cabControl ?? null;
    };

    const onDown = (e) => {
      if (e.button !== 0) return;
      const ctrl = hitControl(e);
      if (!ctrl) return;
      e.stopPropagation();
      if (ctrl.kind === 'drag') {
        const startVal = ctrl.id === 'throttle' ? game.train.lever : game.train.brakeHandle;
        drag = { id: ctrl.id, startY: e.clientY, startVal };
      } else if (ctrl.kind === 'hold') {
        holdKey = ctrl.id;
        setInputFlag(holdKey, true);
      } else if (ctrl.id === 'reverser') {
        cycleDirection();
      } else if (ctrl.id === 'emergency') {
        emergencyBrake();
      } else if (ctrl.id === 'BPVR') {
        acknowledgeVcd();
        audioEngine.playClick('light');
      } else if (ctrl.id.startsWith('toggle:')) {
        toggleCabSwitch(ctrl.id.slice(7));
        audioEngine.playClick('light');
      }
    };

    let lastHover = 0;
    const onMove = (e) => {
      if (drag) {
        const dy = (drag.startY - e.clientY) / 140;
        if (drag.id === 'throttle') setThrottleLever(drag.startVal + dy * 2);
        else setBrakeLever(drag.startVal - dy);
        return;
      }
      const now = performance.now();
      if (now - lastHover < 65) return;
      lastHover = now;
      dom.style.cursor = hitControl(e) ? 'pointer' : '';
    };

    const onUp = () => {
      drag = null;
      if (holdKey) {
        setInputFlag(holdKey, false);
        holdKey = null;
      }
    };

    dom.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      dom.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      dom.style.cursor = '';
      if (holdKey) setInputFlag(holdKey, false);
    };
  }, [cameraMode, cabMoving, gl, r3fCamera]);
  useLayoutEffect(() => {
    for (const crowd of [passengers, modelPassengers]) if (crowd.renderOrder === 0) crowd.renderOrder = opaqueOrder(crowd.material, ORDER_INSIDE);
  }, [passengers, modelPassengers]);
  const coachInteriorGroup = useRef();
  const rearEndGroup = useRef();
  const doorGroup = useRef();
  const tailLampRef = useRef();
  const exteriorGroup = useRef();
  const light = useRef();
  const vbPantoFrontRef = useRef();
  const vbPantoRearRef = useRef();
  const vbPantoFrontLowerRef = useRef();
  const vbPantoFrontUpperRef = useRef();
  const vbPantoFrontHeadRef = useRef();
  const vbPantoRearLowerRef = useRef();
  const vbPantoRearUpperRef = useRef();
  const vbPantoRearHeadRef = useRef();
  const vbPantoAnim = useRef({ front: 0, rear: 1, lastFront: -1, lastRear: -1, ready: false, frontCar: null, rearCar: null });
  const vbPantoPose = useRef({});
  const refs = useRef({}); // instanced meshes by name
  const stationAt = useRef(-1);
  // per-vehicle mesh lists for updateAll, rebuilt when an instanced mesh is added, replaced or removed
  const targets = useRef({ stale: true, meshes: [] });

  const lightTarget = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(90, 0, 0);
    return o;
  }, []);

  useLayoutEffect(() => {
    sceneRefs.playerVehicles = playerVehicles;
    return () => {
      if (sceneRefs.playerVehicles === playerVehicles) sceneRefs.playerVehicles = null;
    };
  }, [playerVehicles]);

  useLayoutEffect(() => {
    sceneRefs.locomotive = locoGroup.current;
    sceneRefs.coachInterior = coachInteriorGroup.current;
    sceneRefs.rearEnd = rearEndGroup.current;
    sceneRefs.doorway = doorGroup.current;
    sceneRefs.soloCoach = soloCoachGroup.current; // the coach you are in, on the owner's model (dev checks)
    light.current.target = lightTarget;
    return () => {
      sceneRefs.locomotive = null;
      sceneRefs.coachInterior = null;
      sceneRefs.rearEnd = null;
      sceneRefs.doorway = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the player's stand-in loco body wears its class livery
  useLayoutEffect(() => {
    const liv = LIVERIES[LOCOMOTIVES[playerLoco]?.livery ?? 'wap7'] ?? LIVERIES.wap7;
    assets.locoMats.paint.color.set(liv.paint);
    assets.locoMats.paint2.color.set(liv.paint2);
  }, [playerLoco, assets]);

  useLayoutEffect(() => {
    const r = refs.current;
    // the procedural body of other trains' locos (before the GLB loads, or beyond locoModelLod) wears the livery
    for (const v of counts.otherLocos) {
      r[`ploco_${v.model}_paint`]?.setColorAt(v.modelIndex, _c.set(LIVERIES[v.livery].paint));
      r[`ploco_${v.model}_paint2`]?.setColorAt(v.modelIndex, _c.set(LIVERIES[v.livery].paint2));
    }
    for (const id of Object.keys(LOCOMOTIVES)) for (const key of ['paint', 'paint2']) if (r[`ploco_${id}_${key}`]?.instanceColor) r[`ploco_${id}_${key}`].instanceColor.needsUpdate = true;
    updateAll(true);
  }, [partsByModel, coachVariants, coachModels, playerCoachRes, counts, stockModels, locoLod, wagonLod, locoShadowProxy]); // eslint-disable-line react-hooks/exhaustive-deps

  const pose = {};
  const pt = {};

  /**
   * The mesh lists each vehicle writes to (built once, not looked up by name every frame):
   * glbMeshes = its detailed GLB body (packed: near instances only), procMeshes = its procedural
   * body and extrasMesh (packed: only while the GLB is not shown), bogieMesh / wheelMesh (packed: within the camera's far plane).
   * Also forgets every cached pose, so the next pass rewrites all slots.
   */
  function buildTargets() {
    const r = refs.current;
    const tg = targets.current;
    tg.stale = false;
    tg.meshes = Object.values(r).filter(Boolean);
    const list = (names) => names.map((n) => r[n]).filter(Boolean);
    vehicles.forEach((v, i) => {
      v.uid = i;
      v.cS = NaN;
      const isLoco = v.kind === 'locomotive';
      v.spec = isLoco ? locoSpec(v.model) : COACH_TYPES[v.type] || COACH_TYPES.lhb;
      v.glbMeshes = null;
      v.procMeshes = [];
      v.extrasMesh = null;
      v.bogieMesh = null;
      v.wheelMesh = null;
      if (isLoco) {
        v.bogieMesh = r.locoBogie ?? null;
        v.wheelMesh = r.locoWheel ?? null;
        if (v.isPlayer) return;
        const glb = glbLocoParts[v.model];
        if (glb) v.glbMeshes = list(glb.map((p) => `ploco_${v.model}_${p.key}`));
        v.procMeshes = list(procLocoParts.map((p) => `ploco_${v.model}_${p.key}`));
      } else if (v.kind === 'glb') {
        const parts = stockModels[v.type]?.parts;
        if (parts) v.glbMeshes = list(parts.map((_, k) => `glb_${v.type}_${k}`));
        v.procMeshes = list([`wproxy_${v.type}`]); // only with preset wagonModelLod
        if (v.procMeshes.length) {
          v.bogieMesh = r.boxnBogie ?? null; // freight bogies (the GLB has its own)
          v.wheelMesh = r.coachWheel ?? null;
        }
      } else {
        const glb = coachModels[v.variantKey];
        if (glb) v.glbMeshes = list(glb.parts.map((_, k) => `cv_${v.variant}g_${k}`));
        const procParts = coachVariants[v.variantKey] || coachVariants['lhb-red'];
        v.procMeshes = list(procParts.map((_, k) => `cv_${v.variant}_${k}`));
        const isIcf = v.type === 'icf';
        const isBoxn = v.type === 'boxn';
        v.extrasMesh = (isBoxn ? null : isIcf ? r.icfCoachExtras : r.lhbCoachExtras) ?? null;
        if (v.van && v.extrasMesh) {
          // a van's far body already has them, without bellows on its closed end (vanShell)
          writeSlot(v.extrasMesh, v.typeIndex, ZERO, -1, 0);
          v.extrasMesh = null;
        }
        v.bogieMesh = (isBoxn ? r.boxnBogie : isIcf ? r.icfCoachBogie : r.lhbCoachBogie) ?? null;
        v.wheelMesh = r.coachWheel ?? null;
      }
    });
  }

  /**
   * A vehicle's body matrix (`v.mat`, position `v.pos`), recomputed only when its position inputs
   * changed: a stopped player train, a waiting AI train and every parked train cost nothing here.
   */
  /** MT2: an extra-line train that is not on the line: its fixed procedural slots hold nothing. */
  function hideVehicle(v) {
    const idx = v.kind === 'locomotive' ? v.modelIndex : v.kind === 'glb' ? v.glbIndex : v.variantIndex;
    for (const m of v.procMeshes ?? []) writeSlot(m, idx, ZERO, -1, 0);
    if (v.extrasMesh) writeSlot(v.extrasMesh, v.typeIndex, ZERO, -1, 0);
  }

  function poseVehicle(v, centerS, dist) {
    if (centerS === v.cS && dist === v.cD) return;
    v.cS = centerS;
    v.cD = dist;
    v.ver = ++poseVersion;
    vehiclePose(v.line, centerS, v.spec.bogieSpacing, pose);
    v.yaw = v.reverseHeading ? pose.yaw + Math.PI : pose.yaw;
    v.pitch = v.reverseHeading ? -pose.pitch : pose.pitch;
    v.rawPitch = pose.pitch;
    orient(_q, v.yaw, v.pitch);
    v.pos ??= new THREE.Vector3();
    v.pos.set(pose.x, TRACK.railTop + pose.y, pose.z);
    v.mat ??= new Float32Array(16);
    _m.compose(v.pos, _q, _one).toArray(v.mat);
  }

  /**
   * Bogie (2) and wheelset matrices of a vehicle (`v.gearMats`), each bogie and axle at its OWN
   * place on the rails; recomputed only when the vehicle moved since. Uses _m/_q/_p.
   */
  function ensureGear(v) {
    if (v.gearVer === v.ver) return;
    v.gearVer = v.ver;
    const spec = v.spec;
    const rev = v.reverseHeading;
    const rp = rev ? -v.rawPitch : v.rawPitch;
    const nAx = spec.axleOffsets.length;
    if (!v.gearMats || v.gearMats.length !== 2 + 2 * nAx) {
      const buf = new Float32Array(16 * (2 + 2 * nAx));
      v.gearMats = Array.from({ length: 2 + 2 * nAx }, (_, j) => buf.subarray(j * 16, j * 16 + 16));
    }
    for (let b = 0; b < 2; b++) {
      const bs = v.cS + (b === 0 ? spec.bogieSpacing / 2 : -spec.bogieSpacing / 2) * (rev ? -1 : 1);
      v.line.sample(bs, pt);
      orient(_q, -pt.heading + (rev ? Math.PI : 0), rp);
      _m.compose(_p.set(pt.x, TRACK.railTop + pt.y, pt.z), _q, _one).toArray(v.gearMats[b]);
      for (let a = 0; a < nAx; a++) {
        v.line.sample(bs + spec.axleOffsets[a] * (rev ? -1 : 1), pt);
        orient(_q, -pt.heading + (rev ? Math.PI : 0), rp);
        _qs.setFromAxisAngle(_axis, (-v.cD / spec.wheelRadius) * (rev ? -1 : 1));
        _q.multiply(_qs);
        _m.compose(_p.set(pt.x, TRACK.railTop + spec.wheelRadius + pt.y, pt.z), _q, _one).toArray(v.gearMats[2 + b * nAx + a]);
      }
    }
  }

  /** The vehicle's procedural bogies and wheelsets into the next free slots of their meshes. */
  function packGear(v, tok) {
    if (!v.bogieMesh) return;
    ensureGear(v);
    const g = v.gearMats;
    pushSlot(v.bogieMesh, g[0], tok + 1, v.ver);
    pushSlot(v.bogieMesh, g[1], tok + 2, v.ver);
    if (v.wheelMesh) for (let j = 2; j < g.length; j++) pushSlot(v.wheelMesh, g[j], tok + 1 + j, v.ver);
  }

  /** Running AI locos show their headlight; parked ones only red marker lamps. Uses _m. */
  function addLocoGlows(v, idx, dirty) {
    if (idx > 60) return idx;
    const write = (slot, x, y, z, size, color) => {
      const c = lamps.othersCache;
      const b = slot * 4;
      const geomChanged = c.vals[b] !== x || c.vals[b + 1] !== y || c.vals[b + 2] !== z || c.vals[b + 3] !== size;
      const colChanged = c.colors[slot] !== color;
      if (geomChanged || colChanged) {
        setGlow(lamps.others, slot, x, y, z, size, color);
        if (geomChanged) {
          c.vals[b] = x;
          c.vals[b + 1] = y;
          c.vals[b + 2] = z;
          c.vals[b + 3] = size;
          dirty.mat = true;
        }
        if (colChanged) {
          c.colors[slot] = color;
          dirty.col = true;
        }
      }
    };
    const a = anchors[v.model] ?? DEFAULT_ANCHORS;
    if (v.isAi || v.isExtra) {
      _v.set(...a.head).applyMatrix4(_m);
      write(idx++, _v.x, _v.y, _v.z, 2.4, '#fff4dc');
    }
    const white = v.isAi || v.isExtra;
    for (const mk of white ? a.markers : a.tails ?? a.markers) {
      _v.set(...mk).applyMatrix4(_m);
      write(idx++, _v.x, _v.y, _v.z, 0.7, white ? '#fff2d0' : '#ff3b2a');
    }
    return idx;
  }

  /** A group sitting on one of the player's coaches at route position `s` (cached on `s`). */
  function placeOnMain(g, s, spec) {
    if (g.userData.atS === s && g.userData.list === vehicles) return;
    g.userData.atS = s;
    g.userData.list = vehicles;
    vehiclePose(playerLine ?? mainLine, s, spec.bogieSpacing, pose);
    g.position.set(pose.x, TRACK.railTop + pose.y, pose.z);
    g.rotation.set(0, pose.yaw, pose.pitch);
    g.updateMatrixWorld();
  }

  /**
   * Place every rail vehicle. Each instanced mesh is written only where a slot's content changed
   * (vehicle + pose version) and uploaded / re-bounded only then. Detailed GLB bodies and all
   * running gear, and the procedural stand-ins while their GLB is shown, are PACKED into the first
   * slots and `mesh.count` is set (a zero-scaled instance still costs every vertex). Distant parked
   * stock takes no slots.
   * `force`: rebuild the mesh lists and recompute every pose.
   */
  function updateAll(force = false, delta = 0) {
    const tg = targets.current;
    if (force || tg.stale) buildTargets();
    const d = game.renderDistance;
    const q = qualityRef.current;
    const locoLodM = q?.locoModelLod; // undefined: a loaded GLB loco at any distance (as before)
    const wagonLodM = q?.wagonModelLod;
    const strips = (envState.nightFx ?? 0) > 0.01;
    let stripIdx = 0;
    const stripAll = !q?.cheapMaterials;
    for (const mesh of tg.meshes) if (mesh.userData.packed) mesh.userData.n = 0;
    let glowIdx = 0;
    const lampDirty = { mat: false, col: false };
    const lit = envState.lamps > 0.02;
    const playing = game.screen !== 'title' && game.screen !== 'loading' && game.screen !== 'photo';
    // on the owner's model, the coach you are in is drawn on its own (soloCoachGroup): the first in
    // the coach view (berths folded), the second in the door view (its door open)
    const mv = modelView.current;
    const soloV = !playing ? null : game.cameraMode === 'interior' && mv.interior ? viewCoach : game.cameraMode === 'door' && mv.door ? doorViewCoach : null;
    const cam = camera.position;
    // beyond the far plane (+ the longest vehicle and a margin for shadows) a vehicle takes no packed slot
    const farM = camera.far + 60;
    const richOn = richWorldOn(); // MT2: extra-line trains only with Rich scenery

    for (const v of vehicles) {
      let centerS;
      let dist;
      if (v.isExtra) {
        const tr = game.extraAi?.[v.aiIndex];
        if (!tr || !richOn || tr.state === 'waiting' || tr.state === 'gone') {
          hideVehicle(v);
          continue;
        }
        centerS = tr.front - tr.dir * v.offsetFromFront;
        dist = tr.front;
      } else if (v.isAi) {
        const aiTrain = game.aiTrains?.[v.aiIndex];
        if (!aiTrain || aiTrain.state === 'waiting' || aiTrain.state === 'gone') {
          hideVehicle(v);
          continue;
        }
        const front = aiTrain.front;
        centerS = v.aiDir === 1 ? front - v.offsetFromFront : front + v.offsetFromFront;
        dist = front;
      } else if (v.dynamic) {
        centerS = d - v.offset;
        dist = d;
      } else {
        centerS = v.centerS;
        dist = v.centerS;
      }
      poseVehicle(v, centerS, dist);
      const camD = cam.distanceTo(v.pos);
      const inRange = camD < farM;
      // distant parked stock takes no slots at all (its pose above stays cached for camD)
      if (!v.dynamic && !inRange) {
        v.lodNear = false;
        continue;
      }
      const tok = v.uid * 16; // slot owner id: +0 body, +1/+2 bogies, +3… wheelsets

      if (v.kind === 'locomotive') {
        if (v.isPlayer) {
          const g = locoGroup.current;
          if (g && g.userData.poseVer !== v.ver) {
            g.userData.poseVer = v.ver;
            g.position.copy(v.pos);
            g.rotation.set(0, v.yaw, v.pitch);
            g.updateMatrixWorld();
          }
          // models with their own bogies and wheels: no procedural running gear under them
          const ownGear = LOCOMOTIVES[v.model]?.ownRunningGear && glbModels[v.model];
          if (!ownGear && inRange) packGear(v, tok);
          continue;
        }
        // GLB near the camera (preset locoModelLod; +10 m to switch back, no flicker), procedural beyond
        // a trainset's rear driving car is the player's own train: always its model, like the front one
        const near = !!v.glbMeshes?.length && (v.isRearCab || locoLodM == null || camD < locoLodM + (v.lodNear ? 10 : 0));
        v.lodNear = near;
        if (near && inRange) for (const m of v.glbMeshes) pushSlot(m, v.mat, tok, v.ver);
        // the procedural body is packed: a stand-in behind the GLB takes no slot (no zero scale)
        if (!near) for (const m of v.procMeshes) pushSlot(m, v.mat, tok, v.ver);
        if (lit) {
          _m.fromArray(v.mat);
          glowIdx = addLocoGlows(v, glowIdx, lampDirty);
        }
        if (!(near && LOCOMOTIVES[v.model]?.ownRunningGear) && inRange) packGear(v, tok);
      } else if (v.kind === 'glb') {
        // licensed wagon/van model (own bogies), instanced per part; preset wagonModelLod: only near
        // the camera, the procedural stand-in (+ freight bogies) beyond and until it loads
        const near = !!v.glbMeshes?.length && (wagonLodM == null || camD < wagonLodM + (v.lodNear ? 10 : 0));
        v.lodNear = near;
        if (near && inRange) for (const m of v.glbMeshes) pushSlot(m, v.mat, tok, v.ver);
        if (v.procMeshes.length) {
          if (!near) for (const m of v.procMeshes) pushSlot(m, v.mat, tok, v.ver);
          if (!near && inRange) packGear(v, tok);
        }
      } else {
        // GLB body near the camera, procedural body further away (lodM / COACH_MODEL_LOD_M)
        let near = false;
        if (v.glbMeshes) {
          // in the saloon view the game's own interior (inside the procedural shell, as before) is the first
          // coach, unless the owner's model is shown inside (setting interior: 'model')
          const saloon = v.isPlayer && v === viewCoach && game.cameraMode === 'interior' && !mv.interior;
          const solo = v === soloV;
          near = !saloon && (solo || camD < lodLimit(v));
          v.lodNear = near;
          if (solo) {
            const g = soloCoachGroup.current;
            if (g && g.userData.poseVer !== v.ver) {
              g.userData.poseVer = v.ver;
              g.matrix.fromArray(v.mat);
              g.matrixWorldNeedsUpdate = true;
            }
          } else if (near && inRange) {
            // only near coaches are instances at all: a zero-scaled instance still costs every vertex
            for (const m of v.glbMeshes) pushSlot(m, v.mat, tok, v.ver);
          }
        }
        // near: the GLB model has its own body, bogies, wheelsets, buffers and couplers, so the
        // procedural body and extras take no slot (they are packed, never zero-scaled)
        if (!near) {
          for (const m of v.procMeshes) pushSlot(m, v.mat, tok, v.ver);
          if (v.extrasMesh) pushSlot(v.extrasMesh, v.mat, tok, v.ver);
        }
        if (strips && stripIdx < MAX_STRIPS && camD < STRIP_RANGE && !v.van && v.spec?.length && (stripAll || v.isPlayer) && !bridgeAt(centerS, 5)) {
          setStrip(lamps.strips, stripIdx++, v.mat, v.spec.length, 9.6, TRACK.ballastTop - TRACK.railTop + 0.06);
        }
        if (!near && inRange) packGear(v, tok);
      }
    }

    // Passenger coach interior inside the first coach, doorway at the front door of the second:
    // only while shown (or their camera view is chosen) and the train has moved
    const g1 = coachInteriorGroup.current;
    if (g1 && viewCoach && (g1.visible || game.cameraMode === 'interior')) placeOnMain(g1, d - viewCoach.offset, COACH_TYPES[viewCoach.type] || COACH_TYPES.lhb);
    const g2 = doorGroup.current;
    if (g2 && doorViewCoach && (g2.visible || game.cameraMode === 'door')) placeOnMain(g2, d - doorViewCoach.offset, COACH_TYPES[doorViewCoach.type] || COACH_TYPES.lhb);

    // Place LV board and flashing red tail lamp on the rear wall of the player train
    // (a trainset's rear driving car has its own tail lamps: the group is hidden but still marks the rear for the rear camera)
    const lastVehicle = consist.brakeVan ? vehicles.find((x) => x.isVan && x.isPlayer) : consist.rearCab ? vehicles.find((x) => x.isRearCab) : vehicles[consist.count];
    if (rearEndGroup.current && lastVehicle) {
      const coachSpec = lastVehicle.isRearCab ? lastVehicle.spec : COACH_TYPES[lastVehicle.type] || COACH_TYPES.lhb;
      const half = lastVehicle.isRearCab ? locoLength(lastVehicle.model) / 2 : coachSpec.length / 2;
      placeOnMain(rearEndGroup.current, d - (lastVehicle.offset + half), coachSpec);
    }

    // Place and smoothly animate Vande Bharat Trailer Car pantographs (rear TC raised in F/N, front TC in R)
    if (vbPanto && vbTcFront) {
      const anim = vbPantoAnim.current;
      const frontTarget = game.train.direction === -1 || !vbTcRear ? 1 : 0;
      const rearTarget = frontTarget === 1 ? 0 : 1;
      const snap = !anim.ready || anim.frontCar !== vbTcFront || anim.rearCar !== vbTcRear;
      if (snap) {
        anim.ready = true;
        anim.frontCar = vbTcFront;
        anim.rearCar = vbTcRear;
        anim.front = frontTarget;
        anim.rear = rearTarget;
        anim.lastFront = -1;
        anim.lastRear = -1;
      } else {
        const prevFront = anim.front;
        const prevRear = anim.rear;
        anim.front = stepPantoLift(anim.front, frontTarget, delta);
        anim.rear = stepPantoLift(anim.rear, rearTarget, delta);
        if (frontTarget === 1 && prevFront < VB_PANTO_ARC_THRESHOLD && anim.front >= VB_PANTO_ARC_THRESHOLD) {
          sceneRefs.pantoTouchObj = vbPantoFrontHeadRef.current;
          sceneRefs.pantoTouchSeq = (sceneRefs.pantoTouchSeq ?? 0) + 1;
        }
        if (rearTarget === 1 && vbTcRear && prevRear < VB_PANTO_ARC_THRESHOLD && anim.rear >= VB_PANTO_ARC_THRESHOLD) {
          sceneRefs.pantoTouchObj = vbPantoRearHeadRef.current;
          sceneRefs.pantoTouchSeq = (sceneRefs.pantoTouchSeq ?? 0) + 1;
        }
      }

      const rig = vbPanto.rig;
      const poseOut = vbPantoPose.current;
      const syncPanto = (grp, v, lower, upper, head, lift, lastLift) => {
        if (!grp) return lastLift;
        if (!v?.mat) {
          grp.visible = false;
          return lastLift;
        }
        grp.visible = true;
        if (grp.userData.poseVer !== v.ver) {
          grp.userData.poseVer = v.ver;
          grp.matrix.fromArray(v.mat);
          grp.matrixWorldNeedsUpdate = true;
        }
        if (Math.abs(lift - lastLift) > 1e-5) {
          solveVbPantoRig(lift, rig, poseOut);
          if (lower) lower.rotation.z = poseOut.lowerAngle;
          if (upper) {
            upper.position.set(poseOut.kneeX, poseOut.kneeY, 0);
            upper.rotation.z = poseOut.upperAngle;
          }
          if (head) head.position.set(poseOut.headX, poseOut.headY, 0);
          return lift;
        }
        return lastLift;
      };

      anim.lastFront = syncPanto(vbPantoFrontRef.current, vbTcFront, vbPantoFrontLowerRef.current, vbPantoFrontUpperRef.current, vbPantoFrontHeadRef.current, anim.front, anim.lastFront);
      anim.lastRear = syncPanto(vbPantoRearRef.current, vbTcRear, vbPantoRearLowerRef.current, vbPantoRearUpperRef.current, vbPantoRearHeadRef.current, anim.rear, anim.lastRear);

      // Only allow OHE contact sparks when the active pantograph is seated against the 5.50 m wire
      if (frontTarget === 1 && anim.front >= VB_PANTO_ARC_THRESHOLD) sceneRefs.activePantoObj = vbPantoFrontHeadRef.current;
      else if (rearTarget === 1 && vbTcRear && anim.rear >= VB_PANTO_ARC_THRESHOLD) sceneRefs.activePantoObj = vbPantoRearHeadRef.current;
      else sceneRefs.activePantoObj = null;
    } else if (sceneRefs.activePantoObj) {
      sceneRefs.activePantoObj = null;
    }

    if (strips || lamps.strips.count) {
      lamps.strips.count = stripIdx;
      lamps.strips.visible = stripIdx > 0;
      if (stripIdx > 0) lamps.strips.instanceMatrix.needsUpdate = true;
    }

    const nextGlowCount = lit ? glowIdx : 0;
    if (lamps.others.count !== nextGlowCount) {
      lamps.others.count = nextGlowCount;
      lamps.others.visible = nextGlowCount > 0;
    }
    if (nextGlowCount > 0) {
      if (lampDirty.mat) lamps.others.instanceMatrix.needsUpdate = true;
      if (lampDirty.col) lamps.others.instanceColor.needsUpdate = true;
    }

    // upload (and re-bound) only the meshes whose slots or instance count changed
    for (const mesh of tg.meshes) {
      if (!mesh.parent) continue;
      const u = mesh.userData;
      if (u.packed) {
        if (mesh.count !== u.n) {
          mesh.count = u.n;
          u.dirty = true;
        }
        mesh.visible = u.n > 0;
      }
      if (!u.dirty) continue;
      u.dirty = false;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.frustumCulled) mesh.computeBoundingSphere();
    }
  }

  // its own materials: clear non-glowing window glass at night + warm saloon lamps on walls/berths
  const soloMats = useMemo(() => soloMaterials({ lit: !!soloModel }), [soloModel]);
  useEffect(() => () => soloMats.dispose(), [soloMats]);
  // from inside the owner's model, the tinted glass reads lighter (as through the real windows)
  const insideGlass = useMemo(() => insideCoach?.parts.find((p) => p.material.transparent)?.material ?? null, [insideCoach]);

  useFrame((state, delta) => {
    const mode = game.cameraMode;
    const isPlaying = game.screen !== 'title' && game.screen !== 'loading' && game.screen !== 'photo'; // photo mode always shows the outside
    const isCab = mode === 'cab' && isPlaying;
    const isInterior = mode === 'interior' && isPlaying;

    // visibility first: updateAll places the interior and doorway groups only while they are shown
    exteriorGroup.current.visible = !isCab;
    cabGroup.current.visible = isCab;
    const mv = modelView.current;
    if (coachInteriorGroup.current) coachInteriorGroup.current.visible = isInterior;
    const isDoor = mode === 'door' && isPlaying;
    if (doorGroup.current) doorGroup.current.visible = isDoor && !mv.door; // classic doorway frame
    if (soloCoachGroup.current) soloCoachGroup.current.visible = (isDoor && mv.door) || (isInterior && mv.interior);
    updateAll(false, delta);
    updateBoardingDoors(delta, isPlaying, isCab);
    updateBoardingWalkers(state.clock.elapsedTime);
    // the door you stand in swings open when you get there (LHB and ICF inward; Vande Bharat slides)
    mv.doorOpen = isDoor && mv.door ? Math.min(1, mv.doorOpen + delta / 1.4) : 0;
    const slide = MODEL_LAYOUTS[modelType].slide;
    if (doorPivot.current && slide) {
      // plug door: out first (first quarter), then along the body towards the middle of the car
      const t = mv.doorOpen;
      const plug = Math.min(1, t / 0.25);
      const along = Math.max(0, (t - 0.25) / 0.75);
      doorPivot.current.position.set(slide.along * (1 - (1 - along) ** 3), 0, slide.plug * (1 - (1 - plug) ** 2));
    } else if (doorPivot.current) doorPivot.current.rotation.y = MODEL_LAYOUTS[playerCoachType].swingDeg * (Math.PI / 180) * (1 - (1 - mv.doorOpen) ** 3);
    // from inside the owner's model, the tinted glass reads lighter (as through the real windows)
    const soloAlpha = isInterior && mv.interior ? 0.45 : 1;
    if (soloMats.glass.length) {
      for (const gm of soloMats.glass) gm.opacity = (gm.userData.baseOpacity ?? gm.opacity) * soloAlpha;
    } else if (insideGlass) {
      insideGlass.userData.baseOpacity ??= insideGlass.opacity;
      insideGlass.opacity = insideGlass.userData.baseOpacity * soloAlpha;
    }
    // retro-reflective X and LV board light up in headlights / station lights at night
    assets.reflectMat.emissiveIntensity = 0.12 + 0.55 * envState.lamps * envState.night;
    if (isInterior) {
      const u = assets.personMat.userData.uniforms;
      u.uTime.value = state.clock.elapsedTime;
      u.uFill.value = 0.3 + 0.25 * envState.night;
      const u2 = assets.personMatV2.userData.uniforms;
      u2.uTime.value = state.clock.elapsedTime;
      u2.uFill.value = COACH_PEOPLE_FILL.day + (COACH_PEOPLE_FILL.night - COACH_PEOPLE_FILL.day) * envState.night;
      u2.uLamp.value = COACH_PEOPLE_FILL.lamp * envState.night; // the coach's own tube lights
    }

    light.current.intensity = game.headlight ? 180 + 180 * envState.night : 0;
    // Preset `headlightLight: 'night'` (ultraLow): the real-time spot light exists only after dark with the
    // headlight on; other presets keep it always on, as before (it lights the track by day too). Toggling
    // a light's visibility changes three's light count and recompiles the lit shaders once (programs are
    // cached afterwards); acceptable, since night only changes with the time-of-day setting.
    light.current.visible = qualityRef.current?.headlightLight === 'night' ? game.headlight && envState.night > 0.5 : true;
    assets.locoMats.lamp.emissiveIntensity = game.headlight ? 4 : 0;

    // the cab (built for the 20.6 m body) moves back to a shorter loco's real nose
    const cabShift = (locoLength(playerLoco) - FORMATION.locomotive.length) / 2;
    if (cabGroup.current.position.x !== cabShift) cabGroup.current.position.x = cabShift;
    sceneRefs.cabShift = cabShift;

    if (isCab) {
      cabMoving.update(Math.min(delta, 0.1), {
        train: game.train,
        kavach: game.kavach,
        kavachOn: kavachActive(),
        vcd: game.vcd,
        headlight: game.headlight,
        cabLight: game.cabLight,
        wipers: game.wipers,
        cabControls: game.cabControls,
        horn: game.input.horn,
        env: envState,
        hotelLoad: consistFor(coachLivery).type === 'lhb', // LHB rakes take hotel load from the loco
        quality: qualityRef.current, // cabRedraw / cabMipmaps (ultraLow); missing = as before
      });
      // cab light (K): warm ceiling lamp + fill on the cab walls (works day or night)
      const lit = game.cabLight ? 1 : 0;
      cabMoving.lamp.material.emissiveIntensity = lit * 3.0;
      assets.locoMats.body.emissive.copy(CAB_WARM);
      assets.locoMats.body.emissiveIntensity = lit * (0.14 + 0.08 * envState.night);
    }

    // Indian Railways tail lamp standard: 75 flashes per minute = 1.25 Hz
    const flash = Math.sin(state.clock.getElapsedTime() * 7.85) > 0.15;
    if (tailLampRef.current) tailLampRef.current.material.emissiveIntensity = flash ? 3.5 : 0.05;
    const dark = envState.lamps;
    const nfx = envState.nightFx ?? 0;
    if (nfx > 0 && state.clock.elapsedTime - stationAt.current > 1) {
      stationAt.current = state.clock.elapsedTime;
      pickStation(game.renderDistance);
    }
    headBeam.on.value = game.headlight ? nfx * (1 + 0.6 * (envState.rain ?? 0)) : 0;
    if (headBeam.on.value > 0 && light.current) {
      headBeam.pos.value.setFromMatrixPosition(light.current.matrixWorld);
      headBeam.dir.value.setFromMatrixPosition(lightTarget.matrixWorld).sub(headBeam.pos.value).normalize();
    }
    // hand-driven glows: a material at zero intensity is skipped by the renderer altogether
    const tailI = flash ? 0.35 + 1.3 * dark : 0;
    lamps.tail.material.uniforms.uIntensity.value = tailI;
    lamps.tail.material.visible = tailI > 0.001;
    const hl = game.headlight ? 1 : 0;
    const headI = hl * (0.25 + 1.4 * dark);
    lamps.head.material.uniforms.uIntensity.value = headI;
    lamps.head.material.visible = headI > 0.001;
    lamps.head.visible = !isCab;
    // The beam is a scattering effect: strongest in fog/rain, subtle on clear nights
    const scatter = Math.min(1, envState.night * 0.45 + (1 - envState.sunVisible) * 0.8 * (0.35 + 0.65 * dark));
    lamps.beam.material.uniforms.uIntensity.value = hl * scatter * (isCab ? 0.35 : 0.6);
    lamps.beam.material.uniforms.uFromLamp.value = isCab ? 0 : nfx;
    lamps.beam.visible = hl * scatter > 0.01;
  }, FRAME_PRIORITY_TRAIN);

  // Instanced meshes by name. One stable callback per name (a new function each render would
  // detach and re-attach every mesh); any attach, swap or removal marks the mesh lists stale.
  // packed: slots are filled from the first each frame and `count` set (GLB bodies, running gear).
  const registerFns = useRef(new Map());
  const register = (name, packed = false) => {
    const key = `${name}|${packed}`;
    let fn = registerFns.current.get(key);
    if (!fn) {
      fn = (el) => {
        targets.current.stale = true;
        if (!el) {
          delete refs.current[name];
          return undefined;
        }
        el.userData.packed = packed;
        el.frustumCulled = !/Bogie|Wheel/.test(name);
        // Layer 1 marks train shadow casters for `shadowMode === 'train'` (Medium / GT 710).
        el.layers.enable(1);
        refs.current[name] = el;
        return () => {
          if (refs.current[name] === el) delete refs.current[name];
          targets.current.stale = true;
        };
      };
      registerFns.current.set(key, fn);
    }
    return fn;
  };

  // Tag non-instanced player train shadow casters with layer 1 for `shadowMode === 'train'`
  useLayoutEffect(() => {
    for (const g of [locoGroup.current, coachInteriorGroup.current, soloCoachGroup.current, rearEndGroup.current, vbPantoFrontRef.current, vbPantoRearRef.current]) {
      g?.traverse((o) => {
        if (o.isMesh && o.castShadow) o.layers.enable(1);
      });
    }
  }, [playerLocoRes, locoShadowGeo, soloModel, passengers, modelPassengers, lastVehicleType, vbPanto]);

  const nLocoAll = counts.locos.length;
  const nLhb = counts.lhbCoaches.length;
  const nIcf = counts.icfCoaches.length;
  const nBoxn = counts.boxnWagons.length;
  const nCoachAll = counts.coaches.length;
  // GLB wagon stand-ins (preset wagonModelLod) run on the freight bogies and coach wheelsets too
  const nWagonGear = wagonProxies ? counts.glbAll : 0;
  const T = ORDER_TRAIN;

  return (
    <group>
      <primitive object={boardDoors.doorway} />
      <primitive object={boardDoors.leaf} />
      {boardWalkers && <primitive object={boardWalkers.mesh} />}
      {vbLeaves?.all.map((m) => <primitive key={m.uuid} object={m} />)}
      {/* Player locomotive: regular meshes (for cab view and headlight) */}
      <group ref={locoGroup}>
        <group ref={exteriorGroup}>
          {playerLocoRes.parts.map((p) => (
            <mesh
              key={p.key}
              geometry={p.geometry}
              material={p.material}
              castShadow={!locoShadowProxy && !p.material.transparent && p.key !== 'glass'}
              receiveShadow
              renderOrder={opaqueOrder(p.material, T)}
            />
          ))}
          {/* draws nothing on screen: casts the GLB loco's shadow at ~3k triangles */}
          {locoShadowGeo && <mesh geometry={locoShadowGeo} material={SHADOW_ONLY_MAT} castShadow />}
        </group>
        <group ref={cabGroup} visible={false}>
          <primitive object={cabMoving.group} />
          {Object.entries(assets.cab).map(([key, geo]) => {
            const material = assets.locoMats[key] ?? assets.locoMats.body;
            return <mesh key={key} geometry={geo} material={material} renderOrder={opaqueOrder(material, ORDER_INSIDE)} />;
          })}
        </group>
        <spotLight ref={light} position={[10.4, 4.0, 0]} angle={0.2} penumbra={0.6} distance={320} decay={1} color="#fff6dd" />
        <primitive object={lightTarget} />
        <primitive object={lamps.head} />
        <primitive object={lamps.beam} />
      </group>

      {/* Passenger Coach Interior (visible in 'interior' camera mode) */}
      <group ref={coachInteriorGroup} visible={false}>
        {!insideCoach &&
          Object.entries(assets.interiors[playerCoachType]).map(([key, geo]) => {
            const material = interiorMaterials[key] ?? interiorMaterials.body;
            return (
              <mesh
                key={`${playerCoachType}${key}`}
                geometry={geo}
                material={material}
                castShadow={key === 'body'}
                receiveShadow={key === 'body'}
                renderOrder={opaqueOrder(material, ORDER_INSIDE)}
              />
            );
          })}
        <primitive object={insideCoach ? modelPassengers : passengers} />
      </group>

      {/* The coach you are in, on the owner's model (coach + door views): berths folded, the door view's door swings open */}
      <group ref={soloCoachGroup} visible={false} matrixAutoUpdate={false}>
        {soloModel && (
          <>
            {soloModel.inside.fixed.map((p, k) => (
              <mesh key={`f${k}`} geometry={p.geometry} material={soloMats.of(p.material)} receiveShadow renderOrder={opaqueOrder(p.material, ORDER_INSIDE)} />
            ))}
            {soloModel.interiorParts?.map((p, k) => (
              <mesh key={`i${k}`} geometry={p.geometry} material={soloMats.of(p.material)} receiveShadow renderOrder={opaqueOrder(p.material, ORDER_INSIDE)} />
            ))}
            <mesh geometry={soloModel.shadowOnly.geometry} material={soloModel.shadowOnly.material} castShadow />
            <group ref={doorPivot} position={soloModel.inside.hinge}>
              {soloModel.inside.door.map((p, k) => (
                <mesh key={`d${k}`} geometry={p.geometry} material={soloMats.of(p.material, true)} position={soloModel.inside.hinge.map((v) => -v)} receiveShadow renderOrder={opaqueOrder(p.material, ORDER_INSIDE)} />
              ))}
            </group>
          </>
        )}
      </group>

      {/* Player train rear: iconic yellow 'LV' board & flashing red tail LED */}
      <group ref={doorGroup} visible={false}>
        {Object.entries(assets.doorways[playerCoachType]).map(([key, geo]) => (
          <mesh key={`${playerCoachType}${key}`} geometry={geo} material={interiorMaterials.body} renderOrder={ORDER_INSIDE} />
        ))}
      </group>

      <group ref={rearEndGroup} visible={!consist.rearCab}>
        {Object.entries(assets.rearEnds[lastVehicleType]).map(([key, geo]) => (
          <mesh key={`${lastVehicleType}${key}`} geometry={geo} material={key === 'reflect' ? assets.reflectMat : assets.interiorMats.body} castShadow renderOrder={T} />
        ))}
        <primitive object={lamps.tail} />
        <mesh ref={tailLampRef} position={[-0.04, 1.98, -0.8]} renderOrder={T}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshStandardMaterial ref={wrapCsmRef} color="#ff1111" emissive="#ff1111" emissiveIntensity={3.5} roughness={0.1} />
        </mesh>
      </group>

      <primitive object={lamps.others} />
      <primitive object={lamps.strips} />

      {/* Vande Bharat Trailer Car articulated roof pantographs (TC1 car 2 + TC2 car 7; rear raised in F/N, front in R) */}
      {vbPanto && (
        <>
          <group ref={vbPantoFrontRef} visible={false} matrixAutoUpdate={false}>
            <mesh geometry={vbPanto.rig.base} material={vbPanto.mat} castShadow receiveShadow renderOrder={T} />
            <mesh ref={vbPantoFrontLowerRef} position={[vbPanto.rig.pivotX, vbPanto.rig.pivotY, 0]} geometry={vbPanto.rig.lowerArm} material={vbPanto.mat} castShadow receiveShadow renderOrder={T} />
            <mesh ref={vbPantoFrontUpperRef} geometry={vbPanto.rig.upperArm} material={vbPanto.mat} castShadow receiveShadow renderOrder={T} />
            <mesh ref={vbPantoFrontHeadRef} userData={{ yawFlip: 1 }} geometry={vbPanto.rig.head} material={vbPanto.mat} castShadow receiveShadow renderOrder={T} />
          </group>
          <group ref={vbPantoRearRef} visible={false} matrixAutoUpdate={false}>
            <group rotation={[0, Math.PI, 0]}>
              <mesh geometry={vbPanto.rig.base} material={vbPanto.mat} castShadow receiveShadow renderOrder={T} />
              <mesh ref={vbPantoRearLowerRef} position={[vbPanto.rig.pivotX, vbPanto.rig.pivotY, 0]} geometry={vbPanto.rig.lowerArm} material={vbPanto.mat} castShadow receiveShadow renderOrder={T} />
              <mesh ref={vbPantoRearUpperRef} geometry={vbPanto.rig.upperArm} material={vbPanto.mat} castShadow receiveShadow renderOrder={T} />
              <mesh ref={vbPantoRearHeadRef} userData={{ yawFlip: -1 }} geometry={vbPanto.rig.head} material={vbPanto.mat} castShadow receiveShadow renderOrder={T} />
            </group>
          </group>
        </>
      )}

      {/* Instanced meshes for all other locomotives (AI + parked): the GLB body (packed: near the
          camera only with preset locoModelLod) and the procedural body (before the GLB loads, or beyond) */}
      {Object.entries(counts.modelCounts).flatMap(([model, n]) => [
        ...(glbLocoParts[model] ?? []).map((p) => (
          <instancedMesh key={`${model}${p.key}`} ref={register(`ploco_${model}_${p.key}`, true)} args={[p.geometry, p.shared, n]} receiveShadow renderOrder={opaqueOrder(p.shared, T)} />
        )),
        ...(!glbLocoParts[model] || locoLod != null ? procLocoParts : []).map((p) => (
          <instancedMesh key={`${model}${p.key}`} ref={register(`ploco_${model}_${p.key}`, true)} args={[p.geometry, p.shared, n]} receiveShadow renderOrder={opaqueOrder(p.shared, T)} />
        )),
      ])}

      {/* Instanced meshes for coach body shells by variant */}
      {Object.entries(counts.variantCounts).flatMap(([variant, n]) => {
        const variantKey = variant.replace(/-(player|parked)$/, '');
        const isPlayerCoach = variant.endsWith('-player');
        // procedural body, plus the GLB body (near-camera level of detail) once loaded, as `${variant}g`
        const sets = [['', coachVariants[variantKey] || coachVariants['lhb-red']]];
        const glbCoach = isPlayerCoach ? playerCoachRes.byKey[variantKey] : coachModels[variantKey];
        if (glbCoach) sets.push(['g', glbCoach.parts]);
        const parked = variant.endsWith('-parked');
        return sets.flatMap(([g, parts]) => parts.map((p, k) => (p.shadowOnly && parked ? null : (
          <instancedMesh
            key={`${variant}${g}${k}`}
            ref={register(`cv_${variant}${g}_${k}`, true)}
            args={[p.geometry, litAtStations(p.material), n]}
            castShadow={!parked && (g === '' || p.shadowOnly)}
            receiveShadow={!p.shadowOnly}
            renderOrder={opaqueOrder(p.material, T)}
          />
        ))));
      })}

      {/* LHB coach extras (bellows, water tanks, CBC couplers) */}
      {nLhb > 0 && <instancedMesh ref={register('lhbCoachExtras', true)} args={[assets.lhbExtras, assets.mats.body, nLhb]} castShadow receiveShadow renderOrder={T} />}

      {/* ICF coach extras (buffers, screw couplers, battery boxes, brake hoses) */}
      {nIcf > 0 && <instancedMesh ref={register('icfCoachExtras', true)} args={[assets.icfExtras, assets.mats.body, nIcf]} castShadow receiveShadow renderOrder={T} />}

      {/* Licensed wagons and brake vans (own bogies) */}
      {Object.entries(counts.glb).flatMap(([type, n]) =>
        (stockModels[type]?.parts ?? []).map((p, k) => (
          <instancedMesh key={`glb${type}${k}`} ref={register(`glb_${type}_${k}`, true)} args={[p.geometry, p.material, n]} castShadow={type !== 'bcna' && type !== 'btpn'} receiveShadow renderOrder={opaqueOrder(p.material, T)} />
        )),
      )}
      {/* their procedural stand-ins (preset wagonModelLod): beyond the distance and until the GLB loads */}
      {Object.entries(wagonProxyGeos).map(([type, geo]) => (
        <instancedMesh key={`wproxy${type}`} ref={register(`wproxy_${type}`, true)} args={[geo, assets.mats.body, counts.glb[type]]} castShadow={type !== 'bcna' && type !== 'btpn'} receiveShadow renderOrder={T} />
      ))}

      {/* Bogies and wheels (packed: only vehicles within the camera's far plane take a slot) */}
      {nLhb > 0 && <instancedMesh ref={register('lhbCoachBogie', true)} args={[assets.lhbBogie, assets.mats.running, nLhb * 2]} castShadow renderOrder={T} />}
      {nIcf > 0 && <instancedMesh ref={register('icfCoachBogie', true)} args={[assets.icfBogie, assets.mats.running, nIcf * 2]} castShadow renderOrder={T} />}
      {nBoxn + nWagonGear > 0 && <instancedMesh ref={register('boxnBogie', true)} args={[assets.icfBogie, assets.mats.running, (nBoxn + nWagonGear) * 2]} castShadow renderOrder={T} />}
      <instancedMesh ref={register('locoBogie', true)} args={[assets.locoBogie, assets.mats.running, nLocoAll * 2]} castShadow renderOrder={T} />

      {/* Wheels */}
      {(!allLocosLoaded || locoLod != null) && <instancedMesh ref={register('locoWheel', true)} args={[assets.locoWheel, assets.mats.running, nLocoAll * 6]} renderOrder={T} />}
      <instancedMesh ref={register('coachWheel', true)} args={[assets.coachWheel, assets.mats.running, (nCoachAll + nWagonGear) * 4]} renderOrder={T} />
    </group>
  );
}
