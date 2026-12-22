// Off-thread world generation worker (plan 1C).
// Rebuilds the active route from a plain routeDef (or route id / 'net-*' leg),
// builds terrain, track, classic scenery, and rich scenery parameter contexts,
// and generates individual cells returning Transferable typed-array buffers.
//
// Safe to import in Node (tests) and on the main thread (sync fallback):
// self.onmessage is attached ONLY inside a Worker global scope (no document),
// and nothing here touches DOM, Canvas, localStorage, or React/gameStore.
import { TRACK } from '../../config/gameConfig.js';
import { buildRoute, yardTrackSpans, junctionBranchSpans, branchOffset, YARD_TRANSITION } from '../../routes/buildRoute.js';
import { getRouteDef, isRouteId } from '../../routes/index.js';
import { setActiveRoute } from '../../routes/activeRoute.js';
import { DOWN_LINE_OFFSET } from '../../routes/stationLayouts.js';
import { createTerrain, setTerrainGridOptions } from '../terrain.js';
import { terrainGridOptionsFor, terrainParams, generateTerrainCell, generateFarPlane } from '../terrainGen.js';
import { trackParams, generateTrackPiece, BALLAST_TILE_M } from '../trackGen.js';
import { createLine, buildExtraLines, buildCrossovers } from '../trackLayout.js';
import { buildTurnouts } from '../../simulation/turnouts.js';
import { SCENERY_CELL_M, paletteFor, generateSceneryCell } from '../sceneryGen.js';
import { prepareRichScenery, generateRichSceneryCell } from '../richScenery.js';
import { biomeFor } from '../biomes.js';
import { hexToLinearRgb } from '../sceneryTiles.js';
import { hashSeed, seededRandom } from '../cellSeed.js';
import { createPlacement } from '../placement.js';

const NEAR_GRASS_STEP = 3.5;

/** Deterministic SoA trackside grass tufts for one 600 m scenery cell (`quality.nearTrees`). */
export function generateNearGrassCell(params, cellIndex) {
  const { routeDef, route, terrain, quality, branchLines } = params;
  const density = quality?.sceneryDensity ?? 1;
  const doubleLine = !!routeDef.double;
  const cs = Math.max(0, cellIndex * SCENERY_CELL_M);
  const ce = Math.min(route.length, (cellIndex + 1) * SCENERY_CELL_M);
  if (ce <= cs) return null;
  const rand = seededRandom(hashSeed(routeDef.id ?? 'route', 'near-grass', cellIndex));
  const placement = createPlacement({ routeDef, route, terrain, branchLines });
  const maxTufts = Math.ceil((ce - cs) / NEAR_GRASS_STEP) + 2;
  const x = new Float32Array(maxTufts);
  const y = new Float32Array(maxTufts);
  const z = new Float32Array(maxTufts);
  const yaw = new Float32Array(maxTufts);
  const sx = new Float32Array(maxTufts);
  const sy = new Float32Array(maxTufts);
  const sz = new Float32Array(maxTufts);
  let n = 0;

  for (let s = Math.ceil(cs / NEAR_GRASS_STEP) * NEAR_GRASS_STEP; s < ce; s += NEAR_GRASS_STEP) {
    if (rand() > 0.68 * density || placement.overTunnelOrBridge(s)) continue;
    const side = rand() < 0.5 ? 1 : -1;
    const lat = side > 0 ? 4.1 + rand() * 8.5 : -(doubleLine ? 9.4 : 4.1) - rand() * 8.5;
    if (placement.inStationYard(s, lat) || placement.onRoad(s, lat, 1.0, 0.5) || placement.onBridgeOrPortal(s, lat)) continue;
    if (terrain.underwater(s, lat)) continue;
    const gy = terrain.groundY(s, lat);
    if (Math.abs(gy - route.heightAt(s)) > 3.5) continue;
    const pos = placement.place(s, lat);
    const sc = 0.75 + rand() * 0.6;
    x[n] = pos.x;
    y[n] = gy;
    z[n] = pos.z;
    yaw[n] = rand() * Math.PI * 2;
    sx[n] = sc;
    sy[n] = sc * (0.8 + rand() * 0.45);
    sz[n] = sc;
    n++;
  }
  if (n === 0) return null;
  return {
    n,
    x: x.slice(0, n),
    y: y.slice(0, n),
    z: z.slice(0, n),
    yaw: yaw.slice(0, n),
    sx: sx.slice(0, n),
    sy: sy.slice(0, n),
    sz: sz.slice(0, n),
  };
}

const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Build track line samplers bound to a specific built route and terrain instance. */
function buildTrackLines(r, T) {
  const geo = r.geometry;
  const end = r.journey.bufferStop + 10;
  const list = [createLine('main', () => 0, 0, geo.length, geo)];
  if (r.double) list.push(createLine('down', () => DOWN_LINE_OFFSET, 0, end, geo));
  for (const sp of yardTrackSpans(r)) {
    const { base, track, fanStart, fanEnd } = sp;
    const o = track.offset;
    const a1 = fanStart + YARD_TRANSITION;
    const b0 = fanEnd - YARD_TRANSITION;
    const offsetFn = (s) => {
      const out = sp.atStart ? 1 : smoothstep(fanStart, a1, s);
      const back = sp.atEnd ? 1 : 1 - smoothstep(b0, fanEnd, s);
      return base + (o - base) * Math.min(out, back);
    };
    list.push(createLine(`${sp.station.id}-${track.id}`, offsetFn, sp.atStart ? 0 : Math.max(0, fanStart), sp.atEnd ? end : Math.min(end, fanEnd), geo));
  }
  for (const b of junctionBranchSpans(r)) {
    const offsetFn = (s) => b.base - branchOffset(b.dir * (s - b.split));
    const yFn = (s, o, baseY) => {
      const w = smoothstep(20, 60, b.base - o);
      return w > 0 ? baseY + w * (T.groundY(s, o) - baseY) : baseY;
    };
    const line = createLine(`branch-${b.station.id}`, offsetFn, b.from, b.to, geo, yFn);
    line.branch = true;
    list.push(line);
  }
  // inter-station crossovers (both entry and return ends)
  for (const t of buildTurnouts(r).turnouts) {
    if (t.kind !== 'crossover') continue;
    const { sStart, sEnd, fromOffset, toOffset } = t;
    const offsetFn = (s) => fromOffset + (toOffset - fromOffset) * smoothstep(sStart, sEnd, s);
    const line = createLine(t.id, offsetFn, sStart, sEnd, geo);
    line.turnout = true;
    list.push(line);
  }
  return list;
}

/** Parameter bundle for classic per-cell scenery generation (mirrors terrainParams / trackParams). */
export function sceneryParams({ routeDef, route, terrain, quality = {}, settings = undefined, branchLines = [] }) {
  if (!routeDef || !route || !terrain) {
    throw new TypeError('sceneryParams: routeDef, route, and terrain are required');
  }
  const L = route.length;
  const minCell = Math.floor(-400 / SCENERY_CELL_M);
  const maxCell = Math.floor((L + 400) / SCENERY_CELL_M);
  return {
    routeDef,
    route,
    terrain,
    quality,
    settings,
    branchLines,
    minCell,
    maxCell,
    cellCount: maxCell - minCell + 1,
  };
}

/** Collect every unique underlying ArrayBuffer in a cell payload for zero-copy postMessage transfer. */
export function collectTransferables(value, out = [], seen = new Set()) {
  if (!value || typeof value !== 'object') return out;
  if (ArrayBuffer.isView(value)) {
    if (!seen.has(value.buffer)) {
      seen.add(value.buffer);
      out.push(value.buffer);
    }
    return out;
  }
  if (value instanceof ArrayBuffer) {
    if (!seen.has(value)) {
      seen.add(value);
      out.push(value);
    }
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectTransferables(item, out, seen);
    return out;
  }
  for (const key of Object.keys(value)) collectTransferables(value[key], out, seen);
  return out;
}

export function createWorkerState() {
  return {
    initialized: false,
    routeDef: null,
    terrain: null,
    terrainParams: null,
    trackParams: null,
    sceneryParams: null,
    richCtx: null,
  };
}

const workerState = createWorkerState();

function terrainPaletteFor(routeDef) {
  const biome = biomeFor(routeDef);
  const palette = {};
  for (const [k, v] of Object.entries(biome.ground)) {
    palette[k] = hexToLinearRgb(v);
  }
  return palette;
}

/**
 * Pure request handler used both by the Web Worker's onmessage and by
 * worldGenClient's synchronous fallback / unit tests.
 */
export function handleWorkerRequest(msg, state = workerState) {
  try {
    if (!msg || typeof msg !== 'object') {
      return { id: undefined, type: 'error', error: 'Invalid worker request' };
    }

    if (msg.type === 'init') {
      const { routeDef, quality = {}, settings = undefined } = msg;
      let def;
      if (typeof routeDef === 'string') def = getRouteDef(routeDef);
      else if (routeDef && !routeDef.segments && routeDef.id && isRouteId(routeDef.id)) def = getRouteDef(routeDef.id);
      else def = routeDef;
      if (!def) throw new Error('worldGen.worker: routeDef is required');

      const cleanDef = !def.geometry && Array.isArray(def.stations) && def.stations.some((st) => typeof st.layout === 'object' && st.layoutId)
        ? { ...def, stations: def.stations.map((st) => (typeof st.layout === 'object' && st.layoutId ? { ...st, layout: st.layoutId } : st)) }
        : def;

      const gridOpts = terrainGridOptionsFor(quality);
      setTerrainGridOptions(gridOpts);
      if (cleanDef.id && isRouteId(cleanDef.id)) setActiveRoute(cleanDef.id);

      const built = cleanDef.geometry ? cleanDef : buildRoute(cleanDef);
      const terrain = createTerrain(built, gridOpts);
      const lines = buildTrackLines(built, terrain);
      const mainLine = lines[0];
      const branchLines = lines.filter((l) => l.branch);

      const tParams = terrainParams({
        routeDef: built,
        route: built,
        terrain,
        quality,
        settings,
        palette: terrainPaletteFor(built),
      });
      // extra running lines and station crossovers exist only with Rich scenery (Classic stays as it was)
      const rich = settings?.scenery !== 'classic' && !quality?.forceClassic;
      const extraLines = rich ? buildExtraLines(built) : [];
      const trParams = trackParams({
        lines: rich ? [...lines, ...extraLines, ...buildCrossovers(built)] : lines,
        mainLine,
        levelCrossings: built.levelCrossings,
        track: TRACK,
        quality,
        ballastUvScale: BALLAST_TILE_M,
        settings,
        rich,
        downOffset: DOWN_LINE_OFFSET,
      });
      const sParams = sceneryParams({
        routeDef: built,
        route: built.geometry,
        terrain,
        quality,
        settings,
        branchLines,
      });
      const richCtx = prepareRichScenery({
        routeDef: built,
        route: built.geometry,
        terrain,
        branchLines,
        density: quality?.sceneryDensity ?? 1,
        quality,
        lines,
        extraLines,
      });

      state.initialized = true;
      state.routeDef = built;
      state.terrain = terrain;
      state.terrainParams = tParams;
      state.trackParams = trParams;
      state.sceneryParams = sParams;
      state.richCtx = richCtx;

      return {
        id: msg.id,
        type: 'ready',
        routeId: built.id,
        length: built.length,
        terrainCells: tParams.cellCount,
        trackPieces: trParams.pieceCount,
        sceneryMinCell: sParams.minCell,
        sceneryMaxCell: sParams.maxCell,
        richMinCell: richCtx.minCell,
        richMaxCell: richCtx.maxCell,
        sceneryPalette: paletteFor(built),
      };
    }

    if (msg.type === 'cell') {
      if (!state.initialized) {
        return { id: msg.id, type: 'error', error: 'worldGen worker not initialized' };
      }
      const { kind, cellIndex } = msg;
      let data;
      if (kind === 'terrain') data = generateTerrainCell(state.terrainParams, cellIndex);
      else if (kind === 'terrainFar') data = generateFarPlane(state.terrainParams);
      else if (kind === 'track') data = generateTrackPiece(state.trackParams, cellIndex);
      else if (kind === 'scenery') {
        data = generateSceneryCell(state.sceneryParams, cellIndex);
        if (state.sceneryParams.quality?.nearTrees) {
          data.nearGrass = generateNearGrassCell(state.sceneryParams, cellIndex);
        }
      } else if (kind === 'rich') data = generateRichSceneryCell(state.richCtx, cellIndex);
      else return { id: msg.id, type: 'error', error: `Unknown cell kind: ${kind}` };

      return { id: msg.id, type: 'cell', kind, cellIndex, data };
    }

    if (msg.type === 'dispose') {
      state.initialized = false;
      state.routeDef = null;
      state.terrain = null;
      state.terrainParams = null;
      state.trackParams = null;
      state.sceneryParams = null;
      state.richCtx = null;
      return { id: msg.id, type: 'disposed' };
    }

    return { id: msg.id, type: 'error', error: `Unknown message type: ${msg.type}` };
  } catch (err) {
    return { id: msg?.id, type: 'error', error: err?.message ?? String(err) };
  }
}

// Attach worker message handler ONLY inside a Web Worker realm (never on main thread or Node).
if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof self.document === 'undefined') {
  self.onmessage = (event) => {
    const res = handleWorkerRequest(event.data);
    const transfer = res.type === 'cell' ? collectTransferables(res.data) : [];
    self.postMessage(res, transfer);
  };
}
