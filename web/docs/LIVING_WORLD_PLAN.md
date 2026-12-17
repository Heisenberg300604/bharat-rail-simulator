# Living world: plan

> [!NOTE]
> **L0, L1 and L2 built 2026-12-08; L3–L5 approved, not yet built** (drafted 2026-12-07). Each phase needs the owner's yes/no before it
> starts ([CLAUDE.md](../CLAUDE.md) §2 rule 9). Covers the owner's list of 2026-12-07:
> frame-rate drops, people that "look like ghosts", **D2** dynamic weather, **D6** dust,
> heat haze and monsoon extras, **D3** doors and boarding, **C2** realistic camera angles.

[Measured problems](#measured) · [Phases](#phases) · [L0 FPS](#l0) · [L1 People](#l1) ·
[L2 Weather](#l2) · [L3 Monsoon, dust, heat](#l3) · [L4 Doors and boarding](#l4) ·
[L5 Cameras](#l5) · [Budget](#budget) · [Questions](#questions)

---

<a id="measured"></a>

## 1. What was measured (2026-12-07, M4, Chrome, High, 1280×800 window)

**Frame rate.** Driving at 90 km/h through every station of four routes, 12 s each:

| Where | FPS | Worst frame | Frames over 25 ms |
|---|:-:|:-:|:-:|
| Open line, small halts (FDB, PWL, MCA, TNA, BEQ) | 60 | 18–33 ms | 0–3 |
| New Delhi (cab) | 54 | 133 ms | 68 |
| Agra Cantt (cab) | 51 | 51 ms | 103 |
| Howrah on Howrah–Bandel (cab) | 45 | 100 ms | 158 |
| Chandannagar (cab) | 52 | **283 ms** | 52 |
| New Delhi (chase camera) | **41** | 101 ms | 191 |

So the drops happen **at big stations**, not on the open line.

**Why.** At New Delhi in the chase camera, standing still:

| Test | FPS |
|---|:-:|
| Render scale 0.4 | 60 |
| Render scale 0.8 | 53 |
| Render scale 1.2 | 41 |
| Sun shadows off (scale 0.8) | 59 |
| Sun shadows on (scale 0.8) | 45 |

The main thread is about half idle, so the GPU is the limit, and the cost is
**per pixel**: the frame rate falls as resolution rises.

- **Shadows are not expensive to draw.** The shadow pass is only 378k triangles.
- **They are expensive to look up.** Every lit pixel samples the shadow map.
- **The log depth buffer makes that worse.** It switches off the GPU's early-Z test,
  so every hidden pixel behind a canopy, wall or train is still fully shaded and
  shadow-sampled. Big stations stack many layers on screen.
- **The resolution fallback is slow to help.** It waits 1.5 s and steps 0.1 at a time,
  so each station arrival is a few seconds of 33 ms frames.

**People.** They're built from about 450 triangles of boxes:

- Box limbs and hands glued to their sides, a cone for a sari, and a flat face.
- **They glow at night.** A fill light was added so they never turned black, but it lights
  them evenly whatever the lamps around them are doing, so at night they look lit from
  inside, like ghosts.
- **They pass through things.** Walkers pace through benches, canopy posts and each other,
  and turn round instantly at the end of their beat.

<a id="phases"></a>

## 2. Phases

Frame rate comes first because every later phase adds drawing work. People come next because
doors and boarding (L4) reuse the new people.

| | Phase | Size | What the owner sees at the end |
|:-:|---|:-:|---|
| ✅ | **L0 · Station FPS**: reversed depth buffer, cheaper shadows, quicker resolution fallback | 🟡 M | The sweep table above re-run: big stations at 60 FPS, or the honest new numbers |
| ✅ | **L1 · People v2**: new body, faces, clothes, proper night lighting, walkers that avoid things | 🟡 M | Day and night close-ups, before/after |
| ✅ | **L2 · Dynamic weather (D2)**: weather that changes during a run | 🟡 M | A run where fog lifts and a shower passes |
| ⬜ | **L3 · Monsoon, dust, heat (D6)**: wet surfaces, windscreen drops, umbrellas, dust behind the train, heat shimmer | 🟡 M | Screenshots per effect |
| ⬜ | **L4 · Doors and boarding (D3)**: doors open at stops, people board and get off | 🔴 L | A stop at New Delhi from the platform camera |
| ⬜ | **L5 · Realistic cameras (C2)**: head-out, assistant's seat, buffer beam, pantograph, bogie, platform, gateman, coach seats | 🟡 M | One screenshot per camera |

<a id="l0"></a>

## 3. L0 · Station FPS

1. **Reversed depth buffer (audit P1).** Three.js 0.187 supports `reversedDepthBuffer: true`
   (it needs `EXT_clip_control`, present in Chrome on Mac and most desktops).
   - It gives the same far-distance precision as the log depth buffer, but keeps early-Z,
     so hidden pixels are skipped.
   - Where the extension is missing, the game falls back to today's log depth buffer.
   - The custom shaders that include the `logdepthbuf` chunks (glow, dust, rain) keep working
     either way.
   - **Check:** screenshots at 2 km for z-fighting on rails, platforms and the OHE.
2. **Cheaper shadows at stations.**
   - Shadows only from things that need them: the train, buildings, canopies and people
     nearby. Small props and far scenery stop casting.
   - On Medium, a single-sample shadow lookup.
   - The 180 m shadow box stays.
3. **Quicker resolution fallback.**
   - React within about 0.5 s when frames run long, not 1.5 s.
   - Step down further when the frame rate is very low.
   - Come back up slowly, so it doesn't pump.

**Done when:** the sweep table is re-run on Low and High. Classic and Realistic
stations are both measured.

**Result (2026-12-08).** The reversed depth buffer alone was enough.

- **Shadows stay as they are.** At New Delhi in the chase camera, every render scale
  from 0.8 to 2.0 now runs at 60 FPS, shadows on. Before, it was 53 to 37 FPS.
- **Polygon offsets didn't need flipping.** On Chrome/Metal, flipping them hid the light
  pools, so they keep their original values.

**The sweep** (High, 90 km/h, every station; worst figures):

| Where | FPS | Was |
|---|:-:|:-:|
| Cab at NDLS, AGC, HWH, KGP, CSMT, KYN | 58–60 | 45–54 |
| Chase camera at NDLS | 52–59 | 41 |
| Howrah–Bandel orbit, natural run-in | 60 | 49 |

**Weak-machine check** (Low, CPU slowed 4×):

| Where | Now | Old depth buffer |
|---|:-:|:-:|
| Agra | 52 | 40.5 |
| Howrah orbit | 42 | 35.7 |

On a slow CPU the remaining limit is CPU-side work, which is audit items P10/P13, not this phase.

**Test note.** The big spikes (100–500 ms) came only after the test teleported the train,
which builds a whole area at once. Driving in from 900 m out has no spike over 34 ms.

The quicker resolution fallback (0.5 s checks, 3 s to step back up) is in.

<a id="l1"></a>

## 4. L1 · People v2

**Kept:** one draw call per crowd, animation on the GPU, no per-frame JavaScript, and today's
people as the far version. A **near version** (≈1.5k triangles) is drawn within ~60 m.

| Today | People v2 |
|---|---|
| Box limbs, hands glued to the body | Tapered limbs, shoulders, hands and feet, elbows and knees that bend |
| Flat face, a cap of hair | A nose and jaw, eyes and brows, several hair styles (short, side-part, bun, long plait), beards and moustaches on some men |
| A cone sari | A sari with a pallu over the shoulder; salwar-kameez with a dupatta; kurta-pyjama; shirt and trousers; lungi/dhoti (South and East); school uniform for children |
| Evenly lit, glowing at night | Real lighting plus a soft baked shade (darker under the arms, at the feet, under the chin), so bodies have form. The night "glow" is replaced by light that follows the station lamps: bright under a lamp, dim between them |
| Walk through benches, posts, each other | Walkers keep to free lanes between the platform edge and the bench/post line. They slow down and turn round over half a second, and are spaced so no two share a lane. Standing people keep a personal gap |
| Stand still or wave | Also: phone to the ear, hands on hips, chatting with hand movement, checking a watch, a porter resting his load |

Clothing palettes per region (North, West, South, East) are a **game assumption**,
labelled in the code.

### L1 result (built 2026-12-08)

Setting **People**: Realistic (default) | Classic (exactly the old people).

- **Near version:** the 64 people nearest the camera (in at 55 m, out at 65 m, re-picked 5×/s)
  are copied into one detailed crowd and hidden in their own. 3.2k triangles each, with knees,
  elbows, hands, face (nose, eyes, brows, lips, ears), hair styles, beards, sari with pallu (nivi drape),
  salwar-kameez with dupatta, kurta, lungi. Near people cast real shadows; the old black
  contact disc is kept for far people only.
- **Far version:** the old boxes, with forearms and the clothing parts, so far people match.
- **Light:** no more night glow. People are lit by the scene plus the station lamps
  (`uLamp` × how much lamp light their spot gets: 1 under the canopy, 0.55 outside it); faces get a small extra fill.
- **Walking:** walkers keep to lanes clear of benches, stalls, stairs and escalators (the
  station builders record a floor plan, `world/floorPlans.js`), and turn round over 0.9 s.
- **Gestures:** phone to the ear, hands on hips, chatting, checking a watch, sitting, waving, porter steadying a head-load.
- **Cost (M4, measured with a fixed camera):** High at New Delhi 209 vs 207 draw calls (+1 near
  crowd, +1 its shadow), +0.46 M triangles, 60 FPS both. Low at Howrah with the CPU 4× slower:
  146 vs 145 calls, 60 FPS both. Runs that teleport the train vary ±10 FPS from run to run in both
  modes, so they were not used for this A/B.
- Still on the old people: the derailment-site staff.
- **Coach passengers (2026-12-08, owner: "they appear very odd"):** the people around you in coach
  view were the old v1 boxes, which up close looked like blocks. They now use the detailed near person
  (still ONE draw call; +1 shadow draw call only in coach view), with seated poses: hands on the
  thighs, reading a phone (phone in hand), watching the window, dozing, arms folded. The mix (about a
  third hands on the lap, a quarter on phones) is a game assumption. Three sit on a lower berth, as
  the middle- and upper-berth passengers share it by day; they are squeezed 12 % sideways and staggered
  a few cm so arms don't cross. The same change gave all near people a higher front hairline (no bowl
  cut), a larger dark iris with off-white eyes (no stare), smaller shoulder caps, hands that rest ON the
  thighs when sitting, and a visible phone for phone calls. Measured: 60 FPS, 223–231 draw calls in
  coach view at New Delhi (High), the same as Classic people. `people: 'classic'` keeps the v1 passengers.

<a id="l2"></a>

## 5. L2 · Dynamic weather (D2)

A new weather choice, **Changing**, sits beside Clear, Dense fog and Monsoon rain. The three
fixed ones stay exactly as they are.

- **Pure, tested state machine** `simulation/weatherTimeline.js`, seeded per run. It produces
  rain, fog density and cloud cover from the in-game clock:
  - morning fog that burns off through the morning;
  - clouds building, then a shower or heavy rain, then clearing;
  - evening haze.
- **Climate per route/biome** (a game assumption, labelled):
  - winter fog on the Delhi and Gangetic plain routes;
  - monsoon showers on Konkan, Bhor Ghat and Bengal;
  - dry and hazy on the Gatimaan corridor.
- **Everything that already reads the weather follows the live values:**
  - rail adhesion (A3);
  - the fog speed cap;
  - GR 9.02's "line ahead cannot be seen";
  - wipers;
  - rain sound;
  - the lamps.
  - A HUD toast appears when weather moves in.
- **Sky:** a cloud layer in the existing sky shader that thickens and darkens with cover.
  0 draw calls.

### L2 result (built 2026-12-08)

- **Weather → Changing** (4th choice; Clear, Dense fog and Monsoon rain unchanged). Each run gets a
  seeded timeline (`simulation/weatherTimeline.js`, 7 tests) on its own clock, which also runs while
  standing at a platform. The live mix (fog, rain, cloud) blends the three fixed presets: full fog = Dense
  fog, full rain = Monsoon rain.
- **Climates (game assumption):** Delhi/plains `winter` (morning fog that lifts, fog that forms at
  night, winter haze, sometimes a western-disturbance shower); Konkan, Bhor Ghat, Bengal, Pamban and
  wet network biomes `monsoon` (clouds build, shower or downpour, easing, clearing, repeat);
  Gatimaan and dry network biomes `dry` (dust haze, clouds, a rare shower). A day's changes are
  squeezed into minutes.
- **Follows the live values:** adhesion, GR 9.02 "line not visible" (fog > 0.65 ≈ under 640 m, or
  rain > 0.3), wipers, rain and roof sound, birds/insects, wet ground, lamps and platform light
  pools (fade in with the murk), reflections (re-rendered only when the weather band changes),
  lightning only in heavy rain.
- **Toasts:** clouds building, rain moving in (wet rail, brake early, sand), easing, clearing, fog
  thinning/lifted, fog forming, dense fog.
- **Fog speed:** advisory toast only, citing the Railway Board fog rule: at most 75 km/h in fog with a
  fog safety device, at the loco pilot's judgement
  ([PIB, Ministry of Railways](https://pib.gov.in/PressReleasePage.aspx?PRID=1881156)). It is not
  enforced; the fixed Dense fog doesn't enforce it either (`WEATHER.fog.speedLimitKmh` exists but is unused).
- **Sources for the climates:** IMD: dense fog forms mainly at night and early morning
  ([AIR/IMD, Jan 2025](https://newsonair.gov.in/imd-forecasts-continued-dense-fog-conditions-over-indo-gangetic-plains-during-next-3-4-days)),
  dense fog = 50–200 m visibility (IMD categories as reported by Hindustan Times); heavy to very heavy
  monsoon rain over Konkan and the Ghats ([IMD press release, 22 Jun 2024](https://internal.imd.gov.in/press_release/20240622_pr_3064.pdf)).
- **Cost:** 0 draw calls (clouds are in the sky shader). Konkan noon 122 calls, NDLS night fog 187
  calls, 60 FPS on High (M4).

<a id="l3"></a>

## 6. L3 · Monsoon, dust and heat (D6)

| Effect | What | Cost |
|---|---|:-:|
| **Wet world** | When it rains, ground, platforms and ballast darken and get a sheen; the sheen dries off slowly after the rain | 0 calls (a shared wetness value) |
| **Platform puddles** | Puddles on platforms, with rain ripples in them | +1 per station, only when wet |
| **Windscreen drops** | Drops build up on the cab windscreen and the wipers clear them | +1, cab view only |
| **Umbrellas** | Some people open black or coloured umbrellas in the rain | 0 (part of L1's people) |
| **Dust behind the train** | On dry routes, a dust trail kicked up by the train. It reuses the AI pass-by dust (D4) | +1 |
| **Heat shimmer** | Shimmer above the rails far ahead and at the horizon, on hot dry afternoons only. High only | +1 |

<a id="l4"></a>

## 7. L4 · Doors and boarding (D3)

**Sourced:**
- LHB entrance doors are hinged and **swing outward** (CAMERAS_INTERIORS_PLAN §4: Wikipedia,
  FPJ 2026).
- Indian coaches' doors are opened by hand. The guard's right-away comes after the doors.
- *To verify before building:* the ICF door swing direction.

**In the game:**
- When the train stops at a platform, doors on the platform side open, coach by coach, with a
  small delay.
- They show a lit doorway with a step. The door leaf is drawn on the right side for each
  coach type.
- Waiting passengers near each door walk to it, climb in and disappear. A few passengers get
  off and walk away along the platform. Boarding runs inside the dwell time.
- Doors close before the guard's right-away.
- On the GPU crowd this is one small buffer update per stop, not per frame.
- On Low, doors only, no boarding walk.

**Build plan (owner asked 2026-12-17; not started, each step needs a yes):**

| Step | What | Where | Cost |
|:-:|---|---|:-:|
| B1 ✅ | **Stop logic (pure, tested):** `boardingAt(journey, stop)` gives the timeline of a halt: doors open 2 s after the hold, boarding window = dwell − 8 s, doors close 5 s before the right-away. Which side the platform is on comes from the station layout. No drawing yet. | new `simulation/boarding.js` + test, `journeyManager.js` reads it | 0 calls |
| B2 ✅ | **Doors open on every coach, platform side:** LHB/ICF doors swing out (instanced doorway + leaf per door, packed with `mesh.count`); **Vande Bharat** plug doors slide (the `Door_*` nodes already in `vb-mid.glb`, plus the cab cars). | `Train.jsx` (door instances), `CoachInterior.jsx` layouts | +1 (instanced doors), VB +0 |
| B3 ✅ | **People walk to the doors and in:** waiting platform people nearest each open door get a walk target (door step), then hide; a few new ones appear at doors and walk off along the platform. Done as one crowd-buffer update per stop (start time + target per person), animated in the existing shader. | `Crowds.jsx`, `people.js` shader (walk-to-target mode) | +0 (same crowd) |
| B4 | **Coach view:** seats fill / empty a little at each stop (re-seed `modelSeats` occupancy per stop). | `Train.jsx` | 0 |
| B5 | Polish: door chime for Vande Bharat (needs a licence-clean sound), HUD "doors closed" before right-away, Low = doors only. | audio, HUD | 0 |

Check per step: NDLS platform camera screenshots (stopped, doors open, people boarding), Low 58+ FPS, `npm test`.
Risks: walkers must not path through platform furniture (use the floor plan lanes); the near-crowd copy
(`updateNearCrowd`) must carry the new per-person attributes.

<a id="l5"></a>

## 8. L5 · Realistic cameras (C2)

All in the camera picker (Tab), none added to the C cycle, so the cycle stays as it is. All
have mouse look.

| Camera | What it shows |
|---|---|
| **Head out of the cab** | From the loco pilot's side window, looking back along the train (best on curves) |
| **Assistant's seat** | The cab from the left-hand seat |
| **Buffer beam** | Low on the loco nose, rails rushing underneath |
| **Pantograph** | Looking up at the pantograph on the contact wire; small sparks at night (+1 call) |
| **Bogie** | Down at a coach's wheels and brake gear, rail joints passing |
| **On the platform** | Stands on the next station's platform as the train runs in; switches back after departure |
| **Gateman** | At the next level crossing as the train passes |
| **Coach seats** | In the coach view: window, aisle, upper berth, vestibule |

<a id="budget"></a>

## 9. Budget

| Phase | Draw calls | Notes |
|---|:-:|---|
| L0 | −0 to −20 | Fewer shadow casters |
| L1 | +1 (+1 shadow on High) | One near crowd for the whole scene, 64 people max |
| L2 | 0 | Clouds in the sky shader |
| L3 | +1 to +3 | Only while the effect is active |
| L4 | +1 | Open doorways, instanced |
| L5 | 0 (+1 pantograph sparks) | |

The target stays: Low 58+ FPS, High 60 FPS. Each phase is measured with the
station sweep above.

<a id="questions"></a>

## 10. Questions for the owner

- [x] **"Ghosts":** glow at night, walking through things or the box shape? All three (owner, 2026-12-08).
- [x] **Order:** L0 → L1 → L2 → L3 → L4 → L5 OK? Yes.
- [x] **Changing weather:** a new fourth choice (fixed weathers stay).
- [x] **Boarding on Low:** doors only, no boarding walk.
