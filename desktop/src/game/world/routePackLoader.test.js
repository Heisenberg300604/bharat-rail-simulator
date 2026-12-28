import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { CHUNK_KIND, encodeRoutePack } from './routePackFormat.js';
import { readRoutePackChunk, resetRoutePackLoader, packMatchesRequest, packHasKind } from './routePackLoader.js';

test('readRoutePackChunk reads via Range bytes + CRC32 + deflate-raw inflate', async () => {
  resetRoutePackLoader();
  const pack = encodeRoutePack({
    routeId: 'demo',
    lengthM: 2000,
    compressFn: (b) => deflateRawSync(b),
    chunks: [
      { kind: CHUNK_KIND.TERRAIN_FAR, cellIndex: 0, s0: 0, s1: 2000, data: { bounds: { size: 4000 }, position: new Float32Array([0, 0, 0]) } },
    ],
  });

  const mockFetch = async (_url, init) => {
    const range = init?.headers?.Range;
    const m = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
    assert.ok(m, `expected Range header, got ${range}`);
    const start = Number(m[1]);
    const end = Number(m[2]);
    const slice = pack.slice(start, end + 1);
    return {
      ok: true,
      headers: new Map(),
      arrayBuffer: async () => slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength),
    };
  };

  const out = await readRoutePackChunk('demo', 'terrainFar', 0, {
    isTauri: false,
    fetchFn: mockFetch,
    inflateFn: async (b) => new Uint8Array(inflateRawSync(b)),
  });
  assert.equal(out.bounds.size, 4000);
});

test('packMatchesRequest rejects classic mode and mismatched presets', () => {
  const meta = { terrainRowStep: 12, trackStepM: 3, sceneryDensity: 1, nearTrees: true };
  assert.equal(packMatchesRequest(meta, { terrainRowStep: 12, trackStepM: 3, sceneryDensity: 1 }, { scenery: 'rich' }), true);
  assert.equal(packMatchesRequest(meta, { terrainRowStep: 12, trackStepM: 3, sceneryDensity: 1 }, { scenery: 'classic' }), false);
  assert.equal(packMatchesRequest(meta, { terrainRowStep: 24, trackStepM: 8, sceneryDensity: 0.3 }, { scenery: 'rich' }), false);
});

test('packHasKind prevents 404 fetches for unbaked rich/track chunks', () => {
  const featured = { hasTrack: true, hasRich: false };
  const leg = { hasTrack: false, hasRich: false };
  assert.equal(packHasKind(featured, 'terrain'), true);
  assert.equal(packHasKind(featured, 'track'), true);
  assert.equal(packHasKind(featured, 'rich'), false);
  assert.equal(packHasKind(leg, 'track'), false);
  assert.equal(packHasKind(leg, 'scenery'), true);
});
