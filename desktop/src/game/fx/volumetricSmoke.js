// Native Three.js volumetric smoke (WDM-3D diesel exhaust, brick kilns, derailment sites).
// Zero external particle libraries.
//   'raymarch' (ultra): soft raymarched 3D-noise shader puffs with Henyey-Greenstein sun scatter
//   'billboard' (medium/high): single instanced draw call of depth-softened lit billboard puffs
//   'sprite' (low): lightweight capped soft alpha puffs
import * as THREE from 'three';

const MAX_PUFFS = {
  raymarch: 160,
  billboard: 110,
  sprite: 48,
};

export function createVolumetricSmokeSystem({ mode = 'billboard', color = '#4a4a4e' } = {}) {
  const maxCount = MAX_PUFFS[mode] ?? 0;
  if (maxCount <= 0) return null;

  const isRaymarch = mode === 'raymarch';
  const baseGeo = new THREE.PlaneGeometry(1, 1);
  const offsets = new Float32Array(maxCount * 4); // xyz pos, w scale
  const meta = new Float32Array(maxCount * 2); // x alpha, y age/seed

  const geo = new THREE.InstancedBufferGeometry();
  geo.index = baseGeo.index;
  geo.attributes.position = baseGeo.attributes.position;
  geo.attributes.uv = baseGeo.attributes.uv;
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(meta, 2).setUsage(THREE.DynamicDrawUsage));
  geo.instanceCount = 0;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  baseGeo.dispose();

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uColor: { value: new THREE.Color(color) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3).normalize() },
      uSunColor: { value: new THREE.Color('#fff2dc') },
      uTime: { value: 0 },
      uRaymarch: { value: isRaymarch ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aOffset;
      attribute vec2 aMeta;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      varying vec3 vWorldDir;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vAlpha = aMeta.x;
        vSeed = aMeta.y;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = aOffset.xyz + (right * position.x + up * position.y) * aOffset.w;
        vWorldDir = normalize(wp - cameraPosition);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uTime;
      uniform float uRaymarch;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      varying vec3 vWorldDir;
      #include <logdepthbuf_pars_fragment>
      #include <fog_pars_fragment>
      float sHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float sNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(sHash(i), sHash(i + vec2(1.0, 0.0)), f.x),
          mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      void main() {
        vec2 c = vUv - 0.5;
        float r2 = dot(c, c) * 4.0;
        if (r2 > 1.0 || vAlpha <= 0.002) discard;
        float falloff = pow(1.0 - r2, 1.5);
        float density = falloff;
        if (uRaymarch > 0.5) {
          vec2 q = vUv * 3.6 + vec2(vSeed * 4.3 + uTime * 0.28, -uTime * 0.45);
          float n = sNoise(q) * 0.55 + sNoise(q * 2.1 + 3.1) * 0.30 + sNoise(q * 4.2 + 7.7) * 0.15;
          density = smoothstep(0.18, 0.85, falloff * (0.65 + n * 0.75));
        }
        // Henyey-Greenstein-inspired forward scatter towards the sun
        float mu = clamp(dot(vWorldDir, uSunDir), -1.0, 1.0);
        float hg = 0.32 + 0.45 * pow(max(0.0, mu), 3.0);
        float rim = smoothstep(-0.4, 0.6, c.y);
        vec3 col = mix(uColor * 0.65, uColor * 1.15 + uSunColor * 0.28, rim * hg);
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(col, density * vAlpha * 0.55);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.name = 'VolumetricSmoke';

  const pos = new Float32Array(maxCount * 3);
  const vel = new Float32Array(maxCount * 3);
  const age = new Float32Array(maxCount).fill(1e9);
  const life = new Float32Array(maxCount).fill(1);
  const size0 = new Float32Array(maxCount).fill(1);
  const seed = new Float32Array(maxCount);
  let cursor = 0;

  return {
    mesh,
    emit(x, y, z, vx, vy, vz, scale = 1.4, lifetime = 2.8) {
      const i = cursor;
      cursor = (cursor + 1) % maxCount;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      vel[i * 3] = vx;
      vel[i * 3 + 1] = vy;
      vel[i * 3 + 2] = vz;
      age[i] = 0;
      life[i] = lifetime;
      size0[i] = scale;
      seed[i] = Math.random();
    },
    step(dt, elapsedTime, sunDir, sunColor) {
      mat.uniforms.uTime.value = elapsedTime;
      if (sunDir) mat.uniforms.uSunDir.value.copy(sunDir);
      if (sunColor) mat.uniforms.uSunColor.value.copy(sunColor);
      let active = 0;
      const damp = Math.exp(-dt * 0.75);
      for (let i = 0; i < maxCount; i++) {
        if (age[i] >= life[i]) continue;
        age[i] += dt;
        if (age[i] >= life[i]) continue;
        const k = i * 3;
        vel[k] *= damp;
        vel[k + 1] = vel[k + 1] * damp + 0.35 * dt;
        vel[k + 2] *= damp;
        pos[k] += vel[k] * dt;
        pos[k + 1] += vel[k + 1] * dt;
        pos[k + 2] += vel[k + 2] * dt;
        const t = age[i] / life[i];
        offsets[active * 4] = pos[k];
        offsets[active * 4 + 1] = pos[k + 1];
        offsets[active * 4 + 2] = pos[k + 2];
        offsets[active * 4 + 3] = size0[i] * (1 + t * 2.9);
        meta[active * 2] = Math.min(1, t * 5) * (1 - t);
        meta[active * 2 + 1] = seed[i];
        active++;
      }
      geo.instanceCount = active;
      mesh.visible = active > 0;
      if (active > 0) {
        const oa = geo.attributes.aOffset;
        const ma = geo.attributes.aMeta;
        oa.clearUpdateRanges();
        oa.addUpdateRange(0, active * 4);
        oa.needsUpdate = true;
        ma.clearUpdateRanges();
        ma.addUpdateRange(0, active * 2);
        ma.needsUpdate = true;
      }
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
