// QuickPlayView — one leg, no trip (mobile/CLAUDE.md §7.2; replaces the web's route list): a grid of corridor-leg
// cards (filter by line; "Highlights" first = the ghats, tunnels and long bridges), tap a card to pick it, tap
// the arrow on the picked card to drive it the other way; the full train setup on the right; Drive.
// Starting quick play keeps a saved trip for later (GameManager.StartQuickPlay).

using System.Collections.Generic;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Title
{
    public sealed class QuickPlayView
    {
        public readonly VisualElement Root;
        private readonly ScreenHost host;
        private readonly VisualElement grid;
        private readonly List<UiButton> filterChips = new List<UiButton>();
        private readonly Dictionary<string, UiButton> cards = new Dictionary<string, UiButton>();
        internal readonly TrainSetupPanel setup;
        internal readonly UiButton driveButton;
        private readonly Label driveLabel;
        internal readonly ScrollView gridScroll;
        internal readonly ScrollView setupScroll;

        private static string filter = "highlights";
        private static string selectedId;       // network leg id ("NDLS-AGC")
        private static bool selectedReversed;   // drive to -> from

        public QuickPlayView(ScreenHost host, string preselectRouteId)
        {
            this.host = host;
            if (!string.IsNullOrEmpty(preselectRouteId))
            {
                var leg = IndiaNetwork.GetLegByRoute(preselectRouteId, out bool rev);
                if (leg != null) { selectedId = leg.id; selectedReversed = rev; filter = "all"; }
            }
            if (selectedId == null || IndiaNetwork.GetLeg(selectedId) == null)
            {
                foreach (var l in IndiaNetwork.AllLegs()) { selectedId = l.id; selectedReversed = false; break; }
            }

            Root = TitleUi.El("tt-page");
            var top = TitleUi.El("tt-topbar", Root);
            TitleUi.Button(null, TIcon.Back, "ui-icon-btn tt-back", host.BackToHome, top, 22f);
            var titles = TitleUi.El("tt-topbar__titles", top);
            TitleUi.Text("QUICK PLAY", "ui-eyebrow", titles);
            TitleUi.Text("Drive one leg", "tt-topbar__title", titles);
            var stats = TitleUi.El("tt-topbar__stats", top);
            int hl = 0;
            foreach (var l in IndiaNetwork.AllLegs()) if (l.isHighlight) hl++;
            TopStat(stats, IndiaNetwork.LegCount.ToString(), "legs");
            TopStat(stats, hl.ToString(), "highlights");
            TopStat(stats, NetworkPersistence.DrivenLegCount().ToString(), "driven");

            var body = TitleUi.El("tt-page__body", Root);
            var left = TitleUi.El("tt-page__left", body);

            // filter chips
            var filters = new ScrollView(ScrollViewMode.Horizontal);
            filters.AddToClassList("tt-chiprow"); filters.AddToClassList("tt-filters");
            filters.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            filters.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            filters.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            left.Add(filters);
            FilterChip(filters, "highlights", "Highlights", TitleColors.Saffron);
            FilterChip(filters, "all", "All lines", TitleColors.Ink);
            foreach (var c in IndiaNetwork.AllCorridors())
                FilterChip(filters, c.id, TitleUi.CorridorName(c.id), TitleColors.Hex(c.color, TitleColors.Saffron));

            gridScroll = new ScrollView(ScrollViewMode.Vertical);
            gridScroll.AddToClassList("tt-cards");
            gridScroll.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            gridScroll.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            left.Add(gridScroll);
            grid = TitleUi.El("tt-cards__grid");
            gridScroll.Add(grid);

            // setup + drive
            var right = TitleUi.El("tt-page__right", body);
            var scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.AddToClassList("tt-setup-scroll");
            scroll.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            right.Add(scroll);
            setupScroll = scroll;
            setup = new TrainSetupPanel(host.Gm.State.settings, TrainSetupPanel.Mode.QuickPlay);
            scroll.Add(setup.Root);
            setup.RevealChoices();

            driveButton = TitleUi.Button(null, TIcon.Play, "ui-btn--primary tt-start", Drive, right, 18f, TitleColors.Dark);
            var dcol = TitleUi.El("tt-start__col", driveButton);
            TitleUi.Text("Drive", "tt-start__main", dcol);
            driveLabel = TitleUi.Text("", "tt-start__sub", dcol);

            ApplyFilter(filter, scroll: true);
        }

        private static void TopStat(VisualElement parent, string value, string label)
        {
            var s = TitleUi.El("tt-topstat", parent);
            TitleUi.Text(value, "tt-topstat__value", s);
            TitleUi.Text(label, "tt-topstat__label", s);
        }

        private void FilterChip(VisualElement parent, string id, string text, Color dot)
        {
            var b = TitleUi.Button(null, TIcon.None, "tt-chip tt-filter", () => ApplyFilter(id, scroll: false), parent);
            var d = TitleUi.El("tt-filter__dot", b);
            d.style.backgroundColor = dot;
            TitleUi.Text(text, "tt-chip__text", b);
            b.userData = id;
            filterChips.Add(b);
        }

        private void ApplyFilter(string id, bool scroll)
        {
            filter = id;
            foreach (var c in filterChips) c.EnableInClassList("is-current", (string)c.userData == id);
            grid.Clear();
            cards.Clear();
            var legs = new List<NetworkLeg>();
            foreach (var l in IndiaNetwork.AllLegs())
            {
                if (id == "highlights" && !l.isHighlight) continue;
                if (id != "highlights" && id != "all" && l.corridorId != id) continue;
                legs.Add(l);
            }
            if (id == "all") legs.Sort((a, b) => (b.isHighlight ? 1 : 0).CompareTo(a.isHighlight ? 1 : 0)); // stable enough: highlights first
            foreach (var l in legs) grid.Add(Card(l));
            if (legs.Count > 0 && !legs.Exists(l => l.id == selectedId)) { selectedId = legs[0].id; selectedReversed = false; }
            UiKit.ApplyFont(grid);
            Refresh();
            if (cards.TryGetValue(selectedId ?? "", out var sel))
                gridScroll.schedule.Execute(() => gridScroll.ScrollTo(sel)).ExecuteLater(40);
            else gridScroll.scrollOffset = Vector2.zero;
        }

        private UiButton Card(NetworkLeg l)
        {
            string legId = l.id;
            var card = TitleUi.Button(null, TIcon.None, "tt-card", () => Select(legId), null);
            var stripe = TitleUi.El("tt-card__stripe", card);
            stripe.style.backgroundColor = TitleColors.Corridor(l.corridorId);
            var main = TitleUi.El("tt-card__main", card);
            var top = TitleUi.El("tt-card__top", main);
            var names = TitleUi.Text("", "tt-card__name", top);
            names.name = "names";
            var flip = TitleUi.Button(null, TIcon.Swap, "ui-icon-btn tt-card__flip", () => Flip(legId), top, 16f);
            flip.name = "flip";
            var sub = TitleUi.El("tt-card__sub", main);
            if (l.isHighlight)
            {
                TitleUi.Icon(TIcon.Star, 12f, TitleColors.Saffron, sub);
                TitleUi.Text(l.highlight, "tt-card__hl", sub);
            }
            else TitleUi.Text(TitleUi.CorridorName(l.corridorId) + (string.IsNullOrEmpty(l.terrain) ? "" : " · " + Terrain(l.terrain)), "tt-card__corr", sub);
            var meta = TitleUi.El("tt-card__meta", main);
            TitleUi.Text($"{TitleUi.Km(l.realKm)} · ~{Mathf.RoundToInt(l.minutes)} min · {Mathf.RoundToInt(l.maxKmh)} km/h", "tt-card__km", meta);
            if (NetworkPersistence.DrivenEither(l.from, l.to)) TitleUi.Icon(TIcon.Check, 13f, TitleColors.Green, meta);
            cards[legId] = card;
            return card;
        }

        private static string Terrain(string t) => string.IsNullOrEmpty(t) ? "" : char.ToUpperInvariant(t[0]) + t.Substring(1).Replace('-', ' ');

        private void Select(string legId)
        {
            if (selectedId == legId) { Flip(legId); return; } // a second tap turns it round
            selectedId = legId;
            selectedReversed = false;
            Refresh();
        }

        private void Flip(string legId)
        {
            if (selectedId != legId) { selectedId = legId; selectedReversed = false; }
            else selectedReversed = !selectedReversed;
            Refresh();
        }

        private void Refresh()
        {
            foreach (var kv in cards)
            {
                var l = IndiaNetwork.GetLeg(kv.Key);
                bool sel = kv.Key == selectedId;
                bool rev = sel && selectedReversed;
                kv.Value.EnableInClassList("is-current", sel);
                string a = rev ? l.to : l.from, b = rev ? l.from : l.to;
                UiKit.SetText(kv.Value.Q<Label>("names"), $"{TitleUi.Hub(a)} → {TitleUi.Hub(b)}");
                kv.Value.Q("flip").style.display = sel ? DisplayStyle.Flex : DisplayStyle.None;
            }
            var leg = selectedId != null ? IndiaNetwork.GetLeg(selectedId) : null;
            driveButton.Disabled = leg == null;
            if (leg != null)
            {
                string a = selectedReversed ? leg.to : leg.from, b = selectedReversed ? leg.from : leg.to;
                UiKit.SetText(driveLabel, $"{TitleUi.Hub(a)} → {TitleUi.Hub(b)}");
            }
        }

        public string SelectedRouteId
        {
            get
            {
                var leg = selectedId != null ? IndiaNetwork.GetLeg(selectedId) : null;
                return leg == null ? null : selectedReversed ? leg.reverseRouteId : leg.routeId;
            }
        }

        public void Drive()
        {
            string routeId = SelectedRouteId;
            if (routeId == null) return;
            host.Gm.State.settings.timeOfDay = setup.Time;
            host.Gm.StartQuickPlay(routeId, null, null);
        }

        /// <summary>Self-test: pick a leg as a tap would.</summary>
        internal void SimulateSelect(string legId, bool reversed)
        {
            selectedId = legId;
            selectedReversed = reversed;
            if (!cards.ContainsKey(legId)) ApplyFilter("all", scroll: true);
            Refresh();
        }
    }
}
