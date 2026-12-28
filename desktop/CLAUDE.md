# CLAUDE.md — Bharat Rail Simulator (desktop)

Read this first and you should not need to explore the repo to start work.
Current as of **2026-12-22** (matches web commit `9517697`; Tauri overhaul Phases 0–4 implemented and unit-tested; runtime GT 710 measurement & NSIS installer verification pending). **If you change something this file describes, update this file in the same turn** — see §9.

---

## 1. What this is

A standalone Windows desktop Indian-railways driving simulator: drive a WAP-7, WAG-9, WAP-4, WCAM-1, WDM-3D diesel or an 8-car Vande Bharat with LHB/ICF coaches (choosable train length) or BOXN/BCNA/BTPN freight over six featured corridors (Delhi mainline, Bhor Ghat, Konkan, Pamban Bridge, Gatimaan corridor, Bengal suburban) plus generated Bharat Network legs across India. Real physics numbers, gradients, multi-stop timetables, per-axle recorded rail audio, live MACLS signalling, Kavach ATP, VCD, wheel slip, driver school, run cards, PNG photo mode, and portable install-folder persistence.

Stack: **JavaScript (no TypeScript), React 19, Vite 8, Three.js 0.187, React Three Fiber 9, Tauri 2.9 (Rust backend, WebView2 on Windows).**

```bash
# Run from desktop/
npm run dev          # Vite dev server (http://localhost:5173; serves desktop/assets/ at /assets/)
npm test             # node --test "src/**/*.test.js" — 303 tests across 38 files
npm run build        # static dist/ (bundles/ + index.html; assets/ stay external beside the exe)
npm run preview      # serve dist/ + desktop/assets/ for CPU profiling (Chrome DevTools 4x)
npm run tauri:dev    # desktop app in dev mode
npm run tauri:build  # production Windows NSIS installer

# Run from desktop/src-tauri/
cargo check
cargo clippy --all-targets
cargo test           # 19 Rust unit tests (assets, route_pack, store, sysinfo_probe, updater, window_state)
```

## 2. Hard rules & Owner decisions (D1–D5)

1. **Work only in `desktop/`.** Ignore the root `MVP_SPEC.md` / `README.md` (abandoned Unreal Engine version) and never re-introduce browser-hosting, ad, gzip, or bot-gate workarounds into the desktop app.
2. **JavaScript, not TypeScript** in `src/` (Rust in `src-tauri/`). Owner is a beginner in game dev: explain plainly and implement in small, verifiable steps.
3. **Owner decision D1 — GT 710 2 GB Medium 40–50 FPS target:** Exception to any blanket "60 FPS on any hardware" rule. GeForce GT 710 class GPUs detect to `medium`, which trades visual cost for bandwidth (`cheapMaterials: true` Lambert world surfaces, train-only PCF shadows, `maxDpr: 1.0`, `minDpr: 0.75`, `antialias: false`, `fpsDown: 36` / `fpsUp: 46` so 40–50 FPS never triggers an automatic preset drop). `high`/`ultra` scale up on RTX/RX/Apple Silicon; `ultraLow`/`low` target 60 FPS on old/integrated GPUs.
4. **Owner decision D2 — Per-cell deterministic generation (Classic-exact invariant retired):** World generation is seeded per cell (`cellSeed.js`). The old "Classic scenery = exact original output" invariant is retired for desktop. Evicted cells are disposed from GPU/RAM and **regenerated deterministically** when revisited rather than cached in RAM.
5. **Owner decision D3 — Portable `<install_dir>/data/`, `<install_dir>/game_data/`, `<install_dir>/updates/`, NSIS-only:** `bundle.targets` is `["nsis"]` (`installMode: "currentUser"`). Bundled `assets/` install into `<resource_dir>/game_data/` (including 110 pre-baked `BRSP` v1 `.bin` route packs in `game_data/routes/`, 352.12 MB total) and are served via `brs://` (`http://brs.localhost/` in WebView2; `/routes/<id>/<kind>/<cell>` served by Rust `route_pack.rs` with CRC32 validation). All persistent state, WebView2 profile (`data/webview/`), screenshots (`data/screenshots/`), and logs (`data/logs/`) live under `<install_dir>/data/`. Updates download into `<install_dir>/updates/` (minisign-verified via `updater.rs`), launch NSIS with `/P /UPDATE /R`, and are auto-deleted on error/cancel, next startup, and non-update uninstall (`src-tauri/nsis/hooks.nsh`).
6. **Owner decision D4 — StartScreen external links kept for now:** `CREATOR` / `SUPPORT_URL` and credit links in `StartScreen.jsx` remain unchanged for now; opening external links in the system browser via Rust is deferred.
7. **Owner decision D5 — Zero new npm or Rust dependencies:** Persistence uses Rust `std::fs` + existing `serde_json` JSON files behind `src/game/state/storage.js`. `rusqlite`, `sysinfo` (`deviceMemory` cap at 8 GB is accepted), and `plugin-opener` are not used. Never add an npm or Cargo dependency without explicit owner approval.
8. **Additive & preset-gated:** Do not break working gameplay, audio, or presets when adding features. New visual effects must sit behind a `QUALITY_PRESETS` key or setting; always state the draw-call and GPU cost of anything new.
9. **Licence discipline:** Before adding any external asset, record source URL, creator, licence, format, and triangle count in `assets/models/*/*-LICENSE.txt` or `assets/audio/*/CREDITS.md`. Never invent URLs or licences. Procedural geometry (`world/models/`) is the always-safe fallback.
10. **Background ambience must come and go:** `ambience: 'occasional'` is the default; never loop background ambience non-stop for the whole journey.
11. **Keep pure modules pure:** Modules in `simulation/`, `routes/`, `world/{cellSeed,terrainGen,trackGen,sceneryGen,worldStreamer}.js`, `state/{detectQuality,loadSettle,modelNeeds,storage,records}.js`, `audio/{railAcoustics,railSounds}.js`, and `components/Cameras/drone.js` must have zero Three.js, React, or DOM imports so `node --test` runs cleanly.
12. **Don't claim a feature works unless verified** (`npm test`, `npm run build`, `cargo check / clippy / test`, and runtime check when applicable). Ask before starting each new feature.

## 3. Architecture in brief

- **Route coordinates:** Track is straights + arcs + vertical profile; any world position is `s` (metres along the line). `route.sample(s)` yields world `(x, z, y, heading, lx, lz)`. Scenery uses `(s, lat)`; `terrain.groundY(s, lat)` interpolates the exact rendered `terrain.grid` triangles.
- **Frame loop:** `game` (`state/gameStore.js`) is a **plain mutable object**. `SimulationDriver.jsx` runs first (`-3`) for fixed `1/60 s` physics steps (`MAX_FRAME_DELTA = 0.1`, interpolating `renderDistance` between steps), journey rules, signalling/Kavach/VCD/incidents, AI traffic, audio, and ~10 Hz HUD snapshots (`publish()`, only while `screen === 'playing'`).
- **Guard coaches, generator cars and loco lamps (web `9517697`):** `vanAt` / `vanTurned` (gameConfig) put vans at the ends of ICF and LHB rakes in place of ordinary coaches (count and length unchanged); rules, models and `VAN_LAYOUT` as in `web/CLAUDE.md` §5. Lamps come from `LOCOMOTIVES[id].lamps`. Desktop only: the far-view van texture is half size when `coachCanvas` ≤ 2048, and its side material is named `VanSideWindows` so the clearcoat upgrade skips it (a copied material would not follow the lamps). Up to +7 draw calls on Medium.
- **Off-thread world generation & cell streaming (1C / 1D):** `GameCanvas.jsx` `RouteWorld` owns one `createWorldGenCoordinator()` wrapping `worldGenClient.js` → `worldGen.worker.js`. Per-cell typed-array/Kit buffers transfer zero-copy to the main thread (`sync` fallback in Node tests or on worker error). `worldStreamer.js` streams `terrain`, `track`, `scenery` (SoA), and `rich` (merged 32-byte `Kit` buffers) within `backMargin`..`aheadMargin` of the active camera `s`, uploads at most `1–2` cells/frame (`uploadBudget`), evicts out-of-window cells beyond `lruCells` with GPU disposal, and hides > 150 m teleports behind `JumpVeil`.
- **No per-frame React re-renders:** `App.jsx` reads only `screen` and `routeFade`; `InGameHud` consumes the 10 Hz snapshot while driving; `PerfOverlay` writes to a `<pre>` ref at 2 Hz.
- **Instancing & merging:** Repeated objects (sleepers, trees, OHE, road traffic, crowds) use packed `InstancedMesh` pools (`ChunkedInstances.jsx`, `StreamedInstances`) or merged 32-byte-vertex `Kit` meshes (`ChunkedMeshes.jsx`); zero-scaled instances are never used to hide heavy meshes (`mesh.count` packs active slots).
- **Audio & Quality:** Hand-built Web Audio graph (`audioEngine.js`) with `MAX_VOICES` (48) voice capping and sample-accurate rail-joint scheduling. First-run preset is picked by `detectQuality.js` (`parseGpu`, `qualityFor`), then `AdaptiveResolution` adjusts DPR and `lowerQualityAuto()` steps down if needed (`QUALITY_ORDER`).

## 4. File map

Pure-JS simulation/generator/state modules stay free of Three.js/React/DOM imports so `node --test` can run them directly.

| Path | What lives there |
| --- | --- |
| `index.html`, `vite.config.js` | Minimal desktop shell (`<title>Bharat Rail Simulator</title>`); `vite.config.js` builds `dist/bundles/` and runs `serveDesktopAssets()` middleware serving `desktop/assets/` at `/assets/` in dev/preview |
| `src/main.jsx` | Global `error`/`unhandledrejection` logger (`write_log` into `data/logs/brs.log`), pre-mount `store_load_all` + one-time `localStorage` `brs-*` migration (`migrated.json`), `flushStorage` on `beforeunload`, root `<ErrorBoundary scope="app">` |
| `src/desktop/tauriBridge.js` | Safe Tauri/browser wrapper: `isTauri`, `toggleFullscreen`, `setFullscreen`, `isFullscreen`, `quitApp`, `canvasToPngBlob`, `savePngFile` (validated PNG bytes), `savePngToData`, `exportJsonFile`, `importJsonFile` |
| `src/app/App.jsx`, `ErrorBoundary.jsx` | Screen router (`loading`/`title`/`playing`/`paused`/`photo`/`confirmRestart`/`completed`), `F11` fullscreen toggle, `.screen-veil` route switch fade, `window.__BRS__` dev helper; `ErrorBoundary` (`scope="app"` / `scope="world"`) recovery panel |
| `src/game/GameCanvas.jsx` | `<Canvas>`, `RouteWorld` (`createWorldGenCoordinator` + `setTerrainGridOptions` first), `AdaptiveResolution`, `AnisotropyCap`, `PostFX` (`EffectComposer` + `UnrealBloomPass` + `SMAAPass` + `OutputPass` with float `DepthTexture` for reversed depth), `JumpVeil`, context-loss handling |
| `src/game/SimulationDriver.jsx` | Priority `-3` fixed-timestep physics/rules/audio/HUD publish; priority `-0.5` camera `s` projection, `worldGen.tick(camS)`, `openJumpVeil`/`closeJumpVeil`, `warmupResidentWindow` (`gl.compile`, windowed `uploadScene`, `postFxWarmup`), `loadSettle` reveal |
| `src/game/PerfOverlay.jsx` | F3 performance overlay available in release builds (`PerfProbe` inside `<Canvas>` reading `gl.info`; DOM `<pre>` panel updating at 2 Hz + Copy stats; 0 draw calls) |
| `src/game/assetUrl.js` | `assetUrl(path)` — resolves synchronously at module init to `http://brs.localhost/` in Tauri on Windows (WebView2), `brs://localhost/` in Tauri on macOS/Linux (WKWebView/WebKitGTK), or `/assets/` in Vite dev/preview |
| `src/game/config/gameConfig.js` | Physics, `LOCOMOTIVES`, `CONSISTS`, `COACH_TYPES`, `COACH_MODELS`, `LIVERIES`, `DIFFICULTY`, `TRACK`, `FORMATION`, `MODEL_LOAD_RADIUS_M`, 5-tier `QUALITY_PRESETS` (`ultraLow`..`ultra`), live active-route bindings |
| `src/game/routes/` | Route data (`ndls-gzb`, `bhor-ghat`, `konkan`, `pamban`, `gatimaan`, `howrah-bandel`), `index.js`, `buildRoute.js`, `stationLayouts.js`, `stationRules.js`, `timetable.js`, `extraLines.js` (extra running lines), `validateRoute.js`, `activeRoute.js`, `routes.test.js` |
| `src/game/simulation/` | Pure JS + tests: `trainSimulation.js`, `routeMath.js`, `journeyManager.js`, `aiTraffic.js`, `signalling.js`, `kavach.js`, `weatherTimeline.js`, `vcd.js`, `runStats.js`, `driverSchool.js`, `incidents.js`, `hornCodes.js`, `roadTraffic.js`, `boarding.js` (doors + walkers timeline at a halt), `turnouts.js` (points, dispatch, `syncLoopLimits` = 30 km/h into a station loop), `reception.js` (web's planner: only its figures and tests are used here, desktop dispatch decides the platform) |
| `src/game/state/` | `gameStore.js` (`game`, `QUALITY_ORDER`, snapshot sharing, actions), `storage.js` (sync `localStorage`-shaped adapter over Rust JSON files, debounced writes + `flushStorage`, +test), `records.js`, `detectQuality.js` (`parseGpu`, 5-tier `qualityFor`, +test), `renderCaps.js` (`reversedDepth`, `brs-depth`), `loadSettle.js` (+test), `modelNeeds.js` (+test), `useStickyKeys.js`, `sceneRefs.js`, `networkLaunch.test.js` |
| `src/game/audio/` | `audioEngine.js` (`MAX_VOICES` cap on all one-shots, buffer eviction, `.catch` guards), `audioManifest.js`, `announcements.js` (`voiceschanged` wait + safety un-duck timer), `railAcoustics.js` (+test), `railSounds.js` (+test) |
| `src/game/fx/` | Native post-FX, smoke & electric sparks (zero external deps): `fxLogic.js` (+test), `dynamicProbe.js` (time-sliced CubeCamera + planar water), `ssrPass.js`, `volumetricSmoke.js`, `electricSparks.js`, `heatHazePass.js`, `motionBlurPass.js` |
| `src/game/world/` | `routePackFormat.js` (+test: `BRSP` v1 header/TOC/CRC32/quantize), `routePackLoader.js` (+test: Rust chunk endpoint + Range `206` + `DecompressionStream('deflate-raw')`), `cellSeed.js`, `terrainGen.js` (+test), `trackGen.js` (+test), `sceneryGen.js` (+test), `richScenery.js` (per-cell `prepareRichScenery` + `generateRichSceneryCell` Transferable Kits), `worldStreamer.js` (+test), `terrain.js` (`groundY` on `terrain.grid`), `kit.js` (32-byte indexed vertices, `finishRaw`/`kitGeometryFromRaw`), `sceneryAtlas.js` (tile PBR + `TILE.LEAVES` wind-sway mask), `occupancy.js` (+test), `placement.js`, `ChunkedInstances.jsx` (`StreamedInstances`), `ChunkedMeshes.jsx` (`StreamedChunkedMeshes`), `litMaterial.js` (Lambert + `pbr` clearcoat + `wetUniform`), `textures.js` (ballast sleeper pattern, terrain/sleeper/road PBR maps), `biomes.js`, `environment.js`, `glow.js`, `modelBuilder.js`, `geometry.js`, `floorPlans.js`, `lineside.js` (+test: drains, cabins, gangs, huts, hoardings, litter, verge grass, per cell), `neutralSection.js` (+test), `trackLayout.js` (`lines`, `extraLines`, crossovers with `turnout: true`), `roadLayout.js`, `stationBuild.js`, `stationBuildings.js`, `stationSigns.js` |
| `src/game/world/workers/` | `worldGen.worker.js` (`handleWorkerRequest`, `collectTransferables`, `sceneryParams`), `worldGenClient.js` (Web Worker + automatic sync fallback), `worldGen.test.js` |
| `src/game/world/models/` | `trainModels.js`, `coaches.js`, `coachLiveries.js`, `liveryArt.js`, `loadGlbModel.js` (plain `loadAsync` + `MeshoptDecoder` + `downscaleTextures` + `measureLampAnchors`), `roadVehicles.js`, `people.js`, `peopleGeometry.js`, `houses.js`, `props.js`, `plants.js` (near trees/grass + `applyWindSway`), `animals.js` |
| `src/game/components/` | `Train/` (`Train.jsx`, `CabInterior.jsx`, `cabDisplays.js`, `CoachInterior.jsx`), `Track/TrackRoute.jsx`, `Stations/Station.jsx`, `Environment/` (`Atmosphere.jsx` incl. 3-cascade `CSM` & throttled `envRebake`, `Terrain.jsx`, `Scenery.jsx`, `Road.jsx` incl. `dirtyTracker`, `Structures.jsx`, `Landmarks.jsx`, `Signals.jsx`, `SpeedBoards.jsx`, `IncidentBoards.jsx`, `LinesideBoards.jsx`, `TrackMachines.jsx`, `DerailmentSite.jsx`, `PassDust.jsx`, `Weather.jsx`), `People/` (`Crowds.jsx`, `Guard.jsx`), `Cameras/` (`CameraRig.jsx`, `cameraConstants.js`, `drone.js` +test, `droneInput.js`, `photoInput.js`) |
| `src/game/network/` | Bharat Network: `indiaNetwork.js` (generated by `scripts/build-network.mjs`), `generateLeg.js`, `planner.js`, `trip.js`, `mapLayout.js`, `network.test.js` |
| `src/ui/` | `StartScreen.jsx`, `RoutePicker.jsx`, `RouteSpine.jsx`, `RakeLengthStepper.jsx`, `NetworkMap.jsx`, `HUD.jsx`, `SpeedometerDial.jsx`, `CameraPicker.jsx`, `EnvironmentPicker.jsx`, `SettingsPanel.jsx`, `PauseMenu.jsx`, `LoadingScreen.jsx`, `JourneyComplete.jsx`, `PhotoMode.jsx`, `LessonPanel.jsx`, `RestartConfirm.jsx`, `ControlsTable.jsx`, `controlsList.js`, `CustomSelect.jsx`, `HudIcons.jsx`, `Modal.jsx` |
| `src-tauri/` | `tauri.conf.json` (NSIS-only, `../assets/` → `game_data/`, `additionalBrowserArgs`, strict CSP), `Cargo.toml`, `capabilities/default.json`, `nsis/hooks.nsh` (preserves `data/` on update, removes `updates/` on non-update uninstall, prompts on `data/`), `src/lib.rs` (custom window setup, WebView2 `data_directory` move, `brs://` protocol + `route_pack` dispatch, startup `updates/` cleanup, tray, commands), `src/assets.rs` (path sanitizer + Range + MIME incl. `.bin`, 6 tests), `src/route_pack.rs` (cached `.bin` handles, TOC lookup, pure-Rust IEEE CRC32, `/routes/<id>/<kind>/<cell>` serving, 3 tests), `src/updater.rs` (minisign-verified staging in `<install_dir>/updates/`, `/P /UPDATE /R`, 3-layer cleanup, 2 tests), `src/sysinfo_probe.rs` (zero-dep OS RAM, cores, free disk space, 1 test), `src/store.rs` (`<install_dir>/data/` + fallback, atomic store writes, reserved `"window"` key, `runs_append`, `write_log`, `save_png`, `data_info`, `cache_read`/`cache_write`, 2 tests), `src/window_state.rs` (`data/store/window.json`, multi-monitor check, 4 tests), `src/main.rs` |
| `assets/` & `scripts/` | `assets/routes/` (110 pre-baked `BRSP` v1 `.bin` packs + `manifest.json`, 352.12 MB), `assets/models/{locomotive,station,stock,lineside}/*` + `*-LICENSE.txt`, `assets/audio/{rail,horns,ambience}/*` + `CREDITS.md`; `scripts/bake-routes.mjs`, `scripts/build-network.mjs`, `scripts/export-shared.mjs` |

## 5. Invariants — breaking these breaks the game

- **Never call React state per frame.** Mutate `game`, let `publish()` batch (~10 Hz, only when `screen === 'playing'`).
- **Route data are live bindings.** Change routes only via `selectRoute(id)` (`gameStore.js`): it calls `setActiveRoute`, modules re-derive via `onRouteChange`, and `<RouteWorld key={routeId}>` unmounts and disposes the old world. Never cache route data in a module-level `const`. In `worldGen.worker.js`, the worker rebuilds the plain `routeDef` and calls `setActiveRoute` in its own realm.
- **Terrain grid options before children:** `RouteWorld` (`GameCanvas.jsx`) calls `setTerrainGridOptions(terrainGridOptionsFor(quality))` **before** rendering `<Terrain />`, `<Scenery />`, etc., so `terrain.groundY(s, lat)` interpolates the exact same `terrain.grid` triangles that `terrainGen` emits. Never place scenery with raw `naturalAt` / `surfaceAt`.
- **Terrain winding:** terrain triangles must be counter-clockwise seen from above (`terrainGen.js` / `terrainGen.test.js`), or the ground is back-face culled.
- **Streaming, upload budget & jump veil:** `worldStreamer.js` streams cells around `sceneRefs.cameraS` (`SimulationDriver` priority `-0.5`) with LRU cap `quality.lruCells` and `uploadBudget` (`1` on `cheapMaterials`, else `2`). Any camera jump > 150 m triggers `JumpVeil` (`openJumpVeil`/`closeJumpVeil`, 4 s safety cap) until the new window is resident and warmed up.
- **Initial settle & warm-up:** `SimulationDriver` waits for `worldGen.tick` `initialReady` (`Terrain`, `TrackRoute`, `Scenery` windows + `terrainFar`), runs `warmupResidentWindow` (`gl.compile`, windowed `uploadScene`, `sceneRefs.postFxWarmup`), and calls `sceneReady()` only once `worldReady && pendingLoads() === 0` after 15 smooth frames (< 50 ms) or the 5 s cap (`state/loadSettle.js`). Wrap every async GLB load (`Train.jsx`, `Station.jsx`) in `trackLoad(...)`.
- **Context loss & regeneration:** `webglcontextlost` pauses the run and shows a notice; `webglcontextrestored` bumps the `<Canvas key>` epoch to rebuild behind the pause menu. Streamed world cells do **not** keep CPU geometry copies — they regenerate deterministically from `worldGenClient`.
- **Storage & reserved `'window'` key:** Startup (`main.jsx`) awaits `store_load_all`, performs the one-time `localStorage` `brs-*` migration + writes `migrated.json` (while WebView2 still uses the legacy profile for that launch), fills `state/storage.js`, and installs `store_put` as the debounced writer before importing `App.jsx`. Store keys: `brs-settings`, `brs-best`, `brs-records`, `brs-school`, `brs-network`, `brs-depth` (`'log'` forces logarithmic depth buffer). **`"window"` is reserved** by `window_state.rs` (`data/store/window.json`) and rejected by `store.rs::valid_key` — never use `'window'` as a store key.
- **Asset URLs & GLB loading:** Every model, audio, and JSON asset fetch goes through `assetUrl(path)` (`http://brs.localhost/` in Tauri on Windows, `brs://localhost/` on macOS/Linux, `/assets/` in Vite dev/preview). `loadGlbModel.js` calls `GLTFLoader.loadAsync(url)` directly with `MeshoptDecoder`. Keep `MODEL_LOAD_RADIUS_M` / `useStickyKeys` for VRAM/hitch control and `warmModel` for mid-run GLBs. `loadMergedModel` parts are indexed (`ensureIndexed`), so triangle walkers (`foldBerth`) must use `geometry.index`.
- **Graphics presets & material hooks:** `QUALITY_PRESETS` holds all tier settings (`ultraLow`..`ultra`). `litMaterial(params, cheap, { pbr, wet })` keeps `cheap` in material memo deps. `applyWindSway(..., { tileMask: TILE.LEAVES })` masks sway strictly to foliage tiles in `sceneryAtlas.js`. Changing `antialias` recreates the WebGL context; automatic mid-run `antialias` changes hold until `title`/`loading`/`completed`.
- **Depth buffer & shaders:** `reversedDepth()` (`renderCaps.js`) uses `reversedDepthBuffer` where `EXT_clip_control` exists, else logarithmic depth (`brs-depth = 'log'` overrides). When `postFx` is active with reversed depth, `PostFX` uses a 32-bit `FloatType` `DepthTexture` (`makeComposerTarget`). Custom `ShaderMaterial`s must keep the `logdepthbuf` chunks (except `Sky` in `Atmosphere.jsx`, drawn last at `renderOrder` 10 pinned to far). Any opaque material must write depth. Polygon offsets keep their normal negative sign.
- **Physics, signals, limits, couplings, instances:**
  - Gradient force: `stepTrain(..., { grade, bankerTE_kN })`; stopped trains on rising grades are held; traction cuts below BP `4.75 kg/cm²` and above loco max speed; speed never goes negative (`direction` decides travel direction).
  - Speed limits apply until the **rear** clears (`speedLimitFor(limits, rear, front)`); always use `currentSpeedLimit()`, never `SPEED_LIMITS` directly.
  - Starters clear only on guard right-away; SPAD follows `DIFFICULTY[x].spad`.
  - Locos with `standIn: true` stay hidden unless `settings.showStandIns`.
  - Couplings: `firstCoachGap(loco, type)` closes slack via `couplerReach`.
  - Zero-scaled instances still cost every vertex: pack visible vehicles/coaches into front slots and set `mesh.count` (`Train.jsx`, `Road.jsx`, `ChunkedInstances.jsx`).
  - **Exactly one `<SimulationDriver />` inside `RouteWorld`** (two steps physics at 2× speed).
- **Audio:** User gesture unlocks audio; missing clips fall back to synth; `MAX_VOICES` (48) caps all one-shots; per-frame `AudioParam` writes go through `setT`; `setBuzzer(on, key)` shares the cab buzzer; `stationProximityAt` / `roadProximityAt` measure at listener `s` (or `drone.s` via `listenerHintS`); `rail/sounds.json` `"containsHorn": true` suppresses duplicate `playAiHorn()`. `announcements.js` waits up to 1 s for `voiceschanged` and guards un-ducking with a safety timeout.
- **Crowds, interiors, Bharat Network:** `people: 'real'` updates the 64-person near `InstancedMesh` (`aHide`, `PERSON_REACH = 3`); `interior: 'model'` separates `Door_*` and folds `Berth_M_*` (`MODEL_LAYOUTS`); Bharat Network legs (`net-<from>-<to>`) share `buildRoute` + `GAME_MAX_KMH` (130), `junctionBranchSpans`, and `brs-network` trip state.
- **Dev only:** `window.__BRS__` (`App.jsx`, gated by `import.meta.env.DEV`) exposes `view(...)`, `stats()`, `teleport(...)`, `updateSettings`, `cfg`.

- **Rich-only geometry stays inside its cell:** `lineside.js` / `richScenery.js` items are nudged so every vertex and person stays within their 600 m cell and are seeded with `hashSeed(routeId, layer, cell)`. Bump the version in `smartCache.js` (`buildRouteCacheKey`) whenever generated geometry changes, or old cells are read back from the cache.
- **Detail by distance:** `<ChunkedInstances lod={{near, far}}>` swaps a detailed and a simple geometry over the same `items` + `cellSize` (OHE masts: Blender model to 350 m, three boxes beyond). Spilled ballast stones stop at 90 m; rich ballast rows are at least 5 m apart.

## 6. Current state & known gaps

- **Web sync (2026-12-22):** ported from web commits after `8e42636` up to `035679b`. `node scripts/web-sync.mjs` (repo root) lists what is new in web since; `--mark desktop` records a finished port. Differences kept on purpose: desktop's own points/dispatch and platform request (no web-style reception over the down main); 30 km/h limit only for station loops set at least 900 m ahead, not for automatic mid-section crossovers; trees near the line stay desktop's 3D ones; fewer verge tufts where 3D grass is on.
- **Cost of that port on Medium (`__BRS__.stats()`, ndls-gzb, before → after):** open line in the cab at 3000 m 95 → 114 draws, 486k → 926k triangles; town at 1100 m 101 → 128, 763k → 1086k; Ghaziabad in orbit 126 → 138, 1.70M → 1.81M. Frame rate not measured on real GT 710 hardware.

- **Implemented & unit-tested (2026-12-14):** All Phases 0–4 items in `DESKTOP_OVERHAUL_PLAN.md` are implemented on disk — F3 `PerfOverlay`, Discord/browser-bloat removal, `brs://` asset server + `desktop/assets/`, strict CSP + WebView2 flags, `ultra` tier + 5-tier ANGLE GPU detection, packed instances + 32-byte `kit.js` + 1 km `TrackRoute` `setDrawRange` + dirty-range `Road` uploads + shared station textures + distance gating, preset-scaled geometry + two-scale terrain/slope shader, pure per-cell generators + `worldGen.worker.js`/`worldGenClient.js` + `worldStreamer.js` + `JumpVeil`, memo'd HUD + structural-sharing snapshot, allocation-free simulation loops, audio `MAX_VOICES`/eviction + WebView2 speech fixes, 3-cascade `CSM` + PBR maps + player-stock clearcoat + `TILE.LEAVES` wind sway + near trees/grass + `PostFX` warm-up, `ErrorBoundary` + `brs.log` + safe PNG/JSON bridge, `<install_dir>/data/` + `window.json` + WebView2 `data_directory` migration + `nsis/hooks.nsh`.
- **Pending real-hardware & installer verification:**
  1. `npm run tauri:build` NSIS install → play → save → reinstall → uninstall cycle on Windows (`data/` preservation & prompt check, legacy `EBWebView` → `data/webview/` migration check).
  2. Real **GT 710 2 GB** F3 Medium baseline & post-overhaul measurement (target 40–50 FPS, < 650 MB VRAM), plus High/Ultra check on a dGPU and release DevTools CSP check (`0` violations) and `StartScreen` external link behaviour in WebView2.
- **Known quirks & deferred items:**
  - `runs_append` is implemented and exposed in Rust `store.rs` for future `runs.jsonl` log appending; JS `records.js` currently continues writing `brs-records.json` via `store.js`.
  - `Crowds.jsx` near-crowd re-pick vector allocations were left low-priority (runs only on re-pick, not per frame).
  - Single-line routes keep opposing trains parked in loops; bankers on Bhor Ghat are physics + HUD only; WAP-5/diesel/EMU lack GLBs (procedural stand-in hidden by default); `station-building.glb` uses non-CC Sketchfab Standard permission (procedural fallback if removed); `autoQuality` may step down repeatedly on 50 Hz displays.

## 7. Which doc to read, and when

| Doc (in `desktop/`) | Read it when |
| --- | --- |
| `README.md` | Player-facing controls table or quick dev instructions |
| `DESKTOP_OVERHAUL_PLAN.md` | Desktop overhaul architecture, 3.1 preset matrix, Phase 0–4 progress, owner decisions D1–D5, and GT 710 benchmarking protocol |
| `assets/models/*/*-LICENSE.txt` | Checking licence/attribution of a locomotive, wagon, or station GLB |
| `assets/audio/*/CREDITS.md` | Checking licence/credits or adding a rail/horn/ambience recording |

*(Historical feature design specs — `SIMULATION.md`, `DRIVING_RULES.md`, `NETWORK_PLAN.md`, `STATION_REALISM_PLAN.md`, `LIVING_WORLD_PLAN.md`, `CAMERAS_INTERIORS_PLAN.md`, `ASSET_CREDITS.md` — live in `../web/docs/` for reference only; do not copy browser-hosting or network-budget rules into `desktop/`.)*

## 8. Working agreement

- State which file(s) you intend to touch before a non-trivial change.
- Small, verifiable steps; ask the owner before starting a new feature.
- `npm test` (303 JS tests), `npm run build`, and `cargo check` / `cargo clippy --all-targets` / `cargo test` (19 Rust tests) in `src-tauri/` must pass after changes. Add unit tests for pure `simulation/`, `world/`, `state/`, `audio/`, `fx/` logic.
- Prefer extending `gameConfig.js` over hard-coding numbers in components; prefer instancing and procedural geometry over new assets.
- Never add an npm or Rust dependency without asking (D5).

## 9. Keeping this file current

**This file is the project's context cache. A stale cache is worse than none.**
Update it in the same turn as any code change whenever:

| Change | Update |
| --- | --- |
| New, deleted, or renamed file/directory in `src/` or `src-tauri/` | §4 file map |
| New config export, setting, or store key | §4 (`gameConfig` / `state/` rows), §5 |
| New invariant, worker/streaming contract, or per-frame ordering rule | §5 |
| Known limitation resolved or hardware benchmark recorded | §6 |
| New doc added in `desktop/` | §7 |
| Test count, dependency, or build script changes | §1, §8 |
| An owner decision/rule is added or revised | §2 |
