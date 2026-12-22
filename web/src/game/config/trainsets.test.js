// Vande Bharat trainset: pairing of the "loco" (driving car) with its own cars, lengths, physics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCOMOTIVES, CONSISTS, COACH_TYPES, pairTrain, firstCoachGap, locoLength, trainConfigFor } from './gameConfig.js';
import { trainMass } from '../simulation/trainSimulation.js';

test('choosing the Vande Bharat brings its own cars, and back again', () => {
  assert.deepEqual(pairTrain('vb', 'red', 'loco'), { locomotive: 'vb', coachLivery: 'vandeBharat' });
  assert.deepEqual(pairTrain('wap7', 'vandeBharat', 'consist'), { locomotive: 'vb', coachLivery: 'vandeBharat' });
  // leaving the trainset falls back to an ordinary pair
  assert.deepEqual(pairTrain('wap4', 'vandeBharat', 'loco'), { locomotive: 'wap4', coachLivery: 'red' });
  assert.deepEqual(pairTrain('vb', 'icfBlue', 'consist'), { locomotive: 'wap7', coachLivery: 'icfBlue' });
});

test('the orange Vande Bharat is its own trainset with the same figures', () => {
  assert.deepEqual(pairTrain('vbOrange', 'red', 'loco'), { locomotive: 'vbOrange', coachLivery: 'vandeBharatOrange' });
  assert.deepEqual(pairTrain('vb', 'vandeBharatOrange', 'consist'), { locomotive: 'vbOrange', coachLivery: 'vandeBharatOrange' });
  assert.deepEqual(pairTrain('vb', 'vandeBharatOrange', 'loco'), { locomotive: 'vb', coachLivery: 'vandeBharat' });
  assert.deepEqual(LOCOMOTIVES.vbOrange.physics, LOCOMOTIVES.vb.physics);
  const { count, massT, type } = CONSISTS.vandeBharat;
  const o = CONSISTS.vandeBharatOrange;
  assert.deepEqual([o.count, o.massT, o.type, o.rearCab], [count, massT, type, 'vbOrange']);
});

test('ordinary loco and rake pairs are unchanged', () => {
  for (const loco of Object.keys(LOCOMOTIVES).filter((id) => !LOCOMOTIVES[id].trainset)) {
    for (const consist of Object.keys(CONSISTS).filter((id) => !CONSISTS[id].loco)) {
      assert.deepEqual(pairTrain(loco, consist, 'loco'), { locomotive: loco, coachLivery: consist });
      assert.deepEqual(pairTrain(loco, consist, 'consist'), { locomotive: loco, coachLivery: consist });
    }
  }
});

test('every car of the Vande Bharat sits on the sourced 24.0 m pitch', () => {
  const c = CONSISTS.vandeBharat;
  const ct = COACH_TYPES[c.type];
  const cab = locoLength('vb');
  // cab → first chair car, chair car → chair car, last chair car → rear cab: centre to centre
  assert.ok(Math.abs(cab / 2 + firstCoachGap('vb', c.type) + ct.length / 2 - 24.0) < 1e-9);
  assert.ok(Math.abs(ct.length + ct.gap - 24.0) < 1e-9);
  const total = cab + c.count * (ct.length + ct.gap) + firstCoachGap('vb', c.type) - ct.gap + firstCoachGap(c.rearCab, c.type) + locoLength(c.rearCab);
  // 8 cars over couplers is 192 m; the drawn set is that less half a gap at each end
  assert.ok(Math.abs(total - (8 * 24.0 - ct.gap)) < 1e-9, `total ${total}`);
});

test('the 8-car Vande Bharat weighs about 196 t and is capped at 160 km/h', () => {
  const cfg = trainConfigFor('vb', 'vandeBharat');
  const m = trainMass(cfg, CONSISTS.vandeBharat.count);
  assert.ok(Math.abs(m.staticT - 196) < 0.5, `mass ${m.staticT}`);
  assert.equal(cfg.locoMaxKmh, 160);
  assert.equal(cfg.power_kW, 3360);
});
