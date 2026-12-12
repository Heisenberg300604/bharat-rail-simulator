// LiveryArt — the painted artwork for the Tejas and Duronto coach sides (web world/models/liveryArt.js),
// drawn once on first use on the CPU (CoachCanvas, see CoachTextures.cs) and sampled by the livery shader
// (BharatRail/Livery) from the position on the body: u = 0..1 along the coach (left to right seen from
// outside), v = 0..1 from the bottom of the side to the cant rail. 2048 x 256 px as on the web
// (2.67 MB each with mipmaps, RGBA32). Same seeds as the web, so the meadow and the glow patches fall in
// the same places; anti-aliasing and fonts differ slightly.
// Game approximations after the owner's reference photos (2026-11-21), not the official vinyl artwork.
// Owned by the coach-bodies agent.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.Train
{
    public static class LiveryArt
    {
        public const int W = 2048, H = 256;

        private static readonly Dictionary<string, Texture2D> cache = new Dictionary<string, Texture2D>();

        public static bool Has(string livery) => livery == "tejas" || livery == "duronto";

        /// <summary>The artwork texture for a livery (built on first use, then shared), or null.</summary>
        public static Texture2D Get(string livery)
        {
            if (!Has(livery)) return null;
            if (cache.TryGetValue(livery, out var t) && t != null) return t;
            t = CoachTextures.ToTexture(Paint(livery), "LiveryArt_" + livery, false);
            cache[livery] = t;
            return t;
        }

        /// <summary>The artwork as a canvas (row 0 = top of the side).</summary>
        public static CoachCanvas Paint(string livery) => livery == "tejas" ? DrawTejas() : livery == "duronto" ? DrawDuronto() : null;

        // ------------------------------------------------------------------ helpers

        private static readonly float[] scratch = new float[2 * 66];

        /// <summary>Stroke an ellipse (centre, radii, rotation) with the rosette's scale(1, 1.25) about (ox, oy).</summary>
        private static void Ellipse(CoachCanvas g, float ox, float oy, float cx, float cy, float rx, float ry, float rot, float lw)
        {
            int n = Math.Clamp((int)(MathF.Max(rx, ry) * 0.9f) + 10, 12, 64);
            float cr = MathF.Cos(rot), sr = MathF.Sin(rot);
            for (int i = 0; i < n; i++)
            {
                float a = i * MathF.PI * 2 / n, ex = MathF.Cos(a) * rx, ey = MathF.Sin(a) * ry;
                scratch[i * 2] = ox + cx + ex * cr - ey * sr;
                scratch[i * 2 + 1] = oy + (cy + ex * sr + ey * cr) * 1.25f;
            }
            g.MPolyline(scratch, n, lw, true);
        }

        /// <summary>A mandala-like rosette (rings, petals and outer flourishes), stroked in one colour.</summary>
        private static void Rosette(CoachCanvas g, float cx, float cy, float r, Color32 color)
        {
            const float lw = 2f;
            foreach (float q in new[] { 1f, 0.78f, 0.55f, 0.3f }) Ellipse(g, cx, cy, 0, 0, r * q, r * q, 0, lw);
            // petals between the rings
            float[] rings = { 0.9f, 0.66f, 0.42f };
            int[] counts = { 24, 16, 10 };
            for (int j = 0; j < 3; j++)
                for (int i = 0; i < counts[j]; i++)
                {
                    float a = (float)i / counts[j] * MathF.PI * 2;
                    Ellipse(g, cx, cy, MathF.Cos(a) * r * rings[j], MathF.Sin(a) * r * rings[j], r * 0.11f, r * 0.045f, a, lw);
                }
            // outer flourishes (quadratic curves)
            for (int i = 0; i < 12; i++)
            {
                float a = (float)i / 12 * MathF.PI * 2;
                float x0 = MathF.Cos(a) * r, y0 = MathF.Sin(a) * r;
                float x1 = MathF.Cos(a + 0.2f) * r * 1.35f, y1 = MathF.Sin(a + 0.2f) * r * 1.35f;
                float x2 = MathF.Cos(a + 0.35f) * r * 1.15f, y2 = MathF.Sin(a + 0.35f) * r * 1.15f;
                const int n = 9;
                for (int s = 0; s < n; s++)
                {
                    float t = s / (float)(n - 1), u = 1 - t;
                    scratch[s * 2] = cx + u * u * x0 + 2 * u * t * x1 + t * t * x2;
                    scratch[s * 2 + 1] = cy + (u * u * y0 + 2 * u * t * y1 + t * t * y2) * 1.25f;
                }
                g.MPolyline(scratch, n, lw);
            }
            g.Flush(color); // every stroke shares one mask: crossings are not darkened twice (the web's are, barely)
        }

        // ------------------------------------------------------------------ Tejas

        private static readonly GradStop[] TejasGrad = { new GradStop(0f, 0xf8bd2e), new GradStop(0.45f, 0xf6a326), new GradStop(1f, 0xec7a1b) };
        private static readonly GradStop[] TejasGlow = { new GradStop(0f, 0xffd65a, 0.35f), new GradStop(1f, 0xffd65a, 0f) };

        /// <summary>Tejas: golden yellow at the top deepening to orange, guilloche waves, rosettes, name.</summary>
        private static CoachCanvas DrawTejas()
        {
            var g = new CoachCanvas(W, H, 1f);
            g.MRect(0, 0, W, H);
            g.FlushLinear(0, 0, 0, H, TejasGrad);
            // soft brighter glow patches, as in the vinyl
            var rand = new CoachTextures.SeededRandom(17);
            for (int i = 0; i < 9; i++)
            {
                float x = (float)(rand.Next() * W);
                g.MRect(x - 221, 0, 442, H);
                g.FlushRadial(x, H * 0.35f, 4, 220, TejasGlow);
            }
            // guilloche: many fine wavy lines across the side
            var line = new float[2 * (W / 8 + 1)];
            for (int q = -4; q < H / 5f + 4; q++)
            {
                int n = 0;
                for (int x = 0; x <= W; x += 8)
                {
                    line[n * 2] = x;
                    line[n * 2 + 1] = q * 5 + 4 * MathF.Sin(x * 0.012f + q * 0.35f) + 2.5f * MathF.Sin(x * 0.031f - q * 0.2f);
                    n++;
                }
                g.MPolyline(line, n, 1f);
                g.Flush(q % 2 != 0 ? CoachCanvas.Rgba(214, 105, 18, 0.30f) : CoachCanvas.Rgba(255, 220, 120, 0.22f));
            }
            // rosettes beside each door and mid-coach (doors sit ~2 m in from each end)
            var ink = CoachCanvas.Rgba(214, 96, 20, 0.42f);
            foreach (float u in new[] { 0.04f, 0.155f, 0.5f, 0.845f, 0.96f }) Rosette(g, u * W, H * 0.5f, H * 0.33f, ink);
            // the name, in gold with a darker edge, below the windows
            var edge = CoachCanvas.Rgba(170, 70, 10, 0.8f);
            var gold = CoachCanvas.Hex(0xffd34a);
            foreach (float u in new[] { 0.38f, 0.62f }) g.Text("TEJAS", CoachFont.Serif, 34, u * W, H * 0.76f, 0, gold, 0, 3, edge);
            if (CoachTextures.Engine.Indic)
                foreach (float u in new[] { 0.27f, 0.73f }) g.Text("तेजस", CoachFont.Devanagari, 28, u * W, H * 0.76f, 0, gold, 0, 3, edge);
            // darker foot line
            g.FillRect(0, H - 5, W, 5, CoachCanvas.Rgba(190, 80, 15, 0.9f));
            return g;
        }

        // ------------------------------------------------------------------ Duronto

        /// <summary>Cheap smooth 2D value noise in [0, 1] (seeded lattice, smoothstep blend): web valueNoise.</summary>
        private sealed class ValueNoise
        {
            private const int N = 64;
            private readonly float[] grid = new float[N * N];
            public ValueNoise(uint seed)
            {
                var rand = new CoachTextures.SeededRandom(seed);
                for (int i = 0; i < grid.Length; i++) grid[i] = (float)rand.Next();
            }
            private float At(int i, int j) => grid[(((j % N) + N) % N) * N + (((i % N) + N) % N)];
            private static double S(double t) => t * t * (3 - 2 * t);
            public double Get(double x, double y)
            {
                int i = (int)Math.Floor(x), j = (int)Math.Floor(y);
                double fx = S(x - i), fy = S(y - j);
                double a = At(i, j) + (At(i + 1, j) - At(i, j)) * fx;
                double b = At(i, j + 1) + (At(i + 1, j + 1) - At(i, j + 1)) * fx;
                return a + (b - a) * fy;
            }
        }

        private static readonly double[] Green = { 62, 150, 40 }, Lime = { 150, 196, 52 }, Yellow = { 242, 206, 44 }, Orange = { 238, 138, 30 }, Red = { 205, 52, 34 };

        private static void Mix(double[] p, double[] q, double t, double[] o)
        {
            for (int i = 0; i < 3; i++) o[i] = p[i] + (q[i] - p[i]) * t;
        }

        /// <summary>Duronto: a dense painted meadow (brush strokes), with a grey strip along the foot.</summary>
        private static CoachCanvas DrawDuronto()
        {
            var g = new CoachCanvas(W, H, 1f);
            var n1 = new ValueNoise(31);
            var n2 = new ValueNoise(47);
            var rand = new CoachTextures.SeededRandom(5);
            var col = new double[3];
            var tmp = new double[3];
            void ColourAt(double x, double y)
            {
                double a = 0.65 * n1.Get(x / 110, y / 70) + 0.35 * n1.Get(x / 40, y / 28); // green <-> yellow
                double b = 0.45 * n2.Get(x / 70, y / 50) + 0.55 * n2.Get(x / 14, y / 10); // flowers (orange/red): small, scattered
                if (a < 0.45) Mix(Green, Lime, a / 0.45, col); else Mix(Lime, Yellow, Math.Min(1, (a - 0.45) / 0.3), col);
                if (b > 0.62) { Mix(col, b > 0.73 ? Red : Orange, Math.Min(1, (b - 0.62) / 0.08), tmp); col[0] = tmp[0]; col[1] = tmp[1]; col[2] = tmp[2]; }
            }
            // under-painting: broad colour fields at quarter resolution, scaled up smoothly
            const int q = 4;
            int sw = W / q, sh = H / q;
            var small = new byte[sw * sh * 3];
            for (int y = 0; y < sh; y++)
                for (int x = 0; x < sw; x++)
                {
                    ColourAt(x * q, y * q);
                    int i = (y * sw + x) * 3;
                    small[i] = (byte)col[0]; small[i + 1] = (byte)col[1]; small[i + 2] = (byte)col[2];
                }
            for (int y = 0; y < H; y++)
            {
                float fy = Math.Clamp((y + 0.5f) / q - 0.5f, 0, sh - 1);
                int y0 = (int)fy, y1 = Math.Min(sh - 1, y0 + 1);
                float ty = fy - y0;
                for (int x = 0; x < W; x++)
                {
                    float fx = Math.Clamp((x + 0.5f) / q - 0.5f, 0, sw - 1);
                    int x0 = (int)fx, x1 = Math.Min(sw - 1, x0 + 1);
                    float tx = fx - x0;
                    int a = (y0 * sw + x0) * 3, b = (y0 * sw + x1) * 3, c = (y1 * sw + x0) * 3, d = (y1 * sw + x1) * 3;
                    float r = Lerp2(small[a], small[b], small[c], small[d], tx, ty);
                    float gg = Lerp2(small[a + 1], small[b + 1], small[c + 1], small[d + 1], tx, ty);
                    float bb = Lerp2(small[a + 2], small[b + 2], small[c + 2], small[d + 2], tx, ty);
                    g.px[y * W + x] = new Color32((byte)(r + 0.5f), (byte)(gg + 0.5f), (byte)(bb + 0.5f), 255);
                }
            }
            // brush strokes in the local colour, lightened or darkened, mostly leaning one way
            for (int i = 0; i < 14000; i++)
            {
                double x = rand.Next() * W;
                double y = rand.Next() * H;
                ColourAt(x, y);
                double kk = 0.7 + rand.Next() * 0.6;
                var c = new Color32((byte)Math.Min(255, col[0] * kk), (byte)Math.Min(255, col[1] * kk), (byte)Math.Min(255, col[2] * kk), 255);
                float lw = (float)(1.5 + rand.Next() * 3);
                double len = 5 + rand.Next() * 14;
                double ang = -0.9 + (rand.Next() - 0.5) * 0.9;
                g.MSeg((float)x, (float)y, (float)(x + Math.Cos(ang) * len), (float)(y + Math.Sin(ang) * len), lw, true);
                g.Flush(c);
            }
            // the grey strip along the bottom of the side
            g.FillRect(0, H - 24, W, 24, CoachCanvas.Hex(0xb9bcbe));
            g.FillRect(0, H - 25, W, 2, CoachCanvas.Hex(0, 0.18f));
            return g;
        }

        private static float Lerp2(float a, float b, float c, float d, float tx, float ty)
        {
            float top = a + (b - a) * tx, bot = c + (d - c) * tx;
            return top + (bot - top) * ty;
        }
    }
}
