<div align="center">

<img src="assets/network/banner.svg" alt="Bharat Network: a schematic map of India's main rail lines" width="100%">

<br>

![Status](https://img.shields.io/badge/status-building-3b82f6?style=for-the-badge)
![Phases](https://img.shields.io/badge/phases-N0%E2%86%92N7-3b82f6?style=for-the-badge)
![Built](https://img.shields.io/badge/built-N0%E2%80%93N4%20%2B%20part%20N5%2FN6-16a34a?style=for-the-badge)
![Approval](https://img.shields.io/badge/each%20phase-needs%20a%20yes-16a34a?style=for-the-badge)

![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![React](https://img.shields.io/badge/React%2019-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![Three.js](https://img.shields.io/badge/Three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite%208-646CFF?style=flat-square&logo=vite&logoColor=white)
![No backend](https://img.shields.io/badge/backend-none-0f172a?style=flat-square)

### Pick a city. Pick another. Drive the line between them.

> [!NOTE]
> **Built (2026-12-04), owner's decisions:** ~25 km legs (14–28 km), schematic map, first trip Delhi → Chennai, legs only inside Bharat Network.
> **N0** 49 hubs, 52 legs on 7 corridors, 187 sources ([NETWORK_SOURCES.md](NETWORK_SOURCES.md); raw research in `network-data/`, rebuilt with `scripts/build-network.mjs`).
> **N1** planner · **N2** map modal on the title screen · **N3** leg generator (every leg in both directions passes `validateRoute`) · **N4** trips with save/resume, skip ("ride as passenger"), a running clock that sets the lighting, "Next leg" on the run card.
> **N5 (part)** Telugu, Odia, Kannada, Gujarati boards; termini end at the buffers; regional station colours; height above mean sea level on hub name boards; **junctions**: at the 38 hubs IR names "Junction" (or where 3+ network lines meet) a branch line splits off the outer yard track and curves away (scenery only, always on the right — a simplification). **N6 (part)** seven regional biomes. **N7 (part)** Highlights mode: drive only the ★ legs (first, last, ghats, tunnels, bridges ≥ 1 km; game rule), ride the rest, same arrival time.
> Platform life (chai stall, water booth, red-shirt porters, benches, clock) was already in every station. Not yet: regional-language announcements, AI traffic per corridor. Real data finding: Jhansi is now **VGLJ** (renamed 2022); the Bhubaneswar Rajdhani leaves the Grand Chord at Gomoh and runs via Adra and Hijli.

[The idea](#idea) •
[Scale](#scale) •
[Network](#network) •
[Stations](#stations) •
[Scenery](#scenery) •
[Engine](#engine) •
[Roadmap](#roadmap) •
[Questions](#questions)

</div>

---

> [!NOTE]
> Drafted 2026-11-21; the owner approved the whole plan on 2026-12-04. Status of each phase is in the [roadmap](#roadmap) table.

<a id="idea"></a>

## ✨ The idea

The player opens a map of India's main lines, picks **From** (e.g. New Delhi)
and **To** (e.g. Chennai Central), and the game plans the trip through real
junctions. The trip is split into **legs**, hub to hub. Each leg is a playable,
condensed route like today's six, with real station names in the right order,
that region's scenery, its station architecture and its signboard language.

<table>
<tr>
<td align="center" width="25%">🗺️<br><b>Pick From → To</b><br><sub>on a schematic map of the main lines</sub></td>
<td align="center" width="25%">🚉<br><b>Real junctions</b><br><sub>Agra, Jhansi, Bhopal, Nagpur, Vijayawada…</sub></td>
<td align="center" width="25%">⏱️<br><b>15–20 min legs</b><br><sub>condensed, with 2–4 halts each</sub></td>
<td align="center" width="25%">💾<br><b>Save &amp; resume</b><br><sub>drive one leg now, the next one later</sub></td>
</tr>
</table>

> [!TIP]
> **Additive by design.** The six existing routes stay exactly as they are,
> under *Classic routes*. Bharat Network is a new entry on the title screen.

<a id="scale"></a>

## 📏 The core constraint: scale

| | Real | In game today |
| :-- | :-- | :-- |
| New Delhi → Chennai (GT route) | ≈ **2,180 km** *(to verify)*, ~17 h of driving at 130 km/h | — |
| Longest current route | — | **16 km** (Konkan) |

Driving 2,000 km in real time is not a game. One continuous 2,000 km world
would also need a full engine rewrite: streaming track and terrain, a floating
origin for float32 precision, and unloading the world behind the train. **So the
plan uses condensed legs, not one giant route:**

| | |
| :-- | :-- |
| 📐 **1 : 10 condensing** | A real leg of 150–350 km becomes a **20–30 km** game route |
| 🕒 **Play time** | Delhi → Chennai ≈ 10 legs ≈ **3 hours**, over several sittings |
| ⏭️ **Skip any leg** | "Ride as passenger": the train moves along the map, the clock jumps forward |
| 🌄 **Highlights mode** | Drive only the scenic legs: ghats, big bridges, termini |
| 🌙 **Continuous clock** | Night falls around Itarsi; you can roll into Chennai at dawn |

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Plan: pick From and To
    Plan --> Drive: leg 1
    Drive --> Arrive
    Arrive --> Interlude: trip saved
    Interlude --> Drive: next leg
    Interlude --> Skip: ride as passenger
    Skip --> Interlude
    Arrive --> [*]: final hub
```

<a id="network"></a>

## 🗺️ The network

> [!IMPORTANT]
> Everything in this section is a **draft**. Distances, station order, zones and
> speeds are verified and cited in phase **N0** before anything is built.

The **starter network** covers the metros the owner named, plus the junctions
that join them: the Golden Quadrilateral and its diagonals, the busiest
corridors on Indian Railways (source to be cited in N0).

<div align="center">

| 🏙️ Metro hub | Code | Line colour on the map |
| :-- | :--: | :-- |
| New Delhi | `NDLS` | 🟠 Grand Trunk · 🔴 Mumbai · 🟢 Howrah |
| Mumbai (CSMT / Mumbai Central) | `CSMT` `MMCT` | 🔴 Delhi · 🟣 Bengaluru · 🩵 Howrah via Nagpur |
| Chennai Central | `MAS` | 🟠 Grand Trunk · 🔵 East Coast · 🟣 Bengaluru |
| KSR Bengaluru | `SBC` | 🟣 Mumbai – Chennai |
| Howrah | `HWH` | 🟢 Delhi · 🔵 East Coast · 🩵 Mumbai |
| Bhubaneswar (Odisha) | `BBS` | 🔵 East Coast |

</div>

### 🟠 First trip: New Delhi → Chennai Central (Grand Trunk route)

| # | Leg | Terrain | Signature moment |
| :-: | :-- | :-- | :-- |
| 1 | New Delhi → Agra Cantt | Yamuna plains | 🚄 160 km/h corridor |
| 2 | Agra Cantt → Jhansi | Chambal ravines | 🌉 Chambal bridge |
| 3 | Jhansi → Bhopal | Bundelkhand rocky scrub | 🪨 Granite outcrops |
| 4 | Bhopal → Itarsi | Budni ghat | 🌉 Narmada bridge |
| 5 | Itarsi → Nagpur | Satpura forest | ⛰️ Ghats and tunnels |
| 6 | Nagpur → Balharshah | Wardha valley | 🏭 Coal belt |
| 7 | Balharshah → Kazipet | Deccan | 🌉 Godavari crossing |
| 8 | Kazipet → Vijayawada | Telangana plateau | 🌉 Krishna bridge |
| 9 | Vijayawada → Gudur | Coastal Andhra | 🌴 Paddy and palms |
| 10 | Gudur → Chennai Central | Chennai suburbs | 🛑 Arrival into a terminus |

### 🔵 New Delhi → Bhubaneswar (Odisha)

`NDLS` → Kanpur → Prayagraj → Pt. DDU → Gaya → Dhanbad → Asansol → Kharagpur →
Balasore → Cuttack 🌉 *(Mahanadi bridge)* → `BBS`

<details>
<summary><b>📋 Draft junction list (33 stations)</b></summary>
<br>

Agra Cantt · Gwalior · Jhansi · Bhopal · Itarsi · Nagpur · Balharshah · Kazipet ·
Vijayawada · Gudur · Kanpur Central · Prayagraj · Pt. DDU · Gaya · Dhanbad ·
Asansol · Kharagpur · Balasore · Cuttack · Visakhapatnam · Kota · Ratlam ·
Vadodara · Surat · Bhusaval · Manmad · Pune · Solapur · Wadi · Guntakal ·
Renigunta · Katpadi · Jolarpettai

</details>

**How it is stored.** The graph is plain data in
`src/game/network/indiaNetwork.js`. Nodes are stations. Edges are corridors
with real distance, zone, single/double line, sectional speed, terrain type and
signature features (bridge, ghat, tunnel). The trip planner is a shortest-path
search over this graph: pure JS, unit-tested.

<a id="stations"></a>

## 🚉 Stations with character

| | Today | Planned |
| :-- | :-- | :-- |
| 🏗️ **Layouts** | 5 presets | + `metroTerminus` (dead-end tracks: CSMT, Howrah and Chennai Central are termini, so you stop short of the buffer stops) · + `junction` (a branch line visibly diverging, "JN." on the board) |
| 🏷️ **Classes** | major / halt | IR's official categories **NSG1–6, SG, HG** (source in N0) set size, platform count, crowd, building and dwell |
| 🏛️ **Architecture** | 6 colour styles | Mumbai Indo-Gothic · Chennai red Indo-Saracenic · Howrah red brick · Odisha temple motifs · Bengaluru granite · Delhi sandstone (procedural styles, not copies of real buildings) |
| 🔤 **Scripts** | Devanagari, Bengali, Tamil | + **Odia, Telugu, Kannada, Gujarati**; boards in three languages (regional · Hindi · English) as on IR. Noto fonts (OFL), credited |
| ☕ **Platform life** | crowds | Tea stalls · book stalls · red-shirt porters · water hydrants · the height-above-sea-level line on the name board · loco sheds and goods yards at big junctions |
| 📢 **Announcements** | Hindi + English | The region's language, where the browser has the voice (extends D1) |

<a id="scenery"></a>

## 🌄 Regions and scenery

New biome kits for `world/biomes` and rich scenery. Each one is configuration
plus a few new procedural props, with **no downloaded assets required**.

| Region | Look | Legs |
| :-- | :-- | :-- |
| 🏜️ Chambal ravines | Eroded badlands, thorn scrub | Agra → Jhansi |
| 🪨 Bundelkhand / Deccan scrub | Rocky outcrops, dry grass | Jhansi → Bhopal, Balharshah → Kazipet |
| 🌳 Central-India forest | Sal and teak, Satpura ghats | Bhopal → Nagpur |
| 🌾 Black-soil cotton | Flat dark fields, cotton | Nagpur → Balharshah |
| 🌴 Godavari / Krishna delta | Paddy, palms, canals | Kazipet → Gudur |
| 🥥 Odisha coast | Paddy, coconut groves | Kharagpur → Bhubaneswar |
| 🗿 Bengaluru plateau | Granite boulders | Mumbai ↔ Chennai via Bengaluru |

<a id="engine"></a>

## ⚙️ Engine work and risks

The key piece is a **leg generator**. It outputs the same plain route definition
the hand-made routes use, so everything downstream already works: signals,
Kavach, the timetable, run cards and audio.

```mermaid
flowchart LR
    A[("indiaNetwork.js<br/>corridor data")] --> B["generateLeg(corridor, seed)"]
    B --> C["buildRoute"]
    C --> D{"validateRoute"}
    D -- pass --> E["RouteWorld<br/>3D world"]
    E --> F(["🚆 Drive the leg"])
    D -- fail --> X["❌ test fails"]
    classDef data fill:#e0f2fe,stroke:#0284c7,color:#0c4a6e
    classDef new fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef ok fill:#dcfce7,stroke:#16a34a,color:#14532d
    class A data
    class B new
    class C,D,E,F ok
```

<sub>🟡 new · 🟢 already in the game · 🔵 data</sub>

| | Item | Note |
| :-: | :-- | :-- |
| 🧩 | **Leg generator** *(the big one)* | `generateLeg(corridor, seed)` builds segments, gradient profile, stations, speed limits, signals, bridges, tunnels, terrain zones, level crossings and AI trains. Pure and seeded. A test runs `validateRoute` on **every** leg of the network. |
| 📏 | **Route length 20–30 km** | No hard-coded length cap found. Terrain, track and scenery are chunked but built at load, so memory and load time grow with length. **Measure** load time, draw calls and Low-preset FPS on the first 30 km leg. |
| ⏳ | **Loading between legs** | Each leg remounts `RouteWorld`. A map interlude plays while it builds. |
| 🧾 | **Real data** | Distances, station order, zones and speeds come from IR timetables, Wikipedia with references and IRFCA. Track geometry stays fictional and condensed, and the game says so, as it does today. |
| 💾 | **Save data** | New localStorage key `brs-network`: the current trip, legs done, the clock and corridors driven (the map lights up as you go). |

> [!WARNING]
> **Map legality.** How India's official boundary is drawn is legally sensitive.
> The recommendation is a **schematic network diagram**, roughly geographic like
> a metro map (see the banner above), **not** a drawn outline of India. It
> avoids border issues and also reads better on a phone.

<a id="roadmap"></a>

## 🛤️ Roadmap

```mermaid
flowchart LR
    N0["N0 · Data + sources"] --> N1["N1 · Trip planner"]
    N1 --> N2["N2 · Map screen"]
    N1 --> N3["N3 · Leg generator"]
    N2 --> N4["N4 · Trip chaining"]
    N3 --> N4
    N3 --> N5["N5 · Station variety"]
    N3 --> N6["N6 · Regional biomes"]
    N4 --> N7["N7 · Fill the network"]
    N5 --> N7
    N6 --> N7
    classDef s fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef m fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef l fill:#fee2e2,stroke:#dc2626,color:#7f1d1d
    class N0,N1 s
    class N2,N4,N5,N6 m
    class N3,N7 l
```

<sub>🟢 small · 🟡 medium · 🔴 large · ✅ built · 🟨 partly built · ⬜ not started</sub>

| | Phase | Size | What the owner sees at the end |
| :-: | :-- | :-: | :-- |
| ✅ | **N0 · Network data + sources**: hubs, corridors, real distances, station order, zones, speeds, signature features, all cited | 🟢 S | A data file and a sources section here. No game change. |
| ✅ | **N1 · Trip planner** (pure): shortest path, leg list, real km → game km, play-time estimate, tests | 🟢 S | Tests pass; `__BRS__.planTrip('NDLS','MAS')` prints the legs |
| ✅ | **N2 · Network map screen**: schematic map, pick From/To, see the path and legs, start leg 1 | 🟡 M | A new title-screen entry with the map |
| ✅ | **N3 · Leg generator**: Delhi → Agra generated and drivable end to end, then measured | 🔴 L | Drive a generated leg; screenshots + FPS/draw-call numbers |
| ✅ | **N4 · Trip chaining**: arrive → interlude → next leg; skip; save/resume; clock carries over | 🟡 M | Drive Delhi → Agra → Jhansi, quit, resume |
| 🟨 | **N5 · Station variety**: classes, terminus/junction layouts, regional styles, new scripts, platform life | 🟡 M | Screenshots of 4–5 visibly different stations |
| 🟨 | **N6 · Regional biomes**, one region per approval | 🟡 M each | Screenshots per region |
| 🟨 | **N7 · Fill the network**: all starter corridors, Highlights mode, AI traffic per corridor, links to Daily Working (B2) and Loco Link (B3) | 🔴 ongoing | Delhi → Chennai and Delhi → Bhubaneswar fully playable |

> [!TIP]
> 🎯 **First complete trip to aim for: New Delhi → Chennai Central.**
> N3 and N4 already make its first legs playable.

<a id="questions"></a>

## ❓ Open questions

- [x] **Leg length:** ≈ 25 km (built as 14–28 km, 1 : 10)
- [x] **Map style:** schematic
- [x] **First trip to finish:** Delhi → Chennai
- [x] **Where legs appear:** only inside Bharat Network

---

<div align="center">

<img src="assets/network/logo.svg" alt="Bharat Network logo" width="56">

<sub><b>Bharat Rail Simulator</b> · Bharat Network plan · drafted 2026-11-21</sub><br>
<sub>Track geometry is fictional and condensed. Real-world data is cited in phase N0.</sub>

</div>
