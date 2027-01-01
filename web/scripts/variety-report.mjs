// V1 corridor variety report (docs/CORRIDOR_VARIETY_PLAN.md). Run by hand from web/:
//   node scripts/variety-report.mjs              → summary + table (Markdown) on stdout
//   node scripts/variety-report.mjs --baseline   → also rewrites src/game/state/varietyBaseline.json
// Rewrite the baseline only when a change is MEANT to add or remove an event somewhere; varietyCoverage.test.js fails when a
// route loses an event the baseline lists.
import { writeFileSync } from 'node:fs';

globalThis.window ??= globalThis;
const store = await import('../src/game/state/gameStore.js');
const { ROUTE_DEFS } = await import('../src/game/routes/index.js');
const { NETWORK } = await import('../src/game/network/indiaNetwork.js');
const { allLegs } = await import('../src/game/network/planner.js');
const { measureVariety, allRouteIds, offered, varietyTable, VARIETY_EVENTS } = await import('../src/game/state/varietyCoverage.js');

const RUNS = 40;
const BASELINE_MIN = 3; // an event must show in at least this many of the 40 runs to be listed (keeps rare ones out)
const rows = measureVariety(store, allRouteIds(ROUTE_DEFS, NETWORK, allLegs), RUNS);
const legs = rows.filter((r) => r.id.startsWith('net-'));
const can = (e) => legs.filter((r) => (e === 'wrongLine' ? r.wrongLine : r.counts[e] > 0)).length;
const avgNone = Math.round((100 * legs.reduce((a, r) => a + r.none, 0)) / (RUNS * legs.length));
console.log(`Legs: ${legs.length}. Can happen on: ${[...VARIETY_EVENTS, 'wrongLine'].map((e) => `${e} ${can(e)}`).join(', ')}.`);
console.log(`Runs with no routing event on the legs: ${avgNone} % on average.\n`);
console.log(varietyTable(rows));
if (process.argv.includes('--baseline')) {
  const base = Object.fromEntries(rows.map((r) => [r.id, offered(r, BASELINE_MIN)]));
  writeFileSync(new URL('../src/game/state/varietyBaseline.json', import.meta.url), JSON.stringify({ runs: RUNS, min: BASELINE_MIN, routes: base }, null, 1) + '\n');
  console.log('\nBaseline written.');
}
process.exit(0);
