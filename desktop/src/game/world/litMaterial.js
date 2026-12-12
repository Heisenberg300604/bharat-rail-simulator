// One switch for rough, non-metal world surfaces (ground, ballast, sleepers,
// walls, trees, roads): with the graphics preset's `cheapMaterials` on, they
// are drawn with MeshLambertMaterial instead of MeshStandardMaterial.
// Lambert in three r187 still gets fog, maps, vertex colours, emissive,
// shadows and `scene.environment` diffuse light, but skips the GGX specular
// per light: about 25-45 % less work per pixel, very slightly duller.
// `cheap` false/undefined = exactly the old MeshStandardMaterial.
// Keep Standard for anything metallic or shiny (rail heads, steel, roofs with
// metalness, water, glass, GLB paint).
//
// Optional third argument `opts` (only read when `cheap` is false; no opts =
// exactly the old material):
//   pbr        true = clearcoat (params.clearcoat / clearcoatRoughness) becomes
//              MeshPhysicalMaterial; false = clearcoat params are ignored.
//              Caller passes it from the preset key `pbr` (High/Ultra).
//   wet        true = monsoon wet sheen: roughness is lowered while `wetUniform`
//              is raised (Weather drives it from envState.rain when the preset's
//              `wetSheen` is on). Draw-call cost: none; one shared uniform.
// Clearcoat roughly doubles the specular cost, so only the player's loco and
// coaches within the LOD distance should ask for it.
import * as THREE from 'three';

/** Shared 0 (dry) .. 1 (soaked) value for every material built with `wet: true`. */
export const wetUniform = { value: 0 };

export function litMaterial(params = {}, cheap = false, opts = null) {
  if (!cheap) {
    if (!opts) return new THREE.MeshStandardMaterial(params);
    const { clearcoat, clearcoatRoughness, ...base } = params;
    const mat =
      opts.pbr && clearcoat !== undefined
        ? new THREE.MeshPhysicalMaterial({ ...base, clearcoat, clearcoatRoughness: clearcoatRoughness ?? 0.3 })
        : new THREE.MeshStandardMaterial(opts.pbr ? base : params);
    if (opts.wet) {
      // a fixed cache key: every wet material shares one compiled program per base shader
      mat.customProgramCacheKey = () => 'wet';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWet = wetUniform;
        shader.fragmentShader =
          'uniform float uWet;\n' +
          shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor *= mix( 1.0, 0.4, uWet );');
      };
    }
    return mat;
  }
  // Lambert has no roughness/metalness. envMapIntensity is kept: Lambert has it too, and with
  // scene.environment (no own envMap) r187 uses scene.environmentIntensity for both classes.
  const { roughness, metalness, clearcoat, clearcoatRoughness, ...rest } = params; // eslint-disable-line no-unused-vars
  return new THREE.MeshLambertMaterial(rest);
}

/** The preset's flag as a plain boolean (safe as a memo dependency). */
export const cheapFor = (quality) => !!quality?.cheapMaterials;
