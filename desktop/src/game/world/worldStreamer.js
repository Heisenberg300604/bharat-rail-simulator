// Pure cell streaming state machine (Phase 1D).
// Zero Three.js, React, or DOM imports so it can be unit-tested in Node.
//
// Cell states:
//   absent -> requested -> ready -> resident -> evicted
//   - requested cells that leave the active window (or on jump > jumpThresholdM)
//     are cancelled immediately and return to absent (or evicted if previously evicted).
//   - ready (CPU-built, not yet GPU-uploaded) cells that leave the window are dropped.
//   - out-of-window resident cells stay cached up to `lruCells`, then evict LRU-first
//     with resource disposal (`onEvict`).
//   - `initialWindowReady()` stays false until all cells in the initial (or post-jump)
//     window reach `resident`.

export const CELL_STATE = Object.freeze({
  ABSENT: 'absent',
  REQUESTED: 'requested',
  READY: 'ready',
  RESIDENT: 'resident',
  EVICTED: 'evicted',
});

function buildCells({ cellCount, cellLengthM, minCell, maxCell, minS, maxS, cellRanges }) {
  const cells = new Map();
  const order = [];

  if (Array.isArray(cellRanges)) {
    const lo = minCell ?? 0;
    for (let i = 0; i < cellRanges.length; i++) {
      const idx = lo + i;
      const r = cellRanges[i];
      const s0 = r.s0;
      const s1 = r.s1;
      cells.set(idx, makeCell(idx, s0, s1));
      order.push(idx);
    }
    return { cells, order, minCell: lo, maxCell: lo + cellRanges.length - 1 };
  }

  if (!(cellLengthM > 0)) {
    throw new RangeError('worldStreamer: positive cellLengthM or cellRanges is required');
  }

  let lo;
  let hi;
  let originS;
  if (minCell != null || maxCell != null) {
    lo = minCell ?? 0;
    hi = maxCell ?? lo + (cellCount ?? 1) - 1;
    originS = 0;
  } else {
    const baseS = minS ?? 0;
    const count =
      cellCount != null
        ? Math.max(0, cellCount | 0)
        : maxS != null
          ? Math.max(1, Math.ceil((maxS - baseS) / cellLengthM))
          : 0;
    lo = 0;
    hi = count - 1;
    originS = baseS;
  }

  for (let idx = lo; idx <= hi; idx++) {
    const s0 = originS + idx * cellLengthM;
    const s1 = s0 + cellLengthM;
    cells.set(idx, makeCell(idx, s0, s1));
    order.push(idx);
  }
  return { cells, order, minCell: lo, maxCell: hi };
}

function makeCell(cellIndex, s0, s1) {
  return {
    cellIndex,
    s0,
    s1,
    state: CELL_STATE.ABSENT,
    wasResident: false,
    reqToken: 0,
    payload: null,
    resource: null,
    lastUsed: 0,
  };
}

function distToSpan(s, s0, s1) {
  if (s < s0) return s0 - s;
  if (s > s1) return s - s1;
  return 0;
}

function overlaps(s0, s1, winLo, winHi) {
  if (winHi > winLo) return s1 > winLo && s0 < winHi;
  return s0 <= winLo && winLo <= s1;
}

export function createWorldStreamer(options = {}) {
  const {
    cellCount,
    cellLengthM,
    minCell,
    maxCell,
    minS,
    maxS,
    cellRanges,
    onRequest = null,
    onCancel = null,
    onUpload = null,
    onEvict = null,
    onDropReady = null,
  } = options;

  let lruCells = Math.max(0, options.lruCells ?? 12);
  let backMargin = Math.max(0, options.backMargin ?? 600);
  let aheadMargin = Math.max(0, options.aheadMargin ?? 1500);
  let uploadBudget = Math.max(0, options.uploadBudget ?? 2);
  let uploadBudgetMs = Math.max(0, options.uploadBudgetMs ?? 0);
  let jumpThresholdM = Math.max(0, options.jumpThresholdM ?? 150);

  const { cells, order, minCell: loCell, maxCell: hiCell } = buildCells({
    cellCount,
    cellLengthM,
    minCell,
    maxCell,
    minS,
    maxS,
    cellRanges,
  });

  const residentMap = new Map(); // cellIndex -> cell
  let activeSet = new Set();
  let standbySet = new Set();
  let cachedActiveCells = [];
  let lastCameraS = null;
  let tickClock = 0;
  let nextReqToken = 1;
  let readyCount = 0;
  let configDirty = false;
  let pendingSettle = true;
  let disposed = false;

  const EMPTY_ARR = Object.freeze([]);
  const _evictCand = [];
  const cmpActive = (a, b) => {
    const ca = cells.get(a);
    const cb = cells.get(b);
    const da = distToSpan(cmpCameraS, ca.s0, ca.s1);
    const db = distToSpan(cmpCameraS, cb.s0, cb.s1);
    if (da !== db) return da - db;
    const aheadA = ca.s1 > cmpCameraS ? 0 : 1;
    const aheadB = cb.s1 > cmpCameraS ? 0 : 1;
    if (aheadA !== aheadB) return aheadA - aheadB;
    return a - b;
  };
  let cmpCameraS = 0;

  const stats = {
    jumps: 0,
    totalRequests: 0,
    totalUploads: 0,
    totalEvictions: 0,
    totalCancelled: 0,
  };

  function idleStateFor(cell) {
    return cell.wasResident ? CELL_STATE.EVICTED : CELL_STATE.ABSENT;
  }

  function cancelRequestedCell(cell) {
    if (cell.state !== CELL_STATE.REQUESTED) return false;
    const tok = cell.reqToken;
    cell.reqToken = 0;
    cell.state = idleStateFor(cell);
    stats.totalCancelled++;
    onCancel?.(cell.cellIndex, tok);
    return true;
  }

  function dropReadyCell(cell) {
    if (cell.state !== CELL_STATE.READY) return false;
    const payload = cell.payload;
    cell.payload = null;
    cell.reqToken = 0;
    cell.state = idleStateFor(cell);
    readyCount = Math.max(0, readyCount - 1);
    onDropReady?.(cell.cellIndex, payload);
    return true;
  }

  function evictResidentCell(cell) {
    if (cell.state !== CELL_STATE.RESIDENT) return false;
    const resource = cell.resource;
    cell.resource = null;
    cell.payload = null;
    cell.state = CELL_STATE.EVICTED;
    residentMap.delete(cell.cellIndex);
    stats.totalEvictions++;
    onEvict?.(cell.cellIndex, resource);
    return true;
  }

  function computeActiveCells(cameraS) {
    const winLo = cameraS - backMargin;
    const winHi = cameraS + aheadMargin;
    const list = [];
    for (let i = 0; i < order.length; i++) {
      const idx = order[i];
      const cell = cells.get(idx);
      if (overlaps(cell.s0, cell.s1, winLo, winHi)) list.push(idx);
    }
    // Nearest to cameraS first; tie-break ahead of camera before behind, then index.
    cmpCameraS = cameraS;
    list.sort(cmpActive);
    return list;
  }

  function update(cameraS, stepOpts = null) {
    if (disposed) {
      return {
        cameraS,
        jumped: false,
        activeCells: EMPTY_ARR,
        requested: EMPTY_ARR,
        cancelled: EMPTY_ARR,
        uploaded: EMPTY_ARR,
        evicted: EMPTY_ARR,
        windowReady: false,
        initialWindowReady: false,
      };
    }

    const forceJump = !!stepOpts?.jump;
    if (
      !forceJump &&
      !configDirty &&
      lastCameraS !== null &&
      Math.abs(cameraS - lastCameraS) < 8 &&
      readyCount === 0 &&
      residentMap.size <= lruCells
    ) {
      const windowReady = isWindowReady();
      if (windowReady) pendingSettle = false;
      return {
        cameraS,
        jumped: false,
        activeCells: cachedActiveCells,
        requested: EMPTY_ARR,
        cancelled: EMPTY_ARR,
        uploaded: EMPTY_ARR,
        evicted: EMPTY_ARR,
        windowReady,
        initialWindowReady: !pendingSettle,
      };
    }
    configDirty = false;

    const jumped = forceJump || (lastCameraS !== null && Math.abs(cameraS - lastCameraS) > jumpThresholdM);
    if (jumped) {
      stats.jumps++;
      pendingSettle = true;
    }

    const activeCells = computeActiveCells(cameraS);
    cachedActiveCells = activeCells;
    const nextActive = standbySet;
    nextActive.clear();
    for (let i = 0; i < activeCells.length; i++) nextActive.add(activeCells[i]);
    standbySet = activeSet;
    activeSet = nextActive;

    let cancelled = null;
    let requested = null;
    let evicted = null;
    let uploaded = null;

    // 1. Cancel any requested / drop any ready cells no longer in active window.
    for (let i = 0; i < order.length; i++) {
      const idx = order[i];
      if (nextActive.has(idx)) continue;
      const cell = cells.get(idx);
      if (cell.state === CELL_STATE.REQUESTED) {
        if (cancelRequestedCell(cell)) (cancelled ??= []).push(idx);
      } else if (cell.state === CELL_STATE.READY) {
        dropReadyCell(cell);
      }
    }

    // 2. Refresh LRU timestamps for resident cells in active window.
    for (let i = 0; i < activeCells.length; i++) {
      const cell = cells.get(activeCells[i]);
      if (cell.state === CELL_STATE.RESIDENT) cell.lastUsed = ++tickClock;
    }

    // 3. Request missing / evicted cells inside active window (closest first).
    for (let i = 0; i < activeCells.length; i++) {
      const idx = activeCells[i];
      const cell = cells.get(idx);
      if (cell.state === CELL_STATE.ABSENT || cell.state === CELL_STATE.EVICTED) {
        const tok = nextReqToken++;
        cell.state = CELL_STATE.REQUESTED;
        cell.reqToken = tok;
        cell.payload = null;
        stats.totalRequests++;
        (requested ??= []).push(idx);
        onRequest?.(idx, tok, distToSpan(cameraS, cell.s0, cell.s1));
      }
    }

    // 4. Evict out-of-window resident cells beyond `lruCells` (LRU first).
    if (residentMap.size > lruCells) {
      _evictCand.length = 0;
      for (const cell of residentMap.values()) {
        if (!nextActive.has(cell.cellIndex)) _evictCand.push(cell);
      }
      _evictCand.sort((a, b) => {
        if (a.lastUsed !== b.lastUsed) return a.lastUsed - b.lastUsed;
        return distToSpan(cameraS, b.s0, b.s1) - distToSpan(cameraS, a.s0, a.s1);
      });
      for (let i = 0; i < _evictCand.length && residentMap.size > lruCells; i++) {
        const cell = _evictCand[i];
        if (evictResidentCell(cell)) (evicted ??= []).push(cell.cellIndex);
      }
    }

    // 5. Upload up to `uploadBudget` ready cells in active window (closest first),
    //    optionally capped by `uploadBudgetMs` wall-clock frame budget.
    const budget = stepOpts?.uploadBudget != null ? Math.max(0, stepOpts.uploadBudget) : uploadBudget;
    const budgetMs = stepOpts?.uploadBudgetMs != null ? Math.max(0, stepOpts.uploadBudgetMs) : uploadBudgetMs;
    const uploadStartMs = budgetMs > 0 ? (typeof performance !== 'undefined' ? performance.now() : Date.now()) : 0;
    let uploadsLeft = budget;
    let uploadedThisTick = 0;
    for (let i = 0; i < activeCells.length && uploadsLeft > 0; i++) {
      if (budgetMs > 0 && uploadedThisTick > 0) {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (nowMs - uploadStartMs >= budgetMs) break;
      }
      const idx = activeCells[i];
      const cell = cells.get(idx);
      if (cell.state !== CELL_STATE.READY) continue;
      const payload = cell.payload;
      cell.payload = null;
      cell.reqToken = 0;
      cell.state = CELL_STATE.RESIDENT;
      cell.wasResident = true;
      cell.lastUsed = ++tickClock;
      readyCount = Math.max(0, readyCount - 1);
      cell.resource = onUpload ? onUpload(idx, payload) : payload;
      residentMap.set(idx, cell);
      stats.totalUploads++;
      (uploaded ??= []).push(idx);
      uploadsLeft--;
      uploadedThisTick++;
    }

    // 6. Re-check LRU cap in case uploads pushed resident count above cap
    //    (out-of-window cells only; active window cells remain pinned).
    if (residentMap.size > lruCells) {
      _evictCand.length = 0;
      for (const cell of residentMap.values()) {
        if (!nextActive.has(cell.cellIndex)) _evictCand.push(cell);
      }
      _evictCand.sort((a, b) => a.lastUsed - b.lastUsed);
      for (let i = 0; i < _evictCand.length && residentMap.size > lruCells; i++) {
        const cell = _evictCand[i];
        if (evictResidentCell(cell)) (evicted ??= []).push(cell.cellIndex);
      }
    }

    lastCameraS = cameraS;
    const windowReady = isWindowReady();
    if (windowReady) pendingSettle = false;

    return {
      cameraS,
      jumped,
      activeCells,
      requested: requested ?? EMPTY_ARR,
      cancelled: cancelled ?? EMPTY_ARR,
      uploaded: uploaded ?? EMPTY_ARR,
      evicted: evicted ?? EMPTY_ARR,
      windowReady,
      initialWindowReady: !pendingSettle,
    };
  }

  function markReady(cellIndex, payload, reqToken) {
    if (disposed) return false;
    const cell = cells.get(cellIndex);
    if (!cell || cell.state !== CELL_STATE.REQUESTED) return false;
    if (reqToken !== undefined && cell.reqToken !== reqToken) return false;
    // If no longer in active window (e.g. async race), drop immediately rather than queuing stale upload.
    if (!activeSet.has(cellIndex)) {
      cancelRequestedCell(cell);
      onDropReady?.(cellIndex, payload);
      return false;
    }
    cell.state = CELL_STATE.READY;
    cell.payload = payload;
    readyCount++;
    return true;
  }

  function markError(cellIndex, _err, reqToken) {
    if (disposed) return false;
    const cell = cells.get(cellIndex);
    if (!cell || cell.state !== CELL_STATE.REQUESTED) return false;
    if (reqToken !== undefined && cell.reqToken !== reqToken) return false;
    cell.reqToken = 0;
    cell.payload = null;
    cell.state = idleStateFor(cell);
    configDirty = true;
    return true;
  }

  function isWindowReady() {
    if (lastCameraS === null) return false;
    for (const idx of activeSet) {
      if (cells.get(idx)?.state !== CELL_STATE.RESIDENT) return false;
    }
    return true;
  }

  function initialWindowReady() {
    if (disposed || lastCameraS === null) return false;
    return !pendingSettle;
  }

  function stateOf(cellIndex) {
    return cells.get(cellIndex)?.state ?? CELL_STATE.ABSENT;
  }

  function getCell(cellIndex) {
    const c = cells.get(cellIndex);
    if (!c) return null;
    return {
      cellIndex: c.cellIndex,
      s0: c.s0,
      s1: c.s1,
      state: c.state,
      resource: c.resource,
      lastUsed: c.lastUsed,
    };
  }

  function getResidentCells() {
    const out = [];
    for (const c of residentMap.values()) {
      out.push({ cellIndex: c.cellIndex, resource: c.resource, lastUsed: c.lastUsed });
    }
    return out;
  }

  function configure(next = {}) {
    if (next.lruCells != null) lruCells = Math.max(0, next.lruCells);
    if (next.backMargin != null) backMargin = Math.max(0, next.backMargin);
    if (next.aheadMargin != null) aheadMargin = Math.max(0, next.aheadMargin);
    if (next.uploadBudget != null) uploadBudget = Math.max(0, next.uploadBudget);
    if (next.uploadBudgetMs != null) uploadBudgetMs = Math.max(0, next.uploadBudgetMs);
    if (next.jumpThresholdM != null) jumpThresholdM = Math.max(0, next.jumpThresholdM);
    configDirty = true;
  }

  function reset(newCameraS = null, resetOpts = {}) {
    if (disposed) return;
    for (let i = 0; i < order.length; i++) {
      const cell = cells.get(order[i]);
      if (cell.state === CELL_STATE.REQUESTED) cancelRequestedCell(cell);
      else if (cell.state === CELL_STATE.READY) dropReadyCell(cell);
    }
    if (resetOpts.clearResident) {
      for (const cell of [...residentMap.values()]) evictResidentCell(cell);
    }
    activeSet.clear();
    cachedActiveCells = EMPTY_ARR;
    readyCount = 0;
    lastCameraS = null;
    pendingSettle = true;
    configDirty = false;
    if (typeof newCameraS === 'number') update(newCameraS, { jump: true });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (let i = 0; i < order.length; i++) {
      const cell = cells.get(order[i]);
      if (cell.state === CELL_STATE.REQUESTED) cancelRequestedCell(cell);
      else if (cell.state === CELL_STATE.READY) dropReadyCell(cell);
    }
    for (const cell of [...residentMap.values()]) evictResidentCell(cell);
    activeSet.clear();
    cachedActiveCells = EMPTY_ARR;
    readyCount = 0;
    pendingSettle = true;
  }

  function getStats() {
    let requestedCount = 0;
    let readyCount = 0;
    let evictedCount = 0;
    for (let i = 0; i < order.length; i++) {
      const st = cells.get(order[i]).state;
      if (st === CELL_STATE.REQUESTED) requestedCount++;
      else if (st === CELL_STATE.READY) readyCount++;
      else if (st === CELL_STATE.EVICTED) evictedCount++;
    }
    return {
      cellCount: order.length,
      minCell: loCell,
      maxCell: hiCell,
      residentCount: residentMap.size,
      requestedCount,
      readyCount,
      evictedCount,
      activeCount: activeSet.size,
      ...stats,
    };
  }

  return {
    update,
    markReady,
    markError,
    stateOf,
    getCell,
    getResidentCells,
    getStats,
    isWindowReady,
    initialWindowReady,
    configure,
    reset,
    dispose,
    get activeCells() {
      return [...activeSet];
    },
    get isDisposed() {
      return disposed;
    },
  };
}

// Time-budgeted GPU upload flush (ms instead of fixed cell count).
// Always runs at least one upload so streaming progresses even during a slow frame.
export function flushReadyUploads(readyQueue, uploadCell, budgetMs = 2.5) {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let uploaded = 0;

  while (readyQueue.length > 0) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (uploaded > 0 && now - start >= budgetMs) break;
    uploadCell(readyQueue.shift());
    uploaded++;
  }

  return uploaded;
}

// Reuses BufferGeometry instances keyed by vertex attribute signature.
export class GeometryPool {
  constructor(maxPerBucket = 64) {
    this.buckets = new Map();
    this.maxPerBucket = maxPerBucket;
  }

  acquire(signature) {
    const list = this.buckets.get(signature);
    return list && list.length > 0 ? list.pop() : null;
  }

  release(signature, geometry) {
    let list = this.buckets.get(signature);
    if (!list) {
      list = [];
      this.buckets.set(signature, list);
    }
    if (list.length >= this.maxPerBucket) {
      geometry.dispose();
      return;
    }
    geometry.setDrawRange(0, 0);
    list.push(geometry);
  }
}
