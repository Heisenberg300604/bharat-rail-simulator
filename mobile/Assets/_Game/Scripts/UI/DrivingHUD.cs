// DrivingHUD — the touch driving HUD (UI Toolkit, landscape, thumb zone). Builds everything itself: its own
// UIDocument and PanelSettings (scaled so the screen is 432 units tall: one unit is about one dp on a phone),
// the element tree in code, styles from Resources/Hud/DrivingHUD.uss, vector icons drawn with Painter2D.
//
//   Top bar     signal (aspect lamp + distance), speed + limit, next stop + progress, Kavach, clock, camera, pause
//   Left corner  the web's hint line (hud.hint), a thin BP / BC / direction strip, and a row of
//                HORN (hold), SAND (hold), VCD (tap; blinks while the vigilance device asks, shows the seconds)
//   Right corner reverser R N F + EMG (long-press) above the POWER lever (TE/BE target) and A9 BRAKE handle
//   The middle of the screen stays clear. Left-handed (settings.controls "left") swaps the corners.
//
// Input: every frame Update writes the held flags of GameState.input (leverUp/leverDown from the power lever's
// target vs the real lever, brakeRelease/brakeApply from the A9 detent, horn, sand) and the one-shot presses
// (vcdAck, emergency, reverser) that SimulationDriver clears itself. With InputEnabled false it writes nothing
// (the self-test autodrive drives the train) and the lever thumb follows the real lever instead.
// Readouts come from the ~10 Hz HudSnapshot (GameState.hud) and are refreshed at 10 Hz, only when they change.

using System;
using BharatRailSim.Cameras;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;
using Direction = BharatRailSim.Simulation.Direction;

namespace BharatRailSim.UI
{
    [DefaultExecutionOrder(100)] // after the other Updates (a test panel that clears input must not wipe our flags)
    public class DrivingHUD : MonoBehaviour
    {
        public CameraRig cameraRig;

        /// <summary>False: the HUD writes nothing to GameState.input (the self-test drives the train).</summary>
        public static bool InputEnabled = true;

        public static DrivingHUD Instance { get; private set; }

        public const float ReferenceHeight = 432f; // panel units for the screen height (~dp on a 6.5" phone)
        private const float LeverDeadband = 0.02f;   // hold W/S until the real lever is this close to the target
        private const float RefreshInterval = 0.1f;  // readouts at 10 Hz
        private const float ToastSeconds = 3.5f;

        // ── panel ──
        internal PanelSettings panelSettings;
        internal UIDocument document;
        private VisualElement root, safe, overlay;
        private readonly System.Collections.Generic.List<VisualElement> safeAreas = new System.Collections.Generic.List<VisualElement>();
        private bool shown = true;
        private Rect lastSafe;
        private Vector2Int lastScreen;

        // ── top bar ──
        private HudSignalHead sigHead;
        private Label sigWord, sigDist, speedValue, limitValue, stopName, stopDist, stopTag, kavachTag, kavachValue, clock;
        private VisualElement speedCard, limitSign, progressFill, kavachCard, kavachDot;
        private HudButton camButton, pauseButton;

        // ── banner ──
        private Label alertPill, toastPill;
        private string pendingToast;
        private float toastUntil;

        // ── status card ──
        private Label bpValue, bcValue, dirChip, hint;
        private VisualElement bpFill, bcFill, hintCard;
        internal VisualElement leftGroup, rightGroup, strip;
        internal HudButton[] ReverserSegments => revSegs;

        // ── controls ──
        internal HudButton hornButton, sandButton, vcdButton;
        internal HudLongPressButton emgButton;
        private readonly HudButton[] revSegs = new HudButton[3]; // F, N, R
        internal PowerLever power;
        internal BrakeHandle brake;

        // ── sheets ──
        private VisualElement cameraSheet, pauseSheet;
        private bool cameraOpen, pauseOpen;
        internal bool forcePauseSheet; // self-test: show the pause sheet without pausing
        private readonly HudButton[] cameraItems = new HudButton[8];
        private static readonly CameraMode[] CameraModes =
        {
            CameraMode.Cab, CameraMode.Coach, CameraMode.Door, CameraMode.LastCoach,
            CameraMode.Orbit, CameraMode.Trackside, CameraMode.Chase, CameraMode.Drone,
        };
        private static readonly string[] CameraLabels = { "Cab", "Coach", "Door", "Last coach", "Orbit", "Trackside", "Chase", "Drone" };

        // ── input state ──
        private bool emergencyPress, vcdPress;
        private Direction? pendingDir;
        private bool revSent;
        private Direction revSentFrom;
        private int lastLeverCmd;     // +1 up, -1 down, 0 none (last frame)
        private float lastLeverActual;

        // ── readout cache ──
        private float refreshTimer;
        private int shownSpeed = -1, shownLimit = -2, shownKavach = -2, alertKind = -1, alertValue = -1;
        private string shownAspect = "?", shownDirection, shownHint, shownVcdPhase, shownKavachState;
        private int shownVcdSecs = -1;
        private bool vcdOn = true, kavachOn = true, pulseOn;
        private float pulseTimer;
        private readonly DistanceText sigDistText = new DistanceText(), stopDistText = new DistanceText(), brakeNowText = new DistanceText();
        private readonly ClockText clockText = new ClockText();
        private string leftHandSetting;

        // ═══════════════════════════ lifecycle ═══════════════════════════

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Debug.LogWarning("[DrivingHUD] a second DrivingHUD was created; keeping the first one");
                Destroy(this);
                return;
            }
            Instance = this;
            Build();
        }

        private void OnEnable()
        {
            if (Instance != this) return;
            var gm = GameManager.Instance;
            if (gm != null) gm.State.OnToast += OnToast;
        }

        private void OnDisable()
        {
            var gm = GameManager.Instance;
            if (gm != null) gm.State.OnToast -= OnToast;
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
            if (panelSettings != null) Destroy(panelSettings);
        }

        private void OnToast(string message) => pendingToast = message; // raised from FixedUpdate; shown in Update

        // ═══════════════════════════ building ═══════════════════════════

        private void Build()
        {
            panelSettings = ScriptableObject.CreateInstance<PanelSettings>();
            panelSettings.name = "DrivingHUD Panel";
            panelSettings.scaleMode = PanelScaleMode.ScaleWithScreenSize;
            panelSettings.screenMatchMode = PanelScreenMatchMode.MatchWidthOrHeight;
            panelSettings.match = 1f; // landscape: the height decides the scale
            panelSettings.referenceResolution = new Vector2Int(960, (int)ReferenceHeight);
            panelSettings.sortingOrder = 10;
            panelSettings.clearColor = false;
            var theme = Resources.Load<ThemeStyleSheet>("Hud/HudTheme");
            if (theme != null) panelSettings.themeStyleSheet = theme;
            HudSelfTest.Attach(this, panelSettings); // -hudshot / -hudtest (dev builds only)

            var go = new GameObject("DrivingHUD Panel");
            go.SetActive(false);
            go.transform.SetParent(transform, false);
            document = go.AddComponent<UIDocument>();
            document.panelSettings = panelSettings;
            go.SetActive(true);

            var docRoot = document.rootVisualElement;
            docRoot.pickingMode = PickingMode.Ignore;
            var sheet = Resources.Load<StyleSheet>("Hud/DrivingHUD");
            if (sheet != null) docRoot.styleSheets.Add(sheet);
            else Debug.LogError("[DrivingHUD] Resources/Hud/DrivingHUD.uss not found");
            var font = HudFont();
            docRoot.style.unityFontDefinition = font;

            root = El("hud-root");
            docRoot.Add(root);
            safe = El("hud-safe");
            root.Add(safe);
            safeAreas.Add(safe);
            overlay = El("hud-overlay");
            root.Add(overlay);

            BuildTopBar();
            BuildBanner();
            BuildBottom();
            BuildCameraSheet();
            BuildPauseSheet();
            ApplyHandSetting();
            // inline, so no theme selector can swap the font on a label
            root.Query<Label>().ForEach(l => l.style.unityFontDefinition = font);
        }

        private static UnityEngine.TextCore.Text.FontAsset hudFontAsset;

        /// <summary>Self-test log line: the HUD font's size and atlas.</summary>
        internal static string FontInfo()
        {
            var f = hudFontAsset;
            if (f == null) return "none";
            var fi = f.faceInfo;
            return $"pt={fi.pointSize} line={fi.lineHeight} atlases={f.atlasTextureCount} " +
                   $"tex={(f.atlasTexture != null ? f.atlasTexture.width + "x" + f.atlasTexture.height : "null")}";
        }

        /// <summary>The built-in LegacyRuntime font as an SDF font asset with every character the HUD can show
        /// already in its atlas (glyphs added on the fly while the panel draws can come out missing).</summary>
        private static FontDefinition HudFont()
        {
            var font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (hudFontAsset == null && font != null)
            {
                hudFontAsset = UnityEngine.TextCore.Text.FontAsset.CreateFontAsset(font, 64, 6,
                    UnityEngine.TextCore.LowLevel.GlyphRenderMode.SDFAA, 1024, 1024,
                    UnityEngine.TextCore.Text.AtlasPopulationMode.Dynamic, true);
                if (hudFontAsset != null)
                {
                    var chars = new System.Text.StringBuilder();
                    for (char c = ' '; c <= '~'; c++) chars.Append(c);
                    chars.Append(HudText.Extra);
                    hudFontAsset.TryAddCharacters(chars.ToString(), out _);
                }
            }
            if (hudFontAsset != null) return FontDefinition.FromSDFFont(hudFontAsset);
            return font != null ? FontDefinition.FromFont(font) : default;
        }

        private static VisualElement El(string cls, VisualElement parent = null)
        {
            var e = new VisualElement { pickingMode = PickingMode.Ignore };
            e.AddToClassList(cls);
            parent?.Add(e);
            return e;
        }

        private static Label Text(string text, string cls, VisualElement parent)
        {
            var l = new Label(text) { pickingMode = PickingMode.Ignore };
            l.AddToClassList(cls);
            parent.Add(l);
            return l;
        }

        private void BuildTopBar()
        {
            var bar = El("topbar", safe);

            var sig = El("card", bar); sig.AddToClassList("card--sig");
            sigHead = new HudSignalHead();
            sig.Add(sigHead);
            var sigCol = El("col", sig);
            sigWord = Text("—", "sig-word", sigCol);
            sigDist = Text("", "sig-dist", sigCol);

            speedCard = El("card", bar); speedCard.AddToClassList("card--speed");
            var speedCol = El("speed-col", speedCard);
            speedValue = Text("0", "speed-value", speedCol);
            Text("km/h", "speed-unit", speedCol);
            limitSign = El("limit-sign", speedCard);
            limitValue = Text("—", "limit-value", limitSign);

            var stop = El("card", bar); stop.AddToClassList("card--stop");
            var stopRow = El("row", stop); stopRow.AddToClassList("stop-row");
            stopTag = Text("NEXT STOP", "tag", stopRow);
            stopDist = Text("", "stop-dist", stopRow);
            stopName = Text("", "stop-name", stop);
            var prog = El("progress", stop);
            progressFill = El("progress__fill", prog);

            El("spacer", bar);

            kavachCard = El("card", bar); kavachCard.AddToClassList("card--kavach");
            kavachDot = El("kavach-dot", kavachCard);
            var kCol = El("col", kavachCard);
            kavachTag = Text("KAVACH", "tag", kCol);
            kavachValue = Text("—", "kavach-value", kCol);

            var clk = El("card", bar); clk.AddToClassList("card--clock");
            clock = Text("00:00", "clock", clk);

            camButton = new HudButton(null, HudIconKind.Camera, 24f, "btn-square");
            camButton.Pressed += () => ShowCameraSheet(!cameraOpen);
            bar.Add(camButton);
            pauseButton = new HudButton(null, HudIconKind.Pause, 22f, "btn-square");
            pauseButton.Pressed += Pause;
            bar.Add(pauseButton);
        }

        private void BuildBanner()
        {
            var banner = El("banner", safe);
            alertPill = Text("", "alert", banner);
            toastPill = Text("", "toast", banner);
        }

        private void BuildBottom()
        {
            // ── left corner (right-handed): hint, status strip, HORN / SAND / VCD ──
            leftGroup = El("left-group", safe);
            hintCard = El("hint-card", leftGroup);
            hint = Text("", "hint", hintCard);
            strip = El("strip", leftGroup);
            bpValue = MiniGauge(strip, "BP", "gauge--bp", out bpFill);
            bcValue = MiniGauge(strip, "BC", "gauge--bc", out bcFill);
            dirChip = Text("FWD", "dir-text", strip);
            var buttons = El("btn-row", leftGroup);
            hornButton = new HudButton("HORN", HudIconKind.Horn, 24f, "btn-round", "btn-horn");
            sandButton = new HudButton("SAND", HudIconKind.Sand, 16f, "btn-round", "btn-small");
            vcdButton = new HudButton("VCD", HudIconKind.Eye, 18f, "btn-round", "btn-small", "btn-vcd");
            vcdButton.Pressed += () => { if (InputEnabled) vcdPress = true; };
            buttons.Add(hornButton);
            buttons.Add(sandButton);
            buttons.Add(vcdButton);

            // ── right corner: reverser R N F + EMG above the POWER and A9 BRAKE levers ──
            rightGroup = El("right-group", safe);
            var dirRow = El("dir-row", rightGroup);
            var rev = El("reverser", dirRow);
            // shown R N F (left to right, like a lever thrown back / centre / forward); revSegs stays F, N, R
            string[] segText = { "R", "N", "F" };
            Direction[] segDir = { Direction.Reverse, Direction.Neutral, Direction.Forward };
            int[] slot = { 2, 1, 0 };
            for (int i = 0; i < 3; i++)
            {
                var d = segDir[i];
                var seg = new HudButton(segText[i], HudIconKind.None, 0f, "rev-seg");
                seg.Pressed += () => RequestDirection(d);
                rev.Add(seg);
                revSegs[slot[i]] = seg;
            }
            emgButton = new HudLongPressButton(null, HudIconKind.Emergency, 20f, "btn-round", "btn-emg");
            emgButton.Fired += () => { if (InputEnabled) emergencyPress = true; };
            dirRow.Add(emgButton);

            var levers = El("levers", rightGroup);
            power = new PowerLever();
            levers.Add(power);
            brake = new BrakeHandle();
            brake.EmergencyRequested += () => { if (InputEnabled) emergencyPress = true; };
            levers.Add(brake);
        }

        /// <summary>"BP ▬▬ 5.0": a label, a small bar and the value, in one line.</summary>
        private static Label MiniGauge(VisualElement parent, string name, string cls, out VisualElement fill)
        {
            var g = El("mini-gauge", parent);
            g.AddToClassList(cls);
            Text(name, "mini-gauge__name", g);
            var track = El("mini-gauge__track", g);
            fill = El("mini-gauge__fill", track);
            return Text("0.0", "mini-gauge__value", g);
        }

        private void BuildCameraSheet()
        {
            cameraSheet = El("sheet-layer", overlay);
            var scrim = El("scrim", cameraSheet);
            scrim.AddToClassList(HudButton.HitClass);
            scrim.pickingMode = PickingMode.Position;
            scrim.RegisterCallback<PointerDownEvent>(e => { ShowCameraSheet(false); e.StopPropagation(); });

            var area = El("sheet-safe", cameraSheet); area.AddToClassList("sheet-safe--camera");
            safeAreas.Add(area);
            var panel = El("sheet", area); panel.AddToClassList("sheet--camera");
            panel.AddToClassList(HudButton.HitClass);
            panel.pickingMode = PickingMode.Position;
            Text("CAMERA", "sheet-title", panel);
            var grid = El("cam-grid", panel);
            for (int i = 0; i < CameraModes.Length; i++)
            {
                var mode = CameraModes[i];
                var b = new HudButton(CameraLabels[i], HudIconKind.None, 0f, "cam-item");
                b.Pressed += () => { if (Rig != null) Rig.SetMode(mode); ShowCameraSheet(false); };
                cameraItems[i] = b;
                grid.Add(b);
            }
            cameraSheet.style.display = DisplayStyle.None;
        }

        private void BuildPauseSheet()
        {
            pauseSheet = El("sheet-layer", overlay);
            var scrim = El("scrim", pauseSheet);
            scrim.AddToClassList("scrim--dark");
            scrim.AddToClassList(HudButton.HitClass);
            scrim.pickingMode = PickingMode.Position;

            var area = El("sheet-safe", pauseSheet); area.AddToClassList("sheet-safe--pause");
            safeAreas.Add(area);
            var panel = El("sheet", area); panel.AddToClassList("sheet--pause");
            panel.AddToClassList(HudButton.HitClass);
            panel.pickingMode = PickingMode.Position;
            Text("Paused", "pause-title", panel);
            var resume = new HudButton("Resume", HudIconKind.Play, 20f, "sheet-btn", "sheet-btn--primary");
            resume.icon.Color = new Color32(0x17, 0x10, 0x03, 0xff);
            resume.Pressed += Resume;
            panel.Add(resume);
            var restart = new HudButton("Restart", HudIconKind.Restart, 20f, "sheet-btn");
            restart.Pressed += Restart;
            panel.Add(restart);
            pauseSheet.style.display = DisplayStyle.None;
        }

        private void ApplyHandSetting()
        {
            var gm = GameManager.Instance;
            string hand = gm != null ? gm.State.settings.controls : "right";
            if (hand == leftHandSetting) return;
            leftHandSetting = hand;
            bool left = hand == "left";
            root.EnableInClassList("left-hand", left);
            // the control groups swap corners (USS mirrors the rows inside them)
            leftGroup.style.left = left ? new StyleLength(StyleKeyword.Auto) : 8f;
            leftGroup.style.right = left ? 8f : new StyleLength(StyleKeyword.Auto);
            rightGroup.style.right = left ? new StyleLength(StyleKeyword.Auto) : 8f;
            rightGroup.style.left = left ? 8f : new StyleLength(StyleKeyword.Auto);
        }

        // ═══════════════════════════ sheets, pause ═══════════════════════════

        private CameraRig Rig
        {
            get
            {
                if (cameraRig == null) cameraRig = FindAnyObjectByType<CameraRig>();
                return cameraRig;
            }
        }

        internal void ShowCameraSheet(bool show)
        {
            if (show)
            {
                var current = Rig != null ? Rig.mode : CameraMode.Cab;
                for (int i = 0; i < cameraItems.Length; i++)
                    cameraItems[i].EnableInClassList("is-current", CameraModes[i] == current);
            }
            cameraOpen = show;
            cameraSheet.style.display = show ? DisplayStyle.Flex : DisplayStyle.None;
            camButton.EnableInClassList("is-on", show);
        }

        internal void ShowPauseSheet(bool show)
        {
            if (pauseOpen == show) return;
            pauseOpen = show;
            pauseSheet.style.display = show ? DisplayStyle.Flex : DisplayStyle.None;
            if (show) ShowCameraSheet(false);
        }

        private void Pause()
        {
            ReleaseFingers();
            var gm = GameManager.Instance;
            if (gm != null && gm.State.screen == GameScreen.Driving) gm.PauseGame();
            ShowPauseSheet(true);
        }

        private void Resume()
        {
            var gm = GameManager.Instance;
            if (gm != null && gm.State.screen == GameScreen.Paused) gm.ResumeGame();
            ShowPauseSheet(false);
        }

        /// <summary>Drive the same leg again from the start: reload the driving scene (it builds a fresh run).</summary>
        private void Restart()
        {
            var gm = GameManager.Instance;
            ShowPauseSheet(false);
            if (gm == null) return;
            gm.ResumeGame(); // screen Driving, time scale 1
            SceneManager.LoadScene(gm.drivingScene);
        }

        private void ReleaseFingers()
        {
            hornButton.End();
            sandButton.End();
            emgButton.End();
            power.Cancel();
            brake.Cancel();
        }

        // ═══════════════════════════ queries ═══════════════════════════

        /// <summary>Screen pixels (bottom-left origin, like Input.mousePosition / Touch.position): true when the
        /// point is on a HUD control or an open sheet, so the camera drag leaves it alone.</summary>
        public bool IsOverControl(Vector2 screenPos)
        {
            if (root == null || !shown) return false;
            var panel = root.panel;
            if (panel == null) return false;
            var p = RuntimePanelUtils.ScreenToPanel(panel, new Vector2(screenPos.x, Screen.height - screenPos.y));
            return IsOverPanelPoint(p);
        }

        /// <summary>Same test in panel coordinates (top-left origin, panel units).</summary>
        internal bool IsOverPanelPoint(Vector2 p)
        {
            if (root == null || !shown || root.panel == null) return false;
            for (var e = root.panel.Pick(p); e != null; e = e.parent)
                if (e.ClassListContains(HudButton.HitClass)) return true;
            return false;
        }

        // ═══════════════════════════ frame ═══════════════════════════

        private void Update()
        {
            var gm = GameManager.Instance;
            if (gm == null || root == null) return;
            var st = gm.State;

            bool show = st.screen == GameScreen.Driving || st.screen == GameScreen.Paused;
            if (show != shown)
            {
                shown = show;
                root.style.display = show ? DisplayStyle.Flex : DisplayStyle.None;
                if (!show) { ReleaseFingers(); ShowCameraSheet(false); ShowPauseSheet(false); }
            }
            if (!show) return;

            ShowPauseSheet(st.screen == GameScreen.Paused || forcePauseSheet);
            UpdateSafeArea();

            float dt = Time.unscaledDeltaTime;
            emgButton.Tick(dt);
            WriteInput(st);

            var train = st.train;
            if (train != null)
            {
                power.SetActual(train.lever);
                bool needsRelease = train.emergency || (train.bp < 4.75f && train.speedMps * 3.6f < 1f); // web needsBrakeRelease
                pulseTimer += dt;
                brake.SetPrompt(needsRelease, 0.5f + 0.5f * Mathf.Sin(pulseTimer * 6f));
            }

            // toasts (SPAD, VCD penalty, station calls…)
            if (pendingToast != null)
            {
                toastPill.text = HudText.ForTouch(pendingToast);
                pendingToast = null;
                toastPill.AddToClassList("is-shown");
                toastUntil = Time.unscaledTime + ToastSeconds;
            }
            else if (toastUntil > 0f && Time.unscaledTime > toastUntil)
            {
                toastUntil = 0f;
                toastPill.RemoveFromClassList("is-shown");
            }

            refreshTimer += dt;
            if (refreshTimer >= RefreshInterval)
            {
                refreshTimer = 0f;
                Refresh(st);
            }
        }

        private void UpdateSafeArea()
        {
            int w, h;
            Rect sa;
            if (!HudSelfTest.ScreenOverride(out w, out h, out sa))
            {
                w = Screen.width; h = Screen.height; sa = Screen.safeArea;
            }
            var size = new Vector2Int(w, h);
            if (sa == lastSafe && size == lastScreen) return;
            lastSafe = sa;
            lastScreen = size;
            float k = h > 0 ? ReferenceHeight / h : 1f; // pixels → panel units (the panel matches the height)
            foreach (var e in safeAreas)
            {
                e.style.left = sa.xMin * k;
                e.style.right = (w - sa.xMax) * k;
                e.style.bottom = sa.yMin * k;
                e.style.top = (h - sa.yMax) * k;
            }
            // usable width in panel units: 20:9 phones have room for EMG at the end of the direction row inside
            // ~19 % of the width; on 16:9 it moves up above the row's outer end so the middle stays clear
            float usable = sa.width * k;
            root.EnableInClassList("narrow", usable < NarrowBelow);
        }

        private const float NarrowBelow = 900f;

        // ─────────────────────────── input ───────────────────────────

        private void WriteInput(GameState st)
        {
            var train = st.train;
            if (!InputEnabled)
            {
                // the self-test drives: show the real lever, hold nothing
                if (train != null) power.SetTarget(train.lever);
                emergencyPress = vcdPress = false;
                pendingDir = null;
                lastLeverCmd = 0;
                return;
            }

            var input = st.input;
            int cmd = 0;
            if (train != null)
            {
                float actual = train.lever;
                // Something else moved the lever back (Kavach takes the throttle, winding it to 0): adopt it, so
                // the lever does not creep back up by itself once Kavach lets go.
                bool kavachHolds = st.kavach != null && st.kavach.throttleOff;
                if ((lastLeverCmd > 0 && actual < lastLeverActual - 1e-4f) || (kavachHolds && power.Target > actual))
                    power.SetTarget(actual);
                float target = power.Target;
                // target 0: hold until the lever reaches exactly 0 (it stops there by itself, the "off" detent)
                float band = target == 0f ? 0f : LeverDeadband;
                if (actual < target - band) cmd = 1;
                else if (actual > target + band) cmd = -1;
                lastLeverActual = actual;
            }
            lastLeverCmd = cmd;
            input.leverUp = cmd > 0;
            input.leverDown = cmd < 0;

            var d = brake.Detent;
            input.brakeRelease = d == A9Detent.Release;
            input.brakeApply = d == A9Detent.Service || d == A9Detent.Emergency;
            input.horn = hornButton.IsDown;
            input.sand = sandButton.IsDown;

            // one-shot presses (SimulationDriver clears them after the next step)
            if (vcdPress) { input.vcdAck = true; vcdPress = false; }
            if (emergencyPress) { input.emergency = true; emergencyPress = false; }
            StepReverser(st);
        }

        private void RequestDirection(Direction d)
        {
            if (!InputEnabled) return;
            pendingDir = d;
            revSent = false;
        }

        /// <summary>The reverser cycles F → N → R → F, one press per simulation step (TrainSimulation.CycleDirection);
        /// press until the chosen position is reached, and give up if a press is refused (moving, or lever not at 0:
        /// the simulation shows its own message).</summary>
        private void StepReverser(GameState st)
        {
            var train = st.train;
            if (pendingDir == null || train == null) return;
            if (train.direction == pendingDir.Value) { pendingDir = null; return; }
            if (st.input.reverser) return; // the last press has not been applied yet
            if (revSent && train.direction == revSentFrom) { pendingDir = null; return; } // refused
            st.input.reverser = true;
            revSent = true;
            revSentFrom = train.direction;
        }

        // ─────────────────────────── readouts (10 Hz) ───────────────────────────

        private void Refresh(GameState st)
        {
            var hud = st.hud;
            var run = st.run;
            ApplyHandSetting();

            // speed + limit
            int speed = Mathf.RoundToInt(Mathf.Max(0f, hud.speedKmh));
            if (speed != shownSpeed) { shownSpeed = speed; speedValue.text = HudText.Int(speed); }
            float limitF = hud.speedLimitKmh;
            int limit = float.IsInfinity(limitF) || float.IsNaN(limitF) || limitF <= 0f ? -1 : Mathf.RoundToInt(limitF);
            if (limit != shownLimit) { shownLimit = limit; limitValue.text = limit < 0 ? "—" : HudText.Int(limit); }
            bool overspeed = limit > 0 && hud.speedKmh > limit + 1f;
            speedCard.EnableInClassList("is-over", overspeed);

            // signal
            string aspect = hud.nextSignalAspect;
            if (aspect != shownAspect)
            {
                shownAspect = aspect;
                sigHead.SetAspect(aspect);
                sigWord.text = aspect switch
                {
                    Aspect.RED => "Stop",
                    Aspect.YELLOW => "Caution",
                    Aspect.YY => "Attention",
                    Aspect.GREEN => "Proceed",
                    _ => "No signal",
                };
                sigWord.style.color = HudSignalHead.AspectColor(aspect);
            }
            sigDist.text = aspect == null ? "" : sigDistText.Get(hud.nextSignalDistanceM);

            // next stop
            bool dwell = hud.journeyState == "Dwell";
            stopTag.text = dwell ? "STANDING AT" : "NEXT STOP";
            stopName.text = HudText.Safe(hud.nextStopName ?? "");
            stopDist.text = dwell ? "" : stopDistText.Get(hud.remainingM);
            progressFill.style.scale = new Scale(new Vector2(Mathf.Clamp01(hud.journeyProgress), 1f));

            // clock
            clock.text = clockText.Get(hud.elapsed);

            // Kavach
            bool kOn = run != null && run.kavachActive;
            if (kOn != kavachOn) { kavachOn = kOn; kavachCard.style.display = kOn ? DisplayStyle.Flex : DisplayStyle.None; }
            if (kOn)
            {
                float perm = hud.kavachPermittedKmh;
                int permI = float.IsInfinity(perm) || float.IsNaN(perm) ? -1 : Mathf.FloorToInt(perm);
                if (permI != shownKavach) { shownKavach = permI; kavachValue.text = permI < 0 ? "—" : HudText.Int(permI) + " km/h"; }
                string ks = hud.kavachState;
                bool braking = ks == "Service" || ks == "Full" || ks == "Emergency" || ks == "Trip";
                bool warn = !braking && (ks == "Warning" || (permI >= 0 && hud.speedKmh > perm));
                kavachCard.EnableInClassList("is-red", braking);
                kavachCard.EnableInClassList("is-amber", warn);
                if (ks != shownKavachState)
                {
                    shownKavachState = ks;
                    kavachTag.text = ks == "Trip" ? "KAVACH · TRIP" : braking ? "KAVACH · BRAKE" : ks == "Warning" ? "KAVACH · WARN" : "KAVACH";
                }
            }

            // BP / BC
            bpValue.text = HudText.OneDecimal(hud.bp);
            bcValue.text = HudText.OneDecimal(hud.bc);
            bpFill.style.scale = new Scale(new Vector2(Mathf.Clamp01(hud.bp / 5.2f), 1f));
            bcFill.style.scale = new Scale(new Vector2(Mathf.Clamp01(hud.bc / 3.8f), 1f));

            // reverser
            string dir = hud.direction;
            if (dir != shownDirection)
            {
                shownDirection = dir;
                dirChip.text = dir == "Reverse" ? "REV" : dir == "Neutral" ? "NEU" : "FWD";
                dirChip.EnableInClassList("is-warn", dir != "Forward");
                revSegs[0].EnableInClassList("is-current", dir == "Forward");
                revSegs[1].EnableInClassList("is-current", dir == "Neutral");
                revSegs[2].EnableInClassList("is-current", dir == "Reverse");
            }

            // VCD
            bool vOn = run == null || run.difficulty == null || run.difficulty.vcd;
            if (vOn != vcdOn)
            {
                vcdOn = vOn;
                vcdButton.EnableInClassList("is-off", !vOn);
            }
            string phase = hud.vcdPhase;
            int secs = Mathf.CeilToInt(Mathf.Max(0f, hud.vcdSecondsLeft));
            if (phase != shownVcdPhase || (phase != "Ok" && secs != shownVcdSecs))
            {
                shownVcdPhase = phase;
                shownVcdSecs = secs;
                // the button itself carries the state: VCD / seconds left to press / penalty wait
                vcdButton.label.text = phase == "Warning" ? "VCD " + HudText.Int(secs)
                    : phase == "Penalty" ? HudText.Int(secs) + "s" : "VCD";
                vcdButton.EnableInClassList("is-penalty", phase == "Penalty");
            }
            bool asking = vOn && phase == "Warning";
            pulseOn = asking && !pulseOn; // blink at 5 Hz while the device asks
            vcdButton.EnableInClassList("is-asking", asking);
            vcdButton.EnableInClassList("is-pulse", pulseOn);

            // hint
            string h = hud.hint ?? "";
            if (h != shownHint)
            {
                shownHint = h;
                hint.text = HudText.ForTouch(h);
                hintCard.style.display = h.Length > 0 ? DisplayStyle.Flex : DisplayStyle.None;
            }

            // alert line (web hud-alerts): emergency, traction cut, overspeed, brake now
            var train = st.train;
            int kind = 0, value = 0;
            if (hud.emergency) kind = 1;
            else if (train != null && train.tractionCut) kind = 2;
            else if (overspeed) { kind = 3; value = limit; }
            else if (run != null && run.difficulty != null && run.difficulty.stoppingHud && hud.speedKmh > 5f && hud.remainingM > 0f
                     && hud.stoppingDistanceM > hud.remainingM && !dwell)
            { kind = 4; value = Mathf.RoundToInt(hud.stoppingDistanceM / 10f); }
            if (kind != alertKind || value != alertValue)
            {
                alertKind = kind;
                alertValue = value;
                switch (kind)
                {
                    case 1: alertPill.text = "EMERGENCY BRAKE · stop, then A9 to REL"; break;
                    case 2: alertPill.text = "TRACTION CUT · A9 to REL until BP 4.8"; break;
                    case 3: alertPill.text = "OVERSPEED · limit " + HudText.Int(limit) + " km/h"; break;
                    case 4: alertPill.text = "BRAKE NOW · stop needs " + brakeNowText.Get(hud.stoppingDistanceM); break;
                }
                alertPill.EnableInClassList("is-shown", kind != 0);
                alertPill.style.display = kind != 0 ? DisplayStyle.Flex : DisplayStyle.None;
                alertPill.EnableInClassList("alert--amber", kind == 2 || kind == 4);
            }

            // footers
            float lv = power.Actual;
            power.footer.text = lv > 0.005f ? HudText.Percent(HudText.TePercents, lv)
                : lv < -0.005f ? HudText.Percent(HudText.BePercents, -lv) : "OFF";
            brake.footer.text = train != null && train.emergency ? "EMG" : HudText.Percent(HudText.A9Percents, hud.brakeHandle);
            brake.footer.EnableInClassList("is-red", train != null && train.emergency);
        }

        // ═══════════════════════════ auto-create (until DrivingScene adds the HUD) ═══════════════════════════

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void InstallAutoCreate()
        {
            SceneManager.sceneLoaded -= OnSceneLoaded;
            SceneManager.sceneLoaded += OnSceneLoaded;
            if (HudSelfTest.HasArg("-autodrive")) InputEnabled = false; // the self-test drives the train itself
        }

        private static void OnSceneLoaded(Scene scene, LoadSceneMode mode)
        {
            if (scene.name != "Driving") return;
            HudSelfTest.ApplySettingArgs(); // before DrivingScene.Start builds the run
            new GameObject("DrivingHUD (auto)").AddComponent<HudAutoCreate>();
        }

        /// <summary>Waits one frame (so the scene's own Awake/Start can add a DrivingHUD), then adds one if none exists.</summary>
        private sealed class HudAutoCreate : MonoBehaviour
        {
            private System.Collections.IEnumerator Start()
            {
                yield return null;
                if (FindAnyObjectByType<DrivingHUD>() == null)
                {
                    var hud = new GameObject("DrivingHUD").AddComponent<DrivingHUD>();
                    hud.cameraRig = FindAnyObjectByType<CameraRig>();
                    Debug.Log("[DrivingHUD] created by the auto-create hook (DrivingScene did not add one)");
                }
                Destroy(gameObject);
            }
        }
    }
}
