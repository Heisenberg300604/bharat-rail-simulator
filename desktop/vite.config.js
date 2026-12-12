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
};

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
    res.setHeader('Content-Type', ASSET_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Cache-Control', 'no-cache');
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
          groups: [{ name: 'vendor', test: /[\\/]node_modules[\\/]/ }],
        },
      },
    },
  },
});
