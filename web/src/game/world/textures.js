// Procedural textures drawn on a 2D <canvas> — original artwork, no downloads.
import * as THREE from 'three';
import { seededRandom } from './geometry.js';

function canvasTexture(canvas, { repeat = 1, srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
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

/** Ballast: dense grey-brown stones with darker oily centre strip (from trains). */
export function makeBallastTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#6f6860';
  g.fillRect(0, 0, size, size);
  const rand = seededRandom(5);
  const tones = ['#5a544d', '#857d73', '#9a9288', '#4c4742', '#7a7168', '#a69f95', '#635b52'];
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = tones[Math.floor(rand() * tones.length)];
    const x = rand() * size;
    const y = rand() * size;
    const r = 1.2 + rand() * 2.8;
    g.beginPath();
    g.ellipse(x, y, r, r * (0.6 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    g.fill();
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
export function makeRichBallastTexture() {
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

export function makeLhbSideTexture({ primary, secondary = '#b9bdc1', label = 'AC 3 TIER', hindi = 'वातानुकूलित 3-टियर', route = ['NEW DELHI', 'GHAZIABAD'], routeHi = 'नई दिल्ली ⇄ गाज़ियाबाद', stripes = [] }) {
  const W = 4096;
  const H = 512;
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
  tex.anisotropy = 8;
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

/**
 * ICF coach side. kind: 'sleeper' (passenger windows) or 'slr' — the
 * luggage-cum-guard's van at the end of the rake: two wide luggage doors,
 * the guard's compartment windows, and "SLR" lettering.
 */
export function makeIcfSideTexture({ primary = '#24448f', band = '#a9d3e0', codes = 'GZB ⇄ NDLS', kind = 'sleeper' } = {}) {
  const W = 4096;
  const H = 512;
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
  if (kind === 'slr') {
    // guard's compartment at one end, a small passenger section at the other
    for (let i = 0; i < 4; i++) louvre(1.7 + i * 0.9 - 0.31, 1.7 + i * 0.9 + 0.31, 2.13, 2.67, rand() < 0.4);
    for (const x of [L - 3.0, L - 2.1]) louvre(x - 0.26, x + 0.26, 2.2, 2.62, false);
    // two wide sliding luggage doors with a small barred window each
    for (const dx of [8.2, 12.6]) {
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(...rect(dx - 1.0, 1.15, dx + 1.0, 3.2));
      g.fillStyle = primary;
      g.fillRect(...rect(dx - 0.97, 1.18, dx + 0.97, 3.17));
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(...rect(dx - 0.005, 1.18, dx + 0.005, 3.17));
      for (const k of [-0.5, 0.5]) {
        g.fillStyle = '#26292c';
        g.fillRect(...rect(dx + k - 0.22, 2.45, dx + k + 0.22, 2.75));
        g.fillStyle = '#9ea4a8';
        for (let b = 0; b < 4; b++) g.fillRect(...rect(dx + k - 0.2 + b * 0.13, 2.47, dx + k - 0.18 + b * 0.13, 2.73));
      }
      g.fillStyle = '#7e8386'; // door rails
      g.fillRect(...rect(dx - 1.05, 3.2, dx + 1.05, 3.24));
      g.fillRect(...rect(dx - 1.05, 1.13, dx + 1.05, 1.17));
    }
  } else {
    for (let i = 0; i < n; i++) {
      const cx = first + pitch * i;
      louvre(cx - 0.31, cx + 0.31, 2.13, 2.67, rand() < 0.3);
    }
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
  if (kind === 'slr') {
    g.font = `bold ${Math.round(0.22 * sy)}px Helvetica, Arial, sans-serif`;
    g.fillText('GUARD', X(1.55), Y(3.03));
    g.textAlign = 'right';
    g.fillText('SLR', X(L - 1.5), Y(3.2));
  } else {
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
  }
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
  tex.anisotropy = 8;
  tex.userData.glow = glowTexture(glow.c);
  return tex;
}
