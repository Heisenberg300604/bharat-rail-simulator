// Train length chosen by the player (Settings → Train length): limits, defaults, physics, platform fit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONSISTS, COACH_TYPES, FORMATION, RAKE_LIMITS, rakeCount, rakeLimits, rakeSettingKey, playerConsist, trainConfigFor, locoLength, firstCoachGap } from './gameConfig.js';
import { trainMass } from '../simulation/trainSimulation.js';
import { computeFormation } from '../simulation/routeMath.js';
import { alongPlatform } from '../simulation/boarding.js';

test('no choice = every consist keeps its own length (unchanged behaviour)', () => {
  for (const [id, c] of Object.entries(CONSISTS)) {
    assert.equal(rakeCount(id, {}), c.count, id);
    assert.equal(rakeCount(id, { coachCount: null, wagonCount: null }), c.count, id);
    assert.equal(playerConsist({ coachLivery: id }), c, `${id}: same object`);
  }
});

test('passenger and freight lengths are chosen apart and clamped to RAKE_LIMITS', () => {
  const s = { coachCount: 16, wagonCount: 40 };
  assert.equal(rakeCount('red', s), 16);
  assert.equal(rakeCount('freight', s), 40);
  assert.equal(rakeCount('red', { coachCount: 99 }), RAKE_LIMITS.lhb.max);
  assert.equal(rakeCount('icfBlue', { coachCount: 99 }), RAKE_LIMITS.icf.max);
  assert.equal(rakeCount('red', { coachCount: 1 }), RAKE_LIMITS.lhb.min);
  assert.equal(rakeCount('freightBcna', { wagonCount: 3 }), RAKE_LIMITS.freight.min);
  assert.equal(rakeCount('red', { wagonCount: 30 }), CONSISTS.red.count, 'a wagon count never changes a passenger rake');
  assert.equal(rakeSettingKey('red'), 'coachCount');
  assert.equal(rakeSettingKey('freight'), 'wagonCount');
});

test('trainsets (Vande Bharat) keep their fixed length', () => {
  assert.equal(rakeLimits('vandeBharat'), null);
  assert.equal(rakeSettingKey('vandeBharat'), null);
  assert.equal(rakeCount('vandeBharat', { coachCount: 16 }), CONSISTS.vandeBharat.count);
});

test('a longer rake is heavier: mass follows the chosen count', () => {
  const cfg = trainConfigFor('wap7', 'red');
  const m8 = trainMass(cfg, rakeCount('red', {}));
  const m16 = trainMass(cfg, rakeCount('red', { coachCount: 16 }));
  assert.ok(Math.abs(m16.coachT - 2 * m8.coachT) < 1e-9);
  assert.equal(m16.locoT, m8.locoT);
});

test('the longest passenger rakes fit the 410 m platforms of the big stations', () => {
  for (const [type, consistId] of [['lhb', 'red'], ['icf', 'icfBlue']]) {
    const ct = COACH_TYPES[type];
    const n = RAKE_LIMITS[type].max;
    const f = computeFormation({ locomotive: { ...FORMATION.locomotive, length: locoLength('wap7') }, coach: ct, coachCount: n, couplingGap: ct.gap ?? FORMATION.couplingGap });
    assert.ok(f.totalLength < 420, `${consistId} × ${n}: ${f.totalLength.toFixed(1)} m`);
    assert.ok(firstCoachGap('wap7', type) >= 0);
  }
});

test('doors open only where the coach stands alongside the platform', () => {
  const st = { platformStart: 100, platformEnd: 360 };
  assert.equal(alongPlatform(200, st), true);
  assert.equal(alongPlatform(99.5, st), true); // 1 m margin
  assert.equal(alongPlatform(80, st), false);
  assert.equal(alongPlatform(370, st), false);
  assert.equal(alongPlatform(80, null), true); // no station data: as before
});
