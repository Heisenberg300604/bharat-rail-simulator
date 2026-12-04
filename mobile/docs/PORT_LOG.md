# Port log: JS -> C# module status

Track the porting status of each web simulation module to C#.

| # | JS source | C# target | Status | Golden tests | Notes |
| :-: | :-- | :-- | :-: | :-: | :-- |
| 1 | `simulation/routeMath.js` | `Simulation/RouteMath.cs` | -- | -- | Port first (everything depends on it) |
| 2 | `simulation/trainSimulation.js` | `Simulation/TrainSimulation.cs` | -- | -- | TE curves, Davis, air brake, adhesion |
| 3 | `simulation/journeyManager.js` | `Simulation/JourneyManager.cs` | -- | -- | Multi-stop, dwell, right-away, scoring |
| 4 | `simulation/signalling.js` | `Simulation/Signalling.cs` | -- | -- | MACLS aspects, chain, starters |
| 5 | `simulation/kavach.js` | `Simulation/Kavach.cs` | -- | -- | ATP braking curves |
| 6 | `simulation/vcd.js` | `Simulation/Vcd.cs` | -- | -- | 60s/8s/penalty/160s reset |
| 7 | `simulation/aiTraffic.js` | `Simulation/AiTraffic.cs` | -- | -- | AI trains, halts |
| 8 | `simulation/incidents.js` | `Simulation/Incidents.cs` | -- | -- | Caution orders, failed signals, ACP |
| 9 | `simulation/hornCodes.js` | `Simulation/HornCodes.cs` | -- | -- | IRFCA horn press patterns |
| 10 | `simulation/runStats.js` | `Simulation/RunStats.cs` | -- | -- | Energy, regen, comfort, safety |
| 11 | `simulation/roadTraffic.js` | `Simulation/RoadTraffic.cs` | -- | -- | IDM for road vehicles |
| 12 | `simulation/driverSchool.js` | `Simulation/DriverSchool.cs` | -- | -- | Lessons and step checks |
| 13 | `audio/railAcoustics.js` | `Audio/RailAcoustics.cs` | -- | -- | Axle positions, joint scheduling |
| 14 | `audio/announcements.js` | `Audio/Announcements.cs` | -- | -- | Hindi + English text builder |

**Status key:** `--` not started, `WIP` in progress, `DONE` ported and golden tests pass, `SKIP` not needed on mobile.

---

## Non-simulation modules (rebuilt, not ported line-by-line)

| Web module | Mobile equivalent | Status | Notes |
| :-- | :-- | :-: | :-- |
| `state/gameStore.js` | `Core/GameState.cs` | -- | Same structure, C# conventions |
| `game/SimulationDriver.jsx` | `Core/SimulationDriver.cs` | -- | FixedUpdate, same order of ops |
| `game/config/gameConfig.js` | `Data/Config/*.json` | -- | Loaded from shared JSON |
| `game/routes/*.js` | `Data/Routes/*.json` | -- | Loaded from shared JSON |
| `audio/audioEngine.js` | `Audio/AudioEngine.cs` | -- | Unity AudioSource graph |
| `world/terrain.js` | `World/TerrainGenerator.cs` | -- | Rebuilt for Unity mesh API |
| `world/richScenery.js` | `World/SceneryBuilder.cs` | -- | Same seeds, Unity mesh generation |
| `components/Train/Train.jsx` | `Train/TrainController.cs` | -- | Same chord-on-bogies logic |
| `components/Cameras/CameraRig.jsx` | `Cameras/CameraRig.cs` | -- | Same 7 modes |
| `ui/*` | `UI/*` | -- | Rebuilt for touch (UI Toolkit) |

---

## Network modules (new, mobile-first)

| Module | C# file | Status | Notes |
| :-- | :-- | :-: | :-- |
| India network graph | `Network/IndiaNetwork.cs` | -- | Loads from shared JSON |
| Trip planner | `Network/TripPlanner.cs` | -- | Shortest path, leg list |
| Leg generator | `Network/LegGenerator.cs` | -- | Builds route from corridor data |
| Trip manager | `Network/NetworkTripManager.cs` | -- | Leg transitions, clock, save |
| Save data | `Network/NetworkSaveData.cs` | -- | SharedPreferences/Keychain |
