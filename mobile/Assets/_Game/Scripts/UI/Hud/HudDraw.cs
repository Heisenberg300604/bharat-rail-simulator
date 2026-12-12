// HudDraw — vector drawing for the driving HUD (Painter2D, no image assets): shared colours, rounded
// rectangles, and the HUD icons (shapes follow web/src/ui/HudIcons.jsx, drawn in a 24 x 24 box).

using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Hud
{
    public static class HudColors
    {
        // web/src/styles/global.css palette
        public static readonly Color Ink = new Color32(0xf4, 0xf6, 0xf9, 0xff);
        public static readonly Color Dim = new Color32(0xb6, 0xc2, 0xd2, 0xff);
        public static readonly Color Muted = new Color32(0x8b, 0x98, 0xab, 0xff);
        public static readonly Color Accent = new Color32(0xf2, 0xa9, 0x3b, 0xff); // signal saffron
        public static readonly Color Green = new Color32(0x38, 0xc9, 0x6b, 0xff);
        public static readonly Color Red = new Color32(0xef, 0x44, 0x44, 0xff);
        public static readonly Color Sky = new Color32(0x38, 0xbd, 0xf8, 0xff);
        public static readonly Color Amber = new Color32(0xfb, 0xbf, 0x24, 0xff);
        public static readonly Color Groove = new Color(1f, 1f, 1f, 0.07f);
        public static readonly Color GrooveLine = new Color(1f, 1f, 1f, 0.16f);
        public static readonly Color Thumb = new Color32(0xe9, 0xee, 0xf4, 0xff);
        public static readonly Color ThumbGrip = new Color(0.1f, 0.13f, 0.17f, 0.55f);

        public static Color WithAlpha(Color c, float a) { c.a = a; return c; }
    }

    public enum HudIconKind { None, Horn, Sand, Camera, Pause, Emergency, Eye, Play, Restart, Close }

    public static class HudDraw
    {
        public static void RoundedRect(Painter2D p, Rect r, float radius)
        {
            float rad = Mathf.Min(radius, r.width * 0.5f, r.height * 0.5f);
            float x = r.xMin, y = r.yMin, w = r.width, h = r.height;
            p.BeginPath();
            p.MoveTo(new Vector2(x + rad, y));
            p.LineTo(new Vector2(x + w - rad, y));
            p.ArcTo(new Vector2(x + w, y), new Vector2(x + w, y + rad), rad);
            p.LineTo(new Vector2(x + w, y + h - rad));
            p.ArcTo(new Vector2(x + w, y + h), new Vector2(x + w - rad, y + h), rad);
            p.LineTo(new Vector2(x + rad, y + h));
            p.ArcTo(new Vector2(x, y + h), new Vector2(x, y + h - rad), rad);
            p.LineTo(new Vector2(x, y + rad));
            p.ArcTo(new Vector2(x, y), new Vector2(x + rad, y), rad);
            p.ClosePath();
        }

        public static void FillRounded(Painter2D p, Rect r, float radius, Color c)
        {
            p.fillColor = c;
            RoundedRect(p, r, radius);
            p.Fill();
        }

        public static void StrokeRounded(Painter2D p, Rect r, float radius, Color c, float width)
        {
            p.strokeColor = c;
            p.lineWidth = width;
            RoundedRect(p, r, radius);
            p.Stroke();
        }

        public static void FillCircle(Painter2D p, Vector2 c, float r, Color col)
        {
            p.fillColor = col;
            p.BeginPath();
            p.Arc(c, r, Angle.Degrees(0f), Angle.Degrees(360f));
            p.ClosePath();
            p.Fill();
        }

        public static void Line(Painter2D p, Vector2 a, Vector2 b)
        {
            p.BeginPath();
            p.MoveTo(a);
            p.LineTo(b);
            p.Stroke();
        }

        /// <summary>Draw an icon in a 24 x 24 design box fitted (centred) into rect r.</summary>
        public static void Icon(Painter2D p, HudIconKind kind, Rect r, Color col)
        {
            if (kind == HudIconKind.None) return;
            float s = Mathf.Min(r.width, r.height) / 24f;
            Vector2 o = new Vector2(r.center.x - 12f * s, r.center.y - 12f * s);
            Vector2 P(float x, float y) => new Vector2(o.x + x * s, o.y + y * s);

            p.strokeColor = col;
            p.fillColor = col;
            p.lineWidth = 2f * s;
            p.lineJoin = LineJoin.Round;
            p.lineCap = LineCap.Round;

            switch (kind)
            {
                case HudIconKind.Horn:
                    // trumpet bell, filled, plus two sound arcs
                    p.BeginPath();
                    p.MoveTo(P(2.5f, 9.5f)); p.LineTo(P(7f, 9.5f)); p.LineTo(P(14.5f, 4.5f));
                    p.LineTo(P(14.5f, 19.5f)); p.LineTo(P(7f, 14.5f)); p.LineTo(P(2.5f, 14.5f));
                    p.ClosePath(); p.Fill();
                    p.BeginPath(); p.Arc(P(14.5f, 12f), 4.2f * s, Angle.Degrees(-42f), Angle.Degrees(42f)); p.Stroke();
                    p.BeginPath(); p.Arc(P(14.5f, 12f), 7.6f * s, Angle.Degrees(-46f), Angle.Degrees(46f)); p.Stroke();
                    break;

                case HudIconKind.Sand:
                    p.BeginPath();
                    p.MoveTo(P(7f, 4f)); p.LineTo(P(17f, 4f)); p.LineTo(P(14.5f, 11f)); p.LineTo(P(9.5f, 11f));
                    p.ClosePath(); p.Fill();
                    Line(p, P(5f, 20f), P(19f, 20f));
                    FillCircle(p, P(10f, 14.5f), 1.1f * s, col);
                    FillCircle(p, P(14f, 14.5f), 1.1f * s, col);
                    FillCircle(p, P(12f, 17f), 1.1f * s, col);
                    break;

                case HudIconKind.Camera:
                    p.BeginPath();
                    p.MoveTo(P(3f, 7.5f)); p.LineTo(P(7f, 7.5f)); p.LineTo(P(9f, 5f)); p.LineTo(P(15f, 5f));
                    p.LineTo(P(17f, 7.5f)); p.LineTo(P(21f, 7.5f)); p.LineTo(P(21f, 19f)); p.LineTo(P(3f, 19f));
                    p.ClosePath(); p.Stroke();
                    p.BeginPath(); p.Arc(P(12f, 13f), 3.5f * s, Angle.Degrees(0f), Angle.Degrees(360f)); p.ClosePath(); p.Stroke();
                    break;

                case HudIconKind.Pause:
                    FillRounded(p, new Rect(P(6f, 5f), new Vector2(4f * s, 14f * s)), 1f * s, col);
                    FillRounded(p, new Rect(P(14f, 5f), new Vector2(4f * s, 14f * s)), 1f * s, col);
                    break;

                case HudIconKind.Emergency:
                    p.BeginPath();
                    p.MoveTo(P(8f, 3f)); p.LineTo(P(16f, 3f)); p.LineTo(P(21f, 8f)); p.LineTo(P(21f, 16f));
                    p.LineTo(P(16f, 21f)); p.LineTo(P(8f, 21f)); p.LineTo(P(3f, 16f)); p.LineTo(P(3f, 8f));
                    p.ClosePath(); p.Stroke();
                    p.lineWidth = 2.4f * s;
                    Line(p, P(12f, 7.5f), P(12f, 13f));
                    FillCircle(p, P(12f, 16.6f), 1.4f * s, col);
                    break;

                case HudIconKind.Eye:
                    p.BeginPath();
                    p.MoveTo(P(2f, 12f));
                    p.BezierCurveTo(P(5.5f, 5.5f), P(18.5f, 5.5f), P(22f, 12f));
                    p.BezierCurveTo(P(18.5f, 18.5f), P(5.5f, 18.5f), P(2f, 12f));
                    p.ClosePath(); p.Stroke();
                    FillCircle(p, P(12f, 12f), 3.2f * s, col);
                    break;

                case HudIconKind.Play:
                    p.BeginPath();
                    p.MoveTo(P(7f, 4.5f)); p.LineTo(P(19.5f, 12f)); p.LineTo(P(7f, 19.5f));
                    p.ClosePath(); p.Fill();
                    break;

                case HudIconKind.Restart:
                    p.BeginPath(); p.Arc(P(12f, 12.5f), 7f * s, Angle.Degrees(-60f), Angle.Degrees(230f)); p.Stroke();
                    p.BeginPath();
                    p.MoveTo(P(13.5f, 2.5f)); p.LineTo(P(18.8f, 6.6f)); p.LineTo(P(12.6f, 8.6f));
                    p.ClosePath(); p.Fill();
                    break;

                case HudIconKind.Close:
                    Line(p, P(6f, 6f), P(18f, 18f));
                    Line(p, P(18f, 6f), P(6f, 18f));
                    break;
            }
        }
    }

    /// <summary>A vector icon element: draws itself only when its kind or colour changes.</summary>
    public class HudIcon : VisualElement
    {
        private HudIconKind kind;
        private Color color = HudColors.Ink;

        public HudIcon(HudIconKind kind, float size)
        {
            this.kind = kind;
            pickingMode = PickingMode.Ignore;
            AddToClassList("hud-icon");
            style.width = size;
            style.height = size;
            generateVisualContent += Draw;
        }

        public Color Color
        {
            get => color;
            set { if (color != value) { color = value; MarkDirtyRepaint(); } }
        }

        public HudIconKind Kind
        {
            get => kind;
            set { if (kind != value) { kind = value; MarkDirtyRepaint(); } }
        }

        private void Draw(MeshGenerationContext mgc) => HudDraw.Icon(mgc.painter2D, kind, contentRect, color);
    }
}
