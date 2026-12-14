// Pure scenery atlas tile constants and linear-sRGB color helpers (zero three.js).

export const TILE = {
  PLAIN: 0, // white: colour comes from the vertex colour (trees, props, paint)
  WIN: 1, // plaster + window with a chajja (sunshade); 4 m × 3 m per repeat
  WIN_GRILLE: 2, // plaster + window with a grille
  BRICK: 3, // exposed red brick
  BRICK_WIN: 4, // exposed brick + window opening
  SHUTTER: 5, // rolling shutter, half open
  SHOP: 6, // open shop front with shelves and hanging sachet strips
  MUD: 7, // mud-plastered hut wall
  ROOF_TILES: 8, // Mangalore-style clay tiles
  THATCH: 9,
  TIN: 10, // corrugated sheet
  TARP: 11, // blue tarpaulin
  CONCRETE: 12,
  WALL: 13, // whitewashed boundary wall with grime
  HAY: 14,
  DUNG: 15, // dung cakes (upla / gobar) stacked to dry
  SIGN: 16, // 16…23 shop signboards
  AD: 24, // 24…27 painted wall ads
  LEAVES: 28,
  STONE: 29, // dressed stone blocks (laterite / basalt by vertex colour)
  BARK: 30,
  STRIPES: 31, // red-and-white temple-wall stripes (south India)
};
export const SIGN_COUNT = 8;
export const AD_COUNT = 4;

const srgbToLinear = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));

/** Parse CSS '#rrggbb' / '#rgb' hex string into Three.js linear-sRGB [r, g, b]. */
export function hexToLinearRgb(hex) {
  if (typeof hex !== 'string') return [0, 0, 0];
  let s = hex.trim();
  if (s.startsWith('#')) s = s.slice(1);
  if (s.length === 3) {
    const r = parseInt(s[0] + s[0], 16) / 255;
    const g = parseInt(s[1] + s[1], 16) / 255;
    const b = parseInt(s[2] + s[2], 16) / 255;
    return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
  }
  const n = parseInt(s.slice(0, 6), 16);
  if (Number.isNaN(n)) return [0, 0, 0];
  return [
    srgbToLinear(((n >> 16) & 255) / 255),
    srgbToLinear(((n >> 8) & 255) / 255),
    srgbToLinear((n & 255) / 255),
  ];
}
