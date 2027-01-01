// The 3D view. Everything inside <Canvas> is Three.js, written as React
// components via React Three Fiber.
import { Component, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import ErrorBoundary from '../app/ErrorBoundary.jsx';
import PerfOverlay, { PerfProbe } from './PerfOverlay.jsx';
import { ROUTE, STATIONS } from './config/gameConfig.js';
import { game, publish, useGameValue, useQuality, lowerQualityAuto, togglePause, exitPhotoMode, returnToTitle } from './state/gameStore.js';
import { sceneRefs } from './state/sceneRefs.js';
import { setTerrainGridOptions } from './world/terrain.js';
import { terrainGridOptionsFor } from './world/terrainGen.js';
import { createWorldGenClient } from './world/workers/worldGenClient.js';
import { reversedDepth } from './state/renderCaps.js';
import { createSsrPass } from './fx/ssrPass.js';
import { createHeatHazePass } from './fx/heatHazePass.js';
import { createMotionBlurPass } from './fx/motionBlurPass.js';
import { heatHazeStrengthFor, motionBlurStrengthFor, motionBlurTapsFor, shouldEnableHeatHaze, shouldEnableSsr } from './fx/fxLogic.js';
import { applyRenderScale, resetRenderScissor } from './fx/renderScale.js';
import { envState } from './world/environment.js';
import SimulationDriver from './SimulationDriver.jsx';
import TrackRoute from './components/Track/TrackRoute.jsx';
import Train from './components/Train/Train.jsx';
import Station from './components/Stations/Station.jsx';
import Scenery from './components/Environment/Scenery.jsx';
import CorridorGrass from './components/Environment/CorridorGrass.jsx';
import Road from './components/Environment/Road.jsx';
import Terrain from './components/Environment/Terrain.jsx';
import Structures from './components/Environment/Structures.jsx';
import Landmarks from './components/Environment/Landmarks.jsx';
import Signals from './components/Environment/Signals.jsx';
import SpeedBoards from './components/Environment/SpeedBoards.jsx';
import LinesideBoards from './components/Environment/LinesideBoards.jsx';
import TrackMachines from './components/Environment/TrackMachines.jsx';
import IncidentBoards from './components/Environment/IncidentBoards.jsx';
import PassDust from './components/Environment/PassDust.jsx';
import SmokeLayer from './components/Environment/SmokeLayer.jsx';
import ElectricSparksLayer from './components/Environment/ElectricSparksLayer.jsx';
import DerailmentSite from './components/Environment/DerailmentSite.jsx';
import Guard from './components/People/Guard.jsx';
import { Sky, Lighting, EnvironmentLighting, EnvironmentController, HORIZON_COLOR } from './components/Environment/Atmosphere.jsx';
import Weather from './components/Environment/Weather.jsx';
import Crowds from './components/People/Crowds.jsx';
import CameraRig from './components/Cameras/CameraRig.jsx';

// Fog by true distance from the camera, not depth along the view: scenery is hidden by distance
// (ChunkedInstances, sceneryDistance = fogFar), so with depth fog objects at the screen sides popped
// out while still visible. Set before any material compiles.
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n\tvFogDepth = length( mvPosition.xyz );\n#endif';

/**
 * Shared off-thread world generation coordinator for one `<RouteWorld>`.
 * Manages one `worldGenClient` lifecycle and fans out ready/tick/reset calls
 * to all registered streaming layers (`terrain`, `track`, `scenery`).
 */
function createWorldGenCoordinator() {
  let client = null;
  let active = false;
  let genId = 0;
  let readyInfo = null;
  const layers = new Map();

  return {
    start(routeDef, quality, settings) {
      const myGen = ++genId;
      active = true;
      readyInfo = null;
      if (!client || client.isDisposed) client = createWorldGenClient();
      client
        .init(routeDef, quality, settings)
        .then((info) => {
          if (!active || myGen !== genId) return;
          readyInfo = info;
          for (const l of layers.values()) l.onReady?.(info, client, myGen);
        })
        .catch((err) => {
          if (!err?.cancelled && err?.name !== 'AbortError') {
            console.error('[worldGen] init failed:', err);
          }
        });
    },
    stop() {
      genId++;
      active = false;
      readyInfo = null;
      for (const l of layers.values()) l.onReset?.();
      client?.dispose();
      client = null;
    },
    registerLayer(name, hooks) {
      layers.set(name, hooks);
      if (active && readyInfo) hooks.onReady?.(readyInfo, client, genId);
      return () => {
        if (layers.get(name) === hooks) layers.delete(name);
        hooks.onReset?.();
      };
    },
    tick(cameraS) {
      if (!active || !readyInfo || layers.size === 0) {
        return { jumped: false, initialReady: false, generation: genId };
      }
      let jumped = false;
      let initialReady = true;
      for (const l of layers.values()) {
        const res = l.tick?.(cameraS);
        if (res?.jumped) jumped = true;
        if (!res?.initialReady) initialReady = false;
      }
      return { jumped, initialReady, generation: genId };
    },
    initialWindowsReady() {
      if (!active || !readyInfo || layers.size === 0) return false;
      for (const l of layers.values()) {
        if (!l.isInitialReady?.()) return false;
      }
      return true;
    },
    get generation() {
      return genId;
    },
    get isReady() {
      return !!(active && readyInfo);
    },
    get client() {
      return client;
    },
  };
}

/**
 * Everything built from the route. Keyed by route id: switching routes
 * unmounts the old world (each builder disposes its GPU buffers) and builds
 * the new one, so there is no partial hot-swap to get wrong.
 */
/**
 * Crash guard: an error in one part of the world (a bad model, one station) hides that part and is
 * logged, instead of blanking the whole page or freezing the picture.
 */
class Part extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err) {
    console.error(`${this.props.name} failed to draw and is hidden:`, err);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function RouteWorld() {
  const quality = useQuality();
  const screen = useGameValue((s) => s.screen);
  const routeId = useGameValue((s) => s.routeId);
  const wantGridOpts = terrainGridOptionsFor(quality);
  // Rich scenery adds the extra running lines to the track pieces; the tree and grass keys decide which
  // trees and verge tufts the rich cells contain (richScenery.js), so a change of any of them regenerates.
  const rich = useGameValue((s) => s.settings.scenery) !== 'classic' && !quality.forceClassic;
  const treeDetailLat = quality.volumetricTrees ? quality.treeDetailLat ?? 120 : 0;
  const grassClumps = quality.grassClumps ?? 0;
  const wantGenKey = `${routeId}|${wantGridOpts.rowStep}|${wantGridOpts.latLimit ?? ''}|${quality.trackStepM ?? 3}|${quality.sceneryDensity}|${rich ? 1 : 0}|${treeDetailLat}|${grassClumps > 0 ? 1 : 0}`;
  // Hold structural world regeneration on autoQuality fallbacks while driving/photo mode,
  // matching the antialias hold pattern, until returning to title, loading or completed.
  const genHold = useRef(null);
  genHold.current ??= {
    key: wantGenKey,
    want: wantGenKey,
    gridOpts: wantGridOpts,
    trackStepM: quality.trackStepM,
    sceneryDensity: quality.sceneryDensity,
    routeId,
    held: false,
  };
  const gh = genHold.current;
  if (routeId !== gh.routeId) {
    gh.routeId = routeId;
    gh.want = wantGenKey;
    gh.held = false;
  } else if (wantGenKey !== gh.want) {
    gh.want = wantGenKey;
    gh.held = screen === 'playing' || screen === 'photo';
  }
  if (gh.held && (screen === 'title' || screen === 'loading' || screen === 'completed')) gh.held = false;
  if (!gh.held) {
    gh.key = gh.want;
    gh.gridOpts = wantGridOpts;
    gh.trackStepM = quality.trackStepM;
    gh.sceneryDensity = quality.sceneryDensity;
  }
  // Grid options first, so every child reads groundY from the grid the mesh is built on (no-op if unchanged).
  setTerrainGridOptions(gh.gridOpts);
  const genKey = gh.key;
  const mgr = useMemo(() => createWorldGenCoordinator(), []);
  if (sceneRefs.worldGen !== mgr) sceneRefs.worldGen = mgr;
  const qualityRef = useRef(quality);
  qualityRef.current = gh.held ? { ...quality, trackStepM: gh.trackStepM, sceneryDensity: gh.sceneryDensity } : quality;

  useLayoutEffect(() => {
    sceneRefs.worldGen = mgr;
    return () => {
      if (sceneRefs.worldGen === mgr) sceneRefs.worldGen = null;
    };
  }, [mgr]);

  useEffect(() => {
    mgr.start(ROUTE, qualityRef.current, game.settings);
    return () => {
      mgr.stop();
    };
  }, [mgr, genKey]);

  return (
    <>
      <SimulationDriver />
      <Part name="Terrain">
        <Terrain />
      </Part>
      <Part name="TrackRoute">
        <TrackRoute />
      </Part>
      <Part name="Structures">
        <Structures />
      </Part>
      <Part name="Scenery">
        <Scenery />
      </Part>
      <Part name="CorridorGrass">
        <CorridorGrass />
      </Part>
      <Part name="Landmarks">
        <Landmarks />
      </Part>
      <Part name="Road">
        <Road />
      </Part>
      <Part name="Signals">
        <Signals />
      </Part>
      <Part name="SpeedBoards">
        <SpeedBoards />
      </Part>
      <Part name="LinesideBoards">
        <LinesideBoards />
      </Part>
      <Part name="TrackMachines">
        <TrackMachines />
      </Part>
      <Part name="IncidentBoards">
        <IncidentBoards />
      </Part>
      <Part name="DerailmentSite">
        <DerailmentSite />
      </Part>
      <Part name="PassDust">
        <PassDust />
      </Part>
      <Part name="SmokeLayer">
        <SmokeLayer />
      </Part>
      <Part name="ElectricSparksLayer">
        <ElectricSparksLayer />
      </Part>
      <Part name="Guard">
        <Guard />
      </Part>
      {STATIONS.map((st) => (
        <Part key={st.id} name={`Station ${st.id}`}>
          <Station station={st} />
        </Part>
      ))}
      <Part name="Crowds">
        <Crowds />
      </Part>
    </>
  );
}

/**
 * Memoised: the App re-renders ~10×/s for the HUD, but the 3D tree only needs
 * to re-render when its own subscribed values (screen, route, quality) change.
 */
export default memo(function GameCanvas() {
  const screen = useGameValue((s) => s.screen);
  const routeId = useGameValue((s) => s.routeId);
  const quality = useQuality();
  // While a menu or the run card covers the game we only render on demand,
  // which saves battery (the scene behind the run card holds still).
  const frameloop = screen === 'paused' || screen === 'confirmRestart' || screen === 'completed' ? 'demand' : 'always';
  const maxDpr = Math.min(quality.maxDpr, window.devicePixelRatio || 1);

  // Antialiasing can only be chosen when the WebGL context is created, so
  // switching it (Low ↔ Medium/High) recreates the canvas, and with it the
  // whole 3D world (rebuilt, recompiled, re-uploaded: seconds on a weak GPU).
  // A change made by the automatic fallback while driving therefore keeps the
  // current antialiasing until the run ends (title, loading or run-card
  // screen); everything else in the new preset applies at once. A change the
  // player makes (title screen, pause menu) applies at once, as before.
  const aa = useRef(null);
  const wantAA = !!quality.antialias;
  aa.current ??= { on: wantAA, want: wantAA, held: false };
  const a = aa.current;
  if (wantAA !== a.want) {
    a.want = wantAA;
    a.held = screen === 'playing' || screen === 'photo';
  }
  if (a.held && (screen === 'title' || screen === 'loading' || screen === 'completed')) a.held = false;
  if (!a.held) a.on = a.want;

  // Bumped when the browser restores a lost WebGL context: the Canvas is
  // remounted so every geometry, texture and shader is rebuilt on the new one.
  const [epoch, setEpoch] = useState(0);
  const canvasKey = `${a.on ? 'aa' : 'no-aa'}-${epoch}`;
  // true while the browser has taken the WebGL context away (shows a notice over the view)
  const [lost, setLost] = useState(false);
  // the context-event listeners on the current canvas, removed when replaced or on unmount
  const listeners = useRef(null);
  useEffect(() => () => detachContextListeners(listeners), []);
  // post-processing (preset postFx; opt-in presets also need the player's setting)
  const postSetting = useGameValue((s) => s.settings.postFx);
  const ssrSetting = useGameValue((s) => s.settings.ssr);
  const heatHazeSetting = useGameValue((s) => s.settings.heatHaze);
  const motionBlurSetting = useGameValue((s) => s.settings.motionBlur);
  const postOn = quality.postFx === 'on' || (quality.postFx === 'optin' && postSetting === 'on');
  // Which canvas's context events count. Cleared as soon as the key
  // changes, so the old canvas being thrown away (R3F forces its context lost
  // while disposing it) can't pause the game.
  const live = useRef(null);
  if (live.current?.key !== canvasKey) live.current = { key: canvasKey };

  // The HUD snapshot is published ~10×/s only while driving. On the screens
  // that show the HUD without frames (paused, run card), clear a toast that
  // was still up when the screen opened once it has run its time.
  useEffect(() => {
    if (screen === 'playing') return;
    const left = game.toast ? game.toast.until - performance.now() : 0;
    if (left <= 0) return;
    const id = setTimeout(publish, left + 50);
    return () => clearTimeout(id);
  }, [screen]);

  // Presets with `hudBlur: false` (Ultra Low) turn off the CSS backdrop blur
  // behind HUD panels and menus (see global.css). GameCanvas is mounted for
  // the whole life of the app, so this is the one place that sets it.
  useEffect(() => {
    const root = document.documentElement;
    if (quality.hudBlur === false) root.dataset.hudBlur = 'off';
    else delete root.dataset.hudBlur;
  }, [quality.hudBlur]);

  return (
    <>
      <ErrorBoundary scope="world" onTitle={returnToTitle}>
        <Canvas
          // a new key = a new WebGL context: antialiasing changed (see above) or the context was restored
          key={canvasKey}
          className="game-canvas"
          frameloop={frameloop}
          dpr={maxDpr}
          shadows="percentage"
          // Reversed depth buffer where supported (keeps early-Z: hidden pixels are
          // skipped), else the logarithmic one as before. See state/renderCaps.js.
          gl={{ antialias: a.on, powerPreference: 'high-performance', stencil: false, reversedDepthBuffer: reversedDepth(), logarithmicDepthBuffer: !reversedDepth() }}
          camera={{ fov: 60, near: 0.25, far: quality.cameraFar, position: [0, 20, 40] }}
          onCreated={({ gl, scene, camera }) => {
            sceneRefs.gl = gl;
            sceneRefs.scene = scene;
            sceneRefs.camera = camera;
            const mine = live.current;
            detachContextListeners(listeners); // the previous canvas (if any) is being replaced
            // GPU reset, driver update, too many tabs: the browser takes the WebGL
            // context away. preventDefault() asks it to give one back; meanwhile
            // the run is paused and a notice is shown. When it comes back the Canvas
            // is remounted (above), and the game stays paused until the player resumes.
            const onLost = (e) => {
              e.preventDefault();
              if (live.current !== mine) return;
              sceneRefs.contextLost = true;
              setLost(true);
              pauseRun();
            };
            const onRestored = () => {
              if (live.current !== mine) return;
              sceneRefs.contextLost = false;
              setLost(false);
              pauseRun(); // a run started while the screen was black: rebuild behind the pause menu, never mid-drive
              setEpoch((n) => n + 1);
            };
            gl.domElement.addEventListener('webglcontextlost', onLost);
            gl.domElement.addEventListener('webglcontextrestored', onRestored);
            listeners.current = { el: gl.domElement, onLost, onRestored };
          }}
        >
          <CameraFar far={quality.cameraFar} />
          <AdaptiveResolution min={Math.min(quality.minDpr, maxDpr)} max={maxDpr} down={quality.fpsDown ?? 48} up={quality.fpsUp ?? 57} preset={quality} routeId={routeId} postOn={postOn} />
          <AnisotropyCap max={quality.maxAnisotropy} />
          <PerfProbe />
          <color attach="background" args={[HORIZON_COLOR]} />
          <fog attach="fog" args={[HORIZON_COLOR, 300, quality.fogFar]} />
          {/* SimulationDriver lives inside RouteWorld: exactly ONE per frame (two = double-speed physics) */}
          <EnvironmentController />
          <EnvironmentLighting enabled={quality.environment} dynamicProbeSize={quality.dynamicProbe} />
          <Lighting shadows={quality.shadows} shadowMapSize={quality.shadowMapSize} shadowMode={quality.shadowMode} csmCascades={quality.csmCascades} csmMaxFar={quality.csmMaxFar} />
          <Sky radius={quality.cameraFar * 0.9} />
          <RouteWorld key={routeId} />
          <Train />
          <Weather />
          <CameraRig />
          {postOn && (
            <PostFX
              quality={quality}
              ssrSetting={ssrSetting}
              heatHazeSetting={heatHazeSetting}
              motionBlurSetting={motionBlurSetting}
            />
          )}
        </Canvas>
      </ErrorBoundary>
      {lost && (
        <div role="status" style={lostStyle}>
          Graphics context lost. Restoring the 3D view…
        </div>
      )}
      <JumpVeil />
      <PerfOverlay />
    </>
  );
});

const jumpVeilBaseStyle = {
  position: 'fixed',
  inset: 0,
  zIndex: 140,
  background: '#080c12',
  pointerEvents: 'none',
};
const jumpVeilOnStyle = {
  ...jumpVeilBaseStyle,
  opacity: 1,
  transition: 'none',
};
const jumpVeilOffStyle = {
  ...jumpVeilBaseStyle,
  opacity: 0,
  transition: 'opacity 140ms ease-out',
};

/** Brief opaque cover while a > 150 m camera jump / teleport streams its new window. */
function JumpVeil() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    sceneRefs.setJumpVeil = setActive;
    return () => {
      if (sceneRefs.setJumpVeil === setActive) sceneRefs.setJumpVeil = null;
    };
  }, []);
  return <div role="status" aria-hidden={!active} style={active ? jumpVeilOnStyle : jumpVeilOffStyle} />;
}

const lostStyle = {
  position: 'fixed',
  inset: 0,
  zIndex: 9000,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgba(0, 0, 0, 0.55)',
  color: '#fff',
  font: '600 16px/1.4 system-ui, sans-serif',
  pointerEvents: 'none',
};

/** Removes the context-event listeners of the canvas they were added to. */
function detachContextListeners(ref) {
  const l = ref.current;
  if (!l) return;
  l.el.removeEventListener('webglcontextlost', l.onLost);
  l.el.removeEventListener('webglcontextrestored', l.onRestored);
  ref.current = null;
}

function makeComposerTarget(gl, w, h) {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  const useFloatDepth = !!gl.capabilities.reversedDepthBuffer;
  const depthTexture = useFloatDepth ? new THREE.DepthTexture(width, height, THREE.FloatType) : null;
  if (depthTexture) depthTexture.format = THREE.DepthFormat;
  const rt = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    stencilBuffer: false,
    ...(depthTexture ? { depthTexture } : {}),
  });
  rt.texture.name = 'EffectComposer.rt';
  return rt;
}

function makeComposerColorTarget(w, h) {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  // No depthBuffer/depthTexture on ping-pong targets so reading `sceneRt.depthTexture`
  // inside SSR / HeatHaze / MotionBlur can NEVER form a WebGL framebuffer feedback loop.
  const rt = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    stencilBuffer: false,
  });
  rt.texture.name = 'EffectComposer.color';
  return rt;
}

/**
 * Renders (scene, camera) once into an isolated `sceneRt` (which owns the FloatType
 * DepthTexture) and copies color into the composer's depth-free writeBuffer.
 */
function createSceneCapturePass(scene, camera, sceneRt, needsDepthCopy = true) {
  const copyMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tDiffuse: { value: null } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      void main() {
        gl_FragColor = texture2D(tDiffuse, vUv);
      }`,
  });
  const quad = new FullScreenQuad(copyMat);

  class SceneCapturePass extends Pass {
    constructor() {
      super();
      this.sceneRt = sceneRt;
      this.needsDepthCopy = needsDepthCopy;
      this.needsSwap = true;
    }
    setTarget(nextRt) {
      this.sceneRt = nextRt;
    }
    render(renderer, writeBuffer) {
      const prevAutoClear = renderer.autoClear;
      renderer.autoClear = true;
      const scale = Math.min(1, Math.max(0.5, Number(game.settings.renderScale ?? 1) || 1));
      const target = this.needsDepthCopy ? this.sceneRt : (this.renderToScreen ? null : writeBuffer);
      if (target && scale < 0.999) {
        applyRenderScale(renderer, target, null, target.width, target.height, scale);
      } else {
        renderer.setRenderTarget(target);
      }
      renderer.render(scene, camera);
      if (target && scale < 0.999) resetRenderScissor(renderer);
      renderer.autoClear = prevAutoClear;

      if (this.needsDepthCopy) {
        copyMat.uniforms.tDiffuse.value = this.sceneRt.texture;
        renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
        quad.render(renderer);
      }
    }
    dispose() {
      quad.dispose();
      copyMat.dispose();
    }
  }
  return new SceneCapturePass();
}

function syncComposerSize(gl, f, width, height) {
  const pr = gl.getPixelRatio();
  if (pr === f.pr && width === f.w && height === f.h) return;
  f.pr = pr;
  f.w = width;
  f.h = height;
  const ew = Math.max(1, Math.round(width * pr));
  const eh = Math.max(1, Math.round(height * pr));
  const nextSceneRt = makeComposerTarget(gl, ew, eh);
  f.sceneRt?.dispose();
  f.sceneRt = nextSceneRt;
  f.capture.setTarget(nextSceneRt);
  const dt = nextSceneRt.depthTexture ?? null;
  f.ssr?.setDepthTexture(dt);
  f.heat?.setDepthTexture(dt);
  f.blur?.setDepthTexture(dt);
  f.comp.reset(makeComposerColorTarget(ew, eh));
  f.comp._pixelRatio = pr;
  f.comp._width = width;
  f.comp._height = height;
  const hw = Math.max(1, Math.round(ew / 2));
  const hh = Math.max(1, Math.round(eh / 2));
  for (let i = 0; i < f.comp.passes.length; i++) {
    const pass = f.comp.passes[i];
    if (pass === f.bloom) pass.setSize(hw, hh);
    else pass.setSize(ew, eh);
  }
}

/**
 * Native-resolution final composite pass (post-tonemap, post-sRGB):
 * suppresses grain in dark night sky and applies static 1-LSB IGN anti-banding dither.
 */
function createFinalDitherPass() {
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uGrainStrength: { value: 0.008 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uGrainStrength;
      varying vec2 vUv;
      float ign(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
      }
      void main() {
        vec4 color = texture2D(tDiffuse, vUv);
        float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
        color.rgb += (ign(gl_FragCoord.xy + fract(uTime) * 60.0) - 0.5) * uGrainStrength * smoothstep(0.04, 0.25, luma);
        color.rgb += (ign(gl_FragCoord.xy) - 0.5) / 255.0; // Static anti-banding
        gl_FragColor = color;
      }`,
  });
  const quad = new FullScreenQuad(mat);
  class FinalDitherPass extends Pass {
    constructor() {
      super();
      this.needsSwap = true;
    }
    setTime(t) {
      mat.uniforms.uTime.value = t;
    }
    render(renderer, writeBuffer, readBuffer) {
      mat.uniforms.tDiffuse.value = readBuffer.texture;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      quad.render(renderer);
    }
    dispose() {
      quad.dispose();
      mat.dispose();
    }
  }
  return new FinalDitherPass();
}

/**
 * Post-processing (presets with postFx): isolated `sceneRt` (with FloatType DepthTexture)
 * + depth-free composer ping-pong buffers -> optional SSR + bloom + optional HeatHaze +
 * optional MotionBlur + SMAA + OutputPass + FinalDitherPass.
 */
function PostFX({ quality, ssrSetting, heatHazeSetting, motionBlurSetting }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const fx = useRef(null);

  const ssrEnabled = shouldEnableSsr(quality, { ssr: ssrSetting }, {
    reversedDepth: !!gl.capabilities?.reversedDepthBuffer,
    hasFloatDepth: !!gl.capabilities?.reversedDepthBuffer,
    hasHalfFloat: true,
  });
  const heatEnabled = shouldEnableHeatHaze(quality, { heatHaze: heatHazeSetting });
  const blurTaps = motionBlurTapsFor(quality, { motionBlur: motionBlurSetting });
  const blurStrength = motionBlurStrengthFor(motionBlurSetting ?? (quality?.motionBlur === 'on' ? 'medium' : 'off'));

  useEffect(() => {
    const pr = gl.getPixelRatio();
    const { width, height } = sizeRef.current;
    const ew = Math.max(1, Math.round(width * pr));
    const eh = Math.max(1, Math.round(height * pr));
    const useFloatDepth = !!gl.capabilities.reversedDepthBuffer;
    const sceneRt = makeComposerTarget(gl, ew, eh);
    const comp = new EffectComposer(gl, makeComposerColorTarget(ew, eh));
    const needsDepthCopy = ssrEnabled || heatEnabled || blurTaps > 0;
    const capture = createSceneCapturePass(scene, camera, sceneRt, needsDepthCopy);
    const ssr = ssrEnabled ? createSsrPass({ steps: quality.ssrSteps ?? 16, reversed: useFloatDepth }) : null;
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.round(ew / 2)), Math.max(1, Math.round(eh / 2))),
      0.35,
      0.5,
      0.92,
    );
    const heat = heatEnabled ? createHeatHazePass({ reversed: useFloatDepth }) : null;
    const blur = blurTaps > 0 ? createMotionBlurPass({ taps: blurTaps, reversed: useFloatDepth }) : null;
    const smaa = new SMAAPass();
    const output = new OutputPass();
    const dither = createFinalDitherPass();

    comp.addPass(capture);
    if (ssr) {
      ssr.setCamera(camera);
      ssr.setDepthTexture(sceneRt.depthTexture ?? null);
      comp.addPass(ssr);
    }
    comp.addPass(bloom);
    if (heat) {
      heat.setDepthTexture(sceneRt.depthTexture ?? null);
      comp.addPass(heat);
    }
    if (blur) {
      blur.setDepthTexture(sceneRt.depthTexture ?? null);
      comp.addPass(blur);
    }
    comp.addPass(smaa);
    comp.addPass(output);
    comp.addPass(dither);
    comp._pixelRatio = pr;
    comp._width = width;
    comp._height = height;
    for (let i = 0; i < comp.passes.length; i++) comp.passes[i].setSize(ew, eh);
    const state = { comp, sceneRt, capture, ssr, bloom, heat, blur, smaa, output, dither, useFloatDepth, pr, w: width, h: height, warmed: false, pendingKey: `${pr}|${width}|${height}`, pendingAt: 0, lastSyncAt: performance.now() };
    fx.current = state;
    sceneRefs.postFxWarmup = () => {
      const f = fx.current;
      if (!f || f.warmed) return;
      f.warmed = true;
      syncComposerSize(gl, f, sizeRef.current.width, sizeRef.current.height);
      f.lastSyncAt = performance.now();
      f.pendingKey = `${f.pr}|${f.w}|${f.h}`;
      gl.compile(scene, camera);
      if (f.dither) f.dither.setTime(state.clock.elapsedTime);
    f.comp.render();
    };
    return () => {
      if (sceneRefs.postFxWarmup) sceneRefs.postFxWarmup = null;
      fx.current = null;
      state.sceneRt?.dispose();
      comp.dispose();
      capture.dispose();
      ssr?.dispose();
      bloom.dispose();
      heat?.dispose();
      blur?.dispose();
      smaa.dispose();
      output.dispose();
      dither.dispose();
    };
  }, [gl, scene, camera, ssrEnabled, heatEnabled, blurTaps, quality.ssrSteps]);

  // priority 1: runs after the scene's own updates (priority 0) and draws the frame instead of R3F
  useFrame((state) => {
    const f = fx.current;
    if (!f) return;
    const { width, height } = state.size;
    if (width > 0 && height > 0) {
      const pr = state.gl.getPixelRatio();
      if (pr !== f.pr || width !== f.w || height !== f.h) {
        const key = `${pr}|${width}|${height}`;
        const now = performance.now();
        if (f.pendingKey !== key) {
          f.pendingKey = key;
          f.pendingAt = now;
        }
        // Debounce composer render-target reallocations (>= 250 ms) so DPR stepping does not thrash.
        if (now - f.pendingAt >= 250 && now - f.lastSyncAt >= 250) {
          f.lastSyncAt = now;
          syncComposerSize(state.gl, f, width, height);
        }
      } else {
        f.pendingKey = `${pr}|${width}|${height}`;
      }
    }
    if (f.ssr) {
      f.ssr.setRain(envState.rain ?? 0);
      f.ssr.setReversedDepth(!!state.gl.capabilities?.reversedDepthBuffer);
    }
    if (f.heat) {
      const isSummerMidday = game.settings.timeOfDay === 'noon' && game.settings.weather === 'clear';
      const isDiesel = game.settings.locomotive === 'wdm3d';
      const brakeHeat = Math.min(1, Math.max(0, (game.train?.brake ?? 0) * ((game.train?.speedMps ?? 0) / 25)));
      f.heat.setParams({
        time: state.clock.elapsedTime,
        strength: heatHazeStrengthFor({ isSummerMidday, isDiesel, brakeHeat, rain: envState.rain ?? 0 }),
        near: camera.near,
        far: camera.far,
        reversedDepth: !!state.gl.capabilities?.reversedDepthBuffer,
      });
    }
    if (f.blur) {
      f.blur.updateCamera(camera);
      f.blur.setParams({
        strength: blurStrength,
        cabMask: game.cameraMode === 'cab' ? 0.35 : 1.0,
        reversedDepth: !!state.gl.capabilities?.reversedDepthBuffer,
      });
    }
    if (f.dither) f.dither.setTime(state.clock.elapsedTime);
    f.comp.render();
  }, 1);
  return null;
}

/** Pause a run in progress (photo mode returns to it first); other screens stay as they are. */
function pauseRun() {
  if (game.screen === 'photo') exitPhotoMode();
  if (game.screen === 'playing') togglePause();
}

/** Applies the quality preset's view distance when it changes at runtime. */
function CameraFar({ far }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.far = far;
    camera.updateProjectionMatrix();
  }, [camera, far]);
  return null;
}

// The renderer's own getMaxAnisotropy, saved once per capabilities object so
// AnisotropyCap always wraps the original and never a previous wrapper.
const originalMaxAnisotropy = new WeakMap();

/**
 * Caps anisotropic texture filtering for presets that set `maxAnisotropy`
 * (Ultra Low: 1 = off). Three.js asks `capabilities.getMaxAnisotropy()` each
 * time it sets a texture's parameters and uses min(texture.anisotropy, that),
 * so we wrap that function. It only affects textures uploaded after the
 * switch; ones already on the GPU keep their setting until re-uploaded.
 * `max` undefined (every other preset) = the original function, as before.
 */
function AnisotropyCap({ max }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const caps = gl.capabilities;
    if (!caps || typeof caps.getMaxAnisotropy !== 'function') return undefined;
    if (!originalMaxAnisotropy.has(caps)) originalMaxAnisotropy.set(caps, caps.getMaxAnisotropy);
    const original = originalMaxAnisotropy.get(caps);
    if (typeof max === 'number') caps.getMaxAnisotropy = () => Math.min(max, original());
    else caps.getMaxAnisotropy = original;
    return () => {
      caps.getMaxAnisotropy = original;
    };
  }, [gl, max]);
  return null;
}

// Automatic quality fallback (setting `autoQuality`, gameStore lowerQualityAuto):
// seconds of play, never counting paused time or windows with a frame > 0.25 s.
const FALLBACK = {
  slowFor: 5, // FPS below `down` at the lowest resolution for this long…
  warmUp: 8, // …at least this long after the route world was built (shaders, uploads)…
  cooldown: 15, // …and this long after the last preset change
};

/**
 * Dynamic resolution: if the frame rate drops below `down` FPS (preset
 * `fpsDown`, default 48) we render fewer pixels (lower device-pixel-ratio),
 * and raise it again when it stays above `up` (preset `fpsUp`, default 57).
 * Pixel count is the #1 cost on integrated laptop GPUs, and at big
 * stations on every GPU (LIVING_WORLD_PLAN §1).
 * Down quickly (checked every 0.5 s, bigger steps when it is very slow), up
 * slowly (3 s of good frames per step), so a station arrival costs a moment of
 * long frames instead of several seconds and the resolution doesn't pump.
 *
 * The safety net under it: when the resolution is already at its minimum and
 * the game still can't hold `down` FPS while driving (FALLBACK), the graphics
 * preset steps one notch down (lowerQualityAuto: High → Medium → Low → Ultra
 * Low, with a toast). The measurement starts again after every change.
 */
function AdaptiveResolution({ min, max, down = 48, up = 57, preset, routeId, postOn = false }) {
  const setDpr = useThree((s) => s.setDpr);
  const st = useRef({ dpr: max, time: 0, frames: 0, good: 0, longFrame: false, slow: 0, warm: 0, since: Infinity, preset });
  useEffect(() => {
    st.current.dpr = max;
    setDpr(max);
    game.renderScale = max;
  }, [max, setDpr]);
  // a new route world compiles and uploads everything again: let it settle first
  useEffect(() => {
    st.current.warm = 0;
    st.current.slow = 0;
  }, [routeId]);
  // a new preset (the player's or the fallback's): measure afresh, then wait out the cooldown
  useEffect(() => {
    const s = st.current;
    if (s.preset !== preset) s.since = 0;
    s.preset = preset;
    s.slow = 0;
  }, [preset]);
  useFrame((_, delta) => {
    const s = st.current;
    if (game.screen !== 'playing' && game.screen !== 'title') return;
    // Fixed render scale: no mid-game setDpr / EffectComposer target reallocation stalls.
    s.time += Math.min(delta, 0.25);
    s.frames++;
    if (delta > 0.25) s.longFrame = true;
    if (s.time < 0.5) return;
    const fps = s.frames / s.time;
    const windowTime = s.time;
    const longFrame = s.longFrame;
    s.time = 0;
    s.frames = 0;
    s.longFrame = false;

    // automatic quality fallback: driving only
    if (game.screen !== 'playing' || longFrame) return;
    s.warm += windowTime;
    s.since += windowTime;
    s.slow = s.warm >= FALLBACK.warmUp && fps < down ? s.slow + windowTime : 0;
    if (s.slow >= FALLBACK.slowFor && s.warm >= FALLBACK.warmUp && s.since >= FALLBACK.cooldown && game.settings.autoQuality !== 'off') {
      s.slow = 0;
      s.since = 0;
      lowerQualityAuto();
    }
  });
  return null;
}
