// Lettering of the blue ICF AC coaches (icf-ac3.glb, icf-ac2.glb; the models are plain): class name in Hindi and English on the front half,
// zone on the rear half, coach letter on the holder in the middle. Texts and places after photos (docs/ASSET_CREDITS.md). One draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEVANAGARI } from '../textures.js';

export const AC_COACH = {
  'icf-blue-ac3': { hindi: 'वातानुकूलित 3 टियर', english: 'A.C. 3 TIER', letter: 'B', x: 5.2 },
  'icf-blue-ac2': { hindi: 'वातानुकूलित 2 टियर', english: 'A.C. 2 TIER', letter: 'A', x: 3.2 },
};
const W = 1024;
const H = 256; // the names; below them 16 cells with the coach numbers
const CELL = 128;
const INK = '#eef3f2';

export function acLettering(key, drop = 0.028) {
  const a = AC_COACH[key];
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H * 2;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const text = (s, x, y, px, font, col = INK, max) => {
    g.font = `bold ${px}px ${font}`;
    g.fillStyle = col;
    g.fillText(s, x, y, max);
  };
  const latin = 'Helvetica, Arial, sans-serif';
  text(a.hindi, 300, 76, 92, DEVANAGARI, INK, 570);
  text(a.english, 300, 192, 84, latin, INK, 570);
  text('उ रे', 720, 76, 88, DEVANAGARI, INK, 200);
  text('N R', 720, 192, 84, latin, INK, 200);
  for (let k = 0; k < 16; k++) {
    const x = (k % 8) * CELL;
    const y = H + Math.floor(k / 8) * CELL;
    g.fillStyle = '#f2f0e6';
    g.fillRect(x + 16, y, 96, 128);
    text(`${a.letter}${k + 1}`, x + 64, y + 68, 66, latin, '#b3201c', 86);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const geos = [];
  // [pixel box, metres wide, x along the coach, height above the rail, distance from the centre line]
  const put = ([x0, y0, x1, y1], w, x, y, z) => {
    for (const side of [1, -1]) {
      const geo = new THREE.PlaneGeometry(w, (w * (y1 - y0)) / (x1 - x0));
      [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].forEach(([px, py], i) => geo.attributes.uv.setXY(i, px / W, 1 - py / (2 * H)));
      if (side < 0) geo.rotateY(Math.PI);
      geos.push(geo.translate(x, y - drop, side * z));
    }
  };
  put([0, 0, 600, H], 1.2, a.x, 3.13, 1.627);
  put([610, 0, 830, H], 0.44, -3.4, 3.13, 1.627);
  put([16, H, 112, H + CELL], 0.15, 0, 2.95, 1.643);
  const geometry = mergeGeometries(geos, false);
  geos.forEach((q) => q.dispose());
  geometry.userData.numbered = true; // each InstancedMesh gets its own `aNo` (numberedGeometry)
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.55, metalness: 0, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0 });
  material.name = 'AcLettering';
  // the plate shows its own coach's number: B1, B2, B3 …
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = `attribute float aNo;\n${sh.vertexShader}`.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      if (uv.y < 0.501 && normal.z != 0.0 && abs(position.x) < 0.2) {
        vec2 cell = vec2(mod(aNo, 8.0) * 0.125, -floor(aNo / 8.0) * 0.25);
        vMapUv += cell;
        vEmissiveMapUv += cell;
      }`,
    );
  };
  material.customProgramCacheKey = () => 'brs-ac-lettering';
  return { geometry, material };
}

/** The lettering geometry for one InstancedMesh: same buffers, plus its own coach number (counted from 0) per instance, written by Train.jsx pushSlot. */
export function numberedGeometry(geometry, count) {
  const g = new THREE.BufferGeometry();
  g.setIndex(geometry.index);
  for (const [name, a] of Object.entries(geometry.attributes)) g.setAttribute(name, a);
  g.setAttribute('aNo', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  g.boundingBox = geometry.boundingBox;
  g.boundingSphere = geometry.boundingSphere;
  return g;
}
