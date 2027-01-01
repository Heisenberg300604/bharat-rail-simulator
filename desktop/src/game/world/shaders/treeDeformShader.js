// Multi-species procedural GPU tree deformation shader (Three.js WebGL2).
// Compiles all 7 species into 4 shared shader programs:
//   brs-tree-lit-v2-bark, brs-tree-lit-v2-fol, brs-tree-depth-v2-sol, brs-tree-depth-v2-cut
// Deterministic 6.25 cm (1/16 m) world cell hash drives 5-stage deformation:
//   Turn -> Droop/Arch -> Sun Stretch -> Prune -> Bend
import * as THREE from 'three';

export const TREE_SPECIES_PRESETS = {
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

export function createTreeDeformUniforms(species, overrides = {}) {
  const base = {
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
    uWindStrength: { value: 0.24 },
    uWindFlutterAmp: { value: 1.0 },
    uWindDirXZ: { value: new THREE.Vector2(0.85, 0.52).normalize() },
    uTranslucency: { value: 0.28 },
    uTintA: { value: new THREE.Color('#ffffff') },
    uTintB: { value: new THREE.Color('#ffffff') },
    uColorVarStrength: { value: 0.0 },
    uDebugMode: { value: 0 },
  };

  const merged = { ...(TREE_SPECIES_PRESETS[species] ?? TREE_SPECIES_PRESETS.neem), ...overrides };
  for (const key of Object.keys(merged)) {
    const val = merged[key];
    if (val === undefined || !base[key]) continue;
    const slot = base[key].value;
    if (slot instanceof THREE.Color && val instanceof THREE.Color) slot.copy(val);
    else if (slot instanceof THREE.Vector2 && val instanceof THREE.Vector2) slot.copy(val);
    else if (slot instanceof THREE.Vector3 && val instanceof THREE.Vector3) slot.copy(val);
    else base[key].value = val;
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
uniform int uSeedSalt;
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
  uint treeSeed = treeHashCell(cell, uint(uSeedSalt));

  #ifndef TREE_DEPTH_PASS
    vTreeDebugMeta = vec3(branchId, h, branchT);
    vTreeAO = mix(0.52, 1.0, max(h, branchT * 0.55)) * mix(0.68, 1.0, branchT);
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

    // 3. Stretch toward sun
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

export function bindTreeAttributes(geo) {
  const remap = (target, candidates) => {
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

export function padTreeCullBounds(geo, uniforms) {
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

export function patchTreeLitMaterial(mat, uniforms, isFoliage) {
  if (isFoliage) {
    mat.alphaTest = 0.45;
    mat.transparent = false;
    mat.side = THREE.DoubleSide;
    mat.depthWrite = true;
  }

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
        `,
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
        `,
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
        `,
      );

    if (isFoliage) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        if (uDebugMode < 0.5) {
          vec3 toCamView = normalize(vViewPosition);
          vec3 sunView = normalize((viewMatrix * vec4(uSunDirWorld, 0.0)).xyz);
          float backLight = pow(clamp(dot(toCamView, -sunView), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * backLight * uTranslucency;
        }
        `,
      );
    }
  };
  mat.needsUpdate = true;
}

export function createTreeDepthMaterial(uniforms, foliageMap) {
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
        `,
      );
  };
  return depthMat;
}
