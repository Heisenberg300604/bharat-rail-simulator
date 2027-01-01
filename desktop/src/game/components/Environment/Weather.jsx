// Rain and lightning.
//
// Rain is one LineSegments draw call. Each drop is a short streak whose
// position is computed entirely in the vertex shader from time and the camera
// position: drops fall, wrap around a box that follows the camera, and lean
// with the camera's own velocity (the slant you see from a moving train). The
// CPU does no per-drop work at all.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { game, useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { envState, onEnvironmentChange } from '../../world/environment.js';
import { seededRandom } from '../../world/geometry.js';
import { wetUniform } from '../../world/litMaterial.js';
import { audioEngine } from '../../audio/audioEngine.js';

const BOX = 70; // metres around the camera (x/z)
const HEIGHT = 32;
// rain colour by day / at night, parsed once (the environment listener runs every frame of a transition)
const RAIN_DAY = new THREE.Color('#c9d4e0');
const RAIN_NIGHT = new THREE.Color('#7d8796');

const HEADLIGHT_COLOR = new THREE.Color('#fff2cc');
const _hlPos = new THREE.Vector3();
const _hlDir = new THREE.Vector3(0, 0, 1);

function makeRain(count) {
  const rand = seededRandom(5);
  const quadGeo = new THREE.PlaneGeometry(1, 1);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = rand();
    seeds[i * 4 + 1] = rand();
    seeds[i * 4 + 2] = rand();
    seeds[i * 4 + 3] = rand();
  }
  quadGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  quadGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCameraPos: { value: new THREE.Vector3() },
      uTrainVelocity: { value: new THREE.Vector3() },
      uWind: { value: new THREE.Vector2(0.8, 0.3) },
      uAmount: { value: 0 },
      uInner: { value: 1.2 },
      uDayFactor: { value: 1.0 },
      uHeadlightPos: { value: new THREE.Vector3(0, -1000, 0) },
      uHeadlightDir: { value: new THREE.Vector3(0, 0, -1) },
      uHeadlightIntensity: { value: 0 },
      uHeadlightColor: { value: HEADLIGHT_COLOR.clone() },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aSeed;
      uniform float uTime;
      uniform vec3 uCameraPos;
      uniform vec3 uTrainVelocity;
      uniform vec2 uWind;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vCamDist;
      void main() {
        vec3 box = vec3(48.0, 28.0, 48.0);
        vec3 rainVel = vec3(uWind.x, -(11.0 + aSeed.w * 4.0), uWind.y);
        vec3 relVel = rainVel - uTrainVelocity;
        vec3 center = mod(aSeed.xyz * box + rainVel * uTime - uCameraPos, box) - box * 0.5 + uCameraPos;

        vec3 dir = normalize(relVel);
        vec3 toCam = normalize(uCameraPos - center + vec3(0.0001));
        vec3 right = normalize(cross(dir, toCam) + vec3(0.0001, 0.0, 0.0));
        float streakLen = clamp(length(relVel) * 0.048, 0.35, 1.15);
        vec3 wp = center + right * (position.x * 0.020) + dir * (position.y * streakLen);

        vUv = uv;
        vWorldPos = wp;
        vCamDist = length(uCameraPos - wp);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>
      uniform float uAmount;
      uniform float uInner;
      uniform float uDayFactor;
      uniform vec3 uHeadlightPos;
      uniform vec3 uHeadlightDir;
      uniform float uHeadlightIntensity;
      uniform vec3 uHeadlightColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vCamDist;
      void main() {
        #include <logdepthbuf_fragment>
        float edgeX = smoothstep(0.0, 0.55, 1.0 - abs(vUv.x * 2.0 - 1.0));
        float taperY = smoothstep(0.0, 0.14, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 1.35);
        float distFade = smoothstep(uInner, uInner + 1.8, vCamDist) * (1.0 - smoothstep(20.0, 32.0, vCamDist));

        vec3 toDrop = vWorldPos - uHeadlightPos;
        float d = length(toDrop);
        float hl = smoothstep(0.88, 0.985, dot(normalize(toDrop + vec3(0.0001)), normalize(uHeadlightDir)))
                 * (1.0 / (1.0 + 0.02 * d + 0.0018 * d * d)) * uHeadlightIntensity;

        vec3 col = mix(vec3(0.16, 0.20, 0.26), vec3(0.76, 0.80, 0.85), uDayFactor) + uHeadlightColor * hl * 2.4;
        float alpha = clamp(mix(0.14, 0.44, uDayFactor) + hl * 0.55, 0.0, 0.78) * edgeX * taperY * distFade * uAmount;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
      }`,
    transparent: true,
    blending: THREE.NormalBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(quadGeo, mat, count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return mesh;
}

export default function Weather() {
  const quality = useQuality();
  const count = quality.sceneryDensity >= 1 ? 4000 : quality.sceneryDensity >= 0.7 ? 2800 : 1600;
  const rain = useMemo(() => makeRain(count), [count]);
  const camera = useThree((s) => s.camera);
  const st = useRef({ last: new THREE.Vector3(), vel: new THREE.Vector3(), nextStrike: 8, strike: -1, flashes: 0 });

  useEffect(
    () => () => {
      rain.geometry.dispose();
      rain.material.dispose();
    },
    [rain],
  );
  useEffect(
    () =>
      onEnvironmentChange((env) => {
        rain.material.uniforms.uDayFactor.value = Math.max(0, Math.min(1, 1 - env.night));
      }),
    [rain],
  );

  useFrame((state, delta) => {
    const s = st.current;
    const amount = envState.rain;
    // monsoon wet sheen (preset wetSheen, Medium+): wet materials go glossier as it rains
    wetUniform.value = quality.wetSheen ? amount : 0;
    rain.visible = amount > 0.01 && (sceneRefs.tunnelDark ?? 0) < 0.5; // no rain inside a tunnel
    if (!rain.visible) {
      envState.lightning = 0;
      return;
    }
    const dt = Math.min(delta, 0.1);
    const u = rain.material.uniforms;
    u.uTime.value = state.clock.elapsedTime;
    u.uCameraPos.value.copy(camera.position);
    // camera velocity, smoothed (cab: the train's speed)
    if (dt > 0) {
      const v = s.last.sub(camera.position).multiplyScalar(-1 / dt);
      if (v.lengthSq() < 80 * 80) s.vel.lerp(v, 0.2);
    }
    s.last.copy(camera.position);
    u.uTrainVelocity.value.copy(s.vel);
    u.uAmount.value = amount;
    u.uDayFactor.value = Math.max(0, Math.min(1, 1 - (envState.night ?? 0)));
    const mode = game.cameraMode;
    u.uInner.value = mode === 'cab' || mode === 'interior' ? 2.4 : 1.2;

    // Headlight cone illumination for night/monsoon rain
    const loco = sceneRefs.locomotive;
    if (loco && (envState.night ?? 0) > 0.15) {
      loco.getWorldPosition(_hlPos);
      _hlDir.set(0, -0.04, 1).applyQuaternion(loco.quaternion).normalize();
      _hlPos.addScaledVector(_hlDir, 10.5);
      _hlPos.y += 2.6;
      u.uHeadlightPos.value.copy(_hlPos);
      u.uHeadlightDir.value.copy(_hlDir);
      u.uHeadlightIntensity.value = (game.train?.headlight === 'off' ? 0.15 : 1.15) * (0.4 + 0.6 * (envState.night ?? 0));
    } else {
      u.uHeadlightIntensity.value = 0;
    }

    // Lightning: a bright double flash, then thunder a few seconds later
    if (game.screen !== 'playing') return;
    if (amount > 0.6) s.nextStrike -= dt; // thunderstorms only in heavy rain (L2 showers can be light)
    if (s.nextStrike <= 0) {
      s.nextStrike = 12 + Math.random() * 22;
      s.strike = 0;
      s.flashes = 1 + (Math.random() < 0.6 ? 1 : 0);
      const distanceKm = 0.8 + Math.random() * 3.5;
      audioEngine.playThunder?.(distanceKm * 2.9, Math.min(1, 1.6 / distanceKm));
    }
    if (s.strike >= 0) {
      s.strike += dt;
      const k = s.strike;
      let f = Math.exp(-k * 14);
      if (s.flashes > 1) f = Math.max(f, k > 0.18 ? Math.exp(-(k - 0.18) * 10) * 0.8 : 0);
      envState.lightning = f;
      if (k > 1.2) {
        s.strike = -1;
        envState.lightning = 0;
      }
    }
  });

  return <primitive object={rain} />;
}
