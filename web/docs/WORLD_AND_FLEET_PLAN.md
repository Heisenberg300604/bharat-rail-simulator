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

## Sources used so far

- Ballast size 25–65 mm: RDSO IRS-GE-1 (track ballast specification).
- Km and gradient posts (RCC, at right angles to the track on the cess, black
  on white) and kilometrage on OHE structure posts: IRPWM 2020, para 643
  (https://www.nfrlyconstruction.org/nfrcon/upload/Manuals/02042023-10_141_NEWIRPWM.pdf_203600075.pdf).
- Game assumptions (not from a source): km numbers count from the route start;
  mast plate style and "km/serial" numbering; gradient-post artwork; spacing of
  rail/sleeper stacks, ballast heaps and trackman's huts; verge grass density.
