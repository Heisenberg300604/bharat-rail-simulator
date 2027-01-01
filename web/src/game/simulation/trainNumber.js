// FB2: the player's train number and name (docs/FEEDBACK_PLAN_2026-12.md §3.3).
// Format after Indian Railways' five-digit scheme as described on Wikipedia, "Train numbering in India"
// (https://en.wikipedia.org/wiki/Train_numbering_in_India, rev. 1392250927, which cites IRFCA faq-number;
// IRFCA itself refused the read): 1XXXX/2XXXX long-distance, second digit = zone (0 Konkan, 1 Central,
// 3 Eastern/East Central, 4 Northern, 5 NF/North Eastern, 6 Southern, 7 South Central, 8 South Eastern/
// SEC/East Coast, 9 Western), Y2XXX superfast with a regional third digit, Y20XX Shatabdi, 26NXX Vande Bharat.
// GAME NUMBERS: the last digits are made up (from the route id), so a number may match a real train by chance.
// Goods trains have no public number (not covered by the source), so they get none.
// Pure (no Three.js / React), tested with node --test.

/** Zone digit by zone name. Zones split across two digits on the source page take the first one listed here (game choice). */
export const ZONE_DIGIT = {
  Konkan: 0,
  Central: 1,
  'West Central': 9,
  'North Central': 4,
  Eastern: 3,
  'East Central': 3,
  Northern: 4,
  'North Western': 4,
  'Northeast Frontier': 5,
  'North Eastern': 5,
  Southern: 6,
  'South Western': 6,
  'South Central': 7,
  'South Eastern': 8,
  'South East Central': 8,
  'East Coast': 8,
  Western: 9,
};

/** The classic routes' zones: the real line each is inspired by. */
export const CLASSIC_ROUTE_ZONE = {
  'ndls-gzb': 'Northern',
  gatimaan: 'Northern',
  'bhor-ghat': 'Central',
  konkan: 'Konkan',
  pamban: 'Southern',
  'howrah-bandel': 'Eastern',
};

/** "Northern Railway" / "Konkan Railway Corporation" → digit, or null when unknown. */
export function zoneDigit(zoneName) {
  if (!zoneName) return null;
  const key = String(zoneName)
    .replace(/\s+Railway.*$/i, '')
    .replace(/–|-/g, ' ')
    .trim();
  return Object.hasOwn(ZONE_DIGIT, key) ? ZONE_DIGIT[key] : null;
}

/** Small stable hash (FNV-1a) so the same route always gives the same number. */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Kind of service by the player's consist id (CONSISTS in gameConfig). */
export function serviceKind(consistId, consist = {}) {
  if (consist.passenger === false) return 'goods';
  if (consist.type === 'vb') return 'vandeBharat';
  if (consistId === 'shatabdi') return 'shatabdi';
  if (consistId === 'humsafar' || consistId === 'tejas' || consistId === 'duronto') return 'premium';
  if (consist.type === 'lhb') return 'superfast';
  return 'express';
}

const KIND_NAME = {
  express: 'Express',
  superfast: 'Superfast Express',
  shatabdi: 'Shatabdi Express',
  vandeBharat: 'Vande Bharat Express',
  goods: 'Goods train',
};
const PREMIUM_NAME = { humsafar: 'Humsafar Express', tejas: 'Tejas Express', duronto: 'Duronto Express' };

/**
 * @param o { routeId, consistId, consist, zone: zone name, from: origin name, to: destination name }
 * @returns { number: '12415' | null, name: 'New Delhi – Ghaziabad Superfast Express', kind }
 */
export function trainIdentity({ routeId, consistId, consist = {}, zone, from, to }) {
  const kind = serviceKind(consistId, consist);
  const z = zoneDigit(zone) ?? 4; // unknown zone: Northern (game choice)
  const r = z === 0 ? 1 : z; // superfast regional digit: 0 is the all-zone Shatabdi code, so Konkan uses 1 (game choice)
  const h = hash(`${routeId}|${kind}`);
  const two = String(h % 100).padStart(2, '0');
  const three = String(h % 1000).padStart(3, '0');
  let number = null;
  if (kind === 'express') number = `1${z}${three}`;
  else if (kind === 'superfast') number = `12${r}${two}`;
  else if (kind === 'premium') number = `22${r}${two}`;
  else if (kind === 'shatabdi') number = `120${two}`;
  else if (kind === 'vandeBharat') number = `26${r}${two}`;
  const label = kind === 'premium' ? PREMIUM_NAME[consistId] : KIND_NAME[kind];
  const name = from && to ? `${from} – ${to} ${label}` : label;
  return { number, name, kind };
}
