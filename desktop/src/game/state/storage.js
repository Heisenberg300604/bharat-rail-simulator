// Synchronous key-value storage with the same getItem / setItem / removeItem
// shape as localStorage, so game state can be read at module init.
//
// Two modes:
//   * a writer is installed (Tauri): values live in an in-memory Map, filled at
//     startup from the Rust store (fillStorage), and every write is queued and
//     written through the writer after a short debounce (DEBOUNCE_MS per key).
//   * no writer (browser, node tests): reads and writes go to globalThis.localStorage
//     when it exists, and to the in-memory Map otherwise.
//
// Imports nothing, so it is safe to load from any module (including tested ones).

export const DEBOUNCE_MS = 500;

const mem = new Map(); // key -> string
const pending = new Map(); // key -> timer id, waiting for the debounce
let writer = null; // (key, value | null) => void; value null = removed

function localStore() {
  try {
    const ls = globalThis.localStorage;
    return ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function' && typeof ls.removeItem === 'function' ? ls : null;
  } catch {
    return null; // some browsers throw on access (sandboxed frames)
  }
}

function write(key) {
  if (!writer) return;
  const value = mem.has(key) ? mem.get(key) : null;
  try {
    writer(key, value);
  } catch (err) {
    console.warn(`storage: could not save "${key}"`, err);
  }
}

function schedule(key) {
  clearTimeout(pending.get(key));
  pending.set(
    key,
    setTimeout(() => {
      pending.delete(key);
      write(key);
    }, DEBOUNCE_MS),
  );
}

/** The sync adapter used by the game. */
export const storage = {
  getItem(key) {
    if (mem.has(key)) return mem.get(key);
    if (!writer) {
      const ls = localStore();
      if (ls) {
        try {
          return ls.getItem(key);
        } catch {
          return null;
        }
      }
    }
    return null;
  },
  setItem(key, value) {
    const v = String(value);
    mem.set(key, v);
    if (writer) {
      schedule(key);
      return;
    }
    const ls = localStore();
    if (ls) ls.setItem(key, v); // may throw (quota / private mode): callers catch it, as with localStorage
  },
  removeItem(key) {
    mem.delete(key);
    if (writer) {
      schedule(key);
      return;
    }
    localStore()?.removeItem(key);
  },
};

/** Put stored values (e.g. the Rust store's contents) into memory without writing them back. */
export function fillStorage(obj) {
  for (const [key, value] of Object.entries(obj ?? {})) {
    if (value === null || value === undefined) continue;
    mem.set(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
}

/**
 * Install the function that persists a key: fn(key, value), value null when removed.
 * Pass null to uninstall. Writes queued for the previous writer are sent to it first.
 */
export function setStorageWriter(fn) {
  flushStorage();
  writer = typeof fn === 'function' ? fn : null;
}

/** Write every queued value now (on beforeunload / window close). */
export function flushStorage() {
  const keys = [...pending.keys()];
  for (const key of keys) clearTimeout(pending.get(key));
  pending.clear();
  for (const key of keys) write(key);
}

/** A standalone in-memory adapter with the same shape (tests, or a second store). */
export function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => void map.set(key, String(value)),
    removeItem: (key) => void map.delete(key),
  };
}
