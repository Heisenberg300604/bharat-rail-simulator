// One switch for rough, non-metal world surfaces (ground, ballast, sleepers,
// walls, trees, roads): with the graphics preset's `cheapMaterials` on, they
// are drawn with MeshLambertMaterial instead of MeshStandardMaterial.
// Lambert in three r187 still gets fog, maps, vertex colours, emissive,
// shadows and `scene.environment` diffuse light, but skips the GGX specular
// per light: about 25-45 % less work per pixel, very slightly duller.
// `cheap` false/undefined = exactly the old MeshStandardMaterial.
// Keep Standard for anything metallic or shiny (rail heads, steel, roofs with
// metalness, water, glass, GLB paint).
import * as THREE from 'three';

export function litMaterial(params = {}, cheap = false) {
  if (!cheap) return new THREE.MeshStandardMaterial(params);
  // Lambert has no roughness/metalness. envMapIntensity is kept: Lambert has it too, and with
  // scene.environment (no own envMap) r187 uses scene.environmentIntensity for both classes.
  const { roughness, metalness, ...rest } = params; // eslint-disable-line no-unused-vars
  return new THREE.MeshLambertMaterial(rest);
}

/** The preset's flag as a plain boolean (safe as a memo dependency). */
export const cheapFor = (quality) => !!quality?.cheapMaterials;
