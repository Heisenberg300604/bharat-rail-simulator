// Spawn Location Picker (4.png-inspired): centered vertical route spine
// showing stations as muted geographic context and selectable station
// platforms, sidings, and depots/TMDs/yards with UP (▲) / DN (▼) badges.
import { memo, useMemo } from 'react';
import { IconBack, IconPlay } from './HudIcons.jsx';

const KIND_LABELS = {
  depot: 'TMD / Shed',
  siding: 'Siding',
  yard: 'Yard',
  station: 'Platform',
};

export default memo(function SpawnPicker({ route, selectedSpawnId, onSelectSpawn, onBack, onDrive }) {
  const timeline = useMemo(() => {
    const stations = (route?.stations ?? []).map((st) => ({
      key: `st-${st.id}`,
      type: 'station-ctx',
      s: st.stopMarker ?? st.centerS ?? (st.platformStart + st.platformEnd) / 2,
      name: st.name,
      code: st.code,
    }));
    const spawns = (route?.spawnPoints ?? []).map((sp) => ({
      key: `sp-${sp.id}`,
      type: 'spawn',
      s: sp.routeDistance,
      spawn: sp,
    }));
    return [...stations, ...spawns].sort((a, b) => a.s - b.s);
  }, [route]);

  const active = (route?.spawnPoints ?? []).find((s) => s.id === selectedSpawnId) ?? route?.spawnPoints?.[0];

  return (
    <main className="spawn-screen" aria-label="Select spawn location">
      <div className="spawn-panel" style={{ '--spawn-accent': route?.meta?.accent ?? '#f2a93b' }}>
        <header className="spawn-panel__head">
          <h2>Select spawn depot / siding</h2>
          <span className="spawn-panel__route num">{route?.meta?.shortName}</span>
        </header>

        <ol className="spawn-spine">
          {timeline.map((item) => {
            if (item.type === 'station-ctx') {
              return (
                <li key={item.key} className="spawn-spine__station" aria-hidden="true">
                  <span className="spawn-spine__rail-dot" />
                  <span className="spawn-spine__station-name">{item.name}</span>
                  <span className="spawn-spine__km num">{(item.s / 1000).toFixed(1)} km</span>
                </li>
              );
            }
            const sp = item.spawn;
            const isSelected = active?.id === sp.id;
            const sample = route?.geometry?.sample?.(sp.routeDistance);
            // geometry.heading: 0 = +X (East), +PI/2 = +Z (South); map arrow 0deg = Up (North, -Z)
            const travelHeading = (sample?.heading ?? -Math.PI / 2) + (sp.direction < 0 ? Math.PI : 0);
            const arrowDeg = Math.round(((travelHeading + Math.PI / 2) * 180) / Math.PI);
            const compassDeg = ((arrowDeg % 360) + 360) % 360;
            const dirLabel = sp.direction < 0 ? 'Facing towards origin' : 'Facing towards destination';
            const kmLabel = `${(sp.routeDistance / 1000).toFixed(1)} km`;
            return (
              <li key={item.key} className="spawn-spine__item">
                <button
                  type="button"
                  className={`spawn-option ${isSelected ? 'is-selected' : ''} spawn-option--${sp.kind}`}
                  onClick={() => onSelectSpawn(sp.id)}
                >
                  <span className="spawn-option__dir" title={`${dirLabel} (${compassDeg}°)`}>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      aria-hidden="true"
                      style={{ transform: `rotate(${arrowDeg}deg)`, display: 'block' }}
                    >
                      <path d="M6 1L10.5 10L6 8L1.5 10Z" fill="currentColor" />
                    </svg>
                  </span>
                  <span className="spawn-option__name">{sp.name}</span>
                  <span className="spawn-option__badge">{KIND_LABELS[sp.kind] ?? sp.kind}</span>
                  <span className="spawn-option__dirtag num">{kmLabel}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <footer className="spawn-footer">
        <button type="button" className="dispatch-btn dispatch-btn--back" onClick={onBack}>
          <IconBack size={15} />
          <span>Back</span>
        </button>

        {active && (
          <div className="dispatch__summary">
            <strong>{active.name}</strong>
            <span className="num">
              {KIND_LABELS[active.kind] ?? active.kind} · {(active.routeDistance / 1000).toFixed(1)} km · → {route?.stations?.[route.stations.length - 1]?.name ?? 'Terminus'}
            </span>
          </div>
        )}

        <button
          type="button"
          className="dispatch-btn dispatch-btn--drive"
          style={{ '--btn-accent': route?.meta?.accent ?? '#f2a93b' }}
          onClick={onDrive}
        >
          <span>Drive</span>
          <IconPlay size={15} />
        </button>
      </footer>
    </main>
  );
});
