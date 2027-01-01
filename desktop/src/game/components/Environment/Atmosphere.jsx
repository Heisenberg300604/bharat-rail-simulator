// Sky, fog, ground, lights and reflections — all driven by the time of day and
// weather (see world/environment.js).
// - EnvironmentController blends the live environment towards the chosen
//   preset and pushes it into fog, exposure, sky and lights.
// - The sky is a gradient sphere that follows the camera; its horizon colour
//   equals the fog colour, so they blend seamlessly. It also draws the sun or
//   moon disc, a warm horizon band at dawn/dusk and procedural stars at night.
//   It is drawn last, on the far plane, only where nothing else was drawn.
// - One directional "sun" (the moon at night) casts shadows only in a box near
//   the camera, so the shadow map stays sharp and cheap.
// - An environment map rendered from the current sky gives glass and paint
//   believable reflections (skipped on Low). It is re-rendered only when the
//   preset changes.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { STATIONS } from '../../config/gameConfig.js';
import { game, useGameValue, useQuality, richWorldOn } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { computeEnvironment, envState, blendEnvironment, snapEnvironment, notifyEnvironment, onEnvironmentChange } from '../../world/environment.js';
import { cityGlowAt } from '../../world/placement.js';
import { damp } from '../Cameras/cameraConstants.js';
import { swayTime } from '../../world/models/plants.js';
import { createDynamicProbe } from '../../fx/dynamicProbe.js';

// Minimum seconds between two reflection re-bakes while the weather is 'changing'
// (preset key envRebake). Each bake renders a PMREM cube (6 faces) plus a blur.
const REBAKE_MIN_S = 15;

export const HORIZON_COLOR = '#d9dccf';
// Realistic night (N6): warm urban haze on the horizon and in fog near stations
const CITY_GLOW = new THREE.Color(0.046, 0.031, 0.02);
const _city = new THREE.Color();

function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      horizon: { value: new THREE.Color(HORIZON_COLOR) },
      zenith: { value: new THREE.Color('#6a9bd0') },
      sunDir: { value: new THREE.Vector3(0.55, 0.78, 0.3).normalize() },
      sunColor: { value: new THREE.Color('#fff1d6') },
      sunVisible: { value: 1 },
      night: { value: 0 },
      stars: { value: 0 },
      time: { value: 0 },
      flash: { value: 0 },
      cloud: { value: 0 },
      fx: { value: 0 },
      city: { value: new THREE.Color(0, 0, 0) },
    },
    // The sky is drawn LAST among opaque objects (Sky: renderOrder 10) and
    // pinned to the far plane, so it fills only pixels nothing else covered and
    // early-Z skips its costly fragment shader everywhere else. It deliberately
    // does NOT include the logdepthbuf chunks (the CLAUDE.md rule for custom
    // ShaderMaterials does not apply here): its depth must be "farther than
    // everything", not its real distance.
    // - Reversed buffer (clip control 0..1, far = 0, clear 0, GREATER-EQUAL):
    //   z/w = 1e-9. Real surfaces have depth near*(far-w)/(w*(far-near)), which
    //   is below 1e-9 only within a few cm of the far plane (a larger value
    //   such as 1e-6 would wrongly hide the last ~27 m before far = 2600).
    // - Logarithmic buffer (-1..1, clear 1, LESS-EQUAL): z/w = 0.999999, window
    //   depth ~0.9999995; other objects write log2(1+w)/log2(1+far) to
    //   gl_FragDepth, which exceeds that only within ~1 cm of the far plane.
    // Both stay a hair inside the clip volume, so the sky is never clipped.
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #ifdef USE_REVERSED_DEPTH_BUFFER
          gl_Position.z = gl_Position.w * 1e-9;
        #else
          gl_Position.z = gl_Position.w * 0.999999;
        #endif
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      uniform float sunVisible;
      uniform float night;
      uniform float stars;
      uniform float time;
      uniform float flash;
      uniform float cloud;
      uniform float fx;
      uniform vec3 city;
      varying vec3 vDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float ign(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(vec3(i, 1.0));
        float b = hash(vec3(i + vec2(1.0, 0.0), 1.0));
        float c = hash(vec3(i + vec2(0.0, 1.0), 1.0));
        float e = hash(vec3(i + vec2(1.0, 1.0), 1.0));
        return mix(mix(a, b, f.x), mix(c, e, f.x), f.y);
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        // horizon: a smooth ease from the fog colour (all presets). The old pow(h, 0.5) rose
        // steeply just above the horizon, which read as a hard band at the far edge.
        vec3 col = mix(horizon, zenith, smoothstep(0.0, 0.5, h));
        col += city * exp(-h * 4.5) * (1.0 - exp(-h * 40.0)); // town light spreading up from the horizon
        // L2 cloud layer (Changing weather): a drifting noise deck; more cover = lower threshold, darker base
        float cl = 0.0;
        if (cloud > 0.0 && d.y > 0.0) {
          vec2 q = d.xz / (d.y + 0.12) * 2.6 + vec2(time * 0.006, time * 0.002);
          float n = vnoise(q) * 0.5 + vnoise(q * 2.3 + 7.1) * 0.3 + vnoise(q * 5.1 + 3.7) * 0.2;
          float thr = 0.74 - cloud * 0.5;
          float edge = smoothstep(0.0, 0.18, d.y);
          cl = smoothstep(thr, thr + 0.1, n) * edge * min(1.0, cloud * 2.0);
          float over = smoothstep(0.75, 1.0, cloud);                          // heavy cover closes into one grey deck
          cl = max(cl, over * edge);
          vec3 lit = mix(vec3(0.97, 0.96, 0.93), sunColor, 0.15);
          vec3 cc = mix(lit, horizon * 0.72, cloud * cloud);                  // more cover: greyer clouds
          cc *= mix(1.0, 0.78, smoothstep(thr, thr + 0.35, n));               // thick parts darker underneath
          cc = mix(cc, horizon * 0.55 + vec3(0.02), night);                  // night: dark, faintly lit by the town
          col = mix(col, cc, cl * 0.95);
        }
        float sun = max(dot(d, sunDir), 0.0);
        // warm band along the horizon on the sun's side at dawn/dusk
        float lowSun = 1.0 - smoothstep(0.05, 0.45, sunDir.y);
        float band = exp(-h * 9.0) * pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(sunDir.x, 0.0, sunDir.z))), 0.0), 2.0);
        col += sunColor * band * lowSun * 0.45 * (1.0 - night) * sunVisible;
        // sun disc + glow (by day) or a crisp moon with subtle maria (by night)
        float disc = night > 0.5 ? smoothstep(0.99975, 0.99985, sun) * 1.4 : pow(sun, 700.0) * 4.0;
        if (fx > 0.0 && night > 0.5) {
          vec3 side = normalize(vec3(-sunDir.z, 0.0, sunDir.x));
          vec2 onMoon = vec2(dot(d, side), dot(d, cross(side, sunDir))) / 0.0085;
          float seas = smoothstep(0.42, 0.68, vnoise(onMoon * 1.7 + 11.3) * 0.7 + vnoise(onMoon * 4.1 + 3.1) * 0.3);
          float moon = smoothstep(0.999961, 0.999967, sun) * (1.5 - 0.5 * seas);
          disc = mix(disc, moon + pow(sun, 900.0) * 0.12, fx);
        }
        col += sunColor * (disc + pow(sun, 10.0) * 0.16 * (1.0 - night * 0.7)) * sunVisible * (1.0 - cl);
        // stars: smooth radial discs on a fine grid (no binary step shimmer)
        if (stars > 0.0 && d.y > 0.0) {
          vec3 g = d * 360.0;
          vec3 cell = floor(g);
          float r = hash(cell);
          vec3 off = vec3(hash(cell + 3.1), hash(cell + 7.7), hash(cell + 1.3)) * 0.5 + 0.25;
          float pt = 1.0 - smoothstep(0.04, 0.24, length(fract(g) - off));
          float star = smoothstep(0.991, 0.997, r) * pt * smoothstep(0.0, 0.25, d.y);
          star *= mix(1.0, smoothstep(0.35, 0.9, sunVisible) * smoothstep(0.03, 0.4, d.y) * (1.0 - 9.0 * city.r), fx);
          float tw = 0.72 + 0.28 * sin(time * (1.2 + r * 3.0) + r * 40.0);
          col += vec3(0.86, 0.91, 1.0) * star * tw * stars * (0.65 + 1.45 * fract(r * 91.7)) * (1.0 - cl);
        }
        col += vec3(0.75, 0.8, 1.0) * flash; // lightning
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (ign(gl_FragCoord.xy) - 0.5) / 255.0; // static 1-LSB IGN anti-banding dither
      }`,
  });
}

/** Shared sky material, so the controller can update it without a ref chain. */
const skyMaterial = makeSkyMaterial();

export function Sky({ radius }) {
  const ref = useRef();
  const camera = useThree((s) => s.camera);
  useFrame((state) => {
    ref.current.position.copy(camera.position);
    if (envState.stars > 0 || envState.cloud > 0) skyMaterial.uniforms.time.value = state.clock.elapsedTime;
    swayTime.value = state.clock.elapsedTime; // wind sway clock (plants.js, preset windSway)
  });
  return (
    // renderOrder 10: after every opaque object (the highest other opaque one is
    // water, 1), so early-Z skips sky pixels already covered. Transparent
    // objects are a separate list, drawn after this anyway.
    <mesh ref={ref} material={skyMaterial} renderOrder={10} frustumCulled={false}>
      <sphereGeometry args={[radius, 32, 16]} />
    </mesh>
  );
}

/**
 * Blends envState towards the chosen time/weather and applies it to the
 * renderer, fog and sky. Notifies subscribers only while something changes.
 */
export function EnvironmentController() {
  const timeKey = useGameValue((s) => s.settings.timeOfDay);
  const weatherKey = useGameValue((s) => s.settings.weather);
  const resetVersion = useGameValue((s) => s.resetVersion);
  const quality = useQuality();
  const { gl, scene } = useThree();
  const fixedTarget = useMemo(() => computeEnvironment(timeKey, weatherKey, quality.fogFar), [timeKey, weatherKey, quality.fogFar]);
  const st = useRef({ first: true, moving: true, flash: false, dyn: null, dynAt: -1, city: 0, cityAt: -1 });
  const scenery = useGameValue((s) => s.settings.scenery);
  // L2 'changing': the target follows the run's weather timeline, recomputed 4×/s (the blend smooths it)
  const dynamic = weatherKey === 'changing';
  let target = fixedTarget;

  // A new journey (or the very first frame) starts in the right conditions instantly.
  useEffect(() => {
    st.current.first = true;
  }, [resetVersion]);
  useEffect(() => {
    st.current.moving = true;
  }, [fixedTarget, scenery, quality]);

  useFrame((state, delta) => {
    const s = st.current;
    if (dynamic && game.weatherRun) {
      const now = state.clock.elapsedTime;
      const w = game.weatherRun.live;
      // time check first, then compare plain numbers (to 3 decimals): no strings built per frame
      if (!s.dyn || s.first || now - s.dynAt > 0.25) {
        const f = Math.round(w.fog * 1000), r = Math.round(w.rain * 1000), c = Math.round(w.cloud * 1000);
        if (!s.dyn || s.first || f !== s.kFog || r !== s.kRain || c !== s.kCloud || timeKey !== s.kTime || quality.fogFar !== s.kFar) {
          s.kFog = f;
          s.kRain = r;
          s.kCloud = c;
          s.kTime = timeKey;
          s.kFar = quality.fogFar;
          s.dyn = computeEnvironment(timeKey, weatherKey, quality.fogFar, w);
          s.dynAt = now;
          s.moving = true;
        }
      }
      target = s.dyn;
    } else target = fixedTarget;
    if (!richWorldOn()) target.nightFx = 0;
    else target.nightFx = Math.min(1, Math.max(0, target.night * 2 - 1));
    // N6: city glow follows the train (twice a second, stepped)
    if (target.nightFx > 0 && (s.first || state.clock.elapsedTime - s.cityAt > 0.5)) {
      s.cityAt = state.clock.elapsedTime;
      const city = cityGlowAt(game.renderDistance, STATIONS);
      if (s.first || Math.abs(city - s.city) > 0.004) {
        s.city = city;
        s.moving = true;
      }
    }
    if (s.first) {
      snapEnvironment(target);
      s.first = false;
      s.moving = true;
    } else if (s.moving || envState.lightning > 0 || s.flash) {
      s.moving = blendEnvironment(target, damp(1.6, Math.min(delta, 0.1)));
    } else return;
    s.flash = envState.lightning > 0; // one more update after a flash ends

    const e = envState;
    _city.copy(CITY_GLOW).multiplyScalar(s.city * e.nightFx * (1 + 0.8 * (e.fog ?? 0)));
    if (scene.fog) {
      scene.fog.color.copy(e.fogColor).add(_city);
      scene.fog.near = e.fogNear;
      scene.fog.far = e.fogFar;
    }
    if (scene.background?.isColor) scene.background.copy(e.fogColor).add(_city);
    gl.toneMappingExposure = e.exposure;
    scene.environmentIntensity = e.envIntensity;
    const u = skyMaterial.uniforms;
    u.horizon.value.copy(e.horizon).add(_city);
    u.zenith.value.copy(e.zenith);
    u.sunDir.value.copy(e.sunDir);
    u.sunColor.value.copy(e.sunGlow);
    u.sunVisible.value = e.sunVisible;
    u.night.value = e.night;
    u.stars.value = e.stars;
    u.flash.value = e.lightning * 0.35;
    u.cloud.value = (e.cloud ?? 0) * (1 - 0.95 * (e.fog ?? 0)); // fog hides the cloud deck (white-out)
    u.fx.value = e.nightFx;
    u.city.value.copy(_city);
    notifyEnvironment();
  }, -4);

  return null;
}

/**
 * The reflection baker: ONE PMREMGenerator (its blur/filter shaders compile on
 * the first bake only) and one capture scene (sky dome + dim ground), kept for
 * the canvas lifetime. bake(env) re-colours the scene and returns a new PMREM
 * target (three's fromScene has no target argument; the caller disposes the
 * old one). fromScene renders at least 256 px per face, so that stays.
 */
function makeEnvBaker(gl) {
  const pmrem = new THREE.PMREMGenerator(gl);
  const envScene = new THREE.Scene();
  const mat = makeSkyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
  const groundMat = new THREE.MeshBasicMaterial();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(100, 16), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -5;
  envScene.add(sky, ground);
  return {
    bake(env) {
      const u = mat.uniforms;
      u.horizon.value.copy(env.horizon);
      u.zenith.value.copy(env.zenith);
      u.sunDir.value.copy(env.sunDir);
      u.sunColor.value.copy(env.sunGlow);
      u.sunVisible.value = env.sunVisible;
      u.night.value = env.night;
      u.cloud.value = env.cloud * (1 - 0.95 * env.fog);
      groundMat.color.set('#7d7a5a').multiplyScalar(0.25 + 0.75 * (1 - env.night));
      return pmrem.fromScene(envScene, 0.02);
    },
    dispose() {
      pmrem.dispose();
      sky.geometry.dispose();
      mat.dispose();
      ground.geometry.dispose();
      groundMat.dispose();
    },
  };
}

/** Reflections: render the current preset's sky into a PMREM environment map, and on high/ultra
 *  run a time-sliced 1-face/frame dynamic CubeCamera probe reflecting live tracks/canopies/trains. */
export function EnvironmentLighting({ enabled, dynamicProbeSize = 0 }) {
  const { gl, scene } = useThree();
  const timeKey = useGameValue((s) => s.settings.timeOfDay);
  const weatherKey = useGameValue((s) => s.settings.weather);
  const weatherBand = useGameValue((s) => s.weatherBand); // L2: re-render reflections only when the weather really changes
  const quality = useQuality();
  // preset envRebake (High/Ultra): during 'changing' weather, re-bake at most every REBAKE_MIN_S
  // seconds; the last bake stays on screen until the next one. Missing = today's behaviour.
  const rebakeOn = !!quality.envRebake;
  const throttled = rebakeOn && weatherKey === 'changing';
  const baker = useRef(null); // made on the first bake, disposed on unmount (or a new GL context)
  const rtRef = useRef(null); // the PMREM target currently on scene.environment
  const probeRef = useRef(null);
  const lastBake = useRef(-Infinity);
  useEffect(
    () => () => {
      baker.current?.dispose();
      baker.current = null;
      probeRef.current?.dispose();
      probeRef.current = null;
    },
    [gl],
  );
  useEffect(() => {
    probeRef.current?.dispose();
    probeRef.current = null;
    if (!enabled || !dynamicProbeSize) return undefined;
    try {
      probeRef.current = createDynamicProbe(gl, { size: dynamicProbeSize });
    } catch {
      probeRef.current = null;
    }
    return () => {
      probeRef.current?.dispose();
      probeRef.current = null;
    };
  }, [enabled, dynamicProbeSize, gl]);
  useFrame((state) => {
    const probe = probeRef.current;
    if (!probe || !enabled || game.screen === 'paused') return;
    const origin = sceneRefs.locomotive?.position ?? state.camera.position;
    const tex = probe.update(scene, origin, { hideObject: sceneRefs.locomotive });
    if (tex) scene.environment = tex;
  });
  useEffect(() => () => {
    rtRef.current?.dispose();
    rtRef.current = null;
  }, []);
  useEffect(() => {
    if (!enabled) {
      scene.environment = null;
      rtRef.current?.dispose();
      rtRef.current = null;
      return undefined;
    }
    let timer = 0;
    const bakeNow = () => {
      timer = 0;
      const env = computeEnvironment(timeKey, weatherKey, 1500, weatherKey === 'changing' ? game.weatherRun?.live : null);
      baker.current ??= makeEnvBaker(gl);
      const prev = rtRef.current;
      rtRef.current = baker.current.bake(env);
      scene.environment = rtRef.current.texture;
      scene.environmentIntensity = envState.envIntensity;
      lastBake.current = performance.now();
      prev?.dispose();
    };
    const wait = throttled ? lastBake.current + REBAKE_MIN_S * 1000 - performance.now() : 0;
    if (wait > 0) timer = setTimeout(bakeNow, wait);
    else bakeNow();
    return () => clearTimeout(timer);
  }, [enabled, gl, scene, timeKey, weatherKey, weatherBand, throttled]);
  return null;
}

function isCsmLitMaterial(mat) {
  return !!(mat && (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial || mat.isMeshToonMaterial));
}

function wrapCsmMaterial(state, mat) {
  if (!isCsmLitMaterial(mat) || state.orig.has(mat)) return;
  const hadOnBeforeCompile = Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile');
  const origOnBeforeCompile = mat.onBeforeCompile;
  const hadCacheKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey');
  const origCacheKey = mat.customProgramCacheKey;
  const onDispose = () => {
    state.orig.delete(mat);
    state.csm.shaders.delete(mat);
    mat.removeEventListener('dispose', onDispose);
  };
  state.orig.set(mat, { hadOnBeforeCompile, origOnBeforeCompile, hadCacheKey, origCacheKey, onDispose });
  mat.addEventListener('dispose', onDispose);

  state.csm.setupMaterial(mat);
  const csmOnBeforeCompile = mat.onBeforeCompile;
  const csmKey = `csm:${state.csm.cascades}:${state.csm.fade ? 1 : 0}`;
  mat.customProgramCacheKey = function () {
    if (hadCacheKey) return `${origCacheKey.call(this)}|${csmKey}`;
    if (hadOnBeforeCompile) return `${origOnBeforeCompile.toString()}|${csmKey}`;
    return csmKey;
  };
  mat.onBeforeCompile = function (shader, renderer) {
    if (hadOnBeforeCompile) origOnBeforeCompile.call(this, shader, renderer);
    csmOnBeforeCompile.call(this, shader, renderer);
  };
  mat.needsUpdate = true;
}

function syncCsmMaterials(state, root) {
  root.traverse((obj) => {
    const m = obj.material;
    if (!m) return;
    if (Array.isArray(m)) {
      for (let i = 0; i < m.length; i++) wrapCsmMaterial(state, m[i]);
    } else {
      wrapCsmMaterial(state, m);
    }
  });
}

/**
 * The sun and its shadows. `shadowMode` (preset key): 'off' | 'train' | 'full' | 'csm'.
 * Missing = the old `shadows` boolean ('full' when true, 'off' when false).
 *  - 'train': a tight ±55 m train-following shadow box on layer 1 (Train meshes only),
 *    so scenery never burns GT 710 shadow passes.
 *  - 'full': the ±90 m box over all scene casters.
 *  - 'csm': 3-cascade CSM (three/addons/csm) with chained onBeforeCompile/customProgramCacheKey
 *    so kit, wet, terrain, water, people, and coach livery shaders keep working intact.
 */
export function Lighting({ shadows, shadowMapSize, shadowMode, csmCascades = 4, csmMaxFar = 550 }) {
  const sun = useRef();
  const hemi = useRef();
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const target = useMemo(() => new THREE.Object3D(), []);
  const fwd = useMemo(() => new THREE.Vector3(), []);
  const mode = shadowMode ?? (shadows ? 'full' : 'off');
  const isCsm = mode === 'csm' && csmCascades > 0;
  const castShadow = mode !== 'off';
  const half = mode === 'train' ? 55 : 90; // half the shadow box's width, metres
  const csmRef = useRef(null);

  useLayoutEffect(() => {
    sun.current.target = target;
  }, [target]);
  useEffect(() => {
    // Changing the shadow-map size needs the old map to be thrown away
    const s = sun.current.shadow;
    s.mapSize.set(shadowMapSize, shadowMapSize);
    s.map?.dispose();
    s.map = null;
  }, [shadowMapSize]);
  useEffect(() => {
    const c = sun.current.shadow.camera;
    c.left = -half;
    c.right = half;
    c.top = half;
    c.bottom = -half;
    if (mode === 'train') c.layers.set(1);
    else c.layers.set(0);
    c.updateProjectionMatrix();
    sun.current.shadow.map?.dispose(); // the old map's texel size no longer matches
    sun.current.shadow.map = null;
  }, [half, mode]);
  useEffect(
    () =>
      onEnvironmentChange((env) => {
        if (!sun.current) return;
        const t = 1 - (sceneRefs.tunnelDark ?? 0);
        sun.current.color.copy(env.sunColor);
        sun.current.intensity = (env.sunIntensity + env.lightning * 3) * (1 - 0.92 * (1 - t));
        hemi.current.color.copy(env.hemiSky);
        hemi.current.groundColor.copy(env.hemiGround);
        hemi.current.intensity = (env.hemiIntensity + env.lightning * 2.5) * (1 - 0.85 * (1 - t));
        if (csmRef.current) {
          const sunI = (env.sunIntensity + env.lightning * 3) * (1 - 0.92 * (1 - t));
          for (const l of csmRef.current.csm.lights) {
            l.color.copy(env.sunColor);
            l.intensity = sunI;
          }
        }
      }),
    [],
  );

  // CSM lifecycle (Ultra): preserve/chain existing material hooks and cleanly restore on switch/unmount
  useLayoutEffect(() => {
    if (!isCsm) return undefined;
    const savedChunks = {
      lights_fragment_begin: THREE.ShaderChunk.lights_fragment_begin,
      lights_pars_begin: THREE.ShaderChunk.lights_pars_begin,
    };
    const d = envState.sunDir;
    const cascades = Math.max(2, Math.min(4, csmCascades | 0));
    const maxFar = Math.max(180, csmMaxFar || 400);
    const csm = new CSM({
      camera,
      parent: scene,
      cascades,
      maxFar,
      mode: 'practical',
      shadowMapSize,
      shadowBias: -0.00025,
      lightNear: 1,
      lightFar: maxFar + 220,
      lightMargin: 150,
      lightDirection: new THREE.Vector3(-d.x, -Math.max(d.y, 0.08), -d.z).normalize(),
      lightIntensity: envState.sunIntensity,
    });
    for (let i = 0; i < csm.lights.length; i++) {
      const l = csm.lights[i];
      l.shadow.normalBias = 0.08;
      l.color.copy(envState.sunColor);
      // Far cascades skip micro-props placed on layer 2 while near cascades keep full detail.
      l.shadow.camera.layers.set(0);
      if (i < 2) l.shadow.camera.layers.enable(2);
    }
    const state = {
      csm,
      orig: new Map(),
      savedChunks,
      fov: camera.fov,
      aspect: camera.aspect,
      near: camera.near,
      far: camera.far,
    };
    csmRef.current = state;
    sceneRefs.setupCsmMaterial = (mat) => wrapCsmMaterial(state, mat);
    syncCsmMaterials(state, scene);
    csm.update();
    return () => {
      csmRef.current = null;
      if (sceneRefs.setupCsmMaterial) sceneRefs.setupCsmMaterial = null;
      csm.remove();
      for (const l of csm.lights) l.shadow.map?.dispose();
      csm.dispose();
      for (const [mat, orig] of state.orig) {
        mat.removeEventListener('dispose', orig.onDispose);
        if (orig.hadOnBeforeCompile) mat.onBeforeCompile = orig.origOnBeforeCompile;
        else delete mat.onBeforeCompile;
        if (orig.hadCacheKey) mat.customProgramCacheKey = orig.origCacheKey;
        else delete mat.customProgramCacheKey;
        if (mat.defines) {
          delete mat.defines.USE_CSM;
          delete mat.defines.CSM_CASCADES;
          delete mat.defines.CSM_FADE;
        }
        mat.needsUpdate = true;
      }
      state.orig.clear();
      THREE.ShaderChunk.lights_fragment_begin = savedChunks.lights_fragment_begin;
      THREE.ShaderChunk.lights_pars_begin = savedChunks.lights_pars_begin;
    };
  }, [isCsm, shadowMapSize, csmCascades, csmMaxFar, camera, scene]);

  const dark = useRef(0);
  useFrame(() => {
    const t = sceneRefs.tunnelDark ?? 0;
    if (csmRef.current) {
      const st = csmRef.current;
      const csm = st.csm;
      if (camera.fov !== st.fov || camera.aspect !== st.aspect || camera.near !== st.near || camera.far !== st.far) {
        st.fov = camera.fov;
        st.aspect = camera.aspect;
        st.near = camera.near;
        st.far = camera.far;
        csm.updateFrustums();
      }
      const d = envState.sunDir;
      csm.lightDirection.set(-d.x, -Math.max(d.y, 0.08), -d.z).normalize();
      const sunI = (envState.sunIntensity + envState.lightning * 3) * (1 - 0.92 * t);
      for (let i = 0; i < csm.lights.length; i++) {
        const l = csm.lights[i];
        l.color.copy(envState.sunColor);
        l.intensity = sunI;
      }
      csm.update();
      // Texel-snap cascade light targets so shadows stop crawling at 110–160 km/h.
      for (let i = 0; i < csm.lights.length; i++) {
        const l = csm.lights[i];
        const sc = l.shadow.camera;
        const texel = (sc.right - sc.left) / Math.max(1, shadowMapSize);
        if (texel > 0) {
          l.target.position.x = Math.round(l.target.position.x / texel) * texel;
          l.target.position.z = Math.round(l.target.position.z / texel) * texel;
          l.target.updateMatrixWorld();
        }
      }
      if (t > 0.002 || Math.abs(t - dark.current) > 0.002) {
        dark.current = t;
        hemi.current.intensity = (envState.hemiIntensity + envState.lightning * 2.5) * (1 - 0.85 * t);
        scene.environmentIntensity = envState.envIntensity * (1 - 0.9 * t);
      }
      return;
    }

    // Centre the shadow box in front of the camera (or tightly along the train in 'train' mode),
    // snapped to whole shadow-map texels so shadows don't shimmer when moving.
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const texel = (half * 2) / shadowMapSize;
    let ax = camera.position.x + fwd.x * 50;
    let ay = camera.position.y - 4;
    let az = camera.position.z + fwd.z * 50;
    if (mode === 'train') {
      const camMode = game.cameraMode;
      const loco = sceneRefs.locomotive;
      const dLoco = loco ? loco.position.distanceTo(camera.position) : Infinity;
      if (camMode === 'interior' || camMode === 'door') {
        ax = camera.position.x + fwd.x * 15;
        az = camera.position.z + fwd.z * 15;
      } else if (camMode !== 'cab' && dLoco < 90) {
        ax = (camera.position.x + fwd.x * 25 + loco.position.x) * 0.5;
        az = (camera.position.z + fwd.z * 25 + loco.position.z) * 0.5;
        ay = (camera.position.y + loco.position.y) * 0.5;
      } else {
        ax = camera.position.x + fwd.x * 25;
        az = camera.position.z + fwd.z * 25;
      }
    }
    const x = Math.round(ax / texel) * texel;
    const z = Math.round(az / texel) * texel;
    const y = Math.round(ay / 2) * 2;
    const d = envState.sunDir;
    target.position.set(x, y, z);
    sun.current.position.set(x + d.x * 200, y + Math.max(d.y, 0.08) * 200, z + d.z * 200);
    target.updateMatrixWorld();
    // inside a tunnel (on-train views) daylight is shut out: only the headlight and lamps remain
    if (t > 0.002 || Math.abs(t - dark.current) > 0.002) {
      dark.current = t;
      sun.current.intensity = (envState.sunIntensity + envState.lightning * 3) * (1 - 0.92 * t);
      hemi.current.intensity = (envState.hemiIntensity + envState.lightning * 2.5) * (1 - 0.85 * t);
      scene.environmentIntensity = envState.envIntensity * (1 - 0.9 * t);
    }
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={['#e3ebf2', '#7a7250', 0.75]} />
      <directionalLight
        ref={sun}
        visible={!isCsm}
        intensity={2.8}
        color="#fff0d4"
        castShadow={castShadow && !isCsm}
        shadow-camera-near={30}
        shadow-camera-far={440}
        shadow-bias={-0.00025}
        shadow-normalBias={0.08}
      />
      <primitive object={target} />
    </>
  );
}
