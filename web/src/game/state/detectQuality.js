// Pick a sensible default graphics preset from the GPU name the browser reports.
// Apple Silicon and discrete NVIDIA/AMD GPUs → high; Intel Iris Xe/Arc → medium;
// Intel UHD, integrated Radeon and unknown/masked GPUs → low; phones/tablets
// (Mali, Adreno, PowerVR), old Intel HD, software rendering and 2 GB / 2-core
// machines → ultraLow. Only a first visit uses this (the choice is saved); the
// player can always change it.

/** Pure: preset id for a renderer string and the machine's memory (GB) / CPU cores. */
export function qualityFor(renderer, { memoryGb, cores } = {}) {
  const n = String(renderer || '').toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(n)) return 'ultraLow';
  if ((memoryGb && memoryGb <= 2) || (cores && cores <= 2)) return 'ultraLow';
  if (/mali|adreno|powervr|videocore/.test(n)) return 'ultraLow';
  if (/apple m\d|apple gpu|nvidia|geforce|rtx|gtx|quadro|radeon rx|radeon pro/.test(n)) return 'high';
  if (/iris xe|arc/.test(n)) return 'medium';
  // older Intel "HD Graphics" (HD 4000–630); UHD (620/630 and newer) stays on low
  if (/\bhd graphics\b/.test(n) && !/uhd/.test(n)) return 'ultraLow';
  return 'low'; // Intel UHD/Iris, integrated Radeon (Vega / "Radeon Graphics"), masked or unknown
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
