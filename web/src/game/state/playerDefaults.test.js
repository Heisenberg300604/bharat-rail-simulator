import test from 'node:test';
import assert from 'node:assert/strict';
import { playerDefaults, NEW_PLAYER, RETURNING_PLAYER } from './playerDefaults.js';

test('V6: a new player starts with Routing Varied and Traffic Busy', () => {
  assert.deepEqual(playerDefaults(null), NEW_PLAYER);
  assert.deepEqual(playerDefaults(''), NEW_PLAYER);
  assert.deepEqual(playerDefaults('{}'), NEW_PLAYER);
  assert.deepEqual(NEW_PLAYER, { departure: 'varied', traffic: 'busy' });
});

test('V6: anyone with saved settings keeps today\u2019s behaviour, even if saved before those settings existed', () => {
  assert.deepEqual(playerDefaults(JSON.stringify({ volume: 0.5, route: 'ndls-gzb' })), RETURNING_PLAYER);
  assert.deepEqual(playerDefaults('not json'), RETURNING_PLAYER);
  assert.deepEqual(RETURNING_PLAYER, { departure: 'pf1', traffic: 'light' });
});
