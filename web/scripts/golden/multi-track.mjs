#!/usr/bin/env node
// multi-track.mjs — golden data for the mobile port of MT1–MT4 and the neutral section: the extra running
// lines and crossovers (world/trackLayout.js), loop-line reception (simulation/reception.js), which part of an
// extra-line train stands on a main line (simulation/aiTraffic.js mainSpan) and where each leg's neutral
// section and its boards lie (world/neutralSection.js).
// Usage: cd web && node scripts/golden/multi-track.mjs   → ../shared/golden-tests/multi-track.json
// Every value is computed by the web modules; the whole loop with extra trains and a reception is recorded in
// recorded-run.mjs (run 'rich-reception-long-rake').
import { writeFileSync, mkdirSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(out, { recursive: true });
const AR = await import('../../src/game/routes/activeRoute.js');
const L = await import('../../src/game/world/trackLayout.js');
const { yardTrackSpans } = await import('../../src/game/routes/buildRoute.js');
const { DOWN_LINE_OFFSET } = await import('../../src/game/routes/stationLayouts.js');
const { planReception, receptionOffset, crossoverAvoid, crossoverJoints } = await import('../../src/game/simulation/reception.js');
const { createAiTrains, stepAiTrains, mainSpan } = await import('../../src/game/simulation/aiTraffic.js');
const { pickNeutralSection, neutralSectionBoards } = await import('../../src/game/world/neutralSection.js');
const { COACH_TYPES, locoLength } = await import('../../src/game/config/gameConfig.js');

// gameStore.js lengthOfAiTrain
const lengthOf = (def) => {
  const ct = COACH_TYPES[def.type] || COACH_TYPES.lhb;
  const van = def.type === 'boxn' ? (ct.gap ?? 0.5) + COACH_TYPES.bvzi.length : 0;
  return locoLength(def.loco ?? 'wap7') + def.coaches * (ct.length + (ct.gap ?? 0.5)) + van;
};
const lineRow = (l) => {
  const s = [];
  const offset = [];
  for (let i = 0; i <= 40; i++) {
    const x = l.from + ((l.to - l.from) * i) / 40;
    s.push(x);
    offset.push(l.offsetAt(x));
  }
  return { id: l.id, from: l.from, to: l.to, s, offset };
};

const ids = readdirSync(join(here, '..', '..', '..', 'shared', 'routes')).filter((f) => f.startsWith('net-')).map((f) => f.slice(0, -5)).sort();
const routes = [];
for (const id of ids) {
  if (!AR.setActiveRoute(id) && AR.routeId !== id) throw new Error('route not active: ' + id);
  const R = AR.ROUTE;
  const ns = pickNeutralSection(R.geometry, R);
  const dest = AR.JOURNEY.destinationId;
  const plans = [];
  // the reception of a short, a usual and a long train, drawn (rand 0) and not drawn (rand 0.5)
  for (const [trainLength, rand] of [[220, 0], [420, 0], [640, 0], [420, 0.5]]) {
    const stop = AR.JOURNEY.stops[AR.JOURNEY.stops.length - 1];
    const rearAt = stop.marker - trainLength;
    const rec = planReception({
      double: !!R.double, stations: AR.STATIONS, destinationId: dest, yardSpans: yardTrackSpans(R), avoid: crossoverAvoid(R),
      parkedLines: new Set((R.parkedTrains ?? []).map((p) => p.line)), rand: () => rand,
      fits: (y) => {
        const l = L.lines.find((x) => x.id === `${y.station.id}-${y.track.id}`);
        return !!l && rearAt > y.fanStart && Math.abs(l.offsetAt(rearAt) - DOWN_LINE_OFFSET) >= 4.5;
      },
    });
    const row = { trainLength, rand, on: !!rec, lineId: '', platform: '', side: 0, lat: 0, xFrom: 0, xTo: 0, limitTo: 0, joints: [], s: [], offset: [] };
    if (rec) {
      Object.assign(row, { lineId: rec.lineId, platform: rec.platform ?? '', side: rec.side, lat: rec.lat, xFrom: rec.xFrom, xTo: rec.xTo, limitTo: rec.limitTo, joints: crossoverJoints({ from: rec.xFrom, to: rec.xTo }, DOWN_LINE_OFFSET) });
      const at = receptionOffset(rec, DOWN_LINE_OFFSET, L.lines.find((x) => x.id === rec.lineId).offsetAt);
      for (let i = 0; i <= 30; i++) {
        const x = rec.xFrom + ((stop.marker - rec.xFrom) * i) / 30;
        row.s.push(x);
        row.offset.push(at(x));
      }
    }
    plans.push(row);
  }
  // the extra trains, stepped at 0.5 s for 900 s with the player held at the start, then far ahead (they vanish)
  const trains = createAiTrains(AR.EXTRA_TRAFFIC ?? [], lengthOf);
  const traffic = trains.map((t) => ({ id: t.id, line: t.line ?? 0, dir: t.dir, length: t.length, t: [], front: [], speed: [], state: [], onMain: [], lo: [], hi: [] }));
  const front0 = AR.JOURNEY.startDistance;
  for (let k = 0; k <= 1800; k++) {
    const t = k * 0.5;
    const playerFront = t < 800 ? front0 : front0 + 60000;
    if (k % 100 === 0)
      trains.forEach((tr, i) => {
        const x = traffic[i];
        const sp = mainSpan(tr, R.extraLines[tr.line], [0, 0]);
        x.t.push(t);
        x.front.push(tr.front);
        x.speed.push(tr.speed);
        x.state.push(tr.state);
        x.onMain.push(sp ? 1 : 0);
        x.lo.push(sp ? sp[0] : 0);
        x.hi.push(sp ? sp[1] : 0);
      });
    stepAiTrains(trains, 0.5, t, { limits: AR.SPEED_LIMITS, playerFront });
  }
  routes.push({
    id, hasNeutral: ns != null, neutral: ns ?? 0, extraLines: L.extraLines.map(lineRow), crossovers: L.crossoverLines.map(lineRow), plans, traffic, playerFront0: front0,
  });
}
const boards = [2000, 7340].map((s) => ({ s, boards: neutralSectionBoards(s) }));
const r = (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(11)) : v);
const file = join(out, 'multi-track.json');
writeFileSync(file, JSON.stringify({ _generated: 'web/scripts/golden/multi-track.mjs', routes, boards }, r));
console.log(`multi-track.json: ${routes.length} legs, ${routes.filter((x) => x.hasNeutral).length} neutral sections, ${routes.reduce((n, x) => n + x.extraLines.length, 0)} extra lines, ${routes.reduce((n, x) => n + x.traffic.length, 0)} trains on them, ${routes.reduce((n, x) => n + x.plans.filter((p) => p.on).length, 0)} receptions`);
