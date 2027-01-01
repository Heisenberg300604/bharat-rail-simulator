// Draw many copies of one object efficiently.
//
// 1. Instancing: all copies of one item type are ONE InstancedMesh, so ONE draw call.
// 2. Chunking: items are grouped into cells (square world cells for static arrays,
//    or route-streamed SoA/stride-4 cells via StreamedInstances / createInstanceCells).
//    Cells farther away than `maxDistance` are left out by packing active cells to the
//    front of the GPU buffer and updating mesh.count + addUpdateRange.
//
// The cell visibility check runs every 10th frame, or at once after a camera jump > 150 m.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _g = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const paletteRgbCache = new WeakMap();
let _sphScratch = new Float32Array(256 * 4);

function ensureSphereScratch(count) {
  if (_sphScratch.length < count * 4) {
    _sphScratch = new Float32Array(Math.max(count, _sphScratch.length / 2) * 4);
  }
  return _sphScratch;
}

function linearPalette(palette) {
  let rgb = paletteRgbCache.get(palette);
  if (!rgb) {
    rgb = new Float32Array(palette.length * 3);
    for (let i = 0; i < palette.length; i++) {
      _c.set(palette[i]);
      rgb[i * 3] = _c.r;
      rgb[i * 3 + 1] = _c.g;
      rgb[i * 3 + 2] = _c.b;
    }
    paletteRgbCache.set(palette, rgb);
  }
  return rgb;
}

function applyShadowSettings(mesh, castShadow, receiveShadow, shadowLayer) {
  if (!mesh) return;
  mesh.castShadow = !!castShadow;
  mesh.receiveShadow = !!receiveShadow;
  mesh.layers.set(0);
  if (castShadow && shadowLayer != null) mesh.layers.enable(shadowLayer);
}

/** Sets sph to the sphere around the cells that are on (or an empty sphere). */
function unionSphere(cells, on, sph) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let any = false;
  for (let i = 0; i < cells.length; i++) {
    if (!on[i]) continue;
    const c = cells[i];
    any = true;
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    minZ = Math.min(minZ, c.z);
    maxX = Math.max(maxX, c.x);
    maxY = Math.max(maxY, c.y);
    maxZ = Math.max(maxZ, c.z);
  }
  if (!any) {
    sph.center.set(0, 0, 0);
    sph.radius = 0;
    return;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  let R = 0;
  for (let i = 0; i < cells.length; i++) {
    if (!on[i]) continue;
    const c = cells[i];
    R = Math.max(R, Math.hypot(c.x - cx, c.y - cy, c.z - cz) + c.r);
  }
  sph.center.set(cx, cy, cz);
  sph.radius = R;
}

/**
 * Copies the blocks of the cells that are on to the front of the GPU arrays,
 * sets mesh.count and uploads only that part.
 */
function pack(B) {
  const { mesh, cells, src, srcCol, on } = B;
  const dst = mesh.instanceMatrix.array;
  const dstCol = srcCol ? mesh.instanceColor.array : null;
  let k = 0;
  for (let i = 0; i < cells.length; i++) {
    if (!on[i]) continue;
    const c = cells[i];
    dst.set(src.subarray(c.start * 16, (c.start + c.count) * 16), k * 16);
    if (dstCol) dstCol.set(srcCol.subarray(c.start * 3, (c.start + c.count) * 3), k * 3);
    k += c.count;
  }
  mesh.count = k;
  mesh.visible = k > 0;
  unionSphere(cells, on, mesh.boundingSphere);
  if (k > 0) {
    const ia = mesh.instanceMatrix;
    ia.clearUpdateRanges();
    ia.addUpdateRange(0, k * 16);
    ia.needsUpdate = true;
    if (dstCol) {
      const ca = mesh.instanceColor;
      ca.clearUpdateRanges();
      ca.addUpdateRange(0, k * 3);
      ca.needsUpdate = true;
    }
  }
}

function build(items, geometry, material, cellSize, castShadow, receiveShadow, shadowLayer) {
  const map = new Map();
  for (const it of items) {
    const key = `${Math.floor(it.x / cellSize)},${Math.floor(it.z / cellSize)}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(it);
  }
  const n = items.length;
  const count = Math.max(1, n);
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const gc = geometry.boundingSphere.center;
  const gr = geometry.boundingSphere.radius;
  const hasColor = items.some((it) => it.color !== undefined);
  const src = new Float32Array(count * 16); // CPU copy of every instance matrix, cell by cell
  const srcCol = hasColor ? new Float32Array(count * 3) : null;
  const cells = [];
  let k = 0;
  for (const list of map.values()) {
    const start = k;
    const inst = ensureSphereScratch(list.length);
    let ox = 0; // middle of the item positions: the same for every geometry drawn with these items (lod)
    let oz = 0;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let li = 0; li < list.length; li++) {
      const it = list[li];
      _p.set(it.x, it.y ?? 0, it.z);
      ox += it.x / list.length;
      oz += it.z / list.length;
      _q.setFromAxisAngle(UP, it.yaw ?? 0);
      _s.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
      _m.compose(_p, _q, _s);
      _m.toArray(src, k * 16);
      if (srcCol) _c.set(it.color ?? '#ffffff').toArray(srcCol, k * 3);
      const e = _m.elements;
      const scale = Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
      _g.copy(gc).applyMatrix4(_m);
      const off = li * 4;
      inst[off] = _g.x;
      inst[off + 1] = _g.y;
      inst[off + 2] = _g.z;
      inst[off + 3] = gr * scale;
      minX = Math.min(minX, _g.x);
      minY = Math.min(minY, _g.y);
      minZ = Math.min(minZ, _g.z);
      maxX = Math.max(maxX, _g.x);
      maxY = Math.max(maxY, _g.y);
      maxZ = Math.max(maxZ, _g.z);
      k++;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = (minZ + maxZ) / 2;
    let R = 0;
    for (let i = 0; i < list.length * 4; i += 4) {
      R = Math.max(R, Math.hypot(inst[i] - cx, inst[i + 1] - cy, inst[i + 2] - cz) + inst[i + 3]);
    }
    cells.push({ start, count: list.length, x: cx, y: cy, z: cz, r: R, ox, oz });
  }

  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.array.set(src);
  if (srcCol) {
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(srcCol), 3).setUsage(THREE.DynamicDrawUsage);
  }
  mesh.count = n; // everything in range at first, as before (uploadScene draws it all)
  mesh.visible = n > 0;
  mesh.boundingSphere = new THREE.Sphere();
  unionSphere(cells, new Uint8Array(cells.length).fill(1), mesh.boundingSphere);
  applyShadowSettings(mesh, castShadow, receiveShadow, shadowLayer);
  mesh.matrixAutoUpdate = false; // static: never moves
  const group = new THREE.Group();
  group.add(mesh);
  return { group, mesh, cells, src, srcCol, on: new Uint8Array(cells.length).fill(1) };
}

/**
 * Build one packed CPU cell entry directly from SoA buffers or stride-4 Float32Array
 * with zero per-instance JS object allocation.
 */
function buildSoaCellEntry(cellIndex, data, opts, geometry) {
  if (!data) return null;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const gc = geometry.boundingSphere.center;
  const gr = geometry.boundingSphere.radius;

  let count = 0;
  let matrices = null;
  let colors = null;

  if (data.stride4) {
    const f = data.stride4;
    count = (f.length / 4) | 0;
    if (count <= 0) return null;
    matrices = new Float32Array(count * 16);
    _s.set(1, 1, 1);
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      _p.set(f[o], f[o + 1], f[o + 2]);
      _q.setFromAxisAngle(UP, f[o + 3]);
      _m.compose(_p, _q, _s);
      _m.toArray(matrices, i * 16);
    }
  } else {
    const n = data.n | 0;
    if (n <= 0) return null;
    const removed = opts?.removed;
    const filter = opts?.filter;
    let skipMask = null;
    if (removed && removed.length > 0) {
      skipMask = new Uint8Array(n);
      for (let i = 0; i < removed.length; i++) {
        const idx = removed[i];
        if (idx < n) skipMask[idx] = 1;
      }
    }
    const { x, y, z, yaw, sx, sy, sz, col } = data;
    const palette = opts?.palette;
    const palRgb = palette ? linearPalette(palette) : null;
    const tmpIdx = skipMask || filter ? new Uint32Array(n) : null;
    if (tmpIdx) {
      for (let i = 0; i < n; i++) {
        if (skipMask && skipMask[i]) continue;
        if (filter && !filter(i, data)) continue;
        tmpIdx[count++] = i;
      }
    } else {
      count = n;
    }
    if (count <= 0) return null;

    matrices = new Float32Array(count * 16);
    colors = palRgb && col ? new Float32Array(count * 3) : null;
    const ds = opts?.defaultScale;
    const defSx = ds ? ds[0] : 1;
    const defSy = ds ? ds[1] : 1;
    const defSz = ds ? ds[2] : 1;

    for (let k = 0; k < count; k++) {
      const i = tmpIdx ? tmpIdx[k] : k;
      _p.set(x[i], y ? y[i] : 0, z[i]);
      _q.setFromAxisAngle(UP, yaw ? yaw[i] : 0);
      const ix = sx ? sx[i] || defSx : defSx;
      const iy = sy ? sy[i] || defSy : defSy;
      const iz = sz ? sz[i] || defSz : defSz;
      _s.set(ix, iy, iz);
      _m.compose(_p, _q, _s);
      _m.toArray(matrices, k * 16);
      if (colors) {
        const ci = col[i] * 3;
        colors[k * 3] = palRgb[ci] ?? 1;
        colors[k * 3 + 1] = palRgb[ci + 1] ?? 1;
        colors[k * 3 + 2] = palRgb[ci + 2] ?? 1;
      }
    }
  }

  // Compute bounding sphere directly from packed matrices.
  const scratch = ensureSphereScratch(count);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let k = 0; k < count; k++) {
    const o = k * 16;
    const m0 = matrices[o], m1 = matrices[o + 1], m2 = matrices[o + 2];
    const m4 = matrices[o + 4], m5 = matrices[o + 5], m6 = matrices[o + 6];
    const m8 = matrices[o + 8], m9 = matrices[o + 9], m10 = matrices[o + 10];
    const m12 = matrices[o + 12], m13 = matrices[o + 13], m14 = matrices[o + 14];
    const wx = m0 * gc.x + m4 * gc.y + m8 * gc.z + m12;
    const wy = m1 * gc.x + m5 * gc.y + m9 * gc.z + m13;
    const wz = m2 * gc.x + m6 * gc.y + m10 * gc.z + m14;
    const scale = Math.max(Math.hypot(m0, m1, m2), Math.hypot(m4, m5, m6), Math.hypot(m8, m9, m10));
    const so = k * 4;
    scratch[so] = wx;
    scratch[so + 1] = wy;
    scratch[so + 2] = wz;
    scratch[so + 3] = gr * scale;
    minX = Math.min(minX, wx);
    minY = Math.min(minY, wy);
    minZ = Math.min(minZ, wz);
    maxX = Math.max(maxX, wx);
    maxY = Math.max(maxY, wy);
    maxZ = Math.max(maxZ, wz);
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let R = 0;
  for (let k = 0; k < count; k++) {
    const so = k * 4;
    R = Math.max(R, Math.hypot(scratch[so] - cx, scratch[so + 1] - cy, scratch[so + 2] - cz) + scratch[so + 3]);
  }
  return { cellIndex, count, matrices, colors, x: cx, y: cy, z: cz, r: R };
}

/** Imperative cell registry for streamed SoA / stride-4 instanced cells (zero React re-renders). */
export function createInstanceCells() {
  const cells = new Map();
  const api = {
    version: 0,
    cells,
    setCell(cellIndex, data, opts = null) {
      cells.set(cellIndex, { data, opts, cacheGeo: null, entry: null });
      api.version++;
    },
    deleteCell(cellIndex) {
      if (cells.delete(cellIndex)) api.version++;
    },
    clear() {
      if (cells.size === 0) return;
      cells.clear();
      api.version++;
    },
  };
  return api;
}

function packStreamed(st) {
  const { mesh, entries, on, hasColor } = st;
  if (!mesh) return;
  const dst = mesh.instanceMatrix.array;
  const dstCol = hasColor && mesh.instanceColor ? mesh.instanceColor.array : null;
  let k = 0;
  for (let i = 0; i < entries.length; i++) {
    if (!on[i]) continue;
    const c = entries[i];
    dst.set(c.matrices, k * 16);
    if (dstCol) {
      if (c.colors) dstCol.set(c.colors, k * 3);
      else dstCol.fill(1, k * 3, (k + c.count) * 3);
    }
    k += c.count;
  }
  mesh.count = k;
  mesh.visible = k > 0;
  unionSphere(entries, on, mesh.boundingSphere);
  if (k > 0) {
    const ia = mesh.instanceMatrix;
    ia.clearUpdateRanges();
    ia.addUpdateRange(0, k * 16);
    ia.needsUpdate = true;
    if (dstCol) {
      const ca = mesh.instanceColor;
      ca.clearUpdateRanges();
      ca.addUpdateRange(0, k * 3);
      ca.needsUpdate = true;
    }
  }
}

function applyShadowProxyHooks(mesh, castShadow, shadowRange) {
  if (!mesh) return;
  if (castShadow && shadowRange) {
    const geo = mesh.geometry;
    mesh.onBeforeShadow = () => geo.setDrawRange(shadowRange.shadowStart, shadowRange.shadowCount);
    mesh.onAfterShadow = () => geo.setDrawRange(0, shadowRange.mainCount);
  } else {
    mesh.onBeforeShadow = undefined;
    mesh.onAfterShadow = undefined;
  }
}

export function StreamedInstances({ pool, geometry, material, customDepthMaterial = null, maxDistance = 1500, castShadow = false, receiveShadow = false, shadowLayer = null, shadowRange = null }) {
  const group = useMemo(() => new THREE.Group(), []);
  const stRef = useRef(null);
  if (!stRef.current) {
    stRef.current = {
      group,
      mesh: null,
      capacity: 0,
      hasColor: false,
      version: -1,
      entries: [],
      on: new Uint8Array(0),
      frame: 0,
      lastCheck: new THREE.Vector3(1e9, 0, 0),
    };
  }

  const maxDist = useRef(maxDistance);
  maxDist.current = maxDistance;
  const propsRef = useRef({ geometry, material, customDepthMaterial, castShadow, receiveShadow, shadowLayer, shadowRange });
  propsRef.current = { geometry, material, customDepthMaterial, castShadow, receiveShadow, shadowLayer, shadowRange };

  // Reset GPU mesh when geometry or pool instance changes.
  useEffect(() => {
    const st = stRef.current;
    st.version = -1;
    st.lastCheck.set(1e9, 0, 0);
    return () => {
      if (st.mesh) {
        st.group.remove(st.mesh);
        st.mesh.dispose();
        st.mesh = null;
        st.capacity = 0;
        st.hasColor = false;
      }
    };
  }, [pool, geometry]);

  // Update material / shadow flags without rebuilding instance buffers.
  useEffect(() => {
    const mesh = stRef.current?.mesh;
    if (!mesh) return;
    mesh.material = material;
    mesh.customDepthMaterial = customDepthMaterial || undefined;
    applyShadowSettings(mesh, castShadow, receiveShadow, shadowLayer);
    applyShadowProxyHooks(mesh, castShadow, shadowRange);
  }, [material, customDepthMaterial, castShadow, receiveShadow, shadowLayer, shadowRange]);

  useFrame(({ camera }) => {
    const st = stRef.current;
    const { geometry: geo, material: mat, customDepthMaterial: cdm, castShadow: cs, receiveShadow: rs, shadowLayer: sl, shadowRange: sr } = propsRef.current;
    let dirty = false;

    if (st.version !== pool.version) {
      st.version = pool.version;
      dirty = true;
      const entries = [];
      let total = 0;
      let needsColor = false;
      for (const [cellIndex, rec] of pool.cells) {
        if (rec.cacheGeo !== geo) {
          rec.entry = buildSoaCellEntry(cellIndex, rec.data, rec.opts, geo);
          rec.cacheGeo = geo;
        }
        if (rec.entry) {
          entries.push(rec.entry);
          total += rec.entry.count;
          if (rec.entry.colors) needsColor = true;
        }
      }
      st.entries = entries;
      st.on = new Uint8Array(entries.length);

      const needRealloc = !st.mesh || total > st.capacity || (needsColor && !st.hasColor);
      if (needRealloc) {
        if (st.mesh) {
          st.group.remove(st.mesh);
          st.mesh.dispose();
        }
        const cap = Math.max(64, total, Math.ceil(total * 1.5));
        const mesh = new THREE.InstancedMesh(geo, mat, cap);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (needsColor) {
          mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
        }
        mesh.count = 0;
        mesh.visible = false;
        mesh.boundingSphere = new THREE.Sphere();
        mesh.matrixAutoUpdate = false;
        mesh.customDepthMaterial = cdm || undefined;
        applyShadowSettings(mesh, cs, rs, sl);
        applyShadowProxyHooks(mesh, cs, sr);
        st.group.add(mesh);
        st.mesh = mesh;
        st.capacity = cap;
        st.hasColor = needsColor;
      }
    }

    if (!st.mesh) return;
    const jumped = st.lastCheck.distanceToSquared(camera.position) > 150 * 150;
    if (!dirty && st.frame++ % 10 !== 0 && !jumped) return;
    st.lastCheck.copy(camera.position);

    const { entries, on } = st;
    const cam = camera.position;
    const max = maxDist.current;
    let visChanged = false;
    for (let i = 0; i < entries.length; i++) {
      const c = entries[i];
      const v = Math.hypot(c.x - cam.x, c.y - cam.y, c.z - cam.z) - c.r < max ? 1 : 0;
      if (v !== on[i]) {
        on[i] = v;
        visChanged = true;
      }
    }
    if (dirty || visChanged) packStreamed(st);
  });

  return <primitive object={group} />;
}

export default function ChunkedInstances({ items, stream = null, geometry, material, cellSize = 300, maxDistance = 1500, castShadow = false, receiveShadow = false, shadowLayer = null, lod = null }) {
  if (stream) {
    return (
      <StreamedInstances
        pool={stream}
        geometry={geometry}
        material={material}
        maxDistance={maxDistance}
        castShadow={castShadow}
        receiveShadow={receiveShadow}
        shadowLayer={shadowLayer}
      />
    );
  }
  return (
    <StaticChunkedInstances
      items={items}
      geometry={geometry}
      material={material}
      cellSize={cellSize}
      maxDistance={maxDistance}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      shadowLayer={shadowLayer}
      lod={lod}
    />
  );
}

/**
 * `lod` {near, far} (metres, cell middle to camera): draw a cell only in that range. Two components with
 * the same items and cellSize, one {near: 0, far: D} and one {near: D, far: Infinity}, swap a detailed
 * geometry for a simple one with never both or neither drawn.
 */
function StaticChunkedInstances({ items, geometry, material, cellSize, maxDistance, castShadow, receiveShadow, shadowLayer, lod }) {
  const built = useMemo(() => build(items, geometry, material, cellSize, castShadow, receiveShadow, shadowLayer), [items, geometry, material, cellSize, castShadow, receiveShadow, shadowLayer]);

  useEffect(
    () => () => {
      built.mesh.dispose(); // frees instance buffers; geometry/material are shared
    },
    [built],
  );

  const maxDist = useRef(maxDistance);
  maxDist.current = maxDistance;
  const near = lod?.near ?? 0;
  const far = lod?.far ?? Infinity;
  const frame = useRef(0);
  const lastCheck = useRef(new THREE.Vector3(1e9, 0, 0));
  useFrame(({ camera }) => {
    // 6×/s is plenty for distance culling — but re-check at once after a jump
    // (camera switch, restart, route change) so nothing pops in late
    const jumped = lastCheck.current.distanceToSquared(camera.position) > 150 * 150;
    if (frame.current++ % 10 !== 0 && !jumped) return;
    lastCheck.current.copy(camera.position);
    const B = built;
    const { cells, on } = B;
    const cam = camera.position;
    const max = maxDist.current;
    let changed = false;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      let v = Math.hypot(c.x - cam.x, c.y - cam.y, c.z - cam.z) - c.r < max ? 1 : 0;
      if (v && lod) {
        const d = Math.hypot(c.ox - cam.x, c.oz - cam.z);
        if (d < near || d >= far) v = 0;
      }
      if (v !== on[i]) {
        on[i] = v;
        changed = true;
      }
    }
    if (changed) pack(B);
  });

  return <primitive object={built.group} />;
}
