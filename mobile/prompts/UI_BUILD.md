# Agent prompt: mobile UI implementation

Use this prompt when building UI screens and controls for the mobile app.

---

## Context

The mobile app uses **Unity UI Toolkit** (UXML + USS + C#) for all UI. Designed
**touch-first** for Indian phones (5.5-6.7", budget devices with notches).
See `docs/UI_DESIGN_SYSTEM.md` and `docs/TOUCH_CONTROLS.md`.

## Rules

1. **UI Toolkit only.** No legacy UGUI/Canvas.
2. **Touch-first.** Every target >= 48dp. Primary actions in bottom 40%.
3. **Dark theme default.** Design tokens from `UI_DESIGN_SYSTEM.md`.
4. **Safe areas.** Use `Screen.safeArea` for notch devices.
5. **No layout changes during gameplay.** HUD updates values only (text, fill,
   colour). No adding/removing elements per frame.
6. **Hindi from day one.** Every string through `Loc.Get("key")`.
7. **60 FPS UI.** Animations via USS transitions, not per-frame C#.
8. **One-handed.** Driving works with right thumb. Left-hand mode mirrors.

## HUD update pattern (10 Hz, like web's publish())

```csharp
public class DrivingHUDController : MonoBehaviour
{
    private Label _speedLabel;
    private VisualElement _signalLight;
    private VisualElement _teFill;
    private float _timer;

    void Update()
    {
        _timer += Time.deltaTime;
        if (_timer < 0.1f) return;
        _timer = 0f;

        var g = GameState.Instance;
        _speedLabel.text = Mathf.RoundToInt(g.speed * 3.6f).ToString();
        _signalLight.style.backgroundColor = SignalColor(g.nextSignalAspect);
        _teFill.style.height = Length.Percent(g.teNotch / 32f * 100f);
    }
}
```

## Touch slider pattern

```csharp
public class ThrottleSlider : VisualElement
{
    public ThrottleSlider(int notches)
    {
        RegisterCallback<PointerDownEvent>(OnDown);
        RegisterCallback<PointerMoveEvent>(OnMove);
        RegisterCallback<PointerUpEvent>(OnUp);
    }

    private void OnMove(PointerMoveEvent evt)
    {
        var local = this.WorldToLocal(evt.position);
        var raw = 1f - (local.y / resolvedStyle.height);
        var notch = Mathf.RoundToInt(Mathf.Clamp01(raw) * _notches);
        UpdateVisuals(notch);
        HapticManager.Tick();
        GameState.Instance.teNotch = notch;
    }
}
```

## Screen navigation

```csharp
public class ScreenManager : MonoBehaviour
{
    public void Push(string screen);    // slide in from right
    public void Pop();                   // slide out to right
    public void Replace(string screen); // crossfade
    public void EnterDriving();          // landscape, no stack
    public void ExitDriving();           // back to portrait stack
}
```

## Screens to build

1. **HomeScreen** — logo, schematic map, From/To, Plan Trip, Quick Play, bottom bar
2. **TripPlanner** — leg list, highlights/drive all/ride, loco/rake/difficulty pickers
3. **QuickPlay** — corridor grid, tap to drive
4. **DrivingHUD** — landscape, sliders, horn, gauges, signals, minimap
5. **LegInterlude** — score, map animation, next leg / skip / save
6. **CameraPicker** — overlay grid, three columns (Train/Cinematic/Drone)
7. **Settings** — scrollable list, toggle/picker rows
8. **DriverSchool** — lesson list, step-by-step instructions
9. **Records** — driving log, best scores per corridor
10. **RunCard** — post-leg score breakdown with share button
