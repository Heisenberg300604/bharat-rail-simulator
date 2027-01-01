import * as THREE from 'three';

function wrapMod(n, period) {
  return ((n % period) + period) % period;
}

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoisePeriodic(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3.0 - 2.0 * fx);
  const sy = fy * fy * (3.0 - 2.0 * fy);

  const px0 = wrapMod(x0, period);
  const py0 = wrapMod(y0, period);
  const px1 = wrapMod(x0 + 1, period);
  const py1 = wrapMod(y0 + 1, period);

  const n00 = hash2(px0, py0, seed);
  const n10 = hash2(px1, py0, seed);
  const n01 = hash2(px0, py1, seed);
  const n11 = hash2(px1, py1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbmPeriodic(u, v, basePeriod, octaves, seed) {
  let sum = 0.0;
  let amp = 0.5;
  let norm = 0.0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoisePeriodic(u, v, period, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function ridgedPeriodic(u, v, basePeriod, octaves, seed) {
  let sum = 0.0;
  let amp = 0.5;
  let norm = 0.0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const n = valueNoisePeriodic(u, v, period, seed + o * 47);
    const r = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += r * r * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function worleyPeriodic(u, v, cells, seed) {
  const x = u * cells;
  const y = v * cells;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let minDistSq = 999.0;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx;
      const ny = cy + dy;
      const wx = wrapMod(nx, cells);
      const wy = wrapMod(ny, cells);
      const px = nx + hash2(wx, wy, seed);
      const py = ny + hash2(wx, wy, seed + 17);
      const ddx = px - x;
      const ddy = py - y;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < minDistSq) minDistSq = d2;
    }
  }
  return Math.max(0.0, 1.0 - Math.sqrt(minDistSq));
}

export function createFractalNoiseLut(size = 512) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      const rLow = fbmPeriodic(u, v, 4, 4, 11);
      const gHigh = fbmPeriodic(u, v, 16, 4, 53);
      const bCell = worleyPeriodic(u, v, 12, 97);
      const aRidge = ridgedPeriodic(u, v, 8, 4, 139);

      data[idx] = Math.round(rLow * 255);
      data[idx + 1] = Math.round(gHigh * 255);
      data[idx + 2] = Math.round(bCell * 255);
      data[idx + 3] = Math.round(aRidge * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}
