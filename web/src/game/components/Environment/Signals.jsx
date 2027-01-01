// Colour-light signals with live aspects (simulation/signalling.js).
// Indian four-aspect head, top to bottom: yellow (the upper lamp of double
// yellow), green, yellow, red — so a double yellow shows two separated lamps.
// Automatic signals carry the white "A" marker plate, distant signals a "P"
// (permissive) marker (Signal Engineering Manual §7.1.12, §7.1.14).
//
// Draw calls for every signal on the route: posts 1 (chunked), lamp faces 1,
// glows 1, "A" plates 1 — instead of two meshes per signal.
// Rich scenery draws the post from the Blender model signal-cls.glb (one
// palette material, so still one draw call per cell); the procedural post is
// the fallback until it loads, and Classic / Ultra Low keep it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ROUTE } from '../../config/gameConfig.js';
import { game, useQuality, useGameValue } from '../../state/gameStore.js';
import { loadMergedModel } from '../../world/models/loadGlbModel.js';
import { trackLoad } from '../../state/loadSettle.js';
import { assetUrl } from '../../assetUrl.js';
import { mainLine, lines as trackLines, extraLines, haltLoopLines } from '../../world/trackLayout.js';
import { SLOW_LINE } from '../../simulation/slowLine.js';
import { ModelBuilder } from '../../world/modelBuilder.js';
import { makePlateTexture } from '../../world/textures.js';
import { createGlowMaterial, makeGlowMesh, setGlow, disposeGlowMaterial } from '../../world/glow.js';
import ChunkedInstances from '../../world/ChunkedInstances.jsx';

const SIGNAL_MODEL_URL = assetUrl('models/lineside/signal-cls.glb');
// the model's lamp hoods are built at these heights, facing local +x — move both together
const LAMP_Y = { topYellow: 4.7, green: 4.3, yellow: 3.9, red: 3.5 };
const COLOR = { red: '#ff2414', yellow: '#ffb000', green: '#19e676' };
const FACE_X = 0.27; // in front of the hoods (local +x faces the approaching train)
// FB7: junction-type route indicator (IRFCA faq-signal: five white lamps in a line at an angle, lit only for a diverging
// route): above the head, rising towards the side the route turns. Spacing and size are game values.
const INDICATOR = { lamps: 5, step: 0.17, y0: LAMP_Y.topYellow + 0.32, color: '#fff3d6', max: 2 };
const SIGNAL_CLEAR_M = 2.6; // a moved starter keeps this far from every track centre (game value)

/**
 * FB7: leaving from a loop platform, the origin's starter stands beside that loop for the run (left of it, or right
 * if the next track on the left is too close). Returns the lat, or null to leave it where the route has it.
 */
function departureStarterLat(def, dep) {
  if (!dep || def.rev || signalKind(def) !== 'starter') return null;
  const origin = ROUTE.stations[0];
  if (!(def.s >= origin.platformEnd - 5 && def.s < origin.platformEnd + 400)) return null;
  const centres = trackLines.filter((l) => def.s >= l.from && def.s <= l.to).map((l) => l.offsetAt(def.s));
  for (const lat of [dep.lat + 3.8, dep.lat - 3.8]) if (centres.every((c) => Math.abs(c - lat) >= SIGNAL_CLEAR_M)) return lat;
  return null;
}

/**
 * FB9: sent into a halt's loop, that halt's starter stands left of the loop for the run (the player's signal; nobody else
 * uses the up main there). Returns the lat, or null.
 */
function haltStarterLat(def, hl) {
  if (!hl || def.rev || def.s !== hl.starterS) return null;
  const centres = [...trackLines, ...haltLoopLines].filter((l) => def.s >= l.from && def.s <= l.to).map((l) => l.offsetAt(def.s));
  for (const lat of [hl.lat + 3.8, hl.lat - 3.8]) if (centres.every((c) => Math.abs(c - lat) >= SIGNAL_CLEAR_M)) return lat;
  return null;
}

function buildSignalPost() {
  const b = new ModelBuilder();
  b.box([-0.4, 0.4], [0, 0.6], [-0.4, 0.4], '#8c8880'); // concrete base
  b.cylinder({ radius: 0.1, length: 4.8, axis: 'y', position: [0, 2.9, 0], color: '#5c636a' }); // mast
  b.cylinder({ radius: 0.45, length: 0.08, axis: 'x', position: [0.12, 4.1, 0], color: '#1a1a1a' }); // target board
  b.box([0.08, 0.16], [3.2, 5.0], [-0.35, 0.35], '#1a1a1a');
  for (const y of Object.values(LAMP_Y)) b.cylinder({ radius: 0.1, length: 0.15, axis: 'x', position: [0.18, y, 0], color: '#2a2d30' }); // hoods
  for (const z of [-0.18, 0.18]) b.cylinder({ radius: 0.015, length: 4.6, axis: 'y', position: [-0.25, 2.8, z], color: '#7a828a' }); // ladder
  for (let y = 0.8; y <= 4.8; y += 0.4) b.cylinder({ radius: 0.012, length: 0.36, axis: 'z', position: [-0.25, y, 0], color: '#7a828a' });
  return b.build().body;
}

/** Lamps lit for an aspect: [y, colour] pairs. */
function litLamps(aspect) {
  if (aspect === 'red') return [[LAMP_Y.red, COLOR.red]];
  if (aspect === 'yellow') return [[LAMP_Y.yellow, COLOR.yellow]];
  if (aspect === 'yy') return [
    [LAMP_Y.yellow, COLOR.yellow],
    [LAMP_Y.topYellow, COLOR.yellow],
  ];
  return [[LAMP_Y.green, COLOR.green]];
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

export default function Signals() {
  const quality = useQuality();
  const rich = useGameValue((s) => s.settings.scenery) !== 'classic' && !quality.forceClassic;
  const [model, setModel] = useState(null);
  useEffect(() => {
    if (!rich || ROUTE.signals.length === 0) return undefined;
    let alive = true;
    trackLoad(
      loadMergedModel(SIGNAL_MODEL_URL, { forwardAxis: 'x' })
        .then((m) => alive && setModel(m))
        .catch(() => {}), // keep the procedural post
    );
    return () => {
      alive = false;
    };
  }, [rich]);
  // where each signal stands (route data); aspects come from game.signalling by id
  const departureId = useGameValue((s) => s.departureId); // FB7: re-placed when this run starts from another loop
  const slowLineId = useGameValue((s) => s.slowLineId); // FB8: and when this run is sent onto an up slow line
  const haltLoopId = useGameValue((s) => s.haltLoopId); // FB9: and when it is sent into a halt's loop
  const posts = useMemo(() => {
    const p = {};
    const dep = departureId ? game.departure : null;
    const slow = slowLineId ? game.slowLine : null;
    const hl = haltLoopId ? game.haltLoop : null;
    const slowTrack = slow && extraLines.find((l) => l.extra?.index === slow.lineIndex);
    const onSlow = (def) => !!slowTrack && !def.rev && slow.copies.includes(def.s);
    const place = (def, id, lat, more) => {
      mainLine.sample(def.s, p);
      // face the train that reads it: player's signals face back down the line
      const yaw = -p.heading + (def.rev ? 0 : Math.PI);
      return { id, def, x: p.x + p.lx * lat, y: p.y, z: p.z + p.lz * lat, yaw, lx: p.lx, lz: p.lz, ...more };
    };
    // FB8: the player's signals on the stretch stand left of the slow line; the main keeps its own posts (`ghostOf`)
    const slowLat = (s) => slowTrack.offsetAt(s) + SLOW_LINE.signalSide;
    // V2: a run leaving over a slid crossover has its first automatic standing beyond it (game.departure.moveSignal)
    const moved = (def) => (dep?.moveSignal && !def.rev && def.s === dep.moveSignal.from ? { ...def, s: dep.moveSignal.to } : def);
    const out = ROUTE.signals.map((d, id) => {
      const def = moved(d);
      return place(def, id, onSlow(def) ? slowLat(def.s) : departureStarterLat(def, dep) ?? haltStarterLat(def, hl) ?? def.lat);
    });
    if (slowTrack) {
      ROUTE.signals.forEach((def, id) => {
        if (onSlow(def)) out.push(place(def, id, def.lat, { ghostOf: id }));
      });
      if (slow.addExit && slow.exitId != null) out.push(place({ s: slow.exitS, rev: false }, slow.exitId, slowLat(slow.exitS)));
    }
    return out;
  }, [departureId, slowLineId, haltLoopId]);
  const res = useMemo(() => {
    const n = Math.max(1, posts.length);
    const faceMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    const slots = n * 2 + INDICATOR.lamps * INDICATOR.max; // + FB7 route indicators
    const faces = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 10, 8), faceMat, slots);
    faces.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(slots * 3), 3);
    faces.frustumCulled = false;
    const glows = makeGlowMesh([], createGlowMaterial({ day: 0.45, night: 1.5, minPx: 9, facing: true }), { maxCount: slots });
    glows.frustumCulled = false;
    const plateTex = makePlateTexture('A', { bg: '#f2f2ee', fg: '#111', width: 128, height: 128, font: 'bold 96px Helvetica, Arial, sans-serif' });
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTex });
    const pTex = makePlateTexture('P', { bg: '#f2f2ee', fg: '#111', width: 128, height: 128, font: 'bold 96px Helvetica, Arial, sans-serif' });
    const pMat = new THREE.MeshStandardMaterial({ map: pTex });
    return { faces, faceMat, glows, plateTex, plateMat, pTex, pMat, post: buildSignalPost(), postMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), plateGeo: new THREE.BoxGeometry(0.03, 0.34, 0.34) };
  }, [posts]);
  useEffect(
    () => () => {
      res.faces.geometry.dispose();
      res.faces.dispose();
      res.faceMat.dispose();
      disposeGlowMaterial(res.glows.material);
      res.glows.dispose();
      res.plateTex.dispose();
      res.plateMat.dispose();
      res.pTex.dispose();
      res.pMat.dispose();
      res.post.dispose();
      res.postMat.dispose();
      res.plateGeo.dispose();
    },
    [res],
  );

  // marker plates below the head: "A" on automatic signals, "P" on distant signals
  const plates = useMemo(() => {
    const out = { A: [], P: [] };
    posts.forEach((p) => {
      const d = p.def;
      if (d.rev) return;
      const kind = signalKind(d);
      if (kind !== 'auto' && kind !== 'distant') return;
      const c = Math.cos(p.yaw);
      const s = -Math.sin(p.yaw);
      out[kind === 'auto' ? 'A' : 'P'].push({ x: p.x + c * 0.2, y: p.y + 2.75, z: p.z + s * 0.2, yaw: p.yaw });
    });
    return out;
  }, [posts]);

  const seen = useRef({ obj: null, version: -1 });
  useFrame(() => {
    const st = game.signalling;
    if (!st) return;
    if (seen.current.obj === st && seen.current.version === st.version && seen.current.res === res) return;
    seen.current.res = res; // FB7: the posts move between runs (a new instanced mesh to fill)
    seen.current.obj = st;
    seen.current.version = st.version;
    const byId = new Map([...st.up, ...st.down].map((x) => [x.id, x]));
    let k = 0;
    for (const p of posts) {
      const sig = byId.get(p.id);
      const lamps = litLamps((p.ghostOf != null ? sig?.ghostAspect : sig?.aspect) ?? 'green'); // FB8: the main's post shows the express's aspect
      _q.setFromAxisAngle(_up, p.yaw);
      const c = Math.cos(p.yaw);
      const s = -Math.sin(p.yaw); // local +x in world = (cos yaw, 0, −sin yaw)
      for (let slot = 0; slot < 2; slot++) {
        const lamp = lamps[slot];
        if (lamp) {
          const [y, col] = lamp;
          _p.set(p.x + c * FACE_X, p.y + y, p.z + s * FACE_X);
          res.faces.setMatrixAt(k, _m.compose(_p, _q, _s.set(1, 1, 1)));
          res.faces.setColorAt(k, _c.set(col));
          setGlow(res.glows, k, _p.x + c * 0.05, _p.y, _p.z + s * 0.05, 1.3, col, p.yaw);
        } else {
          res.faces.setMatrixAt(k, _m.makeScale(0, 0, 0));
          setGlow(res.glows, k, p.x, -1000, p.z, 0.0001, '#000000');
        }
        k++;
      }
    }
    // FB7: route indicators of signals set for a diversion (at most INDICATOR.max at once)
    let lit = 0;
    for (const p of posts) {
      const sig = byId.get(p.id);
      if (p.ghostOf != null || !sig?.indicator || lit >= INDICATOR.max) continue;
      lit++;
      _q.setFromAxisAngle(_up, p.yaw);
      const c = Math.cos(p.yaw);
      const s = -Math.sin(p.yaw);
      for (let i = 1; i <= INDICATOR.lamps; i++) {
        const side = sig.indicator * INDICATOR.step * i; // + = the driver's left (the route's +lat side)
        _p.set(p.x + c * FACE_X + p.lx * side, p.y + INDICATOR.y0 + INDICATOR.step * i, p.z + s * FACE_X + p.lz * side);
        res.faces.setMatrixAt(k, _m.compose(_p, _q, _s.set(0.8, 0.8, 0.8)));
        res.faces.setColorAt(k, _c.set(INDICATOR.color));
        setGlow(res.glows, k, _p.x + c * 0.05, _p.y, _p.z + s * 0.05, 1.0, INDICATOR.color, p.yaw);
        k++;
      }
    }
    res.faces.count = k;
    res.faces.instanceMatrix.needsUpdate = true;
    res.faces.instanceColor.needsUpdate = true;
    res.glows.count = k;
    res.glows.instanceMatrix.needsUpdate = true;
    res.glows.instanceColor.needsUpdate = true;
  });

  const far = quality.sceneryDistance;
  return (
    <group>
      {rich && model ? (
        model.parts.map((part) => <ChunkedInstances key={part.name} items={posts} geometry={part.geometry} material={part.material} cellSize={600} maxDistance={far} />)
      ) : (
        <ChunkedInstances items={posts} geometry={res.post} material={res.postMat} cellSize={600} maxDistance={far} />
      )}
      {plates.A.length > 0 && <ChunkedInstances items={plates.A} geometry={res.plateGeo} material={res.plateMat} cellSize={600} maxDistance={far} />}
      {plates.P.length > 0 && <ChunkedInstances items={plates.P} geometry={res.plateGeo} material={res.pMat} cellSize={600} maxDistance={far} />}
      <primitive object={res.faces} />
      <primitive object={res.glows} />
    </group>
  );
}

/** Same classification as simulation/signalling.js (player's direction). */
function signalKind(def) {
  for (const st of ROUTE.stations) {
    if (def.s < st.platformStart && def.s > st.platformStart - 700) return 'home';
    if (def.s <= st.platformStart - 700 && def.s > st.platformStart - 2200) return 'distant';
    if (def.s >= st.platformEnd - 5 && def.s < st.platformEnd + 400) return 'starter';
  }
  return 'auto';
}
