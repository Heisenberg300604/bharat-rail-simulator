// UiKit — the small set of building blocks shared by the touch screens (settings, pause menu, run card) and the
// driving HUD: the runtime font, element helpers, a tap button that is safe inside a scroll view, a segmented
// control, full-screen layers with their own style sheets, the safe area, and the Android Back stack.
//
// Screens are built in code into whatever VisualElement hosts them (the HUD's overlay, or the title screen's root),
// so each layer brings its own style sheets (Resources/Hud/UiKit.uss + the screen's sheet) and sets the font inline
// on every label it makes (a theme selector can otherwise swap it). Text must use characters in the font's atlas
// (ASCII + HudText.Extra).

using System;
using System.Collections.Generic;
using BharatRailSim.Core;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Hud
{
    public static class UiKit
    {
        private static UnityEngine.TextCore.Text.FontAsset fontAsset;
        private static Font legacyFont;

        /// <summary>The built-in LegacyRuntime font as an SDF font asset with every character the UI can show already
        /// in its atlas (glyphs added on the fly while a panel draws can come out missing). Style sheets must use
        /// <c>-unity-text-generator: standard</c> with it (UiKit.uss / DrivingHUD.uss do).</summary>
        public static FontDefinition Font()
        {
            if (legacyFont == null) legacyFont = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (fontAsset == null && legacyFont != null)
            {
                fontAsset = UnityEngine.TextCore.Text.FontAsset.CreateFontAsset(legacyFont, 64, 6,
                    UnityEngine.TextCore.LowLevel.GlyphRenderMode.SDFAA, 1024, 1024,
                    UnityEngine.TextCore.Text.AtlasPopulationMode.Dynamic, true);
                if (fontAsset != null)
                {
                    var chars = new System.Text.StringBuilder();
                    for (char c = ' '; c <= '~'; c++) chars.Append(c);
                    chars.Append(HudText.Extra);
                    fontAsset.TryAddCharacters(chars.ToString(), out _);
                }
            }
            if (fontAsset != null) return FontDefinition.FromSDFFont(fontAsset);
            return legacyFont != null ? FontDefinition.FromFont(legacyFont) : default;
        }

        /// <summary>Self-test log line: the UI font's size and atlas.</summary>
        public static string FontInfo()
        {
            var f = fontAsset;
            if (f == null) return "none";
            var fi = f.faceInfo;
            return $"pt={fi.pointSize} line={fi.lineHeight} atlases={f.atlasTextureCount} " +
                   $"tex={(f.atlasTexture != null ? f.atlasTexture.width + "x" + f.atlasTexture.height : "null")}";
        }

        public static VisualElement El(string cls, VisualElement parent = null)
        {
            var e = new VisualElement { pickingMode = PickingMode.Ignore };
            if (cls != null) foreach (var c in cls.Split(' ')) e.AddToClassList(c);
            parent?.Add(e);
            return e;
        }

        public static Label Text(string text, string cls, VisualElement parent)
        {
            var l = new Label(HudText.Safe(text)) { pickingMode = PickingMode.Ignore };
            if (cls != null) foreach (var c in cls.Split(' ')) l.AddToClassList(c);
            l.style.unityFontDefinition = Font();
            parent?.Add(l);
            return l;
        }

        public static void SetText(Label l, string text) => l.text = HudText.Safe(text);

        /// <summary>Set the font inline on every label under root (labels made by Unity controls, e.g. scroll views).</summary>
        public static void ApplyFont(VisualElement root)
        {
            var f = Font();
            root.Query<Label>().ForEach(l => l.style.unityFontDefinition = f);
        }

        /// <summary>A full-screen layer in host with the kit's style sheet and the given screen sheets
        /// (Resources paths without extension). It blocks touches to the 3D view below (HitClass).</summary>
        public static VisualElement Layer(VisualElement host, string cls, params string[] sheets)
        {
            var layer = new VisualElement { pickingMode = PickingMode.Position };
            layer.AddToClassList("ui-layer");
            layer.AddToClassList(HudButton.HitClass);
            if (cls != null) layer.AddToClassList(cls);
            AddSheet(layer, "Hud/UiKit");
            foreach (var s in sheets) AddSheet(layer, s);
            layer.style.unityFontDefinition = Font();
            host.Add(layer);
            return layer;
        }

        private static readonly Dictionary<string, StyleSheet> sheetCache = new Dictionary<string, StyleSheet>();

        public static void AddSheet(VisualElement e, string resource)
        {
            if (!sheetCache.TryGetValue(resource, out var sheet) || sheet == null)
            {
                sheet = Resources.Load<StyleSheet>(resource);
                sheetCache[resource] = sheet;
            }
            if (sheet != null) e.styleSheets.Add(sheet);
            else Debug.LogError($"[UiKit] Resources/{resource}.uss not found");
        }

        /// <summary>A dark scrim covering the layer; tapping it calls onTap (null: it only blocks).</summary>
        public static VisualElement Scrim(VisualElement parent, string cls, Action onTap)
        {
            var scrim = El("ui-scrim", parent);
            if (cls != null) scrim.AddToClassList(cls);
            scrim.pickingMode = PickingMode.Position;
            if (onTap != null) scrim.RegisterCallback<PointerUpEvent>(e => { onTap(); e.StopPropagation(); });
            return scrim;
        }

        /// <summary>A container that follows the screen's safe area (notch / punch-hole), in panel units.</summary>
        public static VisualElement SafeArea(VisualElement parent, string cls = null)
        {
            var e = El("ui-safe", parent);
            if (cls != null) e.AddToClassList(cls);
            Rect last = default;
            Vector2 lastSize = default;
            void Fit()
            {
                var panel = e.panel;
                if (panel == null) return;
                int w, h;
                Rect sa;
                if (!HudSelfTest.ScreenOverride(out w, out h, out sa)) { w = Screen.width; h = Screen.height; sa = Screen.safeArea; }
                var size = panel.visualTree.layout.size;
                if (w <= 0 || h <= 0 || size.x <= 0f || size.y <= 0f) return;
                if (sa == last && size == lastSize) return;
                last = sa;
                lastSize = size;
                float kx = size.x / w, ky = size.y / h;
                e.style.left = sa.xMin * kx;
                e.style.right = (w - sa.xMax) * kx;
                e.style.bottom = sa.yMin * ky;
                e.style.top = (h - sa.yMax) * ky;
            }
            e.RegisterCallback<AttachToPanelEvent>(_ => Fit());
            e.RegisterCallback<GeometryChangedEvent>(_ => Fit());
            e.schedule.Execute(Fit).Every(500);
            return e;
        }

        /// <summary>Haptic tick + click for a UI choice (respects the haptics setting).</summary>
        public static void Feedback(string click = "switch")
        {
            AudioEngine.Instance?.PlayClick(click);
            HapticFeedback.Play(HapticPattern.UiTick);
        }
    }

    /// <summary>A small modal question over everything in host: title, one line of text, Cancel and OK.
    /// Back and a tap on the scrim cancel.</summary>
    public static class UiDialog
    {
        public static VisualElement Confirm(VisualElement host, string title, string text, string okLabel, bool danger,
            Action onOk, string cancelLabel = "Cancel", Action onCancel = null)
        {
            var layer = UiKit.Layer(host, "ui-dialog-layer");
            Action close = null;
            void Close(bool ok)
            {
                UiBack.Remove(close);
                layer.RemoveFromHierarchy();
                if (ok) onOk?.Invoke(); else onCancel?.Invoke();
            }
            close = () => Close(false);
            UiKit.Scrim(layer, "ui-scrim--dark", () => Close(false));
            var safe = UiKit.SafeArea(layer, "ui-dialog-safe");
            var box = UiKit.El("ui-sheet ui-dialog", safe);
            box.pickingMode = PickingMode.Position;
            UiKit.Text(title, "ui-dialog__title", box);
            if (!string.IsNullOrEmpty(text)) UiKit.Text(text, "ui-dialog__text", box);
            var row = UiKit.El("ui-dialog__buttons", box);
            var cancel = new UiButton(cancelLabel, HudIconKind.None, 0f, null);
            cancel.Clicked += () => Close(false);
            row.Add(cancel);
            var ok = new UiButton(okLabel, HudIconKind.None, 0f, danger ? "ui-btn--danger" : "ui-btn--primary");
            ok.Clicked += () => Close(true);
            row.Add(ok);
            UiBack.Push(close);
            layer.RegisterCallback<DetachFromPanelEvent>(_ => UiBack.Remove(close)); // removed with its parent
            return layer;
        }
    }

    /// <summary>A button that fires on release (a tap): safe inside a scroll view, where a drag that starts on it
    /// scrolls instead. Optional vector icon and label; "is-down" while pressed; "is-disabled" ignores taps.</summary>
    public class UiButton : VisualElement
    {
        public readonly HudIcon icon;
        public readonly Label label;
        public event Action Clicked;
        public string Click = "switch"; // AudioEngine click kind, null = silent

        public UiButton(string text, HudIconKind iconKind, float iconSize, string cls)
        {
            AddToClassList("ui-btn");
            AddToClassList(HudButton.HitClass);
            if (cls != null) foreach (var c in cls.Split(' ')) AddToClassList(c);
            pickingMode = PickingMode.Position;
            if (iconKind != HudIconKind.None)
            {
                icon = new HudIcon(iconKind, iconSize);
                Add(icon);
            }
            if (text != null) label = UiKit.Text(text, "ui-btn__label", this);
            var clickable = new Clickable(() =>
            {
                if (ClassListContains("is-disabled")) return;
                if (Click != null) UiKit.Feedback(Click);
                Clicked?.Invoke();
            });
            this.AddManipulator(clickable);
            RegisterCallback<PointerDownEvent>(_ => AddToClassList("is-down"), TrickleDown.TrickleDown);
            RegisterCallback<PointerUpEvent>(_ => RemoveFromClassList("is-down"));
            RegisterCallback<PointerLeaveEvent>(_ => RemoveFromClassList("is-down"));
            RegisterCallback<PointerCaptureOutEvent>(_ => RemoveFromClassList("is-down"));
        }

        public bool Disabled
        {
            get => ClassListContains("is-disabled");
            set => EnableInClassList("is-disabled", value);
        }

        /// <summary>Self-test: act as if tapped.</summary>
        public void SimulateClick() { if (!Disabled) Clicked?.Invoke(); }
    }

    /// <summary>One option of a segmented control or picker list.</summary>
    public struct UiOption
    {
        public string value, label, sub;
        public bool disabled;
        public UiOption(string value, string label, string sub = null, bool disabled = false)
        {
            this.value = value; this.label = label; this.sub = sub; this.disabled = disabled;
        }
    }

    /// <summary>A row of mutually exclusive segments (radio group): tap one to pick it.</summary>
    public class Segmented : VisualElement
    {
        private readonly UiOption[] options;
        private readonly UiButton[] buttons;
        public string Value { get; private set; }
        public event Action<string> Changed;

        public Segmented(UiOption[] options, string value)
        {
            this.options = options;
            AddToClassList("ui-seg");
            pickingMode = PickingMode.Ignore;
            buttons = new UiButton[options.Length];
            for (int i = 0; i < options.Length; i++)
            {
                var o = options[i];
                var b = new UiButton(o.label, HudIconKind.None, 0f, "ui-seg__btn");
                b.Disabled = o.disabled;
                b.Clicked += () => Pick(o.value, true);
                buttons[i] = b;
                Add(b);
            }
            if (options.Length > 0)
            {
                buttons[0].AddToClassList("ui-seg__btn--first");
                buttons[options.Length - 1].AddToClassList("ui-seg__btn--last");
            }
            SetValue(value);
        }

        public UiOption Selected
        {
            get
            {
                foreach (var o in options) if (o.value == Value) return o;
                return options.Length > 0 ? options[0] : default;
            }
        }

        public void SetValue(string v)
        {
            Value = v;
            for (int i = 0; i < options.Length; i++) buttons[i].EnableInClassList("is-current", options[i].value == v);
        }

        private void Pick(string v, bool notify)
        {
            if (v == Value) return;
            SetValue(v);
            if (notify) Changed?.Invoke(v);
        }

        /// <summary>Self-test: pick a value as a tap would.</summary>
        public void SimulatePick(string v) => Pick(v, true);
    }

    /// <summary>
    /// Android Back (the Escape key): closes the top sheet first. Screens push a closer when they open a sheet and
    /// remove it when it closes; with nothing open, Fallback runs (the driving HUD sets it to open the pause menu).
    /// </summary>
    public static class UiBack
    {
        private static readonly List<Action> stack = new List<Action>();
        /// <summary>What Back does when no sheet is open (null: nothing).</summary>
        public static Action Fallback;

        public static int Depth => stack.Count;

        public static void Push(Action close)
        {
            if (close == null) return;
            stack.Remove(close);
            stack.Add(close);
            Poller.Ensure();
        }

        public static void Remove(Action close)
        {
            if (close != null) stack.Remove(close);
        }

        /// <summary>Act on one Back press. True if something handled it.</summary>
        public static bool Handle()
        {
            if (stack.Count > 0)
            {
                var top = stack[stack.Count - 1];
                stack.RemoveAt(stack.Count - 1);
                top();
                return true;
            }
            if (Fallback != null) { Fallback(); return true; }
            return false;
        }

        /// <summary>Forget every open sheet (scene change).</summary>
        public static void Clear() => stack.Clear();

        /// <summary>Polls the Escape key (Android Back) once per frame; lives across scenes.</summary>
        public sealed class Poller : MonoBehaviour
        {
            private static Poller instance;

            public static void Ensure()
            {
                if (instance != null) return;
                var go = new GameObject("UiBack");
                DontDestroyOnLoad(go);
                instance = go.AddComponent<Poller>();
            }

            private void Awake()
            {
                UnityEngine.SceneManagement.SceneManager.sceneLoaded += (s, m) => { if (m == UnityEngine.SceneManagement.LoadSceneMode.Single) Clear(); };
            }

            private void Update()
            {
                if (Input.GetKeyDown(KeyCode.Escape)) Handle();
            }
        }
    }
}
