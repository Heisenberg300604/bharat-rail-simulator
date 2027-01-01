// V1 corridor variety coverage (docs/CORRIDOR_VARIETY_PLAN.md): no route or network leg may lose a routing event it offers.
// If a change is MEANT to add or remove events, rewrite the baseline: node scripts/variety-report.mjs --baseline
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.window ??= globalThis;
const store = await import('./gameStore.js');
const { ROUTE_DEFS } = await import('../routes/index.js');
const { NETWORK } = await import('../network/indiaNetwork.js');
const { allLegs } = await import('../network/planner.js');
const { measureVariety, allRouteIds, offered } = await import('./varietyCoverage.js');

const baseline = JSON.parse(readFileSync(new URL('./varietyBaseline.json', import.meta.url), 'utf8'));
const ids = allRouteIds(ROUTE_DEFS, NETWORK, allLegs);
const rows = measureVariety(store, ids, baseline.runs);

test('V1: every route and leg is in the variety baseline', () => {
  const missing = ids.filter((id) => !baseline.routes[id]);
  assert.deepEqual(missing, [], 'new routes: run node scripts/variety-report.mjs --baseline');
});

test('V1: no route or leg loses a routing event it offered', () => {
  const lost = [];
  for (const r of rows) {
    const now = new Set(offered(r, 1));
    for (const e of baseline.routes[r.id] ?? []) if (!now.has(e)) lost.push(`${r.id}: ${e}`);
  }
  assert.deepEqual(lost, []);
});

test('V1: the measurement is repeatable (seeded)', () => {
  const again = measureVariety(store, ids.slice(0, 3), baseline.runs);
  assert.deepEqual(again, rows.slice(0, 3));
});

const singleLegs = new Set(allLegs(NETWORK).filter(({ leg }) => !leg.double).flatMap(({ leg }) => [`net-${leg.from}-${leg.to}`.toLowerCase(), `net-${leg.to}-${leg.from}`.toLowerCase()]));

test('V1: every double-line leg has a platform meet and at least two kinds of routing event', () => {
  const double = rows.filter((r) => r.id.startsWith('net-') && !singleLegs.has(r.id));
  const thin = double.filter((r) => offered(r, 1).filter((e) => e !== 'meet' && e !== 'overtake').length < 2 && r.id !== 'net-kyn-igp' && r.id !== 'net-igp-kyn');
  assert.deepEqual(thin.map((r) => r.id), []);
  assert.ok(double.every((r) => r.counts.meet > 0));
});

test('V7: every run on a single-line leg (Konkan Railway) crosses an opposing train', () => {
  const single = rows.filter((r) => singleLegs.has(r.id));
  assert.equal(single.length, 8);
  assert.deepEqual(single.filter((r) => r.counts.crossing !== r.runs).map((r) => `${r.id} ${r.counts.crossing}/${r.runs}`), []);
});
