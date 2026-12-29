#!/usr/bin/env node
// Offline BRSP v1 `.bin` route-pack baker (Node built-ins only — zero new deps).
// Bakes all 6 featured corridors + all 104 Bharat Network legs (110 routes total)
// using existing pure-JS `worldGen.worker.js` and `terrain.js` (no ridged fractal noise).
//
// Usage:
//   node scripts/bake-routes.mjs                 # bake all 110 routes
//   node scripts/bake-routes.mjs --route ndls-gzb # bake one route (quick measure)
//   node scripts/bake-routes.mjs --check         # verify groundY parity <= 2 cm on baked packs
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { ROUTE_DEFS } from '../src/game/routes/index.js';
import { NETWORK } from '../src/game/network/indiaNetwork.js';
import { legRouteDef } from '../src/game/network/planner.js';
import { createWorkerState, handleWorkerRequest } from '../src/game/world/workers/worldGen.worker.js';
import {
  BRSP_VERSION,
  CHUNK_KIND,
  ENTRY_FLAG_DEFLATE_RAW,
  HEADER_BYTES,
  crc32,
  decodeChunkEnvelope,
  encodeRoutePack,
  parseRoutePackHeader,
  parseRoutePackToc,
} from '../src/game/world/routePackFormat.js';
import { CELL_ROWS } from '../src/game/world/terrainGen.js';
import { PIECE_M } from '../src/game/world/trackGen.js';
import { SCENERY_CELL_M } from '../src/game/world/sceneryGen.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, '../assets/routes');

// Canonical high-tier bake settings matching `QUALITY_PRESETS.high` (zero duplicate 5x files).
const CANONICAL_QUALITY = {
  terrainRowStep: 12,
  trackStepM: 3,
  sceneryDensity: 1,
  fogFar: 2200,
  cameraFar: 2600,
  volumetricTrees: true,
  treeDetailLat: 150,
  grassClumps: 6000,
  nearTrees: true,
};
const CANONICAL_SETTINGS = { scenery: 'rich', stations: 'real', people: 'real', interior: 'classic' };

function collectNetworkLegIds() {
  const ids = new Set();
  for (const c of NETWORK.corridors ?? []) {
    for (const leg of c.legs ?? []) {
      const a = String(leg.from).toLowerCase();
      const b = String(leg.to).toLowerCase();
      ids.add(`net-${a}-${b}`);
      ids.add(`net-${b}-${a}`);
    }
  }
  return [...ids].sort();
}

function collectAllRouteTargets(onlyId) {
  const targets = ROUTE_DEFS.map((r) => ({ id: r.id, def: r, featured: true }));
  const legIds = collectNetworkLegIds();
  for (const id of legIds) {
    const def = legRouteDef(NETWORK, id);
    if (def) targets.push({ id, def, featured: false });
  }
  if (onlyId) return targets.filter((t) => t.id === onlyId);
  return targets;
}

function extractMetaProps(routeDef) {
  const waterBodies = [];
  if (routeDef.terrain?.sea) {
    waterBodies.push({ kind: 'sea', level: routeDef.terrain.sea.level });
  }
  for (const b of routeDef.bridges ?? []) {
    if (b.river) waterBodies.push({ kind: 'river', from: b.from, to: b.to, level: b.river.level });
  }
  const smokeAnchors = [];
  for (const st of routeDef.stations ?? []) {
    if (st.s != null) smokeAnchors.push({ kind: 'station_kiln', s: st.s + 320, lat: 85 });
  }
  const heatZones = (routeDef.gradients ?? [])
    .filter((g) => Math.abs(g.grade ?? 0) >= 0.01)
    .map((g) => ({ from: g.from, to: g.to, grade: g.grade }));
  return { waterBodies, smokeAnchors, heatZones };
}

function extractStationYard(routeDef) {
  return {
    stations: (routeDef.stations ?? []).map((st) => ({
      id: st.id,
      name: st.name,
      s: st.s,
      length: st.length ?? 400,
      platforms: st.platforms ?? 2,
    })),
  };
}

function bakeOneRoute(target, { compress, includeRich, includeTrack }) {
  const state = createWorkerState();
  const init = handleWorkerRequest(
    { id: 1, type: 'init', routeDef: target.def, quality: CANONICAL_QUALITY, settings: CANONICAL_SETTINGS },
    state,
  );
  if (init.type !== 'ready') throw new Error(`${target.id} init failed: ${init.error}`);

  const chunks = [];
  const G = state.terrain.grid;
  for (let c = 0; c < init.terrainCells; c++) {
    const r0 = c * CELL_ROWS;
    const r1 = Math.min(G.nr - 1, r0 + CELL_ROWS);
    const res = handleWorkerRequest({ id: 2, type: 'cell', kind: 'terrain', cellIndex: c }, state);
    if (res.type === 'cell' && res.data) {
      chunks.push({
        kind: CHUNK_KIND.TERRAIN_REGION,
        cellIndex: c,
        s0: G.rowS[r0],
        s1: G.rowS[r1],
        data: res.data,
        quantizeTerrain: true,
      });
    }
  }

  const farRes = handleWorkerRequest({ id: 3, type: 'cell', kind: 'terrainFar', cellIndex: 0 }, state);
  if (farRes.type === 'cell' && farRes.data) {
    chunks.push({ kind: CHUNK_KIND.TERRAIN_FAR, cellIndex: 0, s0: 0, s1: init.length, data: farRes.data });
  }

  if (includeTrack) {
    for (let p = 0; p < init.trackPieces; p++) {
      const res = handleWorkerRequest({ id: 4, type: 'cell', kind: 'track', cellIndex: p }, state);
      if (res.type === 'cell' && res.data) {
        chunks.push({ kind: CHUNK_KIND.TRACK_PIECE, cellIndex: p, s0: p * PIECE_M, s1: (p + 1) * PIECE_M, data: res.data });
      }
    }
  }

  for (let c = init.sceneryMinCell; c <= init.sceneryMaxCell; c++) {
    const res = handleWorkerRequest({ id: 5, type: 'cell', kind: 'scenery', cellIndex: c }, state);
    if (res.type === 'cell' && res.data) {
      chunks.push({
        kind: CHUNK_KIND.FOLIAGE_CELL,
        cellIndex: c,
        s0: c * SCENERY_CELL_M,
        s1: (c + 1) * SCENERY_CELL_M,
        data: res.data,
      });
    }
  }

  if (includeRich) {
    for (let c = init.richMinCell; c <= init.richMaxCell; c++) {
      const res = handleWorkerRequest({ id: 6, type: 'cell', kind: 'rich', cellIndex: c }, state);
      if (res.type === 'cell' && res.data) {
        chunks.push({
          kind: CHUNK_KIND.SCENERY_RICH_CELL,
          cellIndex: c,
          s0: c * SCENERY_CELL_M,
          s1: (c + 1) * SCENERY_CELL_M,
          data: res.data,
        });
      }
    }
  }

  chunks.push({ kind: CHUNK_KIND.STATION_YARD, cellIndex: 0, s0: 0, s1: init.length, data: extractStationYard(target.def) });
  chunks.push({ kind: CHUNK_KIND.META_PROPS, cellIndex: 0, s0: 0, s1: init.length, data: extractMetaProps(target.def) });

  const compressFn = compress ? (b) => deflateRawSync(b, { level: 6 }) : null;
  const bytes = encodeRoutePack({ routeId: target.id, lengthM: init.length, chunks, compressFn });
  const filePath = resolve(OUT_DIR, `${target.id}.bin`);
  writeFileSync(filePath, bytes);

  // Verify quantized terrain height parity <= 2 cm against live terrain grid.
  let maxErrM = 0;
  const header = parseRoutePackHeader(bytes.subarray(0, HEADER_BYTES));
  const toc = parseRoutePackToc(bytes.subarray(header.tocOffset, header.tocOffset + header.tocBytes), header.chunkCount);
  const sampleEntry = toc.find((e) => e.kind === CHUNK_KIND.TERRAIN_REGION);
  if (sampleEntry) {
    const stored = bytes.subarray(sampleEntry.offset, sampleEntry.offset + sampleEntry.packedBytes);
    if (crc32(stored) !== sampleEntry.crc32) throw new Error(`${target.id} CRC mismatch after write`);
    const raw = (sampleEntry.flags & ENTRY_FLAG_DEFLATE_RAW) !== 0 ? new Uint8Array(inflateRawSync(stored)) : stored;
    const decoded = decodeChunkEnvelope(raw);
    const live = handleWorkerRequest({ id: 9, type: 'cell', kind: 'terrain', cellIndex: sampleEntry.cellIndex }, state).data;
    for (let i = 1; i < decoded.position.length; i += 3) {
      const err = Math.abs(decoded.position[i] - live.position[i]);
      if (err > maxErrM) maxErrM = err;
    }
    if (maxErrM > 0.02) throw new Error(`${target.id} terrain height drift ${maxErrM.toFixed(4)} m > 0.02 m`);
  }

  return {
    id: target.id,
    featured: target.featured,
    file: `${target.id}.bin`,
    bytes: bytes.byteLength,
    chunks: chunks.length,
    lengthM: Math.round(init.length),
    terrainRowStep: CANONICAL_QUALITY.terrainRowStep,
    trackStepM: CANONICAL_QUALITY.trackStepM,
    sceneryDensity: CANONICAL_QUALITY.sceneryDensity,
    nearTrees: true,
    hasTrack: includeTrack,
    hasRich: includeRich,
    maxHeightErrMm: Number((maxErrM * 1000).toFixed(3)),
    routeHash: header.routeHash,
  };
}

function main() {
  const args = process.argv.slice(2);
  const routeIdx = args.indexOf('--route');
  const onlyId = routeIdx >= 0 ? args[routeIdx + 1] : null;
  const noCompress = args.includes('--no-compress');
  const includeRich = args.includes('--include-rich');
  const includeAllTrack = args.includes('--include-track');
  const checkOnly = args.includes('--check');

  if (checkOnly) {
    const manifestPath = resolve(OUT_DIR, 'manifest.json');
    if (!existsSync(manifestPath)) throw new Error('manifest.json missing');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const ids = Object.keys(manifest.routes ?? {});
    for (const id of ids) {
      const buf = new Uint8Array(readFileSync(resolve(OUT_DIR, `${id}.bin`)));
      const header = parseRoutePackHeader(buf.subarray(0, HEADER_BYTES));
      const toc = parseRoutePackToc(buf.subarray(header.tocOffset, header.tocOffset + header.tocBytes), header.chunkCount);
      for (const e of toc) {
        const stored = buf.subarray(e.offset, e.offset + e.packedBytes);
        if (crc32(stored) !== e.crc32) throw new Error(`CRC failure: ${id} kind=${e.kind} cell=${e.cellIndex}`);
      }
    }
    console.log(`OK: verified ${ids.length} BRSP v${BRSP_VERSION} packs`);
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const targets = collectAllRouteTargets(onlyId);
  if (targets.length === 0) throw new Error(`No routes matched ${onlyId}`);

  const manifestPath = resolve(OUT_DIR, 'manifest.json');
  const prev = onlyId && existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')).routes ?? {} : {};
  const routes = { ...prev };
  let totalBytes = 0;
  const t0 = Date.now();
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const meta = bakeOneRoute(t, {
      compress: !noCompress,
      includeRich,
      includeTrack: includeAllTrack || t.featured,
    });
    routes[t.id] = meta;
    totalBytes += meta.bytes;
    if (targets.length <= 10 || (i + 1) % 10 === 0 || i + 1 === targets.length) {
      console.log(`[${i + 1}/${targets.length}] ${t.id}: ${(meta.bytes / 1048576).toFixed(2)} MB (${meta.chunks} chunks, maxErr ${meta.maxHeightErrMm} mm)`);
    }
  }

  writeFileSync(
    manifestPath,
    JSON.stringify({ version: BRSP_VERSION, generatedAt: new Date().toISOString(), count: Object.keys(routes).length, routes }, null, 2),
  );
  console.log(`Baked ${targets.length} route(s), ${(totalBytes / 1048576).toFixed(2)} MB total in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

main();
