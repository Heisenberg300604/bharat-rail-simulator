// Single-draw-call GPU corridor grass (Phase 3.2):
// Opaque 3D blade clumps instanced across a 180 m × 90 m sliding ring-buffer
// corridor around the active camera, with 16-bit terrain height, exclusion
// masks, distance sinking, biome tinting, and train slipstream bending.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DOUBLE_LINE, ROUTE } from '../../config/gameConfig.js';
import { route as routeGeometry } from '../../routes/activeRoute.js';
import { game, useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { mainLine } from '../../world/trackLayout.js';
import { terrain } from '../../world/terrain.js';
import { biomeFor } from '../../world/biomes.js';
import { onEnvironmentChange } from '../../world/environment.js';
import { createPlacement } from '../../world/placement.js';
import { seededRandom } from '../../world/cellSeed.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { buildOpaqueGrassClumpGeometry, buildGrassCardClumpGeometry, swayTime } from '../../world/models/plants.js';
import { loadFoliageAsset, shrubTypeForBiome } from '../../world/models/proceduralFoliage.js';
import { makeGrassCardTexture } from '../../world/textures.js';
import {
  S_ROWS,
  LAT_COLS,
  S_BEHIND,
  S_SPAN,
  ROW_STEP,
  LAT_HALF,
  LAT_SPAN,
  COL_STEP,
  encodeHeight16,
  wrapRingRow,
  corridorElevationBounds,
} from '../../world/corridorGrassMath.js';

const _baseRoot = new THREE.Color();
const _baseTip = new THREE.Color();
const _baseDry = new THREE.Color();

export default function CorridorGrass() {
  const quality = useQuality();
  const clumpCount = quality.grassClumps ?? 0;
  const fadeStart = quality.grassFadeStart ?? 50;
  const fadeEnd = quality.grassFadeEnd ?? 85;
  const slipstream = !!quality.grassSlipstream;
  const useCards = !!quality.grassCards;
  const cheap = cheapFor(quality);

  const placement = useMemo(
    () => (terrain ? createPlacement({ routeDef: ROUTE, route: mainLine, terrain, branchLines: [] }) : null),
    [],
  );
  const elev = useMemo(() => corridorElevationBounds(routeGeometry), []);

  // Load Blender-exported flowering shrub GLB for the active biome (grass stays original).
  const biomeId = ROUTE.scenery?.biome ?? 'plains';
  const [glbAssets, setGlbAssets] = useState(null);
  useEffect(() => {
    if (clumpCount <= 0) {
      setGlbAssets(null);
      return undefined;
    }
    let cancelled = false;
    let loadedShrub = null;
    loadFoliageAsset(shrubTypeForBiome(biomeId))
      .then((s) => {
        if (cancelled) {
          s.dispose();
          return;
        }
        loadedShrub = s;
        setGlbAssets({ shrub: s });
      })
      .catch((err) => {
        console.warn('Procedural shrub GLB unavailable; skipping embankment shrubs.', err);
      });
    return () => {
      cancelled = true;
      loadedShrub?.dispose();
      setGlbAssets(null);
    };
  }, [clumpCount > 0, biomeId]);

  // Static InstancedBufferGeometry + deterministic clump scatter (original grass)
  const instGeo = useMemo(() => {
    if (clumpCount <= 0) return null;
    const base = useCards ? buildGrassCardClumpGeometry(29) : buildOpaqueGrassClumpGeometry(29);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.attributes.normal = base.attributes.normal;
    if (base.attributes.uv) geo.attributes.uv = base.attributes.uv;
    geo.attributes.aBladeT = base.attributes.aBladeT;
    geo.instanceCount = clumpCount;

    const rand = seededRandom(41);
    const arr = new Float32Array(clumpCount * 4);
    const ballMin = DOUBLE_LINE ? -9.5 : -4.2;
    const ballMax = 4.2;
    for (let i = 0; i < clumpCount; i++) {
      const uS = rand();
      // 75% concentrated near trackside (4.2..22 m), 25% outer corridor (22..44 m)
      const side = rand() < 0.5 ? -1 : 1;
      const band = rand() < 0.75 ? 4.2 + rand() * 17.8 : 22.0 + rand() * 22.0;
      let lat = side * band;
      if (lat > ballMin && lat < ballMax) lat = side < 0 ? ballMin - 0.3 : ballMax + 0.3;
      const yaw = rand() * Math.PI * 2;
      const scale = useCards ? 0.9 + rand() * 0.65 : 0.75 + rand() * 0.65;
      arr[i * 4] = uS;
      arr[i * 4 + 1] = lat;
      arr[i * 4 + 2] = yaw;
      arr[i * 4 + 3] = scale;
    }
    geo.setAttribute('aClump', new THREE.InstancedBufferAttribute(arr, 4));
    base.dispose();
    return geo;
  }, [clumpCount, useCards]);

  const shrubCount = glbAssets?.shrub && clumpCount > 0 ? Math.max(48, Math.round(clumpCount * 0.045)) : 0;
  const shrubInstGeo = useMemo(() => {
    if (shrubCount <= 0 || !glbAssets?.shrub) return null;
    const base = glbAssets.shrub.geometry.clone();
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.attributes.normal = base.attributes.normal;
    if (base.attributes.uv) geo.attributes.uv = base.attributes.uv;
    geo.attributes.aBladeT = base.attributes.aBladeT;
    geo.instanceCount = shrubCount;

    const rand = seededRandom(173);
    const arr = new Float32Array(shrubCount * 4);
    const ballMin = DOUBLE_LINE ? -11.5 : -6.2;
    const ballMax = 6.2;
    for (let i = 0; i < shrubCount; i++) {
      const uS = rand();
      const side = rand() < 0.5 ? -1 : 1;
      let lat = side * (6.5 + rand() * 28.0);
      if (lat > ballMin && lat < ballMax) lat = side < 0 ? ballMin - 0.5 : ballMax + 0.5;
      arr[i * 4] = uS;
      arr[i * 4 + 1] = lat;
      arr[i * 4 + 2] = rand() * Math.PI * 2;
      arr[i * 4 + 3] = 0.78 + rand() * 0.58;
    }
    geo.setAttribute('aClump', new THREE.InstancedBufferAttribute(arr, 4));
    base.dispose();
    return geo;
  }, [shrubCount, glbAssets]);
  useEffect(() => () => shrubInstGeo?.dispose(), [shrubInstGeo]);

  useEffect(() => () => instGeo?.dispose(), [instGeo]);

  // Two ring-buffer DataTextures (~4 KB + ~64 KB = ~68 KB VRAM)
  const textures = useMemo(() => {
    const centerData = new Float32Array(S_ROWS * 4);
    const centerlineTex = new THREE.DataTexture(centerData, S_ROWS, 1, THREE.RGBAFormat, THREE.FloatType);
    centerlineTex.minFilter = THREE.NearestFilter;
    centerlineTex.magFilter = THREE.NearestFilter;
    centerlineTex.wrapS = THREE.ClampToEdgeWrapping;
    centerlineTex.wrapT = THREE.ClampToEdgeWrapping;
    centerlineTex.needsUpdate = true;

    const fieldData = new Uint8Array(S_ROWS * LAT_COLS * 4);
    const fieldTex = new THREE.DataTexture(fieldData, S_ROWS, LAT_COLS, THREE.RGBAFormat, THREE.UnsignedByteType);
    fieldTex.minFilter = THREE.NearestFilter;
    fieldTex.magFilter = THREE.NearestFilter;
    fieldTex.wrapS = THREE.ClampToEdgeWrapping;
    fieldTex.wrapT = THREE.ClampToEdgeWrapping;
    fieldTex.needsUpdate = true;

    return { centerData, centerlineTex, fieldData, fieldTex };
  }, []);

  useEffect(
    () => () => {
      textures.centerlineTex.dispose();
      textures.fieldTex.dispose();
    },
    [textures],
  );

  const uniformsRef = useRef({
    uCenterlineTex: { value: textures.centerlineTex },
    uFieldTex: { value: textures.fieldTex },
    uOriginS: { value: 0 },
    uSSpan: { value: S_SPAN },
    uRowStep: { value: ROW_STEP },
    uLatHalf: { value: LAT_HALF },
    uLatSpan: { value: LAT_SPAN },
    uYMin: { value: elev.yMin },
    uYSpan: { value: elev.ySpan },
    uFadeStart: { value: fadeStart },
    uFadeEnd: { value: fadeEnd },
    uSwayTime: swayTime,
    uSlipstream: { value: slipstream ? 1.0 : 0.0 },
    uTrainPos: { value: new THREE.Vector3() },
    uTrainSpeed: { value: 0 },
    uAiPos: { value: new THREE.Vector3(1e9, 0, 1e9) },
    uAiSpeed: { value: 0 },
    uRootColor: { value: new THREE.Color(biomeFor(ROUTE).ground.grass) },
    uTipColor: { value: new THREE.Color(biomeFor(ROUTE).ground.grass).offsetHSL(0.01, 0.04, 0.14) },
    uDryColor: { value: new THREE.Color('#b6a55b') },
    uRainWetness: { value: 0 },
  });

  useEffect(() => {
    const u = uniformsRef.current;
    u.uFadeStart.value = fadeStart;
    u.uFadeEnd.value = fadeEnd;
    u.uSlipstream.value = slipstream ? 1.0 : 0.0;
    u.uYMin.value = elev.yMin;
    u.uYSpan.value = elev.ySpan;
  }, [fadeStart, fadeEnd, slipstream, elev]);

  // Biome base colors & rain darkening
  useEffect(() => {
    const baseHex = biomeFor(ROUTE).ground.grass;
    _baseRoot.set(baseHex);
    _baseTip.set(baseHex).offsetHSL(0.01, 0.04, 0.14);
    _baseDry.set('#b6a55b');
    return onEnvironmentChange((env) => {
      const wetness = Math.max(0, Math.min(1, env.rain ?? 0));
      const rainDark = 1 - wetness * 0.22;
      uniformsRef.current.uRainWetness.value = wetness;
      uniformsRef.current.uRootColor.value.copy(_baseRoot).multiplyScalar(rainDark);
      uniformsRef.current.uTipColor.value.copy(_baseTip).multiplyScalar(rainDark);
      uniformsRef.current.uDryColor.value.copy(_baseDry).multiplyScalar(rainDark);
    });
  }, []);

  const buildRingMaterial = (cardMap, keyTag, tintTextured) => {
    const m = litMaterial(
      {
        roughness: 0.88,
        metalness: 0,
        side: THREE.DoubleSide,
        ...(cardMap ? { map: cardMap, alphaTest: 0.42 } : {}),
      },
      cheap,
    );
    m.transparent = false;
    m.alphaTest = cardMap ? 0.42 : 0;

    const hasPrevCompile = Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile');
    const prevCompile = m.onBeforeCompile;
    const hasPrevKey = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey');
    const prevKey = m.customProgramCacheKey;
    const gKey = `corridor-foliage:${keyTag}:${cheap ? 1 : 0}:${slipstream ? 1 : 0}:${cardMap ? 1 : 0}`;
    m.customProgramCacheKey = () => (hasPrevKey ? `${prevKey.call(m)}|${gKey}` : gKey);

    m.onBeforeCompile = (shader, renderer) => {
      if (hasPrevCompile) prevCompile.call(m, shader, renderer);
      const u = uniformsRef.current;
      Object.assign(shader.uniforms, u);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aBladeT;
          attribute vec4 aClump;
          uniform sampler2D uCenterlineTex;
          uniform sampler2D uFieldTex;
          uniform float uOriginS;
          uniform float uSSpan;
          uniform float uRowStep;
          uniform float uLatHalf;
          uniform float uLatSpan;
          uniform float uYMin;
          uniform float uYSpan;
          uniform float uFadeStart;
          uniform float uFadeEnd;
          uniform float uSwayTime;
          uniform float uSlipstream;
          uniform vec3 uTrainPos;
          uniform float uTrainSpeed;
          uniform vec3 uAiPos;
          uniform float uAiSpeed;
          varying float vBladeT;
          varying float vDryness;

          float decodeGrassY(vec4 f) {
            float hi = floor(f.r * 255.0 + 0.5);
            float lo = floor(f.g * 255.0 + 0.5);
            return uYMin + ((hi * 256.0 + lo) / 65535.0) * uYSpan;
          }`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vBladeT = aBladeT;
          float s = uOriginS + mod(aClump.x * uSSpan - uOriginS, uSSpan);
          float lat = aClump.y;
          float rCont = mod(s / uRowStep, ${S_ROWS}.0);
          float r0 = floor(rCont);
          float r1 = mod(r0 + 1.0, ${S_ROWS}.0);
          float rf = fract(rCont);
          float u0 = (r0 + 0.5) / ${S_ROWS}.0;
          float u1 = (r1 + 0.5) / ${S_ROWS}.0;
          vec4 cl0 = texture2D(uCenterlineTex, vec2(u0, 0.5));
          vec4 cl1 = texture2D(uCenterlineTex, vec2(u1, 0.5));
          vec4 cl = mix(cl0, cl1, rf);

          float colCont = clamp((lat + uLatHalf) / uLatSpan, 0.0, 0.9999);
          vec4 f0 = texture2D(uFieldTex, vec2(u0, colCont));
          vec4 f1 = texture2D(uFieldTex, vec2(u1, colCont));
          vDryness = f0.a;
          float valid = min(f0.b, f1.b);
          vec3 worldCenter = vec3(cl.x + cl.z * lat, mix(decodeGrassY(f0), decodeGrassY(f1), rf), cl.y + cl.w * lat);
          float camDist = distance(worldCenter, cameraPosition);
          float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, camDist);

          if (valid < 0.5 || fade <= 0.001) {
            transformed = vec3(0.0);
          } else {
            float cs = cos(aClump.z);
            float sn = sin(aClump.z);
            float sc = aClump.w * fade;
            vec3 localP = vec3(
              (position.x * cs - position.z * sn) * sc,
              position.y * sc,
              (position.x * sn + position.z * cs) * sc
            );
            float bendW = aBladeT * aBladeT;
            float ph = worldCenter.x * 0.45 + worldCenter.z * 0.55;
            localP.x += sin(uSwayTime * 2.1 + ph) * 0.14 * bendW;
            localP.z += cos(uSwayTime * 1.6 + ph * 0.9) * 0.10 * bendW;

            if (uSlipstream > 0.5) {
              vec2 toP = worldCenter.xz - uTrainPos.xz;
              float dP = length(toP);
              float pushP = clamp(uTrainSpeed / 35.0, 0.0, 1.0) * smoothstep(14.0, 2.5, dP);
              if (pushP > 0.001 && dP > 0.01) {
                vec2 dirP = toP / dP;
                localP.xz += dirP * (pushP * 0.48 * bendW);
                localP.y -= pushP * 0.16 * bendW;
              }
              vec2 toA = worldCenter.xz - uAiPos.xz;
              float dA = length(toA);
              float pushA = clamp(uAiSpeed / 35.0, 0.0, 1.0) * smoothstep(14.0, 2.5, dA);
              if (pushA > 0.001 && dA > 0.01) {
                vec2 dirA = toA / dA;
                localP.xz += dirA * (pushA * 0.48 * bendW);
                localP.y -= pushA * 0.16 * bendW;
              }
            }
            transformed = worldCenter + localP;
          }`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          if (valid < 0.5 || fade <= 0.001) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uRootColor;
          uniform vec3 uTipColor;
          uniform vec3 uDryColor;
          uniform float uRainWetness;
          varying float vBladeT;
          varying float vDryness;`,
        )
        .replace(
          '#include <color_fragment>',
          tintTextured
            ? `#include <color_fragment>
          float gAoT = mix(0.55, 1.0, vBladeT);
          diffuseColor.rgb *= mix(0.84, 1.12, pow(vBladeT, 0.7)) * mix(vec3(1.0), vec3(1.06, 1.0, 0.86), vDryness * 0.35) * gAoT;`
            : cardMap
              ? `#include <color_fragment>
          float gAoC = mix(0.45, 1.0, vBladeT);
          diffuseColor.rgb *= mix(uRootColor, mix(uTipColor, uDryColor, vDryness), pow(vBladeT, 0.72)) * gAoC + vec3(0.18, 0.22, 0.06) * vBladeT * vBladeT * 0.12;`
              : `#include <color_fragment>
          float gAo = mix(0.45, 1.0, vBladeT);
          vec3 gBase = mix(uRootColor, uDryColor, vDryness * 0.5) * mix(1.0, 0.80, uRainWetness);
          vec3 gTip = mix(uTipColor, uDryColor, vDryness);
          diffuseColor.rgb = mix(gBase, gTip, pow(vBladeT, 0.72)) * gAo + vec3(0.18, 0.22, 0.06) * vBladeT * vBladeT * 0.15;`,
        );
    };
    return m;
  };

  const mat = useMemo(() => {
    const cardMap = useCards ? makeGrassCardTexture(256) : null;
    return buildRingMaterial(cardMap, 'proc-grass', false);
  }, [cheap, slipstream, useCards]);

  const shrubMat = useMemo(() => {
    if (!glbAssets?.shrub) return null;
    return buildRingMaterial(glbAssets.shrub.map, 'glb-shrub', true);
  }, [cheap, slipstream, glbAssets]);
  useEffect(() => () => shrubMat?.dispose(), [shrubMat]);
  useEffect(() => {
    if (quality.shadowMode === 'csm' && shrubMat) sceneRefs.setupCsmMaterial?.(shrubMat);
  }, [quality.shadowMode, shrubMat]);

  useEffect(() => {
    if (quality.shadowMode === 'csm') sceneRefs.setupCsmMaterial?.(mat);
  }, [quality.shadowMode, mat]);

  useEffect(() => () => mat.dispose(), [mat]);

  const meshRef = useRef(null);
  const ringStateRef = useRef({ lastStartRow: null, samplePt: {}, colHeights: new Float32Array(LAT_COLS) });

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh || !placement || !terrain) return;
    const u = uniformsRef.current;
    const camS = sceneRefs.cameraS ?? game.renderDistance ?? 0;
    const originS = camS - S_BEHIND;
    u.uOriginS.value = originS;

    // Player & nearest AI train slipstream uniforms
    const tr = game.train;
    if (tr) {
      const tp = ringStateRef.current.samplePt;
      mainLine.sample(tr.routeDistance, tp);
      u.uTrainPos.value.set(tp.x, 0, tp.z);
      u.uTrainSpeed.value = tr.speedMps ?? 0;
    }
    let bestAiDist = Infinity;
    let bestAi = null;
    for (const ai of game.aiTrains ?? []) {
      const d = Math.abs((ai.s ?? 0) - camS);
      if (d < bestAiDist && (ai.speedMps ?? 0) > 1) {
        bestAiDist = d;
        bestAi = ai;
      }
    }
    if (bestAi) {
      const ap = ringStateRef.current.samplePt;
      mainLine.sample(bestAi.s, ap);
      u.uAiPos.value.set(ap.x + ap.lx * (bestAi.lat ?? 0), 0, ap.z + ap.lz * (bestAi.lat ?? 0));
      u.uAiSpeed.value = bestAi.speedMps ?? 0;
    } else {
      u.uAiPos.value.set(1e9, 0, 1e9);
      u.uAiSpeed.value = 0;
    }

    // Incremental ring-buffer row fill
    const targetStartRow = Math.floor(originS / ROW_STEP);
    const rs = ringStateRef.current;
    if (rs.lastStartRow === targetStartRow) return;

    const fullFill = rs.lastStartRow === null || Math.abs(targetStartRow - rs.lastStartRow) >= S_ROWS;
    const rowsToFill = [];
    if (fullFill) {
      for (let i = 0; i < S_ROWS; i++) rowsToFill.push(targetStartRow + i);
    } else if (targetStartRow > rs.lastStartRow) {
      for (let r = rs.lastStartRow + S_ROWS; r < targetStartRow + S_ROWS; r++) rowsToFill.push(r);
    } else {
      for (let r = targetStartRow; r < rs.lastStartRow; r++) rowsToFill.push(r);
    }
    rs.lastStartRow = targetStartRow;

    const { centerData, centerlineTex, fieldData, fieldTex } = textures;
    const p = rs.samplePt;
    const colH = rs.colHeights;
    const ballMin = DOUBLE_LINE ? -9.3 : -4.0;
    const ballMax = 4.0;

    for (let ri = 0; ri < rowsToFill.length; ri++) {
      const absRow = rowsToFill[ri];
      const ringRow = wrapRingRow(absRow, S_ROWS);
      const s = absRow * ROW_STEP;
      mainLine.sample(s, p);
      const ci = ringRow * 4;
      centerData[ci] = p.x;
      centerData[ci + 1] = p.z;
      centerData[ci + 2] = p.lx;
      centerData[ci + 3] = p.lz;

      const trackY = routeGeometry.heightAt(s);
      for (let c = 0; c < LAT_COLS; c++) {
        const lat = -LAT_HALF + (c + 0.5) * COL_STEP;
        colH[c] = terrain.groundY(s, lat);
      }

      for (let c = 0; c < LAT_COLS; c++) {
        const lat = -LAT_HALF + (c + 0.5) * COL_STEP;
        const gy = colH[c];
        const prevH = c > 0 ? colH[c - 1] : gy;
        const nextH = c < LAT_COLS - 1 ? colH[c + 1] : gy;
        const steep = Math.abs(gy - trackY) > 6.5 || Math.abs(gy - prevH) > 1.1 || Math.abs(gy - nextH) > 1.1;
        const excluded =
          steep ||
          (lat > ballMin && lat < ballMax) ||
          placement.inStationYard(s, lat) ||
          placement.onRoad(s, lat, 1.2, 0.5) ||
          placement.onBridgeOrPortal(s, lat) ||
          placement.overTunnelOrBridge(s) ||
          terrain.underwater(s, lat);

        const [hi, lo] = encodeHeight16(gy, elev.yMin, elev.ySpan);
        const fi = (c * S_ROWS + ringRow) * 4;
        fieldData[fi] = hi;
        fieldData[fi + 1] = lo;
        fieldData[fi + 2] = excluded ? 0 : 255;
        // Deterministic dry/lush variation
        const h = Math.sin(absRow * 12.9898 + c * 78.233) * 43758.5453;
        fieldData[fi + 3] = Math.floor((h - Math.floor(h)) * 255);
      }
    }

    centerlineTex.needsUpdate = true;
    fieldTex.needsUpdate = true;
  });

  if (!instGeo) return null;

  return (
    <group>
      <mesh
        ref={meshRef}
        geometry={instGeo}
        material={mat}
        castShadow={false}
        receiveShadow
        frustumCulled={false}
        renderOrder={0}
      />
      {shrubInstGeo && shrubMat && (
        <mesh
          geometry={shrubInstGeo}
          material={shrubMat}
          castShadow={false}
          receiveShadow
          frustumCulled={false}
          renderOrder={0}
        />
      )}
    </group>
  );
}
