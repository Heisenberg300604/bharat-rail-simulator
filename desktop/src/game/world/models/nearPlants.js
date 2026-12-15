// Main-thread THREE.BufferGeometry builders for near 3D trees and grass tufts.
import { seededRandom } from '../cellSeed.js';
import { Kit } from '../kit.js';
import { TILE } from '../sceneryTiles.js';
import { PLANTS } from './plants.js';

const leafOpts = (extra = null) => (extra ? { tile: TILE.LEAVES, uvScale: 2, ...extra } : { tile: TILE.LEAVES, uvScale: 2 });
const shade = (rand, cols) => cols[Math.floor(rand() * cols.length)];

/**
 * Build higher-detail 3D tree geometries (`round`, `tall`, `palm`) at the origin
 * using Kit so foliage triangles carry `TILE.LEAVES` (28) and trunks `TILE.BARK` (30).
 * Intended for instanced near-camera trees in Scenery.jsx when quality.nearTrees is on.
 */
export function buildNearTreeGeometries(seed = 17) {
  const rand = seededRandom(seed);

  const roundKit = new Kit(512);
  roundKit.place(0, 0, 0, 0);
  roundKit.cyl(0, 0, 0, 0.36, 0.22, 3.2, '#6c5640', 7, { tile: TILE.BARK });
  for (const [bx, bz, by] of [[1.3, 0.5, 4.3], [-1.2, -0.7, 4.1], [0.2, 1.1, 4.5], [-0.4, -1.0, 4.4]]) {
    roundKit.rod(0, 2.7, 0, bx, by, bz, 0.18, '#6c5640', 5, TILE.BARK);
  }
  const roundCols = ['#4d7a32', '#5b8a3b', '#44702c', '#689642', '#3f6828'];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + rand() * 0.4;
    const r = k < 3 ? 0.5 : 1.3 + rand() * 1.1;
    const y = (k < 3 ? 5.1 : 4.2) + (rand() - 0.3) * 1.1;
    const sx = (k < 3 ? 1.9 : 1.35) + rand() * 0.5;
    roundKit.shape('ico', Math.cos(a) * r, y, Math.sin(a) * r, sx, sx * 0.78, sx, shade(rand, roundCols), leafOpts({ jitter: 0.22, yaw: rand() * 6 }));
  }

  const tallKit = new Kit(384);
  tallKit.place(0, 0, 0, 0);
  tallKit.cyl(0, 0, 0, 0.26, 0.12, 8.8, '#bfb39e', 6, { tile: TILE.BARK });
  const tallCols = ['#688847', '#789854', '#5c7a3f', '#83a25e'];
  for (let tier = 0; tier < 5; tier++) {
    const y = 5.6 + tier * 1.25;
    const rad = 1.65 - tier * 0.2;
    const n = tier === 4 ? 1 : 3;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + tier * 0.9;
      const d = tier === 4 ? 0 : 0.45 * rad;
      tallKit.shape('ico', Math.cos(a) * d, y, Math.sin(a) * d, rad * 0.85, 1.15, rad * 0.85, shade(rand, tallCols), leafOpts({ jitter: 0.2, yaw: a }));
    }
  }

  const palmKit = new Kit(512);
  palmKit.place(0, 0, 0, 0);
  const segs = 6;
  let px = 0;
  for (let k = 0; k < segs; k++) {
    const y0 = (k * 11) / segs;
    const nextX = 0.14 * (k + 1) * (k + 1);
    palmKit.rod(px, y0, 0, nextX, ((k + 1) * 11) / segs, 0, 0.22 - k * 0.014, '#8a7a62', 6, TILE.BARK);
    px = nextX;
  }
  const fronds = 10;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const droop = -0.32 - (f % 3) * 0.14;
    const col = f % 2 ? '#4f7f2e' : '#5f8f38';
    palmKit.sub(px, 11, 0, a, 0, 0, () => {
      palmKit.obox(1.05, 0.05, 0, 2.2, 0.05, 0.55, 0, 0, droop * 0.5, col, { tile: TILE.LEAVES, tw: 2, th: 2 });
      palmKit.obox(2.85, -0.45, 0, 2.0, 0.04, 0.42, 0, 0, droop * 1.4, col, { tile: TILE.LEAVES, tw: 2, th: 2 });
    });
  }
  palmKit.shape('ico', px, 10.65, 0, 0.55, 0.5, 0.55, '#6e5a2e', leafOpts({ jitter: 0.15 }));

  return {
    round: roundKit.build(),
    tall: tallKit.build(),
    palm: palmKit.build(),
  };
}

/**
 * Build a 3D multi-blade grass tuft BufferGeometry (`TILE.LEAVES`, base at y = 0)
 * ready for instanced trackside grass when quality.nearTrees is enabled.
 */
export function buildNearGrassGeometry(seed = 29, color = '#7e9348') {
  const rand = seededRandom(seed);
  const kit = new Kit(128);
  kit.place(0, 0, 0, 0);
  const blades = 10;
  const cols = [color, '#8da154', '#6d833e'];
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + rand() * 0.4;
    const h = 0.55 + rand() * 0.55;
    const r = 0.18 + rand() * 0.25;
    const ox = Math.cos(a) * 0.12;
    const oz = Math.sin(a) * 0.12;
    const tx = ox + Math.cos(a) * r;
    const tz = oz + Math.sin(a) * r;
    const sx = -Math.sin(a) * 0.055;
    const sz = Math.cos(a) * 0.055;
    const c = cols[i % cols.length];
    kit.tri(ox - sx, 0, oz - sz, ox + sx, 0, oz + sz, tx, h, tz, c, TILE.LEAVES, [0, 0, 1, 0, 0.5, 1]);
    kit.tri(ox + sx, 0, oz + sz, ox - sx, 0, oz - sz, tx, h, tz, c, TILE.LEAVES, [1, 0, 0, 0, 0.5, 1]);
  }
  return kit.build();
}

/** Bundle near-camera 3D tree and grass geometries for Scenery.jsx (`quality.nearTrees`). */
export function buildNearTreesData(seed = 17) {
  return {
    ...buildNearTreeGeometries(seed),
    grass: buildNearGrassGeometry(seed + 12),
  };
}

export { PLANTS };
