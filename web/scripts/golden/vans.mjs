#!/usr/bin/env node
// vans.mjs — golden data for the luggage/generator vans and the loco lamps (mobile Train/VanModels.cs,
// Train/RunningGear.cs, Train/VehicleVisual.cs), and one mesh the app loads.
//
// Usage: cd web && node scripts/golden/vans.mjs
//
// Runs the REAL web builders: world/models/coaches.js (far bodies, lettering quads) → vans.js, and
// trainModels.js (rear ends). The canvas is a stub that remembers what text is written on it.
//   ../shared/golden-tests/vans.json   lettering quads and their uv, every line of text (string, place, size), far
//                                      bodies (side quads, triangles, box, area and colour sums), rear ends, tail lamp,
//                                      LOCOMOTIVES[id].lamps
//   ../shared/models/van-body-icf.bytes  the close-up body of the Utkrisht SLR (buildVanBody), the only van
//                                      without a model of its own. Little endian: int32 vertices, then per vertex
//                                      float32 position (3), normal (3), uv (2), 4 bytes sRGB colour + 255 where the
//                                      side texture applies. Triangles in order (no index), web frame and winding.
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const shared = join(__dirname, '..', '..', '..', 'shared');
mkdirSync(join(shared, 'golden-tests'), { recursive: true });
mkdirSync(join(shared, 'models'), { recursive: true });

let texts = null; // lines written while recording
let keepAll = false; // record every canvas, not only the vans' own
function context(canvas) {
  let t = { dy: 0, k: 1 };
  const stack = [];
  const own = {
    measureText: () => ({ width: 0 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => null,
    save: () => stack.push({ ...t }),
    restore: () => { t = stack.pop() ?? t; },
    setTransform: (a, b, c, d, e, f) => { t = { k: a, dy: f }; },
    translate: (x, y) => { t.dy += y; },
    fillText: (str, x, y, max) => (canvas.width === 3072 || keepAll) && texts?.push(/* the van's own canvas, not the livery art */ { str, x, y: y * t.k + t.dy, size: parseFloat(/([\d.]+)px/.exec(own.font)[1]), align: own.textAlign ?? 'center', max: max ?? 0, color: own.fillStyle, deva: /Devanagari/.test(own.font.slice(0, 40)) }),
  };
  return new Proxy(own, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => ((o[k] = v), true) });
}
globalThis.ImageData = class { constructor(w, h) { Object.assign(this, { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }); } };
globalThis.document = { createElement: () => { const canvas = { width: 0, height: 0 }; const c = context(canvas); canvas.getContext = () => c; return canvas; } };

const THREE = await import('three');
const { LOCOMOTIVES, COACH_MODELS, LIVERIES } = await import('../../src/game/config/gameConfig.js');
const { getCoachVariants, vanDecals } = await import('../../src/game/world/models/coaches.js');
const { vanSpec, buildVanBody } = await import('../../src/game/world/models/vans.js');
const { buildRearEndIndicators, tailLampPosition } = await import('../../src/game/world/models/trainModels.js');

const r5 = (x) => Math.round(x * 1e5) / 1e5;
const hex = (r, g, b) => new THREE.Color(r, g, b).getHex(THREE.SRGBColorSpace);

/** Triangles, box, surface area and the area-weighted colour of a set of geometries. */
function summary(geos) {
  const box = new THREE.Box3();
  let tris = 0, area = 0;
  const rgb = [0, 0, 0];
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const g of geos) {
    g.computeBoundingBox();
    box.union(g.boundingBox);
    const p = g.attributes.position;
    const n = g.index ? g.index.count : p.count;
    const at = (i) => (g.index ? g.index.getX(i) : i);
    for (let i = 0; i < n; i += 3) {
      a.fromBufferAttribute(p, at(i)); b.fromBufferAttribute(p, at(i + 1)); c.fromBufferAttribute(p, at(i + 2));
      const s = b.sub(a).cross(c.sub(a)).length() / 2;
      const col = g.attributes.color;
      const h = col ? hex(col.getX(at(i)), col.getY(at(i)), col.getZ(at(i))) : 0;
      tris++;
      area += s;
      rgb[0] += s * (h >> 16); rgb[1] += s * ((h >> 8) & 255); rgb[2] += s * (h & 255);
    }
  }
  return { tris, area: r5(area), r: r5(rgb[0] / area), g: r5(rgb[1] / area), b: r5(rgb[2] / area), min: box.min.toArray().map(r5), max: box.max.toArray().map(r5) };
}
/** One entry per triangle corner, through the index. */
const corners = (g, name) => { const a = g.attributes[name]; return Array.from({ length: g.index.count }, (_, i) => g.index.getX(i)).flatMap((i) => Array.from({ length: a.itemSize }, (_, k) => r5(a.getComponent(i, k)))); };
const flat = (attr) => Array.from(attr.array, r5);

const out = { _generated: 'web/scripts/golden/vans.mjs', letterings: [], acLetterings: [], acFar: [], far: [], rearEnds: [], lamps: [] };
const keys = ['lhb-eog', 'lhb-slr', 'lhb-eog-humsafar', 'lhb-eog-tejas', 'lhb-eog-duronto', 'icf-blue-slr', 'icf-brick-slr', 'icf-utkrisht-slr'];
for (const key of keys) {
  if (COACH_MODELS[key]?.vanBody) {
    texts = [];
    const d = vanDecals(key);
    const g = d.geometry;
    out.letterings.push({ key, width: d.material.map.image.width, height: d.material.map.image.height, texts, positions: flat(g.attributes.position), uvs: flat(g.attributes.uv) });
  }
  texts = [];
  const [side, body] = getCoachVariants()[key];
  out.far.push({ key, texts, positions: flat(side.geometry.attributes.position), uvs: flat(side.geometry.attributes.uv), body: summary([body.geometry]) });
}
// the AC coaches' lettering (acLettering.js): quads of coach number 1 and how far the plate's uv moves for the others
const { acLettering, numberedGeometry } = await import('../../src/game/world/models/acLettering.js');
for (const key of ['icf-blue-ac3', 'icf-blue-ac2']) {
  texts = [];
  keepAll = true;
  const d = acLettering(key);
  keepAll = false;
  const g = d.geometry;
  const img = d.material.map.image;
  out.acLetterings.push({ key, width: img.width, height: img.height, texts, positions: corners(g, 'position'), uvs: corners(g, 'uv') });
}
// far bodies of the AC coaches and the Vande Bharats
texts = null;
for (const key of ['icf-blue', 'icf-blue-ac3', 'icf-blue-ac2', 'vb-white', 'vb-orange']) {
  const [side, ...rest] = getCoachVariants()[key]; // the textured sides first, then one part per material
  out.acFar.push({ key, positions: flat(side.geometry.attributes.position), uvs: flat(side.geometry.attributes.uv), colors: [...new Set(rest.flatMap((p) => { const c = p.geometry.attributes.color; return Array.from({ length: c.count }, (_, i) => hex(c.getX(i), c.getY(i), c.getZ(i))); }))] });
}
texts = null;
for (const type of ['lhb-eog', 'lhb-slr', 'icf-slr']) out.rearEnds.push({ type, lamp: tailLampPosition(type), all: summary(Object.values(buildRearEndIndicators(type))) });
for (const [loco, l] of Object.entries(LOCOMOTIVES)) out.lamps.push({ loco, has: Boolean(l.lamps), head: l.lamps?.head ?? [0, 0, 0], markers: (l.lamps?.markers ?? []).flat(), tails: (l.lamps?.tails ?? []).flat() });

// ---- the Utkrisht SLR's close-up body
const near = buildVanBody(vanSpec('icf-utkrisht-slr', LIVERIES.icfUtkrisht));
const parts = [[near.side, 255], [near.body, 0]];
const total = parts.reduce((n, [g]) => n + (g.index ? g.index.count : g.attributes.position.count), 0);
const buf = Buffer.alloc(4 + total * 36);
buf.writeInt32LE(total, 0);
let o = 4;
for (const [g, a] of parts) {
  const { position: p, normal: n, uv, color: c } = g.attributes;
  const count = g.index ? g.index.count : p.count;
  for (let k = 0; k < count; k++) {
    const i = g.index ? g.index.getX(k) : k;
    for (const v of [p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), uv.getX(i), uv.getY(i)]) o = buf.writeFloatLE(v, o);
    const h = hex(c.getX(i), c.getY(i), c.getZ(i));
    for (const v of [h >> 16, (h >> 8) & 255, h & 255, a]) o = buf.writeUInt8(v, o);
  }
}
writeFileSync(join(shared, 'models', 'van-body-icf.bytes'), buf);
out.nearIcf = summary([near.side, near.body]);
writeFileSync(join(shared, 'golden-tests', 'vans.json'), JSON.stringify(out));
console.log(`vans.json: ${out.letterings.length} letterings, ${out.far.length} far bodies; van-body-icf.bytes: ${total / 3} triangles, ${buf.length} bytes`);
