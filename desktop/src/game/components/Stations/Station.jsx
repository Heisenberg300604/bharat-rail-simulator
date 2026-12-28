// An original, generic Indian station built from a layout preset (see
// routes/stationLayouts.js): a big terminus with four platform faces, a
// wayside halt, or a single-line crossing station. Canopies, lamp posts,
// benches, a foot-over-bridge (FOB), the station building in the route's
// regional colours, and yellow name boards (regional script / Hindi / English).
// All static parts are merged by ModelBuilder into ~3 draw calls per station.
import { useEffect, useMemo, useState } from 'react';
import { loadMergedModel } from '../../world/models/loadGlbModel.js';
import { trackLoad } from '../../state/loadSettle.js';
import * as THREE from 'three';
import { game, route, journeyCfg, useGameValue, useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { useStickyKeys } from '../../state/useStickyKeys.js';
import { modelLoadRadius } from '../../state/modelNeeds.js';
import { MODEL_LOAD_RADIUS_M } from '../../config/gameConfig.js';
import { PLATFORM_TOP, CANOPY_H, zOf, buildStation, buildRealStation } from '../../world/stationBuild.js';
import { buildSignAtlas, stationNoiseTexture, stationFacadeTexture, stationPlateTexture, stationStopTexture } from '../../world/stationSigns.js';
import { makeStationBoardTexture, makeFacadeGlowTexture } from '../../world/textures.js';
import { setFloorPlan } from '../../world/floorPlans.js';
import { createGlowMaterial, createPoolMaterial, makeGlowMesh, disposeGlowMaterial } from '../../world/glow.js';
import { addLampLight, litByLamps, litAtStations, setStationSpan } from '../../world/stationLight.js';
import { onEnvironmentChange } from '../../world/environment.js';
import { assetUrl } from '../../assetUrl.js';

const LIT = ['body', 'platform', 'facade', 'roof'];

export { PLATFORM_TOP, CANOPY_H };

// Wayside station building: "Indian Railway Station Building Game-Ready" by nayan
// pachori (Sketchfab; used with the author's permission — see docs/ASSET_CREDITS.md).
// 17.7 m along the track × 10.6 m deep × 7.7 m high, 1,911 triangles, 1 draw call.
// While it loads (or if it is missing) the procedural office is drawn instead.
const STATION_MODEL_URL = assetUrl('models/station/station-building.glb');
const STATION_MODEL_DEPTH = 10.56;
const STATION_MODEL_FRONT = 1; // +1: the model's +z face is its platform front (−1: its −z face)
const wrapCsmRef = (m) => {
  if (m) sceneRefs.setupCsmMaterial?.(m);
};

export default function Station({ station }) {
  const length = station.platformEnd - station.platformStart;
  const centerS = station.centerS;
  const layout = station.layout;
  const PLATFORMS = layout.platforms;
  useGameValue((s) => s.difficulty); // the stop zone size follows the difficulty
  // Realistic stations (default): RB signage, category amenities, signature buildings, sheds (world/stationBuild.js)
  const real = useGameValue((s) => s.settings.stations) !== 'classic';
  const cheap = cheapFor(useQuality()); // Low/Ultra Low: Lambert body, platform, facade
  const stops = journeyCfg.stops.filter((st) => st.stationId === station.id);
  // wayside stations use the 3D station-building model once it has loaded; it is requested once
  // the player is within MODEL_LOAD_RADIUS_M of the station: near the start on the title screen,
  // the whole route once a journey starts (checked ~1×/s, sticky)
  const near = useStickyKeys(() => (Math.abs(game.train.routeDistance - centerS) <= modelLoadRadius(game.screen, MODEL_LOAD_RADIUS_M) ? ['near'] : []), [centerS]) !== '';
  const [buildingModel, setBuildingModel] = useState(null);
  useEffect(() => {
    if (layout.building === 'grand' || (real && layout.building === 'hut')) return undefined;
    if (!near) return undefined;
    let alive = true;
    trackLoad(
      loadMergedModel(STATION_MODEL_URL, { forwardAxis: 'x' })
        .then((m) => {
          if (!alive) return;
          for (const p of m.parts) sceneRefs.setupCsmMaterial?.(p.material);
          setBuildingModel(m);
        })
        .catch(() => {}), // keep the procedural building
    ); // the loading screen waits for it (state/loadSettle.js)
    return () => {
      alive = false;
    };
  }, [layout.building, real, near]);
  const built = useMemo(() => {
    const pose = route.sample(centerS, {});
    const atlas = real ? buildSignAtlas(station) : null;
    const { geos, officeGeos, lights, floor } = real ? buildRealStation(station, atlas, { separateOffice: true }) : buildStation(length, layout, station.style, station.side, { separateOffice: true });
    if (real) for (const key of LIT) if (geos[key]) addLampLight(geos[key], lights); // N3: lamp light per corner
    if (real && officeGeos) for (const key of LIT) if (officeGeos[key]) addLampLight(officeGeos[key], lights);
    setFloorPlan(station.id, real ? 'real' : 'classic', floor); // people keep clear of it (Crowds.jsx)
    // body, platform and facade are made below (`rough`), so a preset switch rebuilds only them
    const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 });
    if (real) litByLamps(roofMat);
    const materials = {
      roof: roofMat,
      lamp: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#fff4d6', emissiveIntensity: 0.6 }),
      // every sign of the station in one atlas → one draw call (lit softly at night)
      ...(atlas ? { signs: new THREE.MeshStandardMaterial({ map: atlas.texture, roughness: 0.65, emissive: '#ffffff', emissiveMap: atlas.texture, emissiveIntensity: 0 }) } : {}),
      // ST3 coach guidance LED faces: the same atlas, unlit, so they read in daylight under the canopy (+1 draw call)
      ...(atlas && geos.led ? { led: new THREE.MeshBasicMaterial({ map: atlas.texture }) } : {}),
    };
    for (const m of Object.values(materials)) sceneRefs.setupCsmMaterial?.(m);
    // Night: glow sprites at every lamp and soft pools of light on the platforms
    const glowMat = createGlowMaterial();
    const poolMat = createPoolMaterial({ strength: 0.75, fxStrength: real ? 0.4 : 0.75 });
    const glowItems = [
      ...lights.tubes.map((l) => ({ ...l, size: 2.4, color: '#fff3dc' })),
      ...lights.posts.map((l) => ({ ...l, size: l.small ? 2.4 : 5.5, color: '#ffe7c2' })),
      ...lights.boards.map((l) => ({ ...l, size: 1.1, color: '#ff9a1f' })),
    ];
    const poolItems = [
      ...lights.tubes.map((l) => ({ x: l.x, y: PLATFORM_TOP + 0.02, z: l.z, size: 7.5, color: '#ffeccc' })),
      ...lights.posts.filter((l) => !l.small).map((l) => ({ x: l.x, y: PLATFORM_TOP + 0.02, z: l.z, size: 13, color: '#ffe2b5' })),
    ];
    const glows = makeGlowMesh(glowItems, glowMat);
    const pools = makeGlowMesh(poolItems, poolMat, { ground: true });
    // classic stations only: Realistic ones draw their boards and plates in the atlas (never built there)
    const boardTex = real ? null : makeStationBoardTexture(station.hindi, station.name, station.regional, station.regionalScript, station.msl);
    const pfTextures = real ? [] : PLATFORMS.map((pf) => stationPlateTexture(pf.id)); // shared, never disposed
    const stopTex = stops.length ? stationStopTexture() : null; // shared, never disposed
    return { pose, geos, officeGeos, lights, materials, boardTex, pfTextures, stopTex, glows, pools, atlas };
  }, [centerS, length, station, layout, PLATFORMS, stops.length, real]);

  // rough, non-metal surfaces: Lambert on presets with cheapMaterials (litMaterial.js)
  const rough = useMemo(() => {
    // platform noise and facade are shared by every station (stationSigns.js): only the materials
    // and the glow map made here are disposed; the shared maps stay alive
    const lit = real ? litByLamps : (m) => m;
    const out = {
      body: lit(litMaterial({ vertexColors: true, roughness: 0.85 }, cheap)),
      platform: lit(litMaterial({ vertexColors: true, map: stationNoiseTexture(), roughness: 0.95 }, cheap)),
      facade: lit(litMaterial({ vertexColors: true, map: stationFacadeTexture(), roughness: 0.9, emissive: '#ffffff', emissiveMap: makeFacadeGlowTexture(), emissiveIntensity: 0 }, cheap)),
    };
    for (const m of Object.values(out)) sceneRefs.setupCsmMaterial?.(m);
    return out;
  }, [cheap, real]);
  useEffect(() => {
    const roofs = built.lights.roofs;
    if (!real || !roofs?.length) return undefined;
    const zs = PLATFORMS.flatMap((pf) => pf.lat.map(zOf));
    const box = [Math.min(...roofs.map((r) => r.x0)), Math.max(...roofs.map((r) => r.x1)), Math.min(...zs), Math.max(...zs)];
    setStationSpan(station.id, { s: centerS, x: built.pose.x, y: station.elevation + CANOPY_H, z: built.pose.z, heading: built.pose.heading, box });
    return () => setStationSpan(station.id, null);
  }, [built, real, station, centerS, PLATFORMS]);
  useEffect(
    () => () => {
      Object.values(rough).forEach((m) => {
        m.emissiveMap?.dispose();
        m.dispose();
      });
    },
    [rough],
  );

  useEffect(
    () =>
      onEnvironmentChange((env) => {
        built.materials.lamp.emissiveIntensity = 0.45 + 2.4 * env.lamps;
        rough.facade.emissiveIntensity = 0.9 * env.lamps * env.night * (1 - 0.4 * (env.nightFx ?? 0));
        if (built.materials.signs) built.materials.signs.emissiveIntensity = 0.3 * env.lamps;
      }),
    [built, rough],
  );

  useEffect(
    () => () => {
      Object.values(built.geos).forEach((g) => g.dispose());
      if (built.officeGeos) Object.values(built.officeGeos).forEach((g) => g.dispose());
      Object.values(built.materials).forEach((m) => {
        m.map?.dispose();
        m.emissiveMap?.dispose();
        m.dispose();
      });
      for (const mesh of [built.glows, built.pools]) {
        disposeGlowMaterial(mesh.material);
        mesh.dispose();
      }
      built.boardTex?.dispose();
      built.atlas?.texture.dispose();
    },
    [built],
  );

  const { pose, geos } = built;
  const materials = { ...built.materials, ...rough };
  const pf1Edge = zOf(PLATFORMS[0].lat[0]);
  const canopyLen = Math.min(layout.canopy, length - 60);
  const boardW = 4.2;
  const boardH = boardW / (built.boardTex?.userData.aspect ?? 3.2);
  const pfBoardX = Math.min(60, canopyLen / 2 - 6);

  return (
    <group position={[pose.x, station.elevation, pose.z]} rotation={[0, -pose.heading, 0]}>
      {Object.entries(geos).map(([key, geo]) => (
        <mesh key={key} geometry={geo} material={materials[key]} receiveShadow castShadow={key === 'roof'} />
      ))}
      {built.officeGeos && (
        <group visible={!buildingModel}>
          {Object.entries(built.officeGeos).map(([key, geo]) => (
            <mesh key={`office-${key}`} geometry={geo} material={materials[key]} receiveShadow />
          ))}
        </group>
      )}
      {buildingModel &&
        buildingModel.parts.map((p, k) => {
          const side = station.side ?? 1;
          const zFront = zOf(PLATFORMS[0].lat[1]) - 0.6 * side; // just behind platform 1
          return (
            <mesh
              key={k}
              geometry={p.geometry}
              material={real ? litAtStations(p.material) : p.material}
              position={[0, 0, zFront - (side * STATION_MODEL_DEPTH) / 2]}
              rotation={[0, side * STATION_MODEL_FRONT > 0 ? 0 : Math.PI, 0]}
              castShadow
              receiveShadow
            />
          );
        })}
      <primitive object={built.glows} />
      <primitive object={built.pools} />

      {/* yellow name boards, double-sided, along each platform (classic stations; realistic ones draw every sign in the atlas mesh) */}
      {!real && PLATFORMS.map((pf) => {
        const zm = (zOf(pf.lat[0]) + zOf(pf.lat[1])) / 2;
        return [-length / 2 + 30, length / 2 - 30, 0].map((x) => (
          <group key={`${pf.id}${x}`} position={[x === 0 ? -40 : x, PLATFORM_TOP, zm]}>
            {[-1.7, 1.7].map((px) => (
              <mesh key={px} position={[px, 1.5 + (boardH - 1.3) / 2, 0]}>
                <boxGeometry args={[0.1, 3 + boardH - 1.3, 0.1]} />
                <meshStandardMaterial ref={wrapCsmRef} color="#2d2d2d" />
              </mesh>
            ))}
            <mesh position={[0, 2.45 + boardH / 2, 0.03]}>
              <planeGeometry args={[boardW, boardH]} />
              <meshStandardMaterial ref={wrapCsmRef} map={built.boardTex} />
            </mesh>
            <mesh position={[0, 2.45 + boardH / 2, -0.03]} rotation={[0, Math.PI, 0]}>
              <planeGeometry args={[boardW, boardH]} />
              <meshStandardMaterial ref={wrapCsmRef} map={built.boardTex} />
            </mesh>
          </group>
        ));
      })}

      {/* blue platform-number boards hanging under each canopy */}
      {!real && PLATFORMS.map((pf, i) => {
        const zm = (zOf(pf.lat[0]) + zOf(pf.lat[1])) / 2;
        return [-pfBoardX, pfBoardX].map((x) => (
          <mesh key={`${pf.id}n${x}`} position={[x, CANOPY_H - 1.0, zm]} rotation={[0, -Math.PI / 2, 0]}>
            <planeGeometry args={[1.6, 0.8]} />
            <meshStandardMaterial ref={wrapCsmRef} map={built.pfTextures[i]} side={THREE.DoubleSide} />
          </mesh>
        ));
      })}

      {/* name board on the station building, facing the tracks */}
      {real ? null : layout.building === 'grand' ? (
        <mesh position={[0, 7.2, zOf(PLATFORMS[0].lat[1]) - 1 + 0.04]}>
          <planeGeometry args={[16, 16 / (built.boardTex.userData.aspect ?? 3.2)]} />
          <meshStandardMaterial ref={wrapCsmRef} map={built.boardTex} />
        </mesh>
      ) : (
        <mesh position={[0, PLATFORM_TOP + 5.6, zOf(PLATFORMS[0].lat[1]) - 0.4]}>
          <planeGeometry args={[7, 7 / (built.boardTex.userData.aspect ?? 3.2)]} />
          <meshStandardMaterial ref={wrapCsmRef} map={built.boardTex} />
        </mesh>
      )}

      {/* STOP board and green stop zone for every halt the train makes here */}
      {stops.map((stop) => (
        <group key={stop.marker}>
          <group position={[stop.marker - centerS, PLATFORM_TOP, pf1Edge - 0.9]}>
            <mesh position={[0, 1.3, 0]}>
              <boxGeometry args={[0.1, 2.6, 0.1]} />
              <meshStandardMaterial ref={wrapCsmRef} color="#333" />
            </mesh>
            <mesh position={[-0.06, 2.9, 0]} rotation={[0, -Math.PI / 2, 0]}>
              <planeGeometry args={[1.1, 1.1]} />
              <meshStandardMaterial ref={wrapCsmRef} map={built.stopTex} emissive="#ffffff" emissiveIntensity={0.2} emissiveMap={built.stopTex} />
            </mesh>
          </group>
          <mesh position={[stop.marker - centerS, PLATFORM_TOP + 0.015, pf1Edge - 0.3]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[stop.halfLength * 2, 0.35]} />
            <meshStandardMaterial ref={wrapCsmRef} color="#2fbf5b" emissive="#2fbf5b" emissiveIntensity={0.35} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
