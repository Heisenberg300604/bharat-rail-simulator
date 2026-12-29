import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNearTreeGeometries, buildOpaqueGrassClumpGeometry, buildGrassCardClumpGeometry } from './models/plants.js';
import { encodeHeight16, decodeHeight16, wrapRingRow, S_ROWS } from './corridorGrassMath.js';

test('buildNearTreeGeometries: round, tall, palm have valid draw ranges, finite normals, and aCanopyDepth in [0, 1]', () => {
  const trees = buildNearTreeGeometries(17);
  for (const kind of ['round', 'tall', 'palm']) {
    const entry = trees[kind];
    assert.ok(entry && entry.geometry, `missing ${kind} geometry`);
    const { geometry, mainCount, shadowStart, shadowCount } = entry;
    assert.ok(mainCount > 0, `${kind} mainCount > 0`);
    assert.equal(shadowStart, mainCount, `${kind} shadowStart === mainCount`);
    assert.ok(shadowCount > 0 && shadowCount < mainCount, `${kind} shadowCount < mainCount`);
    assert.equal(geometry.index.count, mainCount + shadowCount);

    const norm = geometry.attributes.normal.array;
    for (let i = 0; i < norm.length; i++) {
      assert.ok(Number.isFinite(norm[i]), `${kind} normal[${i}] finite`);
    }
    const depth = geometry.attributes.aCanopyDepth.array;
    for (let i = 0; i < depth.length; i++) {
      assert.ok(depth[i] >= 0 && depth[i] <= 1, `${kind} aCanopyDepth[${i}] in [0, 1]`);
    }
    geometry.dispose();
  }
});

test('buildOpaqueGrassClumpGeometry: <= 32 triangles, finite positions/normals, aBladeT in [0, 1]', () => {
  const geo = buildOpaqueGrassClumpGeometry(29);
  const tris = geo.index.count / 3;
  assert.ok(tris > 0 && tris <= 32, `expected <= 32 triangles, got ${tris}`);

  const pos = geo.attributes.position.array;
  const norm = geo.attributes.normal.array;
  for (let i = 0; i < pos.length; i++) {
    assert.ok(Number.isFinite(pos[i]), `pos[${i}] finite`);
    assert.ok(Number.isFinite(norm[i]), `norm[${i}] finite`);
  }
  const bladeT = geo.attributes.aBladeT.array;
  for (let i = 0; i < bladeT.length; i++) {
    assert.ok(bladeT[i] >= 0 && bladeT[i] <= 1, `aBladeT[${i}] in [0, 1]`);
  }
  geo.dispose();
});

test('buildGrassCardClumpGeometry: 16 triangles, valid uv + finite normals, aBladeT in [0, 1]', () => {
  const geo = buildGrassCardClumpGeometry(29);
  assert.equal(geo.index.count / 3, 16, 'expected 4 curved cards × 4 tris = 16 tris');
  const pos = geo.attributes.position.array;
  const norm = geo.attributes.normal.array;
  const uv = geo.attributes.uv.array;
  const bladeT = geo.attributes.aBladeT.array;
  for (let i = 0; i < pos.length; i++) {
    assert.ok(Number.isFinite(pos[i]), `pos[${i}] finite`);
    assert.ok(Number.isFinite(norm[i]), `norm[${i}] finite`);
  }
  for (let i = 0; i < uv.length; i++) assert.ok(uv[i] >= 0 && uv[i] <= 1, `uv[${i}] in [0, 1]`);
  for (let i = 0; i < bladeT.length; i++) assert.ok(bladeT[i] >= 0 && bladeT[i] <= 1, `aBladeT[${i}] in [0, 1]`);
  geo.dispose();
});

test('corridor ring-buffer math: 16-bit height accuracy < 0.01 m over 600 m span and continuous row wrapping', () => {
  const yMin = -120;
  const ySpan = 600;
  for (let y = -120; y <= 480; y += 13.73) {
    const [hi, lo] = encodeHeight16(y, yMin, ySpan);
    const decoded = decodeHeight16(hi, lo, yMin, ySpan);
    assert.ok(Math.abs(decoded - y) < 0.01, `height error ${Math.abs(decoded - y)} >= 0.01 at y=${y}`);
  }

  for (let r = -512; r <= 512; r++) {
    const w = wrapRingRow(r, S_ROWS);
    assert.ok(w >= 0 && w < S_ROWS);
    const next = wrapRingRow(r + 1, S_ROWS);
    assert.equal(next, (w + 1) % S_ROWS);
  }
});
