# Mission: Full Desktop Optimization, Bug-Fix, and Hardening Pass (Bharat Rail Simulator)

You are executing a complete engineering overhaul on the **Bharat Rail Simulator Desktop** (Tauri v2 + React 19 + Three.js + Vite) codebase. Fix every item below in phase order without breaking gameplay, simulation physics, or existing unit tests.

## Non-Negotiable Execution Rules

1. **Use terminal commands for all inspection, cleanup, testing, and verification.** Never assume a build or test passes; run the commands and inspect their output.
2. **DO NOT delete, move, or modify `refrence/`.** Keep the entire `refrence/` directory intact.
3. **Run verification commands after every phase** before moving to the next phase. Fix any compiler warning, lint error, or test failure immediately.
4. **Stay inside the desktop project root.** Do not add new npm or Cargo dependencies unless a phase explicitly requires one.

---

## Phase 0: Baseline Capture and Safe Asset Cleanup

Run baseline checks first and record the starting bundle sizes and test counts:

```bash
npm test
npm run build
node -e "const fs=require('fs'); for (const f of fs.readdirSync('dist/bundles')) console.log(f, (fs.statSync('dist/bundles/'+f).size/1024).toFixed(1)+' KB');"
cargo test --manifest-path src-tauri/Cargo.toml
```

Audit and remove confirmed dead assets (keep `refrence/` untouched):

1. Check if `male_base_single_model.glb` or `female_base_single_model.glb` are referenced anywhere in `src/`:
   ```bash
   node -e "const fs=require('fs'),p=require('path'); const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):p.join(d,e.name)); const hits=walk('src').filter(f=>/(male|female)_base_single_model/.test(fs.readFileSync(f,'utf8'))); console.log('Refs:', hits);"
   ```
   If `Refs: []`, delete `assets/models/people/` (`5.92 MB`) using Node or shell commands.
2. Inspect `assets/audio/horns/horns.json` and `assets/audio/rail/sounds.json`. WebView2 decodes `.flac` and `.mp3` natively:
   - Remove uncompressed `.wav` duplicates (`assets/audio/horns/horn-kerala.wav`, `assets/audio/horns/horn-rajasthan.wav`) and remove their `fallbackFile` entries from `assets/audio/horns/horns.json`.
   - Confirm via `src/game/audio/railSounds.js` that `roll-ext-fast-b.mp3`, `brake-squeal-2.mp3`, and `squeal-2.mp3` are skipped; delete those unused files and remove their entries from `assets/audio/rail/sounds.json`.
3. Remove empty directory `assets/models/track/` and unused mobile icon directories (`src-tauri/icons/android/`, `src-tauri/icons/ios/`):
   ```bash
   node -e "const fs=require('fs'); for (const p of ['assets/models/track','src-tauri/icons/android','src-tauri/icons/ios']) fs.rmSync(p,{recursive:true,force:true});"
   ```
4. Check `.gitignore` and confirm `dist/`, `src-tauri/target/`, and `*.pdb` are ignored so debug artifacts (`143.6 MB`) are never committed.

---

## Phase 1: Rust Backend, IPC, and Tauri Build (`src-tauri/` + `src/desktop/`)

### 1.1 Fix `src-tauri/src/window_state.rs`
- **Fullscreen guard:** At the top of `capture()`, add `if win.is_fullscreen().unwrap_or(false) { return None; }` so pressing `F11` does not overwrite `data/store/window.json` with fullscreen bounds.
- **Kill OS thread storm:** Replace `thread::spawn` inside `WindowEvent::Moved | WindowEvent::Resized` with a single persistent debouncer thread driven by `std::sync::mpsc::channel()` and `recv_timeout(SAVE_DEBOUNCE)`.
- **Export explicit flush:** Add a `pub fn save_now(app: &AppHandle)` helper and call it before `app.exit(0)` so Quit actions save pending window geometry. On `CloseRequested`, trigger a non-blocking flush or short lock timeout so an active screenshot write cannot freeze window close.

### 1.2 Fix `src-tauri/src/lib.rs`
- Replace `std::thread::spawn` inside `register_asynchronous_uri_scheme_protocol("brs", ...)` with `tauri::async_runtime::spawn_blocking` so concurrent asset fetches reuse a bounded pool.
- Canonicalize `assets_dir` once during `.setup()` before passing it to `app.manage(AssetRoot(...))`.
- Call `window_state::save_now(&app)` before `app.exit(0)` in both `quit_app` and the tray `"quit"` handler.
- Remove the mobile attribute `#[cfg_attr(mobile, tauri::mobile_entry_point)]`.

### 1.3 Harden `src-tauri/src/assets.rs`
- **Symlink boundary check:** Resolve `full.canonicalize()` and reject with `403`/`404` if it does not satisfy `canonical.starts_with(canonical_root)`.
- **Support `Method::HEAD`:** Allow `GET`, `HEAD`, and `OPTIONS` (update `Access-Control-Allow-Methods` and `Allow`). For `HEAD`, return the computed status, `Content-Type`, `Accept-Ranges`, `Content-Range` (if partial), and `Content-Length` with an empty body.
- **Single open syscall:** Open `File::open(&full)` once and call `file.metadata()` instead of calling `std::fs::metadata(&full)` before `File::open(&full)`.

### 1.4 Fix Blocking Async I/O and Raw Binary PNG IPC (`src-tauri/src/store.rs` + `src/desktop/tauriBridge.js`)
- In `src-tauri/src/store.rs`:
  - Offload all blocking `std::fs` and `Mutex` calls in `store_load_all`, `store_put`, `runs_append`, `write_log`, and `save_png` via `tauri::async_runtime::spawn_blocking`.
  - Remove redundant `fs::create_dir_all(...)` calls from every write path (directories are already initialized in `resolve_root()`).
  - Remove `file.sync_all()` from `store_put` (keep `write_all` + `flush` + atomic rename, plus a short retry loop on Windows `PermissionDenied` during rename).
  - Rewrite `save_png` to accept raw binary IPC via `tauri::ipc::Request<'_>`: read raw PNG bytes from `tauri::ipc::InvokeBody::Raw(bytes)` and read the filename from header `x-brs-name`. Keep the 8-byte PNG signature and `PNG_MAX_BYTES` checks.
- In `src/desktop/tauriBridge.js`:
  - Update `savePngToData(bytes, name)` to pass `bytes` (`Uint8Array`) directly as the raw body with `{ headers: { 'x-brs-name': name } }` instead of `{ bytes: Array.from(bytes), name }`.

### 1.5 Optimize `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`
- In `src-tauri/Cargo.toml`:
  - Change `crate-type = ["staticlib", "cdylib", "rlib"]` to `crate-type = ["rlib"]`.
  - Add a release profile:
    ```toml
    [profile.release]
    lto = true
    codegen-units = 1
    panic = "abort"
    strip = true
    ```
- In `src-tauri/tauri.conf.json`:
  - Remove `"icons/icon.icns"` from `bundle.icon` (Windows NSIS target only). Confirm `bundle.resources` remains `{ "../assets/": "assets/" }` so `refrence/` is never bundled.

Verify Phase 1 with CLI commands:
```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
```

---

## Phase 2: 3D Rendering and Frame Pacing Fixes

### 2.1 Eliminate Double Per-Frame Scene Traversal (`src/game/components/Environment/Atmosphere.jsx`)
- Delete both per-frame `syncCsmMaterials(csmRef.current, scene)` calls (`useFrame(..., -4)` and inside the main `useFrame` block).
- Keep the single `syncCsmMaterials(state, scene)` on CSM mount inside `useLayoutEffect`.
- Ensure dynamically mounted lit materials in `Road.jsx`, `Structures.jsx`, `Landmarks.jsx`, `Station.jsx`, `Signals.jsx`, `Crowds.jsx`, and `Train.jsx` call `sceneRefs.setupCsmMaterial?.(mat)` once on creation.
- In `EnvironmentLighting`, increase `REBAKE_MIN_S` from `4` to `15` (or rebake only when `weatherBand` actually transitions by a significant threshold) so `'changing'` weather does not stall the main thread every 4 seconds.

### 2.2 Fix Clearcoat Shader Stutter and Night Glow Uploads (`src/game/components/Train/Train.jsx`)
- Apply `upgradeToClearcoat` to player locomotive and coach carbody materials *before* calling `warmModel(parts)` so the actual `MeshPhysicalMaterial` shaders compile off-screen instead of mid-drive.
- Track a dirty flag / last-written buffer for `lamps.others` so `lamps.others.instanceMatrix.needsUpdate` and `instanceColor.needsUpdate` are only set when AI or parked lamp positions or count actually change.

### 2.3 Stop Auto-Quality Mid-Drive Rebuilds and PostFX Target Thrashing (`src/game/GameCanvas.jsx`)
- In `RouteWorld`: do not include mid-drive `autoQuality` changes in `genKey` while `game.screen === 'playing' || game.screen === 'photo'`. Hold structural regeneration (`gridOpts.rowStep`, `trackStepM`, `sceneryDensity`) until returning to `title`, `loading`, or `completed`, matching the existing `aa` hold pattern.
- In `PostFX` and `AdaptiveResolution`: debounce `syncComposerSize` by at least 250 ms (or clamp DPR steps while `postOn` is true) so `f.comp.reset(makeComposerTarget(...))` does not reallocate float depth targets and bloom mipmaps in a feedback loop.

### 2.4 Per-Cell Villager Streaming and Crowd Picker Cleanup (`src/game/components/People/Crowds.jsx` + `src/game/components/Environment/Scenery.jsx`)
- Replace the global `setRichPeople(merged)` array rebuild pattern with per-cell villager tracking (`cellIndex -> people[]`). In `Crowds.jsx`, build and dispose only the individual `InstancedMesh` group for the cell that uploaded or evicted.
- In `Crowds.jsx` `updateNearCrowd`: replace `mesh.uuid + ':' + i` string keys and per-tick `new Set` allocations with numeric slot keys and reusable scratch arrays.

### 2.5 Minor Render Hotspots (`Signals.jsx`, `Landmarks.jsx`, `PassDust.jsx`)
- `src/game/components/Environment/Signals.jsx`: pack active signal lamp faces and glows tightly and set `mesh.count = k` instead of writing `makeScale(0, 0, 0)` into unused slots. Cache the `id -> signal` lookup map per `st` object instead of allocating `new Map([...st.up, ...st.down].map(...))` on every aspect flip.
- `src/game/components/Environment/Landmarks.jsx`: throttle distance culling to ~6 Hz (matching `Terrain.jsx`) instead of computing `Math.hypot` every frame.
- `src/game/components/Environment/PassDust.jsx`: track the highest alive index (`maxAlive`) and pass `maxAlive * 3` / `maxAlive` to `addUpdateRange` so 1 alive particle does not upload all 1,200 slots.

Verify Phase 2 with CLI commands:
```bash
npm test
npm run build
```

---

## Phase 3: World Generation, Worker, and Streaming Optimization

### 3.1 Strip `three` from `worldGen.worker.js` and Lazy-Load Sync Fallback (`worldGenClient.js`)
- In `src/game/world/workers/worldGen.worker.js`: remove `import * as THREE from 'three'`. Replace `new THREE.Color(v)` in `terrainPaletteFor` with a pure hex-to-linear-sRGB helper matching Three.js sRGB-to-linear conversion. Verify identical values in `worldGen.test.js`.
- In `src/game/world/workers/worldGenClient.js`: remove the top-level static `import { handleWorkerRequest, createWorkerState } from './worldGen.worker.js'`. Load it dynamically via `await import('./worldGen.worker.js')` inside `activateFallback()` (and when `forceSync` or non-Worker environments run) so the main bundle does not duplicate worker code.

### 3.2 Priority Worker Queue and Idle Streamer Short-Circuit
- In `src/game/world/workers/worldGenClient.js`: add priority metadata (`priority` / distance) to `requestCell` and dispatch the highest-priority item from `queued` (`track` > near `terrain` > `scenery` > `rich` > far `terrain`) instead of strict FIFO.
- In `src/game/world/worldStreamer.js`: short-circuit `update(cameraS)` when `!forceJump`, `lastCameraS !== null`, `Math.abs(cameraS - lastCameraS) < 8`, and no cells are in `READY` state or awaiting LRU eviction. Reuse scratch collections to eliminate 240/sec idle GC allocations.

### 3.3 Move Near Grass to Worker and Eliminate Scenery Triple Rebuilds (`Scenery.jsx`)
- Move `generateNearGrassCell` out of `src/game/components/Environment/Scenery.jsx` into `worldGen.worker.js` (generated alongside each `scenery` cell and transferred as typed arrays).
- Avoid triple pool rebuilds when `scenery` and `rich` cells arrive or evict at different times: apply removal masks deterministically without rebuilding untouched pools.

### 3.4 Decouple Station GLB Swap and Camera Projection (`Station.jsx`, `SimulationDriver.jsx`)
- In `src/game/components/Stations/Station.jsx`: separate `buildingModel` (`station-building.glb`) rendering from the primary `built` `useMemo` so loading the GLB toggles visibility between the procedural office mesh and the GLB mesh without regenerating the entire station or sign atlas.
- In `src/game/SimulationDriver.jsx`:
  - Replace the brute-force `s += 50` full-route scan in `projectCam` with coarse-to-fine sampling (e.g., 250 m coarse pass then local Newton refinement).
  - Guard `warmupResidentWindow` so `gl.compile(scene, camera)` runs once per route generation rather than on every >150 m camera jump.

Verify Phase 3 with CLI commands:
```bash
npm test
npm run build
node -e "const fs=require('fs'); for (const f of fs.readdirSync('dist/bundles')) console.log(f, (fs.statSync('dist/bundles/'+f).size/1024).toFixed(1)+' KB');"
```
Confirm `worldGen.worker-*.js` dropped sharply (well below the original `285.9 KB`).

---

## Phase 4: Audio Engine and Dev Server Parity

### 4.1 Desktop Audio Tuning (`src/game/audio/audioEngine.js`)
- Preload core ambient groups (`day`, `night`, `wind`, `road`, `rain`, `aiPass`) in low-priority background batches after `firstWave` completes when running under `isTauri()` instead of waiting until mid-drive triggers cause `decodeAudioData` + `makeSeamless` hitches. Keep `requestOnDemand` as a fallback if a group has not finished loading yet.
- Suspend or disconnect `hum` and `invOsc` oscillators when their target gain stays below `SILENT` for `SLEEP_TAUS` (consistent with `fadeVoice`), and stop/disconnect `sea`'s LFO when `sea` sleeps.
- Add a soft cap or pooling guard in `scheduleJoints` so multi-wagon freight rakes do not allocate excessive `StereoPannerNode` instances on the same frame.

### 4.2 Dev Asset Server `Range` Support (`vite.config.js`)
- Update `serveDesktopAssets()` in `vite.config.js` to parse HTTP `Range: bytes=start-end` requests and respond with `206 Partial Content`, `Accept-Ranges: bytes`, and `Content-Range` so dev and preview match `src-tauri/src/assets.rs`.

Verify Phase 4 with CLI commands:
```bash
npm test
```

---

## Phase 5: UI, Store, and Code Splitting

### 5.1 Store Debounce and Structural Sharing (`src/game/state/gameStore.js`)
- Debounce `saveSettings()` by 300 ms (flush immediately on `beforeunload` / `visibilitychange`) so dragging volume or FOV sliders does not spam `store_put` IPC writes.
- Wrap `incident`, `held`, `drone`, and `nextLimit` inside `buildSnapshot()` with the existing `shared()` structural-sharing helper to cut 10 Hz object churn.

### 5.2 App Shell and HUD Polish (`App.jsx`, `HUD.jsx`)
- In `src/app/App.jsx`:
  - Add `if (e.repeat) return;` to the `F11` `keydown` handler.
  - Fix `LoadingLayer` so it does not invoke `setShown(true)` synchronously during render.
- In `src/ui/HUD.jsx`:
  - Remove the static `import { NETWORK } from '../game/network/indiaNetwork.js'`. Resolve hub display names from `trips.trip` metadata (or a tiny map populated when a trip starts) so `HUD.jsx` never pulls the 73 KB network dataset into the core driving bundle.
  - Stabilize `holdProps` handlers (memoized callback factory per flag) instead of allocating 24 closures every 100 ms.

### 5.3 Lazy-Load `NetworkMap` and Fix Pan/Zoom Re-Renders (`StartScreen.jsx`, `NetworkMap.jsx`, `vite.config.js`)
- In `src/ui/StartScreen.jsx`: load `NetworkMap.jsx` via `React.lazy(() => import('./NetworkMap.jsx'))` wrapped in `<Suspense fallback={<div className="modal__note">Loading rail atlas...</div>}>`.
- In `src/ui/NetworkMap.jsx`:
  - Memoize the static India landmass, islands, and base corridor geometry (`React.memo`).
  - Apply pan and wheel-zoom via a ref-updated SVG `<g>` transform matrix (updating React state only on zoom-level label threshold crossings or drag end) instead of re-rendering the entire SVG DOM tree on every pointer move frame.
  - When `isTauri()` is true, replace web-only copy (`"Custom routes save locally in this browser"`) with `"Custom routes save locally on this device"`.
- In `vite.config.js`: split `three` into its own chunk separate from React/R3F in `rolldownOptions.output.codeSplitting.groups`:
  ```js
  groups: [
    { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ },
    { name: 'vendor', test: /[\\/]node_modules[\\/]/ },
  ],
  ```

---

## Phase 6: Final Verification Gate

Run all verification commands in sequence and resolve any errors or warnings:

```bash
npm test
npm run build
node -e "const fs=require('fs'); for (const f of fs.readdirSync('dist/bundles')) console.log(f, (fs.statSync('dist/bundles/'+f).size/1024).toFixed(1)+' KB');"
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
cargo check --release --manifest-path src-tauri/Cargo.toml
node -e "const fs=require('fs'); console.log('refrence preserved:', fs.existsSync('refrence'), fs.readdirSync('refrence'));"
```

After all commands exit `0`, output a short final report with:
1. Before vs. after `dist/bundles/` sizes (in KB).
2. Total disk MB removed from `assets/` and `src-tauri/icons/` (confirming `refrence/` is untouched).
3. Test pass counts for `npm test` and `cargo test`.
4. Any follow-up edge cases observed during verification.