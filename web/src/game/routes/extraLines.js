// MT1–MT3 for generated routes (Bharat Network legs): where a double line gets a 3rd/4th running line,
// and which trains run on them. Pure data, no Three.js, so it is tested with node --test.
//
// Line layout (world/trackLayout.js EXTRA_LINE): up slow | up main | down main | down slow; each extra
// line leaves its own main through a 260 m turnout before `from` and rejoins after `to`.
// Which stretches have extra lines is a GAME ASSUMPTION (seeded per leg): many Indian trunk routes are
// being tripled and quadrupled, but the generated legs have no real track plan.

export const EXTRA_FAN_M = 260; // world/trackLayout.js EXTRA_LINE.fan
const FOUL_M = 170; // simulation/aiTraffic.js EXTRA_FOUL_M

/** Rough train length for planning (same estimate as routes.test.js): loco + coaches/wagons (+ van). */
export function plannedLength(t) {
  return 30 + t.coaches * (t.type === 'boxn' ? 11 : 24.5);
}

/**
 * Free stretches between stations, bridges, tunnels and terrain zones, as [from, to] (turnouts included).
 * Down-side lines keep 1.5 km off hub platforms: a junction's branch line leaves on that side.
 */
function freeGaps(L, blocks) {
  const sorted = blocks.slice().sort((a, b) => a[0] - b[0]);
  const gaps = [];
  let cur = 0;
  for (const [a, b] of sorted) {
    if (a > cur) gaps.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (L > cur) gaps.push([cur, L]);
  return gaps;
}

/**
 * @param o { L, V, stations: [{ platformStart, platformEnd }], bridges, tunnels, zones: [{ from, to, ramp }], rand }
 *          `rand` is the leg's OWN stream for this (never the main generator's, so nothing else moves).
 * @returns { extraLines: [{ side, from, to }], extraTraffic: [...] } (traffic indexes into extraLines)
 */
export function planExtraLines({ L, V, stations, bridges = [], tunnels = [], zones = [], rand }) {
  const hubs = [stations[0], stations[stations.length - 1]];
  const common = [
    ...stations.map((st) => [st.platformStart - 450, st.platformEnd + 450]),
    ...[...bridges, ...tunnels].map((x) => [x.from - 120, x.to + 120]),
    ...zones.map((z) => [z.from - (z.ramp ?? 300) - 60, z.to + (z.ramp ?? 300) + 60]),
  ];
  const upGaps = freeGaps(L, common);
  const downGaps = freeGaps(L, [...common, ...hubs.map((st) => [st.platformStart - 1500, st.platformEnd + 1500])]);
  const usable = ([a, b]) => [a + EXTRA_FAN_M + 40, b - EXTRA_FAN_M - 40];

  const extraLines = [];
  const place = (side, [a, b], minLen) => {
    const len = Math.min(b - a, 2500 + rand() * 6000);
    if (len < minLen) return null;
    const from = Math.round(a + (b - a - len) * rand());
    const line = { side, from, to: Math.round(from + len) };
    extraLines.push(line);
    return line;
  };
  for (const g of downGaps) {
    const [a, b] = usable(g);
    if (b - a < 1500 || rand() > 0.75) continue;
    const kind = rand(); // < 0.45 four lines, < 0.75 a down slow line only, else an up slow line only
    if (kind < 0.75) {
      const dn = place('down', [a, b], 1500);
      if (dn && kind < 0.45) {
        // the up slow line starts a little later and ends a little earlier: double → triple → quad → triple → double
        const inset = 300 + rand() * 600;
        if (dn.to - dn.from - 2 * inset >= 1300) extraLines.push({ side: 'up', from: Math.round(dn.from + inset), to: Math.round(dn.to - inset * (0.6 + rand() * 0.8)) });
      }
    } else {
      const up = upGaps.map(usable).find(([ua, ub]) => ua <= a + 1 && ub >= b - 1) ?? [a, b];
      place('up', up, 1500);
    }
  }
  // up-only gaps near the hubs (the down side keeps clear of junction branches there)
  for (const g of upGaps) {
    const [a, b] = usable(g);
    if (b - a < 1500 || extraLines.some((x) => x.side === 'up' && x.from < b && x.to > a) || rand() > 0.35) continue;
    place('up', [a, b], 1500);
  }
  // every double-line leg gets at least one: the longest free stretch (draws nothing more from `rand` otherwise,
  // so legs that already have lines are unchanged)
  if (!extraLines.some((x) => x.side === 'up')) {
    const longestUp = upGaps.map(usable).sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0];
    if (longestUp) place('up', longestUp, 1500);
  }
  extraLines.sort((x, y) => x.from - y.from || (x.side === 'up' ? -1 : 1));

  // ---- traffic: one train per line
  const vAvg = Math.max(40, V * 0.6) / 3.6; // the player's rough average speed (m/s)
  const reachAt = (s) => 60 + s / vAvg; // when the player gets to s (brake release + running)
  const originEnd = stations[0].platformEnd;
  let aheadUsed = false;
  const extraTraffic = [];
  extraLines.forEach((x, line) => {
    const span = x.to - x.from;
    if (x.side === 'down') {
      const goods = rand() < 0.5;
      const t = goods
        ? { id: `dn-slow-goods-${line}`, type: 'boxn', livery: 'boxn', loco: 'wag9', coaches: 30, maxKmh: Math.min(V, 60) }
        : { id: `dn-slow-local-${line}`, type: 'icf', livery: 'icfBlue', coaches: 12, maxKmh: Math.min(V, 90) };
      const len = plannedLength(t);
      if (span < len + 500) return;
      const startFront = Math.round(x.to + 140 - len);
      const stopFront = x.from + 60;
      // meet the player somewhere along the line: it sets off so it is running when they get there
      const meet = (x.from + x.to) / 2;
      const runFor = (startFront - meet) / ((t.maxKmh * 0.75) / 3.6);
      extraTraffic.push({ line, ...t, departAt: Math.max(20, Math.round(reachAt(meet) - runFor - 40 * rand())), startFront, stopFront, vanish: true });
    } else {
      const isSecond = aheadUsed;
      const t = isSecond
        ? { id: `up-parallel-exp-${line}`, dir: 1, type: 'lhb', livery: 'shatabdi', loco: 'wap5', coaches: 10, maxKmh: Math.min(V, 130) }
        : { id: `up-slow-goods-${line}`, dir: 1, type: 'boxn', livery: 'boxn', loco: 'wag9', coaches: rand() < 0.5 ? 30 : 24, maxKmh: Math.min(V, 50) };
      const len = plannedLength(t);
      if (span < len + 500) return;
      const aheadFront = x.from - FOUL_M - 40;
      if (!aheadUsed && aheadFront - len > originEnd + 320 && aheadFront < originEnd + 3500) {
        aheadUsed = true;
        extraTraffic.push({ line, ...t, id: `up-ahead-goods-${line}`, appear: 'start', departAt: 0, startFront: Math.round(aheadFront), stopFront: x.to - 60 });
        return;
      }
      aheadUsed = true;
      const startFront = Math.round(x.from - 150 + len);
      extraTraffic.push({ line, ...t, departAt: Math.max(15, Math.round(reachAt(x.from) - 120 - 40 * rand())), startFront, stopFront: x.to - 60 });
    }
  });
  return { extraLines, extraTraffic };
}

/**
 * Problems with a built route's extra lines and their trains (empty = fine), for the tests.
 * `terrain` (world/terrain.js createTerrain) checks that the ground beside each line is level with the
 * track (the formation is not widened for them); `branches` (buildRoute junctionBranchSpans) must keep
 * clear of down-side lines.
 */
export function extraLineProblems(r, terrain = null, branches = []) {
  const out = [];
  const FAN = EXTRA_FAN_M;
  for (const [i, x] of r.extraLines.entries()) {
    const a = x.from - FAN;
    const b = x.to + FAN;
    const where = `${r.id} line ${i} (${x.side} ${x.from}–${x.to})`;
    if (!(a > 0 && b < r.length && x.to - x.from >= 1000)) out.push(`${where}: outside the route or too short`);
    for (const st of r.stations) if (!(b < st.platformStart - 450 || a > st.platformEnd + 450)) out.push(`${where}: runs into ${st.id}`);
    for (const z of [...r.bridges, ...r.tunnels]) if (!(b < z.from - 60 || a > z.to + 60)) out.push(`${where}: over a bridge/tunnel`);
    for (const y of r.extraLines) if (y !== x && y.side === x.side && y.from - FAN < b && y.to + FAN > a) out.push(`${where}: overlaps another ${x.side} line`);
    if (x.side === 'down') for (const br of branches) if (br.from < b + 200 && br.to > a - 200) out.push(`${where}: crosses a junction branch`);
    if (terrain) {
      const lat = x.side === 'up' ? 9.0 : -14.3;
      for (let s = a; s <= b; s += 40) {
        const ty = r.geometry.heightAt(s);
        for (const dl of [-3.5, 0, 3.5, 6]) {
          const l = lat + (x.side === 'up' ? dl : -dl);
          const dev = terrain.groundY(s, l) - ty;
          if (Math.abs(dev) > 0.8) {
            out.push(`${where}: ground ${dev.toFixed(1)} m off the track at s ${Math.round(s)}, lat ${l}`);
            s = b + 1;
            break;
          }
        }
      }
    }
  }
  for (const t of r.extraTraffic) {
    const x = r.extraLines[t.line];
    const where = `${r.id}/${t.id}`;
    if (!x) {
      out.push(`${where}: no line ${t.line}`);
      continue;
    }
    const len = plannedLength(t);
    const lo = Math.min(t.startFront, t.stopFront) - (t.dir === 1 ? len : 0);
    const hi = Math.max(t.startFront, t.stopFront) + (t.dir === 1 ? 0 : len);
    const restLo = t.stopFront - (t.dir === 1 ? len : 0);
    const restHi = t.stopFront + (t.dir === 1 ? 0 : len);
    if (!(restLo > x.from - FAN * 0.6 && restHi < x.to + FAN * 0.6)) out.push(`${where}: comes to rest on the main`);
    if ((t.dir === 1) !== (x.side === 'up')) out.push(`${where}: runs against its line's direction`);
    if (t.dir * (t.stopFront - t.startFront) <= 0) out.push(`${where}: stop behind its start`);
    for (const st of r.stations) if (!(hi < st.platformStart - 300 || lo > st.platformEnd + 300)) out.push(`${where}: runs through ${st.id}'s platforms`);
    // off its own line's span it stands on the main: only allowed for a train ahead of the player (MT3)
    if (lo < x.from - FAN && t.appear !== 'start') out.push(`${where}: starts on the main but is not a train ahead`);
    if (hi > x.to + FAN) out.push(`${where}: runs onto the main beyond its line`);
  }
  return out;
}
