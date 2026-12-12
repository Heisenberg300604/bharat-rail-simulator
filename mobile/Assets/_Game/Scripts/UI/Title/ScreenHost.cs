// ScreenHost — the out-of-drive screens of the app on one UI Toolkit panel that lives as long as the GameManager
// (DontDestroyOnLoad): the title (TitleScreen: map + From/To), the trip planner, quick play, the leg interlude,
// the loading card, and the sheets over them (station list, "which station?", records, driver school, settings, about/credits).
// It follows GameState.screen: Title -> home, LegInterlude -> interlude, Loading -> loading card (until the new
// leg's run exists), Driving / Paused / JourneyComplete -> hidden (the HUD and the run card draw those).
//
// Panel: scaled like the HUD (432 units tall ~ dp), sorting order 30 (over the HUD), the shared UiKit style
// sheet plus Resources/Title/Title.uss, the UiKit runtime font, a safe-area container (notch / punch-hole).

using System;
using System.Collections.Generic;
using BharatRailSim.Core;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Title
{
    public class ScreenHost : MonoBehaviour
    {
        public const float ReferenceHeight = 432f;

        public static ScreenHost Instance { get; private set; }

        public GameManager Gm { get; private set; }
        internal PanelSettings panelSettings;
        internal UIDocument document;
        private VisualElement layer, safe, views;
        /// <summary>Sheets and pop-ups go here (over the current screen, inside the safe area).</summary>
        public VisualElement Overlay { get; private set; }

        private enum View { None, Splash, Loading, Home, Planner, QuickPlay, Interlude }
        private View current = View.None;
        private VisualElement currentRoot;
        internal TitleScreen home;
        internal TripPlannerView planner;
        internal QuickPlayView quickPlay;
        internal LegInterlude interlude;
        private LoadingView loading;
        private GameScreen lastScreen = (GameScreen)(-1);
        private Rect lastSafe;
        private Vector2Int lastSize;

        public static void Create(GameManager gm)
        {
            if (Instance != null) return;
            var go = new GameObject("Screens");
            go.transform.SetParent(gm.transform, false);
            var host = go.AddComponent<ScreenHost>();
            host.Gm = gm;
            Instance = host;
        }

        private void Start() => Build();

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
            if (panelSettings != null) Destroy(panelSettings);
        }

        private void Build()
        {
            panelSettings = ScriptableObject.CreateInstance<PanelSettings>();
            panelSettings.name = "Screens Panel";
            panelSettings.scaleMode = PanelScaleMode.ScaleWithScreenSize;
            panelSettings.screenMatchMode = PanelScreenMatchMode.MatchWidthOrHeight;
            panelSettings.match = 1f; // landscape: the height decides the scale
            panelSettings.referenceResolution = new Vector2Int(960, (int)ReferenceHeight);
            panelSettings.sortingOrder = 30;
            panelSettings.clearColor = false;
            var theme = Resources.Load<ThemeStyleSheet>("Hud/HudTheme");
            if (theme != null) panelSettings.themeStyleSheet = theme;
            TitleSelfTest.Attach(this, panelSettings);

            var go = new GameObject("Screens Panel");
            go.SetActive(false);
            go.transform.SetParent(transform, false);
            document = go.AddComponent<UIDocument>();
            document.panelSettings = panelSettings;
            go.SetActive(true);

            var docRoot = document.rootVisualElement;
            docRoot.pickingMode = PickingMode.Ignore;
            layer = UiKit.Layer(docRoot, "tt-root", "Title/Title");
            layer.pickingMode = PickingMode.Position; // the screens block touches to anything behind them
            safe = TitleUi.El("tt-safe", layer);
            views = TitleUi.El("tt-views", safe);
            Overlay = TitleUi.El("tt-overlay", safe);
            loading = new LoadingView(this);
            layer.style.display = DisplayStyle.None;
        }

        private void Update()
        {
            if (layer == null || Gm == null) return;
            FitSafeArea();
            var st = Gm.State.screen;
            bool ready = Gm.Booted && IndiaNetwork.IsLoaded;
            switch (st)
            {
                case GameScreen.Loading:
                    if (!ready || string.IsNullOrEmpty(Gm.LoadingSubtitle) && current != View.Loading) Show(View.Splash);
                    else Show(View.Loading);
                    break;
                case GameScreen.Driving:
                    // GameManager sets Driving once the leg's world is built and its first frames have settled;
                    // the loading card then fades off the drive (web LoadingLayer, 450 ms)
                    if (current == View.Loading || current == View.Splash)
                    {
                        if (!Gm.LegReady) break;
                        loading.Leave();
                        if (!loading.Gone) break;
                    }
                    Show(View.None);
                    break;
                case GameScreen.Title:
                case GameScreen.TripPlanner:
                    if (!ready) { Show(View.Splash); break; }
                    if (current != View.Home && current != View.Planner && current != View.QuickPlay) ShowHome();
                    break;
                case GameScreen.LegInterlude:
                    if (current != View.Interlude || lastScreen != st) ShowInterlude();
                    break;
                default:
                    Show(View.None);
                    break;
            }
            lastScreen = st;
            if (current == View.Loading || current == View.Splash) loading.Tick();
        }

        private void Show(View v, VisualElement root = null)
        {
            if (v == current && root == null) return;
            if (v != current) CloseAllSheets();
            current = v;
            views.Clear();
            currentRoot = null;
            switch (v)
            {
                case View.None:
                    layer.style.display = DisplayStyle.None;
                    return;
                case View.Splash:
                    root = loading.Build(splash: true);
                    break;
                case View.Loading:
                    root = loading.Build(splash: false);
                    break;
            }
            layer.style.display = DisplayStyle.Flex;
            layer.style.opacity = 1f;
            if (root != null)
            {
                views.Add(root);
                currentRoot = root;
                UiKit.ApplyFont(root);
            }
        }

        // ───────────────────────── navigation

        public void ShowHome()
        {
            Gm.State.screen = GameScreen.Title;
            UiBack.Fallback = null; // nothing behind the title (the driving HUD sets this to open the pause menu)
            home = new TitleScreen(this);
            Show(View.Home, home.Root);
            lastScreen = GameScreen.Title;
        }

        public void ShowPlanner(PlannedTrip trip)
        {
            if (trip == null) return;
            Gm.State.screen = GameScreen.TripPlanner;
            planner = new TripPlannerView(this, trip);
            Show(View.Planner, planner.Root);
            lastScreen = GameScreen.TripPlanner;
            UiBack.Push(BackToHome);
        }

        public void ShowQuickPlay(string preselectRouteId)
        {
            quickPlay = new QuickPlayView(this, preselectRouteId);
            Show(View.QuickPlay, quickPlay.Root);
            UiBack.Push(BackToHome);
        }

        public void BackToHome()
        {
            UiBack.Remove(BackToHome);
            ShowHome();
        }

        public void ShowInterlude()
        {
            UiBack.Remove(BackToHome);
            interlude = new LegInterlude(this);
            Show(View.Interlude, interlude.Root);
        }

        /// <summary>Rebuild the interlude in place (after "Ride as passenger").</summary>
        public void RefreshInterlude() => ShowInterlude();

        public bool IsShowing(string view) => current.ToString() == view;

        /// <summary>The whole layer's opacity (the loading card fades the layer off the new drive).</summary>
        public float LayerOpacity { set { if (layer != null) layer.style.opacity = value; } }

        // ───────────────────────── sheets

        private readonly List<(VisualElement el, Action close)> sheets = new List<(VisualElement, Action)>();

        /// <summary>A centred card over a scrim (tap outside or Back closes it). build fills the card's body.</summary>
        public VisualElement OpenSheet(string eyebrow, string title, Action<VisualElement> build, string cls = null)
        {
            var wrap = TitleUi.El("tt-sheet-wrap", Overlay);
            Action close = null;
            close = () => CloseSheet(wrap);
            UiKit.Scrim(wrap, null, close);
            var card = TitleUi.El("ui-sheet tt-sheet", wrap);
            if (cls != null) card.AddToClassList(cls);
            card.pickingMode = PickingMode.Position;
            var head = TitleUi.El("tt-sheet__head", card);
            var titles = TitleUi.El("tt-sheet__titles", head);
            if (!string.IsNullOrEmpty(eyebrow)) TitleUi.Text(eyebrow, "ui-eyebrow", titles);
            TitleUi.Text(title, "tt-sheet__title", titles);
            TitleUi.Button(null, TIcon.Close, "ui-icon-btn tt-sheet__close", close, head, 20f);
            var body = TitleUi.El("tt-sheet__body", card);
            build?.Invoke(body);
            UiKit.ApplyFont(wrap);
            sheets.Add((wrap, close));
            UiBack.Push(close);
            return wrap;
        }

        /// <summary>A small pop-up near a point (panel space), e.g. "which station?". Tap outside closes it.</summary>
        public VisualElement OpenPopup(Vector2 panelPos, Action<VisualElement> build)
        {
            var wrap = TitleUi.El("tt-sheet-wrap", Overlay);
            Action close = null;
            close = () => CloseSheet(wrap);
            UiKit.Scrim(wrap, "ui-scrim--light", close);
            var card = TitleUi.El("ui-sheet tt-popup", wrap);
            card.pickingMode = PickingMode.Position;
            build?.Invoke(card);
            UiKit.ApplyFont(wrap);
            // place next to the finger, kept on screen once laid out
            var local = Overlay.WorldToLocal(panelPos);
            card.style.left = local.x + 14f;
            card.style.top = local.y - 30f;
            card.RegisterCallback<GeometryChangedEvent>(_ =>
            {
                var size = Overlay.layout.size;
                var r = card.layout;
                float x = r.x, y = r.y;
                if (r.xMax > size.x - 8f) x = Mathf.Max(8f, local.x - 14f - r.width);
                if (r.yMax > size.y - 8f) y = Mathf.Max(8f, size.y - 8f - r.height);
                if (y < 8f) y = 8f;
                if (!Mathf.Approximately(x, r.x)) card.style.left = x;
                if (!Mathf.Approximately(y, r.y)) card.style.top = y;
            });
            sheets.Add((wrap, close));
            UiBack.Push(close);
            return wrap;
        }

        public void CloseSheet(VisualElement wrap)
        {
            int i = sheets.FindIndex(s => s.el == wrap);
            if (i < 0) return;
            UiBack.Remove(sheets[i].close);
            sheets.RemoveAt(i);
            wrap.RemoveFromHierarchy();
        }

        public void CloseTopSheet()
        {
            if (sheets.Count > 0) CloseSheet(sheets[sheets.Count - 1].el);
        }

        public int SheetCount => sheets.Count;

        private void CloseAllSheets()
        {
            while (sheets.Count > 0) CloseSheet(sheets[sheets.Count - 1].el);
            CloseSettings();
            CloseCredits();
        }

        // ───────────────────────── settings (UI/SettingsScreen, built by its own owner)

        private VisualElement settingsHost;
        private Action settingsBack;

        public void OpenSettings()
        {
            if (settingsHost != null) return;
            settingsHost = TitleUi.El("tt-settings-host", layer); // full screen: the settings screen fits its own safe area
            settingsHost.pickingMode = PickingMode.Ignore;
            settingsBack = CloseSettings;
            SettingsScreen.Show(settingsHost, CloseSettings);
        }

        public void CloseSettings()
        {
            if (settingsHost == null) return;
            settingsHost.RemoveFromHierarchy();
            settingsHost = null;
            Gm.SaveSettings();
            home?.RefreshSetup();
        }

        public bool SettingsOpen => settingsHost != null;

        // ───────────────────────── about / credits (UI/CreditsScreen)

        private VisualElement creditsHost;

        public void OpenCredits()
        {
            if (creditsHost != null) return;
            creditsHost = TitleUi.El("tt-settings-host", layer); // full screen; the window fits its own safe area
            creditsHost.pickingMode = PickingMode.Ignore;
            CreditsScreen.Show(creditsHost, CloseCredits);
        }

        public void CloseCredits()
        {
            if (creditsHost == null) return;
            var h = creditsHost;
            creditsHost = null;
            CreditsScreen.Current?.Close(); // no-op when it closed itself (its onClose lands here)
            h.RemoveFromHierarchy();
        }

        public bool CreditsOpen => creditsHost != null;

        // ───────────────────────── toast

        private Label toast;
        private IVisualElementScheduledItem toastHide;

        public void Toast(string text)
        {
            if (toast == null) toast = TitleUi.Text("", "tt-toast", safe);
            toast.BringToFront();
            UiKit.SetText(toast, text);
            toast.AddToClassList("is-shown");
            toastHide?.Pause();
            toastHide = toast.schedule.Execute(() => toast.RemoveFromClassList("is-shown"));
            toastHide.ExecuteLater(2600);
        }

        // ───────────────────────── safe area

        private void FitSafeArea()
        {
            int w, h;
            Rect sa;
            if (!TitleSelfTest.ScreenOverride(out w, out h, out sa)) { w = Screen.width; h = Screen.height; sa = Screen.safeArea; }
            var size = new Vector2Int(w, h);
            if (sa == lastSafe && size == lastSize) return;
            lastSafe = sa;
            lastSize = size;
            float k = h > 0 ? ReferenceHeight / h : 1f; // pixels -> panel units (the panel matches the height)
            safe.style.left = sa.xMin * k;
            safe.style.right = (w - sa.xMax) * k;
            safe.style.bottom = sa.yMin * k;
            safe.style.top = (h - sa.yMax) * k;
            float usable = sa.width * k;
            layer.EnableInClassList("tt-narrow", usable < 860f);
        }
    }
}
