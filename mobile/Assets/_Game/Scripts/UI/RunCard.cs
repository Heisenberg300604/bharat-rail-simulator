// RunCard — the end-of-run report (web JourneyComplete.jsx), written like a loco pilot's memo: score and grade,
// punctuality at every halt, stopping accuracy, speed discipline, safety, incidents, passenger comfort and
// energy, compared with the player's own records (RunRecords). Shown by the driving HUD when the run ends
// (GameState.OnJourneyComplete).
//
//   Next leg       only in a Bharat Network trip with a leg left, and only if the run did not fail
//                  (Finish trip after the last leg): GameManager.CompleteLeg() -> the leg interlude
//   Drive again    the same leg from the start (GameManager.RetryLeg)
//   Title          GameManager.QuitToTitle (a trip in progress stays saved)
// The trip itself has already moved on when the card shows (GameManager.HandleJourneyComplete, as the web's
// completeJourney); the card reads GameManager.LastOutcome for it.
//
// Landscape: header (title + big score) on top, the sections in a scroll view, the buttons along the bottom with
// the main one at the right (thumb). RunCardData.FromRun records the run once; RunCardData.Sample is for the
// self-test.

using System;
using System.Collections.Generic;
using BharatRailSim.Core;
using BharatRailSim.Network;
using BharatRailSim.Simulation;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace BharatRailSim.UI
{
    /// <summary>Number formats of the web run card.</summary>
    public static class RunCardText
    {
        /// <summary>web formatTime: m:ss.</summary>
        public static string Time(double sec)
        {
            int s = Mathf.Max(0, (int)Math.Round(sec));
            return $"{s / 60}:{s % 60:00}";
        }

        public static string Cm(double m) => $"{Math.Round(Math.Abs(m) * 100)} cm";

        public static string Grade(int score) =>
            score >= 95 ? "A+" : score >= 85 ? "A" : score >= 70 ? "B" : score >= 50 ? "C" : "D";

        /// <summary>web trip.js formatClock: "Day 1 · 08:15".</summary>
        public static string TripClock(float clockMin)
        {
            int day = Mathf.FloorToInt(clockMin / 1440f) + 1;
            int m = Mathf.RoundToInt(clockMin % 1440f);
            return $"Day {day} · {m / 60:00}:{m % 60:00}";
        }
    }

    /// <summary>Everything the card shows, read once when the run ends.</summary>
    public sealed class RunCardData
    {
        public JourneyResult result;
        public bool failed;
        public string reason;
        public List<IncidentSummary> incidents = new List<IncidentSummary>();
        public string destinationId, destinationName, routeShort, routeName;
        public string loco, consist, difficulty;
        public RunRecordOutcome record;

        // run stats (web summarizeRunStats)
        public float energyKWh, regenKWh, regenShare, distanceM, peakDecel, peakJerk, slipSeconds;
        public string comfort = "—";
        public int spads, emergencies, vcdPenalties, kavachInterventions, guardSignals, guardAcks;

        // Bharat Network trip
        public bool inTrip, tripFinished;
        public string tripName;
        public int nextLegNumber = -1, legCount;
        public string nextFrom, nextTo;
        public string clock = "";

        public bool HasNext => inTrip && nextLegNumber > 0;

        /// <summary>The finished run: reads the result and records it in RunRecords (call once per run).
        /// outcome = GameManager.LastOutcome (trip progress), may be null.</summary>
        public static RunCardData FromRun(GameState st, RouteJson route, JourneyOutcome outcome)
        {
            var run = st.run;
            var d = new RunCardData();
            var res = run?.journey?.result;
            d.result = res ?? new JourneyResult { stops = new List<StopResult>(), stopRating = "—" };
            d.failed = run != null && (run.failed || res == null);
            d.reason = run?.failReason ?? "";
            if (run?.resultIncidents != null) d.incidents.AddRange(run.resultIncidents);
            var cfg = run?.journeyCfg;
            d.destinationId = cfg?.destinationId;
            if (cfg?.stops != null)
                foreach (var s in cfg.stops)
                    if (s.final || s.stationId == d.destinationId) { d.destinationName = s.name; d.destinationId = s.stationId; }
            var meta = route?.meta;
            d.routeShort = meta?.shortName ?? st.routeId ?? "";
            d.routeName = meta?.name ?? "";
            var set = st.settings;
            d.loco = LocoShort(set.locomotive);
            d.consist = SettingsScreen.ConsistLabel(set.coachLivery);
            d.difficulty = SettingsScreen.DifficultyLabel(set.difficulty);

            var rs = run?.stats;
            if (rs != null)
            {
                d.energyKWh = rs.energyKWh; d.regenKWh = rs.regenKWh; d.regenShare = rs.RegenShare; d.distanceM = rs.distanceM;
                d.peakDecel = rs.peakDecel; d.peakJerk = rs.peakJerk; d.slipSeconds = rs.slipSeconds; d.comfort = rs.ComfortRating();
                d.spads = rs.spads; d.emergencies = rs.emergencies; d.vcdPenalties = rs.vcdPenalties;
                d.kavachInterventions = rs.kavachInterventions; d.guardSignals = rs.guardSignals; d.guardAcks = rs.guardAcks;
            }

            if (res != null)
                d.record = RunRecords.RecordRun(RunRecords.KeyFor(st.routeId, set.locomotive, set.coachLivery, set.difficulty),
                    res, d.failed, rs, DateTime.UtcNow);

            if (outcome != null && outcome.isTripLeg)
            {
                d.inTrip = true;
                d.tripName = outcome.tripName;
                if (string.IsNullOrEmpty(d.tripName))
                {
                    var trip = GameManager.Instance != null ? GameManager.Instance.TripManager.currentTrip : null;
                    d.tripName = trip != null ? $"{Hub(trip.fromHub)} → {Hub(trip.toHub)}" : "";
                }
                d.legCount = outcome.legCount;
                d.tripFinished = outcome.tripFinished;
                d.clock = outcome.clock ?? "";
                var next = outcome.nextLeg;
                if (next != null)
                {
                    d.nextLegNumber = next.index + 1;
                    d.nextFrom = Hub(next.fromHub);
                    d.nextTo = Hub(next.toHub);
                }
            }
            return d;
        }

        private static string LocoShort(string id)
        {
            string l = SettingsScreen.LocoLabel(id);
            int k = l.IndexOf(" ·", StringComparison.Ordinal);
            return k > 0 ? l.Substring(0, k) : l;
        }

        public static string Hub(string code)
        {
            var h = IndiaNetwork.GetHub(code);
            return h != null ? (!string.IsNullOrEmpty(h.@short) ? h.@short : h.name) : code;
        }

        /// <summary>A plausible finished run for the screenshot self-test (nothing is recorded).</summary>
        public static RunCardData Sample(bool inTrip)
        {
            var stops = new List<StopResult>
            {
                new StopResult { stationId = "GZB", name = "Ghaziabad", offset = 0.42, late = 0 },
                new StopResult { stationId = "ALJN", name = "Aligarh Jn", offset = -1.8, late = 74 },
                new StopResult { stationId = "MTJ", name = "Mathura Jn", missed = true },
                new StopResult { stationId = "AGC", name = "Agra Cantt", offset = 0.31 },
            };
            var d = new RunCardData
            {
                result = new JourneyResult
                {
                    elapsed = 1104, maxSpeedKmh = 131.4, stopOffset = 0.31, stopRating = "Excellent", overspeedSeconds = 6.2,
                    maxOverspeedKmh = 4.1, stops = stops, missedStops = 1, earlyDepartures = 1, scheduled = 1080, lateSeconds = 24, score = 86,
                },
                destinationId = "AGC", destinationName = "Agra Cantt", routeShort = "NDLS → AGC", routeName = "New Delhi to Agra · the 160 km/h corridor",
                loco = "WAP-7", consist = "Red-grey LHB (standard)", difficulty = "Loco Pilot",
                energyKWh = 1384f, regenKWh = 212f, regenShare = 0.153f, distanceM = 41200f, peakDecel = 0.82f, peakJerk = 0.46f,
                comfort = "Comfortable", spads = 0, emergencies = 0, vcdPenalties = 0, kavachInterventions = 1, slipSeconds = 0f,
                guardSignals = 3, guardAcks = 2,
                record = new RunRecordOutcome
                {
                    previous = new RunRecordEntry { bestScore = 79, bestStopCm = 55, bestTime = 1150, runs = 3 },
                    entry = new RunRecordEntry { bestScore = 86, bestStopCm = 31, bestTime = 1104, runs = 4 },
                    newBestScore = true, newBestStop = true,
                },
            };
            d.incidents.Add(new IncidentSummary { kind = "caution", title = "Caution order", ok = true, note = "kept to 30 km/h past the track work" });
            if (inTrip)
            {
                d.inTrip = true;
                d.tripName = "Grand Trunk";
                d.nextLegNumber = 2;
                d.legCount = 10;
                d.nextFrom = "Agra Cantt";
                d.nextTo = "Jhansi";
                d.clock = "Day 1 · 09:08";
            }
            return d;
        }
    }

    /// <summary>The run card view. Built into host (the HUD overlay); Close removes it.</summary>
    public sealed class RunCard
    {
        private readonly VisualElement layer;
        private readonly RunCardData d;
        internal UiButton nextBtn, againBtn, titleBtn;
        internal readonly ScrollView scroll;

        public static RunCard Current { get; private set; }

        public static RunCard Show(VisualElement host, RunCardData data)
        {
            Current?.Close();
            Current = new RunCard(host, data);
            return Current;
        }

        public void Close()
        {
            layer.RemoveFromHierarchy();
            if (Current == this) Current = null;
        }

        private RunCard(VisualElement host, RunCardData data)
        {
            d = data;
            var r = d.result;
            layer = UiKit.Layer(host, "rc-layer", "RunCard/RunCard");
            UiKit.Scrim(layer, "ui-scrim", null);
            var safe = UiKit.SafeArea(layer, "rc-safe");
            var panel = UiKit.El("ui-sheet rc-panel", safe);
            panel.pickingMode = PickingMode.Position;

            // ── head: title + score ──
            var head = UiKit.El("rc-head", panel);
            var hl = UiKit.El("rc-head__text", head);
            UiKit.Text($"RUN CARD · {d.routeShort} · {d.difficulty}".ToUpperInvariant(), "ui-eyebrow", hl);
            UiKit.Text(d.failed ? "Run ended" : $"Arrived at {d.destinationName ?? "the terminus"}", "ui-title rc-title", hl);
            UiKit.Text($"{d.loco} · {d.consist}", "ui-sub", hl);
            var score = UiKit.El("rc-score", head);
            if (d.failed)
            {
                score.AddToClassList("is-failed");
                UiKit.Text(string.IsNullOrEmpty(d.reason) ? "Run ended" : d.reason, "rc-score__fail", score);
            }
            else
            {
                UiKit.Text(HudText.Int(r.score), "rc-score__num", score);
                var sc = UiKit.El("rc-score__side", score);
                UiKit.Text("/ 100", "rc-score__of", sc);
                UiKit.Text("grade " + RunCardText.Grade(r.score), "rc-score__grade", sc);
            }

            // ── badges ──
            var rec = d.record;
            if (!d.failed && rec != null)
            {
                var badges = UiKit.El("rc-badges", panel);
                var prev = rec.previous;
                if (rec.firstRun) Badge(badges, "First run with this train · record set", false);
                if (rec.newBestScore) Badge(badges, $"New best score (was {prev?.bestScore})", true);
                if (rec.newBestStop) Badge(badges, "Most accurate stop yet", true);
                if (rec.newBestTime) Badge(badges, "Fastest run yet", false);
                if (!rec.firstRun && !rec.newBestScore && prev != null && prev.bestScore >= 0) Badge(badges, $"Your best: {prev.bestScore}", false);
                if (badges.childCount == 0) badges.RemoveFromHierarchy();
            }

            // ── sections ──
            scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.AddToClassList("rc-scroll");
            scroll.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            panel.Add(scroll);
            var body = UiKit.El("rc-body", scroll);
            var left = UiKit.El("rc-col rc-col--left", body);
            var right = UiKit.El("rc-col rc-col--right", body);
            BuildPunctuality(left);
            BuildStopping(left);
            var grid = UiKit.El("rc-grid", right);
            BuildSpeed(grid);
            BuildSafety(grid);
            BuildComfort(grid);
            BuildEnergy(grid);
            if (d.incidents.Count > 0) BuildIncidents(grid);

            // ── trip line + buttons ──
            var foot = UiKit.El("rc-foot", panel);
            var tripText = TripLine();
            var trip = UiKit.El("rc-trip", foot); // one label per line: the font sanitizer drops '\n'
            if (tripText == null) trip.style.visibility = Visibility.Hidden;
            else foreach (var line in tripText.Split('\n')) UiKit.Text(line, "rc-trip__line", trip);
            var buttons = UiKit.El("rc-buttons", foot);
            titleBtn = new UiButton("Title", HudIconKind.Home, 18f, "rc-btn");
            titleBtn.Clicked += () => { Close(); GameManager.Instance?.QuitToTitle(); };
            buttons.Add(titleBtn);
            bool next = d.inTrip && !d.failed && (d.HasNext || d.tripFinished);
            againBtn = new UiButton("Drive again", HudIconKind.Restart, 18f, next ? "rc-btn" : "rc-btn ui-btn--primary");
            if (!next) againBtn.icon.Color = new Color32(0x17, 0x10, 0x03, 0xff);
            againBtn.Clicked += DriveAgain;
            buttons.Add(againBtn);
            if (next)
            {
                nextBtn = new UiButton(d.HasNext ? "Next leg" : "Finish trip", HudIconKind.Next, 18f,
                    "rc-btn ui-btn--primary rc-btn--next");
                nextBtn.icon.Color = new Color32(0x17, 0x10, 0x03, 0xff);
                nextBtn.icon.BringToFront();
                nextBtn.Clicked += () =>
                {
                    Close();
                    GameManager.Instance?.CompleteLeg(); // -> the leg interlude (the trip has already moved on)
                };
                buttons.Add(nextBtn);
            }
            UiKit.ApplyFont(layer);
        }

        private void DriveAgain()
        {
            Close();
            GameManager.Instance?.RetryLeg();
        }

        private string TripLine()
        {
            if (!d.inTrip) return null;
            if (d.HasNext && !d.failed)
                return $"{d.tripName} · {d.clock}\nNext: {d.nextFrom} → {d.nextTo} (leg {d.nextLegNumber} of {d.legCount})";
            if (d.tripFinished && !d.failed)
                return $"Trip complete: {d.tripName}, {d.legCount} legs · arrived {d.clock}";
            return $"Connecting trip · {d.tripName}: drive this leg again to carry on";
        }

        private static void Badge(VisualElement parent, string text, bool gold)
        {
            var b = UiKit.El("rc-badge", parent);
            if (gold) b.AddToClassList("rc-badge--gold");
            UiKit.Text(text, "rc-badge__text", b);
        }

        private static VisualElement Section(VisualElement parent, string title, string cls = null)
        {
            var s = UiKit.El("rc-sec", parent);
            if (cls != null) s.AddToClassList(cls);
            UiKit.Text(title.ToUpperInvariant(), "rc-sec__title", s);
            return s;
        }

        private static string F(float v, string fmt) => v.ToString(fmt, System.Globalization.CultureInfo.InvariantCulture);

        private static Label Line(VisualElement parent, string text, string cls = null) =>
            UiKit.Text(text, "rc-line" + (cls != null ? " " + cls : ""), parent);

        private static void Big(VisualElement parent, string big, string small)
        {
            var row = UiKit.El("rc-big-row", parent);
            UiKit.Text(big, "rc-big", row);
            if (!string.IsNullOrEmpty(small)) UiKit.Text(small, "rc-big-sub", row);
        }

        private void BuildPunctuality(VisualElement parent)
        {
            var r = d.result;
            var s = Section(parent, "Punctuality");
            string due = r.scheduled > 0
                ? $"due {RunCardText.Time(r.scheduled)} · {(r.lateSeconds <= 30 ? "on time" : RunCardText.Time(r.lateSeconds) + " late")}"
                : null;
            Big(s, RunCardText.Time(r.elapsed), due);
            // web: the halts, without the destination unless it was missed
            var halts = new List<StopResult>();
            if (r.stops != null)
                foreach (var h in r.stops)
                    if (!(h.stationId == d.destinationId && !h.missed)) halts.Add(h);
            if (halts.Count > 0)
            {
                var table = UiKit.El("rc-halts", s);
                foreach (var h in halts)
                {
                    var row = UiKit.El("rc-halt", table);
                    UiKit.Text(h.name ?? h.stationId, "rc-halt__name", row);
                    UiKit.Text(h.missed ? "missed (−20)" : RunCardText.Cm(h.offset), "rc-halt__stop" + (h.missed ? " ui-bad" : ""), row);
                    UiKit.Text(h.missed ? "—" : h.late > 30 ? "+" + RunCardText.Time(h.late) : "on time",
                        "rc-halt__late" + (h.missed ? "" : h.late > 30 ? " ui-bad" : " ui-good"), row);
                }
            }
            if (r.earlyDepartures > 0) Line(s, $"Left before the right-away ×{r.earlyDepartures} (−8 each)", "ui-bad");
        }

        private void BuildStopping(VisualElement parent)
        {
            var r = d.result;
            var s = Section(parent, "Stopping");
            if (d.failed) { Big(s, "—", null); return; }
            double off = r.stopOffset;
            string where = Math.Abs(off) < 0.05 ? "right on the marker" : $"{RunCardText.Cm(off)} {(off > 0 ? "past" : "short of")} the marker";
            Big(s, r.stopRating ?? "—", where);
            var e = d.record?.entry;
            if (e != null && e.bestStopCm >= 0) Line(s, $"Best stop: {e.bestStopCm} cm", "ui-muted");
        }

        private void BuildSpeed(VisualElement parent)
        {
            var r = d.result;
            var s = Section(parent, "Speed discipline", "rc-sec--half");
            Big(s, $"{Math.Round(r.maxSpeedKmh)} km/h", "max");
            if (r.overspeedSeconds < 1) Line(s, "No overspeeding", "ui-good");
            else Line(s, $"{Math.Round(r.overspeedSeconds)} s over the limit (worst +{Math.Round(r.maxOverspeedKmh)} km/h)", "ui-bad");
        }

        private void BuildSafety(VisualElement parent)
        {
            var s = Section(parent, "Safety", "rc-sec--half");
            Line(s, $"Signals passed at danger: {d.spads}", d.spads > 0 ? "ui-bad" : null);
            Line(s, $"Emergency brake: {d.emergencies}", d.emergencies > 0 ? "ui-bad" : null);
            if (d.vcdPenalties > 0) Line(s, $"VCD penalty brakes: {d.vcdPenalties}", "ui-bad");
            if (d.kavachInterventions > 0) Line(s, $"Kavach interventions: {d.kavachInterventions}");
            if (d.slipSeconds > 0.5f) Line(s, $"Wheel slip: {Mathf.RoundToInt(d.slipSeconds)} s");
            if (d.guardSignals > 0)
                Line(s, $"Guard's right-away acknowledged: {d.guardAcks}/{d.guardSignals}", d.guardAcks < d.guardSignals ? "ui-muted" : null);
        }

        private void BuildComfort(VisualElement parent)
        {
            var s = Section(parent, "Passenger comfort", "rc-sec--half");
            Big(s, d.comfort, null);
            Line(s, $"peak braking {F(d.peakDecel, "0.00")} m/s² · jerk {F(d.peakJerk, "0.00")} m/s³", "ui-muted");
        }

        private void BuildEnergy(VisualElement parent)
        {
            var s = Section(parent, "Energy", "rc-sec--half");
            Big(s, $"{F(d.energyKWh, "0")} kWh", "at the wheel");
            Line(s, $"{F(d.regenKWh, "0")} kWh regenerated ({Mathf.RoundToInt(d.regenShare * 100f)}%) · {F(d.distanceM / 1000f, "0.0")} km", "ui-muted");
        }

        private void BuildIncidents(VisualElement parent)
        {
            var s = Section(parent, "Incidents", "rc-sec--full");
            foreach (var i in d.incidents) Line(s, $"{i.title} — {i.note}", i.ok ? null : "ui-bad");
        }
    }
}
