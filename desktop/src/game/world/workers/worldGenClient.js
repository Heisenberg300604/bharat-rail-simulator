// Main-thread client for off-thread world generation (plan 1C).
// Spawns worldGen.worker.js as a module worker and falls back automatically to
// the synchronous handleWorkerRequest core if Worker is unavailable or errors.
//
// API:
//   const client = createWorldGenClient();
//   const info = await client.init(routeDef, quality, settings);
//   const cell = await client.requestCell('terrain' | 'terrainFar' | 'track' | 'scenery' | 'rich', cellIndex);
//   client.cancelCell(kind, cellIndex);
//   client.cancelAll();
//   client.dispose();
import { handleWorkerRequest, createWorkerState } from './worldGen.worker.js';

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

export function createWorldGenClient(options = {}) {
  const maxInFlight = Math.max(1, options.maxInFlight ?? 4);
  const forceSync = !!options.forceSync;

  let worker = null;
  let useFallback = forceSync;
  let disposed = false;
  let nextId = 1;
  let epoch = 0;
  let lastInit = null;
  const syncState = createWorkerState();

  // Pending promises keyed by request id
  const pendingInit = new Map(); // id -> { resolve, reject, epoch }
  const inFlight = new Map(); // id -> { kind, cellIndex, resolve, reject, epoch, cancelled }
  const queued = []; // [{ id, kind, cellIndex, resolve, reject, epoch, cancelled }]

  function cancelEntry(entry, reason = 'Cancelled') {
    if (!entry || entry.cancelled) return;
    entry.cancelled = true;
    entry.reject(abortError(reason));
  }

  function flushQueue() {
    if (disposed || useFallback || !worker) return;
    while (inFlight.size < maxInFlight && queued.length > 0) {
      const entry = queued.shift();
      if (entry.cancelled || entry.epoch !== epoch) continue;
      inFlight.set(entry.id, entry);
      worker.postMessage({ id: entry.id, type: 'cell', kind: entry.kind, cellIndex: entry.cellIndex });
    }
  }

  function runSyncCell(entry) {
    queueMicrotask(() => {
      if (disposed || entry.cancelled || entry.epoch !== epoch) return;
      inFlight.delete(entry.id);
      const res = handleWorkerRequest({ id: entry.id, type: 'cell', kind: entry.kind, cellIndex: entry.cellIndex }, syncState);
      if (entry.cancelled || disposed || entry.epoch !== epoch) return;
      if (res.type === 'error') entry.reject(new Error(res.error));
      else entry.resolve(res.data);
    });
  }

  function activateFallback(reason) {
    if (useFallback) return;
    useFallback = true;
    if (worker) {
      try {
        worker.terminate?.();
      } catch {
        // ignore terminate failure
      }
      worker = null;
    }

    // Initialize sync state from lastInit if init was already called
    let initRes = null;
    if (lastInit) {
      initRes = handleWorkerRequest({ id: 0, type: 'init', ...lastInit }, syncState);
    }

    for (const [id, p] of pendingInit) {
      pendingInit.delete(id);
      if (p.epoch !== epoch) continue;
      if (initRes?.type === 'error') p.reject(new Error(initRes.error));
      else if (initRes) p.resolve(initRes);
      else p.reject(new Error(reason || 'Worker failed before init'));
    }

    // Drain any in-flight and queued cell requests through syncState
    const replay = [...inFlight.values(), ...queued.splice(0)];
    inFlight.clear();
    for (const entry of replay) {
      if (entry.cancelled || entry.epoch !== epoch) continue;
      inFlight.set(entry.id, entry);
      runSyncCell(entry);
    }
  }

  function onWorkerMessage(event) {
    const msg = event?.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ready' || (msg.type === 'error' && pendingInit.has(msg.id))) {
      const p = pendingInit.get(msg.id);
      pendingInit.delete(msg.id);
      if (!p || p.epoch !== epoch) return;
      if (msg.type === 'error') p.reject(new Error(msg.error));
      else p.resolve(msg);
      return;
    }

    const entry = inFlight.get(msg.id);
    if (entry) {
      inFlight.delete(msg.id);
      if (!entry.cancelled && entry.epoch === epoch && !disposed) {
        if (msg.type === 'error') entry.reject(new Error(msg.error));
        else entry.resolve(msg.data);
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
      worker = options.workerFactory
        ? options.workerFactory()
        : new Worker(new URL('./worldGen.worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = onWorkerMessage;
      worker.onerror = (err) => {
        activateFallback(err?.message || 'Worker runtime error');
      };
      worker.onmessageerror = () => {
        activateFallback('Worker message error');
      };
    } catch {
      worker = null;
      useFallback = true;
    }
  }

  spawnWorker();

  function cancelAll(reason = 'Cancelled all requests') {
    for (const entry of inFlight.values()) cancelEntry(entry, reason);
    inFlight.clear();
    for (const entry of queued.splice(0)) cancelEntry(entry, reason);
  }

  function cancelCell(kind, cellIndex) {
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
    cancelAll('Re-initialized for a new route');
    for (const [, p] of pendingInit) p.reject(abortError('Superseded by new init()'));
    pendingInit.clear();

    const cleanDef = plainRouteDef(routeDef);
    lastInit = { routeDef: cleanDef, quality, settings };
    const id = nextId++;

    if (useFallback || !worker) {
      const res = handleWorkerRequest({ id, type: 'init', ...lastInit }, syncState);
      if (res.type === 'error') return Promise.reject(new Error(res.error));
      return Promise.resolve(res);
    }

    return new Promise((resolve, reject) => {
      pendingInit.set(id, { resolve, reject, epoch });
      try {
        worker.postMessage({ id, type: 'init', ...lastInit });
      } catch (err) {
        pendingInit.delete(id);
        activateFallback(err?.message);
        const res = handleWorkerRequest({ id, type: 'init', ...lastInit }, syncState);
        if (res.type === 'error') reject(new Error(res.error));
        else resolve(res);
      }
    });
  }

  function requestCell(kind, cellIndex) {
    if (disposed) return Promise.reject(new Error('worldGenClient is disposed'));
    const currentEpoch = epoch;
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const entry = { id, kind, cellIndex, resolve, reject, epoch: currentEpoch, cancelled: false };
      if (useFallback || !worker) {
        inFlight.set(id, entry);
        runSyncCell(entry);
        return;
      }
      queued.push(entry);
      flushQueue();
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    epoch++;
    cancelAll('Client disposed');
    for (const [, p] of pendingInit) p.reject(abortError('Client disposed'));
    pendingInit.clear();
    if (worker) {
      try {
        worker.postMessage({ id: nextId++, type: 'dispose' });
      } catch {
        // ignore postMessage during dispose
      }
      try {
        worker.terminate?.();
      } catch {
        // ignore terminate failure
      }
      worker = null;
    }
    handleWorkerRequest({ id: 0, type: 'dispose' }, syncState);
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
