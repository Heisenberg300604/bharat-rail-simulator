import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CELL_STATE, GeometryPool, createWorldStreamer, flushReadyUploads } from './worldStreamer.js';

test('worldStreamer: initial window requests nearest cells and waits for uploadBudget before initialWindowReady()', () => {
  const requested = [];
  const uploaded = [];
  const streamer = createWorldStreamer({
    cellCount: 20,
    cellLengthM: 500,
    minS: 0,
    maxS: 10000,
    lruCells: 8,
    backMargin: 500,
    aheadMargin: 1500,
    uploadBudget: 2,
    jumpThresholdM: 150,
    onRequest: (idx, tok) => requested.push({ idx, tok }),
    onUpload: (idx, payload) => {
      uploaded.push(idx);
      return { geo: `geo-${idx}`, payload };
    },
  });

  // Before first update, initialWindowReady is false and all cells are absent.
  assert.equal(streamer.initialWindowReady(), false);
  assert.equal(streamer.stateOf(0), CELL_STATE.ABSENT);

  // Camera at s = 250 -> window [-250, 1750] overlaps cells 0, 1, 2, 3 ([0..2000]).
  const r0 = streamer.update(250);
  assert.equal(r0.jumped, false);
  assert.deepEqual(r0.activeCells, [0, 1, 2, 3]);
  assert.deepEqual(
    requested.map((x) => x.idx),
    [0, 1, 2, 3],
  );
  assert.equal(streamer.stateOf(0), CELL_STATE.REQUESTED);
  assert.equal(streamer.stateOf(4), CELL_STATE.ABSENT);
  assert.equal(streamer.initialWindowReady(), false);

  // Worker completes all 4 cells out-of-order.
  for (const { idx, tok } of [...requested].reverse()) {
    assert.equal(streamer.markReady(idx, `raw-${idx}`, tok), true);
    assert.equal(streamer.stateOf(idx), CELL_STATE.READY);
  }

  // Upload budget = 2: first tick uploads nearest 2 (cells 0, 1), leaving 2, 3 ready.
  const r1 = streamer.update(250);
  assert.deepEqual(r1.uploaded, [0, 1]);
  assert.equal(streamer.stateOf(0), CELL_STATE.RESIDENT);
  assert.equal(streamer.stateOf(1), CELL_STATE.RESIDENT);
  assert.equal(streamer.stateOf(2), CELL_STATE.READY);
  assert.equal(streamer.initialWindowReady(), false);

  // Upload budget = 2: second tick uploads cells 2, 3 -> initial window now resident!
  const r2 = streamer.update(250);
  assert.deepEqual(r2.uploaded, [2, 3]);
  assert.equal(streamer.stateOf(2), CELL_STATE.RESIDENT);
  assert.equal(streamer.stateOf(3), CELL_STATE.RESIDENT);
  assert.equal(streamer.isWindowReady(), true);
  assert.equal(streamer.initialWindowReady(), true);
  assert.deepEqual(uploaded, [0, 1, 2, 3]);
});

test('worldStreamer: advancing camera requests ahead, preserves LRU up to cap, evicts behind, and re-requests after eviction', () => {
  const pending = new Map();
  const disposed = [];
  const streamer = createWorldStreamer({
    cellCount: 20,
    cellLengthM: 500,
    minS: 0,
    maxS: 10000,
    lruCells: 5,
    backMargin: 400,
    aheadMargin: 900,
    uploadBudget: 2,
    jumpThresholdM: 150,
    onRequest: (idx, tok) => pending.set(idx, tok),
    onCancel: (idx) => pending.delete(idx),
    onUpload: (idx) => ({ id: idx, disposed: false }),
    onEvict: (idx, res) => {
      res.disposed = true;
      disposed.push(idx);
    },
  });

  const stepAndResolve = (s) => {
    const res = streamer.update(s);
    for (const [idx, tok] of [...pending.entries()]) {
      pending.delete(idx);
      streamer.markReady(idx, `data-${idx}`, tok);
    }
    return res;
  };

  // Start at s = 100 -> window [-300, 1000] = cells 0, 1.
  stepAndResolve(100);
  streamer.update(100); // upload cells 0, 1 (residentCount = 2)
  assert.equal(streamer.initialWindowReady(), true);

  // Advance smoothly in <= 150 m steps along route up to s = 3000.
  for (let s = 220; s <= 3000; s += 120) {
    const r = stepAndResolve(s);
    assert.equal(r.jumped, false);
  }
  // Finish uploading any remaining ready cells at s = 3000 (window [2600, 3900] -> cells 5, 6, 7).
  streamer.update(3000);
  streamer.update(3000);

  const stats = streamer.getStats();
  assert.ok(stats.residentCount <= 5, `expected <= 5 resident cells, got ${stats.residentCount}`);
  assert.ok(disposed.length > 0, 'expected out-of-window behind cells to be evicted');
  // Earliest cells (0, 1, 2) were evicted first in LRU order.
  assert.equal(disposed[0], 0);
  assert.equal(streamer.stateOf(0), CELL_STATE.EVICTED);
  assert.equal(streamer.stateOf(5), CELL_STATE.RESIDENT);
  assert.equal(streamer.stateOf(6), CELL_STATE.RESIDENT);
  assert.equal(streamer.stateOf(7), CELL_STATE.RESIDENT);
  // During smooth driving, initialWindowReady stays latched true.
  assert.equal(streamer.initialWindowReady(), true);

  // Back up smoothly to s = 100 (or reverse smoothly) so evicted cell 0 re-enters window.
  for (let s = 2880; s >= 100; s -= 120) {
    stepAndResolve(s);
  }
  streamer.update(100);
  streamer.update(100);
  assert.equal(streamer.stateOf(0), CELL_STATE.RESIDENT);
  assert.ok(streamer.getStats().totalUploads > stats.totalUploads, 'evicted cell must be re-requested and re-uploaded');
});

test('worldStreamer: cancels requested cells leaving range before worker finishes and ignores stale reqTokens', () => {
  const tokens = new Map();
  const cancelled = [];
  const dropped = [];
  const streamer = createWorldStreamer({
    cellCount: 20,
    cellLengthM: 500,
    minS: 0,
    maxS: 10000,
    lruCells: 6,
    backMargin: 200,
    aheadMargin: 600,
    uploadBudget: 1,
    jumpThresholdM: 150,
    onRequest: (idx, tok) => tokens.set(idx, tok),
    onCancel: (idx, tok) => cancelled.push({ idx, tok }),
    onDropReady: (idx) => dropped.push(idx),
    onUpload: (idx) => ({ id: idx }),
  });

  // Start at s = 1000 -> window [800, 1600] -> cells 1, 2, 3 requested.
  streamer.update(1000);
  const tok1 = tokens.get(1);
  const tok2 = tokens.get(2);
  const tok3 = tokens.get(3);
  assert.equal(streamer.stateOf(1), CELL_STATE.REQUESTED);
  assert.equal(streamer.stateOf(2), CELL_STATE.REQUESTED);
  assert.equal(streamer.stateOf(3), CELL_STATE.REQUESTED);

  // Advance smoothly so cell 1 ([500, 1000]) leaves behind before finishing: [1010, 1810].
  streamer.update(1120);
  const rOut = streamer.update(1210);
  assert.ok(rOut.cancelled.includes(1));
  assert.equal(streamer.stateOf(1), CELL_STATE.ABSENT);
  assert.ok(cancelled.some((c) => c.idx === 1 && c.tok === tok1));

  // Late worker completion for cancelled cell 1 with stale token must be ignored!
  assert.equal(streamer.markReady(1, 'stale-data', tok1), false);
  assert.equal(streamer.stateOf(1), CELL_STATE.ABSENT);

  // Cell 2 and Cell 3 complete; at s = 1210 with uploadBudget = 1 only closest cell 2 uploads,
  // leaving cell 3 READY. Then jump > 150 m to s = 5000 drops READY cell 3 without uploading it.
  assert.equal(streamer.markReady(2, 'data-2', tok2), true);
  assert.equal(streamer.markReady(3, 'data-3', tok3), true);
  const rUploadOne = streamer.update(1210);
  assert.deepEqual(rUploadOne.uploaded, [2]);
  assert.equal(streamer.stateOf(3), CELL_STATE.READY);
  streamer.update(5000);
  assert.equal(streamer.stateOf(3), CELL_STATE.ABSENT);
  assert.ok(dropped.includes(3));
});

test('worldStreamer: jump > 150 m cancels stale requests, resets initialWindowReady, and uploadBudget gates new window', () => {
  const pending = new Map();
  const cancelled = [];
  const evicted = [];
  const streamer = createWorldStreamer({
    cellCount: 30,
    cellLengthM: 500,
    minS: 0,
    maxS: 15000,
    lruCells: 6,
    backMargin: 400,
    aheadMargin: 1200,
    uploadBudget: 1,
    jumpThresholdM: 150,
    onRequest: (idx, tok) => pending.set(idx, tok),
    onCancel: (idx) => {
      cancelled.push(idx);
      pending.delete(idx);
    },
    onUpload: (idx) => ({ idx }),
    onEvict: (idx) => evicted.push(idx),
  });

  // Load initial window around s = 0 -> cells 0, 1, 2.
  streamer.update(0);
  for (const [idx, tok] of [...pending.entries()]) {
    pending.delete(idx);
    streamer.markReady(idx, `d-${idx}`, tok);
  }
  // uploadBudget = 1 -> takes 3 ticks to upload all 3 cells.
  assert.deepEqual(streamer.update(0).uploaded, [0]);
  assert.equal(streamer.initialWindowReady(), false);
  assert.deepEqual(streamer.update(0).uploaded, [1]);
  assert.equal(streamer.initialWindowReady(), false);
  assert.deepEqual(streamer.update(0).uploaded, [2]);
  assert.equal(streamer.initialWindowReady(), true);

  // Smooth moves <= 150 m: NOT jumps! At s = 320, winHi = 1520 so cell 3 ([1500, 2000]) is requested.
  assert.equal(streamer.update(140).jumped, false);
  assert.equal(streamer.update(280).jumped, false);
  assert.equal(streamer.update(320).jumped, false);

  // Teleport / camera jump > 150 m to s = 10000 -> window [9600, 11200] -> cells 19, 20, 21, 22.
  // Cell 3 was pending at s = 320, so the jump must cancel it.
  assert.equal(streamer.stateOf(3), CELL_STATE.REQUESTED);
  const rJump = streamer.update(10000);
  assert.equal(rJump.jumped, true);
  assert.ok(cancelled.includes(3), 'stale request from pre-jump window must be cancelled');
  assert.equal(streamer.stateOf(3), CELL_STATE.ABSENT);
  assert.equal(streamer.initialWindowReady(), false);

  // Resolve jumped window cells.
  for (const [idx, tok] of [...pending.entries()]) {
    pending.delete(idx);
    streamer.markReady(idx, `d-${idx}`, tok);
  }

  // Budget = 1: uploads 1 cell per tick until all 4 cells of new window are resident.
  for (let tick = 0; tick < 3; tick++) {
    const r = streamer.update(10000);
    assert.equal(r.uploaded.length, 1);
    assert.equal(streamer.initialWindowReady(), false);
  }
  const rFinal = streamer.update(10000);
  assert.equal(rFinal.uploaded.length, 1);
  assert.equal(streamer.initialWindowReady(), true);
  // Total resident 7 > lruCells 6 -> oldest cell (0) evicted cleanly.
  assert.ok(evicted.includes(0));
  assert.equal(streamer.getStats().residentCount, 6);

  // Explicit reset(5000, { clearResident: true }) clears resident cache & re-arms initialWindowReady.
  streamer.reset(5000, { clearResident: true });
  assert.equal(streamer.initialWindowReady(), false);
  assert.equal(streamer.getStats().residentCount, 0);
});

test('worldStreamer: supports negative minCell, non-uniform cellRanges, and dispose()', () => {
  const evicted = [];
  const cancelled = [];

  // Negative minCell (e.g. scenery cells -1..5 of 600 m).
  const scenery = createWorldStreamer({
    minCell: -1,
    maxCell: 5,
    cellLengthM: 600,
    lruCells: 4,
    backMargin: 500,
    aheadMargin: 1000,
    uploadBudget: 2,
    onUpload: (idx) => `s-${idx}`,
    onEvict: (idx, res) => evicted.push({ idx, res }),
    onCancel: (idx) => cancelled.push(idx),
  });
  const r = scenery.update(0);
  assert.deepEqual(r.activeCells, [0, -1, 1]);

  // Non-uniform cellRanges (e.g. terrain variable-length row spans).
  const terrain = createWorldStreamer({
    cellRanges: [
      { s0: -1600, s1: 0 },
      { s0: 0, s1: 480 },
      { s0: 480, s1: 960 },
      { s0: 960, s1: 2560 },
    ],
    lruCells: 4,
    backMargin: 200,
    aheadMargin: 700,
    uploadBudget: 2,
    onUpload: (idx) => `t-${idx}`,
    onEvict: (idx, res) => evicted.push({ idx, res }),
  });

  const tr = terrain.update(100);
  assert.deepEqual(tr.activeCells, [1, 0, 2]);
  terrain.markReady(1, 't1');
  terrain.markReady(0, 't0');
  terrain.markReady(2, 't2');
  terrain.update(100);
  terrain.update(100);
  assert.equal(terrain.initialWindowReady(), true);

  terrain.dispose();
  scenery.dispose();
  assert.equal(terrain.isDisposed, true);
  assert.equal(terrain.getStats().residentCount, 0);
  assert.equal(evicted.filter((e) => e.res.startsWith('t-')).length, 3);
  assert.equal(cancelled.length, 3);
});

test('worldStreamer: markError recovers requested cell and configure() updates margins & uploadBudget dynamically', () => {
  const reqs = [];
  const streamer = createWorldStreamer({
    cellCount: 10,
    cellLengthM: 500,
    minS: 0,
    maxS: 5000,
    lruCells: 3,
    backMargin: 200,
    aheadMargin: 400,
    uploadBudget: 1,
    onRequest: (idx, tok) => reqs.push({ idx, tok }),
    onUpload: (idx) => ({ idx }),
  });

  streamer.update(100);
  assert.deepEqual(reqs.map((r) => r.idx), [0]);
  assert.equal(streamer.markError(0, new Error('boom'), reqs[0].tok), true);
  assert.equal(streamer.stateOf(0), CELL_STATE.ABSENT);

  // Next update re-requests cell 0 cleanly.
  streamer.update(100);
  assert.equal(streamer.stateOf(0), CELL_STATE.REQUESTED);
  streamer.markReady(0, 'ok', reqs[1].tok);

  // Expand aheadMargin & uploadBudget dynamically.
  streamer.configure({ aheadMargin: 1200, uploadBudget: 2 });
  const r2 = streamer.update(100);
  assert.deepEqual(r2.uploaded, [0]);
  assert.deepEqual(r2.requested, [1, 2]);
});

test('flushReadyUploads: always uploads at least one item and respects budget', () => {
  const done = [];
  const queue = ['a', 'b', 'c'];
  const count = flushReadyUploads(queue, (x) => done.push(x), 0);
  assert.equal(count, 1);
  assert.deepEqual(done, ['a']);
  assert.deepEqual(queue, ['b', 'c']);
});

test('GeometryPool: reuses released geometry and disposes past maxPerBucket', () => {
  const pool = new GeometryPool(1);
  let disposed = 0;
  const g1 = { drawRange: [0, 10], setDrawRange(a, b) { this.drawRange = [a, b]; }, dispose() { disposed++; } };
  const g2 = { drawRange: [0, 5], setDrawRange(a, b) { this.drawRange = [a, b]; }, dispose() { disposed++; } };

  pool.release('terrain:1', g1);
  assert.deepEqual(g1.drawRange, [0, 0]);
  pool.release('terrain:1', g2);
  assert.equal(disposed, 1);
  assert.equal(pool.acquire('terrain:1'), g1);
  assert.equal(pool.acquire('terrain:1'), null);
});

test('worldStreamer: uploadBudgetMs accepts millisecond gating in configure & update', () => {
  const uploaded = [];
  const streamer = createWorldStreamer({
    cellCount: 4,
    cellLengthM: 500,
    minS: 0,
    maxS: 2000,
    lruCells: 4,
    backMargin: 0,
    aheadMargin: 2000,
    uploadBudget: 4,
    uploadBudgetMs: 100,
    onUpload: (idx) => {
      uploaded.push(idx);
      return idx;
    },
  });

  streamer.update(0);
  for (let i = 0; i < 4; i++) streamer.markReady(i, i);
  const res = streamer.update(0);
  assert.equal(res.uploaded.length, 4);
  assert.deepEqual(uploaded, [0, 1, 2, 3]);
});

