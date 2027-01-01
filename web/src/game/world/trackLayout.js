// All tracks in the world: the main line, the down main (double-line routes)
// and every station's yard/loop tracks. A "line" follows the route at a
// lateral offset that may change smoothly, which is how yard tracks fan out
// from (and merge back into) the running line. Lines expose the same
// sample() API as the route (incl. elevation y), so every geometry helper
// works on both. Rebuilt whenever the active route changes.
import { route, onRouteChange } from '../routes/activeRoute.js';
import { yardTrackSpans, junctionBranchSpans, branchOffset, YARD_TRANSITION } from '../routes/buildRoute.js';
import { terrain } from './terrain.js';
import { DOWN_LINE_OFFSET, EXTRA_UP_OFFSET, EXTRA_DOWN_OFFSET } from '../routes/stationLayouts.js';
import { crossoverSpan, crossoverOffset, crossoverAvoid, departureAvoid, departureCrossoverSpan, departureOffset, departureSlideAvoid, slidDepartureSpan } from '../simulation/reception.js';
import { haltLoopSites, loopOffset, entryOffset, exitOffset } from '../simulation/haltLoop.js';

const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export function createLine(id, offsetFn, from, to, geo = route, yFn = null) {
  const base = {};
  function sample(s, out = {}) {
    geo.sample(s, base);
    const o = offsetFn(s);
    const slope = offsetFn(s + 0.5) - offsetFn(s - 0.5); // lateral change per metre
    out.offset = o;
    out.heading = base.heading - Math.atan(slope);
    out.x = base.x + base.lx * o;
    out.z = base.z + base.lz * o;
    out.y = yFn ? yFn(s, o, base.y) : base.y;
    out.lx = Math.sin(out.heading);
    out.lz = -Math.cos(out.heading);
    return out;
  }
  return { id, from, to, length: geo.length, sample, offsetAt: offsetFn };
}

function buildLines(r) {
  const geo = r.geometry;
  const end = r.journey.bufferStop + 10;
  const list = [createLine('main', () => 0, 0, geo.length, geo)];
  if (r.double) list.push(createLine('down', () => DOWN_LINE_OFFSET, 0, end, geo));
  for (const sp of yardTrackSpans(r)) {
    const { base, track, fanStart, fanEnd } = sp;
    const o = track.offset;
    const a1 = fanStart + YARD_TRANSITION; // fully diverged
    const b0 = fanEnd - YARD_TRANSITION; // starts merging back
    const offsetFn = (s) => {
      const out = sp.atStart ? 1 : smoothstep(fanStart, a1, s);
      const back = sp.atEnd ? 1 : 1 - smoothstep(b0, fanEnd, s);
      return base + (o - base) * Math.min(out, back);
    };
    list.push(createLine(`${sp.station.id}-${track.id}`, offsetFn, sp.atStart ? 0 : Math.max(0, fanStart), sp.atEnd ? end : Math.min(end, fanEnd), geo));
  }
  // junction branch lines (Bharat Network): level with the yard near the split, then on the ground
  for (const b of junctionBranchSpans(r)) {
    const offsetFn = (s) => b.base - branchOffset(b.dir * (s - b.split));
    const yFn = (s, o, baseY) => {
      const w = smoothstep(20, 60, b.base - o);
      return w > 0 ? baseY + w * (terrain.groundY(s, o) - baseY) : baseY;
    };
    const line = createLine(`branch-${b.station.id}`, offsetFn, b.from, b.to, geo, yFn);
    line.branch = true;
    list.push(line);
  }
  return list;
}

/**
 * MT1 extra running lines (Rich scenery only; kept out of `lines` so Classic is untouched).
 * Paired by direction, a game assumption: UP slow | UP main | DN main | DN slow. Each slow line
 * leaves its own direction's main through a turnout curve (`fan` m long) and joins it again at the
 * far end, so no train ever crosses another line. 9 m track centres leave room for the existing
 * masts, signals and boards between the lines (IR's minimum is 5.3 m; wider gaps are common where a
 * line was added later: game assumption).
 */
export const EXTRA_LINE = { up: EXTRA_UP_OFFSET, down: EXTRA_DOWN_OFFSET, fan: 260 };

function buildExtraLines(r) {
  if (!r.double) return [];
  return (r.extraLines ?? []).map((x, i) => {
    const up = x.side === 'up';
    const base = up ? 0 : DOWN_LINE_OFFSET;
    const o = up ? EXTRA_LINE.up : EXTRA_LINE.down;
    const a0 = x.from - EXTRA_LINE.fan;
    const b1 = x.to + EXTRA_LINE.fan;
    const offsetFn = (s) => base + (o - base) * Math.min(smoothstep(a0, x.from, s), 1 - smoothstep(x.to, b1, s));
    const line = createLine(`${up ? 'xup' : 'xdn'}-${i}`, offsetFn, a0, b1, r.geometry);
    line.extra = { index: i, side: x.side, dir: up ? 1 : -1, base, offset: o, from: x.from, to: x.to };
    return line;
  });
}

/**
 * MT4 crossovers (Rich scenery only, like the extra lines): at every station with loops on the down
 * side, a crossover from the up main to the down main just before its first yard turnout. It is the
 * way into those loops for an up train (`simulation/reception.js`); drawn whether or not a run uses it.
 */
function buildCrossovers(r) {
  if (!r.double) return [];
  const out = [];
  const byStation = new Map();
  const avoid = crossoverAvoid(r);
  for (const sp of yardTrackSpans(r)) {
    if (sp.track.offset >= 0 || sp.atStart) continue;
    byStation.set(sp.station, Math.min(byStation.get(sp.station) ?? Infinity, sp.fanStart));
  }
  for (const [st, fan] of byStation) {
    const span = crossoverSpan(fan, avoid);
    if (span.from < 10) continue;
    const line = createLine(`xo-${st.id}`, crossoverOffset(span, DOWN_LINE_OFFSET), span.from - 2, span.to + 2, r.geometry);
    line.crossover = { stationId: st.id, ...span };
    out.push(line);
  }
  // FB7: the starting station's exit crossover (down main → up main) beyond its last down-side loop turnout
  const origin = r.stations[0];
  const mine = yardTrackSpans(r).filter((sp) => sp.station === origin && sp.track.offset < 0 && sp.atStart);
  const dep = mine.length ? departureCrossoverSpan(Math.max(...mine.map((m) => m.fanEnd)), departureAvoid(r, EXTRA_LINE.fan)) : null;
  if (dep && !(r.stations[1] && dep.to > r.stations[1].platformStart - 1500)) {
    const line = createLine(`xo-dep-${origin.id}`, departureOffset(dep, DOWN_LINE_OFFSET), dep.from - 2, dep.to + 2, r.geometry);
    line.crossover = { stationId: origin.id, departure: true, ...dep };
    out.push(line);
  }
  // V2: where the usual spot is blocked, the crossover slid further out; kept out of crossoverLines and drawn only on a run that
  // leaves over it (TrackRoute, snapshot departureSlid), because without that run its first automatic signal stands short of it
  departureSlidLine = null;
  const slid = mine.length && !dep ? slidDepartureSpan(Math.max(...mine.map((m) => m.fanEnd)), departureSlideAvoid(r, EXTRA_LINE.fan)) : null;
  if (slid) {
    departureSlidLine = createLine(`xo-dep-${origin.id}`, departureOffset(slid, DOWN_LINE_OFFSET), slid.from - 2, slid.to + 2, r.geometry);
    departureSlidLine.crossover = { stationId: origin.id, departure: true, ...slid };
  }
  return out;
}

/**
 * FB9: the halts with room for a loop behind platform 2 (simulation/haltLoop.js), and their tracks: the loop and the two
 * crossovers. Drawn only with Routing: Varied and Rich scenery (TrackRoute); kept out of `lines`.
 */
function buildHaltLoops(r) {
  const groundDev = terrain ? (s, lat) => terrain.groundY(s, lat) - r.geometry.heightAt(s) : null; // terrain is rebuilt before this (imported first)
  const sites = haltLoopSites({ double: !!r.double, stations: r.stations, signals: r.signals ?? [], avoid: crossoverAvoid(r), extraLines: r.extraLines ?? [], downOffset: DOWN_LINE_OFFSET, groundDev });
  const out = [];
  for (const site of sites) {
    const loop = createLine(`hl-${site.stationId}`, loopOffset(site, DOWN_LINE_OFFSET), site.t0 - 2, site.m1 + 2, r.geometry);
    loop.haltLoop = site;
    const xin = createLine(`hl-in-${site.stationId}`, entryOffset(site, DOWN_LINE_OFFSET), site.entry.from - 2, site.entry.to + 2, r.geometry);
    xin.crossover = { stationId: site.stationId, halt: true, ...site.entry };
    const xout = createLine(`hl-out-${site.stationId}`, exitOffset(site, DOWN_LINE_OFFSET), site.exit.from - 2, site.exit.to + 2, r.geometry);
    xout.crossover = { stationId: site.stationId, halt: true, ...site.exit };
    out.push(loop, xin, xout);
  }
  return { sites, lines: out };
}

/** Lateral offsets of the extra lines that exist at route distance s (any part of them, fans included). */
export function extraOffsetsAt(s, pad = 0) {
  const out = [];
  for (const l of extraLines) if (s > l.from - pad && s < l.to + pad) out.push(l.offsetAt(s));
  return out;
}

export let lines = [];
/** MT1 extra running lines (see EXTRA_LINE); [] on routes without them. Not part of `lines`. */
export let extraLines = [];
/** MT4 crossovers up main → down main before stations with down-side loops (Rich only, not in `lines`). */
export let crossoverLines = [];
/** V2: the origin's departure crossover slid further out (or null); drawn only on a run that uses it. */
export let departureSlidLine = null;
/** Junction branch lines only (scenery keeps clear of them: placement.inStationYard). */
export let branchLines = [];
/** FB9 halt loops: the sites (same every run) and their lines (loop + 2 crossovers each; drawn only with Routing: Varied). */
export let haltSites = [];
export let haltLoopLines = [];
export let mainLine = null;
export let downLine = null; // null on single-line routes

/**
 * MT4: the player's path. It is the main line (offset 0) except through a diversion, e.g. into a
 * station loop: `playerPath.diversions` = [{ from, to, offsetAt(s) }] (set by the game when a signal
 * routes the train off the main; cleared on every route change and journey reset). Everything that
 * draws or films the player's train samples `playerLine`, never `mainLine`.
 */
export const playerPath = { diversions: [] };
export function playerOffsetAt(s) {
  for (const d of playerPath.diversions) if (s >= d.from && s <= d.to) return d.offsetAt(s);
  return 0;
}
export let playerLine = null;
/** FB11: the path of the train coming the other way on a single line (the main, or through the crossing station's loop). */
export const opposingPath = { diversions: [] };
export function opposingOffsetAt(s) {
  for (const d of opposingPath.diversions) if (s >= d.from && s <= d.to) return d.offsetAt(s);
  return 0;
}
export let opposingLine = null;
/** FB12: this run's two wrong-line crossovers (up → down beyond the first station, down → up at the far one), or empty. */
export let wrongLineLines = [];
let routeGeom = null;
export function setWrongLineTrack(plan) {
  wrongLineLines = [];
  if (!plan || !routeGeom) return;
  const d = DOWN_LINE_OFFSET;
  const smooth = (a, b, s) => {
    const x = Math.min(1, Math.max(0, (s - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };
  const out = createLine(`wl-out-${plan.fromId}`, (s) => d * smooth(plan.xA.from, plan.xA.to, s), plan.xA.from - 2, plan.xA.to + 2, routeGeom);
  out.crossover = { stationId: plan.fromId, wrongLine: true, ...plan.xA };
  const back = createLine(`wl-in-${plan.toId}`, (s) => d * (1 - smooth(plan.xB.from, plan.xB.to, s)), plan.xB.from - 2, plan.xB.to + 2, routeGeom);
  back.crossover = { stationId: plan.toId, wrongLine: true, ...plan.xB };
  wrongLineLines = [out, back];
}

onRouteChange((r) => {
  lines = buildLines(r);
  mainLine = lines[0];
  downLine = lines.find((l) => l.id === 'down') ?? null;
  branchLines = lines.filter((l) => l.branch);
  extraLines = buildExtraLines(r);
  crossoverLines = buildCrossovers(r);
  ({ sites: haltSites, lines: haltLoopLines } = buildHaltLoops(r));
  playerPath.diversions = [];
  playerLine = createLine('player', playerOffsetAt, 0, r.geometry.length, r.geometry);
  opposingPath.diversions = [];
  opposingLine = createLine('opposing', opposingOffsetAt, 0, r.geometry.length, r.geometry);
  routeGeom = r.geometry;
  wrongLineLines = [];
});
