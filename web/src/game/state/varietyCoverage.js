// V1 corridor variety coverage (docs/CORRIDOR_VARIETY_PLAN.md): which routing events can happen on each route and network
// leg, measured by running the real run set-up (`resetJourney`) many times with Rich scenery, Routing: Varied and Traffic: Busy.
//
// Node only (it drives the game store, which needs `window`): used by `varietyCoverage.test.js` and
// `scripts/variety-report.mjs`. Math.random is replaced by a seeded stream for the measurement, so the result is the same on
// every run of the same code; it is put back afterwards.

/** The events counted per run. */
export const VARIETY_EVENTS = ['departure', 'reception', 'slowLine', 'haltLoop', 'overtake', 'crossing', 'meet'];

/** Every classic route and both directions of every Bharat Network leg. */
export function allRouteIds(ROUTE_DEFS, NETWORK, allLegs) {
  const ids = ROUTE_DEFS.map((d) => d.id);
  for (const { leg } of allLegs(NETWORK)) {
    ids.push(`net-${leg.from}-${leg.to}`.toLowerCase());
    ids.push(`net-${leg.to}-${leg.from}`.toLowerCase());
  }
  return ids;
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Measure every route in `ids`.
 * @param store  the game store module (gameStore.js)
 * @param runs   run set-ups per route
 * @returns [{ id, runs, counts: { event: n }, none, wrongLine }]
 *   counts = runs in which the event happened; none = runs with no routing event (meets not counted);
 *   wrongLine = whether Incidents: Wrong-line working finds a section on that route.
 */
export function measureVariety(store, ids, runs = 40) {
  const { game } = store;
  const keep = { ...game.settings };
  const random = Math.random;
  const out = [];
  try {
    for (const id of ids) {
      store.selectRoute(id);
      store.clearVarietyHistory?.(id); // V4: the picker remembers recent runs; every measurement starts afresh
      Math.random = seeded(seedOf(id));
      store.updateSettings({ scenery: 'rich', departure: 'varied', traffic: 'busy', quality: 'medium', incidents: 'off', muted: true });
      const counts = Object.fromEntries(VARIETY_EVENTS.map((e) => [e, 0]));
      let none = 0;
      for (let i = 0; i < runs; i++) {
        store.resetJourney();
        const got = {
          departure: !!game.departure,
          reception: !!game.reception,
          slowLine: !!game.slowLine,
          haltLoop: !!game.haltLoop,
          overtake: !!game.haltLoop?.overtake,
          crossing: !!game.crossing,
          meet: (game.aiTrains ?? []).some((t) => t.meet && t.state !== 'off'),
        };
        for (const e of VARIETY_EVENTS) if (got[e]) counts[e]++;
        if (!got.departure && !got.reception && !got.slowLine && !got.haltLoop && !got.crossing) none++;
      }
      store.updateSettings({ incidents: 'wrongLine' });
      store.resetJourney();
      const wrongLine = !!game.wrongLine;
      out.push({ id, runs, counts, none, wrongLine });
    }
  } finally {
    Math.random = random;
    store.updateSettings({ ...keep });
  }
  return out;
}

/** Which events a route offers: those seen in at least `min` runs, plus 'wrongLine'. */
export function offered(row, min = 1) {
  const list = VARIETY_EVENTS.filter((e) => row.counts[e] >= min);
  if (row.wrongLine) list.push('wrongLine');
  return list;
}

/** A plain-text table of the measurement (for the plan doc). */
export function varietyTable(rows) {
  const pct = (n, r) => `${Math.round((100 * n) / r.runs)}%`;
  const head = `| Route | ${VARIETY_EVENTS.join(' | ')} | wrongLine | none |`;
  const sep = `| --- | ${VARIETY_EVENTS.map(() => '---').join(' | ')} | --- | --- |`;
  const body = rows.map((r) => `| ${r.id} | ${VARIETY_EVENTS.map((e) => pct(r.counts[e], r)).join(' | ')} | ${r.wrongLine ? 'yes' : '–'} | ${pct(r.none, r)} |`);
  return [head, sep, ...body].join('\n');
}
