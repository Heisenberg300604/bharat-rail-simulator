import { memo, useEffect, useMemo, useState } from 'react';
import { HORN_INDEX_URL } from '../game/audio/audioManifest.js';
import { audioEngine } from '../game/audio/audioEngine.js';
import { togglePause, requestRestart, returnToTitle, updateSettings, enterPhotoMode, trips, skipNetworkLeg, useGameValue } from '../game/state/gameStore.js';
import { QUALITY_PRESETS, LOCOMOTIVES, CONSISTS, pickableLocos, ROUTE } from '../game/config/gameConfig.js';
import { NETWORK } from '../game/network/indiaNetwork.js';
import { formatClock } from '../game/network/trip.js';
import ControlsTable from './ControlsTable.jsx';
import EnvironmentPicker from './EnvironmentPicker.jsx';
import CustomSelect from './CustomSelect.jsx';

let hornListCache = null;
function engineHornList() {
  return (audioEngine.hornIndex ?? []).filter((h) => h.kind !== 'distant');
}
function useHornList() {
  const [list, setList] = useState(() => {
    const fromEngine = engineHornList();
    return fromEngine.length ? fromEngine : (hornListCache ?? []);
  });
  useEffect(() => {
    if (hornListCache || engineHornList().length) return;
    fetch(HORN_INDEX_URL)
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => {
        hornListCache = (Array.isArray(d) ? d : d.horns ?? []).filter((h) => h.kind !== 'distant');
        setList(hornListCache);
      })
      .catch(() => setList([]));
  }, []);
  return list;
}

const NO_MODELS = {};

export default memo(function PauseMenu() {
  const settings = useGameValue((s) => s.settings);
  const locoModels = useGameValue((s) => s.locoModels) ?? NO_MODELS;
  const horns = useHornList();

  const ambienceOpts = useMemo(
    () => [
      { value: 'occasional', label: 'Occasional (comes and goes)' },
      { value: 'always', label: 'Always' },
      { value: 'off', label: 'Off' },
    ],
    [],
  );
  const qualityOpts = useMemo(
    () => Object.entries(QUALITY_PRESETS).map(([id, q]) => ({ value: id, label: q.label })),
    [],
  );
  const autoOpts = useMemo(
    () => [
      { value: 'on', label: 'On' },
      { value: 'off', label: 'Off' },
    ],
    [],
  );
  const locoOpts = useMemo(
    () => pickableLocos(locoModels, settings.showStandIns).map(([id, l]) => ({ value: id, label: l.label })),
    [locoModels, settings.showStandIns],
  );
  const hornOpts = useMemo(
    () => [
      { value: 'auto', label: "Locomotive's own horns" },
      ...horns.map((h) => ({ value: h.id, label: h.label ?? `${h.loco ?? 'Horn'} · ${h.tone ?? ''}`.trim() })),
    ],
    [horns],
  );
  const consistOpts = useMemo(
    () => Object.entries(CONSISTS).map(([id, c]) => ({ value: id, label: c.label })),
    [],
  );
  const interiorOpts = useMemo(
    () => [
      { value: 'model', label: "Owner's model (9 bays, real doors)" },
      { value: 'classic', label: 'Classic (original)' },
    ],
    [],
  );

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
      <div className="panel panel--menu" role="dialog" aria-modal="true" aria-labelledby="pause-title" style={{ '--panel-accent': ROUTE.meta.accent ?? '#f2a93b' }}>
        <div className="panel__head">
          <div>
            <p className="eyebrow">{netTrip && netTrip.legs.length > 1 ? `Connecting Trip · Leg ${netTrip.index + 1} of ${netTrip.legs.length}` : 'Simulation Paused'}</p>
            <h2 id="pause-title">{ROUTE.meta.shortName}</h2>
            <p className="pause-route">
              {netTitle ?? ROUTE.meta.name} <small>{netTrip ? `· ${formatClock(netTrip.clockMin)}` : 'Switch routes from the title screen'}</small>
            </p>
          </div>
        </div>

        <div className="menu-buttons menu-buttons--grid">
          <button type="button" className="btn btn--primary" onClick={togglePause} autoFocus>
            Resume
          </button>
          {nextDriveLeg ? (
            <button type="button" className="btn" onClick={skipNetworkLeg} title="Ride current leg as passenger and continue to the next connecting leg">
              Skip to Leg {nextDriveIdx + 1} ({nextDriveLeg.from} → {nextDriveLeg.to})
            </button>
          ) : (
            <button type="button" className="btn" onClick={enterPhotoMode}>
              Photo mode (P)
            </button>
          )}
          <button type="button" className="btn" onClick={requestRestart}>
            Restart run
          </button>
          <button type="button" className="btn" onClick={returnToTitle}>
            Title screen
          </button>
        </div>
        {nextDriveLeg && (
          <div style={{ marginTop: 8 }}>
            <button type="button" className="btn" style={{ width: '100%' }} onClick={enterPhotoMode}>
              Photo mode (P)
            </button>
          </div>
        )}

        <EnvironmentPicker settings={settings} />

        <div className="settings">
          <label className="setting" htmlFor="pause-volume">
            <span className="setting__label">Volume</span>
            <div className="setting__range">
              <input
                id="pause-volume"
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={settings.volume}
                onChange={(e) => updateSettings({ volume: Number(e.target.value) })}
              />
              <span className="num">{Math.round(settings.volume * 100)}%</span>
            </div>
          </label>
          <label className="setting setting--check" htmlFor="pause-mute">
            <input id="pause-mute" type="checkbox" checked={settings.muted} onChange={(e) => updateSettings({ muted: e.target.checked })} />
            <span>Mute audio</span>
          </label>
          <div className="setting">
            <span className="setting__label">Background sounds</span>
            <CustomSelect ariaLabel="Background sounds" value={settings.ambience ?? 'occasional'} options={ambienceOpts} onChange={(ambience) => updateSettings({ ambience })} />
          </div>
          <div className="setting">
            <span className="setting__label">Graphics</span>
            <CustomSelect ariaLabel="Graphics quality" value={settings.quality} options={qualityOpts} onChange={(quality) => updateSettings({ quality })} />
          </div>
          <div className="setting">
            <span className="setting__label">Auto-lower graphics</span>
            <CustomSelect ariaLabel="Auto-lower graphics" value={settings.autoQuality ?? 'on'} options={autoOpts} onChange={(autoQuality) => updateSettings({ autoQuality })} />
          </div>
          <div className="setting">
            <span className="setting__label">Locomotive</span>
            <CustomSelect ariaLabel="Locomotive" value={settings.locomotive} options={locoOpts} onChange={(locomotive) => updateSettings({ locomotive })} />
          </div>
          <div className="setting">
            <span className="setting__label">Horn (H)</span>
            <CustomSelect
              ariaLabel="Horn"
              value={settings.horn ?? 'auto'}
              options={hornOpts}
              onChange={(horn) => {
                updateSettings({ horn });
                audioEngine.preloadHorn(horn === 'auto' ? (LOCOMOTIVES[settings.locomotive]?.horn ?? null) : horn);
              }}
            />
          </div>
          <div className="setting">
            <span className="setting__label">Coaches</span>
            <CustomSelect ariaLabel="Coaches" value={settings.coachLivery} options={consistOpts} onChange={(coachLivery) => updateSettings({ coachLivery })} />
          </div>
          <div className="setting">
            <span className="setting__label">Coach interior</span>
            <CustomSelect ariaLabel="Coach interior" value={settings.interior ?? 'classic'} options={interiorOpts} onChange={(interior) => updateSettings({ interior })} />
          </div>
          <label className="setting" htmlFor="pause-fov">
            <span className="setting__label">Field of view</span>
            <div className="setting__range">
              <input id="pause-fov" type="range" min="50" max="90" step="1" value={settings.fov} onChange={(e) => updateSettings({ fov: Number(e.target.value) })} />
              <span className="num">{settings.fov}°</span>
            </div>
          </label>
          <label className="setting setting--check" htmlFor="pause-crowd">
            <input id="pause-crowd" type="checkbox" checked={settings.crowd} onChange={(e) => updateSettings({ crowd: e.target.checked })} />
            <span>People on platforms</span>
          </label>
          <label className="setting setting--check" htmlFor="pause-fps">
            <input id="pause-fps" type="checkbox" checked={settings.showFps} onChange={(e) => updateSettings({ showFps: e.target.checked })} />
            <span>Show FPS &amp; render scale</span>
          </label>
        </div>

        <h3 className="section-label">Controls</h3>
        <ControlsTable />
      </div>
    </div>
  );
});
