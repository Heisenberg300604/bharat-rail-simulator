# Procedural GPU Trees, Multi-Species Shaders & Corridor Clearance Plan

**Target Engine:** Bharat Rail Simulator (Tauri v2, Three.js WebGL2, `InstancedMesh`)  
**Asset Pipeline:** Headless Blender (`F:\Blender\blender.exe`) with `numpy`-synthesized textures, materials, Geometry Nodes preview parity, and validated `.glb` exports.

This system stores only a small set of base tree meshes in GPU memory, hashes each instance's **6.25 cm** (`0.0625 m = 1/16 m`) world grid cell into a deterministic seed, deforms every limb on the GPU across five stages (**Turn, Droop/Arch, Stretch, Prune, Bend**), keeps shadows locked to deformed silhouettes, and guarantees that trees, shrubs, and grass never encroach on track gravel, inter-track gaps, stations, buildings, or equipment footings.

---

## 1. Data Contract & Asset Split

Skip 8-bit vertex colors and UV maps for baked deformation data. Vertex colors quantize pivot coordinates (causing branches to drift off the trunk), and Blender's glTF exporter flips the V axis on UV layers (`1.0 - v`). Use raw `Float32` custom mesh attributes with a leading underscore so glTF 2.0 exports them untouched as `VEC3 FLOAT` buffers (**36 bytes per vertex total**).

Because Blender is Z-up and glTF/Three.js is Y-up, the Blender script pre-converts every vector attribute with `(x, y, z) -> (x, z, -y)` before export (glTF automatically converts mesh positions and normals, not custom attributes).

| Attribute | Blender Type | glTF / Three.js Key | Components & Meaning |
| :--- | :--- | :--- | :--- |
| `_TREE_PIVOT` | `FLOAT_VECTOR` | `_tree_pivot` | `(px, py, pz)` branch attachment point on the trunk axis in glTF Y-up meters; `(0, y, 0)` for trunk vertices. |
| `_TREE_META` | `FLOAT_VECTOR` | `_tree_meta` | `(branchId, trunkHeight, branchT)`: `branchId = 0.0` for trunk, `1.0..N` per limb; `trunkHeight` in `[0, 1]`; `branchT` in `[0, 1]` from socket to tip (drives wind flutter, frond arch, and procedural AO). |
| `_TREE_BDIR` | `FLOAT_VECTOR` | `_tree_bdir` | `(dx, dy, dz)` unit direction of the limb in glTF Y-up space, used as the droop hinge reference and stretch axis. |
| `UVMap` | `UV` (`TEXCOORD_0`) | `uv` | Reserved strictly for bark tiling and the foliage alpha atlas. |

Split every tree model into two material slots (`Mat_<species>_Bark` opaque, `Mat_<species>_Foliage` alpha-cutout) exported as two meshes per variant. At runtime, render them as paired `InstancedMesh` objects sharing the exact same `instanceMatrix` buffer and uniform objects. Keeping bark opaque preserves early-Z rejection and prevents alpha-test overdraw on thick trunks.

---

## 2. Species Roster & Structural Archetypes

Keep main structural forks (broadleaf primary splits, palm trunk) inside `branchId = 0` so pruning never chops a crown in half. Put removable limbs, palm fronds, and bamboo culms in `branchId = 1..N`.

| Species ID | Archetype | Typical Height | `branchId = 0` (Static/Bend) | `branchId = 1..N` (Turn/Droop/Stretch/Prune) | `LOD0` / `LOD1` / `LOD2` Tris | Rail Corridor Fit |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `pine` | Conifer Whorls | `16–21 m` | Tapered trunk + apex cone | Radial branch whorls + dead stubs | `4,800` / `1,400` / `320` | Himalayan, Kalka–Shimla, hill routes |
| `neem` | Spreading Broadleaf | `11–15 m` | Rough trunk + 3–4 main scaffold forks | Secondary boughs + compound leaf clusters | `4,200` / `1,300` / `340` | Plains, station yards, rural villages |
| `sal_teak` | Tall Hardwood | `15–20 m` | Straight furrowed trunk + crown fork | Ascending canopy limbs + broad leaf clusters | `4,000` / `1,250` / `320` | Jharkhand / Chota Nagpur & central forests |
| `acacia` | Umbrella Scrub | `7–10 m` | Gnarled dark trunk + V-forks | Wide flat-topped thorny boughs + fine fronds | `3,200` / `1,000` / `280` | Dry embankments, Rajasthan, Deccan |
| `eucalyptus` | Pendulous Slender | `18–24 m` | Tall pale peeling trunk | High narrow limbs + drooping lance clusters | `3,400` / `1,100` / `260` | Straight-row trackside windbreaks |
| `palm` | Radial Frond | `12–18 m` | Ringed leaning trunk | Arched feather fronds (pivoted at crownshaft) | `2,800` / `950` / `260` | Konkan, coastal south, Bengal |
| `bamboo` | Multi-Culm Clump | `9–14 m` | Empty (root cap only) | Individual segmented culms + attached leaf sprays | `3,000` / `950` / `240` | Eastern India, Jharkhand, Assam embankments |

### Special Attribute Rules for Non-Conifer Species
* **`palm`:** Set `aTreeMeta.y` (`trunkHeight`) to `0.88–1.0` across stepped crownshaft frond sockets, and `aTreeMeta.z` (`branchT`) to `0.0` at the crownshaft and `1.0` at the frond tip. This drives parabolic frond arching via `uFrondArch`.
* **`bamboo`:** Assign each culm its own `branchId` (`1..N`) with `aTreePivot` at its ground base `(cx, 0, cz)`, `aTreeMeta.y = 0.0` (so `pruneChance` is identical for every vertex on the same culm and whole culms delete cleanly), `aTreeMeta.z = clamp(vz / culmHeight, 0, 1)`, and `aTreeBDir` pointing radially outward from the clump center. Attached leaf spray cards inherit the parent culm's `branchId`, `pivot`, `bdir`, and height `branchT` so leaves never detach when culms bend.
* **`neem` / `sal_teak` / `acacia`:** Put primary V-forks in `branchId = 0` so trunks curve organically together; put peripheral foliage-bearing boughs in `branchId = 1..N` with low pruning (`0.05–0.18`) to vary density without hollowing out the silhouette.

---

## 3. Phase 1: Runtime Shaders (Three.js WebGL2)

All 7 species compile into the **exact same 4 shader programs** (`lit-bark`, `lit-fol`, `depth-sol`, `depth-cut`). Five generalized uniforms reshape silhouettes per species without extra vertex memory or shader recompilations:
* `uBendExponent`: Shapes trunk curve (`~1.55` sweeping palm lean, `2.0` standard quadratic).
* `uDroopHeightBias`: How strongly height suppresses droop (`0.55` pines/eucalyptus, `0.0` palms/acacia/bamboo).
* `uFrondArch`: Progressive bend along `branchT` around `droopAxis` — turns straight palm fronds and bamboo culms into smooth parabolic arches while keeping sockets pinned at `0`.
* `uSunStretchLift`: Vertical lift during sun-stretch (`0.0` for flat-topped `acacia`, positive for upward-reaching broadleaves).
* `uWindFlutterAmp` + `uTintA` / `uTintB` / `uColorVarStrength` + `uTranslucency`: Monsoon sway scaling and seed-locked subtle foliage color variation across clones.

### 3.1 Shared Shader Module (`src/engine/vegetation/treeDeformShader.ts`)

```ts
import * as THREE from 'three';

export type TreeSpeciesId =
  | 'pine'
  | 'neem'
  | 'sal_teak'
  | 'acacia'
  | 'eucalyptus'
  | 'palm'
  | 'bamboo';

export interface TreeDeformUniforms {
  uTime: { value: number };
  uOriginOffsetXZ: { value: THREE.Vector2 };
  uSunDirWorld: { value: THREE.Vector3 };
  uSeedSalt: { value: number };
  uTreeHeight: { value: number };
  uMaxTurnRad: { value: number };
  uDroopMin: { value: number };
  uDroopMax: { value: number };
  uDroopHeightBias: { value: number };
  uFrondArch: { value: number };
  uSunStretch: { value: number };
  uSunStretchLift: { value: number };
  uPruneBottom: { value: number };
  uPruneTop: { value: number };
  uMaxBend: { value: number };
  uBendExponent: { value: number };
  uWindStrength: { value: number };
  uWindFlutterAmp: { value: number };
  uWindDirXZ: { value: THREE.Vector2 };
  uTranslucency: { value: number };
  uTintA: { value: THREE.Color };
  uTintB: { value: THREE.Color };
  uColorVarStrength: { value: number };
  uDebugMode: { value: number }; // 0=lit, 1=branchId, 2=trunkHeight, 3=branchT
}

export type TreeUniformValues = {
  [K in keyof TreeDeformUniforms]?: TreeDeformUniforms[K]['value'];
};

export const TREE_SPECIES_PRESETS: Record<TreeSpeciesId, TreeUniformValues> = {
  pine: {
    uSeedSalt: 101,
    uTreeHeight: 18.0,
    uMaxTurnRad: 0.45,
    uDroopMin: -0.05,
    uDroopMax: 0.34,
    uDroopHeightBias: 0.55,
    uFrondArch: 0.08,
    uSunStretch: 0.42,
    uSunStretchLift: 0.14,
    uPruneBottom: 0.38,
    uPruneTop: 0.12,
    uMaxBend: 0.95,
    uBendExponent: 2.0,
    uWindFlutterAmp: 1.0,
    uTranslucency: 0.28,
    uTintA: new THREE.Color('#d9e8c8'),
    uTintB: new THREE.Color('#f4e2b8'),
    uColorVarStrength: 0.16,
  },
  neem: {
    uSeedSalt: 202,
    uTreeHeight: 13.0,
    uMaxTurnRad: 0.55,
    uDroopMin: -0.10,
    uDroopMax: 0.22,
    uDroopHeightBias: 0.30,
    uFrondArch: 0.06,
    uSunStretch: 0.32,
    uSunStretchLift: 0.20,
    uPruneBottom: 0.14,
    uPruneTop: 0.06,
    uMaxBend: 0.70,
    uBendExponent: 2.0,
    uWindFlutterAmp: 0.85,
    uTranslucency: 0.34,
    uTintA: new THREE.Color('#e2f0c2'),
    uTintB: new THREE.Color('#f2ebae'),
    uColorVarStrength: 0.22,
  },
  sal_teak: {
    uSeedSalt: 303,
    uTreeHeight: 17.5,
    uMaxTurnRad: 0.48,
    uDroopMin: -0.08,
    uDroopMax: 0.18,
    uDroopHeightBias: 0.35,
    uFrondArch: 0.04,
    uSunStretch: 0.28,
    uSunStretchLift: 0.18,
    uPruneBottom: 0.16,
    uPruneTop: 0.08,
    uMaxBend: 0.55,
    uBendExponent: 2.0,
    uWindFlutterAmp: 0.75,
    uTranslucency: 0.30,
    uTintA: new THREE.Color('#daeab8'),
    uTintB: new THREE.Color('#f5d493'),
    uColorVarStrength: 0.28,
  },
  acacia: {
    uSeedSalt: 404,
    uTreeHeight: 8.5,
    uMaxTurnRad: 0.65,
    uDroopMin: -0.16,
    uDroopMax: 0.04,
    uDroopHeightBias: 0.0,
    uFrondArch: 0.03,
    uSunStretch: 0.48,
    uSunStretchLift: 0.0,
    uPruneBottom: 0.18,
    uPruneTop: 0.10,
    uMaxBend: 0.85,
    uBendExponent: 1.8,
    uWindFlutterAmp: 0.65,
    uTranslucency: 0.24,
    uTintA: new THREE.Color('#e6e8c3'),
    uTintB: new THREE.Color('#ebd39e'),
    uColorVarStrength: 0.25,
  },
  eucalyptus: {
    uSeedSalt: 505,
    uTreeHeight: 21.0,
    uMaxTurnRad: 0.60,
    uDroopMin: 0.18,
    uDroopMax: 0.52,
    uDroopHeightBias: 0.45,
    uFrondArch: 0.18,
    uSunStretch: 0.24,
    uSunStretchLift: 0.06,
    uPruneBottom: 0.22,
    uPruneTop: 0.08,
    uMaxBend: 1.35,
    uBendExponent: 1.85,
    uWindFlutterAmp: 1.45,
    uTranslucency: 0.26,
    uTintA: new THREE.Color('#cfe4de'),
    uTintB: new THREE.Color('#e8e7c5'),
    uColorVarStrength: 0.18,
  },
  palm: {
    uSeedSalt: 606,
    uTreeHeight: 15.0,
    uMaxTurnRad: 0.35,
    uDroopMin: -0.04,
    uDroopMax: 0.36,
    uDroopHeightBias: 0.0,
    uFrondArch: 0.58,
    uSunStretch: 0.16,
    uSunStretchLift: -0.04,
    uPruneBottom: 0.14,
    uPruneTop: 0.08,
    uMaxBend: 2.35,
    uBendExponent: 1.55,
    uWindFlutterAmp: 2.2,
    uTranslucency: 0.40,
    uTintA: new THREE.Color('#e0f0be'),
    uTintB: new THREE.Color('#efe09c'),
    uColorVarStrength: 0.20,
  },
  bamboo: {
    uSeedSalt: 707,
    uTreeHeight: 11.5,
    uMaxTurnRad: 0.22,
    uDroopMin: 0.04,
    uDroopMax: 0.24,
    uDroopHeightBias: 0.0,
    uFrondArch: 0.46,
    uSunStretch: 0.08,
    uSunStretchLift: 0.08,
    uPruneBottom: 0.22,
    uPruneTop: 0.22,
    uMaxBend: 0.0,
    uBendExponent: 2.0,
    uWindFlutterAmp: 2.6,
    uTranslucency: 0.36,
    uTintA: new THREE.Color('#d2ebae'),
    uTintB: new THREE.Color('#f0e59f'),
    uColorVarStrength: 0.24,
  },
};

export function createTreeDeformUniforms(
  species: TreeSpeciesId,
  overrides: TreeUniformValues = {}
): TreeDeformUniforms {
  const base: TreeDeformUniforms = {
    uTime: { value: 0 },
    uOriginOffsetXZ: { value: new THREE.Vector2(0, 0) },
    uSunDirWorld: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
    uSeedSalt: { value: 101 },
    uTreeHeight: { value: 18.0 },
    uMaxTurnRad: { value: 0.45 },
    uDroopMin: { value: -0.05 },
    uDroopMax: { value: 0.34 },
    uDroopHeightBias: { value: 0.55 },
    uFrondArch: { value: 0.0 },
    uSunStretch: { value: 0.42 },
    uSunStretchLift: { value: 0.14 },
    uPruneBottom: { value: 0.38 },
    uPruneTop: { value: 0.12 },
    uMaxBend: { value: 0.95 },
    uBendExponent: { value: 2.0 },
    uWindStrength: { value: 0.28 },
    uWindFlutterAmp: { value: 1.0 },
    uWindDirXZ: { value: new THREE.Vector2(0.85, 0.52).normalize() },
    uTranslucency: { value: 0.28 },
    uTintA: { value: new THREE.Color('#ffffff') },
    uTintB: { value: new THREE.Color('#ffffff') },
    uColorVarStrength: { value: 0.0 },
    uDebugMode: { value: 0 },
  };

  const merged = { ...TREE_SPECIES_PRESETS[species], ...overrides };
  for (const key of Object.keys(merged) as Array<keyof TreeDeformUniforms>) {
    const val = merged[key];
    if (val === undefined) continue;
    const slot = base[key].value;
    if (slot instanceof THREE.Color && val instanceof THREE.Color) {
      slot.copy(val);
    } else if (slot instanceof THREE.Vector2 && val instanceof THREE.Vector2) {
      slot.copy(val);
    } else if (slot instanceof THREE.Vector3 && val instanceof THREE.Vector3) {
      slot.copy(val);
    } else {
      (base[key].value as number) = val as number;
    }
  }
  return base;
}

export const TREE_VERTEX_PARS = /* glsl */ `
attribute vec3 aTreePivot;
attribute vec3 aTreeMeta;
attribute vec3 aTreeBDir;

uniform float uTime;
uniform vec2 uOriginOffsetXZ;
uniform vec3 uSunDirWorld;
uniform uint uSeedSalt;
uniform float uTreeHeight;
uniform float uMaxTurnRad;
uniform float uDroopMin;
uniform float uDroopMax;
uniform float uDroopHeightBias;
uniform float uFrondArch;
uniform float uSunStretch;
uniform float uSunStretchLift;
uniform float uPruneBottom;
uniform float uPruneTop;
uniform float uMaxBend;
uniform float uBendExponent;
uniform float uWindStrength;
uniform float uWindFlutterAmp;
uniform vec2 uWindDirXZ;
uniform float uDebugMode;

#ifndef TREE_DEPTH_PASS
varying vec3 vTreeDebugMeta;
varying float vTreeAO;
varying float vTreeColorVar;
#endif

uint treeHashU32(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

uint treeHashCell(ivec2 cell, uint salt) {
  uint h = uint(cell.x) * 0x9e3779b1u ^ uint(cell.y) * 0x85ebca6bu ^ salt * 0xc2b2ae35u;
  return treeHashU32(h);
}

float treeHashFloat(uint h) {
  return float(h & 0x00FFFFFFu) / float(0x01000000u);
}

vec3 treeRotY(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}

vec3 treeRotAxis(vec3 v, vec3 k, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

// Singularity-free minimal rotation mapping (0, 1, 0) to unit vector t.
vec3 treeRotFromUp(vec3 v, vec3 t) {
  float c = t.y;
  vec3 axis = vec3(t.z, 0.0, -t.x);
  float k = 1.0 / (1.0 + max(c, -0.9999));
  return v * c + cross(axis, v) + axis * (dot(axis, v) * k);
}

void computeTreeDeform(
  in vec3 inPos,
  in vec3 inNrm,
  out vec3 outPos,
  out vec3 outNrm
) {
  float branchId = aTreeMeta.x;
  float h = clamp(aTreeMeta.y, 0.0, 1.0);
  float branchT = clamp(aTreeMeta.z, 0.0, 1.0);

  #ifdef USE_INSTANCING
    vec3 instWorld = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 axisX = normalize(instanceMatrix[0].xyz);
    vec3 axisZ = normalize(instanceMatrix[2].xyz);
    vec2 sunLocalXZ = vec2(dot(axisX, uSunDirWorld), dot(axisZ, uSunDirWorld));
    vec2 windLocalXZ = vec2(dot(axisX.xz, uWindDirXZ), dot(axisZ.xz, uWindDirXZ));
  #else
    vec3 instWorld = modelMatrix[3].xyz;
    vec2 sunLocalXZ = uSunDirWorld.xz;
    vec2 windLocalXZ = uWindDirXZ;
  #endif

  float sunLen = length(sunLocalXZ);
  vec3 sunDirH = sunLen > 1e-4 ? vec3(sunLocalXZ.x / sunLen, 0.0, sunLocalXZ.y / sunLen) : vec3(1.0, 0.0, 0.0);

  // 6.25 cm world grid cell (1 / 16 m)
  ivec2 cell = ivec2(floor((instWorld.xz + uOriginOffsetXZ) * 16.0));
  uint treeSeed = treeHashCell(cell, uSeedSalt);

  #ifndef TREE_DEPTH_PASS
    vTreeDebugMeta = vec3(branchId, h, branchT);
    vTreeAO = mix(0.46, 1.0, max(h, branchT * 0.55)) * mix(0.60, 1.0, branchT);
    vTreeColorVar = treeHashFloat(treeHashU32(treeSeed + 31u));
  #endif

  float bendAngle = treeHashFloat(treeHashU32(treeSeed + 11u)) * 6.2831853;
  float bendStrength = treeHashFloat(treeHashU32(treeSeed + 17u)) * uMaxBend;
  vec2 bendDirXZ = vec2(cos(bendAngle), sin(bendAngle));
  float stretchVar = mix(0.45, 1.25, treeHashFloat(treeHashU32(treeSeed + 23u)));

  // NaN-safe trunk curve profile keeping roots pinned at h = 0
  float hSafe = max(h, 1e-4);
  float bendExp = max(uBendExponent, 1.0);
  float bendProfile = h > 1e-4 ? pow(hSafe, bendExp) : 0.0;
  float bendSlopeFactor = h > 1e-4 ? bendExp * pow(hSafe, bendExp - 1.0) : 0.0;
  float sway = (sin(uTime * 0.85 + float(treeSeed & 511u) * 0.03) * 0.5 + 0.5) * uWindStrength;
  vec2 totalBendXZ = bendDirXZ * bendStrength + windLocalXZ * sway * 0.55;
  vec3 bendOffset = vec3(totalBendXZ.x, 0.0, totalBendXZ.y) * bendProfile;
  vec2 slopeXZ = totalBendXZ * (bendSlopeFactor / max(uTreeHeight, 0.1));
  vec3 trunkTangent = normalize(vec3(slopeXZ.x, 1.0, slopeXZ.y));

  vec3 pos = inPos;
  vec3 nrm = inNrm;

  if (branchId > 0.5) {
    uint bSeed = treeHashU32(treeSeed ^ treeHashU32(uint(branchId + 0.5) * 0x27d4eb2du));
    float rPrune = treeHashFloat(treeHashU32(bSeed + 3u));
    float pruneChance = mix(uPruneBottom, uPruneTop, h);

    vec3 pivot = aTreePivot;
    vec3 rel = pos - pivot;

    // 4. Prune: collapse deleted limbs/fronds/culms cleanly at pivot
    if (rPrune < pruneChance) {
      outPos = pivot;
      outNrm = vec3(0.0, 1.0, 0.0);
      return;
    }

    vec3 bHoriz = vec3(aTreeBDir.x, 0.0, aTreeBDir.z);
    float bLen = length(bHoriz);
    bHoriz = bLen > 1e-4 ? bHoriz / bLen : vec3(1.0, 0.0, 0.0);

    // 1. Turn: rotate around Y at attachment socket
    float turnAngle = (treeHashFloat(bSeed) - 0.5) * 2.0 * uMaxTurnRad;
    rel = treeRotY(rel, turnAngle);
    nrm = treeRotY(nrm, turnAngle);
    bHoriz = treeRotY(bHoriz, turnAngle);

    // 2. Droop + progressive Frond/Culm Arch
    float droopFactor = mix(uDroopMin, uDroopMax, treeHashFloat(treeHashU32(bSeed + 7u)));
    float archVar = mix(0.70, 1.35, treeHashFloat(treeHashU32(bSeed + 13u)));
    float droopAngle = droopFactor * (1.0 - uDroopHeightBias * h) + uFrondArch * archVar * branchT;
    vec3 droopAxis = cross(vec3(0.0, 1.0, 0.0), bHoriz);
    rel = treeRotAxis(rel, droopAxis, droopAngle);
    nrm = treeRotAxis(nrm, droopAxis, droopAngle);

    // 3. Stretch toward sun (uSunStretchLift = 0.0 preserves flat-topped acacia crowns)
    float sunAlign = max(0.0, dot(bHoriz, sunDirH));
    float stretchAmt = uSunStretch * sunAlign * stretchVar;
    rel += bHoriz * (dot(rel, bHoriz) * stretchAmt);
    rel.y += length(rel.xz) * stretchAmt * uSunStretchLift;

    // Wind flutter layered smoothly along branchT
    float flutterMask = mix(branchT, branchT * branchT, 0.5);
    float phase = float(treeSeed & 1023u) * 0.017 + branchId * 1.37;
    float gust = sin(uTime * 1.9 + phase) * 0.65 + sin(uTime * 4.3 + phase * 1.7) * 0.35;
    rel.y += gust * uWindStrength * uWindFlutterAmp * 0.16 * flutterMask;
    rel.xz += windLocalXZ * (gust * uWindStrength * uWindFlutterAmp * 0.20 * flutterMask);

    // 5. Bend: translate socket and tilt rel by trunk tangent
    outPos = pivot + bendOffset + treeRotFromUp(rel, trunkTangent);
    outNrm = normalize(treeRotFromUp(nrm, trunkTangent));
  } else {
    vec3 pivot = vec3(0.0, pos.y, 0.0);
    vec3 rel = pos - pivot;
    outPos = pivot + bendOffset + treeRotFromUp(rel, trunkTangent);
    outNrm = normalize(treeRotFromUp(nrm, trunkTangent));
  }
}
`;
```

### 3.2 Material, Depth Shadow & Bounds Patcher (`src/engine/vegetation/patchTreeMaterials.ts`)

Running `computeTreeDeform` once inside `#include <beginnormal_vertex>` and reusing `_treeDefPos` inside `#include <begin_vertex>` halves vertex shader ALU cost. Supplying a matching `customDepthMaterial` keeps ground shadows aligned with bent trunks and pruned foliage gaps.

```ts
import * as THREE from 'three';
import { TREE_VERTEX_PARS, TreeDeformUniforms } from './treeDeformShader';

export function bindTreeAttributes(geo: THREE.BufferGeometry): void {
  const remap = (target: string, candidates: string[]) => {
    if (geo.getAttribute(target)) return;
    for (const key of candidates) {
      const attr = geo.getAttribute(key);
      if (attr) {
        geo.setAttribute(target, attr);
        return;
      }
    }
    throw new Error(`Missing ${target}; found: ${Object.keys(geo.attributes).join(', ')}`);
  };
  remap('aTreePivot', ['_tree_pivot', '_TREE_PIVOT', 'tree_pivot']);
  remap('aTreeMeta', ['_tree_meta', '_TREE_META', 'tree_meta']);
  remap('aTreeBDir', ['_tree_bdir', '_TREE_BDIR', 'tree_bdir']);
}

export function padTreeCullBounds(
  geo: THREE.BufferGeometry,
  uniforms: TreeDeformUniforms
): void {
  geo.computeBoundingSphere();
  if (geo.boundingSphere) {
    const r = geo.boundingSphere.radius;
    const flutterPad = uniforms.uWindStrength.value * (1.0 + uniforms.uWindFlutterAmp.value) * 0.6;
    const archPad = Math.sin(Math.min(uniforms.uFrondArch.value * 1.35, 1.5)) * r * 0.45;
    geo.boundingSphere.radius += uniforms.uMaxBend.value + flutterPad + archPad + r * uniforms.uSunStretch.value;
  }
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    const padXZ = uniforms.uMaxBend.value + uniforms.uWindStrength.value * (1.0 + uniforms.uWindFlutterAmp.value) + 3.5;
    geo.boundingBox.expandByVector(new THREE.Vector3(padXZ, 2.0, padXZ));
  }
}

export function patchTreeLitMaterial(
  mat: THREE.MeshStandardMaterial,
  uniforms: TreeDeformUniforms,
  isFoliage: boolean
): void {
  if (isFoliage) {
    mat.alphaTest = 0.45;
    mat.transparent = false;
    mat.side = THREE.DoubleSide;
    mat.depthWrite = true;
  }

  // Shared cache key across ALL 7 species (differences live solely in uniforms)
  mat.customProgramCacheKey = () => `brs-tree-lit-v2-${isFoliage ? 'fol' : 'bark'}`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TREE_VERTEX_PARS}`)
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        vec3 _treeDefPos;
        vec3 _treeDefNrm;
        computeTreeDeform(position, objectNormal, _treeDefPos, _treeDefNrm);
        vec3 objectNormal = _treeDefNrm;
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif
        `
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = _treeDefPos;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uDebugMode;
        uniform vec3 uSunDirWorld;
        uniform float uTranslucency;
        uniform vec3 uTintA;
        uniform vec3 uTintB;
        uniform float uColorVarStrength;
        varying vec3 vTreeDebugMeta;
        varying float vTreeAO;
        varying float vTreeColorVar;
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        diffuseColor.rgb *= vTreeAO;
        ${
          isFoliage
            ? 'diffuseColor.rgb *= mix(vec3(1.0), mix(uTintA, uTintB, vTreeColorVar), uColorVarStrength);'
            : ''
        }
        if (uDebugMode > 0.5) {
          if (uDebugMode < 1.5) {
            float id = vTreeDebugMeta.x;
            diffuseColor.rgb = id < 0.5
              ? vec3(0.32, 0.20, 0.12)
              : 0.5 + 0.5 * cos(6.28318 * (id * 0.17 + vec3(0.0, 0.33, 0.67)));
          } else if (uDebugMode < 2.5) {
            diffuseColor.rgb = mix(vec3(0.08, 0.32, 0.72), vec3(0.95, 0.80, 0.22), vTreeDebugMeta.y);
          } else {
            diffuseColor.rgb = mix(vec3(0.10, 0.55, 0.35), vec3(0.95, 0.25, 0.20), vTreeDebugMeta.z);
          }
        }
        `
      );

    if (isFoliage) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        if (uDebugMode < 0.5) {
          vec3 vWorldDir = normalize(vViewPosition);
          vec3 sunView = normalize((viewMatrix * vec4(uSunDirWorld, 0.0)).xyz);
          float backLight = pow(clamp(dot(vWorldDir, -sunView), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * backLight * uTranslucency;
        }
        `
      );
    }
  };
  mat.needsUpdate = true;
}

export function createTreeDepthMaterial(
  uniforms: TreeDeformUniforms,
  foliageMap: THREE.Texture | null
): THREE.MeshDepthMaterial {
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: foliageMap ?? undefined,
    alphaTest: foliageMap ? 0.45 : 0,
    side: foliageMap ? THREE.DoubleSide : THREE.FrontSide,
  });

  depthMat.customProgramCacheKey = () => `brs-tree-depth-v2-${foliageMap ? 'cut' : 'sol'}`;
  depthMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n#define TREE_DEPTH_PASS\n${TREE_VERTEX_PARS}`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        vec3 _treeDefPos;
        vec3 _treeDefNrm;
        computeTreeDeform(position, vec3(0.0, 1.0, 0.0), _treeDefPos, _treeDefNrm);
        vec3 transformed = _treeDefPos;
        `
      );
  };
  return depthMat;
}
```

---

## 4. Phase 2: Two-Layer Clearance Guard (Tracks, Gravel & Buildings)

Every vegetation tier checks exact distances from the **outer gravel toe** (`ballastHalfWidth = 3.2 m` per track centerline) and **rotated structure footprints (OBBs / polygons)**. Parallel broad-gauge tracks spaced `5.3 m` apart overlap (`3.2 + 3.2 > 5.3`), blocking vegetation inside the inter-track gap automatically.

| Vegetation Layer | Track Gravel Margin | Building / Platform Margin | Road / Mast / Signal Margin | Slope Limit (`normal.y`) |
| :--- | :--- | :--- | :--- | :--- |
| **Short grass** | `0.25 m` hard zero, fade to `1.15 m` | `0.20 m` hard zero, fade to `0.55 m` | `0.25 m` hard zero, fade to `0.70 m` | `>= 0.78` |
| **Tall grass / weeds** | `0.90 m` hard zero, fade to `2.20 m` | `0.45 m` hard zero, fade to `1.10 m` | `0.60 m` hard zero, fade to `1.30 m` | `>= 0.82` |
| **Shrubs / bushes** | `1.80 m + radius` | `0.85 m + radius` | `1.10 m + radius` | `>= 0.84` |
| **Trees (all 7 species)** | `2.00 m + deformedReach` | `1.50 m + deformedReach` | `1.40 m + deformedReach` | `>= 0.86` |

### 4.1 Clearance Rules & Species Reach (`src/engine/vegetation/clearanceConfig.ts`)

```ts
import { TREE_SPECIES_PRESETS, TreeSpeciesId } from './treeDeformShader';

export const CLEARANCE_DEFAULTS = {
  ballastHalfWidthM: 3.2,
  treeTrackMarginM: 2.0,
  treeBuildingMarginM: 1.5,
  treeObstacleMarginM: 1.4,
  shrubTrackMarginM: 1.8,
  shrubBuildingMarginM: 0.85,
  shrubObstacleMarginM: 1.1,
  grassTrackHardM: 0.25,
  grassTrackFadeM: 1.15,
  grassBuildingHardM: 0.2,
  grassBuildingFadeM: 0.55,
  grassObstacleHardM: 0.25,
  grassObstacleFadeM: 0.7,
  sdfMinM: -8.0,
  sdfMaxM: 24.0,
  maxGradeDeltaM: 2.6,
} as const;

export const SPECIES_BASE_CROWN_RADIUS_M: Record<TreeSpeciesId, number> = {
  pine: 3.3,
  neem: 5.2,
  sal_teak: 4.8,
  acacia: 4.7,
  eucalyptus: 3.4,
  palm: 4.3,
  bamboo: 2.4,
};

export function computeTreeDeformedReachM(
  species: TreeSpeciesId,
  instanceScale: number,
  windStrength = 0.28
): number {
  const base = SPECIES_BASE_CROWN_RADIUS_M[species];
  const p = TREE_SPECIES_PRESETS[species];
  const stretchPad = base * (p.uSunStretch ?? 0) * 1.25;
  const archPad =
    Math.sin(Math.min((p.uFrondArch ?? 0) * 1.35, 1.5)) * base * 0.45;
  const bendPad = p.uMaxBend ?? 0;
  const windPad = windStrength * (0.55 + (p.uWindFlutterAmp ?? 1.0) * 0.36);
  return (base + stretchPad + archPad + bendPad + windPad) * instanceScale;
}
```

### 4.2 Analytic Placement Guard & Fast Chunk SDF Baker (`src/engine/vegetation/clearanceGuard.ts`)

```ts
import * as THREE from 'three';
import {
  CLEARANCE_DEFAULTS,
  computeTreeDeformedReachM,
} from './clearanceConfig';
import { TreeSpeciesId } from './treeDeformShader';

export interface TrackSegment2D {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  ballastHalfWidth: number;
  isBridge?: boolean;
  isTunnel?: boolean;
}

export interface ExclusionOBB2D {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  axX: number;
  axZ: number;
  azX: number;
  azZ: number;
  kind: 'building' | 'platform' | 'yard' | 'road' | 'bridge';
}

export interface ExclusionPoly2D {
  points: Array<[number, number]>;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  kind: 'building' | 'platform' | 'yard' | 'road' | 'water';
}

export interface ExclusionCircle2D {
  cx: number;
  cz: number;
  radius: number;
  kind: 'ohe' | 'signal' | 'crossing' | 'cabinet' | 'tree';
}

export interface ChunkExclusionData {
  originX: number;
  originZ: number;
  sizeM: number;
  tracks: TrackSegment2D[];
  obbs: ExclusionOBB2D[];
  polys: ExclusionPoly2D[];
  circles: ExclusionCircle2D[];
}

export type VegetationKind = 'shortGrass' | 'tallGrass' | 'shrub' | 'tree';

function distToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  const t =
    lenSq > 1e-8
      ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq))
      : 0;
  const dx = px - (ax + vx * t);
  const dz = pz - (az + vz * t);
  return dx * dx + dz * dz;
}

export function signedDistOBB(
  px: number,
  pz: number,
  b: ExclusionOBB2D
): number {
  const rx = px - b.cx;
  const rz = pz - b.cz;
  const lx = rx * b.axX + rz * b.axZ;
  const lz = rx * b.azX + rz * b.azZ;
  const dx = Math.abs(lx) - b.halfW;
  const dz = Math.abs(lz) - b.halfD;
  return (
    Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) +
    Math.min(Math.max(dx, dz), 0)
  );
}

export function signedDistPoly(
  px: number,
  pz: number,
  poly: ExclusionPoly2D
): number {
  const pts = poly.points;
  const n = pts.length;
  let minSq = Infinity;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    const dSq = distToSegmentSq(px, pz, xi, zi, xj, zj);
    if (dSq < minSq) minSq = dSq;
    const hit =
      zi > pz !== zj > pz &&
      px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (hit) inside = !inside;
  }
  const dist = Math.sqrt(minSq);
  return inside ? -dist : dist;
}

export interface ClearanceQueryResult {
  allowed: boolean;
  trackDistM: number;
  structureDistM: number;
  obstacleDistM: number;
  density: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(edge1 - edge0, 1e-5)));
  return t * t * (3 - 2 * t);
}

export function checkPlacementClearance(
  data: ChunkExclusionData,
  px: number,
  pz: number,
  kind: VegetationKind,
  options: {
    species?: TreeSpeciesId;
    instanceScale?: number;
    shrubRadiusM?: number;
    windStrength?: number;
    terrainNormalY?: number;
  } = {}
): ClearanceQueryResult {
  const d = CLEARANCE_DEFAULTS;
  let minSlope = 0.78;
  let reqTrack = d.grassTrackHardM;
  let reqStruct = d.grassBuildingHardM;
  let reqObs = d.grassObstacleHardM;

  if (kind === 'tallGrass') {
    minSlope = 0.82;
    reqTrack = 0.9;
    reqStruct = 0.45;
    reqObs = 0.6;
  } else if (kind === 'shrub') {
    const r = options.shrubRadiusM ?? 1.1;
    minSlope = 0.84;
    reqTrack = d.shrubTrackMarginM + r;
    reqStruct = d.shrubBuildingMarginM + r;
    reqObs = d.shrubObstacleMarginM + r;
  } else if (kind === 'tree') {
    const reach = computeTreeDeformedReachM(
      options.species ?? 'neem',
      options.instanceScale ?? 1.0,
      options.windStrength ?? 0.28
    );
    minSlope = 0.86;
    reqTrack = d.treeTrackMarginM + reach;
    reqStruct = d.treeBuildingMarginM + reach;
    reqObs = d.treeObstacleMarginM + reach;
  }

  let trackDist = Infinity;
  let structDist = Infinity;
  let obsDist = Infinity;

  for (let i = 0; i < data.tracks.length; i++) {
    const s = data.tracks[i];
    const dist =
      Math.sqrt(distToSegmentSq(px, pz, s.ax, s.az, s.bx, s.bz)) -
      s.ballastHalfWidth;
    if (dist < trackDist) trackDist = dist;
  }

  for (let i = 0; i < data.obbs.length; i++) {
    const b = data.obbs[i];
    const dist = signedDistOBB(px, pz, b);
    if (b.kind === 'road') {
      if (dist < obsDist) obsDist = dist;
    } else {
      if (dist < structDist) structDist = dist;
    }
  }

  for (let i = 0; i < data.polys.length; i++) {
    const poly = data.polys[i];
    const pad = Math.max(reqStruct, reqObs) + 2;
    if (
      px < poly.minX - pad ||
      px > poly.maxX + pad ||
      pz < poly.minZ - pad ||
      pz > poly.maxZ + pad
    ) {
      continue;
    }
    const dist = signedDistPoly(px, pz, poly);
    if (poly.kind === 'road') {
      if (dist < obsDist) obsDist = dist;
    } else {
      if (dist < structDist) structDist = dist;
    }
  }

  for (let i = 0; i < data.circles.length; i++) {
    const c = data.circles[i];
    const dist = Math.hypot(px - c.cx, pz - c.cz) - c.radius;
    if (dist < obsDist) obsDist = dist;
  }

  const slopeOk =
    options.terrainNormalY === undefined || options.terrainNormalY >= minSlope;
  const allowed =
    slopeOk &&
    trackDist >= reqTrack &&
    structDist >= reqStruct &&
    obsDist >= reqObs;

  let density = 0;
  if (allowed) {
    density =
      smoothstep(d.grassTrackHardM, d.grassTrackFadeM, trackDist) *
      smoothstep(d.grassBuildingHardM, d.grassBuildingFadeM, structDist) *
      smoothstep(d.grassObstacleHardM, d.grassObstacleFadeM, obsDist);
  }

  return {
    allowed,
    trackDistM: trackDist,
    structureDistM: structDist,
    obstacleDistM: obsDist,
    density,
  };
}

export function extractOBBFromObject3D(
  obj: THREE.Object3D,
  kind: ExclusionOBB2D['kind']
): ExclusionOBB2D | null {
  obj.updateWorldMatrix(true, true);
  const localBox = new THREE.Box3();
  let found = false;
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        const rel = new THREE.Matrix4()
          .copy(obj.matrixWorld)
          .invert()
          .multiply(mesh.matrixWorld);
        const childBox = mesh.geometry.boundingBox.clone().applyMatrix4(rel);
        localBox.union(childBox);
        found = true;
      }
    }
  });
  if (!found || localBox.isEmpty()) return null;

  const size = localBox.getSize(new THREE.Vector3());
  const center = localBox.getCenter(new THREE.Vector3()).applyMatrix4(obj.matrixWorld);
  const colX = new THREE.Vector3().setFromMatrixColumn(obj.matrixWorld, 0);
  const colZ = new THREE.Vector3().setFromMatrixColumn(obj.matrixWorld, 2);
  const sx = Math.max(colX.length(), 1e-4);
  const sz = Math.max(colZ.length(), 1e-4);
  const axLen = Math.max(Math.hypot(colX.x, colX.z), 1e-4);
  const azLen = Math.max(Math.hypot(colZ.x, colZ.z), 1e-4);

  return {
    cx: center.x,
    cz: center.z,
    halfW: size.x * sx * 0.5,
    halfD: size.z * sz * 0.5,
    axX: colX.x / axLen,
    axZ: colX.z / axLen,
    azX: colZ.x / azLen,
    azZ: colZ.z / azLen,
    kind,
  };
}

export function bakeChunkClearanceMask(
  data: ChunkExclusionData,
  resolution = 512
): Uint8Array {
  const d = CLEARANCE_DEFAULTS;
  const count = resolution * resolution;
  const trackF = new Float32Array(count).fill(d.sdfMaxM);
  const structF = new Float32Array(count).fill(d.sdfMaxM);
  const obsF = new Float32Array(count).fill(d.sdfMaxM);

  const cellSize = data.sizeM / resolution;
  const toBounds = (minX: number, maxX: number, minZ: number, maxZ: number) => ({
    x0: Math.max(0, Math.floor((minX - d.sdfMaxM - data.originX) / cellSize)),
    x1: Math.min(resolution - 1, Math.ceil((maxX + d.sdfMaxM - data.originX) / cellSize)),
    z0: Math.max(0, Math.floor((minZ - d.sdfMaxM - data.originZ) / cellSize)),
    z1: Math.min(resolution - 1, Math.ceil((maxZ + d.sdfMaxM - data.originZ) / cellSize)),
  });

  for (const s of data.tracks) {
    const b = toBounds(
      Math.min(s.ax, s.bx) - s.ballastHalfWidth,
      Math.max(s.ax, s.bx) + s.ballastHalfWidth,
      Math.min(s.az, s.bz) - s.ballastHalfWidth,
      Math.max(s.az, s.bz) + s.ballastHalfWidth
    );
    for (let iz = b.z0; iz <= b.z1; iz++) {
      const wz = data.originZ + (iz + 0.5) * cellSize;
      const row = iz * resolution;
      for (let ix = b.x0; ix <= b.x1; ix++) {
        const wx = data.originX + (ix + 0.5) * cellSize;
        const dist =
          Math.sqrt(distToSegmentSq(wx, wz, s.ax, s.az, s.bx, s.bz)) -
          s.ballastHalfWidth;
        const idx = row + ix;
        if (dist < trackF[idx]) trackF[idx] = dist;
      }
    }
  }

  for (const obb of data.obbs) {
    const rad = Math.hypot(obb.halfW, obb.halfD);
    const target = obb.kind === 'road' ? obsF : structF;
    const b = toBounds(obb.cx - rad, obb.cx + rad, obb.cz - rad, obb.cz + rad);
    for (let iz = b.z0; iz <= b.z1; iz++) {
      const wz = data.originZ + (iz + 0.5) * cellSize;
      const row = iz * resolution;
      for (let ix = b.x0; ix <= b.x1; ix++) {
        const wx = data.originX + (ix + 0.5) * cellSize;
        const dist = signedDistOBB(wx, wz, obb);
        const idx = row + ix;
        if (dist < target[idx]) target[idx] = dist;
      }
    }
  }

  for (const poly of data.polys) {
    const target = poly.kind === 'road' ? obsF : structF;
    const b = toBounds(poly.minX, poly.maxX, poly.minZ, poly.maxZ);
    for (let iz = b.z0; iz <= b.z1; iz++) {
      const wz = data.originZ + (iz + 0.5) * cellSize;
      const row = iz * resolution;
      for (let ix = b.x0; ix <= b.x1; ix++) {
        const wx = data.originX + (ix + 0.5) * cellSize;
        const dist = signedDistPoly(wx, wz, poly);
        const idx = row + ix;
        if (dist < target[idx]) target[idx] = dist;
      }
    }
  }

  for (const c of data.circles) {
    const b = toBounds(c.cx - c.radius, c.cx + c.radius, c.cz - c.radius, c.cz + c.radius);
    for (let iz = b.z0; iz <= b.z1; iz++) {
      const wz = data.originZ + (iz + 0.5) * cellSize;
      const row = iz * resolution;
      for (let ix = b.x0; ix <= b.x1; ix++) {
        const wx = data.originX + (ix + 0.5) * cellSize;
        const dist = Math.hypot(wx - c.cx, wz - c.cz) - c.radius;
        const idx = row + ix;
        if (dist < obsF[idx]) obsF[idx] = dist;
      }
    }
  }

  const out = new Uint8Array(count * 4);
  const span = d.sdfMaxM - d.sdfMinM;
  const encode = (v: number) =>
    Math.max(0, Math.min(255, Math.round(((v - d.sdfMinM) / span) * 255)));

  for (let i = 0; i < count; i++) {
    const td = trackF[i];
    const sd = structF[i];
    const od = obsF[i];
    const grass =
      smoothstep(d.grassTrackHardM, d.grassTrackFadeM, td) *
      smoothstep(d.grassBuildingHardM, d.grassBuildingFadeM, sd) *
      smoothstep(d.grassObstacleHardM, d.grassObstacleFadeM, od);

    const o = i * 4;
    out[o] = encode(td);
    out[o + 1] = encode(sd);
    out[o + 2] = encode(od);
    out[o + 3] = Math.round(grass * 255);
  }
  return out;
}

export function createChunkClearanceTexture(
  pixels: Uint8Array,
  resolution = 512
): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    pixels,
    resolution,
    resolution,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
```

### 4.3 GPU Corridor Grass Guard (GLSL Snippet)

```glsl
uniform sampler2D uClearanceMask;
uniform vec2 uChunkOriginXZ;
uniform float uChunkSizeM;
uniform vec2 uOriginOffsetXZ;
uniform float uGrassIsTall; // 0.0 = short verge grass, 1.0 = tall corridor weeds

float brsDecodeSdf(float encoded) {
  return encoded * 32.0 - 8.0;
}

float sampleGrassClearance(vec2 instLocalXZ) {
  vec2 worldAbsXZ = instLocalXZ + uOriginOffsetXZ;
  vec2 uv = (worldAbsXZ - uChunkOriginXZ) / uChunkSizeM;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return 1.0;
  }

  vec4 mask = texture2D(uClearanceMask, uv);
  float trackDist = brsDecodeSdf(mask.r);
  float structDist = brsDecodeSdf(mask.g);
  float obsDist = brsDecodeSdf(mask.b);

  if (uGrassIsTall < 0.5) {
    return mask.a;
  }
  return smoothstep(0.90, 2.20, trackDist)
       * smoothstep(0.45, 1.10, structDist)
       * smoothstep(0.60, 1.30, obsDist);
}

// Inside grass vertex shader main():
float clearance = sampleGrassClearance(bladeRootWorldXZ);
if (clearance <= 0.01) {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  return;
}
localPos.y *= mix(0.28, 1.0, clearance);
localPos.xz *= mix(0.65, 1.0, clearance);
```

---

## 5. Phase 3: Corridor LOD Budget & Biome Mixing

Pre-warm all 4 tree shader programs during level load.

| Tier | Distance Band | Approx. Triangles / Tree | Shadow Caster | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `LOD0` | `0 m` to `~75 m` | `~2,800 to 6,000` | Bark + cutout foliage | Full 5-stage shader + wind flutter + translucency |
| `LOD1` | `~75 m` to `~220 m` | `~950 to 2,000` | Bark only or disabled beyond `140 m` | Reduced card subdivisions; identical attributes and hash seed |
| `LOD2` | `~220 m` to `~500 m` | `~240 to 480` | Disabled | Simplified crown shell; optional bend + sway only |
| `LOD3` | `> 500 m` | `~2 to 8` | Disabled | Multi-angle impostor billboard from `impostor_atlas.png` |

| Rail Corridor Biome | Suggested Species Mix |
| :--- | :--- |
| **Jharkhand / Chota Nagpur (Dumka, Dhanbad, Ranchi)** | `40% sal_teak`, `25% neem`, `15% bamboo`, `10% eucalyptus`, `10% palm` |
| **Gangetic Plains (UP, Bihar, Bengal)** | `35% neem`, `25% eucalyptus`, `15% bamboo`, `15% palm`, `10% acacia` |
| **Dry Scrub / Rajasthan / Deccan** | `65% acacia`, `25% neem`, `10% eucalyptus` |
| **Coastal / Konkan / South** | `55% palm`, `20% neem`, `15% bamboo`, `10% sal_teak` |
| **Himalayan Foothills / Hill Routes** | `75% pine`, `15% eucalyptus`, `10% bamboo` |

---

## 6. Phase 4: Complete Agent Prompt for Headless Blender

Copy and paste the entire section below to your coding agent.

> # Task: Build Multi-Species Procedural Tree Generator, Textures, Materials, Preview Shaders, Clearance Guard & glTF Exporter in Blender
>
> ## Environment & Execution
> - Platform: Windows
> - Blender binary: `F:\Blender\blender.exe`
> - Scripts: `./tools/blender/build_procedural_trees.py` and `./tools/blender/vegetation_clearance.py`
> - Output root: `./assets/trees/procedural_pack/`
> - CLI command pattern:
>   `F:\Blender\blender.exe --background --python ./tools/blender/build_procedural_trees.py -- --output ./assets/trees/procedural_pack --species all --variants 2 --seed 42 --render-previews`
>   (Also support comma-separated subsets like `--species pine,neem,palm` for fast iteration.)
> - Dependency rule: Use only Python stdlib, `bpy`, `bmesh`, `mathutils`, and `numpy` (bundled with Blender). Do not assume Pillow (`PIL`) or external packages.
> - Mandatory Blender version guards:
>   - Inspect `bpy.app.version` before using `material.blend_method` vs `material.surface_render_method` (Blender 4.2+).
>   - Guard all `Principled BSDF` socket lookups with `if name in bsdf.inputs`.
>   - Never call deprecated `mesh.use_auto_smooth` on Blender 4.1+; set polygon `use_smooth = True`.
>   - Inspect `bpy.ops.export_scene.gltf.get_rna_type().properties` before passing optional kwargs (`export_attributes`, `export_colors`, etc.) so exports work on Blender 3.6, 4.x, and 5.x.
>
> ## Output Layout
> ```text
> ./assets/trees/procedural_pack/
>   clearance_config.json
>   textures/
>     <species>/
>       bark_albedo.png        (1024x1024, sRGB, tileable; culm skin for bamboo)
>       bark_normal.png        (1024x1024, Non-Color, OpenGL tangent-space)
>       bark_roughness.png     (1024x1024, Non-Color)
>       foliage_albedo.png     (1024x1024, sRGB RGBA, 12-pass alpha edge-dilated)
>       foliage_normal.png     (1024x1024, Non-Color, OpenGL tangent-space)
>       foliage_roughness.png  (1024x1024, Non-Color)
>       impostor_atlas.png     (1024x1024, sRGB RGBA, 4x2 orthographic ring of var_01 LOD0)
>   models/
>     <species>_var_01_lod0.glb
>     <species>_var_01_lod1.glb
>     <species>_var_01_lod2.glb
>     <species>_var_02_lod0.glb ...
>   forest_species_preview.blend
>   previews/
>     preview_species_lineup.png
>     preview_bare_skeletons.png
>     preview_shader_off.png
>     preview_shader_on.png
>     preview_debug_branch_id.png
>     preview_debug_trunk_height.png
>     preview_clearance_guard.png
>   manifest.json
> ```
>
> Supported `<species>` keys: `pine`, `neem`, `sal_teak`, `acacia`, `eucalyptus`, `palm`, `bamboo`.
>
> ## Deliverable 1: Species-Specific Procedural Textures (`numpy` + `bpy.data.images`)
> Build reusable periodic noise/Sobel normal helpers plus a vectorized capsule/ellipse/leaf-blade drawing kit in `numpy`.
> **Mandatory mipmap halo fix on EVERY `foliage_albedo.png`:** run 12 iterations of 8-neighbor RGB dilation into pixels with `alpha < 0.1` while keeping `alpha = 0.0`.
>
> 1. **`pine` (Conifer):** Vertical scaly plates (`#241C16` fissures, `#5B4333` ridges, sparse olive lichen), roughness `0.78–0.96`. Foliage: woody shoot radiating dense upward-curving needles (`#1D2E1A` inner, `#2F4A27` mid, `#476234` tips), roughness `0.48–0.72`.
> 2. **`neem` (Broadleaf):** Broken vertical fissures (`#2B241E` to `#56483B`), roughness `0.80–0.95`. Foliage: pinnate compound leaf twigs with narrow curved lance leaflets (`#28421E` inner, `#3F682B` mid, `#5D8138` tips), roughness `0.46–0.68`.
> 3. **`sal_teak` (Hardwood Forest):** Furrowed grey-brown bark (`#342E28` to `#6B6052`), roughness `0.82–0.96`. Foliage: clusters of large broad glossy ovate leaves with subtle midrib/veins (`#243E1A` to `#4E6E2B` with subtle warm ochre tip tint), roughness `0.40–0.62`.
> 4. **`acacia` (Dry Umbrella Scrub):** Dark gnarled cracked bark (`#1F1915` to `#44362D`), roughness `0.84–0.97`. Foliage: lacy bipinnate micro-leaflets fanning along fine dark twigs (`#354422` to `#5B6B35`), roughness `0.52–0.74`.
> 5. **`eucalyptus` (Tall Pale Gum):** Smooth pale cream-grey trunk with peeling flaky patches (`#8E8B7F`, `#B7B09E`, `#685745`), roughness `0.62–0.88`. Foliage: hanging pendulous sickle-shaped narrow lance leaves (`#3A5449` to `#647D6E`), roughness `0.42–0.62`.
> 6. **`palm` (Coconut / Tall Palm):** Horizontal ringed leaf-scar bands (`#4B4239` rings, `#7C6D5E` bands), roughness `0.78–0.93`. Foliage: bilateral feather frond strip (`V = 0..1`) with thin drooping pinnae blades (`#2B481F` to `#567A30`), roughness `0.34–0.52`.
> 7. **`bamboo` (Multi-Culm Clump):** Glossy vertical segmented green stalks with periodic nodal rings (`#4F6E2A` internodes, `#8C894D` nodes, `#2E4118` crevices), roughness `0.30–0.48`. Foliage: narrow pointed lance-shaped bamboo leaf clusters (`#2D4F20` to `#5D8233`), roughness `0.42–0.62`.
>
> ## Deliverable 2: Parametric Multi-Species Geometry (`bmesh`)
> For each species build 2 seeded variants (`var_01`, `var_02`) grounded cleanly at `z = 0.0`, split strictly into 2 material slots: Slot 0 `Mat_<species>_Bark` (opaque), Slot 1 `Mat_<species>_Foliage` (alpha-cutout).
>
> - **`pine` (`16–21 m`, `LOD0 ~4,800 tris`)**: Tapered trunk + apex cone; bottom `18–25%` bare stubs; ascending radial whorls of gently drooping curved branches with V-folded (`~20 deg`) arched frond cards.
> - **`neem` (`11–15 m`, `LOD0 ~4,200 tris`)**: Stout trunk splitting at `30–38%` into 3–4 main scaffold forks (`branchId = 0`), plus 18–28 secondary boughs (`branchId = 1..N`) with billowing crossed/arched cards.
> - **`sal_teak` (`15–20 m`, `LOD0 ~4,000 tris`)**: Tall clear bole up to `45%` height, 3–5 upward scaffold limbs (`branchId = 0`), 16–26 secondary canopy limbs (`branchId = 1..N`).
> - **`acacia` (`7–10 m`, `LOD0 ~3,200 tris`)**: Crooked leaning trunk splitting early into wide V-forks (`branchId = 0`); 20–30 spreading outer boughs (`branchId = 1..N`) capped with flattened horizontal V-bent frond sheets forming an umbrella crown.
> - **`eucalyptus` (`18–24 m`, `LOD0 ~3,400 tris`)**: Long pale sinuous trunk clear to `50–60%` height (`branchId = 0`); 18–28 ascending slender branches (`branchId = 1..N`) draped in hanging lance-leaf curtain cards.
> - **`palm` (`12–18 m`, `LOD0 ~2,800 tris`)**: Ringed tapering curved trunk (`branchId = 0`) + small coconut cluster spheres at crownshaft (`z = 0.88–1.0 * H`) + 16–22 radiating V-folded feather fronds (`branchId = 1..N`, 6–8 length segments at `LOD0`).
> - **`bamboo` (`9–14 m`, `LOD0 ~3,000 tris`)**: Small root mound cap (`branchId = 0`) + 9–14 clustered vertical-to-flaring segmented culms (`branchId = 1..N`, `0.6–1.1 m` radius clump) with leaf spray cards on upper `55%` inheriting the parent culm's `branchId`, `pivot`, `bdir`, and height `branchT`.
>
> LOD generation per variant:
> - `LOD1` (`~28–35%` tris of `LOD0`): fewer radial/length segments, merged leaf cards.
> - `LOD2` (`~6–10%` tris of `LOD0`): low-poly trunk + cross-angled crown shell cards / 8 simplified palm fronds / 6 simplified bamboo culms carrying identical attributes.
>
> ## Deliverable 3: Unified Per-Vertex Attribute Baking (glTF Y-Up Pre-Conversion)
> Bake three `POINT`-domain `FLOAT_VECTOR` attributes onto every mesh (`LOD0`, `LOD1`, `LOD2`) before export. Convert Blender Z-up vectors `(x, y, z)` to glTF/Three.js Y-up **`(x, z, -y)`**.
> - `_TREE_PIVOT`: attachment socket in glTF Y-up `(px, pz, -py)`. For trunk/fork vertices (`branchId == 0`), store `(0.0, vz, 0.0)`. For `bamboo` culms (`branchId >= 1`), store exact ground base `(cx, 0.0, -cy)`.
> - `_TREE_META`: `(branchId, trunkHeight, branchT)`. `branchId == 0` -> `(0.0, clamp(vz / treeHeight, 0, 1), 0.0)`. Regular limbs & palm fronds -> `(float(k), clamp(pivot_z / treeHeight, 0, 1), clamp(dist_from_pivot / limb_length, 0, 1))`. `bamboo` culms & leaf sprays -> `(float(k), 0.0, clamp(vz / culmHeight, 0, 1))`.
> - `_TREE_BDIR`: unit limb/frond/radial-culm direction in glTF Y-up `(dx, dz, -dy)`. Trunk vertices store `(0.0, 1.0, 0.0)`.
>
> Never pack attributes into `BYTE_COLOR` or UV channels. Keep deformation modifiers unapplied during `.glb` export.
>
> ## Deliverable 4: Materials, Debug Shader & Geometry Nodes Parity Preview
> 1. Clean export PBR materials (`Mat_<species>_Bark` opaque, `Mat_<species>_Foliage` alpha clip `0.45`, double-sided).
> 2. `NG_TreeDebugColor`: temporary preview-only node group switching `0=Lit`, `1=BranchId rainbow`, `2=TrunkHeight blue->yellow`, `3=BranchT green->red`.
> 3. `GN_TreeDeformPreview`: Geometry Nodes modifier replicating the Three.js GLSL shader verbatim (reading `_TREE_PIVOT`, `_TREE_META`, `_TREE_BDIR`, converting `(x, y, z) -> (x, -z, y)`, hashing `floor(loc.xy * 16.0)`, applying Turn -> Droop+Arch -> Sun Stretch -> Prune -> Bend). Mute/remove modifier before exporting base `.glb` files.
>
> ## Deliverable 5: Impostors, Previews & Strict Binary Validation
> 1. Render `textures/<species>/impostor_atlas.png` (`1024x1024` RGBA, 4x2 orthographic ring of `<species>_var_01_lod0`).
> 2. Render headless EEVEE (CPU Cycles fallback) proof sheets into `previews/`: `preview_species_lineup.png`, `preview_bare_skeletons.png`, `preview_shader_off.png`, `preview_shader_on.png`, `preview_debug_branch_id.png`, `preview_debug_trunk_height.png`.
> 3. Parse every `.glb` binary JSON chunk and write `manifest.json` storing per-species `recommended_uniforms`, `height_m`, `textures`, `triangle_counts`, `grounding_ok` (`abs(min_y) < 0.05`), `material_count == 2`, and assertions verifying `_TREE_PIVOT`, `_TREE_META`, `_TREE_BDIR` are `VEC3 FLOAT` (`componentType == 5126`) with non-zero variance. Exit non-zero on failure.
>
> ## Deliverable 6: Shared Vegetation Clearance Guard (`clearance_config.json` + Scatter Helper)
> - Emit `./assets/trees/procedural_pack/clearance_config.json` with `ballast_half_width_m: 3.2`, `track_spacing_bg_m: 5.3`, all margins matching `CLEARANCE_DEFAULTS`, `species_base_crown_radius_m`, and precomputed `species_max_deformed_reach_m` at `scale = 1.0` and `scale = 1.18`.
> - Add `./tools/blender/vegetation_clearance.py` with pure Python/`mathutils` functions: `dist_to_track_gravel`, `signed_dist_obb`, `signed_dist_poly`, `can_place_tree`, and `filter_blender_scatter_points`.
> - Populate a mock 2-track `5.3 m` corridor + 45°-rotated building box inside `forest_species_preview.blend`, assert inter-track midpoint is blocked, assert `palm (1.18x)` at `4.0 m` from track center is blocked while `shortGrass` passes, assert rotated OBB signed distance sign, and render `previews/preview_clearance_guard.png` (top-down orthographic proof).

---

## 7. Final Verification Checklist

1. **Attribute sanity:** Confirm `geo.getAttribute('_tree_pivot').count === geo.getAttribute('position').count`, `itemSize === 3`, and `Float32Array` backing.
2. **Debug view parity:** Set `uDebugMode.value = 1` (`branchId`) and `2` (`trunkHeight`) across `pine`, `neem`, `palm`, and `bamboo`. Main forks share brown trunk color (`branchId = 0`); secondary limbs/fronds/culms show solid distinct ID colors.
3. **6.25 cm shift test:** Shift one tree `0.07 m` along X to trigger a new layout; shift `0.01 m` within the same cell and confirm it stays identical.
4. **Whole-culm bamboo pruning:** Set `uPruneBottom = uPruneTop = 0.5` on `bamboo` and verify entire culms vanish cleanly with zero half-culms or floating leaf sprays.
5. **Inter-track gap & rotated building test:** Verify the midpoint of two parallel tracks `5.3 m` apart rejects trees, shrubs, and grass (`trackDistM ≈ -0.55 m`), and confirm the grass SDF cutout aligns tightly to a `45°` rotated station and platform.
6. **Shader program budget & origin rebase:** Confirm only **4 total tree shader programs** compile with all 7 species rendered simultaneously, and verify updating `uOriginOffsetXZ` keeps grass cutouts and tree seeds locked to tracks and buildings.