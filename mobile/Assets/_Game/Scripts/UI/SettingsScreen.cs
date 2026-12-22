// SettingsScreen — the one settings window (web SettingsPanel.jsx), opened from the title screen and the pause menu.
//
//   SettingsScreen.Show(host, onClose)   builds the window into `host` (any VisualElement filling the screen) and
//                                        calls onClose after it closes (Done, X, or Android Back).
//
// Landscape layout: a rail of tabs on the left (thumb reach) with Done at its foot, the chosen tab's rows on the
// right in a scroll view. Rows are segmented controls (one tap, the choice is visible) or a picker row that opens a
// list sheet (loco, coaches, horn). Every change is written to GameState.settings and saved at once
// (GameManager.SaveSettings → PlayerPrefs "brs-settings"), as the web saves on every updateSettings.
//
// In a run (web `inRun`) a "This run" tab adds time of day + weather (applied live through Atmosphere) and loco +
// coaches (the train is built when a run starts, so the pause menu offers a restart after a change). Rules that
// are fixed when a run is set up (difficulty, Kavach, incidents, scenery) say they apply from the next run.
// Validate() is the web's loadSettings validation (unknown values fall back to the defaults).

using System;
using System.Collections.Generic;
using BharatRailSim.Audio;
using BharatRailSim.Core;
using BharatRailSim.UI.Hud;
using BharatRailSim.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace BharatRailSim.UI
{
    public sealed class SettingsScreen
    {
        // ───────────────────────── web option tables (labels only; values are the settings ids)

        // web gameConfig.js DIFFICULTY labels + blurbs (game-config.json carries the rules, not the text)
        private static readonly UiOption[] DifficultyOpts =
        {
            new UiOption("trainee", "Trainee", "Kavach guides you and brakes for you, a generous stop zone, and a red signal only warns. One lever for power and brake."),
            new UiOption("pilot", "Loco Pilot", "The standard game. Passing a red signal costs 25 points."),
            new UiOption("realistic", "Realistic", "Tight stop zone, vigilance device, wheel slip on wet rail, no stopping-distance readout. A SPAD ends the run."),
        };

        // web environment.js TIME_OF_DAY / WEATHER
        private static readonly UiOption[] TimeOpts =
        {
            new UiOption("morning", "Morning", "Morning · 07:10"),
            new UiOption("noon", "Afternoon", "Afternoon · 13:00"),
            new UiOption("evening", "Evening", "Evening · 17:50"),
            new UiOption("night", "Night", "Night · 22:15"),
        };
        private static readonly UiOption[] WeatherOpts =
        {
            new UiOption("clear", "Clear", "Clear skies"),
            new UiOption("fog", "Fog", "Dense fog: trains are limited to 75 km/h"),
            new UiOption("rain", "Rain", "Monsoon rain: wet rail, watch for wheel slip"),
            new UiOption("changing", "Changing", "The weather changes along the way"),
        };

        // web SettingsPanel incidentOpts (+ the note under it)
        private static readonly UiOption[] IncidentOpts =
        {
            new UiOption("off", "Off", "No incidents."),
            new UiOption("occasional", "Occasional", "About one run in two: a caution order for track work, a failed automatic signal (GR 9.02), or the alarm chain pulled."),
            new UiOption("always", "Every run", "Practice: one incident every run (caution order, failed signal at danger, or the alarm chain)."),
            new UiOption("derailment", "Derailment", "Practice: a relief crane at a derailment site beside your line, under a 30 km/h caution order."),
        };

        private static readonly UiOption[] QualityOpts =
        {
            new UiOption("auto", "Auto", null),   // sub set in BuildGraphicsPage (live level)
            new UiOption("low", "Low", "Budget phones: lighter scenery, no shadows, shorter view."),
            new UiOption("medium", "Medium", "Mid-range phones: shadows on the train, 1.2 km view."),
            new UiOption("high", "High", "Flagship phones: full scenery and shadows, 1.5 km view."),
        };

        private static readonly UiOption[] SceneryOpts =
        {
            new UiOption("rich", "Rich", "Busy towns, villages, regional trees, animals."),
            new UiOption("classic", "Classic", "The original sparse lineside, lighter on the phone."),
        };

        private static readonly UiOption[] AmbienceOpts =
        {
            new UiOption("occasional", "Occasional", "Birds, insects and the world come and go."),
            new UiOption("always", "Always", "Background sounds all the time."),
            new UiOption("off", "Off", "Only the train and the signals."),
        };

        private static readonly UiOption[] HandOpts =
        {
            new UiOption("right", "Right hand", "Levers on the right, horn and VCD on the left."),
            new UiOption("left", "Left hand", "Levers on the left, horn and VCD on the right."),
        };

        private static readonly UiOption[] LanguageOpts =
        {
            new UiOption("en", "English", "English. Hindi is coming soon."),
            new UiOption("hi", "Hindi (soon)", null, true),
        };

        private static readonly UiOption[] OnOff = { new UiOption("off", "Off"), new UiOption("on", "On") };

        // web gameConfig.js CONSISTS[id].label (game-config.json has no labels)
        private static readonly Dictionary<string, string> ConsistLabels = new Dictionary<string, string>
        {
            { "red", "Red-grey LHB (standard)" },
            { "icfBlue", "Classic Blue ICF (Mail/Express)" },
            { "humsafar", "Humsafar Express LHB (3AC)" },
            { "shatabdi", "Shatabdi Express LHB (blue chair cars)" },
            { "tejas", "Tejas Express LHB (golden-orange)" },
            { "duronto", "Duronto Express LHB (meadow livery)" },
            { "icfBrick", "Heritage brick-red ICF (1955-1990s) + SLR" },
            { "icfUtkrisht", "Utkrisht ICF, beige & maroon (2018) + SLR" },
            { "freight", "Freight: BOXN coal wagons + BVZI brake van" },
            { "freightBcna", "Freight: BCNA covered wagons + BVZI brake van" },
            { "freightBtpn", "Freight: BTPN petrol tank wagons + BVZI brake van" },
        };

        private static readonly string[] Tabs = { "run", "driving", "graphics", "sound", "game" };
        private static readonly string[] TabLabels = { "This run", "Driving", "Graphics", "Sound", "Controls" };
        private static readonly HudIconKind[] TabIcons = { HudIconKind.Train, HudIconKind.Emergency, HudIconKind.Eye, HudIconKind.Horn, HudIconKind.Gear };

        // ───────────────────────── public API

        /// <summary>The open window (null when closed).</summary>
        public static SettingsScreen Current { get; private set; }

        /// <summary>Open the settings window in host; onClose runs after it closes. In the driving scene it shows
        /// the in-run tab (time, weather, train).</summary>
        public static void Show(VisualElement host, Action onClose) => Open(host, onClose, DetectInRun());

        /// <summary>Same, saying whether a run is in progress (web inRun).</summary>
        public static SettingsScreen Open(VisualElement host, Action onClose, bool inRun)
        {
            Current?.Close();
            var s = new SettingsScreen(host, onClose, inRun);
            Current = s;
            return s;
        }

        private static bool DetectInRun()
        {
            var gm = GameManager.Instance;
            return gm != null && gm.State.run != null && SceneManager.GetActiveScene().name == "Driving";
        }

        /// <summary>After the first scene's Awake (GameManager has loaded "brs-settings"): validate them once, as the
        /// web's loadSettings does. (Loco and rake are checked again whenever the window opens: the config may not
        /// be loaded yet here.)</summary>
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void ValidateOnBoot()
        {
            var gm = GameManager.Instance;
            if (gm != null) Validate(gm.State.settings);
        }

        /// <summary>Web loadSettings validation: anything unknown goes back to its default.</summary>
        public static void Validate(GameSettings s)
        {
            if (s == null) return;
            var d = new GameSettings();
            if (float.IsNaN(s.volume)) s.volume = d.volume;
            s.volume = Mathf.Clamp01(s.volume);
            if (!Has(QualityOpts, s.quality)) s.quality = d.quality;
            if (!Has(TimeOpts, s.timeOfDay)) s.timeOfDay = d.timeOfDay;
            if (!Has(WeatherOpts, s.weather)) s.weather = d.weather;
            if (!Has(DifficultyOpts, s.difficulty)) s.difficulty = d.difficulty;
            if (s.kavach != "auto" && s.kavach != "on" && s.kavach != "off") s.kavach = "auto"; // was an unused boolean
            if (!Has(IncidentOpts, s.incidents)) s.incidents = d.incidents;
            if (!Has(AmbienceOpts, s.ambience)) s.ambience = d.ambience;
            if (!Has(SceneryOpts, s.scenery)) s.scenery = d.scenery;
            if (!Has(HandOpts, s.controls)) s.controls = d.controls;
            if (s.language != "en") s.language = "en"; // Hindi is not ready yet
            if (string.IsNullOrEmpty(s.horn)) s.horn = "auto";
            // the train: only once game-config.json is loaded (the lists are empty before)
            bool anyLoco = false, locoOk = false;
            foreach (var l in ConfigLoader.Locomotives) { anyLoco = true; if (l.id == s.locomotive) locoOk = true; }
            if (anyLoco && !locoOk) s.locomotive = d.locomotive;
            bool anyConsist = false, consistOk = false;
            foreach (var c in ConfigLoader.Consists) { anyConsist = true; if (c.id == s.coachLivery) consistOk = true; }
            if (anyConsist && !consistOk) s.coachLivery = d.coachLivery; // e.g. the retired blue LHB option
            if (anyLoco && anyConsist) ConfigLoader.PairTrain(ref s.locomotive, ref s.coachLivery, true);
            s.coachCount = Mathf.Max(0, s.coachCount);
            s.wagonCount = Mathf.Max(0, s.wagonCount);
        }

        private static bool Has(UiOption[] opts, string v)
        {
            foreach (var o in opts) if (o.value == v && !o.disabled) return true;
            return false;
        }

        public static string ConsistLabel(string id) =>
            id != null && ConsistLabels.TryGetValue(id, out var l) ? l : id ?? "";

        public static string LocoLabel(string id)
        {
            var l = ConfigLoader.LocoFor(id);
            return l != null && !string.IsNullOrEmpty(l.label) ? l.label : id ?? "";
        }

        public static string DifficultyLabel(string id)
        {
            foreach (var o in DifficultyOpts) if (o.value == id) return o.label;
            return "Loco Pilot";
        }

        // ───────────────────────── instance

        private readonly VisualElement layer, panel;
        private readonly Action onClose;
        private readonly bool inRun;
        private readonly GameSettings settings;
        private readonly Dictionary<string, VisualElement> pages = new Dictionary<string, VisualElement>();
        private readonly Dictionary<string, UiButton> tabButtons = new Dictionary<string, UiButton>();
        internal readonly ScrollView scroll;
        private readonly Label pageTitle;
        private readonly Action backClose;
        private VisualElement picker;
        private Action pickerClose;
        private bool closed;
        internal string CurrentTab { get; private set; }

        /// <summary>The loco + coaches when the window opened (the pause menu offers a restart if they change).</summary>
        public readonly string openedLoco, openedConsist;
        public readonly int openedCount;

        private SettingsScreen(VisualElement host, Action onClose, bool inRun)
        {
            this.onClose = onClose;
            this.inRun = inRun;
            var gm = GameManager.Instance;
            settings = gm != null ? gm.State.settings : new GameSettings();
            Validate(settings);
            openedLoco = settings.locomotive;
            openedConsist = settings.coachLivery;
            openedCount = ConfigLoader.RakeCount(settings.coachLivery, settings);

            layer = UiKit.Layer(host, "set-layer", "Settings/Settings");
            UiKit.Scrim(layer, "ui-scrim--dark", null);
            var safe = UiKit.SafeArea(layer, "set-safe");
            panel = UiKit.El("ui-sheet set-panel", safe);
            panel.pickingMode = PickingMode.Position;

            // ── rail: title, tabs, Done ──
            var rail = UiKit.El("set-rail", panel);
            var head = UiKit.El("set-rail__head", rail);
            var gear = new HudIcon(HudIconKind.Gear, 20f) { Color = HudColors.Accent };
            head.Add(gear);
            UiKit.Text("Settings", "set-rail__title", head);
            for (int i = 0; i < Tabs.Length; i++)
            {
                string id = Tabs[i];
                if (id == "run" && !inRun) continue;
                var b = new UiButton(TabLabels[i], TabIcons[i], 18f, "set-tab");
                b.Clicked += () => SelectTab(id);
                rail.Add(b);
                tabButtons[id] = b;
            }
            UiKit.El("spacer", rail);
            var done = new UiButton("Done", HudIconKind.Check, 18f, "ui-btn--primary set-done");
            done.icon.Color = new Color32(0x17, 0x10, 0x03, 0xff);
            done.Clicked += Close;
            rail.Add(done);

            // ── main: page title + close, scrolling rows ──
            var main = UiKit.El("set-main", panel);
            var bar = UiKit.El("set-main__bar", main);
            pageTitle = UiKit.Text("", "set-main__title", bar);
            UiKit.El("spacer", bar);
            var x = new UiButton(null, HudIconKind.Close, 20f, "ui-icon-btn set-close");
            x.Clicked += Close;
            bar.Add(x);

            scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.AddToClassList("set-scroll");
            scroll.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            scroll.mouseWheelScrollSize = 40f;
            main.Add(scroll);

            if (inRun) BuildRunPage();
            BuildDrivingPage();
            BuildGraphicsPage();
            BuildSoundPage();
            BuildGamePage();
            UiKit.ApplyFont(layer);

            backClose = Close;
            UiBack.Push(backClose);
            SelectTab(inRun ? "run" : "driving");
        }

        public bool IsOpen => !closed;

        public void Close()
        {
            if (closed) return;
            closed = true;
            ClosePicker();
            UiBack.Remove(backClose);
            Validate(settings);
            Save();
            layer.RemoveFromHierarchy();
            if (Current == this) Current = null;
            onClose?.Invoke();
        }

        internal void SelectTab(string id)
        {
            if (!pages.ContainsKey(id)) return;
            CurrentTab = id;
            foreach (var kv in pages) kv.Value.style.display = kv.Key == id ? DisplayStyle.Flex : DisplayStyle.None;
            foreach (var kv in tabButtons) kv.Value.EnableInClassList("is-current", kv.Key == id);
            int i = Array.IndexOf(Tabs, id);
            UiKit.SetText(pageTitle, i >= 0 ? TabLabels[i] : "");
            scroll.scrollOffset = Vector2.zero;
        }

        private static void Save() => GameManager.Instance?.SaveSettings();

        // ───────────────────────── pages

        private VisualElement Page(string id)
        {
            var p = UiKit.El("set-page", scroll);
            pages[id] = p;
            return p;
        }

        private void BuildRunPage()
        {
            var p = Page("run");
            SegRow(p, "Time of day", TimeOpts, settings.timeOfDay, v =>
            {
                settings.timeOfDay = v;
                ApplyConditions();
            }, true);
            SegRow(p, "Weather", WeatherOpts, settings.weather, v =>
            {
                settings.weather = v;
                ApplyConditions();
            }, true);

            var locos = new List<UiOption>();
            foreach (var l in ConfigLoader.Locomotives)
                if (!l.standIn || l.id == settings.locomotive) // web pickableLocos: stand-ins only with their model
                    locos.Add(new UiOption(l.id, string.IsNullOrEmpty(l.label) ? l.id : l.label));
            refreshLoco = PickerRow(p, "Locomotive", "The loco you drive.", locos.ToArray(), () => settings.locomotive, v =>
            {
                settings.locomotive = v;
                Pair(true);
            });

            var consists = new List<UiOption>();
            foreach (var c in ConfigLoader.Consists)
                consists.Add(new UiOption(c.id, ConsistLabel(c.id), !string.IsNullOrEmpty(c.rearCab) ? $"{c.count + 2} cars" : c.passenger ? "Passenger" : "Goods"));
            refreshConsist = PickerRow(p, "Coaches", "What the loco hauls.", consists.ToArray(), () => settings.coachLivery, v =>
            {
                settings.coachLivery = v;
                Pair(false);
            });
            var (_, lenBox, _) = Row(p, "Train length", "Number of coaches or wagons.");
            stepper = new RakeStepper(settings);
            stepper.Changed += Save;
            lenBox.Add(stepper);
            Note(p, "Time of day and weather change now. A new loco or rake is built when the run restarts.");
        }

        private RakeStepper stepper;

        /// <summary>Web pairTrain: a trainset runs only with its own cars; the other row's button follows.</summary>
        private void Pair(bool locoChanged)
        {
            string l0 = settings.locomotive, c0 = settings.coachLivery;
            ConfigLoader.PairTrain(ref settings.locomotive, ref settings.coachLivery, locoChanged);
            stepper?.Refresh();
            if (l0 != settings.locomotive) refreshLoco?.Invoke();
            if (c0 != settings.coachLivery) refreshConsist?.Invoke();
        }
        private Action refreshLoco, refreshConsist;

        private void BuildDrivingPage()
        {
            var p = Page("driving");
            SegRow(p, "Difficulty", DifficultyOpts, settings.difficulty, v =>
            {
                settings.difficulty = v;
                RefreshKavachLabel();
            }, true);
            kavachSeg = SegRow(p, "Kavach (ATP)", KavachOpts(), settings.kavach, v => settings.kavach = v, true);
            SegRow(p, "Incidents", IncidentOpts, settings.incidents, v => settings.incidents = v, true);
            if (inRun) Note(p, "Difficulty, Kavach and incidents apply from the next run.");
        }

        private Segmented kavachSeg;

        private UiOption[] KavachOpts()
        {
            bool on = ConfigLoader.DifficultyFor(settings.difficulty).kavach;
            return new[]
            {
                new UiOption("auto", on ? "Auto (on)" : "Auto (off)", $"Follows the difficulty: {(on ? "on" : "off")} on {DifficultyLabel(settings.difficulty)}. Kavach warns, then brakes before a red signal or an overspeed."),
                new UiOption("on", "Always on", "Kavach watches every run: it warns, then brakes for you."),
                new UiOption("off", "Off", "Purist: no automatic protection."),
            };
        }

        private void RefreshKavachLabel()
        {
            if (kavachSeg == null) return;
            // rebuild the segment labels (the "Auto (on/off)" text follows the difficulty)
            var row = kavachSeg.parent;
            var opts = KavachOpts();
            var seg = new Segmented(opts, settings.kavach);
            seg.AddToClassList("set-row__ctl");
            seg.name = kavachSeg.name;
            var sub = row.parent.Q<Label>(className: "set-row__sub");
            seg.Changed += v => { settings.kavach = v; if (sub != null) UiKit.SetText(sub, Sub(opts, v)); Save(); };
            int i = row.IndexOf(kavachSeg);
            row.Remove(kavachSeg);
            row.Insert(i, seg);
            kavachSeg = seg;
            if (sub != null) UiKit.SetText(sub, Sub(opts, settings.kavach));
            UiKit.ApplyFont(seg);
        }

        private void BuildGraphicsPage()
        {
            var p = Page("graphics");
            var q = (UiOption[])QualityOpts.Clone();
            q[0].sub = AdaptiveQuality.IsAuto
                ? $"Keeps 60 FPS by itself: lowers resolution, then detail, when the phone is slow. Now {QualityTier.Describe()}."
                : $"Keeps 60 FPS by itself. Picked for this phone: {QualityTier.Current}.";
            SegRow(p, "Graphics quality", q, settings.quality, v => { settings.quality = v; AdaptiveQuality.SetQuality(v); }, true);
            SegRow(p, "Scenery", SceneryOpts, settings.scenery, v => settings.scenery = v, true);
            SegRow(p, "Show FPS", OnOff, settings.showFps ? "on" : "off", v => settings.showFps = v == "on", false,
                "Frame rate, quality and resolution in the corner while driving.");
            Note(p, inRun ? "Quality changes at once; view distance and scenery from the next run."
                          : "Quality changes at once; view distance and scenery when a run starts.");
        }

        private void BuildSoundPage()
        {
            var p = Page("sound");
            VolumeRow(p);
            SegRow(p, "Sound", new[] { new UiOption("on", "On"), new UiOption("muted", "Muted") }, settings.muted ? "muted" : "on",
                v => settings.muted = v == "muted", false, "Mute every sound at once.");

            var horns = new List<UiOption> { new UiOption("auto", "Locomotive's own horns") };
            foreach (var h in HornList()) horns.Add(h);
            PickerRow(p, "Horn", "The horn you sound with HORN.", horns.ToArray(), () => string.IsNullOrEmpty(settings.horn) ? "auto" : settings.horn, v =>
            {
                settings.horn = v;
                // web: preloadHorn(horn === 'auto' ? LOCOMOTIVES[loco].horn : horn) — every loco's own horn is null
                AudioEngine.Instance?.PreloadHorn(v == "auto" ? null : v);
            });
            SegRow(p, "Background sounds", AmbienceOpts, settings.ambience, v => settings.ambience = v, true);
            SegRow(p, "Spoken announcements", OnOff, settings.spokenAnnouncements ? "on" : "off", v => settings.spokenAnnouncements = v == "on", false,
                "\"Yatrigan kripya dhyan dein...\" at halts, Hindi + English (needs a text-to-speech voice on the phone).");
        }

        private void BuildGamePage()
        {
            var p = Page("game");
            SegRow(p, "Controls", HandOpts, settings.controls, v => settings.controls = v, true);
            SegRow(p, "Haptics", OnOff, settings.haptics ? "on" : "off", v =>
            {
                settings.haptics = v == "on";
                if (settings.haptics) HapticFeedback.Play(HapticPattern.UiTick);
            }, false, "A light tick on lever detents and the emergency brake.");
            SegRow(p, "Language", LanguageOpts, "en", v => settings.language = v, true);
        }

        /// <summary>The player horns (web: horns.json without the distant ones), from the engine or the manifest.</summary>
        private static List<UiOption> HornList()
        {
            var list = new List<UiOption>();
            var eng = AudioEngine.Instance;
            if (eng != null && eng.HornIndex != null && eng.HornIndex.Count > 0)
            {
                foreach (var h in eng.HornIndex)
                    if (!h.Distant) list.Add(new UiOption(h.id, string.IsNullOrEmpty(h.label) ? h.id : h.label));
                return list;
            }
            var m = AudioManifest.Load();
            if (m?.Horns != null)
                foreach (var h in m.Horns)
                    if (h.IsPlayer)
                        list.Add(new UiOption(h.id, !string.IsNullOrEmpty(h.label) ? h.label : $"Horn · {h.tone}".Trim()));
            return list;
        }

        private void ApplyConditions()
        {
            var atm = UnityEngine.Object.FindAnyObjectByType<Atmosphere>();
            if (atm != null) atm.SetConditions(settings.timeOfDay, settings.weather);
        }

        // ───────────────────────── rows

        private static string Sub(UiOption[] opts, string v)
        {
            foreach (var o in opts) if (o.value == v) return o.sub ?? "";
            return "";
        }

        private (VisualElement row, VisualElement ctl, Label sub) Row(VisualElement page, string label, string sub)
        {
            var row = UiKit.El("set-row", page);
            var text = UiKit.El("set-row__text", row);
            UiKit.Text(label, "set-row__label", text);
            var subL = UiKit.Text(sub ?? "", "set-row__sub", text);
            subL.style.display = string.IsNullOrEmpty(sub) ? DisplayStyle.None : DisplayStyle.Flex;
            var ctl = UiKit.El("set-row__ctl-box", row);
            return (row, ctl, subL);
        }

        /// <summary>A row with a segmented control. subFromOption: the line under the label describes the chosen
        /// option; otherwise fixedSub is shown.</summary>
        private Segmented SegRow(VisualElement page, string label, UiOption[] opts, string value, Action<string> set,
            bool subFromOption, string fixedSub = null)
        {
            var (row, box, sub) = Row(page, label, subFromOption ? Sub(opts, value) : fixedSub);
            var seg = new Segmented(opts, value);
            seg.AddToClassList("set-row__ctl");
            seg.name = "seg-" + label;
            seg.Changed += v =>
            {
                set(v);
                if (subFromOption)
                {
                    string s = Sub(opts, v);
                    UiKit.SetText(sub, s);
                    sub.style.display = string.IsNullOrEmpty(s) ? DisplayStyle.None : DisplayStyle.Flex;
                }
                Save();
            };
            box.Add(seg);
            return seg;
        }

        /// <summary>A row showing the current choice; tapping it opens a list sheet.</summary>
        private Action PickerRow(VisualElement page, string label, string sub, UiOption[] opts, Func<string> get, Action<string> set)
        {
            var (row, box, _) = Row(page, label, sub);
            var btn = new UiButton(LabelOf(opts, get()), HudIconKind.Chevron, 16f, "set-pick-btn");
            // label first, chevron at the end
            btn.icon.BringToFront();
            btn.Clicked += () => OpenPicker(label, opts, get(), v =>
            {
                set(v);
                UiKit.SetText(btn.label, LabelOf(opts, v));
                Save();
            });
            box.Add(btn);
            return () => UiKit.SetText(btn.label, LabelOf(opts, get())); // refresh when another row changed it
        }

        private static string LabelOf(UiOption[] opts, string v)
        {
            foreach (var o in opts) if (o.value == v) return o.label;
            return v ?? "";
        }

        private void Note(VisualElement page, string text) => UiKit.Text(text, "ui-note set-note", page);

        /// <summary>Volume: ten rising bars (tap one to set 10-100 %), a mute-free 0 % by tapping the first bar
        /// again, and the percentage.</summary>
        private void VolumeRow(VisualElement page)
        {
            var (row, box, _) = Row(page, "Volume", "Tap a bar to set the volume.");
            var meter = UiKit.El("set-vol", box);
            var bars = new UiButton[10];
            Label pct = null;
            void Show()
            {
                int lit = Mathf.RoundToInt(settings.volume * 10f);
                for (int i = 0; i < 10; i++) bars[i].EnableInClassList("is-lit", i < lit);
                UiKit.SetText(pct, HudText.Int(Mathf.RoundToInt(settings.volume * 100f)) + "%");
            }
            for (int i = 0; i < 10; i++)
            {
                int k = i;
                var b = new UiButton(null, HudIconKind.None, 0f, "set-vol__hit");
                var bar = UiKit.El("set-vol__bar", b);
                bar.style.height = 10f + 2.6f * i;
                b.Clicked += () =>
                {
                    float v = (k + 1) / 10f;
                    if (k == 0 && Mathf.Abs(settings.volume - 0.1f) < 0.01f) v = 0f; // tap the first bar again: silent
                    settings.volume = v;
                    Show();
                    Save();
                };
                bars[i] = b;
                meter.Add(b);
            }
            pct = UiKit.Text("", "set-vol__pct", meter);
            Show();
        }

        // ───────────────────────── picker sheet

        private void OpenPicker(string title, UiOption[] opts, string value, Action<string> pick)
        {
            ClosePicker();
            picker = UiKit.El("set-picker", layer);
            picker.pickingMode = PickingMode.Position;
            UiKit.Scrim(picker, "ui-scrim", ClosePicker);
            var safe = UiKit.SafeArea(picker, "set-picker-safe");
            var sheet = UiKit.El("ui-sheet set-picker__sheet", safe);
            sheet.pickingMode = PickingMode.Position;
            var bar = UiKit.El("set-main__bar", sheet);
            UiKit.Text(title, "set-main__title", bar);
            UiKit.El("spacer", bar);
            var x = new UiButton(null, HudIconKind.Close, 20f, "ui-icon-btn set-close");
            x.Clicked += ClosePicker;
            bar.Add(x);
            var list = new ScrollView(ScrollViewMode.Vertical);
            list.AddToClassList("set-picker__list");
            list.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            list.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            list.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            sheet.Add(list);
            UiButton current = null;
            foreach (var o in opts)
            {
                var item = new UiButton(null, HudIconKind.None, 0f, "set-pick-item");
                var col = UiKit.El("set-pick-item__text", item);
                UiKit.Text(o.label, "set-pick-item__label", col);
                if (!string.IsNullOrEmpty(o.sub)) UiKit.Text(o.sub, "set-pick-item__sub", col);
                var check = new HudIcon(HudIconKind.Check, 18f) { Color = HudColors.Accent };
                check.style.visibility = o.value == value ? Visibility.Visible : Visibility.Hidden;
                item.Add(check);
                item.EnableInClassList("is-current", o.value == value);
                item.Disabled = o.disabled;
                string v = o.value;
                item.Clicked += () => { pick(v); ClosePicker(); };
                list.Add(item);
                if (o.value == value) current = item;
            }
            UiKit.ApplyFont(picker);
            pickerClose = ClosePicker;
            UiBack.Push(pickerClose);
            if (current != null) list.schedule.Execute(() => list.ScrollTo(current));
        }

        private void ClosePicker()
        {
            if (picker == null) return;
            UiBack.Remove(pickerClose);
            picker.RemoveFromHierarchy();
            picker = null;
        }

        /// <summary>Self-test: the segmented control of a row by its label.</summary>
        internal Segmented FindSeg(string label) => layer.Q<Segmented>("seg-" + label);
    }
}
