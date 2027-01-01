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
import { game, useGameValue, useQuality, richWorldOn, skyClockNow } from '../../state/gameStore.js';
import { cityGlowAt } from '../../world/placement.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { computeEnvironment, envState, blendEnvironment, snapEnvironment, notifyEnvironment, onEnvironmentChange, timeAtClock } from '../../world/environment.js';

/**
 * FB5: with the day cycle on, the light's target is recomputed every this many seconds of play (real: the sun moves ~0.25°
 * a minute, so 20 s is invisible; fast: 5 s = 50 s of sky time). Each recompute is a short blend, so the ~33 environment
 * subscribers run only then, not every frame.
 */
const CYCLE_STEP_S = { real: 20, fast: 5 };
import { damp } from '../Cameras/cameraConstants.js';

export const HORIZON_COLOR = '#d9dccf';
// Realistic night (docs/NIGHT_PLAN.md N6): the warm haze a lit city puts on the horizon and in the fog, at full strength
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
      fx: { value: 0 }, // env.nightFx: 0 = the old sky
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
        vec3 col = mix(horizon, zenith, pow(h, 0.5));
        col += city * exp(-h * 4.5) * (1.0 - exp(-h * 40.0)); // town light spreading up from the horizon (the horizon colour has its own share)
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
        // sun disc + glow (by day) or a crisp moon (by night)
        float disc = night > 0.5 ? smoothstep(0.99975, 0.99985, sun) * 1.4 : pow(sun, 700.0) * 4.0;
        if (fx > 0.0) {
          // the moon at a believable size (about twice the real half degree, a game choice), with its grey seas
          vec3 side = normalize(vec3(-sunDir.z, 0.0, sunDir.x));
          vec2 onMoon = vec2(dot(d, side), dot(d, cross(side, sunDir))) / 0.0085;
          float seas = smoothstep(0.42, 0.68, vnoise(onMoon * 1.7 + 11.3) * 0.7 + vnoise(onMoon * 4.1 + 3.1) * 0.3);
          float moon = smoothstep(0.999961, 0.999967, sun) * (1.5 - 0.5 * seas);
          disc = mix(disc, moon + pow(sun, 900.0) * 0.12, fx);
        }
        col += sunColor * (disc + pow(sun, 10.0) * 0.16 * (1.0 - night * 0.7)) * sunVisible * (1.0 - cl);
        // stars: hashed directions on a fine grid, gently twinkling
        if (stars > 0.0 && d.y > 0.0) {
          vec3 g = d * 420.0;
          vec3 cell = floor(g);
          float r = hash(cell);
          // a small round point inside the cell, not the whole (square) cell
          vec3 off = vec3(hash(cell + 3.1), hash(cell + 7.7), hash(cell + 1.3)) * 0.5 + 0.25;
          float pt = 1.0 - smoothstep(0.06, 0.2, length(fract(g) - off));
          float star = step(0.993, r) * pt * smoothstep(0.0, 0.25, d.y);
          float tw = 0.65 + 0.35 * sin(time * (1.5 + r * 4.0) + r * 40.0);
          star *= mix(1.0, smoothstep(0.35, 0.9, sunVisible) * smoothstep(0.03, 0.4, d.y) * (1.0 - 9.0 * city.r), fx); // hidden by fog, haze and town light
          col += vec3(0.85, 0.9, 1.0) * star * tw * stars * (0.6 + 1.6 * fract(r * 91.7)) * (1.0 - cl);
        }
        col += vec3(0.75, 0.8, 1.0) * flash; // lightning
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) * fx * 2.0 / 255.0; // fine noise: no visible bands in the dark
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
  const st = useRef({ first: true, moving: true, flash: false, dyn: null, dynAt: -1, city: 0, cityAt: -1, cyc: null, cycAt: 0, cycVer: 0, cycFixed: null });
  const dayCycle = useGameValue((s) => s.settings.dayCycle) ?? 'off';
  const gameDate = useGameValue((s) => s.settings.gameDate); // FB6
  // the realistic night belongs to Rich scenery; Classic and Ultra Low keep the old one
  const scenery = useGameValue((s) => s.settings.scenery);
  useEffect(() => {
    st.current.moving = true;
    st.current.cycFixed = null; // FB5: rebuilt with the new view distance
  }, [scenery, quality]);
  useEffect(() => {
    st.current.cyc = null; // FB5: the day cycle (or the preset it starts from) changed: recompute now
    st.current.moving = true;
  }, [dayCycle, timeKey, gameDate]);
  // L2 'changing': the target follows the run's weather timeline, recomputed 4×/s (the blend smooths it)
  const dynamic = weatherKey === 'changing';
  let target = fixedTarget;

  // A new journey (or the very first frame) starts in the right conditions instantly.
  useEffect(() => {
    st.current.first = true;
  }, [resetVersion]);
  useEffect(() => {
    st.current.moving = true;
  }, [fixedTarget]);

  useFrame((state, delta) => {
    const s = st.current;
    // FB5: with the day cycle on, the look comes from the sky clock, refreshed every CYCLE_STEP_S of play
    let timeArg = timeKey;
    const skyNow = dayCycle !== 'off' ? skyClockNow() : null;
    if (skyNow != null) {
      const played = game.railClock.played;
      if (!s.cyc || s.first || Math.abs(played - s.cycAt) >= (CYCLE_STEP_S[dayCycle] ?? 20)) {
        s.cyc = timeAtClock(skyNow, game.skyPlace);
        s.cycAt = played;
        s.cycVer++;
        s.cycFixed = null;
        s.moving = true;
      }
      timeArg = s.cyc;
    }
    if (dynamic && game.weatherRun) {
      const now = state.clock.elapsedTime;
      const w = game.weatherRun.live;
      // time check first, then compare plain numbers (to 3 decimals): no strings built per frame
      if (!s.dyn || s.first || now - s.dynAt > 0.25) {
        const f = Math.round(w.fog * 1000), r = Math.round(w.rain * 1000), c = Math.round(w.cloud * 1000);
        if (!s.dyn || s.first || f !== s.kFog || r !== s.kRain || c !== s.kCloud || timeKey !== s.kTime || quality.fogFar !== s.kFar || s.cycVer !== s.kCyc) {
          s.kFog = f;
          s.kRain = r;
          s.kCloud = c;
          s.kTime = timeKey;
          s.kFar = quality.fogFar;
          s.kCyc = s.cycVer;
          s.dyn = computeEnvironment(timeArg, weatherKey, quality.fogFar, w);
          s.dynAt = now;
          s.moving = true;
        }
      }
      target = s.dyn;
    } else if (skyNow != null) target = s.cycFixed ??= computeEnvironment(timeArg, weatherKey, quality.fogFar);
    else target = fixedTarget;
    if (!richWorldOn()) target.nightFx = 0;
    else target.nightFx = Math.min(1, Math.max(0, target.night * 2 - 1));
    // N6: the city glow follows the train (twice a second, in small steps)
    if (target.nightFx > 0 && (s.first || state.clock.elapsedTime - s.cityAt > 0.5)) {
      s.cityAt = state.clock.elapsedTime;
      const city = cityGlowAt(game.renderDistance);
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
    // fog and horizon take the same share of town light, so far things still melt into the sky
    _city.copy(CITY_GLOW).multiplyScalar(s.city * e.nightFx * (1 + 0.8 * (e.fog ?? 0))); // fog lights up more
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
    u.fx.value = e.nightFx;
    u.city.value.copy(_city);
    u.zenith.value.copy(e.zenith);
    u.sunDir.value.copy(e.sunDir);
    u.sunColor.value.copy(e.sunGlow);
    u.sunVisible.value = e.sunVisible;
    u.night.value = e.night;
    u.stars.value = e.stars;
    u.flash.value = e.lightning * 0.35;
    u.cloud.value = (e.cloud ?? 0) * (1 - 0.95 * (e.fog ?? 0)); // fog hides the cloud deck (white-out)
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

/** Reflections: render the current preset's sky into a PMREM environment map. */
export function EnvironmentLighting({ enabled }) {
  const { gl, scene } = useThree();
  const timeKey = useGameValue((s) => s.skyKey ?? s.settings.timeOfDay); // FB5: with the day cycle, re-baked when the look's key changes
  const weatherKey = useGameValue((s) => s.settings.weather);
  const weatherBand = useGameValue((s) => s.weatherBand); // L2: re-render reflections only when the weather really changes
  const baker = useRef(null); // made on the first bake, disposed on unmount (or a new GL context)
  useEffect(
    () => () => {
      baker.current?.dispose();
      baker.current = null;
    },
    [gl],
  );
  useEffect(() => {
    if (!enabled) {
      scene.environment = null;
      return undefined;
    }
    const env = computeEnvironment(timeKey, weatherKey, 1500, weatherKey === 'changing' ? game.weatherRun?.live : null);
    baker.current ??= makeEnvBaker(gl);
    const rt = baker.current.bake(env);
    scene.environment = rt.texture;
    scene.environmentIntensity = envState.envIntensity;
    return () => {
      scene.environment = null;
      rt.dispose();
    };
  }, [enabled, gl, scene, timeKey, weatherKey, weatherBand]);
  return null;
}

export function Lighting({ shadows, shadowMapSize }) {
  const sun = useRef();
  const hemi = useRef();
  const camera = useThree((s) => s.camera);
  const target = useMemo(() => new THREE.Object3D(), []);
  const fwd = useMemo(() => new THREE.Vector3(), []);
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
      }),
    [],
  );

  const dark = useRef(0);
  const scene = useThree((s) => s.scene);
  useFrame(() => {
    // Centre the shadow box ~50 m in front of the camera, near the ground
    // under it (routes climb hundreds of metres), and snap it to whole
    // shadow-map texels so shadows don't shimmer when moving.
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const texel = 180 / shadowMapSize;
    const x = Math.round((camera.position.x + fwd.x * 50) / texel) * texel;
    const z = Math.round((camera.position.z + fwd.z * 50) / texel) * texel;
    const y = Math.round((camera.position.y - 4) / 2) * 2;
    const d = envState.sunDir;
    target.position.set(x, y, z);
    sun.current.position.set(x + d.x * 200, y + Math.max(d.y, 0.08) * 200, z + d.z * 200);
    target.updateMatrixWorld();
    // inside a tunnel (on-train views) daylight is shut out: only the headlight and lamps remain
    const t = sceneRefs.tunnelDark ?? 0;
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
        intensity={2.8}
        color="#fff0d4"
        castShadow={shadows}
        shadow-camera-left={-90}
        shadow-camera-right={90}
        shadow-camera-top={90}
        shadow-camera-bottom={-90}
        shadow-camera-near={30}
        shadow-camera-far={440}
        shadow-bias={0.00003}
        shadow-normalBias={0.05}
      />
      <primitive object={target} />
    </>
  );
}
