// The station announcer: which Hindi recording plays next, and when. Pure (tested in stationAnnouncer.test.js);
// audioEngine.js plays what it picks. Owner's timing (2026-12-23): quiet for the first 5–6 s of a run, then one
// announcement, then 10 s of quiet after it ends, then a different one; only near a station.
// The recordings are made by scripts/announcements/ (lines.mjs has every line and id).

export const ANNOUNCE = {
  firstDelay: 5.5, // s of quiet after a run starts
  gap: 10, // s of quiet after an announcement ends
  near: 0.15, // station proximity (0…1) from which one may start: about 245 m from the platform
  memory: 10, // an announcement is not heard again until this many others have played
  lateS: 60, // our train is announced as late beyond this
};

export const GENERAL_LINES = [
  'g-edge', 'g-moving', 'g-tracks', 'g-footboard', 'g-luggage', 'g-unclaimed', 'g-clean', 'g-ticket', 'g-smoke',
  'g-strangers', 'g-help', 'g-chain', 'g-children', 'g-fire', 'g-selfie', 'g-seniors',
];
/** Other trains (scenery only): the city each one names. */
export const OTHER_TRAINS = ['NDLS', 'HWH', 'MMCT', 'MAS', 'PUNE', 'BPL', 'PRYJ', 'NGP', 'PNBE', 'LKO', 'JP', 'ADI'];

/** Lines about a train follow the chime; safety messages do not. */
export const hasChime = (id) => !id.startsWith('g-');

/**
 * What the station says about the player's own train now, or null.
 * ctx: { code, origin, destination, state: 'approach' | 'standing' | null, late (s), loop, freight }
 */
export function ownTrainLine(ctx) {
  if (!ctx.state || ctx.freight || !ctx.origin || !ctx.destination) return null; // goods trains are not announced
  if (ctx.state === 'standing') return ctx.code === ctx.destination ? null : `st-${ctx.destination}`;
  if (ctx.code === ctx.destination) return ctx.loop ? 'platform-change' : `fr-${ctx.origin}`;
  return (ctx.late ?? 0) > ANNOUNCE.lateS ? `lt-${ctx.destination}` : `to-${ctx.destination}`;
}

/** Everything else that suits this station. `welcome`: it has its own welcome recording. */
export function fillerLines(ctx) {
  const skip = [ctx.code, ctx.origin, ctx.destination];
  const others = OTHER_TRAINS.filter((c) => !skip.includes(c)).map((c) => `o-${c}`);
  return [...GENERAL_LINES, ...others, ...(ctx.welcome ? [`w-${ctx.code}`] : [])];
}

export function createAnnouncer(random = Math.random) {
  let wait = ANNOUNCE.firstDelay;
  let wasBusy = false;
  let recent = [];
  let said = new Set(); // own-train lines already given: station + line
  const pick = (ctx) => {
    const own = ownTrainLine(ctx);
    if (own && !said.has(`${ctx.code}:${own}`)) {
      said.add(`${ctx.code}:${own}`);
      return own;
    }
    const all = fillerLines(ctx);
    const fresh = all.filter((id) => !recent.includes(id));
    // trains and safety messages take turns (the welcome counts as a train line: it has the chime)
    const chime = recent.length ? !hasChime(recent[recent.length - 1]) : true;
    const turn = fresh.filter((id) => hasChime(id) === chime);
    const list = turn.length ? turn : fresh.length ? fresh : all;
    return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  };
  return {
    /** A new run: quiet first, and our train may be announced again. What was heard lately stays avoided. */
    reset() {
      wait = ANNOUNCE.firstDelay;
      wasBusy = false;
      said = new Set();
    },
    /** dt s of play; busy = one is loading or playing. Returns the id to play now, or null. */
    update(dt, busy, ctx) {
      if (busy) {
        wasBusy = true;
        return null;
      }
      if (wasBusy) {
        wasBusy = false;
        wait = ANNOUNCE.gap;
      }
      wait = Math.max(0, wait - dt);
      if (wait > 0 || !ctx || !(ctx.near > ANNOUNCE.near)) return null;
      const id = pick(ctx);
      recent = [...recent, id].slice(-ANNOUNCE.memory);
      wasBusy = true; // even if it fails to load, the next one waits its 10 s
      return id;
    },
  };
}
