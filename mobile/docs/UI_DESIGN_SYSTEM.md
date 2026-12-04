# Mobile UI design system

**Status:** design spec (2026-12-04). Reference for all UI work in the mobile app.

---

## 1. Design tokens

### 1.1 Colours (dark theme — default)

| Token | Hex | Usage |
| :-- | :-- | :-- |
| `--bg-primary` | `#0A0E14` | App background |
| `--bg-surface` | `#141922` | Cards, panels |
| `--bg-elevated` | `#1C2333` | Modals, pickers |
| `--bg-glass` | `#1C233380` | HUD overlays (50% alpha) |
| `--accent-primary` | `#FF6B2C` | Indian Railways orange — CTAs, active states |
| `--accent-secondary` | `#2196F3` | Links, info states |
| `--accent-success` | `#4CAF50` | On-time, good score |
| `--accent-warning` | `#FFC107` | Caution, overspeed |
| `--accent-danger` | `#F44336` | SPAD, emergency, errors |
| `--text-primary` | `#FFFFFF` | Headings, primary text |
| `--text-secondary` | `#94A3B8` | Labels, secondary info |
| `--text-muted` | `#64748B` | Hints, disabled |
| `--signal-green` | `#00E676` | Signal green aspect |
| `--signal-yellow` | `#FFEB3B` | Signal yellow aspect |
| `--signal-red` | `#FF1744` | Signal red aspect |
| `--network-line` | `#FF6B2C40` | Network map rail lines (dim) |
| `--network-active` | `#FF6B2C` | Network map active corridor |

### 1.2 Colours (light theme)

| Token | Hex |
| :-- | :-- |
| `--bg-primary` | `#F5F5F5` |
| `--bg-surface` | `#FFFFFF` |
| `--bg-elevated` | `#FFFFFF` |
| `--bg-glass` | `#FFFFFF80` |
| `--text-primary` | `#1A1A1A` |
| `--text-secondary` | `#64748B` |

### 1.3 Typography

| Token | Font | Size | Weight | Usage |
| :-- | :-- | :-: | :-: | :-- |
| `--h1` | Noto Sans | 28sp | 700 | Screen titles |
| `--h2` | Noto Sans | 22sp | 600 | Section headers |
| `--h3` | Noto Sans | 18sp | 600 | Card titles |
| `--body` | Noto Sans | 16sp | 400 | Body text |
| `--body-small` | Noto Sans | 14sp | 400 | Secondary text |
| `--caption` | Noto Sans | 12sp | 400 | Captions, labels |
| `--speed` | Noto Sans Mono | 48sp | 700 | Speed display on HUD |
| `--gauge` | Noto Sans Mono | 20sp | 600 | BP, TE values |
| `--station-board` | Noto Sans | 14sp | 700 | Station name boards |

Hindi: Noto Sans Devanagari. Regional scripts: Noto Sans Bengali/Tamil/Telugu/
Odia/Kannada/Gujarati (all OFL, credited).

### 1.4 Spacing and sizing

| Token | Value | Usage |
| :-- | :-: | :-- |
| `--space-xs` | 4dp | Tight padding |
| `--space-sm` | 8dp | Inner padding |
| `--space-md` | 16dp | Card padding, gaps |
| `--space-lg` | 24dp | Section spacing |
| `--space-xl` | 32dp | Screen margins |
| `--radius-sm` | 8dp | Small elements |
| `--radius-md` | 12dp | Cards |
| `--radius-lg` | 16dp | Modals |
| `--radius-full` | 999dp | Pills, circular |
| `--touch-min` | 48dp | Minimum touch target |
| `--touch-rec` | 56dp | Recommended touch target |
| `--slider-width` | 72dp | TE/A9 slider track width |
| `--slider-height` | 240dp | TE/A9 slider track height |

### 1.5 Elevation / shadows

| Level | Shadow | Usage |
| :-- | :-- | :-- |
| 0 | None | Flat surfaces |
| 1 | `0 1dp 3dp #00000040` | Cards |
| 2 | `0 4dp 8dp #00000060` | Elevated panels |
| 3 | `0 8dp 16dp #00000080` | Modals, bottom sheets |

---

## 2. Components

### 2.1 Driving sliders (TE and A9)

```
  TE                  A9
 [MAX]              [REL]
  |  |               |  |
  |  |  <-- drag      |  |
  |  |               |  |
  |##|               |  |
  |##|               |##|
  |##| <-- filled     |##|
  |##|               |##|
 [OFF]              [FUL]

Width: 72dp
Height: 240dp (bottom-right, 16dp from edge)
Fill: accent-primary (TE), accent-warning (A9)
Thumb: 48dp circle, white
```

- Vertical drag. Snap to notch positions (TE has 32 notches on WAP-7).
- Current value label appears next to the thumb while dragging.
- In Trainee mode, a single combined slider replaces both.

### 2.2 Horn button

```
     ___________
    /           \
   |    HORN     |
   |     )))     |
    \___________/

Size: 80dp x 64dp
Position: bottom-centre
Colour: bg-surface, border accent-primary
Active: filled accent-primary
```

- Hold = horn on, release = horn off.
- Haptic bump on press.
- Two-tone option: swipe left during hold = second tone.

### 2.3 Signal indicator

```
  +--------+
  | [G] 80 |  <-- aspect colour + permitted speed
  |  2.4km |  <-- distance to next signal
  +--------+

Size: auto-width, 48dp height
Position: top-left, below safe area
```

### 2.4 Speed display

```
  +----------+
  |   120    |  <-- current speed (large, mono)
  |  km/h    |
  | lim: 130 |  <-- speed limit (smaller, red if over)
  +----------+

Position: top-centre
```

### 2.5 Network map node

```
     ____
    / 🟠 \   <-- city node (glowing if selected)
    \____/
     NDLS    <-- code label

Selected: glow + scale 1.2x
Unvisited: dim
Visited: bright + checkmark
Current: pulsing
```

### 2.6 Leg card

```
+------------------------------------------+
| [terrain icon]  NDLS -> AGC              |
|                 160 corridor             |
|                 20 km - ~15 min          |
|                 Signature: 160 km/h run  |
+------------------------------------------+

Height: 80dp
Tap: select leg
Long-press: show leg detail modal
```

### 2.7 Bottom sheet (used for settings, details, camera picker)

```
+------------------------------------------+
|  ---- (drag handle) ----                 |
|                                          |
|  Content                                 |
|                                          |
+------------------------------------------+

Swipe down to dismiss.
Max height: 70% of screen.
Background: bg-elevated.
Corner radius: radius-lg on top.
```

---

## 3. Animations and transitions

| Transition | Duration | Easing |
| :-- | :-: | :-- |
| Screen switch | 300ms | ease-in-out |
| Bottom sheet open | 250ms | ease-out |
| Bottom sheet close | 200ms | ease-in |
| Card press feedback | 100ms | ease-out (scale 0.98) |
| Camera switch | 500ms | ease-in-out (smooth blend) |
| Map node select | 200ms | spring (bounce) |
| Corridor line draw | 800ms | ease-in-out (stroke animation) |
| Leg interlude map anim | 2000ms | linear (train moves along path) |
| HUD value change | 100ms | linear (number counter) |

---

## 4. Responsive breakpoints

| Device | Width | Layout |
| :-- | :-: | :-- |
| Small phone (5.0-5.5") | <360dp | Compact: smaller sliders, condensed HUD |
| Standard phone (5.5-6.5") | 360-412dp | Default layout |
| Large phone (6.5-6.9") | 412-480dp | Wider margins, larger map |
| Tablet (7"+) | >480dp | Two-column trip planner, wider driving HUD |

---

## 5. Accessibility

| Feature | Implementation |
| :-- | :-- |
| Minimum contrast | 4.5:1 for text, 3:1 for large text |
| Colourblind signals | Shape indicator alongside colour (G=circle, Y=diamond, R=square) |
| Screen reader | All interactive elements have labels |
| Reduced motion | Disable animations, slower camera transitions |
| HUD scale | 0.8x, 1.0x, 1.2x, 1.5x |
| Subtitles | For spoken announcements |
| Haptic toggle | Full off for accessibility |
