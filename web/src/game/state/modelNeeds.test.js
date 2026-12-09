import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neededModelKeys, modelLoadRadius, unionKeys } from './modelNeeds.js';
import { MODEL_LOAD_RADIUS_M } from '../config/gameConfig.js';

// the distance logic is tested with finite radii, whatever the game's own setting is
const RADII = { title: 800, playing: 4000 };

// vehicles shaped like Train.jsx buildVehicleList: player, parked (centerS), AI (aiIndex)
const vehicles = [
  { kind: 'locomotive', model: 'wap7', isPlayer: true },
  { kind: 'coach', key: 'lhb-red', isPlayer: true },
  { kind: 'coach', key: 'icf-blue', centerS: 410 + 300 }, // parked 300 m ahead
  { kind: 'locomotive', model: 'wap4', centerS: 410 + 2000 }, // parked 2 km ahead
  { kind: 'locomotive', model: 'wag9', isAi: true, aiIndex: 0 },
  { kind: 'glb', key: 'bvzi', isAi: true, aiIndex: 0 },
];
const keyOf = (v) => v.key ?? v.model;
const at = (playerS, screen, aiFront) => neededModelKeys(vehicles, keyOf, { playerS, radius: modelLoadRadius(screen, RADII), aiFrontOf: () => aiFront });

test('radius: small on the loading/title screens, wide when driving', () => {
  assert.equal(modelLoadRadius('loading', RADII), RADII.title);
  assert.equal(modelLoadRadius('title', RADII), RADII.title);
  for (const s of ['playing', 'paused', 'photo', 'completed', 'confirmRestart']) assert.equal(modelLoadRadius(s, RADII), RADII.playing);
  // the game's own setting: only the start area on the title, at least a minute of lead when driving
  assert.ok(MODEL_LOAD_RADIUS_M.title >= 500 && MODEL_LOAD_RADIUS_M.title < 2000);
  assert.ok(MODEL_LOAD_RADIUS_M.playing >= 3000);
});

test('an unlimited radius (the whole route once a journey starts) needs every model', () => {
  const all = neededModelKeys(vehicles, keyOf, { playerS: 410, radius: Infinity, aiFrontOf: () => 1e7 });
  assert.deepEqual(all, ['bvzi', 'icf-blue', 'lhb-red', 'wag9', 'wap4', 'wap7']);
});

test("the player's own vehicles are always needed, wherever everything else is", () => {
  const far = neededModelKeys(vehicles, keyOf, { playerS: 1e6, radius: 0, aiFrontOf: () => -1e6 });
  assert.deepEqual(far, ['lhb-red', 'wap7']);
});

test('a parked train 300 m away is needed on the title; one 2 km away only when playing', () => {
  const title = at(410, 'title', 1e5);
  assert.ok(title.includes('icf-blue'));
  assert.ok(!title.includes('wap4'));
  const playing = at(410, 'playing', 1e5);
  assert.ok(playing.includes('icf-blue') && playing.includes('wap4'));
});

test('an AI train 10 km away is not needed, at 3 km it is (both its loco and its van)', () => {
  assert.deepEqual(at(410, 'playing', 410 + 10000), ['icf-blue', 'lhb-red', 'wap4', 'wap7']);
  assert.deepEqual(at(410, 'playing', 410 + 3000), ['bvzi', 'icf-blue', 'lhb-red', 'wag9', 'wap4', 'wap7']);
  assert.ok(at(5000, 'playing', 5000 - 3000).includes('wag9')); // already passed: distance either way
});

test('unknown positions load at once; vehicles without a model key are ignored', () => {
  const vs = [{ key: 'x', isAi: true, aiIndex: 5 }, { key: 'y' }, { key: null, isPlayer: true }, { kind: 'coach' }];
  assert.deepEqual(neededModelKeys(vs, (v) => v.key, { playerS: 0, radius: 10 }), ['x', 'y']);
});

test('stickiness is the caller\'s union: a model once needed stays needed', () => {
  let sticky = '';
  sticky = unionKeys(sticky, at(410, 'title', 7880));
  assert.equal(sticky, 'icf-blue,lhb-red,wap7');
  sticky = unionKeys(sticky, at(6000, 'playing', 7000)); // NDLS parked train now 5.3 km behind
  assert.equal(sticky, 'bvzi,icf-blue,lhb-red,wag9,wap4,wap7');
  assert.equal(unionKeys(sticky, at(410, 'title', 7880)), sticky); // never shrinks
  assert.equal(unionKeys('', [], null), '');
  assert.equal(unionKeys('b,a', ['c', 'a']), 'a,b,c');
});
