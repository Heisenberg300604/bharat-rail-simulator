#!/usr/bin/env node
// cab.mjs — golden data for the P4 port of the loco cab's instruments (mobile Train/CabDisplays.cs).
//
// Usage: cd web && node scripts/golden/cab.mjs
//
// Imports the REAL web module (src/game/components/Train/cabDisplays.js) and writes
// ../shared/golden-tests/cab.json: the canvas layout constants and dduLines() for a spread of inputs
// (hand-picked edge cases + seeded random ones). Every expected value is COMPUTED here, never typed.
// Copy it to mobile/Assets/Tests/EditMode/TestData/ (CabDisplayGoldenTests.cs reads it from there).
//
// Conventions: inputs are JS doubles written in full and as exact bit patterns (`bits`); JsonUtility cannot read arrays of arrays or
// dictionaries, so the regions are a flat list of { name, rect }.
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

const { CANVAS_W, CANVAS_H, PX_PER_M, REGIONS, PANEL_A_TOGGLES, EMERGENCY_STOP, dduLines } = await import('../../src/game/components/Train/cabDisplays.js');

// the web's seeded PRNG (world/geometry.js seededRandom), written out so this script needs no three.js
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cases = [];
const add = (speedKmh, te, oheKv, bp, bc, mr, flags = {}) => {
  const input = { speedKmh, te, oheKv, bp, bc, mr, slipping: !!flags.slipping, vcdWarn: !!flags.vcdWarn, tractionCut: !!flags.tractionCut, emergency: !!flags.emergency };
  // the six numbers again as IEEE-754 bit patterns (decimal int64 strings): the C# test rebuilds the exact
  // doubles from these, because a JSON parser that is 1 ulp off would move a toFixed tie
  const bits = [speedKmh, te, oheKv, bp, bc, mr].map((x) => {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setFloat64(0, x);
    return dv.getBigInt64(0).toString();
  });
  cases.push({ ...input, bits, lines: dduLines(input) });
};

// hand-picked: rounding halves, padding widths, signs, toFixed ties (0.25, 0.35, 0.05 are not exact in binary)
add(0, 0, 25, 5, 0, 9.3);
add(0.5, 0.5, 25.05, 5.05, 0.05, 9.25);
add(0.49999999999999994, -0.5, 24.95, 4.95, 0.95, 9.95);
add(1.5, 1.5, 25.25, 0.25, 0.35, 9.35);
add(2.5, -2.5, 25.35, 0.45, 0.55, 9.65);
add(9.5, 9.5, 24.65, 3.85, 3.75, 8.75);
add(99.5, 99.5, 25.15, 4.15, 2.25, 8.85);
add(100, 100, 25.5, 5, 3.5, 10);
add(159.4999, 322.5, 27.449999, 5.0499999, 3.7999999, 10.05);
add(160, 458, 30, 5, 0, 9.999);
add(999.6, 1000.4, 99.96, 9.96, 9.94, 99.95);
add(-3.2, -260, 22.5, 3.5, 1.84, 8.5);
add(-0.4, -0.4, 0.04, 0.04, 0.06, 0.96);
add(-0.5, -0, 0.05, 0.15, 0.25, 0.75);
add(87.4, 310, 25.1, 4.6, 1.2, 9.3);
add(132, -180, 24.7, 1.1, 3.6, 8.7, { emergency: true });
add(60, 120, 25, 5, 0, 9.3, { vcdWarn: true });
add(12, 400, 25, 5, 0, 9.3, { slipping: true });
add(45, 0, 25, 3.2, 1.9, 9.1, { tractionCut: true });
// the message's priority: emergency > vigilance > slip > traction cut
for (let m = 0; m < 16; m++) add(70 + m, 50 - m * 9, 25, 5, 0, 9.3, { emergency: !!(m & 8), vcdWarn: !!(m & 4), slipping: !!(m & 2), tractionCut: !!(m & 1) });

// seeded random spread over the cab's real ranges (and a little beyond)
const rnd = mulberry(20261212);
for (let i = 0; i < 200; i++) {
  const r = (lo, hi) => lo + (hi - lo) * rnd();
  add(r(-5, 185), r(-280, 480), r(22, 28), r(0, 5.2), r(0, 3.9), r(8.2, 10.1), {
    emergency: rnd() < 0.1,
    vcdWarn: rnd() < 0.15,
    slipping: rnd() < 0.2,
    tractionCut: rnd() < 0.2,
  });
}
// values on a 0.05 grid: every one is a decimal tie that binary cannot hold exactly
for (let i = 0; i < 120; i++) {
  const g = (n) => Math.round(rnd() * n) * 0.05;
  add(Math.round(rnd() * 320) * 0.5, Math.round(rnd() * 900 - 300) * 0.5, 20 + g(200), g(110), g(80), 8 + g(50));
}

const out = {
  generated: 'web/scripts/golden/cab.mjs',
  canvasW: CANVAS_W,
  canvasH: CANVAS_H,
  pxPerM: PX_PER_M,
  regions: Object.entries(REGIONS).map(([name, rect]) => ({ name, rect })),
  panelAToggles: PANEL_A_TOGGLES.map((t) => ({ name: t.name, x: t.x, y: t.y })),
  emergencyStop: EMERGENCY_STOP,
  ddu: cases,
};
const file = join(sharedOut, 'cab.json');
writeFileSync(file, JSON.stringify(out, null, 1));
console.log(`cab.json: ${cases.length} DDU cases, ${out.regions.length} regions -> ${file}`);
