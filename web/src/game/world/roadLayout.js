// Where the roads are, in route coordinates (s along the line, lateral +left).
// Shared by the road builder (Road.jsx) and the scenery placer, so trees,
// buildings and fields are never put on a road.
import { ROAD, LEVEL_CROSSINGS, STATIONS } from '../config/gameConfig.js';

export const ROAD_END_VEER = 420; // metres over which the highway curves away at each end
export const CROSS_FROM = 300; // cross roads: village side (lateral +)
export const CROSS_TO = -260; // far side
export const CROSS_HALF_WIDTH = 3.8;

const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Highway centre-line offset from the track: 32 m, curving away at the ends. */
export function highwayOffset(s) {
  if (!ROAD) return Infinity;
  return ROAD.lateral + 360 * (smoothstep(ROAD.from, ROAD.from - ROAD_END_VEER, s) + smoothstep(ROAD.to, ROAD.to + ROAD_END_VEER, s));
}

/** Lateral span [lo, hi] of a level crossing's cross road, clipped away from station platforms. */
export function crossRoadSpan(lc) {
  const nearStation = STATIONS.some((st) => lc.s > st.platformStart - 120 && lc.s < st.platformEnd + 120);
  return nearStation ? [CROSS_TO * 0.5, CROSS_FROM * 0.5] : [CROSS_TO, CROSS_FROM];
}

/**
 * Clearance (metres) between a round object of `radius` at (s, lat) and the
 * nearest road edge. Negative → it would sit on a road.
 */
export function roadClearance(s, lat, radius = 0) {
  let best = Infinity;
  if (ROAD && s > ROAD.from - ROAD_END_VEER && s < ROAD.to + ROAD_END_VEER) {
    best = Math.min(best, Math.abs(lat - highwayOffset(s)) - ROAD.width / 2 - radius);
  }
  for (const lc of LEVEL_CROSSINGS) {
    const [lo, hi] = crossRoadSpan(lc);
    if (lat > lo - radius && lat < hi + radius) best = Math.min(best, Math.abs(s - lc.s) - CROSS_HALF_WIDTH - radius);
  }
  return best;
}

/** True if a footprint of `radius` (plus a verge) at (s, lat) would touch a road. */
export function onRoad(s, lat, radius = 0, verge = 2.5) {
  return roadClearance(s, lat, radius) < verge;
}

const GATE_UP = 4.6; // boom line beside the up main (lateral)
const GATE_DOWN = -10.2; // and beyond the down main
const DOWN_MAIN = -5.3;

/**
 * Where a level crossing's tracks and boom gates are. `extra` = the 3rd/4th running lines (trackLayout.extraLines; pass [] for Classic
 * scenery, which has none). → { tracks: laterals of every track crossed, gateUp, gateDown }
 */
export function crossingGates(lc, extra = []) {
  const tracks = [0, DOWN_MAIN];
  let gateUp = GATE_UP;
  let gateDown = GATE_DOWN;
  for (const l of extra) {
    if (lc.s < l.from || lc.s > l.to) continue;
    const e = l.offsetAt(lc.s);
    tracks.push(e);
    if (l.extra.side === 'up') gateUp = Math.max(gateUp, e + GATE_UP);
    else gateDown = Math.min(gateDown, e + (GATE_DOWN - DOWN_MAIN));
  }
  return { tracks, gateUp, gateDown };
}

const RAMP_FLAT = 2.4; // m beyond the outermost track centre that the road stays level with the rails
const RAMP = 9; // m of slope down to the ordinary road
/** Road height (above the road base) at lateral `lat` of a crossing over `tracks`: level with every rail, then an even slope. */
export function crossingRoadY(lat, tracks, top, low = 0.06) {
  const hi = Math.max(...tracks) + RAMP_FLAT;
  const lo = Math.min(...tracks) - RAMP_FLAT;
  const d = lat > hi ? lat - hi : lat < lo ? lo - lat : 0;
  return top + (low - top) * smoothstep(0, RAMP, d);
}
