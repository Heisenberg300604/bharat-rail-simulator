// Tests for Phase 1C: Kit finishRaw/kitGeometryFromRaw, per-cell richScenery determinism
// & border ownership, worldGen.worker request/response round-trip, and worldGenClient
// Worker + sync fallback lifecycle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { Kit, kitGeometryFromRaw } from '../kit.js';
import {
  RICH_CELL,
  prepareRichScenery,
  generateRichSceneryCell,
} from '../richScenery.js';
import { buildRichScenery } from '../richScenerySync.js';
import { hexToLinearRgb } from '../sceneryTiles.js';
import { generateScenery, sceneryObjects } from '../sceneryGen.js';
import { ROUTE_DEFS } from '../../routes/index.js';
import { buildRoute } from '../../routes/buildRoute.js';
import { createTerrain } from '../terrain.js';
import {
  handleWorkerRequest,
  createWorkerState,
  collectTransferables,
} from './worldGen.worker.js';
import { createWorldGenClient } from './worldGenClient.js';

/** Straight 6 km route along +x so world x === s and z === -lat. */
function makeStraightRouteDef() {
  return {
    id: 'test-rich-straight',
    double: true,
    segments: [{ type: 'straight', length: 6000 }],
    profile: [],
    stations: [
      { id: 'st-a', name: 'Start Halt', hindi: 'प्रारंभ', code: 'STA', platformStart: 40, platformEnd: 460, layout: 'terminal' },
      { id: 'st-b', name: 'End Halt', hindi: 'अंत', code: 'STB', platformStart: 5400, platformEnd: 5820, layout: 'terminal' },
    ],
    speedLimits: [{ from: 0, to: 6000, kmh: 100 }],
    road: { from: 400, to: 5500, lateral: 32, width: 7 },
    levelCrossings: [{ id: 'lc1', s: 1800 }, { id: 'lc2', s: 3600 }],
    tunnels: [],
    bridges: [],
    scenery: { biome: 'plains', villages: [1500, 3900] },
  };
}

function assertRawEqual(a, b, label) {
  if (a === null || b === null) {
    assert.equal(a, b, `${label}: null mismatch`);
    return;
  }
  assert.equal(a.vertexCount, b.vertexCount, `${label}: vertexCount`);
  assert.deepEqual(a.boundingSphere, b.boundingSphere, `${label}: boundingSphere`);
  for (const key of ['position', 'normal', 'color', 'uv', 'aTile', 'index']) {
    assert.deepEqual(Array.from(a[key]), Array.from(b[key]), `${label}: ${key} mismatch`);
  }
}

// ---------------------------------------------------------------- Kit finishRaw / kitGeometryFromRaw
test('Kit: finishRaw returns transferable buffers and kitGeometryFromRaw wraps zero-copy', () => {
  const empty = new Kit();
  assert.equal(empty.finishRaw(), null);
  assert.equal(empty.finish(), null);
  assert.equal(kitGeometryFromRaw(null), null);

  const k1 = new Kit(64);
  k1.place(10, 2, -5, 0.3);
  k1.box(-2, 2, 0, 3, -1.5, 1.5, '#d8a060', { tile: 1, tw: 4, th: 3 });
  k1.shape('ico', 3, 1, 2, 1.5, 1.5, 1.5, '#4d7a32', { tile: 28, jitter: 0.1 });
  const raw = k1.finishRaw();
  assert.ok(raw);
  assert.ok(raw.vertexCount > 0);
  assert.ok(raw.position instanceof Float32Array);
  assert.ok(raw.normal instanceof Int8Array);
  assert.ok(raw.color instanceof Uint8Array);
  assert.ok(raw.uv instanceof Float32Array);
  assert.ok(raw.aTile instanceof Float32Array);
  assert.ok(raw.index instanceof Uint16Array);
  assert.equal(raw.boundingSphere.center.length, 3);
  assert.ok(raw.boundingSphere.radius > 0);
  assert.throws(() => k1.box(0, 1, 0, 1, 0, 1, '#ffffff'), /after finish/);

  const geo = kitGeometryFromRaw(raw);
  assert.ok(geo);
  // Zero copy: BufferAttribute holds exact same typed array views
  assert.equal(geo.attributes.position.array, raw.position);
  assert.equal(geo.attributes.normal.array, raw.normal);
  assert.equal(geo.attributes.color.array, raw.color);
  assert.equal(geo.attributes.uv.array, raw.uv);
  assert.equal(geo.attributes.aTile.array, raw.aTile);
  assert.equal(geo.index.array, raw.index);
  assert.ok(Math.abs(geo.boundingSphere.radius - raw.boundingSphere.radius) < 1e-6);

  // Classic finish() / build() matches identically
  const k2 = new Kit(64);
  k2.place(10, 2, -5, 0.3);
  k2.box(-2, 2, 0, 3, -1.5, 1.5, '#d8a060', { tile: 1, tw: 4, th: 3 });
  k2.shape('ico', 3, 1, 2, 1.5, 1.5, 1.5, '#4d7a32', { tile: 28, jitter: 0.1 });
  const g2 = k2.build();
  assert.deepEqual(Array.from(g2.attributes.position.array), Array.from(geo.attributes.position.array));
  assert.deepEqual(Array.from(g2.index.array), Array.from(geo.index.array));
  assert.ok(Math.abs(g2.boundingSphere.radius - geo.boundingSphere.radius) < 1e-6);

  // > 65535 vertices switches to Uint32Array index cleanly
  const big = new Kit(70000);
  big.place(0, 0, 0, 0);
  for (let i = 0; i < 3300; i++) big.box(0, 1, 0, 1, 0, 1, '#ffffff');
  const bigRaw = big.finishRaw();
  assert.ok(bigRaw.vertexCount > 65535);
  assert.ok(bigRaw.index instanceof Uint32Array);
  const bigGeo = kitGeometryFromRaw(bigRaw);
  assert.equal(bigGeo.index.array, bigRaw.index);
});

// ---------------------------------------------------------------- richScenery per-cell determinism & borders
test('richScenery: per-cell generation is deterministic regardless of cell order', () => {
  const built = buildRoute(ROUTE_DEFS[0]); // ndls-gzb (stations, road, crossings, villages)
  const T = createTerrain(built);
  const ctx = prepareRichScenery({ routeDef: built, route: built.geometry, terrain: T, density: 1 });

  const sampleCells = [0, 1, 2, 6, 12];
  const forward = new Map();
  for (const c of sampleCells) forward.set(c, generateRichSceneryCell(ctx, c));

  for (const c of [...sampleCells].reverse()) {
    const again = generateRichSceneryCell(ctx, c);
    const ref = forward.get(c);
    assertRawEqual(again.far, ref.far, `cell ${c} far`);
    assertRawEqual(again.near, ref.near, `cell ${c} near`);
    assert.deepEqual(again.people, ref.people, `cell ${c} people`);
    for (const k of ['buildings', 'tanks', 'roundTrees', 'tallTrees', 'palms']) {
      assert.deepEqual(Array.from(again.removed[k]), Array.from(ref.removed[k]), `cell ${c} removed.${k}`);
    }
  }
});

test('richScenery: items stay within their cell borders (no cross-cell overlap)', () => {
  const def = makeStraightRouteDef();
  const built = buildRoute(def);
  const T = createTerrain(built);
  const ctx = prepareRichScenery({ routeDef: built, route: built.geometry, terrain: T, density: 1 });

  // Verify every emitted vertex in far/near layers and every person stays inside [s0, s1]
  // (straight route along +x means world x === s).
  let totalVertices = 0;
  for (let c = ctx.minCell; c <= ctx.maxCell; c++) {
    const cell = generateRichSceneryCell(ctx, c);
    assert.equal(cell.s0, c * RICH_CELL);
    assert.equal(cell.s1, (c + 1) * RICH_CELL);
    for (const layer of [cell.far, cell.near]) {
      if (!layer) continue;
      const pos = layer.position;
      totalVertices += layer.vertexCount;
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i];
        assert.ok(x >= cell.s0 - 0.05 && x <= cell.s1 + 0.05, `cell ${c} vertex x=${x.toFixed(2)} outside [${cell.s0}, ${cell.s1}]`);
      }
    }
    for (const p of cell.people) {
      assert.ok(p.x >= cell.s0 && p.x <= cell.s1, `cell ${c} person x=${p.x.toFixed(2)} outside [${cell.s0}, ${cell.s1}]`);
    }
  }
  assert.ok(totalVertices > 1000, 'expected non-trivial rich geometry across route');
});

test('buildRichScenery wrapper integrates all cells and preserves removed Set + people', () => {
  const built = buildRoute(ROUTE_DEFS[0]);
  const T = createTerrain(built);
  const classic = sceneryObjects(generateScenery({ routeDef: built, route: built.geometry, terrain: T, quality: { sceneryDensity: 1 }, branchLines: [] }));
  const out = buildRichScenery({ routeDef: built, route: built.geometry, terrain: T, branchLines: [], classic, density: 1 });

  assert.ok(out.far.size > 0);
  assert.ok(out.near.size > 0);
  assert.ok(out.people.length > 0);
  assert.ok(out.removed instanceof Set);
  const allClassic = new Set([...classic.buildings, ...classic.tanks, ...classic.roundTrees, ...classic.tallTrees, ...classic.palms]);
  for (const r of out.removed) assert.ok(allClassic.has(r), 'removed item must come from classic list');
  for (const kit of out.far.values()) {
    const geo = kit.build();
    assert.ok(geo && geo.attributes.position.count > 0);
  }
});

// ---------------------------------------------------------------- worldGen.worker handleWorkerRequest
test('worldGen.worker: handleWorkerRequest round-trips terrain, track, scenery, rich cells & Bharat Network leg', () => {
  for (const routeInput of [ROUTE_DEFS[0], 'net-ndls-agc']) {
    const state = createWorkerState();
    const ready = handleWorkerRequest({ id: 1, type: 'init', routeDef: routeInput, quality: { terrainRowStep: 12, trackStepM: 3, sceneryDensity: 0.75 } }, state);
    assert.equal(ready.type, 'ready');
    assert.ok(ready.terrainCells > 0);
    assert.ok(ready.trackPieces > 0);
    assert.ok(ready.richMaxCell >= ready.richMinCell);

    const terrainRes = handleWorkerRequest({ id: 2, type: 'cell', kind: 'terrain', cellIndex: 0 }, state);
    assert.equal(terrainRes.type, 'cell');
    assert.ok(terrainRes.data.position instanceof Float32Array);
    assert.ok(terrainRes.data.index instanceof Uint32Array);

    const farRes = handleWorkerRequest({ id: 3, type: 'cell', kind: 'terrainFar', cellIndex: 0 }, state);
    assert.equal(farRes.type, 'cell');
    assert.equal(farRes.data.position.length, 12);

    const trackRes = handleWorkerRequest({ id: 4, type: 'cell', kind: 'track', cellIndex: 0 }, state);
    assert.equal(trackRes.type, 'cell');
    assert.ok(trackRes.data.ballast.position.length > 0);
    assert.ok(trackRes.data.sleepers instanceof Float32Array);

    const sceneryRes = handleWorkerRequest({ id: 5, type: 'cell', kind: 'scenery', cellIndex: 1 }, state);
    assert.equal(sceneryRes.type, 'cell');
    assert.equal(sceneryRes.data.cell, 1);

    const richRes = handleWorkerRequest({ id: 6, type: 'cell', kind: 'rich', cellIndex: 1 }, state);
    assert.equal(richRes.type, 'cell');
    assert.equal(richRes.data.cell, 1);
    const farGeo = kitGeometryFromRaw(richRes.data.far);
    assert.ok(farGeo && farGeo.attributes.position.count > 0);

    // Transferables are unique ArrayBuffers
    const xfers = collectTransferables(richRes.data);
    assert.ok(xfers.length > 0);
    assert.equal(new Set(xfers).size, xfers.length, 'duplicate ArrayBuffer in transfer list');

    const disp = handleWorkerRequest({ id: 7, type: 'dispose' }, state);
    assert.equal(disp.type, 'disposed');
    const after = handleWorkerRequest({ id: 8, type: 'cell', kind: 'terrain', cellIndex: 0 }, state);
    assert.equal(after.type, 'error');
  }
});

// ---------------------------------------------------------------- worldGenClient sync fallback & mock Worker
test('worldGenClient: sync fallback supports init, requestCell, cancelCell, cancelAll, and dispose', async () => {
  const client = createWorldGenClient();
  assert.equal(client.isWorker, false); // Node has no Worker global

  const built = buildRoute(ROUTE_DEFS[0]);
  // Passing a built route (with geometry functions) also strips cleanly
  const ready = await client.init(built, { terrainRowStep: 24, trackStepM: 8, sceneryDensity: 0.5 });
  assert.equal(ready.routeId, 'ndls-gzb');

  const [t0, tr0, s1, r1] = await Promise.all([
    client.requestCell('terrain', 0),
    client.requestCell('track', 0),
    client.requestCell('scenery', 1),
    client.requestCell('rich', 1),
  ]);
  assert.ok(t0.position.length > 0);
  assert.ok(tr0.rails.position.length > 0);
  assert.equal(s1.cell, 1);
  assert.equal(r1.cell, 1);

  // Cancel individual pending cell before microtask completes
  const pCancel = client.requestCell('terrain', 1);
  const pKeep = client.requestCell('terrain', 2);
  client.cancelCell('terrain', 1);
  await assert.rejects(pCancel, { name: 'AbortError' });
  const kept = await pKeep;
  assert.ok(kept.position.length > 0);

  // Cancel all
  const pAll1 = client.requestCell('track', 1);
  const pAll2 = client.requestCell('rich', 2);
  client.cancelAll();
  await assert.rejects(pAll1, { name: 'AbortError' });
  await assert.rejects(pAll2, { name: 'AbortError' });

  client.dispose();
  assert.equal(client.isDisposed, true);
  await assert.rejects(client.requestCell('terrain', 0), /disposed/);
});

test('worldGenClient: Worker mode routes messages and falls back seamlessly on worker error', async () => {
  const workerState = createWorkerState();
  let mockWorker = null;
  let failOnCell = false;

  const client = createWorldGenClient({
    cache: false,
    workerFactory() {
      mockWorker = {
        onmessage: null,
        onerror: null,
        terminated: false,
        postMessage(msg) {
          if (msg.type === 'cell' && failOnCell) {
            queueMicrotask(() => mockWorker.onerror?.({ message: 'Simulated worker crash' }));
            return;
          }
          const res = handleWorkerRequest(msg, workerState);
          queueMicrotask(() => {
            if (!mockWorker.terminated) mockWorker.onmessage?.({ data: res });
          });
        },
        terminate() {
          this.terminated = true;
        },
      };
      return mockWorker;
    },
  });

  assert.equal(client.isWorker, true);
  const ready = await client.init(ROUTE_DEFS[0], { terrainRowStep: 24, trackStepM: 8, sceneryDensity: 0.5 });
  assert.equal(ready.routeId, 'ndls-gzb');

  const cell0 = await client.requestCell('terrain', 0);
  assert.ok(cell0.position.length > 0);

  // Simulate worker error mid-flight: client should fall back to sync and resolve the pending cell
  failOnCell = true;
  const fallbackCell = await client.requestCell('rich', 1);
  assert.equal(client.isWorker, false);
  assert.equal(mockWorker.terminated, true);
  assert.equal(fallbackCell.cell, 1);
  assert.ok(fallbackCell.far.vertexCount > 0);

  client.dispose();
});

test('worldGen.worker: hexToLinearRgb matches THREE.Color and worker generates transferable nearGrass', () => {
  for (const hex of ['#9aa865', '#c2b48a', '#5f8f3e', '#ffffff', '#000000', '#f80']) {
    const c = new THREE.Color(hex);
    const got = hexToLinearRgb(hex);
    assert.ok(Math.abs(got[0] - c.r) < 1e-12, `${hex}.r`);
    assert.ok(Math.abs(got[1] - c.g) < 1e-12, `${hex}.g`);
    assert.ok(Math.abs(got[2] - c.b) < 1e-12, `${hex}.b`);
  }

  const state = createWorkerState();
  handleWorkerRequest(
    { id: 1, type: 'init', routeDef: ROUTE_DEFS[0], quality: { terrainRowStep: 24, trackStepM: 8, sceneryDensity: 1, nearTrees: true } },
    state,
  );
  const res = handleWorkerRequest({ id: 2, type: 'cell', kind: 'scenery', cellIndex: 1 }, state);
  assert.ok(res.data.nearGrass && res.data.nearGrass.n > 0);
  assert.ok(res.data.nearGrass.x instanceof Float32Array);
  const xfers = collectTransferables(res.data);
  assert.ok(xfers.includes(res.data.nearGrass.x.buffer));
});

test('worldGenClient: priority queue dispatches track > near terrain > scenery > rich > far terrain', async () => {
  const dispatched = [];
  const pendingReplies = [];
  let mockWorker = null;
  const client = createWorldGenClient({
    maxInFlight: 1,
    workerFactory() {
      mockWorker = {
        onmessage: null,
        onerror: null,
        postMessage(msg) {
          if (msg.type === 'init') {
            queueMicrotask(() => mockWorker.onmessage?.({ data: { id: msg.id, type: 'ready' } }));
            return;
          }
          if (msg.type === 'cell') {
            dispatched.push({ kind: msg.kind, cellIndex: msg.cellIndex });
            pendingReplies.push(() => mockWorker.onmessage?.({ data: { id: msg.id, type: 'cell', kind: msg.kind, cellIndex: msg.cellIndex, data: { ok: true } } }));
          }
        },
        terminate() {},
      };
      return mockWorker;
    },
  });

  await client.init(ROUTE_DEFS[0]);
  // Occupy single in-flight slot so remaining 5 sit in queue
  const pBlocker = client.requestCell('terrainFar', 0, { distance: 5000 });
  const pFarT = client.requestCell('terrain', 9, { distance: 2500 });
  const pRich = client.requestCell('rich', 2, { distance: 100 });
  const pScen = client.requestCell('scenery', 1, { distance: 100 });
  const pNearT = client.requestCell('terrain', 1, { distance: 200 });
  const pTrack = client.requestCell('track', 5, { distance: 400 });

  while (pendingReplies.length > 0) {
    pendingReplies.shift()();
    await Promise.resolve();
  }
  await Promise.all([pBlocker, pFarT, pRich, pScen, pNearT, pTrack]);

  assert.deepEqual(
    dispatched.map((d) => `${d.kind}:${d.cellIndex}`),
    ['terrainFar:0', 'track:5', 'terrain:1', 'scenery:1', 'rich:2', 'terrain:9'],
  );
  client.dispose();
});
