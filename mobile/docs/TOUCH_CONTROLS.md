# Touch controls design

## 1. Driving layout (landscape)

```
+------------------------------------------------------------------+
|  [SIG] [SPEED 120 km/h] [ROUTE: NDLS->AGC 1/10]  [14:32] [CAM]  |
|                                                                  |
|  [map]                                                           |
|  [hint]                                                          |
|                                                                  |
|                        3D VIEWPORT                               |
|                     (swipe to look)                              |
|                     (pinch to zoom)                              |
|                                                                  |
|  [BP 5.0]                                            [TE]  [A9]  |
|  [next sig]          [  HORN  ]                      [==]  [==]  |
|                                                      [==]  [==]  |
|  [REV]  [VCD]        [  HORN  ]           [EMG]      [==]  [==]  |
+------------------------------------------------------------------+
     LEFT THUMB              CENTRE                  RIGHT THUMB
```

## 2. Control zones

### Right thumb (primary driving)

| Control | Type | Size | Position |
| :-- | :-- | :-- | :-- |
| TE slider | Vertical drag | 72x240dp | Bottom-right, 16dp from edge |
| A9 slider | Vertical drag | 72x240dp | Left of TE, 8dp gap |
| EMG button | Tap (confirm) | 56x56dp | Below A9, or double-tap A9 |

**TE slider details:**
- 0 (bottom) = off, top = max (32 notches on WAP-7)
- Notch snap with haptic tick
- Current notch number shows beside thumb while dragging
- Colour: accent-primary fill from bottom

**A9 slider details:**
- Top = release, bottom = full service, below = emergency
- 7 positions: Release, Running, 1, 2, 3, Full Service, Emergency
- Position name shows beside thumb while dragging
- Colour: accent-warning fill from top

### Left thumb (info + secondary)

| Control | Type | Size | Position |
| :-- | :-- | :-- | :-- |
| Reverser | 3-state toggle | 56x56dp | Bottom-left |
| VCD ack | Tap | 56x56dp | Next to reverser |
| Mini map | Display + tap | 120x80dp | Left edge, above reverser |
| Next signal | Display | 80x48dp | Below map |
| BP gauge | Display | 80x24dp | Below signal |

### Centre (occasional actions)

| Control | Type | Size | Position |
| :-- | :-- | :-- | :-- |
| Horn | Hold | 120x64dp | Bottom-centre |
| Viewport | Drag/pinch | Full area | Swipe = look, pinch = zoom |

### Top bar (display only)

| Element | Position | Content |
| :-- | :-- | :-- |
| Signal aspect | Top-left | Coloured circle + speed |
| Speed | Top-centre | Large number + limit |
| Route progress | Top-centre-right | Leg/total, corridor name |
| Clock | Top-right | Game time |
| Camera icon | Top-far-right | Tap to open picker |

## 3. Trainee mode (simplified)

```
+------------------------------------------------------------------+
|  [SPEED 120 km/h]                              [14:32] [CAM]     |
|                                                                  |
|                        3D VIEWPORT                               |
|                                                                  |
|                                                                  |
|  [hint: "slow down                                               |
|   for the station"]     [  HORN  ]                 [POWER/BRAKE] |
|                                                    [    ====    ]|
|                                                    [    ====    ]|
|                                                    [    ====    ]|
+------------------------------------------------------------------+
```

- Single combined slider: top half = power, bottom half = brake
- Larger hints and speed display
- No reverser, VCD, BP visible
- Auto-horn at crossings
- No signal info (Kavach handles it)

## 4. Gesture reference

| Gesture | Zone | Action |
| :-- | :-- | :-- |
| Drag up/down | TE slider | Adjust throttle |
| Drag up/down | A9 slider | Adjust brake |
| Double-tap | A9 slider | Emergency brake |
| Hold | Horn button | Sound horn |
| Tap | VCD button | Acknowledge vigilance |
| Tap | Reverser | Cycle F -> N -> R |
| Tap | Camera icon | Open camera picker |
| Swipe L/R | Viewport | Quick camera cycle |
| Drag | Viewport | Look around |
| Pinch | Viewport | Zoom (orbit/external) |
| Two-finger drag | Viewport | Pan (orbit/external) |
| Swipe down | Top bar | Expand detailed HUD |
| Tap | Mini map | Expand route map overlay |
| Long-press | Speed display | Toggle km/h vs mph |

## 5. Gamepad mapping

| Button | Action |
| :-- | :-- |
| Right stick Y | TE |
| Left stick Y | A9 brake |
| RT / R2 | Increase TE |
| LT / L2 | Increase brake |
| A / Cross | Horn |
| B / Circle | VCD acknowledge |
| X / Square | Reverser |
| Y / Triangle | Camera cycle |
| D-pad up/down | TE notch up/down |
| D-pad left/right | A9 position |
| Start | Pause |
| Select | Toggle HUD |
| RB / R1 | Emergency brake |
| Right stick click | Reset camera look |

## 6. Handedness

All layouts mirror for left-handed mode:
- TE/A9 move to bottom-left
- Map/signal/reverser move to bottom-right
- Horn stays centre
- Setting: `Controls > Hand > Right (default) | Left`
