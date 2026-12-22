// Every loco with a GLB names its real lamp positions, on the model's own body.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCOMOTIVES, locoLength } from './gameConfig.js';

const withModel = Object.entries(LOCOMOTIVES).filter(([, l]) => !l.standIn);

test('every loco with a model has its lamps on the front of its body', () => {
  for (const [id, l] of withModel) {
    assert.ok(l.lamps, `${id} has lamps`);
    const half = locoLength(id) / 2;
    const all = [l.lamps.head, ...l.lamps.markers, ...l.lamps.tails];
    for (const [x, y, z] of all) {
      assert.ok(x > half - 2.2 && x < half + 0.4, `${id}: lamp at the nose (x ${x})`);
      assert.ok(y > 1.4 && y < 4.4 && Math.abs(z) < 1.5, `${id}: lamp on the cab front`);
    }
    assert.equal(l.lamps.head[2], 0, `${id}: headlight on the centre line`);
    // either no marker lamps or one each side
    for (const pair of [l.lamps.markers, l.lamps.tails]) if (pair.length) assert.ok(pair.length === 2 && pair[0][2] > 0 && pair[1][2] < 0, id);
  }
});

test('the headlight is at waist height on WAP-7/WAG-9 and above the windscreen on the others', () => {
  for (const [id, l] of withModel) {
    if (id === 'wap7' || id === 'wag9') assert.ok(l.lamps.head[1] < 2.6, id);
    else assert.ok(l.lamps.head[1] > 3.5, id);
  }
});
