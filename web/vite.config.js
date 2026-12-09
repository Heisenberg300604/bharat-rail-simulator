import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, constants as zlib } from 'node:zlib';

// A gzipped copy of a model is shipped only if it saves at least this share of its bytes
// (station-building.glb barely shrinks: its textures are already compressed).
const GZ_MIN_SAVING = 0.05;

/**
 * Reads every model/sound/JSON file in public/assets/ ONCE per build and returns:
 *  - versions: a short content hash per file, keyed by its path under assets/ (e.g.
 *    'models/locomotive/wap7.glb'). `assetUrl()` (src/game/assetUrl.js) appends it as
 *    `?v=<hash>`, so the browser can cache each file for a year (vercel.json) and still
 *    fetches a new copy the moment that one file changes.
 *  - gz: Map(path → gzipped bytes) for the .glb files that gzip well. Vercel's CDN does not
 *    compress .glb, so the build ships `<file>.glb.gz` next to the plain file and the game
 *    downloads that instead (loadGlbModel.js gunzips it; the plain .glb stays as the fallback).
 */
function scanAssets({ gzip }) {
  const root = fileURLToPath(new URL('./public/assets/', import.meta.url));
  const versions = {};
  const gz = new Map();
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(glb|gltf|mp3|wav|flac|ogg|opus|m4a|json)$/i.test(e.name)) {
        const path = relative(root, p).split(sep).join('/');
        const bytes = readFileSync(p);
        versions[path] = createHash('sha1').update(bytes).digest('hex').slice(0, 10);
        if (gzip && /\.glb$/i.test(e.name)) {
          const packed = gzipSync(bytes, { level: zlib.Z_BEST_COMPRESSION });
          if (packed.length <= bytes.length * (1 - GZ_MIN_SAVING)) gz.set(path, packed);
        }
      }
    }
  };
  walk(root);
  return { versions, gz };
}

/** Emits the gzipped models as `assets/<path>.gz` in the build output (respects --outDir). */
function gzipModels(gz) {
  return {
    name: 'brs-gzip-models',
    apply: 'build',
    generateBundle() {
      for (const [path, source] of gz) this.emitFile({ type: 'asset', fileName: `assets/${path}.gz`, source });
    },
  };
}

// base: './' makes the built game work from any sub-folder (e.g. GitHub Pages).
export default defineConfig(({ command }) => {
  const build = command === 'build';
  // dev server: no versions and no .gz (files are always fresh there)
  const { versions, gz } = build ? scanAssets({ gzip: true }) : { versions: {}, gz: new Map() };
  return {
    base: './',
    plugins: [react(), gzipModels(gz)],
    define: {
      __ASSET_VERSIONS__: JSON.stringify(versions),
      // paths under assets/ that have a `.gz` sibling in the build (assetGzUrl in assetUrl.js)
      __ASSET_GZ__: JSON.stringify([...gz.keys()].sort()),
      // True only when Vercel builds the site (it sets VERCEL=1); false on Cloudflare and locally.
      __ON_VERCEL__: JSON.stringify(Boolean(process.env.VERCEL)),
    },
    build: {
      // Vite's content-hashed JS/CSS go to /bundles/ (cached forever, see vercel.json), kept apart
      // from the unhashed files copied from public/assets/ to /assets/.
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
  };
});
