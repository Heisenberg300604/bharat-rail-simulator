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
// (Train.jsx 843 -> world/models/coaches.js coachVariantKey 248-256; coaches.js imports three, so it is copied)
// and lodLimit's distance (Train.jsx 747, without the +10 m hysteresis).
// Writes ../shared/golden-tests/rake.json; copy it to mobile/Assets/Tests/EditMode/TestData/ (the C# test
// RakeGoldenTests.cs reads it from there). Every expected value is COMPUTED here, never typed.
//
// JsonUtility cannot read null: absent strings are "", absent numbers 0.
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

const active = await import('../../src/game/routes/activeRoute.js');
const layout = await import('../../src/game/world/trackLayout.js');
const { FORMATION, COACH_TYPES, COACH_MODELS, COACH_MODEL_LOD_M, LOCOMOTIVES, CONSISTS, consistFor, locoLength, firstCoachGap } = await import('../../src/game/config/gameConfig.js');

const ROUTES = ['net-ndls-agc', 'net-csmt-pune', 'net-adra-gmo', 'net-bza-vskp'];
const ROUTE_CONSISTS = ['red', 'shatabdi', 'freight']; // the 'contrast' livery of a parked rake depends on the player's

// ---- world/models/coaches.js coachVariantKey (lines 248-256)
function coachVariantKey(type, livery, slr = false) {
  if (type === 'boxn' || livery === 'boxn') return 'boxn';
  if (type === 'icf' || livery === 'icfBlue' || livery === 'icfBrick' || livery === 'icfUtkrisht') {
    const key = livery === 'icfBrick' ? 'icf-brick' : livery === 'icfUtkrisht' ? 'icf-utkrisht' : 'icf-blue';
    return slr ? `${key}-slr` : key;
  }
  if (livery === 'humsafar' || livery === 'tejas' || livery === 'duronto') return `lhb-${livery}`;
  return livery === 'lhbBlue' || livery === 'blue' ? 'lhb-blue' : 'lhb-red';
}

// ---- Train.jsx locoSpec (lines 188-196)
function locoSpec(model) {
  const base = FORMATION.locomotive;
  return { ...base, bogieSpacing: base.bogieSpacing * (locoLength(model) / base.length) };
}

// ---- Train.jsx buildVehicleList (lines 203-316). PARKED_TRAINS, AI_TRAINS, lines, mainLine and downLine are
// module-level live bindings there; here they are read from the same modules at call time.
function buildVehicleList(coachSetting, playerLoco = 'wap7') {
  const { PARKED_TRAINS, AI_TRAINS } = active;
  const { lines, mainLine, downLine } = layout;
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
        reverseHeading: false,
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
        reverseHeading: true,
      });
      back += ct.length;
    }
    if (def.type === 'boxn') list.push({ kind: 'glb', isVan: true, type: 'bvzi', line: downLine, dynamic: true, isAi: true, aiIndex: aiIdx, offsetFromFront: back + gap + COACH_TYPES.bvzi.length / 2, reverseHeading: true });
  });

  return list;
}

// One list item as the C# test reads it (RakeVehicle + VehicleSpec fields).
function row(v) {
  const isLoco = v.kind === 'locomotive';
  const spec = isLoco ? locoSpec(v.model) : COACH_TYPES[v.type] || COACH_TYPES.lhb; // Train.jsx buildTargets line 973
  const variantKey = v.kind === 'coach' ? coachVariantKey(v.type, v.livery, v.slr) : ''; // Train.jsx line 843
  return {
    kind: v.kind,
    type: v.type,
    loco: v.model ?? '',
    livery: v.livery ?? '',
    slr: !!v.slr,
    isVan: !!v.isVan,
    owner: v.isPlayer ? 'player' : v.isAi ? 'ai' : 'parked',
    line: v.line.id,
    dynamic: !!v.dynamic,
    reverseHeading: !!v.reverseHeading,
    trainIndex: v.isAi ? v.aiIndex : v.isPlayer ? 0 : v.parkedIndex,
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
    const list = buildVehicleList(consist, loco).filter((v) => v.isPlayer);
    out.player.push({ consist, loco, firstCoachGap: firstCoachGap(loco, consistFor(consist).type), vehicles: list.map(row) });
  }
}

// parked + AI trains of real network legs
for (const id of ROUTES) {
  if (!active.setActiveRoute(id) && active.routeId !== id) throw new Error('route not active: ' + id);
  for (const consist of ROUTE_CONSISTS) {
    const list = buildVehicleList(consist, 'wap7').filter((v) => !v.isPlayer);
    out.routes.push({ id, consist, lineIds: layout.lines.map((l) => l.id), vehicles: list.map(row) });
  }
}

const file = join(sharedOut, 'rake.json');
writeFileSync(file, JSON.stringify(out));
console.log(`rake.json: ${out.player.length} player trains, ${out.routes.length} route lists ` + `(${out.routes.map((r) => r.vehicles.length).join(', ')} vehicles) -> ${file}`);
