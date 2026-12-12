import { confirmRestart, cancelRestart, origin } from '../game/state/gameStore.js';

export default function RestartConfirm() {
  return (
    <div className="overlay">
      <div className="panel panel--small" role="alertdialog" aria-modal="true" aria-labelledby="restart-title">
        <p className="eyebrow">Confirm Action</p>
        <h2 id="restart-title">Restart journey?</h2>
        <p>The train will return to {origin.name} and your current run progress will be lost.</p>
        <div className="menu-buttons menu-buttons--row">
          <button type="button" className="btn btn--primary" onClick={confirmRestart} autoFocus>
            Restart <kbd>Y</kbd>
          </button>
          <button type="button" className="btn" onClick={cancelRestart}>
            Cancel <kbd>N</kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
