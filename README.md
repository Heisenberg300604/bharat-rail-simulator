<div align="center">

# Bharat Rail Simulator

**भारत रेल सिम्युलेटर**

Drive Indian Railways trains with real braking physics, live signals and Kavach.
Free, in your browser or as a desktop app.

[![Tests & Build](https://github.com/Heisenberg300604/bharat-rail-simulator/actions/workflows/test.yml/badge.svg)](https://github.com/Heisenberg300604/bharat-rail-simulator/actions/workflows/test.yml)
[![Latest release](https://img.shields.io/github/v/release/Heisenberg300604/bharat-rail-simulator?label=desktop)](https://github.com/Heisenberg300604/bharat-rail-simulator/releases/latest)

[**Play in the browser**](https://bharat-rail-simulator.app) · [**Download for desktop**](https://github.com/Heisenberg300604/bharat-rail-simulator/releases/latest) · [Architecture](#architecture) · [Contributing](#contributing)

<img src="web/public/og-image.jpg" alt="View from the loco pilot's cab, with the Kavach display and brake gauges" width="820">

</div>

## Contents

- [What it is](#what-it-is)
- [Play](#play)
- [Repository layout](#repository-layout)
- [Quick start for developers](#quick-start-for-developers)
- [Architecture](#architecture)
- [Common tasks](#common-tasks)
- [Testing and releases](#testing-and-releases)
- [Contributing](#contributing)
- [Guide for AI agents](#guide-for-ai-agents)
- [Documentation](#documentation)
- [Licence and credits](#licence-and-credits)

## What it is

A train-driving simulator about doing the loco pilot's job: release the brakes, obey the signals, respect the speed limits, and stop at the right spot on the platform.

- **Trains:** WAP-7, WAG-9, WAP-4 and WCAM-1 electrics, the WDM-3D diesel and an 8-car Vande Bharat, with LHB and ICF coaches or freight wagons. Train length is adjustable, except on the Vande Bharat.
- **Routes:** six short routes inspired by famous lines (Delhi mainline, Bhor Ghat, Konkan, Pamban Bridge, Gatimaan corridor, Bengal suburban).
- **Bharat Network:** plan a trip between 49 stations and drive it leg by leg over 52 generated legs.
- **Railway rules:** multi-aspect signals, Kavach train protection, the vigilance device, caution orders and the guard's right-away.
- **A living line:** other trains, road traffic, level crossings, crowds, boarding passengers, weather and day/night.
- **Three difficulty levels** and a driver school for beginners.

> Routes are condensed and fictional. They are inspired by real lines and are not geographic recreations.

## Play

| Platform | Status | How |
| --- | --- | --- |
| Web | Live | [bharat-rail-simulator.app](https://bharat-rail-simulator.app) |
| Windows, macOS, Linux | Released | [Latest release](https://github.com/Heisenberg300604/bharat-rail-simulator/releases/latest) |
| Android | In development | No public release yet |

The macOS app is not notarised by Apple, so macOS may warn you the first time you open it.

**Your first run:** hold `X` to release the brake, wait for the brake pipe to reach 5.0, then hold `W` for power. Start braking early: a full-service stop from 110 km/h takes about 1 km.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `W` / `S` | More / less power, then regenerative brake | `H` | Horn |
| `Space` / `X` | Apply / release the train brake | `V` | Acknowledge vigilance |
| `E` | Emergency brake | `B` | Sand |
| `F` | Reverser | `L` / `K` | Headlight / cab light |
| `C`, `1`–`9`, `Tab` | Cameras | `P` | Photo mode |
| `Esc` | Pause and settings | `R` | Restart |

## Repository layout

One repository holds three apps. **The web game is the source of truth**: features are built there first, then ported.

```text
bharat-rail-simulator/
├── web/          Browser game (React + Three.js). Features start here.
├── desktop/      Desktop app (Tauri). Its own copy of the game code, plus background world loading.
├── mobile/       Android app (Unity 6, C#). A native port, tested against the web game's results.
├── shared/       Generated data: routes, network, config and expected test results. Never edit by hand.
├── scripts/      web-sync.mjs shows which web changes each app still needs.
└── .github/      Tests on every push and pull request; desktop release on a version tag.
```

| App | Stack | Guide |
| --- | --- | --- |
| `web/` | JavaScript, React 19, Vite 8, Three.js, React Three Fiber 9 | [web/CLAUDE.md](web/CLAUDE.md) |
| `desktop/` | The same, plus Tauri 2 (Rust) | [desktop/CLAUDE.md](desktop/CLAUDE.md) |
| `mobile/` | Unity 6000.7.0f1, C#, URP | [mobile/CLAUDE.md](mobile/CLAUDE.md) |

The root files `MVP_SPEC.md`, `WEB_AUDIT.md`, `CDN_AUDIT.MD` and `pp.md` are historical notes. `MVP_SPEC.md` describes an abandoned Unreal Engine version.

## Quick start for developers

You need [Node.js 22](https://nodejs.org), the version CI uses.

**Web:** the best place to start.

```bash
cd web
npm install
npm run dev      # http://localhost:5173
npm test
npm run build
```

**Desktop:** the game code runs in a browser without Rust. The native app also needs Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```bash
cd desktop
npm install
npm run dev          # game only, in a browser
npm run tauri:dev    # full desktop app
npm test
```

**Mobile:** open `mobile/` in Unity 6000.7.0f1 with Android Build Support. Setup is in [mobile/README.md](mobile/README.md); current status and build commands are in [mobile/CLAUDE.md](mobile/CLAUDE.md).

## Architecture

This section describes the web game. Desktop has the same structure under `desktop/src/`, and mobile mirrors the simulation in C#.

### The big picture

```mermaid
flowchart LR
    Input["Keyboard and UI"] --> Game
    Routes["Route data<br/>routes/ and network/"] --> Driver
    Config["gameConfig.js<br/>trains, physics, quality"] --> Driver
    Driver["SimulationDriver.jsx<br/>runs first every frame"] <--> Sim["simulation/<br/>pure rules and physics"]
    Driver <--> Game["game object<br/>gameStore.js"]
    Game --> Scene["3D scene<br/>components/ and world/"]
    Driver --> Audio["audio/"]
    Game -- "snapshot, about 10 per second" --> UI["React UI<br/>ui/"]
```

### Five ideas that explain the code

1. **A position is one number.** `s` is metres along the route, and `lat` is metres to the side of the track. `route.sample(s)` turns `s` into a 3D position. Trains, signals, stations and trees are all placed this way.
2. **One plain object holds the live state.** `game` in `state/gameStore.js` is changed directly by the frame loop. It is not React state.
3. **React does not render every frame.** The 3D scene reads `game` directly. The UI gets a snapshot about 10 times a second through `publish()`.
4. **Physics runs in fixed steps of 1/60 s**, whatever the frame rate, and drawing smooths between steps. A slow PC gets the same physics as a fast one.
5. **Rules are separate from drawing.** Files in `simulation/` never import React or Three.js, so they can be tested with plain Node.js.

### What happens each frame

`SimulationDriver.jsx` is the heartbeat of the game:

1. Step the physics, signals, Kavach and journey rules, in fixed 1/60 s steps.
2. Work out the smoothed position used for drawing.
3. Update the sound.
4. Send a snapshot to the UI, about 10 times a second.

The 3D components then read the new state and draw it.

### Where to find things

Paths are inside `web/src/`.

| Path | What it does |
| --- | --- |
| `app/App.jsx` | Switches between screens: title, playing, paused, completed |
| `game/SimulationDriver.jsx` | The frame loop |
| `game/GameCanvas.jsx` | Creates the 3D scene and applies graphics quality |
| `game/config/gameConfig.js` | Locomotives, coaches, physics numbers, difficulty, quality presets |
| `game/simulation/` | Train physics, signals, Kavach, journey, traffic, boarding, weather |
| `game/routes/` | The six routes as plain data, plus the route builder and validator |
| `game/network/` | Bharat Network: station data, trip planner, generated legs |
| `game/state/` | Live state, settings, saved records, quality detection |
| `game/world/` | Terrain, track layout, scenery, station geometry, model loading |
| `game/components/` | What you see: train, track, stations, environment, people, cameras |
| `game/audio/` | Rail joints, rolling sound, horns, ambience, announcements |
| `ui/` | Menus, HUD, settings and network map |

### How performance is kept in check

- Repeated objects such as sleepers and masts are drawn together (instancing).
- Distant objects use simpler shapes or are not drawn.
- The game picks a graphics preset from the GPU, then lowers resolution or quality if the frame rate drops.
- Desktop generates the world in a background worker and loads it around the camera.

### How the three apps stay in step

```mermaid
flowchart LR
    Web["web/<br/>source of truth"] -- "ported by hand, tracked by web-sync.mjs" --> Desktop["desktop/"]
    Web -- "export-shared.mjs" --> Shared["shared/<br/>data and expected results"]
    Shared -- "mobile/scripts/sync-shared.sh" --> Mobile["mobile/"]
```

Mobile's **golden tests** replay results recorded from the web game and check that the C# code gives the same answers. If one fails, the port is wrong, not the web game.

```bash
node scripts/web-sync.mjs    # list the web commits each app still needs
```

## Common tasks

Paths are inside `web/` unless they say otherwise.

| I want to… | Start here |
| --- | --- |
| Add a route | Copy a file in `src/game/routes/`, register it in `routes/index.js`, then run `npm test` to validate it |
| Add a locomotive | `LOCOMOTIVES` in `src/game/config/gameConfig.js`, with its model in `public/assets/models/locomotive/` |
| Add a coach or train set | `COACH_TYPES` and `CONSISTS` in `gameConfig.js` |
| Change physics or braking | `src/game/simulation/trainSimulation.js`; read [SIMULATION.md](web/docs/SIMULATION.md) first |
| Change signals or Kavach | `signalling.js` or `kavach.js` in `src/game/simulation/`; read [DRIVING_RULES.md](web/docs/DRIVING_RULES.md) first |
| Add a rail sound | Follow the naming rules in `public/assets/audio/rail/` and register it in `sounds.json` |
| Change Bharat Network facts | Edit `docs/network-data/` with a source, then run `node scripts/build-network.mjs` |
| Change a menu or the HUD | `src/ui/` |
| Update mobile's data | From `mobile/`, run `./scripts/sync-shared.sh` |

**Debugging:** in development builds, the browser console has a `__BRS__` helper. For example, `__BRS__.teleport(3000, 40)` jumps to 3 km at 40 km/h, and `__BRS__.stats()` shows draw calls and triangles.

## Testing and releases

| Check | Command |
| --- | --- |
| Web | `npm test` and `npm run build` in `web/` |
| Desktop | `npm test` and `npm run build` in `desktop/` |
| Desktop Rust code | `cargo check` and `cargo test` in `desktop/src-tauri/` |
| Mobile | Unity EditMode tests (command in [mobile/CLAUDE.md](mobile/CLAUDE.md)) |

GitHub Actions runs the web and desktop tests and builds, plus `cargo check`, on pushes to `main` and on pull requests that touch those folders. Mobile tests are run locally.

- **Web** deploys when `main` is pushed.
- **Desktop** is released by a version tag. Set the same version in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`, then push a tag such as `v0.3.0`. The installers are **published immediately**, not saved as a draft.

## Contributing

Bug reports, fixes and railway knowledge are all welcome.

1. For anything bigger than a small fix, [open an issue](https://github.com/Heisenberg300604/bharat-rail-simulator/issues) first so we can agree on the approach.
2. Fork the repository and make your change on a branch.
3. Build gameplay features in `web/` first.
4. Run the tests and build for each app you changed.
5. Open a pull request that says what changed and how you tested it. Add a screenshot for visual changes.

**Project rules**

- Use JavaScript, not TypeScript, in `web/` and `desktop/`.
- Keep `simulation/` free of React and Three.js, and add tests for new rules.
- Don't break or remove a working feature to add a new one.
- State the performance cost of anything new that is drawn.
- Ask before adding a dependency.
- Give a source for railway facts and rules. Label anything invented as a game assumption.
- Record the source, creator and licence of every new model, sound or image in [ASSET_CREDITS.md](web/docs/ASSET_CREDITS.md).

## Guide for AI agents

1. **Pick the app, then read its `CLAUDE.md` in full** before editing. It holds the detailed file map and the rules that must not be broken.
2. **Start new gameplay in `web/`** unless the task is only about desktop or mobile.
3. **Never edit generated files:** everything in `shared/`, `web/src/game/network/indiaNetwork.js`, and the copied data in `mobile/Assets/_Game/Data/`. Change the source and run the generator.
4. **Change routes only through `selectRoute(id)`.** Route data is live, so never store it in a module-level constant.
5. **Never set React state every frame.** Change `game` and let `publish()` update the UI.
6. **Use `currentSpeedLimit()` for the player's train,** not `SPEED_LIMITS`, which leaves out temporary limits.
7. **Load web and desktop assets through `assetUrl()`.**
8. **Run the tests and build, and report what you did not check.** Update the app's `CLAUDE.md` if you changed something it describes.
9. **Don't commit, push, tag or release unless the owner asks.** Pushing `main` deploys the website, and pushing a version tag releases the desktop app.

## Documentation

| Topic | Document |
| --- | --- |
| Physics and braking | [web/docs/SIMULATION.md](web/docs/SIMULATION.md) |
| Signals, Kavach and driving rules, with sources | [web/docs/DRIVING_RULES.md](web/docs/DRIVING_RULES.md) |
| Bharat Network design and data sources | [NETWORK_PLAN.md](web/docs/NETWORK_PLAN.md), [NETWORK_SOURCES.md](web/docs/NETWORK_SOURCES.md) |
| Feature roadmap | [web/docs/ENHANCEMENTS_PLAN.md](web/docs/ENHANCEMENTS_PLAN.md) |
| Desktop design | [desktop/DESKTOP_OVERHAUL_PLAN.md](desktop/DESKTOP_OVERHAUL_PLAN.md) |
| Mobile releases | [mobile/docs/RELEASE.md](mobile/docs/RELEASE.md) |
| Asset sources and licences | [web/docs/ASSET_CREDITS.md](web/docs/ASSET_CREDITS.md) |

## Licence and credits

**Code:** released under the [MIT License](LICENSE).

**Models, sounds and images** are not covered by the MIT License. They have their own licences, and some have restrictions. Check [ASSET_CREDITS.md](web/docs/ASSET_CREDITS.md) and the licence or credits file beside each asset before reusing anything.

Created by [Nibedan Pati](https://nibedanpati.com), with thanks to everyone who has contributed code, models and recordings.

## Disclaimer

This is an independent hobby project. It is not affiliated with, endorsed by or sponsored by Indian Railways or the Ministry of Railways.
