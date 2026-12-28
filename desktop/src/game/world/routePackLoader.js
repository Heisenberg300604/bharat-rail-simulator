// Runtime loader for pre-generated BRSP v1 `.bin` route packs.
// - In Tauri desktop: fetches `/routes/<routeId>/<kind>/<cellIndex>` served by Rust `route_pack.rs`
//   with cached file handles and IEEE CRC32 integrity validation.
// - In Vite dev/preview (or direct Range fallback): reads header + TOC via HTTP `Range` (`206`).
// - Inflates `deflate-raw` chunks via native `DecompressionStream('deflate-raw')` (zero new deps).
// - Returns `null` on any miss/error so `worldGenClient` falls back transparently to `worldGen.worker.js`.
import { assetUrl } from '../assetUrl.js';
import { isTauri } from '../../desktop/tauriBridge.js';
import {
  ENTRY_FLAG_DEFLATE_RAW,
  HEADER_BYTES,
  WORKER_KIND_TO_CHUNK,
  crc32,
  decodeChunkEnvelope,
  parseRoutePackHeader,
  parseRoutePackToc,
} from './routePackFormat.js';

let manifestPromise = null;
const rangePackCache = new Map(); // routeId -> Promise<{ header, index: Map<string, entry>, url } | null>

async function inflateDeflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') return null;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export function resetRoutePackLoader() {
  manifestPromise = null;
  rangePackCache.clear();
}

export function loadRoutePackManifest(fetchFn = globalThis.fetch) {
  if (!fetchFn) return Promise.resolve(null);
  manifestPromise ??= fetchFn(assetUrl('routes/manifest.json'))
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);
  return manifestPromise;
}

/** Check whether a baked `.bin` pack contains chunks of a given worker kind. */
export function packHasKind(routeMeta, kindName) {
  if (!routeMeta) return false;
  if (kindName === 'track') return routeMeta.hasTrack !== false;
  if (kindName === 'rich') return routeMeta.hasRich === true;
  return true;
}

/** Check whether a pre-baked canonical pack matches the requested generation config. */
export function packMatchesRequest(routeMeta, quality = {}, settings = {}) {
  if (!routeMeta) return false;
  if (settings?.scenery === 'classic' || quality?.forceClassic) return false;
  const wantRow = quality?.terrainRowStep ?? 12;
  const wantTrack = quality?.trackStepM ?? 3;
  const wantDensity = quality?.sceneryDensity ?? 1;
  // Serve directly when baked canonical matches or when explicitly baked for this tier.
  return (
    routeMeta.terrainRowStep === wantRow &&
    routeMeta.trackStepM === wantTrack &&
    Math.abs((routeMeta.sceneryDensity ?? 1) - wantDensity) < 0.01 &&
    (routeMeta.nearTrees ? quality?.volumetricTrees !== false : true)
  );
}

async function fetchRangePackIndex(routeId, fetchFn = globalThis.fetch) {
  if (rangePackCache.has(routeId)) return rangePackCache.get(routeId);
  const url = assetUrl(`routes/${routeId}.bin`);
  const promise = (async () => {
    try {
      const hRes = await fetchFn(url, { headers: { Range: `bytes=0-${HEADER_BYTES - 1}` } });
      if (!hRes.ok) return null;
      const hBytes = new Uint8Array(await hRes.arrayBuffer());
      const header = parseRoutePackHeader(hBytes);
      const tEnd = header.tocOffset + header.tocBytes - 1;
      const tRes = await fetchFn(url, { headers: { Range: `bytes=${header.tocOffset}-${tEnd}` } });
      if (!tRes.ok) return null;
      const tBytes = new Uint8Array(await tRes.arrayBuffer());
      const entries = parseRoutePackToc(tBytes, header.chunkCount);
      const index = new Map();
      for (const e of entries) index.set(`${e.kind}:${e.cellIndex}`, e);
      return { header, index, url };
    } catch {
      return null;
    }
  })();
  rangePackCache.set(routeId, promise);
  return promise;
}

export async function readRoutePackChunk(routeId, kindName, cellIndex, opts = {}) {
  const chunkKind = WORKER_KIND_TO_CHUNK[kindName];
  if (!chunkKind || !routeId) return null;
  const fetchFn = opts.fetchFn ?? globalThis.fetch;
  if (!fetchFn) return null;
  const tauriMode = opts.isTauri ?? isTauri();
  const inflateFn = opts.inflateFn ?? inflateDeflateRaw;

  try {
    let packedBytes = null;
    let flags = 0;

    if (tauriMode) {
      const res = await fetchFn(assetUrl(`routes/${routeId}/${chunkKind}/${cellIndex}`));
      if (!res.ok) return null;
      flags = Number(res.headers.get('X-BRS-Flags') ?? 0);
      packedBytes = new Uint8Array(await res.arrayBuffer());
    } else {
      const pack = await fetchRangePackIndex(routeId, fetchFn);
      if (!pack) return null;
      const entry = pack.index.get(`${chunkKind}:${cellIndex}`);
      if (!entry) return null;
      const end = entry.offset + entry.packedBytes - 1;
      const res = await fetchFn(pack.url, { headers: { Range: `bytes=${entry.offset}-${end}` } });
      if (!res.ok) return null;
      packedBytes = new Uint8Array(await res.arrayBuffer());
      if (crc32(packedBytes) !== entry.crc32) return null;
      flags = entry.flags;
    }

    const rawBytes = (flags & ENTRY_FLAG_DEFLATE_RAW) !== 0 ? await inflateFn(packedBytes) : packedBytes;
    if (!rawBytes) return null;
    return decodeChunkEnvelope(rawBytes);
  } catch {
    return null;
  }
}
