import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSET_TYPES = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.json': 'application/json',
  '.bin': 'application/octet-stream',
};

/** Parse HTTP `Range: bytes=start-end` matching `src-tauri/src/assets.rs`. */
function parseByteRange(header, len) {
  if (!header || typeof header !== 'string') return { kind: 'full' };
  const trimmed = header.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) return { kind: 'full' };
  const spec = trimmed.slice(6).trim();
  if (!spec || spec.includes(',')) return { kind: 'full' };
  const dash = spec.indexOf('-');
  if (dash < 0) return { kind: 'full' };
  const left = spec.slice(0, dash).trim();
  const right = spec.slice(dash + 1).trim();
  if (left === '' && right === '') return { kind: 'full' };
  if (left === '') {
    if (!/^\d+$/.test(right)) return { kind: 'full' };
    const suffix = Number(right);
    if (!Number.isSafeInteger(suffix) || suffix === 0 || len === 0) return { kind: 'unsatisfiable' };
    return { kind: 'partial', start: Math.max(0, len - suffix), end: len - 1 };
  }
  if (!/^\d+$/.test(left)) return { kind: 'full' };
  const start = Number(left);
  if (!Number.isSafeInteger(start)) return { kind: 'full' };
  let end;
  if (right === '') {
    end = len - 1;
  } else {
    if (!/^\d+$/.test(right)) return { kind: 'full' };
    end = Math.min(Number(right), len - 1);
  }
  if (len === 0 || start >= len) return { kind: 'unsatisfiable' };
  if (start > end) return { kind: 'full' };
  return { kind: 'partial', start, end };
}

/**
 * Serves desktop/assets/ at /assets/ in `npm run dev` and `npm run preview`, the same files the
 * Tauri app serves at http://brs.localhost/ (src/game/assetUrl.js picks the base).
 */
function serveDesktopAssets() {
  const root = resolve(fileURLToPath(new URL('./assets/', import.meta.url)));
  const middleware = (req, res, next) => {
    const method = req.method;
    if (method !== 'GET' && method !== 'HEAD') return next();
    const url = req.url ?? '';
    if (!url.startsWith('/assets/')) return next();
    const notFound = () => {
      res.statusCode = 404;
      res.end('Not found');
    };
    let rel;
    try {
      rel = decodeURIComponent(url.slice('/assets/'.length).split('?')[0]);
    } catch {
      res.statusCode = 400;
      return res.end('Bad request');
    }
    if (rel.includes('..') || rel.includes('\0')) return notFound();
    const file = resolve(root, rel);
    if (!file.startsWith(root + sep)) return notFound();
    let stat;
    try {
      stat = statSync(file);
    } catch {
      return notFound();
    }
    if (!stat.isFile()) return notFound();

    const len = stat.size;
    const rawRange = Array.isArray(req.headers?.range) ? req.headers.range[0] : req.headers?.range;
    const parsed = parseByteRange(rawRange, len);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-cache');
    if (parsed.kind === 'unsatisfiable') {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${len}`);
      res.setHeader('Content-Length', 0);
      return res.end();
    }

    res.setHeader('Content-Type', ASSET_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
    if (parsed.kind === 'partial') {
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${parsed.start}-${parsed.end}/${len}`);
      res.setHeader('Content-Length', parsed.end - parsed.start + 1);
      if (method === 'HEAD') return res.end();
      const stream = createReadStream(file, { start: parsed.start, end: parsed.end });
      stream.on('error', () => res.destroy());
      stream.pipe(res);
      return;
    }

    res.setHeader('Content-Length', len);
    if (method === 'HEAD') return res.end();
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  };
  return {
    name: 'brs-serve-desktop-assets',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

// base: './' makes the built game work from any sub-folder.
export default defineConfig({
  base: './',
  plugins: [react(), serveDesktopAssets()],
  build: {
    // Vite's content-hashed JS/CSS go to /bundles/.
    assetsDir: 'bundles',
    rolldownOptions: {
      output: {
        // Third-party code (three.js, React, R3F) in its own content-hashed chunk: its hash only
        // changes when a dependency does, so returning players keep it cached across game updates.
        // (Rolldown also emits its own ~0.7 kB `rolldown-runtime-<hash>.js` interop helpers, shared
        // by both chunks; groups cannot capture it. Its hash is just as stable.)
        codeSplitting: {
          groups: [
            { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ },
            { name: 'vendor', test: /[\\/]node_modules[\\/]/ },
          ],
        },
      },
    },
  },
});
