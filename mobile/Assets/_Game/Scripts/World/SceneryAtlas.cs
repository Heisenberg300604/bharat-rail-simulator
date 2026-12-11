// SceneryAtlas — the one texture all lineside scenery shares: 8 x 4 tiles of 128 px, painted in code
// (web/src/game/world/sceneryAtlas.js makeSceneryAtlas, same tiles in the same order, same seed 77).
// The web paints on a 2D canvas; here a small software painter (rectangles, ellipses, lines, gradients)
// does the same strokes into a pixel buffer, so tiles look alike but are not pixel-identical.
//
// Signboard and wall-ad lettering is drawn with an operating-system font at run time (nothing shipped).
// Unity's dynamic fonts do not shape Indian scripts (matras and conjuncts come out unjoined), so by
// default only the English line is drawn; `regionalText` draws the regional line too, unshaped.
// Row 0 of the web canvas (tiles 0-7) is the TOP of the texture, as the shader expects.

using System;
using UnityEngine;

namespace BharatRailSim.World
{
    public static class SceneryAtlas
    {
        const int T = 128, COLS = 8, ROWS = 4, W = T * COLS, H = T * ROWS;

        static readonly string[] SIGNS_EN = { "KIRANA STORE", "CHAI", "SWEETS", "MEDICAL", "MOBILE", "TAILORS", "HARDWARE", "HOTEL" };
        static readonly string[] SIGNS_DEVA = { "किराना स्टोर", "चाय", "मिठाई", "मेडिकल", "मोबाइल", "टेलर्स", "हार्डवेयर", "होटल" };
        static readonly string[] SIGNS_BENG = { "মুদিখানা", "চা", "মিষ্টি", "ওষুধ", "মোবাইল", "দর্জি", "হার্ডওয়্যার", "হোটেল" };
        static readonly string[] SIGNS_TAML = { "மளிகை", "டீ", "இனிப்பு", "மருந்தகம்", "மொபைல்", "டெய்லர்ஸ்", "ஹார்டுவேர்", "உணவகம்" };
        static readonly string[] SIGN_BG = { "#c62828", "#1565c0", "#f9a825", "#2e7d32", "#ef6c00", "#f5f5f0", "#7b1f2a", "#00838f" };
        static readonly string[] ADS_EN = { "CEMENT · SARIYA", "COACHING CLASSES", "PIPES & FITTINGS", "TILES · MARBLE" };
        static readonly string[] ADS_DEVA = { "सीमेंट · सरिया", "कोचिंग क्लासेस", "पाइप फिटिंग्स", "टाइल्स · मार्बल" };
        static readonly string[] ADS_BENG = { "সিমেন্ট · রড", "কোচিং ক্লাস", "পাইপ ফিটিংস", "টাইলস · মার্বেল" };
        static readonly string[] ADS_TAML = { "சிமெண்ட் · கம்பி", "கோச்சிங் வகுப்புகள்", "பைப் ஃபிட்டிங்ஸ்", "டைல்ஸ் · மார்பிள்" };
        static readonly string[] AD_INK = { "#c62828", "#1a4fa0", "#1b7a3a", "#6a1b9a" };

        // ---- painter state (one atlas is painted at a time, at route load)
        static float[] px;          // r, g, b per pixel, 0..255, canvas rows (y down)
        static int ox, oy;          // current tile origin
        static Func<double> rand;
        static float cr, cg, cb, ca; // current fill / stroke colour

        static void Col(string hex, double a = 1)
        {
            int c = Kit.ParseHex(hex);
            cr = (c >> 16) & 255; cg = (c >> 8) & 255; cb = c & 255; ca = (float)a;
        }
        static void Col(double r, double g, double b, double a) { cr = (float)r; cg = (float)g; cb = (float)b; ca = (float)a; }

        static void Blend(int x, int y, float cover)
        {
            if (x < 0 || y < 0 || x >= T || y >= T) return;
            float a = ca * cover;
            if (a <= 0) return;
            int i = ((oy + y) * W + ox + x) * 3;
            px[i] += (cr - px[i]) * a;
            px[i + 1] += (cg - px[i + 1]) * a;
            px[i + 2] += (cb - px[i + 2]) * a;
        }

        static void Rect(double x, double y, double w, double h)
        {
            double x1 = x + w, y1 = y + h;
            int ix0 = Math.Max(0, (int)Math.Floor(x)), ix1 = Math.Min(T - 1, (int)Math.Ceiling(x1) - 1);
            int iy0 = Math.Max(0, (int)Math.Floor(y)), iy1 = Math.Min(T - 1, (int)Math.Ceiling(y1) - 1);
            for (int j = iy0; j <= iy1; j++)
            {
                double cy = Math.Min(y1, j + 1) - Math.Max(y, j);
                if (cy <= 0) continue;
                for (int i = ix0; i <= ix1; i++)
                {
                    double cx = Math.Min(x1, i + 1) - Math.Max(x, i);
                    if (cx > 0) Blend(i, j, (float)(cx * cy));
                }
            }
        }

        static void Ellipse(double cx, double cy, double rx, double ry, double rot)
        {
            double c = Math.Cos(rot), s = Math.Sin(rot), R = Math.Max(rx, ry) + 1;
            for (int j = (int)Math.Floor(cy - R); j <= (int)Math.Ceiling(cy + R); j++)
                for (int i = (int)Math.Floor(cx - R); i <= (int)Math.Ceiling(cx + R); i++)
                {
                    int hit = 0;
                    for (int k = 0; k < 4; k++)
                    {
                        double dx = i + 0.25 + 0.5 * (k & 1) - cx, dy = j + 0.25 + 0.5 * (k >> 1) - cy;
                        double u = (dx * c + dy * s) / rx, v = (-dx * s + dy * c) / ry;
                        if (u * u + v * v <= 1) hit++;
                    }
                    if (hit > 0) Blend(i, j, hit * 0.25f);
                }
        }

        static void Line(double x0, double y0, double x1, double y1, double width)
        {
            double hw = width / 2, dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy;
            int ix0 = (int)Math.Floor(Math.Min(x0, x1) - hw - 1), ix1 = (int)Math.Ceiling(Math.Max(x0, x1) + hw + 1);
            int iy0 = (int)Math.Floor(Math.Min(y0, y1) - hw - 1), iy1 = (int)Math.Ceiling(Math.Max(y0, y1) + hw + 1);
            for (int j = Math.Max(0, iy0); j <= Math.Min(T - 1, iy1); j++)
                for (int i = Math.Max(0, ix0); i <= Math.Min(T - 1, ix1); i++)
                {
                    double qx = i + 0.5 - x0, qy = j + 0.5 - y0;
                    double t = len2 > 0 ? Math.Min(1, Math.Max(0, (qx * dx + qy * dy) / len2)) : 0;
                    double ex = qx - dx * t, ey = qy - dy * t;
                    double cover = hw + 0.5 - Math.Sqrt(ex * ex + ey * ey);
                    if (cover > 0) Blend(i, j, (float)Math.Min(1, cover));
                }
        }

        /// <summary>Vertical gradient from alpha 0 at y0 to alpha a1 at y1 over the tile's width.</summary>
        static void Grime(double y0, double y1, double a1)
        {
            float keep = ca;
            for (int j = (int)y0; j < (int)y1; j++)
            {
                ca = (float)(a1 * (j + 0.5 - y0) / (y1 - y0));
                for (int i = 0; i < T; i++) Blend(i, j, 1);
            }
            ca = keep;
        }

        static void Tile(int i) { ox = (i % COLS) * T; oy = (i / COLS) * T; }

        static void Noise(int n, Action<double> rgba, double min = 1, double max = 5)
        {
            for (int k = 0; k < n; k++)
            {
                rgba(rand());
                double r = min + rand() * (max - min);
                double x = rand() * T, y = rand() * T;
                Rect(x, y, r, r);
            }
        }

        static void Streaks(int n, double r, double g, double b, double a)
        {
            for (int k = 0; k < n; k++)
            {
                Col(r, g, b, a);
                double x = rand() * T;
                double y = rand() * T * 0.5, w = 1 + rand() * 2, h = 20 + rand() * 60;
                Rect(x, y, w, h);
            }
        }

        const double WX0 = 0.29 * T, WX1 = 0.71 * T, WY0 = (1 - 0.74) * T, WY1 = (1 - 0.34) * T;

        static void WindowPane(bool grille)
        {
            Col("#2b3036"); Rect(WX0, WY0, WX1 - WX0, WY1 - WY0);
            Col("#56646d"); Rect(WX0 + 4, WY0 + 4, (WX1 - WX0) / 2 - 6, WY1 - WY0 - 8);
            Col("#3c474e"); Rect(WX0 + (WX1 - WX0) / 2 + 2, WY0 + 4, (WX1 - WX0) / 2 - 6, WY1 - WY0 - 8);
            if (grille)
            {
                Col("#1d2226");
                for (double x = WX0 + 5; x < WX1 - 2; x += 6) Rect(x, WY0, 1.5, WY1 - WY0);
                Rect(WX0, (WY0 + WY1) / 2, WX1 - WX0, 1.5);
            }
        }

        static string Pick(params string[] a) => a[(int)Math.Floor(rand() * a.Length)];

        static void Bricks()
        {
            Col("#b8a48d"); Rect(0, 0, T, T);
            for (int y = 0; y < T; y += 4)
            {
                int off = (y / 4) % 2 != 0 ? 5 : 0;
                for (int x = -off; x < T; x += 10)
                {
                    Col(Pick("#9c4a32", "#a8553a", "#8e4029", "#b05e3e", "#94462e"));
                    Rect(x, y, 9, 3);
                }
            }
            Noise(120, r => Col(30, 20, 10, r * 0.12), 2, 8);
        }

        static void Paint()
        {
            Tile(SceneryTile.PLAIN);
            Col("#f4f4f4"); Rect(0, 0, T, T);
            Noise(260, r => Col(0, 0, 0, r * 0.05), 2, 7);

            for (int v = 0; v < 2; v++)
            {
                bool grille = v == 1;
                Tile(grille ? SceneryTile.WIN_GRILLE : SceneryTile.WIN);
                Col("#f2efe8"); Rect(0, 0, T, T);
                Noise(500, r => Col(80, 70, 60, r * 0.08), 2, 6);
                Streaks(6, 70, 60, 50, 0.06);
                Col("#d6d0c4"); Rect(0, T - 10, T, 10);
                WindowPane(grille);
                Col("#bdb6a8"); Rect(WX0 - 8, WY0 - 9, WX1 - WX0 + 16, 7);
                Col(0, 0, 0, 0.22); Rect(WX0 - 8, WY0 - 2, WX1 - WX0 + 16, 3);
                if (grille) { Col("#c9c2b4"); Rect(WX0 - 4, WY1 + 2, WX1 - WX0 + 8, 4); }
            }

            Tile(SceneryTile.BRICK);
            Bricks();
            Tile(SceneryTile.BRICK_WIN);
            Bricks();
            Col("#9a9184"); Rect(WX0 - 6, WY0 - 6, WX1 - WX0 + 12, 5);
            WindowPane(true);

            Tile(SceneryTile.SHUTTER);
            Col("#e6e0d4"); Rect(0, 0, T, T);
            Col("#20232a"); Rect(8, 20, T - 16, T - 20);
            for (int y = 20; y < 82; y += 3) { Col(y % 6 != 0 ? "#8d9296" : "#7a7f84"); Rect(8, y, T - 16, 3); }
            Col(120, 70, 40, 0.35);
            for (int k = 0; k < 6; k++)
            {
                double x = 8 + rand() * (T - 30), y = 20 + rand() * 55, w = 6 + rand() * 12, h = 4 + rand() * 10;
                Rect(x, y, w, h);
            }
            for (int k = 0; k < 14; k++)
            {
                Col(Pick("#d84315", "#f9a825", "#1565c0", "#2e7d32", "#ad1457", "#eeeeee"));
                double x = 12 + rand() * (T - 30), y = 92 + rand() * 26, w = 5 + rand() * 6, h = 5 + rand() * 6;
                Rect(x, y, w, h);
            }

            Tile(SceneryTile.SHOP);
            Col("#e6e0d4"); Rect(0, 0, T, T);
            Col("#2a2622"); Rect(6, 14, T - 12, T - 14);
            for (int row = 0; row < 4; row++)
            {
                int y = 40 + row * 20;
                Col("#6b5236"); Rect(6, y + 14, T - 12, 3);
                for (int x = 10; x < T - 12; x += 7)
                {
                    Col(Pick("#d84315", "#f9a825", "#1565c0", "#2e7d32", "#ad1457", "#f5f5f5", "#6a1b9a"));
                    Rect(x, y + 2 + rand() * 4, 5, 10);
                }
            }
            for (int x = 10; x < T - 10; x += 9)
            {
                string col = Pick("#ef5350", "#ffca28", "#42a5f5", "#66bb6a", "#ab47bc");
                for (int y = 16; y < 34 + rand() * 6; y += 4) { Col(col); Rect(x, y, 5, 3); }
            }
            Col("#8a7a64"); Rect(6, T - 18, T - 12, 18);

            Tile(SceneryTile.MUD);
            Col("#b08a5e"); Rect(0, 0, T, T);
            Noise(600, r => { if (r > 0.5) Col(90, 60, 30, r * 0.12); else Col(230, 210, 170, r * 0.15); }, 2, 9);
            Col(70, 45, 25, 0.25); Rect(0, T - 20, T, 20);
            for (int k = 0; k < 5; k++)
            {
                double x = rand() * T, y = rand() * T;
                for (int s = 0; s < 4; s++)
                {
                    double nx = x + (rand() - 0.5) * 20, ny = y + rand() * 12;
                    Col(60, 40, 20, 0.3);
                    Line(x, y, nx, ny, 1);
                    x = nx; y = ny;
                }
            }

            Tile(SceneryTile.ROOF_TILES);
            Col("#7a3420"); Rect(0, 0, T, T);
            for (int y = 0; y < T; y += 8)
                for (int x = (y / 8) % 2 != 0 ? -6 : 0; x < T; x += 12)
                {
                    double v = rand();
                    Col(v < 0.33 ? "#b0553a" : v < 0.66 ? "#a24c31" : "#bd6444"); Rect(x + 1, y, 10, 6);
                    Col(0, 0, 0, 0.25); Rect(x + 1, y + 6, 10, 2);
                }
            Noise(70, r => Col(40, 50, 30, r * 0.25), 3, 9);

            Tile(SceneryTile.THATCH);
            Col("#8f7444"); Rect(0, 0, T, T);
            for (int k = 0; k < 900; k++)
            {
                string c = Pick("#c2a463", "#a88a50", "#7d6339", "#d1b878");
                double x = rand() * T, y = rand() * T;
                double x1 = x + (rand() - 0.5) * 4, y1 = y + 6 + rand() * 10;
                Col(c); Line(x, y, x1, y1, 1);
            }

            Tile(SceneryTile.TIN);
            for (int x = 0; x < T; x += 4) { Col(x % 8 != 0 ? "#9ba1a4" : "#7f8588"); Rect(x, 0, 4, T); }
            for (int k = 0; k < 9; k++)
            {
                double r = 130 + rand() * 30, g = 70 + rand() * 20, a = 0.25 + rand() * 0.35;
                double x = rand() * T, y = rand() * T, rx = 6 + rand() * 18, ry = 4 + rand() * 12;
                Col(r, g, 40, a); Ellipse(x, y, rx, ry, 0);
            }

            Tile(SceneryTile.TARP);
            Col("#2f6db3"); Rect(0, 0, T, T);
            for (int k = 0; k < 40; k++)
            {
                bool light = rand() < 0.5;
                double lw = 2 + rand() * 5;
                double x = rand() * T;
                double x1 = x + (rand() - 0.5) * 50;
                if (light) Col(255, 255, 255, 0.12); else Col(0, 0, 40, 0.18);
                Line(x, 0, x1, T, lw);
            }
            Noise(60, r => Col(20, 20, 20, r * 0.2), 2, 6);

            Tile(SceneryTile.CONCRETE);
            Col("#b3aea5"); Rect(0, 0, T, T);
            Noise(500, r => Col(60, 55, 50, r * 0.1), 2, 7);
            Streaks(10, 50, 45, 40, 0.12);

            Tile(SceneryTile.WALL);
            Col("#ece9e2"); Rect(0, 0, T, T);
            Noise(400, r => Col(90, 80, 70, r * 0.08), 2, 8);
            Streaks(12, 80, 70, 60, 0.08);
            Col(110, 95, 75, 1); Grime(T * 0.6, T, 0.6);
            Col(0, 0, 0, 0.18); Rect(0, 0, T, 5);

            Tile(SceneryTile.HAY);
            Col("#b8964e"); Rect(0, 0, T, T);
            for (int k = 0; k < 900; k++)
            {
                string c = Pick("#e0c374", "#c9a95c", "#9c7c3f", "#ecd690");
                double x = rand() * T, y = rand() * T, a = rand() * Math.PI;
                Col(c); Line(x, y, x + Math.Cos(a) * 9, y + Math.Sin(a) * 9, 1);
            }

            Tile(SceneryTile.DUNG);
            Col("#4e3a27"); Rect(0, 0, T, T);
            for (int y = 6; y < T + 8; y += 13)
                for (int x = (y / 13) % 2 != 0 ? 0 : 7; x < T + 8; x += 14)
                {
                    Col(Pick("#7a5d3f", "#6d5236", "#86684a", "#5f4630")); Ellipse(x, y, 6.5, 5.5, 0);
                    Col(0, 0, 0, 0.25); Rect(x - 5, y + 4, 10, 1.5);
                }

            for (int k = 0; k < SceneryTile.SIGN_COUNT; k++)
            {
                Tile(SceneryTile.SIGN + k);
                bool light = SIGN_BG[k] == "#f9a825" || SIGN_BG[k] == "#f5f5f0";
                Col(SIGN_BG[k]); Rect(0, 0, T, T);
                Col(light ? "#7b1f2a" : "#ffffff");
                Rect(1, 3, T - 2, 6); Rect(1, T - 9, T - 2, 6); Rect(1, 3, 6, T - 6); Rect(T - 7, 3, 6, T - 6); // strokeRect(4, 6, T-8, T-12), 6 wide
            }
            for (int k = 0; k < SceneryTile.AD_COUNT; k++)
            {
                Tile(SceneryTile.AD + k);
                Col("#f1eee6"); Rect(0, 0, T, T);
                Noise(200, r => Col(90, 80, 70, r * 0.08), 2, 6);
                Col(AD_INK[k]); Rect(0, 0, T, 16); Rect(0, T - 12, T, 12);
                Col(110, 95, 75, 1); Grime(T * 0.75, T, 0.45);
            }

            Tile(SceneryTile.LEAVES);
            Col("#ececec"); Rect(0, 0, T, T);
            for (int k = 0; k < 700; k++)
            {
                double v = rand();
                double x = rand() * T, y = rand() * T, rx = 1.5 + rand() * 3, ry = 1 + rand() * 2, rot = rand() * Math.PI;
                if (v < 0.5) Col(60, 70, 50, 0.14); else if (v < 0.85) Col(255, 255, 245, 0.22); else Col(40, 50, 30, 0.22);
                Ellipse(x, y, rx, ry, rot);
            }

            Tile(SceneryTile.STONE);
            Col("#9a948a"); Rect(0, 0, T, T);
            for (int y = 0; y < T; y += 16)
                for (int x = (y / 16) % 2 != 0 ? -14 : 0; x < T; x += 28)
                {
                    double v = 0.85 + rand() * 0.3;
                    Col(Math.Min(255, Math.Floor(225 * v + 0.5)), Math.Min(255, Math.Floor(220 * v + 0.5)), Math.Min(255, Math.Floor(212 * v + 0.5)), 1);
                    Rect(x + 1, y + 1, 26, 14);
                }
            Noise(150, r => Col(30, 25, 20, r * 0.15), 2, 5);

            Tile(SceneryTile.BARK);
            Col("#d8d2c8"); Rect(0, 0, T, T);
            for (int k = 0; k < 160; k++)
            {
                double a = 0.08 + rand() * 0.2;
                double x = rand() * T, y = rand() * T, w = 1 + rand() * 2, h = 10 + rand() * 30;
                Col(40, 30, 20, a); Rect(x, y, w, h);
            }

            Tile(SceneryTile.STRIPES);
            for (int x = 0; x < T; x += 32)
            {
                Col("#b3312a"); Rect(x, 0, 16, T);
                Col("#f2ece0"); Rect(x + 16, 0, 16, T);
            }
            Noise(150, r => Col(60, 50, 40, r * 0.12), 2, 6);
        }

        /// <summary>
        /// Paint the atlas. script: 'deva' | 'beng' | 'taml' (the route's regional script, used only with
        /// regionalText). Lettering needs a graphics device and an OS font; without them boards stay blank.
        /// </summary>
        public static Texture2D Build(string script = "deva", bool regionalText = false)
        {
            px = new float[W * H * 3];
            rand = SceneryWorld.SeededRandom(77);
            Paint();
            rand = null;

            try { DrawLettering(script, regionalText); }
            catch (Exception e) { Debug.LogWarning("[scenery] signboard lettering skipped: " + e.Message); }

            var pixels = new Color32[W * H];
            for (int y = 0; y < H; y++)
            {
                int row = (H - 1 - y) * W; // canvas row 0 = top of the texture
                for (int x = 0; x < W; x++)
                {
                    int i = (y * W + x) * 3;
                    pixels[row + x] = new Color32((byte)(px[i] + 0.5f), (byte)(px[i + 1] + 0.5f), (byte)(px[i + 2] + 0.5f), 255);
                }
            }
            px = null;
            var tex = new Texture2D(W, H, TextureFormat.RGBA32, true, false) { name = "SceneryAtlas", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Trilinear, anisoLevel = 4 };
            tex.SetPixels32(pixels);
            tex.Apply(true, true);
            return tex;
        }

        // ---- lettering: glyphs of an OS font drawn white into a render texture, read back as coverage and
        //      blended into the tiles in each line's ink

        struct TextLine { public string text; public bool regional; public int tile; public double y, size, squash, maxW; public string ink; }

        static void DrawLettering(string script, bool regionalText)
        {
            if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
            string[] signs = script == "beng" ? SIGNS_BENG : script == "taml" ? SIGNS_TAML : SIGNS_DEVA;
            string[] ads = script == "beng" ? ADS_BENG : script == "taml" ? ADS_TAML : ADS_DEVA;
            var lines = new System.Collections.Generic.List<TextLine>();
            for (int k = 0; k < SceneryTile.SIGN_COUNT; k++)
            {
                bool light = SIGN_BG[k] == "#f9a825" || SIGN_BG[k] == "#f5f5f0";
                if (regionalText)
                {
                    lines.Add(new TextLine { text = signs[k], regional = true, tile = SceneryTile.SIGN + k, y = T * 0.36, size = 50, squash = 0.25, maxW = T - 14, ink = light ? "#7b1f2a" : "#ffffff" });
                    lines.Add(new TextLine { text = SIGNS_EN[k], tile = SceneryTile.SIGN + k, y = T * 0.74, size = 34, squash = 0.25, maxW = T - 14, ink = light ? "#1a1a1a" : "#fff3c4" });
                }
                else lines.Add(new TextLine { text = SIGNS_EN[k], tile = SceneryTile.SIGN + k, y = T * 0.5, size = 50, squash = 0.25, maxW = T - 18, ink = light ? "#7b1f2a" : "#ffffff" });
            }
            for (int k = 0; k < SceneryTile.AD_COUNT; k++)
            {
                if (regionalText)
                {
                    lines.Add(new TextLine { text = ads[k], regional = true, tile = SceneryTile.AD + k, y = T * 0.42, size = 44, squash = 0.37, maxW = T - 8, ink = AD_INK[k] });
                    lines.Add(new TextLine { text = ADS_EN[k], tile = SceneryTile.AD + k, y = T * 0.7, size = 30, squash = 0.37, maxW = T - 8, ink = "#222222" });
                }
                else lines.Add(new TextLine { text = ADS_EN[k], tile = SceneryTile.AD + k, y = T * 0.5, size = 40, squash = 0.37, maxW = T - 8, ink = AD_INK[k] });
            }

            Font latin = Font.CreateDynamicFontFromOSFont(new[] { "Helvetica Neue", "Helvetica", "Arial", "Roboto", "Noto Sans", "DejaVu Sans", "Liberation Sans" }, 48);
            Font regional = null;
            if (regionalText)
            {
                string[] names = script == "beng" ? new[] { "Noto Sans Bengali", "Kohinoor Bangla", "Bangla Sangam MN", "Vrinda", "Nirmala UI" }
                    : script == "taml" ? new[] { "Noto Sans Tamil", "Tamil Sangam MN", "Latha", "Nirmala UI" }
                    : new[] { "Noto Sans Devanagari", "Kohinoor Devanagari", "Devanagari Sangam MN", "Mangal", "Nirmala UI" };
                regional = Font.CreateDynamicFontFromOSFont(names, 48);
            }
            if (latin == null) return;

            var rt = RenderTexture.GetTemporary(W, H, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            GL.Clear(true, true, new Color(0, 0, 0, 0));
            GL.PushMatrix();
            // y up, (0, 0) = bottom-left of the texture on every graphics API
            GL.LoadProjectionMatrix(GL.GetGPUProjectionMatrix(Matrix4x4.Ortho(0, W, 0, H, -1, 1), true));
            GL.modelview = Matrix4x4.identity;
            foreach (var ln in lines)
            {
                Font font = ln.regional && regional != null ? regional : latin;
                int size = (int)ln.size;
                float width = Measure(font, ln.text, size);
                while (width * ln.squash > ln.maxW && size > 8) { size -= 2; width = Measure(font, ln.text, size); }
                font.RequestCharactersInTexture(ln.text, size, FontStyle.Bold);
                font.material.SetPass(0);
                float tx = (ln.tile % COLS) * T + T / 2f - width * (float)ln.squash / 2f;
                float baseY = H - ((ln.tile / COLS) * T + (float)ln.y) - size * 0.36f;
                GL.Begin(GL.QUADS);
                GL.Color(Color.white);
                float pen = 0;
                foreach (char ch in ln.text)
                {
                    if (!font.GetCharacterInfo(ch, out CharacterInfo ci, size, FontStyle.Bold)) continue;
                    float x0 = tx + (pen + ci.minX) * (float)ln.squash, x1 = tx + (pen + ci.maxX) * (float)ln.squash;
                    float y0 = baseY + ci.minY, y1 = baseY + ci.maxY;
                    GL.TexCoord(ci.uvBottomLeft); GL.Vertex3(x0, y0, 0);
                    GL.TexCoord(ci.uvTopLeft); GL.Vertex3(x0, y1, 0);
                    GL.TexCoord(ci.uvTopRight); GL.Vertex3(x1, y1, 0);
                    GL.TexCoord(ci.uvBottomRight); GL.Vertex3(x1, y0, 0);
                    pen += ci.advance;
                }
                GL.End();
            }
            GL.PopMatrix();
            var read = new Texture2D(W, H, TextureFormat.RGBA32, false, true);
            read.ReadPixels(new Rect(0, 0, W, H), 0, 0, false);
            RenderTexture.active = prev;
            RenderTexture.ReleaseTemporary(rt);
            Color32[] cov = read.GetPixels32();
            UnityEngine.Object.Destroy(read);

            foreach (var ln in lines)
            {
                Tile(ln.tile);
                Col(ln.ink);
                // each line owns a band of its tile: above / below the middle when there are two lines
                int j0 = regionalText ? (ln.regional ? 0 : (int)(T * 0.56)) : 0, j1 = regionalText ? (ln.regional ? (int)(T * 0.56) : T) : T;
                for (int j = j0; j < j1; j++)
                {
                    int row = (H - 1 - (oy + j)) * W + ox;
                    for (int i = 0; i < T; i++)
                    {
                        byte a = cov[row + i].r;
                        if (a > 0) Blend(i, j, a / 255f);
                    }
                }
            }
        }

        static float Measure(Font font, string text, int size)
        {
            font.RequestCharactersInTexture(text, size, FontStyle.Bold);
            float w = 0;
            foreach (char ch in text)
                if (font.GetCharacterInfo(ch, out CharacterInfo ci, size, FontStyle.Bold)) w += ci.advance;
            return w;
        }
    }
}
