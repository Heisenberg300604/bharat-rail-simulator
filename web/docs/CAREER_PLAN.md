# Loco Pilot career: plan

> [!NOTE]
> **Plan only. Nothing is built yet** (drafted 2026-12-05). Each phase needs the
> owner's yes/no before it starts ([CLAUDE.md](../CLAUDE.md) §2 rule 9). It
> replaces the short "B3 Loco Link" idea in `ENHANCEMENTS_PLAN.md`.

**Start as an Assistant Loco Pilot in a crew lobby. Earn your way to Mail/Express and premium
trains, one duty at a time.** Every rule the career uses is real and cited (sources at the
end). Where the game has to shrink or simplify the real thing, the table says so with the
label *game rule*.

[The idea](#idea) · [The ladder](#ladder) · [A duty](#duty) · [Grading](#grading) ·
[Route knowledge](#routes) · [Safety](#safety) · [Screens](#screens) · [Engine](#engine) ·
[Phases](#phases) · [Questions](#questions) · [Sources](#sources)

---

<a id="idea"></a>

## 1. The idea

Today every run stands alone. The career gives runs a **reason and a memory**:

- You have a **grade** (ALP → … → LP Mail/Express) and a **headquarters** (a crew lobby at
  a Bharat Network hub, e.g. Itarsi).
- Each session you **sign on for a duty**: one to three Bharat Network legs (or a classic route)
  that fit the real duty-hour limits. You drive, then sign off.
- An **inspector grades you** with the real Crew Management System scheme (A–D, five headings).
- **Promotion** comes from real criteria (time in grade, km on the footplate, record),
  scaled down to game size.
- **Route knowledge** is per leg and per direction, as on IR: you learn a section before
  you are rostered on it, and the Bharat Network map lights up as you become competent.

**Additive (CLAUDE.md rule 3):** the career is a separate mode. Outside it, every route, loco and
train stays free to pick, exactly as today. Inside it, you take only the duties your grade allows,
because that is the whole point of a career.

<a id="ladder"></a>

## 2. The ladder

The real grades and pay levels are from Railway Board orders (sources [1]–[6]). The "In the
game" column shows what each grade drives.

| # | Real grade (7th CPC level) | Real promotion rule | In the game | To move up *(game rule, scaled)* |
|:-:|---|---|---|---|
| 1 | **Assistant Loco Pilot** (Level 2) | RRB recruitment: CBT-1, CBT-2, CBAT psycho-test, A-1 medical [7]; induction training 109 days [8] | **Training:** the 4 Driver School lessons, then **assistant runs**: goods trains on short legs with the LP's voice prompts (brake feel test, calling signals), Kavach on | All lessons passed + 5 assistant runs at grade C or better |
| 2 | **Senior ALP** (Level 4) | 2-year residency [2] | **Assistant on Mail/Express** (WAP-7 runs): you take over for a section, the LP takes the rest | 10 duties as ALP/Sr ALP and **6,000 footplate km** (the real 60,000 km [2] at the game's 1 : 10) |
| 3 | **LP (Shunting) Gr II** (Level 4) | 2 yrs ALP + 60,000 km + courses; yard road learning, 1 day with a regular shunter, 2 days with a CLI, competency certificate [2] | **Shunting test:** move a loco through a station yard at 15 km/h *(game rule)* and stop on a marker within 1 m (the stop scoring already exists) | Pass the shunting test (3 tries per duty) |
| 4 | **LP (Goods)** (Level 6) | Selection from shunting LPs [3] | **Freight:** WAG-9 with BOXN / BCNA / BTPN, long legs, crossing loops, caution orders | 20 goods duties, grade B or better on the last 5, no SPAD in the last 10 |
| 5 | **LP (Passenger)** (Level 6) | At least 2 years as LP (Goods); APAR, record and D&A clearance [4] | **Passenger:** WAP-4 with ICF, stops at **every** halt, tight dwell times | 15 passenger duties, grade A on 3 of the last 5, route knowledge on 2 corridors |
| 6 | **LP (Mail/Express)** (Level 6, top running grade) | Suitability from LP (Passenger) [5] | **Mail/Express:** WAP-7 with LHB, fewer stops, line speed | — top grade |
| ★ | **Premium links** (no separate grade on IR) | Rajdhani, Shatabdi, Vande Bharat are worked by LP (Mail/Express) crews with type training [6] | Rajdhani / Shatabdi / Tejas / Duronto rakes. Unlocked by a **type-training lesson** plus grade A on 5 of your last 6 duties *(game rule: IR has no published safety-record criterion)* | — |
| ↗ | **Loco Inspector** (Level 7) | Selected from Goods/Passenger/Mail LPs [9] | *Later, optional:* ride as inspector and grade an AI-driven run | — |

The real ladder runs over many years and LPs often stay ALPs for a decade [10]. The game
compresses a career into roughly **60–80 duties** (about 25–40 hours of play) *(game rule)*.

<a id="duty"></a>

## 3. A duty, start to finish

```mermaid
flowchart LR
    A["📋 Roster<br/>next duty card"] --> B["🏢 Crew lobby<br/>sign on (CMS kiosk)"]
    B --> C["🫁 Breathalyser<br/>caution orders<br/>BPC check"]
    C --> D["🚆 Drive<br/>brake feel test &lt; 20 km/h<br/>brake power test ≥ 40 km/h"]
    D --> E{"Crew change?"}
    E -- next leg --> D
    E -- end --> F["🏁 Sign off<br/>breathalyser"]
    F --> G["📝 Inspector grade<br/>A–D"]
    G --> H["😴 Rest<br/>16 h HQ · 8 h outstation"]
```

| Step | Real practice (source) | In the game |
|---|---|---|
| **Call and roster** | The crew acknowledges the call in CMS; a supervisor approves [11] | A **duty card**: train type, loco, rake, legs, sign-on time, "Acknowledge" button |
| **Sign on** | At a CMS kiosk by biometric or ID; not more than 30 minutes early [11] | A **kiosk screen** in the lobby. Signing on more than 30 min early (game clock) is refused, as on the real kiosk |
| **Breathalyser** | At sign-on and sign-off, results stored in CMS [12] | A short "blow" animation. Always passes: the game does not depict drinking |
| **Read circulars and caution orders** | The LP reads them before sign-on and signs for caution orders; "nil" caution order if none [13] | This run's **caution orders** (incidents.js already generates them) are shown as a sheet that must be read and signed. Speeds and km on it match the boards on the line |
| **Brake Power Certificate** | The LP checks the BPC is valid [14] | A BPC card with its validity. Sometimes *(game rule)* it has expired: report it to the controller (correct) or leave anyway (graded down) |
| **Brake feel test** | Soon after starting, below 20 km/h [14] | A HUD task: make a light application below 20 km/h and feel the speed drop |
| **Brake power test** | At 40 km/h or more in the first block section [14] | A HUD task in the first block section: apply until speed falls by a set amount *(game rule for the amount)* |
| **Crew change** | Crews change at crew-changing points within duty-hour limits [15] | A duty ends at a hub, never mid-leg. Legs per duty are limited by the duty hours (below) |
| **Sign off** | Breathalyser again; CMS records the times [12] | The sign-off screen shows duty time, running time, km and the grade |
| **Rest** | 16 h at headquarters, 8 h outstation (Board letter 2018, later held in abeyance) [16] | The game calendar moves on. Rest is never skipped *(game rule)* |

**Duty hours (HOER):** running duty 9 h (extendable with notice), sign-on to sign-off 11 h,
12 h at most when the crew-change point is about an hour away; at most 4 nights in a row;
125 h per fortnight [15][17]. The planner converts each leg to **real hours** at the trip
clock's 62 km/h (Delhi → Agra ≈ 3 h 10 min), so a duty is usually **2–3 legs**. The player
never sits through those hours: the clock jumps, as the trip clock already does.

<a id="grading"></a>

## 4. The inspector's grade

Real Loco Inspectors grade their crews in CMS out of 100: **Driving technique 25, Rules 30,
Technical 15, Habits 10, Accident record 20**. A is 80 or more, B 60–79, C 50–59, D below 50,
and D-grade crews are not booked [18]. The game uses the same headings, filled from things it
already measures:

| Heading (marks) | Measured from (existing systems) |
|---|---|
| **Driving technique (25)** | Comfort (peak acceleration and jerk, `runStats`), stopping accuracy, energy and regen use |
| **Rules (30)** | Signals obeyed, speed limits and caution orders kept (incl. the rear-clears rule), booked stops called, Kavach interventions |
| **Technical (15)** | Brake feel and brake power tests done properly, BPC handled, pantograph and fault handling (later, ENHANCEMENTS A-items) |
| **Habits (10)** | Horn at whistle boards and before starting (horn codes), VCD acknowledged in time, headlight dimmed at stations at night *(game rule)* |
| **Accident record (20)** | 20 with no SPAD or emergency brake; SPAD = 0 for this duty |

A **D grade** means *not booked*: the next duty is a **counselling session** (a Driver School
lesson on what went wrong) before you are rostered again, which mirrors the real "not booked" [18].

<a id="routes"></a>

## 5. Route knowledge

| Real rule | In the game |
|---|---|
| Before working a new section: **3 road-learning trips**, Up and Down counted separately, one at night (20:00–06:00). **6** on ghat sections and automatic signalling [19] | A leg direction you have not learned shows as **dotted** on the Bharat Network map. You learn it by riding along (ride as passenger: the clock moves on) or driving it with the inspector aboard (Kavach forced on, hints shown). After 3 trips, one of them at night (6 on a ghat leg), you get a **competency** for that direction |
| Knowledge **lapses after 3 months** off the section; refresher trips: 1 for a 3–6 month gap, 2 for 6 months to 2 years, 3 for over 2 years [19][20] | The game calendar counts days. A competency not used for 90 game days fades on the map and needs refresher trips by the same table |
| Road learning is tracked in CMS [11] | The **service book** lists every competency with its "last worked" date |

The real 2-trip and 3-trip norms are partly from a document that could not be read in full;
they are marked in `career.json` and will be re-checked before K3 is built.

<a id="safety"></a>

## 6. Safety, discipline and awards

| Real practice (source) | In the game |
|---|---|
| **SPAD:** since the 2016/2018 revisions, removal only in extreme cases, otherwise reduction in grade; return to running duty after re-training and a psycho-test [21]. Since a Board letter of Aug 2025, crews who fail the psycho-test become non-running [22] | A SPAD ends the duty. Before the next one: **re-training** (the signals lesson) and a short **psycho-test** (reaction and attention, like the CBAT style [7]). Two SPADs within 10 duties = down one grade *(game rule)*. You can always climb back |
| **Footplate inspections** by Loco Inspectors [18] | Some duties *(game rule: 1 in 4)* have an inspector aboard, shown on the duty card. That duty's grade counts double |
| **GM's Safety Award:** medal, certificate, citation and Rs 2,000 [23] | After 25 duties in a row with no SPAD or emergency brake *(game rule)*: a **safety award** certificate in the service book, downloadable as a PNG like the run card |
| **Running allowance** paid per 100 km: Mail 530, Passenger 525, Goods 520 (RBE 85/2019) [24] | The service book shows **footplate km** per grade. Rupee amounts are left out *(game rule: they would date quickly)* |

The career is about doing the job well. It never shows accidents with casualties, as the
game's derailment scenario doesn't either.

<a id="screens"></a>

## 7. The screens: aiming for the best look

All screens are original designs. They use **no Indian Railways logo, emblem or real CMS
interface**: they are "inspired by", in the game's existing dark-glass style.

| Screen | What it looks like |
|---|---|
| **Career card** (title screen) | A new entry above "Choose a route": a staff **ID card** with your name, grade, HQ lobby, footplate km and a grade-coloured stripe. One click opens the lobby |
| **Crew lobby** | A modal over a night view of your HQ station (the real 3D station behind blurred glass). On the left a **roster board** (LED-style rows: duty number, sign-on time, train type, legs). On the right a **kiosk panel**: Acknowledge → Sign on → Breathalyser → Caution orders → Go |
| **Caution order sheet** | A paper-style sheet in the game's own form layout (km, speed, reason, "nil" if none), signed with one click. It matches the boards placed on the line |
| **In the cab** | Small task chips under the HUD hint: "Brake feel test (below 20 km/h)", "Brake power test (first block, ≥ 40)", ticked when done. Nothing else new in the cab |
| **Sign-off and grade** | The existing run card, plus an **inspector panel**: the five headings as bars, the letter grade, one line of feedback per heading |
| **Service book** | A clean timeline: duties, grades, promotions, awards; the **network map** with your competent legs lit in corridor colours and dotted legs still to learn |
| **Promotion** | A full-screen certificate-style card ("Promoted to Loco Pilot (Goods)") with the date and footplate km, downloadable as a PNG for sharing |

Menus stay uncluttered: the career lives in one modal with tabs (Lobby · Service book), as the
owner prefers.

<a id="engine"></a>

## 8. Engine work

| Piece | Note |
|---|---|
| `state/career.js` (pure, tested) | Grade, HQ, calendar, duties, competencies, grade history, awards; promotion and lapse rules as data tables. localStorage key **`brs-career`**, nothing leaves the browser |
| `simulation/inspector.js` (pure, tested) | Turns a finished run (`runStats`, journey, signalling, Kavach, VCD, horn codes) into the five headings and a letter grade |
| `simulation/brakeTests.js` (pure, tested) | Brake feel and brake power test detection from speed and brake pipe, with the sourced thresholds |
| Duty planner | Uses `planner.js` + leg real hours to build HOER-legal duties from the HQ; reuses `trips` for chaining legs |
| UI | `CareerCard`, `CrewLobby`, `ServiceBook`, `PromotionCard` in `src/ui/`; the lobby reuses the title-screen 3D backdrop |
| Performance | **No new draw calls while driving** (task chips are DOM). The lobby uses the existing station scene behind blurred glass |

<a id="phases"></a>

## 9. Phases

| | Phase | Size | What the owner sees at the end |
|:-:|---|:-:|---|
| ⬜ | **K0 · Facts check**: re-verify the unconfirmed items (route-learning counts, refresher interval, PME) and lock the game rules | 🟢 S | This doc with every *unconfirmed* resolved or labelled |
| ⬜ | **K1 · Career core** (pure): grades, promotion rules, calendar, `brs-career`, tests | 🟢 S | Tests pass; `__BRS__.career` shows a career |
| ⬜ | **K2 · Inspector grading** (pure + run-card panel) | 🟡 M | Every run gets an A–D grade with five bars (career or not) |
| ⬜ | **K3 · Crew lobby + duty**: roster, sign-on kiosk, breathalyser, caution sheet, BPC, HOER duties, sign-off | 🟡 M | Sign on at Itarsi, drive two legs, sign off |
| ⬜ | **K4 · Brake tests + route knowledge** on the map | 🟡 M | Dotted vs lit legs; brake-test chips in the cab |
| ⬜ | **K5 · Ladder**: assistant runs, shunting test, goods, passenger, Mail/Express, premium type training | 🔴 L | Play from ALP to LP (Goods) |
| ⬜ | **K6 · Safety**: SPAD re-training + psycho-test, inspector duties, safety award, service book, promotion cards | 🟡 M | Screenshots of each screen |

### First mission scope ([issue #22](https://github.com/Heisenberg300604/bharat-rail-simulator/issues/22))

The issue title does not say whether the player should take a single assignment or start a persistent career. **Owner decision:** is this a standalone playable mission or a duty in the career above? If it is a career duty, confirm the first phase in the table before coding it. A standalone mission should not silently create a career or change free drive.

For the web game, the existing pieces cover most of the player journey:

| Player step | Reuse | Still to decide |
|---|---|---|
| Choose and begin | [Start screen](../src/ui/StartScreen.jsx), [existing run and lesson launch](../src/game/state/gameStore.js) | Which route, consist and objective make up the first assignment? |
| Drive | [Driver School step checks](../src/game/simulation/driverSchool.js), [journey state](../src/game/simulation/journeyManager.js) | Is instruction part of the assignment, or should the player drive unaided? |
| Finish or retry | [Run statistics](../src/game/simulation/runStats.js), [run card](../src/ui/JourneyComplete.jsx) | Keep the existing journey score, or approve K2 inspector grading? These are different grades. |

**Acceptance for the selected scope:** a player can find the assignment from the start screen, see its objective before driving, get a result tied to that objective, and start a clean retry. Starting a normal run afterwards must not carry over the assignment or change existing routes, controls, or records. For a career duty, specify separately what survives quitting and which event advances career progress. This is a proposed check, not a claim that the mode exists.

<a id="questions"></a>

## 10. Questions for the owner

- [ ] **Name on the ID card:** let the player type a name (stored only in the browser), or a fixed "Loco Pilot" title?
- [ ] **Headquarters:** let the player choose the HQ lobby from the hubs, or start everyone at one depot (recommended: choose; Itarsi as the default)?
- [ ] **Length:** about 60–80 duties to reach Mail/Express. Shorter or longer?
- [ ] **Real train numbers** on duty cards (e.g. a real Rajdhani number) or generic ones? Generic avoids timetable changes going stale.
- [ ] **Order:** K2 (grading) is useful on its own for every run. Build it first?

<a id="sources"></a>

## Sources

Full extracted facts, with every URL and the *unconfirmed* flags:
[`career-data/career.json`](career-data/career.json).
IRFCA.org blocked automated reading, so IRFCA facts come from search snippets; some IR PDFs
could not be read as text. Those items are marked unconfirmed.

1. Pay levels of loco pilots vs stationary staff (Railway Board order E(GP)2019/2/25): https://www.staffnews.in/2026/04/comparison-of-pay-levels-of-loco-pilots-with-stationary-staff.html
2. Residency for promotion, Sr ALP → LP (Shunting) Gr II (RBE 49/2024): https://www.gconnect.in/orders-in-brief/railways-orders-in-brief/residency-period-promotion-sr-alp-level-4-loco-pilot-shunter-grade-ii-level-4-railway.html
3. LP (Goods) selection: same as [1]
4. LP (Passenger) selection notification, SECR: https://secr.indianrailways.gov.in/uploads/files/1728906611633-Notification87.pdf
5. LP (Mail/Express) suitability, SECR: https://secr.indianrailways.gov.in/uploads/files/1747222160949-LPM.pdf
6. Vande Bharat crew training (DT Next): https://www.dtnext.in/amp/story/news/national/124-train-crews-trained-for-vande-bharat-operations-in-sr-737649
7. RRB ALP recruitment notice (CBT-1, CBT-2, CBAT, A-1): https://www.rrbcdg.gov.in/uploads/2026/01-ALP/012026ALP-CEN.pdf
8. ALP induction and conversion training (RBE 41/2020): https://railwayrule.com/?p=14547
9. Loco Inspector selection, Southern Railway: https://southernrailway.gov.in/srhqpb/home/NGaz/notifications/N23006_Notification.pdf
10. Life of a loco pilot (Scroll, 2024): https://scroll.in/article/1071603/the-harrowing-life-of-a-loco-pilot-no-time-to-eat-and-sleep
11. Crew Management System help, overview and crew console: https://cms.indianrail.gov.in/CMSHelp/CMSHELPDOCUMENTS/1_Overview%20till%20V5.3_24052016.htm · https://cms.indianrail.gov.in/CMSHelp/CMSHELPDOCUMENTS/3_Crew%20Console%20till%20V5.3_25052016.htm
12. Breathalyser and biometric at sign-on/off (Railway Board order): https://www.airfindia.org/2020/03/27/railway-board-order-breath-analyser-ba-test-and-bio-metric-verification-of-running-staff-during-signing-onoff/
13. Caution orders (IRFCA FAQ, operations): https://irfca.org/faq/faq-ops2.html
14. Brake power certificate, brake feel and brake power tests (SECR Zonal Safety Circular 05/2022): https://secr.indianrailways.gov.in/uploads/files/1660131557781-Zonal%20Safety%20Circular%20No.%2005-2022.pdf
15. Running duty limits (ThePrint): https://theprint.in/india/train-drivers-shouldnt-work-beyond-12-hours-railway-board/1803153
16. Rest at HQ and outstation, and the abeyance letter: https://www.gconnect.in/orders-in-brief/railways-orders-in-brief/rest-rules-for-running-staff-railway-boards-clarification.html
17. Duty hours of running staff (RBE 120/2016): https://www.staffnews.in/2016/12/duty-hours-of-running-staff-decisions.html
18. CMS inspector module (crew grading A–D, marks): https://cms.indianrail.gov.in/CMSHelp/CMSHELPDOCUMENTS/7_Inspector%20till%20V5.3_07062016.htm
19. Foot-plate inspection presentation, IRIMEE (route-learning norms; PDF not readable as text): https://rskr.irimee.in/sites/default/files/Presentation%20on%20Foot-plate%20Inspection.pdf
20. Route-learning lapse after the Ara derailment (Daily Pioneer): https://dailypioneer.com/india/ara-derailment-crew-route-learning-warning
21. SPAD punishment norms revised (AIRF 2016; Deccan Chronicle 2018): https://www.airfindia.org/2016/08/24/punishment-norms-in-cases-of-spad-railway-board-orders/ · https://www.deccanchronicle.com/nation/current-affairs/090118/guidelines-for-train-drivers-revised.html
22. Psycho-test after SPAD (court judgment citing the 2025 letter): https://courtkutchehry.com/judgments/surendra-kumar-vs-union-of-india-and-ors
23. GM's Safety Award (Free Press Journal): https://www.freepressjournal.in/mumbai/central-railway-honours-11-employees-with-safety-awards-for-exemplary-alertness-and-dedication
24. Running allowance rates (RBE 85/2019): https://www.staffnews.in/2019/05/7th-cpcp-running-allowance-kilometerage.html
