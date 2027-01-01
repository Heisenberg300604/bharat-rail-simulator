# CLAUDE.md — Bharat Rail Simulator (web)

Read this first and you should not need to explore the repo to start work.
Everything here is current as of 2026-12-08 (refreshed after living world L0–L2). **If you change something this
file describes, update this file in the same turn** — see §9.

---

## 1. What this is

A browser Indian-railways driving sim: drive a WAP-7, WAG-9, WAP-4, WCAM-1 or WDM-3D diesel
(or the 8-car Vande Bharat trainset, white-blue or orange-grey) with LHB/ICF coaches or BOXN/BCNA freight over six condensed, fictional routes inspired by famous lines (Delhi
mainline, Bhor Ghat, Konkan, Pamban Bridge, Gatimaan corridor, Bengal
suburban). Real physics numbers, gradients, multi-stop timetables, per-axle
recorded rail audio, live signalling, Kavach, VCD, wheel slip, a driver school,
run cards and local records, photo mode. 60 FPS on cheap laptops.

Stack: **JavaScript (no TypeScript), React 19, Vite 8, Three.js 0.187,
React Three Fiber 9.** Plus `@vercel/analytics` and `@vercel/speed-insights` (page views, web vitals; loads only in Vercel builds via
`__ON_VERCEL__` in `vite.config.js`). No backend, no paid services. Production (bharat-rail-simulator.app, DNS on Cloudflare) is served by Cloudflare Workers static assets
(`wrangler.jsonc`, builds from `web/` on every push to `main`; its `routes` attach the domain; caching rules in `public/_headers`). Vercel still builds too
and serves the vercel.app address (308 redirect to the domain).

```bash
npm run dev      # http://localhost:5173
npm test         # node --test — 368 tests, all passing; run before claiming done
npm run build    # static dist/  (vite base: './' so it works in a sub-folder)
```

## 2. Hard rules

1. **Work only in `web/`.** The repo root holds `MVP_SPEC.md` / `README.md`
   from an abandoned **Unreal Engine** version. Ignore them completely. The
   spec that governs this project is `web/WEB_MVP_SPEC.MD`.
2. **JavaScript, not TypeScript.** Owner is a beginner in game dev: explain
   plainly, implement in small verifiable steps.
3. **Additive only.** Do not change or remove a working feature, model, sound
   or default to add a new one. New systems go behind a setting that defaults
   to today's behaviour. Exception (owner, 2026-12-25, V6): a **new player** (no saved settings) starts with Routing Varied and
   Traffic Busy; anyone with saved settings keeps today's defaults.
4. **Licence discipline.** Before using any asset, record page URL, creator,
   licence, format and triangle count in `docs/ASSET_CREDITS.md`. Never invent
   a download URL or a licence. No paid assets or services. Procedural
   originals (see `world/models/`) are the always-safe fallback.
5. **Performance is a constraint, not a goal.** Low preset must stay 58+ FPS;
   the whole train is ~15 draw calls, the scene 46–88. State the draw-call
   cost of anything new. Owner, 2026-12-09: **the game must run at 60 FPS on any
   hardware**. Performance switches may therefore change the look on the lower presets
   (distance LODs, cheaper materials, auto quality drop), stated in §5.
6. **Background ambience must come and go**, never loop for the whole journey
   (`ambience: 'occasional'` is the default and the intended feel).
7. Keep simulation logic pure and unit-tested, separate from rendering (§4).
8. Don't claim a feature works unless it was implemented and verified.
9. **Ask before each feature.** When working through `docs/ENHANCEMENTS_PLAN.md`,
   go easiest first, then medium. Before building each item, describe what you
   plan to implement and wait for the owner's yes/no. "No" means skip it and
   propose the next one. Never start the next feature without approval.
10. **Work straight on `main`** — no feature branches (owner, 2026-12-04: sole
   developer). Pushing `main` deploys the live site, so tests and build must pass first.
   **Never commit or push without the owner's explicit permission** (owner, 2026-12-17).
11. **Photos from every angle first** (owner, 2026-12-22). Before building any model, study real photos of the front, rear, both sides, top and
    close-ups (window and door placement, lettering, logos); afterwards compare the model with them view by view and correct it.

## 3. Architecture in ten lines

- The track is a list of straights and arcs plus a vertical profile. **Any
  position in the world is one number: `s`, metres along the route.**
  `route.sample(s)` → x/z/y + heading. Scenery uses route coordinates
  `(s, lat)`; `terrain.groundY(s, lat)` is the exact rendered ground height.
- `game` (in `state/gameStore.js`) is a **plain mutable object** — the single
  source of truth. The frame loop writes it directly.
- `SimulationDriver.jsx` runs first every frame (priority −3): fixed-timestep
  physics → journey rules → smoothed render distance → audio → HUD snapshot.
- Physics advances in **fixed 1/60 s steps** regardless of frame rate; frame
  deltas over 0.1 s are discarded, so the train never teleports. Drawing
  interpolates between the last two steps.
- **React never re-renders per frame.** `publish()` pushes a snapshot ~10×/s
  **only while `screen === 'playing'`**; on every other screen each state change must call
  `publish()` itself (toasts re-publish at expiry). App reads only `screen`; each screen and
  the in-game HUD (`InGameHud`) subscribe to their own fields via `useGameValue(selector)`.
  `snapshot.settings` and the run-card `stats` keep the same object until they really change.
- Each vehicle sits at `s − offset`, its body chorded between its two bogie
  points, so it leans into curves like a real coach.
- Repeated objects (≈11k sleepers, trees, OHE masts, crowds) are **instanced**
  — one draw call per type, chunked and distance-culled.
- Crowds animate entirely in GPU shaders: one draw call per crowd.
- Audio is a hand-built Web Audio graph; every rail joint under all 38
  wheelsets is scheduled sample-accurately.
- Quality is auto-detected from the GPU, then render resolution adapts if FPS
  drops below ~48 (preset `fpsDown`). If FPS stays low at minimum resolution, the preset steps
  down one level (`autoQuality`, see §5).

## 4. File map

Simulation modules are **pure JS — no Three.js, no React imports** — so they
can be unit-tested with `node --test`. Keep it that way.

| Path | What lives there |
| --- | --- |
| `src/app/App.jsx` | Screen switch (loading/title/playing/paused/complete) + `window.__BRS__` dev helper |
| `src/game/GameCanvas.jsx` | The `<Canvas>` and the whole scene graph; quality → GL settings |
| `src/game/SimulationDriver.jsx` | **The heartbeat.** Per-frame order of operations |
| `src/game/assetUrl.js` | `assetUrl(path)`: URL of a file in `public/assets/` with `?v=<content hash>` (hashes made at build by `vite.config.js`); `assetGzUrl(url)`: the gzipped copy of a model (`<file>.glb.gz`, same hash) or null; optional `VITE_ASSET_BASE` to serve assets from another host (upload the `.gz` files there too). **Every model/sound/JSON fetch must use it** (or `audioUrl` in `audioManifest.js`) |
| `src/game/config/gameConfig.js` | Physics, `LOCOMOTIVES`, `CONSISTS`, `COACH_TYPES`, liveries, quality presets; `pairTrain` (a trainset and its own cars always go together; `trainsets.test.js`); `RAKE_LIMITS` / `rakeCount` / `playerConsist` (the player's chosen train length, `rakeLength.test.js`); `vanAt` / `acAt` (vans and AC coaches in a rake, `vans.test.js`); **re-exports the active route's data as live bindings** (`ROUTE`, `STATIONS`, `JOURNEY`, `SPEED_LIMITS`, `SIGNALS`, `BRIDGES`, `TUNNELS`…) |
| `src/game/routes/` | One plain-data file per route (`ndls-gzb`, `bhor-ghat`, `konkan`, `pamban`, `gatimaan`, `howrah-bandel`), `index.js` registry, `buildRoute.js` (defaults, stops, signals, rail joints), `stationLayouts.js` (station presets + regional styles; `terminal3`/`terminal6`/`countryHalt`, `platformSpan`), `extraLines.js` (pure: MT1–MT3 `planExtraLines` for generated legs, own random stream `<id>:mt`; a leg the dice leave empty gets one stretch on its longest free gap (50 of 52 legs have lines; GDR–MAS and BLS–CTC have no gap ≥ 1.5 km between bridges and stations); `extraLineProblems` checks clearances, train fit and level ground, run on every route and leg), `stationRules.js` (pure: RB amenities by NSG category, signage constants, `hubLayoutFor`, `boardNames`, `haltLookFor`), `timetable.js`, `validateRoute.js`, `activeRoute.js` (live bindings + `onRouteChange`), `routes.test.js` |
| `simulation/trainSimulation.js` | `stepTrain` — TE curve, Davis resistance, A9→BP→BC air brake, reverser, stopping-distance estimate |
| `simulation/routeMath.js` | `createRoute`, `sample(s)`, curve radius |
| `simulation/journeyManager.js` | Multi-stop journey: stop zones, hold, dwell + guard's right-away, missed/early stops, punctuality, score, HUD hint |
| `simulation/aiTraffic.js` | AI trains on the down line; optional intermediate halts (`halts`, built from a route's `aiTrains[].haltAt`); `dir` (+1 = towards higher s) for MT2 trains on the extra lines (`game.extraAi` from a route's `extraTraffic`); `mainSpan` (MT3): the part of such a train still on its main line (before/after the fouling point `EXTRA_FOUL_M`), fed to signalling by SimulationDriver |
| `simulation/signalling.js` | Live MACLS aspects (chain, starters held until right-away, held homes, AI occupancy on the down line; MT3 `aheadSpans`: a train ahead on the player's line holds the signal of its block), SPAD + passed events, `nextSignal` |
| `simulation/kavach.js` | Simplified Kavach ATP: permitted speed, braking curve to EoA/PSR, warn/service/full/emergency/trip. Speed limits: warn > +5, throttle off (`throttleOff` → `stepTrain` env) + service brake > +10 until back at the limit (owner's rule 2026-12-10); end of authority keeps the RDSO ladder (`docs/DRIVING_RULES.md` §5) |
| `simulation/weatherTimeline.js` | L2 Changing weather: seeded fog/rain/cloud keyframes per climate (`climateFor` route/biome), `weatherAt`, crew toasts (`weatherNews`), `weatherParams` (live mix → environment numbers), `viewHidden` (+test) |
| `simulation/boarding.js` | L4 Doors and boarding, step B1: `boardingState(journey, cfg, platformsOf)` → door target + alight/board progress at a halt (open after 1.5 s, shut 5 s before the right-away; open at the terminus), `platformSide` (door side from the platform edge next to lat 0). SimulationDriver writes `game.boarding` each physics step. B2 `doorPose(door, x, zSign, open)`: doorway + leaf per door (LHB and ICF open inward: doorway + the leaf's edge at the end-side jamb (owner, 2026-12-17); Vande Bharat plug slide; door data `COACH_DOORS` in gameConfig). Train.jsx `updateBoardingDoors` draws them: 2 instanced boxes (doorways, leaf edges in livery colour); Vande Bharat slides the model's own leaves (`vbLeaves`: vb-mid.glb `Door_*` nodes, one InstancedMesh per node and material; the driving car reuses `Door_RL/RR`); only while open (+2 draw calls, +4 on Vande Bharat). B3 `planWalkers`/`walkerPose` (`WALK`): people step off, stand aside, then others walk in and vanish before the doors shut; `updateBoardingWalkers` draws them as ONE v2 near-person mesh (`WALK_IN_PLACE` pose, mode 13; 36 × preset `crowdDensity`, no shadow; +1 draw call during a halt) (+test) |
| `simulation/dieselEngine.js` | Engine of a diesel loco (`LOCOMOTIVES[id].sound: 'diesel'`): 8 notches, engine speed, load, turbo lag, smoke; `game.diesel` (null on electrics), stepped by SimulationDriver; sound and smoke only, never traction (+test) |
| `simulation/railClock.js` | FB1 railway clock (pure, +test): `runStartClock` (trip clock on a network leg, else `TIME_OF_DAY[key].clock`), `clockAt`, `rebaseStart` (a mid-run lighting change sets the clock to that preset's time), `formatRailClock` (24-hour). `game.railClock` { start, played } made in `resetJourney`, `played` ticks in SimulationDriver while playing (≤ 0.1 s a frame, like physics); snapshot `clock`. Setting `clockDisplay`: `'stopwatch'` (default) \| `'time'` (HUD pill). FB5 day cycle: setting `dayCycle` `'off'` (default, unchanged) \| `'real'` \| `'fast'` (10×); `game.sky` { base, from } (made with the rail clock, moved by a mid-run preset change) → `skyClockAt` → `environment.js` `timeAtClock(sec)` (blends `TIME_OF_DAY` + `TWILIGHT` dawn/dusk along `DAY_KEYS`; at a preset's clock exactly that preset, `world/dayCycle.test.js`), which `computeEnvironment` accepts in place of a key. EnvironmentController refreshes the target every 20 s of play (fast 5 s); snapshot `skyKey` (`skyKeyAt`) re-bakes reflections; anything asking "is it night now?" reads `envState.timeKey`. FB6: `game.skyPlace` (`world/skyPlace.js` `skyPlaceFor(routeId, settings.gameDate)`: route midpoint from Wikidata coordinates, date, NOAA `sunTimes` from `world/sunPosition.js`) makes `timeAtClock`/`skyKeyAt` follow the real sunrise/sunset (`refClockAt`) and the real sun by day (azimuth − `NORTH_OFFSET_DEG`); setting `gameDate` `'today'` (default) \| `winter` \| `spring` \| `summer` \| `monsoonEnd`, shown only with the day cycle on |
| `simulation/runTimetable.js`, `simulation/trainNumber.js` | FB2 (pure, +test): booked clock times from the working timetable (`originDeparture`: first whole minute ≥ 60 s after the start; `bookedRows`; `dwellToBooked`: GR 4.02, with `clockDisplay: 'time'` a passenger train's right-away waits for the booked departure, applied on the `arrived` event in SimulationDriver); train number + name in the IR five-digit format (Wikipedia, citing IRFCA; game numbers, may match a real train). `game.timetable` { identity, rows, actual } in `resetJourney`, times in seconds after the run start (start + rel = clock); actual arrive/depart/missed recorded in SimulationDriver. `ui/TimetableCard.jsx` (J, or click the due time; `game.timetableOpen`, `toggleTimetable`, one panel above the toolbar at a time with the camera picker); the HUD due time and the stops list show booked clock times when the clock is on (`RouteSpine` `dueLabels`) |
| `simulation/trafficGraph.js` | FB3 traffic density (pure, +test): `planTraffic` makes a double-line route's extra down trains once per route (seeded `<id>:traffic`, tagged `level` busy/real, `planned`, `vanish`) → `route.plannedTraffic` (buildRoute; kept OUT of `aiTrains`, so 'light' and the golden data are unchanged); `effectiveLevel` (Low ≤ busy, Ultra Low = light), `trafficForRun` (jitter ±15 %). Setting `traffic`: `'light'` (default) \| `'busy'` \| `'real'` ("Trunk line"). `initAiTrains` in gameStore builds `aiTrainDefs(level)` (route trains first, then the level's planned ones); `game.trafficLevel` (snapshot) is the level `game.aiTrains` was made for, and Train.jsx builds the vehicles for that list (planned ones hidden while waiting/gone; only the 2 AI trains nearest the camera get GLB detail above light). Above light `stepAiTrains` gets `follow` (aiTraffic.js `gapAhead`/`startBlocked`: 150 m behind the train ahead, wait to appear until the start is clear) and gone trains stop occupying signals. A changed level applies from the next run. FB4 platform meets (Busy / Trunk line): `planMeets` adds one `meet` train per halt and one at the destination to `plannedTraffic`; `trafficForRun` keeps about half (others `off`, never drawn). A meet appears standing at the down platform 2.5–6 km ahead of the player, once its platform is clear (`MEET` `appearM` + `leadM`; trains that would start behind it hold back from 6 km, `holdM`), leaves 8–14 s after the player stops there (`dwellAt` from SimulationDriver) or at booked arrival + 3 min; at the destination it pulls out with the player 1 km away. `approachBlocked` / `meetPending` keep its platform clear; standing meets make no pass-by or thump |
| `simulation/haltLoop.js` | FB9 halt loops (pure, +test): `haltLoopSites` (loop behind PF 2 at lat −14.86 at halts with room and level ground), `planHaltLoop`, `haltPathOffset`, `haltLoopLimit`, `haltLoopDiverge`, `haltLoopJoints`, crossing locks `haltCrossings` / `crossingBusy` / `crossingHold` / `stepCrossing` (see §5 FB9); FB10 overtaking express `LOOP_EXPRESS`, `planLoopOvertake`, `loopExpressDef`, `spawnLoopExpress`, `expressHoldsStarter`, `loopExpressSpans` |
| `simulation/singleLineCrossing.js` | FB11 single-line crossings (pure, +test): `crossingSites` (a single line's crossing-station loops with fouling points and the four signals), `planCrossing` (precedence `RANK`, fit, `OPPOSING_LOOKS`), `opposingDef`, `crossingState`, `stepSingleCrossing` (spawn / hold / release, which signals are held), `crossingHoldSpans`, `crossingDiverge`, `crossingJoints`, `playerLoopLimit` (see §5 FB11) |
| `simulation/wrongLine.js` | FB12 wrong-line working (pure, +test): `wrongLineSites` / `wrongLineAvoid` (shortest section with room, both crossovers, the failed train's place), `planWrongLine`, `wrongLineOffset`, `wrongLineLimit` (25 km/h), `sectionOccupied`, `holdDownTrains`, `stepWrongLine` (Line Clear, pilot out/in, clear, done, flasher), `wrongLineHoldSpans`, `wrongLineDownRed`, `summarizeWrongLine` (run card) (see §5 FB12) |
| `simulation/varietyPicker.js` | V4 variety picker (pure, +test): `pickVariety` (1–2 events from those possible, weighted against the route's recent runs), `varietyWeight`, `rememberVariety`, `VARIETY` (game values, incl. `wrongLineChance` for Incidents: Occasional). Used by gameStore `planRouting` |
| `simulation/slowLine.js` | FB8 slow line (pure, +test): `planSlowLine`, `slowLineLimits`, `slowLineJoints`, `expressSpans`, `OVERTAKER` / `overtakerDef` / `spawnExpress` (see §5 FB7/FB8) |
| `simulation/vcd.js` | Vigilance control device (60 s / 8 s / penalty / 160 s reset) |
| `simulation/runStats.js` | Run-card stats: energy, regen, comfort (peak accel/jerk), safety counters |
| `simulation/driverSchool.js` | Lessons (steps with checks) for the driver school |
| `simulation/incidents.js` | B5 incidents: plan per run (caution order + boards, failed automatic signal, alarm chain; mode `derailment` = derailment site on a loop + caution order; mode `wrongLine` = FB12, planned in gameStore), `runSpeedLimits`, GR 9.02 cautious run, run-card summary |
| `simulation/hornCodes.js` | Reads horn presses as IRFCA codes (`o`, `--`, `-----`, e.g. `o o --`) |
| `audio/stationAnnouncer.js` | Recorded **Hindi** station announcements (owner, 2026-12-23: Hindi only, always different): pure picker + timing `ANNOUNCE` (5.5 s of quiet at the start of a run, 10 s after each one ends, none repeated until 10 others have played; own train first, then trains and safety messages in turn) (+test). `audioEngine.updateAnnouncements` plays them (fetched one at a time, chime before train lines), `announceContext` in SimulationDriver describes the station. Files `public/assets/audio/announcements/<id>.mp3`; lines and ids in `scripts/announcements/lines.mjs`, recorded by `record.py` (Kokoro-82M, run by hand); `announcementClips.js` = codes with a welcome |
| `audio/announcements.js` | Only the old arrival text builder, kept for the mobile golden data (+test) |
| `state/varietyCoverage.js` | V1 corridor variety coverage (node only, drives the store): `measureVariety` (40 seeded `resetJourney`s per route with Rich + Routing Varied + Traffic Busy, plus one Wrong-line working run), `offered`, `varietyTable`. `varietyCoverage.test.js` fails if a route or leg loses an event listed in `varietyBaseline.json` (events seen ≥ 3 of 40). `scripts/variety-report.mjs` prints the table; `--baseline` rewrites the baseline (only when a change is meant to add or remove events) |
| `state/playerDefaults.js` | V6 (pure, +test): `playerDefaults(savedRaw)` — no saved settings = new player (Routing `varied`, Traffic `busy`), else `pf1` / `light` for keys the saved settings lack. `loadSettings` uses it; node (no localStorage) keeps `pf1` / `light` |
| `state/records.js` | Personal records + driving log (localStorage `brs-records`) |
| `simulation/roadTraffic.js` | Intelligent Driver Model for road vehicles; allocation-free `stepTraffic` (scratch lists per lane) checked bit-identical to the old version in `roadTraffic.test.js`; vehicles with `kerb: true` (A3 bicycles, rickshaws, bullock carts) follow only each other, so faster traffic passes them (still stop at gates; +test) |
| `simulation/simulation.test.js` | Physics / route / journey tests |
| `state/gameStore.js` | `game` object, settings load/save, snapshot store, all actions (start, pause, restart, camera, settings) |
| `state/detectQuality.js` | GPU string (+ `deviceMemory`, cores) → `high` / `medium` / `low` / `ultraLow`; pure `qualityFor` (+test). Unknown/masked GPUs → `low`; phones, old Intel HD, software rendering, ≤2 GB or ≤2 cores → `ultraLow` |
| `state/renderCaps.js` | Reversed vs logarithmic depth buffer, decided once before the Canvas |
| `state/sceneRefs.js` | Escape hatch for Three.js objects the frame loop needs |
| `state/interiorDefault.js` | Default and one-time change-over of the Coach interior setting (pure, +test) |
| `state/loadSettle.js` | When a new route world may be revealed: `trackLoad(promise)` / `pendingLoads()` count model loads in flight; `settleStep` (smooth frames + no loads, or a cap). Pure, +test |
| `state/loadGate.js` | `whenLoadAllowed()`: every model download waits for it (tab visible; a bot-like visitor also needs a first real input). Dev: open at once. `looksAutomated` is pure (+test) |
| `state/modelNeeds.js`, `state/useStickyKeys.js` | Which model keys are needed now, by distance from the player (`neededModelKeys`, `modelLoadRadius`; pure, +test), and the hook that re-checks ~1×/s and only ever grows the set (Train.jsx, Station.jsx) |
| `audio/audioEngine.js` | The Web Audio graph: rolling beds, joints, horn, loco, ambience, mixing |
| `audio/dieselSynth.js`, `audio/dieselVoice.js` | The generated diesel sound: four seamless loops at 400/560/770/1050 rpm made in code (pure, +test) and the voice that crossfades them with a turbo whistle and cooling air (level `MIX.diesel`; the loops are made one per frame the first time a diesel is driven). The electric hum, blower, converter tone and `loco-idle` recording are silent on a diesel |
| `audio/railAcoustics.js` | Pure: axle positions, rail-joint schedule, turnouts (+ this run's crossover joints, `game.reception.joints` → `setSpecials` in audioEngine; each crossing nose also gets a joint 3.2 m before and after; levels `MIX.frog/xing/heel`, set by measuring the master output against plain track), inverter tone, `nearestLineS` (the listener's local search along the line) (tested) |
| `audio/railSounds.js` | Pure (+test): the rail name rules (`RAIL_RULES`, `classifyRailSound`) and `planRailSounds(index)`, which decides from `sounds.json` what to download BEFORE fetching (no unused files, one file per single slot, pass-bys held for the `aiPass` group) |
| `audio/audioManifest.js` | File URLs + mix levels; `ON_DEMAND` groups (sounds fetched only when first needed); rail recordings are **discovered at runtime** from `rail/sounds.json` |
| `world/` (rich scenery) | `richScenery.js` (placement: houses, towns, slums, walls, poles, towers, kilns, trees, animals, villagers → per-600 m `Kit`s), `kit.js` (merged flat-shaded mesh builder, 1 draw call per patch; `finish()` makes the one exact-size geometry and drops the working arrays, so add nothing after it), `sceneryAtlas.js` (canvas atlas + the kit material, night windows), `ChunkedMeshes.jsx`, `occupancy.js` (+test; 64×64 byte tiles, levels must be whole numbers 1–255), TR1/TR3/TR5 trees (`plants.js` `branchyCrown`: forked limbs + shaded clumps; gulmohar, eucalyptus, coconut, babool variants; the old builders run on a null kit to keep the shared random stream; §13 converts every remaining classic tree, stream 9701; leaves sway in the kit shader via `kitWind`; 0 draw calls), T3 lineside props (§10c, random stream 9301: relay location box at every signal, spare-rail and PSC-sleeper stacks, ballast heaps, trackman's huts; spacing is a game assumption; 0 draw calls), A4 track gangs (§10d, stream 9401: every 3–6 km on open line, 4–6 trackmen in orange beside one line with tools, one carrying a ballast basket, a lookout with red/green flags 150 m back facing the oncoming trains; people join the villager crowds, tools the near kits), A11 litter (§10e, stream 9501: scraps along the cess in towns and on station approaches, refuse heaps in towns/near villages; 0 draw calls), §11b (stream 9601, 0 draw calls): A6 signal cabins at both ends of stations with loops, A12 hoardings in towns (set back height + 3 m, turned towards approaching trains, wall-ad art), A10 pipe culverts on banks > 0.6 m (Konkan, Pamban) and lined side drains, A7 sectioning post at the neutral section (`pickNeutralSection`) and one traction substation per route, T2 verge grass (`richScenery.js` §10b, own random stream 9201: `PLANTS.verge` clumps from the outer ballast toes out to ~6 m plus weeds on the ballast slope, per-biome colours; skips platforms ±60 m and ground within 3.6 m of yard/branch tracks; merged into the near kits, so 0 draw calls, ~+200k triangles in cab view on High), `placement.js` (yard/town/bridge/footprint helpers shared with `Scenery.jsx`), `models/houses.js`, `models/props.js`, `models/plants.js`, `models/animals.js` |
| `world/` | `modelBuilder`, `geometry`, `textures` (canvas-drawn), `trackLayout` (rebuilt per route; MT1 `extraLines` / `EXTRA_LINE` / `extraOffsetsAt`: 3rd/4th running lines, Rich only), `roadLayout`, `terrain` (height in route coords: zones, cuttings, tunnels hills, rivers, sea), `biomes` (per-route scenery kits), `environment`, `glow`, `ChunkedInstances.jsx`, `litMaterial` (`litMaterial(params, cheap)`: MeshLambertMaterial for rough non-metal surfaces when the preset has `cheapMaterials`, else the same MeshStandardMaterial as before; the `cheap` flag must be in each material memo's deps so a preset switch rebuilds it) |
| `world/models/` | `trainModels` (bogies, wheelsets, fallback loco), `coaches` (original ICF/LHB bodies; destination boards follow the route), `vans` (luggage/generator cars: `VAN_LAYOUT` measured openings, `makeVanTexture`, `buildVanBody`, `VAN_END` end wall with the painted X, `buildVanDecals` lettering for a van that is a whole model; `config/vans.test.js`), `coachLiveries` (repaints chosen colours of a GLB coach in the shader: liveries by position, colour swaps), `coachBay` (the realistic ICF sleeper saloon of the coach view: loads `icf-bay.glb`, clears the old fittings from the coach, assembles the bays, light-picture shader, turning fans, the opening door; +test), `acLettering` (names on the AC coaches), `soloMaterials` (the coach you sit in: clear window glass and lamp-lit walls at night), `liveryArt` (Tejas/Duronto side artwork painted once on a canvas, built on first use), `loadGlbModel` (+ `measureLampAnchors`: lamps sit on the model's real nose; downloads the `.glb.gz` copy first, plain `.glb` on any problem), `glbBytes` (pure, +test: gzip/GLB sniffing and gunzip), `roadVehicles`, `people` (GPU-animated crowd materials; v1 = Classic, v2 = Realistic + its near/depth materials, `styleFor`, `SEATED` poses), `peopleGeometry` (v2 far + near person meshes, part/limb codes shared with the shader) |
| `components/Train/` | `Train.jsx` (the rake), `CabInterior` (WAP-7/WAG-9 cab after IRFCA/RDSO, sources in ASSET_CREDITS; `buildCabMoving().update(dt, ctx)` moves the TE/BE stick, reverser, A9, horn stick, wipers), `cabDisplays.js` (ONE live canvas for every gauge, lamp, DDU, speedometer and the Kavach DMI, redrawn ~8×/s in cab view), `CoachInterior` |
| `components/Train/DieselSmoke.jsx` | Exhaust smoke of the player's diesel from `LOCOMOTIVES[id].exhaust` (stack position), driven by `game.diesel.smoke`; +1 draw call, off on Ultra Low, none in tunnels |
| `components/Track/TrackRoute.jsx` | Rails, sleepers, ballast, OHE. Rich scenery (T1, `docs/WORLD_AND_FLEET_PLAN.md`): `makeRichBallastTexture` (angular stones + bump map), a 7-point ballast profile with vertex-colour grime between the rails (`ballastTint`), and `spill` (loose chips at the bank's foot, 10 m instanced patches on the open line, ≤300 m; ~+3 draw calls / +64k triangles in cab view). Classic / Ultra Low keep the old ballast exactly. A1: Rich scenery draws each open-line and branch cantilever mast from the Blender model `models/lineside/ohe-mast.glb` (built with the mast at z = 0 and arms at the wire heights; the loader's centring is undone with `OHE_MAST_BACK`; masts whose track is on their left get yaw + π; 600 m cells, ≤ ~6 extra draw calls, ≤ ~64k triangles in view); portal frames stay boxes; Classic / Ultra Low and the moment before it loads keep the three-box cantilevers. `mergeGeometries` (geometry.js) keeps a `color` attribute when every part has one |
| `components/Stations/Station.jsx` | Platforms, buildings, boards, lighting; picks Classic or Realistic geometry |
| `world/stationLight.js` | Realistic night at stations (§5 `nightFx`): `addLampLight` writes one lamp-light byte per corner (`aLamp`) when a station is built, `litByLamps` patches its materials; `litAtStations` patches rolling stock (called in `warmModel`) so coach sides light up beside the roof of the nearest station (`pickStation`, 1×/s). 0 draw calls (`world/night.test.js`) |
| `world/floorPlans.js` | Station floor plans (blocks, seats, stalls, squats) handed from the station builders to `Crowds.jsx` (`setFloorPlan` / `getFloorPlan`, key `id|mode`) |
| `world/stationBuild.js`, `world/stationBuildings.js`, `world/stationSigns.js` | Station geometry: classic builder (moved verbatim) + `buildRealStation` (category amenities, RB signage, FOBs, food stall; ST1 platform clutter: ceiling fans, twin dustbins, water coolers, parcel trolleys and stacks beyond the canopy, own random stream `st1:<id>:<i>`, 0 draw calls; ST2 platform life: luggage camps (`floor.squats` → floor-sitters in `Crowds.jsx` §5), shawl-wrapped sleepers, stray dogs, vendor handcart (added to `floor.stalls`), stream `st2:<id>:<i>`, 2.3 m clear of track edges, 0 draw calls; ST3 coach guidance boards: train number + coach code per 24 m board on NSG-1–3 platforms (`stationSigns.js coachGuidance`, LED tiles in the sign atlas, unlit material key `'led'`, +1 draw call per such station); round 2 plan ST1–ST7 in `docs/STATION_REALISM_PLAN.md` §12); procedural signature buildings (CSMT, Chennai, Howrah, NDLS, Mumbai Central, Jhansi, Surat), sheds/yards, Vijayawada FOB, halt hut; foot-over-bridges in `world/stationFob.js` (`buildStationFob`, looks panel/truss/girder by station style, stairs with landings; platform roofs are cut where stairs climb; 0 draw calls, +4k–33k triangles per station); one canvas sign atlas per station (material key `'signs'`) |
| `components/Environment/` | `Atmosphere` (sky/sun/moon/lighting, tunnel darkness), `Weather`, `Terrain` (chunked corridor mesh, far plane, water), `Structures` (bridges, tunnels), `Landmarks`, `Scenery` (biome-driven), `Road.jsx` (road, traffic, level crossings: Rich scenery uses `world/models/levelCrossing.js` (one material, one sign atlas, ≤7 draw calls per crossing: fixed parts, 2 booms, 2 drops, 2 whistle boards) with the gates from `crossingGates` and the road height from `crossingRoadY` (`roadLayout.js`, pure, +test), beyond any 3rd/4th line, and the people in `Crowds.jsx` use the same gates; Classic keeps the old models; A3: Rich scenery picks the fleet by `richWeight` (scooters, bicycles, cycle-rickshaws, bullock carts; their `weight` is 0, so Classic is unchanged) and draws kerb vehicles 1.3 m left of the lane, without night lamps; up to +5 draw calls), `Signals` (instanced posts + live lamps, A/P plates; Rich scenery draws the post from the Blender model `models/lineside/signal-cls.glb` — one palette material, same draw calls, ~1.2k triangles; its lamp hoods are built at `LAMP_Y`, so move both together; procedural post until it loads and for Classic/Ultra Low), `SpeedBoards`, `LinesideBoards` (T3, Rich scenery only: km posts, gradient posts with one face per direction, OHE mast plates "km/serial"; IRPWM 2020 para 643; A2 neutral-section boards (500 m / 250 m warnings, OPEN DJ, CLOSE DJ, EMU CLOSE DJ, each direction on the driver's left; placement from the pure `world/neutralSection.js` (+test): at most one per route, straight level open line far from signals, so Bhor Ghat has none; scenery only, no driving rule yet); one merged mesh + one canvas atlas = 1 draw call, ~1k triangles; Classic keeps the plain white km posts in `Scenery.jsx`), `TrackMachines` (A5, Rich only: Blender tamping machine and OHE tower car parked on the first/second free T3/T4 loop (no parked train) beyond the platform end; each loads only within the model load radius; 1 draw call each), `IncidentBoards` (caution/speed/T-P/T-G boards of this run's caution order), `DerailmentSite` (loop line, derailed ICF rake, ART crane, staff; ~8 draw calls within 2.5 km), `PassDust` (D4 dust when an AI train passes; 1 draw call) |
| `components/People/Crowds.jsx` | GPU-animated crowds (`stationPeopleV2`: seats, stall, walker lanes, groups, ST2 floor-sitters on their own random stream; the near crowd); exports `KID_SPOTS` |
| `components/People/Guard.jsx` | D1 guard waving the right-away (green flag / night lamp) beyond the rear of the train (`sceneRefs.guardSignal`) |
| `components/Cameras/` | `CameraRig.jsx` (C cycles six modes; plus `chase` (9), `bird` (8: bird's eye, 35° tilt, 110 m, wheel 40–220 m, drag to circle/tilt 25–85°, turns with the track; ≈ cab-view draw calls, up to +0.45 M triangles on Low; the player's GLB coaches stay detailed to 3.5× their `lodM` in this view, `BIRD_LOD_FACTOR` in Train.jsx) and `drone` (7); mouse look/orbit; photo mode), `drone.js` (pure drone flight + limits, tested), `droneInput.js` (keys held while the drone flies) |
| `src/game/network/` | **Bharat Network** (plan `docs/NETWORK_PLAN.md`): `indiaNetwork.js` (GENERATED by `scripts/build-network.mjs` from the cited research in `docs/network-data/*.json`, hub `lat`/`lon` from `coords.json`; sources in `docs/NETWORK_SOURCES.md` — never hand-edit facts), `generateLeg.js` (leg data → a plain route def like `routes/*.js`; seeded, pure), `planner.js` (shortest path, legs, leg ids), `trip.js` (trip + clock, localStorage), `mapLayout.js` (schematic map positions), `network.test.js` |
| `src/ui/` | `StartScreen` (route list + detail, difficulty, Driver school/How-to-play/Settings/Records/About modals; top-right `.creator-bar`: "Made by" → nibedanpati.com and ♥ "Support the game" (Buy Me a Coffee page); `CREATOR` / `SUPPORT_URL` at the top of the file), `JourneyComplete` (run card + PNG), `PhotoMode`, `LessonPanel`, `RoutePicker` (`RouteList`, `RouteDetail`, `Profile`), `HUD` (+ drone panel), `CameraPicker` (Tab / click "Camera"; train keeps running), `NetworkMap` (Bharat Network modal: schematic map, From/To, trip), `PauseMenu`, `LoadingScreen`, `JourneyComplete`, `RestartConfirm`, `ControlsTable`, `EnvironmentPicker`, `SettingsPanel` (the one Settings window, title screen + pause menu; `inRun` adds lighting/weather, loco, coaches). `PauseMenu` is buttons only: Settings and Controls open `Modal`s, and Esc with a `dialog[open]` closes the dialog, not the pause |
| `public/_headers` | Browser caching on Cloudflare (`/bundles/*` and `/assets/*` 1 year immutable). Its rules must not overlap (Cloudflare joins them) and cannot see `?v=`, so every asset request must be versioned (`assetUrl`). `vercel.json` holds the same for Vercel |
| `vercel.json`, `vite.config.js` | Redirect: host `bharat-rail-simulator.vercel.app` → 308 to `https://bharat-rail-simulator.app/:path*`. CDN caching: `/bundles/*` (Vite's hashed JS/CSS: `vendor-*` = all of `node_modules`, `index-*` = the game, `rolldown-runtime-*`) and versioned `/assets/*?v=` cached 1 year immutable; unversioned `/assets/*` 1 day. The build hashes every asset (`__ASSET_VERSIONS__`) and emits `<model>.glb.gz` beside each `.glb` that gzips ≥ 5 % smaller (`__ASSET_GZ__`; Vercel does not compress `.glb`) |
| `index.html`, `public/` (root files) | SEO: title/description/canonical, Open Graph + Twitter card, VideoGame JSON-LD, `<noscript>` text; `robots.txt`, `sitemap.xml`, `ads.txt` (AdSense pub-4795589483579776; loader + `google-adsense-account` meta in `index.html`, Auto ads must stay off), `site.webmanifest`, `favicon.svg`, `icon-192/512.png`, `apple-touch-icon.png`, `og-image.jpg` (1200×630, the game's own cab view). Production URL: https://bharat-rail-simulator.app (the old `bharat-rail-simulator.vercel.app` 308-redirects there via `vercel.json`; update canonical/OG/sitemap if the domain changes) |
| `public/about.html`, `how-to-play.html`, `privacy.html`, `contact.html`, `pages.css` | Static text pages (SEO + AdSense: privacy policy required), served at `/about` etc. (`cleanUrls` in vercel.json; Cloudflare does it by default). Linked from the title screen (`.title-links`) and in `sitemap.xml`. Plain HTML, no build step: keep the facts (controls, difficulty, stored data) in step with the game |
| `public/assets/` | `models/station/station-building.glb` (wayside station building, `Station.jsx`; procedural office until it loads), `models/locomotive/*.glb` (WAP-7, WAG-9, WAP-4, WCAM-1, WDM-3D (the owner's friend's model, repainted: fictional number 11926, shed "भारत"; source in `incoming-models/wdm3d/`); + per-model LICENSE; `vb-cab.glb` / `vb-cab-orange.glb` the Vande Bharat driving cars, original), `models/stock/` (`bvzi.glb` brake van, `bcna.glb` covered wagon, `btpn.glb` petrol tank wagon, `icf-blue.glb` the owner's blue ICF coach, `icf-bay.glb` the realistic ICF sleeper saloon (original, §5 `interior`), `icf-ac2.glb` / `icf-ac3.glb` the blue ICF AC coaches built on the owner's ICF, `icf-slr.glb` / `lhb-slr.glb` / `lhb-eog.glb` the guard coaches and generator car assembled from the owner's coaches (§5), `lhb-red.glb` the owner's LHB coach (red-grey, blue-grey and Humsafar), `vb-mid.glb` / `vb-mid-orange.glb` the Vande Bharat chair cars (original; doors `Door_*` separate) + `vb-mid-interior.glb` its saloon (see `COACH_MODELS`) — any `COACH_TYPES` entry with `model` is drawn from its GLB), `models/lineside/signal-cls.glb` (original Blender colour-light signal; source .blend in `incoming-models/signal-cls/`), `models/lineside/ohe-mast.glb` (original Blender OHE cantilever mast; source in `incoming-models/ohe-mast/`), `models/lineside/tamping-machine.glb` + `tower-car.glb` (original Blender track machines), `audio/rail/`, `audio/ambience/` (each with `CREDITS.md`) |

## 5. Invariants — breaking these breaks the game

- **Never call React state per frame.** Mutate `game`, let `publish()` batch.
- **Route data are live bindings.** Change routes only via `selectRoute(id)`
  (gameStore): it calls `setActiveRoute`, modules that derive data subscribe
  with `onRouteChange`, and `<RouteWorld key={routeId}>` in `GameCanvas`
  remounts (and disposes) every route-built component. Never cache route data
  in a module-level `const`. In the browser `selectRoute` first fades the screen to dark
  (`game.routeFade`, `ROUTE_FADE_MS` 260 ms, App's `.screen-veil`) and swaps after it, so
  `game.routeId` changes ~0.26 s after the call (at once in node tests / on the loading screen);
  code that must run with the swap goes in its `before` argument. During a switch the plain dark
  veil replaces the animated loading card (it would freeze and jump while the page rebuilds) and
  lifts in `setScreen` when loading ends; the boot loading card fades off over 450 ms (`LoadingLayer`).
- **The loading screen leaves only once the world has settled** (`state/loadSettle.js`): SimulationDriver
  calls `sceneReady()` after 15 frames in a row under 50 ms with no model load in flight, or after 5 s.
  Every model load (`loadMergedModel` + warm-up + setState) must be wrapped in `trackLoad(...)`, or its
  hitch shows after the reveal.
- **Terrain winding:** terrain triangles must be counter-clockwise seen from
  above (`Terrain.jsx`), or the ground is back-face culled and everything
  appears to float above the far plane.
- **Scenery height = `terrain.groundY`** (the rendered surface incl. edge
  fade); never place objects with the raw formation/natural height.
- Platforms, level crossings and the road must be on level track
  (`validateRoute` enforces it; the road group sits at `terrain.roadBase`).
- Gradient force: `stepTrain(..., { grade, bankerTE_kN })`; no roll-back — a
  stopped train on a rising grade is held.
- Protection inputs to `stepTrain`: `mu` (adhesion, Realistic), `extraBrake`
  (Kavach/VCD brake demand), `cutTraction`. Kavach/VCD/adhesion are computed in
  `SimulationDriver.protection()` each physics step, per `DIFFICULTY`.
- Starters clear only on the guard's right-away (`journey.rightAway`); leaving
  early means passing a red. SPAD handling follows `DIFFICULTY[x].spad`.
- Locos with `standIn: true` (no GLB in the repo) are hidden from the pickers
  unless `settings.showStandIns`; remove the flag when the model is added.
- **Loco lamps (2026-12-22):** every loco GLB names its own lamp positions in `LOCOMOTIVES[id].lamps` (`head`, `markers` white,
  `tails` red; measured on the model, `locoLamps.test.js`). WAP-7/WAG-9 headlight = the twin lamps at waist height, not the roof
  box; WAP-4/WCAM-1 on the roof; WDM-3D has no marker lamps. A new loco model needs `lamps` (else `measureLampAnchors` guesses).
- **Trainsets (Vande Bharat, 2026-12-17):** an EMU is a "loco" (`LOCOMOTIVES.vb`, the driving car, `trainset: 'vandeBharat'`) +
  a consist of its cars (`CONSISTS.vandeBharat`, `loco: 'vb'`, `rearCab: 'vb'`). `pairTrain` keeps the two together
  (settings load + `updateSettings`; leaving the trainset falls back to WAP-7 / red LHB). `rearCab` adds a second
  driving car, turned round, drawn as another train's loco (`isRearCab`, always its GLB, red tail lamps); the LV
  board group is hidden for it, and `formationFor` adds its length. Physics lumps the 4 motor cars as the loco mass
  (adhesion) and spreads the rest over the cars (sourced totals, see `LOCOMOTIVES.vb`). Locos may set `treadDrop`
  and `bogieSpacing`. The orange train (`vbOrange` + `vandeBharatOrange`, 2026-12-23) is a second trainset with the same figures and saloon, its own
  GLBs, `COACH_DOORS.vbOrange*` and far body `SIDE_VARIANTS['vb-orange']`. GLB materials with emissive strength 1–2 are dark saloon glass: black by
  day, lit from dusk (`saloonGlow`, Train.jsx); above 2 = lamps. `isNew` on a loco/consist shows a "NEW" tag in the pickers (`CustomSelect`).
- **Train length (2026-12-21):** settings `coachCount` (passenger) and `wagonCount` (freight), null = the consist's own `count`
  (8 / 20, unchanged). Clamped to `RAKE_LIMITS` (LHB 4–16, ICF 4–18, freight 10–40; game limits so the longest passenger rake
  fits the 410–460 m platforms); trainsets keep their fixed length. Anything that needs the player's count must use
  `rakeCount(id, settings)` / `playerConsist(settings)`, never `consistFor(id).count`. Picker: `src/ui/RakeLengthStepper.jsx`
  (title-screen setup + in-run Settings). A rake longer than a halt's platform stands partly off it: only doors alongside the
  platform open (`alongPlatform`, boarding.js); a rake too long for the usual start starts just far enough ahead (`newTrain`).
- **Luggage and generator vans (2026-12-22):** `vanAt(type, livery, i, count)` (gameConfig) decides which end coaches are vans; they replace
  end coaches, so the count and length stay the same. ICF: SLR at both ends. Red-grey LHB: EOG behind the loco, LSLRD last (which end leads is
  a game assumption). Shatabdi/Humsafar/Tejas/Duronto: EOG at both ends. Near body (`vanBody: true`) = a whole model assembled from the owner's
  coaches: `icf-slr.glb` (`incoming-models/build-icf-slr.mjs`), `lhb-eog.glb` and `lhb-slr.glb` (`build-lhb-vans.mjs`, which reads `VAN_LAYOUT`
  itself), plus one lettering mesh (`buildVanDecals`, +1 draw call). The openings are baked in: after a change in `VAN_LAYOUT` rebuild the model
  (and change the same numbers in `build-icf-slr.mjs` for the ICF). Premium EOGs recolour `EOG_PAINT` (gameConfig). Only the Utkrisht SLR still
  uses `buildVanBody` + running gear of the coach GLB, and the brick one is procedural; beyond `lodM` 100 m = `vanShell`, which carries its own underframe because the shared coach extras would
  put bellows over the X (so a van's `extrasMesh` is null). Both share one side texture. The X is painted on the wall (`paintEnd`), never a
  separate board; `buildVanRearEnd` adds only the LV disc and the lamp. If a door moves in `VAN_LAYOUT`, move `COACH_DOORS['lhb-slr'|'icf-slr'].xs`
  too (tested). The Coach and Door cameras use ordinary coaches, never a van.
- **AC coaches of the blue ICF (2026-12-22):** setting `icfRake`: `mixed` (default) | `sleeper` | `ac` (`RAKE_MIXES`, picker "Coach mix", shown only when
  `hasRakeMix`). `acAt(type, livery, i, count, mix)` (gameConfig): SLRs stay at both ends; mixed = about a third AC in the middle of the rake, sleepers
  either side; about one AC coach in four is a 2-tier (`ac2`, small windows), the rest 3-tier (`ac3`). Other blue ICF trains always use `mixed`. Vehicle
  field `ac` (never `van`) and `acNo` (A1, B1, B2… via the instance attribute `aNo`, `acLettering.js`). Models `icf-ac2.glb` / `icf-ac3.glb`
  (`incoming-models/build-icf-ac.mjs`), own `COACH_DOORS`. They have no saloon of their own, so the Coach and Door cameras skip them and are not
  available on an all-AC train (`hasSaloon`).
- **Far coach bodies are packed (2026-12-22):** procedural coach bodies, coach extras and wagon stand-ins use `pushSlot` like the GLB bodies, so a livery
  whose coaches are all near costs no draw calls; only locos keep fixed slots (a colour per slot). An AC coach's far body draws just its painted
  side itself; its other parts go into the sleeper's meshes (`counts.partHost` / `hostCounts`), so keep part 0 = the side in `coaches.js`.
- **A speed restriction applies until the REAR of the train clears it**
  (`speedLimitFor(limits, rear, front)`), as on the real railway.
- **Traction is cut below BP 4.75 kg/cm²**, and above the loco's max speed.
  This is intentional realism, not a bug.
- **Speed can never go negative**; `direction` (the reverser) decides which way
  `s` moves. Brakes must not push the train backwards.
- **Audio needs a user gesture.** Recordings load after the Start click;
  everything missing falls back to a synthesized version, so the game is never
  silent. Don't add an asset that is required for sound to work at all.
- **Adding a rail recording needs no code change** — drop the file in
  `public/assets/audio/rail/`, follow the name prefix (`roll-ext-*`,
  `roll-int-*`, `joint-ext-*`, `joint-int-*`, `turnout-*`, `squeal-*`,
  `brake-squeal-*`, `loco-*`), register it in `sounds.json` with its
  `recordedSpeedKmh`, and credit it. A NEW name pattern needs a rule in
  `RAIL_RULES` (`audio/railSounds.js`): a file that matches no rule is never
  downloaded. Single-slot sounds (squeal, brake squeal, each loco sound, the
  onboard horn) use the alphabetically first file; a second one is only a spare.
- **Graphics presets** (`QUALITY_PRESETS`): `ultraLow` (listed first) has extra switches the other presets leave out (missing = old behaviour): `forceClassic` (Classic scenery + people drawn, stored settings untouched; StartScreen greys the selects), `coachModelLod: 0` (procedural coaches only), `maxAnisotropy` (GameCanvas `AnisotropyCap` wraps `gl.capabilities.getMaxAnisotropy`), `hudBlur: false` (`html[data-hud-blur='off']` drops every CSS backdrop blur), `headlightLight: 'night'`, `cabRedraw`, `cabMipmaps`, `fpsDown`/`fpsUp` (AdaptiveResolution, default 48/57). Coach liveries (`getCoachVariants`) are built lazily on first access by key: never enumerate their values. Ultra Low is not yet measured on real weak hardware. Performance switches shared by several presets (2026-12-09, owner: "60 FPS on any hardware"; the comment above `QUALITY_PRESETS` lists them): `locoModelLod`, `wagonModelLod`, `maxTextureSize`, `cheapMaterials`, and `headlightLight: 'night'` also on Low/Medium.
- **`autoQuality`** (setting, on|off, default on): `AdaptiveResolution` (GameCanvas, `FALLBACK`) calls `lowerQualityAuto()` (gameStore) after 5 s below `fpsDown` at minimum DPR while playing, at least 8 s after the world mounts and 15 s after the last change (frames > 0.25 s are ignored). It steps down one preset (never below Low) and shows a toast; the drop is not saved (`chosenQuality` keeps the player's own preset in `brs-settings`).
- **Places in the coach (2026-12-22):** the Coach camera has four (`COACH_SEATS`, `game.coachSeat`: window, aisle, upper berth, side berth) on trains with
  the realistic saloon only (`hasCoachSeats`: CONSISTS `seats` + owner's model interior; a test keeps `seats` and `bayFile` in step). Key 2 again or the camera
  picker changes place; the camera mode stays `interior`. Eyes: `modelCoachEyes`, read by CameraRig from `sceneRefs.coachEyes`. All are in the middle bay, the
  one drawn in full; its rear side seat is kept free of passengers. No extra draw calls.
- **Realistic night (N1–N9, 2026-12-22, `docs/NIGHT_PLAN.md`):** every effect is multiplied by `envState.nightFx`: 1 at Night with Rich scenery, exactly 0 in
  Morning, Afternoon, Evening, with Classic scenery and on Ultra Low (which keep the old night). No new real lights. Glows with `minPx` keep a minimum size on
  screen and with `facing` shine only along their own +x (`setGlow` `yaw`): signals and train lamps. The one headlight switches to `penumbra: 1`, which picks the
  shaped falloff patched into `ShaderChunk.lights_pars_begin` (GameCanvas): do not use penumbra 1 on another spot light. `headBeam` (glow.js) feeds the shining rail
  heads (TrackRoute). Coach window light on the ground = `lamps.strips` (+1 draw call; Low: own train only; not on bridges); road patches under vehicle lamps
  (+1, not on Low). City glow = `cityGlowAt(s)` (placement.js), added to the horizon AND the fog colour together. Station boxes longer than 24 m are cut every
  ~10 m along x (`segX`) so lamp light can change along them. Brightness, reach and city strengths are game assumptions.
- **Rendering guards (2026-12-19):** fog is radial (`ShaderChunk.fog_vertex` patched in GameCanvas; `glow.js` matches) so it lines up with distance culling; each RouteWorld part and each Station sits in a `Part` error boundary (a crash hides that part only); a failed model download retries once after 3 s and is not cached as failed; water draws before glass (`renderOrder` -1); road dashes wind counter-clockwise from above. A 50 Hz monitor would be stepped down repeatedly (known).
- **Changing antialias recreates the WebGL context** (the `<Canvas key>` flips).
  Expected, not a leak. A Canvas remount mid-run is NOT safe (it rebuilds the world for seconds), so an
  automatic antialias change made while playing/in photo mode is held until the title, loading or
  completed screen; the rest of the new preset applies at once. Per-run driver state (whistle,
  announcement, kids, horn reader) lives in `runFor(resetVersion)`, so a remount does not replay it.
- **WebGL context loss:** `webglcontextlost` pauses the run; `webglcontextrestored` bumps an epoch in
  the Canvas key, so everything rebuilds behind the pause menu. CPU copies of geometry must stay
  (never free them in `onUpload`).
- When paused or on the run card (`completed`), `frameloop` becomes `'demand'` to save battery.
- **CDN budget (Vercel Hobby: 100 GB transfer, 1 M requests a month)** — Vercel warned about CDN overuse in 2026-12; keep to these:
  - never fetch an asset without `assetUrl()`/`audioUrl()` (an unversioned URL is cached only 1 day); never probe files with HEAD requests;
  - **models:** every download waits for `whenLoadAllowed()` (`state/loadGate.js`). The player's own loco and coaches load at once; a model used only by another train, or the wayside station building, loads once it is within `MODEL_LOAD_RADIUS_M` (`gameConfig.js`) of the player: 800 m on the loading/title screens, the whole route once a journey starts (set a finite `playing` radius only after measuring the mid-run hitch). Never unload; never set React state per frame for this (a ~1 s timer, `useStickyKeys`). Never remove the plain `.glb` from the build: the `.glb.gz` copy is only the preferred download;
  - **audio:** only what every run needs at the origin station loads at Start. Condition-only sounds go in `ON_DEMAND` (`audioManifest.js`: rain, night, day, wind, road, kids, aiPass) and `audioEngine.requestOnDemand()` asks for each group before it can first be heard; a new group needs a trigger with real lead time, never a silent first occurrence. Only the player horn in use is loaded (a picked one when picked; the pause-menu list comes from `audioEngine.hornIndex`); `distant` horns and the `passby-*` recordings come with `aiPass`; `horn-india.mp3` and `train-passby-india.mp3` are fetched only if nothing from the libraries loads;
  - a loco model added later: remove its `standIn` flag (nothing probes for the file).
- Settings live in `localStorage` under **`brs-settings`** (incl. `route`),
  validated on load so retired values fall back safely (incl. `difficulty`:
  trainee|pilot|realistic, default pilot; `kavach`: auto|on|off; `autoQuality`: on|off). Best scores
  per route: **`brs-best`**; records + driving log: **`brs-records`**; driver
  school progress: **`brs-school`**.
- `SimulationDriver` calls `gl.compile(scene, camera)` on its first frame so
  far-away/culled objects don't hitch when first seen, then `uploadScene()` draws everything once
  (all visible, no culling, no shadow pass) into a 4×4 scissored corner so buffers and textures are on
  the GPU before the journey; `ChunkedInstances` re-culls immediately after a camera jump > 150 m.
  A GLB that arrives mid-run goes through `warmModel` (Train.jsx: textures one per frame,
  `compileAsync`, one off-screen draw 100 km below the world for its buffers) before it is shown.
- `loadMergedModel` parts are **indexed** (the loader no longer calls `toNonIndexed`; non-indexed
  primitives get a trivial index via `ensureIndexed`). Code that walks a part's triangles must go
  through `geometry.index` (see `foldBerth` in Train.jsx), and anything merged with them must be indexed too.
- **Instanced vehicles are packed, never zero-scaled:** road cars within `sceneryDistance + 60 m`
  go in the first slots with `mesh.count` (Road.jsx); far road traffic steps at 5 Hz. Night glows and
  light pools hide themselves (`material.visible`) at zero brightness.
- **Audio:** per-frame `AudioParam` writes go through `setT` (skips unchanged targets; anything
  that sets a param another way must use `setV`/`forgetT`). Synth fallbacks are stopped once their
  recording loads (the horn synth is built only if no recording exists), and loops that stay silent
  are stopped and restarted at a random offset (`fadeVoice`). `update()` does nothing while paused or
  suspended.
- **Crowds are frustum-culled:** bounds cover each walker's whole beat plus `PERSON_REACH` (3 m) for
  the animated poses; a new pose that reaches further needs a bigger reach. Crowds share the base
  person buffers (`sharedGeometry`; its `dispose()` frees only per-crowd attributes). The trackside
  crowd is split into 1 km cells. The near crowd casts its shadow with the far person mesh. Each
  people shader variant has its own `customProgramCacheKey` (v1 `brs-people-v1`).
- Bridges and landmarks are one mesh each (culled separately). The reflection map reuses one
  PMREM generator per GL context (`makeEnvBaker`).
- Tested modules must stay import-clean of Three.js/React.
- **Couplings:** coaches sit `gap` apart; the first one behind a loco uses `firstCoachGap(loco, type)`,
  which closes the slack when the loco's model ends at its length (WAP-4, WCAM-1), so couplers/buffers
  meet. `couplerReach` (LOCOMOTIVES, COACH_TYPES) is measured from the models; update it with a new model.
  Drawing only: physics keeps the formation length.
- **A zero-scaled instance still costs every vertex.** Detailed GLB coaches are packed into the first
  slots of their `InstancedMesh` and `mesh.count` is set (Train.jsx `glbSlots`); never "hide" a heavy
  instance by scaling it to zero.
- **Exactly one `<SimulationDriver />`, inside `RouteWorld`.** A second copy
  steps the physics twice per frame (the game ran at 2× real time from the
  routes commit until 2026-11-14 because of this).
- **Depth buffer:** reversed (`reversedDepthBuffer`, keeps early-Z) where `EXT_clip_control` exists, else logarithmic as before (`state/renderCaps.js`; `localStorage['brs-depth']='log'` forces the old one). **Custom `ShaderMaterial`s must still include the `logdepthbuf` chunks** (no-ops with the reversed buffer, required with the log one) — except the sky (`Atmosphere.jsx`), which is deliberately drawn last (`renderOrder` 10) and pinned to the far plane in its vertex shader so early-Z skips covered sky pixels; any new opaque material must write depth or it will be painted over by the sky. Polygon offsets keep their normal sign (negative = towards the camera); flipping them hid the light pools.
- The player's speed limits are `game.runLimits` (route limits + this run's
  caution order) plus `incidentLimitAt` — use `currentSpeedLimit()`, never
  `SPEED_LIMITS` directly, for the player's train. Settings `incidents`
  (off|occasional|always|derailment|wrongLine, default off; V4: Occasional makes 1 run in 8 wrong-line working on a double line, `game.wrongLineRoll`) and `announcements` (on|off, default on: recorded Hindi station announcements).
- **Station and road ambience are measured where the listener is** (the audio
  engine calls `stationProximityAt(L.s)` / `roadProximityAt(L.s)`), never from
  the train's rear; station sound is gone about 400 m from the platform.
- The cab buzzer is shared: `audioEngine.setBuzzer(on, key)` ('vcd', 'acp', 'kavach' while Kavach warns or brakes).
- Pass-by recordings that already contain a horn are tagged `"containsHorn": true` in `rail/sounds.json`; while one plays, `playAiHorn()` stays silent (otherwise the player hears two horns). Tag any new pass-by clip that has a horn.
- Cab instruments: panel faces are UV-mapped regions of the `cabDisplays.js` canvas (`REGIONS`, 610 px/m); 3D parts that sit on a panel (E-stop, toggles) use the same pixel coordinates via `FRAMES[x].at(px, py)`. Move both together.
- **MT1/MT2 extra running lines** (Rich scenery only; `richWorldOn()` in gameStore): a route's `extraLines` adds slow lines at lat `EXTRA_UP_OFFSET` 9.0 / `EXTRA_DOWN_OFFSET` −14.3 (`stationLayouts.js`), paired by direction, each fanning out of its own main over 260 m. They are kept out of `trackLayout.lines` (Classic unchanged); TrackRoute, Road (gates beyond them), richScenery (keep-out, walls, grass) read `extraLines`. On Delhi, Gatimaan, Howrah–Bandel, Bhor Ghat and generated network legs (`planExtraLines`); every one must pass `extraLineProblems` (450 m off platforms, clear of bridges/tunnels/branches, ground level beside them: the terrain is not widened for them). Their trains (`extraTraffic` → `game.extraAi`) never affect the player's signals.
- **The player's train follows `playerLine`** (`world/trackLayout.js`, MT4): the main line except through `playerPath.diversions` (cleared on every route change). MT4 loop reception (`simulation/reception.js`, `game.reception`, set in `resetJourney`, cleared for lessons): Rich scenery, at the destination, over a crossover (`trackLayout.crossoverLines`, Rich only, clear of level crossings/bridges/tunnels) into a free platform loop; 30 km/h limit in `runLimits`; `platformsOf` (SimulationDriver) gives the loop's platform side; the audio env gets `playerLat`. Anything that draws or films the player's train must sample `playerLine`, never `mainLine`; scenery that belongs to the main line keeps `mainLine`. FB7 departure (setting `departure`: `'pf1'` default \| `'varied'`, Rich only): `planDeparture` → `game.departure` starts the run on a free down-side loop at the origin, then the exit crossover `xo-dep-<origin>` to the up main (30 km/h); its diversion runs from −∞ to `xTo`, so a reception's diversion is appended after it; `game.pathJoints` holds both crossovers' joints. V2: where the usual spot is blocked, `planDeparture` (with `slideAvoid`, `upSignals`) slides the crossover out (`slidDepartureSpan`, extra lines block only their fans) and `departureSignalMove` may move the first automatic signal 100 m beyond it for the run (`dep.moveSignal`; gameStore changes `sig.s` in `game.signalling`, Signals.jsx moves the post); the slid crossover is `trackLayout.departureSlidLine`, drawn only on such a run (snapshot `departureSlid`). V5: when a forced loop departure finds every origin loop taken, it retries without one parked rake (`freeableParkedLines`: rakes only, never bankers) and sets `game.departure.freedParked`; Train.jsx leaves that rake out for the run (snapshot `freedParked`). Signals: `updateSignalling` ctx `diverge` (from `divergePoints`) caps the signal before a diversion at Caution and lights its route indicator (`sig.indicator`); an oncoming train near the departure crossover holds the starter, and once the route is locked `stepAiTrains` `holdAt` stops down trains short. Train.jsx re-poses every vehicle on a new run (`poseRun`), since a run can start on another track at the same spot. The `departure` setting is shown as **Routing** (As before / Varied) and also drives FB8 (`simulation/slowLine.js`): `game.slowLine` sends the player along an up slow line (diversion a0–b1, 30 km/h at both turnouts); the stretch's up signals get `ghost` (the player's copy is drawn left of the slow line, the main's post shows `ghostAspect` from ctx `ghostSpans`); `addRunSignal` may add the exit signal (`added`, id ≥ `route.signals.length`; `st.mainUp` = route signals only); the overtaking express is `game.extraAi[EXTRA_TRAFFIC.length]` (`onMain`, `passThrough`, `startKmh`), placed by `spawnExpress` and fed to signalling by `expressSpans`. V3: when the next station is a halt too close, the express runs through it (`plan.express.throughHalt`) and vanishes short of the station after; a 1.3–2 km line (`SLOW_LINE.quietMin`) is a quiet run (`plan.quiet`, `plan.express` null, no express added). AI trains in state `'off'` occupy nothing (`aiSpan`). V4: with Routing Varied, `planRouting` (resetJourney) tries each of the four planners alone, then `pickVariety` picks one or two and the planners run again with `routingChance` forcing those on and the rest off (`game.variety` { possible, picks, got }; history localStorage **`brs-variety`**); planners must not change signals: `applyRunSignals` moves V2's advanced starter and sets FB8's slow-line signals once the routing is decided. FB9 (also Routing Varied): `trackLayout.haltSites` / `haltLoopLines` (loop `hl-<id>` + crossovers `hl-in-`/`hl-out-`, built per route; drawn by TrackRoute only when `useHaltLoopsDrawn`: Rich + Varied, or this run has one; richScenery keeps clear of them always); `game.haltLoop` (planned in `resetJourney` after the departure, before the reception and slow line) adds its diversion, 30 km/h limit, joints and `crossings`; SimulationDriver adds its `diverge` points, holds the signal while a down train is near a crossover (AHEAD span) and passes `crossingHold` as `holdAt`; `stationZones(loops)` widens OHE portals; Signals moves that halt's starter beside the loop (snapshot `haltLoopId`). FB10: `game.haltLoop.overtake` { kmh, stopFront, identity } (always when there is room): the express is the same `game.extraAi[EXTRA_TRAFFIC.length]` slot as FB8 (Train.jsx builds it on routes with an up slow line or halt loops), placed by `spawnLoopExpress`, and `loopExpressSpans` holds the loop starter; a run with an overtake gets no slow line. FB11 (Traffic Busy / Trunk line, single lines only: Konkan, Pamban): `planPlayerCrossing` (resetJourney, after the AI trains) appends the opposing train to `game.aiTrains` (index `game.crossing.aiIndex`; held by `tr.holdFront` in `stepAiTrains`) and sets `game.crossing`; when it takes the loop it follows `trackLayout.opposingLine` (`opposingPath`, cleared on route change), when the player does, the player's path, 30 km/h limit and joints are added. SimulationDriver steps `stepSingleCrossing` each physics step: AHEAD spans hold the player's home/starter, ctx `downRed` holds the down home/starter; Train.jsx builds the opposing train on `opposingLine` (snapshot `crossingId`) and hides the route's parked `crossing: true` train while a crossing runs. FB12 (setting `incidents: 'wrongLine'`, double lines): `planWrongLineRun` (resetJourney, right after `runLimits`) sets `game.wrongLine` (+ `game.incidents.wrongLine` for the run card), and FB7–FB10 and MT4 then plan nothing; `applyWrongLineRun` (after the joints) sets the diversion onto the down line, the 25 km/h limit (replacing any `reception` limits), the joints, `markWrongLine` (up signals on the stretch `offPath`: never the player's; departure signals and the far home `pilot`; the far home's random hold dropped) and `trackLayout.setWrongLineTrack` (`wrongLineLines`, drawn with any scenery, snapshot `wrongLineId`). SimulationDriver steps `stepWrongLine` each physics step (events → `authorisePilot` + toasts; a passed `pilot` signal gives `passedPilot`, not a cautious run), adds its hold spans and the failed train's span to AHEAD, ctx `downRed`, and calls `holdDownTrains` before `stepAiTrains`. The failed train is the FB8/FB10 express slot (`failed: true`, state `arrived`, drawn with any scenery; Train.jsx also hides extra-line trains in state `off`). Flasher: key I → `toggleFlasher` (`game.wrongLine.flasher`, snapshot `flasher`); Train.jsx blinks the marker glows.
- Setting **`scenery`**: `'rich'` (default) | `'classic'`. Classic = exactly the original `Scenery.jsx` output. Rich builds on it (`buildRichScenery(classic, density)`): classic items it converts are filtered out via `removed`; its random stream is separate (seed 9001), so Classic placement never changes. Rich villagers reach `Crowds.jsx` through `setRichPeople` / `subscribeRichPeople`.
- Level-crossing gates stay down until the player's **rear** clears (`formation.totalLength`); scenery walkers must never path across the track.
- **Drone camera** (`drone.js`, plan C1): limits are ground + 1.5 m, rail + 7.5 m within 3.6 m of the line (above train and OHE), ground + 250 m, ±1.5 km and 300 m inside `terrain.corridorLimit`. Only in **Fly** does it take W A S D / Q Z / Page Up/Down / Shift from driving; ↑ ↓ still move the TE/BE lever, and E, Space, H are never taken. Hover and Follow leave every driving key alone. The audio listener searches around `game.drone.s` (`env.listenerHintS`), because the drone can be km from the train.
- Setting **`interior`**: `'model'` (default since 2026-12-22, owner; `'classic'` on Ultra Low) | `'classic'` (plan I1/I2). `state/interiorDefault.js` moves an old saved `'classic'` over once (`interiorVersion`); a later choice stays. Model = the coach you are in (coach view) or beside (door view) is drawn ON ITS OWN from the owner's GLB (`soloCoachGeometry` in Train.jsx): its 4 doors and 18 middle berths are kept as separate nodes (`Door_*`, `Berth_M_<bay>_<a|b>`, named by `incoming-models/process-*.mjs`; ICF is processed with ratio `0`), loaded with `separate: /^(Door_|Berth_M_)/`. The middle berths are **folded down as backrests**: if they are not separated they stay deployed at neck height and cut through the seated passengers. Seats/eyes: `MODEL_LAYOUTS` in `CoachInterior.jsx`. LHB and ICF Door-camera doors swing INTO the vestibule (owner, 2026-12-17: the LHB inward redesign, not the original outward door).
  **Realistic ICF saloon (R1 + R2, 2026-12-22):** in the Coach and Door cameras with `interior: 'model'`, everything between the two end walls of
  the blue ICF (`COACH_MODELS['icf-blue'].bayFile`) is replaced by `icf-bay.glb`, fetched on first use: the middle bay (where you sit) in full, the
  other eight in a light version, both doorways with toilet corridor, berth numbers 1–72 (single digits, `Labels`), and fan blades turned in the
  vertex shader (`spinFans`, `uBayFan`; +1 draw call). It also brings all four coach doors (see-through barred window, lever, bolts,
  hinges) and the yellow door handrails, so `clearSaloon` removes the model's own; the front-left one (`Leaf`) hangs on `doorPivot`, and its shader
  variant turns the sun mask with `uBayTurn` (hinge line `LEAF_HINGE`). **Door camera:** on any owner's-model coach it turns the full 360°, stepping
  inside (`modelDoorEye().insideZ`) as you look inwards; the classic doorway has only a flat wall behind it and keeps the −20°…200° limit. Its second UV set holds a baked light picture (stored as square roots: top half daylight,
  bottom half lamps); the shader in `coachBay.js` multiplies the sky light by it and lets the sun in only through the window openings (and the open
  front-left door in the Door camera), whose sizes are written in that shader: a changed window needs both a new bake and new numbers there. Built by
  `incoming-models/icf-interior/` (`labels.swift`, `atlas.py`, `bay.py` in background Blender, `finish.mjs`; git-ignored). The Coach camera's near plane is
  0.1 m, as is the Door camera's on a model coach (others 0.25). The Utkrisht, the brick ICF and LHB coaches still have the older interior.
  **Night inside (2026-12-22):** the solo coach uses its own copies of the materials (`soloMaterials.js`): glass without the outside glow, and lamp light
  on everything inside the side walls unless the coach has a baked saloon. By day nothing changes.
  **Vande Bharat** (`COACH_MODELS['vb-white'].interiorFile`): always on its model whatever this setting (no classic VB
  interior), once `vb-mid-interior.glb` has loaded; it is fetched the first time the Coach or Door camera is used with
  that rake (until then the classic LHB interior shows for a moment). Chairs 3+2 from `MODEL_LAYOUTS.vb` (`modelSeats`),
  and its plug door slides (`slide`: out 65 mm, then 1.03 m along) instead of swinging. **No Door camera for Vande Bharat**
  (owner, 2026-12-17): `CONSISTS.vandeBharat.noDoorView` hides it in `cameraAvailable` (key 3, picker, C cycle) and
  switches an active Door view to the Coach view. Interior colours follow the chair-car photos (gold-beige seats, plum
  shells, pink/purple headrests).
- **Bharat Network legs are routes with ids `net-<from>-<to>`** (e.g. `net-ndls-agc`, either direction): `routes/index.js` generates them on first use (`getRouteDef` / `isRouteId`) and they go through `buildRoute` + `selectRoute` like any route; they are NOT in `ROUTE_DEFS`, so the classic list is unchanged. Every leg must pass `validateRoute` in both directions (`network.test.js`). Leg data comes only from `build-network.mjs`; a new fact needs a source in `docs/network-data`. Game line speed is capped at 130 km/h (`GAME_MAX_KMH`). Trip state: localStorage **`brs-network`** (`trips` in gameStore; `completeJourney` advances the trip, `driveNetworkLeg` loads a leg with the trip clock's lighting). Highlights mode (`trips.start(plan, { highlights: true })`): legs without `highlight` (planner `legHighlight`) are skipped automatically. Hub name boards get an MSL strip only from a cited, non-assumed `elevationM` (`station.msl`). **Junctions:** a hub named "Junction" or with 3+ lines (`hubLinks`) gets `station.junction`; `junctionBranchSpans` (buildRoute) turns it into a scenery-only branch line (`branch-<station>` in `trackLayout.lines`, flag `branch`, also `branchLines`) splitting off the outermost yard track, always on the right; the generator leaves it out where a ghat/tunnel/river would be under it. Scenery keeps 14 m off it via `inStationYard`; it costs 0 draw calls (merged into the track meshes, masts in the OHE instances).
- Setting **`stations`**: `'real'` (default) | `'classic'`. Classic = exactly the old station geometry and React boards. Realistic draws every sign at a station from one atlas (1 draw call) and skips the old board meshes. Station facts (`station.platforms`, `signature`, `sheds`, `food`, `longestPfM`, `bankers`) come only from `docs/station-data/stations.json` via `build-network.mjs`. A platform over 600 m makes the others 600 m (`otherPfLength`; walkers use `platformSpan`). Hubs widen the scenery-free yard (`clearLeft`/`clearRight`, read by `inStationYard`). Parked trains with `coaches: 0` are a bare loco (Igatpuri bankers).
- Weather **`changing`** (L2): `game.weatherRun` (made in `resetJourney`; own `clock`, dev `offset` to skip ahead) → `SimulationDriver.updateWeather` writes `weatherRun.live` → `EnvironmentController` recomputes its target from it (≤4×/s, only when it changed). Fixed weathers must stay identical: anything that reads the weather uses `envState.fog/rain/cloud` (fixed presets: fog 0|1, cloud 0) or checks `settings.weather === 'fog'` first. Snapshot `weatherBand` (coarse) is what slow consumers (reflections) depend on.
- Setting **`people`**: `'real'` (default) | `'classic'`. Classic = exactly the old crowds (v1 material and geometry, old placement). Realistic: station builders record a floor plan (`recordFloor` in `stationBuild.js` → `floorPlans.js`) and `stationPeopleV2` places people around it; the 64 people nearest the camera are copied into ONE near `InstancedMesh` (detailed mesh, real shadows via `customDepthMaterial`) and hidden in their own crowd with `aHide` — new per-person attributes must be copied in `updateNearCrowd` too. Walker positions in JS (`localNow`) must match the shader's walk beat. Night light is `uLamp` × per-person `aStyle.w`, never a glow. **Coach passengers** (coach view) use the v2 near mesh too (`seatedCrowd` in Train.jsx; 1 draw call, as before, +1 shadow only in coach view) with seated poses `SEATED` (modes 8–12: phone, look left/right, doze, arms folded; mode 2 = hands on the lap), `squeeze` (instance z-scale) and a few cm of stagger so three to a berth don't cross arms; `people: 'classic'` keeps the v1 passengers exactly. The phone (limb 24) shows only in modes 4 and 8. The derailment staff still use v1.
- Biomes may set `kit` (the rich-scenery house/tree/worship tables to borrow); network biomes (ravines, scrub, forest, blacksoil, delta, odisha, plateau) use it. Board scripts: `REGIONAL_FONTS` in `textures.js` (deva, beng, taml, telu, orya, knda, gujr — system fonts, nothing downloaded).
- Dev only: `window.__BRS__` has `view(s, lat, h, lookS, lookLat, lookH)` (fixed camera, `view(null)` releases), `stats()` (draw calls), `updateSettings`, `cfg` — use these from a console/CDP script, never `import()` store modules (after HMR that loads a second copy of the store).

## 6. Current state

Milestones 0–6 done; milestone 7 (performance & release) partial. Six
routes (routes plan steps 1–7 implemented). Wave 1 of ENHANCEMENTS_PLAN done,
plus A1/A2/A3/A5, D1, B5 (partial), D4, the WAP-4/WCAM-1/BVZI/BCNA models, rich scenery (default), the derailment-site scenario and AI halts, the GLB ICF and LHB/Humsafar/Shatabdi/Tejas/Duronto coaches; camera plan C1 (drone Fly/Hover/Follow, camera picker, keys 7/9/Tab/G/T; 2026-12-04: 151–206 draw calls, 60 FPS on High at 30–230 m). I1/I2 (owner's-model interiors, `interior: 'model'`: 9 bays, folded middle berths, opening front-left door; 196–205 draw calls on the open line, 241–253 at NDLS) built, the default since 2026-12-22. **Bharat Network N0–N4 built (2026-12-04):** 49 hubs, 52 cited legs (7 corridors), generated legs 14–28 km, map + trips; N5/N6/N7 partly (regional scripts, biomes, station colours, termini, MSL boards, junction branch lines at 38 hubs, Highlights mode). **Living world L0–L2 (2026-12-08):** L2 Changing weather (seeded per-climate timeline, cloud layer in the sky shader, crew toasts; 0 draw calls).  reversed depth buffer (station FPS 45–54 → 58–60), coach passengers on people v2 (seated poses; 0 extra draw calls, 60 FPS), people v2 (near detailed crowd, floor-plan walkers, lamp-lit at night; +1 draw call, +1 shadow on High, +0.46 M triangles at NDLS, 60 FPS). **Station realism S0–S6 (2026-12-07):** category rules, RB signage, 11 signature stations, sheds/yards, food boards, halt looks; 146–198 draw calls at signature stations, 62–65 FPS High; on ndls-gzb Realistic 213 vs Classic 243 calls. Generated legs measured: 72–235 draw calls, 60 FPS on Low and High (also Low with CPU ×6). 167 tests pass. Rich scenery measured on an M4 (High): draw calls about the same as Classic (merged patches replace instanced boxes), +0.2–0.5 M triangles, built in 55–450 ms at route load. Measured on an M4: 46–88 draw calls, steady 60 FPS; 58–60 FPS on Low
with the CPU throttled 4×. **Re-measured 2026-12-04 (all six routes, 5 points each,
`docs/PRODUCT_AUDIT.md` §3.1): 62–281 draw calls, 0.5–4.2 M triangles; Low 60 FPS
everywhere; High dips to 38.5 FPS (Howrah–Bandel orbit) and 49.7 (Bhor Ghat orbit).**

**Known limitations and quirks** (don't "fix" these by surprise):
- **Performance pass 2026-12-09** (60 FPS on any hardware: see §2 rule 5 and the §5 bullets on presets, autoQuality, packing, audio, crowds).
  - Tests and build passed before the final edits: the Train.jsx GLB/LOD/warm-up work, the `cheapMaterials` (Lambert) path and the coach-interior wiring.
  - Those edits were checked only by reading.
  - Nothing is measured in a browser yet; re-measure draw calls and FPS (§6) before claiming gains.
  - Audible change: the synth compressor no longer chugs under the recorded one all run.
- Only tested in Chrome on macOS. Windows, Safari and Firefox unverified.
- Signals are live. Same-direction traffic exists only with Rich scenery, on Delhi, Gatimaan and some network legs
  (MT3: a goods ahead until it turns onto the slow line); elsewhere automatic signals only go to danger when an incident fails one (GR 9.02 is modelled
  for that; 15 km/h after passing with a clear view is a game assumption).
  Kavach is Full Supervision only (no Override mode).
- Incidents: caution order, failed automatic signal and ACP only — cattle and
  gates closed against the train (B5) are not done. Rules + assumptions:
  `docs/DRIVING_RULES.md` §9–10. Announcements are
  AI-spoken Hindi with reconstructed wording (no official script found); small network halts have no welcome of their own.
- D4 Doppler is applied to the AI train's rolling bed and horn; the recorded
  passby one-shot keeps the Doppler baked into the recording.
- **Boarding is partial** (player's train only; AI and parked trains never open their doors) (living-world L4). B1 (the timing,
  `game.boarding`), B2 (platform-side doors open on every coach of the player's train) and B3 (people walk off and on)
  are built; B4 (coach-view seats change) and B5 (polish) are not. LHB/ICF show only the open doorway and the leaf's edge (the
  leaf itself is inside, hidden by the body). Walkers are separate from the station crowd (nobody in it walks to the train), vanish the
  moment the right-away is given, and at the final stop alighters appear already standing aside. Only the Door camera opens the one door you stand at.
- WAP-5 has physics but no model yet (stand-in body, hidden by default). The
  WCAM-1 model is ~18.3 m (artist's proportions) vs the real 20.95 m.
- Locos may set `length` (formation uses it) and `ownRunningGear` (procedural
  bogies hidden). New GLBs are processed to the WAP-7 convention: metres, length
  along z, centred, wheels at y=0, meshopt + WebP (see ASSET_CREDITS).
- Adhesion coefficients are game assumptions (no official figures exist).
- FB12 wrong-line working rests on a secondary source (a staff blog's zonal SR 6.02, zone not named; owner accepted it 2026-12-25). The pilot's 45 s, the crossover places and the flasher's look are game assumptions. No room on Gatimaan, BPL–ET, KYN–IGP, GAYA–GMO, GMO–ADRA and single lines (a toast says so; nothing else changes). Pilot-in and the run card were checked by tests only, not in the browser.
- Single-line routes have running opposing trains only with Traffic Busy / Trunk line (FB11, one per run); on Light they wait parked in
  the crossing loop as before. No Bharat Network leg is single line.
- FB4 platform meets: 274 of 283 chosen meets appear over all routes and legs (2026-12-25; the rest, on busy legs, just never show). FB8's express leaves the world inside the destination station (game assumption); FB8 FPS not yet measured. Bankers on Bhor Ghat are physics + HUD only (not drawn).
- One diesel: the WDM-3D (player loco, 2026-12-21; as an AI train only with Traffic "Trunk line", FB3, drawn without smoke or engine sound). Its engine sound is generated in code, not a recording (idle speed, notch steps, lag and smoke amounts are game assumptions; 1,050 rpm at 3,300 hp is sourced); no dynamic brake. No WAP-5 model yet. One EMU: the 8-car Vande Bharat, white-blue or orange-grey (the 16-car set is not built; the
  white one's windows stay dark at night, the orange one's are lit). Its cab view still uses the WAP-7 cab interior (its own cab is a later phase).
  Coach view: the chair-car saloon (only the first car; the cab car's saloon is Blender-only). Measured 2026-12-17
  (M4, 60 FPS everywhere): Low 142 draw calls / 1.37 M triangles at NDLS (WAP-7 + LHB 146 / 1.70 M), High 211 / 1.92 M
  (WAP-7 + LHB 216 / 2.28 M); coach view on High 229 calls.
  Procedural stand-in for its chair cars = the LHB body in white with blue bands (Ultra Low / far / before load).
  No parked Vande Bharat trains; AI ones only with Traffic "Trunk line" (FB3). Busy traffic measured 60 FPS on Low and Medium (Howrah–Bandel, Delhi), Trunk line 60 FPS on Medium (Delhi), 2026-12-25 on an M4. Not yet measured: FPS with it on Low/Ultra Low on weak hardware. The BCNA wagon is ~16.9 m (artist's proportions) vs 14.45 m.
- Horn library `public/assets/audio/horns/horns.json` (2026-11-14): the default
  player horn is `kerala-single` (the first `kind: player` entry), with
  `rajasthan-twotone` and `india-cc0-single` (CC0, Freesound sama66, 2026-12-21; a distant recording, cleaned harder: see `horns/CREDITS.md`) in the pause-menu picker and `kerala-passing` (`distant`,
  `bakedDoppler`: no extra Doppler) for opposing trains. `horn-india.mp3` is
  only the fallback (fetched only if no library horn loads). The recordists
  don't name the loco classes. Player horns are served as lossless FLAC
  (`file`; bit-identical PCM, so the loop points stay sample-accurate) with
  the original WAV as `fallbackFile` for a browser that cannot decode FLAC;
  never replace them with a lossy format.
- The brick ICF coach and the Utkrisht and brick SLRs are **original procedural** bodies built to real
  dimensions. GLB bodies (`COACH_MODELS`) are drawn only within `COACH_MODEL_LOD_M` (150 m) of the
  camera (per-model `lodM`: the 76.5k-triangle ICF uses 100 m), with the procedural coach beyond that
  and as the fallback:
  - **ICF:** the owner's own Blender model (`stock/icf-blue.glb`), for the blue ICF and for the Utkrisht
    (its blue body and band repainted cream with a maroon stripe). Decals were exported without images,
    so they were removed (ASSET_CREDITS).
  - **LHB:** the owner's own Blender model (`stock/lhb-red.glb`). It is drawn in its own red-grey colours;
    the blue-grey (Shatabdi) swaps its red for sky blue, and Humsafar repaints its sides
    (`coachLiveries.js`, after the owner's photos); Tejas and Duronto sample painted artwork (`liveryArt.js`,
    one 2048×256 texture each, ~2.8 MB GPU, made only when that rake appears). The Shatabdi rake still uses
    the 3AC sleeper interior.
  - Brick ICF stays procedural (approximate, no lettering). All vans have generic lettering
    (no real coach numbers). All ICF SLRs share one layout; real Utkrisht SLRs also exist with another window order.
- The WAP-7 traction-motor sound is synthesized; no licence-clean recording of
  an Indian three-phase loco exists.
- The WAP-7 body texture carries real fleet numbers — see the open question in
  `docs/ASSET_CREDITS.md`.
- The wayside station building is **not Creative Commons**: Sketchfab Standard
  licence, used with the author's permission as reported by the owner
  (2026-11-15). Keep that permission in writing; if it is withdrawn, delete
  `models/station/` and the procedural building returns automatically.
- Rich scenery: signboards and wall ads use generic words only (no brands) in English + the route's script (Devanagari / Bengali / Tamil, falls back to system fonts). Animals are static. The loop line at the derailment site is scenery only (not drivable). Low-preset FPS with rich scenery not yet re-measured on a weak GPU.
- Persistence is localStorage only (settings, bests, records, school); no server yet.
- `docs/ROUTES_PLAN.md` is deleted in the owner's working copy (still in git
  history); the routes are documented in `src/game/routes/` and §3–§5 here.

## 7. Which doc to read, and when

Don't read these speculatively — each costs real context. Read on demand:

| Doc | Read it when |
| --- | --- |
| `README.md` | You need the player-facing controls table or feature list |
| `WEB_MVP_SPEC.MD` | A scope question: is this feature in or out of the MVP |
| `docs/SIMULATION.md` | Touching physics, braking or the force model |
| `docs/ROUTES_PLAN.md` | Anything about new routes, the route data model, gradients, multi-stop |
| `docs/ENHANCEMENTS_PLAN.md` | Anything about new features, new locos/stock, priorities, roadmap |
| `docs/NETWORK_PLAN.md` | "Bharat Network": India map, trip planner across metros, generated legs, station variety (plan only, phases N0–N7) |
| `docs/PRODUCT_AUDIT.md` | Product audit (2026-12-04): measured performance on all routes, the fix list P1–P13, the native mobile app plan (Unity, U0–U7), a ~45-feature catalogue vs competitors with top picks, network additions |
| `docs/CAMERAS_INTERIORS_PLAN.md` | Cameras (drone Fly/Hover/Follow, realistic + cinematic angles, director mode), free roam, and using the owner's Blender interiors/doors (C1 drone built; C2–C4, F1, I1–I5 planned, I6 cab dropped by the owner; sourced IR interior facts) |
| `docs/CAREER_PLAN.md` | Loco Pilot career (plan only, K0–K6): the real IR grade ladder, crew lobby sign-on, HOER duty limits, CMS-style A–D inspector grading, route knowledge per leg, SPAD/safety rules; cited facts in `docs/career-data/career.json` |
| `docs/STATION_REALISM_PLAN.md` | Making each network station look like the real place (S0–S6 built 2026-12-07; open items listed there): signature stations, category amenity rules, Railway Board signage, food stalls, sheds, halts; cited facts in `docs/station-data/stations.json` |
| `docs/LIVING_WORLD_PLAN.md` | Station FPS drops (measured cause: per-pixel GPU cost, shadows + log depth), people v2, D2 changing weather, D6 monsoon/dust/heat, D3 doors and boarding, C2 realistic cameras (L0–L2 built 2026-12-08; L3–L5 approved, not built) |
| `docs/NETWORK_SOURCES.md` | Checking where a Bharat Network fact (distance, station, bridge, ghat, speed) comes from; the data assumptions |
| `docs/MOBILE_DEV_PLAN.md` | Unity 6 native mobile port: shared data strategy, golden tests, folder structure, agent prompt, U0–U7 phases, touch controls, quality tiers, performance budgets |
| `docs/GENERATION_PERF_PLAN.md` | Performance and quality of world generation and drawing (plan only, 2026-12-11): measured baseline (65–166 draw calls, 0.6–1.2 M triangles at Mecheda), packed instances, HUD split, visible-span track, smaller kit vertices, near/far sleepers, Medium/High quality steps, how to measure |
| `docs/NIGHT_PLAN.md` | Making the night look better: audit of what was wrong and steps N1–N9 (built 2026-12-22; what was left out is listed at the top of the file) |
| `docs/STATIONS_ROUND3_PLAN.md` | Foot overbridge, level crossing (steps 0–3 built 2026-12-22), city platform roofs, more platforms, turnouts (steps 4–8, waiting for the owner) |
| `docs/FLEET_AND_SOUNDS_PLAN.md` | Which locos, coaches and wagons to add next, in order (F1–F9; F1, the orange Vande Bharat, and F2's diesel sound and smoke built 2026-12-23), and the checked sound recordings per loco type |
| `docs/WORLD_AND_FLEET_PLAN.md` | Track/lineside realism (ballast stones, grass, lineside furniture, more track), the Blender MCP asset pipeline, the custom rake builder, the diesel model survey, realistic trees TR1–TR6 (§7: TR1/TR3/TR5 built) |
| `docs/MULTI_TRACK_AND_TRAFFIC_PLAN.md` | Extra running lines (3rd/4th line), AI trains on them and in your direction, loop-line reception and crossovers for the player (MT1–MT2 built 2026-12-19 on Delhi; MT3–MT6 planned) |
| `docs/FEEDBACK_PLAN_2026-12.md` | Play Store feedback plan (all approved 2026-12-24; FB1–FB12 all built 2026-12-25): FB1–FB12 railway clock, timetable card, traffic density, trains at platforms, moving sun, sunrise by route, other platforms, slow line, halt loops, overtakes, single-line crossings, wrong-line working |
| `docs/CORRIDOR_VARIETY_PLAN.md` | Putting the FB features on every Bharat Network leg (V1–V7 approved 2026-12-25; V1–V6 built: coverage test, departure crossover, slow line on more legs, variety picker, free parked loop, new-player defaults): measured coverage per feature on all 104 leg directions, why runs feel the same, steps V1–V7 (coverage test, departure crossover search, slow line on more legs, variety picker, defaults, single-line corridor legs) |
| `docs/DRIVING_RULES.md` | Signals, SPAD, Kavach, VCD, adhesion, speed boards: the sourced rules and how the game implements them |
| `docs/ASSET_CREDITS.md` | Sourcing, adding or crediting any asset; the loco candidate list |
| `public/assets/audio/*/CREDITS.md` | Adding or checking a sound file |

## 8. Working agreement

- State which file(s) you intend to touch before a non-trivial change.
- Small, verifiable steps; don't produce the whole feature in one giant edit.
- `npm test` must pass. Add tests for anything in `simulation/` or `audio/
  railAcoustics.js`.
- Prefer extending `gameConfig.js` over hard-coding a number in a component.
- Prefer instancing and procedural geometry over new assets.
- Don't add a dependency without asking.

## 9. Keeping this file current

**This file is the project's context cache. A stale cache is worse than none.**
Update it in the same turn as the change — never as a follow-up — whenever:

| Change | Update |
| --- | --- |
| New or renamed file/directory in `src/` | §4 file map |
| New config export, setting, or `localStorage` key | §4 (`gameConfig` row), §5 |
| New invariant, interlock, or per-frame ordering rule | §5 |
| A known limitation fixed, or a new one introduced | §6 |
| Milestone status, test count, or measured performance changes | §1, §6 |
| New doc added under `docs/` | §7 |
| New dependency or script in `package.json` | §1 |
| A rule the owner states ("always…", "never…", "I prefer…") | §2 |

Keep the edit proportional: usually one table row or one line. Don't let this
file grow into a second README — it is an index and a rulebook, not a manual.
If a section gets long, move the detail into a `docs/` file and link it in §7.

When the owner says **"update CLAUDE.md"** or **"refresh the context doc"**,
re-verify §1, §4, §6 against the actual tree (`git log` since the date at the
top, `npm test`, `find src -type f`) and restamp the date.
