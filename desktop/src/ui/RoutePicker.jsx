// Route elevation profile SVG (with animated line draw on route switch),
// uniform dispatch route cards (3.png-inspired), and the detail panel.
import { memo, useMemo, useState } from 'react';
import { driveNetworkLeg, selectRoute, trips, updateSettings } from '../game/state/gameStore.js';
import { getBuiltRoute, routeSummaries } from '../game/routes/activeRoute.js';
import { isRouteId } from '../game/routes/index.js';
import { NETWORK } from '../game/network/indiaNetwork.js';
import { planConnectingTrip } from '../game/network/planner.js';
import { TIME_OF_DAY, WEATHER } from '../game/world/environment.js';
import RouteSpine from './RouteSpine.jsx';

/** Elevation profile: animated SVG line with bridges, tunnels, and station codes. */
export const Profile = memo(function Profile({ r, width = 132, height = 34, labels = false, animate = false }) {
  const W = width;
  const H = height;
  const g = r.geometry;
  const n = 64;
  const hs = Array.from({ length: n + 1 }, (_, i) => g.heightAt((i / n) * r.length));
  const lo = Math.min(...hs);
  const hi = Math.max(...hs);
  const range = Math.max(12, hi - lo);
  const pad = labels ? 15 : 4;
  const X = (s) => (s / r.length) * W;
  const Y = (h) => H - pad - ((h - lo) / range) * (H - pad - 8);
  const line = hs.map((h, i) => `${i ? 'L' : 'M'}${((i / n) * W).toFixed(1)},${Y(h).toFixed(1)}`).join('');

  return (
    <svg className="route-profile" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <path d={`${line}L${W},${H}L0,${H}Z`} fill="currentColor" opacity="0.14" />
      {r.bridges
        .filter((b) => b.track !== false)
        .map((b) => (
          <rect
            key={b.from}
            x={X(b.from)}
            y={Y(g.heightAt((b.from + b.to) / 2)) + 1}
            width={Math.max(2, X(b.to) - X(b.from))}
            height={4}
            fill="#38bdf8"
          />
        ))}
      {r.tunnels.map((t) => (
        <rect
          key={t.from}
          x={X(t.from)}
          y={Y(g.heightAt((t.from + t.to) / 2)) - 3}
          width={Math.max(2, X(t.to) - X(t.from))}
          height={6}
          fill="#0d1117"
          stroke="currentColor"
          strokeWidth="0.8"
        />
      ))}
      <path
        key={animate ? r.id : undefined}
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={labels ? 2.2 : 1.6}
        pathLength={animate ? 100 : undefined}
        className={animate ? 'route-profile__stroke' : undefined}
      />
      {r.stations.map((st, idx) => {
        const cx = X(st.centerS);
        const cy = Y(g.heightAt(st.centerS));
        const end = idx === 0 || idx === r.stations.length - 1;
        return (
          <g key={st.id}>
            <circle cx={cx} cy={cy} r={labels ? (end ? 3.8 : 2.8) : 2.1} fill="#f4f6f9" stroke="#10141a" strokeWidth="1" />
            {labels && (
              <text
                x={Math.min(W - 4, Math.max(4, cx))}
                y={H - 2}
                textAnchor={cx < 20 ? 'start' : cx > W - 20 ? 'end' : 'middle'}
                className="route-profile__label"
              >
                {st.code}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
});

function networkSummaries(current) {
  const seen = new Set();
  const out = [];
  const push = (id) => {
    if (!id || seen.has(id) || !id.startsWith('net-') || !isRouteId(id)) return;
    seen.add(id);
    out.push(getBuiltRoute(id));
  };
  push(current);
  for (const leg of trips.trip?.legs ?? []) push(leg.id);
  return out;
}

export function filterRoutes(category, current = null) {
  const base = routeSummaries();
  const net = networkSummaries(current);
  if (category === 'network') return net;
  if (category === 'ghat') return [...net, ...base].filter((r) => r.meta.difficulty === 'Hard' || r.tunnels.length > 0 || r.bridges.length > 0);
  if (category === 'classic') return base.filter((r) => !r.meta.network);
  return [...net, ...base];
}

// planConnectingTrip is pure for the fixed NETWORK, so plans are cached by their stop list.
// Keyed on the stops themselves, so a renamed or edited saved route can never show a stale plan.
const planCache = new Map();
function planFor(stops) {
  const key = stops.join(',');
  if (!planCache.has(key)) planCache.set(key, planConnectingTrip(NETWORK, stops));
  return planCache.get(key);
}

export function RouteList({ bests, current, category = 'all', onOpenNetwork = null }) {
  // trips.trip is replaced when a trip starts, so its legs identify the trip for the memo.
  const tripLegs = trips.trip?.legs;
  const list = useMemo(() => filterRoutes(category, current), [category, current, tripLegs]);
  const savedCustom = category === 'network' || category === 'all' ? trips.savedRoutes ?? [] : [];
  const hubShort = (c) => NETWORK.hubs[c]?.short ?? NETWORK.hubs[c]?.name ?? c;

  if (list.length === 0 && savedCustom.length === 0 && category === 'network') {
    return (
      <div className="route-list__empty">
        <p className="muted">No active Bharat Network legs loaded yet. Build or pick a multi-stop connecting trip on the India map.</p>
        {onOpenNetwork && (
          <button type="button" className="btn btn--primary" onClick={onOpenNetwork}>
            Open Bharat Network
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="route-list" role="radiogroup" aria-label="Route">
      {savedCustom.map((sr) => {
        const plan = planFor(sr.stops);
        if (!plan) return null;
        const activeTripMatches = trips.trip?.name === sr.name || (trips.trip?.stops && trips.trip.stops.join(',') === sr.stops.join(','));
        return (
          <button
            key={`saved-${sr.id}`}
            type="button"
            role="radio"
            aria-checked={!!activeTripMatches}
            className={`route-card ${activeTripMatches ? 'is-active' : ''}`}
            style={{ '--route-accent': '#38bdf8' }}
            onClick={() => {
              trips.start(plan, { name: sr.name });
              driveNetworkLeg(plan.legs[0].id);
            }}
          >
            <div className="route-card__top num">
              <span>{plan.realKm.toLocaleString('en-IN')} KM REAL · CUSTOM TRIP</span>
              <span>{plan.legs.length} LEGS</span>
            </div>
            <div className="route-card__center">
              <strong className="route-card__title">{sr.name}</strong>
              <span className="route-card__sub">{sr.stops.map(hubShort).join(' → ')}</span>
            </div>
            <div className="route-card__bottom">
              <span className="diff diff--medium">Connecting Route</span>
              <span className="route-card__meta num">Start Leg 1 ▶</span>
            </div>
          </button>
        );
      })}
      {list.map((r) => {
        const m = r.meta;
        const active = r.id === current;
        const stopsCount = Math.max(0, (r.journey?.stops?.length ?? 1) - 1);
        return (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={active}
            className={`route-card ${active ? 'is-active' : ''}`}
            style={{ '--route-accent': m.accent ?? '#f2a93b' }}
            onClick={() => selectRoute(r.id)}
          >
            <div className="route-card__top num">
              <span>
                {m.lengthKm.toFixed(0)} KM · {r.double ? 'DOUBLE' : 'SINGLE'}
              </span>
              <span>{m.maxKmh} KM/H</span>
            </div>
            <div className="route-card__center">
              <strong className="route-card__title">{m.shortName}</strong>
              <span className="route-card__sub">{m.name}</span>
            </div>
            <div className="route-card__bottom">
              <span className={`diff diff--${m.difficulty.toLowerCase()}`}>{m.difficulty}</span>
              <span className="route-card__meta num">
                {bests[r.id] !== undefined ? <strong className="route-card__best">★ {bests[r.id]}</strong> : `${stopsCount || 'Non-stop'} ${stopsCount === 1 ? 'halt' : stopsCount ? 'halts' : ''}`}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Suggested({ r, settings }) {
  const sg = r.meta.suggested;
  if (!sg) return null;
  const same = (!sg.weather || sg.weather === settings.weather) && (!sg.timeOfDay || sg.timeOfDay === settings.timeOfDay);
  const label = [sg.weather && WEATHER[sg.weather]?.label.split(' · ')[0], sg.timeOfDay && TIME_OF_DAY[sg.timeOfDay]?.label.split(' · ')[0]].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      className="chip-btn"
      disabled={same}
      onClick={() => updateSettings({ ...(sg.weather && { weather: sg.weather }), ...(sg.timeOfDay && { timeOfDay: sg.timeOfDay }) })}
    >
      {same ? `✓ Suggested atmosphere: ${label}` : `Apply suggested: ${label}`}
    </button>
  );
}

export function RouteDetail({ r, settings, best, children }) {
  const [tab, setTab] = useState('setup');
  const m = r.meta;
  const a = r.stations[0];
  const b = r.stations[r.stations.length - 1];
  const halts = r.journey.stops.length - 1;
  const climb = r.profile.length ? Math.round(Math.max(...r.profile.map((p) => p.z)) - Math.min(...r.profile.map((p) => p.z))) : 0;

  return (
    <div className="route-detail" style={{ '--route-accent': m.accent ?? '#f2a93b' }}>
      <div className="route-detail__head">
        <div className="route-detail__badges">
          <span className={`diff diff--${m.difficulty.toLowerCase()}`}>{m.difficulty}</span>
          {m.network && <span className="route-detail__net">Bharat Network · {Math.round(m.network.realKm)} km real</span>}
          <span className="route-detail__line-type">{r.double ? 'Double Line' : 'Single Line'}</span>
        </div>
        <h2>{m.shortName}</h2>
        <p className="route-detail__ends">
          <span>
            {a.name} <small>{a.code}</small>
          </span>
          <span className="route-detail__arrow" aria-hidden="true">
            →
          </span>
          <span>
            {b.name} <small>{b.code}</small>
          </span>
        </p>
        <p className="route-detail__tagline">{m.tagline}</p>
      </div>

      <div className="detail-tabs" role="tablist" aria-label="Route details">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'setup'}
          className={`detail-tabs__btn ${tab === 'setup' ? 'is-active' : ''}`}
          onClick={() => setTab('setup')}
        >
          Overview &amp; Dispatch
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'stops'}
          className={`detail-tabs__btn ${tab === 'stops' ? 'is-active' : ''}`}
          onClick={() => setTab('stops')}
        >
          Stations &amp; Halts ({r.stations.length})
        </button>
      </div>

      {tab === 'setup' ? (
        <div className="route-detail__pane">
          <div className="route-detail__profile">
            <Profile r={r} width={440} height={64} labels animate />
            <div className="route-detail__legend">
              <span>
                <i className="lg lg--tunnel" /> tunnel
              </span>
              <span>
                <i className="lg lg--bridge" /> bridge
              </span>
              <span>{climb ? `climb ${climb} m` : 'level gradient'}</span>
              <span className="route-detail__inspired-inline">{m.region}</span>
            </div>
          </div>

          <dl className="route-detail__stats">
            <div>
              <dt>Length</dt>
              <dd className="num">{m.lengthKm.toFixed(0)} km</dd>
            </div>
            <div>
              <dt>Halts</dt>
              <dd className="num">{halts || 'Non-stop'}</dd>
            </div>
            <div>
              <dt>Line speed</dt>
              <dd className="num">{m.maxKmh} km/h</dd>
            </div>
            <div>
              <dt>Personal best</dt>
              <dd className="num">{best ?? '—'}</dd>
            </div>
          </dl>

          <div className="route-detail__meta-row">
            <div className="chips">
              {m.features.map((f) => (
                <span key={f}>{f}</span>
              ))}
            </div>
            <Suggested r={r} settings={settings} />
          </div>

          {children}
        </div>
      ) : (
        <div className="route-detail__pane">
          <RouteSpine route={r} accent={m.accent ?? '#f2a93b'} />
          <p className="route-detail__inspired">
            {m.region} · inspired by the {m.inspiredBy}
          </p>
        </div>
      )}
    </div>
  );
}
