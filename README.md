<div align="center">

<img src="desktop/src-tauri/icons/icon.png" alt="Bharat Rail Simulator icon" width="84">

# Bharat Rail Simulator

**भारत रेल सिम्युलेटर**

Drive Indian Railways trains with real braking physics, live signals, and Kavach.
Free in your browser or as a desktop app.

[![Latest release](https://img.shields.io/github/v/release/Heisenberg300604/bharat-rail-simulator?label=desktop)](https://github.com/Heisenberg300604/bharat-rail-simulator/releases/latest)

[**Play in the browser**](https://bharat-rail-simulator.app) · [**Download for desktop**](https://github.com/Heisenberg300604/bharat-rail-simulator/releases/latest) · [**Watch trailer (30 s)**](docs/trailer/bharat-rail-simulator-trailer.mp4) · [Fleet](#fleet) · [Routes](#routes) · [Controls](#controls)

<br>

<img src="docs/screenshots/hero-pamban.jpg" alt="Vande Bharat Express crossing the Pamban sea bridge vertical-lift span" width="880">

</div>

<br>

## What it is

A train-driving simulator built around the loco pilot's job: release the brakes, read the signals, respect speed limits and gradients, and bring hundreds of tonnes of steel to a gentle stop at the right mark on the platform.

- **Authentic driving feel** — realistic air-brake charging, traction curves, regenerative braking, gradients, wet-rail wheel slip, and banking locomotives on steep climbs.
- **Indian Railways rules** — multi-aspect signalling, **Kavach** train protection, the vigilance device (VCD), caution orders, alarm-chain events, and the guard's right-away flag and whistle.
- **Bharat Network** — plan multi-leg trips across **49 stations**, **7 corridors**, and **52 generated legs**.
- **A living world** — AI passenger and freight traffic, road vehicles, manned level crossings, crowds, boarding passengers, shifting day/night light, fog, and monsoon rain.
- **Recorded soundscape** — Indian locomotive horns, axle-by-axle rail joint clicks, speed-layered rolling noise, converter hum, station announcements, rain, thunder, and ambience.
- **Play your way** — three difficulty levels (**Trainee**, **Loco Pilot**, **Realistic**), a guided **Driver School**, run scorecards, personal bests, and a built-in **Photo Mode**.

## Gallery

<table align="center">
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/cab-kavach.jpg" alt="WAP-7 cab interior with live Kavach display, speedometer, and brake gauges" width="100%">
      <br><sub><b>Loco pilot's cab</b> — live Kavach, analog &amp; digital gauges, green signal ahead</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/bhor-ghat.jpg" alt="WAP-7 hauling red LHB coaches across the Bhor Ghat viaduct in the Western Ghats" width="100%">
      <br><sub><b>Bhor Ghat</b> — 1-in-37 climb over viaducts through the Western Ghats</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/konkan.jpg" alt="WDM-3D ALCO diesel locomotive exiting the Zuari bridge on the Konkan Railway at sunset" width="100%">
      <br><sub><b>Konkan Railway</b> — WDM-3D diesel &amp; blue ICF coaches at golden hour</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/gatimaan-taj.jpg" alt="Orange Vande Bharat Express crossing the Yamuna bridge with the Taj Mahal in the distance" width="100%">
      <br><sub><b>Gatimaan Corridor</b> — saffron-orange Vande Bharat past the Taj Mahal</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/night-station.jpg" alt="WAP-4 and Shatabdi Express departing New Delhi station at night with volumetric headlight beam and glowing platform lights" width="880">
  <br><sub><b>After dark</b> — New Delhi night departure with volumetric headlights, lit coach windows, and platform reflections</sub>
</p>

## Fleet

### Locomotives & Trainsets

| Train | Type | Top Speed | Highlights |
| --- | --- | :---: | --- |
| **WAP-7** | Electric (Passenger) | 140 km/h | 4,500 kW, 322 kN starting effort, regenerative braking |
| **WAG-9** | Electric (Freight) | 100 km/h | Heavy-hauler with 460 kN starting effort |
| **WAP-4** | Classic DC Electric | 140 km/h | 3,766 kW, pure air-brake driving (no regen) |
| **WCAM-1** | Heritage Dual-Current | 120 km/h | Driven in AC mode, 332 kN starting effort |
| **WDM-3D** | ALCO Diesel | 120 km/h | 3,300 hp with diesel engine sound and exhaust smoke |
| **Vande Bharat** | 8-car EMU Trainset | 160 km/h | White &amp; Blue or Saffron-Orange liveries |

### Coaches & Freight Wagons

- **LHB:** Red-grey (standard), **Humsafar Express** (3AC), **Shatabdi Express** (blue chair cars), **Tejas Express** (golden-orange), **Duronto Express** (meadow wrap)
- **ICF:** Classic Blue (Mail/Express), Heritage brick-red (1955–1990s) + SLR, Utkrisht beige &amp; maroon + SLR
- **Freight:** BOXN coal wagons, BCNA covered wagons, BTPN petrol tank wagons (+ BVZI brake van)
- **Custom consist length:** 4–16 LHB coaches, 4–18 ICF coaches, or 10–40 freight wagons (Vande Bharat runs fixed as an 8-car set)

## Routes

| Route | Line | Distance | Difficulty | Highlights |
| --- | --- | :---: | :---: | --- |
| **New Delhi → Ghaziabad** | Delhi Mainline | 8 km | Easy | Busy double line, highway alongside, 3 manned level crossings |
| **Karjat → Lonavala** | Bhor Ghat | 14 km | Hard | 1-in-37 climb, 5 tunnels, 3 viaducts, Khandala halt, freight bankers |
| **Thivim → Madgaon** | Konkan Railway | 16 km | Medium | Single line, 3 tunnels, Mandovi &amp; Zuari bridges, Karmali crossing |
| **Mandapam → Rameswaram** | Pamban Bridge | 12 km | Easy | 2.1 km sea bridge with vertical-lift span, old 1914 bridge alongside |
| **Mathura → Agra Cantt** | Gatimaan Corridor | 22 km | Medium | 130 km/h, automatic signals, Yamuna bridge, Taj Mahal view |
| **Howrah → Bandel** | Bengal Suburban | 13 km | Medium | 3 busy halts, dwell &amp; punctuality, level crossings, Hooghly river |

Plus **Bharat Network** — choose any origin and destination across **49 stations** and drive the route leg by leg.

> Routes are condensed and fictional segments inspired by real Indian Railways lines, not geographic recreations.

## Play

| Platform | Status | Link |
| --- | :---: | --- |
| **Web browser** | Live | [bharat-rail-simulator.app](https://bharat-rail-simulator.app) |
| **Windows, macOS, Linux** | Released | [Download latest release](https://github.com/Heisenberg300604/bharat-rail-simulator/releases/latest) |
| **Android** | In development | Coming later |

> The macOS app is not notarised by Apple, so macOS may display a warning the first time you open it.

**Your first departure:** hold `X` to release the brakes, wait for the brake pipe to reach `5.0`, then hold `W` for power. Start braking early — a full-service stop from `110 km/h` takes roughly **1 km**.

### Controls

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `W` / `S` (`↑` / `↓`) | More / less power, then regen brake | `H` | Horn |
| `Space` / `X` | Apply / release train brake | `V` | Acknowledge vigilance (VCD) |
| `E` / `Backspace` | Emergency brake | `B` | Sand (wet-rail grip) |
| `F` | Reverser | `L` / `K` | Headlight / cab light |
| `C`, `1`–`9`, `Tab` | Cameras (cab, interior, door, rear, orbit, drone, chase…) | `Q` | Platform action |
| `M` / `T` | Route map / station map | `U` | Toggle HUD |
| `P` | Photo mode | `Esc` / `R` | Pause &amp; settings / Restart |

## Licence & Credits

- **Code:** [MIT License](LICENSE)
- **3D models, audio &amp; images:** covered by their own individual licences (some with restrictions). Please check [ASSET_CREDITS.md](web/docs/ASSET_CREDITS.md) before reusing any asset.
- Created by [Nibedan Pati](https://nibedanpati.com), with thanks to everyone who contributed models, recordings, and feedback.

Found a bug or have railway feedback? [Report an issue](https://github.com/Heisenberg300604/bharat-rail-simulator/issues).

## Disclaimer

This is an independent hobby project. It is not affiliated with, endorsed by, or sponsored by Indian Railways or the Ministry of Railways.
