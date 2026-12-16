// The railway: ballast, sleepers, rails (with polished rail heads) and the
// overhead electrification (OHE) for the main line and the station yards.
// 1 km track pieces are streamed off-thread via worldGenClient around the active
// camera route distance, with stride-4 Float32Array sleeper buffers fed directly
// into StreamedInstances (no 80k JS object array).
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TRACK, JOURNEY, STATIONS, LEVEL_CROSSINGS, DOUBLE_LINE, ROUTE } from '../../config/gameConfig.js';
import { tunnelAt } from '../../routes/activeRoute.js';
import { makeBallastTexture, makeSleeperPbrMaps } from '../../world/textures.js';
import { lines, mainLine, branchLines } from '../../world/trackLayout.js';
import ChunkedInstances, { createInstanceCells, StreamedInstances } from '../../world/ChunkedInstances.jsx';
import { useQuality, game } from '../../state/gameStore.js';
import { BLADE_LEN, buildTurnouts } from '../../simulation/turnouts.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { PIECE_M } from '../../world/trackGen.js';
import { createWorldStreamer } from '../../world/worldStreamer.js';

const OHE_SPACING = 60;
const MAST_UP = 3.6; // masts outside the double track: left of the up line…
const MAST_DOWN = -5.3 - 3.6; // …and right of the down line
export const CONTACT_WIRE_HEIGHT = TRACK.railTop + 5.5;
const MESSENGER_HEIGHT = CONTACT_WIRE_HEIGHT + 1.2;
const DRAW_HZ = 6;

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

function wrapPartGeometry(part) {
  if (!part || !part.index || part.index.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2));
  geo.setIndex(new THREE.BufferAttribute(part.index, 1));
  geo.computeBoundingSphere();
  return geo;
}

function streamingConfig(quality) {
  const span = quality.sceneryDistance;
  return {
    backMargin: Math.max(800, Math.min(1200, Math.round(span * 0.5))),
    aheadMargin: span + PIECE_M,
    lruCells: quality.lruCells ?? 12,
    uploadBudget: quality.cheapMaterials ? 1 : 2,
  };
}

export default function TrackRoute() {
  const quality = useQuality();
  const sleeperBoxDistance = quality.sleeperBoxDistance ?? quality.detailDistance;
  const pbr = !!quality.pbr;
  const wet = !!quality.wetSheen;
  const cheap = cheapFor(quality);
  const oheCastShadow = quality.shadowMode === 'full' || quality.shadowMode === 'csm';

  // Rough non-metal surfaces (ballast, concrete sleepers): PBR maps + wet sheen when enabled.
  const rough = useMemo(() => {
    const sleeperPbr = pbr && !cheap ? makeSleeperPbrMaps() : null;
    return {
      // the sleeper pattern is painted into the ballast (plan 1B); pbr adds a stone bump map
      ballast: litMaterial(
        {
          map: makeBallastTexture({ sleepers: true }),
          ...(pbr ? { bumpMap: makeBallastTexture({ bump: true }), bumpScale: 2 } : {}),
          roughness: 1,
        },
        cheap,
        { pbr, wet },
      ),
      sleeper: litMaterial(
        {
          color: '#a29d93',
          ...(sleeperPbr ? { bumpMap: sleeperPbr.bumpMap, bumpScale: 0.04, roughnessMap: sleeperPbr.roughnessMap } : {}),
          roughness: 0.95,
        },
        cheap,
        { pbr, wet },
      ),
    };
  }, [cheap, pbr, wet]);
  useEffect(
    () => () => {
      // Keep cached makeSleeperPbrMaps() textures alive across preset switches.
      rough.ballast.map?.dispose();
      rough.ballast.bumpMap?.dispose();
      rough.ballast.dispose();
      rough.sleeper.dispose();
    },
    [rough],
  );

  // Rail materials: always Standard (metallic), wired with pbr + wet sheen.
  const railMats = useMemo(
    () => ({
      rail: litMaterial({ color: '#5e5650', metalness: 0.5, roughness: 0.7 }, false, { pbr, wet }),
      head: litMaterial({ color: '#d6d4d0', metalness: 0.9, roughness: 0.25 }, false, { pbr, wet }),
    }),
    [pbr, wet],
  );
  useEffect(
    () => () => {
      railMats.rail.dispose();
      railMats.head.dispose();
    },
    [railMats],
  );

  // Static metal / geometry assets shared across presets.
  const materials = useMemo(
    () => ({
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
      Object.values(materials).forEach((m) => {
        m.map?.dispose();
        m.dispose();
      });
    },
    [materials],
  );

  const piecesGroupRef = useRef(null);
  const sleeperPool = useMemo(() => createInstanceCells(), []);
  const residentPiecesRef = useRef(new Map()); // pieceIndex -> { group, geos, meshes }
  const streamerRef = useRef(null);

  const matsBundle = useMemo(() => ({ rough, railMats, materials }), [rough, railMats, materials]);
  const matsRef = useRef(matsBundle);
  matsRef.current = matsBundle;
  const qualityRef = useRef(quality);
  qualityRef.current = quality;

  // CSM wrapping + update resident track piece materials on preset change.
  useEffect(() => {
    if (quality.shadowMode === 'csm') {
      sceneRefs.setupCsmMaterial?.(rough.ballast);
      sceneRefs.setupCsmMaterial?.(rough.sleeper);
      sceneRefs.setupCsmMaterial?.(railMats.rail);
      sceneRefs.setupCsmMaterial?.(railMats.head);
      sceneRefs.setupCsmMaterial?.(materials.wire);
      sceneRefs.setupCsmMaterial?.(materials.steel);
      sceneRefs.setupCsmMaterial?.(materials.buffer);
    }
    for (const entry of residentPiecesRef.current.values()) {
      if (entry.meshes.ballast) entry.meshes.ballast.material = rough.ballast;
      if (entry.meshes.rails) entry.meshes.rails.material = railMats.rail;
      if (entry.meshes.heads) entry.meshes.heads.material = railMats.head;
      if (entry.meshes.wires) entry.meshes.wires.material = materials.wire;
    }
  }, [rough, railMats, materials, quality.shadowMode]);

  // Update streaming window / LRU dynamically when sceneryDistance or lruCells changes.
  useEffect(() => {
    streamerRef.current?.configure(streamingConfig(quality));
  }, [quality.sceneryDistance, quality.lruCells, quality.cheapMaterials]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stream 1 km track pieces + stride-4 sleepers from worldGenClient.
  useEffect(() => {
    const wg = sceneRefs.worldGen;
    if (!wg) return undefined;

    let activeGen = -1;
    let streamer = null;

    const resetLayer = () => {
      activeGen = -1;
      if (streamer) {
        streamer.dispose();
        streamer = null;
      }
      streamerRef.current = null;
      residentPiecesRef.current.clear();
      sleeperPool.clear();
    };

    const unreg = wg.registerLayer('track', {
      onReady(info, client, gen) {
        resetLayer();
        activeGen = gen;
        const cfg = streamingConfig(qualityRef.current);
        streamer = createWorldStreamer({
          cellCount: info.trackPieces,
          cellLengthM: PIECE_M,
          minS: 0,
          maxS: info.length,
          ...cfg,
          jumpThresholdM: 150,
          onRequest(pieceIndex, reqToken, distance) {
            client
              .requestCell('track', pieceIndex, { distance })
              .then((data) => {
                if (activeGen !== gen || !streamer) return;
                streamer.markReady(pieceIndex, data, reqToken);
              })
              .catch((err) => {
                if (err?.cancelled || err?.name === 'AbortError') return;
                if (activeGen === gen && streamer) streamer.markError(pieceIndex, err, reqToken);
              });
          },
          onCancel(pieceIndex) {
            client.cancelCell('track', pieceIndex);
          },
          onUpload(pieceIndex, pieceData) {
            const { rough: rMat, railMats: rm, materials: stMat } = matsRef.current;
            const pieceGroup = new THREE.Group();
            pieceGroup.matrixAutoUpdate = false;
            const geos = [];
            const meshes = {};

            const addPart = (key, mat, receiveShadow) => {
              const geo = wrapPartGeometry(pieceData[key]);
              if (!geo) return;
              const mesh = new THREE.Mesh(geo, mat);
              mesh.matrixAutoUpdate = false;
              mesh.receiveShadow = receiveShadow;
              pieceGroup.add(mesh);
              geos.push(geo);
              meshes[key] = mesh;
            };

            addPart('ballast', rMat.ballast, true);
            addPart('rails', rm.rail, true);
            addPart('heads', rm.head, false);
            addPart('wires', stMat.wire, false);

            piecesGroupRef.current?.add(pieceGroup);
            const entry = { pieceIndex, s0: pieceIndex * PIECE_M, s1: (pieceIndex + 1) * PIECE_M, group: pieceGroup, geos, meshes };
            residentPiecesRef.current.set(pieceIndex, entry);

            if (pieceData.sleepers && pieceData.sleepers.length >= 4) {
              sleeperPool.setCell(pieceIndex, { stride4: pieceData.sleepers });
            }
            return entry;
          },
          onEvict(pieceIndex, entry) {
            sleeperPool.deleteCell(pieceIndex);
            residentPiecesRef.current.delete(pieceIndex);
            if (!entry) return;
            piecesGroupRef.current?.remove(entry.group);
            for (const g of entry.geos) g.dispose();
          },
        });
        streamerRef.current = streamer;
      },
      tick(cameraS) {
        if (!streamer) return { jumped: false, initialReady: false };
        const res = streamer.update(cameraS);
        return { jumped: res.jumped, initialReady: res.initialWindowReady };
      },
      isInitialReady() {
        return !!(streamer && streamer.initialWindowReady());
      },
      onReset: resetLayer,
    });

    return () => {
      unreg();
      resetLayer();
    };
  }, [sleeperPool]);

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

  // Animated switch blades at every turnout (2 blades per turnout, 1 InstancedMesh draw call)
  const bladeRef = useRef(null);
  const bladeGeo = useMemo(() => new THREE.BoxGeometry(BLADE_LEN, 0.08, 0.06), []);
  const bladeItems = useMemo(() => {
    const list = buildTurnouts(ROUTE).turnouts;
    const p = {};
    return list.map((t) => {
      mainLine.sample(t.sStart + BLADE_LEN * 0.5, p);
      return { id: t.id, x: p.x + p.lx * t.fromOffset, y: p.y + TRACK.railTop + 0.04, z: p.z + p.lz * t.fromOffset, heading: p.heading, lx: p.lx, lz: p.lz, dir: Math.sign(t.toOffset - t.fromOffset) || 1, lastAnim: -1 };
    });
  }, [ROUTE.id]);
  useEffect(() => () => bladeGeo.dispose(), [bladeGeo]);

  // 6 Hz (or immediate on jump > 150 m): hide out-of-range LRU track pieces cleanly.
  const cull = useRef({ acc: Infinity, lastS: -1e9 }).current;
  const _bm = useMemo(() => new THREE.Matrix4(), []);
  const _bq = useMemo(() => new THREE.Quaternion(), []);
  const _bp = useMemo(() => new THREE.Vector3(), []);
  const _bs = useMemo(() => new THREE.Vector3(1, 1, 1), []);
  const _by = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  useFrame((_state, dt) => {
    const bm = bladeRef.current;
    const turnouts = game.turnouts?.turnouts;
    if (bm && turnouts && bladeItems.length === turnouts.length) {
      let dirty = false;
      const halfG = (TRACK.gauge ?? 1.676) * 0.5;
      for (let i = 0; i < turnouts.length; i++) {
        const anim = turnouts[i].anim ?? 0;
        const item = bladeItems[i];
        if (item.lastAnim === anim) continue;
        item.lastAnim = anim;
        dirty = true;
        const swing = item.dir * anim * 0.022;
        for (let b = 0; b < 2; b++) {
          const side = b === 0 ? -halfG : halfG;
          const latShift = side + item.dir * anim * 0.09;
          _bp.set(item.x + item.lx * latShift, item.y, item.z + item.lz * latShift);
          _bq.setFromAxisAngle(_by, -item.heading + swing);
          _bm.compose(_bp, _bq, _bs);
          bm.setMatrixAt(i * 2 + b, _bm);
        }
      }
      if (dirty) bm.instanceMatrix.needsUpdate = true;
    }
    const s = sceneRefs.cameraS;
    if (s == null) return;
    const jumped = Math.abs(s - cull.lastS) > 150;
    cull.acc += dt;
    if (!jumped && cull.acc < 1 / DRAW_HZ) return;
    cull.acc = 0;
    cull.lastS = s;
    const span = quality.sceneryDistance + PIECE_M;
    for (const entry of residentPiecesRef.current.values()) {
      entry.group.visible = entry.s1 >= s - span && entry.s0 <= s + span;
    }
  });

  return (
    <group>
      <group ref={piecesGroupRef} />
      <StreamedInstances pool={sleeperPool} geometry={materials.sleeperBox} material={rough.sleeper} maxDistance={sleeperBoxDistance} receiveShadow />
      <ChunkedInstances
        items={ohe}
        geometry={materials.unitBox}
        material={materials.steel}
        maxDistance={quality.sceneryDistance}
        castShadow={oheCastShadow}
        shadowLayer={oheCastShadow ? 1 : null}
      />
      <ChunkedInstances items={buffers} geometry={materials.unitBox} material={materials.buffer} />
      {bladeItems.length > 0 && (
        <instancedMesh ref={bladeRef} args={[bladeGeo, railMats.head, bladeItems.length * 2]} frustumCulled={false} />
      )}
    </group>
  );
}
