// Cheap night lighting.
//
// Real lights are expensive in a forward renderer: every light adds work to
// every lit pixel. So most "lights" in this game are fakes:
//   • Glow sprites — camera-facing quads with a soft radial falloff, drawn with
//     additive blending. Hundreds of them cost one draw call per layer.
//   • Light pools — flat additive discs on the ground under street/platform
//     lamps, so the platform looks lit without lighting maths.
// Both brighten automatically with the environment's `lamps` level, get
// bigger halos in fog/rain, and fade (rather than tint) into the fog.
import * as THREE from 'three';
import { onEnvironmentChange } from './environment.js';

/**
 * The player's headlight as the rails see it (N4): written by Train.jsx each frame, read by the rail-head shader
 * (TrackRoute.jsx). `on` = brightness, 0 by day, with the lamp off and on nights without the realistic look.
 */
export const headBeam = { pos: { value: new THREE.Vector3() }, dir: { value: new THREE.Vector3(1, 0, 0) }, on: { value: 0 } };

const quad = new THREE.PlaneGeometry(1, 1);
const groundQuad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

const glowVertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uHalo;
  uniform float uMinPx;
  uniform float uFacing;
  uniform float fogNear;
  uniform float fogFar;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vDepth;
  void main() {
    vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float metres = length(instanceMatrix[0].xyz);
    float size = metres * uHalo;
    float seen = 1.0;
    if (uMinPx > 0.0 && metres > 0.01) {
      // realistic night: a far lamp never shrinks below uMinPx pixels per metre of its size (picture height 900)
      float dist = length(center.xyz);
      float clear = 1.0 - smoothstep(fogNear, fogFar * 1.6, dist) * 0.7;
      // signals and train lamps shine one way (the sprite's own +x): dazzling in the beam, dark from behind
      float to = dot(normalize((modelViewMatrix * vec4(instanceMatrix[0].xyz, 0.0)).xyz), normalize(-center.xyz));
      seen = mix(1.0, smoothstep(-0.15, 0.1, to), uFacing);
      float dazzle = 1.0 + uFacing * step(1.8, metres) * 1.6 * pow(max(to, 0.0), 40.0); // headlights only
      size *= dazzle;
      size = max(size, uMinPx * metres * dazzle * clear * dist / (projectionMatrix[1][1] * 450.0));
    }
    vec4 mv = center;
    mv.xy += position.xy * size;
    // nudge towards the camera so the sprite isn't swallowed by the lamp housing
    mv.xyz += normalize(-center.xyz) * min(0.35, size * 0.25);
    vUv = uv;
    vColor = instanceColor * seen;
    vDepth = length(center.xyz); // radial, like the scene fog (GameCanvas fog_vertex)
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }`;

const glowFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform float uIntensity;
  uniform float fogNear;
  uniform float fogFar;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vDepth;
  void main() {
    #include <logdepthbuf_fragment>
    float d = length(vUv - 0.5) * 2.0;
    float core = exp(-d * d * 22.0);
    float halo = exp(-d * d * 4.0) * 0.32;
    float a = (core + halo) * (1.0 - smoothstep(0.8, 1.0, d));
    // lamps punch through fog much further than unlit objects
    float fogF = smoothstep(fogNear, fogFar * 1.6, vDepth);
    gl_FragColor = vec4(vColor * a * uIntensity * (1.0 - fogF * 0.85), 1.0);
  }`;

const poolVertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vDepth;
  uniform float uWet;
  void main() {
    vec4 at = instanceMatrix * vec4(position, 1.0);
    if (uWet > 0.0) {
      // N7: on wet ground a lamp draws out into a streak towards the eye
      vec3 mid = instanceMatrix[3].xyz;
      vec2 eye = (transpose(mat3(modelMatrix)) * (cameraPosition - (modelMatrix * vec4(mid, 1.0)).xyz)).xz;
      eye /= max(length(eye), 0.001);
      vec2 off = at.xz - mid.xz;
      at.xz += eye * uWet * (dot(off, eye) * 1.4 + length(instanceMatrix[0].xyz) * 0.35) - uWet * 0.35 * (off - eye * dot(off, eye));
    }
    vec4 mv = modelViewMatrix * at;
    vUv = uv;
    vColor = instanceColor;
    vDepth = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }`;

const poolFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform float uIntensity;
  uniform float fogNear;
  uniform float fogFar;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vDepth;
  void main() {
    #include <logdepthbuf_fragment>
    #ifdef COACH_STRIP
      // N5: light falling from a row of coach windows on both sides of the coach (the quad lies under it)
      float side = abs(vUv.y - 0.5) * 2.0;
      float ends = smoothstep(0.0, 0.05, vUv.x) * smoothstep(0.0, 0.05, 1.0 - vUv.x);
      float a = smoothstep(0.34, 0.5, side) * pow(max(0.0, 1.0 - side), 1.3) * 2.0 * ends * (0.75 + 0.25 * cos(vUv.x * 75.4));
    #else
      float d = length(vUv - 0.5) * 2.0;
      float a = pow(max(0.0, 1.0 - d), 1.8);
    #endif
    float fogF = smoothstep(fogNear, fogFar, vDepth);
    gl_FragColor = vec4(vColor * a * uIntensity * (1.0 - fogF), 1.0);
  }`;

function baseUniforms() {
  return {
    uIntensity: { value: 0 },
    uHalo: { value: 1 },
    uMinPx: { value: 0 },
    uFacing: { value: 0 },
    fogNear: { value: 300 },
    fogFar: { value: 1500 },
    fogColor: { value: new THREE.Color() }, // required by three when fog: true
    fogDensity: { value: 0 },
  };
}

/**
 * Additive glow material. Brightness = lerp(day, night, env.lamps).
 * Signal lamps use day > 0 because they are visible in daylight too.
 * minPx: on a realistic night (env.nightFx) a far lamp stays at least this many pixels wide per metre of its size.
 * facing: such a lamp shines along its own +x (setGlow `yaw`), so it is not seen from behind.
 */
export function createGlowMaterial({ day = 0, night = 1, manual = false, minPx = 0, facing = false } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: baseUniforms(),
    vertexShader: glowVertex,
    fragmentShader: glowFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
  mat.userData.unsubscribe = onEnvironmentChange((env) => {
    // manual: the owner drives uIntensity itself (e.g. a flashing tail lamp)
    if (!manual) {
      mat.uniforms.uIntensity.value = day + (night - day) * env.lamps;
      // unlit (e.g. street lamps by day): skip the draw call and its blended pixels
      mat.visible = mat.uniforms.uIntensity.value > 0.001;
    }
    mat.uniforms.uHalo.value = env.halo;
    mat.uniforms.uMinPx.value = minPx * env.nightFx;
    mat.uniforms.uFacing.value = facing ? env.nightFx : 0;
  });
  return mat;
}

/**
 * Soft additive light cone (headlight beam), pointing along +X from the
 * origin. Most visible at night and in fog/rain, where real beams scatter.
 */
export function createBeamMesh(length = 70, radius = 9) {
  const geo = new THREE.ConeGeometry(radius, length, 24, 1, true);
  geo.rotateZ(Math.PI / 2); // tip → −X, base → +X
  geo.translate(length / 2, 0, 0); // tip at the origin
  const mat = new THREE.ShaderMaterial({
    uniforms: { uIntensity: { value: 0 }, uLength: { value: length }, uFromLamp: { value: 0 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uLength;
      varying float vT;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vT = position.x / uLength;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>
      uniform float uIntensity;
      uniform float uFromLamp; // 1 = the cone starts at the lamp itself (realistic night, seen from outside)
      varying float vT;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        #include <logdepthbuf_fragment>
        float edge = pow(abs(dot(normalize(vN), normalize(vView))), 1.5);
        // scattering builds up over the first metres (and keeps the cab view clean)
        float a = pow(1.0 - clamp(vT, 0.0, 1.0), 2.2) * mix(smoothstep(0.03, 0.2, vT), smoothstep(0.0, 0.02, vT), uFromLamp) * edge * uIntensity;
        gl_FragColor = vec4(vec3(1.0, 0.96, 0.86) * a, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}

/** Additive ground light-pool material; only visible when it is actually dark. fxStrength: on a realistic night. */
export function createPoolMaterial({ strength = 1, fxStrength = strength, strip = false } = {}) {
  const mat = new THREE.ShaderMaterial({
    defines: strip ? { COACH_STRIP: '' } : {},
    uniforms: { ...baseUniforms(), uWet: { value: 0 } },
    vertexShader: poolVertex,
    fragmentShader: poolFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  mat.userData.unsubscribe = onEnvironmentChange((env) => {
    // fixed weathers: lit pools in fog/rain by day; Changing: they fade in with the haze (L2)
    const murk = env.weatherKey === 'changing' ? Math.min(1, Math.max(0, (0.8 - env.sunVisible) / 0.35)) : env.weatherKey === 'clear' ? 0 : 1;
    mat.uniforms.uIntensity.value = (strength + (fxStrength - strength) * env.nightFx) * env.lamps * Math.max(env.night, murk * (env.night * 0.5 + 0.15));
    const wet = strip ? 0 : env.rain * env.nightFx;
    mat.uniforms.uWet.value = wet;
    mat.uniforms.uIntensity.value *= 1 + 0.5 * wet;
    mat.visible = mat.uniforms.uIntensity.value > 0.001; // nothing to add by day: skip the draw
  });
  return mat;
}

export function disposeGlowMaterial(mat) {
  mat.userData.unsubscribe?.();
  mat.dispose();
}

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _c = new THREE.Color();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);

/**
 * Static glow sprites / pools. items: [{ x, y, z, size, color }].
 * For pools, size = diameter on the ground.
 */
export function makeGlowMesh(items, material, { ground = false, maxCount } = {}) {
  const count = Math.max(1, maxCount ?? items.length);
  const mesh = new THREE.InstancedMesh(ground ? groundQuad : quad, material, count);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  items.forEach((it, i) => setGlow(mesh, i, it.x, it.y, it.z, it.size, it.color, it.yaw));
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.renderOrder = 5; // after opaque geometry
  if (items.length) mesh.computeBoundingSphere();
  else mesh.frustumCulled = false;
  return mesh;
}

/** Place one flat patch `len` × `wide` m under a vehicle matrix (row-major array as in Matrix4.toArray), `y` m above its origin. */
export function setStrip(mesh, i, matrix, len, wide, y) {
  _m.fromArray(matrix).multiply(_m2.makeScale(len, 1, wide).setPosition(0, y, 0));
  mesh.setMatrixAt(i, _m);
}

/** Update one sprite (dynamic layers: vehicle lamps, signals). Call needsUpdate yourself. */
export function setGlow(mesh, i, x, y, z, size, color, yaw = 0) {
  _p.set(x, y, z);
  _q.setFromAxisAngle(_yAxis, yaw); // only `facing` lamps look at it
  _s.set(size, size, size);
  mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
  if (color !== undefined) {
    if (typeof color === 'number' || typeof color === 'string') _c.set(color);
    else _c.copy(color);
    mesh.instanceColor.setXYZ(i, _c.r, _c.g, _c.b);
  }
}
