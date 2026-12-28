// Where scenery may stand, in route coordinates (s along the line, lat +left).
// Shared by the classic scenery (sceneryGen.js) and the rich scenery
// (richScenery.js) so both keep off yards, bridges, tunnel mouths, roads and water.
//
// Pure: nothing is read from the live route bindings. Everything comes in
// through createPlacement(ctx):
//   routeDef     the built route (buildRoute output): stations, road,
//                levelCrossings, tunnels, bridges
//   route        routeDef.geometry: sample(s, out) → { x, z, y, heading, lx, lz }
//   terrain      world/terrain.js object: groundY, underwater, underwaterAt, row, surfaceAt
//   branchLines  trackLayout.branchLines (junction branches), [] if none
// The road maths mirrors roadLayout.js, which reads the live bindings.

export const ROAD_END_VEER = 420; // metres over which the highway curves away at each end
export const CROSS_FROM = 300; // cross roads: village side (lateral +)
export const CROSS_TO = -260; // far side
export const CROSS_HALF_WIDTH = 3.8;

const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// corners: centre, then (−,−) (+,−) (−,+) (+,+) — the order decides which wet corner returns first
const FP_I = [0, -1, 1, -1, 1];
const FP_J = [0, -1, -1, 1, 1];

/** Warm urban sky-glow factor (0..1) near stations for realistic night (NIGHT_PLAN N6). */
export function cityGlowAt(s, stations = []) {
  let g = 0;
  for (const st of stations) {
    const strength = st.size !== 'major' ? 0.2 : !st.category || /^NSG-?[12]$/i.test(st.category) ? 1 : 0.6;
    const reach = st.size === 'major' ? 2600 : 900;
    g = Math.max(g, strength * Math.exp(-(((s - st.centerS) / reach) ** 2)));
  }
  return g;
}

export function createPlacement(ctx) {
  const { routeDef, route, terrain: T } = ctx;
  const stations = routeDef.stations ?? [];
  const tunnels = routeDef.tunnels ?? [];
  const bridges = routeDef.bridges ?? [];
  const road = routeDef.road ?? null;
  const crossings = routeDef.levelCrossings ?? [];
  const branches = ctx.branchLines ?? [];
  const p = {};

  /** Within 14 m of a junction branch line (Bharat Network). */
  const onBranch = (s, lat) => branches.some((l) => s > l.from - 10 && s < l.to + 10 && Math.abs(lat - l.offsetAt(s)) < 14);

  const inStationYard = (s, lat) =>
    stations.some((st) => s > st.platformStart - 450 && s < st.platformEnd + 450 && lat < (st.clearLeft ?? 55) && lat > -(st.clearRight ?? 60)) ||
    (branches.length > 0 && onBranch(s, lat));

  /** 1 inside a town (around big stations), smaller for halts, 0 in the country. */
  const townAt = (s) => {
    let t = 0;
    for (const st of stations) {
      const r = st.size === 'major' ? 1400 : 600;
      if (Math.abs(s - st.centerS) < r) t = Math.max(t, st.size === 'major' ? 1 : 0.6);
    }
    return t;
  };

  const onBridgeOrPortal = (s, lat) =>
    bridges.some((b) => s > b.from - 30 && s < b.to + 30 && Math.abs(lat - (b.lat ?? 0)) < 26) ||
    tunnels.some((t) => (Math.abs(s - t.from) < 40 || Math.abs(s - t.to) < 40) && Math.abs(lat) < 30);

  /** True if (s, lat) is over a tunnel bore or on a track-carrying bridge (no lineside clutter there). */
  const overTunnelOrBridge = (s) =>
    tunnels.some((t) => s > t.from - 60 && s < t.to + 60) || bridges.some((b) => b.track !== false && s > b.from - 40 && s < b.to + 40);

  /** World position + the yaw that lines an object up with the track there. */
  const place = (s, lat) => {
    route.sample(s, p);
    return { x: p.x + p.lx * lat, z: p.z + p.lz * lat, yaw: -p.heading };
  };

  /** Ground under a w (along s) × d (across) footprint: { min, max }, or null if any corner is wet. */
  const footprint = (s, lat, w, d) => {
    // the five corners share three rows (s − w/2, s, s + w/2): build each row once
    let r0 = null;
    let rm = null;
    let rp = null;
    let min = Infinity;
    let max = -Infinity;
    for (let k = 0; k < 5; k++) {
      const i = FP_I[k];
      const j = FP_J[k];
      const ss = s + (i * w) / 2;
      const ll = lat + (j * d) / 2;
      const c = i === 0 ? (r0 ??= T.row(ss)) : i < 0 ? (rm ??= T.row(ss)) : (rp ??= T.row(ss));
      if (T.underwaterAt(c, ll)) return null;
      const h = T.surfaceAt(c, ll);
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
    return { min, max };
  };

  /** Highway centre-line offset from the track: 32 m, curving away at the ends. */
  const highwayOffset = (s) => {
    if (!road) return Infinity;
    return road.lateral + 360 * (smoothstep(road.from, road.from - ROAD_END_VEER, s) + smoothstep(road.to, road.to + ROAD_END_VEER, s));
  };

  /** Lateral span [lo, hi] of a level crossing's cross road, clipped away from station platforms. */
  const crossRoadSpan = (lc) => {
    const nearStation = stations.some((st) => lc.s > st.platformStart - 120 && lc.s < st.platformEnd + 120);
    return nearStation ? [CROSS_TO * 0.5, CROSS_FROM * 0.5] : [CROSS_TO, CROSS_FROM];
  };

  /** Clearance (metres) between a round object of `radius` at (s, lat) and the nearest road edge. */
  const roadClearance = (s, lat, radius = 0) => {
    let best = Infinity;
    if (road && s > road.from - ROAD_END_VEER && s < road.to + ROAD_END_VEER) {
      best = Math.min(best, Math.abs(lat - highwayOffset(s)) - road.width / 2 - radius);
    }
    for (const lc of crossings) {
      const [lo, hi] = crossRoadSpan(lc);
      if (lat > lo - radius && lat < hi + radius) best = Math.min(best, Math.abs(s - lc.s) - CROSS_HALF_WIDTH - radius);
    }
    return best;
  };

  /** True if a footprint of `radius` (plus a verge) at (s, lat) would touch a road. */
  const onRoad = (s, lat, radius = 0, verge = 2.5) => roadClearance(s, lat, radius) < verge;

  return { inStationYard, townAt, onBridgeOrPortal, overTunnelOrBridge, place, footprint, highwayOffset, crossRoadSpan, roadClearance, onRoad };
}
