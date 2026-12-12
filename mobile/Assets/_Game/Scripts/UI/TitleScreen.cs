// TitleScreen — the home screen (mobile/CLAUDE.md §6.2), landscape:
//
//   ┌──────────────── map ────────────────┐┌──────── right column ────────┐
//   │ schematic India: corridors glowing, ││ Bharat Rail SIMULATOR          │
//   │ cities as dots; tap a city for From,││ [Continue trip card]           │
//   │ then To; drag / pinch to zoom; + − ⤢││ [FROM New Delhi] ⇄ [TO Chennai]│
//   │                                     ││ 10 legs · 2,181 km · ~3 h 30   │
//   │                                     ││ [ PLAN TRIP ▶ ] [ QUICK PLAY ] │
//   └─────────────────────────────────────┘│ [School][Records][Settings][About]│
//
// Starts on the web's default trip (New Delhi → Chennai Central). A tap on a crowded spot asks "which station?".
// The From/To chips pick which end the next map tap sets; the list button opens every station A–Z.

using System.Collections.Generic;
using BharatRailSim.Core;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using BharatRailSim.UI.Title;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI
{
    public sealed class TitleScreen
    {
        public readonly VisualElement Root;
        private readonly ScreenHost host;
        internal readonly IndiaMapView map;

        // remembered while the app runs (coming back from a drive keeps the last choice)
        private static string from, to;
        private static bool pickTo = true; // the next map tap sets To (false: From)

        private PlannedTrip plan;
        private VisualElement fromChip, toChip;
        private Label fromName, fromCode, toName, toCode, summary, summary2, via, hlText;
        private VisualElement hlRow;
        internal UiButton planButton, quickButton, listButton;
        internal VisualElement resumeCard;

        public string From => from;
        public string To => to;
        public PlannedTrip Plan => plan;

        public TitleScreen(ScreenHost host)
        {
            this.host = host;
            if (from == null && IndiaNetwork.DefaultTrip.Length >= 2)
            {
                from = IndiaNetwork.DefaultTrip[0];
                to = IndiaNetwork.DefaultTrip[IndiaNetwork.DefaultTrip.Length - 1];
            }

            Root = TitleUi.El("tt-home");

            // ── map
            var mapCard = TitleUi.El("tt-mapcard", Root);
            map = new IndiaMapView();
            mapCard.Add(map);
            map.HubTapped += OnHubTapped;
            var hint = TitleUi.El("tt-maphint", mapCard);
            TitleUi.Icon(TIcon.Pin, 14f, TitleColors.Saffron, hint);
            TitleUi.Text("Tap a city to pick From and To", "tt-maphint__text", hint);
            var zoom = TitleUi.El("tt-zoom", mapCard);
            TitleUi.Button(null, TIcon.Plus, "ui-icon-btn tt-zoom__btn", () => map.Zoom(1.5f), zoom, 18f);
            TitleUi.Button(null, TIcon.Minus, "ui-icon-btn tt-zoom__btn", () => map.Zoom(1f / 1.5f), zoom, 18f);
            TitleUi.Button(null, TIcon.Fit, "ui-icon-btn tt-zoom__btn", FitMap, zoom, 18f);
            listButton = TitleUi.Button("All stations", TIcon.Route, "tt-listbtn", OpenStationList, mapCard, 16f, TitleColors.Dim);

            // ── right column
            var col = TitleUi.El("tt-col", Root);
            var brand = TitleUi.El("tt-brand", col);
            TitleUi.Text("IR BROAD GAUGE · 1676 MM", "ui-eyebrow", brand);
            var name = TitleUi.El("tt-brand__row", brand);
            TitleUi.Text("Bharat Rail", "tt-brand__title", name);
            TitleUi.Text("SIMULATOR", "tt-brand__sub", name);
            var line = TitleUi.El("tt-brand__track", brand);
            TitleUi.El("tt-brand__pulse", line);

            BuildResume(col);

            // From / To
            var pick = TitleUi.El("tt-pick", col);
            fromChip = Chip(pick, "FROM", out fromName, out fromCode, () => SetSlot(false));
            fromChip.AddToClassList("tt-place--from");
            var mid = TitleUi.El("tt-pick__mid", pick);
            TitleUi.Button(null, TIcon.Swap, "ui-icon-btn tt-swap", Swap, mid, 18f);
            toChip = Chip(pick, "TO", out toName, out toCode, () => SetSlot(true));
            toChip.AddToClassList("tt-place--to");

            var sumRow = TitleUi.El("tt-sumrow", col);
            var sum = TitleUi.El("tt-summary", sumRow);
            summary = TitleUi.Text("", "tt-summary__main", sum);
            summary2 = TitleUi.Text("", "tt-summary__sub", sum);
            via = TitleUi.Text("", "tt-summary__via", col);
            hlRow = TitleUi.El("tt-summary__hl", col);
            TitleUi.Icon(TIcon.Star, 12f, TitleColors.Saffron, hlRow);
            hlText = TitleUi.Text("", "tt-summary__hltext", hlRow);

            TitleUi.El("spacer", col);

            var cta = TitleUi.El("tt-cta", col);
            planButton = TitleUi.Button("Plan trip", TIcon.Play, "ui-btn--primary tt-cta__plan", OpenPlanner, cta, 18f, TitleColors.Dark);
            quickButton = TitleUi.Button("Quick play", TIcon.Bolt, "tt-cta__quick", OpenQuickPlay, cta, 18f, TitleColors.Saffron);

            var nav = TitleUi.El("tt-nav", col);
            TitleUi.Button("Driver school", TIcon.School, "tt-nav__btn", OpenSchool, nav, 18f, TitleColors.Sky);
            TitleUi.Button("Records", TIcon.Records, "tt-nav__btn", OpenRecords, nav, 18f, new Color32(0xcb, 0xd5, 0xe1, 0xff));
            TitleUi.Button("Settings", TIcon.Gear, "tt-nav__btn", host.OpenSettings, nav, 18f, new Color32(0xfb, 0x92, 0x3c, 0xff));
            TitleUi.Button("About", TIcon.Info, "tt-nav__btn", host.OpenCredits, nav, 18f, TitleColors.Dim);

            Changed(fit: true);
        }

        private static void Legend(VisualElement parent)
        {
            var leg = TitleUi.El("tt-legend", parent);
            foreach (var c in IndiaNetwork.AllCorridors())
            {
                var row = TitleUi.El("tt-legend__row", leg);
                var sw = TitleUi.El("tt-legend__swatch", row);
                sw.style.backgroundColor = TitleColors.Hex(c.color, TitleColors.Saffron);
                TitleUi.Text(TitleUi.CorridorName(c.id), "tt-legend__text", row);
            }
        }

        private VisualElement Chip(VisualElement parent, string tag, out Label nameLabel, out Label codeLabel, System.Action onTap)
        {
            var b = TitleUi.Button(null, TIcon.None, "tt-place", onTap, parent);
            var col = TitleUi.El("tt-place__col", b);
            var top = TitleUi.El("tt-place__top", col);
            TitleUi.Text(tag, "tt-place__tag", top);
            codeLabel = TitleUi.Text("", "tt-place__code", top);
            nameLabel = TitleUi.Text("", "tt-place__name", col);
            return b;
        }

        private void BuildResume(VisualElement col)
        {
            var save = NetworkPersistence.CurrentTrip;
            if (save == null) return;
            resumeCard = TitleUi.El("tt-resume", col);
            var info = TitleUi.El("tt-resume__info", resumeCard);
            TitleUi.Text(save.highlightsOnly ? "TRIP IN PROGRESS · HIGHLIGHTS" : "TRIP IN PROGRESS", "ui-eyebrow", info);
            var names = new List<string>();
            foreach (var s in save.stops) names.Add(TitleUi.Hub(s));
            TitleUi.Text(string.Join(" → ", names), "tt-resume__name", info);
            int count = save.routeIds != null && save.routeIds.Count > 0 ? save.routeIds.Count : 0;
            string legTxt = count > 0 ? $"Leg {Mathf.Min(save.currentLeg + 1, count)} of {count}" : "";
            string next = "";
            if (save.routeIds != null && save.currentLeg < save.routeIds.Count &&
                IndiaNetwork.TryParseRouteId(save.routeIds[save.currentLeg], out var a, out var b))
                next = $" · {TitleUi.Hub(a)} → {TitleUi.Hub(b)}";
            TitleUi.Text($"{legTxt}{next} · {save.gameClock}", "tt-resume__sub", info);
            var btns = TitleUi.El("tt-resume__btns", resumeCard);
            TitleUi.Button("Continue", TIcon.Play, "ui-btn--primary tt-resume__go", Resume, btns, 14f, TitleColors.Dark);
            TitleUi.Button(null, TIcon.Close, "ui-icon-btn tt-resume__x", ConfirmAbandon, resumeCard, 12f, TitleColors.Muted);
        }

        // ───────────────────────── picking

        internal void SetSlotForTest(bool toSlot) { pickTo = toSlot; Changed(fit: false); }
        internal void OpenRecordsForTest() => OpenRecords();
        internal void OpenSchoolForTest() => OpenSchool();

        private void SetSlot(bool toSlot)
        {
            pickTo = toSlot;
            Changed(fit: false);
            host.Toast(toSlot ? "Tap the city you are going to" : "Tap the city you start from");
        }

        private void OnHubTapped(List<string> near, Vector2 panelPos)
        {
            // one clear winner: take it; a crowded spot: ask (cities 10-20 units apart at the resting zoom)
            if (near.Count == 1) { Assign(near[0]); return; }
            var local = map.WorldToLocal(panelPos);
            float d0 = map.DistanceTo(near[0], local), d1 = map.DistanceTo(near[1], local);
            if (d0 < 7f && d1 > d0 * 2.2f) { Assign(near[0]); return; }
            host.OpenPopup(panelPos, card => Chooser(card, near));
        }

        internal void Chooser(VisualElement card, List<string> near)
        {
            TitleUi.Text("WHICH STATION?", "ui-eyebrow tt-popup__title", card);
            int n = Mathf.Min(4, near.Count);
            for (int i = 0; i < n; i++)
            {
                string code = near[i];
                var b = TitleUi.Button(null, TIcon.None, "tt-popup__btn", () => { host.CloseTopSheet(); Assign(code); }, card);
                TitleUi.Text(TitleUi.Hub(code), "tt-popup__name", b);
                TitleUi.Text(code, "tt-popup__code", b);
            }
        }

        /// <summary>A city picked on the map or the list: fills the active end, then moves on to To.</summary>
        public void Assign(string code)
        {
            if (string.IsNullOrEmpty(code)) return;
            if (pickTo)
            {
                if (code == from) { from = to; to = code; }          // the start tapped as destination: swap
                else to = code;
            }
            else
            {
                if (code == to) { to = from; from = code; }
                else from = code;
                pickTo = true;
            }
            UiKit.Feedback();
            Changed(fit: false);
        }

        private void Swap()
        {
            (from, to) = (to, from);
            Changed(fit: false);
        }

        private void FitMap()
        {
            if (plan != null) map.FitTo(plan.hubs);
            else map.ResetView();
        }

        private void Changed(bool fit)
        {
            plan = from != null && to != null && from != to ? TripPlanner.Plan(from, to) : null;
            UiKit.SetText(fromName, from != null ? TitleUi.Hub(from) : "Tap a city");
            UiKit.SetText(fromCode, from ?? "");
            UiKit.SetText(toName, to != null ? TitleUi.Hub(to) : "Tap a city");
            UiKit.SetText(toCode, to ?? "");
            fromChip.EnableInClassList("is-active", !pickTo);
            toChip.EnableInClassList("is-active", pickTo);
            if (plan != null)
            {
                UiKit.SetText(summary, $"{plan.legs.Count} {(plan.legs.Count == 1 ? "leg" : "legs")} · {TitleUi.Km(plan.realKm)} · ~{TitleUi.Minutes(plan.minutes)}");
                var corridors = new List<string>();
                foreach (var l in plan.legs)
                {
                    string c = TitleUi.CorridorName(l.corridorId);
                    if (!corridors.Contains(c)) corridors.Add(c);
                }
                UiKit.SetText(summary2, corridors.Count <= 2 ? string.Join(" + ", corridors) : $"{corridors[0]} + {corridors.Count - 1} more lines");
                // the big stations on the way, and what is worth driving (web leg.highlight)
                var mids = new List<string>();
                for (int i = 1; i < plan.hubs.Count - 1; i++) mids.Add(plan.hubs[i]);
                var pickedMids = new List<string>();
                int step = Mathf.Max(1, Mathf.CeilToInt(mids.Count / 4f));
                for (int i = step - 1; i < mids.Count && pickedMids.Count < 4; i += step) pickedMids.Add(TitleUi.Hub(mids[i]));
                UiKit.SetText(via, pickedMids.Count > 0 ? "via " + string.Join(" · ", pickedMids) : "a direct leg");
                var hls = new List<string>();
                foreach (var l in plan.legs) if (l.isHighlight) hls.Add(l.highlight);
                hlRow.style.display = hls.Count > 0 ? DisplayStyle.Flex : DisplayStyle.None;
                UiKit.SetText(hlText, hls.Count <= 2 ? string.Join(" · ", hls) : $"{hls[0]} · {hls[1]} +{hls.Count - 2}");
            }
            else
            {
                UiKit.SetText(via, "");
                hlRow.style.display = DisplayStyle.None;
                UiKit.SetText(summary, from != null && to != null && from == to ? "Pick two different cities" : "Pick two cities on the map");
                UiKit.SetText(summary2, "");
            }
            planButton.Disabled = plan == null;
            map.SetPick(from, to, plan);
            if (fit) map.schedule.Execute(() => map.ResetView(true)).ExecuteLater(1); // the whole network first
        }

        /// <summary>Settings may have changed (nothing on the home screen shows them yet).</summary>
        public void RefreshSetup() { }

        // ───────────────────────── actions

        public void OpenPlanner()
        {
            if (plan == null) { host.Toast("Pick two different cities first"); return; }
            host.ShowPlanner(plan);
        }

        public void OpenQuickPlay()
        {
            // two neighbouring cities picked: open on that leg
            string pre = from != null && to != null ? IndiaNetwork.RouteIdFor(from, to) : null;
            host.ShowQuickPlay(pre);
        }

        private void Resume()
        {
            if (!host.Gm.ResumeSavedTrip())
            {
                host.Toast("This trip can no longer be continued (the network changed)");
                host.Gm.AbandonTrip();
                host.ShowHome();
            }
        }

        private void ConfirmAbandon()
        {
            host.OpenSheet("TRIP IN PROGRESS", "Abandon this trip?", body =>
            {
                TitleUi.Text("Your progress on this trip will be lost. Legs you drove stay lit on the map.", "ui-note tt-sheet__text", body);
                var row = TitleUi.El("tt-sheet__buttons", body);
                TitleUi.Button("Keep it", TIcon.None, null, host.CloseTopSheet, row);
                TitleUi.Button("Abandon", TIcon.Close, "ui-btn--danger", () =>
                {
                    host.CloseTopSheet();
                    host.Gm.AbandonTrip();
                    host.ShowHome();
                }, row, 16f);
            }, "tt-sheet--small");
        }

        internal void OpenStationList()
        {
            bool toSlot = pickTo;
            host.OpenSheet(toSlot ? "GOING TO" : "STARTING FROM", "Choose a station", body =>
            {
                var sv = new ScrollView(ScrollViewMode.Vertical);
                sv.AddToClassList("tt-stations");
                sv.verticalScrollerVisibility = ScrollerVisibility.Hidden;
                sv.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
                var grid = TitleUi.El("tt-stations__grid");
                sv.Add(grid);
                var all = new List<NetworkHub>(IndiaNetwork.AllHubs());
                all.Sort((a, b) => string.CompareOrdinal(TitleUi.Hub(a.code), TitleUi.Hub(b.code)));
                foreach (var h in all)
                {
                    string code = h.code;
                    var b = TitleUi.Button(null, TIcon.None, "tt-station", () => { host.CloseTopSheet(); Assign(code); }, grid);
                    b.EnableInClassList("is-current", code == (toSlot ? to : from));
                    TitleUi.Text(TitleUi.Hub(code), "tt-station__name", b);
                    TitleUi.Text(code + (string.IsNullOrEmpty(h.state) ? "" : " · " + h.state), "tt-station__sub", b);
                }
                body.Add(sv);
            }, "tt-sheet--wide");
        }

        private void OpenRecords()
        {
            host.OpenSheet("YOUR DRIVING", "Records", body =>
            {
                var p = NetworkPersistence.Data;
                var log = RunRecords.Log;
                var stats = TitleUi.El("tt-stats", body);
                Stat(stats, NetworkPersistence.DrivenLegCount() + " / " + IndiaNetwork.LegCount, "network legs driven");
                Stat(stats, p.tripsFinished.ToString(), p.tripsFinished == 1 ? "trip finished" : "trips finished");
                Stat(stats, log.completed.ToString(), log.completed == 1 ? "drive completed" : "drives completed");
                Stat(stats, Mathf.RoundToInt(log.km).ToString("#,0", System.Globalization.CultureInfo.InvariantCulture), "km at the controls");

                // best score per leg and direction (RunRecords, web records.js)
                var best = new List<(string route, int score)>();
                foreach (var l in IndiaNetwork.AllLegs())
                    foreach (var r in new[] { l.routeId, l.reverseRouteId })
                    {
                        int b = RunRecords.BestForRoute(r);
                        if (b >= 0) best.Add((r, b));
                    }
                best.Sort((x, y) => y.score.CompareTo(x.score));
                if (best.Count == 0)
                    TitleUi.Text("Finish a drive to see your best scores here. Records stay on this phone; nothing is uploaded.",
                        "ui-note tt-sheet__text", body);
                else
                {
                    TitleUi.Text("BEST SCORES", "ui-eyebrow tt-records__head", body);
                    for (int i = 0; i < best.Count && i < 5; i++)
                    {
                        var row = TitleUi.El("tt-int__logrow", body);
                        string name = IndiaNetwork.TryParseRouteId(best[i].route, out var a, out var b2) ? $"{TitleUi.Hub(a)} → {TitleUi.Hub(b2)}" : best[i].route;
                        TitleUi.Text((i + 1).ToString(), "tt-int__lognum", row);
                        TitleUi.Text(name, "tt-int__logname", row);
                        TitleUi.Text(best[i].score.ToString(), "tt-int__logscore tt-records__score", row);
                    }
                }
            }, "tt-sheet--small");
        }

        private static void Stat(VisualElement parent, string value, string label)
        {
            var s = TitleUi.El("tt-stat", parent);
            TitleUi.Text(value, "tt-stat__value", s);
            TitleUi.Text(label, "tt-stat__label", s);
        }

        private void OpenSchool()
        {
            host.OpenSheet("TRAINING", "Driver school", body =>
            {
                TitleUi.Text("Short guided lessons on the Delhi main line. The guide waits for you to do each step. Coming soon to the phone.",
                    "ui-note tt-sheet__text", body);
                foreach (var l in BharatRailSim.Simulation.DriverSchool.Lessons)
                {
                    var row = TitleUi.El("tt-lesson", body);
                    TitleUi.Icon(TIcon.School, 18f, TitleColors.Sky, row);
                    TitleUi.Text(l.title, "tt-lesson__title", row);
                    TitleUi.Text("SOON", "tt-lesson__soon", row);
                }
            }, "tt-sheet--small");
        }
    }
}
