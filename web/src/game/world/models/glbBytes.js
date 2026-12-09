// Turning a downloaded `<model>.glb.gz` back into GLB bytes (no Three.js: tested under node).
// The build ships gzipped copies of the models (vite.config.js) because Vercel's CDN does not
// compress .glb. Depending on the server and browser the bytes arrive either still gzipped
// (the usual case: served as a plain file) or already decoded (if a server added
// `Content-Encoding: gzip`), so we look at the first bytes instead of trusting headers.

/**
 * What a downloaded buffer holds: 'gzip' (starts 1f 8b), 'glb' (starts "glTF") or null.
 * @param {ArrayBuffer|Uint8Array} buffer
 */
export function sniffModelBytes(buffer) {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) return 'gzip';
  if (b.length >= 4 && b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46) return 'glb';
  return null;
}

/**
 * Gunzips with the browser's own DecompressionStream (also in Node 18+).
 * @param {ArrayBuffer|Uint8Array} buffer
 * @returns {Promise<ArrayBuffer>}
 */
export async function gunzip(buffer) {
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/**
 * The GLB inside a downloaded `.glb.gz`: gunzipped if it is still gzip, as-is if it was
 * already decoded on the way. Throws if the result is not a GLB (the caller then falls back
 * to the plain .glb).
 * @param {ArrayBuffer} buffer
 * @returns {Promise<ArrayBuffer>}
 */
export async function glbFromDownload(buffer) {
  const kind = sniffModelBytes(buffer);
  if (kind === 'glb') return buffer;
  if (kind !== 'gzip') throw new Error('not a gzip or GLB file');
  const out = await gunzip(buffer);
  if (sniffModelBytes(out) !== 'glb') throw new Error('gunzipped data is not a GLB');
  return out;
}
