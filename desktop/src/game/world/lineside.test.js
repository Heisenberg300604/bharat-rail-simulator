// The web's extra lines and lineside details in desktop's per-cell form (worldGen.worker + lineside.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerState, handleWorkerRequest } from './workers/worldGen.worker.js';
import { QUALITY_PRESETS } from '../config/gameConfig.js';
import { PIECE_M } from './trackGen.js';

const start = (settings = { scenery: 'rich' }, quality = QUALITY_PRESETS.medium, routeDef = 'net-ndls-agc') => {
  const state = createWorkerState();
  const ready = handleWorkerRequest({ id: 1, type: 'init', routeDef, quality, settings }, state);
  assert.equal(ready.type, 'ready', ready.error);
  const cell = (kind, cellIndex) => {
    const res = handleWorkerRequest({ id: 2, type: 'cell', kind, cellIndex }, state);
    assert.equal(res.type, 'cell', res.error);
    return res.data;
  };
  return { state, ready, cell };
};

test('extra running lines are drawn with Rich scenery only, with tinted ballast', () => {
  const rich = start();
  const classic = start({ scenery: 'classic' });
  const extra = rich.state.trackParams.lines.filter((l) => l.extra);
  assert.ok(extra.length > 0, 'this leg has extra lines');
  assert.equal(classic.state.trackParams.lines.some((l) => l.extra || l.crossover), false);
  const piece = Math.floor((extra[0].extra.from + extra[0].extra.to) / 2 / PIECE_M);
  const a = rich.cell('track', piece);
  const b = classic.cell('track', piece);
  assert.ok(a.sleepers.length > b.sleepers.length);
  assert.equal(a.ballast.color.length, a.ballast.position.length);
  assert.equal(b.ballast.color, undefined);
  assert.deepEqual(Array.from(rich.cell('track', piece).ballast.color), Array.from(a.ballast.color));
});

test('lineside details: every kind has a place, inside the route, and no cell depends on another', () => {
  const { state, ready } = start();
  const plan = state.richCtx.lineside;
  const kinds = new Set([...plan.byCell.values()].flat().map((i) => i.kind));
  for (const k of ['cabin', 'tss', 'gang', 'lookout', 'drain', 'relay', 'rails', 'hoarding', 'heap', 'culvert']) assert.ok(kinds.has(k), k);
  const again = start();
  for (const c of [5, 2, 9]) {
    const x = handleWorkerRequest({ id: 3, type: 'cell', kind: 'rich', cellIndex: c }, state).data;
    const y = again.cell('rich', c);
    assert.deepEqual(x.near.position, y.near.position, `cell ${c}`);
    assert.deepEqual(x.people, y.people);
  }
  assert.ok(ready.richMaxCell > 9);
});

test('nothing solid stands on an extra line', () => {
  const { state } = start();
  const line = state.trackParams.lines.find((l) => l.extra);
  const mid = (line.extra.from + line.extra.to) / 2;
  const cell = Math.floor(mid / 600);
  const data = handleWorkerRequest({ id: 4, type: 'cell', kind: 'rich', cellIndex: cell }, state).data;
  const pts = [];
  const p = {};
  for (let s = Math.max(cell * 600, line.extra.from); s < Math.min((cell + 1) * 600, line.extra.to); s += 1) {
    line.sample(s, p);
    pts.push([p.x, p.y, p.z]);
  }
  // no lineside vertex above rail height within 1.6 m of the line's centre (a train is 3.25 m wide)
  let hits = 0;
  for (const layer of [data.near, data.far]) {
    if (!layer) continue;
    for (let i = 0; i < layer.position.length; i += 3) {
      const [x, y, z] = [layer.position[i], layer.position[i + 1], layer.position[i + 2]];
      for (const q of pts) if (Math.abs(x - q[0]) < 1.6 && Math.abs(z - q[2]) < 1.6 && Math.hypot(x - q[0], z - q[2]) < 1.6 && y > q[1] + 0.6 && y < q[1] + 4.5) { hits++; break; }
    }
  }
  assert.equal(hits, 0);
});

test('fewer verge tufts where the preset draws 3D grass round the camera', () => {
  const withGrass = start();
  const without = start(undefined, { ...QUALITY_PRESETS.medium, grassClumps: 0 });
  assert.ok(withGrass.cell('rich', 4).near.vertexCount < without.cell('rich', 4).near.vertexCount);
});
