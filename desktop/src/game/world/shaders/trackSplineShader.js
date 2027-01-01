// Mainline track spline deformation shader snippet (WebGL2 texelFetch).
// Pack centerline stations into a 2-row RGBA32F DataTexture:
//   row 0: pos.xyz, cantRad
//   row 1: tan.xyz, 0.0

export const TRACK_SPLINE_VERTEX_CHUNK = /* glsl */ `
  attribute float aStartStation;
  uniform sampler2D uSplineTex;
  uniform int uSampleCount;
  uniform float uSegmentLen;

  vec4 fetchInterpolatedRow(float fIdx, int row) {
    int maxIdx = uSampleCount - 1;
    float clamped = clamp(fIdx, 0.0, float(maxIdx));
    int i0 = int(floor(clamped));
    int i1 = min(i0 + 1, maxIdx);
    float t = fract(clamped);
    vec4 v0 = texelFetch(uSplineTex, ivec2(i0, row), 0);
    vec4 v1 = texelFetch(uSplineTex, ivec2(i1, row), 0);
    return mix(v0, v1, t);
  }
`;

export const SLEEPER_LOD_BANDS = Object.freeze({
  FULL_CLIPS_M: 35,
  BARE_SLEEPERS_M: 140,
});

/**
 * Packs a route track line into a 2-row RGBA32F DataTexture for GPU spline deformation:
 *   row 0: (pos.x, pos.y, pos.z, cantRad)
 *   row 1: (tan.x, tan.y, tan.z, 0.0)
 */
export function buildTrackSplineTexture(THREE, line, length, sampleStepM = 5) {
  const safeLen = Math.max(sampleStepM, length || sampleStepM);
  const sampleCount = Math.max(2, Math.ceil(safeLen / sampleStepM) + 1);
  const data = new Float32Array(sampleCount * 2 * 4);
  const p = {};
  const pNext = {};

  for (let i = 0; i < sampleCount; i++) {
    const s = Math.min(safeLen, i * sampleStepM);
    const sNext = Math.min(safeLen, s + 1);
    line.sample(s, p);
    line.sample(sNext, pNext);

    const dx = pNext.x - p.x;
    const dy = (pNext.y ?? p.y ?? 0) - (p.y ?? 0);
    const dz = pNext.z - p.z;
    const invLen = 1 / Math.max(1e-5, Math.hypot(dx, dy, dz));

    const r0 = i * 4;
    data[r0] = p.x;
    data[r0 + 1] = p.y ?? 0;
    data[r0 + 2] = p.z;
    data[r0 + 3] = p.cant ?? 0;

    const r1 = (sampleCount + i) * 4;
    data[r1] = dx * invLen;
    data[r1 + 1] = dy * invLen;
    data[r1 + 2] = dz * invLen;
    data[r1 + 3] = 0;
  }

  const tex = new THREE.DataTexture(data, sampleCount, 2, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { texture: tex, sampleCount, sampleStepM };
}
