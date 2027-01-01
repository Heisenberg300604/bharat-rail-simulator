#!/usr/bin/env node
// rake.mjs — golden data for the P4 port of the RAKE: which rail vehicles exist and where each sits in its train
// (mobile Train/RakeLayout.cs = web components/Train/Train.jsx buildVehicleList).
//
// Usage: cd web && node scripts/golden/rake.mjs
//
// Train.jsx cannot be imported in Node (React, three.js), so buildVehicleList (Train.jsx lines 203-316) is
// re-written below LINE FOR LINE, on the web's own exported config (gameConfig.js consistFor, firstCoachGap,
// locoLength, COACH_TYPES, FORMATION, LOCOMOTIVES, COACH_MODELS), the real active route (routes/activeRoute.js
// PARKED_TRAINS / AI_TRAINS) and the real track lines (world/trackLayout.js lines / mainLine / downLine).
// Also copied: locoSpec (Train.jsx 188-196), the per-vehicle spec of buildTargets (line 973), the variant key
// (Train.jsx -> world/models/coaches.js coachVariantKey, imported)
// and lodLimit's distance (Train.jsx 747, without the +10 m hysteresis).
// Writes ../shared/golden-tests/rake.json; copy it to mobile/Assets/Tests/EditMode/TestData/ (the C# test
// RakeGoldenTests.cs reads it from there). Every expected value is COMPUTED here, never typed.
//
// JsonUtility cannot read null: absent strings are "", absent numbers 0.
import { writeFileSync, readFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

const active = await import('../../src/game/routes/activeRoute.js');
const layout = await import('../../src/game/world/trackLayout.js');
const { FORMATION, COACH_TYPES, COACH_MODELS, COACH_MODEL_LOD_M, LOCOMOTIVES, CONSISTS, consistFor, locoLength, firstCoachGap, rakeCount, rakeLimits, rakeSettingKey, rakeKind, playerConsist, pairTrain, vanAt, vanTurned, acAt, hasSaloon, hasCoachSeats, hasRakeMix, RAKE_MIXES, COACH_SEATS, trainConfigFor } = await import('../../src/game/config/gameConfig.js');

const ROUTES = ['net-ndls-agc', 'net-csmt-pune', 'net-adra-gmo', 'net-bza-vskp'];
const ROUTE_CONSISTS = ['red', 'shatabdi', 'freight']; // the 'contrast' livery of a parked rake depends on the player's

const { coachVariantKey } = await import('../../src/game/world/models/coaches.js');

// ---- Train.jsx locoSpec (lines 188-196)
function locoSpec(model) {
  const base = FORMATION.locomotive;
  return { ...base, bogieSpacing: LOCOMOTIVES[model]?.bogieSpacing ?? base.bogieSpacing * (locoLength(model) / base.length) };
}

// ---- Train.jsx endVan
function endVan(type, livery, i, count, reverse, mix) {
  const van = vanAt(type, livery, i, count);
  const ac = acAt(type, livery, i, count, mix);
  let acNo = 0; // its place among the AC coaches of its class: A1, A2 … B1, B2 …
  if (ac) for (let j = 0; j < i; j++) if (acAt(type, livery, j, count, mix) === ac) acNo++;
  return { van, ac, acNo, reverseHeading: vanTurned(van, i) ? !reverse : reverse };
}

// ---- Train.jsx buildVehicleList (lines 203-316). PARKED_TRAINS, AI_TRAINS, lines, mainLine and downLine are
// module-level live bindings there; here they are read from the same modules at call time.
function buildVehicleList(coachSetting, playerLoco = 'wap7', count = consistFor(coachSetting).count, mix = 'mixed') {
  const { PARKED_TRAINS, AI_TRAINS, EXTRA_TRAFFIC } = active;
  const { lines, playerLine, downLine, extraLines } = layout;
  const list = [];
  const consist = { ...consistFor(coachSetting), count };
  const playerType = consist.type;
  const playerLivery = consist.livery;

  // 1. Player train on main line (locomotive + coaches with proper spacing per coach type)
  const L = locoLength(playerLoco);
  list.push({
    kind: 'locomotive',
    type: 'locomotive',
    line: playerLine,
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
      line: playerLine,
      offset: playerBack + playerSpec.length / 2,
      dynamic: true,
      isPlayer: true,
      livery: playerLivery,
      ...endVan(playerType, playerLivery, i, consist.count, false, mix),
    });
    playerBack += playerSpec.length;
  }
  // a trainset (Vande Bharat) ends with a second driving car, turned round
  if (consist.rearCab) {
    const RL = locoLength(consist.rearCab);
    playerBack += firstCoachGap(consist.rearCab, playerType);
    list.push({ kind: 'locomotive', type: 'locomotive', line: playerLine, offset: playerBack + RL / 2, dynamic: true, isRearCab: true, livery: LOCOMOTIVES[consist.rearCab].livery ?? 'wap7', model: consist.rearCab, reverseHeading: true });
    playerBack += RL;
  }
  // goods trains end with the guard's brake van
  if (consist.brakeVan) {
    const van = COACH_TYPES[consist.brakeVan];
    list.push({ kind: 'glb', isVan: true, type: consist.brakeVan, line: playerLine, offset: playerBack + playerGap + van.length / 2, dynamic: true, isPlayer: true, reverseHeading: false });
  }

  // 2. Parked trains at station yards
  for (const pt of PARKED_TRAINS) {
    const line = lines.find((l) => l.id === pt.line);
    if (!line) continue;
    let back = 0;
    const L = locoLength(pt.loco ?? 'wap7');
    list.push({ kind: 'locomotive', type: 'locomotive', line, centerS: pt.frontS - L / 2, livery: 'wap7', model: pt.loco ?? 'wap7', reverseHeading: false, parkedIndex: PARKED_TRAINS.indexOf(pt) });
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
        parkedIndex: PARKED_TRAINS.indexOf(pt),
      });
      back += ct.length;
    }
    if (ptType === 'boxn') list.push({ kind: 'glb', isVan: true, type: 'bvzi', line, centerS: pt.frontS - back - gap - COACH_TYPES.bvzi.length / 2, reverseHeading: false, parkedIndex: PARKED_TRAINS.indexOf(pt) });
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
        ...endVan(def.type, def.livery, i, def.coaches, true),
      });
      back += ct.length;
    }
    if (def.type === 'boxn') list.push({ kind: 'glb', isVan: true, type: 'bvzi', line: downLine, dynamic: true, isAi: true, aiIndex: aiIdx, offsetFromFront: back + gap + COACH_TYPES.bvzi.length / 2, reverseHeading: true });
  });

  // 4. MT2: AI trains on the extra running lines, either direction
  EXTRA_TRAFFIC.forEach((def, xi) => {
    const line = extraLines[def.line];
    if (!line) return;
    const ct = COACH_TYPES[def.type] || COACH_TYPES.lhb;
    const gap = ct.gap ?? 0.5;
    const loco = def.loco ?? 'wap7';
    const L = locoLength(loco);
    const rev = def.dir !== 1;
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

// One list item as the C# test reads it (RakeVehicle + VehicleSpec fields).
function row(v) {
  const isLoco = v.kind === 'locomotive';
  const spec = isLoco ? locoSpec(v.model) : COACH_TYPES[v.type] || COACH_TYPES.lhb; // Train.jsx buildTargets line 973
  const variantKey = v.kind === 'coach' ? coachVariantKey(v.type, v.livery, v.van || v.ac) : ''; // Train.jsx line 843
  return {
    kind: v.kind,
    type: v.type,
    loco: v.model ?? '',
    livery: v.livery ?? '',
    van: v.van ?? '',
    ac: v.ac ?? '',
    acNo: v.acNo ?? 0,
    isVan: !!v.isVan,
    owner: v.isPlayer || v.isRearCab ? 'player' : v.isAi ? 'ai' : v.isExtra ? 'extra' : 'parked',
    rearCab: !!v.isRearCab,
    line: v.line.id,
    dynamic: !!v.dynamic,
    reverseHeading: !!v.reverseHeading,
    trainIndex: v.isAi || v.isExtra ? v.aiIndex : v.isPlayer || v.isRearCab ? 0 : v.parkedIndex,
    offset: v.offset ?? 0,
    centerS: v.centerS ?? 0,
    offsetFromFront: v.offsetFromFront ?? 0,
    length: isLoco ? locoLength(v.model) : spec.length,
    bogieSpacing: spec.bogieSpacing,
    wheelRadius: spec.wheelRadius,
    axles: spec.axleOffsets.length,
    variantKey,
    lodM: v.kind === 'coach' ? (COACH_MODELS[variantKey]?.lodM ?? COACH_MODEL_LOD_M) : 0, // Train.jsx lodLimit line 747
  };
}

const out = { _generated: 'web/scripts/golden/rake.mjs', player: [], routes: [] };

// the player's train: every consist x every loco (plus an unknown consist id: falls back to the red rake)
if (!active.setActiveRoute(ROUTES[0]) && active.routeId !== ROUTES[0]) throw new Error('route not active: ' + ROUTES[0]);
for (const consist of [...Object.keys(CONSISTS), 'blue']) {
  for (const loco of Object.keys(LOCOMOTIVES)) {
    const list = buildVehicleList(consist, loco).filter((v) => v.isPlayer || v.isRearCab);
    out.player.push({ consist, loco, firstCoachGap: firstCoachGap(loco, consistFor(consist).type), vehicles: list.map(row) });
  }
}

// parked + AI trains of real network legs
for (const id of ROUTES) {
  if (!active.setActiveRoute(id) && active.routeId !== id) throw new Error('route not active: ' + id);
  for (const consist of ROUTE_CONSISTS) {
    const list = buildVehicleList(consist, 'wap7').filter((v) => !v.isPlayer && !v.isRearCab);
    out.routes.push({ id, consist, lineIds: layout.lines.map((l) => l.id), vehicles: list.map(row) });
  }
}

// the chosen train length (RakeLengthStepper / rakeLength.test.js rules) and the trainset pairing
const { computeFormation } = await import('../../src/game/simulation/routeMath.js');
const { trainMass } = await import('../../src/game/simulation/trainSimulation.js');
// gameStore.js formationFor (it cannot be imported in Node: React, localStorage), line for line
function formationFor(consistId, locoId, settings) {
  const c = playerConsist({ ...settings, coachLivery: consistId });
  const ct = COACH_TYPES[c.type] ?? COACH_TYPES.lhb;
  const f = computeFormation({ locomotive: { ...FORMATION.locomotive, length: locoLength(locoId) }, coach: ct, coachCount: c.count, couplingGap: ct.gap ?? FORMATION.couplingGap });
  if (c.brakeVan) f.totalLength += (ct.gap ?? FORMATION.couplingGap) + COACH_TYPES[c.brakeVan].length;
  if (c.rearCab) f.totalLength += firstCoachGap(c.rearCab, c.type) + locoLength(c.rearCab);
  return f;
}
out.lengths = [];
for (const consist of Object.keys(CONSISTS)) {
  for (const want of [null, 1, 4, 7, 10, 16, 18, 25, 40, 99]) {
    const settings = want == null ? {} : { coachCount: want, wagonCount: want };
    const lim = rakeLimits(consist);
    const loco = CONSISTS[consist].loco ?? 'wap7';
    const count = rakeCount(consist, settings);
    const list = buildVehicleList(consist, loco, count).filter((v) => v.isPlayer || v.isRearCab);
    out.lengths.push({
      consist, loco, want: want ?? 0, count, min: lim?.min ?? 0, max: lim?.max ?? 0, kind: rakeKind(consist) ?? '', settingKey: rakeSettingKey(consist) ?? '',
      totalLength: formationFor(consist, loco, settings).totalLength,
      massT: trainMass(trainConfigFor(loco, consist), count).staticT, vehicles: list.length, lastOffset: list.at(-1).offset,
    });
  }
}
out.pairs = [];
for (const loco of Object.keys(LOCOMOTIVES))
  for (const consist of Object.keys(CONSISTS))
    for (const changed of ['loco', 'consist']) {
      const p = pairTrain(loco, consist, changed);
      out.pairs.push({ loco, consist, changed, outLoco: p.locomotive, outConsist: p.coachLivery });
    }

// vanAt / vanTurned on their own, short rakes included
out.vans = [];
for (const [type, liveries] of [['icf', ['icfBlue', 'icfBrick', 'icfUtkrisht']], ['lhb', ['lhb', 'lhbBlue', 'humsafar', 'tejas', 'duronto']], ['vb', ['vandeBharat', 'vandeBharatOrange']], ['boxn', ['boxn']], ['bcna', ['']]])
  for (const livery of liveries)
    for (const count of [1, 3, 4, 8, 22])
      for (const i of new Set([0, 1, count - 2, count - 1])) {
        if (i < 0 || i >= count) continue;
        const van = vanAt(type, livery, i, count);
        out.vans.push({ type, livery, count, i, van: van ?? '', turned: vanTurned(van, i), key: coachVariantKey(type, livery, van) });
      }

// the blue ICF's coach mix: every length x mix, as the player's train (acAt, numbers, variant keys, order)
out.mixes = [];
for (const mix of [...Object.keys(RAKE_MIXES), 'nonsense'])
  for (const consist of ['icfBlue', 'icfUtkrisht', 'red'])
    for (let count = 2; count <= 24; count++) {
      const list = buildVehicleList(consist, 'wap7', count, mix).filter((v) => v.isPlayer);
      // Train.jsx viewCoach / doorViewCoach: the first and second coach that is neither a van nor an AC coach
      const own = list.filter((v) => v.kind === 'coach' && !v.van && !v.ac);
      out.mixes.push({ consist, count, mix, ac: list.slice(1).map((v) => v.ac ?? ''), acNo: list.slice(1).map((v) => v.acNo), keys: list.slice(1).map((v) => coachVariantKey(v.type, v.livery, v.van || v.ac)), viewCoach: own[0] ? list.indexOf(own[0]) : 0, doorCoach: own[1] ? list.indexOf(own[1]) : 0 });
    }

// which cameras a train has: a coach to sit in, several places in it
out.saloons = [];
for (const consist of Object.keys(CONSISTS))
  for (const icfRake of Object.keys(RAKE_MIXES))
    for (const interior of ['model', 'classic']) out.saloons.push({ consist, icfRake, interior, mix: hasRakeMix(consist), saloon: hasSaloon({ coachLivery: consist, icfRake }), seats: hasCoachSeats({ coachLivery: consist, icfRake, interior }) });

// state/interiorDefault.js
const { interiorFor, INTERIOR_VERSION } = await import('../../src/game/state/interiorDefault.js');
out.interiors = [];
for (const interior of ['', 'model', 'classic', 'nonsense'])
  for (const interiorVersion of [0, INTERIOR_VERSION])
    for (const quality of ['ultraLow', 'medium']) out.interiors.push({ interior, interiorVersion, light: quality === 'ultraLow', out: interiorFor({ interior: interior || undefined, interiorVersion: interiorVersion || undefined }, quality).interior });

// the places in the Coach and Door cameras: CoachInterior.jsx cannot be imported in Node (JSX), so its own text is run
const src = readFileSync(join(__dirname, '../../src/game/components/Train/CoachInterior.jsx'), 'utf8');
const part = src.slice(src.indexOf('export const MODEL_LAYOUTS'), src.indexOf('export function modelSeats')).replace(/^export /gm, '').replace(/\/\*\*[^*]*$/, '').replace(/\/\*\*(?:(?!\*\/)[\s\S])*$/, '');
const eyes = new Function(`${part}\nreturn { MODEL_LAYOUTS, modelBayX, modelCoachEye, modelCoachEyes, modelDoorEye };`)();
const LOOK_PITCH = Number(/COACH_LOOK_PITCH_DEG = (-?[\d.]+)/.exec(src)[1]);
out.places = [];
for (const type of ['icf', 'lhb', 'vb']) {
  const all = type === 'vb' ? { window: eyes.modelCoachEye(type) } : eyes.modelCoachEyes(type);
  for (const [seat, p] of Object.entries(all)) out.places.push({ type, seat, eye: p.eye, yawDeg: p.yawDeg, pitchDeg: p.pitchDeg ?? LOOK_PITCH, round: !!p.round });
}
out.bays = ['icf', 'lhb'].flatMap((type) => Array.from({ length: 9 }, (_, k) => ({ type, k, x: eyes.modelBayX(type, k) })));
// CameraRig.jsx door view: turning inwards you step in (smoothstep, turnIn, ez), copied line for line
const smoothstep = (x, a, b) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
out.doorEyes = [];
for (const type of ['icf', 'lhb'])
  for (let yawDeg = -180; yawDeg <= 180; yawDeg += 15) {
    const seat = eyes.modelDoorEye(type, 8.962);
    const turnIn = smoothstep(-Math.sin((yawDeg * Math.PI) / 180), -0.05, 0.6);
    out.doorEyes.push({ type, yawDeg, startYawDeg: seat.yawDeg, eye: [seat.eye[0], seat.eye[1], seat.eye[2] + (seat.insideZ - seat.eye[2]) * turnIn] });
  }
out.seatIds = COACH_SEATS.map((x) => x.id);

// world/models/coachBay.js: where each piece of the saloon stands, the fans' axles, and what clearSaloon takes away
const THREE = await import('three');
const { assembleSaloon, clearSaloon, BAY_XS, BAY_HALF, LEAF_HINGE } = await import('../../src/game/world/models/coachBay.js');
const mark = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); g.setIndex([0, 1, 2]); return [{ geometry: g, material: new THREE.MeshBasicMaterial() }]; };
const names = ['Bay', 'BayLite', 'Part', 'PartLite', 'EndA', 'EndB', 'EndDoorA', 'EndDoorB', 'EndDoorC', 'Labels'];
const model = Object.fromEntries(names.map((k) => [k, mark()]));
const built = assembleSaloon(model);
out.saloon = names.map((node) => {
  const p = built.find((x) => x.material === model[node][0].material).geometry.attributes.position;
  return { node, xs: Array.from({ length: p.count / 3 }, (_, i) => p.getX(i * 3)) };
});
out.bayXs = BAY_XS;
out.bayHalf = BAY_HALF;
out.leafHinge = LEAF_HINGE;
out.fittings = [];
const material = new THREE.MeshBasicMaterial();
for (const x of [0, 7.4, 8.52, 8.7, 9.2, 9.407, 9.8, 10.45, 10.6])
  for (const y of [0.8, 1.29, 1.35, 1.6, 2.5, 3.2, 3.4, 3.9, 4.0])
    for (const z of [0.5, 1.55, 1.6, 1.61, 1.612, 1.64])
      for (const s of [1, -1]) {
        const g = new THREE.BufferGeometry();
        const v = [x * s, y, z * s, x * s + 0.01, y, z * s, x * s, y + 0.01, z * s].map(Math.fround);
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
        g.setIndex([0, 1, 2]);
        out.fittings.push({ v, gone: clearSaloon([{ geometry: g, material }])[0].geometry.index.count === 0 });
      }

const file = join(sharedOut, 'rake.json');
writeFileSync(file, JSON.stringify(out));
console.log(`rake.json: ${out.player.length} player trains, ${out.routes.length} route lists ` + `(${out.routes.map((r) => r.vehicles.length).join(', ')} vehicles) -> ${file}`);
