// TrainSetupPanel — everything the player picks before a drive, shared by the trip planner and quick play (web
// StartScreen / RouteDetail + the Dispatch settings): locomotive, rake (coaches + livery swatch), difficulty (with
// the web's one-line blurb), Kavach, time of day and weather. Values come from the exported web config
// (ConfigLoader: LOCOMOTIVES with stand-ins hidden as the web's pickableLocos does, CONSISTS labels + LIVERIES
// colours, DIFFICULTY labels + blurbs; time-of-day and weather names = web environment.js). Picks go to
// GameState.settings and are saved with them (brs-settings), so the next drive starts from the last choices.
//
// Time of day: in quick play it is the leg's lighting (settings.timeOfDay). In a trip it is the departure: the trip
// clock then moves on leg by leg as on the web (SetupPrefs.TripDepart, remembered separately because every trip leg
// writes its own time into settings.timeOfDay, as the web's driveNetworkLeg does).

using System;
using System.Collections.Generic;
using BharatRailSim.Core;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Title
{
    /// <summary>Choices remembered outside GameSettings (PlayerPrefs).</summary>
    public static class SetupPrefs
    {
        private const string QuickKey = "brs-quick-time", DepartKey = "brs-trip-depart";

        /// <summary>Quick play's time of day (a trip leg overwrites settings.timeOfDay with the trip clock's).</summary>
        public static string QuickTime
        {
            get => Valid(PlayerPrefs.GetString(QuickKey, ""), "noon");
            set { PlayerPrefs.SetString(QuickKey, value); PlayerPrefs.Save(); }
        }

        /// <summary>The time of day a new trip departs (web: always morning, 06:00).</summary>
        public static string TripDepart
        {
            get => Valid(PlayerPrefs.GetString(DepartKey, ""), "morning");
            set { PlayerPrefs.SetString(DepartKey, value); PlayerPrefs.Save(); }
        }

        private static string Valid(string v, string fallback) => Array.IndexOf(TrainSetupPanel.TimeKeys, v) >= 0 ? v : fallback;
    }

    public sealed class TrainSetupPanel
    {
        public enum Mode { QuickPlay, Trip }

        public readonly VisualElement Root;
        private readonly GameSettings settings;
        private readonly Mode mode;
        private readonly List<(string id, UiButton b)> locoChips = new List<(string, UiButton)>();
        private readonly List<(string id, UiButton b)> rakeChips = new List<(string, UiButton)>();
        private readonly Label blurb, locoSub, rakeSub, kavachSub, timeSub, weatherSub;
        internal readonly Segmented difficulty, timeOfDay, weather;
        internal Segmented kavach;
        private readonly VisualElement kavachRow;
        internal readonly ScrollView locoRow, rakeRow;
        internal readonly RakeStepper stepper;
        private readonly Label lengthSub;

        /// <summary>The time of day changed (the planner redraws its clocks).</summary>
        public event Action<string> TimeChanged;

        public static readonly string[] TimeKeys = { "morning", "noon", "evening", "night" };

        // web environment.js WEATHER (+ what each does in the game)
        private static readonly UiOption[] WeatherOpts =
        {
            new UiOption("clear", "Clear", "Clear skies"),
            new UiOption("fog", "Fog", "Dense fog: trains are limited to 75 km/h"),
            new UiOption("rain", "Rain", "Monsoon rain: wet rail, watch for wheel slip"),
            new UiOption("changing", "Changing", "The weather changes along the way"),
        };

        public string Time => timeOfDay.Value;

        public TrainSetupPanel(GameSettings settings, Mode mode)
        {
            this.settings = settings;
            this.mode = mode;
            Root = TitleUi.El("tt-setup");

            // ── locomotive
            locoSub = Head("LOCOMOTIVE");
            locoRow = Row();
            foreach (var l in ConfigLoader.Locomotives)
            {
                if (l.standIn) continue; // web pickableLocos: stand-in bodies (no licensed model yet) stay hidden
                string id = l.id;
                var b = TitleUi.Button(LocoName(l.label), TIcon.None, "tt-chip", () => PickLoco(id), locoRow);
                if (l.isNew) TitleUi.Text("NEW", "ui-new", b);
                locoChips.Add((id, b));
            }
            Root.Add(locoRow);

            // ── rake
            rakeSub = Head("COACHES & LIVERY");
            rakeRow = Row();
            foreach (var c in ConfigLoader.Consists)
            {
                string id = c.id;
                var b = TitleUi.Button(null, TIcon.None, "tt-chip tt-chip--rake", () => PickRake(id), rakeRow);
                var sw = TitleUi.El("tt-chip__swatch", b);
                var grey = new Color(0.5f, 0.45f, 0.4f, 1f); // wagons: no livery
                sw.style.backgroundColor = TitleColors.Hex(c.paint, grey);
                var band = TitleUi.El("tt-chip__band", sw);
                band.style.backgroundColor = TitleColors.Hex(c.paint2, TitleColors.Hex(c.paint, grey));
                TitleUi.Text(RakeName(c.label ?? id), "tt-chip__text", b);
                if (c.isNew) TitleUi.Text("NEW", "ui-new", b);
                rakeChips.Add((id, b));
            }
            Root.Add(rakeRow);

            // ── train length (web RakeLengthStepper)
            lengthSub = Head("TRAIN LENGTH");
            stepper = new RakeStepper(settings);
            stepper.Changed += Sync;
            Root.Add(stepper);

            // ── difficulty
            Head("DIFFICULTY").RemoveFromHierarchy();
            var opts = new List<UiOption>();
            foreach (var d in ConfigLoader.Difficulties) opts.Add(new UiOption(d.id, d.label));
            if (opts.Count == 0) { opts.Add(new UiOption("trainee", "Trainee")); opts.Add(new UiOption("pilot", "Loco Pilot")); opts.Add(new UiOption("realistic", "Realistic")); }
            difficulty = new Segmented(opts.ToArray(), settings.difficulty);
            difficulty.AddToClassList("tt-seg");
            difficulty.Changed += v => { settings.difficulty = v; RebuildKavach(); Sync(); };
            Root.Add(difficulty);
            blurb = TitleUi.Text("", "ui-note tt-setup__blurb", Root);

            // ── Kavach
            kavachSub = Head("KAVACH");
            kavachRow = TitleUi.El("tt-setup__segwrap", Root);
            RebuildKavach();

            // ── time of day
            timeSub = Head(mode == Mode.Trip ? "DEPARTURE" : "TIME OF DAY");
            var tOpts = new UiOption[TimeKeys.Length];
            for (int i = 0; i < TimeKeys.Length; i++) tOpts[i] = new UiOption(TimeKeys[i], TitleUi.TimeName(TimeKeys[i]));
            string t0 = mode == Mode.Trip ? SetupPrefs.TripDepart : SetupPrefs.QuickTime;
            timeOfDay = new Segmented(tOpts, t0);
            timeOfDay.AddToClassList("tt-seg");
            timeOfDay.Changed += v =>
            {
                if (mode == Mode.Trip) SetupPrefs.TripDepart = v;
                else { SetupPrefs.QuickTime = v; settings.timeOfDay = v; }
                Sync();
                TimeChanged?.Invoke(v);
            };
            if (mode == Mode.QuickPlay) settings.timeOfDay = t0;
            Root.Add(timeOfDay);

            // ── weather
            weatherSub = Head("WEATHER");
            if (Array.FindIndex(WeatherOpts, o => o.value == settings.weather) < 0) settings.weather = "clear";
            weather = new Segmented(WeatherOpts, settings.weather);
            weather.AddToClassList("tt-seg");
            weather.Changed += v => { settings.weather = v; Sync(); };
            Root.Add(weather);

            Sync();
        }

        private Label Head(string title)
        {
            var h = TitleUi.El("tt-setup__head", Root);
            TitleUi.Text(title, "tt-setup__label", h);
            return TitleUi.Text("", "tt-setup__value", h);
        }

        private static ScrollView Row()
        {
            var sv = new ScrollView(ScrollViewMode.Horizontal);
            sv.AddToClassList("tt-chiprow");
            sv.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            sv.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            sv.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            return sv;
        }

        private void RebuildKavach()
        {
            bool on = ConfigLoader.DifficultyFor(settings.difficulty).kavach;
            var opts = new[]
            {
                new UiOption("auto", on ? "Auto (on)" : "Auto (off)", $"Follows the difficulty: {(on ? "on" : "off")} on {DifficultyName(settings.difficulty)}"),
                new UiOption("on", "Always on", "Warns, then brakes before a red signal or overspeed"),
                new UiOption("off", "Off", "Purist: no automatic protection"),
            };
            if (settings.kavach != "on" && settings.kavach != "off") settings.kavach = "auto";
            kavachRow.Clear();
            kavach = new Segmented(opts, settings.kavach);
            kavach.AddToClassList("tt-seg");
            kavach.Changed += v => { settings.kavach = v; Sync(); };
            kavachRow.Add(kavach);
            UiKit.ApplyFont(kavachRow);
        }

        private static string DifficultyName(string id)
        {
            foreach (var d in ConfigLoader.Difficulties) if (d.id == id) return d.label;
            return id;
        }

        /// <summary>"WAP-7 · passenger" -> "WAP-7".</summary>
        public static string LocoName(string label)
        {
            if (string.IsNullOrEmpty(label)) return "";
            int i = label.IndexOf(" ·", StringComparison.Ordinal);
            return i > 0 ? label.Substring(0, i) : label;
        }

        public static string LocoRole(string label)
        {
            if (string.IsNullOrEmpty(label)) return "";
            int i = label.IndexOf("· ", StringComparison.Ordinal);
            return i > 0 ? label.Substring(i + 2) : "";
        }

        /// <summary>"Red-grey LHB (standard)" -> "Red-grey LHB"; "Freight: BOXN coal wagons + BVZI brake van" -> "BOXN coal wagons".</summary>
        public static string RakeName(string label)
        {
            if (string.IsNullOrEmpty(label)) return "";
            string s = label;
            if (s.StartsWith("Freight: ", StringComparison.Ordinal)) s = s.Substring(9);
            int p = s.IndexOf(" (", StringComparison.Ordinal);
            if (p > 0) s = s.Substring(0, p);
            int plus = s.IndexOf(" + ", StringComparison.Ordinal);
            if (plus > 0) s = s.Substring(0, plus);
            return s;
        }

        private void PickLoco(string id) 
        {
            settings.locomotive = id;
            ConfigLoader.PairTrain(ref settings.locomotive, ref settings.coachLivery, true); // a trainset brings its own cars
            Sync();
            ScrollTo(locoRow, locoChips, settings.locomotive);
            ScrollTo(rakeRow, rakeChips, settings.coachLivery);
        }
        private void PickRake(string id) 
        {
            settings.coachLivery = id;
            ConfigLoader.PairTrain(ref settings.locomotive, ref settings.coachLivery, false);
            Sync();
            ScrollTo(locoRow, locoChips, settings.locomotive);
            ScrollTo(rakeRow, rakeChips, settings.coachLivery);
        }

        private static void ScrollTo(ScrollView sv, List<(string id, UiButton b)> chips, string id)
        {
            foreach (var c in chips) if (c.id == id) { sv.ScrollTo(c.b); break; }
        }

        /// <summary>Show the current settings (after Settings changed them, or a pick).</summary>
        public void Sync()
        {
            bool locoFound = false;
            foreach (var (id, b) in locoChips) { bool on = id == settings.locomotive; b.EnableInClassList("is-current", on); locoFound |= on; }
            if (!locoFound && locoChips.Count > 0) { settings.locomotive = locoChips[0].id; locoChips[0].b.AddToClassList("is-current"); }
            bool rakeFound = false;
            foreach (var (id, b) in rakeChips) { bool on = id == settings.coachLivery; b.EnableInClassList("is-current", on); rakeFound |= on; }
            if (!rakeFound && rakeChips.Count > 0) { settings.coachLivery = rakeChips[0].id; rakeChips[0].b.AddToClassList("is-current"); }
            var loco = ConfigLoader.LocoFor(settings.locomotive);
            UiKit.SetText(locoSub, LocoRole(loco?.label));
            var rake = ConfigLoader.ConsistFor(settings.coachLivery);
            UiKit.SetText(rakeSub, rake == null ? "" : RakeSub(rake));
            stepper.Refresh();
            UiKit.SetText(lengthSub, $"{ConfigLoader.FormationLength(settings.locomotive, settings.coachLivery, ConfigLoader.RakeCount(settings.coachLivery, settings)):0} m");
            difficulty.SetValue(settings.difficulty);
            string b2 = "";
            foreach (var d in ConfigLoader.Difficulties) if (d.id == settings.difficulty) b2 = d.blurb;
            UiKit.SetText(blurb, b2 ?? "");
            kavach?.SetValue(settings.kavach);
            UiKit.SetText(kavachSub, kavach != null ? kavach.Selected.sub ?? "" : "");
            string t = timeOfDay.Value;
            UiKit.SetText(timeSub, mode == Mode.Trip ? "leaves at " + HourMin(NetworkTripManager.DepartureFor(t)) : TimeClock(t));
            weather.SetValue(settings.weather);
            UiKit.SetText(weatherSub, weather.Selected.sub ?? "");
        }

        private static string HourMin(float clockMin)
        {
            int m = Mathf.RoundToInt(clockMin) % 1440;
            return $"{m / 60:00}:{m % 60:00}";
        }

        private static string RakeSub(ConsistJson rake)
        {
            string label = rake.label ?? "";
            int p = label.IndexOf(" (", StringComparison.Ordinal);
            return p > 0 ? label.Substring(p + 2).TrimEnd(')') : rake.passenger ? "passenger" : "goods";
        }

        /// <summary>"Morning · 07:10" -> "at 07:10".</summary>
        private static string TimeClock(string key)
        {
            var p = BharatRailSim.World.EnvironmentModel.TimeOfDay(key);
            if (p == null || string.IsNullOrEmpty(p.label)) return "";
            int i = p.label.IndexOf("· ", StringComparison.Ordinal);
            return i > 0 ? "at " + p.label.Substring(i + 2) : "";
        }

        /// <summary>Scroll the chip rows to the chosen loco and rake once laid out.</summary>
        public void RevealChoices()
        {
            Root.schedule.Execute(() =>
            {
                ScrollTo(locoRow, locoChips, settings.locomotive);
                ScrollTo(rakeRow, rakeChips, settings.coachLivery);
            }).ExecuteLater(50);
        }
    }
}
