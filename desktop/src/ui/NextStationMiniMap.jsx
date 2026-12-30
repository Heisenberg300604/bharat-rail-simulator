// GTA V / Google Maps style tilted 2.5D vector minimap (toggleable with T).
// Pure 2D HTML5 Canvas at >=2x DPR (zero WebGL pass, zero CSS blur, zero purple):
// - Calibrated Close / Map / Wide camera presets (H=220 baseline, zero sky even on -1/37 grades)
// - Grade-neutral ground projection + viewport-edge clipped cyan next-station chevron
// - Consistent corridor lateral scaling (latScale) keeping tracks, turnouts, platforms,
//   bridges, crossings, OHE masts, and hooded signals cleanly separated
// - Unified live 2.5D consist rendering for player train, game.aiTrains & game.extraAi
// - Strict 3-pass pipeline (Pass 1 static ground/shadows, Pass 2 depth-sorted 3D queue,
//   Pass 3 screen-space overlays) driven by a direct game-store rAF loop (zero React churn)
import { memo, useEffect, useRef } from 'react';
import { COACH_TYPES, firstCoachGap, locoLength, playerConsist, ROUTE } from '../game/config/gameConfig.js';
import { game, richWorldOn } from '../game/state/gameStore.js';
import { terrain } from '../game/world/terrain.js';
import { branchLines, crossoverLines, downLine, extraLines, lines, mainLine } from '../game/world/trackLayout.js';
import { DOWN_LINE_OFFSET } from '../game/routes/stationLayouts.js';
import { crossRoadSpan, highwayOffset, roadClearance, ROAD_END_VEER } from '../game/world/roadLayout.js';
import { activeOffsetAt } from '../game/simulation/turnouts.js';

const CANVAS_W = 302;
const CANVAS_H = 176;
const BASE_H = 220;

// Matching TrackRoute.jsx OHE placement constants (avoids importing Three.js here).
const OHE_SPACING = 60;
const OHE_MAST_H = 7.2;
const OHE_ARM_H = 5.5;
const OHE_BOOM_H = 6.6;

// Single fixed low chase camera (H=220 baseline, zero sky even on -1/37 grades):
// 24.6 deg tilt, ~68 m (~3 coaches) behind nose, ~550 m ahead to top edge, ~8.4 px air gap.
export const CHASE_CAM = {
  camFwd: -125,
  camH: 68,
  pitch: 0.43, // 24.6 deg
  focal: 275,
  cy: 94,
  ahead: 760,
  behind: 160,
  latScale: 1.85,
};

export const CHASE_SPACING = {
  latScale: 1.85,
  ballastHalfW: 3.45,
  sleeperHalfW: 2.4,
  railHalfW: 1.65,
  gpsHalfW: 1.9,
  carHalfW: 2.75,
  shadowOffX: 0.45,
  oheClear: 4.9,
  sigClear: 6.2,
  platEdge: 3.25,
  bridgePad: 5.2,
  tieStep: 7.5,
  minGapM: 0.95,
  drawSleepers: true,
  drawOhe: true,
};

const TERRAIN_LATS = [-720, -500, -340, -225, -145, -88, -48, -22, 0, 22, 48, 88, 145, 225, 340, 500, 720];
const MAP_CACHE = new Map();

// Reusable module-level depth queue (avoids per-frame array allocation).
const drawQueue = [];
const scratchSample = {};
const scratchSampleB = {};

// Tasteful Google Maps dark-mode land-cover shades (matte, low-saturation, zero wireframe).
const BIOME_TINT = {
  plains: { base: [32, 39, 47], green: [31, 50, 44], urban: [42, 48, 59], high: [58, 66, 76], low: [22, 28, 35] },
  konkan: { base: [36, 38, 44], green: [31, 52, 43], urban: [44, 48, 58], high: [64, 68, 76], low: [23, 28, 35] },
  ghats: { base: [33, 41, 45], green: [29, 53, 42], urban: [41, 49, 56], high: [66, 73, 81], low: [21, 29, 34] },
  bengal: { base: [30, 40, 46], green: [29, 52, 46], urban: [41, 48, 58], high: [55, 65, 74], low: [20, 29, 36] },
  coastal: { base: [33, 40, 48], green: [32, 49, 46], urban: [43, 50, 60], high: [58, 67, 76], low: [22, 30, 38] },
};

// Fleet liveries & body profiles (aligned with gameConfig.js & Train.jsx).
const LOCO_PALETTES = {
  vb: { body: '#f8fafc', side: '#cbd5e1', roof: '#e2e8f0', stripe: '#0284c7', glass: '#0f172a', noseStyle: 'taper', len: 23.54, h: 3.9, hasPanto: false },
  vbOrange: { body: '#f97316', side: '#c2410c', roof: '#f1f5f9', stripe: '#334155', glass: '#0f172a', noseStyle: 'taper', len: 23.54, h: 3.9, hasPanto: false },
  wap7: { body: '#f8fafc', side: '#cbd5e1', roof: '#94a3b8', stripe: '#dc2626', glass: '#0f172a', noseStyle: 'box', len: 20.56, h: 4.1, hasPanto: true },
  wap5: { body: '#f8fafc', side: '#cbd5e1', roof: '#94a3b8', stripe: '#b91c1c', glass: '#0f172a', noseStyle: 'taper', len: 18.2, h: 4.1, hasPanto: true },
  wap4: { body: '#b91c1c', side: '#7f1d1d', roof: '#94a3b8', stripe: '#fef08a', glass: '#0f172a', noseStyle: 'box', len: 18.75, h: 4.1, hasPanto: true },
  wag9: { body: '#15803d', side: '#14532d', roof: '#94a3b8', stripe: '#facc15', glass: '#0f172a', noseStyle: 'box', len: 20.56, h: 4.1, hasPanto: true },
  wcam1: { body: '#1d4ed8', side: '#1e3a8a', roof: '#cbd5e1', stripe: '#fef3c7', glass: '#0f172a', noseStyle: 'box', len: 18.28, h: 4.1, hasPanto: true },
  wdm3d: { body: '#ea580c', side: '#9a3412', roof: '#475569', stripe: '#f8fafc', glass: '#0f172a', noseStyle: 'hood', len: 18.65, h: 3.9, hasPanto: false },
};

const COACH_PALETTES = {
  vandeBharat: { body: '#f8fafc', side: '#cbd5e1', roof: '#e2e8f0', stripe: '#0284c7', len: 23.54, gap: 0.46, h: 3.9, vestibule: true },
  vandeBharatOrange: { body: '#f97316', side: '#c2410c', roof: '#f8fafc', stripe: '#334155', len: 23.54, gap: 0.46, h: 3.9, vestibule: true },
  lhb: { body: '#dc2626', side: '#991b1b', roof: '#cbd5e1', stripe: '#e2e8f0', len: 23.54, gap: 0.5, h: 3.8 },
  rajdhani: { body: '#dc2626', side: '#991b1b', roof: '#cbd5e1', stripe: '#f8fafc', len: 23.54, gap: 0.5, h: 3.8 },
  lhbBlue: { body: '#0284c7', side: '#0369a1', roof: '#cbd5e1', stripe: '#e0f2fe', len: 23.54, gap: 0.5, h: 3.8 },
  shatabdi: { body: '#0284c7', side: '#0369a1', roof: '#cbd5e1', stripe: '#e0f2fe', len: 23.54, gap: 0.5, h: 3.8 },
  humsafar: { body: '#0d9488', side: '#115e59', roof: '#cbd5e1', stripe: '#ccfbf1', len: 23.54, gap: 0.5, h: 3.8 },
  tejas: { body: '#d97706', side: '#92400e', roof: '#e2e8f0', stripe: '#7c2d12', len: 23.54, gap: 0.5, h: 3.8 },
  duronto: { body: '#16a34a', side: '#166534', roof: '#cbd5e1', stripe: '#facc15', len: 23.54, gap: 0.5, h: 3.8 },
  icfBlue: { body: '#1d4ed8', side: '#1e3a8a', roof: '#94a3b8', stripe: '#93c5fd', len: 21.34, gap: 0.7, h: 3.8 },
  icfBrick: { body: '#991b1b', side: '#7f1d1d', roof: '#94a3b8', stripe: '#fecaca', len: 21.34, gap: 0.7, h: 3.8 },
  icfUtkrisht: { body: '#d6c7a1', side: '#a39168', roof: '#cbd5e1', stripe: '#881337', len: 21.34, gap: 0.7, h: 3.8 },
  boxn: { body: '#334155', side: '#1e293b', roof: '#1e293b', stripe: '#64748b', len: 10.71, gap: 0.3, h: 3.1, openTop: true },
  bcna: { body: '#9a3412', side: '#431407', roof: '#7c2d12', stripe: '#ea580c', len: 16.89, gap: 0.3, h: 3.5 },
  btpn: { body: '#cbd5e1', side: '#64748b', roof: '#e2e8f0', stripe: '#475569', len: 12.42, gap: 0.25, h: 3.4, tank: true },
  bvzi: { body: '#b91c1c', side: '#7f1d1d', roof: '#94a3b8', stripe: '#facc15', len: 10.34, gap: 0.3, h: 3.4 },
};

const SIGNAL_COLORS = {
  red: '#ef4444',
  yellow: '#f59e0b',
  yy: '#facc15',
  green: '#22c55e',
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a, b, t) => {
  const k = clamp(t, 0, 1);
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)},${Math.round(a[1] + (b[1] - a[1]) * k)},${Math.round(a[2] + (b[2] - a[2]) * k)})`;
};

function fmtDist(m) {
  if (!Number.isFinite(m)) return '—';
  if (Math.abs(m) >= 1000) return `${(m / 1000).toFixed(2)} km`;
  return `${Math.max(0, Math.round(m))} m`;
}

function inRanges(ranges, s) {
  for (let i = 0; i < (ranges?.length ?? 0); i++) {
    const r = ranges[i];
    if (s >= r.from - 6 && s <= r.to + 6) return true;
  }
  return false;
}

function drawQuad(ctx, p0, p1, p2, p3) {
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.closePath();
  ctx.fill();
}

function fillPoly(ctx, pts, fill, stroke = null, lw = 0.7) {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function buildMapBuildings(route, t) {
  const list = [];
  let seed = route.id.length * 919 + 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const addFootprint = (s, lat, w, l, h) => {
    if (s < 20 || s > route.length - 20) return;
    if (roadClearance(s, lat, Math.max(w, l) * 0.5) < 4) return;
    if (t?.underwater?.(s, lat)) return;
    list.push({ s, lat, w, l, h });
  };

  // Dense urban blocks around stations & villages.
  const stationCenters = (route.stations ?? []).map((st) => (st.platformStart + st.platformEnd) * 0.5);
  const villageCenters = route.scenery?.villages ?? [];
  const clusters = [
    ...stationCenters.map((s) => ({ s, spread: 580, count: 36, minLat: 52, maxLat: 260 })),
    ...villageCenters.map((s) => ({ s, spread: 360, count: 22, minLat: 52, maxLat: 220 })),
  ];
  for (const cl of clusters) {
    for (let i = 0; i < cl.count; i++) {
      const side = rand() < 0.5 ? 1 : -1;
      const s = cl.s + (rand() - 0.5) * cl.spread * 2;
      const lat = side * (cl.minLat + rand() * (cl.maxLat - cl.minLat));
      addFootprint(s, lat, 18 + rand() * 30, 20 + rand() * 40, 10 + rand() * 26);
    }
  }

  // Open-line highway frontage & countryside compounds (matches Rich scenery along the whole route).
  const road = route.road;
  for (let s = 140; s < route.length - 140; s += 135) {
    if (inRanges(route.tunnels, s) || inRanges(route.bridges, s)) continue;
    const nearHub =
      stationCenters.some((c) => Math.abs(c - s) < 520) ||
      villageCenters.some((c) => Math.abs(c - s) < 300);
    if (nearHub) continue;
    // Left / highway side structures
    if (road && s > road.from && s < road.to) {
      const rLat = highwayOffset(s);
      if (rand() < 0.8) {
        addFootprint(s + (rand() - 0.5) * 60, rLat + 18 + rand() * 42, 16 + rand() * 24, 18 + rand() * 34, 8 + rand() * 20);
      }
      if (rand() < 0.55) {
        addFootprint(s + (rand() - 0.5) * 70, rLat + 68 + rand() * 75, 22 + rand() * 30, 24 + rand() * 42, 7 + rand() * 18);
      }
    } else if (rand() < 0.6) {
      addFootprint(s + (rand() - 0.5) * 65, 58 + rand() * 105, 16 + rand() * 26, 18 + rand() * 34, 7 + rand() * 16);
    }
    // Right / down-side sparse sheds, farms & town edge blocks
    if (rand() < 0.72) {
      addFootprint(s + (rand() - 0.5) * 65, -(56 + rand() * 98), 16 + rand() * 26, 18 + rand() * 34, 7 + rand() * 18);
    }
  }
  return list;
}

function hash2(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function buildZoneCenters(route) {
  return {
    stations: (route.stations ?? []).map((st) => (st.platformStart + st.platformEnd) * 0.5),
    villages: route.scenery?.villages ?? [],
  };
}

function buildStationZones(route) {
  return (route.stations ?? []).map((st) => {
    const yard = lines.filter((l) => l.id.startsWith(`${st.id}-`));
    const lats = (st.layout?.platforms ?? []).flatMap((pf) => pf.lat);
    const trackOffsets = [0, ...(st.layout?.tracks ?? []).map((tr) => tr.offset)];
    if (route.double) trackOffsets.push(DOWN_LINE_OFFSET);
    return {
      stationId: st.id,
      from: Math.max(0, Math.min(st.platformStart - 30, ...yard.map((l) => l.from))),
      to: Math.max(st.platformEnd + 30, ...yard.map((l) => l.to)),
      farRaw: Math.min(...lats, ...trackOffsets),
      nearRaw: Math.max(...lats, ...trackOffsets),
      minTrackRaw: Math.min(...trackOffsets),
      maxTrackRaw: Math.max(...trackOffsets),
    };
  });
}

function getMapData(route) {
  if (!route || !terrain) return null;
  const cached = MAP_CACHE.get(route.id);
  if (cached && cached.terrain === terrain) return cached;

  const stepS = route.length > 26000 ? 52 : route.length > 14000 ? 38 : 28;
  const nRows = Math.ceil(route.length / stepS) + 1;
  const nCols = TERRAIN_LATS.length;
  const palette = BIOME_TINT[route.scenery?.biome] ?? BIOME_TINT.plains;
  const centers = buildZoneCenters(route);

  const sampleRows = new Array(nRows);
  const pt = {};
  for (let r = 0; r < nRows; r++) {
    const s = Math.min(route.length, r * stepS);
    const ctxT = terrain.row(s);
    const ty = ctxT.ty;
    route.geometry.sample(s, pt);
    const cols = new Array(nCols);
    for (let c = 0; c < nCols; c++) {
      const lat = TERRAIN_LATS[c];
      const h = terrain.naturalAt(ctxT, lat);
      const wet = terrain.underwaterAt(ctxT, lat);
      // Store grade-neutral world ground coordinates (dh = 0 in projection) so steep grades never expose sky.
      cols[c] = { wx: pt.x + pt.lx * lat, wz: pt.z + pt.lz * lat, dh: h - ty, wet };
    }
    sampleRows[r] = { s, cols };
  }

  const rows = new Array(nRows - 1);
  for (let r = 0; r < nRows - 1; r++) {
    const a = sampleRows[r].cols;
    const b = sampleRows[r + 1].cols;
    const sMid = (sampleRows[r].s + sampleRows[r + 1].s) * 0.5;
    const inStation = centers.stations.some((cs) => Math.abs(cs - sMid) < 620);
    const inVillage = centers.villages.some((cv) => Math.abs(cv - sMid) < 380);
    const cells = new Array(nCols - 1);
    for (let c = 0; c < nCols - 1; c++) {
      const p0 = a[c];
      const p1 = a[c + 1];
      const p2 = b[c + 1];
      const p3 = b[c];
      const wetCount = (p0.wet ? 1 : 0) + (p1.wet ? 1 : 0) + (p2.wet ? 1 : 0) + (p3.wet ? 1 : 0);
      let color;
      if (wetCount >= 2) {
        color = wetCount === 4 ? '#113c5c' : '#1b557c';
      } else {
        const dh = (p0.dh + p1.dh + p2.dh + p3.dh) * 0.25;
        const slope = Math.abs(p1.dh - p0.dh) + Math.abs(p3.dh - p0.dh);
        const latMid = (TERRAIN_LATS[c] + TERRAIN_LATS[c + 1]) * 0.5;
        const cellH = hash2(Math.floor(sMid / 150), Math.floor((latMid + 1000) / 110));
        if (dh > 2.5) {
          color = mix(palette.base, palette.high, dh / 28);
        } else if (dh < -2.5) {
          color = mix(palette.base, palette.low, -dh / 16);
        } else if (inStation || inVillage) {
          color = cellH > 0.35 ? mix(palette.base, palette.urban, 0.9) : mix(palette.base, palette.green, 0.55);
        } else if (Math.abs(latMid) > 22) {
          // Organic dark-atlas fields & green belt parcels (no repeating wireframe grid).
          color = cellH > 0.58 ? mix(palette.base, palette.green, 0.85) : cellH < 0.28 ? mix(palette.base, palette.urban, 0.45) : mix(palette.base, palette.green, 0.28);
        } else {
          color = mix(palette.base, palette.low, 0.25);
        }
        if (slope > 3.5) color = mix(palette.base, palette.high, clamp(slope / 24, 0.25, 0.72));
      }
      cells[c] = {
        p0x: p0.wx,
        p0z: p0.wz,
        p1x: p1.wx,
        p1z: p1.wz,
        p2x: p2.wx,
        p2z: p2.wz,
        p3x: p3.wx,
        p3z: p3.wz,
        color,
      };
    }
    rows[r] = { sMid, cells };
  }

  const data = {
    terrain,
    rows,
    stepS,
    buildings: buildMapBuildings(route, terrain),
    zones: buildStationZones(route),
    centers,
  };
  if (MAP_CACHE.size > 6) MAP_CACHE.delete(MAP_CACHE.keys().next().value);
  MAP_CACHE.set(route.id, data);
  return data;
}

/**
 * Exact viewport-edge intersection for the next-station marker/chevron.
 * Walks forward along playerLine and clips against the padded canvas rect.
 */
function resolveNextStationMarker({
  playerS,
  nextStationS,
  sMax,
  getPlayerTrackOffset,
  projectTrackPoint,
  W,
  H,
  stepM = 16,
  padX = 18,
  padTop = 14,
  padBot = 16,
}) {
  const minX = padX;
  const maxX = W - padX;
  const minY = padTop;
  const maxY = H - padBot;
  const inside = (p) => p && p.z > 8 && p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;

  if (nextStationS <= sMax) {
    const pStn = projectTrackPoint(nextStationS, getPlayerTrackOffset(nextStationS), 0);
    if (inside(pStn)) return { x: pStn.x, y: pStn.y, angle: -Math.PI / 2, onScreen: true };
  }

  const limitS = Math.min(nextStationS, sMax);
  let prevP = projectTrackPoint(playerS, getPlayerTrackOffset(playerS), 0);
  if (!prevP) return null;

  for (let s = playerS + stepM; s <= limitS + stepM; s += stepM) {
    const sc = Math.min(s, limitS);
    const currP = projectTrackPoint(sc, getPlayerTrackOffset(sc), 0);
    if (!currP || currP.z <= 8 || !inside(currP)) {
      if (!currP || currP.z <= 8) {
        return { x: clamp(prevP.x, minX, maxX), y: minY, angle: -Math.PI / 2, onScreen: false };
      }
      const dx = currP.x - prevP.x;
      const dy = currP.y - prevP.y;
      let tBest = 1;
      if (dy < -1e-4 && currP.y < minY) tBest = Math.min(tBest, (minY - prevP.y) / dy);
      if (dy > 1e-4 && currP.y > maxY) tBest = Math.min(tBest, (maxY - prevP.y) / dy);
      if (dx < -1e-4 && currP.x < minX) tBest = Math.min(tBest, (minX - prevP.x) / dx);
      if (dx > 1e-4 && currP.x > maxX) tBest = Math.min(tBest, (maxX - prevP.x) / dx);
      tBest = clamp(tBest, 0, 1);
      return {
        x: prevP.x + dx * tBest,
        y: prevP.y + dy * tBest,
        angle: Math.atan2(dy, dx),
        onScreen: false,
      };
    }
    prevP = currP;
    if (sc >= limitS) break;
  }
  return null;
}

/** Normalize player or AI train specs into ordered individual vehicles. */
function buildConsistCars({ locoId, coachType, coachLivery, coachCount, rearCab = null, brakeVan = null }) {
  const loco = LOCO_PALETTES[locoId] ?? LOCO_PALETTES.wap7;
  const ct = COACH_TYPES[coachType] ?? COACH_TYPES.lhb;
  const coach = COACH_PALETTES[coachLivery] ?? COACH_PALETTES[coachType] ?? COACH_PALETTES.lhb;
  const lLen = locoLength(locoId) || loco.len;
  const cLen = ct.length || coach.len;
  const leadGap = firstCoachGap(locoId, coachType);
  const cGap = ct.gap ?? coach.gap ?? 0.5;
  const count = Math.max(0, coachCount ?? 0);
  const isEmu = !!rearCab;
  const cars = [];

  cars.push({
    ...loco,
    len: lLen,
    gap: count > 0 || rearCab || brakeVan ? leadGap : 0,
    role: 'lead',
    vestibule: isEmu,
  });

  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1 && !rearCab && !brakeVan;
    cars.push({
      ...coach,
      len: cLen,
      gap: isLast ? 0 : cGap,
      role: isLast ? 'tail' : 'mid',
      hasPanto: isEmu && (i === 1 || i === count - 2),
      vestibule: isEmu,
    });
  }

  if (rearCab) {
    const rPal = LOCO_PALETTES[rearCab] ?? loco;
    cars.push({
      ...rPal,
      len: locoLength(rearCab) || rPal.len,
      gap: 0,
      role: 'tail',
      hasPanto: false,
      vestibule: true,
    });
  } else if (brakeVan) {
    const bv = COACH_PALETTES[brakeVan] ?? COACH_PALETTES.bvzi;
    cars.push({
      ...bv,
      len: COACH_TYPES[brakeVan]?.length ?? bv.len,
      gap: 0,
      role: 'tail',
    });
  }

  return cars;
}

function enqueueTrainConsist(queue, {
  headS,
  dir,
  getTrackOffset,
  cars,
  sMin,
  sMax,
  spacing,
  projectTrackPoint,
  headlight = false,
  isPlayer = false,
}) {
  let curS = headS;
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    const frontS = curS;
    const backS = curS - dir * car.len;
    const gapM = car.gap > 0 ? Math.max(car.gap, spacing.minGapM) : 0;
    curS = backS - dir * gapM;

    const segMin = Math.min(frontS, backS);
    const segMax = Math.max(frontS, backS);
    if (segMax < sMin - 30 || segMin > sMax + 30) continue;

    const midS = 0.5 * (frontS + backS);
    const latM = getTrackOffset(midS);
    const midP = projectTrackPoint(midS, latM, car.h * 0.5);
    if (!midP || midP.z <= 8) continue;

    queue.push({
      kind: 'car',
      sortZ: midP.z,
      frontS,
      backS,
      dir,
      car,
      getTrackOffset,
      isPlayer,
      headlight,
      halfW: spacing.carHalfW,
    });
  }
}

function drawCorridorStrip(ctx, s0, s1, lat0, lat1, yOff, step, projectTrackPoint, fill, stroke = null) {
  if (s1 <= s0) return;
  const steps = Math.max(1, Math.ceil((s1 - s0) / step));
  const left = [];
  const right = [];
  for (let i = 0; i <= steps; i++) {
    const s = s0 + ((s1 - s0) * i) / steps;
    const pL = projectTrackPoint(s, lat0, yOff);
    const pR = projectTrackPoint(s, lat1, yOff);
    if (pL && pR) {
      left.push(pL);
      right.push(pR);
    }
  }
  if (left.length >= 2) fillPoly(ctx, [...left, ...right.reverse()], fill, stroke, 0.7);
}

function drawScaledLineStrip(ctx, line, sMin, sMax, halfW, latScale, yOff, step, projectTrackPoint, fill, stroke = null) {
  const from = Math.max(sMin, line.from);
  const to = Math.min(sMax, line.to);
  if (to <= from) return;
  const steps = Math.max(1, Math.ceil((to - from) / step));
  const left = [];
  const right = [];
  for (let i = 0; i <= steps; i++) {
    const s = from + ((to - from) * i) / steps;
    const o = line.offsetAt(s) * latScale;
    const pL = projectTrackPoint(s, o + halfW, yOff);
    const pR = projectTrackPoint(s, o - halfW, yOff);
    if (pL && pR) {
      left.push(pL);
      right.push(pR);
    }
  }
  if (left.length >= 2) fillPoly(ctx, [...left, ...right.reverse()], fill, stroke, 0.65);
}

function traceScaledOffsetLine(ctx, offsetAt, from, to, latOff, latScale, yOff, step, projectTrackPoint) {
  if (to <= from) return false;
  ctx.beginPath();
  let down = false;
  let any = false;
  for (let s = from; s <= to + 0.01; s += step) {
    const cs = Math.min(to, s);
    const p = projectTrackPoint(cs, offsetAt(cs) * latScale + latOff, yOff);
    if (!p) down = false;
    else if (!down) {
      ctx.moveTo(p.x, p.y);
      down = true;
      any = true;
    } else {
      ctx.lineTo(p.x, p.y);
      any = true;
    }
    if (cs === to) break;
  }
  return any;
}

function drawTrackCorridor(ctx, line, sMin, sMax, step, spacing, railColor, projectTrackPoint) {
  if (!line || line.to <= sMin || line.from >= sMax) return;
  const from = Math.max(sMin, line.from);
  const to = Math.min(sMax, line.to);
  if (to <= from) return;

  drawScaledLineStrip(ctx, line, from, to, spacing.ballastHalfW, spacing.latScale, 0, step, projectTrackPoint, '#10141a', '#232a35');

  if (spacing.drawSleepers && spacing.tieStep > 0) {
    const tieFrom = Math.ceil(from / spacing.tieStep) * spacing.tieStep;
    const tieTo = Math.min(to, sMin + (sMax - sMin) * 0.72);
    ctx.lineWidth = spacing.latScale < 2.1 ? 1.1 : 0.85;
    ctx.lineCap = 'butt';
    for (let s = tieFrom; s <= tieTo; s += spacing.tieStep) {
      const o = line.offsetAt(s) * spacing.latScale;
      const pL = projectTrackPoint(s, o + spacing.sleeperHalfW, 0);
      const pR = projectTrackPoint(s, o - spacing.sleeperHalfW, 0);
      if (!pL || !pR || pL.y < -2 || pL.y > CANVAS_H + 2) continue;
      const alpha = clamp(pL.y / 95, 0.14, 1) * 0.72;
      ctx.strokeStyle = `rgba(82, 95, 114, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(pL.x, pL.y);
      ctx.lineTo(pR.x, pR.y);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = railColor;
  ctx.lineWidth = spacing.latScale < 2.1 ? 1.25 : spacing.latScale < 2.6 ? 1.0 : 0.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (traceScaledOffsetLine(ctx, line.offsetAt, from, to, spacing.railHalfW, spacing.latScale, 0, step, projectTrackPoint)) ctx.stroke();
  if (traceScaledOffsetLine(ctx, line.offsetAt, from, to, -spacing.railHalfW, spacing.latScale, 0, step, projectTrackPoint)) ctx.stroke();
}

function drawGpsRibbon(ctx, sStart, sEnd, step, spacing, getPlayerRawOffset, projectTrackPoint) {
  if (sEnd <= sStart + 2) return;
  const left = [];
  const right = [];
  const leftGlow = [];
  const rightGlow = [];
  const hw = spacing.gpsHalfW;
  const gh = hw * 1.45;
  for (let s = sStart; s <= sEnd + 0.01; s += step) {
    const cs = Math.min(sEnd, s);
    const o = getPlayerRawOffset(cs) * spacing.latScale;
    const pLO = projectTrackPoint(cs, o + gh, 0);
    const pRO = projectTrackPoint(cs, o - gh, 0);
    const pLC = projectTrackPoint(cs, o + hw, 0);
    const pRC = projectTrackPoint(cs, o - hw, 0);
    if (pLO && pRO && pLC && pRC) {
      leftGlow.push(pLO);
      rightGlow.push(pRO);
      left.push(pLC);
      right.push(pRC);
    }
    if (cs === sEnd) break;
  }
  if (left.length < 2) return;
  fillPoly(ctx, [...leftGlow, ...rightGlow.reverse()], 'rgba(34, 211, 238, 0.2)');
  const yTail = left[0].y;
  const yTip = left[left.length - 1].y;
  const grad = Math.abs(yTail - yTip) > 2 ? ctx.createLinearGradient(0, yTail, 0, yTip) : null;
  if (grad) {
    grad.addColorStop(0, 'rgba(34, 211, 238, 0.34)');
    grad.addColorStop(0.12, 'rgba(34, 211, 238, 0.92)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.96)');
  }
  fillPoly(ctx, [...left, ...right.reverse()], grad ?? 'rgba(34, 211, 238, 0.92)');
}

function roadLatShift(spacing, rich, side) {
  if (!rich) return 0;
  const has = extraLines.some((l) => l.extra?.side === side);
  return has ? (side === 'up' ? 9.0 : -9.0) * (spacing.latScale - 1) : 0;
}

function highwayScaledOffset(s, spacing, rich) {
  const raw = highwayOffset(s);
  if (!Number.isFinite(raw)) return raw;
  return raw + (raw >= 0 ? roadLatShift(spacing, rich, 'up') : roadLatShift(spacing, rich, 'down'));
}

function drawBuilding25D(ctx, item, projectTrackPoint) {
  const { b, drawLat } = item;
  const s0 = b.s - b.l * 0.5;
  const s1 = b.s + b.l * 0.5;
  const l0 = drawLat - b.w * 0.5;
  const l1 = drawLat + b.w * 0.5;
  const fL0 = projectTrackPoint(s0, l0, 0);
  const fR0 = projectTrackPoint(s0, l1, 0);
  const fL1 = projectTrackPoint(s0, l0, b.h);
  const fR1 = projectTrackPoint(s0, l1, b.h);
  const bL0 = projectTrackPoint(s1, l0, 0);
  const bR0 = projectTrackPoint(s1, l1, 0);
  const bL1 = projectTrackPoint(s1, l0, b.h);
  const bR1 = projectTrackPoint(s1, l1, b.h);
  if (!fL0 || !fR0 || !fL1 || !fR1 || !bL0 || !bR0 || !bL1 || !bR1) return;

  ctx.fillStyle = 'rgba(57, 70, 90, 0.96)';
  if (drawLat > 0) drawQuad(ctx, fR0, bR0, bR1, fR1);
  else drawQuad(ctx, fL0, bL0, bL1, fL1);
  ctx.fillStyle = 'rgba(43, 53, 69, 0.97)';
  drawQuad(ctx, fL0, fR0, fR1, fL1);
  fillPoly(ctx, [fL1, fR1, bR1, bL1], 'rgba(79, 95, 118, 0.96)', 'rgba(226, 232, 240, 0.24)', 0.6);
}

function drawCar25D(ctx, item, projectTrackPoint, preset) {
  const { frontS, backS, dir, car, getTrackOffset, halfW, isPlayer, headlight } = item;
  const latF = getTrackOffset(frontS);
  const latB = getTrackOffset(backS);

  const isTaperLead = car.role === 'lead' && car.noseStyle === 'taper';
  const isTaperTail = car.role === 'tail' && car.noseStyle === 'taper';
  const shoulderS = isTaperLead
    ? frontS - dir * (car.len * 0.18)
    : isTaperTail
      ? backS + dir * (car.len * 0.18)
      : null;

  const noseW = halfW * 0.58;
  const fHalf = isTaperLead ? noseW : halfW;
  const bHalf = isTaperTail ? noseW : halfW;

  const bFL = projectTrackPoint(frontS, latF + fHalf, 0);
  const bFR = projectTrackPoint(frontS, latF - fHalf, 0);
  const bBL = projectTrackPoint(backS, latB + bHalf, 0);
  const bBR = projectTrackPoint(backS, latB - bHalf, 0);

  const rFL = projectTrackPoint(frontS, latF + fHalf, car.h);
  const rFR = projectTrackPoint(frontS, latF - fHalf, car.h);
  const rBL = projectTrackPoint(backS, latB + bHalf, car.h);
  const rBR = projectTrackPoint(backS, latB - bHalf, car.h);
  if (!bFL || !bFR || !bBL || !bBR || !rFL || !rFR || !rBL || !rBR) return;

  // 1. 2.5D sidewalls and end faces (2-segment cheeks when lead/tail nose tapers)
  const hasShoulder = (isTaperLead || isTaperTail) && shoulderS !== null;
  const latSh = hasShoulder ? getTrackOffset(shoulderS) : 0;
  const bSL = hasShoulder ? projectTrackPoint(shoulderS, latSh + halfW, 0) : null;
  const bSR = hasShoulder ? projectTrackPoint(shoulderS, latSh - halfW, 0) : null;
  const rSL = hasShoulder ? projectTrackPoint(shoulderS, latSh + halfW, car.h) : null;
  const rSR = hasShoulder ? projectTrackPoint(shoulderS, latSh - halfW, car.h) : null;

  ctx.fillStyle = car.side;
  if (hasShoulder && bSL && bSR && rSL && rSR) {
    drawQuad(ctx, bBL, bSL, rSL, rBL);
    drawQuad(ctx, bSL, bFL, rFL, rSL);
    drawQuad(ctx, bBR, bSR, rSR, rBR);
    drawQuad(ctx, bSR, bFR, rFR, rSR);
  } else {
    drawQuad(ctx, bBL, bFL, rFL, rBL);
    drawQuad(ctx, bBR, bFR, rFR, rBR);
  }
  drawQuad(ctx, bBL, bBR, rBR, rBL);
  drawQuad(ctx, bFL, bFR, rFR, rFL);

  // 2. Main roof / top polygon (6-point when tapered lead or tail)
  ctx.fillStyle = car.openTop ? car.body : car.roof;
  ctx.beginPath();
  if (hasShoulder && rSL && rSR) {
    ctx.moveTo(rBL.x, rBL.y);
    ctx.lineTo(rSL.x, rSL.y);
    ctx.lineTo(rFL.x, rFL.y);
    ctx.lineTo(rFR.x, rFR.y);
    ctx.lineTo(rSR.x, rSR.y);
    ctx.lineTo(rBR.x, rBR.y);
  } else {
    ctx.moveTo(rBL.x, rBL.y);
    ctx.lineTo(rFL.x, rFL.y);
    ctx.lineTo(rFR.x, rFR.y);
    ctx.lineTo(rBR.x, rBR.y);
  }
  ctx.closePath();
  ctx.fill();

  // Crisp subtle cyan outline highlight on player lead car only.
  if (isPlayer && car.role === 'lead') {
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.65)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 3. Body livery shoulder rails
  ctx.strokeStyle = car.body;
  ctx.lineWidth = preset.latScale < 2.1 ? 1.6 : 1.1;
  ctx.beginPath();
  ctx.moveTo(rBL.x, rBL.y);
  ctx.lineTo(rFL.x, rFL.y);
  ctx.moveTo(rBR.x, rBR.y);
  ctx.lineTo(rFR.x, rFR.y);
  ctx.stroke();

  // 4. Vehicle-specific roof hardware
  if (car.openTop) {
    const inW = halfW * 0.68;
    const iFL = projectTrackPoint(frontS - dir * 1.1, latF + inW, car.h + 0.05);
    const iFR = projectTrackPoint(frontS - dir * 1.1, latF - inW, car.h + 0.05);
    const iBL = projectTrackPoint(backS + dir * 1.1, latB + inW, car.h + 0.05);
    const iBR = projectTrackPoint(backS + dir * 1.1, latB - inW, car.h + 0.05);
    if (iFL && iFR && iBL && iBR) {
      ctx.fillStyle = '#0f172a';
      drawQuad(ctx, iBL, iFL, iFR, iBR);
    }
  } else if (car.tank) {
    const tkW = halfW * 0.36;
    const t1 = projectTrackPoint(backS + dir * 1.0, latB + tkW, car.h + 0.14);
    const t2 = projectTrackPoint(frontS - dir * 1.0, latF + tkW, car.h + 0.14);
    const t3 = projectTrackPoint(frontS - dir * 1.0, latF - tkW, car.h + 0.14);
    const t4 = projectTrackPoint(backS + dir * 1.0, latB - tkW, car.h + 0.14);
    if (t1 && t2 && t3 && t4) {
      ctx.fillStyle = 'rgba(248, 250, 252, 0.45)';
      drawQuad(ctx, t1, t2, t3, t4);
    }
  } else if (preset.latScale < 2.6) {
    if (car.noseStyle === 'hood') {
      const hW = halfW * 0.52;
      const h1 = projectTrackPoint(backS + dir * 2.5, latB + hW, car.h + 0.35);
      const h2 = projectTrackPoint(frontS - dir * 2.5, latF + hW, car.h + 0.35);
      const h3 = projectTrackPoint(frontS - dir * 2.5, latF - hW, car.h + 0.35);
      const h4 = projectTrackPoint(backS + dir * 2.5, latB - hW, car.h + 0.35);
      if (h1 && h2 && h3 && h4) {
        ctx.fillStyle = car.body;
        drawQuad(ctx, h1, h2, h3, h4);
      }
    } else if (car.len >= 18) {
      const podW = halfW * 0.42;
      for (const frac of [0.28, 0.72]) {
        const pS1 = backS + dir * (car.len * (frac - 0.07));
        const pS2 = backS + dir * (car.len * (frac + 0.07));
        const pLat = getTrackOffset(0.5 * (pS1 + pS2));
        const q1 = projectTrackPoint(pS1, pLat + podW, car.h + 0.25);
        const q2 = projectTrackPoint(pS2, pLat + podW, car.h + 0.25);
        const q3 = projectTrackPoint(pS2, pLat - podW, car.h + 0.25);
        const q4 = projectTrackPoint(pS1, pLat - podW, car.h + 0.25);
        if (q1 && q2 && q3 && q4) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
          drawQuad(ctx, q1, q2, q3, q4);
        }
      }
    }
    if (car.hasPanto) {
      const pS = backS + dir * (car.len * 0.32);
      const pLat = getTrackOffset(pS);
      const pL = projectTrackPoint(pS, pLat + halfW * 0.65, car.h + 0.9);
      const pR = projectTrackPoint(pS, pLat - halfW * 0.65, car.h + 0.9);
      if (pL && pR) {
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(pL.x, pL.y);
        ctx.lineTo(pR.x, pR.y);
        ctx.stroke();
      }
    }
  }

  // 5. Cab windscreen + directional headlights on lead car
  if (car.role === 'lead') {
    const wsS1 = frontS - dir * (car.len * 0.14);
    const wsS2 = frontS - dir * (car.len * 0.05);
    const wLat = getTrackOffset(wsS1);
    const wsW = halfW * (isTaperLead ? 0.68 : 0.78);
    const g1 = projectTrackPoint(wsS1, wLat + wsW, car.h + 0.05);
    const g2 = projectTrackPoint(wsS2, wLat + wsW * 0.85, car.h - 0.12);
    const g3 = projectTrackPoint(wsS2, wLat - wsW * 0.85, car.h - 0.12);
    const g4 = projectTrackPoint(wsS1, wLat - wsW, car.h + 0.05);
    if (g1 && g2 && g3 && g4) {
      ctx.fillStyle = car.glass || '#0f172a';
      drawQuad(ctx, g1, g2, g3, g4);
    }

    const hlL = projectTrackPoint(frontS, latF + halfW * 0.42, 1.8);
    const hlR = projectTrackPoint(frontS, latF - halfW * 0.42, 1.8);
    if (hlL && hlR) {
      if (!isPlayer || headlight) {
        const coneL = projectTrackPoint(frontS + dir * 18, latF + halfW * 1.15, 0.2);
        const coneR = projectTrackPoint(frontS + dir * 18, latF - halfW * 1.15, 0.2);
        if (coneL && coneR) {
          ctx.fillStyle = isPlayer ? 'rgba(254, 249, 195, 0.26)' : 'rgba(254, 243, 199, 0.18)';
          drawQuad(ctx, hlL, coneL, coneR, hlR);
        }
      }
      ctx.fillStyle = !isPlayer || headlight ? '#fef9c3' : '#94a3b8';
      ctx.fillRect(hlL.x - 0.9, hlL.y - 0.9, 1.8, 1.8);
      ctx.fillRect(hlR.x - 0.9, hlR.y - 0.9, 1.8, 1.8);
    }
  }

  // 6. Dual red tail lamps on rear car (perspective-scaled so far lamps stay crisp)
  if (car.role === 'tail') {
    const tlL = projectTrackPoint(backS, latB + halfW * 0.45, 1.6);
    const tlR = projectTrackPoint(backS, latB - halfW * 0.45, 1.6);
    if (tlL && tlR) {
      const r = clamp(180 / tlL.z, 0.7, 1.45);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(tlL.x, tlL.y, r, 0, Math.PI * 2);
      ctx.arc(tlR.x, tlR.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawOheMast(ctx, item, projectTrackPoint) {
  const bP = projectTrackPoint(item.s, item.lat, 0);
  const tP = projectTrackPoint(item.s, item.lat, OHE_MAST_H);
  if (!bP || !tP) return;
  ctx.strokeStyle = `rgba(148, 163, 184, ${item.alpha.toFixed(2)})`;
  ctx.lineWidth = item.lw;
  ctx.beginPath();
  ctx.moveTo(bP.x, bP.y);
  ctx.lineTo(tP.x, tP.y);
  if (item.armLat != null) {
    const armP = projectTrackPoint(item.s, item.armLat, OHE_ARM_H);
    const stayP = projectTrackPoint(item.s, item.armLat, OHE_MAST_H - 0.4);
    if (stayP) {
      ctx.moveTo(tP.x, tP.y);
      ctx.lineTo(stayP.x, stayP.y);
    }
    if (armP) {
      ctx.moveTo(bP.x + (tP.x - bP.x) * 0.72, bP.y + (tP.y - bP.y) * 0.72);
      ctx.lineTo(armP.x, armP.y);
    }
  }
  ctx.stroke();
}

function drawOheBoom(ctx, item, projectTrackPoint) {
  const fT = projectTrackPoint(item.s, item.farLat, OHE_BOOM_H);
  const nT = projectTrackPoint(item.s, item.nearLat, OHE_BOOM_H);
  if (!fT || !nT) return;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(fT.x, fT.y);
  ctx.lineTo(nT.x, nT.y);
  ctx.stroke();
}

function drawHoodedSignal(ctx, item, projectTrackPoint) {
  const { s, lat, sig, compact } = item;
  const foot = projectTrackPoint(s, lat, 0);
  const head = projectTrackPoint(s, lat, 5.2);
  if (!foot || !head || head.y < 3 || head.y > CANVAS_H - 4) return;

  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(foot.x, foot.y);
  ctx.lineTo(head.x, head.y);
  ctx.stroke();

  const color = SIGNAL_COLORS[sig.aspect] ?? '#22c55e';
  if (compact) {
    ctx.fillStyle = color;
    ctx.strokeStyle = '#070a10';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(head.x, head.y, 2.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    return;
  }

  const hw = 3.1;
  const hh = 6.2;
  const hx = head.x - hw;
  const hy = head.y - hh * 0.5 - 1.5;

  ctx.fillStyle =
    sig.aspect === 'red'
      ? 'rgba(239, 68, 68, 0.28)'
      : sig.aspect === 'green'
        ? 'rgba(34, 197, 94, 0.26)'
        : 'rgba(250, 204, 21, 0.28)';
  ctx.beginPath();
  ctx.arc(head.x, hy + hh * 0.5, 6, 0, Math.PI * 2);
  ctx.fill();

  if (sig.routeIndicator === 'diverge') {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(head.x + hw, hy + 1.5);
    ctx.lineTo(head.x + hw + 3.2, hy - 1.7);
    ctx.stroke();
  }

  ctx.fillStyle = '#070a10';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.roundRect(hx, hy, hw * 2, hh, 2.8);
  ctx.fill();
  ctx.stroke();

  if (sig.aspect === 'yy') {
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(head.x, hy + 1.8, 1.3, 0, Math.PI * 2);
    ctx.arc(head.x, hy + 4.4, 1.3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const ly = sig.aspect === 'green' ? hy + 2.0 : sig.aspect === 'yellow' ? hy + 3.1 : hy + 4.3;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(head.x, ly, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function extraUpMaxOffsetAt(s, rich) {
  let maxRaw = 0;
  if (!rich) return maxRaw;
  for (let i = 0; i < extraLines.length; i++) {
    const l = extraLines[i];
    if (l.extra?.side === 'up' && s >= l.from && s <= l.to) maxRaw = Math.max(maxRaw, l.offsetAt(s));
  }
  return maxRaw;
}

function extraDownMinOffsetAt(s, routeDouble, rich) {
  let minRaw = routeDouble ? DOWN_LINE_OFFSET : 0;
  if (!rich) return minRaw;
  for (let i = 0; i < extraLines.length; i++) {
    const l = extraLines[i];
    if (l.extra?.side === 'down' && s >= l.from && s <= l.to) minRaw = Math.min(minRaw, l.offsetAt(s));
  }
  return minRaw;
}

function computeVisibleSignalHash(sigs, sMin, sMax) {
  if (!sigs?.length) return '';
  let hash = '';
  for (let i = 0; i < sigs.length; i++) {
    const sg = sigs[i];
    if (sg.s < sMin || sg.s > sMax) continue;
    hash += `${sg.id}:${sg.aspect}:${sg.routeIndicator ?? ''}|`;
  }
  return hash;
}

function trainOverlaps(t, sMin, sMax) {
  if (!t || t.state === 'waiting' || t.state === 'gone') return false;
  const len = t.length ?? 0;
  const lo = t.dir === 1 ? t.front - len : t.front;
  const hi = t.dir === 1 ? t.front : t.front + len;
  return hi >= sMin && lo <= sMax;
}

function hasActiveVisibleAi(sMin, sMax, rich) {
  const ai = game.aiTrains;
  if (ai) {
    for (let i = 0; i < ai.length; i++) {
      if (trainOverlaps(ai[i], sMin, sMax)) return true;
    }
  }
  if (rich && game.extraAi) {
    for (let i = 0; i < game.extraAi.length; i++) {
      if (trainOverlaps(game.extraAi[i], sMin, sMax)) return true;
    }
  }
  return false;
}

function drawStaticPass(ctx, route, data, sNow, sMin, sMax, step, preset, spacing, rich, getPlayerRawOffset, projectWorld, projectTrackPoint) {
  // 1. Matte dark-atlas basemap (zero sky)
  ctx.fillStyle = '#1f262e';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // 2. Seamless land-cover terrain parcels & water (grade-neutral ground plane, zero wireframe)
  if (data) {
    for (let r = data.rows.length - 1; r >= 0; r--) {
      const row = data.rows[r];
      if (row.sMid < sMin - data.stepS || row.sMid > sMax + data.stepS) continue;
      const cells = row.cells;
      for (let c = 0; c < cells.length; c++) {
        const cell = cells[c];
        const p0 = projectWorld(cell.p0x, cell.p0z, 0);
        const p1 = projectWorld(cell.p1x, cell.p1z, 0);
        const p2 = projectWorld(cell.p2x, cell.p2z, 0);
        const p3 = projectWorld(cell.p3x, cell.p3z, 0);
        if (!p0 || !p1 || !p2 || !p3) continue;
        if (Math.max(p0.x, p1.x, p2.x, p3.x) < -8 || Math.min(p0.x, p1.x, p2.x, p3.x) > CANVAS_W + 8) continue;
        if (Math.max(p0.y, p1.y, p2.y, p3.y) < -8 || Math.min(p0.y, p1.y, p2.y, p3.y) > CANVAS_H + 8) continue;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.closePath();
        ctx.fillStyle = cell.color;
        ctx.fill();
        ctx.strokeStyle = cell.color;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }
  }

  // 3. Perspective-projected highway (shifted outside widened UP-slow corridor) & curbed cross-roads
  const road = route.road;
  if (road && sMax > road.from - ROAD_END_VEER && sMin < road.to + ROAD_END_VEER) {
    const rFrom = Math.max(sMin, road.from - ROAD_END_VEER);
    const rTo = Math.min(sMax, road.to + ROAD_END_VEER);
    const roadHalfW = Math.max(4.6, (road.width ?? 7) * 0.68);
    const curbHalfW = roadHalfW + 1.1;
    const curbL = [];
    const curbR = [];
    const aspL = [];
    const aspR = [];
    for (let s = rFrom; s <= rTo + 0.01; s += step) {
      const cs = Math.min(rTo, s);
      const o = highwayScaledOffset(cs, spacing, rich);
      const cL = projectTrackPoint(cs, o + curbHalfW, 0);
      const cR = projectTrackPoint(cs, o - curbHalfW, 0);
      const aL = projectTrackPoint(cs, o + roadHalfW, 0);
      const aR = projectTrackPoint(cs, o - roadHalfW, 0);
      if (cL && cR && aL && aR) {
        curbL.push(cL);
        curbR.push(cR);
        aspL.push(aL);
        aspR.push(aR);
      }
      if (cs === rTo) break;
    }
    if (curbL.length >= 2) {
      fillPoly(ctx, [...curbL, ...curbR.reverse()], '#141920');
      fillPoly(ctx, [...aspL, ...aspR.reverse()], '#566375', 'rgba(203, 213, 225, 0.25)', 0.55);
      // Perspective-foreshortened center lane dashes in world metres (8 m dash / 12 m gap).
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 0.9;
      ctx.lineCap = 'butt';
      const dashStart = Math.ceil(rFrom / 20) * 20;
      for (let s = dashStart; s <= rTo - 2; s += 20) {
        const sEndDash = Math.min(rTo, s + 8);
        const o0 = highwayScaledOffset(s, spacing, rich);
        const o1 = highwayScaledOffset(sEndDash, spacing, rich);
        const d0 = projectTrackPoint(s, o0, 0);
        const d1 = projectTrackPoint(sEndDash, o1, 0);
        if (!d0 || !d1) continue;
        ctx.beginPath();
        ctx.moveTo(d0.x, d0.y);
        ctx.lineTo(d1.x, d1.y);
        ctx.stroke();
      }
    }
  }

  for (const lc of route.levelCrossings ?? []) {
    if (lc.s < sMin || lc.s > sMax) continue;
    const [rawLo, rawHi] = crossRoadSpan(lc);
    const minScaled = extraDownMinOffsetAt(lc.s, route.double, rich) * spacing.latScale - spacing.bridgePad;
    const maxScaled = extraUpMaxOffsetAt(lc.s, rich) * spacing.latScale + spacing.bridgePad;
    const lo = Math.min(rawLo, minScaled - 12);
    const hi = Math.max(rawHi, maxScaled + 12);
    drawCorridorStrip(ctx, lc.s - 6.5, lc.s + 6.5, lo, hi, 0, 14, projectTrackPoint, '#525f71', '#141920');
    // Subtle stop-line markings on both road approaches outside the rails.
    drawCorridorStrip(ctx, lc.s - 5.2, lc.s + 5.2, maxScaled + 2.5, maxScaled + 3.6, 0, 14, projectTrackPoint, 'rgba(248, 250, 252, 0.52)');
    drawCorridorStrip(ctx, lc.s - 5.2, lc.s + 5.2, minScaled - 3.6, minScaled - 2.5, 0, 14, projectTrackPoint, 'rgba(248, 250, 252, 0.52)');
  }

  // Subtle dark-atlas secondary side streets connecting villages/stations off the highway.
  const sideRoadL = road ? highwayScaledOffset(sNow, spacing, rich) : 32;
  const streetStart = Math.max(0, Math.ceil(sMin / 280) * 280);
  for (let s = streetStart; s <= sMax; s += 280) {
    if (inRanges(route.tunnels, s) || inRanges(route.bridges, s)) continue;
    const rActive = road && s > road.from && s < road.to;
    if (rActive) {
      const rLat = highwayScaledOffset(s, spacing, rich);
      drawCorridorStrip(ctx, s - 3.2, s + 3.2, rLat + 4.5, rLat + 190, 0, 32, projectTrackPoint, 'rgba(71, 85, 105, 0.52)');
    }
    const downEdge = extraDownMinOffsetAt(s, route.double, rich) * spacing.latScale - spacing.sigClear - 10;
    if (Number.isFinite(sideRoadL)) {
      drawCorridorStrip(ctx, s - 3.0, s + 3.0, downEdge - 170, downEdge, 0, 32, projectTrackPoint, 'rgba(71, 85, 105, 0.36)');
    }
  }

  // 4. Bridges spanning outer scaled track limits + bridgePad
  for (const b of route.bridges ?? []) {
    if (b.to < sMin || b.from > sMax) continue;
    const s0 = Math.max(sMin, b.from);
    const s1 = Math.min(sMax, b.to);
    if (b.track === false) {
      const lat = b.lat ?? 34;
      drawCorridorStrip(ctx, s0, s1, lat - 4.5, lat + 4.5, 0, step, projectTrackPoint, '#525f70', '#1e2630');
    } else {
      const minRaw = extraDownMinOffsetAt((s0 + s1) * 0.5, route.double, rich);
      const maxRaw = extraUpMaxOffsetAt((s0 + s1) * 0.5, rich);
      drawCorridorStrip(
        ctx,
        s0,
        s1,
        minRaw * spacing.latScale - spacing.bridgePad,
        maxRaw * spacing.latScale + spacing.bridgePad,
        0,
        step,
        projectTrackPoint,
        '#334155',
        '#64748b',
      );
    }
  }

  // 5. Station platforms anchored cleanly at servedTrackOffset * latScale + side * platEdge
  for (const st of route.stations ?? []) {
    if (st.platformEnd < sMin || st.platformStart > sMax) continue;
    const s0 = Math.max(sMin, st.platformStart);
    const s1 = Math.min(sMax, st.platformEnd);
    const trackOffsets = [0, ...(st.layout?.tracks ?? []).map((t) => t.offset)];
    if (route.double) trackOffsets.push(DOWN_LINE_OFFSET);

    for (const pf of st.layout?.platforms ?? []) {
      const rawLo = Math.min(pf.lat[0], pf.lat[1]);
      const rawHi = Math.max(pf.lat[0], pf.lat[1]);
      const rawW = rawHi - rawLo;
      const trackAbove = trackOffsets.find((o) => Math.abs(o - rawHi - 1.78) < 0.45);
      const trackBelow = trackOffsets.find((o) => Math.abs(rawLo - o - 1.78) < 0.45);
      let sLo;
      let sHi;
      if (trackAbove !== undefined && trackBelow !== undefined) {
        sLo = trackBelow * spacing.latScale + spacing.platEdge;
        sHi = trackAbove * spacing.latScale - spacing.platEdge;
      } else if (trackBelow !== undefined) {
        sLo = trackBelow * spacing.latScale + spacing.platEdge;
        sHi = sLo + rawW;
      } else if (trackAbove !== undefined) {
        sHi = trackAbove * spacing.latScale - spacing.platEdge;
        sLo = sHi - rawW;
      } else {
        sLo = rawLo * spacing.latScale;
        sHi = rawHi * spacing.latScale;
      }
      if (sHi <= sLo + 0.5) continue;
      drawCorridorStrip(ctx, s0, s1, sLo, sHi, 0, step, projectTrackPoint, '#647182', 'rgba(226, 232, 240, 0.28)');
      if (trackBelow !== undefined) {
        drawCorridorStrip(ctx, s0, s1, sLo, sLo + 0.55, 0, step, projectTrackPoint, 'rgba(234, 179, 8, 0.65)');
      }
      if (trackAbove !== undefined) {
        drawCorridorStrip(ctx, s0, s1, sHi - 0.55, sHi, 0, step, projectTrackPoint, 'rgba(234, 179, 8, 0.65)');
      }
    }
  }

  // 6. Corridor ballast, sleepers, dual steel rails & turnout splines
  const extra = [
    ...lines.filter((l) => l.id !== 'main' && l.id !== 'down' && !l.branch),
    ...(rich ? extraLines : []),
    ...(rich ? crossoverLines : []),
  ];
  for (let i = 0; i < branchLines.length; i++) drawTrackCorridor(ctx, branchLines[i], sMin, sMax, step, spacing, '#556377', projectTrackPoint);
  for (let i = 0; i < extra.length; i++) drawTrackCorridor(ctx, extra[i], sMin, sMax, step, spacing, '#6d7f96', projectTrackPoint);
  if (downLine) drawTrackCorridor(ctx, downLine, sMin, sMax, step, spacing, '#8ea0b8', projectTrackPoint);
  if (mainLine) drawTrackCorridor(ctx, mainLine, sMin, sMax, step, spacing, '#c2d1e4', projectTrackPoint);

  // 7. Cyan #22d3ee GPS route ribbon on playerLine (above rails, below trains)
  drawGpsRibbon(ctx, Math.min(sMax, sNow + 2.5), sMax, 12, spacing, getPlayerRawOffset, projectTrackPoint);

  // 8. Tunnel cover
  for (const tn of route.tunnels ?? []) {
    if (tn.to < sMin || tn.from > sMax) continue;
    drawCorridorStrip(
      ctx,
      Math.max(sMin, tn.from),
      Math.min(sMax, tn.to),
      (route.double ? DOWN_LINE_OFFSET : 0) * spacing.latScale - spacing.bridgePad,
      spacing.bridgePad,
      0,
      step,
      projectTrackPoint,
      'rgba(11, 15, 22, 0.52)',
      'rgba(148, 163, 184, 0.2)',
    );
  }
}

function drawGroundShadowForCar(ctx, frontS, backS, dir, getTrackOffset, halfW, shadowOffX, projectTrackPoint) {
  const latF = getTrackOffset(frontS);
  const latB = getTrackOffset(backS);
  // Single-sided directional shadow shifted outward to screen-right (-lat side), never wasting gap on both sides.
  const bFL = projectTrackPoint(frontS, latF + halfW * 0.9, 0);
  const bFR = projectTrackPoint(frontS - dir * 0.3, latF - halfW - shadowOffX, 0);
  const bBL = projectTrackPoint(backS, latB + halfW * 0.9, 0);
  const bBR = projectTrackPoint(backS - dir * 0.3, latB - halfW - shadowOffX, 0);
  if (bFL && bFR && bBL && bBR) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
    drawQuad(ctx, bBL, bFL, bFR, bBR);
  }
}

function renderMiniMapFrame(ctx, staticCanvas, canReuseStatic, state, preset, spacing, W, H, distEl) {
  const route = ROUTE;
  if (!route?.geometry) return;

  const len = Math.max(1, route.length ?? 1);
  const sNow = clamp(game.train?.routeDistance ?? 0, 0, len);
  const sMin = Math.max(0, sNow - preset.behind);
  const sMax = Math.min(len, sNow + preset.ahead);
  const step = Math.max(14, Math.min(34, preset.ahead / 44));
  const rich = richWorldOn();

  route.geometry.sample(sNow, scratchSample);
  route.geometry.sample(Math.min(len, sNow + 20), scratchSampleB);
  const heading = Math.atan2(scratchSampleB.z - scratchSample.z, scratchSampleB.x - scratchSample.x);
  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  const sinP = Math.sin(preset.pitch);
  const cosP = Math.cos(preset.pitch);
  const scaleY = H / BASE_H;
  const focalY = preset.focal * scaleY;
  const cyY = preset.cy * scaleY;
  const originX = scratchSample.x;
  const originZ = scratchSample.z;

  const projectWorld = (wx, wz, hM = 0) => {
    const dx = wx - originX;
    const dz = wz - originZ;
    const right = dx * -sinH + dz * cosH;
    const fwd = dx * cosH + dz * sinH;
    const dy = hM - preset.camH;
    const relZ = fwd - preset.camFwd;
    const vz = -dy * sinP + relZ * cosP;
    if (vz < 8) return null;
    const vy = dy * cosP + relZ * sinP;
    const invZ = focalY / vz;
    return { x: W * 0.5 + right * invZ, y: cyY - vy * invZ, z: vz };
  };

  const ptTmp = {};
  const projectTrackPoint = (s, scaledLatM, hM = 0) => {
    route.geometry.sample(clamp(s, 0, len), ptTmp);
    return projectWorld(ptTmp.x + ptTmp.lx * scaledLatM, ptTmp.z + ptTmp.lz * scaledLatM, hM);
  };

  const getPlayerRawOffset = (s) => activeOffsetAt(game.turnouts, s);
  const getPlayerScaledOffset = (s) => getPlayerRawOffset(s) * spacing.latScale;
  const data = getMapData(route);

  // ---------- PASS 1: Flat ground layer (cached to offscreen canvas when player is stopped) ----------
  const sCtx = staticCanvas.getContext('2d');
  if (!canReuseStatic && sCtx) {
    const dpr = Math.max(2, Math.min(3, window.devicePixelRatio || 1));
    sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStaticPass(sCtx, route, data, sNow, sMin, sMax, step, preset, spacing, rich, getPlayerRawOffset, projectWorld, projectTrackPoint);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(staticCanvas, 0, 0);
  ctx.restore();

  // Build dynamic car lists once so Pass 1 contact shadows and Pass 2 3D bodies share exact positions.
  drawQueue.length = 0;

  // Player consist (nose at sNow, travels +1 along route s)
  const locoId = game.settings.locomotive ?? 'wap7';
  const pConsist = playerConsist(game.settings);
  const pCars = buildConsistCars({
    locoId,
    coachType: pConsist.type,
    coachLivery: pConsist.livery,
    coachCount: pConsist.count,
    rearCab: pConsist.rearCab ?? null,
    brakeVan: pConsist.brakeVan ?? null,
  });
  enqueueTrainConsist(drawQueue, {
    headS: sNow,
    dir: 1,
    getTrackOffset: getPlayerScaledOffset,
    cars: pCars,
    sMin,
    sMax,
    spacing,
    projectTrackPoint,
    headlight: !!game.headlight,
    isPlayer: true,
  });

  // Main/Down AI traffic (game.aiTrains)
  const aiTrains = game.aiTrains ?? [];
  for (let i = 0; i < aiTrains.length; i++) {
    const tr = aiTrains[i];
    if (!tr || tr.state === 'waiting' || tr.state === 'gone') continue;
    const dir = tr.dir === 1 ? 1 : -1;
    const rawLat = tr.lat ?? (dir === 1 ? 0 : DOWN_LINE_OFFSET);
    const cars = buildConsistCars({
      locoId: tr.loco ?? 'wap7',
      coachType: tr.type ?? 'lhb',
      coachLivery: tr.livery ?? tr.type ?? 'lhb',
      coachCount: tr.coaches ?? 8,
      brakeVan: tr.type === 'boxn' ? 'bvzi' : null,
    });
    enqueueTrainConsist(drawQueue, {
      headS: tr.front,
      dir,
      getTrackOffset: () => rawLat * spacing.latScale,
      cars,
      sMin,
      sMax,
      spacing,
      projectTrackPoint,
    });
  }

  // Extra running-line AI traffic (game.extraAi, active when Rich scenery is enabled)
  if (rich && game.extraAi?.length) {
    for (let i = 0; i < game.extraAi.length; i++) {
      const tr = game.extraAi[i];
      if (!tr || tr.state === 'waiting' || tr.state === 'gone') continue;
      const dir = tr.dir === 1 ? 1 : -1;
      const xl = extraLines[tr.line];
      const fallbackRaw = dir === 1 ? 0 : DOWN_LINE_OFFSET;
      const latFn = (s) => (xl ? xl.offsetAt(s) : fallbackRaw) * spacing.latScale;
      const cars = buildConsistCars({
        locoId: tr.loco ?? 'wap7',
        coachType: tr.type ?? 'boxn',
        coachLivery: tr.livery ?? tr.type ?? 'boxn',
        coachCount: tr.coaches ?? 20,
        brakeVan: tr.type === 'boxn' ? 'bvzi' : null,
      });
      enqueueTrainConsist(drawQueue, {
        headS: tr.front,
        dir,
        getTrackOffset: latFn,
        cars,
        sMin,
        sMax,
        spacing,
        projectTrackPoint,
      });
    }
  }

  // Draw single-sided ground shadows for all visible cars before Pass 2 3D geometry.
  for (let i = 0; i < drawQueue.length; i++) {
    const item = drawQueue[i];
    if (item.kind === 'car') {
      drawGroundShadowForCar(ctx, item.frontS, item.backS, item.dir, item.getTrackOffset, item.halfW, spacing.shadowOffX, projectTrackPoint);
    }
  }

  // Enqueue 3D buildings (shifted outward with highway & cleared off widened corridor)
  if (data) {
    const road = route.road;
    const roadHalfW = Math.max(4.6, (road?.width ?? 7) * 0.68);
    const upShift = roadLatShift(spacing, rich, 'up');
    const dnShift = roadLatShift(spacing, rich, 'down');
    for (let i = 0; i < data.buildings.length; i++) {
      const b = data.buildings[i];
      if (b.s < sMin - 40 || b.s > sMax + 40) continue;
      const drawLat = b.lat + (b.lat >= 0 ? upShift : dnShift);
      const minClear = extraDownMinOffsetAt(b.s, route.double, rich) * spacing.latScale - spacing.sigClear - b.w * 0.5 - 6;
      const maxClear = extraUpMaxOffsetAt(b.s, rich) * spacing.latScale + spacing.sigClear + b.w * 0.5 + 6;
      if (drawLat > minClear && drawLat < maxClear) continue;
      if (road && b.s > road.from - ROAD_END_VEER && b.s < road.to + ROAD_END_VEER) {
        const rLat = highwayScaledOffset(b.s, spacing, rich);
        if (Math.abs(drawLat - rLat) < roadHalfW + b.w * 0.5 + 3.5) continue;
      }
      const midP = projectTrackPoint(b.s, drawLat, 0);
      if (!midP || midP.z <= 8) continue;
      // Subtle contact shadow before Pass 2
      const sh0 = projectTrackPoint(b.s - b.l * 0.5, drawLat - b.w * 0.5 - spacing.shadowOffX * 2.4, 0);
      const sh1 = projectTrackPoint(b.s + b.l * 0.5, drawLat - b.w * 0.5 - spacing.shadowOffX * 2.4, 0);
      const sh2 = projectTrackPoint(b.s + b.l * 0.5, drawLat + b.w * 0.4, 0);
      const sh3 = projectTrackPoint(b.s - b.l * 0.5, drawLat + b.w * 0.4, 0);
      if (sh0 && sh1 && sh2 && sh3) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        drawQuad(ctx, sh0, sh1, sh2, sh3);
      }
      drawQueue.push({ kind: 'building', sortZ: midP.z, b, drawLat });
    }
  }

  // Enqueue OHE uprights and portal cross-booms aligned to TrackRoute.jsx (60 m spacing)
  if (spacing.drawOhe) {
    const zones = data?.zones ?? [];
    const startS = Math.max(20, Math.ceil(sMin / OHE_SPACING) * OHE_SPACING);
    const endS = Math.min(route.length - 10, Math.floor(sMax / OHE_SPACING) * OHE_SPACING);
    for (let s = startS; s <= endS; s += OHE_SPACING) {
      if (inRanges(route.tunnels, s)) continue;
      const zone = zones.find((z) => s >= z.from && s <= z.to);
      if (zone) {
        const farLat = zone.minTrackRaw * spacing.latScale - spacing.oheClear;
        const nearLat = zone.maxTrackRaw * spacing.latScale + spacing.oheClear;
        const farP = projectTrackPoint(s, farLat, 0);
        const nearP = projectTrackPoint(s, nearLat, 0);
        const midP = projectTrackPoint(s, (farLat + nearLat) * 0.5, OHE_BOOM_H);
        if (farP && farP.z > 8) drawQueue.push({ kind: 'ohe_mast', sortZ: farP.z, s, lat: farLat, armLat: null, alpha: 0.45, lw: 0.95 });
        if (nearP && nearP.z > 8) drawQueue.push({ kind: 'ohe_mast', sortZ: nearP.z, s, lat: nearLat, armLat: null, alpha: 0.45, lw: 0.95 });
        if (midP && midP.z > 8) drawQueue.push({ kind: 'ohe_boom', sortZ: midP.z - 2.5, s, farLat, nearLat });
      } else {
        const upRaw = extraUpMaxOffsetAt(s, rich);
        const upLat = upRaw * spacing.latScale + spacing.oheClear;
        const upBase = projectTrackPoint(s, upLat, 0);
        if (upBase && upBase.z > 8 && upBase.y > -8 && upBase.y < H + 20) {
          const alpha = 0.48 * clamp((upBase.y + 8) / 88, 0.25, 1);
          drawQueue.push({ kind: 'ohe_mast', sortZ: upBase.z, s, lat: upLat, armLat: upRaw * spacing.latScale, alpha, lw: 0.95 });
        }
        if (route.double) {
          const dnRaw = extraDownMinOffsetAt(s, true, rich);
          const dnLat = dnRaw * spacing.latScale - spacing.oheClear;
          const dnBase = projectTrackPoint(s, dnLat, 0);
          if (dnBase && dnBase.z > 8 && dnBase.y > -8 && dnBase.y < H + 20) {
            const alpha = 0.48 * clamp((dnBase.y + 8) / 88, 0.25, 1);
            drawQueue.push({ kind: 'ohe_mast', sortZ: dnBase.z, s, lat: dnLat, armLat: dnRaw * spacing.latScale, alpha, lw: 0.95 });
          }
        }
      }
    }
  }

  // Enqueue hooded trackside UP signals cleanly outside the OHE mast line
  const upSigs = game.signalling?.up ?? [];
  for (let i = 0; i < upSigs.length; i++) {
    const sig = upSigs[i];
    if (sig.s < sMin + 12 || sig.s > sMax) continue;
    const upRaw = extraUpMaxOffsetAt(sig.s, rich);
    const lat = upRaw * spacing.latScale + spacing.sigClear;
    const baseP = projectTrackPoint(sig.s, lat, 0);
    if (!baseP || baseP.z <= 8 || baseP.y < 3 || baseP.y > H - 4) continue;
    // Tiny ground contact shadow pad
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.ellipse(baseP.x + 1.1, baseP.y + 0.5, 2.2, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    drawQueue.push({
      kind: 'signal',
      sortZ: baseP.z,
      s: sig.s,
      lat,
      sig,
      compact: baseP.y < 38,
    });
  }

  // ---------- PASS 2: Strict far-to-near 3D painter's sort ----------
  drawQueue.sort((a, b) => b.sortZ - a.sortZ);
  for (let i = 0; i < drawQueue.length; i++) {
    const item = drawQueue[i];
    switch (item.kind) {
      case 'building':
        drawBuilding25D(ctx, item, projectTrackPoint);
        break;
      case 'car':
        drawCar25D(ctx, item, projectTrackPoint, preset);
        break;
      case 'ohe_mast':
        drawOheMast(ctx, item, projectTrackPoint);
        break;
      case 'ohe_boom':
        drawOheBoom(ctx, item, projectTrackPoint);
        break;
      case 'signal':
        drawHoodedSignal(ctx, item, projectTrackPoint);
        break;
      default:
        break;
    }
  }

  // ---------- PASS 3: Screen-space HUD overlay ----------
  const stops = route.journey?.stops ?? [];
  const stDef = stops[Math.min(game.journey?.stopIndex ?? 0, Math.max(0, stops.length - 1))];
  const nextSt = stDef ? route.stations?.find((x) => x.id === stDef.stationId) : null;
  if (nextSt) {
    const sMark = nextSt.stopMarker ?? nextSt.centerS ?? (nextSt.platformStart + nextSt.platformEnd) * 0.5;
    const marker = resolveNextStationMarker({
      playerS: sNow,
      nextStationS: sMark,
      sMax,
      getPlayerTrackOffset: getPlayerScaledOffset,
      projectTrackPoint,
      W,
      H,
    });
    if (marker) {
      if (marker.onScreen) {
        ctx.fillStyle = '#22d3ee';
        ctx.strokeStyle = '#082f49';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(marker.x, marker.y, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (marker.y > 20) {
          ctx.font = '700 9px "Segoe UI", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = '#0b0f15';
          ctx.strokeText(nextSt.code, marker.x, marker.y - 6.5);
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(nextSt.code, marker.x, marker.y - 6.5);
        }
      } else {
        ctx.save();
        ctx.translate(marker.x, marker.y);
        ctx.rotate(marker.angle + Math.PI / 2);
        ctx.fillStyle = '#22d3ee';
        ctx.strokeStyle = '#082f49';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(0, -5.2);
        ctx.lineTo(5.4, 3.8);
        ctx.lineTo(0, 1.4);
        ctx.lineTo(-5.4, 3.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    if (distEl) {
      const rem = sMark - sNow;
      distEl.textContent = `↑ ${fmtDist(rem)}`;
    }
  } else if (distEl && Number.isFinite(state.remaining)) {
    distEl.textContent = `↑ ${fmtDist(state.remaining)}`;
  }

  // Soft top vignette
  const topFade = ctx.createLinearGradient(0, 0, 0, 18);
  topFade.addColorStop(0, 'rgba(10, 14, 21, 0.5)');
  topFade.addColorStop(1, 'rgba(10, 14, 21, 0)');
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, W, 18);

  // Upright 'N' compass badge with orbiting red North tick
  const nRight = -cosH;
  const nFwd = -sinH;
  const nAng = Math.atan2(nRight, nFwd);
  const nx = 16;
  const ny = H - 36;
  ctx.fillStyle = 'rgba(10, 14, 21, 0.9)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(nx, ny, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const tipX = nx + Math.sin(nAng) * 12.2;
  const tipY = ny - Math.cos(nAng) * 12.2;
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(nx + Math.sin(nAng - 0.34) * 8.6, ny - Math.cos(nAng - 0.34) * 8.6);
  ctx.lineTo(nx + Math.sin(nAng + 0.34) * 8.6, ny - Math.cos(nAng + 0.34) * 8.6);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 8.5px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', nx, ny + 0.5);
}

export default memo(function NextStationMiniMap({ remaining }) {
  const canvasRef = useRef(null);
  const staticCanvasRef = useRef(null);
  const distRef = useRef(null);
  const remainingRef = useRef(remaining);
  remainingRef.current = remaining;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    if (!staticCanvasRef.current) staticCanvasRef.current = document.createElement('canvas');
    const staticCanvas = staticCanvasRef.current;
    const dpr = Math.max(2, Math.min(3, window.devicePixelRatio || 1));
    const tw = Math.round(CANVAS_W * dpr);
    const th = Math.round(CANVAS_H * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    if (staticCanvas.width !== tw || staticCanvas.height !== th) {
      staticCanvas.width = tw;
      staticCanvas.height = th;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    let lastPlayerS = NaN;
    let lastRouteId = '';
    let lastResetVersion = -1;
    let lastTurnoutCount = -1;
    let lastRich = null;
    let lastHeadlight = null;
    let lastSigHash = '';
    let lastStopIdx = -1;
    let lastLoco = '';
    let lastConsist = '';

    const tick = () => {
      if (!ROUTE?.geometry) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const s = game.train?.routeDistance ?? 0;
      const sMin = s - CHASE_CAM.behind - 380;
      const sMax = s + CHASE_CAM.ahead + 380;
      const rich = richWorldOn();
      const sigHash = computeVisibleSignalHash(game.signalling?.up, s - CHASE_CAM.behind, s + CHASE_CAM.ahead);
      const tCount = game.turnouts?.activeCount ?? 0;
      const resetV = game.resetVersion ?? 0;
      const stopIdx = game.journey?.stopIndex ?? 0;
      const loco = game.settings.locomotive ?? 'wap7';
      const consist = `${game.settings.coachLivery ?? 'red'}:${game.settings.coachCount ?? ''}:${game.settings.wagonCount ?? ''}`;
      const headlight = !!game.headlight;

      const staticDirty =
        ROUTE.id !== lastRouteId ||
        resetV !== lastResetVersion ||
        Math.abs(s - lastPlayerS) > 0.015 ||
        tCount !== lastTurnoutCount ||
        rich !== lastRich;

      const needsDynamic =
        staticDirty ||
        hasActiveVisibleAi(sMin, sMax, rich) ||
        sigHash !== lastSigHash ||
        stopIdx !== lastStopIdx ||
        loco !== lastLoco ||
        consist !== lastConsist ||
        headlight !== lastHeadlight;

      if (needsDynamic) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderMiniMapFrame(ctx, staticCanvas, !staticDirty, { remaining: remainingRef.current }, CHASE_CAM, CHASE_SPACING, CANVAS_W, CANVAS_H, distRef.current);
        lastRouteId = ROUTE.id;
        lastResetVersion = resetV;
        lastPlayerS = s;
        lastTurnoutCount = tCount;
        lastRich = rich;
        lastSigHash = sigHash;
        lastStopIdx = stopIdx;
        lastLoco = loco;
        lastConsist = consist;
        lastHeadlight = headlight;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="hud-minimap" aria-label="Fixed low chase 2.5D minimap">
      <canvas ref={canvasRef} className="hud-minimap__canvas" width={CANVAS_W} height={CANVAS_H} />
      <div ref={distRef} className="hud-minimap__dist num">
        ↑ {fmtDist(remaining)}
      </div>
    </div>
  );
});
