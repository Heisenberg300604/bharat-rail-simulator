// L4 Doors and boarding, step B1: WHEN the doors are open at a halt and how far
// boarding has got. Pure (no Three.js/React); the drawing (B2/B3) reads the
// result from `game.boarding`. Plan: docs/LIVING_WORLD_PLAN.md §7.
//
// Timeline of a halt (dwell = the stop's dwell time, the guard's right-away at its end):
//   0 … openDelay               train stands, doors still shut
//   openDelay … dwell-closeLead  doors open; people get off, then on (boardFrac 0 → 1)
//   dwell-closeLead … dwell      doors shut before the right-away
// At the final stop the doors open after the hold and stay open (everyone gets off).
// The times are game assumptions (no IR rule sets them): see docs/LIVING_WORLD_PLAN.md.

import { JOURNEY_STATE, stopsOf } from './journeyManager.js';

export const BOARDING = {
  openDelay: 1.5, // s after the halt starts
  closeLead: 5, // s before the right-away the doors are shut
  alightShare: 0.35, // first part of the open time: people get off; the rest: people get on
};

/** Door side of the platform next to the player's track (lat 0): +1 right (positive lat), −1 left, 0 none. */
export function platformSide(platforms, reach = 3) {
  let best = 0;
  let bestD = reach;
  for (const p of platforms ?? []) {
    const edge = p.lat?.[0];
    if (edge == null || Math.abs(edge) > bestD) continue;
    bestD = Math.abs(edge);
    best = Math.sign(edge);
  }
  return best;
}

/** The timeline numbers for a halt of `dwell` seconds (short halts are squeezed). */
export function boardingTimes(dwell) {
  const d = Math.max(0, dwell);
  const openDelay = Math.min(BOARDING.openDelay, d * 0.1);
  const closeLead = Math.min(BOARDING.closeLead, d * 0.3);
  return { openDelay, closeAt: Math.max(openDelay, d - closeLead) };
}

const CLOSED = Object.freeze({ phase: 'none', doors: 0, alightFrac: 0, boardFrac: 0, side: 0, stationId: null, openT: 0, openW: 0 });

/**
 * Where boarding stands now. `platformsOf(stationId)` gives that station's platform list.
 * Returns { phase: 'none'|'arrived'|'open'|'closing'|'terminus', doors: 0|1 (target; the drawing eases it),
 *           alightFrac, boardFrac (0…1), side (+1/−1/0), stationId,
 *           openT: s since the doors began to open, openW: s the doors stay open (B3 walkers) }.
 */
export function boardingState(journey, cfg, platformsOf = () => null) {
  if (!journey) return CLOSED;
  const stops = stopsOf(cfg);
  const stop = stops[Math.min(journey.stopIndex ?? 0, stops.length - 1)];
  if (!stop) return CLOSED;
  const side = platformSide(platformsOf(stop.stationId));
  if (journey.state === JOURNEY_STATE.COMPLETED) {
    return { phase: 'terminus', doors: side ? 1 : 0, alightFrac: 1, boardFrac: 0, side, stationId: stop.stationId, openT: 1e3, openW: 1e3 };
  }
  if (journey.state !== JOURNEY_STATE.DWELL) return CLOSED;
  const dwell = stop.dwell ?? 20;
  const t = dwell - Math.max(0, journey.dwellTimer); // seconds into the halt
  const { openDelay, closeAt } = boardingTimes(dwell);
  const base = { side, stationId: stop.stationId, openW: closeAt - openDelay };
  if (t < openDelay) return { ...base, phase: 'arrived', doors: 0, alightFrac: 0, boardFrac: 0, openT: 0 };
  if (t >= closeAt) return { ...base, phase: 'closing', doors: 0, alightFrac: 1, boardFrac: 1, openT: base.openW };
  const f = closeAt > openDelay ? (t - openDelay) / (closeAt - openDelay) : 1;
  const a = BOARDING.alightShare;
  return {
    ...base,
    phase: 'open',
    doors: side ? 1 : 0,
    openT: t - openDelay,
    alightFrac: Math.min(1, f / a),
    boardFrac: Math.max(0, Math.min(1, (f - a) / (1 - a))),
  };
}

/**
 * Is route position `s` alongside the station's platform? A rake longer than a short halt's platform
 * (chosen coach count, RAKE_LIMITS) stands partly off it: those doors stay shut. No station data = yes.
 */
export function alongPlatform(s, station, margin = 1) {
  if (!station || !Number.isFinite(station.platformStart) || !Number.isFinite(station.platformEnd)) return true;
  return s >= station.platformStart - margin && s <= station.platformEnd + margin;
}

/**
 * B2: where one boarding door's parts sit, in the vehicle frame (x forward, y up from rail top, z right).
 * door = a COACH_DOORS entry, x = this door's centre, zSign = +1 right / −1 left side of the vehicle,
 * open = 0…1 (eased by the caller). Returns { doorway: {x,y,z,w,h} | null, leaf: {x,y,z,yaw,w,h} | null }.
 * A swing leaf hinges on its edge towards the coach end and turns outward; a plug leaf steps out, then slides
 * towards the middle of the car; an inward leaf shows only its edge at the hinge jamb.
 */
export function doorPose(door, x, zSign, open) {
  if (!(open > 0.01)) return { doorway: null, leaf: null };
  const h = door.y1 - door.y0;
  const y = (door.y0 + door.y1) / 2;
  const doorway = { x, y, z: zSign * (door.z + 0.018), w: door.w, h }; // just proud of the body skin
  const sx = Math.sign(x) || 1; // +1: door at the front end
  if (door.style === 'swing') {
    const a = ((door.maxDeg ?? 85) * Math.PI) / 180 * open;
    const hx = x + (sx * door.w) / 2; // hinge on the end-side edge
    const dx = -sx * Math.cos(a);
    const dz = zSign * Math.sin(a);
    return { doorway, leaf: { x: hx + (dx * door.w) / 2, y, z: zSign * (door.z + 0.045) + (dz * door.w) / 2, yaw: Math.atan2(-dz, dx), w: door.w, h } };
  }
  if (door.style === 'slide') {
    const plugT = Math.min(1, open / 0.25);
    const alongT = Math.max(0, (open - 0.25) / 0.75);
    const ease = 1 - (1 - alongT) ** 3;
    return { doorway, leaf: { x: x - sx * door.along * ease, y, z: zSign * (door.z + 0.02 + door.plug * (1 - (1 - plugT) ** 2)), yaw: 0, w: door.w, h } };
  }
  // 'inward' (LHB, ICF: Indian Railways coach doors open into the vestibule): the leaf lies inside, so from the platform
  // only its edge shows, a thin strip just inside the hinge (end-side) jamb; it narrows in as the door swings
  const edge = 0.07 * open;
  return { doorway, leaf: { x: x + sx * (door.w / 2 - edge / 2), y, z: zSign * (door.z + 0.03), yaw: 0, w: edge, h } };
}

// ---------------------------------------------------------------- B3: people getting off and on

/** Game assumptions (no source sets these): walking pace, queue spacing, platform 0.76 m above rail (stationBuild). */
export const WALK = { speed: 1.3, gap: 1.5, platformY: 0.76 };

/**
 * Who uses which door at this halt. Deterministic from `rand` (a seeded 0…1 function).
 * doorCount = doors on the platform side of the train, max = people to draw at most.
 * Returns [{ door, alight, k (place in that door's queue), dir (+1/−1 along the car), off, rise }].
 */
export function planWalkers(doorCount, max, rand) {
  const out = [];
  if (doorCount <= 0 || max <= 0) return out;
  // visit the doors in a shuffled order, so a small budget is spread along the whole train
  const order = [...Array(doorCount).keys()];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let round = 0; round < 3 && out.length < max; round++) {
    for (const door of order) {
      if (out.length >= max) break;
      const alight = round === 0 ? rand() < 0.7 : round === 1 ? false : rand() < 0.35;
      const k = out.filter((w) => w.door === door && w.alight === alight).length;
      out.push({ door, alight, k, dir: rand() < 0.5 ? -1 : 1, off: (rand() - 0.5) * 0.8, rise: rand() * 0.6 });
    }
  }
  return out;
}

/** The walker's path in the door's own frame: u along the car, y up from the rail top, n outward from the door. */
function walkPath(door, w) {
  const queue = w.k * 0.9;
  const pts = [
    [0, door.y0, -0.55], // just inside the doorway, on the coach floor
    [0, WALK.platformY, 0.4], // stepped down onto the platform edge
    [w.dir * 0.9 + w.off * 0.5, WALK.platformY, 1.9 + w.rise],
    [w.dir * (3 + queue) + w.off, WALK.platformY, 3 + w.rise + queue * 0.4], // off to the side
  ];
  return w.alight ? pts : pts.reverse();
}

const segLen = (a, b) => Math.hypot(b[0] - a[0], b[2] - a[2], (b[1] - a[1]) * 0.3);

/**
 * Where one walker is now, in the vehicle frame (x forward, y up, z right), or null if not drawn.
 * door = COACH_DOORS entry, x = door centre, zSign = platform side of the vehicle (±1), b = game.boarding.
 * Alighters step out once the doors are open and stand aside; boarders wait beside the door, walk in
 * after the alighters and vanish inside. Everyone is gone once the halt is over (phase 'none').
 * Returns { x, y, z, yaw (person faces +x at 0), moving }.
 */
export function walkerPose(w, door, x, zSign, b) {
  if (!b || b.phase === 'none' || !b.side) return null;
  const pts = walkPath(door, w);
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += segLen(pts[i - 1], pts[i]);
  const W = Math.max(0.1, b.openW);
  const split = W * BOARDING.alightShare;
  const start = w.alight ? Math.min(w.k * WALK.gap, split * 0.6) : split + Math.min(w.k * WALK.gap, (W - split) * 0.5);
  const avail = (w.alight ? W : W - 0.4) - start; // boarders are in before the doors shut
  const speed = Math.max(WALK.speed, len / Math.max(0.5, avail));
  let d = Math.max(0, Math.min(len, ((b.openT ?? 0) - start) * speed));
  if (w.alight && d <= 0) return null; // still inside
  if (!w.alight && d >= len) return null; // boarded
  const moving = d > 0 && d < len;
  // walk the polyline
  let i = 1;
  while (i < pts.length - 1 && d > segLen(pts[i - 1], pts[i])) d -= segLen(pts[i - 1], pts[i++]);
  const a = pts[i - 1];
  const c = pts[i];
  const t = Math.min(1, d / Math.max(1e-6, segLen(a, c)));
  // facing: along the current leg; standing alighters keep their last heading, waiting boarders face the door
  const du = c[0] - a[0];
  const dn = c[2] - a[2];
  const dz = zSign * dn;
  return {
    x: x + a[0] + du * t,
    y: a[1] + (c[1] - a[1]) * t,
    z: zSign * (door.z + a[2] + dn * t),
    yaw: Math.atan2(-dz, du),
    moving,
  };
}
