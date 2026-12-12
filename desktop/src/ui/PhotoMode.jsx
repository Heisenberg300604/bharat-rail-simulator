// Photo mode bar: the run is frozen, the HUD hidden; a free camera orbits a
// pivot (see CameraRig). Pick the light and weather, then take a PNG.
import { useState } from 'react';
import { exitPhotoMode, showToast, updateSettings, useGameValue } from '../game/state/gameStore.js';
import { sceneRefs } from '../game/state/sceneRefs.js';
import { ROUTE } from '../game/config/gameConfig.js';
import EnvironmentPicker from './EnvironmentPicker.jsx';
import { canvasToPngBlob, isTauri, savePngFile } from '../desktop/tauriBridge.js';

async function takePhoto() {
  try {
    const gl = sceneRefs.gl;
    if (!gl || !sceneRefs.scene || !sceneRefs.camera) return;
    gl.render(sceneRefs.scene, sceneRefs.camera); // the drawing buffer is cleared after each frame, so draw one now
    const fileName = `bharat-rail-${ROUTE.id}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`;
    const blob = await canvasToPngBlob(gl.domElement); // read at call time, so the frame drawn above is what is saved
    if (isTauri()) {
      await savePngFile(blob, fileName);
      return;
    }
    const a = document.createElement('a');
    a.download = fileName;
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (err) {
    console.error('[brs] photo failed', err);
    showToast('The photo could not be saved. The game is still running.');
  }
}

export default function PhotoMode() {
  const settings = useGameValue((s) => s.settings); // the same object until a setting changes
  const [hidden, setHidden] = useState(false);
  if (hidden)
    return (
      <button type="button" className="photo-show btn btn--ghost" onClick={() => setHidden(false)}>
        Show controls
      </button>
    );
  return (
    <div className="photo-bar" role="toolbar" aria-label="Photo mode">
      <div className="photo-bar__row">
        <strong>Photo mode</strong>
        <span className="photo-bar__keys">Drag: orbit · Wheel: zoom · W A S D: move · Q / E: down / up · Shift: faster · Esc: back to driving</span>
      </div>
      <div className="photo-bar__row">
        <EnvironmentPicker settings={settings} />
        <label className="photo-bar__fov" htmlFor="photo-fov">
          <span>Lens</span>
          <input id="photo-fov" type="range" min="20" max="90" step="1" value={settings.fov} onChange={(e) => updateSettings({ fov: Number(e.target.value) })} />
          <span className="num">{settings.fov}°</span>
        </label>
        <div className="photo-bar__buttons">
          <button type="button" className="btn btn--primary" onClick={takePhoto}>
            Take photo
          </button>
          <button type="button" className="btn" onClick={() => setHidden(true)}>
            Hide bar
          </button>
          <button type="button" className="btn" onClick={exitPhotoMode}>
            Back to driving
          </button>
        </div>
      </div>
    </div>
  );
}
