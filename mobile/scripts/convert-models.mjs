#!/usr/bin/env node
// convert-models.mjs — copy the web game's GLB models into the Unity project in a form
// glTFast reads without extra packages:
//   * EXT_meshopt_compression buffers are decoded (meshopt decoder shipped with three.js)
//   * EXT_texture_webp images are converted to JPEG (PNG if they have alpha) with macOS `sips`
// Geometry, materials, node names and KHR_mesh_quantization are kept unchanged, so the
// app draws exactly the web's models. Each model's LICENSE file is copied beside it.
//
// Mobile pass (P8, APK size; the app's look is unchanged because it never reads what is dropped):
//   * texture slots the app never samples are unlinked: normalTexture and occlusionTexture everywhere,
//     metallicRoughnessTexture outside Stock/ (Train/VehicleModels.Convert draws every GLB with
//     BharatRail/Vehicle = base colour + emissive only; Train/CoachLiveries reads the coaches' MR palette);
//   * vertex streams nothing reads are dropped: TANGENT (no normal maps) and TEXCOORD_1+ (VehicleModels.Merge
//     keeps position, normal, uv0);
//   * primitives without an index buffer (the BTPN tank: 109k vertices for 36k triangles) are welded: identical
//     vertices (byte-equal in every kept attribute) are shared through an index buffer. Lossless;
//   * images, textures, accessors and buffer views left unused are removed (so the GLB carries no dead bytes);
//   * images of 512 px or more are written as files in <Folder>/Textures/ and referenced by a relative uri:
//     glTFast then uses the project's Texture2D asset, which Editor/ModelImportSettings.cs compresses (ASTC on
//     Android). Embedded images would ship as uncompressed RGB(A)32 (glTFast's own texture sub-assets);
//   * the station building is written to Assets/_Game/Models/Station (outside Resources: nothing loads it yet,
//     and everything under Resources ships). Move it back when a builder uses it (web Station.jsx).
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
const web = process.env.WEB_DIR ?? path.resolve(mobile, '../web'); // see sync-shared.sh
const SRC = path.join(web, 'public/assets/models');
const DST = path.join(mobile, 'Assets/Resources/Models');
// folder -> where its converted models go (see "Mobile pass" above)
const DST_OF = {
  locomotive: path.join(DST, 'Locomotive'),
  stock: path.join(DST, 'Stock'),
  station: path.join(mobile, 'Assets/_Game/Models/Station'),
  lineside: path.join(DST, 'Lineside'), // OHE mast, signal, track machines (World/LinesideBuilder.cs)
};
const EXTERNAL_MIN_PX = 512;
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

function convert(file, folder, outDir, stem) {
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
  for (const t of json.textures ?? []) {
    const w = t.extensions?.EXT_texture_webp;
    if (w) {
      t.source = w.source;
      delete t.extensions.EXT_texture_webp;
      if (!Object.keys(t.extensions).length) delete t.extensions;
    }
  }
  mobilePass(json, viewData, folder, outDir, stem);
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
  const drop = new Set(['EXT_meshopt_compression', 'EXT_texture_webp']);
  for (const k of ['extensionsUsed', 'extensionsRequired']) {
    if (!json[k]) continue;
    json[k] = json[k].filter((e) => !drop.has(e));
    if (!json[k].length) delete json[k];
  }
  return writeGlb(json, Buffer.concat(chunks));
}

/** Pixel size of a PNG / JPEG. */
function imageSize(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return [0, 0];
}

const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Weld (header): give every non-indexed triangle primitive an index buffer over its distinct vertices. New
 *  accessors and buffer views are appended; the old ones become unused and are removed by the caller. */
function weldUnindexed(json, viewData) {
  for (const me of json.meshes ?? [])
    for (const p of me.primitives) {
      if (p.indices !== undefined || (p.mode ?? 4) !== 4 || p.targets) continue;
      const names = Object.keys(p.attributes);
      const src = names.map((k) => {
        const a = json.accessors[p.attributes[k]];
        if (a.sparse || a.bufferView === undefined) return null;
        const size = COMPONENT_BYTES[a.componentType] * TYPE_COUNT[a.type];
        const stride = json.bufferViews[a.bufferView].byteStride ?? size;
        return { a, size, stride, data: Buffer.from(viewData[a.bufferView]), off: a.byteOffset ?? 0 };
      });
      if (src.some((x) => !x)) continue;
      const count = src[0].a.count;
      const map = new Map();
      const keep = [];
      const indices = new Uint32Array(count);
      for (let v = 0; v < count; v++) {
        const key = src.map((x) => x.data.subarray(x.off + v * x.stride, x.off + v * x.stride + x.size).toString('latin1')).join('|');
        let ix = map.get(key);
        if (ix === undefined) { ix = keep.length; map.set(key, ix); keep.push(v); }
        indices[v] = ix;
      }
      if (keep.length === count) continue;
      names.forEach((k, j) => {
        const x = src[j];
        const pad = (4 - (x.size % 4)) % 4; // vertex attributes stay 4-byte aligned
        const outStride = x.size + pad;
        const out = Buffer.alloc(outStride * keep.length);
        keep.forEach((v, n) => x.data.copy(out, n * outStride, x.off + v * x.stride, x.off + v * x.stride + x.size));
        viewData.push(out);
        json.bufferViews.push({ buffer: 0, byteLength: out.length, ...(pad ? { byteStride: outStride } : {}), target: 34962 });
        const na = { ...x.a, bufferView: json.bufferViews.length - 1, byteOffset: 0, count: keep.length };
        json.accessors.push(na);
        p.attributes[k] = json.accessors.length - 1;
      });
      const small = keep.length < 65536;
      const ib = small ? Buffer.from(Uint16Array.from(indices).buffer) : Buffer.from(indices.buffer);
      viewData.push(ib);
      json.bufferViews.push({ buffer: 0, byteLength: ib.length, target: 34963 });
      json.accessors.push({ bufferView: json.bufferViews.length - 1, byteOffset: 0, componentType: small ? 5123 : 5125, count, type: 'SCALAR' });
      p.indices = json.accessors.length - 1;
      console.log(`  welded ${me.name ?? 'mesh'}: ${count} -> ${keep.length} vertices`);
    }
}

/** The mobile pass (header): unlink unread texture slots, drop unread vertex streams, remove what is left
 *  unused, write big images as files. Edits json and viewData (index = buffer view) in place. */
function mobilePass(json, viewData, folder, outDir, stem) {
  const dropSlots = ['normalTexture', 'occlusionTexture'];
  for (const m of json.materials ?? []) {
    for (const k of dropSlots) delete m[k];
    if (folder !== 'stock' && m.pbrMetallicRoughness) delete m.pbrMetallicRoughness.metallicRoughnessTexture;
  }
  for (const me of json.meshes ?? [])
    for (const p of me.primitives) {
      for (const k of Object.keys(p.attributes)) if (k === 'TANGENT' || /^TEXCOORD_[1-9]/.test(k)) delete p.attributes[k];
      for (const t of p.targets ?? []) delete t.TANGENT;
    }

  weldUnindexed(json, viewData);

  // textures still referenced by a material
  const usedTex = new Set();
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object' && /Texture$/.test(k) && Number.isInteger(v.index)) usedTex.add(v.index);
      else walk(v);
    }
  };
  for (const m of json.materials ?? []) walk(m);
  const texMap = new Map();
  const textures = [];
  (json.textures ?? []).forEach((t, i) => { if (usedTex.has(i)) { texMap.set(i, textures.length); textures.push(t); } });
  const remapTex = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object' && /Texture$/.test(k) && Number.isInteger(v.index)) v.index = texMap.get(v.index);
      else remapTex(v);
    }
  };
  for (const m of json.materials ?? []) remapTex(m);
  const usedImg = new Set(textures.map((t) => t.source));
  const imgMap = new Map();
  const images = [];
  (json.images ?? []).forEach((im, i) => { if (usedImg.has(i)) { imgMap.set(i, images.length); images.push(im); } });
  for (const t of textures) t.source = imgMap.get(t.source);
  const usedSamplers = new Set(textures.map((t) => t.sampler).filter((x) => x !== undefined));
  if (json.samplers) {
    const sMap = new Map();
    const samplers = [];
    json.samplers.forEach((sm, i) => { if (usedSamplers.has(i)) { sMap.set(i, samplers.length); samplers.push(sm); } });
    for (const t of textures) if (t.sampler !== undefined) t.sampler = sMap.get(t.sampler);
    if (samplers.length) json.samplers = samplers; else delete json.samplers;
  }
  if (textures.length) json.textures = textures; else delete json.textures;
  if (images.length) json.images = images; else delete json.images;

  // big images -> files beside the model (Textures/<stem>-<n>.jpg|png), uri relative to the .glb
  images.forEach((im, n) => {
    const data = viewData[im.bufferView];
    const [w, h] = imageSize(Buffer.from(data));
    if (Math.max(w, h) < EXTERNAL_MIN_PX) return;
    const ext = im.mimeType === 'image/png' ? 'png' : 'jpg';
    const rel = `Textures/${stem}-${n}.${ext}`;
    fs.mkdirSync(path.join(outDir, 'Textures'), { recursive: true });
    fs.writeFileSync(path.join(outDir, rel), data);
    written.add(path.join(outDir, rel));
    delete im.bufferView;
    delete im.mimeType;
    im.uri = rel;
  });

  // accessors still referenced
  const usedAcc = new Set();
  for (const me of json.meshes ?? [])
    for (const p of me.primitives) {
      Object.values(p.attributes).forEach((a) => usedAcc.add(a));
      if (p.indices !== undefined) usedAcc.add(p.indices);
      for (const t of p.targets ?? []) Object.values(t).forEach((a) => usedAcc.add(a));
    }
  for (const sk of json.skins ?? []) if (sk.inverseBindMatrices !== undefined) usedAcc.add(sk.inverseBindMatrices);
  for (const an of json.animations ?? []) for (const sm of an.samplers) { usedAcc.add(sm.input); usedAcc.add(sm.output); }
  const accMap = new Map();
  const accessors = [];
  (json.accessors ?? []).forEach((a, i) => { if (usedAcc.has(i)) { accMap.set(i, accessors.length); accessors.push(a); } });
  for (const me of json.meshes ?? [])
    for (const p of me.primitives) {
      for (const k of Object.keys(p.attributes)) p.attributes[k] = accMap.get(p.attributes[k]);
      if (p.indices !== undefined) p.indices = accMap.get(p.indices);
      for (const t of p.targets ?? []) for (const k of Object.keys(t)) t[k] = accMap.get(t[k]);
    }
  for (const sk of json.skins ?? []) if (sk.inverseBindMatrices !== undefined) sk.inverseBindMatrices = accMap.get(sk.inverseBindMatrices);
  for (const an of json.animations ?? []) for (const sm of an.samplers) { sm.input = accMap.get(sm.input); sm.output = accMap.get(sm.output); }
  json.accessors = accessors;

  // buffer views still referenced (by accessors, sparse accessors, embedded images)
  const usedView = new Set();
  for (const a of accessors) {
    if (a.bufferView !== undefined) usedView.add(a.bufferView);
    if (a.sparse) { usedView.add(a.sparse.indices.bufferView); usedView.add(a.sparse.values.bufferView); }
  }
  for (const im of images) if (im.bufferView !== undefined) usedView.add(im.bufferView);
  const viewMap = new Map();
  const views = [];
  const datas = [];
  json.bufferViews.forEach((v, i) => { if (usedView.has(i)) { viewMap.set(i, views.length); views.push(v); datas.push(viewData[i]); } });
  for (const a of accessors) {
    if (a.bufferView !== undefined) a.bufferView = viewMap.get(a.bufferView);
    if (a.sparse) { a.sparse.indices.bufferView = viewMap.get(a.sparse.indices.bufferView); a.sparse.values.bufferView = viewMap.get(a.sparse.values.bufferView); }
  }
  for (const im of images) if (im.bufferView !== undefined) im.bufferView = viewMap.get(im.bufferView);
  json.bufferViews = views;
  viewData.length = 0;
  viewData.push(...datas);
}

const written = new Set(); // external images written this run (stale ones are removed at the end)
let n = 0;
for (const folder of ['locomotive', 'stock', 'station', 'lineside']) {
  const from = path.join(SRC, folder);
  const to = DST_OF[folder];
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from).sort()) {
    const src = path.join(from, f);
    if (f.endsWith('-LICENSE.txt')) fs.copyFileSync(src, path.join(to, f));
    if (!f.endsWith('.glb')) continue;
    const out = convert(src, folder, to, f.replace(/\.glb$/, ''));
    fs.writeFileSync(path.join(to, f), out);
    n++;
    console.log(`${folder}/${f}: ${(fs.statSync(src).size / 1e6).toFixed(2)} MB -> ${(out.length / 1e6).toFixed(2)} MB`);
  }
}
// images a previous run wrote that no model uses any more (with their .meta); kept files keep their .meta (GUID)
for (const to of Object.values(DST_OF)) {
  const dir = path.join(to, 'Textures');
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    const owner = f.endsWith('.meta') ? full.slice(0, -5) : full;
    if (!written.has(owner)) fs.rmSync(full, { force: true });
  }
}
console.log(`converted ${n} models into ${path.relative(mobile, DST)}`);
