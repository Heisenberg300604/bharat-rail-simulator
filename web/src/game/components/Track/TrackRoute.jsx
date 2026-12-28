// The railway: ballast, sleepers, rails (with polished rail heads) and the
// overhead electrification (OHE) for the main line and the station yards.
// All lines are merged into a few meshes, so the whole railway costs only a
// handful of draw calls no matter how many tracks there are.
import { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { TRACK, JOURNEY, STATIONS, LEVEL_CROSSINGS, DOUBLE_LINE } from '../../config/gameConfig.js';
import { tunnelAt, bridgeAt } from '../../routes/activeRoute.js';
import { buildRibbonGeometry, mergeGeometries, seededRandom } from '../../world/geometry.js';
import { makeBallastTexture, makeRichBallastTexture } from '../../world/textures.js';
import { lines, mainLine, branchLines, extraLines, crossoverLines } from '../../world/trackLayout.js';
import { DOWN_LINE_OFFSET } from '../../routes/stationLayouts.js';
import { terrain } from '../../world/terrain.js';
import ChunkedInstances from '../../world/ChunkedInstances.jsx';
import { game, useQuality, useGameValue } from '../../state/gameStore.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { headBeam } from '../../world/glow.js';
import { loadMergedModel } from '../../world/models/loadGlbModel.js';
import { trackLoad } from '../../state/loadSettle.js';
import { assetUrl } from '../../assetUrl.js';

// A1 (docs/WORLD_AND_FLEET_PLAN.md §6): the Blender cantilever mast for Rich scenery.
// Built with the mast at z = 0, the cantilever reaching +z to the track 3.6 m away and its
// arms at CONTACT_WIRE_HEIGHT / MESSENGER_HEIGHT; the back of its foundation is at z = −0.3.
const OHE_MAST_URL = assetUrl('models/lineside/ohe-mast.glb');
const OHE_MAST_BACK = -0.3;

export const OHE_SPACING = 60;
export const MAST_UP = 3.6; // masts outside the double track: left of the up line…
export const MAST_DOWN = -5.3 - 3.6; // …and right of the down line
export const CONTACT_WIRE_HEIGHT = TRACK.railTop + 5.5;
const MESSENGER_HEIGHT = CONTACT_WIRE_HEIGHT + 1.2;
const half = TRACK.gauge / 2;

const ballastProfile = (top) => [
  [3.0, 0],
  [1.85, top],
  [-1.85, top],
  [-3.0, 0],
];
// Rich scenery (T1): the same cross-section with extra points across the top,
// so vertex colours can darken the strip between and under the rails (brake
// dust, rust and grime) while the shoulders stay clean grey.
const richBallastProfile = (top) => [
  [3.0, 0],
  [1.85, top],
  [1.0, top],
  [0, top],
  [-1.0, top],
  [-1.85, top],
  [-3.0, 0],
];
/** Colour multiplier for the rich ballast at lateral offset lat (from the track centre). */
function ballastTint(lat) {
  const a = Math.abs(lat);
  if (a >= 2.9) return [0.9, 0.8, 0.66]; // toe: earth splashed up from the cess
  if (a >= 1.8) return [1.0, 1.0, 1.0]; // shoulder: clean stone
  if (a >= 0.9) return [0.6, 0.52, 0.45]; // outside the rails, under their edge
  return [0.36, 0.27, 0.2]; // between the rails: rust-brown grime
}
/** Adds a per-vertex colour attribute to a ribbon built from `profile`, with a slow light/dark drift along the line. */
function tintBallast(geo, profile, rand) {
  const edges = profile.length - 1;
  const n = geo.attributes.position.count;
  const rows = n / (edges * 2);
  const col = new Float32Array(n * 3);
  let drift = 1;
  for (let i = 0; i < rows; i++) {
    drift = Math.min(1.08, Math.max(0.9, drift + (rand() - 0.5) * 0.06));
    for (let e = 0; e < edges; e++) {
      for (let k = 0; k < 2; k++) {
        const v = (i * edges + e) * 2 + k;
        const t = ballastTint(profile[e + k][0]);
        col[v * 3] = t[0] * drift;
        col[v * 3 + 1] = t[1] * drift;
        col[v * 3 + 2] = t[2] * drift;
      }
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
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
  const chip = new THREE.OctahedronGeometry(1, 0).toNonIndexed();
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

const railProfile = (c) => [
  [c + 0.045, TRACK.sleeperTop],
  [c + 0.032, TRACK.railTop - 0.005],
  [c - 0.032, TRACK.railTop - 0.005],
  [c - 0.045, TRACK.sleeperTop],
];
/**
 * The polished rail head. A mirror-like strip throws the headlight away from the driver, so the shader adds what real photos show:
 * two bright lines running ahead in the beam (N4; strength is a game assumption), brighter when wet. `headBeam.on` is 0 by day.
 */
function railHeadMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: '#d6d4d0', metalness: 0.9, roughness: 0.25 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uBeamPos: headBeam.pos, uBeamDir: headBeam.dir, uBeamOn: headBeam.on });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRailPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRailPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRailPos;\nuniform vec3 uBeamPos;\nuniform vec3 uBeamDir;\nuniform float uBeamOn;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (uBeamOn > 0.0) {
  vec3 toRail = vRailPos - uBeamPos;
  float d = length(toRail);
  float off = 1.0 - dot(toRail / d, uBeamDir);
  float low = 1.0 - abs(normalize(cameraPosition - vRailPos).y); // strongest when seen along the rail
  totalEmissiveRadiance += vec3(1.0, 0.95, 0.83) * uBeamOn * 1.5 * exp(-off * 60.0) * exp(-d / 260.0) * low * low;
}`);
  };
  mat.customProgramCacheKey = () => 'brs-rail-head';
  return mat;
}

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

// MT1: the extra running lines exist only with Rich scenery (Classic keeps the double line exactly). A
// crossover the player's train is routed over (game.reception, planned with Rich scenery) stays drawn if the
// world drops to Classic mid-run, so the train never runs on missing track.
const drawnLines = (rich) => (rich ? [...lines, ...extraLines, ...crossoverLines] : game.reception ? [...lines, ...crossoverLines] : lines);

export default function TrackRoute() {
  const quality = useQuality();
  // Rich scenery (default) gets the T1 ballast; Classic and Ultra Low keep the original exactly
  const rich = useGameValue((s) => s.settings.scenery) !== 'classic' && !quality.forceClassic;
  function TurnoutBlades({ rich }) {
  const bladeRefs = useRef([]);
  const switches = useMemo(() => {
    const out = [];
    const p = {};
    const candidates = [
      ...(rich ? extraLines.map((l) => ({ s: l.from + 4, line: l, dir: 1, id: l.id })) : []),
      ...crossoverLines.map((l) => ({ s: l.from + 4, line: l, dir: 1, id: l.id })),
      ...crossoverLines.map((l) => ({ s: l.to - 4, line: l, dir: -1, id: l.id })),
    ];
    for (const c of candidates) {
      if (c.s <= 5 || c.s >= mainLine.length - 5) continue;
      mainLine.sample(c.s, p);
      out.push({
        id: c.id,
        s: c.s,
        dir: c.dir,
        x: p.x,
        y: TRACK.railTop - 0.015 + p.y,
        z: p.z,
        yaw: -p.heading,
      });
    }
    return out;
  }, [rich]);

  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1) * 3.5;
    switches.forEach((sw, idx) => {
      const grp = bladeRefs.current[idx];
      if (!grp) return;
      const rec = game.reception;
      const active = !!rec && Math.abs(rec.xFrom - sw.s) < 900 && game.train.routeDistance < rec.xTo + 120;
      const target = active ? 0.045 * sw.dir : 0;
      grp.userData.throw ??= 0;
      grp.userData.throw += (target - grp.userData.throw) * Math.min(1, step * 4);
      grp.rotation.y = grp.userData.throw;
    });
  });

  if (!switches.length) return null;
  return (
    <group>
      {switches.map((sw, i) => (
        <group
          key={`${sw.id}-${sw.s}-${i}`}
          ref={(el) => (bladeRefs.current[i] = el)}
          position={[sw.x, sw.y, sw.z]}
          rotation={[0, sw.yaw, 0]}
        >
          <mesh position={[1.8 * sw.dir, 0, half - 0.07]}>
            <boxGeometry args={[3.6, 0.06, 0.035]} />
            <meshStandardMaterial color="#c8c4be" metalness={0.85} roughness={0.25} />
          </mesh>
          <mesh position={[1.8 * sw.dir, 0, -(half - 0.07)]}>
            <boxGeometry args={[3.6, 0.06, 0.035]} />
            <meshStandardMaterial color="#c8c4be" metalness={0.85} roughness={0.25} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

  const meshes = useMemo(() => {
    const tintRand = seededRandom(23);
    const ballast = [];
    const rails = [];
    const heads = [];
    const wires = [];
    for (const line of drawnLines(rich)) {
      const isMain = line === mainLine;
      const opts = { from: line.from, to: line.to };
      const top = isMain ? TRACK.ballastTop : TRACK.ballastTop - 0.03;
      if (rich) {
        const prof = richBallastProfile(top);
        ballast.push(tintBallast(buildRibbonGeometry(line, prof, { ...opts, step: 5, uvScale: 3 }), prof, tintRand));
      } else {
        ballast.push(buildRibbonGeometry(line, ballastProfile(top), { ...opts, step: 5, uvScale: 3 }));
      }
      rails.push(buildRibbonGeometry(line, railProfile(half), { ...opts, step: 3 }));
      rails.push(buildRibbonGeometry(line, railProfile(-half), { ...opts, step: 3 }));
      heads.push(buildRibbonGeometry(line, railHeadProfile(half), { ...opts, step: 3 }));
      heads.push(buildRibbonGeometry(line, railHeadProfile(-half), { ...opts, step: 3 }));
      wires.push(buildRibbonGeometry(line, wireProfile(CONTACT_WIRE_HEIGHT), { ...opts, step: 10 }));
      wires.push(buildRibbonGeometry(line, wireProfile(MESSENGER_HEIGHT), { ...opts, step: 10 }));
      // level crossings: check rails inside each running rail (51 mm flangeway) under the road
      if (line.id === 'main' || line.id === 'down' || line.extra) {
        for (const lc of LEVEL_CROSSINGS) {
          if (lc.s < line.from + 8 || lc.s > line.to - 8) continue;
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
  }, [rich]);

  // rough, non-metal surfaces: Lambert on presets with cheapMaterials (litMaterial.js), rebuilt on a preset switch
  const cheap = cheapFor(quality);
  const rough = useMemo(() => {
    let ballast;
    if (rich) {
      const tex = makeRichBallastTexture();
      ballast = litMaterial({ map: tex.map, bumpMap: tex.bump, bumpScale: 1.5, vertexColors: true, roughness: 1 }, cheap);
    } else {
      ballast = litMaterial({ map: makeBallastTexture(), roughness: 1 }, cheap);
    }
    return {
      ballast,
      sleeper: litMaterial({ color: '#a29d93', roughness: 0.95 }, cheap),
      spill: litMaterial({ vertexColors: true, flatShading: true, roughness: 1 }, cheap),
    };
  }, [cheap, rich]);
  useEffect(
    () => () => {
      Object.values(rough).forEach((m) => {
        m.map?.dispose();
        m.bumpMap?.dispose();
        m.dispose();
      });
    },
    [rough],
  );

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

  // metal stays MeshStandardMaterial on every preset (rail heads, wires, masts)
  const materials = useMemo(
    () => ({
      rail: new THREE.MeshStandardMaterial({ color: '#5e5650', metalness: 0.5, roughness: 0.7 }),
      head: railHeadMaterial(),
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
    for (const line of drawnLines(rich)) {
      for (let s = line.from + 0.4; s < line.to; s += TRACK.sleeperSpacing) {
        line.sample(s, p);
        // MT4 crossover: where it still lies over a main line, that line's sleepers carry it
        if (line.crossover && (Math.abs(p.offset) < 2 || Math.abs(p.offset - DOWN_LINE_OFFSET) < 2)) continue;
        items.push({ x: p.x, y: TRACK.sleeperTop - 0.1 + p.y, z: p.z, yaw: -p.heading });
      }
    }
    return items;
  }, [rich]);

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
      {spill && <ChunkedInstances items={spill} geometry={spillGeo} material={rough.spill} cellSize={150} maxDistance={Math.min(quality.detailDistance, 300)} receiveShadow />}
      <ChunkedInstances items={useMastModel ? ohe.portals : ohe.all} geometry={materials.unitBox} material={materials.steel} maxDistance={quality.sceneryDistance} />
      {useMastModel &&
        mastModel.map((part) => <ChunkedInstances key={part.name} items={ohe.masts} geometry={part.geometry} material={part.material} cellSize={600} maxDistance={quality.sceneryDistance} />)}
      <ChunkedInstances items={buffers} geometry={materials.unitBox} material={materials.buffer} />
      
    </group>
  );
}
