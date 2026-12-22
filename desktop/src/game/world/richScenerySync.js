// Compatibility whole-route rich scenery builder (wrapping raw worker buffers into THREE.BufferGeometry).
import { kitGeometryFromRaw } from './kit.js';
import { prepareRichScenery, generateRichSceneryCell } from './richScenery.js';

function rawKitHandle(raw) {
  const geometry = kitGeometryFromRaw(raw);
  return { geometry, build: () => geometry };
}

/**
 * Build the rich scenery for a whole route.
 * Returns { far: Map<cell, { build }>, near: Map<cell, { build }>, removed: Set<classic item>, people: [] }.
 */
export function buildRichScenery({ routeDef, route, terrain, branchLines = [], classic = null, density = 1, lines = [], extraLines = [] }) {
  const ctx = prepareRichScenery({ routeDef, route, terrain, branchLines, classic, density, lines, extraLines });
  const far = new Map();
  const near = new Map();
  const removed = new Set();
  const people = [];
  for (let c = ctx.minCell; c <= ctx.maxCell; c++) {
    const cell = generateRichSceneryCell(ctx, c);
    if (cell.far) far.set(c, rawKitHandle(cell.far));
    if (cell.near) near.set(c, rawKitHandle(cell.near));
    if (cell.people.length) people.push(...cell.people);
    const bucket = ctx.classicByCell?.get(c);
    if (bucket) {
      for (const type of ['buildings', 'tanks', 'roundTrees', 'tallTrees', 'palms']) {
        for (const idx of cell.removed[type]) removed.add(bucket[type][idx]);
      }
    }
  }
  return { far, near, removed, people };
}
