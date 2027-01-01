// FB2: this run's timetable in railway time (docs/FEEDBACK_PLAN_2026-12.md §3.3).
// The working timetable (routes/timetable.js) gives each halt's arrival in seconds after the origin departure;
// here it becomes clock times from the booked origin departure. All times are UNWRAPPED seconds
// (railClock start + played, may pass 86400); format them with formatRailClock.
// GR 4.02: no passenger train leaves a station before its advertised time — with the railway clock on, the guard's
// right-away at a halt waits for the booked departure (dwellToBooked).
// Pure (no Three.js / React), tested with node --test.

/** Time the crew gets at the origin before the booked departure (game assumption: brakes released, BP recharged). */
export const ORIGIN_READY_S = 60;
/** Default dwell, the same as journeyManager's (`stop.dwell ?? 20`). */
const DEFAULT_DWELL_S = 20;

/** Booked origin departure: the first whole minute at least ORIGIN_READY_S after the run starts. */
export function originDeparture(start) {
  return Math.ceil((start + ORIGIN_READY_S) / 60) * 60;
}

/**
 * @param o { origin: { stationId, name }, stops: journey stops ({ stationId, name, scheduled, dwell, final }), originDepart }
 * @returns [{ stationId, name, arrive, depart, final }] — row 0 the origin (arrive null), the last row has depart null
 */
export function bookedRows({ origin, stops, originDepart }) {
  const rows = [{ stationId: origin.stationId, name: origin.name, arrive: null, depart: originDepart, final: false }];
  stops.forEach((stop, i) => {
    const final = !!stop.final || i === stops.length - 1;
    const arrive = originDepart + (stop.scheduled ?? 0);
    rows.push({ stationId: stop.stationId, name: stop.name, arrive, depart: final ? null : arrive + (stop.dwell ?? DEFAULT_DWELL_S), final });
  });
  return rows;
}

/** Empty record of what actually happened, one slot per row. */
export function emptyActuals(rows) {
  return { arrive: rows.map(() => null), depart: rows.map(() => null), missed: rows.map(() => false) };
}

/**
 * Dwell to give at a halt so the right-away is not before the booked departure (GR 4.02): the usual dwell,
 * or longer when the train is early.
 */
export function dwellToBooked(dwell, bookedDepart, now) {
  if (!Number.isFinite(bookedDepart)) return dwell;
  return Math.max(dwell, bookedDepart - now);
}

/** Seconds late (+) or early (−), or null when either time is missing. */
export function delay(actual, booked) {
  return Number.isFinite(actual) && Number.isFinite(booked) ? actual - booked : null;
}

/** "on time" within 30 s either way (the HUD's existing tolerance), else "+2:05 late" / "1:10 early". */
export function delayLabel(seconds) {
  if (seconds == null) return '';
  const a = Math.abs(Math.round(seconds));
  if (a <= 30) return 'on time';
  const m = Math.floor(a / 60);
  const s = String(a % 60).padStart(2, '0');
  return seconds > 0 ? `+${m}:${s} late` : `${m}:${s} early`;
}
