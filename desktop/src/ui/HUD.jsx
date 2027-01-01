// Driving HUD modeled after desktop/HUD overhaul.svg.
// Reads the ~10 Hz snapshot; zero backdrop-filter blur; GPU-only transforms.
import { memo, useCallback, useId, useRef } from 'react';
import {
  acknowledgeVcd,
  cycleDirection,
  destination,
  DRONE_MODE_LABELS,
  emergencyBrake,
  enterPhotoMode,
  matchLimitTargetSpeed,
  origin,
  requestPlatformAction,
  setBrakeLever,
  setInputFlag,
  setThrottleLever,
  skipNetworkLeg,
  toggleCabLight,
  toggleCameraPicker,
  toggleHeadlight,
  toggleHud,
  togglePause,
  toggleRouteMap,
  toggleStationMap,
  toggleWipers,
  trips,
} from '../game/state/gameStore.js';
import { JOURNEY, LOCOMOTIVES, ROUTE, TRAIN } from '../game/config/gameConfig.js';
import CameraPicker from './CameraPicker.jsx';
import SpeedometerDial from './SpeedometerDial.jsx';
import RouteSpine from './RouteSpine.jsx';
import NextStationMiniMap from './NextStationMiniMap.jsx';
import {
  IconCabLight,
  IconCamera,
  IconEmergency,
  IconHeadlight,
  IconHorn,
  IconHudToggle,
  IconMapFold,
  IconPause,
  IconPhoto,
  IconPower,
  IconSand,
  IconStationMap,
  IconStopOctagon,
  IconWiper,
} from './HudIcons.jsx';

const CAMERA_LABELS = {
  cab: 'Cab',
  interior: 'Coach',
  door: 'Door',
  rear: 'Last coach',
  chase: 'Chase',
  bird: "Bird's eye",
  drone: 'Drone',
  orbit: 'Orbit',
  trackside: 'Trackside',
};

const DIRS = [
  [1, 'F'],
  [0, 'N'],
  [-1, 'R'],
];

const BRAKE_SHORT = {
  Release: 'BRAKE OFF',
  'Min red.': 'BRAKE MIN',
  Service: 'BRAKING',
  'Full service': 'BRAKE FULL',
  Emergency: 'EMERGENCY',
};

const LIMIT_TAG_LABELS = {
  TSR: 'WORK ZONE',
  LOOP: 'LOOP LINE',
  GHAT: 'GHAT',
  BRDG: 'BRIDGE',
  YARD: 'YARD',
  APPR: 'APPROACH',
  PLAT: 'STATION',
  ZONE: 'LIMIT',
};

function formatClock(sec, forceHours = false) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 || forceHours
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatDistance(m) {
  if (!Number.isFinite(m)) return '—';
  if (Math.abs(m) >= 1000) return `${(m / 1000).toFixed(2)} km`;
  return `${Math.max(0, Math.round(m))} m`;
}

function formatGradeText(g) {
  if (Math.abs(g) < 1 / 600) return 'LEVEL';
  return `${g > 0 ? '▲' : '▼'} 1:${Math.round(1 / Math.abs(g))}`;
}

function formatSignalPlate(sig) {
  if (!sig?.name) return 'SIG';
  if (sig.kind === 'auto') {
    const km = sig.name.replace(/^Automatic\s+/i, '').replace(/\s*km$/i, '');
    return `A-${km}`.slice(0, 7);
  }
  const code = sig.name.split('·')[1]?.trim() ?? '';
  const prefix = { home: 'H', distant: 'D', starter: 'S' }[sig.kind] ?? 'SIG';
  return `${prefix}-${code}`.replace(/-$/, '').slice(0, 7);
}

function formatBrakeBadge(label, isEmergency) {
  if (isEmergency) return 'EMERGENCY';
  return BRAKE_SHORT[label] ?? (String(label ?? '').trim().toUpperCase() || 'BRAKE');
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

const heldByPointer = new Set();
const holdHandlersCache = Object.create(null);

function getHoldProps(flag) {
  if (!holdHandlersCache[flag]) {
    holdHandlersCache[flag] = {
      onPointerDown: (e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        heldByPointer.add(flag);
        setInputFlag(flag, true);
      },
      onPointerUp: () => {
        heldByPointer.delete(flag);
        setInputFlag(flag, false);
      },
      onPointerCancel: () => {
        heldByPointer.delete(flag);
        setInputFlag(flag, false);
      },
      onLostPointerCapture: () => {
        if (!heldByPointer.delete(flag)) return;
        setInputFlag(flag, false);
      },
    };
  }
  return holdHandlersCache[flag];
}

const sameSignalArt = (a, b) => a.aspect === b.aspect && a.diverging === b.diverging;

/** Minimalist flat 4-aspect hooded signal head matching HUD overhaul.svg. */
const FlatSignalHead = memo(function FlatSignalHead({ aspect, diverging }) {
  const sid = useId().replace(/:/g, '');
  const litTop = aspect === 'yy';
  const litGreen = aspect === 'green';
  const litYellow = aspect === 'yellow' || aspect === 'yy';
  const litRed = aspect === 'red';

  const lens = (cy, isOn, tone) => {
    const offFill = tone === 'g' ? '#11241B' : tone === 'r' ? '#261414' : '#262214';
    const offStroke = tone === 'g' ? '#1E3D2E' : tone === 'r' ? '#3F2020' : '#3F3820';
    const onFill = tone === 'g' ? '#22C55E' : tone === 'r' ? '#EF4444' : '#F59E0B';
    const onStroke = tone === 'g' ? '#86EFAC' : tone === 'r' ? '#FCA5A5' : '#FDE68A';
    const haloId = `${sid}-${tone}-glow`;
    return (
      <g key={`${tone}-${cy}`}>
        {isOn && <circle cx="34" cy={cy} r="15" fill={`url(#${haloId})`} />}
        <circle cx="34" cy={cy} r="7.5" fill={isOn ? onFill : offFill} stroke={isOn ? onStroke : offStroke} strokeWidth="1" />
      </g>
    );
  };

  return (
    <svg className="hud-signal__svg" viewBox="0 0 82 108" aria-hidden="true">
      <defs>
        <radialGradient id={`${sid}-r-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FF6B6B" stopOpacity="1" />
          <stop offset="45%" stopColor="#EF4444" stopOpacity="0.82" />
          <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${sid}-y-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FEF08A" stopOpacity="1" />
          <stop offset="45%" stopColor="#F59E0B" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${sid}-g-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#86EFAC" stopOpacity="1" />
          <stop offset="45%" stopColor="#22C55E" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#22C55E" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* 45° route indicator feather (lit when diverging onto loop line) */}
      <g opacity={diverging ? 0.95 : 0.28}>
        <line x1="47" y1="20" x2="68" y2="9" stroke={diverging ? '#FDE047' : '#475569'} strokeWidth="6" strokeLinecap="round" />
        <circle cx="52" cy="17.5" r="2" fill={diverging ? '#FFFBEB' : '#CBD5E1'} />
        <circle cx="59" cy="14" r="2" fill={diverging ? '#FFFBEB' : '#CBD5E1'} />
        <circle cx="66" cy="10.5" r="2" fill={diverging ? '#FFFBEB' : '#CBD5E1'} />
      </g>

      <rect x="17" y="10" width="34" height="96" rx="17" fill="#07090F" stroke="#334155" strokeWidth="1.5" />
      {lens(28, litTop, 'y')}
      {lens(48, litGreen, 'g')}
      {lens(68, litYellow, 'y')}
      {lens(88, litRed, 'r')}
    </svg>
  );
}, sameSignalArt);

function SignalCard({ sig, nextStopId, nextStopPlatform, nextLimit }) {
  const pf = sig ? (sig.assignedPlatform ?? (sig.stationId && nextStopId === sig.stationId ? nextStopPlatform : null)) : null;
  const lineLabel = sig?.routeIndicator === 'diverge' ? 'LOOP' : 'MAIN';
  const routeTone = sig?.held && sig?.aspect === 'red' ? 'is-held' : sig?.routeIndicator === 'diverge' ? 'is-loop' : 'is-main';
  const routeText = sig?.held && sig?.aspect === 'red' ? (pf ? `PF ${pf} · HOLD` : 'HELD') : pf ? `PF ${pf} · ${lineLabel}` : lineLabel;
  const sigAria = sig ? `Next signal ${sig.name}, ${sig.aspect}, ${formatDistance(sig.distance)}, ${routeText}` : 'No signal within 2.5 km';
  const limitUrgency = nextLimit ? (nextLimit.urgency === 'brake' || nextLimit.urgency === 'caution' ? nextLimit.urgency : 'info') : 'empty';
  const limitTagLabel = nextLimit ? (LIMIT_TAG_LABELS[nextLimit.tag] ?? nextLimit.tag ?? 'LIMIT') : 'NONE';
  const limitAria = nextLimit
    ? `Next speed limit ${Math.round(nextLimit.kmh)} km/h in ${formatDistance(nextLimit.distance)}, ${limitTagLabel}`
    : 'No lower speed limit within 2 km';

  return (
    <div
      className={`hud-signal ${sig ? `hud-signal--${sig.aspect}` : 'hud-signal--empty'} ${limitUrgency === 'brake' || limitUrgency === 'caution' ? `is-limit-${limitUrgency}` : ''}`}
      aria-label={`${sigAria}. ${limitAria}`}
    >
      <div className="hud-signal__col">
        <span className="hud-panel-head">SIGNAL</span>
        <FlatSignalHead aspect={sig ? sig.aspect : 'green'} diverging={!!sig && sig.routeIndicator === 'diverge'} />
        <div className="hud-signal__meta">
          <span className="hud-signal__code num" title={sig?.name || 'No signal within 2.5 km'}>
            {sig ? formatSignalPlate(sig) : 'CLEAR'}
          </span>
          <span className="hud-signal__dist num">{sig ? formatDistance(sig.distance) : '—'}</span>
          <span className={`hud-signal__route num ${sig ? routeTone : ''}`} title="Assigned platform and line indicator">
            {sig ? routeText : 'MAIN'}
          </span>
        </div>
      </div>
      <span className="hud-signal__sep" aria-hidden="true" />
      <UpcomingLimitPanel nextLimit={nextLimit} />
    </div>
  );
}

const UpcomingLimitPanel = memo(function UpcomingLimitPanel({ nextLimit }) {
  if (!nextLimit) {
    return (
      <div className="hud-limit hud-limit--empty">
        <span className="hud-panel-head">NEXT LIMIT</span>
        <div className="hud-limit__visual">
          <svg className="hud-limit__svg" viewBox="0 0 82 78" aria-hidden="true">
            <polygon points="41,7 7,69 75,69" className="hud-limit__tri hud-limit__tri--empty" strokeLinejoin="round" />
            <text x="41" y="51" textAnchor="middle" dominantBaseline="central" className="hud-limit__val hud-limit__val--empty num">
              —
            </text>
          </svg>
        </div>
        <div className="hud-limit__meta">
          <div className="hud-limit__track" aria-hidden="true">
            <div className="hud-limit__fill" style={{ transform: 'scaleX(0)' }} />
          </div>
          <span className="hud-limit__dist num">—</span>
          <span className="hud-limit__tag">NONE</span>
        </div>
      </div>
    );
  }

  const urgency = nextLimit.urgency === 'brake' || nextLimit.urgency === 'caution' ? nextLimit.urgency : 'info';
  const ratio = Number.isFinite(nextLimit.fillRatio) ? Math.max(0.04, Math.min(1, nextLimit.fillRatio)) : 0.04;
  const tag = LIMIT_TAG_LABELS[nextLimit.tag] ?? nextLimit.tag ?? 'LIMIT';
  const kmhText = Math.round(nextLimit.kmh);
  const valSize = kmhText >= 100 ? 19 : 23;

  return (
    <div className={`hud-limit hud-limit--${urgency}`} title={nextLimit.reason || undefined}>
      <span className="hud-panel-head">NEXT LIMIT</span>
      <div className="hud-limit__visual">
        <svg className="hud-limit__svg" viewBox="0 0 82 78" aria-hidden="true">
          <polygon points="41,7 7,69 75,69" className="hud-limit__tri" strokeLinejoin="round" />
          <text x="41" y="45" textAnchor="middle" dominantBaseline="central" className="hud-limit__val num" fontSize={valSize}>
            {kmhText}
          </text>
          <text x="41" y="61" textAnchor="middle" dominantBaseline="central" className="hud-limit__unit">
            km/h
          </text>
        </svg>
      </div>
      <div className="hud-limit__meta">
        <div className="hud-limit__track" aria-hidden="true">
          <div className="hud-limit__fill" style={{ transform: `scaleX(${ratio.toFixed(3)})` }} />
        </div>
        <span className="hud-limit__dist num">in {formatDistance(nextLimit.distance)}</span>
        <span className="hud-limit__tag">{tag}</span>
      </div>
    </div>
  );
});

/** Slim single-line Kavach ATP pill matching #bottom-left-kavach in the SVG draft. */
function KavachPill({ k, speed }) {
  const permitted = Number.isFinite(k.permitted) ? Math.floor(k.permitted) : null;
  const isDanger = k.state === 'service' || k.state === 'full' || k.state === 'emergency' || k.state === 'trip';
  const isWarn = !isDanger && (k.state === 'warning' || speed > (k.permitted ?? Infinity));
  const tone = isDanger ? 'red' : isWarn ? 'amber' : 'green';
  const t = k.target;
  const fillRatio = t ? Math.min(1, Math.max(0.04, 1 - t.distance / 2000)) : 0;
  const targetLabel = t ? `${t.label === 'EoA' ? 'STOP' : `${Math.round(t.kmh)} km/h`} · ${formatDistance(t.distance)}` : 'CLEAR';
  const modeLabel = k.state === 'trip' ? 'TRIP' : isDanger ? 'BRAKE' : isWarn ? 'WARN' : 'OK';

  return (
    <div className={`hud-kavach hud-kavach--${tone}`} aria-label={`Kavach ${modeLabel}, max speed ${permitted ?? '—'} km/h, ${targetLabel}`}>
      <span className="hud-kavach__dot" aria-hidden="true" />
      <span className="hud-kavach__tag">KAVACH · {modeLabel}</span>
      <div className="hud-kavach__track" aria-hidden="true">
        <div className="hud-kavach__fill" style={{ transform: `scaleX(${fillRatio})` }} />
      </div>
      <span className="hud-kavach__target num">{targetLabel}</span>
      <span className="hud-kavach__lim num">MAX {permitted ?? '—'}</span>
    </div>
  );
}

/** 5 + 5 action button grid matching #bottom-right-actions. */
const HudActionGrid = memo(function HudActionGrid({
  headlight,
  cabLight,
  wipers,
  horn,
  sanding,
  emergency,
  cameraPicker,
  cameraMode,
  routeMapOpen,
  stationMapOpen,
}) {
  return (
    <div className="hud-actions" role="toolbar" aria-label="Cab quick controls">
      <div className="hud-actions__row">
        <button
          type="button"
          className={`hud-act ${headlight ? 'is-on' : ''}`}
          aria-pressed={headlight}
          title="Headlight (L)"
          aria-label="Toggle headlight (L)"
          onClick={toggleHeadlight}
        >
          <IconHeadlight size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            L
          </kbd>
        </button>
        <button
          type="button"
          className={`hud-act ${cabLight ? 'is-on' : ''}`}
          aria-pressed={cabLight}
          title="Cab ceiling light (K)"
          aria-label="Toggle cab light (K)"
          onClick={toggleCabLight}
        >
          <IconCabLight size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            K
          </kbd>
        </button>
        <button
          type="button"
          className={`hud-act ${horn ? 'is-active' : ''}`}
          title="Sound horn (Hold H)"
          aria-label="Hold to sound horn (H)"
          {...getHoldProps('horn')}
        >
          <IconHorn size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            H
          </kbd>
        </button>
        <button
          type="button"
          className={`hud-act ${sanding ? 'is-on' : ''}`}
          title="Sander (Hold B)"
          aria-label="Hold to apply sand (B)"
          {...getHoldProps('sand')}
        >
          <IconSand size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            B
          </kbd>
        </button>
        <button
          type="button"
          className={`hud-act hud-act--danger ${emergency ? 'is-active' : ''}`}
          title="Emergency brake (E)"
          aria-label="Emergency brake (E)"
          onClick={emergencyBrake}
        >
          <IconEmergency size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            E
          </kbd>
        </button>
      </div>

      <div className="hud-actions__row">
        <button
          type="button"
          className={`hud-act ${wipers ? 'is-on' : ''}`}
          aria-pressed={wipers}
          title="Wipers (I)"
          aria-label="Toggle wipers (I)"
          onClick={toggleWipers}
        >
          <IconWiper size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            I
          </kbd>
        </button>
        <button
          type="button"
          className={`hud-act ${cameraPicker ? 'is-on' : ''}`}
          aria-expanded={cameraPicker}
          title={`Cameras: ${CAMERA_LABELS[cameraMode]} (Tab / 1–9 / C)`}
          aria-label="Open camera picker (Tab)"
          onClick={() => toggleCameraPicker()}
        >
          <IconCamera size={20} />
          <kbd className="hud-act__key hud-act__key--wide" aria-hidden="true">
            TAB
          </kbd>
        </button>
        <button
          type="button"
          className={`hud-act ${routeMapOpen ? 'is-on' : ''}`}
          aria-expanded={routeMapOpen}
          title="Route map & stops (M)"
          aria-label="Toggle route map (M)"
          onClick={() => toggleRouteMap()}
        >
          <IconMapFold size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            M
          </kbd>
        </button>
        <button
          type="button"
          className={`hud-act ${stationMapOpen ? 'is-on' : ''}`}
          aria-expanded={stationMapOpen}
          title="Next station chase map (T)"
          aria-label="Toggle next station map (T)"
          onClick={() => toggleStationMap()}
        >
          <IconStationMap size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            T
          </kbd>
        </button>
        <button
          type="button"
          className="hud-act"
          title="Photo mode (P)"
          aria-label="Enter photo mode (P)"
          onClick={enterPhotoMode}
        >
          <IconPhoto size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            P
          </kbd>
        </button>
      </div>
    </div>
  );
});

/** Interactive slim vertical bar gauge supporting pointer drag without cluttering keycaps. */
function VerticalGauge({ ratio, tone, title, ariaLabel, onSet, icon }) {
  const trackRef = useRef(null);

  const applyPointer = (e) => {
    const el = trackRef.current;
    if (!el || !onSet) return;
    const rect = el.getBoundingClientRect();
    const y = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / Math.max(1, rect.height)));
    onSet(y);
  };

  return (
    <div
      className="vgauge"
      title={title}
      onPointerDown={(e) => {
        if (!onSet) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        applyPointer(e);
      }}
      onPointerMove={(e) => {
        if (onSet && e.buttons === 1) applyPointer(e);
      }}
    >
      <div className="vgauge__body">
        <div className="vgauge__ticks" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div ref={trackRef} className="vgauge__track" aria-label={ariaLabel} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
          <div className={`vgauge__fill vgauge__fill--${tone}`} style={{ transform: `scaleY(${Math.max(0, Math.min(1, ratio))})` }} />
        </div>
      </div>
      <span className={`vgauge__icon vgauge__icon--${tone}`} aria-hidden="true">
        {icon}
      </span>
    </div>
  );
}

/** Tilting Vande Bharat terrain incline widget with exact numeric traction & slip readouts. */
const InclineWidget = memo(function InclineWidget({ grade, teKN = 0, slipPct = 0, slipping = false, sanding = false }) {
  const tiltDeg = Math.max(-14, Math.min(14, -Math.atan(grade) * (180 / Math.PI) * 11));
  const tone = Math.abs(grade) < 1 / 600 ? 'is-level' : grade > 0 ? 'is-up' : 'is-down';
  const railColor = slipping ? '#f87171' : sanding ? '#fbbf24' : '#94A3B8';
  const teRounded = Math.round(teKN);
  const teClass = teRounded > 0 ? 'is-traction' : teRounded < 0 ? 'is-regen' : 'is-coast';
  const slipClass = slipping || slipPct > 0.05 ? 'is-slip' : sanding ? 'is-sand' : 'is-coast';

  return (
    <div
      className={`hud-incline ${tone} ${slipping ? 'is-slipping' : ''}`}
      aria-label={`Track grade ${formatGradeText(grade)}, traction ${teRounded} kN, slip ${slipPct.toFixed(1)}%`}
    >
      <span className="hud-incline__label num">{formatGradeText(grade)}</span>
      <svg className="hud-incline__svg" viewBox="0 0 98 32" aria-hidden="true">
        <g transform={`rotate(${tiltDeg.toFixed(1)} 49 19)`}>
          <line x1="12" y1="23.5" x2="86" y2="23.5" stroke={railColor} strokeWidth={slipping ? '2.2' : '1.6'} strokeLinecap="round" />
          <path d="M 18 10 L 66 10 C 74 10 80 14 82 19 L 82 21 L 18 21 Z" fill="#F8FAFC" />
          <path d="M 65 12 L 74 12 C 76.5 13.5 78 15 79 16.8 L 65 16.8 Z" fill="#0B0F17" />
          <rect x="22" y="12.2" width="8" height="3.8" rx="0.8" fill="#0B0F17" />
          <rect x="33" y="12.2" width="8" height="3.8" rx="0.8" fill="#0B0F17" />
          <rect x="44" y="12.2" width="8" height="3.8" rx="0.8" fill="#0B0F17" />
          <rect x="55" y="12.2" width="7" height="3.8" rx="0.8" fill="#0B0F17" />
          <line x1="18" y1="19.2" x2="80" y2="19.2" stroke="#F97316" strokeWidth="1.4" />
        </g>
      </svg>
      <div className="hud-incline__metrics num">
        <span className={`hud-incline__metric ${teClass}`} title="Tractive effort (kN)">
          <span className="hud-incline__unit">T</span> {teRounded}kN
        </span>
        <span className={`hud-incline__metric ${slipClass}`} title="Wheel slip (%)">
          <span className="hud-incline__unit">S</span> {slipPct.toFixed(1)}%
        </span>
      </div>
    </div>
  );
});

const DroneControlsPill = memo(function DroneControlsPill({ flyMode }) {
  return (
    <div className="hud-controls-pill" aria-label="Drone keyboard shortcuts">
      {flyMode ? (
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
            <kbd>G</kbd> Mode
          </span>
          <span>
            <kbd>T</kbd> Look
          </span>
          <span>
            <kbd>C</kbd> View
          </span>
        </>
      )}
    </div>
  );
});

export default function HUD({ s }) {
  const remaining = s.remaining;
  const overshoot = remaining < 0;
  const locoCfg = LOCOMOTIVES[s.settings.locomotive];
  const locoMax = locoCfg?.physics?.locoMaxKmh ?? TRAIN.locoMaxKmh;
  const limit = Number.isFinite(s.speedLimit) ? s.speedLimit : TRAIN.sectionalSpeedKmh;
  const overspeed = s.speedKmh > limit + 1;
  const tooLate = s.stoppingHud && s.speedKmh > 5 && remaining > 0 && s.stoppingDistance > remaining && s.dwell === null;
  const next = s.nextStop;
  const late = next?.scheduled ? s.elapsed - next.scheduled : 0;
  const hintMsg = s.toast || incidentHint(s.incident) || s.hint;

  const bcMax = locoCfg?.physics?.bcServiceMax ?? 3.8;
  const bcRatio = Math.max(0, Math.min(1, s.bc / bcMax));
  const teRatio = s.targetSpeedMode
    ? Math.max(0, Math.min(1, (s.targetSpeedKmh ?? 0) / Math.max(1, locoMax)))
    : Math.max(0, Math.min(1, Math.abs(s.lever)));
  const teTone = s.targetSpeedMode ? 'cyan' : s.lever < 0 ? 'cyan' : 'green';
  const teForce = Math.round(Math.abs(s.teKN));
  const brakeTone = s.emergency ? 'is-emergency' : s.brakeHandle > 0.04 ? 'is-applied' : 'is-released';
  const id = s.trainIdentity ?? { trainNumber: '12418', locoNumber: '30201', serviceName: ROUTE.meta.shortName, routeCode: `${origin.code}-${destination.code}` };

  const netTrip = ROUTE.meta?.network && trips.trip?.legs?.[trips.trip.index]?.id === ROUTE.id ? trips.trip : null;
  const hubShort = (code) => netTrip?.hubNames?.[code] ?? ROUTE.stations?.find((st) => st.code === code)?.name ?? code;
  const nextDriveIdx = netTrip ? netTrip.legs.findIndex((l, i) => i > netTrip.index && (!netTrip.highlights || l.highlight)) : -1;
  const nextDriveLeg = nextDriveIdx >= 0 ? netTrip.legs[nextDriveIdx] : null;
  const netTitle = netTrip
    ? netTrip.name || (netTrip.stops?.length ? netTrip.stops.map(hubShort).join(' → ') : `${hubShort(netTrip.from)} → ${hubShort(netTrip.to)}`)
    : null;

  const handleThrottleDrag = useCallback(
    (ratio) => {
      if (!s.targetSpeedMode) setThrottleLever(ratio);
    },
    [s.targetSpeedMode],
  );
  const handleBrakeDrag = useCallback((ratio) => setBrakeLever(ratio), []);

  const stopBadgeText =
    s.dwell !== null
      ? `DWELL ${Math.ceil(s.dwell)} s`
      : overshoot
        ? `PAST ${formatDistance(-remaining)}`
        : `STOP ${formatDistance(remaining)}`;

  const rightScheduleMetric =
    s.stoppingHud && s.speedKmh > 1 ? `BRAKE ${formatDistance(s.stoppingDistance)}` : s.dwell !== null ? 'AT PF' : next?.scheduled ? '' : formatDistance(remaining);

  const hasLamps = s.vcdOn || s.adhesionOn || s.incident?.acp;

  return (
    <div className={`hud ${s.hudHidden ? 'is-hidden' : ''}`} aria-live="off">
      {/* Top-right System Buttons (always accessible so HUD can be restored) */}
      <div className="hud-tr-system">
        <button
          type="button"
          className={`hud-sys-btn ${s.hudHidden ? 'is-on' : ''}`}
          aria-pressed={s.hudHidden}
          title={s.hudHidden ? 'Show HUD (U)' : 'Hide HUD (U)'}
          aria-label={s.hudHidden ? 'Show HUD (U)' : 'Hide HUD (U)'}
          onClick={() => toggleHud()}
        >
          <IconHudToggle size={20} />
          <kbd className="hud-act__key" aria-hidden="true">
            U
          </kbd>
        </button>
        <button
          type="button"
          className="hud-sys-btn"
          title="Pause menu (Esc)"
          aria-label="Pause game (Esc)"
          onClick={togglePause}
        >
          <IconPause size={20} />
          <kbd className="hud-act__key hud-act__key--wide" aria-hidden="true">
            ESC
          </kbd>
        </button>
      </div>

      {/* Top conditional toast / alerts (kept visible for emergency when HUD hidden) */}
      {(!s.hudHidden || s.emergency) && (
        <div className="hud-top">
          <div className="hud-alerts">
            {s.emergency && <span className="hud-alert hud-alert--red">EMERGENCY BRAKE · Hold X to release</span>}
            {!s.hudHidden && s.tractionCut && !s.emergency && <span className="hud-alert hud-alert--amber">TRACTION CUT · Hold X until BP reaches 4.8</span>}
            {!s.hudHidden && overspeed && <span className="hud-alert hud-alert--red">OVERSPEED · Limit {limit} km/h</span>}
            {!s.hudHidden && tooLate && <span className="hud-alert hud-alert--amber">BRAKE NOW · Stop needs {formatDistance(s.stoppingDistance)}</span>}
          </div>
          {!s.hudHidden && s.incident?.cautionOrder && (
            <div className="caution-order">
              <strong>CAUTION ORDER</strong> · km {(s.incident.cautionOrder.from / 1000).toFixed(2)}–{(s.incident.cautionOrder.to / 1000).toFixed(2)} ·{' '}
              <strong>{s.incident.cautionOrder.kmh} km/h</strong>
            </div>
          )}
          {!s.hudHidden && hintMsg && (
            <div className={`hud-toast ${s.emergency ? 'is-danger' : ''}`}>
              <span className="hud-toast__bar" aria-hidden="true" />
              <span className="hud-toast__text">{hintMsg}</span>
            </div>
          )}
        </div>
      )}

      {!s.hudHidden && (
        <>
          {/* Route Map Drawer (M) */}
          {s.routeMapOpen && (
            <aside className="hud-drawer hud-drawer--route" aria-label="Route map and stops">
              <div className="hud-drawer__bar">
                <strong>
                  {netTrip && netTrip.legs.length > 1 ? `Leg ${netTrip.index + 1}/${netTrip.legs.length} · ${ROUTE.meta.shortName}` : `${id.trainNumber} · ${ROUTE.meta.shortName}`}
                </strong>
                <button type="button" className="hud-drawer__close" onClick={() => toggleRouteMap(false)} aria-label="Close route map">
                  ×
                </button>
              </div>
              <RouteSpine
                route={ROUTE}
                activeStopIndex={s.stopIndex}
                trainDistanceM={JOURNEY.startDistance + s.progress * (JOURNEY.stopMarker - JOURNEY.startDistance)}
                accent={ROUTE.meta.accent ?? '#f59e0b'}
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
                      const status =
                        idx < netTrip.index ? (netTrip.done?.[idx] === 'skipped' ? 'skipped' : 'done') : idx === netTrip.index ? 'current' : 'upcoming';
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
                    <button
                      type="button"
                      className="hud-trip-chain__next"
                      onClick={skipNetworkLeg}
                      title="Ride current leg as passenger and load the next connecting leg"
                    >
                      Skip to Leg {nextDriveIdx + 1} ({nextDriveLeg.from} → {nextDriveLeg.to}) ▶
                    </button>
                  )}
                </div>
              )}
            </aside>
          )}

          {/* Next Station Approach Map Drawer (T) */}
          {s.stationMapOpen && (
            <aside className="hud-drawer hud-drawer--station" style={{ '--service-accent': ROUTE.meta.accent ?? '#f59e0b' }} aria-label="Next station approach map">
              <div className="hud-drawer__bar">
                <strong>Next Station · {next?.final ? destination.name : next?.name ?? destination.name}</strong>
                <button type="button" className="hud-drawer__close" onClick={() => toggleStationMap(false)} aria-label="Close next station map">
                  ×
                </button>
              </div>
              <div className="hud-station-map__body">
                <NextStationMiniMap remaining={remaining} />
                <div className="hud-station-map__meta num">
                  <span>{s.nextStopPlatform ? `Platform ${s.nextStopPlatform}` : 'Platform unassigned'}</span>
                  <span>{s.signal?.routeIndicator === 'diverge' ? 'LOOP LINE' : 'MAIN LINE'}</span>
                  <span>{s.signal ? `SIG ${formatDistance(s.signal.distance)}` : 'END OF LINE'}</span>
                </div>
              </div>
            </aside>
          )}

          {/* Bottom-Left: Kavach pill + Stop card + Signal card */}
          <section className="hud-bl-wrap" aria-label="Service and signal status">
            {hasLamps && (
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

            {s.kavachOn && <KavachPill k={s.kavach} speed={s.speedKmh} />}

            <div className="hud-bl-cards">
              {/* Stop & Service Identity Card */}
              <div className="hud-stop">
                <div className="hud-stop__service">{id.serviceName}</div>
                <div className="hud-stop__ids num">
                  <span>{id.trainNumber}</span>
                  <strong>{id.locoNumber}</strong>
                  <span>{netTrip && netTrip.legs.length > 1 ? `L${netTrip.index + 1}/${netTrip.legs.length} · ${id.routeCode}` : id.routeCode}</span>
                </div>
                <div className="hud-stop__divider" />
                <div className="hud-stop__label-row">
                  <span>{s.dwell !== null ? 'Standing at' : 'Next stop'}</span>
                  <span className={`hud-stop__badge num ${overspeed || overshoot ? 'is-warn' : ''}`}>{stopBadgeText}</span>
                </div>
                <div className="hud-stop__station">{next?.final ? destination.name : next?.name ?? destination.name}</div>
                <div className="hud-stop__time-row num">
                  <div className="hud-stop__sched">
                    {next?.scheduled && s.journeyState !== 'ready' ? (
                      <>
                        <span className="hud-stop__due">{formatClock(next.scheduled)}</span>
                        {late > 30 && <span className="hud-stop__late">(+{formatClock(late)})</span>}
                      </>
                    ) : (
                      <span className="hud-stop__due-dim">{s.journeyState === 'ready' ? 'Ready' : `${origin.code} → ${destination.code}`}</span>
                    )}
                  </div>
                  <span className="hud-stop__dist" title={s.stoppingHud && s.speedKmh > 1 ? 'Estimated full-service stopping distance' : 'Distance to stop'}>
                    {rightScheduleMetric}
                  </span>
                </div>
                <div className="hud-stop__foot">
                  {s.nextStopPlatform ? (
                    <span className="hud-stop__pf">Platform {s.nextStopPlatform}</span>
                  ) : s.canRequestPlatform ? (
                    <button
                      type="button"
                      className="hud-pf-req-btn"
                      onClick={() => requestPlatformAction()}
                      title="Request platform clearance from Control (Q)"
                    >
                      Request PF <kbd>Q</kbd>
                    </button>
                  ) : (
                    <span className="hud-stop__pf hud-stop__pf--muted">{s.banker ?? `${origin.code} → ${destination.code}`}</span>
                  )}
                  <span className={`hud-stop__brake num ${brakeTone}`}>{formatBrakeBadge(s.brakeLabel, s.emergency)}</span>
                </div>
              </div>

              {/* Merged Signal & Upcoming Speed Limit Card */}
              <SignalCard sig={s.signal} nextStopId={next?.stationId} nextStopPlatform={s.nextStopPlatform} nextLimit={s.nextLimit} />
            </div>
          </section>

          {/* Bottom-Center: Clock pill + optional Drone pill / FPS */}
          <div className="hud-bc">
            {s.drone && (
              <div className="hud-drone-pill num">
                <strong>DRONE · {DRONE_MODE_LABELS[s.drone.mode]}</strong>
                <span>
                  ↑ {Math.round(s.drone.height)} m · ↔ {formatDistance(s.drone.distance)}
                </span>
              </div>
            )}
            {s.drone && <DroneControlsPill flyMode={s.drone?.mode === 'fly'} />}
            <div className="hud-clock-pill num">
              <span>{formatClock(s.elapsed, true)}</span>
              {s.settings.showFps && <span className="hud-clock-pill__fps">{s.fps} FPS</span>}
            </div>
          </div>

          {/* Bottom-Right: Action Grid + Telemetry Strip + 2-Bar Controls/Incline + Oversized Dial */}
          <section className="hud-br-wrap" aria-label="Driving controls and speedometer">
            <div className="hud-br-stack">
              <HudActionGrid
                headlight={s.headlight}
                cabLight={s.cabLight}
                wipers={s.wipers}
                horn={s.horn}
                sanding={s.sanding}
                emergency={s.emergency}
                cameraPicker={s.cameraPicker}
                cameraMode={s.cameraMode}
                routeMapOpen={s.routeMapOpen}
                stationMapOpen={s.stationMapOpen}
              />

              {/* Reverser + kN + BP + BC slim strip */}
              <div className="hud-telem num">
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
                <span className="hud-telem__sep" aria-hidden="true" />
                <span className={`hud-telem__kn ${s.lever > 0 ? 'is-te' : s.lever < 0 ? 'is-be' : ''}`}>{teForce}kN</span>
                <span className="hud-telem__bp">BP {s.bp.toFixed(1)}</span>
                <span className={`hud-telem__bc ${s.bc > 0.2 ? 'is-hot' : ''}`}>BC {s.bc.toFixed(1)}</span>
              </div>

              {/* 2 Vertical Gauges + Terrain Incline + Digital Speed + Limit Sign */}
              <div className="hud-controls">
                <div className="hud-vgauges">
                  <VerticalGauge
                    ratio={teRatio}
                    tone={teTone}
                    title={s.targetSpeedMode ? `Target speed: ${Math.round(s.targetSpeedKmh ?? 0)} km/h (W/S)` : `TE/BE lever: ${Math.round(s.lever * 100)}% (W/S or drag)`}
                    ariaLabel="Traction effort"
                    onSet={s.targetSpeedMode ? null : handleThrottleDrag}
                    icon={<IconPower size={14} />}
                  />
                  <VerticalGauge
                    ratio={bcRatio}
                    tone="red"
                    title={`Brake cylinder: ${s.bc.toFixed(1)} kg/cm² (Space/X or drag)`}
                    ariaLabel="Brake cylinder pressure"
                    onSet={handleBrakeDrag}
                    icon={<IconStopOctagon size={14} />}
                  />
                </div>

                <span className="hud-controls__divider" aria-hidden="true" />

                <div className="hud-controls__right">
                  <InclineWidget
                    grade={s.grade ?? 0}
                    teKN={s.teKN ?? 0}
                    slipPct={s.slipPct ?? 0}
                    slipping={!!s.slipping}
                    sanding={!!s.sanding}
                  />
                  <div className="hud-controls__hrule" />
                  <div className={`hud-speed-num num ${overspeed ? 'is-over' : ''}`}>{Math.round(s.speedKmh)}</div>
                  <div className="hud-speed-sub num">
                    {s.targetSpeedMode ? `→ ${Math.round(s.targetSpeedKmh ?? 0)}` : s.nextLimit ? `NEXT ${s.nextLimit.kmh}` : 'KM/H'}
                  </div>
                  <button
                    type="button"
                    className="limit-sign limit-sign--btn"
                    onClick={s.targetSpeedMode ? matchLimitTargetSpeed : undefined}
                    title={s.targetSpeedMode ? `Speed limit ${limit} km/h (click to match target speed)` : `Current speed limit ${limit} km/h`}
                    aria-label={`Speed limit ${limit} km/h`}
                  >
                    <span className="num">{limit}</span>
                  </button>
                </div>
              </div>

              {s.cameraPicker && <CameraPicker current={s.cameraMode} />}
            </div>
          </section>

          {/* Edge-cropped oversized radial speedometer dial */}
          <div className="hud-dial-anchor">
            <SpeedometerDial
              speedKmh={s.speedKmh}
              speedLimit={limit}
              nextLimit={s.nextLimit}
              targetSpeedKmh={s.targetSpeedKmh ?? 0}
              targetSpeedMode={!!s.targetSpeedMode}
              maxKmh={Math.max(locoMax, ROUTE.meta.maxKmh)}
              overspeed={overspeed}
            />
          </div>
        </>
      )}
    </div>
  );
}
