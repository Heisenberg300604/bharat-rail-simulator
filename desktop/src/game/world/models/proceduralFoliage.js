// Runtime loader for Blender-exported procedural shrubs & grass tufts (desktop/assets/models/foliage/).
// Keeps the geometry indexed/non-indexed with `aBladeT` populated from UV.y so GPU wind and
// train slipstream bend smoothly from ground base (0) to tips (1).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { assetUrl } from '../../assetUrl.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

export function grassTypeForBiome(biomeId) {
  switch (biomeId) {
    case 'ravines':
    case 'scrub':
    case 'coastal':
      return 'dry_scrub_tuft';
    case 'ghats':
    case 'forest':
    case 'bengal':
    case 'konkan':
    case 'delta':
    case 'odisha':
      return 'tall_corridor_weeds';
    default:
      return 'short_verge_grass';
  }
}

export function shrubTypeForBiome(biomeId) {
  switch (biomeId) {
    case 'ravines':
    case 'scrub':
    case 'plateau':
      return 'thorny_scrub';
    case 'konkan':
    case 'coastal':
    case 'delta':
    case 'odisha':
      return 'bougainvillea';
    case 'bengal':
      return 'tall_reed_clump';
    default:
      return 'lantana';
  }
}

function loadRaw(url) {
  if (!cache.has(url)) cache.set(url, loader.loadAsync(url));
  return cache.get(url);
}

/**
 * Load a single foliage GLB (`<name>.glb`) and return { geometry, map, dispose }.
 * Populates `aBladeT` from `uv.y` (0 at ground root -> 1 at tip).
 */
export async function loadFoliageAsset(name) {
  const gltf = await loadRaw(assetUrl(`models/foliage/${name}.glb`));
  let found = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((obj) => {
    if (found || !obj.isMesh || !obj.geometry) return;
    const geo = obj.geometry.clone();
    geo.applyMatrix4(obj.matrixWorld);

    const uvAttr = geo.getAttribute('uv');
    const count = geo.getAttribute('position').count;
    const bladeT = new Float32Array(count);
    if (uvAttr) {
      for (let i = 0; i < count; i++) {
        bladeT[i] = Math.max(0, Math.min(1, uvAttr.getY(i)));
      }
    }
    geo.setAttribute('aBladeT', new THREE.BufferAttribute(bladeT, 1));

    const map = obj.material?.map ?? null;
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.needsUpdate = true;
    }
    found = { name, geometry: geo, map, dispose: () => geo.dispose() };
  });

  if (!found) {
    throw new Error(`Foliage GLB ${name}.glb contained no mesh`);
  }
  return found;
}
