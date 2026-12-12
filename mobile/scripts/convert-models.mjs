#!/usr/bin/env node
// convert-models.mjs — copy the web game's GLB models into the Unity project in a form
// glTFast reads without extra packages:
//   * EXT_meshopt_compression buffers are decoded (meshopt decoder shipped with three.js)
//   * EXT_texture_webp images are converted to JPEG (PNG if they have alpha) with macOS `sips`
// Geometry, materials, node names and KHR_mesh_quantization are kept unchanged, so the
// app draws exactly the web's models. Each model's LICENSE file is copied beside it.
//
// Run from mobile/:   node scripts/convert-models.mjs
// Reads only web/public/assets/models (never writes to web/).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mobile = path.resolve(here, '..');
const web = path.resolve(mobile, '../web');
const SRC = path.join(web, 'public/assets/models');
const DST = path.join(mobile, 'Assets/Resources/Models');
const { MeshoptDecoder } = await import(pathToFileURL(path.join(web, 'node_modules/three/examples/jsm/libs/meshopt_decoder.module.js')).href);
await MeshoptDecoder.ready;

function readGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  let off = 12;
  let json = null;
  let bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}

function writeGlb(json, bin) {
  const pad = (b, c) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), c)]) : b);
  const j = pad(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
  const b = pad(bin, 0);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8);
  const ch = (len, type) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(len, 0);
    h.writeUInt32LE(type, 4);
    return h;
  };
  return Buffer.concat([head, ch(j.length, 0x4e4f534a), j, ch(b.length, 0x004e4942), b]);
}

/** WebP → JPEG (quality 92) when the image has no alpha, else PNG. Unity re-compresses every
 *  texture to ASTC on import, so this only sets the size of the files kept in git. */
function convertWebp(bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brs-webp-'));
  const a = path.join(dir, 'in.webp');
  fs.writeFileSync(a, bytes);
  const alpha = /hasAlpha: yes/.test(execFileSync('sips', ['-g', 'hasAlpha', a], { encoding: 'utf8' }));
  const b = path.join(dir, alpha ? 'out.png' : 'out.jpg');
  const args = alpha ? ['-s', 'format', 'png'] : ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92'];
  execFileSync('sips', [...args, a, '--out', b], { stdio: 'ignore' });
  const out = fs.readFileSync(b);
  fs.rmSync(dir, { recursive: true, force: true });
  return { data: out, mimeType: alpha ? 'image/png' : 'image/jpeg' };
}

function convert(file) {
  const { json, bin } = readGlb(fs.readFileSync(file));
  if ((json.buffers ?? []).length > 1 || json.buffers?.[0]?.uri) {
    // only the GLB's own BIN chunk holds data; meshopt fallback buffers are empty placeholders
    for (const [i, b] of json.buffers.entries()) if (i > 0 && !b.extensions?.EXT_meshopt_compression?.fallback && b.uri) throw new Error(`${file}: external buffer`);
  }
  const chunks = [];
  let size = 0;
  const append = (data) => {
    const start = size;
    chunks.push(Buffer.from(data));
    size += data.length;
    const padLen = (4 - (size % 4)) % 4;
    if (padLen) {
      chunks.push(Buffer.alloc(padLen));
      size += padLen;
    }
    return start;
  };
  const viewData = json.bufferViews.map((v) => {
    const ext = v.extensions?.EXT_meshopt_compression;
    if (!ext) return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const src = bin.subarray(ext.byteOffset ?? 0, (ext.byteOffset ?? 0) + ext.byteLength);
    const out = new Uint8Array(ext.count * ext.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, ext.count, ext.byteStride, src, ext.mode, ext.filter ?? 'NONE');
    return out;
  });
  // WebP images → JPEG/PNG (each image has its own buffer view in these files)
  for (const img of json.images ?? []) {
    if (img.mimeType !== 'image/webp') continue;
    const { data, mimeType } = convertWebp(Buffer.from(viewData[img.bufferView]));
    viewData[img.bufferView] = data;
    img.mimeType = mimeType;
  }
  json.bufferViews.forEach((v, i) => {
    v.buffer = 0;
    v.byteOffset = append(viewData[i]);
    v.byteLength = viewData[i].length;
    if (v.extensions) {
      delete v.extensions.EXT_meshopt_compression;
      if (!Object.keys(v.extensions).length) delete v.extensions;
    }
  });
  json.buffers = [{ byteLength: size }];
  for (const t of json.textures ?? []) {
    const w = t.extensions?.EXT_texture_webp;
    if (w) {
      t.source = w.source;
      delete t.extensions.EXT_texture_webp;
      if (!Object.keys(t.extensions).length) delete t.extensions;
    }
  }
  const drop = new Set(['EXT_meshopt_compression', 'EXT_texture_webp']);
  for (const k of ['extensionsUsed', 'extensionsRequired']) {
    if (!json[k]) continue;
    json[k] = json[k].filter((e) => !drop.has(e));
    if (!json[k].length) delete json[k];
  }
  return writeGlb(json, Buffer.concat(chunks));
}

let n = 0;
for (const folder of ['locomotive', 'stock', 'station']) {
  const from = path.join(SRC, folder);
  const to = path.join(DST, folder[0].toUpperCase() + folder.slice(1));
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from).sort()) {
    const src = path.join(from, f);
    if (f.endsWith('-LICENSE.txt')) fs.copyFileSync(src, path.join(to, f));
    if (!f.endsWith('.glb')) continue;
    const out = convert(src);
    fs.writeFileSync(path.join(to, f), out);
    n++;
    console.log(`${folder}/${f}: ${(fs.statSync(src).size / 1e6).toFixed(2)} MB -> ${(out.length / 1e6).toFixed(2)} MB`);
  }
}
console.log(`converted ${n} models into ${path.relative(mobile, DST)}`);
