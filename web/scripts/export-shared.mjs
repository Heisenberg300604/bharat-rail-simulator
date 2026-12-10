#!/usr/bin/env node
// export-shared.mjs — Generate shared/ data from the web game for the mobile port.
//
// Usage: cd web && node scripts/export-shared.mjs
//
// Outputs:
//   ../shared/config/game-config.json    — locomotive physics, consists, coach types
//   ../shared/routes/<id>.json           — route data for each route
//   ../shared/golden-tests/*.json        — input/output pairs for C# validation
//
// The mobile Unity project reads these from Assets/_Game/Data/.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const webRoot = join(__dirname, '..');
const sharedRoot = join(webRoot, '..', 'shared');

// Ensure output directories exist
for (const dir of ['config', 'routes', 'golden-tests', 'network']) {
  mkdirSync(join(sharedRoot, dir), { recursive: true });
}

console.log('Exporting shared data from web game...\n');

// ── 1. Game config ──
// Read straight from src/game/config/gameConfig.js (it imports cleanly in Node), so the
// mobile app always gets the game's real figures. Never hand-copy numbers here.
console.log('1. Game config (train physics, locomotives, consists, coach types)');

const { TRAIN, LOCOMOTIVES, CONSISTS, COACH_TYPES, locoLength, trainConfigFor } =
  await import('../src/game/config/gameConfig.js');
const { createTrainState, stepTrain } = await import('../src/game/simulation/trainSimulation.js');
const { HORN_CODE_MEANING } = await import('../src/game/simulation/hornCodes.js');

const configOut = {
  _generated: new Date().toISOString(),
  _source: 'web/scripts/export-shared.mjs (from src/game/config/gameConfig.js)',
  // TRAIN defaults; field names match the C# TrainConfig.
  train: TRAIN,
  locomotives: Object.entries(LOCOMOTIVES).map(([id, l]) => ({
    id,
    label: l.label,
    length: locoLength(id),
    standIn: Boolean(l.standIn),
    // TRAIN with this loco's figures applied (web trainConfigFor); the consist's coach mass is set at runtime.
    config: trainConfigFor(id),
  })),
  consists: Object.entries(CONSISTS).map(([id, c]) => ({
    id, type: c.type, count: c.count, massT: c.massT, passenger: Boolean(c.passenger), brakeVan: c.brakeVan ?? '',
  })),
  coachTypes: Object.entries(COACH_TYPES).map(([id, t]) => ({ id, length: t.length, gap: t.gap })),
};

writeFileSync(
  join(sharedRoot, 'config', 'game-config.json'),
  JSON.stringify(configOut, null, 2)
);
console.log('   -> shared/config/game-config.json');

// ── 2. Golden tests (physics) ──
console.log('\n2. Golden tests (physics verification pairs)');

const goldenPhysics = {
  _generated: new Date().toISOString(),
  _description: 'C# simulation must produce identical outputs within 1e-6 tolerance',
  cases: [
    {
      name: 'stationary train stays stationary with brakes on',
      input: { speedMps: 0, lever: 0, brakeHandle: 1.0, bp: 3.4, bc: 3.8, dt: 1/60 },
      expected: { speedMps: 0, routeDistanceDelta: 0 }
    },
    {
      name: 'coasting at 110 km/h loses speed slowly',
      input: { speedMps: 110/3.6, lever: 0, brakeHandle: 0, bp: 5.0, bc: 0, dt: 10 },
      expected: { speedLossKmh: { min: 0.5, max: 3 } }
    },
    {
      name: 'emergency brake at 100 km/h: speed still > 97 after 1 second',
      input: { speedMps: 100/3.6, emergency: true, dt: 1 },
      expected: { speedKmhMin: 97 }
    },
    {
      name: 'speed limit: rear at 800, front at 1013 in 30 zone returns 30',
      input: { limits: [{ from: 0, to: 950, kmh: 30 }, { from: 950, to: 8000, kmh: 110 }], rear: 800, front: 1013 },
      expected: { speedLimitKmh: 30 }
    },
    {
      name: 'speed limit: rear at 950, front at 1163 returns 110 (cleared)',
      input: { limits: [{ from: 0, to: 950, kmh: 30 }, { from: 950, to: 8000, kmh: 110 }], rear: 950, front: 1163 },
      expected: { speedLimitKmh: 110 }
    }
  ]
};

// Expected values for the stepping cases come from running the web physics itself
// (WAP-7 + 8 LHB, 1/60 s steps), so the C# port is checked against the real game.
{
  const cfg = trainConfigFor('wap7', 'red');
  const run = (setup, secs) => {
    const t = createTrainState({ startDistance: 5000, minDistance: 0, maxDistance: 100000, coachCount: 8, cfg });
    setup(t);
    for (let i = 0; i < Math.round(secs * 60); i++) stepTrain(t, {}, 1 / 60, cfg);
    return t.speedMps * 3.6;
  };
  const coast = goldenPhysics.cases[1];
  const lossKmh = coast.input.speedMps * 3.6 - run((t) => Object.assign(t, coast.input, { dt: undefined }), coast.input.dt);
  coast.name = `coasting at 110 km/h for 10 s loses ${lossKmh.toFixed(2)} km/h (web)`;
  coast.expected = { speedLossKmh: { min: lossKmh - 0.1, max: lossKmh + 0.1 } };
  const emerg = goldenPhysics.cases[2];
  const kmh = run((t) => { t.speedMps = emerg.input.speedMps; t.emergency = true; }, emerg.input.dt);
  emerg.name = `emergency brake at 100 km/h: ${kmh.toFixed(2)} km/h after 1 s (web)`;
  emerg.expected = { speedKmhMin: kmh - 0.1 };
}

writeFileSync(
  join(sharedRoot, 'golden-tests', 'physics-cases.json'),
  JSON.stringify(goldenPhysics, null, 2)
);
console.log('   -> shared/golden-tests/physics-cases.json');

// ── 3. Golden tests (Kavach) ──
const goldenKavach = {
  _generated: new Date().toISOString(),
  cases: [
    {
      name: 'normal: speed below permitted',
      input: { speedMps: 20, lineLimitKmh: 110, permittedKmh: 110 },
      expected: { state: 'Normal', brakeDemand: 0 }
    },
    {
      name: 'warning: 3 km/h over permitted',
      input: { speedMps: 113/3.6, lineLimitKmh: 110, permittedKmh: 110 },
      expected: { state: 'Warning', brakeDemand: 0 }
    },
    {
      name: 'service: 6 km/h over permitted',
      input: { speedMps: 116/3.6, lineLimitKmh: 110, permittedKmh: 110 },
      expected: { state: 'Service', brakeDemand: 0.45 }
    },
    {
      name: 'trip: 31 m past red signal',
      input: { speedMps: 5, passedRedBy: 31, lineLimitKmh: 110 },
      expected: { state: 'Trip', emergency: true }
    }
  ]
};

writeFileSync(
  join(sharedRoot, 'golden-tests', 'kavach-cases.json'),
  JSON.stringify(goldenKavach, null, 2)
);
console.log('   -> shared/golden-tests/kavach-cases.json');

// ── 4. Golden tests (VCD) ──
const goldenVcd = {
  _generated: new Date().toISOString(),
  cases: [
    {
      name: 'ok phase: timer increments',
      input: { phase: 'ok', speedKmh: 80, ack: false, dt: 1 },
      expected: { phase: 'ok', timerDelta: 1 }
    },
    {
      name: 'warn after 60s without ack',
      input: { phase: 'ok', timer: 59.9, speedKmh: 80, ack: false, dt: 0.2 },
      expected: { phase: 'warning', event: 'warn' }
    },
    {
      name: 'penalty after 8s warning without ack',
      input: { phase: 'warning', warnT: 7.9, speedKmh: 80, ack: false, dt: 0.2 },
      expected: { phase: 'penalty', event: 'penalty' }
    },
    {
      name: 'ack resets to ok',
      input: { phase: 'warning', speedKmh: 80, ack: true, dt: 0.016 },
      expected: { phase: 'ok', timer: 0 }
    }
  ]
};

writeFileSync(
  join(sharedRoot, 'golden-tests', 'vcd-cases.json'),
  JSON.stringify(goldenVcd, null, 2)
);
console.log('   -> shared/golden-tests/vcd-cases.json');

// ── 5. Golden tests (Horn codes) ──
const goldenHorn = {
  _generated: new Date().toISOString(),
  cases: [
    {
      name: 'short blast < 0.8s = "o"',
      input: { blastDuration: 0.5 },
      expected: { symbol: 'o' }
    },
    {
      name: 'long blast 0.8-2.5s = "--"',
      input: { blastDuration: 1.5 },
      expected: { symbol: '--' }
    },
    {
      name: 'very long blast >= 2.5s = "-----"',
      input: { blastDuration: 3.0 },
      expected: { symbol: '-----' }
    },
    {
      name: 'two shorts = "o o"',
      input: { sequence: [0.3, 0.3], gaps: [0.5] },
      expected: { code: 'o o', meaning: "Calling for the guard's signal" }
    },
    {
      name: 'one long = "--" (normal departure)',
      input: { sequence: [1.5], gaps: [] },
      expected: { code: '--' }
    }
  ]
};
// Meanings come from the game itself (hornCodes.js), never typed here.
for (const c of goldenHorn.cases) {
  if (c.expected.code) c.expected.meaning = HORN_CODE_MEANING[c.expected.code] ?? '';
}

writeFileSync(
  join(sharedRoot, 'golden-tests', 'horn-cases.json'),
  JSON.stringify(goldenHorn, null, 2)
);
console.log('   -> shared/golden-tests/horn-cases.json');

// ── 6. Network data placeholder ──
console.log('\n3. Network data placeholder');

const networkData = {
  _generated: new Date().toISOString(),
  _description: 'Bharat Network: starter network for mobile app',
  hubs: [
    { code: 'NDLS', name: 'New Delhi', lat: 28.64, lng: 77.22, zone: 'NR', class: 'NSG1', style: 'delhi-sandstone' },
    { code: 'AGC', name: 'Agra Cantt', lat: 27.17, lng: 78.01, zone: 'NCR', class: 'A1', style: 'mughal-sandstone' },
    { code: 'JHS', name: 'Jhansi', lat: 25.44, lng: 78.57, zone: 'NCR', class: 'A1', style: 'bundelkhand' },
    { code: 'BPL', name: 'Bhopal', lat: 23.26, lng: 77.41, zone: 'WCR', class: 'A1', style: 'central-india' },
    { code: 'NGP', name: 'Nagpur', lat: 21.14, lng: 79.08, zone: 'CR', class: 'A1', style: 'vidarbha' },
    { code: 'BZA', name: 'Vijayawada', lat: 16.52, lng: 80.62, zone: 'SCR', class: 'A1', style: 'andhra' },
    { code: 'MAS', name: 'Chennai Central', lat: 13.08, lng: 80.27, zone: 'SR', class: 'NSG1', style: 'chennai-gothic' },
    { code: 'CSMT', name: 'Mumbai CSMT', lat: 18.94, lng: 72.83, zone: 'CR', class: 'NSG1', style: 'mumbai-gothic' },
    { code: 'SBC', name: 'KSR Bengaluru', lat: 12.98, lng: 77.57, zone: 'SWR', class: 'NSG1', style: 'bengaluru' },
    { code: 'HWH', name: 'Howrah', lat: 22.58, lng: 88.34, zone: 'ER', class: 'NSG1', style: 'howrah-colonial' },
    { code: 'BBS', name: 'Bhubaneswar', lat: 20.27, lng: 85.84, zone: 'ECoR', class: 'A1', style: 'odisha' }
  ],
  corridors: [
    { from: 'NDLS', to: 'AGC', distanceKm: 195, gameKm: 20, terrain: 'yamuna-plains', speedLimit: 160, line: 'double', electrified: true, stations: ['NDLS', 'GZB', 'ALJN', 'MTJ', 'AGC'], signature: '160 km/h corridor', biome: 'north-plains' },
    { from: 'AGC', to: 'JHS', distanceKm: 229, gameKm: 20, terrain: 'chambal', speedLimit: 130, line: 'double', electrified: true, stations: ['AGC', 'DHO', 'GWL', 'JHS'], signature: 'Chambal ravines', biome: 'ravines' },
    { from: 'JHS', to: 'BPL', distanceKm: 292, gameKm: 22, terrain: 'bundelkhand', speedLimit: 130, line: 'double', electrified: true, stations: ['JHS', 'LAR', 'SGO', 'BPL'], signature: 'Vindhya plateau', biome: 'central-plateau' },
    { from: 'BPL', to: 'NGP', distanceKm: 354, gameKm: 22, terrain: 'satpura', speedLimit: 110, line: 'double', electrified: true, stations: ['BPL', 'ET', 'BZU', 'NGP'], signature: 'Through the Satpuras', biome: 'satpura' },
    { from: 'NGP', to: 'BZA', distanceKm: 573, gameKm: 25, terrain: 'deccan', speedLimit: 110, line: 'double', electrified: true, stations: ['NGP', 'BD', 'KZJ', 'SC', 'BZA'], signature: 'Deccan crossing', biome: 'deccan' },
    { from: 'BZA', to: 'MAS', distanceKm: 432, gameKm: 22, terrain: 'east-coast', speedLimit: 130, line: 'double', electrified: true, stations: ['BZA', 'OGL', 'GDR', 'NLR', 'MAS'], signature: 'East Coast finish', biome: 'coastal-plains' }
  ],
  trips: [
    {
      id: 'NDLS-MAS', name: 'Grand Trunk', service: '12622 Tamil Nadu Express',
      legs: ['NDLS-AGC', 'AGC-JHS', 'JHS-BPL', 'BPL-NGP', 'NGP-BZA', 'BZA-MAS'],
      highlights: [0, 2, 5]
    }
  ]
};

writeFileSync(
  join(sharedRoot, 'network', 'india-network.json'),
  JSON.stringify(networkData, null, 2)
);
console.log('   -> shared/network/india-network.json');

console.log('\nDone. Copy shared/ outputs to mobile/Assets/_Game/Data/ and run golden tests.');
