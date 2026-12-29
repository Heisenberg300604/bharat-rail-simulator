// The coach you sit in (coach and door views, owner's models) is drawn on its own, so its materials can differ from the same coach
// seen from outside: the window glass does not glow at night (it would hide the view), and the saloon lamps light the walls and berths.
import { onEnvironmentChange } from '../environment.js';

const uSaloon = { value: 0 };
onEnvironmentChange((env) => (uSaloon.value = 0.46 * env.lamps));

/** Everything inside the side walls (coach frame: y up from the rail, z right) gets lamp light in its own colour; a door leaf (open, so inside) all over. */
function lampLit(src, leaf) {
  const m = src.clone();
  m.onBeforeCompile = (shader, renderer) => {
    src.onBeforeCompile.call(src, shader, renderer); // liveries repaint in the shader: keep that
    shader.uniforms.uSaloon = uSaloon;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSolo;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSolo = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSolo;\nuniform float uSaloon;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float inSaloon = ${leaf ? '1.0' : `(1.0 - smoothstep(1.565, 1.58, abs(vSolo.z))) * step(1.29, vSolo.y) * (1.0 - step(3.8, vSolo.y))`};
totalEmissiveRadiance += diffuseColor.rgb * uSaloon * inSaloon * mix(0.7, 1.0, smoothstep(1.3, 3.2, vSolo.y));`);
  };
  m.customProgramCacheKey = () => `${src.customProgramCacheKey()}|solo-lit${leaf ? '-leaf' : ''}`;
  return m;
}

/** The materials for one solo coach: `of(material)` gives its own version (made once), `glass` the see-through ones. */
export function soloMaterials({ lit }) {
  const made = new Map();
  const leaves = new Map();
  const glass = [];
  return {
    glass,
    of(src, leaf = false) {
      const store = leaf ? leaves : made;
      if (store.has(src)) return store.get(src);
      let m = src;
      if (src.userData.bay || Array.isArray(src)) m = src; // the baked saloon has its own light
      else if (src.transparent) {
        m = src.clone();
        m.emissiveIntensity = 0;
        m.userData = { baseOpacity: src.opacity };
        glass.push(m);
      } else if (lit && src.isMeshStandardMaterial && !src.userData.lampIntensity && !/Window|Light|Lamp/.test(src.name)) m = lampLit(src, leaf);
      store.set(src, m);
      return m;
    },
    dispose() {
      for (const store of [made, leaves]) {
        for (const [src, m] of store) if (m !== src) m.dispose();
        store.clear();
      }
    },
  };
}
