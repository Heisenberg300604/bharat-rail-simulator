// Bharat Network trip planner (docs/NETWORK_PLAN.md, phase N1). Pure JS.
// The network is plain data: hubs (stations that end legs) and corridors, each a
// chain of legs hub → hub with the real distance. A trip is the shortest path
// over that graph (by real km), split into legs. Legs can be driven either way.
import { generateLeg, legId, orientLeg, CONDENSE, MIN_LEG_M, MAX_LEG_M } from './generateLeg.js';

/** Game length (m) of a leg of realKm, as generateLeg builds it. */
export function legLengthM(realKm) {
  return Math.round(Math.min(Math.max((realKm * 1000) / CONDENSE, MIN_LEG_M), MAX_LEG_M) / 100) * 100;
}

/** Minutes to drive a leg: line running at ~85 km/h average, plus starting, stopping and halts. */
export function legMinutes(realKm, halts = 1) {
  return Math.round((legLengthM(realKm) / 1000 / 85) * 60 + 3 + halts * 1.5);
}

/** Every leg of the network with its corridor: [{ leg, corridor }]. */
export function allLegs(network) {
  return network.corridors.flatMap((corridor) => corridor.legs.map((leg) => ({ leg, corridor })));
}

/** The leg between two adjacent hubs (either direction), oriented from → to, or null. */
export function findLeg(network, from, to) {
  for (const { leg, corridor } of allLegs(network)) {
    if ((leg.from === from && leg.to === to) || (leg.from === to && leg.to === from)) return { leg: orientLeg(leg, from), corridor };
  }
  return null;
}

/** Shortest path (real km) between two hubs: { hubs: [codes], km } or null. Dijkstra; the network is small. */
export function shortestPath(network, from, to) {
  if (!network.hubs[from] || !network.hubs[to]) return null;
  const adj = new Map();
  for (const { leg } of allLegs(network)) {
    for (const [a, b] of [
      [leg.from, leg.to],
      [leg.to, leg.from],
    ]) {
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a).push({ to: b, km: leg.realKm });
    }
  }
  const dist = new Map([[from, 0]]);
  const prev = new Map();
  const open = new Set([from]);
  while (open.size) {
    let u = null;
    for (const n of open) if (u === null || dist.get(n) < dist.get(u)) u = n;
    open.delete(u);
    if (u === to) break;
    for (const e of adj.get(u) ?? []) {
      const d = dist.get(u) + e.km;
      if (d < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, d);
        prev.set(e.to, u);
        open.add(e.to);
      }
    }
  }
  if (!dist.has(to)) return null;
  const hubs = [to];
  while (hubs[0] !== from) hubs.unshift(prev.get(hubs[0]));
  return { hubs, km: dist.get(to) };
}

/** A bridge at least this long makes a leg a highlight (game rule). */
export const HIGHLIGHT_BRIDGE_M = 1000;

/**
 * Why a leg is worth driving in Highlights mode, or null (game rule, N7): a ghat,
 * a tunnel, or a bridge of 1 km or more. The first and last legs of a trip are
 * added by planTrip (leaving and arriving at the big stations).
 */
export function legHighlight(leg) {
  const f = leg.features ?? [];
  const pick = f.find((x) => x.type === 'ghat') ?? f.find((x) => x.type === 'tunnel') ?? f.find((x) => x.type === 'bridge' && (x.lengthM ?? 0) >= HIGHLIGHT_BRIDGE_M);
  return pick ? pick.name : null;
}

/**
 * Plan a trip: { from, to, hubs, legs: [{ id, from, to, realKm, gameKm, minutes, corridor, highlight }], realKm, gameKm, minutes }
 * or null when the hubs are not connected.
 */
export function planTrip(network, from, to) {
  if (from === to) return null;
  const path = shortestPath(network, from, to);
  if (!path) return null;
  const legs = [];
  for (let i = 1; i < path.hubs.length; i++) {
    const { leg, corridor } = findLeg(network, path.hubs[i - 1], path.hubs[i]);
    const halts = Math.min(3, Math.max(1, Math.floor(legLengthM(leg.realKm) / 7000)));
    legs.push({ id: legId(leg.from, leg.to), from: leg.from, to: leg.to, realKm: leg.realKm, gameKm: legLengthM(leg.realKm) / 1000, minutes: legMinutes(leg.realKm, Math.ceil(halts / 2)), corridor: corridor.id, highlight: legHighlight(leg) });
  }
  const hubName = (c) => network.hubs[c]?.short ?? network.hubs[c]?.name ?? c;
  legs[0].highlight ??= `Leaving ${hubName(from)}`;
  legs.at(-1).highlight ??= `Arriving at ${hubName(to)}`;
  const sum = (k) => legs.reduce((n, l) => n + l[k], 0);
  return { from, to, hubs: path.hubs, legs, realKm: Math.round(path.km), gameKm: Math.round(sum('gameKm') * 10) / 10, minutes: sum('minutes') };
}

const LEG_ID = /^net-([a-z0-9]+)-([a-z0-9]+)$/;

/** Parse a leg id → { from, to } hub codes (upper case), or null. */
export function parseLegId(id) {
  const m = LEG_ID.exec(id ?? '');
  return m ? { from: m[1].toUpperCase(), to: m[2].toUpperCase() } : null;
}

/** Route definition for a leg id (e.g. 'net-ndls-agc'), or null if the network has no such leg. */
export function legRouteDef(network, id) {
  const p = parseLegId(id);
  if (!p) return null;
  const found = findLeg(network, p.from, p.to);
  return found ? generateLeg(found.leg, network.hubs, found.corridor, { links: hubLinks(network) }) : null;
}

const linkCache = new WeakMap();
/** { CODE: [neighbour hub codes] }: which hubs each hub has a line to (3+ = a junction). */
export function hubLinks(network) {
  let m = linkCache.get(network);
  if (!m) {
    m = {};
    for (const c of network.corridors) {
      for (const l of c.legs) {
        (m[l.from] ??= []).includes(l.to) || m[l.from].push(l.to);
        (m[l.to] ??= []).includes(l.from) || m[l.to].push(l.from);
      }
    }
    linkCache.set(network, m);
  }
  return m;
}
