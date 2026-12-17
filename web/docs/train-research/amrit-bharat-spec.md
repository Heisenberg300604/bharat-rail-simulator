# Amrit Bharat Express: research spec (research phase, no modelling yet)

Compiled 2026-12-17 for Bharat Rail Simulator (web). Brief: `web/docs/NEW_TRAINS_BUILD_PROMPT.md` §2, §3, §5.
Reference images: `web/docs/train-refs/amrit-bharat/` (log: `INDEX.md`), contact sheet:
`web/docs/train-research/amrit-bharat-contact-sheet.html`.

Source quality, best first: CLW / PIB / Parliament answers, then trade press (Indian Infrastructure,
Swarajya), then Wikipedia. Some official pages (pib.gov.in press releases, the CLW press-release PDF,
irfca.org) refused automated fetches (HTTP 403 or an error page). Where that happened, the fact comes
from a search-engine extract of that page or from a secondary report, and it is marked **(secondary)**.
Anything without a source is labelled **GAME ASSUMPTION**.

---

## A. Hard facts

### A1. Introduction and versions

| Item | Value | Source |
|---|---|---|
| First service | Flagged off 30 Dec 2023 (Ayodhya), commercial service 1 Jan 2024 | Wikipedia "Amrit Bharat Express", citing Hindustan Times, 27 Dec 2023; PMO photo on Commons (`File:Prime Minister Narendra Modi flagging off Amrit Bharat Express.jpg`, GODL-India) |
| Concept | Non-AC, long-distance, LHB-based **push-pull** train with a locomotive at each end | PIB backgrounder "Amrit Bharat Express: Transforming Affordable Long-Distance Rail Travel", 17 Jan 2026, https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/jan/doc2026117760201.pdf ; Wikipedia "Amrit Bharat (trainset)" |
| Coach builder | ICF Chennai (some RCF Kapurthala) | Wikipedia "Amrit Bharat (trainset)" infobox; Indian Express, Jan 2025 (50 trainsets of v2.0 from ICF within two years) |
| **1.0** (2023) | 22 coaches: 12 SL + 8 GS (unreserved) + 2 SLR. Semi-permanent couplers and covered vestibules. All non-AC. | Wikipedia "Amrit Bharat (trainset)" (refs: Times of India, Hindustan Times, Financial Express) |
| **2.0** (prototype Jan 2025) | 12 upgrades announced by the Railway Minister at ICF on 10–11 Jan 2025. Visible to a modeller: **semi-automatic couplers** replace the semi-permanent ones, a **sealed gangway**, **external emergency lights**, and an added **pantry car**. Also EP-assisted brakes, modular toilets and talk-back. Still all non-AC. | Wikipedia "Amrit Bharat (trainset)" (refs: Indian Express, ABP Live 2025); trak.in / vajiramandravi summaries (secondary); Lok Sabha unstarred Q.1678 of 30 Jul 2025 lists "jerk-free semi-automatic couplers" (search extract, secondary) |
| Current non-AC formation (official) | **22 = 11 GS + 8 SL + 1 pantry car + 2 "Second Class-cum-Luggage-cum-Guard Van" (SLRD, with a Divyangjan compartment)**. 30 trains running, 9 more announced. | PIB backgrounder, 17 Jan 2026 (read directly) |
| **3.0** (first rake left ICF on 26 Aug 2026) | 22 coaches, the first in the series to mix **AC and non-AC** classes: 1 1A + 2 2A + 6 3A + 6 SL + 4 GS + 1 pantry + 1 power car + 1 Divyangjan-cum-guard brake van. New interior colour schemes. Route not yet assigned. Exterior livery not described. | Swarajya, 26 Aug 2026, https://swarajyamag.com/news-brief/first-amrit-bharat-30-trainset-leaves-chennais-icf-with-22-coaches ; interiors: trak.in, 24 Oct 2026 |

**Conflict: formation.**

| Version | Source | Composition | Total |
|---|---|---|---|
| 1.0 | Wikipedia (refs: TOI 2023) | 12 SL + 8 GS + 2 SLR | 22 |
| 1.0 | Wikipedia "Amrit Bharat Express" | 10 SL + 10 GS + 2 parcel | 22 |
| 2.0 / current | PIB backgrounder, Jan 2026 | 8 SL + 11 GS + 1 PC + 2 SLRD | 22 |
| 3.0 | Swarajya, Aug 2026 | 1A + 2×2A + 6×3A + 6 SL + 4 GS + PC + power car + SLRD | 22 |
| 3.0 | Jagran / Wikipedia | 1A + 2×2A + 6×3A + 6 SL + 4 GS + 2 Divyangjan + AC pantry + 2 power cars | 24 (Jagran says "22"; its list does not add up) |

**Pick:** the PIB January 2026 composition (8 SL + 11 GS + 1 PC + 2 SLRD). It is the newest
official figure for the non-AC train most players will recognise. 3.0 is too new and has no exterior
photos, so it is left out. For the game's 12-coach default, see the build sheet (C3).

### A2. Locomotives

| Item | Value | Source |
|---|---|---|
| Arrangement | One loco at each end (push-pull). The trailing loco is coupled **blunt end to the train**: each converted loco has **one aerodynamic cab** (the outer end) and its original conventional cab at the other end. | CLW target "convert 55 pairs of existing WAP-5 locomotives to push-pull compliant variant with one-side aerodynamic cab" (CLW press release 18 Oct 2024, via search extract, secondary); Indian Infrastructure, 22 Oct 2024; IRFCA loco record 35030 "aerodynamic cab on one side, conventional … cab on another side, HOG and Push-Pull enabled" (search extract, secondary); confirmed by photo `ab-door-gangway-02` (SHC–LTT), which shows the loco's flat cab end coupled to the SLR |
| Classes | **WAP-5** conversions by CLW (first pair 18 Oct 2024; 35027/35028/35029/35030 seen in photos and records). Also **WAP-7** push-pull units ("WAP-7 AB", aerodynamic cab, built at BLW) on newer rakes. | Indian Infrastructure 22 Oct 2024; Wikipedia WAP-5 (35027/35028 named); Wikipedia "Amrit Bharat (trainset)" ("WAP-5 or WAP-7AB"); Railpost Mar 2026 (CLW 800th-loco batch included a WAP-5 push-pull aerodynamic pair); UNI: BLW built its 50th Amrit Bharat push-pull loco in FY 2026-27; photo `ab-loco-front-03` (Panvel–Alipurduar) shows a WAP-7-style aero cab in AB livery |
| Note on the first rake | The 2023 rake used WAP-5s 35027/35028, which carry the 2020 Tejas-style one-ended streamlined body (CLW). | Wikipedia WAP-5; photos `ab-loco-34-01/02` (35028, "WAP5" on the nose) |
| What CLW changed | Push-pull compatibility, one-side aerodynamic cab, FRP cab interior, impact-resistant windscreen, FRP driver's desk, real-time information system, remote monitoring, **KAVACH 4.0** | CLW press release 18 Oct 2024 (search extract, secondary); Indian Infrastructure 22 Oct 2024 |
| WAP-7AD (separate class) | Aerodynamic WAP-7, first unit 37873 (Sep 2025), 180 km/h design speed, planned for Amrit Bharat | Wikipedia WAP-7 (uncited infobox); Commons `File:TUGHLAKABAD WAP7 AD 37873 AT THRISSUR` |

**WAP-5 base figures (verifying the game's `LOCOMOTIVES.wap5` entry):**

| Figure | Game value | Source value | Source |
|---|---|---|---|
| Wheel arrangement | Bo-Bo, 4 axles | Bo'Bo' | Wikipedia WAP-5; IRFCA FAQ (cited in ASSET_CREDITS) |
| Mass | 78 t | 78 t, 19.5 t axle load | same |
| Starting TE | 258 kN | 258 kN | same |
| Power | 4,474 kW | 6,000 hp (4,474 kW); the 2018 upgrade made "4,500 kW" standard | Wikipedia WAP-5 (the page also shows "5440 HP" in a table, an internal conflict) |
| Regen brake | 160 kN | 160 kN | Wikipedia WAP-5 |
| Max speed | 160 km/h | 160 km/h in service | Wikipedia WAP-5 |
| Length over buffers | 18,162 mm | 18,162 mm (16,880 over headstocks) | Wikipedia WAP-5 spec table |
| Width | not in game | 3,142 mm | Wikipedia WAP-5 |
| Height (pantograph locked down) | not in game | 4,237 mm | Wikipedia WAP-5 |
| Bogie centres | not in game | 10,200 mm | Wikipedia WAP-5 spec table |
| Bogie wheelbase | not in game | 2,800 mm (axles ±1.40 m) | Wikipedia WAP-5 spec table |
| Wheel diameter | not in game | 1,092 mm new / 1,054 half-worn / 1,016 worn | Wikipedia WAP-5 |

**Verdict:** the game's WAP-5 physics agree with the sources. No source gives different traction figures
for the Amrit Bharat conversion. The conversion changes the cab, couplers and electronics, not the
traction package, so **reuse the `wap5` physics unchanged** (the rear loco adds mass; see C).
**Not found:** an official length over buffers for the converted loco with its aerodynamic nose. The
streamlined end probably adds length beyond 18,162 mm, but no figure was found (**GAME ASSUMPTION**, C1).

**WAP-7 figures** (for a future WAP-7 AB variant; Wikipedia WAP-7, mostly uncited): Co-Co, 123 t,
20,562 mm over beams, 3,152 mm wide, 4,255 mm high, wheels 1,092 mm, 4,740 kW maximum, 322.4 kN
starting TE, 140 km/h (AD variant 180 km/h).

### A3. Speed

| Source | Figure |
|---|---|
| Wikipedia "Amrit Bharat Express" infobox | 130 km/h maximum, 160 km/h design (uncited) |
| Wikipedia "Amrit Bharat Express" body | 110–130 km/h (uncited) |
| Wikipedia "Amrit Bharat (trainset)" infobox | 160 km/h (uncited) |
| LHB coach page | non-AC LHB stock 130 km/h, AC 160 km/h |
| Swarajya / Railway Supply, Jan 2026 | RDSO-approved 130 km/h trials, Ahmedabad–Mumbai |

**Pick: 130 km/h** as the service maximum. It agrees with the non-AC LHB limit and the RDSO trials,
and the 160 km/h figures are uncited. Implement it as a consist speed cap, with the loco's own
`locoMaxKmh` left at 160.

### A4. Coaches

| Item | Value | Source |
|---|---|---|
| Type | LHB (Linke-Hofmann-Busch) stainless-steel shells, non-AC: LWSCN sleeper (80 berths), LWS/LS general (100 seats), LSLRD / SLR guard-luggage coach | Wikipedia "LHB coach"; PIB Jan 2026 |
| Body length | 23,540 mm (24,000 mm over couplers) | Wikipedia "LHB coach" (Telegraph 2012) |
| Width | 3,240 mm | same |
| Height | 4,039 mm (non-AC standard) | same (uncited) |
| Bogie centres | 14,900 mm | same |
| Wheel diameter | 915 mm new (855 worn) | same |
| Floor height | 1,320 mm | Wikipedia "Amrit Bharat (trainset)" |
| Average mass | 39.5 t | Wikipedia "LHB coach" |
| Couplers | 1.0: semi-permanent couplers, no jerk. 2.0: "semi-automatic couplers". Standard LHB stock uses AAR Type-H tightlock CBC. | NDTV via Wikipedia; Lok Sabha Q.1678 (secondary); Wikipedia "LHB coach" |
| Gangway | 1.0: "fully covered vestibules". 2.0: "fully sealed gangway". | Hindustan Times / Financial Express via Wikipedia; Wikipedia "Amrit Bharat (trainset)" |

### A5. Lamps

| Lamp | What the photos show | Source |
|---|---|---|
| Main headlamp | A **single LED cluster at the centre of the grey header band** above the windscreen, roughly 3.4 m above the rail | `ab-cab-exterior-01` (close-up, 35028), `ab-loco-front-01` |
| Lower lamps | **Two rectangular lamp units** on the orange nose, either side of the flag, roughly 2.0 m above the rail, about ±0.95 m from the centreline. Probably white auxiliary / marker lamps that also show red when trailing (Indian practice) | `ab-loco-front-01/02`; the red/white function is a **GAME ASSUMPTION** (not visible in the photos) |
| Tail / flasher | No dedicated red tail lamp was identified on the aerodynamic nose. The SLR coach ends carry the usual LHB red tail/flasher positions. | **GAME ASSUMPTION** |
| Coach exterior emergency lights (2.0) | Mentioned in sources, not identified in the photos | trak.in / vajiramandravi (secondary) |

### A6. Livery (read from photos; approximate)

Hex values were sampled with a pixel-median script from `ab-loco-front-01` (hazy daylight) and
`ab-loco-34-01` (overcast), then balanced by eye against the evening shots. They are approximate (±10% in
lightness). No official RAL or paint codes were found.

| Element | Approx. hex | Where |
|---|---|---|
| AB orange | **#EE6A1A** (measured #E25804 to #F46302 in daylight) | loco nose, cab sides, roof, waist bands; coach roof, waist stripe, doors, diagonal stripes |
| Dark grey | **#474D52** (measured #444B51, #4C5054) | loco body sides, coach end walls |
| Light (warm) grey | **#8A8784** | loco side diagonal panel; coach diagonal stripe partner |
| Coach body grey | **#5D5D5C** (mid grey, a little lighter than the loco) | coach sides |
| Loco header band / windscreen surround | **#5A5F63** | grey band holding the LED headlamp |
| Underframe / skirt | **#1A1B1D** | bogies, skirt, buffer beam (black-grey) |
| Yellow edge strip | **#F2C200** | vertical strip on coach end corners (`ab-door-gangway-01`, `ab-livery-02`) |
| Emergency window frame | **#C8282A** (red) | GS coaches: red frame around the emergency-exit windows (`ab-side-01`) |
| Lettering | orange "SECOND CLASS" / "सामान LUGGAGE" in sans capitals on the grey; "भारतीय रेल" at the waist; orange coach numbers (e.g. 254021, 258718) near the end; orange zonal code ("NR", "NF") above the destination board | `ab-side-01/02`, `ab-door-gangway-02`, `ab-livery-*` |

**Stripe geometry:**
- **Coach side:** orange roof down to the cant rail. Mid-grey body. One orange stripe about 0.30 m tall along
  the bottom of the window line (window sill to roughly 0.3 m below it), running the full length and
  interrupted only by the doors. Doors are orange. Near each coach end there are **2–3 short orange vertical
  ticks** above the windows (`ab-side-02`).
- **Coach end wall (outer corner region and luggage-coach ends):** dark grey with **broad diagonal bands at about 40–45°**,
  orange then light grey, running from upper left to lower right. There is a yellow vertical strip on the
  extreme corner edge, and orange at the bottom corner.
- **Loco:** orange nose, roof and cab (on the 2023 locos 35027–35029 the whole nose is orange; the CLW conversion 30079, `ab-loco-34-04`, has a **grey lower nose with an orange chin cap** and "WAP 5 CLW 30079" lettering, so there are at least two nose variants). The side is dark grey with a **large light-grey parallelogram** whose
  front edge leans back at roughly 60°. An orange waist band (~0.35 m) runs at the headlamp level from the nose
  along the side. An orange triangle or diagonal sits at the blunt (inner) end. "WAP5" and the loco number are
  black on the orange nose, and an Indian flag sits between the lower lamps. On the first rakes the Hindi
  "अमृत भारत" sits in a band on the nose.

---

## B. Image log summary

See `web/docs/train-refs/amrit-bharat/INDEX.md` for every file. **Kept: 36 images** (front 3, three-quarter 4,
side 2, rear 0, roof 1, underframe-bogie 1, door-gangway 3, cab-exterior 3, cab-interior 0, interior-seating 0
(3 linked), livery-variants 7, blueprints-diagrams 0, loco-base 12), plus 9 link-only entries. 21 downloaded files
were deleted after review (route maps, duplicate destination boards, low-resolution frames).
The 40 target (and the later 80+ request) was **not** reached. Coverage is honest: Wikimedia Commons is the only clearly licensed source, and Commons has **no
true side-on photo of the aerodynamic loco, no roof shot, no cab interior, no bogie close-up and no
drawings** of Amrit Bharat. Those views are covered by standard WAP-5/WAP-7 base images (same bogies and
roof) or logged as **links only** (news and IRFCA images, which are not redistributable).

---

## C. Build sheet

### C1. Locomotive (aerodynamic push-pull WAP-5, "wap5-ab")

| Parameter | Value to model | Basis |
|---|---|---|
| Length over buffers / couplers | **18.70 m** (GAME ASSUMPTION: 18.162 m + about 0.54 m for the streamlined nose at one end) | No official figure for the converted loco was found. Re-check against a side-on photo before modelling. The alternative is 18.162 m with the nose fitted inside it. |
| Body width | 3.142 m | Wikipedia WAP-5 |
| Body roof height above rail | ~3.95 m (pantograph locked down 4.237 m) | front-photo measurement (D) / Wikipedia |
| Bogie centres | 10.20 m | Wikipedia WAP-5 |
| Axle offsets (half bogie wheelbase) | ±1.40 m | 2,800 mm bogie wheelbase |
| Wheel radius | 0.546 m (new, 1,092 mm) | Wikipedia WAP-5 |
| Mass / power / TE / regen / max speed | 78 t / 4,474 kW / 258 kN / 160 kN / 160 km/h | as in the game's `wap5` entry, verified above |
| Train speed cap | 130 km/h | A3 |
| Front (aerodynamic) end | Nose sloping back about 20–25° from the vertical from ~1.3 m to the windscreen bottom (~2.5 m). One-piece windscreen ~2.5 m wide × ~0.7 m tall with heavily rounded corners and a dark-grey surround, two pantograph-style wipers. A grey header band (~0.3 m) above it with a central LED headlamp. Roof edge chamfered. Corner chamfers wrap the nose sides. | photos `ab-loco-front-01/02`, `ab-cab-exterior-01` |
| Lower lamps | 2 units, ~0.20 × 0.28 m, centres at y ≈ 2.0 m, z ≈ ±0.95 m | measured (D) |
| Inner (blunt) end | Standard WAP-5 flat cab: small cab door, conventional end, no streamlining | `ab-door-gangway-02` |
| Roof | Two pantographs (as on the WAP-5), roof equipment, air horns on the cab roof each side of the headlamp box | `ab-loco-34-01`, `ab-cab-exterior-01` |
| Skirt | Deep black-grey skirt/buffer beam below the nose with a hose/coupler cluster. No side buffers visible on the aerodynamic end. | `ab-loco-front-01` |
| Materials (≤ 8) | AB_Orange, AB_DarkGrey, AB_LightGrey, AB_Black (underframe/skirt), Glass, Lamp, Metal/rubber | brief §3 |
| Lamp anchors | `measureLampAnchors(parts, { headY: 3.40, markerY: 2.0, markerZ: 0.95 })` | measured (D) |

### C2. Coaches: livery only, or new geometry?

The existing `lhb-red.glb` is an **LHB 3AC (LWACCN)** with large sealed AC windows (`gameConfig.js`
comment beside `COACH_MODELS`). Amrit Bharat coaches are **non-AC** LHB shells.

| Coach | What differs from `lhb-red.glb` | Verdict |
|---|---|---|
| **SL (sleeper)** | Same shell, length, bogies, door positions and roof profile. The windows are the openable non-AC type with **horizontal bars** behind the glass, about the same size and bay rhythm as the 3AC. No roof-mounted AC packages (3AC has roof AC units; non-AC SL has a smooth roof with ventilators). | **Livery only** is acceptable at gameplay distance (orange roof, grey body, orange sill stripe, orange doors, end-wall diagonals via `liveryArt.js`). Optional: hide the AC roof units if they are separate geometry, and darken the glass so the bars read as a texture. |
| **GS (general)** | As SL, plus **red emergency-window frames** on some windows (`ab-side-01`). Window count and rhythm are close to SL. | **Livery only** (red frames can be painted on the canvas next to window positions; glass stays as is). |
| **SLR / SLRD (guard + luggage, the coach next to each loco)** | Half the side has **no windows**: a large **roller-shutter luggage door** with "सामान LUGGAGE" lettering, then a guard compartment and a small passenger section (`ab-door-gangway-02`, `ab-livery-01`). | **New geometry needed.** The shutter section cannot come from a livery, because the 3AC windows are glass geometry. These are the two coaches seen in every loco shot, so they matter. Make one `lhb-slr.glb` variant from `lhb-red.glb` (fill the windows on the luggage half, add the shutter), or a procedural panel. Estimated extra: ~1 GLB of <1 MB. |
| Pantry car (2.0+) | Non-AC pantry: different window pattern, roof vents | Use the SL livery coach (GAME ASSUMPTION) |

**Overall verdict:** SL and GS can be **livery-only on `lhb-red.glb`** (zero new geometry; a `COACH_MODELS`
entry `lhb-amrit` with `livery: 'amrit'` + `recolour: [LHB_RED, LHB_GREY_BAND]` + roof/end `swap`).
The **SLR end coaches need new geometry** (one variant). The 3AC-vs-non-AC window difference (bars,
roof AC units) is a known compromise. Say so to the owner, who can choose a non-AC window variant later.

Livery recipe for `coachLiveries.js` (heights from `LHB_BODY`):
- `p.y > sideTop (3.38)` → orange `#EE6A1A` (roof)
- body → mid grey `#5D5D5C`
- stripe: `windowBottom − 0.30 … windowBottom` (1.76–2.06 m) → orange
- doors (the red `LHB_RED` door colour) → orange; end walls → `#474D52` with the diagonal art (canvas)
- canvas art (`liveryArt.js`): orange/light-grey 45° diagonals in the last ~2.5 m at each end, the 2–3
  orange vertical ticks above the windows near each end, and orange lettering "SECOND CLASS"/"SLEEPER" (generic,
  no real numbers)

### C3. Consist

| Option | Coaches | Length (coaches + 2 locos) | Note |
|---|---|---|---|
| **Default (owner)** | 12: `SLR, GS, GS, SL, SL, SL, SL, SL, SL, GS, GS, SLR` (2 SLR + 4 GS + 6 SL) | 12 × 24.0 + 2 × 18.7 ≈ **325 m** | GAME ASSUMPTION order: real rakes put GS next to the SLRs at both ends and SL in the middle (Wikipedia formation table, 1.0/2.0: SLR, GS…, SL…, PC, SL…, GS…, SLR) |
| Real (optional) | 22: SLR, 5 GS, 4 SL, PC, 4 SL, 6 GS, SLR (8 SL + 11 GS + PC + 2 SLR; PIB) | 22 × 24.0 + 37.4 ≈ **565 m** | |

Mass for physics: 2 locos × 78 t + n × 39.5 t (Wikipedia LHB average). Push-pull: both locos powered
in reality. **GAME ASSUMPTION:** the game keeps single-loco traction figures and adds the rear loco only
as mass, unless the owner wants both locos' TE counted (that would double TE/power to 516 kN / 8,948 kW).

### C4. Game assumptions (complete list)

1. Converted loco length 18.70 m over couplers (nose adds ~0.54 m to 18,162 mm). Unverified.
2. Nose geometry (slope angle, windscreen size, chamfers) from photos only, ±10%.
3. Lower nose lamps are white head/marker lamps that also serve as red tail lamps when trailing.
4. Livery hex values read from photos (no official paint codes).
5. Coach stripe heights placed on the `lhb-red.glb` body proportions (1.76–2.06 m stripe).
6. SL and GS drawn on the 3AC shell (sealed windows, roof AC units) instead of non-AC barred windows.
7. Pantry car drawn as an SL.
8. 12-coach game order SLR-GS-GS-SL×6-GS-GS-SLR.
9. Rear loco: mass only, no added traction (decision for the owner).
10. Speed cap 130 km/h (sources conflict; chosen as above).
11. 3.0 (AC) version left out: no exterior photos and no confirmed livery.
12. The WAP-7 AB variant is not modelled now (one loco GLB first).

---

## D. What I learned from the images

**Scale used.** Front proportions come from `ab-loco-front-01` (Commons `Amrit Bharat trainset.jpg`,
1200 × 736 px, near-frontal ¾). The reference is the WAP-5 body width 3.142 m, which spans ≈ 285 px on the
nose, so **≈ 91 px/m**. Rail top is taken at the bottom of the skirt/wheel contact. Perspective error is ±10%.
Coach checks used the LHB 23.54 m body and the ~1.0 m wide LHB door (`ab-side-02`).

| Measured (front of the aerodynamic loco) | px | m above rail / size |
|---|---|---|
| Top of body roof edge | 350 | ~3.85 m |
| Header band (LED headlamp) | 300–330 | ~3.3–3.6 m |
| Windscreen top / bottom | 295 / 230 | ~3.24 / ~2.53 m |
| Windscreen width | ~205 | ~2.25–2.5 m |
| Lower lamp centres | 187 | ~2.05 m, ±87 px → **±0.95 m** |
| Bottom of the orange nose | 110 | ~1.2 m (black skirt below) |

- **Nose vs a standard WAP-5/WAP-7.** A standard WAP-5 (CLW, `loco-base`) has a flat, slightly raked
  cab front with two flat windscreens and twin headlamps on the roof dome. The WAP-7 is a flat-faced box
  with two windscreens and a roof-dome headlamp pair. The Amrit Bharat cab replaces this with a
  **Vande Bharat-like wedge**: an inclined lower nose, a **single wraparound windscreen**, a grey header band
  with one central LED headlamp, two lamps low on the nose, and a deep black skirt. It resembles the 2020
  Tejas WAP-5 (`loco-base`, 35013) but is more angular and has a bigger windscreen. The rear (inner) end
  is a conventional flat WAP-5 cab.
- **Headlamp cluster.** One wide LED unit centred in the header band. Two small air horns stand on the roof
  above the cab, one each side.
- **Loco livery geometry.** Orange wraps the whole nose and roof, and the cab-side door is orange.
  The rest of the side is dark grey with a large light-grey parallelogram, and an orange waist band runs
  back from the nose at the lamp level.
- **Coach livery geometry.** Orange roof; mid-grey sides; orange sill stripe under the windows, broken by
  the doors; orange doors; short orange ticks near each end. End walls are dark grey with 45° orange and
  light-grey diagonals and a yellow corner edge. Destination boards are yellow or grey with the diagonal motif.
- **Roof equipment.** Loco: two pantographs, roof resistors/insulators as on the standard WAP-5 (`loco-base`).
  Coaches: a plain non-AC LHB roof, orange, with no AC packages.
- **End wall / gangway.** Coach-to-coach gaps are short, with a dark enclosed vestibule (1.0 covered; 2.0
  sealed). Between the loco and the SLR there are a coupler and a hose cluster, with no buffers on the coach
  (`ab-door-gangway-02`).
- **Converted locos keep their old numbers.** CLW conversions run as 300xx (30079 seen), and the 2023 pair are 35027/35028/35029.
- **Version tells.** Coach numbers beginning **25xxxx** (254021, 258718, 25718x) are 2025 builds (2.0). The
  2023 rake (35027/35028) has "अमृत भारत" on the nose. Later WAP-7-based aerodynamic cabs (`ab-loco-front-03`,
  Panvel) have a flatter, more vertical windscreen frame and the same colours.
