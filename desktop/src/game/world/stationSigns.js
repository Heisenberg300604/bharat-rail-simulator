// Station signage atlas (docs/STATION_REALISM_PLAN.md S1). Every sign of one
// station — the yellow name boards, the round tricolour tertiary boards, the
// platform number boards, direction signs, the food-stall board — is drawn into
// ONE canvas, and every sign is a quad whose UVs point into it. The quads are
// merged by ModelBuilder (material key 'signs'), so all the signs of a station
// cost a single draw call (the classic station used ~40 separate board meshes).
//
// Sign colours follow the Railway Board signage booklet (March 2023): dark blue
// with white for train-boarding/direction, dark blue with yellow for Way Out.
// The Hindi wording of direction signs and the food/brake-test boards is the
// game's own (labelled in the plan); English in Helvetica, Hindi in the system
// Devanagari font (nothing downloaded).
//
// Art that is the same at every station (clock, Way Out / Waiting Hall / Booking Office
// plates, a platform number per platform id) is drawn once and reused. The station-
// independent textures the station materials use (noise, facade, plates) are shared too.
import * as THREE from 'three';
import { drawStationBoard, makeNoiseTexture, makeFacadeTexture, makePlateTexture, DEVANAGARI, REGIONAL_FONTS } from './textures.js';
import { boardNames, amenitiesFor } from '../routes/stationRules.js';
import { seededRandom } from './geometry.js';

const W = 2048;
const SANS = 'Helvetica, Arial, sans-serif';
const NAVY = '#0b2a5b';
const ANISOTROPY = 16;

/** Shelf packer: rects in canvas pixels. */
function packer() {
  let x = 0;
  let y = 0;
  let rowH = 0;
  return (w, h) => {
    if (x + w > W) {
      x = 0;
      y += rowH + 4;
      rowH = 0;
    }
    const r = { x, y, w, h };
    x += w + 4;
    rowH = Math.max(rowH, h);
    return r;
  };
}

function fitText(g, text, font, size, cx, cy, maxW, weight = 'bold') {
  let px = size;
  g.font = `${weight} ${px}px ${font}`;
  while (g.measureText(text).width > maxW && px > 12) {
    px -= 2;
    g.font = `${weight} ${px}px ${font}`;
  }
  g.fillText(text, cx, cy);
}

function drawPlate(g, r, bg, lines) {
  g.fillStyle = bg;
  g.fillRect(r.x, r.y, r.w, r.h);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 4;
  g.strokeRect(r.x + 6, r.y + 6, r.w - 12, r.h - 12);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach(([text, font, size, color], i) => {
    g.fillStyle = color;
    fitText(g, text, font, size, r.x + r.w / 2, r.y + (r.h * (i + 0.5)) / lines.length + 2, r.w - 30);
  });
}

// Station-independent art, drawn once per key at origin (0, 0) and blitted into each atlas.
const artCache = new Map();
function invariantArt(key, w, h, draw) {
  let c = artCache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), { x: 0, y: 0, w, h });
    artCache.set(key, c);
  }
  return c;
}

function drawClock(g, r) {
  const cx = r.x + 128;
  const cy = r.y + 128;
  g.fillStyle = '#f8f6ee';
  g.fillRect(r.x, r.y, 256, 256);
  g.strokeStyle = '#111';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const r0 = i % 5 === 0 ? 96 : 108;
    g.lineWidth = i % 5 === 0 ? 8 : 3;
    g.beginPath();
    g.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0);
    g.lineTo(cx + Math.sin(a) * 118, cy - Math.cos(a) * 118);
    g.stroke();
  }
  const hand = (a, len, w) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len);
    g.stroke();
  };
  hand((10.17 / 12) * Math.PI * 2, 62, 10); // 10:10
  hand((2 / 12) * Math.PI * 2, 92, 6);
}

// Textures shared by every station (module cache). They are never disposed: a route switch
// unmounts the stations, but these are small and the next station reuses them.
const sharedTextures = new Map();
function sharedTexture(key, make) {
  let t = sharedTextures.get(key);
  if (!t) {
    t = make();
    sharedTextures.set(key, t);
  }
  return t;
}

/** Rough platform surface (Realistic and classic stations alike). */
export const stationNoiseTexture = () =>
  sharedTexture('noise', () => makeNoiseTexture({ base: '#ffffff', speckles: ['#e2ddd4', '#f0ece4', '#d3cdc2'], density: 1.5, seed: 3 }));
/** Station building facade (the window pattern). */
export const stationFacadeTexture = () => sharedTexture('facade', makeFacadeTexture);
/** Platform number plate for a platform id, e.g. "1" or "1 A" (white on dark blue). */
export const stationPlateTexture = (pfId) =>
  sharedTexture(`pf:${pfId}`, () => makePlateTexture(pfId.replace(' ', ' | '), { bg: '#123c7a', fg: '#ffffff', width: 256, height: 128, font: 'bold 80px Helvetica, Arial, sans-serif' }));
/** The red STOP plate of a halt. */
export const stationStopTexture = () => sharedTexture('stop', () => makePlateTexture('STOP', { bg: '#ffffff', fg: '#c4161c' }));


// --- ST3: coach guidance display boards (docs/STATION_REALISM_PLAN.md §12). The RDSO specification
// describes the board as a single-colour display of where each coach of the train due at that platform
// will stop. Which train, its number and its coach order are the game's own (no standard rake order is
// published): one train per platform, picked from three common kinds of rake.
const RAKES = [
  // Mail/Express: end-on generators, unreserved, sleeper, AC 3-tier, pantry, AC 2-tier, AC first, guard's van
  ['EOG', 'GEN', 'GEN', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'PC', 'B1', 'B2', 'B3', 'B4', 'B5', 'A1', 'A2', 'H1', 'GEN', 'GEN', 'SLR'],
  // all-AC (Rajdhani style)
  ['EOG', 'H1', 'A1', 'A2', 'A3', 'A4', 'PC', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10', 'EOG'],
  // chair car (Shatabdi style)
  ['EOG', 'E1', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'EOG'],
];
const PREFIX = ['12', '12', '22', '20', '11'];
const hash = (str) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0) % 2147483647 || 1;
};

/** For each platform of a station with coach guidance boards: { train: '12345', codes: [...] } (codes from the first board on). */
export function coachGuidance(station) {
  if (!amenitiesFor(station.category ?? null).indicators) return {};
  const out = {};
  for (const pf of station.layout.platforms) {
    const r = seededRandom(hash(`st3:${station.id}:${pf.id}`));
    const rake = RAKES[Math.floor(r() * RAKES.length)];
    const train = PREFIX[Math.floor(r() * PREFIX.length)] + String(100 + Math.floor(r() * 900));
    out[pf.id] = { train, codes: r() < 0.5 ? rake : [...rake].reverse() };
  }
  return out;
}

/** Amber LED-matrix text on a black face: a dot grid drawn over the glyphs. */
function drawLed(g, r, text, size) {
  g.fillStyle = '#0b0b0b';
  g.fillRect(r.x, r.y, r.w, r.h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffb21a';
  fitText(g, text, SANS, size, r.x + r.w / 2, r.y + r.h / 2 + 2, r.w - 14);
  g.fillStyle = 'rgba(11,11,11,0.55)'; // gaps between the LEDs
  for (let x = r.x; x < r.x + r.w; x += 6) g.fillRect(x, r.y, 2, r.h);
  for (let y = r.y; y < r.y + r.h; y += 6) g.fillRect(r.x, y, r.w, 2);
}

/**
 * Builds the atlas for one station. `station` is a built station (buildRoute) with name, hindi,
 * regional, regionalScript, msl, layout, and optional food / signature.
 * → { texture, rects: { board, disc, clock, pf:{id}, way, wait, book, food?, brake? } }
 */
export function buildSignAtlas(station) {
  const names = boardNames(station.name, station.hindi);
  const board = drawStationBoard(names.hi, names.en, station.regional, station.regionalScript, station.msl);
  const pack = packer();
  const rects = { pf: {} };
  rects.board = pack(board.width, board.height);
  rects.disc = pack(512, 512);
  rects.clock = pack(256, 256);
  for (const pf of station.layout.platforms) rects.pf[pf.id] = pack(256, 256);
  rects.way = pack(512, 128);
  rects.wait = pack(512, 128);
  rects.book = pack(512, 128);
  if (station.food) rects.food = pack(1024, 256);
  if (station.signature === 'igatpuri') rects.brake = pack(512, 256);
  const cg = coachGuidance(station);
  rects.cg = {};
  rects.cgTrain = {};
  for (const [pfId, { codes }] of Object.entries(cg)) {
    rects.cgTrain[pfId] = pack(192, 96);
    for (const code of codes) rects.cg[code] ??= pack(192, 96);
  }
  const H = Math.max(...Object.values(rects).flatMap((r) => (r.w ? [r.y + r.h] : Object.values(r).map((q) => q.y + q.h))));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = Math.ceil(H / 64) * 64;
  const g = c.getContext('2d');

  g.drawImage(board, rects.board.x, rects.board.y);

  // tertiary board: round, the national flag's colours (RB booklet); name layout in the bands is the game's
  {
    const r = rects.disc;
    const cx = r.x + 256;
    const cy = r.y + 256;
    g.save();
    g.beginPath();
    g.arc(cx, cy, 250, 0, Math.PI * 2);
    g.clip();
    const bands = ['#ff9933', '#ffffff', '#138808'];
    bands.forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(r.x, r.y + (512 * i) / 3, 512, 512 / 3 + 1);
    });
    g.restore();
    g.lineWidth = 12;
    g.strokeStyle = NAVY;
    g.beginPath();
    g.arc(cx, cy, 244, 0, Math.PI * 2);
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = NAVY;
    fitText(g, names.hi, DEVANAGARI, 64, cx, r.y + 112, 330);
    fitText(g, names.en.toUpperCase(), SANS, 62, cx, cy + 4, 440);
    if (station.regional && station.regional !== station.hindi) {
      g.fillStyle = '#ffffff';
      fitText(g, station.regional, REGIONAL_FONTS[station.regionalScript] ?? DEVANAGARI, 58, cx, r.y + 400, 330);
    }
  }

  // clock face (platform clocks and the signature towers): Roman-free, plain IR-style dial
  g.drawImage(invariantArt('clock', 256, 256, drawClock), rects.clock.x, rects.clock.y);

  // platform number boards: 25 × 25 in, white on dark blue (one per platform id, the same everywhere)
  for (const pf of station.layout.platforms) {
    const ids = pf.id.split(' ');
    const art = invariantArt(`pf:${pf.id}`, 256, 256, (pg, r) => drawPlate(pg, r, NAVY, [[ids.join(' | '), SANS, ids.length > 1 ? 104 : 170, '#ffffff']]));
    const r = rects.pf[pf.id];
    g.drawImage(art, r.x, r.y);
  }
  const plate = (key, w, h, text, font, size, color) =>
    g.drawImage(invariantArt(key, w, h, (pg, r) => drawPlate(pg, r, NAVY, [[text, font, size, color]])), rects[key].x, rects[key].y);
  plate('way', 512, 128, 'निकास  ·  WAY OUT', DEVANAGARI, 60, '#ffd21f');
  plate('wait', 512, 128, 'प्रतीक्षालय  ·  WAITING HALL', DEVANAGARI, 56, '#ffffff');
  plate('book', 512, 128, 'टिकट घर  ·  BOOKING OFFICE', DEVANAGARI, 56, '#ffffff');
  if (rects.food) {
    const r = rects.food;
    g.fillStyle = '#fff4dc';
    g.fillRect(r.x, r.y, r.w, r.h);
    g.fillStyle = '#9c1c1c';
    g.fillRect(r.x, r.y, r.w, 18);
    g.fillRect(r.x, r.y + r.h - 18, r.w, 18);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, station.food.hi, DEVANAGARI, 96, r.x + r.w / 2, r.y + 88, r.w - 60);
    g.fillStyle = '#3b2412';
    fitText(g, station.food.en.toUpperCase(), SANS, 72, r.x + r.w / 2, r.y + 184, r.w - 60);
  }
  for (const [code, r] of Object.entries(rects.cg)) drawLed(g, r, code, 78);
  for (const [pfId, r] of Object.entries(rects.cgTrain)) drawLed(g, r, cg[pfId].train, 62);
  if (rects.brake) {
    const r = rects.brake;
    g.fillStyle = '#f5c518';
    g.fillRect(r.x, r.y, r.w, r.h);
    g.strokeStyle = '#111';
    g.lineWidth = 10;
    g.strokeRect(r.x + 8, r.y + 8, r.w - 16, r.h - 16);
    g.fillStyle = '#111';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, 'ब्रेक पावर परीक्षण', DEVANAGARI, 64, r.x + r.w / 2, r.y + 84, r.w - 50);
    fitText(g, 'BRAKE POWER TEST', SANS, 56, r.x + r.w / 2, r.y + 176, r.w - 50);
  }

  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = ANISOTROPY;
  texture.generateMipmaps = true;
  return { texture, rects, size: [c.width, c.height] };
}

/** Points the UVs of a PlaneGeometry/CircleGeometry (0..1) at a rect of the atlas. */
function mapUV(geo, r, [w, h]) {
  const uv = geo.attributes.uv;
  const u0 = r.x / w;
  const u1 = (r.x + r.w) / w;
  const vTop = 1 - r.y / h;
  const vBot = 1 - (r.y + r.h) / h;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), vBot + uv.getY(i) * (vTop - vBot));
  return geo;
}

/**
 * Adds a sign to a ModelBuilder: a w × h quad (or a disc of diameter w when `disc`) at `pos`,
 * turned `rotY` about the vertical (0 = facing +z). `double`: a second face back to back.
 */
export function addSign(b, atlas, key, { w, h = w, pos, rotY = 0, double = true, disc = false, gap = 0.02, mat = 'signs' }) {
  const r = typeof key === 'string' ? atlas.rects[key] : key;
  if (!r) return;
  for (const flip of double ? [0, 1] : [0]) {
    const geo = disc ? new THREE.CircleGeometry(w / 2, 32) : new THREE.PlaneGeometry(w, h);
    mapUV(geo, r, atlas.size);
    const a = rotY + flip * Math.PI;
    const off = flip ? -gap : gap;
    b.add(geo, { mat, color: '#ffffff', position: [pos[0] + Math.sin(rotY) * off, pos[1], pos[2] + Math.cos(rotY) * off], rotation: [0, a, 0] });
  }
}
