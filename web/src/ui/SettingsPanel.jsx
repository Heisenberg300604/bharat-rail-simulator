// The Settings window: opened from the title screen and from the pause menu (Esc).
// One panel for both so a setting is never in only one place. `inRun` (pause menu) adds what
// can change mid-run and is otherwise chosen on the Dispatch screen: lighting/weather,
// locomotive and coaches.
import { useEffect, useMemo, useState } from 'react';
import { updateSettings, useGameValue } from '../game/state/gameStore.js';
import { QUALITY_PRESETS, LOCOMOTIVES, CONSISTS, pickableLocos, difficultyFor, hasRakeMix } from '../game/config/gameConfig.js';
import { HORN_INDEX_URL } from '../game/audio/audioManifest.js';
import { audioEngine } from '../game/audio/audioEngine.js';
import CustomSelect from './CustomSelect.jsx';
import EnvironmentPicker from './EnvironmentPicker.jsx';
import RakeLengthStepper, { RAKE_MIX_OPTIONS } from './RakeLengthStepper.jsx';
import { GAME_DATES } from '../game/world/skyPlace.js';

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

export default function SettingsPanel({ settings, inRun = false }) {
  const forceClassic = !!QUALITY_PRESETS[settings.quality]?.forceClassic;
  const forcedTitle = forceClassic ? 'Ultra Low graphics always uses Classic' : undefined;
  const locoModels = useGameValue((s) => s.locoModels) ?? NO_MODELS;
  const horns = useHornList();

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
  const dayCycleOpts = useMemo(
    () => [
      { value: 'off', label: 'Off', sub: 'The chosen lighting stays all run' },
      { value: 'real', label: 'Real time', sub: 'The light follows the clock' },
      { value: 'fast', label: 'Fast (10×)', sub: 'See dusk or dawn come within one run' },
    ],
    [],
  );
  const departureOpts = useMemo(
    () => [
      { value: 'pf1', label: 'As before', sub: 'Platform 1, and the main line all the way' },
      { value: 'varied', label: 'Varied', sub: 'Other platforms, and the slow line where there is one' },
    ],
    [],
  );
  const dateOpts = useMemo(() => Object.entries(GAME_DATES).map(([value, d]) => ({ value, label: d.label })), []);
  const trafficOpts = useMemo(
    () => [
      { value: 'light', label: 'Light', sub: "The route's own trains" },
      { value: 'busy', label: 'Busy', sub: 'A train about every 4 minutes' },
      { value: 'real', label: 'Trunk line', sub: 'About every 2½ minutes, half goods' },
    ],
    [],
  );
  const incidentOpts = useMemo(
    () => [
      { value: 'off', label: 'Off' },
      { value: 'occasional', label: 'Occasional', sub: 'About one run in two' },
      { value: 'always', label: 'Every run (practice)' },
      { value: 'derailment', label: 'Derailment site beside the line (practice)' },
      { value: 'wrongLine', label: 'Wrong-line working: up line blocked (double lines)' }, // FB12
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
    () => pickableLocos(locoModels, settings.showStandIns).map(([id, l]) => ({ value: id, label: l.label, isNew: !!l.isNew })),
    [locoModels, settings.showStandIns],
  );
  const consistOpts = useMemo(
    () => Object.entries(CONSISTS).map(([id, c]) => ({ value: id, label: c.label, isNew: !!c.isNew })),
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
          <div className="setting">
            <span className="setting__label">Train length</span>
            <RakeLengthStepper settings={settings} compact />
          </div>
          {hasRakeMix(settings.coachLivery) && (
            <div className="setting">
              <span className="setting__label">Coach mix</span>
              <CustomSelect ariaLabel="Coach mix" value={settings.icfRake} options={RAKE_MIX_OPTIONS.map(({ meta, ...o }) => ({ ...o, sub: meta }))} onChange={(icfRake) => updateSettings({ icfRake })} />
            </div>
          )}
          <h3 className="section-label">Game</h3>
        </>
      )}
      <div className="setting">
        <span className="setting__label">Graphics</span>
        <CustomSelect ariaLabel="Graphics quality" value={settings.quality} options={qualityOpts} onChange={(quality) => updateSettings({ quality })} />
      </div>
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
      <div className="setting">
        <span className="setting__label">Day and night</span>
        <CustomSelect ariaLabel="Day and night" value={settings.dayCycle ?? 'off'} options={dayCycleOpts} onChange={(dayCycle) => updateSettings({ dayCycle })} />
      </div>
      {(settings.dayCycle ?? 'off') !== 'off' && (
        <div className="setting">
          <span className="setting__label">Date</span>
          <CustomSelect ariaLabel="Date" value={settings.gameDate ?? 'today'} options={dateOpts} onChange={(gameDate) => updateSettings({ gameDate })} />
        </div>
      )}
      <p className="modal__note">
        Day and night: the run starts at the chosen lighting&rsquo;s time and the sun moves on from there, through dusk into night or from dawn into morning. Sunrise and sunset are the real ones for the route&rsquo;s place on that date, so a winter evening in Howrah gets dark before one in Mumbai. Fast runs the sky ten times quicker than the railway clock.
      </p>
      <div className="setting">
        <span className="setting__label">Routing</span>
        <CustomSelect ariaLabel="Routing" value={settings.departure ?? 'pf1'} options={departureOpts} onChange={(departure) => updateSettings({ departure })} />
      </div>
      <p className="modal__note">
        Routing: with Varied, a run may start beside platform 3 or 4 (5 or 6 at big stations) when that loop is free, and on a stretch with four lines a signal may send you onto the slow line, where an express overtakes you on the main. A route indicator shows each diversion, with 30 km/h over the points. Needs Rich scenery; applies from the next run.
      </p>
      <div className="setting">
        <span className="setting__label">Traffic</span>
        <CustomSelect ariaLabel="Traffic" value={settings.traffic ?? 'light'} options={trafficOpts} onChange={(traffic) => updateSettings({ traffic })} />
      </div>
      <p className="modal__note">
        Traffic: more trains on the other line of a double line, running behind each other. Busy and Trunk line squeeze a day&rsquo;s traffic into your run, so they show more trains than real timing would. Changed during a run, it starts on the next run. Low graphics allow up to Busy, Ultra Low only Light.
      </p>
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
        <input id="set-spoken" type="checkbox" checked={settings.announcements !== 'off'} onChange={(e) => updateSettings({ announcements: e.target.checked ? 'on' : 'off' })} />
        <span>Station announcements in Hindi (&ldquo;Yatrigan kripya dhyan dein…&rdquo;)</span>
      </label>
      <label className="setting setting--check" htmlFor="set-clock">
        <input id="set-clock" type="checkbox" checked={settings.clockDisplay === 'time'} onChange={(e) => updateSettings({ clockDisplay: e.target.checked ? 'time' : 'stopwatch' })} />
        <span>Railway clock: show the time of day (24-hour) instead of the time since departure</span>
      </label>
      <label className="setting setting--check" htmlFor="set-fps">
        <input id="set-fps" type="checkbox" checked={settings.showFps} onChange={(e) => updateSettings({ showFps: e.target.checked })} />
        <span>Show FPS &amp; render scale</span>
      </label>
      <label className="setting setting--check" htmlFor="set-standins">
        <input id="set-standins" type="checkbox" checked={!!settings.showStandIns} onChange={(e) => updateSettings({ showStandIns: e.target.checked })} />
        <span>Show stand-in locos awaiting 3D models (WAP-5 — real physics)</span>
      </label>
      {!inRun && <p className="modal__note">Time of day, weather, locomotive and coaches can also be changed mid-run: Esc → Settings.</p>}
    </div>
  );
}
