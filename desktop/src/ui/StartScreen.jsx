// Title & Dispatch Screen:
// - Home (1.png-inspired): Full-height left vertical navigation rail over live 3D station view.
// - Play / Dispatch (3.png-inspired): Top filter dropdown, scrollable route cards,
//   detail & consist configurator + 4.png station spine tab, bottom Back / Drive bar.
// - All native <select> replaced with CustomSelect and modals wrapped in native <dialog>.
import { Suspense, lazy, memo, useCallback, useMemo, useState } from 'react';
import { consumeDispatchOnTitle, game, selectSpawn, startJourney, updateSettings, records, startLesson, trips, useGameValue } from '../game/state/gameStore.js';
import { LESSONS } from '../game/simulation/driverSchool.js';
import { LOCOMOTIVES, CONSISTS, pickableLocos, ROUTE, DIFFICULTY, difficultyFor, rakeCount } from '../game/config/gameConfig.js';
import { routeSummaries } from '../game/routes/activeRoute.js';
import ControlsTable from './ControlsTable.jsx';
import EnvironmentPicker from './EnvironmentPicker.jsx';
import { filterRoutes, RouteList, RouteDetail } from './RoutePicker.jsx';
import SpawnPicker from './SpawnPicker.jsx';
const NetworkMap = lazy(() => import('./NetworkMap.jsx'));
import CustomSelect from './CustomSelect.jsx';
import RakeLengthStepper from './RakeLengthStepper.jsx';
import Modal from './Modal.jsx';
import SettingsPanel from './SettingsPanel.jsx';
import { IconBack, IconHelp, IconNetwork, IconPlay, IconRecords, IconSchool, IconSettings } from './HudIcons.jsx';
import { exportJsonFile, importJsonFile, isTauri, openExternalUrl, quitApp } from '../desktop/tauriBridge.js';
import gameIcon from '../../src-tauri/icons/icon.png';

const CREATOR = { name: 'Nibedan Pati', url: 'https://nibedanpati.com' };
const SUPPORT_URL = 'https://buymeacoffee.com/heisenberg300604';

const ROUTE_CATEGORIES = [
  { value: 'all', label: 'All Corridors', meta: 'All lines' },
  { value: 'classic', label: 'Featured Routes', meta: 'Hand-built' },
  { value: 'ghat', label: 'Ghats, Bridges & Tunnels', meta: 'Scenic' },
  { value: 'network', label: 'Bharat Network Legs', meta: 'Generated' },
];

function HowToPlay() {
  const [tab, setTab] = useState('guide');
  const steps = [
    ['Release the brakes', 'Hold X until the brake pipe (BP) recharges to 5.0 kg/cm². Traction is cut below 4.75.'],
    ['Power up', 'Hold W to notch up the TE/BE lever. S notches down, then into regenerative braking.'],
    ['Respect the limits', 'The sign by the speedometer is the limit; it holds until your last coach has passed.'],
    ['Plan the stop', 'Watch "Full-service stop" on the HUD: from 110 km/h you need about a kilometre.'],
    ['Stop at the marker', 'Bring the loco into the green zone by the STOP board and hold for 3 s.'],
    ['At halts, wait', 'Keep the brakes on until the guard’s whistle (right away), then go. Be on time!'],
  ];
  return (
    <>
      <div className="detail-tabs" role="tablist" aria-label="Help sections">
        <button type="button" role="tab" aria-selected={tab === 'guide'} className={`detail-tabs__btn ${tab === 'guide' ? 'is-active' : ''}`} onClick={() => setTab('guide')}>
          Driving Guide &amp; Controls
        </button>
        <button type="button" role="tab" aria-selected={tab === 'credits'} className={`detail-tabs__btn ${tab === 'credits' ? 'is-active' : ''}`} onClick={() => setTab('credits')}>
          About &amp; Asset Credits
        </button>
      </div>

      {tab === 'guide' ? (
        <>
          <ol className="howto">
            {steps.map(([h, t], i) => (
              <li key={h}>
                <span className="howto__n">{i + 1}</span>
                <div>
                  <strong>{h}</strong>
                  <p>{t}</p>
                </div>
              </li>
            ))}
          </ol>
          <h3 className="section-label">Keyboard &amp; HUD Controls</h3>
          <ControlsTable />
          <p className="modal__note">Gradients matter: on the Bhor Ghat (1 in 37) heavy freight trains get two banking locomotives pushing from the rear.</p>
        </>
      ) : (
        <About />
      )}
    </>
  );
}

function Records() {
  const [, setVersion] = useState(0);
  const [ioNote, setIoNote] = useState('');
  const d = records.data;
  const log = d.log;
  const rows = routeSummaries().map((r) => {
    const entries = Object.entries(d.runs).filter(([k]) => k.startsWith(`${r.id}|`));
    const best = entries.reduce((b, [, e]) => (e.bestScore > (b?.bestScore ?? -1) ? e : b), null);
    const runs = entries.reduce((n, [, e]) => n + e.runs, 0);
    return { r, best, runs };
  });

  const handleExport = async () => {
    try {
      const ok = await exportJsonFile(records.exportData(), 'bharat-rail-records.json');
      if (ok) setIoNote('Records exported.');
    } catch {
      setIoNote('Could not export records.');
    }
  };

  const handleImport = async () => {
    try {
      const imported = await importJsonFile();
      if (!imported) return;
      records.importData(imported);
      setVersion((v) => v + 1);
      setIoNote('Records imported.');
    } catch {
      setIoNote('Invalid records backup file.');
    }
  };

  return (
    <div className="records">
      <dl className="route-detail__stats">
        <div>
          <dt>Runs</dt>
          <dd className="num">
            {log.completed}/{log.started}
          </dd>
        </div>
        <div>
          <dt>Distance</dt>
          <dd className="num">{log.km.toFixed(1)} km</dd>
        </div>
        <div>
          <dt>Energy</dt>
          <dd className="num">{log.kWh.toFixed(0)} kWh</dd>
        </div>
        <div>
          <dt>SPADs</dt>
          <dd className="num">{log.spads}</dd>
        </div>
      </dl>
      <table className="halts">
        <thead>
          <tr>
            <th scope="col">Route</th>
            <th scope="col">Runs</th>
            <th scope="col">Best</th>
            <th scope="col">Best stop</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ r, best, runs }) => (
            <tr key={r.id}>
              <td>{r.meta.shortName}</td>
              <td className="num">{runs}</td>
              <td className="num">{best?.bestScore ?? '—'}</td>
              <td className="num">{best?.bestStopCm !== undefined ? `${best.bestStopCm} cm` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {isTauri() && (
        <div className="photo-bar__buttons" style={{ marginTop: '0.75rem' }}>
          <button type="button" className="btn" onClick={handleExport}>
            Export backup
          </button>
          <button type="button" className="btn" onClick={handleImport}>
            Import backup
          </button>
          {ioNote && <span className="modal__note" style={{ margin: 0 }}>{ioNote}</span>}
        </div>
      )}
      <p className="modal__note">Records are kept locally on this device. Nothing is uploaded.</p>
    </div>
  );
}

function School({ done, onStart }) {
  return (
    <div className="school">
      <p className="modal__note" style={{ marginTop: 0 }}>
        Four short guided lessons on the Delhi route. The guide waits for you to actually do each step.
      </p>
      <ol className="school__list">
        {LESSONS.map((l) => (
          <li key={l.id}>
            <div>
              <strong>
                {done.includes(l.id) && <span className="school__tick">✓ </span>}
                {l.title}
              </strong>
              <p>{l.summary}</p>
            </div>
            <button type="button" className="btn btn--primary" onClick={() => onStart(l.id)}>
              {done.includes(l.id) ? 'Again' : 'Start'}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function About() {
  return (
    <div className="about">
      <p>
        Every route is a short, condensed segment inspired by a real Indian line — fictional in its detail, not a geographically accurate recreation. An
        independent hobby project, not affiliated with or endorsed by Indian Railways.
      </p>
      <p className="credits">
        WAP-7 3D model:{' '}
        <a href="https://sketchfab.com/3d-models/wap-7-indian-locomotive-low-poly-model-1935cec9ac9446e3b2524ad73f0902a4" target="_blank" rel="noreferrer">
          &ldquo;WAP 7 Indian Locomotive Low Poly model&rdquo;
        </a>{' '}
        by knitro_builds, licensed under{' '}
        <a href="http://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>{' '}
        (optimised for the web). WAG-9 3D model:{' '}
        <a href="https://sketchfab.com/3d-models/wag-9-indian-locomotive-lowpoly-count-665150d63c6146e0b361c1020a87074e" target="_blank" rel="noreferrer">
          &ldquo;Wag 9 Indian Locomotive Lowpoly count&rdquo;
        </a>{' '}
        by knitro_vedant, CC BY 4.0 (optimised). WAP-4 and WCAM-1 3D models:{' '}
        <a href="https://sketchfab.com/3d-models/wap-4-indian-electric-engine-locomotive-ed30919c961142c1a77c931dc13ad5bd" target="_blank" rel="noreferrer">
          &ldquo;WAP-4 | Indian Electric Engine Locomotive&rdquo;
        </a>{' '}
        and{' '}
        <a href="https://sketchfab.com/3d-models/wam-4-indian-electric-engine-locomotive-37aa5b915f9a4e44825da1c8a498a850" target="_blank" rel="noreferrer">
          &ldquo;WAM-4 | Indian Electric Engine Locomotive&rdquo;
        </a>{' '}
        (a WCAM-1) and{' '}
        <a href="https://sketchfab.com/3d-models/train-freight-compartment-2cd8d1032b53426a92abb64a71743aa6" target="_blank" rel="noreferrer">
          &ldquo;Train Freight Compartment&rdquo;
        </a>{' '}
        (BCNA wagon) by Prabhu Ram (virtualmakes), CC BY 4.0 (scaled, optimised; watermark removed). Petrol tank wagon:{' '}
        <a href="https://sketchfab.com/3d-models/authentic-3d-indian-petrol-wagon-train-model-2e40ef40f08a4a1e82bd713b7d1260c4" target="_blank" rel="noreferrer">
          &ldquo;Authentic 3D Indian Petrol-Wagon Train Model&rdquo;
        </a>{' '}
        (BTPN) by lakshyasharma11052002, CC BY 4.0 (scaled, simplified). Wayside station building:{' '}
        <a href="https://sketchfab.com/3d-models/indian-railway-station-building-game-ready-b511a0c49a8344208f04883f8ffeb379" target="_blank" rel="noreferrer">
          &ldquo;Indian Railway Station Building Game-Ready&rdquo;
        </a>{' '}
        © nayan pachori, used with the author&apos;s permission (not for reuse as a separate file). Brake van:{' '}
        <a href="https://sketchfab.com/3d-models/bvzi--brake--van-indian-train-c077c09c16de4be28c7cfc7cb09c83ed" target="_blank" rel="noreferrer">
          &ldquo;BVZI_ Brake_ Van_indian_train&rdquo;
        </a>{' '}
        by GameChangz (krupesh2736), CC BY 4.0 (optimised). Horn:{' '}
        <a href="https://freesound.org/s/248229/" target="_blank" rel="noreferrer">
          &ldquo;Train Horn&rdquo;
        </a>{' '}
        by CouleurCasquette, CC BY 3.0 (original horn). Locomotive horns:{' '}
        <a href="https://freesound.org/s/403930/" target="_blank" rel="noreferrer">
          &ldquo;Sound of passing train&rdquo;
        </a>{' '}
        by arundasstp and{' '}
        <a href="https://freesound.org/s/94012/" target="_blank" rel="noreferrer">
          &ldquo;train-station-Rajasthan&rdquo;
        </a>{' '}
        by xserra, CC BY 4.0 (excerpts, normalised). Sounds also by Calcuttan (birds), Zabuhailo, KrystofJakobe, Anton and Garuda1982 on Freesound (CC BY 4.0/3.0), and Village
        Regional and Vijay Singh Choudhary on Wikimedia Commons (CC BY 3.0); all other sounds CC0. Full list in docs/ASSET_CREDITS.md.
      </p>
    </div>
  );
}

const NO_LESSONS = [];
const NO_MODELS = {};

export default memo(function StartScreen() {
  const settings = useGameValue((s) => s.settings);
  const bests = useGameValue((s) => s.bests);
  const routeId = useGameValue((s) => s.routeId);
  const spawnId = useGameValue((s) => s.spawnId);
  const schoolDone = useGameValue((s) => s.schoolDone) ?? NO_LESSONS;
  const locoModels = useGameValue((s) => s.locoModels) ?? NO_MODELS;

  const [view, setView] = useState(() => (consumeDispatchOnTitle() ? 'play' : 'home')); // 'home' | 'play'
  const [category, setCategory] = useState('all');
  const [modal, setModal] = useState(null);
  const closeModal = useCallback(() => {
    setModal(null);
    if (game.screen === 'title' && consumeDispatchOnTitle()) setView('play');
  }, []);
  const startSchoolLesson = useCallback((id) => {
    setModal(null);
    startLesson(id);
  }, []);

  const freightOnGhat = ROUTE.banker && CONSISTS[settings.coachLivery]?.passenger === false;

  const locoOpts = useMemo(
    () =>
      pickableLocos(locoModels, settings.showStandIns).map(([id, l]) => {
        const [name, role] = l.label.split(' · ');
        const maxSpeed = l.physics?.locoMaxKmh ?? 140;
        return { value: id, label: name, sub: l.standIn && !locoModels[id] ? `${role} · stand-in` : role, meta: `${maxSpeed} km/h`, isNew: !!l.isNew };
      }),
    [locoModels, settings.showStandIns],
  );

  const consistOpts = useMemo(
    () =>
      Object.entries(CONSISTS).map(([id, c]) => ({
        value: id,
        label: c.label,
        meta: `${rakeCount(id, settings) + (c.rearCab ? 2 : 0)} ${c.passenger ? 'cars' : 'wagons'}`, // the chosen length; a trainset's two driving cars count too
        isNew: !!c.isNew,
      })),
    [settings.coachCount, settings.wagonCount], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const activeLocoLabel = (LOCOMOTIVES[settings.locomotive]?.label ?? settings.locomotive).split(' ·')[0];
  const activeConsistLabel = CONSISTS[settings.coachLivery]?.label.split(' (')[0] ?? settings.coachLivery;
  const activeDiffLabel = difficultyFor(settings.difficulty).label;

  return (
    <div className={`overlay-title ${view === 'play' ? 'is-dispatch' : view === 'spawn' ? 'is-spawn' : 'is-home'}`}>
      {view === 'home' ? (
        <>
          {/* 1.png-inspired left vertical rail */}
          <aside className="rail-nav" aria-label="Main menu">
            <header className="rail-nav__brand">
              <div className="rail-nav__badge">IR BROAD GAUGE · 1676 MM</div>
              <div className="rail-nav__title-row">
                <img className="rail-nav__icon" src={gameIcon} alt="" width="36" height="36" aria-hidden="true" />
                <h1>Bharat Rail Simulator</h1>
              </div>
              <p className="rail-nav__hindi" lang="hi">
                भारत रेल सिम्युलेटर
              </p>
              {/* Animated SVG track line accent */}
              <svg className="rail-nav__track-svg" viewBox="0 0 260 12" aria-hidden="true">
                <line x1="0" y1="6" x2="260" y2="6" stroke="rgba(226,232,240,0.16)" strokeWidth="2" />
                <line x1="0" y1="6" x2="260" y2="6" stroke="#f2a93b" strokeWidth="2" strokeDasharray="32 228" className="rail-nav__signal-pulse" />
              </svg>
            </header>

            <nav className="rail-nav__menu" aria-label="Primary actions">
              <button
                type="button"
                className="rail-btn"
                style={{ '--btn-accent': '#f2a93b' }}
                onClick={() => setView('play')}
                autoFocus
              >
                <span className="rail-btn__icon">
                  <IconPlay size={16} />
                </span>
                <span className="rail-btn__text">
                  <strong>Play</strong>
                  <small>Select route, loco &amp; consist</small>
                </span>
              </button>

              <button type="button" className="rail-btn" style={{ '--btn-accent': '#38c96b' }} onClick={() => setModal('network')}>
                <span className="rail-btn__icon">
                  <IconNetwork size={16} />
                </span>
                <span className="rail-btn__text">
                  <strong>Bharat Network</strong>
                  <small>{trips.currentLeg ? `Leg ${trips.trip.index + 1} of ${trips.trip.legs.length} ready` : 'City-to-city multi-leg trips'}</small>
                </span>
              </button>

              <button type="button" className="rail-btn" style={{ '--btn-accent': '#38bdf8' }} onClick={() => setModal('school')}>
                <span className="rail-btn__icon">
                  <IconSchool size={16} />
                </span>
                <span className="rail-btn__text">
                  <strong>Training</strong>
                  <small>
                    Driver school · {schoolDone.length}/{LESSONS.length} done
                  </small>
                </span>
              </button>

              <button type="button" className="rail-btn" style={{ '--btn-accent': '#cbd5e1' }} onClick={() => setModal('records')}>
                <span className="rail-btn__icon">
                  <IconRecords size={16} />
                </span>
                <span className="rail-btn__text">
                  <strong>Records</strong>
                  <small>Driving log &amp; personal bests</small>
                </span>
              </button>

              <button type="button" className="rail-btn" style={{ '--btn-accent': '#fb923c' }} onClick={() => setModal('settings')}>
                <span className="rail-btn__icon">
                  <IconSettings size={16} />
                </span>
                <span className="rail-btn__text">
                  <strong>Settings</strong>
                  <small>Graphics, audio, controls &amp; guide</small>
                </span>
              </button>
            </nav>

            <div className="rail-nav__quick">
              <div className="rail-nav__quick-meta">
                <span>Active Consist</span>
                <strong>
                  {ROUTE.meta.shortName} · {activeLocoLabel}
                </strong>
                <small>
                  {activeConsistLabel} · {activeDiffLabel}
                </small>
              </div>
              <button type="button" className="btn btn--primary btn--quick-drive" onClick={startJourney}>
                Quick Drive <IconPlay size={14} />
              </button>
              {isTauri() && (
                <button type="button" className="rail-quit-link" onClick={quitApp}>
                  Quit to Desktop
                </button>
              )}
            </div>

          </aside>

          {/* Top-right creator/support & bottom-right active corridor tag (1.png layout) */}
          <nav className="corner-links ui-glass" aria-label="Creator links">
            <a
              className="corner-link corner-link--creator"
              href={CREATOR.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternalUrl(CREATOR.url);
              }}
            >
              <span>Credits</span>
              <span aria-hidden="true">↗</span>
            </a>
            <span className="corner-links__sep" aria-hidden="true" />
            <a
              className="corner-link corner-link--coffee"
              href={SUPPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="This game is free. Your support keeps the servers running and new trains coming."
              onClick={(e) => {
                e.preventDefault();
                openExternalUrl(SUPPORT_URL);
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1Z" fill="currentColor" />
              </svg>
              <span>Support</span>
            </a>
          </nav>

          <div className="corner-status" aria-hidden="true">
            <span className="corner-status__dot" />
            <span>{ROUTE.meta.name}</span>
            <span className="corner-status__ver num">IR-SIM</span>
          </div>
        </>
      ) : view === 'play' ? (
        /* 3.png-inspired Dispatch Workspace */
        <main className="dispatch" aria-label="Route and consist dispatch">
          <header className="dispatch__top">
            <div className="dispatch__top-left">
              <button type="button" className="dispatch-btn" onClick={() => setView('home')}>
                <IconBack size={15} />
                <span>Home</span>
              </button>
              <div className="dispatch__filter">
                <CustomSelect
                  ariaLabel="Filter route corridors"
                  value={category}
                  options={ROUTE_CATEGORIES}
                  accent={ROUTE.meta.accent ?? '#f2a93b'}
                  onChange={setCategory}
                />
              </div>
            </div>

            <div className="dispatch__top-right">
              <button type="button" className="dispatch-btn" onClick={() => setModal('network')}>
                <IconNetwork size={15} />
                <span>{trips.currentLeg ? `Trip Leg ${trips.trip.index + 1}/${trips.trip.legs.length}` : 'Bharat Network'}</span>
              </button>
              <button type="button" className="dispatch-btn" onClick={() => setModal('settings')}>
                <IconSettings size={15} />
                <span>Settings</span>
              </button>
            </div>
          </header>

          <section className="dispatch__workspace">
            <aside className="dispatch__list-col" aria-label="Available routes">
              <div className="dispatch__col-head">
                <h2>Corridors</h2>
                <span className="num">
                  {filterRoutes(category, routeId).length + (category === 'network' || category === 'all' ? trips.savedRoutes?.length ?? 0 : 0)} lines
                </span>
              </div>
              <RouteList bests={bests} current={routeId} category={category} onOpenNetwork={() => setModal('network')} />
            </aside>

            <section className="dispatch__detail-col" aria-label="Selected route and train configuration">
              <RouteDetail r={ROUTE} settings={settings} best={bests[routeId]}>
                <div className="setup">
                  <div className="setup__row">
                    <div className="setup__field">
                      <span className="setup__field-label">Locomotive</span>
                      <CustomSelect
                        ariaLabel="Locomotive"
                        value={settings.locomotive}
                        options={locoOpts}
                        accent={ROUTE.meta.accent ?? '#f2a93b'}
                        onChange={(locomotive) => updateSettings({ locomotive })}
                      />
                    </div>
                    <div className="setup__field">
                      <span className="setup__field-label">Train Consist</span>
                      <CustomSelect
                        ariaLabel="Train consist"
                        value={settings.coachLivery}
                        options={consistOpts}
                        accent={ROUTE.meta.accent ?? '#f2a93b'}
                        onChange={(coachLivery) => updateSettings({ coachLivery })}
                      />
                    </div>
                  </div>

                  <div className="setup__field">
                    <span className="setup__field-label">Train length</span>
                    <RakeLengthStepper settings={settings} />
                  </div>

                  {freightOnGhat && <p className="setup__note">Two WAG-9 bankers will push from the rear up the 1 in 37 ghat.</p>}

                  <div className="segmented" role="radiogroup" aria-label="Difficulty">
                    <span className="segmented__label">Difficulty</span>
                    <div className="segmented__options">
                      {Object.entries(DIFFICULTY).map(([id, d]) => (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={settings.difficulty === id}
                          className={`segmented__btn ${settings.difficulty === id ? 'is-active' : ''}`}
                          onClick={() => updateSettings({ difficulty: id })}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                    <span className="setup__hint">{difficultyFor(settings.difficulty).blurb}</span>
                  </div>

                  <EnvironmentPicker settings={settings} />
                </div>
              </RouteDetail>
            </section>
          </section>

          <footer className="dispatch__footer">
            <button type="button" className="dispatch-btn dispatch-btn--back" onClick={() => setView('home')}>
              <IconBack size={15} />
              <span>Back</span>
            </button>

            <div className="dispatch__summary">
              <strong>{ROUTE.meta.shortName}</strong>
              <span>
                {activeLocoLabel} · {activeConsistLabel} · {activeDiffLabel}
              </span>
            </div>

            <button
              type="button"
              className="dispatch-btn dispatch-btn--drive"
              style={{ '--btn-accent': ROUTE.meta.accent ?? '#f2a93b' }}
              onClick={() => setView('spawn')}
            >
              <span>Select Spawn</span>
              <IconPlay size={15} />
            </button>
          </footer>
        </main>
      ) : (
        <SpawnPicker
          route={ROUTE}
          selectedSpawnId={spawnId}
          onSelectSpawn={selectSpawn}
          onBack={() => setView('play')}
          onDrive={startJourney}
        />
      )}

      {modal === 'how' && (
        <Modal title="Guide & Credits" onClose={closeModal} wide accent="#64748b">
          <HowToPlay />
        </Modal>
      )}
      {modal === 'settings' && (
        <Modal title="Settings" subtitle="Graphics, audio & simulation rules" onClose={closeModal} wide accent="#fb923c">
          <SettingsPanel settings={settings} />
        </Modal>
      )}
      {modal === 'school' && (
        <Modal title="Driver School" subtitle="Guided lessons on the Delhi mainline" onClose={closeModal} wide accent="#38bdf8">
          <School done={schoolDone} onStart={startSchoolLesson} />
        </Modal>
      )}
      {modal === 'records' && (
        <Modal title="Records & Driving Log" onClose={closeModal} accent="#cbd5e1">
          <Records />
        </Modal>
      )}
      {modal === 'network' && (
        <Modal title="Bharat Network" subtitle="Multi-leg & custom connecting route planner" onClose={closeModal} className="tdialog--network" accent="#38c96b">
          <Suspense fallback={<div className="modal__note">Loading rail atlas...</div>}>
            <NetworkMap onClose={closeModal} />
          </Suspense>
        </Modal>
      )}
    </div>
  );
});
