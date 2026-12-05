// Bharat Network trips (docs/NETWORK_PLAN.md, phase N4): the trip you are on,
// legs driven or skipped, and a clock that carries over from leg to leg (night
// falls somewhere around Itarsi). Kept in localStorage; nothing leaves the
// browser. A storage object can be passed in for tests.
//
//   brs-network  { v: 1, trip: Trip | null, driven: { "<legId>": count } }
//   Trip         { from, to, legs: [{ id, from, to, realKm, highlight }], index, done: [ 'driven' | 'skipped' ], clockMin, startedAt, highlights }
//   highlights: true = Highlights mode (N7): legs without a highlight are ridden as a passenger automatically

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

export function createTrips(storage = globalThis.localStorage) {
  let data = { v: 1, trip: null, driven: {} };
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || 'null');
    if (saved?.v === 1) data = { v: 1, trip: saved.trip ?? null, driven: saved.driven ?? {} };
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
    /** The leg to drive next, or null when the trip is complete. */
    get currentLeg() {
      const t = data.trip;
      return t && t.index < t.legs.length ? t.legs[t.index] : null;
    },
    get finished() {
      return !!data.trip && data.trip.index >= data.trip.legs.length;
    },
    /** Start a trip from a planner result (replaces any trip in progress); `highlights` drives only highlight legs (the first leg always is one). */
    start(plan, { highlights = false } = {}) {
      data.trip = {
        from: plan.from,
        to: plan.to,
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
