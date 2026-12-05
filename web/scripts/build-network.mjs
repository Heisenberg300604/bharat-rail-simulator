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
};
// No published station elevation: approximate CITY elevation, a labelled game assumption (keeps gradients the right way round)
const ASSUMED_ELEVATION = { BPL: 500, GDR: 20, PRYJ: 98, CSMT: 10, TATA: 135 };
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
for (const [code, z] of Object.entries(ASSUMED_ELEVATION)) if (hubs[code] && hubs[code].elevationM == null) Object.assign(hubs[code], { elevationM: z, elevationAssumed: true });
for (const code of TERMINUS) if (hubs[code]) hubs[code].terminus = true;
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
// city height used (game assumption). terrain: the leg's look in the game (game choice).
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
md += `## Game assumptions in the data\n\n- Station heights not published (no infobox elevation): ${Object.entries(ASSUMED_ELEVATION).map(([k, v]) => `${k} ≈ ${v} m`).join(', ')} — approximate city heights, so gradients go the right way.\n- Feature positions marked \`kmApprox\`: placed between the two stations the source names.\n- \`terrain\` per leg (the look: plains, ravines, forest…) is a game choice from the sources' descriptions.\n- Line speed in the game is capped at 130 km/h for loco-hauled trains (\`GAME_MAX_KMH\`); 160 km/h sections are for Gatimaan / Vande Bharat sets.\n`;
writeFileSync(WEB + 'docs/NETWORK_SOURCES.md', md);
console.log(Object.keys(hubs).length, 'hubs', corridors.reduce((n, c) => n + c.legs.length, 0), 'legs', sources.length, 'sources');
console.log(notes.join('\n'));
