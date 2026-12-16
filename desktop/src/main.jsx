import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import './styles/global.css';
import './styles/hud.css';
import ErrorBoundary from './app/ErrorBoundary.jsx';
import { isTauri } from './desktop/tauriBridge.js';
import { fillStorage, setStorageWriter, flushStorage } from './game/state/storage.js';

const root = createRoot(document.getElementById('root'));

// ---- Logging: errors go to data/logs/ through Rust in the desktop app, to the console in a browser.
const LOG_CAP = 200; // per session, so a bug that fires every frame cannot fill the disk
let logged = 0;

function logLine(kind, detail) {
  if (logged++ >= LOG_CAP) return;
  const text = `${new Date().toISOString()} ${kind} ${String(detail).replace(/\s*\n\s*/g, ' | ')}`;
  if (isTauri()) invoke('write_log', { line: text }).catch(() => {});
  else console.error(text);
}

const describe = (err) => err?.stack ?? String(err);

window.addEventListener('error', (e) => logLine('error', `${e.message} (${e.filename}:${e.lineno}:${e.colno}) ${describe(e.error)}`));
window.addEventListener('unhandledrejection', (e) => logLine('unhandledrejection', describe(e.reason)));
window.addEventListener('contextmenu', (e) => e.preventDefault());

// ---- Storage (plan 4.5): in the desktop app, state lives in data/store/ as JSON files.
// Startup loads everything first, so the game's modules read their settings synchronously.
const PREFIX = 'brs-';
const MIGRATED_JSON = '{"v":1}';

async function startStorage() {
  if (!isTauri()) return; // browser: state/storage.js keeps using localStorage

  const loaded = (await invoke('store_load_all')) ?? {};
  const all = {};
  for (const [key, value] of Object.entries(loaded)) all[key] = typeof value === 'string' ? value : JSON.stringify(value);

  if (!all.migrated) {
    // First run of the desktop app: copy the browser's localStorage state into data/store/.
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const json = localStorage.getItem(key);
      if (json == null) continue;
      await invoke('store_put', { key, json });
      all[key] = json;
    }
    await invoke('store_put', { key: 'migrated', json: MIGRATED_JSON });
    all.migrated = MIGRATED_JSON;
  }

  fillStorage(all);
  setStorageWriter((key, json) => invoke('store_put', { key, json }));
}

async function boot() {
  window.addEventListener('beforeunload', () => flushStorage());
  try {
    await startStorage();
  } catch (err) {
    logLine('storage', describe(err)); // the game still starts, on the storage defaults
  }

  // App (and the game modules it imports) evaluate only after the storage is filled.
  const { default: App } = await import('./app/App.jsx');
  const goTitle = () => import('./game/state/gameStore.js').then((m) => m.returnToTitle());
  root.render(
    <StrictMode>
      <ErrorBoundary scope="app" onTitle={goTitle}>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}

boot().catch((err) => {
  logLine('startup', describe(err));
  document.getElementById('root').textContent = 'Bharat Rail Simulator could not start. Please restart the app.';
});
