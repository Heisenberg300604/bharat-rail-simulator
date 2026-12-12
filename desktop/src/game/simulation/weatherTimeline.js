// LIVING_WORLD_PLAN L2 (D2): weather that changes during a run.
//
// Pure module (no Three.js, no React) so it is unit-tested. A timeline is a
// seeded list of keyframes { t, fog, rain, cloud, say }: t in seconds since
// the run started; fog/rain/cloud 0..1. `weatherAt(tl, t)` eases between them.
//
// Real-world basis (docs/LIVING_WORLD_PLAN.md §5):
// - IMD: dense fog over the Indo-Gangetic plain forms mainly at night and in
//   the early morning in winter; IMD grades it by visibility (dense 50–200 m).
// - IMD bulletins: the Konkan coast and the Western Ghats get heavy to very heavy
//   south-west monsoon rain (June–September); Bengal and the east coast are wet too.
// GAME ASSUMPTIONS (labelled): which climate each biome gets, and that a whole
// day's changes are squeezed into one 15–40 minute run (fog lifts in minutes,
// not hours; a shower lasts 2–5 minutes).

/** Climate profile per scenery biome (game assumption). */
export const BIOME_CLIMATE = {
  plains: 'winter', // Indo-Gangetic plain: winter fog
  ravines: 'dry',
  scrub: 'dry',
  blacksoil: 'dry',
  plateau: 'dry',
  forest: 'monsoon',
  ghats: 'monsoon',
  konkan: 'monsoon',
  coastal: 'monsoon',
  bengal: 'monsoon',
  delta: 'monsoon',
  odisha: 'monsoon',
};
/** Routes whose biome would say otherwise (game assumption): the Gatimaan corridor is dry and hazy. */
export const ROUTE_CLIMATE = { gatimaan: 'dry' };

export function climateFor(routeId, biome) {
  return ROUTE_CLIMATE[routeId] ?? BIOME_CLIMATE[biome] ?? 'dry';
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MIN = 60;

/**
 * Build a run's weather. `timeKey` is the run's time of day (morning, noon,
 * evening, night); `lengthS` how far ahead to plan (the timeline holds its last
 * keyframe after that).
 */
export function createWeatherTimeline({ seed = 1, climate = 'dry', timeKey = 'noon', lengthS = 90 * MIN } = {}) {
  const r = rng(seed);
  const between = (a, b) => a + (b - a) * r();
  const keys = [];
  let t = 0;
  let cur = { fog: 0, rain: 0, cloud: 0 };
  // hold the current weather for `hold` s, then ease to `next` over `ease` s
  const go = (hold, ease, next, say = null) => {
    t += hold;
    keys.push({ t, ...cur, say: null });
    t += ease;
    cur = { ...cur, ...next };
    keys.push({ t, ...cur, say });
  };
  const start = (w) => {
    cur = { fog: 0, rain: 0, cloud: 0, ...w };
    keys.push({ t: 0, ...cur, say: null });
  };

  // a monsoon cycle: broken cloud → clouds build → a shower → it eases → clearing
  const shower = (heavy) => {
    go(between(2, 5) * MIN, between(1.5, 2.5) * MIN, { cloud: between(0.85, 1) }, 'clouds');
    go(between(0.5, 1.5) * MIN, between(0.8, 1.4) * MIN, { rain: heavy ? between(0.8, 1) : between(0.35, 0.6), fog: 0.1 }, 'rain');
    if (heavy && r() < 0.6) go(between(1, 2) * MIN, 0.5 * MIN, { rain: 1 }, null);
    go(between(1.5, 4) * MIN, between(1, 2) * MIN, { rain: between(0.1, 0.2) }, 'easing');
    go(between(0.5, 1.5) * MIN, between(1.5, 3) * MIN, { rain: 0, fog: 0, cloud: between(0.35, 0.6) }, 'clearing');
  };

  if (climate === 'winter') {
    if (timeKey === 'morning' || timeKey === 'night') {
      const dense = between(0.85, 1);
      if (timeKey === 'morning') {
        // starts in fog that lifts through the morning
        start({ fog: dense, cloud: 0.3 });
        go(between(3, 6) * MIN, between(3, 5) * MIN, { fog: between(0.4, 0.55) }, 'thinning');
        go(between(2, 4) * MIN, between(3, 5) * MIN, { fog: between(0.05, 0.15), cloud: between(0.1, 0.3) }, 'lifted');
      } else {
        // a clear night, then fog forms and stays
        start({ fog: between(0.1, 0.2), cloud: 0.1 });
        go(between(3, 7) * MIN, between(3, 5) * MIN, { fog: between(0.5, 0.6) }, 'fogForming');
        go(between(1, 3) * MIN, between(2, 4) * MIN, { fog: dense }, 'fogDense');
      }
    } else {
      // winter day: haze, and sometimes the rain of a western disturbance
      start({ fog: between(0.15, 0.3), cloud: between(0.1, 0.3) });
      if (r() < 0.3) shower(false);
      else go(between(5, 8) * MIN, between(3, 5) * MIN, { fog: timeKey === 'evening' ? between(0.4, 0.55) : between(0.05, 0.15) }, timeKey === 'evening' ? 'haze' : null);
    }
  } else if (climate === 'monsoon') {
    start({ cloud: between(0.4, 0.65), rain: r() < 0.3 ? between(0.3, 0.5) : 0 });
    if (cur.rain > 0) go(between(1.5, 3) * MIN, between(1, 2) * MIN, { rain: 0, cloud: 0.5 }, 'clearing');
    while (t < lengthS) shower(r() < 0.55);
  } else {
    // dry: dust haze, clouds come and go, a rare light shower
    start({ fog: between(0.15, 0.3), cloud: between(0, 0.25) });
    if (r() < 0.15) shower(false);
    go(between(4, 8) * MIN, between(3, 5) * MIN, { cloud: between(0.2, 0.5), fog: timeKey === 'evening' ? between(0.35, 0.5) : between(0.15, 0.3) }, timeKey === 'evening' ? 'haze' : null);
  }
  return { climate, keys };
}

const ease = (x) => x * x * (3 - 2 * x);

/** Weather at time t (s since the run started): { fog, rain, cloud }. Holds the ends. */
export function weatherAt(tl, t, out = {}) {
  const k = tl.keys;
  let i = 0;
  while (i < k.length - 1 && k[i + 1].t <= t) i++;
  const a = k[i];
  const b = k[Math.min(i + 1, k.length - 1)];
  const u = b.t > a.t ? ease(Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)))) : 0;
  out.fog = a.fog + (b.fog - a.fog) * u;
  out.rain = a.rain + (b.rain - a.rain) * u;
  out.cloud = a.cloud + (b.cloud - a.cloud) * u;
  return out;
}

/** What the crew is told when a change begins (null = nothing to say). */
export const WEATHER_SAY = {
  clouds: 'Clouds building up ahead',
  rain: 'Rain moving in — wet rail, brake early, sand if the wheels slip',
  easing: 'Rain easing off',
  clearing: 'Skies clearing',
  thinning: 'The fog is thinning',
  lifted: 'Fog has lifted',
  fogForming: 'Fog forming — visibility dropping',
  fogDense: 'Dense fog — Railway Board fog rule: 75 km/h at most, at your judgement',
  haze: 'Haze building up',
};

/** Messages whose change begins in (t0, t1]: the toasts to show this frame. */
export function weatherNews(tl, t0, t1) {
  const out = [];
  const k = tl.keys;
  // a change "begins" at the keyframe before the one that carries `say`
  for (let i = 1; i < k.length; i++) {
    const s = k[i].say;
    if (s && k[i - 1].t > t0 && k[i - 1].t <= t1) out.push(WEATHER_SAY[s] ?? s);
  }
  return out;
}

/**
 * Environment numbers for a live weather mix (blend of the fixed Clear, Dense
 * fog and Monsoon rain presets in world/environment.js). Visibility comes from
 * whichever is thicker: fog (Clear → 240 m) or rain (→ 650 m), on a log scale.
 */
export function weatherParams({ fog = 0, rain = 0, cloud = 0 }) {
  const logLerp = (a, b, k) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * k);
  const fogFar = Math.min(logLerp(4000, 240, fog), logLerp(4000, 650, rain));
  const fogNear = Math.min(logLerp(300, 8, fog), logLerp(300, 40, rain));
  return {
    fog,
    rain,
    cloud,
    fogNear,
    fogFar,
    sunScale: (1 - 0.7 * fog) * (1 - 0.75 * rain) * (1 - 0.45 * cloud * cloud * (1 - rain)), // full rain = the fixed Monsoon preset
    hemiScale: (1 + 0.15 * fog) * (1 - 0.2 * rain) * (1 - 0.08 * cloud * (1 - rain)),
    haze: Math.min(1, Math.max(0.85 * fog, 0.55 * rain, 0.22 * cloud * cloud)),
    halo: 1 + 1.2 * fog + 0.5 * rain,
    rainTint: rain + fog > 0 ? rain / (rain + fog) : 0,
  };
}

/** GR 9.02(3): is the line ahead hidden? (fog thick enough for well under ~600 m, or real rain) */
export const viewHidden = (w) => w.fog > 0.65 || w.rain > 0.3;
