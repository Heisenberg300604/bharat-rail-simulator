// URL of a file in public/assets/. Every model, sound and JSON file the game fetches goes
// through here, so that:
//  - in a production build each URL carries `?v=<content hash>` (vite.config.js), and
//    vercel.json lets browsers cache it for a year: a returning player downloads nothing
//    again until that file actually changes;
//  - the whole asset folder can later be served from another host (e.g. a free-egress bucket)
//    by setting VITE_ASSET_BASE (must end in '/', and that host must send CORS headers).
//    Unset (the default) = the game's own /assets/ folder, exactly as before.

//  - a production build also ships a gzipped copy (`<file>.glb.gz`) of every model that
//    gzips well (vite.config.js, `__ASSET_GZ__`): `assetGzUrl()` gives its URL, and
//    loadGlbModel.js downloads that one first (Vercel's CDN does not compress .glb).

// eslint-disable-next-line no-undef
const VERSIONS = typeof __ASSET_VERSIONS__ !== 'undefined' ? __ASSET_VERSIONS__ : {};
// eslint-disable-next-line no-undef
const GZ = new Set(typeof __ASSET_GZ__ !== 'undefined' ? __ASSET_GZ__ : []);
const ENV = import.meta.env ?? {};
const BASE = ENV.VITE_ASSET_BASE || `${ENV.BASE_URL ?? './'}assets/`;

/** @param {string} path  path under public/assets/, e.g. 'models/stock/bvzi.glb' */
export function assetUrl(path) {
  const v = VERSIONS[path];
  return v ? `${BASE}${path}?v=${v}` : `${BASE}${path}`;
}

/**
 * The gzipped copy of a file, given the URL `assetUrl()` made for it: same folder, `.gz`
 * appended to the name, same `?v=` (the copy is made from exactly those bytes). Null when
 * the build has none (dev server, or a file that does not gzip well, e.g. station-building).
 * @param {string} url
 */
export function assetGzUrl(url) {
  if (!GZ.size || typeof url !== 'string' || !url.startsWith(BASE)) return null;
  const q = url.indexOf('?');
  const path = (q < 0 ? url : url.slice(0, q)).slice(BASE.length);
  if (!GZ.has(path)) return null;
  return `${BASE}${path}.gz${q < 0 ? '' : url.slice(q)}`;
}
