# Corridor variety plan (December 2026): the FB features on every Bharat Network leg

Status: **all of V1–V7 approved by the owner 2026-12-25; V1–V6 built 2026-12-25, V7 not built.** V6: the owner chose "Varied + Busy on" for new players (no saved settings), knowingly setting aside rule 3 for this; FPS with Busy on Low must be measured before it ships. Each step needs the owner's yes or no before work starts, easiest first
(CLAUDE.md §2 rule 9). For the **web game** only.

Owner's request (2026-12-25): people get bored, so all twelve feedback features (`docs/FEEDBACK_PLAN_2026-12.md`) should be there on
every corridor, not only on the handmade routes.

## 1. What was measured

A node script ran the real run set-up (`resetJourney` in `gameStore.js`) **60 times on each of the 6 handmade routes and the 104
network leg directions**, with Rich scenery, Routing: Varied and Traffic: Busy, and counted what each run got. A second pass with
Incidents: Wrong-line working checked FB12. (Script: `cov2.mjs` in the session scratchpad; step V1 turns it into a test.)

### Features that already work on every leg
| Feature | Legs |
| --- | --- |
| FB1 clock, FB2 timetable, FB3 traffic, FB5 moving sun, FB6 sunrise by route | all 104 |
| FB4 trains at platforms | all 104 (1.3 meets a run on average; 96 legs have halts as well as the destination) |

### Routing features (Routing: Varied) on the 104 legs
| Feature | Legs where it can happen | Share of runs (average) |
| --- | --- | --- |
| FB7 leave from a loop platform | 80 | 39 % |
| MT4 arrive in a loop at the destination | 98 | 46 % |
| FB8 slow line + overtaking express | 53 | 11 % |
| FB9 halt loop (FB10 overtake on 92 of them) | 95 | 46 % |
| FB12 wrong-line working (own Incidents choice) | 95 | every run, when chosen |
| FB11 single-line crossing | 0: every leg is double line in the cited data | – |

- **Runs with no routing event at all: 14 % on average on the legs** (47 legs under 10 %; worst: KYN–IGP 100 %, IGP–KYN 58 %,
  BWT–JTJ 40 %, KGP–BLS 37 %, PUNE–SUR 33 %).
- The legs already get **more** variety than most handmade routes: Bhor Ghat has no routing event on 58 % of runs, Howrah–Bandel
  17 %, Delhi 13 %, Gatimaan 8 %. Konkan and Pamban get only FB11 (with Busy traffic).
- 38 legs can have all five routing events, 43 have four, 16 three, 5 two, 1 one (KYN–IGP has none: the Kasara ghat).

### Why it still feels the same
1. **Everything is off by default** (rule 3: new systems default to today's behaviour). Routing: As before, Traffic: Light and
   Incidents: Off show none of FB3, FB4 or FB7–FB12. Most players never open Settings.
2. **Each feature rolls its own 50 % dice**, so even with everything on, about one run in seven gets nothing new, and the same
   leg can give the same thing several times in a row.
3. **The slow line is rare (11 %)**: it qualifies on only 53 legs, has its own 50 % chance, and a run with a halt-loop overtake
   gets no slow line.

### What limits each feature on the legs
- **FB8 slow line:** of 120 up slow lines on the legs, 53 qualify:
  - **29 are shorter than 2 km** (`SLOW_LINE.minLength`; the lines are 1.1–6.4 km, median 2.9 km);
  - **26 end too close to a halt**: the express must leave the world 1.2 km short of the next station with 800 m to run, and this is
    only relaxed at the destination;
  - **12 start before the first up signal**, so no signal can show the route.
- **FB7 departure:** 24 legs never get one:
  - **19: the exit crossover has exactly one allowed spot** (just beyond the last loop's points, `departureCrossoverSpan`). If an
    extra line, a bridge or a level crossing is there, the departure is dropped instead of the crossover moving further out;
  - **5: every down-side loop has a parked train** (KZJ ×2, IGP, HIJ ×2).
- **MT4 loop reception:** 6 legs never get one (BPQ–KZJ, BZA–KZJ, KYN–IGP, MMR–IGP, ADRA–HIJ, BLS–HIJ). Not yet diagnosed.
- **FB9 halt loops:** 95 legs; the rest have no halt with level ground and room. KPD–JTJ has a halt but no room.
- **FB12:** no section with room on BPL–ET, GAYA–DHN, KYN–IGP, GAYA–GMO, GMO–ADRA (both directions where listed).
- **FB11:** needs single-line legs. Every leg is double line because the cited sources say so (`docs/NETWORK_SOURCES.md`).

## 2. Steps (easiest first; each needs a yes)

### V1 · Coverage test and report — S
Turn the measuring script into a test (`state/variety.test.js`): for every route and leg, which events can happen, and the share of
runs with none. It fails if a change makes any leg lose an event it had. Also writes a table into this doc when run by hand.
**Cost:** none in the game. **Changes:** none for players.

**Built 2026-12-25.**
- `src/game/state/varietyCoverage.js` (node only) runs `resetJourney` 40 times per route with a seeded `Math.random` (the same
  result every time for the same code; put back afterwards), with Rich scenery, Routing: Varied and Traffic: Busy, plus one run with
  Incidents: Wrong-line working.
- `src/game/state/varietyBaseline.json` lists each route's events seen in at least 3 of the 40 runs (rare ones are left out, so a
  small change in the random order does not fail the test).
- `varietyCoverage.test.js` (4 tests) fails if:
  - a route or leg is missing from the baseline;
  - a route loses an event the baseline lists (checked by adding a fake one: the test failed as it should);
  - two measurements differ;
  - a network leg (except KYN–IGP) has fewer than two kinds of routing event, or no platform meet.
- `scripts/variety-report.mjs` prints the summary and a Markdown table; `--baseline` rewrites the baseline. Rewrite it only when a
  change is meant to add or remove events.
- The first baseline matches §1: departure 80, reception 98, slow line 53, halt loop 95, overtake 92, crossing 0, meet 104 and
  wrong-line working 95 of the 104 legs; 14 % of leg runs with no routing event.

### V2 · Departure crossover slides out when blocked — S
`departureCrossoverSpan` tries further spots, 40 m at a time up to 600 m beyond the loop's points (the same search the destination
crossover already does), instead of giving up. Expected: most of the 19 blocked legs gain FB7. The 30 km/h covers the longer
run to the crossover. **Rule:** none new (the crossover is a game placement either way). **Cost:** 0 draw calls.

**Built 2026-12-25 (changed from the plan above, owner's choice).** Measuring showed that sliding alone fixes only BZA→GDR: on the
other 18 legs, the only free spot is 120–180 m past the first automatic signal after the starter, so the player would pass that
signal while still on the down line. The owner chose to move that signal for the run.
- `reception.js`:
  - `departureSlideAvoid` keeps clear of an extra line only at its two 260 m fans, since the crossover lies between the two mains.
  - `slidDepartureSpan` searches 40 m at a time, up to 600 m.
  - `departureSignalMove`: if the first up signal beyond the loop's points stands short of the crossover's end + 30 m, it stands
    100 m beyond the crossover for the run, named "Advanced starter · <station>". The departure is refused if that comes within
    150 m of the next signal, or lands on a level crossing, bridge or tunnel.
  - All these distances are game values.
- `planDeparture` slides only when the usual spot is blocked, so the 85 leg directions that already had one are unchanged.
- The store moves the signal in `game.signalling`. It doesn't move this run's failed signal: that run starts from platform 1.
- `Signals.jsx` draws the post at the new place.
- `trackLayout.departureSlidLine` is drawn only on a run that leaves over it (snapshot `departureSlid`). Without such a run the
  first automatic would stand short of it, so it isn't part of the always-drawn crossovers.
- Measured: loop departures possible on **98 of 104** leg directions (was 80). The 6 left (KZJ ×2, IGP ×2, HIJ ×2) have every loop
  holding a parked train: that is V5. Leg runs with no routing event: 14 % → 12 %. On every route, the train's path still lies on a
  drawn track.
- Checked in the browser on NDLS→KOTA (Medium): crossover at 1.25–1.38 km; advanced starter at 1.48 km (moved from 1.36), green;
  the starter at Caution; the train crossed from the down main to the up main.
- A worry from that check, now cleared: the leg's up slow line looked missing from high views. Checked 2026-12-25: it is drawn.
  From 110–120 m up, the two mains (5.3 m apart) blur into one grey band and the slow line is the second band; from 45 m all three
  tracks show separately.
- 3 new tests in `reception.test.js`.

### V3 · Slow line on more legs — M
- **Express through a halt:** when a slow line ends close to a halt, the express runs on through the halt on the main (express
  trains do not stop at halts) and leaves the world 1.2 km beyond it, or inside the next station if that is the destination. Expected:
  most of the 26.
- **A signal for the route:** where no up signal stands before the points, add one for the run (`addRunSignal` already does this for
  the exit), so the 12 lines that start early can be used.
- **Short lines (1.3–2 km), with your OK:** allow them without the overtake (a quieter slow-line run), or skip them. Game choice.
- **Expected:** FB8 possible on about 90 of the 104 legs instead of 53.
- **Cost:** 0 extra draw calls (same express slot).

**Built 2026-12-25 (V3).** Measured first, all 104 leg directions: of 120 up slow lines, 56 qualified, 35 failed only because the
express had no room before the next halt, 16 were short, and 13 were both. No line lacked a signal before its points at the normal
start (the 12 in §1 were counted with a loop departure, whose crossover clashes with that slow line anyway), so the "signal for the
route" part was dropped.
- **Express through a halt:** when the next station is a halt too close to vanish before, the express runs on through it on the main
  (`passThrough`, as before) and vanishes 1.2 km short of the station after, or inside the destination. `plan.express.throughHalt`
  names the halt. 28 leg directions use this. Checked in the browser on BZA→GDR: the express ran through Chirala's platform at 110 km/h.
- **Short lines (owner: allow, no overtake):** 1.3–2 km lines (`SLOW_LINE.quietMin` 1300, a game value) give a quiet slow-line run:
  `plan.quiet`, `plan.express` null, no express added, the usual route indicator and 30 km/h over both sets of points, and the exit
  signal clears as usual. The toast leaves out the express. 20 leg directions use this. Checked on VGLJ→AGC: no express, exit signal green.
- **Result:** slow-line runs possible on **80 of 104** leg directions (was 53); leg runs with no routing event 12 % → 9 %. The plan's
  "about 90" was too high. 2 new tests; the all-routes test now checks quiet lines and that a through-halt express vanishes beyond the halt.

### V4 · Variety picker: every run gets something — M
Replace the separate 50 % dice of FB7, MT4, FB8 and FB9 with one picker per run (Routing: Varied):
- it lists the events this leg allows (from V1's code);
- it picks **one or two**, never none when at least one is possible;
- it prefers events this leg has not given in the last few runs (a short list per leg in localStorage `brs-variety`; game value).
- Clashing pairs stay apart as today (halt-loop overtake and slow line share the express; wrong-line working takes the whole run).
- Optional, your call: with Incidents: Occasional, wrong-line working can also be picked now and then.
**Expected:** runs with nothing new go from 14 % to about 1 % (only legs like KYN–IGP). **Cost:** 0 draw calls.

**Built 2026-12-25 (V4).** `simulation/varietyPicker.js` (pure, +test): `pickVariety(possible, history, rand)` picks one event by
weight and a second in 35 % of runs (`VARIETY.secondChance`); an event's weight halves for each of the route's last 4 runs it appeared
in, and is quartered again if it was in the last run (game values). gameStore `planRouting` (resetJourney, Routing: Varied, Rich,
double line): tries each of departure / halt loop / reception / slow line alone to learn what this run allows (`game.variety.possible`),
then runs the planners once more with only the picked ones forced on (`routingChance`, 1 or 0, passed as each planner's `chance`).
The planners no longer touch the signals; V2's moved advanced starter and FB8's slow-line signals are set afterwards in
`applyRunSignals`. History per route in localStorage `brs-variety` (last 80 routes kept; memory only in node, cleared per route by
the coverage measure). With Routing: As before nothing changes (`game.variety` null, each feature's own dice).
- **Wrong-line working (owner: yes):** with Incidents: Occasional on a double line, 1 run in 8 (`VARIETY.wrongLineChance`) is
  wrong-line working instead (`game.wrongLineRoll`; silent if the route has no room). Measured 125 of 1000 runs on NDLS→AGC.
- **Result:** leg runs with no routing event 9 % → 0 % (rounded); 34 % of runs get two events; no leg lost an event and two
  (AGC→NDLS, R→BSP) gained the slow line in the coverage record. Checked in the browser on NDLS→KOTA (Medium): 8 runs gave
  departure+reception, halt loop, reception, slow line, halt loop, departure, departure+slow line, reception; the advanced starter
  moved only on departure runs and the slow-line signal copies appeared only on slow-line runs; 134 draw calls. 3 new tests.

### V5 · Free the parked loop on Varied runs — S
At KZJ, IGP and HIJ, on a run picked for a loop departure, the parked train on one loop is not placed for that run. Visible change:
one parked train fewer at those stations on such runs. **Cost:** −1 parked train.

**Built 2026-12-25 (V5).** Kazipet and Hijli have one loop at the origin (T3), taken by the origin's parked 12-coach rake;
Igatpuri has the rake on T3 and its two banker locos on T4. When the picker forces a loop departure and no loop is free,
`planPlayerDeparture` tries again without one parked rake at the origin (`freeableParkedLines` in reception.js: rakes only,
never a line with bare locos, so Igatpuri's sourced bankers stay). The left-out line is `game.departure.freedParked`
(snapshot `freedParked`); Train.jsx leaves that rake out of its vehicle list for the run. Game assumption: that rake has left
before your train. **Result:** loop departures possible on **104 of 104** leg directions (was 98). Checked in the browser on
KZJ→BPQ (Medium): the player stood on T3 beside PF 2/3 with the blue rake gone (89 draw calls); on the next run, without a loop
departure, the rake was back on T3. 1 new test.

### V6 · Defaults for new players — owner's decision
Today every feature is off until a player opens Settings. Option: **new players** (no saved settings) start with Routing: Varied and
Traffic: Busy. Anyone with saved settings keeps them. This **breaks rule 3** ("defaults stay as before"), so only the owner can
decide it. Before it ships: measure FPS with Busy on **Low** (only Medium was measured, 60 FPS on Howrah–Bandel), and Trunk line,
which is not yet measured.
- **Alternative that keeps rule 3:** a one-time card on the title screen, "New: varied routes and busy lines — turn on?", with
  Yes / Not now.

**Built 2026-12-25 (V6, owner: Varied + Busy on).** `state/playerDefaults.js` (pure, +test): a browser with no `brs-settings`
(or an empty one) starts with Routing: Varied and Traffic: Busy; anyone with saved settings gets As before / Light for any of the
two keys their settings lack (settings saved before FB3/FB7 have neither), so nobody who has played before is changed. Node
(tests, the mobile golden scripts) has no localStorage and keeps As before / Light, so the golden data is unchanged. Low graphics
already caps Traffic at Busy and Ultra Low at Light (`effectiveLevel`).
- **Measured first** (M4, Chrome, pane on screen, 10–12 s each, cab view):

  | Route | Graphics | Traffic | FPS | Slowest 1 % | Draw calls |
  | --- | --- | --- | --- | --- | --- |
  | Howrah–Bandel, origin | Low | Busy | 59.9 | 38 ms | 90 |
  | Howrah–Bandel, origin | Medium | Busy | 60.0 | 37 ms | 121 |
  | Delhi, origin | Low | Busy | 60.0 | 32 ms | 114 |
  | Delhi, origin | Low | Trunk line (capped to Busy) | 59.9 | 28 ms | 114 |
  | Delhi, origin | Medium | Trunk line | 59.9 | 27 ms | 174 |
  | Delhi, 7 km, settled | Medium | Trunk line | 60.1 | 18 ms | 156 |

  The first seconds after a 7 km jump dropped to 54 fps (the world building around the camera, not the traffic). Not measured:
  weak hardware (this browser cannot throttle the CPU), and a long drive in real time.
- Checked in the browser: with storage cleared the game started with Routing Varied and Traffic Busy (Settings showed both) and
  stored nothing until a setting changed; with old settings lacking both keys it started with As before / Light.

### V7 · Single-line crossings on the network — L, separate project
FB11 needs real single-line stretches. Every leg is double line in the cited data, so this means **new cited corridor legs** (for
example on the Konkan Railway or the Madurai–Rameswaram line), with distances, stations and crossing stations from sources, added
through `docs/network-data` and `build-network.mjs` (never hand-edited). Research first, then a plan of its own.

**Research, 2026-12-25 (not built).** Full notes with every URL: `docs/network-data/research/v7-konkan.md` and `v7-others.md`
(two research agents; both stopped early at the account's usage limit, so gaps are marked there).
- **No code is needed for crossings:** flipping BZA→GDR and NDLS→AGC to single line in memory, `generateLeg` gave crossing-station
  layouts at every intermediate station, `validateRoute` passed and FB11 planned a crossing on 20 of 20 runs. A leg with no station
  between its hubs (like KYN→IGP) cannot have one. A new corridor needs only data: its JSON in `docs/network-data`, a `TERRAIN` choice
  per leg, `coords.json` (Wikidata), `HUB_LATLON` in `mapLayout.js`, optionally station facts. A corridor not joined to the network
  still works on its own (the planner offers no trip between it and other hubs).
- **Konkan Railway (best sourced):** single line Veer–Majorda (km 46.9–434.8 from Roha) and Madgaon–Thokur (442.5–738.4);
  Roha–Veer doubled 2021 and Majorda–Madgaon double (KRCL, PIB); fully electrified since March 2022 (KRCL); 120 km/h (Wikipedia,
  secondary press); 68 of its 72 stations have loops (KRCL counts; which 4 are halts not found). Joins Mumbai at Roha: CSMT–Panvel
  69 km + Panvel–Roha 75 km, double since March 2026 (PIB). Full station chainage from Wikipedia's route diagram (schedule km on
  long-distance trains are KR's inflated chargeable km, about 1.4×, so not used). Hubs: ROHA 0, RN 203.6, MAO 442.5, UD 691.9 or
  BTJL 610.7, MAJN ~755. Features: Karbude tunnel 6.5 km, Natuwadi 4.4, Tike 4.1, Berdewadi 4.0; Panval viaduct 424 m with a 64 m
  pier; Sharavathi bridge 2,066 m; Zuari/Mandovi 124.2 m spans (bridge lengths not found).
- **Bengaluru–Hassan–Mangaluru (good, joins SBC and MAJN):** single line, electrified after the 55 km Sakleshpur–Subrahmanya ghat
  (57 tunnels; electric trial 28 Dec 2025, Wikipedia). Gradient (1 in 50 vs 55) and bridge counts conflict between sources; no
  sectional speed found; use Wikipedia chainage (etrain km look inflated). With Konkan it closes a loop CSMT–Konkan–MAJN–HAS–SBC.
- **Jammu–Srinagar–Baramulla (famous, alone on the map):** single line, 324 km, Wikipedia chainage; electrification unverified,
  speeds conflict (100 vs 110–130), six station codes missing; joins the game only through NDLS (far). The map frame must grow north.
- **Madurai–Rameswaram (161 km, alone):** single line, all 17 codes and km (etrain.info matches Wikipedia); new Pamban bridge 2025
  (figures from search summaries only; PIB pages refused); electrification of the last part unverified.
- **Kollam–Sengottai:** single line, electrified 2024, but only 94 km and far from any hub: not recommended.
- **Proposal:** build Konkan first (corridor `konkan`: CSMT–ROHA double, then ROHA–RN, RN–MAO, MAO–(UD|BTJL), –MAJN single; Roha–Veer's
  47 double km inside a mostly single leg is a labelled game assumption), then Bengaluru–Hassan–Mangaluru once its conflicts are
  settled. Jammu–Baramulla and Madurai–Rameswaram later, after their gaps are filled.

### Not planned
- **KYN–IGP (Kasara ghat):** no routing event fits (tunnels, bridges and the ghat's yards). It keeps its own character: bankers, the
  climb and traffic, and FB1–FB6 still apply.

## 3. Order and rough size

| Step | What | Size | Needs |
| --- | --- | --- | --- |
| V1 | Coverage test and report | S | – |
| V2 | Departure crossover slides out | S | V1 |
| V3 | Slow line on more legs | M | V1 |
| V4 | Variety picker | M | V1 (better after V2, V3) |
| V5 | Free the parked loop | S | V2 |
| V6 | Defaults for new players | S + measuring | owner's decision |
| V7 | Single-line corridor legs | L | research, own plan |

## 4. Owner's decisions (2026-12-25)

| Step | Decision |
| --- | --- |
| V1 coverage test | Yes |
| V2 departure crossover slides out | Yes |
| V3 slow line on more legs | Yes (short 1.3–2 km lines: still to decide when V3 starts) |
| V4 variety picker | Yes (wrong-line working in Incidents: Occasional: still to decide when V4 starts) |
| V5 free the parked loop | Yes |
| V6 defaults | New players start with Routing: Varied and Traffic: Busy; saved settings are kept. Measure Busy on Low first |
| V7 single-line corridor legs | Yes, as a separate research project with its own plan |

