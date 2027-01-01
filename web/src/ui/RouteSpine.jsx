// Vertical station & halt spine inspired by 4.png, with custom animated SVG
// track line, node markers, dwell tags, and live progress highlight.
import { memo } from 'react';

function fmtDue(sec) {
  if (!Number.isFinite(sec)) return null;
  const s = Math.max(0, Math.round(sec));
  return `+${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default memo(function RouteSpine({
  route,
  activeStopIndex = -1,
  trainDistanceM = null,
  accent = '#f2a93b',
  compact = false,
  nextLegLabel = null,
  dueLabels = null, // FB2: per journey stop, the booked clock time to show instead of the +m:ss offset
}) {
  if (!route) return null;
  const stations = route.stations ?? [];
  const stops = route.journey?.stops ?? [];
  const startS = route.journey?.startDistance ?? 0;
  const endS = route.journey?.stopMarker ?? route.length ?? 1;
  const totalSpan = Math.max(1, endS - startS);
  const livePct = trainDistanceM !== null ? Math.max(0, Math.min(1, (trainDistanceM - startS) / totalSpan)) : 0;

  return (
    <div className={`rspine ${compact ? 'rspine--compact' : ''}`} style={{ '--spine-accent': accent }}>
      <div className="rspine__header">
        <span className="rspine__kicker">Line Schematic</span>
        <span className="rspine__meta num">
          {stations.length} stations · {route.meta?.lengthKm?.toFixed(0) ?? Math.round(route.length / 1000)} km
        </span>
      </div>

      <ol className="rspine__list">
        {stations.map((st, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === stations.length - 1;
          const stopInfo = stops.find((x) => x.stationId === st.id);
          const stopIdx = stops.findIndex((x) => x.stationId === st.id);
          const sPos = st.stopMarker ?? st.centerS ?? (st.platformStart + st.platformEnd) / 2;
          const km = (sPos / 1000).toFixed(1);
          const isDone = activeStopIndex >= 0 && (isFirst ? trainDistanceM > st.platformEnd : stopIdx >= 0 && stopIdx < activeStopIndex);
          const isCurrent = activeStopIndex >= 0 && stopIdx === activeStopIndex;
          const hasNext = idx < stations.length - 1;
          const nextPos = hasNext
            ? stations[idx + 1].stopMarker ?? stations[idx + 1].centerS ?? (stations[idx + 1].platformStart + stations[idx + 1].platformEnd) / 2
            : sPos;
          const segProgress =
            trainDistanceM === null || !hasNext
              ? 0
              : Math.max(0, Math.min(1, (trainDistanceM - sPos) / Math.max(1, nextPos - sPos)));

          return (
            <li
              key={st.id}
              className={`rspine__item ${isDone ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''} ${isFirst ? 'is-origin' : ''} ${isLast ? 'is-dest' : ''}`}
            >
              <div className="rspine__rail" aria-hidden="true">
                <svg className="rspine__node-svg" viewBox="0 0 24 24">
                  {isCurrent && <circle className="rspine__pulse" cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />}
                  <circle
                    cx="12"
                    cy="12"
                    r={isFirst || isLast ? 6.5 : 5}
                    fill={isDone || isCurrent ? 'currentColor' : '#10141a'}
                    stroke="currentColor"
                    strokeWidth="2.4"
                  />
                  {isFirst && <path d="M12 9.2v5.6M9.6 12l2.4 2.6 2.4-2.6" fill="none" stroke="#10141a" strokeWidth="1.8" strokeLinecap="square" />}
                  {isLast && <rect x="10" y="10" width="4" height="4" fill={isDone ? '#10141a' : 'currentColor'} />}
                </svg>
                {hasNext && (
                  <svg className="rspine__line-svg" viewBox="0 0 6 40" preserveAspectRatio="none">
                    <line x1="3" y1="0" x2="3" y2="40" stroke="rgba(226,232,240,0.22)" strokeWidth="2.5" />
                    {(trainDistanceM !== null ? segProgress > 0 : true) && (
                      <line
                        x1="3"
                        y1="0"
                        x2="3"
                        y2="40"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeDasharray="40"
                        strokeDashoffset={trainDistanceM !== null ? 40 * (1 - segProgress) : 0}
                        className={trainDistanceM === null ? 'rspine__line-draw' : ''}
                      />
                    )}
                  </svg>
                )}
              </div>

              <div className="rspine__body">
                <div className="rspine__row">
                  <strong className="rspine__name">{st.name}</strong>
                  <span className="rspine__code num">{st.code}</span>
                </div>
                <div className="rspine__subrow">
                  <span>
                    {st.hindi && !compact ? `${st.hindi} · ` : ''}
                    {isFirst ? 'Origin' : isLast ? (nextLegLabel ? `Transfer · ${nextLegLabel}` : 'Terminus') : `Halt ${st.dwell ?? stopInfo?.dwell ?? 20}s`}
                  </span>
                  <span className="num">
                    {km} km{stopInfo?.scheduled ? ` · ${dueLabels?.[stopIdx] ?? fmtDue(stopInfo.scheduled)}` : ''}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {trainDistanceM !== null && (
        <div className="rspine__footer num">
          <span>Route completion</span>
          <strong>{Math.round(livePct * 100)}%</strong>
        </div>
      )}
    </div>
  );
});
