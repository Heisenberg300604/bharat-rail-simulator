// StationSigns — the station's sign atlas and the small procedural station textures, drawn at load.
// Port of the web canvas drawing:
//   web/src/game/world/stationSigns.js buildSignAtlas   one texture per station holding the yellow name board
//       (regional script / Hindi / English, MSL strip), the round tricolour tertiary board, the clock face, the
//       platform number boards, Way Out / Waiting Hall / Booking Office, the food-stall board and Igatpuri's
//       brake-test board. Layout (rects) comes from StationSignLayout, which is golden-tested against the web.
//   web/src/game/world/textures.js drawStationBoard, makePlateTexture ('STOP'), makeNoiseTexture (platform
//       surface), makeFacadeTexture (building walls).
//
// The web draws on a 2048 px wide canvas; here the atlas is drawn at half that (Scale = 0.5: 1024 px wide,
// about 2.5-3 MB per station with mipmaps) on a small CPU canvas. UVs are unchanged (they are fractions).
//
// TEXT. The web uses the browser's system fonts ("nothing downloaded"). Two back-ends here, no font files:
//   1. Android (the target): android.graphics.Paint/Canvas through JNI draws each line into a bitmap. This is
//      the OS text engine, so Devanagari, Bengali, Tamil, Telugu, Odia, Kannada and Gujarati are shaped
//      properly (conjuncts, matras) with the phone's own fonts (Noto on stock Android).
//   2. Everything else (Editor, macOS test build, iOS): Unity dynamic OS fonts (Font.CreateDynamicFontFromOSFont),
//      one glyph per character. Unity's legacy font path does NO complex-script shaping: Indic text shows the
//      right letters but conjuncts are not joined and vowel signs are only roughly placed (pre-base vowel signs
//      are moved before their consonant here, nothing more). English is exact. If that also fails (no GPU in
//      batch mode, no such font) the name is drawn in a built-in 5x7 pixel font, English only.
//
// Not ported: the facade's emissive twin (lit windows at night; makeFacadeGlowTexture) — night lighting is a
// later phase.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.World
{
    public static partial class StationSigns
    {
        /// <summary>Atlas pixels per web canvas pixel.</summary>
        public const float Scale = 0.5f;

        private static readonly Color32 Navy = Hex(0x0b2a5b);

        private static Color32 Hex(int rgb, byte a = 255) => new Color32((byte)((rgb >> 16) & 255), (byte)((rgb >> 8) & 255), (byte)(rgb & 255), a);

        // ------------------------------------------------------------------------------------------ canvas

        /// <summary>A tiny 2D canvas (web canvas coordinates: y down; all arguments in WEB pixels, scaled by `k`).</summary>
        private sealed class Canvas
        {
            public readonly int w, h;
            public readonly Color32[] px;
            public readonly float k;

            public Canvas(int webW, int webH, float k)
            {
                this.k = k;
                w = Mathf.Max(1, Mathf.RoundToInt(webW * k));
                h = Mathf.Max(1, Mathf.RoundToInt(webH * k));
                px = new Color32[w * h];
            }

            public void Blend(int x, int y, Color32 c, float a)
            {
                if (x < 0 || y < 0 || x >= w || y >= h || a <= 0f) return;
                a *= c.a / 255f;
                int i = y * w + x;
                if (a >= 0.999f) { px[i] = new Color32(c.r, c.g, c.b, 255); return; }
                Color32 d = px[i];
                px[i] = new Color32((byte)(d.r + (c.r - d.r) * a), (byte)(d.g + (c.g - d.g) * a), (byte)(d.b + (c.b - d.b) * a), (byte)Mathf.Max(d.a, a * 255f));
            }

            /// <summary>fillRect with fractional edges (area coverage), like the canvas' anti-aliasing.</summary>
            public void FillRect(float x, float y, float rw, float rh, Color32 c)
            {
                float x0 = x * k, y0 = y * k, x1 = (x + rw) * k, y1 = (y + rh) * k;
                int ix0 = Mathf.Max(0, Mathf.FloorToInt(x0)), ix1 = Mathf.Min(w - 1, Mathf.CeilToInt(x1) - 1);
                int iy0 = Mathf.Max(0, Mathf.FloorToInt(y0)), iy1 = Mathf.Min(h - 1, Mathf.CeilToInt(y1) - 1);
                for (int py = iy0; py <= iy1; py++)
                {
                    float cy = Mathf.Min(py + 1, y1) - Mathf.Max(py, y0);
                    if (cy <= 0f) continue;
                    for (int qx = ix0; qx <= ix1; qx++)
                    {
                        float cx = Mathf.Min(qx + 1, x1) - Mathf.Max(qx, x0);
                        if (cx > 0f) Blend(qx, py, c, cx * cy);
                    }
                }
            }

            /// <summary>strokeRect: a line of width lw centred on the rectangle's outline.</summary>
            public void StrokeRect(float x, float y, float rw, float rh, float lw, Color32 c)
            {
                float hl = lw / 2;
                FillRect(x - hl, y - hl, rw + lw, lw, c);
                FillRect(x - hl, y + rh - hl, rw + lw, lw, c);
                FillRect(x - hl, y + hl, lw, rh - lw, c);
                FillRect(x + rw - hl, y + hl, lw, rh - lw, c);
            }

            /// <summary>A straight stroke (butt caps) from (x0,y0) to (x1,y1), width lw.</summary>
            public void Line(float x0, float y0, float x1, float y1, float lw, Color32 c)
            {
                x0 *= k; y0 *= k; x1 *= k; y1 *= k; lw *= k;
                float dx = x1 - x0, dy = y1 - y0, len = Mathf.Sqrt(dx * dx + dy * dy);
                if (len < 1e-4f) return;
                dx /= len; dy /= len;
                float hl = lw / 2;
                int ix0 = Mathf.FloorToInt(Mathf.Min(x0, x1) - hl - 1), ix1 = Mathf.CeilToInt(Mathf.Max(x0, x1) + hl + 1);
                int iy0 = Mathf.FloorToInt(Mathf.Min(y0, y1) - hl - 1), iy1 = Mathf.CeilToInt(Mathf.Max(y0, y1) + hl + 1);
                for (int py = iy0; py <= iy1; py++)
                {
                    for (int qx = ix0; qx <= ix1; qx++)
                    {
                        float rx = qx + 0.5f - x0, ry = py + 0.5f - y0;
                        float along = rx * dx + ry * dy, across = Mathf.Abs(rx * dy - ry * dx);
                        float a = Mathf.Clamp01(hl + 0.5f - across) * Mathf.Clamp01(Mathf.Min(along + 0.5f, len - along + 0.5f));
                        if (a > 0f) Blend(qx, py, c, a);
                    }
                }
            }

            /// <summary>A filled disc whose colour is picked per pixel row (web y), then an optional ring stroke.</summary>
            public void Disc(float cx, float cy, float r, Func<float, Color32> colorAtWebY)
            {
                float X = cx * k, Y = cy * k, R = r * k;
                for (int py = Mathf.FloorToInt(Y - R - 1); py <= Mathf.CeilToInt(Y + R + 1); py++)
                {
                    Color32 c = colorAtWebY((py + 0.5f) / k);
                    for (int qx = Mathf.FloorToInt(X - R - 1); qx <= Mathf.CeilToInt(X + R + 1); qx++)
                    {
                        float d = Mathf.Sqrt((qx + 0.5f - X) * (qx + 0.5f - X) + (py + 0.5f - Y) * (py + 0.5f - Y));
                        float a = Mathf.Clamp01(R + 0.5f - d);
                        if (a > 0f) Blend(qx, py, c, a);
                    }
                }
            }

            public void Ring(float cx, float cy, float r, float lw, Color32 c)
            {
                float X = cx * k, Y = cy * k, R = r * k, hl = lw * k / 2;
                for (int py = Mathf.FloorToInt(Y - R - hl - 1); py <= Mathf.CeilToInt(Y + R + hl + 1); py++)
                {
                    for (int qx = Mathf.FloorToInt(X - R - hl - 1); qx <= Mathf.CeilToInt(X + R + hl + 1); qx++)
                    {
                        float d = Mathf.Sqrt((qx + 0.5f - X) * (qx + 0.5f - X) + (py + 0.5f - Y) * (py + 0.5f - Y));
                        float a = Mathf.Clamp01(hl + 0.5f - Mathf.Abs(d - R));
                        if (a > 0f) Blend(qx, py, c, a);
                    }
                }
            }

            /// <summary>Upload: canvas row 0 is the TOP (web CanvasTexture flipY), so rows are flipped for Unity.</summary>
            public Texture2D ToTexture(string name, bool repeat, bool opaque)
            {
                var flipped = new Color32[px.Length];
                for (int y = 0; y < h; y++) Array.Copy(px, y * w, flipped, (h - 1 - y) * w, w);
                if (opaque) for (int i = 0; i < flipped.Length; i++) flipped[i].a = 255;
                var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
                {
                    name = name,
                    wrapMode = repeat ? TextureWrapMode.Repeat : TextureWrapMode.Clamp,
                    filterMode = FilterMode.Trilinear,
                    anisoLevel = 4,
                };
                tex.SetPixels32(flipped);
                tex.Apply(true, true);
                return tex;
            }
        }

        // ------------------------------------------------------------------------------------------ text

        /// <summary>Draws one line of text; sizes and positions in canvas (already scaled) pixels.</summary>
        private interface ITextEngine
        {
            float Measure(string text, string script, float px);
            /// <summary>Centred at cx, vertical middle at cy (canvas textAlign center / textBaseline middle).</summary>
            void Draw(Canvas c, string text, string script, float px, float cx, float cy, Color32 col);
        }

        private static ITextEngine engine;

        private static ITextEngine Engine()
        {
            if (engine != null) return engine;
#if UNITY_ANDROID && !UNITY_EDITOR
            try { engine = new AndroidText(); return engine; }
            catch (Exception e) { Debug.LogWarning("[StationSigns] Android text engine unavailable, using Unity fonts: " + e.Message); }
#endif
            engine = new UnityFontText();
            return engine;
        }

        /// <summary>fillText with the web's shrink-to-fit loop. Web pixels in, scaled here.</summary>
        private static void FitText(Canvas c, string text, string script, float size, float cx, float cy, float maxW, Color32 col, float step = 2, float min = 12)
        {
            if (string.IsNullOrEmpty(text)) return;
            var eng = Engine();
            float px = size;
            try
            {
                while (eng.Measure(text, script, px * c.k) > maxW * c.k && px > min) px -= step;
                eng.Draw(c, text, script, px * c.k, cx * c.k, cy * c.k, col);
            }
            catch (Exception e)
            {
                if (!(eng is PixelText))
                {
                    Debug.LogWarning("[StationSigns] text engine failed (" + e.Message + "); using the built-in pixel font");
                    engine = new PixelText();
                    FitText(c, text, script, size, cx, cy, maxW, col, step, min);
                }
            }
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        /// <summary>android.graphics text: the OS shapes every script with the phone's fonts.</summary>
        private sealed class AndroidText : ITextEngine
        {
            private readonly AndroidJavaObject paint;
            private AndroidJavaObject bitmap, canvas, buffer;
            private int bw, bh;

            public AndroidText()
            {
                paint = new AndroidJavaObject("android.graphics.Paint", 1); // Paint.ANTI_ALIAS_FLAG
                using (var tfClass = new AndroidJavaClass("android.graphics.Typeface"))
                using (var tf = tfClass.CallStatic<AndroidJavaObject>("create", "sans-serif", 1)) // Typeface.BOLD
                using (var prev = paint.Call<AndroidJavaObject>("setTypeface", tf)) { }
                paint.Call("setColor", -1); // opaque white; the colour is applied when compositing
                paint.Call("setTextSize", 32f);
                if (paint.Call<float>("measureText", "A") <= 0f) throw new Exception("measureText returned 0");
            }

            public float Measure(string text, string script, float px)
            {
                paint.Call("setTextSize", px);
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

            public void Draw(Canvas c, string text, string script, float px, float cx, float cy, Color32 col)
            {
                paint.Call("setTextSize", px);
                float width = paint.Call<float>("measureText", text);
                float ascent = paint.Call<float>("ascent"), descent = paint.Call<float>("descent"); // ascent < 0
                int pad = Mathf.CeilToInt(px * 0.6f);
                int w = Mathf.CeilToInt(width) + pad * 2, h = Mathf.CeilToInt(px * 2.2f);
                Ensure(w, h);
                bitmap.Call("eraseColor", 0);
                float baseline = h / 2f - (ascent + descent) / 2f; // the em box's middle at h / 2
                canvas.Call("drawText", text, (float)pad, baseline, paint);
                using (var rewound = buffer.Call<AndroidJavaObject>("rewind")) { }
                bitmap.Call("copyPixelsToBuffer", buffer);
                sbyte[] data = buffer.Call<sbyte[]>("array"); // RGBA, row 0 = top, stride bw * 4
                int ox = Mathf.RoundToInt(cx - width / 2f) - pad, oy = Mathf.RoundToInt(cy - h / 2f);
                for (int y = 0; y < h; y++)
                {
                    int row = y * bw * 4;
                    for (int x = 0; x < w; x++)
                    {
                        int a = (byte)data[row + x * 4 + 3];
                        if (a != 0) c.Blend(ox + x, oy + y, col, a / 255f);
                    }
                }
            }
        }
#endif

        /// <summary>Unity dynamic OS fonts: one glyph per character (no complex-script shaping).</summary>
        private sealed class UnityFontText : ITextEngine
        {
            private readonly Dictionary<string, Font> fonts = new Dictionary<string, Font>();
            private Font cachedFont;
            private Color32[] cachedPixels;
            private int cachedW, cachedH;
            private bool dirty = true;

            public UnityFontText()
            {
                Font.textureRebuilt += OnRebuilt;
            }

            private void OnRebuilt(Font f) { dirty = true; }

            // web textures.js DEVANAGARI / REGIONAL_FONTS, plus Latin fall-backs
            private static string[] Names(string script)
            {
                switch (script)
                {
                    case "deva": return new[] { "Kohinoor Devanagari", "Devanagari Sangam MN", "Nirmala UI", "Mangal", "Noto Sans Devanagari", "Arial Unicode MS", "Helvetica", "Arial" };
                    case "beng": return new[] { "Kohinoor Bangla", "Bangla MN", "Bangla Sangam MN", "Nirmala UI", "Vrinda", "Noto Sans Bengali", "Arial Unicode MS", "Helvetica", "Arial" };
                    case "taml": return new[] { "Tamil MN", "Tamil Sangam MN", "Nirmala UI", "Latha", "Noto Sans Tamil", "Arial Unicode MS", "Helvetica", "Arial" };
                    case "telu": return new[] { "Telugu Sangam MN", "Telugu MN", "Kohinoor Telugu", "Nirmala UI", "Gautami", "Noto Sans Telugu", "Arial Unicode MS", "Helvetica", "Arial" };
                    case "orya": return new[] { "Oriya Sangam MN", "Oriya MN", "Nirmala UI", "Kalinga", "Noto Sans Oriya", "Arial Unicode MS", "Helvetica", "Arial" };
                    case "knda": return new[] { "Kannada Sangam MN", "Kannada MN", "Nirmala UI", "Tunga", "Noto Sans Kannada", "Arial Unicode MS", "Helvetica", "Arial" };
                    case "gujr": return new[] { "Gujarati Sangam MN", "Gujarati MT", "Nirmala UI", "Shruti", "Noto Sans Gujarati", "Arial Unicode MS", "Helvetica", "Arial" };
                    default: return new[] { "Helvetica", "Arial", "Roboto", "Noto Sans", "DejaVu Sans" };
                }
            }

            private Font FontFor(string script)
            {
                script = script ?? "sans";
                if (fonts.TryGetValue(script, out var f)) return f;
                f = Font.CreateDynamicFontFromOSFont(Names(script), 32);
                if (f == null) throw new Exception("no OS font for " + script);
                fonts[script] = f;
                return f;
            }

            // Vowel signs written BEFORE their consonant: moved one place left (crude: ignores conjunct clusters).
            private static bool PreBase(char ch) =>
                ch == 'ि' || ch == 'ি' || ch == 'ে' || ch == 'ৈ' || ch == 'િ' ||
                ch == 'େ' || ch == 'ெ' || ch == 'ே' || ch == 'ை';

            private static string Reorder(string text)
            {
                char[] a = null;
                for (int i = 1; i < text.Length; i++)
                {
                    if (!PreBase(text[i])) continue;
                    if (a == null) a = text.ToCharArray();
                    char t = a[i - 1]; a[i - 1] = a[i]; a[i] = t;
                }
                return a == null ? text : new string(a);
            }

            public float Measure(string text, string script, float px)
            {
                var f = FontFor(script);
                int size = Mathf.Max(4, Mathf.RoundToInt(px));
                f.RequestCharactersInTexture(text, size, FontStyle.Bold);
                dirty = true;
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

            public void Draw(Canvas c, string text, string script, float px, float cx, float cy, Color32 col)
            {
                var f = FontFor(script);
                int size = Mathf.Max(4, Mathf.RoundToInt(px));
                text = Reorder(text);
                f.RequestCharactersInTexture(text, size, FontStyle.Bold);
                float width = 0;
                for (int i = 0; i < text.Length; i++)
                    if (f.GetCharacterInfo(text[i], out CharacterInfo ci, size, FontStyle.Bold)) width += ci.advance;
                    else width += size * 0.3f;
                if (dirty || cachedFont != f) ReadBack(f);
                float pen = cx - width / 2f;
                float baseline = cy + size * 0.35f; // canvas "middle" = middle of the em box; baseline ≈ 0.35 em below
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
                            if (a != 0) c.Blend(gx0 + x, gyTop + y, col, a / 255f);
                        }
                    }
                    pen += ci.advance;
                }
            }
        }

        /// <summary>Last resort: built-in 5x7 pixel font (A-Z, 0-9 and a few marks). Other characters are skipped.</summary>
        private sealed class PixelText : ITextEngine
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

            private static string Clean(string text)
            {
                if (glyphs == null)
                {
                    glyphs = new Dictionary<char, string[]>();
                    foreach (var d in Defs) { var t = d.Split(' '); var rows = new string[7]; Array.Copy(t, 1, rows, 0, 7); glyphs[t[0][0]] = rows; }
                }
                var sb = new System.Text.StringBuilder();
                foreach (char ch in text.ToUpperInvariant())
                    if (ch == ' ' || glyphs.ContainsKey(ch)) { if (ch != ' ' || (sb.Length > 0 && sb[sb.Length - 1] != ' ')) sb.Append(ch); }
                return sb.ToString().Trim();
            }

            public float Measure(string text, string script, float px) => Clean(text).Length * 6 * (px / 9f);

            public void Draw(Canvas c, string text, string script, float px, float cx, float cy, Color32 col)
            {
                text = Clean(text);
                float cell = px / 9f;
                float x0 = cx - text.Length * 6 * cell / 2f, y0 = cy - 3.5f * cell;
                for (int i = 0; i < text.Length; i++)
                {
                    if (!glyphs.TryGetValue(text[i], out var rows)) continue;
                    for (int r = 0; r < 7; r++)
                        for (int q = 0; q < 5; q++)
                            if (rows[r][q] == '#')
                                c.FillRect((x0 + (i * 6 + q) * cell) / c.k, (y0 + r * cell) / c.k, cell / c.k, cell / c.k, col);
                }
            }
        }

        // ------------------------------------------------------------------------------------------ the atlas

        /// <summary>Web drawStationBoard into the rect at (ox, oy).</summary>
        private static void DrawBoard(Canvas g, StationSignLayout.Rect r, StationInput st, bool three, bool msl)
        {
            var ink = Hex(0x111111);
            g.FillRect(r.x, r.y, r.w, r.h, Hex(0xf5c518));
            g.StrokeRect(r.x + 10, r.y + 10, r.w - 20, r.h - 20, 14, ink);
            string hi = StationPlan.BoardHindi(st), en = StationPlan.BoardEnglish(st).ToUpperInvariant();
            float cx = r.x + r.w / 2f, maxW = r.w - 80;
            if (three)
            {
                FitText(g, st.regional, st.regionalScript ?? "deva", 96, cx, r.y + 95, maxW, ink, 4, 40);
                FitText(g, hi, "deva", 92, cx, r.y + 220, maxW, ink, 4, 40);
                FitText(g, en, null, 88, cx, r.y + 345, maxW, ink, 4, 40);
            }
            else
            {
                FitText(g, hi, "deva", 100, cx, r.y + 105, maxW, ink, 4, 40);
                FitText(g, en, null, 96, cx, r.y + 225, maxW, ink, 4, 40);
            }
            if (msl)
            {
                float y0 = r.h - 84 - 14;
                g.FillRect(r.x + 24, r.y + y0, r.w - 48, 6, ink);
                FitText(g, StationPlan.MslLine(st.msl), "deva", 46, cx, r.y + y0 + 6 + (84 - 6) / 2f, maxW, ink, 4, 40);
            }
        }

        private static void DrawPlate(Canvas g, StationSignLayout.Rect r, Color32 bg, string text, string script, float size, Color32 col)
        {
            g.FillRect(r.x, r.y, r.w, r.h, bg);
            g.StrokeRect(r.x + 6, r.y + 6, r.w - 12, r.h - 12, 4, Hex(0xffffff));
            FitText(g, text, script, size, r.x + r.w / 2f, r.y + r.h * 0.5f + 2, r.w - 30, col);
        }

        /// <summary>Web drawLed: amber LED-matrix text on a black face, a dot grid drawn over the glyphs.</summary>
        private static void DrawLed(Canvas g, StationSignLayout.Rect r, string text, float size)
        {
            g.FillRect(r.x, r.y, r.w, r.h, Hex(0x0b0b0b));
            FitText(g, text, null, size, r.x + r.w / 2f, r.y + r.h / 2f + 2, r.w - 14, Hex(0xffb21a));
            var gap = new Color32(11, 11, 11, 140);
            for (int x = r.x; x < r.x + r.w; x += 6) g.FillRect(x, r.y, 2, r.h, gap);
            for (int y = r.y; y < r.y + r.h; y += 6) g.FillRect(r.x, y, r.w, 2, gap);
        }

        /// <summary>Web buildSignAtlas: every sign of the station in one texture (drawn at `Scale`).</summary>
        public static Texture2D BuildAtlas(StationInput st, StationSignLayout layout)
        {
            var g = new Canvas(StationSignLayout.Width, layout.height, Scale);
            StationSignLayout.Rect r;

            if (layout.TryGet("board", out r)) DrawBoard(g, r, st, layout.threeLines, layout.mslStrip);

            // tertiary board: round, the national flag's colours; name layout in the bands is the game's
            if (layout.TryGet("disc", out r))
            {
                float cx = r.x + 256, cy = r.y + 256;
                Color32 saffron = Hex(0xff9933), white = Hex(0xffffff), green = Hex(0x138808);
                float top = r.y;
                g.Disc(cx, cy, 250, (y) => y - top < 512f / 3 ? saffron : y - top < 1024f / 3 ? white : green);
                g.Ring(cx, cy, 244, 12, Navy);
                FitText(g, StationPlan.BoardHindi(st), "deva", 64, cx, r.y + 112, 330, Navy);
                FitText(g, StationPlan.BoardEnglish(st).ToUpperInvariant(), null, 62, cx, cy + 4, 440, Navy);
                if (layout.threeLines) FitText(g, st.regional, st.regionalScript ?? "deva", 58, cx, r.y + 400, 330, Hex(0xffffff));
            }

            // clock face: plain IR-style dial showing 10:10
            if (layout.TryGet("clock", out r))
            {
                float cx = r.x + 128, cy = r.y + 128;
                var ink = Hex(0x111111);
                g.FillRect(r.x, r.y, 256, 256, Hex(0xf8f6ee));
                for (int i = 0; i < 60; i++)
                {
                    float a = i / 60f * Mathf.PI * 2;
                    float r0 = i % 5 == 0 ? 96 : 108;
                    g.Line(cx + Mathf.Sin(a) * r0, cy - Mathf.Cos(a) * r0, cx + Mathf.Sin(a) * 118, cy - Mathf.Cos(a) * 118, i % 5 == 0 ? 8 : 3, ink);
                }
                float ah = 10.17f / 12f * Mathf.PI * 2, am = 2f / 12f * Mathf.PI * 2;
                g.Line(cx, cy, cx + Mathf.Sin(ah) * 62, cy - Mathf.Cos(ah) * 62, 10, ink);
                g.Line(cx, cy, cx + Mathf.Sin(am) * 92, cy - Mathf.Cos(am) * 92, 6, ink);
            }

            // platform number boards: 25 × 25 in, white on dark blue
            foreach (var pf in st.platforms)
            {
                if (!layout.TryGet("pf:" + pf.id, out r)) continue;
                string[] ids = (pf.id ?? "").Split(' ');
                DrawPlate(g, r, Navy, string.Join(" | ", ids), null, ids.Length > 1 ? 104 : 170, Hex(0xffffff));
            }
            if (layout.TryGet("way", out r)) DrawPlate(g, r, Navy, "निकास  ·  WAY OUT", "deva", 60, Hex(0xffd21f));
            if (layout.TryGet("wait", out r)) DrawPlate(g, r, Navy, "प्रतीक्षालय  ·  WAITING HALL", "deva", 56, Hex(0xffffff));
            if (layout.TryGet("book", out r)) DrawPlate(g, r, Navy, "टिकट घर  ·  BOOKING OFFICE", "deva", 56, Hex(0xffffff));
            if (layout.TryGet("food", out r))
            {
                g.FillRect(r.x, r.y, r.w, r.h, Hex(0xfff4dc));
                g.FillRect(r.x, r.y, r.w, 18, Hex(0x9c1c1c));
                g.FillRect(r.x, r.y + r.h - 18, r.w, 18, Hex(0x9c1c1c));
                FitText(g, st.foodHi, "deva", 96, r.x + r.w / 2f, r.y + 88, r.w - 60, Hex(0x9c1c1c));
                FitText(g, (st.foodEn ?? "").ToUpperInvariant(), null, 72, r.x + r.w / 2f, r.y + 184, r.w - 60, Hex(0x3b2412));
            }
            if (layout.TryGet("brake", out r))
            {
                var ink = Hex(0x111111);
                g.FillRect(r.x, r.y, r.w, r.h, Hex(0xf5c518));
                g.StrokeRect(r.x + 8, r.y + 8, r.w - 16, r.h - 16, 10, ink);
                FitText(g, "ब्रेक पावर परीक्षण", "deva", 64, r.x + r.w / 2f, r.y + 84, r.w - 50, ink);
                FitText(g, "BRAKE POWER TEST", null, 56, r.x + r.w / 2f, r.y + 176, r.w - 50, ink);
            }
            foreach (var cg in layout.guidance)
                if (layout.TryGet("cgTrain:" + cg.platform, out r)) DrawLed(g, r, cg.train, 62);
            foreach (var q in layout.rects)
                if (q.key.StartsWith("cg:", StringComparison.Ordinal)) DrawLed(g, q, q.key.Substring(3), 78);
            return g.ToTexture("StationSigns_" + st.code, false, false);
        }

        /// <summary>Web makePlateTexture('STOP', { bg: '#ffffff', fg: '#c4161c' }): the STOP board at a stop marker (256 px, drawn at half).</summary>
        public static Texture2D BuildStopPlate()
        {
            var g = new Canvas(256, 256, Scale);
            var red = Hex(0xc4161c);
            g.FillRect(0, 0, 256, 256, Hex(0xffffff));
            g.StrokeRect(6, 6, 244, 244, 12, red);
            FitText(g, "STOP", null, 120, 128, 134, 10000, red);
            return g.ToTexture("StopPlate", false, true);
        }

        /// <summary>Web makeNoiseTexture({ base: '#ffffff', speckles: ['#e2ddd4', '#f0ece4', '#d3cdc2'], density: 1.5, seed: 3 }): the platform surface (256 px, tiles every 6 m).</summary>
        public static Texture2D BuildPlatformNoise()
        {
            const int size = 256;
            var g = new Canvas(size, size, 1f);
            g.FillRect(0, 0, size, size, Hex(0xffffff));
            Color32[] speckles = { Hex(0xe2ddd4), Hex(0xf0ece4), Hex(0xd3cdc2) };
            var rand = StationPlan.SeededRandom(3);
            double n = size * size * 1.5 * 0.1;
            for (int i = 0; i < n; i++)
            {
                Color32 col = speckles[(int)Math.Floor(rand() * speckles.Length)];
                float r = (float)(1 + rand() * 2.5);
                float x = (float)(rand() * size), y = (float)(rand() * size);
                g.FillRect(x, y, r, r, col);
            }
            return g.ToTexture("StationPlatformNoise", true, true);
        }

        /// <summary>Web makeFacadeTexture: one tile = one floor (3 m) × one bay (4 m): wall, floor band, window, sunshade. 128 × 96.</summary>
        public static Texture2D BuildFacade()
        {
            const int w = 128, h = 96;
            var g = new Canvas(w, h, 1f);
            g.FillRect(0, 0, w, h, Hex(0xf2efe8));
            var rand = StationPlan.SeededRandom(9);
            for (int i = 0; i < 500; i++)
            {
                byte a = (byte)Mathf.RoundToInt((float)(rand() * 0.08) * 255f);
                float x = (float)(rand() * w), y = (float)(rand() * h), rw = (float)(2 + rand() * 6), rh = (float)(2 + rand() * 6);
                g.FillRect(x, y, rw, rh, new Color32(80, 70, 60, a));
            }
            g.FillRect(0, h - 8, w, 8, Hex(0xd8d2c6));   // floor band
            g.FillRect(36, 24, 56, 40, Hex(0x2b3036));   // window
            g.FillRect(40, 28, 22, 32, Hex(0x5d6a73));
            g.FillRect(30, 16, 68, 7, Hex(0xbdb6a8));    // chajja (sunshade)
            g.FillRect(30, 23, 68, 3, new Color32(0, 0, 0, 64));
            return g.ToTexture("StationFacade", true, true);
        }
    }
}
