// Pause menu (Esc): a short list of actions. Every setting lives in the Settings window
// (SettingsPanel, shared with the title screen; `inRun` adds lighting/weather, loco and
// coaches), the key list in the Controls window.
import { memo, useCallback, useMemo, useState } from 'react';
import { togglePause, requestRestart, returnToTitle, enterPhotoMode, trips, skipNetworkLeg, useGameValue } from '../game/state/gameStore.js';
import { ROUTE } from '../game/config/gameConfig.js';
import { NETWORK } from '../game/network/indiaNetwork.js';
import { formatClock } from '../game/network/trip.js';
import ControlsTable from './ControlsTable.jsx';
import Modal from './Modal.jsx';
import SettingsPanel from './SettingsPanel.jsx';
import { isTauri, quitApp } from '../desktop/tauriBridge.js';

export default memo(function PauseMenu() {
  const settings = useGameValue((s) => s.settings);
  const [modal, setModal] = useState(null); // null | 'settings' | 'controls'
  const closeModal = useCallback(() => setModal(null), []);

  const hubs = useMemo(() => (code) => NETWORK.hubs[code]?.short ?? NETWORK.hubs[code]?.name ?? code, []);
  const netTrip = ROUTE.meta?.network && trips.trip?.legs?.[trips.trip.index]?.id === ROUTE.id ? trips.trip : null;
  const nextDriveIdx = netTrip
    ? netTrip.legs.findIndex((l, i) => i > netTrip.index && (!netTrip.highlights || l.highlight))
    : -1;
  const nextDriveLeg = nextDriveIdx >= 0 ? netTrip.legs[nextDriveIdx] : null;
  const netTitle = netTrip
    ? netTrip.name || (netTrip.stops?.length ? netTrip.stops.map(hubs).join(' → ') : `${hubs(netTrip.from)} → ${hubs(netTrip.to)}`)
    : null;

  return (
    <div className="overlay">
      <div className="panel panel--menu ui-glass" role="dialog" aria-modal="true" aria-labelledby="pause-title">
        <div className="panel__head pause-head">
          <div>
            <p className="eyebrow">{netTrip && netTrip.legs.length > 1 ? `Leg ${netTrip.index + 1} of ${netTrip.legs.length}` : 'PAUSED'}</p>
            <h2 id="pause-title">{ROUTE.meta.shortName}</h2>
            <p className="pause-route">
              {netTitle ?? ROUTE.meta.name} {netTrip ? <small>· {formatClock(netTrip.clockMin)}</small> : null}
            </p>
          </div>
          <kbd className="pause-esc">ESC</kbd>
        </div>

        <div className="menu-buttons menu-buttons--grid">
          <button type="button" className="btn btn--primary menu-buttons__wide" onClick={togglePause} autoFocus>
            Resume
          </button>
          {nextDriveLeg && (
            <button
              type="button"
              className="btn menu-buttons__wide"
              onClick={skipNetworkLeg}
              title="Ride current leg as passenger and continue to the next connecting leg"
            >
              Skip to Leg {nextDriveIdx + 1} ({nextDriveLeg.from} → {nextDriveLeg.to})
            </button>
          )}
          <button type="button" className="btn" onClick={() => setModal('settings')}>
            Settings
          </button>
          <button type="button" className="btn" onClick={() => setModal('controls')}>
            Controls
          </button>
          <button type="button" className="btn" onClick={enterPhotoMode}>
            Photo Mode (P)
          </button>
          <button type="button" className="btn" onClick={requestRestart}>
            Restart Run
          </button>
        </div>

        <div className="pause-footer">
          <button type="button" className="pause-footer__link" onClick={returnToTitle}>
            Title Screen
          </button>
          {isTauri() && (
            <>
              <span className="pause-footer__sep" aria-hidden="true">·</span>
              <button type="button" className="pause-footer__link is-danger" onClick={quitApp}>
                Quit to Desktop
              </button>
            </>
          )}
        </div>
      </div>

      {modal === 'settings' && (
        <Modal title="Settings" subtitle="Lighting, train, graphics, audio & rules" onClose={closeModal} wide accent="#fb923c">
          <SettingsPanel settings={settings} inRun />
        </Modal>
      )}
      {modal === 'controls' && (
        <Modal title="Controls" subtitle="Keyboard & HUD" onClose={closeModal} wide accent="#64748b">
          <ControlsTable />
        </Modal>
      )}
    </div>
  );
});
