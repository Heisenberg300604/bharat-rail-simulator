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
import { game, formation, useGameValue, setLocoModelAvailable, kavachActive } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { FORMATION, COACH_TYPES, COACH_MODELS, COACH_MODEL_LOD_M, MODEL_LOAD_RADIUS_M, LIVERIES, PARKED_TRAINS, AI_TRAINS, TRACK, LOCOMOTIVES, STATIONS, consistFor, locoLength, firstCoachGap } from '../../config/gameConfig.js';
import { neededModelKeys, modelLoadRadius } from '../../state/modelNeeds.js';
import { useStickyKeys } from '../../state/useStickyKeys.js';
import { vehiclePose } from '../../simulation/routeMath.js';
import { lines, mainLine, downLine } from '../../world/trackLayout.js';
import { buildLocomotive, buildBogieFrame, buildWheelset, buildCoachExtras, buildRearEndIndicators, tailLampPosition } from '../../world/models/trainModels.js';
import { getCoachVariants, coachVariantKey } from '../../world/models/coaches.js';
import { buildCabInterior, buildCabMoving } from './CabInterior.jsx';
import { buildCoachInterior, createInteriorMaterials, coachEye, COACH_LAYOUTS, INTERIOR_FLOOR, buildDoorway, doorEye, MODEL_LAYOUTS, modelCoachEye, modelDoorEye, modelSeats } from './CoachInterior.jsx';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildPersonGeometry, createPeopleMaterial, makeCrowdMesh, randomPerson, ANIM, SEATED } from '../../world/models/people.js';
import { buildPersonGeometryNear } from '../../world/models/peopleGeometry.js';
import { seededRandom } from '../../world/geometry.js';
import { loadMergedModel, measureLampAnchors } from '../../world/models/loadGlbModel.js';
import { makeLiveryMaterial } from '../../world/models/coachLiveries.js';
import { createGlowMaterial, createBeamMesh, makeGlowMesh, setGlow, disposeGlowMaterial } from '../../world/glow.js';
import { envState, onEnvironmentChange } from '../../world/environment.js';
import { assetUrl } from '../../assetUrl.js';

// Lamp positions in the locomotive's local frame (x forward, y up, z right)
// for the procedural stand-in; loaded models get their own (measureLampAnchors).
const HEADLAMP = [10.3, 4.05, 0];
const MARKERS = [
  [10.32, 2.35, 1.05],
  [10.32, 2.35, -1.05],
];
const DEFAULT_ANCHORS = { head: HEADLAMP, markers: MARKERS };
const _v = new THREE.Vector3();

/** Retro-reflective paint (the X and the LV board): a little glow in its own colour. */
function makeReflectiveMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0 });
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
 * Builds the list of all rail vehicles:
 * 1. Player train (locomotive + 8 coaches on UP main)
 * 2. Stationary parked trains at station platforms
 * 3. Dynamic AI trains operating on the DOWN main line
 */
function buildVehicleList(coachSetting, playerLoco = 'wap7') {
  const list = [];
  const consist = consistFor(coachSetting);
  const playerType = consist.type;
  const playerLivery = consist.livery;

  // 1. Player train on main line (locomotive + coaches with proper spacing per coach type)
  const L = locoLength(playerLoco);
  list.push({
    kind: 'locomotive',
    type: 'locomotive',
    line: mainLine,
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
      line: mainLine,
      offset: playerBack + playerSpec.length / 2,
      dynamic: true,
      isPlayer: true,
      livery: playerLivery,
      slr: !!consist.slr && i === consist.count - 1, // guard's van at the rear
      reverseHeading: false,
    });
    playerBack += playerSpec.length;
  }
  // goods trains end with the guard's brake van
  if (consist.brakeVan) {
    const van = COACH_TYPES[consist.brakeVan];
    list.push({ kind: 'glb', isVan: true, type: consist.brakeVan, line: mainLine, offset: playerBack + playerGap + van.length / 2, dynamic: true, isPlayer: true, reverseHeading: false });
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
        reverseHeading: false,
      });
      back += ct.length;
    }
    if (ptType === 'boxn') list.push({ kind: 'glb', isVan: true, type: 'bvzi', line, centerS: pt.frontS - back - gap - COACH_TYPES.bvzi.length / 2, reverseHeading: false });
  }

  // 3. AI Trains on the DOWN main line (running towards the route start)
  if (!downLine) return list;
  AI_TRAINS.forEach((def, aiIdx) => {
    const ct = COACH_TYPES[def.type] || COACH_TYPES.lhb;
    const gap = ct.gap ?? 0.5;
    const L = locoLength(def.loco ?? 'wap7');

    // AI Locomotive (leading end)
    list.push({
      kind: 'locomotive',
      type: 'locomotive',
      line: downLine,
      dynamic: true,
      isAi: true,
      aiIndex: aiIdx,
      offsetFromFront: L / 2,
      livery: 'wap7',
      model: def.loco ?? 'wap7',
      reverseHeading: true,
    });

    let back = L;
    for (let i = 0; i < def.coaches; i++) {
      back += i === 0 ? firstCoachGap(def.loco ?? 'wap7', def.type) : gap;
      list.push({
        kind: 'coach',
        type: def.type,
        line: downLine,
        dynamic: true,
        isAi: true,
        aiIndex: aiIdx,
        offsetFromFront: back + ct.length / 2,
        livery: def.livery,
        reverseHeading: true,
      });
      back += ct.length;
    }
    if (def.type === 'boxn') list.push({ kind: 'glb', isVan: true, type: 'bvzi', line: downLine, dynamic: true, isAi: true, aiIndex: aiIdx, offsetFromFront: back + gap + COACH_TYPES.bvzi.length / 2, reverseHeading: true });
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
  const keep = [];
  for (let t = 0; t < src.position.count; t += 3) {
    if (Math.max(src.position.getY(t), src.position.getY(t + 1), src.position.getY(t + 2)) < b.min.y + 0.12) keep.push(t);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src)) {
    const n = attr.itemSize;
    const a = new Float32Array(keep.length * 3 * n);
    keep.forEach((t, i) => {
      for (let v = 0; v < 3; v++) for (let c = 0; c < n; c++) a[(i * 3 + v) * n + c] = attr.getComponent(t + v, c);
    });
    out.setAttribute(name, new THREE.BufferAttribute(a, n));
  }
  const xh = front ? b.max.x : b.min.x;
  const yh = b.min.y;
  out.applyMatrix4(new THREE.Matrix4().makeTranslation(xh, yh, 0).multiply(new THREE.Matrix4().makeRotationZ(front ? Math.PI / 2 : -Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(-xh, -yh, 0)));
  return out;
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
  const vehicles = useMemo(() => buildVehicleList(coachLivery, playerLoco), [coachLivery, playerLoco, routeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const assets = useMemo(() => {
    const loco = buildLocomotive();
    return {
      loco,
      cab: buildCabInterior(),
      interiors: { lhb: buildCoachInterior('lhb'), icf: buildCoachInterior('icf') },
      interiorMaterials: createInteriorMaterials(),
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
      rearEnds: { lhb: buildRearEndIndicators('lhb'), icf: buildRearEndIndicators('icf'), boxn: buildRearEndIndicators('boxn'), van: buildRearEndIndicators('van') },
      doorways: { lhb: buildDoorway('lhb'), icf: buildDoorway('icf') },
      reflectMat: makeReflectiveMaterial(),
      mats: makeMaterials(),
      locoMats: makeMaterials(),
      interiorMats: makeMaterials(),
    };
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
    return { head, tail, beam, others };
  }, []);
  useEffect(
    () => () => {
      for (const m of [lamps.head, lamps.tail, lamps.others]) {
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
        ...Object.values(assets.rearEnds.lhb),
        ...Object.values(assets.rearEnds.icf),
        ...Object.values(assets.rearEnds.boxn),
        ...Object.values(assets.rearEnds.van),
        ...Object.values(assets.doorways.lhb),
        ...Object.values(assets.doorways.icf),
      ];
      all.forEach((g) => g.dispose());
      [...Object.values(assets.mats), ...Object.values(assets.locoMats), ...Object.values(assets.interiorMats)].forEach((m) => m.dispose());
      const im = assets.interiorMaterials;
      [im.body, im.glass, im.lamp, assets.personMat, assets.personMatV2, assets.personMatV2.userData.depth, assets.reflectMat].forEach((m) => m.dispose());
      im.dispose();
    },
    [assets],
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
    const st = { alive: true, requested: new Set() };
    locoLoads.current = st;
    return () => {
      st.alive = false;
    };
  }, []);
  useEffect(() => {
    const st = locoLoads.current;
    for (const id of neededLocos ? neededLocos.split(',') : []) {
      if (st.requested.has(id)) continue;
      st.requested.add(id);
      loadMergedModel(locoUrl(id), { forwardAxis: 'z' })
        .then((m) => {
          setLocoModelAvailable(id, true);
          if (st.alive) setGlbModels((prev) => ({ ...prev, [id]: m }));
        })
        // stand-in locos (e.g. WAP-5) have no file yet: they quietly keep the procedural body
        .catch((err) => !LOCOMOTIVES[id].standIn && console.warn(`${id} model failed to load, using procedural loco:`, err));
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
      loadMergedModel(assetUrl(`models/stock/${COACH_TYPES[type].model}`), { forwardAxis: 'z' })
        .then((m) => st.alive && setStockModels((prev) => ({ ...prev, [type]: m })))
        .catch((err) => console.warn(`${type} model failed to load:`, err));
    }
  }, [neededStock]);
  // lamps sit on each model's real nose, so the glows never float in front of the cab
  const anchors = useMemo(() => Object.fromEntries(Object.entries(glbModels).map(([id, m]) => [id, measureLampAnchors(m.parts)])), [glbModels]);
  const playerAnchors = anchors[playerLoco] ?? DEFAULT_ANCHORS;
  useLayoutEffect(() => {
    const [hx, hy, hz] = playerAnchors.head;
    setGlow(lamps.head, 0, hx, hy, hz, 2.2, '#fff6e0');
    playerAnchors.markers.forEach(([x, y, z], i) => setGlow(lamps.head, i + 1, x, y, z, 0.8, '#fff2d0'));
    lamps.head.instanceMatrix.needsUpdate = true;
    lamps.head.computeBoundingSphere();
    lamps.beam.position.set(hx + 0.1, hy - 0.05, hz);
    light.current?.position.set(hx + 0.1, hy - 0.05, hz);
  }, [playerAnchors, lamps]);

  const coachVariants = useMemo(getCoachVariants, []);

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
          const k = coachVariantKey(v.type, v.livery, v.slr);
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
      loadMergedModel(assetUrl(`models/stock/${spec.file}`), { forwardAxis: 'z', separate: /^(Door_|Berth_M_)/ })
        .then((m) => {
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
          // repaint chosen source colours (livery by position, or plain swaps) on every
          // opaque palette part; everything else keeps the model's own colours
          const matMap = new Map(); // the model's material → this livery's
          const parts = m.parts.map((p) => {
            if (!(spec.recolour || spec.swap) || !p.material.map || p.material.transparent) return p;
            const material = makeLiveryMaterial(p.material, spec);
            disposables.push(material);
            matMap.set(p.material, material);
            return { ...p, material };
          });
          // the coach you are in (coach and door views), drawn on its own (plan I1/I2)
          const dc = soloCoachGeometry(m);
          const inside = dc && {
            fixed: dc.fixed.map((p) => ({ ...p, material: matMap.get(p.material) ?? p.material })),
            door: dc.door.map((p) => ({ ...p, material: matMap.get(p.material) ?? p.material })),
            // hinged on the edge towards the middle of the coach: on the outer face for an
            // outward-swinging LHB door, the inner face for an inward ICF door
            hinge: [dc.box.min.x, 0, MODEL_LAYOUTS[spec.file.startsWith('icf') ? 'icf' : 'lhb'].hinge === 'outer' ? dc.box.min.z : dc.box.max.z],
            doorX: dc.doorX,
          };
          // the detailed body casts no shadow; an invisible coach-sized box casts it (last part)
          const box = new THREE.Box3();
          m.parts.forEach((p) => box.union(p.geometry.boundingBox));
          const shadowBox = new THREE.BoxGeometry(box.max.x - box.min.x - 1.2, box.max.y - 1.0, Math.min(box.max.z - box.min.z, 3.3) * 0.97);
          shadowBox.translate((box.max.x + box.min.x) / 2, (box.max.y + 0.95) / 2, 0);
          disposables.push(shadowBox);
          const shadowOnly = { geometry: shadowBox, material: SHADOW_ONLY_MAT, shadowOnly: true };
          setCoachModels((prev) => ({ ...prev, [variant]: { ...m, parts: [...parts, shadowOnly], inside, shadowOnly } }));
        })
        .catch((err) => console.warn(`${variant} coach model failed to load, using the procedural coach:`, err));
    }
  }, [neededCoachVariants]);
  const camera = useThree((s) => s.camera);
  /** GLB detail distance for a coach (per model, else COACH_MODEL_LOD_M); +10 m to switch back (no flicker). */
  const lodLimit = (v) => (COACH_MODELS[v.variantKey]?.lodM ?? COACH_MODEL_LOD_M) + (v.lodNear ? 10 : 0);

  // Inside the first coach: the interior for the chosen coach type, with
  // passengers sitting on the berths around you.
  const consist = consistFor(coachLivery);
  const playerCoachType = consist.type === 'icf' ? 'icf' : 'lhb'; // which passenger interior to build
  const lastVehicleType = consist.brakeVan ? 'van' : consist.type; // what the X / LV board / tail lamp mount on (brake van: no X)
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
    const rand = seededRandom(playerCoachType === 'icf' ? 73 : 74);
    const floor = MODEL_LAYOUTS[playerCoachType].floor;
    const people = modelSeats(playerCoachType, rand).map(({ x, z, yaw }) => {
      const person = randomPerson(rand, rand() < 0.45 ? 'woman' : rand() < 0.15 ? 'child' : 'man');
      person.headLoad = 0;
      person.bag = 0;
      return { x, y: floor, z, yaw, person, anim: ANIM.sit, phase: rand() };
    });
    return seatedCrowd(people, assets, peopleSetting);
  }, [playerCoachType, assets, peopleSetting]);
  useEffect(() => () => modelPassengers.geometry.dispose(), [modelPassengers]);
  // the owner's model for the first coach (coach view) and the second (door view), once loaded
  const modelOf = (v) => (interiorSetting === 'model' && v && coachModels[v.variantKey]?.inside ? coachModels[v.variantKey] : null);
  const insideCoach = modelOf(vehicles[1]);
  const doorCoach = modelOf(vehicles[2]);
  const soloModel = cameraMode === 'interior' ? insideCoach : cameraMode === 'door' ? doorCoach : null;
  const modelView = useRef({ interior: false, door: false, doorOpen: 0 });
  modelView.current.interior = !!insideCoach;
  modelView.current.door = !!doorCoach;
  const soloCoachGroup = useRef();
  const doorPivot = useRef();
  useLayoutEffect(() => {
    sceneRefs.coachEye = insideCoach ? modelCoachEye(playerCoachType) : coachEye(playerCoachType);
    sceneRefs.doorEye = doorCoach ? modelDoorEye(playerCoachType, doorCoach.inside.doorX) : doorEye(playerCoachType);
    const [tx, ty, tz] = tailLampPosition(lastVehicleType);
    setGlow(lamps.tail, 0, tx - 0.05, ty, tz, 1.1, '#ff2a1a');
    lamps.tail.instanceMatrix.needsUpdate = true;
    if (tailLampRef.current) tailLampRef.current.position.set(tx + 0.03, ty, tz);
  }, [playerCoachType, lastVehicleType, lamps, insideCoach, doorCoach]);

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

  const counts = useMemo(() => {
    const coaches = vehicles.filter((v) => v.kind === 'coach');
    const lhbCoaches = coaches.filter((v) => v.type === 'lhb');
    const icfCoaches = coaches.filter((v) => v.type === 'icf');
    const boxnWagons = coaches.filter((v) => v.type === 'boxn');

    const variantCounts = {};
    for (const v of coaches) {
      v.variantKey = coachVariantKey(v.type, v.livery, v.slr);
      v.variant = `${v.variantKey}${v.dynamic ? '' : '-parked'}`;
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
    for (const v of vehicles) {
      if (v.kind !== 'glb') continue;
      glb[v.type] ??= 0;
      v.glbIndex = glb[v.type]++;
    }
    return { coaches, lhbCoaches, icfCoaches, boxnWagons, locos, otherLocos, modelCounts, variantCounts, glb };
  }, [vehicles]);

  const locoGroup = useRef();
  const cabGroup = useRef();
  // moving cab parts: live instrument canvas, TE/BE stick, reverser, A9 handle, horn stick, wipers, cab lamp
  const cabMoving = useMemo(buildCabMoving, []);
  useEffect(() => () => cabMoving.dispose(), [cabMoving]);
  const coachInteriorGroup = useRef();
  const rearEndGroup = useRef();
  const doorGroup = useRef();
  const tailLampRef = useRef();
  const exteriorGroup = useRef();
  const light = useRef();
  const refs = useRef({}); // instanced meshes by name

  const lightTarget = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(90, 0, 0);
    return o;
  }, []);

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
    for (const v of counts.otherLocos) {
      if (glbModels[v.model]) continue; // procedural stand-in: paint it
      r[`ploco_${v.model}_paint`]?.setColorAt(v.modelIndex, _c.set(LIVERIES[v.livery].paint));
      r[`ploco_${v.model}_paint2`]?.setColorAt(v.modelIndex, _c.set(LIVERIES[v.livery].paint2));
    }
    for (const id of Object.keys(LOCOMOTIVES)) for (const key of ['paint', 'paint2']) if (r[`ploco_${id}_${key}`]?.instanceColor) r[`ploco_${id}_${key}`].instanceColor.needsUpdate = true;
    updateAll(true);
  }, [partsByModel, coachVariants, coachModels, counts]); // eslint-disable-line react-hooks/exhaustive-deps

  const pose = {};
  const pt = {};

  function placeRunningGear(v, centerS, distance, bogieMesh, bogieIndex, wheelMesh, wheelIndex, spec, reverseHeading = false, pitch = 0) {
    if (!bogieMesh) return;
    const rp = reverseHeading ? -pitch : pitch;
    for (let b = 0; b < 2; b++) {
      const bOffset = (b === 0 ? spec.bogieSpacing / 2 : -spec.bogieSpacing / 2) * (reverseHeading ? -1 : 1);
      const bs = centerS + bOffset;
      v.line.sample(bs, pt);
      orient(_q, -pt.heading + (reverseHeading ? Math.PI : 0), rp);
      bogieMesh.setMatrixAt(bogieIndex + b, _m.compose(_p.set(pt.x, TRACK.railTop + pt.y, pt.z), _q, _one));

      if (wheelMesh) {
        spec.axleOffsets.forEach((ax, a) => {
          const axOffset = ax * (reverseHeading ? -1 : 1);
          v.line.sample(bs + axOffset, pt);
          orient(_q, -pt.heading + (reverseHeading ? Math.PI : 0), rp);
          _qs.setFromAxisAngle(_axis, (-distance / spec.wheelRadius) * (reverseHeading ? -1 : 1));
          _q.multiply(_qs);
          wheelMesh.setMatrixAt(wheelIndex + b * spec.axleOffsets.length + a, _m.compose(_p.set(pt.x, TRACK.railTop + spec.wheelRadius + pt.y, pt.z), _q, _one));
        });
      }
    }
  }

  /** Zero-scale the procedural bogies (2) and wheelsets (6) of a loco whose model has its own. */
  const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
  function hideRunningGear(bogieIndex, wheelIndex) {
    const r = refs.current;
    for (let b = 0; b < 2; b++) r.locoBogie?.setMatrixAt(bogieIndex + b, _zero);
    for (let w = 0; w < 6; w++) r.locoWheel?.setMatrixAt(wheelIndex + w, _zero);
  }

  /** Running AI locos show their headlight; parked ones only red marker lamps. Uses _m. */
  function addLocoGlows(v, idx) {
    if (idx > 60) return idx;
    const a = anchors[v.model] ?? DEFAULT_ANCHORS;
    if (v.isAi) {
      _v.set(...a.head).applyMatrix4(_m);
      setGlow(lamps.others, idx++, _v.x, _v.y, _v.z, 2.4, '#fff4dc');
    }
    for (const mk of a.markers) {
      _v.set(...mk).applyMatrix4(_m);
      setGlow(lamps.others, idx++, _v.x, _v.y, _v.z, 0.7, v.isAi ? '#fff2d0' : '#ff3b2a');
    }
    return idx;
  }

  function updateAll(includeParked) {
    const r = refs.current;
    const d = game.renderDistance;
    let glowIdx = 0;
    let parkedFlip = false; // a parked coach crossed the GLB detail distance
    const glbSlots = {}; // near coaches packed into the first instances of each GLB mesh
    const lit = envState.lamps > 0.02;
    const playing = game.screen !== 'title' && game.screen !== 'loading' && game.screen !== 'photo';
    // on the owner's model, the coach you are in is drawn on its own (soloCoachGroup): the first in
    // the coach view (berths folded), the second in the door view (its door open)
    const mv = modelView.current;
    const soloV = !playing ? null : game.cameraMode === 'interior' && mv.interior ? vehicles[1] : game.cameraMode === 'door' && mv.door ? vehicles[2] : null;

    for (const v of vehicles) {
      const isLoco = v.kind === 'locomotive';
      const spec = isLoco ? { ...FORMATION.locomotive, bogieSpacing: FORMATION.locomotive.bogieSpacing * (locoLength(v.model) / FORMATION.locomotive.length) } : COACH_TYPES[v.type] || COACH_TYPES.lhb;
      // models with their own bogies and wheels: hide the procedural running gear under them
      const ownGear = isLoco && LOCOMOTIVES[v.model]?.ownRunningGear && glbModels[v.model];

      if (!v.dynamic && !includeParked) {
        // parked GLB coaches never move, but switch detail level as the camera comes and goes
        if (v.lodPos && camera.position.distanceTo(v.lodPos) < lodLimit(v) !== v.lodNear) parkedFlip = true;
        // parked locos never move, but their marker lamps still need a glow slot
        if (isLoco && lit) {
          vehiclePose(v.line, v.centerS, spec.bogieSpacing, pose);
          orient(_q, v.reverseHeading ? pose.yaw + Math.PI : pose.yaw, v.reverseHeading ? -pose.pitch : pose.pitch);
          _m.compose(_p.set(pose.x, TRACK.railTop + pose.y, pose.z), _q, _one);
          glowIdx = addLocoGlows(v, glowIdx);
        }
        continue;
      }

      let centerS;
      let dist;

      if (v.isAi) {
        const aiTrain = game.aiTrains?.[v.aiIndex];
        const front = aiTrain ? aiTrain.front : AI_TRAINS[v.aiIndex]?.startFront ?? 0;
        centerS = front + v.offsetFromFront;
        dist = front;
      } else if (v.dynamic) {
        centerS = d - v.offset;
        dist = d;
      } else {
        centerS = v.centerS;
        dist = v.centerS;
      }

      vehiclePose(v.line, centerS, spec.bogieSpacing, pose);
      const yaw = v.reverseHeading ? pose.yaw + Math.PI : pose.yaw;
      const pitch = v.reverseHeading ? -pose.pitch : pose.pitch;
      orient(_q, yaw, pitch);
      _m.compose(_p.set(pose.x, TRACK.railTop + pose.y, pose.z), _q, _one);

      if (v.kind === 'glb') {
        // licensed wagon/van model (with its own bogies), instanced per part
        stockModels[v.type]?.parts.forEach((_, k) => r[`glb_${v.type}_${k}`]?.setMatrixAt(v.glbIndex, _m));
        continue;
      }

      if (v.isPlayer && isLoco) {
        const g = locoGroup.current;
        g.position.set(pose.x, TRACK.railTop + pose.y, pose.z);
        g.rotation.set(0, yaw, pitch);
        g.updateMatrixWorld();
        if (ownGear) hideRunningGear(0, 0);
        else if (r.locoBogie) placeRunningGear(v, centerS, dist, r.locoBogie, 0, r.locoWheel, 0, spec, false, pose.pitch);
      } else if (isLoco) {
        const pli = v.locoIndex;
        for (const part of partsByModel[v.model]) r[`ploco_${v.model}_${part.key}`]?.setMatrixAt(v.modelIndex, _m);
        if (lit) glowIdx = addLocoGlows(v, glowIdx);
        if (ownGear) hideRunningGear((pli + 1) * 2, (pli + 1) * 6);
        else if (r.locoBogie) placeRunningGear(v, centerS, dist, r.locoBogie, (pli + 1) * 2, r.locoWheel, (pli + 1) * 6, spec, v.reverseHeading, pose.pitch);
      } else {
        const variantKey = v.variantKey;
        const glbBody = coachModels[variantKey];
        // GLB body near the camera, procedural body further away (lodM / COACH_MODEL_LOD_M)
        let near = false;
        if (glbBody) {
          v.lodPos = (v.lodPos ?? new THREE.Vector3()).copy(_p);
          // in the saloon view the game's own interior (inside the procedural shell, as before) is the first
          // coach, unless the owner's model is shown inside (setting interior: 'model')
          const saloon = v.isPlayer && v === vehicles[1] && game.cameraMode === 'interior' && !modelView.current.interior;
          const solo = v === soloV;
          near = !saloon && (solo || camera.position.distanceTo(_p) < lodLimit(v));
          v.lodNear = near;
          if (solo) {
            const g = soloCoachGroup.current;
            if (g) {
              g.matrix.copy(_m);
              g.matrixWorldNeedsUpdate = true;
            }
          } else if (near) {
            // only near coaches are instances at all: a zero-scaled instance still costs every vertex
            const slot = glbSlots[v.variant] ?? 0;
            glbSlots[v.variant] = slot + 1;
            glbBody.parts.forEach((_, k) => r[`cv_${v.variant}g_${k}`]?.setMatrixAt(slot, _m));
          }
        }
        const procParts = coachVariants[variantKey] || coachVariants['lhb-red'];
        procParts.forEach((_, k) => r[`cv_${v.variant}_${k}`]?.setMatrixAt(v.variantIndex, near ? _zero : _m));

        const isIcf = v.type === 'icf';
        const isBoxn = v.type === 'boxn';
        const extrasMesh = isBoxn ? null : isIcf ? r.icfCoachExtras : r.lhbCoachExtras;
        const bogieMesh = isBoxn ? r.boxnBogie : isIcf ? r.icfCoachBogie : r.lhbCoachBogie;

        if (near) {
          // the model has its own bogies, wheelsets, buffers and couplers
          extrasMesh?.setMatrixAt(v.typeIndex, _zero);
          for (let b = 0; b < 2; b++) bogieMesh?.setMatrixAt(v.typeIndex * 2 + b, _zero);
          for (let w = 0; w < 4; w++) r.coachWheel?.setMatrixAt(v.coachIndex * 4 + w, _zero);
        } else {
          extrasMesh?.setMatrixAt(v.typeIndex, _m);
          placeRunningGear(v, centerS, dist, bogieMesh, v.typeIndex * 2, r.coachWheel, v.coachIndex * 4, spec, v.reverseHeading, pose.pitch);
        }
      }
    }

    // Place passenger coach interior inside the first coach of the player train
    if (coachInteriorGroup.current && vehicles[1]) {
      const firstCoach = vehicles[1];
      const coachSpec = COACH_TYPES[firstCoach.type] || COACH_TYPES.lhb;
      const coachS = d - firstCoach.offset;
      vehiclePose(mainLine, coachS, coachSpec.bogieSpacing, pose);
      coachInteriorGroup.current.position.set(pose.x, TRACK.railTop + pose.y, pose.z);
      coachInteriorGroup.current.rotation.set(0, pose.yaw, pose.pitch);
      coachInteriorGroup.current.updateMatrixWorld();
    }

    // The doorway view stands at the front door of the second coach
    if (doorGroup.current && vehicles[2]) {
      const c2 = vehicles[2];
      const spec2 = COACH_TYPES[c2.type] || COACH_TYPES.lhb;
      vehiclePose(mainLine, d - c2.offset, spec2.bogieSpacing, pose);
      doorGroup.current.position.set(pose.x, TRACK.railTop + pose.y, pose.z);
      doorGroup.current.rotation.set(0, pose.yaw, pose.pitch);
      doorGroup.current.updateMatrixWorld();
    }

    // Place LV board and flashing red tail lamp on the rear wall of the player train
    const lastVehicle = consist.brakeVan ? vehicles.find((x) => x.isVan && x.isPlayer) : vehicles[consist.count];
    if (rearEndGroup.current && lastVehicle) {
      const lastCoach = lastVehicle;
      const coachSpec = COACH_TYPES[lastCoach.type] || COACH_TYPES.lhb;
      const rearS = d - (lastCoach.offset + coachSpec.length / 2);
      vehiclePose(mainLine, rearS, coachSpec.bogieSpacing, pose);
      rearEndGroup.current.position.set(pose.x, TRACK.railTop + pose.y, pose.z);
      rearEndGroup.current.rotation.set(0, pose.yaw, pose.pitch);
      rearEndGroup.current.updateMatrixWorld();
    }

    if (lit || lamps.others.count) {
      lamps.others.count = lit ? glowIdx : 0;
      lamps.others.instanceMatrix.needsUpdate = true;
      lamps.others.instanceColor.needsUpdate = true;
      lamps.others.frustumCulled = false;
    }

    for (const mesh of Object.values(r)) {
      if (!mesh || !mesh.parent) continue;
      if (!includeParked && !mesh.userData.dynamic && mesh.frustumCulled) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (includeParked || mesh.userData.dynamic) mesh.computeBoundingSphere();
    }

    // GLB coach meshes draw only their packed near instances (parked ones: set in the full pass)
    for (const variant of Object.keys(counts.variantCounts)) {
      const glb = coachModels[variant.replace('-parked', '')];
      if (!glb || (!includeParked && variant.endsWith('-parked'))) continue;
      glb.parts.forEach((_, k) => {
        const mesh = r[`cv_${variant}g_${k}`];
        if (!mesh) return;
        mesh.count = glbSlots[variant] ?? 0;
        mesh.computeBoundingSphere();
      });
    }
    if (parkedFlip) updateAll(true);
  }

  useFrame((state, delta) => {
    updateAll(false);
    const mode = game.cameraMode;
    const isPlaying = game.screen !== 'title' && game.screen !== 'loading' && game.screen !== 'photo'; // photo mode always shows the outside
    const isCab = mode === 'cab' && isPlaying;
    const isInterior = mode === 'interior' && isPlaying;

    exteriorGroup.current.visible = !isCab;
    cabGroup.current.visible = isCab;
    const mv = modelView.current;
    if (coachInteriorGroup.current) coachInteriorGroup.current.visible = isInterior;
    const isDoor = mode === 'door' && isPlaying;
    if (doorGroup.current) doorGroup.current.visible = isDoor && !mv.door; // classic doorway frame
    if (soloCoachGroup.current) soloCoachGroup.current.visible = (isDoor && mv.door) || (isInterior && mv.interior);
    // the door you stand in swings open when you get there (LHB outward, ICF inward)
    mv.doorOpen = isDoor && mv.door ? Math.min(1, mv.doorOpen + delta / 1.4) : 0;
    if (doorPivot.current) doorPivot.current.rotation.y = MODEL_LAYOUTS[playerCoachType].swingDeg * (Math.PI / 180) * (1 - (1 - mv.doorOpen) ** 3);
    // from inside the owner's model, the tinted glass reads lighter (as through the real windows)
    const glass = insideCoach?.parts.find((p) => p.material.transparent)?.material;
    if (glass) {
      glass.userData.baseOpacity ??= glass.opacity;
      glass.opacity = glass.userData.baseOpacity * (isInterior && mv.interior ? 0.45 : 1);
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

    light.current.intensity = game.headlight ? 70 + 90 * envState.night : 0;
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
        horn: game.input.horn,
        env: envState,
        hotelLoad: consistFor(coachLivery).type === 'lhb', // LHB rakes take hotel load from the loco
      });
      // cab light (K) after dark: warm fill on the cab walls
      const lit = game.cabLight && envState.lamps > 0.3 ? 1 : 0;
      cabMoving.lamp.material.emissiveIntensity = lit * 2.5;
      assets.locoMats.body.emissive.set('#ffd8a0');
      assets.locoMats.body.emissiveIntensity = lit * 0.12;
    }

    // Indian Railways tail lamp standard: 75 flashes per minute = 1.25 Hz
    const flash = Math.sin(state.clock.getElapsedTime() * 7.85) > 0.15;
    if (tailLampRef.current) tailLampRef.current.material.emissiveIntensity = flash ? 3.5 : 0.05;
    const dark = envState.lamps;
    lamps.tail.material.uniforms.uIntensity.value = flash ? 0.35 + 1.3 * dark : 0;
    const hl = game.headlight ? 1 : 0;
    lamps.head.material.uniforms.uIntensity.value = hl * (0.25 + 1.4 * dark);
    lamps.head.visible = !isCab;
    // The beam is a scattering effect: strongest in fog/rain, subtle on clear nights
    const scatter = Math.min(1, envState.night * 0.45 + (1 - envState.sunVisible) * 0.8 * (0.35 + 0.65 * dark));
    lamps.beam.material.uniforms.uIntensity.value = hl * scatter * (isCab ? 0.35 : 0.6);
    lamps.beam.visible = hl * scatter > 0.01;
  }, FRAME_PRIORITY_TRAIN);

  const register = (name, dynamic = false) => (el) => {
    if (el) {
      el.userData.dynamic = dynamic;
      el.frustumCulled = !/Bogie|Wheel/.test(name);
      refs.current[name] = el;
    } else {
      delete refs.current[name];
    }
  };

  const nLocoAll = counts.locos.length;
  const nLhb = counts.lhbCoaches.length;
  const nIcf = counts.icfCoaches.length;
  const nBoxn = counts.boxnWagons.length;
  const nCoachAll = counts.coaches.length;

  return (
    <group>
      {/* Player locomotive: regular meshes (for cab view and headlight) */}
      <group ref={locoGroup}>
        <group ref={exteriorGroup}>
          {locoParts.map((p) => (
            <mesh key={p.key} geometry={p.geometry} material={p.material} castShadow={!p.material.transparent && p.key !== 'glass'} receiveShadow />
          ))}
        </group>
        <group ref={cabGroup} visible={false}>
          <primitive object={cabMoving.group} />
          {Object.entries(assets.cab).map(([key, geo]) => (
            <mesh key={key} geometry={geo} material={assets.locoMats[key] ?? assets.locoMats.body} />
          ))}
        </group>
        <spotLight ref={light} position={[10.4, 4.0, 0]} angle={0.2} penumbra={0.6} distance={320} decay={1} color="#fff6dd" />
        <primitive object={lightTarget} />
        <primitive object={lamps.head} />
        <primitive object={lamps.beam} />
      </group>

      {/* Passenger Coach Interior (visible in 'interior' camera mode) */}
      <group ref={coachInteriorGroup} visible={false}>
        {!insideCoach &&
          Object.entries(assets.interiors[playerCoachType]).map(([key, geo]) => (
            <mesh
              key={`${playerCoachType}${key}`}
              geometry={geo}
              material={assets.interiorMaterials[key] ?? assets.interiorMaterials.body}
              castShadow={key === 'body'}
              receiveShadow={key === 'body'}
            />
          ))}
        <primitive object={insideCoach ? modelPassengers : passengers} />
      </group>

      {/* The coach you are in, on the owner's model (coach + door views): berths folded, the door view's door swings open */}
      <group ref={soloCoachGroup} visible={false} matrixAutoUpdate={false}>
        {soloModel && (
          <>
            {soloModel.inside.fixed.map((p, k) => (
              <mesh key={`f${k}`} geometry={p.geometry} material={p.material} receiveShadow />
            ))}
            <mesh geometry={soloModel.shadowOnly.geometry} material={soloModel.shadowOnly.material} castShadow />
            <group ref={doorPivot} position={soloModel.inside.hinge}>
              {soloModel.inside.door.map((p, k) => (
                <mesh key={`d${k}`} geometry={p.geometry} material={p.material} position={soloModel.inside.hinge.map((v) => -v)} receiveShadow />
              ))}
            </group>
          </>
        )}
      </group>

      {/* Player train rear: iconic yellow 'LV' board & flashing red tail LED */}
      <group ref={doorGroup} visible={false}>
        {Object.entries(assets.doorways[playerCoachType]).map(([key, geo]) => (
          <mesh key={`${playerCoachType}${key}`} geometry={geo} material={assets.interiorMaterials.body} />
        ))}
      </group>

      <group ref={rearEndGroup}>
        {Object.entries(assets.rearEnds[lastVehicleType]).map(([key, geo]) => (
          <mesh key={`${lastVehicleType}${key}`} geometry={geo} material={key === 'reflect' ? assets.reflectMat : assets.interiorMats.body} castShadow />
        ))}
        <primitive object={lamps.tail} />
        <mesh ref={tailLampRef} position={[-0.04, 1.98, -0.8]}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshStandardMaterial color="#ff1111" emissive="#ff1111" emissiveIntensity={3.5} roughness={0.1} />
        </mesh>
      </group>

      <primitive object={lamps.others} />

      {/* Instanced meshes for all other locomotives (AI + parked) */}
      {Object.entries(counts.modelCounts).flatMap(([model, n]) =>
        partsByModel[model].map((p) => (
          <instancedMesh key={`${model}${p.key}`} ref={register(`ploco_${model}_${p.key}`, true)} args={[p.geometry, p.shared, n]} receiveShadow />
        )),
      )}

      {/* Instanced meshes for coach body shells by variant */}
      {Object.entries(counts.variantCounts).flatMap(([variant, n]) => {
        const variantKey = variant.replace('-parked', '');
        // procedural body, plus the GLB body (near-camera level of detail) once loaded, as `${variant}g`
        const sets = [['', coachVariants[variantKey] || coachVariants['lhb-red']]];
        if (coachModels[variantKey]) sets.push(['g', coachModels[variantKey].parts]);
        const parked = variant.endsWith('parked');
        return sets.flatMap(([g, parts]) => parts.map((p, k) => (p.shadowOnly && parked ? null : (
          <instancedMesh
            key={`${variant}${g}${k}`}
            ref={register(`cv_${variant}${g}_${k}`, !parked)}
            args={[p.geometry, p.material, n]}
            castShadow={!parked && (g === '' || p.shadowOnly)}
            receiveShadow={!p.shadowOnly}
          />
        ))));
      })}

      {/* LHB coach extras (bellows, water tanks, CBC couplers) */}
      {nLhb > 0 && <instancedMesh ref={register('lhbCoachExtras', true)} args={[assets.lhbExtras, assets.mats.body, nLhb]} castShadow receiveShadow />}

      {/* ICF coach extras (buffers, screw couplers, battery boxes, brake hoses) */}
      {nIcf > 0 && <instancedMesh ref={register('icfCoachExtras', true)} args={[assets.icfExtras, assets.mats.body, nIcf]} castShadow receiveShadow />}

      {/* Licensed wagons and brake vans (own bogies) */}
      {Object.entries(counts.glb).flatMap(([type, n]) =>
        (stockModels[type]?.parts ?? []).map((p, k) => (
          <instancedMesh key={`glb${type}${k}`} ref={register(`glb_${type}_${k}`, true)} args={[p.geometry, p.material, n]} castShadow={type !== 'bcna' && type !== 'btpn'} receiveShadow />
        )),
      )}

      {/* Bogies */}
      {nLhb > 0 && <instancedMesh ref={register('lhbCoachBogie')} args={[assets.lhbBogie, assets.mats.running, nLhb * 2]} castShadow />}
      {nIcf > 0 && <instancedMesh ref={register('icfCoachBogie')} args={[assets.icfBogie, assets.mats.running, nIcf * 2]} castShadow />}
      {nBoxn > 0 && <instancedMesh ref={register('boxnBogie')} args={[assets.icfBogie, assets.mats.running, nBoxn * 2]} castShadow />}
      <instancedMesh ref={register('locoBogie')} args={[assets.locoBogie, assets.mats.running, nLocoAll * 2]} castShadow />

      {/* Wheels */}
      {!allLocosLoaded && <instancedMesh ref={register('locoWheel')} args={[assets.locoWheel, assets.mats.running, nLocoAll * 6]} />}
      <instancedMesh ref={register('coachWheel')} args={[assets.coachWheel, assets.mats.running, nCoachAll * 4]} />
    </group>
  );
}
