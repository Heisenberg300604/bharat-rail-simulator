/**
 * Pure placement planner for track machines (tamping machine & OHE tower car) in station loops.
 * "Free" means a T3/T4 loop with no parked train AND not used by the player's run (departure/reception).
 */
export function planTrackMachineSpots({ stations, parkedLines, excludeLines = [], lines, machines }) {
  const taken = new Set([...parkedLines, ...excludeLines.filter(Boolean)]);
  const spots = [];
  for (const st of stations) {
    for (const t of st.layout?.tracks ?? []) {
      if (!/^T[34]$/.test(t.id)) continue;
      const id = `${st.id}-${t.id}`;
      if (taken.has(id)) continue;
      const line = lines.find((l) => l.id === id);
      if (line) spots.push({ st, t, line });
    }
  }
  const out = [];
  for (const m of machines) {
    for (let i = 0; i < spots.length; i++) {
      const { st, t, line } = spots[i];
      const half = m.length / 2 + 2;
      const parallel = (s) =>
        s - half > line.from &&
        s + half < line.to &&
        [-half, 0, half].every((d) => Math.abs(line.offsetAt(s + d) - t.offset) < 0.02);
      const s = [st.platformEnd + 15 + half, st.platformStart - 15 - half].find(parallel);
      if (s === undefined) continue;
      const p = {};
      line.sample(s, p);
      out.push({
        key: m.key,
        url: m.url,
        lineId: `${st.id}-${t.id}`,
        s,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: -p.heading,
      });
      spots.splice(i, 1);
      break;
    }
  }
  return out;
}
