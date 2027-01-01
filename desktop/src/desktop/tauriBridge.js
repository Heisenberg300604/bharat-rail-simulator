import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { listen } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readTextFile, writeFile, writeTextFile } from '@tauri-apps/plugin-fs';

const PNG_PREFIX = 'data:image/png;base64,';

export function isTauri() {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function toggleFullscreen() {
  if (!isTauri()) {
    if (document.fullscreenElement) {
      await document.exitFullscreen?.();
      return false;
    }
    await document.documentElement.requestFullscreen?.();
    return true;
  }
  return invoke('toggle_fullscreen');
}

export async function setFullscreen(fullscreen) {
  if (!isTauri()) return;
  return invoke('set_fullscreen', { fullscreen: Boolean(fullscreen) });
}

export async function isFullscreen() {
  if (!isTauri()) return Boolean(document.fullscreenElement);
  return invoke('is_fullscreen');
}

export async function quitApp() {
  if (!isTauri()) return;
  return invoke('quit_app');
}

/** A PNG Blob of a canvas (no base64 round trip). Rejects if the browser cannot encode it. */
export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('the image could not be encoded'))), 'image/png');
  });
}

/** PNG bytes from a `data:image/png;base64,` URL (validated) or from a Blob. */
async function pngBytes(image) {
  if (typeof Blob !== 'undefined' && image instanceof Blob) return new Uint8Array(await image.arrayBuffer());
  if (typeof image !== 'string' || !image.startsWith(PNG_PREFIX)) throw new Error('not a PNG data URL');
  const res = await fetch(image);
  return new Uint8Array(await res.arrayBuffer());
}

/** "Save as…" dialog, then write the PNG. Resolves false if the player cancels. */
export async function savePngFile(image, defaultName) {
  if (!isTauri()) return false;
  const bytes = await pngBytes(image); // validate before the dialog opens
  const path = await save({
    defaultPath: defaultName,
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
  });
  if (!path) return false;
  await writeFile(path, bytes);
  return true;
}

/** Writes a PNG into data/screenshots/ with no dialog (Rust `save_png`). */
export async function savePngToData(bytes, name) {
  if (!isTauri()) return null;
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return invoke('save_png', raw, {
    headers: { 'x-brs-name': name || 'screenshot' },
  });
}

export async function exportJsonFile(data, defaultName) {
  if (!isTauri()) return false;
  const path = await save({
    defaultPath: defaultName,
    filters: [{ name: 'JSON Backup', extensions: ['json'] }],
  });
  if (!path) return false;
  await writeTextFile(path, JSON.stringify(data, null, 2));
  return true;
}

export async function importJsonFile() {
  if (!isTauri()) return null;
  const path = await open({
    multiple: false,
    filters: [{ name: 'JSON Backup', extensions: ['json'] }],
  });
  if (!path || Array.isArray(path)) return null;
  const text = await readTextFile(path);
  return JSON.parse(text);
}

/** Reads a cached world cell binary from `<install_dir>/data/cache/` (null if miss). */
export async function readDiskCacheBytes(routeKey, cellKey) {
  if (!isTauri()) return null;
  try {
    const res = await invoke('cache_read', { routeKey, cellKey });
    return res ? new Uint8Array(res) : null;
  } catch {
    return null;
  }
}

/** Writes a cached world cell binary into `<install_dir>/data/cache/`. */
export async function writeDiskCacheBytes(routeKey, cellKey, bytes) {
  if (!isTauri() || !bytes?.byteLength) return false;
  try {
    const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    await invoke('cache_write', raw, {
      headers: { 'x-brs-route': routeKey, 'x-brs-cell': cellKey },
    });
    return true;
  } catch {
    return false;
  }
}

export async function getAppVersion() {
  if (!isTauri()) return null;
  try {
    return await getVersion();
  } catch {
    return null;
  }
}

export async function getSystemInfo() {
  if (!isTauri()) return null;
  try {
    return await invoke('system_info');
  } catch {
    return null;
  }
}

export async function getRoutePackToc(routeId) {
  if (!isTauri() || !routeId) return null;
  try {
    return await invoke('route_pack_toc', { routeId });
  } catch {
    return null;
  }
}

export async function writeAppLog(line) {
  if (!isTauri()) return;
  try {
    await invoke('write_log', { line: String(line ?? '') });
  } catch {
    // ignore log failures
  }
}

export async function checkForGameUpdate() {
  if (!isTauri()) return { status: 'unsupported' };
  const res = await invoke('update_check');
  if (res?.status !== 'available') return { status: 'uptodate' };
  return { status: 'available', version: res.version, notes: res.notes ?? '', update: res };
}

export async function cancelGameUpdate() {
  if (!isTauri()) return;
  try {
    await invoke('update_cancel');
  } catch {
    // ignore cancel errors
  }
}

/** Stages a minisign-verified update into `<install_dir>/updates/`, launches NSIS, and exits. */
export async function installGameUpdate(_update, onProgress) {
  if (!isTauri()) return false;
  let unlisten = null;
  try {
    if (onProgress) {
      unlisten = await listen('brs-update-progress', (ev) => {
        const pct = ev.payload?.percent;
        if (typeof pct === 'number') onProgress(pct);
      });
    }
    return Boolean(await invoke('update_stage_install'));
  } finally {
    unlisten?.();
  }
}

/**
 * Bakes a chunk-boundary RGBA8 grass heatmap in Rust off the UI thread.
 * Receives raw binary bytes (`tauri::ipc::Response`) as an ArrayBuffer with zero JSON parsing.
 */
export async function bakeChunkGrassHeatmap(origin, sizeM, res, tracks, dryBias = 0.25) {
  if (!isTauri()) return null;
  const buf = await invoke('bake_chunk_grass_heatmap', {
    origin,
    sizeM,
    res,
    tracks,
    dryBias,
  });
  return buf ? new Uint8Array(buf) : null;
}

/** Opens an external http(s) URL in the OS default browser (reliable in Tauri WebView2). */
export async function openExternalUrl(url) {
  if (!url) return false;
  if (!isTauri()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  try {
    await invoke('open_external_url', { url });
    return true;
  } catch {
    return false;
  }
}
