// LegInterlude — between two legs of a Bharat Network trip (mobile/CLAUDE.md §6.2), landscape:
//
//   ┌──────── map: the trip ────────┐ ┌─ LEG 3 OF 10 COMPLETE ─────────────┐
//   │ driven green, ridden grey,    │ │ Jhansi → Bhopal                     │
//   │ next saffron, later white;    │ │ [ 92 score ][ 16:40 time ][ 234 kWh]│
//   │ the train glides into the hub │ │ ☾ Day 1 · 18:12 · Evening           │
//   │                               │ │   Night falls near Itarsi           │
//   │                               │ │ NEXT · LEG 4  Bhopal → Itarsi  …    │
//   └───────────────────────────────┘ │ [Save & quit] [Ride] [ NEXT LEG ▶ ] │
//
// The trip already moved on when the journey ended (GameManager.HandleJourneyComplete, web completeJourney).
// Next leg = GameManager.StartNextLeg (web driveNetworkLeg: the trip clock's time of day lights it), Ride as
// passenger = RideNextLegAsPassenger (web skipNetworkLeg; the clock moves on, the interlude shows the leg after),
// Save & quit = back to the title with the trip saved. At the end of the trip: a summary and Back to title.

using System.Collections.Generic;
using BharatRailSim.Core;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using BharatRailSim.UI.Title;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI
{
    public sealed class LegInterlude
    {
        public readonly VisualElement Root;
        private readonly ScreenHost host;
        internal readonly IndiaMapView map;
        internal UiButton nextButton, rideButton, quitButton;

        public LegInterlude(ScreenHost host)
        {
            this.host = host;
            var gm = host.Gm;
            var tm = gm.TripManager;
            var trip = tm.currentTrip;
            Root = TitleUi.El("tt-interlude");

            // ── map
            var mapCard = TitleUi.El("tt-mapcard", Root);
            map = new IndiaMapView { ShowDriven = false };
            mapCard.Add(map);

            var col = TitleUi.El("tt-col tt-col--interlude", Root);
            if (trip == null)
            {
                TitleUi.Text("No trip in progress", "tt-int__title", col);
                TitleUi.Button("Back to title", TIcon.Back, "ui-btn--primary", gm.QuitToTitle, col, 18f, TitleColors.Dark);
                return;
            }

            bool done = tm.state == TripState.Completed;
            var last = tm.LastResult;
            LegResult lastDriven = null;
            for (int i = tm.legResults.Count - 1; i >= 0; i--) if (!tm.legResults[i].skipped) { lastDriven = tm.legResults[i]; break; }

            // map state: each leg driven / ridden / next / later; the train arrives along the last finished leg
            var stateOf = new Dictionary<int, IndiaMapView.LegState>();
            foreach (var r in tm.legResults) stateOf[r.legIndex] = r.skipped ? IndiaMapView.LegState.Ridden : IndiaMapView.LegState.Driven;
            int nextIndex = tm.NextIndex;
            map.SetProgress(trip, i => stateOf.TryGetValue(i, out var s) ? s : i == nextIndex ? IndiaMapView.LegState.Next : IndiaMapView.LegState.Later,
                last != null ? last.legIndex : -1, 0f, 1f, 1.8f);
            map.schedule.Execute(() => map.FitTo(trip.hubs, instant: true)).ExecuteLater(1);
            if (last != null) map.Emphasis.Add(last.toHub);                        // you are here
            var upcoming = tm.UpcomingLeg;
            if (upcoming != null) map.Emphasis.Add(upcoming.toHub);               // the next stop

            // ── heading
            var head = TitleUi.El("tt-int__head", col);
            int legNo = (lastDriven ?? last)?.legIndex + 1 ?? 0;
            string eyebrow = done ? "TRIP COMPLETE" : last != null && last.skipped && lastDriven != last
                ? $"RODE LEG {last.legIndex + 1} OF {trip.legs.Count}"
                : $"LEG {legNo} OF {trip.legs.Count} COMPLETE";
            TitleUi.Text(eyebrow, done ? "ui-eyebrow tt-int__eyebrow--done" : "ui-eyebrow", head);
            var shown = done ? null : last;
            TitleUi.Text(done ? $"{TitleUi.Hub(trip.fromHub)} → {TitleUi.Hub(trip.toHub)}"
                              : $"{TitleUi.Hub(shown.fromHub)} → {TitleUi.Hub(shown.toHub)}", "tt-int__title", head);

            // ── stats
            var stats = TitleUi.El("tt-int__stats", col);
            if (done)
            {
                float avg = tm.AverageScore();
                float km = 0f;
                foreach (var l in trip.legs) km += l.realKm;
                Stat(stats, tm.CompletedLegs > 0 ? Mathf.RoundToInt(avg).ToString() : "-", "average score", TitleColors.Saffron);
                Stat(stats, $"{tm.CompletedLegs}/{trip.legs.Count}", "legs driven", TitleColors.Green);
                Stat(stats, Mathf.RoundToInt(km).ToString("#,0", System.Globalization.CultureInfo.InvariantCulture), "km across India", TitleColors.Sky);
            }
            else if (lastDriven != null && lastDriven == last)
            {
                Stat(stats, Mathf.RoundToInt(lastDriven.score).ToString(), "score", ScoreColor(lastDriven.score));
                Stat(stats, TitleUi.Elapsed(lastDriven.elapsed), "driving time", TitleColors.Ink);
                Stat(stats, Mathf.RoundToInt(lastDriven.energyKwh).ToString(), "kWh used", TitleColors.Sky);
            }
            else
            {
                var note = TitleUi.El("tt-int__ridden", stats);
                TitleUi.Icon(TIcon.Seat, 20f, TitleColors.Muted, note);
                TitleUi.Text(RiddenText(tm, last), "tt-int__riddentext", note);
            }

            // ── trip clock
            string tod = tm.timeOfDay;
            var clock = TitleUi.El("tt-int__clock", col);
            TitleUi.Icon(TitleDraw.TimeIcon(tod), 22f, TitleDraw.TimeColor(tod), clock);
            var cc = TitleUi.El("tt-int__clockcol", clock);
            TitleUi.Text($"{NetworkTripManager.FormatClock(tm.clockMin)} · {TitleUi.TimeName(tod)}", "tt-int__clocktext", cc);
            string night = done ? null : NightAhead(tm);
            string sub = done ? $"Arrived at {TitleUi.Hub(trip.toHub)} · {Mathf.RoundToInt(tm.TotalEnergy)} kWh used" : night != null ? $"Night falls near {TitleUi.Hub(night)}" : ProgressText(tm);
            TitleUi.Text(sub, "tt-int__clocksub", cc);

            // progress bar over the legs
            var bar = TitleUi.El("tt-int__bar", col);
            for (int i = 0; i < trip.legs.Count; i++)
            {
                var seg = TitleUi.El("tt-int__seg", bar);
                var st = stateOf.TryGetValue(i, out var s) ? s : i == nextIndex ? IndiaMapView.LegState.Next : IndiaMapView.LegState.Later;
                seg.AddToClassList("tt-int__seg--" + st.ToString().ToLowerInvariant());
                seg.style.flexGrow = Mathf.Max(0.2f, trip.legs[i].realKm);
            }

            // ── next leg
            var next = tm.UpcomingLeg;
            if (!done && next != null)
            {
                var card = TitleUi.El("tt-int__next", col);
                var stripe = TitleUi.El("tt-leg__stripe", card);
                stripe.style.backgroundColor = TitleColors.Corridor(next.corridorId);
                var nc = TitleUi.El("tt-int__nextcol", card);
                TitleUi.Text($"NEXT · LEG {next.index + 1}", "tt-int__nexteyebrow", nc);
                TitleUi.Text($"{TitleUi.Hub(next.fromHub)} → {TitleUi.Hub(next.toHub)}", "tt-int__nextname", nc);
                var row = TitleUi.El("tt-leg__subrow", nc);
                if (next.isHighlight)
                {
                    TitleUi.Icon(TIcon.Star, 12f, TitleColors.Saffron, row);
                    TitleUi.Text(next.highlight, "tt-leg__hl", row);
                }
                else TitleUi.Text(TitleUi.CorridorName(next.corridorId), "tt-leg__corridor", row);
                var meta = TitleUi.El("tt-leg__meta", card);
                TitleUi.Text(TitleUi.Km(next.realKm), "tt-leg__km", meta);
                TitleUi.Text($"~{Mathf.RoundToInt(next.minutes)} min", "tt-leg__min", meta);
            }

            if (done) TripLog(col, tm);
            else TitleUi.El("spacer", col);

            // ── buttons (thumb zone)
            var btns = TitleUi.El("tt-int__buttons", col);
            if (done)
            {
                TitleUi.Button("Back to title", TIcon.Flag, "ui-btn--primary tt-int__go", gm.QuitToTitle, btns, 18f, TitleColors.Dark);
            }
            else
            {
                quitButton = TitleUi.Button("Save & quit", TIcon.Save, "tt-int__quit", gm.SaveAndQuit, btns, 16f, TitleColors.Ink);
                rideButton = TitleUi.Button("Ride", TIcon.Seat, "tt-int__ride", Ride, btns, 16f, TitleColors.Sky);
                nextButton = TitleUi.Button("Next leg", TIcon.Play, "ui-btn--primary tt-int__go", gm.StartNextLeg, btns, 18f, TitleColors.Dark);
                TitleUi.Text("Ride = travel the next leg as a passenger: the clock moves on, no score.", "ui-note tt-int__hint", col);
            }
            UiBack.Push(gm.SaveAndQuit);
            Root.RegisterCallback<DetachFromPanelEvent>(_ => UiBack.Remove(gm.SaveAndQuit));
        }

        /// <summary>The end of the trip: every leg with its score (or "ridden").</summary>
        private static void TripLog(VisualElement col, NetworkTripManager tm)
        {
            var sv = new ScrollView(ScrollViewMode.Vertical);
            sv.AddToClassList("tt-int__log");
            sv.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            sv.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            col.Add(sv);
            var byLeg = new Dictionary<int, LegResult>();
            foreach (var r in tm.legResults) byLeg[r.legIndex] = r;
            var trip = tm.currentTrip;
            for (int i = 0; i < trip.legs.Count; i++)
            {
                var l = trip.legs[i];
                var row = TitleUi.El("tt-int__logrow", sv.contentContainer);
                TitleUi.Text((i + 1).ToString(), "tt-int__lognum", row);
                TitleUi.Text($"{TitleUi.Hub(l.fromHub)} → {TitleUi.Hub(l.toHub)}", "tt-int__logname", row);
                if (byLeg.TryGetValue(i, out var r) && !r.skipped)
                {
                    var sc = TitleUi.Text(Mathf.RoundToInt(r.score).ToString(), "tt-int__logscore", row);
                    sc.style.color = ScoreColor(r.score);
                }
                else TitleUi.Text("ridden", "tt-int__logridden", row);
            }
        }

        private void Ride()
        {
            host.Gm.RideNextLegAsPassenger();
            host.RefreshInterlude();
        }

        private static void Stat(VisualElement parent, string value, string label, Color color)
        {
            var s = TitleUi.El("tt-int__stat", parent);
            var v = TitleUi.Text(value, "tt-int__statvalue", s);
            v.style.color = color;
            TitleUi.Text(label, "tt-int__statlabel", s);
        }

        private static Color ScoreColor(float score) =>
            score >= 85f ? TitleColors.Green : score >= 60f ? TitleColors.Saffron : new Color32(0xf8, 0x71, 0x71, 0xff);

        private static string RiddenText(NetworkTripManager tm, LegResult last)
        {
            if (last == null) return "";
            return $"You rode {TitleUi.Hub(last.fromHub)} → {TitleUi.Hub(last.toHub)} as a passenger (~{TitleUi.Minutes(last.elapsed / 60f)} on the train).";
        }

        private static string ProgressText(NetworkTripManager tm)
        {
            var trip = tm.currentTrip;
            int left = trip.legs.Count - tm.NextIndex;
            float km = 0f;
            for (int i = tm.NextIndex; i < trip.legs.Count; i++) km += trip.legs[i].realKm;
            return $"{left} {(left == 1 ? "leg" : "legs")} to {TitleUi.Hub(trip.toHub)} · {TitleUi.Km(km)}";
        }

        /// <summary>The hub where the trip clock first turns to night on the legs still ahead, or null.</summary>
        private static string NightAhead(NetworkTripManager tm)
        {
            var trip = tm.currentTrip;
            float clock = tm.clockMin;
            string prev = NetworkTripManager.TimeOfDayAt(clock);
            for (int i = tm.NextIndex; i < trip.legs.Count; i++)
            {
                string tod = NetworkTripManager.TimeOfDayAt(clock);
                if (tod == "night" && prev != "night") return trip.legs[i].fromHub;
                prev = tod;
                clock += trip.legs[i].realKm / NetworkTripManager.RealAvgKmh * 60f;
                if (i == tm.NextIndex + 2) break; // only the next few legs
            }
            return null;
        }
    }
}
