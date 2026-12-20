# World and fleet: plan (2026-12-17)

Owner's request: more realistic Indian track and surroundings, a custom coach
(rake) builder, lineside 3D assets made in Blender through the Blender MCP, and
diesel locomotives. Nothing here is built yet. Per the project rule, each item
is described and approved one at a time, easiest first.

## 0. What the game already has (so we build on it, not over it)

- `components/Track/TrackRoute.jsx`: ballast ribbon with a ballast texture,
  instanced concrete sleepers, rails, OHE masts and portals.
- `world/richScenery.js`: biome scenery, including a near layer of bushes and
  grass by the line (colour per biome).
- `components/Environment/`: signals, speed boards, level crossings, bridges,
  tunnels, roads, landmarks, weather.
- Stock: WAP-7, WAG-9, WAP-4, WCAM-1 and the Vande Bharat cab (GLB); procedural
  LHB and ICF coaches; BCNA, BTPN and BVZI wagons (GLB).
- `config/gameConfig.js` `LOCOMOTIVES` / `CONSISTS`: adding stock is data, not
  new engine code.

## 1. Track and lineside realism (easiest → hardest)

| # | Item | What the player sees | How | Effort |
| --- | --- | --- | --- | --- |
| T1 ✅ built 2026-12-17 (Rich scenery only; FPS not yet measured on weak hardware) | **Ballast that reads as stones** | Loose grey stones spilling over the ballast shoulder and cess, darker oil-stained ballast between the rails, weeds growing through it in places | Better ballast texture (CC0 gravel from Poly Haven, or a new canvas texture), a scattered-stone instanced layer near the camera only, a darker centre strip | S |
| T2 ✅ built 2026-12-17 (Rich scenery only; FPS not yet measured on weak hardware; bare-earth patches not done) | **Denser, varied grass** | Tall grass and weeds along the cess, patchy bare earth, dry grass in hot biomes, lush in Konkan/Bengal | Extend the existing grass layer: more instances near the line, 2–3 grass shapes, biome colour sets, thinning with distance | S |
| T3 ✅ built 2026-12-18 (Rich scenery only; whistle boards already existed at level crossings; FPS not yet measured on weak hardware) | **Lineside furniture (procedural)** | Kilometre posts, whistle boards, gradient posts, OHE mast number plates, cable-route markers, location/relay boxes, spare rails and sleeper stacks, ballast heaps, gangman huts | Small procedural models (like the coaches), instanced along `mainLine`; spacing and boards sourced from IRPWM / G&SR and labelled where it is a game assumption | M |
| T4 | **More track** | Loop lines and sidings at more stations, occasional third line, abandoned rusty siding, catch sidings, wagons parked in yards | Extends `trackLayout.js` / station layouts; must stay out of the signalling path unless the train can actually take them | M |
| T5 | **New routes** | Completely new journeys | Already covered by the network plan (`NETWORK_PLAN.md`); listed only so "more tracks" has both meanings | L |

Performance guard: every new layer is chunked (`ChunkedInstances`), culled by
`quality.detailDistance`, and checked on the Low preset before it ships.

## 2. Blender MCP asset pipeline

Status today: **the Blender MCP server is installed but not connected** (the
add-on handshake fails). Blender must be open with the MCP add-on enabled and
its server started before any of this can run.

Workflow per asset:
1. Build it in Blender from reference photos (original geometry, so no licence
   question), or start from a CC0 Poly Haven model/texture.
2. Review it with `look` from the angles the game uses (cab, trackside).
3. Export GLB → `gltf-transform optimize` (texture ≤1024, WebP), with a
   per-asset triangle budget (props ≤2k tris, signals ≤5k, huts ≤8k).
4. Load through the existing `loadGlbModel.js`, instanced along the line.

Status 2026-12-18: Blender connected (5.3, MCP add-on 2.9). **Built: colour-light signal** (`public/assets/models/lineside/signal-cls.glb`, 504 faces, one palette material, live lamps line up with its hoods). Relay boxes, huts, rail/sleeper stacks were done procedurally in T3 instead.

First batch of lineside assets (Indian look, chosen because the game shows
them thousands of times per run):
- Colour-light signal (2/3/4-aspect), with the "A" marker and route indicator
- Semaphore signal for older-route flavour (optional)
- Relay hut / location box
- Gangman hut and level-crossing gate lodge
- OHE neutral-section and "lower pantograph" boards
- Rail stacks, sleeper stacks, ballast heaps
- Water tank / platform-end details

Note: `generate_3d` (AI generation) can cost the owner credits; hand-modelled
or CC0 assets are the default and AI generation is used only with approval.

## 3. Custom coach library (rake builder)

What it is: a "Build your rake" modal from the pre-run menu. Pick a loco, then
add coaches one by one (LHB: EOG, SLR, AC First, 2A, 3A, 3E, Sleeper, General,
Pantry; ICF equivalents; goods wagons for freight), reorder them, save the
rake under a name, and choose it like any built-in consist.

Rules so it stays realistic (sources to be cited in the spec):
- Don't mix LHB and ICF in one passenger rake; passenger and goods never mix
- Power/brake cars at the ends (EOG/SLR) are suggested automatically
- Maximum length capped by the platform length of the chosen route and by
  the loco's hauling capacity on the steepest gradient (warning, not a block)
- Train mass, length and braking come from the per-coach figures, so the
  physics changes with the rake

Storage: localStorage, like records. Later option: share a rake as a short
code. Effort: M (UI + validation + consist plumbing); new coach *types*
(pantry, double-decker, Rajdhani livery, etc.) are separate small items (E8/E9
in `ENHANCEMENTS_PLAN.md`).

## 4. Diesel locomotives: what's available (checked 2026-12-17)

| Model | Where | Licence | Quality | Verdict |
| --- | --- | --- | --- | --- |
| WDG-4 | CadCrowd, krishna_prasanth | CC BY 4.0 (stated) | Tris, formats and texturing not visible without login | **Best free lead** — download and inspect |
| WDG-4 | Sketchfab, Alc42productions | CC BY, but the page says the model is not theirs (re-upload from GrabCAD) | Not checked (page timed out) | Licence chain unclear — use only if the GrabCAD original's licence allows it |
| WDP-4D | Sketchfab, harshadmatraniya10056 | No licence shown, not downloadable | 144k tris | Not usable |
| WDP-4D | Sketchfab, Dustycrate | CC BY | Untextured shell, no bogies | Usable only as a base for our own texturing |
| WDM-3A (ALCO) + ICF | Sketchfab, animationstudiomm | CC BY 4.0, downloadable | 76k tris, stylised | Usable for an AI/distant train; not cab-close quality |
| WDG-4G, WDP-4D, generic diesels | CGTrader / TurboSquid | Paid (~$5–$100), licences not verified | Some have cab interiors | Out: the project rule is no paid assets |
| WDM-3D | SketchUp 3D Warehouse | Not verified | Not checked | Page refused automated access |

Diesel sounds already found (in `ASSET_CREDITS.md`): CC0 Indian diesel idle
(Freesound 239021) and a CC0 WDG-4 pass-by (Wikimedia Commons).

Physics already researched: WDP-4D Co-Co, 123 t, 4,500 hp, 399 kN (IRFCA) /
429 kN (Wikipedia). A diesel needs a notch-based throttle, no regenerative
brake, engine idle/rev dynamics, and exhaust smoke.

Recommended path: (a) download the CadCrowd WDG-4 and check it in Blender;
if it's good, it becomes the first diesel (goods); (b) for a passenger diesel
(WDP-4D) build an original model in Blender from reference photos, or texture
the Dustycrate shell; (c) WDM-3A as a stylised AI train later.

## 5. Suggested order

1. T1 Ballast stones · 2. T2 Grass · 3. T3 Lineside furniture ·
4. Connect Blender and do the first lineside asset batch · 5. Rake builder ·
6. First diesel (WDG-4) with notch physics and diesel sounds ·
7. T4 More track · 8. WDP-4D / WDM-3A.

## 6. More assets: round 2 plan (2026-12-18)

**Already in the game** (don't rebuild): houses of every kind, boundary walls,
electric poles and wires, transformers, mobile towers, brick kilns, haystacks,
hand pumps, shrines, water towers, chai stalls, cows/buffalo/goats/dogs/egrets,
autos/buses/trucks/cars, level-crossing gates and gate lodges, FOBs, station
buildings, bridges, tunnels, speed and caution boards, km/gradient posts, mast
plates, relay boxes, rail/sleeper stacks, ballast heaps, trackman's huts, the
Blender colour-light signal.

**How each asset is made**
- *Blender original* (script-built like the signal, one palette material,
  instanced): anything repeated often or shaped in 3D.
- *Procedural board* (canvas atlas in `LinesideBoards.jsx`): flat signs.
- *Procedural kit* (`richScenery.js`, 0 draw calls): small props.
- Textures: Poly Haven (CC0) once its library is switched on in the Blender
  add-on; otherwise canvas-drawn. Sketchfab only with a verified CC BY licence,
  credited in `ASSET_CREDITS.md`.
- Budgets: a repeated object ≤ 2k triangles, a one-off ≤ 15k; no new draw
  call for anything repeated more than ~20 times per route (instance or merge).
- Every rule or dimension gets a source (RDSO, IRPWM, ACTM, G&SR, IRFCA) before
  it is built, or is labelled a game assumption.

**The list, best value first** (value = how often the player sees it × how
"Indian" it reads; S/M/L = effort)

| # | Asset | Why | Made as | Effort | To source first |
| --- | --- | --- | --- | --- | --- |
| A1 ✅ built 2026-12-18 | **OHE cantilever mast**: steel mast, bracket tube, registration arm, porcelain insulators, droppers | Every 60 m on every route; today they are plain boxes. The single biggest visual upgrade left | Blender, instanced (replaces the box masts in Rich) | M | RDSO OHE standard drawings / ACTM for heights and spans |
| A2 ✅ built 2026-12-18 | **OHE warning boards** (neutral section only; the "Danger 25 kV" board is not done): neutral section ("Open DJ", "Lower panto", "Raise panto", "Close DJ"), "Danger 25 kV" | Seen before every neutral section; pure Indian electric-railway look | Procedural boards (T3 atlas) | S | ACTM neutral-section board rules and spacing |
| A3 ✅ built 2026-12-18 | **Two-wheelers, cycles, tractors, bullock carts** at level crossings and on roads | Indian traffic is mostly bikes and scooters; today it is only cars, autos, buses, trucks | Blender, into the road traffic instancing | M | — (visual only) |
| A4 ✅ built 2026-12-18 | **Trackmen at work**: a gang in orange vests with tools, a lookout with flags who steps clear | Very common sight; lively | People v2 poses + small tool props | M | IRPWM protection of track workers (lookout, flags) |
| A5 ✅ built 2026-12-18 | **Track machines parked in sidings**: tamping machine, OHE tower wagon | Distinctive yellow machines in station loops | Blender, one-offs per station | M | IRFCA photos for proportions |
| A6 ✅ built 2026-12-18 | **Signal cabin / panel room** at stations | Every Indian station has one; easy | Procedural kit | S | Station layouts already in `stations.json` |
| A7 ✅ built 2026-12-18 | **Traction substation (TSS) / switching posts** beside some stations | Fenced yard with transformers and gantries along electrified lines | Blender, one-off | M | ACTM: TSS spacing (~40–60 km) — so only on some routes |
| A8 | **Container flats (BLC) with containers** in yards and as AI freight | Freight variety; containers are everywhere | Blender | M | BLC dimensions (RDSO) |
| A9 | **Semaphore signal** | Old-line nostalgia; only fits non-electrified or secondary lines, so few places use it today | Blender | S | G&SR semaphore aspects |
| A10 ✅ built 2026-12-18 | **Cess drains, culverts and small bridges** with parapets | Breaks up long plain stretches | Procedural (terrain + kit) | S | IRPWM drainage |
| A11 ✅ built 2026-12-18 | **Litter and garbage heaps** near urban stretches and stations | Honest Indian look; cheap | Procedural kit | S | — (visual only) |
| A12 ✅ built 2026-12-18 | **Hoardings and painted wall ads** along the line | Already have wall ads; add roadside hoardings with generic text | Procedural kit + sign atlas | S | Generic text only, no brands |

**Suggested order:** A2 (quick win) → A1 (biggest win) → A3 → A6 → A4 → A5 →
A12 → A11 → A10 → A8 → A7 → A9. One asset per approval, as always.

**Owner actions that would help:** switch on Poly Haven in the Blender MCP
add-on (free CC0 textures and HDRIs) and, for the diesel, download the
CadCrowd WDG-4 (free account).

### A2 neutral-section boards: sources and assumptions

- 500 m and 250 m warning boards before a neutral section: ACTM Vol I, clause 10225.
- OPEN DJ board on the mast before it, CLOSE DJ after it, a separate CLOSE DJ for EMUs:
  ACTM Vol II (drawing ETI/OHE/G/02161 sheet 3); CAMTECH neutral-section module.
- Siting on straight, level track, away from stop signals (preferably ~1600 m) and level
  crossings: ACTM Vol II.
- The official ACTM page on indianrailways.gov.in returned 404 on 2026-12-18; these points come
  from copies of the manual and the CAMTECH module found by search, not read in full.
- **Game assumptions:** one neutral section per route at most; 40 m dead length; OPEN/CLOSE DJ
  30 m from its ends and on posts beside the masts; the EMU board 270 m after; the look (yellow,
  black Hindi + English lettering); the route must be straight and level within ±80 m (so the
  all-gradient Bhor Ghat has none).

### A1 OHE cantilever mast: sources and assumptions

- Shape: broad-flange-beam (BFB, H-section) steel mast on a concrete foundation; a tubular
  cantilever (inclined bracket tube + stay tube) on porcelain insulators; catenary clamp on the
  bracket; drop bracket, register arm and steady arm holding the contact wire. BFB masts of
  9–9.5 m and the register/steady-arm parts appear in OHE training material (slides from IR/metro
  engineers found by search, not an RDSO drawing).
- Contact wire 5.5 m above rail and 1.2 m system height are the game's existing values (sources
  disagree: 5.5–5.6 m height, 0.9 or 1.4 m encumbrance), kept so the wires do not move.
- **Game assumptions:** the mast stands 3.6 m from the track centre (the game's existing value;
  the nominal implantation found is 2.5 m from the mast face), one cantilever design everywhere,
  no stagger (the wires run straight above the track), tube sizes about 40–50 mm.

### A4, A5, A11: assumptions

- A4: no Indian Railways source was found for lookout rules; the orange clothing, gang size, 3–6 km
  spacing, the lookout 150 m back with a red and a green flag, and the ballast basket are game assumptions.
- A5: generic tamping machine and OHE tower car (no maker's design copied); lengths ~24.8 m and ~18.9 m,
  liveries (yellow; ivory with maroon) and where they park are game assumptions.
- A11: where and how much litter is a game assumption.

### A3, A6, A7, A10, A12: sources and assumptions (built 2026-12-18)

- A3 road users (Rich scenery only; Classic keeps its fleet exactly): scooters with a pillion, bicycles,
  cycle-rickshaws and bullock carts join the road traffic. Bicycles, rickshaws and carts ride at the kerb and
  faster traffic passes them (`kerb` in `simulation/roadTraffic.js`, tested); they still stop at closed gates.
  The traffic mix (`richWeight`) is a game assumption.
- A6 signal cabins: a two-storey cabin at each end of a station with loop lines. Cabins named "A" and "B" at
  the two ends of a yard appear in IR station working rules, e.g. East Coast Railway's
  [Waltair yard A/B cabins](https://eastcoastrail.indianrailways.gov.in/uploads/files/1719289727420-WMY_A_B_CABIN06062024.pdf)
  and [Bacheli "A" cabin](https://eastcoastrail.indianrailways.gov.in/uploads/files/1719289052864-BCHL_A_CABIN.pdf);
  photos: [IRFCA signal cabins](https://irfca.org/gallery/Stations/signals). Distance from the platform end
  (70–160 m), look and size are game assumptions; the name board carries no lettering yet.
- A7 traction power: the AC Traction Manual puts the sectioning and paralleling post (SP) midway between
  feeding posts at the neutral section ([ACTM Vol II copy](https://www.scribd.com/document/618190755/ACTM-Vol-II-Part-III)),
  so the SP stands beside the A2 neutral section. One traction substation (TSS) with a feeding post per route,
  250–500 m beyond a station: which station, yard sizes and equipment layout are game assumptions (TSS
  spacing could not be confirmed from an official source).
- A10 drains: pipe culverts with headwalls where the line is on a bank over 0.6 m (only Konkan and Pamban have
  such banks; at most one per 0.6–1.2 km), and concrete-lined side drains (60–220 m) on level ground in towns
  and on station approaches. All placement is a game assumption.
- A12 hoardings: in towns, set back at least their height + 3 m from the track centre, the clearance quoted in
  a 2001 court record after a hoarding fell on the track at Guindy ([Indian Kanoon](https://future.indiankanoon.org/doc/192778061/));
  turned ~35° towards the trains approaching on that side (assumption). Generic artwork from the wall-ad tiles, no brands.
- Cost: cabins, hoardings, drains, culverts and power yards merge into the near scenery kits (0 draw calls).
  A3 adds one instanced mesh per new road-user type in view (up to +5 draw calls; 690–920 triangles each).

## 7. Realistic trees (2026-12-19: TR1, TR3, TR5 built; TR2, TR4, TR6 not built)

**Today:** every tree is a few low-poly balls (`ico` shapes) on a bent rod (`world/models/plants.js`: peepal, banyan,
mango, neem, areca, palmyra, banana, bamboo, scrub). They are merged into the rich-scenery patches, so they cost no
extra draw calls, but up close they read as green blobs: no gaps in the crown, no branches, flat colour.

| # | Step | What changes | Cost |
|---|---|---|---|
| TR1 ✅ | **Shaded crowns** | Darker underside and inner clumps, lighter sunlit tops (vertex colour), crowns built around 3–5 visible forked branches instead of one ball cluster | 0 draw calls; a few % more triangles |
| TR2 | **Leaf cards** | Each crown clump gets crossed, alpha-cut leaf cards (a leaf-spray tile painted on the existing scenery atlas; `alphaTest` on the atlas material, other tiles stay opaque), so light shows through gaps and edges look leafy | 0 draw calls if it stays in the one atlas material; must re-measure fill-rate on Low |
| TR3 ✅ | **Right trees in the right place** | Add the common lineside species: eucalyptus rows (plains), gulmohar (red flowers, towns), babool/prosopis (dry areas), sal (east), better coconut fronds (coast). Each needs a source for where it grows, else labelled a game assumption | 0 draw calls |
| TR4 | **Far impostors** | Trees beyond ~250 m become 2 crossed quads with a painted picture of the same tree, so forests can be denser for fewer triangles | Fewer triangles; maybe +1 draw call |
| TR5 ✅ | **Wind** | A gentle sway of crowns and palm fronds in the shader, stronger at the top; stops at Ultra Low | GPU only, 0 draw calls |
| TR6 | **Hero trees (Blender)** | A detailed peepal with its brick chabutra and a banyan for big stations and villages | 1 draw call per model in view |

**Built 2026-12-19 (`world/models/plants.js`, `richScenery.js` §13, `sceneryAtlas.js`):**
- TR1: peepal, banyan, mango, neem and scrub crowns are built round forked limbs (`branchyCrown`): a dark inner
  heart, clumps lighter towards the top, two sunlit top clumps. Banyans have three trunks and hanging aerial roots.
- TR3: one in five mango is a gulmohar (scarlet flower clusters on top); one in three neem is a eucalyptus (tall pale
  trunk, open grey-green crown); half the areca palms are coconuts (curved trunk, 14 drooping fronds); scrub is a
  babool umbrella. Every classic round tree left after the regional pass now becomes a species from the biome's mix
  and every classic tall tree a eucalyptus (own random stream 9701), so no lollipop trees remain in Rich scenery.
- The old builders still run invisibly to use up the shared random numbers, so nothing else in the world moves;
  checked over all plant kinds and 59 seeds (0 mismatches). Average triangles per tree 164 → 467.
- TR5: leaves (the LEAVES atlas tile) sway a few cm in the kit material's vertex shader (`kitWind`, advanced in
  Scenery.jsx); GPU only. Ultra Low uses Classic scenery, so it has no sway.
- Cost on Low (cab / bird view, same spots): Howrah–Bandel 115→112 / 115→113 draw calls, +22k / +4k triangles;
  Konkan 77→72 / 70→70, +11k / +7k; Delhi 111→105 / 105→102, +15k / +21k. Draw calls fall because the classic
  instanced trees are gone. FPS on weak hardware not measured.
- Game assumptions: the species shares and shapes are from general observation of Indian lineside planting, not a
  railway source.

Rules: Rich scenery only (Classic keeps today's trees exactly), screenshots on Medium before and after each step,
FPS checked on Low. Suggested order: TR1, TR2, TR3, TR4, TR5, TR6.

## Sources used so far

- Ballast size 25–65 mm: RDSO IRS-GE-1 (track ballast specification).
- Km and gradient posts (RCC, at right angles to the track on the cess, black
  on white) and kilometrage on OHE structure posts: IRPWM 2020, para 643
  (https://www.nfrlyconstruction.org/nfrcon/upload/Manuals/02042023-10_141_NEWIRPWM.pdf_203600075.pdf).
- Game assumptions (not from a source): km numbers count from the route start;
  mast plate style and "km/serial" numbering; gradient-post artwork; spacing of
  rail/sleeper stacks, ballast heaps and trackman's huts; verge grass density.
