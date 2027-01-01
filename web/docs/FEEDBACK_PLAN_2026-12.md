# Player feedback plan (December 2026): tracks, traffic, clock, day and night

Status: **approved by the owner 2026-12-24 (all of FB1–FB12). FB1–FB6 built 2026-12-24, FB7–FB12 2026-12-25 (all built).** Drafted 2026-12-24. For the **web game** (`web/`) only (owner, 2026-12-24).
Each feature below needs the owner's yes or no before work starts, easiest first (CLAUDE.md §2 rule 9).
New systems go behind a setting whose default is today's behaviour (rule 3).

The player feedback, from the Play Store:

1. The train always runs on the same track (the leftmost one) on every route, so all routes feel the same.
   Players want different tracks, track changes through crossovers, and trains passing, overtaking and standing at platforms.
2. Too little traffic. Players want more, like a real railway.
3. An in-game clock and a train timetable.
4. A day/night cycle that runs on its own, based on the route and the time of the journey.

Railway rules are in §3, each with its source. Anything without a source is marked **game assumption**.

---

## 1. What already exists, and what is really missing

### 1.1 Tracks and track changes (feedback 1)

**Already there**
- Double lines everywhere except Konkan, Pamban and the single-line network legs: `main` (the player, up direction) and
  `down` 5.3 m to its right (`world/trackLayout.js`).
- MT1: 3rd and 4th running lines on stretches of Delhi, Gatimaan, Howrah–Bandel, Bhor Ghat and 89 of 104 network leg
  directions (`routes/extraLines.js`, `EXTRA_LINE`: up slow at +9.0 m, down slow at −14.3 m). Rich scenery only.
- MT4a: the player's train can follow a path other than the main (`trackLayout.playerLine`, `playerPath.diversions`).
- MT4b/c: **loop reception at the destination only**, in half the Rich-scenery runs (`simulation/reception.js`,
  `RECEPTION.chance` 0.5): up main → crossover → down main → loop beside platform 3 or 4, 30 km/h (game assumption).
  Crossovers are drawn at every station with down-side loops.

**Why players see "always the leftmost track"**
- The player always starts at platform 1 on the up main, and stays on it all the way. The only track change is
  the arrival into a loop, which happens in half the runs, in the last kilometre.
- Driving on the left-hand line of a double line is correct: Indian Railways uses left-hand running (§3.1).
  So the fix is not to move the player off the left line at random, but to give the reasons real trains change track:
  leaving from another platform, a loop at a halt to be overtaken or to cross, the slow line on a quadruple stretch,
  and (rarely) the wrong line during a block.

**Really missing**
- Departing from any platform other than PF1.
- Loops at intermediate halts on double lines (the classic routes' halts and the network legs' wayside and country
  halts have none), so the player can never be put inside one on the way.
- Being overtaken (MT4d): no train ever passes the player from behind.
- Running on the up slow line of a quadruple stretch.
- Single line: the opposing train is always already parked in the loop; the player never takes the loop to cross.
- Open-line crossovers and wrong-line working (MT5).

### 1.2 Traffic (feedback 2)

**Already there**
- Classic double-line routes: 3 AI trains on the down main (`aiTrains`, e.g. Delhi: an ICF express, an LHB Rajdhani,
  a BOXN goods), some with halts (`haltAt`, Howrah–Bandel's local).
- Generated network legs: 3 down-main trains (express, goods, passenger with halts) on double legs, none on single legs.
- MT2: one train on each extra line (`extraTraffic`), both directions; MT3: a goods ahead of you on your own line on
  Delhi, Gatimaan and 16 leg directions, which holds your signals until it turns off.
- Parked rakes (2 per double-line route, bankers at Igatpuri), crossing trains parked in loops on single lines,
  track machines (A5), and a derailment-site scenario.
- AI trains take part in signalling, close level crossings, sound their horn, have the pass-by sound with Doppler and the D4 dust.

**Really missing**
- Density: about 3–6 moving trains a run, all timed from the start and all appearing only out of sight (`stepAiTrains`:
  ≥ 2.5 km away). On a real busy double line you meet a train every few minutes (§3.9).
- No up-direction trains on the up main except the MT3 goods ahead (nothing comes up behind you, nothing departs the next station ahead of you).
- No AI train is ever standing at a platform when you arrive or leaving while you watch, except by chance.
- No moving trains at all on single-line routes.
- AI types are limited to ICF, LHB and BOXN behind a WAP-7 or WAG-9: no Vande Bharat, no WDM-3D, no EMU/MEMU as AI.

### 1.3 Clock and timetable (feedback 3)

**Already there**
- `routes/timetable.js` `computeTimetable`: a working timetable for every run (ideal run + 15 % margin + 30 s, rounded to 15 s).
- The HUD shows the next stop's due time, late/on time (`HUD.jsx` `hud-service__due`), the route spine shows due times,
  and the run card shows lateness per halt. **All these times are a stopwatch since the start (mm:ss), not a time of day.**
- The HUD clock pill (`hud-clock-pill`) shows the elapsed time, also a stopwatch.
- `TIME_OF_DAY[...].clock` (`world/environment.js`) already holds a start time for each lighting preset (07:10, 13:00,
  17:50, 22:15) but **nothing uses it**.
- Bharat Network trips have a real clock that carries over from leg to leg (`network/trip.js`, `clockMin`, "Day 2 · 03:40"),
  used only to pick the lighting preset of the next leg.
- Platform clocks are drawn in the station sign atlas at a fixed 10:10 (`world/stationSigns.js`).

**Really missing**
- A time of day on screen while driving (HH:MM:SS), and timetable times as clock times.
- A timetable the player can open: station, booked arrival and departure, actual, late or early.
- A train number and name for the player's train.

### 1.4 Day and night (feedback 4)

**Already there**
- Four fixed lighting presets (morning, afternoon, evening, night), chosen in settings; changing it blends over ~2 s.
- A full night look with Rich scenery (NIGHT_PLAN N1–N9): lit stations, headlights, window glow, sky glow.
- Network trips pick the preset of each leg from the trip clock (`timeOfDayAt`).
- L2 changing weather already runs on its own clock (`game.weatherRun`), so moving the environment during a run is a known pattern.

**Really missing**
- The light never changes during a run: the sun does not move, dusk never falls while you drive.
- Sunrise and sunset do not depend on where you are or the season (Guwahati gets dark about an hour before Mumbai).
- No dawn or dusk preset between the four: going from evening to night would jump.

---

## 2. Features, easiest first

Effort: S = a day or less, M = a few days, L = a week or more. Performance numbers are estimates until measured on
**Medium** (memory: test on Medium) with `__BRS__.stats()`; every feature is measured before and after.

### FB1 · Railway clock in the HUD — S

**Built 2026-12-24.** `simulation/railClock.js` (+4 tests), `game.railClock` (start, played) set in `resetJourney`, ticking in
SimulationDriver; snapshot `clock`; HUD pill shows `HH:MM:SS` when Settings → "Railway clock" is ticked (`clockDisplay: 'time'`,
default `'stopwatch'`), with the time since departure in its tooltip. Changing the lighting preset mid-run sets the clock to that
preset's time. Checked in the browser on Medium (07:10 start, wrap past midnight, mid-run change to night, setting checkbox;
no console errors). Not checked in the browser: the start time on a Bharat Network trip leg (unit-tested only).

**What the player sees.** The HUD clock pill shows the time of day in 24-hour form (e.g. `07:14:32`) instead of a stopwatch.
The start time comes from the lighting preset (07:10, 13:00, 17:50, 22:15, already in `TIME_OF_DAY`) or, on a network trip,
from the trip clock. The run's elapsed time moves to the pause menu and run card, where it is today. A setting
`clockDisplay: 'stopwatch' | 'time'` keeps today's stopwatch as the default until the owner says otherwise.

**Files.** `world/environment.js` (start clock), new pure `simulation/railClock.js` (`clockAt(startSec, elapsed)`, `formatRailClock`),
`state/gameStore.js` (snapshot field), `ui/HUD.jsx`, `ui/SettingsPanel` (setting).

**Rules.** Indian Standard Time and the 24-hour clock (§3.2).

**Performance cost.** None: one string in the existing ~10×/s snapshot.

**Tests.** `railClock.test.js`: start + elapsed, wrap past midnight, network trip clock in minutes → seconds.

### FB2 · Timetable card and train number — S

**Built 2026-12-24** (owner's choices: right-away waits for the booked time when the clock is on; real number format).
`simulation/runTimetable.js` + `simulation/trainNumber.js` (+8 tests); `game.timetable`; `ui/TimetableCard.jsx`.
- Opens with **J** or by clicking the due time in the next-stop panel. A toolbar button would have pushed Esc onto a third row,
  so the toolbar stays at 10 buttons.
- Booked origin departure: the first whole minute at least 60 s after the start (**game assumption**).
- Numbers follow the format on Wikipedia, "Train numbering in India" (rev. 1392250927, citing IRFCA faq-number, which refused the read):
  ICF → 1Z###, red LHB → 12R##, Humsafar/Tejas/Duronto → 22R##, Shatabdi → 120##, Vande Bharat → 26R##, goods → no number.
  The last digits come from a hash of the route id, so a number can match a real train (e.g. Howrah–Bandel red LHB gets 12372).
- With the railway clock on, a passenger train early at a halt has its dwell raised to the booked departure (GR 4.02), with a toast.
  Goods trains and the stopwatch mode keep the plain dwell. Scoring is unchanged (still running time since departure).
- Checked in the browser on Medium (Howrah–Bandel): card, number, early arrival at Belur → right-away at 07:16:05, actual times
  recorded, stopwatch mode unchanged, stops list in clock times. Not checked: a full drive with the real wait, and a network leg's zone digit.

**What the player sees.** A **Timetable** button (and key) opens a modal (no clutter on the HUD) with the train number and
name, each station's booked arrival and departure in clock times, the actual times so far, and late/early in colour.
The HUD's "next stop due" and the route spine switch to clock times when FB1's `time` display is on.
Train numbers are **game numbers** that follow the IR scheme (first digit gives the type of train; §3.3), never a real train's number.

**Files.** `routes/timetable.js` (clock times from the start clock), `simulation/journeyManager.js` (actual times already in
`stopResults`), new `ui/TimetableCard.jsx`, `ui/HUD.jsx`, `ui/RouteSpine.jsx`, `config/gameConfig.js` (train numbers per consist type).

**Rules.** Working timetable (GR 4.07, 4.08(2)), and GR 4.02: no passenger train leaves before its advertised time (§3.3). The game
already penalises leaving before the right-away. Leaving before the booked time would add a run-card line, not a new penalty, unless the
owner wants one. The guard's right-away could also wait for the booked time. That is a choice for the owner, because on a run that is
early it means standing still.

**Performance cost.** None while closed; the card is plain DOM.

**Tests.** Timetable → clock-time conversion; train-number scheme (digits, type digit) per consist.

### FB3 · Busier double lines: traffic density setting — M

**Built 2026-12-24.** `simulation/trafficGraph.js` (+6 tests), `aiTraffic.js` (`follow`), `buildRoute.js` (`route.plannedTraffic`),
Settings → Traffic: Light (default, exactly the route's own trains) | Busy | Trunk line (`traffic: 'real'`).
- **What differs from the plan above.** The planned trains live in `route.plannedTraffic`, not in `aiTrains`, so 'light' and the mobile
  golden data stay exactly as before. "Follow with signals" is a 150 m gap behind the train ahead plus "wait to appear until the start
  is clear" (`FOLLOW_GAP_M`), not real block signals for AI trains (game assumption). The level is fixed per run (Train.jsx builds the
  vehicles for it); changed during a run it applies to the next one. Low caps Trunk line to Busy, Ultra Low to Light.
- **Mix (game assumptions).** Busy: a departure every ~4 min (±30 %), 35 % goods (WAG-9 + 30–40 BOXN), else blue ICF, red LHB, blue LHB
  chair cars or an ICF passenger train calling at every halt. Trunk line: every ~2½ min, half goods, plus WDM-3D + ICF and the 8-car
  Vande Bharat (with its rear driving car). One train of each level is already running, out of sight, when the run starts.
  Goods trains stop at the origin's outer (platform end + 400 m), passenger trains at its down platform; a train that has arrived
  leaves the line once the player is 2.5 km away.
- **Detail cap.** On Busy / Trunk line only the 2 AI trains nearest the camera get their GLB models; the rest are procedural.
- **Checked.** Every classic route and all 104 network-leg directions, both levels, run their whole timetable in a node run with no
  two trains closer than 150 m and no train stuck (a scratch check; the test covers the classic routes). **Correction 2026-12-25:** the
  first scratch run built Delhi in place of every leg (upper-case leg ids fall back to the default route). Re-run on the real legs:
  worst gap 150 m, no train ever halted on the line; 510 of 3,096 trains never appear because the player is already close to where
  they would start (by design). Browser (Medium, muted):
  Delhi Trunk line = 10 down trains (3 own + 7 planned), the planned goods drawn on the down line (142 draw calls, 1.39 M triangles);
  Gatimaan's AI Vande Bharat drawn with both driving cars (136–145 calls). FPS measured later (with FB4): Howrah–Bandel on Busy,
  Medium, 60.3 FPS, worst frame 18 ms, 172–199 draw calls, 1.1–1.66 M triangles. Trunk line FPS and a long drive watching trains
  bunch are still not checked.

**What the player sees.** Setting `traffic: 'light'` (today's trains, the default) `| 'busy' | 'real'`. Busy and Real add
more trains on the down main from a seeded train graph: expresses, goods, passenger trains with halts, and on Real a
Vande Bharat and a WDM-3D-hauled train as AI. They follow each other with signals (they already occupy blocks), so
you see them bunch behind a slow goods. Headways never shorter than the signals allow.

**Files.** New pure `simulation/trafficGraph.js` (makes the extra `aiTrains` from route length, stations, line speed and a seed),
`routes/buildRoute.js` and `network/generateLeg.js` (call it), `simulation/aiTraffic.js` (more trains, no logic change),
`components/Train/Train.jsx` (vehicle list built for the bigger list), `config/gameConfig.js` (AI consists).

**Rules.** A real double line has about 60 trains each way a day (§3.9), about one every 15–25 minutes, which on a 20-minute run
is roughly what the game shows today. `busy` and `real` therefore **compress time (game assumption)**, as the routes already compress
distance. `real` uses the mix of a saturated trunk section (about half goods). The settings text says so. The exact graph is a game assumption.

**Performance cost.** This is the risk. Each AI train in view costs about +8 draw calls and up to +0.5 M triangles
(MT2 measurement: 4.3 → 8.3 ms render with a local alongside). Mitigations, built in this feature:
at most 2 AI trains drawn in full detail at once (the rest procedural, as the loco LOD already does beyond `locoModelLod`),
trains beyond the far plane take no slot (already true), Low preset caps at `busy`. Target: no frame drop on Medium.

**Tests.** `trafficGraph.test.js`: same seed → same graph; `light` → exactly today's `aiTrains` (golden, so nothing changes by default);
no two trains closer than one block at departure; every train fits its stop.

### FB4 · Trains at platforms when you arrive and leave — M

**Built 2026-12-24** (owner's choices: on with Busy / Trunk line, no new setting; leaves while you stand; about half the halts;
origin skipped; plus a destination meet, because only 4 halts in the game have a stop: Khandala, Belur, Shrirampur, Chandannagar).
`trafficGraph.js` `planMeets` / `MEET`, `aiTraffic.js` (`standing`, `dwellAt`, `approachBlocked`, `meetPending`), +4 tests.
- **Halts.** One meet train per halt (fixed per route, so its vehicles are built at load), about half chosen each run (Busy 50 %,
  Trunk line 65 %, at least one). It appears standing at the down platform while the player is 2.5–4.5 km away and out of sight
  (or at the start of the run if the halt is that close), and leaves 8–14 s after the player stops there, or 3 min after the
  player's booked arrival, so it never blocks. A passenger meet calls at the halts beyond. Sized to fit the platform.
- **Destination.** The same train stands at the destination's down platform and pulls out when the player is 1 km away, passing
  the player on the way in (the run ends as the player stops, so "while you stand" cannot be seen there).
- **Priority and safety.** A meet does not appear if a train coming up behind could not stop 150 m short of it, and trains that
  would start behind a meet waiting for its moment hold back, so its platform is clear (without this, Delhi's destination meet
  never appeared on Trunk line). Standing or slowly pulling-out meet trains give no pass-by sound or pressure thump.
- **Checked.** All routes and legs, both levels: 218 of 219 chosen meets appeared and no two trains came closer than 150 m
  (scratch run). **Correction 2026-12-25:** that run built Delhi in place of every leg. On the real legs **224 of 283 chosen meets
  appear** (no train closer than 150 m): most misses are destination meets with Trunk line traffic, some halt meets. A missed meet
  simply never shows (the platform stays empty). **Fixed 2026-12-25:** the cause was down trains still running through the meet's
  station for the whole 2.5–4.5 km window. A meet now appears as soon as its platform is clear once the player is within 6 km
  (`MEET.leadM` 1.5 km), and trains that would start behind it hold back from 6 km (`MEET.holdM`). Result: **274 of 283** meets appear,
  nearest gap still 150 m; the player passes 8–10 % fewer running trains on the way (a meet standing longer holds up the trains behind
  it). The 6 km and 1.5 km are game values; a new test runs 5 busy legs on both levels with every meet appearing. Browser (Medium, muted, Howrah–Bandel Busy): Belur's meet stood at the platform, the player stopped at 15 s,
  it pulled out 10 s later (screenshot); the destination meet (switched on by hand) pulled out with the player ~1 km away and
  passed at 67 km/h; 60.3 FPS, worst frame 18 ms, 172–199 draw calls. **Assumptions:** all timings above.

**What the player sees.** At halts, a down train is often standing at the opposite platform as you run in, its doors
closed, then it leaves while you stand there (or arrives while you dwell). At the origin, a train departs from the next
platform just before or after you.

**Files.** `simulation/aiTraffic.js` (a train can start `standing` at a halt with a departure time worked out from the
player's booked arrival from `computeTimetable`), `simulation/trafficGraph.js` (FB3), `routes/buildRoute.js`.

**Rules.** None new: the AI already obeys signals and limits. Timing the meet to the player's booked time is a **game assumption**.

**Performance cost.** Same as one more AI train in view while at the station (+8 draw calls). Parked rakes
already cost the same and are proven at 60 FPS on Medium.

**Tests.** A train timed to the player's booked arrival is at the platform when the player arrives on time,
and still leaves (never blocks) if the player is very late.

### FB5 · The sun moves during the run — M

**Built 2026-12-24.** Settings → Day and night: Off (default, unchanged) | Real time | Fast (10×). `world/environment.js` `TWILIGHT`
(dawn, dusk), `DAY_KEYS`, `timeAtClock`, `nightAt`, `skyKeyAt`; `simulation/railClock.js` `skyClockAt` (`game.sky`); +4 tests (`world/dayCycle.test.js`).
- **Differences from the plan above.** The light has its own sky clock (`game.sky`), because Fast must not speed up the railway clock
  and the timetable; with Fast the HUD clock and the sky disagree by design. Night holds 19:30–04:45 (keys: 04:45 night, 05:45 dawn,
  07:10 morning, 13:00 noon, 17:50 evening, 18:45 dusk, 19:30 night); all are game assumptions until FB6 places them by the real sunrise
  and sunset. The target is refreshed every 20 s of play (Real) or 5 s (Fast = 50 s of sky), not every 10 s.
- **Also follows the cycle.** Reflections re-bake when the look's key changes (`skyKey` in the snapshot), the GR 9.02 "waited 2 minutes
  (night)" toast reads the light (`envState.timeKey`), and the audio's day/night sounds already did. Incident planning still uses the
  starting preset (the light at the start of a run).
- **Known.** The key light swings from the low sun to the high moon at dusk and back at dawn (up to 3.4° a minute, while it is dim);
  at dawn its disc can be seen rising as a pale moon. Changing a lighting preset mid-run moves the sky clock to that preset's time.
- **Checked.** Golden test: at each preset's own clock the day cycle equals that preset exactly; no step over 0.02 night / 0.06 sun
  between neighbouring minutes. Browser (Medium, muted, Delhi, Fast): Evening 17:50 → dusk 18:49 (purple sky, lit windows, first stars)
  → night 19:41; Night preset → dawn 05:36 (pink sky); 60.3 FPS during a blend, worst frame 17 ms, 155 draw calls. The play time was
  moved forward by hand (not watched in real time).

**What the player sees.** Setting `dayCycle: 'off'` (today, the default) `| 'real' | 'fast'`. With `real`, the light follows the
FB1 clock: a run started at 17:50 ends in dusk; one started at 05:30 sees the sunrise. `fast` runs the sky 10× quicker
(a **game assumption**, for players who want to see the change on a 20-minute run). Two new keyframes, dawn (~05:45)
and dusk (~18:45), sit between the four presets so evening → night never jumps.

**Files.** `world/environment.js` (keyframes + `environmentAtClock(sec)` that blends neighbouring presets; at a preset's own time it
returns exactly that preset), `components/Environment/Atmosphere.jsx` (EnvironmentController takes the target from the clock),
`SimulationDriver.jsx` (clock), settings UI.

**Rules.** GR 1.02 defines night as sunset to sunrise. The headlight rules (GR 4.14) apply at night and in poor visibility (§3.7).
The night look's lamps follow the same blend.

**Performance cost.** About 33 components subscribe to environment changes and run only during a transition.
A sun moving every frame would wake them all the time, so the target is recomputed **every 10 s of game time** and blended over 2 s,
as weather changes are today (≤ 4×/s). Shadows already re-render every frame (they follow the camera), so a moving sun costs nothing there.
Target: unchanged frame time on Medium between transitions; measure during one.

**Tests.** `environmentAtClock` at each preset's own clock = that preset (golden, so fixed modes stay identical);
values change smoothly (no step bigger than a threshold between neighbouring minutes); night 1 at midnight, 0 at noon.

### FB6 · Sunrise and sunset by route and season — M

**Built 2026-12-24.** With Day and night on, Settings → Date: Today's date (default) | Winter 21 Dec | Spring 21 Mar | Summer 21 Jun |
Monsoon end 21 Sep (owner's choice). New `world/sunPosition.js` (NOAA equations: `sunPosition`, `sunTimes`), `world/skyPlace.js`
(`placeFor`, `GAME_DATES`, `skyPlaceFor` → `game.skyPlace`), hub `lat`/`lon` from `docs/network-data/coords.json` via `build-network.mjs`
(only lat/lon changed in `indiaNetwork.js`, checked), `environment.js` `REF_SUN`, `NORTH_OFFSET_DEG`, `refClockAt`; +4 tests.
- **Sources.** Coordinates: Wikidata, P5696 (IR station code) → P625, fetched 2026-12-24 for all 49 hubs and the classic routes' end
  stations (Jhansi under its old code JHS); recorded in `docs/NETWORK_SOURCES.md`. Equations: NOAA Solar Calculator (§3.10). Test
  reference times: sunrise-sunset.org API for New Delhi, Howrah, Chennai, Mumbai (5 cases, all within 2 min).
- **Game assumptions.** A route's sky is at the midpoint of its two end stations (a network leg: of its two hubs). The FB5 looks are
  mapped onto the real day: sunrise → 05:38, solar noon → 12:15, sunset → 18:55 of the FB5 day (night stretched between). The routes have
  no compass, so the game's azimuth = real − 140° (the morning sun stays near where the Morning preset had it). The player's local date
  stands for the date in India.
- **What changes.** By day the key light is the real sun (height and direction; at least 1.5° up), handing over to the moon through
  twilight. With Day and night off, nothing changes; a route without a place (lessons) keeps the FB5 day.
- **Checked.** Browser (Medium, muted, Real time, Winter, Evening 17:50): Howrah (sunset 16:57) already night with lit windows; Bhor Ghat
  (sunset 18:05) a dusk sky. Summer picked mid-run moved Bhor Ghat's sunset to 19:16 at once. 60.3 FPS, worst frame 18 ms, 89–94 calls.

**What the player sees.** With FB5 on, the times of sunrise and sunset and the sun's direction depend on where the route is
and the date: Guwahati and Howrah get dark earlier than Mumbai or Goa, winter evenings are short. A **game date**
(default: today's date) is set in settings.

**Files.** New pure `world/sunPosition.js` (NOAA solar position: elevation and azimuth from latitude, longitude, date and IST),
`docs/network-data/*.json` + `scripts/build-network.mjs` (cited hub coordinates; never hand-edited in `indiaNetwork.js`),
each classic route gets one location (the real place it is inspired by), `world/environment.js` (keyframes placed by the real sunrise/sunset).

**Rules / sources.** NOAA Solar Calculator equations (§3.10). Hub coordinates must be cited (Wikidata/Wikipedia coordinates, recorded in
`docs/NETWORK_SOURCES.md`); the classic routes' locations are labelled **game assumption** (fictional routes inspired by real lines).

**Performance cost.** None: a few trig calls every 10 s.

**Tests.** `sunPosition.test.js` against NOAA's published sunrise/sunset for 2–3 cities and dates (within 2 minutes);
golden: FB5 without coordinates gives the same keyframes as before.

### FB7 · Leave from a different platform — M

**Built 2026-12-25.** Settings → Departure platform: Platform 1 (as before, default) | Varied (owner's choices 2026-12-25: a setting
off by default; loops only, never platform 2 beside the down main; the starter stands beside the player's loop).
- `simulation/reception.js`: `DEPARTURE`, `departureAvoid` (adds the fans of extra running lines), `departureCrossoverSpan` (just beyond
  the last down-side loop turnout, null if it would foul anything, ≥ 1.5 km before the next station), `planDeparture`, `departurePathOffset`,
  `departureLimit` (30 km/h from the platform over the points), `divergePoints`. `world/trackLayout.js` builds the exit crossover
  `xo-dep-<origin>` (Rich scenery, drawn like the MT4 crossovers, so it shows at every double-line origin even with the setting off).
- Store: `planPlayerDeparture` before `newTrain()` (`game.departure`, player path from the loop, `game.pathJoints` = both crossovers'
  turnout joints for the wheel sound). Frame loop: platform side, guard on the loop's platform, a start toast; an oncoming train within
  1.2 km of the crossover holds the starter; once the train moves off under a clear starter the route is locked and down trains stop
  150 m short of the crossover (`stepAiTrains` `holdAt`) until the whole train is on the up main.
- Signals (§3.8, also for the MT4 reception): the last signal before a diversion shows at most Caution with a junction route indicator
  (five white lamps rising to the side the route turns; `sig.indicator`), so the one before shows at most Attention. Signals.jsx moves the
  origin starter beside the loop for the run (left, or right if the next track is under 2.6 m away: game values), 0 extra draw calls.
- Fixed on the way: Train.jsx cached vehicle poses by distance only, so a restart at the same spot kept the old track; poses now reset on
  every new run.
- **Where it happens.** Free down-side loops at double-line origins: New Delhi, Karjat and Mathura use PF 4 (their T3 holds a parked rake);
  Howrah has none free; single lines none; network hubs PF 4–6. Checked by test on every classic route and all 104 leg directions (the
  test first built Delhi in place of every leg; fixed 2026-12-25, and it passes on the real legs).
- **Checked.** 304 tests. Browser (Delhi, Medium, muted): the train stands on loop T4 beside PF 4 with the parked rake on its left, the
  starter shows yellow + indicator, the rake crosses diagonally to the up main (top view); 60.3 FPS, worst frame 18 ms, 143–189 calls.
  Not seen in the browser: the GZB home showing Caution + indicator (held red at the time; covered by a unit test); a down train held short.

**What the player sees.** At origin stations with platform loops, some runs start at platform 2/3 or 4. The starter signal
shows a route indicator, the train runs over the crossover at the points speed, then onto the up main. Doors, guard and
boarding walkers are on the right platform. An oncoming down train near the crossover holds your starter.

**Files.** `simulation/reception.js` (a `planDeparture` mirror of `planReception`), `world/trackLayout.js` (`playerPath.diversions`
already supports it; a crossover at the departure end), `SimulationDriver.jsx` (`platformsOf`, signal hold), `simulation/journeyManager.js`
(start position), `audio/railAcoustics.js` (crossover joints, as reception does), `components/Environment/Signals.jsx` (route indicator lamps).

**Rules.** Junction-type route indicator for a diverging route above 15 km/h (IRISET S1 para 7.15). 30 km/h over the crossover
(IRFCA faq-pway for 1 in 12 turnouts; no official RDSO text found, §3.4). Also fixes the gap in §3.8: for any diversion, including today's
destination loop, the signals show at most Attention / Caution.

**Performance cost.** 0 draw calls for the crossover (merged into track meshes, as at the destination); the route indicator
is a few lamp instances (+0–1 draw call).

**Tests.** `reception.test.js`: departure plan only where a free loop exists, never when a parked rake is there, crossover clear of
level crossings/bridges; the player offset is continuous. Golden: with the setting off, start position and path unchanged.

### FB8 · Run on the slow line through quadruple stretches — M/L

**Built 2026-12-25.** Owner's choices (2026-12-25): one setting, FB7's row renamed **Routing: As before / Varied** (key `departure`, so a
saved choice carries over; FB9 will use it too); an express **always** overtakes; **30 km/h** over the points (IRFCA faq-pway, §3.4);
the player's signals on **their own posts beside the slow line**, the main keeping its own.
- `simulation/slowLine.js` (pure, +test): `planSlowLine` picks an up slow line ≥ 2 km on about half the Varied runs (clear of the run's
  departure/reception crossovers; a signal between the start and the points); `slowLineLimits`, `slowLineJoints` (heel and crossing
  nose at both turnouts, for the wheel sound), `expressSpans`, `overtakerDef`, `spawnExpress`.
- Signals: the last signal before the points shows Caution with the route indicator lit to the left (FB7 `divergePoints`). Each up signal
  on the stretch becomes the player's signal, drawn left of the slow line; the main's own post stays and shows `ghostAspect` (the express
  in its block: red, then the usual chain). An exit signal is added for the run (`addRunSignal`, ids after the route's) unless a signal
  already stands within 400 m of the end of the slow line. It stays at danger until the express's rear is past the junction (and its block
  is clear), so a quick player waits there (toast). Beyond the junction the express occupies the player's line ahead (MT3 `aheadSpans`).
- The express (red LHB, WAP-7, 16 coaches, 110 km/h; `game.extraAi[EXTRA_TRAFFIC.length]`, drawn on the main by Train.jsx) appears
  2.6 km behind, already at speed, once the player's whole train is on the slow line, or stays out if the player is already within
  300 m of the exit. Up trains on that slow line and the MT3 goods that start on the main ahead are left out of the run.
- **Game assumption:** almost every slow line ends ~1.4 km before the destination, so the express runs on into the destination station
  on the main and leaves the world once its whole train is inside it (~2.3 km ahead of a player held at the exit). Elsewhere it leaves
  1.2 km short of the next station. The chance, the 2.6 km, 110 km/h and the exit position are game values.
- **Where it happens.** Delhi, Gatimaan, Bhor Ghat or Howrah–Bandel where a stretch qualifies, and 53 of 104 network-leg directions
  (test on all of them).
- **Checked.** 313 tests (9 new, including a run where a quick player waits at the exit and only joins the main behind the express).
  Browser (Medium, muted; the pane was hidden, so ~1.5 frames a second, express moved by hand): Delhi: the 0.92 km signal yellow + route
  indicator (screenshot), the train on the slow line (offset 9.00 m) with the express beside it on the main (screenshots from behind and
  the cab), the player's post at 4.12 km yellow and the main's post red; exit red until the express was past the home block, then yellow,
  then YY once the express left at Ghaziabad. AGC → NDLS (existing signal as exit): same. 84–125 draw calls, no console errors.
  **FPS not measured** (hidden pane).

**What the player sees.** On some runs, at the start of a 4-line stretch, your signal routes you onto the up slow line
(9 m to the left), you run beside the main for a few km, and a faster train may pass you on the main, then you rejoin.
Since the slow line is on the left, this is also where the player sees the main from the "other" side.

**Files.** `routes/extraLines.js` (a per-run choice, own random stream so the layout does not move), `world/trackLayout.js`
(a diversion along `EXTRA_LINE.up`), new signals on the up slow line (`buildRoute.js`, signalling), `simulation/aiTraffic.js`
(an up express on the main that overtakes you), `simulation/kavach.js` and HUD limits for the turnout speed.

**Rules.** Route indicator and turnout speed (§3.4); a slow train being overtaken on a parallel line is normal practice (§3.5).

**Performance cost.** Signals on the slow line: a few instances (0 extra draw calls). The overtaking express: +8 draw calls while beside you.

**Tests.** Diversion follows `extraOffsetsAt` exactly; signals on the slow line only show the player's own block; the overtaking
train never occupies the slow line; MT3's goods-ahead runs keep working.

### FB9 · Loops at intermediate halts, and being sent into one — L

**What the player sees.** Some intermediate stations get a loop (the network legs' bigger wayside stations, and one halt per
classic double-line route). On some runs the home signal takes you into the loop to stop there, and you leave over the
crossover at the other end.

**Files.** `routes/stationLayouts.js` (a "wayside with loop" layout), `network/generateLeg.js` (which halts get it, seeded),
classic route files (one halt each), `simulation/reception.js` (reception at any halt, departure from it: FB7 reused),
station builders for the extra platform face, `routes/validateRoute.js` + `extraLineProblems` checks.

**Rules.** §3.4 and §3.8 (stop short of the loop starter). Which halts have loops is a **game assumption** unless sourced from
station data (`docs/station-data/stations.json`).

**Performance cost.** A little more track and a platform face at those halts (merged meshes, ~0–2 draw calls).

**Tests.** Every leg and route still passes `validateRoute` both ways; loops clear of bridges and level crossings; train fits the loop.

**Built 2026-12-25.** Owner's choices: the loop goes **behind platform 2** (PF 2 becomes an island; you cross the down main in and out),
drawn **only with Routing: Varied** (and Rich scenery), **about half the runs, one halt per run**, at **every halt with room**.
- `simulation/haltLoop.js` (pure, +6 tests): `haltLoopSites` puts a loop 1.78 m behind PF 2's back edge (lat −14.86) at each intermediate,
  non-junction station of a double line: entry crossover 60 m past the home signal (130 m long), loop from 40 m before the platform to 20 m past
  the starter, exit crossover 20 m after that. A halt is skipped if the loop or its crossovers would touch a level crossing, bridge, tunnel,
  a 3rd/4th line, a neighbouring station (800 m), if another up signal sits between the starter and the exit, or (owner, 2026-12-25, after
  seeing Khandala) if the **ground beside the loop is not level with the track** (±0.15 m): on the ghat the loop was half buried and looked
  wrong, so Bhor Ghat has no halt loop now. Result: 198 loops over all routes and legs, 129 at stops.
- `planHaltLoop`: with Routing Varied, 50 % of runs pick one stop whose loop the train fits (rear clear of the fouling point), away from the
  departure, a derailment site or a failed signal. The home shows Caution with the route indicator (left), the starter Caution with the
  indicator (right) after the right-away; 30 km/h from the entry points until the rear clears the exit; 12 turnout joints for the sound.
- Down trains: while your route over a crossover is set (from 1.5 km before the signal, or once you pass it) a down train is held 30 m short
  of it, and a down train near the crossover keeps your signal at red (`crossingBusy`, `crossingHold`, `stepCrossing`).
- Drawn as one more line in the merged track meshes (0 extra draw calls, measured 76–77 at Faridabad both ways); wider OHE portals over the
  loop; the halt's starter moves beside the loop for that run; the guard stands on the island.
- **Game assumptions:** which halts have loops (all with room), the name "PF 3", the 60/130/20/40 m layout values, 1.5 km lock distance,
  30 m hold, 50 % chance, the level-ground tolerance.
- **Checked in the browser** (Medium, muted): Faridabad on New Delhi → Agra — loop and both crossovers drawn on level ground, path −14.86 m
  at the platform, home yellow + indicator, stop and dwell with doors on the island side, starter yellow + indicator after the right-away,
  both crossings locked then cleared; with Routing "As before" no loop geometry at all. No console errors. Not watched: a down train
  actually held at a crossover (unit test only), and a full drive in real time.

### FB10 · Being overtaken while you wait in the loop (MT4d) — L

**What the player sees.** "You are going into the loop to let the Rajdhani pass." You stop in the loop, an express comes up
behind you on the main and roars past, then your starter clears. The HUD shows why you are waiting.

**Files.** `simulation/aiTraffic.js` (an up train on the main from behind the player, appearing out of sight and timed to catch up),
`simulation/signalling.js` (loop starter held until it has passed + a margin), `SimulationDriver.jsx`, HUD toast.
Needs FB9 (or the destination loop, for a pass at the terminus).

**Rules.** Precedence (§3.5); the margin after the express clears is a **game assumption**.

**Performance cost.** +8 draw calls while it passes.

**Tests.** The express always passes before the starter clears; the wait is bounded (never minutes; MT3's tuning rule);
the express never runs into the player's train.

**Built 2026-12-25.** Owner's choices: an express overtakes on **every** halt-loop run (where there is room), the **same
16-coach LHB express as FB8**, named with a **number and name** in the FB2 format (e.g. "12470 New Delhi – Agra Cantt Superfast
Express"; never the player's own number; it may match a real train).
- `simulation/haltLoop.js` (+3 tests): `planLoopOvertake` (leaves the world 1.2 km short of the next station, at least 800 m beyond
  the exit points, or inside the destination as FB8; no overtake without that room: 126 of the loops have it), `spawnLoopExpress`
  (appears 1.5 km behind the player's rear on the up main once the whole train is clear of the down main, or standing; stays out
  if the player has passed the starter first), `expressHoldsStarter` / `loopExpressSpans` (the starter is held until the express's
  rear is 30 m past the exit points, then the block signalling holds it until the express has cleared the starter's block).
- One overtaking express a run: a run with a halt loop gets no FB8 slow line (game assumption). The MT3 goods that start on the
  main ahead stay out of such a run (as FB8). Train.jsx builds the express's vehicles on every route with halt loops too.
- Messages: at the home signal "… · 12470 … will overtake you on the main"; after the right-away, if the starter is still held,
  "Starter at danger: waiting for 12470 … to pass on the main".
- **Measured in the tests** (every halt loop with room, 30 s dwell, a 220 m train): the longest wait at the starter after the dwell
  was 70 s (the starter's block can be up to 2.6 km long); the player always rejoins the up main behind the express; no SPAD.
- **Game assumptions:** 1.5 km behind, 30 m margin, 1.2 km / 800 m room, one express a run.
- **Checked in the browser** (Faridabad on New Delhi → Agra, Medium, muted): the toast with the number and name, the express passing
  at 104–110 km/h beside the island platform while the player stood in the loop (screenshot), the starter red after the right-away
  with the waiting message, then yellow with its indicator once the express had gone. No console errors. Not measured: draw calls
  while it passes (the same vehicles as FB8, about +8), and a full drive in real time.

### FB11 · Single-line crossings with the player in the loop — L

**What the player sees.** On Konkan, Pamban and the single-line network legs, opposing trains **run** instead of waiting parked.
At a crossing station, sometimes you take the main and the other train waits in the loop; sometimes you are taken into the loop and
watch it come through.

**Files.** `simulation/aiTraffic.js` (opposing trains on the single main, entering a loop), `simulation/signalling.js` (single-line
block between crossing stations: only one train in a section), `simulation/reception.js` (loop at a crossing station),
the single-line routes' data, `network/generateLeg.js`.

**Rules.** One train per single-line section and no authority to proceed until the crossing train has fully arrived (GR 14.11(4),
GR 8.01(1)(c)). Which train takes the loop: the more important train keeps the main and a passenger train gets a platform line. That is a
**game assumption** built on IRFCA faq-ops3 and zonal SR 3.39-4 (§3.5). Token and Line Clear paperwork is not shown to the player
(labelled as a simplification).

**Performance cost.** +8 draw calls per opposing train in view (today the parked one costs the same).

**Tests.** Never two trains in one single-line section; the crossing always resolves (no deadlock) whichever train is late.

**Built 2026-12-25** (`simulation/singleLineCrossing.js` + test). Owner's choices: switched on by **Traffic Busy / Trunk line**
(Light keeps today's parked train at Karmali and nothing at Pamban); **precedence rule** (game order after IRFCA faq-ops3: Vande Bharat /
Shatabdi-class 4, superfast 3, express 2, goods 1; the higher keeps the main, equal rank a coin toss; a train that does not fit the loop keeps
the main); the opposing train **varies per run**: a Shatabdi (blue-grey LHB, 12 coaches, WAP-7), a blue ICF express (14 coaches, WAP-4) or a
goods (WAG-9 + 26 BOXN).
- **Where:** only Konkan (Karmali) and Pamban (Pamban); every Bharat Network leg is double line, so no leg has a crossing (the plan's
  `generateLeg.js` change was not needed).
- **Opposing train in the loop:** it appears 2.5 km beyond the station's down home when the player is 4.5 km short of the up home, runs
  into the loop at 30 km/h and stops with its front 10 m inside the platform. The player's home stays at danger until it has stopped
  (GR 14.11(4)), then shows yellow for the main. It leaves about 11 s after the player has stopped (or at once if the player runs through),
  and only once the player's rear is clear of the west points; its starter out of the loop is held at danger until then (ctx `downRed`).
- **Player in the loop:** the home shows yellow with the route indicator (left), PF 2, 30 km/h through the loop (`runLimits`), turnout
  joints. The opposing train is held 15 m short of its home, which stays red, until the player is clear of the west points; it then runs
  through on the main, and the player's starter stays at danger until its rear has cleared the east points.
- **Toasts:** "Crossing at …" about 1.5 km before the home, and "Home / Starter at danger: waiting for …" when held. The train is named in
  the FB2 format (goods: no number).
- **Game values:** 4.5 km / 2.5 km appear distances, 10 m / 15 m stopping points, the 11 s, the precedence order, 4.5 m fouling points.
- **Checked:** 14 tests (both routes × every opposing train × both coin sides: never two trains in one section, the crossing always
  resolves, the player never waits more than 4 minutes, no SPAD; in the runs the wait was at most 10 s). Browser, Konkan on Medium, muted:
  both cases (the goods stopped at 6910 in the loop beside PF 2, then the home cleared to yellow; the Shatabdi held at 7695, released once
  the player stood in the loop, starter held until its rear passed 7418); Pamban planned and running; Light: no crossing, parked train as
  before. +5 draw calls with the opposing train in view at Pamban (130 vs 125). Not checked: a full drive in real time (the player was
  moved by hand), Trunk line FPS.

### FB12 · Open-line crossover and wrong-line working (MT5) — L

**What the player sees.** Rarely (as an incident, setting `incidents`), a block on your line: at a station you are handed a
written authority, cross over to the down line, run "wrong line" at a low speed to the next station, then cross back.

**Files.** `simulation/incidents.js` (new mode), `world/trackLayout.js` (diversion onto `down`), signalling (no signals for you on the
wrong line; the paper authority instead), `components/Environment/IncidentBoards.jsx`, HUD and run card.

**Rules.** GR 6.02 / 6.03(3)(g) / 9.13. Form T/D 602, 25 km/h for the first train and the flasher light come only from a zonal SR on a
staff blog (§3.6). **Not built until the owner accepts that secondary source, or an official zonal text is read.**

**Performance cost.** None beyond the crossovers (merged meshes).

**Tests.** Down-line AI is held while the block is in force; speed limit applied; the player rejoins the up main.

**Built 2026-12-25** on the staff-blog source (owner: "Build on blog source"; choices: its own Incidents choice, first train at 25 km/h,
a failed train on the up line, the player switches the flasher on). Settings → Incidents → **Wrong-line working** (`incidents: 'wrongLine'`,
`INCIDENT_MODES`); Off / Occasional / Always / Derailment unchanged. `simulation/wrongLine.js` (pure, +16 tests):
- **Where:** `wrongLineSites` takes each section from the origin or a booked stop to the next station; the outward crossover (130 m) goes
  20 m beyond the first station's yard and starter, the return one beyond the far home or, where the home stands inside the yard fan
  (Ghaziabad), just before it ("outside": the player crosses back, then stops at the home). Both keep clear of other crossovers, halt
  loops and the ends of the extra lines (`wrongLineAvoid`). The failed train needs room plus 600 m; the **shortest** such section is used.
  99 of 108 double-line route directions have one (none on Gatimaan, BPL–ET, KYN–IGP, GAYA–GMO, GMO–ADRA).
- **Order of events:** the authority (T/D 602 + caution order, toast) at the start or on the approach to the first station → Line Clear
  once no down train is in the section (at the origin 8 s after the authority) → the departure signals stay at 'On' and are passed with
  the pilot on T/511 (`sig.pilot`, `authorisePilot`, event `passedPilot`: no GR 9.02 cautious run) → 25 km/h from the first crossover
  until the rear clears the second (`wrongLineLimit`) → stop within 450 m of the far home; the pilot comes after 45 s (game assumption)
  and the home is passed at 'On' on written authority. The far home's random hold is dropped for the run.
- **Down trains:** none enter the section until the player is back on the up line (`holdDownTrains`: waiting trains are delayed, running
  ones stop 15 m beyond the far station's down starter); the down signals into the section stay at 'On' (ctx `downRed`).
- **Up signals on the wrong-line stretch** are `offPath` (not the player's: skipped by `nextSignal`, SPAD and the red-ahead check).
- **The failed train:** a WAP-7 + 16 red LHB (the FB8/FB10 express slot `game.extraAi[EXTRA_TRAFFIC.length]`, flag `failed`) standing
  mid-section on the up line, drawn with any scenery; its span keeps the up signals behind it at danger. The extra-line trains stay
  out of such a run, and no other routing (FB7–FB10, MT4) is planned with it.
- **Track:** `trackLayout.wrongLineLines` (two crossovers, made per run by `setWrongLineTrack`), drawn by TrackRoute with Rich and
  Classic scenery (snapshot `wrongLineId`); joints from `crossoverJoints`.
- **Flasher (key I, `toggleFlasher`):** blinks the two white marker lamps about once a second (how it looks is a game assumption), even
  with the headlight off; HUD pill "Flasher on/off · I" under the clock during the run; a reminder toast if it is off past the first
  crossover. Run card: "Wrong-line working · A – B (T/D 602)", ok if the working finished, never more than 1 km/h over 25, the flasher on
  for all but 30 m of the wrong line, and no SPAD.
- **Cost:** about +8 draw calls while the failed train is near (shared vehicles), 0 for the crossovers (merged track), 0 for the flasher.
- **Checked in the browser (Delhi, Medium, muted):** the authority, then Line Clear with the starter at red and authorised; the run on the
  down line at 25 km/h with the failed express ahead on the up line; the flasher pill and the marker glows switching 0.95 ↔ 0; the
  crossing back and the "stop at the home for the pilot" toast. **Not seen in the browser:** the pilot-in and the run card (the test
  drive was stopped there); unit tests cover them.

---

## 3. Railway rules and sources

Read on 2026-12-24. The IRFCA rulebook pages transcribe the G&SR 1976 (older wording "Driver" for today's "Loco Pilot").
Official indianrailways.gov.in PDFs (zonal G&SR slips, IRPWM, IRSEM 2021) did not open, so nothing is cited from them.
"Zonal SR" means a Subsidiary Rule of one zone, read on a staff training blog: **secondary**, and other zones differ.
A later re-fetch of the IRFCA rulebook was refused (HTTP 403), so **each citation is checked again before its feature is built**.

| Pages | URL |
|---|---|
| G&SR ch. 4 (general working) | https://www.irfca.org/docs/rulebook/gr-general.html |
| G&SR ch. 5 (stations) | https://www.irfca.org/docs/rulebook/gr-stations.html |
| G&SR ch. 6 (accidents, emergencies) | https://www.irfca.org/docs/rulebook/gr-accidents.html |
| G&SR ch. 8 (absolute block) | https://www.irfca.org/docs/rulebook/gr-absolute-block.html |
| G&SR ch. 9 (automatic block) | https://www.irfca.org/docs/rulebook/gr-automatic-block.html |
| G&SR ch. 14 (block working) | https://www.irfca.org/docs/rulebook/gr-block.html |
| GR ch. 1 definitions, ch. 3 signals (current text) | https://railwaygsrule.blogspot.com/2024/06/preliminary.html · https://railwaygsrule.blogspot.com/2024/06/signals-general-provisions.html |
| IRISET S1 signalling course book (2009) | https://cse.iitkgp.ac.in/~chitta/CRR/sigDocs/S1-basics.pdf |
| IRFCA FAQs | faq-ops, faq-ops2, faq-ops3, faq-signal, faq-signal2, faq-pway, faq-misc, faq-jargon at https://www.irfca.org/faq/ |

### 3.1 Left-hand running (feedback 1)
- **GR 4.06(1):** on a double line every train runs on the left-hand line unless special instructions say otherwise;
  **GR 4.06(2):** with two or more parallel lines, special instructions set each line's direction (gr-general).
- **GR 3.04(1):** fixed signals stand to the left of or above their line (signals-general-provisions). IRFCA faq-ops2 confirms left running.
- So the player being on the left line is correct. The variety must come from loops, platforms, slow lines and blocks.

### 3.2 Time (FB1)
- **GR 4.01:** train working follows the standard time set by the Government of India, sent daily to principal stations at 16:00 (gr-general).
  The GR does not name IST; IRFCA faq-misc gives IST, UTC+05:30.
- **GR 4.03:** the guard sets his watch by the station clock and passes the time to the driver (gr-general).
- The rules write times in 24-hour form ("1600 hours"). A source saying when IR timetables adopted the 24-hour clock: **not found**,
  so showing 24-hour time is a **game choice** that matches the rule texts.

### 3.3 Timetable (FB2)
- **GR 4.02:** no passenger or mixed train leaves a station before its advertised time (gr-general).
  Zonal SR 4.02-1 (secondary): a late train may shorten its halt, but never leave before the public timetable time.
- **GR 4.07:** the working timetable is supplied to stations and crews. **GR 4.08(2):** the driver keeps to it and does not make up
  more time than it allows (gr-general).
- The GR has no definition of "Working Time Table" (checked against the GR 1.02 list).
- Train numbers: the five-digit numbering scheme is **not yet sourced**. Before FB2 it is checked on IRFCA. If no source is found,
  the numbers are labelled game numbers with no meaning claimed.

### 3.4 Route indicators and speed over points (FB7–FB10)
- No GR describes route-indicator aspects. **GR 3.09(4)** defines the routing signal (signals-general-provisions).
- **IRISET S1 para 7.15:** a junction-type (direction) indicator is needed above 15 km/h; stencil or multi-lamp types are for lower speeds.
  IRFCA faq-signal: the junction type is 5 white lamps in a line at an angle, lit only for a diverging route.
- **GR 4.10:** 15 km/h over non-interlocked facing points, and over turnouts unless special instructions allow more.
  **GR 4.11:** at most 50 km/h through an interlocked station unless the through line is isolated (gr-general).
- **IRFCA faq-pway:** 30 km/h over most 1 in 12 turnouts, 50 km/h with thick-web switches. The official RDSO/IRPWM text: **not found**.
  So the game's 30 km/h (`RECEPTION.kmh`) now has a secondary source (IRFCA) instead of none. It is still not an official figure.

### 3.5 Crossing and precedence (FB10, FB11)
- No GR defines "crossing station". **GR 1.02(38):** the main line is the line used for running through and between stations.
- **GR 14.11(4):** a train waiting to cross gets no authority to proceed until the other train has fully arrived and is clear (gr-block).
  **GR 14.10(3):** a relaxation at class 'A' single-line crossing stations. **GR 8.01(1)(c):** Line Clear conditions on single line (gr-absolute-block).
- IRFCA faq-signal2: a class 'B' station takes two trains at once only if both go into loops. IRFCA faq-ops3 gives the usual order of precedence.
- Zonal SRs (secondary): SR 3.39-3 says the controller decides crossings and gives the more important train precedence. SR 3.39-4 says
  that where a passenger train crosses a goods train, the passenger train takes the platform line.
- No GR says which train takes the main and which the loop. The game rule is therefore the **game assumption**: the more important
  train keeps the main (faq-ops3 order), and a passenger train always gets a platform line (SR 3.39-4).

### 3.6 Wrong-line working on a double line (FB12)
- **GR 6.02:** after accidents, communication failure or an emergency, trains run between stations under special instructions.
  **GR 6.03(3)(g):** mentions temporary single-line working (TSL) on double lines (gr-accidents).
- **GR 9.13:** in automatic block territory, trains run only in the set direction unless special instructions allow otherwise (gr-automatic-block).
- Zonal SR 6.02 (secondary; https://sgtlobby.blogspot.com/2018/01/temporary-single-line-working-on-double.html):
  - authority form T/D 602 with a caution order;
  - the first train at most 25 km/h, later trains at booked speed;
  - the flasher light on while on the wrong line;
  - the wrong-line departure signals stay at 'On'; the train is piloted out on T/511 once the points are set;
  - at the far station the train stops at the first stop signal of the right line or the last of the wrong line, whichever comes
    first, and is piloted in on written authority;
  - working is between the nearest stations with crossovers on each side.
  - Re-read 2026-12-25: the page is headed S.R. 6.02(iv); it does not name its zone (the blog's sidebar suggests South Western Railway,
    an inference). **T/A 912 is not on the page** (an earlier note here was wrong).
- Form numbers differ by zone, and the official text was **not found**. The owner accepted this secondary source (2026-12-25), so FB12
  is built on it and labelled as such.

### 3.7 Day, night and lights (FB5, FB6)
- **GR 1.02(17)** defines day as sunrise to sunset. **GR 1.02(42)** defines night as sunset to sunrise (preliminary).
- **GR 3.03:** night signals are also shown by day in tunnels and in fog or stormy weather (signals-general-provisions).
- **GR 4.14:** headlight and marker lights at night or in poor visibility. The headlight is dimmed when standing at a station and when
  meeting a train on the other line of a double or multiple line. **GR 4.15:** tail and side lights (gr-general).
- A rule that signal lamps are lit "between sunset and sunrise": **not found** as such (it follows from GR 1.02 + 3.03).
  A rule to dim the headlight when approaching a station: **not found**.
- FB5 uses GR 1.02: from sunset the night look and the lamps come on, whatever the preset.

### 3.8 Entering a loop (FB7, FB9)
- The caution aspect (single yellow) means proceed and be prepared to stop at the next stop signal (IRISET S1, Fig. 4.17).
- **IRFCA faq-signal2:** on loop reception the distant shows Attention and the home Caution. Nothing better than Caution or Attention
  is shown for a route off the main line.
- **GR 4.09** caution orders are for track work, not for normal loop entry (gr-general). So entering a loop needs no paper; the
  aspects and the route indicator are the driver's authority.
- **Gap in today's game:** searching the code found nothing that limits the signal aspects for the destination loop reception
  (`signalling.js` / `SimulationDriver.jsx` never read `game.reception`), so the home may show green into the loop. FB7 fixes this for
  every diversion: at most Attention at the distant and Caution at the home, with the route indicator lit.

### 3.9 How busy a real line is (FB3)
- Lok Sabha Railway Convention Committee report (December 2001, https://www.irfca.org/docs/RailwayCongestion.pdf):
  - line capacity is counted as trains each way per 24 h, and a double line is treated as saturated at 90 % of capacity;
  - a single line carries about 20 trains each way a day, and a double line about 60 on average;
  - busy sections ran well over capacity (e.g. Tundla–Kanpur: capacity 58 against 72 trains).
- Suburban EMU frequency: **not found**.
- So a real double line has about 60 trains each way a day, roughly one every 15–25 minutes in each direction. A game run lasts
  15–30 minutes, so real density would show 1–2 trains each way, about what the game has now. `busy` and `real` therefore **compress time
  (game assumption)**, as the condensed routes already compress distance. The plan says so in the settings text.

### 3.10 Sun position (FB6)
- NOAA Global Monitoring Laboratory solar calculator and its published equations (https://gml.noaa.gov/grad/solcalc/), the standard public
  method for solar elevation, azimuth, sunrise and sunset. Checked again when FB6 is built.
- Hub coordinates come from Wikidata / Wikipedia, recorded in `docs/network-data` and `docs/NETWORK_SOURCES.md` like every other network fact.

---

## 4. Suggested order and what depends on what

| # | Feature | Feedback | Effort | Needs |
|---|---|---|---|---|
| FB1 | Railway clock in the HUD | 3 | S | — |
| FB2 | Timetable card and train number | 3 | S | FB1 |
| FB3 | Traffic density setting | 2 | M | — |
| FB4 | Trains at platforms when you arrive/leave | 1, 2 | M | FB3 |
| FB5 | Sun moves during the run | 4 | M | FB1 |
| FB6 | Sunrise/sunset by route and season | 4 | M | FB5, cited coordinates |
| FB7 | Leave from a different platform | 1 | M | — |
| FB8 | Slow line through quadruple stretches | 1, 2 | M/L | — |
| FB9 | Loops at intermediate halts | 1 | L | FB7 |
| FB10 | Overtaken while waiting in the loop | 1, 2 | L | FB9 |
| FB11 | Single-line crossings, player in the loop | 1, 2 | L | FB9 |
| FB12 | Open-line crossover, wrong-line working | 1 | L | FB7, §3.6 sourced |

FB1–FB2 answer feedback 3 quickly. FB3–FB4 answer feedback 2 and part of 1. FB7–FB8 are the cheapest real answers to
"always the same track". FB9–FB12 are the largest pieces of work.

## 5. Owner's decisions

Build order: FB1 → FB12 as in §4, one at a time. Before each one, describe it again and wait for the owner's go-ahead (CLAUDE.md §2 rule 9).

| # | Yes / No | Notes |
|---|---|---|
| FB1 | Yes (2026-12-24) | Built 2026-12-24 |
| FB2 | Yes (2026-12-24) | Built 2026-12-24 |
| FB3 | Yes (2026-12-24) | Built 2026-12-24 |
| FB4 | Yes (2026-12-24) | Built 2026-12-24 |
| FB5 | Yes (2026-12-24) | Approved after a question: FB6 needs it (owner chose "Approve FB5 too"). Built 2026-12-24 |
| FB6 | Yes (2026-12-24) | Built on FB5. Owner chose: date = today or a season; real sun height and direction. Built 2026-12-24 |
| FB7 | Yes (2026-12-24) — built 2026-12-25 (setting off by default, loops only, starter beside the loop) |  |
| FB8 | Yes (2026-12-24) — built 2026-12-25 (one Routing setting, the express always overtakes, 30 km/h, own signal posts) |  |
| FB9 | Yes (2026-12-24) — built 2026-12-25 (behind PF 2, Routing Varied only, half the runs, every halt with room and level ground) |  |
| FB10 | Yes (2026-12-24) — built 2026-12-25 (always, the FB8 express, number and name) |  |
| FB11 | Yes (2026-12-24) — built 2026-12-25 (with Traffic Busy / Trunk line, precedence rule, opposing train varied per run) |  |
| FB12 | Yes (2026-12-24) | Built 2026-12-25 on the staff-blog source (owner accepted it) |
