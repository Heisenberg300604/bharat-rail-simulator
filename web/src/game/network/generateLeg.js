// Bharat Network (docs/NETWORK_PLAN.md, phase N3): turns one leg of the India
// network (hub → hub, real data from indiaNetwork.js) into a plain route
// definition — exactly the shape of the hand-made routes in routes/*.js — so
// buildRoute, validateRoute, signals, Kavach, the timetable, audio and run
// cards all work unchanged.
//
// What is REAL: station order, names, codes, the leg's real distance (condensed
// 1 : 10), line speed, single/double line, which rivers/ghats/tunnels come and
// roughly where, station heights above sea level where published.
// What is GENERATED (fictional, seeded so a leg is the same every time): the
// curves, the exact gradients, bridge/tunnel lengths, villages, AI traffic.
//
// Pure JS (no Three.js / React) so it is unit-tested (network.test.js).
import { hubLayoutFor, haltLookFor, HALT_CATEGORY } from '../routes/stationRules.js';
import { planExtraLines } from '../routes/extraLines.js';

/** Real km → game km. A real leg of 150–350 km becomes 15–28 km (validateRoute allows 3–30). */
export const CONDENSE = 10;
export const MIN_LEG_M = 14000;
export const MAX_LEG_M = 28000;
/** Loco-hauled line speed used in the game (WAP-7); 160 km/h is only for Gatimaan/Vande Bharat sets. */
export const GAME_MAX_KMH = 160;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const lerp = (a, b, t) => a + (b - a) * t;

/** Small deterministic RNG (mulberry32) seeded from a string. */
export function rngFor(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Script names in the data → the board-font keys of world/textures.js REGIONAL_FONTS. */
const SCRIPT_KEYS = { devanagari: 'deva', marathi: 'deva', bengali: 'beng', tamil: 'taml', telugu: 'telu', odia: 'orya', kannada: 'knda', gujarati: 'gujr' };

/** Look of each terrain kind: biome kit, ground noise, curve radii, straight lengths, grade limit. */
export const TERRAIN_KINDS = {
  plains: { biome: 'plains', noise: 1.2, radius: [2500, 5000], straight: [2000, 4500], arc: [700, 1300], grade: 1 / 200 },
  ravines: { biome: 'ravines', noise: 4.5, radius: [1500, 3500], straight: [1200, 3000], arc: [600, 1200], grade: 1 / 150 },
  scrub: { biome: 'scrub', noise: 3, radius: [1800, 4000], straight: [1500, 3500], arc: [600, 1200], grade: 1 / 150 },
  forest: { biome: 'forest', noise: 5, radius: [900, 2500], straight: [700, 2000], arc: [500, 1000], grade: 1 / 120 },
  blacksoil: { biome: 'blacksoil', noise: 1.5, radius: [2500, 5000], straight: [2000, 4500], arc: [700, 1300], grade: 1 / 200 },
  delta: { biome: 'delta', noise: 0.8, radius: [2500, 5000], straight: [2000, 4500], arc: [600, 1200], grade: 1 / 250 },
  coast: { biome: 'coastal', noise: 1, radius: [2000, 4500], straight: [1800, 4000], arc: [600, 1200], grade: 1 / 250 },
  odisha: { biome: 'odisha', noise: 1.2, radius: [2000, 4500], straight: [1800, 4000], arc: [600, 1200], grade: 1 / 250 },
  plateau: { biome: 'plateau', noise: 3.5, radius: [1500, 3500], straight: [1200, 3000], arc: [600, 1200], grade: 1 / 150 },
  bengal: { biome: 'bengal', noise: 0.9, radius: [2500, 5000], straight: [2000, 4500], arc: [600, 1200], grade: 1 / 250 },
  ghats: { biome: 'ghats', noise: 7, radius: [600, 1000], straight: [350, 800], arc: [450, 800], grade: 1 / 37 },
};

/** Station building colours per state (existing styles; N5 adds regional architecture). */
const STATE_STYLE = {
  Delhi: 'delhi',
  'Uttar Pradesh': 'agra',
  'Madhya Pradesh': 'agra',
  Rajasthan: 'agra',
  Bihar: 'bengal',
  Jharkhand: 'bengal',
  'West Bengal': 'bengal',
  Odisha: 'odisha',
  Maharashtra: 'stone',
  Gujarat: 'gujarat',
  Telangana: 'deccan',
  'Andhra Pradesh': 'deccan',
  Karnataka: 'deccan',
  'Tamil Nadu': 'chennai',
  Chhattisgarh: 'agra',
};

/** Crowd multiplier from IR's station category (NSG1 = busiest). */
const CATEGORY_CROWD = { NSG1: 1.35, NSG2: 1.2, NSG3: 1.05, NSG4: 0.9, NSG5: 0.7, NSG6: 0.55, SG1: 1.1, SG2: 0.9, SG3: 0.7, HG1: 0.5, HG2: 0.45, HG3: 0.4 };

function boardNames(st) {
  const out = { name: st.name, hindi: st.hindi || st.name, code: st.code };
  const r = st.regional;
  if (r?.text && SCRIPT_KEYS[r.script] && r.text !== out.hindi) {
    out.regional = r.text;
    out.regionalScript = SCRIPT_KEYS[r.script];
  }
  // IR name boards carry the height above mean sea level (IRFCA FAQ, misc.); only a cited figure is shown
  if (Number.isFinite(st.elevationM) && !st.elevationAssumed) out.msl = st.elevationM;
  return out;
}

/** Platform length (m) the game draws at a hub: the cited longest platform (Kharagpur 1,072 m), at least the usual 420 m. */
export const hubPlatformLength = (hub) => Math.round(clamp(hub.station?.longestPfM ?? 420, 420, 1080));

/**
 * Station-realism facts of a hub for Station.jsx (STATION_REALISM_PLAN): category, signature look,
 * sheds, food, and how far scenery keeps clear of the station (m, left/right of the line).
 */
function hubFacts(hub, layout) {
  const f = hub.station ?? {};
  const wide = layout === 'terminal6';
  return {
    category: hub.category ?? null,
    ...(f.platforms ? { realPlatforms: f.platforms } : {}),
    ...(f.signature ? { signature: f.signature } : {}),
    ...(f.sheds ? { sheds: f.sheds, shedSize: f.shedSize } : {}),
    ...(f.food ? { food: f.food } : {}),
    ...(hubPlatformLength(hub) > 600 ? { otherPfLength: 600 } : {}),
    clearLeft: f.signature ? 80 : 55,
    clearRight: f.sheds || f.signature === 'newdelhi' || f.signature === 'vijayawada' ? 125 : wide ? 70 : 60,
  };
}

/** How far beyond a junction's platforms its branch line runs (m), incl. the yard throat. */
export const JUNCTION_REACH_M = 1150;

/** Leg id: net-<from>-<to> in lower case, e.g. net-ndls-agc. */
export const legId = (from, to) => `net-${from}-${to}`.toLowerCase();

/** The leg as driven from `from` to `to` (flips a leg stored the other way round). */
export function orientLeg(leg, from) {
  if (leg.from === from) return leg;
  const flip = (k) => leg.realKm - k;
  return {
    ...leg,
    from: leg.to,
    to: leg.from,
    stations: [...(leg.stations ?? [])].reverse().map((s) => ({ ...s, km: flip(s.km) })),
    features: (leg.features ?? []).map((f) => ({
      ...f,
      ...(f.km != null ? { km: flip(f.km) } : {}),
      ...(f.fromKm != null ? { fromKm: flip(f.toKm), toKm: flip(f.fromKm) } : {}),
    })),
  };
}

/**
 * Build the route definition for one leg.
 * leg = { from, to, realKm, maxKmh, double, terrain, stations: [{ code, name, hindi, regional, km, stop? }],
 *         features: [{ type: 'bridge', name, km, lengthM } | { type: 'ghat', name, fromKm, toKm, riseM? } | { type: 'tunnel', name, km, lengthM }] }
 * hubs = { CODE: { code, name, hindi, regional, state, elevationM, category } }
 * corridor = { id, name, color } (for the route card)
 * opts.links = { CODE: [neighbour codes] } (planner hubLinks): a hub with 3+ lines is drawn as a junction
 */
export function generateLeg(leg, hubs, corridor = {}, { links = null } = {}) {
  const A = hubs[leg.from];
  const B = hubs[leg.to];
  if (!A || !B) throw new Error(`generateLeg: unknown hub ${A ? leg.to : leg.from}`);
  const id = legId(leg.from, leg.to);
  const rand = rngFor(id);
  const pick = ([lo, hi]) => lo + (hi - lo) * rand();
  const kind = TERRAIN_KINDS[leg.terrain] ?? TERRAIN_KINDS.plains;
  const double = leg.double !== false;
  const V = clamp(Math.min(leg.maxKmh ?? 110, GAME_MAX_KMH), 50, GAME_MAX_KMH);

  // ---- length and the real-km → s mapping
  const L = Math.round(clamp((leg.realKm * 1000) / CONDENSE, MIN_LEG_M, MAX_LEG_M) / 100) * 100;
  const originPf = [40, 40 + hubPlatformLength(A)];
  // a terminus (Chennai Central, Howrah, Mumbai CSMT…) is a dead end: its platforms run up to the buffer stops
  const lenB = hubPlatformLength(B);
  const destPf = B.terminus ? [L - 130 - lenB, L - 130] : [L - 480 - lenB, L - 480];
  const sOf = (km) => originPf[1] + clamp(km / leg.realKm, 0, 1) * (destPf[0] - originPf[1]);

  // ghats first: they are a leg's signature, so a halt inside one is left out (it passes as scenery)
  const ghats = [];
  for (const f of leg.features ?? []) {
    if (f.type !== 'ghat') continue;
    let from = sOf(f.fromKm ?? f.km - 10);
    let to = sOf(f.toKm ?? f.km + 10);
    if (to - from < 3500) [from, to] = [(from + to) / 2 - 1750, (from + to) / 2 + 1750];
    // a ghat that runs up to a hub (Thal Ghat ends at Igatpuri) slides back to end just short of its platform
    const lo = originPf[1] + 900;
    const hi = destPf[0] - 900;
    if (to > hi) [from, to] = [Math.max(lo, from - (to - hi)), hi];
    if (from < lo) [from, to] = [lo, Math.min(hi, to + (lo - from))];
    if (to - from >= 2500 && !ghats.some((g) => from < g.to + 500 && to > g.from - 500)) ghats.push({ from, to, name: f.name, riseM: f.riseM, grade: f.grade });
  }
  // ---- stations: the two hubs (big) and up to 3 intermediate halts, ≥ 2.5 km apart
  // hubs: as many platform faces as the real station has, up to 6 (stationRules.hubLayoutFor)
  const hubLayout = (hub) => (double ? hubLayoutFor(hub.station?.platforms) : 'terminalSingle');
  const layoutA = hubLayout(A);
  const layoutB = hubLayout(B);
  const stations = [{ ...boardNames(A), ...hubFacts(A, layoutA), id: A.code.toLowerCase(), platformStart: originPf[0], platformEnd: originPf[1], layout: layoutA, crowd: CATEGORY_CROWD[A.category] ?? 1, z: A.elevationM }];
  const maxMid = clamp(Math.floor(L / 7000), 1, 3);
  const mids = [];
  for (const st of leg.stations ?? []) {
    if (mids.length >= maxMid) break;
    const c = sOf(st.km);
    const half = 150;
    const near = [originPf[1], destPf[0], ...mids.map((m) => m.c)];
    if (near.some((x) => Math.abs(x - c) < 2500) || ghats.some((g) => c > g.from - 900 && c < g.to + 900)) continue;
    mids.push({ st, c, half });
  }
  mids.sort((a, b) => a.c - b.c);
  mids.forEach(({ st, c, half }, i) => {
    // halts: a wayside station, or a country halt for "… Road" names (game rule, stationRules.haltLookFor)
    const look = double ? haltLookFor(st.code, st.name) : 'crossing';
    stations.push({
      ...boardNames(st),
      id: st.code.toLowerCase(),
      platformStart: Math.round(c - half),
      platformEnd: Math.round(c + half),
      layout: look,
      category: st.category ?? HALT_CATEGORY[look],
      stop: st.stop ?? i % 2 === 0,
      dwell: 30,
      crowd: CATEGORY_CROWD[st.category] ?? 0.8,
      z: st.elevationM,
      km: st.km,
    });
  });
  stations.push({ ...boardNames(B), ...hubFacts(B, layoutB), id: B.code.toLowerCase(), platformStart: destPf[0], platformEnd: destPf[1], layout: layoutB, crowd: CATEGORY_CROWD[B.category] ?? 1, z: B.elevationM });
  // the same station code twice (a leg's own hub listed as a halt) would clash
  const seen = new Set();
  for (const st of stations) {
    if (seen.has(st.id)) st.id = `${st.id}-${seen.size}`;
    seen.add(st.id);
  }
  const keepOff = (s, margin) => stations.some((st) => s > st.platformStart - margin && s < st.platformEnd + margin);

  // ---- structures from the real features: ghats (zones), tunnels, bridges
  const tunnels = [];
  const bridges = [];
  const free = (from, to) =>
    !keepOff(from, 320) && !keepOff(to, 320) && !stations.some((st) => from < st.platformStart && to > st.platformEnd) && ![...tunnels, ...bridges].some((x) => from < x.to + 150 && to > x.from - 150);
  for (const f of leg.features ?? []) {
    if (f.type !== 'tunnel') continue;
    const len = clamp((f.lengthM ?? 400) * 0.6, 150, 700);
    let c = sOf(f.km ?? 0);
    const g = ghats.find((z) => c > z.from - 2000 && c < z.to + 2000);
    if (g) c = clamp(c, g.from + len, g.to - len);
    for (let tries = 0; tries < 8; tries++, c += 450) {
      if (c + len / 2 < destPf[0] - 400 && free(c - len / 2, c + len / 2)) {
        tunnels.push({ from: Math.round(c - len / 2), to: Math.round(c + len / 2), name: f.name ?? 'Tunnel' });
        break;
      }
    }
  }
  for (const f of leg.features ?? []) {
    if (f.type !== 'bridge') continue;
    const len = clamp((f.lengthM ?? 600) * 0.45, 220, 1100);
    let c = sOf(f.km ?? 0);
    for (let tries = 0; tries < 10; tries++, c += tries % 2 ? -tries * 400 : tries * 400) {
      if (c - len / 2 > originPf[1] + 400 && c + len / 2 < destPf[0] - 400 && free(c - len / 2, c + len / 2)) {
        bridges.push({ from: Math.round(c - len / 2), to: Math.round(c + len / 2), type: len > 400 ? 'truss' : 'girder', span: len > 400 ? 76 : 30, name: f.name, river: { name: f.river ?? f.name?.replace(/\s*(rail\s*)?bridge.*$/i, ''), sandbanks: len > 500 } });
        break;
      }
    }
  }
  // a nala or two on plains legs without a named river: small girder spans (game assumption)
  if (!bridges.length && !leg.terrain?.startsWith('ghat')) {
    const c = lerp(originPf[1], destPf[0], 0.3 + rand() * 0.4);
    if (free(c - 60, c + 60)) bridges.push({ from: Math.round(c - 60), to: Math.round(c + 60), type: 'girder', span: 30, river: { sandbanks: false } });
  }
  tunnels.sort((a, b) => a.from - b.from);
  bridges.sort((a, b) => a.from - b.from);

  // ---- junctions (N5): a hub IR names "Junction", or one with 3+ lines in the game, gets a
  // branch line curving away beyond its platforms (buildRoute junctionBranchSpans). Left out
  // if a ghat, tunnel or river is where it would run.
  const junctionOf = (hub, other, [a, b]) => {
    const ls = links?.[hub.code] ?? [];
    if (ls.length < 3 && !/\bJunction\b/.test(hub.name)) return null;
    const clash = (from, to, m) => from - m < b && to + m > a;
    if (ghats.some((g) => clash(g.from, g.to, 800)) || tunnels.some((t) => clash(t.from, t.to, 600)) || bridges.some((x) => clash(x.from, x.to, 250))) return null;
    return { toward: ls.filter((c) => c !== other.code).map((c) => hubs[c]?.short ?? hubs[c]?.name ?? c) };
  };
  const jA = junctionOf(A, B, [originPf[1], originPf[1] + JUNCTION_REACH_M]);
  const jB = junctionOf(B, A, [destPf[0] - JUNCTION_REACH_M, destPf[0]]);
  if (jA) stations[0].junction = jA;
  if (jB) stations.at(-1).junction = jB;

  // ---- vertical profile: level at every platform, real heights where known
  const zA = A.elevationM ?? B.elevationM ?? 150;
  const zB = B.elevationM ?? zA;
  const flats = stations.map((st, i) => {
    const km = i === 0 ? 0 : i === stations.length - 1 ? leg.realKm : st.km;
    return { from: st.platformStart - 350, to: st.platformEnd + 350, z: st.z ?? lerp(zA, zB, km / leg.realKm) };
  });
  flats[0].from = 0;
  flats[flats.length - 1].to = L;
  // A leg is condensed ~1 : 10 but heights are not, so a big real height change can't be kept:
  // between two platforms the line climbs at most the ghat's real gradient on the ghat
  // (default 1 in 45, never steeper than 1 in 37) and the terrain's gentle limit elsewhere.
  const ghatGrade = (g) => 1 / Math.max(g.grade ?? 45, 37);
  const profile = [];
  const humps = []; // a second ghat in the same gap gets its own summit, added after the main profile
  for (let i = 0; i < flats.length; i++) {
    const f = flats[i];
    if (i > 0) {
      const p = flats[i - 1];
      const run = f.from - p.to;
      const inGap = ghats.filter((z) => z.from >= p.to && z.to <= f.from);
      const g = inGap[0];
      humps.push(...inGap.slice(1));
      const ghatRun = g ? g.to - g.from : 0;
      const lim = g ? ghatRun * ghatGrade(g) : 0;
      const outside = run - ghatRun;
      const maxDz = (lim + outside * kind.grade) * 0.9;
      f.z = clamp(f.z, p.z - maxDz, p.z + maxDz); // the real height, as far as the gradients allow
      if (g) {
        const dz = f.z - p.z;
        if (Math.abs(dz) < 60) {
          // a ghat with little net height change still climbs to a summit and down again
          const summit = Math.max(p.z, f.z) + Math.min(g.riseM ?? 90, lim / 2 - Math.abs(dz) / 2);
          profile.push({ s: g.from, z: p.z }, { s: (g.from + g.to) / 2, z: summit }, { s: g.to, z: f.z });
        } else {
          const ghatDz = clamp(dz, -lim * 0.9, lim * 0.9);
          const rest = dz - ghatDz; // what the ghat can't take, the gentler line around it takes
          const zIn = p.z + rest * ((g.from - p.to) / Math.max(outside, 1));
          profile.push({ s: g.from, z: zIn }, { s: g.to, z: zIn + ghatDz });
        }
      }
    }
    profile.push({ s: f.from, z: f.z }, { s: f.to, z: f.z });
  }
  profile.sort((a, b) => a.s - b.s);
  const baseZ = (s) => {
    for (let i = 1; i < profile.length; i++) if (s <= profile[i].s) return lerp(profile[i - 1].z, profile[i].z, (s - profile[i - 1].s) / Math.max(profile[i].s - profile[i - 1].s, 1e-6));
    return profile[profile.length - 1].z;
  };
  for (const g of humps) {
    const z0 = baseZ(g.from);
    const z1 = baseZ(g.to);
    const h = Math.max(0, Math.min(g.riseM ?? 60, ((g.to - g.from) / 2) * ghatGrade(g) * 0.85 - Math.abs(z1 - z0) / 2));
    if (h > 5) profile.push({ s: g.from, z: z0 }, { s: (g.from + g.to) / 2, z: (z0 + z1) / 2 + h }, { s: g.to, z: z1 });
  }
  profile.sort((a, b) => a.s - b.s);
  const zAt = (s) => {
    for (let i = 1; i < profile.length; i++) if (s <= profile[i].s) return lerp(profile[i - 1].z, profile[i].z, (s - profile[i - 1].s) / Math.max(profile[i].s - profile[i - 1].s, 1e-6));
    return profile[profile.length - 1].z;
  };
  for (const b of bridges) b.river.level = Math.round((Math.min(zAt(b.from), zAt(b.to)) - (b.type === 'truss' ? 9 : 6)) * 10) / 10;
  for (const t of tunnels) t.name ??= 'Tunnel';

  // ---- horizontal alignment: straight through stations and bridges, curves between
  const straightZones = [
    ...stations.map((st) => [st.platformStart - (st.layout.startsWith('terminal') ? 650 : 450), st.platformEnd + (st.layout.startsWith('terminal') ? 650 : 450)]),
    ...bridges.map((b) => [b.from - 150, b.to + 150]),
  ].sort((a, b) => a[0] - b[0]);
  const segments = [];
  let heading = 0;
  let s = 0;
  const straight = (len) => {
    const last = segments[segments.length - 1];
    if (last?.type === 'straight') last.length += len;
    else segments.push({ type: 'straight', length: len });
    s += len;
  };
  while (s < L - 1) {
    const zone = straightZones.find(([a, b]) => s >= a && s < b);
    if (zone) {
      straight(Math.min(zone[1], L) - s);
      continue;
    }
    const next = Math.min(L, straightZones.find(([a]) => a > s)?.[0] ?? L);
    const avail = next - s;
    const inGhat = ghats.some((g) => s >= g.from - 300 && s < g.to);
    const k = inGhat ? TERRAIN_KINDS.ghats : kind;
    const arcLen = Math.round(pick(k.arc));
    if (avail < arcLen + 250) {
      straight(avail);
      continue;
    }
    const R = Math.round(pick(k.radius) / 50) * 50;
    // turn back towards the general direction when the line has swung too far
    const turn = heading > 0.45 ? 'right' : heading < -0.45 ? 'left' : rand() < 0.5 ? 'left' : 'right';
    segments.push({ type: 'arc', length: arcLen, radius: R, turn });
    heading += (turn === 'left' ? 1 : -1) * (arcLen / R);
    s += arcLen;
    straight(Math.round(Math.min(avail - arcLen, pick(k.straight))));
  }
  // exact total length (rounding): trim/extend the last straight
  const total = segments.reduce((n, x) => n + x.length, 0);
  segments[segments.length - 1].length += L - total;

  // ---- speed limits: line speed, minus yards, ghats, big bridges and the terminus approach
  const paints = [
    { from: 0, to: 900, kmh: 30, reason: `${A.short ?? A.name} yard` },
    { from: 900, to: 1700, kmh: 75, reason: `${A.short ?? A.name} outer` },
    ...ghats.map((g) => ({ from: g.from - 200, to: g.to + 200, kmh: Math.min(V, 60), reason: g.name ?? 'Ghat section' })),
    ...bridges.filter((b) => b.type === 'truss').map((b) => ({ from: b.from - 150, to: b.to + 150, kmh: Math.min(V, 100), reason: b.name ?? 'Bridge' })),
    { from: destPf[0] - 900, to: destPf[0], kmh: 60, reason: `${B.short ?? B.name} approach` },
    { from: destPf[0], to: L, kmh: 30, reason: `${B.short ?? B.name} platform` },
  ];
  const cuts = [...new Set([0, L, ...paints.flatMap((p) => [clamp(p.from, 0, L), clamp(p.to, 0, L)])])].sort((a, b) => a - b);
  const speedLimits = [];
  for (let i = 1; i < cuts.length; i++) {
    const mid = (cuts[i - 1] + cuts[i]) / 2;
    let lim = { kmh: V, reason: 'Sectional speed' };
    for (const p of paints) if (mid >= p.from && mid < p.to && p.kmh <= lim.kmh) lim = p;
    const last = speedLimits[speedLimits.length - 1];
    if (last && last.kmh === lim.kmh && last.reason === lim.reason) last.to = cuts[i];
    else speedLimits.push({ from: cuts[i - 1], to: cuts[i], kmh: lim.kmh, reason: lim.reason });
  }

  // ---- terrain: hills on ghats, ravines dip, forest rolls, river banks fall away
  const zones = [];
  ghats.forEach((g, i) => {
    const uphill = i % 2 === 0 ? 'left' : 'right';
    zones.push({ from: g.from - 800, to: g.to + 800, [uphill]: { rel: 110 }, [uphill === 'left' ? 'right' : 'left']: { rel: -35 }, ramp: 300 });
  });
  for (const t of tunnels) if (!ghats.some((g) => t.from >= g.from && t.to <= g.to)) zones.push({ from: t.from - 600, to: t.to + 600, left: { rel: 60 }, right: { rel: 55 }, ramp: 300 });
  for (const b of bridges) zones.push({ from: b.from - 700, to: b.to + 700, left: { rel: -3 }, right: { rel: -3 }, ramp: 400 });
  if (leg.terrain === 'ravines') for (let k = 0; k < 3; k++) {
    const c = lerp(2500, L - 2500, (k + rand() * 0.6) / 3);
    if (!zones.some((z) => c > z.from - 500 && c < z.to + 500)) zones.push({ from: c - 1200, to: c + 1200, left: { rel: -9 }, right: { rel: -7 }, ramp: 350 });
  }
  if (leg.terrain === 'forest' || leg.terrain === 'plateau') for (let k = 0; k < 2; k++) {
    const c = lerp(3000, L - 3000, (k + rand() * 0.6) / 2);
    if (!zones.some((z) => c > z.from - 500 && c < z.to + 500)) zones.push({ from: c - 1500, to: c + 1500, [rand() < 0.5 ? 'left' : 'right']: { rel: 28 }, ramp: 500 });
  }
  zones.sort((a, b) => a.from - b.from);

  // ---- villages, AI trains, parked trains, long-welded rails
  const villages = [];
  for (let k = 1; k <= Math.floor(L / 5500); k++) {
    const c = Math.round(lerp(1500, L - 1500, (k - 0.5 + (rand() - 0.5) * 0.5) / Math.floor(L / 5500)));
    if (!ghats.some((g) => c > g.from && c < g.to) && !bridges.some((b) => c > b.from - 500 && c < b.to + 500)) villages.push(c);
  }
  const midIds = stations.slice(1, -1).map((st) => st.id);
  const aiTrains = double
    ? [
        { id: 'express', type: 'lhb', livery: 'lhbBlue', coaches: 16, departAt: Math.round(40 + rand() * 60), startFront: L - 120, stopFront: 150, maxKmh: V },
        { id: 'goods', type: 'boxn', livery: 'boxn', loco: 'wag9', coaches: 40, departAt: Math.round(240 + rand() * 120), startFront: L - 120, stopFront: 1100, maxKmh: Math.min(V, 75) },
        { id: 'passenger', type: 'icf', livery: 'icfBlue', coaches: 14, departAt: Math.round(480 + rand() * 120), startFront: L - 120, stopFront: 540, maxKmh: Math.min(V, 110), ...(midIds.length ? { haltAt: midIds, dwell: 30 } : {}) },
      ]
    : [];
  const lwr = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i].platformEnd + 900;
    const b = stations[i + 1].platformStart - 900;
    if (b - a > 1500) lwr.push({ from: a, to: b });
  }
  const destStabling = layoutB === 'terminal3' ? 'T3' : 'T4';
  const parkedTrains = double
    ? [
        { line: `${stations[0].id}-T3`, frontS: originPf[1] - 10, coaches: 12, livery: 'icfBlue', type: 'icf' },
        { line: `${stations[stations.length - 1].id}-${destStabling}`, frontS: destPf[1] - 20, coaches: 10, livery: 'contrast', type: 'lhb', loco: 'wag9' },
      ]
    : [];
  // Igatpuri: a pair of banker locos (WAG-9) waits on the free yard track at the Kalyan (ghat) end
  for (const [hub, other, pf, isOrigin] of [[A, B, originPf, true], [B, A, destPf, false]]) {
    const bk = hub.station?.bankers;
    if (!bk || !double) continue;
    const st = isOrigin ? stations[0] : stations[stations.length - 1];
    const track = isOrigin ? 'T4' : 'T3';
    // the ghat end is ahead of a train leaving towards Kalyan, behind one arriving from it
    const ghatAhead = isOrigin === (other.code === bk.toward);
    const front = ghatAhead ? pf[1] - 15 : pf[0] + 60;
    parkedTrains.push({ line: `${st.id}-${track}`, frontS: front, coaches: 0, loco: 'wag9' }, { line: `${st.id}-${track}`, frontS: front - 21.2, coaches: 0, loco: 'wag9' });
    st.ghatEnd = ghatAhead ? 1 : -1;
  }

  // MT1–MT3: 3rd/4th running lines on open stretches of double-line legs, and their trains (own random stream)
    // MT1–MT3: 3rd/4th running lines on open stretches of double-line legs, and their trains (own random stream)
  const extra = double ? planExtraLines({ L, V, stations, bridges, tunnels, zones, rand: rngFor(`${id}:mt`) }) : { extraLines: [], extraTraffic: [] };
  if (double && extra.extraLines?.length) {
    const firstLine = extra.extraLines[0];
    const spanLen = firstLine.to - firstLine.from;
    if (spanLen > 1200) {
      extra.extraTraffic = [
        ...(extra.extraTraffic ?? []),
        {
          id: 'parallel-goods-overtake',
          line: 0,
          dir: 1,
          appear: 'start',
          departAt: 10,
          startFront: Math.round(firstLine.from + 450),
          stopFront: Math.round(firstLine.to - 250),
          maxKmh: 55,
          type: 'boxn',
          livery: 'boxn',
          loco: 'wag9',
          coaches: 24,
          vanish: true,
        },
      ];
    }
    if (extra.extraLines.length > 1) {
      const secondLine = extra.extraLines[1];
      if (secondLine.to - secondLine.from > 1500) {
        extra.extraTraffic.push({
          id: 'parallel-priority-overtake',
          line: 1,
          dir: 1,
          appear: 'start',
          departAt: 95,
          startFront: Math.round(secondLine.from + 250),
          stopFront: Math.round(secondLine.to - 250),
          maxKmh: V,
          type: 'vb',
          livery: 'vandeBharat',
          loco: 'vb',
          coaches: 6,
          vanish: true,
        });
      }
    }
  }


  const features = [...(double ? [] : ['Single line']), ...ghats.map((g) => g.name ?? 'Ghat'), ...bridges.filter((b) => b.name).map((b) => b.name), ...(tunnels.length ? [`${tunnels.length} tunnel${tunnels.length > 1 ? 's' : ''}`] : [])];
  return {
    id,
    meta: {
      name: `${A.short ?? A.name} → ${B.short ?? B.name}`,
      shortName: `${A.code} → ${B.code}`,
      tagline: `${Math.round(leg.realKm)} km of the ${corridor.name ?? 'main line'}, condensed to ${(L / 1000).toFixed(1)} km`,
      inspiredBy: `${corridor.name ?? 'Indian Railways main line'} (real station order and distances; track geometry generated)`,
      region: [A.state, B.state].filter((x, i, a) => x && a.indexOf(x) === i).join(' → '),
      difficulty: ghats.length ? 'Hard' : V >= 130 ? 'Medium' : 'Easy',
      features,
      suggested: { weather: 'clear', timeOfDay: 'noon' },
      accent: corridor.color ?? '#d97706',
      network: { corridor: corridor.id, from: leg.from, to: leg.to, realKm: leg.realKm },
    },
    double,
    segments,
    profile,
    theme: { stationStyle: STATE_STYLE[A.state] ?? 'delhi' },
    stations: stations.map(({ z, km, ...st }) => st),
    journey: { approachDistance: 3000 },
    speedLimits,
    bridges,
    tunnels,
    terrain: { noise: kind.noise, zones },
    scenery: { biome: kind.biome, villages },
    landmarks: [],
    aiTrains,
    parkedTrains,
    extraLines: extra.extraLines,
    extraTraffic: extra.extraTraffic,
    railJoints: { lwr },
  };
}
