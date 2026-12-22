// Road traffic: vehicles following lanes with the Intelligent Driver Model
// (IDM), the standard car-following model. Each vehicle accelerates towards
// its own cruising speed, keeps a safe time gap to the vehicle ahead, and
// brakes smoothly for red stop lines (the level-crossing gates), so queues
// build up naturally when a train is coming and dissolve when the gates lift.
// Pure logic (no Three.js) — unit-tested in roadTraffic.test.js.

const IDM = {
  a: 1.3, // max acceleration m/s²
  b: 2.2, // comfortable deceleration m/s²
  T: 1.2, // desired time gap s
  s0: 2.2, // minimum bumper gap m
};

/**
 * @param lanes   [{ id, length }]
 * @param vehicles [{ type, lane, d, length, v0 }] initial placement (d = distance along the lane)
 */
export function createTraffic(lanes, vehicles) {
  return {
    lanes: lanes.map((l) => ({ ...l })),
    vehicles: vehicles.map((v, i) => ({ id: i, v: v.v0 * 0.8, active: true, waiting: 0, ...v })),
  };
}

function idmAccel(v, v0, gap, dv) {
  const sStar = IDM.s0 + Math.max(0, v * IDM.T + (v * dv) / (2 * Math.sqrt(IDM.a * IDM.b)));
  const free = 1 - Math.pow(v / Math.max(v0, 0.1), 4);
  const inter = gap > 0.01 ? (sStar / gap) ** 2 : 100;
  return IDM.a * (free - inter);
}

const NO_STOPS = Object.freeze([]);

// Per-traffic scratch lists, reused every step so stepping allocates nothing.
// Each lane id keeps its active vehicles from the last step; they are almost
// always still in order, so an insertion sort costs ~one pass.
const scratchOf = new WeakMap();

function getScratch(traffic) {
  let sc = scratchOf.get(traffic);
  if (!sc || sc.lanesRef !== traffic.lanes || sc.laneCount !== traffic.lanes.length) {
    const byId = new Map();
    const entries = [];
    for (const lane of traffic.lanes) {
      if (byId.has(lane.id)) continue;
      const e = { id: lane.id, count: 0, list: [] };
      byId.set(lane.id, e);
      entries.push(e);
    }
    sc = { lanesRef: traffic.lanes, laneCount: traffic.lanes.length, byId, entries };
    scratchOf.set(traffic, sc);
  }
  return sc;
}

/**
 * Leader-first order on vehicle INDICES: larger d first; equal d keeps the lower
 * index first (the order of traffic.vehicles, as a stable sort would).
 */
function goesBefore(vehicles, a, b) {
  const da = vehicles[a].d;
  const db = vehicles[b].d;
  if (da !== db) return da > db;
  return a < b;
}

/**
 * Bring each lane's list up to date (members, then order) without allocating.
 * The list holds indices into traffic.vehicles, so no lookup is needed to order it.
 */
function laneList(traffic, e) {
  const vehicles = traffic.vehicles;
  const list = e.list;
  let valid = list.length === e.count;
  for (let i = 0; valid && i < list.length; i++) valid = vehicles[list[i]].active && vehicles[list[i]].lane === e.id;
  if (!valid) {
    list.length = 0;
    for (let i = 0; i < vehicles.length; i++) if (vehicles[i].active && vehicles[i].lane === e.id) list.push(i);
  }
  for (let i = 1; i < list.length; i++) {
    const x = list[i];
    let j = i - 1;
    while (j >= 0 && goesBefore(vehicles, x, list[j])) {
      list[j + 1] = list[j];
      j--;
    }
    list[j + 1] = x;
  }
  return list;
}

/**
 * Advance traffic by dt.
 * stops: { [laneId]: number[] } distances along each lane where vehicles must
 *        stop right now (red lights / closed gates). A vehicle that is already
 *        past a stop line (or too close to stop) keeps going.
 */
export function stepTraffic(traffic, dt, stops) {
  const sc = getScratch(traffic);
  const vehicles = traffic.vehicles;
  for (let i = 0; i < sc.entries.length; i++) sc.entries[i].count = 0;
  for (let i = 0; i < vehicles.length; i++) {
    const veh = vehicles[i];
    if (!veh.active) continue;
    const e = sc.byId.get(veh.lane);
    if (e) e.count++;
  }
  for (let li = 0; li < traffic.lanes.length; li++) {
    const lane = traffic.lanes[li];
    const list = laneList(traffic, sc.byId.get(lane.id)); // leader first
    const laneStops = (stops && stops[lane.id]) ?? NO_STOPS;
    // Kerbside vehicles (`kerb: true`: bicycles, cycle-rickshaws, bullock carts) ride at the left edge
    // of the lane: they follow only each other, and the rest of the traffic passes them. Without any
    // kerb vehicle every leader is simply the one ahead, as before.
    let lastMain;
    let lastKerb;
    for (let i = 0; i < list.length; i++) {
      const veh = vehicles[list[i]];
      const leader = veh.kerb ? lastKerb : lastMain;
      if (veh.kerb) lastKerb = veh;
      else lastMain = veh;
      let gap = leader ? leader.d - leader.length / 2 - (veh.d + veh.length / 2) : Infinity;
      let dv = leader ? veh.v - leader.v : 0;
      // closest stop line ahead that we can still stop for
      for (let k = 0; k < laneStops.length; k++) {
        const toLine = laneStops[k] - (veh.d + veh.length / 2);
        const canStop = toLine > (veh.v * veh.v) / (2 * 4.5) - 0.5;
        if (toLine > -0.5 && canStop && toLine < gap) {
          gap = Math.max(0.01, toLine + IDM.s0 * 0.4);
          dv = veh.v;
        }
      }
      const acc = Math.max(-7, idmAccel(veh.v, veh.v0, gap, dv));
      veh.v = Math.max(0, veh.v + acc * dt);
      veh.d += veh.v * dt;
      veh.waiting = veh.v < 0.3 ? veh.waiting + dt : 0;
    }
    // vehicles leaving the end of the lane re-enter at the start (out of sight),
    // as long as the entry isn't blocked
    for (let i = 0; i < list.length; i++) {
      const veh = vehicles[list[i]];
      if (veh.d - veh.length / 2 <= lane.length) continue;
      let entryClear = true;
      for (let k = 0; entryClear && k < list.length; k++) {
        const o = vehicles[list[k]];
        entryClear = o === veh || o.d > veh.length + 12 + o.length / 2 || o.d > lane.length;
      }
      if (entryClear) {
        veh.d = 0;
        veh.v = veh.v0 * 0.85;
      }
    }
  }
  return traffic;
}

/** Spread `count` vehicles evenly (with jitter) along a lane. */
export function placeAlongLane(laneLength, count, rand) {
  const out = [];
  const spacing = laneLength / Math.max(1, count);
  for (let i = 0; i < count; i++) out.push(i * spacing + rand() * spacing * 0.5);
  return out;
}
