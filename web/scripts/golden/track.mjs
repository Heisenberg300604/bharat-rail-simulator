#!/usr/bin/env node
// track.mjs — golden data for the P3 port of the railway itself: both running lines, station yard tracks,
// junction branch lines, OHE steel, buffer stops, signals (posts, marker plates, lit lamps), speed boards,
// caution-order boards, bridges (deck, piers, truss spans) and tunnels (bore, portals).
//
// Usage: cd web && node scripts/golden/track.mjs
//
// Imports the REAL pure web modules (routes/activeRoute.js, world/trackLayout.js, world/terrain.js,
// routes/buildRoute.js). The React components cannot be imported in Node, so their placement loops are
// re-written here line by line, each with the source lines it copies:
//   components/Track/TrackRoute.jsx        stationZones 46-58, sleepers 128-139, OHE 143-190, buffers 193-207
//   components/Environment/Signals.jsx     LAMP_Y/COLOR/FACE_X 20-22, litLamps 37-45, posts 58-66, plates 103-116,
//                                          signalKind 163-170
//   components/Environment/SpeedBoards.jsx boards 45-62
//   components/Environment/IncidentBoards.jsx  items 97-108
//   components/Environment/Structures.jsx  DECK_DEPTH 22, deckLats 25-27, tunnels/portals 55-94,
//                                          truss panels 104-106, bridges (track !== false) 147-188
// Writes ../shared/golden-tests/track.json; copy it to mobile/Assets/Tests/EditMode/TestData/ (the C# test
// TrackWorldTests.cs reads it from there). Every expected value is COMPUTED here, never typed.
//
// Terrain: branch-line heights, pier feet and portal headwall tops read the web terrain. The C# terrain is
// another module, so each such value is recorded next to the terrain number it used (`ground` / `natural`),
// and the C# test feeds those numbers back in: the test proves the track code, not the terrain.
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

const active = await import('../../src/game/routes/activeRoute.js');
const layout = await import('../../src/game/world/trackLayout.js');
const terrainMod = await import('../../src/game/world/terrain.js');
const { TRACK } = await import('../../src/game/config/gameConfig.js');

const ROUTES = ['net-ndls-agc', 'net-csmt-pune', 'net-bza-vskp', 'net-gaya-dhn'];
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const r6 = (x) => Math.round(x * 1e6) / 1e6;

// ---- TrackRoute.jsx constants (lines 16-21)
const OHE_SPACING = 60;
const MAST_UP = 3.6;
const MAST_DOWN = -5.3 - 3.6;
const CONTACT_WIRE_HEIGHT = TRACK.railTop + 5.5;
const MESSENGER_HEIGHT = CONTACT_WIRE_HEIGHT + 1.2;
// ---- Signals.jsx constants (lines 20-22)
const LAMP_Y = { topYellow: 4.7, green: 4.3, yellow: 3.9, red: 3.5 };
const COLOR = { red: '#ff2414', yellow: '#ffb000', green: '#19e676' };
function litLamps(aspect) {
  if (aspect === 'red') return [[LAMP_Y.red, COLOR.red]];
  if (aspect === 'yellow') return [[LAMP_Y.yellow, COLOR.yellow]];
  if (aspect === 'yy') return [[LAMP_Y.yellow, COLOR.yellow], [LAMP_Y.topYellow, COLOR.yellow]];
  return [[LAMP_Y.green, COLOR.green]];
}
// ---- Structures.jsx constants (line 22)
const DECK_DEPTH = { girder: 2.6, viaduct: 2.4, sea: 1.8, truss: 1.4 };

const item = (o) => ({ x: r4(o.x), y: r4(o.y), z: r4(o.z), yaw: r6(o.yaw), sx: r4(o.sx ?? 1), sy: r4(o.sy ?? 1), sz: r4(o.sz ?? 1) });

function recordRoute(id) {
  if (!active.setActiveRoute(id) && active.routeId !== id) throw new Error('route not active: ' + id);
  const ROUTE = active.ROUTE;
  const { lines, mainLine, branchLines } = layout;
  const terrain = terrainMod.terrain;
  const STATIONS = active.STATIONS;
  const JOURNEY = active.JOURNEY;
  const DOUBLE_LINE = active.DOUBLE_LINE;
  const p = {};

  // ---------------------------------------------------------------- lines (world/trackLayout.js)
  const lineOut = lines.map((line) => {
    const ss = new Set();
    const span = line.to - line.from;
    for (const f of [0, 0.02, 0.07, 0.15, 0.3, 0.5, 0.7, 0.85, 0.93, 0.98, 1]) ss.add(Math.round((line.from + span * f) * 100) / 100);
    if (line.id !== 'main' && line.id !== 'down') for (const d of [40, 130, 200, 259, 300]) {
      ss.add(Math.round((line.from + d) * 100) / 100);
      ss.add(Math.round((line.to - d) * 100) / 100);
    }
    const samples = [...ss].filter((s) => s >= 0 && s <= line.length).sort((a, b) => a - b).map((s) => {
      line.sample(s, p);
      return { s, x: r4(p.x), y: r4(p.y), z: r4(p.z), heading: r6(p.heading), offset: r4(p.offset), ground: line.branch ? r4(terrain.groundY(s, p.offset)) : 0 };
    });
    // TrackRoute.jsx 132: for (let s = line.from + 0.4; s < line.to; s += TRACK.sleeperSpacing)
    let sleepers = 0;
    for (let s = line.from + 0.4; s < line.to; s += TRACK.sleeperSpacing) sleepers++;
    return { id: line.id, from: r4(line.from), to: r4(line.to), branch: !!line.branch, sleepers, samples };
  });

  // ---------------------------------------------------------------- OHE (TrackRoute.jsx 46-58, 143-190)
  const zones = STATIONS.map((st) => {
    const yard = lines.filter((l) => l.id.startsWith(`${st.id}-`));
    const lats = st.layout.platforms.flatMap((pf) => pf.lat);
    return {
      from: Math.max(0, Math.min(st.platformStart - 30, ...yard.map((l) => l.from))),
      to: Math.max(st.platformEnd + 30, ...yard.map((l) => l.to)),
      farLat: Math.min(...lats, DOUBLE_LINE ? -5.3 : 0) - 1.5,
      nearLat: Math.max(...lats) + 0.8,
    };
  });
  const ohe = [];
  {
    const at = (s, lat, y, sx, sy, sz) => {
      mainLine.sample(s, p);
      return { x: p.x + p.lx * lat, y: y + p.y, z: p.z + p.lz * lat, yaw: -p.heading, sx, sy, sz };
    };
    const sides = DOUBLE_LINE ? [[MAST_UP, 0], [MAST_DOWN, -5.3]] : [[MAST_UP, 0]];
    for (let s = 20; s < mainLine.length; s += OHE_SPACING) {
      if (active.tunnelAt(s, 6)) continue;
      const zone = zones.find((z) => s >= z.from && s <= z.to);
      if (zone) {
        let farLat = zone.farLat;
        for (const l of branchLines) {
          if (s < l.from || s > l.to) continue;
          const o = l.offsetAt(s);
          if (o > farLat - 4.5 && o < farLat + 4.5) farLat = o - 4.5;
        }
        const span = zone.nearLat - farLat;
        ohe.push(at(s, zone.nearLat, 4.6, 0.45, 9.2, 0.45));
        ohe.push(at(s, farLat, 4.6, 0.45, 9.2, 0.45));
        ohe.push(at(s, (zone.nearLat + farLat) / 2, MESSENGER_HEIGHT + 0.9, 0.35, 0.6, span));
      } else {
        for (const [mast, track] of sides) {
          ohe.push(at(s, mast, 4.15, 0.32, 8.3, 0.32));
          ohe.push(at(s, (mast + track) / 2, MESSENGER_HEIGHT + 0.3, 0.12, 0.12, Math.abs(mast - track) + 0.6));
          ohe.push(at(s, track, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05));
        }
      }
    }
  }
  // branch-line masts (their y uses the branch line's own height: recorded with the ground it read)
  const branchOhe = [];
  for (const l of branchLines) {
    for (let s = l.from + 30; s < l.to; s += OHE_SPACING) {
      const z = zones.find((zz) => s >= zz.from && s <= zz.to);
      if (z && l.offsetAt(s) > z.farLat - 4.5) continue;
      l.sample(s, p);
      const put = (lat, y, sx, sy, sz) => ({ x: p.x + p.lx * lat, y: y + p.y, z: p.z + p.lz * lat, yaw: -p.heading, sx, sy, sz });
      const ground = r4(terrain.groundY(s, p.offset));
      for (const it of [put(-3.6, 4.15, 0.32, 8.3, 0.32), put(-1.8, MESSENGER_HEIGHT + 0.3, 0.12, 0.12, 4.2), put(0, (MESSENGER_HEIGHT + CONTACT_WIRE_HEIGHT) / 2, 0.05, MESSENGER_HEIGHT - CONTACT_WIRE_HEIGHT, 0.05)]) {
        branchOhe.push({ ...item(it), line: l.id, s: r4(s), ground });
      }
    }
  }

  // ---------------------------------------------------------------- buffer stops (TrackRoute.jsx 193-207)
  const buffers = [];
  for (const line of lines) {
    const ends = [];
    if (line.from <= 1) ends.push(2);
    if (line.to >= JOURNEY.bufferStop) ends.push(JOURNEY.bufferStop + 1.5);
    for (const s of ends) {
      line.sample(s, p);
      buffers.push(item({ x: p.x, y: TRACK.railTop + 0.6 + p.y, z: p.z, yaw: -p.heading, sx: 0.7, sy: 1.2, sz: 2.6 }));
    }
  }

  // ---------------------------------------------------------------- signals (Signals.jsx 58-66, 103-116, 163-170)
  const signalKind = (def) => {
    for (const st of ROUTE.stations) {
      if (def.s < st.platformStart && def.s > st.platformStart - 700) return 'home';
      if (def.s <= st.platformStart - 700 && def.s > st.platformStart - 2200) return 'distant';
      if (def.s >= st.platformEnd - 5 && def.s < st.platformEnd + 400) return 'starter';
    }
    return 'auto';
  };
  const signals = ROUTE.signals.map((def, sid) => {
    mainLine.sample(def.s, p);
    const yaw = -p.heading + (def.rev ? 0 : Math.PI);
    const post = { x: p.x + p.lx * def.lat, y: p.y, z: p.z + p.lz * def.lat, yaw };
    let plate = '';
    let px = 0, py = 0, pz = 0;
    if (!def.rev) {
      const kind = signalKind(def);
      if (kind === 'auto' || kind === 'distant') {
        const c = Math.cos(post.yaw);
        const s = -Math.sin(post.yaw);
        plate = kind === 'auto' ? 'A' : 'P';
        px = post.x + c * 0.2;
        py = post.y + 2.75;
        pz = post.z + s * 0.2;
      }
    }
    return { id: sid, s: def.s, lat: def.lat, rev: !!def.rev, x: r4(post.x), y: r4(post.y), z: r4(post.z), yaw: r6(yaw), plate, px: r4(px), py: r4(py), pz: r4(pz) };
  });

  // ---------------------------------------------------------------- speed boards (SpeedBoards.jsx 45-62)
  const speedBoards = [];
  {
    const out = [];
    const lim = [...active.SPEED_LIMITS].sort((a, b) => a.from - b.from);
    for (let i = 1; i < lim.length; i++) {
      const before = lim[i - 1];
      const l = lim[i];
      if (l.kmh < before.kmh) out.push({ s: l.from - 30, kind: 'speed', label: String(l.kmh) });
      else if (l.kmh > before.kmh) out.push({ s: before.to, kind: 'end', label: 'T' });
    }
    for (const b of out.filter((b) => b.s > 20 && !active.tunnelAt(b.s, 10) && !active.bridgeAt(b.s, 10))) {
      mainLine.sample(b.s, p);
      speedBoards.push({ s: r4(b.s), kind: b.kind, label: b.label, x: r4(p.x + p.lx * 4.6), y: r4(p.y), z: r4(p.z + p.lz * 4.6), yaw: r6(-p.heading + Math.PI / 2 + Math.PI) });
    }
  }

  // ---------------------------------------------------------------- caution-order boards (IncidentBoards.jsx 97-108)
  // The plan itself (which s) is the simulation's (Incidents, already golden-tested in P2); here: where a board at s stands.
  const incidentBoards = [0.21, 0.37, 0.52, 0.68].map((f) => {
    const s = Math.round(ROUTE.length * f);
    mainLine.sample(s, p);
    return { s, x: r4(p.x + p.lx * 4.6), y: r4(p.y), z: r4(p.z + p.lz * 4.6), yaw: r6(-p.heading + Math.PI / 2 + Math.PI) };
  });

  // ---------------------------------------------------------------- bridges (Structures.jsx 147-188)
  const [lo, hi] = ROUTE.double ? [-5.3 - 3.4, 3.4] : [-3.4, 3.4];
  const T = terrain;
  const bridges = [];
  for (const b of ROUTE.bridges) {
    if (b.track === false) continue; // none on the network (old/road bridges are classic-route only)
    const D = DECK_DEPTH[b.type] ?? 2.4;
    const piers = [];
    const trusses = [];
    const n = Math.max(1, Math.round((b.to - b.from) / b.span));
    for (let k = 0; k <= n; k++) {
      const s = b.from + ((b.to - b.from) * k) / n;
      mainLine.sample(s, p);
      const mid = (lo + hi) / 2;
      const natural = T.naturalAt(T.row(s), mid);
      const ground = k === 0 || k === n ? p.y - D - 1 : Math.min(natural, p.y - D) - 3;
      const top = p.y - D;
      const h = Math.max(0.5, top - ground);
      const width = hi - lo + (b.type === 'viaduct' ? 0.4 : -0.6);
      const thick = b.type === 'viaduct' ? 3.2 : b.type === 'sea' ? 1.6 : 2.6;
      piers.push({ ...item({ x: p.x + p.lx * mid, y: ground + h / 2, z: p.z + p.lz * mid, yaw: -p.heading, sx: thick, sy: h, sz: width }), s: r4(s), natural: r4(natural), flare: false });
      if (b.type === 'viaduct' && h > 25) piers.push({ ...item({ x: p.x + p.lx * mid, y: ground + 6, z: p.z + p.lz * mid, yaw: -p.heading, sx: thick + 1.6, sy: 12, sz: width + 2.2 }), s: r4(s), natural: r4(natural), flare: true });
      if (k < n && b.type === 'truss') {
        const sm = b.from + ((b.to - b.from) * (k + 0.5)) / n;
        mainLine.sample(sm, p);
        const len = (b.to - b.from) / n - 1;
        const key = Math.round(len * 10) / 10;
        trusses.push({ len: key, panels: Math.max(4, Math.round(key / 8)), x: r4(p.x), y: r4(p.y), z: r4(p.z), yaw: r6(-p.heading) });
      }
    }
    if (b.liftSpan || b.scherzerAt) throw new Error('lift span on a network route: extend the port');
    bridges.push({ from: b.from, to: b.to, type: b.type, span: b.span, depth: D, deckLo: r4(lo - 0.6), deckHi: r4(hi + 0.6), deckFrom: b.from - 2, deckTo: b.to + 2, piers, trusses });
  }

  // ---------------------------------------------------------------- tunnels (Structures.jsx 55-94)
  const bore = T.bore;
  const tunnels = ROUTE.tunnels.map((tn) => {
    const portals = [];
    for (const [s, dir] of [[tn.from, -1], [tn.to, 1]]) {
      mainLine.sample(s, p);
      const x0 = dir < 0 ? -1.4 : 0;
      const x1 = dir < 0 ? 0 : 1.4;
      const plo = bore.c - bore.hw - 1.4;
      const phi = bore.c + bore.hw + 1.4;
      const N = 18;
      let topMax = 0;
      const slices = [];
      for (let k = 0; k < N; k++) {
        const la = plo + ((phi - plo) * k) / N;
        const lb = plo + ((phi - plo) * (k + 1)) / N;
        const lm = (la + lb) / 2;
        const u = (lm - bore.c) / bore.hw;
        const yArch = Math.abs(u) < 1 ? bore.wall + (bore.crown - bore.wall) * Math.sqrt(1 - u * u) : -0.2;
        const ground = T.groundY(s - dir * 3, lm);
        const top = Math.max(bore.crown + 2, ground - p.y + 1.2);
        topMax = Math.max(topMax, top);
        slices.push({ la: r4(la), lb: r4(lb), yArch: r4(yArch), ground: r4(ground), top: r4(top) });
      }
      portals.push({ s, dir, x: r4(p.x), y: r4(p.y), z: r4(p.z), heading: r6(p.heading), x0, x1, topMax: r4(topMax), slices });
    }
    return { from: tn.from, to: tn.to, tubeFrom: tn.from - 0.4, tubeTo: tn.to + 0.4, floorFrom: tn.from - 0.8, floorTo: tn.to + 0.8, portals };
  });
  // boreProfile (Structures.jsx 29-38)
  const boreProfile = [];
  {
    const { c, hw, wall, crown } = bore;
    const pts = [[c + hw, -0.1], [c + hw, wall]];
    for (let k = 1; k < 12; k++) {
      const a = (k / 12) * Math.PI;
      pts.push([c + hw * Math.cos(a), wall + (crown - wall) * Math.sin(a)]);
    }
    pts.push([c - hw, wall], [c - hw, -0.1]);
    for (const [lat, y] of pts) boreProfile.push({ lat: r4(lat), y: r4(y) });
  }

  return {
    id,
    double: !!ROUTE.double,
    length: ROUTE.length,
    lines: lineOut,
    zones: zones.map((z) => ({ from: r4(z.from), to: r4(z.to), farLat: r4(z.farLat), nearLat: r4(z.nearLat) })),
    ohe: ohe.map(item),
    branchOhe,
    buffers,
    signals,
    speedBoards,
    incidentBoards,
    bridges,
    tunnels,
    bore: { c: bore.c, hw: bore.hw, wall: bore.wall, crown: bore.crown },
    boreProfile,
  };
}

const out = {
  _generated: 'web/scripts/golden/track.mjs — do not edit',
  track: { gauge: TRACK.gauge, ballastTop: TRACK.ballastTop, sleeperTop: TRACK.sleeperTop, railTop: TRACK.railTop, sleeperSpacing: TRACK.sleeperSpacing, contactWire: r6(CONTACT_WIRE_HEIGHT), messenger: r6(MESSENGER_HEIGHT) },
  lamps: ['red', 'yellow', 'yy', 'green'].map((aspect) => {
    const l = litLamps(aspect);
    return { aspect, ys: l.map((x) => x[0]), colors: l.map((x) => x[1]) };
  }),
  routes: ROUTES.map(recordRoute),
};
const file = join(sharedOut, 'track.json');
writeFileSync(file, JSON.stringify(out));
const n = (f) => out.routes.reduce((a, r) => a + f(r), 0);
console.log(`track.json: ${out.routes.length} routes, ${n((r) => r.lines.length)} lines, ${n((r) => r.ohe.length + r.branchOhe.length)} OHE parts, ${n((r) => r.signals.length)} signals, ` +
  `${n((r) => r.speedBoards.length)} speed boards, ${n((r) => r.bridges.length)} bridges, ${n((r) => r.tunnels.length)} tunnels -> ${file} (${(JSON.stringify(out).length / 1024).toFixed(0)} KB)`);
