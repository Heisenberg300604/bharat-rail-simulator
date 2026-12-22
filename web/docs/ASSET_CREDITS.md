# Asset Credits

Every third-party asset must be listed here **before** it is committed. Each entry
needs its source page, creator, licence (checked on the asset page itself) and
the date it was checked.

## Third-party assets

### WAP-7 locomotive 3D model
- **File(s):** `public/assets/models/locomotive/wap7.glb`, with the licence copy
  `wap7-LICENSE.txt` next to it.
- **Title:** "WAP 7 Indian Locomotive Low Poly model"
- **Source page:** https://sketchfab.com/3d-models/wap-7-indian-locomotive-low-poly-model-1935cec9ac9446e3b2524ad73f0902a4
- **Creator:** knitro_builds / knitro_vedant (https://sketchfab.com/knitro_builds)
- **Licence:** CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/). "Author
  must be credited. Commercial use is allowed." Verified via the Sketchfab API
  (`/v3/models/1935cec9…`) on 2026-11-07: license `CC Attribution`,
  `isDownloadable: true`.
- **Downloaded from:** the identical files mirrored at
  https://github.com/madhavchaturvedi005/indian-raiilway-3D (`public/assets/wap_7_indian_locomotive_low_poly_model/`).
  CC BY permits redistribution. The credit goes to the original author, not the
  mirror.
- **Attribution text (required, shown on the title screen):**
  This work is based on "WAP 7 Indian Locomotive Low Poly model"
  (https://sketchfab.com/3d-models/wap-7-indian-locomotive-low-poly-model-1935cec9ac9446e3b2524ad73f0902a4)
  by knitro_builds (https://sketchfab.com/knitro_builds), licensed under CC-BY-4.0
  (http://creativecommons.org/licenses/by/4.0/).
- **Modifications** (with `@gltf-transform/cli optimize`): meshes joined and
  simplified, meshopt-compressed, textures resized to 1024 px and converted to
  WebP.
  - Before: 35 MB, 225k triangles, 31 meshes.
  - After: 2.9 MB, about 131k triangles, 9 materials.
  - At runtime, meshes are merged per material.
- **Original source file:** not kept in the repo (35 MB). Re-download it from
  the source page.
- **⚠ Open question for the project owner:** the body texture appears to be made
  from photographs of real locomotives. It shows real fleet numbers (30622,
  39436), "INDIAN RAILWAYS" / "भारतीय रेल" lettering and an Indian flag decal.
  The CC BY licence covers the model as published, but the origin of the
  photographs can't be verified. Before sharing publicly, decide whether to
  keep it or repaint the livery texture.

### WAG-9 locomotive 3D model
- **File(s):** `public/assets/models/locomotive/wag9.glb`, licence copy `wag9-LICENSE.txt`.
- **Title:** "Wag 9 Indian Locomotive Lowpoly count"
- **Source page:** https://sketchfab.com/3d-models/wag-9-indian-locomotive-lowpoly-count-665150d63c6146e0b361c1020a87074e
- **Creator:** knitro_vedant (https://sketchfab.com/knitro_vedant), the same creator as the WAP-7.
- **Licence:** CC BY 4.0. Verified via the Sketchfab API on 2026-11-08: license
  `CC Attribution`, `isDownloadable: true`.
- **Downloaded from:** the identical file mirrored at
  https://github.com/madhavchaturvedi005/indian-raiilway-3D (`public/assets/wag_9_indian_locomotive_lowpoly_count.glb`).
- **Attribution text (shown on the title screen):** This work is based on "Wag 9
  Indian Locomotive Lowpoly count" by knitro_vedant, licensed under CC-BY-4.0.
- **Modifications:** `@gltf-transform/cli optimize` (simplify, meshopt, 1024 px
  WebP). Before: 23.8 MB, 290k triangles. After: 1.74 MB, about 105k triangles.
- Used as a selectable player loco and on the AI goods train.

### WAP-4 locomotive 3D model
- **Title:** "WAP-4 | Indian Electric Engine Locomotive"
- **Source:** https://sketchfab.com/3d-models/wap-4-indian-electric-engine-locomotive-ed30919c961142c1a77c931dc13ad5bd
- **Creator:** Prabhu Ram (https://sketchfab.com/virtualmakes)
- **Licence:** CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — licence text in `public/assets/models/locomotive/wap4-LICENSE.txt`
- **Changes made (2026-11-14):** scaled to the real 18,794 mm length over buffers (×1.199), centred, wheels at rail level; decimated 441k → 149k triangles; 4096 px texture → 2048 px WebP; meshopt-compressed (1.8 MB). The creator's "VMAX / VIRTUAL MAKES" watermark on the body-side skirt (4 places) was painted over with the surrounding texture.
- **Used as:** `LOCOMOTIVES.wap4` (`public/assets/models/locomotive/wap4.glb`).

### WCAM-1 locomotive 3D model
- **Title:** "WAM-4 | Indian Electric Engine Locomotive" — the model is in fact a **WCAM-1** (its body reads WCAM-1), and is credited as such in the game.
- **Source:** https://sketchfab.com/3d-models/wam-4-indian-electric-engine-locomotive-37aa5b915f9a4e44825da1c8a498a850
- **Creator:** Prabhu Ram (https://sketchfab.com/virtualmakes)
- **Licence:** CC BY 4.0 — `public/assets/models/locomotive/wcam1-LICENSE.txt`
- **Changes made:** spec/gloss materials converted to metal/rough (three.js no longer reads KHR_materials_pbrSpecularGlossiness); scaled uniformly so the body is the real 3.055 m wide and the raised pantograph meets the contact wire — the artist's body is short for its width, so it is ~18.3 m long against the real 20.95 m over couplers; decimated 414k → 153k triangles; 2048 px WebP; meshopt (1.8 MB).
- **Specs used** (Wikipedia, "Indian locomotive class WCAM-1"): Co-Co, 112.8 t, AC mode 331.9 kN starting TE, 2,714 kW continuous, 120 km/h, no dynamic brakes; withdrawn 2015.
- **Used as:** `LOCOMOTIVES.wcam1`.

### WDM-3D diesel locomotive 3D model
- **Source:** `RailGameAssets.zip` (the owner's friend's asset pack, not in the repo): `Loco_WDM_3D.obj` + `MLDT_WDM3D_11555.png` (body) + `Wdm3d_bogie.png`.
- **Creator:** the owner's friend (name to be added). **Licence:** used with the creator's permission, as reported by the owner (2026-12-20: "He made them himself"). Not Creative Commons. **Open item:** keep a written permission from him (e.g. a message) on file; if it is withdrawn, delete `wdm3d.glb` and the `LOCOMOTIVES.wdm3d` entry.
- **Format / size:** OBJ (no materials) → GLB, 12,769 triangles, 3 materials (body, bogie, glass), two 1024 px JPEG textures, meshopt-compressed in Blender: 399 KB (333 KB gzipped). 3 draw calls, same as the other loco models.
- **Changes made (2026-12-21, at the owner's request):** the real fleet number 11467 (sides and both ends) replaced by the fictional **11926**; the "Malda" shed lettering on both ends and the shed roundels replaced by **भारत**; colours unchanged. Scaled to the real 18,650 mm over buffers, short hood leading, wheels at rail level. Tools and sources: `incoming-models/wdm3d/` (`wdm3d-export.py`, `repaint-livery.swift`).
- **Specs used:** Wikipedia "Indian locomotive class WDM-3D" (117 t, 378.6 kN starting TE, 120 km/h), indiarailinfo WDM-3D data sheet (3,300 hp, 18,650 mm). Game assumption: power = engine rating (2,460 kW); dynamic braking not modelled.
- **Used as:** `LOCOMOTIVES.wdm3d` (player loco only).

### BVZI brake van 3D model
- **Title:** "BVZI_ Brake_ Van_indian_train"
- **Source:** https://sketchfab.com/3d-models/bvzi--brake--van-indian-train-c077c09c16de4be28c7cfc7cb09c83ed
- **Creator:** GameChangz (https://sketchfab.com/krupesh2736)
- **Licence:** CC BY 4.0 — `public/assets/models/stock/bvzi-LICENSE.txt`
- **Changes made:** turned to the game's length axis, centred, wheels at rail level (already in metres: 10.34 m); light decimation 44.6k → 28.9k triangles; 1024 px WebP; meshopt (0.3 MB).
- **Used as:** the guard's van at the rear of goods trains (player freight consist, AI and parked goods trains). The LV board and tail lamp are drawn on it; the "X" is not.

### BCNA covered wagon 3D model
- **Title:** "Train Freight Compartment" (a BCNA-type covered wagon)
- **Source:** https://sketchfab.com/3d-models/train-freight-compartment-2cd8d1032b53426a92abb64a71743aa6
- **Creator:** Prabhu Ram (https://sketchfab.com/virtualmakes)
- **Licence:** CC BY 4.0 — `public/assets/models/stock/bcna-LICENSE.txt`
- **Real dimensions** (IRIMEE wagon notes, "Types Of Wagon", rskr.irimee.in): 14,450 mm over couplers, 3,200 mm wide, 4,017 mm high from rail, bogie centres 9,500 mm; tare 24.55 t, payload 56.73 t, gross 81.28 t.
- **Changes made (2026-11-14):** the model is long for its height and width, so no uniform scale matches all three; it is scaled to the real 4.02 m height (2.96 m wide, 16.9 m long — the formation uses 16.9 m so wagons never overlap). Decimated 150k → 25k triangles for 20-wagon rakes (the simplifier stops there: many small separate parts); flat colours kept (the model has no textures); meshopt (0.26 MB).
- **Used as:** the new "Freight: BCNA covered wagons + BVZI brake van" consist (81.28 t per loaded wagon).

### Locomotive & stock candidates — surveyed 2026-11-14

A full sweep of the Sketchfab catalogue (22 Indian-railway searches, filtered to
`downloadable=true`) returned 61 models; 22 were relevant. **Every model below is
CC BY 4.0 and marked downloadable**, verified through the public Sketchfab v3 API
(`/v3/models/<uid>`) on 2026-11-14, and each one's render was inspected before
being graded. None is mirrored on GitHub, so each needs a (free) Sketchfab
login to download — the assistant cannot do this step.

**Grade A — realistic, textured, ready to optimise and drop in.**

| Model | Source page | Creator | Tris | Notes |
| --- | --- | --- | --- | --- |
| **WAP-4** | https://sketchfab.com/3d-models/wap-4-indian-electric-engine-locomotive-ed30919c961142c1a77c931dc13ad5bd | virtualmakes | 224k | The best-looking candidate found. Correct IR orange/yellow livery, fleet number 39270, pantograph, roof gear, detailed Co-Co bogies, buffers and cowcatcher grille. ⚠ The body texture carries the creator's own "VMAX / VIRTUAL MAKES" watermark on the skirt — repaint or crop that region before shipping. |
| **WCAM-1** (listed as "WAM-4") | https://sketchfab.com/3d-models/wam-4-indian-electric-engine-locomotive-37aa5b915f9a4e44825da1c8a498a850 | virtualmakes | 210k | ⚠ Mislabelled: the body reads `WCAM-1 93727`, and the shape is a WCAM-1, not a WAM-4. Classic blue/teal Western Railway livery, louvred grilles, roof-mounted horns. Same quality as the WAP-4. Credit it as what it is. |
| **WAP-7 (new design)** | https://sketchfab.com/3d-models/wap-7-new-design-low-poly-6d533d73faf34a8a811fee1fcb9c8878 | knitro_vedant | 389k | White/orange refreshed WAP-7 livery, red pantograph, fleet no. 30622. **Same creator as the WAP-7 and WAG-9 already in the game**, so the art style matches exactly. The cheapest way to add visible variety. |
| **ICF coach (blue)** | https://sketchfab.com/3d-models/indian-express-train-passenger-compartment-1e5e4bd92b3b4da092af1ee3c802d3d8 | virtualmakes | 95k | A genuine ICF blue coach: correct two-tone blue, "A.C. TIER" lettering, IR crest, ICF all-coil bogies, and a last-vehicle "X" on the end panel. **This closes the long-standing gap recorded below — no licence-clear ICF model had been found before.** Would be added as a new consist option, not as a replacement for the procedural ICF. |

**Grade B — usable, but needs work before it matches the existing stock.**

| Model | Source page | Creator | Tris | Why it is not Grade A |
| --- | --- | --- | --- | --- |
| WAG-12 | https://sketchfab.com/3d-models/wag-12-3330081494cd436db99345ea7094caac | lakshyasharma11052002 | 90k | Correct twin-section shape and blue livery, but flat-shaded colour blocks with no PBR detail. Fine at distance, visibly stylised beside the WAP-7. |
| BCNA covered wagon | https://sketchfab.com/3d-models/train-freight-compartment-2cd8d1032b53426a92abb64a71743aa6 | virtualmakes | 76k | Good geometry and CASNUB bogies, but untextured flat materials. Needs a painted side texture (the project already does this for coaches). |
| Vande Bharat (4-car) | https://sketchfab.com/3d-models/vande-bharat-express-6f3ab314283a46259bbfadb20897c672 | rmihir560 | 36k | Textured white/blue and the right silhouette, but only 36k tris for four cars — low detail up close. The best Vande Bharat found, and still well short of Grade A. |
| LHB generator car (EOG) | https://sketchfab.com/3d-models/lhb-generator-car-29719827d9ae444b9d8effa04fc4802d | niladri867 | 60k | Useful rake-end detail; quality unverified beyond the render. |

**Grade C — rejected for a realistic look.** All are CC BY and downloadable, but
shipping them would look worse than what the game already draws procedurally:

| Model | Creator | Why rejected |
| --- | --- | --- |
| Indian Railways WAP 5 | idontknow23787 | **Untextured white clay.** 490k tris of geometry with no livery at all. Previously listed below as a wanted candidate — it is not usable without a full texturing pass. |
| WDP 4D Indian Locomotive | Dustycrate | **Untextured white clay**, and no bogies or wheels visible in the render — essentially a body shell. Also previously listed as wanted; not usable as-is. |
| Vande Bharat Express 3d model | hifrak958 | Crude untextured blob; no detail. |
| Indian High-Speed Train | parijatch81 | Untextured; 314k tris wasted. |
| Wap-4 (1) | murmuyash8 | 441k tris, superseded by the virtualmakes WAP-4 at half the count and better texturing. |
| Darjeeling Toy Train landscape | Barneysbaddayatschool | **CC BY-NC** — non-commercial, so outside this project's licence policy. |

**Conclusion.** The two models this project most wanted — WAP-5 and WDP-4D — are
both bare untextured geometry, so neither can be added without a texturing pass.
The realistic additions actually available today are the **WAP-4**, the
**WCAM-1**, the **new-design WAP-7** and the **ICF coach**.

### How to add a locomotive once the file is downloaded

1. Download the **glTF/GLB** flavour from the source page (free Sketchfab account).
2. Optimise it the same way as the existing two:
   `npx @gltf-transform/cli optimize in.glb out.glb --texture-size 1024 --texture-compress webp`
   Target under ~3 MB and ~130k triangles, matching `wap7.glb` (2.9 MB / 131k).
3. Put the result in `public/assets/models/locomotive/<id>.glb` with its licence
   text beside it as `<id>-LICENSE.txt`.
4. Add an entry to `LOCOMOTIVES` in `src/game/config/gameConfig.js`
   (`label`, `model`, `horn: null`, `physics: {}` to inherit the WAP-7 figures,
   or real figures for that class).
5. Add the attribution block to this file, above.
6. Check it in the game: the loco picker in the pause menu, then the cab, orbit
   and trackside cameras.

A `LOCOMOTIVES` entry whose GLB is not in the repo yet must carry
`standIn: true`: the pickers hide it until the model file loads (so the game
never offers a class that does not look like itself), unless the player ticks
"Show locos still waiting for their 3D model" in Settings. WAP-5 and WAP-4 are
wired this way. The WAP-4 model has since been added (2026-11-14); the WAP-5
remains a stand-in until a textured model exists.

### Fleet survey 2 — 2026-11-14 (specs, more models, sounds)

**Specs now in `LOCOMOTIVES`** (IRFCA https://www.irfca.org/faq/faq-loco2e.html and
Wikipedia class pages):
- **WAP-5**: Bo-Bo, 78 t, 19.5 t axle load, LOB 18,162 mm, 160 km/h, 4,474 kW,
  starting TE 258 kN (26.3 t-f), regenerative 160 kN. Livery: off-white body,
  red-orange bands (Ghaziabad shed) — https://commons.wikimedia.org/wiki/File:CLW_made_WAP-5.jpg
- **WAP-4**: Co-Co, 112.8 t, LOB 18,794 mm, 140 km/h, 3,766 kW, starting TE
  302 kN (30.8 t-f), **no regenerative brake** (DC, tap changer). Livery: deep
  red/maroon with a yellow-cream waist band —
  https://commons.wikimedia.org/wiki/File:(22625)_LGD_based_WAP-4_Series_locomotive_at_Secunderabad_Station.jpg
- Researched, not yet in the game (need a twin-section or diesel model):
  **WAG-12B** (2 × Bo-Bo, 180 t, 9,000 kW, 705 kN, regen 514 kN; max speed
  100 km/h per IRFCA vs 120 per Wikipedia), **WDP-4D** (Co-Co, 123 t, 4,500 hp,
  399 kN per IRFCA / 429 kN per Wikipedia), **3-phase MEMU** (basic unit
  1 DMC + 3 TC; 110–130 km/h; IRFCA https://irfca.org/faq/faq-mu.html).

**New model candidates** (Sketchfab, CC Attribution, download needs a free account; not downloaded):
| Model | Page | Creator | Triangles | Notes |
| --- | --- | --- | --- | --- |
| BVZI brake van | https://sketchfab.com/3d-models/bvzi--brake--van-indian-train-c077c09c16de4be28c7cfc7cb09c83ed | krupesh2736 | 44.6k | Textured; best new find — end of goods trains |
| Bombardier EMU train (5 cars) | https://sketchfab.com/3d-models/bombardier-emu-train-9912d0079f434480a2b152b091fb4e95 | rmihir560 | 23.6k | Low detail; distant AI traffic |
| Mumbai Local Train Coaches | https://sketchfab.com/3d-models/mumbai-local-train-coaches-08265ee100074880887cf80d7c60a48c | Bhaktraj | 183k | No cab end or pantograph |
| indian train (WDM-3A + ICF) | https://sketchfab.com/3d-models/indian-train-b24ba2e1d2a34d54b1c133c22c9cad8a | animationstudiomm | 76k | Stylised; the only ALCO found |
Rejected: "Indian Train Guard Coach" (CC BY-NC-ND), a WAP-7 re-upload, an AI-generated WAG-9, and models whose textures sit outside the licence.

**Sound candidates** (licence as shown on each page; Freesound downloads need a free account, Wikimedia Commons does not):
| Sound | Page | Licence | Length |
| --- | --- | --- | --- |
| Indian diesel idling (Bangalore) | https://freesound.org/people/nikitralala/sounds/239021/ | CC0 | 4:54 |
| EMD WDG-4 heading south, Dum Dum Jn | https://commons.wikimedia.org/wiki/File:A_WDG-4_spotted_heading_south_at_Dum_Dum_Junction.webm | CC0 | 0:19 |
| WAP-4 with train at Kochuveli | https://commons.wikimedia.org/wiki/File:WAP4_with_train_at_kochuveli.webm | CC BY 4.0 | 0:31 |
| Churchgate arrival, PA and wheels (EMU) | https://freesound.org/people/chhavi/sounds/566506/ | CC0 | 2:19 |
| Mumbai local starting, announcement | https://freesound.org/people/chhavi/sounds/471832/ | CC BY 4.0 | 1:33 |
| Howrah local, inside | https://freesound.org/people/AshruKumarsEye/sounds/737620/ | CC0 | 8:51 |
| Kerala platform announcement | https://freesound.org/people/egovind/sounds/684835/ | CC0 | 0:42 |
| Howrah station | https://freesound.org/people/TRP/sounds/576482/ | CC0 | 2:17 |

**Recommended next downloads**, in order: the diesel idle (CC0) → the EMU
recordings (for a MEMU set) → the BVZI brake van → the WAP-4 model (Grade A
above; the WAP-4 physics is already wired) → the WAG-12 model (twin-section
work needed).

### Earlier candidate list (superseded by the survey above)
| Model | Source page | Creator | Triangles |
| --- | --- | --- | --- |
| WDP 4D Indian Locomotive (diesel) | https://sketchfab.com/3d-models/wdp-4d-indian-locomotive-bbfe229747864a7e87d2a5645e3a599f | Dustycrate | 67k |
| Indian Railways WAP 5 | https://sketchfab.com/3d-models/indian-railways-wap-5-46a321bb787541518b86eb634ce63cbe | idontknow23787 | 490k |
| WAG-12 | https://sketchfab.com/models/3330081494cd436db99345ea7094caac | lakshyasharma1 | 90k |
| WAP-4 | https://sketchfab.com/models/1fb7277488924e51b378090e229576a5 | murmuyash8 | 441k |

### Sounds
Three groups, each with its own detailed credits file (source page, creator,
licence checked on the asset page, excerpt, processing, and quality-check
measurements in the matching `sounds.json`):

- **Rail sounds**: `public/assets/audio/rail/` (35 files: rolling beds per speed
  band, single wheel-over-joint impacts, turnout, flange and brake squeal,
  passbys, loco machinery, onboard horn). Full list:
  [`public/assets/audio/rail/CREDITS.md`](../public/assets/audio/rail/CREDITS.md).
  Licences checked 2026-11-08.
- **Ambience**: `public/assets/audio/ambience/` (26 files: birds, night
  insects, rain, thunder, Indian road traffic and horns, level-crossing bell,
  guard whistle, station crowds, cab clicks, buzzer, wind, children). Full
  list: [`public/assets/audio/ambience/CREDITS.md`](../public/assets/audio/ambience/CREDITS.md).
  Licences checked 2026-11-08.
- **Original files** in `public/assets/audio/`:

| File | Sound | Creator | Licence |
| --- | --- | --- | --- |
| `horn-india.mp3` | "Train Horn", https://freesound.org/people/CouleurCasquette/sounds/248229/ (recorded at Haridwar) | CouleurCasquette | **CC BY 3.0** |
| `brake-release.mp3` | "Train Air Brake 01.wav", https://freesound.org/people/totalcult/sounds/388568/ | totalcult | CC0 |
| `station-new-delhi.mp3` | "delhi station", https://freesound.org/people/thma/sounds/797578/ | thma | CC0 |
| `announcement-india.mp3` | "Indian Railway Train Arriving Announcement", https://freesound.org/people/chhavi/sounds/566505/ | chhavi | CC0 |
| `announcements/*.mp3` | Original recordings (2026-12-23): our own Hindi lines (`scripts/announcements/lines.mjs`), spoken by the AI voice model Kokoro-82M, https://huggingface.co/hexgrad/Kokoro-82M (voices hf_alpha, hf_beta, hm_omega, hm_psi), with a loudspeaker effect; the chime is synthesised by `record.py` and copies no real station's | this project (model by hexgrad) | Model Apache-2.0 |
| `train-passby-india.mp3` | "Sound of passing train", https://freesound.org/people/arundasstp/sounds/413629/ | arundasstp | CC0 |

Removed on 2026-11-08 (no longer used): `rolling-coach-india.mp3` and
`track-clacks-india.mp3` (byte-identical copies of kyles 451342),
`icf-track-sound.wav`, `lhb-track-sound.wav` and `clack-0…3.wav`. The
soundbible.com source of the last three had no licence that could be
verified.

**Required attributions (CC BY / CC BY-SA), also shown on the title screen:**
- "Train Horn" by CouleurCasquette, https://freesound.org/s/248229/, CC BY 3.0.
- "Tropical Orchard in Spring" by Calcuttan, https://freesound.org/people/Calcuttan/sounds/184798/, CC BY 4.0 (`ambience/day-birds.mp3`).
- "High Speed Train, Samsung C9 - Non Stop Train" by Village Regional (Wikimedia Commons), CC BY 3.0 (`rail/roll-ext-fast.mp3`).
- "12479 Suryanagari Express … passing Basni railway station" by My Family by Vijay Singh Choudhary (Wikimedia Commons), CC BY 3.0 (`rail/roll-ext-fast-b.mp3`, `rail/passby-1.mp3`).
- "passengerWagonColdTambour.flac" by Zabuhailo (Freesound 194164), CC BY 4.0 (`rail/roll-ext-vestibule.mp3`).
- "switch_turnout_and_its_crossing.wav" by KrystofJakobe (Freesound 499128), CC BY 3.0 (`rail/turnout-*.mp3`).
- "train_breaking_outside.WAV" by Anton (Freesound 23641), CC BY 4.0 (`rail/brake-squeal-2.mp3`).
- "electric train engine sound effect" by Garuda1982 (Freesound 559381), CC BY 4.0 (`rail/loco-aux-hum.mp3`).
All were excerpted, mixed to mono, filtered, loudness-normalised and re-encoded.
The exact wording for each is in the two CREDITS.md files.

**Caveat:** the two Wikimedia Commons sources are re-uploads of YouTube videos
marked CC BY 3.0. The licence is shown on Commons, but whether the uploader
owns the footage can't be verified further.

No licence-clean recording of an Indian three-phase loco (WAP-7/WAP-5/WAG-9)
exists, so the converter "singing" is synthesized from the real pulse-mode
behaviour (`src/game/audio/railAcoustics.js`).

## Original assets (this project)

| Asset | Type | Source | Licence |
| --- | --- | --- | --- |
| Classic Blue ICF coaches (sleeper & general), built to real dimensions | 3D, procedural + canvas-drawn side texture | `src/game/world/models/coaches.js`, `src/game/world/textures.js` | Original |
| LHB coaches (red-grey and blue-grey), built to real dimensions | 3D, procedural + canvas-drawn side texture | `src/game/world/models/coaches.js`, `src/game/world/textures.js` | Original |
| Passenger coach interior (ICF Sleeper compartment with berths, fans, luggage racks) | 3D, procedural | `src/game/components/Train/CoachInterior.jsx` | Original |
| Road, traffic vehicles (Auto, Bus, Truck, Car), level crossing gates and MACLS signals | 3D, procedural | `src/game/components/Environment/Road.jsx` | Original |
| Bogies (ICF all-coil & LHB FIAT), wheelsets, coach underframe, gangways | 3D, procedural | `src/game/world/models/trainModels.js` | Original |
| Fallback WAP-7-style locomotive (shown while the GLB loads) | 3D, procedural | `src/game/world/models/trainModels.js` | Original |
| Cab interior | 3D, procedural | `src/game/components/Train/CabInterior.jsx` | Original |
| Track, OHE, stations, scenery | 3D, procedural | `src/game/components/**` | Original |
| Ground, ballast, platform, facade textures; station boards | Canvas-drawn | `src/game/world/textures.js` | Original |
| Three-phase converter tone, transformer hum, fallbacks for every recording | Synthesized audio (Web Audio API) | `src/game/audio/audioEngine.js`, `railAcoustics.js` | Original |
| Colour-light signal (4 hooded lamps, backplate, mast, ladder, platform), "Lineside models" | 3D, Blender 5.3 (script-built, 504 faces, one palette material) | `public/assets/models/lineside/signal-cls.glb`; source `incoming-models/signal-cls/` (not shipped) | Original |
| OHE cantilever mast (BFB mast, tubular bracket and stay, porcelain insulators, register and steady arms) | 3D, Blender 5.3 (script-built, 378 faces, one palette material) | `public/assets/models/lineside/ohe-mast.glb`; source `incoming-models/ohe-mast/` (not shipped) | Original |
| Track machines: yellow tamping machine (~24.8 m) and OHE tower car (~18.9 m), generic | 3D, Blender 5.3 (script-built, 1644 / 1120 faces, one palette material each) | `public/assets/models/lineside/tamping-machine.glb`, `tower-car.glb`; source `incoming-models/track-machines/` (not shipped) | Original |
| Track gangs (A4: orange-clad trackmen, tools, lookout with flags) and litter (A11: refuse heaps, scraps) | 3D, procedural | `src/game/world/richScenery.js` §10d, §10e | Original |
| Road users (A3: scooter with pillion, bicycle, cycle-rickshaw, bullock cart) | 3D, procedural | `src/game/world/models/roadVehicles.js` | Original |
| Signal cabins (A6), traction substation and sectioning post (A7), culverts and side drains (A10), hoardings with generic art (A12) | 3D, procedural | `src/game/world/richScenery.js` §11b | Original |
| Lineside boards and props (km/gradient posts, mast plates, location boxes, rail/sleeper stacks, ballast heaps, huts) | 3D, procedural + canvas atlas | `src/game/components/Environment/LinesideBoards.jsx`, `src/game/world/richScenery.js` | Original |
| People (platform crowds, passengers), road vehicles, streetlights, coach interiors, door view, last-vehicle "X" and LV board | 3D, procedural | `src/game/world/models/people.js`, `roadVehicles.js`, `src/game/components/**` | Original |

## Candidates found but not used (owner can download them manually)

| Model | Source page | Creator | Licence / triangles | Notes |
| --- | --- | --- | --- | --- |
| "Indian Railway LHB Coach" | https://sketchfab.com/3d-models/indian-railway-lhb-coach-c6c3d4313425487d91f6174a64dd96d9 | shubham jha 3d | Free Standard, 1.67M tris | Tried and removed. It is a shortened (~13 m) stylised coach, so stretching it to 23.54 m distorted the windows. Replaced by an original coach built to real dimensions. |
| "Exquisite 3D Indian LHB Train Model" | https://sketchfab.com/3d-models/exquisite-3d-indian-lhb-train-model-606e200f28c448c289f42c10738c3995 | lakshya11x | CC BY, 25k tris | Less detailed than the one used; Sketchfab login needed |
| "LHB Coach (Red)" | https://sketchfab.com/3d-models/lhb-coach-red-6f69c29eedec4f45b5890ce2a39728d8 | niladri867 | CC BY, 56k tris | Untextured; Sketchfab login needed |
| ICF (blue) coaches | various | — | — | **Superseded 2026-11-14:** no acceptable model had been found, but the survey above turned up a good CC BY ICF coach ("Indian Express Train \| Passenger Compartment" by virtualmakes, 95k tris). The earlier rejections stand: "icf blue" by kulvindertanwar36 is from an uploader with a suspected sim rip; the others are crude or not Indian. |

## Template for new assets

```
### <Asset name>
- File(s): public/assets/...
- Source page: <exact URL>
- Creator: <name / handle>
- Licence: <e.g. CC BY 4.0> — verified on the asset page on <YYYY-MM-DD>
- Attribution text required: <exact text, if any>
- Modifications: <e.g. decimated to 40k tris, textures resized to 2K, exported to GLB>
- Original source file kept at: <path or "not kept">
```

## Locomotive horns (`public/assets/audio/horns/`, added 2026-11-14)

Found through the Freesound API (search plus geotag filter for India), shortlisted by spectral analysis, and chosen by the owner by ear. Full per-file details are in `public/assets/audio/horns/CREDITS.md`.

- `horn-kerala.wav` (default player horn) and `horn-passing-kerala.mp3` (opposing trains): https://freesound.org/people/arundasstp/sounds/403930/, by arundasstp, **CC BY 4.0**. Recorded in Kerala, 2017.
- `horn-rajasthan.wav` (second player horn): https://freesound.org/people/xserra/sounds/94012/, by xserra, **CC BY 4.0**. Recorded near Ajmer, Rajasthan, 2010.
- The locomotive classes are not stated by the recordists.
- `horn-kerala.flac` / `horn-rajasthan.flac` (2026-12-09): lossless FLAC re-encodes of the same WAVs made with ffmpeg (identical decoded PCM); the game loads the FLAC and keeps the WAV as fallback.

## BTPN petrol tank wagon (`public/assets/models/stock/btpn.glb`, added 2026-11-15)

- Source: "Authentic 3D Indian Petrol-Wagon Train Model", https://sketchfab.com/3d-models/authentic-3d-indian-petrol-wagon-train-model-2e40ef40f08a4a1e82bd713b7d1260c4, by lakshyasharma11052002. **CC BY 4.0**; the licence is copied to `stock/btpn-LICENSE.txt`. The owner downloaded it.
- Original: glTF, 3,043,092 triangles, 117 meshes, 231 MB of geometry. It is triangle soup, so the normals and unused UVs were stripped before welding.
- Processing: welded, simplified to **38,619 triangles** (5 meshes, 5 materials), smooth normals rebuilt, texture to WebP 1024, meshopt. The result is 0.8 MB. A 21.6k-triangle version lost the couplers and was rejected.
- Scale: 12.42 m over couplers. Real BTPN (IRIMEE notes, https://rskr.irimee.in/sites/default/files/BTPN.pdf): 12,420 mm over couplers, barrel 2,850 mm inside diameter × 11,458 mm, tare 27.0 t, payload 54.28 t, gross 81.28 t, axle load 20.32 t.
  - The model's barrel length-to-diameter ratio (4.0) matches the real one, so it is true to scale: barrel ≈ 2.8 m, height 4.37 m, width 2.89 m.
  - Bogie centres measured on the model: 8.43 m.
- The model has its own bogies. It is dark green (the artist's choice; many real BTPN rakes are black or grey).
- Cost: 5 draw calls for the whole rake (instanced). No shadows, as with the BCNA. 61–62 FPS on an M4 with a 20-wagon rake.

## Blue ICF coach (`public/assets/models/stock/icf-blue.glb`, added 2026-11-21)

- Source: **the owner's own model**, designed in Blender (Khronos glTF Blender I/O v5.3.43). No third-party licence. Original export kept (git-ignored) at `incoming-models/new-blue-icf.glb`: 5.6 MB, 101k triangles, 40 materials, no textures.
- Dimensions as modelled (real ICF): 22.297 m over buffers, body 21.34 m, bogie centres 14.78 m, 3.37 m wide, 4.09 m high.
- Processing (`incoming-models/process-icf.mjs`, gltf-transform 4.5 + meshoptimizer; needs `npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer` wherever it runs):
  - Removed: the `UCX_*` collision hulls, and the 16 `Decal_*` planes (exported without their images: alpha 0, invisible).
  - Colours: six materials exported without a colour (white in glTF) were given the blue-ICF livery colours from `LIVERIES.icfBlue`: `M_Body_Blue`, `M_Body_Band`, `M_Roof_Grey`, `M_Underframe_Black`, `M_Bogie_Black`, `M_Wheel_Steel`.
  - Glass: `KHR_materials_transmission` dropped (it makes three.js render the scene twice). It is now plain alpha glass.
  - Length: scaled ×0.9883 to 22.037 m, the game's ICF pitch (21.337 m + 0.7 m gap), so the buffers meet instead of overlapping.
  - Materials: palette-merged into 3 (opaque, glass, saloon lights). Welded, then simplified with a 1 cm error limit to **76.5k triangles**, then meshopt-compressed. The result is 0.84 MB.
  - **Reprocessed 2026-12-04 (camera plan I1/I2):** run `process-icf.mjs` with ratio argument `0` (otherwise ~100k triangles). Doors and middle berths kept as separate nodes: `Door_B_R/B_L/A_R/A_L` → `Door_FL/FR/RL/RR`, `MiddleBerth_<bay>_<a|b>` → `Berth_M_<bay>_<a|b>`; other names cleared. Now **77.3k triangles**. Without these names the game can't fold the berths, and they cut through the seated passengers.
- In game: replaces the procedural `icf-blue` body via `COACH_MODELS` within 100 m of the camera (`lodM`; it was 150 m until 2026-11-21, when a station view measured 2.9 M triangles / 51 fps, now 2.67 M / 60 fps). Further away, and as the fallback, the procedural coach is drawn.
  - The model's own bogies, wheels, buffers and couplers are used (they don't turn).
  - An invisible box casts its shadow.
  - Saloon lights and window glass glow with the lamps after dark.
  - The derailment-site rake and the saloon (interior) camera's own coach stay procedural.
- Cost: at most 4 extra draw calls (3 parts + the shadow box) per GLB coach group.
  - Measured 2026-11-21 (M4, High, NDLS start): every ICF as a GLB was 5.2 M triangles a frame, against 1.87 M procedural.
  - With LOD and the shadow box: 1.76 M far from the train, 1.48 M on open line beside it, 2.9 M on the platform with a parked rake alongside.

## LHB coach, owner's model: red-grey, blue-grey and Humsafar (`public/assets/models/stock/lhb-red.glb`, added 2026-11-21)

- Source: **the owner's own model** (LHB AC 3-tier, "LWACCN"), designed in Blender (Khronos glTF Blender I/O v5.3.43). No third-party licence. Original kept (git-ignored) at `incoming-models/LHB_LWACCN_sketchfab.glb`: 4.7 MB, 86.4k triangles, 76 materials, no textures, real size (24.00 m over couplers, 23.54 m body, bogie centres 14.9 m).
- Processing (`incoming-models/process-lhb-red.mjs`, gltf-transform 4.5 + meshoptimizer):
  - Removed: the 34 decals exported without their images (alpha 0, invisible) and the unused second UV set.
  - Clearcoat and transmission dropped (both costly in three.js).
  - Materials palette-merged into 3. Simplified with a ~1.2 cm error limit to **63.6k triangles**, then meshopt-compressed (0.71 MB). No scaling was needed.
  - **Reprocessed 2026-12-04 (camera plan I1/I2):** the 4 doors and 18 middle berths are kept as separate nodes before `join({ keepNamed: true })`: `LHB_Door_RB/LB/RA/LA` → `Door_FL/FR/RL/RR`, `LHB_Berth_Middle_<bay><a|b>` → `Berth_M_<bay>_<a|b>`; every other node name is cleared so the rest still joins. Now **63.9k triangles**. The game merges them back for normal coaches; the coach you are in opens `Door_FL` and folds the middle berths down as backrests.
- In game (`COACH_MODELS`, `lodM` 100 m):
  - `lhb-red`: drawn in its own colours.
  - `lhb-blue` (Shatabdi/Gatimaan, player and AI): its red `#c4222b` is swapped for sky blue.
  - `lhb-humsafar`: its red and grey bands are repainted with the Humsafar artwork, and the roof and end walls go white (`coachLiveries.js`, after the owner's photo).
- `lhb-tejas`, `lhb-duronto` (new consists `tejas`, `duronto`): the red and grey bands sample side artwork painted by the game (`world/models/liveryArt.js`), after the owner's photos (2026-11-21). These are original approximations, not the IR vinyl artwork.
  - Tejas: a golden-orange gradient, guilloche waves, rosettes and the name.
  - Duronto: a meadow of brush strokes over value noise, with a grey foot.
  - Cost: 1 texture fetch per pixel, a 2048×256 texture (~2.8 MB on the GPU), painted in 3–55 ms on first use. Same draw calls and triangles as the red rake.
- Blue ICF model, Utkrisht: `icf-utkrisht` uses `icf-blue.glb` with its blue body and band repainted cream with a maroon stripe (after the owner's photo). Its teal window frames and shutters become grey and its gold lettering blue.

## Vande Bharat cab car, chair car and saloon (`locomotive/vb-cab.glb`, `stock/vb-mid.glb`, `stock/vb-mid-interior.glb`, added 2026-12-17)

- Source: **original models made for this project** in Blender 5.3 with Python generator scripts (Claude, working for the owner, who reviewed and approved each stage). No third-party geometry, textures or licence. Built from the cited research in `docs/train-research/vande-bharat-spec.md`. The main source is the ICF general-arrangement drawings in the IRIMEE "Introduction to Train 18" deck: 23.1 m body, 24.0 m pitch, 3.24 m wide, 4.14 m high, 952 mm wheels, bogie centres 14.9 m. The look follows the owner's reference photos and target renders. Reference photos were used only by eye and are not shipped (`docs/train-refs/`, git-ignored).
- Re-runnable sources (in `incoming-models/`, git-ignored like the other source models):
  - generators `vb-cab/vb-cab.py` (driving trailer car), `vb-mid/vb-mid.py` (chair car), `vb-cab/vb-pass2.py` (lettering, review scenery) and `vb-interior/vb-interior.py` (both saloons; the chair car's is exported as `vb-mid-interior.glb`);
  - `vb-cab/vb-export.py` (export) and `vb-cab/process-vb.mjs` (gltf-transform 4 + meshoptimizer: clearcoat/transmission dropped, palette-merged, joined, welded, simplified at 0.04 % error, meshopt);
  - scene `vb-cab/vb-cab.blend`.
- Exported: the train, and (second pass, same day) the chair-car saloon as its own file. Track, overhead wires, studio, the cab-car saloon and the door animation stay in Blender. Subdivision level 1 (Blender view: 2). See-through saloon glass becomes dark glass.
- Licence notes beside the files: `locomotive/vb-cab-LICENSE.txt`, `stock/vb-mid-LICENSE.txt`.
- Results:
  - `vb-cab.glb`: 0.26 MB (87 KB gzipped), **22.1k triangles**, 4 materials, 23.99 m long over the nose and gangway. It is used at both ends of the set; the rear one is turned round.
  - `vb-mid.glb`: 0.23 MB (60 KB gzipped), **19.4k triangles**, 2 materials, 24.0 m over gangways. Its four plug doors are separate nodes `Door_FL/FR/RL/RR` (game frame), so the Door camera can slide one open.
  - `vb-mid-interior.glb`: 0.20 MB (16 KB gzipped), **14.9k triangles**, 5 materials (one see-through glass): the chair-car saloon from `vb-interior.py` (78 seats 3+2, racks, ceiling with LED strip, glass end doors, info screens with generic text, toilets, pantry). Seats swapped for a bevel-free version (~190 triangles each instead of 924); double-sided (seen from inside only); two 5 cm marker triangles at vb-mid's bounding-box corners keep it aligned with vb-mid when the loader centres it. Downloaded only when the Coach or Door camera is first used with a Vande Bharat.
- Lettering is generic on purpose:
  - "INDIAN RAILWAYS" on a yellow-on-black board, "ICF" and "VANDE BHARAT EXPRESS" as plain text;
  - a plain red roundel stands in for the emblem (no real logo is reproduced);
  - no fleet numbers.
- Game assumptions in the model: the window band is 1.0 m tall (the real glass is 0.8 m), to match the owner's target renders. The roof AC units reach 4.34 m, about 7 cm over the 4.265 m limit. The roof antenna positions are guesses, because no roof photos were found. The door slide direction is also a guess.

## Orange Vande Bharat (`locomotive/vb-cab-orange.glb`, `stock/vb-mid-orange.glb`, added 2026-12-23)

- Source: **original models made for this project** (Claude, working for the owner). `incoming-models/vb-orange/vb-orange.py` (git-ignored) reads the white train's generators, changes them and paints the orange-grey livery as geometry; the white train's files are untouched. No textures and no third-party geometry.
- Rebuild: `Blender -b --factory-startup -P vb-orange.py` → `node lit-glass.mjs export/vb-cab-raw.glb export/vb-mid-raw.glb` → `node process-vb.mjs <raw> <out> 0.0001` (0.01 % error: the default 0.04 % breaks the small lettering).
- Photos studied by eye, never copied or shipped:
  - team-bhp attachments 2527869 (side) and 2602873 (front);
  - Wikimedia Commons: "Mini Vande Bharat Saffron-Grey livery.jpg", "KSR Bengaluru - Belagavi (Belgaum) Vande Bharat Express (Oct '25).jpg", "Ernakulam Vande Bharat Express.jpg", "SSS Hubballi - Pune - SCSMT Kolhapur Mini Vande Bharat Express.jpg", "Bhubaneswar–Visakhapatnam Vande Bharat Express.jpg".
- Different from the white train, after the photos: paint layout, 0.86 m windows, boxy roof AC units and a service panel, a sunken roof deck with horns behind the cab, the crew door, the lamp order (white above red) and the grey gangway.
- Results: `vb-cab-orange.glb` 0.39 MB (193 KB gzipped), **39.1k triangles**, 4 materials; `vb-mid-orange.glb` 0.25 MB (75 KB gzipped), **21.9k triangles**, 3 materials, doors as separate `Door_*` nodes. The saloon is the white train's `vb-mid-interior.glb`; thin trims in the orange car close the gap to its taller window openings.
- Generic on purpose: the lion badge and the round emblem are our own drawings, not the real logos, and the number 260101 is fictional.
- Game assumptions: exact paint shades (judged from photos), roof details that no photo shows clearly, and the warm window light after dark (emissive strength 1.1).

## Retired: "IR Hamsafar LHB 3AC" (was `stock/lhb.glb`, 2026-11-21, same day)

Superseded by the owner's own LHB model above. It is no longer in the game or the About screen, and the file was removed from `public/`. The original stays in `incoming-models/`. Former entry, kept for the record:

### LHB coach: red-grey, Humsafar and blue-grey (`public/assets/models/stock/lhb.glb`, added 2026-11-21)

- Source: "IR Hamsafar LHB 3AC", https://sketchfab.com/3d-models/ir-hamsafar-lhb-3ac-05c5266e1a854c3ca0fe9fefdf331a9d, by kaushal_krishna (https://sketchfab.com/kaushal_krishna). **CC BY 4.0**; licence and credit copied to `stock/lhb-LICENSE.txt`, and credited in the About screen. The owner downloaded it. Original kept (git-ignored) at `incoming-models/ir_hamsafar_lhb_3ac.glb`.
- Original: glTF (Sketchfab export), 10.7 MB, 293k triangles, 8 materials, **no colours or textures** (every material light grey). It includes a display track (24k triangles).
- Processing (`incoming-models/process-lhb.mjs`, gltf-transform 4.5 + meshoptimizer):
  - Display track removed.
  - Parts regrouped into four materials the game recognises: `LHB_Body`, `LHB_Window`, `LHB_Details` (roof AC units, door frames, handrails, end fittings) and `LHB_Running` (bogies, wheelsets, couplers, tanks).
  - Scaled ×0.8205 to 24.04 m over couplers, the game's LHB pitch (23.54 m + 0.5 m gap). That gives a 23.1 m body, 4.10 m above rail (real 4.04 m) and 3.14 m wide (real ≈3.24 m). The wheels are drawn oversized by the artist (≈1.15 m against the real 0.915 m).
  - Welded and simplified with a ~1.2 cm error limit to **30.2k triangles** (the source was heavily over-tessellated; no visible loss). Meshopt-compressed to 0.33 MB.
- Liveries (`world/models/coachLiveries.js`) are painted in the shader from the position on the body, measured on this model (`LHB_BODY`).
  - **Red-grey** (`lhb-red`, replaces the procedural red LHB within the LOD distance): red from the cant rail to below the windows, light grey below, red doors, and past each door the red ends on a diagonal.
  - **Humsafar** (`lhb-humsafar`, new consist `humsafar`): white roof, turquoise body with a faint lace motif, and an orange foot with yellow and green hills.
  - **Blue-grey** (`lhb-blue`, new consist `shatabdi`; also the AI Shatabdi/Deccan and parked blue rakes): the red-grey layout in sky blue (`LIVERIES.lhbBlue` changed from `#1f4f9a` to `#3a8ee2` to match).
  - Colours and shapes follow the owner's reference photos (2026-11-21). **They are a game approximation, not an RDSO/IR colour specification.** Lettering, badges and the Humsafar artwork are not reproduced.
- Cost: 4 parts + the shadow box per coach group, drawn only within `COACH_MODEL_LOD_M` (150 m). Beyond that the procedural LHB is drawn (for Humsafar, a turquoise-and-orange stand-in). Measured 2026-11-21 (M4, High, open line beside the train): 1.47 M triangles (red) and 1.46 M (Humsafar) a frame.

## Wayside station building (`public/assets/models/station/station-building.glb`, added 2026-11-15)

- Source: "Indian Railway Station Building Game-Ready", https://sketchfab.com/3d-models/indian-railway-station-building-game-ready-b511a0c49a8344208f04883f8ffeb379, by nayan pachori (https://sketchfab.com/nayanpachori19). The licence text is copied to `models/station/station-building-LICENSE.txt`.
- **Licence: Sketchfab Standard — NOT Creative Commons.** On its own it forbids making the model "available … as a stand-alone file" or letting third parties "download, extract or access" it. That would rule out this public repository and the web build.
- **Permission:** the owner reports (2026-11-15) that the author gave permission to use it in this game. **Action for the owner:** keep that permission in writing (a message or email naming this open-source web game). If the permission is ever in doubt, delete `public/assets/models/station/`. The game then falls back to the original procedural station office with no code change.
- Original: glTF, 1,911 triangles, 2 meshes, 1 material (PBR, 2K-4K base colour, normal and ORM maps), modelled in centimetres.
- Processing: scaled ×0.01 to metres (17.74 × 7.66 × 10.56 m), textures to WebP 2048, meshopt. The result is 1.35 MB, one draw call per station.
- Used at every wayside station (`layout.building` other than `grand`), behind platform 1. The termini keep the procedural grand building.

## Cab interior (`components/Train/CabInterior.jsx`, `cabDisplays.js`, rebuilt 2026-11-19)

**Original procedural model.** No third-party geometry, textures or photos are used in the game. Photos were viewed only as reference for the layout (researched 2026-11-19):

**Sources**
- IRFCA, "Under the hood – WAP7" album, captions by Khalid Kagzi (2009) — panel-by-panel identification. Items:
  - 332225 (Panel B gauges; LP desk)
  - 332733 (Panel A switches/lamps; cab key)
  - 332189 (Panel C, DDU, BZ V-O-F buzzer)
  - 332177 (ALP Panel D)
  - 332181 (LP side window)
  - 332257 (corridor)
  - 24744 (throttle, speedometer, horn switch)
  - 24760 (floor pedals SANDING / PVEF / VIGILANCE)
  - 24731 (ALP desk, horn handle)
  - 73917 (WAG-9 #31082: same desk)
  - All at `https://irfca.org/gallery/main.php?g2_itemId=<id>`
- IRFCA, "WAP-5/WAG-9 braking procedures" (https://www.irfca.org/docs/wap5-wag9-brakes.doc): one A9 lever per loco; emergency stop drops VCB + pantograph; spring parking brake (no handbrake wheel).
- RDSO/2007/EL/SPEC/0048 (3-phase drive spec): stepless TE/BE lever with forward/reverse and cab activation in the master controller; one menu-driven DDU per cab.
- RDSO RM/0197 (2021) Kavach display integration: the DMI goes "in space above Panel-B" (Scheme-II).
- RDSO MS/0494: folding inspector's seat on the cab back wall, 75 cm above the floor.

**Reproduced as documented**
- LP on the left, ALP on the right with a truncated desk.
- Panel B: AR PR parking gauge, BC 1/2 duplex, MR/FP duplex, BP, air-flow indicator.
- Panel A: battery and OHE voltmeters, TE/BE meters, lamps LSDJ/LSHO/LSP/LSAF/LSVW/LSCE, switches ZPT/BLDJ/BLCP/BLHO/ZBAN/ZTEL, buttons BPVR/BPPB/BPCS, red-on-yellow EMERGENCY STOP.
- Panel C: DDU with keypad, LSFI and BPFA, BZ V-O-F buzzer.
- Yellow SA9 handle on a low left pedestal, A9 plate with application zones, black-ball TE/BE stick.
- Speedometer box on the centre pillar (analog dial, digital window, keypad).
- Three floor pedals, blue high-back seats, corner fans, two front panes with a wide centre pillar.

**Game approximations** (no source found)
- All dimensions.
- Which way the TE/BE stick moves (TE forward).
- The reverser's form.
- The side of the corridor door.
- The DDU text (the real DDU is a diagnostic menu).
- MR / feed-pipe / parking-brake pressures, OHE and battery voltages.
- Exact switch positions on each panel.
- The same three-phase cab is used for every loco, including the WAP-4 and WCAM-1, whose real cabs differ: tap-changer handwheel, notch indicator.

## Loco lamp positions (2026-12-22)

Which housing on each loco is the headlight, checked by eye against these photos (reference only, nothing shipped).
Positions are measured on the game's own models (`LOCOMOTIVES[id].lamps`).

| Loco | Headlight | Photos (Wikimedia Commons) |
| --- | --- | --- |
| WAP-7 (WAG-9: same cab) | twin lamps at waist height, below the windscreens; marker pairs at the sides, red over white | `File:BZA WAP7.jpg`, `File:SDAH based WAP-7 39207 pulling 13147 Sealdah–Bamanhat Uttar Banga Express 05.jpg`, `File:Body of RPM WAP-7.jpg` |
| WAP-4 | twin lamps on the cab roof | `File:WAP-4 Rail Engine at Dhubulia Railway Station.jpg` (lit, at night), `File:AJJ WAP4.jpg` |
| WCAM-1 | large lamp on the cab roof | `File:Pune bound 11095 (ADI-PUNE) Ahimsa Express.jpg` |
| Vande Bharat | twin lamps above the windscreen; side clusters | `docs/train-refs/vande-bharat/front/vb-front-night-headlights-white-blue-01.jpg` (see its INDEX.md) |
| WDM-3D | top of the short hood, from the model itself; no photo checked | — |

## Luggage and generator vans: LHB EOG, LHB LSLRD, ICF SLR (`world/models/vans.js`, 2026-12-22)

Original bodies and artwork drawn in code for this project. The bogies, underframe and couplers (and the LHB roof) come from the owner's own
LHB and ICF coach models credited above. The **blue ICF SLR** is a model of its own, `public/assets/models/stock/icf-slr.glb` (710 KB, 73,984
triangles, 4 materials, no textures), assembled by `incoming-models/build-icf-slr.mjs` from the owner's `new-blue-icf.glb`: roof, ends, running
gear, entrance doors with hood, steps and handrails, and window frames, bars, glass and shutters are the owner's parts, moved to the measured
places. Made new: the side skin (same cross-section), luggage doors, closed guard's end, lamp brackets, partitions and benches.

The **LHB vans** are models too, assembled by `incoming-models/build-lhb-vans.mjs`: `lhb-eog.glb` (498 KB, 47,227 triangles) and `lhb-slr.glb`
(595 KB, 56,525 triangles), 3 materials each, no textures. From the owner's `LHB_LWACCN_sketchfab.glb`: roof, AC units, ends, couplers, running gear,
underframe, entrance doors with steps and handrail pockets, large windows. From the owner's `new-blue-icf.glb`: the small barred windows and shutters of
the LSLRD, recoloured after the reference photo. Made new: side skin (same cross-section), luggage doors, engine louvres, sealed gangway panel, sockets,
side lamp, vents and plates. Drawn in code only for the Utkrisht and brick ICF SLRs, and for every van beyond 100 m. The pictures below were used **only to look at and measure**; nothing from them is in the game.

| Van | Reference | Accuracy of the openings |
| --- | --- | --- |
| LHB EOG | side and end elevation of a Rajdhani generator car by paintcad.com; a player's photo | about ±0.1 m |
| LHB LSLRD | a player's photo and an IRIMEE (`rskr.irimee.in`) photo of the same coach; YouTube thumbnails `80H0w6NwYE0` (almost square-on, scaled by its wheel spacing) and `2pzZ6WSOuEQ` | about ±0.15 m after correcting the perspective |
| ICF SLR | square-on product picture of the HO-scale ICF SLR, https://precisionmodelworks.co.in (blue version measured) | about ±0.1 m, if the model is to scale |

Game assumptions: which end of the red-grey LHB rake carries the EOG and which the LSLRD; the LHB coach roof on the vans (real ones have other
fittings; owner's choice); generic lettering, with no real coach numbers or depot codes; one ICF SLR layout for all three liveries.

## Realistic ICF sleeper saloon (`public/assets/models/stock/icf-bay.glb`, 2026-12-22)

- **Creator / licence:** original work made for this project; no third-party model, texture or photo is inside it.
- **How:** geometry written in Python (Blender in the background) to the sizes of the owner's ICF model (`icf-blue.glb`); surfaces and labels
  painted by script (`atlas.py`, `labels.swift`); daylight and lamp light baked with Cycles. Sources in `incoming-models/icf-interior/`.
- **Format:** GLB (meshopt, WebP), 1.75 MB, about 91,000 triangles in the file, 3 materials.
- **Doors and handrails (2026-12-22):** lever handles, tower bolts, hinges, pull handle and yellow handrails modelled after photos found by image
  search (reference only); their exact sizes are game assumptions. The leaf size, paint bands and hinge line are the owner's model's.
- **Reference only (nothing copied):** photos in Wikimedia Commons'
  [Interiors of sleeper coaches of India](https://commons.wikimedia.org/wiki/Category:Interiors_of_sleeper_coaches_of_India).
- **Assumptions:** label wording and wear are generic; berth and panel sizes follow the owner's model, not an official drawing; the wash basin,
  switch cabinet, dustbin and extinguisher beside the doors are placed by eye; the fans turn slower than real ones.

## Blue ICF AC coaches (`public/assets/models/stock/icf-ac3.glb`, `icf-ac2.glb`, 2026-12-22)

- **Creator / licence:** built on the owner's own ICF model (`new-blue-icf.glb`) by `incoming-models/build-icf-ac.mjs`; no third-party model, texture or
  photo is inside. The ends, gangways, bogies, underframe, toilets and the 2AC roof are the owner's; the side skin, sealed windows, red
  emergency frames, roof AC units, raised 3AC roof line, extra underframe boxes and simple berths and curtains were made for this project.
- **Format:** GLB (meshopt), 3 materials, palette textures only. AC 3-tier: 709 KB, 70,692 triangles. AC 2-tier: 737 KB, 72,804 triangles.
- **Reference only (nothing copied), Wikimedia Commons:** 2AC with small windows: `14265_Varanasi_Dehradun_Express_-_AC_2_tier_coach.jpg`,
  `16381_Mumbai_CST_Kanyakumari_Express_-_AC_2_tier_coach.jpg`; 3AC with long windows: `Vasco_Chennai_Express_-_AC_3_tier_coach.jpg`,
  `22451_Bandra_Terminus_Chandigarh_Superfast_Express_-_AC_3_tier_coach.jpg`.
- **Measured from photos (±0.05–0.08 m):** 8 windows a side at 1.84 m (3AC), 16 at 0.958 m (2AC), doors 2.15 m from the ends.
- **Assumptions:** underframe layout, fan and grille detail, zone letters "NR", and how many AC coaches a short train has. Their place in the train
  follows one published composition (Wikipedia, "Guwahati–Dullabcherra Express"). Some real 2AC coaches also have long windows.

## Foot overbridges and level crossings (`stationFob.js`, `models/levelCrossing.js`, 2026-12-22)

- **Creator / licence:** original procedural geometry and canvas-painted signs made for this project; no third-party model, texture or photo is inside.
- **Reference only (nothing copied):** New Delhi bridge https://www.dreamstime.com/delhi-india-november-new-railway-station-platform-image125981184 ;
  southern truss bridge https://in.pinterest.com/pin/foot-over-bridge-at-a-south-indian-railway-station--765612005415634561/ ; bridge detail
  https://www.istockphoto.com/photo/railway-station-foot-over-bridge-gm941094718-257230972 ; Naupada bridge
  https://metrorailnews.in/indias-first-stainless-steel-fob-opens-at-naupada-junction/ ; barrier winch and lodge
  https://www.chandraindustrialworks.co.in/level-crossing-lifting-barrier-gate.html ; barriers https://dir.indiamart.com/impcat/railway-barrier.html ,
  https://www.istockphoto.com/photo/railway-level-crossing-gate-gm1858561786-552392091 ; height gauge
  https://storage.googleapis.com/dkcxncxtiunfne/height-gauge-railway-rdso-drawing.html (4.78 m).
- **Assumptions:** which city gets which bridge look away from the photographed places; spacing along the road (gauge, speed breaker, signs), lodge size and
  fittings, board wording.

## WDM-3D diesel sound and smoke (`audio/dieselSynth.js`, `components/Train/DieselSmoke.jsx`, 2026-12-23)

- **Creator / licence:** original, made in code for this project. No recording and no downloaded file is used.
- **Reference only:** engine data (16 cylinders, 1,050 rpm at 3,300 hp) from the Fairbanks Morse ALCO 251 ratings; smoke colour and shape
  judged against web photos of WDM-3A/WDM-3D locos (not copied or stored).
- **Assumptions:** idle speed 400 rpm, even steps between notches, engine and turbo lag, amount of smoke, loudness.
