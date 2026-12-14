// Trackside scenery from the route's biome kit (world/biomes.js): trees
// (round neem/peepal, tall eucalyptus, coconut palms), crop fields and ponds,
// basalt/laterite boulders, towns around the big stations, villages along the
// line, and km posts. Classic SoA cells (`scenery`) and rich Kit cells (`rich`)
// are streamed around the camera via worldGenClient with a 1-2 cell/frame GPU
// upload budget and LRU disposal, zero `sceneryObjects()` allocation.
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useQuality, useGameValue } from '../../state/gameStore.js';
import { STATIONS, QUALITY_PRESETS, DOUBLE_LINE } from '../../config/gameConfig.js';
import { ROUTE, route } from '../../routes/activeRoute.js';
import { terrain } from '../../world/terrain.js';
import { branchLines } from '../../world/trackLayout.js';
import { ModelBuilder } from '../../world/modelBuilder.js';
import { stationFacadeTexture } from '../../world/stationSigns.js';
import { onEnvironmentChange } from '../../world/environment.js';
import { biomeFor } from '../../world/biomes.js';
import { createInstanceCells, StreamedInstances } from '../../world/ChunkedInstances.jsx';
import ChunkedMeshes, { createMeshCells } from '../../world/ChunkedMeshes.jsx';
import { SCENERY_CELL_M, paletteFor } from '../../world/sceneryGen.js';
import { RICH_CELL, setRichPeople } from '../../world/richScenery.js';
import { kitGeometryFromRaw } from '../../world/kit.js';
import { hashSeed, seededRandom } from '../../world/cellSeed.js';
import { createPlacement } from '../../world/placement.js';
import { makeSceneryAtlas, makeKitMaterial, kitGlow } from '../../world/sceneryAtlas.js';
import { applyWindSway, buildNearTreeGeometries, buildNearGrassGeometry } from '../../world/models/plants.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { createWorldStreamer } from '../../world/worldStreamer.js';

const NEAR_TREE_LAT = 120;
const NEAR_GRASS_STEP = 3.5;
const NEAR_GRASS_MAX_DIST = 250;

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
          totalEmissiveRadiance += warm * inWin * lit * uWindowGlow * (1.0 - vRoof) * (0.7 + 0.6 * fract(h * 13.7));
        }`,
      );
  };
  return mat;
}

/** Deterministic SoA trackside grass tufts for one 600 m cell (`quality.nearTrees`). */
function generateNearGrassCell(cellIndex, placement, density) {
  const cs = Math.max(0, cellIndex * SCENERY_CELL_M);
  const ce = Math.min(route.length, (cellIndex + 1) * SCENERY_CELL_M);
  if (ce <= cs) return null;
  const rand = seededRandom(hashSeed(ROUTE.id ?? 'route', 'near-grass', cellIndex));
  const maxTufts = Math.ceil((ce - cs) / NEAR_GRASS_STEP) + 2;
  const x = new Float32Array(maxTufts);
  const y = new Float32Array(maxTufts);
  const z = new Float32Array(maxTufts);
  const yaw = new Float32Array(maxTufts);
  const sx = new Float32Array(maxTufts);
  const sy = new Float32Array(maxTufts);
  const sz = new Float32Array(maxTufts);
  let n = 0;

  for (let s = Math.ceil(cs / NEAR_GRASS_STEP) * NEAR_GRASS_STEP; s < ce; s += NEAR_GRASS_STEP) {
    if (rand() > 0.68 * density || placement.overTunnelOrBridge(s)) continue;
    const side = rand() < 0.5 ? 1 : -1;
    const lat = side > 0 ? 4.1 + rand() * 8.5 : -(DOUBLE_LINE ? 9.4 : 4.1) - rand() * 8.5;
    if (placement.inStationYard(s, lat) || placement.onRoad(s, lat, 1.0, 0.5) || placement.onBridgeOrPortal(s, lat)) continue;
    if (terrain.underwater(s, lat)) continue;
    const gy = terrain.groundY(s, lat);
    if (Math.abs(gy - route.heightAt(s)) > 3.5) continue;
    const pos = placement.place(s, lat);
    const sc = 0.75 + rand() * 0.6;
    x[n] = pos.x;
    y[n] = gy;
    z[n] = pos.z;
    yaw[n] = rand() * Math.PI * 2;
    sx[n] = sc;
    sy[n] = sc * (0.8 + rand() * 0.45);
    sz[n] = sc;
    n++;
  }
  if (n === 0) return null;
  return {
    n,
    x: x.subarray(0, n),
    y: y.subarray(0, n),
    z: z.subarray(0, n),
    yaw: yaw.subarray(0, n),
    sx: sx.subarray(0, n),
    sy: sy.subarray(0, n),
    sz: sz.subarray(0, n),
  };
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

const isNearTree = (i, buf) => Math.abs(buf.lat[i]) < NEAR_TREE_LAT;
const isFarTree = (i, buf) => Math.abs(buf.lat[i]) >= NEAR_TREE_LAT;

export default function Scenery() {
  const quality = useQuality();
  const qKey = useGameValue((s) => s.settings.quality);
  // Ultra Low (quality.forceClassic) draws Classic whatever the setting says
  const rich = useGameValue((s) => s.settings.scenery) !== 'classic' && !quality.forceClassic;
  const nearTrees = !!quality.nearTrees;
  const windSway = !!quality.windSway;
  const pbr = !!quality.pbr;
  const cheap = cheapFor(quality);
  const nearCastShadow = quality.shadowMode === 'full' || quality.shadowMode === 'csm';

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

  const nearGrassMat = useMemo(
    () => (kitAtlas && nearTrees ? makeKitMaterial(kitAtlas, cheap, { pbr, windSway, swayAmp: 0.08, swayHeight: 1.0 }) : null),
    [kitAtlas, nearTrees, cheap, pbr, windSway],
  );
  useEffect(() => () => nearGrassMat?.dispose(), [nearGrassMat]);

  const rough = useMemo(() => {
    const treeMat = litMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }, cheap);
    if (windSway) applyWindSway(treeMat, { amp: 0.12, height: 7 });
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
    return {
      ...buildNearTreeGeometries(17),
      grass: buildNearGrassGeometry(29, biomeFor(ROUTE).ground.grass),
    };
  }, [nearTrees]);
  useEffect(
    () => () => {
      if (!nearGeo) return;
      for (const g of Object.values(nearGeo)) g?.dispose();
    },
    [nearGeo],
  );

  // CSM wrapping for all scenery materials when shadowMode === 'csm'.
  useEffect(() => {
    if (quality.shadowMode !== 'csm') return;
    for (const m of Object.values(rough)) sceneRefs.setupCsmMaterial?.(m);
    sceneRefs.setupCsmMaterial?.(assets.pondMat);
    sceneRefs.setupCsmMaterial?.(assets.tankMat);
    sceneRefs.setupCsmMaterial?.(assets.postMat);
    if (kitRes?.material) sceneRefs.setupCsmMaterial?.(kitRes.material);
    if (nearGrassMat) sceneRefs.setupCsmMaterial?.(nearGrassMat);
  }, [quality.shadowMode, rough, assets, kitRes, nearGrassMat]);

  useEffect(
    () =>
      onEnvironmentChange((env) => {
        windowGlow.value = 1.4 * env.lamps * env.night;
        kitGlow.value = 1.4 * env.lamps * env.night;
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
      nearGrass: createInstanceCells(),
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
    let placement = null;
    const residentScenery = new Map();
    const residentRich = new Map();
    let peopleDirty = false;

    const applyTreeSplit = (cellIndex, cellData, removed) => {
      const leafPal = palette.leaf;
      const pushTree = (type, nearPool, farPool) => {
        const rem = removed?.[type];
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

    const applyRemovedSensitive = (cellIndex, cellData, removed) => {
      pools.buildings.setCell(cellIndex, cellData.buildings, { palette: palette.plaster, removed: removed?.buildings });
      pools.tanks.setCell(cellIndex, cellData.tanks, { removed: removed?.tanks });
      applyTreeSplit(cellIndex, cellData, removed);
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
      peopleDirty = false;
      for (const p of Object.values(pools)) p.clear();
      richStreams.far.clear();
      richStreams.near.clear();
      setRichPeople([]);
    };

    const unreg = wg.registerLayer('scenery', {
      onReady(info, client, gen) {
        resetLayer();
        activeGen = gen;
        palette = info.sceneryPalette ?? paletteFor(ROUTE);
        placement = nearTrees ? createPlacement({ routeDef: ROUTE, route, terrain, branchLines }) : null;
        const cfg = streamingConfig(qualityRef.current);

        sceneryStreamer = createWorldStreamer({
          minCell: info.sceneryMinCell,
          maxCell: info.sceneryMaxCell,
          cellLengthM: SCENERY_CELL_M,
          ...cfg,
          jumpThresholdM: 150,
          onRequest(cellIndex, reqToken) {
            client
              .requestCell('scenery', cellIndex)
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
            residentScenery.set(cellIndex, cellData);
            const removed = rich ? residentRich.get(cellIndex)?.removed ?? null : null;
            pools.fields.setCell(cellIndex, cellData.fields, { palette: palette.field });
            pools.ponds.setCell(cellIndex, cellData.ponds);
            pools.rocks.setCell(cellIndex, cellData.rocks, { palette: palette.rock });
            pools.kmPosts.setCell(cellIndex, cellData.kmPosts);
            applyRemovedSensitive(cellIndex, cellData, removed);
            if (nearTrees && placement) {
              const grassBuf = generateNearGrassCell(cellIndex, placement, qualityRef.current.sceneryDensity ?? 1);
              if (grassBuf) pools.nearGrass.setCell(cellIndex, grassBuf);
              else pools.nearGrass.deleteCell(cellIndex);
            }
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
            jumpThresholdM: 150,
            onRequest(cellIndex, reqToken) {
              client
                .requestCell('rich', cellIndex)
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

              residentRich.set(cellIndex, { removed: data.removed, people: data.people ?? [] });
              const sc = residentScenery.get(cellIndex);
              if (sc) applyRemovedSensitive(cellIndex, sc, data.removed);
              if (data.people?.length) peopleDirty = true;
              return cellIndex;
            },
            onEvict(cellIndex) {
              richStreams.far.deleteCell(cellIndex);
              richStreams.near.deleteCell(cellIndex);
              const prev = residentRich.get(cellIndex);
              residentRich.delete(cellIndex);
              if (prev?.people?.length) peopleDirty = true;
              const sc = residentScenery.get(cellIndex);
              if (sc) applyRemovedSensitive(cellIndex, sc, null);
            },
          });
          streamersRef.current.rich = richStreamer;
        }
      },
      tick(cameraS) {
        if (!sceneryStreamer) return { jumped: false, initialReady: false };
        const sRes = sceneryStreamer.update(cameraS);
        const rRes = richStreamer ? richStreamer.update(cameraS) : null;
        if (peopleDirty) {
          peopleDirty = false;
          const merged = [];
          for (const r of residentRich.values()) {
            if (r.people?.length) merged.push(...r.people);
          }
          setRichPeople(merged);
        }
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
  const nearGrassMaxDist = Math.min(quality.detailDistance, NEAR_GRASS_MAX_DIST);

  return (
    <group>
      <StreamedInstances pool={pools.fields} geometry={assets.unitBox} material={rough.fieldMat} maxDistance={far} receiveShadow />
      <StreamedInstances pool={pools.ponds} geometry={assets.disc} material={assets.pondMat} maxDistance={far} />
      <StreamedInstances pool={pools.roundTrees} geometry={assets.roundTree} material={rough.treeMat} maxDistance={far} />
      <StreamedInstances pool={pools.tallTrees} geometry={assets.tallTree} material={rough.treeMat} maxDistance={far} />
      <StreamedInstances pool={pools.palms} geometry={assets.palm} material={rough.treeMat} maxDistance={far} />
      <StreamedInstances pool={pools.rocks} geometry={assets.rock} material={rough.rockMat} maxDistance={far} />
      <StreamedInstances pool={pools.buildings} geometry={assets.unitBox} material={rough.buildingMat} maxDistance={far} />
      <StreamedInstances pool={pools.tanks} geometry={assets.tank} material={assets.tankMat} maxDistance={quality.detailDistance} />
      <StreamedInstances pool={pools.kmPosts} geometry={assets.unitBox} material={assets.postMat} maxDistance={quality.detailDistance} />

      {nearTrees && nearGeo && kitRes && (
        <>
          <StreamedInstances
            pool={pools.nearRoundTrees}
            geometry={nearGeo.round}
            material={kitRes.material}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          <StreamedInstances
            pool={pools.nearTallTrees}
            geometry={nearGeo.tall}
            material={kitRes.material}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          <StreamedInstances
            pool={pools.nearPalms}
            geometry={nearGeo.palm}
            material={kitRes.material}
            maxDistance={nearTreeMaxDist}
            castShadow={nearCastShadow}
            receiveShadow
          />
          {nearGrassMat && (
            <StreamedInstances
              pool={pools.nearGrass}
              geometry={nearGeo.grass}
              material={nearGrassMat}
              maxDistance={nearGrassMaxDist}
              receiveShadow
            />
          )}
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
