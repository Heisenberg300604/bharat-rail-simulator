// Which rail recordings (rail/sounds.json) the audio engine uses, decided from
// the index BEFORE anything is downloaded. Pure: no Web Audio, no Three.js
// (tested in railSounds.test.js).
//
// A recording is found by its name prefix, so adding one needs no code change.
// RAIL_RULES is the single source of truth: the engine stores each decoded
// buffer under the `slot` that classifyRailSound gave it here.

/** File types the engine will try to decode. */
export const RAIL_AUDIO_EXT = /\.(mp3|ogg|wav|m4a)$/i;

/**
 * Name rules, checked in order (the first match wins).
 * multi: every matching file is kept (a list the engine picks from);
 * otherwise one file fills the slot: the alphabetically first name.
 * group: fetched later as part of that ON_DEMAND group (audioManifest.js), not at Start.
 */
export const RAIL_RULES = [
  { slot: 'rollExt', test: (n) => n.startsWith('roll-ext'), multi: true, bed: true },
  { slot: 'rollInt', test: (n) => n.startsWith('roll-int'), multi: true, bed: true },
  { slot: 'jointExt', test: (n) => n.startsWith('joint-ext'), multi: true },
  { slot: 'jointInt', test: (n) => n.startsWith('joint-int'), multi: true },
  { slot: 'turnout', test: (n) => n.startsWith('turnout'), multi: true },
  { slot: 'brakeSqueal', test: (n) => n.startsWith('brake-squeal') },
  { slot: 'squeal', test: (n) => n.startsWith('squeal') },
  { slot: 'passby', test: (n) => n.startsWith('passby'), multi: true, group: 'aiPass' },
  { slot: 'hornOnboard', test: (n) => n.startsWith('horn-alt-onboard') },
  { slot: 'locoIdle', test: (n) => /^loco-.*(traction-idle|transformer)/.test(n) },
  { slot: 'locoBlower', test: (n) => /^loco-.*(aux|blower|fan)/.test(n) },
  { slot: 'locoCompressor', test: (n) => /^loco-.*compressor/.test(n) },
];

const RULE_BY_SLOT = Object.fromEntries(RAIL_RULES.map((r) => [r.slot, r]));

/** The rule for a recording name (file name without folder and extension), or null if none matches. */
export function classifyRailSound(name) {
  return RAIL_RULES.find((r) => r.test(name)) ?? null;
}

/**
 * The rail recordings worth downloading, in index order. Each item:
 * { entry, file, name, slot, speed, group, alternates }.
 *  - entries that match no rule (or are not audio) are left out;
 *  - rolling beds: one per (set, recorded speed) — the alphabetically first
 *    name, the same tie rule the engine's sortBands uses;
 *  - single slots (squeal, brake squeal, loco sounds, onboard horn): exactly one
 *    file, the alphabetically first name; the others are listed in `alternates`
 *    (alphabetical) and fetched only if it fails to load.
 * speed = recordedSpeedKmh as a number, or null.
 */
export function planRailSounds(index) {
  const items = [];
  for (const entry of Array.isArray(index) ? index : []) {
    const raw = String(entry?.file || '');
    if (!RAIL_AUDIO_EXT.test(raw)) continue;
    const file = raw.replace(/^.*\//, '');
    const name = file.replace(/\.[^.]+$/, '');
    const rule = classifyRailSound(name);
    if (!rule) continue;
    items.push({ entry, file, name, slot: rule.slot, speed: Number(entry.recordedSpeedKmh) || null, group: rule.group ?? null, alternates: [] });
  }
  const keyOf = (it) => {
    const rule = RULE_BY_SLOT[it.slot];
    if (rule.bed) return `${it.slot}|${it.speed ?? 70}`;
    return rule.multi ? null : it.slot;
  };
  const winners = new Map(); // key -> items sharing it, alphabetical
  for (const it of items) {
    const key = keyOf(it);
    if (key === null) continue;
    if (!winners.has(key)) winners.set(key, []);
    winners.get(key).push(it);
  }
  for (const list of winners.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return items.filter((it) => {
    const key = keyOf(it);
    if (key === null) return true;
    const list = winners.get(key);
    // a second bed at the same speed would be dropped by sortBands anyway: never fetch it
    if (list[0] !== it) return false;
    if (!RULE_BY_SLOT[it.slot].bed) it.alternates = list.slice(1);
    return true;
  });
}
