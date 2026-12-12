// People v2 geometry (LIVING_WORLD_PLAN L1), animated by createPeopleMaterial({ v2: true }).
//
// Two versions share the same joints and codes, so the same crowd data drives both:
// - FAR (~600 triangles): the original box figure, with elbows and the style parts.
// - NEAR (~2.6k triangles): rounded body, face (nose, eyes, brows, lips, ears),
//   hands and shoes, hair styles, beard, sari with pallu, salwar-kameez with
//   dupatta, kurta, lungi. Drawn only for the ~64 people nearest the camera.
//
// Every vertex colour is a code: r = part / 20, g = limb / 20, b = shade.
// Joints (person faces +X, up +Y, left = −Z): hip y 0.9, knee 0.47, shoulder
// (y 1.43, z ±0.235), elbow (y 1.13), neck y 1.48.
import * as THREE from 'three';
import { ModelBuilder } from '../modelBuilder.js';

const P = { skin: 0, top: 1, bottom: 2, hair: 3, shoes: 4, load: 5, shadow: 6, skirt: 7, dupatta: 8, eye: 9, umbrella: 10 };
const L = {
  none: 0, lThigh: 1, rThigh: 2, lArm: 3, rArm: 4, skirt: 5, headLoad: 6, bag: 7, head: 8, lShin: 9, rShin: 10,
  lFore: 11, rFore: 12, hairLong: 13, hairShort: 14, beard: 15, pallu: 16, dupatta: 17, kurta: 18, lungi: 19, umbrella: 20,
  bun: 21, plait: 22, moustache: 23, phone: 24,
};
const code = (part, limb, shade = 0) => new THREE.Color(part / 20, limb / 20, shade); // linear, not colour-managed

function builder() {
  const b = new ModelBuilder();
  const add = (geo, part, limb, position, rotation, scale, shade = 0) => b.add(geo, { color: code(part, limb, shade), position, rotation, scale });
  return { b, add };
}

/** Lathe from [radius, y] pairs (open tube), squashed front-to-back by `depth`. */
function lathe(profile, segments, depth = 1) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  g.scale(depth, 1, 1);
  return g;
}

/**
 * Baked shade (colour.b): darker towards the feet and on faces that look down
 * (under the chin, arms, hems), so a body has form even in flat light. Parts
 * that set their own shade (lips, nose) keep the darker of the two.
 */
function bakeShade(geo) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const col = geo.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    const part = Math.round(col.getX(i) * 20);
    if (part === P.shadow || part === P.eye) continue;
    const y = pos.getY(i);
    const low = 1 - THREE.MathUtils.smoothstep(y, 0.05, 1.15);
    const down = Math.max(0, -nor.getY(i));
    // the face keeps only a little: a dark jaw underside reads as a beard on everyone
    const face = part === P.skin && y > 1.45;
    const shade = Math.min(0.55, 0.3 * low + (face ? 0.06 : 0.28) * down);
    col.setZ(i, Math.max(col.getZ(i), shade));
  }
  col.needsUpdate = true;
}

function finish(b) {
  const geo = b.build().body;
  bakeShade(geo);
  geo.computeBoundingSphere();
  return geo;
}

/** Shared optional parts: head-load, suitcase, contact shadow. */
function addCarried(add) {
  add(new THREE.CircleGeometry(0.3, 12).rotateX(-Math.PI / 2), P.shadow, L.none, [0, 0.012, 0]);
  add(new THREE.BoxGeometry(0.5, 0.26, 0.36), P.load, L.headLoad, [0, 1.86, 0]);
  add(new THREE.BoxGeometry(0.4, 0.2, 0.3), P.load, L.headLoad, [0.02, 2.09, 0]);
  add(new THREE.BoxGeometry(0.38, 0.44, 0.13), P.load, L.bag, [0, 0.58, 0.33]);
}

/** FAR version: the original box figure, re-coded, with forearms on their own joint and the style parts. */
export function buildPersonGeometryFar() {
  const { b, add } = builder();
  addCarried(add);
  for (const sd of [-1, 1]) {
    const z = sd * 0.1;
    const thigh = sd < 0 ? L.lThigh : L.rThigh;
    const shin = sd < 0 ? L.lShin : L.rShin;
    add(new THREE.BoxGeometry(0.14, 0.44, 0.15), P.bottom, thigh, [0, 0.69, z]);
    add(new THREE.BoxGeometry(0.12, 0.44, 0.13), P.bottom, shin, [0, 0.26, z]);
    add(new THREE.BoxGeometry(0.25, 0.07, 0.12), P.shoes, shin, [0.05, 0.035, z]);
    const az = sd * 0.235;
    add(new THREE.BoxGeometry(0.1, 0.3, 0.1), P.top, sd < 0 ? L.lArm : L.rArm, [0, 1.29, az]);
    add(new THREE.BoxGeometry(0.08, 0.3, 0.08), P.skin, sd < 0 ? L.lFore : L.rFore, [0, 0.99, az]);
  }
  add(new THREE.BoxGeometry(0.22, 0.14, 0.34), P.bottom, L.none, [0, 0.89, 0]);
  add(new THREE.BoxGeometry(0.24, 0.5, 0.38), P.top, L.none, [0, 1.2, 0]);
  add(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8), P.skin, L.head, [0, 1.49, 0]);
  add(new THREE.IcosahedronGeometry(0.11, 1), P.skin, L.head, [0.01, 1.6, 0]);
  add(new THREE.SphereGeometry(0.117, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.4), P.hair, L.head, [-0.022, 1.622, 0]);
  add(new THREE.BoxGeometry(0.08, 0.13, 0.2), P.hair, L.head, [-0.075, 1.6, 0]);
  for (const ez of [-0.038, 0.038]) add(new THREE.BoxGeometry(0.012, 0.016, 0.022), P.hair, L.head, [0.108, 1.615, ez]);
  // long hair, bun, plait, beard
  add(new THREE.BoxGeometry(0.07, 0.24, 0.2), P.hair, L.hairLong, [-0.085, 1.47, 0]);
  add(new THREE.IcosahedronGeometry(0.055, 0), P.hair, L.bun, [-0.11, 1.62, 0]);
  add(new THREE.BoxGeometry(0.04, 0.45, 0.04), P.hair, L.plait, [-0.11, 1.25, 0]);
  add(new THREE.BoxGeometry(0.06, 0.08, 0.16), P.hair, L.beard, [0.075, 1.53, 0]);
  add(new THREE.BoxGeometry(0.02, 0.015, 0.07), P.hair, L.moustache, [0.108, 1.565, 0]);
  // sari skirt + pallu, kurta / kameez hem, dupatta, lungi
  add(new THREE.CylinderGeometry(0.2, 0.31, 0.86, 12, 1, true), P.skirt, L.skirt, [0, 0.46, 0]);
  add(new THREE.CircleGeometry(0.31, 12).rotateX(Math.PI / 2), P.skirt, L.skirt, [0, 0.03, 0]);
  add(new THREE.BoxGeometry(0.03, 0.6, 0.16), P.skirt, L.pallu, [0.13, 1.16, 0], [-0.55, 0, 0]);
  add(new THREE.BoxGeometry(0.03, 0.55, 0.22), P.skirt, L.pallu, [-0.13, 1.18, -0.08]);
  add(new THREE.CylinderGeometry(0.2, 0.24, 0.45, 10, 1, true), P.top, L.kurta, [0, 0.74, 0]);
  add(new THREE.BoxGeometry(0.03, 0.1, 0.36), P.dupatta, L.dupatta, [0.135, 1.3, 0]);
  add(new THREE.BoxGeometry(0.03, 0.6, 0.1), P.dupatta, L.dupatta, [-0.135, 1.15, 0]);
  add(new THREE.CylinderGeometry(0.19, 0.22, 0.75, 10, 1, true), P.bottom, L.lungi, [0, 0.55, 0]);
  return finish(b);
}

/** NEAR version: the detailed person. */
export function buildPersonGeometryNear() {
  const { b, add } = builder();
  addCarried(add);
  // legs, shoes (sandals read as dark shoes at this size)
  for (const sd of [-1, 1]) {
    const z = sd * 0.095;
    const thigh = sd < 0 ? L.lThigh : L.rThigh;
    const shin = sd < 0 ? L.lShin : L.rShin;
    add(new THREE.CylinderGeometry(0.08, 0.064, 0.46, 8), P.bottom, thigh, [0, 0.68, z]);
    add(new THREE.SphereGeometry(0.064, 8, 5), P.bottom, shin, [0, 0.47, z]);
    add(new THREE.CylinderGeometry(0.062, 0.047, 0.42, 8), P.bottom, shin, [0, 0.27, z]);
    add(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 6), P.skin, shin, [0, 0.075, z]);
    add(new THREE.BoxGeometry(0.2, 0.06, 0.095), P.shoes, shin, [0.035, 0.03, z]);
    add(new THREE.SphereGeometry(0.05, 8, 5), P.shoes, shin, [0.13, 0.032, z], null, [1.1, 0.62, 0.95]);
  }
  // pelvis and torso (a lathe: waist, chest, shoulders), shoulder caps
  add(lathe([[0.001, 0.82], [0.13, 0.83], [0.165, 0.9], [0.165, 1.0]], 12, 0.7), P.bottom, L.none, [0, 0, 0]);
  add(
    lathe([[0.15, 0.98], [0.158, 1.08], [0.172, 1.2], [0.19, 1.33], [0.185, 1.41], [0.13, 1.465], [0.06, 1.485], [0.001, 1.49]], 12, 0.62),
    P.top, L.none, [0, 0, 0],
  );
  // arms: sleeve, elbow, forearm, hand
  for (const sd of [-1, 1]) {
    const az = sd * 0.235;
    const arm = sd < 0 ? L.lArm : L.rArm;
    const fore = sd < 0 ? L.lFore : L.rFore;
    add(new THREE.SphereGeometry(0.054, 8, 6), P.top, arm, [0, 1.395, sd * 0.214], null, [0.88, 0.8, 0.92]);
    add(new THREE.CylinderGeometry(0.052, 0.045, 0.3, 8), P.top, arm, [0, 1.28, az]);
    add(new THREE.SphereGeometry(0.043, 7, 5), P.skin, fore, [0, 1.13, az]);
    add(new THREE.CylinderGeometry(0.041, 0.031, 0.27, 8), P.skin, fore, [0, 0.995, az]);
    add(new THREE.SphereGeometry(0.046, 8, 6), P.skin, fore, [0.008, 0.82, az], null, [0.62, 1.25, 0.95]);
    add(new THREE.SphereGeometry(0.016, 6, 4), P.skin, fore, [0.04, 0.85, az - sd * 0.03], null, [1, 1.8, 1]); // thumb
  }
  // phone in the right hand (shown only for ANIM2.phone and SEATED.phone)
  add(new THREE.BoxGeometry(0.011, 0.135, 0.068), P.shoes, L.phone, [0.03, 0.8, 0.198]);
  // neck and head: skull, jaw, nose, ears, eyes, brows, lips
  add(new THREE.CylinderGeometry(0.05, 0.057, 0.11, 8), P.skin, L.head, [0, 1.5, 0]);
  add(new THREE.SphereGeometry(0.104, 12, 9), P.skin, L.head, [-0.005, 1.618, 0], null, [1.0, 1.13, 0.9]);
  add(new THREE.SphereGeometry(0.07, 10, 7), P.skin, L.head, [0.036, 1.548, 0], null, [0.95, 0.82, 1.12]);
  add(new THREE.ConeGeometry(0.018, 0.05, 6), P.skin, L.head, [0.106, 1.596, 0], [0, 0, -1.9], null, 0.06);
  for (const sd of [-1, 1]) {
    add(new THREE.SphereGeometry(0.026, 7, 5), P.skin, L.head, [-0.005, 1.61, sd * 0.094], null, [0.55, 1.15, 0.45], 0.12);
    add(new THREE.SphereGeometry(0.016, 7, 5), P.eye, L.head, [0.087, 1.625, sd * 0.036], null, [0.55, 0.6, 1.0]);
    add(new THREE.SphereGeometry(0.0105, 6, 5), P.hair, L.head, [0.0925, 1.626, sd * 0.036], null, [0.6, 0.95, 0.95]);
    add(new THREE.BoxGeometry(0.012, 0.009, 0.036), P.hair, L.head, [0.094, 1.652, sd * 0.037], [sd * 0.12, 0, 0]);
  }
  add(new THREE.BoxGeometry(0.014, 0.011, 0.042), P.skin, L.head, [0.096, 1.548, 0], null, null, 0.38);
  // hair: everyone has the cap and the back; styles add short sides, long hair, bun or plait
  add(new THREE.SphereGeometry(0.112, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.42), P.hair, L.head, [-0.014, 1.634, 0], [0, 0, 0.26], [1.02, 1.08, 0.95]);
  add(new THREE.SphereGeometry(0.111, 10, 6, -Math.PI / 2, Math.PI, Math.PI * 0.3, Math.PI * 0.32), P.hair, L.head, [-0.008, 1.62, 0], null, [1.02, 1.1, 0.95]);
  add(new THREE.SphereGeometry(0.118, 10, 7, -Math.PI / 2, Math.PI, Math.PI * 0.25, Math.PI * 0.55), P.hair, L.hairLong, [-0.01, 1.61, 0], null, [1.04, 1.12, 1.0]);
  add(new THREE.BoxGeometry(0.05, 0.16, 0.17), P.hair, L.hairLong, [-0.085, 1.5, 0]);
  add(new THREE.SphereGeometry(0.055, 8, 6), P.hair, L.bun, [-0.12, 1.6, 0]);
  add(new THREE.CylinderGeometry(0.024, 0.016, 0.42, 6), P.hair, L.plait, [-0.112, 1.26, 0], [0, 0, -0.06]);
  add(new THREE.SphereGeometry(0.024, 6, 4), P.hair, L.plait, [-0.1, 1.04, 0]);
  // beard and moustache
  add(new THREE.SphereGeometry(0.074, 10, 7, 0, Math.PI * 2, Math.PI * 0.4, Math.PI * 0.6), P.hair, L.beard, [0.036, 1.56, 0], null, [0.98, 0.85, 1.16]);
  add(new THREE.BoxGeometry(0.016, 0.014, 0.06), P.hair, L.moustache, [0.1, 1.565, 0]);
  // sari: flared skirt, pleats, pallu across the chest and down the back
  add(lathe([[0.28, 0.025], [0.275, 0.1], [0.235, 0.45], [0.19, 0.8], [0.176, 0.99], [0.162, 1.04]], 12, 0.9), P.skirt, L.skirt, [0, 0, 0]);
  add(new THREE.CircleGeometry(0.28, 18).rotateX(Math.PI / 2).scale(0.9, 1, 1), P.skirt, L.skirt, [0, 0.025, 0]);
  for (const pz of [-0.04, 0, 0.04]) add(new THREE.BoxGeometry(0.012, 0.8, 0.03), P.skirt, L.skirt, [0.218, 0.45, pz], [0, 0, 0.1], null, 0.12);
  // nivi drape: from the right of the waist, across the chest, over the LEFT shoulder, down the back
  add(new THREE.BoxGeometry(0.026, 0.6, 0.15), P.skirt, L.pallu, [0.125, 1.15, 0], [-0.6, 0, 0]);
  add(new THREE.BoxGeometry(0.22, 0.024, 0.13), P.skirt, L.pallu, [-0.005, 1.432, -0.165], [-0.3, 0, 0]);
  add(new THREE.BoxGeometry(0.026, 0.56, 0.2), P.skirt, L.pallu, [-0.122, 1.14, -0.1]);
  // kurta / kameez: the long hem to the knees
  add(lathe([[0.215, 0.55], [0.188, 0.82], [0.178, 1.0], [0.165, 1.07]], 12, 0.75), P.top, L.kurta, [0, 0, 0]);
  // dupatta: a V from both shoulders across the chest, both ends down the back
  for (const sd of [-1, 1]) {
    add(new THREE.BoxGeometry(0.024, 0.21, 0.075), P.dupatta, L.dupatta, [0.122, 1.345, sd * 0.066], [sd * 0.78, 0, 0.1]);
    add(new THREE.BoxGeometry(0.11, 0.03, 0.08), P.dupatta, L.dupatta, [0, 1.47, sd * 0.13]);
    add(new THREE.BoxGeometry(0.03, 0.62, 0.09), P.dupatta, L.dupatta, [-0.12, 1.15, sd * 0.11]);
  }
  // lungi / dhoti wrap, to mid-shin
  add(lathe([[0.205, 0.2], [0.188, 0.6], [0.175, 1.0], [0.162, 1.05]], 12, 0.8), P.bottom, L.lungi, [0, 0, 0]);
  return finish(b);
}
