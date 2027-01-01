// The ground: a corridor of terrain swept along the line (route coordinates
// s × lat, see world/terrain.js), a big far plane beyond it, and water (sea,
// rivers). Cells are generated off-thread by worldGenClient and streamed around
// the camera with a per-frame GPU upload budget and LRU geometry disposal.
// Normals come from the whole grid, so cells never show seams.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ROUTE } from '../../config/gameConfig.js';
import { terrain, CORRIDOR } from '../../world/terrain.js';
import { biomeFor } from '../../world/biomes.js';
import { makeNoiseTexture, makeTerrainPbrMaps } from '../../world/textures.js';
import { onEnvironmentChange } from '../../world/environment.js';
import { mainLine } from '../../world/trackLayout.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { CELL_ROWS } from '../../world/terrainGen.js';
import { createWorldStreamer, GeometryPool } from '../../world/worldStreamer.js';
import { createFractalNoiseLut } from '../../world/shaders/fractalLut.js';

/** Water surfaces: the sea (one big plane) and a strip for every river under a bridge. */
function buildWater(bounds) {
  const out = [];
  const T = terrain;
  if (T.sea) {
    const g = new THREE.PlaneGeometry(bounds.size, bounds.size, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate((bounds.minX + bounds.maxX) / 2, T.sea.level, (bounds.minZ + bounds.maxZ) / 2);
    out.push(g);
  }
  const p = {};
  for (const b of ROUTE.bridges) {
    if (!b.river || (T.sea && Math.abs(b.river.level - T.sea.level) < 0.5)) continue;
    mainLine.sample((b.from + b.to) / 2, p);
    const g = new THREE.PlaneGeometry(b.to - b.from + 220, CORRIDOR * 2, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.rotateY(-p.heading);
    g.translate(p.x, b.river.level, p.z);
    out.push(g);
  }
  return out;
}

/** Wrap typed-array output of terrainGen into BufferGeometry (reusing pooled geometry when available). */
function wrapGeometry(a, pool = null, sig = null) {
  let g = pool && sig ? pool.acquire(sig) : null;
  if (g) {
    const posAttr = g.getAttribute('position');
    const normAttr = g.getAttribute('normal');
    const uvAttr = g.getAttribute('uv');
    const idxAttr = g.getIndex();
    const colAttr = a.color ? g.getAttribute('color') : null;
    if (
      posAttr && posAttr.array.length >= a.position.length &&
      normAttr && normAttr.array.length >= a.normal.length &&
      uvAttr && uvAttr.array.length >= a.uv.length &&
      idxAttr && idxAttr.array.length >= a.index.length &&
      (!a.color || (colAttr && colAttr.array.length >= a.color.length))
    ) {
      posAttr.array.set(a.position);
      posAttr.needsUpdate = true;
      normAttr.array.set(a.normal);
      normAttr.needsUpdate = true;
      uvAttr.array.set(a.uv);
      uvAttr.needsUpdate = true;
      if (a.color && colAttr) {
        colAttr.array.set(a.color);
        colAttr.needsUpdate = true;
      }
      idxAttr.array.set(a.index);
      idxAttr.needsUpdate = true;
      g.setDrawRange(0, a.index.length);
      g.computeBoundingSphere();
      return g;
    }
    g.dispose();
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3));
  if (a.color) g.setAttribute('color', new THREE.BufferAttribute(a.color, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  g.computeBoundingSphere();
  return g;
}

function applyFarRepeat(farMat, size) {
  if (!farMat || !(size > 0)) return;
  const rep = size / 24;
  for (const tex of [farMat.map, farMat.bumpMap, farMat.roughnessMap]) {
    if (tex) {
      tex.repeat.set(rep, rep);
      tex.needsUpdate = true;
    }
  }
}

/** Water: MeshStandardMaterial keeping native shadows/CSM/fog/logdepthbuf, with custom ocean optics. */
const waterTime = { value: 0 };
const waterEnvUniforms = {
  uSunDir: { value: new THREE.Vector3(0.55, 0.78, 0.3).normalize() },
  uSunColor: { value: new THREE.Color('#fff0d4') },
  uHorizon: { value: new THREE.Color('#d9dccf') },
  uZenith: { value: new THREE.Color('#6a9bd0') },
  uRain: { value: 0 },
  uNight: { value: 0 },
  uSunVis: { value: 1 },
};

function syncWaterEnv(env) {
  waterEnvUniforms.uSunDir.value.copy(env.sunDir);
  waterEnvUniforms.uSunColor.value.copy(env.sunColor);
  waterEnvUniforms.uHorizon.value.copy(env.horizon);
  waterEnvUniforms.uZenith.value.copy(env.zenith);
  waterEnvUniforms.uRain.value = env.rain ?? 0;
  waterEnvUniforms.uNight.value = env.night ?? 0;
  waterEnvUniforms.uSunVis.value = env.sunVisible ?? 1;
}

/**
 * Water: MeshStandardMaterial patched via onBeforeCompile so bridge/train shadows, CSM,
 * reversed/logarithmic depth and fog stay intact, while the surface renders deep/shallow
 * marine tint, directional multi-octave wave normals, distance-faded ripples, balanced Fresnel
 * reflecting the mid/upper sky (so morning haze doesn't turn the sea flat beige), crisp sun
 * glitter and restrained whitecap foam.
 */
function makeWaterMaterial(color, rich = false) {
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.22,
    metalness: 0.0,
    transparent: false,
    envMapIntensity: 0.15,
  });
  m.customProgramCacheKey = () => (rich ? 'brs-water-v2-rich' : 'brs-water-v2');
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = waterTime;
    Object.assign(sh.uniforms, waterEnvUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    const detailOctaves = rich
      ? `
          slope += wGrad(p2 * 0.42 + vec2(-t * 0.28, t * 0.21)) * (0.042 * dNear);
          slope += wGrad(p3 * 0.92 + vec2(t * 0.34, -t * 0.26)) * (0.032 * dNear);
          slope += wGrad(p4 * 1.95 + vec2(-t * 0.42, -t * 0.31)) * (0.022 * dClose);
          slope += wGrad(p5 * 3.80 + vec2(t * 0.55, t * 0.39)) * (0.015 * dClose);`
      : `
          slope += wGrad(p2 * 0.42 + vec2(-t * 0.28, t * 0.21)) * (0.034 * dNear);`;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uHorizon;
        uniform vec3 uZenith;
        uniform float uRain;
        uniform float uNight;
        uniform float uSunVis;
        varying vec3 vWPos;

        float wHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        // Smooth quintic value noise returning (value, d/dx, d/dy) — zero parallel sine banding.
        vec3 wNoised(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
          float a = wHash(i);
          float b = wHash(i + vec2(1.0, 0.0));
          float c = wHash(i + vec2(0.0, 1.0));
          float d = wHash(i + vec2(1.0, 1.0));
          float k0 = a;
          float k1 = b - a;
          float k2 = c - a;
          float k3 = a - b - c + d;
          return vec3(
            k0 + k1 * u.x + k2 * u.y + k3 * u.x * u.y,
            du.x * (k1 + k3 * u.y),
            du.y * (k2 + k3 * u.x)
          );
        }
        vec2 wGrad(vec2 p) {
          return wNoised(p).yz;
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float wDist = length(cameraPosition - vWPos);
        float dFar = 1.0 - smoothstep(220.0, 1900.0, wDist);
        float dNear = 1.0 - smoothstep(70.0, 680.0, wDist);
        float dClose = 1.0 - smoothstep(20.0, 210.0, wDist);
        float t = uTime;
        float chop = 1.0 + uRain * 0.5;
        vec2 q = vWPos.xz;

        // Domain-warped, non-orthogonal rotated coordinate frames break up any tiling or stripes.
        const mat2 r1 = mat2(0.80, -0.60, 0.60, 0.80);
        const mat2 r2 = mat2(-0.54, 0.84, -0.84, -0.54);
        const mat2 r3 = mat2(0.92, 0.39, -0.39, 0.92);
        vec2 warp = vec2(
          wNoised(q * 0.028 + vec2(t * 0.06, -t * 0.04)).x,
          wNoised(r1 * q * 0.031 + vec2(-t * 0.05, t * 0.07)).x
        ) - 0.5;
        vec2 qw = q + warp * 14.0;

        vec2 p1 = r1 * qw;
        vec2 p2 = r2 * qw;
        vec2 p3 = r3 * q;
        vec2 p4 = r1 * (r3 * q);
        vec2 p5 = r2 * (r1 * q);

        // Layered organic ocean swells & cross-chop (no repeating linear bands).
        vec2 slope = vec2(0.0);
        vec3 sBroad = wNoised(p1 * 0.055 + vec2(t * 0.14, t * 0.08));
        slope += sBroad.yz * 0.085;
        slope += wGrad(p2 * 0.115 + vec2(-t * 0.18, t * 0.11)) * (0.072 * (0.45 + 0.55 * dFar));
        slope += wGrad(p3 * 0.23 + vec2(t * 0.22, -t * 0.17)) * (0.056 * (0.35 + 0.65 * dFar));${detailOctaves}
        // Subtle directional swell lift rotated back consistently into world XZ.
        slope = r1 * (slope * vec2(1.18, 0.86));

        if (uRain > 0.05 && dClose > 0.01) {
          vec2 cell = floor(q * 0.85);
          vec2 local = fract(q * 0.85) - 0.5;
          float phase = fract(t * 1.4 + wHash(cell) * 7.3);
          float r = length(local);
          float ring = sin((r - phase * 0.48) * 52.0) * exp(-abs(r - phase * 0.48) * 18.0) * (1.0 - phase);
          slope += normalize(local + 1e-4) * ring * 0.13 * uRain * dClose;
        }

        // Broad patch variation for realistic deeper currents vs lighter turquoise shallows.
        float swellN = sBroad.x;
        float patchN = wNoised(q * 0.0065 + vec2(-t * 0.015, t * 0.012)).x * 0.65 + wNoised(r2 * q * 0.014).x * 0.35;
        // Calm-to-moderate wind modulation across patches so glassy streaks appear naturally.
        float calmMask = 0.62 + 0.72 * smoothstep(0.25, 0.82, wNoised(r2 * q * 0.011 + vec2(t * 0.025, 0.0)).x);
        slope *= calmMask * chop * mix(0.65, 1.0, dFar);
        vec3 wNorm = normalize(vec3(-slope.x, 1.0, -slope.y));
        normal = normalize((viewMatrix * vec4(wNorm, 0.0)).xyz);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          vec3 V = normalize(cameraPosition - vWPos);
          vec3 N = wNorm;
          vec3 L = normalize(uSunDir);
          vec3 R = reflect(-V, N);
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          float slopeMag = length(slope);

          // Richer deep marine sapphire-teal vs natural coastal turquoise (restrained saturation).
          vec3 baseCol = diffuseColor.rgb;
          vec3 deepCol = mix(baseCol * vec3(0.16, 0.34, 0.54), vec3(0.012, 0.048, 0.095), 0.52);
          vec3 shallowCol = mix(baseCol * vec3(0.62, 0.96, 1.02), vec3(0.045, 0.23, 0.29), 0.42);
          vec3 bodyCol = mix(deepCol, shallowCol, clamp(0.15 + 0.62 * patchN + 0.16 * swellN, 0.0, 1.0));
          bodyCol *= mix(1.0, 0.68, uRain * 0.85);

          // Subtle subsurface scattering on sunlit wave faces (no bright neon bands).
          float backLit = pow(max(dot(V, -L + N * 0.5), 1e-4), 3.2);
          float crest = smoothstep(0.08, 0.24, slopeMag);
          float dayLit = (1.0 - uNight * 0.85) * (0.35 + 0.65 * uSunVis);
          vec3 sssCol = shallowCol * uSunColor * (backLit * 0.30 + crest * 0.08) * dayLit;

          // Smooth sky reflection biased gently upward so grazing sea stays rich coastal blue.
          float rUp = clamp(R.y * 1.65 + 0.18 + (1.0 - ndv) * 0.16, 0.0, 1.0);
          vec3 skyTint = mix(uHorizon, uZenith, smoothstep(0.0, 0.58, rUp));
          skyTint = mix(skyTint, skyTint * vec3(0.70, 0.86, 1.08), (1.0 - uNight) * (1.0 - uRain * 0.5) * 0.62);

          // Balanced Fresnel so ocean shows crisp reflections without washing into flat beige/white.
          float fres = 0.04 + 0.50 * pow(max(1.0 - ndv, 1e-4), 4.0);
          fres *= mix(1.0, 0.82, uRain * 0.5);

          // Crisp shimmering sun/moon glitter across organic micro-facets.
          vec3 H = normalize(L + V);
          float ndh = max(dot(N, H), 1e-4);
          float sunMask = smoothstep(-0.04, 0.06, L.y) * (0.18 + 0.82 * uSunVis);
          float glint = (pow(ndh, 520.0) * 3.2 + pow(ndh, 64.0) * 0.16) * sunMask;
          vec3 specCol = uSunColor * glint * mix(1.0, 0.45, uNight);

          // Preserve bridge/train shadow reception on the water surface.
          float litLuma = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.299, 0.587, 0.114));
          float shad = clamp(mix(0.58, 1.06, litLuma * 1.35), 0.52, 1.06);
          float nightScale = mix(1.0, 0.14, uNight);

          // Very delicate organic seafoam flecks (zero repeating stripes).
          float f1 = wNoised(p3 * 0.45 + vec2(t * 0.24, -t * 0.16)).x;
          float f2 = wNoised(p4 * 1.6 - vec2(t * 0.31, t * 0.19)).x;
          float foam = smoothstep(0.145, 0.24, slopeMag) * smoothstep(0.56, 0.86, f1 * 0.6 + f2 * 0.4) * (0.28 + 0.35 * uRain) * dFar;
          vec3 foamCol = mix(vec3(0.84, 0.90, 0.94), uSunColor * 0.9, 0.18) * nightScale;

          vec3 waterCol = mix(bodyCol * (0.46 + 0.54 * shad) * nightScale + sssCol, skyTint, fres);
          waterCol += specCol * (0.35 + 0.65 * fres) * (0.45 + 0.55 * shad);
          waterCol = mix(waterCol, foamCol, clamp(foam, 0.0, 0.34));

          reflectedLight.directDiffuse = waterCol;
          reflectedLight.indirectDiffuse = vec3(0.0);
          reflectedLight.directSpecular = vec3(0.0);
          reflectedLight.indirectSpecular = vec3(0.0);
        }`,
      )
      .replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
          // Per-pixel radial fog distance: water planes are 1x1 quads spanning kilometres, so
          // vertex-interpolated vFogDepth collapses the whole sea into solid fog color.
          float wFogDepth = length(cameraPosition - vWPos);
          #ifdef FOG_EXP2
            float fogFactor = 1.0 - exp( - fogDensity * fogDensity * wFogDepth * wFogDepth );
          #else
            float fogFactor = smoothstep( fogNear, fogFar, wFogDepth );
          #endif
          gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
        #endif`,
      );
  };
  return m;
}

/**
 * Patch ground / far terrain materials (Medium+) with two-scale UV blending
 * (detail + macro tiling) and world-normal slope rock/cut blending.
 * Chains any existing onBeforeCompile / customProgramCacheKey (e.g. wet sheen)
 * and keeps all logdepthbuf and fog chunks intact.
 */
function patchTerrainMaterial(mat, { isFar, rockColor, cutColor, fractalLut }) {
  const hasCompile = Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile');
  const prevCompile = mat.onBeforeCompile;
  const hasKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey');
  const prevKey = mat.customProgramCacheKey;
  const tag = isFar ? 'terrain-far-2s-lut' : 'terrain-near-2s-lut';
  mat.customProgramCacheKey = () => (hasKey ? `${prevKey.call(mat)}|${tag}` : tag);
  mat.onBeforeCompile = (shader, renderer) => {
    if (hasCompile) prevCompile.call(mat, shader, renderer);
    shader.uniforms.uRockColor = { value: rockColor };
    shader.uniforms.uCutColor = { value: cutColor };
    shader.uniforms.uFractalLut = { value: fractalLut };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vGroundPos;
        varying vec3 vGroundNorm;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vGroundNorm = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uRockColor;
        uniform vec3 uCutColor;
        uniform sampler2D uFractalLut;
        varying vec3 vGroundPos;
        varying vec3 vGroundNorm;`,
      )
      .replace(
        '#include <map_fragment>',
        `float gLuma = 0.7;
        #ifdef USE_MAP
          vec4 gLut = texture2D( uFractalLut, vGroundPos.xz * 0.0045 );
          vec2 gMacroUv = (mat2(0.8, -0.6, 0.6, 0.8) * vMapUv) * 0.17 + vec2(0.37, 0.71) + gLut.rg * 0.12;
          vec4 gDetail = texture2D( map, vMapUv * 1.45 );
          vec4 gMacro = texture2D( map, gMacroUv );
          vec4 sampledDiffuseColor = mix( gMacro, gDetail, 0.58 );
          float gPatch = mix(0.84, 1.12, gLut.r * 0.65 + gLut.b * 0.35);
          sampledDiffuseColor.rgb *= gPatch;
          gLuma = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          #ifdef DECODE_VIDEO_TEXTURE
            sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
          #endif
          diffuseColor *= sampledDiffuseColor;
        #endif`,
      );
    if (!isFar) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 wn = normalize(vGroundNorm);
          float slope = smoothstep(0.88, 0.56, wn.y);
          if (slope > 0.001) {
            float strata = 0.88 + 0.24 * sin(vGroundPos.y * 2.7 + sin(vGroundPos.x * 0.25 + vGroundPos.z * 0.25) * 1.4);
            vec3 rockCol = mix(uCutColor, uRockColor, smoothstep(0.55, 0.85, wn.y)) * strata;
            rockCol *= diffuse * (0.55 + 0.65 * gLuma);
            diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, slope * 0.68);
          }
        }`,
      );
    }
  };
  return mat;
}

const CULL_HZ = 6;

function streamingConfig(quality) {
  const far = quality.cameraFar;
  return {
    backMargin: Math.max(600, Math.min(1000, Math.round(far * 0.45))),
    aheadMargin: far + Math.min(500, Math.max(250, Math.round(far * 0.2))),
    lruCells: quality.lruCells ?? 12,
    uploadBudget: quality.cheapMaterials ? 1 : 2,
  };
}

export default function Terrain() {
  const quality = useQuality();
  const cheap = cheapFor(quality); // Low/Ultra Low: Lambert ground (litMaterial.js)
  const rich = !!quality.pbr; // water wave octaves + ground PBR maps
  const wet = !!quality.wetSheen;
  const detailBlend = wet || !cheap; // Medium+: two-scale ground + slope rock blend

  const colors = useMemo(() => {
    const bg = biomeFor(ROUTE).ground;
    return {
      farColor: new THREE.Color(bg.far),
      rockColor: new THREE.Color(bg.rock),
      cutColor: new THREE.Color(bg.cut),
      waterColor: biomeFor(ROUTE).water,
    };
  }, []);

  const boundsSizeRef = useRef(0);
  const fractalLut = useMemo(() => createFractalNoiseLut(256), []);
  useEffect(() => () => fractalLut.dispose(), [fractalLut]);

  const mats = useMemo(() => {
    const tex = makeNoiseTexture({ base: '#d9d9d0', speckles: ['#bfc4a6', '#e8e2c9', '#a9b38a', '#cfc7a3', '#9aa37c'], density: 2.5, seed: 11 });
    tex.repeat.set(1, 1);
    const farTex = tex.clone();
    const farRep = boundsSizeRef.current > 0 ? boundsSizeRef.current / 24 : 1;
    farTex.repeat.set(farRep, farRep);
    farTex.needsUpdate = true;
    const pbrMaps = rich && !cheap ? makeTerrainPbrMaps() : null;
    let farBump = null;
    let farRough = null;
    if (pbrMaps) {
      farBump = pbrMaps.bumpMap.clone();
      farBump.repeat.set(farRep, farRep);
      farBump.needsUpdate = true;
      farRough = pbrMaps.roughnessMap.clone();
      farRough.repeat.set(farRep, farRep);
      farRough.needsUpdate = true;
    }
    const ground = litMaterial(
      {
        map: tex,
        ...(pbrMaps ? { bumpMap: pbrMaps.bumpMap, bumpScale: 0.06, roughnessMap: pbrMaps.roughnessMap } : {}),
        vertexColors: true,
        roughness: 1,
      },
      cheap,
      { pbr: rich, wet },
    );
    const far = litMaterial(
      {
        map: farTex,
        ...(farBump ? { bumpMap: farBump, bumpScale: 0.06, roughnessMap: farRough } : {}),
        color: colors.farColor,
        roughness: 1,
      },
      cheap,
      { pbr: rich, wet },
    );
    if (detailBlend) {
      patchTerrainMaterial(ground, { isFar: false, rockColor: colors.rockColor, cutColor: colors.cutColor, fractalLut });
      patchTerrainMaterial(far, { isFar: true, rockColor: colors.rockColor, cutColor: colors.cutColor, fractalLut });
    }
    return {
      ground,
      far,
      water: makeWaterMaterial(colors.waterColor, rich), // stays Standard: its look is specular
    };
  }, [colors, cheap, rich, wet, detailBlend, fractalLut]);

  const matsRef = useRef(mats);
  matsRef.current = mats;
  const qualityRef = useRef(quality);
  qualityRef.current = quality;

  const cellsGroupRef = useRef(null);
  const farGroupRef = useRef(null);
  const stateRef = useRef({ streamer: null, farMesh: null, farGeo: null, waterMeshes: [], waterGeos: [] });

  // CSM wrapping + update existing resident meshes when materials rebuild on preset change.
  useEffect(() => {
    if (quality.shadowMode === 'csm') {
      sceneRefs.setupCsmMaterial?.(mats.ground);
      sceneRefs.setupCsmMaterial?.(mats.far);
      sceneRefs.setupCsmMaterial?.(mats.water);
    }
    const cg = cellsGroupRef.current;
    if (cg) {
      for (const m of cg.children) m.material = mats.ground;
    }
    const st = stateRef.current;
    if (st.farMesh) st.farMesh.material = mats.far;
    for (const wm of st.waterMeshes) wm.material = mats.water;
  }, [mats, quality.shadowMode]);

  // Rain darkens the soil a little (wet look) and updates water sky/sun uniforms without extra work.
  useEffect(
    () =>
      onEnvironmentChange((env) => {
        mats.ground.color.setScalar(1 - env.rain * 0.28);
        mats.far.color.copy(colors.farColor).multiplyScalar(1 - env.rain * 0.28);
        syncWaterEnv(env);
      }),
    [mats, colors],
  );

  // materials on their own: a preset switch rebuilds only them (keep cached pbr maps alive)
  useEffect(
    () => () => {
      mats.ground.map?.dispose();
      mats.far.map?.dispose();
      mats.far.bumpMap?.dispose();
      mats.far.roughnessMap?.dispose();
      for (const m of Object.values(mats)) m.dispose();
    },
    [mats],
  );

  // Update streaming window / LRU dynamically when cameraFar or lruCells changes.
  useEffect(() => {
    stateRef.current.streamer?.configure(streamingConfig(quality));
  }, [quality.cameraFar, quality.lruCells, quality.cheapMaterials]); // eslint-disable-line react-hooks/exhaustive-deps

  // Register terrain streaming layer with RouteWorld's shared worldGen coordinator.
  useEffect(() => {
    const wg = sceneRefs.worldGen;
    if (!wg) return undefined;

    let activeGen = -1;
    let farReady = false;
    let streamer = null;

    const disposeFarAndWater = () => {
      const st = stateRef.current;
      const fg = farGroupRef.current;
      if (st.farMesh) {
        fg?.remove(st.farMesh);
        st.farMesh = null;
      }
      if (st.farGeo) {
        st.farGeo.dispose();
        st.farGeo = null;
      }
      for (const wm of st.waterMeshes) fg?.remove(wm);
      st.waterMeshes = [];
      for (const wgeo of st.waterGeos) wgeo.dispose();
      st.waterGeos = [];
    };

    const resetLayer = () => {
      activeGen = -1;
      farReady = false;
      if (streamer) {
        streamer.dispose();
        streamer = null;
      }
      stateRef.current.streamer = null;
      disposeFarAndWater();
    };

    const unreg = wg.registerLayer('terrain', {
      onReady(info, client, gen) {
        resetLayer();
        activeGen = gen;
        const G = terrain.grid;
        const count = Math.min(info.terrainCells, Math.ceil((G.nr - 1) / CELL_ROWS));
        const cellRanges = [];
        for (let c = 0; c < count; c++) {
          const r0 = c * CELL_ROWS;
          const r1 = Math.min(G.nr - 1, r0 + CELL_ROWS);
          cellRanges.push({ s0: G.rowS[r0], s1: G.rowS[r1] });
        }

        const cfg = streamingConfig(qualityRef.current);
        const geoPool = new GeometryPool(48);
        streamer = createWorldStreamer({
          cellRanges,
          ...cfg,
          uploadBudgetMs: 2.5,
          jumpThresholdM: 150,
          onRequest(cellIndex, reqToken, distance) {
            client
              .requestCell('terrain', cellIndex, { distance })
              .then((data) => {
                if (activeGen !== gen || !streamer) return;
                streamer.markReady(cellIndex, data, reqToken);
              })
              .catch((err) => {
                if (err?.cancelled || err?.name === 'AbortError') return;
                if (activeGen === gen && streamer) streamer.markError(cellIndex, err, reqToken);
              });
          },
          onCancel(cellIndex) {
            client.cancelCell('terrain', cellIndex);
          },
          onUpload(_cellIndex, data) {
            const sig = `terrain:${data.position.length}:${data.index.length}:${data.color ? 1 : 0}`;
            const geo = wrapGeometry(data, geoPool, sig);
            const mesh = new THREE.Mesh(geo, matsRef.current.ground);
            mesh.receiveShadow = true;
            mesh.matrixAutoUpdate = false;
            cellsGroupRef.current?.add(mesh);
            return { mesh, geo, sig };
          },
          onEvict(_cellIndex, res) {
            if (!res) return;
            cellsGroupRef.current?.remove(res.mesh);
            if (res.sig) geoPool.release(res.sig, res.geo);
            else res.geo.dispose();
          },
        });
        stateRef.current.streamer = streamer;

        client
          .requestCell('terrainFar', 0)
          .then((farData) => {
            if (activeGen !== gen) return;
            disposeFarAndWater();
            const farGeo = wrapGeometry({ ...farData, color: null });
            const farMesh = new THREE.Mesh(farGeo, matsRef.current.far);
            farMesh.receiveShadow = true;
            farMesh.matrixAutoUpdate = false;
            farGroupRef.current?.add(farMesh);

            const waterGeos = buildWater(farData.bounds);
            const waterMeshes = waterGeos.map((wgeo) => {
              const wm = new THREE.Mesh(wgeo, matsRef.current.water);
              wm.receiveShadow = true;
              wm.renderOrder = 1;
              wm.matrixAutoUpdate = false;
              farGroupRef.current?.add(wm);
              return wm;
            });

            boundsSizeRef.current = farData.bounds.size;
            applyFarRepeat(matsRef.current.far, farData.bounds.size);
            stateRef.current.farMesh = farMesh;
            stateRef.current.farGeo = farGeo;
            stateRef.current.waterMeshes = waterMeshes;
            stateRef.current.waterGeos = waterGeos;
            farReady = true;
          })
          .catch((err) => {
            if (err?.cancelled || err?.name === 'AbortError') return;
            if (activeGen === gen) farReady = true;
          });
      },
      tick(cameraS) {
        if (!streamer) return { jumped: false, initialReady: false };
        const res = streamer.update(cameraS);
        return { jumped: res.jumped, initialReady: farReady && res.initialWindowReady };
      },
      isInitialReady() {
        return !!(streamer && farReady && streamer.initialWindowReady());
      },
      onReset: resetLayer,
    });

    return () => {
      unreg();
      resetLayer();
    };
  }, []);

  const cull = useRef({ acc: Infinity, lastCam: new THREE.Vector3(1e9, 0, 0) }).current;
  useFrame((state, dt) => {
    if (stateRef.current.waterMeshes.length) waterTime.value = state.clock.elapsedTime;
    const cam = state.camera.position;
    const jumped = cull.lastCam.distanceToSquared(cam) > 150 * 150;
    cull.acc += dt;
    if (!jumped && cull.acc < 1 / CULL_HZ) return;
    cull.acc = 0;
    cull.lastCam.copy(cam);
    const far = quality.cameraFar;
    const cg = cellsGroupRef.current;
    if (!cg) return;
    for (let i = 0; i < cg.children.length; i++) {
      const m = cg.children[i];
      const sph = m.geometry.boundingSphere;
      if (sph) m.visible = cam.distanceTo(sph.center) - sph.radius < far;
    }
  });

  return (
    <group>
      <group ref={cellsGroupRef} />
      <group ref={farGroupRef} />
    </group>
  );
}
