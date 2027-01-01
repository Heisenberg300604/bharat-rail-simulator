// Runtime loader for Blender-exported procedural GPU trees (desktop/assets/models/trees/).
// Splits each GLB into paired bark (opaque) + foliage (alpha-cutout) geometries sharing
// identical instanceMatrix buffers and deformed shadow depth materials.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { assetUrl } from '../../assetUrl.js';
import {
  bindTreeAttributes,
  createTreeDeformUniforms,
  createTreeDepthMaterial,
  padTreeCullBounds,
  patchTreeLitMaterial,
} from '../shaders/treeDeformShader.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

const glbCache = new Map();

/** Map route biome id to our procedural GPU tree species roster. */
export function speciesForBiome(biomeId) {
  switch (biomeId) {
    case 'konkan':
    case 'coastal':
    case 'delta':
    case 'odisha':
      return { round: 'neem', tall: 'eucalyptus', palm: 'palm' };
    case 'bengal':
      return { round: 'neem', tall: 'bamboo', palm: 'palm' };
    case 'forest':
      return { round: 'sal_teak', tall: 'bamboo', palm: 'palm' };
    case 'ghats':
      return { round: 'sal_teak', tall: 'pine', palm: 'palm' };
    case 'ravines':
    case 'scrub':
    case 'plateau':
      return { round: 'acacia', tall: 'eucalyptus', palm: 'palm' };
    case 'blacksoil':
    case 'plains':
    default:
      return { round: 'neem', tall: 'eucalyptus', palm: 'palm' };
  }
}

function loadRawGltf(url) {
  if (!glbCache.has(url)) {
    glbCache.set(url, loader.loadAsync(url));
  }
  return glbCache.get(url);
}

/**
 * Load a single procedural tree GLB (`<species>_lod0.glb`) and prepare paired
 * bark + foliage geometries, patched MeshStandardMaterials, and matching depth materials.
 */
export async function loadProceduralTreeSpecies(species, { lod = 0, sharedTime = null, sunDir = null } = {}) {
  const url = assetUrl(`models/trees/${species}_lod${lod}.glb`);
  const gltf = await loadRawGltf(url);
  const uniforms = createTreeDeformUniforms(species);

  // Share engine time & sun direction references when provided
  if (sharedTime) uniforms.uTime = sharedTime;
  if (sunDir) uniforms.uSunDirWorld = sunDir;

  let bark = null;
  let foliage = null;

  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const matName = (obj.material?.name ?? '').toLowerCase();
    const isFol = matName.includes('foliage') || obj.material?.alphaMode === 'MASK' || (obj.material?.alphaTest ?? 0) > 0;

    const geo = obj.geometry.clone();
    geo.applyMatrix4(obj.matrixWorld);
    bindTreeAttributes(geo);
    padTreeCullBounds(geo, uniforms);

    const mat = obj.material.clone();
    patchTreeLitMaterial(mat, uniforms, isFol);
    const depthMaterial = createTreeDepthMaterial(uniforms, isFol ? mat.map ?? null : null);

    const part = { geometry: geo, material: mat, depthMaterial, uniforms };
    if (isFol) foliage = part;
    else bark = part;
  });

  if (!bark || !foliage) {
    throw new Error(`Procedural tree GLB ${species}_lod${lod}.glb must contain both bark and foliage primitives`);
  }

  return {
    species,
    uniforms,
    bark,
    foliage,
    dispose() {
      bark.geometry.dispose();
      bark.material.dispose();
      bark.depthMaterial.dispose();
      foliage.geometry.dispose();
      foliage.material.dispose();
      foliage.depthMaterial.dispose();
    },
  };
}

/**
 * Load all three archetype slots (`round`, `tall`, `palm`) for a given biome.
 */
export async function loadBiomeProceduralTrees(biomeId, opts = {}) {
  const map = speciesForBiome(biomeId);
  const [round, tall, palm] = await Promise.all([
    loadProceduralTreeSpecies(map.round, opts),
    loadProceduralTreeSpecies(map.tall, opts),
    loadProceduralTreeSpecies(map.palm, opts),
  ]);
  return {
    map,
    round,
    tall,
    palm,
    dispose() {
      round.dispose();
      tall.dispose();
      palm.dispose();
    },
  };
}
