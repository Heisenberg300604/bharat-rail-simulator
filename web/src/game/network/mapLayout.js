// Where each hub sits on the Bharat Network map, projected from real
// latitude/longitude onto a unified SVG coordinate system alongside an
// interactive SVG outline of India (official extent: 6.7°–37.1° N, 68.1°–97.4° E).
// Pure data + deterministic projection functions.

/** Approximate [latitude, longitude] of each hub, degrees. */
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
  ROHA: [18.45, 73.12],
  RN: [17.0, 73.36],
  MAO: [15.27, 73.97],
  BTJL: [13.99, 74.57],
  MAJN: [12.87, 74.88],
};

/** Hand nudges (map units) where projected hubs would sit on top of each other. */
const NUDGE = { CSMT: [10, 18], MMCT: [-14, -10], BBS: [-6, 12], CTC: [8, -8], KYN: [10, -14], ASN: [6, -6], DHN: [-6, 6], GMO: [-12, -8], KGP: [-14, -6], HIJ: [8, 14], ADRA: [4, 4] };

export const MAP_W = 960;
const PAD_X = 110;
export const MAP_H = 800;

/** Default full-India bounding box in projected SVG coordinates. */
export const INDIA_VIEWBOX = { x: -55, y: -340, w: 1350, h: 1390 };
/** Focused rail-network bounding box (default schematic window). */
export const NETWORK_VIEWBOX = { x: 20, y: -20, w: 920, h: 830 };

/** Hubs whose label sits to the LEFT of the dot (so it doesn't cover a neighbour or leave the map). */
export const LABEL_LEFT = new Set(['SBC', 'MMCT', 'CSMT', 'KGP', 'HIJ', 'ET', 'BPL', 'ROHA', 'RN', 'MAO', 'BTJL', 'MAJN']);

/** Project geographic [lat, lon] into the SVG map plane. */
export function projectLatLon(lat, lon) {
  return [Math.round((lon - 71) * 42 + PAD_X), Math.round((30 - lat) * 44 + 20)];
}

/** Map position [x, y] of a hub (or null if it has no coordinates). */
export function hubXY(code) {
  const ll = HUB_LATLON[code];
  if (!ll) return null;
  const [lat, lon] = ll;
  const n = NUDGE[code] ?? [0, 0];
  return [Math.round((lon - 71) * 42 + PAD_X + n[0]), Math.round((30 - lat) * 44 + 20 + n[1])];
}

/**
 * Simplified geographic polygon of India ([lat, lon] clockwise from northernmost
 * Ladakh/Kashmir boundary, covering full official northern, western, peninsular,
 * eastern, and northeast boundaries).
 */
export const INDIA_MAINLAND_LATLON = [
  // Jammu & Kashmir and Ladakh (north)
  [37.08, 74.55],
  [36.85, 75.9],
  [35.85, 76.85],
  [35.45, 77.9],
  [35.15, 79.35],
  [34.3, 79.6],
  [33.4, 78.9],
  [32.6, 78.6],
  // Himachal & Uttarakhand
  [31.8, 79.05],
  [31.1, 79.85],
  [30.2, 80.95],
  // Nepal border (UP / Bihar / Sikkim)
  [28.8, 80.1],
  [27.95, 81.9],
  [27.45, 84.1],
  [26.9, 86.5],
  [26.65, 88.05],
  [27.15, 88.1],
  [27.95, 88.25],
  [28.1, 88.85],
  [27.25, 88.9],
  // Bhutan border & Siliguri corridor
  [26.85, 89.8],
  [26.85, 91.95],
  // Arunachal Pradesh (northeast)
  [27.7, 91.65],
  [28.1, 92.95],
  [29.1, 94.3],
  [29.35, 96.05],
  [28.35, 97.38],
  [27.45, 97.1],
  // Nagaland, Manipur, Mizoram
  [26.7, 95.3],
  [25.6, 94.95],
  [24.4, 94.55],
  [23.75, 93.4],
  [22.1, 93.3],
  [21.95, 92.65],
  // Tripura & Meghalaya-Bangladesh border
  [23.5, 92.25],
  [23.1, 91.45],
  [24.2, 91.2],
  [25.05, 92.45],
  [25.15, 90.05],
  [26.15, 89.85],
  [26.4, 88.65],
  // West Bengal-Bangladesh border down to Sundarbans
  [25.2, 88.75],
  [24.4, 88.4],
  [23.3, 88.9],
  [22.4, 89.1],
  [21.65, 88.95],
  // East coast (Odisha, Andhra, Tamil Nadu)
  [21.6, 87.65],
  [20.7, 86.95],
  [19.75, 85.95],
  [18.95, 84.65],
  [17.7, 83.42],
  [16.95, 82.35],
  [16.3, 81.45],
  [15.6, 80.35],
  [14.2, 80.2],
  [13.08, 80.36],
  [11.95, 79.88],
  [10.35, 79.9],
  [9.28, 79.32],
  [8.45, 78.15],
  // Kanyakumari (southernmost tip)
  [8.08, 77.55],
  // West coast (Kerala, Karnataka, Goa, Konkan/Mumbai, Gujarat)
  [8.9, 76.55],
  [9.95, 76.22],
  [11.25, 75.75],
  [12.85, 74.82],
  [14.8, 74.12],
  [15.4, 73.78],
  [17.0, 73.25],
  [18.95, 72.74],
  [20.25, 72.72],
  [21.18, 72.62],
  // Gulf of Khambhat & Saurashtra & Kutch
  [22.25, 72.48],
  [21.7, 72.22],
  [20.72, 70.92],
  [21.65, 69.55],
  [22.45, 68.92],
  [22.95, 70.05],
  [22.8, 69.0],
  [23.72, 68.18],
  // Rajasthan & Punjab western border
  [24.3, 70.95],
  [25.75, 70.18],
  [26.95, 69.52],
  [28.0, 70.55],
  [29.1, 72.7],
  [30.15, 73.85],
  [31.3, 74.55],
  [32.5, 74.72],
  [33.7, 73.75],
  [34.6, 73.7],
  [35.4, 74.2],
  [36.3, 73.6],
];

/** Island groups projected in [lat, lon] for completeness. */
export const INDIA_ISLANDS_LATLON = [
  // Andaman & Nicobar
  [
    [13.6, 92.85],
    [13.0, 93.05],
    [12.1, 92.85],
    [11.5, 92.75],
    [11.6, 92.55],
    [12.9, 92.72],
  ],
  [
    [10.8, 92.5],
    [10.55, 92.6],
    [10.5, 92.42],
  ],
  [
    [9.25, 92.75],
    [8.0, 93.55],
    [6.78, 93.85],
    [6.95, 93.65],
    [8.4, 93.15],
  ],
  // Lakshadweep
  [
    [11.6, 72.2],
    [11.0, 72.7],
    [10.1, 73.6],
    [10.3, 73.2],
    [11.3, 72.0],
  ],
];

function toSvgPath(coords) {
  return (
    coords
      .map(([lat, lon], i) => {
        const [x, y] = projectLatLon(lat, lon);
        return `${i === 0 ? 'M' : 'L'}${x},${y}`;
      })
      .join(' ') + ' Z'
  );
}

export const INDIA_MAINLAND_PATH = toSvgPath(INDIA_MAINLAND_LATLON);
export const INDIA_ISLANDS_PATHS = INDIA_ISLANDS_LATLON.map(toSvgPath);

/** Subtle lat/lon graticule reference lines covering India. */
export const INDIA_GRATICULE = {
  lats: [10, 15, 20, 25, 30, 35],
  lons: [70, 75, 80, 85, 90, 95],
};
