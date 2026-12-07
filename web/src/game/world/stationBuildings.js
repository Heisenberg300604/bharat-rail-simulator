// Station realism buildings (docs/STATION_REALISM_PLAN.md S3–S6): procedural,
// ORIGINAL "inspired by" buildings for the signature stations, loco sheds with
// parked locos, a stabling yard, and the country-halt hut. Everything is added
// to the station's ModelBuilder, so it merges into the station's existing
// meshes (+0 draw calls). Geometry is generic boxes/cylinders, never a copy of
// plans or photos; the features each one shows are cited in
// docs/station-data/stations.json.
//
// Station-local frame (as Station.jsx): x along the track, z to the RIGHT of the
// direction of travel; PF1 and the station building are on the left (z < 0).
import * as THREE from 'three';
import { PLATFORM_TOP } from './stationBuild.js';

const bx = (b, x0, x1, y0, y1, z0, z1, col, opts) => b.box([x0, x1], [y0, y1], [Math.min(z0, z1), Math.max(z0, z1)], col, opts);

/** A row of windows on a wall facing +z at zFace. arch: 'pointed' | 'round' | null. */
function windows(b, x0, x1, step, y0, h, w, zFace, col = '#2e3438', arch = null) {
  for (let x = x0; x <= x1 + 1e-6; x += step) {
    bx(b, x - w / 2, x + w / 2, y0, y0 + h, zFace, zFace + 0.12, col);
    if (arch === 'pointed') b.prism([[x - w / 2, y0 + h], [x + w / 2, y0 + h], [x, y0 + h + w * 0.7]], zFace, zFace + 0.12, col);
    else if (arch === 'round') b.cylinder({ radius: w / 2, length: 0.12, axis: 'z', position: [x, y0 + h, zFace + 0.06], color: col, segments: 10 });
  }
}

/** Pitched roof along x over z ∈ [za, zb], eaves at y0, ridge h higher. */
const pitched = (b, x0, x1, za, zb, y0, h, col) => b.sweepX([[za, y0], [zb, y0], [(za + zb) / 2, y0 + h]], x0, x1, col, { mat: 'roof' });

/** Crenellated parapet (merlons) along x at z, or along z at x when `alongZ`. */
function merlons(b, from, to, at, y, col, alongZ = false, step = 2.2) {
  for (let t = from; t <= to; t += step) {
    if (alongZ) bx(b, at - 0.4, at + 0.4, y, y + 1.3, t - 0.6, t + 0.6, col);
    else bx(b, t - 0.6, t + 0.6, y, y + 1.3, at - 0.4, at + 0.4, col);
  }
}

const dome = (b, x, y, z, r, col, hScale = 1, segs = 10) =>
  b.add(new THREE.SphereGeometry(r, segs, 6, 0, Math.PI * 2, 0, Math.PI / 2), { color: col, position: [x, y, z], scale: [1, hScale, 1] });

/** Clock faces on the four sides of a square tower of half-width hw centred (x, z), at height y. */
function towerClocks(ctx, x, y, z, hw, d) {
  ctx.sign('clock', { w: d, pos: [x, y, z + hw + 0.05], rotY: 0, double: false, disc: true });
  ctx.sign('clock', { w: d, pos: [x, y, z - hw - 0.05], rotY: Math.PI, double: false, disc: true });
  ctx.sign('clock', { w: d, pos: [x + hw + 0.05, y, z], rotY: Math.PI / 2, double: false, disc: true });
  ctx.sign('clock', { w: d, pos: [x - hw - 0.05, y, z], rotY: -Math.PI / 2, double: false, disc: true });
}

// ---------------------------------------------------------------- signature stations

/** Mumbai CSMT: Victorian Gothic stone block, central ribbed dome with a finial, corner turrets with spires. */
function csmt(ctx) {
  const { b, zBack } = ctx;
  const zF = zBack - 2; // front face (towards the platforms)
  const zB = zF - 24;
  const stone = '#d6c299';
  const dark = '#5b5650';
  const band = '#b8653d';
  const trim = '#f1e8d2';
  bx(b, -72, 72, 0, 2.2, zB, zF + 0.3, dark);
  bx(b, -72, 72, 2.2, 17, zB, zF, stone, { mat: 'facade', uvScale: 3.4 });
  for (const y of [6.4, 11.6]) bx(b, -72.3, 72.3, y, y + 0.45, zB - 0.3, zF + 0.3, band);
  bx(b, -73, 73, 17, 17.8, zB - 0.5, zF + 0.5, trim);
  windows(b, -66, -24, 6, 3.2, 2.4, 1.6, zF, '#3a3530', 'pointed');
  windows(b, 24, 66, 6, 3.2, 2.4, 1.6, zF, '#3a3530', 'pointed');
  windows(b, -66, 66, 6, 8.2, 2.4, 1.6, zF, '#3a3530', 'pointed');
  windows(b, -66, 66, 6, 13.2, 2.0, 1.4, zF, '#3a3530', 'pointed');
  // central block projecting forward, with a big pointed arch and a gable
  bx(b, -16, 16, 0, 22, zF - 6, zF + 3, stone, { mat: 'facade', uvScale: 3.4 });
  b.prism([[-16, 22], [16, 22], [0, 29]], zF + 1, zF + 3, stone);
  windows(b, 0, 0, 1, 2.5, 7, 6, zF + 3, '#2e2a26', 'pointed');
  // wing gables and pitched roofs
  for (const x of [-46, 46]) b.prism([[x - 11, 17.8], [x + 11, 17.8], [x, 25]], zF - 0.6, zF + 0.4, stone);
  pitched(b, -72, 72, zB, zF, 17.8, 6, '#8c4b3a');
  // central tower → octagonal drum → ribbed dome → lantern → finial
  bx(b, -9, 9, 22, 30, zF - 15, zF - 1, stone);
  bx(b, -9.4, 9.4, 30, 30.8, zF - 15.4, zF - 0.6, trim);
  b.cylinder({ radius: 7.6, length: 8, position: [0, 34.8, zF - 8], color: stone, segments: 8 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    bx(b, Math.cos(a) * 7.3 - 0.7, Math.cos(a) * 7.3 + 0.7, 32, 37, zF - 8 + Math.sin(a) * 7.3 - 0.7, zF - 8 + Math.sin(a) * 7.3 + 0.7, '#3a3530');
  }
  dome(b, 0, 38.8, zF - 8, 8.2, '#c9b58c', 1.35, 8);
  b.cylinder({ radius: 1.6, length: 3.2, position: [0, 51.4, zF - 8], color: trim, segments: 8 });
  b.cylinder({ radius: 0.45, radiusBottom: 0.7, length: 4.5, position: [0, 55.2, zF - 8], color: '#a89878', segments: 8 });
  b.add(new THREE.SphereGeometry(0.7, 8, 6), { color: '#a89878', position: [0, 57.8, zF - 8] });
  // turrets with spires at the corners and beside the centre block
  for (const x of [-72, -16, 16, 72]) {
    b.cylinder({ radius: 2.3, length: 24, position: [x, 12, zF], color: stone, segments: 8 });
    b.add(new THREE.ConeGeometry(2.8, 9, 8), { color: '#7d6f5c', position: [x, 28.5, zF] });
  }
  return { board: { x: 0, y: 19.6, z: zF + 3.06, w: 13 } };
}

/** Chennai Central: brick-red Romanesque block with white trim and the 41.5 m four-faced clock tower. */
function chennai(ctx) {
  const { b, zBack } = ctx;
  const zF = zBack - 2;
  const zB = zF - 18;
  const red = '#a63c2b';
  const white = '#f6efe0';
  bx(b, -66, 66, 0, 14, zB, zF, red, { mat: 'facade', uvScale: 3.4 });
  for (const y of [0.0, 6.8, 13.4]) bx(b, -66.3, 66.3, y, y + 0.6, zB - 0.3, zF + 0.3, white);
  windows(b, -62, 62, 5, 2, 3.2, 1.8, zF, '#2b2f33', 'round');
  windows(b, -62, 62, 5, 8.6, 3.0, 1.6, zF, '#2b2f33', 'round');
  for (let x = -64.5; x <= 64.5; x += 5) bx(b, x - 0.35, x + 0.35, 0, 14, zF, zF + 0.25, white); // pilasters
  // corner and mid towers with small white domes
  for (const x of [-66, -32, 32, 66]) {
    bx(b, x - 3.2, x + 3.2, 0, 19, zF - 3.2, zF + 3.2, red, { mat: 'facade', uvScale: 3.4 });
    bx(b, x - 3.5, x + 3.5, 19, 19.6, zF - 3.5, zF + 3.5, white);
    dome(b, x, 19.6, zF, 2.9, white, 1.1);
    b.cylinder({ radius: 0.15, length: 2, position: [x, 23.6, zF], color: white, segments: 6 });
  }
  // the clock tower (136 ft ≈ 41.5 m) in the middle, slightly forward
  const tz = zF - 1;
  bx(b, -5.5, 5.5, 0, 31, tz - 5.5, tz + 5.5, red, { mat: 'facade', uvScale: 3.4 });
  for (const y of [14, 24, 30.4]) bx(b, -5.8, 5.8, y, y + 0.6, tz - 5.8, tz + 5.8, white);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) bx(b, sx * 5.5 - 0.5, sx * 5.5 + 0.5, 0, 31, tz + sz * 5.5 - 0.5, tz + sz * 5.5 + 0.5, white);
  bx(b, -6.2, 6.2, 31, 36.5, tz - 6.2, tz + 6.2, white);
  towerClocks(ctx, 0, 33.7, tz, 6.2, 4.2);
  b.add(new THREE.ConeGeometry(8.4, 5.2, 4), { color: red, position: [0, 39.1, tz], rotation: [0, Math.PI / 4, 0] });
  b.cylinder({ radius: 0.25, length: 2.4, position: [0, 42.6, tz], color: white, segments: 6 });
  return { board: { x: 0, y: 11.2, z: tz + 5.62, w: 9.5 }, clockTower: { x: 0, y: 33.7, z: tz } };
}

/** Howrah: long red-brick front with eight towers (six with wide eaves, two flat-topped) and the twin-faced big clock. */
function howrah(ctx) {
  const { b, zBack } = ctx;
  const zF = zBack - 2;
  const zB = zF - 20;
  const brick = '#9b3d2b';
  const cream = '#efe2c4';
  bx(b, -88, 88, 0, 15, zB, zF, brick, { mat: 'facade', uvScale: 3.4 });
  for (const y of [5.2, 10.6]) bx(b, -88.3, 88.3, y, y + 0.5, zB - 0.3, zF + 0.3, cream);
  bx(b, -89, 89, 15, 15.8, zB - 0.6, zF + 0.6, cream);
  windows(b, -84, 84, 4, 1.4, 3, 1.5, zF, '#2a2c2e', 'round');
  windows(b, -84, 84, 4, 6.6, 3, 1.5, zF, '#2a2c2e', 'round');
  windows(b, -84, 84, 4, 11.6, 2.4, 1.3, zF, '#2a2c2e');
  pitched(b, -88, 88, zB, zF, 15.8, 4, '#6e7270');
  const towers = [-84, -60, -36, -12, 12, 36, 60, 84];
  towers.forEach((x, i) => {
    const flat = i === 3 || i === 4; // the two flat-topped towers flank the centre
    const h = flat ? 25 : 27;
    bx(b, x - 4, x + 4, 0, h, zF - 4.5, zF + 1.2, brick, { mat: 'facade', uvScale: 3.4 });
    bx(b, x - 4.2, x + 4.2, h - 4, h - 3.4, zF - 4.7, zF + 1.4, cream);
    if (flat) {
      bx(b, x - 4.4, x + 4.4, h, h + 1.2, zF - 4.9, zF + 1.6, cream);
    } else {
      bx(b, x - 6.2, x + 6.2, h, h + 0.4, zF - 6.7, zF + 3.4, '#5d615f'); // wide eaves
      b.add(new THREE.ConeGeometry(6.2, 3.2, 4), { color: '#5d615f', mat: 'roof', position: [x, h + 2, zF - 1.65], rotation: [0, Math.PI / 4, 0] });
    }
  });
  // "Boro Ghori": the big twin-faced clock, hanging over the concourse (here: in front of the centre)
  bx(b, -0.3, 0.3, 0, 9.5, zF + 2.3, zF + 2.9, '#2a2a2a');
  bx(b, -0.25, 0.25, 9.5, 10, zF + 0.5, zF + 2.9, '#2a2a2a');
  b.cylinder({ radius: 1.45, length: 0.5, axis: 'x', position: [0, 8.2, zF + 2.6], color: '#1d1d1d', segments: 24 });
  ctx.sign('clock', { w: 2.5, pos: [0.27, 8.2, zF + 2.6], rotY: Math.PI / 2, double: false, disc: true });
  ctx.sign('clock', { w: 2.5, pos: [-0.27, 8.2, zF + 2.6], rotY: -Math.PI / 2, double: false, disc: true });
  return { board: { x: 24, y: 12.9, z: zF + 0.06, w: 10 } };
}

/** New Delhi: two modern frontages — Paharganj (behind PF1) and Ajmeri Gate (beyond the last platform). */
function newdelhi(ctx) {
  const { b, zBack, zRight } = ctx;
  const alu = '#b8bdc2';
  const glass = '#4f6f86';
  const sand = '#b9785a';
  // Paharganj side
  const zF = zBack - 2;
  bx(b, -62, 62, 0, 14, zF - 18, zF, alu, { mat: 'facade', uvScale: 3.4 });
  for (const y of [3.4, 7.8, 12.2]) bx(b, -62, 62, y - 1.6, y, zF, zF + 0.15, glass);
  for (let x = -60; x <= 60; x += 4) bx(b, x - 0.12, x + 0.12, 0, 14, zF + 0.15, zF + 0.4, '#d9dde0');
  bx(b, -18, 18, 5.6, 6.2, zF, zF + 7, alu); // entrance portico
  for (const x of [-17, -6, 6, 17]) bx(b, x - 0.3, x + 0.3, 0, 5.6, zF + 6.2, zF + 6.8, alu);
  // Ajmeri Gate side: 3 storeys, glass with a sandstone band (1982 cladding)
  const zA = zRight + 4;
  bx(b, -52, 52, 0, 15, zA, zA + 20, '#e7e3dc', { mat: 'facade', uvScale: 3.4 });
  bx(b, -52.3, 52.3, 9.4, 11, zA - 0.3, zA + 20.3, sand);
  for (const y of [3.6, 8.2, 14]) bx(b, -50, 50, y - 2, y, zA - 0.15, zA, glass);
  // the long FOB between the two frontages (wider than the platform FOBs)
  const fx = -40; // crosses the yard between the two buildings
  bx(b, fx - 3, fx + 3, 9, 9.45, zF, zA, '#c4bdb0');
  bx(b, fx - 3.1, fx + 3.1, 12.2, 12.4, zF, zA, '#8d9894', { mat: 'roof' });
  for (const z of ctx.platformZs) bx(b, fx - 0.25, fx + 0.25, 0, 9, z - 0.25, z + 0.25, '#9aa0a6'); // piers only on platforms
  for (const z of [zF, zA]) bx(b, fx - 3, fx + 3, 9.45, 10.6, z - 0.1, z + 0.1, '#d8d0c0');
  return { board: { x: 0, y: 10.6, z: zF + 0.45, w: 12 } };
}

/** Mumbai Central: 1930s front with tall glazed (stained-glass) windows and a stepped tower; a small heritage loco in the garden. */
function mumbaicentral(ctx) {
  const { b, zBack } = ctx;
  const zF = zBack - 2;
  const zB = zF - 16;
  const cream = '#e8dcc0';
  bx(b, -56, 56, 0, 12, zB, zF, cream, { mat: 'facade', uvScale: 3.4 });
  bx(b, -56.3, 56.3, 12, 12.7, zB - 0.3, zF + 0.3, '#d2c4a4');
  // tall glazed windows with small stained-glass panes at the top (muted colours)
  const glassCols = ['#4a6585', '#9a8448', '#8a5248', '#4d7364'];
  let k = 0;
  for (let x = -52; x <= 52; x += 4.5) {
    if (Math.abs(x) < 12) continue;
    bx(b, x - 0.75, x + 0.75, 2.2, 10.4, zF, zF + 0.12, '#2d3a48');
    for (let y = 2.6; y < 10; y += 1.25) bx(b, x - 0.75, x + 0.75, y, y + 0.08, zF + 0.12, zF + 0.16, '#d6c8a6'); // glazing bars
    bx(b, x - 0.65, x + 0.65, 9.2, 10.2, zF + 0.12, zF + 0.15, glassCols[k++ % 4]);
  }
  // stepped central tower with vertical fins
  bx(b, -11, 11, 0, 17, zF - 10, zF + 1.5, cream, { mat: 'facade', uvScale: 3.4 });
  bx(b, -7, 7, 17, 22, zF - 8, zF + 0.5, cream);
  bx(b, -4, 4, 22, 25.5, zF - 6, zF - 0.5, cream);
  for (let x = -9; x <= 9; x += 2.25) bx(b, x - 0.2, x + 0.2, 3, 16, zF + 1.5, zF + 1.9, '#d6c8a6');
  bx(b, -7.5, 7.5, 2, 13, zF + 1.5, zF + 1.55, '#34506e');
  // garden + heritage loco on a plinth (generic small tank engine, procedural)
  const gx = 66;
  const gz = zF - 6;
  bx(b, gx - 10, gx + 10, 0, 0.25, gz - 8, gz + 6, '#5d8a3e');
  bx(b, gx - 4.5, gx + 4.5, 0.25, 1.1, gz - 1.6, gz + 1.6, '#9a958c');
  const y0 = 1.1;
  b.cylinder({ radius: 0.75, length: 4.2, axis: 'x', position: [gx - 0.6, y0 + 1.75, gz], color: '#a3261d', segments: 14 });
  b.cylinder({ radius: 0.8, length: 0.6, axis: 'x', position: [gx - 2.9, y0 + 1.75, gz], color: '#1b1b1b', segments: 14 });
  b.cylinder({ radius: 0.22, radiusBottom: 0.28, length: 1.2, position: [gx - 2.6, y0 + 3.0, gz], color: '#1b1b1b', segments: 8 });
  b.cylinder({ radius: 0.3, length: 0.5, position: [gx - 0.4, y0 + 2.7, gz], color: '#c9a23a', segments: 8 });
  bx(b, gx + 1.6, gx + 3.6, y0 + 0.9, y0 + 3.6, gz - 1.0, gz + 1.0, '#a3261d');
  bx(b, gx + 1.5, gx + 3.7, y0 + 3.6, y0 + 3.8, gz - 1.1, gz + 1.1, '#1b1b1b');
  bx(b, gx - 3.4, gx + 3.8, y0 + 0.6, y0 + 0.95, gz - 0.9, gz + 0.9, '#1b1b1b');
  for (const x of [-1.8, -0.2, 1.4]) for (const s of [-1, 1]) b.cylinder({ radius: 0.55, length: 0.12, axis: 'z', position: [gx + x, y0 + 0.55, gz + s * 0.78], color: '#7a1c16', segments: 12 });
  return { board: { x: 0, y: 14.4, z: zF + 1.6, w: 9 } };
}

/** Jhansi: fort-like front in maroon and off-white: battlements, round corner bastions, a gateway between two towers. */
function jhansi(ctx) {
  const { b, zBack } = ctx;
  const zF = zBack - 2;
  const zB = zF - 16;
  const maroon = '#7b2633';
  const off = '#efe6d2';
  bx(b, -60, 60, 0, 12, zB, zF, maroon, { mat: 'facade', uvScale: 3.4 });
  bx(b, -60.3, 60.3, 0, 1.2, zB - 0.3, zF + 0.3, off);
  bx(b, -60.3, 60.3, 11.2, 12, zB - 0.3, zF + 0.3, off);
  merlons(b, -58, 58, zF - 0.4, 12, maroon);
  windows(b, -55, 55, 5, 2.6, 3.2, 1.6, zF, '#2b2424', 'pointed');
  for (const x of [-60, 60]) {
    b.cylinder({ radius: 4.2, radiusBottom: 4.8, length: 16, position: [x, 8, zF - 3], color: maroon, segments: 12 });
    b.cylinder({ radius: 4.5, length: 0.8, position: [x, 16.4, zF - 3], color: off, segments: 12 });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      bx(b, x + Math.cos(a) * 4.2 - 0.5, x + Math.cos(a) * 4.2 + 0.5, 16.8, 18.1, zF - 3 + Math.sin(a) * 4.2 - 0.5, zF - 3 + Math.sin(a) * 4.2 + 0.5, maroon);
    }
  }
  // gateway: two square towers with chhatri domes, a big pointed arch between
  for (const x of [-9, 9]) {
    bx(b, x - 3.2, x + 3.2, 0, 19, zF - 3, zF + 2, maroon, { mat: 'facade', uvScale: 3.4 });
    bx(b, x - 3.5, x + 3.5, 19, 19.6, zF - 3.3, zF + 2.3, off);
    merlons(b, x - 2.6, x + 2.6, zF + 1.8, 19.6, maroon, false, 1.7);
    for (const sx of [-2, 2]) for (const sz of [-2, 1.3]) b.cylinder({ radius: 0.18, length: 2.2, position: [x + sx, 20.7, zF + sz - 0.4], color: off, segments: 6 });
    bx(b, x - 2.6, x + 2.6, 21.8, 22.2, zF - 2.8, zF + 1.8, off);
    dome(b, x, 22.2, zF - 0.5, 2.3, off, 1.15);
  }
  bx(b, -5.8, 5.8, 0, 15, zF - 2, zF + 1.4, maroon);
  windows(b, 0, 0, 1, 0.2, 7.5, 6.4, zF + 1.4, '#231c1c', 'pointed');
  bx(b, -6, 6, 15, 15.6, zF - 2.2, zF + 1.6, off);
  merlons(b, -5, 5, zF + 1.1, 15.6, maroon, false, 2);
  return { board: { x: 30, y: 9.4, z: zF + 0.06, w: 9.5 } };
}

/** Surat: the station level is on the first floor (cited): a glazed concourse on columns, a grand stair down to the street side. */
function surat(ctx) {
  const { b, zBack } = ctx;
  const zF = zBack - 2;
  const zB = zF - 20;
  const white = '#ebe8e2';
  const glass = '#5a7d93';
  for (let x = -48; x <= 48; x += 8) for (const z of [zF - 1, zB + 1]) bx(b, x - 0.5, x + 0.5, 0, 6, z - 0.5, z + 0.5, '#c9c4bb');
  bx(b, -44, 44, 0, 5.6, zB + 4, zF - 4, '#3c4146'); // dark ground-level arcade behind the columns
  bx(b, -50, 50, 6, 7, zB, zF, white);
  bx(b, -50, 50, 7, 13.5, zB, zF, white, { mat: 'facade', uvScale: 3.4 });
  bx(b, -48, 48, 7.6, 12.6, zF, zF + 0.12, glass);
  bx(b, -48, 48, 7.6, 12.6, zB - 0.12, zB, glass);
  bx(b, -51, 51, 13.5, 14.3, zB - 1, zF + 1, '#9da3a8', { mat: 'roof' });
  // the stair from the concourse down to the street (on the far side)
  const run = 12;
  const ang = Math.atan2(6.5, run);
  b.add(new THREE.BoxGeometry(Math.hypot(run, 6.5), 0.5, 10), { color: '#bdb6aa', position: [0, 3.25, zB - run / 2 - 0.5], rotation: [-ang, Math.PI / 2, 0] });
  // a link deck from the concourse to platform 1 (the platforms are reached from the first floor)
  bx(b, -6, 6, 6, 6.5, zF, zBack + 0.2, '#c4bdb0');
  return { board: { x: 0, y: 15.4, z: zF + 1.06, w: 10 } };
}

const SIGNATURES = { csmt, chennai, howrah, newdelhi, mumbaicentral, jhansi, surat };

/** Builds the signature building, if the station has one with a building. → { board, clockTower } or null. */
export function buildSignature(ctx) {
  const fn = SIGNATURES[ctx.station.signature];
  return fn ? fn(ctx) : null;
}

// ---------------------------------------------------------------- loco sheds, stabling, workshops

const ELECTRIC_LIVERIES = [
  ['#b3261e', '#efe6d2'],
  ['#1f4f8f', '#e6e1d4'],
  ['#6b1d22', '#d8c9a8'],
];
const DIESEL_LIVERIES = [
  ['#1f4f8f', '#f2c230'],
  ['#2a5d9a', '#e8e4da'],
  ['#8a2b1f', '#e3c27a'],
];

/** A parked electric loco (20.5 m), simple shapes in an IR-style two-colour livery. y0 = rail level. */
function electricLoco(b, x, z, y0, [body, band]) {
  bx(b, x - 10.25, x + 10.25, y0 + 0.9, y0 + 1.5, z - 1.4, z + 1.4, '#222'); // underframe + bogies
  for (const sx of [-6.5, 6.5]) bx(b, x + sx - 1.6, x + sx + 1.6, y0 + 0.1, y0 + 1.0, z - 1.3, z + 1.3, '#1c1c1c');
  bx(b, x - 10.2, x + 10.2, y0 + 1.5, y0 + 4.2, z - 1.52, z + 1.52, body);
  bx(b, x - 10.22, x + 10.22, y0 + 2.2, y0 + 2.6, z - 1.55, z + 1.55, band);
  for (const s of [-1, 1]) bx(b, x + s * 10.21 - 0.05, x + s * 10.21 + 0.05, y0 + 3.0, y0 + 3.8, z - 1.2, z + 1.2, '#1e2a33'); // cab windows
  bx(b, x - 8, x + 8, y0 + 4.2, y0 + 4.5, z - 1.0, z + 1.0, '#7d858c');
  for (const s of [-1, 1]) {
    bx(b, x + s * 6 - 0.8, x + s * 6 + 0.8, y0 + 4.5, y0 + 4.62, z - 0.8, z + 0.8, '#444'); // folded pantograph
    bx(b, x + s * 6 - 1.0, x + s * 6 + 1.0, y0 + 4.9, y0 + 4.97, z - 0.9, z + 0.9, '#555');
  }
}

/** A parked diesel (hood unit, ~19.5 m): long hood, a cab near one end. */
function dieselLoco(b, x, z, y0, [body, band]) {
  bx(b, x - 9.75, x + 9.75, y0 + 0.9, y0 + 1.5, z - 1.45, z + 1.45, '#222');
  for (const sx of [-6.2, 6.2]) bx(b, x + sx - 1.9, x + sx + 1.9, y0 + 0.1, y0 + 1.0, z - 1.3, z + 1.3, '#1c1c1c');
  bx(b, x - 9.5, x + 5.2, y0 + 1.5, y0 + 3.9, z - 1.25, z + 1.25, body); // long hood
  bx(b, x - 9.52, x + 5.22, y0 + 2.3, y0 + 2.7, z - 1.28, z + 1.28, band);
  bx(b, x + 5.2, x + 8.4, y0 + 1.5, y0 + 4.4, z - 1.5, z + 1.5, body); // cab
  bx(b, x + 8.4, x + 9.6, y0 + 1.5, y0 + 2.9, z - 1.2, z + 1.2, body); // short hood
  bx(b, x + 8.38, x + 8.44, y0 + 3.3, y0 + 4.1, z - 1.2, z + 1.2, '#1e2a33');
  bx(b, x - 6, x - 4.6, y0 + 3.9, y0 + 4.3, z - 0.5, z + 0.5, '#333'); // exhaust stack
}

/** A stabled coach (box, ICF-style blue or LHB red) for the stabling yard / workshop apron. */
function stabledCoach(b, x, z, y0, col) {
  bx(b, x - 11.2, x + 11.2, y0 + 1.05, y0 + 3.9, z - 1.45, z + 1.45, col);
  bx(b, x - 11.2, x + 11.2, y0 + 3.9, y0 + 4.15, z - 1.3, z + 1.3, '#6f7579');
  bx(b, x - 10.5, x + 10.5, y0 + 2.5, y0 + 3.2, z - 1.47, z + 1.47, '#283038');
  for (const sx of [-7.6, 7.6]) bx(b, x + sx - 1.3, x + sx + 1.3, y0 + 0.1, y0 + 1.05, z - 1.2, z + 1.2, '#1c1c1c');
}

/** A plain siding: ballast bed + two rails, x ∈ [x0, x1] at lateral z, rail top ≈ 0.42. */
function siding(b, x0, x1, z) {
  bx(b, x0, x1, -0.6, 0.24, z - 1.6, z + 1.6, '#8a8278', { mat: 'platform', uvScale: 3 });
  for (const s of [-0.8, 0.8]) bx(b, x0, x1, 0.24, 0.42, z + s - 0.04, z + s + 0.04, '#5e5650');
}

/** Plinth under a yard area so it never floats over a dip in the ground. */
const plinth = (b, x0, x1, z0, z1) => bx(b, x0, x1, -4, -0.55, z0, z1, '#8a8278');

/**
 * Loco sheds / workshops and (stations with more than 6 real platforms) a stabling yard, on the right of
 * the line beyond the platforms (the junction branch leaves beyond the platform ends, so they never meet).
 */
export function buildYardAndSheds(ctx, rand) {
  const { b, station, L, zRight } = ctx;
  let z = zRight + 7;
  const xLo = -L / 2 + 30;
  const xHi = L / 2 - 30;
  // stabling yard: extra parallel tracks with stabled rakes "suggest the size" of a big station (game rule)
  if ((station.realPlatforms ?? 0) > 6) {
    plinth(b, xLo, xHi, z - 2, z + 12.6);
    for (let k = 0; k < 3; k++) {
      const tz = z + k * 5.3;
      siding(b, xLo, xHi, tz);
      const n = 6 + Math.floor(rand() * 6);
      const start = xLo + 10 + rand() * Math.max(1, xHi - xLo - n * 23 - 20);
      const col = rand() < 0.5 ? '#24448f' : '#a33a2c';
      for (let i = 0; i < n; i++) stabledCoach(b, start + i * 23 + 11.2, tz, 0.42, col);
    }
    z += 3 * 5.3 + 6;
  }
  const kinds = [...new Set(station.sheds ?? [])];
  if (!kinds.length) return;
  const big = station.shedSize === 'big';
  const depth = big ? 34 : 24;
  const roads = big ? 5 : 3;
  const z0 = z + 4;
  const z1 = z0 + depth;
  const span = (xHi - xLo) / kinds.length;
  plinth(b, xLo, xHi, z0 - 6, z1 + 2);
  kinds.forEach((kind, i) => {
    const sx0 = xLo + i * span + 6;
    const sx1 = xLo + (i + 1) * span - 6;
    const len = Math.min(big ? 170 : 120, (sx1 - sx0) * 0.6);
    const hx0 = (sx0 + sx1) / 2 - len / 2;
    const hx1 = hx0 + len;
    const wall = kind === 'workshop' ? '#b7a58c' : kind === 'diesel' || kind === 'demu' ? '#c9c1b2' : '#bfb6a3';
    // shed building: open ends, clerestory, sawtooth roof for a workshop
    bx(b, hx0, hx1, 0, 9, z1 - 0.5, z1, wall, { mat: 'facade', uvScale: 4 });
    bx(b, hx0, hx1, 0, 9, z0, z0 + 0.5, wall, { mat: 'facade', uvScale: 4 });
    bx(b, hx0, hx1, 6.4, 7.6, z0 - 0.02, z0 + 0.52, '#3c4a52');
    for (let x = hx0; x <= hx1; x += 12) for (const zz of [z0, z1 - 0.5]) bx(b, x - 0.3, x + 0.3, 0, 9, zz, zz + 0.5, '#8d8a84');
    if (kind === 'workshop') {
      for (let x = hx0; x < hx1 - 1; x += 8) b.prism([[x, 9], [x + 8, 9], [x + 8, 12.2]], z0, z1, '#7d878c', { mat: 'roof' });
    } else {
      pitched(b, hx0, hx1, z0 - 0.6, z1 + 0.6, 9, 3.6, '#7f8a8c');
    }
    // shed roads through the building and out onto the apron at both ends
    const liveries = kind === 'electric' ? ELECTRIC_LIVERIES : DIESEL_LIVERIES;
    for (let r = 0; r < roads; r++) {
      const tz = z0 + (depth / (roads + 1)) * (r + 1);
      siding(b, sx0, sx1, tz);
      for (const [a, c] of [[sx0 + 2, hx0 - 2], [hx1 + 2, sx1 - 2]]) {
        const room = c - a;
        const per = kind === 'workshop' ? 23 : 21.5;
        const n = Math.max(0, Math.min(3, Math.floor(room / per)));
        const m = Math.floor(rand() * (n + 1)); // some roads empty, some full
        for (let k = 0; k < m; k++) {
          const x = a + per / 2 + k * per;
          const liv = liveries[Math.floor(rand() * liveries.length)];
          if (kind === 'workshop') stabledCoach(b, x, tz, 0.42, rand() < 0.5 ? '#24448f' : '#7d1f1f');
          else if (kind === 'electric' || (kind === 'mixed' && rand() < 0.5)) electricLoco(b, x, tz, 0.42, liv);
          else dieselLoco(b, x, tz, 0.42, liv);
        }
      }
    }
  });
}

/** Vijayawada: the long, 20 ft (6 m) wide FOB (cited: 490 m, platforms 1–10), here running on over the stabling yard and sheds. */
export function buildLongFob(ctx) {
  const { b, zBack, zRight } = ctx;
  const fx = ctx.fobX2;
  // across all platforms and the stabling yard, ending (stairs down) short of the sheds
  const z1 = zRight + ((ctx.station.realPlatforms ?? 0) > 6 ? 30 : 8);
  bx(b, fx - 3, fx + 3, 9, 9.45, zBack - 1, z1, '#c9c2b4');
  bx(b, fx - 3, fx + 3, 9.45, 10.5, zBack - 1, zBack - 0.9, '#d8d0c0');
  for (const s of [-1, 1]) bx(b, fx + s * 3 - 0.1, fx + s * 3 + 0.1, 9.45, 10.5, zBack - 1, z1, '#d8d0c0');
  bx(b, fx - 3.3, fx + 3.3, 12.1, 12.3, zBack - 1, z1, '#8d9894', { mat: 'roof' });
  for (const z of [...ctx.platformZs, zRight + 4.5, z1 - 3]) bx(b, fx - 0.3, fx + 0.3, -3, 9, z - 0.3, z + 0.3, '#9aa0a6');
  // stairs down to every platform (6 m wide FOB, two flights)
  for (const z of ctx.platformZs.slice(1)) {
    const r = (9 - PLATFORM_TOP) * 1.6;
    b.add(new THREE.BoxGeometry(Math.hypot(r, 9 - PLATFORM_TOP), 0.3, 2.2), { color: '#bfb7a8', position: [fx + 3 + r / 2, (PLATFORM_TOP + 9) / 2, z + 1.6], rotation: [0, 0, -Math.atan2(9 - PLATFORM_TOP, r)] });
  }
  // stair down at the far end
  const run = 14;
  b.add(new THREE.BoxGeometry(Math.hypot(run, 9), 0.35, 2.6), { color: '#bfb7a8', position: [fx - 3 - run / 2, 4.5, z1 - 1.5], rotation: [0, 0, Math.atan2(9, run)] });
}

/** Country halt (S6): a small office with a corrugated tin roof behind PF1, and a hand pump. */
export function buildHut(b, zBack, style, lights) {
  const zF = zBack - 1;
  bx(b, -4, 4, 0, PLATFORM_TOP + 3.0, zF - 5, zF, '#e9e4d6', { mat: 'facade', uvScale: 3.4 });
  bx(b, -4.05, 4.05, 0, 1.0, zF - 5.05, zF + 0.05, style.building);
  bx(b, -0.6, 0.6, PLATFORM_TOP, PLATFORM_TOP + 2.2, zF, zF + 0.06, '#5a3b22'); // door
  bx(b, 1.6, 2.8, PLATFORM_TOP + 1.0, PLATFORM_TOP + 2.0, zF, zF + 0.06, '#26313a');
  b.add(new THREE.BoxGeometry(9.2, 0.08, 6.8), { color: '#8d9499', mat: 'roof', position: [0, PLATFORM_TOP + 3.35, zF - 2.4], rotation: [-0.12, 0, 0] });
  lights.posts.push({ x: 0, y: PLATFORM_TOP + 2.6, z: zF + 0.4, small: true });
}

/** Hand pump (NSG-6 halts): a cast-iron pump on a small concrete apron. */
export function handPump(b, x, z) {
  bx(b, x - 0.8, x + 0.8, PLATFORM_TOP, PLATFORM_TOP + 0.12, z - 0.6, z + 0.6, '#b9b2a6');
  b.cylinder({ radius: 0.1, length: 1.1, position: [x, PLATFORM_TOP + 0.67, z], color: '#2f4a3c', segments: 8 });
  b.cylinder({ radius: 0.035, length: 0.35, axis: 'z', position: [x, PLATFORM_TOP + 0.85, z + 0.17], color: '#2f4a3c', segments: 6 });
  b.add(new THREE.BoxGeometry(0.9, 0.05, 0.05), { color: '#2f4a3c', position: [x - 0.35, PLATFORM_TOP + 1.25, z], rotation: [0, 0, 0.35] });
}

/** Escalator beside a FOB stair: truss, steps, glass balustrades, black handrails. Rises towards +x to deckX. */
export function escalator(b, deckX, z, deckY) {
  const rise = deckY - PLATFORM_TOP;
  const run = rise * 1.73; // 30°
  const len = Math.hypot(run, rise);
  const ang = Math.atan2(rise, run);
  const cx = deckX - run / 2;
  const cy = PLATFORM_TOP + rise / 2;
  b.add(new THREE.BoxGeometry(len + 2, 0.7, 1.4), { color: '#6d747a', position: [cx, cy - 0.2, z], rotation: [0, 0, ang] });
  for (const s of [-0.62, 0.62]) {
    b.add(new THREE.BoxGeometry(len + 2, 0.9, 0.04), { color: '#a9c6d4', position: [cx, cy + 0.55, z + s], rotation: [0, 0, ang] });
    b.add(new THREE.BoxGeometry(len + 2, 0.08, 0.1), { color: '#141414', position: [cx, cy + 1.02, z + s], rotation: [0, 0, ang] });
  }
}
