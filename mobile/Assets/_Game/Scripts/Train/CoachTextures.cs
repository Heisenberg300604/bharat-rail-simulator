// CoachTextures — the painted coach side textures (web world/textures.js makeLhbSideTexture,
// makeIcfSideTexture incl. kind 'slr', and their emissive "lights on" masks), drawn on the CPU.
// Owned by the coach-bodies agent.
//
// Unity has no 2D canvas, so CoachCanvas below is a small one: rectangles, rounded rectangles, convex
// polygons, stroked lines / curves, linear gradients, clipping and text, all anti-aliased by coverage.
// Painters take the web's own numbers (metres on the coach -> web canvas pixels); the canvas scales them.
//
// SIZE. The web paints 4096 x 512 plus a 2048 x 256 glow canvas per variant. Here: ONE 2048 x 256
// RGBA32 texture per variant (Scale = 0.5), mipmapped: RGB = the side, ALPHA = the window glow mask
// (the web's glow colours are one warm tint at two strengths, so the mask is a single channel and the
// shader multiplies it by the tint). 2.67 MB per variant with mipmaps.
//
// TEXT (coach class lettering, coach plate, destination boards). No font files; the same three back-ends
// as World/StationSigns.cs:
//   1. Android (the target): android.graphics.Paint/Canvas through JNI, so the phone's own text engine
//      shapes Devanagari properly ("नई दिल्ली ⇄ आगरा छावनी", "वातानुकूलित 3-टियर", "शयनयान", "तेजस").
//   2. Editor / macOS / iOS: Unity dynamic OS fonts, one glyph per character. Hindi shows the right letters
//      but conjuncts are not joined (Unity's legacy font path does no complex-script shaping).
//   3. Built-in 5 x 7 pixel font (no GPU, no fonts): English only; a Hindi board falls back to the
//      English names and Hindi lettering is left out.
// The "⇄" between the two station names is drawn as two small arrows by the canvas itself (not every
// phone font has U+21C4).

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.Train
{
    public enum CoachFont { Sans, Devanagari, Serif }

    /// <summary>One gradient colour stop (canvas addColorStop): t in 0..1, rgb 0..255, a 0..1.</summary>
    public struct GradStop
    {
        public float t, r, g, b, a;
        public GradStop(float t, int rgb, float a = 1f)
        {
            this.t = t; r = (rgb >> 16) & 255; g = (rgb >> 8) & 255; b = rgb & 255; this.a = a;
        }
    }

    /// <summary>Draws one line of text into a canvas mask. Sizes and positions in canvas (device) pixels.</summary>
    public interface ICoachTextEngine
    {
        /// <summary>Can it draw Devanagari at all?</summary>
        bool Indic { get; }
        float Measure(string text, CoachFont font, float px);
        /// <summary>Left edge at xLeft, vertical middle of the em box at yMid (canvas textBaseline 'middle').</summary>
        void Draw(CoachCanvas c, string text, CoachFont font, float px, float xLeft, float yMid);
    }

    /// <summary>A tiny 2D canvas. Coordinates are WEB canvas pixels (y down), scaled by <see cref="k"/>.
    /// Shapes are first rasterised into a coverage mask (max), then composited once by a Flush call, so
    /// overlapping segments of one stroke never blend twice.</summary>
    public sealed class CoachCanvas
    {
        public readonly int w, h;
        public readonly float k;
        public readonly Color32[] px;   // row 0 = TOP (canvas order)
        private readonly float[] m;
        private int mx0, my0, mx1 = -1, my1 = -1;

        public CoachCanvas(int webW, int webH, float k)
        {
            this.k = k;
            w = Math.Max(1, (int)MathF.Round(webW * k));
            h = Math.Max(1, (int)MathF.Round(webH * k));
            px = new Color32[w * h];
            m = new float[w * h];
            mx0 = w; my0 = h;
        }

        public static Color32 Hex(int rgb, float a = 1f) =>
            new Color32((byte)((rgb >> 16) & 255), (byte)((rgb >> 8) & 255), (byte)(rgb & 255), (byte)MathF.Round(Math.Clamp(a, 0f, 1f) * 255f));

        public static Color32 Rgba(int r, int g, int b, float a) => new Color32((byte)r, (byte)g, (byte)b, (byte)MathF.Round(Math.Clamp(a, 0f, 1f) * 255f));

        // ------------------------------------------------------------------ mask plumbing

        private bool Box(float fx0, float fy0, float fx1, float fy1, out int x0, out int y0, out int x1, out int y1)
        {
            x0 = Math.Max(0, (int)MathF.Floor(fx0)); y0 = Math.Max(0, (int)MathF.Floor(fy0));
            x1 = Math.Min(w - 1, (int)MathF.Ceiling(fx1)); y1 = Math.Min(h - 1, (int)MathF.Ceiling(fy1));
            if (x1 < x0 || y1 < y0) return false;
            if (x0 < mx0) mx0 = x0; if (y0 < my0) my0 = y0; if (x1 > mx1) mx1 = x1; if (y1 > my1) my1 = y1;
            return true;
        }

        /// <summary>Raise one mask pixel (device coordinates). Used by the text engines.</summary>
        public void Put(int x, int y, float a)
        {
            if (x < 0 || y < 0 || x >= w || y >= h || a <= 0f) return;
            int i = y * w + x;
            if (a > m[i]) m[i] = a;
            if (x < mx0) mx0 = x; if (y < my0) my0 = y; if (x > mx1) mx1 = x; if (y > my1) my1 = y;
        }

        private void ClearMask()
        {
            for (int y = my0; y <= my1; y++) Array.Clear(m, y * w + mx0, mx1 - mx0 + 1);
            mx0 = w; my0 = h; mx1 = -1; my1 = -1;
        }

        // ------------------------------------------------------------------ shapes (into the mask)

        /// <summary>Rectangle, fractional edges by area coverage (negative sizes allowed, as on the canvas).</summary>
        public void MRect(float x, float y, float rw, float rh)
        {
            if (rw < 0) { x += rw; rw = -rw; }
            if (rh < 0) { y += rh; rh = -rh; }
            float x0 = x * k, y0 = y * k, x1 = (x + rw) * k, y1 = (y + rh) * k;
            if (!Box(x0, y0, x1 - 1e-4f, y1 - 1e-4f, out int ix0, out int iy0, out int ix1, out int iy1)) return;
            for (int py = iy0; py <= iy1; py++)
            {
                float cy = MathF.Min(py + 1, y1) - MathF.Max(py, y0);
                if (cy <= 0f) continue;
                int row = py * w;
                for (int qx = ix0; qx <= ix1; qx++)
                {
                    float cx = MathF.Min(qx + 1, x1) - MathF.Max(qx, x0);
                    if (cx <= 0f) continue;
                    float a = cx * cy;
                    if (a > m[row + qx]) m[row + qx] = a;
                }
            }
        }

        private static float RoundRectCoverage(float pxc, float pyc, float cx, float cy, float hx, float hy, float r)
        {
            float qx = MathF.Abs(pxc - cx) - (hx - r), qy = MathF.Abs(pyc - cy) - (hy - r);
            float ox = MathF.Max(qx, 0f), oy = MathF.Max(qy, 0f);
            float d = MathF.Sqrt(ox * ox + oy * oy) + MathF.Min(MathF.Max(qx, qy), 0f) - r;
            return Math.Clamp(0.5f - d, 0f, 1f);
        }

        /// <summary>Rounded rectangle (canvas roundRect), radius in web pixels.</summary>
        public void MRoundRect(float x, float y, float rw, float rh, float r)
        {
            if (rw < 0) { x += rw; rw = -rw; }
            if (rh < 0) { y += rh; rh = -rh; }
            float x0 = x * k, y0 = y * k, x1 = (x + rw) * k, y1 = (y + rh) * k;
            float hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, cx = x0 + hx, cy = y0 + hy;
            float rr = MathF.Min(r * k, MathF.Min(hx, hy));
            if (!Box(x0 - 1, y0 - 1, x1, y1, out int ix0, out int iy0, out int ix1, out int iy1)) return;
            for (int py = iy0; py <= iy1; py++)
            {
                int row = py * w;
                for (int qx = ix0; qx <= ix1; qx++)
                {
                    float a = RoundRectCoverage(qx + 0.5f, py + 0.5f, cx, cy, hx, hy, rr);
                    if (a > m[row + qx]) m[row + qx] = a;
                }
            }
        }

        /// <summary>Keep only the part of the mask inside a rounded rectangle (canvas clip()).</summary>
        public void ClipRoundRect(float x, float y, float rw, float rh, float r)
        {
            if (mx1 < mx0) return;
            float x0 = x * k, y0 = y * k, x1 = (x + rw) * k, y1 = (y + rh) * k;
            float hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, cx = x0 + hx, cy = y0 + hy;
            float rr = MathF.Min(r * k, MathF.Min(hx, hy));
            for (int py = my0; py <= my1; py++)
            {
                int row = py * w;
                for (int qx = mx0; qx <= mx1; qx++)
                {
                    if (m[row + qx] <= 0f) continue;
                    float a = RoundRectCoverage(qx + 0.5f, py + 0.5f, cx, cy, hx, hy, rr);
                    if (a < m[row + qx]) m[row + qx] = a;
                }
            }
        }

        /// <summary>Filled convex polygon; xy = x0,y0,x1,y1,... in web pixels (either winding).</summary>
        public void MPoly(params float[] xy)
        {
            int n = xy.Length / 2;
            float minX = float.MaxValue, minY = float.MaxValue, maxX = float.MinValue, maxY = float.MinValue, area = 0;
            for (int i = 0; i < n; i++)
            {
                float ax = xy[i * 2] * k, ay = xy[i * 2 + 1] * k;
                int j = (i + 1) % n;
                area += ax * xy[j * 2 + 1] * k - xy[j * 2] * k * ay;
                minX = MathF.Min(minX, ax); maxX = MathF.Max(maxX, ax); minY = MathF.Min(minY, ay); maxY = MathF.Max(maxY, ay);
            }
            float s = area >= 0 ? 1f : -1f;
            if (!Box(minX - 1, minY - 1, maxX, maxY, out int ix0, out int iy0, out int ix1, out int iy1)) return;
            for (int py = iy0; py <= iy1; py++)
            {
                int row = py * w;
                for (int qx = ix0; qx <= ix1; qx++)
                {
                    float d = float.MaxValue;
                    for (int i = 0; i < n; i++)
                    {
                        int j = (i + 1) % n;
                        float ax = xy[i * 2] * k, ay = xy[i * 2 + 1] * k, ex = xy[j * 2] * k - ax, ey = xy[j * 2 + 1] * k - ay;
                        float len = MathF.Sqrt(ex * ex + ey * ey);
                        if (len < 1e-5f) continue;
                        float di = s * (ex * (py + 0.5f - ay) - ey * (qx + 0.5f - ax)) / len;
                        if (di < d) d = di;
                    }
                    float a = Math.Clamp(d + 0.5f, 0f, 1f);
                    if (a > m[row + qx]) m[row + qx] = a;
                }
            }
        }

        /// <summary>One stroked segment, width lw (web pixels); butt or round caps.</summary>
        public void MSeg(float x0, float y0, float x1, float y1, float lw, bool round = false)
        {
            x0 *= k; y0 *= k; x1 *= k; y1 *= k;
            float hl = MathF.Max(lw * k, 0.6f) / 2;   // hairlines never vanish at half scale
            float thin = MathF.Min(1f, lw * k / 0.6f);
            float dx = x1 - x0, dy = y1 - y0, len = MathF.Sqrt(dx * dx + dy * dy);
            if (len < 1e-4f) { if (!round) return; dx = 1; dy = 0; len = 0; } else { dx /= len; dy /= len; }
            if (!Box(MathF.Min(x0, x1) - hl - 1, MathF.Min(y0, y1) - hl - 1, MathF.Max(x0, x1) + hl + 1, MathF.Max(y0, y1) + hl + 1,
                    out int ix0, out int iy0, out int ix1, out int iy1)) return;
            for (int py = iy0; py <= iy1; py++)
            {
                int row = py * w;
                for (int qx = ix0; qx <= ix1; qx++)
                {
                    float rx = qx + 0.5f - x0, ry = py + 0.5f - y0;
                    float along = rx * dx + ry * dy, across = MathF.Abs(rx * dy - ry * dx);
                    float a;
                    if (round)
                    {
                        float t = Math.Clamp(along, 0f, len), ex = rx - dx * t, ey = ry - dy * t;
                        a = Math.Clamp(hl + 0.5f - MathF.Sqrt(ex * ex + ey * ey), 0f, 1f);
                    }
                    else
                    {
                        a = Math.Clamp(hl + 0.5f - across, 0f, 1f) * Math.Clamp(MathF.Min(along + 0.5f, len - along + 0.5f), 0f, 1f);
                    }
                    a *= thin;
                    if (a > m[row + qx]) m[row + qx] = a;
                }
            }
        }

        /// <summary>Stroked polyline (round joins).</summary>
        public void MPolyline(float[] xy, int count, float lw, bool closed = false)
        {
            for (int i = 0; i + 1 < count; i++) MSeg(xy[i * 2], xy[i * 2 + 1], xy[i * 2 + 2], xy[i * 2 + 3], lw, true);
            if (closed && count > 2) MSeg(xy[count * 2 - 2], xy[count * 2 - 1], xy[0], xy[1], lw, true);
        }

        // ------------------------------------------------------------------ compositing

        private void Blend(int i, float r, float g, float b, float a)
        {
            if (a <= 0f) return;
            Color32 d = px[i];
            if (a >= 0.999f) { px[i] = new Color32((byte)(r + 0.5f), (byte)(g + 0.5f), (byte)(b + 0.5f), 255); return; }
            px[i] = new Color32((byte)(d.r + (r - d.r) * a + 0.5f), (byte)(d.g + (g - d.g) * a + 0.5f), (byte)(d.b + (b - d.b) * a + 0.5f), 255);
        }

        /// <summary>Composite the mask in one colour (its alpha applies), then clear the mask.</summary>
        public void Flush(Color32 c)
        {
            if (mx1 < mx0) return;
            float ca = c.a / 255f;
            for (int y = my0; y <= my1; y++)
            {
                int row = y * w;
                for (int x = mx0; x <= mx1; x++)
                {
                    float a = m[row + x];
                    if (a > 0f) Blend(row + x, c.r, c.g, c.b, a * ca);
                }
            }
            ClearMask();
        }

        private static void Sample(GradStop[] stops, float t, out float r, out float g, out float b, out float a)
        {
            if (t <= stops[0].t) { r = stops[0].r; g = stops[0].g; b = stops[0].b; a = stops[0].a; return; }
            for (int i = 1; i < stops.Length; i++)
            {
                if (t > stops[i].t) continue;
                GradStop p = stops[i - 1], q = stops[i];
                float f = (t - p.t) / MathF.Max(1e-6f, q.t - p.t);
                r = p.r + (q.r - p.r) * f; g = p.g + (q.g - p.g) * f; b = p.b + (q.b - p.b) * f; a = p.a + (q.a - p.a) * f;
                return;
            }
            GradStop l = stops[stops.Length - 1];
            r = l.r; g = l.g; b = l.b; a = l.a;
        }

        /// <summary>Composite the mask with a linear gradient from (x0,y0) to (x1,y1) (web pixels).</summary>
        public void FlushLinear(float x0, float y0, float x1, float y1, GradStop[] stops)
        {
            if (mx1 < mx0) return;
            x0 *= k; y0 *= k; x1 *= k; y1 *= k;
            float dx = x1 - x0, dy = y1 - y0, dd = MathF.Max(1e-6f, dx * dx + dy * dy);
            for (int y = my0; y <= my1; y++)
            {
                int row = y * w;
                for (int x = mx0; x <= mx1; x++)
                {
                    float cov = m[row + x];
                    if (cov <= 0f) continue;
                    float t = ((x + 0.5f - x0) * dx + (y + 0.5f - y0) * dy) / dd;
                    Sample(stops, t, out float r, out float g, out float b, out float a);
                    Blend(row + x, r, g, b, a * cov);
                }
            }
            ClearMask();
        }

        /// <summary>Composite the mask with a radial gradient centred (cx,cy), radius r0..r1 (web pixels).</summary>
        public void FlushRadial(float cx, float cy, float r0, float r1, GradStop[] stops)
        {
            if (mx1 < mx0) return;
            cx *= k; cy *= k; r0 *= k; r1 *= k;
            for (int y = my0; y <= my1; y++)
            {
                int row = y * w;
                for (int x = mx0; x <= mx1; x++)
                {
                    float cov = m[row + x];
                    if (cov <= 0f) continue;
                    float ex = x + 0.5f - cx, ey = y + 0.5f - cy;
                    float t = (MathF.Sqrt(ex * ex + ey * ey) - r0) / MathF.Max(1e-6f, r1 - r0);
                    Sample(stops, t, out float r, out float g, out float b, out float a);
                    Blend(row + x, r, g, b, a * cov);
                }
            }
            ClearMask();
        }

        /// <summary>Grow the mask by `radius` device pixels (for strokeText).</summary>
        private void Dilate(float radius)
        {
            if (mx1 < mx0) return;
            int R = (int)MathF.Ceiling(radius);
            int x0 = Math.Max(0, mx0 - R), y0 = Math.Max(0, my0 - R), x1 = Math.Min(w - 1, mx1 + R), y1 = Math.Min(h - 1, my1 + R);
            int bw = x1 - x0 + 1, bh = y1 - y0 + 1;
            var src = new float[bw * bh];
            for (int y = 0; y < bh; y++) Array.Copy(m, (y + y0) * w + x0, src, y * bw, bw);
            for (int y = 0; y < bh; y++)
                for (int x = 0; x < bw; x++)
                {
                    float best = 0f;
                    for (int oy = -R; oy <= R; oy++)
                    {
                        int sy = y + oy;
                        if (sy < 0 || sy >= bh) continue;
                        for (int ox = -R; ox <= R; ox++)
                        {
                            int sx = x + ox;
                            if (sx < 0 || sx >= bw) continue;
                            float v = src[sy * bw + sx];
                            if (v <= best) continue;
                            float fall = Math.Clamp(radius + 0.5f - MathF.Sqrt(ox * ox + oy * oy), 0f, 1f);
                            if (v * fall > best) best = v * fall;
                        }
                    }
                    m[(y + y0) * w + x + x0] = best;
                }
            mx0 = x0; my0 = y0; mx1 = x1; my1 = y1;
        }

        // ------------------------------------------------------------------ conveniences

        public void FillRect(float x, float y, float rw, float rh, Color32 c) { MRect(x, y, rw, rh); Flush(c); }

        public void FillRoundRect(float x, float y, float rw, float rh, float r, Color32 c) { MRoundRect(x, y, rw, rh, r); Flush(c); }

        /// <summary>strokeRect: a line of width lw centred on the outline.</summary>
        public void StrokeRect(float x, float y, float rw, float rh, float lw, Color32 c)
        {
            if (rw < 0) { x += rw; rw = -rw; }
            if (rh < 0) { y += rh; rh = -rh; }
            float hl = MathF.Max(lw, 1f / k) / 2;
            MRect(x - hl, y - hl, rw + 2 * hl, 2 * hl);
            MRect(x - hl, y + rh - hl, rw + 2 * hl, 2 * hl);
            MRect(x - hl, y + hl, 2 * hl, rh - 2 * hl);
            MRect(x + rw - hl, y + hl, 2 * hl, rh - 2 * hl);
            Flush(c);
        }

        /// <summary>fillRect(0, 0, W, H) with a top-to-bottom gradient (the weathering overlays).</summary>
        public void OverlayVertical(GradStop[] stops)
        {
            for (int y = 0; y < h; y++)
            {
                Sample(stops, (y + 0.5f) / h, out float r, out float g, out float b, out float a);
                if (a <= 0f) continue;
                int row = y * w;
                for (int x = 0; x < w; x++) Blend(row + x, r, g, b, a);
            }
        }

        public void Clear(Color32 c)
        {
            c.a = 255;
            for (int i = 0; i < px.Length; i++) px[i] = c;
        }

        // ------------------------------------------------------------------ text

        private const char Arrows = '⇄';

        private static float PiecesWidth(ICoachTextEngine eng, string text, CoachFont font, float px)
        {
            float wsum = 0;
            int start = 0;
            for (int i = 0; i <= text.Length; i++)
            {
                if (i < text.Length && text[i] != Arrows) continue;
                if (i > start) wsum += eng.Measure(text.Substring(start, i - start), font, px);
                if (i < text.Length) wsum += px;   // the arrows glyph is one em wide
                start = i + 1;
            }
            return wsum;
        }

        /// <summary>Width of a line in web pixels.</summary>
        public float TextWidth(string text, CoachFont font, float size) =>
            string.IsNullOrEmpty(text) ? 0f : PiecesWidth(CoachTextures.Engine, text, font, size * k) / k;

        private void ArrowsGlyph(float x, float yMid, float px)
        {
            // two thin arrows, the upper one pointing right, the lower one left (device pixels -> web for the shapes)
            float t = MathF.Max(0.085f * px, 0.9f), head = 0.2f * px, x0 = x + 0.1f * px, x1 = x + 0.9f * px;
            float yu = yMid - 0.17f * px, yl = yMid + 0.17f * px, s = 1f / k;
            MRect(x0 * s, (yu - t / 2) * s, (x1 - head * 0.6f - x0) * s, t * s);
            MPoly(x1 * s, yu * s, (x1 - head) * s, (yu - head * 0.62f) * s, (x1 - head) * s, (yu + head * 0.62f) * s);
            MRect((x0 + head * 0.6f) * s, (yl - t / 2) * s, (x1 - x0 - head * 0.6f) * s, t * s);
            MPoly(x0 * s, yl * s, (x0 + head) * s, (yl - head * 0.62f) * s, (x0 + head) * s, (yl + head * 0.62f) * s);
        }

        private void TextToMask(ICoachTextEngine eng, string text, CoachFont font, float px, float xLeft, float yMid)
        {
            float pen = xLeft;
            int start = 0;
            for (int i = 0; i <= text.Length; i++)
            {
                if (i < text.Length && text[i] != Arrows) continue;
                if (i > start)
                {
                    string piece = text.Substring(start, i - start);
                    eng.Draw(this, piece, font, px, pen, yMid);
                    pen += eng.Measure(piece, font, px);
                }
                if (i < text.Length) { ArrowsGlyph(pen, yMid, px); pen += px; }
                start = i + 1;
            }
        }

        /// <summary>fillText (bold), textBaseline 'middle'. align: -1 left, 0 centre, 1 right. Web pixels.
        /// maxWidth > 0 shrinks the font until the line fits (the phone's font is not the browser's).
        /// strokeWidth > 0 also draws strokeText first, in <paramref name="stroke"/>.</summary>
        public void Text(string text, CoachFont font, float size, float x, float y, int align, Color32 fill,
            float maxWidth = 0f, float strokeWidth = 0f, Color32 stroke = default)
        {
            if (string.IsNullOrEmpty(text)) return;
            for (int attempt = 0; attempt < 2; attempt++)
            {
                var eng = CoachTextures.Engine;
                try
                {
                    float px = size * k;
                    float width = PiecesWidth(eng, text, font, px);
                    while (maxWidth > 0f && width > maxWidth * k && px > 5f) { px -= 0.5f; width = PiecesWidth(eng, text, font, px); }
                    float left = align < 0 ? x * k : align > 0 ? x * k - width : x * k - width / 2f;
                    if (strokeWidth > 0f)
                    {
                        TextToMask(eng, text, font, px, left, y * k);
                        Dilate(strokeWidth * k / 2f);
                        Flush(stroke);
                    }
                    TextToMask(eng, text, font, px, left, y * k);
                    Flush(fill);
                    return;
                }
                catch (Exception e)
                {
                    ClearMask();
                    if (eng is CoachTextures.PixelText) return;
                    Debug.LogWarning("[CoachTextures] text engine failed (" + e.Message + "); using the built-in pixel font");
                    CoachTextures.Engine = new CoachTextures.PixelText();
                }
            }
        }
    }

    public static class CoachTextures
    {
        /// <summary>Texture pixels per web canvas pixel (web canvas: 4096 x 512).</summary>
        public const float Scale = 0.5f;
        public const int WebW = 4096, WebH = 512;

        // web LHB_SIDE / ICF_SIDE: the side panel in the vehicle frame, metres above the rail top
        public const float LhbLength = 23.54f, LhbBottom = 1.05f, LhbTop = 3.65f;
        public const float IcfLength = 21.337f, IcfBottom = 1.1f, IcfTop = 3.62f;

        /// <summary>Glow mask strengths: the web's mask colours are one warm tint, full or dimmed
        /// (LHB #fff0cf / frosted #6b6352 = 0.42; ICF #ffe2a8 / shutters #3b3326 = 0.23).</summary>
        public static readonly Color LhbGlowTint = new Color(1f, 0xf0 / 255f, 0xcf / 255f, 1f);
        public static readonly Color IcfGlowTint = new Color(1f, 0xe2 / 255f, 0xa8 / 255f, 1f);
        private const float LhbFrosted = 0.42f, IcfShutter = 0.23f;

        // ------------------------------------------------------------------ text engine choice

        private static ICoachTextEngine engine;

        public static ICoachTextEngine Engine
        {
            get
            {
                if (engine != null) return engine;
#if UNITY_ANDROID && !UNITY_EDITOR
                try { engine = new AndroidText(); return engine; }
                catch (Exception e) { Debug.LogWarning("[CoachTextures] Android text engine unavailable, using Unity fonts: " + e.Message); }
#endif
                try { engine = new UnityFontText(); }
                catch (Exception) { engine = new PixelText(); }
                return engine;
            }
            set { engine = value; }
        }

        /// <summary>mulberry32, the web seededRandom (world/geometry.js).</summary>
        public sealed class SeededRandom
        {
            private uint a;
            public SeededRandom(uint seed) { a = seed; }
            public double Next()
            {
                unchecked
                {
                    a += 0x6d2b79f5u;
                    uint t = a;
                    t = (t ^ (t >> 15)) * (t | 1u);
                    t ^= t + (t ^ (t >> 7)) * (t | 61u);
                    return (t ^ (t >> 14)) / 4294967296.0;
                }
            }
        }

        // ------------------------------------------------------------------ LHB (makeLhbSideTexture)

        private static readonly GradStop[] LhbShade =
        {
            new GradStop(0f, 0xffffff, 0.10f), new GradStop(0.45f, 0xffffff, 0f), new GradStop(0.8f, 0x000000, 0.04f), new GradStop(1f, 0x281e14, 0.22f),
        };
        private static readonly GradStop[] GlassGrad =
        {
            new GradStop(0f, 0x46606f), new GradStop(0.5f, 0x22323c), new GradStop(1f, 0x151e25),
        };

        /// <summary>Web makeLhbSideTexture. Returns the side canvas; its pixels' alpha is the glow mask.</summary>
        public static CoachCanvas PaintLhb(int primary, int secondary, string label, string[] route, string routeHi,
            string hindi = "वातानुकूलित 3-टियर", float scale = Scale)
        {
            var g = new CoachCanvas(WebW, WebH, scale);
            var glow = new CoachCanvas(WebW, WebH, scale);
            glow.Clear(CoachCanvas.Hex(0));
            const float L = LhbLength;
            float sx = WebW / L, sy = WebH / (LhbTop - LhbBottom);
            float X(float mm) => mm * sx;
            float Y(float mm) => (LhbTop - mm) * sy;
            void Rect(float x0, float y0, float x1, float y1, Color32 c) => g.FillRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), c);

            // livery
            g.Clear(CoachCanvas.Hex(primary));
            Rect(0, 1.05f, L, 1.79f, CoachCanvas.Hex(secondary));
            // soft shading: lighter near the top (sun), grime towards the bottom
            g.OverlayVertical(LhbShade);
            // panel seams along the body
            Rect(0, 1.785f, L, 1.80f, CoachCanvas.Hex(0, 0.12f));
            Rect(0, 3.6f, L, 3.615f, CoachCanvas.Hex(0, 0.12f));
            Rect(0, 3.62f, L, 3.65f, CoachCanvas.Hex(0xffffff, 0.18f));

            void Window(float x0, float x1, float y0, float y1, float r, bool frosted = false)
            {
                float px = X(x0), py = Y(y1), pw = X(x1) - X(x0), ph = Y(y0) - Y(y1);
                g.FillRoundRect(X(x0 - 0.05f), Y(y1 + 0.05f), X(x1 + 0.05f) - X(x0 - 0.05f), Y(y0 - 0.05f) - Y(y1 + 0.05f), (r + 0.04f) * sx, CoachCanvas.Hex(0x0d0f11)); // black rubber frame
                g.FillRoundRect(X(x0 - 0.012f), Y(y1 + 0.012f), X(x1 + 0.012f) - X(x0 - 0.012f), Y(y0 - 0.012f) - Y(y1 + 0.012f), (r + 0.01f) * sx, CoachCanvas.Hex(0x9aa1a6)); // thin grey seal
                // lights-on mask: LED-lit saloon behind the glass, dimmer frosted toilets
                byte lv = (byte)MathF.Round((frosted ? LhbFrosted : 1f) * 255f);
                glow.FillRoundRect(px, py, pw, ph, r * sx, new Color32(lv, lv, lv, 255));
                if (frosted) { g.FillRoundRect(px, py, pw, ph, r * sx, CoachCanvas.Hex(0xd7dcdf)); return; }
                g.MRoundRect(px, py, pw, ph, r * sx);
                g.FlushLinear(X(x0), Y(y1), X(x1), Y(y0), GlassGrad);
                // curtains / berth hint and a sky reflection streak (clipped to the pane)
                g.MRect(X(x0), Y(y1), pw, Y(y1 - 0.18f) - Y(y1));
                g.ClipRoundRect(px, py, pw, ph, r * sx);
                g.Flush(CoachCanvas.Rgba(120, 150, 170, 0.25f));
                g.MPoly(X(x0 + 0.15f), Y(y1), X(x0 + 0.5f), Y(y1), X(x0 + 0.2f), Y(y0), X(x0 - 0.15f), Y(y0));
                g.ClipRoundRect(px, py, pw, ph, r * sx);
                g.Flush(CoachCanvas.Hex(0xffffff, 0.13f));
            }

            // eight passenger windows, one per bay, between the toilets at each end
            const float pitch = 2.16f;
            float first = L / 2 - pitch * 3.5f;
            for (int i = 0; i < 8; i++)
            {
                float cx = first + pitch * i;
                Window(cx - 0.68f, cx + 0.68f, 2.08f, 2.94f, 0.13f);
            }
            // doors near both ends (hinged doors with a small window), toilet windows inboard
            for (int end = 0; end < 2; end++)
            {
                float d0 = end == 0 ? 0.85f : L - 1.75f;
                g.StrokeRect(X(d0), Y(3.35f), X(d0 + 0.9f) - X(d0), Y(1.08f) - Y(3.35f), 3f, CoachCanvas.Hex(0, 0.55f));
                Window(d0 + 0.25f, d0 + 0.65f, 2.45f, 3.05f, 0.05f);
                Rect(d0 + 0.78f, 1.6f, d0 + 0.81f, 2.3f, CoachCanvas.Hex(0xd9d9d9)); // handle
                float t0 = end == 0 ? 2.05f : L - 2.65f;
                Window(t0, t0 + 0.6f, 2.5f, 2.95f, 0.06f, true);
            }
            // yellow destination boards above the windows
            bool indic = Engine.Indic;
            string english = route[0] + "  ⇄  " + route[1];
            float boardW = X(2.56f) - 16f;
            for (int i = 0; i < 3; i++)
            {
                float cx = L / 2 + (i - 1) * 6.3f;
                Rect(cx - 1.32f, 3.17f, cx + 1.32f, 3.43f, CoachCanvas.Hex(0x2b2b2b));
                Rect(cx - 1.28f, 3.2f, cx + 1.28f, 3.4f, CoachCanvas.Hex(0xf3c623));
                float size = MathF.Round(0.13f * sy);
                if (route[0].Length + route[1].Length > 22) size = MathF.Round(0.105f * sy);
                if (i == 0 && indic && !string.IsNullOrEmpty(routeHi))
                    g.Text(routeHi, CoachFont.Devanagari, MathF.Round(0.14f * sy), X(cx), Y(3.3f), 0, CoachCanvas.Hex(0x121212), boardW);
                else
                    g.Text(english, CoachFont.Sans, size, X(cx), Y(3.3f), 0, CoachCanvas.Hex(0x121212), boardW);
            }
            // class lettering (Hindi at one end, English at the other) and coach plate
            var ink = CoachCanvas.Rgba(30, 40, 90, 0.9f);
            if (indic) g.Text(hindi, CoachFont.Devanagari, MathF.Round(0.2f * sy), X(2.0f), Y(3.3f), -1, ink);
            g.Text(label, CoachFont.Sans, MathF.Round(0.17f * sy), X(L - 2.0f), Y(3.3f), 1, ink);
            Rect(L / 2 - 0.08f, 2.75f, L / 2 + 0.08f, 3.02f, CoachCanvas.Hex(0xf2f2f2)); // coach number plate between the middle windows
            g.Text("B", CoachFont.Sans, MathF.Round(0.14f * sy), X(L / 2), Y(2.885f), 0, CoachCanvas.Hex(0xb3141a));

            PackGlow(g, glow);
            return g;
        }

        // ------------------------------------------------------------------ ICF (makeIcfSideTexture)

        private static readonly GradStop[] IcfShade =
        {
            new GradStop(0f, 0xffffff, 0.10f), new GradStop(0.5f, 0xffffff, 0f), new GradStop(0.85f, 0x281e14, 0.10f), new GradStop(1f, 0x281e14, 0.35f),
        };

        /// <summary>Web makeIcfSideTexture; slr = kind 'slr' (luggage-cum-guard's van).</summary>
        public static CoachCanvas PaintIcf(int primary, int band, string codes, bool slr, float scale = Scale)
        {
            var g = new CoachCanvas(WebW, WebH, scale);
            var glow = new CoachCanvas(WebW, WebH, scale);
            glow.Clear(CoachCanvas.Hex(0));
            const float L = IcfLength;
            float sx = WebW / L, sy = WebH / (IcfTop - IcfBottom);
            float X(float mm) => mm * sx;
            float Y(float mm) => (IcfTop - mm) * sy;
            void Rect(float x0, float y0, float x1, float y1, Color32 c) => g.FillRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), c);
            void RRect(float x0, float y0, float x1, float y1, float r, Color32 c) => g.FillRoundRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), r * sx, c);

            g.Clear(CoachCanvas.Hex(primary));
            Rect(0, 2.05f, L, 2.75f, CoachCanvas.Hex(band));
            // weathering: vertical rain streaks, dirt at the bottom, sun-faded top
            var rand = new SeededRandom(31);
            for (int i = 0; i < 260; i++)
            {
                int tone = rand.Next() < 0.5 ? 0xffffff : 0x14141e;
                float a = (float)(0.02 + rand.Next() * 0.05);
                float x = (float)(rand.Next() * L);
                float y0 = (float)(1.1 + rand.Next() * 1.2);
                float x1 = (float)(x + 0.02 + rand.Next() * 0.06);
                float y1 = (float)(2.0 + rand.Next() * 1.6);
                Rect(x, y0, x1, y1, CoachCanvas.Hex(tone, a));
            }
            g.OverlayVertical(IcfShade);
            // panel seams
            for (float x = 1.4f; x < L - 1; x += 2.6f) Rect(x, 1.1f, x + 0.012f, 3.62f, CoachCanvas.Hex(0, 0.18f));

            void Louvre(float x0, float x1, float y0, float y1, bool open)
            {
                // lights-on mask: warm tube light through open windows, slivers through shutters
                byte lv = (byte)MathF.Round((open ? 1f : IcfShutter) * 255f);
                glow.FillRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), new Color32(lv, lv, lv, 255));
                RRect(x0 - 0.03f, y0 - 0.03f, x1 + 0.03f, y1 + 0.03f, 0.09f, CoachCanvas.Hex(0x26292c));
                if (open)
                {
                    RRect(x0, y0, x1, y1, 0.07f, CoachCanvas.Hex(0x121619));
                    Rect(x0, y1 - 0.12f, x1, y1, CoachCanvas.Rgba(80, 110, 130, 0.35f));
                    for (int q = 1; q <= 4; q++) // window bars
                    {
                        float y = y0 + (y1 - y0) * q / 5f;
                        Rect(x0 + 0.01f, y - 0.008f, x1 - 0.01f, y + 0.008f, CoachCanvas.Hex(0xb8bcbf));
                    }
                    return;
                }
                RRect(x0, y0, x1, y1, 0.07f, CoachCanvas.Hex(0xc4c9cc)); // aluminium louvre shutter
                const int n = 7;
                for (int q = 1; q < n; q++)
                {
                    float y = y0 + (y1 - y0) * q / n;
                    Rect(x0 + 0.04f, y - 0.012f, x1 - 0.04f, y + 0.004f, CoachCanvas.Rgba(60, 66, 72, 0.75f));
                }
                Rect((x0 + x1) / 2 - 0.006f, y0 + 0.02f, (x0 + x1) / 2 + 0.006f, y1 - 0.02f, CoachCanvas.Rgba(60, 66, 72, 0.6f));
            }

            // passenger windows between the doors (some shutters raised)
            const float pitch = 0.9f;
            const int count = 19;
            float first = L / 2 - pitch * (count - 1) / 2f;
            if (slr)
            {
                // guard's compartment at one end, a small passenger section at the other
                for (int i = 0; i < 4; i++) Louvre(1.7f + i * 0.9f - 0.31f, 1.7f + i * 0.9f + 0.31f, 2.13f, 2.67f, rand.Next() < 0.4);
                Louvre(L - 3.0f - 0.26f, L - 3.0f + 0.26f, 2.2f, 2.62f, false);
                Louvre(L - 2.1f - 0.26f, L - 2.1f + 0.26f, 2.2f, 2.62f, false);
                // two wide sliding luggage doors with a small barred window each
                foreach (float dx in new[] { 8.2f, 12.6f })
                {
                    Rect(dx - 1.0f, 1.15f, dx + 1.0f, 3.2f, CoachCanvas.Hex(0, 0.22f));
                    Rect(dx - 0.97f, 1.18f, dx + 0.97f, 3.17f, CoachCanvas.Hex(primary));
                    Rect(dx - 0.005f, 1.18f, dx + 0.005f, 3.17f, CoachCanvas.Hex(0, 0.45f));
                    foreach (float q in new[] { -0.5f, 0.5f })
                    {
                        Rect(dx + q - 0.22f, 2.45f, dx + q + 0.22f, 2.75f, CoachCanvas.Hex(0x26292c));
                        for (int b = 0; b < 4; b++) Rect(dx + q - 0.2f + b * 0.13f, 2.47f, dx + q - 0.18f + b * 0.13f, 2.73f, CoachCanvas.Hex(0x9ea4a8));
                    }
                    Rect(dx - 1.05f, 3.2f, dx + 1.05f, 3.24f, CoachCanvas.Hex(0x7e8386)); // door rails
                    Rect(dx - 1.05f, 1.13f, dx + 1.05f, 1.17f, CoachCanvas.Hex(0x7e8386));
                }
            }
            else
            {
                for (int i = 0; i < count; i++)
                {
                    float cx = first + pitch * i;
                    Louvre(cx - 0.31f, cx + 0.31f, 2.13f, 2.67f, rand.Next() < 0.3);
                }
            }
            // doors with yellow grab rails, toilet windows, yellow end stripes
            for (int end = 0; end < 2; end++)
            {
                float d0 = end == 0 ? 0.45f : L - 1.2f;
                g.StrokeRect(X(d0), Y(3.3f), X(d0 + 0.75f) - X(d0), Y(1.12f) - Y(3.3f), 4f, CoachCanvas.Hex(0, 0.6f));
                Louvre(d0 + 0.18f, d0 + 0.57f, 2.25f, 2.72f, false);
                Rect(d0 - 0.09f, 1.35f, d0 - 0.05f, 3.05f, CoachCanvas.Hex(0xe8b400));
                Rect(d0 + 0.8f, 1.35f, d0 + 0.84f, 3.05f, CoachCanvas.Hex(0xe8b400));
                float ex = end == 0 ? 0 : L - 0.07f;
                Rect(ex, 1.1f, ex + 0.07f, 3.62f, CoachCanvas.Hex(0xe8b400));
            }
            // lettering: class name in Hindi and English, emergency window, number boards
            var ink = CoachCanvas.Rgba(225, 240, 245, 0.92f);
            if (slr)
            {
                g.Text("GUARD", CoachFont.Sans, MathF.Round(0.22f * sy), X(1.55f), Y(3.03f), -1, ink);
                g.Text("SLR", CoachFont.Sans, MathF.Round(0.22f * sy), X(L - 1.5f), Y(3.2f), 1, ink);
            }
            else
            {
                if (Engine.Indic) g.Text("शयनयान", CoachFont.Devanagari, MathF.Round(0.2f * sy), X(1.55f), Y(3.38f), -1, ink);
                g.Text("SLEEPER", CoachFont.Sans, MathF.Round(0.22f * sy), X(1.55f), Y(3.03f), -1, ink);
                g.Text("SL", CoachFont.Sans, MathF.Round(0.22f * sy), X(L - 1.5f), Y(3.2f), 1, ink);
                g.Text("EMERGENCY WINDOW", CoachFont.Sans, MathF.Round(0.07f * sy), X(first + pitch * 5), Y(1.95f), 0, CoachCanvas.Hex(0xd21e1e));
            }
            foreach (float cx in new[] { L / 2 - 2.6f, L / 2 + 2.6f })
            {
                Rect(cx - 0.62f, 3.2f, cx + 0.62f, 3.42f, CoachCanvas.Hex(0x2a2a2a));
                Rect(cx - 0.59f, 3.22f, cx + 0.59f, 3.4f, CoachCanvas.Hex(0xf3c623));
                // the web leaves textAlign as set above (centre on a sleeper, right on an SLR): centred here on both
                g.Text(codes, CoachFont.Sans, MathF.Round(0.11f * sy), X(cx), Y(3.31f), 0, CoachCanvas.Hex(0x111111), X(1.18f) - 10f);
            }

            PackGlow(g, glow);
            return g;
        }

        private static void PackGlow(CoachCanvas g, CoachCanvas glow)
        {
            for (int i = 0; i < g.px.Length; i++) g.px[i].a = glow.px[i].r;
        }

        /// <summary>Upload a canvas (row 0 = top) as a mipmapped texture; alpha kept (the glow mask).</summary>
        public static Texture2D ToTexture(CoachCanvas c, string name, bool keepAlpha = true)
        {
            var flipped = new Color32[c.px.Length];
            for (int y = 0; y < c.h; y++) Array.Copy(c.px, y * c.w, flipped, (c.h - 1 - y) * c.w, c.w);
            if (!keepAlpha) for (int i = 0; i < flipped.Length; i++) flipped[i].a = 255;
            var tex = new Texture2D(c.w, c.h, TextureFormat.RGBA32, true)
            {
                name = name,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Trilinear,
                anisoLevel = 4,
            };
            tex.SetPixels32(flipped);
            tex.Apply(true, true);
            return tex;
        }

        // ------------------------------------------------------------------ text engines

#if UNITY_ANDROID && !UNITY_EDITOR
        /// <summary>android.graphics text: the OS shapes every script with the phone's fonts.</summary>
        private sealed class AndroidText : ICoachTextEngine
        {
            private readonly AndroidJavaObject paint, sans, serif;
            private AndroidJavaObject bitmap, canvas, buffer;
            private int bw, bh;
            private CoachFont current = CoachFont.Sans;

            public bool Indic => true;

            public AndroidText()
            {
                paint = new AndroidJavaObject("android.graphics.Paint", 1); // Paint.ANTI_ALIAS_FLAG
                using (var tfClass = new AndroidJavaClass("android.graphics.Typeface"))
                {
                    sans = tfClass.CallStatic<AndroidJavaObject>("create", "sans-serif", 1); // Typeface.BOLD
                    serif = tfClass.CallStatic<AndroidJavaObject>("create", "serif", 1);
                }
                using (var prev = paint.Call<AndroidJavaObject>("setTypeface", sans)) { }
                paint.Call("setColor", -1); // opaque white; the colour is applied when compositing
                paint.Call("setTextSize", 32f);
                if (paint.Call<float>("measureText", "A") <= 0f) throw new Exception("measureText returned 0");
            }

            private void Use(CoachFont font, float px)
            {
                if (font == CoachFont.Devanagari) font = CoachFont.Sans; // the system falls back to Noto Sans Devanagari
                if (font != current)
                {
                    using (var prev = paint.Call<AndroidJavaObject>("setTypeface", font == CoachFont.Serif ? serif : sans)) { }
                    current = font;
                }
                paint.Call("setTextSize", px);
            }

            public float Measure(string text, CoachFont font, float px)
            {
                Use(font, px);
                return paint.Call<float>("measureText", text);
            }

            private void Ensure(int w, int h)
            {
                if (bitmap != null && w <= bw && h <= bh) return;
                buffer?.Dispose(); canvas?.Dispose();
                if (bitmap != null) { bitmap.Call("recycle"); bitmap.Dispose(); }
                bw = Mathf.Max(w, bw); bh = Mathf.Max(h, bh);
                using (var cfgClass = new AndroidJavaClass("android.graphics.Bitmap$Config"))
                using (var cfg = cfgClass.GetStatic<AndroidJavaObject>("ARGB_8888"))
                using (var bmpClass = new AndroidJavaClass("android.graphics.Bitmap"))
                    bitmap = bmpClass.CallStatic<AndroidJavaObject>("createBitmap", bw, bh, cfg);
                canvas = new AndroidJavaObject("android.graphics.Canvas", bitmap);
                using (var bbClass = new AndroidJavaClass("java.nio.ByteBuffer"))
                    buffer = bbClass.CallStatic<AndroidJavaObject>("allocate", bw * bh * 4);
            }

            public void Draw(CoachCanvas c, string text, CoachFont font, float px, float xLeft, float yMid)
            {
                Use(font, px);
                float width = paint.Call<float>("measureText", text);
                float ascent = paint.Call<float>("ascent"), descent = paint.Call<float>("descent"); // ascent < 0
                int pad = Mathf.CeilToInt(px * 0.6f);
                int w = Mathf.CeilToInt(width) + pad * 2, h = Mathf.CeilToInt(px * 2.2f);
                Ensure(w, h);
                bitmap.Call("eraseColor", 0);
                float baseline = h / 2f - (ascent + descent) / 2f; // the em box's middle at h / 2
                float fracX = xLeft - Mathf.Floor(xLeft);
                canvas.Call("drawText", text, pad + fracX, baseline, paint);
                using (var rewound = buffer.Call<AndroidJavaObject>("rewind")) { }
                bitmap.Call("copyPixelsToBuffer", buffer);
                sbyte[] data = buffer.Call<sbyte[]>("array"); // RGBA, row 0 = top, stride bw * 4
                int ox = Mathf.FloorToInt(xLeft) - pad, oy = Mathf.RoundToInt(yMid - h / 2f);
                for (int y = 0; y < h; y++)
                {
                    int row = y * bw * 4;
                    for (int x = 0; x < w; x++)
                    {
                        int a = (byte)data[row + x * 4 + 3];
                        if (a != 0) c.Put(ox + x, oy + y, a / 255f);
                    }
                }
            }
        }
#endif

        /// <summary>Unity dynamic OS fonts: one glyph per character (no complex-script shaping).</summary>
        private sealed class UnityFontText : ICoachTextEngine
        {
            private readonly Dictionary<CoachFont, Font> fonts = new Dictionary<CoachFont, Font>();
            private Font cachedFont;
            private Color32[] cachedPixels;
            private int cachedW, cachedH;
            private bool dirty = true;

            public bool Indic => true;

            public UnityFontText()
            {
                Font.textureRebuilt += OnRebuilt;
            }

            private void OnRebuilt(Font f) { dirty = true; }

            // web textures.js DEVANAGARI and the canvas font lists, plus Latin fall-backs
            private static string[] Names(CoachFont font)
            {
                switch (font)
                {
                    case CoachFont.Devanagari: return new[] { "Kohinoor Devanagari", "Devanagari Sangam MN", "Nirmala UI", "Mangal", "Noto Sans Devanagari", "Arial Unicode MS", "Helvetica", "Arial" };
                    case CoachFont.Serif: return new[] { "Georgia", "Times New Roman", "Noto Serif", "DejaVu Serif", "Helvetica", "Arial" };
                    default: return new[] { "Helvetica", "Arial", "Roboto", "Noto Sans", "DejaVu Sans" };
                }
            }

            private Font FontFor(CoachFont font)
            {
                if (fonts.TryGetValue(font, out var f)) return f;
                f = Font.CreateDynamicFontFromOSFont(Names(font), 32);
                if (f == null) throw new Exception("no OS font for " + font);
                fonts[font] = f;
                return f;
            }

            // Vowel signs written BEFORE their consonant: moved one place left (crude: ignores conjunct clusters).
            private static string Reorder(string text)
            {
                char[] a = null;
                for (int i = 1; i < text.Length; i++)
                {
                    if (text[i] != 'ि') continue;
                    if (a == null) a = text.ToCharArray();
                    char t = a[i - 1]; a[i - 1] = a[i]; a[i] = t;
                }
                return a == null ? text : new string(a);
            }

            public float Measure(string text, CoachFont font, float px)
            {
                var f = FontFor(font);
                int size = Mathf.Max(4, Mathf.RoundToInt(px));
                f.RequestCharactersInTexture(text, size, FontStyle.Bold);
                float wsum = 0;
                for (int i = 0; i < text.Length; i++)
                    if (f.GetCharacterInfo(text[i], out CharacterInfo ci, size, FontStyle.Bold)) wsum += ci.advance;
                    else wsum += size * 0.3f;
                return wsum;
            }

            private void ReadBack(Font f)
            {
                var tex = f.material != null ? f.material.mainTexture : null;
                if (tex == null) throw new Exception("font has no texture");
                var rt = RenderTexture.GetTemporary(tex.width, tex.height, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
                var prev = RenderTexture.active;
                Texture2D copy = null;
                try
                {
                    Graphics.Blit(tex, rt);
                    RenderTexture.active = rt;
                    copy = new Texture2D(tex.width, tex.height, TextureFormat.RGBA32, false, true);
                    copy.ReadPixels(new Rect(0, 0, tex.width, tex.height), 0, 0, false);
                    cachedPixels = copy.GetPixels32();
                    cachedW = tex.width; cachedH = tex.height;
                    cachedFont = f;
                    dirty = false;
                }
                finally
                {
                    RenderTexture.active = prev;
                    RenderTexture.ReleaseTemporary(rt);
                    if (copy != null) UnityEngine.Object.Destroy(copy);
                }
                bool any = false;
                for (int i = 0; i < cachedPixels.Length && !any; i += 7) any = cachedPixels[i].a != 0;
                if (!any) throw new Exception("font texture could not be read");
            }

            public void Draw(CoachCanvas c, string text, CoachFont font, float px, float xLeft, float yMid)
            {
                var f = FontFor(font);
                int size = Mathf.Max(4, Mathf.RoundToInt(px));
                text = Reorder(text);
                f.RequestCharactersInTexture(text, size, FontStyle.Bold);
                if (dirty || cachedFont != f) ReadBack(f);
                float pen = xLeft;
                float baseline = yMid + size * 0.35f; // canvas "middle" = middle of the em box; baseline ≈ 0.35 em below
                for (int i = 0; i < text.Length; i++)
                {
                    if (!f.GetCharacterInfo(text[i], out CharacterInfo ci, size, FontStyle.Bold)) { pen += size * 0.3f; continue; }
                    int gx0 = Mathf.RoundToInt(pen) + ci.minX, gw = ci.maxX - ci.minX, gh = ci.maxY - ci.minY;
                    int gyTop = Mathf.RoundToInt(baseline) - ci.maxY;
                    for (int y = 0; y < gh; y++)
                    {
                        float fy = 1f - (y + 0.5f) / gh; // 1 = glyph top
                        for (int x = 0; x < gw; x++)
                        {
                            float fx = (x + 0.5f) / gw;
                            Vector2 uv = Vector2.Lerp(Vector2.Lerp(ci.uvBottomLeft, ci.uvBottomRight, fx), Vector2.Lerp(ci.uvTopLeft, ci.uvTopRight, fx), fy);
                            int sx = Mathf.Clamp((int)(uv.x * cachedW), 0, cachedW - 1), sy = Mathf.Clamp((int)(uv.y * cachedH), 0, cachedH - 1);
                            byte a = cachedPixels[sy * cachedW + sx].a;
                            if (a != 0) c.Put(gx0 + x, gyTop + y, a / 255f);
                        }
                    }
                    pen += ci.advance;
                }
            }
        }

        /// <summary>Last resort: built-in 5x7 pixel font (A-Z, 0-9 and a few marks), drawn bold-ish with
        /// smooth cell edges. Other characters (all Indic text) are skipped.</summary>
        public sealed class PixelText : ICoachTextEngine
        {
            private static readonly string[] Defs =
            {
                "A .###. #...# #...# ##### #...# #...# #...#", "B ####. #...# #...# ####. #...# #...# ####.",
                "C .###. #...# #.... #.... #.... #...# .###.", "D ####. #...# #...# #...# #...# #...# ####.",
                "E ##### #.... #.... ####. #.... #.... #####", "F ##### #.... #.... ####. #.... #.... #....",
                "G .###. #...# #.... #.### #...# #...# .###.", "H #...# #...# #...# ##### #...# #...# #...#",
                "I .###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.", "J ..### ...#. ...#. ...#. ...#. #..#. .##..",
                "K #...# #..#. #.#.. ##... #.#.. #..#. #...#", "L #.... #.... #.... #.... #.... #.... #####",
                "M #...# ##.## #.#.# #.#.# #...# #...# #...#", "N #...# ##..# #.#.# #..## #...# #...# #...#",
                "O .###. #...# #...# #...# #...# #...# .###.", "P ####. #...# #...# ####. #.... #.... #....",
                "Q .###. #...# #...# #...# #.#.# #..#. .##.#", "R ####. #...# #...# ####. #.#.. #..#. #...#",
                "S .#### #.... #.... .###. ....# ....# ####.", "T ##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..",
                "U #...# #...# #...# #...# #...# #...# .###.", "V #...# #...# #...# #...# #...# .#.#. ..#..",
                "W #...# #...# #...# #.#.# #.#.# ##.## #...#", "X #...# #...# .#.#. ..#.. .#.#. #...# #...#",
                "Y #...# #...# .#.#. ..#.. ..#.. ..#.. ..#..", "Z ##### ....# ...#. ..#.. .#... #.... #####",
                "0 .###. #...# #..## #.#.# ##..# #...# .###.", "1 ..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.",
                "2 .###. #...# ....# ...#. ..#.. .#... #####", "3 ##### ...#. ..#.. ...#. ....# #...# .###.",
                "4 ...#. ..##. .#.#. #..#. ##### ...#. ...#.", "5 ##### #.... ####. ....# ....# #...# .###.",
                "6 ..##. .#... #.... ####. #...# #...# .###.", "7 ##### ....# ...#. ..#.. .#... .#... .#...",
                "8 .###. #...# #...# .###. #...# #...# .###.", "9 .###. #...# #...# .#### ....# ...#. .##..",
                "- ..... ..... ..... ##### ..... ..... .....", ". ..... ..... ..... ..... ..... .##.. .##..",
                "| ..#.. ..#.. ..#.. ..#.. ..#.. ..#.. ..#..", "& .##.. #..#. .##.. .#.#. #..## #..#. .##.#",
            };
            private static Dictionary<char, string[]> glyphs;

            public bool Indic => false;

            private static string Clean(string text)
            {
                if (glyphs == null)
                {
                    var gl = new Dictionary<char, string[]>();
                    foreach (var d in Defs) { var t = d.Split(' '); var rows = new string[7]; Array.Copy(t, 1, rows, 0, 7); gl[t[0][0]] = rows; }
                    glyphs = gl;
                }
                var sb = new System.Text.StringBuilder();
                foreach (char ch in text.ToUpperInvariant())
                    if (ch == ' ' || glyphs.ContainsKey(ch)) sb.Append(ch);
                return sb.ToString();
            }

            private static float Advance(char ch, float cell) => ch == ' ' ? 3f * cell : 6f * cell;

            public float Measure(string text, CoachFont font, float px)
            {
                float cell = px / 9.5f, wsum = 0;
                foreach (char ch in Clean(text)) wsum += Advance(ch, cell);
                return wsum;
            }

            public void Draw(CoachCanvas c, string text, CoachFont font, float px, float xLeft, float yMid)
            {
                text = Clean(text);
                float cell = px / 9.5f, s = 1f / c.k, pen = xLeft, y0 = yMid - 3.5f * cell;
                foreach (char ch in text)
                {
                    if (glyphs.TryGetValue(ch, out var rows))
                        for (int r = 0; r < 7; r++)
                            for (int q = 0; q < 5; q++)
                                if (rows[r][q] == '#')
                                    c.MRect((pen + q * cell) * s, (y0 + r * cell) * s, cell * 1.12f * s, cell * s);
                    pen += Advance(ch, cell);
                }
            }
        }
    }
}
