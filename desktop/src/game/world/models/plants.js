// Trees and plants of the Indian countryside, low-poly and original:
// peepal, banyan (with aerial roots), mango, neem, areca and palmyra palms,
// banana, bamboo, thorny scrub (babool / prosopis), bushes and grass tufts.
// Built into a Kit at the current frame (origin on the ground). `sc` scales
// the whole plant; foliage uses the LEAVES tile tinted by its colour.
import * as THREE from 'three';
import { seededRandom } from '../cellSeed.js';
import { TILE } from '../sceneryTiles.js';

const leafOpts = (extra = null) => (extra ? { tile: TILE.LEAVES, uvScale: 2, ...extra } : { tile: TILE.LEAVES, uvScale: 2 });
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
export function peepal(kb, rand, sc = 1) {
  const h = 7 * sc;
  trunk(kb, 0, 0, 0.3, h * 0.6, 0.2, 0.55 * sc, 0.35 * sc, '#8a7d6b');
  kb.rod(0.3, h * 0.55, 0.2, -1.8 * sc, h * 0.8, 0.6, 0.35 * sc, '#8a7d6b');
  kb.rod(0.3, h * 0.55, 0.2, 2.2 * sc, h * 0.85, -0.5, 0.35 * sc, '#8a7d6b');
  crown(kb, rand, 6, 0, h, 0, 6.5 * sc, 4.5 * sc, ['#6f9a3c', '#7aa647', '#628f35', '#86b052']);
}

/** Banyan: very wide dark crown, several trunks, aerial roots dropping to the ground. */
export function banyan(kb, rand, sc = 1) {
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
export function mango(kb, rand, sc = 1) {
  const h = 4.5 * sc;
  trunk(kb, 0, 0, 0.1, h * 0.7, 0, 0.35 * sc, 0.25 * sc, '#5b4633');
  crown(kb, rand, 5, 0, h + 1.2 * sc, 0, 4.6 * sc, 4.4 * sc, ['#2f5a24', '#36632a', '#2a5220', '#3c6a2e'], 0.12);
}

/** Neem: a lighter, feathery crown made of many small clumps. */
export function neem(kb, rand, sc = 1) {
  const h = 6 * sc;
  trunk(kb, 0, 0, -0.2, h * 0.7, 0.1, 0.3 * sc, 0.2 * sc, '#4f4034');
  for (let k = 0; k < 9; k++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * 3.2 * sc;
    kb.shape('ico', Math.cos(a) * d, h + (rand() - 0.2) * 2.2 * sc, Math.sin(a) * d, 1.7 * sc, 1.3 * sc, 1.7 * sc, shade(rand, ['#5d8a35', '#6c983f', '#557f30', '#7aa249']), leafOpts({ jitter: 0.25, yaw: rand() * 6 }));
  }
}

/** Areca nut palm: very slender, straight, a small tuft of fronds. */
export function areca(kb, rand, sc = 1) {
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
export function scrub(kb, rand, sc = 1) {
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

export const PLANTS = { peepal, banyan, mango, neem, areca, palmyra, banana, bamboo, scrub, bush, grass };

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
