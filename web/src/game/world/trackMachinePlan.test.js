import test from 'node:test';
import assert from 'node:assert/strict';
import { planTrackMachineSpots } from './trackMachinePlan.js';

const makeLine = (id, from, to, offset) => ({
  id,
  from,
  to,
  offsetAt: () => offset,
  sample: (s, out) => {
    out.x = s;
    out.y = 0;
    out.z = offset;
    out.heading = 0;
  },
});

const MACHINES = [
  { key: 'tamper', url: () => 'tamper.glb', length: 24.8 },
  { key: 'tower', url: () => 'tower.glb', length: 18.9 },
];

test('track machines never park on a loop used by departure, reception, or parked trains', () => {
  const stations = [
    {
      id: 'ndls',
      platformStart: 100,
      platformEnd: 500,
      layout: { tracks: [{ id: 'T3', offset: -10.3 }, { id: 'T4', offset: -15.6 }] },
    },
    {
      id: 'gzb',
      platformStart: 2100,
      platformEnd: 2500,
      layout: { tracks: [{ id: 'T3', offset: -10.3 }, { id: 'T4', offset: -15.6 }] },
    },
  ];
  const lines = [
    makeLine('ndls-T3', 0, 700, -10.3),
    makeLine('ndls-T4', 0, 700, -15.6),
    makeLine('gzb-T3', 2000, 2700, -10.3),
    makeLine('gzb-T4', 2000, 2700, -15.6),
  ];

  // Player departs on ndls-T3 and arrives on gzb-T4; ndls-T4 has a parked train.
  // Only gzb-T3 is free, so only 1 machine can park and it must land on gzb-T3.
  const spots = planTrackMachineSpots({
    stations,
    parkedLines: ['ndls-T4'],
    excludeLines: ['ndls-T3', 'gzb-T4'],
    lines,
    machines: MACHINES,
  });

  assert.equal(spots.length, 1);
  assert.equal(spots[0].lineId, 'gzb-T3');
});
