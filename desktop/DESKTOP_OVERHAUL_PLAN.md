# Bharat Rail Simulator — Desktop Overhaul Plan

> **Scope:** `f:\Code Projects\Rail_Sim\desktop` (Tauri 2.9 + React 19 + Vite 8 + Three.js 0.187 + React Three Fiber 9)
> **Test suite:** post-Phase-0 cleanup removed `loadGate.test.js` (4) and `glbBytes.test.js` (4); with Phases 1–4 unit tests added, `npm test` now passes **223 tests across 24 JS files** (plus **12 Rust unit tests** in `src-tauri/`).
> **Goal:** overhaul world generation, graphics, performance, stability and code cleanliness for desktop PCs:
> - **Medium runs at a smooth 40–50 FPS on a GeForce GT 710 (2 GB)** (owner's decision D1);
> - 60+ FPS on modern iGPUs and dGPUs on their detected preset;
> - **High/Ultra** scale up on RTX, RX and Apple Silicon desktops.
> **This document is self-contained.** `desktop/GENERATION_PERF_PLAN.md` is not used (owner, 2026-12-12).

---

## Progress (2026-12-14): Phases 0–4 code complete, built, and unit-tested; runtime GT 710 & installer verification pending

All Phase 0–4 implementation items (including Wave 3: `0.7`, `1C` Worker, `1D` Streaming, `3.2` CSM/PBR/wind sway/two-scale ground/PostFX warm-up, `4.4` WebView2 `data_directory` move & NSIS hooks) are implemented, unit-tested (`npm test`), built (`npm run build`), and Rust-verified (`cargo check`, `cargo clippy --all-targets`, `cargo test`). Real-hardware GT 710 F3 measurement, release DevTools CSP check, and full `npm run tauri:build` NSIS install/reinstall/uninstall verification remain pending.

| Item | Status | Notes |
| --- | --- | --- |
| 0.1 Perf overlay | Done (code) | `PerfOverlay.jsx` (F3, `PerfProbe`, 0 draw calls). GT 710 baseline **not yet measured** |
| 0.2 Discord | Done | Removed from JS + Rust (`discord.rs` deleted) |
| 0.3 Web/SEO/CDN strip, assets beside exe | Done | `index.html` trimmed, Vite `serveDesktopAssets()` middleware serves `desktop/assets/` at `/assets/`, `assetUrl` → `http://brs.localhost/` in Tauri (`brs://` scheme in `src-tauri/src/assets.rs` with path sanitizer + Range + 6 Rust tests), `loadGlbModel` plain `loadAsync`, `loadGate`/`glbBytes` deleted, `package.json` updated |
| 0.4 CSP | Done (code) | Per-directive CSP object + `devCsp: null` in `tauri.conf.json`. Release DevTools CSP check pending |
| 0.5 Preset skeleton | Done | `ultra` added to `QUALITY_PRESETS` & `QUALITY_ORDER`, full 3.1 matrix in `gameConfig.js` |
| 0.6 WebView2 flags | Done (code) | `additionalBrowserArgs` per plan (incl. `msSmartScreenProtection` off, owner-approved). Real dGPU/iGPU laptop check pending |
| 0.7 Docs / CLAUDE.md rewrite | Done | `desktop/CLAUDE.md` rewritten for standalone Tauri desktop build (stack, commands, D1–D5 decisions, worker/streamer/storage architecture, verified file map); this progress table updated |
| 1A Quick wins | Done | Packed instances, 32-byte indexed kit vertices, 1 km track pieces with visible-span `setDrawRange` (6 Hz), shared station textures, `Landmarks`/`DerailmentSite` distance hide, flasher/dust/Road vehicle & night-lamp dirty-range uploads only on change (`dirtyTracker`/`flushDirty`), anisotropy 16 (capped per preset) |
| 1B Preset geometry | Done | `sleeperBoxDistance`, `trackStepM`, `terrainRowStep`, low-tier `latLimit` 870, `sceneryAtlasMax`, `coachCanvas`, two-scale ground texture + slope rock/cut blend (`patchTerrainMaterial` on Medium+) |
| 1C Per-cell seeds & Worker | Done | Pure typed-array generators (`cellSeed.js`, `terrainGen.js`, `trackGen.js`, `sceneryGen.js`, `richScenery.js` `prepareRichScenery` + `generateRichSceneryCell` Transferable Kit buffers) + `worldGen.worker.js` & `worldGenClient.js` (sync fallback for Node tests/errors); `Terrain`, `TrackRoute`, `Scenery` consume typed-array/SoA/stride-4 buffers directly (zero `sceneryObjects()` allocation) |
| 1D Streaming / budgeted upload | Done | Pure `worldStreamer.js` (+6 tests): active-window streaming around camera `s`, out-of-window/jump cancellation, LRU eviction (`lruCells`) with GPU disposal & deterministic regeneration, 1–2 cell/frame GPU upload budget, > 150 m `JumpVeil` + `warmupResidentWindow` (`gl.compile`, windowed `uploadScene`, `postFxWarmup`) + `loadSettle` reveal |
| 2.1 HUD & snapshot | Done | Structural sharing in `buildSnapshot`, memo'd HUD parts, `SpeedometerDial` split (static face/scale, live needle/arc), `NetworkMap` rAF, `RoutePicker` memo. `InGameHud` (`App.jsx`) kept isolated |
| 2.2 Sim allocations | Done | `signalling.js`, `incidents.js`, `kavach.js`, `roadTraffic.js` allocation-free; pooled contexts in `SimulationDriver.jsx`; `Crowds.jsx` near-crowd re-pick left low-priority |
| 2.3 Audio | Done | `MAX_VOICES` (48) on all one-shots, horn/route buffer eviction, `.catch` guards on Web Audio calls, `voiceschanged` wait + safety un-duck timer |
| 3.1 Detection & matrix | Done | `parseGpu` + 5-tier `qualityFor` (+tests). GT 710 → `medium` (antialias off, DPR 1.0/0.75, `fpsDown`/`fpsUp` 36/46) |
| 3.2 Visual upgrades | Done (code) | `PostFX` bloom + SMAA (`EffectComposer` with 32-bit float `DepthTexture` for reversed depth) + `postFxWarmup`, 3-cascade `CSM` (`ultra`), train-only ±55 m shadow box (`medium`), smoothstep horizon, `envRebake` throttle (4 s), `wetSheen`, water wave octaves (`pbr`), `makeTerrainPbrMaps`/`makeSleeperPbrMaps`/`makeRoadPbrMaps` + per-tile Kit PBR (`sceneryAtlas.js`), player-stock clearcoat (`Train.jsx`), two-scale ground + slope blend, `windSway` masked strictly to `TILE.LEAVES` (`medium`+), `nearTrees` + grass (`high`/`ultra`). Pending visual & F3 FPS check on real GPUs |
| 4.1 React/WebGL resilience | Done | `ErrorBoundary.jsx` (`app` + `world` scopes), global `error`/`unhandledrejection` logger (`write_log` → `data/logs/brs.log`), context-loss overlay & listener cleanup |
| 4.2 Safe async UI & PNG | Done | `PhotoMode`/`JourneyComplete` try/catch + toasts; `save_png` (validated PNG bytes) + dialog save/export/import |
| 4.3 WebView2 speech | Done | `voiceschanged` wait + safety un-duck timer |
| 4.4 Install-folder storage | Done (code) | `<install_dir>/data/` with `app_local_data_dir()` fallback, `window.json` replacing window-state plugin (`window_state.rs`), WebView2 `data_directory` switched to `data/webview/` once `migrated.json` exists or no legacy `EBWebView` exists (`lib.rs`), `src-tauri/nsis/hooks.nsh` preinstall/postuninstall hooks preserving `data/` on updates and prompting on interactive uninstall. Pending full `npm run tauri:build` NSIS installer verification |
| 4.5 Local storage (no deps) | Done | `state/storage.js` sync adapter over Rust JSON files (`store_load_all`, `store_put`, `runs_append`, `write_log`, `save_png`, `data_info`), reserved `"window"` key guard (`valid_key`), one-time `brs-*` `localStorage` migration in `main.jsx` |

### Risks and runtime/look checks remaining

- **Runtime verification pending (`tauri:build` & GT 710):**
  - First-launch window geometry may briefly show at default size before `window.json` restores it in `window_state::init`.
  - Verify legacy `EBWebView` → `data/webview/` profile handoff on Windows WebView2 and test `StartScreen` external links (`target="_blank"`) in a release build.
  - Verify zero CSP violations in release DevTools console across boot, route switch, GLB load, audio, PNG save, and Worker generation.
  - Test full `npm run tauri:build` NSIS cycle (install → play → save → reinstall/update → uninstall prompt).
  - Measure GT 710 (Medium) and a high-end GPU with the F3 `PerfOverlay` (load time, FPS, 1% lows, draw calls, triangles, VRAM).
- **Look changes (D2):** classic & rich scenery placement differs (per-cell seeds, border ownership), fewer classic buildings at low density, ground heights shift slightly (grid-based `groundY`), ballast stones ~30% smaller, sleepers shifted 0.4 m.
- Distant parked trains beyond the far plane no longer cast shadows. With 48 voices live, the whistle, clicks and thunder are dropped.
- `setTerrainGridOptions` runs at the top of `RouteWorld` (`GameCanvas.jsx`), so scenery reads `groundY` from the same grid the mesh uses — keep that call before children mount.
- The Kavach target object is reused, so snapshot sharing copies it (`kavachTarget` in `gameStore.js`).

### Owner steps (in order)

1. ✅ Move `desktop/public/assets/` → `desktop/assets/` (done 2026-12-12).
2. ✅ Delete the old web/Discord/loadGate/glbBytes files (done 2026-12-12).
3. ✅ `npm install` (done 2026-12-12: 1 package removed, 0 vulnerabilities).
4. ✅ `npm test` (223/223 JS tests pass) & `npm run build` (clean production bundle).
5. ✅ In `src-tauri/`: `cargo check`, `cargo clippy --all-targets`, `cargo test` (12/12 Rust tests pass, zero warnings).
6. ⬜ Run `npm run tauri:build` and test the NSIS installer cycle (install → play → save → reinstall → uninstall), DevTools CSP check, and external links.
7. ⬜ Measure on the real GT 710 (Medium) and High/Ultra with the F3 overlay; record draw calls, triangles, and FPS here.

---

## Owner decisions (2026-12-12)

| # | Question | Decision | Effect on this plan |
| --- | --- | --- | --- |
| D1 | GT 710 target | **Medium at 40–50 FPS** | The GT 710 class detects to `medium`. Medium is cut down for the GT 710: Lambert materials, train-only shadows, DPR 1.0, no MSAA. Medium's `autoQuality` thresholds are lowered so 40–50 FPS does not trigger a step-down (3.1). The desktop `CLAUDE.md` records this exception to the "60 FPS on any hardware" rule (0.7) |
| D2 | May generated scenery look different from today? | **Yes** | Per-cell deterministic seeding is allowed (1C). The "Classic = exactly the original output" invariant is retired for the desktop build. Evicted cells can be **regenerated** instead of kept in RAM (1D) |
| D3 | Store data in `<install_dir>/data/`; drop MSI | **Yes** | `bundle.targets` becomes `["nsis"]`. All data lives under `<install_dir>/data/` (4.4) |
| D4 | "Made by" / "Buy me a coffee" links | **Keep for now** | The StartScreen links are left unchanged in Phase 0 |
| D5 | New dependencies (`rusqlite`, `plugin-opener`, `sysinfo`) | **No, not now** | No new npm or Rust packages. Storage uses **JSON files written by Rust** with the existing `serde_json` (4.5). SQLite is a later option. Real RAM detection is skipped (WebView2's `deviceMemory` caps at 8 GB, which is acceptable). Making external links open in the system browser is deferred |

### Corrections applied to the first draft (all checked against the code)

1. **CSP.** The draft's `default-src 'self' 'unsafe-inline' blob: data:` would block:
   - `MeshoptDecoder`'s WebAssembly (`loadGlbModel.js:11,104`), so **every GLB** would fail;
   - all Tauri IPC (`ipc:` / `http://ipc.localhost` were missing);
   - the new local asset location.

   It is replaced with a per-directive CSP (0.4).
2. **Local assets.**
   - Assets left in `public/` are still copied into `dist/` and embedded in the exe.
   - `convertFileSrc` needs an **async** absolute path, but `assetUrl()` runs **synchronously at module load** (`Station.jsx:30`, `Train.jsx:59`).
   - The draft moved only models, not audio.

   It is replaced by a built-in Tauri custom URI scheme (`brs://`, no new dependency) serving all of `assets/` (0.3).
3. **Install-folder storage.**
   - MSI installs to Program Files, which is not user-writable (now dropped, D3).
   - NSIS lets the user pick any folder, so a write-test with a fallback is added.
   - The move from localStorage must happen **before** WebView2's data folder moves, or it finds nothing.
   - Uninstall and update must not delete `data/`.
4. **Synchronous startup reads.** `gameStore.js:159` and `activeRoute.js:74` read storage at module init. An async IPC store would break them, so a **sync storage adapter** is filled before the app mounts (4.5). The draft also missed the keys `brs-best`, `brs-school`, `brs-network` and `brs-depth`.
5. **Worker extraction.** The draft claimed the generators are pure JS. In fact `richScenery.js` imports `route` from `gameStore.js` (React, plus `localStorage` at module init, which does not exist in workers). A decoupling step is added. Three.js math and geometry (`kit.js`) are fine inside a worker; DOM, canvas and WebGL are not.
6. **Contradictions.** Coach canvases were 2048 vs 1024 on Medium, maxDpr listed 4 values for 5 tiers, and the shadow sizes disagreed. One **preset matrix** (3.1) now holds every number.
7. **Ultra Low coach canvas.** It was set to 1024, but `coachModelLod: 0` means the procedural coach is the only coach there and is seen up close. It is now 2048.
8. **Medium budget.** "≤ 45 draw calls / ≤ 300k triangles" is kept as a **stretch goal**. The real budget is set from the Phase 0 GT 710 baseline, because the train alone is about 15 draw calls.
9. **Post-processing.** It is on **Ultra only**, and opt-in on High, which already dips below 60 FPS in heavy views. Use SMAA *or* MSAA, not both. Check it against the reversed depth buffer.
10. **Tone mapping.** R3F 9 already uses ACES Filmic by default (no `flat` prop in `GameCanvas.jsx`). Only colour grading is new.
11. **Anisotropy.** An `AnisotropyCap` already exists (`GameCanvas.jsx:200`). Set `maxAnisotropy` per preset instead of editing every texture.
12. **`LoadingLayer`.** `setShown(true)` during render (`App.jsx:91`) is React's documented "adjust state while rendering" pattern, not a bug. Removed from the list.
13. **Snapshot pooling.** Mutating a published sub-object would make `useGameValue` selectors skip updates (a stale HUD). Use structural sharing only.
14. **`Crowds.jsx:391-392`.** These allocations run on near-crowd re-pick (on change), not per frame. Low priority.
15. **Measuring.** `__BRS__` exists only in DEV builds, so a release-build perf overlay is added (0.1). The `preview` script is kept for CPU profiling.
16. **Hybrid laptops.** WebView2 often runs on the integrated GPU, so the high-performance GPU is requested (0.6).
17. **GPU names.** On Windows the renderer string is ANGLE-wrapped. Parse the model number and test with real strings.
18. **Context loss.** It is already partly handled (`GameCanvas.jsx:140`: pause plus epoch remount). Phase 4 extends that handling instead of duplicating it.

---

## Roadmap & the big picture

> Diagrams in this doc are **Mermaid**. They render on GitHub and in markdown previews with Mermaid support (in VS Code-based editors, install a Mermaid preview extension if they show as code).

**Order of work.** Phase 0 comes first. Phases 2 and 4 don't depend on Phase 1, so they can run any time after Phase 0.

```mermaid
flowchart LR
  P0["Phase 0<br/>Measure + clean up<br/>assets, CSP, presets"] --> M0{{"GT 710 baseline<br/>recorded"}}
  M0 --> A["1A Quick wins<br/>same look"]
  A --> MA{{"Re-measure"}}
  MA --> B["1B Preset-scaled<br/>geometry"]
  B --> C["1C Worker generation<br/>per-cell seeds"]
  C --> D["1D Streaming<br/>+ LRU eviction"]
  D --> P3["Phase 3<br/>5 tiers + graphics"]
  M0 --> P2["Phase 2<br/>UI, audio, simulation"]
  M0 --> P4["Phase 4<br/>Stability + storage"]
```

**How a route gets on screen: today vs. after Phase 1.**

```mermaid
flowchart TB
  subgraph TODAY["Today"]
    direction TB
    T1["Route load"] --> T2["Main thread builds the WHOLE<br/>14–28 km route in useMemo<br/>(terrain, track, scenery, stations)"]
    T2 --> T3["uploadScene: draw everything once,<br/>culling off → load stall + VRAM spike"]
    T3 --> T4["Reveal"]
  end
  subgraph NEW["After Phase 1"]
    direction TB
    N1["Route load"] --> N2["Worker generates only the cells<br/>around the camera (~2 km)"]
    N2 --> N3["Main thread wraps the buffers<br/>into meshes (zero copy)"]
    N3 --> N4["Upload the initial window"]
    N4 --> N5["Reveal"]
    N5 --> N6["While driving: upload 1–2 cells<br/>per frame ahead, evict cells behind"]
    N6 -->|"camera moves on"| N2
  end
```

---

## Executive Summary of Audit Findings (verified 2026-12-12)

1. **Monolithic main-thread world generation.** `<RouteWorld>` builds the whole 14–28 km route synchronously in `useMemo()`:
   - terrain at 12 m rows × 79 lateral columns (`Terrain.jsx:21,42`), about 185k vertices on a 28 km leg, on every preset;
   - every sleeper and scenery item as a JS object, with density filtered after generation;
   - all rich-scenery Kits, all track/OHE ribbons (`TrackRoute.jsx:89-92`, 4 whole-route meshes), and per-station procedural textures.

   Then `uploadScene()` (`SimulationDriver.jsx:343-378`) draws **every object with culling off** on the first frame. The result is load stalls and RAM/VRAM spikes on 2–4 GB machines.
2. **Web, CDN and Discord leftovers.**
   - `index.html` loads AdSense (`ca-pub-4795589483579776`) and carries SEO/OG/JSON-LD tags.
   - `vite.config.js` emits a `.glb.gz` beside each model on **every** build.
   - `loadGate.js` gates downloads against bots.
   - `glbBytes.js` gunzips at runtime.
   - Discord RPC is wired through `discord.rs`, `lib.rs`, `tauriBridge.js` and `App.jsx:120-131`.
   - `@tauri-apps/plugin-window-state` is in JS deps but never imported. The Rust plugin is used (`lib.rs:96`, capability `window-state:default`).
3. **Rendering bottlenecks.**
   - Whole-route track meshes.
   - No distance cull on terrain chunks.
   - One draw call per cell per item type (`ChunkedInstances.jsx`, 22 uses).
   - 48-byte non-indexed kit vertices (`kit.js`).
   - No `ultra` tier.
   - `maxAnisotropy` is set only on ultraLow, while textures hard-code 4 or 8.
   - 4096-wide coach canvases on every preset (`textures.js:253,404`).
   - Landmarks are never distance-gated, and the derailment site uses a fixed 2500 m.
   - Stand-in coaches are hidden by scaling to zero (a zero-scaled instance still costs every vertex).
   - Rich scenery runs on Low.
4. **UI, audio and simulation churn.**
   - `InGameHud` re-renders the whole HUD about 10×/s.
   - `buildSnapshot()` allocates nested objects each publish.
   - `signalling.js`, `incidents.js` and `kavach.js` allocate per physics step.
   - `audioEngine.js` caps `MAX_VOICES` (48) only in the joint scheduler (`:1140`), never evicts buffers, and has un-caught `ctx.resume()` / `ctx.suspend()` (`:203`, `:983-984`).
   - `announcements.js` relies only on `onend`/`onerror` to un-duck.
5. **Stability and Tauri gaps.**
   - `"csp": null`.
   - No React `ErrorBoundary` and no `unhandledrejection` handler.
   - `savePngFile` does not validate its input.
   - `localStorage` is the only persistence.
   - Both NSIS (currentUser) and MSI (per-machine) are built.

---

## Phase 0: Measurement, Bloat Removal & Desktop Foundation

**Objective:** be able to measure on the real GT 710, remove web-era code, and lay the foundations later phases depend on.

### 0.1 Release perf overlay and GT 710 baseline (do this FIRST)
- Add a hidden overlay toggled with **F3**, available in **release** builds (`__BRS__` is DEV-only). It shows:
  - FPS, frame time (average and 1% low) and JS heap (`performance.memory`);
  - `gl.info.render.calls` / `triangles` and `gl.info.memory.geometries` / `textures`;
  - the current preset and DPR.

  Add a "copy stats" button.
- **Baseline:** install a `tauri build` on the GT 710 PC. On **every preset**, record load time to reveal, average FPS, 1% lows, draw calls and triangles at three fixed spots (an open line, a big station, a town), plus a 60 s scripted drive. Write the numbers into this doc. **They set the real budgets in 3.1.**
- **Keep the `preview` script.** Chrome DevTools on `npm run preview` (production bundle, CPU 4× slowdown) remains the CPU profiler.

### 0.2 Strip Discord Rich Presence
- Delete `src-tauri/src/discord.rs`.
- `Cargo.toml`: remove `discord-rich-presence`. Keep `serde` and `serde_json`, which 4.5 uses.
- `lib.rs`: remove `mod discord`, `use discord::DiscordState`, the `set_discord_presence` command, `.manage(DiscordState::new())` and its `generate_handler!` entry.
- `tauriBridge.js`: remove `setDiscordPresence`. `App.jsx`: remove the import and the `useEffect` at lines 120–131.

### 0.3 Strip web, AdSense, SEO and CDN workarounds; move assets beside the exe
- **`index.html`:**
  - Remove the AdSense meta and script, canonical, robots, OG, Twitter, JSON-LD, the manifest link, the `/favicon.svg` / `/icon-192.png` / `apple-touch-icon` links and `<noscript>`.
  - Keep charset, viewport, `color-scheme` and a plain `<title>`.
- **`public/`:** delete `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` and `favicon.svg`. Tauri uses `src-tauri/icons/`.
- **Assets out of the exe.** Tauri embeds everything in `frontendDist` into the binary.
  1. Move `public/assets/` (models **and** audio **and** JSON indexes) to `desktop/assets/`.
  2. In `tauri.conf.json`: `"bundle": { "resources": { "../assets/": "assets/" } }`. The installer places them in `<install_dir>/assets/`.
  3. In `lib.rs`, register a custom URI scheme `brs` with Tauri's built-in `register_asynchronous_uri_scheme_protocol` (no new dependency). It serves files from `app.path().resource_dir()?.join("assets")` and must:
     - reject `..` / absolute paths;
     - map `Content-Type` by extension (`.glb` `model/gltf-binary`, `.mp3`, `.flac`, `.wav`, `.json`);
     - answer `Range` requests.
  4. `assetUrl.js` becomes a constant base: `http://brs.localhost/` on Windows. In `npm run dev` / `preview` in a plain browser, use `/assets/` served by a ~10-line Vite middleware (`configureServer` / `configurePreviewServer`) reading `desktop/assets/`. Choose the base once at module init with `isTauri()`. This works because `__TAURI_INTERNALS__` is injected before page scripts run.
  5. Remove `scanAssets`, `gzipModels`, `GZ_MIN_SAVING`, `__ASSET_GZ__`, `__ASSET_VERSIONS__`, `assetGzUrl`, `VITE_ASSET_BASE` and the `?v=` hashing.

  **Choosing the asset base** (once, when `assetUrl.js` loads):

  ```mermaid
  flowchart LR
    S["assetUrl.js module init"] --> Q{"isTauri()?"}
    Q -- yes --> T["base = http://brs.localhost/"]
    Q -- no --> V["base = /assets/<br/>(Vite middleware reads desktop/assets/)"]
  ```

  **Loading a model in the installed game:**

  ```mermaid
  sequenceDiagram
    participant G as Game code
    participant A as assetUrl()
    participant W as WebView2
    participant R as Rust brs:// handler
    participant D as install_dir/assets
    G->>A: assetUrl('models/locomotive/wap7.glb')
    A-->>G: http://brs.localhost/models/locomotive/wap7.glb (sync)
    G->>W: GLTFLoader fetch(url)
    W->>R: GET /models/locomotive/wap7.glb
    R->>R: reject '..' and absolute paths
    R->>D: read file
    D-->>R: bytes
    R-->>W: 200 + Content-Type model/gltf-binary
    W-->>G: GLB bytes → MeshoptDecoder (WASM) → meshes
  ```
- **Delete** `src/game/world/models/glbBytes.js` (+ test) and `src/game/state/loadGate.js` (+ test). Simplify `loadGlbModel.js` (lines 13–15 and 115–116) to `GLTFLoader.loadAsync(url)`. Keep `trackLoad()` (the load-settle invariant).
- The web "CDN budget" rules in `CLAUDE.md` no longer apply. `MODEL_LOAD_RADIUS_M` / `useStickyKeys` stay only as VRAM and hitch controls (re-tuned in 1D).
- **`package.json`:** rename to `bharat-rail-simulator-desktop` and remove the unused `@tauri-apps/plugin-window-state` JS dependency. **Keep the `preview` script.**
- **`tauri.conf.json`:** set `bundle.targets` to `["nsis"]` (D3).
- **`StartScreen.jsx`:** leave the creator, coffee and licence-credit links unchanged for now (D4).
  - Check in a release build what WebView2 does with their `target="_blank"`.
  - If they don't open in the system browser, a later step can add a small Rust command using only `std::process::Command` (`explorer <url>`, `https://` only) with no new dependency. Not part of this plan unless the owner asks.

### 0.4 Enable a correct CSP (`tauri.conf.json`)
```json
"csp": {
  "default-src": "'self'",
  "script-src": "'self' 'wasm-unsafe-eval'",
  "style-src": "'self' 'unsafe-inline'",
  "img-src": "'self' data: blob: http://brs.localhost brs:",
  "media-src": "'self' blob: data: http://brs.localhost brs:",
  "connect-src": "'self' ipc: http://ipc.localhost http://brs.localhost brs: blob: data:",
  "worker-src": "'self' blob:",
  "font-src": "'self' data:"
},
"devCsp": null
```
Why each part is needed:
- `'wasm-unsafe-eval'`: `MeshoptDecoder`.
- `ipc:` / `http://ipc.localhost`: Tauri 2 IPC.
- `blob:` in connect-src and img-src: GLTFLoader decodes embedded textures through blob URLs.
- `worker-src blob:`: the Phase 1C workers.
- `style-src 'unsafe-inline'`: React `style={…}` props.

**Verify:** a release build with DevTools open shows **zero** CSP violations through boot, a route load, a model load, audio, a photo save and a route switch.

### 0.5 Preset skeleton (needed before Phase 1, which adds per-preset keys)
- Add an `ultra` entry to `QUALITY_PRESETS`. It starts as a copy of `high`; Phase 3 tunes it.
- Add it to `QUALITY_ORDER` (`gameStore.js:897`), so `lowerQualityAuto` steps ultra → high.
- Add it to the settings validation and to the Settings select.
- Extend `qualityFor` with the 3.1 rules and the GT 710 class → `medium`, with tests.

### 0.6 Desktop GPU and WebView2 flags
- Request the discrete GPU on hybrid laptops: set `additionalBrowserArgs` with `--force_high_performance_gpu`. Check that `UNMASKED_RENDERER_WEBGL` then reports the dGPU.
- `additionalBrowserArgs` **replaces** Tauri's defaults, so re-add `--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection`.
- Ship an ANGLE backend flag (for example `--use-angle=d3d11`) only if the 0.1 GT 710 measurements show it helps.

### 0.7 Docs
Rewrite `desktop/CLAUDE.md`, which still describes the browser game ("work only in `web/`", Vercel/AdSense/CDN rules, 177 tests). Record these owner decisions there:
- **D1:** GT 710 on Medium at 40–50 FPS, an exception to the "60 FPS on any hardware" rule;
- **D2:** scenery may change; Classic is no longer exact;
- **D3:** data lives in `<install_dir>/data/`, NSIS only;
- **D5:** no new dependencies for now.

---

## Phase 1: World Generation & Rendering Overhaul

**Objective:** near-instant route loads and smooth driving on low-end PCs, in four sub-phases ordered from low risk to high risk. **Re-measure with the 0.1 overlay after each sub-phase.**

### 1A. Quick wins (no change to the look)

**1A.1 Packed instances (`ChunkedInstances.jsx` only; no caller changes)**
- Group items into cells as today. Keep a CPU copy of every instance matrix (and colour) stored cell by cell, and per cell keep `{ start, count, sphere }`. Build the sphere the way `InstancedMesh.computeBoundingSphere()` does, so the distance test matches today's.
- Make **one** `InstancedMesh(geometry, material, max(1, n))` per item type with `DynamicDrawUsage`.
- On today's schedule (every 10th frame, or at once after a camera jump over 150 m):
  1. Mark each cell on or off with `distance(cell centre, camera) − radius < maxDistance`.
  2. If nothing changed, stop.
  3. Otherwise copy the "on" blocks to the front of `instanceMatrix.array`, set `mesh.count`, and upload only the used part: `clearUpdateRanges()`, `addUpdateRange(0, count*16)`, `needsUpdate = true`. Do the same for `instanceColor` (`count*3`).
  4. Set `mesh.boundingSphere` to the merged spheres of the "on" cells.
- **Select cells by distance only, not by view.** Repacking whenever the camera turns would re-upload constantly, cells would pop in at the screen edge, and shadows and reflections need objects behind the camera. The cost is that the reported triangle count rises somewhat while draw calls fall a lot.
- `THREE.BatchedMesh` was rejected: it uses a different shader path, which risks the custom materials.

```
 today (one InstancedMesh per cell)          after (one InstancedMesh per item type)
 cell A [tree tree tree]  -> draw call       GPU buffer, in-range cells copied to the front:
 cell B [tree tree]       -> draw call       [A A A B B D D D D | unused ............]
 cell C (out of range)       hidden           <------ count ----->
 cell D [tree x4]         -> draw call       -> ONE draw call
```

```mermaid
flowchart TD
  T["Every 10th frame<br/>or camera jump > 150 m"] --> L["For each cell:<br/>distance(centre, camera) − radius < maxDistance?"]
  L --> CH{"Did any cell<br/>switch on/off?"}
  CH -- no --> X["Do nothing (0 uploads)"]
  CH -- yes --> CP["Copy the 'on' cells' matrices<br/>to the front of the buffer"]
  CP --> CN["mesh.count = number on<br/>addUpdateRange(0, count × 16)"]
  CN --> BS["boundingSphere = merged spheres<br/>of the 'on' cells"]
  BS --> DC["Draw: ONE call per item type"]
```

**1A.2 Visible-span track (`TrackRoute.jsx`)**
- Build ballast, rails, heads and wires in **1 km pieces merged in route order**, so piece *i* owns one continuous index range. Keep a start/count table.
- On a 6 Hz tick, take the pieces within `sceneryDistance` of the **camera's** `s` (not the train's: the drone can be 1.5 km away), plus one piece of margin, and call `geometry.setDrawRange(start, count)`. This uploads nothing and is still 4 draw calls.
- Map yard and branch lines (`trackLayout.lines`) onto the same pieces.

```
 route    0 km ---1----2----3----4----5----6----7----8---- ... ---- 24 km
 pieces   [ 0 ][ 1 ][ 2 ][ 3 ][ 4 ][ 5 ][ 6 ][ 7 ][ 8 ] ...      (index buffer in route order)
 camera                      ^ s = 3.4 km
 drawn              [ 2 ][ 3 ][ 4 ][ 5 ][ 6 ]                    setDrawRange(start of 2, up to end of 6)
                    margin  |<-- camera ... sceneryDistance -->| + 1 piece margin
 not drawn          everything else: still in GPU memory, but costs no vertex work
```

**1A.3 32-byte kit vertices (`kit.js`)**

| Attribute | Today | After |
| --- | --- | --- |
| position | 3 × Float32 (12 B) | unchanged |
| normal | 3 × Float32 (12 B) | 4 × Int8 normalised (4 B) |
| colour | 3 × Float32 (12 B) | 4 × Uint8 normalised (4 B) |
| uv | 2 × Float32 (8 B) | unchanged |
| `aTile` | 1 × Float32 (4 B) | 4 B |
| **Total** | **48 B** | **32 B** |

- Store quads as 4 vertices plus 6 indices instead of 6 vertices. This is safe with flat normals.
- Update every reader that assumes non-indexed geometry: `ChunkedMeshes.jsx` and the night-window code in `sceneryAtlas.js`.
- Keep the normals, because the shadows need them. Check for dusk and night colour banding.

**1A.4 Coach side canvases per preset (`textures.js:253,404`)**
Sizes are in the 3.1 matrix. If a GLB coach fails to load, lower presets show the smaller texture up close; that is accepted.

**1A.5 Gates**
- Hide each landmark (`Landmarks.jsx`) and the derailment site (`DerailmentSite.jsx`, today a fixed 2500 m) beyond the preset's `fogFar`.
- Fix the shared waterfall texture at `Landmarks.jsx:236`: give each waterfall its own repeat.

**1A.6 Terrain chunk distance cull** (`Terrain.jsx`; chunks of 40 rows already exist): hide chunks beyond `cameraFar`.

**1A.7 Shared station textures**
- Don't build the two textures Realistic stations never use (`Station.jsx:90-93`).
- In `stationSigns.js`, draw the art that is the same at every station once and reuse it.
- Share `makeNoiseTexture`, `makeFacadeTexture` and `pfTextures` across all stations.

**1A.8 Stand-in coaches packed with `mesh.count`** instead of zero scale (`Train.jsx` ~1159–1208). Keep them as shadow casters where line ~1491 uses them.

**1A.9 Per-frame uploads:** upload the level-crossing flasher (`Road.jsx`), pass dust (`PassDust.jsx`) and lamp data only when they change.

→ **Re-measure on the GT 710.**

### 1B. Preset-scaled geometry (changes the look on lower presets)
- **Sleepers near and far** (`TrackRoute.jsx`, `textures.js`): 3D boxes within `sleeperBoxDistance`. Beyond it, a sleeper pattern is painted into the ballast texture, aligned to the 0.7 m spacing (the ballast UV already runs along the line). Texture filtering also removes the sub-pixel flicker.

  ```
   cab ▶ |<----- 3D sleeper boxes ----->|<------ sleepers painted into the ballast texture ------>|
         0              sleeperBoxDistance (60–250 m by preset)                       fog / cameraFar
         (instanced boxes, real depth)    (0 extra vertices, mipmaps blend the pattern smoothly)
  ```
- **Adaptive terrain grid:** `terrainRowStep` per preset, and drop the outermost lateral `COLS` on ultraLow/low.
  - **Invariants:** keep the counter-clockwise winding.
  - `terrain.groundY` must stay the **rendered** height. Either interpolate `groundY` on the same coarser grid, or measure the error and accept it.
  - Test cuttings, embankments, platforms and level crossings.
- **Curve tessellation per preset** for the track ribbons: 5–10 m on ultraLow/low, 3 m on medium/high, 2 m on ultra.
- **Rich scenery on Low:** switch to Classic only if 1A measurements show Low still misses its target.

### 1C. Off-thread generation with per-cell seeds (D2: the look may change)
1. **Decouple generators from the store.** `richScenery.js` imports `route` from `gameStore.js`.
   - All generators (`Scenery.jsx` → `world/sceneryGen.js`, `Terrain.jsx` → `world/terrainGen.js`, `TrackRoute.jsx` → `world/trackGen.js`, `richScenery.js`, `Road.jsx` placement) take `{ routeDef, route, terrain, quality, settings }` as parameters.
   - They import nothing from `state/` or React.
   - Canvas textures (`textures.js`, `sceneryAtlas.js`, `stationSigns.js`) stay on the main thread.
2. **Struct-of-arrays output:** generators write `Float32Array` / `Uint8Array` cell buffers, not object lists.
   - `sceneryDensity` is applied **inside** the loop, before writing.
   - Sleepers are computed from track `s` at upload time; no list is stored.
3. **Per-cell deterministic seeds:**
   - Replace the sequential streams (`Scenery.jsx:34` seed 2024, `richScenery.js:80` seed 9001, `Road.jsx:350` seed 91) with `seededRandom(hashSeed(routeId, layer, cellIndex))`.
   - Any 300–600 m cell can then be generated alone, in any order, with identical output.
   - **Cross-cell overlap:** rich scenery uses an `Occupancy` grid to stop items overlapping. A cell generated alone cannot see its neighbours' items. Fix this with border ownership: an item belongs to the cell containing its centre and is placed only if its footprint stays inside that cell plus a margin that neighbours leave empty. Alternatively, generate in fixed-order pairs. Test that no two items overlap at cell borders.
4. **Worker:** `src/game/world/workers/worldGen.worker.js`, loaded with `new Worker(new URL(…, import.meta.url), { type: 'module' })`.
   - The worker rebuilds the route from the plain route def (`buildRoute`, or `generateLeg` for `net-*` legs), because functions can't be posted.
   - It calls `setActiveRoute` in its own module instance, because live bindings are per realm.
   - It returns cell buffers as **Transferables**.
   - Keep a synchronous path that calls the same functions directly, for node tests and as the fallback if the worker fails.

**Main thread ↔ worker messages:**

```mermaid
sequenceDiagram
  participant M as Main thread (RouteWorld)
  participant W as worldGen.worker
  M->>W: init { routeId, settings, quality }
  W->>W: buildRoute / generateLeg, setActiveRoute
  M->>W: generate { cells: [12, 13, 14] }
  loop each cell
    W->>W: rand = seededRandom(hashSeed(routeId, layer, cell))
    W->>W: fill Float32Array / Uint8Array buffers
  end
  W-->>M: cellReady { cell, buffers } (Transferable = zero copy)
  M->>M: wrap into BufferGeometry / InstancedMesh
  M->>M: add to the upload queue (1D)
  Note over M,W: The main thread never runs a generator loop, so no UI freeze
```

**How one cell decides what to place** (same output in any order, no overlaps at borders):

```mermaid
flowchart LR
  I["Candidate item<br/>(from the cell's own seed)"] --> C{"Centre inside<br/>this cell?"}
  C -- no --> S["Skip: the neighbour owns it"]
  C -- yes --> F{"Footprint inside<br/>cell + border margin?"}
  F -- no --> S
  F -- yes --> O{"Free in this cell's<br/>Occupancy grid?"}
  O -- no --> S
  O -- yes --> D{"rand() < sceneryDensity?"}
  D -- no --> S
  D -- yes --> W["Write into the SoA cell buffer"]
```

### 1D. Camera-driven streaming & budgeted GPU upload (replaces the frame-0 `uploadScene` stall)

**Life of one cell:**

```mermaid
stateDiagram-v2
  [*] --> Absent
  Absent --> Requested: enters sceneryDistance + preload margin
  Requested --> Absent: camera left before it was ready (cancel)
  Requested --> Generated: worker sends cellReady
  Generated --> Uploading: taken from the queue (max 1–2 per frame)
  Uploading --> Resident: buffers on the GPU, visible
  Resident --> Evicted: far behind the camera and LRU over budget
  Evicted --> Absent: dispose() geometry (regenerated if needed again)
```

**What the streamer does each frame:**

```mermaid
flowchart TD
  F["Each frame, after physics"] --> P["camera.s from the ACTIVE camera<br/>(cab, chase, drone, photo, debug view)"]
  P --> J{"Jump > 150 m?<br/>(camera picker, teleport,<br/>restart, route switch)"}
  J -- yes --> V["Show veil → request the whole new window<br/>→ wait for sceneReady()"]
  J -- no --> R["Request missing cells ahead"]
  R --> U["Upload up to 1–2 queued cells"]
  U --> E["Evict LRU cells behind if over the preset budget"]
```

**The window around the camera:**

```
   evicted        resident (drawn / cast shadows)                  requested   absent
 ...[x][x]  [R][R][R][R][R][R][R][R][R][R][R][R][R][R][R][R][R]  [Q][Q]      [ ][ ]...
             |<backMargin>|^camera|<-------- sceneryDistance -------->|<preload>|
```
- **Initial window:** before reveal, generate and upload only `camera.s − backMargin … camera.s + sceneryDistance + preloadMargin` (about 1.5–2.5 km).
  - Keep one `gl.compile(scene, camera)` so **every material/program** is warmed. Streamed cells reuse materials, so no new programs appear mid-run.
  - Run the windowed `uploadScene` on just the initial window.
- **Runtime:** ask the worker for cells ahead of `sceneryDistance`, and upload at most **1–2 cells per frame**.
  - Dispose cells far behind with an **LRU** sized per preset (aggressive on ultraLow, low and medium for 2 GB GPUs).
  - Thanks to per-cell seeds (1C), an evicted cell is **regenerated** when needed again; no CPU copy is kept.
  - Position comes from the **camera** (cab, chase, drone, photo, debug view), not the train.
- **Context loss:** the existing restore path (epoch remount) rebuilds everything through the same generators. Update the `CLAUDE.md` invariant "CPU copies of geometry must stay" to say that streamed cells are regenerated instead.
- **Large jumps** (camera picker, teleport, restart, route switch, a camera move over 150 m) show the existing veil until the new window is resident. Reuse `loadSettle` / `sceneReady()`.
- **Dependents to keep working:**
  - Crowds read station floor plans written by station builders (`floorPlans.js`). Always build floor plans (cheap data), or make Crowds wait for them.
  - Rich villagers reach Crowds through `setRichPeople`.
  - Shadow casters behind the camera.
  - PMREM reflection bakes.
  - `KID_SPOTS`.
  - Audio proximity is analytic (`stationProximityAt`), so it is safe.
- **Models:** with local files, the "never unload" rule of `useStickyKeys` can be revisited for VRAM. Keep `warmModel` for GLBs that arrive mid-run.

---

## Phase 2: UI, Audio & Simulation Efficiency

**Objective:** remove avoidable re-renders and GC churn. **Profile first**: at 10 Hz, eight small objects per snapshot is negligible.

### 2.1 HUD & snapshot
- **Split the HUD:**
  - `SignalMastCard` (`HUD.jsx:96`, about 350 lines of SVG) re-renders only when the signal or its aspect changes; the distance text becomes its own small component.
  - `SpeedometerDial` gets a static face (ticks, numbers, limit arc) plus a live needle and arc.
  - The toolbar and key hints are memoised.
  - Give `RouteSpine` (`HUD.jsx:578`, already `memo`'d) stable props so it really skips renders when the drawer is closed.
  - The HTML produced must stay identical.

  **Component tree after the split.** Only the boxes marked 10 Hz re-render on every snapshot.

  ```mermaid
  flowchart TD
    IG["InGameHud (10 Hz snapshot)"] --> H["HUD (thin shell)"]
    H --> SM["SignalMastCard — memo<br/>re-renders on signal / aspect change"]
    H --> SDT["SignalDistance — 10 Hz<br/>a few characters of text"]
    H --> SP["SpeedometerDial"]
    SP --> SF["DialFace — memo<br/>ticks, numbers, limit arc"]
    SP --> SN["DialNeedle — 10 Hz<br/>needle + speed arc"]
    H --> TB["Toolbar — memo<br/>button state only"]
    H --> RS["RouteSpine — memo<br/>stable props"]
    H --> KS["KavachStrip — memo<br/>kavach object ref"]
  ```
- **`buildSnapshot()` (`gameStore.js:339`):** use **structural sharing**. Reuse the previous `kavach` / `vcd` / `lesson` / `signal` object when all its fields are equal; otherwise create a new one. **Never mutate a published object.**

  ```mermaid
  flowchart LR
    B["buildSnapshot()"] --> K{"Every kavach field equal<br/>to the previous snapshot?"}
    K -- yes --> R["Reuse the previous kavach object<br/>(same reference)"]
    K -- no --> N["Create a new kavach object"]
    R --> P["publish(): memo / selectors compare refs"]
    N --> P
    P --> X["Same ref → skip re-render<br/>New ref → re-render that part only"]
  ```
- **UI hotspots:**
  - `NetworkMap.jsx`: rAF-throttle pan/zoom `setViewBox` and clear timeouts on unmount.
  - `RoutePicker.jsx`: `useMemo` the filtering and planning.

### 2.2 Simulation & frame-loop allocations
- **`signalling.js`:** use a scratch `events` array, an indexed loop instead of `spans.some(([a, b]) => …)`, and pool the output of `nextSignal()`. Check that every caller copies a pooled result before keeping it.
- **`incidents.js`:** remove the per-step `{ ventBp }`, `{ front, rear, … }`, `ev = []` and `[st.tsr]` allocations.
- **`kavach.js`:** hoist `LEVELS`, drop the per-step closures, and use a scratch `target` object.
- **`roadTraffic.js:58-60`:** `goesBefore` uses `indexOf`, which is O(n) per comparison. Pass indices instead, and keep the bit-identity test green.
- **`SimulationDriver.jsx`:** pool the lesson context. **`Train.jsx`:** skip slot work for distant parked trains and dispose the temporary `locoShadowGeo` wrappers.
- **`Crowds.jsx:391-392`:** use scratch vectors in the near-crowd re-pick. This is low priority.
- Simulation modules stay free of Three.js and React imports, and their tests keep passing.

### 2.3 Audio
- **`audioEngine.js`:**
  - Evict route, loco and horn `AudioBuffer`s on a route or loco switch.
  - Enforce `MAX_VOICES` in every one-shot path (`playThump`, `playHonk`, `playClick`, `playPassby`, `playAiHorn`).
  - Replace the per-joint `onended` closures with one shared handler.
  - Add `.catch()` to `ctx.resume()` / `ctx.suspend()`, `loadSamples()`, `syncHorn()` and `preloadHorn()`.
- **`announcements.js`:**
  - Wait for `voiceschanged` (1 s cap) before `pickVoice`, because WebView2's voice list starts empty.
  - Add a safety timeout (estimated speech length + 3 s) that calls `onEnd` once if `onend` / `onerror` never fires, so `duckAnnouncement` never stays stuck at 0.12.

  ```mermaid
  flowchart TD
    S["speakAnnouncement()"] --> V{"Voices loaded?"}
    V -- no --> W["Wait for voiceschanged (max 1 s)"]
    V -- yes --> D["Duck the background to 0.12 and speak"]
    W --> D
    D --> E["onend / onerror fires"]
    D --> T["Safety timer: estimated length + 3 s"]
    E --> U["Un-duck (guarded: runs once)"]
    T --> U
  ```

---

## Phase 3: Desktop Quality Tiers & Graphics Overhaul

### 3.1 Detection & the single preset matrix
**`qualityFor` rules.** Parse the ANGLE string, for example `ANGLE (NVIDIA, NVIDIA GeForce GT 710 (0x0000128B) Direct3D11 vs_5_0 ps_5_0, D3D11)`, extract the vendor and model number, and add test fixtures from real strings.

| Preset | Hardware (auto-detected) |
| --- | --- |
| `ultraLow` | Software renderers (`swiftshader`, `basic render`, `llvmpipe`), ≤ 2 GB RAM or ≤ 2 cores, Intel HD (non-UHD) |
| `low` | Intel UHD, integrated Radeon / Vega / "Radeon Graphics", unknown or masked GPUs |
| `medium` | **GT 710 / 720 / 730 / 1030**, MX110–MX250, GTX 650–750 Ti, Intel Iris Xe / Arc, GTX 1050 / 1650 (**target: 40–50 FPS on GT 710 2 GB**) |
| `high` | GTX 1060+/1660+, RTX 2060/3060, RX 580/6600, Apple M1/M2/M3 |
| `ultra` | RTX 3070+/4070+/5070+, RX 6800+/7700+, Apple M Pro/Max/Ultra |

**How the first-run preset is picked:**

```mermaid
flowchart TD
  R["WebGL UNMASKED_RENDERER<br/>e.g. ANGLE (NVIDIA, NVIDIA GeForce GT 710 ...)"] --> P["Parse vendor + model number"]
  P --> Q1{"Software renderer, ≤ 2 GB RAM,<br/>≤ 2 cores, or Intel HD?"}
  Q1 -- yes --> UL["ultraLow"]
  Q1 -- no --> Q2{"RTX 3070+ / RX 6800+ /<br/>Apple M Pro, Max, Ultra?"}
  Q2 -- yes --> U["ultra"]
  Q2 -- no --> Q3{"GTX 1060+ / 1660+, RTX 2060 / 3060,<br/>RX 580 / 6600, Apple M1–M3?"}
  Q3 -- yes --> H["high"]
  Q3 -- no --> Q4{"GT 710–1030, MX110–250,<br/>GTX 650–750 Ti / 1050 / 1650,<br/>Iris Xe / Arc?"}
  Q4 -- yes --> M["medium"]
  Q4 -- no --> L["low<br/>(Intel UHD, integrated Radeon,<br/>unknown or masked)"]
  UL & U & H & M & L --> SV["Saved on first run.<br/>The player can change it.<br/>autoQuality can step it down."]
```

Matching uses the **parsed model number**, not a loose regex. That way "GTX 1650" (medium) never matches the "GTX 1660+" (high) rule, and "GT 710" never matches "RTX 3070". Each rule gets a test fixture.

**Preset matrix.** This is the only place preset numbers live. Values are provisional; confirm them with the 0.1 measurements.

| Key | ultraLow | low | medium (GT 710) | high | ultra |
| --- | --- | --- | --- | --- | --- |
| Target | 60 FPS on Intel HD | 60 FPS on Intel UHD | **40–50 FPS on GT 710 2 GB** | 60 on GTX 1660 / RTX 3060 | 60 on RTX 3070+ |
| `maxDpr` / `minDpr` | 0.85 / 0.5 | 1.0 / 0.6 | **1.0 / 0.75** | 1.5 / 0.8 | 2.0 / 1.0 |
| `fpsDown` / `fpsUp` (autoQuality) | 55 / 58.5 | 48 / 57 | **36 / 46** (so 40–50 FPS never triggers a step-down) | 48 / 57 | 48 / 57 |
| `antialias` | off | off | **off** (GT 710 memory bandwidth) | on | SMAA or MSAA (3.2.6) |
| Shadows | off | off | **PCF 512–1024, train-only ±55 m frustum** (adaptive quality may turn it off) | 2048 | CSM 3 × 2048, 250–400 m |
| `maxAnisotropy` | 1 | 2 | 4 | 8 | 16 |
| `cheapMaterials` (Lambert) | ✔ | ✔ | **✔** (Standard only on rail heads, trains, water) | — | — |
| `maxTextureSize` | 512 | 1024 | 1024 | 2048 | — |
| Coach side canvas | 2048 | 1024 | 1024 | 4096 | 4096 |
| `sceneryAtlas` | 1024×512 | 1024×512 | 1024×512 | today | today |
| `sleeperBoxDistance` | 60 m | 100 m | 100 m | 180 m | 250 m |
| `terrainRowStep` | 24 m | 18 m | 12 m | 12 m | 8 m near track |
| `fogFar` / `cameraFar` | 750 / 950 | 1000 / 1300 | 1500 / 1900 | 2200 / 2600 | 3000 / 3400 |
| `sceneryDensity` | 0.3 (Classic) | 0.45 | 0.75 | 1 | 1 + near trees |
| Post-processing | — | — | — | opt-in | SMAA + bloom |
| LRU residency (1D) | small | small | small (VRAM < 650 MB) | large | large |
| `locoModelLod` / `wagonModelLod` | 0 / 0 | 250 / 100 | 400 / 150 | 600 / 200 | 800 / 300 |

- **Medium budget on the GT 710:** VRAM < 650 MB. The draw-call and triangle budgets are set from the 0.1 baseline. The first draft's **≤ 45 calls / ≤ 300k visible triangles** is the stretch goal, reached through packed instances, visible-span track, the terrain grid and cull, and the 100 m sleeper boxes.
- **Medium changes for everyone on Medium, not only the GT 710** (consequence of D1): Lambert materials, train-only shadows, no MSAA and DPR 1.0. Players on stronger Medium-class GPUs who want more can pick High.
- **Anisotropy:** raise the hard-coded `anisotropy` values (`textures.js:10,384,556`, `sceneryAtlas.js:416`, `CabInterior.jsx:299`, `liveryArt.js:29`, `stationSigns.js:187`) to 16, and let the existing `AnisotropyCap` (`GameCanvas.jsx:200`) apply each preset's `maxAnisotropy`.
- **Changing `antialias` recreates the WebGL context.** The existing rule holds: an automatic change while playing waits for the title, loading or completed screen.

**How `autoQuality` reacts at runtime.** Medium's lower `fpsDown` (36) is what keeps a GT 710 at 40–50 FPS on Medium:

```mermaid
flowchart TD
  A["AdaptiveResolution, while playing"] --> F{"FPS < fpsDown?<br/>(Medium: 36)"}
  F -- no --> G{"FPS > fpsUp for a while?<br/>(Medium: 46)"}
  G -- yes --> UP["Raise DPR toward maxDpr"]
  G -- no --> OK["Keep as is"]
  F -- yes --> M{"DPR already at minDpr?"}
  M -- no --> DN["Lower DPR one step"]
  M -- yes --> S{"5 s at min DPR, ≥ 8 s after mount,<br/>≥ 15 s since the last change?"}
  S -- no --> OK
  S -- yes --> Q["lowerQualityAuto():<br/>ultra → high → medium → low → ultraLow<br/>+ toast"]
```

### 3.2 Visual upgrades (each behind its own preset key; state the draw-call cost of each)
1. **Low/Medium polish (cheap):**
   - the sleeper-pattern ballast (1B);
   - smooth horizon fog with no hard far-plane edge;
   - `alphaTest` instead of `transparent` where possible, to protect GT 710 fill-rate.
   - **Invariants:** any new opaque material must write depth, or the sky (`renderOrder` 10, pinned to far) paints over it. Custom `ShaderMaterial`s keep the `logdepthbuf` chunks.
2. **PBR on High/Ultra (`litMaterial.js`, `textures.js`, `sceneryAtlas.js`):**
   - procedural roughness and normal/bump maps for ballast, sleepers, paving, roads and terrain;
   - per-tile roughness/metalness in `makeKitMaterial` (`sceneryAtlas.js:431`) via the `aTile` lookup (0 extra calls);
   - rail-head specular and ballast AO (Medium+; Medium keeps Standard on rail heads).
   - `MeshPhysicalMaterial` clearcoat only on the player's loco and coaches within the LOD distance, because clearcoat roughly doubles specular cost.
   - `litMaterial(params, cheap)` stays the single switch, and `cheap` stays in every material memo's deps.
3. **Shadows:** CSM from `three/addons/csm/CSM.js` (part of three, not a new dependency) on Ultra, and on High after measuring.
   - Expanded casters: near trees, canopies, OHE masts/portals, rolling stock.
   - Every cascade re-renders its casters, so state the cost per cascade.
4. **Sky and weather (`Atmosphere.jsx`, `Weather.jsx`):**
   - PMREM re-bake during `changing` weather on High/Ultra, throttled to at most one bake per N seconds through `makeEnvBaker`;
   - monsoon wet sheen (Medium+), driven by `envState.rain`;
   - headlight cone and crisp signal halos.
5. **Terrain, water, foliage (`Terrain.jsx`, `Scenery.jsx`, `plants.js`):**
   - two-scale ground texture plus slope blend (Medium+), and 8 m trackside rows on Ultra;
   - water: Fresnel, sun path, multi-octave wave normals and shoreline foam (`makeWaterMaterial`, High/Ultra);
   - near 3D trees within about 200 m, instanced trackside grass, and vertex-shader wind sway (Medium+ sway; near trees on High/Ultra).
6. **Post-processing (`GameCanvas.jsx`), Ultra only, opt-in on High:**
   - `EffectComposer` from `three/addons/postprocessing` (not a new dependency) with **either** a multisampled render target **or** an SMAA pass;
   - thresholded bloom (headlights, marker lamps, signals, floodlights, night windows, lightning);
   - colour grading. ACES is already R3F's default.
   - **Check against the reversed depth buffer** (`renderCaps.js`): the composer's targets need a matching depth setup.
   - When post-processing is on, `uploadScene`'s warm-up must warm the composer path's shader programs.

   ```mermaid
   flowchart LR
     subgraph DEFAULT["ultraLow · low · medium · high (default)"]
       direction LR
       S1["Scene"] --> C1["Canvas<br/>ACES + sRGB (R3F default)"]
     end
     subgraph ULTRA["ultra (opt-in on high)"]
       direction LR
       S2["Scene"] --> RT["Render target<br/>(MSAA, or none if SMAA)"]
       RT --> BL["Bloom<br/>bright pixels only"]
       BL --> SM["SMAA<br/>(only if no MSAA)"]
       SM --> CG["Colour grade<br/>+ output transform"]
       CG --> C2["Canvas"]
     end
   ```

**Which upgrades each preset gets:**

```
                          ultraLow   low   medium   high   ultra
 Sleeper-pattern ballast     ✔        ✔      ✔        ✔      ✔
 Horizon fog blend           ✔        ✔      ✔        ✔      ✔
 Rail-head specular + AO     ·        ·      ✔        ✔      ✔
 Wet sheen (monsoon)         ·        ·      ✔        ✔      ✔
 Two-scale ground + slope    ·        ·      ✔        ✔      ✔
 Wind sway                   ·        ·      ✔        ✔      ✔
 PBR maps (roughness/normal) ·        ·      ·        ✔      ✔
 Clearcoat on player stock   ·        ·      ·        ✔      ✔
 Near 3D trees + grass       ·        ·      ·        ✔      ✔
 Water shader upgrade        ·        ·      ·        ✔      ✔
 PMREM re-bake in weather    ·        ·      ·        ✔      ✔
 CSM cascaded shadows        ·        ·      ·     measure    ✔
 Post-processing             ·        ·      ·     opt-in     ✔
```

---

## Phase 4: Stability & Tauri/WebView2 Polish

### 4.1 React & WebGL resilience
- A root `ErrorBoundary` in `main.jsx` and a canvas boundary around `<GameCanvas>`, with a "Reload world" / "Return to title" recovery UI.
- A global `unhandledrejection` / `error` logger that writes `data/logs/` through a Rust command (`std::fs`, no new dependency).
- **Extend** the existing context-loss handling (`GameCanvas.jsx:140`: pause plus epoch remount) with a user-facing overlay and listener cleanup on unmount.

```mermaid
flowchart TD
  E1["React render error"] --> EB["ErrorBoundary<br/>(root or canvas)"] --> RU["Recovery UI:<br/>Reload world / Return to title"]
  E2["Unhandled promise / window error"] --> LG["Logger → Rust command → data/logs/"]
  E3["webglcontextlost"] --> PA["Pause run + overlay"] --> RS["webglcontextrestored →<br/>epoch remount → world regenerated"]
  E4["Photo / fullscreen / save failure"] --> TO["try/catch → toast,<br/>game keeps running"]
```

### 4.2 Safe async UI & unified PNG saving
- Wrap `takePhoto` (`gl.render` / `toDataURL` / `savePngFile`) and `toggleFullscreen` / `setFullscreen` in `try/catch` with a toast on failure.
- Route `JourneyComplete.saveCard` through `savePngFile()` when running in Tauri.
- `savePngFile`: validate the `data:image/png;base64,` prefix, and use `canvas.toBlob` → `arrayBuffer` instead of `atob`.
- Add an `AbortController` to `useHornList`.

### 4.3 WebView2 speech
Covered in 2.3: `voiceschanged` plus the un-duck safety timeout.

### 4.4 Portable install-folder storage (D3)
- **At startup, Rust resolves `<install_dir>`** from `std::env::current_exe()?.parent()` and write-tests `<install_dir>/data/`. If that fails (the user installed into a protected folder), fall back to `app_local_data_dir()` and tell the user once.
- **Layout:**
  - `data/store/`: JSON files (4.5);
  - `data/webview/`: WebView2 `data_directory`;
  - `data/screenshots/`: default export folder;
  - `data/logs/`.

  ```
  <install_dir>/                       default: %LOCALAPPDATA%\Bharat Rail Simulator\
  ├── Bharat Rail Simulator.exe
  ├── assets/                          bundle.resources → served as http://brs.localhost/
  │   ├── models/                      locomotive/, stock/, station/
  │   └── audio/                       rail/, horns/, ambience/
  └── data/                            created and write-tested at first run
      ├── store/                       brs-settings.json, brs-best.json, brs-school.json,
      │                                brs-network.json, brs-depth.json, brs-records.json,
      │                                window.json, runs.jsonl, migrated.json
      ├── webview/                     WebView2 profile (cache, localStorage)
      ├── screenshots/                 photo mode + run cards
      └── logs/                        error log ring buffer
  ```

  ```mermaid
  flowchart TD
    S["App start (Rust)"] --> X["install_dir = current_exe().parent()"]
    X --> T{"Can write a test file<br/>to install_dir/data/?"}
    T -- yes --> D["data root = install_dir/data/"]
    T -- no --> F["data root = app_local_data_dir()<br/>+ tell the player once"]
    D --> W["Create the main window in setup()<br/>with WebView2 data_directory = data/webview/"]
    F --> W
  ```
- **NSIS only** (`installMode: "currentUser"`), so the default folder is user-writable without UAC.
- **WebView2 data directory:** set it on the window builder in Rust, so the main window is created in `setup()` instead of from `tauri.conf.json`.
- **Window state:** replace `tauri-plugin-window-state` (it writes to `%APPDATA%`) with a `window.json` record in `data/store/`, saved on move/resize (debounced) and on close. Remove the plugin from `Cargo.toml` and `lib.rs`, and remove `window-state:default` from `capabilities/default.json`. Removing a dependency is allowed under D5.
- **Screenshots:** a Rust command `save_png(bytes, name)` writes into `data/screenshots/`. This avoids widening the `fs` plugin's scope. Keep the "Save as…" dialog as an option.
- **Install, update and uninstall:**
  - Check that reinstalling or updating leaves `data/` intact.
  - The uninstaller should ask before deleting `data/`.
  - Test the full cycle: install → play → save → reinstall → uninstall.

### 4.5 Local storage without new dependencies (D5)
- **Rust (std + existing `serde_json`):**
  - `store_load_all` returns every `data/store/*.json` file.
  - `store_put(key, json)` writes `<key>.json` **atomically**: write `<key>.json.tmp`, flush, then rename over the old file.
  - `runs_append(json)` appends one line to `data/store/runs.jsonl`. This makes adding a run O(1), and a torn last line is skipped on load.
- **Keys:** `brs-settings`, `brs-best`, `brs-school`, `brs-network`, `brs-depth`, `brs-records` (records plus the driving log; the log moves to `runs.jsonl`), and `window`.
- **JS, keeping startup synchronous:**
  1. In `main.jsx`, `await invoke('store_load_all')` **before** importing the app: `import('./app/App.jsx')` runs after the data has loaded.
  2. Build a `storage` adapter with the **same sync `getItem` / `setItem` interface** as `localStorage`, backed by that in-memory map. `setItem` updates the map and queues a debounced `store_put`.
  3. Install it before `gameStore.js` and `activeRoute.js` evaluate, because both read storage at module init. Do this through a small `state/storage.js` module that both import instead of the global `localStorage`.
  4. `records.js` and `trip.js` already accept `storage` (`createRecords(storage)`, `createTrips(storage)`), so pass the adapter. Node tests use an in-memory adapter.
  5. Flush pending writes on `beforeunload` and on the Tauri close-requested event.

  **Startup, reads and writes:**

  ```mermaid
  sequenceDiagram
    participant MJ as main.jsx
    participant R as Rust (std + serde_json)
    participant ST as state/storage.js
    participant APP as App + gameStore
    MJ->>R: invoke('store_load_all')
    R-->>MJ: { 'brs-settings': …, 'brs-best': …, runs: [...] }
    MJ->>ST: fill the in-memory map
    MJ->>APP: import('./app/App.jsx') → render
    APP->>ST: getItem('brs-settings') — sync, from memory
    APP->>ST: setItem('brs-best', json)
    ST->>ST: update the map, debounce ~500 ms
    ST->>R: invoke('store_put', 'brs-best', json)
    R->>R: write brs-best.json.tmp → flush → rename over brs-best.json
    Note over ST,R: A finished run uses runs_append → one line added to runs.jsonl
  ```
- **Migration order (this matters):**
  1. **First release with the new storage:** WebView2 keeps its **default** data folder. On first run, copy every `brs-*` localStorage key into `data/store/`, then write `migrated.json`.
  2. **Only after that** does WebView2's `data_directory` move to `data/webview/`. If both changes ship together, run the copy before the window with the new data folder is created. That needs a one-time hidden webview on the default profile.
  3. Never delete the old profile automatically.

  ```mermaid
  flowchart TD
    A["App start"] --> M{"data/store/migrated.json exists?"}
    M -- yes --> N["Normal start from data/store/"]
    M -- no --> L["Read every brs-* key from localStorage<br/>in the DEFAULT WebView2 profile"]
    L --> P["store_put each key into data/store/"]
    P --> F["Write migrated.json"]
    F --> N
    N --> Q{"Is this the release that moves<br/>WebView2 to data/webview/?"}
    Q -- "yes, migration already done" --> W["Use data/webview/ from now on"]
    Q -- no --> K["Keep the default profile"]
  ```
- **Backup:** `exportJsonFile` / `importJsonFile` (`tauriBridge.js:61-81`) export and import the whole store.
- **Later (needs D5 approval):** move to SQLite (`rusqlite`, `bundled`, WAL) behind the same adapter, with no changes on the JS side.

---

## Verification & Benchmarking Protocol

After **every step**:

```mermaid
flowchart LR
  A["Owner approves<br/>the step"] --> B["Implement"]
  B --> C["npm test<br/>npm run build<br/>cargo check / clippy"]
  C --> D["Release build on the GT 710<br/>F3 overlay numbers"]
  D --> E{"Target met and<br/>no regressions?"}
  E -- yes --> F["Record the numbers in this doc<br/>→ next step"]
  E -- no --> B
```

1. **Unit tests:** `npm test` in `desktop/`. The count is the post-Phase-0 baseline (see the header) plus the new tests:
   - per-cell determinism: the same cell gives the same bytes in any generation order;
   - no overlap at cell borders;
   - SoA cell output;
   - the worker message round-trip;
   - LRU eviction and regeneration;
   - 5-tier `qualityFor` with real ANGLE strings;
   - the storage adapter (sync reads, queued writes, migration);
   - the `brs` protocol path sanitiser (a Rust unit test).
2. **Builds:** `npm run build`, `cargo check` and `cargo clippy` (in `src-tauri/`), plus `npm run tauri:build` at each sub-phase milestone.
3. **Visual check:** on every preset, after a camera switch, a restart, a route switch and a preset change. No floating or sunken scenery (1B terrain grid). Route scenery may now differ from today (D2), but it must be identical across runs.
4. **Performance:** use the release overlay (0.1) on the **real GT 710** (Medium: 40–50 FPS) and on one high-end PC. Measure:
   - load time to reveal;
   - peak JS heap and `gl.info.memory`;
   - average FPS and 1% lows over the scripted 60 s drive;
   - draw calls and triangles at the three fixed spots.

   Use `npm run preview` with DevTools at 4× CPU slowdown for CPU profiles. Record every result in this doc next to its step.
5. **CSP:** zero violations in the DevTools console of a release build.
6. **Project rules** (desktop `CLAUDE.md` after 0.7): ask the owner before each step, state the draw-call cost of anything new, put new looks behind a preset key or setting, and add no dependency without approval.
