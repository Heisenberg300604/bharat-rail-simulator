// Passenger coaches built to real dimensions, with detail painted into
// canvas-drawn side textures (see textures.js). A coach is only a few hundred
// triangles, so dozens of them are cheap even on integrated laptop GPUs.
//   LHB: 23.54 m, roof 4.04 m, AC units on the roof, red-grey or blue-grey
//   ICF: 21.337 m, roof 4.02 m, ribbed roof with ventilators, classic blue
// getCoachVariants() → { 'lhb-red': parts, 'lhb-blue': parts, 'icf-blue': parts, … } (each built on first access)
import * as THREE from 'three';
import { ModelBuilder } from '../modelBuilder.js';
import { makeLhbSideTexture, LHB_SIDE, makeIcfSideTexture, ICF_SIDE } from '../textures.js';
import { LIVERIES, COACH_TYPES, QUALITY_PRESETS } from '../../config/gameConfig.js';
import { game } from '../../state/gameStore.js';
import { onRouteChange } from '../../routes/activeRoute.js';
import { onEnvironmentChange } from '../environment.js';
import { buildCoachExtras } from './trainModels.js';
import { vanSpec, makeVanTexture, buildVanBody, buildVanDecals, underframeOf, SIDE_SHARE, VAN_END } from './vans.js';

const HW = 1.62;

function roofArc(top, rise) {
  const R = (HW * HW + rise * rise) / (2 * rise);
  const yc = top + rise - R;
  const a = Math.asin(HW / R);
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = -a + (2 * a * i) / 12;
    pts.push([R * Math.sin(t), yc + R * Math.cos(t)]);
  }
  pts.push([HW, top - 0.01], [-HW, top - 0.01]);
  return pts;
}

/** Shared shell: textured side panels + painted body box + roof. */
function buildShell({ length, side, bandTop, rise, roofColor, roofDetails, endColor = null }) {
  const HL = length / 2;
  const { bottom, top } = side;
  const sideH = top - bottom;
  const midY = (bottom + top) / 2;

  const sides = new ModelBuilder();
  sides.add(new THREE.PlaneGeometry(length, sideH), { position: [0, midY, HW] });
  sides.add(new THREE.PlaneGeometry(length, sideH), { position: [0, midY, -HW], rotation: [0, Math.PI, 0] });

  const paint = new ModelBuilder(); // end walls, upper part (body colour)
  const paint2 = new ModelBuilder(); // end walls, lower part (second colour)
  const b = new ModelBuilder();
  for (const end of [1, -1]) {
    const ex = end * HL;
    const xr = end > 0 ? [ex - 0.04, ex] : [ex, ex + 0.04];
    if (endColor) {
      b.box(xr, [bottom, top], [-HW + 0.005, HW - 0.005], endColor); // vans: end walls in the vertex-coloured part
      continue;
    }
    paint.box(xr, [bandTop, top], [-HW + 0.005, HW - 0.005], '#ffffff');
    paint2.box(xr, [bottom, bandTop], [-HW + 0.005, HW - 0.005], '#ffffff');
  }

  b.sweepX(roofArc(top, rise), -HL, HL, roofColor);
  for (const z of [1, -1]) b.box([-HL, HL], [top - 0.015, top + 0.02], z > 0 ? [HW - 0.02, HW + 0.025] : [-HW - 0.025, -HW + 0.02], '#8f959a');
  roofDetails(b, HL, top + rise);
  for (const end of [1, -1]) {
    const ex = end * HL;
    for (const z of [-1.2, 1.2]) b.box(end > 0 ? [ex, ex + 0.04] : [ex - 0.04, ex], [1.3, 2.9], [z - 0.02, z + 0.02], '#d0d0d0');
    b.cylinder({ radius: 0.07, length: 0.05, axis: 'x', position: [end * (HL + 0.03), 1.45, 1.25], color: '#9e1b1b' });
  }
  if (endColor) return { side: sides.build().body, body: b.build().body };
  return { side: sides.build().body, paint: paint.build().body, paint2: paint2.build().body, body: b.build().body };
}

/** The LHB roof seen from afar: two AC packages and the hatches between them (coaches and vans alike). */
function lhbRoof(b, HL, crown) {
  for (const x of [-HL + 3.0, HL - 3.0]) {
    b.box([x - 1.3, x + 1.3], [crown - 0.08, crown + 0.26], [-0.95, 0.95], '#d0d3d6'); // AC package (RMPU)
    for (let k = -3; k <= 3; k++) b.box([x + k * 0.32 - 0.1, x + k * 0.32 + 0.1], [crown + 0.26, crown + 0.28], [-0.7, 0.7], '#8b9095');
  }
  for (const x of [-4, -1.3, 1.3, 4]) b.box([x - 0.25, x + 0.25], [crown - 0.04, crown + 0.06], [-0.25, 0.25], '#a7acb1');
}

function lhbGeometry() {
  return buildShell({
    length: COACH_TYPES.lhb.length,
    side: LHB_SIDE,
    bandTop: 1.79,
    rise: 0.39,
    roofColor: '#bcc1c5',
    roofDetails: lhbRoof,
  });
}

function icfGeometry() {
  return buildShell({
    length: COACH_TYPES.icf.length,
    side: ICF_SIDE,
    bandTop: 2.05,
    rise: 0.4,
    roofColor: '#c4c0b6', // weathered silver
    roofDetails(b, HL, crown) {
      for (let x = -HL + 1.6; x < HL - 1.2; x += 2.15) b.cylinder({ radius: 0.16, radiusTop: 0.2, length: 0.14, position: [x, crown + 0.04, 0], color: '#8f8c84', segments: 10 }); // ventilators
    },
  });
}

/** A van's far shell: same outline as the coaches, one vertex-coloured part, sides mapped to their texture rows. */
function vanShell(type, paint, outer) {
  const icf = type === 'icf';
  const g = buildShell({
    length: COACH_TYPES[type].length - 2 * VAN_END[type].wall, // the end wall where the lamp and LV disc hang
    side: icf ? ICF_SIDE : LHB_SIDE,
    bandTop: 2.05,
    rise: icf ? 0.4 : 0.39,
    roofColor: paint.roof,
    endColor: paint.end,
    roofDetails(b, HL, crown) {
      // underframe, couplers and the inner gangway: the coaches' shared set would put bellows over the X
      buildCoachExtras(COACH_TYPES[type].gap, COACH_TYPES[type].length, type, { into: b, closedEnd: outer });
      // the X on the closed outer end
      const X = VAN_END[type].x;
      const [w, h] = [2 * X.m - X.bar, X.y[1] - X.y[0]];
      for (const d of [1, -1]) b.add(new THREE.BoxGeometry(0.01, 0.13, Math.hypot(w, h)), { color: '#f3c02c', position: [outer * (HL + 0.006), (X.y[0] + X.y[1]) / 2, 0], rotation: [d * Math.atan2(h, w), 0, 0] });
      if (!icf) lhbRoof(b, HL, crown);
      else for (let x = -HL + 1.6; x < HL - 1.2; x += 2.15) b.cylinder({ radius: 0.16, radiusTop: 0.2, length: 0.14, position: [x, crown + 0.04, 0], color: '#8f8c84', segments: 10 });
    },
  });
  // right side (+z, built first) = upper half of the texture, left side = lower half
  const uv = g.side.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - SIDE_SHARE * (i < uv.count / 2 ? 0.5 : 1) + (uv.getY(i) * SIDE_SHARE) / 2);
  return g;
}

/**
 * BOXN open wagon (the commonest Indian freight wagon, for coal and ore):
 * 10.713 m over couplers, open-top steel box with vertical stanchions and a
 * top chord, rust-brown and weathered, loaded with coal.
 * Parts: body (vertex colours), load.
 */
function boxnGeometry() {
  const L = COACH_TYPES.boxn.length - 0.6; // body length (couplers excluded)
  const HL = L / 2;
  const W = 1.6; // half width (3.2 m)
  const y0 = 1.12; // floor
  const y1 = 3.2; // top of the sides
  const RUST = '#6a3a25';
  const RUST_D = '#552c1c';
  const b = new ModelBuilder();
  b.box([-HL, HL], [y0 - 0.25, y0], [-W + 0.1, W - 0.1], '#2a2420'); // underframe
  b.box([-HL - 0.25, HL + 0.25], [y0 - 0.35, y0 - 0.1], [-0.45, 0.45], '#262220'); // centre sill + headstocks
  for (const z of [-W, W]) {
    b.box([-HL, HL], [y0, y1], z > 0 ? [W - 0.05, W] : [-W, -W + 0.05], RUST);
    b.box([-HL, HL], [y1 - 0.12, y1], z > 0 ? [W - 0.02, W + 0.06] : [-W - 0.06, -W + 0.02], RUST_D); // top chord
    // vertical stanchions on the outside
    for (let x = -HL + 0.35; x <= HL - 0.3; x += (L - 0.7) / 8) {
      b.box([x - 0.06, x + 0.06], [y0 - 0.05, y1 - 0.12], z > 0 ? [W, W + 0.07] : [-W - 0.07, -W], RUST_D);
    }
    b.box([-HL, HL], [y0 + 0.05, y0 + 0.17], z > 0 ? [W, W + 0.08] : [-W - 0.08, -W], RUST_D); // bottom rail
  }
  for (const x of [-HL, HL]) {
    b.box(x > 0 ? [HL - 0.05, HL] : [-HL, -HL + 0.05], [y0, y1], [-W, W], RUST);
    for (const z of [-0.8, 0, 0.8]) b.box(x > 0 ? [HL, HL + 0.06] : [-HL - 0.06, -HL], [y0, y1 - 0.12], [z - 0.06, z + 0.06], RUST_D);
  }
  // CBC coupler heads at both ends
  for (const e of [-1, 1]) b.box(e > 0 ? [HL + 0.05, HL + 0.32] : [-HL - 0.32, -HL - 0.05], [0.95, 1.18], [-0.18, 0.18], '#1d1d1d');
  // white wagon number panel
  for (const z of [-W - 0.08, W + 0.08]) b.box([-1.1, 0.4], [2.1, 2.55], z > 0 ? [W + 0.07, W + 0.085] : [-W - 0.085, -W - 0.07], '#d9d2c2');
  const load = new ModelBuilder();
  // heaped coal: a flat bed plus a low ridge
  load.box([-HL + 0.08, HL - 0.08], [y1 - 0.35, y1 - 0.15], [-W + 0.08, W - 0.08], '#191818');
  load.prism(
    [
      [-HL + 0.4, y1 - 0.16],
      [HL - 0.4, y1 - 0.16],
      [HL - 1.2, y1 + 0.18],
      [-HL + 1.2, y1 + 0.18],
    ],
    -W + 0.3,
    W - 0.3,
    '#141313',
  );
  return { body: b.build().body, load: load.build().body };
}

let shared = null;

/** Destination boards on the coach sides follow the active route. */
function routeBoards(r) {
  const a = r.stations[0];
  const b = r.stations[r.stations.length - 1];
  return { route: [a.name.toUpperCase(), b.name.toUpperCase()], routeHi: `${a.hindi} ⇄ ${b.hindi}`, codes: `${b.code} ⇄ ${a.code}` };
}
let boards = null;
/** ICF variants: every livery, plus its SLR (guard's and luggage van, vans.js). */
const ICF_VARIANTS = { 'icf-blue': 'icfBlue', 'icf-brick': 'icfBrick', 'icf-utkrisht': 'icfUtkrisht' };
/** Textured passenger variants: key → [coach type, LIVERIES key, LHB side label]. Same order as before. */
const SIDE_VARIANTS = {
  'lhb-red': ['lhb', 'lhb', 'AC 3 TIER'],
  'lhb-blue': ['lhb', 'lhbBlue', 'AC CHAIR CAR'],
  'lhb-humsafar': ['lhb', 'humsafar', 'AC 3 TIER'],
  'lhb-tejas': ['lhb', 'tejas', 'AC CHAIR CAR'],
  'lhb-duronto': ['lhb', 'duronto', 'AC 3 TIER'],
  // Vande Bharat chair car stand-in (far away / Ultra Low / before vb-mid.glb loads): the LHB body in white with blue bands
  'vb-white': ['lhb', 'vandeBharat', 'AC CHAIR CAR'],
  'vb-orange': ['lhb', 'vandeBharatOrange', 'AC CHAIR CAR'],
};
for (const [key, liv] of Object.entries(ICF_VARIANTS)) {
  SIDE_VARIANTS[key] = ['icf', liv];
  SIDE_VARIANTS[`${key}-slr`] = ['icf', liv];
}
/** LHB vans (vans.js): the grey generator car and LSLRD, and generator cars painted like their train. */
for (const [key, liv] of [['lhb-eog', 'lhb'], ['lhb-slr', 'lhb'], ['lhb-eog-humsafar', 'humsafar'], ['lhb-eog-tejas', 'tejas'], ['lhb-eog-duronto', 'duronto']]) SIDE_VARIANTS[key] = ['lhb', liv];
const isVanKey = (key) => key.includes('-eog') || key.endsWith('-slr');
/** The side texture of one variant, painted with the current route's boards (each texture uses its own seeded random). */
/** Side canvas width for the active graphics preset (QUALITY_PRESETS.coachCanvas). */
function coachCanvasWidth() {
  return QUALITY_PRESETS[game.settings?.quality]?.coachCanvas ?? 4096;
}
function sideTexture(key) {
  const [type, liv] = SIDE_VARIANTS[key];
  const l = LIVERIES[liv];
  const width = coachCanvasWidth();
  if (key === 'vb-white' || key === 'vb-orange') return makeLhbSideTexture({ primary: l.paint2, secondary: l.paint2, label: SIDE_VARIANTS[key][2], ...boards, width, stripes: [[1.8, 1.93, l.paint], [3.4, 3.52, l.paint]] });
  if (type === 'lhb') return makeLhbSideTexture({ primary: l.paint, secondary: l.paint2, label: SIDE_VARIANTS[key][2], ...boards, width });
  return makeIcfSideTexture({ primary: l.paint, band: l.paint2, codes: boards.codes, width });
}
/** Variants whose parts (and side texture) exist: a variant is built on first use (getCoachVariants). */
const builtSides = new Set();
/** Canvas width the cached coach set was built with (the cache is keyed by it). */
let sharedWidth = null;
onRouteChange((r) => {
  boards = routeBoards(r);
  if (!shared) return;
  // repaint the boards on the side materials built so far; the others read `boards` when first built
  for (const key of builtSides) {
    if (isVanKey(key)) continue; // no destination boards on the vans
    const tex = sideTexture(key);
    const mat = shared[key][0].material;
    mat.map?.userData.glow?.dispose();
    mat.map?.dispose();
    mat.map = tex;
    mat.emissiveMap = tex.userData.glow ?? null;
    mat.needsUpdate = true;
  }
});

/** Coach side panel. Its windows glow (emissive mask) when the lights come on at dusk. */
function sideMaterial(texture, type, name = '') {
  const mat = new THREE.MeshStandardMaterial({
    name, // 'window' in the name: the clearcoat upgrade (Train.jsx) skips it, its copy would not follow the lamps
    map: texture,
    roughness: type === 'icf' ? 0.6 : 0.42,
    metalness: 0.12,
    emissiveMap: texture.userData.glow ?? null,
    emissive: texture.userData.glow ? '#ffffff' : '#000000',
    emissiveIntensity: 0,
  });
  // Coach materials live for the whole session (shared module cache), so the
  // subscription is intentionally never removed.
  onEnvironmentChange((env) => {
    mat.emissiveIntensity = env.lamps * (type === 'icf' ? 1.25 : 1.5);
  });
  return mat;
}

export function getCoachVariants() {
  const width = coachCanvasWidth();
  if (shared && sharedWidth === width) return shared;
  // a different canvas width (graphics preset changed): rebuild the set on the new width
  shared = null;
  builtSides.clear();
  sharedWidth = width;
  const geo = { lhb: lhbGeometry(), icf: icfGeometry() };
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.25 });
  // a van seen from afar: the shared shell with its two-row side texture, everything else in one vertex-coloured part
  const makeVan = (key, type, liveryKey) => {
    const spec = vanSpec(key, LIVERIES[liveryKey]);
    const g = vanShell(type, spec.paint, spec.layout === 'lhb-eog' ? -1 : 1);
    return [
      { geometry: g.side, material: sideMaterial(makeVanTexture(spec, width <= 2048 ? 0.5 : 1), type, 'VanSideWindows') },
      { geometry: g.body, material: bodyMat },
    ];
  };
  const make = (type, liveryKey, texture) => {
    const liv = LIVERIES[liveryKey];
    const g = geo[type];
    return [
      { geometry: g.side, material: sideMaterial(texture, type) },
      { geometry: g.paint, material: new THREE.MeshStandardMaterial({ color: liv.paint, roughness: 0.5, metalness: 0.12 }) },
      { geometry: g.paint2, material: new THREE.MeshStandardMaterial({ color: liv.paint2, roughness: 0.5, metalness: 0.12 }) },
      { geometry: g.body, material: bodyMat },
    ];
  };
  // Lazy: a run draws only a few liveries, so each variant's side texture (LHB: 4096×512 + glow
  // canvas) and materials are made on first access. The keys stay enumerable (same order); the getter
  // replaces itself with a plain value once built. Index by key: enumerating the VALUES builds them all.
  const cache = {};
  shared = cache;
  for (const [key, [type, liv]] of Object.entries(SIDE_VARIANTS)) {
    Object.defineProperty(cache, key, {
      configurable: true,
      enumerable: true,
      get() {
        const parts = isVanKey(key) ? makeVan(key, type, liv) : make(type, liv, sideTexture(key));
        Object.defineProperty(cache, key, { value: parts, writable: true, configurable: true, enumerable: true });
        builtSides.add(key);
        return parts;
      },
    });
  }
  const boxn = boxnGeometry();
  cache['boxn'] = [
    { geometry: boxn.body, material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.2 }) },
    { geometry: boxn.load, material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }) },
  ];
  return shared;
}

/** The lettering of a van whose body is a model of its own (COACH_MODELS `vanBody`). */
export const vanDecals = (key) => buildVanDecals(vanSpec(key, LIVERIES[SIDE_VARIANTS[key][1]]));

/**
 * Close-up parts of a van: its own body on the bogies, underframe and couplers of the loaded coach model
 * (`modelParts`). The side skin shares the far variant's material, so both show the same texture.
 */
export function vanModelParts(key, modelParts, outer) {
  const [type, liv] = SIDE_VARIANTS[key];
  const [far, farBody] = getCoachVariants()[key];
  const g = buildVanBody(vanSpec(key, LIVERIES[liv]));
  const parts = [
    { geometry: g.side, material: far.material },
    { geometry: g.body, material: farBody.material },
  ];
  for (const p of modelParts) {
    const geometry = underframeOf(p.geometry, type, outer);
    if (geometry) parts.push({ geometry, material: p.material });
  }
  for (const p of parts) {
    p.geometry.computeBoundingBox();
    p.geometry.computeBoundingSphere();
  }
  return parts;
}

/** Which variant key a vehicle uses. van: 'eog' | 'slr' (or true = slr) for the vans at the rake's ends (vanAt). */
export function coachVariantKey(type, livery, van = false) {
  const slr = van === true || van === 'slr';
  if (type === 'boxn' || livery === 'boxn') return 'boxn';
  if (type === 'icf' || livery === 'icfBlue' || livery === 'icfBrick' || livery === 'icfUtkrisht') {
    const key = livery === 'icfBrick' ? 'icf-brick' : livery === 'icfUtkrisht' ? 'icf-utkrisht' : 'icf-blue';
    return slr ? `${key}-slr` : key;
  }
  if (livery === 'vandeBharatOrange') return 'vb-orange';
  if (type === 'vb' || livery === 'vandeBharat') return 'vb-white';
  if (slr) return 'lhb-slr';
  if (van === 'eog') return livery === 'humsafar' || livery === 'tejas' || livery === 'duronto' ? `lhb-eog-${livery}` : 'lhb-eog';
  if (livery === 'humsafar' || livery === 'tejas' || livery === 'duronto') return `lhb-${livery}`;
  return livery === 'lhbBlue' || livery === 'blue' ? 'lhb-blue' : 'lhb-red';
}

/** Backward-compatibility helper for any legacy callers */
export function getLhbCoachVariants() {
  const vars = getCoachVariants();
  return {
    red: vars['lhb-red'],
    blue: vars['lhb-blue'],
  };
}
