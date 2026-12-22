#!/usr/bin/env node
// build-credits.mjs — writes Assets/_Game/UI/Resources/Credits/credits.json, the list the Credits / About screen
// (Scripts/UI/CreditsScreen.cs) shows, from what the app actually SHIPS (everything under a Resources folder goes
// into the APK):
//
//   models   Assets/Resources/Models/<Folder>/<id>.glb + <id>-LICENSE.txt (Sketchfab licence copy: title, source,
//            author, licence). A GLB without a LICENSE file must be one of OWN_MODELS (the owner's own models),
//            or the script fails.
//   sounds   Assets/_Game/Audio/Resources/Audio/<group>/*.wav, matched by base name to
//              rail/sounds.json, ambience/sounds.json   (machine-readable, from the web)
//              horns/CREDITS.md                          (table: file | "title", url | creator | licence)
//              web/docs/ASSET_CREDITS.md "Original files" table (misc/: the web's root audio files)
//            A shipped WAV with no credit entry fails the script.
//   software glTFast (Packages/manifest.json), Apache License 2.0.
//
// Assets that are not shipped (e.g. the station building GLB in Assets/_Game/Models/Station, sounds the converter
// skipped) are not listed. CC BY items are listed one per source with title, author, licence and source URL;
// CC0 items are grouped by creator. Text is kept to the UI font's characters (ASCII + HudText.Extra).
//
// Run from mobile/ after convert-models.mjs / convert-audio.mjs:   node scripts/build-credits.mjs
// Reads web/ (never writes to it).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MOBILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = process.env.WEB_DIR ?? path.resolve(MOBILE, '..', 'web');
const MODELS = path.join(MOBILE, 'Assets/Resources/Models');
const AUDIO = path.join(MOBILE, 'Assets/_Game/Audio/Resources/Audio');
const OUT = path.join(MOBILE, 'Assets/_Game/UI/Resources/Credits/credits.json');

// The owner's own Blender models (web/docs/ASSET_CREDITS.md: "the owner's own model ... No third-party licence").
const OWN_MODELS = {
  'icf-blue': 'Blue ICF coach 3D model',
  'ohe-mast': 'OHE cantilever mast 3D model',
  'signal-cls': 'Colour-light signal 3D model',
  'tamping-machine': 'Track tamping machine 3D model',
  'tower-car': 'OHE tower car 3D model',
  'vb-cab': 'Vande Bharat driving car 3D model',
  'vb-mid': 'Vande Bharat chair car 3D model',
  'vb-mid-interior': 'Vande Bharat chair car interior 3D model',
  'icf-slr': 'Blue ICF luggage and guard van (SLR) 3D model',
  'lhb-eog': 'LHB luggage, brake and generator car 3D model',
  'lhb-slr': 'LHB luggage, guard and second-class van (LSLRD) 3D model',
  'lhb-red': 'LHB coach 3D model (red-grey, blue-grey, Humsafar, Tejas, Duronto)',
};

// Not Creative Commons: used with the author's permission as reported by the owner (web/docs/ASSET_CREDITS.md).
const PERMISSION_MODELS = {
  wdm3d: "WDM-3D diesel locomotive 3D model: made by a friend of the developer, used with the author's permission.",
};

// What each shipped model is in the game (the credit keeps the source's own title as well).
const MODEL_USE = {
  wap7: 'WAP-7 locomotive',
  wag9: 'WAG-9 locomotive',
  wap4: 'WAP-4 locomotive',
  wcam1: 'WCAM-1 locomotive (listed on Sketchfab as "WAM-4")',
  bcna: 'BCNA covered wagon',
  btpn: 'BTPN petrol tank wagon',
  bvzi: 'BVZI brake van',
};

// What a sound file is used for, by name prefix (first match wins).
const SOUND_USE = [
  ['roll-ext-vestibule', 'sound between the coaches'],
  ['roll-ext', 'rolling sound outside the train'],
  ['roll-int', 'rolling sound inside the coach'],
  ['joint-ext', 'rail joints outside'],
  ['joint-int', 'rail joints inside'],
  ['turnout', 'points and crossings'],
  ['brake-squeal', 'brake squeal'],
  ['squeal', 'flange squeal on curves'],
  ['passby', 'passing trains'],
  ['loco-aux', 'locomotive hum'],
  ['loco-', 'locomotive machinery'],
  ['horn-passing', 'horn of passing trains'],
  ['horn-kerala', 'player horn (single tone)'],
  ['horn-rajasthan', 'player horn (two-tone)'],
  ['horn-india', 'fallback horn'],
  ['horn-alt', 'onboard horn'],
  ['day-birds', 'birds by day'],
];

const LICENCE_URL = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
};

const SOUND_CHANGES = 'Excerpted, mixed to mono, filtered, loudness-normalised and re-encoded.';
const MODEL_CHANGES = 'Modified: scaled, simplified and optimised for the game; textures resized and recompressed.';

// The UI font has ASCII plus these (Scripts/UI/Hud/HudText.Extra).
const EXTRA = '—–·→←↑↓°…’²³×';
const SWAPS = { '−': '-', '‘': "'", '“': '"', '”': '"', ' ': ' ', '—': '-', '–': '-' };
function safe(s) {
  if (s == null) return '';
  let out = '';
  for (const c of String(s).normalize('NFKD')) {
    const code = c.codePointAt(0);
    if (code >= 0x20 && code <= 0x7e) out += c;
    else if (SWAPS[c] != null) out += SWAPS[c];
    else if (EXTRA.includes(c)) out += c;
    // anything else (combining accents after NFKD, other scripts) is dropped
  }
  return out.replace(/\s+/g, ' ').trim();
}

function normLicence(l) {
  const s = String(l).replace(/\*/g, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
  if (/^CC0/.test(s)) return 'CC0 1.0';
  const m = s.match(/^CC BY (\d\.\d)$/);
  if (m) return `CC BY ${m[1]}`;
  throw new Error(`unknown licence "${l}"`);
}

const fail = (msg) => { console.error(`build-credits: ${msg}`); process.exit(1); };
const base = (f) => path.basename(f).replace(/\.[^.]+$/, '');

// ───────────────────────── models

function readLicenseTxt(file) {
  const t = fs.readFileSync(file, 'utf8');
  const field = (k) => {
    const m = t.match(new RegExp(`\\*\\s*${k}:\\s*(.+)`));
    return m ? m[1].trim() : null;
  };
  const title = field('title');
  const source = field('source');
  const authorRaw = field('author');
  const licRaw = field('license type');
  if (!title || !source || !authorRaw || !licRaw) fail(`${file}: missing title/source/author/license type`);
  const am = authorRaw.match(/^(.*?)\s*\((https?:[^)]+)\)\s*$/);
  const lm = licRaw.match(/^(\S+)\s*\((https?:[^)]+)\)/);
  return {
    title, source,
    author: am ? am[1] : authorRaw,
    authorUrl: am ? am[2] : '',
    licence: normLicence(lm ? lm[1] : licRaw),
  };
}

const modelCredits = [];
const ownAssets = [];
for (const folder of fs.readdirSync(MODELS).sort()) {
  const dir = path.join(MODELS, folder);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.endsWith('.glb')) continue;
    const id = base(f);
    const lic = path.join(dir, `${id}-LICENSE.txt`);
    if (OWN_MODELS[id]) {
      ownAssets.push(`${OWN_MODELS[id]}: designed for this game by its developer.`);
    } else if (PERMISSION_MODELS[id]) {
      ownAssets.push(PERMISSION_MODELS[id]);
    } else if (fs.existsSync(lic)) {
      const c = readLicenseTxt(lic);
      if (c.licence === 'CC0 1.0') fail(`${lic}: CC0 model, add a grouping for it`);
      modelCredits.push({
        kind: 'model',
        use: MODEL_USE[id] || id.toUpperCase(),
        title: c.title,
        author: c.author,
        authorUrl: c.authorUrl,
        licence: c.licence,
        licenceUrl: LICENCE_URL[c.licence],
        source: c.source,
        changes: MODEL_CHANGES,
        files: [`${folder}/${f}`],
      });
    } else {
      fail(`${folder}/${f} ships without ${id}-LICENSE.txt and is not one of OWN_MODELS`);
    }
  }
}

// ───────────────────────── sounds

// rows of a markdown table whose first cell is `file.ext`
function tableRows(md) {
  const rows = [];
  for (const line of md.split('\n')) {
    const m = line.match(/^\|\s*`([^`]+)`(?:\s*\([^|)]*\))?\s*\|(.*)\|\s*$/);
    if (!m) continue;
    const cells = m[2].split('|').map((c) => c.trim());
    const src = cells[0] || '';
    const tm = src.match(/"([^"]+)"/);
    const um = src.match(/(https?:\/\/\S+?)(?:[\s,)]|$)/);
    rows.push({
      file: m[1],
      sourceTitle: tm ? tm[1] : '',
      sourceUrl: um ? um[1] : '',
      creator: (cells[1] || '').replace(/\*/g, ''),
      licence: cells[2] || '',
    });
  }
  return rows;
}

const soundIndex = new Map(); // "<group>/<base>" -> { sourceTitle, sourceUrl, creator, licence }
function addIndex(group, entries) {
  for (const e of entries) {
    const key = `${group}/${base(e.file)}`;
    if (!soundIndex.has(key)) soundIndex.set(key, e);
    if (e.fallbackFile) soundIndex.set(`${group}/${base(e.fallbackFile)}`, e);
  }
}
for (const g of ['rail', 'ambience']) {
  const p = path.join(AUDIO, g, 'sounds.json');
  if (fs.existsSync(p)) addIndex(g, JSON.parse(fs.readFileSync(p, 'utf8')));
}
{
  const p = path.join(AUDIO, 'horns', 'CREDITS.md');
  if (fs.existsSync(p)) addIndex('horns', tableRows(fs.readFileSync(p, 'utf8')));
}
{
  // misc/ = the web's root audio files, credited only in web/docs/ASSET_CREDITS.md ("Original files" table)
  const md = fs.readFileSync(path.join(WEB, 'docs/ASSET_CREDITS.md'), 'utf8');
  addIndex('misc', tableRows(md).filter((r) => !r.file.includes('/') && /\.(mp3|wav|flac)$/.test(r.file)));
}

const useFor = (file) => {
  for (const [p, u] of SOUND_USE) if (file.startsWith(p)) return u;
  return null;
};

const ccBySounds = new Map(); // sourceUrl -> credit
const cc0 = new Map();        // creator -> count of shipped files
let soundFiles = 0;
for (const group of fs.readdirSync(AUDIO).sort()) {
  const dir = path.join(AUDIO, group);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const f of fs.readdirSync(dir).sort()) {
    if (!/\.(wav|ogg|mp3|flac)$/.test(f)) continue;
    soundFiles++;
    const key = `${group}/${base(f)}`;
    const e = soundIndex.get(key);
    if (!e) fail(`${key}: shipped but no credit entry found`);
    const licence = normLicence(e.licence);
    const creator = safe(e.creator);
    if (licence === 'CC0 1.0') {
      cc0.set(creator, (cc0.get(creator) || 0) + 1);
      continue;
    }
    if (!e.sourceUrl) fail(`${key}: CC BY without a source URL`);
    let c = ccBySounds.get(e.sourceUrl);
    if (!c) {
      c = {
        kind: 'sound',
        use: '',
        title: safe(e.sourceTitle).replace(/\s*\((Wikimedia Commons; originally YouTube)\)$/, ''),
        author: creator,
        authorUrl: '',
        licence,
        licenceUrl: e.licenceUrl || LICENCE_URL[licence],
        source: e.sourceUrl,
        changes: SOUND_CHANGES,
        files: [],
        uses: [],
      };
      ccBySounds.set(e.sourceUrl, c);
    }
    c.files.push(key);
    const u = useFor(base(f));
    if (u && !c.uses.includes(u)) c.uses.push(u);
  }
}
for (const c of ccBySounds.values()) {
  c.use = c.uses.length ? c.uses.join(', ') : 'sound effects';
  c.use = c.use.charAt(0).toUpperCase() + c.use.slice(1);
  delete c.uses;
}

// ───────────────────────── software

const software = [];
const manifest = JSON.parse(fs.readFileSync(path.join(MOBILE, 'Packages/manifest.json'), 'utf8'));
if (manifest.dependencies['com.unity.cloud.gltfast']) {
  software.push({
    title: `Unity glTFast ${manifest.dependencies['com.unity.cloud.gltfast']}`,
    author: 'Unity Technologies and the Unity glTFast authors',
    licence: 'Apache License 2.0',
    licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
    source: 'https://github.com/Unity-Technologies/com.unity.cloud.gltfast',
  });
}

// ───────────────────────── write

const tidy = (c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === 'string' ? safe(v) : v]));
const attribution = [
  ...modelCredits,
  ...[...ccBySounds.values()].sort((a, b) => a.author.localeCompare(b.author)),
].map(tidy);

const out = {
  _source: 'GENERATED by mobile/scripts/build-credits.mjs from the shipped models and sounds; do not edit by hand.',
  attribution,
  cc0: {
    licence: 'CC0 1.0',
    licenceUrl: LICENCE_URL['CC0 1.0'],
    note: 'These recordings are public domain (CC0); no attribution is required, but we thank their recordists (Freesound).',
    creators: [...cc0.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { sensitivity: 'base' }))
      .map(([name, files]) => ({ name, files })),
  },
  own: [
    ...ownAssets,
    'Everything else is original to this game: track, signals, overhead wires, stations, terrain, scenery, ' +
      'road vehicles, the cab interior and its displays, the coach liveries and the procedural fallback trains, ' +
      'and the synthesised loco and fallback sounds.',
  ].map(safe),
  software: software.map(tidy),
  counts: { models: modelCredits.length + ownAssets.length, soundFiles },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const json = JSON.stringify(out, null, 2) + '\n';
const prev = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : null;
if (prev !== json) fs.writeFileSync(OUT, json);
console.log(`build-credits: ${attribution.length} CC BY credits (${modelCredits.length} models, ${ccBySounds.size} sound sources), ` +
  `${cc0.size} CC0 recordists, ${soundFiles} sound files${prev === json ? ' (unchanged)' : ''} -> ${path.relative(MOBILE, OUT)}`);
