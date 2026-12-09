import GameCanvas from '../game/GameCanvas.jsx';
import { useGameSnapshot, useGameValue, game, publish, route, selectRoute, startJourney, setCamera, updateSettings } from '../game/state/gameStore.js';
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

export default function App() {
  useKeyboardControls();
  // only the screen: each screen subscribes to its own fields
  const screen = useGameValue((s) => s.screen);
  const inGame = screen === 'playing' || screen === 'paused' || screen === 'confirmRestart' || screen === 'completed';

  return (
    <div className="app">
      <GameCanvas />
      {screen === 'loading' && <LoadingScreen />}
      {screen === 'title' && <StartScreen />}
      {inGame && <InGameHud screen={screen} />}
      {screen === 'paused' && <PauseMenu />}
      {screen === 'photo' && <PhotoMode />}
      {screen === 'confirmRestart' && <RestartConfirm />}
      {screen === 'completed' && <JourneyComplete />}
    </div>
  );
}
