// Where each hub sits on the Bharat Network map. The map is a SCHEMATIC
// network diagram (like a metro map), not a drawn outline of India — see the
// map-legality note in docs/NETWORK_PLAN.md. Positions come from approximate
// city latitude/longitude, projected and then nudged apart where two stations
// would overlap (Mumbai CSMT / Mumbai Central). Pure data + one function.

/** Approximate [latitude, longitude] of each hub, degrees — for layout only. */
export const HUB_LATLON = {
  NDLS: [28.64, 77.22],
  AGC: [27.16, 78.0],
  GWL: [26.22, 78.18],
  VGLJ: [25.45, 78.57], // Virangana Lakshmibai Jhansi (renamed from JHS, 2022)
  BPL: [23.27, 77.41],
  ET: [22.61, 77.76],
  NGP: [21.15, 79.09],
  BPQ: [19.85, 79.35],
  KZJ: [17.97, 79.5],
  BZA: [16.52, 80.62],
  GDR: [14.15, 79.85],
  MAS: [13.08, 80.27],
  CNB: [26.45, 80.35],
  PRYJ: [25.45, 81.83],
  DDU: [25.28, 83.12],
  GAYA: [24.8, 85.0],
  DHN: [23.79, 86.43],
  ASN: [23.68, 86.98],
  HWH: [22.58, 88.34],
  KGP: [22.34, 87.32],
  BLS: [21.49, 86.93],
  CTC: [20.46, 85.88],
  BBS: [20.27, 85.84],
  KUR: [20.13, 85.62],
  VSKP: [17.72, 83.29],
  KOTA: [25.18, 75.83],
  RTM: [23.33, 75.04],
  BRC: [22.31, 73.18],
  ST: [21.2, 72.84],
  MMCT: [18.97, 72.82],
  CSMT: [18.94, 72.84],
  KYN: [19.24, 73.13],
  PUNE: [18.53, 73.87],
  SUR: [17.66, 75.91],
  WADI: [17.06, 76.99],
  GTL: [15.17, 77.37],
  RU: [13.64, 79.51],
  AJJ: [13.08, 79.67],
  KPD: [12.97, 79.14],
  JTJ: [12.56, 78.57],
  SBC: [12.98, 77.57],
  BSL: [21.05, 75.78],
  MMR: [20.25, 74.44],
  R: [21.25, 81.63],
  BSP: [22.08, 82.15],
  JSG: [21.86, 84.03],
  TATA: [22.77, 86.2],
  GMO: [23.87, 86.15],
  ADRA: [23.5, 86.68],
  HIJ: [22.32, 87.3],
  IGP: [19.7, 73.56],
  BWT: [12.99, 78.18],
};

/** Hand nudges (map units) where projected hubs would sit on top of each other. */
const NUDGE = { CSMT: [10, 18], MMCT: [-14, -10], BBS: [-6, 12], CTC: [8, -8], KYN: [10, -14], ASN: [6, -6], DHN: [-6, 6], GMO: [-12, -8], KGP: [-14, -6], HIJ: [8, 14], ADRA: [4, 4] };

export const MAP_W = 960;
/** Left margin, so labels drawn to the left of west-coast hubs (Mumbai) stay on the map. */
const PAD_X = 110;
export const MAP_H = 800;

/** Hubs whose label sits to the LEFT of the dot (so it doesn't cover a neighbour or leave the map). */
export const LABEL_LEFT = new Set(['SBC', 'MMCT', 'CSMT', 'KGP', 'HIJ', 'ET', 'BPL']);

/** Map position [x, y] of a hub (or null if it has no coordinates). */
export function hubXY(code) {
  const ll = HUB_LATLON[code];
  if (!ll) return null;
  const [lat, lon] = ll;
  const n = NUDGE[code] ?? [0, 0];
  return [Math.round((lon - 71) * 42 + PAD_X + n[0]), Math.round((30 - lat) * 44 + 20 + n[1])];
}
