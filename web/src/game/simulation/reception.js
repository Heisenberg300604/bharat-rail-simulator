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

// ---- FB7: leaving from a loop platform at the starting station ----
// Setting `departure`: 'pf1' (default: platform 1 on the up main, as before) | 'varied'. With 'varied' (and Rich scenery, where the
// crossovers are drawn), about half of the runs start beside platform 3/4 (5/6 at network hubs) on a free down-side loop: the loop
// joins the down main, and a crossover beyond the last loop turnout takes the train across to the up main. 30 km/h from the platform
// over the points (RECEPTION.kmh; IRFCA faq-pway, §3.4 of docs/FEEDBACK_PLAN_2026-12.md). Platform 2 (beside the down main, where
// oncoming trains arrive) is never used (owner, 2026-12-25).

export const DEPARTURE = {
  chance: 0.5,
  extraFan: 260,
  // V2 (docs/CORRIDOR_VARIETY_PLAN.md): when the usual spot is blocked, the crossover slides further out, `slideStep` at a time up to
  // `slideM`, keeping clear only of an extra line's 260 m fans (not its whole length: the crossover lies between the two mains). If the
  // first automatic signal beyond the starter would then stand short of the crossover's end (+ `signalClear`), that signal stands
  // `signalPast` beyond it for the run, as the station's advanced starter, and must stay `nextGap` short of the next signal. Game values.
  slideStep: 40,
  slideM: 600,
  signalClear: 30,
  signalPast: 100,
  nextGap: 150,
};

/** The ranges a departure crossover must keep clear of: level crossings, bridges, tunnels and the fans of extra running lines. */
export function departureAvoid(route, fan = DEPARTURE.extraFan) {
  return [...crossoverAvoid(route), ...(route.double ? (route.extraLines ?? []).map((x) => ({ from: x.from - fan, to: x.to + fan })) : [])];
}

/** V2: what a crossover slid further out must keep clear of: level crossings, bridges, tunnels, and only the fans of extra lines. */
export function departureSlideAvoid(route, fan = DEPARTURE.extraFan) {
  return [...crossoverAvoid(route), ...(route.double ? (route.extraLines ?? []).flatMap((x) => [{ from: x.from - fan, to: x.from }, { from: x.to, to: x.to + fan }]) : [])];
}

/** V2: the first free spot further out than the usual one (`slideStep` at a time, up to `slideM`), or null. Marked `slid`. */
export function slidDepartureSpan(lastFanEnd, avoid = []) {
  for (let k = 1; k * DEPARTURE.slideStep <= DEPARTURE.slideM; k++) {
    const xo = departureCrossoverSpan(lastFanEnd + k * DEPARTURE.slideStep, avoid);
    if (xo) return { ...xo, slid: true };
  }
  return null;
}

/**
 * V2: with a slid crossover, the first up signal beyond the loop's points must stand clear beyond the crossover. Returns
 * { ok: true, move: null } when it already does, { ok: true, move: { from, to } } when it stands `signalPast` beyond the crossover for
 * the run, or { ok: false } when it cannot (the next signal too close, or the new place in a range to avoid).
 */
export function departureSignalMove(xo, lastFanEnd, upSignals = [], avoid = []) {
  const ups = [...upSignals].sort((a, b) => a - b);
  const i = ups.findIndex((s) => s > lastFanEnd);
  if (i < 0 || ups[i] >= xo.to + DEPARTURE.signalClear) return { ok: true, move: null };
  const to = xo.to + DEPARTURE.signalPast;
  const next = ups[i + 1] ?? Infinity;
  if (to > next - DEPARTURE.nextGap || avoid.some((a) => to > a.from - 10 && to < a.to + 10)) return { ok: false };
  return { ok: true, move: { from: ups[i], to } };
}

/** The starting station's exit crossover (down main → up main), just beyond its last down-side loop turnout, or null if it would foul something. */
export function departureCrossoverSpan(lastFanEnd, avoid = []) {
  const from = lastFanEnd + RECEPTION.xoGap;
  const to = from + RECEPTION.xoLength;
  return avoid.some((a) => a.to > from - 20 && a.from < to + 10) ? null : { from, to };
}

/** The departure crossover's offset: from the down main (`downOffset`) back to the up main (0). */
export function departureOffset(span, downOffset) {
  return (s) => downOffset * (1 - smooth(span.from, span.to, s));
}

/**
 * This run's departure from a loop platform, or null (platform 1 as before).
 * o = { double, stations, yardSpans, parkedLines, rand, chance?, avoid: departureAvoid(route), fits(yardSpan),
 *       slideAvoid?: departureSlideAvoid(route), upSignals?: up signal positions }  (V2: without slideAvoid nothing slides)
 * → { stationId, lineId, trackId, lat, side, xFrom, xTo, limitFrom, limitTo, kmh, platform, foulFrom, departure: true,
 *     slid, moveSignal: { from, to } | null }
 *   foulFrom: where the loop starts to close on the down main (an oncoming train there holds the starter)
 */
export function planDeparture({ double, stations, yardSpans, parkedLines = new Set(), rand, chance = DEPARTURE.chance, avoid = [], fits = () => true, slideAvoid = null, upSignals = [] }) {
  if (!double) return null;
  const st = stations[0];
  const mine = yardSpans.filter((y) => y.station === st && y.track.offset < 0 && y.atStart);
  if (!mine.length) return null;
  const lastFanEnd = Math.max(...mine.map((m) => m.fanEnd));
  const xo = departureCrossoverSpan(lastFanEnd, avoid) ?? (slideAvoid ? slidDepartureSpan(lastFanEnd, slideAvoid) : null);
  if (!xo || (stations[1] && xo.to > stations[1].platformStart - 1500)) return null;
  const sig = xo.slid ? departureSignalMove(xo, lastFanEnd, upSignals, slideAvoid) : { ok: true, move: null };
  if (!sig.ok) return null;
  const free = mine
    .filter((y) => !parkedLines.has(`${st.id}-${y.track.id}`) && fits(y))
    .map((y) => ({ y, side: platformSideAt(st.layout?.platforms, y.track.offset) }))
    .filter((c) => c.side !== 0);
  if (!free.length || rand() >= chance) return null;
  const { y, side } = free[Math.min(free.length - 1, Math.floor(rand() * free.length))];
  let platform = null;
  for (const p of st.layout.platforms) {
    const k = (p.lat ?? []).findIndex((e) => Math.abs(e - y.track.offset) < 3);
    if (k < 0) continue;
    const faces = String(p.id).split(' ');
    platform = faces.length === p.lat.length ? faces[k] : String(p.id);
    break;
  }
  return {
    departure: true,
    stationId: st.id,
    lineId: `${st.id}-${y.track.id}`,
    trackId: y.track.id,
    lat: y.track.offset,
    side,
    xFrom: xo.from,
    xTo: xo.to,
    limitFrom: 0,
    limitTo: xo.to,
    kmh: RECEPTION.kmh,
    platform,
    foulFrom: y.fanEnd - 130, // about where the closing loop comes within a coach width of the down main (game value)
    slid: !!xo.slid, // V2: the crossover is further out than usual (drawn only on such runs: trackLayout.departureSlidLine)
    moveSignal: sig.move, // V2: the first automatic signal stands beyond the crossover for this run
  };
}

/** The player's offset leaving from a loop: the loop line (`yardOffsetAt`, = the down main once merged), then the crossover to the up main. */
export function departurePathOffset(dep, downOffset, yardOffsetAt) {
  const xo = departureOffset({ from: dep.xFrom, to: dep.xTo }, downOffset);
  return (s) => (s < dep.xFrom ? yardOffsetAt(s) : xo(s));
}

/** The 30 km/h from the platform over the points. */
export function departureLimit(dep) {
  return { from: dep.limitFrom, to: dep.limitTo, kmh: dep.kmh, reception: true, departure: true, reason: `Loop line · PF ${dep.platform ?? dep.trackId}` };
}

/**
 * Where a diversion leaves or joins the up main, for the signals (FB7, §3.8): the last up signal before `s` shows at most Caution
 * (yellow) with its junction route indicator lit towards `dir` (+1 left, −1 right), so the one before it shows at most Attention.
 */
export function divergePoints(reception, departure, slowLine = null) {
  const out = [];
  if (departure) out.push({ s: departure.xFrom, dir: 1 }); // from the down side across to the up main: the route turns left
  if (slowLine) out.push({ s: slowLine.a0, dir: 1 }); // FB8: off the up main onto the up slow line, on its left
  if (reception) out.push({ s: reception.xFrom, dir: -1 }); // off the up main towards the down side: right
  return out;
}

// ---- V5: free the parked loop at the origin for a loop departure ----
/**
 * Lines at the origin whose parked rake may be left out for a run that leaves from a loop (V5): only rakes (coaches > 0),
 * never bare locos such as Igatpuri's bankers (a sourced fact). Game assumption: that rake has left before this train.
 */
export function freeableParkedLines(parkedTrains = [], originId) {
  const lines = parkedTrains.filter((p) => p.coaches > 0 && p.line.startsWith(`${originId}-`)).map((p) => p.line);
  const locos = new Set(parkedTrains.filter((p) => !(p.coaches > 0)).map((p) => p.line));
  return [...new Set(lines)].filter((l) => !locos.has(l)).sort();
}
