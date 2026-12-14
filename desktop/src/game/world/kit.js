// Kit: builds a big, static, merged mesh out of thousands of small parts
// (houses, walls, trees, animals…) — one draw call for a whole patch of land.
//
// Why not instancing? Instancing needs one draw call per *kind* of object per
// chunk. The rich scenery has dozens of kinds; merging every part of a chunk
// into one geometry keeps the whole lot at one draw call per chunk.
//
// Every triangle is flat-shaded (its normal comes from its own corners), the
// same low-poly look as the existing trees. Each vertex carries:
//   color — the part's colour (multiplies the atlas texel)
//   uv    — texture repeats (e.g. one window per 4 m × 3 m of wall)
//   aTile — which atlas tile (see sceneryAtlas.js); its fraction is a per-object
//           seed the shader uses to decide which windows are lit at night
import * as THREE from 'three';

const colorCache = new Map();
/** sRGB hex → linear [r, g, b] (what the shader expects for vertex colours). */
function lin(hex) {
  let c = colorCache.get(hex);
  if (!c) {
    const t = new THREE.Color(hex);
    c = [t.r, t.g, t.b];
    colorCache.set(hex, c);
  }
  return c;
}

// Unit shapes as flat triangle lists (non-indexed positions + uvs), built once.
const SHAPES = {};
function shape(key) {
  if (SHAPES[key]) return SHAPES[key];
  let g;
  const [kind, n] = key.split(':');
  const segs = Number(n) || 6;
  if (kind === 'cyl') g = new THREE.CylinderGeometry(1, 1, 1, segs, 1, false); // radius 1, height 1 (centred)
  else if (kind === 'tube') g = new THREE.CylinderGeometry(1, 1, 1, segs, 1, true); // open ended
  else if (kind === 'cone') g = new THREE.ConeGeometry(1, 1, segs, 1, true);
  else if (kind === 'ico') g = new THREE.IcosahedronGeometry(1, segs === 6 ? 0 : segs);
  else if (kind === 'dome') g = new THREE.SphereGeometry(1, segs, Math.max(2, segs >> 1), 0, Math.PI * 2, 0, Math.PI / 2);
  else if (kind === 'sphere') g = new THREE.SphereGeometry(1, segs, Math.max(3, segs >> 1));
  else throw new Error('unknown shape ' + key);
  const ni = g.index ? g.toNonIndexed() : g;
  SHAPES[key] = { pos: ni.attributes.position.array.slice(), uv: ni.attributes.uv.array.slice() };
  g.dispose();
  if (ni !== g) ni.dispose();
  return SHAPES[key];
}

/**
 * A rigid frame: 3×3 rotation (columns = local x, y, z axes) + translation,
 * stored as 12 doubles: m = f[0..8], t = f[9..11]. Frames are written in place
 * (no allocation per part); the arithmetic is the same, term for term, as the
 * array version it replaces, so every vertex comes out bit-identical.
 */
const newFrame = () => new Float64Array(12);
/** f = Ry(yaw) · Rx(pitch) · Rz(roll), translated to (x, y, z). */
function setFrame(f, x, y, z, yaw = 0, pitch = 0, roll = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  // columns of Rx·Rz: X = (cr, cp*sr, sp*sr), Y = (-sr, cp*cr, sp*cr), Z = (0, -sp, cp);
  // then Ry on each column: (x, y, z) → (cy*x + sy*z, y, -sy*x + cy*z)
  const xr1 = cp * sr, xr2 = sp * sr;
  const yr0 = -sr, yr1 = cp * cr, yr2 = sp * cr;
  const zr0 = 0, zr1 = -sp, zr2 = cp;
  f[0] = cy * cr + sy * xr2;
  f[1] = xr1;
  f[2] = -sy * cr + cy * xr2;
  f[3] = cy * yr0 + sy * yr2;
  f[4] = yr1;
  f[5] = -sy * yr0 + cy * yr2;
  f[6] = cy * zr0 + sy * zr2;
  f[7] = zr1;
  f[8] = -sy * zr0 + cy * zr2;
  f[9] = x;
  f[10] = y;
  f[11] = z;
  return f;
}
/** out = P · C (out must not be P or C). */
function composeInto(out, P, C) {
  for (let c = 0; c < 3; c++) {
    const vx = C[c * 3], vy = C[c * 3 + 1], vz = C[c * 3 + 2];
    out[c * 3] = P[0] * vx + P[3] * vy + P[6] * vz;
    out[c * 3 + 1] = P[1] * vx + P[4] * vy + P[7] * vz;
    out[c * 3 + 2] = P[2] * vx + P[5] * vy + P[8] * vz;
  }
  const tx = C[9], ty = C[10], tz = C[11];
  out[9] = P[0] * tx + P[3] * ty + P[6] * tz + P[9];
  out[10] = P[1] * tx + P[4] * ty + P[7] * tz + P[10];
  out[11] = P[2] * tx + P[5] * ty + P[8] * tz + P[11];
  return out;
}
const LOCAL = newFrame(); // scratch: the child frame of sub(), used only before fn() runs
const rep = (len, unit) => (unit ? Math.max(len / unit, 0.0001) : 1);

// Vertex storage grows in chunks (each a multiple of 3 vertices, so a triangle
// never straddles two) instead of doubling and copying one big array; finish()
// copies the chunks once into exact-size arrays.
const CHUNK_MAX = 3 * 21846; // 65 538 vertices (≈3 MB a chunk)

// Vertex storage is 32 bytes: position 3×Float32, normal 4×Int8 (normalised, /127),
// colour 4×Uint8 (normalised, /255, alpha 255), uv 2×Float32, aTile 1×Float32.
const qn = (v) => Math.max(-127, Math.min(127, Math.round(v * 127)));
const qc = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

export class Kit {
  constructor(capacity = 4096) {
    this.n = 0; // vertices (all chunks)
    this.chunks = []; // filled chunks: [pos, nor, col, uvs, til]
    this.idx = []; // triangle indices (global vertex numbers)
    this._W = new Float64Array(12); // scratch: the corners of one triangle or quad, in world space
    this._alloc(Math.max(3, Math.ceil(capacity / 3) * 3));
    this.frames = [setFrame(newFrame(), 0, 0, 0)]; // one per sub() depth, reused
    this.depth = 0;
    this.frame = this.frames[0];
    this.seed = 0.5;
    this.geometry = undefined; // set by finish()
    this.raw = undefined; // set by finishRaw()
    this._hex = null; // last colour string and its linear value
    this._rgb = null;
  }

  _alloc(cap) {
    this.cap = cap; // vertices in the current chunk
    this.k = 0; // vertices used in it
    this.pos = new Float32Array(cap * 3);
    this.nor = new Int8Array(cap * 4);
    this.col = new Uint8Array(cap * 4);
    this.uvs = new Float32Array(cap * 2);
    this.til = new Float32Array(cap);
  }
  _next() {
    if (this.geometry !== undefined || this.raw !== undefined) throw new Error('Kit: parts added after finish()');
    this.chunks.push([this.pos, this.nor, this.col, this.uvs, this.til, this.k]);
    this._alloc(Math.min(this.cap * 2, CHUNK_MAX));
  }

  /** Put the following parts at world (x, y, z) turned by yaw (radians about +Y). */
  place(x, y, z, yaw = 0) {
    this.depth = 0;
    this.frame = setFrame(this.frames[0], x, y, z, yaw);
    return this;
  }
  /** Run fn with a child frame (local offset + rotation) pushed on top of the current one. */
  sub(x, y, z, yaw, pitch, roll, fn) {
    const parent = this.frame;
    const d = ++this.depth;
    const f = this.frames[d] ?? (this.frames[d] = newFrame());
    this.frame = composeInto(f, parent, setFrame(LOCAL, x, y, z, yaw, pitch, roll));
    fn();
    this.frame = parent;
    this.depth = d - 1;
    return this;
  }

  /**
   * One triangle (corners a, b, c in the current frame). hasUv = 0 writes uv 0.5
   * at every corner (an untextured part), else (u0, v0) (u1, v1) (u2, v2).
   */
  /** Sets W[i..i+2] to the world position of local point (x, y, z). */
  _xf(i, x, y, z) {
    const m = this.frame;
    const W = this._W;
    W[i] = m[0] * x + m[3] * y + m[6] * z + m[9];
    W[i + 1] = m[1] * x + m[4] * y + m[7] * z + m[10];
    W[i + 2] = m[2] * x + m[5] * y + m[8] * z + m[11];
  }

  /** Linear [r, g, b] of a colour (a hex string, or an array already linear). */
  _lin(color) {
    if (typeof color !== 'string') return color;
    if (color !== this._hex) {
      this._hex = color;
      this._rgb = lin(color);
    }
    return this._rgb;
  }

  /** Writes one vertex into the current chunk (world position, quantised normal and colour). */
  _vtx(x, y, z, nx, ny, nz, r, g, b, tv, u, v) {
    const k = this.k;
    const o = k * 3;
    const p = this.pos;
    p[o] = x;
    p[o + 1] = y;
    p[o + 2] = z;
    const q = k * 4;
    const N = this.nor;
    N[q] = qn(nx);
    N[q + 1] = qn(ny);
    N[q + 2] = qn(nz);
    N[q + 3] = 0;
    const C = this.col;
    C[q] = qc(r);
    C[q + 1] = qc(g);
    C[q + 2] = qc(b);
    C[q + 3] = 255;
    this.til[k] = tv;
    const U = this.uvs;
    U[k * 2] = u;
    U[k * 2 + 1] = v;
    this.k = k + 1;
    this.n++;
  }

  /**
   * One triangle (corners a, b, c in the current frame). hasUv = 0 writes uv 0.5
   * at every corner (an untextured part), else (u0, v0) (u1, v1) (u2, v2).
   */
  _tri(ax, ay, az, bx, by, bz, cx, cy, cz, color, tile, hasUv, u0, v0, u1, v1, u2, v2) {
    if (this.k + 3 > this.cap) this._next();
    const W = this._W;
    this._xf(0, ax, ay, az);
    this._xf(3, bx, by, bz);
    this._xf(6, cx, cy, cz);
    // flat normal from the corners
    const ux = W[3] - W[0], uy = W[4] - W[1], uz = W[5] - W[2];
    const vx = W[6] - W[0], vy = W[7] - W[1], vz = W[8] - W[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const c = this._lin(color);
    const base = this.n;
    const tv = tile + 0.05 + this.seed * 0.9;
    this._vtx(W[0], W[1], W[2], nx, ny, nz, c[0], c[1], c[2], tv, hasUv ? u0 : 0.5, hasUv ? v0 : 0.5);
    this._vtx(W[3], W[4], W[5], nx, ny, nz, c[0], c[1], c[2], tv, hasUv ? u1 : 0.5, hasUv ? v1 : 0.5);
    this._vtx(W[6], W[7], W[8], nx, ny, nz, c[0], c[1], c[2], tv, hasUv ? u2 : 0.5, hasUv ? v2 : 0.5);
    this.idx.push(base, base + 1, base + 2);
  }

  /**
   * Quad p0..p3 (counter-clockwise): 4 vertices and 6 indices. Its corners are
   * planar in every caller, so one normal (both triangles' cross products summed) serves all four.
   */
  _quad(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, color, tile, uw, uh, u0, v0) {
    if (this.k + 4 > this.cap) this._next();
    const W = this._W;
    this._xf(0, x0, y0, z0);
    this._xf(3, x1, y1, z1);
    this._xf(6, x2, y2, z2);
    this._xf(9, x3, y3, z3);
    const ax = W[3] - W[0], ay = W[4] - W[1], az = W[5] - W[2]; // p0 → p1
    const bx = W[6] - W[0], by = W[7] - W[1], bz = W[8] - W[2]; // p0 → p2
    const cx = W[9] - W[0], cy = W[10] - W[1], cz = W[11] - W[2]; // p0 → p3
    let nx = ay * bz - az * by + by * cz - bz * cy;
    let ny = az * bx - ax * bz + bz * cx - bx * cz;
    let nz = ax * by - ay * bx + bx * cy - by * cx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const c = this._lin(color);
    const base = this.n;
    const tv = tile + 0.05 + this.seed * 0.9;
    this._vtx(W[0], W[1], W[2], nx, ny, nz, c[0], c[1], c[2], tv, u0, v0);
    this._vtx(W[3], W[4], W[5], nx, ny, nz, c[0], c[1], c[2], tv, u0 + uw, v0);
    this._vtx(W[6], W[7], W[8], nx, ny, nz, c[0], c[1], c[2], tv, u0 + uw, v0 + uh);
    this._vtx(W[9], W[10], W[11], nx, ny, nz, c[0], c[1], c[2], tv, u0, v0 + uh);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** One triangle in local coordinates (counter-clockwise seen from the front). */
  tri(ax, ay, az, bx, by, bz, cx, cy, cz, color, tile = 0, uv = null) {
    if (uv) this._tri(ax, ay, az, bx, by, bz, cx, cy, cz, color, tile, 1, uv[0], uv[1], uv[2], uv[3], uv[4], uv[5]);
    else this._tri(ax, ay, az, bx, by, bz, cx, cy, cz, color, tile, 0, 0, 0, 0, 0, 0, 0);
    return this;
  }

  /** Quad p0..p3 counter-clockwise from the front (p0 bottom-left); texture repeats uw × uh times. */
  quad(p0, p1, p2, p3, color, tile = 0, uw = 1, uh = 1, u0 = 0, v0 = 0) {
    this._quad(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], color, tile, uw, uh, u0, v0);
    return this;
  }

  /**
   * Axis-aligned box in the current frame. opts:
   *   tile (walls), top (tile for the top face), topColor,
   *   tw/th (metres per texture repeat on walls; 0 = stretch once),
   *   faces: string of faces to draw from 'xXyYzZ' (x = −x … Z = +z; default all but the bottom)
   *   front: tile for the −z face only
   */
  box(x0, x1, y0, y1, z0, z1, color, opts = {}) {
    const { tile = 0, top = tile, topColor = color, tw = 0, th = 0, faces = 'xXYzZ', front = tile, frontColor = color } = opts;
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const vh = rep(h, th);
    // tile arguments go through quad()'s `tile = 0` default
    if (faces.includes('z')) this._quad(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, frontColor, front ?? 0, rep(w, tw), vh, 0, 0);
    if (faces.includes('Z')) this._quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, color, tile ?? 0, rep(w, tw), vh, 0, 0);
    if (faces.includes('X')) this._quad(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, color, tile ?? 0, rep(d, tw), vh, 0, 0);
    if (faces.includes('x')) this._quad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, color, tile ?? 0, rep(d, tw), vh, 0, 0);
    if (faces.includes('Y')) this._quad(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, topColor, top ?? 0, tw ? rep(w, tw) : 1, tw ? rep(d, tw) : 1, 0, 0);
    if (faces.includes('y')) this._quad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, color, tile ?? 0, 1, 1, 0, 0);
    return this;
  }

  /** Box by centre + size, rotated (yaw, pitch, roll) about its centre. */
  obox(cx, cy, cz, sx, sy, sz, yaw, pitch, roll, color, opts) {
    return this.sub(cx, cy, cz, yaw, pitch, roll, () => this.box(-sx / 2, sx / 2, -sy / 2, sy / 2, -sz / 2, sz / 2, color, opts));
  }

  /**
   * Pitched roof, ridge along local x, over [x0,x1] × [z0,z1] (overhang included
   * by the caller), eaves at y0, ridge at y1. Gable ends filled with `endColor`.
   */
  gable(x0, x1, y0, y1, z0, z1, color, tile = 0, endColor = null, endTile = 0, tw = 0) {
    const zm = (z0 + z1) / 2;
    const slope = Math.hypot(zm - z0, y1 - y0);
    const uw = tw ? (x1 - x0) / tw : 1;
    const uh = tw ? slope / tw : 1;
    this._quad(x1, y0, z0, x0, y0, z0, x0, y1, zm, x1, y1, zm, color, tile ?? 0, uw, uh, 0, 0);
    this._quad(x0, y0, z1, x1, y0, z1, x1, y1, zm, x0, y1, zm, color, tile ?? 0, uw, uh, 0, 0);
    if (endColor) {
      this.tri(x1, y0, z1, x1, y0, z0, x1, y1, zm, endColor, endTile);
      this.tri(x0, y0, z0, x0, y0, z1, x0, y1, zm, endColor, endTile);
    }
    return this;
  }

  /** Hipped (four-sided) roof over [x0,x1] × [z0,z1] with the ridge shortened by `inset`. */
  hip(x0, x1, y0, y1, z0, z1, color, tile = 0, tw = 0) {
    const zm = (z0 + z1) / 2;
    const inset = Math.min((x1 - x0) / 2 - 0.01, (z1 - z0) / 2);
    const rx0 = x0 + inset, rx1 = x1 - inset;
    const uw = tw ? (x1 - x0) / tw : 1;
    const uh = tw ? Math.hypot(zm - z0, y1 - y0) / tw : 1;
    const t = tile ?? 0;
    this._quad(x1, y0, z0, x0, y0, z0, rx0, y1, zm, rx1, y1, zm, color, t, uw, uh, 0, 0);
    this._quad(x0, y0, z1, x1, y0, z1, rx1, y1, zm, rx0, y1, zm, color, t, uw, uh, 0, 0);
    this._tri(x1, y0, z1, x1, y0, z0, rx1, y1, zm, color, t, 1, 0, 0, uh, 0, uh / 2, uh);
    this._tri(x0, y0, z0, x0, y0, z1, rx0, y1, zm, color, t, 1, 0, 0, uh, 0, uh / 2, uh);
    return this;
  }

  /** Mono-pitch (lean-to) sheet from front edge (z0, y0) up to back edge (z1, y1). */
  slope(x0, x1, z0, y0, z1, y1, color, tile = 0, tw = 0) {
    const uw = tw ? (x1 - x0) / tw : 1;
    const uh = tw ? Math.hypot(z1 - z0, y1 - y0) / tw : 1;
    this._quad(x1, y0, z0, x0, y0, z0, x0, y1, z1, x1, y1, z1, color, tile ?? 0, uw, uh, 0, 0);
    return this;
  }

  /**
   * A unit shape ('cyl:8', 'tube:6', 'cone:6', 'ico', 'ico:1', 'dome:8', 'sphere:8')
   * scaled to (sx, sy, sz), rotated, at (x, y, z) in the current frame.
   * Cylinders/cones are 1 tall and centred on y = 0 before scaling.
   * jitter > 0 roughens it (for foliage and rocks), consistently per corner.
   */
  shape(key, x, y, z, sx, sy, sz, color, { yaw = 0, pitch = 0, roll = 0, tile = 0, jitter = 0, uvScale = 1 } = {}) {
    const s = shape(key);
    const P = s.pos;
    const U = s.uv;
    const js = this.seed * 97.13;
    const jit = (vx, vy, vz) => {
      if (!jitter) return 1;
      const h = Math.sin(vx * 12.9898 + vy * 78.233 + vz * 37.719 + js) * 43758.5453;
      return 1 + (h - Math.floor(h) - 0.5) * 2 * jitter;
    };
    const t = tile ?? 0; // tri()'s `tile = 0` default
    this.sub(x, y, z, yaw, pitch, roll, () => {
      for (let i = 0; i < P.length; i += 9) {
        const ax = P[i], ay = P[i + 1], az = P[i + 2];
        const bx = P[i + 3], by = P[i + 4], bz = P[i + 5];
        const cx = P[i + 6], cy = P[i + 7], cz = P[i + 8];
        const ja = jit(ax, ay, az), jb = jit(bx, by, bz), jc = jit(cx, cy, cz);
        const ui = (i / 3) * 2;
        this._tri(
          ax * sx * ja, ay * sy * ja, az * sz * ja,
          bx * sx * jb, by * sy * jb, bz * sz * jb,
          cx * sx * jc, cy * sy * jc, cz * sz * jc,
          color, t, tile ? 1 : 0,
          U[ui] * uvScale, U[ui + 1] * uvScale, U[ui + 2] * uvScale, U[ui + 3] * uvScale, U[ui + 4] * uvScale, U[ui + 5] * uvScale,
        );
      }
    });
    return this;
  }

  /** Cylinder standing on y0 up to y1 (radius r0 at the bottom, r1 at the top). */
  cyl(x, y0, z, r0, r1, y1, color, segs = 8, opts = {}) {
    // a cone/cylinder blend: scale a unit cylinder, then taper by re-emitting
    if (r0 === r1) return this.shape(`${opts.open ? 'tube' : 'cyl'}:${segs}`, x, (y0 + y1) / 2, z, r0, y1 - y0, r0, color, opts);
    const n = segs;
    const h = y1 - y0;
    const tile = opts.tile ?? 0;
    const cap = !opts.open && r1 > 0;
    const capColor = opts.capColor ?? color;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      this._quad(x + r0 * s0, y0, z + r0 * c0, x + r0 * s1, y0, z + r0 * c1, x + r1 * s1, y0 + h, z + r1 * c1, x + r1 * s0, y0 + h, z + r1 * c0, color, tile, 1, 1, 0, 0);
      if (cap) this._tri(x, y1, z, x + r1 * s0, y1, z + r1 * c0, x + r1 * s1, y1, z + r1 * c1, capColor, tile, 0, 0, 0, 0, 0, 0, 0);
    }
    return this;
  }

  /** A thin straight member (pole, rod, wire) from point a to point b, square section `t`. */
  rod(ax, ay, az, bx, by, bz, t, color) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return this;
    // orient local +y along (dx, dy, dz)
    const yaw = Math.atan2(dx, dz);
    const pitch = Math.acos(Math.max(-1, Math.min(1, dy / len)));
    return this.sub((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, yaw, pitch, 0, () => this.box(-t / 2, t / 2, -len / 2, len / 2, -t / 2, t / 2, color, ROD_FACES));
  }

  get vertexCount() {
    return this.n;
  }

  /**
   * Pack the parts into plain Transferable typed arrays (null if nothing was added),
   * without creating a THREE.BufferGeometry. Working chunk arrays are dropped, so
   * the returned exact-size buffers are ready for worker transfer and kitGeometryFromRaw().
   * No parts can be added afterwards.
   */
  finishRaw() {
    if (this.raw !== undefined) return this.raw;
    let raw = null;
    const n = this.n;
    if (n) {
      const all = [...this.chunks, [this.pos, this.nor, this.col, this.uvs, this.til]];
      const size = [3, 4, 4, 2, 1]; // components per vertex, in the order of the arrays above
      const position = new Float32Array(n * 3);
      const normal = new Int8Array(n * 4);
      const color = new Uint8Array(n * 4);
      const uv = new Float32Array(n * 2);
      const aTile = new Float32Array(n);
      const out = [position, normal, color, uv, aTile];
      let v = 0;
      for (let c = 0; c < all.length; c++) {
        const cnt = c < all.length - 1 ? all[c][5] : this.k; // full chunks store their actual used vertex count `k`
        for (let a = 0; a < 5; a++) out[a].set(all[c][a].subarray(0, cnt * size[a]), v * size[a]);
        v += cnt;
      }
      const index = n <= 65535 ? new Uint16Array(this.idx) : new Uint32Array(this.idx);
      raw = {
        position,
        normal,
        color,
        uv,
        aTile,
        index,
        vertexCount: n,
        boundingSphere: computeBoundingSphere(position),
      };
    }
    this.raw = raw;
    this.chunks = null;
    this.pos = this.nor = this.col = this.uvs = this.til = null;
    this.idx = null;
    this.k = 0;
    this.cap = 0; // the next part would call _next(), which throws
    return raw;
  }

  /**
   * Turn the parts into the finished BufferGeometry (null if nothing was added),
   * kept on the kit: later calls (and build()) return the same geometry, so a
   * memo that runs twice (React StrictMode) never builds it twice. The working
   * arrays are dropped, so the geometry's exact-size arrays are the only CPU
   * copy (kept after upload: WebGL context-loss recovery re-uploads from them).
   * No parts can be added afterwards.
   */
  finish() {
    if (this.geometry !== undefined) return this.geometry;
    const g = kitGeometryFromRaw(this.finishRaw());
    this.geometry = g;
    return g;
  }

  /** Finished BufferGeometry (or null if nothing was added); see finish(). */
  build() {
    return this.finish();
  }
}
const ROD_FACES = { faces: 'xXzZ' };

function computeBoundingSphere(pos) {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxR2 = 0;
  for (let i = 0; i < pos.length; i += 3) {
    const dx = pos[i] - cx, dy = pos[i + 1] - cy, dz = pos[i + 2] - cz;
    const r2 = dx * dx + dy * dy + dz * dz;
    if (r2 > maxR2) maxR2 = r2;
  }
  return { center: [cx, cy, cz], radius: Math.sqrt(maxR2) };
}

/**
 * Wrap transferred buffers from Kit.finishRaw() into a THREE.BufferGeometry with zero copy.
 * Returns null if raw is null or empty.
 */
export function kitGeometryFromRaw(raw) {
  if (!raw || !raw.vertexCount) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(raw.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(raw.normal, 4, true)); // Int8, normalised
  g.setAttribute('color', new THREE.BufferAttribute(raw.color, 4, true)); // Uint8, normalised
  g.setAttribute('uv', new THREE.BufferAttribute(raw.uv, 2));
  g.setAttribute('aTile', new THREE.BufferAttribute(raw.aTile, 1));
  g.setIndex(new THREE.BufferAttribute(raw.index, 1));
  if (raw.boundingSphere) {
    const [cx, cy, cz] = raw.boundingSphere.center;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), raw.boundingSphere.radius);
  } else {
    g.computeBoundingSphere();
  }
  return g;
}

/** yaw that makes an object's local −z (its front) face the world direction (dx, dz). */
export function yawFacing(dx, dz) {
  return Math.atan2(-dx, -dz);
}
