import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSmartRouteCache, buildRouteCacheKey, encodeCellForDisk, decodeCellFromDisk } from './smartCache.js';

test('smartRouteCache: stores and retrieves cells, tracks hits and misses', () => {
  const cache = createSmartRouteCache({ maxRoutes: 2, maxTotalCells: 10 });
  const key = buildRouteCacheKey({ id: 'konkan' }, { terrainRowStep: 12 }, { scenery: 'rich' });
  assert.equal(cache.getCell(key, 'scenery', 0), undefined);

  const cell0 = { trees: 42 };
  cache.setCell(key, 'scenery', 0, cell0);
  assert.equal(cache.hasRoute(key), true);
  assert.equal(cache.getCell(key, 'scenery', 0), cell0);

  const st = cache.stats();
  assert.equal(st.hits, 1);
  assert.equal(st.misses, 1);
  assert.equal(st.totalCells, 1);
});

test('smartRouteCache: evicts least-recently-used route when maxRoutes exceeded', () => {
  const cache = createSmartRouteCache({ maxRoutes: 2, maxTotalCells: 20 });
  const k1 = buildRouteCacheKey({ id: 'r1' });
  const k2 = buildRouteCacheKey({ id: 'r2' });
  const k3 = buildRouteCacheKey({ id: 'r3' });

  cache.setCell(k1, 'terrain', 1, { id: '1' });
  cache.setCell(k2, 'terrain', 2, { id: '2' });
  // Touch k1 so k2 becomes oldest
  assert.deepEqual(cache.getCell(k1, 'terrain', 1), { id: '1' });
  cache.setCell(k3, 'terrain', 3, { id: '3' });

  assert.equal(cache.hasRoute(k1), true);
  assert.equal(cache.hasRoute(k2), false);
  assert.equal(cache.hasRoute(k3), true);
});

test('smartRouteCache: enforces maxTotalCells cap across routes', () => {
  const cache = createSmartRouteCache({ maxRoutes: 3, maxTotalCells: 3 });
  const k1 = buildRouteCacheKey({ id: 'r1' });
  cache.setCell(k1, 'scenery', 0, { i: 0 });
  cache.setCell(k1, 'scenery', 1, { i: 1 });
  cache.setCell(k1, 'scenery', 2, { i: 2 });
  cache.setCell(k1, 'scenery', 3, { i: 3 });

  assert.equal(cache.stats().totalCells, 3);
  assert.equal(cache.getCell(k1, 'scenery', 0), undefined);
  assert.deepEqual(cache.getCell(k1, 'scenery', 3), { i: 3 });
});

test('encodeCellForDisk / decodeCellFromDisk: losslessly round-trips TypedArrays and Sets', () => {
  const original = {
    cell: 4,
    pos: new Float32Array([1.5, -2.25, 3.75]),
    idx: new Uint16Array([0, 1, 2]),
    removed: new Set([3, 7]),
    nested: { ok: true, count: 12 },
  };
  const bytes = encodeCellForDisk(original);
  const decoded = decodeCellFromDisk(bytes);
  assert.equal(decoded.cell, 4);
  assert.ok(decoded.pos instanceof Float32Array);
  assert.deepEqual([...decoded.pos], [1.5, -2.25, 3.75]);
  assert.ok(decoded.idx instanceof Uint16Array);
  assert.deepEqual([...decoded.idx], [0, 1, 2]);
  assert.ok(decoded.removed instanceof Set);
  assert.deepEqual([...decoded.removed], [3, 7]);
  assert.deepEqual(decoded.nested, { ok: true, count: 12 });
});
