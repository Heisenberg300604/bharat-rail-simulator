// Bounded LRU cache for generated route cells (`terrain`, `track`, `scenery`, `rich`).
// Persists across route restarts and route switches so re-playing or returning to a
// route reuses already-generated cells in 0 ms without re-running worker generation.

const MAX_ROUTES = 3;
const MAX_TOTAL_CELLS = 240;

/** Build a deterministic cache key for a route + generation-affecting settings. */
export function buildRouteCacheKey(routeDef, quality = {}, settings = {}) {
  const id = routeDef?.id ?? 'unknown';
  const rowStep = quality?.terrainRowStep ?? 12;
  const trackStep = quality?.trackStepM ?? 3;
  const density = quality?.sceneryDensity ?? 1;
  const classic = quality?.forceClassic ? 1 : 0;
  const scenery = settings?.scenery ?? 'rich';
  const stations = settings?.stations ?? 'real';
  const people = settings?.people ?? 'real';
  const interior = settings?.interior ?? 'classic';
  const near = quality?.volumetricTrees ? quality.treeDetailLat ?? 120 : 0; // which trees rich cells convert
  const grass = (quality?.grassClumps ?? 0) > 0 ? 1 : 0;
  return `v6|${id}|r${rowStep}|t${trackStep}|d${density}|c${classic}|${scenery}|${stations}|${people}|${interior}|n${near}|g${grass}`;
}

export function createSmartRouteCache({ maxRoutes = MAX_ROUTES, maxTotalCells = MAX_TOTAL_CELLS } = {}) {
  const routes = new Map(); // cacheKey -> { cells: Map<string, any> }
  let totalCells = 0;
  let hits = 0;
  let misses = 0;

  function touchRoute(key) {
    let entry = routes.get(key);
    if (!entry) {
      entry = { cells: new Map() };
      routes.set(key, entry);
      while (routes.size > maxRoutes) {
        const oldestKey = routes.keys().next().value;
        const oldest = routes.get(oldestKey);
        totalCells -= oldest.cells.size;
        routes.delete(oldestKey);
      }
    } else {
      // Refresh LRU position
      routes.delete(key);
      routes.set(key, entry);
    }
    return entry;
  }

  function evictOneCell() {
    for (const [rKey, rEntry] of routes) {
      if (rEntry.cells.size > 0) {
        const oldestCellKey = rEntry.cells.keys().next().value;
        rEntry.cells.delete(oldestCellKey);
        totalCells--;
        if (rEntry.cells.size === 0 && routes.size > 1) routes.delete(rKey);
        return true;
      }
    }
    return false;
  }

  return {
    getCell(routeKey, kind, cellIndex) {
      if (!routeKey) return undefined;
      const r = routes.get(routeKey);
      if (!r) {
        misses++;
        return undefined;
      }
      const cKey = `${kind}:${cellIndex}`;
      if (!r.cells.has(cKey)) {
        misses++;
        return undefined;
      }
      // Refresh both route and cell LRU order
      const val = r.cells.get(cKey);
      r.cells.delete(cKey);
      r.cells.set(cKey, val);
      routes.delete(routeKey);
      routes.set(routeKey, r);
      hits++;
      return val;
    },

    setCell(routeKey, kind, cellIndex, data) {
      if (!routeKey || data == null) return;
      const r = touchRoute(routeKey);
      const cKey = `${kind}:${cellIndex}`;
      if (r.cells.has(cKey)) {
        r.cells.delete(cKey);
        r.cells.set(cKey, data);
        return;
      }
      while (totalCells >= maxTotalCells) {
        if (!evictOneCell()) break;
      }
      r.cells.set(cKey, data);
      totalCells++;
    },

    hasRoute(routeKey) {
      const r = routes.get(routeKey);
      return !!r && r.cells.size > 0;
    },

    clear() {
      routes.clear();
      totalCells = 0;
      hits = 0;
      misses = 0;
    },

    stats() {
      return { routes: routes.size, totalCells, hits, misses };
    },
  };
}

/** Shared singleton cache used by worldGenClient across route switches & restarts. */
export const smartRouteCache = createSmartRouteCache();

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

/**
 * Losslessly serialize a generated cell object (including TypedArrays and Sets)
 * into a single binary Uint8Array: [u32 jsonLen][utf8 JSON][aligned binary chunks].
 */
export function encodeCellForDisk(data) {
  const chunks = [];
  let byteOffset = 0;

  const walk = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (ArrayBuffer.isView(v) && v.constructor?.name in TA_TYPES) {
      const aligned = (byteOffset + 7) & ~7;
      const pad = aligned - byteOffset;
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      chunks.push({ pad, bytes });
      byteOffset = aligned + bytes.byteLength;
      return { __ta: v.constructor.name, offset: aligned, length: v.length };
    }
    if (v instanceof Set) {
      return { __set: [...v] };
    }
    if (Array.isArray(v)) {
      return v.map(walk);
    }
    const out = {};
    for (const k of Object.keys(v)) {
      out[k] = walk(v[k]);
    }
    return out;
  };

  const manifest = JSON.stringify(walk(data));
  const jsonBytes = new TextEncoder().encode(manifest);
  const headerLen = 4 + jsonBytes.length;
  const headerPad = ((headerLen + 7) & ~7) - headerLen;
  const total = headerLen + headerPad + byteOffset;
  const out = new Uint8Array(total);
  new DataView(out.buffer).setUint32(0, jsonBytes.length, true);
  out.set(jsonBytes, 4);

  let pos = headerLen + headerPad;
  for (const c of chunks) {
    pos += c.pad;
    out.set(c.bytes, pos);
    pos += c.bytes.byteLength;
  }
  return out;
}

/** Deserialize a Uint8Array written by `encodeCellForDisk` back into the cell object. */
export function decodeCellFromDisk(raw) {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < 8) return null;
  const jsonLen = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  const headerLen = 4 + jsonLen;
  const dataStart = (headerLen + 7) & ~7;
  if (dataStart > bytes.byteLength) return null;
  const manifest = JSON.parse(new TextDecoder().decode(bytes.subarray(4, headerLen)));

  const revive = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(revive);
    if (typeof v.__ta === 'string' && v.__ta in TA_TYPES) {
      const Ctor = TA_TYPES[v.__ta];
      const absOff = dataStart + v.offset;
      const byteLen = v.length * Ctor.BYTES_PER_ELEMENT;
      const slice = bytes.slice(absOff, absOff + byteLen);
      return new Ctor(slice.buffer);
    }
    if (Array.isArray(v.__set)) return new Set(v.__set);
    const out = {};
    for (const k of Object.keys(v)) out[k] = revive(v[k]);
    return out;
  };

  return revive(manifest);
}
