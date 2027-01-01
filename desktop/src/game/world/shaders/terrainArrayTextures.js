import * as THREE from 'three';

/**
 * Packs equal-sized RGBA Uint8Array buffers into a filtered WebGL2 DataArrayTexture.
 * albedoH: RGB = albedo, A = grayscale height (for height-contrast blending)
 * normalRA: RG = tangent normal XY, B = roughness, A = ambient occlusion
 */
export function buildDataArrayTexture(renderer, layersUint8, size, isSRGB) {
  const depth = layersUint8.length;
  const stride = size * size * 4;
  const packed = new Uint8Array(stride * depth);

  for (let i = 0; i < depth; i++) {
    packed.set(layersUint8[i], i * stride);
  }

  const tex = new THREE.DataArrayTexture(packed, size, size, depth);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function layerHash(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Generates 5 tileable RGBA layer pairs (albedoH + normalRA) for WebGL2 DataArrayTexture:
 * 0 = ballast, 1 = embankment gravel, 2 = dry soil, 3 = scrub grass, 4 = slope rock.
 */
export function createProceduralTerrainLayerBuffers(size = 128) {
  const palette = [
    { base: [122, 118, 112], rough: 235, ao: 215, amp: 28, seed: 11 }, // ballast
    { base: [148, 136, 118], rough: 225, ao: 220, amp: 24, seed: 23 }, // embankment
    { base: [152, 132, 98], rough: 230, ao: 228, amp: 20, seed: 37 },  // dry soil
    { base: [104, 124, 74], rough: 220, ao: 224, amp: 22, seed: 53 },  // scrub grass
    { base: [118, 114, 108], rough: 238, ao: 205, amp: 32, seed: 71 }, // slope rock
  ];
  const albedoH = [];
  const normalRA = [];

  for (const p of palette) {
    const aBuf = new Uint8Array(size * size * 4);
    const nBuf = new Uint8Array(size * size * 4);
    const hGrid = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n1 = layerHash(x, y, p.seed);
        const n2 = layerHash(x >> 1, y >> 1, p.seed + 7);
        const h = n1 * 0.45 + n2 * 0.55;
        const idx = y * size + x;
        hGrid[idx] = h;
        const o = idx * 4;
        const delta = (h - 0.5) * p.amp * 2;
        aBuf[o] = Math.max(0, Math.min(255, Math.round(p.base[0] + delta)));
        aBuf[o + 1] = Math.max(0, Math.min(255, Math.round(p.base[1] + delta)));
        aBuf[o + 2] = Math.max(0, Math.min(255, Math.round(p.base[2] + delta)));
        aBuf[o + 3] = Math.round(h * 255);
      }
    }

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const hL = hGrid[y * size + ((x - 1 + size) % size)];
        const hR = hGrid[y * size + ((x + 1) % size)];
        const hD = hGrid[((y - 1 + size) % size) * size + x];
        const hU = hGrid[((y + 1) % size) * size + x];
        const nx = (hL - hR) * 1.4;
        const ny = (hD - hU) * 1.4;
        const o = (y * size + x) * 4;
        nBuf[o] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
        nBuf[o + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
        nBuf[o + 2] = p.rough;
        nBuf[o + 3] = p.ao;
      }
    }

    albedoH.push(aBuf);
    normalRA.push(nBuf);
  }

  return { albedoH, normalRA, size };
}
