# Vande Bharat (chair car trainset): research spec sheet

Research phase only. No modelling and no game code yet. Written 2026-12-17.
Scope (owner decisions): model the **chair car Vande Bharat** (VB 1.0/2.0 body) in **white-blue** and **saffron-grey (orange)** liveries. Game default is **8 cars**, with 16 optional. The **Sleeper** variant is researched below but **not modelled**.

Reference images: `web/docs/train-refs/vande-bharat/` (index: `INDEX.md`). Contact sheet: `web/docs/train-research/vande-bharat-contact-sheet.html`.

## Sources used (short keys)

| Key | Source | What it gives |
|---|---|---|
| **[IRIMEE-T18]** | S. Das (Professor, IRIMEE, Indian Railways), *Introduction to Train 18*, https://rskr.irimee.in/sites/default/files/Introduction%20of%20Train%2018.pdf (80-page slide deck) | **ICF general-arrangement drawings of the DTC, MC, TC and NDTC/EC, fully dimensioned.** Also formation, 24 x 16 = 384 m, floor 1,320 mm, coupler 940 mm, gangway 1,954 x 1,150 mm, axle load, brakes, door system, nose cone. This is the main modelling source. |
| **[IRIMEE-SSB]** | Trainset Depot Shakurbasti, *Trainset maintenance experience*, https://rskr.irimee.in/sites/default/files/Trainset%20maintenance%20experience%20SSB.pdf | VB 1.0 (rakes 1 and 2) performance: 0–100 km/h 50 s, 0–160 km/h 182 s, max TE 800 kN, ED brake 94 kN per MC, braking distances, equipment per car. |
| **[PIB-2022]** | PIB "specific document", Nov 2022, https://static.pib.gov.in/WriteReadData/specificdocs/documents/2022/nov/doc20221111123501.pdf | VB 2.0 against VB 1.0: 392 t vs 430 t, 0–160 km/h 140 s vs 145 s, Kavach, flood proofing 650 mm vs 400 mm, NDTC moved to the middle, signal exchange lights. |
| **[IR-SPEC-2022]** | Railway Board, *Specifications and Standards for Vande Bharat Trains* (tender, Apr 2022), archived at https://web.archive.org/web/20230829134643/https://indianrailways.gov.in/railwayboard/rb/tender/1651132598426_4_SpecificationsandStandardsforVandeBharatTrains_TrainsetspecMDspec39804-04-22.pdf | Performance spec for the next generation (sleeper, chair car): 160 km/h service and 180 km/h test, 17 t axle load, lamp rules (headlight, flasher, tail, marker colours), AAR "H" tight-lock CBC at driving ends, 4-car basic unit. It is a tender spec, not the as-built ICF design. |
| **[TSA]** | TSA (motor supplier) reference page, https://tsa.at/tsa-referenzen/tsa-traction-motor-and-tsa-gearbox-for-india-normal-high-speed-emu-train-18/ | Motor TME 49-35-4: 320 kW nominal, for "44 rakes of Vande Bharat type trains". |
| **[WP]** | Wikipedia, *Vande Bharat (trainset)*, https://en.wikipedia.org/wiki/Vande_Bharat_(trainset) (last resort) | Rake tables per generation, wheel diameter 952 mm, the 210 kW per motor figure and power totals, dates. It cites RDSO manuals that block automated download (HTTP 403). |
| **[WP-SL]** | Wikipedia, *Vande Bharat Sleeper Express*, https://en.wikipedia.org/wiki/Vande_Bharat_Sleeper_Express | Sleeper dates, routes and formation (cites PIB, NFR, NR and SWR press releases). |

The RDSO maintenance manuals (`rdso.indianrailways.gov.in/.../VANDE_BHARAT_Volume_2.pdf` and the V2 manual chapter 1) return HTTP 403 to automated clients, and their Wayback copies are empty. They were **not read**. Figures [WP] attributes to them are marked as such.

---

## A. Hard facts (cited)

### A1. Variants in service

| Variant | Dates | Notes | Source |
|---|---|---|---|
| **VB 1.0 "Train 18"** (2 rakes, 16 car) | Rake 1 NDLS–BSB from 17 Feb 2019 (commercial 15 Feb 2019 per WP); rake 2 NDLS–SVDK from 05 Oct 2019 | White with blue, original "Train 18" nose | [IRIMEE-SSB], [WP] |
| **VB 2.0** (16 car) | Trials Sep 2022; Gandhinagar–Mumbai from 30 Sep 2022 | 392 t (vs 430 t). NDTC (executive) cars moved to the middle. Bigger cab. Same body family. | [PIB-2022], [WP] |
| **8-car "mini" VB** | From early 2023 | 2 basic units | [WP] |
| **Saffron-grey (orange) livery** | Announced Jul 2023; in service from Sep 2023 (Kasaragod–TVC second rake, per Commons captions) | Same body, new paint | [WP] (cites India Today, 9 Jul 2023); Commons file captions |
| **20-car** | Trials Aug 2024 (Mumbai–Ahmedabad); 20-car saffron rakes now run, e.g. Chennai Egmore–Tirunelveli | 5 basic units | [WP]; Commons "TEN-MS 20 car" photo |
| **VB Sleeper** (BEML/ICF, 16 car) — **not modelled** | Prototype unveiled Sep 2024 (Bengaluru); first service Howrah–Kamakhya inaugurated 17 Jan 2026; Varanasi–New Delhi 31 Oct 2026; CSMT–SMVT Bengaluru 1 Nov 2026 | 1 x 1A + 4 x 2A + 11 x 3A = 823 passengers. New, longer, smoother nose. Grey/white livery with an orange accent (from photos) | [WP-SL] (cites PIB PRID 2288381, NFR, NR and SWR press releases) |

### A2. Dimensions (from the ICF GA drawings in [IRIMEE-T18] unless stated)

**The length conflict, resolved.** Every one of the four GA drawings (DTC, MC, TC, NDTC) shows **4,100 | 14,900 | 4,100** under the body, which is **23,100 mm of car body**, plus 900 mm of coupler and gangway between bodies. That gives **24,000 mm "length over coupler"** (car pitch); 24 x 16 = 384 m ([IRIMEE-T18] slide 3).

| Figure seen | Where | What it actually is |
|---|---|---|
| **24,000 mm** | [IRIMEE-T18] drawings; [WP] infobox "24 m" | **Over couplers**, i.e. car pitch, for **both** the DTC and the intermediate cars |
| **23,100 mm** | [IRIMEE-T18] MC, TC, NDTC plans (3,950 + 165 + 15,570 + 165 + 3,250); side views 4,100 + 14,900 + 4,100 | **Car body length** (end wall to end wall) of the intermediate cars, **and** of the DTC from nose tip to rear end wall |
| 23,328 mm | [IRIMEE-T18] DTC plan view | DTC body measured in plan. Probably includes the nose cone fairing projection at floor level. It is 228 mm more than the side-view chain. **Unresolved, minor**: model 23.1 m and let the CBC and skirt protrude. |
| "23 m chassis" | [WP] body text | Rounded 23.1 m |
| ~22.4 m | Not found in any source read. Probably a rounded or erroneous figure. | Rejected |
| 450 mm per end | [IRIMEE-T18] drawings | Half of the 900 mm gap: coupler reach past the body at each end |

**The DTC is not longer than an intermediate car.** Its 4,100 mm front overhang is measured from the nose tip. The DTC's CBC coupler protrudes about 0.4 m ahead of the nose (scaled from the drawing), so the DTC is also "24,000 over coupler".

| Quantity | Value | Source |
|---|---|---|
| Car body length (all types) | **23,100 mm** | [IRIMEE-T18] GA |
| Length over couplers (pitch) | **24,000 mm** | [IRIMEE-T18] GA, slide 3 |
| 8-car / 16-car / 20-car train | 192 m / 384 m / 480 m (24 m x n) | derived |
| Body width | **3,240 mm** max (plans also show 3,120 mm, probably at the end walls or inside the shell) | [IRIMEE-T18] GA; [WP] |
| Height above rail | **4,140 mm** (roof). TC with pantograph down: "4,260 upto panto". Catenary reference 4,580 is drawn on the TC. | [IRIMEE-T18] GA |
| Floor height | **1,320 mm** above rail | [IRIMEE-T18] (slide on couplers, and GA) |
| Bogie centres | **14,900 mm** | [IRIMEE-T18] GA ("distance between centre pivots 14,900" also quoted from RDSO manual by search snippets) |
| Body end to bogie centre | 4,100 mm | [IRIMEE-T18] GA |
| Wheel diameter (new) | **952 mm** | [WP] (cites IR spec PDF); consistent with drawing scale |
| Bogie wheelbase | ~2,500 mm, **measured off the MC GA drawing (±100 mm)**. No printed figure found. | measured; see D |
| Gangway throughway | **1,954 mm high x 1,150 mm wide**. Fully sealed monobloc gangway with exterior fairings (Dellner) | [IRIMEE-T18] |
| Semi-permanent coupler height | **940 mm** above rail (lowered from 1,105 mm so the gangway sits at floor level) | [IRIMEE-T18] |
| Driving-end CBC height | **1,105 mm** above rail | [IRIMEE-T18] DTC GA |
| Passenger door | Single-leaf **plug door**, clear width **1,010 mm**, height about 1,902 mm (DTC drawing). One per side at **each end** of every car, 320 mm from the body end (the door was moved to the car end so the sliding step clears the bogie). Retractable sliding footstep on the first two rakes. | [IRIMEE-T18] GA + door slides |
| Side windows (saloon) | Glass **1,500 mm wide x 800 mm high**, pillar **460 mm** (outer frame 1,580 x 880, pillar 380) → **pitch 1,960 mm**. Window sill **765 mm above floor** (785 on the DTC). "Continuous window" look: one dark glazed band. | [IRIMEE-T18] GA |
| Max axle load | 17 t design (16.5 t actual) | [IRIMEE-T18]; [IR-SPEC-2022] |
| Min. curve | R175 m on track, R152.4 m in depot (gangway design) | [IRIMEE-T18] |

### A3. Car types, motoring, pantographs and formation

Basic unit (BU) = 4 cars. **End BU = DTC–MC–TC–MC. Middle BU = NDTC–MC–TC–MC.** 50 % motoring, **one pantograph per BU, on the TC** (the TC roof also carries the VCB; the transformer and auxiliary converter are under the TC). The MC carries the traction converters, 4 traction motors and the brake chopper. The DTC carries the compressor, battery and charger. ([IRIMEE-T18], [IRIMEE-SSB])

| Car | Role | Motored | Pantograph | Seats | Window/door layout ([IRIMEE-T18] GA) |
|---|---|---|---|---|---|
| **DTC** driving trailer | Cab + 44 CC seats | no | no | 44 | Cab (~4.1 m incl. nose), crew door each side behind the cab, then a pantry/vestibule, then a saloon with 1,500 mm windows, then the rear plug door + toilet at the gangway end |
| **MC** motor car | CC | **yes** (4 x TM) | no | 78 | Plug door at each end, 8 saloon windows (1,500 + 460), pantry at the "power panel" end, toilets at the other end |
| **TC** trailer | CC | no | **yes** (1, near one end) | 78 | Same as MC. Roof has a **lowered roof well** at the pantograph end (pantograph, VCB, HT cable). |
| **NDTC / EC** | Executive chair car (2+2) | no | no | 52 | Same shell as the MC/TC, wider seat pitch |

**Formations ([WP] rake tables, citing the RDSO V2 maintenance manual; car order from the front):**
- **8-car (VB 2.0, game default):** DTC – MC – TC(EC) – MC – MC – TC – MC – DTC. 4 MC, 2 pantographs (cars 3 and 6). In 8-car rakes the executive class sits in a TC (52 seats).
- **16-car VB 2.0:** DTC – MC – TC – MC – MC – TC – MC – **NDTC – NDTC** – MC – TC – MC – MC – TC – MC – DTC. 8 MC, 4 pantographs (cars 3, 6, 11, 14). The executive NDTCs are in the middle ([PIB-2022] "non-driving trailer coach in the middle").
- **16-car VB 1.0:** DTC – MC – TC – MC – NDTC – MC – TC – MC – NDTC – MC – TC – MC – MC – TC – MC – DTC ([WP]; [IRIMEE-T18] slide 7 shows 4 x 4 BUs).
- **20-car:** 16-car VB 2.0 with an extra middle BU ([WP]).

### A4. Mass, power and performance

| Quantity | Value | Source / note |
|---|---|---|
| 16-car tare | **430 t (VB 1.0)**, **392 t (VB 2.0)** | [PIB-2022] |
| Per car | Not found per type. **Game assumption:** VB 2.0 16-car average 24.5 t per car. Split DTC 24 t, MC 27 t, TC 25 t, NDTC 22 t (sums to ~392 t). 8-car ≈ 196 t. | game assumption |
| Power, 16-car | **Conflict**, see below | |
| Max tractive effort | 800 kN (VB 1.0, 16 car) | [IRIMEE-SSB] |
| Max ED (regen) brake | 94 kN per MC (8 x 94 = 752 kN); [IRIMEE-T18] says 376 kN max ED (probably per half train or 4 MC) | [IRIMEE-SSB], [IRIMEE-T18] |
| Braking | Blended: **ED (regenerative) preferred**, EP (microprocessor direct) brake makes up the balance; automatic indirect brake for emergency and towing; wheel-mounted discs with compact calipers; load-weighed | [IRIMEE-T18], [IRIMEE-SSB] |
| Stopping 100→0 | 516 m (full service ED+EP), 392 m (emergency) | [IRIMEE-SSB] |
| Acceleration | 0.8 m/s² (0–40 km/h avg); decel 0.8 m/s² service, 1.15 m/s² emergency; jerk 0.7 m/s³ | [IRIMEE-SSB] |
| 0–100 km/h | **50 s** (VB 1.0 depot data) vs 54.6 s (VB 1.0) and 52 s (VB 2.0) [WP] | pick **52 s** for VB 2.0 (game) |
| 0–160 km/h | 145 s (VB 1.0) → **140 s (VB 2.0)** [PIB-2022]; 182 s measured by the depot | use 140 s |
| Speed | **160 km/h service**, 180 km/h design/test; 183 km/h reached in VB 2.0 trials | [IR-SPEC-2022], [IRIMEE-T18], [WP] |

**Power conflict (side by side):**

| Figure | Source | Basis |
|---|---|---|
| 6,720 kW (16 car); 3,360 kW (8 car) | [WP] | 32 x 210 kW (TME 49-30-4) |
| 8,000 kW (16 car) | Exam/slide sites (not authoritative) | 32 x 250 kW |
| 8,128 kW | Wikiwand draft (not authoritative) | 32 x 254 kW |
| 320 kW nominal per motor (TME 49-35-4) | [TSA] supplier page, "44 rakes" (VB 2.0 Medha order) | 32 x 320 = 10,240 kW (probably a short-time or nominal rating at a different duty) |

**Pick for the game: 6,720 kW (16 car), 3,360 kW (8 car), 210 kW per motor.** It is the only per-formation figure with a stated motor basis. It also fits the 800 kN max TE and the 0–100 km/h in about 50 s at 392 t. The supplier's 320 kW is kept as an alternative. **Unresolved:** no ICF/RDSO document read states the train power.

### A5. Ends, couplers and lamps

- **Driving end:** **AAR "H" tight-lock CBC** at 1,105 mm, so the set can be hauled by IR locos ([IR-SPEC-2022] 3.28.1; [IRIMEE-T18]: "DTC has CBC couplers"). It sits **behind a nose-cone shutter/cover** (the split line is visible on photos as a horizontal seam low on the nose). The **FRP nose cone** was supplied by BFG ([IRIMEE-T18]).
- **Between cars:** **semi-permanent coupler** (Dellner, CBC draft gear with a semi-permanent head) at 940 mm, inside a **fully sealed gangway with exterior fairing/shroud**, so the cars read as one continuous tube ([IRIMEE-T18]).
- **Lamps ([IR-SPEC-2022] 3.7, applied to the VB; positions from photos):** twin-beam **LED headlights** (white) as two lamp clusters low on the nose either side of the centre line; two **auxiliary headlight-cum-tail lights**; a **flasher** (amber-yellow, 590–595 nm) at each end; **marker lights** paired white + red (red outboard if side by side, or on top if stacked); **tail light red flashing**. The cab roof has **signal exchange lights** (VB 2.0, [PIB-2022]) and a spot light. The front destination LED is in a dark band above the windscreen (photos).

### A6. Liveries (hex values are approximate, read by eye from Commons photos in daylight; not sourced paint codes)

| Livery | Dates | Colours | Geometry (from photos) |
|---|---|---|---|
| **White-blue** (Train 18 / VB 1.0 / VB 2.0) | 2019–2023 builds | Body white **#F2F3F5**; blue **#1E3F99** (royal/ultramarine); window band and cab glass black **#16181C**; skirt and underframe dark grey **#3A3D42**; roof light grey **#C9CCD1** | A blue **"swoosh"** sweeps from the lower nose (blue chin under the white nose cap) back and up along the cab side into a **thin blue stripe** (~0.08 m) under the window band along every car. Every car also has a **dark-blue cantrail band** (~0.25 m) along the top of the body side, under the roof. Windows sit in a black continuous band. **Doors are blue** on intermediate cars (VB 1.0 photo `door-gangway/vb-door-gangway-white-blue-01.jpg`). |
| **Saffron-grey ("orange")** | From Sep 2023 | Saffron/orange **#F07C22**; charcoal grey **#3D4045**; warm light grey **#A9A79D**; black glazing **#16181C**; roof grey **#B9BCC0** | **This is not a colour swap of the white-blue pattern** (checked on `livery-variants/vb-livery-both-side-by-side-01.jpg`). The **whole nose cap is saffron**, wrapping back over the cab roof edge. A **saffron cantrail band** (~0.35 m) runs the length of every car just under the roof. A **broad saffron stripe** (~0.30 m) runs just **below the window band**, and on the DTC it sweeps up into the nose. The **window zone is charcoal grey** (a band ~1.0 m tall enclosing the windows). The **lower body side is charcoal with light-grey diagonal panels** near the car ends (the "Make in India" lion decal sits on one). Doors are light grey with dark frames. |
| **Sleeper** (not modelled) | 2024 → | Light grey/white, dark grey, orange accent | New nose, different geometry |

---

## B. Image log summary

See `train-refs/vande-bharat/INDEX.md` for the per-image log (52 images kept, 3 deleted after viewing, plus link-only rows).

| View | Count | Best for |
|---|---|---|
| front | 6 | lamp spacing, windscreen, nose seam (`front/vb-front-white-blue-flickr-01.jpg` is nearest to orthographic) |
| side | 6 | window/stripe heights, door rhythm |
| three-quarter | 14 | nose volume in both liveries |
| rear | 1 | tail lamps lit |
| roof | **0** | none found as a dedicated shot. Use the TC GA drawing and the roofline in `three-quarter/vb-3q-orange-moving-01.jpg` |
| underframe-bogie | 4 | bogie frame, wheel discs, air springs (IRIMEE) |
| door-gangway | 5 | plug door, gangway shroud, SPC |
| cab-exterior | 1 | cab side window and logo |
| cab-interior | 1 | VB 2.0 desk |
| interior-seating | 3 | CC/EC saloon |
| livery-variants | 4 | both liveries side by side + Sleeper (not modelled) x3 |
| blueprints-diagrams | 7 | **ICF GA drawings of DTC/MC/TC/NDTC**, formation, equipment |
| **total** | **52** | short of the 80 target: the Commons thumbnail server returned HTTP 429 for most requests and the owner asked to wrap up. ~150 more Commons files are listed by category in INDEX for a later pass. |

---

## C. Build sheet (numbers to model to; game frame: metres, length along travel, centred, wheels on the rail at y = 0)

| Item | Driving car (DTC) | Intermediate car (MC / TC / NDTC) | Source |
|---|---|---|---|
| Body length | **23.10 m** nose tip to rear end wall | **23.10 m** end wall to end wall | [IRIMEE-T18] |
| Car pitch (`length` in formation) | 24.00 m | 24.00 m | [IRIMEE-T18] |
| `couplerReach` (past body each end) | rear 0.45 m (gangway/SPC); front CBC ≈ 0.40 m (scaled) | 0.45 m | [IRIMEE-T18]; scaled |
| Body centre to bogie centre | **±7.45 m** (bogie centres 14.90 m), **symmetric about the body centre** | ±7.45 m | [IRIMEE-T18] |
| Wheel radius | **0.476 m** (952 mm new) | 0.476 m | [WP] |
| Axle offsets (half wheelbase) | **±1.25 m** (2.50 m wheelbase, measured) | ±1.25 m | measured (game assumption ±0.05) |
| Width | 3.24 m | 3.24 m | [IRIMEE-T18] |
| Roof height | 4.14 m (cab roof slightly lower; cab AC pod on top) | 4.14 m; TC pantograph well, panto locked-down top 4.26 m | [IRIMEE-T18] |
| Floor height | 1.32 m | 1.32 m | [IRIMEE-T18] |
| Window band | sill 1.32 + 0.785 = **2.10 m**, glass 0.80 m high → top **2.90 m** | sill 1.32 + 0.765 = **2.085 m**, top **2.885 m** | [IRIMEE-T18] |
| Window glass / pillar / pitch | 1.50 / 0.46 / 1.96 m | 1.50 / 0.46 / 1.96 m | [IRIMEE-T18] |
| Window count per side | Cab side window + crew door window; ~6 saloon windows (scaled from GA) | **8** saloon windows; saloon 15.57 m long starting 3.95 m + 0.165 m from the "power-panel" end | [IRIMEE-T18] |
| Passenger doors | Crew door each side right behind the cab; passenger plug door at the rear end | 1 plug door per side at **each end**, 1.01 m wide, door centre **0.825 m** from the body end, height ~1.90 m above floor | [IRIMEE-T18] |
| Nose | ~4.1 m from nose tip to front bogie centre. Cab/nose zone ≈ 4.5 m long. Raked windscreen, rounded "bullet" cap, CBC behind a cover at 1.105 m | — | GA + photos |
| Roof equipment | Cab AC unit over the cab, HVAC (RMPU) unit at the rear end, signal exchange light and camera at the cab roof | MC: 2 HVAC units, one at each end, corrugated roof fairing between. TC: pantograph + VCB in a lowered well at one end, 1 HVAC at the other. NDTC: 2 HVAC. | [IRIMEE-T18] GA |
| Underframe | Skirted equipment boxes between the bogies (battery, compressor, 1,100 l water tank) | MC: 2 traction converters, brake chopper. TC: transformer, aux converter. | [IRIMEE-T18], [IRIMEE-SSB] |
| Gangway shroud | 1.95 m x 1.15 m throughway; external fairing almost full body profile, 0.9 m between bodies | same | [IRIMEE-T18] |
| Livery stripe heights | **White-blue:** thin blue stripe just below the window sill, ≈ 1.90–2.00 m above rail (≈ 0.10 m tall). Black window band 2.08–2.89 m. Dark-blue cantrail band ≈ 3.55–3.80 m. Body otherwise white. **Saffron-grey:** saffron stripe ≈ 1.75–2.05 m; charcoal window zone ≈ 2.05–3.15 m; saffron cantrail band ≈ 3.45–3.80 m; charcoal + light-grey diagonal lower panels below 1.75 m. Separate materials: `paint` (white / charcoal), `paint2` (blue / saffron), `paint3` (light grey panels), glass, black. | same | **game assumption**, measured from photos against the 4.14 m roof height and the 1.32 m floor |
| Lamp heights (for `measureLampAnchors`) | headlamp clusters ≈ **1.6 m** above rail, ±0.9 m from the centre line; marker/tail low near the CBC cover ≈ 1.2 m; destination band above the windscreen ≈ 3.5 m | — | **game assumption** measured from the front-on photo |

Compared with the game's LHB: body 23.54 m (VB 23.10), bogie centres 14.9 m (VB 14.9 — **same**), wheel radius 0.4575 (VB 0.476), axle offsets ±1.28 (VB ±1.25).

### Game assumptions (everything not directly sourced)
1. Bogie wheelbase 2.50 m (axle offsets ±1.25 m), measured off the MC GA drawing; no printed figure found.
2. Per-car masses (DTC 24 t, MC 27 t, TC 25 t, NDTC 22 t), chosen to sum to the sourced 392 t (16-car VB 2.0).
3. Train power 6,720 kW (16) / 3,360 kW (8) from the 210 kW per-motor figure [WP]; alternative 320 kW/motor [TSA].
4. Front CBC reach ≈ 0.40 m beyond the nose tip (scaled from the drawing).
5. Livery hex values (by eye from photos) and stripe heights and widths (measured from photos).
6. Lamp heights and offsets on the nose (measured from photos against the 3.24 m width).
7. DTC saloon window count (~6) scaled from the drawing.
8. The DTC body is modelled at 23.10 m (side-view chain) rather than the 23,328 mm plan figure.
9. The 8-car executive class sits in car 3 (TC with 52 seats) per [WP].
10. 0–100 km/h 52 s and 0–160 km/h 140 s for game physics tuning (VB 2.0).

---

## D. What I learned from the images

*(All 52 kept images and 3 rejected ones were viewed one by one with the Read tool; counts are in section B.)*

- **Scale used:** for the GA drawings, the bogie-centre dimension (14,900 mm) was the reference. On the MC side view that is ~1,065 px at 1.78x zoom, so ≈ 14.0 mm/px. Wheelbase ≈ 178 px ≈ 2.49 m. The CBC protrusion on the DTC ≈ 30 px at 13.7 mm/px ≈ 0.41 m. For the front-on photo (Flickr 54093407461), the body width of 3.24 m was the reference for the lamp spacing and heights (±10 %).
- **Nose profile:** a long, rounded "bullet" cap. Seen from the side, the cab roof drops in a straight rake to a big raked windscreen, then a bulbous lower nose that bulges forward to a tip about 1.0–1.2 m above the rail. Below it, a skirt/snowplough chin houses the CBC behind a shutter. The VB 2.0 nose is visually the same as Train 18's.
- **Windscreen:** one large wraparound pane with rounded corners and two wipers. The upper edge is a dark band holding the LED destination display. The windscreen frame is black and continues the side window band.
- **Headlamps:** two narrow, swept LED clusters on the nose's shoulders either side, on the blue/saffron chin edge, at roughly the level of the bottom of the windscreen. The nose carries the Vande Bharat or "Train 18"/ICF logo and the IR roundel.
- **Windows:** a continuous black glazed band; individual 1.5 m panes with narrow pillars, so it reads like one ribbon. Every car has a door at each end, and windows only in between.
- **Doors:** single-leaf plug doors at both car ends, with a small portrait window and grey frame. On the DTC the crew door is right behind the cab.
- **Livery stripe:** a thin stripe under the window band runs the whole train. On the DTC it flows into the big sweep on the nose.
- **Roof:** a smooth roof with a corrugated centre fairing, and low HVAC pods at the car ends. The TC has a dropped roof well with the pantograph (single-arm) at one end. The cab roof has an AC pod.
- **Skirt/underframe:** the body sides extend down as skirts between the bogies, covering grey/black equipment boxes. The bogies are visible and dark grey, with wheel-mounted brake discs (no axle discs) and air springs.
- **Gangway:** full-profile black rubber shroud between cars, nearly flush with the body; no visible buffers.
- **Saffron-grey intermediate cars have saffron door leaves**; white-blue VB 1.0 cars have blue door leaves. On both, the doors sit at the very car ends, next to the gangway shroud.
- **The Sleeper nose** (photos in `livery-variants/`) is longer and smoother, with headlamps set higher. It is a different model; do not reuse it for the chair car.
