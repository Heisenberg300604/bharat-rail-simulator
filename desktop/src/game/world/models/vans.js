// Luggage / brake / generator vans at the ends of passenger rakes (original work: drawn and modelled
// by the game, no downloaded art). Layouts follow photographs (sources in docs/ASSET_CREDITS.md):
//   lhb 'eog'  Luggage, Brake & Generator Car (LWLRRM): guard's room, engine-room louvres, luggage shutter
//   lhb 'slr'  LSLRD: guard's room, second-class + Divyangjan seats, luggage
//   icf 'slr'  SLR: guard, luggage shutter, second-class seats, second luggage shutter
// The EOG is measured from a side elevation (about ±0.1 m), the LSLRD from photos corrected for perspective (about
// ±0.15 m), the ICF SLR from a square-on picture of a scale model (about ±0.1 m if the model is exact).
//
// Van frame: the GUARD'S end is +x. `s` = metres from that end, so x = half length − s. The side
// texture has two rows (right side above, left side below), so the guard's end is the same end of
// the van from both sides and the lettering still reads left to right.
import * as THREE from 'three';
import { ModelBuilder } from '../modelBuilder.js';
import { LHB_SIDE, ICF_SIDE } from '../textures.js';
import { liveryArt } from './liveryArt.js';

const DEV = "'Kohinoor Devanagari','Devanagari Sangam MN','Nirmala UI','Mangal','Noto Sans Devanagari',sans-serif";
const LATIN = 'Helvetica, Arial, sans-serif';

/** Where things are on each van: [s0, s1] spans and heights in metres above the rail. */
export const VAN_LAYOUT = {
  'lhb-eog': {
    windows: [{ s: [0.55, 1.26], y: [2.14, 3.07], kind: 'big' }, { s: [11.33, 12.05], y: [2.1, 3.0], kind: 'plain' }, { s: [12.67, 13.36], y: [2.1, 3.0], kind: 'plain' }],
    doors: [{ s: [1.7, 2.58] }],
    grilles: [[9.07, 10.76], [13.95, 15.64], [16.14, 17.38]],
    shutters: [[20.4, 21.86]],
  },
  // measured 2026-12-22 from two photos corrected for perspective (the owner's LSLRD; a red LHB SLR taken almost
  // square-on, scaled by its wheel spacing); they agree to about 0.15 m
  'lhb-slr': {
    windows: [
      { s: [0.42, 1.06], y: [2.05, 3.12], kind: 'big' },
      { s: [2.45, 3.03], y: [1.98, 2.62], kind: 'louvre' },
      ...[0, 1, 2, 3, 4, 5].map((i) => ({ s: [6.55 + i * 0.84, 7.12 + i * 0.84], y: [1.98, 2.62], kind: 'louvre' })), // passenger seats
      { s: [12.88, 13.5], y: [1.98, 3.02], kind: 'toilet' },
      ...[16.15, 17.6].map((s) => ({ s: [s, s + 0.59], y: [1.98, 2.62], kind: 'louvre' })), // Divyangjan compartment
    ],
    doors: [{ s: [1.45, 2.2] }, { s: [11.7, 12.5] }, { s: [15.0, 15.8] }],
    grilles: [],
    shutters: [[19.96, 21.58]],
  },
  // measured 2026-12-22 from a square-on picture of an exact-scale model of the blue SLR (Precision Model Works)
  'icf-slr': {
    windows: [
      { s: [1.6, 2.17], y: [2.13, 2.67], kind: 'bars' }, // guard
      { s: [2.42, 2.99], y: [2.13, 2.67], kind: 'louvre' },
      ...[6.53, 7.27, 8.01].map((s, i) => ({ s: [s, s + 0.57], y: [2.13, 2.67], kind: i === 1 ? 'exit' : 'bars' })),
      { s: [10.19, 10.77], y: [2.13, 2.67], kind: 'louvre' },
      ...[12.48, 13.29, 14.1, 14.91].map((s, i) => ({ s: [s, s + 0.58], y: [2.13, 2.67], kind: i === 1 ? 'exit' : 'bars' })),
    ],
    doors: [{ s: [0.42, 1.2] }, { s: [8.97, 9.75] }, { s: [11.19, 11.97] }],
    grilles: [],
    shutters: [[3.81, 5.17], [17.28, 18.69]],
  },
};

/** Paint of each LHB van scheme. `art`: the side is painted like the rest of that train. */
const LHB_PAINT = {
  eog: { body: '#b4b7bb', bands: [[3.2, 3.46, '#c8262b'], [1.77, 2.0, '#4f9fdc']], strip: '#e9ad1b', roof: '#b4b7bb', end: '#a3a7ab', ink: '#26305e' },
  slr: { body: '#93969b', bands: [[2.78, 3.08, '#cf3338'], [1.5, 1.76, '#5b8fd6']], strip: '#e9ad1b', roof: '#b4b7bb', end: '#a3a6aa', ink: '#26305e' },
  humsafar: { body: '#27b2d3', art: 'humsafar', roof: '#eef0ef', end: '#d9dcdc', ink: '#17324a' },
  tejas: { body: '#f6a326', art: 'tejas', roof: '#c9ccce', end: '#9a9ea2', ink: '#4a1d10' },
  duronto: { body: '#9cbd3a', art: 'duronto', roof: '#b8bbbd', end: '#9a9ea2', ink: '#1f3318' },
};

/** The scheme of a van variant: key = 'lhb-eog' | 'lhb-slr' | 'lhb-eog-<livery>' | 'icf-<livery>-slr'. */
export function vanSpec(key, icfLivery) {
  if (key.startsWith('icf')) {
    const utk = key.startsWith('icf-utkrisht');
    return {
      type: 'icf',
      layout: 'icf-slr',
      paint: {
        body: icfLivery.paint,
        bands: utk ? [[1.54, 1.66, '#9a1c22']] : [[2.05, 2.75, icfLivery.paint2]], // Utkrisht: the stripe of coachLiveries.js
        strip: '#e8b400',
        roof: '#c4c0b6',
        end: icfLivery.paint,
        ink: utk ? '#22409a' : '#f0cf4a',
        frame: key === 'icf-blue-slr' ? '#84c6cc' : null, // far away: the window frames of its model
      },
    };
  }
  const [, kind, livery] = key.split('-');
  return { type: 'lhb', layout: `lhb-${kind}`, paint: LHB_PAINT[livery ?? kind] };
}

// ---------------------------------------------------------------- side texture

const TEX_W = 3072;
const ROW_H = 384;
const TEX_H = 1024; // two side rows + the closed end wall's lettering underneath
export const SIDE_SHARE = (ROW_H * 2) / TEX_H; // part of the texture height the two side rows take
/**
 * The closed outer end wall, seen from outside: m = metres right of the middle, y = metres above the rail.
 * It is painted under the side rows in two halves (upper, lower) side by side, ~176 px per metre.
 * LHB positions: front-on end elevation of the EOG + the owner's LSLRD photo; ICF: photos of last-vehicle SLRs.
 * panel = the sealed gangway standing `proud` of the wall; x = the painted X (half width, bottom, top).
 */
export const VAN_END = {
  lhb: { w: 2.9, y: [1.08, 3.9], panel: { m: 0.83, y: [1.2, 3.836], proud: 0.07 }, x: { m: 0.43, y: [2.49, 3.77], bar: 0.155 }, wall: 0 },
  icf: { w: 3.0, y: [1.12, 3.6], panel: null, x: { m: 0.4, y: [2.3, 3.45], bar: 0.15 }, wall: 0.1245 }, // wall: how far in from the coach type's end
};
/** The models sit this much lower than they were measured (COACH_MODELS treadDrop: wheel treads on the rail). */
export const VAN_DROP = 0.028;
const HALF_PX = 248;
const endScale = (E) => (2 * HALF_PX) / (E.y[1] - E.y[0]);
/** Texture pixel of a point on the end wall, in the upper (0) or lower (1) half. */
function endPixel(E, half, m, y) {
  const k = endScale(E);
  return [4 + half * 600 + (m + E.w / 2) * k, ROW_H * 2 + 4 + (E.y[1] - y) * k - half * HALF_PX];
}

/** A canvas at `scale` of its size (1 = itself). */
function shrink(c, scale) {
  if (scale === 1) return c;
  const s = document.createElement('canvas');
  s.width = c.width * scale;
  s.height = c.height * scale;
  s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
  return s;
}

/**
 * Both sides of a van on one canvas (+ the lit-window mask as userData.glow). ~12 MB on the GPU; `scale` 0.5
 * (presets with small coach canvases, coaches.js) = ~3 MB.
 */
export function makeVanTexture({ type, layout: name, paint }, scale = 1) {
  const side = type === 'icf' ? ICF_SIDE : LHB_SIDE;
  const c = document.createElement('canvas');
  c.width = TEX_W;
  c.height = TEX_H;
  const glow = document.createElement('canvas');
  glow.width = c.width / 2;
  glow.height = c.height / 2;
  const g = c.getContext('2d');
  const gg = glow.getContext('2d');
  gg.fillStyle = '#000';
  gg.fillRect(0, 0, glow.width, glow.height);
  // row 0 (top half) = the van's right side: from outside, the guard's end is on the right (mirrored s)
  for (const row of [0, 1]) {
    for (const [ctx, k] of [[g, 1], [gg, 0.5]]) {
      ctx.save();
      ctx.setTransform(k, 0, 0, k, 0, row * ROW_H * k);
      ctx.beginPath();
      ctx.rect(0, 0, TEX_W, ROW_H);
      ctx.clip();
    }
    paintSide(g, gg, side, VAN_LAYOUT[name], name, paint, row === 0);
    g.restore();
    gg.restore();
  }
  for (const half of [0, 1]) paintEnd(g, gg, name, type, paint, half);
  const tex = new THREE.CanvasTexture(shrink(c, scale));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const gt = new THREE.CanvasTexture(shrink(glow, scale));
  gt.colorSpace = THREE.SRGBColorSpace;
  tex.userData.glow = gt;
  return tex;
}

function paintSide(g, glow, side, lay, name, paint, mirror, lettersOnly = false) {
  const L = side.length;
  const icf = name === 'icf-slr';
  const kx = TEX_W / L;
  const ky = ROW_H / (side.top - side.bottom);
  const X = (s0, s1) => (mirror ? L - s1 : s0) * kx;
  const Y = (y) => (side.top - y) * ky;
  const box = (s0, y0, s1, y1) => [X(s0, s1), Y(y1), (s1 - s0) * kx, (y1 - y0) * ky];
  const fill = (s0, y0, s1, y1, col, ctx = g) => {
    ctx.fillStyle = col;
    ctx.fillRect(...box(s0, y0, s1, y1));
  };
  const round = (s0, y0, s1, y1, r, col, ctx = g) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.roundRect(...box(s0, y0, s1, y1), r * kx);
    ctx.fill();
  };
  const text = (str, s, y, h, { font = LATIN, col = paint.ink, max } = {}) => {
    g.fillStyle = col;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold ${Math.round(h * ky)}px ${font}`;
    g.fillText(str, X(s, s), Y(y), max ? max * kx : undefined);
  };

  // the small round emblem below the windows: red ring, white disc, red locomotive front (simplified)
  const roundel = (s, y) => {
    const [cx, cy, r] = [X(s, s), Y(y), 0.12 * ky];
    for (const [k, col] of [[1, '#c8322a'], [0.74, '#f4efe6'], [0.42, '#c8322a']]) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(cx, cy, r * k, 0, Math.PI * 2);
      g.fill();
    }
  };

  if (!lettersOnly) {
  // ---- paint
  fill(0, side.bottom, L, side.top, paint.body);
  if (paint.art === 'humsafar') paintHumsafar(g, L, kx, Y);
  else if (paint.art) {
    const art = liveryArt(paint.art)?.image; // the same painted side as the coaches (1.06 → 3.38 m)
    if (art) g.drawImage(art, 0, Y(3.38), TEX_W, (3.38 - 1.06) * ky);
    fill(0, 3.38, L, side.top, paint.roof);
  }
  for (const [y0, y1, col] of paint.bands ?? []) fill(0, y0, L, y1, col);

  // ---- louvred grilles and rolling shutters (the slats themselves are modelled up close)
  const slats = (s0, s1, y0, y1, dark, light, pitch) => {
    fill(s0, y0, s1, y1, dark);
    for (let y = y0 + pitch * 0.4; y < y1 - 0.02; y += pitch) fill(s0 + 0.03, y, s1 - 0.03, y + pitch * 0.5, light);
  };
  const shutterCol = paint.art ? '#a9adb0' : icf ? shade(paint.body, 0.86) : shade(paint.body, 0.94);
  for (const [s0, s1] of lay.grilles) {
    fill(s0 - 0.05, 1.45, s1 + 0.05, 3.28, '#6d7175');
    slats(s0, s1, 1.5, 3.23, '#3a3d40', '#7e8286', 0.075);
  }
  for (const [s0, s1] of lay.shutters) {
    const top = icf ? 3.2 : 3.28;
    fill(s0 - 0.07, 1.12, s1 + 0.07, top + 0.07, 'rgba(0,0,0,0.45)');
    slats(s0, s1, 1.16, top, shade(shutterCol, 0.68), shutterCol, 0.11);
    if (icf) {
      // the window band runs across the shutter
      for (const [y0, y1, col] of paint.bands) slats(s0, s1, y0, y1, shade(col, 0.72), col, 0.11);
    }
  }

  // ---- windows
  for (const w of lay.windows) {
    const [s0, s1] = w.s;
    const [y0, y1] = w.y;
    if (w.kind === 'big' || w.kind === 'plain') {
      round(s0 - 0.06, y0 - 0.06, s1 + 0.06, y1 + 0.06, 0.14, '#0d0f11');
      round(s0, y0, s1, y1, 0.1, w.kind === 'big' ? '#8d9a9a' : '#4d5a60');
      fill(s0 + 0.05, y1 - 0.2, s1 - 0.05, y1 - 0.08, 'rgba(255,255,255,0.14)');
      if (w.kind === 'big') fill(s0 - 0.02, y1 - 0.36, s1 + 0.02, y1 - 0.3, '#0d0f11'); // the hinged top pane
      round(s0, y0, s1, y1, 0.1, w.kind === 'big' ? '#fff0cf' : '#4a4130', glow);
      continue;
    }
    round(s0 - 0.04, y0 - 0.04, s1 + 0.04, y1 + 0.04, 0.08, name === 'lhb-slr' && w.kind === 'louvre' ? '#cdd2d4' : paint.frame ? (w.kind === 'exit' ? '#b3221f' : paint.frame) : '#2a2d30');
    if (w.kind === 'toilet') {
      // frosted glass with a louvred top third
      round(s0, y0, s1, y1, 0.07, '#7f8b90');
      const yl = y1 - (y1 - y0) * 0.34;
      fill(s0 + 0.03, yl, s1 - 0.03, y1 - 0.03, '#3a4146');
      for (let y = yl + 0.03; y < y1 - 0.05; y += 0.06) fill(s0 + 0.03, y, s1 - 0.03, y + 0.03, '#8f989c');
      round(s0, y0, s1, yl, 0.07, '#5d5340', glow);
      continue;
    }
    if (w.kind === 'louvre') {
      round(s0, y0, s1, y1, 0.05, icf ? '#c4c9cc' : '#a9c9c6');
      for (let k = 1; k < 7; k++) fill(s0 + 0.03, y0 + ((y1 - y0) * k) / 7 - 0.012, s1 - 0.03, y0 + ((y1 - y0) * k) / 7 + 0.006, 'rgba(50,60,66,0.75)');
      fill(s0, y0, s1, y1, '#3b3326', glow);
    } else {
      // open shutter with bars; 'exit' = the red emergency window
      round(s0, y0, s1, y1, 0.05, '#14181b');
      const bar = w.kind === 'exit' ? '#c4262a' : '#b8bcbf';
      for (let k = 1; k <= 4; k++) fill(s0, y0 + ((y1 - y0) * k) / 5 - 0.011, s1, y0 + ((y1 - y0) * k) / 5 + 0.011, bar);
      if (w.kind === 'exit') for (const s of [s0 + 0.02, (s0 + s1) / 2, s1 - 0.05]) fill(s, y0, s + 0.03, y1, bar);
      fill(s0, y0, s1, y1, '#ffe2a8', glow);
    }
  }

  // ---- hinged doors
  for (const { s: [s0, s1] } of lay.doors) {
    const top = icf ? 3.3 : 3.26;
    fill(s0 - 0.03, 1.14, s1 + 0.03, top + 0.03, 'rgba(10,12,14,0.75)');
    fill(s0, 1.17, s1, top, icf || paint.art ? shade(paint.body, 0.9) : shade(paint.body, 0.93));
    if (icf) for (const [y0, y1, col] of paint.bands) fill(s0, y0, s1, y1, col);
    const m = (s0 + s1) / 2;
    if (icf) {
      fill(m - 0.22, 2.2, m + 0.22, 2.75, '#26292c');
      for (let k = 0; k < 6; k++) fill(m - 0.2, 2.24 + k * 0.085, m + 0.2, 2.29 + k * 0.085, '#c4c9cc');
    } else {
      round(m - 0.19, 2.1, m + 0.19, 3.06, 0.1, '#0d0f11');
      round(m - 0.14, 2.15, m + 0.14, 3.01, 0.08, '#2c3a42');
      round(m - 0.14, 2.15, m + 0.14, 3.01, 0.08, '#8d7d5c', glow);
    }
    fill(s1 - 0.12, 1.95, s1 - 0.07, 2.12, '#dadcde'); // handle
  }

  }

  // ---- lettering
  if (name === 'lhb-eog') {
    text('गार्ड', 3.2, 2.92, 0.14, { font: DEV });
    text('GUARD', 3.2, 2.76, 0.12);
    text('सामान ब्रेक और जेनरेटर कार', 6.2, 2.82, 0.22, { font: DEV, max: 2.9 });
    text('LUGGAGE BRAKE & GENERATOR CAR', 6.2, 2.56, 0.19, { max: 3.1 });
    text('सामान', 22.6, 1.62, 0.16, { font: DEV });
    text('LUGGAGE', 22.6, 1.42, 0.13);
    roundel(12.36, 1.58);
    if (!lettersOnly) {
      for (const s of [11.7, 13.0]) fill(s - 0.52, 3.24, s + 0.52, 3.38, '#e4e6e6'); // blank label strips over the windows
      fill(18.3, 2.45, 19.2, 2.95, paint.art ? '#8a2a22' : '#9fb0b4'); // train-name plate
    }
  } else if (name === 'lhb-slr') {
    text('गार्ड', 2.62, 3.27, 0.13, { font: DEV });
    text('GUARD', 2.62, 3.12, 0.11);
    roundel(9.9, 1.38);
    text('सामान ब्रेक और जेनरेटर कार', 6.7, 3.42, 0.21, { font: DEV, max: 3.2 });
    text('LUGGAGE BRAKE & GENERATOR CAR', 6.65, 3.18, 0.19, { max: 3.7 });
    text('दिव्यांगजन के लिए', 17.2, 3.4, 0.14, { font: DEV, max: 2 });
    text('FOR PERSONS WITH DISABILITIES', 17.2, 3.22, 0.12, { max: 2.3 });
    text('सामान', 19.2, 3.4, 0.14, { font: DEV });
    text('LUGGAGE', 19.2, 3.24, 0.12);
    if (lettersOnly) return; // the fittings below are modelled
    fill(4.7, 2.62, 5.02, 3.02, '#c9cdd0'); // vent grille
    for (let y = 2.66; y < 2.98; y += 0.045) fill(4.74, y, 4.98, y + 0.025, '#4a4e52');
    for (const [a, b] of [[8.8, 9.92], [10.02, 11.14]]) fill(a, 3.24, b, 3.4, '#d9dbd6'); // reservation-chart strips
  } else {
    text('गार्ड', 1.62, 3.12, 0.11, { font: DEV });
    text('GUARD', 1.62, 2.98, 0.1);
    for (const s of [3.15, 20.5]) {
      text('सामान', s, 3.36, 0.15, { font: DEV });
      text('LUGGAGE', s, 3.17, 0.15);
    }
    for (const s of [7.55, 14.0]) {
      text('द्वितीय श्रेणी', s, 3.32, 0.15, { font: DEV });
      text('SECOND CLASS', s, 3.12, 0.13);
    }
    for (const s of [8.62, 12.33]) text('II', s, 3.34, 0.16); // class mark beside the passenger doors
  }

  if (lettersOnly) return;
  // ---- end strips, seams, sun and dirt
  if (paint.strip) for (const s of [0, L - 0.16]) fill(s, side.bottom, s + 0.16, side.top - 0.02, paint.strip);
  fill(0, 1.3, L, 1.315, 'rgba(0,0,0,0.16)');
  const sh = g.createLinearGradient(0, 0, 0, ROW_H);
  sh.addColorStop(0, 'rgba(255,255,255,0.08)');
  sh.addColorStop(0.5, 'rgba(255,255,255,0)');
  sh.addColorStop(0.82, 'rgba(40,30,20,0.06)');
  sh.addColorStop(1, 'rgba(40,30,20,0.28)');
  g.fillStyle = sh;
  g.fillRect(0, 0, TEX_W, ROW_H);
}

/** One half of the outer end wall (VAN_END): the X painted on the closed gangway, lettering, tables, corner stripes. */
function paintEnd(g, gg, name, type, paint, half, { clear = false, dy = 0 } = {}) {
  const icf = type === 'icf';
  const E = VAN_END[type];
  const k = endScale(E);
  const [ox, oy] = endPixel(E, half, 0, 0);
  const X = (m) => ox + m * k;
  const Y = (y) => oy - y * k;
  for (const [ctx, f] of [[g, 1], [gg, 0.5]]) {
    ctx.save();
    ctx.setTransform(f, 0, 0, f, 0, dy * f);
    ctx.beginPath();
    ctx.rect(X(-E.w / 2) - 4, ROW_H * 2, E.w * k + 8, HALF_PX + 8);
    ctx.clip();
  }
  if (!clear) {
    g.fillStyle = paint.end;
    g.fillRect(0, ROW_H * 2, TEX_W, TEX_H - ROW_H * 2);
  }
  const text = (str, m, y, size, { font = LATIN, color = icf ? '#e8e4d2' : '#2a3470', align = 'center', max = 0.74 } = {}) => {
    g.fillStyle = color;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.font = `bold ${(size * k).toFixed(1)}px ${font}`;
    g.fillText(str, X(m), Y(y), max * k);
  };
  const frame = (m0, m1, y0, y1, color, width = 1.5) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.strokeRect(X(m0), Y(y1), (m1 - m0) * k, (y1 - y0) * k);
  };
  const seam = 'rgba(0,0,0,0.3)';
  const table = (m0, m1, y0, y1, cols, rows, color) => {
    frame(m0, m1, y0, y1, color);
    for (let c = 1; c < cols; c++) frame(m0 + ((m1 - m0) * c) / cols, m0 + ((m1 - m0) * c) / cols, y0, y1, color, 1);
    for (let r = 1; r < rows; r++) frame(m0, m1, y0 + ((y1 - y0) * r) / rows, y0 + ((y1 - y0) * r) / rows, color, 1);
  };

  if (icf) {
    text('एस एल आर', -1.0, 3.12, 0.14, { font: DEV });
    text('SLR', -1.0, 2.92, 0.17);
    [['टेयर', DEV], ['TARE', LATIN], ['पी ओ एच', DEV], ['POH', LATIN], ['वापसी', DEV], ['RETURN', LATIN]].forEach(([str, font], n) => text(str, 0.88, 2.6 - n * 0.11, 0.085, { font, align: 'left' }));
    table(-1.3, -0.72, 2.2, 2.55, 3, 4, '#d8d4c4');
  } else {
    // the sealed gangway: folded edges down both sides and along the top
    frame(-0.64, 0.64, 1.0, 3.65, seam);
    frame(-0.83, 0.83, 1.0, 3.77, seam);
    // left: overhead-wire warning, speed plate, power table, battery box
    ['सावधान', 'WARNING', 'ELECTRIC WIRES', 'OVERHEAD'].forEach((str, n) => text(str, -1.14, 3.6 - n * 0.09, 0.07, { font: n ? LATIN : DEV, color: '#c0262b', max: 0.5 }));
    frame(-1.24, -1.06, 3.04, 3.2, '#2b2d2f');
    text('160', -1.15, 3.13, 0.08, { color: '#2b2d2f' });
    table(-1.3, -1.0, 2.7, 2.96, 3, 4, '#2b2d2f');
    frame(-1.43, -1.22, 1.58, 2.07, 'rgba(0,0,0,0.55)');
    // right: coach code, tare / overhaul dates
    const slr = name === 'lhb-slr';
    text('AC UNITS ARE', 1.14, 3.6, 0.06, { max: 0.55 });
    text('CHARGED WITH', 1.14, 3.52, 0.06, { max: 0.55 });
    text('R 407 C GAS', 1.14, 3.44, 0.06, { max: 0.55 });
    text(slr ? 'एल डी एस एल आर' : 'एल डब्ल्यू एल आर आर एम', 1.14, 3.27, 0.12, { font: DEV, max: 0.56 });
    text(slr ? 'LDSLR' : 'LWLRRM', 1.14, 3.09, 0.15, { max: 0.56 });
    [['टेयर', DEV], ['TARE', LATIN], ['पी ओ एच', DEV], ['POH', LATIN], ['वापसी', DEV], ['RETURN', LATIN]].forEach(([str, font], n) => text(str, 0.92, 2.9 - n * 0.09, 0.075, { font, align: 'left' }));
    if (slr) table(0.9, 1.38, 1.94, 2.14, 2, 4, '#2a3470');
    // yellow and black corner stripes at the foot of the wall
    for (const m of [-1.45, 1.05]) {
      g.save();
      g.beginPath();
      g.rect(X(m), Y(1.2), 0.4 * k, 0.13 * k);
      g.clip();
      g.fillStyle = '#26282a';
      g.fillRect(X(m), Y(1.2), 0.4 * k, 0.13 * k);
      g.fillStyle = '#e9b21c';
      for (let n = -2; n < 5; n++) {
        g.beginPath();
        g.moveTo(X(m + n * 0.11), Y(1.07));
        g.lineTo(X(m + n * 0.11 + 0.055), Y(1.07));
        g.lineTo(X(m + n * 0.11 + 0.175), Y(1.2));
        g.lineTo(X(m + n * 0.11 + 0.12), Y(1.2));
        g.fill();
      }
      g.restore();
    }
  }
  // the X, painted on the surface: plain yellow, a faint shine after dark (reflective paint)
  const { m, y, bar } = E.x;
  for (const [ctx, color] of [[g, '#f3c02c'], [gg, '#3a2e0a']]) {
    ctx.fillStyle = color;
    for (const d of [1, -1]) {
      ctx.beginPath();
      ctx.moveTo(X(-d * m), Y(y[1]));
      ctx.lineTo(X(-d * (m - bar)), Y(y[1]));
      ctx.lineTo(X(d * m), Y(y[0]));
      ctx.lineTo(X(d * (m - bar)), Y(y[0]));
      ctx.fill();
    }
  }
  g.restore();
  gg.restore();
}

/** The Humsafar side of coachLiveries.js (orange foot, green and yellow hills on turquoise), on canvas. */
function paintHumsafar(g, L, kx, Y) {
  const hill = (col, top) => {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, Y(1.0));
    for (let s = 0; s <= L; s += 0.1) g.lineTo(s * kx, Y(top(s - L / 2)));
    g.lineTo(L * kx, Y(1.0));
    g.fill();
  };
  const foot = 1.31;
  const rise = 0.57;
  hill('#f3b232', (x) => foot + rise * (0.5 + 0.5 * Math.sin(x * 0.52 + 1.3)) ** 1.6);
  hill('#7dbb3c', (x) => foot + 0.75 * rise * (0.5 + 0.5 * Math.sin(x * 0.83 - 0.6)) ** 2.4);
  hill('#ea6a25', () => foot);
  g.fillStyle = '#eef0ef';
  g.fillRect(0, 0, L * kx, Y(3.38));
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(Math.min(255, v * k));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** The colour of the painted band at height y, if there is one. */
const inBand = (paint, y) => paint.bands?.find(([a, c]) => y >= a && y < c)?.[2];

// ---------------------------------------------------------------- close-up body

/** Half cross-sections [z, y] from the owner's coach models, bottom of the side → crown (measured 2026-12-22). */
const SECTION = {
  lhb: {
    half: 11.77,
    flat: [1.2, 3.5], // the vertical part of the side
    side: [[1.52, 1.07], [1.62, 1.2], [1.62, 3.5], [1.615, 3.65]],
    roof: [[1.615, 3.65], [1.582, 3.8], [1.493, 3.9], [1.35, 3.977], [1.2, 4.031], [1.05, 4.087], [0.9, 4.135], [0.6, 4.221], [0.3, 4.264], [0, 4.277]],
  },
  icf: {
    half: 10.544,
    flat: [1.2, 3.4],
    side: [[1.579, 1.11], [1.62, 1.2], [1.62, 3.4], [1.608, 3.5], [1.574, 3.62]],
    roof: [[1.574, 3.62], [1.514, 3.7], [1.35, 3.799], [1.2, 3.85], [0.9, 3.935], [0.6, 4.011], [0.3, 4.04], [0, 4.058]],
  },
};

/** Smooth skin through a [z, y] profile from −half to +half. uv(x, y) → [u, v]. */
function loft(profile, half, uv = () => [0, 0]) {
  const pos = [];
  const nor = [];
  const uvs = [];
  const idx = [];
  const n = profile.length;
  // outward direction at each point: average of the neighbouring segments' normals
  const seg = [];
  for (let i = 0; i < n - 1; i++) {
    const dz = profile[i + 1][0] - profile[i][0];
    const dy = profile[i + 1][1] - profile[i][1];
    const l = Math.hypot(dz, dy);
    seg.push([dy / l, -dz / l]);
  }
  for (let i = 0; i < n; i++) {
    const a = seg[Math.max(0, i - 1)];
    const b = seg[Math.min(n - 2, i)];
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
    for (const x of [-half, half]) {
      pos.push(x, profile[i][1], profile[i][0]);
      nor.push(0, (a[1] + b[1]) / l, (a[0] + b[0]) / l);
      uvs.push(...uv(x, profile[i][1]));
    }
    if (i < n - 1) {
      const k = i * 2;
      idx.push(k, k + 1, k + 3, k, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

/** The same skin on the other side of the van (z → −z), facing outwards. */
function mirrored(geo, uv) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    p.setZ(i, -p.getZ(i));
    n.setZ(i, -n.getZ(i));
    if (uv) geo.attributes.uv.setXY(i, ...uv(p.getX(i), p.getY(i)));
  }
  const ix = geo.index;
  for (let i = 0; i < ix.count; i += 3) {
    const a = ix.getX(i);
    ix.setX(i, ix.getX(i + 1));
    ix.setX(i + 1, a);
  }
  return geo;
}

/** { side, body }: the textured side skins and everything else (roof, ends, slats, rails, steps) in vertex colours. */
export function buildVanBody({ type, layout: name, paint }) {
  const sec = SECTION[type];
  const tex = type === 'icf' ? ICF_SIDE : LHB_SIDE;
  const lay = VAN_LAYOUT[name];
  const HL = sec.half;
  const S = tex.length / 2; // s = S − x
  const W = 1.62;
  const v = (y) => Math.min(1, Math.max(0, (y - tex.bottom) / (tex.top - tex.bottom))) * (SIDE_SHARE / 2);
  const row1 = 1 - SIDE_SHARE / 2; // upper row (right side), bottom edge
  const row2 = 1 - SIDE_SHARE; // lower row (left side)

  const sides = new ModelBuilder();
  const uvR = (x, y) => [(x + S) / tex.length, row1 + v(y)]; // right side: upper row
  const uvL = (x, y) => [(S - x) / tex.length, row2 + v(y)]; // left side: lower row
  // the flat middle of the side is cut out at the doors, shutters and windows; the cut pieces sit deeper in
  const [y0, y1] = sec.flat;
  const cuts = [
    ...lay.doors.map((d) => ({ s: d.s, y: [y0 + 0.02, type === 'icf' ? 3.3 : 3.26], depth: 0.09 })),
    ...lay.shutters.map((g) => ({ s: g, y: [y0 + 0.02, type === 'icf' ? 3.2 : 3.28], depth: 0.05 })),
    ...lay.windows.map((w) => ({ s: w.s, y: w.y, depth: w.kind === 'plain' || w.kind === 'big' ? 0.02 : 0.045 })),
  ];
  const flatSkin = () => {
    const r = (sh, xa, ya, xb, yb) => sh.moveTo(xa, ya).lineTo(xb, ya).lineTo(xb, yb).lineTo(xa, yb).closePath();
    const outer = r(new THREE.Shape(), -HL, y0, HL, y1);
    for (const c of cuts) outer.holes.push(r(new THREE.Path(), S - c.s[1], c.y[0], S - c.s[0], c.y[1]));
    const geos = [new THREE.ShapeGeometry(outer).translate(0, 0, W)];
    for (const c of cuts) geos.push(new THREE.PlaneGeometry(c.s[1] - c.s[0], c.y[1] - c.y[0]).translate(S - (c.s[0] + c.s[1]) / 2, (c.y[0] + c.y[1]) / 2, W - c.depth));
    return geos;
  };
  const strips = [sec.side.filter((q) => q[1] <= y0), sec.side.filter((q) => q[1] >= y1)];
  const mapUv = (geo, uv) => {
    for (let i = 0; i < geo.attributes.position.count; i++) geo.attributes.uv.setXY(i, ...uv(geo.attributes.position.getX(i), geo.attributes.position.getY(i)));
    return geo;
  };
  for (const g of [...flatSkin(), ...strips.map((q) => loft(q, HL))]) sides.add(mapUv(g, uvR));
  for (const g of [...flatSkin(), ...strips.map((q) => loft(q, HL))]) sides.add(mirrored(g, uvL));

  // the closed outer end wall and the sealed gangway standing a little proud of it (VAN_END)
  const outer = name === 'lhb-eog' ? -1 : 1;
  const E = VAN_END[type];
  const mid = (E.y[0] + E.y[1]) / 2;
  const endQuad = (m, ya, yb, proud) => {
    for (const [half, q0, q1] of [[0, Math.max(ya, mid), yb], [1, ya, Math.min(yb, mid)]]) {
      const quad = new THREE.PlaneGeometry(2 * m, q1 - q0);
      for (let i = 0; i < 4; i++) {
        const [px, py] = endPixel(E, half, quad.attributes.position.getX(i), quad.attributes.position.getY(i) + (q0 + q1) / 2);
        quad.attributes.uv.setXY(i, px / TEX_W, 1 - py / TEX_H);
      }
      sides.add(quad, { rotation: [0, (outer * Math.PI) / 2, 0], position: [outer * (HL + proud), (q0 + q1) / 2, 0] });
    }
  };
  // the whole cross-section, flat, in the wall's plain paint (one texel), so it matches the lettered part
  const outline = [...sec.side, ...sec.roof.slice(1)];
  const shape = new THREE.Shape([...outline, ...outline.slice(0, -1).reverse().map(([z, y]) => [-z, y])].map(([z, y]) => new THREE.Vector2(z, y)));
  const wallGeo = new THREE.ShapeGeometry(shape);
  const [plainX, plainY] = endPixel(E, 1, 0, 1.5);
  for (let i = 0; i < wallGeo.attributes.uv.count; i++) wallGeo.attributes.uv.setXY(i, plainX / TEX_W, 1 - plainY / TEX_H);
  sides.add(wallGeo, { rotation: [0, (outer * Math.PI) / 2, 0], position: [outer * (HL + 0.002), 0, 0] });
  endQuad(E.w / 2, E.y[0], E.y[1], 0.004);
  if (E.panel) endQuad(E.panel.m, E.panel.y[0], E.panel.y[1], E.panel.proud);

  const b = new ModelBuilder();
  // LHB: only the curved edge; the roof itself (ribs, AC units, fans) is the coach model's own (underframeOf).
  // Until 2026-12-22 these vans had a plain roof of their own; the owner asked for the coach's.
  const roof = type === 'lhb' ? [...sec.roof.slice(0, 3), [1.46, 3.92], [1.42, 3.9]] : sec.roof;
  b.add(loft(roof, HL), { color: paint.roof });
  b.add(mirrored(loft(roof, HL)), { color: paint.roof });
  b.box([-HL + 0.02, HL - 0.02], [1.08, 1.12], [-1.5, 1.5], '#2b2d2f'); // underside
  // the inner end wall, and the yellow corner strips at both ends
  for (const e of [1, -1]) {
    if (e !== outer) b.add(new THREE.ShapeGeometry(shape), { color: paint.end, rotation: [0, (e * Math.PI) / 2, 0], position: [e * (HL + 0.002), 0, 0] });
    if (paint.strip && type === 'lhb') for (const z of [-1.52, 1.52]) b.box(e > 0 ? [HL, HL + 0.008] : [-HL - 0.008, -HL], [1.2, 3.62], [z - 0.08, z + 0.08], paint.strip);
  }
  const onEnd = (a, c) => (outer > 0 ? [HL + a, HL + c] : [-HL - c, -HL - a]);
  if (E.panel) {
    b.box(onEnd(0, E.panel.proud - 0.002), E.panel.y, [-E.panel.m, E.panel.m], shade(paint.end, 0.9));
    b.box(onEnd(0, E.panel.proud + 0.02), [E.panel.y[1], E.panel.y[1] + 0.035], [-E.panel.m - 0.02, E.panel.m + 0.02], shade(paint.end, 0.8)); // rain strip over it
    for (const m of [-1.13, 1.12]) { // power sockets with their hanging plugs
      const z = -outer * m;
      b.box(onEnd(0, 0.09), [1.86, 2.06], [z - 0.085, z + 0.085], '#8d9195');
      b.cylinder({ radius: 0.06, length: 0.06, axis: 'x', segments: 14, position: [outer * (HL + 0.11), 1.95, z], color: '#26282a' });
      b.add(new THREE.BoxGeometry(0.06, 0.3, 0.07), { color: '#3a3d40', position: [outer * (HL + 0.06), 1.72, z - outer * 0.09], rotation: [outer * -0.45, 0, 0] });
    }
  }
  if (type === 'icf') for (const y of [2.78, 3.08]) for (const z of [1.02, 1.3]) b.cylinder({ radius: 0.06, length: 0.04, axis: 'x', segments: 12, position: [HL + 0.02, y, -z], color: '#d0662e' }); // lamp brackets on the closed end
  // rain gutter along the cant rail
  const cant = sec.roof[0];
  for (const z of [1, -1]) b.box([-HL, HL], [cant[1] - 0.015, cant[1] + 0.02], z > 0 ? [cant[0] - 0.02, cant[0] + 0.03] : [-cant[0] - 0.03, -cant[0] + 0.02], shade(paint.roof, 0.8));

  for (const z of [1, -1]) {
    // the cut edges around the recesses
    for (const c of cuts) {
      const [xa, xb] = [S - c.s[1], S - c.s[0]];
      const zz = z > 0 ? [W - c.depth - 0.005, W + 0.002] : [-W - 0.002, -W + c.depth + 0.005];
      const col = c.depth > 0.06 ? '#3a3d40' : '#24272a';
      for (const xr of [[xa, xa + 0.018], [xb - 0.018, xb]]) b.box(xr, c.y, zz, col);
      for (const yr of [[c.y[0], c.y[0] + 0.018], [c.y[1] - 0.018, c.y[1]]]) b.box([xa, xb], yr, zz, col);
    }
    const zr = (a, c) => (z > 0 ? [W + a, W + c] : [-W - c, -W - a]);
    const span = ([s0, s1]) => [S - s1, S - s0];
    // engine-room louvres: a frame and slats standing proud of the body
    for (const g of lay.grilles) {
      const [x0, x1] = span(g);
      for (const xr of [[x0 - 0.06, x0], [x1, x1 + 0.06]]) b.box(xr, [1.44, 3.29], zr(0, 0.05), '#74787c');
      for (const yr of [[1.44, 1.5], [3.23, 3.29]]) b.box([x0, x1], yr, zr(0, 0.05), '#74787c');
      for (let y = 1.55; y < 3.2; y += 0.11) b.add(new THREE.BoxGeometry(x1 - x0, 0.02, 0.07), { color: '#84888c', position: [(x0 + x1) / 2, y, z * (W + 0.02)], rotation: [z * 0.6, 0, 0] });
    }
    // luggage shutters: guide rails and ribs
    for (const g of lay.shutters) {
      const [x0, x1] = span(g);
      const top = type === 'icf' ? 3.2 : 3.28;
      for (const xr of [[x0 - 0.07, x0], [x1, x1 + 0.07]]) b.box(xr, [1.14, top + 0.06], zr(0, 0.035), shade(paint.body, 0.72));
      b.box([x0 - 0.07, x1 + 0.07], [top, top + 0.07], zr(0, 0.045), shade(paint.body, 0.72));
      for (let y = 1.3; y < top - 0.05; y += 0.11) b.box([x0 + 0.02, x1 - 0.02], [y, y + 0.035], zr(-0.05, -0.022), shade(paint.art ? '#a9adb0' : inBand(paint, y) ?? paint.body, 0.8)); // ribs
      if (name !== 'lhb-eog') b.box([(x0 + x1) / 2 - 0.035, (x0 + x1) / 2 + 0.035], [1.14, top], zr(-0.05, 0), shade(paint.body, 0.86)); // two leaves
      b.box([(x0 + x1) / 2 - 0.12, (x0 + x1) / 2 + 0.12], [1.62, 1.67], zr(-0.02, 0.02), '#d5d8da'); // handle
    }
    // hinged doors: grab rails, footsteps
    for (const d of lay.doors) {
      const [x0, x1] = span(d.s);
      for (const x of [x0 - 0.12, x1 + 0.12]) {
        b.cylinder({ radius: 0.017, length: 1.5, segments: 6, position: [x, 2.15, z * (W + 0.06)], color: type === 'icf' ? '#e8b400' : '#d9dcde' });
        for (const y of [1.42, 2.88]) b.box([x - 0.015, x + 0.015], [y - 0.015, y + 0.015], zr(0, 0.06), '#b9bdc0');
      }
      for (const x of [x0 + 0.02, x1 - 0.02]) b.box([x - 0.02, x + 0.02], [0.48, 1.12], zr(-0.16, -0.1), '#5d6165');
      for (const y of [0.5, 0.72, 0.94]) b.box([x0, x1], [y - 0.015, y + 0.015], zr(-0.28, -0.06), '#7a7e82');
    }
    // window bars on the open windows
    for (const w of lay.windows) {
      if (w.kind !== 'bars' && w.kind !== 'exit' && !(name === 'lhb-slr' && w.kind === 'louvre')) continue;
      const [x0, x1] = span(w.s);
      for (let k = 1; k <= 4; k++) b.box([x0, x1], [w.y[0] + ((w.y[1] - w.y[0]) * k) / 5 - 0.008, w.y[0] + ((w.y[1] - w.y[0]) * k) / 5 + 0.008], zr(-0.03, -0.012), w.kind === 'exit' ? '#c4262a' : '#b8bcbf');
    }
    // the guard's side lamp, over his door
    if (name === 'lhb-slr') b.box([S - 2.72, S - 2.5], [3.36, 3.58], zr(0, 0.13), '#3c4043'); // above the GUARD lettering
    else if (type === 'lhb') b.box([S - 2.92, S - 2.76], [3.12, 3.34], zr(0, 0.13), '#26282a');
  }

  // ---- roof ventilators (the LHB vans carry the coach model's roof)
  if (type === 'icf') for (let s = 1.7; s < 20.6; s += 2.15) b.cylinder({ radius: 0.16, radiusTop: 0.2, length: 0.14, segments: 10, position: [S - s, 4.1, 0], color: '#8f8c84' });
  return { side: sides.build().body.translate(0, -VAN_DROP, 0), body: b.build().body.translate(0, -VAN_DROP, 0) };
}

/** Everything of lhb-red.glb wholly above this is outer roof; its ceiling and lights end at 3.76 m. */
const LHB_ROOF_Y = 3.82;

/**
 * What a van takes from a loaded coach model: triangles wholly below the floor (running gear), the coupler
 * and gangway at the inner end and, on the LHB, the whole outer roof. `outer` = +1/−1: that end is a plain closed wall, so its gangway goes.
 */
export function underframeOf(geometry, type, outer) {
  const p = geometry.attributes.position;
  const ix = geometry.index;
  const end = SECTION[type].half - 0.01;
  const keep = [];
  const low = (i) => p.getY(i) <= 1.12;
  const beyond = (i) => p.getX(i) * -outer >= end;
  const top = (i) => type === 'lhb' && p.getY(i) >= LHB_ROOF_Y;
  const wall = (i) => Math.abs(p.getX(i)) > 11.7; // the coach's end wall: the van has its own
  for (let t = 0; t < ix.count; t += 3) {
    const a = ix.getX(t);
    const b = ix.getX(t + 1);
    const c = ix.getX(t + 2);
    if ((low(a) && low(b) && low(c)) || (top(a) && top(b) && top(c) && !(wall(a) && wall(b) && wall(c))) || (beyond(a) && beyond(b) && beyond(c))) keep.push(a, b, c);
  }
  if (!keep.length) return null;
  // compact: only the vertices still in use
  const map = new Map();
  const index = keep.map((i) => {
    if (!map.has(i)) map.set(i, map.size);
    return map.get(i);
  });
  const out = new THREE.BufferGeometry();
  for (const attr of ['position', 'normal', 'uv']) {
    const src = geometry.attributes[attr];
    const n = src.itemSize;
    const arr = new Float32Array(map.size * n);
    for (const [from, to] of map) for (let k = 0; k < n; k++) arr[to * n + k] = src.getComponent(from, k);
    out.setAttribute(attr, new THREE.BufferAttribute(arr, n));
  }
  out.setIndex(index);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/**
 * Lettering for a van whose whole body is a model (COACH_MODELS `vanBody`: the blue ICF SLR and the LHB vans): a clear canvas with the
 * side lettering and the closed end's X and tables, on thin quads just off the model's sides and end wall. 1 draw call.
 */
const LETTER_Y = { icf: [2.88, 3.44], lhb: [1.22, 3.56] }; // the strip of the side that carries lettering
export function buildVanDecals({ type, layout: name, paint }) {
  const [LOW, HIGH] = LETTER_Y[type];
  const side = type === 'icf' ? ICF_SIDE : LHB_SIDE;
  const ky = ROW_H / (side.top - side.bottom);
  const strip = Math.ceil((HIGH - LOW) * ky);
  const endTop = strip * 2 + 4;
  const c = document.createElement('canvas');
  c.width = TEX_W;
  c.height = endTop + (TEX_H - ROW_H * 2);
  const g = c.getContext('2d');
  const none = document.createElement('canvas').getContext('2d'); // no glow mask here
  for (const row of [0, 1]) {
    g.save();
    g.beginPath();
    g.rect(0, row * strip, TEX_W, strip);
    g.clip();
    g.translate(0, row * strip - (side.top - HIGH) * ky);
    paintSide(g, none, side, VAN_LAYOUT[name], name, paint, row === 0, true);
    g.restore();
  }
  const dy = endTop - ROW_H * 2;
  for (const half of [0, 1]) paintEnd(g, none, name, type, paint, half, { clear: true, dy });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const b = new ModelBuilder();
  const HL = SECTION[type].half;
  const W = 1.627; // just off the model's side (1.622)
  const put = (geo, uvs, at) => {
    uvs.forEach(([px, py], i) => geo.attributes.uv.setXY(i, px / c.width, 1 - py / c.height));
    b.add(geo, at);
  };
  const h = HIGH - LOW;
  const y = (LOW + HIGH) / 2;
  // PlaneGeometry's corners: top left, top right, bottom left, bottom right
  for (const row of [0, 1]) {
    const [t, u] = [row * strip, (row + 1) * strip];
    put(new THREE.PlaneGeometry(2 * HL, h), [[0, t], [TEX_W, t], [0, u], [TEX_W, u]], { position: [0, y, row ? -W : W], rotation: [0, row ? Math.PI : 0, 0] });
  }
  const E = VAN_END[type];
  const outer = name === 'lhb-eog' ? -1 : 1; // which end is the closed one
  const mid = (E.y[0] + E.y[1]) / 2;
  for (const [half, q0, q1] of [[0, mid, E.y[1]], [1, E.y[0], mid]]) {
    const at = (m, yy) => {
      const [px, py] = endPixel(E, half, m, yy);
      return [px, py + dy];
    };
    // the wall, and (LHB) the sealed gangway standing proud of it
    for (const [m, ya, yb, proud] of [[E.w / 2, q0, q1, 0], ...(E.panel ? [[E.panel.m, Math.max(q0, E.panel.y[0]), Math.min(q1, E.panel.y[1]), E.panel.proud]] : [])]) {
      put(new THREE.PlaneGeometry(2 * m, yb - ya), [at(-m, yb), at(m, yb), at(-m, ya), at(m, ya)], { position: [outer * (HL + proud + 0.006), (ya + yb) / 2, 0], rotation: [0, (outer * Math.PI) / 2, 0] });
    }
  }
  const material = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.55, metalness: 0, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0 });
  material.name = 'VanLettering';
  return { geometry: b.build().body.translate(0, -VAN_DROP, 0), material };
}
