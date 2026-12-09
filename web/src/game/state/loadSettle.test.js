import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SETTLE, createSettle, settleStep, trackLoad, pendingLoads } from './loadSettle.js';

const cfg = { frames: 3, smoothS: 0.05, capS: 1 };

test('settles after enough smooth frames in a row, exactly once', () => {
  const st = createSettle();
  assert.equal(settleStep(st, 0.016, 0, cfg), false);
  assert.equal(settleStep(st, 0.016, 0, cfg), false);
  assert.equal(settleStep(st, 0.016, 0, cfg), true);
  assert.equal(settleStep(st, 0.016, 0, cfg), false);
});

test('a hitch or a model still loading starts the count again', () => {
  const st = createSettle();
  settleStep(st, 0.016, 0, cfg);
  settleStep(st, 0.016, 0, cfg);
  assert.equal(settleStep(st, 0.2, 0, cfg), false); // hitch
  settleStep(st, 0.016, 0, cfg);
  settleStep(st, 0.016, 0, cfg);
  assert.equal(settleStep(st, 0.016, 1, cfg), false); // a model still loading
  assert.equal(st.smooth, 0);
});

test('gives up waiting after the cap', () => {
  const st = createSettle();
  let done = false;
  for (let i = 0; i < 40 && !done; i++) done = settleStep(st, 0.04, 2, cfg); // a load that never ends
  assert.equal(done, true);
  assert.ok(st.since >= cfg.capS);
});

test('trackLoad counts loads until they resolve or reject', async () => {
  const before = pendingLoads();
  let ok;
  let fail;
  const a = trackLoad(new Promise((r) => (ok = r)));
  const b = trackLoad(new Promise((_, r) => (fail = r)));
  b.catch(() => {});
  assert.equal(pendingLoads(), before + 2);
  ok();
  fail(new Error('404'));
  await a;
  await b.catch(() => {});
  await Promise.resolve();
  assert.equal(pendingLoads(), before);
});

test('defaults stay sensible', () => {
  assert.ok(SETTLE.frames >= 5 && SETTLE.smoothS <= 0.06 && SETTLE.capS <= 8);
});
