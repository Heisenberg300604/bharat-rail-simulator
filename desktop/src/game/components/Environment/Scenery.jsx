// Trackside scenery from the route's biome kit (world/biomes.js): trees
// (round neem/peepal, tall eucalyptus, coconut palms), crop fields and ponds,
// basalt/laterite boulders, towns around the big stations, villages along the
// line, and km posts. Everything stands on the terrain (world/terrain.js) and
// keeps off roads, platforms, water, steep slopes and bridges.
// The placement is generated per 600 m cell by world/sceneryGen.js (pure, seeded
// per cell with world/cellSeed.js); this file only turns the typed buffers into
// instanced meshes.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useQuality, useGameValue } from '../../state/gameStore.js';
import { STATIONS, QUALITY_PRESETS } from '../../config/gameConfig.js';
import { ROUTE, route } from '../../routes/activeRoute.js';
import { terrain } from '../../world/terrain.js';
import { branchLines } from '../../world/trackLayout.js';
import { ModelBuilder } from '../../world/modelBuilder.js';
import { stationFacadeTexture } from '../../world/stationSigns.js';
import { onEnvironmentChange } from '../../world/environment.js';
import { biomeFor } from '../../world/biomes.js';
import ChunkedInstances from '../../world/ChunkedInstances.jsx';
import ChunkedMeshes from '../../world/ChunkedMeshes.jsx';
import { generateScenery, sceneryObjects } from '../../world/sceneryGen.js';
import { buildRichScenery, setRichPeople } from '../../world/richScenery.js';
import { makeSceneryAtlas, makeKitMaterial, kitGlow } from '../../world/sceneryAtlas.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';

const CELL = 600;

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

export default function Scenery() {
  const quality = useQuality();
  const qKey = useGameValue((s) => s.settings.quality);
  const density = quality.sceneryDensity;
  // Ultra Low (quality.forceClassic) draws Classic whatever the setting says
  const rich = useGameValue((s) => s.settings.scenery) !== 'classic' && !quality.forceClassic;

  // Classic placement, generated per 600 m cell (pure; see world/sceneryGen.js)
  const all = useMemo(() => {
    const gen = generateScenery({ routeDef: ROUTE, route, terrain, quality: { sceneryDensity: density }, settings: {}, branchLines });
    return sceneryObjects(gen);
  }, [density]);

  // Rich scenery: built on top of the classic placement (see world/richScenery.js)
  const richWorld = useMemo(() => {
    if (!rich) return null;
    const t0 = performance.now();
    const out = buildRichScenery({ routeDef: ROUTE, route, terrain, branchLines, classic: all, density });
    if (import.meta.env.DEV) console.info(`[scenery] rich world built in ${Math.round(performance.now() - t0)} ms: ${out.far.size} far + ${out.near.size} near patches, ${out.people.length} people`);
    return out;
  }, [rich, all, density]);
  useEffect(() => {
    setRichPeople(richWorld?.people ?? []);
    return () => setRichPeople([]);
  }, [richWorld]);
  const data = useMemo(() => {
    // rich mode also drops the classic items it replaced with richer models
    const removed = richWorld?.removed;
    const keep = (list) => list.filter((it) => !removed?.has(it));
    return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, keep(v)]));
  }, [all, richWorld]);
  // Low/Ultra Low (preset cheapMaterials): rough scenery uses MeshLambertMaterial (litMaterial.js);
  // a preset switch rebuilds only the materials below, not the scenery or the atlas
  const cheap = cheapFor(quality);
  const kitAtlas = useMemo(() => {
    if (!rich) return null;
    const script = STATIONS.find((st) => st.regionalScript && st.regionalScript !== 'deva')?.regionalScript ?? 'deva';
    return makeSceneryAtlas(script, QUALITY_PRESETS[qKey]?.sceneryAtlasMax);
  }, [rich, qKey]);
  useEffect(() => () => kitAtlas?.dispose(), [kitAtlas]);
  const kitRes = useMemo(() => (kitAtlas ? { atlas: kitAtlas, material: makeKitMaterial(kitAtlas, cheap, QUALITY_PRESETS[qKey]?.pbr) } : null), [kitAtlas, cheap, qKey]);
  useEffect(() => () => kitRes?.material.dispose(), [kitRes]);

  const rough = useMemo(
    () => ({
      treeMat: litMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }, cheap),
      rockMat: litMaterial({ roughness: 1, flatShading: true }, cheap),
      fieldMat: litMaterial({ roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, cheap),
      buildingMat: makeBuildingMaterial(cheap),
    }),
    [cheap],
  );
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

  useEffect(
    () =>
      onEnvironmentChange((env) => {
        windowGlow.value = 1.4 * env.lamps * env.night;
        kitGlow.value = 1.4 * env.lamps * env.night;
      }),
    [],
  );

  const far = quality.sceneryDistance;
  return (
    <group>
      <ChunkedInstances items={data.fields} geometry={assets.unitBox} material={rough.fieldMat} cellSize={CELL} maxDistance={far} receiveShadow />
      {data.ponds.length > 0 && <ChunkedInstances items={data.ponds} geometry={assets.disc} material={assets.pondMat} cellSize={CELL} maxDistance={far} />}
      <ChunkedInstances items={data.roundTrees} geometry={assets.roundTree} material={rough.treeMat} cellSize={CELL} maxDistance={far} />
      <ChunkedInstances items={data.tallTrees} geometry={assets.tallTree} material={rough.treeMat} cellSize={CELL} maxDistance={far} />
      {data.palms.length > 0 && <ChunkedInstances items={data.palms} geometry={assets.palm} material={rough.treeMat} cellSize={CELL} maxDistance={far} />}
      {data.rocks.length > 0 && <ChunkedInstances items={data.rocks} geometry={assets.rock} material={rough.rockMat} cellSize={CELL} maxDistance={far} />}
      <ChunkedInstances items={data.buildings} geometry={assets.unitBox} material={rough.buildingMat} cellSize={CELL} maxDistance={far} />
      <ChunkedInstances items={data.tanks} geometry={assets.tank} material={assets.tankMat} cellSize={CELL} maxDistance={quality.detailDistance} />
      <ChunkedInstances items={data.kmPosts} geometry={assets.unitBox} material={assets.postMat} cellSize={CELL} maxDistance={quality.detailDistance} />
      {richWorld && kitRes && (
        <>
          <ChunkedMeshes kits={richWorld.far} material={kitRes.material} maxDistance={far} />
          <ChunkedMeshes kits={richWorld.near} material={kitRes.material} maxDistance={quality.detailDistance} />
        </>
      )}
    </group>
  );
}
