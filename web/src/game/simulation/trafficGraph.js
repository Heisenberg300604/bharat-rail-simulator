// FB3 traffic density (docs/FEEDBACK_PLAN_2026-12.md §3.9): extra AI trains on the down main of a double line.
// Setting `traffic`: 'light' (today's trains only, the default) | 'busy' | 'real'.
//
// A real double line carries about 60 trains each way a day (Lok Sabha Railway Convention Committee report, 2001,
// on IRFCA), one every 15–25 minutes, which over a 15–30 minute run is about what 'light' already shows. 'busy' and
// 'real' therefore COMPRESS TIME (game assumption), as the condensed routes compress distance. 'real' uses the mix
// of a saturated trunk section, about half goods trains. The headways, types and speeds below are game assumptions.
//
// The planned trains are made once per route (stable composition, so the drawn vehicles can be built at route
// load) and tagged with the level they belong to; `trafficForRun` picks this run's trains and jitters their times.
// Pure (no Three.js / React), tested with node --test.

export const TRAFFIC_LEVELS = ['light', 'busy', 'real'];

/** Seconds between down departures during the run (± 30 %), and the share of goods trains. Game assumptions. */
export const TRAFFIC = {
  busy: { every: 240, goods: 0.35 },
  real: { every: 150, goods: 0.5 },
};
/** Planned trains keep this far behind the rear of the train ahead (stands in for the automatic signals ahead; game assumption). */
export const FOLLOW_GAP_M = 150;
/** A train appears only this far from the player (out of sight), as in aiTraffic.js. */
const OUT_OF_SIGHT_M = 2500;

/** Small seeded random stream (mulberry32). */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable 32-bit seed from a text. */
export function seedOf(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

const pick = (rand, list) => list[Math.floor(rand() * list.length) % list.length];
const between = (rand, a, b) => Math.round(a + (b - a) * rand());

/**
 * One train of a kind. `V` = the route's line speed (km/h).
 * kinds: express (blue ICF), superfast (red LHB), shatabdi (blue LHB chair cars), passenger (ICF, calls at every halt),
 * goods (WAG-9 + BOXN), diesel (WDM-3D + blue ICF), vandeBharat (8-car trainset). The last two only on 'real'.
 */
function trainOf(kind, rand, V, haltIds) {
  switch (kind) {
    case 'superfast':
      return { type: 'lhb', livery: 'lhb', coaches: between(rand, 14, 18), maxKmh: Math.min(V, 130) };
    case 'shatabdi':
      return { type: 'lhb', livery: 'lhbBlue', coaches: between(rand, 12, 16), maxKmh: Math.min(V, 130) };
    case 'passenger':
      return { type: 'icf', livery: 'icfBlue', coaches: between(rand, 10, 14), maxKmh: Math.min(V, 100), ...(haltIds.length ? { haltAt: haltIds, dwell: 30 } : {}) };
    case 'goods':
      return { type: 'boxn', livery: 'boxn', loco: 'wag9', coaches: between(rand, 30, 40), maxKmh: Math.min(V, 65) };
    case 'diesel':
      return { type: 'icf', livery: 'icfBlue', loco: 'wdm3d', coaches: between(rand, 12, 16), maxKmh: Math.min(V, 110) };
    case 'vandeBharat':
      return { type: 'vb', livery: 'vandeBharat', loco: 'vb', rearCab: 'vb', coaches: 6, maxKmh: Math.min(V, 130) };
    default:
      return { type: 'icf', livery: 'icfBlue', coaches: between(rand, 12, 16), maxKmh: Math.min(V, 110) };
  }
}

const PASSENGER_KINDS = { busy: ['express', 'superfast', 'passenger', 'shatabdi'], real: ['express', 'superfast', 'passenger', 'diesel', 'vandeBharat'] };

/**
 * The planned trains of a double-line route, for every level above 'light'.
 * @param o { id, length, stations: [{ id, platformStart, platformEnd }], V (km/h), runSeconds (the working timetable's run), startDistance }
 * @returns aiTrain defs (as in routes/*.js) with `level: 'busy' | 'real'`, `planned: true`, `vanish: true`
 */
export function planTraffic({ id, length, stations, V, runSeconds, startDistance }) {
  const rand = seededRandom(seedOf(`${id}:traffic`));
  const origin = stations[0];
  const haltIds = stations.slice(1, -1).map((st) => st.id);
  const startFront = length - 120;
  const out = [];
  let n = 0;
  for (const level of ['busy', 'real']) {
    const { every, goods } = TRAFFIC[level];
    const add = (base, extra) => {
      const goodsTrain = base.type === 'boxn';
      out.push({
        id: `${level}-${++n}`,
        ...base,
        startFront,
        // passenger trains run to the origin's down platform; a goods waits at the origin's outer signal
        stopFront: goodsTrain ? origin.platformEnd + 400 : origin.platformStart + 12,
        level,
        planned: true,
        vanish: true,
        ...extra,
      });
    };
    // one train already running far ahead when the run begins (appears out of sight, at once)
    const aheadMin = startDistance + OUT_OF_SIGHT_M + 300;
    if (startFront - aheadMin > 800) {
      const kind = rand() < goods ? 'goods' : pick(rand, PASSENGER_KINDS[level]);
      add(trainOf(kind, rand, V, haltIds), { appear: 'start', departAt: 0, startFront: between(rand, aheadMin, startFront) });
    }
    // then one every `every` seconds (± 30 %) from the far end, until the run is over
    for (let t = every * (0.4 + 0.4 * rand()); t < runSeconds + 60; t += every * (0.7 + 0.6 * rand())) {
      const kind = rand() < goods ? 'goods' : pick(rand, PASSENGER_KINDS[level]);
      add(trainOf(kind, rand, V, haltIds), { departAt: Math.round(t) });
    }
  }
  return out;
}

/**
 * FB4 platform meets (Busy / Trunk line only; game assumptions): a down train stands at the down platform of a halt
 * as the player runs in and leaves `leaveAfter` seconds after the player has stopped there, or at the latest
 * `latePad` seconds after the player's booked arrival, so it never blocks the line. It appears, standing, only while
 * the player is out of sight and no more than `appearM` away (so trains behind it queue for minutes, not the whole run),
 * or at the start of the run.
 */
export const MEET = { share: { busy: 0.5, real: 0.65 }, leaveAfter: [8, 14], latePad: 180, appearM: 4500, leadM: 1500, holdM: 1500, approachM: 1000 };
// A meet appears standing once the player is within appearM + leadM (6 km) and its platform is clear, never closer than 2.5 km
// (out of sight); from appearM + holdM out, trains that would start behind it hold back so the trains already running through the
// station can clear it. 2026-12-25, all routes and legs, both levels (scratch run): 274 of 283 meets appear (224 before), and the
// player passes 8–10 % fewer running trains (a meet standing longer holds up the trains behind it) — about as many trains seen in all.
// At the destination the run ends as the player stops, so its meet train pulls out when the player is `approachM`
// from its front and passes the player on the way in (owner, 2026-12-24: every double-line route has one).

/**
 * One meet train per intermediate halt of a double line (fixed per route, so the drawn vehicles can be built at
 * route load); `trafficForRun` picks which of them run. Each fits its halt's platform.
 * @param o { id, stations (built), stops (journey stops with `scheduled`), V }
 */
export function planMeets({ id, stations, stops, V }) {
  const rand = seededRandom(seedOf(`${id}:meets`));
  const origin = stations[0];
  const out = [];
  stops.forEach((stop) => {
    const st = stations.find((s) => s.id === stop.stationId);
    if (!st) return;
    const kind = pick(rand, ['express', 'superfast', 'passenger']);
    const base = trainOf(kind, rand, V, []);
    const fit = Math.floor((st.platformEnd - st.platformStart - 24 - 22) / 24.5); // loco + coaches within the platform
    if (fit < 4) return;
    const lower = stations.filter((s) => s !== origin && s.platformStart < st.platformStart && stops.some((x) => x.stationId === s.id));
    out.push({
      id: `meet-${st.id}`,
      ...base,
      coaches: Math.min(base.coaches, fit),
      ...(kind === 'passenger' && lower.length ? { haltAt: lower.map((s) => s.id), dwell: 30 } : { haltAt: undefined }),
      startFront: st.platformStart + 12,
      stopFront: origin.platformStart + 12,
      departAt: 0,
      meet: {
        station: st.id,
        leaveAfter: MEET.leaveAfter[0] + (MEET.leaveAfter[1] - MEET.leaveAfter[0]) * rand(),
        latestAt: (stop.scheduled ?? 0) + MEET.latePad,
        ...(stop.final ? { approach: MEET.approachM } : {}),
      },
      level: 'busy',
      planned: true,
      vanish: true,
    });
  });
  return out;
}

/** The level actually used: the Low preset is capped at 'busy', Ultra Low at 'light' (performance). */
export function effectiveLevel(level, quality) {
  const want = TRAFFIC_LEVELS.includes(level) ? level : 'light';
  if (quality === 'ultraLow') return 'light';
  if (quality === 'low' && want === 'real') return 'busy';
  return want;
}

/** Is a planned train part of this level? ('real' includes the 'busy' trains.) */
export function inLevel(def, level) {
  if (!def.planned) return true;
  if (level === 'busy') return def.level === 'busy';
  return level === 'real';
}

/**
 * This run's version of the defs: trains outside the level get `off: true` (never step, never drawn); planned
 * trains get their departure jittered by ±15 % from `rand` (a new stream each run). Base trains are untouched.
 */
export function trafficForRun(defs, level, rand) {
  // FB4: about MEET.share of the halts get a standing train this run (at least one)
  const meets = level === 'light' ? [] : defs.filter((d) => d.meet && inLevel(d, level));
  const want = meets.length ? Math.max(1, Math.round(meets.length * (MEET.share[level] ?? 0.5))) : 0;
  const chosen = new Set(
    meets
      .map((d) => [rand(), d.id])
      .sort((a, b) => a[0] - b[0])
      .slice(0, want)
      .map((x) => x[1]),
  );
  return defs.map((def) => {
    if (!def.planned) return def;
    if (!inLevel(def, level)) return { ...def, off: true };
    if (def.meet) return chosen.has(def.id) ? def : { ...def, off: true };
    return def.appear === 'start' ? def : { ...def, departAt: Math.round(def.departAt * (0.85 + 0.3 * rand())) };
  });
}
