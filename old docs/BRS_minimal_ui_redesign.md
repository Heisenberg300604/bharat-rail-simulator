# Bharat Rail Sim: Minimal Modern UI Redesign (Low-Quota Spec)

**Target:** Tauri v2 + React/TS + CSS | **Mode:** Low-Quota Agent Execution

## 0. STRICT AGENT RULES (LOW-QUOTA MODE)

1. **1-Line Recon Only:** Locate UI files in one command before editing:
   `rg --files src | rg -i "ui|menu|title|route|network|settings|pause|photo|hud|css"`
2. **Never Read Whole Files:** Only inspect targeted slices (`rg -n -C 5 "pattern" path` or `sed -n '1,40p' path`).
3. **Surgical 1-Line Edits:** Use `python -c`, `sed -i`, or PowerShell `-replace` for CSS/JSX patches. Do not rewrite working logic or state hooks.
4. **Icon Style Rule (MANDATORY):** Reuse the **exact icon library/style already present in the codebase** (monochrome line SVGs). **NEVER use a sparkle (`✨` / `Sparkles`) icon anywhere** (use a plain sun/circle for Clear weather, plain dot/pin for highlights). Remove all cartoon emojis from Time/Weather/UI buttons.
5. **Zero Chatter & Single Build Check:** Output 1-line status updates per screen (`[UI-1 Done] Title rail updated.`). Run `npm run build` once at the end.

---

## 1. Global Design Tokens (Apply to Root CSS)

Replace thick colored left-borders (`border-left: 3px solid ...`) and nested card boxes with flat hairline dividers and translucent glass panels:

```css
:root {
  --ui-glass: rgba(12, 16, 22, 0.88);
  --ui-surface: #0d1117;
  --ui-input: #121821;
  --ui-hover: #17202d;
  --ui-border: #232b38;
  --ui-hairline: #1b222e;
  --ui-accent: #f59e0b;      /* IR Amber: active states & primary CTAs ONLY */
  --ui-via: #38bdf8;         /* Cyan: via-station chips & map pins */
  --ui-text: #efeff0;
  --ui-muted: #94a3b8;
  --ui-dim: #64748b;
  --ui-radius: 10px;
}

.ui-glass {
  background: var(--ui-glass);
  backdrop-filter: blur(12px);
  border: 1px solid var(--ui-border);
  border-radius: var(--ui-radius);
}
.ui-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px solid var(--ui-hairline);
}
```

---

## 2. Five-Screen Redesign Checklist

### UI-1: Title Screen
* Convert solid left sidebar into a floating `.ui-glass` rail (`margin: 16px`, `width: 220px`) over the live 3D station viewport.
* Remove bordered boxes and multi-colored left stripes from nav items; use borderless rows with a subtle `#17202D` active pill + thin `2.5px` IR Amber indicator on the active item only.
* Merge top-right `Credits` and `Support` into one translucent pill; keep bottom-right corridor status as a minimal pill.

### UI-2: Route Dispatch
* Top bar: single floating `.ui-glass` bar (`← Home | All / Mainline / Ghat / Coastal | Network | Settings`).
* Unified two-column `.ui-glass` panel leaving the right 3D scene open; separate corridor list and detail pane with a `1px` hairline.
* **Fix Clipped Dropdowns:** Stack `Locomotive`, `Consist`, `Length`, `Difficulty`, and `Atmosphere` as full-width horizontal rows so `WAG-9 · Freight (100 km/h)` and `Red-Grey LHB (standard)` never truncate.
* Keep elevation profile compact with inline stats (`14 km · +214 m · 1:37 · 80 km/h`).

### UI-3: Unified Settings Modal
* Merge `Graphics & World`, `Driving & Rules`, `Audio & Voice`, `Controls`, and `Guide & Credits` into one centered modal with a left vertical navigation rail.
* Remove the thick orange modal left-border and all nested card wrappers; use flat `.ui-row` entries with hairline dividers.
* Replace the boxed `×` button with a borderless circular close button.

### UI-4: Pause Overlay & Photo Mode Dock
* **Pause:** Compact centered card (`320px` wide) — `PAUSED` + `ESC` badge, full-width Amber `Resume`, `2x2` grid (`Settings`, `Controls`, `Photo Mode`, `Restart Run`), and borderless footer links (`Title Screen · Quit to Desktop`).
* **Photo Mode:** Single-row floating `.ui-glass` dock at the bottom (`TIME` icons | `WEATHER` icons — **no sparkle icon** | `LENS` slider | `Capture`, `Hide`, `Exit`). Move keyboard hints to a subtle muted line directly above the dock.

### UI-5: Bharat Network Planner (Compact Right Rail + Via + Train Picker)
* **Left Map:** Edge-to-edge canvas (remove thick green modal border, double top toolbars, and boxed bottom legend). Float `From / + Via / To / Chain` (top-left), `India / Core / Fit / Grid` (top-right), compact zoom pill (bottom-right), and minimal corridor dot-strip (bottom-left) directly over the map.
* **Right Planner (5 Compact Hairline Strips):**
  1. **Endpoints + Inline Via:** `FROM` row, active `VIA` chip (`Bhopal Jn · BPL ×`) + `+ Add via` + `Chain legs` row, and `TO` row, with a vertical `⇅` swap button. Sync `VIA` pin in cyan (`#38BDF8`) on the map.
  2. **Inline Train & Consist Bar:** Single `24px` row with Locomotive dropdown (`WAP-7 · Passenger`), Consist dropdown (`LHB Rajdhani`), and Coach stepper (`− 12 cars +`).
  3. **Single-Line Telemetry:** `2,181 km · 10 legs · ~3h 30m · 0/10 driven` + `Save` button.
  4. **Itinerary Timeline:** Scrollable vertical leg list with `Highlights only` toggle and `VIA` badge on via-stop legs.
  5. **Footer:** `Clear route` (left) + Amber `Start Leg 1 ▶` CTA (right).

---

## 3. Embedded 5-Screen Master SVG Wireframe

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 1420" width="100%">
  <defs>
    <style>
      .f-sans { font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif; }
      .f-mono { font-family: 'JetBrains Mono', 'Cascadia Code', monospace; }
      .lbl-xs { font-size: 8px; letter-spacing: 1.1px; font-weight: 600; fill: #64748B; }
      .lbl-md { font-size: 10.5px; fill: #E2E8F0; font-weight: 500; }
      .lbl-title { font-size: 14px; fill: #F2F2EE; font-weight: 700; }
      .panel { fill: #0C1016; fill-opacity: 0.90; stroke: #232B38; stroke-width: 1; }
      .input-box { fill: #121821; stroke: #252E3C; stroke-width: 1; }
      .hairline { stroke: #1B222E; stroke-width: 1; }
      .amber { fill: #F59E0B; }
      .dark-txt { fill: #090C10; font-weight: 700; }
    </style>
    <linearGradient id="bgScene" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#141A24"/>
      <stop offset="52%" stop-color="#1C232F"/>
      <stop offset="53%" stop-color="#11171D"/>
      <stop offset="100%" stop-color="#0B0F14"/>
    </linearGradient>
    <linearGradient id="bgDark" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0C1017"/>
      <stop offset="100%" stop-color="#070A0E"/>
    </linearGradient>
    <linearGradient id="elevGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#22C55E" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#22C55E" stop-opacity="0.0"/>
    </linearGradient>
    <clipPath id="mapClip">
      <rect x="81" y="1037" width="778" height="334"/>
    </clipPath>
  </defs>

  <rect width="1440" height="1420" fill="#07090D"/>
  <text x="36" y="31" class="f-sans" font-size="12" font-weight="700" fill="#EFEFEA" letter-spacing="1.4">BHARAT RAIL SIMULATOR</text>
  <text x="228" y="31" class="f-mono" font-size="10.5" fill="#64748B">/  MINIMAL MODERN UI WIREFRAME (5 SCREENS)</text>

  <g transform="translate(1062, 18)">
    <rect x="0" y="2" width="12" height="12" rx="3" fill="#0C1016" stroke="#232B38"/>
    <text x="18" y="12" class="f-mono" font-size="9" fill="#94A3B8">Glass #0C1016</text>
    <rect x="112" y="2" width="12" height="12" rx="3" fill="#1B222E"/>
    <text x="130" y="12" class="f-mono" font-size="9" fill="#94A3B8">Hairline #1B222E</text>
    <rect x="242" y="2" width="12" height="12" rx="3" fill="#F59E0B"/>
    <text x="260" y="12" class="f-mono" font-size="9" fill="#94A3B8">IR Amber #F59E0B</text>
  </g>
  <line x1="36" y1="46" x2="1404" y2="46" stroke="#161C26" stroke-width="1"/>

  <!-- FRAME 01: TITLE SCREEN -->
  <g id="frame-01">
    <rect x="36" y="62" width="670" height="414" rx="10" fill="#0B0E14" stroke="#1E2532"/>
    <text x="50" y="81" class="f-mono" font-size="9.5" fill="#94A3B8">01  /  TITLE SCREEN  ·  FLOATING GLASS RAIL, BORDERLESS NAV</text>
    <line x1="36" y1="90" x2="706" y2="90" stroke="#1A212C"/>
    <rect x="37" y="91" width="668" height="384" fill="url(#bgScene)"/>
    <g stroke="#283344" stroke-width="1" fill="none" opacity="0.55">
      <line x1="360" y1="292" x2="250" y2="475"/><line x1="400" y1="292" x2="345" y2="475"/>
      <line x1="455" y1="292" x2="540" y2="475"/><line x1="490" y1="292" x2="645" y2="475"/>
      <polygon points="340,292 520,292 610,475 290,475" stroke="#222C3A" stroke-dasharray="4 4"/>
      <line x1="315" y1="238" x2="565" y2="238"/><line x1="335" y1="238" x2="335" y2="335"/><line x1="545" y1="238" x2="545" y2="335"/>
    </g>
    <rect x="52" y="106" width="192" height="354" rx="10" class="panel"/>
    <text x="68" y="128" class="f-mono" font-size="7.5" fill="#F59E0B" letter-spacing="1.2">IR BROAD GAUGE · 1676 MM</text>
    <text x="68" y="148" class="f-sans" font-size="15.5" font-weight="700" fill="#EFEFEA">Bharat Rail</text>
    <text x="68" y="166" class="f-sans" font-size="15.5" font-weight="700" fill="#EFEFEA">Simulator</text>
    <line x1="68" y1="180" x2="228" y2="180" class="hairline"/>
    <rect x="60" y="190" width="176" height="28" rx="6" fill="#17202D"/>
    <rect x="62" y="197" width="2.5" height="14" rx="1.25" class="amber"/>
    <polygon points="75,200 75,208 82,204" fill="#F59E0B"/>
    <text x="92" y="208" class="f-sans" font-size="11" font-weight="600" fill="#EFEFEA">Play</text>
    <text x="220" y="208" class="f-sans" font-size="11" fill="#64748B" text-anchor="end">›</text>
    <g class="f-sans" font-size="10.5" fill="#94A3B8">
      <circle cx="78" cy="234" r="3" fill="none" stroke="#64748B" stroke-width="1.2"/><text x="92" y="237">Bharat Network</text>
      <rect x="74" y="259" width="8" height="6" rx="1" fill="none" stroke="#64748B" stroke-width="1.2"/><text x="92" y="265">Training</text>
      <text x="222" y="265" class="f-mono" font-size="8.5" fill="#64748B" text-anchor="end">0/4</text>
      <path d="M75 294 V288 M78 294 V285 M81 294 V290" stroke="#64748B" stroke-width="1.2"/><text x="92" y="293">Records</text>
      <circle cx="78" cy="318" r="3" fill="none" stroke="#64748B" stroke-width="1.2" stroke-dasharray="2 1.5"/><text x="92" y="321">Settings</text>
      <rect x="74" y="342" width="8" height="8" rx="1.5" fill="none" stroke="#64748B" stroke-width="1.2"/><text x="92" y="349">Guide &amp; Credits</text>
    </g>
    <line x1="68" y1="366" x2="228" y2="366" class="hairline"/>
    <text x="68" y="382" class="f-sans" font-size="9.5" font-weight="600" fill="#E2E8F0">Bhor Ghat · WAG-9</text>
    <text x="68" y="395" class="f-sans" font-size="8.5" fill="#64748B">Red-grey LHB · Loco Pilot</text>
    <rect x="68" y="406" width="160" height="26" rx="6" class="amber"/>
    <text x="148" y="423" class="f-sans dark-txt" font-size="10" text-anchor="middle">Quick Drive  ▶</text>
    <text x="148" y="449" class="f-sans" font-size="9" fill="#64748B" text-anchor="middle">Quit to Desktop</text>
    <rect x="536" y="106" width="154" height="26" rx="13" class="panel"/>
    <text x="551" y="123" class="f-sans" font-size="9" fill="#94A3B8">Credits ↗</text>
    <line x1="607" y1="112" x2="607" y2="126" stroke="#232B38"/>
    <text x="620" y="123" class="f-sans" font-size="9" font-weight="600" fill="#F59E0B">♥ Support</text>
    <rect x="538" y="434" width="152" height="26" rx="13" class="panel"/>
    <circle cx="552" cy="447" r="3" fill="#22C55E"/>
    <text x="562" y="450" class="f-sans" font-size="9" fill="#CBD5E1">Karjat → Lonavala</text>
    <text x="678" y="450" class="f-mono" font-size="8" fill="#64748B" text-anchor="end">SIM</text>
  </g>

  <!-- FRAME 02: ROUTE DISPATCH -->
  <g id="frame-02">
    <rect x="734" y="62" width="670" height="414" rx="10" fill="#0B0E14" stroke="#1E2532"/>
    <text x="748" y="81" class="f-mono" font-size="9.5" fill="#94A3B8">02  /  ROUTE DISPATCH  ·  FULL-WIDTH FIELDS, INLINE PROFILE</text>
    <line x1="734" y1="90" x2="1404" y2="90" stroke="#1A212C"/>
    <rect x="735" y="91" width="668" height="384" fill="url(#bgScene)"/>
    <rect x="750" y="104" width="638" height="30" rx="8" class="panel"/>
    <text x="764" y="123" class="f-sans" font-size="9.5" font-weight="500" fill="#E2E8F0">← Home</text>
    <line x1="816" y1="110" x2="816" y2="128" stroke="#232B38"/>
    <rect x="826" y="110" width="38" height="18" rx="4" fill="#1C2533"/>
    <text x="845" y="122" class="f-sans" font-size="8.5" font-weight="600" fill="#EFEFEA" text-anchor="middle">All</text>
    <text x="886" y="122" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="middle">Mainline</text>
    <text x="932" y="122" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="middle">Ghat</text>
    <text x="974" y="122" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="middle">Coastal</text>
    <text x="1312" y="122" class="f-sans" font-size="9" fill="#94A3B8" text-anchor="end">Network</text>
    <line x1="1322" y1="110" x2="1322" y2="128" stroke="#232B38"/>
    <text x="1374" y="122" class="f-sans" font-size="9" fill="#94A3B8" text-anchor="end">Settings</text>
    <rect x="750" y="144" width="484" height="278" rx="10" class="panel"/>
    <line x1="912" y1="144" x2="912" y2="422" class="hairline"/>
    <text x="764" y="164" class="f-mono lbl-xs">CORRIDORS (6)</text>
    <g class="f-sans">
      <text x="764" y="186" font-size="10" font-weight="500" fill="#CBD5E1">Delhi Mainline</text>
      <text x="764" y="198" font-size="8" fill="#64748B">8 km · Easy</text>
      <line x1="764" y1="208" x2="898" y2="208" class="hairline"/>
      <rect x="756" y="212" width="150" height="38" rx="6" fill="#17202D"/>
      <rect x="758" y="220" width="2.5" height="22" rx="1.25" class="amber"/>
      <text x="768" y="228" font-size="10" font-weight="700" fill="#EFEFEA">Bhor Ghat</text>
      <circle cx="771" cy="239" r="2.2" fill="#EF4444"/>
      <text x="778" y="242" font-size="8" fill="#94A3B8">14 km · Hard</text>
      <text x="898" y="228" class="f-mono" font-size="8.5" fill="#22C55E" text-anchor="end">53 pts</text>
      <text x="764" y="268" font-size="10" font-weight="500" fill="#CBD5E1">Konkan Railway</text>
      <text x="764" y="280" font-size="8" fill="#64748B">16 km · Medium</text>
      <line x1="764" y1="290" x2="898" y2="290" class="hairline"/>
      <text x="764" y="308" font-size="10" font-weight="500" fill="#CBD5E1">Pamban Bridge</text>
      <text x="764" y="320" font-size="8" fill="#64748B">12 km · Easy</text>
      <line x1="764" y1="330" x2="898" y2="330" class="hairline"/>
      <text x="764" y="348" font-size="10" font-weight="500" fill="#CBD5E1">Gatimaan Corridor</text>
      <text x="764" y="360" font-size="8" fill="#64748B">22 km · Medium</text>
      <line x1="764" y1="370" x2="898" y2="370" class="hairline"/>
      <text x="764" y="388" font-size="10" font-weight="500" fill="#94A3B8">Howrah Rajdhani</text>
      <text x="764" y="400" font-size="8" fill="#64748B">28 km · Medium</text>
    </g>
    <text x="928" y="168" class="f-sans lbl-title">Bhor Ghat</text>
    <rect x="1008" y="156" width="38" height="15" rx="3" fill="#2A161B" stroke="#7F1D1D" stroke-width="0.8"/>
    <text x="1027" y="166.5" class="f-mono" font-size="7.5" fill="#F87171" text-anchor="middle">HARD</text>
    <text x="928" y="182" class="f-sans" font-size="9" fill="#94A3B8">Karjat (KJT) → Lonavala (LNL) · Double Line</text>
    <text x="928" y="201" class="f-sans" font-size="9.5" font-weight="600" fill="#EFEFEA">Dispatch</text>
    <rect x="928" y="206" width="42" height="2" rx="1" class="amber"/>
    <text x="988" y="201" class="f-sans" font-size="9.5" fill="#64748B">Stations (3)</text>
    <line x1="928" y1="208" x2="1218" y2="208" class="hairline"/>
    <rect x="928" y="216" width="290" height="44" rx="6" fill="#090D12" stroke="#1A222E"/>
    <path d="M940 247 L1010 243 L1095 232 L1145 227 L1206 227 L1206 254 L940 254 Z" fill="url(#elevGrad)"/>
    <path d="M940 247 L1010 243 L1095 232 L1145 227 L1206 227" fill="none" stroke="#22C55E" stroke-width="1.6"/>
    <circle cx="940" cy="247" r="2.2" fill="#EFEFEA"/><circle cx="1145" cy="227" r="2.2" fill="#EFEFEA"/><circle cx="1206" cy="227" r="2.2" fill="#EFEFEA"/>
    <text x="940" y="229" class="f-mono" font-size="7.5" fill="#94A3B8">14 km · +214 m · 1:37 · 80 km/h</text>
    <text x="1206" y="253" class="f-mono" font-size="7" fill="#64748B" text-anchor="end">5 tunnels · 3 viaducts</text>
    <g class="f-sans">
      <text x="928" y="281" font-size="9" fill="#94A3B8">Locomotive</text>
      <rect x="1006" y="268" width="212" height="22" rx="5" class="input-box"/>
      <text x="1016" y="282" font-size="9.5" fill="#EFEFEA">WAG-9 · Freight (100 km/h)</text>
      <text x="1208" y="282" font-size="9" fill="#64748B" text-anchor="end">▾</text>
      <text x="928" y="309" font-size="9" fill="#94A3B8">Consist</text>
      <rect x="1006" y="296" width="212" height="22" rx="5" class="input-box"/>
      <text x="1016" y="310" font-size="9.5" fill="#EFEFEA">Red-Grey LHB (standard)</text>
      <text x="1208" y="310" font-size="9" fill="#64748B" text-anchor="end">▾</text>
      <text x="928" y="337" font-size="9" fill="#94A3B8">Length</text>
      <rect x="1006" y="324" width="24" height="22" rx="5" class="input-box"/>
      <text x="1018" y="338" font-size="11" fill="#CBD5E1" text-anchor="middle">−</text>
      <text x="1062" y="338" font-size="9.5" font-weight="600" fill="#EFEFEA" text-anchor="middle">9 coaches</text>
      <rect x="1094" y="324" width="24" height="22" rx="5" class="input-box"/>
      <text x="1106" y="338" font-size="11" fill="#CBD5E1" text-anchor="middle">+</text>
      <text x="1218" y="338" font-size="8.5" fill="#64748B" text-anchor="end">4-16 · <tspan fill="#F59E0B">Reset</tspan></text>
      <text x="928" y="365" font-size="9" fill="#94A3B8">Difficulty</text>
      <rect x="1006" y="352" width="212" height="22" rx="5" fill="#0A0E14" stroke="#222A36"/>
      <text x="1041" y="366" font-size="8.5" fill="#94A3B8" text-anchor="middle">Trainee</text>
      <rect x="1077" y="354" width="70" height="18" rx="4" class="amber"/>
      <text x="1112" y="366" class="dark-txt" font-size="8.5" text-anchor="middle">Loco Pilot</text>
      <text x="1182" y="366" font-size="8.5" fill="#94A3B8" text-anchor="middle">Realistic</text>
      <text x="928" y="393" font-size="9" fill="#94A3B8">Atmosphere</text>
      <rect x="1006" y="380" width="212" height="22" rx="5" class="input-box"/>
      <text x="1016" y="394" font-size="9.5" fill="#CBD5E1">Morning · Monsoon Rain</text>
      <text x="1208" y="394" font-size="8.5" fill="#F59E0B" text-anchor="end">Edit</text>
    </g>
    <rect x="750" y="430" width="638" height="32" rx="8" class="panel"/>
    <text x="766" y="449" class="f-sans" font-size="9.5" fill="#94A3B8"><tspan fill="#EFEFEA" font-weight="600">Bhor Ghat</tspan>  ·  WAG-9  ·  9 LHB  ·  Loco Pilot</text>
    <rect x="1264" y="435" width="116" height="22" rx="5" class="amber"/>
    <text x="1322" y="449.5" class="f-sans dark-txt" font-size="9.5" text-anchor="middle">Select Spawn ▶</text>
  </g>

  <!-- FRAME 03: UNIFIED SETTINGS MODAL -->
  <g id="frame-03">
    <rect x="36" y="504" width="670" height="420" rx="10" fill="#0B0E14" stroke="#1E2532"/>
    <text x="50" y="523" class="f-mono" font-size="9.5" fill="#94A3B8">03  /  UNIFIED SETTINGS MODAL  ·  FLAT ROWS, HAIRLINE DIVIDERS</text>
    <line x1="36" y1="532" x2="706" y2="532" stroke="#1A212C"/>
    <rect x="37" y="533" width="668" height="390" fill="url(#bgDark)"/>
    <rect x="76" y="548" width="590" height="360" rx="12" fill="#0D1117" stroke="#252E3C"/>
    <line x1="218" y1="548" x2="218" y2="908" class="hairline"/>
    <text x="94" y="575" class="f-sans lbl-title">Settings</text>
    <text x="94" y="589" class="f-sans" font-size="8.5" fill="#64748B">Sim, controls &amp; guide</text>
    <rect x="86" y="606" width="122" height="26" rx="6" fill="#17202D"/>
    <rect x="88" y="612" width="2.5" height="14" rx="1.25" class="amber"/>
    <text x="100" y="623" class="f-sans" font-size="10" font-weight="600" fill="#EFEFEA">Graphics &amp; World</text>
    <g class="f-sans" font-size="10" fill="#94A3B8">
      <text x="100" y="652">Driving &amp; Rules</text><text x="100" y="679">Audio &amp; Voice</text>
      <text x="100" y="706">Controls</text><text x="100" y="733">Guide &amp; Credits</text>
    </g>
    <text x="94" y="888" class="f-sans" font-size="9" fill="#64748B">Reset defaults</text>
    <text x="238" y="574" class="f-sans" font-size="12" font-weight="600" fill="#EFEFEA">Graphics &amp; World</text>
    <circle cx="640" cy="570" r="11" fill="#141A24"/>
    <text x="640" y="574" class="f-sans" font-size="12" fill="#94A3B8" text-anchor="middle">×</text>
    <line x1="238" y1="590" x2="646" y2="590" class="hairline"/>
    <text x="238" y="608" class="f-mono lbl-xs">DISPLAY &amp; QUALITY</text>
    <text x="238" y="630" class="f-sans lbl-md">Quality Preset</text>
    <text x="238" y="642" class="f-sans" font-size="8.5" fill="#64748B">Render distance, shadows &amp; LODs</text>
    <rect x="526" y="622" width="120" height="22" rx="5" class="input-box"/>
    <text x="536" y="636" class="f-sans" font-size="9.5" fill="#EFEFEA">Medium</text>
    <text x="636" y="636" class="f-sans" font-size="9" fill="#64748B" text-anchor="end">▾</text>
    <line x1="238" y1="650" x2="646" y2="650" class="hairline"/>
    <text x="238" y="664" class="f-sans lbl-md">Render Scale</text>
    <text x="238" y="676" class="f-sans" font-size="8.5" fill="#64748B">Internal viewport resolution</text>
    <rect x="526" y="656" width="120" height="22" rx="5" class="input-box"/>
    <text x="536" y="670" class="f-sans" font-size="9.5" fill="#EFEFEA">100%</text>
    <text x="636" y="670" class="f-sans" font-size="9" fill="#64748B" text-anchor="end">▾</text>
    <line x1="238" y1="684" x2="646" y2="684" class="hairline"/>
    <text x="238" y="698" class="f-sans lbl-md">Field of View</text>
    <text x="238" y="710" class="f-sans" font-size="8.5" fill="#64748B">Cab &amp; exterior camera lens</text>
    <rect x="514" y="699" width="102" height="4" rx="2" fill="#1E2634"/>
    <rect x="514" y="699" width="58" height="4" rx="2" class="amber"/>
    <circle cx="572" cy="701" r="5" fill="#EFEFEA" stroke="#F59E0B" stroke-width="1.5"/>
    <text x="646" y="704" class="f-mono" font-size="9.5" fill="#E2E8F0" text-anchor="end">70°</text>
    <line x1="238" y1="718" x2="646" y2="718" class="hairline"/>
    <text x="238" y="732" class="f-sans lbl-md">Scenery &amp; Stations</text>
    <text x="238" y="744" class="f-sans" font-size="8.5" fill="#64748B">Towns, foliage, signage &amp; crowds</text>
    <rect x="526" y="724" width="120" height="22" rx="5" fill="#090C11" stroke="#222A36"/>
    <rect x="528" y="726" width="58" height="18" rx="4" class="amber"/>
    <text x="557" y="738" class="f-sans dark-txt" font-size="9" text-anchor="middle">Rich</text>
    <text x="615" y="738" class="f-sans" font-size="9" fill="#94A3B8" text-anchor="middle">Classic</text>
    <line x1="238" y1="752" x2="646" y2="752" class="hairline"/>
    <text x="238" y="774" class="f-mono lbl-xs">PERFORMANCE &amp; EFFECTS</text>
    <text x="238" y="796" class="f-sans lbl-md">Auto-lower when slow</text>
    <text x="238" y="808" class="f-sans" font-size="8.5" fill="#64748B">Steps quality down if frame rate drops</text>
    <rect x="616" y="791" width="30" height="16" rx="8" fill="#1F2735"/><circle cx="624" cy="799" r="5.5" fill="#94A3B8"/>
    <line x1="238" y1="816" x2="646" y2="816" class="hairline"/>
    <text x="238" y="830" class="f-sans lbl-md">Bloom &amp; SMAA</text>
    <text x="238" y="842" class="f-sans" font-size="8.5" fill="#64748B">Half-res bloom &amp; anti-aliasing</text>
    <rect x="616" y="825" width="30" height="16" rx="8" class="amber"/><circle cx="638" cy="833" r="5.5" fill="#EFEFEA"/>
    <line x1="238" y1="850" x2="646" y2="850" class="hairline"/>
    <text x="238" y="864" class="f-sans lbl-md">Wet Rail Reflections</text>
    <text x="238" y="876" class="f-sans" font-size="8.5" fill="#64748B">Monsoon platforms, water &amp; track sheen</text>
    <rect x="616" y="859" width="30" height="16" rx="8" class="amber"/><circle cx="638" cy="867" r="5.5" fill="#EFEFEA"/>
  </g>

  <!-- FRAME 04: PAUSE OVERLAY + PHOTO MODE DOCK -->
  <g id="frame-04">
    <rect x="734" y="504" width="670" height="420" rx="10" fill="#0B0E14" stroke="#1E2532"/>
    <text x="748" y="523" class="f-mono" font-size="9.5" fill="#94A3B8">04  /  PAUSE OVERLAY &amp; SINGLE-ROW PHOTO MODE DOCK</text>
    <line x1="734" y1="532" x2="1404" y2="532" stroke="#1A212C"/>
    <rect x="735" y="533" width="668" height="222" fill="url(#bgDark)"/>
    <text x="752" y="551" class="f-mono lbl-xs">A · PAUSE OVERLAY</text>
    <rect x="914" y="550" width="310" height="188" rx="12" fill="#0D1117" stroke="#252E3C"/>
    <text x="934" y="572" class="f-mono" font-size="8" font-weight="600" fill="#F59E0B" letter-spacing="1.4">PAUSED</text>
    <rect x="1176" y="560" width="28" height="16" rx="4" fill="#141A24" stroke="#252E3C"/>
    <text x="1190" y="571" class="f-mono" font-size="7.5" fill="#94A3B8" text-anchor="middle">ESC</text>
    <text x="934" y="592" class="f-sans lbl-title">Bhor Ghat</text>
    <text x="1014" y="592" class="f-sans" font-size="9.5" fill="#64748B">Karjat → Lonavala</text>
    <rect x="934" y="606" width="270" height="28" rx="6" class="amber"/>
    <text x="1069" y="624" class="f-sans dark-txt" font-size="10.5" text-anchor="middle">Resume</text>
    <rect x="934" y="642" width="131" height="24" rx="5" fill="#141A24" stroke="#222A36"/><text x="999" y="657.5" class="f-sans" font-size="9.5" fill="#E2E8F0" text-anchor="middle">Settings</text>
    <rect x="1073" y="642" width="131" height="24" rx="5" fill="#141A24" stroke="#222A36"/><text x="1138" y="657.5" class="f-sans" font-size="9.5" fill="#E2E8F0" text-anchor="middle">Controls</text>
    <rect x="934" y="672" width="131" height="24" rx="5" fill="#141A24" stroke="#222A36"/><text x="999" y="687.5" class="f-sans" font-size="9.5" fill="#E2E8F0" text-anchor="middle">Photo Mode (P)</text>
    <rect x="1073" y="672" width="131" height="24" rx="5" fill="#141A24" stroke="#222A36"/><text x="1138" y="687.5" class="f-sans" font-size="9.5" fill="#E2E8F0" text-anchor="middle">Restart Run</text>
    <line x1="934" y1="708" x2="1204" y2="708" class="hairline"/>
    <text x="1002" y="725" class="f-sans" font-size="9" fill="#94A3B8" text-anchor="middle">Title Screen</text>
    <text x="1069" y="725" class="f-sans" font-size="9" fill="#334155" text-anchor="middle">·</text>
    <text x="1136" y="725" class="f-sans" font-size="9" fill="#F87171" text-anchor="middle">Quit to Desktop</text>
    <line x1="734" y1="755" x2="1404" y2="755" stroke="#1E2532"/>
    <rect x="735" y="756" width="668" height="167" fill="url(#bgScene)"/>
    <text x="752" y="774" class="f-mono lbl-xs">B · PHOTO MODE FLOATING DOCK (EXISTING ICON STYLE, NO SPARKLE)</text>
    <text x="1069" y="828" class="f-mono" font-size="8" fill="#94A3B8" text-anchor="middle">Drag: Orbit  ·  Scroll: Zoom  ·  WASD: Move  ·  Q/E: Height  ·  Esc: Exit</text>
    <rect x="762" y="838" width="614" height="54" rx="12" class="panel"/>
    <text x="778" y="852" class="f-mono" font-size="7" fill="#64748B" letter-spacing="1">TIME</text>
    <rect x="778" y="858" width="26" height="24" rx="5" fill="#2A2112" stroke="#F59E0B" stroke-width="1"/><path d="M785 873 H797 M787 873 A4 4 0 0 1 795 873" fill="none" stroke="#F59E0B" stroke-width="1.3"/>
    <rect x="808" y="858" width="26" height="24" rx="5" fill="#131922"/><circle cx="821" cy="870" r="3.5" fill="none" stroke="#94A3B8" stroke-width="1.3"/>
    <rect x="838" y="858" width="26" height="24" rx="5" fill="#131922"/><path d="M845 872 H857 M848 869 L854 869" stroke="#94A3B8" stroke-width="1.3"/>
    <rect x="868" y="858" width="26" height="24" rx="5" fill="#131922"/><path d="M883 866 A4.5 4.5 0 1 0 885 874 A3.5 3.5 0 1 1 883 866 Z" fill="none" stroke="#94A3B8" stroke-width="1.2"/>
    <line x1="905" y1="848" x2="905" y2="882" class="hairline"/>
    <text x="917" y="852" class="f-mono" font-size="7" fill="#64748B" letter-spacing="1">WEATHER</text>
    <rect x="917" y="858" width="26" height="24" rx="5" fill="#131922"/><circle cx="930" cy="870" r="3" fill="none" stroke="#94A3B8" stroke-width="1.3"/>
    <rect x="947" y="858" width="26" height="24" rx="5" fill="#131922"/><path d="M954 867 H966 M956 870 H964 M954 873 H966" stroke="#94A3B8" stroke-width="1.2"/>
    <rect x="977" y="858" width="26" height="24" rx="5" fill="#2A2112" stroke="#F59E0B" stroke-width="1"/><path d="M986 869 H994 M987 872 L986 875 M990 872 L989 875 M993 872 L992 875" stroke="#F59E0B" stroke-width="1.2"/>
    <rect x="1007" y="858" width="26" height="24" rx="5" fill="#131922"/><path d="M1016 870 A4 4 0 0 1 1024 870 M1024 870 A4 4 0 0 1 1016 870" fill="none" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="6 2"/>
    <line x1="1044" y1="848" x2="1044" y2="882" class="hairline"/>
    <text x="1056" y="852" class="f-mono" font-size="7" fill="#64748B" letter-spacing="1">LENS</text>
    <text x="1142" y="852" class="f-mono" font-size="8" fill="#EFEFEA" text-anchor="end">70°</text>
    <rect x="1056" y="868" width="86" height="4" rx="2" fill="#1E2634"/><rect x="1056" y="868" width="50" height="4" rx="2" class="amber"/>
    <circle cx="1106" cy="870" r="4.5" fill="#EFEFEA" stroke="#F59E0B" stroke-width="1.4"/>
    <line x1="1154" y1="848" x2="1154" y2="882" class="hairline"/>
    <rect x="1166" y="852" width="74" height="26" rx="6" class="amber"/><text x="1203" y="869" class="f-sans dark-txt" font-size="9.5" text-anchor="middle">Capture</text>
    <rect x="1248" y="852" width="54" height="26" rx="6" fill="#141A24" stroke="#222A36"/><text x="1275" y="869" class="f-sans" font-size="9" fill="#CBD5E1" text-anchor="middle">Hide</text>
    <rect x="1310" y="852" width="54" height="26" rx="6" fill="#141A24" stroke="#222A36"/><text x="1337" y="869" class="f-sans" font-size="9" fill="#CBD5E1" text-anchor="middle">Exit</text>
  </g>

  <!-- FRAME 05: BHARAT NETWORK PLANNER -->
  <g id="frame-05">
    <rect x="36" y="952" width="1368" height="436" rx="10" fill="#0B0E14" stroke="#1E2532"/>
    <text x="50" y="971" class="f-mono" font-size="9.5" fill="#94A3B8">05  /  BHARAT NETWORK  ·  COMPACT RIGHT RAIL WITH VIA ROUTING &amp; INLINE TRAIN PICKER</text>
    <line x1="36" y1="980" x2="1404" y2="980" stroke="#1A212C"/>
    <rect x="37" y="981" width="1366" height="406" fill="url(#bgDark)"/>
    <rect x="80" y="996" width="1280" height="376" rx="12" fill="#0D1117" stroke="#252E3C"/>
    <text x="100" y="1021" class="f-sans lbl-title">Bharat Network</text>
    <text x="218" y="1021" class="f-sans" font-size="9.5" fill="#64748B">Multi-leg &amp; via-station route planner</text>
    <text x="876" y="1021" class="f-sans" font-size="10.5" font-weight="600" fill="#EFEFEA">Route Planner</text>
    <rect x="876" y="1034" width="76" height="2" rx="1" class="amber"/>
    <text x="976" y="1021" class="f-sans" font-size="10.5" fill="#64748B">Saved Routes</text>
    <rect x="1052" y="1010" width="18" height="14" rx="7" fill="#161D29"/>
    <text x="1061" y="1020" class="f-mono" font-size="8" fill="#94A3B8" text-anchor="middle">0</text>
    <circle cx="1334" cy="1016" r="11" fill="#141A24"/>
    <text x="1334" y="1020" class="f-sans" font-size="12" fill="#94A3B8" text-anchor="middle">×</text>
    <line x1="80" y1="1036" x2="1360" y2="1036" class="hairline"/>
    <line x1="860" y1="1036" x2="860" y2="1372" class="hairline"/>

    <g clip-path="url(#mapClip)">
      <rect x="81" y="1037" width="778" height="334" fill="#080B10"/>
      <g stroke="#131924" stroke-width="1">
        <line x1="180" y1="1037" x2="180" y2="1371"/><line x1="280" y1="1037" x2="280" y2="1371"/>
        <line x1="380" y1="1037" x2="380" y2="1371"/><line x1="480" y1="1037" x2="480" y2="1371"/>
        <line x1="580" y1="1037" x2="580" y2="1371"/><line x1="680" y1="1037" x2="680" y2="1371"/>
        <line x1="780" y1="1037" x2="780" y2="1371"/><line x1="81" y1="1105" x2="859" y2="1105"/>
        <line x1="81" y1="1175" x2="859" y2="1175"/><line x1="81" y1="1245" x2="859" y2="1245"/><line x1="81" y1="1315" x2="859" y2="1315"/>
      </g>
      <text x="308" y="1282" class="f-mono" font-size="7.5" fill="#1F2A3A" letter-spacing="1.6">ARABIAN SEA</text>
      <text x="540" y="1282" class="f-mono" font-size="7.5" fill="#1F2A3A" letter-spacing="1.6">BAY OF BENGAL</text>
      <path d="M430 1072 L456 1078 L472 1096 L464 1114 L490 1134 L530 1152 L564 1152 L584 1138 L616 1134 L626 1150 L608 1170 L594 1190 L580 1176 L568 1172 L554 1196 L532 1222 L500 1252 L476 1294 L462 1326 L444 1344 L430 1320 L418 1284 L404 1246 L396 1216 L388 1198 L364 1200 L352 1186 L372 1174 L366 1160 L392 1142 L414 1120 L414 1094 Z" fill="#101722" stroke="#223044" stroke-width="1.2"/>
      <g fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.62">
        <polyline points="438,1140 468,1158 504,1172 546,1194" stroke="#22C55E"/>
        <polyline points="546,1194 526,1218 484,1260 472,1292" stroke="#38BDF8"/>
        <polyline points="438,1140 422,1168 408,1194 401,1224" stroke="#EF4444"/>
        <polyline points="401,1224 460,1222 508,1208 546,1194" stroke="#14B8A6"/>
        <polyline points="401,1224 424,1258 446,1292 472,1292" stroke="#A855F7"/>
      </g>
      <polyline points="438,1140 450,1158 454,1176 444,1196 446,1210 460,1226 484,1260 472,1292" fill="none" stroke="#F59E0B" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity="0.22"/>
      <polyline points="438,1140 450,1158 454,1176 444,1196 446,1210 460,1226 484,1260 472,1292" fill="none" stroke="#F59E0B" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <g fill="#0D1117" stroke="#F59E0B" stroke-width="1.3">
        <circle cx="450" cy="1158" r="2.6"/><circle cx="454" cy="1176" r="2.6"/><circle cx="446" cy="1210" r="2.6"/><circle cx="460" cy="1226" r="2.6"/><circle cx="484" cy="1260" r="2.6"/>
      </g>
      <circle cx="438" cy="1140" r="3.5" fill="#22C55E" stroke="#080B10" stroke-width="1.2"/>
      <circle cx="444" cy="1196" r="3.5" fill="#38BDF8" stroke="#080B10" stroke-width="1.2"/>
      <circle cx="472" cy="1292" r="3.5" fill="#F59E0B" stroke="#080B10" stroke-width="1.2"/>
      <g class="f-sans" font-size="8.5">
        <rect x="447" y="1131" width="54" height="15" rx="3" fill="#0B0F15" fill-opacity="0.88" stroke="#22C55E" stroke-width="0.7"/>
        <text x="474" y="1141.5" fill="#EFEFEA" font-weight="600" text-anchor="middle">New Delhi</text>
        <rect x="372" y="1188" width="64" height="15" rx="3" fill="#0B0F15" fill-opacity="0.92" stroke="#38BDF8" stroke-width="0.8"/>
        <text x="404" y="1198.5" fill="#38BDF8" font-weight="600" text-anchor="middle">VIA · Bhopal</text>
        <rect x="481" y="1285" width="76" height="15" rx="3" fill="#0B0F15" fill-opacity="0.88" stroke="#F59E0B" stroke-width="0.7"/>
        <text x="519" y="1295.5" fill="#EFEFEA" font-weight="600" text-anchor="middle">Chennai Central</text>
      </g>
    </g>

    <rect x="96" y="1050" width="224" height="26" rx="7" class="panel"/>
    <text x="124" y="1066.5" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="middle">From</text>
    <rect x="150" y="1053" width="54" height="20" rx="5" fill="#102535" stroke="#38BDF8" stroke-width="0.8"/>
    <text x="177" y="1066.5" class="f-sans" font-size="8.5" font-weight="600" fill="#38BDF8" text-anchor="middle">+ Via</text>
    <text x="232" y="1066.5" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="middle">To</text>
    <text x="288" y="1066.5" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="middle">Chain</text>

    <rect x="668" y="1050" width="176" height="26" rx="7" class="panel"/>
    <text x="692" y="1066.5" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="middle">India</text>
    <rect x="714" y="1053" width="44" height="20" rx="5" fill="#1C2533"/>
    <text x="736" y="1066.5" class="f-sans" font-size="8.5" font-weight="600" fill="#EFEFEA" text-anchor="middle">Core</text>
    <text x="778" y="1066.5" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="middle">Fit</text>
    <text x="818" y="1066.5" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="middle">Grid</text>

    <rect x="816" y="1262" width="28" height="94" rx="7" class="panel"/>
    <text x="830" y="1280" class="f-sans" font-size="11" fill="#CBD5E1" text-anchor="middle">+</text>
    <line x1="821" y1="1287" x2="839" y2="1287" class="hairline"/>
    <text x="830" y="1302" class="f-mono" font-size="7.5" fill="#94A3B8" text-anchor="middle">1.0x</text>
    <line x1="821" y1="1309" x2="839" y2="1309" class="hairline"/>
    <text x="830" y="1326" class="f-sans" font-size="11" fill="#CBD5E1" text-anchor="middle">−</text>
    <line x1="821" y1="1333" x2="839" y2="1333" class="hairline"/>
    <text x="830" y="1348" class="f-sans" font-size="9.5" fill="#94A3B8" text-anchor="middle">↺</text>

    <rect x="96" y="1332" width="548" height="24" rx="7" class="panel"/>
    <rect x="100" y="1335" width="46" height="18" rx="4" fill="#1C2533"/>
    <text x="123" y="1347" class="f-sans" font-size="8" font-weight="600" fill="#EFEFEA" text-anchor="middle">All (7)</text>
    <circle cx="160" cy="1344" r="2.8" fill="#F59E0B"/><text x="167" y="1347" class="f-sans" font-size="8" fill="#CBD5E1">Grand Trunk</text>
    <circle cx="232" cy="1344" r="2.8" fill="#22C55E"/><text x="239" y="1347" class="f-sans" font-size="8" fill="#94A3B8">Delhi-Howrah</text>
    <circle cx="312" cy="1344" r="2.8" fill="#38BDF8"/><text x="319" y="1347" class="f-sans" font-size="8" fill="#94A3B8">East Coast</text>
    <circle cx="378" cy="1344" r="2.8" fill="#EF4444"/><text x="385" y="1347" class="f-sans" font-size="8" fill="#94A3B8">Delhi-Mumbai</text>
    <circle cx="458" cy="1344" r="2.8" fill="#A855F7"/><text x="465" y="1347" class="f-sans" font-size="8" fill="#94A3B8">Mumbai-MAS</text>
    <circle cx="536" cy="1344" r="2.8" fill="#14B8A6"/><text x="543" y="1347" class="f-sans" font-size="8" fill="#94A3B8">Mumbai-HWH</text>

    <!-- RIGHT COMPACT PLANNER -->
    <g class="f-sans">
      <line x1="881" y1="1060" x2="881" y2="1104" stroke="#263142" stroke-width="1.2" stroke-dasharray="2 2"/>
      <circle cx="881" cy="1057" r="3" fill="#22C55E"/>
      <text x="890" y="1060" class="f-mono" font-size="7.5" fill="#64748B">FROM</text>
      <rect x="924" y="1046" width="384" height="22" rx="5" class="input-box"/>
      <text x="934" y="1060.5" font-size="9.5" font-weight="500" fill="#EFEFEA">New Delhi</text>
      <text x="1286" y="1060.5" class="f-mono" font-size="8.5" fill="#94A3B8" text-anchor="end">NDLS</text>
      <text x="1300" y="1060.5" font-size="8.5" fill="#64748B" text-anchor="end">▾</text>

      <circle cx="881" cy="1082" r="2.8" fill="#0D1117" stroke="#38BDF8" stroke-width="1.5"/>
      <text x="890" y="1085" class="f-mono" font-size="7.5" fill="#38BDF8">VIA</text>
      <rect x="924" y="1072" width="154" height="20" rx="5" fill="#0E2030" stroke="#22577A" stroke-width="0.9"/>
      <text x="933" y="1085" font-size="8.5" font-weight="600" fill="#E0F2FE">Bhopal Jn</text>
      <text x="1056" y="1085" class="f-mono" font-size="7.5" fill="#38BDF8" text-anchor="end">BPL</text>
      <text x="1070" y="1085" font-size="9.5" fill="#94A3B8" text-anchor="end">×</text>
      <rect x="1084" y="1072" width="58" height="20" rx="5" fill="#121821" stroke="#252E3C" stroke-dasharray="3 2"/>
      <text x="1113" y="1085" font-size="8" font-weight="500" fill="#94A3B8" text-anchor="middle">+ Add via</text>
      <rect x="1148" y="1072" width="66" height="20" rx="5" fill="#121821" stroke="#252E3C"/>
      <text x="1181" y="1085" font-size="8" fill="#94A3B8" text-anchor="middle">Chain legs</text>

      <circle cx="881" cy="1107" r="3" fill="#F59E0B"/>
      <text x="890" y="1110" class="f-mono" font-size="7.5" fill="#64748B">TO</text>
      <rect x="924" y="1096" width="384" height="22" rx="5" class="input-box"/>
      <text x="934" y="1110.5" font-size="9.5" font-weight="500" fill="#EFEFEA">Chennai Central</text>
      <text x="1286" y="1110.5" class="f-mono" font-size="8.5" fill="#F59E0B" text-anchor="end">MAS</text>
      <text x="1300" y="1110.5" font-size="8.5" fill="#64748B" text-anchor="end">▾</text>

      <rect x="1314" y="1069" width="28" height="26" rx="6" fill="#141A24" stroke="#252E3C"/>
      <text x="1328" y="1086" font-size="11" fill="#94A3B8" text-anchor="middle">⇅</text>
    </g>

    <line x1="876" y1="1126" x2="1342" y2="1126" class="hairline"/>

    <g class="f-sans">
      <text x="876" y="1141" class="f-mono lbl-xs">TRAIN &amp; CONSIST</text>
      <text x="1342" y="1141" class="f-mono" font-size="8" fill="#64748B" text-anchor="end">130 km/h · Electric AC</text>
      <rect x="876" y="1148" width="174" height="24" rx="5" class="input-box"/>
      <text x="886" y="1163.5" font-size="9" font-weight="500" fill="#EFEFEA">WAP-7 · Passenger</text>
      <text x="1042" y="1163.5" font-size="8.5" fill="#64748B" text-anchor="end">▾</text>
      <rect x="1056" y="1148" width="176" height="24" rx="5" class="input-box"/>
      <text x="1066" y="1163.5" font-size="9" fill="#E2E8F0">LHB Rajdhani</text>
      <text x="1224" y="1163.5" font-size="8.5" fill="#64748B" text-anchor="end">▾</text>
      <rect x="1238" y="1148" width="104" height="24" rx="5" class="input-box"/>
      <text x="1250" y="1164" font-size="11" fill="#94A3B8" text-anchor="middle">−</text>
      <line x1="1262" y1="1152" x2="1262" y2="1168" class="hairline"/>
      <text x="1290" y="1163.5" class="f-mono" font-size="8.5" font-weight="600" fill="#EFEFEA" text-anchor="middle">12 cars</text>
      <line x1="1318" y1="1152" x2="1318" y2="1168" class="hairline"/>
      <text x="1330" y="1164" font-size="11" fill="#94A3B8" text-anchor="middle">+</text>
    </g>

    <line x1="876" y1="1182" x2="1342" y2="1182" class="hairline"/>

    <g class="f-sans">
      <text x="876" y="1203" font-size="10.5" font-weight="700" fill="#EFEFEA">2,181 km</text>
      <text x="934" y="1203" font-size="9" fill="#475569">·</text>
      <text x="944" y="1203" font-size="10" font-weight="600" fill="#CBD5E1">10 legs</text>
      <text x="990" y="1203" font-size="9" fill="#475569">·</text>
      <text x="1000" y="1203" font-size="10" font-weight="600" fill="#CBD5E1">~3h 30m</text>
      <text x="1056" y="1203" font-size="9" fill="#475569">·</text>
      <text x="1066" y="1203" class="f-mono" font-size="8.5" fill="#64748B">0/10 driven</text>
      <rect x="1282" y="1189" width="60" height="20" rx="5" fill="#141A24" stroke="#252E3C"/>
      <text x="1312" y="1202" font-size="8.5" fill="#CBD5E1" text-anchor="middle">Save</text>
    </g>

    <line x1="876" y1="1218" x2="1342" y2="1218" class="hairline"/>

    <text x="876" y="1234" class="f-mono lbl-xs">ITINERARY  ·  10 LEGS</text>
    <text x="1304" y="1234" class="f-sans" font-size="8.5" fill="#94A3B8" text-anchor="end">Highlights only (4)</text>
    <rect x="1312" y="1225" width="30" height="13" rx="6.5" fill="#1F2735"/>
    <circle cx="1318.5" cy="1231.5" r="4.2" fill="#94A3B8"/>

    <line x1="882" y1="1251" x2="882" y2="1311" stroke="#232D3D" stroke-width="1.2"/>
    <rect x="1347" y="1246" width="3" height="72" rx="1.5" fill="#141A24"/>
    <rect x="1347" y="1246" width="3" height="26" rx="1.5" fill="#334155"/>

    <g class="f-sans">
      <circle cx="882" cy="1251" r="3.2" fill="#0D1117" stroke="#22C55E" stroke-width="1.7"/>
      <text x="895" y="1254" font-size="9.5" font-weight="600" fill="#EFEFEA">New Delhi → Agra Cantt</text>
      <text x="1340" y="1254" class="f-mono" font-size="8.5" fill="#94A3B8" text-anchor="end">195 km · 18m</text>

      <circle cx="882" cy="1271" r="2.8" fill="#0D1117" stroke="#475569" stroke-width="1.4"/>
      <text x="895" y="1274" font-size="9.5" fill="#CBD5E1">Agra Cantt → Jhansi</text>
      <text x="1340" y="1274" class="f-mono" font-size="8.5" fill="#64748B" text-anchor="end">215 km · 21m</text>

      <circle cx="882" cy="1291" r="3.2" fill="#0D1117" stroke="#38BDF8" stroke-width="1.7"/>
      <text x="895" y="1294" font-size="9.5" font-weight="500" fill="#E0F2FE">Jhansi → Bhopal Jn</text>
      <rect x="990" y="1284.5" width="24" height="12" rx="3" fill="#0E2030" stroke="#22577A" stroke-width="0.7"/>
      <text x="1002" y="1293" class="f-mono" font-size="7" font-weight="600" fill="#38BDF8" text-anchor="middle">VIA</text>
      <text x="1340" y="1294" class="f-mono" font-size="8.5" fill="#94A3B8" text-anchor="end">291 km · 26m</text>

      <circle cx="882" cy="1311" r="2.8" fill="#0D1117" stroke="#475569" stroke-width="1.4"/>
      <text x="895" y="1314" font-size="9.5" fill="#CBD5E1">Bhopal Jn → Itarsi Jn</text>
      <text x="1340" y="1314" class="f-mono" font-size="8.5" fill="#64748B" text-anchor="end">92 km · 14m</text>
    </g>

    <line x1="876" y1="1330" x2="1342" y2="1330" class="hairline"/>
    <text x="876" y="1354" class="f-sans" font-size="9" fill="#64748B">Clear route</text>
    <rect x="1208" y="1339" width="134" height="24" rx="6" class="amber"/>
    <text x="1275" y="1354.5" class="f-sans dark-txt" font-size="9.5" text-anchor="middle">Start Leg 1  ▶</text>
  </g>
</svg>