# Fleet and sounds plan (2026-12-22)

**Status: F1 (orange Vande Bharat) built 2026-12-23. F2 (same day): the WDM-3D has its own diesel engine sound, generated in code, and exhaust smoke; the recordings below and the WAG-9 hum are not used yet. F3–F9 are plans only; nothing is downloaded.** One step per approval (CLAUDE.md §2 rule 9), easiest useful step first.
Continues E1–E9 of `ENHANCEMENTS_PLAN.md`. Existing research it relies on: `train-research/vande-bharat-spec.md`,
`train-research/amrit-bharat-spec.md`, `ASSET_CREDITS.md`.

Sources: **WP** = English Wikipedia class page. Effort S/M/L is a judgement. "Views" = English Wikipedia user page views, Jun–Nov 2026
(general interest, not a poll of railfans).

## 1. Build order

| Step | What | Why here | How | Effort |
| --- | --- | --- | --- | --- |
| **F1 ✓ built** | Orange (saffron-grey) Vande Bharat | Highest interest checked (251,100 views); body, doors, saloon and physics exist | New paint zones on our own `vb-cab` / `vb-mid`, two extra model files. Not a colour swap: whole nose cap saffron, other stripe heights (spec §livery) | S |
| **F2** | Real diesel sound + exhaust smoke for the WDM-3D; real WAG-9 hum | The WDM-3D sounds electric today; F8 needs the same sound system | §3. Per-loco sound sets, which do not exist yet | M |
| **F3** | WAP-5 | Physics already wired; F5 needs it | New original Blender body | M |
| **F4** | LHB sleeper and general coaches | The most common coaches missing; F5 needs them | Owner's LHB model with barred windows and no roof AC units; red-grey livery | S–M |
| **F5** | Amrit Bharat (push-pull) | 94,780 views; new way to drive | F3 body + one streamlined nose, a loco at each end (`rearLoco`, Option A), F4 coaches + LHB SLR in its livery | M |
| **F6** | Container train (BLC flats) | Cheap variety for freight | New simple wagon, containers with invented names only | S–M |
| **F7** | WAG-12B | 35,131 views; most powerful IR loco here | One new section drawn twice, physics for a twin loco | M |
| **F8** | WDP-4D, then WDG-4D | Second diesel family, very common | New body shared by both; F2's sound system with the EMD recording | M–L |
| **F9** | MEMU local | How many people meet a train; needed for suburban runs | New driving car, trailers, motor sounds | L |

Small extras to slot in anywhere: **WAP-1** (WAP-4 body repainted; photos show the same body family, headlight position differs between
units, keep the CC BY credit) and **WDM-3D dynamic brake** (WP: 17.94 tf = 175.9 kN peak; `gameConfig.js` still says no figure is sourced).

Later or not now: WDM-3A (shorter body than the WDM-3D, not a rescale), WAG-7, Vande Bharat Sleeper (140,051 views, but no dimensions found and
only 4 photos in its main Commons category), WDS-6 shunter (needs shunting gameplay). **Skip Namo Bharat:** it runs on 1,435 mm track (WP).

## 2. Coaches and wagons

| Item | What it needs |
| --- | --- |
| LHB sleeper, LHB general | F4 |
| Rajdhani in Tejas-style paint, Antyodaya, Garib Rath | Paint on existing or F4 bodies; layout to be checked against photos first |
| Pantry car (LHB and ICF) | Its own window pattern + roof vents; one per rake, in the middle |
| AC first class, chair car | Window pattern; a chair-car interior would also fix the Shatabdi's sleeper berths |
| Parcel van, mail van | Not researched in depth yet |
| Double-decker, Vistadome | New bodies (M each) |
| BOBRN hopper, BOST steel wagon | S each, on the BOXN bogies |
| BCACBM car carrier | New double-deck wagon |

The rake builder (choose each coach) becomes worthwhile after F4, when there are enough different coaches.

## 3. Sounds

### What the game does today
Every loco shares one set (`loco-*` files, first file per slot) and one default horn. A horn per loco already works
(`LOCOMOTIVES[id].horn`), but no recording is known to be a particular class. Engine sounds per loco need new code (F2).

### Recordings checked on 2026-12-22
Licences read on the pages. Loudness and spectrum measured second by second on the **preview/low-quality streams**; nobody has listened yet.

| Recording | Licence | Measured | Use |
| --- | --- | --- | --- |
| WAG-9 at Dum Dum, 0:26, Projjalm — https://commons.wikimedia.org/wiki/File:A_WAG-9_changing_track_at_Dum_Dum_Junction.webm | CC0 | Close pass; a tone fixed at about 1,002 Hz that rises with nearness. Probably converter noise (inferred). Platform voices possible | WAG-9 hum; stand-in for WAP-7/WAP-5 |
| "4000+hp v-16 emd locomotive", 1:27, kicknit79 — https://freesound.org/people/kicknit79/sounds/135700/ | CC0 | Builds up for ~30 s, then steady ±1 dB for ~55 s. Page: load test, notch 8 | EMD full power (F8); full-power layer for F2 until an ALCO one is found |
| "bangalore_zug_steht", 4:54, nikitralala — https://freesound.org/people/nikitralala/sounds/239021/ | CC0 | First ~3 min steady, ~97 % of energy at 47 Hz; then 10 dB quieter. Class not stated | Diesel idle; needs added mid tones or phones and laptops will not play it |
| WDM-2A bankers, 5:47, Loco Lover — https://commons.wikimedia.org/wiki/File:WAG9_and_WAG5_electric_locomotives_with_freight_trains_and_WDM2A_diesel_bankers_-_Indian_Railways.webm | CC BY 3.0, **licence review pending** | Diesels in frame at ~115–130 s and ~303–340 s; no beat found, so no sign of music; voices or wind not ruled out | ALCO under load and passing |
| SŽ 664 (GM licence), 1:50, Work With Sounds — https://commons.wikimedia.org/wiki/File:WWS_Locomotive664-11882118220REAGAN8221.ogg | CC BY 4.0, permission confirmed | Horn at ~24 s and ~38 s, close pass ~45–50 s, steady ~57–100 s | EMD pass-by / running |
| Train car coupling, 0:50, toam — https://freesound.org/people/toam/sounds/198605/ | CC BY 3.0 | Separate bangs, quiet between them | Coupler slack and coupling |
| Mumbai local starting, 1:33, chhavi — https://freesound.org/people/chhavi/sounds/471832/ | CC BY 4.0 | Steady rise from standstill, announcement included | F9 |

Not usable for its label: "WAP-7 & WAG-5" at Dum Dum — one burst under half a second, loco far away.
**Still missing:** a horn proven to be one class, a clean ALCO idle or notch set, tap changer (WAP-4), circuit breaker, Vande Bharat chime.

The friend's pack (`RailGameAssets.zip`) holds a full WDM notch set. It would be the best diesel source, but only with the friend's written
statement that they recorded it themselves.

### How F2 would work

**Built 2026-12-23 (diesel part):** `simulation/dieselEngine.js`, `audio/dieselSynth.js`, `audio/dieselVoice.js`, `components/Train/DieselSmoke.jsx`. To use recordings later, replace the generated loops in `dieselVoice.js`. Full speed 1,050 rpm at 3,300 hp: 251 ratings table (Fairbanks Morse). Idle 400 rpm, even notch steps, lag and smoke are game assumptions.
1. `LOCOMOTIVES[id].sound`: `electric` (today's set, default, unchanged), `threePhase`, `diesel`.
2. Diesel: idle and full-power loops crossfaded and pitched by an engine speed that follows the lever in 8 notches with lag; no blower/inverter tones.
3. Smoke: one instanced puff mesh, thicker when notching up; +1 draw call, off on Ultra Low.
4. Loaded only when that loco is chosen (`ON_DEMAND`), so other players download nothing extra.
5. Check by recording the game's real output and by the owner listening, not only by triggers.

### Horns from followers
Ask for original files (not sent through WhatsApp, which compresses them) with: loco class and number, place, date, 15–30 m away, no talking or music.
Public platforms, roads and footbridges only; never on tracks, in yards or cabs, and never ask the crew to blow the horn.
**Before a public call:** Indian Railways' photography/recording rules for this use are unresolved; ask the zonal public relations office.
Permission text to collect with each file: *"I recorded this myself on [date] at [place]; the loco was [class, number]. It contains no music or anyone
else's recording. I release it under CC0 1.0 / CC BY 4.0, so Bharat Rail Simulator and others may edit and use it, also commercially. Credit me as [name]."*

## 4. Key figures (WP unless stated)

| | Axles | Length | Weight | Power | Starting effort | Top speed |
| --- | --- | --- | --- | --- | --- | --- |
| WAP-5 | Bo-Bo | 18.162 m | 78 t | 6,000 hp | 258 kN | 160 km/h |
| WAG-12B | 2 × Bo-Bo | 38.4 m | 180 t | 9,000 kW | 705 kN | 120 (IRFCA: 100) |
| WDP-4D | Co-Co | not found | 123 t | 4,500 hp | 429 kN (IRFCA: 399) | 135 km/h |
| WDG-4 | Co-Co | 21.26 m | 126 t | – | 540 kN | 105 km/h |
| WAP-1 | Co-Co | 18.794 m | 112 t | 3,800 hp | about 220 kN | 130 km/h |

LHB coach: 23.54 m body, 3.24 m wide, 4.039 m high, bogie centres 14.9 m. BLC flat: 14.566 m (A) / 13.165 m (B) over couplers, deck 1,009 mm
(Jupiter Wagons); bogie centres not found. MEMU power, weight and height not found: needed before F9.

## 5. Models and cost
- No free, finished model exists for WAP-5, WDP-4D or WAG-12B: the Sketchfab ones are CC BY but have no textures. Plan on original Blender models,
  photos as reference only. No dimensioned drawings were found, so some details will come from photos.
- Budget per new vehicle: 20–75k triangles, under ~1 MB. Only the chosen train's models are needed at the start.
  Draw calls to be measured per step on Medium.
- Work stays in `web/`; desktop and Android get it in a later port.
