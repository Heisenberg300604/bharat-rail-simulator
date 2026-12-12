// Draw many copies of one object efficiently.
//
// 1. Instancing: all copies of one item type are ONE InstancedMesh, so ONE draw call.
// 2. Chunking: items are grouped into square cells (e.g. 300 m). Every cell keeps
//    its matrices (and colours) in a CPU copy, plus a bounding sphere. Cells farther
//    away than `maxDistance` (fog hides them anyway) are left out: the in-range cells
//    are copied to the front of the GPU buffer and mesh.count is set. Selection is by
//    distance only (not by view), so shadows and reflections keep what is behind the camera.
//
// The cell test runs every 10th frame, or at once after a camera jump over 150 m.
// Nothing is uploaded unless the set of cells in range changes, and then only the
// used part of the buffers is uploaded (addUpdateRange).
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

function build(items, geometry, material, cellSize, castShadow, receiveShadow) {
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
    const inst = [];
    for (const it of list) {
      _p.set(it.x, it.y ?? 0, it.z);
      _q.setFromAxisAngle(UP, it.yaw ?? 0);
      _s.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
      _m.compose(_p, _q, _s);
      _m.toArray(src, k * 16);
      if (srcCol) _c.set(it.color ?? '#ffffff').toArray(srcCol, k * 3);
      // this instance's sphere: the geometry sphere moved and scaled by its matrix
      const e = _m.elements;
      const scale = Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
      _g.copy(gc).applyMatrix4(_m);
      inst.push(_g.x, _g.y, _g.z, gr * scale);
      k++;
    }
    // the cell's sphere encloses its instance spheres
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < inst.length; i += 4) {
      minX = Math.min(minX, inst[i]);
      minY = Math.min(minY, inst[i + 1]);
      minZ = Math.min(minZ, inst[i + 2]);
      maxX = Math.max(maxX, inst[i]);
      maxY = Math.max(maxY, inst[i + 1]);
      maxZ = Math.max(maxZ, inst[i + 2]);
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = (minZ + maxZ) / 2;
    let R = 0;
    for (let i = 0; i < inst.length; i += 4) R = Math.max(R, Math.hypot(inst[i] - cx, inst[i + 1] - cy, inst[i + 2] - cz) + inst[i + 3]);
    cells.push({ start, count: list.length, x: cx, y: cy, z: cz, r: R });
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
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.matrixAutoUpdate = false; // static: never moves
  const group = new THREE.Group();
  group.add(mesh);
  return { group, mesh, cells, src, srcCol, on: new Uint8Array(cells.length).fill(1) };
}

export default function ChunkedInstances({ items, geometry, material, cellSize = 300, maxDistance = 1500, castShadow = false, receiveShadow = false }) {
  const built = useMemo(() => build(items, geometry, material, cellSize, castShadow, receiveShadow), [items, geometry, material, cellSize, castShadow, receiveShadow]);

  useEffect(
    () => () => {
      built.mesh.dispose(); // frees instance buffers; geometry/material are shared
    },
    [built],
  );

  const maxDist = useRef(maxDistance);
  maxDist.current = maxDistance;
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
      const v = Math.hypot(c.x - cam.x, c.y - cam.y, c.z - cam.z) - c.r < max ? 1 : 0;
      if (v !== on[i]) {
        on[i] = v;
        changed = true;
      }
    }
    if (changed) pack(B);
  });

  return <primitive object={built.group} />;
}
