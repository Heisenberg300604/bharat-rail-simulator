// MT4: loop-line reception. At a station with platform loops, the home signal may take the player's
// train off the up main: over a crossover onto the down main, then through the yard turnout into a
// loop beside a platform (platform 3 next to the island, or platform 4), instead of platform 1.
// Pure (no Three.js / React), tested with node --test.
//
// Speed over the points: 30 km/h is a GAME ASSUMPTION. No official figure was found; the IRFCA
// permanent-way FAQ (https://irfca.org/faq/faq-pway.html) lists RDSO-proposed limits of 10–25 km/h over
// 1 in 8.5 turnouts and 15 km/h (straight switch) to 40–50 km/h (curved/thick-web switch) over 1 in 12.

export const RECEPTION = {
  kmh: 30,
  xoLength: 130, // the up → down crossover (5.3 m between the lines: about a 1 in 12 turnout and its curve)
  xoGap: 20, // metres between the crossover and the yard turnout
  chance: 0.5, // share of runs that are received on a loop (when one is free)
};

const smooth = (a, b, s) => {
  const t = Math.min(1, Math.max(0, (s - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Where a station's entry crossover lies: just before its first yard turnout (the earliest fanStart),
 * moved back until it is clear of `avoid` ([{ from, to }]: level crossings, bridges, tunnels) by 20 m —
 * points are never laid in a level crossing or on a bridge.
 */
export function crossoverSpan(fanStart, avoid = []) {
  let to = fanStart - RECEPTION.xoGap;
  for (let i = 0; i < 12; i++) {
    const hit = avoid.find((a) => a.to > to - RECEPTION.xoLength - 20 && a.from < to + 20);
    if (!hit) break;
    to = hit.from - 20;
  }
  return { from: to - RECEPTION.xoLength, to };
}

/** The ranges a crossover must keep clear of, from a built route. */
export function crossoverAvoid(route) {
  return [
    ...(route.levelCrossings ?? []).map((lc) => ({ from: lc.s - 8, to: lc.s + 8 })),
    ...(route.bridges ?? []).map((b) => ({ from: b.from ?? b.start, to: b.to ?? b.end })),
    ...(route.tunnels ?? []).map((t) => ({ from: t.from ?? t.start, to: t.to ?? t.end })),
  ].filter((a) => Number.isFinite(a.from) && Number.isFinite(a.to));
}

/** The crossover's offset: from the up main (0) to the down main (`downOffset`). */
export function crossoverOffset(span, downOffset) {
  return (s) => downOffset * smooth(span.from, span.to, s);
}

const GAUGE = 1.676; // m, broad gauge

/**
 * The crossover's turnout joints for the wheel sound (audio/railAcoustics.js), in running order:
 * switch and crossing nose of the first turnout, then nose and switch of the second. The noses lie
 * where the drawn rails cross: where the path has moved one gauge away from the line it joins or leaves.
 */
export function crossoverJoints(span, downOffset) {
  const off = crossoverOffset(span, Math.abs(downOffset));
  let a = span.from;
  let b = (span.from + span.to) / 2;
  for (let i = 0; i < 30; i++) {
    const mid = (a + b) / 2;
    if (off(mid) < GAUGE) a = mid;
    else b = mid;
  }
  const nose = b - span.from;
  return [
    { s: span.from + 10, kind: 'heel' },
    { s: span.from + nose, kind: 'frog' },
    { s: span.to - nose, kind: 'frog' },
    { s: span.to - 10, kind: 'heel' },
  ];
}

/**
 * Which platform edge is next to a track at `lat` (+1 left, −1 right, 0 none within `reach`).
 * Both edges of every platform count, so an island serves the tracks on either side.
 */
export function platformSideAt(platforms, lat, reach = 3) {
  let best = 0;
  let bestD = reach;
  for (const p of platforms ?? []) {
    for (const edge of p.lat ?? []) {
      const d = edge - lat;
      if (Math.abs(d) < bestD) {
        bestD = Math.abs(d);
        best = Math.sign(d);
      }
    }
  }
  return best;
}

/**
 * This run's reception, or null (stay on the main).
 * o = { double, stations, destinationId, yardSpans: [{ station, track: { id, offset }, fanStart }],
 *       parkedLines: Set of occupied line ids ('<station>-<track>'), rand, chance?,
 *       avoid: crossoverAvoid(route), fits(yardSpan): false when the train standing at the platform would still foul the down main }
 * Only the destination for now: intermediate halts on the classic routes have no loops.
 * → { stationId, lineId, trackId, lat, side, xFrom, xTo, limitFrom, limitTo, kmh, platform }
 */
export function planReception({ double, stations, destinationId, yardSpans, parkedLines = new Set(), rand, chance = RECEPTION.chance, fits = () => true, avoid = [] }) {
  if (!double) return null;
  const st = stations.find((x) => x.id === destinationId);
  if (!st || st === stations[0]) return null;
  const mine = yardSpans.filter((y) => y.station === st && y.track.offset < 0);
  if (!mine.length) return null;
  const free = mine
    .filter((y) => !parkedLines.has(`${st.id}-${y.track.id}`) && fits(y))
    .map((y) => ({ y, side: platformSideAt(st.layout?.platforms, y.track.offset) }))
    .filter((c) => c.side !== 0);
  if (!free.length || rand() >= chance) return null;
  const { y, side } = free[0];
  const firstFan = Math.min(...mine.map((m) => m.fanStart));
  const xo = crossoverSpan(firstFan, avoid);
  // the platform face beside the loop: an island "2 3" names its two faces in the order of its edges
  let platform = null;
  for (const p of st.layout.platforms) {
    const k = (p.lat ?? []).findIndex((e) => Math.abs(e - y.track.offset) < 3);
    if (k < 0) continue;
    const faces = String(p.id).split(' ');
    platform = { id: faces.length === p.lat.length ? faces[k] : p.id };
    break;
  }
  return {
    stationId: st.id,
    lineId: `${st.id}-${y.track.id}`,
    trackId: y.track.id,
    lat: y.track.offset,
    side,
    xFrom: xo.from,
    xTo: xo.to,
    limitFrom: xo.from,
    limitTo: st.platformEnd,
    kmh: RECEPTION.kmh,
    platform: platform?.id ?? null,
  };
}

/**
 * The player's offset along a reception: up main → crossover → down main → the yard line's own
 * fan into the loop (`yardOffsetAt` is that line's offset function, = the down main before its fan).
 */
export function receptionOffset(rec, downOffset, yardOffsetAt) {
  const xo = crossoverOffset({ from: rec.xFrom, to: rec.xTo }, downOffset);
  return (s) => (s < rec.xTo ? xo(s) : yardOffsetAt(s));
}

/** The speed limit over the points (joins the run's limits: Kavach, HUD, scoring). */
export function receptionLimit(rec) {
  return { from: rec.limitFrom, to: rec.limitTo, kmh: rec.kmh, reception: true, reason: `Loop line · PF ${rec.platform ?? rec.trackId}` };
}
