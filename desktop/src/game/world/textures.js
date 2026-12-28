// Procedural textures drawn on a 2D <canvas> — original artwork, no downloads.
import * as THREE from 'three';
import { seededRandom } from './geometry.js';
import { BALLAST_TILE_M } from './trackGen.js';

function canvasTexture(canvas, { repeat = 1, srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 16; // capped per preset by GameCanvas AnisotropyCap (maxAnisotropy)
  return tex;
}

/**
 * Half-resolution black canvas that shares the full-size canvas' coordinates
 * (via a 0.5 scale), used for emissive "lights on" masks such as lit coach
 * windows at night.
 */
function makeGlowCanvas(W, H) {
  const c = document.createElement('canvas');
  c.width = W / 2;
  c.height = H / 2;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.setTransform(0.5, 0, 0, 0.5, 0, 0);
  return { c, g };
}
function glowTexture(c) {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Speckled noise: used for ground and ballast so flat colours look less plastic. */
export function makeNoiseTexture({ size = 256, base = '#888', speckles = [], density = 0.5, seed = 1 } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  const rand = seededRandom(seed);
  const n = size * size * density * 0.1;
  for (let i = 0; i < n; i++) {
    g.fillStyle = speckles[Math.floor(rand() * speckles.length)];
    const r = 1 + rand() * 2.5;
    g.fillRect(rand() * size, rand() * size, r, r);
  }
  return canvasTexture(c);
}

// macOS fonts first, then Windows (Nirmala UI / Mangal), then Linux/Android (Noto)
export const DEVANAGARI = "'Kohinoor Devanagari','Devanagari Sangam MN','Nirmala UI','Mangal','Noto Sans Devanagari',sans-serif";

/**
 * Yellow station name board in the familiar Indian style (Hindi + English).
 * Generic style only — no official logos.
 */
export const REGIONAL_FONTS = {
  beng: "'Kohinoor Bangla', 'Bangla MN', 'Bangla Sangam MN', 'Nirmala UI', 'Vrinda', 'Noto Sans Bengali', sans-serif",
  taml: "'Tamil MN', 'Tamil Sangam MN', 'Nirmala UI', 'Latha', 'Noto Sans Tamil', sans-serif",
  deva: null, // Marathi/Konkani use Devanagari
  // Bharat Network (N5): system fonts on macOS / Windows, Noto where installed — nothing downloaded
  telu: "'Telugu Sangam MN', 'Telugu MN', 'Kohinoor Telugu', 'Nirmala UI', 'Gautami', 'Noto Sans Telugu', sans-serif",
  orya: "'Oriya Sangam MN', 'Oriya MN', 'Nirmala UI', 'Kalinga', 'Noto Sans Oriya', sans-serif",
  knda: "'Kannada Sangam MN', 'Kannada MN', 'Nirmala UI', 'Tunga', 'Noto Sans Kannada', sans-serif",
  gujr: "'Gujarati Sangam MN', 'Gujarati MT', 'Nirmala UI', 'Shruti', 'Noto Sans Gujarati', sans-serif",
};

/**
 * Yellow Indian Railways station name board. With a regional name the board
 * has three lines, as on the real thing: regional language, Hindi, English.
 * Returns the texture; `tex.userData.aspect` is width / height.
 */
export function makeStationBoardTexture(hindi, english, regional = null, script = 'deva', msl = null) {
  const tex = canvasTexture(drawStationBoard(hindi, english, regional, script, msl));
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.userData.aspect = tex.image.width / tex.image.height;
  return tex;
}

/** The yellow station name board drawn on a canvas (1024 px wide): regional / Hindi / English, optional MSL strip. */
export function drawStationBoard(hindi, english, regional = null, script = 'deva', msl = null) {
  const three = !!regional && regional !== hindi;
  // Bharat Network hubs: a strip with the height above mean sea level, as on IR boards
  // (IRFCA FAQ misc.; the exact wording here is a game assumption)
  const mslStrip = Number.isFinite(msl) ? 84 : 0;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = (three ? 440 : 320) + mslStrip;
  const g = c.getContext('2d');
  g.fillStyle = '#f5c518';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#111';
  g.lineWidth = 14;
  g.strokeRect(10, 10, c.width - 20, c.height - 20);
  g.fillStyle = '#111';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fit = (text, font, size, y) => {
    let px = size;
    g.font = `bold ${px}px ${font}`;
    while (g.measureText(text).width > c.width - 80 && px > 40) {
      px -= 4;
      g.font = `bold ${px}px ${font}`;
    }
    g.fillText(text, c.width / 2, y);
  };
  if (three) {
    fit(regional, REGIONAL_FONTS[script] ?? DEVANAGARI, 96, 95);
    fit(hindi, DEVANAGARI, 92, 220);
    fit(english.toUpperCase(), 'Helvetica, Arial, sans-serif', 88, 345);
  } else {
    fit(hindi, DEVANAGARI, 100, 105);
    fit(english.toUpperCase(), 'Helvetica, Arial, sans-serif', 96, 225);
  }
  if (mslStrip) {
    const y0 = c.height - mslStrip - 14;
    g.fillRect(24, y0, c.width - 48, 6);
    const m = String(Math.round(msl * 100) / 100);
    fit(`समुद्र तल से ऊँचाई ${m} मी.  ·  MSL ${m} M`, DEVANAGARI, 46, y0 + 6 + (mslStrip - 6) / 2);
  }
  return c;
}

/** Simple text plate (e.g. the "STOP" board for the locomotive). */
export function makePlateTexture(text, { bg = '#fff', fg = '#111', width = 256, height = 256, font = 'bold 120px Helvetica, Arial, sans-serif' } = {}) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, width, height);
  g.strokeStyle = fg;
  g.lineWidth = 12;
  g.strokeRect(6, 6, width - 12, height - 12);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = font;
  g.fillText(text, width / 2, height / 2 + 6);
  const tex = canvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Coach side: window band with dark glazing, drawn once and tiled along the body. */
export function makeWindowStripTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#e8dcc0';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#1f2a33';
  g.beginPath();
  g.roundRect(28, 10, 200, 44, 8);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillRect(36, 14, 70, 10);
  return canvasTexture(c);
}

/**
 * Ballast: dense grey-brown stones with darker oily centre strip (from trains).
 * sleepers: paint the sleeper pattern too (plan 1B). The texture spans BALLAST_TILE_M
 * along the line (u = s / uvScale in buildRibbonGeometry), so three sleepers at
 * 0.7 m spacing fit one tile exactly and the pattern repeats without a seam.
 * bump: grey-scale stones for a bumpMap (pbr presets only).
 */
export { BALLAST_TILE_M };
export function makeBallastTexture({ sleepers = false, bump = false } = {}) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = bump ? '#808080' : '#6f6860';
  g.fillRect(0, 0, size, size);
  const rand = seededRandom(5);
  const tones = bump
    ? ['#5a5a5a', '#a8a8a8', '#b8b8b8', '#4a4a4a', '#c8c8c8', '#707070']
    : ['#5a544d', '#857d73', '#9a9288', '#4c4742', '#7a7168', '#a69f95', '#635b52'];
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = tones[Math.floor(rand() * tones.length)];
    const x = rand() * size;
    const y = rand() * size;
    const r = 1.2 + rand() * 2.8;
    g.beginPath();
    g.ellipse(x, y, r, r * (0.6 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  if (bump) return canvasTexture(c, { srgb: false });
  if (sleepers) {
    // sleepers 0.26 m wide (along the line) at tile x = 0, 1/3, 2/3; 2.75 m long across the
    // 3.7 m top. The band is painted over the whole profile height: the same texture covers
    // the shoulders too, so it reads as sleeper ends running out to the edge.
    const w = (0.26 / BALLAST_TILE_M) * size;
    g.fillStyle = '#a29d93';
    for (let k = 0; k < 3; k++) {
      const x = (k / 3) * size;
      for (const dx of [-size, 0, size]) g.fillRect(x - w / 2 + dx, size * 0.1, w, size * 0.8);
    }
  }
  // V coordinate runs across the ballast profile edge; darken the middle (rust/oil stain)
  const grad = g.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(60,40,25,0.0)');
  grad.addColorStop(0.5, 'rgba(70,45,25,0.18)');
  grad.addColorStop(1, 'rgba(60,40,25,0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return canvasTexture(c);
}

/**
 * Rich-scenery ballast (T1, plan WORLD_AND_FLEET_PLAN.md): angular crushed
 * granite with dark gaps, lit from the upper left, plus a matching height
 * canvas used as a bump map so the stones read as 3D. Indian Railways track
 * ballast is crushed hard stone graded 25–65 mm (RDSO IRS-GE-1); one
 * tile here is 3 m along the track (uvScale 3) over 512 px, so a stone is
 * ~4–10 cm across. No stain band: the rich ballast gets its dirt from vertex
 * colours (TrackRoute.jsx), so the shoulders stay clean grey.
 * @returns {{ map: THREE.Texture, bump: THREE.Texture }}
 */
export function makeRichBallastTexture({ sleepers = false } = {}) {
  const size = 512;
  const col = document.createElement('canvas');
  const hgt = document.createElement('canvas');
  col.width = col.height = hgt.width = hgt.height = size;
  const g = col.getContext('2d');
  const h = hgt.getContext('2d');
  g.fillStyle = '#3a3632'; // the dark gaps between stones
  g.fillRect(0, 0, size, size);
  h.fillStyle = '#000';
  h.fillRect(0, 0, size, size);
  const rand = seededRandom(17);
  // granite greys, a few bluish basalt and brownish weathered stones
  const tones = [
    [128, 124, 118], [112, 108, 103], [142, 138, 131], [98, 95, 92],
    [120, 118, 116], [104, 106, 110], [135, 126, 114], [88, 85, 82], [150, 146, 139],
  ];
  const stone = (cx, cy, r) => {
    const n = 5 + Math.floor(rand() * 3);
    const rot = rand() * Math.PI * 2;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.6;
      const rr = r * (0.7 + rand() * 0.45);
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * (0.75 + rand() * 0.3)]);
    }
    const path = (ctx, k = 1) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => {
        const px = cx + (x - cx) * k;
        const py = cy + (y - cy) * k;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      });
      ctx.closePath();
    };
    const [r0, g0, b0] = tones[Math.floor(rand() * tones.length)];
    const v = 0.85 + rand() * 0.3;
    const c = (m) => `rgb(${Math.min(255, r0 * v * m) | 0},${Math.min(255, g0 * v * m) | 0},${Math.min(255, b0 * v * m) | 0})`;
    // body, a lit face toward the upper left, a darker rim
    g.fillStyle = c(0.78);
    path(g);
    g.fill();
    g.fillStyle = c(1.0);
    g.save();
    g.translate(-r * 0.12, -r * 0.12);
    path(g, 0.78);
    g.fill();
    g.restore();
    g.fillStyle = c(1.18);
    g.save();
    g.translate(-r * 0.25, -r * 0.25);
    path(g, 0.4);
    g.fill();
    g.restore();
    // height: rim low, centre high
    h.fillStyle = 'rgb(90,90,90)';
    path(h);
    h.fill();
    h.fillStyle = 'rgb(170,170,170)';
    path(h, 0.7);
    h.fill();
    h.fillStyle = 'rgb(235,235,235)';
    path(h, 0.35);
    h.fill();
  };
  // draw each stone and its wrapped copies so the tile repeats without seams
  const wrapped = (cx, cy, r) => {
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        if (cx + dx + r * 1.3 < 0 || cx + dx - r * 1.3 > size || cy + dy + r * 1.3 < 0 || cy + dy - r * 1.3 > size) continue;
        stone(cx + dx, cy + dy, r);
      }
    }
  };
  // larger stones first, smaller ones fill the gaps
  for (let i = 0; i < 1700; i++) wrapped(rand() * size, rand() * size, 6 + rand() * 6);
  for (let i = 0; i < 1400; i++) wrapped(rand() * size, rand() * size, 3 + rand() * 3);
  // fine dust in the gaps
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(${90 + rand() * 40},${80 + rand() * 30},${65 + rand() * 25},${0.25 + rand() * 0.3})`;
    g.fillRect(rand() * size, rand() * size, 1 + rand() * 1.5, 1 + rand() * 1.5);
  }
  if (sleepers) {
    // Far away the sleeper boxes are not drawn, so they are painted in: two copies of the tile, the
    // lower one (v 0 … 0.5, the track bed) with sleeper bands, the upper one (shoulders) plain stone.
    // trackGen.js maps each part of the ballast profile to its half. Bands as in makeBallastTexture.
    const two = (src) => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size * 2;
      const x = c.getContext('2d');
      x.drawImage(src, 0, 0);
      x.drawImage(src, 0, size);
      return [c, x];
    };
    const [c2, x2] = two(col);
    const [h2] = two(hgt);
    const w = (0.26 / BALLAST_TILE_M) * size;
    x2.fillStyle = '#d6d0c5';
    for (let k = 0; k < 3; k++) for (const dx of [-size, 0, size]) x2.fillRect((k / 3) * size - w / 2 + dx, size, w, size);
    return { map: canvasTexture(c2), bump: canvasTexture(h2, { srgb: false }) };
  }
  return { map: canvasTexture(col), bump: canvasTexture(hgt, { srgb: false }) };
}

/**
 * Building facade: rows of windows with sunshades and floor bands, on a white
 * base so per-instance colours can tint the plaster (pink, yellow, blue…).
 * One tile = one floor (3 m) × one bay (4 m).
 */
export function makeFacadeTexture() {
  const w = 128;
  const h = 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#f2efe8';
  g.fillRect(0, 0, w, h);
  const rand = seededRandom(9);
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(80,70,60,${rand() * 0.08})`;
    g.fillRect(rand() * w, rand() * h, 2 + rand() * 6, 2 + rand() * 6);
  }
  g.fillStyle = '#d8d2c6';
  g.fillRect(0, h - 8, w, 8); // floor band
  g.fillStyle = '#2b3036';
  g.fillRect(36, 24, 56, 40); // window
  g.fillStyle = '#5d6a73';
  g.fillRect(40, 28, 22, 32);
  g.fillStyle = '#bdb6a8';
  g.fillRect(30, 16, 68, 7); // chajja (sunshade)
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(30, 23, 68, 3);
  return canvasTexture(c);
}

/**
 * Emissive twin of makeFacadeTexture(): only the window glows (warm tube
 * light), everything else black. Same tile layout, so the same UVs work.
 */
export function makeFacadeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 128, 96);
  g.fillStyle = '#ffd99a';
  g.fillRect(36, 24, 56, 40);
  g.fillStyle = '#c9a777'; // a curtain on one half
  g.fillRect(40, 28, 22, 32);
  return canvasTexture(c);
}

/**
 * LHB coach side, drawn in real metres from reference photos of LHB AC 3-tier
 * coaches: red upper body, grey lower band from the body bottom (1.05 m above
 * rail) to 1.79 m, eight rounded windows (1.36 × 0.86 m, one per bay, 2.16 m
 * pitch), doors and toilet windows at both ends, yellow destination boards.
 * Texture spans the whole side: 23.54 m long × 2.6 m (1.05 → 3.65 m above rail).
 */
export const LHB_SIDE = { length: 23.54, bottom: 1.05, top: 3.65 };

export function makeLhbSideTexture({ primary, secondary = '#b9bdc1', label = 'AC 3 TIER', hindi = 'वातानुकूलित 3-टियर', route = ['NEW DELHI', 'GHAZIABAD'], routeHi = 'नई दिल्ली ⇄ गाज़ियाबाद', width = 4096, stripes = [] }) {
  // width = QUALITY_PRESETS.coachCanvas (4096 on High/Ultra, 2048 Ultra Low, 1024 Low/Medium); height = width / 8
  const W = width;
  const H = width / 8;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const L = LHB_SIDE.length;
  const sx = W / L;
  const sy = H / (LHB_SIDE.top - LHB_SIDE.bottom);
  const glow = makeGlowCanvas(W, H);
  // helpers in metres: x from the coach's left end (as seen from outside), y above rail
  const X = (m) => m * sx;
  const Y = (m) => (LHB_SIDE.top - m) * sy;
  const rect = (x0, y0, x1, y1) => [X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1)];
  const rrect = (x0, y0, x1, y1, r) => {
    g.beginPath();
    g.roundRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), [r * sx]);
  };

  // livery
  g.fillStyle = primary;
  g.fillRect(...rect(0, 1.79, L, 3.65));
  g.fillStyle = secondary;
  g.fillRect(...rect(0, 1.05, L, 1.79));
  // optional extra bands [y0, y1, colour] in metres above rail (Vande Bharat stand-in)
  for (const [y0, y1, col] of stripes) {
    g.fillStyle = col;
    g.fillRect(...rect(0, y0, L, y1));
  }
  // soft shading: lighter near the top (sun), grime towards the bottom
  let grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(255,255,255,0.10)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0)');
  grad.addColorStop(0.8, 'rgba(0,0,0,0.04)');
  grad.addColorStop(1, 'rgba(40,30,20,0.22)');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  // panel seams along the body
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(...rect(0, 1.785, L, 1.80));
  g.fillRect(...rect(0, 3.6, L, 3.615));
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillRect(...rect(0, 3.62, L, 3.65));

  const drawWindow = (x0, x1, y0, y1, r, frosted = false) => {
    g.fillStyle = '#0d0f11';
    rrect(x0 - 0.05, y0 - 0.05, x1 + 0.05, y1 + 0.05, r + 0.04);
    g.fill(); // black rubber frame
    g.fillStyle = '#9aa1a6';
    rrect(x0 - 0.012, y0 - 0.012, x1 + 0.012, y1 + 0.012, r + 0.01);
    g.fill(); // thin grey seal
    // lights-on mask: LED-lit saloon behind the glass, dimmer frosted toilets
    glow.g.fillStyle = frosted ? '#6b6352' : '#fff0cf';
    glow.g.beginPath();
    glow.g.roundRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), [r * sx]);
    glow.g.fill();
    if (frosted) {
      g.fillStyle = '#d7dcdf';
      rrect(x0, y0, x1, y1, r);
      g.fill();
      return;
    }
    const gg = g.createLinearGradient(X(x0), Y(y1), X(x1), Y(y0));
    gg.addColorStop(0, '#46606f');
    gg.addColorStop(0.5, '#22323c');
    gg.addColorStop(1, '#151e25');
    g.fillStyle = gg;
    rrect(x0, y0, x1, y1, r);
    g.fill();
    // curtains / berth hint and a sky reflection streak
    g.save();
    rrect(x0, y0, x1, y1, r);
    g.clip();
    g.fillStyle = 'rgba(120,150,170,0.25)';
    g.fillRect(...rect(x0, y1 - 0.18, x1, y1));
    g.fillStyle = 'rgba(255,255,255,0.13)';
    g.beginPath();
    g.moveTo(X(x0 + 0.15), Y(y1));
    g.lineTo(X(x0 + 0.5), Y(y1));
    g.lineTo(X(x0 + 0.2), Y(y0));
    g.lineTo(X(x0 - 0.15), Y(y0));
    g.fill();
    g.restore();
  };

  // eight passenger windows, one per bay, between the toilets at each end
  const pitch = 2.16;
  const first = L / 2 - pitch * 3.5;
  for (let i = 0; i < 8; i++) {
    const cx = first + pitch * i;
    drawWindow(cx - 0.68, cx + 0.68, 2.08, 2.94, 0.13);
  }
  // doors near both ends (hinged doors with a small window), toilet windows inboard
  for (const end of [0, 1]) {
    const d0 = end === 0 ? 0.85 : L - 1.75;
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 3;
    g.strokeRect(...rect(d0, 1.08, d0 + 0.9, 3.35));
    drawWindow(d0 + 0.25, d0 + 0.65, 2.45, 3.05, 0.05);
    g.fillStyle = '#d9d9d9';
    g.fillRect(...rect(d0 + 0.78, 1.6, d0 + 0.81, 2.3)); // handle
    const t0 = end === 0 ? 2.05 : L - 2.65;
    drawWindow(t0, t0 + 0.6, 2.5, 2.95, 0.06, true);
  }
  // yellow destination boards above the windows
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [i, cx] of [L / 2 - 6.3, L / 2, L / 2 + 6.3].entries()) {
    g.fillStyle = '#2b2b2b';
    g.fillRect(...rect(cx - 1.32, 3.17, cx + 1.32, 3.43));
    g.fillStyle = '#f3c623';
    g.fillRect(...rect(cx - 1.28, 3.2, cx + 1.28, 3.4));
    g.fillStyle = '#121212';
    g.font = `bold ${Math.round(0.13 * sy)}px Helvetica, Arial, sans-serif`;
    const text = i === 0 ? routeHi : `${route[0]}  ⇄  ${route[1]}`;
    if (route[0].length + route[1].length > 22) g.font = `bold ${Math.round(0.105 * sy)}px Helvetica, Arial, sans-serif`;
    if (i === 0) g.font = `bold ${Math.round(0.14 * sy)}px 'Kohinoor Devanagari','Devanagari Sangam MN','Nirmala UI','Mangal','Noto Sans Devanagari',sans-serif`;
    g.fillText(text, X(cx), Y(3.3));
  }
  // class lettering (Hindi at one end, English at the other) and coach plate
  g.fillStyle = 'rgba(30,40,90,0.9)';
  g.textAlign = 'left';
  g.font = `bold ${Math.round(0.2 * sy)}px 'Kohinoor Devanagari','Devanagari Sangam MN','Nirmala UI','Mangal','Noto Sans Devanagari',sans-serif`;
  g.fillText(hindi, X(2.0), Y(3.3));
  g.textAlign = 'right';
  g.font = `bold ${Math.round(0.17 * sy)}px Helvetica, Arial, sans-serif`;
  g.fillText(label, X(L - 2.0), Y(3.3));
  g.fillStyle = '#f2f2f2';
  g.fillRect(...rect(L / 2 - 0.08, 2.75, L / 2 + 0.08, 3.02)); // coach number plate between the middle windows
  g.fillStyle = '#b3141a';
  g.textAlign = 'center';
  g.font = `bold ${Math.round(0.14 * sy)}px Helvetica, Arial, sans-serif`;
  g.fillText('B', X(L / 2), Y(2.885));

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.userData.glow = glowTexture(glow.c);
  return tex;
}

/**
 * Classic ICF coach side (current blue livery), from reference photos of ICF
 * sleeper coaches: dark-blue body, pale-blue window band, ~20 small windows with
 * aluminium louvre shutters (some open, showing the window bars), doors with
 * yellow grab rails at both ends, yellow end stripes, "SLEEPER / शयनयान".
 * Spans 21.337 m × 2.52 m (1.10 → 3.62 m above rail).
 */
export const ICF_SIDE = { length: 21.337, bottom: 1.1, top: 3.62 };

/** ICF sleeper coach side (the SLR vans are drawn in models/vans.js). */
export function makeIcfSideTexture({ primary = '#24448f', band = '#a9d3e0', codes = 'GZB ⇄ NDLS', width = 4096 } = {}) {
  // width = QUALITY_PRESETS.coachCanvas (see makeLhbSideTexture); height = width / 8
  const W = width;
  const H = width / 8;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const L = ICF_SIDE.length;
  const sx = W / L;
  const sy = H / (ICF_SIDE.top - ICF_SIDE.bottom);
  const glow = makeGlowCanvas(W, H);
  const X = (m) => m * sx;
  const Y = (m) => (ICF_SIDE.top - m) * sy;
  const rect = (x0, y0, x1, y1) => [X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1)];
  const rrect = (x0, y0, x1, y1, r) => {
    g.beginPath();
    g.roundRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), [r * sx]);
  };
  const DEV = "'Kohinoor Devanagari','Devanagari Sangam MN','Nirmala UI','Mangal','Noto Sans Devanagari',sans-serif";

  g.fillStyle = primary;
  g.fillRect(0, 0, W, H);
  g.fillStyle = band;
  g.fillRect(...rect(0, 2.05, L, 2.75));
  // weathering: vertical rain streaks, dirt at the bottom, sun-faded top
  const rand = seededRandom(31);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${rand() < 0.5 ? '255,255,255' : '20,20,30'},${0.02 + rand() * 0.05})`;
    const x = rand() * L;
    g.fillRect(...rect(x, 1.1 + rand() * 1.2, x + 0.02 + rand() * 0.06, 2.0 + rand() * 1.6));
  }
  let grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(255,255,255,0.10)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0)');
  grad.addColorStop(0.85, 'rgba(40,30,20,0.10)');
  grad.addColorStop(1, 'rgba(40,30,20,0.35)');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  // panel seams
  g.fillStyle = 'rgba(0,0,0,0.18)';
  for (let x = 1.4; x < L - 1; x += 2.6) g.fillRect(...rect(x, 1.1, x + 0.012, 3.62));

  const louvre = (x0, x1, y0, y1, open) => {
    // lights-on mask: warm tube light through open windows, slivers through shutters
    glow.g.fillStyle = open ? '#ffe2a8' : '#3b3326';
    glow.g.fillRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1));
    g.fillStyle = '#26292c';
    rrect(x0 - 0.03, y0 - 0.03, x1 + 0.03, y1 + 0.03, 0.09);
    g.fill();
    if (open) {
      g.fillStyle = '#121619';
      rrect(x0, y0, x1, y1, 0.07);
      g.fill();
      g.fillStyle = 'rgba(80,110,130,0.35)';
      g.fillRect(...rect(x0, y1 - 0.12, x1, y1));
      g.fillStyle = '#b8bcbf'; // window bars
      for (let k = 1; k <= 4; k++) {
        const y = y0 + ((y1 - y0) * k) / 5;
        g.fillRect(...rect(x0 + 0.01, y - 0.008, x1 - 0.01, y + 0.008));
      }
      return;
    }
    g.fillStyle = '#c4c9cc'; // aluminium louvre shutter
    rrect(x0, y0, x1, y1, 0.07);
    g.fill();
    g.fillStyle = 'rgba(60,66,72,0.75)';
    const n = 7;
    for (let k = 1; k < n; k++) {
      const y = y0 + ((y1 - y0) * k) / n;
      g.fillRect(...rect(x0 + 0.04, y - 0.012, x1 - 0.04, y + 0.004));
    }
    g.fillStyle = 'rgba(60,66,72,0.6)';
    g.fillRect(...rect((x0 + x1) / 2 - 0.006, y0 + 0.02, (x0 + x1) / 2 + 0.006, y1 - 0.02));
  };

  // passenger windows between the doors (some shutters raised)
  const pitch = 0.9;
  const n = 19;
  const first = L / 2 - (pitch * (n - 1)) / 2;
  for (let i = 0; i < n; i++) {
    const cx = first + pitch * i;
    louvre(cx - 0.31, cx + 0.31, 2.13, 2.67, rand() < 0.3);
  }
  // doors with yellow grab rails, toilet windows, yellow end stripes
  for (const end of [0, 1]) {
    const d0 = end === 0 ? 0.45 : L - 1.2;
    g.strokeStyle = 'rgba(0,0,0,0.6)';
    g.lineWidth = 4;
    g.strokeRect(...rect(d0, 1.12, d0 + 0.75, 3.3));
    louvre(d0 + 0.18, d0 + 0.57, 2.25, 2.72, false);
    g.fillStyle = '#e8b400';
    g.fillRect(...rect(d0 - 0.09, 1.35, d0 - 0.05, 3.05));
    g.fillRect(...rect(d0 + 0.8, 1.35, d0 + 0.84, 3.05));
    const ex = end === 0 ? 0 : L - 0.07;
    g.fillStyle = '#e8b400';
    g.fillRect(...rect(ex, 1.1, ex + 0.07, 3.62));
  }
  // lettering: class name in Hindi and English, emergency window, number boards
  g.fillStyle = 'rgba(225,240,245,0.92)';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.font = `bold ${Math.round(0.2 * sy)}px ${DEV}`;
  g.fillText('शयनयान', X(1.55), Y(3.38));
  g.font = `bold ${Math.round(0.22 * sy)}px Helvetica, Arial, sans-serif`;
  g.fillText('SLEEPER', X(1.55), Y(3.03));
  g.textAlign = 'right';
  g.fillText('SL', X(L - 1.5), Y(3.2));
  g.fillStyle = '#d21e1e';
  g.textAlign = 'center';
  g.font = `bold ${Math.round(0.07 * sy)}px Helvetica, Arial, sans-serif`;
  g.fillText('EMERGENCY WINDOW', X(first + pitch * 5), Y(1.95));
  for (const cx of [L / 2 - 2.6, L / 2 + 2.6]) {
    g.fillStyle = '#2a2a2a';
    g.fillRect(...rect(cx - 0.62, 3.2, cx + 0.62, 3.42));
    g.fillStyle = '#f3c623';
    g.fillRect(...rect(cx - 0.59, 3.22, cx + 0.59, 3.4));
    g.fillStyle = '#111';
    g.font = `bold ${Math.round(0.11 * sy)}px Helvetica, Arial, sans-serif`;
    g.fillText(codes, X(cx), Y(3.31));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.userData.glow = glowTexture(glow.c);
  return tex;
}

// ---------------------------------------------------------------------------
// Cached procedural bumpMap / roughnessMap generators (quality.pbr presets).
// All data maps use linear colour space (srgb: false), RepeatWrapping, and
// anisotropy = 16 (capped per preset by GameCanvas AnisotropyCap).
// ---------------------------------------------------------------------------
const pbrCache = new Map();

function cachedPbr(key, buildFn) {
  let entry = pbrCache.get(key);
  if (!entry) {
    entry = buildFn();
    pbrCache.set(key, entry);
  }
  return entry;
}

function makeDataMap(size, baseGray, drawFn, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = baseGray;
  g.fillRect(0, 0, size, size);
  drawFn(g, size);
  return canvasTexture(c, { repeat, srgb: false });
}

function drawSpecklesWrapped(g, size, rand, count, colors, minR, maxR, ellipseRatio = 0.7) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[Math.floor(rand() * colors.length)];
    const x = rand() * size;
    const y = rand() * size;
    const rx = minR + rand() * (maxR - minR);
    const ry = rx * (ellipseRatio + rand() * (1 - ellipseRatio));
    const a = rand() * Math.PI;
    for (const dx of x < rx + 2 ? [0, size] : x > size - rx - 2 ? [-size, 0] : [0]) {
      for (const dy of y < ry + 2 ? [0, size] : y > size - ry - 2 ? [-size, 0] : [0]) {
        g.beginPath();
        g.ellipse(x + dx, y + dy, rx, ry, a, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
}

/** Cached procedural bumpMap + roughnessMap for terrain soil & rock grain. */
export function makeTerrainPbrMaps() {
  return cachedPbr('terrain', () => {
    const bumpMap = makeDataMap(256, '#808080', (g, size) => {
      const rand = seededRandom(101);
      // subtle macro earth mounds + contact crevice darkening (zero extra texture fetch)
      drawSpecklesWrapped(g, size, rand, 48, ['#5a5a5a', '#9c9c9c', '#6a6a6a', '#909090'], 16, 36, 0.35);
      drawSpecklesWrapped(g, size, rand, 180, ['#686868', '#989898', '#747474', '#8e8e8e'], 5, 16, 0.55);
      drawSpecklesWrapped(g, size, rand, 2800, ['#4d4d4d', '#b4b4b4', '#626262', '#9f9f9f', '#c2c2c2'], 1, 3.2, 0.65);
    });
    const roughnessMap = makeDataMap(256, '#dedede', (g, size) => {
      const rand = seededRandom(102);
      // subtle monsoon streak variation + dry soil contrast
      drawSpecklesWrapped(g, size, rand, 64, ['#bababa', '#e6e6e6', '#c8c8c8', '#f2f2f2'], 12, 28, 0.42);
      drawSpecklesWrapped(g, size, rand, 240, ['#c6c6c6', '#efefef', '#d2d2d2', '#f7f7f7'], 6, 18, 0.6);
      drawSpecklesWrapped(g, size, rand, 1400, ['#bdbdbd', '#f5f5f5', '#d5d5d5'], 1.2, 3.5, 0.7);
    });
    return { bumpMap, roughnessMap };
  });
}

/** Cached procedural bumpMap + roughnessMap for station paving & concrete platforms. */
export function makePavingPbrMaps() {
  return cachedPbr('paving', () => {
    const bumpMap = makeDataMap(256, '#888888', (g, size) => {
      const rand = seededRandom(201);
      const step = 64;
      for (let ty = 0; ty < size; ty += step) {
        const off = ((ty / step) % 2) * (step / 2);
        for (let tx = -step; tx < size + step; tx += step) {
          const v = Math.round(124 + rand() * 24);
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.fillRect(tx + off + 2, ty + 2, step - 4, step - 4);
        }
      }
      g.fillStyle = '#4c4c4c';
      for (let y = 0; y < size; y += step) g.fillRect(0, y, size, 2);
      for (let ty = 0; ty < size; ty += step) {
        const off = ((ty / step) % 2) * (step / 2);
        for (let tx = 0; tx < size; tx += step) g.fillRect((tx + off) % size, ty, 2, step);
      }
      drawSpecklesWrapped(g, size, rand, 2400, ['#666666', '#aaaaaa', '#787878', '#9c9c9c'], 0.8, 2.2, 0.7);
    });
    const roughnessMap = makeDataMap(256, '#d6d6d6', (g, size) => {
      const rand = seededRandom(202);
      drawSpecklesWrapped(g, size, rand, 180, ['#bebebe', '#eaeaea', '#cbcbcb', '#f2f2f2'], 6, 16, 0.6);
      drawSpecklesWrapped(g, size, rand, 1200, ['#b6b6b6', '#ededed'], 1, 2.5, 0.7);
    });
    return { bumpMap, roughnessMap };
  });
}

/** Cached procedural bumpMap + roughnessMap for concrete sleepers. */
export function makeSleeperPbrMaps() {
  return cachedPbr('sleepers', () => {
    const bumpMap = makeDataMap(256, '#828282', (g, size) => {
      const rand = seededRandom(301);
      for (let i = 0; i < 120; i++) {
        g.fillStyle = rand() < 0.5 ? 'rgba(60,60,60,0.16)' : 'rgba(200,200,200,0.16)';
        g.fillRect(0, rand() * size, size, 1 + rand() * 2.5);
      }
      drawSpecklesWrapped(g, size, rand, 2200, ['#585858', '#adadad', '#6e6e6e', '#9c9c9c'], 0.8, 2.4, 0.6);
    });
    const roughnessMap = makeDataMap(256, '#dedede', (g, size) => {
      const rand = seededRandom(302);
      drawSpecklesWrapped(g, size, rand, 200, ['#c4c4c4', '#efefef', '#d2d2d2'], 4, 12, 0.6);
      drawSpecklesWrapped(g, size, rand, 1000, ['#bdbdbd', '#f0f0f0'], 1, 2.6, 0.7);
    });
    return { bumpMap, roughnessMap };
  });
}

/** Cached procedural bumpMap + roughnessMap for asphalt & chip-seal roads. */
export function makeRoadPbrMaps() {
  return cachedPbr('roads', () => {
    const bumpMap = makeDataMap(256, '#7f7f7f', (g, size) => {
      const rand = seededRandom(401);
      drawSpecklesWrapped(g, size, rand, 4200, ['#4a4a4a', '#b8b8b8', '#606060', '#9e9e9e', '#c8c8c8'], 0.9, 2.5, 0.65);
    });
    const roughnessMap = makeDataMap(256, '#d4d4d4', (g, size) => {
      const rand = seededRandom(402);
      // subtle longitudinal tyre-track polish along U (road length)
      for (const vPos of [0.28, 0.72]) {
        const grad = g.createLinearGradient(0, (vPos - 0.14) * size, 0, (vPos + 0.14) * size);
        grad.addColorStop(0, 'rgba(170,170,170,0)');
        grad.addColorStop(0.5, 'rgba(155,155,155,0.45)');
        grad.addColorStop(1, 'rgba(170,170,170,0)');
        g.fillStyle = grad;
        g.fillRect(0, (vPos - 0.14) * size, size, size * 0.28);
      }
      drawSpecklesWrapped(g, size, rand, 1800, ['#b8b8b8', '#eeeeee', '#cccccc'], 1, 2.8, 0.7);
    });
    return { bumpMap, roughnessMap };
  });
}

/** Cached generic micro-detail bumpMap for scenery kit surfaces (quality.pbr). */
export function makeMicroBumpTexture() {
  return cachedPbr('kit-micro-bump', () =>
    makeDataMap(256, '#808080', (g, size) => {
      const rand = seededRandom(501);
      drawSpecklesWrapped(g, size, rand, 160, ['#6c6c6c', '#969696'], 4, 11, 0.6);
      drawSpecklesWrapped(g, size, rand, 2600, ['#525252', '#aeaeae', '#686868', '#989898'], 0.9, 2.5, 0.65);
    }),
  );
}

/** Look up a cached { bumpMap, roughnessMap } pair by surface kind. */
export function makePbrMaps(kind) {
  switch (kind) {
    case 'terrain':
      return makeTerrainPbrMaps();
    case 'paving':
    case 'platform':
    case 'platforms':
      return makePavingPbrMaps();
    case 'sleepers':
    case 'sleeper':
      return makeSleeperPbrMaps();
    case 'roads':
    case 'road':
      return makeRoadPbrMaps();
    default:
      throw new Error(`unknown PBR texture kind: ${kind}`);
  }
}

/**
 * Cached procedural alpha-cutout grass-cluster card texture (inspired by lush arched
 * clumps with seed stalks, original artwork, zero external deps or licences).
 * Drawn in bright neutral tones so CorridorGrass multiplies biome root/tip/dry colors.
 */
export function makeGrassCardTexture(size = 256) {
  return cachedPbr(`grass-card-${size}`, () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.clearRect(0, 0, size, size);
    const rand = seededRandom(733);

    // 44 arched grass blades fanning naturally from the lower band
    for (let i = 0; i < 44; i++) {
      const bx = size * (0.14 + rand() * 0.72);
      const by = size * (0.98 + rand() * 0.04);
      const lean = (bx / size - 0.5) * size * 0.85 + (rand() - 0.5) * size * 0.55;
      const h = size * (0.38 + rand() * 0.54);
      const tx = Math.max(size * 0.04, Math.min(size * 0.96, bx + lean));
      const ty = Math.max(size * 0.04, by - h);
      const cx = (bx + tx) * 0.5 + (rand() - 0.5) * size * 0.14;
      const cy = by - h * (0.58 + rand() * 0.16);
      const hw = size * (0.014 + rand() * 0.016);
      const shade = Math.round(178 + rand() * 68);
      const tipShade = Math.min(255, shade + 24);
      const grad = g.createLinearGradient(bx, by, tx, ty);
      grad.addColorStop(0, `rgb(${Math.round(shade * 0.62)},${Math.round(shade * 0.66)},${Math.round(shade * 0.58)})`);
      grad.addColorStop(0.55, `rgb(${shade},${shade},${Math.round(shade * 0.94)})`);
      grad.addColorStop(1, `rgb(${tipShade},${tipShade},${Math.round(tipShade * 0.9)})`);

      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(bx - hw, by);
      g.quadraticCurveTo(cx - hw * 0.45, cy, tx, ty);
      g.quadraticCurveTo(cx + hw * 0.45, cy, bx + hw, by);
      g.closePath();
      g.fill();
    }

    // 5 taller fountain-grass seed stalks for silhouette breakup
    for (let i = 0; i < 5; i++) {
      const bx = size * (0.28 + rand() * 0.44);
      const by = size;
      const tx = size * (0.18 + rand() * 0.64);
      const ty = size * (0.04 + rand() * 0.16);
      const cx = (bx + tx) * 0.5 + (rand() - 0.5) * size * 0.12;
      const cy = size * 0.46;
      g.strokeStyle = 'rgba(214,210,192,0.95)';
      g.lineWidth = Math.max(1.5, size * 0.01);
      g.beginPath();
      g.moveTo(bx, by);
      g.quadraticCurveTo(cx, cy, tx, ty);
      g.stroke();

      g.fillStyle = 'rgba(244,238,214,0.96)';
      for (let k = 0; k < 5; k++) {
        const t = 0.72 + k * 0.065;
        const px = (1 - t) * (1 - t) * bx + 2 * (1 - t) * t * cx + t * t * tx;
        const py = (1 - t) * (1 - t) * by + 2 * (1 - t) * t * cy + t * t * ty;
        g.beginPath();
        g.ellipse(px, py, size * 0.016, size * 0.032, (tx - bx) * 0.002, 0, Math.PI * 2);
        g.fill();
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  });
}
