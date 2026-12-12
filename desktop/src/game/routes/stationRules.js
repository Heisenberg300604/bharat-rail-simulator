// Station realism rules (docs/STATION_REALISM_PLAN.md, S1/S2/S6). Pure JS: no
// Three.js / React, unit-tested in network.test.js.
//
// SOURCED: amenities per NSG category (Railway Board circular 9 Apr 2018, as
// reported by CAG Report No. 31 of 2026); signage (Railway Board "Standard
// Signages for Railway Stations", March 2023): "Junction" is written "Jn.",
// tertiary boards are round, 1 m across, centre 2 m above the platform, platform
// number boards 25 × 25 in repeated every 100 m.
// GAME RULES (labelled): at most 6 platform faces drawn; seats/taps are scaled to
// the length of platform the game draws; halts (no researched category) are
// treated as NSG-5 (wayside) or NSG-6 (country halt).

/** Most platform faces drawn at one station (CSMT's 18 or Howrah's 24 would cost too much). Game rule. */
export const MAX_PLATFORM_FACES = 6;

/** Signage geometry (RB signage booklet, 2023). */
export const SIGNAGE = {
  tertiaryDiameter: 1.0, // m
  tertiaryCentre: 2.0, // m above the platform
  tertiaryEvery: 20, // m: one on every other canopy post (≈ one per coach length, so every compartment sees one); game spacing
  numberBoard: 0.635, // 25 in square
  numberEvery: 100, // m
  hangingClear: 2.5, // m clear of the floor
};

/**
 * Hub station layout for a real platform count (double line). 3 faces or fewer: PF1 + one island;
 * 4–5: PF1, an island and PF4; 6 or more: PF1, two islands and PF6.
 */
export function hubLayoutFor(platforms) {
  if (!Number.isFinite(platforms)) return 'terminal';
  if (platforms >= MAX_PLATFORM_FACES) return 'terminal6';
  if (platforms <= 3) return 'terminal3';
  return 'terminal';
}

// RB minimum amenities per category (2018). seats/taps are per platform; roof is the minimum roofed area.
const RB = {
  NSG1: { taps: 20, seats: 150, roofM2: 500, fob: 'covered', escalators: true, cctv: true, indicators: true, tactile: true },
  NSG2: { taps: 20, seats: 150, roofM2: 500, fob: 'covered', escalators: true, cctv: true, indicators: true, tactile: true },
  NSG3: { taps: 20, seats: 125, roofM2: 400, fob: 'covered', escalators: true, cctv: false, indicators: true, tactile: false },
  NSG4: { taps: 20, seats: 100, roofM2: 200, fob: 'covered', escalators: false, cctv: false, indicators: false, tactile: false },
  NSG5: { taps: 8, seats: 50, roofM2: 50, fob: 'open', escalators: false, cctv: false, indicators: false, tactile: false },
  NSG6: { taps: 2, seats: 10, roofM2: 50, fob: 'none', escalators: false, cctv: false, indicators: false, tactile: false },
};

/**
 * What the game draws for a station category. `null` (classic routes, unknown grade) = today's
 * station exactly. Bench spacing is a multiple of the 10 m canopy-post pitch (benches sit between posts).
 */
export function amenitiesFor(category) {
  const rb = RB[category];
  if (!rb) return { category: null, benchEvery: 28, waterBooths: 1, canopyMax: Infinity, fob: 'covered', escalators: false, cctv: false, indicators: true, tactile: false };
  const benchEvery = rb.seats >= 150 ? 10 : rb.seats >= 100 ? 20 : rb.seats >= 50 ? 30 : 60;
  return {
    category,
    benchEvery,
    waterBooths: rb.taps >= 20 ? 2 : 1,
    // the game keeps today's long canopies for NSG-1–3 (the RB figure is only a minimum) and shortens them below
    canopyMax: rb.roofM2 >= 400 ? Infinity : rb.roofM2 >= 200 ? 160 : rb.roofM2 >= 50 && rb.seats >= 50 ? 110 : 40,
    fob: rb.fob,
    escalators: rb.escalators,
    cctv: rb.cctv,
    indicators: rb.indicators,
    tactile: rb.tactile,
  };
}

/** Board names: "Junction" is written "Jn." (RB signage booklet); Hindi "जंक्शन" → "जं." as on IR boards. */
export function boardNames(name, hindi) {
  return {
    en: String(name ?? '').replace(/\s+Junction\b/i, ' Jn.'),
    hi: String(hindi ?? name ?? '').replace(/\s*जंक्शन/, ' जं.'),
  };
}

/**
 * Look of an intermediate halt on a double line (S6, game rule until halt facts are researched).
 * The network's halts are stops of named express trains (docs/NETWORK_SOURCES.md), i.e. towns, so
 * they are full wayside stations (two side platforms, office, open FOB = NSG-5). A "… Road" station —
 * on IR usually a small station serving a town some distance away — gets the country-halt look (two
 * short platforms, tin shelters, a hand pump, no FOB = NSG-6).
 */
export function haltLookFor(code, name = '') {
  return /\sRoad$/i.test(String(name).trim()) ? 'countryHalt' : 'halt';
}

/** Game category of a halt look (halts have no researched category). */
export const HALT_CATEGORY = { halt: 'NSG5', countryHalt: 'NSG6', crossing: 'NSG5', haltSingle: 'NSG6' };
