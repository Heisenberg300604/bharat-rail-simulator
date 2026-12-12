// Terrain grid + cell generation: groundY matches the rendered triangles, winding faces up,
// per-cell output does not depend on generation order, and the grid options behave.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ROUTE_DEFS } from '../routes/index.js';
import { buildRoute } from '../routes/buildRoute.js';
import { setActiveRoute } from '../routes/activeRoute.js';
import { createTerrain } from './terrain.js';
import { terrainParams, generateTerrainCell, generateTerrainCells, generateFarPlane, terrainGridOptionsFor } from './terrainGen.js';

const PAL = {
  grass: [0.18, 0.36, 0.14],
  dust: [0.55, 0.45, 0.3],
  cut: [0.45, 0.4, 0.34],
  rock: [0.38, 0.36, 0.34],
  sand: [0.8, 0.74, 0.58],
  bed: [0.3, 0.29, 0.24],
  far: [0.45, 0.45, 0.4],
};

function lcg(seed) {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

function routeSetup(rowStep, latLimit) {
  const r = buildRoute(ROUTE_DEFS[0]);
  setActiveRoute(r.id);
  const T = createTerrain(r, { rowStep, latLimit });
  const P = terrainParams({ routeDef: r, route: r, terrain: T, quality: { terrainRowStep: rowStep }, palette: PAL });
  return { r, T, P };
}

/** Height of the rendered (world-space) triangle that covers (x, z), or null. Holes are not in the mesh. */
function triangleHeight(cells, x, z) {
  for (const c of cells) {
    const P = c.position;
    const I = c.index;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3;
      const b = I[t + 1] * 3;
      const d = I[t + 2] * 3;
      const x1 = P[a];
      const z1 = P[a + 2];
      const h1 = P[a + 1];
      const x2 = P[b];
      const z2 = P[b + 2];
      const h2 = P[b + 1];
      const x3 = P[d];
      const z3 = P[d + 2];
      const h3 = P[d + 1];
      const det = (z2 - z3) * (x1 - x3) + (x3 - x2) * (z1 - z3);
      if (Math.abs(det) < 1e-9) continue;
      const l1 = ((z2 - z3) * (x - x3) + (x3 - x2) * (z - z3)) / det;
      const l2 = ((z3 - z1) * (x - x3) + (x1 - x3) * (z - z3)) / det;
      const l3 = 1 - l1 - l2;
      if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return l1 * h1 + l2 * h2 + l3 * h3;
    }
  }
  return null;
}

for (const step of [8, 12, 24]) {
  test(`groundY equals the rendered triangle surface at random points (rowStep ${step})`, () => {
    const { r, T, P } = routeSetup(step, undefined);
    const cells = generateTerrainCells(P);
    const rnd = lcg(1000 + step);
    const L = r.geometry.length;
    let checked = 0;
    while (checked < 25) {
      const s = 150 + rnd() * (L - 300);
      if (r.tunnels.some((tn) => s > tn.from - 30 && s < tn.to + 30)) continue;
      const lat = (rnd() * 2 - 1) * 260;
      const lim = Math.min(T.corridorLimit(s, lat >= 0 ? 1 : -1), T.latLimit);
      const l = Math.max(-lim, Math.min(lim, lat));
      const p = T.extSample(s, {});
      const hit = triangleHeight(cells, p.x + p.lx * l, p.z + p.lz * l);
      assert.notEqual(hit, null, `no rendered triangle under s=${s.toFixed(1)} lat=${lat.toFixed(1)}`);
      const h = T.groundY(s, lat);
      assert.ok(Math.abs(h - hit) < 0.02, `s=${s.toFixed(1)} lat=${lat.toFixed(1)}: groundY ${h} vs rendered ${hit}`);
      checked++;
    }
  });
}

test('terrain triangles face up (counter-clockwise seen from above), far plane too', () => {
  const { P } = routeSetup(12, undefined);
  let bad = 0;
  let total = 0;
  for (const c of generateTerrainCells(P)) {
    const Pos = c.position;
    const I = c.index;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3;
      const b = I[t + 1] * 3;
      const d = I[t + 2] * 3;
      // u = B - A, v = C - A; the normal's y is u.z * v.x - u.x * v.z
      const ux = Pos[b] - Pos[a];
      const uz = Pos[b + 2] - Pos[a + 2];
      const vx = Pos[d] - Pos[a];
      const vz = Pos[d + 2] - Pos[a + 2];
      const ny = uz * vx - ux * vz;
      if (Math.abs(ny) < 1e-6) continue; // degenerate
      total++;
      if (ny <= 0) bad++;
    }
  }
  assert.equal(bad, 0, `${bad} of ${total} terrain triangles face down`);
  const far = generateFarPlane(P);
  const [a, b, d] = [far.index[0] * 3, far.index[1] * 3, far.index[2] * 3];
  const ny = (far.position[d + 2] - far.position[a + 2]) * (far.position[b] - far.position[a]) - (far.position[b + 2] - far.position[a + 2]) * (far.position[d] - far.position[a]);
  assert.ok(ny > 0, 'far plane faces down');
});

test('a cell is identical whatever the generation order', () => {
  const { P } = routeSetup(12, undefined);
  const n = P.cellCount;
  const forward = [];
  for (let c = 0; c < n; c++) forward.push(generateTerrainCell(P, c));
  for (let c = n - 1; c >= 0; c--) {
    const again = generateTerrainCell(P, c);
    for (const key of ['position', 'normal', 'color', 'uv', 'index']) {
      assert.deepEqual(Array.from(again[key]), Array.from(forward[c][key]), `cell ${c} ${key} differs`);
    }
  }
});

test('platform and level-crossing boundaries are exact grid rows; latLimit drops the outer columns', () => {
  const { r, T } = routeSetup(24, 870);
  const G = T.grid;
  const has = (v) => G.rowS.some((x) => Math.abs(x - v) < 0.25);
  for (const st of r.stations) {
    assert.ok(has(st.platformStart), `no row at platform start ${st.platformStart}`);
    assert.ok(has(st.platformEnd), `no row at platform end ${st.platformEnd}`);
  }
  for (const lc of r.levelCrossings) assert.ok(has(lc.s), `no row at level crossing ${lc.s}`);
  let maxLat = 0;
  for (const v of G.vertLat) maxLat = Math.max(maxLat, Math.abs(v));
  assert.ok(maxLat <= 870 + 1e-9, `lateral extent ${maxLat} beyond latLimit`);
  assert.equal(G.rowStep, 24);
});

test('terrainGridOptionsFor: row step from the preset; low tiers cut the outer columns', () => {
  assert.deepEqual(terrainGridOptionsFor({ terrainRowStep: 24, fogFar: 750 }), { rowStep: 24, latLimit: 870 });
  assert.deepEqual(terrainGridOptionsFor({ terrainRowStep: 12, fogFar: 1500 }), { rowStep: 12, latLimit: undefined });
  assert.equal(terrainGridOptionsFor({}).rowStep, 12);
});
