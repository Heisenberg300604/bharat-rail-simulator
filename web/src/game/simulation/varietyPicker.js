// V4 variety picker (docs/CORRIDOR_VARIETY_PLAN.md). With Routing: Varied, one choice per run decides which routing events
// happen, instead of a separate 50 % dice per feature: from the events this run allows, it picks one, sometimes two, never none
// when at least one is possible, and prefers the ones this route has not shown in its last few runs. All numbers are game values.
//
// Events: 'departure' (FB7, leave from a loop platform), 'haltLoop' (FB9, + FB10's overtake when there is room), 'reception'
// (MT4, arrive in a loop), 'slowLine' (FB8 / V3). Pure: no Three.js, no React, no storage.

export const VARIETY = {
  events: ['departure', 'haltLoop', 'reception', 'slowLine'],
  secondChance: 0.35, // share of runs that get a second event, when another is possible
  remember: 4, // runs remembered per route
  recentWeight: 0.5, // each time an event appeared in the remembered runs, its weight is multiplied by this…
  lastWeight: 0.25, // …and by this as well if it appeared in the very last run
  wrongLineChance: 0.125, // owner, 2026-12-25: with Incidents: Occasional on a double line, about 1 run in 8 is wrong-line working
};

/** How much this route's recent runs (`history`: oldest first, each a list of events) favour `event` (1 = not seen lately). */
export function varietyWeight(event, history = []) {
  let w = 1;
  for (const run of history) if (run.includes(event)) w *= VARIETY.recentWeight;
  if (history.length && history[history.length - 1].includes(event)) w *= VARIETY.lastWeight;
  return w;
}

function weightedPick(list, history, rand) {
  const ws = list.map((e) => varietyWeight(e, history));
  let r = rand() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) {
    r -= ws[i];
    if (r < 0) return list[i];
  }
  return list[list.length - 1];
}

/**
 * This run's events: one picked from `possible` by weight, and a second (also by weight) in `secondChance` of runs.
 * Always rolls the dice three times, so the random stream does not depend on what is possible.
 * @returns [] when nothing is possible, else 1 or 2 events in VARIETY.events order
 */
export function pickVariety(possible = [], history = [], rand = Math.random) {
  const a = rand();
  const b = rand();
  const c = rand();
  const list = VARIETY.events.filter((e) => possible.includes(e));
  if (!list.length) return [];
  const first = weightedPick(list, history, () => a);
  const rest = list.filter((e) => e !== first);
  const out = [first];
  if (rest.length && b < VARIETY.secondChance) out.push(weightedPick(rest, history, () => c));
  return VARIETY.events.filter((e) => out.includes(e));
}

/** The route's history with this run's events added, keeping the last `remember` runs (a new array). */
export function rememberVariety(history = [], events = []) {
  return [...history, [...events]].slice(-VARIETY.remember);
}
