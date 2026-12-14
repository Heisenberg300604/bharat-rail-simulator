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
import { createWorldStreamer } from '../../world/worldStreamer.js';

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

/** Wrap typed-array output of terrainGen into BufferGeometry (no copy). */
function wrapGeometry(a) {
  const g = new THREE.BufferGeometry();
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

/** Water: MeshStandardMaterial, so its Fresnel reflection comes from the Standard BRDF and the environment map. */
const waterTime = { value: 0 };
/**
 * Water: MeshStandardMaterial, so its Fresnel reflection comes from the Standard BRDF and the
 * environment map. rich (pbr presets): three more wave octaves in the normal, so the surface
 * breaks up at a distance instead of showing a few slow sines.
 */
function makeWaterMaterial(color, rich = false) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.93, envMapIntensity: 1.2 });
  m.customProgramCacheKey = () => (rich ? 'brs-water-rich' : 'brs-water');
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = waterTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    const octaves = rich
      ? `
          wn.x += sin(q.x * 1.37 + t * 3.1) * 0.012 + sin((q.x + q.y * 1.7) * 2.3 - t * 4.0) * 0.008 + sin(q.y * 4.1 + t * 5.3) * 0.005;
          wn.z += cos(q.y * 1.13 - t * 2.7) * 0.012 + sin((q.x * 0.8 - q.y) * 2.9 + t * 3.3) * 0.008 + cos(q.x * 3.9 - t * 4.6) * 0.005;`
      : '';
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vWPos;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec2 q = vWPos.xz;
          float t = uTime;
          vec3 wn = vec3(
            sin(q.x * 0.21 + t * 1.3) * 0.05 + sin(q.y * 0.37 - t * 0.9) * 0.035 + sin((q.x - q.y) * 0.9 + t * 2.1) * 0.02,
            1.0,
            cos(q.y * 0.18 + t) * 0.05 + sin((q.x + q.y) * 0.5 + t * 1.7) * 0.03);${octaves}
          normal = normalize((viewMatrix * vec4(normalize(wn), 0.0)).xyz);
        }`,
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
function patchTerrainMaterial(mat, { isFar, rockColor, cutColor }) {
  const hasCompile = Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile');
  const prevCompile = mat.onBeforeCompile;
  const hasKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey');
  const prevKey = mat.customProgramCacheKey;
  const tag = isFar ? 'terrain-far-2s' : 'terrain-near-2s';
  mat.customProgramCacheKey = () => (hasKey ? `${prevKey.call(mat)}|${tag}` : tag);
  mat.onBeforeCompile = (shader, renderer) => {
    if (hasCompile) prevCompile.call(mat, shader, renderer);
    shader.uniforms.uRockColor = { value: rockColor };
    shader.uniforms.uCutColor = { value: cutColor };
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
        varying vec3 vGroundPos;
        varying vec3 vGroundNorm;`,
      )
      .replace(
        '#include <map_fragment>',
        `float gLuma = 0.7;
        #ifdef USE_MAP
          vec2 gMacroUv = (mat2(0.8, -0.6, 0.6, 0.8) * vMapUv) * 0.17 + vec2(0.37, 0.71);
          vec4 gDetail = texture2D( map, vMapUv * 1.45 );
          vec4 gMacro = texture2D( map, gMacroUv );
          vec4 sampledDiffuseColor = mix( gMacro, gDetail, 0.58 );
          float gPatch = 0.86 + 0.20 * texture2D( map, vMapUv * 0.043 + vec2(0.19, 0.53) ).g;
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
      patchTerrainMaterial(ground, { isFar: false, rockColor: colors.rockColor, cutColor: colors.cutColor });
      patchTerrainMaterial(far, { isFar: true, rockColor: colors.rockColor, cutColor: colors.cutColor });
    }
    return {
      ground,
      far,
      water: makeWaterMaterial(colors.waterColor, rich), // stays Standard: its look is specular
    };
  }, [colors, cheap, rich, wet, detailBlend]);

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

  // Rain darkens the soil a little (wet look) without any extra shader work.
  useEffect(
    () =>
      onEnvironmentChange((env) => {
        mats.ground.color.setScalar(1 - env.rain * 0.28);
        mats.far.color.copy(colors.farColor).multiplyScalar(1 - env.rain * 0.28);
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
        streamer = createWorldStreamer({
          cellRanges,
          ...cfg,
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
            const geo = wrapGeometry(data);
            const mesh = new THREE.Mesh(geo, matsRef.current.ground);
            mesh.receiveShadow = true;
            mesh.matrixAutoUpdate = false;
            cellsGroupRef.current?.add(mesh);
            return { mesh, geo };
          },
          onEvict(_cellIndex, res) {
            if (!res) return;
            cellsGroupRef.current?.remove(res.mesh);
            res.geo.dispose();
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
