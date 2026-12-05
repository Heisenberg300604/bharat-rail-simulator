// Bharat Network map (docs/NETWORK_PLAN.md, phase N2): a schematic map of the
// main lines. Pick From and To (on the map or in the lists), see the trip split
// into legs, start it; a trip in progress can be continued, skipped or abandoned.
import { useMemo, useState } from 'react';
import { NETWORK } from '../game/network/indiaNetwork.js';
import { planTrip } from '../game/network/planner.js';
import { hubXY, MAP_W, MAP_H, LABEL_LEFT } from '../game/network/mapLayout.js';
import { formatClock } from '../game/network/trip.js';
import { trips, driveNetworkLeg, skipNetworkLeg } from '../game/state/gameStore.js';

const hubName = (code) => NETWORK.hubs[code]?.short ?? NETWORK.hubs[code]?.name ?? code;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min` : `${Math.round(m)} min`);

export default function NetworkMap({ onClose }) {
  const [from, setFrom] = useState(NETWORK.defaultTrip?.[0] ?? 'NDLS');
  const [to, setTo] = useState(NETWORK.defaultTrip?.[1] ?? 'MAS');
  const [, bump] = useState(0);
  const [highlights, setHighlights] = useState(false);
  const plan = useMemo(() => planTrip(NETWORK, from, to), [from, to]);
  const trip = trips.trip;
  const current = trips.currentLeg;
  const onPath = useMemo(() => {
    const set = new Set();
    plan?.legs.forEach((l) => set.add(`${l.from}|${l.to}`).add(`${l.to}|${l.from}`));
    return set;
  }, [plan]);
  const hubsSorted = useMemo(() => Object.values(NETWORK.hubs).sort((a, b) => hubName(a.code).localeCompare(hubName(b.code))), []);

  // clicking a station on the map makes it the destination (From stays; ⇄ swaps them)
  const clickHub = (code) => code !== from && setTo(code);

  const go = (id) => {
    if (driveNetworkLeg(id)) onClose();
  };
  const hl = useMemo(() => {
    const legs = plan?.legs.filter((l) => l.highlight) ?? [];
    return { count: legs.length, minutes: legs.reduce((n, l) => n + l.minutes, 0) };
  }, [plan]);
  const startTrip = () => {
    trips.start(plan, { highlights });
    go(plan.legs[0].id);
  };

  return (
    <div className="network">
      {trip && (
        <div className="network__trip">
          <div>
            <strong>
              {hubName(trip.from)} → {hubName(trip.to)}
            </strong>
            <span className="muted">
              {current
                ? ` · ${trip.highlights ? 'Highlights · ' : ''}leg ${trip.index + 1} of ${trip.legs.length}: ${hubName(current.from)} → ${hubName(current.to)} · ${formatClock(trip.clockMin)}`
                : ` · arrived · ${formatClock(trip.clockMin)}`}
            </span>
          </div>
          <div className="network__trip-actions">
            {current && (
              <>
                <button className="btn btn--primary" onClick={() => go(current.id)}>
                  Drive leg {trip.index + 1} ▶
                </button>
                <button
                  className="btn"
                  title="The clock moves on; the leg is not lit up on the map"
                  onClick={() => {
                    skipNetworkLeg();
                    if (trips.currentLeg) onClose();
                    else bump((n) => n + 1);
                  }}
                >
                  Ride as passenger
                </button>
              </>
            )}
            <button
              className="btn btn--ghost"
              onClick={() => {
                trips.abandon();
                bump((n) => n + 1);
              }}
            >
              {current ? 'Abandon trip' : 'Clear'}
            </button>
          </div>
        </div>
      )}

      <div className="network__grid">
        <svg className="network__map" viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label="Schematic map of the Bharat Network main lines">
          {NETWORK.corridors.map((c) =>
            c.legs.map((l) => {
              const a = hubXY(l.from);
              const b = hubXY(l.to);
              if (!a || !b) return null;
              const hot = onPath.has(`${l.from}|${l.to}`);
              const driven = trips.drivenEither(l.from, l.to);
              return (
                <g key={`${c.id}${l.from}${l.to}`}>
                  {hot && <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#fff" strokeWidth={11} strokeLinecap="round" opacity={0.85} />}
                  <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={c.color} strokeWidth={hot ? 7 : 5} strokeLinecap="round" opacity={hot || driven ? 1 : 0.5} />
                </g>
              );
            }),
          )}
          {Object.values(NETWORK.hubs).map((h) => {
            const p = hubXY(h.code);
            if (!p) return null;
            const end = h.code === from || h.code === to;
            const big = h.metro || end;
            const onTrip = plan?.hubs.includes(h.code);
            return (
              <g key={h.code} className="network__hub" onClick={() => clickHub(h.code)}>
                <circle cx={p[0]} cy={p[1]} r={big ? 9 : 6} fill={end ? '#f2a93b' : '#fff'} stroke="#1b2430" strokeWidth={big ? 3 : 2} />
                {(big || onTrip) && (
                  <text x={LABEL_LEFT.has(h.code) ? p[0] - 12 : p[0] + 12} y={p[1] + 5} textAnchor={LABEL_LEFT.has(h.code) ? 'end' : 'start'} className={big ? 'network__label network__label--metro' : 'network__label'}>
                    {hubName(h.code)}
                  </text>
                )}
                <title>
                  {h.name} ({h.code}){h.elevationM != null && !h.elevationAssumed ? ` · ${Math.round(h.elevationM)} m above sea level` : ''}
                </title>
              </g>
            );
          })}
        </svg>

        <div className="network__side">
          <div className="setup__row">
            <label>
              <span>From</span>
              <select value={from} onChange={(e) => setFrom(e.target.value)}>
                {hubsSorted.map((h) => (
                  <option key={h.code} value={h.code}>
                    {hubName(h.code)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="icon-btn network__swap"
              aria-label="Swap From and To"
              onClick={() => {
                setFrom(to);
                setTo(from);
              }}
            >
              ⇄
            </button>
            <label>
              <span>To</span>
              <select value={to} onChange={(e) => setTo(e.target.value)}>
                {hubsSorted.map((h) => (
                  <option key={h.code} value={h.code} disabled={h.code === from}>
                    {hubName(h.code)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {plan ? (
            <>
              <p className="network__summary">
                <strong className="num">{plan.realKm.toLocaleString('en-IN')} km</strong> real · {plan.legs.length} legs · about <strong>{fmtMin(plan.minutes)}</strong> of driving
              </p>
              <ol className="network__legs">
                {plan.legs.map((l) => (
                  <li key={l.id} className={[trips.drivenEither(l.from, l.to) && 'is-driven', highlights && !l.highlight && 'is-ridden'].filter(Boolean).join(' ')} title={l.highlight ?? (highlights ? 'Ridden as a passenger' : undefined)}>
                    <span className="network__leg-name">
                      {hubName(l.from)} → {hubName(l.to)}
                      {l.highlight && <span className="network__star" aria-label={`Highlight: ${l.highlight}`}> ★</span>}
                    </span>
                    <span className="muted num">
                      {Math.round(l.realKm)} km · ~{l.minutes} min
                    </span>
                  </li>
                ))}
              </ol>
              {hl.count < plan.legs.length && (
                <label className="network__highlights" title="Drive the ★ legs (ghats, tunnels, bridges over 1 km, leaving and arriving); ride the others as a passenger">
                  <input type="checkbox" checked={highlights} onChange={(e) => setHighlights(e.target.checked)} />
                  <span>
                    <strong>Highlights only</strong>
                    <span className="muted">
                      {' '}
                      · {hl.count} ★ legs, ~{fmtMin(hl.minutes)}
                    </span>
                  </span>
                </label>
              )}
              <button className="btn btn--primary btn--start" onClick={startTrip}>
                {trip ? 'Start this trip instead' : 'Start trip'} <span aria-hidden>▶</span>
              </button>
              <p className="modal__note">Each leg is the real line condensed about 1 : 10: real stations in the real order, real line speeds, rivers and ghats; the curves are generated. Your trip is saved in this browser, so you can stop after any leg.</p>
            </>
          ) : (
            <p className="muted">Pick two different stations.</p>
          )}
        </div>
      </div>
    </div>
  );
}
