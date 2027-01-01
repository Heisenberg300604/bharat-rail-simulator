// The railway: ballast, sleepers, rails (with polished rail heads) and the
// overhead electrification (OHE) for the main line and the station yards.
// 1 km track pieces are streamed off-thread via worldGenClient around the active
// camera route distance, with stride-4 Float32Array sleeper buffers fed directly
// into StreamedInstances (no 80k JS object array).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TRACK, JOURNEY, STATIONS, LEVEL_CROSSINGS, DOUBLE_LINE, ROUTE } from '../../config/gameConfig.js';
import { tunnelAt, bridgeAt } from '../../routes/activeRoute.js';
import { seededRandom } from '../../world/geometry.js';
import { terrain } from '../../world/terrain.js';
import { makeBallastTexture, makeRichBallastTexture, makeSleeperPbrMaps } from '../../world/textures.js';
import { lines, mainLine, branchLines, extraLines } from '../../world/trackLayout.js';
import ChunkedInstances, { createInstanceCells, StreamedInstances } from '../../world/ChunkedInstances.jsx';
import { useQuality, useGameValue, game } from '../../state/gameStore.js';
import { BLADE_LEN, buildTurnouts } from '../../simulation/turnouts.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { PIECE_M } from '../../world/trackGen.js';
import { createWorldStreamer } from '../../world/worldStreamer.js';
import { SLEEPER_LOD_BANDS } from '../../world/shaders/trackSplineShader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadMergedModel } from '../../world/models/loadGlbModel.js';
import { trackLoad } from '../../state/loadSettle.js';
import { assetUrl } from '../../assetUrl.js';
import { headBeam } from '../../world/glow.js';

// A1 (docs/WORLD_AND_FLEET_PLAN.md §6): the Blender cantilever mast for Rich scenery.
// Built with the mast at z = 0, the cantilever reaching +z to the track 3.6 m away and its
// arms at CONTACT_WIRE_HEIGHT / MESSENGER_HEIGHT; the back of its foundation is at z = −0.3.
const OHE_MAST_URL = assetUrl('models/lineside/ohe-mast.glb');
const OHE_MAST_BACK = -0.3;
// The model is 888 triangles; beyond this distance (m, per 150 m cell) the plain three-box mast is drawn
const OHE_MAST_LOD_M = 350;
const OHE_MAST_CELL = 150;

export const OHE_SPACING = 60;
export const MAST_UP = 3.6; // masts outside the double track: left of the up line…
export const MAST_DOWN = -5.3 - 3.6; // …and right of the down line
export const CONTACT_WIRE_HEIGHT = TRACK.railTop + 5.5;
const MESSENGER_HEIGHT = CONTACT_WIRE_HEIGHT + 1.2;
const DRAW_HZ = 6;
const SPILL_M = 90; // spilled stones (1120 triangles a patch) are a few cm across: nothing to see beyond this
const MAST_NEAR = { near: 0, far: OHE_MAST_LOD_M };
const MAST_FAR = { near: OHE_MAST_LOD_M, far: Infinity };

/** Station zones (platforms + yard) where OHE portal frames span every track. */
export function stationZones() {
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

/**
 * One 10 m patch of loose ballast spilled at the foot of the bank (rich
 * scenery, T1). Local frame as the sleepers: +X along the track, +Z outward
 * (the right-hand side; the left side is the same patch turned round),
 * z = 0 at the ballast toe, y = 0 at formation level. ~140 small chips, most
 * of them on the lower slope and the first half metre of the cess.
 */
function makeSpillPatch(top) {
  const rand = seededRandom(31);
  const rawChip = new THREE.OctahedronGeometry(1, 0);
  const chip = rawChip.index ? rawChip.toNonIndexed() : rawChip;
  const cp = chip.attributes.position;
  const COUNT = 140;
  const pos = new Float32Array(COUNT * cp.count * 3);
  const col = new Float32Array(COUNT * cp.count * 3);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const tones = [[0.24, 0.23, 0.21], [0.19, 0.18, 0.17], [0.29, 0.27, 0.24], [0.22, 0.2, 0.18], [0.15, 0.15, 0.14]];
  const slope = top / 1.15;
  let o = 0;
  for (let i = 0; i < COUNT; i++) {
    const z = -0.6 + ((rand() + rand()) / 2) * 1.05; // most near the toe
    const r = 0.02 + rand() * 0.025;
    const y = (z < 0 ? -z * slope : 0) + r * 0.25; // half-buried
    e.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    m.compose(v.set(-5 + rand() * 10, y, z), q.setFromEuler(e), new THREE.Vector3(r * (0.8 + rand() * 0.6), r * (0.4 + rand() * 0.25), r * (0.8 + rand() * 0.6)));
    const [tr, tg, tb] = tones[Math.floor(rand() * tones.length)];
    for (let k = 0; k < cp.count; k++, o += 3) {
      v.fromBufferAttribute(cp, k).applyMatrix4(m);
      pos[o] = v.x;
      pos[o + 1] = v.y;
      pos[o + 2] = v.z;
      col[o] = tr;
      col[o + 1] = tg;
      col[o + 2] = tb;
    }
  }
  chip.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals(); // non-indexed: flat facets
  return out;
}

function wrapPartGeometry(part) {
  if (!part || !part.index || part.index.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2));
  if (part.color) geo.setAttribute('color', new THREE.BufferAttribute(part.color, 3));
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
  // Rich scenery (default) gets the stone ballast and extra lines; Classic and Ultra Low keep the original
  const rich = useGameValue((s) => s.settings.scenery) !== 'classic' && !quality.forceClassic;
  const sleeperBoxDistance = quality.sleeperBoxDistance ?? quality.detailDistance;
  const pbr = !!quality.pbr;
  const wet = !!quality.wetSheen;
  const cheap = cheapFor(quality);
  const oheCastShadow = quality.shadowMode === 'full' || quality.shadowMode === 'csm';

  // Rough non-metal surfaces (ballast, concrete sleepers): PBR maps + wet sheen when enabled.
  const rough = useMemo(() => {
    const richTex = rich ? makeRichBallastTexture({ sleepers: true }) : null;
    const sleeperPbr = pbr && !cheap ? makeSleeperPbrMaps() : null;
    return {
      ballast: litMaterial(
        rich
          ? // T1 stone ballast, tinted by the vertex colours trackGen writes; sleepers painted in as below
            { map: richTex.map, bumpMap: richTex.bump, bumpScale: 1.5, vertexColors: true, roughness: 1 }
          : {
              // the sleeper pattern is painted into the ballast (plan 1B); pbr adds a stone bump map
              map: makeBallastTexture({ sleepers: true }),
              ...(pbr ? { bumpMap: makeBallastTexture({ bump: true }), bumpScale: 2 } : {}),
              roughness: 1,
            },
        cheap,
        { pbr, wet },
      ),
      spill: litMaterial({ vertexColors: true, flatShading: true, roughness: 1 }, cheap, { pbr, wet }),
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
  }, [cheap, pbr, wet, rich]);
  useEffect(
    () => () => {
      // Keep cached makeSleeperPbrMaps() textures alive across preset switches.
      rough.ballast.map?.dispose();
      rough.ballast.bumpMap?.dispose();
      rough.ballast.dispose();
      rough.sleeper.dispose();
      rough.spill.dispose();
    },
    [rough],
  );

  // Rail materials: always Standard (metallic), wired with pbr + wet sheen + N4 night headlight rail glint.
  const railMats = useMemo(() => {
    const head = litMaterial({ color: '#d6d4d0', metalness: 0.9, roughness: 0.25 }, false, { pbr, wet });
    const prevCompile = head.onBeforeCompile;
    const prevKey = head.customProgramCacheKey?.() ?? '';
    head.onBeforeCompile = (sh, renderer) => {
      prevCompile?.call(head, sh, renderer);
      Object.assign(sh.uniforms, { uBeamPos: headBeam.pos, uBeamDir: headBeam.dir, uBeamOn: headBeam.on });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRailPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRailPos = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRailPos;\nuniform vec3 uBeamPos;\nuniform vec3 uBeamDir;\nuniform float uBeamOn;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
if (uBeamOn > 0.0) {
  vec3 toRail = vRailPos - uBeamPos;
  float d = length(toRail);
  float off = 1.0 - dot(toRail / d, uBeamDir);
  float low = 1.0 - abs(normalize(cameraPosition - vRailPos).y);
  totalEmissiveRadiance += vec3(1.0, 0.95, 0.83) * uBeamOn * 1.5 * exp(-off * 60.0) * exp(-d / 260.0) * low * low;
}`,
        );
    };
    head.customProgramCacheKey = () => `${prevKey}|rail-head`;
    head.needsUpdate = true;
    return {
      rail: litMaterial({ color: '#5e5650', metalness: 0.5, roughness: 0.7 }, false, { pbr, wet }),
      head,
    };
  }, [pbr, wet]);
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
      sceneRefs.setupCsmMaterial?.(rough.spill);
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
          uploadBudgetMs: 2.5,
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

  // Rich scenery (T1): loose ballast spilled at the foot of the bank on the open line, both outer sides,
  // 10 m patches; none at stations/yards, on bridges, in tunnels or at level crossings
  const spill = useMemo(() => {
    if (!rich) return null;
    const items = [];
    const zones = stationZones();
    const rand = seededRandom(41);
    const p = {};
    const sides = [
      { lat: 3.0, out: 1, yawAdd: Math.PI }, // left of the up line (local +Z turned to the left)
      { lat: (DOUBLE_LINE ? -5.3 : 0) - 3.0, out: -1, yawAdd: 0 }, // right of the down (or only) line
    ];
    for (let s = 15; s < mainLine.length - 15; s += 10) {
      if (tunnelAt(s, 10) || bridgeAt(s, 10)) continue;
      if (zones.some((z) => s > z.from - 40 && s < z.to + 40)) continue;
      if (LEVEL_CROSSINGS.some((lc) => Math.abs(lc.s - s) < 14)) continue;
      for (const side of sides) {
        if (rand() < 0.15) continue; // gaps, so it never looks like a pattern
        const ss = s + (rand() - 0.5) * 2;
        // MT1: no loose chips under an extra line (the random draws above stay, so nothing else moves)
        if (extraLines.some((l) => ss > l.from && ss < l.to && Math.abs(l.offsetAt(ss) - side.lat) < 4.2)) continue;
        mainLine.sample(ss, p);
        // stay on the level formation: skip where the ground just beyond the toe drops or rises (bank, cutting)
        const g = terrain.groundY(ss, side.lat + side.out * 0.5);
        if (Math.abs(g - p.y) > 0.08) continue;
        items.push({ x: p.x + p.lx * side.lat, y: p.y, z: p.z + p.lz * side.lat, yaw: -p.heading + side.yawAdd });
      }
    }
    return items;
  }, [rich]);
  const spillGeo = useMemo(() => (rich ? makeSpillPatch(TRACK.ballastTop) : null), [rich]);
  useEffect(() => () => spillGeo?.dispose(), [spillGeo]);

  // OHE steel: single cantilever masts on open line, portal frames over station
  // yards, nothing inside tunnels (the wire hangs from the roof there)
  const ohe = useMemo(() => {
    const items = []; // portal frames (always boxes)
    const cant = []; // open-line cantilevers as three boxes each (Classic, and until the model loads)
    const masts = []; // the same masts as one model instance each (yaw: cantilever towards the track)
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
        for (const [mast0, track] of sides) {
          const mast = mast0;
          // MT1: an extra line on this side of the double line
          const xl = rich ? extraLines.find((l) => l.extra.base === track && s > l.from && s < l.to) : null;
          if (xl) {
            const e = xl.offsetAt(s);
            const out = Math.sign(mast0 - track); // +1: masts stand on the +lat side of this track
            const sep = Math.abs(e - track);
            if (sep >= 1.5 && sep < 6) {
              // over the turnout: the mast moves out beyond the extra line and one long box cantilever
              // carries both contact wires (the three-box style, so its length can follow the gap)
              const far = e + out * 3.6;
              items.push(at(s, far, 4.15, 0.32, 8.3, 0.32));
              items.push(at(s, (far + track) / 2, MESSENGER_HEIGHT + 0.3, 0.12, 0.12, Math.abs(far - track) + 0.6));
              items.push(at(s, track, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05));
              items.push(at(s, e, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05));
              continue;
            }
            if (sep >= 6) {
              // its own cantilever mast on the outer side of the extra line
              const xm = e + out * 3.6;
              cant.push(at(s, xm, 4.15, 0.32, 8.3, 0.32));
              cant.push(at(s, (xm + e) / 2, MESSENGER_HEIGHT + 0.3, 0.12, 0.12, 4.2));
              cant.push(at(s, e, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05));
              const xmm = at(s, xm, 0, 1, 1, 1);
              if (e > xm) xmm.yaw += Math.PI;
              masts.push(xmm);
            }
          }
          cant.push(at(s, mast, 4.15, 0.32, 8.3, 0.32));
          cant.push(at(s, (mast + track) / 2, MESSENGER_HEIGHT + 0.3, 0.12, 0.12, Math.abs(mast - track) + 0.6));
          cant.push(at(s, track, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05));
          const m = at(s, mast, 0, 1, 1, 1);
          if (track > mast) m.yaw += Math.PI; // the track is on the mast's left (lat grows to the left): turn the model round
          masts.push(m);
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
        cant.push(put(-3.6, 4.15, 0.32, 8.3, 0.32));
        cant.push(put(-1.8, MESSENGER_HEIGHT + 0.3, 0.12, 0.12, 4.2));
        cant.push(put(0, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05));
        const m = put(-3.6, 0, 1, 1, 1);
        m.yaw += Math.PI; // the branch track is on this mast's left
        masts.push(m);
      }
    }
    return { portals: items, all: [...items, ...cant], masts };
  }, [rich]);

  // Rich scenery: the Blender cantilever mast replaces the three boxes once it has loaded
  const [mastModel, setMastModel] = useState(null);
  useEffect(() => {
    if (!rich) return undefined;
    let alive = true;
    trackLoad(
      loadMergedModel(OHE_MAST_URL, { forwardAxis: 'x' })
        .then((m) => {
          // the loader centred the model on its bounding box: put the mast back at z = 0
          const parts = m.parts.map((p) => {
            const g = p.geometry.clone();
            g.computeBoundingBox();
            return { geometry: g, material: p.material, name: p.name };
          });
          let minZ = Infinity;
          parts.forEach((p) => (minZ = Math.min(minZ, p.geometry.boundingBox.min.z)));
          parts.forEach((p) => {
            p.geometry.translate(0, 0, OHE_MAST_BACK - minZ);
            p.geometry.computeBoundingSphere();
          });
          if (alive) setMastModel(parts);
          else parts.forEach((p) => p.geometry.dispose());
        })
        .catch(() => {}), // keep the boxes
    );
    return () => {
      alive = false;
    };
  }, [rich]);
  useEffect(() => () => mastModel?.forEach((p) => p.geometry.dispose()), [mastModel]);
  const useMastModel = rich && mastModel;
  // the same three boxes as `cant`, as one geometry in the model's frame (mast at z = 0, arm to +z)
  const farMast = useMemo(() => {
    const box = (sx, sy, sz, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(0, y, z);
    const parts = [
      box(0.32, 8.3, 0.32, 4.15, 0),
      box(0.12, 0.12, 4.2, MESSENGER_HEIGHT + 0.3, 1.8),
      box(0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 3.6),
    ];
    const g = mergeGeometries(parts);
    parts.forEach((q) => q.dispose());
    return g;
  }, []);
  useEffect(() => () => farMast.dispose(), [farMast]);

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
      {spill && <ChunkedInstances items={spill} geometry={spillGeo} material={rough.spill} cellSize={60} maxDistance={Math.min(quality.detailDistance, SPILL_M)} receiveShadow />}
      {useMastModel &&
        mastModel.map((part) => (
          <ChunkedInstances
            key={part.name}
            items={ohe.masts}
            geometry={part.geometry}
            material={part.material}
            cellSize={OHE_MAST_CELL}
            maxDistance={quality.sceneryDistance}
            lod={MAST_NEAR}
            castShadow={oheCastShadow}
            shadowLayer={oheCastShadow ? 1 : null}
          />
        ))}
      {useMastModel && <ChunkedInstances items={ohe.masts} geometry={farMast} material={materials.steel} cellSize={OHE_MAST_CELL} maxDistance={quality.sceneryDistance} lod={MAST_FAR} />}
      <ChunkedInstances
        items={useMastModel ? ohe.portals : ohe.all}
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
