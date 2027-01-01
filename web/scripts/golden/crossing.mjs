#!/usr/bin/env node
// crossing.mjs — golden data for the mobile port of the level crossing (mobile World/RoadLayout.cs, LevelCrossingModel.cs).
// Usage: cd web && node scripts/golden/crossing.mjs   → ../shared/golden-tests/crossing.json
//
// roadLayout.js and models/levelCrossing.js are imported; the crossing parts of Road.jsx (JSX, not importable in Node) are cut out of
// its SOURCE and run, so nothing is re-typed. A merged geometry is recorded per colour: corners, area, area-weighted centre, the flux
// of the position through its faces (6 x the volume of closed parts; it changes sign if a face is turned round) and mean UV.
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(outDir, { recursive: true });
const { crossingGates, crossingRoadY, CROSS_HALF_WIDTH } = await import('../../src/game/world/roadLayout.js');
const lcm = await import('../../src/game/world/models/levelCrossing.js');
const { TRACK } = await import('../../src/game/config/gameConfig.js');

const src = readFileSync(join(here, '..', '..', 'src', 'game', 'components', 'Environment', 'Road.jsx'), 'utf8');
const cut = (from, to) => {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`Road.jsx: "${from}" … "${to}" not found`);
  return src.slice(a, b);
};
const { richCrossingY, crossingMarks } = new Function('THREE', 'mergeGeometries', 'crossingRoadY', 'TRACK', 'HUMP_AT',
  `${cut('const HUMP =', '/** Classic scenery: road height')}\nreturn { richCrossingY, crossingMarks };`)(THREE, mergeGeometries, crossingRoadY, TRACK, lcm.HUMP_AT);
const asphalt = new Function('from', 'to', 'gateUp', 'gateDown', `${cut('const l = [from];', 'surfaces.push(ribbon(l.map')}\nreturn l;`);
const closing = new Function('lc', 'playerS', 'formation', 'game', 'rich', `${cut('let closing = false;', 'const g = gates.current[i];')}\nreturn closing;`);

const line = (side, offset, from = 100, to = 900) => ({ from, to, offsetAt: () => offset, extra: { side } });
const S = 500;
const CASES = [
  { name: 'two tracks', extra: [] },
  { name: 'four tracks', extra: [line('up', 9), line('down', -14.3)] },
  { name: 'line that does not reach', extra: [line('up', 9, 600, 900)] },
];

function measure(geo) {
  const p = geo.attributes.position, col = geo.attributes.color, uv = geo.attributes.uv;
  const by = new Map();
  const [A, B, C, ab, ac, n] = Array.from({ length: 6 }, () => new THREE.Vector3());
  const c = new THREE.Color();
  if (geo.index) throw new Error('expected a non-indexed geometry');
  for (let i = 0; i < p.count; i += 3) {
    const key = col ? c.setRGB(col.getX(i), col.getY(i), col.getZ(i)).getHex(THREE.SRGBColorSpace) : 0xffffff;
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); C.fromBufferAttribute(p, i + 2);
    n.crossVectors(ab.subVectors(B, A), ac.subVectors(C, A));
    const area = n.length() / 2;
    if (!by.has(key)) by.set(key, { color: key, corners: 0, area: 0, cx: 0, cy: 0, cz: 0, flux: 0, u: 0, v: 0 });
    const r = by.get(key);
    r.corners += 3;
    r.area += area;
    r.cx += ((A.x + B.x + C.x) / 3) * area;
    r.cy += ((A.y + B.y + C.y) / 3) * area;
    r.cz += ((A.z + B.z + C.z) / 3) * area;
    r.flux += A.dot(n);
    if (uv) {
      r.u += ((uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3) * area;
      r.v += ((uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3) * area;
    }
  }
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  return { corners: p.count, min: min.toArray(), max: max.toArray(), colors: [...by.values()].sort((a, b) => a.color - b.color) };
}
const pts = (list) => list.flatMap((q) => [q.x, q.y, q.z]);

const out = { closeAhead: 650, halfWidth: CROSS_HALF_WIDTH, cases: [], parts: [], rules: [] };
CASES.forEach((k, index) => {
  const g = crossingGates({ s: S }, k.extra);
  const yAt = richCrossingY(g.tracks, g.gateUp, g.gateDown);
  const span = [-260, 300];
  const lats = [], plain = [], rich = [];
  for (let lat = -45; lat <= 45; lat += 0.5) {
    lats.push(lat);
    plain.push(crossingRoadY(lat, g.tracks, TRACK.railTop - 0.01));
    rich.push(yAt(lat));
  }
  const c = lcm.buildCrossing({ gates: g, yAt, half: CROSS_HALF_WIDTH, span, index });
  out.cases.push({
    name: k.name, s: S, lines: k.extra.map((l) => ({ from: l.from, to: l.to, offset: l.offsetAt(), up: l.extra.side === 'up' })),
    tracks: g.tracks, gateUp: g.gateUp, gateDown: g.gateDown, spanLo: span[0], spanHi: span[1], index, lats, plain, rich,
    asphaltUp: asphalt(span[1], Math.max(...g.tracks) + lcm.PAVE, g.gateUp, g.gateDown), asphaltDown: asphalt(Math.min(...g.tracks) - lcm.PAVE, span[0], g.gateUp, g.gateDown),
    fixedParts: measure(c.fixed), marks: measure(crossingMarks({ x: 0, z: 0, lx: 0, lz: -1 }, yAt, [], g.gateUp, g.gateDown)),
    boom: pts(c.boom), flash: pts(c.flash), lamps: pts(c.lamps), porch: pts([c.porch]),
  });
});
for (const [name, geo] of [['boom', lcm.buildBoom()], ['drops', lcm.buildDrops()], ['whistle', lcm.buildWhistleBoardRich()]]) out.parts.push({ name, geo: measure(geo) });

// the gate rule: the crossing at 5000, trains on both sides of it, in both directions
const lc = { s: 5000, closeAhead: out.closeAhead };
const rule = (playerS, direction, ai = null, extra = null, rich = true) => {
  const game = { train: { direction }, aiTrains: ai ? [ai] : [], extraAi: extra ? [extra] : [] };
  out.rules.push({ playerS, direction, rich, ai: ai ? [ai] : [], extra: extra ? [extra] : [], closing: closing(lc, playerS, { totalLength: 210 }, game, rich) });
};
for (const s of [4000, 4349, 4350, 4351, 5000, 5239, 5240, 5241, 5859, 5861, 6500]) for (const d of [1, -1]) rule(s, d);
for (const front of [5651, 5649, 5000, 4700, 4571, 4569, 4000]) for (const state of ['running', 'arrived']) rule(0, 1, { front, length: 400, state, dir: -1 });
for (const dir of [1, -1]) for (const front of [4349, 4351, 5000, 5429, 5431, 5649, 5651, 4571, 4569]) for (const rich of [true, false]) rule(0, 1, null, { front, length: 400, state: 'running', dir }, rich);
writeFileSync(join(outDir, 'crossing.json'), JSON.stringify(out));
console.log(`crossing.json: ${out.cases.length} crossings (${out.cases.map((c) => c.fixedParts.corners / 3).join(', ')} triangles), ${out.rules.length} gate rules (${out.rules.filter((r) => r.closing).length} shut)`);
