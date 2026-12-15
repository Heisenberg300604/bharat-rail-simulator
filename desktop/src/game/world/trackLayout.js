// All tracks in the world: the main line, the down main (double-line routes)
// and every station's yard/loop tracks. A "line" follows the route at a
// lateral offset that may change smoothly, which is how yard tracks fan out
// from (and merge back into) the running line. Lines expose the same
// sample() API as the route (incl. elevation y), so every geometry helper
// works on both. Rebuilt whenever the active route changes.
import { route, onRouteChange } from '../routes/activeRoute.js';
import { yardTrackSpans, junctionBranchSpans, branchOffset, YARD_TRANSITION } from '../routes/buildRoute.js';
import { terrain } from './terrain.js';
import { DOWN_LINE_OFFSET } from '../routes/stationLayouts.js';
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
    list.push(createLine(t.id, offsetFn, sStart, sEnd, geo));
  }
  return list;
}

export let lines = [];
/** Junction branch lines only (scenery keeps clear of them: placement.inStationYard). */
export let branchLines = [];
export let mainLine = null;
export let downLine = null; // null on single-line routes
export let playerLine = null; // dynamic line following active dispatch turnouts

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
});
