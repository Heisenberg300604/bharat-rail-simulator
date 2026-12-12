// What the renderer can do, decided once before the <Canvas> is created.
//
// Reversed depth buffer (LIVING_WORLD_PLAN L0, audit P1): the same far-distance
// precision as the old logarithmic depth buffer, but the GPU keeps its early-Z
// test, so pixels hidden behind canopies, walls and trains are skipped instead
// of being fully shaded. Needs EXT_clip_control; without it the game keeps the
// logarithmic depth buffer exactly as before.
import { storage } from './storage.js';

let reversed = null;

function detect() {
  if (typeof document === 'undefined') return false;
  try {
    // escape hatch / A-B testing: localStorage['brs-depth'] = 'log' keeps the old buffer
    if (storage.getItem('brs-depth') === 'log') return false;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    const ok = !!gl.getExtension('EXT_clip_control');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

/** True when the renderer uses a reversed depth buffer (else the logarithmic one). */
export function reversedDepth() {
  if (reversed === null) reversed = detect();
  return reversed;
}

// Note (measured 2026-12-08, Chrome/Metal): polygon offsets keep their usual
// sign with the reversed buffer (negative = towards the camera). Flipping them
// made the platform light pools vanish, so materials keep their original values.
