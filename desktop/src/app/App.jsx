import { useEffect, useState } from 'react';
import GameCanvas from '../game/GameCanvas.jsx';
import { useGameSnapshot, useGameValue, game, publish, route, selectRoute, startJourney, setCamera, updateSettings, ROUTE_FADE_MS } from '../game/state/gameStore.js';
import { useKeyboardControls } from '../game/hooks/useKeyboardControls.js';
import StartScreen from '../ui/StartScreen.jsx';
import LoadingScreen from '../ui/LoadingScreen.jsx';
import HUD from '../ui/HUD.jsx';
import PauseMenu from '../ui/PauseMenu.jsx';
import RestartConfirm from '../ui/RestartConfirm.jsx';
import JourneyComplete from '../ui/JourneyComplete.jsx';
import PhotoMode from '../ui/PhotoMode.jsx';
import LessonPanel from '../ui/LessonPanel.jsx';
import { sceneRefs } from '../game/state/sceneRefs.js';
import { audioEngine } from '../game/audio/audioEngine.js';
import * as gameConfig from '../game/config/gameConfig.js';
import { isTauri, setDiscordPresence, toggleFullscreen } from '../desktop/tauriBridge.js';

// Development-only helper for testing in the browser console, e.g.
//   __BRS__.teleport(7300, 40)   → jump 7.3 km down the line at 40 km/h
//   __BRS__.selectRoute('pamban') → switch route
if (import.meta.env.DEV) {
  window.__BRS__ = {
    game,
    get route() {
      return route;
    },
    selectRoute,
    startJourney,
    updateSettings,
    cfg: gameConfig, // live route data (STATIONS, ROUTE, AI_TRAINS…)
    setCamera,
    sceneRefs,
    audioEngine,
    teleport(distance, kmh = 0) {
      game.train.routeDistance = game.train.previousRouteDistance = distance;
      game.train.speedMps = kmh / 3.6;
      publish();
    },
    /**
     * Fixed debug camera in route coordinates (for repeatable screenshots):
     * __BRS__.view(s, lat, height, lookS, lookLat, lookHeight); __BRS__.view(null) releases it.
     * Heights are above the ground at that spot.
     */
    view(s, lat = 0, h = 20, ts = s + 200, tlat = 0, th = 0) {
      if (s == null) {
        sceneRefs.debugCam = null;
        return;
      }
      const g = (ss, ll) => window.__BRS__.terrain?.groundY(ss, ll) ?? 0;
      const a = route.sample(s, {});
      const b = route.sample(ts, {});
      sceneRefs.debugCam = {
        pos: [a.x + a.lx * lat, g(s, lat) + h, a.z + a.lz * lat],
        look: [b.x + b.lx * tlat, g(ts, tlat) + th, b.z + b.lz * tlat],
      };
    },
    /** Draw calls and triangles of the last frame. */
    stats() {
      const i = sceneRefs.gl?.info.render;
      return i && { calls: i.calls, triangles: i.triangles };
    },
  };
  import('../game/world/terrain.js').then((m) => {
    Object.defineProperty(window.__BRS__, 'terrain', { get: () => m.terrain, configurable: true });
  });
}

/**
 * The driving HUD and the driver-school panel: the only UI that follows the
 * whole ~10 Hz snapshot. Kept apart so App and the menus don't re-render with it.
 */
function InGameHud({ screen }) {
  const s = useGameSnapshot();
  return (
    <>
      <HUD s={s} />
      {s.lesson && (screen === 'playing' || screen === 'paused') && <LessonPanel lesson={s.lesson} />}
    </>
  );
}

/** How long the loading screen takes to fade away once the new world is ready. */
const LOADING_FADE_MS = 450;

/**
 * The loading screen, kept for LOADING_FADE_MS after loading ends so it fades
 * off the new scene instead of vanishing in one frame.
 */
function LoadingLayer({ active }) {
  const [shown, setShown] = useState(active);
  if (active && !shown) setShown(true); // back to loading: show again at once
  useEffect(() => {
    if (active || !shown) return;
    const id = setTimeout(() => setShown(false), LOADING_FADE_MS);
    return () => clearTimeout(id);
  }, [active, shown]);
  return shown ? <LoadingScreen leaving={!active} fadeMs={LOADING_FADE_MS} /> : null;
}

export default function App() {
  useKeyboardControls();
  // only the screen: each screen subscribes to its own fields
  const screen = useGameValue((s) => s.screen);
  const routeFade = useGameValue((s) => s.routeFade);
  const locomotive = useGameValue((s) => s.settings?.locomotive);
  const inGame = screen === 'playing' || screen === 'paused' || screen === 'confirmRestart' || screen === 'completed';

  useEffect(() => {
    if (!isTauri()) return;
    const onKeyDown = (e) => {
      if (e.key === 'F11') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    const routeName = gameConfig.ROUTE?.meta?.shortName ?? 'Indian Railways';
    const locoLabel = (gameConfig.LOCOMOTIVES?.[locomotive]?.label ?? locomotive ?? 'WAP-7').split(' ·')[0];
    if (screen === 'title') {
      setDiscordPresence('In Main Menu', `Ready: ${routeName}`);
    } else if (screen === 'paused') {
      setDiscordPresence(`Paused · ${routeName}`, locoLabel);
    } else if (inGame || screen === 'photo') {
      setDiscordPresence(`Driving ${routeName}`, `Locomotive: ${locoLabel}`);
    }
  }, [screen, locomotive, inGame]);

  return (
    <div className="app">
      <GameCanvas />
      {/* A route switch (selectRoute): fades to dark, stays dark while the new world builds and
          settles, then fades off it. Always mounted so it can animate. It replaces the loading card
          then: a plain dark screen can't stutter while the page is busy. */}
      <div className={`screen-veil ${routeFade ? 'is-on' : ''}`} style={{ '--veil-ms': `${ROUTE_FADE_MS}ms` }} aria-hidden="true">
        {routeFade && screen === 'loading' && (
          <div className="screen-veil__hint">
            <span className="screen-veil__spinner" />
            Loading {gameConfig.ROUTE.meta.shortName}…
          </div>
        )}
      </div>
      <LoadingLayer active={screen === 'loading' && !routeFade} />
      {screen === 'title' && <StartScreen />}
      {inGame && <InGameHud screen={screen} />}
      {screen === 'paused' && <PauseMenu />}
      {screen === 'photo' && <PhotoMode />}
      {screen === 'confirmRestart' && <RestartConfirm />}
      {screen === 'completed' && <JourneyComplete />}
    </div>
  );
}
