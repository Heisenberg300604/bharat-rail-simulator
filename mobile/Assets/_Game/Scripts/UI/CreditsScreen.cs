// CreditsScreen — the About / Credits window, opened from the title screen (About) and the pause menu (Credits).
//
//   CreditsScreen.Show(host, onClose)   builds the window into `host` (any VisualElement filling the screen) and
//                                       calls onClose after it closes (Done, X, or Android Back).
//
// Shows the app name and version (Application.version), the not-affiliated line, the privacy line, then the credits
// from Resources/Credits/credits.json. That file is GENERATED from the files the app ships
// (mobile/scripts/build-credits.mjs: model LICENSE files, the audio index JSONs / CREDITS.md tables, and
// web/docs/ASSET_CREDITS.md for the web's root sounds); never type credits here.
//
// Every CC BY item shows title, author, licence (name + URL as text), source and what was changed; a tap on it asks
// before opening the source page in the browser (Application.OpenURL only on that explicit tap). CC0 recordists are
// grouped in one paragraph.

using System;
using System.Collections.Generic;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI
{
    public sealed class CreditsScreen
    {
        public const string AppName = "Bharat Rail Simulator";
        public const string Disclaimer =
            "Fan-made simulator. Not affiliated with, endorsed by or connected to Indian Railways or the Government of India.";
        public const string Privacy =
            "No ads, no tracking, no data collected. Your settings, trips and records stay on this phone.";

        // ───────────────────────── credits.json (scripts/build-credits.mjs)

        [Serializable]
        public class Credit
        {
            public string kind, use, title, author, authorUrl, licence, licenceUrl, source, changes;
            public string[] files;
        }

        [Serializable]
        public class Recordist { public string name; public int files; }

        [Serializable]
        public class PublicDomain
        {
            public string licence, licenceUrl, note;
            public Recordist[] creators;
        }

        [Serializable]
        public class Software { public string title, author, licence, licenceUrl, source; }

        [Serializable]
        public class CreditsData
        {
            public Credit[] attribution;
            public PublicDomain cc0;
            public string[] own;
            public Software[] software;
        }

        private static CreditsData data;

        /// <summary>The credits list (loaded once from Resources/Credits/credits.json; empty if missing).</summary>
        public static CreditsData Data
        {
            get
            {
                if (data != null) return data;
                var ta = Resources.Load<TextAsset>("Credits/credits");
                if (ta != null) data = JsonUtility.FromJson<CreditsData>(ta.text);
                else Debug.LogError("[Credits] Resources/Credits/credits.json not found (run mobile/scripts/build-credits.mjs)");
                data ??= new CreditsData();
                data.attribution ??= new Credit[0];
                data.own ??= new string[0];
                data.software ??= new Software[0];
                return data;
            }
        }

        // ───────────────────────── public API

        /// <summary>The open window (null when closed).</summary>
        public static CreditsScreen Current { get; private set; }

        public static CreditsScreen Show(VisualElement host, Action onClose)
        {
            Current?.Close();
            var s = new CreditsScreen(host, onClose);
            Current = s;
            return s;
        }

        private readonly VisualElement layer;
        private readonly Action onClose, backClose;
        internal readonly ScrollView scroll;
        private bool closed;

        public bool IsOpen => !closed;

        private CreditsScreen(VisualElement host, Action onClose)
        {
            this.onClose = onClose;
            layer = UiKit.Layer(host, "cr-layer", "Credits/Credits");
            UiKit.Scrim(layer, "ui-scrim--dark", null);
            var safe = UiKit.SafeArea(layer, "cr-safe");
            var panel = UiKit.El("ui-sheet cr-panel", safe);
            panel.pickingMode = PickingMode.Position;

            // ── bar: title, close
            var bar = UiKit.El("cr-bar", panel);
            var titles = UiKit.El("cr-bar__titles", bar);
            UiKit.Text("ABOUT & CREDITS", "ui-eyebrow", titles);
            var name = UiKit.El("cr-brand", titles);
            UiKit.Text("Bharat Rail", "cr-brand__title", name);
            UiKit.Text("SIMULATOR", "cr-brand__sub", name);
            UiKit.Text("Version " + Application.version, "cr-version", name);
            UiKit.El("spacer", bar);
            var x = new UiButton(null, HudIconKind.Close, 20f, "ui-icon-btn cr-close");
            x.Clicked += Close;
            bar.Add(x);

            scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.AddToClassList("cr-scroll");
            scroll.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            scroll.mouseWheelScrollSize = 40f;
            panel.Add(scroll);
            var page = UiKit.El("cr-page", scroll);

            // ── about
            var about = UiKit.El("cr-about", page);
            UiKit.Text(Disclaimer, "cr-about__line", about);
            var priv = UiKit.El("cr-about__row", about);
            priv.Add(new HudIcon(HudIconKind.Check, 16f) { Color = HudColors.Green });
            UiKit.Text(Privacy, "cr-about__line cr-about__line--good", priv);

            var d = Data;
            var models = new List<Credit>();
            var sounds = new List<Credit>();
            foreach (var c in d.attribution) (c.kind == "model" ? models : sounds).Add(c);

            Section(page, "3D MODELS", "Creative Commons Attribution. Tap one to open its page.");
            var mg = UiKit.El("cr-grid", page);
            foreach (var c in models) Card(mg, c);

            Section(page, "SOUNDS", "Creative Commons Attribution. Tap one to open its page.");
            var sg = UiKit.El("cr-grid", page);
            foreach (var c in sounds) Card(sg, c);

            if (d.cc0 != null && d.cc0.creators != null && d.cc0.creators.Length > 0)
            {
                Section(page, "PUBLIC-DOMAIN SOUNDS (CC0)", null);
                var names = new List<string>();
                foreach (var r in d.cc0.creators) names.Add(r.name);
                var box = UiKit.El("cr-box", page);
                UiKit.Text(d.cc0.note, "cr-box__text", box);
                UiKit.Text(string.Join(", ", names) + ".", "cr-box__names", box);
                UiKit.Text($"{d.cc0.licence}: {d.cc0.licenceUrl}", "cr-box__url", box);
            }

            if (d.own.Length > 0)
            {
                Section(page, "MADE FOR THIS GAME", null);
                var box = UiKit.El("cr-box", page);
                foreach (var line in d.own) UiKit.Text(line, "cr-box__text", box);
            }

            if (d.software.Length > 0)
            {
                Section(page, "OPEN-SOURCE SOFTWARE", null);
                var g = UiKit.El("cr-grid", page);
                foreach (var s in d.software)
                    Card(g, new Credit { use = "", title = s.title, author = s.author, licence = s.licence, licenceUrl = s.licenceUrl, source = s.source });
            }

            UiKit.ApplyFont(layer);
            backClose = Close;
            UiBack.Push(backClose);
        }

        public void Close()
        {
            if (closed) return;
            closed = true;
            UiBack.Remove(backClose);
            foreach (var dlg in layer.Query(className: "ui-dialog-layer").ToList()) dlg.RemoveFromHierarchy();
            layer.RemoveFromHierarchy();
            if (Current == this) Current = null;
            onClose?.Invoke();
        }

        // ───────────────────────── pieces

        private static void Section(VisualElement page, string title, string sub)
        {
            var h = UiKit.El("cr-section", page);
            UiKit.Text(title, "ui-eyebrow cr-section__title", h);
            if (!string.IsNullOrEmpty(sub)) UiKit.Text(sub, "cr-section__sub", h);
        }

        /// <summary>One credit: what it is, "title", by author, licence + URL, source URL, changes. Tap: open the source.</summary>
        private void Card(VisualElement parent, Credit c)
        {
            var b = new UiButton(null, HudIconKind.None, 0f, "cr-card");
            parent.Add(b);
            if (!string.IsNullOrEmpty(c.use)) UiKit.Text(c.use.ToUpperInvariant(), "cr-card__use", b);
            UiKit.Text("\"" + c.title + "\"", "cr-card__title", b);
            UiKit.Text("by " + c.author, "cr-card__author", b);
            var lic = UiKit.El("cr-card__lic", b);
            UiKit.Text(c.licence, "cr-card__chip", lic);
            if (!string.IsNullOrEmpty(c.licenceUrl)) UiKit.Text(c.licenceUrl, "cr-card__url", lic);
            if (!string.IsNullOrEmpty(c.source)) UiKit.Text(c.source, "cr-card__src", b);
            if (!string.IsNullOrEmpty(c.changes)) UiKit.Text(c.changes, "cr-card__changes", b);
            string url = c.source;
            if (!string.IsNullOrEmpty(url))
                b.Clicked += () => UiDialog.Confirm(layer, "Open this page?", url, "Open", false, () => Application.OpenURL(url));
        }
    }
}
