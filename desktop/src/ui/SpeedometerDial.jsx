// High-craft radial SVG speedometer dial inspired by 5.png:
// - Floating dark circular bezel with 5.png-style 12-sector subtle center dial
// - Crisp calibrated major/minor ticks, bold numerals, speed-limit danger arc,
//   limit rim marker, electric-cyan progress arc, and GPU-composited needle.
import { memo, useId, useMemo } from 'react';

const START_DEG = -135; // 0 km/h angle (0 deg = 12 o'clock)
const SWEEP_DEG = 270;
const CX = 100;
const CY = 100;
const R_ARC = 82;

function polar(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function arcPath(cx, cy, r, a0, a1) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function sectorPath(cx, cy, r, a0, a1) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  return `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}

export default memo(function SpeedometerDial({ speedKmh, speedLimit, maxKmh = 160, overspeed = false }) {
  const uid = useId();
  const dialMax = Math.max(120, Math.ceil(Math.max(maxKmh, speedLimit + 20) / 20) * 20);
  const clampedSpeed = Math.max(0, Math.min(dialMax, speedKmh));
  const needleDeg = START_DEG + (clampedSpeed / dialMax) * SWEEP_DEG;
  const limitDeg = START_DEG + (Math.min(dialMax, speedLimit) / dialMax) * SWEEP_DEG;

  const { ticks, sectors } = useMemo(() => {
    const tList = [];
    for (let v = 0; v <= dialMax; v += 5) {
      const deg = START_DEG + (v / dialMax) * SWEEP_DEG;
      const major = v % 20 === 0;
      const mid = !major && v % 10 === 0;
      const rIn = major ? 72 : mid ? 76 : 79;
      const [x1, y1] = polar(CX, CY, rIn, deg);
      const [x2, y2] = polar(CX, CY, 85, deg);
      const [lx, ly] = polar(CX, CY, 58, deg);
      tList.push({ v, major, mid, x1, y1, x2, y2, lx, ly });
    }
    const sList = [];
    for (let i = 0; i < 12; i++) {
      if (i % 2 === 0) sList.push(sectorPath(CX, CY, 44, i * 30, (i + 1) * 30));
    }
    return { ticks: tList, sectors: sList };
  }, [dialMax]);

  const totalArcLen = (SWEEP_DEG / 360) * 2 * Math.PI * R_ARC;
  const activeLen = (clampedSpeed / dialMax) * totalArcLen;
  const limitOuter = polar(CX, CY, 89, limitDeg);
  const limitInner = polar(CX, CY, 71, limitDeg);

  return (
    <div className={`dial ${overspeed ? 'is-over' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 200 200" className="dial__svg">
        <defs>
          <radialGradient id={`${uid}-bg`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#121720" stopOpacity="0.96" />
            <stop offset="78%" stopColor="#0d1118" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#090c11" stopOpacity="0.88" />
          </radialGradient>
        </defs>

        {/* Circular dial base */}
        <circle cx={CX} cy={CY} r="94" fill={`url(#${uid}-bg)`} className="dial__face" />
        <circle cx={CX} cy={CY} r="93" className="dial__rim" />

        {/* Subtle 5.png radial hub segments */}
        <circle cx={CX} cy={CY} r="44" className="dial__center-disc" />
        {sectors.map((d, i) => (
          <path key={i} d={d} className="dial__sector" />
        ))}

        {/* Track arcs */}
        <path d={arcPath(CX, CY, R_ARC, START_DEG, START_DEG + SWEEP_DEG)} className="dial__track" />
        {speedLimit < dialMax && <path d={arcPath(CX, CY, R_ARC, limitDeg, START_DEG + SWEEP_DEG)} className="dial__danger" />}
        <path
          d={arcPath(CX, CY, R_ARC, START_DEG, START_DEG + SWEEP_DEG)}
          className="dial__fill"
          strokeDasharray={totalArcLen}
          strokeDashoffset={totalArcLen - activeLen}
        />

        {/* Calibrated ticks & numbers */}
        {ticks.map((t) => (
          <g key={t.v}>
            <line
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              className={t.major ? 'dial__tick dial__tick--major' : t.mid ? 'dial__tick dial__tick--mid' : 'dial__tick'}
            />
            {t.major && (
              <text x={t.lx} y={t.ly + 4} textAnchor="middle" className="dial__label num">
                {t.v}
              </text>
            )}
          </g>
        ))}

        {/* Speed limit rim notch */}
        {Number.isFinite(speedLimit) && speedLimit <= dialMax && (
          <line x1={limitInner[0]} y1={limitInner[1]} x2={limitOuter[0]} y2={limitOuter[1]} className="dial__limit-pin" />
        )}

        <text x={CX} y={CY + 66} textAnchor="middle" className="dial__unit">
          KM/H
        </text>
      </svg>

      {/* Needle on its own HTML layer: rotating it (and its transition) runs on the
          compositor. Rotating an SVG <g> instead repaints the whole dial every frame. */}
      <div className="dial__needle-layer" style={{ transform: `rotate(${needleDeg.toFixed(1)}deg)` }}>
        <svg viewBox="0 0 200 200" className="dial__svg">
          <polygon points={`${CX - 3.4},${CY + 16} ${CX + 3.4},${CY + 16} ${CX + 1.1},${CY - 82} ${CX - 1.1},${CY - 82}`} className="dial__needle" />
          <polygon points={`${CX - 1.2},${CY - 12} ${CX + 1.2},${CY - 12} ${CX + 0.5},${CY - 80} ${CX - 0.5},${CY - 80}`} className="dial__needle-core" />
          {/* Center cap (round, so rotating it with the needle changes nothing) */}
          <circle cx={CX} cy={CY} r="10" className="dial__hub" />
          <circle cx={CX} cy={CY} r="4" className="dial__hub-core" />
        </svg>
      </div>
    </div>
  );
});
