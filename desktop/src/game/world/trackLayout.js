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
import { crossoverSpan, crossoverOffset, crossoverAvoid } from '../simulation/reception.js';
import { activeOffsetAt, buildTurnouts } from '../simulation/turnouts.js';

let getTurnouts = () => null;
export function setTurnoutSource(fn) {
  getTurnouts = fn;
}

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
  // inter-station crossovers (both entry and return ends)
  for (const t of buildTurnouts(r).turnouts) {
    if (t.kind !== 'crossover') continue;
    const { sStart, sEnd, fromOffset, toOffset } = t;
    const offsetFn = (s) => fromOffset + (toOffset - fromOffset) * smoothstep(sStart, sEnd, s);
    const line = createLine(t.id, offsetFn, sStart, sEnd, geo);
    line.turnout = true;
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

export function buildExtraLines(r) {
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
export function buildCrossovers(r) {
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
  return out;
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
/** Junction branch lines only (scenery keeps clear of them: placement.inStationYard). */
export let branchLines = [];
export let mainLine = null;
export let downLine = null; // null on single-line routes
/** The player's train: the main line, or the loop/crossover its turnouts lead to (simulation/turnouts.js). Draw and film the player's train on this, never on `mainLine`. */
export let playerLine = null;


onRouteChange((r) => {
  lines = buildLines(r);
  mainLine = lines[0];
  downLine = lines.find((l) => l.id === 'down') ?? null;
  branchLines = lines.filter((l) => l.branch);
  const baseLine = createLine('player', (s) => activeOffsetAt(getTurnouts(), s), 0, r.geometry.length, r.geometry);
  playerLine = {
    ...baseLine,
    sample(s, out = {}) {
      if (!getTurnouts()?.activeCount) return mainLine.sample(s, out);
      return baseLine.sample(s, out);
    },
  };
  extraLines = buildExtraLines(r);
  crossoverLines = buildCrossovers(r);
});
