// BRSP v1 binary route-pack format (pure JS, zero deps; matches src-tauri/src/route_pack.rs byte-for-byte).
//
// Little-endian layout:
//   Header (64 B):
//     0..4   magic "BRSP"
//     4..6   version u16 (1)
//     6..8   flags u16 (bit 0 = pack uses deflate-raw chunks)
//     8..16  routeHash u64 (FNV-1a 64-bit)
//     16..20 lengthM f32
//     20..24 reserved u32 (0)
//     24..32 tocOffset u64
//     32..36 tocBytes u32
//     36..40 chunkCount u32
//     40..64 reserved (24 B)
//   TOC entry (40 B each):
//     0      kind u8
//     1      entryFlags u8 (bit 0 = deflate-raw, bit 1 = quantized terrain attributes)
//     2..4   reserved u16 (0)
//     4..8   cellIndex i32
//     8..12  s0 f32
//     12..16 s1 f32
//     16..24 offset u64
//     24..28 rawBytes u32
//     28..32 packedBytes u32
//     32..36 crc32 u32 (IEEE 802.3 over stored/packed bytes)
//     36..40 reserved2 u32 (0)

export const BRSP_MAGIC = 'BRSP';
export const BRSP_VERSION = 1;
export const BRSP_VERSION_V2 = 2;
export const HEADER_BYTES = 64;
export const TOC_ENTRY_BYTES = 40;

export const PACK_FLAG_DEFLATE_RAW = 1;
export const PACK_FLAG_GPU_READY = 2;
export const PACK_FLAG_FRACTAL_LUT = 4;
export const ENTRY_FLAG_DEFLATE_RAW = 1;
export const ENTRY_FLAG_QUANTIZED = 2;
export const ENTRY_FLAG_INSTANCED_TRANSFORMS = 4;

export const CHUNK_KIND = {
  TERRAIN_REGION: 1,
  TERRAIN_FAR: 2,
  TRACK_PIECE: 3,
  FOLIAGE_CELL: 4,
  SCENERY_RICH_CELL: 5,
  STATION_YARD: 6,
  META_PROPS: 7,
  FRACTAL_LUT: 8,
  TRACK_SPLINE_TEX: 9,
  TERRAIN_HEIGHTMAP: 10,
};

export const WORKER_KIND_TO_CHUNK = {
  terrain: CHUNK_KIND.TERRAIN_REGION,
  terrainFar: CHUNK_KIND.TERRAIN_FAR,
  track: CHUNK_KIND.TRACK_PIECE,
  scenery: CHUNK_KIND.FOLIAGE_CELL,
  rich: CHUNK_KIND.SCENERY_RICH_CELL,
  stationYard: CHUNK_KIND.STATION_YARD,
  meta: CHUNK_KIND.META_PROPS,
  fractalLut: CHUNK_KIND.FRACTAL_LUT,
  trackSpline: CHUNK_KIND.TRACK_SPLINE_TEX,
  terrainHeightmap: CHUNK_KIND.TERRAIN_HEIGHTMAP,
};

const TA_TYPES = {
  Float32Array,
  Float64Array,
  Uint32Array,
  Int32Array,
  Uint16Array,
  Int16Array,
  Uint8Array,
  Uint8ClampedArray,
  Int8Array,
};

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

/** Pure IEEE 802.3 CRC32 (matches Rust `route_pack::crc32_ieee`). */
export function crc32(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let crc = 0xffffffff;
  for (let i = 0; i < u8.length; i++) crc = CRC_TABLE[(crc ^ u8[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Deterministic FNV-1a 64-bit hash (BigInt) for route integrity/staleness checks. */
export function fnv1a64(text) {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  const bytes = new TextEncoder().encode(String(text));
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i]);
    h = (h * prime) & mask;
  }
  return h;
}

function align8(n) {
  return (n + 7) & ~7;
}

function quantizeTerrainCell(data) {
  const pos = data.position;
  const n = pos.length / 3;
  const xz = new Float32Array(n * 2);
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = pos[i * 3 + 1];
    xz[i * 2] = pos[i * 3];
    xz[i * 2 + 1] = pos[i * 3 + 2];
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  if (!Number.isFinite(yMin)) {
    yMin = 0;
    yMax = 0;
  }
  const ySpan = Math.max(0, yMax - yMin);
  const yScale = ySpan > 0 ? ySpan / 65534 : 0;
  const yQ = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const y = pos[i * 3 + 1];
    yQ[i] = yScale > 0 ? Math.round((y - yMin) / yScale) - 32767 : 0;
  }

  let normalQ = null;
  if (data.normal instanceof Float32Array) {
    normalQ = new Uint8Array(data.normal.length);
    for (let i = 0; i < data.normal.length; i++) {
      normalQ[i] = Math.max(0, Math.min(255, Math.round((data.normal[i] * 0.5 + 0.5) * 255)));
    }
  }

  let colorQ = null;
  if (data.color instanceof Float32Array) {
    colorQ = new Uint8Array(data.color.length);
    for (let i = 0; i < data.color.length; i++) {
      colorQ[i] = Math.max(0, Math.min(255, Math.round(data.color[i] * 255)));
    }
  }

  const { position, normal, color, ...rest } = data;
  return {
    ...rest,
    __qTerrain: { yMin, yScale, count: n },
    xz,
    yQ,
    ...(normalQ ? { normalQ } : {}),
    ...(colorQ ? { colorQ } : {}),
  };
}

function dequantizeTerrainCell(obj) {
  const { __qTerrain, xz, yQ, normalQ, colorQ, ...rest } = obj;
  const n = __qTerrain.count;
  const position = new Float32Array(n * 3);
  const { yMin, yScale } = __qTerrain;
  for (let i = 0; i < n; i++) {
    position[i * 3] = xz[i * 2];
    position[i * 3 + 1] = yMin + (yQ[i] + 32767) * yScale;
    position[i * 3 + 2] = xz[i * 2 + 1];
  }
  const out = { ...rest, position };
  if (normalQ) {
    const normal = new Float32Array(normalQ.length);
    for (let i = 0; i < normalQ.length; i++) normal[i] = (normalQ[i] / 255) * 2 - 1;
    out.normal = normal;
  }
  if (colorQ) {
    const color = new Float32Array(colorQ.length);
    for (let i = 0; i < colorQ.length; i++) color[i] = colorQ[i] / 255;
    out.color = color;
  }
  return out;
}

/**
 * Serialize a cell payload into `[u32 jsonLen][utf8 JSON][8-byte aligned TypedArrays]`.
 * When `quantizeTerrain` is true and `data.position` is present, heights pack to Int16
 * and normals/colors pack to Uint8 (sub-cm accuracy per cell).
 */
export function encodeChunkEnvelope(data, { quantizeTerrain = false } = {}) {
  const payload =
    quantizeTerrain && data && data.position instanceof Float32Array && !data.__qTerrain
      ? quantizeTerrainCell(data)
      : data;

  const blobs = [];
  let byteOffset = 0;

  const walk = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (ArrayBuffer.isView(v) && v.constructor?.name in TA_TYPES) {
      const aligned = align8(byteOffset);
      const pad = aligned - byteOffset;
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      blobs.push({ pad, bytes });
      byteOffset = aligned + bytes.byteLength;
      return { __ta: v.constructor.name, offset: aligned, length: v.length };
    }
    if (v instanceof Set) return { __set: [...v] };
    if (Array.isArray(v)) return v.map(walk);
    const out = {};
    for (const k of Object.keys(v)) out[k] = walk(v[k]);
    return out;
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(walk(payload)));
  const headerLen = 4 + jsonBytes.length;
  const dataStart = align8(headerLen);
  const out = new Uint8Array(dataStart + byteOffset);
  new DataView(out.buffer).setUint32(0, jsonBytes.length, true);
  out.set(jsonBytes, 4);

  let pos = dataStart;
  for (const b of blobs) {
    pos += b.pad;
    out.set(b.bytes, pos);
    pos += b.bytes.byteLength;
  }
  return out;
}

/** Deserialize a Uint8Array produced by `encodeChunkEnvelope`. */
export function decodeChunkEnvelope(raw) {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < 8) return null;
  const jsonLen = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  const headerLen = 4 + jsonLen;
  const dataStart = align8(headerLen);
  if (dataStart > bytes.byteLength) return null;
  const manifest = JSON.parse(new TextDecoder().decode(bytes.subarray(4, headerLen)));

  const revive = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(revive);
    if (typeof v.__ta === 'string' && v.__ta in TA_TYPES) {
      const Ctor = TA_TYPES[v.__ta];
      const absOff = dataStart + v.offset;
      const byteLen = v.length * Ctor.BYTES_PER_ELEMENT;
      const copy = bytes.slice(absOff, absOff + byteLen);
      return new Ctor(copy.buffer);
    }
    if (Array.isArray(v.__set)) return new Set(v.__set);
    const out = {};
    for (const k of Object.keys(v)) out[k] = revive(v[k]);
    return out;
  };

  const decoded = revive(manifest);
  return decoded && decoded.__qTerrain ? dequantizeTerrainCell(decoded) : decoded;
}

/**
 * Encode a complete `BRSP` v1 `.bin` file.
 * `chunks`: array of `{ kind, cellIndex, s0, s1, data, quantizeTerrain? }`.
 */
export function encodeRoutePack({ routeId, routeHash = null, lengthM = 0, chunks = [], compressFn = null }) {
  const sorted = [...chunks].sort((a, b) => (a.kind !== b.kind ? a.kind - b.kind : a.cellIndex - b.cellIndex));
  const tocOffset = HEADER_BYTES;
  const tocBytes = sorted.length * TOC_ENTRY_BYTES;
  let dataCursor = align8(tocOffset + tocBytes);

  let packFlags = 0;
  const prepared = sorted.map((ch) => {
    const quantized = !!(ch.quantizeTerrain && ch.data?.position instanceof Float32Array);
    const raw = ch.rawBytes instanceof Uint8Array
      ? ch.rawBytes
      : encodeChunkEnvelope(ch.data, { quantizeTerrain: quantized });
    let stored = raw;
    let entryFlags = quantized ? ENTRY_FLAG_QUANTIZED : 0;
    if (compressFn) {
      const deflated = compressFn(raw);
      if (deflated && deflated.byteLength < raw.byteLength) {
        stored = deflated instanceof Uint8Array ? deflated : new Uint8Array(deflated);
        entryFlags |= ENTRY_FLAG_DEFLATE_RAW;
        packFlags |= PACK_FLAG_DEFLATE_RAW;
      }
    }
    const offset = dataCursor;
    dataCursor = align8(dataCursor + stored.byteLength);
    return {
      kind: ch.kind,
      entryFlags,
      cellIndex: ch.cellIndex | 0,
      s0: Number(ch.s0 ?? 0),
      s1: Number(ch.s1 ?? 0),
      offset,
      rawBytes: raw.byteLength,
      packedBytes: stored.byteLength,
      crc32: crc32(stored),
      stored,
    };
  });

  const out = new Uint8Array(dataCursor);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = BRSP_MAGIC.charCodeAt(i);
  view.setUint16(4, BRSP_VERSION, true);
  view.setUint16(6, packFlags, true);
  const hashBig = typeof routeHash === 'bigint' ? routeHash : fnv1a64(`${routeId}|${Math.round(lengthM)}`);
  view.setBigUint64(8, hashBig, true);
  view.setFloat32(16, lengthM, true);
  view.setUint32(20, 0, true);
  view.setBigUint64(24, BigInt(tocOffset), true);
  view.setUint32(32, tocBytes, true);
  view.setUint32(36, prepared.length, true);

  for (let i = 0; i < prepared.length; i++) {
    const e = prepared[i];
    const base = tocOffset + i * TOC_ENTRY_BYTES;
    view.setUint8(base, e.kind);
    view.setUint8(base + 1, e.entryFlags);
    view.setUint16(base + 2, 0, true);
    view.setInt32(base + 4, e.cellIndex, true);
    view.setFloat32(base + 8, e.s0, true);
    view.setFloat32(base + 12, e.s1, true);
    view.setBigUint64(base + 16, BigInt(e.offset), true);
    view.setUint32(base + 24, e.rawBytes, true);
    view.setUint32(base + 28, e.packedBytes, true);
    view.setUint32(base + 32, e.crc32, true);
    view.setUint32(base + 36, 0, true);
    out.set(e.stored, e.offset);
  }

  return out;
}

export function parseRoutePackHeader(raw) {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < HEADER_BYTES) throw new Error('BRSP header too short');
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== BRSP_MAGIC) throw new Error(`Invalid BRSP magic: ${magic}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, HEADER_BYTES);
  const version = view.getUint16(4, true);
  if (version !== BRSP_VERSION && version !== BRSP_VERSION_V2) throw new Error(`Unsupported BRSP version: ${version}`);
  const flags = view.getUint16(6, true);
  const routeHash = view.getBigUint64(8, true).toString(16).padStart(16, '0');
  const lengthM = view.getFloat32(16, true);
  const tocOffset = Number(view.getBigUint64(24, true));
  const tocBytes = view.getUint32(32, true);
  const chunkCount = view.getUint32(36, true);
  if (chunkCount * TOC_ENTRY_BYTES !== tocBytes) throw new Error('BRSP TOC byte size mismatch');
  return { version, flags, routeHash, lengthM, tocOffset, tocBytes, chunkCount };
}

export function parseRoutePackToc(raw, chunkCount) {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength !== chunkCount * TOC_ENTRY_BYTES) throw new Error('BRSP TOC length mismatch');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = [];
  for (let i = 0; i < chunkCount; i++) {
    const base = i * TOC_ENTRY_BYTES;
    entries.push({
      kind: view.getUint8(base),
      flags: view.getUint8(base + 1),
      cellIndex: view.getInt32(base + 4, true),
      s0: view.getFloat32(base + 8, true),
      s1: view.getFloat32(base + 12, true),
      offset: Number(view.getBigUint64(base + 16, true)),
      rawBytes: view.getUint32(base + 24, true),
      packedBytes: view.getUint32(base + 28, true),
      crc32: view.getUint32(base + 32, true),
    });
  }
  return entries;
}
