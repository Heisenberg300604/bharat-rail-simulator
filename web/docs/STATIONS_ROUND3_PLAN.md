# Stations, round 3: overbridge, level crossing, more platforms

Status: **steps 0–3 built 2026-12-22** (web), steps 4–8 are proposals. Approve each step separately.
Built in code (`stationFob.js`, `levelCrossing.js`) instead of as Blender files, so the bridge adds no draw calls and no download.

## 1. In plain words

The overbridge and the level crossing look artificial mainly because parts are missing. The
overbridge roof floats with nothing holding it up. The gate is a black box with a stick. Real ones
are full of thin steel: posts, braces, railings, steps. Adding those parts costs very little,
because each station is already drawn as a few large merged meshes ("draw calls" = separate
drawing orders to the graphics card; "triangles" = the small pieces every shape is made of).

- **"Overhead bridge"** is taken to mean the station foot overbridge (FOB).
- **"Railway crossing"** is taken to mean the level crossing (road over the tracks, with gates).
  Where tracks join near stations (turnouts) is covered too, in step 6.
- The game has **no road overbridge** over the railway. Step 4 offers one.
- **Only 2 routes have level crossings** (Delhi–Ghaziabad and Howrah–Bandel, 3 each). None of the
  52 Bharat Network legs has one, so a better gate is not seen there until step 4 is done.

## 2. What looks artificial, most noticeable first

Seen in the game on Medium, 1280×720, Rich scenery, Real stations. The order is my judgement.

| # | Now in the game | What photos show | Step |
|---|---|---|---|
| 1 | **FOB:** the roof is a flat slab floating above the deck, with no posts. No railings along the sides. Stairs are smooth tilted planks. One square post per platform. Stairs and escalators cut through the platform roof | Steel girders or a truss on braced columns; roof posts every few metres; low pitched sheet roof; railings with bars or mesh; real steps with handrails and a landing; side panels and boards | 1 |
| 2 | **Level crossing gate:** black box, T-shaped lamp bar, thin red/white boom | Yellow/black boom with a red STOP disc, counterweight, and an open winch on a striped pedestal | 2 |
| 3 | **Gate lodge and surroundings:** plain box with a red slab roof and a blank yellow board; no fence, height gauge, road signs or stop line; plain black road | Small yellow or brick lodge with door, window and veranda; striped fences; height gauge frame; road signs; block or panel surface between the rails | 2 |
| 4 | **Bug at LC-42:** the road disappears under the 3rd and 4th lines, and waiting people stand on those tracks | Road level with every rail; people behind the gate | 0 |
| 5 | **Platform roofs:** flat slabs on single posts with an empty dark underside, the same in every city | New Delhi: blue sheet roofs. Chennai: long blue ridged roofs. CSMT and Mumbai Central: halls with steel trusses | 5 |
| 6 | **Turnouts:** rails and sleepers simply overlap | Moving blades, crossing nose, check rails, long sleepers, point machine box | 6 |
| 7 | **Big stations look small:** 6 platforms at most | 9 to 18 platforms | 7 |
| 8 | **Terminus shape:** the building stands beside the tracks in open grass. New Delhi's windows are painted on its flat roof too | At CSMT, Mumbai Central and Chennai Central the building stands across the end of the tracks | 8 |

The check rails at the level crossing already exist in the track code, so they are not on the list.

## 3. How many platforms?

A "platform" here means one numbered platform edge.

| Station | Real | In the game now | Suggested most | Width at that size |
|---|---|---|---|---|
| New Delhi (NDLS) | 16 | 6 (4 on the Delhi–Ghaziabad route) | **12** | about 104 m |
| Mumbai CSMT | 18 (11 long distance + 7 suburban) | 6 | **12** | about 104 m |
| Mumbai Central (MMCT) | 9 (5 main + 4 suburban) | 6 | **9, all** | about 78 m (estimate) |
| Chennai Central (MAS) | 17 (12 main + 5 suburban) | 6 | **12, all main ones** | about 104 m |

Real counts match `docs/station-data/stations.json` and Wikipedia.

**What the budget allows.** I ran the station builder with more platforms at New Delhi:

| Platforms | 6 (now) | 8 | 10 | 12 | 16 |
|---|---|---|---|---|---|
| Station triangles | 48,802 | 61.6k | 72.7k | 84.8k | 108.1k |
| Extra draw calls for the station mesh | 0 | 0 | 0 | 0 | 0 |
| Tracks | 6 | 8 | 10 | 12 | 16 |
| Farthest edge from the main line | 51 m | 69 m | 87 m | 104 m | 140 m |

- Today's New Delhi platform view is about 160 draw calls and 2.4–2.6 million triangles, mostly
  trains. The station itself is not the limit.
- The real costs are extra track (estimate: 26k triangles per km, so roughly +250k for six more
  tracks), people, and parked trains. **Keep the number of parked trains as it is.**
- 16 or 18 could be drawn, but the far ones hide behind trains and make the yard very wide. I
  suggest stopping at 12. These totals are estimates until built and measured on weak hardware.

**What adding platforms touches**

| Area | Change needed |
|---|---|
| Track layout | New layouts in `stationLayouts.js`. Each yard track now starts 70 m before the previous one; with 12 tracks the yard would run about 1.1 km past the platforms, so this must be tightened for the new layouts only |
| Signals and crossovers | Check signal positions and the reception path (`reception.js`) in the longer yard |
| Terrain width | The flat ground must reach past the last track (`terrain.js`) |
| Scenery-free yard | Clear width on the right is 60–125 m now; 12 platforms need more, plus the stabling yard beyond (`generateLeg.js`, `placement.js`) |
| Route validation | `MAX_PLATFORM_FACES`, `hubLayoutFor`, and the tests in `network.test.js` that expect 6 |
| Overhead wires | One beam spans all tracks now; at 100 m it needs columns between tracks |
| Mobile port | Golden data for stations, track, terrain, scenery, crowd, boarding and signalling changes. The Unity code needs matching work, or its tests fail |

## 4. Steps

Rules for all steps: Classic stations and Classic scenery stay exactly as they are. No new
dependencies, no paid assets, photos for reference only. Costs are estimates for Medium. Size:
S = small, M = medium, L = large.

### Step 0 · Fix the level crossing bug (S)
- **Changes:** the road meets the rails of every line; people wait behind the gates.
- **How:** code. **Files:** `Road.jsx` (`crossingY`), `Crowds.jsx` (fixed positions 8.5 and −14).
- **Cost:** 0 draw calls, almost 0 triangles, no download. **Risk:** low.
- **Check:** LC-41, 42 and 43 from the cab, the road and above; vehicles do not sink or jump.

### Step 1 · New foot overbridge (M) — recommended first
- **Changes:** two deep side girders, braced column pairs, railings with bars, roof posts about
  every 3 m, low pitched sheet roof, real steps, a landing, handrails, side panels and a gap in
  the platform roof where stairs pass. Three looks: New Delhi (blue steel, sheet roof), Mumbai
  (grey truss), Chennai and others (plain girder). City matching is a game choice.
- **Size:** deck 4 m wide now. Use 3.66 m (small stations) and 6 m (large): both appear as Indian
  Railways standard widths, but I read that only in a search result.
- **Clearance:** the rule is at least 6.25 m above the rail with overhead wires. The deck is 8.34 m
  above it now, so a girder about 1 m deep fits. Move any wire beam that would touch it.
- **How:** code, because the bridge length differs at every station. New file
  `world/stationFob.js`, called from `stationBuild.js` and `stationBuildings.js` (New Delhi's
  second bridge and Vijayawada's long one).
- **Cost:** +0 draw calls, +10–25k triangles per station, no download.
- **Risk:** low to medium: thin bars can shimmer at a distance, so use fewer and thicker bars.
- **Check:** compare with photos from the cab, platform, deck and side at New Delhi, CSMT, Chennai
  and Faridabad; no part cuts a roof, wire or train; Classic unchanged.

### Step 2 · New level crossing (M)
- **Changes:** yellow/black booms with STOP disc and counterweight, winch pedestal, lamps, bell;
  a proper lodge with a readable number board; height gauge; striped fences; road signs; stop
  line; speed breakers; block surface between rails.
- **Measurements:** gate posts at least 3 m from the nearest track centre; lodge at least 6 m from
  the track centre and the road edge; height gauge 8 m before the gate at 4.78 m; fence 15 m each
  side; speed breaker about 20 m before (training slides, see sources). Yellow/black comes from
  photos; I found no rule for the colour.
- **How:** Blender for the gate, lodge and height gauge (same method as the wire mast and signal
  models); code for road, fences and signs.
- **Files:** `Road.jsx`, `Crowds.jsx` (gatekeeper position), new `.glb` files,
  `docs/ASSET_CREDITS.md`. Old gate stays for Classic and while the model loads.
- **Cost:** now 7 draw calls per crossing; aim for 7 or fewer by merging the fixed parts.
  +10–20k triangles per crossing, 60–150 KB download.
- **Risk:** medium: the moving boom must still match gate timing and where vehicles stop.
- **Check:** gates open, closing and closed, day and night, from the cab at speed and from the road.

### Step 3 · Look again and correct (S)
- Put photos and game pictures side by side for steps 1 and 2, list what is still wrong, and fix it
  before moving on. This is the "iterate until it's good" you asked for.

### Step 4 · Crossings on Bharat Network legs, and road overbridges (M–L)
- **Changes:** some level crossings on network legs, plus a concrete road overbridge near towns.
  Positions would be game assumptions unless looked up. Rule: at least 5.87 m above the rail.
- **How:** code. **Files:** `generateLeg.js`, `validateRoute.js`, `Road.jsx`, `Structures.jsx`,
  `richScenery.js`, tests.
- **Cost:** up to +7 draw calls per crossing in view; +1–2 per bridge and 2–5k triangles.
- **Risk:** medium to high: network legs have no road traffic now, and incidents, track sounds,
  neutral sections, terrain and mobile golden data all use crossing positions.
- **Check:** every leg passes validation; drive three legs.

### Step 5 · Platform roofs and details by city (M)
- **Changes:** trusses and purlins under roofs, sheet-metal ridges, blue roofs at New Delhi and
  Chennai, arched truss hall at the Mumbai termini, granite-like floor, better benches, lattice
  wire beams.
- **How:** code. **Files:** `stationBuild.js`, `stationBuildings.js`, `textures.js`,
  `TrackRoute.jsx` (wire beams).
- **Cost:** +0–1 draw calls, +15–40k triangles per station, no download.
- **Risk:** medium: must not hide signals or block the bird's-eye view of the train.
- **Check:** each of the four stations from the cab, platform and above, day and night.

### Step 6 · Real turnouts near stations (M)
- **Changes:** switch blades, crossing nose, check rails, long sleepers, point machines. The
  overlapping sleepers are removed there. Look only: trains keep the same path.
- **How:** code for rails; the point machine box can be code too.
- **Files:** `TrackRoute.jsx`, `trackLayout.js`. Rich scenery only.
- **Cost:** +1–2 draw calls, about 2–4k triangles per turnout, no download.
- **Risk:** medium: the angle differs at each turnout. Track golden data may change.
- **Check:** New Delhi and Mumbai Central yard from the cab and from above.

### Step 7 · More platforms (L)
- **Changes:** first 10 platforms at New Delhi as a trial. If it holds 60 FPS on weak hardware, go
  to 12 there, at CSMT and at Chennai, and 9 at Mumbai Central. Decide for each station by name,
  so other large hubs keep 6.
- **How:** code. **Files:** `stationLayouts.js`, `stationRules.js`, `generateLeg.js`,
  `buildRoute.js`, `validateRoute.js`, `terrain.js`, `placement.js`, `TrackRoute.jsx`,
  `Crowds.jsx`, `reception.js`, tests. See section 3.
- **Cost:** 12 platforms: +36k station triangles, roughly +250k for track, some draw calls for
  track sections and people (not measurable before building). No download.
- **Risk:** high. Do it after step 1, so the longer bridge is built once.
- **Check:** all route tests; arrive and depart at each station; trains on the outer lines; measure
  Low and Medium on a weak machine.

### Step 8 · Terminus shape and city look (L, optional)
- **Changes:** at CSMT, Mumbai Central and Chennai Central, a cross platform, visible buffer stops
  and the building across the end of the tracks. Fix the windows painted on New Delhi's roof (the
  fix alone is S and can go with step 5).
- **Question:** a station forecourt (autos, taxis) was dropped on 2026-12-19 (ST6). It is **not**
  included unless you ask for it.
- **Files:** `stationBuildings.js`, `stationBuild.js`, `stationLayouts.js`.
- **Cost:** +0–2 draw calls, +10–30k triangles per station. **Risk:** medium.
- **Check:** start and end a journey at each terminus.

## 5. Order, and what cannot be built at the same time

Suggested order: **0 → 1 and 2 → 3 → 5 → 6 → 7 → 8**, with step 4 whenever you want crossings on
more routes.

| Steps | Shared files | Result |
|---|---|---|
| 1, 5, 8 | `stationBuild.js`, `stationBuildings.js` | one after another |
| 0, 2, 4 | `Road.jsx` (0, 2 and 7 also share `Crowds.jsx`) | one after another |
| 4, 7 | `generateLeg.js`, `validateRoute.js` | one after another |
| 5, 6, 7 | `TrackRoute.jsx` | one after another |
| 7, 8 | `stationLayouts.js` | one after another |
| **1 and 2** | none | **can run together** |

Steps 1, 5, 7 and 8 change the station golden data used by the mobile port; step 4 also changes
route data, and steps 0 and 2 may change crowd data. Regenerate it only together with the matching
mobile work.

## 6. Questions for you

1. Start with steps 0, 1 and 2?
2. Is 12 platforms at most fine, with all 9 at Mumbai Central?
3. Do you want level crossings on the Bharat Network legs (step 4)?

## 7. Not checked

- The current official Schedule of Dimensions (2022), the level crossing chapter of the track
  manual (2024) and the RDSO bridge and barrier drawings did not open. Measurements come from the
  training material below and should be checked again before building.
- Exact platform widths at the four stations: not found. The game uses 8–9 m.
- FPS was not measured, because other work was using the graphics card.
- Photos show different years; stations under rebuilding may look different today.

## 8. Sources

**Measurements**
- Clearances for foot and road bridges, platforms, track spacing (IRIMEE training, based on the
  2004 edition): https://rskr.irimee.in/sites/default/files/SOD-EXPLANATION.pdf
- Level crossing distances (training slides):
  https://www.slideshare.net/slideshow/level-crossing-check-rail-indian-railways-material/267468401
- Seen only as search results, not opened: RDSO lifting barrier SPN/208/2012,
  https://rdso.indianrailways.gov.in/uploads/spn_208_2012_Amdt_1.pdf; standard FOB widths,
  https://indianrailways.gov.in/railwayboard/uploads/directorate/civil_engg/2024/26_04_2024%20_%20Comprehensive%20inspection%20and%20maintenance%20.pdf

**Platform counts**
- https://en.wikipedia.org/wiki/New_Delhi_railway_station
- https://en.wikipedia.org/wiki/Chhatrapati_Shivaji_Terminus
- https://en.wikipedia.org/wiki/Mumbai_Central_railway_station
- https://en.wikipedia.org/wiki/Chennai_Central_railway_station

**Photos: overbridges**
- https://commons.wikimedia.org/wiki/Category:Footbridges_at_New_Delhi_railway_station
- https://commons.wikimedia.org/wiki/File:New_Delhi_platform_13.jpg
- https://commons.wikimedia.org/wiki/File:Platform_14_and_15_of_New_Delhi_railway_station.jpg
- https://www.thehindu.com/news/cities/Mangalore/one-more-fob-to-be-extended-to-new-platforms-in-mangaluru-full-scale-passenger-shelter-to-come-up-before-monsoon/article67755260.ece
- https://www.financialexpress.com/business/railways-indian-railways-foot-over-bridge-fob-construction-over-the-past-years-passenger-safety-first-enhances-comfort-and-convenience-3320479/
- https://indtoday.com/indias-first-ever-stainless-steel-foot-over-bridge-opened-at-naupada/

**Photos: level crossings**
- https://commons.wikimedia.org/wiki/File:Thudiyalur_railway_gate_coimbatore_1.jpg
- https://commons.wikimedia.org/wiki/File:Manned_level_crossing.jpg
- https://commons.wikimedia.org/wiki/File:Railway_Gatekeeper_in_Kerala,_India.jpg
- https://commons.wikimedia.org/wiki/File:Dhubulia_Rail_Gate_-_panoramio_(1).jpg
- https://commons.wikimedia.org/wiki/File:47_T_Railway_Gate_-_Simurali_1020268.JPG

**Photos: stations**
- https://commons.wikimedia.org/wiki/File:New_Delhi_Railway_station_from_flyover_bridge.jpg
- https://commons.wikimedia.org/wiki/File:Platform_10-11_of_New_Delhi_railway_station.jpg
- https://commons.wikimedia.org/wiki/File:Platform_16_of_New_Delhi_Railway_Station.jpg
- https://commons.wikimedia.org/wiki/File:Platform_at_MAS.JPG
- https://commons.wikimedia.org/wiki/File:Mumbai_Central_Station-Interior_view.jpg
- https://commons.wikimedia.org/wiki/File:Mumbai_Central_Local_station-_View_from_FoB_(northward).jpg
- https://www.freepressjournal.in/mumbai/mumbai-iconic-csmt-stations-platform-extension-project-reaches-70-completion
- Bing image searches for aerial views of New Delhi, CSMT and Chennai Central, and for turnouts
  (small previews only)
