// The manned level crossing of Rich scenery (docs/STATIONS_ROUND3_PLAN.md step 2): block paving between the gates, lifting barriers with
// winch, counterweight, STOP disc and hanging red drops, warning lamps, striped fences, height gauge, road signs and the gateman's lodge.
// Original shapes; photographs were reference only (docs/ASSET_CREDITS.md). Spacing along the road is a game assumption, the 4.78 m
// clearance of the gauge is the sourced one. Classic scenery keeps the old models in Road.jsx.
//
// Frame of a crossing: x along the track, y up, z = −lat (to the right); the road runs along z. A gate is built once, for the up side
// (origin on the road centre at the boom line, drivers come from −z), and turned half round for the down side.
// Everything shares ONE material: painted parts take the white patch of the sign atlas, signs their own rectangle.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ModelBuilder } from '../modelBuilder.js';
import { DEVANAGARI, REGIONAL_FONTS } from '../textures.js';

export const GATE_X = 5; // the winch stands this far from the road centre
const BOOM = 9.4; // m
const BOOM_H = 1.15; // shaft above the plinth
const GAUGE_AT = 8; // m before the boom
export const HUMP_AT = 11.5; // the speed breaker
const SIGN_AT = 13.5;
const GAUGE_H = 4.78;
const WHITE = '#e9e7df';
const BLACK = '#1a1b1d';
const YELLOW = '#efb31d';
const RED = '#c4211c';
const CONCRETE = '#c4bfb3';

// ---------------------------------------------------------------- the painted signs
const S = 1024;
const RECT = { white: [8, 8, 40, 40], disc: [0, 80, 320, 320], warn: [340, 80, 320, 290], height: [0, 420, 660, 200], whistle: [0, 640, 340, 340] };
const boardRect = (i) => [684, 80 + (i % 5) * 180, 340, 170];
const STOP_WORD = { beng: 'থামুন', taml: 'நில்', telu: 'ఆగండి' };

export function crossingAtlas(ids, script) {
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, S, 70);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const latin = 'Helvetica, Arial, sans-serif';
  const text = (t, x, y, px, font, col, max) => {
    g.font = `bold ${px}px ${font}`;
    g.fillStyle = col;
    g.fillText(t, x, y, max);
  };
  // STOP disc: red, white edge, both languages, six reflectors
  let [x, y, w] = RECT.disc;
  g.fillStyle = RED;
  g.fillRect(x, y, w, w);
  g.strokeStyle = '#f3efe6';
  g.lineWidth = 12;
  g.beginPath();
  g.arc(x + 160, y + 160, 146, 0, 7);
  g.stroke();
  const local = STOP_WORD[script];
  text(local ?? 'रुकिए', x + 160, y + 116, 78, local ? (REGIONAL_FONTS[script] ?? latin) : DEVANAGARI, '#ffffff', 220);
  text('STOP', x + 160, y + 204, 84, latin, '#ffffff', 230);
  g.fillStyle = '#ff5a48';
  for (let k = 0; k < 6; k++) {
    g.beginPath();
    g.arc(x + 160 + Math.cos((k * Math.PI) / 3) * 122, y + 160 + Math.sin((k * Math.PI) / 3) * 122, 12, 0, 7);
    g.fill();
  }
  // "guarded level crossing" warning triangle
  [x, y] = RECT.warn;
  g.fillStyle = '#cc1f1a';
  g.fillRect(x, y, 320, 290);
  g.fillStyle = '#f6f3ea';
  g.beginPath();
  g.moveTo(x + 160, y + 62);
  g.lineTo(x + 268, y + 256);
  g.lineTo(x + 52, y + 256);
  g.fill();
  g.fillStyle = '#111111';
  for (let k = 0; k < 5; k++) g.fillRect(x + 108 + k * 24, y + 168, 9, 70);
  g.fillRect(x + 100, y + 184, 122, 9);
  g.fillRect(x + 100, y + 216, 122, 9);
  // height limit board
  [x, y] = RECT.height;
  g.fillStyle = YELLOW;
  g.fillRect(x, y, 660, 200);
  g.strokeStyle = '#111111';
  g.lineWidth = 10;
  g.strokeRect(x + 10, y + 10, 640, 180);
  text('ऊँचाई सीमा', x + 175, y + 64, 58, DEVANAGARI, '#111111', 290);
  text('HEIGHT LIMIT', x + 175, y + 138, 46, latin, '#111111', 290);
  text(`${GAUGE_H.toFixed(2)} m`, x + 490, y + 104, 100, latin, '#111111', 290);
  // whistle board of a level crossing
  [x, y] = RECT.whistle;
  g.fillStyle = '#f2c222';
  g.fillRect(x, y, 340, 340);
  g.strokeRect(x + 12, y + 12, 316, 316);
  text('W/L', x + 170, y + 112, 128, latin, '#111111', 280);
  text('सी/फा', x + 170, y + 232, 118, DEVANAGARI, '#111111', 280);
  // number boards of the lodges
  ids.forEach((id, i) => {
    const [bx, by] = boardRect(i);
    g.fillStyle = '#f2c222';
    g.fillRect(bx, by, 340, 170);
    g.lineWidth = 6;
    g.strokeRect(bx + 8, by + 8, 324, 154);
    text(`समपार फाटक`, bx + 170, by + 48, 44, DEVANAGARI, '#111111', 300);
    text(id.replace('LC-', 'L.C. GATE '), bx + 170, by + 114, 58, latin, '#111111', 300);
  });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

// ---------------------------------------------------------------- building helpers
/** A flat sign in `shape` ('rect' | 'disc' | 'tri') showing an atlas rectangle, facing +z turned by rotY. */
function sign(b, [px, py, pw, ph], w, h, pos, rotY, shape = 'rect') {
  const geo = shape === 'disc' ? new THREE.CircleGeometry(w / 2, 24) : shape === 'tri' ? new THREE.CircleGeometry(1, 3).rotateZ(Math.PI / 2) : new THREE.PlaneGeometry(w, h);
  if (shape === 'tri') {
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    geo.translate(0, -(bb.max.y + bb.min.y) / 2, 0).scale(w / (bb.max.x - bb.min.x), h / (bb.max.y - bb.min.y), 1);
  }
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) geo.attributes.uv.setXY(i, (px + (p.getX(i) / w + 0.5) * pw) / S, 1 - (py + (0.5 - p.getY(i) / h) * ph) / S);
  b.add(geo, { mat: 'sign', position: pos, rotation: [0, rotY, 0] });
}

/** Alternating bands along x or y. */
function bands(b, axis, from, to, step, at, half, cols) {
  const n = Math.max(1, Math.round((to - from) / step));
  const d = (to - from) / n;
  for (let i = 0; i < n; i++) {
    const r = [from + i * d, from + (i + 1) * d];
    const col = cols[i % 2];
    if (axis === 'x') b.box(r, [at[0] - half, at[0] + half], [at[1] - half, at[1] + half], col);
    else b.box([at[0] - half, at[0] + half], r, [at[1] - half, at[1] + half], col);
  }
}

/** One geometry from a builder: painted parts read the white patch of the atlas. */
function finish(b, extra = []) {
  const { body, sign: signs } = b.build();
  const uv = body.attributes.uv;
  const [x, y, w, h] = RECT.white;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + w / 2) / S, 1 - (y + h / 2) / S);
  const list = [body, ...(signs ? [signs] : []), ...extra];
  const out = mergeGeometries(list, false);
  list.forEach((g) => g.dispose());
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

// ---------------------------------------------------------------- the moving barrier
/** Boom, lying along +x from its shaft; the counterweight behind it. */
export function buildBoom() {
  const b = new ModelBuilder();
  const n = 15;
  const r = (x) => 0.085 - (0.045 * x) / BOOM;
  for (let i = 0; i < n; i++) {
    const a = (BOOM * i) / n;
    const c = (BOOM * (i + 1)) / n;
    b.cylinder({ radiusTop: r(a), radiusBottom: r(c), length: c - a, axis: 'x', position: [(a + c) / 2, 0, 0], color: i % 2 ? YELLOW : BLACK, segments: 10 });
  }
  b.box([-1, 0.25], [-0.09, 0.09], [-0.09, 0.09], BLACK);
  for (let i = 0; i < 4; i++) b.box([-1.1 + i * 0.15, -0.95 + i * 0.15], [-0.27, 0.27], [-0.17, 0.17], i % 2 ? YELLOW : BLACK); // counterweight
  // STOP disc standing on the boom, a tip lamp
  b.box([4.57, 4.63], [0.03, 0.3], [-0.02, 0.02], BLACK);
  b.cylinder({ radius: 0.42, length: 0.03, axis: 'z', position: [4.6, 0.66, 0], color: '#8d1a15', segments: 24 });
  for (const s of [-1, 1]) sign(b, RECT.disc, 0.84, 0.84, [4.6, 0.66, s * 0.018], s > 0 ? 0 : Math.PI, 'disc');
  b.cylinder({ radius: 0.07, length: 0.12, axis: 'z', position: [BOOM - 0.2, 0.08, 0], color: '#e02a1f', segments: 10 });
  return finish(b);
}

/** The red drops hanging under a shut boom (their own mesh: they fold up as it lifts). */
export function buildDrops() {
  const b = new ModelBuilder();
  for (let x = 0.7; x < BOOM - 0.2; x += 0.7) {
    b.box([x - 0.045, x + 0.045], [-0.82, -0.24], [-0.012, 0.012], RED);
    b.box([x - 0.008, x + 0.008], [-0.24, -0.04], [-0.008, 0.008], BLACK);
  }
  for (const y of [-0.3, -0.76]) b.box([0.6, BOOM - 0.25], [y - 0.01, y + 0.01], [-0.018, -0.004], BLACK);
  return finish(b);
}

export function buildWhistleBoardRich() {
  const b = new ModelBuilder();
  for (let i = 0; i < 6; i++) b.cylinder({ radius: 0.055, length: 0.32, position: [0, 0.16 + i * 0.32, 0], color: i % 2 ? WHITE : BLACK, segments: 10 });
  b.box([-0.02, 0.02], [1.75, 2.55], [-0.4, 0.4], '#3a3c3f');
  sign(b, RECT.whistle, 0.8, 0.8, [-0.026, 2.15, 0], -Math.PI / 2);
  return finish(b);
}

// ---------------------------------------------------------------- the fixed parts
/** One gate, up side: origin on the road centre at the boom line; `yG` = road height there. */
function gateSide(yG, { lodgeGap }) {
  const b = new ModelBuilder();
  // winch on its plinth
  const X = GATE_X;
  b.box([X - 0.75, X + 0.8], [-0.3, yG + 0.04], [-0.75, 0.75], CONCRETE);
  const top = yG + BOOM_H;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) b.beam([X + sx * 0.46, yG, sz * 0.42], [X + sx * 0.14, top - 0.06, sz * 0.22], 0.09, 0.09, BLACK);
    b.beam([X + sx * 0.36, yG + 0.35, -0.36], [X + sx * 0.36, yG + 0.35, 0.36], 0.05, 0.05, BLACK);
  }
  for (const sz of [-1, 1]) {
    b.beam([X - 0.4, yG + 0.2, sz * 0.38], [X + 0.22, top - 0.32, sz * 0.27], 0.04, 0.06, BLACK);
    b.box([X - 0.17, X + 0.17], [top - 0.14, top + 0.12], [sz * 0.24 - 0.05, sz * 0.24 + 0.05], BLACK); // bearing
  }
  b.cylinder({ radius: 0.05, length: 0.95, axis: 'z', position: [X, top, 0.1], color: '#3b3d40', segments: 8 });
  const gz = 0.44;
  b.add(new THREE.TorusGeometry(0.36, 0.045, 6, 24), { color: '#26282b', position: [X, top - 0.22, gz] });
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    b.beam([X - Math.cos(a) * 0.35, top - 0.22 - Math.sin(a) * 0.35, gz], [X + Math.cos(a) * 0.35, top - 0.22 + Math.sin(a) * 0.35, gz], 0.04, 0.05, '#26282b');
  }
  for (let k = 0; k < 20; k++) {
    const a = (k * Math.PI) / 10;
    b.add(new THREE.BoxGeometry(0.05, 0.05, 0.05), { color: '#26282b', position: [X + Math.cos(a) * 0.42, top - 0.22 + Math.sin(a) * 0.42, gz], rotation: [0, 0, a] });
  }
  b.cylinder({ radius: 0.13, length: 0.26, axis: 'z', position: [X + 0.05, yG + 0.42, 0.1], color: '#4a4335', segments: 12 }); // rope drum
  b.beam([X + 0.05, yG + 0.42, 0.55], [X + 0.4, yG + 0.72, 0.55], 0.035, 0.035, '#5c6064'); // crank
  // the post the boom comes down on
  bands(b, 'y', -0.2, top - 0.1, 0.27, [-4.2, 0], 0.07, [BLACK, WHITE]);
  for (const s of [-1, 1]) b.box([-4.27, -4.13], [top - 0.12, top + 0.16], [s * 0.12 - 0.025, s * 0.12 + 0.025], BLACK);
  // twin warning lamps and the hooter
  b.box([6.35, 6.45], [-0.2, 3.15], [-0.55, -0.45], '#3a3d40');
  b.box([6.0, 6.8], [2.7, 2.78], [-0.54, -0.46], '#3a3d40');
  for (const s of [-1, 1]) {
    const lx = 6.4 + s * 0.34;
    b.box([lx - 0.28, lx + 0.28], [2.46, 3.02], [-0.6, -0.56], '#141517');
    b.cylinder({ radius: 0.13, length: 0.08, axis: 'z', position: [lx, 2.74, -0.64], color: '#7c1512', segments: 14 });
    b.box([lx - 0.15, lx + 0.15], [2.88, 2.91], [-0.82, -0.6], '#141517'); // hood
  }
  b.cylinder({ radiusTop: 0.05, radiusBottom: 0.17, length: 0.26, axis: 'z', position: [6.4, 3.25, -0.6], color: '#9aa0a4', segments: 12 });
  // fence along the track either side of the road
  const fence = (x0, x1) => {
    const n = Math.max(1, Math.round((x1 - x0) / 2.2));
    for (let i = 0; i <= n; i++) bands(b, 'y', -0.25, 1.25, 0.3, [x0 + ((x1 - x0) * i) / n, 0], 0.06, [BLACK, WHITE]);
    for (const y of [0.55, 1.02]) bands(b, 'x', x0, x1, 0.75, [y, 0], 0.04, [WHITE, BLACK]);
  };
  fence(7.2, 15);
  if (lodgeGap) {
    fence(-7.4, -5);
    fence(-15, -9.6); // the gap is the gateman's way through
  } else fence(-15, -5);
  // short posts along the raised road, both sides of the barrier
  for (const z of [-6.2, -4.6, -3, -1.5]) for (const x of [-4.35, 4.35]) bands(b, 'y', -0.2, 0.95, 0.36, [x, z], 0.07, [BLACK, WHITE]);
  // height gauge
  for (const x of [-4.75, 4.75]) {
    bands(b, 'y', -0.2, GAUGE_H + 0.7, 0.42, [x, -GAUGE_AT], 0.085, [BLACK, WHITE]);
    b.box([x - 0.3, x + 0.3], [-0.3, 0.16], [-GAUGE_AT - 0.3, -GAUGE_AT + 0.3], CONCRETE);
  }
  bands(b, 'x', -4.95, 4.95, 0.45, [GAUGE_H + 0.16, -GAUGE_AT], 0.09, [BLACK, WHITE]);
  b.box([-0.86, 0.86], [GAUGE_H + 0.27, GAUGE_H + 0.81], [-GAUGE_AT - 0.03, -GAUGE_AT + 0.02], '#3a3c3f');
  sign(b, RECT.height, 1.7, 0.52, [0, GAUGE_H + 0.54, -GAUGE_AT - 0.036], Math.PI);
  // road sign on the driver's left
  b.box([4.86, 4.92], [-0.2, 2.75], [-SIGN_AT - 0.03, -SIGN_AT + 0.03], '#8d9297');
  sign(b, RECT.warn, 0.9, 0.8, [4.89, 2.35, -SIGN_AT - 0.04], Math.PI, 'tri');
  // light mast
  b.cylinder({ radius: 0.08, radiusTop: 0.05, length: 6.2, position: [-6, 3, -1.2], color: '#8a9096', segments: 8 });
  b.beam([-6, 6, -1.2], [-4.6, 6.2, -0.9], 0.05, 0.05, '#8a9096');
  b.box([-4.95, -4.4], [6.14, 6.22], [-1.05, -0.8], '#5c6167');
  return finish(b);
}

/** The gateman's lodge: white with a red base and red-edged slab roof, a small porch facing the track. Origin at its centre. */
function lodge(b, X, Z, index) {
  const box = (x0, x1, y0, y1, z0, z1, col) => b.box([X + x0, X + x1], [y0, y1], [Z + z0, Z + z1], col);
  const F = 0.35; // floor
  const H = F + 2.85;
  const wall = '#ece9df';
  const base = '#a8322a';
  box(-2.5, 2.5, -0.6, F, -1.9, 3.1, CONCRETE); // plinth, porch floor included
  box(-2.3, 2.3, F, H, -1.7, 1.7, wall);
  box(-2.33, 2.33, F, F + 0.8, -1.73, 1.73, base);
  box(-2.7, 2.7, H, H + 0.16, -2.1, 3.0, wall);
  box(-2.76, 2.76, H + 0.02, H + 0.2, 2.94, 3.06, base);
  box(-2.76, 2.76, H + 0.02, H + 0.2, -2.16, -2.04, base);
  for (const s of [-1, 1]) box(s * 2.7 - 0.06, s * 2.7 + 0.06, H + 0.02, H + 0.2, -2.1, 3.0, base);
  for (const s of [-1, 1]) {
    box(s * 2.3 - 0.11, s * 2.3 + 0.11, F, H, 2.72, 2.94, wall);
    box(s * 2.3 - 0.13, s * 2.3 + 0.13, F, F + 0.5, 2.7, 2.96, base);
  }
  for (let k = 0; k < 2; k++) box(-0.7, 0.7, -0.5, F - 0.17 * (k + 1), 3.1 + k * 0.3, 3.4 + k * 0.3, CONCRETE); // steps
  // door and windows
  box(-0.52, 0.52, F, F + 2.12, 1.7, 1.74, '#6d3b22');
  box(-0.43, 0.43, F + 0.04, F + 2.04, 1.74, 1.77, '#3f6c86');
  box(-0.36, 0.36, F + 1.15, F + 1.9, 1.77, 1.785, '#355c73');
  const win = (x, zFace, out) => {
    box(x - 0.55, x + 0.55, F + 0.98, F + 2.08, Math.min(zFace, zFace + out * 0.05), Math.max(zFace, zFace + out * 0.05), '#6d3b22');
    box(x - 0.46, x + 0.46, F + 1.06, F + 2.0, Math.min(zFace, zFace + out * 0.06), Math.max(zFace, zFace + out * 0.06), '#1d262c');
    for (let k = -3; k <= 3; k++) box(x + k * 0.13 - 0.01, x + k * 0.13 + 0.01, F + 1.06, F + 2.0, Math.min(zFace, zFace + out * 0.08), Math.max(zFace, zFace + out * 0.08), '#8b8f92');
    box(x - 0.7, x + 0.7, F + 2.14, F + 2.2, Math.min(zFace, zFace + out * 0.4), Math.max(zFace, zFace + out * 0.4), wall);
  };
  win(1.4, 1.7, 1);
  win(0, -1.7, -1);
  for (const s of [-1, 1]) {
    const xf = s * 2.3;
    const span = (d) => [Math.min(xf, xf + s * d), Math.max(xf, xf + s * d)];
    box(...span(0.05), F + 0.98, F + 2.08, -0.95, 0.15, '#6d3b22');
    box(...span(0.06), F + 1.06, F + 2.0, -0.86, 0.06, '#1d262c');
    for (let k = -3; k <= 3; k++) box(...span(0.08), F + 1.06, F + 2.0, -0.4 + k * 0.13 - 0.01, -0.4 + k * 0.13 + 0.01, '#8b8f92');
    box(...span(0.4), F + 2.14, F + 2.2, -1.1, 0.3, wall);
    sign(b, boardRect(index), 1.3, 0.65, [X + xf + s * 0.02, F + 1.75, Z + 1.0], (s * Math.PI) / 2);
  }
  sign(b, boardRect(index), 1.5, 0.75, [X - 1.42, F + 1.75, Z + 1.72], 0);
  // water tank, bench, water pot, furled flags, lamp
  b.cylinder({ radius: 0.55, length: 0.95, position: [X - 1.2, H + 0.64, Z - 0.7], color: '#1c1d1f', segments: 16 });
  for (const y of [0.35, 0.65, 0.95]) b.cylinder({ radius: 0.57, length: 0.05, position: [X - 1.2, H + y, Z - 0.7], color: '#26282a', segments: 16 });
  b.cylinder({ radius: 0.2, length: 0.08, position: [X - 1.2, H + 1.16, Z - 0.7], color: '#1c1d1f', segments: 12 });
  box(-2.05, -0.85, F + 0.4, F + 0.45, 2.0, 2.4, '#7a5232');
  for (const x of [-1.95, -0.95]) box(x - 0.04, x + 0.04, F, F + 0.4, 2.05, 2.35, '#5a3b22');
  b.add(new THREE.SphereGeometry(0.17, 12, 8), { color: '#a4532f', position: [X + 1.95, F + 0.17, Z + 2.3] });
  b.beam([X + 0.75, F, Z + 1.95], [X + 0.8, F + 1.25, Z + 1.78], 0.025, 0.025, '#7a5232');
  b.beam([X + 0.77, F + 0.7, Z + 1.86], [X + 0.8, F + 1.2, Z + 1.79], 0.08, 0.07, RED);
  b.beam([X + 0.92, F, Z + 1.95], [X + 0.95, F + 1.25, Z + 1.78], 0.025, 0.025, '#7a5232');
  b.beam([X + 0.93, F + 0.7, Z + 1.86], [X + 0.95, F + 1.2, Z + 1.79], 0.08, 0.07, '#2c7a3c');
  box(-0.06, 0.06, H - 0.2, H, 2.2, 2.32, '#fff2cf');
}

/** Block paving across the tracks and earth shoulders under the raised road. `yAt(lat)` = road height. */
function roadway(b, tracks, yAt, half, span) {
  const hi = Math.max(...tracks) + PAVE;
  const lo = Math.min(...tracks) - PAVE;
  const tones = ['#8d8a83', '#97948c', '#85827b', '#a09c93'];
  const cols = 9;
  const rows = Math.round((hi - lo) / 0.72);
  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const quad = (pts, color) => {
    c.set(color);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...pts[i]);
      col.push(c.r, c.g, c.b);
    }
  };
  for (let r = 0; r < rows; r++) {
    const z0 = -hi + ((hi - lo) * r) / rows;
    const z1 = -hi + ((hi - lo) * (r + 1)) / rows;
    for (let k = 0; k < cols; k++) {
      const x0 = -half + (2 * half * k) / cols;
      const x1 = -half + (2 * half * (k + 1)) / cols;
      const y = yAt(-(z0 + z1) / 2);
      quad([[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], tones[(k * 7 + r * 5 + ((k * r) % 3)) % 4]);
    }
  }
  // shoulders: from the road edge down to the ground, wherever the road stands above it
  const from = Math.max(lo - 9.5, span[0]);
  const to = Math.min(hi + 9.5, span[1]);
  const n = Math.round((to - from) / 1.2);
  for (const s of [-1, 1]) {
    const edge = (lat) => {
      const y = yAt(lat) - 0.012;
      return [[s * half, y, -lat], [s * (half + 0.35), y - 0.03, -lat], [s * (half + 0.4 + y * 1.6), -0.12, -lat]];
    };
    for (let i = 0; i < n; i++) {
      const a = edge(from + ((to - from) * i) / n);
      const d = edge(from + ((to - from) * (i + 1)) / n);
      for (let k = 0; k < 2; k++) {
        const q = [a[k], d[k], d[k + 1], a[k + 1]];
        quad(s > 0 ? q.reverse() : q, k ? '#7f7159' : '#91866f');
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 28 / S, 1 - 28 / S);
  return geo;
}
export const PAVE = 2.3; // m of block paving beyond the outermost track centres (inside RAMP_FLAT of roadLayout.js)

/** Where the lodge stands (crossing frame): clear of the outermost track (6.7 m) and of the road (6 m). */
export const lodgeAt = (tracks) => ({ x: -12.4, lat: Math.max(...tracks) + 8.4 });

/**
 * All the fixed parts of one crossing as a single geometry, and the points that glow at night.
 * `gates` from crossingGates (roadLayout.js); `yAt(lat)` road height; `half` road half width; `index` its place in the sign atlas.
 */
export function buildCrossing({ gates, yAt, half, span, index }) {
  const { tracks, gateUp, gateDown } = gates;
  const yUp = yAt(gateUp);
  const yDown = yAt(gateDown);
  const up = gateSide(yUp, { lodgeGap: true }).translate(0, 0, -gateUp);
  const down = gateSide(yDown, { lodgeGap: false }).rotateY(Math.PI).translate(0, 0, -gateDown);
  const b = new ModelBuilder();
  const L = lodgeAt(tracks);
  // the lodge is turned to face the track: its porch looks towards +z
  lodge(b, L.x, -L.lat - 0.6, index);
  const fixed = finish(b, [up, down, roadway(b, tracks, yAt, half, span)]);
  const side = (gate, s) => (x, y, z) => ({ x: s * x, y, z: -gate + s * z });
  const u = side(gateUp, 1);
  const d = side(gateDown, -1);
  return {
    fixed,
    boom: [{ x: GATE_X, y: yUp + BOOM_H, z: -gateUp }, { x: -GATE_X, y: yDown + BOOM_H, z: -gateDown }],
    flash: [u(6.06, 2.74, -0.72), u(6.74, 2.74, -0.72), d(6.06, 2.74, -0.72), d(6.74, 2.74, -0.72)],
    lamps: [u(-4.68, 6.1, -0.92), d(-4.68, 6.1, -0.92)],
    porch: { x: L.x, y: 2.95, z: -L.lat - 0.6 + 2.26 },
  };
}
