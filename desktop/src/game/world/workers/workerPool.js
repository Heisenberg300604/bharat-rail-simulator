// Priority-lane Web Worker pool (2-4 workers).
// Reserves worker index 0 for high-priority tasks (priority >= 3: track, near terrain)
// so heavy rich-scenery jobs never starve track loading.

const MAX_WORKERS =
  typeof navigator !== 'undefined'
    ? Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))
    : 2;

export function createWorkerPool(workerUrl, size = MAX_WORKERS) {
  const count = Math.max(2, size | 0);
  const workers = Array.from({ length: count }, (_, id) => ({
    id,
    worker: new Worker(workerUrl, { type: 'module' }),
    busy: false,
    currentTaskId: null,
  }));

  const highQueue = []; // priority >= 3: track (4), near terrain (3)
  const lowQueue = []; // priority < 3: scenery (2), rich (1), far terrain (0)
  let nextJobId = 1;

  function pickWorker(isHigh) {
    if (isHigh) return workers.find((w) => !w.busy) || null;
    return workers.slice(1).find((w) => !w.busy) || null;
  }

  function dispatch(slot, job) {
    slot.busy = true;
    slot.currentTaskId = job.id;
    slot.worker.onmessage = (e) => {
      slot.busy = false;
      slot.currentTaskId = null;
      job.resolve(e.data);
      pump();
    };
    slot.worker.onerror = (err) => {
      slot.busy = false;
      slot.currentTaskId = null;
      job.reject(err);
      pump();
    };
    slot.worker.postMessage(job.payload, job.transferables || []);
  }

  function pump() {
    while (highQueue.length > 0) {
      const slot = pickWorker(true);
      if (!slot) break;
      dispatch(slot, highQueue.shift());
    }
    while (lowQueue.length > 0) {
      const slot = pickWorker(false);
      if (!slot) break;
      dispatch(slot, lowQueue.shift());
    }
  }

  function enqueue(payload, priority = 0, transferables = [], meta = null) {
    return new Promise((resolve, reject) => {
      const job = { id: nextJobId++, payload, priority, meta, transferables, resolve, reject };
      const queue = priority >= 3 ? highQueue : lowQueue;
      queue.push(job);
      queue.sort((a, b) => b.priority - a.priority);
      pump();
    });
  }

  function pruneQueued(shouldCancel) {
    for (const queue of [highQueue, lowQueue]) {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (shouldCancel(queue[i])) {
          const [removed] = queue.splice(i, 1);
          const err = new Error('Job cancelled');
          err.name = 'AbortError';
          err.cancelled = true;
          removed.reject(err);
        }
      }
    }
  }

  function dispose() {
    workers.forEach((w) => w.worker.terminate());
  }

  return { enqueue, pruneQueued, dispose, size: count };
}
