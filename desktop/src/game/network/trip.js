// Bharat Network trips (docs/NETWORK_PLAN.md, phase N4): the trip you are on,
// legs driven or skipped, and a clock that carries over from leg to leg (night
// falls somewhere around Itarsi). Kept locally (state/storage.js); nothing leaves the
// machine. A storage object can be passed in for tests.
//
//   brs-network  { v: 1, trip: Trip | null, driven: { "<legId>": count } }
//   Trip         { from, to, legs: [{ id, from, to, realKm, highlight }], index, done: [ 'driven' | 'skipped' ], clockMin, startedAt, highlights }
//   highlights: true = Highlights mode (N7): legs without a highlight are ridden as a passenger automatically

import { storage as defaultStorage } from '../state/storage.js';

const KEY = 'brs-network';

/** Average speed of a long-distance express over the real leg, halts included (game assumption: ~2,180 km in ~35 h). */
export const REAL_AVG_KMH = 62;
/** Trips leave at 06:00 (game assumption), so the first legs are in daylight. */
export const DEPART_MIN = 6 * 60;

/** Lighting preset (environment.js TIME_OF_DAY) for a clock time in minutes after midnight. */
export function timeOfDayAt(clockMin) {
  const h = (((clockMin / 60) % 24) + 24) % 24;
  if (h >= 5 && h < 10) return 'morning';
  if (h >= 10 && h < 16) return 'noon';
  if (h >= 16 && h < 19.5) return 'evening';
  return 'night';
}

/** "Day 2 · 03:40" */
export function formatClock(clockMin) {
  const day = Math.floor(clockMin / 1440) + 1;
  const m = Math.round(clockMin % 1440);
  return `Day ${day} · ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function createTrips(storage = defaultStorage) {
  let data = { v: 1, trip: null, driven: {}, savedRoutes: [] };
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || 'null');
    if (saved?.v === 1) {
      data = {
        v: 1,
        trip: saved.trip ?? null,
        driven: saved.driven ?? {},
        savedRoutes: Array.isArray(saved.savedRoutes) ? saved.savedRoutes : [],
      };
    }
  } catch {
    /* corrupt or unavailable: start fresh */
  }
  const save = () => {
    try {
      storage?.setItem(KEY, JSON.stringify(data));
    } catch {
      /* private mode / quota: the trip just won't persist */
    }
  };
  const advance = (how) => {
    const t = data.trip;
    if (!t || t.index >= t.legs.length) return null;
    const leg = t.legs[t.index];
    t.done[t.index] = how;
    t.clockMin += (leg.realKm / REAL_AVG_KMH) * 60;
    t.index += 1;
    // Highlights mode: ride the plain legs as a passenger (the clock still moves)
    while (t.highlights && t.index < t.legs.length && !t.legs[t.index].highlight) {
      t.done[t.index] = 'skipped';
      t.clockMin += (t.legs[t.index].realKm / REAL_AVG_KMH) * 60;
      t.index += 1;
    }
    save();
    return t;
  };

  return {
    get data() {
      return data;
    },
    /** The trip in progress, or null. */
    get trip() {
      return data.trip;
    },
    /** Custom connecting routes saved locally in this browser. */
    get savedRoutes() {
      return data.savedRoutes;
    },
    /** The leg to drive next, or null when the trip is complete. */
    get currentLeg() {
      const t = data.trip;
      return t && t.index < t.legs.length ? t.legs[t.index] : null;
    },
    get finished() {
      return !!data.trip && data.trip.index >= data.trip.legs.length;
    },
    /** Start a trip from a planner result (replaces any trip in progress); `highlights` drives only highlight legs (the first leg always is one). */
    start(plan, { highlights = false, name = null } = {}) {
      data.trip = {
        from: plan.from,
        to: plan.to,
        ...(Array.isArray(plan.stops) && plan.stops.length > 2 ? { stops: [...plan.stops] } : {}),
        ...(plan.hubNames ? { hubNames: { ...plan.hubNames } } : {}),
        ...(name ? { name } : {}),
        legs: plan.legs.map(({ id, from, to, realKm, highlight }) => ({ id, from, to, realKm, highlight: highlight ?? null })),
        index: 0,
        done: [],
        clockMin: DEPART_MIN,
        startedAt: Date.now(),
        highlights: !!highlights,
      };
      save();
      return data.trip;
    },
    /** Save a custom multi-stop / connecting route locally. */
    saveRoute({ id = null, name = '', stops = [], realKm = 0, legCount = 0 } = {}) {
      const cleanStops = [];
      for (const s of stops ?? []) {
        if (typeof s === 'string' && s && cleanStops.at(-1) !== s) cleanStops.push(s);
      }
      if (cleanStops.length < 2) return null;
      const routeId = id || `rt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const entry = {
        id: routeId,
        name: String(name ?? '').trim() || cleanStops.join(' → '),
        stops: cleanStops,
        realKm: Math.round(realKm || 0),
        legCount: Math.max(1, Math.round(legCount || 0)),
        createdAt: Date.now(),
      };
      const existingIdx = data.savedRoutes.findIndex((r) => r.id === routeId);
      if (existingIdx >= 0) data.savedRoutes[existingIdx] = { ...data.savedRoutes[existingIdx], ...entry };
      else data.savedRoutes = [entry, ...data.savedRoutes].slice(0, 24);
      save();
      return entry;
    },
    /** Rename an existing saved route. */
    renameSavedRoute(id, name) {
      const entry = data.savedRoutes.find((r) => r.id === id);
      if (!entry) return null;
      entry.name = String(name ?? '').trim() || entry.stops.join(' → ');
      save();
      return entry;
    },
    /** Delete a saved custom route. */
    deleteSavedRoute(id) {
      const before = data.savedRoutes.length;
      data.savedRoutes = data.savedRoutes.filter((r) => r.id !== id);
      if (data.savedRoutes.length === before) return false;
      save();
      return true;
    },
    /** The current leg was driven to the end (counts on the map). */
    completeLeg(id) {
      if (data.trip?.legs[data.trip.index]?.id !== id) return null;
      data.driven[id] = (data.driven[id] ?? 0) + 1;
      return advance('driven');
    },
    /** Ride the current leg as a passenger: the clock moves on, the map does not light up. */
    skipLeg() {
      return advance('skipped');
    },
    abandon() {
      data.trip = null;
      save();
    },
    /** Has this leg (either direction) ever been driven? */
    drivenEither(from, to) {
      const a = `net-${from}-${to}`.toLowerCase();
      const b = `net-${to}-${from}`.toLowerCase();
      return (data.driven[a] ?? 0) + (data.driven[b] ?? 0) > 0;
    },
  };
}
