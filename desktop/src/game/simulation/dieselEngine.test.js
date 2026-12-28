import test from 'node:test';
import assert from 'node:assert/strict';
import { DIESEL, createDiesel, notchOf, stepDiesel } from './dieselEngine.js';

const run = (d, input, seconds) => {
  for (let i = 0; i < seconds * 60; i++) stepDiesel(d, input, 1 / 60);
  return d;
};

test('the lever has eight notches above idle', () => {
  assert.deepEqual([-1, 0, 0.05, 0.125, 0.13, 0.5, 1].map(notchOf), [0, 0, 1, 1, 2, 4, 8]);
});

test('the engine follows the notch with a lag and settles at full speed', () => {
  const d = run(createDiesel(), { lever: 1 }, 2);
  assert.ok(d.rpm > 480 && d.rpm < 560, `${d.rpm}`);
  run(d, { lever: 1 }, 30);
  assert.equal(Math.round(d.rpm), DIESEL.fullRpm);
  run(d, { lever: 0 }, 30);
  assert.equal(Math.round(d.rpm), DIESEL.idleRpm);
});

test('it smokes hardest just after notching up, then clears', () => {
  const d = createDiesel();
  const idle = stepDiesel(d, { lever: 0 }, 1 / 60).smoke;
  const puff = run(d, { lever: 1 }, 2.5).smoke;
  const steady = run(d, { lever: 1 }, 40).smoke;
  assert.ok(puff > 0.7 && steady < 0.4 && idle < 0.15, `${idle} ${puff} ${steady}`);
});

test('a traction cut drops the engine to idle; neutral revs without load', () => {
  assert.equal(Math.round(run(createDiesel(), { lever: 1, cut: true }, 10).rpm), DIESEL.idleRpm);
  const n = run(createDiesel(), { lever: 1, inGear: false }, 20);
  assert.ok(n.rpm > 1000 && n.load === 0);
});
