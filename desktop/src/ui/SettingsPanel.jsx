// The Settings window: opened from the title screen and from the pause menu (Esc).
// One panel for both so a setting is never in only one place. `inRun` (pause menu) adds what
// can change mid-run and is otherwise chosen on the Dispatch screen: lighting/weather,
// locomotive and coaches.
import { useEffect, useMemo, useState } from 'react';
import { updateSettings, useGameValue } from '../game/state/gameStore.js';
import { QUALITY_PRESETS, LOCOMOTIVES, CONSISTS, pickableLocos, difficultyFor } from '../game/config/gameConfig.js';
import { HORN_INDEX_URL } from '../game/audio/audioManifest.js';
import { audioEngine } from '../game/audio/audioEngine.js';
import CustomSelect from './CustomSelect.jsx';
import EnvironmentPicker from './EnvironmentPicker.jsx';
import { isFullscreen, isTauri, setFullscreen } from '../desktop/tauriBridge.js';

let hornListCache = null;
function engineHornList() {
  return (audioEngine.hornIndex ?? []).filter((h) => h.kind !== 'distant');
}
/** The player horns: from the audio engine once it has loaded its index, else fetched once. */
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

export default function SettingsPanel({ settings, inRun = false }) {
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
  const autoOpts = useMemo(
    () => [
      { value: 'on', label: 'On (recommended)' },
      { value: 'off', label: 'Off' },
    ],
    [],
  );
  const sceneryOpts = useMemo(
    () => [
      { value: 'rich', label: 'Rich', sub: 'Busy towns, villages, regional trees, animals' },
      { value: 'classic', label: 'Classic', sub: 'Original sparse lineside' },
    ],
    [],
  );
  const stationOpts = useMemo(
    () => [
      { value: 'real', label: 'Realistic', sub: 'Real signage, amenities, famous buildings' },
      { value: 'classic', label: 'Classic', sub: 'Original stations' },
    ],
    [],
  );
  const peopleOpts = useMemo(
    () => [
      { value: 'real', label: 'Realistic', sub: 'Detailed faces & clothes, lit by lamps' },
      { value: 'classic', label: 'Classic', sub: 'Original people' },
    ],
    [],
  );
  const interiorOpts = useMemo(
    () => [
      { value: 'model', label: "Owner's model", sub: '9 bays, real doors' },
      { value: 'classic', label: 'Classic', sub: 'Original coach interior' },
    ],
    [],
  );
  const ambienceOpts = useMemo(
    () => [
      { value: 'occasional', label: 'Occasional', sub: 'Comes and goes' },
      { value: 'always', label: 'Always' },
      { value: 'off', label: 'Off' },
    ],
    [],
  );
  const kavachOpts = useMemo(
    () => [
      { value: 'auto', label: `Follow difficulty (${difficultyFor(settings.difficulty).kavach ? 'on' : 'off'})` },
      { value: 'on', label: 'Always on' },
      { value: 'off', label: 'Off (purist)' },
    ],
    [settings.difficulty],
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
    () => pickableLocos(locoModels, settings.showStandIns).map(([id, l]) => ({ value: id, label: l.standIn && !locoModels[id] ? `${l.label} (stand-in)` : l.label })),
    [locoModels, settings.showStandIns],
  );
  const consistOpts = useMemo(
    () => Object.entries(CONSISTS).map(([id, c]) => ({ value: id, label: c.label })),
    [],
  );

  return (
    <div className="settings">
      {inRun && (
        <>
          <EnvironmentPicker settings={settings} />
          <h3 className="section-label">Train</h3>
          <div className="setting">
            <span className="setting__label">Locomotive</span>
            <CustomSelect ariaLabel="Locomotive" value={settings.locomotive} options={locoOpts} onChange={(locomotive) => updateSettings({ locomotive })} />
          </div>
          <div className="setting">
            <span className="setting__label">Coaches</span>
            <CustomSelect ariaLabel="Coaches" value={settings.coachLivery} options={consistOpts} onChange={(coachLivery) => updateSettings({ coachLivery })} />
          </div>
          <h3 className="section-label">Game</h3>
        </>
      )}
      <div className="setting">
        <span className="setting__label">Graphics</span>
        <CustomSelect ariaLabel="Graphics quality" value={settings.quality} options={qualityOpts} onChange={(quality) => updateSettings({ quality })} />
      </div>
      {settings.quality === 'high' && (
        <label className="setting setting--check" htmlFor="set-postfx">
          <input
            id="set-postfx"
            type="checkbox"
            checked={settings.postFx === 'on'}
            onChange={(e) => updateSettings({ postFx: e.target.checked ? 'on' : 'off' })}
          />
          <span>Post-processing: bloom and smoothing (heavier on the GPU; Ultra always has it)</span>
        </label>
      )}
      <div className="setting">
        <span className="setting__label">Auto-lower graphics when slow</span>
        <CustomSelect ariaLabel="Auto-lower graphics" value={settings.autoQuality ?? 'on'} options={autoOpts} onChange={(autoQuality) => updateSettings({ autoQuality })} />
      </div>
      <label className="setting" htmlFor="set-volume">
        <span className="setting__label">Volume</span>
        <div className="setting__range">
          <input id="set-volume" type="range" min="0" max="1" step="0.05" value={settings.volume} onChange={(e) => updateSettings({ volume: Number(e.target.value) })} />
          <span className="num">{Math.round(settings.volume * 100)}%</span>
        </div>
      </label>
      <label className="setting setting--check" htmlFor="set-mute">
        <input id="set-mute" type="checkbox" checked={!!settings.muted} onChange={(e) => updateSettings({ muted: e.target.checked })} />
        <span>Mute audio</span>
      </label>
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
        <span className="setting__label">Background sounds</span>
        <CustomSelect ariaLabel="Background sounds" value={settings.ambience ?? 'occasional'} options={ambienceOpts} onChange={(ambience) => updateSettings({ ambience })} />
      </div>
      <div className="setting">
        <span className="setting__label">Scenery</span>
        <CustomSelect
          ariaLabel="Scenery"
          value={forceClassic ? 'classic' : settings.scenery ?? 'rich'}
          disabled={forceClassic}
          title={forcedTitle}
          options={sceneryOpts}
          onChange={(scenery) => updateSettings({ scenery })}
        />
      </div>
      <div className="setting">
        <span className="setting__label">Stations</span>
        <CustomSelect ariaLabel="Stations" value={settings.stations ?? 'real'} options={stationOpts} onChange={(stations) => updateSettings({ stations })} />
      </div>
      <div className="setting">
        <span className="setting__label">People</span>
        <CustomSelect
          ariaLabel="People"
          value={forceClassic ? 'classic' : settings.people ?? 'real'}
          disabled={forceClassic}
          title={forcedTitle}
          options={peopleOpts}
          onChange={(people) => updateSettings({ people })}
        />
      </div>
      <div className="setting">
        <span className="setting__label">Coach interior</span>
        <CustomSelect ariaLabel="Coach interior" value={settings.interior ?? 'classic'} options={interiorOpts} onChange={(interior) => updateSettings({ interior })} />
      </div>
      <div className="setting">
        <span className="setting__label">Kavach (ATP)</span>
        <CustomSelect ariaLabel="Kavach ATP" value={settings.kavach ?? 'auto'} options={kavachOpts} onChange={(kavach) => updateSettings({ kavach })} />
      </div>
      <div className="setting">
        <span className="setting__label">Incidents</span>
        <CustomSelect ariaLabel="Incidents" value={settings.incidents ?? 'off'} options={incidentOpts} onChange={(incidents) => updateSettings({ incidents })} />
      </div>
      <p className="modal__note">
        Incidents: a caution order for track work, an automatic signal failed at danger (GR 9.02), or the alarm chain pulled. &ldquo;Derailment site&rdquo; puts a relief crane beside your line under a 30 km/h caution order.
      </p>
      <label className="setting" htmlFor="set-fov">
        <span className="setting__label">Field of view</span>
        <div className="setting__range">
          <input id="set-fov" type="range" min="50" max="90" step="1" value={settings.fov} onChange={(e) => updateSettings({ fov: Number(e.target.value) })} />
          <span className="num">{settings.fov}°</span>
        </div>
      </label>
      <label className="setting setting--check" htmlFor="set-crowd">
        <input id="set-crowd" type="checkbox" checked={settings.crowd} onChange={(e) => updateSettings({ crowd: e.target.checked })} />
        <span>People on platforms</span>
      </label>
      <label className="setting setting--check" htmlFor="set-spoken">
        <input id="set-spoken" type="checkbox" checked={!!settings.spokenAnnouncements} onChange={(e) => updateSettings({ spokenAnnouncements: e.target.checked })} />
        <span>Spoken station announcements (&ldquo;Yatrigan kripya dhyan dein…&rdquo;, Hindi + English)</span>
      </label>
      <label className="setting setting--check" htmlFor="set-fps">
        <input id="set-fps" type="checkbox" checked={settings.showFps} onChange={(e) => updateSettings({ showFps: e.target.checked })} />
        <span>Show FPS &amp; render scale</span>
      </label>
      <label className="setting setting--check" htmlFor="set-standins">
        <input id="set-standins" type="checkbox" checked={!!settings.showStandIns} onChange={(e) => updateSettings({ showStandIns: e.target.checked })} />
        <span>Show stand-in locos awaiting 3D models (WAP-5 — real physics)</span>
      </label>
      {isTauri() && (
        <label className="setting setting--check" htmlFor="set-fullscreen">
          <input
            id="set-fullscreen"
            type="checkbox"
            checked={fullscreen}
            onChange={(e) => {
              const next = e.target.checked;
              setFullscreenState(next);
              setFullscreen(next);
            }}
          />
          <span>Fullscreen display (F11)</span>
        </label>
      )}
      {!inRun && <p className="modal__note">Time of day, weather, locomotive and coaches can also be changed mid-run: Esc → Settings.</p>}
    </div>
  );
}
