// Main-thread client for off-thread world generation (plan 1C).
// Spawns worldGen.worker.js as a module worker and lazy-loads the worker core
// only if Worker is unavailable or falls back at runtime, so the main bundle
// never statically duplicates worker generation code.
//
// API:
//   const client = createWorldGenClient();
//   const info = await client.init(routeDef, quality, settings);
//   const cell = await client.requestCell('terrain' | 'terrainFar' | 'track' | 'scenery' | 'rich', cellIndex, { distance, priority });
//   client.cancelCell(kind, cellIndex);
//   client.cancelAll();
//   client.dispose();
import { buildRouteCacheKey, decodeCellFromDisk, encodeCellForDisk, smartRouteCache } from '../smartCache.js';
import { isTauri, readDiskCacheBytes, writeDiskCacheBytes } from '../../../desktop/tauriBridge.js';
import { loadRoutePackManifest, packHasKind, packMatchesRequest, readRoutePackChunk } from '../routePackLoader.js';

function abortError(message = 'World generation request cancelled') {
  const err = new Error(message);
  err.name = 'AbortError';
  err.cancelled = true;
  return err;
}

/** Strip non-cloneable fields (e.g. builtRoute.geometry functions) and normalize built stations before postMessage. */
function plainRouteDef(routeDef) {
  if (typeof routeDef === 'string' || !routeDef || typeof routeDef !== 'object') return routeDef;
  if (!('geometry' in routeDef) && !routeDef.stations?.some((st) => typeof st.layout === 'object')) return routeDef;
  const { geometry, ...rest } = routeDef; // eslint-disable-line no-unused-vars
  if (Array.isArray(rest.stations)) {
    rest.stations = rest.stations.map((st) => (typeof st.layout === 'object' && st.layoutId ? { ...st, layout: st.layoutId } : st));
  }
  return rest;
}

/** Priority score (higher dispatches first): track > near terrain > scenery > rich > far terrain. */
const NEAR_TERRAIN_DIST_M = 900;
function priorityForRequest(kind, meta) {
  if (meta?.priority != null) return meta.priority;
  const dist = meta?.distance ?? 0;
  if (kind === 'track') return 4;
  if (kind === 'terrain') return dist <= NEAR_TERRAIN_DIST_M ? 3 : 0;
  if (kind === 'scenery') return 2;
  if (kind === 'rich') return 1;
  return 0;
}

export function createWorldGenClient(options = {}) {
  const maxInFlight = Math.max(1, options.maxInFlight ?? 4);
  const forceSync = !!options.forceSync;

  let worker = null;
  let pool = []; // priority-lane pool when running multiple real Web Workers (index 0 = fast lane)
  const poolBusy = new Map(); // worker -> in-flight count
  const desiredPoolSize =
    options.poolSize ??
    (options.workerFactory
      ? 1
      : typeof navigator !== 'undefined'
        ? Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))
        : 1);
  let useFallback = forceSync;
  const cache = options.cache === false ? null : (options.cache ?? smartRouteCache);
  const useDiskCache = options.diskCache !== false && !!cache && isTauri();
  const useRoutePacks = options.routePacks === true || (options.routePacks !== false && typeof window !== 'undefined' && typeof globalThis.fetch === 'function');
  let activeCacheKey = null;
  let activeRouteId = null;
  let activePackReady = false;
  let activePackMeta = null;
  let packMetaPromise = null;
  const pendingPack = new Set(); // cancellable route-pack lookups
  let disposed = false;
  let nextId = 1;
  let epoch = 0;
  let lastInit = null;

  // Lazy-loaded only when synchronous fallback is active.
  let workerMod = null;
  let syncState = null;
  let modPromise = null;
  let syncInitPromise = null;

  // Pending promises keyed by request id
  const pendingInit = new Map(); // id -> { resolve, reject, epoch }
  const inFlight = new Map(); // id -> { id, kind, cellIndex, priority, distance, resolve, reject, epoch, cancelled }
  const queued = []; // [{ id, kind, cellIndex, priority, distance, resolve, reject, epoch, cancelled }]

  function loadWorkerCore() {
    if (workerMod) return Promise.resolve(workerMod);
    modPromise ??= import('./worldGen.worker.js').then((mod) => {
      workerMod = mod;
      syncState ??= mod.createWorkerState();
      return mod;
    });
    return modPromise;
  }

  function cancelEntry(entry, reason = 'Cancelled') {
    if (!entry || entry.cancelled) return;
    entry.cancelled = true;
    entry.reject(abortError(reason));
  }

  function pickNextQueuedIndex() {
    let bestIdx = 0;
    let best = queued[0];
    for (let i = 1; i < queued.length; i++) {
      const e = queued[i];
      if (e.priority !== best.priority) {
        if (e.priority > best.priority) {
          best = e;
          bestIdx = i;
        }
      } else if (e.distance !== best.distance) {
        if (e.distance < best.distance) {
          best = e;
          bestIdx = i;
        }
      } else if (e.id < best.id) {
        best = e;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function pickPoolWorker(priority) {
    if (pool.length <= 1) return worker;
    // Reserve pool[0] exclusively for high-priority track/near-terrain jobs (priority >= 3).
    const candidates = priority >= 3 ? pool : pool.slice(1);
    let best = candidates[0];
    let bestLoad = poolBusy.get(best) ?? 0;
    for (let i = 1; i < candidates.length; i++) {
      const load = poolBusy.get(candidates[i]) ?? 0;
      if (load < bestLoad) {
        best = candidates[i];
        bestLoad = load;
      }
    }
    return best;
  }

  function flushQueue() {
    if (disposed || useFallback || !worker) return;
    while (inFlight.size < maxInFlight && queued.length > 0) {
      const idx = pickNextQueuedIndex();
      const [entry] = queued.splice(idx, 1);
      if (entry.cancelled || entry.epoch !== epoch) continue;
      const target = pickPoolWorker(entry.priority);
      entry.workerRef = target;
      poolBusy.set(target, (poolBusy.get(target) ?? 0) + 1);
      inFlight.set(entry.id, entry);
      target.postMessage({ id: entry.id, type: 'cell', kind: entry.kind, cellIndex: entry.cellIndex });
    }
  }

  function persistToDisk(routeKey, kind, cellIndex, data) {
    if (!useDiskCache || !routeKey || data == null) return;
    try {
      const bytes = encodeCellForDisk(data);
      writeDiskCacheBytes(routeKey, `${kind}_${cellIndex}`, bytes);
    } catch {
      // ignore disk cache serialization errors
    }
  }

  function executeSyncCell(entry) {
    if (disposed || entry.cancelled || entry.epoch !== epoch) return;
    inFlight.delete(entry.id);
    const res = workerMod.handleWorkerRequest({ id: entry.id, type: 'cell', kind: entry.kind, cellIndex: entry.cellIndex }, syncState);
    if (entry.cancelled || disposed || entry.epoch !== epoch) return;
    if (res.type === 'error') entry.reject(new Error(res.error));
    else {
      cache?.setCell(activeCacheKey, entry.kind, entry.cellIndex, res.data);
      persistToDisk(activeCacheKey, entry.kind, entry.cellIndex, res.data);
      entry.resolve(res.data);
    }
  }

  function runSyncCell(entry) {
    if (workerMod && !syncInitPromise) {
      queueMicrotask(() => executeSyncCell(entry));
      return;
    }
    const ready = syncInitPromise ?? loadWorkerCore();
    ready
      .then(() => {
        if (disposed || entry.cancelled || entry.epoch !== epoch) return;
        executeSyncCell(entry);
      })
      .catch((err) => {
        if (!entry.cancelled && entry.epoch === epoch && !disposed) entry.reject(err);
      });
  }

  function activateFallback(reason) {
    if (useFallback) return syncInitPromise ?? Promise.resolve(null);
    useFallback = true;
    if (worker) {
      for (const w of pool.length > 0 ? pool : [worker]) {
        try {
          w.terminate?.();
        } catch {
          // ignore terminate failure
        }
      }
      pool = [];
      poolBusy.clear();
      worker = null;
    }

    const fallbackEpoch = epoch;
    const initSnapshot = lastInit;
    const replay = [...inFlight.values(), ...queued.splice(0)];
    inFlight.clear();
    const pendingSnapshot = [...pendingInit.entries()];
    pendingInit.clear();

    const p = loadWorkerCore().then((mod) => {
      if (disposed || epoch !== fallbackEpoch) {
        for (const [, pr] of pendingSnapshot) pr.reject(abortError('Superseded before fallback ready'));
        for (const entry of replay) cancelEntry(entry, 'Superseded before fallback ready');
        return null;
      }

      let initRes = null;
      if (initSnapshot) {
        initRes = mod.handleWorkerRequest({ id: 0, type: 'init', ...initSnapshot }, syncState);
      }

      for (const [, pr] of pendingSnapshot) {
        if (pr.epoch !== epoch) continue;
        if (initRes?.type === 'error') pr.reject(new Error(initRes.error));
        else if (initRes) pr.resolve(initRes);
        else pr.reject(new Error(reason || 'Worker failed before init'));
      }

      for (const entry of replay) {
        if (entry.cancelled || entry.epoch !== epoch) continue;
        inFlight.set(entry.id, entry);
        queueMicrotask(() => executeSyncCell(entry));
      }
      if (syncInitPromise === p) syncInitPromise = null;
      return initRes;
    });
    syncInitPromise = p;
    return p;
  }

  function onWorkerMessage(event) {
    const msg = event?.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ready' || (msg.type === 'error' && pendingInit.has(msg.id))) {
      const p = pendingInit.get(msg.id);
      if (!p || p.epoch !== epoch) {
        pendingInit.delete(msg.id);
        return;
      }
      if (msg.type === 'error') {
        pendingInit.delete(msg.id);
        p.reject(new Error(msg.error));
        return;
      }
      p.remaining = (p.remaining ?? 1) - 1;
      if (p.remaining <= 0) {
        pendingInit.delete(msg.id);
        p.resolve(msg);
      }
      return;
    }

    const entry = inFlight.get(msg.id);
    if (entry) {
      inFlight.delete(msg.id);
      if (entry.workerRef) {
        const prev = poolBusy.get(entry.workerRef) ?? 1;
        poolBusy.set(entry.workerRef, Math.max(0, prev - 1));
      }
      if (!entry.cancelled && entry.epoch === epoch && !disposed) {
        if (msg.type === 'error') entry.reject(new Error(msg.error));
        else {
          cache?.setCell(activeCacheKey, entry.kind, entry.cellIndex, msg.data);
          persistToDisk(activeCacheKey, entry.kind, entry.cellIndex, msg.data);
          entry.resolve(msg.data);
        }
      }
    }
    flushQueue();
  }

  function spawnWorker() {
    if (useFallback) return;
    if (!options.workerFactory && typeof Worker !== 'function') {
      useFallback = true;
      return;
    }
    try {
      const count = Math.max(1, desiredPoolSize | 0);
      pool = [];
      poolBusy.clear();
      for (let i = 0; i < count; i++) {
        const w = options.workerFactory
          ? options.workerFactory()
          : new Worker(new URL('./worldGen.worker.js', import.meta.url), { type: 'module' });
        w.onmessage = onWorkerMessage;
        w.onerror = (err) => {
          activateFallback(err?.message || 'Worker runtime error');
        };
        w.onmessageerror = () => {
          activateFallback('Worker message error');
        };
        pool.push(w);
        poolBusy.set(w, 0);
      }
      worker = pool[0];
    } catch {
      for (const w of pool) {
        try {
          w.terminate?.();
        } catch {
          // ignore
        }
      }
      pool = [];
      poolBusy.clear();
      worker = null;
      useFallback = true;
    }
  }

  spawnWorker();

  function cancelAll(reason = 'Cancelled all requests') {
    for (const entry of pendingPack) cancelEntry(entry, reason);
    pendingPack.clear();
    for (const entry of inFlight.values()) cancelEntry(entry, reason);
    inFlight.clear();
    for (const entry of queued.splice(0)) cancelEntry(entry, reason);
  }

  function cancelCell(kind, cellIndex) {
    for (const entry of [...pendingPack]) {
      if (entry.kind === kind && entry.cellIndex === cellIndex) {
        pendingPack.delete(entry);
        cancelEntry(entry, `Cancelled ${kind} cell ${cellIndex}`);
      }
    }
    for (let i = queued.length - 1; i >= 0; i--) {
      const entry = queued[i];
      if (entry.kind === kind && entry.cellIndex === cellIndex) {
        queued.splice(i, 1);
        cancelEntry(entry, `Cancelled ${kind} cell ${cellIndex}`);
      }
    }
    for (const [id, entry] of inFlight) {
      if (entry.kind === kind && entry.cellIndex === cellIndex) {
        inFlight.delete(id);
        cancelEntry(entry, `Cancelled ${kind} cell ${cellIndex}`);
      }
    }
    flushQueue();
  }

  function init(routeDef, quality = {}, settings = undefined) {
    if (disposed) return Promise.reject(new Error('worldGenClient is disposed'));
    epoch++;
    const initEpoch = epoch;
    cancelAll('Re-initialized for a new route');
    for (const [, p] of pendingInit) p.reject(abortError('Superseded by new init()'));
    pendingInit.clear();

    const cleanDef = plainRouteDef(routeDef);
    activeCacheKey = cache ? buildRouteCacheKey(cleanDef, quality, settings) : null;
    activeRouteId = typeof cleanDef === 'string' ? cleanDef : cleanDef?.id ?? null;
    activePackReady = false;
    activePackMeta = null;
    packMetaPromise = null;
    if (useRoutePacks && activeRouteId) {
      const targetId = activeRouteId;
      packMetaPromise = loadRoutePackManifest()
        .then((manifest) => {
          if (disposed || epoch !== initEpoch) return false;
          const meta = manifest?.routes?.[targetId];
          activePackMeta = meta ?? null;
          activePackReady = packMatchesRequest(meta, quality, settings);
          return activePackReady;
        })
        .catch(() => false);
    }
    lastInit = { routeDef: cleanDef, quality, settings };
    const id = nextId++;

    if (useFallback || !worker) {
      const initReq = { id, type: 'init', ...lastInit };
      const p = loadWorkerCore().then((mod) => {
        if (disposed || epoch !== initEpoch) throw abortError('Superseded by new init()');
        const res = mod.handleWorkerRequest(initReq, syncState);
        if (syncInitPromise === p) syncInitPromise = null;
        if (res.type === 'error') throw new Error(res.error);
        return res;
      });
      syncInitPromise = p;
      return p;
    }

    return new Promise((resolve, reject) => {
      const targets = pool.length > 0 ? pool : [worker];
      pendingInit.set(id, { resolve, reject, epoch: initEpoch, remaining: targets.length });
      try {
        for (const w of targets) {
          w.postMessage({ id, type: 'init', ...lastInit });
        }
      } catch (err) {
        pendingInit.delete(id);
        activateFallback(err?.message).then(
          (res) => {
            if (!res) reject(abortError('Superseded before fallback ready'));
            else if (res.type === 'error') reject(new Error(res.error));
            else resolve(res);
          },
          reject,
        );
      }
    });
  }

  function requestCell(kind, cellIndex, meta = null) {
    if (disposed) return Promise.reject(new Error('worldGenClient is disposed'));
    const cached = cache && activeCacheKey ? cache.getCell(activeCacheKey, kind, cellIndex) : undefined;
    if (cached !== undefined) return Promise.resolve(cached);
    const currentEpoch = epoch;
    const id = nextId++;
    const priority = priorityForRequest(kind, meta);
    const distance = meta?.distance ?? 0;

    const dispatchGenerate = (resolve, reject) => {
      const entry = { id, kind, cellIndex, priority, distance, resolve, reject, epoch: currentEpoch, cancelled: false };
      if (useFallback || !worker) {
        inFlight.set(id, entry);
        runSyncCell(entry);
        return;
      }
      queued.push(entry);
      flushQueue();
    };

    const afterPackCheck = (resolve, reject) => {
      if (useDiskCache && activeCacheKey) {
        const rk = activeCacheKey;
        readDiskCacheBytes(rk, `${kind}_${cellIndex}`).then((raw) => {
          if (disposed || epoch !== currentEpoch) {
            reject(abortError('Superseded during disk cache lookup'));
            return;
          }
          if (raw) {
            try {
              const decoded = decodeCellFromDisk(raw);
              if (decoded != null) {
                cache.setCell(rk, kind, cellIndex, decoded);
                resolve(decoded);
                return;
              }
            } catch {
              // corrupted cache file: fall back to regenerating
            }
          }
          dispatchGenerate(resolve, reject);
        });
        return;
      }
      dispatchGenerate(resolve, reject);
    };

    if (useRoutePacks && activeRouteId && packMetaPromise) {
      const rk = activeCacheKey;
      const rid = activeRouteId;
      return new Promise((resolve, reject) => {
        const token = { id, kind, cellIndex, cancelled: false, reject };
        pendingPack.add(token);
        const doneResolve = (val) => {
          pendingPack.delete(token);
          if (!token.cancelled) resolve(val);
        };
        const doneReject = (err) => {
          pendingPack.delete(token);
          if (!token.cancelled) reject(err);
        };
        packMetaPromise
          .then((canReadPack) => {
            if (token.cancelled || disposed || epoch !== currentEpoch) {
              doneReject(abortError('Superseded during route-pack lookup'));
              return null;
            }
            if (!canReadPack || !activePackReady || !packHasKind(activePackMeta, kind)) {
              pendingPack.delete(token);
              afterPackCheck(resolve, reject);
              return null;
            }
            return readRoutePackChunk(rid, kind, cellIndex).then((decoded) => {
              if (token.cancelled || disposed || epoch !== currentEpoch) {
                doneReject(abortError('Superseded during route-pack read'));
                return;
              }
              if (decoded != null) {
                if (rk) cache?.setCell(rk, kind, cellIndex, decoded);
                doneResolve(decoded);
                return;
              }
              pendingPack.delete(token);
              afterPackCheck(resolve, reject);
            });
          })
          .catch(() => {
            if (!token.cancelled && !disposed && epoch === currentEpoch) {
              pendingPack.delete(token);
              afterPackCheck(resolve, reject);
            }
          });
      });
    }

    return new Promise(afterPackCheck);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    epoch++;
    cancelAll('Client disposed');
    for (const [, p] of pendingInit) p.reject(abortError('Client disposed'));
    pendingInit.clear();
    if (worker) {
      for (const w of pool.length > 0 ? pool : [worker]) {
        try {
          w.postMessage({ id: nextId++, type: 'dispose' });
        } catch {
          // ignore postMessage during dispose
        }
        try {
          w.terminate?.();
        } catch {
          // ignore terminate failure
        }
      }
      pool = [];
      poolBusy.clear();
      worker = null;
    }
    if (workerMod && syncState) {
      workerMod.handleWorkerRequest({ id: 0, type: 'dispose' }, syncState);
    }
  }

  return {
    init,
    requestCell,
    cancelCell,
    cancelAll,
    dispose,
    get isWorker() {
      return !useFallback && worker !== null;
    },
    get isDisposed() {
      return disposed;
    },
  };
}
