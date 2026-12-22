# Port log: JS -> C# module status

Track the porting status of each web simulation module to C#.

| # | JS source | C# target | Status | Golden tests | Notes |
| :-: | :-- | :-- | :-: | :-: | :-- |
| 1 | `simulation/routeMath.js` | `Simulation/RouteMath.cs` | DONE | -- | Vertical profile, route sampling, formation |
| 2 | `simulation/trainSimulation.js` | `Simulation/TrainSimulation.cs` | DONE | 5 | TE curves, Davis, air brake, adhesion |
| 3 | `simulation/journeyManager.js` | `Simulation/JourneyManager.cs` | DONE | -- | Multi-stop, dwell, right-away, scoring |
| 4 | `simulation/signalling.js` | `Simulation/Signalling.cs` | DONE | -- | MACLS aspects, chain, starters, SPAD |
| 5 | `simulation/kavach.js` | `Simulation/Kavach.cs` | DONE | 4 | ATP braking curves, escalation |
| 6 | `simulation/vcd.js` | `Simulation/Vcd.cs` | DONE | 4 | 60s/8s/penalty/160s reset |
| 7 | `simulation/aiTraffic.js` | `Simulation/AiTraffic.cs` | DONE | -- | AI trains, halts, IDM-like braking |
| 8 | `simulation/incidents.js` | `Simulation/Incidents.cs` | DONE | -- | Caution orders, failed signals, ACP, derailment |
| 9 | `simulation/hornCodes.js` | `Simulation/HornCodes.cs` | DONE | 5 | IRFCA horn press patterns |
| 10 | `simulation/runStats.js` | `Simulation/RunStats.cs` | DONE | -- | Energy, regen, comfort, safety |
| 11 | `simulation/roadTraffic.js` | `Simulation/RoadTraffic.cs` | DONE | -- | IDM for road vehicles at level crossings |
| 12 | `simulation/driverSchool.js` | `Simulation/DriverSchool.cs` | DONE | -- | 4 lessons with step checks |
| 13 | `audio/railAcoustics.js` | `Audio/RailAcoustics.cs` | DONE | -- | Axle positions, joints, inverter tone, Doppler |
| 14 | `audio/announcements.js` | `Audio/Announcements.cs` | DONE | -- | Hindi + English text builder (pure) |

**Status key:** `--` not started, `WIP` in progress, `DONE` ported and golden tests pass, `SKIP` not needed on mobile.

---

## Non-simulation modules (rebuilt, not ported line-by-line)

| Web module | Mobile equivalent | Status | Notes |
| :-- | :-- | :-: | :-- |
| `state/gameStore.js` | `Core/GameState.cs` | DONE | Same structure, C# conventions |
| `game/SimulationDriver.jsx` | `Core/SimulationDriver.cs` | DONE | FixedUpdate, same order of ops |
| `game/config/gameConfig.js` | `Core/ConfigLoader.cs` | DONE | Loaded from shared JSON |
| `game/routes/*.js` | `Core/RouteLoader.cs` | DONE | Loaded from shared JSON |
| `audio/audioEngine.js` | `Audio/AudioEngine.cs` | DONE | Unity AudioSource stub |
| `world/terrain.js` | `World/TerrainGenerator.cs` | DONE | Chunked corridor, biome procedural height |
| `world/trackLayout.js` | `World/TrackBuilder.cs` | DONE | Rails, sleepers, ballast, OHE via GPU instancing |
| `components/Stations/Station.jsx` | `World/StationBuilder.cs` | DONE | Platform meshes, name boards, shelters |
| `components/Environment/Signals.jsx` | `World/SignalRenderer.cs` | DONE | Live MACLS lamp colours |
| `world/richScenery.js` | `World/SceneryBuilder.cs` | DONE | Seeded placement, biome weights, GPU instanced |
| `components/Train/Train.jsx` | `Train/TrainController.cs` | DONE | Chord-on-bogies, LOD |
| `components/Cameras/CameraRig.jsx` | `Cameras/CameraRig.cs` | DONE | 7 camera modes |
| `ui/*` | `UI/*` | DONE | DrivingHUD, TitleScreen, LegInterlude, PauseMenu (UI Toolkit) |
| -- | `Core/GameManager.cs` | DONE | Screen flow, scene loading, settings |
| -- | `Core/DrivingScene.cs` | DONE | Wires route/terrain/track/train/camera |
| -- | `Core/TouchInput.cs` | DONE | Thumb-zone sliders, horn, VCD, emergency |
| -- | `Core/HapticFeedback.cs` | DONE | Android VibrationEffect per §6.4 |

---

## Network modules (new, mobile-first)

| Module | C# file | Status | Notes |
| :-- | :-- | :-: | :-- |
| India network graph | `Network/IndiaNetwork.cs` | DONE | Loads from shared JSON, adjacency graph |
| Trip planner | `Network/TripPlanner.cs` | DONE | Dijkstra shortest path, pre-defined trips |
| Leg generator | `Network/LegGenerator.cs` | DONE | Builds route from corridor data + seed |
| Trip manager | `Network/NetworkTripManager.cs` | DONE | Leg transitions, clock, save/resume |
| Save data | `Network/NetworkSaveData.cs` | DONE | PlayerPrefs persistence |

---

## Web catch-up, 2026-12-22 (web `8e42636..1cbb39f`)

| Feature | C# | Golden data | Differences from the web |
| :-- | :-- | :-- | :-- |
| Vande Bharat, WDM-3D, train length, CC0 horn, bird's-eye | `ConfigLoader`, `Train/*`, `UI/RakeStepper`, `CameraRig` | `rake`, `horn-cases` | bird view keeps detailed coaches further out only on High |
| Extra lines + trains, train ahead, `mainSpan` | `TrackLayout`, `TrackBuilder`, `AiTraffic`, `Signalling` | `multi-track`, `traffic-stats` | trackside camera stands beyond an extra line |
| Loop reception, crossover, 30 km/h | `Reception`, `RunLoop`, `DrivingScene` | `multi-track`, `recorded-runs` | -- |
| Ballast, verge, boards, masts, signals, neutral section, machines, gangs, litter, cabins, hoardings, drains, power yards | `BharatRailTrack.shader`, `LinesideModels`, `LinesideBoards`, `NeutralSection`, `SceneryWorld.Lineside` | `scenery`, `multi-track` | no ballast bump map; verge 0 / 20 / 50 % and litter, spill and last tree pass by tier; no plate on a mast moved by a turnout |
| Road users | `RoadTraffic`, `RoadBuilder` | `traffic-stats` | no exported leg has a road, so never seen in the app; crossing gates not moved out beyond extra lines |
| Trees TR1/TR3/TR5 | `SceneryPlants`, `BharatRailScenery.shader` | `scenery` | Low keeps the old trees; palm trunk pieces joined |
| Stations ST1-ST3 | `StationGeometry`, `StationSigns`, `StationBuilder` | `stations` | clutter reduced by tier |
| Crowds + ST2 people | `CrowdPlan`, `CrowdRenderer`, `PersonMesh`, `BharatRailCrowd.shader` | `crowd` | density 0.25 / 0.45 / 0.75, drawn count and distance capped, own light far person, web's 2.6k-triangle near person not used, shadows only on High, lamp light on people 0.16 instead of 0.34 |
| Doors and boarding (B1-B3) | `Boarding`, `BoardingView` | `boarding` | -- |

Fixed on the way: `SceneryBuilder.ToMesh` kept the web's triangle order, so houses, cabins and walls showed only their
inner faces (since P3). Not ported: seated passengers.

## Vans and loco lamps, 2026-12-22 (web `9517697`)

| Feature | C# | Golden data | Differences from the web |
| :-- | :-- | :-- | :-- |
| Which end coach is a van, and its heading | `RakeLayout` | `rake` | -- |
| Far bodies, painted X, lettering | `VanModels`, `CoachBodies`, `CoachTextures` | `vans` (quads, text positions, triangle/area/colour sums) | textures at half size (as the coaches); the lit-window mask is one tint, so the X's night shine is a neutral grey at 0.13, not the web's dim yellow |
| Close-up vans | GLBs + lettering decals; Utkrisht SLR from `van-body-icf.bytes` | `vans` | brick SLR has no close-up model (as on the web) |
| LV disc, tail lamp | `RunningGear` | `vans` | -- |
| Doors: SLRs two passenger doors, generator car none; grey LSLRD leaf | `BoardingView` | `boarding` | -- |
| Headlight, markers, red tails per loco | `VehicleVisual` | `vans` | WAP-5 has none on the web: lamps measured from the model, as before |
| Coach view, door view and their sound skip the vans | `TrainController`, `CameraRig`, `DrivingScene`, `RailAcoustics` | `audio` | -- |

Generated from a clean `git archive` of `9517697`: `web/src` had unfinished edits. Fixed on the way: one-node GLBs lost
their root scale in `VehicleModels.Merge` (the vans came out 1/12 size).
