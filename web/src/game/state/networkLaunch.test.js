import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window ??= globalThis;
const {
  game,
  trips,
  driveNetworkLeg,
  returnToTitle,
  sceneReady,
  consumeDispatchOnTitle,
  selectRoute,
} = await import('./gameStore.js');
const { planConnectingTrip } = await import('../network/planner.js');
const { NETWORK } = await import('../network/indiaNetwork.js');

test('custom connecting route launches directly into playing (both new route and already-loaded leg)', async () => {
  // Plan a multi-via connecting route
  const plan = planConnectingTrip(NETWORK, ['NDLS', 'HWH', 'MAS']);
  assert.ok(plan && plan.legs.length >= 2);
  trips.start(plan, { name: 'Delhi – Howrah – Chennai' });

  // Return to title screen from initial boot
  returnToTitle();
  assert.equal(game.screen, 'title');

  // Click Start / Drive on leg 1 (switching from default route to net-*)
  const firstLegId = plan.legs[0].id;
  const ok = driveNetworkLeg(firstLegId);
  assert.equal(ok, true);
  assert.equal(game.routeId, firstLegId);
  assert.equal(game.pendingStart, true);
  assert.equal(game.openDispatchOnTitle, false);
  assert.equal(game.screen, 'loading');

  // Wait past firstLoad minLoadingTime (1500ms) and trigger sceneReady() -> auto-enters 'playing'
  await new Promise((r) => setTimeout(r, 1550));
  sceneReady();
  assert.equal(game.pendingStart, false);
  assert.equal(game.screen, 'playing');

  // If the player returns to Title and clicks Start/Drive again while firstLegId is ALREADY active
  returnToTitle();
  assert.equal(game.screen, 'title');
  assert.equal(driveNetworkLeg(firstLegId), true);
  assert.equal(game.screen, 'playing');

  // Selecting a non-auto-start route (Dispatch flow) preserves openDispatchOnTitle until title mounts
  returnToTitle();
  const secondLegId = plan.legs[1].id;
  selectRoute(secondLegId);
  assert.equal(game.screen, 'loading');
  assert.equal(game.pendingStart, false);
  assert.equal(game.openDispatchOnTitle, true);
  await new Promise((r) => setTimeout(r, 750));
  sceneReady();
  assert.equal(game.screen, 'title');
  assert.equal(consumeDispatchOnTitle(), true);

  trips.abandon();
});
