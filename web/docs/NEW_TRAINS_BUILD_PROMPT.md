# PROMPT — Build the Vande Bharat and Amrit Bharat trains for Bharat Rail Simulator (WEB)

Copy everything below the line into a fresh Claude Code session opened at the repo root (`bharat-rail-simulator/`).
Prerequisite (owner does this once): Blender open, the "MCP for Blender" add-on updated and its server started (see §0).
**Target: the web game in `web/` only.** Not `desktop/`, not `mobile/`.

---

## ROLE AND GOAL

You are a senior technical artist + gameplay engineer working on **Bharat Rail Simulator (web)**, a browser Indian-railways driving sim (React 19 + Three.js + React Three Fiber, Vite, deployed on Cloudflare/Vercel). Add **two new, accurate, game-ready trains**, modelled in **Blender through the Blender MCP**, exported as GLB, and integrated into the web game without breaking anything:

1. **Vande Bharat** — the semi-high-speed, aerodynamic, self-propelled EMU trainset (originally "Train 18", built by ICF Chennai; now VB 1.0 / 2.0 and newer variants). Chair-car trainset, distributed traction, a driving cab at **both** ends, no locomotive.
2. **Amrit Bharat Express** — the non-AC push-pull express: a **locomotive at each end** (CLW-converted aerodynamic WAP-5 / WAP-7 — verify) hauling a ~22-coach LHB-based rake (sleeper, unreserved, luggage/guard coaches), in the Amrit Bharat livery. (The owner wrote "Amrit Bharat train model m"; treat that as "Amrit Bharat train model". Confirm in your spec sheet if you read it differently.)

The owner wants the models to **look right and be recognisable to Indian rail fans**, and the game must **stay at 60 FPS on weak hardware and cheap to serve** (§3).

## 0. PRE-FLIGHT (do this first, before anything else)

1. Read, in this order: `web/CLAUDE.md` (the whole file; it is the project contract), `web/WEB_MVP_SPEC.MD` (the spec that governs the project), `web/docs/ASSET_CREDITS.md` (how assets are credited; see the "Blue ICF coach" and "LHB coach, owner's model" sections as the template for original Blender work), and skim `web/docs/ENHANCEMENTS_PLAN.md` (the owner's approve-each-feature process).
2. Call the Blender MCP tools `get_addon_status` and `get_scene_info`.
   - If it cannot connect, **stop and tell the owner the exact fix**: run `uvx mcp-for-blender install-addon`, then in Blender → Preferences → Add-ons disable/re-enable "Interface: MCP for Blender" (or restart Blender) and press **Start MCP Server** in the 3D-viewport sidebar. (At the time of writing the add-on on disk was reported **outdated, expected protocol 22**, Blender 5.3.) Do not fall back to other 3D tools silently.
   - Note which libraries/generators are on. Never call a paid tool (`generate_3d`, `generate_image`, `generate_video`, `render_cloud`, `generate_gaussian_world`) without asking the owner first; say what it costs.
3. **Work only in `web/`.** Ignore `desktop/`, `mobile/`, and the root `MVP_SPEC.md`/`README.md` (an abandoned Unreal version). JavaScript, not TypeScript. No paid assets or services.

## 1. WORKING AGREEMENT (from the owner and `web/CLAUDE.md` — follow exactly)

- The owner is a beginner in game dev: explain plainly, small verifiable steps.
- **Ask-before-build:** the work is split into the phases in §7. At the end of each phase, show the result and **wait for the owner's yes/no** before the next. Describe what you will build before building it. Never start the next feature without approval.
- **BLENDER REVIEW GATE (mandatory, every model):** after you finish modelling a part (a nose/cab, an intermediate car, a loco, a coach), **do NOT export it and do NOT touch the game.** Leave the finished model **open and visible in the owner's live Blender** and show it to them (see §4 "Review gate"). Then **stop and wait for the owner's explicit approval** ("approved" / "go ahead"). If the owner asks for changes, fix them in Blender, show again, and wait again. Only after approval do you export the GLB, run the optimiser and integrate into the game.
- **Sourced realism:** every real-world number (dimensions, mass, power, speed, coach counts, livery colours) must cite a source (Indian Railways/PIB/RDSO/ICF/CLW document, IRFCA, Railway Gazette, Wikipedia as a last resort). Anything you could not source is a **labelled game assumption**. Never invent a URL or licence.
- **Visual verification:** screenshot every visual change (Blender `look` for the model; the running web game for integration, using the built-in browser pane) and show it. Don't claim anything looks right or works unless you saw it. Keep menus uncluttered (modals, not walls of buttons) if you add any picker UI.
- **Additive only:** existing locos, coaches, consists, routes, audio and defaults must behave exactly as today. New trains sit behind new ids; new systems go behind a setting that defaults to today's behaviour; settings are validated on load (`brs-settings`).
- Update `web/CLAUDE.md` in the same turn as any change it describes (its §9 rule), and `web/docs/ASSET_CREDITS.md` **before** any asset is added.
- `npm test` (177+ tests) and `npm run build` (run from `web/`) must pass before you claim a phase done. **Work straight on `main` as the owner does, but do not commit or push unless the owner asks** (pushing `main` deploys the live site).

## 2. RESEARCH PHASE (deliverable: spec sheets + reference boards; no modelling yet)

Use WebSearch/WebFetch and the browser tools. For **each** train produce `web/docs/train-research/<train>-spec.md` containing:

**A. Hard facts (each with a citation, conflicts shown side by side):**
- Vande Bharat: variants in service (VB 1.0, VB 2.0, 8/16/20-car, the Sleeper trainset); car body length (sources conflict: ~22.4 m vs 24 m coupler-to-coupler; resolve from an ICF/RDSO/PIB document), width (~3.24 m), height (~4.14 m), floor height, bogie centres, wheel diameter, gangway width, window layout per car type (driving trailer car DTC, motor car MC, trailer car TC, executive chair car), pantograph car positions, which cars are motorised, mass, power (~8,128 kW VB 1.0 16-car; ~6,720 kW VB 2.0; verify), design/service speed (180 / 160 km/h; verify), nose shape (the "bullet" nose, nose cone, headlamp cluster, the central gangway shutter at the nose), door type (plug/sliding), and **all liveries** (original white-and-blue, orange/saffron-and-white, grey, the Sleeper variant) with approximate hex colours read from photos.
- Amrit Bharat: rake composition (reported 22 coaches: 12 sleeper + 8 unreserved + 2 luggage/guard, but a newer "3.0" variant reportedly adds AC classes; resolve), which loco class pulls/pushes it (WAP-5 vs WAP-7), the **modified aerodynamic loco cab** (shape, headlamp, livery), coach type (LHB; dimensions already in the game: 23.54 m body), what is visually different from a standard LHB (end wall, gangway, colours, signage), and the livery (colours, stripes, text).
- For both: the **end treatment** (buffers vs semi-permanent coupler vs CBC), which ends have cabs, headlight/marker/tail-light positions and colours.

**B. Reference board — GATHER AS MANY IMAGES AS POSSIBLE.** The owner explicitly wants an exhaustive image collection; treat this as a core deliverable, not a side task. **The owner authorises you to download reference images** (jpg/png/webp, each ≤ ~8 MB, no videos, no executables, no archives) into `web/docs/train-refs/<train>/<view>/` (e.g. `front/`, `side/`, `three-quarter/`, `rear/`, `roof/`, `underframe-bogie/`, `door-gangway/`, `cab-exterior/`, `cab-interior/`, `interior-seating/`, `livery-variants/`, `blueprints-diagrams/`). Rules:
- **Search wide, in many passes:** Wikimedia Commons (best: clear licences, many angles; use its category pages for "Vande Bharat Express", "Train 18", "Vande Bharat Sleeper", "Amrit Bharat Express", "WAP-5", "WAP-7", "LHB coaches"), PIB / Indian Railways / ICF / CLW / BEML / Medha press images, Railway Gazette, IRFCA, Flickr (CC-licensed only), railfan photo sites, news photo galleries, manufacturer brochures and tender/spec PDFs (these contain dimensioned side/plan drawings — gold for modelling), Sketchfab/Poly pages **for viewing only**. Use both the web-search tool and the browser tools, and run searches per variant (original white-blue, orange-white, grey, Sleeper, 8-car, 20-car) and per view.
- **Target ≥ 40 images per train, more if available**, with every view in the list above covered by at least 3 images. Prefer high resolution, level, un-cropped, straight side-on and front-on shots (best for measuring), then ¾ shots (best for the nose and window/door rhythm), then close-ups (headlamps, pantograph, door, gangway, bogie, skirt, wiper, coupler/buffer, nose-cone shutter, lettering and logos).
- Download politely (a few seconds between requests, a generic descriptive User-Agent, no personal data), respect `robots.txt`/site terms, never bypass logins/paywalls/CAPTCHAs, never bulk-scrape a site that forbids it (link instead).
- **Log every image in `INDEX.md`:** file name, page URL, image URL, creator/photographer, licence, resolution, view type, variant/livery, and a one-line note of what it is useful for (e.g. "true side-on, measure window pitch"). Images you could not download are still listed as links.
- **Reference images are for modelling reference only — never use a photo as a texture in the game, never put them under `web/public/` (they must never ship or be served), and do not commit them** (ask the owner whether to add `web/docs/train-refs/` to `.gitignore`; default yes) unless their licence clearly allows redistribution.
- **Look at every image yourself** (Read tool for local files / browser), discard duplicates and low-quality ones, and write a short "what I learned" note per train (nose profile, window count and pitch, door position, livery stripe geometry, roof equipment). Measure proportions from true side/front images against a known length (car length, wheel diameter, door height) and record the scale you used.
- Make a **contact sheet** (`<train>-contact-sheet.html` or `.png`) of the best 12–20 images per train so the owner can review the board at a glance, and show it before moving on.

**C. Build sheet:** a table of the exact numbers you will model to, and a list of every game assumption.

**C2. Re-use the board throughout the build:** put the best front/side/top reference images behind the model as Blender background/reference images (via `execute_blender_code`, orthographic cameras) and compare with `look` after each stage.

**Stop here and present the spec sheets, image counts per view, contact sheets and a short list of design decisions for the owner to approve** (livery choices, which variants to include, car counts, level of detail).

## 3. GAME CONSTRAINTS YOU MUST DESIGN TO

Verified from the code on 2026-12-17; re-verify line references before relying on them. File paths are under `web/`.

**Performance (CLAUDE.md §2.5 — owner, 2026-12-09: the game must run at 60 FPS on any hardware):**
- The Low preset must stay 58+ FPS; the whole train is ~15 draw calls today and the scene 46–88. **State the draw-call and triangle cost of everything you add**, measure with `window.__BRS__.stats()` (dev console) and report before/after honestly ("not measured" if you could not).
- Presets are `ultraLow`, `low`, `medium`, `high` (`QUALITY_PRESETS` in `src/game/config/gameConfig.js`). On **`ultraLow` `coachModelLod: 0` means procedural coaches only**, so **the procedural stand-in must itself be recognisably a Vande Bharat / Amrit Bharat** (silhouette, nose, livery stripes, window band), not a grey box. Performance switches may change the look on lower presets, but state it.
- Reference budget: `lhb-red.glb` 63.6k tris, `icf-blue.glb` 76.5k tris; locos 1.7–2.9 MB. A GLB coach body is drawn only within `COACH_MODEL_LOD_M` = 150 m of the camera (per-model `lodM`; the heavy ICF uses 100 m), the procedural body beyond (and as fallback), built in `world/models/trainModels.js` / `coaches.js` with `ModelBuilder`; GLB coaches are packed into the first instance slots and `mesh.count` is set (`glbSlots` in `Train.jsx`): **never hide a heavy mesh by zero-scaling it.** Do the same for the new trains.
- A 16-car Vande Bharat is ~384 m long, so many cars are on screen at once. Propose and justify budgets **before** modelling (e.g. cab car ≤ ~60k tris, intermediate car ≤ ~25k tris, all intermediate cars sharing **one** GLB, instanced). Bake detail into normal/AO maps rather than geometry. Delete unseen geometry.
- `loadMergedModel` (`src/game/world/models/loadGlbModel.js`) **merges meshes sharing a material into one draw call**, so **≤ 8 materials per GLB** (aim for 5–6: paint, band/paint2, dark body/underframe, glass, lamp, rubber/gangway, metal). No transmission or clearcoat extensions; glass is a plain alpha-blended material.

**CDN / bandwidth budget (CLAUDE.md §5 "CDN budget" — the live site is on a capped host, this is a hard rule):**
- Keep each GLB small: existing models are 0.3–2.9 MB. Target **≤ 2 MB per model, ≤ ~6 MB total new download**, textures **WebP, ≤ 2048 px (1024 where possible)**, geometry **meshopt**-compressed. Report the final size of every file.
- Fetch only through `assetUrl()` (versioned `?v=` URLs, cached 1 year). **Never HEAD-probe a file.** Every model download waits for `whenLoadAllowed()` (`state/loadGate.js`). The player's own loco and coaches load at once; a model used only by other/AI trains or the station building loads when within `MODEL_LOAD_RADIUS_M` (`gameConfig.js`). Wrap every load (load + `warmModel` + setState) in `trackLoad(...)` (`state/loadSettle.js`) so the loading screen waits. Never unload; never set React state per frame for model needs (`useStickyKeys`, a ~1 s timer).
- The build hashes every asset and makes a `.glb.gz` copy automatically (`assetGzUrl`): **do not hand-make `.gz` files and never remove the plain `.glb`**.

**Model contract (what `loadMergedModel` expects; the "WAP-7 convention"):**
- Real-world **metres**, 1 Blender unit = 1 m, apply all transforms and modifiers, no animations/cameras/lights. Output: **length along the model's z, centred, wheels at y = 0, meshopt + WebP.**
- Game vehicle frame: **x = forward, y = up with 0 = rail head top, z = right.** The loader is called with `forwardAxis: 'z'`: **the GLB's +Z is the direction of travel**, rotated onto +x. In Blender (Z-up) with glTF "+Y Up" export this means **the nose points to Blender −Y**. *Verify this empirically* with a small export/import test before modelling the whole thing; don't trust this sentence.
- The loader re-centres on the bounding box (x/z) and drops the lowest point onto the rail, so wheel flanges end up on the rail (existing models use `treadDrop` ≈ 0.028). **Keep the model symmetric about its centre** (include coupler/buffer geometry symmetrically) or it shifts relative to the bogie points.
- Coaches with openable doors/foldable berths use node-name conventions that the loader separates (`separate: /^(Door_|Berth_M_)/`): **`Door_FL, Door_FR, Door_RL, Door_RR`** (named in the **game frame**) and **`Berth_M_<bay>_<a|b>`**. See `web/incoming-models/process-lhb-red.mjs` for how the existing LHB was processed (it renames nodes, strips decals/collision hulls and clearcoat/transmission, drops the unused second UV set, then `join`s by material and meshopt-compresses).
- Models either bring their own bogies/wheels (`ownRunningGear: true` for locos; coach `model` entries in `COACH_TYPES`/`COACH_MODELS` hide the procedural gear) or leave the underframe empty and let the game attach its procedural bogies via `bogieSpacing`, `axleOffsets`, `wheelRadius`. **Prefer leaving bogies to the game for intermediate cars** (cheaper); model real bogies only where visually distinctive.
- Couplers: after adding a model, **measure `couplerReach`** (how far couplers/buffers reach past `length`) and set it in `LOCOMOTIVES`/`COACH_TYPES`; `firstCoachGap()` uses it so there is no gap/overlap. Locos may set `length` (formation uses it).
- Livery recolouring is per material in `gameConfig.js` (`LIVERIES` paint/paint2, `COACH_MODELS[...].recolour / swap`) and `world/models/coachLiveries.js` + `liveryArt.js` (painted artwork, built lazily on first use — never enumerate `getCoachVariants` values). **Model the body in base colours with separate named materials for the colours that vary between liveries**, so variants (white-blue vs orange-white Vande Bharat) are a config entry, not a second GLB.
- Lamps: `measureLampAnchors(parts, {headY, markerY, markerZ})` finds head/marker lamps by height (defaults 4.05 / 2.35 / ±1.05 m for the WAP-7). The Vande Bharat nose is lower and differently shaped: pass correct values or extend the helper **additively**.
- Processing scripts (`web/incoming-models/process-*.mjs`) use `@gltf-transform/*` and `meshoptimizer`; these are **not** in `web/package.json`. Ask the owner how they run them (or whether to install them in a throw-away folder) before running anything that installs packages. Do not add runtime dependencies to the game.

**Simulation/architecture facts you must handle (the hard part):**
- The game today = **one locomotive + N coaches** (`LOCOMOTIVES`, `CONSISTS`, `COACH_TYPES`, `FORMATION`, `firstCoachGap`, `locoLength`; `buildVehicleList` in `src/game/components/Train/Train.jsx` ~L203; GLB loads ~L581 (loco), ~L616 (stock), ~L677 (separate doors/berths); `warmModel` ~L85). Physics is in the pure `simulation/trainSimulation.js`, with figures from `LOCOMOTIVES[id].physics` (`loco.massT/axles`, `startingTE_kN`, `power_kW`, `regenMax_kN`, `locoMaxKmh`, `teRamp_kNps`).
- **Amrit Bharat fits the existing model:** a loco + an LHB-type consist. The `wap5` entry already exists in `LOCOMOTIVES` with `standIn: true` and physics (Bo-Bo, 78 t, 258 kN, 4,474 kW, 160 km/h; re-verify); **remove `standIn` when `wap5.glb` is added** (nothing probes for the file). New part: the **second loco at the rear** (push-pull). Propose how to render it (a reversed `kind: 'locomotive'` vehicle using `reverseHeading`; physics unchanged apart from mass) without altering single-loco trains.
- **Vande Bharat does not fit directly** (EMU, no loco, cabs at both ends, power spread along the train). **Before writing code, read `Train.jsx`, `components/Train/CabInterior.jsx`, `cabDisplays.js`, `simulation/trainSimulation.js`, `gameConfig.js`, `journeyManager.js`, `aiTraffic.js`, and the audio traction hooks, and propose the smallest additive design**, e.g.: a trainset = a "loco" entry whose model is the front cab car + a consist of `vb` intermediate cars + a mirrored rear cab car; physics from sourced traction figures; the player's cab view at the front; AI trains reversing end-for-end with `reverseHeading`. Present options with trade-offs (config vs code changes, risk to existing trains, test plan) and **wait for the owner to choose.**
- The existing `CabInterior` is the WAP-7/WAG-9 cab (sources in ASSET_CREDITS); a Vande Bharat cab is a new cab behind a loco id, never a change to the existing one.
- Keep `simulation/` and `audio/` logic **pure** (no Three.js/React imports) and unit-tested (`node --test`); add tests for any new pure logic (consist length, coupling gap, mass/physics lookup). Prefer extending `gameConfig.js` over hard-coding numbers in components.
- **Shared data with the mobile port:** `web/scripts/export-shared.mjs`, `shared/` and golden tests derive from game config/simulation. Do **not** edit `shared/` or `mobile/`; run `npm test` and tell the owner if your config change affects any exported/golden data.
- Locos with no GLB stay hidden unless `settings.showStandIns`; mirror that for any partly finished asset.

## 4. BLENDER MCP WORKFLOW (how to build the models)

- Build **procedurally with `execute_blender_code`** (bpy), from reference-measured numbers: original work, licence-safe, matches how the owner's `icf-blue.glb` and `lhb-red.glb` were made. Keep, per model, a folder **`web/incoming-models/<name>/`** (that is where source models and `process-*.mjs` live) containing the **re-runnable generator script** (`<name>.py`, parameters at the top: lengths, widths, window counts, nose profile), the working scene `<name>.blend`, the raw export, and `process-<name>.mjs`. A reviewer must be able to regenerate the GLB.
- Do **not** use `generate_3d` for the trains (unknown licence/quality, bad topology, one blob). `search_assets`/`import_asset` only as *reference* or for tiny props; if anything imported ends up in a shipped GLB, record URL, creator, licence, format and triangle count in `ASSET_CREDITS.md` and a `-LICENSE.txt` first. Only CC0/CC-BY; no "Standard" Sketchfab licences.
- Build order per train: (1) blockout to real dimensions + a size check via `get_scene_info` (`size`) → `look` from front/side/top vs the reference; (2) nose/cab shape (this is what makes it recognisable: spend effort here); (3) body shell with window/door cut-ins and recessed doors; (4) roof gear (pantograph, AC units, covers), underframe boxes, skirts, gangway; (5) lights, wipers, couplers/buffers; (6) materials and a baked AO/normal pass if useful; (7) cleanup: no n-gons in curved areas, no hidden/interior faces, weld, delete unseen geometry, check normals (`get_scene_info` topology field).
- Use `look` constantly (front, side, ¾, top, nose close-ups); compare with the reference images; **fix and re-look until it matches**. Keep `look max_size` small to save context.
- **Review gate (after each model, before any export):**
  1. Clean the scene so only the finished model is visible (hide reference planes/helpers); set the viewport to Material Preview with neutral light; place the model on a simple ground plane with rails for scale.
  2. Leave Blender open on the model, framed, so the owner can orbit it themselves; tell them it is ready to inspect in Blender.
  3. Also post `look` screenshots in chat: front, side, rear, ¾ front, ¾ rear, top, a roof close-up and a nose close-up, each next to the matching reference photo where possible. Report real dimensions (from `get_scene_info` size) against the build sheet, the triangle count and the material count.
  4. Save the `.blend` (`web/incoming-models/<name>/<name>.blend`) and say where it is.
  5. **STOP and ask: "Approve this model, or what should I change?"** Do not export, optimise, add anything to `web/public/assets/`, or edit game code until the owner says yes.
- Materials: Principled BSDF, named by purpose (`VB_Paint_Base`, `VB_Paint_Band`, `VB_Body_Dark`, `VB_Glass`, `VB_Lamp`, `VB_Rubber`…), colours as base-colour factors from the livery research; textures only where needed (decals/lettering baked into one atlas). Fleet numbers/real logos: avoid or use generic marks (the WAP-7 texture's real fleet numbers are already an open question in ASSET_CREDITS).
- Export (only after approval): glTF Binary (.glb), +Y up, apply modifiers, **no** cameras/lights/animation, materials exported, one UV set. Run the optimiser (`process-<name>.mjs`: meshopt, WebP textures, ≤ 2048 px) and place the result in `web/public/assets/models/locomotive/` or `.../stock/`. Report final size and triangle count. Never use `render_cloud`.
- If a Blender call fails or Blender disconnects, report it plainly and retry the step; never pretend a model exists.

## 5. WHAT TO BUILD (scope)

**Vande Bharat** (default: the 16-car VB with white/blue and orange/white liveries; ask about 8/20-car and the Sleeper variant):
- `vb-cab` end car (driving trailer car): full nose, large windscreen, headlamp cluster, nose-cone shutter, side windows, doors, gangway at the inner end; the **second nose** comes from reusing/mirroring the same GLB for the rear.
- `vb-mid` intermediate car(s) (chair car; motor vs trailer car only if visibly different, e.g. the car with roof pantograph/equipment): shared GLB, the characteristic window band, plug doors, smooth gangway/skirts.
- A **procedural LOD stand-in** for each (`buildVbProxy` etc., a few hundred tris, in `trainModels.js`/`coaches.js`) that is also what `ultraLow` shows, so it must carry the livery stripes and nose silhouette.
- Cab: a believable player cab (windscreen frame, driver desk, display, controls) — Phase 4.

**Amrit Bharat:**
- Aerodynamic push-pull **loco** GLB (`wap5.glb` and/or an Amrit Bharat-liveried variant) sized to the real class (verify length) with the modified cab; `LOCOMOTIVES` entry with sourced physics.
- The **Amrit Bharat coach** livery on the existing LHB body first (`COACH_MODELS` `recolour/swap` + `liveryArt.js`, zero new geometry); model new coach geometry (end coach with guard/luggage compartment, sleeper vs unreserved window patterns) only if `lhb-red.glb` cannot be made to read as Amrit Bharat. Justify with images.
- A `CONSISTS` entry (22 coaches or the sourced composition; game consists are `count: 8` today, so discuss the longer rake's effect on platform lengths, `FORMATION`, route length, draw calls and the bandwidth/CPU cost before choosing a count; consider an option for a shorter rake).

## 6. FILES YOU MAY CREATE/CHANGE (state which you will touch before touching)

New: `web/public/assets/models/locomotive/*.glb` and `web/public/assets/models/stock/*.glb`, **a `<name>-LICENSE.txt` next to each**, a new section per model in `web/docs/ASSET_CREDITS.md`; `web/incoming-models/<name>/*` (generator, `.blend`, raw export, `process-<name>.mjs`); `web/docs/train-research/*`; `web/docs/train-refs/*` (not committed unless the owner agrees).
Changed (additively): `src/game/config/gameConfig.js` (new `LOCOMOTIVES`/`CONSISTS`/`COACH_TYPES`/`COACH_MODELS`/`LIVERIES` entries), `src/game/world/models/trainModels.js` (+ stand-ins), `coaches.js`, `coachLiveries.js`, `liveryArt.js`, `src/game/components/Train/Train.jsx` (minimal hooks), `CabInterior.jsx` (new cab behind a loco id), `web/CLAUDE.md`, picker UI (`src/ui/StartScreen.jsx`/`SettingsPanel.jsx`) only if needed.
Ask before touching `simulation/` beyond reading figures, anything in `audio/`, `vite.config.js`, `package.json`, `shared/`, `mobile/`, `desktop/`.

## 7. PHASES (stop for the owner's yes/no after each)

0. **Pre-flight + architecture proposal** (§0, §3 Vande Bharat design options). Output: Blender connected, a one-page plan, the chosen design. No assets yet.
1. **Research** (§2). Output: spec sheets, reference boards, contact sheets, approved decisions.
2. **Amrit Bharat — easiest first:** (a) livery on existing LHB + `CONSISTS`/`LOCOMOTIVES` entries (no new geometry) → show in-game screenshots → wait for approval; (b) model the new aerodynamic loco **in Blender → REVIEW GATE (§4): show it in Blender, wait for approval** → only then export, optimise and integrate → in-game screenshots → wait for approval.
3. **Vande Bharat exterior:** in Blender: blockout → nose/cab → **REVIEW GATE for the cab car** → intermediate car → **REVIEW GATE for the intermediate car** → assemble a short train (cab + 2 mid + cab) for a full-length look → **REVIEW GATE for the assembled train**. Only after the owner approves each: export → procedural stand-in → integrate as a trainset → in-game screenshots (platform, chase and cab cameras, at least one route, and `ultraLow` to check the stand-in) → wait for approval.
4. **Cabs and interiors** (player's cab view; chair-car interior via `CoachInterior`): model in Blender → **REVIEW GATE** → approval → export and integrate.
5. **Polish and verification:** draw calls/triangles/frame time per preset (`window.__BRS__.stats()`; Low must hold 58+ FPS; state the numbers honestly), file sizes vs the CDN budget, `npm test`, `npm run build`, update `web/CLAUDE.md` (file map, §6 known gaps, loco/consist lists, test count) and `ASSET_CREDITS.md`. List what was **not** verified (e.g. real weak hardware). Do not commit/push until the owner says so.

## 8. DEFINITION OF DONE (per phase and overall)

- The owner has seen each model in Blender and approved it **before** it was exported or put in the game.
- Reference-vs-model comparison images shown (front, side, ¾) and the owner agrees it is recognisable.
- Real dimensions match the build sheet within ±2%; every number is cited or marked "game assumption".
- The GLB loads through `loadMergedModel`, faces the right way, sits on the rail at the right height, couples with no gap/overlap (`firstCoachGap`/`couplerReach`), looks right on bends, lights work, livery swaps work, door/berth node conventions respected where used, and the procedural stand-in looks right on `ultraLow`.
- Existing trains render and drive exactly as before (spot-check WAP-7 + LHB and a freight run); `npm test` and `npm run build` pass.
- Triangles, draw calls, GLB sizes and download cost reported per model; budgets from §3 respected or the owner explicitly accepted an exception.
- `ASSET_CREDITS.md`, the `-LICENSE.txt` files and `web/CLAUDE.md` updated; **nothing committed** until the owner says so.

Begin with §0 now. Report back after §0 with: Blender status, the Vande Bharat architecture options, and the questions you need answered before research.
