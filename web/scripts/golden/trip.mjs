#!/usr/bin/env node
// trip.mjs — golden data for the mobile port of the Bharat Network TRIP (web/src/game/network/trip.js:
// timeOfDayAt, formatClock, createTrips start / completeLeg / skipLeg with its clock and Highlights mode)
// -> mobile Scripts/Network/NetworkTripManager.cs.
//
// Usage: cd web && node scripts/golden/trip.mjs
//
// Imports the REAL web modules (trip.js, planner.js, indiaNetwork.js), plans real trips with planTrip /
// planConnectingTrip, plays scripted sequences of "drive" (completeLeg of the current leg) and "skip"
// (skipLeg) on a trip store backed by an in-memory storage, and records the trip after every step.
// Writes ../shared/golden-tests/trip.json; copy it to mobile/Assets/Tests/EditMode/TestData/ (the C# test
// TripGoldenTests.cs reads it from there). Every expected value is COMPUTED here, never typed.
//
// JsonUtility cannot read null or arrays of arrays: done[] is a flat string array per step.
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

const { createTrips, timeOfDayAt, formatClock, REAL_AVG_KMH, DEPART_MIN } = await import('../../src/game/network/trip.js');
const { planConnectingTrip } = await import('../../src/game/network/planner.js');
const { NETWORK } = await import('../../src/game/network/indiaNetwork.js');

const sig = (x, n = 12) => Number(x.toPrecision(n));

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

// clock samples: whole days, the preset boundaries (05:00, 10:00, 16:00, 19:30) on both sides, later days
const clocks = [];
for (const base of [0, 1440, 2880]) {
  for (const m of [0, 1, 299.5, 300, 359, 360, 599.9, 600, 959, 960, 1169, 1170, 1171, 1380, 1439.4, 1439.6]) clocks.push(base + m);
}
clocks.push(377.4193548, 6 * 60 + 195 / 62 * 60, 1234.5678);

const out = {
  _generated: new Date().toISOString(),
  _source: 'web/scripts/golden/trip.mjs (web/src/game/network/trip.js)',
  realAvgKmh: REAL_AVG_KMH,
  departMin: DEPART_MIN,
  clocks: clocks.map((c) => ({ clockMin: c, timeOfDay: timeOfDayAt(c), formatted: formatClock(c) })),
  scenarios: [],
};

// stops, highlights mode, and the actions; actions run until the list ends or the trip is finished
const SCENARIOS = [
  { name: 'NDLS-MAS drive all', stops: ['NDLS', 'MAS'], highlights: false, actions: ['drive', 'drive', 'skip', 'drive', 'skip', 'skip', 'drive', 'drive', 'drive', 'drive'] },
  { name: 'NDLS-MAS highlights', stops: ['NDLS', 'MAS'], highlights: true, actions: ['drive', 'drive', 'drive', 'drive', 'drive', 'drive'] },
  { name: 'MAS-NDLS skip first', stops: ['MAS', 'NDLS'], highlights: false, actions: ['skip', 'drive', 'drive'] },
  { name: 'HWH-CSMT highlights', stops: ['HWH', 'CSMT'], highlights: true, actions: ['skip', 'drive', 'drive', 'drive', 'drive'] },
  { name: 'NDLS-BPL-MAS connecting', stops: ['NDLS', 'BPL', 'MAS'], highlights: true, actions: ['drive', 'drive', 'drive', 'drive', 'drive'] },
  { name: 'CSMT-PUNE one leg', stops: ['CSMT', 'PUNE'], highlights: false, actions: ['drive'] },
];

for (const sc of SCENARIOS) {
  const plan = planConnectingTrip(NETWORK, sc.stops);
  if (!plan) throw new Error('no plan for ' + sc.stops.join('-'));
  const trips = createTrips(memoryStorage());
  const t0 = trips.start(plan, { highlights: sc.highlights });
  const snap = (action) => {
    const t = trips.trip;
    return {
      action,
      index: t.index,
      clockMin: sig(t.clockMin),
      timeOfDay: timeOfDayAt(t.clockMin),
      formatted: formatClock(t.clockMin),
      finished: trips.finished,
      currentLeg: trips.currentLeg?.id ?? '',
      done: t.done.map((d) => d ?? ''),
    };
  };
  const steps = [snap('start')];
  for (const a of sc.actions) {
    if (trips.finished) break;
    if (a === 'drive') trips.completeLeg(trips.currentLeg.id);
    else trips.skipLeg();
    steps.push(snap(a));
  }
  out.scenarios.push({
    name: sc.name,
    stops: sc.stops,
    highlights: sc.highlights,
    legIds: t0.legs.map((l) => l.id),
    legHighlights: t0.legs.map((l) => l.highlight ?? ''),
    steps,
  });
}

const file = join(sharedOut, 'trip.json');
writeFileSync(file, JSON.stringify(out, null, 1));
console.log(`trip.json: ${out.clocks.length} clock samples, ${out.scenarios.length} scenarios (${out.scenarios.map((s) => s.steps.length).join(', ')} steps) -> ${file}`);
