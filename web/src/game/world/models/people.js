// Low-poly people, animated entirely on the GPU.
//
// One merged geometry (~450 triangles) contains every optional part: sari
// skirt, porter's head-load, suitcase. Each vertex carries a "part" (which
// colour) and a "limb" (how it moves) id, packed into its vertex colour.
// Per-instance attributes then pick clothes/skin colours, the animation
// (stand, walk, sit, wave), walking speed/range and which optional parts show.
// The vertex shader does the rest — legs swing with knees, arms counter-swing,
// walkers pace up and down the platform and turn round — so a crowd of 200
// costs ONE draw call and no per-frame JavaScript at all.
import * as THREE from 'three';
import { ModelBuilder } from '../modelBuilder.js';

// part ids → colour source
const P = { skin: 0, top: 1, bottom: 2, hair: 3, shoes: 4, load: 5, shadow: 6, skirt: 7 };
// limb ids → motion
const L = { none: 0, lThigh: 1, rThigh: 2, lArm: 3, rArm: 4, skirt: 5, headLoad: 6, bag: 7, head: 8, lShin: 9, rShin: 10 };

export const ANIM = { stand: 0, walk: 1, sit: 2, wave: 3 };

const code = (part, limb) => new THREE.Color(part / 10, limb / 10, 0); // linear, not colour-managed

export function buildPersonGeometry() {
  const b = new ModelBuilder();
  const add = (geo, part, limb, position, rotation) => b.add(geo, { color: code(part, limb), position, rotation });
  // contact shadow (moves with the person, never lit)
  add(new THREE.CircleGeometry(0.3, 12).rotateX(-Math.PI / 2), P.shadow, L.none, [0, 0.012, 0]);
  for (const side of [-1, 1]) {
    const z = side * 0.1;
    const thigh = side < 0 ? L.lThigh : L.rThigh;
    const shin = side < 0 ? L.lShin : L.rShin;
    add(new THREE.BoxGeometry(0.14, 0.44, 0.15), P.bottom, thigh, [0, 0.69, z]);
    add(new THREE.BoxGeometry(0.12, 0.44, 0.13), P.bottom, shin, [0, 0.26, z]);
    add(new THREE.BoxGeometry(0.25, 0.07, 0.12), P.shoes, shin, [0.05, 0.035, z]);
    // arm: sleeve + forearm/hand
    const arm = side < 0 ? L.lArm : L.rArm;
    const az = side * 0.235;
    add(new THREE.BoxGeometry(0.1, 0.3, 0.1), P.top, arm, [0, 1.29, az]);
    add(new THREE.BoxGeometry(0.08, 0.3, 0.08), P.skin, arm, [0, 0.99, az]);
  }
  add(new THREE.BoxGeometry(0.22, 0.14, 0.34), P.bottom, L.none, [0, 0.89, 0]); // hips
  add(new THREE.BoxGeometry(0.24, 0.5, 0.38), P.top, L.none, [0, 1.2, 0]); // torso
  add(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8), P.skin, L.head, [0, 1.49, 0]); // neck
  add(new THREE.IcosahedronGeometry(0.11, 1), P.skin, L.head, [0.01, 1.6, 0]);
  // hair: a cap pushed back so the face shows, plus a fuller back of the head
  add(new THREE.SphereGeometry(0.117, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.4), P.hair, L.head, [-0.022, 1.622, 0]);
  add(new THREE.BoxGeometry(0.08, 0.13, 0.2), P.hair, L.head, [-0.075, 1.6, 0]);
  // eyes and brows, so faces read at close range (in the coach)
  for (const ez of [-0.038, 0.038]) {
    add(new THREE.BoxGeometry(0.012, 0.016, 0.022), P.hair, L.head, [0.108, 1.615, ez]);
    add(new THREE.BoxGeometry(0.012, 0.008, 0.034), P.hair, L.head, [0.106, 1.64, ez]);
  }
  // sari / long skirt (shown per instance)
  add(new THREE.CylinderGeometry(0.2, 0.31, 0.86, 12, 1, true), P.skirt, L.skirt, [0, 0.46, 0]);
  add(new THREE.CircleGeometry(0.31, 12).rotateX(Math.PI / 2), P.skirt, L.skirt, [0, 0.03, 0]);
  // porter's head-load (bundle + suitcase) and a hand-carried suitcase
  add(new THREE.BoxGeometry(0.5, 0.26, 0.36), P.load, L.headLoad, [0, 1.86, 0]);
  add(new THREE.BoxGeometry(0.4, 0.2, 0.3), P.load, L.headLoad, [0.02, 2.09, 0]);
  add(new THREE.BoxGeometry(0.38, 0.44, 0.13), P.load, L.bag, [0, 0.58, 0.33]);
  const geo = b.build().body;
  geo.computeBoundingSphere();
  return geo;
}

const vertexCommon = /* glsl */ `
  attribute vec3 aTop;
  attribute vec3 aBottom;
  attribute vec3 aSkin;
  attribute vec4 aAnim;   // speed (m/s), range (m), phase (0..1), mode
  attribute vec3 aFlags;  // sari, head-load, suitcase
  uniform float uTime;
  uniform vec3 uTrainPos;
  uniform float uTrainMoving;
  mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
  mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
  mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
`;

// Runs first in main(): picks the colour and builds this vertex's transform
// p' = pR * p + pT, reused for the normal (pR only).
const vertexSetup = /* glsl */ `
  float part = floor(color.r * 10.0 + 0.5);
  float limb = floor(color.g * 10.0 + 0.5);
  vec3 pc = aSkin;
  if (part == 1.0) pc = aTop;
  else if (part == 2.0 || part == 7.0) pc = aBottom;
  else if (part == 3.0) pc = vec3(0.012, 0.01, 0.009);
  else if (part == 4.0) pc = vec3(0.03, 0.025, 0.02);
  else if (part == 5.0) pc = aFlags.y > 0.5 ? vec3(0.48, 0.36, 0.2) : vec3(0.12, 0.06, 0.03);
  else if (part == 6.0) pc = vec3(0.0);
  vColor = vec4(pc, 1.0); // three r18x declares vColor as vec4

  float speed = aAnim.x;
  float range = aAnim.y;
  float ph = aAnim.z;
  float mode = aAnim.w;
  float t = uTime + ph * 37.0;
  float travel = 0.0;
  float facing = 1.0;
  float legA = 0.0;
  float kneeA = 0.0;
  float armA = 0.0;
  float bob = 0.0;
  float headA = 0.35 * sin(t * 0.23 + ph * 9.0);
  if (mode == 1.0) {
    float per = 2.0 * range;
    float m = mod(t * speed, per);
    travel = m < range ? m : per - m;
    facing = m < range ? 1.0 : -1.0;
    float stride = t * speed * 4.4; // ~1.4 m per stride cycle
    legA = 0.42 * sin(stride);
    kneeA = -0.55 * max(0.0, sin(stride + 1.7));
    armA = -0.32 * sin(stride);
    bob = abs(cos(stride)) * 0.03;
    headA = 0.0;
  } else {
    armA = 0.05 * sin(t * 0.7);
  }
  bool sitting = mode == 2.0;
  vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  bool waving = mode == 3.0 && uTrainMoving > 0.5 && distance(iPos, uTrainPos) < 160.0;

  mat3 pR = mat3(1.0);
  vec3 pT = vec3(0.0);
  vec3 hip = vec3(0.0, 0.9, 0.0);
  vec3 knee = vec3(0.0, 0.47, 0.0);
  if (limb == 1.0 || limb == 2.0 || limb == 9.0 || limb == 10.0) {
    bool left = limb == 1.0 || limb == 9.0;
    float a = left ? legA : -legA;
    float k = (left ? kneeA : -0.55 * max(0.0, sin(t * speed * 4.4 + 1.7 + 3.14159)));
    if (mode != 1.0) k = 0.0;
    if (sitting) { a = 1.5; k = -1.5; }
    mat3 Rh = rotZ(a);
    if (limb == 1.0 || limb == 2.0) {
      pR = Rh;
      pT = hip - Rh * hip;
    } else {
      mat3 Rk = rotZ(k);
      pR = Rh * Rk;
      pT = Rh * (knee - Rk * knee - hip) + hip;
    }
  } else if (limb == 3.0 || limb == 4.0) {
    bool left = limb == 3.0;
    vec3 sh = vec3(0.0, 1.43, left ? -0.235 : 0.235);
    mat3 Ra = rotZ(left ? armA : -armA);
    if (!left && aFlags.z > 0.5) Ra = mat3(1.0);                       // hand on the suitcase
    if (aFlags.y > 0.5) Ra = rotX(left ? 2.8 : -2.8);                  // both hands steadying the head-load
    if (!left && waving) Ra = rotX(-2.55 + 0.4 * sin(uTime * 9.0 + ph * 6.0));
    if (sitting) Ra = rotZ(0.5);                                       // hands on the lap
    pR = Ra;
    pT = sh - Ra * sh;
  } else if (limb == 8.0) {
    vec3 neck = vec3(0.0, 1.48, 0.0);
    mat3 Ry = rotY(headA);
    pR = Ry;
    pT = neck - Ry * neck;
  }
  if (sitting && part != 6.0) pT.y -= 0.42;
  pT.y += bob;
  // walkers turn round at the end of their beat
  mat3 F = mat3(facing, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, facing);
  pR = F * pR;
  pT = F * pT;
  pT.x += travel;
  // optional parts collapse to a point when this person doesn't have them
  if ((limb == 5.0 && aFlags.x < 0.5) || (limb == 6.0 && aFlags.y < 0.5) || (limb == 7.0 && aFlags.z < 0.5)) {
    pR = mat3(0.0);
    pT = vec3(0.0);
  }
`;

export function createPeopleMaterial({ v2 = false, near = false, uniforms: shared } = {}) {
  if (v2) return createPeopleMaterialV2({ near, uniforms: shared });
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uniforms = {
    uTime: { value: 0 },
    uTrainPos: { value: new THREE.Vector3() },
    uTrainMoving: { value: 0 },
    uFill: { value: 0.12 }, // ambient fill so people never turn into black silhouettes
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexCommon}`)
      .replace('#include <color_vertex>', vertexSetup)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = pR * vec3(normal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = pR * vec3(position) + pT;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFill;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uFill;');
  };
  // all instances share one program; the cache key keeps it separate from plain Lambert AND from
  // the v2 far crowd (same Lambert base, different shader: a shared key would share one program)
  mat.customProgramCacheKey = () => 'brs-people-v1';
  return mat;
}


// ------------------------------------------------------------------ people v2
// LIVING_WORLD_PLAN L1. Same idea (one draw call per crowd, all motion on the
// GPU), with: elbows, idle gestures (phone, hands on hips, chatting, watch),
// walkers that slow down and turn round instead of flipping, hair/beard/
// clothing variants, baked shade (colour.b) so bodies have form, and lamp light
// per person (aStyle.w) instead of an even glow at night. Vertex colour codes:
// r = part / 20, g = limb / 20, b = shade (0 lit … 1 dark). Geometry:
// world/models/peopleGeometry.js (near and far versions).

export const ANIM2 = { ...ANIM, phone: 4, hips: 5, chat: 6, watch: 7 };
/**
 * Seated variants (v2 only; ANIM.sit = hands on the lap). Coach passengers use them:
 * reading a phone, looking out of the window to their left (−z) or right (+z), dozing, arms folded.
 */
export const SEATED = { phone: 8, lookLeft: 9, lookRight: 10, doze: 11, fold: 12 };
/** v2 only: walking legs and arms without travel; the instance matrix moves the person (boarding, B3). */
export const WALK_IN_PLACE = 13;

const vertexCommonV2 = /* glsl */ `
  attribute vec3 aTop;
  attribute vec3 aBottom;
  attribute vec3 aSkin;
  attribute vec4 aAnim;   // speed (m/s), range (m), phase (0..1), mode
  attribute vec3 aFlags;  // sari, head-load, suitcase
  attribute vec4 aStyle;  // hair (0 short, 1 bun, 2 plait), beard (0, 1 moustache, 2 beard), garment (0 plain, 1 kurta, 2 salwar + dupatta, 3 lungi), lamp light 0..1
  attribute float aHide;  // 1 = drawn by the near (detailed) crowd instead
  uniform float uTime;
  uniform vec3 uTrainPos;
  uniform float uTrainMoving;
  varying float vLamp;
  varying float vFace;
  mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
  mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
  mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
  float ease(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
`;

const vertexSetupV2 = /* glsl */ `
  float part = floor(color.r * 20.0 + 0.5);
  float limb = floor(color.g * 20.0 + 0.5);
  vec3 pc = aSkin;
  if (part == 1.0) pc = aTop;
  else if (part == 2.0 || part == 7.0) pc = aBottom;
  else if (part == 3.0) pc = vec3(0.012, 0.01, 0.009);
  else if (part == 4.0) pc = vec3(0.03, 0.025, 0.02);
  else if (part == 5.0) pc = aFlags.y > 0.5 ? vec3(0.48, 0.36, 0.2) : vec3(0.12, 0.06, 0.03);
  else if (part == 6.0) pc = vec3(0.0);
  else if (part == 8.0) pc = mix(aTop, vec3(0.93, 0.92, 0.9), 0.55); // dupatta
  else if (part == 9.0) pc = vec3(0.66, 0.63, 0.58);                 // whites of the eyes (off-white: pure white stares)
  else if (part == 10.0) pc = vec3(0.025, 0.025, 0.03);              // umbrella
  vColor = vec4(pc * (1.0 - color.b), 1.0);
  vLamp = aStyle.w;
  vFace = part == 0.0 && position.y > 1.45 ? 1.0 : 0.0; // faces get a soft fill (the jaw sits in the skull's shadow)

  float speed = aAnim.x;
  float range = aAnim.y;
  float ph = aAnim.z;
  float mode = aAnim.w;
  float t = uTime + ph * 37.0;
  float travel = 0.0;
  float yaw = 0.0;
  float legA = 0.0;
  float kneeL = 0.0;
  float kneeR = 0.0;
  float armA = 0.0;
  float bob = 0.0;
  float headA = 0.35 * sin(t * 0.23 + ph * 9.0);
  float headT = 0.0;
  float headR = 0.0;
  if (mode == 1.0 || mode == 13.0) {
    float gait = 1.0;
    if (mode == 1.0) {
    // walk the beat, slow down, turn round over 0.9 s, walk back (no instant flip)
    float tw = range / max(speed, 0.1);
    float tt = 0.9;
    float u = mod(t, 2.0 * (tw + tt));
    if (u < tw) travel = u * speed;
    else if (u < tw + tt) { travel = range; yaw = 3.14159 * ease((u - tw) / tt); gait = 0.35; }
    else if (u < 2.0 * tw + tt) { travel = range - (u - tw - tt) * speed; yaw = 3.14159; }
    else { yaw = 3.14159 * (1.0 + ease((u - 2.0 * tw - tt) / tt)); gait = 0.35; }
    } // mode 13 (WALK_IN_PLACE): legs and arms walk, the position is set from JS (boarding walkers)
    float stride = t * speed * 4.4;
    legA = 0.42 * gait * sin(stride);
    kneeL = -0.55 * gait * max(0.0, sin(stride + 1.7));
    kneeR = -0.55 * gait * max(0.0, sin(stride + 1.7 + 3.14159));
    armA = -0.32 * gait * sin(stride);
    bob = abs(cos(stride)) * 0.03 * gait;
    headA = 0.0;
  } else {
    armA = 0.05 * sin(t * 0.7);
  }
  bool sitting = mode == 2.0 || mode >= 8.0; // 8..12: SEATED variants
  vec3 iPos = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  bool waving = mode == 3.0 && uTrainMoving > 0.5 && distance(iPos, uTrainPos) < 160.0;
  if (mode == 4.0) { headA = 0.25 * sin(t * 0.3); headT = -0.12; }
  if (mode == 6.0) headA = 0.5 * sin(t * 0.4 + ph * 5.0);
  if (mode == 7.0) { headA = -0.35; headT = -0.4; }
  if (mode == 8.0) { headA = 0.06 * sin(t * 0.3); headT = -0.45; }          // eyes on the phone
  if (mode == 9.0) headA = 0.8 + 0.18 * sin(t * 0.21 + ph * 4.0);            // watching the window on the left
  if (mode == 10.0) headA = -0.8 + 0.18 * sin(t * 0.21 + ph * 4.0);          // ... on the right
  if (mode == 11.0) { headA = 0.1; headT = -0.5 + 0.03 * sin(t * 0.9); headR = ph > 0.5 ? 0.28 : -0.28; } // dozing
  if (mode == 12.0) headA *= 0.6;

  mat3 pR = mat3(1.0);
  vec3 pT = vec3(0.0);
  vec3 hip = vec3(0.0, 0.9, 0.0);
  vec3 knee = vec3(0.0, 0.47, 0.0);
  bool headPart = limb == 8.0 || limb == 13.0 || limb == 14.0 || limb == 15.0 || limb == 21.0 || limb == 22.0 || limb == 23.0;
  if (limb == 1.0 || limb == 2.0 || limb == 9.0 || limb == 10.0) {
    bool left = limb == 1.0 || limb == 9.0;
    float a = left ? legA : -legA;
    float k = left ? kneeL : kneeR;
    if (sitting) { a = 1.5; k = -1.5; }
    mat3 Rh = rotZ(a);
    if (limb == 1.0 || limb == 2.0) {
      pR = Rh;
      pT = hip - Rh * hip;
    } else {
      mat3 Rk = rotZ(k);
      pR = Rh * Rk;
      pT = Rh * (knee - Rk * knee - hip) + hip;
    }
  } else if (limb == 3.0 || limb == 4.0 || limb == 11.0 || limb == 12.0 || limb == 24.0) {
    bool left = limb == 3.0 || limb == 11.0;
    float sd = left ? -1.0 : 1.0;
    vec3 sh = vec3(0.0, 1.43, 0.235 * sd);
    vec3 el = vec3(0.0, 1.13, 0.235 * sd);
    mat3 Ru = rotZ(left ? armA : -armA);
    mat3 Re = rotZ(mode == 1.0 || mode == 13.0 ? 0.3 : 0.12);
    if (!left && aFlags.z > 0.5) { Ru = mat3(1.0); Re = rotZ(0.1); }                     // hand on the suitcase
    if (aFlags.y > 0.5) { Ru = rotX(left ? 2.75 : -2.75); Re = rotX(left ? 0.75 : -0.75); }   // both hands steadying the head-load
    if (!left && waving) { Ru = rotX(-2.55 + 0.35 * sin(uTime * 9.0 + ph * 6.0)); Re = rotX(-0.3 * sin(uTime * 9.0 + ph * 6.0)); }
    if (mode == 4.0 && !left) { Ru = rotZ(0.75) * rotX(0.35); Re = rotZ(2.55); }           // phone to the ear
    if (mode == 5.0) { Ru = rotX(-sd * 0.6); Re = rotX(sd * 1.55); }                     // hands on hips
    if (mode == 6.0 && !left) { float g = sin(t * 2.3) * 0.3; Ru = rotZ(0.3 + g * 0.4); Re = rotZ(1.2 + g); } // talking with a hand
    if (mode == 7.0 && left) { Ru = rotZ(0.45) * rotX(-0.25); Re = rotZ(1.45) * rotX(-0.9); } // looking at a watch
    if (sitting) {
      Ru = rotZ(0.25); Re = rotX(sd * 0.6) * rotZ(0.7);                                     // hands resting on the thighs
      if (mode == 8.0) { Ru = rotZ(0.22); Re = rotY(sd * 0.6) * rotZ(1.9); }               // phone held in both hands
      if (mode == 12.0) { Ru = rotZ(left ? 0.42 : 0.48); Re = rotY(sd * 1.35) * rotZ(1.45); } // arms folded
    }
    if (limb >= 11.0) {
      pR = Ru * Re;
      pT = Ru * (el - Re * el - sh) + sh;
    } else {
      pR = Ru;
      pT = sh - Ru * sh;
    }
  } else if (headPart) {
    vec3 neck = vec3(0.0, 1.48, 0.0);
    mat3 Ry = rotY(headA) * rotZ(headT) * rotX(headR);
    pR = Ry;
    pT = neck - Ry * neck;
  } else if (sitting && (limb == 5.0 || limb == 18.0 || limb == 19.0)) {
    // long skirts, kurtas and lungis fold over the lap instead of hanging through the bench
    pR = mat3(1.0, 0.0, 0.0, 0.0, 0.45, 0.0, 0.0, 0.0, 1.0);
    pT = vec3(0.14, 0.5225, 0.0);
  }
  if (sitting && part != 6.0) pT.y -= 0.42;
  pT.y += bob;
  mat3 F = rotY(yaw);
  pR = F * pR;
  pT = F * pT;
  pT.x += travel;
  // optional parts collapse to a point when this person doesn't have them
  float hair = aStyle.x;
  float beard = aStyle.y;
  float garm = aStyle.z;
  bool hide = aHide > 0.5
    || (limb == 5.0 && aFlags.x < 0.5) || (limb == 6.0 && aFlags.y < 0.5) || (limb == 7.0 && aFlags.z < 0.5)
    || (limb == 13.0 && hair < 0.5) || (limb == 14.0 && hair > 0.5)
    || (limb == 21.0 && abs(hair - 1.0) > 0.5) || (limb == 22.0 && abs(hair - 2.0) > 0.5)
    || (limb == 23.0 && beard < 0.5) || (limb == 15.0 && beard < 1.5)
    || (limb == 16.0 && aFlags.x < 0.5) || (limb == 17.0 && abs(garm - 2.0) > 0.5)
    || (limb == 18.0 && (garm < 0.5 || garm > 2.5 || aFlags.x > 0.5)) || (limb == 19.0 && abs(garm - 3.0) > 0.5)
    || limb == 20.0
    || (limb == 24.0 && mode != 4.0 && mode != 8.0); // the phone: only on the phone
  #ifdef PEOPLE_NEAR
  if (part == 6.0) hide = true; // near people cast a real shadow instead of the contact disc
  #endif
  if (hide) {
    pR = mat3(0.0);
    pT = vec3(0.0);
  }
`;

function createPeopleMaterialV2({ near = false, uniforms: shared } = {}) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uniforms = shared ?? {
    uTime: { value: 0 },
    uTrainPos: { value: new THREE.Vector3() },
    uTrainMoving: { value: 0 },
    uFill: { value: 0.07 }, // soft fill everywhere (day bounce light)
    uLamp: { value: 0 }, // lamp light at night, scaled per person by aStyle.w
  };
  mat.userData.uniforms = uniforms;
  if (near) mat.defines = { PEOPLE_NEAR: '' };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexCommonV2}`)
      .replace('#include <color_vertex>', vertexSetupV2)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = pR * vec3(normal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = pR * vec3(position) + pT;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFill;\nuniform float uLamp;\nvarying float vLamp;\nvarying float vFace;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (uFill * (1.0 + 1.6 * vFace) + uLamp * vLamp * vec3(1.0, 0.9, 0.74));',
      );
  };
  mat.customProgramCacheKey = () => (near ? 'brs-people-v2-near' : 'brs-people-v2');
  if (near) mat.userData.depth = createPeopleDepthMaterial(uniforms);
  return mat;
}

/** Shadow-map material for the near people: the same animation, no contact disc. */
function createPeopleDepthMaterial(uniforms) {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute vec3 color;\n${vertexCommonV2}\nvec4 vColor;`,
      )
      .replace(
        '#include <begin_vertex>',
        `${vertexSetupV2}\nif (part == 6.0) { pR = mat3(0.0); pT = vec3(0.0); }\nvec3 transformed = pR * vec3(position) + pT;`,
      );
  };
  mat.customProgramCacheKey = () => 'brs-people-v2-depth';
  return mat;
}

const hash = (a, b) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const SOUTH_EAST = new Set(['taml', 'telu', 'knda', 'mlym', 'beng', 'orya', 'asm']);

/**
 * Hair, beard and clothing for a person, derived from values it already has
 * (no extra random draws, so placement never shifts). Regional mix of clothes
 * is a game assumption: lungi/dhoti more common in the South and East.
 */
export function styleFor(person, phase, script) {
  const h1 = hash(phase, 1);
  const h2 = hash(phase, 2);
  const h3 = hash(phase, 3);
  const se = SOUTH_EAST.has(script);
  const kind = person.kind ?? (person.sari ? 'woman' : person.headLoad ? 'porter' : person.scale < 0.75 ? 'child' : 'man');
  if (kind === 'woman') return { hair: h1 < 0.55 ? 1 : 2, beard: 0, garment: person.sari ? 0 : h2 < 0.7 ? 2 : 1 };
  if (kind === 'child') return { hair: h1 < 0.5 ? 0 : 2, beard: 0, garment: 0 };
  if (kind === 'porter') return { hair: 0, beard: h2 < 0.5 ? 1 : 0, garment: 0 };
  return { hair: 0, beard: h2 < 0.35 ? 1 : h2 < 0.5 ? 2 : 0, garment: h3 < (se ? 0.3 : 0.06) ? 3 : h3 < (se ? 0.42 : 0.24) ? 1 : 0 };
}

const SKIN = ['#8d5524', '#a0662f', '#c68642', '#7a4a26', '#b5835a', '#6b4226', '#9a6a44'];
const MEN_TOP = ['#f4f1ea', '#bcd3e6', '#e8e1d0', '#3c5a8a', '#7a2e2e', '#2f6b4f', '#d9a441', '#9aa3ad', '#f2f2f2', '#c8b28a', '#5b4e7a'];
const MEN_BOTTOM = ['#2b2f3a', '#4a4f5a', '#7d6a50', '#efe9dc', '#1f2a44', '#2a2a2a', '#5e5545'];
const SARI = ['#c2185b', '#e65100', '#2e7d32', '#6a1b9a', '#f9a825', '#00838f', '#d84315', '#ad1457', '#1565c0', '#ef6c00'];
const KAMEEZ = ['#e91e63', '#ff7043', '#26a69a', '#7e57c2', '#ffca28', '#ec407a', '#42a5f5', '#8d6e63'];

/**
 * Pick a random person. kind: 'man' | 'woman' | 'porter' | 'child' | undefined (random).
 * Returns { top, bottom, skin, sari, headLoad, bag, scale }.
 */
export function randomPerson(rand, kind) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const k = kind ?? (rand() < 0.08 ? 'porter' : rand() < 0.12 ? 'child' : rand() < 0.5 ? 'woman' : 'man');
  const skin = pick(SKIN);
  if (k === 'porter') return { kind: k, top: '#c4161c', bottom: '#efe9dc', skin, sari: 0, headLoad: 1, bag: 0, scale: 0.97 + rand() * 0.06 };
  if (k === 'woman') {
    const sari = rand() < 0.6;
    const c = sari ? pick(SARI) : pick(KAMEEZ);
    return { kind: k, top: sari ? c : c, bottom: sari ? c : rand() < 0.5 ? '#f3efe6' : pick(KAMEEZ), skin, sari: sari ? 1 : 0, headLoad: 0, bag: rand() < 0.15 ? 1 : 0, scale: 0.92 + rand() * 0.07 };
  }
  if (k === 'child') return { kind: k, top: pick([...KAMEEZ, ...MEN_TOP]), bottom: pick(MEN_BOTTOM), skin, sari: 0, headLoad: 0, bag: 0, scale: 0.58 + rand() * 0.12 };
  return { kind: 'man', top: pick(MEN_TOP), bottom: pick(MEN_BOTTOM), skin, sari: 0, headLoad: 0, bag: rand() < 0.25 ? 1 : 0, scale: 0.97 + rand() * 0.08 };
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _box = new THREE.Box3();

/**
 * How far any vertex of a person can be from its feet (instance position + walker travel), in any
 * pose the vertex shader makes: head-load top ~2.3 m (scaled), a waving arm, legs out when sitting,
 * plus margin. Used for the crowds' bounding spheres (frustum culling).
 */
export const PERSON_REACH = 3;

/**
 * The two ends of a person's beat in its crowd's local frame: `a` where it stands (the instance
 * position), `b` the far end of a walker's beat (local +X after yaw, scaled like the instance).
 * Non-walkers: b = a.
 */
export function beatEnds(pp, a, b) {
  const yaw = pp.yaw ?? 0;
  const travel = (pp.anim === ANIM.walk ? pp.range ?? 0 : 0) * (pp.person?.scale ?? 1.1);
  a.set(pp.x, pp.y, pp.z);
  return b.set(pp.x + Math.cos(yaw) * travel, pp.y, pp.z - Math.sin(yaw) * travel);
}

/**
 * Sphere around every animated position of `people` (local frame; `toWorld` optional matrix).
 * Written into `out`.
 */
export function peopleBounds(people, out, toWorld) {
  _box.makeEmpty();
  for (const pp of people) {
    beatEnds(pp, _a, _b);
    if (toWorld) {
      _a.applyMatrix4(toWorld);
      _b.applyMatrix4(toWorld);
    }
    _box.expandByPoint(_a).expandByPoint(_b);
  }
  if (_box.isEmpty()) return out.makeEmpty();
  _box.getCenter(out.center);
  let r = 0;
  for (const pp of people) {
    beatEnds(pp, _a, _b);
    if (toWorld) {
      _a.applyMatrix4(toWorld);
      _b.applyMatrix4(toWorld);
    }
    r = Math.max(r, out.center.distanceTo(_a), out.center.distanceTo(_b));
  }
  out.radius = r + PERSON_REACH;
  return out;
}

/**
 * A geometry that draws `base` through the SAME vertex buffers (no copy: the person mesh is ~80 KB
 * and there is a crowd per station and per village cell) and carries its own per-crowd instance
 * attributes. Its dispose() frees only what it owns; the shared buffers belong to `base`, whose
 * owner disposes it (after the crowds, or with them).
 */
export function sharedGeometry(base) {
  const geo = new THREE.BufferGeometry();
  const shared = { ...base.attributes };
  for (const [name, attr] of Object.entries(shared)) geo.setAttribute(name, attr);
  const index = base.index;
  if (index) geo.setIndex(index);
  for (const g of base.groups) geo.addGroup(g.start, g.count, g.materialIndex);
  if (base.boundingSphere) geo.boundingSphere = base.boundingSphere.clone();
  if (base.boundingBox) geo.boundingBox = base.boundingBox.clone();
  geo.dispose = function dispose() {
    // three deletes the GL buffer of every attribute still on a disposed geometry: drop the shared ones first
    for (const [name, attr] of Object.entries(shared)) if (this.attributes[name] === attr) this.deleteAttribute(name);
    if (index && this.index === index) this.setIndex(null);
    THREE.BufferGeometry.prototype.dispose.call(this);
  };
  return geo;
}

/**
 * Build an InstancedMesh crowd.
 * people: [{ x, y, z, yaw, person (from randomPerson), anim, speed, range, phase, squeeze? }]
 * Walkers move along their local +X (after yaw) for `range` metres and back.
 */
export function makeCrowdMesh(people, geometry, material, { v2 = false, script } = {}) {
  const n = Math.max(1, people.length);
  // instance attributes live on a per-crowd geometry that shares the person mesh's vertex buffers
  const mesh = new THREE.InstancedMesh(sharedGeometry(geometry), material, n);
  const top = new Float32Array(n * 3);
  const bottom = new Float32Array(n * 3);
  const skin = new Float32Array(n * 3);
  const anim = new Float32Array(n * 4);
  const flags = new Float32Array(n * 3);
  people.forEach((pp, i) => {
    const per = pp.person;
    _p.set(pp.x, pp.y, pp.z);
    _q.setFromAxisAngle(UP, pp.yaw ?? 0);
    _s.set(per.scale, per.scale, per.scale * (pp.squeeze ?? 1)); // squeeze: shoulders pulled in on a crowded berth
    mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    _c.set(per.top).toArray(top, i * 3);
    _c.set(per.bottom).toArray(bottom, i * 3);
    _c.set(per.skin).toArray(skin, i * 3);
    anim.set([pp.speed ?? 0, pp.range ?? 0, pp.phase ?? 0, pp.anim ?? ANIM.stand], i * 4);
    flags.set([per.sari, per.headLoad, per.bag], i * 3);
  });
  mesh.geometry.setAttribute('aTop', new THREE.InstancedBufferAttribute(top, 3));
  mesh.geometry.setAttribute('aBottom', new THREE.InstancedBufferAttribute(bottom, 3));
  mesh.geometry.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3));
  mesh.geometry.setAttribute('aAnim', new THREE.InstancedBufferAttribute(anim, 4));
  mesh.geometry.setAttribute('aFlags', new THREE.InstancedBufferAttribute(flags, 3));
  if (v2) {
    const style = new Float32Array(n * 4);
    people.forEach((pp, i) => {
      const st = styleFor(pp.person, pp.phase ?? 0, script);
      style.set([st.hair, st.beard, st.garment, pp.light ?? 1], i * 4);
    });
    mesh.geometry.setAttribute('aStyle', new THREE.InstancedBufferAttribute(style, 4));
    mesh.geometry.setAttribute('aHide', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
    mesh.userData.people = people; // the near-crowd picker reads positions and walker beats
  }
  mesh.count = people.length;
  mesh.instanceMatrix.needsUpdate = true;
  // bounds cover every animated position (walker beats + limbs), so the crowd is frustum culled
  // (the owner still culls by distance); the vertex shader moves people, so never recompute these
  // from the instance matrices alone
  mesh.boundingSphere = peopleBounds(people, new THREE.Sphere());
  mesh.frustumCulled = true;
  return mesh;
}
