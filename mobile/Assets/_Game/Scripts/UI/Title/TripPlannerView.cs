// TripPlannerView — after From + To (mobile/CLAUDE.md §6.2 "Trip Planner"; web NetworkMap.jsx itinerary):
//
//   [‹]  New Delhi → Chennai Central            10 legs · 2,181 km · ~3 h 30 min
//   ┌──── legs (scroll) ─────────────────────┐ ┌──── setup ───────────────────┐
//   │ 06:00 ① New Delhi → Agra Cantt  195 km │ │ [ Drive all | Highlights ★ 5 ]│
//   │        ★ Leaving New Delhi       ~18 m │ │ LOCOMOTIVE  [WAP-7][WAG-9]…  │
//   │ 09:08 ② Agra Cantt → Jhansi …          │ │ RAKE        [Red-grey LHB]…  │
//   │ …                                      │ │ DIFFICULTY  [Trainee|Pilot|…]│
//   └────────────────────────────────────────┘ │ Departs Day 1 · 06:00         │
//                                              │ [        START TRIP ▶       ]│
//
// Each leg shows the trip clock when it starts (web trip.js: 62 km/h real average, 06:00 departure; riding a leg
// moves the clock as much as driving it). Highlights mode (web: trips.start(plan, { highlights: true })) drives
// only the ★ legs (ghats, tunnels, long bridges, leaving / arriving / connecting) and rides the rest.

using BharatRailSim.Core;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Title
{
    public sealed class TripPlannerView
    {
        public readonly VisualElement Root;
        private readonly ScreenHost host;
        private readonly PlannedTrip trip;
        private readonly VisualElement[] legRows;
        internal readonly Segmented mode;
        internal readonly TrainSetupPanel setup;
        internal readonly UiButton startButton;
        private readonly Label modeNote;
        private readonly Label departText;
        private readonly TIconEl departIcon;
        internal ScrollView setupScroll;
        private float DepartMin => NetworkTripManager.DepartureFor(setup.Time);
        internal readonly ScrollView legList;
        private bool highlights;

        public TripPlannerView(ScreenHost host, PlannedTrip trip)
        {
            this.host = host;
            this.trip = trip;
            var settings = host.Gm.State.settings;
            Root = TitleUi.El("tt-page");

            // ── top bar
            var top = TitleUi.El("tt-topbar", Root);
            TitleUi.Button(null, TIcon.Back, "ui-icon-btn tt-back", host.BackToHome, top, 22f);
            var titles = TitleUi.El("tt-topbar__titles", top);
            TitleUi.Text(trip.legs.Count > 1 ? "PLAN YOUR TRIP" : "ONE-LEG TRIP", "ui-eyebrow", titles);
            TitleUi.Text($"{TitleUi.Hub(trip.fromHub)} → {TitleUi.Hub(trip.toHub)}", "tt-topbar__title", titles);
            var stats = TitleUi.El("tt-topbar__stats", top);
            TopStat(stats, trip.legs.Count.ToString(), trip.legs.Count == 1 ? "leg" : "legs");
            TopStat(stats, TitleUi.Km(trip.realKm), "real distance");
            TopStat(stats, "~" + TitleUi.Minutes(trip.minutes), "driving");

            var body = TitleUi.El("tt-page__body", Root);

            // ── legs
            var left = TitleUi.El("tt-page__left", body);
            legList = new ScrollView(ScrollViewMode.Vertical);
            legList.AddToClassList("tt-legs");
            legList.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            legList.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            left.Add(legList);
            legRows = new VisualElement[trip.legs.Count];
            for (int i = 0; i < trip.legs.Count; i++)
            {
                var l = trip.legs[i];
                if (!string.IsNullOrEmpty(l.viaHub))
                {
                    var via = TitleUi.El("tt-leg-via", legList.contentContainer);
                    TitleUi.Text($"Connect at {TitleUi.Hub(l.viaHub)}", "tt-leg-via__text", via);
                }
                legRows[i] = LegRow(l, i);
                legList.Add(legRows[i]);
            }
            var foot = TitleUi.El("tt-legs__foot", legList.contentContainer);
            TitleUi.Text("Each leg is the real line condensed about 1:10, with its real stations, line speeds, rivers and ghats.",
                "ui-note", foot);

            // ── setup
            var right = TitleUi.El("tt-page__right", body);
            int hl = 0;
            float hlMin = 0f;
            foreach (var l in trip.legs) if (l.isHighlight) { hl++; hlMin += l.minutes; }
            var modeOpts = new[]
            {
                new UiOption("all", "Drive all"),
                new UiOption("highlights", $"Highlights ({hl})", disabled: hl >= trip.legs.Count),
            };
            mode = new Segmented(modeOpts, "all");
            mode.AddToClassList("tt-seg");
            mode.Changed += v => { highlights = v == "highlights"; ApplyMode(); };
            right.Add(mode);
            modeNote = TitleUi.Text("", "ui-note tt-mode-note", right);

            var scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.AddToClassList("tt-setup-scroll");
            scroll.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            right.Add(scroll);
            setupScroll = scroll;
            setup = new TrainSetupPanel(settings, TrainSetupPanel.Mode.Trip);
            scroll.Add(setup.Root);
            setup.RevealChoices();
            setup.TimeChanged += _ => RebuildClocks();

            var depart = TitleUi.El("tt-depart", right);
            departIcon = TitleUi.Icon(TIcon.Sunrise, 16f, TitleDraw.TimeColor("morning"), depart);
            departText = TitleUi.Text("", "tt-depart__text", depart);

            startButton = TitleUi.Button(trip.legs.Count > 1 ? "Start trip" : "Drive", TIcon.Play, "ui-btn--primary tt-start", Start, right, 18f, TitleColors.Dark);
            if (NetworkPersistence.CurrentTrip != null)
                TitleUi.Text("Starting replaces the trip in progress.", "ui-note tt-center tt-start-note", right);
            ApplyMode();
            RebuildClocks();
        }

        /// <summary>Each leg's start on the trip clock (and its time-of-day icon) for the chosen departure.</summary>
        private void RebuildClocks()
        {
            float dep = DepartMin;
            for (int i = 0; i < legRows.Length; i++)
            {
                var when = legRows[i].Q("when");
                when.Clear();
                float clock = NetworkTripManager.ClockAtLegStart(trip, i, dep);
                string tod = NetworkTripManager.TimeOfDayAt(clock);
                TitleUi.Text(HourMin(clock), "tt-leg__clock", when);
                TitleUi.Icon(TitleDraw.TimeIcon(tod), 14f, TitleDraw.TimeColor(tod), when);
                if (clock >= 1440f) TitleUi.Text("Day " + (int)(clock / 1440f + 1f), "tt-leg__day", when);
                UiKit.ApplyFont(when);
            }
            string t0 = NetworkTripManager.TimeOfDayAt(dep);
            departIcon.Set(TitleDraw.TimeIcon(t0), TitleDraw.TimeColor(t0));
            string night = NetworkTripManager.NightFallsAt(trip, dep);
            UiKit.SetText(departText, "Departs " + NetworkTripManager.FormatClock(dep) +
                                      (night != null ? $" · night falls near {TitleUi.Hub(night)}" : ""));
        }

        private static void TopStat(VisualElement parent, string value, string label)
        {
            var s = TitleUi.El("tt-topstat", parent);
            TitleUi.Text(value, "tt-topstat__value", s);
            TitleUi.Text(label, "tt-topstat__label", s);
        }

        private VisualElement LegRow(PlannedLeg l, int i)
        {
            var row = TitleUi.El("tt-leg");
            var when = TitleUi.El("tt-leg__when", row);
            when.name = "when";

            var stripe = TitleUi.El("tt-leg__stripe", row);
            stripe.style.backgroundColor = TitleColors.Corridor(l.corridorId);
            var num = TitleUi.El("tt-leg__num", row);
            TitleUi.Text((i + 1).ToString(), "tt-leg__numtext", num);

            var main = TitleUi.El("tt-leg__main", row);
            TitleUi.Text($"{TitleUi.Hub(l.fromHub)} → {TitleUi.Hub(l.toHub)}", "tt-leg__name", main);
            var sub = TitleUi.El("tt-leg__subrow", main);
            if (l.isHighlight)
            {
                TitleUi.Icon(TIcon.Star, 12f, TitleColors.Saffron, sub);
                TitleUi.Text(l.highlight, "tt-leg__hl", sub);
            }
            else TitleUi.Text(TitleUi.CorridorName(l.corridorId), "tt-leg__corridor", sub);

            var meta = TitleUi.El("tt-leg__meta", row);
            TitleUi.Text(TitleUi.Km(l.realKm), "tt-leg__km", meta);
            TitleUi.Text($"~{Mathf.RoundToInt(l.minutes)} min", "tt-leg__min", meta);
            if (NetworkPersistence.DrivenEither(l.fromHub, l.toHub))
                TitleUi.Icon(TIcon.Check, 14f, TitleColors.Green, meta, "tt-leg__driven");
            var ride = TitleUi.El("tt-leg__ride", row);
            TitleUi.Icon(TIcon.Seat, 14f, TitleColors.Muted, ride);
            TitleUi.Text("ride", "tt-leg__ridetext", ride);
            return row;
        }

        private static string HourMin(float clockMin)
        {
            int m = Mathf.RoundToInt(clockMin % 1440f);
            return $"{m / 60 % 24:00}:{m % 60:00}";
        }

        private void ApplyMode()
        {
            int driven = 0;
            float min = 0f;
            for (int i = 0; i < trip.legs.Count; i++)
            {
                bool ridden = highlights && !trip.legs[i].isHighlight;
                legRows[i].EnableInClassList("is-ridden", ridden);
                if (!ridden) { driven++; min += trip.legs[i].minutes; }
            }
            UiKit.SetText(modeNote, highlights
                ? $"Drive the {driven} starred legs (~{TitleUi.Minutes(min)}), ride the rest as a passenger."
                : $"Drive every leg, ~{TitleUi.Minutes(min)} at the controls. Save and resume any time.");
        }

        public void Start()
        {
            var gm = host.Gm;
            gm.SaveSettings();
            gm.StartNetworkTrip(trip, highlights, DepartMin);
        }

        /// <summary>Self-test: switch the mode as a tap would.</summary>
        internal void SetHighlights(bool on) => mode.SimulatePick(on ? "highlights" : "all");
    }
}
