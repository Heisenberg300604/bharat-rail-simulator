import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { sniffModelBytes, gunzip, glbFromDownload } from './glbBytes.js';

// a stand-in GLB: the "glTF" magic, version 2, then some compressible and some random bytes
function fakeGlb(n = 50000) {
  const b = Buffer.alloc(n);
  b.write('glTF', 0, 'latin1');
  b.writeUInt32LE(2, 4);
  b.writeUInt32LE(n, 8);
  for (let i = 12; i < n; i++) b[i] = i % 7 === 0 ? (i * 2654435761) >>> 24 : i % 13;
  return b;
}
const toArrayBuffer = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

test('sniffModelBytes recognises gzip, GLB and anything else', () => {
  assert.equal(sniffModelBytes(new Uint8Array([0x1f, 0x8b, 8, 0])), 'gzip');
  assert.equal(sniffModelBytes(new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0])), 'glb');
  assert.equal(sniffModelBytes(toArrayBuffer(fakeGlb(64))), 'glb');
  assert.equal(sniffModelBytes(new TextEncoder().encode('<!DOCTYPE html>')), null); // an SPA 404 page
  assert.equal(sniffModelBytes(new Uint8Array([0x1f])), null);
  assert.equal(sniffModelBytes(new Uint8Array([])), null);
  assert.equal(sniffModelBytes(new ArrayBuffer(0)), null);
});

test('gunzip round-trips bytes gzipped by node:zlib', async () => {
  const glb = fakeGlb();
  const gz = gzipSync(glb, { level: 9 });
  assert.ok(gz.length < glb.length);
  const out = await gunzip(toArrayBuffer(gz));
  assert.ok(out instanceof ArrayBuffer);
  assert.deepEqual(Buffer.from(out), glb);
});

test('glbFromDownload: gzip is unpacked, an already-decoded GLB passes through', async () => {
  const glb = fakeGlb();
  const unpacked = await glbFromDownload(toArrayBuffer(gzipSync(glb, { level: 9 })));
  assert.deepEqual(Buffer.from(unpacked), glb);
  const plain = toArrayBuffer(glb);
  assert.equal(await glbFromDownload(plain), plain);
});

test('glbFromDownload rejects anything that is not a GLB', async () => {
  await assert.rejects(glbFromDownload(toArrayBuffer(Buffer.from('<!DOCTYPE html><html></html>'))));
  await assert.rejects(glbFromDownload(toArrayBuffer(gzipSync(Buffer.from('not a model at all')))));
  const broken = gzipSync(fakeGlb());
  await assert.rejects(glbFromDownload(toArrayBuffer(broken.subarray(0, broken.length >> 1)))); // truncated download
});
