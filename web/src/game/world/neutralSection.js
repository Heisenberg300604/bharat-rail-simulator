// Neutral sections (A2, docs/WORLD_AND_FLEET_PLAN.md §6). Pure JS, no Three.js.
//
// A neutral section is the short dead stretch of overhead wire between two
// feeding zones; the driver opens the loco circuit breaker (DJ) before it and
// closes it after. Rules followed (AC Traction Manual, ACTM):
//  • warning boards 500 m and 250 m before it (ACTM Vol I, clause 10225);
//  • an OPEN DJ board on the mast just before it and a CLOSE DJ board just
//    after it, with a separate CLOSE DJ board for EMUs (ACTM Vol II; CAMTECH
//    neutral-section module);
//  • placed on straight, level track, away from stop signals (preferably about
//    1600 m) and level crossings (ACTM Vol II).
// Game assumptions: one neutral section per route at most (real ones are tens
// of km apart and our routes are short), a 40 m dead length, OPEN/CLOSE DJ 30 m
// from its ends, the EMU CLOSE DJ board 270 m after it (about one 12-car EMU).

export const NS_HALF = 20; // half the dead length, m
const SCAN = 20; // m between candidate spots
const BOARD_ROOM = 560; // boards reach 500 m (+ margin) beyond each end
const SIGNAL_PREF = 1600; // preferred distance from any signal

/**
 * Pick the neutral section's centre on a route, or null when no spot fits.
 * @param {{ length:number, curvatureAt:(s:number)=>number, gradeAt:(s:number)=>number }} geo
 * @param {{ stations?:Array<{platformStart:number, platformEnd:number}>, signals?:Array<{s:number}>,
 *           levelCrossings?:Array<{s:number}>, bridges?:Array<{from:number,to:number,track?:boolean}>,
 *           tunnels?:Array<{from:number,to:number}> }} route
 */
export function pickNeutralSection(geo, { stations = [], signals = [], levelCrossings = [], bridges = [], tunnels = [] } = {}) {
  let best = null;
  let bestScore = -Infinity;
  const mid = geo.length / 2;
  for (let s = BOARD_ROOM + NS_HALF; s <= geo.length - BOARD_ROOM - NS_HALF; s += SCAN) {
    const from = s - NS_HALF - 60;
    const to = s + NS_HALF + 60;
    // straight and (nearly) level over the dead section and its approaches
    let ok = true;
    for (let x = from; x <= to && ok; x += 10) if (Math.abs(geo.curvatureAt(x)) > 1e-6 || Math.abs(geo.gradeAt(x)) > 1 / 300) ok = false;
    if (!ok) continue;
    // the boards stand on open line: keep the whole stretch clear of stations, bridges and tunnels
    const lo = s - NS_HALF - BOARD_ROOM;
    const hi = s + NS_HALF + BOARD_ROOM;
    const overlaps = (a, b) => a < hi && b > lo;
    if (stations.some((st) => overlaps(st.platformStart - 300, st.platformEnd + 300))) continue;
    if (bridges.some((b) => b.track !== false && overlaps(b.from - 20, b.to + 20))) continue;
    if (tunnels.some((t) => overlaps(t.from - 20, t.to + 20))) continue;
    if (levelCrossings.some((lc) => Math.abs(lc.s - s) < 300)) continue;
    const nearestSignal = signals.reduce((m, sg) => Math.min(m, Math.abs(sg.s - s)), Infinity);
    if (nearestSignal < 300) continue;
    // as far from signals as possible (up to the preferred distance), then nearer the middle
    const score = Math.min(nearestSignal, SIGNAL_PREF) - Math.abs(s - mid) * 0.01;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

/**
 * The boards for a neutral section centred at `s`, for both directions.
 * dir +1 = trains running towards higher s (boards on their left, lat > 0);
 * dir −1 = trains running the other way (boards on the far side, lat < 0).
 * kind: 'warn500' | 'warn250' | 'open' | 'close' | 'closeEmu'
 */
export function neutralSectionBoards(s) {
  const from = s - NS_HALF;
  const to = s + NS_HALF;
  const up = [
    ['warn500', from - 500],
    ['warn250', from - 250],
    ['open', from - 30],
    ['close', to + 30],
    ['closeEmu', to + 270],
  ].map(([kind, at]) => ({ kind, s: at, dir: 1 }));
  const down = [
    ['warn500', to + 500],
    ['warn250', to + 250],
    ['open', to + 30],
    ['close', from - 30],
    ['closeEmu', from - 270],
  ].map(([kind, at]) => ({ kind, s: at, dir: -1 }));
  return [...up, ...down];
}
