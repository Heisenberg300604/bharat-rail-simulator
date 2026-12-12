import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readTextFile, writeFile, writeTextFile } from '@tauri-apps/plugin-fs';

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

export async function setDiscordPresence(details, status) {
  if (!isTauri()) return;
  try {
    await invoke('set_discord_presence', { details, status });
  } catch {
    /* ignore if Discord is unavailable */
  }
}

export async function savePngFile(dataUrl, defaultName) {
  if (!isTauri()) return false;
  const path = await save({
    defaultPath: defaultName,
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
  });
  if (!path) return false;

  const base64 = dataUrl.split(',')[1] ?? '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  await writeFile(path, bytes);
  return true;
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
