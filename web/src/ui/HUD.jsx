// Driving HUD (5.png-inspired layout with linked keyboard/pointer controls,
// high-craft SVG signal lenses, calibrated vertical gauges, and radial dial).
// Reads the ~10 Hz snapshot; zero backdrop-filter blur; GPU-only transforms.
import { useId, useState } from 'react';
import {
  acknowledgeVcd,
  cycleDirection,
  emergencyBrake,
  enterPhotoMode,
  origin,
  destination,
  setInputFlag,
  skipNetworkLeg,
  toggleCabLight,
  toggleCamera,
  toggleCameraPicker,
  toggleHeadlight,
  togglePause,
  trips,
  DRONE_MODE_LABELS,
} from '../game/state/gameStore.js';
import { JOURNEY, LOCOMOTIVES, ROUTE, TRAIN } from '../game/config/gameConfig.js';
import { NETWORK } from '../game/network/indiaNetwork.js';
import CameraPicker from './CameraPicker.jsx';
import SpeedometerDial from './SpeedometerDial.jsx';
import RouteSpine from './RouteSpine.jsx';
import {
  IconBrake,
  IconCabLight,
  IconCamera,
  IconEmergency,
  IconHeadlight,
  IconHorn,
  IconHudToggle,
  IconPause,
  IconPhoto,
  IconRoute,
  IconSand,
  IconTrain,
} from './HudIcons.jsx';

const CAMERA_LABELS = {
  cab: 'Cab',
  interior: 'Coach',
  door: 'Door',
  rear: 'Last coach',
  chase: 'Chase',
  drone: 'Drone',
  orbit: 'Orbit',
  trackside: 'Trackside',
};

function formatClock(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function gradeLabel(g) {
  if (Math.abs(g) < 1 / 600) return 'Level';
  return `1 in ${Math.round(1 / Math.abs(g))} ${g > 0 ? '▲' : '▼'}`;
}

function formatDistance(m) {
  if (Math.abs(m) >= 1000) return `${(m / 1000).toFixed(2)} km`;
  return `${Math.max(0, Math.round(m))} m`;
}

function formatSignalCode(sig) {
  if (!sig?.name) return 'Signal';
  if (sig.kind === 'auto') {
    const km = sig.name.replace(/^Automatic\s+/i, '').replace(/\s*km$/i, '');
    return `AUTO ${km}`;
  }
  return sig.name;
}

const ASPECT_TEXT = { red: 'Stop', yellow: 'Caution', yy: 'Attention', green: 'Proceed' };

/** High-craft 4-lamp MACLS Signal Indicator (matched height to Service Card). */
function SignalMastCard({ sig }) {
  const uid = useId();
  if (!sig) return null;
  const lit = {
    top: sig.aspect === 'yy',
    green: sig.aspect === 'green',
    yellow: sig.aspect === 'yellow' || sig.aspect === 'yy',
    red: sig.aspect === 'red',
  };

  return (
    <div className={`hud-signal hud-signal--${sig.aspect}`} aria-label={`Next signal ${sig.name} ${ASPECT_TEXT[sig.aspect]}`}>
      <svg className="hud-signal__svg" viewBox="0 0 46 68" aria-hidden="true">
        <defs>
          <radialGradient id={`${uid}-g`} cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#d1fae5" />
            <stop offset="45%" stopColor="#22e67c" />
            <stop offset="100%" stopColor="#059669" />
          </radialGradient>
          <radialGradient id={`${uid}-y`} cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#fef3c7" />
            <stop offset="45%" stopColor="#fbbf24" />
            <stop offset="100%" stopColor="#d97706" />
          </radialGradient>
          <radialGradient id={`${uid}-r`} cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#fee2e2" />
            <stop offset="45%" stopColor="#ef4444" />
            <stop offset="100%" stopColor="#b91c1c" />
          </radialGradient>
        </defs>
        <rect x="11" y="2" width="24" height="64" rx="12" fill="#070a0f" stroke="rgba(226,232,240,0.22)" strokeWidth="1.2" />
        <circle cx="23" cy="13" r="6" fill={lit.top ? `url(#${uid}-y)` : '#1c222b'} stroke={lit.top ? '#fde68a' : '#2d3542'} strokeWidth="1" />
        <circle cx="23" cy="27" r="6" fill={lit.green ? `url(#${uid}-g)` : '#1c222b'} stroke={lit.green ? '#a7f3d0' : '#2d3542'} strokeWidth="1" />
        <circle cx="23" cy="41" r="6" fill={lit.yellow ? `url(#${uid}-y)` : '#1c222b'} stroke={lit.yellow ? '#fde68a' : '#2d3542'} strokeWidth="1" />
        <circle cx="23" cy="55" r="6" fill={lit.red ? `url(#${uid}-r)` : '#1c222b'} stroke={lit.red ? '#fecaca' : '#2d3542'} strokeWidth="1" />
      </svg>

      <div className="hud-signal__meta">
        <strong className="hud-signal__aspect">{ASPECT_TEXT[sig.aspect]}</strong>
        <span className="hud-signal__name num">{formatSignalCode(sig)}</span>
        <span className="hud-signal__dist num">{formatDistance(sig.distance)}</span>
        {sig.held && sig.aspect === 'red' && <span className="hud-signal__held">Platform held</span>}
      </div>
    </div>
  );
}

function KavachStrip({ k, speed }) {
  const permitted = Number.isFinite(k.permitted) ? Math.floor(k.permitted) : null;
  const tone =
    k.state === 'service' || k.state === 'full' || k.state === 'emergency' || k.state === 'trip'
      ? 'red'
      : speed > (k.permitted ?? Infinity)
        ? 'orange'
        : 'green';
  const t = k.target;
  return (
    <div className={`hud-kavach hud-kavach--${tone}`}>
      <div className="hud-kavach__row">
        <span className="hud-kavach__tag">KAVACH · {k.state === 'trip' ? 'TRIP' : 'FS'}</span>
        <strong className="num">Permitted {permitted ?? '—'} km/h</strong>
      </div>
      {t && (
        <div className="hud-kavach__target num">
          <span>
            {t.label === 'EoA' ? 'End of Authority' : `${Math.round(t.kmh)} km/h`} in {formatDistance(t.distance)}
          </span>
          <div className="hud-kavach__bar">
            <div style={{ transform: `scaleX(${Math.min(1, Math.max(0.02, 1 - t.distance / 2000))})` }} />
          </div>
        </div>
      )}
      {k.state !== 'normal' && k.state !== 'warning' && <div className="hud-kavach__warn">Kavach braking active</div>}
    </div>
  );
}

function incidentHint(inc) {
  if (!inc) return '';
  if (inc.acp?.phase === 'venting') return `Alarm chain pulled (coach ${inc.acp.coach}) — stop train · whistle o o -- (H)`;
  if (inc.acp?.phase === 'resetting') return `Resetting ACP on coach ${inc.acp.coach} (${Math.ceil(inc.acp.left)} s) — keep brakes applied`;
  const f = inc.failedSignal;
  if (f) {
    if (f.authorised) return `GR 9.02: whistle '-----' (hold H ~3 s), pass ${f.name} at caution`;
    if (f.waited > 0) return `${f.name} at 'On' — GR 9.02 wait ${Math.ceil(f.wait - f.waited)} s more`;
    if (f.distance < 900) return `${f.name} at 'On' — stop in rear of signal (GR 9.02)`;
  }
  if (inc.restriction) return `Failed signal caution: max ${inc.restriction.kmh} km/h · ${Math.round(inc.restriction.distance)} m to next stop signal`;
  return '';
}

function holdProps(flag, active) {
  return {
    onPointerDown: (e) => {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setInputFlag(flag, true);
    },
    onPointerUp: () => setInputFlag(flag, false),
    onPointerCancel: () => setInputFlag(flag, false),
    onLostPointerCapture: () => active && setInputFlag(flag, false),
  };
}

const DIRS = [
  [1, 'F'],
  [0, 'N'],
  [-1, 'R'],
];

export default function HUD({ s }) {
  const [compactHud, setCompactHud] = useState(false);
  const [spineOpen, setSpineOpen] = useState(false);

  const remaining = s.remaining;
  const overshoot = remaining < 0;
  const locoCfg = LOCOMOTIVES[s.settings.locomotive];
  const locoMax = locoCfg?.physics?.locoMaxKmh ?? TRAIN.locoMaxKmh;
  const locoName = (locoCfg?.label ?? s.settings.locomotive).split(' ·')[0];
  const limit = Number.isFinite(s.speedLimit) ? s.speedLimit : TRAIN.sectionalSpeedKmh;
  const overspeed = s.speedKmh > limit + 1;
  const tooLate = s.stoppingHud && s.speedKmh > 5 && remaining > 0 && s.stoppingDistance > remaining && s.dwell === null;
  const next = s.nextStop;
  const late = next?.scheduled ? s.elapsed - next.scheduled : 0;
  const hintMsg = s.toast || incidentHint(s.incident) || s.hint;

  const leverPct = Math.round(s.lever * 100);
  const bcRatio = Math.max(0, Math.min(1, s.bc / 3.8));
  const bpRatio = Math.max(0, Math.min(1, s.bp / 5.2));
  const teRatio = Math.max(0, Math.min(1, Math.abs(s.lever)));
  const brakeTone = s.emergency ? 'is-emergency' : s.brakeHandle > 0.04 ? 'is-applied' : 'is-released';
  const held = s.held ?? {};
  const needsBrakeRelease = s.emergency || (s.bp < 4.75 && s.speedKmh < 1);
  const hubShort = (code) => NETWORK.hubs[code]?.short ?? NETWORK.hubs[code]?.name ?? code;
  const netTrip = ROUTE.meta?.network && trips.trip?.legs?.[trips.trip.index]?.id === ROUTE.id ? trips.trip : null;
  const nextDriveIdx = netTrip
    ? netTrip.legs.findIndex((l, i) => i > netTrip.index && (!netTrip.highlights || l.highlight))
    : -1;
  const nextDriveLeg = nextDriveIdx >= 0 ? netTrip.legs[nextDriveIdx] : null;
  const netTitle = netTrip
    ? netTrip.name || (netTrip.stops?.length ? netTrip.stops.map(hubShort).join(' → ') : `${hubShort(netTrip.from)} → ${hubShort(netTrip.to)}`)
    : null;

  return (
    <div className="hud" aria-live="off">
      {/* Slim conditional top alerts / caution order / hints */}
      <div className="hud-top">
        <div className="hud-alerts">
          {s.emergency && <span className="hud-alert hud-alert--red">EMERGENCY BRAKE · Hold X to release</span>}
          {s.tractionCut && !s.emergency && <span className="hud-alert hud-alert--amber">TRACTION CUT · Hold X until BP reaches 4.8</span>}
          {overspeed && <span className="hud-alert hud-alert--red">OVERSPEED · Limit {limit} km/h</span>}
          {tooLate && <span className="hud-alert hud-alert--amber">BRAKE NOW · Stop needs {formatDistance(s.stoppingDistance)}</span>}
        </div>
        {s.incident?.cautionOrder && (
          <div className="caution-order">
            <strong>CAUTION ORDER</strong> · km {(s.incident.cautionOrder.from / 1000).toFixed(2)}–{(s.incident.cautionOrder.to / 1000).toFixed(2)} ·{' '}
            <strong>{s.incident.cautionOrder.kmh} km/h</strong>
          </div>
        )}
        {hintMsg && <div className="hud-hint">{hintMsg}</div>}
      </div>

      {/* Optional 4.png-inspired live Route Spine Drawer */}
      {spineOpen && (
        <aside className="hud-spine-drawer" aria-label="Route stops progress">
          <div className="hud-spine-drawer__bar">
            <strong>{netTrip && netTrip.legs.length > 1 ? `Leg ${netTrip.index + 1}/${netTrip.legs.length} · ${ROUTE.meta.shortName}` : ROUTE.meta.shortName}</strong>
            <button type="button" className="hud-spine-drawer__close" onClick={() => setSpineOpen(false)} aria-label="Close route stops">
              ×
            </button>
          </div>
          <RouteSpine
            route={ROUTE}
            activeStopIndex={s.stopIndex}
            trainDistanceM={JOURNEY.startDistance + s.progress * (JOURNEY.stopMarker - JOURNEY.startDistance)}
            accent={ROUTE.meta.accent ?? '#f2a93b'}
            compact
            nextLegLabel={nextDriveLeg ? `Next ${nextDriveLeg.to}` : null}
          />
          {netTrip && netTrip.legs.length > 1 && (
            <div className="hud-trip-chain" aria-label="Connecting trip itinerary">
              <div className="hud-trip-chain__head">
                <span>CONNECTING TRIP</span>
                <strong className="num">
                  {netTrip.index + 1}/{netTrip.legs.length} legs
                </strong>
              </div>
              <p className="hud-trip-chain__title">{netTitle}</p>
              <ol className="hud-trip-chain__list">
                {netTrip.legs.map((l, idx) => {
                  const status = idx < netTrip.index ? (netTrip.done?.[idx] === 'skipped' ? 'skipped' : 'done') : idx === netTrip.index ? 'current' : 'upcoming';
                  const riddenSkip = status === 'upcoming' && netTrip.highlights && !l.highlight;
                  return (
                    <li key={`${l.id}-${idx}`} className={`hud-trip-chain__item is-${status} ${riddenSkip ? 'is-pass' : ''}`}>
                      <span className="hud-trip-chain__dot" aria-hidden="true" />
                      <span className="hud-trip-chain__name">
                        {hubShort(l.from)} → {hubShort(l.to)}
                      </span>
                      <span className="hud-trip-chain__meta num">
                        {status === 'current' ? 'NOW' : status === 'done' ? '✓' : status === 'skipped' ? 'PASS' : `${Math.round(l.realKm)}k`}
                      </span>
                    </li>
                  );
                })}
              </ol>
              {nextDriveLeg && (
                <button type="button" className="hud-trip-chain__next" onClick={skipNetworkLeg} title="Ride current leg as passenger and load the next connecting leg">
                  Skip to Leg {nextDriveIdx + 1} ({nextDriveLeg.from} → {nextDriveLeg.to}) ▶
                </button>
              )}
            </div>
          )}
        </aside>
      )}

      {/* Bottom-left: Active protection chips above Service Card + Signal Mast (5.png) */}
      <section className="hud-bl-wrap" aria-label="Service and signal status">
        {!compactHud && (s.kavachOn || s.vcdOn || s.adhesionOn || s.incident?.acp) && (
          <div className="hud-bl-extras">
            {s.kavachOn && <KavachStrip k={s.kavach} speed={s.speedKmh} />}
            {(s.vcdOn || s.adhesionOn || s.incident?.acp) && (
              <div className="lamps">
                {s.incident?.acp && <span className="lamp lamp--acp is-on">ACP · Coach {s.incident.acp.coach}</span>}
                {s.vcdOn && (
                  <button
                    type="button"
                    className={`lamp lamp--btn lamp--vcd lamp--${s.vcd.phase}`}
                    onClick={acknowledgeVcd}
                    title="Acknowledge Vigilance (V)"
                  >
                    VCD <kbd aria-hidden="true">V</kbd>{' '}
                    {s.vcd.phase === 'warning' ? `PRESS (${Math.ceil(s.vcd.left)})` : s.vcd.phase === 'penalty' ? `WAIT ${Math.ceil(s.vcd.left)}s` : 'OK'}
                  </button>
                )}
                {s.adhesionOn && <span className={`lamp lamp--slip ${s.slipping ? 'is-on' : ''}`}>WHEEL SLIP</span>}
                {s.adhesionOn && (
                  <span className={`lamp lamp--sand ${s.sanding ? 'is-on' : ''}`}>
                    SAND <kbd aria-hidden="true">B</kbd>
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        <div className="hud-bl">
          <div className="hud-service" style={{ '--service-accent': ROUTE.meta.accent ?? '#f2a93b' }}>
            <div className="hud-service__head">
              <span className="hud-service__loco">{locoName}</span>
              <span className="hud-service__route" title={netTitle ?? ROUTE.meta.name}>
                {netTrip && netTrip.legs.length > 1 ? `Leg ${netTrip.index + 1}/${netTrip.legs.length} · ${ROUTE.meta.shortName}` : ROUTE.meta.shortName}
              </span>
              <span className={`hud-service__brake num ${brakeTone}`}>A9 {s.brakeLabel}</span>
            </div>

            {netTrip && netTrip.legs.length > 1 && (
              <div className="hud-service__trip num">
                <span className="hud-service__trip-name">{netTitle}</span>
                <span>{nextDriveLeg ? `Next → ${nextDriveLeg.to}` : 'Final leg'}</span>
              </div>
            )}

            <div className="hud-service__stop">
              <div className="hud-service__stop-label">
                <span>{s.dwell !== null ? 'Standing at' : 'Next stop'}</span>
                <span className="num">
                  {s.dwell !== null ? `Right away ${Math.ceil(s.dwell)} s` : overshoot ? `${formatDistance(-remaining)} past` : formatDistance(remaining)}
                </span>
              </div>
              <div className="hud-service__station-row">
                <strong>{next?.final ? destination.name : next?.name ?? destination.name}</strong>
                {next?.scheduled && s.journeyState !== 'ready' && (
                  <span className={`hud-service__due num ${late > 30 ? 'is-late' : 'is-ontime'}`}>
                    {formatClock(next.scheduled)} {late > 30 ? `(+${formatClock(late)})` : ''}
                  </span>
                )}
              </div>
              <div className="hud-service__route-line num">
                <span>
                  {origin.code} → {destination.code}
                </span>
                <span>{s.banker ? s.banker : gradeLabel(s.grade)}</span>
              </div>
            </div>

            <div className="hud-progress" aria-hidden="true">
              <div className="hud-progress__fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, s.progress))})` }} />
              {JOURNEY.stops
                .filter((st) => !st.final)
                .map((st, i) => {
                  const span = Math.max(1, JOURNEY.stopMarker - JOURNEY.startDistance);
                  return (
                    <span
                      key={st.stationId}
                      className={`hud-progress__stop ${i < s.stopIndex ? 'is-done' : ''}`}
                      style={{ left: `${((st.marker - JOURNEY.startDistance) / span) * 100}%` }}
                      title={st.name}
                    />
                  );
                })}
            </div>

            {!compactHud && (
              <div className="hud-telemetry num">
                <span className={leverPct > 0 ? 't-te' : leverPct < 0 ? 't-be' : ''}>
                  {leverPct > 0 ? `TE ${leverPct}%` : leverPct < 0 ? `BE ${-leverPct}%` : 'COAST'} · {Math.round(Math.abs(s.teKN))} kN
                </span>
                <span>BP {s.bp.toFixed(1)}</span>
                <span>BC {s.bc.toFixed(1)}</span>
                {s.stoppingHud && <span title="Full-service stopping distance">Stop {s.speedKmh > 1 ? formatDistance(s.stoppingDistance) : '—'}</span>}
              </div>
            )}
          </div>

          <SignalMastCard sig={s.signal} />
        </div>
      </section>

      {/* Bottom-center: Linked Controls Strip + Live Clock & FPS Pill */}
      <div className="hud-bc">
        {s.drone && (
          <div className="hud-drone-pill num">
            <strong>DRONE · {DRONE_MODE_LABELS[s.drone.mode]}</strong>
            <span>
              ↑ {Math.round(s.drone.height)} m · ↔ {formatDistance(s.drone.distance)}
            </span>
          </div>
        )}

        {(s.drone || !compactHud) && (
          <div className="hud-controls-pill" aria-label="Linked keyboard shortcuts">
            {s.drone?.mode === 'fly' ? (
              <>
                <span>
                  <kbd>WASD</kbd> Fly
                </span>
                <span>
                  <kbd>Q/Z</kbd> Alt
                </span>
                <span>
                  <kbd>G</kbd> Mode
                </span>
                <span>
                  <kbd>T</kbd> Look
                </span>
                <span>
                  <kbd>↑/↓</kbd> Power
                </span>
              </>
            ) : (
              <>
                <span>
                  <kbd>W/S</kbd> Power
                </span>
                <span>
                  <kbd>X/Spc</kbd> Brakes
                </span>
                <span>
                  <kbd>F</kbd> Dir
                </span>
                <span>
                  <kbd>C</kbd> View
                </span>
                <span>
                  <kbd>R</kbd> Reset
                </span>
              </>
            )}
          </div>
        )}

        <div className="hud-clock-pill num">
          <span>{formatClock(s.elapsed)}</span>
          {s.settings.showFps && <span className="hud-clock-pill__fps">{s.fps} FPS</span>}
        </div>
      </div>

      {/* Bottom-right: Key-linked Icon Toolbar + Vertical Gauges + Speed/Limit + Radial Dial */}
      <section className="hud-br" aria-label="Driving controls and speedometer">
        <div className="hud-br__left">
          <div className="hud-toolbar" role="toolbar" aria-label="Cab quick controls">
            <button
              type="button"
              className={`hud-tool ${s.headlight ? 'is-on' : ''}`}
              aria-pressed={s.headlight}
              title="Headlight (L)"
              aria-label="Toggle headlight (L)"
              onClick={toggleHeadlight}
            >
              <IconHeadlight size={17} />
              <kbd className="hud-tool__key" aria-hidden="true">
                L
              </kbd>
            </button>
            <button
              type="button"
              className={`hud-tool ${s.cabLight ? 'is-on' : ''}`}
              aria-pressed={s.cabLight}
              title="Cab ceiling light (K)"
              aria-label="Toggle cab light (K)"
              onClick={toggleCabLight}
            >
              <IconCabLight size={17} />
              <kbd className="hud-tool__key" aria-hidden="true">
                K
              </kbd>
            </button>
            <button
              type="button"
              className={`hud-tool ${s.horn ? 'is-active' : ''}`}
              title="Sound horn (Hold H)"
              aria-label="Hold to sound horn (H)"
              {...holdProps('horn', s.horn)}
            >
              <IconHorn size={17} />
              <kbd className="hud-tool__key" aria-hidden="true">
                H
              </kbd>
            </button>
            <button
              type="button"
              className={`hud-tool ${s.sanding ? 'is-active' : ''}`}
              title="Sander (Hold B)"
              aria-label="Hold to apply sand (B)"
              {...holdProps('sand', s.sanding)}
            >
              <IconSand size={17} />
              <kbd className="hud-tool__key" aria-hidden="true">
                B
              </kbd>
            </button>
            <button
              type="button"
              className={`hud-tool hud-tool--danger ${s.emergency ? 'is-active' : ''}`}
              title="Emergency brake (E)"
              aria-label="Emergency brake (E)"
              onClick={emergencyBrake}
            >
              <IconEmergency size={17} />
              <kbd className="hud-tool__key" aria-hidden="true">
                E
              </kbd>
            </button>

            <button
              type="button"
              className={`hud-tool ${s.cameraPicker ? 'is-on' : ''}`}
              aria-expanded={s.cameraPicker}
              title={`Cameras: ${CAMERA_LABELS[s.cameraMode]} (Tab)`}
              aria-label="Open camera picker (Tab)"
              onClick={() => toggleCameraPicker()}
            >
              <IconCamera size={17} />
              <kbd className="hud-tool__key" aria-hidden="true">
                Tab
              </kbd>
            </button>
            <button
              type="button"
              className={`hud-tool ${spineOpen ? 'is-on' : ''}`}
              aria-expanded={spineOpen}
              title="Toggle station spine"
              aria-label="Toggle station stops spine"
              onClick={() => setSpineOpen((v) => !v)}
            >
              <IconRoute size={17} />
              <span className="hud-tool__tag" aria-hidden="true">
                Stops
              </span>
            </button>
            <button
              type="button"
              className={`hud-tool ${!compactHud ? 'is-on' : ''}`}
              aria-pressed={!compactHud}
              title={compactHud ? 'Show full telemetry' : 'Compact HUD'}
              aria-label="Toggle compact HUD"
              onClick={() => setCompactHud((v) => !v)}
            >
              <IconHudToggle size={17} />
              <span className="hud-tool__tag" aria-hidden="true">
                HUD
              </span>
            </button>
            <button type="button" className="hud-tool" title="Photo mode (P)" aria-label="Enter photo mode (P)" onClick={enterPhotoMode}>
              <IconPhoto size={17} />
              <kbd className="hud-tool__key" aria-hidden="true">
                P
              </kbd>
            </button>
            <button type="button" className="hud-tool" title="Pause menu (Esc)" aria-label="Pause game (Esc)" onClick={togglePause}>
              <IconPause size={17} />
              <kbd className="hud-tool__key" aria-hidden="true">
                Esc
              </kbd>
            </button>
          </div>

          <div className="hud-cluster">
            {/* Key-linked calibrated vertical gauges (holdable with pointer or keyboard!) */}
            <div className="hud-vbars" aria-label="Traction and brake controls">
              <div className="vbar">
                <button
                  type="button"
                  className={`vbar__key ${held.up ? 'is-active-green' : ''}`}
                  title="Hold to increase traction / notch up (W or Up Arrow)"
                  aria-label="Hold to notch up power (W)"
                  {...holdProps('leverUp', held.up)}
                >
                  W
                </button>
                <div className="vbar__body" title={`TE/BE Lever: ${leverPct}%`}>
                  <div className="vbar__ticks" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="vbar__track">
                    <div className={`vbar__fill ${s.lever >= 0 ? 'vbar__fill--te' : 'vbar__fill--be'}`} style={{ transform: `scaleY(${teRatio})` }} />
                  </div>
                </div>
                <button
                  type="button"
                  className={`vbar__key ${held.down ? 'is-active-sky' : ''}`}
                  title="Hold to notch down / regenerative brake (S or Down Arrow)"
                  aria-label="Hold to notch down or regen brake (S)"
                  {...holdProps('leverDown', held.down)}
                >
                  S
                </button>
              </div>

              <div className="vbar">
                <span className="vbar__lbl" title={`Brake Pipe pressure: ${s.bp.toFixed(1)} kg/cm²`}>
                  BP
                </span>
                <div className="vbar__body">
                  <div className="vbar__ticks" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="vbar__track">
                    <div className="vbar__fill vbar__fill--bp" style={{ transform: `scaleY(${bpRatio})` }} />
                  </div>
                </div>
                <button
                  type="button"
                  className={`vbar__key ${held.release ? 'is-active-sky' : needsBrakeRelease ? 'is-prompt' : ''}`}
                  title="Hold to release A9 brakes & recharge Brake Pipe (X)"
                  aria-label="Hold to release brakes (X)"
                  {...holdProps('brakeRelease', held.release)}
                >
                  X
                </button>
              </div>

              <div className="vbar">
                <span className={`vbar__lbl ${s.bc > 0.2 ? 'is-red' : ''}`} title={`Brake Cylinder pressure: ${s.bc.toFixed(1)} kg/cm²`}>
                  <IconBrake size={11} /> BC
                </span>
                <div className="vbar__body">
                  <div className="vbar__ticks" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="vbar__track">
                    <div className="vbar__fill vbar__fill--bc" style={{ transform: `scaleY(${bcRatio})` }} />
                  </div>
                </div>
                <button
                  type="button"
                  className={`vbar__key ${held.apply ? 'is-active-red' : ''}`}
                  title="Hold to apply A9 air brake (Space)"
                  aria-label="Hold to apply air brake (Space)"
                  {...holdProps('brakeApply', held.apply)}
                >
                  SPC
                </button>
              </div>
            </div>

            {/* Train + Reverser (F) + Speed + Limit + Camera (C) column */}
            <div className="hud-speed-col">
              <div className="hud-speed-col__top">
                <IconTrain size={17} />
                <div className="hud-reverser-wrap">
                  <button
                    type="button"
                    className="hud-reverser"
                    onClick={cycleDirection}
                    title="Cycle Reverser: Forward / Neutral / Reverse (F)"
                    aria-label={`Reverser ${s.directionLabel} (F)`}
                  >
                    {DIRS.map(([d, l]) => (
                      <span key={l} className={`hud-reverser__seg ${s.direction === d ? 'is-active' : ''}`}>
                        {l}
                      </span>
                    ))}
                  </button>
                  <kbd className="hud-inline-key" aria-hidden="true">
                    F
                  </kbd>
                </div>
              </div>

              <div className={`hud-digital-speed num ${overspeed ? 'is-over' : ''}`}>{Math.round(s.speedKmh)}</div>

              <div className="limit-sign" title={`Current speed limit ${limit} km/h`}>
                <span className="num">{limit}</span>
              </div>

              <button
                type="button"
                className="hud-cam-chip num"
                onClick={toggleCamera}
                title="Cycle camera view (C) · Tab for all cameras"
                aria-label={`Camera ${CAMERA_LABELS[s.cameraMode]}, press C to cycle`}
              >
                <span>{s.nextLimit ? `Next ${s.nextLimit.kmh}` : CAMERA_LABELS[s.cameraMode]}</span>
                <kbd aria-hidden="true">C</kbd>
              </button>
            </div>
          </div>

          {s.cameraPicker && <CameraPicker current={s.cameraMode} />}
        </div>

        <div className="hud-br__dial">
          <SpeedometerDial speedKmh={s.speedKmh} speedLimit={limit} maxKmh={Math.max(locoMax, ROUTE.meta.maxKmh)} overspeed={overspeed} />
        </div>
      </section>
    </div>
  );
}
