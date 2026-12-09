// Occupancy grid in route coordinates (s along the line, lat across it), so
// scenery placed later never overlaps scenery placed earlier. Pure JS (no
// Three.js) — unit-tested in occupancy.test.js.
//
// Each cell remembers the highest "level" marked on it: e.g. 1 = soft (a
// field: a tree may stand in it, a house may not), 2 = solid (a building).
// Levels are small whole numbers (1…255).
//
// Cells live in 64 × 64 tiles (one byte a cell), created when first marked:
// a rich route marks millions of cells, which a Map of single cells made slow.

const TB = 6; // tile = 2^TB cells a side
const TM = (1 << TB) - 1;
const NONE = new Uint8Array(0); // stands for "no tile here" in the tile cache

export class Occupancy {
  constructor(cell = 2) {
    this.cell = cell;
    this.tiles = new Map(); // tile key → Uint8Array(64 × 64) of levels
  }
  _range(s, lat, w, d, pad) {
    const c = this.cell;
    return [Math.floor((s - w / 2 - pad) / c), Math.floor((s + w / 2 + pad) / c), Math.floor((lat - d / 2 - pad) / c), Math.floor((lat + d / 2 + pad) / c)];
  }
  _tile(ti, tj, create) {
    const key = ti * 100003 + tj;
    let t = this.tiles.get(key);
    if (!t && create) this.tiles.set(key, (t = new Uint8Array(1 << (2 * TB))));
    return t;
  }
  /** Mark a w (along s) × d (across) rectangle centred on (s, lat). */
  mark(s, lat, w, d, level = 2, pad = 0) {
    const [i0, i1, j0, j1] = this._range(s, lat, w, d, pad);
    for (let i = i0; i <= i1; i++) {
      const ti = i >> TB, row = (i & TM) << TB;
      for (let j = j0; j <= j1; ) {
        const tj = j >> TB;
        const t = this._tile(ti, tj, true);
        const end = Math.min(j1, (tj << TB) + TM); // last cell of this tile in the row
        for (; j <= end; j++) {
          const k = row | (j & TM);
          if (t[k] < level) t[k] = level;
        }
      }
    }
  }
  /** True if no cell of the rectangle (grown by pad) is marked at `level` or above. */
  free(s, lat, w, d, pad = 0, level = 1) {
    const [i0, i1, j0, j1] = this._range(s, lat, w, d, pad);
    for (let i = i0; i <= i1; i++) {
      const ti = i >> TB, row = (i & TM) << TB;
      for (let j = j0; j <= j1; ) {
        const tj = j >> TB;
        const t = this._tile(ti, tj, false) ?? NONE;
        const end = Math.min(j1, (tj << TB) + TM);
        if (t === NONE) {
          if (level <= 0) return false; // an unmarked cell is level 0
          j = end + 1;
          continue;
        }
        for (; j <= end; j++) if (t[row | (j & TM)] >= level) return false;
      }
    }
    return true;
  }
  /** Level marked at a single point (0 if nothing). */
  at(s, lat) {
    const i = Math.floor(s / this.cell), j = Math.floor(lat / this.cell);
    const t = this._tile(i >> TB, j >> TB, false);
    return t ? t[((i & TM) << TB) | (j & TM)] : 0;
  }
}
