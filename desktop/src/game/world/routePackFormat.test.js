import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import {
  CHUNK_KIND,
  ENTRY_FLAG_DEFLATE_RAW,
  ENTRY_FLAG_QUANTIZED,
  HEADER_BYTES,
  crc32,
  encodeRoutePack,
  parseRoutePackHeader,
  parseRoutePackToc,
  decodeChunkEnvelope,
} from './routePackFormat.js';

test('crc32 matches IEEE 802.3 known vector', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('BRSP v1 encodes quantized terrain + deflate-raw and round-trips within 1 cm', () => {
  const position = new Float32Array([0, 214.123, 0, 10, 260.789, 5, 20, 214.0, 10]);
  const normal = new Float32Array([0, 1, 0, 0.25, 0.96, 0, -0.5, 0.86, 0]);
  const color = new Float32Array([0.3, 0.6, 0.2, 0.5, 0.5, 0.4, 0.9, 0.8, 0.7]);
  const index = new Uint32Array([0, 1, 2]);
  const pack = encodeRoutePack({
    routeId: 'test-route',
    lengthM: 12000,
    compressFn: (b) => deflateRawSync(b, { level: 6 }),
    chunks: [
      {
        kind: CHUNK_KIND.TERRAIN_REGION,
        cellIndex: 0,
        s0: 0,
        s1: 480,
        quantizeTerrain: true,
        data: { rowStart: 0, rowEnd: 1, position, normal, color, index },
      },
      {
        kind: CHUNK_KIND.META_PROPS,
        cellIndex: 0,
        s0: 0,
        s1: 12000,
        data: { chimneys: [{ s: 100, lat: 40 }], ids: new Set(['a', 'b']) },
      },
    ],
  });

  const header = parseRoutePackHeader(pack.subarray(0, HEADER_BYTES));
  assert.equal(header.version, 1);
  assert.equal(header.chunkCount, 2);
  const toc = parseRoutePackToc(pack.subarray(header.tocOffset, header.tocOffset + header.tocBytes), header.chunkCount);
  const tEntry = toc.find((e) => e.kind === CHUNK_KIND.TERRAIN_REGION);
  assert.ok(tEntry);
  assert.ok((tEntry.flags & ENTRY_FLAG_QUANTIZED) !== 0);

  const stored = pack.subarray(tEntry.offset, tEntry.offset + tEntry.packedBytes);
  assert.equal(crc32(stored), tEntry.crc32);
  const raw = (tEntry.flags & ENTRY_FLAG_DEFLATE_RAW) !== 0 ? new Uint8Array(inflateRawSync(stored)) : stored;
  const decoded = decodeChunkEnvelope(raw);
  for (let i = 0; i < position.length; i++) {
    assert.ok(Math.abs(decoded.position[i] - position[i]) < 0.01, `pos[${i}] drift`);
  }
  assert.deepEqual([...decoded.index], [0, 1, 2]);

  const mEntry = toc.find((e) => e.kind === CHUNK_KIND.META_PROPS);
  const mStored = pack.subarray(mEntry.offset, mEntry.offset + mEntry.packedBytes);
  const mRaw = (mEntry.flags & ENTRY_FLAG_DEFLATE_RAW) !== 0 ? new Uint8Array(inflateRawSync(mStored)) : mStored;
  const mDecoded = decodeChunkEnvelope(mRaw);
  assert.ok(mDecoded.ids instanceof Set && mDecoded.ids.has('b'));
});


test('parseRoutePackHeader accepts both BRSP v1 and v2 headers', () => {
  const buf = new Uint8Array(64);
  buf[0] = 0x42; // 'B'
  buf[1] = 0x52; // 'R'
  buf[2] = 0x53; // 'S'
  buf[3] = 0x50; // 'P'
  const view = new DataView(buf.buffer);
  view.setUint16(4, 2, true); // BRSP_VERSION_V2
  view.setUint16(6, 7, true); // flags
  view.setBigUint64(8, 0x0102030405060708n, true);
  view.setFloat32(16, 12345.0, true);
  view.setBigUint64(24, 64n, true);
  view.setUint32(32, 0, true);
  view.setUint32(36, 0, true);

  const parsed = parseRoutePackHeader(buf);
  assert.equal(parsed.version, 2);
  assert.equal(parsed.flags, 7);
});
