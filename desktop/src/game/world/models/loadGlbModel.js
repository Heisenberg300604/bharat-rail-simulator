// Load a GLB model and prepare it for cheap rendering:
//  - decode meshopt compression (used by our optimised assets)
//  - rotate/centre it into our vehicle frame (x = forward, y = up, 0 = rail top)
//  - MERGE all meshes that share a material → one draw call per material
// Returns [{ geometry, material }], ready for <mesh> or <instancedMesh>.
// With `separate` (a RegExp on node names) it also returns those nodes on their
// own (`nodes[name]`) and everything else (`rest`), each merged by material:
// used for the coach doors that open (plan I2). `parts` is unchanged.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { QUALITY_PRESETS } from '../../config/gameConfig.js';
import { game } from '../../state/gameStore.js';

/**
 * Give a non-indexed geometry the trivial index 0…n-1 (in place), so it can be merged with
 * indexed ones (`mergeGeometries` needs all or none indexed). Returns the geometry.
 */
export function ensureIndexed(g) {
  if (g.index) return g;
  const n = g.attributes.position.count;
  const idx = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Flat normals exactly as before (computed per triangle on unshared vertices), kept indexed. */
function flatNormals(g) {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  return ensureIndexed(flat);
}

/** The active preset's `maxTextureSize` (px), or Infinity: read when a model finishes loading. */
function maxTextureSize() {
  return QUALITY_PRESETS[game.settings?.quality]?.maxTextureSize ?? Infinity;
}

/**
 * Preset `maxTextureSize`: every texture image larger than `max` on a side is scaled down
 * (aspect kept) before its first upload. GLTFLoader's textures are ImageBitmaps (flipY false,
 * premultiplyAlpha 'none'); the copy keeps those settings, and the Texture object (colorSpace,
 * wrap, filters, channel) is untouched. Other image kinds go through a canvas. Any failure keeps
 * the original image.
 */
async function downscaleTextures(materials, max) {
  if (!Number.isFinite(max) || max <= 0) return;
  const byImage = new Map(); // image → textures using it
  for (const mat of materials) {
    for (const key of Object.keys(mat)) {
      const tex = mat[key];
      if (!tex?.isTexture || !tex.image) continue;
      const { width, height } = tex.image;
      if (!(width > max || height > max)) continue;
      if (!byImage.has(tex.image)) byImage.set(tex.image, new Set());
      byImage.get(tex.image).add(tex);
    }
  }
  await Promise.all(
    [...byImage].map(async ([img, textures]) => {
      const k = max / Math.max(img.width, img.height);
      const w = Math.max(1, Math.round(img.width * k));
      const h = Math.max(1, Math.round(img.height * k));
      try {
        let out;
        if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
          out = await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', premultiplyAlpha: 'none', imageOrientation: 'none', colorSpaceConversion: 'none' });
        } else if (typeof document !== 'undefined') {
          out = document.createElement('canvas');
          out.width = w;
          out.height = h;
          const ctx = out.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
        } else return;
        for (const tex of textures) {
          tex.image = out;
          tex.needsUpdate = true;
        }
        img.close?.(); // the full-size bitmap is no longer used
      } catch (err) {
        console.info(`Texture downscale skipped (${err?.message ?? err})`);
      }
    }),
  );
}

/** Copy any (possibly quantized/normalized) attribute into a plain float attribute. */
function toFloat32(attr) {
  if (attr.array instanceof Float32Array && !attr.normalized && !attr.isInterleavedBufferAttribute) return attr;
  const n = attr.count;
  const size = attr.itemSize;
  const out = new Float32Array(n * size);
  for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) out[i * size + c] = attr.getComponent(i, c);
  return new THREE.BufferAttribute(out, size);
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

/** Download and parse a GLB (the desktop app serves it from its own assets folder). */
function fetchGltf(url) {
  return loader.loadAsync(url);
}

/**
 * @param {string} url
 * @param {{ forwardAxis?: 'x'|'z', flip?: boolean, fit?: {length:number,height:number,width:number,lift?:number}, separate?: RegExp }} opts
 *   forwardAxis: which model axis points forward. fit: stretch the model to
 *   real-world dimensions (metres), then raise it by `lift` above the rail.
 */
export function loadMergedModel(url, { forwardAxis = 'z', flip = false, fit = null, separate = null } = {}) {
  const key = separate ? `${url}|${separate.source}` : url;
  if (!cache.has(key)) {
    cache.set(
      key,
      // one dropped request (flaky mobile data) must not leave a stand-in for the whole session:
      // try again after 3 s, and forget a final failure so a later request starts afresh
      fetchGltf(url).catch(() => new Promise((r) => setTimeout(r, 3000)).then(() => fetchGltf(url))).then(async (gltf) => {
        const root = gltf.scene;
        if (forwardAxis === 'z') root.rotation.y = flip ? -Math.PI / 2 : Math.PI / 2; // model +z → our +x
        else if (flip) root.rotation.y = Math.PI;
        root.updateMatrixWorld(true);

        const byMaterial = new Map();
        const restByMaterial = new Map();
        const nodeGroups = {}; // name → Map(material → geometries)
        const push = (map, mat, g) => {
          if (!map.has(mat)) map.set(mat, []);
          map.get(mat).push(g);
        };
        const separated = (obj) => {
          // the top-most match: a multi-material node is a group whose meshes are named "<node>_1"…
          let name = null;
          for (let o = obj; o && o !== root; o = o.parent) if (separate.test(o.name)) name = o.name;
          return name;
        };
        const materials = new Set();
        root.traverse((obj) => {
          if (!obj.isMesh) return;
          // indexed primitives stay indexed (toNonIndexed multiplied the vertices 2–3×); the
          // others get a trivial index, so a model mixing both still merges
          let g = obj.geometry.clone();
          for (const name of Object.keys(g.attributes)) {
            if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
            // Optimised GLBs store vertices as compressed 16-bit integers. They must
            // be expanded to float BEFORE transforming, or values clamp to ±1.
            else g.setAttribute(name, toFloat32(g.attributes[name]));
          }
          g.applyMatrix4(obj.matrixWorld);
          if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
          if (!g.attributes.normal) g = flatNormals(g); // flat, as when every primitive was non-indexed
          ensureIndexed(g);
          const mat = obj.material;
          materials.add(mat);
          if (separate) {
            const name = separated(obj);
            if (name) push((nodeGroups[name] ??= new Map()), mat, g.clone());
            else push(restByMaterial, mat, g.clone());
          }
          push(byMaterial, mat, g);
        });

        const mergeAll = (map) => {
          const out = [];
          for (const [material, geos] of map) {
            const geometry = mergeGeometries(geos, false);
            geos.forEach((g) => g.dispose());
            geometry.computeBoundingSphere();
            material.envMapIntensity = 0.9;
            if (material.transparent) material.depthWrite = false; // glass
            out.push({ geometry, material, name: material.name });
          }
          return out;
        };
        const parts = mergeAll(byMaterial);
        const rest = separate ? mergeAll(restByMaterial) : null;
        const nodes = separate ? Object.fromEntries(Object.entries(nodeGroups).map(([n, m]) => [n, mergeAll(m)])) : null;
        const all = [...parts, ...(rest ?? []), ...Object.values(nodes ?? {}).flat()];
        // Centre along x so the model's middle is our vehicle centre
        const box = new THREE.Box3();
        parts.forEach((p) => {
          p.geometry.computeBoundingBox();
          box.union(p.geometry.boundingBox);
        });
        const cx = (box.min.x + box.max.x) / 2;
        const cz = (box.min.z + box.max.z) / 2;
        const size = new THREE.Vector3();
        box.getSize(size);
        const scale = fit ? [fit.length / size.x, fit.height / size.y, fit.width / size.z] : [1, 1, 1];
        all.forEach((p) => {
          p.geometry.translate(-cx, -box.min.y, -cz);
          if (fit) {
            p.geometry.scale(...scale);
            p.geometry.translate(0, fit.lift ?? 0, 0);
            p.geometry = flatNormals(p.geometry); // flat, as before (the parts were non-indexed)
          }
          p.geometry.computeBoundingSphere();
        });
        // preset maxTextureSize: shrink big textures before their first upload (the result is
        // cached per file, so a later preset change keeps the size the model loaded with)
        await downscaleTextures(materials, maxTextureSize());
        return { parts, rest, nodes, length: fit ? fit.length : size.x };
      }).catch((err) => {
        cache.delete(key);
        throw err;
      }),
    );
  }
  return cache.get(key);
}

/**
 * Where the lamps are on a loaded locomotive model (vehicle frame: x forward,
 * y up from the rail top, z right). The licensed models are shorter than the
 * procedural stand-in, so fixed coordinates would leave the glows floating
 * in front of the cab: instead we find the actual nose at lamp height.
 *   head:    the twin head lamp centred above the windscreen
 *   markers: the two marker lamps low on the cab front
 */
const anchorCache = new WeakMap(); // parts array → anchors (a model's parts never change)
export function measureLampAnchors(parts, { headY = 4.05, markerY = 2.35, markerZ = 1.05 } = {}) {
  const cacheKey = `${headY},${markerY},${markerZ}`;
  const cached = anchorCache.get(parts)?.get(cacheKey);
  if (cached) return cached;
  // Same result as four full passes, in two: the marker noses don't depend on the cab front,
  // and the head lamp's candidates (|z| < 0.6, below headY + 0.3) are kept for a short third pass.
  const each = (fn) => {
    for (const p of parts) {
      const a = p.geometry.attributes.position;
      if (a.array instanceof Float32Array && a.itemSize === 3 && !a.isInterleavedBufferAttribute) {
        const arr = a.array;
        for (let i = 0, n = a.count * 3; i < n; i += 3) fn(arr[i], arr[i + 1], arr[i + 2]);
      } else for (let i = 0; i < a.count; i++) fn(a.getX(i), a.getY(i), a.getZ(i));
    }
  };
  let maxX = -Infinity;
  each((x) => {
    if (x > maxX) maxX = x;
  });
  let frontTop = -Infinity;
  let mR = -Infinity; // marker nose at +z
  let mL = -Infinity; // marker nose at -z
  const head = []; // x, y of head lamp candidates
  each((x, y, z) => {
    // top of the cab front (ignore the pantograph and roof equipment above 4.8 m)
    if (x > maxX - 1.2 && Math.abs(z) < 0.6 && y < 4.8 && y > frontTop) frontTop = y;
    if (Math.abs(y - markerY) < 0.3) {
      if (Math.abs(z - markerZ) < 0.35 && x > mR) mR = x;
      if (Math.abs(z + markerZ) < 0.35 && x > mL) mL = x;
    }
    if (Math.abs(z) < 0.6 && y < headY + 0.3) head.push(x, y);
  });
  const hy = Math.min(headY, frontTop - 0.2);
  let hx = -Infinity;
  for (let i = 0; i < head.length; i += 2) if (Math.abs(head[i + 1] - hy) < 0.3 && head[i] > hx) hx = head[i];
  const nose = (best) => (Number.isFinite(best) ? best : maxX);
  const out = {
    head: [nose(hx) + 0.05, hy, 0],
    markers: [
      [nose(mR) + 0.05, markerY, markerZ],
      [nose(mL) + 0.05, markerY, -markerZ],
    ],
  };
  if (!anchorCache.has(parts)) anchorCache.set(parts, new Map());
  anchorCache.get(parts).set(cacheKey, out);
  return out;
}

const PANTO_ANCHOR_CACHE = new WeakMap();

/**
 * Align a loaded electric locomotive's raised pantograph head flush with the overhead
 * contact wire (`targetY` above rail top, default `5.5` m) without scaling the body,
 * cab, bogies, wheels, or folded pantograph (all vertices <= `baseY` stay untouched).
 * Returns the measured contact-strip anchor `{ x, y, z }` in vehicle coordinates.
 */
export function seatPantographToWire(parts, { targetY = 5.5, baseY = 4.4 } = {}) {
  if (!parts?.length) return null;
  if (PANTO_ANCHOR_CACHE.has(parts)) return PANTO_ANCHOR_CACHE.get(parts);

  let maxY = -Infinity;
  for (const p of parts) {
    const pos = p.geometry?.attributes?.position;
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > maxY) maxY = y;
    }
  }
  if (maxY < 4.9) return null; // diesel / cab car without a raised pantograph

  // Measure the carbon collector strip centre along X (vehicle forward axis).
  let sumX = 0;
  let count = 0;
  for (const p of parts) {
    const pos = p.geometry?.attributes?.position;
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) >= maxY - 0.08) {
        sumX += pos.getX(i);
        count++;
      }
    }
  }
  const panX = count > 0 ? sumX / count : -5.4;

  // Compress strictly the raised pantograph vertices above `baseY` onto [baseY, targetY].
  const span = maxY - baseY;
  if (span > 0.05 && Math.abs(maxY - targetY) > 0.005) {
    const ratio = (targetY - baseY) / span;
    for (const p of parts) {
      const g = p.geometry;
      if (!g || g.userData.pantoSeated) continue;
      const pos = g.attributes?.position;
      if (!pos) continue;
      let changed = false;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > baseY) {
          pos.setY(i, baseY + (y - baseY) * ratio);
          changed = true;
        }
      }
      if (changed) {
        pos.needsUpdate = true;
        g.computeBoundingBox();
        g.computeBoundingSphere();
      }
      g.userData.pantoSeated = true;
    }
  }

  const anchor = { x: panX, y: targetY, z: 0 };
  PANTO_ANCHOR_CACHE.set(parts, anchor);
  return anchor;
}
