// URL of a file under desktop/assets/ (shipped beside the exe in the desktop app).
// Every model, sound and JSON file the game fetches goes through here.
//  - In the Tauri app the custom scheme `brs` serves that folder (src-tauri lib.rs), which
//    the WebView sees as http://brs.localhost/.
//  - In `npm run dev` / `npm run preview` in a plain browser, a small Vite middleware
//    (vite.config.js) serves the same folder at /assets/.
// The base is chosen once, here, when the module loads. Tauri injects __TAURI_INTERNALS__
// before page scripts run. This file must stay importable from Node (no Tauri imports).

const TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
// WebView2 (Windows) reaches custom schemes as http://<scheme>.localhost/; WKWebView (macOS) and
// WebKitGTK (Linux) use <scheme>://localhost/.
const WINDOWS = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
const BASE = !TAURI ? '/assets/' : WINDOWS ? 'http://brs.localhost/' : 'brs://localhost/';

/** @param {string} path  path under desktop/assets/, e.g. 'models/stock/bvzi.glb' */
export function assetUrl(path) {
  return BASE + path;
}
