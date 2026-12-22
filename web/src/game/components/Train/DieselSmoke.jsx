// Exhaust smoke of the player's diesel loco (LOCOMOTIVES[id].exhaust, game.diesel.smoke): thin grey at idle, a dark puff
// each time the driver notches up. One pooled Points object: ONE draw call, only with a diesel; off on Ultra Low.
// A puff is never wider than 20% of the screen height (fill rate) and the pool follows the preset's sceneryDensity.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LOCOMOTIVES } from '../../config/gameConfig.js';
import { game, useGameValue, useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { envState } from '../../world/environment.js';
import { tunnelAt } from '../../routes/activeRoute.js';

const MAX = 260;
const PER_SECOND = 46;
const PER_METRE = 1.6; // extra puffs along the way, so the trail holds together at speed

export default function DieselSmoke() {
  const quality = useQuality();
  const exhaust = LOCOMOTIVES[useGameValue((s) => s.settings.locomotive)]?.exhaust;
  if (!exhaust || quality.forceClassic) return null;
  return <Smoke exhaust={exhaust} density={Math.min(1, Math.max(0.4, quality.sceneryDensity ?? 1))} />;
}

function Smoke({ exhaust, density }) {
  const points = useRef();
  const sim = useMemo(
    () => ({
      pos: new Float32Array(MAX * 3),
      vel: new Float32Array(MAX * 3),
      look: new Float32Array(MAX * 3), // opacity, size (m), darkness
      age: new Float32Array(MAX).fill(1e9),
      life: new Float32Array(MAX).fill(1),
      dark: new Float32Array(MAX),
      next: 0,
      carry: 0,
      at: new THREE.Vector3(),
      last: null,
    }),
    [],
  );
  const res = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(sim.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLook', new THREE.BufferAttribute(sim.look, 3).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uScale: { value: 600 }, uMaxSize: { value: 160 }, uLight: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 aLook;
        varying vec2 vLook;
        varying vec2 vSeed;
        uniform float uScale;
        uniform float uMaxSize; // px
        #include <common>
        #include <logdepthbuf_pars_vertex>
        #include <fog_pars_vertex>
        void main() {
          vLook = aLook.xz;
          float id = float(gl_VertexID);
          vSeed = fract(vec2(id * 0.7549, id * 0.5698)) * 40.0;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aLook.x > 0.0 ? min(uScale * projectionMatrix[1][1] * aLook.y / max(-mvPosition.z, 0.1), uMaxSize) : 0.0;
          gl_Position = projectionMatrix * mvPosition;
          #include <logdepthbuf_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform float uLight;
        varying vec2 vLook;
        varying vec2 vSeed;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
        }
        #include <logdepthbuf_pars_fragment>
        #include <fog_pars_fragment>
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float lump = noise(c * 5.0 + vSeed); // billows: a ragged edge and lighter and darker lumps
          float r = dot(c, c) * 4.0 * (0.75 + 0.95 * lump);
          if (r > 1.0 || dot(c, c) > 0.25) discard;
          #include <logdepthbuf_fragment>
          vec3 grey = mix(vec3(0.34, 0.33, 0.32), vec3(0.035, 0.032, 0.03), vLook.y) * uLight * (0.7 + 0.75 * lump);
          gl_FragColor = vec4(grey, (1.0 - r) * (1.0 - r) * (1.0 - smoothstep(0.7, 1.0, dot(c, c) * 4.0)) * vLook.x);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    return { geo, mat };
  }, [sim]);
  useEffect(
    () => () => {
      res.geo.dispose();
      res.mat.dispose();
    },
    [res],
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const loco = sceneRefs.locomotive;
    const d = game.diesel;
    if (dt <= 0 || !loco || !d || game.screen === 'paused') return;
    const h = state.size.height * state.gl.getPixelRatio(); // drawing-buffer height, px
    res.mat.uniforms.uScale.value = h * 0.5;
    res.mat.uniforms.uMaxSize.value = h * 0.2;
    res.mat.uniforms.uLight.value = 1 - 0.88 * envState.night;
    const pool = Math.round(MAX * density);
    const { at } = sim;
    loco.updateWorldMatrix(true, false);
    loco.localToWorld(at.set(exhaust[0], exhaust[1], exhaust[2]));
    sim.last ??= at.clone();
    const mx = at.x - sim.last.x;
    const my = at.y - sim.last.y;
    const mz = at.z - sim.last.z;
    if (mx * mx + mz * mz > 400) sim.age.fill(1e9); // the train was moved (new run): leave no trail across the map
    else if (!tunnelAt(game.renderDistance, 10)) {
      sim.carry += (PER_SECOND * dt + PER_METRE * Math.hypot(mx, mz)) * density;
      const count = Math.floor(sim.carry);
      sim.carry -= count;
      for (let j = 0; j < count; j++) {
        const f = (j + Math.random()) / count; // spread along the way the stack moved in this frame
        const i = sim.next;
        sim.next = (sim.next + 1) % pool;
        const k = i * 3;
        sim.pos[k] = sim.last.x + mx * f + (Math.random() - 0.5) * 0.16;
        sim.pos[k + 1] = sim.last.y + my * f;
        sim.pos[k + 2] = sim.last.z + mz * f + (Math.random() - 0.5) * 0.16;
        // the gas leaves upwards, harder at speed; the air it enters is standing still, so little of the train's motion stays
        sim.vel[k] = (mx / dt) * 0.55 + (Math.random() - 0.5) * 1.5;
        sim.vel[k + 1] = 2.2 + 4.2 * d.load + Math.random() * 1.2;
        sim.vel[k + 2] = (mz / dt) * 0.55 + (Math.random() - 0.5) * 1.5;
        sim.age[i] = 0;
        sim.life[i] = 1.7 + Math.random() * 1.5 + d.smoke;
        sim.dark[i] = d.smoke;
      }
    }
    sim.last.copy(at);
    let alive = 0;
    const drag = Math.exp(-dt * 1.5);
    for (let i = 0; i < MAX; i++) {
      const k = i * 3;
      if (sim.age[i] >= sim.life[i]) {
        sim.look[k] = 0;
        continue;
      }
      alive++;
      sim.age[i] += dt;
      sim.vel[k] *= drag;
      sim.vel[k + 1] = 0.5 + (sim.vel[k + 1] - 0.5) * drag; // warm gas keeps rising slowly
      sim.vel[k + 2] *= drag;
      sim.pos[k] += sim.vel[k] * dt;
      sim.pos[k + 1] += sim.vel[k + 1] * dt;
      sim.pos[k + 2] += sim.vel[k + 2] * dt;
      const t = Math.min(1, sim.age[i] / sim.life[i]);
      const dark = sim.dark[i];
      sim.look[k] = Math.min(1, 0.45 + t * 25) * (1 - t) * (1 - t) * (0.07 + 0.88 * dark);
      sim.look[k + 1] = 0.5 + Math.sqrt(t) * (1.5 + 2.4 * dark);
      sim.look[k + 2] = Math.min(1, dark * 1.3);
    }
    points.current.visible = alive > 0;
    if (alive) {
      res.geo.attributes.position.needsUpdate = true;
      res.geo.attributes.aLook.needsUpdate = true;
    }
  });
  return <points ref={points} geometry={res.geo} material={res.mat} frustumCulled={false} visible={false} renderOrder={5} />;
}
