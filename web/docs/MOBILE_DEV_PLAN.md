# Mobile app development plan: Unity 6 native port

**Status:** plan only (2026-12-04). **Nothing here is built.** Based on
[PRODUCT_AUDIT.md](PRODUCT_AUDIT.md) §2 (U0–U7). Every phase needs the owner's
yes/no before work starts.

**Core principle:** the web game (`web/`) is the **single source of truth** for
physics, rules, route data, assets, docs and sourced railway facts. The mobile
app renders the same railway with native performance. Changes flow web → shared
→ mobile, never the other way without updating the web version first.

---

## 0. The short version

| Question | Answer |
| :-- | :-- |
| **Stack** | Unity 6, URP, C#, IL2CPP (AOT). Android first, iOS from the same project. |
| **Where it lives** | `mobile/` folder at the repo root (sibling to `web/`). A `shared/` folder holds the JSON and assets both games consume. |
| **What carries over as-is** | 3D models (GLB → Unity), audio recordings, route data (→ JSON), docs, sourced rules, ASSET_CREDITS |
| **What is ported (rewritten in C#)** | Physics (`trainSimulation.js`), journey, signalling, Kavach, VCD, adhesion, incidents, horn codes, AI traffic, run stats |
| **What is rebuilt natively** | Renderer (URP), UI (UI Toolkit, touch-first), audio graph (Unity AudioSource), terrain/scenery generation, cameras |
| **How they stay in sync** | Shared route JSON, shared assets, **golden tests** (the C# sim must produce identical numbers to the JS sim for the same inputs), shared docs |

---

## 1. Repository and folder structure

### 1.1 This repo: the `shared/` export folder

A new `shared/` folder at the repo root (sibling to `web/`). An export script
(`web/scripts/export-shared.mjs`) generates it from the web source. **The web
game is the source; `shared/` is a build artefact.**

```
bharat-rail-simulator/
  web/                          # the web game (source of truth)
  shared/                       # GENERATED — do not hand-edit
    routes/                     # route JSON (one per route)
      ndls-gzb.json
      bhor-ghat.json
      konkan.json
      pamban.json
      gatimaan.json
      howrah-bandel.json
    config/
      locomotives.json          # from gameConfig LOCOMOTIVES
      consists.json             # from gameConfig CONSISTS
      coach-types.json          # from gameConfig COACH_TYPES
      difficulty.json           # from gameConfig DIFFICULTY
      speed-limits.json         # per-route, from buildRoute
    golden-tests/
      physics-cases.json        # input → expected output for stepTrain
      journey-cases.json        # journey state transitions
      signalling-cases.json     # signal aspect sequences
      kavach-cases.json         # ATP braking curves
      vcd-cases.json            # vigilance timers
    assets/
      models/                   # symlinks or copies of public/assets/models/
      audio/                    # symlinks or copies of public/assets/audio/
    docs/
      DRIVING_RULES.md          # symlink
      ASSET_CREDITS.md          # symlink
      SIMULATION.md             # symlink
```

### 1.2 The Unity repo: `bharat-rail-mobile/`

```
bharat-rail-mobile/
  CLAUDE.md                     # agent context for the mobile project (§3)
  Assets/
    _Game/
      Scenes/
        Boot.unity              # splash, title screen
        Driving.unity           # the main driving scene
      Scripts/
        Simulation/             # C# ports of web/simulation/
          TrainSimulation.cs    # stepTrain — line-by-line port
          RouteMath.cs          # createRoute, sample(s)
          JourneyManager.cs     # multi-stop journey logic
          Signalling.cs         # MACLS aspects
          Kavach.cs             # ATP
          Vcd.cs                # vigilance control
          AiTraffic.cs          # AI trains
          Incidents.cs          # caution orders, failed signals
          HornCodes.cs          # horn press patterns
          RunStats.cs           # energy, comfort, safety
          RoadTraffic.cs        # IDM for road vehicles
        Core/
          GameState.cs          # the mutable game state (like gameStore)
          SimulationDriver.cs   # per-frame loop: physics → rules → audio → HUD
          RouteLoader.cs        # loads shared/ route JSON
          ConfigLoader.cs       # loads shared/ config JSON
          QualityTier.cs        # Low/Medium/High per device
          ThermalManager.cs     # Adaptive Performance integration
        Audio/
          AudioEngine.cs        # Unity AudioSource graph
          RailAcoustics.cs      # axle positions, joint scheduling
          AudioManifest.cs      # clip registry
        World/
          TerrainGenerator.cs   # chunked corridor mesh
          SceneryBuilder.cs     # houses, trees, props from seed
          TrackBuilder.cs       # rails, sleepers, OHE, ballast
          StationBuilder.cs     # platforms, buildings, boards
          RoadBuilder.cs        # road, traffic, level crossings
        Train/
          TrainController.cs    # the rake: loco + coaches at s offsets
          CabInterior.cs        # instruments, displays
          CoachInterior.cs      # berths, passengers (for camera's coach only)
          CoachLiveries.cs      # URP shader colour swaps
        Cameras/
          CameraRig.cs          # camera modes (same six + drone later)
        UI/
          TouchControls.cs      # throttle/brake sliders, buttons
          HudController.cs      # speed, BP, signals, hints
          StartScreen.cs        # route picker, settings
          PauseMenu.cs          # pause, settings, restart
          JourneyComplete.cs    # run card
      Data/
        Routes/                 # copied from shared/routes/
        Config/                 # copied from shared/config/
      Models/                   # imported GLBs from shared/assets/models/
      Audio/                    # imported clips from shared/assets/audio/
      Materials/
        URP/                    # URP lit and unlit materials
        Liveries/               # livery shader variants
      Prefabs/
        Locomotives/            # WAP-7, WAG-9, WAP-4, WCAM-1
        Coaches/                # LHB, ICF, SLR, wagons
        Environment/            # trees, houses, props
        Stations/               # station building variants
      Shaders/
        CoachLivery.shader      # URP colour-swap shader
        Crowd.shader            # GPU-animated crowds (port of web's)
        Terrain.shader          # chunked terrain with edge fade
    Plugins/
      glTFast/                  # Unity glTF importer
    Tests/
      EditMode/
        GoldenTestRunner.cs     # loads golden-tests/*.json, runs C# sim, asserts match
        PhysicsTests.cs
        JourneyTests.cs
        SignallingTests.cs
        KavachTests.cs
        VcdTests.cs
      PlayMode/
        DriveOneRouteTest.cs    # drives NDLS-GZB end to end, checks no crashes
  Packages/
    manifest.json               # glTFast, Adaptive Performance, Input System, etc.
  ProjectSettings/
    QualitySettings.asset       # Low/Medium/High URP tiers
    GraphicsSettings.asset      # URP, Vulkan + GLES3 fallback
```

---

## 2. Development phases (U0–U7, from the audit)

### U0 · Test build, then decide (~2 weeks)

**Goal:** hard numbers on a budget phone, go/no-go for the port.

| Task | Detail |
| :-- | :-- |
| Unity project setup | Unity 6 LTS, URP, IL2CPP, target Android API 36 |
| Import one loco + 8 coaches | WAP-7 GLB via glTFast, 8 LHB coaches |
| Port `stepTrain` only | Enough physics to accelerate, brake, roll |
| One test track | A straight + curve, ~5 km, with terrain |
| Rail audio | Per-axle joint scheduling via `AudioSource.PlayScheduled` |
| Touch throttle | One slider for TE/BE, a horn button |
| Capacitor build | Wrap the web game for Android as the comparison |
| **Measure** | FPS, frame times, heat after 20 min, memory, APK size — both builds, same scene, same phones |

**Phones to test on:**
- Budget: Mali GPU (MediaTek Helio/Dimensity 6000, ~₹10–15k phone)
- Mid-range: Adreno or Mali (Dimensity 7000 / Snapdragon 7-series)

**Decision:** if Unity beats Capacitor by >15% on the budget phone → proceed with native. If within 5% → Capacitor fallback (§2.6 of audit).

### U1 · Core sim in C# (~3–4 weeks)

Port every `simulation/*.js` module to C#, one file at a time:

| JS module | C# target | Golden test file |
| :-- | :-- | :-- |
| `trainSimulation.js` | `TrainSimulation.cs` | `physics-cases.json` |
| `journeyManager.js` | `JourneyManager.cs` | `journey-cases.json` |
| `signalling.js` | `Signalling.cs` | `signalling-cases.json` |
| `kavach.js` | `Kavach.cs` | `kavach-cases.json` |
| `vcd.js` | `Vcd.cs` | `vcd-cases.json` |
| `aiTraffic.js` | `AiTraffic.cs` | (manual) |
| `incidents.js` | `Incidents.cs` | (manual) |
| `hornCodes.js` | `HornCodes.cs` | (manual) |
| `runStats.js` | `RunStats.cs` | (manual) |
| `routeMath.js` | `RouteMath.cs` | (via physics cases) |

**Rule:** the golden test runner loads `shared/golden-tests/*.json`, runs the
C# function with the same inputs, and asserts the output matches within
floating-point tolerance (1e-6). If a test fails, the C# code is wrong. The JS
version is always the reference.

### U2 · One route end to end (~4–6 weeks)

NDLS → GZB (the simplest route): track, terrain, OHE, 4 stations, signals,
speed boards, one AI train, per-axle audio, cab view, orbit view. Rich scenery
at reduced density. The player can drive the full 16 km journey.

### U3 · Touch controls + phone UI (~2–3 weeks)

| Control | Implementation |
| :-- | :-- |
| Throttle (TE) | Right-thumb vertical slider (like Trainz Mobile) |
| Brake (A9 handle) | Left-thumb vertical slider |
| Emergency brake | Double-tap brake slider or dedicated button |
| Horn | Large button, hold for long horn |
| Reverser | Toggle button (F/N/R) |
| VCD acknowledge | Tap anywhere on the right side |
| Camera switch | Swipe left/right or tap camera icon |
| Look around | Drag on the viewport |
| **Gamepad** | Unity Input System, same mappings as TSW |

Difficulty-based: **Trainee** gets a single combined throttle/brake slider.
**Pilot/Realistic** gets separate TE and A9.

### U4 · Quality tiers + thermal (~2 weeks)

| Tier | Resolution | Shadows | View dist | Scenery | FPS target |
| :-- | :-: | :-: | :-: | :-: | :-: |
| Low | 720p, DPR 0.7 | Off | 800 m | 0.3× | 60 (30 floor) |
| Medium | 1080p, DPR 0.85 | Train only | 1.2 km | 0.6× | 60 |
| High | Native, DPR 1.0 | PCF | 1.5 km | 1.0× | 60 |

- Auto-detect from `SystemInfo.graphicsDeviceName` (Mali/Adreno tiers)
- Dynamic resolution scaling if FPS drops below 50
- Unity Adaptive Performance on Samsung phones (thermal API)
- 30 FPS cap option (battery saver)

### U5 · Remaining routes, stock and features (~4–6 weeks)

- All six routes from shared JSON
- WAG-9, WAP-4, WCAM-1 locos
- ICF, Humsafar, Shatabdi, Tejas, Duronto liveries
- Driver school, run cards, records
- Incidents (caution order, failed signal, ACP)
- Photo mode (adapted for phone)

### U6 · Play Store (~1–2 weeks)

- Target API 36 (required from 31 Aug 2026)
- AAB under 150 MB (models + audio streamed via Play Asset Delivery if needed)
- Privacy policy: no data collected, no ads, no analytics
- Content rating: PEGI 3 / Everyone
- Store screenshots from the game's own camera views
- Internal testing → open testing → production

### U7 · iOS (later, ~3–4 weeks)

Same Unity project, Xcode build. Needs Apple Developer ($99/year — owner decides).

---

## 3. The mobile CLAUDE.md (agent prompt)

This goes into `bharat-rail-mobile/CLAUDE.md` and serves as the context doc for
any AI agent working on the Unity project:

```markdown
# CLAUDE.md — Bharat Rail Simulator (mobile, Unity 6)

## 1. What this is

The native mobile port of Bharat Rail Simulator. Same railway, same physics,
same models and sounds — built in Unity 6 (C#, URP) for Android and iOS.

The web game (Three.js/React) at `../web/` is the **single source of truth**.
Physics, rules, route data, assets and sourced railway facts live there.
This project renders them natively for phones.

**The web game is never replaced.** It stays the free browser version.

## 2. Hard rules

1. **C#, Unity 6, URP.** No experimental packages without asking.
2. **The web game is the source of truth.** If the physics, a rule or a route
   number differs between web and mobile, web is correct. Fix mobile.
3. **Golden tests must pass.** `Tests/EditMode/GoldenTestRunner.cs` loads
   `shared/golden-tests/*.json` and asserts the C# simulation matches the JS
   simulation's output. A failing golden test means the port is wrong.
4. **Shared data, not duplicated data.** Route JSON, config JSON and assets
   come from `shared/`. Never hand-edit route data in the Unity project.
   Run `export-shared.mjs` in the web repo to regenerate.
5. **Additive only.** Same rule as the web game: don't change or remove a
   working feature to add a new one.
6. **Licence discipline.** All assets are sourced and credited in the web
   repo's `docs/ASSET_CREDITS.md`. No new assets without recording the source.
7. **Performance is a constraint.** Low tier must hold 30+ FPS on a budget
   Mali phone; 60 FPS is the goal. State the draw-call and triangle cost of
   anything new.
8. **Ask before each feature.** Describe what you plan, wait for yes/no.

## 3. Architecture

- **`GameState`** is a plain mutable C# object — the single source of truth
  at runtime. The frame loop writes it directly (no Unity `MonoBehaviour`
  state scattered across objects).
- **`SimulationDriver`** runs in `FixedUpdate` (1/60 s): physics → journey →
  signals → Kavach → VCD → incidents → audio → HUD snapshot.
- **`RouteLoader`** reads `Data/Routes/*.json` (copied from `shared/`).
  `route.Sample(s)` returns position + heading, identical to the web version.
- **Touch controls** map to the same throttle/brake/horn/reverser inputs.
  The simulation doesn't know whether input comes from touch or keyboard.
- **Quality tiers** (Low/Medium/High) are URP render pipeline assets.
  Auto-detected from the GPU, with dynamic resolution as a fallback.
- **Audio** uses `AudioSource.PlayScheduled` for sample-accurate rail joints,
  matching the Web Audio scheduling in the web version.

## 4. File map

| Path | What |
| --- | --- |
| `Scripts/Simulation/` | C# ports of `web/simulation/*.js` — pure, no Unity imports except `Mathf` |
| `Scripts/Core/` | GameState, SimulationDriver, route/config loaders, quality |
| `Scripts/Audio/` | AudioEngine, RailAcoustics, manifest |
| `Scripts/World/` | Terrain, scenery, track, stations, roads — procedural generation |
| `Scripts/Train/` | Train controller, cab, coach interior, liveries |
| `Scripts/Cameras/` | Camera rig (6 modes, same as web) |
| `Scripts/UI/` | Touch controls, HUD, menus — UI Toolkit |
| `Data/Routes/` | Route JSON from shared/ |
| `Data/Config/` | Config JSON from shared/ |
| `Tests/EditMode/` | Golden tests + unit tests |
| `Tests/PlayMode/` | Integration tests |

## 5. Keeping in sync with the web game

When the web game changes:
1. Run `cd ../web && node scripts/export-shared.mjs`
2. Copy `shared/` outputs to `Assets/_Game/Data/`
3. Run golden tests: all must pass
4. If a golden test fails → the C# sim needs updating to match

When adding a new route:
1. Add it in the web game first (it's the source of truth)
2. Export → the JSON appears in shared/
3. The Unity route loader picks it up automatically

## 6. What NOT to do

- Don't duplicate route data, physics constants, or rules in C#. Load from JSON.
- Don't use `Update()` for physics. Use `FixedUpdate` at 1/60 s.
- Don't scatter state across MonoBehaviours. Mutate `GameState`, let the HUD
  subscribe.
- Don't add analytics, ads, or tracking of any kind.
- Don't use paid Unity packages or assets.
```

---

## 4. What else to put in the mobile folder

### 4.1 The export script (`web/scripts/export-shared.mjs`)

Generates `shared/` from the web source. This is the bridge.

What it does:
- Reads each route file in `src/game/routes/`, serializes to JSON (stations,
  gradients, speed limits, signals, bridges, tunnels, scenery seeds)
- Reads `gameConfig.js` exports (LOCOMOTIVES, CONSISTS, COACH_TYPES, DIFFICULTY),
  serializes to JSON
- Runs the existing JS test suite, captures input/output pairs, writes them as
  `golden-tests/*.json`
- Copies (or symlinks) `public/assets/models/` and `public/assets/audio/`
- Copies the relevant docs

### 4.2 A sync/CI script (`mobile/scripts/sync-and-test.sh`)

```bash
#!/bin/bash
# Run from bharat-rail-mobile/
cd ../bharat-rail-simulator/web
node scripts/export-shared.mjs
cp -r ../shared/routes/ ../bharat-rail-mobile/Assets/_Game/Data/Routes/
cp -r ../shared/config/ ../bharat-rail-mobile/Assets/_Game/Data/Config/
cp -r ../shared/golden-tests/ ../bharat-rail-mobile/Assets/_Game/Tests/EditMode/TestData/
# Run Unity tests headless
unity -batchmode -runTests -testPlatform EditMode -projectPath ../bharat-rail-mobile
```

### 4.3 Performance benchmarking tools

| File | Purpose |
| :-- | :-- |
| `Scripts/Debug/FpsOverlay.cs` | On-screen FPS, draw calls, triangles, memory, thermal state |
| `Scripts/Debug/BenchmarkRunner.cs` | Teleports to 5 points per route at 100 km/h, records 3 s each (same methodology as the web audit in §3.1 of PRODUCT_AUDIT) |
| `Scripts/Debug/ThermalLogger.cs` | Logs thermal state every 10 s over a 40-minute run, outputs CSV |
| `benchmark-results/` | CSV and markdown tables from each test run, committed for history |

### 4.4 Asset pipeline helpers

| File | Purpose |
| :-- | :-- |
| `Editor/GlbImportSettings.cs` | Unity asset postprocessor: sets ASTC compression, generates LODs, configures materials for URP on every GLB import |
| `Editor/RouteDataValidator.cs` | Validates route JSON against expected schema on import |
| `Editor/GoldenTestGenerator.cs` | Re-exports golden tests from Unity's C# sim (for debugging only — the JS output is always the reference) |

### 4.5 Platform-specific configs

| File | Purpose |
| :-- | :-- |
| `Configs/quality-low.json` | Device allowlist for Low tier (Mali-G52, Adreno 610, etc.) |
| `Configs/quality-medium.json` | Mid-range devices |
| `Configs/quality-high.json` | Flagships |
| `Configs/thermal-profiles.json` | Per-chipset thermal thresholds for FPS capping |

### 4.6 Documentation in the mobile repo

| File | Purpose |
| :-- | :-- |
| `CLAUDE.md` | Agent context (§3 above) |
| `README.md` | Setup: Unity version, Android SDK, how to build |
| `docs/PORT_LOG.md` | Per-module port status: which JS file → which C# file, golden test status, notes |
| `docs/TOUCH_CONTROLS.md` | Touch layout design, with diagrams |
| `docs/PERFORMANCE_LOG.md` | Benchmark results from each U-phase, with device names |
| `docs/BUILD_CHECKLIST.md` | Pre-release checklist: golden tests, benchmark, store metadata |

---

## 5. The golden test system (the key to staying in sync)

This is the most important piece. Without it, the two games drift.

### How it works

```
Web (JS)                          Mobile (C#)
---------                         -----------
stepTrain(state, inputs, dt)      TrainSimulation.StepTrain(state, inputs, dt)
  → { speed, bpPressure, ... }      → { speed, bpPressure, ... }
         |                                    |
         v                                    v
   golden-tests/physics-cases.json ←── compared ──→ must match (±1e-6)
```

**Generating golden tests** (in the export script):

1. For physics: run `stepTrain` with ~50 diverse input combinations (various
   speeds, notches, brake positions, grades, adhesion values). Record input +
   output as JSON.
2. For journey: simulate 3 stops on NDLS-GZB. Record state transitions.
3. For signalling: simulate a signal chain with an AI train. Record aspects.
4. For Kavach: simulate approach to a red signal. Record braking curve points.
5. For VCD: simulate the 60s/8s/penalty cycle. Record state transitions.

**Running golden tests** (in Unity):

```csharp
[Test]
public void StepTrain_MatchesWebOutput([ValueSource("PhysicsCases")] TestCase c)
{
    var state = FromJson<TrainState>(c.inputState);
    var inputs = FromJson<TrainInputs>(c.inputs);
    var result = TrainSimulation.StepTrain(state, inputs, c.dt);
    Assert.AreEqual(c.expected.speed, result.speed, 1e-6, "speed mismatch");
    Assert.AreEqual(c.expected.bpPressure, result.bpPressure, 1e-6, "BP mismatch");
    // ... all output fields
}
```

---

## 6. Performance strategy for mobile

### 6.1 What Unity gives us that the browser doesn't

| Capability | Impact |
| :-- | :-- |
| **ASTC compressed textures** | 4–8× less GPU memory vs uncompressed PNG/WebP |
| **SRP Batcher** | Batches materials with the same shader variant into fewer draw calls |
| **GPU instancing (native)** | Same as web's InstancedMesh, but without WebGL call overhead |
| **IL2CPP (AOT compilation)** | No JIT warmup, no GC pauses from JS |
| **Burst compiler** | SIMD math for physics hot loops (stepTrain, terrain sampling) |
| **Vulkan** | Lower driver overhead than GLES3 on supported devices |
| **Adaptive Performance** | Samsung thermal API: throttle before the phone throttles you |
| **Early-Z (no log depth buffer)** | URP uses reversed-Z by default on supported GPUs |
| **Addressables / Asset Delivery** | Stream assets; smaller initial APK |

### 6.2 Per-tier budgets (targets, to be validated in U0)

| Budget | Low | Medium | High |
| :-- | :-: | :-: | :-: |
| Draw calls | <80 | <150 | <250 |
| Triangles/frame | <300k | <800k | <2M |
| Texture memory | <128 MB | <256 MB | <512 MB |
| Audio memory | <40 MB | <60 MB | <80 MB |
| Target FPS | 60 (30 floor) | 60 | 60 |

---

## 7. Recommended work order

| # | What | Depends on | Duration |
| :-: | :-- | :-- | :-- |
| 0 | **Write `export-shared.mjs`** — the export script that generates `shared/` from web | Nothing | 1–2 days |
| 1 | **U0: Unity test build** + Capacitor comparison on budget phone | Export script | ~2 weeks |
| 2 | Decision: Unity or Capacitor (based on U0 numbers) | U0 | Owner decides |
| 3 | **U1: Core sim in C#** with golden tests | U0 go | 3–4 weeks |
| 4 | **U2: NDLS-GZB end to end** | U1 | 4–6 weeks |
| 5 | **U3: Touch controls** | U2 | 2–3 weeks |
| 6 | **U4: Quality tiers + thermal** | U3 | 2 weeks |
| 7 | **U6: Play Store** (internal testing) | U4 | 1–2 weeks |
| 8 | **U5: Remaining routes + features** | U6 (parallel) | 4–6 weeks |
| 9 | **U7: iOS** | Owner decides on Apple dev account | 3–4 weeks |

**Total to first Play Store release (U0–U6):** ~14–21 weeks part-time.

---

## 8. Decisions for the owner

- [ ] **Go ahead with the mobile port?** (It's a scope change from the web MVP spec.)
- [ ] **Create the `shared/` export script first?** (Prerequisite for everything.)
- [ ] **Which budget phone(s) for U0?** At least one Mali GPU (MediaTek). Do you have one?
- [ ] **Separate repo (`bharat-rail-mobile`)?** Or a `mobile/` folder in this repo?
- [ ] **Unity 6 LTS** — agreed? (Free under $200k revenue, no splash screen required.)
- [ ] **iOS later?** Apple Developer is $99/year (a paid service).
- [ ] **Start U0 now, or finish the web cameras/interiors plan first?**

---

## 9. Sources

All sources from [PRODUCT_AUDIT.md](PRODUCT_AUDIT.md) §9 apply. Additional:
- Unity 6 URP documentation: https://docs.unity3d.com/Packages/com.unity.render-pipelines.universal@17.0/manual/
- Unity Adaptive Performance: https://docs.unity3d.com/Packages/com.unity.adaptiveperformance@6.0/manual/
- glTFast Unity package: https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@6.0/manual/
- Unity Test Framework: https://docs.unity3d.com/Packages/com.unity.test-framework@2.0/manual/
- Play Asset Delivery: https://developer.android.com/guide/playcore/asset-delivery
- Burst Compiler: https://docs.unity3d.com/Packages/com.unity.burst@1.8/manual/
