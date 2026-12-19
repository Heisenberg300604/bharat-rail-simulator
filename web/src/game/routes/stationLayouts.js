// Station layout presets. Lateral offsets in metres, + = left of the direction
// of travel. Our train always runs on the main line (offset 0). On double
// lines the down main is at −5.3; on single lines the station's loop line is
// at −5.3 instead (that's where a train waits for a crossing).
//
// platforms: [{ id, lat: [edge nearest the tracks… far edge] }]
// tracks:    extra station tracks that fan out from the running line
// canopy:    platform shelter length (m)
// building:  'grand' (big terminus block) | 'small' (wayside station)
export const DOWN_LINE_OFFSET = -5.3;
/** MT1 extra running lines: lateral of the up slow and down slow lines (see world/trackLayout.js EXTRA_LINE). */
export const EXTRA_UP_OFFSET = 9.0;
export const EXTRA_DOWN_OFFSET = DOWN_LINE_OFFSET - 9.0;

export const STATION_LAYOUTS = {
  // Big station: PF1 | UP main | DOWN main | island PF2/3 | T3 | T4 | PF4
  terminal: {
    platforms: [
      { id: '1', lat: [1.78, 10.78] },
      { id: '2 3', lat: [-7.08, -16.08] },
      { id: '4', lat: [-24.94, -32.94] },
    ],
    tracks: [
      { id: 'T3', offset: -17.86 },
      { id: 'T4', offset: -23.16 },
    ],
    canopy: 260,
    building: 'grand',
    fob: true,
  },
  // Bharat Network hubs by real platform count (STATION_REALISM_PLAN S2; stationRules.hubLayoutFor).
  // 3 faces: PF1 | UP | DOWN | island 2/3 | T3
  terminal3: {
    platforms: [
      { id: '1', lat: [1.78, 10.78] },
      { id: '2 3', lat: [-7.08, -16.08] },
    ],
    tracks: [{ id: 'T3', offset: -17.86 }],
    canopy: 220,
    building: 'grand',
    fob: true,
  },
  // 6 faces (the most drawn): PF1 | UP | DOWN | island 2/3 | T3 | T4 | island 4/5 | T5 | T6 | PF6
  terminal6: {
    platforms: [
      { id: '1', lat: [1.78, 10.78] },
      { id: '2 3', lat: [-7.08, -16.08] },
      { id: '4 5', lat: [-24.94, -33.94] },
      { id: '6', lat: [-42.8, -50.8] },
    ],
    tracks: [
      { id: 'T3', offset: -17.86 },
      { id: 'T4', offset: -23.16 },
      { id: 'T5', offset: -35.72 },
      { id: 'T6', offset: -41.02 },
    ],
    canopy: 280,
    building: 'grand',
    fob: true,
  },
  // Country halt on a double line (S6, game look): two narrow side platforms, tin shelters, no FOB
  countryHalt: {
    platforms: [
      { id: '1', lat: [1.78, 6.28] },
      { id: '2', lat: [-7.08, -11.58] },
    ],
    tracks: [],
    canopy: 40,
    building: 'hut',
    fob: false,
  },
  // Wayside halt on a double line: a side platform for each direction
  halt: {
    platforms: [
      { id: '1', lat: [1.78, 7.78] },
      { id: '2', lat: [-7.08, -13.08] },
    ],
    tracks: [],
    canopy: 110,
    building: 'small',
    fob: true,
  },
  // Single-line crossing station: main + loop (−5.3), a platform on each side
  crossing: {
    platforms: [
      { id: '1', lat: [1.78, 7.78] },
      { id: '2', lat: [-7.08, -13.08] },
    ],
    tracks: [{ id: 'L', offset: -5.3 }],
    canopy: 130,
    building: 'small',
    fob: true,
  },
  // Single-line terminus: main, loop and two more tracks with an island platform
  terminalSingle: {
    platforms: [
      { id: '1', lat: [1.78, 10.78] },
      { id: '2 3', lat: [-7.08, -16.08] },
      { id: '4', lat: [-24.94, -32.94] },
    ],
    tracks: [
      { id: 'L', offset: -5.3 },
      { id: 'T3', offset: -17.86 },
      { id: 'T4', offset: -23.16 },
    ],
    canopy: 220,
    building: 'grand',
    fob: true,
  },
  // Single-line halt: one platform, no loop
  haltSingle: {
    platforms: [{ id: '1', lat: [1.78, 7.78] }],
    tracks: [],
    canopy: 70,
    building: 'small',
    fob: false,
  },
};

/** Building/canopy colours. Routes override per region. */
export const STATION_STYLES = {
  delhi: { building: '#b4573f', trim: '#efe4c8', canopy: '#a33a2c', roof: '#8d9894', dome: '#efe4c8' },
  stone: { building: '#8e8a80', trim: '#e9e2d0', canopy: '#2f5d7c', roof: '#7b8a8f', dome: '#e9e2d0' },
  konkan: { building: '#b8553a', trim: '#f3ead6', canopy: '#7a3b2a', roof: '#a4492f', dome: '#f3ead6' },
  coastal: { building: '#e7c66b', trim: '#fbf4dc', canopy: '#2d6f8c', roof: '#8d9894', dome: '#fbf4dc' },
  agra: { building: '#c9785a', trim: '#f2ead8', canopy: '#8a2f2a', roof: '#8d9894', dome: '#f6f2ea' },
  bengal: { building: '#a8432f', trim: '#efe2c4', canopy: '#2e5a3a', roof: '#7d8a86', dome: '#efe2c4' },
  // Bharat Network (N5): regional colours, procedural — not copies of real buildings
  odisha: { building: '#c08a5c', trim: '#f3e6cc', canopy: '#7d3326', roof: '#8a7e72', dome: '#e9d6b4' },
  gujarat: { building: '#d2a878', trim: '#f6ecd8', canopy: '#2f5f74', roof: '#8d9894', dome: '#f6ecd8' },
  deccan: { building: '#9b9489', trim: '#efe8da', canopy: '#2f5d7c', roof: '#7f8a8c', dome: '#efe8da' },
  chennai: { building: '#b4452f', trim: '#f6efe0', canopy: '#7b2c22', roof: '#8a8f8c', dome: '#f6efe0' },
};

/**
 * Station-local x range [x0, x1] (along the track, 0 = platform centre) of platform `i`. Normally the
 * whole platform length; a station with `longPf1` (Kharagpur) has its other platforms at most
 * `otherPfLength` long, centred.
 */
export function platformSpan(station, i) {
  const L = station.platformEnd - station.platformStart;
  if (i === 0 || !station.otherPfLength) return [-L / 2, L / 2];
  const l = Math.min(L, station.otherPfLength);
  return [-l / 2, l / 2];
}
