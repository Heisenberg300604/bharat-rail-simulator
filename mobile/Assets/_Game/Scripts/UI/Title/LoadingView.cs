// LoadingView — the loading card (web src/ui/LoadingScreen.jsx): the game's name, the leg's code badge and full
// name, the time of day it runs in, a small animated stage (a WAP-7 and coaches rolling past OHE masts, drawn
// with Painter2D), the web's cycling "laying rails…" lines, a progress bar fed by GameManager.LoadProgress (scene
// load, world built, first frames settled) and a driving tip. When the drive begins it fades out over the new
// scene (450 ms, the web's LoadingLayer). At boot the same card is the splash (no leg).

using BharatRailSim.Core;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Title
{
    public sealed class LoadingView
    {
        public const float FadeSeconds = 0.45f;

        private readonly ScreenHost host;
        private VisualElement root, fill, stage;
        private Label step, percent;
        private float t0, leaveAt = -1f, shown;
        private int stepIndex = -1;
        private bool splash;

        // web LoadingScreen.jsx LOADING_STEPS (English)
        private static readonly string[] Steps =
        {
            "Laying 52 kg/m broad-gauge continuous welded rails…",
            "Energizing 25 kV AC 50 Hz overhead catenary line…",
            "Coupling the coach formation in the yard…",
            "Surveying cuttings, embankments, bridges and tunnels…",
            "WAP-7 dual-cab check & A9 air-brake pressure calibration…",
            "Checking multi-aspect colour light signalling (MACLS)…",
            "Line clear received — All systems ready for departure!",
        };

        // Short driving tips (web How to play, in the phone's words).
        private static readonly string[] Tips =
        {
            "Release the brakes first: A9 to REL until the brake pipe reads 5.0. Traction is cut below 4.75.",
            "A speed limit holds until the last coach has passed it.",
            "From 110 km/h a full-service stop needs about a kilometre.",
            "At a halt, wait for the guard's whistle before you power up.",
            "Bring the loco into the green zone by the STOP board and hold it there for 3 s.",
        };

        public LoadingView(ScreenHost host) { this.host = host; }

        public bool Leaving => leaveAt >= 0f;
        public bool Gone => leaveAt >= 0f && Time.realtimeSinceStartup - leaveAt >= FadeSeconds;

        public VisualElement Build(bool splash)
        {
            this.splash = splash;
            t0 = Time.realtimeSinceStartup;
            leaveAt = -1f;
            shown = 0f;
            stepIndex = -1;
            var gm = host.Gm;
            root = TitleUi.El("tt-loading");
            var card = TitleUi.El("tt-loading__card", root);

            // header: logo + leg badge
            var head = TitleUi.El("tt-loading__head", card);
            var logo = TitleUi.El("tt-loading__logo", head);
            TitleUi.Icon(TIcon.Gear, 26f, TitleColors.Saffron, logo);
            var names = TitleUi.El("tt-loading__names", logo);
            TitleUi.Text("BHARAT RAIL SIMULATOR", "tt-loading__brand", names);
            TitleUi.Text("Indian Railways · Broad Gauge (1676 mm)", "tt-loading__brandsub", names);
            string routeId = gm.State.routeId;
            if (!splash && IndiaNetwork.TryParseRouteId(routeId, out var a, out var b))
                TitleUi.Text($"{a} → {b}", "tt-loading__badge", head);

            if (!splash)
            {
                var info = TitleUi.El("tt-loading__info", card);
                TitleUi.Text(string.IsNullOrEmpty(gm.LoadingTitle) ? "LOADING" : gm.LoadingTitle.ToUpperInvariant(), "ui-eyebrow", info);
                TitleUi.Text(gm.LoadingSubtitle, "tt-loading__title", info);
                var tm = gm.TripManager;
                bool trip = tm.currentTrip != null && tm.currentLeg != null;
                string tod = trip ? tm.timeOfDay : gm.State.settings.timeOfDay;
                var row = TitleUi.El("tt-loading__time", info);
                TitleUi.Icon(TitleDraw.TimeIcon(tod), 16f, TitleDraw.TimeColor(tod), row);
                TitleUi.Text((trip ? NetworkTripManager.FormatClock(tm.clockMin) + " · " : "") + TitleUi.TimeName(tod) +
                             " · " + Weather(gm.State.settings.weather), "tt-loading__when", row);
            }

            stage = new VisualElement { pickingMode = PickingMode.Ignore };
            stage.AddToClassList("tt-loading__stage");
            stage.generateVisualContent += DrawStage;
            card.Add(stage);

            var barRow = TitleUi.El("tt-loading__barrow", card);
            var track = TitleUi.El("tt-loading__track", barRow);
            fill = TitleUi.El("tt-loading__fill", track);
            percent = TitleUi.Text("0%", "tt-loading__pct", barRow);
            step = TitleUi.Text(Steps[0], "tt-loading__step", card);
            if (!splash) TitleUi.Text("TIP  " + Tips[Random.Range(0, Tips.Length)], "ui-note tt-loading__tip", card);
            return root;
        }

        private static string Weather(string w) => w switch
        {
            "fog" => "Dense fog",
            "rain" => "Monsoon rain",
            "changing" => "Changing weather",
            _ => "Clear",
        };

        /// <summary>Start the fade-out (the drive has begun).</summary>
        public void Leave()
        {
            if (leaveAt >= 0f) return;
            leaveAt = Time.realtimeSinceStartup;
            root?.AddToClassList("is-leaving");
        }

        public void Tick()
        {
            if (root == null) return;
            float now = Time.realtimeSinceStartup;
            float t = now - t0;
            // progress: the real one while a leg loads; the splash just fills over its time
            float target = splash ? Mathf.Clamp01(t / 1.4f) : host.Gm.LoadProgress;
            if (Leaving) target = 1f;
            shown = Mathf.MoveTowards(shown, Mathf.Max(shown, target), Time.unscaledDeltaTime * 1.6f);
            fill.style.width = Length.Percent(Mathf.Max(4f, shown * 100f));
            UiKit.SetText(percent, HudText.Int(Mathf.RoundToInt(shown * 100f)) + "%");
            int si = Leaving || shown >= 0.999f ? Steps.Length - 1 : (int)(t / 0.42f) % (Steps.Length - 1);
            if (si != stepIndex) { stepIndex = si; UiKit.SetText(step, Steps[si]); }
            if (Leaving) host.LayerOpacity = 1f - Mathf.Clamp01((now - leaveAt) / FadeSeconds);
            stage.MarkDirtyRepaint();
        }

        // ───────────────────────── the stage: a train rolling along (the track moves, the train stays)

        private void DrawStage(MeshGenerationContext mgc)
        {
            var p = mgc.painter2D;
            var r = stage.contentRect;
            if (r.width <= 0f) return;
            float t = Time.realtimeSinceStartup - t0;
            float w = r.width, h = r.height;
            float railY = h * 0.80f;
            float speed = 140f; // panel units per second

            // sky band + distant OHE wires
            HudDraw.FillRounded(p, new Rect(0, 0, w, h), 12f, new Color32(0x0d, 0x18, 0x2b, 0xff));
            p.strokeColor = new Color(0.56f, 0.64f, 0.68f, 0.7f);
            p.lineWidth = 1.2f;
            HudDraw.Line(p, new Vector2(0, h * 0.17f), new Vector2(w, h * 0.17f));
            p.strokeColor = new Color(0.56f, 0.64f, 0.68f, 0.35f);
            HudDraw.Line(p, new Vector2(0, h * 0.24f), new Vector2(w, h * 0.24f));

            // OHE masts sliding past
            float mastGap = 190f;
            float off = (t * speed * 0.55f) % mastGap;
            for (float x = -off; x < w + mastGap; x += mastGap)
            {
                p.strokeColor = new Color(0.45f, 0.53f, 0.6f, 1f);
                p.lineWidth = 3f;
                HudDraw.Line(p, new Vector2(x, h * 0.12f), new Vector2(x, railY));
                p.lineWidth = 2f;
                HudDraw.Line(p, new Vector2(x, h * 0.17f), new Vector2(x + 26f, h * 0.17f));
            }

            // ballast, sleepers, rail
            HudDraw.FillRounded(p, new Rect(0, railY - 2f, w, h - railY + 2f), 0f, new Color32(0x1d, 0x1c, 0x1a, 0xff));
            float sl = 15f;
            float so = (t * speed) % sl;
            p.fillColor = new Color32(0x8c, 0x87, 0x7e, 0xff);
            for (float x = -so; x < w + sl; x += sl)
                HudDraw.FillRounded(p, new Rect(x, railY + 1f, 7f, 5f), 1f, new Color32(0x8c, 0x87, 0x7e, 0xff));
            p.strokeColor = new Color32(0xc4, 0xcf, 0xdb, 0xff);
            p.lineWidth = 2.2f;
            HudDraw.Line(p, new Vector2(0, railY), new Vector2(w, railY));

            // the train: WAP-7 (white, red band) + three blue ICF coaches, gently bobbing
            float bob = Mathf.Sin(t * 9f) * 0.6f;
            float bodyH = h * 0.34f;
            float top = railY - 6f - bodyH + bob;
            float x0 = w * 0.62f;
            // headlight beam
            p.fillColor = new Color(1f, 0.95f, 0.7f, 0.16f);
            p.BeginPath();
            p.MoveTo(new Vector2(x0 + 86f, top + bodyH * 0.35f));
            p.LineTo(new Vector2(w, top - bodyH * 0.1f));
            p.LineTo(new Vector2(w, top + bodyH * 0.95f));
            p.ClosePath(); p.Fill();
            // loco
            var loco = new Rect(x0, top, 88f, bodyH);
            HudDraw.FillRounded(p, loco, 6f, new Color32(0xef, 0xef, 0xea, 0xff));
            HudDraw.FillRounded(p, new Rect(x0, top + bodyH * 0.55f, 88f, bodyH * 0.16f), 0f, new Color32(0xc6, 0x28, 0x28, 0xff));
            HudDraw.FillRounded(p, new Rect(x0 + 70f, top + bodyH * 0.14f, 14f, bodyH * 0.3f), 2f, new Color32(0x1b, 0x2a, 0x3a, 0xff));
            HudDraw.FillCircle(p, new Vector2(x0 + 85f, top + bodyH * 0.35f), 2.6f, new Color(1f, 0.97f, 0.8f, 1f));
            // pantograph
            p.strokeColor = new Color(0.6f, 0.66f, 0.72f, 1f);
            p.lineWidth = 1.6f;
            p.BeginPath();
            p.MoveTo(new Vector2(x0 + 30f, top)); p.LineTo(new Vector2(x0 + 40f, h * 0.17f + 2f)); p.LineTo(new Vector2(x0 + 50f, top));
            p.Stroke();
            // coaches
            for (int i = 0; i < 4; i++)
            {
                float cx = x0 - (i + 1) * 96f;
                if (cx + 92f < 0f) break;
                HudDraw.FillRounded(p, new Rect(cx, top + 2f, 92f, bodyH - 2f), 5f, new Color32(0x24, 0x44, 0x8f, 0xff));
                HudDraw.FillRounded(p, new Rect(cx + 4f, top + bodyH * 0.22f, 84f, bodyH * 0.24f), 2f, new Color32(0x9c, 0xca, 0xd8, 0xff));
            }
            // wheels
            p.fillColor = new Color32(0x22, 0x22, 0x22, 0xff);
            for (float x = x0 - 4 * 96f; x < x0 + 88f; x += 24f)
                if (x > -10f) HudDraw.FillCircle(p, new Vector2(x + 12f, railY - 4f), 4f, new Color32(0x2a, 0x2a, 0x2a, 0xff));
        }
    }
}
