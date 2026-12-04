import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoute } from '../../simulation/routeMath.js';
import {
  DRONE,
  createDrone,
  projectToRoute,
  routePoint,
  confine,
  fly,
  settle,
  followTrain,
  captureFollow,
  aimAt,
  nextDroneMode,
} from './drone.js';

// 2 km straight, a 1.2 km-radius right curve, another straight; flat ground at y = 0, rail top at 1.3 m
const route = createRoute([
  { type: 'straight', length: 2000 },
  { type: 'arc', length: 1000, radius: 1200, turn: 'right' },
  { type: 'straight', length: 2000 },
]);
const ctx = { route, groundY: () => 0, corridorLimit: () => 1800, railY: () => 1.3 };
const still = { fwd: false, back: false, left: false, right: false, up: false, down: false, boost: false, wheel: 0 };

function droneAt(s, lat, y) {
  const d = createDrone();
  const q = routePoint(route, s, lat);
  Object.assign(d, { x: q.x, z: q.z, y, s });
  confine(d, ctx);
  return d;
}

test('projectToRoute recovers s and lat on a straight and on a curve', () => {
  for (const [s, lat] of [
    [500, 40],
    [500, -200],
    [2500, 150],
    [2500, -300],
    [4200, 10],
  ]) {
    const q = routePoint(route, s, lat);
    const pr = projectToRoute(route, q.x, q.z, s - 120);
    assert.ok(Math.abs(pr.s - s) < 0.5, `s ${pr.s} vs ${s}`);
    assert.ok(Math.abs(pr.lat - lat) < 0.5, `lat ${pr.lat} vs ${lat}`);
  }
});

test('the drone never goes below the ground or through the train', () => {
  const d = droneAt(800, 30, -50);
  assert.equal(d.y, DRONE.minClearance); // lifted to the minimum clearance
  const over = droneAt(800, 1, 2);
  assert.equal(over.y, 1.3 + DRONE.trackClearance); // above the train and the contact wire
});

test('the drone stays inside the corridor and under the ceiling', () => {
  const d = droneAt(800, 1700, 900);
  assert.ok(Math.abs(d.lat) <= DRONE.maxLat + 1e-6);
  assert.ok(d.lat <= 1800 - DRONE.latMargin + 1e-6);
  assert.equal(d.y, DRONE.maxHeight);
});

test('flying forward accelerates smoothly towards the cruise speed, then stops smoothly', () => {
  const d = droneAt(500, 50, 20);
  d.yaw = 0; // along +x, the direction of the first straight
  const x0 = d.x;
  fly(d, { ...still, fwd: true }, 1 / 60, ctx);
  assert.ok(d.speed > 0 && d.speed < 2, 'no instant start');
  for (let i = 0; i < 300; i++) fly(d, { ...still, fwd: true }, 1 / 60, ctx);
  assert.ok(Math.abs(d.speed - DRONE.speed) < 0.5, `cruise ${d.speed}`);
  assert.ok(d.x > x0 + 40);
  for (let i = 0; i < 300; i++) settle(d, 1 / 60, ctx);
  assert.ok(d.speed < 0.1, 'hover holds still');
});

test('strafing right moves to the right of the view and banks', () => {
  const d = droneAt(500, 50, 20);
  d.yaw = 0; // looking down the line: right of the view is right of the track (negative lat)
  const lat0 = d.lat;
  for (let i = 0; i < 60; i++) fly(d, { ...still, right: true }, 1 / 60, ctx);
  assert.ok(d.lat < lat0 - 2, `lat ${d.lat} vs ${lat0}`);
  assert.ok(Math.abs(d.roll) > 0.01);
});

test('follow keeps the offset to the moving train, round the curve too', () => {
  const d = droneAt(1000 - 30, 25, 20);
  captureFollow(d, 1000, ctx);
  for (let trainS = 1000; trainS <= 3500; trainS += 25) followTrain(d, trainS, 1, ctx);
  assert.ok(Math.abs(d.s - (3500 - 30)) < 1, `s ${d.s}`);
  assert.ok(Math.abs(d.lat - 25) < 0.5, `lat ${d.lat}`);
  assert.ok(Math.abs(d.y - 20) < 0.01);
});

test('aimAt points at the target, and modes cycle fly → hover → follow', () => {
  const d = droneAt(500, 0, 30);
  const a = aimAt(d, d.x + 100, d.y - 100, d.z);
  assert.ok(Math.abs(a.yaw) < 1e-9);
  assert.ok(Math.abs(a.pitch + Math.PI / 4) < 1e-9);
  assert.equal(nextDroneMode('fly'), 'hover');
  assert.equal(nextDroneMode('hover'), 'follow');
  assert.equal(nextDroneMode('follow'), 'fly');
});
