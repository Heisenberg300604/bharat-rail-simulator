#!/usr/bin/env node
// build-network.mjs — Bharat Network data (docs/NETWORK_PLAN.md, N0).
// Research JSON (docs/network-data/<corridor>.json: cited hubs, legs, stations,
// bridges, ghats, tunnels) → src/game/network/indiaNetwork.js + docs/NETWORK_SOURCES.md.
//
// Usage: cd web && node scripts/build-network.mjs   (then npm test)
//
// It also: drops legs already in an earlier corridor, turns corridor km into
// per-leg km (branches such as Chennai–Bengaluru count from their own start),
// places features without a published km between the stations their source
// names (kmApprox), and fills unpublished station heights with labelled
// approximate city heights (elevationAssumed).
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const WEB = join(dirname(fileURLToPath(import.meta.url)), '..') + '/';
const DIR = WEB + 'docs/network-data/';

const CORRIDORS = [
  { id: 'gt', name: 'Grand Trunk route', color: '#f08c2e' },
  { id: 'howrah', name: 'Delhi–Howrah main line (Grand Chord)', color: '#3fae5a' },
  { id: 'eastcoast', name: 'Howrah–Chennai East Coast line', color: '#3b82d6' },
  { id: 'mumbai', name: 'Delhi–Mumbai main line', color: '#e0453a' },
  { id: 'southwest', name: 'Mumbai–Chennai line and Chennai–Bengaluru', color: '#9b5de5' },
  { id: 'nagpur', name: 'Mumbai–Howrah line via Nagpur', color: '#22b8b0' },
  { id: 'odisha', name: 'Delhi–Bhubaneswar Rajdhani route', color: '#e8b923' },
  { id: 'konkan', name: 'Konkan Railway', color: '#d94f9a' },
];
// Terrain kind per leg: a GAME CHOICE from the researched terrain notes (generateLeg TERRAIN_KINDS)
const TERRAIN = {
  'NDLS-AGC': 'plains', 'AGC-VGLJ': 'ravines', 'VGLJ-BPL': 'scrub', 'BPL-ET': 'scrub', 'ET-NGP': 'forest', 'NGP-BPQ': 'blacksoil', 'BPQ-KZJ': 'forest', 'KZJ-BZA': 'plateau', 'BZA-GDR': 'delta', 'GDR-MAS': 'coast',
  'NDLS-CNB': 'plains', 'CNB-PRYJ': 'plains', 'PRYJ-DDU': 'plains', 'DDU-GAYA': 'plains', 'GAYA-DHN': 'forest', 'DHN-ASN': 'scrub', 'ASN-HWH': 'bengal',
  'HWH-KGP': 'bengal', 'KGP-BLS': 'odisha', 'BLS-CTC': 'odisha', 'CTC-BBS': 'odisha', 'BBS-VSKP': 'coast', 'VSKP-BZA': 'delta',
  'NDLS-KOTA': 'plains', 'KOTA-RTM': 'scrub', 'RTM-BRC': 'scrub', 'BRC-ST': 'plains', 'ST-MMCT': 'coast',
  'CSMT-PUNE': 'forest', 'PUNE-SUR': 'scrub', 'SUR-WADI': 'scrub', 'WADI-GTL': 'plateau', 'GTL-RU': 'plateau', 'RU-MAS': 'coast', 'MAS-KPD': 'coast', 'KPD-JTJ': 'plateau', 'JTJ-BWT': 'plateau', 'BWT-SBC': 'plateau',
  'CSMT-KYN': 'coast', 'KYN-IGP': 'forest', 'IGP-MMR': 'scrub', 'MMR-BSL': 'blacksoil', 'BSL-NGP': 'blacksoil', 'NGP-R': 'plains', 'R-BSP': 'plains', 'BSP-JSG': 'forest', 'JSG-TATA': 'forest', 'TATA-KGP': 'bengal',
  'GAYA-GMO': 'forest', 'GMO-ADRA': 'scrub', 'ADRA-HIJ': 'bengal', 'HIJ-BLS': 'odisha',
  'CSMT-ROHA': 'coast', 'ROHA-RN': 'forest', 'RN-MAO': 'forest', 'MAO-BTJL': 'coast', 'BTJL-MAJN': 'coast',
};
// No published station elevation: approximate CITY elevation, a labelled game assumption (keeps gradients the right way round)
const ASSUMED_ELEVATION = { BPL: 500, GDR: 20, PRYJ: 98, CSMT: 10, TATA: 135, BTJL: 20 };
// Feature positions not published: placed between the stations its name/notes give (approximate, kmApprox)
const FEATURE_KM = {
  Karmanasa: 803, 'Gurpa-Gujhandi ghat tunnels': 1046, Baitarani: 328, Brahmani: 355, Birupa: 380, Mahanadi: 408, Kathajodi: 415, Kuakhai: 432,
  Damodar: 1197, Dwarakeswar: 1300, Shilabati: 1335, Kangsabati: 1392,
};
const SHORT = { MAS: 'Chennai Central', VGLJ: 'Jhansi', SBC: 'Bengaluru', CSMT: 'Mumbai CSMT', DDU: 'Pt. DDU Jn', GMO: 'Gomoh', BLS: 'Balasore', HIJ: 'Hijli' };
const TERMINUS = new Set(['MAS', 'HWH', 'CSMT', 'MMCT']);
const METRO = new Set(['NDLS', 'MAS', 'HWH', 'CSMT', 'MMCT', 'SBC', 'BBS']);

const hubs = {};
const sources = [];
const corridors = [];
const seenPairs = new Set();
const notes = [];
const clean = (st) => {
  const o = { code: st.code, name: st.name, hindi: st.hindi ?? st.name };
  if (st.regional?.text) o.regional = { script: st.regional.script, text: st.regional.text };
  return o;
};
const parseGrade = (g) => (typeof g === 'string' && /1 in (\d+)/.exec(g) ? +/1 in (\d+)/.exec(g)[1] : typeof g === 'number' ? g : null);

for (const c of CORRIDORS) {
  const d = JSON.parse(readFileSync(DIR + c.id + '.json', 'utf8'));
  for (const s of d.sources) sources.push({ id: `${c.id}:${s.id}`, title: s.title, url: s.url });
  const ns = (ids) => (ids ?? []).map((x) => `${c.id}:${x}`);
  for (const h of d.hubs) {
    const prev = hubs[h.code];
    const next = {
      code: h.code,
      name: h.name.replace(/^Puratchi Thalaivar Dr\. M\.G\. Ramachandran Central \(Chennai Central\)$/, 'Chennai Central'),
      short: SHORT[h.code] ?? h.name.replace(/ Junction$/, ' Jn'),
      hindi: h.hindi,
      ...(h.regional?.text ? { regional: { script: h.regional.script, text: h.regional.text } } : {}),
      state: h.state,
      zone: h.zone ?? null,
      division: h.division ?? null,
      elevationM: h.elevationM ?? null,
      category: h.category ? h.category.replace('-', '') : null,
      src: ns(h.src),
    };
    if (!prev) hubs[h.code] = next;
    else for (const [k, v] of Object.entries(next)) if (prev[k] == null && v != null) prev[k] = v; // first corridor wins, gaps filled
  }
  const hubKm = Object.fromEntries(d.hubs.map((h) => [h.code, h.km]));
  const branchKm = {};
  const legs = [];
  for (const l of d.legs) {
    const pair = [l.from, l.to].sort().join('|');
    if (seenPairs.has(pair)) {
      notes.push(`${c.id}: ${l.from}-${l.to} already in an earlier corridor (skipped)`);
      continue;
    }
    seenPairs.add(pair);
    // chainage base: the hub's corridor km, or a branch chain (Chennai–Bengaluru counts from Chennai = 0)
    const fits = (b) => b != null && l.stations.every((s) => s.km == null || (s.km > b && s.km < b + l.realKm));
    let base = [hubKm[l.from], branchKm[l.from], 0].find(fits);
    if (base == null) {
      base = hubKm[l.from] ?? branchKm[l.from] ?? 0;
      notes.push(`${c.id}: ${l.from}-${l.to} stations do not fit any chainage`);
    }
    branchKm[l.to] = base + l.realKm;
    const rel = (km) => Math.round((km - base) * 10) / 10;
    const stations = l.stations.filter((s) => s.km != null && s.km > base && s.km < base + l.realKm).map((s) => ({ ...clean(s), km: rel(s.km) }));
    const dropped = l.stations.filter((s) => !(s.km != null && s.km > base && s.km < base + l.realKm)).map((s) => s.code);
    if (dropped.length) notes.push(`${c.id}: ${l.from}-${l.to} dropped stations without a usable km: ${dropped.join(', ')}`);
    const features = [];
    for (const f of l.features) {
      let km = f.km;
      let approx = false;
      if (km == null && f.kmRange) [km, approx] = [(f.kmRange[0] + f.kmRange[1]) / 2, true];
      if (km == null) {
        const key = Object.keys(FEATURE_KM).find((k) => f.name.includes(k));
        if (key) [km, approx] = [FEATURE_KM[key], true];
      }
      if (km == null) {
        notes.push(`${c.id}: ${l.from}-${l.to} feature without a position dropped: ${f.name}`);
        continue;
      }
      const o = { type: f.type, name: f.name.replace(/\s*\(.*$/, '').replace(/[:;,].*$/, '').trim(), km: rel(km) };
      if (approx) o.kmApprox = true;
      if (f.type === 'ghat') {
        const len = f.lengthM ? f.lengthM / 1000 : 20;
        let from = f.kmRange ? f.kmRange[0] : f.km;
        let to = f.kmRange ? Math.min(f.kmRange[1], f.kmRange[0] + len) : f.km + len;
        if (!f.kmRange && !f.lengthM) [from, to] = [f.km - 10, f.km + 10];
        o.fromKm = rel(from);
        o.toKm = rel(to);
        delete o.km;
        const g = parseGrade(f.gradient) ?? parseGrade(f.name) ?? parseGrade(f.notes);
        if (g) o.grade = g;
      } else if (f.lengthM) o.lengthM = Math.round(f.lengthM);
      if (o.km != null && !(o.km > 0 && o.km < l.realKm)) {
        notes.push(`${c.id}: ${l.from}-${l.to} feature outside the leg dropped: ${f.name} @${o.km}`);
        continue;
      }
      o.src = ns(f.src);
      features.push(o);
    }
    const key = `${l.from}-${l.to}`;
    if (!TERRAIN[key]) notes.push(`NO TERRAIN for ${key}`);
    legs.push({ from: l.from, to: l.to, realKm: l.realKm, maxKmh: l.maxKmh ?? null, double: l.double !== false, electrified: l.electrified !== false, terrain: TERRAIN[key] ?? 'plains', stations, features, src: ns(l.src) });
  }
  corridors.push({ ...c, legs });
}
// ---- station facts (docs/STATION_REALISM_PLAN.md S0): docs/station-data/stations.json
const STN = JSON.parse(readFileSync(WEB + 'docs/station-data/stations.json', 'utf8')).hubs;
// Signature look per station (game key → the builder in world/stationBuildings.js); the facts behind
// each are cited in stations.json (architecture, colour, landmarks)
const SIGNATURE = { CSMT: 'csmt', MAS: 'chennai', HWH: 'howrah', NDLS: 'newdelhi', MMCT: 'mumbaicentral', VGLJ: 'jhansi', KGP: 'kharagpur', ST: 'surat', BZA: 'vijayawada', IGP: 'igatpuri', GMO: 'gomoh' };
// Station food (cited dish in stations.json `food`; the Hindi wording on the stall board is the game's)
const FOOD = {
  NDLS: ['आलू चाट', 'Aloo Chaat'], NGP: ['तर्री समोसा', 'Tarri Samosa'], BZA: ['दाल वड़ा · इडली', 'Dal Vada · Idli'], MAS: ['रवा डोसा', 'Rava Dosa'],
  PRYJ: ['टमाटर चाट', 'Tamatar Chaat'], HWH: ['चिकन कटलेट', 'Chicken Cutlet'], KGP: ['आलू दम', 'Aloo Dum'], RTM: ['पोहा जलेबी', 'Poha Jalebi'],
  MMCT: ['बटाटा वड़ा', 'Batata Vada'], GTL: ['वेन पोंगल', 'Ven Pongal'], TATA: ['फिश करी चावल', 'Fish Curry Rice'], IGP: ['वड़ा पाव', 'Wada Pav'],
};
// Shed size: rows of parked locos (cited fleet sizes: VSKP 300, VGLJ 150+, DDU 147+, GMO 125+)
const BIG_SHED = new Set(['VSKP', 'VGLJ', 'DDU', 'GMO', 'ASN']);
// Longest platform (m) where stations.json cites one: Kharagpur 1,072.5; Howrah PF8 961; Jhansi PF1 ~770; Chennai Central ~600
const LONGEST_PF = { KGP: 1072.5, HWH: 961, VGLJ: 770, MAS: 600 };
// Igatpuri: bankers are detached here from trains out of Mumbai (stations.json landmarks); they wait on the Kalyan side
const BANKERS = { IGP: { toward: 'KYN' } };
for (const [code, h] of Object.entries(hubs)) {
  const f = STN[code];
  if (!f) {
    notes.push(`no station facts for ${code}`);
    continue;
  }
  const cat = f.category ? f.category.replace('-', '') : null;
  // the network research is newer where both have a grade; station data fills the gaps
  if (cat && h.category && cat !== h.category) notes.push(`${code}: category ${h.category} (network) kept; station data says ${cat} (${f.categoryYear})`);
  if (cat && !h.category) h.category = cat;
  const sheds = (f.sheds ?? [])
    .filter((s) => !/^None|nearby/i.test(s))
    .map((s) => (/workshop/i.test(s) ? 'workshop' : /DEMU/.test(s) ? 'demu' : /Diesel & Electric/i.test(s) ? 'mixed' : /diesel/i.test(s) ? 'diesel' : 'electric'));
  h.station = {
    platforms: f.platforms ?? null,
    ...(SIGNATURE[code] ? { signature: SIGNATURE[code] } : {}),
    ...(sheds.length ? { sheds, shedSize: BIG_SHED.has(code) ? 'big' : 'normal' } : {}),
    ...(FOOD[code] ? { food: { hi: FOOD[code][0], en: FOOD[code][1] } } : {}),
    ...(LONGEST_PF[code] ? { longestPfM: LONGEST_PF[code] } : {}),
    ...(BANKERS[code] ? { bankers: BANKERS[code] } : {}),
  };
}
for (const [code, z] of Object.entries(ASSUMED_ELEVATION)) if (hubs[code] && hubs[code].elevationM == null) Object.assign(hubs[code], { elevationM: z, elevationAssumed: true });
for (const code of TERMINUS) if (hubs[code]) hubs[code].terminus = true;
// FB6: station coordinates (Wikidata P5696 → P625), for sunrise and sunset
const COORDS = JSON.parse(readFileSync(DIR + 'coords.json', 'utf8'));
for (const [code, h] of Object.entries(hubs)) {
  const c = COORDS.stations[code];
  if (!c) throw new Error(`coords.json has no coordinates for hub ${code}`);
  Object.assign(h, { lat: c.lat, lon: c.lon });
}
for (const code of METRO) if (hubs[code]) hubs[code].metro = true;

const js = `// Bharat Network data (docs/NETWORK_PLAN.md, phase N0) — GENERATED from the
// cited research files by a conversion script; edit with care. Sources: docs/NETWORK_SOURCES.md
// (src ids like 'gt:S3' point there).
//
// REAL (cited): hubs and their order, distances (km, from named trains' timetables),
// station codes and names, zones, line speeds, single/double line, notable bridges,
// ghats and tunnels with approximate positions (kmApprox: placed between the stations
// the source names). Hindi / regional names are Wikidata / Wikipedia labels, not checked
// against station boards. elevationAssumed: no published station height, approximate
// city height used (game assumption). lat/lon: station coordinates from Wikidata (docs/network-data/coords.json). terrain: the leg's look in the game (game choice).
// Leg station/feature km are measured from the leg's first hub.
export const NETWORK = ${JSON.stringify({ defaultTrip: ['NDLS', 'MAS'], hubs, corridors }, null, 1).replace(/\n\s*/g, (m) => (m.length > 6 ? ' ' : m))};
`;
writeFileSync(WEB + 'src/game/network/indiaNetwork.js', js);
let md = `# Bharat Network — sources\n\nEvery fact in \`src/game/network/indiaNetwork.js\` cites one of these by id (\`<corridor>:<id>\`). Collected 2026-12-04 for phase N0 of [NETWORK_PLAN.md](NETWORK_PLAN.md). Track geometry in the game is generated (fictional); only the facts below are real.\n\n`;
for (const c of CORRIDORS) {
  md += `## ${c.name} (\`${c.id}\`)\n\n`;
  for (const s of sources.filter((x) => x.id.startsWith(c.id + ':'))) md += `- **${s.id}** — [${s.title.replace(/[[\]]/g, '')}](${s.url})\n`;
  md += '\n';
}
md += `## Station facts (\`hub.station\`, hub categories)\n\nPlatform counts, NSG categories (where the network research had none), signature stations, loco sheds and station food come from [station-data/stations.json](station-data/stations.json), each with its own URLs (STATION_REALISM_PLAN.md S0). Where both sources grade a hub, the network research is kept. The Hindi dish names on food stalls are the game's wording.\n\n`;
md += `## Station coordinates (\`hub.lat\`, \`hub.lon\`)\n\n${COORDS.about} Data: [network-data/coords.json](network-data/coords.json).\n\n${COORDS.sources.map((s) => `- **coords:${s.id}** — [${s.title}](${s.url})`).join('\n')}\n\n`;
md += `## Game assumptions in the data\n\n- Station heights not published (no infobox elevation): ${Object.entries(ASSUMED_ELEVATION).map(([k, v]) => `${k} ≈ ${v} m`).join(', ')} — approximate city heights, so gradients go the right way.\n- Feature positions marked \`kmApprox\`: placed between the two stations the source names.\n- \`terrain\` per leg (the look: plains, ravines, forest…) is a game choice from the sources' descriptions.\n- Line speed in the game is capped at 130 km/h for loco-hauled trains (\`GAME_MAX_KMH\`); 160 km/h sections are for Gatimaan / Vande Bharat sets.\n`;
writeFileSync(WEB + 'docs/NETWORK_SOURCES.md', md);
console.log(Object.keys(hubs).length, 'hubs', corridors.reduce((n, c) => n + c.legs.length, 0), 'legs', sources.length, 'sources');
console.log(notes.join('\n'));
