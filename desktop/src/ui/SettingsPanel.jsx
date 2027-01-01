// The Settings window: opened from the title screen and from the pause menu (Esc).
// Organized into clean category tabs (Graphics & World, Driving & Rules, Audio)
// with segmented pill controls and toggle switches instead of a long dropdown stack.
import { useEffect, useMemo, useState } from 'react';
import { updateSettings, useGameValue } from '../game/state/gameStore.js';
import { QUALITY_PRESETS, LOCOMOTIVES, CONSISTS, pickableLocos, difficultyFor } from '../game/config/gameConfig.js';
import { HORN_INDEX_URL } from '../game/audio/audioManifest.js';
import { audioEngine } from '../game/audio/audioEngine.js';
import CustomSelect from './CustomSelect.jsx';
import EnvironmentPicker from './EnvironmentPicker.jsx';
import { isFullscreen, isTauri, setFullscreen, getAppVersion, checkForGameUpdate, installGameUpdate, openExternalUrl } from '../desktop/tauriBridge.js';
import RakeLengthStepper from './RakeLengthStepper.jsx';
import ControlsTable from './ControlsTable.jsx';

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
    const ac = new AbortController();
    fetch(HORN_INDEX_URL, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => {
        hornListCache = (Array.isArray(d) ? d : d.horns ?? []).filter((h) => h.kind !== 'distant');
        setList(hornListCache);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setList([]);
      });
    return () => ac.abort();
  }, []);
  return list;
}

const NO_MODELS = {};

function PillGroup({ label, hint, value, options, onChange, disabled = false, title }) {
  return (
    <div className={`scard ${disabled ? 'is-disabled' : ''}`} title={title}>
      <div className="scard__head">
        <span className="scard__label">{label}</span>
        {hint && <span className="scard__hint">{hint}</span>}
      </div>
      <div className="spills" role="radiogroup" aria-label={label}>
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={value === opt.value}
            disabled={disabled}
            className={`spills__btn ${value === opt.value ? 'is-active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ToggleRow({ id, label, hint, checked, onChange }) {
  return (
    <label className="stoggle" htmlFor={id}>
      <div className="stoggle__text">
        <span className="stoggle__label">{label}</span>
        {hint && <span className="stoggle__hint">{hint}</span>}
      </div>
      <span className="stoggle__switch">
        <input id={id} type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="stoggle__track" aria-hidden="true" />
      </span>
    </label>
  );
}

export default function SettingsPanel({ settings, inRun = false }) {
  const [tab, setTab] = useState('graphics'); // 'graphics' | 'driving' | 'audio'
  const forceClassic = !!QUALITY_PRESETS[settings.quality]?.forceClassic;
  const forcedTitle = forceClassic ? 'Ultra Low graphics always uses Classic' : undefined;
  const locoModels = useGameValue((s) => s.locoModels) ?? NO_MODELS;
  const horns = useHornList();
  const [fullscreen, setFullscreenState] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    isFullscreen().then(setFullscreenState).catch(() => {});
  }, []);

  const qualityOpts = useMemo(
    () => Object.entries(QUALITY_PRESETS).map(([id, q]) => ({ value: id, label: q.label })),
    [],
  );
  const incidentOpts = useMemo(
    () => [
      { value: 'off', label: 'Off' },
      { value: 'occasional', label: 'Occasional', sub: 'About one run in two' },
      { value: 'always', label: 'Every run (practice)' },
      { value: 'derailment', label: 'Derailment site beside the line (practice)' },
    ],
    [],
  );
  const hornOpts = useMemo(
    () => [
      { value: 'auto', label: "Locomotive's own horns" },
      ...horns.map((h) => ({ value: h.id, label: h.label ?? `${h.loco ?? 'Horn'} · ${h.tone ?? ''}`.trim() })),
    ],
    [horns],
  );
  const locoOpts = useMemo(
    () => pickableLocos(locoModels, settings.showStandIns).map(([id, l]) => ({ value: id, label: l.standIn && !locoModels[id] ? `${l.label} (stand-in)` : l.label, isNew: !!l.isNew })),
    [locoModels, settings.showStandIns],
  );
  const consistOpts = useMemo(
    () => Object.entries(CONSISTS).map(([id, c]) => ({ value: id, label: c.label, isNew: !!c.isNew })),
    [],
  );

  return (
    <div className="settings-v2">
      <div className="detail-tabs settings-tabs" role="tablist" aria-label="Settings categories">
        <button type="button" role="tab" aria-selected={tab === 'graphics'} className={`detail-tabs__btn ${tab === 'graphics' ? 'is-active' : ''}`} onClick={() => setTab('graphics')}>
          Graphics &amp; World
        </button>
        <button type="button" role="tab" aria-selected={tab === 'driving'} className={`detail-tabs__btn ${tab === 'driving' ? 'is-active' : ''}`} onClick={() => setTab('driving')}>
          Driving &amp; Rules
        </button>
        <button type="button" role="tab" aria-selected={tab === 'audio'} className={`detail-tabs__btn ${tab === 'audio' ? 'is-active' : ''}`} onClick={() => setTab('audio')}>
          Audio &amp; Voice
        </button>
        <button type="button" role="tab" aria-selected={tab === 'controls'} className={`detail-tabs__btn ${tab === 'controls' ? 'is-active' : ''}`} onClick={() => setTab('controls')}>
          Controls
        </button>
        <button type="button" role="tab" aria-selected={tab === 'guide'} className={`detail-tabs__btn ${tab === 'guide' ? 'is-active' : ''}`} onClick={() => setTab('guide')}>
          Guide &amp; Credits
        </button>
      </div>

      {tab === 'graphics' && (
        <div className="settings-pane">
          <div className="settings-grid">
            <div className="scard">
              <div className="scard__head">
                <span className="scard__label">Quality Preset</span>
                <span className="scard__hint">Render distance &amp; shadows</span>
              </div>
              <CustomSelect ariaLabel="Graphics quality" value={settings.quality} options={qualityOpts} onChange={(quality) => updateSettings({ quality })} />
            </div>

            <div className="scard">
              <div className="scard__head">
                <span className="scard__label">Render Scale</span>
                <span className="scard__hint">Viewport resolution scale</span>
              </div>
              <CustomSelect
                ariaLabel="Render scale"
                value={String(settings.renderScale ?? 1)}
                options={[
                  { value: '0.5', label: '50%' },
                  { value: '0.75', label: '75%' },
                  { value: '0.85', label: '85%' },
                  { value: '1', label: '100%' },
                ]}
                onChange={(v) => updateSettings({ renderScale: Number(v) })}
              />
            </div>

            <div className="scard">
              <div className="scard__head">
                <span className="scard__label">Shadow Quality</span>
                <span className="scard__hint">Shadow map resolution</span>
              </div>
              <CustomSelect
                ariaLabel="Shadow quality"
                value={String(settings.shadowQuality ?? '2048')}
                options={[
                  { value: 'off', label: 'Off' },
                  { value: '1024', label: '1024' },
                  { value: '2048', label: '2048' },
                  { value: '4096', label: '4096' },
                ]}
                onChange={(shadowQuality) => updateSettings({ shadowQuality })}
              />
            </div>

            <div className="scard">
              <div className="scard__head">
                <span className="scard__label">Draw Distance</span>
                <span className="scard__hint">Streaming radius</span>
              </div>
              <CustomSelect
                ariaLabel="Draw distance"
                value={settings.drawDistance ?? 'medium'}
                options={[
                  { value: 'near', label: 'Near' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'far', label: 'Far' },
                  { value: 'ultra', label: 'Ultra' },
                ]}
                onChange={(drawDistance) => updateSettings({ drawDistance })}
              />
            </div>

            <div className="scard">
              <div className="scard__head">
                <span className="scard__label">Field of View</span>
                <span className="scard__hint num">{settings.fov}°</span>
              </div>
              <div className="setting__range">
                <input id="set-fov" type="range" min="50" max="90" step="1" value={settings.fov} onChange={(e) => updateSettings({ fov: Number(e.target.value) })} />
              </div>
            </div>

            <PillGroup
              label="Scenery Detail"
              hint="Towns, trees & animals"
              value={forceClassic ? 'classic' : settings.scenery ?? 'rich'}
              disabled={forceClassic}
              title={forcedTitle}
              options={[
                { value: 'rich', label: 'Rich' },
                { value: 'classic', label: 'Classic' },
              ]}
              onChange={(scenery) => updateSettings({ scenery })}
            />

            <PillGroup
              label="Stations"
              hint="Signage & architecture"
              value={settings.stations ?? 'real'}
              options={[
                { value: 'real', label: 'Realistic' },
                { value: 'classic', label: 'Classic' },
              ]}
              onChange={(stations) => updateSettings({ stations })}
            />

            <PillGroup
              label="People & Crowds"
              hint="Platform & lineside"
              value={forceClassic ? 'classic' : settings.people ?? 'real'}
              disabled={forceClassic}
              title={forcedTitle}
              options={[
                { value: 'real', label: 'Realistic' },
                { value: 'classic', label: 'Classic' },
              ]}
              onChange={(people) => updateSettings({ people })}
            />

            <PillGroup
              label="Coach Interior"
              hint="Passenger & door view"
              value={settings.interior ?? 'classic'}
              options={[
                { value: 'model', label: "Owner's 3D" },
                { value: 'classic', label: 'Classic' },
              ]}
              onChange={(interior) => updateSettings({ interior })}
            />
          </div>

          <div className="settings-toggles">
            <ToggleRow
              id="set-autoq"
              label="Auto-lower graphics when slow"
              hint="Steps quality down automatically if frame rate drops"
              checked={(settings.autoQuality ?? 'on') === 'on'}
              onChange={(on) => updateSettings({ autoQuality: on ? 'on' : 'off' })}
            />
            <ToggleRow
              id="set-postfx"
              label="Post-processing (Bloom & SMAA)"
              hint="Half-res bloom & anti-aliasing"
              checked={settings.quality === 'ultra' ? settings.postFx !== 'off' : settings.postFx === 'on'}
              onChange={(on) => updateSettings({ postFx: on ? 'on' : 'off' })}
            />
            <ToggleRow
              id="set-ssr"
              label="Screen-space reflections"
              hint="Wet rails, monsoon platforms, water"
              checked={settings.quality === 'ultra' ? settings.ssr !== 'off' : settings.ssr === 'on'}
              onChange={(on) => updateSettings({ ssr: on ? 'on' : 'off' })}
            />
            <ToggleRow
              id="set-heathaze"
              label="Heat haze distortion"
              hint="Diesel exhaust & summer rail mirage"
              checked={(settings.heatHaze ?? 'on') === 'on'}
              onChange={(on) => updateSettings({ heatHaze: on ? 'on' : 'off' })}
            />
            <PillGroup
              label="Motion Blur"
              hint="Cab gauges stay sharp"
              value={settings.motionBlur ?? 'off'}
              options={[
                { value: 'off', label: 'Off' },
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Med' },
                { value: 'high', label: 'High' },
              ]}
              onChange={(motionBlur) => updateSettings({ motionBlur })}
            />
            {settings.quality !== 'ultraLow' && (
              <ToggleRow
                id="set-smoke"
                label="Volumetric smoke"
                hint="WDM-3D diesel exhaust plume"
                checked={(settings.volumetricSmoke ?? 'on') === 'on'}
                onChange={(on) => updateSettings({ volumetricSmoke: on ? 'on' : 'off' })}
              />
            )}
            <ToggleRow
              id="set-crowd"
              label="People on platforms"
              checked={settings.crowd}
              onChange={(crowd) => updateSettings({ crowd })}
            />
            <ToggleRow
              id="set-fps"
              label="Show FPS & render scale"
              checked={settings.showFps}
              onChange={(showFps) => updateSettings({ showFps })}
            />
            {isTauri() && (
              <ToggleRow
                id="set-fullscreen"
                label="Fullscreen display (F11)"
                checked={fullscreen}
                onChange={(next) => {
                  setFullscreenState(next);
                  setFullscreen(next);
                }}
              />
            )}
          </div>
          {isTauri() && <GameUpdaterCard />}
        </div>
      )}

      {tab === 'driving' && (
        <div className="settings-pane">
          {inRun && (
            <div className="settings-inrun">
              <EnvironmentPicker settings={settings} />
              <div className="settings-grid">
                <div className="scard">
                  <div className="scard__head">
                    <span className="scard__label">Locomotive</span>
                  </div>
                  <CustomSelect ariaLabel="Locomotive" value={settings.locomotive} options={locoOpts} onChange={(locomotive) => updateSettings({ locomotive })} />
                </div>
                <div className="scard">
                  <div className="scard__head">
                    <span className="scard__label">Train Consist</span>
                  </div>
                  <CustomSelect ariaLabel="Coaches" value={settings.coachLivery} options={consistOpts} onChange={(coachLivery) => updateSettings({ coachLivery })} />
                </div>
                <div className="scard">
                  <div className="scard__head">
                    <span className="scard__label">Train length</span>
                  </div>
                  <RakeLengthStepper settings={settings} compact />
                </div>
              </div>
            </div>
          )}

          <div className="settings-grid">
            <PillGroup
              label="Driving Control"
              hint="How W / S commands the train"
              value={settings.drivingMode ?? 'target'}
              options={[
                { value: 'target', label: 'Target Speed' },
                { value: 'manual', label: 'Manual Lever' },
              ]}
              onChange={(drivingMode) => updateSettings({ drivingMode })}
            />

            <PillGroup
              label="Kavach (ATP)"
              hint={`Difficulty default: ${difficultyFor(settings.difficulty).kavach ? 'On' : 'Off'}`}
              value={settings.kavach ?? 'auto'}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'on', label: 'Always On' },
                { value: 'off', label: 'Off' },
              ]}
              onChange={(kavach) => updateSettings({ kavach })}
            />
          </div>

          <div className="scard">
            <div className="scard__head">
              <span className="scard__label">Incidents &amp; Abnormal Working</span>
              <span className="scard__hint">Caution orders, failed signals (GR 9.02), alarm chain, derailment site</span>
            </div>
            <CustomSelect ariaLabel="Incidents" value={settings.incidents ?? 'off'} options={incidentOpts} onChange={(incidents) => updateSettings({ incidents })} />
          </div>

          <div className="settings-toggles">
            <ToggleRow
              id="set-standins"
              label="Show stand-in locomotives"
              hint="Offer locos awaiting 3D models (uses real physics)"
              checked={!!settings.showStandIns}
              onChange={(showStandIns) => updateSettings({ showStandIns })}
            />
          </div>

          {!inRun && <p className="modal__note">Time of day, weather, locomotive and coaches can also be changed mid-run via Esc → Settings.</p>}
        </div>
      )}

      {tab === 'audio' && (
        <div className="settings-pane">
          <div className="settings-grid">
            <div className="scard">
              <div className="scard__head">
                <span className="scard__label">Master Volume</span>
                <span className="scard__hint num">{Math.round(settings.volume * 100)}%</span>
              </div>
              <div className="setting__range">
                <input id="set-volume" type="range" min="0" max="1" step="0.05" value={settings.volume} onChange={(e) => updateSettings({ volume: Number(e.target.value) })} />
              </div>
            </div>

            <div className="scard">
              <div className="scard__head">
                <span className="scard__label">Horn (H)</span>
                <span className="scard__hint">Cab horn sound</span>
              </div>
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

            <PillGroup
              label="Background Ambience"
              hint="Station & lineside audio"
              value={settings.ambience ?? 'occasional'}
              options={[
                { value: 'occasional', label: 'Occasional' },
                { value: 'always', label: 'Always' },
                { value: 'off', label: 'Off' },
              ]}
              onChange={(ambience) => updateSettings({ ambience })}
            />
          </div>

          <div className="settings-toggles">
            <ToggleRow
              id="set-mute"
              label="Mute all audio"
              checked={!!settings.muted}
              onChange={(muted) => updateSettings({ muted })}
            />
            <ToggleRow
              id="set-spoken"
              label="Spoken station announcements"
              hint='“Yatrigan kripya dhyan dein…” (Hindi + English)'
              checked={!!settings.spokenAnnouncements}
              onChange={(spokenAnnouncements) => updateSettings({ spokenAnnouncements })}
            />
          </div>
        </div>
      )}

      {tab === 'controls' && (
        <div className="settings-pane">
          <ControlsTable />
        </div>
      )}

      {tab === 'guide' && (
        <div className="settings-pane settings-guide">
          <ol className="howto">
            <li><span className="howto__n">1</span><div><strong>Release the brakes</strong><p>Hold X until BP recharges to 5.0 kg/cm². Traction is cut below 4.75.</p></div></li>
            <li><span className="howto__n">2</span><div><strong>Power up</strong><p>Hold W to notch up TE/BE lever. S notches down into regenerative braking.</p></div></li>
            <li><span className="howto__n">3</span><div><strong>Manual lights &amp; wipers</strong><p>Headlight (L), cab light (K), and wipers (I) start OFF — toggle as needed.</p></div></li>
            <li><span className="howto__n">4</span><div><strong>Respect limits &amp; stops</strong><p>Keep under the speed sign until the last coach clears it; stop inside the green zone.</p></div></li>
          </ol>
          <div className="settings-guide__credits">
            <span>Created by Nibedan Pati</span>
            <button
              type="button"
              className="btn"
              onClick={() => openExternalUrl('https://nibedanpati.com')}
            >
              nibedanpati.com ↗
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => openExternalUrl('https://buymeacoffee.com/heisenberg300604')}
            >
              Support ↗
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function GameUpdaterCard() {
  const [version, setVersion] = useState(null);
  const [state, setState] = useState('idle'); // idle | checking | uptodate | available | installing | error
  const [pendingUpdate, setPendingUpdate] = useState(null);
  const [progress, setProgress] = useState(0);
  const [info, setInfo] = useState('');

  useEffect(() => {
    getAppVersion().then((v) => v && setVersion(v));
  }, []);

  const handleCheck = async () => {
    setState('checking');
    setInfo('');
    try {
      const res = await checkForGameUpdate();
      if (res.status === 'available') {
        setPendingUpdate(res.update);
        setState('available');
        setInfo(`Update v${res.version} available`);
      } else {
        setState('uptodate');
        setInfo('You are on the latest version');
      }
    } catch {
      setState('error');
      setInfo('Could not reach update server');
    }
  };

  const handleInstall = async () => {
    if (!pendingUpdate) return;
    setState('installing');
    setProgress(0);
    try {
      await installGameUpdate(pendingUpdate, setProgress);
    } catch {
      setState('error');
      setInfo('Update installation failed');
    }
  };

  return (
    <div className="scard" style={{ marginTop: 12 }}>
      <div className="scard__head">
        <span className="scard__label">Game Updates</span>
        {version && <span className="scard__hint num">v{version}</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
        {state !== 'available' && state !== 'installing' ? (
          <button type="button" className="btn" disabled={state === 'checking'} onClick={handleCheck}>
            {state === 'checking' ? 'Checking…' : 'Check for updates'}
          </button>
        ) : (
          <button type="button" className="btn btn--primary" disabled={state === 'installing'} onClick={handleInstall}>
            {state === 'installing' ? `Installing (${progress}%)…` : 'Install & Restart'}
          </button>
        )}
        {info && <span className="scard__hint">{info}</span>}
      </div>
    </div>
  );
}
