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
import { assetGzUrl } from '../../assetUrl.js';
import { whenLoadAllowed } from '../../state/loadGate.js';
import { glbFromDownload } from './glbBytes.js';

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

/**
 * Download and parse a GLB. Waits for the load gate first (no models for background tabs or
 * bots, state/loadGate.js). In a production build most models also exist gzipped
 * (`<file>.glb.gz`, vite.config.js): that copy is fetched and gunzipped here, and on ANY
 * problem with it (HTTP error, unexpected bytes, decompression or parse error) the plain
 * .glb is loaded exactly as before.
 */
async function fetchGltf(url) {
  await whenLoadAllowed();
  const gz = assetGzUrl(url);
  if (gz && typeof DecompressionStream !== 'undefined' && typeof fetch !== 'undefined') {
    try {
      const res = await fetch(gz);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const glb = await glbFromDownload(await res.arrayBuffer());
      // resource path = the plain file's folder (what loadAsync would use; our GLBs are self-contained)
      return await loader.parseAsync(glb, THREE.LoaderUtils.extractUrlBase(url));
    } catch (err) {
      console.info(`Model ${gz} unavailable (${err?.message ?? err}); loading the plain .glb`);
    }
  }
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
      fetchGltf(url).then((gltf) => {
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
        root.traverse((obj) => {
          if (!obj.isMesh) return;
          const g = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
          for (const name of Object.keys(g.attributes)) {
            if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
            // Optimised GLBs store vertices as compressed 16-bit integers. They must
            // be expanded to float BEFORE transforming, or values clamp to ±1.
            else g.setAttribute(name, toFloat32(g.attributes[name]));
          }
          g.applyMatrix4(obj.matrixWorld);
          if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
          if (!g.attributes.normal) g.computeVertexNormals();
          const mat = obj.material;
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
            p.geometry.computeVertexNormals();
          }
          p.geometry.computeBoundingSphere();
        });
        return { parts, rest, nodes, length: fit ? fit.length : size.x };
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
export function measureLampAnchors(parts, { headY = 4.05, markerY = 2.35, markerZ = 1.05 } = {}) {
  let maxX = -Infinity;
  let frontTop = -Infinity;
  const each = (fn) => {
    for (const p of parts) {
      const a = p.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) fn(a.getX(i), a.getY(i), a.getZ(i));
    }
  };
  each((x) => (maxX = Math.max(maxX, x)));
  // top of the cab front (ignore the pantograph and roof equipment above 4.8 m)
  each((x, y, z) => {
    if (x > maxX - 1.2 && Math.abs(z) < 0.6 && y < 4.8) frontTop = Math.max(frontTop, y);
  });
  const hy = Math.min(headY, frontTop - 0.2);
  const noseAt = (y, zc, dz) => {
    let best = -Infinity;
    each((x, yy, z) => {
      if (Math.abs(yy - y) < 0.3 && Math.abs(z - zc) < dz) best = Math.max(best, x);
    });
    return Number.isFinite(best) ? best : maxX;
  };
  return {
    head: [noseAt(hy, 0, 0.6) + 0.05, hy, 0],
    markers: [
      [noseAt(markerY, markerZ, 0.35) + 0.05, markerY, markerZ],
      [noseAt(markerY, -markerZ, 0.35) + 0.05, markerY, -markerZ],
    ],
  };
}
