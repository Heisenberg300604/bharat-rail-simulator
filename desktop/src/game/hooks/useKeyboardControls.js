// Keyboard → game input. Held keys set flags in game.input that the simulation
// reads every step; single-press keys call store actions.
import { useEffect } from 'react';
import {
  game,
  togglePause,
  requestRestart,
  confirmRestart,
  cancelRestart,
  toggleCamera,
  toggleHeadlight,
  toggleCabLight,
  toggleWipers,
  acknowledgeVcd,
  cycleDirection,
  emergencyBrake,
  setCamera,
  releaseAllInputs,
  publish,
  enterPhotoMode,
  exitPhotoMode,
  cycleDroneMode,
  toggleDroneLook,
  toggleCameraPicker,
  toggleHud,
  toggleRouteMap,
  toggleStationMap,
  requestPlatformAction,
} from '../state/gameStore.js';
import { photoKeys } from '../components/Cameras/photoInput.js';
import { droneKeys, releaseDroneKeys } from '../components/Cameras/droneInput.js';

// e.code is the physical key, so this works on non-QWERTY layouts too.
const HELD_KEYS = {
  KeyW: 'leverUp',
  ArrowUp: 'leverUp',
  KeyS: 'leverDown',
  ArrowDown: 'leverDown',
  Space: 'brakeApply',
  KeyX: 'brakeRelease',
  KeyH: 'horn',
  KeyB: 'sand', // sander (foot switch on the real loco)
};

const PRESS_KEYS = {
  KeyF: cycleDirection,
  KeyL: toggleHeadlight,
  KeyK: toggleCabLight,
  KeyI: toggleWipers,
  KeyV: acknowledgeVcd,
  KeyC: toggleCamera,
  KeyR: requestRestart,
  KeyQ: requestPlatformAction,
  KeyE: emergencyBrake,
  Backspace: emergencyBrake,
  Digit1: () => setCamera('cab'),
  Digit2: () => setCamera('interior'),
  Digit3: () => setCamera('door'),
  Digit4: () => setCamera('rear'),
  Digit5: () => setCamera('orbit'),
  Digit6: () => setCamera('trackside'),
  Digit7: () => setCamera('drone'),
  Digit8: () => setCamera('bird'),
  Digit9: () => setCamera('chase'),
  Tab: toggleCameraPicker,
  KeyU: toggleHud,
  KeyM: toggleRouteMap,
  KeyG: cycleDroneMode, // drone only
  KeyT: () => (game.cameraMode === 'drone' ? toggleDroneLook() : toggleStationMap()),
};

/** True while the drone is flying: W A S D Q Z, Page Up/Down and Shift steer it. */
const droneFlying = () => game.cameraMode === 'drone' && game.drone.mode === 'fly';

export function useKeyboardControls() {
  useEffect(() => {
    function onKeyDown(e) {
      // Let form controls (native inputs or custom select comboboxes/listboxes) keep their own keys.
      const tag = e.target?.tagName;
      const inCustomMenu = !!e.target?.closest?.('[data-ui-control="select"], [role="listbox"]');
      const hasOpenCustomSelect = !!document.querySelector('[data-custom-select-open="true"]');
      const inForm = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || inCustomMenu;

      if (game.screen === 'photo') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          exitPhotoMode();
          e.preventDefault();
          return;
        }
        if (!inForm && e.code in photoKeys) {
          photoKeys[e.code] = true;
          e.preventDefault();
        }
        return;
      }
      // A window (Settings/Controls from the pause menu) is open: Esc closes just that window
      // (Modal handles it), and P must not jump into photo mode behind it.
      if (document.querySelector('dialog[open]') && (e.code === 'Escape' || e.code === 'KeyP')) return;
      if (e.code === 'KeyP' && !inForm && (game.screen === 'playing' || game.screen === 'paused')) {
        enterPhotoMode();
        e.preventDefault();
        return;
      }

      if (e.code === 'Escape') {
        if (hasOpenCustomSelect) return;
        if (game.screen === 'title') return;
        if (game.cameraPicker && game.screen === 'playing') toggleCameraPicker(false);
        else if (game.routeMapOpen && game.screen === 'playing') toggleRouteMap(false);
        else if (game.stationMapOpen && game.screen === 'playing') toggleStationMap(false);
        else if (game.screen === 'confirmRestart') cancelRestart();
        else togglePause();
        e.preventDefault();
        return;
      }

      if (game.screen === 'confirmRestart') {
        if (e.code === 'Enter' || e.code === 'KeyY') confirmRestart();
        if (e.code === 'KeyN') cancelRestart();
        return;
      }

      if (game.screen === 'completed' && e.code === 'KeyR') {
        requestRestart();
        return;
      }

      if (game.screen !== 'playing' || inForm) return;

      if (droneFlying() && e.code in droneKeys) {
        e.preventDefault();
        droneKeys[e.code] = true;
        // W / S were the lever: make sure it is not left moving
        if (e.code === 'KeyW' && game.input.leverUp) game.input.leverUp = false;
        if (e.code === 'KeyS' && game.input.leverDown) game.input.leverDown = false;
        return;
      }

      const held = HELD_KEYS[e.code];
      if (held) {
        e.preventDefault(); // stop Space/arrows scrolling the page
        if (!game.input[held]) {
          game.input[held] = true;
          publish();
        }
        return;
      }
      const action = PRESS_KEYS[e.code];
      if (action && !e.repeat) {
        e.preventDefault();
        action();
      }
    }

    function onKeyUp(e) {
      if (e.code in photoKeys) photoKeys[e.code] = false;
      if (e.code in droneKeys) droneKeys[e.code] = false;
      const held = HELD_KEYS[e.code];
      if (held && game.input[held]) {
        game.input[held] = false;
        publish();
      }
    }

    // If the window loses focus we never get keyup, so release everything
    // (otherwise the horn or throttle could get "stuck").
    function onBlur() {
      releaseAllInputs();
      releaseDroneKeys();
      publish();
    }
    function onVisibility() {
      if (document.hidden && game.screen === 'playing') togglePause();
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}
