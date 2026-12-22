# Plan: cameras, drone, free roam and realistic interiors

**Status (2026-12-04):** **C1 drone built** (Fly / Hover / Follow, camera picker on Tab, keys 7 drone · 9 chase · G mode · T look). Owner decisions: interiors exclude the loco cab (I6 dropped); the Shatabdi chair car is built in code (I5). The rest is plan. The owner reads
this, then says which phase to build. Each phase still gets a short
description and a yes/no before work starts ([CLAUDE.md](../CLAUDE.md) §2 rule 9).

What the owner asked for:
1. More camera angles, both **realistic** and **cinematic**.
2. A **drone camera**: fly anywhere, stop it in the air, and watch the train from there.
3. **Free roam**.
4. **Realistic interiors**: research the real coaches, use the owner's own 3D
   models (they already contain interiors), and fix the door handles.
5. Story modes are planned *after* this (§7).

---

## 1. Summary

| Part | Proposal | Size |
| :-- | :-- | :-: |
| **Drone** | One camera with three states: **Fly** (free flight while the train keeps running) → **Hover** (stops in the air and watches) → **Follow** (travels with the train). Key `7`, `G` switches state. | M |
| **Realistic angles** | Head out of the cab, assistant's seat, buffer-beam camera, pantograph camera, bogie camera, on the platform, gateman's view, coach seat choices | M |
| **Cinematic angles** | Chase, helicopter, telephoto curve, low flyby, road dolly, bridge bank, tunnel portal, station crane, slow orbit | M |
| **Director mode** | The game chooses and cuts the cinematic shots itself, by what is coming up (bridge, tunnel, station, curve) | M |
| **Free roam** | Any route, loco, rake, time and weather. No score. Jump to any km. | S–M |
| **Interiors** | Replace the hand-built coach interiors with the **owner's own Blender interiors** (already modelled, never used): 9 berth bays, real windows, doors and handrails. Then better passengers, a chair car for Shatabdi, and night lighting. | M + M |

---
## 2. Cameras

### 2.1 Today

Six cameras, keys `1`–`6` / `C` to cycle (`CameraRig.jsx`, 299 lines):
cab · coach interior · door · last coach · orbit · trackside. Photo mode (`P`)
already has a free camera (WASD, Q/E height), but **it freezes the run**.
There is also a smooth `chase` view in the code that is not in the camera list.

What is missing: any view from *outside* the train that moves with intent (a
film-style shot), the classic railfan angles (head out of the cab window, the
pantograph, the wheels), and a camera the player can fly *while the train keeps
running*.

### 2.2 C1 · The drone camera (what the owner asked for)

**One camera, three states**, switched with one key:

| State | What happens | Like |
| :-- | :-- | :-- |
| **Fly** | The player flies the drone anywhere along the line while the train keeps running. Mouse to look, keys to move, wheel or Page Up/Down for height, Shift for speed. | Trainz "Fly" camera |
| **Hover** (parked) | The drone stops where it is and stays there. The train runs past. Press `T` to switch between *watch the train* (the drone turns to keep the train in frame) and *fixed view*. **This is the "stop the camera and watch from there" the owner described.** | A real drone hovering |
| **Follow** | The drone locks its position relative to the train and travels with it at the same offset, like a real drone in follow-me mode. The player can still nudge it. | Trainz "Drone" camera (follows the loco) |

**Making it feel like a real drone** (each small, each optional):
- Smooth acceleration and braking (no instant stops), and a slight banking tilt
  when moving sideways.
- A small drone HUD: height above ground, distance to the train, speed. It
  hides in photo mode.
- A very slight hover drift in Hover, which can be switched off.

**Limits, so it never looks broken:**
- It cannot go below **1.5 m above the ground** (`terrain.groundY`), and stays
  above bridges and out of tunnels.
- Maximum height **about 250 m**, and at most **about 1.5 km either side of the
  line**. The terrain corridor is 1.8 km per side (`terrain.js`
  `CORRIDOR = 1800`); beyond that the edge of the world shows. Near the limit
  the drone slows, as a real drone does at its range limit.
- Along the line, it can go anywhere on the route.

**Keys: the one real design problem.** `W`, `S`, `↑`, `↓`, `Space`, `E` and
others already drive the train. The proposal:

| While the drone is… | Keys |
| :-- | :-- |
| **Flying** | `W A S D` move · mouse look · wheel or `Page Up`/`Page Down` height · `Shift` fast. **The train's levers stay exactly where they were** (the train keeps running at its current notch and brake). `E` (emergency brake), `Space` (brake) and `H` (horn) still work, because driving safety keys are never taken away. A banner says *"Flying: driving levers held · G to hover"*. |
| **Hovering or following** | All keys drive the train again, as normal. Only the mouse moves the view. |
| Switch state | `G`: Fly → Hover → Follow → Fly |
| Look-at toggle | `T`: watch the train ↔ fixed view |

Safety systems stay active while flying: Kavach, the VCD (on Realistic `V` is
still free to press) and signals. A driver who flies off and forgets the train
gets the same consequences as one who looks away from the road.

**Photo mode** keeps working exactly as today. It also gains *"start from the
drone's position"*, so a hovering drone shot can be frozen and saved as a PNG.

### 2.3 C2 · Realistic camera angles (things a real person could see)

| Camera | What it shows | Who has it |
| :-- | :-- | :-- |
| **Head out of the cab** | The loco pilot leaning out of the side window, looking back along the train on a curve | TSW (head-out view) |
| **Assistant's seat** | The cab from the left-hand seat: the second man's view of the signals | MSTS/Open Rails community |
| **Buffer-beam camera** | Low on the loco nose, rails rushing underneath: the "GoPro on the front" shot railfans love | Railfan videos *(assumption)* |
| **Pantograph camera** | Looking up at the pantograph sliding along the contact wire, with sparks at night | Railfan videos *(assumption)* |
| **Bogie camera** | Down at the wheels and brake discs of a coach, rail joints clacking past | Trainz (attached cameras) *(unverified)* |
| **On the platform** | Standing on the next station's platform as the train runs in. Switches automatically as the station approaches. | TSW (railfan shots) |
| **Gateman's view** | Standing at a level crossing as the train passes, with the barrier down | — |
| **Coach seat choices** | In the coach view, choose: window seat · aisle · upper berth · standing in the vestibule. **Built 2026-12-22 for the blue ICF: window, aisle, upper berth, side berth** | — |

### 2.4 C3 · Cinematic camera angles, and C4 · Director mode

| Shot | How it moves | When it is used |
| :-- | :-- | :-- |
| **Chase** | Smooth, elevated follow behind the loco (already in the code; added to the list) | Any time |
| **Helicopter** | High, beside and slightly ahead, slowly drifting | Long straights, open country |
| **Telephoto curve** | From outside a curve with a long lens (narrow FOV), so the train looks compressed and snakes towards you: the classic railfan shot | Curves |
| **Low flyby** | Grass level beside the track; pans as the train roars past | Straights, high speed |
| **Road dolly** | A camera "in a car" on the parallel road, moving at the train's speed and slowly falling back from loco to last coach | Where the road runs alongside |
| **Bridge bank** | From the river bank below as the train crosses | Bridges (Pamban, Konkan) |
| **Tunnel portal** | Watching the dark mouth until the headlight appears | Tunnels (Bhor Ghat, Konkan) |
| **Station crane** | Rises from platform level to above the roof as the train departs | Departures |
| **Slow orbit** | Circles the moving train slowly | Any time |

**Director mode** ("TV mode"): the game picks the shots by itself from what is
coming up, as a TV director would. The bridge shot comes at a bridge, the
portal at a tunnel, the platform at a station, the telephoto on a curve. It
cuts every 8–15 s with smooth framing. Combined with **Ride as passenger**
(the computer drives) and the drone, this is the "watch India go by" mode, and
the source of great video clips. The route data already marks every bridge,
tunnel, curve, station and road, so the director knows what is coming.

### 2.5 How the cameras are chosen on screen

With ~20 cameras, `1`–`6` and `C` are not enough, and the menus must stay
uncluttered. Proposal:

- `1`–`6` stay exactly as today. `7` drone, `8` bird's eye (built 2026-12-19; it took the key planned for director, which needs another key), `9` chase. `C` keeps
  cycling the six classic cameras only.
- A **camera picker**: press `Tab`, or click the "Camera" line in the HUD. A
  small panel with three groups, *Realistic · Cinematic · Drone*, and one
  click per camera. Closes itself.
- Each camera remembers its last angle and zoom, as the cameras do today.

### 2.6 Under the hood (plain version)

- `CameraRig.jsx` becomes a small "camera director" plus **one file per
  camera** in `components/Cameras/`. Each camera is a plain object that says
  where the eye is and where it looks this frame. Adding a camera is then
  adding one file, and the six existing cameras move unchanged.
- The cinematic shots and the director's shot choice are **pure functions**
  (route data in, camera position out), so they are unit-tested like the
  physics.
- Lenses: each camera has its own field of view (telephoto ~20–30°, realistic
  60–75°), through the existing `fovForAspect` so narrow windows still work.
- **Reduced motion** setting: no camera shake, no drift, slower cuts.
- **Draw-call cost:** zero for the cameras themselves. Scenery culling already
  follows the camera (`ChunkedInstances`), so a drone sees what is around
  *it*. A high drone sees more of the world at once, so draw calls and
  triangles at 250 m will be **measured** and the height capped lower if
  needed.

## 3. F1 · Free roam

A new entry on the title screen beside the routes:

- Pick any route, loco, rake, time of day and weather. No timetable, no score,
  no stops required (stopping at stations still works).
- **Jump to any kilometre** from the route's gradient profile (already drawn
  in the route picker).
- Change time and weather from the pause menu without restarting.
- Works with the drone, director mode and photo mode: the natural "film my
  train on the Pamban bridge at sunset" mode.
- Safety systems follow the chosen difficulty, as today. Records are not
  saved for free-roam runs.

---

## 4. Interiors

### 4.1 Today (screenshots taken 2026-12-04, High preset)

| LHB 3AC, coach view | LHB, door view |
| :-: | :-: |
| ![LHB coach view](assets/cameras-interiors/before-red-interior-0.jpg) | ![LHB door view](assets/cameras-interiors/before-red-door-3000.jpg) |
| **ICF Sleeper, coach view** | **ICF, door view** |
| ![ICF coach view](assets/cameras-interiors/before-icfBlue-interior-3000.jpg) | ![ICF door view](assets/cameras-interiors/before-icfBlue-door-3000.jpg) |

What is wrong, as seen in these shots:

| # | Problem | Cause in the code |
| :-: | :-- | :-- |
| 1 | **LHB window is an open, full-height gap** with no glass. It looks like an open cart, not a sealed AC coach. | Hand-built interior in `CoachInterior.jsx` |
| 2 | **LHB has 8 bays; the real coach has 72 berths** (9 bays of 8) | `COACH_LAYOUTS.lhb.bays = 8` |
| 3 | **Door view: a black slab and a box-shaped grille clip through the coach side**, and the "handles" are flat posts with square brackets | `buildDoorway()` draws boxes and 8-sided cylinders on top of the GLB coach |
| 4 | **ICF door: a huge flat yellow bar and a pale-blue box door leaf** | Same |
| 5 | **Passengers have box heads** and one fills a third of the LHB view | Crowd model (~450 triangles, built for 200 people in one draw call) used up close |
| 6 | **Berths are plain boxes**: no ladders, reading lights, racks, fans, bottle holders or mirror | Hand-built interior |
| 7 | **The Shatabdi rake shows a sleeper interior**, but it is a chair car | Known limitation in CLAUDE.md §6 |

**The owner's models were never used inside.** The Blender exports in
`incoming-models/` contain full interiors. The processing scripts
(`process-lhb-red.mjs`, `process-icf.mjs`) merge everything into 3 meshes for
the *outside* view, and the game still draws the old hand-built interior
inside the first coach (`Train.jsx`, "saloon" view).

| Owner's model | Interior parts already in it |
| :-- | :-- |
| `LHB_LWACCN_sketchfab.glb` (LHB 3AC, 86k triangles) | `LHB_Berth_Middle_01a…09b` (**9 bays**), `LHB_Interior_Fixed`, `LHB_Body_Liner`, 4 side doors `LHB_Door_LA/LB/RA/RB`, end doors and gangways, 18 windows, toilet windows. Materials: berth, interior metal, floor, interior wall, **curtain**, light, frosted and tinted glass, **emergency red** |
| `new-blue-icf.glb` (ICF Sleeper, 101k triangles) | `Berths_Bay01…09` (**9 bays**), interior wall, floor, **`M_Handrail_Steel`, `M_Handrail_Yellow`** (the door handrails), window bars and frames, shutters, emissive lights, emergency red |

### 4.2 What the real coaches have (sourced)

Main sources are Indian Railways' own training decks from IRIMEE: **[A]** "LHB
Coach Salient Features" (RCF Kapurthala), **[B]** "Passenger Amenity & Safety
fittings", **[C]** "Safety features of ICF and LHB coaches". URLs are in §8.

| Item | Fact | Source |
| :-- | :-- | :-- |
| LHB 3AC capacity | **72 berths** (ICF 3AC: 64) | [A], CAG audit, Wikipedia *LHB coach* |
| Bay layout | 6 berths facing each other (lower, middle, upper ×2; the middle folds) + 2 side berths | Wikipedia *Indian Railways coaching stock* |
| Bays | 9 (= 72 ÷ 8; matches the owner's model). *Arithmetic, not a sourced figure.* | — |
| LHB body | 23,540 mm long, 3.24 m wide | [A], Wikipedia |
| LHB windows | **Sealed, argon-filled glass**: 12 fixed, 4 emergency (open by a handle on the rubber, with a chain), 3 hopper windows for toilets | [A], [C], RDSO window-film annex |
| Curtains | Berth curtains were removed for fire safety; [B] lists curtains and suggests roller blinds. **The owner decides from photos.** | Wikipedia (citing Economic Times), [B] |
| Reading lights | Flush, swivelling berth lights **built into the aluminium luggage racks** | [A] |
| Upper berth access | **Ladders clad in PU foam** | [B] |
| Walls, floor | Fire-retardant FRP panels, aluminium honeycomb partitions with no visible screws; **anti-skid PVC floor** | [A] |
| Alarm chain | 5 per coach (2 in the passenger area) | [A] |
| Fire extinguisher | In the entrance area | [A] |
| End gangway | UIC vestibule, a double-flap sliding door, hand-opened and self-closing | [C] |
| **LHB entrance doors** | **Hinged swing doors**, stainless/phenolic sandwich, a sealed window, **flush with the side wall**; **they swing outward**. A redesign that swings *inward* is being retrofitted since January 2026. | [A], Wikipedia, Free Press Journal 26 Jan 2026 |
| Automatic doors | Retrofitted on the Kalka Shatabdi (2022); Tejas has automatic sliding plug doors | Tribune, Wikipedia |
| LHB Chair Car | **78 seats, 3+2**, aluminium frame, PU foam, gas-spring recline, footrest, racks with reading lamps | [A], [B] |
| ICF Sleeper | 72 berths; tube lights, a night lamp and **fans with round-ribbed cages**; a mirror and shelf per cabin, coat hooks, magazine pouch, **folding bottle holders**, a charging point, luggage rings, **safety bars on the windows**, window shutters, a snack table, **footsteps and a door handle**, toilets and wash basins at both ends | [B], [C] |
| ICF door handrails | Colour, material, number and position: **not found in any official source**. The owner's model has steel and yellow handrails. | Needs the owner's photos |

### 4.3 The plan (I1–I6)

| Phase | Work | Size | Owner sees |
| :-- | :-- | :-: | :-- |
| **I1 · Owner's LHB 3AC and ICF interiors in the game** | A new processing script keeps the interior **separate and named** (not merged into the exterior). The game draws it **only for the coach the camera is in** (coach view, door view). Fixes problems 1, 2 and 6: 9 bays, sealed glass windows, the modelled berths and fittings. **Setting `interior: model | classic`**: classic keeps today's interior exactly, as the additive rule requires. The owner decides the default after seeing it. | M | Side-by-side screenshots, old vs new, in both coaches, day and night |
| **I2 · Doors and handrails from the model** | The door view uses the model's own doors and handrails instead of `buildDoorway()`: no more slab, grille or square brackets (problems 3 and 4). LHB doors **swing outward** as on the real coach [A]. The door **opens when the train stops** at a platform and closes before departure, using the model's separate door parts (`LHB_Door_*`). | S–M | Door view at a station and on the move |
| **I3 · Real passengers inside** | A more detailed passenger (a smooth face and hands, seated and lying poses, a sari, kurta, school uniform, a sleeping passenger on the upper berth), used **only inside the camera's coach** (~10 people). The crowds outside keep today's 1-draw-call model. They are placed so nobody blocks the window seat. | M | Screenshots |
| **I4 · Small life** | ICF fans turning, night lighting (tube lights + night lamp on ICF, LED and reading lamps on LHB), reflections of the interior in the glass at night, bottles in the holders, luggage on the racks, blankets on AC berths | S each | Night screenshots |
| **I5 · Chair car for Shatabdi** | A real 78-seat, 3+2 chair-car interior, so Shatabdi no longer shows a sleeper (problem 7). Needs a model: the owner's Blender, or built in code from [A]'s numbers | M–L | Screenshots |
| **I6 · Loco cab** *(if the owner wants it)* | Today's WAP-7 cab is hand-built after IRFCA/RDSO. Improve it the same way, if the owner has or makes a Blender cab. | M | Screenshots |

**Draw-call cost:** the interior is drawn only for the coach the camera is
inside and only in the coach and door views. It replaces today's hand-built
interior rather than adding to it. Expected **about 10–15 draw calls** (one
per material) and **~40–60k triangles**, measured when built. No cost in any
other camera.

### 4.4 What is needed from the owner

1. **The original Blender files**, or re-export the two coaches **with images
   included**. The lettering, berth numbers, route boards and reservation
   chart in the models were exported without their images (alpha 0), so they
   had to be deleted (ASSET_CREDITS). With the images packed (Blender glTF
   export → *Include → Images*), they come back.
2. **Photos of what "right" looks like to you**: an LHB 3AC bay and window,
   whether curtains are fitted, the LHB door from inside and outside, and the
   **ICF door handrails** (no official source describes their colour and
   placement). Phone photos from a real journey are ideal.
3. **Chair car (I5):** will you model it in Blender, or should it be built in code?
4. **Loco cab (I6):** is it part of "interior" for you?
5. **Era for LHB doors:** outward-swinging (most coaches today) *(recommended)*,
   or the new inward-swinging design?

Reference photo pages to look at (viewing only; their images are not used in
the game): Wikimedia Commons *Interiors of AC 3-tier railway coaches of
India*, *Interiors of chair cars of India*, *Interiors of sleeper coaches of
India*, and the IRFCA galleries *Carriage Interiors* and *LHB Views* (§8).

---

## 5. Order to build

Easiest and most visible first. Each line is one approval.

| # | Phase | Why here |
| :-: | :-- | :-- |
| 1 | **C1 · Drone** (Fly, Hover, Follow) + the camera picker and keys 7–9 | What the owner asked for most; it has no dependencies |
| 2 | **I1 · Owner's interiors** + **I2 · doors and handrails** | The biggest visible quality jump. Can start as soon as the Blender files and photos (§4.4) arrive. |
| 3 | **C2 · Realistic angles** (head-out, buffer, pantograph, bogie, assistant's seat, coach seat choices) | Each is small once the per-camera files exist |
| 4 | **C3 · Cinematic shots** (chase, helicopter, telephoto, flyby, road dolly, bridge, tunnel, crane, platform, gateman) | Uses the route's bridge, tunnel, curve and station data |
| 5 | **C4 · Director mode** | Needs C3's shots |
| 6 | **F1 · Free roam** | Most fun once the drone and director exist |
| 7 | **I3 · Passengers**, **I4 · small life** | Polish on top of I1 |
| 8 | **I5 · Chair car**, **I6 · cab** | Depend on models |

**Files that will change** (named per phase when it is proposed):
`components/Cameras/CameraRig.jsx` (split into one file per camera),
`cameraConstants.js`, `photoInput.js` (→ shared drone/photo input),
`state/gameStore.js` (camera list, settings `interior`, `reducedMotion`),
`ui/controlsList.js`, `ui/HUD.jsx` (camera picker), `ui/StartScreen.jsx`
(free roam), `components/Train/Train.jsx` + `CoachInterior.jsx` (interiors),
a new `incoming-models/process-interior.mjs`, new
`public/assets/models/stock/*-interior.glb`, and `docs/ASSET_CREDITS.md`.
Tests are added for the pure parts (shot choice, drone limits, director).

---

## 6. Questions for the owner

- [ ] **Drone keys:** `W A S D` fly (levers held, train keeps running) and `G` switches Fly/Hover/Follow. Agreed?
- [ ] **Drone limits:** ~250 m high and ~1.5 km from the line. OK, or should it stay closer to the train?
- [ ] **Camera picker** on `Tab` (or click "Camera" in the HUD). OK?
- [ ] **Interiors:** send the Blender files or re-export with images, plus photos (§4.4)
- [ ] Chair car: you model it, or built in code?
- [ ] Does "interior" include the **loco cab**?
- [x] LHB doors: the new **inward** design (owner, 2026-12-17; Door camera and boarding doors)
- [ ] Which to build first: **C1 Drone** *(recommended)* or **I1 Interiors**?

---

## 7. Story modes (next, after this)

Planned separately once these land, because they reuse them:
- The **director camera** gives each episode its opening and ending shots.
- **Realistic interiors** let a story start inside the coach (a passenger
  pulls the alarm chain; the guard walks through).
- **Free roam's** "any time, any weather" setup is the same code that sets up
  an episode.

---

## 8. Sources

**Indian Railways (interiors)**
- [A] LHB Coach Salient Features (RCF, IRIMEE): https://rskr.irimee.in/sites/default/files/LHB%20Salient%20Features.pdf
- [B] Passenger Amenity & Safety fittings (IRIMEE): https://rskr.irimee.in/sites/default/files/Passenger%20Amenities%20%26%20safety%20fittings.pdf
- [C] Safety features of ICF and LHB coaches (IRIMEE): https://rskr.irimee.in/sites/default/files/Safery%20features%20of%20ICF%20and%20LHB%20coaches.pdf
- CAG audit, coaches chapter: https://cag.gov.in/uploads/download_audit_report/2020/Chapter%202%20Coaches-05f91293e6a4466.63259263.pdf
- RDSO window film annex (sealed glass in AC coaches): https://rdso.indianrailways.gov.in/works/uploads/File/Annex-B_Window%20Film%20.pdf
- RCF letter on LHB middle-berth chains (2025): https://rcf.indianrailways.gov.in/uploads/CAI_RCF_MECH_LHB_099%20(Middle%20Beth%20Chain)%20Letter%20MD46221%2017-05-2025(3).pdf
- Wikipedia, LHB coach: https://en.wikipedia.org/wiki/LHB_coach · Indian Railways coaching stock: https://en.wikipedia.org/wiki/Indian_Railways_coaching_stock · WAP-7: https://en.wikipedia.org/wiki/Indian_locomotive_class_WAP-7
- LHB doors redesigned to swing inward (Free Press Journal, 26 Jan 2026): https://www.freepressjournal.in/india/railways-redesign-lhb-coach-doors-to-swing-inward-after-safety-concerns-video
- Kalka Shatabdi automatic doors (Tribune, 2022): https://www.tribuneindia.com/news/chandigarh/kalka-shatabdi-gets-smart-doors-436064
- 3E economy coach reading lights and charging points: https://scroll.in/announcements/986713/railways-flaunt-new-ac-3-tier-economy-coach-with-better-passenger-capacity-facilities-check-video

**Reference photo pages** (to look at, not to use)
- https://commons.wikimedia.org/wiki/Category:Interiors_of_AC_3-tier_railway_coaches_of_India
- https://commons.wikimedia.org/wiki/Category:Interiors_of_chair_cars_of_India
- https://commons.wikimedia.org/wiki/Category:Interiors_of_sleeper_coaches_of_India
- https://www.irfca.org/gallery/Carriages/CarriageInteriors/ · https://irfca.org/gallery/Carriages/LHBViews
- https://commons.wikimedia.org/wiki/Category:Train_driving_cabs_of_India

**Cameras in other games**
- Trainz camera modes (Drone follows the loco, Page Up/Down height; Fly mode): https://docs.trainzsimulator.com/introducing-navigation
- Train Sim World railfan shots: https://live.dovetailgames.com/live/train-sim-world/articles/article/tsw2-railfan-shots
- Derail Valley photo mode (pause time, change time of day and weather): https://manual.derailvalley.com/wiki/Photo_mode
- TSW free camera / drone mode (forum, anecdotal): https://forums.dovetailgames.com/threads/tsw-free-camera-as-in-tsc.72955

---

## Interiors round 2: realistic ICF and LHB (2026-12-22, waiting for the owner's yes)

**Why it looks artificial now** (seen in the Coach view on Medium, both `interior` settings)

- The default `classic` interior is drawn in code. The owner's Blender interior shows only with the setting `model`.
- Every surface in both is one flat colour: no seams, grain, wear, screws, labels or soft shadows in the corners.
- `classic` LHB: the window is an open hole with no glass; poles hang in front of the windows.
- `model` LHB: red outside paint shows at the window corners.
- Passengers look like mannequins (visible elbow and knee joints, wrong-looking kurta).

**What the photos show** (reference only; no photo goes into the game)

| | ICF sleeper | LHB AC 3-tier |
| --- | --- | --- |
| Walls | cream or pale blue laminate, metal strips, teal-green posts | light grey panels |
| Berths | blue rexine with a seam, metal front edge, chains or straps | blue rexine, metal edge, straps in blue covers |
| Window | two per bay, horizontal bars, louvred shutters, latch plate between them | one wide sealed window, rounded corners, dark blue curtains |
| Ceiling | black caged fans, tube lights | flat panels, lights, AC vents |
| Fittings | tube ladders, mesh above the partitions, bottle nets, berth-number plate, red alarm chain | tube ladders, mirror, sockets, switches, bottle holders, small table |

Sources: Wikimedia Commons categories *Interiors of sleeper coaches of India* and *Interiors of AC 3-tier railway coaches of India*
(links in §8), plus image searches. The newer beige AC 3-tier Economy coach looks different and is not the target. RCF's berth
specification (MDTS-26406) could not be opened, so sizes come from the owner's models.

**Steps** (base = the owner's models; `classic` stays available)

1. **R1 · One ICF bay as a sample:** new materials, berths, window, fan, ladder and fittings. Shown to the owner before anything else. **Built 2026-12-22** (only the middle bay; 0 extra draw calls, +36k triangles); approved by the owner the same day.
2. **R2 · Whole ICF coach:** all 9 bays, aisle, ceiling, doorway; fans turn; day and night lighting. **Built 2026-12-22** (`icf-bay.glb`, `coachBay.js`; toilets are closed doors only). Doors, handles, handrails and the 360° Door camera added the same day; the owner's model is now the default interior.
3. **R3 · LHB AC 3-tier:** the same treatment, plus curtains, glass, vents, and the red window corners fixed.
4. **R4 · Passengers:** clothes and joints. Then `model` becomes the default, if the owner agrees.

**Cost (estimate, to be measured on Medium):** about 3–6 extra draw calls and one shared texture per coach type, only in the Coach
and Door views. Not included: Shatabdi chair car (I5), toilets.
