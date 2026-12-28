// N3 (docs/NIGHT_PLAN.md): stations that are really lit at night, without real lights.
// When a station is built, every corner of its geometry gets one number, `aLamp`: how much lamp light reaches it (even light under
// a platform roof, a warmer pool round each mast and wall lamp, nothing on top of a roof or behind a building). The station's
// materials add surface colour × aLamp × `stationLamp`, which is exactly 0 by day, in the evening, with Classic scenery and on
// Ultra Low (env.nightFx). Rolling stock standing at a station uses the same idea with the roofed area sent as uniforms.
// Cost: 0 draw calls. How strong each lamp is, is a game assumption (roofed about three times brighter than open).
import * as THREE from 'three';
import { onEnvironmentChange } from './environment.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const COVER = 0.3; // light under a roof on a face turned to the lamps
const MAST_REACH = 17; // m
const WALL_REACH = 9;

/**
 * Lamp light at a point with a normal, in the station frame (x along, y up, z right).
 * light: { roofs: [{ x0, x1, z0, z1, y }], posts: [{ x, y, z, small }] }. Pure (tested).
 */
export function lampLightAt(light, x, y, z, nx, ny, nz) {
  let v = 0;
  for (const r of light.roofs) {
    if (y > r.y + 0.1) continue; // on or above the roof
    const outX = Math.max(r.x0 - x, x - r.x1, 0);
    const outZ = Math.max(r.z0 - z, z - r.z1, 0);
    const spread = clamp01(1 - outX / 9) * clamp01(1 - outZ / 9);
    if (spread <= 0) continue;
    let face = ny < -0.5 ? 0.42 : ny > 0.5 ? 0.62 : 0.55 + 0.45 * clamp01((y - (r.y - 4.6)) / 4); // ceiling (bounced light), floor, walls (brighter near the lamps)
    // beyond the roof's edge only faces turned back towards it are lit
    if (outZ > 0.3) face *= clamp01(0.25 * Math.abs(ny) + (z > r.z1 ? -nz : nz));
    if (outX > 0.3) face *= clamp01(0.5 + 0.5 * (x > r.x1 ? -nx : nx));
    v = Math.max(v, COVER * face * spread * spread);
  }
  for (const p of light.posts) {
    const reach = p.small ? WALL_REACH : MAST_REACH;
    const dx = p.x - x;
    const dy = p.y - y;
    const dz = p.z - z;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    const d = Math.hypot(dx, dy, dz);
    if (d > reach) continue;
    const facing = d < 0.6 ? 1 : clamp01((dx * nx + dy * ny + dz * nz) / d + 0.12);
    const fall = (1 - d / reach) ** 2;
    v += (p.small ? 0.4 : 0.55) * facing * fall;
  }
  return Math.min(1, v);
}

/** Write `aLamp` on a merged station geometry (one byte per corner). */
export function addLampLight(geometry, light) {
  const p = geometry.attributes.position.array;
  const n = geometry.attributes.normal.array;
  const out = new Uint8Array(p.length / 3);
  for (let i = 0; i < out.length; i++) {
    const k = i * 3;
    out[i] = Math.round(255 * lampLightAt(light, p[k], p[k + 1], p[k + 2], n[k], n[k + 1], n[k + 2]));
  }
  geometry.setAttribute('aLamp', new THREE.BufferAttribute(out, 1, true));
  return geometry;
}

/** Brightness of all station lamps: 0 unless the realistic night is on. */
export const stationLamp = { value: 0 };
onEnvironmentChange((env) => {
  stationLamp.value = env.nightFx * env.lamps;
});
const COLOR = 'vec3(0.96, 0.98, 0.93)'; // tubes and LED lamps: cool white

/** Patch a station material (its geometry must have `aLamp`). */
export function litByLamps(material) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uStationLamp = stationLamp;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLamp;\nvarying float vLamp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLamp = aLamp;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLamp;\nuniform float uStationLamp;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${COLOR} * (vLamp * uStationLamp);`);
  };
  material.customProgramCacheKey = () => 'brs-station-lit';
  return material;
}

// ---------------------------------------------------------------- trains and the wayside building model
/** The nearest station, for anything that is not part of its geometry (Station.jsx sets it). World frame. */
const near = {
  uStnPos: { value: new THREE.Vector4(0, -1e5, 0, 0) }, // centre x, platform-roof height, centre z, –
  uStnDir: { value: new THREE.Vector2(1, 0) }, // unit vector along the track (x, z)
  uStnBox: { value: new THREE.Vector4(0, 0, 0, 0) }, // roofed length from/to, platforms' z from/to
};
const spans = new Map(); // station id → { x, y, z, heading, box, s }

/** Tell the trains where a station's roofs are (null = station gone). */
export function setStationSpan(id, span) {
  if (span) spans.set(id, span);
  else spans.delete(id);
}

/** Choose the station nearest to route position `s` (called about once a second). */
export function pickStation(s) {
  let best = null;
  for (const sp of spans.values()) if (!best || Math.abs(sp.s - s) < Math.abs(best.s - s)) best = sp;
  if (!best) {
    near.uStnPos.value.y = -1e5;
    return;
  }
  near.uStnPos.value.set(best.x, best.y, best.z, 0);
  near.uStnDir.value.set(Math.cos(best.heading), Math.sin(best.heading));
  near.uStnBox.value.set(...best.box);
}

const patched = new WeakSet();
/**
 * Rolling stock under a station's lamps: sides turned to the platforms light up while they stand alongside the roof.
 * Worked out per corner in the vertex shader. Keeps the material's own shader patch (liveries). Safe to call twice.
 */
export function litAtStations(material) {
  if (!material || Array.isArray(material) || patched.has(material) || !(material.isMeshStandardMaterial || material.isMeshLambertMaterial) || material.transparent) return material;
  patched.add(material);
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey.call(material);
  material.onBeforeCompile = (sh, renderer) => {
    before.call(material, sh, renderer);
    Object.assign(sh.uniforms, near, { uStationLamp: stationLamp });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vStn;\nuniform float uStationLamp;\nuniform vec4 uStnPos;\nuniform vec2 uStnDir;\nuniform vec4 uStnBox;')
      .replace('#include <project_vertex>', `#include <project_vertex>
vStn = 0.0;
if (uStationLamp > 0.0) {
  vec4 stnP = vec4(transformed, 1.0);
  vec3 stnN = normal;
  #ifdef USE_INSTANCING
    stnP = instanceMatrix * stnP;
    stnN = mat3(instanceMatrix) * stnN;
  #endif
  stnP = modelMatrix * stnP;
  stnN = normalize(mat3(modelMatrix) * stnN);
  vec2 rel = stnP.xz - uStnPos.xz;
  float along = dot(rel, uStnDir);
  float side = dot(rel, vec2(-uStnDir.y, uStnDir.x));
  float low = uStnPos.y - stnP.y; // below the platform roof
  vStn = smoothstep(uStnBox.x - 12.0, uStnBox.x, along) * (1.0 - smoothstep(uStnBox.y, uStnBox.y + 12.0, along))
    * smoothstep(uStnBox.z - 8.0, uStnBox.z - 3.0, side) * (1.0 - smoothstep(uStnBox.w + 3.0, uStnBox.w + 8.0, side))
    * smoothstep(-0.6, 0.8, low) * smoothstep(-4.9, -3.4, -low) * (1.0 - 0.75 * abs(stnN.y)) * 0.25;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vStn;\nuniform float uStationLamp;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${COLOR} * (vStn * uStationLamp);`);
  };
  material.customProgramCacheKey = () => `${key}|stn`;
  material.needsUpdate = true;
  return material;
}
