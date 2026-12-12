// CabDisplays — the live instruments of the WAP-7 / WAG-9 cab, drawn on ONE 1024 x 512 texture
// (one draw call for every panel face). Port of web/src/game/components/Train/cabDisplays.js:
// same regions, same pixel coordinates, same colours, same values. Layout after the IRFCA
// "Under the hood – WAP7" album captions (K. Kagzi, 2009; items 332225, 332733, 332189, 332177)
// and RDSO report RM/0197 (Kavach DMI above Panel B) — sources in web/docs/ASSET_CREDITS.md
// "Cab interior".
//   Panel B  (left)   BC bogie 1/2 duplex, MR/FP duplex, BP gauge, air-flow indicator
//   Panel A  (centre) battery + OHE voltmeters, TE/BE meters, lamps LSDJ LSHO LSP LSAF / LSVW LSCE,
//                     switches ZPT BLDJ BLCP BLHO ZBAN ZTEL, BPVR BPPB BPCS, EMERGENCY STOP surround
//   Panel C  (right)  DDU (green LCD + keypad), headlight/marker/cab-light switches, LSFI, BPFA, buzzer
//   speedometer box, Kavach DMI, ALP Panel D, AR PR gauge, pedal labels, A9 plate, TE/BE plate.
// GAME APPROXIMATIONS (as on the web): the DDU text (the real DDU is a menu-driven diagnostic
// display), MR / feed-pipe / parking-brake pressures, the OHE and battery voltages and the exact
// positions of switches on each panel.
//
// Unity has no 2D canvas, so CabCanvas rasterises on the CPU: anti-aliased lines, arcs, discs,
// rectangles, a two-circle radial gradient (the lamps) and a stroke font defined below (drawn with
// the same line code at any size or angle; small labels snap to whole pixels so they stay crisp on
// a phone). DIFFERENCE FROM THE WEB: the web uses Helvetica / Menlo; the letter shapes here are
// this file's own, and text smaller than 8.4 px is drawn at 8.4 px.
//
// Cost: everything that never changes is drawn ONCE into a background buffer; a redraw copies it
// (one 2 MB block copy) and draws only the needles, lit lamps, TE/BE bars, DDU text, speed digits
// and the Kavach screen. No allocation per redraw. Pure C# (no engine calls): runs in tests.

using System;
using UnityEngine;

namespace BharatRailSim.Train
{
    public enum CabAlign { Left, Center, Right }
    public enum CabBaseline { Middle, Top }

    /// <summary>A CPU pixel canvas in canvas coordinates (x right, y DOWN, as the web canvas).
    /// `pixels` is in texture order (row 0 = bottom) so it uploads without a flip.</summary>
    public sealed class CabCanvas
    {
        public readonly int width, height;
        public readonly Color32[] pixels;

        public CabCanvas(int width, int height)
        {
            this.width = width;
            this.height = height;
            pixels = new Color32[width * height];
        }

        public static Color32 Hex(uint rgb) => new Color32((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb, 255);

        /// <summary>Web shade(hex, k): each channel times k, rounded.</summary>
        public static Color32 Shade(Color32 c, float k) =>
            new Color32((byte)Math.Round(c.r * k), (byte)Math.Round(c.g * k), (byte)Math.Round(c.b * k), 255);

        private static float Clamp01(float v) => v < 0f ? 0f : v > 1f ? 1f : v;

        private void Blend(int x, int y, Color32 c, float a)
        {
            if (a <= 0.004f) return;
            int i = (height - 1 - y) * width + x;
            if (a >= 0.996f) { pixels[i] = c; return; }
            Color32 d = pixels[i];
            int ia = (int)(a * 256f);
            d.r = (byte)(d.r + (((c.r - d.r) * ia) >> 8));
            d.g = (byte)(d.g + (((c.g - d.g) * ia) >> 8));
            d.b = (byte)(d.b + (((c.b - d.b) * ia) >> 8));
            d.a = 255;
            pixels[i] = d;
        }

        public void Clear(Color32 c)
        {
            for (int i = 0; i < pixels.Length; i++) pixels[i] = c;
        }

        public void FillRect(float x, float y, float w, float h, Color32 c)
        {
            if (w <= 0f || h <= 0f) return;
            float x1 = x + w, y1 = y + h;
            int ix0 = Math.Max(0, (int)Math.Floor(x)), ix1 = Math.Min(width - 1, (int)Math.Ceiling(x1) - 1);
            int iy0 = Math.Max(0, (int)Math.Floor(y)), iy1 = Math.Min(height - 1, (int)Math.Ceiling(y1) - 1);
            for (int py = iy0; py <= iy1; py++)
            {
                float cy = Math.Min(py + 1f, y1) - Math.Max(py, y);
                for (int px = ix0; px <= ix1; px++)
                {
                    float cx = Math.Min(px + 1f, x1) - Math.Max(px, x);
                    Blend(px, py, c, cx * cy);
                }
            }
        }

        /// <summary>Web strokeRect with the line centred on the rectangle's edge.</summary>
        public void StrokeRect(float x, float y, float w, float h, float lw, Color32 c)
        {
            float k = lw * 0.5f;
            FillRect(x - k, y - k, w + lw, lw, c);
            FillRect(x - k, y + h - k, w + lw, lw, c);
            FillRect(x - k, y + k, lw, h - lw, c);
            FillRect(x + w - k, y + k, lw, h - lw, c);
        }

        public void FillCircle(float cx, float cy, float r, Color32 c)
        {
            int ix0 = Math.Max(0, (int)Math.Floor(cx - r - 1f)), ix1 = Math.Min(width - 1, (int)Math.Ceiling(cx + r + 1f));
            int iy0 = Math.Max(0, (int)Math.Floor(cy - r - 1f)), iy1 = Math.Min(height - 1, (int)Math.Ceiling(cy + r + 1f));
            for (int py = iy0; py <= iy1; py++)
            {
                float dy = py + 0.5f - cy;
                for (int px = ix0; px <= ix1; px++)
                {
                    float dx = px + 0.5f - cx;
                    float d = (float)Math.Sqrt(dx * dx + dy * dy);
                    Blend(px, py, c, Clamp01(r - d + 0.5f));
                }
            }
        }

        /// <summary>Stroked arc, canvas angles (radians, clockwise on screen from +x), butt ends.
        /// a1 - a0 >= 2π draws the whole circle.</summary>
        public void Arc(float cx, float cy, float r, float a0, float a1, float lw, Color32 c)
        {
            const float TwoPi = 6.2831853f;
            float span = a1 - a0;
            if (span <= 0f) return;
            bool full = span >= TwoPi - 1e-4f;
            float ro = r + lw * 0.5f + 1f;
            int ix0 = Math.Max(0, (int)Math.Floor(cx - ro)), ix1 = Math.Min(width - 1, (int)Math.Ceiling(cx + ro));
            int iy0 = Math.Max(0, (int)Math.Floor(cy - ro)), iy1 = Math.Min(height - 1, (int)Math.Ceiling(cy + ro));
            for (int py = iy0; py <= iy1; py++)
            {
                float dy = py + 0.5f - cy;
                for (int px = ix0; px <= ix1; px++)
                {
                    float dx = px + 0.5f - cx;
                    float d = (float)Math.Sqrt(dx * dx + dy * dy);
                    float cov = Clamp01(lw * 0.5f - Math.Abs(d - r) + 0.5f);
                    if (cov <= 0f) continue;
                    if (!full)
                    {
                        float t = (float)Math.Atan2(dy, dx) - a0;
                        t -= TwoPi * (float)Math.Floor(t / TwoPi);
                        float edge = t <= span ? Math.Min(t, span - t) * d : -Math.Min(t - span, TwoPi - t) * d;
                        cov *= Clamp01(edge + 0.5f);
                    }
                    Blend(px, py, c, cov);
                }
            }
        }

        /// <summary>Anti-aliased line. cap = how far it runs past each end (0 = web butt cap).</summary>
        public void Line(float x0, float y0, float x1, float y1, float lw, Color32 c, float cap = 0f)
        {
            float vx = x1 - x0, vy = y1 - y0;
            float len = (float)Math.Sqrt(vx * vx + vy * vy);
            if (len < 1e-5f)
            {
                if (cap > 0f) FillRect(x0 - cap, y0 - cap, cap * 2f, cap * 2f, c);
                return;
            }
            vx /= len; vy /= len;
            float pad = lw * 0.5f + cap + 1f;
            int ix0 = Math.Max(0, (int)Math.Floor(Math.Min(x0, x1) - pad)), ix1 = Math.Min(width - 1, (int)Math.Ceiling(Math.Max(x0, x1) + pad));
            int iy0 = Math.Max(0, (int)Math.Floor(Math.Min(y0, y1) - pad)), iy1 = Math.Min(height - 1, (int)Math.Ceiling(Math.Max(y0, y1) + pad));
            float half = lw * 0.5f, peak = lw < 1f ? lw : 1f;
            for (int py = iy0; py <= iy1; py++)
            {
                float ry = py + 0.5f - y0;
                for (int px = ix0; px <= ix1; px++)
                {
                    float rx = px + 0.5f - x0;
                    float s = rx * vx + ry * vy;
                    float along = Math.Min(s, len - s) + cap + 0.5f;
                    if (along <= 0f) continue;
                    float perp = Math.Abs(rx * vy - ry * vx);
                    float across = half - perp + 0.5f;
                    if (across <= 0f) continue;
                    Blend(px, py, c, Math.Min(across, peak) * Math.Min(along, 1f));
                }
            }
        }

        /// <summary>
        /// The web lamp's lens: a disc (x, y, r) filled with createRadialGradient(x - 0.3r, y - 0.3r, 1, x, y, r),
        /// stops 0 -> c0, 0.35 -> c1, 1 -> c2.
        /// </summary>
        public void LampLens(float x, float y, float r, Color32 c0, Color32 c1, Color32 c2)
        {
            float fx = x - r * 0.3f, fy = y - r * 0.3f;
            const float r0 = 1f;
            float cdx = x - fx, cdy = y - fy, dr = r - r0;
            float a = cdx * cdx + cdy * cdy - dr * dr; // < 0: the first circle lies inside the second
            int ix0 = Math.Max(0, (int)Math.Floor(x - r - 1f)), ix1 = Math.Min(width - 1, (int)Math.Ceiling(x + r + 1f));
            int iy0 = Math.Max(0, (int)Math.Floor(y - r - 1f)), iy1 = Math.Min(height - 1, (int)Math.Ceiling(y + r + 1f));
            for (int py = iy0; py <= iy1; py++)
            {
                for (int px = ix0; px <= ix1; px++)
                {
                    float qx = px + 0.5f - x, qy = py + 0.5f - y;
                    float cov = Clamp01(r - (float)Math.Sqrt(qx * qx + qy * qy) + 0.5f);
                    if (cov <= 0f) continue;
                    float pdx = px + 0.5f - fx, pdy = py + 0.5f - fy;
                    float b = pdx * cdx + pdy * cdy + r0 * dr;
                    float cc = pdx * pdx + pdy * pdy - r0 * r0;
                    float disc = b * b - a * cc;
                    float t = Math.Abs(a) < 1e-6f ? (b != 0f ? cc / (2f * b) : 0f) : (b - (float)Math.Sqrt(Math.Max(0f, disc))) / a;
                    t = Clamp01(t);
                    Color32 col;
                    if (t < 0.35f) col = Mix(c0, c1, t / 0.35f);
                    else col = Mix(c1, c2, (t - 0.35f) / 0.65f);
                    Blend(px, py, col, cov);
                }
            }
        }

        private static Color32 Mix(Color32 a, Color32 b, float t) =>
            new Color32((byte)(a.r + (b.r - a.r) * t), (byte)(a.g + (b.g - a.g) * t), (byte)(a.b + (b.b - a.b) * t), 255);

        // ───────────────────────── stroke font ─────────────────────────
        // Each glyph: polylines on a 4-wide grid; capitals 6 high, x-height 4, descenders to -2.
        // One point alone is a dot. Format: "<char>=x,y x,y ...|x,y ...".
        private static readonly string[] GlyphSpec =
        {
            "A=0,0 0,5 1,6 3,6 4,5 4,0|0,3 4,3",
            "B=0,0 0,6 3,6 4,5 4,4 3,3 0,3|3,3 4,2 4,1 3,0 0,0",
            "C=4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1",
            "D=0,0 0,6 3,6 4,5 4,1 3,0 0,0",
            "E=4,6 0,6 0,0 4,0|0,3 3,3",
            "F=4,6 0,6 0,0|0,3 3,3",
            "G=4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,3 2,3",
            "H=0,0 0,6|4,0 4,6|0,3 4,3",
            "I=2,0 2,6|1,0 3,0|1,6 3,6",
            "J=4,6 4,1 3,0 1,0 0,1",
            "K=0,0 0,6|4,6 0,3 4,0",
            "L=0,6 0,0 4,0",
            "M=0,0 0,6 2,3 4,6 4,0",
            "N=0,0 0,6 4,0 4,6",
            "O=1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0",
            "P=0,0 0,6 3,6 4,5 4,4 3,3 0,3",
            "Q=1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0|2,2 4,0",
            "R=0,0 0,6 3,6 4,5 4,4 3,3 0,3|2,3 4,0",
            "S=4,5 3,6 1,6 0,5 0,4 1,3 3,3 4,2 4,1 3,0 1,0 0,1",
            "T=0,6 4,6|2,6 2,0",
            "U=0,6 0,1 1,0 3,0 4,1 4,6",
            "V=0,6 2,0 4,6",
            "W=0,6 1,0 2,3 3,0 4,6",
            "X=0,0 4,6|0,6 4,0",
            "Y=0,6 2,3 4,6|2,3 2,0",
            "Z=0,6 4,6 0,0 4,0",
            "0=1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0",
            "1=1,5 2,6 2,0|1,0 3,0",
            "2=0,5 1,6 3,6 4,5 4,4 0,0 4,0",
            "3=0,5 1,6 3,6 4,5 4,4 3,3 1,3|3,3 4,2 4,1 3,0 1,0 0,1",
            "4=3,0 3,6 0,2 4,2",
            "5=4,6 0,6 0,3 3,3 4,2 4,1 3,0 1,0 0,1",
            "6=4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,2 3,3 0,3",
            "7=0,6 4,6 2,0",
            "8=1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3 1,3 0,2 0,1 1,0 3,0 4,1 4,2 3,3",
            "9=0,1 1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,4 1,3 4,3",
            "a=0,4 3,4 4,3 4,0 1,0 0,1 1,2 4,2",
            "b=0,6 0,0 3,0 4,1 4,3 3,4 0,4",
            "c=4,4 1,4 0,3 0,1 1,0 4,0",
            "d=4,6 4,0 1,0 0,1 0,3 1,4 4,4",
            "e=0,2 4,2 4,3 3,4 1,4 0,3 0,1 1,0 4,0",
            "f=3,6 2,6 1,5 1,0|0,4 3,4",
            "g=4,4 1,4 0,3 0,1 1,0 4,0|4,4 4,-1 3,-2 1,-2",
            "h=0,6 0,0|0,3 1,4 3,4 4,3 4,0",
            "i=1,4 1,0|1,6",
            "j=2,4 2,-1 1,-2 0,-2|2,6",
            "k=0,6 0,0|3,4 0,2 3,0",
            "l=1,6 1,0",
            "m=0,0 0,4 1,4 2,3 2,0|2,3 3,4 4,3 4,0",
            "n=0,0 0,4|0,3 1,4 3,4 4,3 4,0",
            "o=1,0 0,1 0,3 1,4 3,4 4,3 4,1 3,0 1,0",
            "p=0,-2 0,4 3,4 4,3 4,1 3,0 0,0",
            "q=4,-2 4,4 1,4 0,3 0,1 1,0 4,0",
            "r=0,0 0,4|0,3 1,4 3,4",
            "s=4,4 1,4 0,3 1,2 3,2 4,1 3,0 0,0",
            "t=1,6 1,1 2,0 3,0|0,4 3,4",
            "u=0,4 0,1 1,0 3,0 4,1|4,4 4,0",
            "v=0,4 2,0 4,4",
            "w=0,4 1,0 2,3 3,0 4,4",
            "x=0,0 4,4|0,4 4,0",
            "y=0,4 0,1 1,0 4,0|4,4 4,-1 3,-2 1,-2",
            "z=0,4 4,4 0,0 4,0",
            "/=0,0 3,6",
            ".=1,0",
            ",=1,0 0,-1",
            ":=1,1|1,4",
            "+=0,3 4,3|2,1 2,5",
            "-=0,3 4,3",
            "*=0,3 4,3|1,1 3,5|1,5 3,1",
            "@=3,2 2,2 2,4 3,4 3,2 4,2 4,5 3,6 1,6 0,5 0,1 1,0 4,0",
            "²=0,5.5 0.5,6 1.5,6 2,5.5 2,5 0,3.5 2,3.5",
            "?=0,5 1,6 3,6 4,5 4,4 2,3 2,2|2,0",
        };

        private sealed class Glyph
        {
            public float[] pts;    // x, y pairs
            public int[] starts;   // first point of each stroke, plus the total at the end
            public float minX, maxX;
        }

        private static readonly Glyph[] Glyphs = BuildGlyphs();

        private static Glyph[] BuildGlyphs()
        {
            var table = new Glyph[256];
            var inv = System.Globalization.CultureInfo.InvariantCulture;
            foreach (string spec in GlyphSpec)
            {
                char ch = spec[0];
                string[] strokes = spec.Substring(2).Split('|');
                var pts = new System.Collections.Generic.List<float>();
                var starts = new int[strokes.Length + 1];
                var g = new Glyph { minX = 99f, maxX = -99f };
                for (int s = 0; s < strokes.Length; s++)
                {
                    starts[s] = pts.Count / 2;
                    foreach (string p in strokes[s].Split(' '))
                    {
                        string[] xy = p.Split(',');
                        float x = float.Parse(xy[0], inv), y = float.Parse(xy[1], inv);
                        pts.Add(x); pts.Add(y);
                        if (x < g.minX) g.minX = x;
                        if (x > g.maxX) g.maxX = x;
                    }
                }
                starts[strokes.Length] = pts.Count / 2;
                g.pts = pts.ToArray();
                g.starts = starts;
                if (ch < 256) table[ch] = g;
            }
            return table;
        }

        private const float GlyphGap = 1.8f;   // between letters, grid units
        private const float SpaceAdvance = 2.6f;
        private const float MonoAdvanceEm = 0.602f; // Menlo's advance

        private static Glyph GlyphFor(char ch) => ch < 256 && Glyphs[ch] != null ? Glyphs[ch] : Glyphs['?'];

        private static float UnitFor(float size, bool mono)
        {
            float u = size * (mono ? 0.105f : 0.12f);
            return u < 1f && size >= 6.9f ? 1f : u; // labels of 7-8 px are drawn on whole pixels (5 x 7 letters)
        }

        private static float Advance(char ch, float u, float size, bool mono)
        {
            if (mono) return size * MonoAdvanceEm;
            if (ch == ' ') return SpaceAdvance * u;
            Glyph g = GlyphFor(ch);
            return (g.maxX - g.minX + GlyphGap) * u;
        }

        public float MeasureText(string s, float size, bool mono = false)
        {
            float u = UnitFor(size, mono), w = 0f;
            for (int i = 0; i < s.Length; i++) w += Advance(s[i], u, size, mono);
            return w - (mono || s.Length == 0 ? 0f : GlyphGap * u);
        }

        public void Text(string s, float x, float y, float size, Color32 c, CabAlign align = CabAlign.Center,
            CabBaseline baseline = CabBaseline.Middle, bool bold = false, bool mono = false)
        {
            DrawRun(s, null, s.Length, x, y, size, c, align, baseline, bold, mono);
        }

        public void Text(char[] buf, int n, float x, float y, float size, Color32 c, CabAlign align = CabAlign.Center,
            CabBaseline baseline = CabBaseline.Middle, bool bold = false, bool mono = false)
        {
            DrawRun(null, buf, n, x, y, size, c, align, baseline, bold, mono);
        }

        private void DrawRun(string s, char[] buf, int n, float x, float y, float size, Color32 c, CabAlign align,
            CabBaseline baseline, bool bold, bool mono)
        {
            float u = UnitFor(size, mono);
            float w = 0f;
            for (int i = 0; i < n; i++) w += Advance(s != null ? s[i] : buf[i], u, size, mono);
            if (!mono && n > 0) w -= GlyphGap * u;
            float ox = align == CabAlign.Center ? x - w * 0.5f : align == CabAlign.Right ? x - w : x;
            // 'middle' puts the capitals' centre on y (Arial: em middle 0.35 em above the baseline, half a
            // capital 0.36 em); 'top' is Menlo's ascent (0.93 em) above the baseline
            float by = baseline == CabBaseline.Middle ? y + 3f * u : y + 0.93f * size;
            bool snap = u >= 1f && u < 1.5f;
            if (snap) { ox = (float)Math.Round(ox); by = (float)Math.Round(by); }
            float lw = bold ? Math.Max(snap ? 1.35f : 1f, size * 0.14f) : Math.Max(1f, size * 0.1f);
            for (int i = 0; i < n; i++)
            {
                char ch = s != null ? s[i] : buf[i];
                float adv = Advance(ch, u, size, mono);
                if (ch != ' ')
                {
                    Glyph g = GlyphFor(ch);
                    float gx = mono ? ox + (adv - (g.maxX - g.minX) * u) * 0.5f - g.minX * u : ox - g.minX * u;
                    DrawGlyph(g, gx, by, u, lw, c, snap, 1f, 0f, 0f, 0f);
                }
                ox += adv;
            }
        }

        /// <summary>One character centred on (lx, ly) in a frame rotated by `angle` about (px, py) — the web's
        /// translate / rotate / fillText(ch, lx, ly) with textAlign centre, baseline middle.</summary>
        public void GlyphRotated(char ch, float px, float py, float angle, float lx, float ly, float size, Color32 c, bool bold)
        {
            if (ch == ' ') return;
            float u = UnitFor(size, false);
            Glyph g = GlyphFor(ch);
            float lw = bold ? Math.Max(1f, size * 0.14f) : Math.Max(1f, size * 0.1f);
            float gx = lx - (g.minX + g.maxX) * 0.5f * u;
            DrawGlyph(g, gx, ly + 3f * u, u, lw, c, false, (float)Math.Cos(angle), (float)Math.Sin(angle), px, py);
        }

        private void DrawGlyph(Glyph g, float ox, float by, float u, float lw, Color32 c, bool snap, float cos, float sin, float px, float py)
        {
            bool rot = sin != 0f || cos != 1f;
            for (int s = 0; s + 1 < g.starts.Length; s++)
            {
                int a = g.starts[s], b = g.starts[s + 1];
                float lastX = 0f, lastY = 0f;
                for (int k = a; k < b; k++)
                {
                    float x = ox + g.pts[k * 2] * u, y = by - g.pts[k * 2 + 1] * u;
                    if (snap) { x = (float)Math.Floor(x + 0.5f) + 0.5f; y = (float)Math.Floor(y + 0.5f) + 0.5f; }
                    if (rot) { float rx = px + x * cos - y * sin; y = py + x * sin + y * cos; x = rx; }
                    if (b - a == 1) FillRect(x - lw * 0.6f, y - lw * 0.6f, lw * 1.2f, lw * 1.2f, c);
                    else if (k > a) Line(lastX, lastY, x, y, lw, c, lw * 0.5f);
                    lastX = x; lastY = y;
                }
            }
        }
    }

    /// <summary>The five DDU lines as reusable character buffers (no allocation per redraw).</summary>
    public sealed class CabDduText
    {
        public const int LineCount = 5, MaxLength = 40;
        public readonly char[][] text = new char[LineCount][];
        public readonly int[] length = new int[LineCount];
        private int cur;

        public CabDduText()
        {
            for (int i = 0; i < LineCount; i++) text[i] = new char[MaxLength];
        }

        private void Begin(int line) { cur = line; length[line] = 0; }

        private void Put(char c)
        {
            if (length[cur] < MaxLength) text[cur][length[cur]++] = c;
        }

        private void Put(string s)
        {
            for (int i = 0; i < s.Length; i++) Put(s[i]);
        }

        /// <summary>JS Math.round: to the nearest integer, halves towards +infinity.</summary>
        public static double JsRound(double x)
        {
            double f = Math.Floor(x);
            return x - f >= 0.5 ? f + 1 : f;
        }

        // JS String(integer-valued number).padStart(width, pad)
        private void PutInt(double value, int width, char pad)
        {
            if (double.IsNaN(value)) { PutPadded("NaN", width, pad); return; }
            if (double.IsInfinity(value)) { PutPadded(value > 0 ? "Infinity" : "-Infinity", width, pad); return; }
            bool neg = value < 0;
            double m = Math.Abs(value);
            if (m >= 1e15) { PutPadded(value.ToString("R", System.Globalization.CultureInfo.InvariantCulture), width, pad); return; }
            long v = (long)m;
            int digits = 1;
            for (long t = v; t >= 10; t /= 10) digits++;
            for (int i = digits + (neg ? 1 : 0); i < width; i++) Put(pad);
            if (neg) Put('-');
            long div = 1;
            for (int i = 1; i < digits; i++) div *= 10;
            for (; div > 0; div /= 10) Put((char)('0' + (v / div) % 10));
        }

        private void PutPadded(string s, int width, char pad)
        {
            for (int i = s.Length; i < width; i++) Put(pad);
            Put(s);
        }

        /// <summary>JS x.toFixed(1): the EXACT value of the double rounded to one decimal, ties away from zero.
        /// 10x is formed without rounding error (8x and 2x are exact; their sum's error is recovered), so
        /// 0.35 (really 0.34999…) gives "0.3" and 0.25 gives "0.3", as in JS.</summary>
        private void PutFixed1(double x)
        {
            if (double.IsNaN(x)) { Put("NaN"); return; }
            if (double.IsInfinity(x)) { Put(x > 0 ? "Infinity" : "-Infinity"); return; }
            if (x < 0) { Put('-'); x = -x; }
            if (x >= 1e14) { Put(x.ToString("R", System.Globalization.CultureInfo.InvariantCulture)); return; }
            double a = x * 8, b = x * 2;
            double s = a + b;
            double bb = s - a;
            double err = (a - (s - bb)) + (b - bb);
            double n = Math.Floor(s);
            double d = (s - n) - 0.5;
            if (d > 0 || (d == 0 && err >= 0)) n += 1;
            long tenths = (long)n;
            PutInt(tenths / 10, 0, ' ');
            Put('.');
            Put((char)('0' + tenths % 10));
        }

        /// <summary>Web dduLines().</summary>
        public CabDduText Format(double speedKmh, double te, double oheKv, double bp, double bc, double mr,
            bool slipping, bool vcdWarn, bool tractionCut, bool emergency)
        {
            Begin(0);
            Put("SPEED  "); PutInt(JsRound(speedKmh), 3, ' '); Put(" km/h");
            Begin(1);
            Put("TE/BE "); Put(te >= 0 ? '+' : '-'); PutInt(JsRound(Math.Abs(te)), 3, ' '); Put(" kN");
            Begin(2);
            Put("OHE "); PutFixed1(oheKv); Put("kV MR "); PutFixed1(mr);
            Begin(3);
            Put("BP "); PutFixed1(bp); Put("  BC "); PutFixed1(bc);
            Begin(4);
            Put(emergency ? "** EMERGENCY BRAKE **" : vcdWarn ? "** VIGILANCE: ACK **" : slipping ? "** WHEEL SLIP **"
                : tractionCut ? "TRACTION CUT: BP LOW" : "NO FAULT");
            return this;
        }

        /// <summary>Line `i` as "000"-padded speed etc. is not needed outside; this is for tests.</summary>
        public string[] ToStrings()
        {
            var o = new string[LineCount];
            for (int i = 0; i < LineCount; i++) o[i] = new string(text[i], 0, length[i]);
            return o;
        }

        /// <summary>Writes String(Math.round(value)).padStart(width, pad) into buf; returns the length.</summary>
        public int FormatInt(char[] buf, double value, int width, char pad)
        {
            char[] keep = text[0];
            int keepLen = length[0], keepCur = cur;
            text[0] = buf; length[0] = 0; cur = 0;
            int max = Math.Min(buf.Length, MaxLength);
            PutInt(JsRound(value), width, pad);
            int n = Math.Min(length[0], max);
            text[0] = keep; length[0] = keepLen; cur = keepCur;
            return n;
        }
    }

    /// <summary>What the cab shows (web drawCab's `v`).</summary>
    public struct CabValues
    {
        public float speedKmh, bp, bc, mr, fp, parking, airflow, te, oheKv, battV;
        public bool LSDJ, LSHO, LSP, LSAF, LSVW, LSCE, LSFI;
        public bool headlight, cabLight, night;
        public bool slipping, vcdWarn, tractionCut, emergency; // for the DDU's message line
        public bool kavachOn;
        public int kavachState;        // CabDisplays.KavachStateNames index (0 = normal)
        public float kavachPermitted;  // km/h; Infinity / NaN = none ("--")
        public bool kavachHasTarget;
        public float kavachTargetDist, kavachTargetKmh;
    }

    public sealed class CabDisplays
    {
        public const int CanvasW = 1024, CanvasH = 512;
        public const float PxPerM = 610f;

        /// <summary>Regions in canvas pixels [x0, y0, x1, y1]; CabInterior maps them onto the panel quads.</summary>
        public static readonly int[] RegionB = { 0, 0, 281, 299 };
        public static readonly int[] RegionA = { 285, 0, 675, 299 };
        public static readonly int[] RegionC = { 679, 0, 935, 299 };
        public static readonly int[] RegionSpeedo = { 0, 305, 183, 512 };
        public static readonly int[] RegionDmi = { 190, 305, 373, 439 };
        public static readonly int[] RegionD = { 380, 305, 685, 488 };
        public static readonly int[] RegionArpr = { 690, 305, 788, 403 };
        public static readonly int[] RegionPedals = { 795, 305, 1020, 342 };
        public static readonly int[] RegionA9 = { 795, 345, 929, 479 };
        public static readonly int[] RegionTebe = { 935, 330, 1020, 512 };

        /// <summary>Where the 3D switches sit on Panel A (canvas px): x = 305 + i * 34, y = 205.</summary>
        public static readonly string[] PanelAToggles = { "ZPT", "BLDJ", "BLCP", "BLHO", "ZBAN", "ZTEL" };
        public const float PanelAToggleX0 = 305f, PanelAToggleDx = 34f, PanelAToggleY = 205f;
        public static bool PanelAToggleUp(int i) => i < 3; // ZPT, BLDJ, BLCP
        public const float EmergencyStopX = 610f, EmergencyStopY = 225f, EmergencyStopR = 26f;

        /// <summary>Web kavach.js state names, upper case, by Simulation.KavachState order.</summary>
        public static readonly string[] KavachStateNames = { "NORMAL", "WARNING", "SERVICE", "FULL", "EMERGENCY", "TRIP" };

        public readonly CabCanvas canvas = new CabCanvas(CanvasW, CanvasH);
        private readonly Color32[] background = new Color32[CanvasW * CanvasH];
        private readonly CabDduText ddu = new CabDduText();
        private readonly char[] num = new char[CabDduText.MaxLength];
        private bool staticDrawn;

        private static Color32 H(uint rgb) => CabCanvas.Hex(rgb);
        private static readonly Color32 Ink = H(0xcfcfc8), White = H(0xffffff), LampInk = H(0xd8d8d2), Pale = H(0xe8e8e8);
        private static readonly Color32 Red = H(0xe3261f), Orange = H(0xff8a1c), Amber = H(0xffb21c), Green = H(0x2f9e4f);
        private static readonly Color32 Pink = H(0xc76a8a), Gold = H(0xf0a330), Yellow = H(0xffd21c), TeGreen = H(0x7ed957);
        private static readonly Color32 DialFace = H(0x101214), DialInk = H(0xf2f2ee), LightFace = H(0xf4f3ee), LightInk = H(0x151515);
        private const float DialStart = -225f, DialSweep = 270f;
        private const float Pi = (float)Math.PI;

        /// <summary>The DDU's lines (game approximation of the status page). Web dduLines().</summary>
        public static string[] DduLines(double speedKmh, double te, double oheKv, double bp, double bc, double mr,
            bool slipping, bool vcdWarn, bool tractionCut, bool emergency)
        {
            return new CabDduText().Format(speedKmh, te, oheKv, bp, bc, mr, slipping, vcdWarn, tractionCut, emergency).ToStrings();
        }

        // ───────────────────────── shared pieces ─────────────────────────

        private static float DialAngle(float v, float min, float max)
        {
            float c = v < min ? min : v > max ? max : v;
            return (DialStart + DialSweep * (c - min) / (max - min)) * Pi / 180f;
        }

        private void DialStatic(float cx, float cy, float r, float min, float max, float major, string label, string unit, Color32 face, Color32 ink, bool low)
        {
            CabCanvas g = canvas;
            g.FillCircle(cx, cy, r + 4f, H(0x2a2d30));
            g.FillCircle(cx, cy, r, face);
            float numSize = (float)Math.Round(r * 0.22f);
            for (float v = min; v <= max + 1e-6f; v += major)
            {
                float a = DialAngle(v, min, max);
                float ca = (float)Math.Cos(a), sa = (float)Math.Sin(a);
                g.Line(cx + ca * r * 0.78f, cy + sa * r * 0.78f, cx + ca * r * 0.95f, cy + sa * r * 0.95f, 1.5f, ink);
                g.Text(((int)Math.Round(v)).ToString(), cx + ca * r * 0.6f, cy + sa * r * 0.6f, numSize, ink);
                if (v + major / 2f <= max)
                {
                    float hf = DialAngle(v + major / 2f, min, max);
                    float ch = (float)Math.Cos(hf), sh = (float)Math.Sin(hf);
                    g.Line(cx + ch * r * 0.86f, cy + sh * r * 0.86f, cx + ch * r * 0.95f, cy + sh * r * 0.95f, 1.5f, ink);
                }
            }
            // DIFFERENCE FROM THE WEB: the web writes the name at 0.42 r and the unit at 0.62 r, where a long
            // name ("BC  BOGIE 1/2") runs over the first and last scale numbers. `low` moves the two lines
            // into the gap at the bottom of the scale (0.60 r / 0.80 r), the name shrunk to fit if needed.
            float labelSize = (float)Math.Round(r * 0.17f);
            if (low)
            {
                float fit = r * 1.05f, w = g.MeasureText(label, labelSize);
                if (w > fit) labelSize *= fit / w;
            }
            g.Text(label, cx, cy + r * (low ? 0.60f : 0.42f), labelSize, ink, CabAlign.Center, CabBaseline.Middle, !low || labelSize >= 8.4f);
            if (unit.Length > 0) g.Text(unit, cx, cy + r * (low ? 0.80f : 0.62f), (float)Math.Round(r * 0.13f), ink);
        }

        private void Needle(float cx, float cy, float r, float min, float max, float v, Color32 color, float w)
        {
            float a = DialAngle(v, min, max);
            float ca = (float)Math.Cos(a), sa = (float)Math.Sin(a);
            canvas.Line(cx - ca * r * 0.12f, cy - sa * r * 0.12f, cx + ca * r * 0.82f, cy + sa * r * 0.82f, w, color);
        }

        private void Hub(float cx, float cy, float r) => canvas.FillCircle(cx, cy, r * 0.08f, H(0x555555));

        private void Plate(int[] reg, Color32 color)
        {
            CabCanvas g = canvas;
            float x0 = reg[0], y0 = reg[1], x1 = reg[2], y1 = reg[3];
            g.FillRect(x0, y0, x1 - x0, y1 - y0, color);
            g.StrokeRect(x0 + 1.5f, y0 + 1.5f, x1 - x0 - 3f, y1 - y0 - 3f, 3f, H(0x2c2f33));
            Color32 screw = H(0x6d7176);
            g.FillCircle(x0 + 7f, y0 + 7f, 2.2f, screw);
            g.FillCircle(x1 - 7f, y0 + 7f, 2.2f, screw);
            g.FillCircle(x0 + 7f, y1 - 7f, 2.2f, screw);
            g.FillCircle(x1 - 7f, y1 - 7f, 2.2f, screw);
        }

        private void Label(string text, float x, float y, float size, Color32 color) => canvas.Text(text, x, y, size, color);

        // lamp: bezel, unlit lens and name are static; the lit lens is drawn over it when on
        private void LampStatic(float x, float y, float r, Color32 color, string label)
        {
            canvas.FillCircle(x, y, r + 2.5f, H(0x3a3a3a));
            canvas.LampLens(x, y, r, CabCanvas.Shade(color, 0.55f), CabCanvas.Shade(color, 0.35f), CabCanvas.Shade(color, 0.2f));
            if (label != null) canvas.Text(label, x, y + r + 9f, 8f, LampInk);
        }

        private void LampLit(float x, float y, float r, Color32 color, bool on)
        {
            if (on) canvas.LampLens(x, y, r, White, color, CabCanvas.Shade(color, 0.75f));
        }

        private void ToggleStatic(float x, float y, string name)
        {
            canvas.FillCircle(x, y, 6f, H(0x9a9ea3));
            Label(name, x, y + 22f, 8f, Ink);
        }

        private void ToggleLever(float x, float y, bool up) => canvas.FillRect(x - 2f, up ? y - 15f : y, 4f, 15f, H(0xe1e3e5));

        private void MeterStatic(float x, float y, float w, float h, string title, string unit)
        {
            CabCanvas g = canvas;
            g.FillRect(x, y, w, h, H(0xe9e6dc));
            for (int k = 0; k <= 5; k++)
            {
                float a = Pi * (1.2f + k / 5f * 0.6f);
                float ca = (float)Math.Cos(a), sa = (float)Math.Sin(a);
                g.Line(x + w / 2f + ca * w * 0.42f, y + h * 0.82f + sa * w * 0.42f, x + w / 2f + ca * w * 0.36f, y + h * 0.82f + sa * w * 0.36f, 1f, H(0x111111));
            }
            Label(title, x + w / 2f, y + h + 9f, 8f, Ink);
            Label(unit, x + w / 2f, y + h * 0.55f, 7f, H(0x333333));
        }

        private void MeterNeedle(float x, float y, float w, float h, float val, float max)
        {
            float t = val / max;
            t = t < 0f ? 0f : t > 1f ? 1f : t;
            float a = Pi * (1.2f + t * 0.6f);
            canvas.Line(x + w / 2f, y + h * 0.82f, x + w / 2f + (float)Math.Cos(a) * w * 0.44f, y + h * 0.82f + (float)Math.Sin(a) * w * 0.44f, 1.6f, H(0x111111));
        }

        // ───────────────────────── static layer (drawn once) ─────────────────────────

        private void DrawStatic()
        {
            CabCanvas g = canvas;
            g.Clear(H(0x0e0f10));
            Color32 plate = H(0x17191b);

            // Panel B: pneumatic gauges
            Plate(RegionB, plate);
            DialStatic(70, 75, 54, 0, 6, 1, "BC  BOGIE 1/2", "kg/cm²", DialFace, DialInk, true);
            DialStatic(205, 75, 54, 0, 12, 2, "MR / FP", "kg/cm²", DialFace, DialInk, true);
            DialStatic(70, 210, 54, 0, 10, 1, "BP", "kg/cm²", DialFace, DialInk, true);
            DialStatic(205, 210, 54, 0, 10, 1, "AIR FLOW", "indication", DialFace, DialInk, true);

            // Panel A: meters, lamps, switches
            Plate(RegionA, plate);
            float ax = RegionA[0];
            MeterStatic(ax + 18, 22, 46, 46, "BATTERY", "V");
            MeterStatic(ax + 72, 22, 46, 46, "OHE", "kV");
            for (int k = 0; k < 2; k++)
            {
                float x = ax + 130 + k * 42;
                g.FillRect(x, 16, 36, 60, H(0xf2f0e8));
                Label(k == 0 ? "BOGIE 1" : "BOGIE 2", x + 18, 86, 7, Ink);
            }
            Label("kN", ax + 172, 98, 8, Ink);
            LampStatic(ax + 245, 30, 11, Red, "LSDJ");
            LampStatic(ax + 279, 30, 11, Orange, "LSHO");
            LampStatic(ax + 313, 30, 11, Amber, "LSP");
            LampStatic(ax + 347, 30, 11, Red, "LSAF");
            LampStatic(ax + 262, 82, 10, Amber, "LSVW");
            LampStatic(ax + 308, 82, 10, Amber, "LSCE");
            for (int i = 0; i < PanelAToggles.Length; i++)
            {
                float tx = PanelAToggleX0 + i * PanelAToggleDx;
                ToggleStatic(tx, PanelAToggleY, PanelAToggles[i]);
                ToggleLever(tx, PanelAToggleY, PanelAToggleUp(i));
            }
            LampStatic(ax + 30, 265, 11, Green, "BPVR");
            LampStatic(ax + 70, 265, 11, Pink, "BPPB");
            LampStatic(ax + 110, 265, 11, Gold, "BPCS");
            // the yellow surround of the EMERGENCY STOP (the red mushroom itself is 3D)
            g.FillCircle(EmergencyStopX, EmergencyStopY, EmergencyStopR, H(0xf2c230));
            const string es = "EMERGENCY STOP";
            for (int k = 0; k < es.Length; k++)
                g.GlyphRotated(es[k], EmergencyStopX, EmergencyStopY, -1.55f + k * 0.24f, 0f, -EmergencyStopR + 6f, 7f, H(0x1b1b1b), true);

            // Panel C: DDU housing, keypad, switches, fault lamp, buzzer
            Plate(RegionC, plate);
            float cx0 = RegionC[0];
            g.FillRect(cx0 + 14, 20, 160, 112, H(0x2a2c2e));
            Color32 key = H(0xc9cbcd);
            g.FillRect(cx0 + 70 - 3.5f, 113 - 9 - 3.5f, 7, 7, key);
            g.FillRect(cx0 + 70 - 9 - 3.5f, 113 - 3.5f, 7, 7, key);
            g.FillRect(cx0 + 70 + 9 - 3.5f, 113 - 3.5f, 7, 7, key);
            g.FillRect(cx0 + 70 - 3.5f, 113 + 9 - 3.5f, 7, 7, key);
            for (int dy = -9; dy <= 9; dy += 9) g.FillRect(cx0 + 140, 113 + dy - 3.5f, 7, 7, key);
            ToggleStatic(cx0 + 30, 170, "HL");
            ToggleStatic(cx0 + 70, 170, "MKR");
            ToggleStatic(cx0 + 110, 170, "CAB L");
            ToggleStatic(cx0 + 150, 170, "FLR");
            ToggleStatic(cx0 + 190, 170, "PNL");
            ToggleLever(cx0 + 70, 170, false);
            ToggleLever(cx0 + 150, 170, false);
            ToggleLever(cx0 + 190, 170, false);
            LampStatic(cx0 + 205, 160, 9, Red, "LSFI");
            LampStatic(cx0 + 205, 205, 9, Yellow, "BPFA");
            g.FillRect(cx0 + 186, 22, 56, 56, H(0x1a1b1c));
            for (int r = 8; r <= 22; r += 7) g.Arc(cx0 + 214, 50, r, 0f, 2f * Pi, 2f, H(0x4a4c4f));
            Label("BZ V-O-F", cx0 + 214, 90, 8, Ink);

            // speedometer box face (centre pillar)
            float sx0 = RegionSpeedo[0], sy0 = RegionSpeedo[1], sx1 = RegionSpeedo[2], sy1 = RegionSpeedo[3];
            g.FillRect(sx0, sy0, sx1 - sx0, sy1 - sy0, H(0x1a1c1e));
            DialStatic((sx0 + sx1) / 2f, sy0 + 72, 62, 0, 160, 20, "km/h", "", LightFace, LightInk, false);
            for (int r = 0; r < 2; r++)
                for (int c = 0; c < 6; c++) g.FillRect(sx0 + 40 + c * 18, sy0 + 172 + r * 13, 13, 9, H(0xe7c21c));

            // Kavach DMI housing and soft keys (RDSO RM/0197: above Panel B)
            float kx0 = RegionDmi[0], ky0 = RegionDmi[1], kx1 = RegionDmi[2], ky1 = RegionDmi[3];
            g.FillRect(kx0, ky0, kx1 - kx0, ky1 - ky0, H(0x26282a));
            for (int i = 0; i < 6; i++) g.FillRect(kx0 + 12 + i * 27, ky1 - 14, 20, 8, H(0x4a4d52));

            // ALP Panel D
            Plate(RegionD, plate);
            float dx0 = RegionD[0];
            ToggleStatic(dx0 + 50, 380, "ZLDA");
            ToggleLever(dx0 + 50, 380, false);
            LampStatic(dx0 + 120, 380, 14, Green, "BPVR");
            g.FillCircle(dx0 + 190, 380, 12, H(0x1d4fb8));
            Label("HAND LAMP", dx0 + 190, 405, 8, Ink);
            ToggleStatic(dx0 + 250, 380, "HL SOCKET");
            ToggleLever(dx0 + 250, 380, false);
            Label("ALP", dx0 + 152, 455, 11, H(0x8a8d92));

            // AR PR (parking brake) gauge plate
            float px0 = RegionArpr[0], py0 = RegionArpr[1], px1 = RegionArpr[2], py1 = RegionArpr[3];
            g.FillRect(px0, py0, px1 - px0, py1 - py0, H(0xc9cbc7));
            Label("AR", px0 + 14, py0 + 10, 9, H(0x222222));
            Label("PR", px1 - 14, py0 + 10, 9, H(0x222222));
            DialStatic((px0 + px1) / 2f, (py0 + py1) / 2f + 4, 36, 0, 10, 2, "PARKING", "", LightFace, LightInk, true);

            // pedal labels (SANDING · PVEF · VIGILANCE)
            float lx0 = RegionPedals[0], ly0 = RegionPedals[1], lx1 = RegionPedals[2], ly1 = RegionPedals[3];
            g.FillRect(lx0, ly0, lx1 - lx0, ly1 - ly0, H(0x8f9396));
            string[] pedals = { "SANDING", "PVEF", "VIGILANCE" };
            for (int i = 0; i < 3; i++)
            {
                float x = lx0 + 38 + i * 75;
                g.FillRect(x - 32, ly0 + 6, 64, 24, H(0x111111));
                Label(pedals[i], x, ly0 + 18, 10, H(0xf0f0f0));
            }

            // A9 plate with its application zones
            float ax0 = RegionA9[0], ay0 = RegionA9[1], ax1 = RegionA9[2], ay1 = RegionA9[3];
            g.FillRect(ax0, ay0, ax1 - ax0, ay1 - ay0, H(0x1b1d1f));
            float acx = (ax0 + ax1) / 2f, acy = (ay0 + ay1) / 2f;
            Zone("REL", 0x3a8f4a, -2.4f, -1.85f, acx, acy);
            Zone("RUN", 0xcfcfcf, -1.85f, -1.35f, acx, acy);
            Zone("MIN", 0xe0b020, -1.35f, -1.05f, acx, acy);
            Zone("SERVICE", 0xe08a20, -1.05f, -0.2f, acx, acy);
            Zone("FULL", 0xd24a2a, -0.2f, 0.05f, acx, acy);
            Zone("EMERG", 0xb01e1e, 0.15f, 0.6f, acx, acy);
            g.FillCircle(acx, acy, 13, H(0x5a5d60));
            Label("A9", acx, ay1 - 10, 9, LampInk);

            // TE/BE throttle plate (TE forward, BE back — direction is a game assumption)
            float tx0 = RegionTebe[0], ty0 = RegionTebe[1], tx1 = RegionTebe[2], ty1 = RegionTebe[3];
            g.FillRect(tx0, ty0, tx1 - tx0, ty1 - ty0, H(0x1b1d1f));
            g.FillRect((tx0 + tx1) / 2f - 5, ty0 + 22, 10, ty1 - ty0 - 44, H(0x060606));
            Label("TE", (tx0 + tx1) / 2f, ty0 + 11, 11, TeGreen);
            Label("0", (tx0 + tx1) / 2f + 20, (ty0 + ty1) / 2f, 10, Pale);
            Label("BE", (tx0 + tx1) / 2f, ty1 - 11, 11, Gold);
            Label("F", tx0 + 10, ty0 + 40, 9, Pale);
            Label("0", tx0 + 10, (ty0 + ty1) / 2f, 9, Pale);
            Label("R", tx0 + 10, ty1 - 40, 9, Pale);

            Array.Copy(g.pixels, background, background.Length);
            staticDrawn = true;
        }

        private void Zone(string name, uint color, float a0, float a1, float acx, float acy)
        {
            canvas.Arc(acx, acy, 52f, a0, a1, 9f, H(color));
            float am = (a0 + a1) / 2f;
            Label(name, acx + (float)Math.Cos(am) * 35f, acy + (float)Math.Sin(am) * 35f, 7f, Pale);
        }

        // ───────────────────────── live layer ─────────────────────────

        /// <summary>Draws everything (web drawCab): the static layer from its buffer, then the live parts.
        /// Upload canvas.pixels afterwards.</summary>
        public void Draw(in CabValues v)
        {
            CabCanvas g = canvas;
            if (!staticDrawn) DrawStatic();
            else Array.Copy(background, g.pixels, background.Length);

            // Panel B needles
            Color32 needleRed = H(0xe23b2e), needleWhite = H(0xf5f5f5);
            Needle(70, 75, 54, 0, 6, v.bc, needleRed, 2.5f);
            Needle(70, 75, 54, 0, 6, v.bc * 0.98f, needleWhite, 2f);
            Hub(70, 75, 54);
            Needle(205, 75, 54, 0, 12, v.mr, needleRed, 2.5f);
            Needle(205, 75, 54, 0, 12, v.fp, needleWhite, 2f);
            Hub(205, 75, 54);
            Needle(70, 210, 54, 0, 10, v.bp, White, 2.5f);
            Hub(70, 210, 54);
            Needle(205, 210, 54, 0, 10, v.airflow * 10f, White, 2.5f);
            Hub(205, 210, 54);

            // Panel A
            float ax = RegionA[0];
            MeterNeedle(ax + 18, 22, 46, 46, v.battV, 150f);
            MeterNeedle(ax + 72, 22, 46, 46, v.oheKv, 30f);
            for (int k = 0; k < 2; k++)
            {
                float x = ax + 130 + k * 42;
                g.FillRect(x + 4, 20, 28, 52, H(0x1b1d20));
                const float mid = 46f;
                float h = v.te / 2f / 230f * 24f;
                h = h < -24f ? -24f : h > 24f ? 24f : h;
                g.FillRect(x + 10, h >= 0f ? mid - h : mid, 16, Math.Abs(h), h >= 0f ? TeGreen : Gold);
                g.FillRect(x + 6, mid, 24, 1, H(0xdddddd));
                Label("TE", x + 18, 26, 7, Ink);
                Label("BE", x + 18, 67, 7, Ink);
            }
            LampLit(ax + 245, 30, 11, Red, v.LSDJ);
            LampLit(ax + 279, 30, 11, Orange, v.LSHO);
            LampLit(ax + 313, 30, 11, Amber, v.LSP);
            LampLit(ax + 347, 30, 11, Red, v.LSAF);
            LampLit(ax + 262, 82, 10, Amber, v.LSVW);
            LampLit(ax + 308, 82, 10, Amber, v.LSCE);
            LampLit(ax + 30, 265, 11, Green, v.LSVW); // BPVR (vigilance reset) lights with the warning

            // Panel C: the DDU's LCD, the live switches, the fault lamps
            float cx0 = RegionC[0];
            g.FillRect(cx0 + 22, 28, 144, 66, v.night ? H(0x5fbf4a) : H(0x7fd65e));
            ddu.Format(v.speedKmh, v.te, v.oheKv, v.bp, v.bc, v.mr, v.slipping, v.vcdWarn, v.tractionCut, v.emergency);
            Color32 lcdInk = H(0x0f2a0c);
            for (int i = 0; i < CabDduText.LineCount; i++)
                g.Text(ddu.text[i], ddu.length[i], cx0 + 27, 31 + i * 12.4f, 10f, lcdInk, CabAlign.Left, CabBaseline.Top, true, true);
            ToggleLever(cx0 + 30, 170, v.headlight);
            ToggleLever(cx0 + 110, 170, v.cabLight);
            LampLit(cx0 + 205, 160, 9, Red, v.LSFI);
            LampLit(cx0 + 205, 205, 9, Yellow, v.LSFI);

            // speedometer: needle and the digital window
            float sx0 = RegionSpeedo[0], sy0 = RegionSpeedo[1], sx1 = RegionSpeedo[2];
            float scx = (sx0 + sx1) / 2f;
            Needle(scx, sy0 + 72, 62, 0, 160, v.speedKmh, H(0x1a1a1a), 3f);
            Hub(scx, sy0 + 72, 62);
            g.FillRect(sx0 + 52, sy0 + 142, 80, 20, lcdInk);
            int n = ddu.FormatInt(num, v.speedKmh, 3, '0');
            g.Text(num, n, scx, sy0 + 153, 15f, H(0x7fd65e), CabAlign.Center, CabBaseline.Middle, true, true);

            // Kavach DMI screen
            float kx0 = RegionDmi[0], ky0 = RegionDmi[1], kx1 = RegionDmi[2], ky1 = RegionDmi[3];
            g.FillRect(kx0 + 8, ky0 + 8, kx1 - kx0 - 16, ky1 - ky0 - 26, v.kavachOn ? H(0x0a1424) : H(0x060708));
            if (v.kavachOn)
            {
                // web: 'normal' white, 'warn' yellow, anything else red. kavach.js names the first stage
                // 'warning', so on the web (and here) every stage after normal shows red.
                Color32 col = v.kavachState == 0 ? Pale : H(0xff4a3a);
                Color32 blue = H(0x9fb4d8), green = H(0x3fbf5f);
                float dcx = kx0 + 52, dcy = ky0 + 64;
                const float r = 40f;
                bool hasPermitted = !float.IsNaN(v.kavachPermitted) && !float.IsInfinity(v.kavachPermitted);
                g.Arc(dcx, dcy, r, Pi * 0.75f, Pi * 2.25f, 7f, H(0x3a4a62));
                if (hasPermitted)
                    g.Arc(dcx, dcy, r, Pi * 0.75f, Pi * (0.75f + 1.5f * Math.Min(1f, v.kavachPermitted / 160f)), 7f, green);
                float a = Pi * (0.75f + 1.5f * Math.Min(1f, v.speedKmh / 160f));
                g.Line(dcx, dcy, dcx + (float)Math.Cos(a) * (r - 6f), dcy + (float)Math.Sin(a) * (r - 6f), 3f, col);
                n = ddu.FormatInt(num, v.speedKmh, 0, ' ');
                g.Text(num, n, dcx, dcy + 22, 15f, col);
                Label("KAVACH", kx0 + 135, ky0 + 20, 10, blue);
                if (hasPermitted)
                {
                    n = ddu.FormatInt(num, v.kavachPermitted, 0, ' ');
                    g.Text(num, n, kx0 + 135, ky0 + 46, 18f, green);
                }
                else Label("--", kx0 + 135, ky0 + 46, 18, green);
                Label("permitted", kx0 + 135, ky0 + 62, 8, blue);
                if (v.kavachHasTarget)
                {
                    n = ddu.FormatInt(num, v.kavachTargetKmh, 0, ' ');
                    num[n++] = ' '; num[n++] = '@'; num[n++] = ' ';
                    n += FormatIntAt(num, n, v.kavachTargetDist);
                    num[n++] = ' '; num[n++] = 'm';
                    g.Text(num, n, kx0 + 135, ky0 + 84, 9f, Pale);
                }
                if (v.kavachState != 0)
                {
                    int si = v.kavachState < 0 || v.kavachState >= KavachStateNames.Length ? 1 : v.kavachState;
                    Label(KavachStateNames[si], kx0 + 135, ky0 + 100, 10, col);
                }
            }
            else Label("KAVACH", (kx0 + kx1) / 2f, (ky0 + ky1) / 2f - 6, 11, H(0x3a3d42));

            // ALP Panel D: BPVR lights with the vigilance warning
            LampLit(RegionD[0] + 120, 380, 14, Green, v.LSVW);

            // AR PR parking gauge
            float px0 = RegionArpr[0], py0 = RegionArpr[1], px1 = RegionArpr[2], py1 = RegionArpr[3];
            Needle((px0 + px1) / 2f, (py0 + py1) / 2f + 4, 36, 0, 10, v.parking, H(0x1a1a1a), 2f);
            Hub((px0 + px1) / 2f, (py0 + py1) / 2f + 4, 36);
        }

        private readonly char[] num2 = new char[24];

        private int FormatIntAt(char[] buf, int at, double value)
        {
            int n = ddu.FormatInt(num2, value, 0, ' ');
            if (at + n + 2 > buf.Length) n = Math.Max(0, buf.Length - at - 2);
            for (int i = 0; i < n; i++) buf[at + i] = num2[i];
            return n;
        }
    }
}
