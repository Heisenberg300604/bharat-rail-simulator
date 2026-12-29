import test from 'node:test';
import assert from 'node:assert/strict';
import { crossingGates, crossingRoadY } from './roadLayout.js';

const line = (side, offset) => ({ from: 100, to: 900, offsetAt: () => offset, extra: { side } });

test('level crossing: the gates stand clear of every track, extra lines included', () => {
  assert.deepEqual(crossingGates({ s: 500 }), { tracks: [0, -5.3], gateUp: 4.6, gateDown: -10.2 });
  const g = crossingGates({ s: 500 }, [line('up', 9), line('down', -14.3)]);
  assert.deepEqual(g.tracks, [0, -5.3, 9, -14.3]);
  assert.ok(g.gateUp >= 12 && g.gateDown <= -17.3, 'at least 3 m from the outer track centres');
  assert.deepEqual(crossingGates({ s: 950 }, [line('up', 9)]).tracks, [0, -5.3], 'a line that does not reach the crossing is ignored');
});

test('level crossing: the road is level with the rails of every line and never jumps', () => {
  const { tracks } = crossingGates({ s: 500 }, [line('up', 9), line('down', -14.3)]);
  for (const t of tracks) for (const d of [-1.2, 0, 1.2]) assert.equal(crossingRoadY(t + d, tracks, 0.65), 0.65);
  assert.ok(Math.abs(crossingRoadY(60, tracks, 0.65) - 0.06) < 1e-9);
  for (let lat = -40; lat < 40; lat += 0.25) assert.ok(Math.abs(crossingRoadY(lat + 0.25, tracks, 0.65) - crossingRoadY(lat, tracks, 0.65)) < 0.03);
});
