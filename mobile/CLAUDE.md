# CLAUDE.md — Bharat Rail Simulator Mobile (Unity 6)

Read this first. It is the full context for the mobile app project.
Updated: 2026-12-22.

---

## 1. What this is

A native Android/iOS train driving simulator built in **Unity 6 (C#, URP,
IL2CPP)**. Same railway as the web version (`../web/`), same physics, same
models, same sounds — rendered natively for phones with touch-first UI.

**The web game is the single source of truth** for physics, rules, route data,
assets and sourced railway facts. This project renders them with native
performance. Changes flow web -> shared -> mobile, never the other way.

**The mobile app implements the Bharat Network** (`../web/docs/NETWORK_PLAN.md`):
pick any two cities on India's main lines, drive condensed legs between them.
The six classic routes from the web game are not ported individually — the
network subsumes them (the same corridors appear as network legs).

```
Stack:  Unity 6 LTS, URP, C#, IL2CPP (AOT), Burst for hot loops
Target: Android API 36+ (Play Store), iOS later
UI:     Unity UI Toolkit, touch-first, thumb-zone design
Audio:  Unity AudioSource with PlayScheduled (sample-accurate)
```

**Status (2026-12-22, web catch-up up to web commit `9517697`; see P10, P11 below):** Unity **6000.7.0f1**, 0 compile errors,
185/185 EditMode tests. P1: the app drives the web's REAL Bharat Network legs (104 routes `net-<from>-<to>`, loaded by
`RouteLoader.LoadById`, checked by `RouteDataTests`/`NetworkDataTests`). P2: every simulation module and the whole step
loop (`Simulation/RunLoop.cs` = web `SimulationDriver.jsx` step + `resetJourney`) match the web; `RecordedRunTests`
replays 4 recorded web drives step by step. P3: the world is ported from the web builders, placement golden-tested
(`TerrainWorldTests`, `TrackWorldTests`, `StationWorldTests`, `SceneryWorldTests`): terrain (`TerrainField`), sky/sun/
fog/weather (`Atmosphere`, `EnvironmentModel`, `WeatherEffects`, shaders in `Shaders/Resources`), both lines + yard
tracks + branches + OHE (`TrackLayout`, `TrackBuilder`), signals with live lamps on both lines (`SignalRenderer`),
bridges/tunnels (`StructuresBuilder`), speed and caution boards (`TrackBoards`), realistic + classic stations with
sign atlases (`StationGeometry`, `StationBuilder`, `StationSigns`), rich + classic scenery (`SceneryWorld`,
`SceneryModels`, `SceneryBuilder`, `SceneryAtlas`), roads/level crossings (`RoadBuilder`, `LevelCrossings`; no network
leg has any yet). DrivingScene culls around the CAMERA's route distance. Test builds boot into `net-ndls-agc`
(`-route <id>` overrides) with `Scripts/Debug/TestDriveHud.cs`.
P4 (trains): glTFast 6.21.0 (approved 2026-12-12) imports the web GLBs, converted by `scripts/convert-models.mjs`
(meshopt decoded, WebP → JPEG/PNG; output `Assets/Resources/Models/{Locomotive,Stock,Station}`, run by
`sync-shared.sh`). `Train/`: `RakeLayout` + `TrainController` (rake, `RakeGoldenTests`), `VehicleModels`/`VehicleVisual`/
`RunningGear` (GLB or procedural bodies, LOD), `CoachBodies`/`CoachLiveries`/`CoachTextures`/`LiveryArt` (liveries;
the palette repaint needs a GPU, so the self-test runs without `-nographics`), `OtherTrains` (AI + parked rakes),
`CabInterior`/`CabDisplays` (WAP-7 cab, `CabDisplayGoldenTests`), `CoachInterior` (classic interiors).
Touch HUD (2026-12-12): `UI/DrivingHUD.cs` + `UI/Hud/*` builds a UI Toolkit panel in code (own PanelSettings, theme
`UI/Resources/Hud/HudTheme.tss`, USS `DrivingHUD.uss`, LegacyRuntime font, Painter2D icons): drag levers set a target
and hold `leverUp/leverDown` until the sim's lever reaches it; A9 detents REL/LAP/SRV/EMG map to `brakeRelease`/none/
`brakeApply`/`emergency`. `Core/TouchInput.cs` = camera gestures on the 3D view only (drag orbit/look, pinch/wheel zoom,
double tap reset; `BlockedAt` = `DrivingHUD.IsOverControl`). `TestDriveHud` buttons only with `-testhud`; HUD
self-test flags in `UI/Hud/HudSelfTest.cs` (`-hudshot <dir>` composites the panel over the camera, `-hudtest`).
Lighting: `Atmosphere.ApplyLights` adds the web's sky reflection light to the ambient and maps every light level
through the web's exposure + ACES + sRGB (Gamma project, approximation).
P5 (sound, 2026-12-12): `scripts/convert-audio.mjs` turns the web's audio into 16-bit WAV sources (seamless loops
baked, player horns lossless) in `Assets/_Game/Audio/Resources/Audio/{rail,horns,ambience,misc}` + index JSONs;
`Editor/AudioImportSettings.cs` sets Vorbis/PCM import (≈6 MB in the APK). Pure logic golden-tested
(`AudioGoldenTests`, `web/scripts/golden/audio.mjs`): `Audio/RailSounds.cs`, `RailAcoustics.cs` (use `RailJoints`,
`JointScheduler`, `JointGain`; the float shims are legacy), `AudioManifest.cs` (mix levels etc. from
`shared/audio/audio.json`, exported by `export-shared.mjs`), `Announcements.cs`. Runtime: `Core/AudioEngine.cs` +
`Audio/Runtime/*` (beds, per-axle joints via PlayScheduled, loco synth `LocoSynth` with the inverter whine, horns,
AI pass-bys with Doppler, buzzer, weather, occasional ambience, recorded announcement; 12 joint voices, ~11–21 voices).
Self-test: `-audiolog`, `-audiorec <wav>`, `-audiohorn`, `-audioenv night rain`. Spoken announcements: hook
`AudioEngine.SpeakAnnouncement` (not implemented). Door view sounds as outside (web).
P6 (screens, 2026-12-12): `UI/Title/*` (ScreenHost panel following `GameState.screen`, Painter2D `IndiaMapView`,
`TripPlannerView`, `QuickPlayView`, `TrainSetupPanel`, `LoadingView`; self-test `-titleshot <dir>`), `UI/TitleScreen.cs`,
`UI/LegInterlude.cs`; `GameManager` trip flow (`StartNetworkTrip`, `StartQuickPlay`, `OnJourneyComplete`, `CompleteLeg`,
`RetryLeg`, `QuitToTitle`, `ResumeSavedTrip`, `LoadProgress`; `TripGoldenTests`). `UI/SettingsScreen.cs`
(`Show(host, onClose)`, `Validate`), `UI/PauseMenu.cs`, `UI/RunCard.cs` + `RunCard/RunRecords.cs`, `UI/Hud/UiKit.cs`
(layer, dialogs, `UiBack` = Android Back), Trainee `CombinedLever`, haptics; self-test `-uishot <dir>`. Normal builds open
the title; self-test flags boot straight into a drive. `DrivingScene.Start` builds the world over several frames
(`BuildProgress`, `WorldReady`). Test runs are silent (batch mode or `-mute`, `MasterTap`).
Graphics (2026-12-12): three URP assets `Settings/URP_{Low,Medium,High}` chosen by name in `QualityTier.Apply`
(MSAA off/2x/4x, render scale 0.7/0.85/1, shadows off / hard 80 m / soft 2 cascades 150 m); `-quality low|medium|high`,
`-gfxstats`. Lit shaders share `Shaders/BharatRailLighting.hlsl` (main-light shadows + trilight ambient from
`Core/AmbientGlobals.cs`). Mac M4 720p orbit: Low 77 draws/346k tris, Medium 89/476k, High 103/661k, 24 casters.
P7 (2026-12-12): drone Fly/Hover/Follow (`Cameras/Drone.cs`, port of web drone.js, `DroneGoldenTests`; touch stick
`UI/Hud/HudStick.cs`, `Cameras/CameraControls.cs`), photo mode (`UI/PhotoMode.cs`, `GameScreen.Photo`; Android 10+ saves to
Pictures/Bharat Rail via MediaStore), camera sheet in web groups, chase eye at -20 m (web -32 m: the deliberate
difference keeps the coach roof out of shot), haptics on driving events (`Core/HapticEvents.cs`, `HapticFeedback`
waveforms with a duty cap, `-haptictest`). Self-tests `-camtest <dir>`, `-rake <consist>`.
P8 no-phone part (2026-12-12): APK 134.6 -> 67.3 MB. `convert-models.mjs` mobile pass (drops unused texture slots,
tangents, uv1/uv2; images >= 512 px as files in `<Folder>/Textures/`, ASTC 6x6 via `Editor/ModelImportSettings.cs`);
station-building GLB moved to `Assets/_Game/Models/Station` (not loaded yet); Android managed stripping Medium with
`Assets/link.xml`; every test APK writes `Builds/BharatRail-test-size.txt` (`Editor/BuildSizeReport.cs`). Low: other
trains' locos procedural, sleepers to 280 m, HDR off (cab view 63 draws/203k; orbit still 488k: player GLBs).
`-gfxstats` logs triangles per part, `-gfxcam <Mode>`; `BuildToolsMac -macOut <path>`. App icon/splash:
`Editor/Branding/AppIconBuilder.cs` -> `_Game/Branding/`. Left for <50 MB: unused purchasing/analytics packages
(done in P9), editor-merged compressed meshes, IL2CPP size codegen.
P9 (2026-12-12): package `com.bharatrail.simulator`, signed AAB via `Editor/ReleaseBuild.cs` (`BuildAab`, env-var
keystore, jarsigner re-sign; guide `docs/RELEASE.md`); purchasing/analytics packages removed (test APK 58 MB).
Credits/About screen `UI/CreditsScreen.cs` from `Resources/Credits/credits.json`, generated by
`node scripts/build-credits.mjs` (run after convert-models/convert-audio; fails on an uncredited shipped asset).
Auto quality: `QualityTier.Classify` (GPU + RAM; unknown -> Medium), `Core/AdaptiveQuality.cs` + pure
`FrameRateGovernor.cs` (scale then tier ladder, hysteresis, remembered per device; flags `-fakeframems`, `-aqshots`,
`-aqfresh`, `-showfps`); frame timing stats on.
P10 (2026-12-22, web catch-up; details in `docs/PORT_LOG.md`): Vande Bharat trainset (`ConfigLoader.PairTrain`, rear cab,
saloon, no Door view), WDM-3D, train length (`UI/RakeStepper.cs`, `coachCount`/`wagonCount`), CC0 horn, bird's-eye camera.
Extra running lines with trains both ways and a slower train ahead (`TrackLayout`, `TrackBuilder`, `AiTraffic`),
loop reception (`Simulation/Reception.cs`): **whatever draws, films or sounds the PLAYER's train samples `playerLine`,
never the main line.** Lineside: `LinesideModels` (Blender masts, signals, track machines), `LinesideBoards`,
`NeutralSection`, `SceneryWorld.Lineside.cs`, new trees (`SceneryPlants`; Low keeps the old light ones through
`Simple`), ST1-ST3 in `StationGeometry`/`StationBuilder`. Crowds: `CrowdPlan` (pure, golden) -> `CrowdRenderer`
(2 instanced draws in all; budget and distance by tier) with `PersonMesh` + `BharatRailCrowd.shader`. Boarding:
`Simulation/Boarding.cs` (pure, golden) -> `Train/BoardingView.cs` (doorways, leaves, walkers).
Rules learnt: every `Graphics.DrawMesh*` is issued from `Update` (batch-mode shots render before LateUpdate); an
instanced material needs an asset with instancing on in `Shaders/Resources/*Instanced.mat`, or the variant is stripped;
a web mesh mirrored into Unity must have its triangle order REVERSED (until 2026-12-22 all kit scenery was inside out).
Self-test flags: `-reception`, `-startat <s>`, `-halt <n>` (stand at stop n, doors open), `-time <timeOfDay>`,
`-count <n>`, `-loco <id>`, `-spots` (logs where scenery stands). `-autodrive` runs never save settings.
Test on Medium (`-quality medium`), not Low (owner, 2026-12-22). Medium, M4 720p, net-ndls-agc start: cab 89 draws/476k
tris before P10 -> 99/565k; orbit 133/955k -> 139/1.03M (over the 800k budget before and after). Low not measured.
P11 (2026-12-22, web `9517697`): luggage/generator vans and loco lamp positions. `RakeLayout.VanAt`/`VanTurned` put a van
in place of each end coach (ICF: SLR both ends; red-grey LHB: generator car behind the loco, LSLRD last; other LHB:
generator cars both ends; rakes under 4 coaches none); `spec.van`, `spec.turned` + `reverseHeading`. `Train/VanModels.cs`:
layout, paint, far body, lettering decals, Utkrisht SLR body (`van-body-icf.bytes`, recorded from the web); models
`icf-slr`, `lhb-eog`, `lhb-slr.glb`. The Coach/Door cameras and their sound use the first/second PASSENGER coach
(`TrainController.ViewCoach`/`DoorCoach`), never vehicle 1/2. Lamps: `LocoFor(id).lamps` (head, white markers, red
tails; WDM-3D has no markers). A one-node GLB imports with that node as the prefab root, scale included, so
`VehicleModels.Merge` uses the full `localToWorldMatrix`. `-view` shots keep the last tour camera's bodies: use
`-tour Orbit`, not `none`, to photograph the player's loco. Medium, same views as P10: orbit 139/1.03M -> 142/1.01M,
last coach 57/416k -> 59/412k, cab unchanged.
Still missing: seated coach passengers, platform lamp light pools at night, 'model' interiors, photo lens not saved,
ground grain texture (Simple Lit has no vertex colours), Indic shaping off Android (letters unjoined on Mac/Editor),
Never run on a phone yet: multi-touch and FPS unmeasured.

**Coordinates (important):** `Core/RouteSpace.cs` is the ONLY bridge from route samples (web numbers, Three.js
right-handed) to Unity (left-handed): Unity z = -web z, rotation yaw = heading + 90°, `Left()` / `At(s, lat, h)`
with lat > 0 = LEFT of the line as on the web. Copying x/z straight across mirrors the world. Meshes built from
(s, lat) grids must be wound clockwise seen from above (tl -> tr -> bl). Route y is the formation (ground);
rail top is `TrackBuilder.RailTop` (0.66, web `TRACK.railTop`) and vehicles are lifted to it in `TrainController`.

Headless commands (from `mobile/`):
```bash
U=/Applications/Unity/Hub/Editor/6000.7.0f1/Unity.app/Contents/MacOS/Unity
$U -batchmode -nographics -projectPath "$PWD" -buildTarget Android -logFile Logs/compile.log -quit   # compile
$U -batchmode -nographics -projectPath "$PWD" -runTests -testPlatform EditMode -testResults Logs/editmode-results.xml -logFile Logs/tests.log
$U -batchmode -nographics -projectPath "$PWD" -buildTarget Android -executeMethod BharatRailSim.Editor.BuildTools.BuildTestApk -logFile Logs/build.log -quit   # Builds/BharatRail-test.apk
$U -batchmode -nographics -projectPath "$PWD" -buildTarget OSXUniversal -executeMethod BharatRailSim.Editor.BuildToolsMac.BuildMac -logFile Logs/build-mac.log -quit
"Builds/Mac/BharatRail.app/Contents/MacOS/Bharat Rail Simulator" -batchmode -screen-width 1280 -screen-height 720 -logFile <dir>/player.log -autodrive <dir> -drive 40 -view 300 12 6 420 0 2
$U -batchmode -nographics -projectPath "$PWD" -buildTarget Android -executeMethod BharatRailSim.Editor.ProjectSetup.CreatePrefabsOnly -logFile Logs/prefabs.log -quit   # re-save prefabs after a ProceduralMeshFactory change
```
Only one Unity process may open the project at a time. Self-test (`-autodrive <dir>`): releases the brakes, powers
up, drives `-drive` seconds, then saves `cam-<Mode>.png` for every camera and `view.png` for `-view s lat h lookS
lookLat lookH` (web `__BRS__.view` meaning), logging speed/signal/camera per shot, then quits. Run it with
`-batchmode` (renders off-screen, works when the Mac is locked); a windowed run stalls if its window never shows.
`BuildToolsMac` turns on run-in-background for that build only. Don't run the web game for comparisons
(owner, 2026-12-11: work only on mobile); read the web source instead.

---

## 2. Hard rules

1. **C#, Unity 6, URP only.** No experimental packages without asking.
2. **Web is the source of truth.** If physics, a rule or a route number differs
   between web and mobile, web is correct. Fix mobile.
3. **Golden tests must pass.** `Tests/EditMode/*GoldenTests.cs`, `RouteDataTests`, `NetworkDataTests` and
   `RecordedRunTests` load `Tests/EditMode/TestData/*.json` (copies of `shared/golden-tests/`) and assert the C#
   matches the JS. Expected values are COMPUTED by running the web code — `web/scripts/export-shared.mjs` and
   `web/scripts/golden/*.mjs` (one recorder per area; `scripts/sync-shared.sh` runs them all) — never typed by
   hand. A failing golden test means the port is wrong. Train config and the difficulty flags come from
   `Data/Config/game-config.json`, exported straight from `web/src/game/config/gameConfig.js`.
4. **Shared data, not duplicated data.** Route JSON, config JSON and assets come
   from `../shared/`. Never hand-edit route data in the Unity project. Run
   `export-shared.mjs` in the web repo to regenerate.
5. **Additive only.** Don't change or remove a working feature to add a new one.
6. **Licence discipline.** All assets are sourced and credited in
   `../web/docs/ASSET_CREDITS.md`. No new assets without recording the source.
7. **Performance is a constraint.** Low tier must hold 30+ FPS on a budget Mali
   phone; 60 FPS is the goal. State the draw-call and triangle cost of anything
   new.
8. **Ask before each feature.** Describe what you plan, wait for yes/no.
9. **No ads, no analytics, no tracking, no paid services.** The app is free.
10. **Bharat Network, not classic routes.** The mobile app's main mode is the
    network trip planner. Classic fixed routes exist only as "quick play" entries
    that are actually pre-planned network legs.
11. **Best mobile UI.** Every screen is designed for one-handed thumb reach on a
    5.5–6.7" phone. No desktop patterns ported to touch. See §6 for the UI
    design system.

---

## 3. Architecture

### 3.1 Data flow

```
web/simulation/*.js  -->  export-shared.mjs  -->  shared/
       (source)              (generates)         (JSON + assets)
                                                      |
                                                      v
                                              mobile/Assets/_Game/Data/
                                                      |
                                                      v
                                              C# simulation (must match JS)
```

### 3.2 Runtime architecture

- **`GameState`** is a plain mutable C# object — the single source of truth at
  runtime. The frame loop writes it directly. No scattered MonoBehaviour state.
- **`SimulationDriver`** runs in `FixedUpdate` (1/60 s): physics -> journey ->
  signals -> Kavach -> VCD -> incidents -> audio -> HUD snapshot.
- **`NetworkTripManager`** manages the Bharat Network trip: current leg, leg
  transitions, interludes, save/resume, the continuous clock.
- **Routes are never generated in C#.** Every network leg is the web `buildRoute` output, exported
  as JSON. **`RouteLoader`** loads `Resources/Routes/<id>.json` (`LoadById`) and builds the
  `Route` (`BuildRoute`); `route.Sample(s)` returns the web's numbers (checked by `RouteDataTests`).
- **Touch controls** map to the same throttle/brake/horn/reverser inputs. The
  simulation doesn't know whether input comes from touch or keyboard.
- **Quality tiers** (Low/Medium/High) are URP render pipeline assets. Auto-
  detected from the GPU, with dynamic resolution as a fallback.
- **Audio** uses `AudioSource.PlayScheduled` for sample-accurate rail joints.

### 3.3 Key differences from web

| Aspect | Web (Three.js/React) | Mobile (Unity 6/URP) |
| :-- | :-- | :-- |
| Rendering | WebGL2, log depth buffer | URP, reversed-Z, Vulkan/GLES3 |
| Materials | MeshStandardMaterial (PBR) | URP Lit (High), SimpleLit (Low) |
| Textures | PNG/WebP (uncompressed on GPU) | ASTC (compressed on GPU, 4-8x less) |
| Instancing | InstancedMesh + ChunkedInstances | GPU Instancing + SRP Batcher |
| Physics loop | requestAnimationFrame + fixed step | FixedUpdate (1/60 s) |
| UI | React DOM + CSS | UI Toolkit + USS, touch-first |
| Audio | Web Audio API graph | Unity AudioSource + Mixer |
| State | Plain JS object (`game`) | Plain C# object (`GameState`) |
| Persistence | localStorage | Android SharedPreferences / iOS NSUserDefaults |
| Main mode | 6 classic routes | Bharat Network (pick From -> To) |

---

## 4. File map

| Path | What lives there |
| --- | --- |
| `Assets/_Game/Scenes/` | Boot (splash/title), Driving (the 3D scene), NetworkMap (the India map) |
| `Assets/_Game/Scripts/Simulation/` | C# ports of `web/simulation/*.js` — pure, no Unity imports except `Mathf` |
| `Assets/_Game/Scripts/Core/` | GameState, SimulationDriver, RouteLoader, ConfigLoader, QualityTier, ThermalManager, RouteSpace (route → Unity coordinates) |
| `Assets/_Game/Scripts/Network/` | IndiaNetwork (the exported graph: hubs, corridors, legs, map), TripPlanner (port of web `planner.js`), NetworkTripManager (port of web `trip.js`), NetworkSaveData |
| `Assets/_Game/Scripts/Audio/` | AudioEngine, RailAcoustics (axle scheduling), AudioManifest |
| `Assets/_Game/Scripts/World/` | TerrainGenerator, SceneryBuilder, TrackBuilder, StationBuilder, RoadBuilder, LinesideModels, LinesideBoards, NeutralSection, CrowdPlan, CrowdRenderer, PersonMesh |
| `Assets/_Game/Scripts/Train/` | TrainController + RakeLayout, VehicleModels/VehicleVisual/RunningGear, CoachBodies/CoachLiveries/CoachTextures/LiveryArt, OtherTrains, BoardingView, CabInterior/CabDisplays, CoachInterior, VehicleContract |
| `Assets/_Game/Scripts/Cameras/` | CameraRig (cab, coach, door, last coach, orbit, trackside, chase, drone; web `CameraRig.jsx` numbers, placed from the vehicle transforms; `PinView` for the self-test) |
| `Assets/_Game/Scripts/UI/` | All UI controllers — see §6; `DrivingHUD.cs` + `Hud/` = the touch driving HUD |
| `Assets/_Game/Data/Resources/Routes/` | Route JSON `net-*.json` from `shared/routes/` (`Resources.Load("Routes/<id>")`) |
| `Assets/_Game/Data/Config/` | Config JSON from `shared/config/` |
| `Assets/_Game/Data/Network/` | Network graph JSON from `shared/network/` |
| `Assets/Resources/Models/` | Converted web GLBs (locos, coaches, wagons, station) + their LICENSE files |
| `Assets/_Game/Audio/` | Imported clips (rail, horns, ambience) |
| `Assets/_Game/Materials/` | URP materials, livery shaders, terrain shader |
| `Assets/_Game/Prefabs/` | Locomotives, coaches, environment, stations |
| `Assets/_Game/Shaders/` | CoachLivery, Crowd (GPU-animated), Terrain |
| `Assets/_Game/UI/` | UXML layouts, USS stylesheets, UI assets (icons, fonts) |
| `Packages/manifest.json` | glTFast (`com.unity.cloud.gltfast`) |
| `Assets/Tests/EditMode/` | Golden tests, unit tests |
| `Assets/Tests/PlayMode/` | Integration tests |
| `Assets/Editor/` | GlbImportSettings, RouteDataValidator, BuildTools |

---

## 5. The simulation port

Every `simulation/*.js` module from the web game is ported to C#, one file at a
time. The golden test system ensures they produce identical results.

| JS source | C# target | Golden data (`web/scripts/golden/…` → `TestData/…`) |
| :-- | :-- | :-- |
| `vans.js`, `LOCOMOTIVES[].lamps` | `VanModels.cs`, `RakeLayout.cs`, `RunningGear.cs`, `VehicleVisual.cs` | `vans.mjs`, `rake.mjs` → `vans`, `rake` (`VanTests`, `RakeGoldenTests`) |
| `trainSimulation.js`, `kavach.js`, `vcd.js`, driver `protection()` | `TrainSimulation.cs`, `Kavach.cs` (+ `Protection`), `Vcd.cs` | `protection.mjs` → `physics-run-cases`, `kavach-run-cases`, `vcd-run-cases` |
| `signalling.js`, `journeyManager.js`, `incidents.js` | `Signalling.cs`, `JourneyManager.cs`, `Incidents.cs` | `signalling-journey.mjs` → `signalling-journey` |
| `aiTraffic.js`, `roadTraffic.js`, `runStats.js`, `hornCodes.js`, `weatherTimeline.js` | same names `.cs` | `traffic-stats.mjs` → `traffic-stats` |
| `routeMath.js` + `buildRoute` | `RouteMath.cs`, `Core/RouteLoader.cs` | `export-shared.mjs` → `route-cases` |
| `reception.js`, `neutralSection.js`, extra lines, `mainSpan`, rake length | `Reception.cs`, `World/NeutralSection.cs`, `TrackLayout.cs`, `AiTraffic.cs`, `ConfigLoader.cs` | `multi-track.mjs` → `multi-track`; `rake.mjs` → `rake` |
| `boarding.js` | `Boarding.cs` | `boarding.mjs` → `boarding` |
| `Crowds.jsx` placement | `World/CrowdPlan.cs` | `crowd.mjs` → `crowd` |
| `SimulationDriver.jsx` step + `gameStore.js` `resetJourney` | `RunLoop.cs` (driven by `Core/SimulationDriver.cs`) | `recorded-run.mjs` → `recorded-runs` (spec: `docs/RECORDED_RUN_SPEC.md`) |

**Porting rules:**
- Keep the same function signatures (adapted to C# conventions).
- Simulation state is `double` (as JS numbers are): float drifts over a 20-minute run and moves threshold
  events (VCD 60 s, Kavach stages) by a step. Float properties stay for rendering/HUD callers.
- No Unity-specific imports in simulation files except `Mathf`.
- Every public method gets a `[Test]` with golden test data. `JsonUtility` may parse a 17-digit double 1 ulp
  off, so "bit-identical" checks allow ~1e-15 relative.
- If in doubt, the JS version is correct.

---

## 6. Mobile UI design system

### 6.1 Design principles

The UI is designed for the **Indian mobile gamer** on a 5.5–6.7" phone, often
on a budget device with a notch or punch-hole. Every screen follows these rules:

1. **Thumb-zone first.** Primary actions in the bottom 40% of the screen (the
   natural thumb arc). Secondary actions in the middle. Display-only info at top.
2. **One-handed play.** The driving HUD works with the right thumb only (or left,
   configurable). No action requires two hands simultaneously.
3. **Large touch targets.** Minimum 48dp, recommended 56dp. No tiny buttons.
4. **Minimal text, maximum clarity.** Use icons with labels. Hindi and English
   from day one.
5. **Dark theme default.** Saves battery on AMOLED (most Indian phones). Light
   theme available.
6. **Respect the notch.** Safe area insets on all screens.
7. **60 FPS UI.** No layout recalculation during gameplay. The HUD updates via
   a snapshot, like the web game's `publish()`.
8. **Swipe navigation.** Swipe between screens, swipe to dismiss panels. No
   deep navigation stacks.

### 6.2 Screen inventory

#### Home / Title Screen
```
+------------------------------------------+
|  [logo]  BHARAT RAIL SIMULATOR           |
|                                          |
|  +------------------------------------+  |
|  |     [schematic India map]          |  |
|  |     glowing network lines          |  |
|  |     tap a city to select From      |  |
|  +------------------------------------+  |
|                                          |
|  [From: ___________] [To: ___________]   |
|                                          |
|  +------------------+ +---------------+  |
|  |  PLAN TRIP       | | QUICK PLAY    |  |
|  |  (Bharat Network)| | (single leg)  |  |
|  +------------------+ +---------------+  |
|                                          |
|  [Driver School] [Records] [Settings]    |
+------------------------------------------+
```

- The **schematic India map** is the centrepiece — glowing rail lines on dark,
  cities as bright nodes. Tap a city to set From, tap another for To.
- **Quick Play**: pick a corridor leg for a single 15–20 min drive (replaces
  the web game's route list).
- Bottom bar: Driver School, Records, Settings — always reachable.

#### Trip Planner (after From + To)
```
+------------------------------------------+
|  NDLS -> MAS  (Grand Trunk)              |
|  10 legs - ~3 hours - save & resume      |
|                                          |
|  Leg 1  NDLS -> AGC   160 corridor  15m  |
|  Leg 2  AGC -> JHS    Chambal       18m  |
|  Leg 3  JHS -> BPL    Bundelkhand   16m  |
|  ...                                     |
|                                          |
|  [ HIGHLIGHTS (3 best legs) ]            |
|  [ DRIVE ALL ]                           |
|  [ RIDE AS PASSENGER ]                   |
|                                          |
|  Loco: WAP-7  |  Rake: LHB Rajdhani     |
|  Difficulty: Pilot  |  Time: 06:30       |
+------------------------------------------+
```

- **Highlights mode**: drive only the 3 most scenic legs, ride the rest.
- Loco/rake/difficulty pickers are horizontal scrollers with 3D previews.
- Each leg shows terrain icon, distance, estimated time, signature moment.

#### Driving HUD (landscape)
```
+----------------------------------------------------------+
| 🟢G  120 km/h   NDLS->AGC  Leg 1/10        14:32  [cam] |
|                                                          |
|                    [3D viewport]                          |
|                                                          |
|                                                          |
|  [map]                                        [TE]  [A9] |
|  [hint]              [HORN]                   [==]  [==] |
|  [sig]                                        [==]  [==] |
|  [BP 5.0]            [VCD]     [REV] [EMG]    [==]  [==] |
+----------------------------------------------------------+
```

**Driving controls layout:**
- **Right thumb zone**: TE slider (up = more power) and A9 brake slider
  (down = more brake). Vertical sliders, 120dp wide, bottom-right.
- **Left thumb zone**: Mini route map, next signal, BP gauge, speed hint.
- **Centre bottom**: Large horn button (hold for long), VCD acknowledge.
- **Top bar**: Signal aspect, speed, route progress, clock, camera switch.
- **Reverser + Emergency**: small buttons near the sliders, confirmable.

**Trainee mode**: single combined power/brake slider (like Trainz Mobile).
**Pilot/Realistic**: separate TE and A9 sliders.

#### Leg Interlude (between legs)
```
+------------------------------------------+
|  Leg 1 complete!                         |
|                                          |
|  [animated map showing progress]         |
|  NDLS ====*==== AGC -------- JHS ...     |
|                                          |
|  Score: 92/100                           |
|  On time: +0:42                          |
|  Energy: 234 kWh                         |
|                                          |
|  [ NEXT LEG: Agra -> Jhansi ]            |
|  [ SKIP (ride as passenger)  ]           |
|  [ SAVE & QUIT ]                         |
+------------------------------------------+
```

- The map animates the train moving to the next hub.
- Time of day advances: "Night falls around Itarsi."
- Save & quit stores progress for later.

#### Camera Picker (overlay)
```
+------------------------------------------+
|  [tap to dismiss]                        |
|                                          |
|  TRAIN        CINEMATIC      DRONE       |
|  [cab]        [chase]        [fly]       |
|  [coach]      [helicopter]   [hover]     |
|  [door]       [telephoto]    [follow]    |
|  [last]       [low flyby]               |
|  [orbit]      [bridge]                   |
|  [trackside]  [tunnel]                   |
|               [director]                 |
+------------------------------------------+
```

#### Settings
```
+------------------------------------------+
|  SETTINGS                                |
|                                          |
|  Difficulty     [Trainee|Pilot|Realistic]|
|  Kavach         [Auto|On|Off]            |
|  Quality        [Auto|Low|Medium|High]   |
|  FPS Target     [60|30]                  |
|  Scenery        [Rich|Classic]           |
|  Language       [English|Hindi]          |
|  Controls       [Right|Left hand]        |
|  Horn           [Kerala|Rajasthan]       |
|  Incidents      [Off|Occasional|Always]  |
|  Announcements  [On|Off]                 |
|  Haptics        [On|Off]                 |
|  Dark Mode      [On|Off]                 |
+------------------------------------------+
```

### 6.3 Touch gestures

| Gesture | Where | Action |
| :-- | :-- | :-- |
| Drag up/down on TE slider | Driving | Throttle control |
| Drag up/down on A9 slider | Driving | Brake control |
| Tap + hold horn button | Driving | Horn (release = stop) |
| Tap VCD button | Driving | Acknowledge vigilance |
| Double-tap brake slider | Driving | Emergency brake |
| Swipe left/right on viewport | Driving | Cycle cameras |
| Pinch on viewport | Driving | Zoom (orbit/trackside) |
| Two-finger drag on viewport | Driving | Pan camera |
| Tap top-right camera icon | Driving | Open camera picker |
| Swipe down from top | Driving | Show full HUD info |
| Tap on map minimap | Home | Select city |
| Swipe between legs | Trip planner | Browse legs |
| Long-press a leg | Trip planner | See leg details |

### 6.4 Haptic feedback

| Event | Pattern | Intensity |
| :-- | :-- | :-- |
| Rail joint (per axle) | Single tick | Light |
| Turnout / points | Double tick | Medium |
| Horn press | Single bump | Medium |
| Wheel slip | Rapid vibration | Strong |
| Emergency brake | Long rumble | Strong |
| Station stop (within zone) | Success pattern | Medium |
| Overspeed warning | Pulsing | Medium |
| SPAD (signal passed at danger) | Strong burst | Strong |
| Kavach brake intervention | Continuous rumble | Strong |

---

## 7. Bharat Network on mobile

The mobile app's main mode. The web game's classic routes are not ported as
separate items — the same corridors appear as network legs.

### 7.1 Network data

Stored in `Data/Network/india-network.json` (from `shared/network/`):

```json
{
  "hubs": [
    { "code": "NDLS", "name": "New Delhi", "lat": 28.64, "lng": 77.22,
      "zone": "NR", "class": "NSG1", "style": "delhi-sandstone" }
  ],
  "corridors": [
    { "from": "NDLS", "to": "AGC", "distance_km": 195,
      "game_km": 20, "terrain": "yamuna-plains",
      "speed_limit": 160, "line": "double", "electrified": true,
      "stations": ["NDLS", "GZB", "ALJN", "MTJ", "AGC"],
      "signature": "160 km/h corridor",
      "biome": "north-plains" }
  ],
  "trips": {
    "NDLS-MAS": {
      "name": "Grand Trunk",
      "service": "12622 Tamil Nadu Express",
      "legs": ["NDLS-AGC", "AGC-JHS", "JHS-BPL", ...],
      "highlights": [0, 4, 9]
    }
  }
}
```

### 7.2 Quick Play

For players who want a single 15-min drive without committing to a trip:
- Shows a grid of corridor cards (sorted by popularity/signature).
- Each card: terrain image, corridor name, distance, estimated time.
- Tap -> pick loco/rake/difficulty -> drive.

### 7.3 Save & Resume

```json
{
  "tripId": "NDLS-MAS",
  "currentLeg": 3,
  "legsCompleted": [0, 1, 2],
  "scores": [92, 88, 95],
  "gameClock": "21:45",
  "locoId": "wap7",
  "rakeId": "lhb-rajdhani",
  "difficulty": "pilot",
  "timestamp": "2026-12-04T14:30:00Z"
}
```

Stored in Android SharedPreferences (encrypted) / iOS Keychain.
Export/import as a shareable code (base64 of the JSON).

---

## 8. Performance targets

### 8.1 Per-tier budgets

| Budget | Low (budget Mali) | Medium (mid-range) | High (flagship) |
| :-- | :-: | :-: | :-: |
| Draw calls | <80 | <150 | <250 |
| Triangles/frame | <300k | <800k | <2M |
| Texture memory | <128 MB | <256 MB | <512 MB |
| Audio memory | <40 MB | <60 MB | <80 MB |
| FPS target | 60 (30 floor) | 60 | 60 |
| Resolution | 720p, DPR 0.7 | 1080p, DPR 0.85 | Native |
| Shadows | Off | Train only | PCF |
| View distance | 800 m | 1.2 km | 1.5 km |
| Scenery density | 0.3x | 0.6x | 1.0x |

### 8.2 What Unity gives us over the browser

- **ASTC textures**: 4-8x less GPU memory
- **SRP Batcher**: fewer draw calls per material
- **IL2CPP**: no GC pauses from JS, AOT compiled
- **Burst**: SIMD math for physics hot loops
- **Vulkan**: lower driver overhead
- **Adaptive Performance**: Samsung thermal API
- **Reversed-Z by default**: early-Z works (no log depth buffer cost)
- **Addressables**: stream assets, smaller APK

### 8.3 APK size targets

| Component | Target |
| :-- | :-- |
| Base APK (code + essential UI) | <50 MB |
| Initial asset pack (1 corridor) | <30 MB |
| Full asset pack (all corridors) | <150 MB |
| Total (Play Asset Delivery) | <200 MB |

---

## 9. Development phases

| Phase | Work | Duration |
| :-- | :-- | :-- |
| **M0** | Unity project setup, import WAP-7 + 8 LHB, port `stepTrain`, one test track, touch throttle. **Measure on a budget Mali phone.** | 2 weeks |
| **M1** | Core sim in C# with golden tests (all simulation modules) | 3-4 weeks |
| **M2** | Network data (N0) + trip planner (N1) + leg generator (N3) in C# | 3-4 weeks |
| **M3** | First network trip: NDLS -> AGC end to end, terrain, stations, signals, audio | 4-6 weeks |
| **M4** | Touch controls + mobile UI (all screens in §6) | 3-4 weeks |
| **M5** | Quality tiers + thermal management + dynamic resolution | 2 weeks |
| **M6** | Remaining corridors, all locos/liveries, driver school, run cards | 4-6 weeks |
| **M7** | Play Store: AAB, privacy policy, screenshots, internal testing | 1-2 weeks |
| **M8** | Full NDLS -> MAS trip (10 legs), highlights mode, save/resume | 3-4 weeks |
| **M9** | Remaining network corridors, regional biomes, station variety | ongoing |
| **M10** | iOS (needs Apple Developer $99/year) | 3-4 weeks |

---

## 10. Keeping in sync with the web game

When the web game changes:
1. `./scripts/sync-shared.sh` (from `mobile/`: runs `web/scripts/export-shared.mjs`, copies `shared/` into
   `Assets/_Game/Data/` and the golden tests into `Assets/Tests/EditMode/TestData/`). If `web/src` has uncommitted
   work, export from a clean copy: `git archive <commit> web` into a temp folder, add the current `web/scripts`,
   `node_modules` and a `mobile` link beside it, then `WEB_DIR=<temp>/web ./scripts/sync-shared.sh`
2. Run the EditMode tests — all must pass
4. If a golden test fails, update the C# sim to match

When adding a new corridor to the network:
1. Add it in the web game's network data first
2. Export -> JSON appears in `shared/network/`
3. The mobile app's `IndiaNetwork` picks it up

**Rule:** a change to physics, rules or route data is made in the web repo
first, then the golden tests are regenerated, then mobile is updated. Never
the other way.

---

## 11. What NOT to do

- Don't duplicate route data, physics constants or rules in C#. Load from JSON.
- Don't use `Update()` for physics. Use `FixedUpdate` at 1/60 s.
- Don't scatter state across MonoBehaviours. Mutate `GameState`, let the HUD
  subscribe.
- Don't add analytics, ads, tracking or telemetry.
- Don't use paid Unity packages or assets.
- Don't port the web game's 6 classic routes as separate items. Use the network.
- Don't design desktop-first UI and add touch later. Design touch-first.
- Don't hardcode screen sizes. Use safe areas and flexible layouts.
- Don't block the main thread during leg transitions. Use async loading.
