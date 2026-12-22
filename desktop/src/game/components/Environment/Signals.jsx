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
import { sceneRefs } from '../../state/sceneRefs.js';
import { loadMergedModel } from '../../world/models/loadGlbModel.js';
import { trackLoad } from '../../state/loadSettle.js';
import { assetUrl } from '../../assetUrl.js';
import { mainLine } from '../../world/trackLayout.js';
import { ModelBuilder } from '../../world/modelBuilder.js';
import { makePlateTexture } from '../../world/textures.js';
import { createGlowMaterial, makeGlowMesh, setGlow, disposeGlowMaterial } from '../../world/glow.js';
import ChunkedInstances from '../../world/ChunkedInstances.jsx';

const SIGNAL_MODEL_URL = assetUrl('models/lineside/signal-cls.glb');
// the model's lamp hoods are built at these heights, facing local +x — move both together
const LAMP_Y = { topYellow: 4.7, green: 4.3, yellow: 3.9, red: 3.5 };
const COLOR = { red: '#ff2414', yellow: '#ffb000', green: '#19e676' };
const FACE_X = 0.27; // in front of the hoods (local +x faces the approaching train)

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
  const posts = useMemo(() => {
    const p = {};
    return ROUTE.signals.map((def, id) => {
      mainLine.sample(def.s, p);
      // face the train that reads it: player's signals face back down the line
      const yaw = -p.heading + (def.rev ? 0 : Math.PI);
      return { id, x: p.x + p.lx * def.lat, y: p.y, z: p.z + p.lz * def.lat, yaw };
    });
  }, []);
  const res = useMemo(() => {
    const n = Math.max(1, posts.length);
    const faceMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    const faces = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 12, 10), faceMat, n * 3);
    faces.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3 * 3), 3);
    faces.frustumCulled = false;
    const glows = makeGlowMesh([], createGlowMaterial({ day: 0.8, night: 2.1 }), { maxCount: n * 3 });
    glows.frustumCulled = false;
    const plateTex = makePlateTexture('A', { bg: '#f2f2ee', fg: '#111', width: 128, height: 128, font: 'bold 96px Helvetica, Arial, sans-serif' });
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTex });
    const pTex = makePlateTexture('P', { bg: '#f2f2ee', fg: '#111', width: 128, height: 128, font: 'bold 96px Helvetica, Arial, sans-serif' });
    const pMat = new THREE.MeshStandardMaterial({ map: pTex });
    const postMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    sceneRefs.setupCsmMaterial?.(plateMat);
    sceneRefs.setupCsmMaterial?.(pMat);
    sceneRefs.setupCsmMaterial?.(postMat);
    return { faces, faceMat, glows, plateTex, plateMat, pTex, pMat, post: buildSignalPost(), postMat, plateGeo: new THREE.BoxGeometry(0.03, 0.34, 0.34) };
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
      const d = ROUTE.signals[p.id];
      if (d.rev) return;
      const kind = signalKind(d);
      if (kind !== 'auto' && kind !== 'distant') return;
      const c = Math.cos(p.yaw);
      const s = -Math.sin(p.yaw);
      out[kind === 'auto' ? 'A' : 'P'].push({ x: p.x + c * 0.2, y: p.y + 2.75, z: p.z + s * 0.2, yaw: p.yaw });
    });
    return out;
  }, [posts]);

  const seen = useRef({ obj: null, version: -1, byId: null });
  useFrame(() => {
    const st = game.signalling;
    if (!st) return;
    if (seen.current.obj === st && seen.current.version === st.version) return;
    if (seen.current.obj !== st) {
      seen.current.obj = st;
      const byId = new Map();
      for (let i = 0; i < st.up.length; i++) byId.set(st.up[i].id, st.up[i]);
      for (let i = 0; i < st.down.length; i++) byId.set(st.down[i].id, st.down[i]);
      seen.current.byId = byId;
    }
    seen.current.version = st.version;
    const byId = seen.current.byId;
    let k = 0;
    for (const p of posts) {
      const sig = byId.get(p.id);
      const lamps = litLamps(sig?.aspect ?? 'green');
      _q.setFromAxisAngle(_up, p.yaw);
      const c = Math.cos(p.yaw);
      const s = -Math.sin(p.yaw); // local +x in world = (cos yaw, 0, −sin yaw)
      for (let slot = 0; slot < lamps.length; slot++) {
        const [y, col] = lamps[slot];
        _p.set(p.x + c * FACE_X, p.y + y, p.z + s * FACE_X);
        res.faces.setMatrixAt(k, _m.compose(_p, _q, _s.set(1, 1, 1)));
        res.faces.setColorAt(k, _c.set(col));
        setGlow(res.glows, k, _p.x + c * 0.05, _p.y, _p.z + s * 0.05, 1.65, col);
        k++;
      }
      if (sig?.routeIndicator === 'diverge' && sig?.aspect !== 'red') {
        // White junction route indicator (feather) above the signal head
        _p.set(p.x + c * FACE_X, p.y + 5.25, p.z + s * FACE_X);
        res.faces.setMatrixAt(k, _m.compose(_p, _q, _s.set(0.9, 0.9, 0.9)));
        res.faces.setColorAt(k, _c.set('#f8fafc'));
        setGlow(res.glows, k, _p.x + c * 0.05, _p.y, _p.z + s * 0.05, 1.25, '#f8fafc');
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
