// VanModels — the luggage / brake / generator vans at the ends of passenger rakes (web world/models/vans.js and
// coaches.js vanShell / vanModelParts / vanDecals). Which coach is a van, and which way round: RakeLayout.VanAt.
//   lhb 'eog'  generator car   lhb 'slr'  LSLRD   icf 'slr'  SLR (blue, brick, Utkrisht)
// Far away: the coach shell with a two-row side texture (right side above, left below) and the X on the closed end.
// Close up: icf-slr / lhb-eog / lhb-slr.glb are whole vans and get only their lettering here (one transparent draw);
// the Utkrisht SLR is the web's own body (van-body-icf.bytes, written by web/scripts/golden/vans.mjs) on the running
// gear of the blue coach's model; the brick SLR has no model, as on the web.
// Van frame: the GUARD'S end is +x (web) = +z here. s = metres from that end.
//
// Canvas positions are the web's pixels (3072 wide); the canvases are painted at Scale of that. Tests/EditMode/VanTests.cs
// checks every line of text, the lettering quads and the far bodies against the web's.

using System;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;

[assembly: System.Runtime.CompilerServices.InternalsVisibleTo("BharatRailSim.Tests.EditMode")]

namespace BharatRailSim.Train
{
    public static class VanModels
    {
        private enum Win { Big, Plain, Louvre, Bars, Exit, Toilet }

        private struct Window
        {
            public float s0, s1, y0, y1;
            public Win kind;
            public Window(float s0, float s1, float y0, float y1, Win kind) { this.s0 = s0; this.s1 = s1; this.y0 = y0; this.y1 = y1; this.kind = kind; }
        }

        private struct Span { public float a, b; public Span(float a, float b) { this.a = a; this.b = b; } }

        private sealed class Layout { public Window[] windows; public Span[] doors, grilles, shutters; }

        internal struct Band { public float y0, y1; public int col; }

        internal sealed class Paint
        {
            public int body, roof, end, ink, strip = -1, frame = -1;
            public string art; // "humsafar" | "tejas" | "duronto"
            public Band[] bands = new Band[0];
        }

        internal sealed class Spec { public bool icf; public string layout; public Paint paint; }

        // ------------------------------------------------------------------ web VAN_LAYOUT

        private static readonly Dictionary<string, Layout> Layouts = new Dictionary<string, Layout>
        {
            {
                "lhb-eog", new Layout
                {
                    windows = new[] { new Window(0.55f, 1.26f, 2.14f, 3.07f, Win.Big), new Window(11.33f, 12.05f, 2.1f, 3.0f, Win.Plain), new Window(12.67f, 13.36f, 2.1f, 3.0f, Win.Plain) },
                    doors = new[] { new Span(1.7f, 2.58f) },
                    grilles = new[] { new Span(9.07f, 10.76f), new Span(13.95f, 15.64f), new Span(16.14f, 17.38f) },
                    shutters = new[] { new Span(20.4f, 21.86f) },
                }
            },
            {
                "lhb-slr", new Layout
                {
                    windows = new[]
                    {
                        new Window(0.42f, 1.06f, 2.05f, 3.12f, Win.Big), new Window(2.45f, 3.03f, 1.98f, 2.62f, Win.Louvre),
                        Seat(0), Seat(1), Seat(2), Seat(3), Seat(4), Seat(5), // passenger seats
                        new Window(12.88f, 13.5f, 1.98f, 3.02f, Win.Toilet),
                        new Window(16.15f, 16.74f, 1.98f, 2.62f, Win.Louvre), new Window(17.6f, 18.19f, 1.98f, 2.62f, Win.Louvre), // Divyangjan compartment
                    },
                    doors = new[] { new Span(1.45f, 2.2f), new Span(11.7f, 12.5f), new Span(15.0f, 15.8f) },
                    grilles = new Span[0],
                    shutters = new[] { new Span(19.96f, 21.58f) },
                }
            },
            {
                "icf-slr", new Layout
                {
                    windows = new[]
                    {
                        Icf(1.6f, 0.57f, Win.Bars), Icf(2.42f, 0.57f, Win.Louvre), // guard
                        Icf(6.53f, 0.57f, Win.Bars), Icf(7.27f, 0.57f, Win.Exit), Icf(8.01f, 0.57f, Win.Bars), Icf(10.19f, 0.58f, Win.Louvre),
                        Icf(12.48f, 0.58f, Win.Bars), Icf(13.29f, 0.58f, Win.Exit), Icf(14.1f, 0.58f, Win.Bars), Icf(14.91f, 0.58f, Win.Bars),
                    },
                    doors = new[] { new Span(0.42f, 1.2f), new Span(8.97f, 9.75f), new Span(11.19f, 11.97f) },
                    grilles = new Span[0],
                    shutters = new[] { new Span(3.81f, 5.17f), new Span(17.28f, 18.69f) },
                }
            },
        };

        private static Window Seat(int i) => new Window(6.55f + i * 0.84f, 7.12f + i * 0.84f, 1.98f, 2.62f, Win.Louvre);
        private static Window Icf(float s, float w, Win kind) => new Window(s, s + w, 2.13f, 2.67f, kind);

        // ------------------------------------------------------------------ web LHB_PAINT, vanSpec

        private static Band B(float y0, float y1, int col) => new Band { y0 = y0, y1 = y1, col = col };

        private static Paint LhbPaint(string scheme)
        {
            switch (scheme)
            {
                case "slr": return new Paint { body = 0x93969b, bands = new[] { B(2.78f, 3.08f, 0xcf3338), B(1.5f, 1.76f, 0x5b8fd6) }, strip = 0xe9ad1b, roof = 0xb4b7bb, end = 0xa3a6aa, ink = 0x26305e };
                case "humsafar": return new Paint { body = 0x27b2d3, art = scheme, roof = 0xeef0ef, end = 0xd9dcdc, ink = 0x17324a };
                case "tejas": return new Paint { body = 0xf6a326, art = scheme, roof = 0xc9ccce, end = 0x9a9ea2, ink = 0x4a1d10 };
                case "duronto": return new Paint { body = 0x9cbd3a, art = scheme, roof = 0xb8bbbd, end = 0x9a9ea2, ink = 0x1f3318 };
                default: return new Paint { body = 0xb4b7bb, bands = new[] { B(3.2f, 3.46f, 0xc8262b), B(1.77f, 2.0f, 0x4f9fdc) }, strip = 0xe9ad1b, roof = 0xb4b7bb, end = 0xa3a7ab, ink = 0x26305e };
            }
        }

        /// <summary>Web isVanKey: "lhb-eog", "lhb-slr", "lhb-eog-humsafar", "icf-blue-slr", ...</summary>
        public static bool IsVanKey(string key) => key != null && (key.Contains("-eog") || key.EndsWith("-slr"));

        /// <summary>Which end is the plain closed wall: -1 = away from the guard (EOG), +1 = the guard's end (SLRs).</summary>
        public static int OuterEnd(string key) => key.Contains("-eog") ? -1 : 1;

        /// <summary>Web vanSpec(key, icfLivery); body/band = the ICF livery's paint and paint2.</summary>
        internal static Spec SpecOf(string key, int body, int band)
        {
            if (key.StartsWith("icf"))
            {
                bool utk = key.StartsWith("icf-utkrisht");
                return new Spec
                {
                    icf = true, layout = "icf-slr",
                    paint = new Paint
                    {
                        body = body, bands = new[] { utk ? B(1.54f, 1.66f, 0x9a1c22) : B(2.05f, 2.75f, band) }, strip = 0xe8b400, roof = 0xc4c0b6, end = body,
                        ink = utk ? 0x22409a : 0xf0cf4a, frame = key == "icf-blue-slr" ? 0x84c6cc : -1,
                    },
                };
            }
            string[] p = key.Split('-');
            return new Spec { layout = "lhb-" + p[1], paint = LhbPaint(p.Length > 2 ? p[2] : p[1]) };
        }

        // ------------------------------------------------------------------ canvas layout (web pixels)

        public const float Scale = 0.5f;
        private const int TexW = 3072, RowH = 384, TexH = 1024, HalfPx = 248;
        /// <summary>Part of the texture height the two side rows take.</summary>
        private const float SideShare = RowH * 2f / TexH;

        /// <summary>Web VAN_END: the closed end wall (m = metres right of the middle seen from outside, y above the rail).</summary>
        private struct EndWall { public float w, y0, y1, panelM, panelY0, panelY1, proud, xM, xY0, xY1, xBar, wall; public bool panel; }
        private static readonly EndWall LhbEnd = new EndWall { w = 2.9f, y0 = 1.08f, y1 = 3.9f, panel = true, panelM = 0.83f, panelY0 = 1.2f, panelY1 = 3.836f, proud = 0.07f, xM = 0.43f, xY0 = 2.49f, xY1 = 3.77f, xBar = 0.155f };
        private static readonly EndWall IcfEnd = new EndWall { w = 3.0f, y0 = 1.12f, y1 = 3.6f, xM = 0.4f, xY0 = 2.3f, xY1 = 3.45f, xBar = 0.15f, wall = 0.1245f };

        private static float EndScale(EndWall e) => 2f * HalfPx / (e.y1 - e.y0);
        private static Vector2 EndPixel(EndWall e, int half, float m, float y)
        {
            float k = EndScale(e);
            return new Vector2(4 + half * 600 + (m + e.w / 2) * k, RowH * 2 + 4 + (e.y1 - y) * k - half * HalfPx);
        }

        /// <summary>Tests: every line written (string, x, y, size, align, max width, Devanagari), web pixels.</summary>
        internal static Action<string, float, float, float, int, float, bool> TextLog;

        private static int Shade(int rgb, float k)
        {
            int f(int v) => (int)MathF.Floor(MathF.Min(255f, v * k) + 0.5f);
            return f((rgb >> 16) & 255) << 16 | f((rgb >> 8) & 255) << 8 | f(rgb & 255);
        }

        private static readonly GradStop[] SideShade =
        {
            new GradStop(0f, 0xffffff, 0.08f), new GradStop(0.5f, 0xffffff, 0f), new GradStop(0.82f, 0x281e14, 0.06f), new GradStop(1f, 0x281e14, 0.28f),
        };

        /// <summary>Web makeVanTexture: both sides and the closed end wall; alpha = the lit-window mask.</summary>
        internal static CoachCanvas PaintVan(Spec van)
        {
            var g = new CoachCanvas(TexW, TexH, Scale);
            var glow = new CoachCanvas(TexW, TexH, Scale);
            glow.Clear(CoachCanvas.Hex(0));
            for (int row = 0; row < 2; row++)
            {
                g.ClipRows(row * RowH, (row + 1) * RowH);
                PaintSide(g, glow, van, row * RowH, row == 0, false);
            }
            g.ClipOff();
            g.FillRect(0, RowH * 2, TexW, TexH - RowH * 2, CoachCanvas.Hex(van.paint.end));
            for (int half = 0; half < 2; half++) PaintEnd(g, glow, van, half, 0);
            for (int i = 0; i < g.px.Length; i++) g.px[i].a = glow.px[i].r;
            return g;
        }

        private static void PaintSide(CoachCanvas g, CoachCanvas glow, Spec van, float oy, bool mirror, bool lettersOnly)
        {
            bool icf = van.icf;
            var paint = van.paint;
            var lay = Layouts[van.layout];
            float L = icf ? CoachTextures.IcfLength : CoachTextures.LhbLength;
            float bottom = icf ? CoachTextures.IcfBottom : CoachTextures.LhbBottom, topY = icf ? CoachTextures.IcfTop : CoachTextures.LhbTop;
            float kx = TexW / L, ky = RowH / (topY - bottom);
            float X(float s0, float s1) => (mirror ? L - s1 : s0) * kx;
            float Y(float y) => oy + (topY - y) * ky;
            void FillC(float s0, float y0, float s1, float y1, Color32 c, bool mask = false) => (mask ? glow : g).FillRect(X(s0, s1), Y(y1), (s1 - s0) * kx, (y1 - y0) * ky, c);
            void Fill(float s0, float y0, float s1, float y1, int rgb, bool mask = false) => FillC(s0, y0, s1, y1, CoachCanvas.Hex(rgb), mask);
            void Round(float s0, float y0, float s1, float y1, float r, int rgb, bool mask = false) =>
                (mask ? glow : g).FillRoundRect(X(s0, s1), Y(y1), (s1 - s0) * kx, (y1 - y0) * ky, r * kx, CoachCanvas.Hex(rgb));
            void Text(string str, float s, float y, float h, bool deva = false, float max = 0f)
            {
                float size = MathF.Floor(h * ky + 0.5f);
                TextLog?.Invoke(str, X(s, s), Y(y), size, 0, max * kx, deva);
                if (deva && !CoachTextures.Engine.Indic) return;
                g.Text(str, deva ? CoachFont.Devanagari : CoachFont.Sans, size, X(s, s), Y(y), 0, CoachCanvas.Hex(paint.ink), max * kx);
            }
            void Roundel(float s, float y)
            {
                // the small round emblem below the windows: red ring, white disc, red locomotive front (simplified)
                float cx = X(s, s), cy = Y(y), r = 0.12f * ky;
                foreach (var (k, col) in new[] { (1f, 0xc8322a), (0.74f, 0xf4efe6), (0.42f, 0xc8322a) })
                    g.FillRoundRect(cx - r * k, cy - r * k, 2 * r * k, 2 * r * k, r * k, CoachCanvas.Hex(col));
            }

            if (!lettersOnly)
            {
                // ---- paint
                Fill(0, bottom, L, topY, paint.body);
                if (paint.art == "humsafar") PaintHumsafar(g, L, kx, oy, Y);
                else if (paint.art != null)
                {
                    DrawImage(g, LiveryArt.Paint(paint.art), 0, Y(3.38f), TexW, (3.38f - 1.06f) * ky); // the same painted side as the coaches
                    Fill(0, 3.38f, L, topY, paint.roof);
                }
                foreach (var b in paint.bands) Fill(0, b.y0, L, b.y1, b.col);

                // ---- louvred grilles and rolling shutters
                void Slats(float s0, float s1, float y0, float y1, int dark, int light, float pitch)
                {
                    Fill(s0, y0, s1, y1, dark);
                    for (float y = y0 + pitch * 0.4f; y < y1 - 0.02f; y += pitch) Fill(s0 + 0.03f, y, s1 - 0.03f, y + pitch * 0.5f, light);
                }
                int shutterCol = paint.art != null ? 0xa9adb0 : icf ? Shade(paint.body, 0.86f) : Shade(paint.body, 0.94f);
                foreach (var q in lay.grilles)
                {
                    Fill(q.a - 0.05f, 1.45f, q.b + 0.05f, 3.28f, 0x6d7175);
                    Slats(q.a, q.b, 1.5f, 3.23f, 0x3a3d40, 0x7e8286, 0.075f);
                }
                foreach (var q in lay.shutters)
                {
                    float top = icf ? 3.2f : 3.28f;
                    FillC(q.a - 0.07f, 1.12f, q.b + 0.07f, top + 0.07f, CoachCanvas.Hex(0, 0.45f));
                    Slats(q.a, q.b, 1.16f, top, Shade(shutterCol, 0.68f), shutterCol, 0.11f);
                    if (icf) foreach (var b in paint.bands) Slats(q.a, q.b, b.y0, b.y1, Shade(b.col, 0.72f), b.col, 0.11f); // the band runs across the shutter
                }

                // ---- windows
                foreach (var w in lay.windows)
                {
                    float s0 = w.s0, s1 = w.s1, y0 = w.y0, y1 = w.y1;
                    if (w.kind == Win.Big || w.kind == Win.Plain)
                    {
                        bool big = w.kind == Win.Big;
                        Round(s0 - 0.06f, y0 - 0.06f, s1 + 0.06f, y1 + 0.06f, 0.14f, 0x0d0f11);
                        Round(s0, y0, s1, y1, 0.1f, big ? 0x8d9a9a : 0x4d5a60);
                        FillC(s0 + 0.05f, y1 - 0.2f, s1 - 0.05f, y1 - 0.08f, CoachCanvas.Hex(0xffffff, 0.14f));
                        if (big) Fill(s0 - 0.02f, y1 - 0.36f, s1 + 0.02f, y1 - 0.3f, 0x0d0f11); // the hinged top pane
                        Round(s0, y0, s1, y1, 0.1f, big ? 0xfff0cf : 0x4a4130, true);
                        continue;
                    }
                    int frame = van.layout == "lhb-slr" && w.kind == Win.Louvre ? 0xcdd2d4 : paint.frame >= 0 ? (w.kind == Win.Exit ? 0xb3221f : paint.frame) : 0x2a2d30;
                    Round(s0 - 0.04f, y0 - 0.04f, s1 + 0.04f, y1 + 0.04f, 0.08f, frame);
                    if (w.kind == Win.Toilet)
                    {
                        // frosted glass with a louvred top third
                        Round(s0, y0, s1, y1, 0.07f, 0x7f8b90);
                        float yl = y1 - (y1 - y0) * 0.34f;
                        Fill(s0 + 0.03f, yl, s1 - 0.03f, y1 - 0.03f, 0x3a4146);
                        for (float y = yl + 0.03f; y < y1 - 0.05f; y += 0.06f) Fill(s0 + 0.03f, y, s1 - 0.03f, y + 0.03f, 0x8f989c);
                        Round(s0, y0, s1, yl, 0.07f, 0x5d5340, true);
                    }
                    else if (w.kind == Win.Louvre)
                    {
                        Round(s0, y0, s1, y1, 0.05f, icf ? 0xc4c9cc : 0xa9c9c6);
                        for (int k = 1; k < 7; k++) { float y = y0 + (y1 - y0) * k / 7f; FillC(s0 + 0.03f, y - 0.012f, s1 - 0.03f, y + 0.006f, CoachCanvas.Rgba(50, 60, 66, 0.75f)); }
                        Fill(s0, y0, s1, y1, 0x3b3326, true);
                    }
                    else
                    {
                        // open shutter with bars; Exit = the red emergency window
                        Round(s0, y0, s1, y1, 0.05f, 0x14181b);
                        int bar = w.kind == Win.Exit ? 0xc4262a : 0xb8bcbf;
                        for (int k = 1; k <= 4; k++) { float y = y0 + (y1 - y0) * k / 5f; Fill(s0, y - 0.011f, s1, y + 0.011f, bar); }
                        if (w.kind == Win.Exit) foreach (float s in new[] { s0 + 0.02f, (s0 + s1) / 2, s1 - 0.05f }) Fill(s, y0, s + 0.03f, y1, bar);
                        Fill(s0, y0, s1, y1, 0xffe2a8, true);
                    }
                }

                // ---- hinged doors
                foreach (var d in lay.doors)
                {
                    float top = icf ? 3.3f : 3.26f, m = (d.a + d.b) / 2;
                    FillC(d.a - 0.03f, 1.14f, d.b + 0.03f, top + 0.03f, CoachCanvas.Rgba(10, 12, 14, 0.75f));
                    Fill(d.a, 1.17f, d.b, top, Shade(paint.body, icf || paint.art != null ? 0.9f : 0.93f));
                    if (icf)
                    {
                        foreach (var b in paint.bands) Fill(d.a, b.y0, d.b, b.y1, b.col);
                        Fill(m - 0.22f, 2.2f, m + 0.22f, 2.75f, 0x26292c);
                        for (int k = 0; k < 6; k++) Fill(m - 0.2f, 2.24f + k * 0.085f, m + 0.2f, 2.29f + k * 0.085f, 0xc4c9cc);
                    }
                    else
                    {
                        Round(m - 0.19f, 2.1f, m + 0.19f, 3.06f, 0.1f, 0x0d0f11);
                        Round(m - 0.14f, 2.15f, m + 0.14f, 3.01f, 0.08f, 0x2c3a42);
                        Round(m - 0.14f, 2.15f, m + 0.14f, 3.01f, 0.08f, 0x8d7d5c, true);
                    }
                    Fill(d.b - 0.12f, 1.95f, d.b - 0.07f, 2.12f, 0xdadcde); // handle
                }
            }

            // ---- lettering
            if (van.layout == "lhb-eog")
            {
                Text("गार्ड", 3.2f, 2.92f, 0.14f, true);
                Text("GUARD", 3.2f, 2.76f, 0.12f);
                Text("सामान ब्रेक और जेनरेटर कार", 6.2f, 2.82f, 0.22f, true, 2.9f);
                Text("LUGGAGE BRAKE & GENERATOR CAR", 6.2f, 2.56f, 0.19f, false, 3.1f);
                Text("सामान", 22.6f, 1.62f, 0.16f, true);
                Text("LUGGAGE", 22.6f, 1.42f, 0.13f);
                Roundel(12.36f, 1.58f);
                if (!lettersOnly)
                {
                    foreach (float s in new[] { 11.7f, 13.0f }) Fill(s - 0.52f, 3.24f, s + 0.52f, 3.38f, 0xe4e6e6); // blank label strips over the windows
                    Fill(18.3f, 2.45f, 19.2f, 2.95f, paint.art != null ? 0x8a2a22 : 0x9fb0b4); // train-name plate
                }
            }
            else if (van.layout == "lhb-slr")
            {
                Text("गार्ड", 2.62f, 3.27f, 0.13f, true);
                Text("GUARD", 2.62f, 3.12f, 0.11f);
                Roundel(9.9f, 1.38f);
                Text("सामान ब्रेक और जेनरेटर कार", 6.7f, 3.42f, 0.21f, true, 3.2f);
                Text("LUGGAGE BRAKE & GENERATOR CAR", 6.65f, 3.18f, 0.19f, false, 3.7f);
                Text("दिव्यांगजन के लिए", 17.2f, 3.4f, 0.14f, true, 2f);
                Text("FOR PERSONS WITH DISABILITIES", 17.2f, 3.22f, 0.12f, false, 2.3f);
                Text("सामान", 19.2f, 3.4f, 0.14f, true);
                Text("LUGGAGE", 19.2f, 3.24f, 0.12f);
                if (lettersOnly) return; // the fittings below are modelled
                Fill(4.7f, 2.62f, 5.02f, 3.02f, 0xc9cdd0); // vent grille
                for (float y = 2.66f; y < 2.98f; y += 0.045f) Fill(4.74f, y, 4.98f, y + 0.025f, 0x4a4e52);
                Fill(8.8f, 3.24f, 9.92f, 3.4f, 0xd9dbd6); // reservation-chart strips
                Fill(10.02f, 3.24f, 11.14f, 3.4f, 0xd9dbd6);
            }
            else
            {
                Text("गार्ड", 1.62f, 3.12f, 0.11f, true);
                Text("GUARD", 1.62f, 2.98f, 0.1f);
                foreach (float s in new[] { 3.15f, 20.5f })
                {
                    Text("सामान", s, 3.36f, 0.15f, true);
                    Text("LUGGAGE", s, 3.17f, 0.15f);
                }
                foreach (float s in new[] { 7.55f, 14.0f })
                {
                    Text("द्वितीय श्रेणी", s, 3.32f, 0.15f, true);
                    Text("SECOND CLASS", s, 3.12f, 0.13f);
                }
                foreach (float s in new[] { 8.62f, 12.33f }) Text("II", s, 3.34f, 0.16f); // class mark beside the passenger doors
            }
            if (lettersOnly) return;

            // ---- end strips, seams, sun and dirt
            if (paint.strip >= 0) foreach (float s in new[] { 0f, L - 0.16f }) Fill(s, bottom, s + 0.16f, topY - 0.02f, paint.strip);
            FillC(0, 1.3f, L, 1.315f, CoachCanvas.Hex(0, 0.16f));
            g.MRect(0, oy, TexW, RowH);
            g.FlushLinear(0, oy, 0, oy + RowH, SideShade);
        }

        private static readonly (string str, bool deva)[] Dates = { ("टेयर", true), ("TARE", false), ("पी ओ एच", true), ("POH", false), ("वापसी", true), ("RETURN", false) };

        /// <summary>Web paintEnd: one half (0 upper, 1 lower) of the closed end wall.</summary>
        private static void PaintEnd(CoachCanvas g, CoachCanvas glow, Spec van, int half, float dy)
        {
            bool icf = van.icf;
            EndWall e = icf ? IcfEnd : LhbEnd;
            float k = EndScale(e);
            Vector2 o = EndPixel(e, half, 0, 0);
            float clipTop = RowH * 2 + dy, clipX = o.x - e.w / 2 * k - 4, clipW = e.w * k + 8, clipH = HalfPx + 8;
            g.ClipRows(clipTop, clipTop + clipH);
            float X(float m) => o.x + m * k;
            float Y(float y) => o.y - y * k + dy;
            void Text(string str, float m, float y, float size, bool deva, int rgb, int align = 0, float max = 0.74f)
            {
                float px = MathF.Round(size * k, 1);
                TextLog?.Invoke(str, X(m), Y(y), px, align, max * k, deva);
                if (Y(y) + px / 2 < clipTop || Y(y) - px / 2 > clipTop + clipH || deva && !CoachTextures.Engine.Indic) return; // on the other half
                g.Text(str, deva ? CoachFont.Devanagari : CoachFont.Sans, px, X(m), Y(y), align, CoachCanvas.Hex(rgb), max * k);
            }
            void Line(float x, float y, float w, float h, Color32 c)
            {
                float y0 = MathF.Max(y, clipTop), y1 = MathF.Min(y + h, clipTop + clipH);
                if (y1 > y0) g.FillRect(x, y0, w, y1 - y0, c);
            }
            void Frame(float m0, float m1, float y0, float y1, Color32 c, float lw = 1.5f)
            {
                float hl = MathF.Max(lw, 1f / g.k) / 2, x = X(m0), y = Y(y1), w = (m1 - m0) * k, h = (y1 - y0) * k;
                Line(x - hl, y - hl, w + 2 * hl, 2 * hl, c);
                Line(x - hl, y + h - hl, w + 2 * hl, 2 * hl, c);
                Line(x - hl, y + hl, 2 * hl, h - 2 * hl, c);
                Line(x + w - hl, y + hl, 2 * hl, h - 2 * hl, c);
            }
            void Table(float m0, float m1, float y0, float y1, int cols, int rows, int rgb)
            {
                var c = CoachCanvas.Hex(rgb);
                Frame(m0, m1, y0, y1, c);
                for (int i = 1; i < cols; i++) Line(X(m0 + (m1 - m0) * i / cols) - 0.5f, Y(y1), 1f, (y1 - y0) * k, c);
                for (int i = 1; i < rows; i++) Line(X(m0), Y(y0 + (y1 - y0) * i / rows) - 0.5f, (m1 - m0) * k, 1f, c);
            }

            if (icf)
            {
                const int ink = 0xe8e4d2;
                Text("एस एल आर", -1.0f, 3.12f, 0.14f, true, ink);
                Text("SLR", -1.0f, 2.92f, 0.17f, false, ink);
                for (int n = 0; n < Dates.Length; n++) Text(Dates[n].str, 0.88f, 2.6f - n * 0.11f, 0.085f, Dates[n].deva, ink, -1);
                Table(-1.3f, -0.72f, 2.2f, 2.55f, 3, 4, 0xd8d4c4);
            }
            else
            {
                const int ink = 0x2a3470;
                bool slr = van.layout == "lhb-slr";
                // the sealed gangway: folded edges down both sides and along the top
                Frame(-0.64f, 0.64f, 1.0f, 3.65f, CoachCanvas.Hex(0, 0.3f));
                Frame(-0.83f, 0.83f, 1.0f, 3.77f, CoachCanvas.Hex(0, 0.3f));
                // left: overhead-wire warning, speed plate, power table, battery box
                string[] warn = { "सावधान", "WARNING", "ELECTRIC WIRES", "OVERHEAD" };
                for (int n = 0; n < 4; n++) Text(warn[n], -1.14f, 3.6f - n * 0.09f, 0.07f, n == 0, 0xc0262b, 0, 0.5f);
                Frame(-1.24f, -1.06f, 3.04f, 3.2f, CoachCanvas.Hex(0x2b2d2f));
                Text("160", -1.15f, 3.13f, 0.08f, false, 0x2b2d2f);
                Table(-1.3f, -1.0f, 2.7f, 2.96f, 3, 4, 0x2b2d2f);
                Frame(-1.43f, -1.22f, 1.58f, 2.07f, CoachCanvas.Hex(0, 0.55f));
                // right: coach code, tare / overhaul dates
                Text("AC UNITS ARE", 1.14f, 3.6f, 0.06f, false, ink, 0, 0.55f);
                Text("CHARGED WITH", 1.14f, 3.52f, 0.06f, false, ink, 0, 0.55f);
                Text("R 407 C GAS", 1.14f, 3.44f, 0.06f, false, ink, 0, 0.55f);
                Text(slr ? "एल डी एस एल आर" : "एल डब्ल्यू एल आर आर एम", 1.14f, 3.27f, 0.12f, true, ink, 0, 0.56f);
                Text(slr ? "LDSLR" : "LWLRRM", 1.14f, 3.09f, 0.15f, false, ink, 0, 0.56f);
                for (int n = 0; n < Dates.Length; n++) Text(Dates[n].str, 0.92f, 2.9f - n * 0.09f, 0.075f, Dates[n].deva, ink, -1);
                if (slr) Table(0.9f, 1.38f, 1.94f, 2.14f, 2, 4, ink);
                // yellow and black corner stripes at the foot of the wall (the lower half)
                if (half == 1)
                    foreach (float m in new[] { -1.45f, 1.05f })
                    {
                        g.FillRect(X(m), Y(1.2f), 0.4f * k, 0.13f * k, CoachCanvas.Hex(0x26282a));
                        for (int n = -2; n < 5; n++)
                        {
                            float a = m + n * 0.11f;
                            g.MPoly(X(a), Y(1.07f), X(a + 0.055f), Y(1.07f), X(a + 0.175f), Y(1.2f), X(a + 0.12f), Y(1.2f));
                            g.ClipRoundRect(X(m), Y(1.2f), 0.4f * k, 0.13f * k, 0);
                            g.Flush(CoachCanvas.Hex(0xe9b21c));
                        }
                    }
            }
            // the X, painted on the surface: plain yellow, a faint shine after dark (reflective paint)
            for (int layer = 0; layer < 2; layer++)
            {
                var c = layer == 0 ? g : glow;
                if (c == null) continue;
                for (int d = 1; d >= -1; d -= 2)
                {
                    c.MPoly(X(-d * e.xM), Y(e.xY1), X(-d * (e.xM - e.xBar)), Y(e.xY1), X(d * e.xM), Y(e.xY0), X(d * (e.xM - e.xBar)), Y(e.xY0));
                    c.ClipRoundRect(clipX, clipTop, clipW, clipH, 0);
                    c.Flush(CoachCanvas.Hex(layer == 0 ? 0xf3c02c : 0x202020));
                }
            }
            g.ClipOff();
        }

        /// <summary>Web paintHumsafar: orange foot, green and yellow hills on turquoise, white above 3.38 m.</summary>
        private static void PaintHumsafar(CoachCanvas g, float L, float kx, float oy, Func<float, float> Y)
        {
            const float foot = 1.31f, rise = 0.57f, step = 0.05f;
            void Hill(int rgb, Func<float, float> top)
            {
                for (float s = 0; s < L; s += step) { float y = Y(top(s + step / 2 - L / 2)); g.MRect(s * kx, y, step * kx + 1f, oy + RowH - y); }
                g.Flush(CoachCanvas.Hex(rgb));
            }
            Hill(0xf3b232, x => foot + rise * MathF.Pow(0.5f + 0.5f * MathF.Sin(x * 0.52f + 1.3f), 1.6f));
            Hill(0x7dbb3c, x => foot + 0.75f * rise * MathF.Pow(0.5f + 0.5f * MathF.Sin(x * 0.83f - 0.6f), 2.4f));
            Hill(0xea6a25, x => foot);
            g.FillRect(0, oy, L * kx, Y(3.38f) - oy, CoachCanvas.Hex(0xeef0ef));
        }

        /// <summary>drawImage: src stretched over a rectangle (web pixels), bilinear.</summary>
        private static void DrawImage(CoachCanvas g, CoachCanvas src, float x, float y, float w, float h)
        {
            if (src == null) return;
            int x0 = Math.Max(0, (int)MathF.Round(x * g.k)), x1 = Math.Min(g.w, (int)MathF.Round((x + w) * g.k));
            int y0 = Math.Max(0, (int)MathF.Round(y * g.k)), y1 = Math.Min(g.h, (int)MathF.Round((y + h) * g.k));
            for (int py = y0; py < y1; py++)
            {
                float fy = Math.Clamp((py + 0.5f - y0) / (y1 - y0) * src.h - 0.5f, 0, src.h - 1);
                int sy = (int)fy, sy1 = Math.Min(sy + 1, src.h - 1);
                for (int qx = x0; qx < x1; qx++)
                {
                    float fx = Math.Clamp((qx + 0.5f - x0) / (x1 - x0) * src.w - 0.5f, 0, src.w - 1);
                    int sx = (int)fx, sx1 = Math.Min(sx + 1, src.w - 1);
                    var c = Color32.Lerp(Color32.Lerp(src.px[sy * src.w + sx], src.px[sy * src.w + sx1], fx - sx),
                                         Color32.Lerp(src.px[sy1 * src.w + sx], src.px[sy1 * src.w + sx1], fx - sx), fy - sy);
                    c.a = 255;
                    g.px[py * g.w + qx] = c;
                }
            }
        }

        // ------------------------------------------------------------------ far body (web vanShell)

        internal static void FarBody(CoachBodies.MeshData b, Spec van, string key)
        {
            bool icf = van.icf;
            EndWall e = icf ? IcfEnd : LhbEnd;
            int outer = OuterEnd(key);
            float full = icf ? CoachTextures.IcfLength : CoachTextures.LhbLength, length = full - 2 * e.wall;
            float bottom = icf ? CoachTextures.IcfBottom : CoachTextures.LhbBottom, top = icf ? CoachTextures.IcfTop : CoachTextures.LhbTop, rise = icf ? 0.4f : 0.39f;
            float HL = length / 2, crown = top + rise;
            CoachBodies.Shell(b, length, bottom, top, 0, rise, van.paint.roof, 0, 0, van.paint.end);
            // the coaches' shared set would put bellows over the X
            CoachBodies.CoachExtras(b, ConfigLoader.CoachTypeFor(icf ? "icf" : "lhb")?.gap ?? (icf ? 0.7f : 0.5f), full, icf, outer);
            float w = 2 * e.xM - e.xBar, h = e.xY1 - e.xY0;
            for (int d = 1; d >= -1; d -= 2)
                b.BoxRotX(0.01f, 0.13f, MathF.Sqrt(w * w + h * h), outer * (HL + 0.006f), (e.xY0 + e.xY1) / 2, 0, d * MathF.Atan2(h, w), 0xf3c02c);
            if (!icf) CoachBodies.LhbRoof(b, HL, crown);
            else for (double x = -HL + 1.6; x < HL - 1.2; x += 2.15) b.Cylinder(0.2f, 0.16f, 0.14f, 'y', 10, (float)x, crown + 0.04f, 0, 0x8f8c84);
        }

        /// <summary>v range of a side row in the texture: right side (+z) = the upper row.</summary>
        internal static void RowV(bool right, out float v0, out float v1) { v1 = right ? 1f : 1f - SideShare / 2; v0 = v1 - SideShare / 2; }

        // ------------------------------------------------------------------ lettering of the vans with their own model (web buildVanDecals)

        private const float Drop = 0.028f; // web VAN_DROP: the models sit this much lower than they were measured

        /// <summary>The quads just off the model's sides and closed end; canvasH = the lettering canvas height, strip = one side's, web pixels.</summary>
        internal static CoachBodies.MeshData LetteringMesh(Spec van, out int canvasH, out int strip)
        {
            bool icf = van.icf;
            float low = icf ? 2.88f : 1.22f, high = icf ? 3.44f : 3.56f;
            float ky = RowH / (icf ? CoachTextures.IcfTop - CoachTextures.IcfBottom : CoachTextures.LhbTop - CoachTextures.LhbBottom);
            strip = (int)MathF.Ceiling((high - low) * ky);
            int endTop = strip * 2 + 4, H = endTop + TexH - RowH * 2;
            canvasH = H;
            float HL = icf ? 10.544f : 11.77f;
            const float W = 1.627f; // just off the model's side (1.622)
            var b = new CoachBodies.MeshData();
            Vector2 Uv(float px, float py) => new Vector2(px / TexW, 1f - py / H);
            for (int row = 0; row < 2; row++)
            {
                float t = row * strip, u = (row + 1) * strip, x = row == 0 ? HL : -HL, z = row == 0 ? W : -W;
                b.TexQuad(new Vector3(-x, high - Drop, z), new Vector3(x, high - Drop, z), new Vector3(-x, low - Drop, z), new Vector3(x, low - Drop, z),
                    Uv(0, t), Uv(TexW, t), Uv(0, u), Uv(TexW, u));
            }
            EndWall e = icf ? IcfEnd : LhbEnd;
            int outer = van.layout == "lhb-eog" ? -1 : 1;
            float mid = (e.y0 + e.y1) / 2, dy = endTop - RowH * 2;
            for (int half = 0; half < 2; half++)
            {
                float q0 = half == 0 ? mid : e.y0, q1 = half == 0 ? e.y1 : mid;
                int hf = half;
                Vector2 At(float mm, float yy) { var q = EndPixel(e, hf, mm, yy); return Uv(q.x, q.y + dy); }
                // the wall, and (LHB) the sealed gangway standing proud of it
                for (int p = 0; p < (e.panel ? 2 : 1); p++)
                {
                    float m = p == 0 ? e.w / 2 : e.panelM, ya = p == 0 ? q0 : MathF.Max(q0, e.panelY0), yb = p == 0 ? q1 : MathF.Min(q1, e.panelY1);
                    float x = outer * (HL + (p == 0 ? 0 : e.proud) + 0.006f);
                    // seen from outside, right (+m) is -z on the +x end and +z on the -x end
                    b.TexQuad(new Vector3(x, yb - Drop, outer * m), new Vector3(x, yb - Drop, -outer * m), new Vector3(x, ya - Drop, outer * m), new Vector3(x, ya - Drop, -outer * m),
                        At(-m, yb), At(m, yb), At(-m, ya), At(m, ya));
                }
            }
            return b;
        }

        internal static CoachCanvas PaintLettering(Spec van, int canvasH, int strip)
        {
            var g = new CoachCanvas(TexW, canvasH, Scale) { transparent = true };
            float high = van.icf ? 3.44f : 3.56f, topY = van.icf ? CoachTextures.IcfTop : CoachTextures.LhbTop;
            float ky = RowH / (van.icf ? CoachTextures.IcfTop - CoachTextures.IcfBottom : CoachTextures.LhbTop - CoachTextures.LhbBottom);
            for (int row = 0; row < 2; row++)
            {
                g.ClipRows(row * strip, (row + 1) * strip);
                PaintSide(g, null, van, row * strip - (topY - high) * ky, row == 0, true);
            }
            for (int half = 0; half < 2; half++) PaintEnd(g, null, van, half, strip * 2 + 4 - RowH * 2);
            // clear texels carry a colour near their neighbours', so the mip levels get no dark edges
            var ink = CoachCanvas.Hex(van.paint.ink, 0f);
            var x = CoachCanvas.Hex(0xf3c02c, 0f);
            int endRow = (int)((strip * 2 + 4) * Scale);
            for (int i = 0; i < g.px.Length; i++) if (g.px[i].a == 0) g.px[i] = i / g.w < endRow ? ink : x;
            return g;
        }

        // ------------------------------------------------------------------ runtime parts (built once, shared)

        private sealed class Lettering { public Mesh mesh; public Material material; public Texture2D texture; }
        private static readonly Dictionary<string, Lettering> letterings = new Dictionary<string, Lettering>();
        private static Mesh icfBody, icfUnderframe;
        private static Material[] icfUnderframeMats;

        /// <summary>The van's lettering as a child of its model's body; bodyDrop = how far that body was lowered (treadDrop).</summary>
        internal static void AddLettering(string key, Transform body, float bodyDrop)
        {
            if (!letterings.TryGetValue(key, out var l) || l.mesh == null)
            {
                Spec van = CoachBodies.VanSpecOf(key);
                l = new Lettering { mesh = LetteringMesh(van, out int h, out int strip).ToMesh("VanLettering_" + key) };
                l.texture = CoachTextures.ToTexture(PaintLettering(van, h, strip), "VanLettering_" + key);
                l.material = VehicleModels.DecalMaterial("VanLettering_" + key, l.texture, 0.1f);
                letterings[key] = l;
            }
            var go = VehicleModels.NewPart("Lettering", body, l.mesh, l.material, UnityEngine.Rendering.ShadowCastingMode.Off);
            go.transform.localPosition = new Vector3(0f, bodyDrop, 0f);
        }

        /// <summary>Web vanModelParts for the Utkrisht SLR: the game's own body + the running gear, coupler and inner
        /// gangway of the blue coach's model. bodyDrop as above.</summary>
        internal static GameObject CreateIcfBody(string key, GlbModel coach, float bodyDrop, Transform parent)
        {
            if (icfBody == null)
            {
                var data = Resources.Load<TextAsset>("Models/Stock/van-body-icf");
                if (data == null) return null;
                icfBody = ReadBody(data.bytes);
            }
            if (icfUnderframe == null) icfUnderframe = Underframe(coach, bodyDrop, out icfUnderframeMats);
            var go = new GameObject("Body_" + key);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = new Vector3(0f, -bodyDrop, 0f);
            var shell = VehicleModels.NewPart("Shell", go.transform, icfBody, CoachBodies.MaterialOf(key), UnityEngine.Rendering.ShadowCastingMode.Off);
            shell.transform.localPosition = new Vector3(0f, bodyDrop, 0f);
            var gear = VehicleModels.NewPart("Underframe", go.transform, icfUnderframe, null, UnityEngine.Rendering.ShadowCastingMode.Off);
            gear.GetComponent<MeshRenderer>().sharedMaterials = icfUnderframeMats;
            return go;
        }

        private static Mesh ReadBody(byte[] data)
        {
            ReadBody(data, out var pos, out var nor, out var uv, out var col, out var tri);
            var m = new Mesh { name = "VanBody_icf", vertices = pos, normals = nor, uv = uv, colors32 = col, triangles = tri };
            m.UploadMeshData(true);
            return m;
        }

        internal static void ReadBody(byte[] data, out Vector3[] pos, out Vector3[] nor, out Vector2[] uv, out Color32[] col, out int[] tri)
        {
            int n = BitConverter.ToInt32(data, 0), o = 4;
            float F() { float v = BitConverter.ToSingle(data, o); o += 4; return v; }
            pos = new Vector3[n];
            nor = new Vector3[n];
            uv = new Vector2[n];
            col = new Color32[n];
            tri = new int[n];
            for (int i = 0; i < n; i++)
            {
                float x = F(), y = F(), z = F(), nx = F(), ny = F(), nz = F();
                pos[i] = new Vector3(z, y, x);
                nor[i] = new Vector3(nz, ny, nx);
                float u = F();
                uv[i] = new Vector2(u, F());
                col[i] = new Color32(data[o], data[o + 1], data[o + 2], data[o + 3]);
                o += 4;
                tri[i] = i % 3 == 0 ? i : i % 3 == 1 ? i + 1 : i - 1; // web winding reversed
            }
        }

        /// <summary>Web underframeOf(geometry, 'icf', +1): triangles wholly below the floor, and those beyond the inner end.</summary>
        private static Mesh Underframe(GlbModel coach, float drop, out Material[] materials)
        {
            var src = coach.mesh;
            var p = src.vertices;
            var nrm = src.normals;
            var uv = src.uv;
            var col = src.colors32;
            const float end = 10.544f - 0.01f;
            bool Low(int i) => p[i].y - drop <= 1.12f;
            bool Beyond(int i) => -p[i].z >= end;
            var map = new Dictionary<int, int>();
            var keep = new List<int>();
            var subs = new List<List<int>>();
            var mats = new List<Material>();
            for (int s = 0; s < src.subMeshCount; s++)
            {
                var t = src.GetTriangles(s);
                var list = new List<int>();
                for (int i = 0; i < t.Length; i += 3)
                {
                    int a = t[i], b = t[i + 1], c = t[i + 2];
                    if (!(Low(a) && Low(b) && Low(c)) && !(Beyond(a) && Beyond(b) && Beyond(c))) continue;
                    for (int k = 0; k < 3; k++)
                    {
                        if (!map.TryGetValue(t[i + k], out int j)) { j = map[t[i + k]] = keep.Count; keep.Add(t[i + k]); }
                        list.Add(j);
                    }
                }
                if (list.Count == 0) continue;
                subs.Add(list);
                mats.Add(coach.materials[s]);
            }
            T[] Pick<T>(T[] all) { var r = new T[keep.Count]; for (int i = 0; i < r.Length; i++) r[i] = all[keep[i]]; return r; }
            var m = new Mesh { name = "VanUnderframe_icf" };
            if (keep.Count > 65535) m.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            m.vertices = Pick(p);
            m.normals = Pick(nrm);
            m.uv = Pick(uv);
            if (col != null && col.Length == p.Length) m.colors32 = Pick(col);
            m.subMeshCount = subs.Count;
            for (int s = 0; s < subs.Count; s++) m.SetTriangles(subs[s], s);
            m.RecalculateBounds();
            m.UploadMeshData(true);
            materials = mats.ToArray();
            return m;
        }

        /// <summary>Destroy the shared meshes, materials and textures (with CoachBodies.ReleaseAll).</summary>
        internal static void ReleaseAll()
        {
            foreach (var l in letterings.Values)
            {
                UnityEngine.Object.Destroy(l.mesh);
                UnityEngine.Object.Destroy(l.material);
                UnityEngine.Object.Destroy(l.texture);
            }
            letterings.Clear();
            if (icfUnderframe != null) UnityEngine.Object.Destroy(icfUnderframe);
            if (icfBody != null) UnityEngine.Object.Destroy(icfBody);
            icfBody = icfUnderframe = null;
        }
    }
}
