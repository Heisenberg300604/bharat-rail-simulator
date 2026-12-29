// Trees and plants of the Indian countryside, low-poly and original:
// peepal, banyan (with aerial roots), mango, neem, areca and palmyra palms,
// banana, bamboo, thorny scrub (babool / prosopis), bushes and grass tufts.
// Built into a Kit at the current frame (origin on the ground). `sc` scales
// the whole plant; foliage uses the LEAVES tile tinted by its colour.
import * as THREE from 'three';
import { seededRandom } from '../cellSeed.js';
import { TILE } from '../sceneryTiles.js';

const leafOpts = (extra = null) => (extra ? { tile: TILE.LEAVES, uvScale: 2, ...extra } : { tile: TILE.LEAVES, uvScale: 2 });
const LEAF = { tile: TILE.LEAVES, uvScale: 2 };
const shade = (rand, cols) => cols[Math.floor(rand() * cols.length)];

function trunk(kb, x0, z0, x1, y1, z1, r0, r1, color = '#6a5440') {
  // a slightly bent trunk: two tapering segments
  const mx = (x0 + x1) / 2 + 0.2, mz = (z0 + z1) / 2, my = y1 * 0.5;
  kb.rod(x0, 0, z0, mx, my, mz, r0 * 2, color);
  kb.rod(mx, my - 0.1, mz, x1, y1, z1, (r0 + r1), color);
}

function crown(kb, rand, n, cx, cy, cz, rx, ry, cols, jitter = 0.18) {
  for (let k = 0; k < n; k++) {
    const a = rand() * Math.PI * 2;
    const d = k === 0 ? 0 : 0.35 + rand() * 0.45;
    const s = k === 0 ? 1 : 0.55 + rand() * 0.35;
    kb.shape('ico', cx + Math.cos(a) * rx * d, cy + (rand() - 0.3) * ry * 0.5, cz + Math.sin(a) * rx * d, rx * 0.62 * s, ry * 0.62 * s, rx * 0.62 * s, shade(rand, cols), leafOpts({ jitter, yaw: rand() * 6 }));
  }
}

/** Peepal (sacred fig): a broad, airy, light-green crown on a thick pale trunk. */
function peepalV1(kb, rand, sc = 1) {
  const h = 7 * sc;
  trunk(kb, 0, 0, 0.3, h * 0.6, 0.2, 0.55 * sc, 0.35 * sc, '#8a7d6b');
  kb.rod(0.3, h * 0.55, 0.2, -1.8 * sc, h * 0.8, 0.6, 0.35 * sc, '#8a7d6b');
  kb.rod(0.3, h * 0.55, 0.2, 2.2 * sc, h * 0.85, -0.5, 0.35 * sc, '#8a7d6b');
  crown(kb, rand, 6, 0, h, 0, 6.5 * sc, 4.5 * sc, ['#6f9a3c', '#7aa647', '#628f35', '#86b052']);
}

/** Banyan: very wide dark crown, several trunks, aerial roots dropping to the ground. */
function banyanV1(kb, rand, sc = 1) {
  const h = 8 * sc;
  for (let k = 0; k < 3; k++) trunk(kb, (k - 1) * 1.4 * sc, (rand() - 0.5) * 1.2, (k - 1) * 2.4 * sc, h * 0.7, (rand() - 0.5) * 2, 0.6 * sc, 0.4 * sc, '#7d7061');
  const R = 10 * sc;
  crown(kb, rand, 8, 0, h + 1, 0, R, 5 * sc, ['#3f6a2a', '#466f2e', '#365e24', '#4d7a33'], 0.15);
  const roots = 10 + Math.floor(rand() * 8);
  for (let k = 0; k < roots; k++) {
    const a = rand() * Math.PI * 2;
    const d = R * (0.3 + rand() * 0.55);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const thick = rand() < 0.3;
    kb.rod(x, thick ? 0 : 1.5 + rand() * 2.5, z, x + (rand() - 0.5) * 0.4, h * 0.85, z, thick ? 0.28 * sc : 0.07, '#8a7a66');
  }
}

/** Mango: dense, dark, rounded dome on a short trunk. */
function mangoV1(kb, rand, sc = 1) {
  const h = 4.5 * sc;
  trunk(kb, 0, 0, 0.1, h * 0.7, 0, 0.35 * sc, 0.25 * sc, '#5b4633');
  crown(kb, rand, 5, 0, h + 1.2 * sc, 0, 4.6 * sc, 4.4 * sc, ['#2f5a24', '#36632a', '#2a5220', '#3c6a2e'], 0.12);
}

/** Neem: a lighter, feathery crown made of many small clumps. */
function neemV1(kb, rand, sc = 1) {
  const h = 6 * sc;
  trunk(kb, 0, 0, -0.2, h * 0.7, 0.1, 0.3 * sc, 0.2 * sc, '#4f4034');
  for (let k = 0; k < 9; k++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * 3.2 * sc;
    kb.shape('ico', Math.cos(a) * d, h + (rand() - 0.2) * 2.2 * sc, Math.sin(a) * d, 1.7 * sc, 1.3 * sc, 1.7 * sc, shade(rand, ['#5d8a35', '#6c983f', '#557f30', '#7aa249']), leafOpts({ jitter: 0.25, yaw: rand() * 6 }));
  }
}

/** Areca nut palm: very slender, straight, a small tuft of fronds. */
function arecaV1(kb, rand, sc = 1) {
  const h = (11 + rand() * 5) * sc;
  const lean = (rand() - 0.5) * 0.6;
  kb.rod(0, 0, 0, lean, h, 0, 0.2, '#9c9484');
  for (let f = 0; f < 7; f++) {
    const a = (f / 7) * Math.PI * 2 + rand();
    kb.sub(lean, h, 0, a, 0, 0, () => kb.obox(1.1, -0.35, 0, 2.4, 0.05, 0.5, 0, 0, -0.5, f % 2 ? '#5f8f33' : '#6c9c3b', { tile: TILE.LEAVES, tw: 2, th: 2 }));
  }
  kb.shape('ico', lean, h - 0.4, 0, 0.35, 0.6, 0.35, '#4f7a2c', leafOpts());
}

/** Palmyra (Borassus) palm: thick straight dark trunk, a ball of stiff fan leaves. */
export function palmyra(kb, rand, sc = 1) {
  const h = (12 + rand() * 6) * sc;
  kb.cyl(0, -0.2, 0, 0.42, 0.3, h, '#3d3530', 6, { tile: TILE.BARK });
  for (let f = 0; f < 18; f++) {
    const a = rand() * Math.PI * 2;
    const tilt = -0.6 + rand() * 1.6;
    kb.sub(0, h + 0.3, 0, a, 0, 0, () =>
      kb.sub(0.2, 0, 0, 0, 0, tilt, () => {
        // a fan: a few wedge triangles
        const col = f % 3 ? '#4f6b3a' : '#5e7a45';
        kb.rod(0, 0, 0, 1.0, 0.1, 0, 0.06, '#4a4a35'); // stalk
        for (let k = 0; k < 6; k++) {
          const t0 = -1.0 + k * 0.34, t1 = t0 + 0.34;
          kb.tri(1, 0, 0, 1 + 2.6 * Math.cos(t0), 0.3, 2.6 * Math.sin(t0), 1 + 2.6 * Math.cos(t1), 0.3, 2.6 * Math.sin(t1), col, TILE.LEAVES, [0, 0, 1, 0.3, 1, 0.7]);
          kb.tri(1, 0, 0, 1 + 2.6 * Math.cos(t1), 0.3, 2.6 * Math.sin(t1), 1 + 2.6 * Math.cos(t0), 0.3, 2.6 * Math.sin(t0), col, TILE.LEAVES, [0, 0, 1, 0.7, 1, 0.3]);
        }
      }),
    );
  }
  kb.shape('ico', 0, h + 0.2, 0, 0.8, 0.7, 0.8, '#3b3a2a', leafOpts());
}

// ---- TR1/TR3 (2026-12-19): realistic crowns and more species ---------------------------------------
// Each tree first runs its old builder on NULL_KIT, which draws nothing but takes exactly the same numbers
// from the shared random stream, so every house, field and tree placed after it stays where it was.
// The new shape then uses its own stream (localRand: seeded by where the tree stands).
const NULL_KIT = new Proxy({}, { get: (_, k) => (k === 'sub' ? (...a) => (a[a.length - 1](), NULL_KIT) : () => NULL_KIT) });

function localRand(kb) {
  const m = kb.frame;
  let h = (Math.round(m[9] * 8) * 73856093) ^ (Math.round(m[11] * 8) * 19349663) ^ (kb.n * 83492791);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A colour lightened (f > 1, towards warm yellow-green, sunlit) or darkened (f < 1, shaded). */
function tone(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v, warm) => Math.max(0, Math.min(255, Math.round(f > 1 ? v * f + warm * (f - 1) * 120 : v * f)));
  return `#${[ch(n >> 16, 0.5), ch((n >> 8) & 255, 0.35), ch(n & 255, 0)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A crown on visible branches: `branches` limbs fork out of the trunk top (x, y, z), each carrying a few
 * clumps; inner and lower clumps are darker, the top ones lighter, with gaps between them.
 * flat < 1 squashes the crown into an umbrella (babool, gulmohar).
 */
function branchyCrown(kb, r, { x = 0, y, z = 0, R, H, cols, branches, perBranch = 3, limb, bark, flat = 1, jitter = 0.2, flowers = null, size = 1 }) {
  const base = cols[Math.floor(r() * cols.length)];
  // the shaded heart of the crown (fills the middle, so gaps show sky only at the edges)
  kb.shape('ico', x, y + H * 0.35 * flat, z, R * 0.42 * size, H * 0.36 * flat, R * 0.42 * size, tone(base, 0.62), { ...LEAF, jitter, yaw: r() * 6 });
  for (let b = 0; b < branches; b++) {
    const a = ((b + r() * 0.6) / branches) * Math.PI * 2;
    const reach = R * (0.45 + r() * 0.25);
    const ex = x + Math.cos(a) * reach, ez = z + Math.sin(a) * reach, ey = y + H * (0.25 + r() * 0.35) * flat;
    kb.rod(x, y - 0.2, z, ex, ey, ez, limb, bark);
    kb.rod(ex, ey, ez, ex + Math.cos(a + 0.7) * reach * 0.35, ey + H * 0.15 * flat, ez + Math.sin(a + 0.7) * reach * 0.35, limb * 0.55, bark);
    for (let k = 0; k < perBranch; k++) {
      const s = R * (0.24 + r() * 0.14) * size;
      const cx = ex + (r() - 0.5) * R * 0.45, cz = ez + (r() - 0.5) * R * 0.45;
      const cy = ey + (r() - 0.25) * H * 0.35 * flat;
      const up = (cy - y) / (H * flat + 1e-3); // 0 at the fork, ~1 at the top
      kb.shape('ico', cx, cy, cz, s, s * (0.62 + r() * 0.2) * Math.max(flat, 0.75), s, tone(base, 0.78 + up * 0.42), { ...LEAF, jitter, yaw: r() * 6 });
      // flower clusters sit on top of the leaves (gulmohar)
      if (flowers && r() < flowers.share) kb.shape('ico', cx + (r() - 0.5) * s, cy + s * 0.45, cz + (r() - 0.5) * s, s * 0.45, s * 0.3, s * 0.45, flowers.cols[Math.floor(r() * flowers.cols.length)], { ...LEAF, jitter: 0.35, yaw: r() * 6 });
    }
  }
  // two sunlit clumps on top
  for (let k = 0; k < 2; k++) {
    const a = r() * Math.PI * 2, d = R * r() * 0.3;
    kb.shape('ico', x + Math.cos(a) * d, y + H * 0.75 * flat, z + Math.sin(a) * d, R * 0.32, H * 0.22 * flat, R * 0.32, tone(base, 1.22), { ...LEAF, jitter, yaw: r() * 6 });
  }
}

function mainTrunk(kb, r, h, r0, color, lean = 0.4) {
  const tx = (r() - 0.5) * lean, tz = (r() - 0.5) * lean;
  kb.cyl(0, -0.2, 0, r0, r0 * 0.6, h * 0.55, color, 6, { tile: TILE.BARK });
  kb.rod(0, h * 0.5, 0, tx, h, tz, r0 * 1.3, color);
  return [tx, tz];
}

/** Peepal (sacred fig): a broad, airy, light-green crown on a thick pale trunk. */
export function peepal(kb, rand, sc = 1) {
  peepalV1(NULL_KIT, rand, sc);
  const r = localRand(kb);
  const h = 6.2 * sc;
  const [tx, tz] = mainTrunk(kb, r, h, 0.6 * sc, '#8a7d6b');
  branchyCrown(kb, r, { x: tx, y: h, z: tz, R: 6.5 * sc, H: 5.2 * sc, cols: ['#6f9a3c', '#7aa647', '#628f35', '#86b052'], branches: 5, limb: 0.32 * sc, bark: '#8a7d6b', jitter: 0.26 });
}

/** Banyan: very wide dark crown, several trunks, aerial roots dropping to the ground. */
export function banyan(kb, rand, sc = 1) {
  banyanV1(NULL_KIT, rand, sc);
  const r = localRand(kb);
  const h = 7 * sc, R = 10 * sc;
  for (let k = 0; k < 3; k++) kb.cyl((k - 1) * 1.6 * sc, -0.2, (r() - 0.5) * 1.4, 0.65 * sc, 0.45 * sc, h, '#7d7061', 6, { tile: TILE.BARK });
  branchyCrown(kb, r, { y: h, R, H: 5 * sc, cols: ['#3f6a2a', '#466f2e', '#365e24', '#4d7a33'], branches: 8, perBranch: 4, limb: 0.45 * sc, bark: '#7d7061', flat: 0.9, jitter: 0.22, size: 0.85 });
  const roots = 12 + Math.floor(r() * 8);
  for (let k = 0; k < roots; k++) {
    const a = r() * Math.PI * 2, d = R * (0.3 + r() * 0.5);
    const x = Math.cos(a) * d, z = Math.sin(a) * d, thick = r() < 0.15;
    kb.rod(x, thick ? 0 : 1.5 + r() * 2.5, z, x + (r() - 0.5) * 0.4, h + 1.2, z, thick ? 0.24 * sc : 0.06, '#8a7a66');
  }
}

/** Mango: dense, dark, rounded dome on a short trunk. One in five is a gulmohar (flame tree). */
export function mango(kb, rand, sc = 1) {
  mangoV1(NULL_KIT, rand, sc);
  const r = localRand(kb);
  if (r() < 0.2) {
    // gulmohar: a wide umbrella of feathery light-green leaves with scarlet-orange flower clusters
    const h = 4.2 * sc;
    const [tx, tz] = mainTrunk(kb, r, h, 0.32 * sc, '#6b5d4c', 1);
    branchyCrown(kb, r, { x: tx, y: h, z: tz, R: 6 * sc, H: 3.2 * sc, cols: ['#6f9a3c', '#7da84a'], branches: 6, perBranch: 2, limb: 0.2 * sc, bark: '#6b5d4c', flat: 0.7, jitter: 0.3, flowers: { share: 0.7, cols: ['#d8451f', '#c9391c', '#e8642a'] } });
    return;
  }
  const h = 3.4 * sc;
  const [tx, tz] = mainTrunk(kb, r, h, 0.38 * sc, '#5b4633');
  branchyCrown(kb, r, { x: tx, y: h, z: tz, R: 4.8 * sc, H: 4.8 * sc, cols: ['#2f5a24', '#36632a', '#2a5220', '#3c6a2e'], branches: 4, perBranch: 3, limb: 0.26 * sc, bark: '#5b4633', jitter: 0.14 });
}

/** Eucalyptus: tall, straight, pale peeling trunk, a narrow open crown of grey-green leaves high up. */
function eucalyptusTree(kb, r, sc = 1) {
  const h = (13 + r() * 6) * sc;
  kb.cyl(0, -0.2, 0, 0.28 * sc, 0.12 * sc, h, '#d9d2c2', 6, { tile: TILE.BARK });
  // branches leave the trunk at a visible angle and carry their clump; clumps hug the trunk so the crown
  // reads as one narrow tree, not leaves floating round a pole
  for (let k = 0; k < 11; k++) {
    const y = h * (0.55 + k * 0.04 + r() * 0.04), a = r() * Math.PI * 2, d = (0.5 + r() * 1.1) * sc;
    const ex = Math.cos(a) * d, ez = Math.sin(a) * d;
    kb.rod(0, y - 1.4 * sc, 0, ex, y, ez, 0.14 * sc, '#cfc6b3');
    const sz = (0.8 + r() * 0.5) * sc;
    kb.shape('ico', ex * 1.15, y + 0.3 * sc, ez * 1.15, sz, sz * 1.4, sz, tone(['#7d9470', '#88a07a', '#6f8a63'][k % 3], 0.8 + (k / 11) * 0.4), { ...LEAF, jitter: 0.4, yaw: r() * 6 });
  }
  // a leading clump on the top of the trunk
  kb.shape('ico', 0, h + 0.4 * sc, 0, 0.9 * sc, 1.4 * sc, 0.9 * sc, tone('#88a07a', 1.15), { ...LEAF, jitter: 0.4, yaw: r() * 6 });
}

/** Neem: a lighter, feathery crown made of many small clumps. One in three is a eucalyptus. */
export function neem(kb, rand, sc = 1) {
  neemV1(NULL_KIT, rand, sc);
  const r = localRand(kb);
  if (r() < 0.33) return eucalyptusTree(kb, r, sc);
  const h = 5.2 * sc;
  const [tx, tz] = mainTrunk(kb, r, h, 0.3 * sc, '#4f4034');
  branchyCrown(kb, r, { x: tx, y: h, z: tz, R: 3.8 * sc, H: 3.6 * sc, cols: ['#5d8a35', '#6c983f', '#557f30', '#7aa249'], branches: 5, perBranch: 3, limb: 0.18 * sc, bark: '#4f4034', jitter: 0.3 });
}

/** Areca nut palm (slender, small tuft), or half the time a coconut palm (curved trunk, long arching fronds). */
export function areca(kb, rand, sc = 1) {
  const r = localRand(kb);
  if (r() >= 0.5) return arecaV1(kb, rand, sc);
  arecaV1(NULL_KIT, rand, sc);
  const h = (9 + r() * 6) * sc;
  const lean = (0.8 + r() * 1.6) * sc, a = r() * Math.PI * 2;
  const lx = Math.cos(a) * lean, lz = Math.sin(a) * lean;
  // a gently curved, ringed grey trunk in three pieces
  const pts = [[0, 0, 0], [lx * 0.2, h * 0.4, lz * 0.2], [lx * 0.6, h * 0.75, lz * 0.6], [lx, h, lz]];
  for (let i = 0; i < 3; i++) kb.rod(...pts[i], ...pts[i + 1], 0.34 - i * 0.05, '#8d8273');
  for (let f = 0; f < 14; f++) {
    const fa = (f / 14) * Math.PI * 2 + r() * 0.4, droop = 0.45 + r() * 0.8, len = (3.6 + r() * 1.4) * sc;
    kb.sub(lx, h, lz, fa, 0, 0, () => {
      // a frond: rachis in two bends, a flat blade of leaflets along each
      const mx = len * 0.5, my = len * 0.18 - droop * 0.4, ex = len, ey = -droop * len * 0.45;
      kb.rod(0, 0, 0, mx, my, 0, 0.07, '#7a7a45');
      kb.rod(mx, my, 0, ex, ey, 0, 0.05, '#7a7a45');
      const col = f % 3 ? '#4f7a2a' : '#5c8a32';
      kb.tri(0.2, 0, 0, mx, my - 0.15, 1.0, mx, my - 0.15, -1.0, col).tri(0.2, 0, 0, mx, my - 0.15, -1.0, mx, my - 0.15, 1.0, col);
      kb.tri(mx, my - 0.15, 1.0, ex, ey, 0, mx, my - 0.15, -1.0, col).tri(mx, my - 0.15, -1.0, ex, ey, 0, mx, my - 0.15, 1.0, col);
    });
  }
  kb.shape('ico', lx, h - 0.3, lz, 0.45, 0.4, 0.45, '#6b6a3a'); // nuts
}

/** Thorny scrub (babool / prosopis): crooked multi-stemmed, a flat, airy dark-olive umbrella. */
export function scrub(kb, rand, sc = 1) {
  scrubV1(NULL_KIT, rand, sc);
  const r = localRand(kb);
  const h = (2.4 + r() * 1.4) * sc;
  for (let k = 0; k < 3; k++) {
    const a = r() * Math.PI * 2, mx = Math.cos(a) * 0.6 * sc, mz = Math.sin(a) * 0.6 * sc;
    kb.rod(0, 0, 0, mx, h * 0.55, mz, 0.17, '#4a3d30');
    kb.rod(mx, h * 0.55, mz, mx * 1.8, h, mz * 1.8, 0.11, '#4a3d30');
  }
  for (let k = 0; k < 10; k++) {
    const a = r() * Math.PI * 2, d = r() * 1.9 * sc, s = (0.75 + r() * 0.5) * sc;
    kb.shape('ico', Math.cos(a) * d, h + 0.2 + r() * 0.5, Math.sin(a) * d, s, s * 0.6, s, tone(['#56613a', '#4c5833', '#606b40'][k % 3], 0.75 + r() * 0.5), { ...LEAF, jitter: 0.35, yaw: r() * 6 });
  }
}

/** Banana: a short pseudo-stem and broad drooping leaves; usually in clumps. */
export function banana(kb, rand, sc = 1) {
  const h = (2.4 + rand()) * sc;
  kb.cyl(0, -0.1, 0, 0.18, 0.12, h, '#7f9a4c', 6);
  const n = 6 + Math.floor(rand() * 3);
  for (let f = 0; f < n; f++) {
    const a = (f / n) * Math.PI * 2 + rand() * 0.5;
    const torn = rand() < 0.3;
    kb.sub(0, h, 0, a, 0, 0, () => kb.obox(1.0 * sc, -0.1, 0, 2.2 * sc, 0.04, torn ? 0.45 : 0.75, 0, 0, -0.35 - rand() * 0.5, f % 2 ? '#78a83a' : '#8bbb45', { tile: TILE.LEAVES, tw: 2, th: 2 }));
  }
}

/** Bamboo clump: many tall culms leaning outwards with feathery tops. */
export function bamboo(kb, rand, sc = 1) {
  const n = 22 + Math.floor(rand() * 14);
  for (let k = 0; k < n; k++) {
    const a = rand() * Math.PI * 2;
    const r0 = rand() * 1.0;
    const h = (8 + rand() * 6) * sc;
    const lean = 0.8 + rand() * 2.6;
    const x0 = Math.cos(a) * r0, z0 = Math.sin(a) * r0;
    const x1 = Math.cos(a) * (r0 + lean), z1 = Math.sin(a) * (r0 + lean);
    kb.rod(x0, 0, z0, x1, h, z1, 0.09, k % 3 ? '#8fa04e' : '#a3a95a');
    // feathery foliage along the upper third, drooping outwards
    for (let j = 0; j < 3; j++) {
      const t = 0.62 + j * 0.15;
      const ox = x0 + (x1 - x0) * t + Math.cos(a) * 0.6, oz = z0 + (z1 - z0) * t + Math.sin(a) * 0.6;
      kb.shape('ico', ox, h * t, oz, 0.75, 0.45, 0.75, j % 2 ? '#86ad4c' : '#9cbf5c', leafOpts({ jitter: 0.35, yaw: a + j }));
    }
  }
}

/** Thorny scrub (babool / prosopis): crooked multi-stemmed, a flat dark-olive canopy. */
function scrubV1(kb, rand, sc = 1) {
  const h = (2.6 + rand() * 1.4) * sc;
  for (let k = 0; k < 3; k++) {
    const a = rand() * Math.PI * 2;
    kb.rod(0, 0, 0, Math.cos(a) * 1.4 * sc, h, Math.sin(a) * 1.4 * sc, 0.12, '#4a3d30');
  }
  for (let k = 0; k < 4; k++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * 1.8 * sc;
    kb.shape('ico', Math.cos(a) * d, h + 0.2, Math.sin(a) * d, 2.0 * sc, 0.7 * sc, 2.0 * sc, shade(rand, ['#56613a', '#4c5833', '#606b40']), leafOpts({ jitter: 0.25 }));
  }
}

/** Low bush. */
export function bush(kb, rand, sc = 1) {
  const n = 2 + Math.floor(rand() * 2);
  for (let k = 0; k < n; k++) {
    kb.shape('ico', (rand() - 0.5) * 1.4 * sc, 0.6 * sc, (rand() - 0.5) * 1.4 * sc, 0.9 * sc, 0.7 * sc, 0.9 * sc, shade(rand, ['#4f7a2e', '#5c8536', '#6a8f3e', '#47702a']), leafOpts({ jitter: 0.25, yaw: rand() * 6 }));
  }
}

/** Tuft of tall grass (kans / sarkanda) — a cluster of thin blades. */
export function grass(kb, rand, sc = 1, color = '#8a9a52') {
  const n = 5 + Math.floor(rand() * 4);
  for (let k = 0; k < n; k++) {
    const a = rand() * Math.PI * 2;
    const h = (0.7 + rand() * 0.9) * sc;
    const x = Math.cos(a) * 0.35 * h, z = Math.sin(a) * 0.35 * h;
    kb.tri(-0.05, 0, 0, 0.05, 0, 0, x, h, z, color, TILE.LEAVES, [0, 0, 1, 0, 0.5, 1]);
    kb.tri(0.05, 0, 0, -0.05, 0, 0, x, h, z, color, TILE.LEAVES, [1, 0, 0, 0, 0.5, 1]);
  }
}

/**
 * Low verge grass by the track (doob grass and weeds, T2): a short clump of
 * blades in mixed shades from `cols`, leaning outward. ~24 triangles.
 */
export function verge(kb, rand, sc = 1, cols = ['#7d9a45']) {
  const n = 9 + Math.floor(rand() * 7);
  for (let k = 0; k < n; k++) {
    const a = rand() * Math.PI * 2;
    const h = (0.22 + rand() * 0.45) * sc;
    const bx = (rand() - 0.5) * 0.55 * sc, bz = (rand() - 0.5) * 0.55 * sc;
    const x = bx + Math.cos(a) * 0.4 * h, z = bz + Math.sin(a) * 0.4 * h;
    const w = 0.05 * sc;
    const c = shade(rand, cols);
    kb.tri(bx - w, 0, bz, bx + w, 0, bz, x, h, z, c);
    kb.tri(bx + w, 0, bz, bx - w, 0, bz, x, h, z, c);
  }
}

// eucalyptus is used directly by richScenery's last tree pass (its own random stream)
const eucalyptus = (kb, rand, sc = 1) => eucalyptusTree(kb, localRand(kb), sc);

export const PLANTS = { peepal, banyan, mango, neem, areca, palmyra, banana, bamboo, scrub, bush, grass, verge, eucalyptus };

export const PLANT_TILES = Object.freeze({ LEAVES: 28, BARK: 30 });

export const PLANT_BUILDERS = PLANTS;

// ---- Wind sway (preset key `windSway`, Medium+) ----
// Shared clock for every swaying material; Sky (Atmosphere.jsx) writes
// elapsedTime into it once per frame. Cost: one vertex-shader lerp, no draw calls.
export const swayTime = { value: 0 };

/**
 * Makes a plant material bend in the wind: the top of each plant moves most, the
 * base stays planted (weight = (y / height)²). Safely chains any existing
 * `material.onBeforeCompile` and `material.customProgramCacheKey`. When
 * `tileMask != null`, masks vertex sway strictly to `floor(aTile) == tileMask`
 * (abs(floor(aTile + 0.001) - tileMask) < 0.5). Returns the same material.
 */
export function applyWindSway(material, { amp = 0.12, height = 7, tileMask = null } = {}) {
  const hasCompile = Object.prototype.hasOwnProperty.call(material, 'onBeforeCompile');
  const prevCompile = material.onBeforeCompile;
  const hasKey = Object.prototype.hasOwnProperty.call(material, 'customProgramCacheKey');
  const prevKey = material.customProgramCacheKey;
  const swayKey = `windSway:${amp}:${height}:${tileMask ?? 'all'}`;
  material.customProgramCacheKey = () => (hasKey ? `${prevKey.call(material)}|${swayKey}` : swayKey);
  material.onBeforeCompile = (shader, renderer) => {
    if (hasCompile) prevCompile.call(material, shader, renderer);
    shader.uniforms.uSwayTime = swayTime;
    shader.uniforms.uSwayAmp = { value: amp };
    shader.uniforms.uSwayH = { value: height };
    const hasTileMask = tileMask != null;
    if (hasTileMask) shader.uniforms.uSwayTile = { value: tileMask };
    const needAttr = hasTileMask && !/\battribute\s+float\s+aTile\b/.test(shader.vertexShader);
    const decls =
      'uniform float uSwayTime;\nuniform float uSwayAmp;\nuniform float uSwayH;\n' +
      (hasTileMask ? `uniform float uSwayTile;\n${needAttr ? 'attribute float aTile;\n' : ''}` : '');
    // Kit packs (tile + 0.05..0.95) into aTile; floor(aTile + 0.001) extracts the integer tile id.
    const maskExpr = hasTileMask ? ' * (abs(floor(aTile + 0.001) - uSwayTile) < 0.5 ? 1.0 : 0.0)' : '';
    shader.vertexShader =
      decls +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float swayW = clamp(position.y / uSwayH, 0.0, 1.0);
        swayW *= swayW${maskExpr};
        float swayPh = position.x * 0.7 + position.z * 0.9;
        transformed.x += sin(uSwayTime * 1.7 + swayPh) * uSwayAmp * swayW;
        transformed.z += cos(uSwayTime * 1.3 + swayPh * 0.8) * uSwayAmp * 0.6 * swayW;`,
      );
  };
  return material;
}

// ---- Volumetric Cluster Trees & Opaque Grass Clump (Phase 2 & 3) ----

function createVolBuilder() {
  const pos = [];
  const norm = [];
  const uv = [];
  const col = [];
  const tile = [];
  const depth = [];
  const offset = [];
  const idx = [];
  const _c = new THREE.Color();

  const pushVert = (px, py, pz, nx, ny, nz, u, v, r, g, b, t, d, ox, oy) => {
    const i = pos.length / 3;
    pos.push(px, py, pz);
    norm.push(nx, ny, nz);
    uv.push(u, v);
    col.push(r, g, b);
    tile.push(t);
    depth.push(d);
    offset.push(ox, oy);
    return i;
  };

  const addTaperedCylinder = (x0, y0, z0, x1, y1, z1, r0, r1, segs, hexCol, tileId, dVal = 1.0) => {
    _c.set(hexCol);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz) || 1;
    const ax = dx / len;
    const ay = dy / len;
    const az = dz / len;
    // Orthonormal basis perpendicular to axis
    let ux = Math.abs(ay) < 0.9 ? 0 : 1;
    let uy = Math.abs(ay) < 0.9 ? 1 : 0;
    let uz = 0;
    // t = cross(a, u)
    let tx = ay * uz - az * uy;
    let ty = az * ux - ax * uz;
    let tz = ax * uy - ay * ux;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    // b = cross(t, a)
    const bx = ty * az - tz * ay;
    const by = tz * ax - tx * az;
    const bz = tx * ay - ty * ax;

    const base = pos.length / 3;
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      const cs = Math.cos(th);
      const sn = Math.sin(th);
      const nx = tx * cs + bx * sn;
      const ny = ty * cs + by * sn;
      const nz = tz * cs + bz * sn;
      const uCoord = i / segs;
      pushVert(x0 + nx * r0, y0 + ny * r0, z0 + nz * r0, nx, ny, nz, uCoord, 0, _c.r, _c.g, _c.b, tileId, dVal, 0, 0);
      pushVert(x1 + nx * r1, y1 + ny * r1, z1 + nz * r1, nx, ny, nz, uCoord, 1, _c.r, _c.g, _c.b, tileId, dVal, 0, 0);
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
  };

  const addClusterCard = (cx, cy, cz, halfW, halfH, canopyCenter, canopyRadius, hexCol, uvRot, randShade) => {
    _c.set(hexCol);
    const bright = 0.88 + randShade * 0.24;
    const r = Math.min(1, _c.r * bright);
    const g = Math.min(1, _c.g * bright);
    const b = Math.min(1, _c.b * bright);

    // Spherified normal biased slightly upward
    let nx = cx - canopyCenter[0];
    let ny = cy - canopyCenter[1] + 0.35;
    let nz = cz - canopyCenter[2];
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;

    const dist = Math.hypot(cx - canopyCenter[0], cy - canopyCenter[1], cz - canopyCenter[2]);
    const aoDepth = Math.max(0, Math.min(1, dist / Math.max(0.001, canopyRadius)));

    const uvCorners = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    const offs = [
      [-halfW, -halfH],
      [halfW, -halfH],
      [halfW, halfH],
      [-halfW, halfH],
    ];
    const base = pos.length / 3;
    for (let i = 0; i < 4; i++) {
      const [u, v] = uvCorners[(i + uvRot) % 4];
      const [ox, oy] = offs[i];
      // Store cardCenter as vertex position; shader expands along aCardOffset
      pushVert(cx, cy, cz, nx, ny, nz, u, v, r, g, b, TILE.LEAVES, aoDepth, ox, oy);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const addIcosahedronProxy = (cx, cy, cz, rx, ry, rz, hexCol, tileId) => {
    _c.set(hexCol);
    const t = (1 + Math.sqrt(5)) / 2;
    const rawVerts = [
      [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
      [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
      [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
    ];
    const faces = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
    ];
    const base = pos.length / 3;
    for (const [vx, vy, vz] of rawVerts) {
      const l = Math.hypot(vx, vy, vz) || 1;
      const nx = vx / l;
      const ny = vy / l;
      const nz = vz / l;
      pushVert(cx + nx * rx, cy + ny * ry, cz + nz * rz, nx, ny, nz, 0.5, 0.5, _c.r, _c.g, _c.b, tileId, 1.0, 0, 0);
    }
    for (const [a, b, c] of faces) idx.push(base + a, base + b, base + c);
  };

  const addTri = (a, b, c) => idx.push(a, b, c);

  const buildWithProxy = (proxyFn) => {
    const mainCount = idx.length;
    const shadowStart = mainCount;
    proxyFn();
    const shadowCount = idx.length - shadowStart;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('aTile', new THREE.Float32BufferAttribute(tile, 1));
    geo.setAttribute('aCanopyDepth', new THREE.Float32BufferAttribute(depth, 1));
    geo.setAttribute('aCardOffset', new THREE.Float32BufferAttribute(offset, 2));
    geo.setIndex(idx);
    geo.setDrawRange(0, mainCount);
    geo.computeBoundingSphere();
    return { geometry: geo, mainCount, shadowStart, shadowCount };
  };

  return { pushVert, addTri, addTaperedCylinder, addClusterCard, addIcosahedronProxy, buildWithProxy };
}

/**
 * Build volumetric cluster tree geometries (`round`, `tall`, `palm`) with
 * spherified normals, baked interior AO (`aCanopyDepth`), camera-tilted leaf
 * cluster cards (`aCardOffset`), and low-poly shadow proxy draw ranges.
 */
export function buildNearTreeGeometries(seed = 17) {
  const rand = seededRandom(seed);

  // 1. Round tree (Peepal / Mango / Neem style)
  const roundB = createVolBuilder();
  roundB.addTaperedCylinder(0, 0, 0, 0.08, 3.4, 0.04, 0.38, 0.22, 7, '#6c5640', TILE.BARK, 1.0);
  for (const [bx, bz, by] of [[1.2, 0.5, 4.4], [-1.1, -0.6, 4.2], [0.3, 1.0, 4.6]]) {
    roundB.addTaperedCylinder(0.06, 2.8, 0.02, bx, by, bz, 0.16, 0.09, 5, '#6c5640', TILE.BARK, 1.0);
  }
  const roundCols = ['#4d7a32', '#5b8a3b', '#44702c', '#689642', '#3f6828'];
  const roundCenter = [0, 4.7, 0];
  const roundRadius = 2.9;
  for (let k = 0; k < 18; k++) {
    const phi = Math.acos(1 - 2 * ((k + 0.5) / 18));
    const theta = k * 2.39996 + (rand() - 0.5) * 0.5;
    const radFrac = k < 3 ? 0.28 + rand() * 0.2 : 0.48 + rand() * 0.45;
    const cx = roundCenter[0] + Math.sin(phi) * Math.cos(theta) * 2.4 * radFrac;
    const cy = roundCenter[1] + Math.cos(phi) * 1.8 * radFrac;
    const cz = roundCenter[2] + Math.sin(phi) * Math.sin(theta) * 2.4 * radFrac;
    const sz = 1.15 + rand() * 0.55;
    roundB.addClusterCard(cx, cy, cz, sz, sz * 0.88, roundCenter, roundRadius, roundCols[k % roundCols.length], Math.floor(rand() * 4), rand());
  }
  const round = roundB.buildWithProxy(() => {
    roundB.addTaperedCylinder(0, 0, 0, 0.08, 3.4, 0.04, 0.36, 0.22, 4, '#6c5640', TILE.BARK, 1.0);
    roundB.addIcosahedronProxy(0, 4.7, 0, 2.5, 2.0, 2.5, '#4d7a32', TILE.LEAVES);
  });

  // 2. Tall tree (Eucalyptus / Casuarina / Ashoka)
  const tallB = createVolBuilder();
  tallB.addTaperedCylinder(0, 0, 0, 0, 9.0, 0, 0.28, 0.12, 6, '#bfb39e', TILE.BARK, 1.0);
  const tallCols = ['#688847', '#789854', '#5c7a3f', '#83a25e'];
  const tallCenter = [0, 7.6, 0];
  const tallRadius = 3.2;
  for (let k = 0; k < 16; k++) {
    const t = k / 15;
    const cy = 5.0 + t * 5.0 + (rand() - 0.5) * 0.4;
    const tierR = (1.35 - t * 0.85) * (0.55 + rand() * 0.45);
    const ang = k * 2.39996 + rand() * 0.4;
    const cx = Math.cos(ang) * tierR;
    const cz = Math.sin(ang) * tierR;
    const sz = 0.95 + (1 - t) * 0.45;
    tallB.addClusterCard(cx, cy, cz, sz, sz * 1.15, tallCenter, tallRadius, tallCols[k % tallCols.length], Math.floor(rand() * 4), rand());
  }
  const tall = tallB.buildWithProxy(() => {
    tallB.addTaperedCylinder(0, 0, 0, 0, 8.8, 0, 0.26, 0.12, 4, '#bfb39e', TILE.BARK, 1.0);
    tallB.addIcosahedronProxy(0, 7.5, 0, 1.5, 3.0, 1.5, '#688847', TILE.LEAVES);
  });

  // 3. Coconut palm (curved trunk + drooping frond arcs with smooth canopy normals)
  const palmB = createVolBuilder();
  const segs = 6;
  let px = 0;
  let py = 0;
  for (let k = 0; k < segs; k++) {
    const nextY = ((k + 1) * 11) / segs;
    const nextX = 0.14 * (k + 1) * (k + 1);
    palmB.addTaperedCylinder(px, py, 0, nextX, nextY, 0, 0.22 - k * 0.015, 0.20 - k * 0.015, 6, '#8a7a62', TILE.BARK, 1.0);
    px = nextX;
    py = nextY;
  }
  const fronds = 10;
  const _c = new THREE.Color();
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + (rand() - 0.5) * 0.18;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const droop = 0.35 + (f % 3) * 0.16;
    _c.set(f % 2 ? '#4f7f2e' : '#5f8f38');
    // 2-segment drooping frond ribbon with upward-biased smooth normal & aCanopyDepth 0.25 -> 1.0
    const pts = [
      [0.0, 0.0, 0.24, 0.25],
      [1.8, 0.22 - droop * 0.35, 0.28, 0.62],
      [3.6, -0.35 - droop * 1.25, 0.10, 1.0],
    ];
    const base = [];
    for (let s = 0; s < pts.length; s++) {
      const [rDist, dy, halfW, dVal] = pts[s];
      const wx = px + ca * rDist;
      const wy = py + dy;
      const wz = sa * rDist;
      const sx = -sa * halfW;
      const sz = ca * halfW;
      let nx = ca * 0.25;
      let ny = 0.94;
      let nz = sa * 0.25;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      const i0 = palmB.pushVert(wx - sx, wy, wz - sz, nx, ny, nz, 0, s / 2, _c.r, _c.g, _c.b, TILE.LEAVES, dVal, 0, 0);
      const i1 = palmB.pushVert(wx + sx, wy, wz + sz, nx, ny, nz, 1, s / 2, _c.r, _c.g, _c.b, TILE.LEAVES, dVal, 0, 0);
      base.push([i0, i1]);
    }
    for (let s = 0; s < pts.length - 1; s++) {
      const [a0, a1] = base[s];
      const [b0, b1] = base[s + 1];
      palmB.addTri(a0, a1, b1);
      palmB.addTri(a0, b1, b0);
    }
  }
  const palm = palmB.buildWithProxy(() => {
    palmB.addTaperedCylinder(0, 0, 0, px, py, 0, 0.22, 0.14, 4, '#8a7a62', TILE.BARK, 1.0);
    palmB.addIcosahedronProxy(px, py + 0.2, 0, 2.8, 0.9, 2.8, '#4f7f2e', TILE.LEAVES);
  });

  return { round, tall, palm };
}

/**
 * Phase 3.1: Opaque 3D blade clump geometry (`<= 32` triangles, 6 blades × 3 segments)
 * with `aBladeT` in [0, 1] and upward-blended normals for seamless terrain grounding.
 */
export function buildOpaqueGrassClumpGeometry(seed = 29) {
  const rand = seededRandom(seed);
  const pos = [];
  const norm = [];
  const bladeT = [];
  const idx = [];
  const blades = 6;
  const segs = 3;

  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const baseR = 0.04 + rand() * 0.14;
    const leanR = 0.10 + rand() * 0.16;
    const height = 0.42 + rand() * 0.36;
    const halfW0 = 0.036 + rand() * 0.014;
    const ox = ca * baseR;
    const oz = sa * baseR;
    const sx = -sa;
    const sz = ca;

    // Outward-blended upward normal
    let nx = ca * 0.35;
    let ny = 0.85;
    let nz = sa * 0.35;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;

    const ringIdx = [];
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      const w = halfW0 * (1 - t * 0.72);
      const curve = t * t * leanR;
      const cx = ox + ca * curve;
      const cy = t * height;
      const cz = oz + sa * curve;
      const iL = pos.length / 3;
      pos.push(cx - sx * w, cy, cz - sz * w);
      norm.push(nx, ny, nz);
      bladeT.push(t);
      const iR = pos.length / 3;
      pos.push(cx + sx * w, cy, cz + sz * w);
      norm.push(nx, ny, nz);
      bladeT.push(t);
      ringIdx.push([iL, iR]);
    }
    // Sharp tip vertex
    const tipIdx = pos.length / 3;
    pos.push(ox + ca * leanR, height, oz + sa * leanR);
    norm.push(nx, ny, nz);
    bladeT.push(1.0);

    for (let s = 0; s < segs - 1; s++) {
      const [aL, aR] = ringIdx[s];
      const [bL, bR] = ringIdx[s + 1];
      idx.push(aL, aR, bR, aL, bR, bL);
    }
    const [topL, topR] = ringIdx[segs - 1];
    idx.push(topL, topR, tipIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('aBladeT', new THREE.Float32BufferAttribute(bladeT, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * LOD2 foliage billboard impostor (2 crossed vertical quads, 4 triangles total):
 * lets distant forests stay lush on every tier (including ultraLow/low) in 1 draw call.
 */
export function buildTreeImpostorGeometry(height = 8.5, width = 6.2) {
  const hw = width * 0.5;
  const positions = new Float32Array([
    -hw, 0, 0, hw, 0, 0, hw, height, 0, -hw, height, 0,
    0, 0, -hw, 0, 0, hw, 0, height, hw, 0, height, -hw,
  ]);
  const normals = new Float32Array([
    0, 0.45, 0.9, 0, 0.45, 0.9, 0, 0.75, 0.65, 0, 0.75, 0.65,
    0.9, 0.45, 0, 0.9, 0.45, 0, 0.65, 0.75, 0, 0.65, 0.75, 0,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2,
    4, 5, 6, 4, 6, 7, 4, 6, 5, 4, 7, 6,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Option A procedural grass-card clump (4 curved crossed cards × 2 vertical segments =
 * 16 triangles total — 7.5× cheaper than grass.glb's 120 tris). Carries `uv`, `aBladeT`
 * (= uv.y for existing wind sway + slipstream), and upward-blended normals.
 */
export function buildGrassCardClumpGeometry(seed = 29) {
  const rand = seededRandom(seed);
  const pos = [];
  const norm = [];
  const uv = [];
  const bladeT = [];
  const idx = [];
  const cards = 4;

  for (let c = 0; c < cards; c++) {
    const yaw = (c / cards) * Math.PI + (rand() - 0.5) * 0.24;
    const tx = Math.cos(yaw);
    const tz = Math.sin(yaw);
    const px = -tz;
    const pz = tx;
    const width = 0.88 + rand() * 0.34;
    const height = 0.52 + rand() * 0.26;
    const hw = width * 0.5;
    const ox = (rand() - 0.5) * 0.14;
    const oz = (rand() - 0.5) * 0.14;
    const cup = (rand() < 0.5 ? -1 : 1) * (0.06 + rand() * 0.08);
    const lean = (rand() - 0.5) * 0.14;

    const baseV = pos.length / 3;
    const rows = [
      { t: 0.0, scale: 0.86, bend: 0.0 },
      { t: 0.52, scale: 1.0, bend: cup },
      { t: 1.0, scale: 1.12, bend: cup * 1.9 + lean },
    ];
    for (const r of rows) {
      const y = r.t * height;
      const sx = ox + px * r.bend;
      const sz = oz + pz * r.bend;
      const w = hw * r.scale;
      // Left vertex
      pos.push(sx - tx * w, y, sz - tz * w);
      norm.push(px * 0.22, 0.96, pz * 0.22);
      uv.push(0, r.t);
      bladeT.push(r.t);
      // Right vertex
      pos.push(sx + tx * w, y, sz + tz * w);
      norm.push(px * 0.22, 0.96, pz * 0.22);
      uv.push(1, r.t);
      bladeT.push(r.t);
    }

    // 2 quads per card = 4 triangles
    idx.push(baseV + 0, baseV + 1, baseV + 3, baseV + 0, baseV + 3, baseV + 2);
    idx.push(baseV + 2, baseV + 3, baseV + 5, baseV + 2, baseV + 5, baseV + 4);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aBladeT', new THREE.Float32BufferAttribute(bladeT, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
