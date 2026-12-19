# Multi-track, track changes and AI traffic: brainstorm plan

Status: **brainstorm, nothing approved or built** (2026-12-19). Each item needs the owner's yes before work starts.

## Where the game is today

- **Two running lines** on double-line routes: `main` (the player, up direction) and `down` at 5.3 m
  (`trackLayout.js`). Single-line routes have only `main`.
- **Station yard tracks** fan out of the running line and merge back (`yardTrackSpans`), and
  **junction branches** leave the line on Bharat Network legs. Parked trains stand on yard tracks.
- **The player never leaves `main`.** The simulation knows only the route distance `s`; the train,
  coaches and camera are drawn on the main line.
- **AI trains run only on the down line, towards the player** (`aiTraffic.js`): they start out of sight,
  obey speed limits, call at halts and stop at their terminus. They take part in signalling (block
  occupancy), so a train held at a signal is already possible.
- **Turnouts exist only as sound** (`railJoints.turnouts`, the clatter at station throats).

## Ideas, easiest first

| # | Idea | What the player sees | Effort | Risk |
|---|---|---|---|---|
| **MT1** | **Extra running lines** | A 3rd and 4th line beside the double line on some stretches: they start at a station throat, run for a few km, then merge back. Some stretches stay double, some are triple, some quadruple | M | Low: scenery only |
| **MT2** | **AI trains on the extra lines** | EMUs and goods trains running beside you on the 3rd/4th line, in your direction and against it: you overtake them, or a Rajdhani overtakes you | M | Low: they never touch your line |
| **MT3** | **Same-direction traffic ahead of you** | A slower train ahead on your own line: signals ahead show yellow or red because of it, and you have to be held behind it | M | Medium: tuning so it is fun, not just slow |
| **MT4** | **Loop-line reception at stations** | At a station the home signal routes you into a loop line (route indicator lit); you cross over the points at a low speed limit, stop at the loop platform, and a faster train overtakes you on the main | L | High: the player's train must follow another line |
| **MT5** | **Crossovers on the open line** | During engineering work or a failure, you are diverted to the other line through a crossover, run "wrong road" for a stretch under a caution order, then cross back | L | High: builds on MT4 |
| **MT6** | **Varied layouts per run** | On generated network legs, the number of lines and where the extra lines start and end are chosen per leg (seeded), so no two legs look the same | S (after MT1) | Low |

### MT1 · Extra running lines (scenery)

**Built 2026-12-19 (Delhi route only, Rich scenery only).** What was built differs from the sketch below:
- **Layout:** paired by direction, as on Indian quadrupled sections: UP slow | UP main | DN main | DN slow.
  The slow lines are 9 m outside their main (`EXTRA_LINE` in `world/trackLayout.js`); each leaves its own main
  through a 260 m smoothstep turnout, so nothing crosses the other direction. Route field
  `extraLines: [{ side: 'up'|'down', from, to }]`, `from`/`to` = fully diverged span.
- **Delhi:** a down slow line 1.25–6.38 km and an up slow line 2.45–5.55 km, so the run goes double, triple,
  quadruple, triple, double. **Game assumption**: the Rajya Sabha answer (28 Mar 2025, PQ 267) shows
  3rd/4th line works sanctioned on this corridor, but not where they run today.
- **Follows the extra lines:** ballast, sleepers, rails, wires, cantilever masts (beyond the extra line;
  long arms over the turnout), level crossing gates and cabins, boundary walls, scenery keep-out, verge grass.
- Not drawn with Classic / Ultra Low, so those are unchanged. `routes.test.js` checks the lines keep 450 m
  off platforms and clear of bridges and tunnels.
- **Measured on Medium (M4, 1280×720):** same spot with and without them: cab view 149 → 148 draw calls,
  777k → 912k triangles, 4.7 → 4.3 ms GPU+CPU render; aerial 134 → 136 calls, 775k → 915k.
- New lines `third` and `fourth` in `trackLayout.js`, beside the down line, using the same fan-out
  and merge code the yard tracks use, so they leave and rejoin through a smooth turnout curve.
- Each route lists the stretches that have them (e.g. `extraLines: [{ from, to, count: 2 }]`).
- Rails, sleepers, ballast, OHE masts and wires follow automatically, since every track helper works on
  any line. Scenery placement must keep clear of them (as it does for yard tracks).
- Stations on those stretches would need platforms or through-lines for the extra tracks; the first
  version keeps them as through-lines past the platforms.
- **Cost estimate:** about +3–6 draw calls and +100–200k triangles where four lines are in view.

### MT1–MT3 on every route (built 2026-12-19)
- **Classic routes:** Delhi, Gatimaan (a 4-line stretch 1.5–9.5 km with a goods ahead of you from the start,
  then a 3-line stretch 11.2–16.9 km), Howrah–Bandel (short 3- and 4-line stretches between its stations),
  Bhor Ghat (a third line on the flat ground at each end of the climb; the real ghat has three lines).
  Konkan and Pamban are single line, so none. Placement on all of them is a **game assumption**.
- **Bharat Network legs:** `routes/extraLines.js planExtraLines` picks the stretches per leg from its own
  random stream (`rngFor(id + ':mt')`, so nothing else about a leg moves): only between stations (±450 m),
  bridges, tunnels and terrain zones (ghats, ravines, hills), down-side lines 1.5 km off hubs (junction
  branches leave on that side). Patterns: 4 lines (the up line inset 300–900 m: double → triple → quad →
  triple → double), a down slow line only, or an up slow line only; 2.5–8.5 km long. One train per line
  (oncoming local/goods timed to meet you; a goods you overtake), and near the origin a goods ahead on your
  line (MT3). Result: 89 of 104 leg directions have extra lines, 222 lines (58 four-line), 16 with a train ahead.
- **Checks** (`extraLineProblems`, run on every classic route and every leg both ways): clearances, no
  overlap, branches, trains fit and come to rest off the main, and the ground beside each line within
  0.8 m of the track (the terrain formation is NOT widened, so Classic is unchanged).
- Medium, M4: Gatimaan 4-line view 137 draw calls; Howrah 174; NDLS→AGC leg 106.

### MT2 · AI trains on the extra lines

**Built 2026-12-19.** `aiTraffic.js` now takes `dir` (+1 = towards higher s); route field
`extraTraffic: [{ line, …same fields as aiTrains }]` (buildRoute adds `dir` and `lat`). Delhi has a down-slow
local (WAP-7 + 12 ICF) and a down-slow goods (WAG-9 + 30 BOXN) meeting you, and an up-slow goods you overtake.
They close level crossings, have the pass-by sound with Doppler, and are drawn only with Rich scenery
(`game.extraAi`, `richWorldOn()`). Each extra train adds about +8 draw calls and up to +0.5 M triangles while
in view (measured 4.3 → 8.3 ms render with the local beside you). Not yet: trains that overtake you.
- Generalise `aiTraffic.js` from "down line, towards s = 0" to **any line, either direction**.
- Mix of trains from the existing fleet: EMU/MEMU locals, goods (BOXN with a WAG-9), express.
- Some are set to be **overtaken by you** (slow goods), some to **overtake you** (Rajdhani, Vande Bharat).
- They can appear and vanish only out of sight, as today. Sounds and close-pass effects already exist.

### MT3 · Traffic ahead on your line

**Built 2026-12-19 (Delhi, Rich scenery).** An extra line shares its main beyond its turnouts, so a train
on it can start on the main: Delhi's up goods (WAG-9 + 30 BOXN, 45 km/h) starts 1.3 km beyond NDLS on your
line. `aiTraffic.mainSpan` gives the part of it still on the main (up to the fouling point, `EXTRA_FOUL_M`
170 m inside the turnout, where the tracks are 2.5 m apart); `signalling.js` holds any up signal whose
block (to the next signal) it occupies (`aheadSpans`), so the starter shows yellow and the 0.9 km
automatic red. It clears the main 93 s after the start (simulated), then you overtake it on the slow line.
Down-slow trains on the down main also occupy the down signals now. **Not yet:** other routes (they need
extra lines first, or a loop to send the train into); with SPADs allowed (Trainee) you can drive through
it, as there is no collision model.
- An AI train ahead of the player on `main`, in the same direction, occupying blocks; the existing
  live signalling turns the signals behind it yellow and red.
- Starts at a station after the player's departure or is held in a loop until the player has passed.
- Tuned so the player is held now and then, never for minutes.

### MT4 · Loop-line reception (the player changes track)
- The bigger change: the player's train follows a **path**, a list of lines with the points it takes, not
  just `main`. Train, coaches, bogies, pantograph wire, camera and interiors all read the line's offset.
- Signals get a **route indicator** (junction-type feather or a stencil showing the loop number) and a
  lower speed limit over the points; the HUD and Kavach show it.
- Game use: "you are going into the loop to let the Rajdhani pass", the AI express overtakes on the
  main, then your starter signal clears.
- **Points speed is still to be sourced.** IR practice keeps loop-line turnout speeds low (thick-web
  switches allow about 50 km/h; many loops are limited lower). The rule and figure will be taken from
  IRPWM 2024 / G&SR before building, or labelled a game assumption.

**Build steps (planned 2026-12-19):**
- **MT4a · Player path — built.** `trackLayout.playerLine` / `playerPath.diversions` ([{ from, to, offsetAt }]):
  the main line except through a diversion. The player's loco, coaches, rear cab, brake van, the coach camera
  and coach interiors sample it (the cab camera rides on the drawn loco). No diversion yet, so nothing
  changes in play; tested in the browser by diverting the train 9 m sideways (`__BRS__.playerPath`).
- **MT4b/c · Loop reception — built (2026-12-19), at the destination only.** `simulation/reception.js` (pure, +test):
  half the Rich-scenery runs (`RECEPTION.chance`), when a free loop beside a platform exists and the standing train
  clears the down main by ≥ 4.5 m, the home signal routes the train over a crossover (up main → down main, 130 m,
  kept 20 m clear of level crossings, bridges and tunnels) into that loop. On Delhi: Ghaziabad platform 3 (T3; T4 holds
  the parked rake). 30 km/h from the crossover to the platform end (`runLimits`), a toast ~700 m before, doors and
  the guard on the loop's platform side, train sound measured from its own track. An opposing train on the down main
  near the crossover holds the home signal. Crossovers are drawn at every station with down-side loops (Rich only,
  merged into the track meshes: 0 draw calls). Classic routes' intermediate halts have no loops, so MT4d (being
  overtaken while you wait) has nowhere to happen yet.
- **Planned originally as MT4b · Loop reception at halts.** Per run, at some halts with a platform loop, the home signal routes
  the train into the loop next to the platform: a diversion along that yard track's offset; speed limit
  over the points from the facing points to the trailing points joins `runLimits` (Kavach, HUD).
  **Speed: 30 km/h, a GAME ASSUMPTION** — no official figure found; the IRFCA permanent-way FAQ
  (https://irfca.org/faq/faq-pway.html) lists RDSO-proposed limits of 10–25 km/h over 1 in 8.5 and 15 km/h
  (straight switch) to 40–50 km/h (curved/thick-web switch) over 1 in 12 turnouts.
- **MT4c · What follows the player off the main:** platform side for doors and boarding walkers, the guard,
  audio listener/joints (turnout clatter at the points), pantograph wire height, Kavach distances.
- **MT4d · The overtake.** An up express from behind passes on the main while you stand in the loop; the
  loop starter clears after it has gone (+ a margin). HUD/toast: "Loop line · 30 km/h".
- **MT4e · Signal route indicator** on the home signal (lit when routing to the loop), tests, measurements.

### MT5 · Open-line crossovers and wrong-road working
- Builds on MT4: a crossover between up and down on the open line, used for a diversion around
  an obstruction or engineering block, with a written caution order and a low speed limit.
- Needs the authority and paper-order rules from the G&SR before it is built.

### MT6 · Varied layouts per run
- For Bharat Network legs, the leg generator chooses the line count per stretch from a seed, so the
  layout varies between legs but is the same every time the same leg is played.
- Hand-made routes (Delhi Mainline etc.) keep fixed layouts, so they stay recognisable.

## About Delhi–Ghaziabad

I could not find an official current line count for New Delhi–Sahibabad–Ghaziabad. What the sources show:
- Third and fourth lines are being added around it: Anand Vihar–Tilak Bridge 3rd and 4th line (20 km)
  and a Chipyana Buzurg–Ghaziabad 4th line (2.5 km) are sanctioned
  ([Rajya Sabha answer, March 2025](https://rsdebate.nic.in/bitstream/123456789/756167/1/PQ_267_28032025_U3278_p277_p281.pdf)).
- Ghaziabad onwards (to Sitapur) is double line, with 3rd and 4th lines approved
  ([Construction World](https://www.constructionworld.in/transport-infrastructure/metro-rail-and-railways-infrastructure/cabinet-committee-clears-ghaziabadsitapur-rail-expansion/90574)).

So a 3rd/4th line on parts of the Delhi Mainline is realistic, but exactly where they run would be a
game assumption.

## Suggested order

MT1 → MT2 → MT3 → MT6 → MT4 → MT5. The first three give a busy, multi-track feel with little risk;
MT4 and MT5 change how the player's train is driven and are the largest pieces of work.
