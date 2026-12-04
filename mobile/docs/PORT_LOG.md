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
