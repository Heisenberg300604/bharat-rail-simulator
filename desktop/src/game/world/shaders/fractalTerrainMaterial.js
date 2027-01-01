import * as THREE from 'three';

export function createFractalTerrainMaterial({
  fractalLut,
  albedoHArray,
  normalRAArray,
  heightmap = null,
  useHeightmap = false,
  hasTrackDistAttr = false,
  heightmapSize = 64,
  cellSize = 128,
  heightScale = 40,
  detailFadeEnd = 85.0,
}) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
  });

  mat.defines = {
    ...(useHeightmap ? { USE_TERRAIN_HEIGHTMAP: '' } : {}),
    ...(hasTrackDistAttr ? { USE_TRACK_DIST_ATTR: '' } : {}),
  };

  const uniforms = {
    uFractalLut: { value: fractalLut },
    uAlbedoH: { value: albedoHArray },
    uNormalRA: { value: normalRAArray },
    uHeightmap: { value: heightmap },
    uHeightmapSize: { value: heightmapSize },
    uCellSize: { value: cellSize },
    uHeightScale: { value: heightScale },
    uDetailFadeEnd: { value: detailFadeEnd },
  };
  mat.userData.terrainUniforms = uniforms;

  mat.customProgramCacheKey = () =>
    `brs-fractal-terrain-hm${useHeightmap ? 1 : 0}-td${hasTrackDistAttr ? 1 : 0}`;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uHeightmap;
        uniform float uHeightmapSize;
        uniform float uCellSize;
        uniform float uHeightScale;
        #ifdef USE_TRACK_DIST_ATTR
          attribute float aTrackDist;
        #endif
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;
        varying float vTerrainCamDist;
        varying float vTerrainTrackDist;`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        #ifdef USE_TERRAIN_HEIGHTMAP
          vec2 hUvN = (position.xz / uCellSize) + 0.5;
          float texel = 1.0 / uHeightmapSize;
          float hL = texture(uHeightmap, hUvN - vec2(texel, 0.0)).r;
          float hR = texture(uHeightmap, hUvN + vec2(texel, 0.0)).r;
          float hD = texture(uHeightmap, hUvN - vec2(0.0, texel)).r;
          float hU = texture(uHeightmap, hUvN + vec2(0.0, texel)).r;
          float stepW = uCellSize * texel;
          objectNormal = normalize(vec3((hL - hR) * uHeightScale, 2.0 * stepW, (hD - hU) * uHeightScale));
        #endif`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float trTrackDist = 999.0;
        #ifdef USE_TERRAIN_HEIGHTMAP
          vec2 hUvP = (position.xz / uCellSize) + 0.5;
          vec2 hSample = texture(uHeightmap, hUvP).rg;
          transformed.y += hSample.r * uHeightScale;
          trTrackDist = hSample.g;
        #endif
        #ifdef USE_TRACK_DIST_ATTR
          trTrackDist = aTrackDist;
        #endif
        vTerrainTrackDist = trTrackDist;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 trWorldPos = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = trWorldPos.xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        vTerrainCamDist = length(mvPosition.xyz);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uFractalLut;
        uniform mediump sampler2DArray uAlbedoH;
        uniform mediump sampler2DArray uNormalRA;
        uniform float uDetailFadeEnd;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;
        varying float vTerrainCamDist;
        varying float vTerrainTrackDist;

        struct TerrainSample {
          vec4 albedoH;
          vec4 normalRA;
        };

        TerrainSample blendTerrainHeight(TerrainSample a, float wA, TerrainSample b, float wB, float sharpness) {
          float ha = a.albedoH.a + wA;
          float hb = b.albedoH.a + wB;
          float maxH = max(ha, hb) - sharpness;
          float fa = max(ha - maxH, 0.0);
          float fb = max(hb - maxH, 0.0);
          float inv = 1.0 / max(fa + fb, 0.0001);
          TerrainSample outS;
          outS.albedoH = (a.albedoH * fa + b.albedoH * fb) * inv;
          outS.normalRA = (a.normalRA * fa + b.normalRA * fb) * inv;
          return outS;
        }

        TerrainSample sampleFractalLayer(
          float layerIdx,
          vec2 worldXZ,
          vec4 lutMacro,
          vec4 lutMid,
          vec2 nearUv,
          vec2 nearDx,
          vec2 nearDy,
          float detailFactor
        ) {
          vec2 macroUv = worldXZ * 0.08 + lutMacro.rg * 0.15;
          TerrainSample res;
          res.albedoH = texture(uAlbedoH, vec3(macroUv, layerIdx));
          res.normalRA = texture(uNormalRA, vec3(macroUv, layerIdx));

          if (detailFactor > 0.01) {
            vec4 nearA = textureGrad(uAlbedoH, vec3(nearUv, layerIdx), nearDx, nearDy);
            vec4 nearN = textureGrad(uNormalRA, vec3(nearUv, layerIdx), nearDx, nearDy);
            float mask = clamp(lutMid.g * 0.7 + lutMacro.r * 0.3, 0.0, 1.0) * 0.55;
            res.albedoH = mix(res.albedoH, mix(nearA, res.albedoH, mask), detailFactor);
            res.normalRA = mix(res.normalRA, mix(nearN, res.normalRA, mask), detailFactor);
          }

          float macroShade = mix(0.84, 1.12, lutMacro.r * 0.65 + lutMid.b * 0.35);
          res.albedoH.rgb *= macroShade;
          return res;
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 trXZ = vTerrainWorldPos.xz;
        vec4 lutMacro = texture(uFractalLut, trXZ * 0.0045);
        vec4 lutMid = texture(uFractalLut, trXZ * 0.028);

        vec2 nearUv = mat2(0.8, -0.6, 0.6, 0.8) * (trXZ * 0.42);
        vec2 nearDx = dFdx(nearUv);
        vec2 nearDy = dFdy(nearUv);
        float trDetailFactor = 1.0 - smoothstep(35.0, uDetailFadeEnd, vTerrainCamDist);

        float perturbedTrackDist = vTerrainTrackDist + (lutMid.g - 0.5) * 2.4;
        float trSlope = 1.0 - clamp(vTerrainWorldNormal.y, 0.0, 1.0);

        TerrainSample trResult;
        if (perturbedTrackDist < 7.5) {
          TerrainSample sBallast = sampleFractalLayer(0.0, trXZ, lutMacro, lutMid, nearUv, nearDx, nearDy, trDetailFactor);
          TerrainSample sEmbank = sampleFractalLayer(1.0, trXZ, lutMacro, lutMid, nearUv, nearDx, nearDy, trDetailFactor);
          float wEmbank = smoothstep(2.6, 6.2, perturbedTrackDist);
          trResult = blendTerrainHeight(sBallast, 1.0 - wEmbank, sEmbank, wEmbank, 0.14);
        } else {
          TerrainSample sSoil = sampleFractalLayer(2.0, trXZ, lutMacro, lutMid, nearUv, nearDx, nearDy, trDetailFactor);
          TerrainSample sGrass = sampleFractalLayer(3.0, trXZ, lutMacro, lutMid, nearUv, nearDx, nearDy, trDetailFactor);
          float wGrass = clamp(smoothstep(0.32, 0.68, lutMacro.r * 0.75 + lutMid.a * 0.25), 0.0, 1.0);
          trResult = blendTerrainHeight(sSoil, 1.0 - wGrass, sGrass, wGrass, 0.16);
        }

        if (trSlope > 0.22) {
          TerrainSample sRock = sampleFractalLayer(4.0, trXZ, lutMacro, lutMid, nearUv, nearDx, nearDy, trDetailFactor);
          float wRock = smoothstep(0.22, 0.52, trSlope + (lutMid.b - 0.5) * 0.12);
          trResult = blendTerrainHeight(trResult, 1.0 - wRock, sRock, wRock, 0.15);
        }

        diffuseColor.rgb *= trResult.albedoH.rgb;
        float trRoughness = clamp(trResult.normalRA.b, 0.25, 1.0);
        float trAO = clamp(trResult.normalRA.a, 0.0, 1.0);
        vec2 trNormalXY = (trResult.normalRA.rg * 2.0 - 1.0) * mix(0.25, 1.0, trDetailFactor);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, trRoughness, 0.9);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 nW = normalize(vTerrainWorldNormal);
        vec3 refAxis = abs(nW.z) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
        vec3 tW = normalize(cross(refAxis, nW));
        vec3 bW = cross(nW, tW);
        float nZ = sqrt(max(0.0, 1.0 - dot(trNormalXY, trNormalXY)));
        vec3 perturbedW = normalize(tW * trNormalXY.x + bW * trNormalXY.y + nW * nZ);
        normal = normalize(mat3(viewMatrix) * perturbedW);`
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= mix(1.0, trAO, 0.85);`
      );
  };

  return mat;
}
