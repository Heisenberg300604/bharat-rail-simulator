// Edge-cropped oversized radial speedometer dial matching HUD overhaul.svg:
// - Dark translucent dial face with 12-wedge starburst inner hub
// - Calibrated major/medium/minor ticks + crisp numerals along 141° → 309° arc
// - Glowing red rim marker at current speed limit (and optional cyan target bug)
// - GPU-composited white/cyan needle layer (zero SVG blur filters, zero repaint stalls).
import { memo, useId, useMemo } from 'react';

const VIEW = 432;
const CX = 216;
const CY = 216;
const R_FACE = 216;
const R_HUB = 112;
const R_TICK_OUT = 214;
const R_LABEL = 156;
// Standard SVG angles (0° = 3 o'clock, clockwise): 141° (bottom-left) → 309° (top-right).
const START_DEG = 141;
const SWEEP_DEG = 168;

function polar(r, deg) {
  const rad = (deg * Math.PI) / 180;
  return [CX + r * Math.cos(rad), CY + r * Math.sin(rad)];
}

function wedgePath(r, halfDeg) {
  const [x0, y0] = polar(r, -halfDeg);
  const [x1, y1] = polar(r, halfDeg);
  return `M ${CX} ${CY} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}

const HUB_WEDGE_D = wedgePath(R_HUB, 7.5);
const HUB_ANGLES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

function angleForSpeed(speed, dialMax) {
  const ratio = Math.max(0, Math.min(1, speed / Math.max(1, dialMax)));
  return START_DEG + ratio * SWEEP_DEG;
}

// Static dial face, starburst hub, ticks and numerals. Re-renders only when dialMax changes.
const DialBackdrop = memo(function DialBackdrop({ uid, dialMax }) {
  const ticks = useMemo(() => {
    const list = [];
    for (let v = 0; v <= dialMax; v += 5) {
      const deg = angleForSpeed(v, dialMax);
      const major = v % 20 === 0;
      const mid = !major && v % 10 === 0;
      const rIn = major ? 184 : mid ? 194 : 202;
      const [x1, y1] = polar(rIn, deg);
      const [x2, y2] = polar(R_TICK_OUT, deg);
      const [lx, ly] = polar(R_LABEL, deg);
      list.push({ v, major, mid, x1, y1, x2, y2, lx, ly });
    }
    return list;
  }, [dialMax]);

  return (
    <>
      <defs>
        <radialGradient id={`${uid}-limit-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FF6B6B" stopOpacity="1" />
          <stop offset="45%" stopColor="#EF4444" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-next-limit-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FDE047" stopOpacity="1" />
          <stop offset="48%" stopColor="#F59E0B" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx={CX} cy={CY} r={R_FACE} className="dial__face" />
      <circle cx={CX} cy={CY} r={R_FACE - 0.8} className="dial__rim" />

      {ticks.map((t) => (
        <g key={t.v}>
          <line
            x1={t.x1.toFixed(1)}
            y1={t.y1.toFixed(1)}
            x2={t.x2.toFixed(1)}
            y2={t.y2.toFixed(1)}
            className={t.major ? 'dial__tick dial__tick--major' : t.mid ? 'dial__tick dial__tick--mid' : 'dial__tick'}
          />
          {t.major && (
            <text x={t.lx.toFixed(1)} y={t.ly.toFixed(1)} textAnchor="middle" dominantBaseline="central" className="dial__label num">
              {t.v}
            </text>
          )}
        </g>
      ))}

      <g className="dial__hub-group">
        <circle cx={CX} cy={CY} r={R_HUB} className="dial__hub-base" />
        {HUB_ANGLES.map((a) => (
          <path key={a} d={HUB_WEDGE_D} className="dial__hub-wedge" transform={`rotate(${a} ${CX} ${CY})`} />
        ))}
      </g>
    </>
  );
});

// Compositor-only rotating needle layer: avoids repainting the dial on every snapshot.
const DialNeedle = memo(function DialNeedle({ needleDeg }) {
  return (
    <div className="dial__needle-layer" style={{ transform: `rotate(${needleDeg.toFixed(2)}deg)` }}>
      <svg viewBox={`0 0 ${VIEW} ${VIEW}`} className="dial__svg">
        <rect x={CX + 104} y={CY - 5.8} width="111" height="11.6" rx="2.5" className="dial__needle-halo" />
        <rect x={CX + 104} y={CY - 4.2} width="111" height="8.4" rx="1.5" className="dial__needle" />
      </svg>
    </div>
  );
});

export default memo(function SpeedometerDial({
  speedKmh,
  speedLimit,
  nextLimit = null,
  targetSpeedKmh = 0,
  targetSpeedMode = false,
  maxKmh = 140,
  overspeed = false,
}) {
  const uid = useId().replace(/:/g, '');
  const dialMax = Math.max(120, Math.ceil(Math.max(maxKmh, Number.isFinite(speedLimit) ? speedLimit : 0) / 20) * 20);
  const needleDeg = angleForSpeed(speedKmh, dialMax);
  const hasLimit = Number.isFinite(speedLimit) && speedLimit >= 0 && speedLimit <= dialMax;
  const [limX, limY] = hasLimit ? polar(R_TICK_OUT, angleForSpeed(speedLimit, dialMax)) : [0, 0];
  const hasNextLimit =
    nextLimit &&
    Number.isFinite(nextLimit.kmh) &&
    nextLimit.kmh >= 0 &&
    nextLimit.kmh <= dialMax &&
    nextLimit.kmh !== speedLimit;
  const [nLimX, nLimY] = hasNextLimit ? polar(R_TICK_OUT, angleForSpeed(nextLimit.kmh, dialMax)) : [0, 0];
  const targetDeg = angleForSpeed(targetSpeedKmh, dialMax);
  const [txTip, tyTip] = polar(R_TICK_OUT - 12, targetDeg);
  const [txL, tyL] = polar(R_TICK_OUT + 1, targetDeg - 2.1);
  const [txR, tyR] = polar(R_TICK_OUT + 1, targetDeg + 2.1);

  return (
    <div className={`dial ${overspeed ? 'is-over' : ''}`} aria-hidden="true">
      <svg viewBox={`0 0 ${VIEW} ${VIEW}`} className="dial__svg">
        <DialBackdrop uid={uid} dialMax={dialMax} />
        {hasNextLimit && (
          <g>
            <circle cx={nLimX.toFixed(1)} cy={nLimY.toFixed(1)} r="10.5" fill={`url(#${uid}-next-limit-glow)`} />
            <polygon
              points={`${nLimX.toFixed(1)},${(nLimY - 5.5).toFixed(1)} ${(nLimX + 5.5).toFixed(1)},${nLimY.toFixed(1)} ${nLimX.toFixed(1)},${(nLimY + 5.5).toFixed(1)} ${(nLimX - 5.5).toFixed(1)},${nLimY.toFixed(1)}`}
              className="dial__next-limit-dot"
            />
          </g>
        )}
        {hasLimit && (
          <g>
            <circle cx={limX.toFixed(1)} cy={limY.toFixed(1)} r="11" fill={`url(#${uid}-limit-glow)`} />
            <circle cx={limX.toFixed(1)} cy={limY.toFixed(1)} r="5" className="dial__limit-dot" />
          </g>
        )}
        {targetSpeedMode && (
          <polygon
            points={`${txTip.toFixed(1)},${tyTip.toFixed(1)} ${txL.toFixed(1)},${tyL.toFixed(1)} ${txR.toFixed(1)},${tyR.toFixed(1)}`}
            className="dial__target-bug"
          />
        )}
      </svg>
      <DialNeedle needleDeg={needleDeg} />
    </div>
  );
});
