// TitleUi — small helpers for the title, planner, quick play, interlude and loading screens: vector icons drawn
// with Painter2D (no image files; 24 x 24 design box like HudDraw), buttons built on the shared UiKit.UiButton,
// and the number/name formatting the screens share (web NetworkMap.jsx fmtMin, hubName).

using System;
using System.Globalization;
using BharatRailSim.Core;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Title
{
    public enum TIcon
    {
        None, Back, Swap, Star, Sun, Moon, Sunrise, Sunset, School, Records, Gear, Play, Close, Pin, Clock, Bolt,
        Seat, Save, Check, Plus, Minus, Fit, Route, Flag, Info,
    }

    public static class TitleColors
    {
        public static readonly Color Ink = HudColors.Ink;
        public static readonly Color Dim = HudColors.Dim;
        public static readonly Color Muted = HudColors.Muted;
        public static readonly Color Saffron = HudColors.Accent;
        public static readonly Color Green = HudColors.Green;
        public static readonly Color Sky = HudColors.Sky;
        public static readonly Color Dark = new Color32(0x17, 0x10, 0x03, 0xff); // text on saffron
        public static readonly Color Land = new Color32(0x16, 0x1e, 0x29, 0xff);
        public static readonly Color LandEdge = new Color(0.85f, 0.9f, 0.95f, 0.16f);
        public static readonly Color Sea = new Color32(0x0a, 0x0f, 0x16, 0xff);

        public static Color Hex(string hex, Color fallback)
        {
            return !string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex, out var c) ? c : fallback;
        }

        public static Color Corridor(string corridorId)
        {
            var c = IndiaNetwork.GetCorridor(corridorId);
            return Hex(c?.color, Saffron);
        }
    }

    public static class TitleDraw
    {
        public static void Icon(Painter2D p, TIcon kind, Rect r, Color col)
        {
            if (kind == TIcon.None) return;
            float s = Mathf.Min(r.width, r.height) / 24f;
            Vector2 o = new Vector2(r.center.x - 12f * s, r.center.y - 12f * s);
            Vector2 P(float x, float y) => new Vector2(o.x + x * s, o.y + y * s);
            void Circle(float x, float y, float rad, bool fill)
            {
                p.BeginPath(); p.Arc(P(x, y), rad * s, Angle.Degrees(0f), Angle.Degrees(360f)); p.ClosePath();
                if (fill) p.Fill(); else p.Stroke();
            }

            p.strokeColor = col;
            p.fillColor = col;
            p.lineWidth = 2f * s;
            p.lineJoin = LineJoin.Round;
            p.lineCap = LineCap.Round;

            switch (kind)
            {
                case TIcon.Back:
                    p.lineWidth = 2.4f * s;
                    p.BeginPath(); p.MoveTo(P(15f, 5f)); p.LineTo(P(8f, 12f)); p.LineTo(P(15f, 19f)); p.Stroke();
                    break;
                case TIcon.Swap:
                    HudDraw.Line(p, P(5f, 8f), P(19f, 8f));
                    p.BeginPath(); p.MoveTo(P(15f, 4f)); p.LineTo(P(19f, 8f)); p.LineTo(P(15f, 12f)); p.Stroke();
                    HudDraw.Line(p, P(19f, 16f), P(5f, 16f));
                    p.BeginPath(); p.MoveTo(P(9f, 12f)); p.LineTo(P(5f, 16f)); p.LineTo(P(9f, 20f)); p.Stroke();
                    break;
                case TIcon.Star:
                {
                    p.BeginPath();
                    for (int i = 0; i < 10; i++)
                    {
                        float a = (-90f + i * 36f) * Mathf.Deg2Rad;
                        float rad = i % 2 == 0 ? 10f : 4.3f;
                        var pt = P(12f + Mathf.Cos(a) * rad, 12.8f + Mathf.Sin(a) * rad);
                        if (i == 0) p.MoveTo(pt); else p.LineTo(pt);
                    }
                    p.ClosePath(); p.Fill();
                    break;
                }
                case TIcon.Sun:
                    Circle(12f, 12f, 4.2f, true);
                    for (int i = 0; i < 8; i++)
                    {
                        float a = i * 45f * Mathf.Deg2Rad;
                        HudDraw.Line(p, P(12f + Mathf.Cos(a) * 7f, 12f + Mathf.Sin(a) * 7f), P(12f + Mathf.Cos(a) * 9.6f, 12f + Mathf.Sin(a) * 9.6f));
                    }
                    break;
                case TIcon.Moon:
                    p.BeginPath();
                    p.Arc(P(12f, 12f), 8.5f * s, Angle.Degrees(-60f), Angle.Degrees(240f));
                    p.Arc(P(15.5f, 8.5f), 6.6f * s, Angle.Degrees(185f), Angle.Degrees(-5f), ArcDirection.CounterClockwise);
                    p.ClosePath(); p.Fill();
                    break;
                case TIcon.Sunrise:
                case TIcon.Sunset:
                    p.BeginPath(); p.Arc(P(12f, 16f), 5f * s, Angle.Degrees(180f), Angle.Degrees(360f)); p.ClosePath(); p.Fill();
                    HudDraw.Line(p, P(3f, 19.5f), P(21f, 19.5f));
                    for (int i = 0; i < 5; i++)
                    {
                        float a = (180f + 22.5f + i * 33.75f) * Mathf.Deg2Rad;
                        HudDraw.Line(p, P(12f + Mathf.Cos(a) * 7.6f, 16f + Mathf.Sin(a) * 7.6f), P(12f + Mathf.Cos(a) * 10f, 16f + Mathf.Sin(a) * 10f));
                    }
                    if (kind == TIcon.Sunrise) { p.BeginPath(); p.MoveTo(P(9.5f, 4.5f)); p.LineTo(P(12f, 2f)); p.LineTo(P(14.5f, 4.5f)); p.Stroke(); }
                    else { p.BeginPath(); p.MoveTo(P(9.5f, 2f)); p.LineTo(P(12f, 4.5f)); p.LineTo(P(14.5f, 2f)); p.Stroke(); }
                    break;
                case TIcon.School:
                    p.BeginPath(); p.MoveTo(P(2f, 9.5f)); p.LineTo(P(12f, 4.5f)); p.LineTo(P(22f, 9.5f)); p.LineTo(P(12f, 14.5f)); p.ClosePath(); p.Fill();
                    p.BeginPath(); p.MoveTo(P(6.5f, 12f)); p.LineTo(P(6.5f, 17f)); p.BezierCurveTo(P(9f, 19.5f), P(15f, 19.5f), P(17.5f, 17f)); p.LineTo(P(17.5f, 12f)); p.Stroke();
                    HudDraw.Line(p, P(21f, 10f), P(21f, 16f));
                    break;
                case TIcon.Records:
                    // a trophy cup
                    p.BeginPath(); p.MoveTo(P(7f, 4f)); p.LineTo(P(17f, 4f)); p.LineTo(P(17f, 9f));
                    p.BezierCurveTo(P(17f, 13.5f), P(14.5f, 15f), P(12f, 15f));
                    p.BezierCurveTo(P(9.5f, 15f), P(7f, 13.5f), P(7f, 9f)); p.ClosePath(); p.Fill();
                    p.BeginPath(); p.Arc(P(7f, 8.5f), 3f * s, Angle.Degrees(90f), Angle.Degrees(270f)); p.Stroke();
                    p.BeginPath(); p.Arc(P(17f, 8.5f), 3f * s, Angle.Degrees(-90f), Angle.Degrees(90f)); p.Stroke();
                    HudDraw.Line(p, P(12f, 15f), P(12f, 19f));
                    HudDraw.Line(p, P(8f, 20.5f), P(16f, 20.5f));
                    break;
                case TIcon.Gear:
                {
                    p.BeginPath();
                    for (int i = 0; i < 8; i++)
                    {
                        float a0 = (i * 45f - 11f) * Mathf.Deg2Rad, a1 = (i * 45f + 11f) * Mathf.Deg2Rad;
                        float a2 = (i * 45f + 22.5f - 9f) * Mathf.Deg2Rad, a3 = (i * 45f + 22.5f + 9f) * Mathf.Deg2Rad;
                        Vector2 Pt(float a, float rr) => P(12f + Mathf.Cos(a) * rr, 12f + Mathf.Sin(a) * rr);
                        if (i == 0) p.MoveTo(Pt(a0, 9.6f)); else p.LineTo(Pt(a0, 9.6f));
                        p.LineTo(Pt(a1, 9.6f)); p.LineTo(Pt(a2, 7.2f)); p.LineTo(Pt(a3, 7.2f));
                    }
                    p.ClosePath(); p.Stroke();
                    Circle(12f, 12f, 3f, false);
                    break;
                }
                case TIcon.Play:
                    p.BeginPath(); p.MoveTo(P(7f, 4.5f)); p.LineTo(P(19.5f, 12f)); p.LineTo(P(7f, 19.5f)); p.ClosePath(); p.Fill();
                    break;
                case TIcon.Close:
                    HudDraw.Line(p, P(6f, 6f), P(18f, 18f));
                    HudDraw.Line(p, P(18f, 6f), P(6f, 18f));
                    break;
                case TIcon.Pin:
                    p.BeginPath(); p.MoveTo(P(12f, 22f));
                    p.BezierCurveTo(P(6f, 15f), P(4.5f, 12f), P(4.5f, 9.5f));
                    p.Arc(P(12f, 9.5f), 7.5f * s, Angle.Degrees(180f), Angle.Degrees(360f));
                    p.BezierCurveTo(P(19.5f, 12f), P(18f, 15f), P(12f, 22f)); p.ClosePath(); p.Fill();
                    HudDraw.FillCircle(p, P(12f, 9.5f), 2.8f * s, new Color(0.06f, 0.08f, 0.11f, 1f));
                    break;
                case TIcon.Clock:
                    Circle(12f, 12f, 9f, false);
                    HudDraw.Line(p, P(12f, 12f), P(12f, 6.5f));
                    HudDraw.Line(p, P(12f, 12f), P(16f, 14f));
                    break;
                case TIcon.Bolt:
                    p.BeginPath(); p.MoveTo(P(13.5f, 2f)); p.LineTo(P(5f, 13.5f)); p.LineTo(P(11f, 13.5f)); p.LineTo(P(9.5f, 22f));
                    p.LineTo(P(19f, 9.5f)); p.LineTo(P(13f, 9.5f)); p.ClosePath(); p.Fill();
                    break;
                case TIcon.Seat:
                    // a passenger seat: back, cushion, legs
                    p.BeginPath(); p.MoveTo(P(7f, 3f)); p.LineTo(P(7f, 14f)); p.LineTo(P(18f, 14f)); p.Stroke();
                    HudDraw.FillRounded(p, new Rect(P(5f, 2.5f), new Vector2(4f * s, 13f * s)), 1.5f * s, col);
                    HudDraw.FillRounded(p, new Rect(P(7f, 12f), new Vector2(12f * s, 4f * s)), 1.5f * s, col);
                    HudDraw.Line(p, P(9f, 16f), P(8f, 21f));
                    HudDraw.Line(p, P(17f, 16f), P(18f, 21f));
                    break;
                case TIcon.Save:
                    p.BeginPath(); p.MoveTo(P(4f, 4f)); p.LineTo(P(17f, 4f)); p.LineTo(P(20f, 7f)); p.LineTo(P(20f, 20f)); p.LineTo(P(4f, 20f)); p.ClosePath(); p.Stroke();
                    HudDraw.FillRounded(p, new Rect(P(8f, 4f), new Vector2(7f * s, 5f * s)), 0.6f * s, col);
                    HudDraw.FillRounded(p, new Rect(P(7f, 13f), new Vector2(10f * s, 7f * s)), 0.6f * s, col);
                    break;
                case TIcon.Check:
                    p.lineWidth = 2.6f * s;
                    p.BeginPath(); p.MoveTo(P(5f, 12.5f)); p.LineTo(P(10f, 17.5f)); p.LineTo(P(19.5f, 6.5f)); p.Stroke();
                    break;
                case TIcon.Plus:
                    p.lineWidth = 2.4f * s;
                    HudDraw.Line(p, P(12f, 5f), P(12f, 19f)); HudDraw.Line(p, P(5f, 12f), P(19f, 12f));
                    break;
                case TIcon.Minus:
                    p.lineWidth = 2.4f * s;
                    HudDraw.Line(p, P(5f, 12f), P(19f, 12f));
                    break;
                case TIcon.Fit:
                    p.BeginPath(); p.MoveTo(P(4f, 9f)); p.LineTo(P(4f, 4f)); p.LineTo(P(9f, 4f)); p.Stroke();
                    p.BeginPath(); p.MoveTo(P(15f, 4f)); p.LineTo(P(20f, 4f)); p.LineTo(P(20f, 9f)); p.Stroke();
                    p.BeginPath(); p.MoveTo(P(20f, 15f)); p.LineTo(P(20f, 20f)); p.LineTo(P(15f, 20f)); p.Stroke();
                    p.BeginPath(); p.MoveTo(P(9f, 20f)); p.LineTo(P(4f, 20f)); p.LineTo(P(4f, 15f)); p.Stroke();
                    Circle(12f, 12f, 2.6f, true);
                    break;
                case TIcon.Route:
                    Circle(5.5f, 18.5f, 2.6f, true);
                    Circle(18.5f, 5.5f, 2.6f, true);
                    p.BeginPath(); p.MoveTo(P(5.5f, 18.5f)); p.BezierCurveTo(P(5.5f, 9f), P(18.5f, 15f), P(18.5f, 5.5f)); p.Stroke();
                    break;
                case TIcon.Info:
                    Circle(12f, 12f, 9.5f, false);
                    Circle(12f, 7.6f, 1.4f, true);
                    p.lineWidth = 2.4f * s;
                    HudDraw.Line(p, P(12f, 11f), P(12f, 17.5f));
                    break;
                case TIcon.Flag:
                    HudDraw.Line(p, P(5f, 3f), P(5f, 21f));
                    p.BeginPath(); p.MoveTo(P(5f, 4f)); p.LineTo(P(19f, 4f)); p.LineTo(P(15.5f, 8.5f)); p.LineTo(P(19f, 13f)); p.LineTo(P(5f, 13f)); p.ClosePath(); p.Fill();
                    break;
            }
        }

        public static TIcon TimeIcon(string timeOfDay) => timeOfDay switch
        {
            "morning" => TIcon.Sunrise,
            "evening" => TIcon.Sunset,
            "night" => TIcon.Moon,
            _ => TIcon.Sun,
        };

        public static Color TimeColor(string timeOfDay) => timeOfDay switch
        {
            "morning" => new Color32(0xff, 0xc9, 0x8a, 0xff),
            "evening" => new Color32(0xfb, 0x92, 0x3c, 0xff),
            "night" => new Color32(0xa5, 0xb4, 0xfc, 0xff),
            _ => new Color32(0xfd, 0xe6, 0x8a, 0xff),
        };
    }

    /// <summary>A vector icon element: redraws only when its kind or colour changes.</summary>
    public class TIconEl : VisualElement
    {
        private TIcon kind;
        private Color color;

        public TIconEl(TIcon kind, float size, Color color)
        {
            this.kind = kind;
            this.color = color;
            pickingMode = PickingMode.Ignore;
            AddToClassList("tt-icon");
            style.width = size;
            style.height = size;
            style.flexShrink = 0;
            generateVisualContent += m => TitleDraw.Icon(m.painter2D, this.kind, contentRect, this.color);
        }

        public TIcon Kind { get => kind; set { if (kind != value) { kind = value; MarkDirtyRepaint(); } } }
        public Color Color { get => color; set { if (color != value) { color = value; MarkDirtyRepaint(); } } }

        public void Set(TIcon k, Color c) { Kind = k; Color = c; }
    }

    public static class TitleUi
    {
        public static VisualElement El(string cls, VisualElement parent = null) => UiKit.El(cls, parent);
        public static Label Text(string text, string cls, VisualElement parent) => UiKit.Text(text, cls, parent);

        /// <summary>A tap button (UiKit.UiButton: fires on release, safe in scroll views) with an optional TIcon.</summary>
        public static UiButton Button(string text, TIcon icon, string cls, Action onClick, VisualElement parent = null,
                                      float iconSize = 20f, Color? iconColor = null)
        {
            var b = new UiButton(text, HudIconKind.None, 0f, cls);
            if (icon != TIcon.None)
            {
                var ic = new TIconEl(icon, iconSize, iconColor ?? TitleColors.Ink);
                ic.AddToClassList("tt-btn-icon");
                b.Insert(0, ic);
            }
            if (onClick != null) b.Clicked += onClick;
            parent?.Add(b);
            return b;
        }

        public static TIconEl Icon(TIcon kind, float size, Color color, VisualElement parent, string cls = null)
        {
            var e = new TIconEl(kind, size, color);
            if (cls != null) e.AddToClassList(cls);
            parent?.Add(e);
            return e;
        }

        /// <summary>web hubName: the short name ("Bhopal Jn"), else the name, else the code.</summary>
        public static string Hub(string code) => GameManager.HubName(code);

        /// <summary>web fmtMin: "3 h 30 min" / "45 min".</summary>
        public static string Minutes(float m)
        {
            if (m >= 60f) return $"{Mathf.FloorToInt(m / 60f)} h {Mathf.RoundToInt(m % 60f):00} min";
            return $"{Mathf.RoundToInt(m)} min";
        }

        /// <summary>"2,181 km" (web toLocaleString('en-IN') below a lakh).</summary>
        public static string Km(float km) => Mathf.RoundToInt(km).ToString("#,0", CultureInfo.InvariantCulture) + " km";

        /// <summary>"14:32" / "1:02:10" for a drive's elapsed seconds.</summary>
        public static string Elapsed(float seconds)
        {
            int s = Mathf.Max(0, Mathf.RoundToInt(seconds));
            int h = s / 3600, m = (s % 3600) / 60, r = s % 60;
            return h > 0 ? $"{h}:{m:00}:{r:00}" : $"{m}:{r:00}";
        }

        /// <summary>"Morning", "Afternoon", "Evening", "Night" (EnvironmentModel labels before the clock time).</summary>
        public static string TimeName(string timeOfDay)
        {
            var preset = BharatRailSim.World.EnvironmentModel.TimeOfDay(timeOfDay);
            string label = preset != null && !string.IsNullOrEmpty(preset.label) ? preset.label : timeOfDay;
            int dot = label.IndexOf(" ·", StringComparison.Ordinal);
            return dot > 0 ? label.Substring(0, dot) : label;
        }

        /// <summary>Corridor short name for cards (web NetworkMap CORRIDOR_SHORT is display text; the exported name is used).</summary>
        public static string CorridorName(string corridorId)
        {
            var c = IndiaNetwork.GetCorridor(corridorId);
            if (c == null) return corridorId ?? "";
            string n = c.name ?? corridorId;
            int paren = n.IndexOf(" (", StringComparison.Ordinal);
            return paren > 0 ? n.Substring(0, paren) : n;
        }
    }
}
