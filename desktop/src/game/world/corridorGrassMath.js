// Pure ring-buffer math & 16-bit height encoding for GPU CorridorGrass.
// Unit-tested in corridorGrass.test.js.

export const S_ROWS = 256;
export const LAT_COLS = 64;
export const S_BEHIND = 30;
export const S_AHEAD = 150;
export const S_SPAN = S_BEHIND + S_AHEAD; // 180 m
export const ROW_STEP = S_SPAN / S_ROWS;
export const LAT_HALF = 45;
export const LAT_SPAN = LAT_HALF * 2; // 90 m
export const COL_STEP = LAT_SPAN / LAT_COLS;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Encode world groundY into 16-bit normalized [hiByte, loByte]. */
export function encodeHeight16(y, yMin, ySpan) {
  const norm = clamp01((y - yMin) / Math.max(1e-3, ySpan));
  const q = Math.round(norm * 65535);
  return [(q >> 8) & 255, q & 255];
}

/** Decode 16-bit [hiByte, loByte] back to world groundY. */
export function decodeHeight16(hi, lo, yMin, ySpan) {
  const q = ((hi & 255) << 8) | (lo & 255);
  return yMin + (q / 65535) * ySpan;
}

/** Wrap any integer row index (positive or negative) into [0, rows - 1]. */
export function wrapRingRow(rowIndex, rows = S_ROWS) {
  return ((rowIndex % rows) + rows) % rows;
}

/** Compute padded elevation bounds [yMin, ySpan] for sub-centimeter 16-bit quantization. */
export function corridorElevationBounds(route, stepM = 40) {
  if (!route || typeof route.heightAt !== 'function') return { yMin: -80, ySpan: 230 };
  const len = Math.max(stepM, route.length ?? 1000);
  let minH = Infinity;
  let maxH = -Infinity;
  for (let s = 0; s <= len; s += stepM) {
    const h = route.heightAt(s);
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }
  if (!Number.isFinite(minH)) return { yMin: -80, ySpan: 230 };
  const yMin = minH - 80;
  const yMax = maxH + 150;
  return { yMin, ySpan: Math.max(100, yMax - yMin) };
}
