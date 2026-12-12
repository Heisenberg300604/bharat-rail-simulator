// Terrain mesh generation: typed-array cells for the rendered ground.
// Pure JS: no React, no state/ imports, no three.js. The grid (rows × lateral
// columns, heights and world positions) is built by world/terrain.js as
// `terrain.grid`; this module only turns grid rows into cells. A cell is
// CELL_ROWS grid rows, and its output depends only on the grid, so cells can be
// generated alone, in any order, with identical bytes.
//
// Winding: each quad is split into (A,B,C) and (B,D,C) with the normal pointing
// up (counter-clockwise seen from above; see CLAUDE.md §5).

export const CELL_ROWS = 40;
const UV_SCALE = 24; // metres per texture repeat
const FAR_PLANE_EXTRA = 9000; // the far plane extends this far beyond the corridor (m)
const FAR_STRIDE = 7; // bounds are sampled every 7th vertex (as before)

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Same as THREE.Color.lerp on plain [r, g, b] arrays. */
function mix(c, b, t) {
  c[0] += (b[0] - c[0]) * t;
  c[1] += (b[1] - c[1]) * t;
  c[2] += (b[2] - c[2]) * t;
}

/**
 * Grid options for a graphics preset (pass the result to setTerrainGridOptions).
 * terrainRowStep: metres between rows (default 12). Ultra Low and Low (fogFar <= 1000)
 * drop the outermost lateral columns (grid half-width 870 m unless terrainLatLimit is set).
 */
export function terrainGridOptionsFor(quality = {}) {
  const lowTier = (quality.fogFar ?? Infinity) <= 1000;
  return {
    rowStep: quality.terrainRowStep ?? 12,
    latLimit: quality.terrainLatLimit ?? (lowTier ? 870 : undefined),
  };
}

/**
 * Parameters for every terrain generator.
 * routeDef: the route data (tunnels, bridges); route: the built route (unused by the
 * generators, kept so every generator takes the same shape); terrain: the object from
 * world/terrain.js (createTerrain / `terrain`); quality: the active QUALITY_PRESETS
 * entry; settings: the settings object (may be undefined); palette: { grass, dust,
 * cut, rock, sand, bed, far } as [r, g, b] (linear, 0–1).
 */
export function terrainParams({ routeDef, route = null, terrain, quality = {}, settings = undefined, palette }) {
  if (!terrain || !terrain.grid) throw new TypeError('terrainParams: terrain with a grid is required');
  for (const key of ['grass', 'dust', 'cut', 'rock', 'sand', 'bed', 'far']) {
    if (!palette || !palette[key]) throw new TypeError(`terrainParams: palette.${key} missing`);
  }
  const grid = terrain.grid;
  const holeRow = new Uint8Array(grid.nr);
  for (const t of routeDef.tunnels) {
    for (let i = 0; i < grid.nr - 1; i++) {
      const a = grid.rowS[i];
      const b = grid.rowS[i + 1];
      if ((a >= t.from - 0.7 && b <= t.from + 0.01) || (a >= t.to - 0.01 && b <= t.to + 0.7)) holeRow[i] = 1;
    }
  }
  // river beds: only on routes without a sea
  const rivers = terrain.sea ? [] : routeDef.bridges.filter((b) => b.river);
  return {
    routeDef,
    route,
    terrain,
    quality,
    settings,
    palette,
    grid,
    holeRow,
    rivers,
    bore: terrain.bore,
    baseLevel: terrain.baseLevel,
    waterLevel: terrain.waterLevel ?? null,
    corridor: terrain.corridor,
    cellCount: Math.ceil((grid.nr - 1) / CELL_ROWS),
  };
}

/** Normal of grid vertex (i, j) into out[0..2]: the same central differences as before, up-facing. */
function normalAt(G, i, j, out) {
  const nr = G.nr;
  const nc = G.nc;
  const ia = Math.min(nr - 1, i + 1);
  const ib = Math.max(0, i - 1);
  const ja = Math.max(0, j - 1);
  const jb = Math.min(nc - 1, j + 1);
  // a: along the line
  const pa = ia * nc + j;
  const pb = ib * nc + j;
  const ax = G.vertX[pa] - G.vertX[pb];
  const ay = G.vertH[pa] - G.vertH[pb];
  const az = G.vertZ[pa] - G.vertZ[pb];
  // b: towards the left
  const qa = i * nc + ja;
  const qb = i * nc + jb;
  const bx = G.vertX[qa] - G.vertX[qb];
  const by = G.vertH[qa] - G.vertH[qb];
  const bz = G.vertZ[qa] - G.vertZ[qb];
  // n = b × a
  let x = by * az - bz * ay;
  let y = bz * ax - bx * az;
  let z = bx * ay - by * ax;
  const len = Math.sqrt(x * x + y * y + z * z) || 1;
  x /= len;
  y /= len;
  z /= len;
  if (y < 0) {
    x = -x;
    y = -y;
    z = -z;
  }
  if (!Number.isFinite(y)) {
    x = 0;
    y = 1;
    z = 0;
  }
  out[0] = x;
  out[1] = y;
  out[2] = z;
}

/** Base colour of grid vertex (i, k) with normal height ny, written into c. */
function baseColour(P, i, k, ny, c) {
  const G = P.grid;
  const pal = P.palette;
  const h = G.vertH[k];
  const lat = G.vertLat[k];
  const ty = G.rowTy[i];
  const x = G.vertX[k];
  const z = G.vertZ[k];
  const alat = Math.abs(lat);
  const patch = 0.5 + 0.5 * Math.sin(x * 0.0071 + Math.cos(z * 0.0053) * 2.1) * Math.cos(z * 0.0047);
  c[0] = pal.grass[0];
  c[1] = pal.grass[1];
  c[2] = pal.grass[2];
  mix(c, pal.dust, patch * 0.8);
  // bare rock on cutting walls and steep hillsides near the line; grass further out
  const steep = smoothstep(0.86, 0.6, ny) * (1 - smoothstep(250, 450, alat));
  if (steep > 0) mix(c, alat < 40 && Math.abs(h - ty) < 25 ? pal.cut : pal.rock, steep * 0.85);
  const water = P.waterLevel;
  if (water !== null) {
    mix(c, pal.sand, smoothstep(water + 2.2, water + 0.3, h));
    if (h < water - 0.2) {
      c[0] = pal.bed[0];
      c[1] = pal.bed[1];
      c[2] = pal.bed[2];
    }
  }
  if (alat < 5 && Math.abs(h - ty + 0.05) < 0.02) mix(c, pal.dust, 0.5); // trodden cess beside the track
  mix(c, pal.far, smoothstep(900, P.corridor, alat) * 0.8);
}

/**
 * One cell: rows [cellIndex × CELL_ROWS, … + CELL_ROWS] (the last row is shared with the
 * next cell so the strip is closed). Returns typed arrays ready for BufferGeometry:
 * { rowStart, rowEnd, position: Float32Array(n×3), normal: Float32Array(n×3),
 *   color: Float32Array(n×3), uv: Float32Array(n×2), index: Uint32Array (local vertex ids) }.
 */
export function generateTerrainCell(P, cellIndex) {
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= P.cellCount) {
    throw new RangeError(`terrain cell ${cellIndex} out of range (0..${P.cellCount - 1})`);
  }
  const G = P.grid;
  const nr = G.nr;
  const nc = G.nc;
  const r0 = cellIndex * CELL_ROWS;
  const r1 = Math.min(nr - 1, r0 + CELL_ROWS);
  const count = (r1 - r0 + 1) * nc;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const index = new Uint32Array((r1 - r0) * (nc - 1) * 6);
  const nrm = [0, 0, 0];
  const c = [0, 0, 0];

  for (let i = r0; i <= r1; i++) {
    for (let j = 0; j < nc; j++) {
      const k = i * nc + j;
      const o = (i - r0) * nc + j;
      const x = G.vertX[k];
      const z = G.vertZ[k];
      position[o * 3] = x;
      position[o * 3 + 1] = G.vertH[k];
      position[o * 3 + 2] = z;
      uv[o * 2] = x / UV_SCALE;
      uv[o * 2 + 1] = z / UV_SCALE;
      normalAt(G, i, j, nrm);
      normal[o * 3] = nrm[0];
      normal[o * 3 + 1] = nrm[1];
      normal[o * 3 + 2] = nrm[2];
      baseColour(P, i, k, nrm[1], c);
      color[o * 3] = c[0];
      color[o * 3 + 1] = c[1];
      color[o * 3 + 2] = c[2];
    }
  }

  // river beds (applied after the base colour, in bridge order, as before)
  for (const br of P.rivers) {
    const level = br.river.level;
    for (let i = r0; i <= r1; i++) {
      const s = G.rowS[i];
      if (s < br.from - 120 || s > br.to + 120) continue;
      for (let j = 0; j < nc; j++) {
        const o = (i - r0) * nc + j;
        const h = G.vertH[i * nc + j];
        const t = smoothstep(level + 2.5, level + 0.4, h);
        if (t > 0) {
          c[0] = color[o * 3];
          c[1] = color[o * 3 + 1];
          c[2] = color[o * 3 + 2];
          mix(c, h < level - 0.3 ? P.palette.bed : P.palette.sand, t);
          color[o * 3] = c[0];
          color[o * 3 + 1] = c[1];
          color[o * 3 + 2] = c[2];
        }
      }
    }
  }

  // triangles; the bore's cells are left open at tunnel portals
  const { c: bc, hw } = P.bore;
  let used = 0;
  for (let i = r0; i < r1; i++) {
    const hole = P.holeRow[i];
    for (let j = 0; j < nc - 1; j++) {
      if (hole && G.cols[j] <= bc + hw + 0.01 && G.cols[j + 1] >= bc - hw - 0.01) continue;
      const A = (i - r0) * nc + j;
      const B = A + 1;
      const C = A + nc;
      const D = C + 1;
      index[used++] = A;
      index[used++] = B;
      index[used++] = C;
      index[used++] = B;
      index[used++] = D;
      index[used++] = C; // counter-clockwise seen from above: faces point up
    }
  }
  return { rowStart: r0, rowEnd: r1, position, normal, color, uv, index: index.subarray(0, used) };
}

/** All cells in order (sync helper; the same bytes as generating each cell alone). */
export function generateTerrainCells(P) {
  const out = [];
  for (let c = 0; c < P.cellCount; c++) out.push(generateTerrainCell(P, c));
  return out;
}

/**
 * The far plane under and around the corridor, as a 2-triangle quad (the same
 * geometry as PlaneGeometry(size, size, 1, 1) rotated flat, with its vertices in the same order).
 * Returns { position, normal, uv, index, bounds: { minX, maxX, minZ, maxZ, size } }.
 */
export function generateFarPlane(P) {
  const G = P.grid;
  const n = G.nr * G.nc;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let k = 0; k < n; k += FAR_STRIDE) {
    minX = Math.min(minX, G.vertX[k]);
    maxX = Math.max(maxX, G.vertX[k]);
    minZ = Math.min(minZ, G.vertZ[k]);
    maxZ = Math.max(maxZ, G.vertZ[k]);
  }
  const size = Math.max(maxX - minX, maxZ - minZ) + FAR_PLANE_EXTRA;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const y = P.baseLevel - 0.25;
  const h = size / 2;
  return {
    position: new Float32Array([cx - h, y, cz - h, cx + h, y, cz - h, cx - h, y, cz + h, cx + h, y, cz + h]),
    normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uv: new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]),
    index: new Uint32Array([0, 2, 1, 2, 3, 1]),
    bounds: { minX, maxX, minZ, maxZ, size },
  };
}
