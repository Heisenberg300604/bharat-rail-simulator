// Pick a sensible default graphics preset from the GPU name the browser reports
// (WEBGL_debug_renderer_info, e.g. "ANGLE (NVIDIA, NVIDIA GeForce GT 710 (0x0000128B) Direct3D11 ...)").
// The name is parsed into vendor, family and model number, and the model number
// decides (never a loose substring), so "GTX 1650" is medium and "GTX 1660" high.
//
//   ultraLow  software renderers, phones/tablets (Mali, Adreno, PowerVR), old Intel HD,
//             and machines with ≤ 2 GB RAM or ≤ 2 cores
//   low       Intel UHD / Iris Plus, integrated Radeon / Vega, Radeon Pro, unknown or masked GPUs
//   medium    GT 710–740 / GT 1030, MX110–550, GTX 650–780 / 950–960 / 1050 / 1630–1650,
//             RX 550–560 / 6400–6500, Intel Iris Xe and Arc
//   high      GTX 970–980 / 1060–1080 / 1660+, RTX 2060+ and RTX 3050/3060, 4050/4060, 5050/5060,
//             RX 570–590 / 5500–5700 / 6600–6750 / 7600 / 9060, Apple M1–M4
//   ultra     RTX 3070+ / 4070+ / 5070+ (incl. Laptop), RX 6800–6950 / 7700+ / 9070+,
//             Apple M Pro / Max / Ultra
// Only a first visit uses this (the choice is saved); the player can always change it.

/**
 * Pure: split a renderer string into { vendor, family, model, tier }.
 * vendor: 'software' | 'mobile' | 'apple' | 'nvidia' | 'amd' | 'intel' | 'unknown'
 * model:  the model number (e.g. 710 for "GT 710", 6600 for "RX 6600"), or null
 * tier:   Apple chip tier 'base' | 'pro' | 'max' | 'ultra', else null
 */
export function parseGpu(renderer) {
  // "(TM)" and "(R)" marks are noise: "Radeon(TM) Graphics" → "radeon graphics"
  const n = String(renderer || '').toLowerCase().replace(/\((tm|r)\)/g, ' ').replace(/\s+/g, ' ');
  const out = { vendor: 'unknown', family: null, model: null, tier: null };
  let m;
  if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(n)) return { ...out, vendor: 'software' };
  if (/mali|adreno|powervr|videocore/.test(n)) return { ...out, vendor: 'mobile' };
  if ((m = /\bapple (m\d+)(?: (pro|max|ultra))?/.exec(n))) {
    return { vendor: 'apple', family: 'm', model: Number(m[1].slice(1)), tier: m[2] ?? 'base' };
  }
  if (/\bapple gpu\b/.test(n)) return { ...out, vendor: 'apple', family: 'gpu', tier: 'base' };
  if ((m = /\b(rtx|gtx|gt|mx|quadro)\s*(\d{3,4})(?!\d)/.exec(n))) {
    return { vendor: 'nvidia', family: m[1], model: Number(m[2]), tier: null };
  }
  if (/\bquadro\b/.test(n)) return { ...out, vendor: 'nvidia', family: 'quadro' };
  if ((m = /\brx\s*(\d{3,4})(?!\d)/.exec(n))) return { vendor: 'amd', family: 'rx', model: Number(m[1]), tier: null };
  if (/\brx\s*vega\b/.test(n)) return { ...out, vendor: 'amd', family: 'rx-vega' };
  if (/\bradeon\b|\bvega\b/.test(n)) return { ...out, vendor: 'amd', family: 'igpu' }; // "Radeon Graphics", "Vega 8", "Radeon 680M", "Radeon Pro"
  if (/\barc\b/.test(n)) return { ...out, vendor: 'intel', family: 'arc' };
  if (/iris xe/.test(n)) return { ...out, vendor: 'intel', family: 'iris-xe' };
  if (/\buhd\b/.test(n)) return { ...out, vendor: 'intel', family: 'uhd' };
  if (/\biris\b/.test(n)) return { ...out, vendor: 'intel', family: 'iris' };
  if (/\bhd graphics\b/.test(n)) return { ...out, vendor: 'intel', family: 'hd' };
  if (/\bintel\b/.test(n)) return { ...out, vendor: 'intel', family: 'other' };
  return out;
}

/** The preset for a parsed GPU (see parseGpu). */
function tierFor(g) {
  const m = g.model;
  switch (g.vendor) {
    case 'apple':
      return g.tier === 'pro' || g.tier === 'max' || g.tier === 'ultra' ? 'ultra' : 'high';
    case 'nvidia':
      if (g.family === 'mx') return 'medium';
      if (g.family === 'gt') return [710, 720, 730, 740, 1030].includes(m) ? 'medium' : 'low';
      if (g.family === 'gtx') {
        if (m >= 650 && m <= 780) return 'medium';
        if (m >= 950 && m <= 960) return 'medium';
        if (m >= 970 && m <= 980) return 'high';
        if (m === 1050) return 'medium';
        if (m >= 1060 && m <= 1080) return 'high';
        if (m === 1630 || m === 1650) return 'medium';
        if (m >= 1660) return 'high';
        return 'low';
      }
      if (g.family === 'rtx') {
        // RTX 30/40/50 series: x070 and up is ultra; x050 and x060 stay high. RTX 20xx is high.
        const series = Math.floor(m / 1000);
        if (series >= 3 && series <= 5 && m % 1000 >= 70) return 'ultra';
        return 'high';
      }
      return 'low';
    case 'amd':
      if (g.family === 'rx-vega') return 'high';
      if (g.family !== 'rx') return 'low'; // integrated Radeon / Vega, Radeon Pro, unknown
      if (m >= 6800 && m < 7000) return 'ultra'; // RX 6800, 6900, 6950
      if (m >= 6600 && m <= 6750) return 'high';
      if (m >= 6400 && m <= 6500) return 'medium';
      if (m >= 5500 && m <= 5700) return 'high';
      if (m >= 570 && m <= 590) return 'high';
      if (m >= 550 && m <= 560) return 'medium';
      if (m === 7600 || m === 9060) return 'high';
      if (m >= 7700 && m <= 7900) return 'ultra';
      if (m >= 9070) return 'ultra';
      return 'medium'; // older or unlisted RX cards: the conservative choice
    case 'intel':
      if (g.family === 'arc' || g.family === 'iris-xe') return 'medium';
      if (g.family === 'hd') return 'ultraLow'; // HD 4000–630 class (UHD is matched first below)
      return 'low'; // UHD, Iris Plus, other
    default:
      return 'low'; // unknown or masked
  }
}

/** Pure: preset id for a renderer string and the machine's memory (GB) / CPU cores. */
export function qualityFor(renderer, { memoryGb, cores } = {}) {
  const g = parseGpu(renderer);
  if (g.vendor === 'software') return 'ultraLow';
  if ((memoryGb && memoryGb <= 2) || (cores && cores <= 2)) return 'ultraLow';
  if (g.vendor === 'mobile') return 'ultraLow';
  return tierFor(g);
}

export function detectQuality() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const hw = { memoryGb: nav.deviceMemory, cores: nav.hardwareConcurrency };
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return 'ultraLow';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return qualityFor(name, hw);
  } catch {
    return qualityFor('', hw);
  }
}
