// Driving HUD (5.png-inspired layout with linked keyboard/pointer controls,
// high-craft SVG signal lenses, calibrated vertical gauges, and radial dial).
// Reads the ~10 Hz snapshot; zero backdrop-filter blur; GPU-only transforms.
import { memo, useCallback, useId, useMemo, useState } from 'react';
import {
  acknowledgeVcd,
  cycleDirection,
  emergencyBrake,
  enterPhotoMode,
  matchLimitTargetSpeed,
  origin,
  destination,
  requestPlatformAction,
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
  bird: "Bird's eye",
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

function formatPlateCode(sig) {
  if (!sig?.name) return 'SIG';
  if (sig.kind === 'auto') {
    const km = sig.name.replace(/^Automatic\s+/i, '').replace(/\s*km$/i, '');
    return `A ${km}`.slice(0, 6);
  }
  const code = sig.name.split('·')[1]?.trim() ?? '';
  const prefix = { home: 'H', distant: 'D', starter: 'S' }[sig.kind] ?? 'SIG';
  return `${prefix} ${code}`.trim().slice(0, 6);
}

const ASPECT_TEXT = { red: 'Stop', yellow: 'Caution', yy: 'Attention', green: 'Proceed' };

// The mast art depends only on these fields; distance and held are not drawn by it.
const sameSignalArt = (a, b) =>
  a.sig?.aspect === b.sig?.aspect && a.sig?.kind === b.sig?.kind && a.sig?.name === b.sig?.name;

function SignalDistance({ m }) {
  return <span className="hud-signal__dist num">{formatDistance(m)}</span>;
}

/** 3D MACLS Signal Mast art modeled on the detailed hooded signal SVG (zero blur filters).
 *  Memo: redraws only when the aspect, kind or name changes, not on every snapshot. */
const SignalMastArt = memo(function SignalMastArt({ sig }) {
  const sid = useId().replace(/:/g, '');
  const lit = {
    top: sig.aspect === 'yy',
    green: sig.aspect === 'green',
    yellow: sig.aspect === 'yellow' || sig.aspect === 'yy',
    red: sig.aspect === 'red',
  };
  const plate = formatPlateCode(sig);
  const aspects = [
    { id: 'y1', cy: 264, on: lit.top, tone: 'y', label: 'top-yellow' },
    { id: 'g', cy: 316, on: lit.green, tone: 'g', label: 'green' },
    { id: 'y2', cy: 368, on: lit.yellow, tone: 'y', label: 'yellow' },
    { id: 'r', cy: 420, on: lit.red, tone: 'r', label: 'red' },
  ];
  const offFill = { y: `url(#${sid}-yOff)`, g: `url(#${sid}-gOff)`, r: `url(#${sid}-rOff)` };
  const onFill = { y: `url(#${sid}-yOn)`, g: `url(#${sid}-gOn)`, r: `url(#${sid}-rOn)` };
  const beamFill = { y: `url(#${sid}-yBeam)`, g: `url(#${sid}-gBeam)`, r: `url(#${sid}-rBeam)` };
  const haloFill = { y: `url(#${sid}-yHalo)`, g: `url(#${sid}-gHalo)`, r: `url(#${sid}-rHalo)` };
  const hoodGlowFill = { y: `url(#${sid}-hoodY)`, g: `url(#${sid}-hoodG)`, r: `url(#${sid}-hoodR)` };
  const wellFill = { y: '#261704', g: '#041f12', r: '#240508' };
  const lipColor = { y: '#fde68a', g: '#6effb8', r: '#fda4af' };
  const rungs = [228, 254, 280, 306, 332, 358, 384, 410, 436, 462, 488, 514];

  return (
    <svg className="hud-signal__svg" viewBox="304 140 202 404" aria-hidden="true">
      <defs>
        <linearGradient id={`${sid}-mast`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#4A525D" />
          <stop offset="18%" stopColor="#9CA6B2" />
          <stop offset="32%" stopColor="#DDE4EC" />
          <stop offset="48%" stopColor="#8B95A3" />
          <stop offset="76%" stopColor="#414852" />
          <stop offset="92%" stopColor="#292E36" />
          <stop offset="100%" stopColor="#58616D" />
        </linearGradient>
        <linearGradient id={`${sid}-cap`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#D4DCE5" />
          <stop offset="45%" stopColor="#76808C" />
          <stop offset="100%" stopColor="#272C33" />
        </linearGradient>
        <linearGradient id={`${sid}-ladder`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#3E454E" />
          <stop offset="35%" stopColor="#A7B1BD" />
          <stop offset="70%" stopColor="#59626E" />
          <stop offset="100%" stopColor="#262B32" />
        </linearGradient>
        <linearGradient id={`${sid}-hSide`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#3A404A" />
          <stop offset="45%" stopColor="#22262D" />
          <stop offset="100%" stopColor="#121418" />
        </linearGradient>
        <linearGradient id={`${sid}-hTop`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#4B5360" />
          <stop offset="100%" stopColor="#272C34" />
        </linearGradient>
        <linearGradient id={`${sid}-face`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#23272F" />
          <stop offset="35%" stopColor="#15181E" />
          <stop offset="100%" stopColor="#0B0D11" />
        </linearGradient>
        <linearGradient id={`${sid}-rim`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F6F8FA" />
          <stop offset="55%" stopColor="#DCE2E8" />
          <stop offset="100%" stopColor="#B0B8C2" />
        </linearGradient>
        <linearGradient id={`${sid}-plate`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#69727E" />
          <stop offset="100%" stopColor="#2A2F37" />
        </linearGradient>
        <linearGradient id={`${sid}-hoodOut`} x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#636C79" />
          <stop offset="22%" stopColor="#393F49" />
          <stop offset="55%" stopColor="#1E2229" />
          <stop offset="88%" stopColor="#111317" />
          <stop offset="100%" stopColor="#2C313A" />
        </linearGradient>
        <linearGradient id={`${sid}-hoodDark`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1C2026" />
          <stop offset="45%" stopColor="#0C0E12" />
          <stop offset="100%" stopColor="#050608" />
        </linearGradient>
        <linearGradient id={`${sid}-hoodG`} x1="90%" y1="85%" x2="10%" y2="15%">
          <stop offset="0%" stopColor="#2BFF9E" stopOpacity="0.95" />
          <stop offset="38%" stopColor="#0A8A52" stopOpacity="0.88" />
          <stop offset="78%" stopColor="#073120" />
          <stop offset="100%" stopColor="#091210" />
        </linearGradient>
        <linearGradient id={`${sid}-hoodY`} x1="90%" y1="85%" x2="10%" y2="15%">
          <stop offset="0%" stopColor="#FDE047" stopOpacity="0.95" />
          <stop offset="38%" stopColor="#D97706" stopOpacity="0.88" />
          <stop offset="78%" stopColor="#452305" />
          <stop offset="100%" stopColor="#140D05" />
        </linearGradient>
        <linearGradient id={`${sid}-hoodR`} x1="90%" y1="85%" x2="10%" y2="15%">
          <stop offset="0%" stopColor="#FF6B7A" stopOpacity="0.95" />
          <stop offset="38%" stopColor="#B91C1C" stopOpacity="0.88" />
          <stop offset="78%" stopColor="#3F0A0F" />
          <stop offset="100%" stopColor="#140608" />
        </linearGradient>
        <linearGradient id={`${sid}-hoodLip`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#8B96A4" />
          <stop offset="50%" stopColor="#48505C" />
          <stop offset="100%" stopColor="#1E2228" />
        </linearGradient>
        <linearGradient id={`${sid}-bezel`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#555E6B" />
          <stop offset="50%" stopColor="#20242B" />
          <stop offset="100%" stopColor="#3C434E" />
        </linearGradient>

        <radialGradient id={`${sid}-yOff`} cx="42%" cy="38%" r="58%">
          <stop offset="0%" stopColor="#6B4D10" />
          <stop offset="45%" stopColor="#3E2A06" />
          <stop offset="82%" stopColor="#1D1303" />
          <stop offset="100%" stopColor="#0D0801" />
        </radialGradient>
        <radialGradient id={`${sid}-gOff`} cx="42%" cy="38%" r="58%">
          <stop offset="0%" stopColor="#0B4F32" />
          <stop offset="45%" stopColor="#072E1E" />
          <stop offset="82%" stopColor="#04170F" />
          <stop offset="100%" stopColor="#020A06" />
        </radialGradient>
        <radialGradient id={`${sid}-rOff`} cx="42%" cy="38%" r="58%">
          <stop offset="0%" stopColor="#66141A" />
          <stop offset="45%" stopColor="#3B090D" />
          <stop offset="82%" stopColor="#1C0406" />
          <stop offset="100%" stopColor="#0C0203" />
        </radialGradient>

        <radialGradient id={`${sid}-gOn`} cx="48%" cy="48%" r="54%">
          <stop offset="0%" stopColor="#F2FFF8" />
          <stop offset="22%" stopColor="#7BFFBE" />
          <stop offset="52%" stopColor="#00E676" />
          <stop offset="82%" stopColor="#009E54" />
          <stop offset="100%" stopColor="#004D2B" />
        </radialGradient>
        <radialGradient id={`${sid}-yOn`} cx="48%" cy="48%" r="54%">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="22%" stopColor="#FDE68A" />
          <stop offset="54%" stopColor="#F59E0B" />
          <stop offset="84%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#78350F" />
        </radialGradient>
        <radialGradient id={`${sid}-rOn`} cx="48%" cy="48%" r="54%">
          <stop offset="0%" stopColor="#FFF0F2" />
          <stop offset="22%" stopColor="#FF8A95" />
          <stop offset="52%" stopColor="#FF1744" />
          <stop offset="82%" stopColor="#B91C1C" />
          <stop offset="100%" stopColor="#5C0011" />
        </radialGradient>

        <radialGradient id={`${sid}-gHalo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#52FFAC" stopOpacity="0.65" />
          <stop offset="38%" stopColor="#00E676" stopOpacity="0.28" />
          <stop offset="72%" stopColor="#00B862" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#00B862" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${sid}-yHalo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.68" />
          <stop offset="38%" stopColor="#F59E0B" stopOpacity="0.3" />
          <stop offset="72%" stopColor="#D97706" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#D97706" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${sid}-rHalo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FDA4AF" stopOpacity="0.7" />
          <stop offset="38%" stopColor="#EF4444" stopOpacity="0.32" />
          <stop offset="72%" stopColor="#B91C1C" stopOpacity="0.09" />
          <stop offset="100%" stopColor="#B91C1C" stopOpacity="0" />
        </radialGradient>

        <radialGradient id={`${sid}-gBeam`} cx="68%" cy="46%" r="55%">
          <stop offset="0%" stopColor="#3DFF9E" stopOpacity="0.22" />
          <stop offset="55%" stopColor="#00D974" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#00D974" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${sid}-yBeam`} cx="68%" cy="46%" r="55%">
          <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.24" />
          <stop offset="55%" stopColor="#D97706" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#D97706" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${sid}-rBeam`} cx="68%" cy="46%" r="55%">
          <stop offset="0%" stopColor="#FF5263" stopOpacity="0.24" />
          <stop offset="55%" stopColor="#DC2626" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#DC2626" stopOpacity="0" />
        </radialGradient>

        <pattern id={`${sid}-led`} width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="0.9" fill="#FFFFFF" fillOpacity="0.32" />
        </pattern>

        <g id={`${sid}-visor`}>
          <path d="M 4.6 -19.7 L -16.2 -14.5 C -3.5 -13.9 7 -8.1 11 2.3 C 13.3 7.5 14.5 11.6 14.5 14.5 A 20.3 20.3 0 0 0 4.6 -19.7 Z" fill={`url(#${sid}-hoodOut)`} stroke="#111419" strokeWidth="0.7" />
          <path d="M 4.1 -18.7 L -15.6 -13.6 C -7 -12.8 1.2 -9.3 6.4 -2.9" fill="none" stroke="#8C97A6" strokeWidth="1" strokeOpacity="0.48" strokeLinecap="round" />
          <path d="M -16.8 15.1 Q -32.5 10.4 -31.9 2.9 C -31.3 -8.7 -25.5 -14.5 -16.2 -14.5 C -3.5 -13.9 7 -8.1 11 2.3 C 13.3 7.5 14.5 11.6 14.5 14.5" fill="none" stroke={`url(#${sid}-hoodLip)`} strokeWidth="1.6" strokeLinecap="round" />
        </g>
        <g id={`${sid}-fresnel`}>
          <circle cx="0" cy="0" r="13.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.11" strokeWidth="0.7" />
          <circle cx="0" cy="0" r="10" fill="none" stroke="#FFFFFF" strokeOpacity="0.13" strokeWidth="0.7" />
          <circle cx="0" cy="0" r="6.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.15" strokeWidth="0.7" />
          <circle cx="0" cy="0" r="3.2" fill="none" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="0.6" />
          <path d="M -10.5 -7.5 A 13 13 0 0 1 4.6 -11.6" fill="none" stroke="#FFFFFF" strokeOpacity="0.34" strokeWidth="1.6" strokeLinecap="round" />
          <ellipse cx="-6.4" cy="-7" rx="2.8" ry="1.3" transform="rotate(-32 -6.4 -7)" fill="#FFFFFF" fillOpacity="0.3" />
        </g>
      </defs>

      {/* Right-side access ladder */}
      <g>
        <polygon points="451,266 464,263 464,272 451,275" fill="#3E454F" stroke="#1E2228" strokeWidth="0.9" />
        <polygon points="451,446 464,443 464,452 451,455" fill="#3E454F" stroke="#1E2228" strokeWidth="0.9" />
        <rect x="490" y="214" width="5.5" height="328" rx="2.2" fill={`url(#${sid}-ladder)`} />
        <g strokeLinecap="round">
          <g stroke="#181C22" strokeWidth="4.4">
            {rungs.map((ry) => (
              <line key={`rk-${ry}`} x1="465" y1={ry} x2="492" y2={ry - 7} />
            ))}
          </g>
          <g stroke="#9DA7B4" strokeWidth="2.2">
            {rungs.map((ry) => (
              <line key={`rl-${ry}`} x1="465" y1={ry - 0.7} x2="492" y2={ry - 7.7} />
            ))}
          </g>
        </g>
        <rect x="462" y="222" width="6" height="320" rx="2.5" fill={`url(#${sid}-ladder)`} />
        <path d="M 465 222 C 465 200 492.8 194 492.8 214" fill="none" stroke={`url(#${sid}-ladder)`} strokeWidth="5.6" strokeLinecap="round" />
      </g>

      {/* Cylindrical metallic mast */}
      <g>
        <rect x="425" y="176" width="26" height="366" fill={`url(#${sid}-mast)`} />
        <rect x="425" y="462" width="26" height="24" fill="#000000" fillOpacity="0.4" />
        <ellipse cx="438" cy="176" rx="14.5" ry="4.5" fill="#262B33" />
        <path d="M 423.5 176 C 423.5 167 452.5 167 452.5 176 Z" fill={`url(#${sid}-cap)`} />
        <ellipse cx="434" cy="171.5" rx="4.5" ry="1.5" fill="#FFFFFF" fillOpacity="0.35" />
        <g fill={`url(#${sid}-cap)`} stroke="#1A1E24" strokeWidth="0.8">
          <rect x="422.5" y="188" width="31" height="10" rx="2" />
          <rect x="422.5" y="507" width="31" height="9" rx="2" />
        </g>
        <path d="M 418 462 L 418 542" fill="none" stroke="#0C0E12" strokeWidth="6" strokeLinecap="round" />
        <path d="M 418 462 L 418 542" fill="none" stroke="#535D6B" strokeWidth="3.6" strokeDasharray="3 2" strokeLinecap="round" />
      </g>

      {/* Angled 45° route indicator (shown unlit in standby on Home signals) */}
      {sig.kind === 'home' && (
        <g>
          <polygon points="366,200 434,183 434,197 366,214" fill={`url(#${sid}-hSide)`} stroke="#13161B" strokeWidth="1" />
          <polygon points="366,200 434,183 442,181 374,198" fill={`url(#${sid}-hTop)`} />
          <g transform="translate(352, 188) rotate(45) scale(0.56)">
            <rect x="-82" y="-15" width="164" height="30" rx="15" fill={`url(#${sid}-face)`} stroke="#404854" strokeWidth="1.6" />
            <rect x="-77" y="-11" width="154" height="22" rx="11" fill="#0B0D11" stroke="#222730" strokeWidth="1" />
            {[-56, -28, 0, 28, 56].map((lx) => (
              <circle key={lx} cx={lx} cy="0" r="6" fill="#232830" stroke="#363e4a" strokeWidth="1" />
            ))}
          </g>
        </g>
      )}

      {/* Enamel Signal ID plate below head */}
      <g>
        <polygon points="394,498 401,496 465,496 458,498" fill="#B5BDC7" />
        <polygon points="458,498 465,496 465,526 458,528" fill={`url(#${sid}-plate)`} />
        <rect x="394" y="498" width="64" height="30" rx="3" fill="#EDF1F5" stroke="#1B1F26" strokeWidth="2" />
        <rect x="397.5" y="501.5" width="57" height="23" rx="1.5" fill="none" stroke="#1B1F26" strokeWidth="1.2" />
        <text x="426" y="518" textAnchor="middle" fontFamily="&#39;Segoe UI&#39;, Arial, sans-serif" fontWeight="800" fontSize="13.5" letterSpacing="0.5" fill="#12151B">
          {plate}
        </text>
        <g fill="#7A8490">
          <circle cx="400.5" cy="504.5" r="1.2" />
          <circle cx="451.5" cy="504.5" r="1.2" />
          <circle cx="400.5" cy="521.5" r="1.2" />
          <circle cx="451.5" cy="521.5" r="1.2" />
        </g>
      </g>

      {/* 3D rear housing box */}
      <g>
        <path d="M 444 224 L 478 215 C 482 214 484 217 484 221 L 484 446 C 484 450 482 453 478 454 L 444 462 Z" fill={`url(#${sid}-hSide)`} stroke="#0F1116" strokeWidth="1.2" />
        <polygon points="373,218 407,209 468,209 478,215 444,224 427,218" fill={`url(#${sid}-hTop)`} />
        <line x1="473" y1="222" x2="473" y2="447" stroke="#0C0E12" strokeWidth="1.5" />
        <g stroke="#4A5360" strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round">
          <line x1="454" y1="246" x2="468" y2="242.5" />
          <line x1="454" y1="254" x2="468" y2="250.5" />
          <line x1="454" y1="422" x2="468" y2="418.5" />
          <line x1="454" y1="430" x2="468" y2="426.5" />
        </g>
        <rect x="469.5" y="276" width="7" height="15" rx="1.5" fill="#464E5A" stroke="#15181E" strokeWidth="0.8" />
        <rect x="469.5" y="378" width="7" height="15" rx="1.5" fill="#464E5A" stroke="#15181E" strokeWidth="0.8" />
      </g>

      {/* Backing board & white bevel rim */}
      <g>
        <rect x="358" y="216" width="98" height="248" rx="22" fill={`url(#${sid}-plate)`} />
        <rect x="351" y="218" width="98" height="248" rx="22" fill={`url(#${sid}-face)`} stroke="#0B0D11" strokeWidth="1.2" />
        <rect x="357.5" y="224.5" width="85" height="235" rx="17.5" fill="none" stroke={`url(#${sid}-rim)`} strokeWidth="5.5" />
        <rect x="361.5" y="228.5" width="77" height="227" rx="14" fill="none" stroke="#080A0D" strokeWidth="1.4" />
        <g fill="#4E5663" stroke="#0D1014" strokeWidth="0.7">
          <circle cx="370" cy="237" r="1.8" />
          <circle cx="430" cy="237" r="1.8" />
          <circle cx="370" cy="447" r="1.8" />
          <circle cx="430" cy="447" r="1.8" />
        </g>
      </g>

      {/* 4 Hooded Fresnel Signal Aspects (Y / G / Y / R) */}
      <g>
        {aspects.map((a) => (
          <g key={a.id} transform={`translate(400, ${a.cy})`}>
            <ellipse cx="-8" cy="7" rx="21.5" ry="21.5" fill="#000000" fillOpacity="0.55" />
            {a.on && <ellipse cx="-34" cy="9" rx="92" ry="62" fill={beamFill[a.tone]} />}
            <circle cx="0" cy="0" r="20.3" fill={`url(#${sid}-bezel)`} />
            <circle cx="0" cy="0" r="17.5" fill={a.on ? wellFill[a.tone] : '#090B0E'} />
            <circle cx="0" cy="0" r="16.5" fill={a.on ? onFill[a.tone] : offFill[a.tone]} />
            {a.on ? (
              <>
                <circle cx="0" cy="0" r="16" fill={`url(#${sid}-led)`} />
                <circle cx="0" cy="0" r="13.2" fill="none" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="0.75" />
                <circle cx="0" cy="0" r="8.6" fill="none" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="0.75" />
                <circle cx="0" cy="0" r="4" fill="none" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="0.7" />
              </>
            ) : (
              <use href={`#${sid}-fresnel`} />
            )}
            <path
              d="M -16.8 15.1 Q -32.5 10.4 -31.9 2.9 C -31.3 -8.7 -25.5 -14.5 -16.2 -14.5 L 4.6 -19.7 A 20.3 20.3 0 0 0 -14.5 14.5 Z"
              fill={a.on ? hoodGlowFill[a.tone] : `url(#${sid}-hoodDark)`}
            />
            <use href={`#${sid}-visor`} />
            {a.on && (
              <>
                <path
                  d="M -17.4 13.9 Q -31.3 9.3 -31.3 2.9 C -30.7 -7.5 -24.9 -13.3 -16.2 -13.9"
                  fill="none"
                  stroke={lipColor[a.tone]}
                  strokeOpacity="0.6"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
                <circle cx="-2.5" cy="0.5" r="36" fill={haloFill[a.tone]} pointerEvents="none" />
              </>
            )}
          </g>
        ))}
      </g>
    </svg>
  );
}, sameSignalArt);

function RouteMiniMap({ routeDistance }) {
  const W = 280;
  const H = 82;
  const AHEAD_M = 2200;
  const BEHIND_M = 350;
  const pxOrigin = W / 2;
  const pyOrigin = H - 16;
  const scale = (pyOrigin - 10) / AHEAD_M;

  const { behindPath, aheadPath, stations } = useMemo(() => {
    const len = Math.max(1, ROUTE.length ?? 1);
    const sNow = Math.max(0, Math.min(len, routeDistance ?? 0));
    const pNow = {};
    ROUTE.geometry.sample(sNow, pNow);
    const aheadSample = {};
    ROUTE.geometry.sample(Math.min(len, sNow + 25), aheadSample);
    const h = Math.atan2(aheadSample.z - pNow.z, aheadSample.x - pNow.x);
    const cosH = Math.cos(h);
    const sinH = Math.sin(h);

    const toChase = (wx, wz) => {
      const dx = wx - pNow.x;
      const dz = wz - pNow.z;
      // Right = (-sinH, cosH), Forward = (cosH, sinH)
      const right = dx * -sinH + dz * cosH;
      const fwd = dx * cosH + dz * sinH;
      return [pxOrigin + right * scale, pyOrigin - fwd * scale];
    };

    const sMin = Math.max(0, sNow - BEHIND_M);
    const sMax = Math.min(len, sNow + AHEAD_M);
    const out = {};
    const behindPts = [];
    const aheadPts = [];
    const steps = 36;
    for (let i = 0; i <= steps; i++) {
      const s = sMin + (i / steps) * (sMax - sMin);
      ROUTE.geometry.sample(s, out);
      const pt = toChase(out.x, out.z);
      if (s <= sNow) behindPts.push(pt);
      if (s >= sNow) aheadPts.push(pt);
    }
    // Ensure both paths meet exactly at the player's origin
    const originPt = [pxOrigin, pyOrigin];
    behindPts.push(originPt);
    aheadPts.unshift(originPt);

    const fmt = (arr) => (arr.length > 1 ? arr.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') : '');

    const visStations = [];
    for (const st of ROUTE.stations ?? []) {
      const s = st.stopMarker ?? st.centerS ?? (st.platformStart + st.platformEnd) / 2;
      if (s < sMin - 150 || s > sMax + 150) continue;
      ROUTE.geometry.sample(s, out);
      const [sx, sy] = toChase(out.x, out.z);
      visStations.push({ id: st.id, code: st.code, x: sx, y: sy, passed: s < sNow });
    }

    return { behindPath: fmt(behindPts), aheadPath: fmt(aheadPts), stations: visStations };
  }, [ROUTE.id, routeDistance]);

  return (
    <div className="hud-minimap" aria-label="Heading-up chase route map">
      <span className="hud-minimap__range num">2.2 km</span>
      <svg viewBox={`0 0 ${W} ${H}`} className="hud-minimap__svg" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="chaseCone" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* Soft forward GPS sightline cone */}
        <path d={`M${pxOrigin},${pyOrigin} L${pxOrigin - 54},0 L${pxOrigin + 54},0 Z`} fill="url(#chaseCone)" />
        {behindPath && <path d={behindPath} fill="none" stroke="rgba(148, 163, 184, 0.35)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />}
        {aheadPath && (
          <>
            <path d={aheadPath} fill="none" stroke="rgba(2, 6, 23, 0.9)" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d={aheadPath} fill="none" stroke="var(--service-accent, #f2a93b)" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {stations.map((st) => (
          <g key={st.id}>
            <circle cx={st.x} cy={st.y} r="3.8" fill={st.passed ? '#64748b' : '#f8fafc'} stroke="#0f172a" strokeWidth="1.5" />
            <text
              x={st.x + 8}
              y={st.y + 3}
              textAnchor="start"
              fontSize="8.8"
              fontWeight="800"
              fill="#f8fafc"
              stroke="#0f172a"
              strokeWidth="2.4"
              paintOrder="stroke"
            >
              {st.code}
            </text>
          </g>
        ))}
        {/* Player chase chevron always pointing straight ahead (UP) */}
        <g transform={`translate(${pxOrigin}, ${pyOrigin})`}>
          <circle r="8" fill="rgba(56, 189, 248, 0.25)" />
          <path d="M0 -7.5 L5.5 5.5 L0 2.5 L-5.5 5.5 Z" fill="#38bdf8" stroke="#ffffff" strokeWidth="1.2" strokeLinejoin="round" />
        </g>
      </svg>
    </div>
  );
}

/** Signal mast card: the art is memo'd; the meta text (including distance) updates each snapshot. */
function SignalMastCard({ sig }) {
  if (!sig) return null;
  return (
    <div className={`hud-signal hud-signal--${sig.aspect}`} aria-label={`Next signal ${sig.name} ${ASPECT_TEXT[sig.aspect]}`}>
      <SignalMastArt sig={sig} />
      <div className="hud-signal__meta">
        <span className="hud-signal__tag">SIGNAL</span>
        <strong className="hud-signal__aspect">{ASPECT_TEXT[sig.aspect]}</strong>
        <span className="hud-signal__name num">{formatSignalCode(sig)}</span>
        <SignalDistance m={sig.distance} />
        {sig.assignedPlatform && (
          <span className="hud-signal__route num" title="Assigned platform & route indicator">
            PF {sig.assignedPlatform} · {sig.routeIndicator === 'diverge' ? 'LOOP' : 'MAIN'}
          </span>
        )}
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
      : k.state === 'warning' || speed > (k.permitted ?? Infinity)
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
      {k.state === 'warning' && <div className="hud-kavach__warn hud-kavach__warn--amber">Overspeed — slow down or Kavach will brake</div>}
      {k.state !== 'normal' && k.state !== 'warning' && <div className="hud-kavach__warn">Kavach: throttle off, braking to {permitted ?? '—'} km/h</div>}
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

const DIRS = [
  [1, 'F'],
  [0, 'N'],
  [-1, 'R'],
];

/** Key-linked icon toolbar. Memo'd: takes only primitive button state, so it redraws when a button changes. */
const HudToolbar = memo(function HudToolbar({
  headlight,
  cabLight,
  horn,
  sanding,
  emergency,
  cameraPicker,
  cameraMode,
  spineOpen,
  compactHud,
  onToggleSpine,
  onToggleCompact,
}) {
  return (
    <div className="hud-toolbar" role="toolbar" aria-label="Cab quick controls">
      <button
        type="button"
        className={`hud-tool ${headlight ? 'is-on' : ''}`}
        aria-pressed={headlight}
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
        className={`hud-tool ${cabLight ? 'is-on' : ''}`}
        aria-pressed={cabLight}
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
        className={`hud-tool ${horn ? 'is-active' : ''}`}
        title="Sound horn (Hold H)"
        aria-label="Hold to sound horn (H)"
        {...getHoldProps('horn')}
      >
        <IconHorn size={17} />
        <kbd className="hud-tool__key" aria-hidden="true">
          H
        </kbd>
      </button>
      <button
        type="button"
        className={`hud-tool ${sanding ? 'is-active' : ''}`}
        title="Sander (Hold B)"
        aria-label="Hold to apply sand (B)"
        {...getHoldProps('sand')}
      >
        <IconSand size={17} />
        <kbd className="hud-tool__key" aria-hidden="true">
          B
        </kbd>
      </button>
      <button
        type="button"
        className={`hud-tool hud-tool--danger ${emergency ? 'is-active' : ''}`}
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
        className={`hud-tool ${cameraPicker ? 'is-on' : ''}`}
        aria-expanded={cameraPicker}
        title={`Cameras: ${CAMERA_LABELS[cameraMode]} (Tab)`}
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
        onClick={onToggleSpine}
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
        onClick={onToggleCompact}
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
  );
});

/** Linked keyboard hints. Memo'd: redraws only when the fly/drive mode changes. */
const ControlsPill = memo(function ControlsPill({ flyMode }) {
  return (
    <div className="hud-controls-pill" aria-label="Linked keyboard shortcuts">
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
  );
});

export default function HUD({ s }) {
  const [compactHud, setCompactHud] = useState(false);
  const [spineOpen, setSpineOpen] = useState(false);
  const toggleSpine = useCallback(() => setSpineOpen((v) => !v), []);
  const toggleCompact = useCallback(() => setCompactHud((v) => !v), []);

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
  const bcMax = locoCfg?.physics?.bcServiceMax ?? 3.8;
  const bpMax = locoCfg?.physics?.bpRelease ?? 5.0;
  const bcRatio = Math.max(0, Math.min(1, s.bc / bcMax));
  const bpRatio = Math.max(0, Math.min(1, s.bp / bpMax));
  const teRatio = Math.max(0, Math.min(1, Math.abs(s.lever)));
  const brakeTone = s.emergency ? 'is-emergency' : s.brakeHandle > 0.04 ? 'is-applied' : 'is-released';
  const held = s.held ?? {};
  const needsBrakeRelease = s.emergency || (s.bp < 4.75 && s.speedKmh < 1);
  const netTrip = ROUTE.meta?.network && trips.trip?.legs?.[trips.trip.index]?.id === ROUTE.id ? trips.trip : null;
  const hubShort = (code) => netTrip?.hubNames?.[code] ?? ROUTE.stations?.find((st) => st.code === code)?.name ?? code;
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

      {/* Bottom-left: Unified Service, Route Map, Signal & Protection Card */}
      <section className="hud-bl-wrap" aria-label="Service and signal status">
        <div className="hud-unified" style={{ '--service-accent': ROUTE.meta.accent ?? '#f2a93b' }}>
          {!compactHud && (s.kavachOn || s.vcdOn || s.adhesionOn || s.incident?.acp) && (
            <div className="hud-unified__top">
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

          <div className="hud-unified__body">
            <div className="hud-service">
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
                    {s.nextStopPlatform ? `Platform ${s.nextStopPlatform}` : `${origin.code} → ${destination.code}`}
                  </span>
                  {s.canRequestPlatform && !s.nextStopPlatform ? (
                    <button
                      type="button"
                      className="hud-pf-req-btn"
                      onClick={() => requestPlatformAction()}
                      title="Request platform clearance from Control (Q)"
                    >
                      Request PF <kbd>Q</kbd>
                    </button>
                  ) : (
                    <span>{s.banker ? s.banker : gradeLabel(s.grade)}</span>
                  )}
                </div>
              </div>

              <RouteMiniMap routeDistance={s.routeDistance} stopIndex={s.stopIndex} />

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

        {s.drone && <ControlsPill flyMode={s.drone?.mode === 'fly'} />}

        <div className="hud-clock-pill num">
          <span>{formatClock(s.elapsed)}</span>
          {s.settings.showFps && <span className="hud-clock-pill__fps">{s.fps} FPS</span>}
        </div>
      </div>

      {/* Bottom-right: Key-linked Icon Toolbar + Vertical Gauges + Speed/Limit + Radial Dial */}
      <section className="hud-br" aria-label="Driving controls and speedometer">
        <div className="hud-br__left">
          <HudToolbar
            headlight={s.headlight}
            cabLight={s.cabLight}
            horn={s.horn}
            sanding={s.sanding}
            emergency={s.emergency}
            cameraPicker={s.cameraPicker}
            cameraMode={s.cameraMode}
            spineOpen={spineOpen}
            compactHud={compactHud}
            onToggleSpine={toggleSpine}
            onToggleCompact={toggleCompact}
          />

          <div className="hud-cluster">
            {/* Key-linked calibrated vertical gauges (holdable with pointer or keyboard!) */}
            <div className="hud-vbars" aria-label="Traction and brake controls">
              <div className="vbar">
                <button
                  type="button"
                  className={`vbar__key ${held.up ? 'is-active-green' : ''}`}
                  title={s.targetSpeedMode ? 'Hold to raise target speed (W or Up Arrow)' : 'Hold to increase traction / notch up (W or Up Arrow)'}
                  aria-label={s.targetSpeedMode ? 'Hold to raise target speed (W)' : 'Hold to notch up power (W)'}
                  {...getHoldProps('leverUp')}
                >
                  W
                </button>
                <div
                  className="vbar__body"
                  title={s.targetSpeedMode ? `Target Speed: ${Math.round(s.targetSpeedKmh ?? 0)} km/h` : `TE/BE Lever: ${leverPct}%`}
                >
                  <div className="vbar__ticks" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className="vbar__track">
                    <div
                      className={`vbar__fill ${s.targetSpeedMode ? 'vbar__fill--tgt' : s.lever >= 0 ? 'vbar__fill--te' : 'vbar__fill--be'}`}
                      style={{
                        transform: `scaleY(${s.targetSpeedMode ? Math.min(1, Math.max(0, (s.targetSpeedKmh ?? 0) / Math.max(1, locoMax))) : teRatio})`,
                      }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  className={`vbar__key ${held.down ? 'is-active-sky' : ''}`}
                  title={s.targetSpeedMode ? 'Hold to lower target speed (S or Down Arrow)' : 'Hold to notch down / regenerative brake (S or Down Arrow)'}
                  aria-label={s.targetSpeedMode ? 'Hold to lower target speed (S)' : 'Hold to notch down or regen brake (S)'}
                  {...getHoldProps('leverDown')}
                >
                  S
                </button>
              </div>

              <div className="vbar">
                <span className="vbar__lbl num" title={`Brake Pipe pressure: ${s.bp.toFixed(1)} kg/cm² (max ${bpMax.toFixed(1)})`}>
                  {s.bp.toFixed(1)}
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
                  {...getHoldProps('brakeRelease')}
                >
                  X
                </button>
              </div>

              <div className="vbar">
                <span className={`vbar__lbl num ${s.bc > 0.2 ? 'is-red' : ''}`} title={`Brake Cylinder pressure: ${s.bc.toFixed(1)} kg/cm² (max ${bcMax.toFixed(1)})`}>
                  {s.bc.toFixed(1)}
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
                  {...getHoldProps('brakeApply')}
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

              <div className={`hud-digital-speed num ${overspeed ? 'is-over' : ''}`}>
                {Math.round(s.speedKmh)}
                {s.targetSpeedMode && (
                  <span className="hud-target-readout" title="Target speed (W/S to adjust, click limit sign to match)">
                    → {Math.round(s.targetSpeedKmh ?? 0)}
                  </span>
                )}
              </div>

              <button
                type="button"
                className="limit-sign limit-sign--btn"
                onClick={s.targetSpeedMode ? matchLimitTargetSpeed : undefined}
                title={s.targetSpeedMode ? `Speed limit ${limit} km/h (click to set target speed to ${limit})` : `Current speed limit ${limit} km/h`}
                aria-label={`Speed limit ${limit} km/h`}
              >
                <span className="num">{limit}</span>
              </button>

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
          <SpeedometerDial
            speedKmh={s.speedKmh}
            speedLimit={limit}
            targetSpeedKmh={s.targetSpeedKmh ?? 0}
            targetSpeedMode={!!s.targetSpeedMode}
            maxKmh={Math.max(locoMax, ROUTE.meta.maxKmh)}
            overspeed={overspeed}
          />
        </div>
      </section>
    </div>
  );
}
