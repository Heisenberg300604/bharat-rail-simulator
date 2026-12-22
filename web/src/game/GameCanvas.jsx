// The 3D view. Everything inside <Canvas> is Three.js, written as React
// components via React Three Fiber.
import { Component, memo, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { STATIONS } from './config/gameConfig.js';
import { ShaderChunk } from 'three';

// Fog by true distance from the camera, not depth along the view: scenery is hidden by distance
// (ChunkedInstances, sceneryDistance = fogFar), so with depth fog objects at the screen sides popped
// out while still visible. Set before any material compiles.
ShaderChunk.fog_vertex = '#ifdef USE_FOG\n\tvFogDepth = length( mvPosition.xyz );\n#endif';
// Realistic night (docs/NIGHT_PLAN.md N4): a spot light with penumbra 1 gets a headlight's shape, a hot centre in a wide soft
// spread. Any other penumbra keeps three's own falloff.
ShaderChunk.lights_pars_begin = ShaderChunk.lights_pars_begin.replace(
  'return smoothstep( coneCosine, penumbraCosine, angleCosine );',
  `float edge = smoothstep( coneCosine, penumbraCosine, angleCosine );
	if ( penumbraCosine < 0.99999 ) return edge;
	float off = 1.0 - angleCosine;
	return edge * ( 0.76 * exp( - off * 420.0 ) + 0.26 * exp( - off * 24.0 ) );`,
);
import { game, publish, useGameValue, useQuality, lowerQualityAuto, togglePause, exitPhotoMode } from './state/gameStore.js';
import { sceneRefs } from './state/sceneRefs.js';
import { reversedDepth } from './state/renderCaps.js';
import SimulationDriver from './SimulationDriver.jsx';
import TrackRoute from './components/Track/TrackRoute.jsx';
import Train from './components/Train/Train.jsx';
import Station from './components/Stations/Station.jsx';
import Scenery from './components/Environment/Scenery.jsx';
import Road from './components/Environment/Road.jsx';
import Terrain from './components/Environment/Terrain.jsx';
import Structures from './components/Environment/Structures.jsx';
import Landmarks from './components/Environment/Landmarks.jsx';
import Signals from './components/Environment/Signals.jsx';
import SpeedBoards from './components/Environment/SpeedBoards.jsx';
import LinesideBoards from './components/Environment/LinesideBoards.jsx';
import TrackMachines from './components/Environment/TrackMachines.jsx';
import IncidentBoards from './components/Environment/IncidentBoards.jsx';
import DieselSmoke from './components/Train/DieselSmoke.jsx';
import PassDust from './components/Environment/PassDust.jsx';
import DerailmentSite from './components/Environment/DerailmentSite.jsx';
import Guard from './components/People/Guard.jsx';
import { Sky, Lighting, EnvironmentLighting, EnvironmentController, HORIZON_COLOR } from './components/Environment/Atmosphere.jsx';
import Weather from './components/Environment/Weather.jsx';
import Crowds from './components/People/Crowds.jsx';
import CameraRig from './components/Cameras/CameraRig.jsx';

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
      <Part name="DieselSmoke">
        <DieselSmoke />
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
        // GPU reset, driver update, too many tabs: the browser takes the WebGL
        // context away. preventDefault() asks it to give one back; meanwhile
        // the run is paused. When it comes back the Canvas is remounted (above),
        // and the game stays paused until the player resumes.
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          if (live.current !== mine) return;
          sceneRefs.contextLost = true;
          pauseRun();
        });
        gl.domElement.addEventListener('webglcontextrestored', () => {
          if (live.current !== mine) return;
          sceneRefs.contextLost = false;
          pauseRun(); // a run started while the screen was black: rebuild behind the pause menu, never mid-drive
          setEpoch((n) => n + 1);
        });
      }}
    >
      <CameraFar far={quality.cameraFar} />
      <AdaptiveResolution min={Math.min(quality.minDpr, maxDpr)} max={maxDpr} down={quality.fpsDown ?? 48} up={quality.fpsUp ?? 57} preset={quality} routeId={routeId} />
      <AnisotropyCap max={quality.maxAnisotropy} />
      <color attach="background" args={[HORIZON_COLOR]} />
      <fog attach="fog" args={[HORIZON_COLOR, 300, quality.fogFar]} />
      {/* SimulationDriver lives inside RouteWorld: exactly ONE per frame (two = double-speed physics) */}
      <EnvironmentController />
      <EnvironmentLighting enabled={quality.environment} />
      <Lighting shadows={quality.shadows} shadowMapSize={quality.shadowMapSize} />
      <Sky radius={quality.cameraFar * 0.9} />
      <RouteWorld key={routeId} />
      <Train />
      <Weather />
      <CameraRig />
    </Canvas>
  );
});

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
function AdaptiveResolution({ min, max, down = 48, up = 57, preset, routeId }) {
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
    s.time += Math.min(delta, 0.25);
    s.frames++;
    if (delta > 0.25) s.longFrame = true; // tab switch, alert, debugger: not the game being slow
    if (s.time < 0.5) return;
    const fps = s.frames / s.time;
    const windowTime = s.time;
    const longFrame = s.longFrame;
    s.time = 0;
    s.frames = 0;
    s.longFrame = false;
    let next = s.dpr;
    if (fps < down && s.dpr > min) {
      next = Math.max(min, s.dpr - (fps < 30 ? 0.3 : fps < 40 ? 0.2 : 0.1));
      s.good = 0;
    } else if (fps > up) {
      if (++s.good >= 6 && s.dpr < max) {
        next = Math.min(max, s.dpr + 0.1);
        s.good = 0;
      }
    } else s.good = 0;
    if (next !== s.dpr) {
      s.dpr = Math.round(next * 100) / 100;
      setDpr(s.dpr);
      game.renderScale = s.dpr;
    }

    // automatic quality fallback: driving only
    if (game.screen !== 'playing' || longFrame) return;
    s.warm += windowTime;
    s.since += windowTime;
    s.slow = fps < down && s.dpr <= min + 0.001 ? s.slow + windowTime : 0;
    if (s.slow >= FALLBACK.slowFor && s.warm >= FALLBACK.warmUp && s.since >= FALLBACK.cooldown && game.settings.autoQuality !== 'off') {
      s.slow = 0;
      s.since = 0; // also when already at the lowest preset: don't ask again every half second
      lowerQualityAuto();
    }
  });
  return null;
}
