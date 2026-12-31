# Product audit and next steps: mobile, performance, network, features

**Status:** research and recommendations only (2026-12-04). **Nothing in this
document has been built.** Every item needs the owner's yes/no before work
starts ([CLAUDE.md](../CLAUDE.md) §2 rule 9).

Written from two seats at once: a **product manager** (who plays this, why they
stay, what competitors teach us) and a **technical lead** (what the code can
do today, measured, not guessed). Sources are listed in §9. Anything not backed
by a source or a measurement is marked *(assumption)* or *(unverified)*.

It sits beside the existing plans and does not replace them:
[ENHANCEMENTS_PLAN.md](ENHANCEMENTS_PLAN.md) (feature epics A–F) and
[NETWORK_PLAN.md](NETWORK_PLAN.md) (Bharat Network, phases N0–N7).

---

## 0. The short version

| Question | Answer |
| :-- | :-- |
| **Can it become an Android app?** | **Yes, with the same 3D models, the same sounds and the same physics.** The owner asked for the best-performing stack without compromise (2026-12-04), so the recommendation is a **native app built in Unity 6 (C#, URP)**. It is not the web build in a wrapper. iOS comes from the same Unity project. The web game stays as it is, the free "open from a link" version. §2 explains the choice and what carries over. |
| **With exactly the same performance?** | **Native gives the best performance a phone can deliver, but no game can promise identical performance on every phone.** A ₹12,000 phone has a fraction of the GPU of a MacBook. The *models* stay identical. What changes per phone is the *graphics tier*: resolution, shadows, view distance and scenery density. Native removes the browser's overhead: JavaScript garbage collection, WebGL call validation, uncompressed textures, and no access to Android's thermal API. That is what gets budget phones from "playable" to "smooth". A 2-week test build on a real budget phone (§2.4, U0) confirms this with numbers before the full port starts. |
| **Is the game fast today?** | **On a desktop, mostly yes** (measured on all six routes, §3.1). Low holds 60 FPS everywhere. High dips to 38–50 FPS on Howrah → Bandel and Bhor Ghat even on an M4. Draw calls (62–281) have grown well past the 46–88 budget in CLAUDE.md, and ~370 MB of raw data stays in memory. On top of that, renderer choices cost a lot on weak GPUs, the biggest being the logarithmic depth buffer, which switches off a GPU optimisation on every pixel. §3.3 lists 13 fixes. |
| **"Any city to any city"?** | Yes. The plan already exists ([NETWORK_PLAN.md](NETWORK_PLAN.md)). No competitor offers arbitrary origin → destination across a national network. The closest is Train Sim World's "route hopping". So this would be the game's **signature feature**. §5 adds what the research changes about that plan. |
| **What rich features can be added?** | §4 catalogues ~45 features in seven groups (driving depth, rolling stock, career, atmosphere, new ways to play, sharing, reach), each compared with the competitor that proves players want it. Top picks: **Rajdhani livery + rake builder, daily challenge, ride-as-passenger, video clip export, neutral sections + equipment faults, fog season, loco pilot career, Vande Bharat.** Several have no equivalent in any competitor found. |
| **What should come first?** | **The small web performance fixes (P10, P1, P2, P11, P3, P5: days each), and in parallel the Unity test build U0 (2 weeks). Then the Unity port, then the network**, built once in shared data so both versions get it. §7 has the order. |

---

## 1. Audit: where the product stands (2026-12-04)

### 1.1 What is genuinely strong (the moat)

| Strength | Why it matters against competitors |
| :-- | :-- |
| **Real physics numbers**: TE curves, Davis resistance, A9 → BP → BC air brake, adhesion and slip | The Indian mobile games are arcade. Players of Derail Valley praise "realistic driving" most (52 mentions in reviews, §9). |
| **Indian safety systems**: Kavach ATP, VCD, MACLS signals, SPAD rules from the GR | InTrainSim sells "Kavach" as a premium feature for a paid PC add-on. Here it is free and in a browser. |
| **Per-axle recorded rail audio** (38 wheelsets, sample-accurate joints) | Sound is what railfans judge first. No browser sim does this. |
| **Free, no ads, no account, opens instantly from a link** | Highbrow's Indian Train Simulator (about 58M installs) makes ~88% of its revenue from in-app purchases. Its reviews complain about ads and paywalled content. A clean free game stands out. |
| **Authentic stock**: WAP-7, WAG-9, WAP-4, WCAM-1, LHB, ICF, Humsafar, Shatabdi, Tejas, Duronto liveries | Liveries are what the paid stores sell (InTrainSim, Highbrow's ₹2,999 bundle). |
| **Driver school, difficulty presets, run cards, records, photo mode** | Most of Wave 1 of the funnel work is done. |
| **Engineering discipline**: 119 tests, pure simulation modules, a context file, a draw-call budget | Rare for a solo hobby project. It makes the big changes below (mobile, network) safe to attempt. |

### 1.2 Weaknesses and risks, scored

Severity: 🔴 blocks growth · 🟠 limits growth · 🟡 polish.

| # | Finding | Evidence | Severity |
| :-: | :-- | :-- | :-: |
| W1 | **No phone support at all.** Driving is keyboard-only; the mouse only moves cameras. | `hooks/pointerInput.js` is camera-only; no touch handlers anywhere in `src/`. Mobile is out of scope in `WEB_MVP_SPEC.MD` §15. | 🔴 |
| W2 | **Content is short.** Six routes of 8–16 km, so a full playthrough takes an evening. | Competitors list ~40 routes (Highbrow) or 200–2,600 km routes (MSTS/Open Rails community). | 🔴 |
| W3 | **The renderer is tuned for a MacBook.** Log depth buffer, physically-based materials everywhere, 2048 px textures uploaded uncompressed. All fine on an M4, costly on phones and old laptops. | §3.2 | 🟠 |
| W4 | **Only tested in Chrome on macOS.** Windows, Firefox and Safari are unverified. Windows is most of the Indian desktop audience *(assumption)*. | CLAUDE.md §6 | 🟠 |
| W5 | **One 1.67 MB JavaScript file** (490 KB gzipped) before anything appears, plus ~21 MB of models and audio. | `npm run build` output, §3.1 | 🟠 |
| W6 | **English UI only.** | No `locales/`; C3 not started | 🟠 |
| W7 | **No reason to return beyond records.** No career, daily challenge or service list. | B2 Daily Working and B3 Loco Link not built | 🟠 |
| W8 | **No recovery if the GPU resets.** If the WebGL context is lost, the game stays black. | No `webglcontextlost` handler in `src/`. This is rare on desktop and common on Android when the app is backgrounded (§9). | 🟠 (🔴 on mobile) |
| W9 | **Electric locos only.** No diesel, EMU or Vande Bharat. | CLAUDE.md §6 | 🟡 |
| W10 | **Weather is fixed per run** and animals are static. | D2 not built | 🟡 |
| W11 | **Saves are in localStorage only.** Clearing the browser wipes progress, and nothing moves between devices. | CLAUDE.md §6 | 🟡 (🟠 once there is a long network trip to save) |
| W12 | **The performance budget has drifted.** Measured draw calls are 62–281 against the 46–88 recorded; triangles reach 4.2 M. Nobody noticed because an M4 absorbs it. | §3.1 | 🟠 |
| W13 | **A licence dependency**: the wayside station building is used with the author's permission under the Sketchfab Standard licence, not CC. | ASSET_CREDITS | 🟡: keep the permission in writing; the procedural fallback already exists |

**Keyboard regression check: settings dropdowns (2026-12-31).** Open Settings, focus the Horn dropdown, and press Enter. Press Escape once: the list should close, Horn should regain focus, and Settings should stay open. Press Escape again: Settings should close. Neither press should change the selected horn.

At `4d5af63`, both presses left the list open and focus on the listbox in a Chrome component test, with and without native popover support. The web and desktop copies of `Modal.jsx` and `CustomSelect.jsx` are identical at this revision. The dialog's capture listener stops Escape before the listbox can dismiss itself. This check does not cover audio playback or the packaged desktop app.

### 1.3 Where it sits against the field

| | Bharat Rail Sim | Highbrow Indian Train Sim | MSTS/Open Rails IR | Train Sim World 6 | Derail Valley |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Platform | Browser | Android/iOS | Windows PC | PC/console | PC/VR |
| Price | Free, no ads | Free with ads + in-app purchases | Mostly free, hard to install | Paid + lots of DLC | One-time ₹1,649 |
| Physics depth | ★★★★ | ★ | ★★★ | ★★★★ | ★★★★★ |
| Indian authenticity | ★★★★ | ★★★ | ★★★★ | — | — |
| Content length | ★ | ★★★ | ★★★★★ | ★★★★ | ★★★ |
| Reach (Indian phone owners) | ★ today | ★★★★★ | ★ | ★ | ★ |
| Long trips across a network | Planned | No | Long fixed routes | Route hopping (TSW5) | Procedural jobs |

**Positioning:** *the most realistic Indian train sim, and it's free.* Today it
loses on reach (W1) and length (W2). Mobile fixes reach and the network fixes
length. Everything else is polish.

---

## 2. Android (and later iOS): can it be done?

### 2.1 Verdict

**Yes. And because the owner asked for the best-performing stack with no
compromise (2026-12-04), the mobile app should be a native Unity 6 game, not
the web build in a wrapper.**

The 3D models, sounds, physics formulas, route data and sourced rules all carry
over. What is rebuilt is the *engine layer*: rendering, UI and the audio graph.
The web game is not replaced. It stays the free version that opens from a link,
and it gets the performance fixes in §3.

### 2.2 The options, judged only on performance on Indian phones

| Stack | What it is | Performance on budget Android | Verdict |
| :-- | :-- | :-- | :-- |
| **Unity 6, URP, C#** *(recommended)* | Native engine. The core is C++; game code is C#, compiled ahead of time (IL2CPP), with Burst for hot loops. The Universal Render Pipeline is built to scale down to weak phones. | **Best proven on budget Android.** Industry reviews rank it first for low-end phones and its mobile profilers as the most mature. It has Vulkan and GLES3, ASTC compressed textures, GPU instancing, the SRP batcher, and Adaptive Performance (thermal and performance hints on supported Samsung phones). | ✅ **Best performance per unit of effort.** It is also the stack most Indian mobile game studios hire for *(assumption)*. |
| Godot 4 | Free (MIT) native engine, GDScript or C# | Lighter engine, but less proven on budget phones: developers report "more surprises on older Adreno and Mali GPUs" and more manual tuning for a stable frame rate | 🟡 A strong second if the owner wants no licence terms at all |
| Unreal Engine 5 | Native engine, C++ | Weakest on low-end Android. Lumen and Nanite are not available on mobile, so its main advantage disappears. Builds are 150–300 MB, and getting it to run on lower-tier phones takes "significant custom optimization". This repo already holds an abandoned Unreal version. | ❌ Wrong tool for budget phones |
| Fully native (Kotlin/C++ + Vulkan, or Rust + wgpu/Bevy) | Write our own engine | Highest *ceiling*, but we would rebuild what Unity already ships: culling, batching, texture streaming, audio and tooling. Months of engine work before any gameplay. | ❌ Not the fastest *result* for a solo developer |
| Web build in Capacitor / TWA | The current game inside Android's WebView or Chrome | Good on flagships. On budget phones it carries the browser's overhead: per-call WebGL validation, JavaScript garbage-collection pauses, uncompressed textures without extra work, no thermal API. Unity's own docs say browser builds are close to native on the GPU, but CPU-side draw dispatch and multithreaded work are much slower. | 🟡 The cheap option, kept only as a fallback (§2.6) |
| Unity's WebGL export (replacing the web game) | One Unity project for the browser too | Unity's web builds are heavy and slow to start on phone browsers; Unity's old benchmarks show ≥50% of native speed for most content | ❌ Keep the Three.js web game for the browser |

**Licence and cost:** Unity Personal is free for revenue and funding up to
US$200,000 a year, and the Runtime Fee was cancelled in September 2024. The
"Made with Unity" splash screen is optional from Unity 6. That fits the "no
paid services" rule while the game stays free. Unity Pro becomes required only
past $200k.

### 2.3 What carries over and what is rebuilt

| Part of today's game | In the Unity app |
| :-- | :-- |
| **3D models** (WAP-7, WAG-9, WAP-4, WCAM-1, LHB, ICF, wagons, station) | **Kept.** Import the GLBs with glTFast; meshopt needs Unity's `com.unity.meshopt.decompress` package. Better still, re-export from the owner's own Blender files to get Unity's ASTC compressed textures. Same models, less GPU memory. |
| **Liveries** (Humsafar, Shatabdi, Tejas, Duronto recolours) | Same idea as a URP shader (the colour-swap logic of `coachLiveries.js`) |
| **Audio recordings** (rail joints, horns, ambience) | **Kept.** Per-axle joint scheduling maps to `AudioSource.PlayScheduled`, which is sample-accurate on the audio clock, as the Web Audio version is today |
| **Physics** (`trainSimulation.js`: TE curves, Davis, A9 → BP → BC, adhesion) | **Ported line by line to C#.** The 119 JavaScript tests become *golden tests*: the C# version must produce the same numbers for the same inputs, so the two games drive identically |
| **Rules** (signalling, Kavach, VCD, journey, incidents, horn codes) | Ported to C# the same way, tested against the same expected values |
| **Route data** (six routes, plain JavaScript objects) | **Exported once to JSON** and read by both games. Later the network data and legs (§5) live there too, so a new route is written once and appears in both |
| **Procedural scenery and terrain** (`world/`) | Rebuilt as Unity mesh generation. Same rules and seeds, so the same villages appear at the same places |
| **UI and HUD** (React) | Rebuilt in Unity UI Toolkit, designed for touch from the start |
| **Docs and sources** (DRIVING_RULES, ASSET_CREDITS) | Shared as-is |

**Effort, honestly:** the web game is ~22,000 lines. A native port is a
**multi-month project**: roughly 3–5 months part-time to reach parity on one
route, then routes follow as data *(estimate, assumption)*. That is the price
of "no compromise". U0 below makes sure it is worth paying before most of it
is spent.

**Two games, one source of truth:** the risk of a port is that the two
versions drift apart. The guard against it is above: **shared route JSON,
shared assets, shared docs and golden tests that both physics engines must
pass.** A rule change is made in the docs and the tests first, then in both
codes.

### 2.4 Phases (U0–U7)

| Phase | Work | Size | Owner sees |
| :-- | :-- | :-: | :-- |
| **U0 · Test build, then decide** | Unity 6 URP project: the WAP-7 and 8 LHB coaches on one straight-and-curve track, ported `stepTrain`, rail audio, a touch throttle. Build it **and** a Capacitor build of today's web game. Run both on a budget Mali phone and on a mid-range phone, on the same scene. | M (≈2 weeks) | **FPS, frame times, heat after 20 min, memory and APK size, side by side. Go/no-go for the port.** |
| **U1 · Core sim in C#** | Physics, journey, signalling, Kavach, VCD and adhesion, ported with golden tests from the JS suite. Route JSON export from the web repo. | M–L | Test report: C# matches JS |
| **U2 · One route, end to end** | NDLS → GZB: track, terrain, OHE, stations, signals, AI train, per-axle audio, cab view | L | Drive the full route on a phone |
| **U3 · Touch controls + phone UI** | Throttle/brake (TE/BE) slider on the right thumb, A9 on the left, big horn/reverser/VCD buttons, as Trainz Mobile does (one slider in Easy mode, separate levers in Realistic). Gamepad support. | M | Drive without a keyboard; menus by thumb |
| **U4 · Quality tiers + thermal** | Low/Medium/High per device, dynamic resolution, a 30/60 FPS choice, Adaptive Performance on supported phones | M | Stable FPS over a 40-minute run |
| **U5 · Remaining routes, stock and features** | Routes as data; the remaining locos, liveries, driver school, run card | L | Parity with the web game |
| **U6 · Play Store** | Target API 36 (required from 31 Aug 2026), privacy policy (no data collected), content rating, store screenshots from the game | S | Internal testing, then open testing |
| **U7 · iOS** *(later)* | Same Unity project. Needs an Apple developer account (US$99/year, **a paid service**: the owner's decision) | M | TestFlight build |

**Where it lives:** a separate repository (for example `bharat-rail-mobile`).
Unity projects are large, and the web repo's rules (JavaScript only, work only
in `web/`) are written for the web game. Shared route JSON and docs are copied
by a small export script, or later moved to a shared folder.

### 2.5 Phones it must run well on

| Phone class (India) | Share of market | Target |
| :-- | :-- | :-- |
| Flagship (₹30k+, Snapdragon 8-series, Apple) | ~22% | High tier, 60 FPS |
| Mid-range (₹15–30k, Dimensity 7000 / Snapdragon 7-series) | — | Medium tier, 60 FPS |
| Budget (≤₹15k, Mali-G52/G57, Helio/Dimensity 6000) | ~57% ($100–200 phones are 41%, sub-$100 16%) | Low tier, 60 FPS goal, 30 FPS floor |

Indian phones by chipset in 2025: **MediaTek 47%, Qualcomm 29%**. So the
typical player has a **Mali GPU**, and U0 must be measured on one. Phones also
**heat up and slow down** (one study measured up to 34% lower performance from
thermal throttling), so U4 matters as much as raw FPS.

### 2.6 The fallback if U0 says native is not worth it

If U0 shows the web build in Capacitor running within a few FPS of Unity on
the budget phone, the cheaper path is to wrap the web game and add touch
controls and a mobile preset (§3, P6–P7). That would be months saved. The
decision is made on U0's numbers, not on opinion.

## 3. Performance: audit and plan

### 3.1 Measured today

Measured on 2026-12-04 on the owner's Mac in Chrome (dev server, 1280×800
window). The script teleports the train to 5 points along each route at
100 km/h, in the cab and orbit cameras, and records 3 s of frames at each.

Machine: Apple M4, Chrome 158, ANGLE Metal. The ranges are across the 5
points of each route. Load time includes the game's 0.7 s minimum loading
screen.

| Route | Preset | Load | FPS (cab / orbit) | Draw calls | Triangles per frame |
| :-- | :-- | --: | :-- | :-- | :-- |
| New Delhi → Ghaziabad | Low | 0.7 s | 60 / 60 | 101–176 | 1.1–1.9 M |
| Bhor Ghat | Low | 0.7 s | 60 / 60 | 75–174 | 1.1–2.3 M |
| Konkan | Low | 0.7 s | 60 / 60 | 62–107 | 0.5–1.7 M |
| Pamban | Low | 0.7 s | 60 / 60 | 68–100 | 0.6–1.7 M |
| Gatimaan | Low | 0.8 s | 60 / 60 | 94–198 | 1.5–2.1 M |
| Howrah → Bandel | Low | 0.8 s | 60 / 60 | 104–165 | 1.5–2.6 M |
| New Delhi → Ghaziabad | High | 2.1 s | 60 / 58.6–60 | 142–281 | 1.5–2.6 M |
| Bhor Ghat | High | 0.9 s | 60 / **49.7**–60 | 113–200 | 1.3–2.7 M |
| Konkan | High | 0.8 s | 60 / 60 | 104–181 | 0.7–2.0 M |
| Pamban | High | 0.8 s | 60 / 60 | 83–183 | 0.7–2.1 M |
| Gatimaan | High | 1.4 s | 60 / 60 | 154–255 | 1.9–3.1 M |
| Howrah → Bandel | High | 1.3 s | **51**–60 / **38.5**–60 | 174–271 | 2.0–**4.2** M |

**With the CPU slowed 6×** (Chrome's CPU throttling, a rough stand-in for a
budget phone's processor; the GPU is still the M4's), Low preset:

| Route | Load | FPS (cab / orbit) | Worst frame |
| :-- | --: | :-- | --: |
| Howrah → Bandel | **5.2 s** | 57.7–60 / 57.7–60 | 49 ms |
| Gatimaan | **5.0 s** | 57.3–60 / 60 | 49 ms |
| Konkan | 2.9 s | 55.4–60 / 59.7–60 | **67 ms** |

So the simulation and scenery code hold up well on a slow CPU. The visible
costs are **route loading (3–5 s, all on the main thread)** and **occasional
50–67 ms hitches** when new scenery chunks appear. Moving route building off
the main thread, or spreading it over several frames, fixes both (P13).

**Memory** (garbage collected first, then measured):

| Measurement | Result |
| :-- | :-- |
| Ten route switches in a row (dev build, Low) | **No leak.** The heap stays between 600 and 740 MB; GPU geometries and textures go back down after each switch |
| Production build, title screen (High, NDLS–GZB) | JavaScript objects 18 MB · **raw data buffers 286 MB** |
| Production build, 8 s into driving (audio decoded) | JavaScript objects 19 MB · **raw data buffers 369 MB** |

**What the numbers say:**

1. **On a desktop the game is fast.** Low holds 60 FPS on every route and
   camera with no long frames.
2. **High dips even on an M4**: Howrah → Bandel to 38.5 FPS in the orbit
   camera (the adaptive resolution dropped to 1.2) and Bhor Ghat to 49.7 FPS.
   Busy Bengal towns and the ghat scenery are the heaviest scenes.
3. **Draw calls are 62–281, against the 46–88 recorded in CLAUDE.md.** The
   GLB coaches, rich scenery and new stock have grown the scene past its own
   documented budget. That record needs updating, and the growth needs a
   per-object breakdown (P10).
4. **1–4 million triangles per frame.** Easy for an M4. A budget Mali phone
   wants roughly a quarter to a tenth of that *(assumption; one Arm/Unity case
   study budgets 0.5 M vertices)*.
5. **About 370 MB of raw buffers stay in main memory.** Most of it is geometry
   that has already been copied to the GPU, plus ~83 MB of decoded audio.
   Phones share one memory pool between CPU and GPU, so this data is held
   twice. It is the biggest memory risk on a 4 GB phone (P11).

**Downloads (production build):**

| Item | Size |
| :-- | :-- |
| JavaScript (one file) | 1.67 MB, **490 KB gzipped** |
| CSS | 25 KB |
| Models (`public/assets/models`) | 12 MB. WAP-7 2.8 MB; WAP-4, WCAM-1, WAG-9 ~1.7–1.8 MB each; station building 1.3 MB; coaches 0.7–0.8 MB |
| Audio (`public/assets/audio`) | 9 MB. Largest are ambience loops of ~0.4 MB each; player horns are WAV, ~0.35 MB each |
| Whole `dist/` | 23 MB |

### 3.2 What costs the most (found in the code)

| # | Finding | Where | Why it matters |
| :-: | :-- | :-- | :-- |
| F1 | **`logarithmicDepthBuffer: true`** on every quality preset | `GameCanvas.jsx` (`gl` props) | Every shader then writes its own depth. That **disables early-Z**, the GPU's trick of skipping hidden pixels, so every covered pixel is fully shaded. It also degrades MSAA. The Three.js forum and the Three.js PR that added reversed-Z both describe it as significantly slower. It hurts most on phones, which are fill-rate-bound. |
| F2 | **All materials are PBR (`MeshStandardMaterial`)**, including on Low: 70 standard vs 1 Lambert | `grep` over `src/` | PBR is the most expensive lit material in Three.js. On Low, far scenery, terrain, sleepers and ballast would look almost the same with Lambert at a fraction of the per-pixel cost. |
| F3 | **Textures are uploaded uncompressed.** WebP/PNG shrink the *download*, but the GPU still stores every pixel at full size. A 2048² texture uses ~16 MB of GPU memory with mipmaps; the WAP-7 alone has 12 images. The owner's coach models use PNG. | `glbinfo` over `public/assets/models` | GPU memory is the scarce thing on 4 GB phones. KTX2/Basis textures stay compressed on the GPU (reported 4–8× less memory). |
| F4 | **One 1.67 MB JS bundle**: every route, the cab, the driver school and the derailment site load before the title screen | Vite build warning | Slower first load on Indian 4G; also more to parse on a weak phone CPU. Routes, the cab interior, the driver school and photo mode can be loaded on demand. |
| F5 | **Shadows**: PCF shadows on Medium/High; ~28 `castShadow` sites; the 2048 map on High | `Lighting`, `Train.jsx` (11) | Each shadow-casting mesh is drawn twice. Fine on a Mac; a phone preset should have shadows off or a small map on the train only. |
| F6 | **No WebGL context-loss handling** | no `webglcontextlost` in `src/` | Robustness rather than speed, but on Android it shows up as "the game went black". |
| F7 | **Quality detection treats every phone GPU as Low** (`mali\|adreno` → low) | `detectQuality.js` | That is right as a start, but Low still assumes a laptop (DPR up to 1, 1.3 km view, full PBR). |

### 3.3 The plan, ranked by value ÷ effort

Each item keeps today's look as the default where it changes visuals (CLAUDE.md rule 3), and each states how to verify it.

| # | Change | Effort | Expected gain | Verify by |
| :-: | :-- | :-: | :-- | :-- |
| **P1** | **Replace the log depth buffer with Three.js's reversed depth buffer** (`reversedDepthBuffer: true`, supported in the installed Three.js 0.187 via `EXT_clip_control`). Where the extension is missing, fall back to log depth so nothing breaks. Drop the `logdepthbuf` chunks only where reversed-Z is active. | S–M | Early-Z back on every pixel, MSAA works properly again. Likely the single biggest GPU win, largest on phones *(size unmeasured)*. | Before/after FPS at a fixed GPU-bound spot (Low, CPU unthrottled, render scale pinned), plus screenshots at 2 km for z-fighting |
| **P2** | **Lambert materials on Low/Mobile** for terrain, ballast, sleepers, far scenery and kits. Keep PBR on locos and coaches. | S | Cheaper pixels everywhere *(unmeasured)* | Same as P1, plus side-by-side screenshots |
| **P3** | **Code-split**: load each route file, the cab interior, the driver school, photo mode and the derailment site on demand | S | Smaller first download and faster first paint | Build output size and time-to-title on throttled "Fast 4G" |
| **P4** | **KTX2 (Basis) textures** for locos, coaches and the station. Keep WebP as a fallback until verified. | M | Much less GPU memory (reported 4–8×) and faster uploads (no decode hitch). The download may grow a little; measure. | `renderer.info.memory`, Chrome task manager GPU memory, screenshots |
| **P5** | **Context-loss recovery + an FPS/draw-call overlay** (dev setting) | S | Robustness; lets the owner measure phones without a laptop | Force-lose the context with `WEBGL_lose_context` |
| **P6** | **A `mobile` quality preset**: DPR ≤ 0.75 to start, shadows off, view ~900 m, scenery/crowd density 0.3, detail distance 300 m, and the coach GLB LOD at 60 m | S | The web game playable in phone browsers (the app is §2) | A phone browser, FPS overlay (P5) |
| **P7** | **A 30 FPS cap / battery saver** (render every other frame; physics already runs fixed-step) | S | Half the GPU heat on phones | Phone FPS stays stable over 20 min |
| **P8** | **Audio loops to Opus/AAC at a lower bitrate**, horns stay WAV | S | A few MB smaller download | File sizes; listen test (owner) |
| **P9** | **Loco LODs** (a ~30k-triangle far version of each loco) | M | Fewer triangles in orbit and trackside views | Triangle counts in §3.1 |
| **P10** | **Draw-call breakdown + budget refresh**: measure the cost of each scene group (train, scenery kits, stations, signals, crowds), find what pushed 46–88 up to 62–281, then batch or merge the worst offenders and update CLAUDE.md's budget | S | Back under a stated budget; fewer CPU-side calls (what weak CPUs feel most) | `__BRS__.stats()` per group, before and after |
| **P11** | **Free CPU copies of static geometry after GPU upload** (Three.js `BufferAttribute.onUpload`), and stream long ambience loops instead of fully decoding them | S–M | Up to a few hundred MB less main memory *(to measure)*. Matters most on phones. | `Runtime.getHeapUsage` buffers figure, before and after |
| **P12** | **Rich-scenery density per preset on High**: Howrah → Bandel peaks at 4.2 M triangles. Cap triangles in towns (fewer, merged houses at distance). | S | No High-preset dips on an M4 | §3.1 table on Howrah → Bandel and Bhor Ghat |
| **P13** | **Build routes without freezing the page**: run the pure parts of route building (terrain heights, scenery placement, kit merging) in a Web Worker, or spread them over frames; pre-build the next scenery chunks before the train reaches them | M | Loading 3–5 s → about 1–2 s on slow CPUs; no 50–67 ms hitches *(to measure)* | The 6× CPU table above |

**Deliberately not recommended now:** a move to WebGPU. Three.js's WebGPU
renderer is still described as experimental. A 2025 test found WebGL faster in
scenes with many meshes, and phone support is uneven. Revisit in 2027.

---

## 4. Rich features: what to add, compared with other train games

### 4.1 What players reward (the evidence)

Ranked by how strongly players' reviews and spending show they want it (§9).

| Rank | What players value | Status here |
| :-: | :-- | :-- |
| 1 | **Free, no ad interruptions, nothing locked behind ads** | ✅ Already the case. Keep it. |
| 2 | **Authentic Indian locos and liveries** (Vande Bharat, Rajdhani, WDP-4D) | Partly |
| 3 | **Long journeys / connected routes** | Planned (§5) |
| 4 | **Pick a numbered service**: train no., rake, departure time, AI traffic | ❌ |
| 5 | **Stability and saves that never get lost** | localStorage only |
| 6 | **Weather and time of day that change** | Fixed per run |
| 7 | **Progression: story seasons or licences** | Records only |
| 8 | **A living world**: announcements, random events, people | Good already |
| 9 | **Realistic procedures with consequences** | ✅ Strong |
| 10 | **Indian safety systems** | ✅ Kavach, VCD |
| 11 | **Scores and leaderboards** | Local only |
| 12 | **Dispatcher, multiplayer, editors** | ❌ (need a server) |

### 4.2 The feature catalogue

**Who has it** names the competitor that proves players use it. ITS is
Highbrow's Indian Train Simulator, TSW is Train Sim World 6, DV is Derail
Valley. **Plan ID** links to an existing epic in ENHANCEMENTS_PLAN /
NETWORK_PLAN; **new** means it appears for the first time here.

Effort: **S** about a day or two · **M** about a week · **L** several weeks.
Impact: ★ to ★★★★★, on players coming back and telling others.

> [!IMPORTANT]
> Every Indian Railways rule or number behind a feature (neutral sections,
> fog devices, the promotion ladder, rake order, elephant corridors, token
> working) must be **cited from the GR, RDSO, IRFCA or an IR circular before
> it is built**, as DRIVING_RULES does today. The descriptions below are the
> product idea, not yet verified railway fact.

#### A. Driving depth: things to get good at

| Feature | What the player does | Who has it | Here | Effort | Impact | Plan ID |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| **Neutral sections** | On electrified lines the OHE has dead sections between feeding zones; the driver must open the circuit breaker (DJ/VCB) and coast through, then close it again. Miss it and the loco trips. Uniquely Indian-electric, and the WAP-7 cab already has the switches. | None found in competitors | ❌ | M | ★★★★★ | **new** |
| **Equipment faults** | Random, fixable failures: pantograph not rising, VCB tripping, a hot axle, a brake binding, a compressor failure. Troubleshoot from the cab or stop and inform control. | TSW6 (random train faults), DV (damage that costs you) | ❌ | M | ★★★★ | B5 (extend) |
| **Fog season + fog safety device** | Winter fog on northern routes with near-zero visibility, a GPS fog device in the cab that announces the next signal, and reduced speeds | None found | Fog exists as weather; no device | M | ★★★★★ | **new** (D2) |
| **Pre-departure brake test and checklist** | Walk-round, brake continuity test, BP/FP gauges, guard's confirmation | TSW (procedures), DV | ❌ | S | ★★★ | A4 |
| **Shunting, coupling and run-round** | Couple and uncouple, reverse at a terminus, run round the rake, attach a banker | DV, Trainz | ❌ | L | ★★★★ | A8 |
| **Freight operations** | Load coal at a siding, deliver BOXN rakes, pick up and drop wagons, a heavy-haul brake technique | DV (jobs), Trainz | Freight rakes exist; no jobs | L | ★★★★ | B3 (extend) |
| **Slack action and coupler jerk** | A long freight train that snatches and bunches if driven badly | Run8 | ❌ | L | ★★★ | A6 |
| **Drawn bankers on Bhor Ghat** | See and hear the banking locos at the rear | MSTS/Open Rails community routes | Physics only | M | ★★★ | A7 |
| **Single-line token working** | Collect and hand over the token/tablet at crossing stations (heritage practice on single lines) | MSTS/Open Rails community routes | ❌ | M | ★★★ | **new** |
| **Kavach Override / Staff Responsible modes** | The other Kavach modes for shunting and signal failures | InTrainSim (paid "Kavach") | Full Supervision only | M | ★★ | A2 (extend) |
| **Signal delays and late running** | Signals clear late, caution orders, recovering lost time | TSW6 (signal delays) | Partly (incidents) | S | ★★★ | B4 |

#### B. Rolling stock: the fleet railfans ask for

| Feature | Who has it | Here | Effort | Impact | Plan ID |
| :-- | :-- | :-- | :-: | :-: | :-- |
| **Vande Bharat** (distributed traction, no loco) | ITS, InTrainSim | ❌ | L (model) | ★★★★★ | E6 |
| **Diesel: WDP-4D / WDG-4** with notch throttle and its own sound | ITS (WDP4) | ❌ | L (model + sound) | ★★★★ | E2 |
| **Rajdhani red LHB livery** | ITS (liveries) | ❌, but the LHB GLB and the livery system exist | S | ★★★★ | E (new livery) |
| **Rake builder**: choose the coaches and their order (EOG/SLR, GS, SL, 3A, 2A, 1A, pantry). Weight and length change the physics. | ITS (Custom mode) | Fixed consists | S–M | ★★★★ | **new** |
| **EMU / MEMU** (Mumbai locals, Bengal suburban) | ITS (Indian Local Train Sim) | ❌ | L | ★★★★ | E5 |
| **WAP-5 model, WAG-12B** | ITS (WAP4/WAP7 shown) | WAP-5 physics only | M–L | ★★★ | E1, E3 |
| **Heritage: Darjeeling toy train, Nilgiri rack railway** | None found in competitors | ❌ | L (new physics: rack, narrow gauge) | ★★★★ | **new** |

#### C. Career, progression and reasons to return

| Feature | What it is | Who has it | Here | Effort | Impact | Plan ID |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| **Loco pilot career** | Start as a goods loco pilot and earn passenger, mail/express and Rajdhani duties by driving well. Each step unlocks locos and routes, following IR's real grades *(to cite)*. | DV (licences), ITS (story seasons) | ❌ | M | ★★★★★ | B3 |
| **Story episodes** | Short scripted runs with a situation: a late Rajdhani, a monsoon breach, a VIP special | ITS (story mode, 3 seasons) | Incidents exist | M each season | ★★★★ | **new** |
| **Daily Working / weekly challenge code** | The same seeded run for everyone that day or week; share the code, compare scores | TSW (scoring) | ❌ | S | ★★★★ | B2 |
| **Achievements** | "Rajdhani on time", "Bhor Ghat without a slip", "100 stops within 1 m" | Common on Steam | ❌ | S | ★★★ | **new** |
| **Services picker** | Choose a real numbered train and its departure time | TSW, Open Rails | ❌ | M | ★★★★ | **new** (§5.2) |
| **Ghost of your best run** | Race your previous run on the same route | Racing games | ❌ | M | ★★ | B7 |
| **Save export/import** | Back up progress as a file or code | — (ITS players complain about lost saves) | ❌ | S | ★★★ | **new** |

#### D. World and atmosphere: unmistakably Indian

| Feature | Who has it | Here | Effort | Impact | Plan ID |
| :-- | :-- | :-- | :-: | :-: | :-- |
| **Dynamic weather and seasons**: monsoon arriving mid-run, winter fog, summer haze, weather that changes during a network trip | DV, SimRail (real-time weather) | Fixed per run | M | ★★★★ | D2 |
| **Festival events**: Diwali lights on the towns, Holi colours at stations, Chhath ghats on Bihar legs, Kumbh crowds at Prayagraj, as seasonal events on the calendar | None found | ❌ | S each once D2 lands | ★★★★ | **new** |
| **Platform life**: chai and book stalls, red-shirt porters, cows on the platform, the height-above-sea-level board | ITS (stations) | Crowds only | M | ★★★★ | N5 |
| **Inside the coach**: passenger chatter, a chai-wallah walking the aisle in the coach-interior camera | TSW6 (passenger ambience) | Coach interior exists, quiet | S–M | ★★★ | **new** |
| **Animals on the line**: cattle (B5), elephant corridors with night speed limits on NFR legs | None found | Static animals | M | ★★★ | B5 + **new** |
| **Signature landmarks**: Chenab bridge (USBRL), Pamban (done), Godavari bridges, the Mumbai ghats | ITS (~40 routes) | Pamban, Bhor Ghat | L each | ★★★★★ | Routes |

#### E. New ways to play

| Feature | What it is | Who has it | Here | Effort | Impact | Plan ID |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| **Ride as a passenger** | Sit by the window, the AI drives, watch India go by. Relaxing, and great for the "train journey" video culture. | TSW (ride along) | The cameras exist; no AI driver for the player's train | S–M | ★★★★ | **new** (NETWORK_PLAN's "skip leg" needs it anyway) |
| **Guard mode** | Be the guard: watch the platform, give the right-away with flag or lamp, watch for the alarm chain | TSW (conductor mode) | The guard exists as an NPC | M | ★★★ | **new** |
| **Junction dispatcher (station master)** | Set routes on a panel at a busy junction, single player. Trains arrive by timetable and you avoid conflicts. | SimRail, Rail Route (very positive reviews) | ❌ | L | ★★★★ | **new** |
| **Free roam / sandbox** | Any loco, any rake, any time, any weather, no score | ITS (Custom), Run8 | Partly (pickers) | S | ★★★ | **new** |

#### F. Sharing and community (no server needed)

| Feature | Who has it | Here | Effort | Impact | Plan ID |
| :-- | :-- | :-- | :-: | :-: | :-- |
| **Video clip export**: record the last 15–30 s (horn at a crossing, a pass-by, a ghat curve) as a video file for Reels/Shorts/WhatsApp | None found | Photo mode + run card PNG | S–M | ★★★★★ | F (new) |
| **Cinematic / drone camera** for clips: lineside follow, bridge flyover | TSW (photo mode) | 6 cameras | S | ★★★★ | F1 (extend) |
| **Replay** of a whole run | Racing games | ❌ | M | ★★★ | F3 |
| **Route and rake sharing**: routes are plain data, so a route file can be shared and loaded; later a simple in-game route editor | Rail Route (Workshop), Trainz (builder) | ❌ | M–L | ★★★★ | **new** |
| **Global leaderboards / multiplayer** | SimRail, TSW | ❌ | L + a server | ★★★ | Out of scope (no backend) |

#### G. Reach and comfort

| Feature | Who has it | Here | Effort | Impact | Plan ID |
| :-- | :-- | :-- | :-: | :-: | :-- |
| **Hindi UI, then regional languages** | ITS (Hindi) *(unverified)* | English only | M | ★★★★ | C3 |
| **Touch controls** (§2), **phone haptics** on joints and wheel slip, **gyro look** in the cab | Trainz Mobile, ITS | ❌ | M | ★★★★★ (mobile) | U3 |
| **Gamepad** | TSW, Trainz | ❌ | S | ★★★ | C6 |
| **Accessibility**: colourblind signals, HUD scale, subtitles for announcements | TSW | ❌ | S | ★★★ | C5 |
| **Railfan encyclopedia / loco shed**: walk around each loco and coach model with real specs and history *(each fact cited)* | None found | Models exist | S | ★★★ | **new** |
| **Data saver**: a low-download mode for slow Indian mobile data | — | ❌ | S | ★★★ | P3, P8 |

### 4.3 The picks: best value first

The ones to propose first, in order, when the time comes (each still needs
its own yes):

| # | Feature | Why first |
| :-: | :-- | :-- |
| 1 | **Rajdhani red livery** + **rake builder** | Almost free with the existing LHB model and livery system, and railfans notice immediately |
| 2 | **Daily challenge code** + **achievements** | Small, and gives every player a reason to open the game tomorrow |
| 3 | **Ride as a passenger** + **cinematic camera** | Opens the game to people who don't want to drive; the network needs it for skipping legs anyway |
| 4 | **Video clip export** | Every shared clip is free marketing on Reels/Shorts, where Indian railfan content is huge *(assumption)* |
| 5 | **Neutral sections** + **equipment faults** | Driving depth no competitor has, using cab switches already built |
| 6 | **Fog season with fog device**, then **dynamic weather** and **festival events** | The most Indian atmosphere possible, and it changes every season |
| 7 | **Loco pilot career** | The long-term retention spine, especially with the network |
| 8 | **Vande Bharat**, **WDP-4D** | The most requested stock. Needs models (licence work first). |
| 9 | **Junction dispatcher** | A second game mode with a proven audience |
| 10 | **Heritage mountain railways** | Signature content no competitor has |

Ideas that were considered and **not** recommended: ads or ad-locked content
(the top complaint against Indian mobile train games); multiplayer and online
leaderboards (they need a paid server); a full route editor before the network
exists (the network data model should settle first).

---

## 5. The network: "Delhi → Chennai, Bhubaneswar → Chennai, any route"

### 5.1 What already exists

[NETWORK_PLAN.md](NETWORK_PLAN.md) already designs exactly what the owner
described:

- Pick From and To on a schematic map of India's main lines.
- The trip is planned through real junctions, split into 20–30 km condensed
  **legs** that are generated, each 15–20 minutes long.
- Each leg has real station names, regional scenery, station architecture and
  signboard script.
- Phases N0 (data) → N7 (fill the network).

The research supports this design: **no competitor lets players pick any two
cities on a national network.** Train Sim World 5's route hopping (Lancaster →
Barstow over connected routes) is the nearest thing, and TSW players complain
that routes are too short for a career. This is the feature to be known for.

### 5.2 What the research adds to the plan

1. **Present trips as real services, not just map lines.** Indian players
   think in trains: "12622 Tamil Nadu Express, New Delhi → Chennai, 20:30".
   The planner can offer the trip as a **service card**: number, name, rake
   (LHB/ICF, livery), departure time, stops. Train Sim World and Open Rails
   both use this pattern. Real train numbers and names are public timetable
   facts, but should be **verified against an IR source and labelled** as in
   DRIVING_RULES *(numbers here are examples, unverified)*.
2. **Highlights mode first.** Players will not drive 10 legs before seeing a
   reward. Ship one complete trip as *"drive the 3 best legs, ride the rest"*
   (ghats, big bridges, arrival into a terminus), then fill in the other legs.
3. **Bhubaneswar and Guwahati.** Bhubaneswar is already a planned hub.
   **Guwahati** (Northeast Frontier Railway, via Siliguri / New Jalpaiguri) is
   not on the starter network yet. Proposed as the first expansion corridor
   after the starter network, with its own biome (tea gardens, Brahmaputra
   bridge). Distances and stations to be sourced in N0.
4. **Phones change the leg length.** On a budget phone a 30 km leg is more
   memory and a longer load. Recommendation: **20 km legs**, or stream terrain
   and scenery in chunks ahead of the train and drop them behind it. Decide
   after the U0 measurements.
5. **Saves matter now.** A 3-hour trip in localStorage that a browser clean
   wipes is the "lost my progress" complaint that hurts Highbrow's ratings.
   Add **export/import of the trip** (a small file or a code) with N4.
6. **Build the network once, as data, for both games.** The network graph
   (`indiaNetwork`), the trip planner and the leg generator's *output* should
   be plain JSON plus pure, tested logic. The web game and the Unity app then
   both draw the same Delhi → Chennai trip. This is why N0/N1 sit early in §7.

### 5.3 Answers proposed for NETWORK_PLAN's open questions

| Question | Recommendation |
| :-- | :-- |
| Leg length | **~20 km** (≈15 min), friendlier to phones; revisit after N3 measurements |
| Map style | **Schematic** (as recommended there: avoids border-depiction issues, reads well on a phone) |
| First trip | **New Delhi → Chennai Central**, released first as Highlights (3 legs) |
| Where legs appear | Inside Bharat Network only at first; promote the best legs to the Classic list later |

---

## 6. Things to keep (do not "fix")

- The game's physics, the realism rules and the cited sources.
- Opens from a link with no install. The website stays a first-class product
  beside the native app: the same railway, the same physics numbers, the same
  routes from shared data.
- Free with no ads.
- The working agreement: additive changes, a setting that defaults to today's
  behaviour, tests, one feature approved at a time.

---

## 7. Recommended order

| Step | Items | Why in this order |
| :-: | :-- | :-- |
| 1 | **Web: P10 draw-call breakdown, P1 reversed depth, P2 Lambert on Low, P11 free geometry copies, P3 code-split, P5 context loss + FPS overlay** | Small, measurable, and they help every web player today. P10 first, because it tells us where the cost is. |
| 1 (in parallel) | **U0 Unity test build** vs a Capacitor build, measured on a budget Mali phone | Proves "best stack" with numbers before months are spent |
| 2 | **Route data → shared JSON**, and **N0 network data + N1 trip planner** (pure, tested) | Both games need these. Write once. |
| 3 | **U1 → U2 → U3**: core sim in C# with golden tests, one route end to end, touch controls | The reach problem (W1) |
| 4 | **U4 quality tiers + U6 Play Store** (internal testing first) | The app the players are asking for |
| 5 | **Network legs (N3, N4) with Highlights mode**, in shared data, drawn by both games | The length problem (W2) and the signature feature |
| 6 | U5 parity, P4 KTX2 (web), and the §4.3 feature picks in order (Rajdhani livery + rake builder, daily challenge, ride-along, clip export, neutral sections + faults, fog season, career, Vande Bharat…) | Depth, retention, authenticity. The cheap picks (1–2) can slot in earlier between bigger steps. |
| Later | U7 iOS, Guwahati corridor, weekly seeded challenge, P6/P7 phone-browser preset for the web game | |

---

## 8. Decisions for the owner

- [ ] **Mobile is a scope change** (the MVP spec lists it as out of scope). Go ahead?
- [ ] **Unity 6 native app** *(recommended for best performance)*, decided after the U0 test build's numbers? Or Godot 4 if the owner prefers an engine with no licence terms at all?
- [ ] A **separate repository** for the Unity app, with route data shared as JSON?
- [ ] Budget-phone target: **60 FPS goal with a 30 FPS floor** on the Low tier. Agreed?
- [ ] Which Android phones can the owner test on? At least one should have a Mali GPU (most Indian phones are MediaTek).
- [ ] Start with **P10 (draw-call breakdown)**, then **P1 (reversed depth buffer)**? Each will be described in detail before any code changes.
- [ ] Network: is it fine to present trips as **real numbered services** (verified and labelled)?
- [ ] Add **Guwahati** to the network after the starter corridors?
- [ ] iOS later needs an Apple developer account (US$99/year), a **paid service**. Defer?

---

## 9. Sources

**Engine choice (native)**
- Engines for mobile, 2026 (Unity first for low-end Android; Unreal build sizes; Godot on Mali/Adreno): https://oceanviewgames.co.uk/blog/posts/unity-vs-godot-vs-unreal-mobile-games · https://www.gametactics.io/blog/unity-vs-godot-for-mobile-games · https://appradar.com/blog/mobile-game-engines-development-platforms. These are industry opinion pieces, not controlled benchmarks, which is why U0 measures on our own scene.
- Unity pricing (Personal up to US$200k): https://unity.com/pricing-updates · Runtime Fee cancelled: https://unity.com/blog/unity-is-canceling-the-runtime-fee · splash screen optional in Unity 6: https://unity.com/blog/an-open-letter-to-our-community
- Unity on browser vs native (GPU close to native; CPU-side draw dispatch and multithreaded work slower): https://docs.unity3d.com/Manual/webgl-performance · https://blog.unity.com/fr/technology/benchmarking-unity-performance-in-webgl
- Unity meshopt for glTF: https://docs.unity3d.com/Packages/com.unity.meshopt.decompress@0.2/manual/index.html

**Mobile and web platform**
- Capacitor Android requirements: https://capacitorjs.com/docs/android
- Web on Android (WebView vs Custom Tabs vs TWA): https://web.dev/articles/web-on-android
- TWA quick start / Digital Asset Links: https://developer.chrome.com/docs/android/trusted-web-activity/quick-start
- WebView vs Chrome WebGL speed (forum report, not a benchmark): https://forum.babylonjs.com/t/webgl2-perfomance-issue-on-android-embeded-webview-vs-chrome/1319
- WebGPU in Chrome 121 on Android: https://developer.chrome.com/blog/new-in-webgpu-121
- WebGPURenderer docs / fallback: https://threejs.org/docs/pages/WebGPURenderer.html · WebGL vs WebGPU comparison (2025): https://ics.media/en/entry/250501/
- R3F native meshopt GLB failures: https://discourse.threejs.org/t/glb-asset-loading-fails-on-android-with-undefined-match-error/75180
- Thermal throttling study (up to 34%): https://arxiv.org/pdf/1904.09814 · Android thermal API: https://developer.android.com/games/optimize/adpf/thermal
- WebGL context loss: https://registry.khronos.org/webgl/extensions/WEBGL_lose_context
- WebView media gesture setting: https://developer.android.com/reference/android/webkit/WebSettings
- Play target API 36 from 31 Aug 2026: https://developer.android.com/google/play/requirements/target-sdk
- Play size limits: https://developer.android.com/guide/app-bundle/faq · https://support.google.com/googleplay/android-developer/answer/9859372
- India chipset share 2025 (Counterpoint via FoneArena): https://www.fonearena.com/blog/474743/india-smartphone-market-2025-counterpoint.html
- India price segments 2025 (IDC): https://www.idc.com/resource-center/press-releases/india-smartphone-market-2025-2026/
- Phones above ₹30k: https://www.businesstoday.in/technology/news/story/over-1-in-5-smartphones-sold-in-india-cost-more-than-rs-30000-apple-sees-highest-ever-value-share-report-514235-2026-02-02
- Trainz mobile controls: https://wiki.trainzsimulator.com/wiki/Mobile-area-driving-train_controls

**Rendering performance**
- Log depth disables early-Z: https://discourse.threejs.org/t/beware-of-logarithmic-depth-buffer-it-can-degrade-scene-performance/88495
- Reversed depth PR (faster than log depth): https://github.com/mrdoob/three.js/pull/29445 · example: https://threejs.org/examples/webgl_reverse_depth_buffer.html
- Texture formats for WebGL (Don McCurdy): https://www.donmccurdy.com/2024/02/11/web-texture-formats/
- WebP vs KTX2 GPU memory: https://discourse.threejs.org/t/webp-vs-ktx2-for-web-textures/58651
- Installed Three.js 0.187: `reversedDepthBuffer` requires `EXT_clip_control` (`node_modules/three/src/renderers/webgl/WebGLCapabilities.js`)

**Competitors and players**
- Highbrow Indian Train Simulator (App Store, India): https://apps.apple.com/in/app/indian-train-simulator/id1030248722
- Installs, rating, revenue split (AppGoblin): https://appgoblin.info/apps/com.HighbrowInteractive.IndianTrainSim/trends
- Ad complaints on a similar Indian title: https://sourceforge.net/app/indian-train-simulator-2022/android/
- MSTS IR route collection: https://sites.google.com/view/msts-ir-newbie/copy-of-route-collection
- InTrainSim (Kavach as a paid feature): https://intrainsim.com/
- Train Sim World 6 features (random faults, signal delays, announcements and passenger ambience, conductor mode): https://live.dovetailgames.com/live/train-sim-world/articles/article/6-things-tsw6 · https://store.epicgames.com/news/listen-out-for-the-unexpected-in-train-sim-world-6
- Highbrow ITS story mode, Custom mode, loco line-up: https://apps.apple.com/fi/app/id1030248722?l=fi · https://cafebazaar.ir/app/com.HighbrowInteractive.IndianTrainSim?l=en · story-mode reviews: https://gamebrain.co/game/indian-train-simulator-game
- SimRail dispatcher role and timetable: https://store.steampowered.com/app/1422130/SimRail/
- Trainz Simulator 3 (mobile): driver commands, sessions, simple/realistic modes: https://info.trainzsimulator.com/ts3 · https://apps.apple.com/us/app/id1184768808
- Train Sim World 6 review analysis: https://vaporlens.app/app/3656800/train_sim_world_6
- TSW services: https://support.dovetailgames.com/hc/en-us/articles/29235950071314
- TSW5 route hopping: https://live.trainsimworld.com/news/tsw5-san-bernardino-route-hopping
- TSW routes "too limited in length": https://forums.dovetailgames.com/posts/1062721
- Open Rails timetable mode: https://open-rails.readthedocs.io/en/1.3.1/timetable.html
- Derail Valley store and review analysis: https://store.steampowered.com/app/588030/ · https://vaporlens.app/app/588030/derail_valley · licences: https://manual.derailvalley.com/wiki/Career
- SimRail: https://store.steampowered.com/app/1422130/SimRail/
- Rail Route: https://vaporlens.app/app/1124180/rail_route
- Trainz subscription complaints: https://forums.auran.com/threads/an-open-letter-to-n3v.168322
- DLC price backlash: https://kotaku.com/one-games-dlc-costs-3000-and-thats-on-sale-1733919988
