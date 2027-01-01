// Trackside scenery from the route's biome kit (world/biomes.js): trees
// (round neem/peepal, tall eucalyptus, coconut palms), crop fields and ponds,
// basalt/laterite boulders, towns around the big stations, villages along the
// line, and km posts. Classic SoA cells (`scenery`) and rich Kit cells (`rich`)
// are streamed around the camera via worldGenClient with a 1-2 cell/frame GPU
// upload budget and LRU disposal, zero `sceneryObjects()` allocation.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useQuality, useGameValue } from '../../state/gameStore.js';
import { STATIONS, QUALITY_PRESETS } from '../../config/gameConfig.js';
import { ROUTE } from '../../routes/activeRoute.js';
import { ModelBuilder } from '../../world/modelBuilder.js';
import { stationFacadeTexture } from '../../world/stationSigns.js';
import { onEnvironmentChange } from '../../world/environment.js';
import { biomeFor } from '../../world/biomes.js';
import { createInstanceCells, StreamedInstances } from '../../world/ChunkedInstances.jsx';
import ChunkedMeshes, { createMeshCells } from '../../world/ChunkedMeshes.jsx';
import { SCENERY_CELL_M, paletteFor } from '../../world/sceneryGen.js';
import { RICH_CELL, setRichPeopleCell, deleteRichPeopleCell, clearRichPeople } from '../../world/richScenery.js';
import { kitGeometryFromRaw } from '../../world/kit.js';
import { makeSceneryAtlas, makeKitMaterial, makeVolumetricTreeMaterial, volumetricSunDir, volumetricSunColor, kitGlow, kitNight, WINDOW_NIGHT } from '../../world/sceneryAtlas.js';
import { applyWindSway, buildNearTreeGeometries, buildTreeImpostorGeometry, swayTime } from '../../world/models/plants.js';
import { loadBiomeProceduralTrees } from '../../world/models/proceduralTrees.js';
import { applyTreeWindHook } from '../../world/shaders/foliageWind.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { createWorldStreamer } from '../../world/worldStreamer.js';

const INIT_REMOVED = {};

function sameMask(a, b) {
  const al = a?.length ?? 0;
  const bl = b?.length ?? 0;
  if (al === 0 && bl === 0) return true;
  if (al !== bl || !a || !b) return false;
  for (let i = 0; i < al; i++) if (a[i] !== b[i]) return false;
  return true;
}

function buildTreeGeometries() {
  const round = new ModelBuilder();
  round.cylinder({ radiusTop: 0.22, radiusBottom: 0.35, length: 3.2, segments: 6, position: [0, 1.6, 0], color: '#5b4633' });
  round.add(new THREE.IcosahedronGeometry(2.6, 0), { color: '#4d7a32', position: [0, 4.6, 0], scale: [1, 0.8, 1] });
  round.add(new THREE.IcosahedronGeometry(1.9, 0), { color: '#5a8a3a', position: [1.4, 5.2, 0.6], scale: [1, 0.8, 1] });
  round.add(new THREE.IcosahedronGeometry(1.8, 0), { color: '#44702c', position: [-1.2, 5.0, -0.9], scale: [1, 0.8, 1] });
  const tall = new ModelBuilder();
  tall.cylinder({ radiusTop: 0.12, radiusBottom: 0.25, length: 9, segments: 5, position: [0, 4.5, 0], color: '#cfc4b0' });
  tall.add(new THREE.IcosahedronGeometry(1.7, 0), { color: '#6b8b4a', position: [0, 9.5, 0], scale: [1, 1.9, 1] });
  tall.add(new THREE.IcosahedronGeometry(1.2, 0), { color: '#7a9a55', position: [0.6, 7.6, 0.3], scale: [1, 1.5, 1] });
  // coconut palm: a slender, slightly leaning trunk and a crown of drooping fronds
  const palm = new ModelBuilder();
  const segs = 5;
  let px = 0;
  for (let k = 0; k < segs; k++) {
    const y0 = (k * 11) / segs;
    const lean = 0.18 * k * k;
    palm.cylinder({ radiusTop: 0.17, radiusBottom: 0.21, length: 11 / segs + 0.05, segments: 6, position: [lean, y0 + 11 / segs / 2, 0], color: '#8a7a62' });
    px = lean;
  }
  for (let f = 0; f < 8; f++) {
    const a = (f / 8) * Math.PI * 2;
    const frond = new THREE.BoxGeometry(4.2, 0.06, 0.75);
    frond.translate(2.1, 0, 0);
    palm.add(frond, { color: f % 2 ? '#4f7f2e' : '#5d8d36', position: [px, 11, 0], rotation: [0, a, -0.45] });
  }
  palm.add(new THREE.IcosahedronGeometry(0.55, 0), { color: '#6e5a2e', position: [px, 10.7, 0] });
  return { round: round.build().body, tall: tall.build().body, palm: palm.build().body };
}

/**
 * Buildings: one instanced unit box; the shader scales UVs by instance size so
 * windows never stretch. At night a per-window hash (window cell + building
 * position) decides which windows are lit, warm bulbs or cool tube lights —
 * thousands of individually lit windows for zero extra draw calls.
 */
const windowGlow = { value: 0 };
function makeBuildingMaterial(cheap = false) {
  // the station facade texture is shared with the station signs: never dispose it here
  const map = stationFacadeTexture();
  // Lambert (cheap) has every chunk patched below: common, uv_vertex, emissivemap_fragment
  const mat = litMaterial({ map, roughness: 0.95 }, cheap);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindowGlow = windowGlow;
    shader.uniforms.uKitNight = kitNight;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vWinUv;
        varying float vRoof;
        varying float vSeed;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
      #if defined(USE_INSTANCING) && defined(USE_MAP)
        vec3 bs = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vSeed = dot(instanceMatrix[3].xz, vec2(0.0123, 0.0371));
        vRoof = abs(normal.y) > 0.5 ? 1.0 : 0.0;
        if (abs(normal.y) > 0.5) {
          vMapUv = vec2(0.05, 0.95);
        } else {
          vec2 dims = abs(normal.x) > 0.5 ? vec2(bs.z, bs.y) : vec2(bs.x, bs.y);
          vMapUv = uv * dims / vec2(4.0, 3.0);
        }
        vWinUv = vMapUv;
      #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindowGlow;
        uniform float uKitNight;
        ${WINDOW_NIGHT}
        varying vec2 vWinUv;
        varying float vRoof;
        varying float vSeed;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uWindowGlow > 0.0) {
          vec2 cellId = floor(vWinUv);
          vec2 f = fract(vWinUv);
          float inWin = step(0.29, f.x) * step(f.x, 0.71) * step(0.34, f.y) * step(f.y, 0.74);
          float h = fract(sin(dot(cellId + vSeed * 57.0, vec2(12.9898, 78.233))) * 43758.5453);
          float lit = step(0.55, h);
          vec3 warm = mix(vec3(1.0, 0.72, 0.38), vec3(0.8, 0.92, 1.0), step(0.82, h));
          totalEmissiveRadiance += mix(warm * (0.7 + 0.6 * fract(h * 13.7)), nightWindow(h, f), uKitNight) * inWin * lit * uWindowGlow * (1.0 - vRoof);
        }`,
      );
  };
  return mat;
}

function streamingConfig(quality) {
  const far = quality.sceneryDistance;
  return {
    backMargin: Math.max(600, Math.min(1000, Math.round(far * 0.5))),
    aheadMargin: far + 400,
    lruCells: quality.lruCells ?? 12,
    uploadBudget: quality.cheapMaterials ? 1 : 2,
  };
}

export default function Scenery() {
  const quality = useQuality();
  const qKey = useGameValue((s) => s.settings.quality);
  // Ultra Low (quality.forceClassic) draws Classic whatever the setting says
  const rich = useGameValue((s) => s.settings.scenery) !== 'classic' && !quality.forceClassic;
  const treeDetailLat = quality.treeDetailLat ?? 120;
  const nearTrees = !!quality.volumetricTrees;
  const treeBacklight = !!quality.treeBacklight;
  const windSway = !!quality.windSway;
  const pbr = !!quality.pbr;
  const cheap = cheapFor(quality);
  const nearCastShadow = quality.shadowMode === 'full' || quality.shadowMode === 'csm';
  const isNearTree = (i, buf) => nearTrees && Math.abs(buf.lat[i]) < treeDetailLat;
  const isFarTree = (i, buf) => !nearTrees || Math.abs(buf.lat[i]) >= treeDetailLat;

  // Atlas & Kit material: needed for Rich scenery AND for near 3D trees/grass (`TILE.LEAVES` / `TILE.BARK`).
  const kitAtlas = useMemo(() => {
    if (!rich && !nearTrees) return null;
    const script = STATIONS.find((st) => st.regionalScript && st.regionalScript !== 'deva')?.regionalScript ?? 'deva';
    return makeSceneryAtlas(script, QUALITY_PRESETS[qKey]?.sceneryAtlasMax);
  }, [rich, nearTrees, qKey]);
  useEffect(() => () => kitAtlas?.dispose(), [kitAtlas]);

  const kitRes = useMemo(
    () => (kitAtlas ? { atlas: kitAtlas, material: makeKitMaterial(kitAtlas, cheap, { pbr, windSway }) } : null),
    [kitAtlas, cheap, pbr, windSway],
  );
  useEffect(() => () => kitRes?.material.dispose(), [kitRes]);

  const volTreeMat = useMemo(
    () => (kitAtlas && nearTrees ? makeVolumetricTreeMaterial(kitAtlas, cheap, { pbr, windSway, backlight: treeBacklight }) : null),
    [kitAtlas, nearTrees, cheap, pbr, windSway, treeBacklight],
  );
  useEffect(() => () => volTreeMat?.dispose(), [volTreeMat]);

  const rough = useMemo(() => {
    const treeMat = litMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }, cheap);
    if (windSway) applyTreeWindHook(treeMat, swayTime);
    return {
      treeMat,
      rockMat: litMaterial({ roughness: 1, flatShading: true }, cheap),
      fieldMat: litMaterial({ roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, cheap),
      buildingMat: makeBuildingMaterial(cheap),
    };
  }, [cheap, windSway]);
  useEffect(
    () => () => {
      for (const m of Object.values(rough)) m.dispose();
    },
    [rough],
  );

  const assets = useMemo(() => {
    const trees = buildTreeGeometries();
    return {
      roundTree: trees.round,
      tallTree: trees.tall,
      palm: trees.palm,
      unitBox: new THREE.BoxGeometry(1, 1, 1),
      disc: new THREE.CylinderGeometry(1, 1, 0.1, 18),
      rock: new THREE.IcosahedronGeometry(1, 0),
      pondMat: new THREE.MeshStandardMaterial({ color: biomeFor(ROUTE).water, roughness: 0.12, metalness: 0.05 }), // water: stays Standard
      tank: new THREE.CylinderGeometry(0.75, 0.75, 1.5, 10),
      tankMat: new THREE.MeshStandardMaterial({ color: '#1c1c1c', roughness: 0.6 }),
      postMat: new THREE.MeshStandardMaterial({ color: '#f4f1e8' }),
    };
  }, []);
  useEffect(
    () => () => {
      for (const a of Object.values(assets)) {
        a.map?.dispose();
        a.dispose?.();
      }
    },
    [assets],
  );

  const nearGeo = useMemo(() => {
    if (!nearTrees) return null;
    return buildNearTreeGeometries(17);
  }, [nearTrees]);
  useEffect(
    () => () => {
      if (!nearGeo) return;
      nearGeo.round?.geometry?.dispose();
      nearGeo.tall?.geometry?.dispose();
      nearGeo.palm?.geometry?.dispose();
    },
    [nearGeo],
  );

  // Load Blender-exported procedural GPU trees for the active route biome (near LOD0 + far LOD1).
  const biomeId = ROUTE.scenery?.biome ?? 'plains';
  const [procTrees, setProcTrees] = useState(null);
  useEffect(() => {
    let cancelled = false;
    let loadedNear = null;
    let loadedFar = null;
    Promise.all([
      loadBiomeProceduralTrees(biomeId, { lod: 0, sharedTime: swayTime, sunDir: volumetricSunDir }),
      loadBiomeProceduralTrees(biomeId, { lod: 1, sharedTime: swayTime, sunDir: volumetricSunDir }),
    ])
      .then(([nearRes, farRes]) => {
        if (cancelled) {
          nearRes.dispose();
          farRes.dispose();
          return;
        }
        loadedNear = nearRes;
        loadedFar = farRes;
        setProcTrees({ near: nearRes, far: farRes });
      })
      .catch((err) => {
        console.warn('Procedural GPU trees unavailable; keeping fallback trees.', err);
      });
    return () => {
      cancelled = true;
      if (loadedNear) loadedNear.dispose();
      if (loadedFar) loadedFar.dispose();
      setProcTrees(null);
    };
  }, [biomeId]);

  // CSM wrapping for all scenery materials when shadowMode === 'csm'.
  useEffect(() => {
    if (quality.shadowMode !== 'csm') return;
    for (const m of Object.values(rough)) sceneRefs.setupCsmMaterial?.(m);
    sceneRefs.setupCsmMaterial?.(assets.pondMat);
    sceneRefs.setupCsmMaterial?.(assets.tankMat);
    sceneRefs.setupCsmMaterial?.(assets.postMat);
    if (kitRes?.material) sceneRefs.setupCsmMaterial?.(kitRes.material);
    if (volTreeMat) sceneRefs.setupCsmMaterial?.(volTreeMat);
    if (procTrees) {
      for (const tier of [procTrees.near, procTrees.far]) {
        for (const slot of [tier.round, tier.tall, tier.palm]) {
          sceneRefs.setupCsmMaterial?.(slot.bark.material);
          sceneRefs.setupCsmMaterial?.(slot.foliage.material);
        }
      }
    }
  }, [quality.shadowMode, rough, assets, kitRes, volTreeMat, procTrees]);

  useEffect(
    () =>
      onEnvironmentChange((env) => {
        windowGlow.value = 1.4 * env.lamps * env.night;
        kitGlow.value = 1.4 * env.lamps * env.night;
        kitNight.value = env.nightFx ?? 0;
        if (env.sunDir) volumetricSunDir.value.copy(env.sunDir);
        if (env.sunColor) volumetricSunColor.value.set(env.sunColor);
      }),
    [],
  );

  // Imperative SoA / Kit-geometry streaming pools (zero React re-renders during driving).
  const pools = useMemo(
    () => ({
      fields: createInstanceCells(),
      ponds: createInstanceCells(),
      roundTrees: createInstanceCells(),
      tallTrees: createInstanceCells(),
      palms: createInstanceCells(),
      rocks: createInstanceCells(),
      buildings: createInstanceCells(),
      tanks: createInstanceCells(),
      kmPosts: createInstanceCells(),
      nearRoundTrees: createInstanceCells(),
      nearTallTrees: createInstanceCells(),
      nearPalms: createInstanceCells(),
    }),
    [],
  );
  const richStreams = useMemo(() => ({ far: createMeshCells(), near: createMeshCells() }), []);

  const streamersRef = useRef({ scenery: null, rich: null });
  const qualityRef = useRef(quality);
  qualityRef.current = quality;

  useEffect(() => {
    const cfg = streamingConfig(quality);
    streamersRef.current.scenery?.configure(cfg);
    streamersRef.current.rich?.configure(cfg);
  }, [quality.sceneryDistance, quality.lruCells, quality.cheapMaterials]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stream classic SoA `scenery` cells (+ `rich` Kit cells when enabled).
  useEffect(() => {
    const wg = sceneRefs.worldGen;
    if (!wg) return undefined;

    let activeGen = -1;
    let sceneryStreamer = null;
    let richStreamer = null;
    let palette = paletteFor(ROUTE);
    const residentScenery = new Map();
    const residentRich = new Map();

    const applyTreeSplit = (cellIndex, cellData, prevRemoved, nextRemoved) => {
      const leafPal = palette.leaf;
      const force = prevRemoved === INIT_REMOVED;
      const pushTree = (type, nearPool, farPool) => {
        if (!force && sameMask(prevRemoved?.[type], nextRemoved?.[type])) return;
        const rem = nextRemoved?.[type];
        if (nearTrees) {
          nearPool.setCell(cellIndex, cellData[type], { palette: leafPal, removed: rem, filter: isNearTree });
          farPool.setCell(cellIndex, cellData[type], { palette: leafPal, removed: rem, filter: isFarTree });
        } else {
          nearPool.deleteCell(cellIndex);
          farPool.setCell(cellIndex, cellData[type], { palette: leafPal, removed: rem });
        }
      };
      pushTree('roundTrees', pools.nearRoundTrees, pools.roundTrees);
      pushTree('tallTrees', pools.nearTallTrees, pools.tallTrees);
      pushTree('palms', pools.nearPalms, pools.palms);
    };

    const applyRemovedSensitive = (cellIndex, cellData, prevRemoved, nextRemoved) => {
      const force = prevRemoved === INIT_REMOVED;
      if (force || !sameMask(prevRemoved?.buildings, nextRemoved?.buildings)) {
        pools.buildings.setCell(cellIndex, cellData.buildings, { palette: palette.plaster, removed: nextRemoved?.buildings });
      }
      if (force || !sameMask(prevRemoved?.tanks, nextRemoved?.tanks)) {
        pools.tanks.setCell(cellIndex, cellData.tanks, { removed: nextRemoved?.tanks });
      }
      applyTreeSplit(cellIndex, cellData, prevRemoved, nextRemoved);
    };

    const resetLayer = () => {
      activeGen = -1;
      if (sceneryStreamer) {
        sceneryStreamer.dispose();
        sceneryStreamer = null;
      }
      if (richStreamer) {
        richStreamer.dispose();
        richStreamer = null;
      }
      streamersRef.current.scenery = null;
      streamersRef.current.rich = null;
      residentScenery.clear();
      residentRich.clear();
      for (const p of Object.values(pools)) p.clear();
      richStreams.far.clear();
      richStreams.near.clear();
      clearRichPeople();
    };

    const unreg = wg.registerLayer('scenery', {
      onReady(info, client, gen) {
        resetLayer();
        activeGen = gen;
        palette = info.sceneryPalette ?? paletteFor(ROUTE);
        const cfg = streamingConfig(qualityRef.current);

        sceneryStreamer = createWorldStreamer({
          minCell: info.sceneryMinCell,
          maxCell: info.sceneryMaxCell,
          cellLengthM: SCENERY_CELL_M,
          ...cfg,
          uploadBudgetMs: 2.5,
          jumpThresholdM: 150,
          onRequest(cellIndex, reqToken, distance) {
            client
              .requestCell('scenery', cellIndex, { distance })
              .then((data) => {
                if (activeGen !== gen || !sceneryStreamer) return;
                sceneryStreamer.markReady(cellIndex, data, reqToken);
              })
              .catch((err) => {
                if (err?.cancelled || err?.name === 'AbortError') return;
                if (activeGen === gen && sceneryStreamer) sceneryStreamer.markError(cellIndex, err, reqToken);
              });
          },
          onCancel(cellIndex) {
            client.cancelCell('scenery', cellIndex);
          },
          onUpload(cellIndex, cellData) {
            const removed = rich ? residentRich.get(cellIndex)?.removed ?? null : null;
            residentScenery.set(cellIndex, { data: cellData, removed });
            pools.fields.setCell(cellIndex, cellData.fields, { palette: palette.field });
            pools.ponds.setCell(cellIndex, cellData.ponds);
            pools.rocks.setCell(cellIndex, cellData.rocks, { palette: palette.rock });
            pools.kmPosts.setCell(cellIndex, cellData.kmPosts);
            applyRemovedSensitive(cellIndex, cellData, INIT_REMOVED, removed);
            return cellIndex;
          },
          onEvict(cellIndex) {
            residentScenery.delete(cellIndex);
            for (const p of Object.values(pools)) p.deleteCell(cellIndex);
          },
        });
        streamersRef.current.scenery = sceneryStreamer;

        if (rich) {
          richStreamer = createWorldStreamer({
            minCell: info.richMinCell,
            maxCell: info.richMaxCell,
            cellLengthM: RICH_CELL,
            ...cfg,
            uploadBudgetMs: 2.5,
            jumpThresholdM: 150,
            onRequest(cellIndex, reqToken, distance) {
              client
                .requestCell('rich', cellIndex, { distance })
                .then((data) => {
                  if (activeGen !== gen || !richStreamer) return;
                  richStreamer.markReady(cellIndex, data, reqToken);
                })
                .catch((err) => {
                  if (err?.cancelled || err?.name === 'AbortError') return;
                  if (activeGen === gen && richStreamer) richStreamer.markError(cellIndex, err, reqToken);
                });
            },
            onCancel(cellIndex) {
              client.cancelCell('rich', cellIndex);
            },
            onUpload(cellIndex, data) {
              const farGeo = kitGeometryFromRaw(data.far);
              const nearGeo = kitGeometryFromRaw(data.near);
              if (farGeo) richStreams.far.setCell(cellIndex, farGeo);
              else richStreams.far.deleteCell(cellIndex);
              if (nearGeo) richStreams.near.setCell(cellIndex, nearGeo);
              else richStreams.near.deleteCell(cellIndex);

              residentRich.set(cellIndex, { removed: data.removed });
              const sc = residentScenery.get(cellIndex);
              if (sc) {
                applyRemovedSensitive(cellIndex, sc.data, sc.removed, data.removed);
                sc.removed = data.removed;
              }
              setRichPeopleCell(cellIndex, data.people);
              return cellIndex;
            },
            onEvict(cellIndex) {
              richStreams.far.deleteCell(cellIndex);
              richStreams.near.deleteCell(cellIndex);
              residentRich.delete(cellIndex);
              deleteRichPeopleCell(cellIndex);
              const sc = residentScenery.get(cellIndex);
              if (sc) {
                applyRemovedSensitive(cellIndex, sc.data, sc.removed, null);
                sc.removed = null;
              }
            },
          });
          streamersRef.current.rich = richStreamer;
        }
      },
      tick(cameraS) {
        if (!sceneryStreamer) return { jumped: false, initialReady: false };
        const sRes = sceneryStreamer.update(cameraS);
        const rRes = richStreamer ? richStreamer.update(cameraS) : null;
        return {
          jumped: sRes.jumped || !!rRes?.jumped,
          initialReady: sRes.initialWindowReady && (!richStreamer || !!rRes?.initialWindowReady),
        };
      },
      isInitialReady() {
        return !!(sceneryStreamer && sceneryStreamer.initialWindowReady() && (!richStreamer || richStreamer.initialWindowReady()));
      },
      onReset: resetLayer,
    });

    return () => {
      unreg();
      resetLayer();
    };
  }, [rich, nearTrees, pools, richStreams]);

  const far = quality.sceneryDistance;
  const nearTreeMaxDist = Math.min(quality.detailDistance, 600);
  const useLod2Impostor = !!quality.foliageLod2 && (quality.fogFar ?? 1500) <= 1000;
  const impostorGeos = useMemo(() => {
    if (!useLod2Impostor) return null;
    return {
      round: buildTreeImpostorGeometry(7.2, 5.8),
      tall: buildTreeImpostorGeometry(11.0, 3.6),
      palm: buildTreeImpostorGeometry(11.5, 5.0),
    };
  }, [useLod2Impostor]);
  useEffect(
    () => () => {
      if (!impostorGeos) return;
      impostorGeos.round.dispose();
      impostorGeos.tall.dispose();
      impostorGeos.palm.dispose();
    },
    [impostorGeos],
  );

  return (
    <group>
      <StreamedInstances pool={pools.fields} geometry={assets.unitBox} material={rough.fieldMat} maxDistance={far} receiveShadow />
      <StreamedInstances pool={pools.ponds} geometry={assets.disc} material={assets.pondMat} maxDistance={far} />
      {procTrees ? (
        <>
          <StreamedInstances pool={pools.roundTrees} geometry={procTrees.far.round.bark.geometry} material={procTrees.far.round.bark.material} maxDistance={far} />
          <StreamedInstances pool={pools.roundTrees} geometry={procTrees.far.round.foliage.geometry} material={procTrees.far.round.foliage.material} maxDistance={far} />
          <StreamedInstances pool={pools.tallTrees} geometry={procTrees.far.tall.bark.geometry} material={procTrees.far.tall.bark.material} maxDistance={far} />
          <StreamedInstances pool={pools.tallTrees} geometry={procTrees.far.tall.foliage.geometry} material={procTrees.far.tall.foliage.material} maxDistance={far} />
          <StreamedInstances pool={pools.palms} geometry={procTrees.far.palm.bark.geometry} material={procTrees.far.palm.bark.material} maxDistance={far} />
          <StreamedInstances pool={pools.palms} geometry={procTrees.far.palm.foliage.geometry} material={procTrees.far.palm.foliage.material} maxDistance={far} />
        </>
      ) : (
        <>
          <StreamedInstances pool={pools.roundTrees} geometry={impostorGeos ? impostorGeos.round : assets.roundTree} material={rough.treeMat} maxDistance={far} />
          <StreamedInstances pool={pools.tallTrees} geometry={impostorGeos ? impostorGeos.tall : assets.tallTree} material={rough.treeMat} maxDistance={far} />
          <StreamedInstances pool={pools.palms} geometry={impostorGeos ? impostorGeos.palm : assets.palm} material={rough.treeMat} maxDistance={far} />
        </>
      )}
      <StreamedInstances pool={pools.rocks} geometry={assets.rock} material={rough.rockMat} maxDistance={far} />
      <StreamedInstances pool={pools.buildings} geometry={assets.unitBox} material={rough.buildingMat} maxDistance={far} />
      <StreamedInstances pool={pools.tanks} geometry={assets.tank} material={assets.tankMat} maxDistance={quality.detailDistance} />
      {/* Rich scenery draws proper km posts in LinesideBoards (T3) */}
      {!rich && <StreamedInstances pool={pools.kmPosts} geometry={assets.unitBox} material={assets.postMat} maxDistance={quality.detailDistance} />}

      {nearTrees && procTrees && (
        <>
          <StreamedInstances
            pool={pools.nearRoundTrees}
            geometry={procTrees.near.round.bark.geometry}
            material={procTrees.near.round.bark.material}
            customDepthMaterial={procTrees.near.round.bark.depthMaterial}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          <StreamedInstances
            pool={pools.nearRoundTrees}
            geometry={procTrees.near.round.foliage.geometry}
            material={procTrees.near.round.foliage.material}
            customDepthMaterial={procTrees.near.round.foliage.depthMaterial}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          <StreamedInstances
            pool={pools.nearTallTrees}
            geometry={procTrees.near.tall.bark.geometry}
            material={procTrees.near.tall.bark.material}
            customDepthMaterial={procTrees.near.tall.bark.depthMaterial}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          <StreamedInstances
            pool={pools.nearTallTrees}
            geometry={procTrees.near.tall.foliage.geometry}
            material={procTrees.near.tall.foliage.material}
            customDepthMaterial={procTrees.near.tall.foliage.depthMaterial}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          <StreamedInstances
            pool={pools.nearPalms}
            geometry={procTrees.near.palm.bark.geometry}
            material={procTrees.near.palm.bark.material}
            customDepthMaterial={procTrees.near.palm.bark.depthMaterial}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          <StreamedInstances
            pool={pools.nearPalms}
            geometry={procTrees.near.palm.foliage.geometry}
            material={procTrees.near.palm.foliage.material}
            customDepthMaterial={procTrees.near.palm.foliage.depthMaterial}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
        </>
      )}

      {nearTrees && !procTrees && nearGeo && volTreeMat && (
        <>
          <StreamedInstances
            pool={pools.nearRoundTrees}
            geometry={nearGeo.round.geometry}
            shadowRange={nearGeo.round}
            material={volTreeMat}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          <StreamedInstances
            pool={pools.nearTallTrees}
            geometry={nearGeo.tall.geometry}
            shadowRange={nearGeo.tall}
            material={volTreeMat}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          <StreamedInstances
            pool={pools.nearPalms}
            geometry={nearGeo.palm.geometry}
            shadowRange={nearGeo.palm}
            material={volTreeMat}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
        </>
      )}

      {rich && kitRes && (
        <>
          <ChunkedMeshes stream={richStreams.far} material={kitRes.material} maxDistance={far} />
          <ChunkedMeshes stream={richStreams.near} material={kitRes.material} maxDistance={quality.detailDistance} castShadow={nearCastShadow} />
        </>
      )}
    </group>
  );
}
