import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashSeed, seededRandom } from './cellSeed.js';
import { generateSceneryCell, generateScenery, sceneryObjects, SCENERY_CELL_M } from './sceneryGen.js';

// A straight, flat, dry line 6 km long, with two villages and no stations/road.
const route = {
  length: 6000,
  sample(s, out) {
    out.x = s;
    out.z = 0;
    out.y = 0;
    out.heading = 0;
    out.lx = 0;
    out.lz = 1;
    return out;
  },
  heightAt: () => 0,
};
const terrain = {
  row: (s) => s,
  underwaterAt: () => false,
  underwater: () => false,
  surfaceAt: () => 0,
  groundY: () => 0,
};
const routeDef = {
  id: 'test-straight',
  scenery: { biome: 'plains', villages: [1500, 4200] },
  stations: [],
  road: null,
  levelCrossings: [],
  tunnels: [],
  bridges: [],
};
const params = { routeDef, route, terrain, quality: { sceneryDensity: 1 }, settings: {}, branchLines: [] };

const TYPES = ['roundTrees', 'tallTrees', 'palms', 'fields', 'ponds', 'buildings', 'tanks', 'kmPosts', 'rocks'];

function bytesOf(cell) {
  const parts = [];
  for (const type of TYPES) {
    const b = cell[type];
    for (const key of ['x', 'y', 'z', 'yaw', 'sx', 'sy', 'sz', 'r', 's', 'lat']) parts.push(Buffer.from(b[key].buffer));
    parts.push(Buffer.from(b.col.buffer));
    for (const k of Object.keys(b.extra)) parts.push(Buffer.from(b.extra[k].buffer));
  }
  return Buffer.concat(parts);
}

test('hashSeed is stable and separates routes, layers and cells', () => {
  assert.equal(hashSeed('a', 'scenery', 3), hashSeed('a', 'scenery', 3));
  assert.notEqual(hashSeed('a', 'scenery', 3), hashSeed('a', 'scenery', 4));
  assert.notEqual(hashSeed('a', 'scenery', 3), hashSeed('a', 'rich', 3));
  assert.notEqual(hashSeed('a', 'scenery', 3), hashSeed('b', 'scenery', 3));
  assert.ok(hashSeed('a', 'scenery', -2) >= 0);
});

test('seededRandom repeats its sequence and stays in [0, 1)', () => {
  const r1 = seededRandom(hashSeed('x', 'y', 0));
  const r2 = seededRandom(hashSeed('x', 'y', 0));
  for (let i = 0; i < 100; i++) {
    const v = r1();
    assert.equal(v, r2());
    assert.ok(v >= 0 && v < 1);
  }
});

test('a cell gives the same bytes in any order', () => {
  const alone = bytesOf(generateSceneryCell(params, 2));
  generateSceneryCell(params, 0);
  generateSceneryCell(params, 5);
  generateSceneryCell(params, -1);
  const later = bytesOf(generateSceneryCell(params, 2));
  assert.ok(alone.equals(later));
  assert.ok(alone.length > 0);
});

test('items keep inside their own cell (no overlap across cell borders)', () => {
  const cells = Math.floor(route.length / SCENERY_CELL_M);
  // extents used by the generator: trees 4 m, rocks/buildings/fields by their own size
  for (let c = -1; c <= cells; c++) {
    const cell = generateSceneryCell(params, c);
    const cs = c * SCENERY_CELL_M;
    const ce = cs + SCENERY_CELL_M;
    const check = (type, extOf) => {
      const b = cell[type];
      for (let i = 0; i < b.n; i++) {
        const ext = extOf(i, b);
        assert.ok(b.s[i] - ext >= cs - 1e-3, `${type} ${i} starts before cell ${c}`);
        assert.ok(b.s[i] + ext <= ce + 1e-3, `${type} ${i} ends after cell ${c}`);
      }
    };
    check('roundTrees', () => 4);
    check('tallTrees', () => 4);
    check('palms', () => 4);
    check('fields', (i, b) => b.sx[i] / 2);
    check('ponds', (i, b) => b.sx[i]);
    check('buildings', (i, b) => Math.hypot(b.sx[i], b.sz[i]) / 2);
    check('rocks', (i, b) => Math.hypot(b.sx[i], b.sz[i]) / 2);
  }
});

test('sceneryDensity thins the output and kilometre posts stay', () => {
  const full = generateSceneryCell(params, 3);
  const thin = generateSceneryCell({ ...params, quality: { sceneryDensity: 0.3 } }, 3);
  const count = (c) => TYPES.reduce((n, t) => n + c[t].n, 0);
  assert.ok(count(thin) < count(full));
  assert.equal(thin.kmPosts.n, full.kmPosts.n);
});

test('the merged output lists every kilometre post and links tanks to buildings', () => {
  const gen = generateScenery(params);
  assert.equal(gen.kmPosts.n, 5); // 1 … 5 km on a 6 km line
  const objs = sceneryObjects(gen);
  assert.equal(objs.buildings.length, gen.buildings.n);
  for (const t of objs.tanks) assert.ok(objs.buildings.includes(t.building));
  assert.ok(objs.roundTrees.every((t) => typeof t.color === 'string'));
});
