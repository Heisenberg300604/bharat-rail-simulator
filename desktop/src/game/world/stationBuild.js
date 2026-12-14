// Station geometry builders (non-React; Three.js + ModelBuilder). The CLASSIC
// station (`buildStation`, moved here unchanged from Station.jsx) and the
// REALISTIC one (`buildRealStation`, docs/STATION_REALISM_PLAN.md S1–S6):
// Railway Board signage, amenities by NSG category, signature buildings, sheds,
// food stalls and halt looks. Both return { geos, lights }: one merged geometry
// per material key, plus lamp positions for the night glows.
import * as THREE from 'three';
import { TRACK } from '../config/gameConfig.js';
import { ModelBuilder } from './modelBuilder.js';
import { seededRandom } from './geometry.js';
import { addSign } from './stationSigns.js';
import { amenitiesFor } from '../routes/stationRules.js';
import { platformSpan } from '../routes/stationLayouts.js';
import { buildSignature, buildYardAndSheds, buildLongFob, buildHut, handPump, escalator } from './stationBuildings.js';

export const PLATFORM_TOP = TRACK.railTop + 0.76; // high-level platform ≈ 760 mm above rail
export const CANOPY_H = PLATFORM_TOP + 4.6;
export const FOB_DECK = 9.0;

// Station-local frame: x along the track, z to the RIGHT. Lateral (+left) → z = -lat.
export const zOf = (lat) => -lat;

/**
 * Floor plan of the platforms (LIVING_WORLD_PLAN L1): everything that stands on
 * a platform floor, so people stand and walk around it instead of through it.
 * Records every box from the platform surface up to at least 0.3 m (posts,
 * benches, stalls, booths, board legs); stairs/escalators are added by hand.
 * blocks: [x0, x1, z0, z1] (station-local), seats: benches {x, z}, stalls {x, z}.
 */
function recordFloor(b) {
  const floor = { blocks: [], seats: [], stalls: [] };
  const box = b.box.bind(b);
  b.box = (x, y, z, color, opts) => {
    if (y[0] <= PLATFORM_TOP + 0.06 && y[1] >= PLATFORM_TOP + 0.3) floor.blocks.push([x[0], x[1], z[0], z[1]]);
    return box(x, y, z, color, opts);
  };
  b.floor = floor;
  return floor;
}

export function buildStation(length, layout, style, buildingSide, { modelBuilding = false, separateOffice = false } = {}) {
  const b = new ModelBuilder();
  const floor = recordFloor(b);
  const lights = { tubes: [], posts: [], boards: [] }; // positions for night glows (station-local)
  const L = length;
  const canopyLen = Math.min(layout.canopy, L - 60);
  const PLATFORMS = layout.platforms;

  for (const pf of PLATFORMS) {
    const [la, lb] = pf.lat;
    const z0 = Math.min(zOf(la), zOf(lb));
    const z1 = Math.max(zOf(la), zOf(lb));
    const zm = (z0 + z1) / 2;
    const width = z1 - z0;
    // platform body + surface (textured) + edge coping on track sides
    b.box([-L / 2, L / 2], [0, PLATFORM_TOP - 0.05], [z0, z1], '#b9b1a4', { mat: 'platform', uvScale: 6 });
    b.box([-L / 2, L / 2], [PLATFORM_TOP - 0.05, PLATFORM_TOP], [z0 + 0.5, z1 - 0.5], '#d9d3c8', { mat: 'platform', uvScale: 6 });
    for (const edge of [z0, z1]) {
      const inward = edge === z0 ? 1 : -1;
      b.box([-L / 2, L / 2], [PLATFORM_TOP - 0.05, PLATFORM_TOP + 0.005], edge === z0 ? [z0, z0 + 0.5] : [z1 - 0.5, z1], '#e8e4da');
      // yellow safety line
      const zl = edge + inward * 0.75;
      b.box([-L / 2, L / 2], [PLATFORM_TOP, PLATFORM_TOP + 0.01], [zl - 0.08, zl + 0.08], '#f2c230');
    }
    // canopy: two rows of posts + roof with fascia
    for (let x = -canopyLen / 2; x <= canopyLen / 2; x += 10) {
      b.box([x - 0.15, x + 0.15], [PLATFORM_TOP, CANOPY_H], [zm - 0.15, zm + 0.15], style.canopy);
      b.box([x - 0.08, x + 0.08], [CANOPY_H - 0.6, CANOPY_H], [zm - width / 2 + 1, zm + width / 2 - 1], style.canopy);
    }
    b.box([-canopyLen / 2 - 2, canopyLen / 2 + 2], [CANOPY_H, CANOPY_H + 0.18], [z0 + 0.3, z1 - 0.3], style.roof, { mat: 'roof' });
    b.box([-canopyLen / 2 - 2, canopyLen / 2 + 2], [CANOPY_H - 0.35, CANOPY_H], [z0 + 0.3, z0 + 0.45], style.trim);
    b.box([-canopyLen / 2 - 2, canopyLen / 2 + 2], [CANOPY_H - 0.35, CANOPY_H], [z1 - 0.45, z1 - 0.3], style.trim);
    // LED tube lights under the canopy, one row above each platform edge
    for (let x = -canopyLen / 2 + 5; x < canopyLen / 2; x += 10) {
      for (const zt of [z0 + 2.2, z1 - 2.2]) {
        b.box([x - 0.6, x + 0.6], [CANOPY_H - 0.62, CANOPY_H - 0.56], [zt - 0.05, zt + 0.05], '#f4f1e6', { mat: 'lamp' });
        lights.tubes.push({ x, y: CANOPY_H - 0.66, z: zt });
      }
    }
    // benches + lamp posts outside the canopy
    for (let x = -canopyLen / 2 + 15; x < canopyLen / 2; x += 28) {
      floor.seats.push({ x, z: zm });
      // Concrete side arms in maroon
      b.box([x - 1.1, x - 0.95], [PLATFORM_TOP, PLATFORM_TOP + 0.85], [zm - 0.35, zm + 0.35], '#6e1f1f');
      b.box([x + 0.95, x + 1.1], [PLATFORM_TOP, PLATFORM_TOP + 0.85], [zm - 0.35, zm + 0.35], '#6e1f1f');
      // Wooden seat & backrest slats
      b.box([x - 0.95, x + 0.95], [PLATFORM_TOP + 0.42, PLATFORM_TOP + 0.47], [zm - 0.32, zm + 0.32], '#ab6b34');
      b.box([x - 0.95, x + 0.95], [PLATFORM_TOP + 0.65, PLATFORM_TOP + 0.82], [zm - 0.05, zm + 0.05], '#ab6b34');
    }

    // Electronic Coach Guidance Display Boards (CGDB) hanging from canopy
    for (let x = -canopyLen / 2 + 18; x < canopyLen / 2; x += 24) {
      b.box([x - 0.03, x + 0.03], [CANOPY_H - 1.1, CANOPY_H], [zm - 0.4, zm - 0.35], '#222');
      b.box([x - 0.03, x + 0.03], [CANOPY_H - 1.1, CANOPY_H], [zm + 0.35, zm + 0.4], '#222');
      b.box([x - 0.45, x + 0.45], [CANOPY_H - 1.42, CANOPY_H - 1.1], [zm - 0.7, zm + 0.7], '#141414');
      // Amber LED matrix faces on both sides
      b.box([x - 0.43, x + 0.43], [CANOPY_H - 1.4, CANOPY_H - 1.12], [zm - 0.72, zm - 0.69], '#ff9500', { mat: 'lamp' });
      b.box([x - 0.43, x + 0.43], [CANOPY_H - 1.4, CANOPY_H - 1.12], [zm + 0.69, zm + 0.72], '#ff9500', { mat: 'lamp' });
      lights.boards.push({ x, y: CANOPY_H - 1.26, z: zm - 0.78 }, { x, y: CANOPY_H - 1.26, z: zm + 0.78 });
    }

    // Round Indian Railways analog platform clock hanging from canopy
    b.cylinder({ radius: 0.45, length: 0.16, axis: 'x', position: [0, CANOPY_H - 1.15, zm], color: '#f8f8f4', segments: 24 });
    b.cylinder({ radius: 0.48, length: 0.12, axis: 'x', position: [0, CANOPY_H - 1.15, zm], color: '#1a1a1a', segments: 24 });
    b.box([-0.02, 0.02], [CANOPY_H - 0.7, CANOPY_H], [zm - 0.03, zm + 0.03], '#222');

    // IRCTC Chai / Refreshment Kiosk under canopy (at x = -28)
    const stallX = -28;
    floor.stalls.push({ x: stallX, z: zm });
    b.box([stallX - 2.2, stallX + 2.2], [PLATFORM_TOP, PLATFORM_TOP + 1.05], [zm - 1.2, zm + 1.2], '#1d487a');
    b.box([stallX - 2.3, stallX + 2.3], [PLATFORM_TOP + 1.05, PLATFORM_TOP + 1.12], [zm - 1.25, zm + 1.25], '#b4bac0');
    b.box([stallX - 2.4, stallX + 2.4], [PLATFORM_TOP + 2.35, PLATFORM_TOP + 2.45], [zm - 1.35, zm + 1.35], '#f2b528');
    for (const sx of [-2.2, 2.2]) {
      for (const sz of [-1.2, 1.2]) {
        b.box([stallX + sx - 0.04, stallX + sx + 0.04], [PLATFORM_TOP + 1.05, PLATFORM_TOP + 2.35], [zm + sz - 0.04, zm + sz + 0.04], '#333');
      }
    }
    b.cylinder({ radius: 0.22, length: 0.55, position: [stallX - 1.1, PLATFORM_TOP + 1.4, zm + 0.4], color: '#d09530', segments: 14 });
    b.box([stallX - 0.3, stallX + 1.6], [PLATFORM_TOP + 1.12, PLATFORM_TOP + 1.6], [zm - 0.8, zm + 0.8], '#a5cbe2', { mat: 'lamp' });

    // Drinking Water Booth ("स्वच्छ पेयजल") under canopy (at x = 35)
    const waterX = 35;
    b.box([waterX - 1.6, waterX + 1.6], [PLATFORM_TOP, PLATFORM_TOP + 0.85], [zm - 0.8, zm + 0.8], '#235999');
    b.box([waterX - 1.5, waterX + 1.5], [PLATFORM_TOP + 0.85, PLATFORM_TOP + 0.95], [zm - 0.7, zm + 0.7], '#cfd4da');
    for (const tapX of [-0.9, 0, 0.9]) {
      b.cylinder({ radius: 0.025, length: 0.35, position: [waterX + tapX, PLATFORM_TOP + 1.12, zm], color: '#b0b8c0', segments: 8 });
      b.cylinder({ radius: 0.02, length: 0.12, axis: 'z', position: [waterX + tapX, PLATFORM_TOP + 1.25, zm + 0.06], color: '#b0b8c0', segments: 6 });
      b.cylinder({ radius: 0.02, length: 0.12, axis: 'z', position: [waterX + tapX, PLATFORM_TOP + 1.25, zm - 0.06], color: '#b0b8c0', segments: 6 });
    }
    b.box([waterX - 1.4, waterX + 1.4], [PLATFORM_TOP + 2.1, PLATFORM_TOP + 2.45], [zm - 0.05, zm + 0.05], '#1d5e9f');
    for (const legX of [-1.3, 1.3]) {
      b.box([waterX + legX - 0.03, waterX + legX + 0.03], [PLATFORM_TOP + 0.95, PLATFORM_TOP + 2.1], [zm - 0.03, zm + 0.03], '#444');
    }

    for (let x = -L / 2 + 12; x < L / 2; x += 24) {
      if (Math.abs(x) < canopyLen / 2 + 3) continue;
      b.box([x - 0.08, x + 0.08], [PLATFORM_TOP, PLATFORM_TOP + 5.2], [zm - 0.08, zm + 0.08], '#5b6066');
      b.box([x - 0.25, x + 0.25], [PLATFORM_TOP + 5.1, PLATFORM_TOP + 5.3], [zm - 0.5, zm + 0.5], '#e9e6dc', { mat: 'lamp' });
      lights.posts.push({ x, y: PLATFORM_TOP + 5.0, z: zm });
    }
  }

  // Foot-over-bridge spanning every platform, with a staircase down to each
  if (layout.fob) buildFob(b, L, PLATFORMS, style);
  let officeGeos = null;
  if (layout.building === 'grand') buildGrandBuilding(b, PLATFORMS, style, buildingSide, lights);
  else if (!modelBuilding) {
    if (separateOffice) {
      const ob = new ModelBuilder();
      buildSmallBuilding(ob, PLATFORMS, style, buildingSide, lights);
      officeGeos = ob.build();
    } else {
      buildSmallBuilding(b, PLATFORMS, style, buildingSide, lights);
    }
  }

  return { geos: b.build(), officeGeos, lights, floor };
}


/** Foot-over-bridge spanning every platform, with a staircase down to each. */
export function buildFob(b, L, PLATFORMS, style) {
  const fobX = L / 2 - Math.min(70, L * 0.22);
  const allLat = PLATFORMS.flatMap((p) => p.lat);
  const zMin = zOf(Math.max(...allLat)) - 2;
  const zMax = zOf(Math.min(...allLat)) + 1;
  b.box([fobX - 2, fobX + 2], [FOB_DECK, FOB_DECK + 0.4], [zMin, zMax], '#c9c2b4');
  b.box([fobX - 2, fobX + 2], [FOB_DECK + 0.4, FOB_DECK + 1.5], [zMin, zMin + 0.12], '#d8d0c0');
  b.box([fobX - 2, fobX + 2], [FOB_DECK + 0.4, FOB_DECK + 1.5], [zMax - 0.12, zMax], '#d8d0c0');
  b.box([fobX - 2.3, fobX + 2.3], [FOB_DECK + 3.0, FOB_DECK + 3.15], [zMin, zMax], style.roof, { mat: 'roof' });
  for (const pf of PLATFORMS) {
    const zm = (zOf(pf.lat[0]) + zOf(pf.lat[1])) / 2;
    b.box([fobX - 0.3, fobX + 0.3], [PLATFORM_TOP, FOB_DECK], [zm - 0.3, zm + 0.3], style.canopy);
    // sloping staircase slab, rising towards the bridge
    const run = (FOB_DECK - PLATFORM_TOP) * 1.6;
    const len = Math.hypot(run, FOB_DECK - PLATFORM_TOP);
    const ang = Math.atan2(FOB_DECK - PLATFORM_TOP, run);
    b.floor?.blocks.push([fobX - 2 - run, fobX - 1.7, zm + 0.5, zm + 2.7]);
    b.add(new THREE.BoxGeometry(len, 0.3, 2.2), {
      color: '#bfb7a8',
      position: [fobX - 2 - run / 2, (PLATFORM_TOP + FOB_DECK) / 2, zm + 1.6],
      rotation: [0, 0, ang],
    });
  }

}

/** Big station building behind PF1: long block with bands, a central tower and chhatri kiosks. */
export function buildGrandBuilding(b, PLATFORMS, style, buildingSide, lights) {
  // Station building behind PF1: long red-sandstone block with cream bands
  const pf1Far = PLATFORMS[0].lat[1];
  const bz0 = zOf(pf1Far) - 16 * buildingSide;
  const bz1 = zOf(pf1Far) - 1 * buildingSide;
  const [zA, zB] = [Math.min(bz0, bz1), Math.max(bz0, bz1)];
  b.box([-60, 60], [0, 10], [zA, zB], style.building, { mat: 'facade', uvScale: 3.4 });
  b.box([-61, 61], [10, 11], [zA - 0.5, zB + 0.5], style.trim);
  b.box([-61, 61], [3.6, 4.0], [zA - 0.3, zB + 0.3], style.trim);
  b.box([-16, 16], [11, 15], [zA + 2, zB - 2], style.building);
  b.box([-17, 17], [15, 15.8], [zA + 1.5, zB - 1.5], style.trim);
  // chhatri-style kiosks on the roof corners
  for (const x of [-55, 55, -14, 14]) {
    b.box([x - 1.5, x + 1.5], [11, 13.5], [zA + 1, zA + 4], style.trim);
    b.add(new THREE.SphereGeometry(1.8, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), { color: style.trim, position: [x, 13.5, zA + 2.5] });
  }
  // lit windows / porch lamps along the station building
  for (let x = -54; x <= 54; x += 12) lights.posts.push({ x, y: 4.6, z: zOf(pf1Far) - 0.5 * buildingSide, small: true });
}

/** Wayside station: a single-storey office with a veranda and a sloping tiled roof. */
export function buildSmallBuilding(b, PLATFORMS, style, buildingSide, lights) {
  const pf1Far = PLATFORMS[0].lat[1];
  const z0 = zOf(pf1Far) - 9 * buildingSide;
  const z1 = zOf(pf1Far) - 0.6 * buildingSide;
  const [zA, zB] = [Math.min(z0, z1), Math.max(z0, z1)];
  const zFront = zOf(pf1Far) - 0.6 * buildingSide; // facing the platform
  b.box([-16, 16], [0, PLATFORM_TOP + 4.2], [zA + 2.2, zB - 0.2], style.building, { mat: 'facade', uvScale: 3.4 });
  b.box([-16.3, 16.3], [PLATFORM_TOP + 4.2, PLATFORM_TOP + 4.5], [zA + 2, zB], style.trim);
  // sloping roof in two planes
  for (const [za, zb, tilt] of [
    [zA - 0.5, (zA + zB) / 2, 0.32],
    [(zA + zB) / 2, zB + 2.4, -0.32],
  ]) {
    const w = zb - za;
    b.add(new THREE.BoxGeometry(34, 0.25, w / Math.cos(0.32)), { color: style.roof, mat: 'roof', position: [0, PLATFORM_TOP + 5.2, (za + zb) / 2], rotation: [tilt * buildingSide, 0, 0] });
  }
  // veranda posts along the platform side
  for (let x = -14; x <= 14; x += 4) b.box([x - 0.12, x + 0.12], [PLATFORM_TOP, PLATFORM_TOP + 4.2], [zFront - 0.12 + buildingSide * 0.3, zFront + 0.12 + buildingSide * 0.3], style.trim);
  // station master's board above the door
  b.box([-3, 3], [PLATFORM_TOP + 2.9, PLATFORM_TOP + 3.6], [zFront - 0.06, zFront + 0.06], '#f5c518');
  for (let x = -12; x <= 12; x += 6) lights.posts.push({ x, y: PLATFORM_TOP + 3.9, z: zFront + buildingSide * 0.4, small: true });
}


// ============================================================================
// REALISTIC station (setting `stations: 'real'`, docs/STATION_REALISM_PLAN.md)
// ============================================================================

const hashSeed = (str) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0) % 2147483647 || 1;
};

/** Chai / refreshment kiosk (as the classic station). */
function chaiStall(b, x, zm) {
  b.box([x - 2.2, x + 2.2], [PLATFORM_TOP, PLATFORM_TOP + 1.05], [zm - 1.2, zm + 1.2], '#1d487a');
  b.box([x - 2.3, x + 2.3], [PLATFORM_TOP + 1.05, PLATFORM_TOP + 1.12], [zm - 1.25, zm + 1.25], '#b4bac0');
  b.box([x - 2.4, x + 2.4], [PLATFORM_TOP + 2.35, PLATFORM_TOP + 2.45], [zm - 1.35, zm + 1.35], '#f2b528');
  for (const sx of [-2.2, 2.2]) for (const sz of [-1.2, 1.2]) b.box([x + sx - 0.04, x + sx + 0.04], [PLATFORM_TOP + 1.05, PLATFORM_TOP + 2.35], [zm + sz - 0.04, zm + sz + 0.04], '#333');
  b.cylinder({ radius: 0.22, length: 0.55, position: [x - 1.1, PLATFORM_TOP + 1.4, zm + 0.4], color: '#d09530', segments: 14 });
  b.box([x - 0.3, x + 1.6], [PLATFORM_TOP + 1.12, PLATFORM_TOP + 1.6], [zm - 0.8, zm + 0.8], '#a5cbe2', { mat: 'lamp' });
}

/** Drinking-water booth (as the classic station). */
function waterBooth(b, x, zm) {
  b.box([x - 1.6, x + 1.6], [PLATFORM_TOP, PLATFORM_TOP + 0.85], [zm - 0.8, zm + 0.8], '#235999');
  b.box([x - 1.5, x + 1.5], [PLATFORM_TOP + 0.85, PLATFORM_TOP + 0.95], [zm - 0.7, zm + 0.7], '#cfd4da');
  for (const tapX of [-0.9, 0, 0.9]) {
    b.cylinder({ radius: 0.025, length: 0.35, position: [x + tapX, PLATFORM_TOP + 1.12, zm], color: '#b0b8c0', segments: 8 });
    for (const s of [1, -1]) b.cylinder({ radius: 0.02, length: 0.12, axis: 'z', position: [x + tapX, PLATFORM_TOP + 1.25, zm + s * 0.06], color: '#b0b8c0', segments: 6 });
  }
  b.box([x - 1.4, x + 1.4], [PLATFORM_TOP + 2.1, PLATFORM_TOP + 2.45], [zm - 0.05, zm + 0.05], '#1d5e9f');
  for (const legX of [-1.3, 1.3]) b.box([x + legX - 0.03, x + legX + 0.03], [PLATFORM_TOP + 0.95, PLATFORM_TOP + 2.1], [zm - 0.03, zm + 0.03], '#444');
}

/** A sign hanging from the canopy on two rods, bottom `SIGN_CLEAR` above the platform, facing along the track. */
const SIGN_CLEAR = 2.6; // RB: hanging signs ≥ 2.5 m clear of the floor
function hangingSign(b, sign, key, x, zm, w, h) {
  const yc = PLATFORM_TOP + SIGN_CLEAR + h / 2;
  for (const s of [-1, 1]) b.box([x - 0.02, x + 0.02], [yc + h / 2, CANOPY_H], [zm + s * (w / 2 - 0.08) - 0.02, zm + s * (w / 2 - 0.08) + 0.02], '#2b2b2b');
  b.box([x - 0.03, x + 0.03], [yc - h / 2 - 0.03, yc + h / 2 + 0.03], [zm - w / 2 - 0.03, zm + w / 2 + 0.03], '#1b1b1b');
  sign(key, { w, h, pos: [x, yc, zm], rotY: Math.PI / 2, double: true, gap: 0.035 });
}

/**
 * The realistic station. `station` is a built station (buildRoute); atlas from buildSignAtlas(station).
 * → { geos, lights, board } (board: the name board on the building, already added as a sign).
 */
export function buildRealStation(station, atlas, { modelBuilding = false, separateOffice = false } = {}) {
  const b = new ModelBuilder();
  const floor = recordFloor(b);
  const lights = { tubes: [], posts: [], boards: [] };
  const layout = station.layout;
  const style = station.style;
  const PLATFORMS = layout.platforms;
  const L = station.platformEnd - station.platformStart;
  const am = amenitiesFor(station.category ?? null);
  const country = layout.building === 'hut';
  const rand = seededRandom(hashSeed(`stn:${station.id}`));
  const sign = (key, o) => addSign(b, atlas, key, o);
  const boardAspect = atlas.rects.board.w / atlas.rects.board.h;
  const fobX = L / 2 - Math.min(70, L * 0.22);
  const fobX2 = -fobX;
  const wantFob = layout.fob && am.fob !== 'none';
  const run = (FOB_DECK - PLATFORM_TOP) * 1.6; // classic FOB stair run
  const zBack = zOf(PLATFORMS[0].lat[1]);
  const zRight = Math.max(...PLATFORMS.flatMap((p) => p.lat.map(zOf)), ...layout.tracks.map((t) => zOf(t.offset) + 2));
  const trackZ = [0, -5.3, ...layout.tracks.map((t) => t.offset)].map(zOf);

  PLATFORMS.forEach((pf, i) => {
    const [x0, x1] = platformSpan(station, i);
    const Lp = x1 - x0;
    const [la, lb] = pf.lat;
    const z0 = Math.min(zOf(la), zOf(lb));
    const z1 = Math.max(zOf(la), zOf(lb));
    const zm = (z0 + z1) / 2;
    const width = z1 - z0;
    const C = Math.max(20, Math.min(layout.canopy, Lp - 60, am.canopyMax));
    const bay = (x) => -C / 2 + 5 + 10 * Math.round((x + C / 2 - 5) / 10); // centre of the canopy bay nearest x
    const inCanopy = (x, m = 3) => Math.abs(x) <= C / 2 - m;
    const reserved = [];
    const free = (x, hw) => !reserved.some(([a, c]) => x + hw > a && x - hw < c);

    // platform body, surface, coping, yellow safety line; tactile path (NSG-1/2) 1.8 m from the edge
    b.box([x0, x1], [0, PLATFORM_TOP - 0.05], [z0, z1], '#b9b1a4', { mat: 'platform', uvScale: 6 });
    b.box([x0, x1], [PLATFORM_TOP - 0.05, PLATFORM_TOP], [z0 + 0.5, z1 - 0.5], '#d9d3c8', { mat: 'platform', uvScale: 6 });
    for (const edge of [z0, z1]) {
      const inward = edge === z0 ? 1 : -1;
      b.box([x0, x1], [PLATFORM_TOP - 0.05, PLATFORM_TOP + 0.005], edge === z0 ? [z0, z0 + 0.5] : [z1 - 0.5, z1], '#e8e4da');
      const zl = edge + inward * 0.75;
      b.box([x0, x1], [PLATFORM_TOP, PLATFORM_TOP + 0.01], [zl - 0.08, zl + 0.08], '#f2c230');
      if (am.tactile && trackZ.some((tz) => Math.abs(tz - edge) < 2.5)) {
        const zt = edge + inward * 1.8;
        b.box([-C / 2, C / 2], [PLATFORM_TOP, PLATFORM_TOP + 0.012], [zt - 0.15, zt + 0.15], '#e3b22a');
      }
    }

    // canopy (a tin shelter at a country halt)
    const roofCol = country ? '#8d9499' : style.roof;
    for (let x = -C / 2; x <= C / 2 + 1e-6; x += 10) {
      b.box([x - 0.15, x + 0.15], [PLATFORM_TOP, CANOPY_H], [zm - 0.15, zm + 0.15], country ? '#5a6066' : style.canopy);
      b.box([x - 0.08, x + 0.08], [CANOPY_H - 0.6, CANOPY_H], [zm - width / 2 + 1, zm + width / 2 - 1], country ? '#5a6066' : style.canopy);
      // tertiary name boards: round, tricolour, centre 2 m above the platform, on every other post (RB 2023)
      if (Math.round((x + C / 2) / 10) % 2 === 0 && Math.abs(x) > 0.5) {
        for (const s of [-1, 1]) sign('disc', { w: 1, pos: [x, PLATFORM_TOP + 2.0, zm + s * 0.17], rotY: s > 0 ? 0 : Math.PI, double: false, disc: true });
      }
    }
    b.box([-C / 2 - 2, C / 2 + 2], [CANOPY_H, CANOPY_H + 0.18], [z0 + 0.3, z1 - 0.3], roofCol, { mat: 'roof' });
    if (!country) {
      b.box([-C / 2 - 2, C / 2 + 2], [CANOPY_H - 0.35, CANOPY_H], [z0 + 0.3, z0 + 0.45], style.trim);
      b.box([-C / 2 - 2, C / 2 + 2], [CANOPY_H - 0.35, CANOPY_H], [z1 - 0.45, z1 - 0.3], style.trim);
    }
    for (let x = -C / 2 + 5; x < C / 2; x += 10) {
      for (const zt of [z0 + 2.2, z1 - 2.2]) {
        if (country && zt !== z0 + 2.2) continue;
        b.box([x - 0.6, x + 0.6], [CANOPY_H - 0.62, CANOPY_H - 0.56], [zt - 0.05, zt + 0.05], '#f4f1e6', { mat: 'lamp' });
        lights.tubes.push({ x, y: CANOPY_H - 0.66, z: zt });
      }
    }

    // FOB stairs (and escalators) keep the platform clear around them
    if (wantFob) reserved.push([fobX - 2 - run - 1.5, fobX + 1]);
    // the secondary name board, mid-platform, parallel to the track (RB: on long platforms)
    const xs = bay(-45);
    if (inCanopy(xs, 4) && !country) {
      reserved.push([xs - 2.3, xs + 2.3]);
      const bw = Math.min(4.2, width - 1.4);
      const bh = bw / boardAspect;
      for (const s of [-1, 1]) b.box([xs + s * (bw / 2 - 0.2) - 0.05, xs + s * (bw / 2 - 0.2) + 0.05], [PLATFORM_TOP, PLATFORM_TOP + 2.45 + bh], [zm - 0.05, zm + 0.05], '#2d2d2d');
      sign('board', { w: bw, h: bh, pos: [xs, PLATFORM_TOP + 2.45 + bh / 2, zm], rotY: 0, double: true, gap: 0.03 });
    }
    // food stall with the station's own dish (cited), else the chai stall; water booths / hand pump by category
    if (!country) {
      const sx = bay(-25);
      if (station.food) {
        chaiStall(b, sx, zm);
        floor.stalls.push({ x: sx, z: zm });
        b.box([sx - 1.7, sx - 1.6], [PLATFORM_TOP + 2.45, PLATFORM_TOP + 3.4], [zm - 0.05, zm + 0.05], '#333');
        b.box([sx + 1.6, sx + 1.7], [PLATFORM_TOP + 2.45, PLATFORM_TOP + 3.4], [zm - 0.05, zm + 0.05], '#333');
        sign('food', { w: 3.4, h: 0.85, pos: [sx, PLATFORM_TOP + 2.95, zm], rotY: 0, double: true, gap: 0.03 });
      } else {
        chaiStall(b, sx, zm);
        floor.stalls.push({ x: sx, z: zm });
      }
      reserved.push([sx - 2.7, sx + 2.7]);
      for (const wx of [35, -75].slice(0, am.waterBooths)) {
        const x = bay(wx);
        if (!inCanopy(x, 4) || !free(x, 1.8)) continue;
        waterBooth(b, x, zm);
        reserved.push([x - 1.9, x + 1.9]);
      }
    } else {
      const x = bay(5);
      handPump(b, x, zm);
      reserved.push([x - 1, x + 1]);
    }
    // benches between the canopy posts, as many as the category's seats need (scaled)
    for (let x = -C / 2 + 5; x < C / 2; x += am.benchEvery) {
      if (!free(x, 1.2)) continue;
      floor.seats.push({ x, z: zm });
      b.box([x - 1.1, x - 0.95], [PLATFORM_TOP, PLATFORM_TOP + 0.85], [zm - 0.35, zm + 0.35], '#6e1f1f');
      b.box([x + 0.95, x + 1.1], [PLATFORM_TOP, PLATFORM_TOP + 0.85], [zm - 0.35, zm + 0.35], '#6e1f1f');
      b.box([x - 0.95, x + 0.95], [PLATFORM_TOP + 0.42, PLATFORM_TOP + 0.47], [zm - 0.32, zm + 0.32], '#ab6b34');
      b.box([x - 0.95, x + 0.95], [PLATFORM_TOP + 0.65, PLATFORM_TOP + 0.82], [zm - 0.05, zm + 0.05], '#ab6b34');
    }
    // coach guidance display boards (NSG-1–3: electronic train indicators)
    if (am.indicators) {
      for (let x = -C / 2 + 18; x < C / 2; x += 24) {
        b.box([x - 0.03, x + 0.03], [CANOPY_H - 1.1, CANOPY_H], [zm - 0.4, zm - 0.35], '#222');
        b.box([x - 0.03, x + 0.03], [CANOPY_H - 1.1, CANOPY_H], [zm + 0.35, zm + 0.4], '#222');
        b.box([x - 0.45, x + 0.45], [CANOPY_H - 1.42, CANOPY_H - 1.1], [zm - 0.7, zm + 0.7], '#141414');
        b.box([x - 0.43, x + 0.43], [CANOPY_H - 1.4, CANOPY_H - 1.12], [zm - 0.72, zm - 0.69], '#ff9500', { mat: 'lamp' });
        b.box([x - 0.43, x + 0.43], [CANOPY_H - 1.4, CANOPY_H - 1.12], [zm + 0.69, zm + 0.72], '#ff9500', { mat: 'lamp' });
        lights.boards.push({ x, y: CANOPY_H - 1.26, z: zm - 0.78 }, { x, y: CANOPY_H - 1.26, z: zm + 0.78 });
      }
    }
    // CCTV domes along the canopy fascia (NSG-1/2)
    if (am.cctv) {
      for (let x = -C / 2 + 20; x < C / 2; x += 40) {
        for (const zc of [z0 + 0.9, z1 - 0.9]) {
          b.box([x - 0.05, x + 0.05], [CANOPY_H - 0.5, CANOPY_H], [zc - 0.05, zc + 0.05], '#333');
          b.add(new THREE.SphereGeometry(0.12, 8, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), { color: '#1d1d1d', position: [x, CANOPY_H - 0.5, zc] });
        }
      }
    }
    // platform clock (as classic)
    if (!country) {
      b.cylinder({ radius: 0.45, length: 0.16, axis: 'x', position: [0, CANOPY_H - 1.15, zm], color: '#f8f8f4', segments: 24 });
      b.cylinder({ radius: 0.48, length: 0.12, axis: 'x', position: [0, CANOPY_H - 1.15, zm], color: '#1a1a1a', segments: 24 });
      b.box([-0.02, 0.02], [CANOPY_H - 0.7, CANOPY_H], [zm - 0.03, zm + 0.03], '#222');
      for (const s of [-1, 1]) sign('clock', { w: 0.86, pos: [s * 0.085, CANOPY_H - 1.15, zm], rotY: (s * Math.PI) / 2, double: false, disc: true });
    }
    // platform number boards, 25 × 25 in, hanging under the canopy every 100 m (RB 2023)
    const numberXs = [];
    for (let k = 0; ; k++) {
      const x = bay(-C / 2 + 30 + 100 * k);
      if (x > C / 2 - 5) break;
      numberXs.push(x);
      hangingSign(b, sign, atlas.rects.pf[pf.id], x, zm, 0.635, 0.635);
    }
    // direction signs (RB colour codes): Way Out on every platform near the FOB; on PF1 also Waiting Hall and Booking
    const dir = i === 0 ? [['way', -15], ['wait', 15], ['book', 45]] : wantFob ? [['way', fobX - 25]] : [];
    for (const [key, at] of dir) {
      let x = bay(at);
      if (numberXs.includes(x)) x += 10;
      if (inCanopy(x, 5)) hangingSign(b, sign, key, x, zm, 1.6, 0.4);
    }
    // lamp posts beyond the canopy, with a tertiary board on each; none where the end boards stand
    for (let x = x0 + 12; x < x1; x += 24) {
      if (Math.abs(x) < C / 2 + 3 || x > x1 - 9) continue;
      b.box([x - 0.08, x + 0.08], [PLATFORM_TOP, PLATFORM_TOP + 5.2], [zm - 0.08, zm + 0.08], '#5b6066');
      b.box([x - 0.25, x + 0.25], [PLATFORM_TOP + 5.1, PLATFORM_TOP + 5.3], [zm - 0.5, zm + 0.5], '#e9e6dc', { mat: 'lamp' });
      lights.posts.push({ x, y: PLATFORM_TOP + 5.0, z: zm });
      for (const s of [-1, 1]) sign('disc', { w: 1, pos: [x, PLATFORM_TOP + 2.0, zm + s * 0.1], rotY: s > 0 ? 0 : Math.PI, double: false, disc: true });
    }
    // primary name boards at both ends of the platform, at right angles to the track (RB 2023)
    const bw = Math.min(4.2, width - 1.4);
    const bh = bw / boardAspect;
    for (const xe of [x0 + 5, x1 - 5]) {
      for (const s of [-1, 1]) b.box([xe - 0.05, xe + 0.05], [PLATFORM_TOP, PLATFORM_TOP + 2.45 + bh], [zm + s * (bw / 2 - 0.15) - 0.05, zm + s * (bw / 2 - 0.15) + 0.05], '#2d2d2d');
      sign('board', { w: bw, h: bh, pos: [xe, PLATFORM_TOP + 2.45 + bh / 2, zm], rotY: Math.PI / 2, double: true, gap: 0.03 });
    }
  });

  // ---- foot-over-bridge: covered / open by category; escalators at NSG-1–3
  if (wantFob) {
    const allLat = PLATFORMS.flatMap((p) => p.lat);
    const zMin = zOf(Math.max(...allLat)) - 2;
    const zMax = zOf(Math.min(...allLat)) + 1;
    b.box([fobX - 2, fobX + 2], [FOB_DECK, FOB_DECK + 0.4], [zMin, zMax], '#c9c2b4');
    b.box([fobX - 2, fobX + 2], [FOB_DECK + 0.4, FOB_DECK + 1.5], [zMin, zMin + 0.12], '#d8d0c0');
    b.box([fobX - 2, fobX + 2], [FOB_DECK + 0.4, FOB_DECK + 1.5], [zMax - 0.12, zMax], '#d8d0c0');
    if (am.fob === 'covered') b.box([fobX - 2.3, fobX + 2.3], [FOB_DECK + 3.0, FOB_DECK + 3.15], [zMin, zMax], style.roof, { mat: 'roof' });
    for (const pf of PLATFORMS) {
      const zm = (zOf(pf.lat[0]) + zOf(pf.lat[1])) / 2;
      b.box([fobX - 0.3, fobX + 0.3], [PLATFORM_TOP, FOB_DECK], [zm - 0.3, zm + 0.3], style.canopy);
      const len = Math.hypot(run, FOB_DECK - PLATFORM_TOP);
      floor.blocks.push([fobX - 2 - run, fobX - 1.7, zm + 0.5, zm + 2.7]);
      b.add(new THREE.BoxGeometry(len, 0.3, 2.2), { color: '#bfb7a8', position: [fobX - 2 - run / 2, (PLATFORM_TOP + FOB_DECK) / 2, zm + 1.6], rotation: [0, 0, Math.atan2(FOB_DECK - PLATFORM_TOP, run)] });
      if (am.escalators && Math.abs(pf.lat[1] - pf.lat[0]) >= 7.5) {
        escalator(b, fobX - 2, zm - 1.7, FOB_DECK);
        floor.blocks.push([fobX - 3 - (FOB_DECK - PLATFORM_TOP) * 1.73, fobX - 1, zm - 2.5, zm - 0.9]);
      }
    }
  }

  // ---- buildings: signature (S3/S4), else the grand block / wayside office / country hut
  const platformZs = PLATFORMS.map((p) => (zOf(p.lat[0]) + zOf(p.lat[1])) / 2);
  const ctx = { b, station, style, lights, L, zBack, zRight, fobX, fobX2, sign, platformZs };
  const sig = layout.building === 'grand' ? buildSignature(ctx) : null;
  let officeGeos = null;
  let board = null;
  if (sig) board = sig.board;
  else if (layout.building === 'grand') {
    buildGrandBuilding(b, PLATFORMS, style, 1, lights);
    board = { x: 0, y: 7.2, z: zBack - 1 + 0.04, w: 16 };
  } else if (country) {
    buildHut(b, zBack, style, lights);
    board = { x: 0, y: PLATFORM_TOP + 2.6, z: zBack - 1 + 0.07, w: 2.6 };
  } else {
    if (!modelBuilding) {
      if (separateOffice) {
        const ob = new ModelBuilder();
        buildSmallBuilding(ob, PLATFORMS, style, 1, lights);
        officeGeos = ob.build();
      } else {
        buildSmallBuilding(b, PLATFORMS, style, 1, lights);
      }
    }
    board = { x: 0, y: PLATFORM_TOP + 5.6, z: zBack - 0.4, w: 7 };
  }
  if (board) sign('board', { w: board.w, h: board.w / boardAspect, pos: [board.x, board.y, board.z], rotY: 0, double: false });
  if (station.signature === 'vijayawada') buildLongFob(ctx);

  // ---- Igatpuri: brake-power-test board for trains leaving towards the ghat (game wording)
  if (station.signature === 'igatpuri' && station.ghatEnd) {
    const x = station.ghatEnd * (L / 2 + 12);
    b.box([x - 0.06, x + 0.06], [0, 3.4], [-3.26, -3.14], '#2d2d2d');
    sign('brake', { w: 1.8, h: 0.9, pos: [x - station.ghatEnd * 0.08, 3.6, -3.2], rotY: station.ghatEnd > 0 ? -Math.PI / 2 : Math.PI / 2, double: false });
  }

  // ---- sheds, workshops and the stabling yard (S5)
  if (layout.building === 'grand') buildYardAndSheds(ctx, rand);

  return { geos: b.build(), officeGeos, lights, clockTower: sig?.clockTower ?? null, floor };
}
