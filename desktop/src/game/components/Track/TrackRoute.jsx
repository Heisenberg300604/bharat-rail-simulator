// The railway: ballast, sleepers, rails (with polished rail heads) and the
// overhead electrification (OHE) for the main line and the station yards.
// All lines are merged into a few meshes, so the whole railway costs only a
// handful of draw calls no matter how many tracks there are.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { TRACK, JOURNEY, STATIONS, LEVEL_CROSSINGS, DOUBLE_LINE } from '../../config/gameConfig.js';
import { tunnelAt } from '../../routes/activeRoute.js';
import { buildRibbonGeometry, mergeGeometries } from '../../world/geometry.js';
import { makeBallastTexture } from '../../world/textures.js';
import { lines, mainLine, branchLines } from '../../world/trackLayout.js';
import ChunkedInstances from '../../world/ChunkedInstances.jsx';
import { useQuality } from '../../state/gameStore.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';

const OHE_SPACING = 60;
const MAST_UP = 3.6; // masts outside the double track: left of the up line…
const MAST_DOWN = -5.3 - 3.6; // …and right of the down line
export const CONTACT_WIRE_HEIGHT = TRACK.railTop + 5.5;
const MESSENGER_HEIGHT = CONTACT_WIRE_HEIGHT + 1.2;
const half = TRACK.gauge / 2;

const ballastProfile = (top) => [
  [3.0, 0],
  [1.85, top],
  [-1.85, top],
  [-3.0, 0],
];
const railProfile = (c) => [
  [c + 0.045, TRACK.sleeperTop],
  [c + 0.032, TRACK.railTop - 0.005],
  [c - 0.032, TRACK.railTop - 0.005],
  [c - 0.045, TRACK.sleeperTop],
];
const railHeadProfile = (c) => [
  [c + 0.034, TRACK.railTop],
  [c - 0.034, TRACK.railTop],
];
const wireProfile = (y) => [
  [0.015, y + 0.015],
  [-0.015, y + 0.015],
  [-0.015, y - 0.015],
  [0.015, y - 0.015],
  [0.015, y + 0.015],
];

/** Station zones (platforms + yard) where OHE portal frames span every track. */
function stationZones() {
  return STATIONS.map((st) => {
    const yard = lines.filter((l) => l.id.startsWith(`${st.id}-`));
    const lats = st.layout.platforms.flatMap((pf) => pf.lat);
    return {
      from: Math.max(0, Math.min(st.platformStart - 30, ...yard.map((l) => l.from))),
      to: Math.max(st.platformEnd + 30, ...yard.map((l) => l.to)),
      farLat: Math.min(...lats, DOUBLE_LINE ? -5.3 : 0) - 1.5,
      nearLat: Math.max(...lats) + 0.8,
    };
  });
}

export default function TrackRoute() {
  const quality = useQuality();

  const meshes = useMemo(() => {
    const ballast = [];
    const rails = [];
    const heads = [];
    const wires = [];
    for (const line of lines) {
      const isMain = line === mainLine;
      const opts = { from: line.from, to: line.to };
      ballast.push(buildRibbonGeometry(line, ballastProfile(isMain ? TRACK.ballastTop : TRACK.ballastTop - 0.03), { ...opts, step: 5, uvScale: 3 }));
      rails.push(buildRibbonGeometry(line, railProfile(half), { ...opts, step: 3 }));
      rails.push(buildRibbonGeometry(line, railProfile(-half), { ...opts, step: 3 }));
      heads.push(buildRibbonGeometry(line, railHeadProfile(half), { ...opts, step: 3 }));
      heads.push(buildRibbonGeometry(line, railHeadProfile(-half), { ...opts, step: 3 }));
      wires.push(buildRibbonGeometry(line, wireProfile(CONTACT_WIRE_HEIGHT), { ...opts, step: 10 }));
      wires.push(buildRibbonGeometry(line, wireProfile(MESSENGER_HEIGHT), { ...opts, step: 10 }));
      // level crossings: check rails inside each running rail (51 mm flangeway) under the road
      if (line.id === 'main' || line.id === 'down') {
        for (const lc of LEVEL_CROSSINGS) {
          for (const c of [half - 0.12, -(half - 0.12)]) {
            rails.push(buildRibbonGeometry(line, railProfile(c), { from: lc.s - 6.5, to: lc.s + 6.5, step: 1 }));
          }
        }
      }
    }
    return {
      ballast: mergeGeometries(ballast),
      rails: mergeGeometries(rails),
      heads: mergeGeometries(heads),
      wires: mergeGeometries(wires),
    };
  }, []);

  // rough, non-metal surfaces: Lambert on presets with cheapMaterials (litMaterial.js), rebuilt on a preset switch
  const cheap = cheapFor(quality);
  const rough = useMemo(
    () => ({
      ballast: litMaterial({ map: makeBallastTexture(), roughness: 1 }, cheap),
      sleeper: litMaterial({ color: '#a29d93', roughness: 0.95 }, cheap),
    }),
    [cheap],
  );
  useEffect(
    () => () => {
      Object.values(rough).forEach((m) => {
        m.map?.dispose();
        m.dispose();
      });
    },
    [rough],
  );

  // metal stays MeshStandardMaterial on every preset (rail heads, wires, masts)
  const materials = useMemo(
    () => ({
      rail: new THREE.MeshStandardMaterial({ color: '#5e5650', metalness: 0.5, roughness: 0.7 }),
      head: new THREE.MeshStandardMaterial({ color: '#d6d4d0', metalness: 0.9, roughness: 0.25 }),
      wire: new THREE.MeshStandardMaterial({ color: '#3a302a', metalness: 0.6, roughness: 0.5 }),
      steel: new THREE.MeshStandardMaterial({ color: '#79808a', metalness: 0.5, roughness: 0.55 }),
      buffer: new THREE.MeshStandardMaterial({ color: '#c4161c', roughness: 0.6 }),
      unitBox: new THREE.BoxGeometry(1, 1, 1),
      sleeperBox: new THREE.BoxGeometry(0.26, 0.2, 2.75),
    }),
    [],
  );
  useEffect(
    () => () => {
      Object.values(meshes).forEach((g) => g.dispose());
      Object.values(materials).forEach((m) => {
        m.map?.dispose();
        m.dispose();
      });
    },
    [meshes, materials],
  );

  // Sleepers for every line (instanced + chunked, drawn only near the camera)
  const sleepers = useMemo(() => {
    const items = [];
    const p = {};
    for (const line of lines) {
      for (let s = line.from + 0.4; s < line.to; s += TRACK.sleeperSpacing) {
        line.sample(s, p);
        items.push({ x: p.x, y: TRACK.sleeperTop - 0.1 + p.y, z: p.z, yaw: -p.heading });
      }
    }
    return items;
  }, []);

  // OHE steel: single cantilever masts on open line, portal frames over station
  // yards, nothing inside tunnels (the wire hangs from the roof there)
  const ohe = useMemo(() => {
    const items = [];
    const zones = stationZones();
    const p = {};
    const at = (s, lat, y, sx, sy, sz) => {
      mainLine.sample(s, p);
      return { x: p.x + p.lx * lat, y: y + p.y, z: p.z + p.lz * lat, yaw: -p.heading, sx, sy, sz };
    };
    const sides = DOUBLE_LINE
      ? [
          [MAST_UP, 0],
          [MAST_DOWN, -5.3],
        ]
      : [[MAST_UP, 0]];
    for (let s = 20; s < mainLine.length; s += OHE_SPACING) {
      if (tunnelAt(s, 6)) continue;
      const zone = zones.find((z) => s >= z.from && s <= z.to);
      if (zone) {
        // a junction branch leaving the yard: widen the portal so its far post stands clear of it
        let farLat = zone.farLat;
        for (const l of branchLines) {
          if (s < l.from || s > l.to) continue;
          const o = l.offsetAt(s);
          if (o > farLat - 4.5 && o < farLat + 4.5) farLat = o - 4.5;
        }
        const span = zone.nearLat - farLat;
        items.push(at(s, zone.nearLat, 4.6, 0.45, 9.2, 0.45));
        items.push(at(s, farLat, 4.6, 0.45, 9.2, 0.45));
        items.push(at(s, (zone.nearLat + farLat) / 2, MESSENGER_HEIGHT + 0.9, 0.35, 0.6, span));
      } else {
        for (const [mast, track] of sides) {
          items.push(at(s, mast, 4.15, 0.32, 8.3, 0.32));
          items.push(at(s, (mast + track) / 2, MESSENGER_HEIGHT + 0.3, 0.12, 0.12, Math.abs(mast - track) + 0.6));
          items.push(at(s, track, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05));
        }
      }
    }
    // junction branch lines: a cantilever mast on the outer side every 60 m once clear of the yard portals
    for (const l of branchLines) {
      for (let s = l.from + 30; s < l.to; s += OHE_SPACING) {
        const z = zones.find((zz) => s >= zz.from && s <= zz.to);
        if (z && l.offsetAt(s) > z.farLat - 4.5) continue; // still under the yard's portal frames
        l.sample(s, p);
        const put = (lat, y, sx, sy, sz) => ({ x: p.x + p.lx * lat, y: y + p.y, z: p.z + p.lz * lat, yaw: -p.heading, sx, sy, sz });
        items.push(put(-3.6, 4.15, 0.32, 8.3, 0.32));
        items.push(put(-1.8, MESSENGER_HEIGHT + 0.3, 0.12, 0.12, 4.2));
        items.push(put(0, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05));
      }
    }
    return items;
  }, []);

  // Buffer stops at the end of every line that ends
  const buffers = useMemo(() => {
    const items = [];
    const p = {};
    for (const line of lines) {
      const ends = [];
      if (line.from <= 1) ends.push(2);
      if (line.to >= JOURNEY.bufferStop) ends.push(JOURNEY.bufferStop + 1.5);
      for (const s of ends) {
        line.sample(s, p);
        items.push({ x: p.x, y: TRACK.railTop + 0.6 + p.y, z: p.z, yaw: -p.heading, sx: 0.7, sy: 1.2, sz: 2.6 });
      }
    }
    return items;
  }, []);

  return (
    <group>
      <mesh geometry={meshes.ballast} material={rough.ballast} receiveShadow />
      <mesh geometry={meshes.rails} material={materials.rail} receiveShadow />
      <mesh geometry={meshes.heads} material={materials.head} />
      <mesh geometry={meshes.wires} material={materials.wire} />
      <ChunkedInstances items={sleepers} geometry={materials.sleeperBox} material={rough.sleeper}cellSize={150} maxDistance={quality.detailDistance} receiveShadow />
      <ChunkedInstances items={ohe} geometry={materials.unitBox} material={materials.steel} maxDistance={quality.sceneryDistance} />
      <ChunkedInstances items={buffers} geometry={materials.unitBox} material={materials.buffer} />
    </group>
  );
}
