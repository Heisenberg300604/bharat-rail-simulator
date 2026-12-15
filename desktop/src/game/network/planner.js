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

const adjCache = new WeakMap();
/** Cached adjacency map: { CODE -> [{ to, km, corridorId }] }. */
function networkAdjacency(network) {
  let adj = adjCache.get(network);
  if (!adj) {
    adj = new Map();
    for (const { leg, corridor } of allLegs(network)) {
      for (const [a, b] of [
        [leg.from, leg.to],
        [leg.to, leg.from],
      ]) {
        if (!adj.has(a)) adj.set(a, []);
        adj.get(a).push({ to: b, km: leg.realKm, corridorId: corridor.id });
      }
    }
    adjCache.set(network, adj);
  }
  return adj;
}

/** Direct rail-connected neighbour hubs of `code`, deduplicated and sorted by realKm. */
export function neighborsOf(network, code) {
  if (!network?.hubs?.[code]) return [];
  const list = networkAdjacency(network).get(code) ?? [];
  const byCode = new Map();
  for (const e of list) {
    const prev = byCode.get(e.to);
    if (!prev || e.km < prev.realKm) byCode.set(e.to, { code: e.to, realKm: e.km, corridorId: e.corridorId });
  }
  return [...byCode.values()].sort((a, b) => a.realKm - b.realKm);
}

/** Shortest path (real km) between two hubs: { hubs: [codes], km } or null. Dijkstra; the network is small. */
export function shortestPath(network, from, to) {
  if (!network.hubs[from] || !network.hubs[to]) return null;
  const adj = networkAdjacency(network);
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
 * Plan a multi-stop / connecting trip through an ordered list of hub codes
 * `[from, ...vias, to]`. Adjacent waypoints can be 1 hop apart (direct leg) or
 * multiple legs apart (shortest connecting corridor path).
 */
export function planConnectingTrip(network, stops) {
  const cleanStops = [];
  for (const s of stops ?? []) {
    if (!s || !network?.hubs?.[s]) return null;
    if (cleanStops.at(-1) !== s) cleanStops.push(s);
  }
  if (cleanStops.length < 2) return null;

  const hubName = (c) => network.hubs[c]?.short ?? network.hubs[c]?.name ?? c;
  const hubs = [];
  const legs = [];
  const segments = [];
  let totalKm = 0;

  for (let segIdx = 0; segIdx < cleanStops.length - 1; segIdx++) {
    const segFrom = cleanStops[segIdx];
    const segTo = cleanStops[segIdx + 1];
    const path = shortestPath(network, segFrom, segTo);
    if (!path) return null;

    totalKm += path.km;
    if (segIdx === 0) hubs.push(...path.hubs);
    else hubs.push(...path.hubs.slice(1));

    let segMinutes = 0;
    for (let i = 1; i < path.hubs.length; i++) {
      const { leg, corridor } = findLeg(network, path.hubs[i - 1], path.hubs[i]);
      const halts = Math.min(3, Math.max(1, Math.floor(legLengthM(leg.realKm) / 7000)));
      const minutes = legMinutes(leg.realKm, Math.ceil(halts / 2));
      segMinutes += minutes;
      legs.push({
        id: legId(leg.from, leg.to),
        from: leg.from,
        to: leg.to,
        realKm: leg.realKm,
        gameKm: legLengthM(leg.realKm) / 1000,
        minutes,
        corridor: corridor.id,
        highlight: legHighlight(leg),
        segmentIndex: segIdx,
        viaHub: segIdx > 0 && i === 1 ? segFrom : null,
      });
    }

    if (cleanStops.length > 2 && segIdx < cleanStops.length - 2 && legs.length > 0) {
      legs.at(-1).highlight ??= `Connect at ${hubName(segTo)}`;
    }

    segments.push({
      index: segIdx,
      from: segFrom,
      to: segTo,
      realKm: Math.round(path.km),
      legCount: path.hubs.length - 1,
      minutes: segMinutes,
      hubs: path.hubs,
    });
  }

  legs[0].highlight ??= `Leaving ${hubName(cleanStops[0])}`;
  legs.at(-1).highlight ??= `Arriving at ${hubName(cleanStops.at(-1))}`;

  const hubNames = {};
  for (const code of hubs) hubNames[code] = hubName(code);
  const sum = (k) => legs.reduce((n, l) => n + l[k], 0);
  return {
    from: cleanStops[0],
    to: cleanStops.at(-1),
    stops: cleanStops,
    hubs,
    hubNames,
    segments,
    legs,
    realKm: Math.round(totalKm),
    gameKm: Math.round(sum('gameKm') * 10) / 10,
    minutes: sum('minutes'),
  };
}

/**
 * Plan a trip: { from, to, stops, hubs, segments, legs, realKm, gameKm, minutes }
 * or null when the hubs are identical or not connected.
 */
export function planTrip(network, from, to) {
  if (from === to) return null;
  return planConnectingTrip(network, [from, to]);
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
