# Driving HUD Overhaul Plan

Replaces the current driving HUD with the layout drafted in `desktop/HUD overhaul.svg` while keeping all live simulation alerts, controls, and zero `backdrop-filter: blur` WebGL performance discipline.

## Decisions Confirmed
- **Hotkeys:** `H` = Horn (hold), `B` = Sander (hold, proper sand icon), `1–9` & `Tab` (& `C`) = Camera views / picker, `M` = Route map drawer, `T` = Next Station approach map drawer (keeps `T` for free-look when in Drone mode), `U` = Hide/show HUD, `E` = Emergency brake, `P` = Photo mode, `Esc` = Close open drawer/picker or Pause.
- **Left Signal Card:** Minimalist hooded 4-aspect flat mast matching the SVG draft, plus a compact Platform & Line indicator (`PF 1 · MAIN` / `PF 2 · LOOP`) without breaking the 102×178 card structure.
- **Train Numbering System:** Deterministic Indian Railways–style 5-digit train numbers and loco/rake road numbers keyed by line (classic routes + Bharat Network legs/trips) and locomotive/consist class.
- **Right Cluster & Dial:** 5+4 action grid, slim `F/N/R` + `kN · BP · BC` telemetry strip, 2-bar gauge card (TE/BE + BC, pointer-draggable) with tilting terrain incline widget + speed + limit sign, and edge-cropped oversized radial speedometer dial (`0–dialMax`, 12-wedge hub, red limit rim dot, GPU-composited needle).

## Implementation Steps
1. Add pure module `src/game/config/trainNumbers.js` + unit tests in `src/game/config/trainNumbers.test.js`.
2. Wire `trainIdentity`, `hudHidden`, `routeMapOpen`, `stationMapOpen`, and toggle actions into `src/game/state/gameStore.js`, `src/game/hooks/useKeyboardControls.js`, and `src/ui/controlsList.js`.
3. Update `src/ui/HudIcons.jsx` (clean icons matching the draft, keeping `IconSand` for `B` and adding map/next-station icons).
4. Rewrite `src/ui/SpeedometerDial.jsx` for the edge-cropped oversized dial with calibrated ticks, starburst hub, red limit dot, and compositor-only needle rotation.
5. Rewrite `src/ui/HUD.jsx` and `src/styles/hud.css` matching the SVG geometry, typography, gradients, and responsive breakpoints (zero `backdrop-filter: blur`).
6. Run `npm test` and `npm run build` in `desktop/`, inspect screenshots/live HUD if dev server is runnable, and check for regressions.
