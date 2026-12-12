// Per-cell random streams for the scenery generators (plan 1C).
// A stream depends only on (routeId, layer, cellIndex), so any cell can be
// generated alone, in any order, and gives the same bytes every time.
// Pure: imports nothing.

/** FNV-1a over the UTF-16 code units of `text`, then an xmur3-style avalanche. */
function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Seed (uint32) for one stream: the route, a layer name ('scenery', 'rich',
 * 'road' …) and a cell index (negative cells are fine).
 */
export function hashSeed(routeId, layer, cellIndex) {
  let h = fnv1a(`${routeId}|${layer}|${cellIndex}`);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** mulberry32: a uniform random function in [0, 1) from a uint32 seed. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
