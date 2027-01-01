// FB6: where on Earth a route's sky is, and on which date (setting `gameDate`). Pure, no Three.js (+test).
//
// Places: the point halfway between a route's two end stations (game assumption: the game's routes are
// condensed, so one point stands for the whole run). Coordinates are Wikidata's (docs/network-data/coords.json):
// network hubs carry them in indiaNetwork.js; the classic routes' end stations are copied here with their items.
import { NETWORK } from '../network/indiaNetwork.js';
import { sunTimes } from './sunPosition.js';

/** Classic routes: their two end stations (Wikidata item, lat, lon), from coords.json. */
const CLASSIC_ENDS = {
  'ndls-gzb': [{ code: 'NDLS', wd: 'Q2742296', lat: 28.64231, lon: 77.22 }, { code: 'GZB', wd: 'Q12423514', lat: 28.6497, lon: 77.4311 }],
  'bhor-ghat': [{ code: 'KJT', wd: 'Q6371235', lat: 18.91116, lon: 73.32069 }, { code: 'LNL', wd: 'Q6669650', lat: 18.74888, lon: 73.40766 }],
  konkan: [{ code: 'THVM', wd: 'Q24885669', lat: 15.62955, lon: 73.8761 }, { code: 'MAO', wd: 'Q12444973', lat: 15.26791, lon: 73.97072 }],
  pamban: [{ code: 'MMM', wd: 'Q63355261', lat: 9.28052, lon: 79.15735 }, { code: 'RMM', wd: 'Q15271615', lat: 9.28097, lon: 79.30679 }],
  gatimaan: [{ code: 'MTJ', wd: 'Q15251338', lat: 27.48015, lon: 77.67312 }, { code: 'AGC', wd: 'Q3634740', lat: 27.15799, lon: 77.99015 }],
  'howrah-bandel': [{ code: 'HWH', wd: 'Q986105', lat: 22.58287, lon: 88.34281 }, { code: 'BDC', wd: 'Q4854508', lat: 22.92362, lon: 88.37833 }],
};

const mid = (a, b) => ({ lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 });

/** { lat, lon } of a route (classic id or `net-<from>-<to>`), or null if unknown. */
export function placeFor(routeId, network = NETWORK) {
  const ends = CLASSIC_ENDS[routeId];
  if (ends) return mid(ends[0], ends[1]);
  const m = /^net-([a-z0-9]+)-([a-z0-9]+)$/.exec(routeId ?? '');
  if (!m) return null;
  const a = network.hubs[m[1].toUpperCase()];
  const b = network.hubs[m[2].toUpperCase()];
  return a?.lat != null && b?.lat != null ? mid(a, b) : null;
}

/** Setting `gameDate`: today's date, or a fixed day of the current year (solstices and equinoxes, rounded to the 21st). */
export const GAME_DATES = {
  today: { label: "Today's date" },
  winter: { label: 'Winter (21 Dec)', month: 12, day: 21 },
  spring: { label: 'Spring (21 Mar)', month: 3, day: 21 },
  summer: { label: 'Summer (21 Jun)', month: 6, day: 21 },
  monsoonEnd: { label: 'Monsoon end (21 Sep)', month: 9, day: 21 },
};

/** The calendar date a setting means; `now` is the player's clock (its local date stands for the date in India). */
export function gameDateFor(key, now = new Date()) {
  const d = GAME_DATES[key] ?? GAME_DATES.today;
  if (d.month) return { year: now.getFullYear(), month: d.month, day: d.day };
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

/** Everything the sky needs for a run: place, date and that day's sunrise/noon/sunset (s after midnight IST). Null without a place. */
export function skyPlaceFor(routeId, dateKey, now = new Date(), network = NETWORK) {
  const p = placeFor(routeId, network);
  if (!p) return null;
  const date = gameDateFor(dateKey, now);
  return { lat: p.lat, lon: p.lon, date, times: sunTimes(p.lat, p.lon, date) };
}
