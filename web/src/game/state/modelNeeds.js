// Which 3D models to download now (CDN budget, see CLAUDE.md §5). Pure JS, no Three.js/React:
// Train.jsx and Station.jsx call it about once a second with positions read from `game`.
//  - the player's own vehicles are always needed (they are on screen from the title on);
//  - a parked vehicle is needed once its centre is within `radius` of the player;
//  - an AI vehicle is needed once its train's front is within `radius` of the player;
//  - a vehicle whose position is unknown is needed (the old behaviour: load at once).
// "Sticky" (once needed, always needed) is the caller's job: union the results (unionKeys).

/** The load radius for this screen: small while the title is up, wide when driving. */
export function modelLoadRadius(screen, radii) {
  return screen === 'loading' || screen === 'title' ? radii.title : radii.playing;
}

/**
 * @param {object[]} vehicles  Train.jsx buildVehicleList entries (isPlayer / centerS / isAi + aiIndex)
 * @param {(v: object) => string|null|undefined} keyOf  the model key a vehicle uses, or null
 * @param {{ playerS: number, radius: number, aiFrontOf?: (aiIndex: number) => number|null|undefined }} where (null = that train is not in this run)
 * @returns {string[]} sorted, unique keys
 */
export function neededModelKeys(vehicles, keyOf, { playerS, radius, aiFrontOf = () => undefined }) {
  const out = new Set();
  for (const v of vehicles) {
    const key = keyOf(v);
    if (!key || out.has(key)) continue;
    if (!v.isPlayer) {
      const s = v.isAi ? aiFrontOf(v.aiIndex) : v.centerS;
      if (s === null) continue; // FB3: an AI train that is not in this run (traffic level): never load its model
      if (Number.isFinite(s) && Number.isFinite(playerS) && Math.abs(s - playerS) > radius) continue;
    }
    out.add(key);
  }
  return [...out].sort();
}

/** Union of key lists (arrays or comma-joined strings) → sorted, comma-joined string. */
export function unionKeys(...lists) {
  const out = new Set();
  for (const l of lists) for (const k of typeof l === 'string' ? l.split(',') : l ?? []) if (k) out.add(k);
  return [...out].sort().join(',');
}
