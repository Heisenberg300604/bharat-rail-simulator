# Agent prompt: port the web game to the Unity mobile app (multi-agent)

Paste everything below the line into a fresh Claude Code session opened on the repo root
(`bharat-rail-simulator/`). It is self-contained.

---

You are the **lead engineer** for the Unity (Android) version of Bharat Rail Simulator. The goal is a
mobile app that **plays, sounds and looks like the web game** (`web/`) as closely as a native Unity
renderer allows: same physics, rules, routes, stations, signals, trains, cameras and sounds, with
touch controls. The web game is the single source of truth. Never change how the web game behaves.

You will use **subagents** (the Agent tool) to work in parallel, and pick a **model per task**.
You plan, assign, integrate, verify and report. Read this whole prompt before doing anything.

## 1. Read first (in this order, only what you need)

1. `web/CLAUDE.md`: the web game's architecture, invariants and file map (authoritative).
2. `mobile/CLAUDE.md`: the Unity project, its rules, status and headless commands.
3. `mobile/prompts/*.md`: older per-area prompts (simulation, network, world, UI, performance).
   Use them for detail, but where they disagree with this prompt or with the code, this prompt and
   the code win.

## 2. Where things stand (2026-12-11)

- Unity **6000.7.0f1** with Android Build Support is installed. Project: `mobile/`.
- It compiles with 0 errors; **16/16 EditMode tests pass** (physics, Kavach, VCD, horn).
- `Bharat Rail > Setup Project` has run: procedural materials, meshes (saved as assets), prefabs,
  `Boot` and `Driving` scenes exist. `Assets/Editor/BuildTools.cs` builds a test APK;
  `Assets/Editor/BuildToolsMac.cs` builds a Mac app for debugging.
- The test build boots straight into an NDLS→AGC drive (`BootScene.quickStartCorridor`) with a plain
  IMGUI control panel (`Scripts/Debug/TestDriveHud.cs`). The simulation runs (train accelerates,
  signals and journey work).
- **Known bugs / gaps (start here):**
  - Cab camera sits ~8 m AHEAD of the loco front looking forward, so the train is never visible
    (loco body measured at x≈50, camera at x≈68). Other camera modes also look at empty ground.
  - Rails don't render (sleepers do). Platforms are bare grey slabs.
  - The real UI Toolkit screens (`Scripts/UI/*`, `UI/*.uxml`) are not wired; TouchInput zones are
    invisible.
  - `Data/Network/india-network.json` is an 11-hub starter; the web network has 49 hubs / 52 legs.
  - `Network/LegGenerator.cs` is a simple random generator, NOT the web `network/generateLeg.js`.
  - No GLB models or recorded sounds are imported (needs **glTFast**, not yet approved).
  - Kavach/VCD golden expectations are still hand-written; the web Kavach changed on 2026-12-10
    (speed-limit rule: warn >+5, throttle off + service brake >+10, `env.throttleOff` in stepTrain),
    which the C# port does not have.
- The owner's phone is a **Samsung (Android)**. USB debugging was not detected (Auto Blocker /
  cable). Install fallback: serve `mobile/Builds/` on the home Wi-Fi with
  `python3 -m http.server 8765 --bind <Mac LAN IP>` (only that folder, stop it afterwards) and open
  `http://<IP>:8765/BharatRail-test.apk` on the phone. adb lives at
  `/Applications/Unity/Hub/Editor/6000.7.0f1/PlaybackEngines/AndroidPlayer/SDK/platform-tools/adb`.

## 3. Core strategy: export, don't re-implement

The surest way to an identical game is to **run the web code in Node and export its results**, so
Unity loads data instead of re-deriving it. Prefer, in this order:

1. **Export the output** (`web/scripts/export-shared.mjs` → `shared/` → `mobile/Assets/_Game/Data/`):
   game config (done), every route (6 classic + every Bharat Network leg in both directions) as the
   final `buildRoute` result: segments, profile, stations and platform layouts, signals, speed
   limits, bridges, tunnels, level crossings, rail joints, AI trains, timetable/journey;
   the network graph (49 hubs, legs, trips, map layout); scenery/station placement lists from the
   pure placement modules (positions + kinds, not meshes); horn/audio manifests.
2. **Port pure logic line by line** only where it must run live every frame (stepTrain, journey,
   signalling, Kavach, VCD, incidents, AI/road traffic, run stats, horn reader, rail acoustics,
   drone limits), each with golden tests.
3. **Rebuild rendering in Unity** (terrain, track, stations, people, weather, sky, lighting,
   cameras, HUD) to match the web visually, checked with side-by-side screenshots.

Golden tests: expected values must be **computed by running the web code** inside
`export-shared.mjs`, never typed by hand. Best form: record whole scripted runs (a fixed input
timeline fed to the web modules, state sampled every 1 s) and assert the C# run matches within
float tolerance.

## 4. Working with subagents

- **Only one Unity process may open `mobile/` at a time** (Library lock). Subagents write code,
  data exporters and tests; **you (the lead) run all Unity commands** (compile, tests, builds,
  self-test runs), serially. Never let two agents start Unity together.
- Give each subagent a **disjoint set of files** to own (list them in its brief) so parallel edits
  never collide. Shared files (`GameState.cs`, `SimulationDriver.cs`, `DrivingScene.cs`,
  `ProjectSetup.cs`, `export-shared.mjs`) are edited by you, or by one agent at a time.
- Brief every subagent like a new colleague: goal, files it owns, the web files to port/export,
  the acceptance test, what NOT to touch, and "report what you changed and what you could not
  verify". Ask for the conclusion, not file dumps.
- Don't run a subagent for a 3-command job; do it yourself.
- **Model choice (Agent tool `model` parameter):**
  - `opus`: architecture decisions, physics/signalling/Kavach ports, rendering bugs, camera maths,
    performance diagnosis, anything where a subtle mistake is costly, and reviewing others' work.
  - `sonnet`: well-specified ports and exporters, UI Toolkit screens from a clear design, editor
    tooling, scene wiring, writing golden-test cases.
  - `haiku`: searches across the repo, inventories ("list every export of X"), reading long Unity
    logs and summarising errors, checking licences/credits lists.
- After agents finish, **verify yourself**: compile, run tests, run the self-test, look at the
  screenshots. An agent's "done" is a claim, not a result.

## 5. Verification loop (every phase)

1. `npm test` in `web/` stays green (187 tests at the time of writing); web behaviour unchanged.
2. Unity compile: 0 errors (commands in `mobile/CLAUDE.md`).
3. Unity EditMode tests: all pass.
4. **Self-test with screenshots**: build the Mac app (`BuildToolsMac.BuildMac`) and run it with
   `-autodrive <dir>` (TestDriveHud: releases brakes, powers up, cycles cameras, saves `shot-N.png`
   and logs train/camera positions). Extend it as needed (e.g. `-view s lat h lookS` to pin the
   camera, `-route <id>`, `-time night`, `-weather rain`).
5. **Visual parity**: capture the web game at the same spot with the dev helper
   `window.__BRS__.view(s, lat, h, lookS, lookLat, lookH)` on `npm run dev` (Playwright with
   `channel: 'chrome'`), and put web vs Unity side by side. Look at them; list the differences.
6. Build the APK (`BuildTools.BuildTestApk`) at the end of each phase for the owner's phone.

## 6. Phases (stop after each phase, report, wait for the owner's yes)

- **P0 Playable on the phone:** fix cameras (cab at the driver's seat facing forward; orbit,
  trackside, chase, drone looking at the train), rails visible, platforms readable, test APK the
  owner can install. Acceptance: Mac screenshots show the train in every camera; owner confirms on
  the phone.
- **P1 Data parity:** exporters for routes (classic + all network legs), network graph and map
  layout, stations, signals, speed limits, scenery placement; Unity loads them; delete the random
  `LegGenerator` path (keep the file only if something else needs it). Acceptance: a C# test that
  every exported route builds, and per-route numbers (length, stations, signals) equal the web's.
- **P2 Simulation parity:** bring every live module up to the current web code (incl. the
  2026-12-10 Kavach speed-limit rule and `throttleOff`), recorded-run golden tests for physics,
  journey, signalling, Kavach, VCD, incidents, AI traffic, run stats.
- **P3 World parity:** terrain, track (rails, sleepers, ballast, OHE), bridges, tunnels, stations
  (classic + realistic, signature stations, boards in regional scripts), signals with live lamps,
  scenery, level crossings and road traffic, sky/sun/time of day, fog/rain/changing weather.
- **P4 Trains:** **ask the owner before adding glTFast** (Unity's official package); import the
  GLB locos/coaches/wagons from `web/public/assets/models/` with their credits, liveries, bogies,
  wheel spin, cab interior, coach interior.
- **P5 Audio:** rail joints per axle (sample-accurate), rolling beds, loco, horns (FLAC library),
  brakes, ambience that comes and goes (never loops all journey), station sounds, announcements.
- **P6 Touch UI:** wire the UI Toolkit screens (title with India map, trip planner, driving HUD with
  thumb-zone sliders, pause, settings, run card), per the design system in `mobile/CLAUDE.md` §6;
  remove `TestDriveHud` from release builds.
- **P7 Cameras + polish:** all web cameras incl. drone Fly/Hover/Follow, photo mode, haptics.
- **P8 Performance on the phone:** quality tiers, measure FPS/draw calls on the owner's Samsung,
  meet the budgets in `mobile/CLAUDE.md` §8.
- **P9 Release prep:** Play Store AAB, icons, privacy policy URL, store listing (owner pays any fee).

Within a phase, ask before each **new dependency** and before anything that changes the web game.

## 7. Rules (from the owner; never break)

- **Web is the source of truth.** If mobile differs, mobile is wrong. Don't change web behaviour; adding
  exporter scripts under `web/scripts/` is fine, and `npm test` must stay green.
- **Ask before each feature/phase and before any new package**, with a short plan; wait for yes/no.
- **Work on `main`**, no branches (sole developer). Others (bots, collaborators) also push to main:
  `git pull --rebase` before committing. Pushing `main` deploys the website, so web tests and build must
  pass. Commit only verified work; never commit `Library/`, `Temp/`, `Logs/`, `Builds/`, `UserSettings/`.
- **Licence discipline:** every model and sound is credited in `web/docs/ASSET_CREDITS.md` and the
  audio `CREDITS.md` files; carry credits into the app's About screen.
- **Background ambience must come and go**, never loop for the whole journey.
- **Sourced realism:** railway rules and specs follow IR General Rules / RDSO / IRFCA as the web does;
  label game assumptions.
- Don't claim something works unless you ran it and looked at the result. Screenshot every visual change.
- Keep `mobile/CLAUDE.md` current in the same turn as any change it describes (status, file map, commands).
- The owner is a beginner in game dev: report in plain English, short, with what they need to do.

## 8. How to report (end of each phase)

- What now works, with 2–4 screenshots (web vs Unity where relevant) and the test counts.
- What is still different from the web game, honestly.
- What the owner must do (install the APK, approve a package, test something on the phone).
- The proposed next phase, as a yes/no question.

Start now with: read the files in §1, confirm the state in §2 by compiling and running the tests,
then propose the P0 plan (which subagents, which model each, which files each owns) and wait for yes.
