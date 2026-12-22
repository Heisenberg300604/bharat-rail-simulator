// Where scenery may stand, in route coordinates (s along the line, lat +left).
// Shared by the classic scenery (Scenery.jsx) and the rich scenery
// (richScenery.js) so both keep off yards, bridges, tunnel mouths and water.
import { STATIONS, TUNNELS, BRIDGES } from '../config/gameConfig.js';
import { route } from '../state/gameStore.js';
import { terrain } from './terrain.js';
import { branchLines } from './trackLayout.js';

/** Within 14 m of a junction branch line (Bharat Network). */
const onBranch = (s, lat) => branchLines.some((l) => s > l.from - 10 && s < l.to + 10 && Math.abs(lat - l.offsetAt(s)) < 14);

export const inStationYard = (s, lat) => STATIONS.some((st) => s > st.platformStart - 450 && s < st.platformEnd + 450 && lat < (st.clearLeft ?? 55) && lat > -(st.clearRight ?? 60)) || (branchLines.length > 0 && onBranch(s, lat));

/** 1 inside a town (around big stations), smaller for halts, 0 in the country. */
export const townAt = (s) => {
  let t = 0;
  for (const st of STATIONS) {
    const r = st.size === 'major' ? 1400 : 600;
    if (Math.abs(s - st.centerS) < r) t = Math.max(t, st.size === 'major' ? 1 : 0.6);
  }
  return t;
};

/**
 * How much a city lights the night sky at `s`, 0..1 (docs/NIGHT_PLAN.md N6): strongest over the biggest stations, reaching a few km
 * past the town. Strengths and reach are game assumptions.
 */
export function cityGlowAt(s, stations = STATIONS) {
  let g = 0;
  for (const st of stations) {
    const strength = st.size !== 'major' ? 0.2 : !st.category || /^NSG-?[12]$/i.test(st.category) ? 1 : 0.6;
    const reach = st.size === 'major' ? 2600 : 900;
    g = Math.max(g, strength * Math.exp(-(((s - st.centerS) / reach) ** 2)));
  }
  return g;
}

export const onBridgeOrPortal = (s, lat) =>
  BRIDGES.some((b) => s > b.from - 30 && s < b.to + 30 && Math.abs(lat - (b.lat ?? 0)) < 26) || TUNNELS.some((t) => (Math.abs(s - t.from) < 40 || Math.abs(s - t.to) < 40) && Math.abs(lat) < 30);

/** True if (s, lat) is over a tunnel bore or on a track-carrying bridge (no lineside clutter there). */
export const overTunnelOrBridge = (s) => TUNNELS.some((t) => s > t.from - 60 && s < t.to + 60) || BRIDGES.some((b) => b.track !== false && s > b.from - 40 && s < b.to + 40);

const _p = {};
/** World position + the yaw that lines an object up with the track there. */
export function place(s, lat) {
  route.sample(s, _p);
  return { x: _p.x + _p.lx * lat, z: _p.z + _p.lz * lat, yaw: -_p.heading };
}

/** Ground under a w (along s) × d (across) footprint: { min, max }, or null if any corner is wet. */
export function footprint(s, lat, w, d) {
  // the five corners share three rows (s − w/2, s, s + w/2): build each row once
  // (terrain.row is the costly part; the result is identical to groundY/underwater)
  const T = terrain;
  let r0 = null, rm = null, rp = null;
  let min = Infinity;
  let max = -Infinity;
  for (let k = 0; k < 5; k++) {
    const i = FP_I[k], j = FP_J[k];
    const ss = s + (i * w) / 2;
    const ll = lat + (j * d) / 2;
    const c = i === 0 ? (r0 ??= T.row(ss)) : i < 0 ? (rm ??= T.row(ss)) : (rp ??= T.row(ss));
    if (T.underwaterAt(c, ll)) return null;
    const h = T.surfaceAt(c, ll);
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  return { min, max };
}
// corners: centre, then (−,−) (+,−) (−,+) (+,+) — the order decides which wet corner returns first
const FP_I = [0, -1, 1, -1, 1];
const FP_J = [0, -1, -1, 1, 1];
