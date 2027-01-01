// FB1 railway clock (docs/FEEDBACK_PLAN_2026-12.md): the time of day during a run.
// Train working follows the standard time set by the Government of India (GR 4.01); IRFCA faq-misc
// gives IST. The rules write times in 24-hour form ("1600 hours"), so the clock is 24-hour (game choice).
// Pure (no Three.js / React), tested with node --test.
//
// A run's clock = its start time + the seconds played this run (it ticks while standing at a platform too).
// Start time: on a Bharat Network trip leg, the trip clock; otherwise the lighting preset's own time
// (environment.js TIME_OF_DAY[...].clock: 07:10, 13:00, 17:50, 22:15).

export const DAY_S = 24 * 3600;

const wrap = (sec) => ((sec % DAY_S) + DAY_S) % DAY_S;

/**
 * Seconds after midnight when the run starts.
 * @param o { presetClock: seconds (TIME_OF_DAY[key].clock), tripClockMin: minutes since the trip began at midnight, or null }
 */
export function runStartClock({ presetClock, tripClockMin = null }) {
  if (Number.isFinite(tripClockMin)) return wrap(Math.round(tripClockMin * 60));
  return wrap(Number.isFinite(presetClock) ? presetClock : 0);
}

/** Time of day (seconds after midnight, 0 ≤ t < 86400) after `played` seconds of the run. */
export function clockAt(start, played) {
  return wrap(start + Math.max(0, played));
}

/**
 * New start time when the lighting preset changes mid-run, so the clock shows the preset's time from now on
 * (the light and the clock always agree).
 */
export function rebaseStart(presetClock, played) {
  return wrap(presetClock - Math.max(0, played));
}

/** "07:14:32" (24-hour, seconds rounded down so the clock never shows a second early). */
/**
 * FB5 sky clock (setting `dayCycle`: 'off' | 'real' | 'fast'). The light follows `base` + (played − `from`) × speed;
 * 'fast' runs the sky 10× quicker than the railway clock (game assumption), so it is kept apart from `railClock`.
 * `sky` = { base: seconds after midnight, from: `played` when base was set }.
 */
export const DAY_CYCLE_SPEED = { off: 0, real: 1, fast: 10 };
export function skyClockAt(sky, played, mode) {
  const v = sky.base + (played - sky.from) * (DAY_CYCLE_SPEED[mode] ?? 0);
  return ((v % DAY_S) + DAY_S) % DAY_S;
}

export function formatRailClock(sec) {
  const s = Math.floor(wrap(sec));
  const two = (n) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}
