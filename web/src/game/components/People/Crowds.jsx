// People: passengers waiting on every platform face, walkers pacing the
// platforms, people on the benches, red-shirted porters with head-loads,
// customers at the chai stall, bystanders waiting at the level-crossing gates,
// and village children who wave when the train goes by.
//
// Each group is a single InstancedMesh animated on the GPU (see
// world/models/people.js). The CPU only updates three uniforms per frame and
// hides groups that are far from the camera.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { game, route, useGameValue, useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { STATIONS, DOWN_LINE_OFFSET, DOUBLE_LINE, LEVEL_CROSSINGS, TUNNELS, BRIDGES } from '../../config/gameConfig.js';
import { mainLine } from '../../world/trackLayout.js';
import { terrain } from '../../world/terrain.js';
import { seededRandom } from '../../world/geometry.js';
import { onEnvironmentChange } from '../../world/environment.js';
import { buildPersonGeometry, createPeopleMaterial, makeCrowdMesh, randomPerson, ANIM } from '../../world/models/people.js';
import { getRichPeople, subscribeRichPeople } from '../../world/richScenery.js';
import { PLATFORM_TOP } from '../Stations/Station.jsx';
import { platformSpan } from '../../routes/stationLayouts.js';

const zOf = (lat) => -lat; // station-local frame: x along the track, z to the right
const faceZ = (dir) => (dir > 0 ? -Math.PI / 2 : Math.PI / 2); // yaw that turns local +X towards ±Z

function stationPeople(station, density, seed) {
  const rand = seededRandom(seed);
  const L = station.platformEnd - station.platformStart;
  const canopy = Math.min(station.layout.canopy, L - 60);
  const busy = station.crowd ?? (station.size === 'major' ? 0.95 : 0.75);
  const out = [];
  const y = PLATFORM_TOP;
  const TRACK_Z = [0, ...(DOUBLE_LINE ? [DOWN_LINE_OFFSET] : []), ...station.layout.tracks.map((t) => t.offset)].map(zOf);
  const PLATFORMS = station.layout.platforms;

  for (const [pfIndex, pf] of PLATFORMS.entries()) {
    const [px0, px1] = platformSpan(station, pfIndex); // Kharagpur: only PF1 is the long one
    const z0 = Math.min(zOf(pf.lat[0]), zOf(pf.lat[1]));
    const z1 = Math.max(zOf(pf.lat[0]), zOf(pf.lat[1]));
    const zm = (z0 + z1) / 2;
    const edges = [z0, z1].filter((e) => TRACK_Z.some((tz) => Math.abs(tz - e) < 2.5));

    // 1. Waiting passengers in little groups behind the yellow line, facing the track
    for (const edge of edges) {
      const inward = edge === z0 ? 1 : -1;
      const groups = Math.round(18 * density * busy);
      for (let g = 0; g < groups; g++) {
        const cx = (rand() - 0.5) * canopy * 1.15;
        const n = 1 + Math.floor(rand() * 3);
        for (let k = 0; k < n; k++) {
          const person = randomPerson(rand);
          const chatting = n > 1 && rand() < 0.35;
          out.push({
            x: cx + (rand() - 0.5) * 2.2,
            y,
            z: edge + inward * (1.15 + rand() * 0.95),
            yaw: chatting ? rand() * Math.PI * 2 : faceZ(-inward) + (rand() - 0.5) * 0.7,
            person,
            anim: person.scale < 0.75 && rand() < 0.6 ? ANIM.wave : ANIM.stand,
            phase: rand(),
          });
        }
      }
    }

    // 2. Walkers (and porters) pacing up and down between the canopy posts and the edge
    const walkers = Math.round(13 * density * busy);
    for (let i = 0; i < walkers; i++) {
      const person = randomPerson(rand, rand() < 0.18 ? 'porter' : undefined);
      const range = 18 + rand() * 60;
      const forward = rand() < 0.5;
      const lo = px0 + 12;
      const hi = px1 - 12;
      const x = forward ? lo + rand() * Math.max(1, hi - lo - range) : hi - rand() * Math.max(1, hi - lo - range);
      out.push({
        x,
        y,
        z: zm + (rand() < 0.5 ? -1 : 1) * (1.5 + rand() * 0.55),
        yaw: forward ? 0 : Math.PI,
        person,
        anim: ANIM.walk,
        speed: person.headLoad ? 0.75 + rand() * 0.25 : 0.85 + rand() * 0.6,
        range,
        phase: rand(),
      });
    }

    // 3. People sitting on the back-to-back benches
    for (let x = -canopy / 2 + 15; x < canopy / 2; x += 28) {
      for (const side of [1, -1]) {
        if (rand() > 0.6 * Math.min(1, density + 0.3)) continue;
        const n = rand() < 0.4 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const person = randomPerson(rand, rand() < 0.5 ? 'woman' : 'man');
          person.headLoad = 0;
          person.bag = 0;
          out.push({ x: x + (n === 2 ? (k - 0.5) * 0.9 : (rand() - 0.5) * 0.8), y, z: zm + side * 0.22, yaw: faceZ(side), person, anim: ANIM.sit, phase: rand() });
        }
      }
    }

    // 4. Chai stall: vendor behind the counter, a few customers
    out.push({ x: -28, y, z: zm, yaw: faceZ(1), person: randomPerson(rand, 'man'), anim: ANIM.stand, phase: rand() });
    for (let k = 0; k < Math.round(3 * density + 0.5); k++) {
      const side = rand() < 0.5 ? 1 : -1;
      out.push({ x: -28 + (rand() - 0.5) * 3.2, y, z: zm + side * (1.8 + rand() * 0.4), yaw: faceZ(-side), person: randomPerson(rand), anim: ANIM.stand, phase: rand() });
    }
  }
  return out;
}

/** Route positions of waving children (the audio plays their shouts as the train passes). */
export const KID_SPOTS = [];

/** World-space people beside the line: level-crossing bystanders and waving village kids. */
function tracksidePeople(density) {
  const rand = seededRandom(404);
  const out = [];
  const p = {};
  const at = (s, lat, person, anim) => {
    mainLine.sample(s, p);
    const x = p.x + p.lx * lat;
    const z = p.z + p.lz * lat;
    // face the track: local +X → towards lateral 0
    const dx = -p.lx * Math.sign(lat);
    const dz = -p.lz * Math.sign(lat);
    out.push({ x, y: terrain.groundY(s, lat), z, yaw: Math.atan2(-dz, dx) + (rand() - 0.5) * 0.5, person, anim, phase: rand() });
  };
  for (const lc of LEVEL_CROSSINGS) {
    // waiting at both gates, on both sides of the road
    for (const lat of [8.5, -14]) {
      for (const ds of [-5.5, 5.5]) {
        const n = 1 + Math.floor(rand() * 2 * density + 0.5);
        for (let k = 0; k < n; k++) at(lc.s + ds + (rand() - 0.5) * 2, lat + Math.sign(lat) * rand() * 2.5, randomPerson(rand), ANIM.stand);
      }
      at(lc.s + 7.5, lat, randomPerson(rand, 'child'), ANIM.wave);
    }
    // the gateman in his blue uniform, standing by the lodge facing the track
    at(lc.s - 9, 6.8, { top: '#2f4a7a', bottom: '#2f4a7a', skin: '#8d5524', sari: 0, headLoad: 0, bag: 0, scale: 1 }, ANIM.stand);
  }
  // village children by the line (never in a tunnel, on a bridge or in the sea)
  KID_SPOTS.length = 0;
  const L = mainLine.length;
  const spots = Math.round(7 * Math.max(0.5, density) * (L / 8000));
  for (let i = 0; i < spots; i++) {
    const s = 1500 + rand() * (L - 3000);
    const lat = (rand() < 0.5 ? 1 : -1) * (13 + rand() * 10);
    if (STATIONS.some((st) => s > st.platformStart - 500 && s < st.platformEnd + 500)) continue;
    if (TUNNELS.some((t) => s > t.from - 150 && s < t.to + 150) || BRIDGES.some((b) => s > b.from - 80 && s < b.to + 80)) continue;
    if (terrain.underwater(s, lat) || Math.abs(terrain.groundY(s, lat) - terrain.groundY(s, 0)) > 4) continue;
    const n = 2 + Math.floor(rand() * 3);
    if (!KID_SPOTS.includes(Math.round(s))) KID_SPOTS.push(Math.round(s));
    for (let k = 0; k < n; k++) at(s + (rand() - 0.5) * 6, lat + (rand() - 0.5) * 3, randomPerson(rand, rand() < 0.75 ? 'child' : undefined), ANIM.wave);
  }
  return out;
}

export default function Crowds() {
  const quality = useQuality();
  const enabled = useGameValue((s) => s.settings.crowd);
  const geometry = useMemo(buildPersonGeometry, []);
  const material = useMemo(createPeopleMaterial, []);
  useEffect(
    () =>
      onEnvironmentChange((env) => {
        material.userData.uniforms.uFill.value = 0.06 + 0.3 * env.lamps * env.night;
      }),
    [material],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const villagers = useSyncExternalStore(subscribeRichPeople, getRichPeople);
  const groups = useMemo(() => {
    const density = quality.crowdDensity;
    const list = STATIONS.map((st, i) => {
      const centerS = (st.platformStart + st.platformEnd) / 2;
      const pose = route.sample(centerS, {});
      const g = new THREE.Group();
      g.position.set(pose.x, st.elevation, pose.z);
      g.rotation.set(0, -pose.heading, 0);
      g.add(makeCrowdMesh(stationPeople(st, density, 100 + i), geometry, material));
      g.userData.center = new THREE.Vector3(pose.x, st.elevation, pose.z);
      g.userData.radius = 900;
      return g;
    });
    const t = new THREE.Group();
    t.add(makeCrowdMesh(tracksidePeople(density), geometry, material));
    t.userData.radius = Infinity;
    list.push(t);
    // rich scenery: villagers, shopkeepers, farmers and walkers, one crowd per 600 m patch
    const cells = new Map();
    for (const pp of villagers) {
      if (pp.anim === undefined) continue;
      const k = `${Math.floor(pp.x / 600)},${Math.floor(pp.z / 600)}`;
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(pp);
    }
    for (const people of cells.values()) {
      const g = new THREE.Group();
      g.add(makeCrowdMesh(people, geometry, material));
      const c = people.reduce((v, pp) => v.add(new THREE.Vector3(pp.x, pp.y, pp.z)), new THREE.Vector3()).multiplyScalar(1 / people.length);
      g.userData.center = c;
      g.userData.radius = Math.min(quality.detailDistance, 650) + 450;
      list.push(g);
    }
    return list;
  }, [quality.crowdDensity, quality.detailDistance, geometry, material, villagers]);
  useEffect(
    () => () => {
      for (const g of groups) for (const m of g.children) m.geometry.dispose(); // per-crowd geometry copies
    },
    [groups],
  );

  useFrame((state) => {
    const u = material.userData.uniforms;
    u.uTime.value = state.clock.elapsedTime;
    const loco = sceneRefs.locomotive;
    if (loco) u.uTrainPos.value.copy(loco.position);
    u.uTrainMoving.value = game.train.speedMps > 2 ? 1 : 0;
    const cam = state.camera.position;
    for (const g of groups) g.visible = enabled && (g.userData.radius === Infinity || cam.distanceTo(g.userData.center) < g.userData.radius);
  });

  return groups.map((g, i) => <primitive key={i} object={g} />);
}
