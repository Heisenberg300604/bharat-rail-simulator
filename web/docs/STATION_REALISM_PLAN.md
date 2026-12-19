# Station realism: plan

> [!NOTE]
> **Built 2026-12-07 (S0–S6, some items open, see [Phases](#phases)).** Drafted
> 2026-12-05; the owner approved procedural "inspired by" buildings and the whole plan.
> Behind the setting **Stations: Realistic** (default) / **Classic** (exactly the old
> station). It continues phase N5 of [NETWORK_PLAN.md](NETWORK_PLAN.md). Code:
> `routes/stationRules.js` (pure rules, tested), `world/stationBuild.js`,
> `world/stationBuildings.js`, `world/stationSigns.js`.

**Make every Bharat Network station look like its real place.** Today all 49 hubs share
one generic "terminal" layout with a regional colour, and the 166 halts share one "halt"
layout. This plan uses cited facts for each station: platform count, IR category, building
style, landmarks, loco sheds and station food. It also applies the Railway Board's own
signage and amenity rules, so that New Delhi, Howrah, Kharagpur and a quiet halt each look
different and look right.

[What we know](#data) · [Three tiers](#tiers) · [Signature stations](#signature) ·
[Category rules](#category) · [Signage](#signage) · [Platform life](#life) ·
[Sheds and yards](#sheds) · [Halts](#halts) · [Performance](#perf) · [Phases](#phases) ·
[Questions](#questions) · [Sources](#sources)

---

<a id="data"></a>

## 1. What we know (researched 2026-12-05)

All facts are in [`station-data/stations.json`](station-data/stations.json), each with its
sources: Wikipedia with references, the CAG audit report No. 31 of 2026 (station categories),
the Railway Board *Standard Signages* booklet (March 2023), the Railway Board amenities
circular of 9 April 2018 (as reported by CAG), and press for station food.

| What | Coverage | Caveats |
|---|---|---|
| Platform count | 52 of 52 hubs | Kazipet's "3" looks out of date; re-check |
| IR category (NSG-1…6) | 40 of 52 | From the 2017-18 categorisation as listed by CAG. The 2024 re-categorisation list could not be retrieved; 12 hubs have no NSG grade in the sources |
| Terminus | all | CSMT, Mumbai Central, Chennai Central, Howrah |
| Building style, landmarks | strong for the big stations | Howrah's architect and style label differ between sources |
| Loco sheds / workshops | 27 hubs | |
| Station food | 13 hubs | Only press-documented foods are used |
| Crew-change points | none found | Not used until sourced |
| Halts (166) | names, scripts, km only | No category or platform data yet (see [Halts](#halts)) |

Some Indian Railways and Railway Board websites refused automated reading, so a few rules
below are marked *unconfirmed*. They will be re-checked by hand before their phase is built.

<a id="tiers"></a>

## 2. Three tiers of station

| Tier | Which stations | How they are built |
|---|---|---|
| ⭐ **Signature** | About 12 famous stations with a documented, recognisable look (table below) | A **procedural landmark building** in the station's own style, plus its real quirks (longest platform, elevated concourse, long FOB, bankers). Original geometry, "inspired by", never a copy of plans or photos |
| 🏛️ **Category** | Every other hub | Built from **rules**: the IR category decides platforms, FOB type, canopy area, benches, taps, escalators, CCTV and train indicators (Railway Board norms, below). Regional style and colours as today |
| 🚉 **Halt** | The 166 intermediate stations | Small, rule-based layouts by likely class (game assumption until researched): one or two platforms, a small office, a hand-pump or tap, few benches |

<a id="signature"></a>

## 3. Signature stations

| Station | What makes it recognisable (cited in `stations.json`) | What the game builds |
|---|---|---|
| **Mumbai CSMT** | UNESCO World Heritage Site; Victorian Gothic Revival / Indo-Saracenic by F. W. Stevens, central dome; terminus, 18 platforms (11 mainline, 7 suburban) | Stone-and-sandstone Gothic front block with a central dome and corner turrets, behind the buffer stops; arched trainshed roofs |
| **Chennai Central** | Gothic Revival / Romanesque in **brick red** (a 2005 repaint was reversed after protest); four-faced **clock tower**, 136 ft, chimes every quarter hour; 12 main + 5 suburban platforms, main platforms about 600 m long | Red building with white trim and the tall clock tower; a quarter-hour chime from the tower when in earshot (synthesised bell, no recording needed) |
| **Howrah** | 1905 red-brick front with **eight towers**; the "Boro Ghori" twin-faced clock (1926); 24 platforms in two terminals; road access onto platforms 8/9 and 21/22; Howrah Bridge nearby | Long red-brick front with eight towers, the big twin-faced clock over the concourse; a cantilever bridge silhouette on the skyline |
| **Mumbai Central** | 1930 building by Claude Batley, stained glass; a small locomotive displayed in the garden; mainline terminus | Art-deco-era front with tall glazed windows; a small heritage loco on a plinth (procedural, generic) |
| **New Delhi** | Two frontages (Paharganj, Ajmeri Gate); facade clad in sandstone (1982), then aluminium (2010); 16 platforms | Two modern entrance blocks on opposite sides, with the long FOB between them |
| **Virangana Lakshmibai Jhansi** | Fort-like building, **maroon and off-white**; platform 1 about 770 m | Battlemented fort-style front in maroon and off-white |
| **Kharagpur** | Platform **1,072.5 m**, the world's 4th longest; railway workshop | A deliberately very long platform (beyond the usual length) with the workshop sheds behind |
| **Surat** | The station level is on the **first floor**, above the street | An elevated concourse with stairs down to the street side |
| **Vijayawada** | A **490 m foot overbridge**, 20 ft wide, linking platforms 1–10; 24 tracks; diesel and electric sheds | The long FOB spanning a wide yard; both sheds beside the junction branch |
| **Igatpuri** | At the head of the Thal Ghat: **bankers detached** here from trains out of Mumbai; trains into Mumbai test their brakes here; known for wada pav, idli and coffee | Banker locos waiting in the loop; a brake-test board for down trains (ties into the career's brake tests) |
| **Netaji Subhas Chandra Bose Gomoh** | Renamed in 2009 after Netaji's 1941 escape on the Kalka Mail; electric loco shed | Full name on the board; the shed beside the line |
| **Asansol** · **Visakhapatnam** | Asansol has IR's oldest electric loco shed; Visakhapatnam has IR's largest diesel shed (300 locos) | A big shed with rows of parked locos visible from the line |

<a id="category"></a>

## 4. Category rules (every hub)

The Railway Board sets minimum amenities by station category (circular of 9 April 2018, as
reported by CAG). The game uses the same table to decide what to draw, scaled to the platforms
it shows:

| | NSG-1/2 | NSG-3 | NSG-4 | NSG-5 | NSG-6 |
|---|:-:|:-:|:-:|:-:|:-:|
| Water taps per platform | 20 | 20 | 20 | 8 | 2 |
| Seats per platform | 150 | 125 | 100 | 50 | 10 |
| Roofed platform area | 500 m² | 400 m² | 200 m² | 50 m² | 50 m² |
| Foot overbridge | covered | covered | covered or open | if more than one platform | optional |
| Escalators | ✓ | ✓ | — | — | — |
| CCTV | ✓ | — | — | — | — |
| Electronic train indicators | ✓ | ✓ | — | — | — |
| Tactile path (1,800 mm from the edge) | ✓ | — | — | — | — |

(Roofed area is the minimum; big stations have far more. The game keeps today's long canopies
for NSG-1–3 and shortens them below.)

**Platforms drawn:** the real count up to **6 platform faces** (CSMT's 18 or Howrah's 24 would
cost too much and mostly sit out of view). Beyond that, extra parallel yard tracks with stabled
rakes suggest the size. *(game rule)*

**Platform height:** high-level platforms are 760–840 mm, required at every station; the game
already uses 760 mm ✓.

<a id="signage"></a>

## 5. Signage, by the Railway Board's own booklet

From the *Standard Signages for Railway Stations* booklet (Railway Board, March 2023):

| Rule | Today in the game | Change |
|---|---|---|
| **Language order:** Hindi-speaking states: Hindi, English. Other states: regional language, Hindi, English | Same ✓ | — |
| **Primary name board** at **both ends of every platform, at right angles to the track**; the three languages the same size; board ≥ 900 mm high; an extra board in the middle of long platforms | Boards stand **parallel** to the track (three per platform) | Turn the end boards to face the approaching train; keep one board mid-platform |
| **Tertiary name boards:** round, 1 m across, in the national flag's colours, centre 2 m above the platform, enough that one is visible from every compartment of a standing train | None | Add round boards along the platform wall or posts (one instanced mesh) |
| **Platform number boards** 25 × 25 in, hanging from the roof, repeated every 100 m | One plate per platform | Repeat every 100 m under the canopy |
| "Junction" written **"Jn."** | Full word on the board | Use "JN." on boards at junctions |
| **Colour codes:** dark blue with white (train-boarding and direction), dark blue with yellow (Way Out), green (emergency exit), yellow with black (caution), red (safety), orange (room names); hanging signs 2.5 m clear of the floor | Few signs | Add a small set of generic direction signs (Way Out, Waiting Hall, Booking Office) in these colours |
| **Fonts:** Helvetica for English, Utsaah Bold for Hindi | Helvetica + system Devanagari | Keep system fonts (nothing downloaded); Utsaah only if a licence allows |
| **Height above MSL** on the main board, rounded to the nearest half metre *(unconfirmed: from a third-party copy of the works manual)* | Shown with 2 decimals | Round to the nearest 0.5 m once confirmed |
| The **yellow board with black letters** is the traditional look *(the 2023 booklet does not fix these colours)* | Yellow ✓ | Keep |

<a id="life"></a>

## 6. Platform life, by region

| Item | Source | In the game |
|---|---|---|
| **Station food** at 13 hubs: Ratlam poha-jalebi, Kharagpur aloo dum, Howrah chicken cutlet and sandesh, Tatanagar fish curry, Nagpur tarri-samosa, Prayagraj tamatar chaat, Vijayawada dal vada, Guntakal ven pongal, Chennai Central rava dosa, Mumbai Central batata vada, New Delhi aloo chaat, Igatpuri wada pav | IRCTC e-catering blog, The Better India, Tripoto, Wikipedia | The chai stall becomes a **food stall** with that dish's name on its board in the regional script + English (generic stall, no brands). Other stations keep the chai stall |
| Regional clothing colours on platform crowds | *game assumption* (no single source) | Per-region palettes for the GPU crowd shader: no new draw calls |
| Platform announcements in the regional language | needs owner-checked text | Later; extends D1 where the browser has the voice |
| Clock tower chimes (Chennai Central) | Wikipedia | A synthesised quarter-hour bell near the station |

<a id="sheds"></a>

## 7. Loco sheds, workshops and yards

27 hubs have a documented loco shed or workshop. Examples: Itarsi (electric and diesel),
Kazipet (diesel and electric), Vijayawada (diesel, electric and DEMU), Jhansi (electric, 150+
locos), Asansol (IR's oldest electric shed), Visakhapatnam (IR's largest diesel shed),
Bhusawal (electric, 1919), Gomoh (electric, 125+), Kharagpur (workshop), Manmad (engineering
workshop).

**In the game:** a long shed building (merged procedural mesh) on the junction-branch side, with
**parked locos** of the right traction outside. Diesels appear only as the existing stand-in
until a WDP-4D/WDG-4 model is licensed (ENHANCEMENTS E-items). The parked-train system already
places idle rakes, so no new system is needed.

<a id="halts"></a>

## 8. Halts

The 166 intermediate stations have only names, scripts and positions. Two steps:

1. **Now (game rules, labelled):** a halt gets one of three looks by a seeded roll weighted by
   town size: wayside (two side platforms, small office), country halt (one platform, a
   tin-roof shelter, a tap) or crossing station (loop + island platform on single lines).
   Boards follow the signage rules above.
2. **Later (research):** platform counts and categories for halts from the same sources,
   replacing the roll where facts exist.

<a id="perf"></a>

## 9. Performance budget

| Item | Cost |
|---|---|
| Signature building | Merged into the station's existing building mesh: **+0 to +1 draw calls**, ≤ 40k triangles, built only for that station |
| Category amenities (benches, taps, escalators, CCTV domes, indicators) | Merged into the station `ModelBuilder` mesh: **+0 draw calls** |
| Tertiary round boards, repeated platform number boards | One instanced mesh per station: **+1** |
| Loco shed + parked locos | Shed merged (**+1**); parked locos reuse the train's instanced meshes |
| Food stall board | One canvas texture per station: **+1** while within view |
| **Total per station** | **≤ +4 draw calls**, measured with `__BRS__.stats()` at each signature station on Low and High (target 60 FPS, as now) |

<a id="phases"></a>

## 10. Phases

| | Phase | Size | What the owner sees at the end |
|:-:|---|:-:|---|
| ✅ | **S0 · Data**: `stations.json` merged into `build-network.mjs` (platforms, category, signature, sheds, food, longest platform, bankers). Kazipet: 3 platforms confirmed; Vijayawada: NSG-1 (2024 press) | 🟢 S | `indiaNetwork.js` regenerated (21 hubs gained a category); sources page has a "Station facts" section |
| ✅ | **S1 · Signage**: end boards at right angles at both ends + one mid-platform, 1 m tricolour discs on alternate canopy posts and lamp posts, platform number boards every 100 m, "Jn."/"जं.", dark blue direction signs (way out, waiting hall, booking office). All signs share one canvas atlas per station | 🟢 S | Checked at NDLS, GMO, KGP, BBU |
| ✅ | **S2 · Category rules**: 3 / 4 / 6 platform-face layouts by real count, bench spacing, water booths, canopy cap, FOB covered/open/none, escalators, CCTV, indicators, tactile path by NSG grade | 🟡 M | NSG-1 (NDLS), NSG-3, NSG-5/6 halts |
| ✅ | **S3 · Signature stations I**: CSMT (Gothic, dome), Chennai Central (clock tower), Howrah (eight towers), New Delhi (two frontages, FOB) | 🔴 L | Checked by day and at night (Chennai) |
| ✅ | **S4 · Signature stations II**: Mumbai Central (art deco, heritage loco), Jhansi (fort), Kharagpur (1 km platform), Surat (concourse on columns), Vijayawada (long FOB), Igatpuri (WAG-9 bankers, brake-test board), Gomoh (big shed) | 🟡 M | Checked |
| ✅ | **S5 · Sheds, yards and food stalls**: sheds by kind (workshop sawtooth, electric, diesel, DEMU) with procedural locos, stabling yard at hubs with more than 6 platforms, food boards at 12 hubs | 🟡 M | Checked at KGP, BZA, HWH, CSMT |
| 🟡 | **S6 · Halts**: wayside and country-halt looks (and the existing crossing station on single lines). Halt fact research not done | 🟡 M | Bhabua Road country halt checked |

**Measured (2026-12-07, M4, High):** 146–198 draw calls on network legs at signature stations,
62–65 FPS (some first frames at 46–51 while shaders compile). On the classic Delhi route,
Realistic draws **213** against Classic's **243**: the single sign atlas replaces about 30
separate board meshes.

**Game assumptions (labelled):**
- The country-halt look applies only to stations whose name ends in "Road". A seeded roll
  turned real towns (Faridabad, Durgapur, Borivali) into halts, so it was dropped.
- Hindi wording on the direction signs and food boards comes from common usage, not
  from the booklet's text.
- Shed locos are generic procedural electric/diesel shapes.
- Surat's "concourse on columns" is an interpretation of the redevelopment design.
- At most 6 platform faces are drawn.
- Food boards are in Hindi and English only, not the regional script.

**Not done:**
- Chennai quarter-hour chime.
- Howrah Bridge silhouette (no river in that terrain).
- Halt fact research (S6 step 2).
- MSL rounding to 0.5 m (rule not confirmed).
- Regional-language platform announcements.
- Regional-script direction signs (they are bilingual only).

## 12. Round 2: platform life (ST1–ST7, proposed 2026-12-18)

Realistic stations only (`stations: 'real'`); Classic stations stay exactly as they are. One item per approval.

| | Item | What it adds |
|:-:|---|---|
| ✅ 2026-12-19 | **ST1 · Platform clutter** | Ceiling fans in every other canopy bay, twin dustbins (green wet / blue dry) beside every other canopy post, a stainless water cooler beside each water booth, iron parcel trolleys (some loaded with gunny bags and cartons) and parcel stacks beyond the canopy. Own random stream per platform (`st1:<id>:<i>`), so nothing else moves; trolleys are recorded in the floor plan. 0 draw calls (merged into the station mesh) |
| ✅ 2026-12-19 | **ST2 · Platform life** | Under the canopy: families camped by a steel trunk, bedroll and cloth bundles, one sitting on the trunk and one or two on the floor (seated poses, lowered 0.46 m on the floor); 0–2 sleepers wrapped in a shawl with a bag for a pillow, along a wall or beside the canopy posts; 0–2 stray dogs (curled asleep or standing) anywhere on the platform; a vendor's handcart with a red or blue umbrella on wider platforms, with a vendor and customers. Everything keeps 2.3 m from a track edge (behind the yellow line and tactile path) and 1.1 m from an open edge. Own random streams (`st2:<id>:<i>` in the builder, a separate one in `Crowds.jsx`), so nothing else moves. 0 draw calls (station mesh and existing crowd instances) |
| ✅ 2026-12-19 | **ST3 · Coach guidance boards** | The blank orange indicators at NSG-1–3 stations are now coach guidance display boards: each face shows, in amber LED dots, the train number and the coach that stops beneath it (one board per 24 m coach length under the canopy; boards past the end of the rake stay blank). One train per platform, from three kinds of rake: Mail/Express (EOG, GEN, S1–S6, PC, B1–B5, A1–A2, H1, GEN, SLR), all-AC (Rajdhani style) and chair car (Shatabdi style), either way round. `stationSigns.js coachGuidance`, own random stream `st3:<id>:<pf>`. Tiles in the station sign atlas, drawn with an unlit material so they read in daylight: **+1 draw call per NSG-1–3 station** |
| ❌ removed 2026-12-19 | ST4 · Washable aprons | Built (concrete bed with rail plinths and a central drain on platform lines at big stations), then removed at the owner's request: it looked awkward. Station tracks keep normal ballast and sleepers |
| ⏸ dropped 2026-12-19 | ST5 · Wear and dirt | Stains on the platform edge, worn yellow line, rubbish between the rails |
| ⏸ dropped 2026-12-19 | ST6 · Station forecourt | Auto/taxi stand, parked two-wheelers, hawkers outside the station |
| ⏸ dropped 2026-12-19 | ST7 · Platform ends | End ramps, warning boards, the path along the track |

**ST2:** no rule or standard covers this; it is everyday observation, and all of it (how many, where, the
look) is a game assumption. Waiting on the platform floor with luggage, sleeping at night under the canopy,
stray dogs and handcart vendors are common sights at Indian stations.

**ST3 sources:** the RDSO specification for passenger information systems describes the Coach Guidance Display
Board as a single-colour display of where each coach of a train due at that platform will stop
([RDSO/SPN/TC/108/2025](https://rdso.indianrailways.gov.in/uploads/2025-08-06-RDSO_SPN_TC_108_2025%20Ver-2_0d1%2001_08_25.pdf));
PIB describes it as the board that gives a train's coach composition ([PIB](https://pib.gov.in/PressReleasePage.aspx?PRID=1598006)).
The coach codes (GEN, S, B, A, H, C, E, PC, EOG, SLR) are IR's. Game assumptions: the train numbers, the three rake
orders, which train each platform shows, the amber colour, the layout of the face, and boards only under the canopy.

**ST4 (removed):** sources kept for reference: RDSO pre-EOI minutes on ballastless washable aprons; Business Standard, Haridwar washable apron.

**ST1 sources:** fans and dustbins are Minimum Essential Amenities for every NSG category in the Railway Board's
April 2018 instructions, as listed by the CAG audit ([Report 31 of 2026](https://cag.gov.in/webroot/uploads/download_audit_report/2026/31-of-2026_English-06a7d64c80a81c8.50673742.pdf);
summary: [Factly](https://factly.in/explainer-here-are-the-minimum-essential-amenities-to-be-provided-at-railway-stations)).
Game assumptions: how many fans and bins and where, the twin-bin colours, the coolers, and the trolleys and parcel loads.

<a id="questions"></a>

## 11. Questions for the owner

- [x] **Signature buildings:** procedural "inspired by" buildings (owner, 2026-12-07).
- [ ] **Order:** S1 (signage) is quick and visible everywhere. Start there, then S3?
- [ ] **Platform cap:** at most 6 platform faces drawn, with extra yard tracks suggesting the rest. OK?
- [ ] **Station food boards** in the regional script: yes or no?

<a id="sources"></a>

## Sources

Full per-station facts with every URL: [`station-data/stations.json`](station-data/stations.json).

- CAG Report No. 31 of 2026 (station categories, Amrit Bharat status, amenities norms): https://cag.gov.in/webroot/uploads/download_audit_report/2026/31-of-2026_English-06a7d64c80a81c8.50673742.pdf
- Railway Board, *Standard Signages for Railway Stations*, March 2023 (copy on IREPS): https://www.ireps.gov.in/ireps/upload/files/042026/89032192/RBSTANDARD.pdf
- PIB release on the signage booklet: https://www.pib.gov.in/PressReleasePage.aspx?PRID=1924203
- Business Standard on the new signage: https://business-standard.com/article/economy-policy/railways-to-bring-colourful-disable-friendly-signages-across-1275-stations-123022401082_1.html
- ACS No. 1 signage guideline, 20.06.2024 (could not be read): https://indianrailways.gov.in/railwayboard/uploads/directorate/GATI-SHAKTI/2024/ACS%20No_%201-%20Signage%20guideline%20for%20Railway%20station%20dt_%2020_06_2024.pdf
- IRCTC e-catering, stations famous for local food: https://www.ecatering.irctc.co.in/blog/20-most-popular-railway-stations-famous-for-local-foods-in-india
- The Better India, iconic station foods: https://thebetterindia.com/web-stories/indian-train-station-iconic-foods-ratlam-ernakulam-howrah-mysuru-vijayawada/
- Tripoto, stations to eat at: https://www.tripoto.com/india/trips/15-railway-stations-you-must-eat-at-if-you-call-yourself-a-foodie-5b8f96cba0ebb
- Google Arts & Culture, Howrah station: https://artsandculture.google.com/asset/howrah-station/MAH7IP4ZVvRO6Q
- Millennium Post, Howrah's Boro Ghori: https://www.millenniumpost.in/bengal/boro-ghori-of-howrah-stn-completes-97-years-of-service-517429
- DNA India, height above sea level on boards: https://www.dnaindia.com/india/report-why-do-yellow-signages-at-railway-stations-mention-height-above-sea-level-know-here-2907438
- Wikipedia articles for each station (listed per station in the JSON)
