// AppIconBuilder — draws the app icon (the WAP-7 front, option A chosen by the owner on 2026-12-12) in code and
// wires it into the player settings: Android adaptive (background + foreground layers), round and legacy icons,
// and the start-up splash logo. Drawn here, not sourced, so there is no licence to record.
//
// Menu: Bharat Rail / Build App Icon. Batch: -executeMethod BharatRailSim.Editor.AppIconBuilder.Build
// Output: Assets/_Game/Branding/*.png (re-generated; edit the shapes below, not the PNGs).

using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.Android;
using AndroidIconKind = UnityEditor.Android.AndroidPlatformIconKind;
using UnityEditor.Build;
using UnityEngine;

namespace BharatRailSim.Editor
{
    public static class AppIconBuilder
    {
        private const string Dir = "Assets/_Game/Branding";

        // the game's dark menu colour and the WAP-7 livery
        private static readonly Color Night = Hex(0x0F1723);
        private static readonly Color NightLow = Hex(0x16222F);
        private static readonly Color Body = Hex(0xEDE8DC);
        private static readonly Color BodyShade = Hex(0xD3CDBF);
        private static readonly Color Red = Hex(0xC8342F);
        private static readonly Color Orange = Hex(0xE08A2E);
        private static readonly Color Glass = Hex(0x1C2A3A);
        private static readonly Color GlassHi = Hex(0x2C3E52);
        private static readonly Color Lamp = Hex(0xFFE9A8);
        private static readonly Color Steel = Hex(0x9AA4AE);
        private static readonly Color SteelDark = Hex(0x5E6872);

        [MenuItem("Bharat Rail/Build App Icon")]
        public static void Build()
        {
            Directory.CreateDirectory(Dir);
            // Adaptive icon: 108 x 108 dp, the launcher masks it; keep the loco inside the 66 dp safe circle.
            Write("icon-background.png", Render(432, 108f, Background));
            Write("icon-foreground.png", Render(432, 108f, (s, x, y) => Loco(s, x, y, 54f, 56f, 0.62f), transparent: true));
            // Legacy / round / store icon and the splash logo: the whole picture, with a rounded square.
            Write("icon-full.png", Render(512, 108f, Full));
            Write("splash-logo.png", Render(512, 108f, (s, x, y) => Loco(s, x, y, 54f, 54f, 0.95f), transparent: true));
            AssetDatabase.Refresh();

            Texture2D bg = Import("icon-background.png", false);
            Texture2D fg = Import("icon-foreground.png", false);
            Texture2D full = Import("icon-full.png", false);
            Import("splash-logo.png", true);
            var logo = AssetDatabase.LoadAssetAtPath<Sprite>(Dir + "/splash-logo.png");

            var android = NamedBuildTarget.Android;
            SetIcons(android, AndroidPlatformIconKind.Adaptive, new[] { bg, fg });
            PlayerSettings.SetIcons(NamedBuildTarget.Unknown, new[] { full }, IconKind.Any); // default (desktop builds)

            PlayerSettings.SplashScreen.show = true;
            PlayerSettings.SplashScreen.showUnityLogo = false;
            PlayerSettings.SplashScreen.backgroundColor = Night;
            PlayerSettings.SplashScreen.unityLogoStyle = PlayerSettings.SplashScreen.UnityLogoStyle.LightOnDark;
            PlayerSettings.SplashScreen.drawMode = PlayerSettings.SplashScreen.DrawMode.AllSequential;
            PlayerSettings.SplashScreen.animationMode = PlayerSettings.SplashScreen.AnimationMode.Dolly;
            PlayerSettings.SplashScreen.overlayOpacity = 0f;
            if (logo != null) PlayerSettings.SplashScreen.logos = new[] { PlayerSettings.SplashScreenLogo.Create(1.5f, logo) };
            AssetDatabase.SaveAssets();
            Debug.Log("[AppIcon] icons and splash logo set (" + Dir + ")");
        }

        private static void SetIcons(NamedBuildTarget target, PlatformIconKind kind, Texture2D[] layers)
        {
            PlatformIcon[] icons = PlayerSettings.GetPlatformIcons(target, kind);
            foreach (var icon in icons)
                for (int l = 0; l < icon.maxLayerCount && l < layers.Length; l++) icon.SetTexture(layers[l], l);
            PlayerSettings.SetPlatformIcons(target, kind, icons);
        }

        // ------------------------------------------------------------------ the picture (108-unit canvas)

        private delegate Color Shader(float s, float x, float y);

        private static Color Background(float s, float x, float y)
        {
            // a soft lighter band behind the loco, like a lit platform at night
            float t = Mathf.Clamp01((y - 20f) / 70f);
            return Color.Lerp(Night, NightLow, Mathf.Sin(t * Mathf.PI) * 0.8f);
        }

        private static Color Full(float s, float x, float y)
        {
            float d = RoundBox(x - 54f, y - 54f, 54f, 54f, 24f);
            if (d > 0f) return Clear;
            return Over(Background(s, x, y), Loco(s, x, y, 54f, 55f, 0.8f));
        }

        /// <summary>The WAP-7 seen head-on, centred on (cx, cy), drawn at scale k of the design size.</summary>
        private static Color Loco(float s, float px, float py, float cx, float cy, float k)
        {
            // design coordinates: the loco is ~60 wide, ~86 tall around (0, 0)
            float x = (px - cx) / k, y = (py - cy) / k;
            var c = Clear;
            // rails and sleepers under the wheels
            c = Over(c, Fill(Box(x, y - 41f, 44f, 1.6f), Steel, s / k));
            c = Over(c, Fill(Box(x - 15f, y - 38f, 2.2f, 4f), Steel, s / k));
            c = Over(c, Fill(Box(x + 15f, y - 38f, 2.2f, 4f), Steel, s / k));
            // pantograph
            c = Over(c, Fill(Segment(x, y, -12f, -33f, 0f, -45f) - 1.3f, Steel, s / k));
            c = Over(c, Fill(Segment(x, y, 12f, -33f, 0f, -45f) - 1.3f, Steel, s / k));
            c = Over(c, Fill(Box(x, y + 45.5f, 11f, 1.3f), Steel, s / k));
            // body: cab front, tapered roof
            float body = Mathf.Min(RoundBox(x, y + 3f, 26f, 34f, 6f), RoundBox(x, y + 31f, 22f, 6f, 5f));
            c = Over(c, Fill(body, Body, s / k));
            // shading on the lower half of the nose
            c = Over(c, Fill(Mathf.Max(body, Box(x, y - 22f, 30f, 10f)), BodyShade, s / k));
            // windscreen (two panes with a centre pillar)
            c = Over(c, Fill(RoundBox(x, y + 17f, 20f, 9f, 3f), Glass, s / k));
            c = Over(c, Fill(Box(x, y + 17f, 1.1f, 9f), BodyShade, s / k));
            c = Over(c, Fill(RoundBox(x - 11f, y + 21f, 7f, 2.2f, 1.2f), GlassHi, s / k));
            c = Over(c, Fill(RoundBox(x + 9f, y + 21f, 7f, 2.2f, 1.2f), GlassHi, s / k));
            // roof headlamp
            c = Over(c, Fill(Circle(x, y + 33f, 2.8f), Lamp, s / k));
            // livery: red band with a thin orange stripe under it
            c = Over(c, Fill(Mathf.Max(body, Box(x, y + 1f, 30f, 4.2f)), Red, s / k));
            c = Over(c, Fill(Mathf.Max(body, Box(x, y - 5.6f, 30f, 1.6f)), Orange, s / k));
            // lower headlamps and marker lamps
            c = Over(c, Fill(Circle(x - 15f, y - 17f, 3.4f), Lamp, s / k));
            c = Over(c, Fill(Circle(x + 15f, y - 17f, 3.4f), Lamp, s / k));
            // buffer beam and coupler
            c = Over(c, Fill(RoundBox(x, y - 32f, 24f, 2.6f, 1f), SteelDark, s / k));
            c = Over(c, Fill(RoundBox(x, y - 35f, 3f, 2f, 0.6f), SteelDark, s / k));
            return c;
        }

        // ------------------------------------------------------------------ tiny SDF rasteriser

        private static readonly Color Clear = new Color(0f, 0f, 0f, 0f);

        private static Texture2D Render(int size, float canvas, Shader shade, bool transparent = false)
        {
            const int ss = 4; // supersamples per axis
            var px = new Color[size * size];
            float step = canvas / size, sub = step / ss;
            for (int j = 0; j < size; j++)
            for (int i = 0; i < size; i++)
            {
                Color acc = Clear;
                for (int b = 0; b < ss; b++)
                for (int a = 0; a < ss; a++)
                {
                    float x = (i + (a + 0.5f) / ss) * step;
                    float y = (j + (b + 0.5f) / ss) * step; // design y runs down (row 0 = top)
                    Color c = shade(sub, x, y);
                    acc += new Color(c.r * c.a, c.g * c.a, c.b * c.a, c.a);
                }
                acc /= ss * ss;
                // Texture2D row 0 is the bottom
                px[(size - 1 - j) * size + i] = acc.a > 1e-4f ? new Color(acc.r / acc.a, acc.g / acc.a, acc.b / acc.a, acc.a) : Clear;
            }
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            tex.SetPixels(px);
            tex.Apply();
            return tex;
        }

        private static float Box(float x, float y, float hx, float hy)
        {
            float dx = Mathf.Abs(x) - hx, dy = Mathf.Abs(y) - hy;
            return new Vector2(Mathf.Max(dx, 0f), Mathf.Max(dy, 0f)).magnitude + Mathf.Min(Mathf.Max(dx, dy), 0f);
        }
        private static float RoundBox(float x, float y, float hx, float hy, float r) => Box(x, y, hx - r, hy - r) - r;
        private static float Circle(float x, float y, float r) => Mathf.Sqrt(x * x + y * y) - r;
        private static float Segment(float x, float y, float ax, float ay, float bx, float by)
        {
            var p = new Vector2(x - ax, y - ay);
            var ab = new Vector2(bx - ax, by - ay);
            float t = Mathf.Clamp01(Vector2.Dot(p, ab) / ab.sqrMagnitude);
            return (p - ab * t).magnitude;
        }

        /// <summary>A shape's colour where the distance is inside (sharp: the supersampling smooths the edge).</summary>
        private static Color Fill(float d, Color col, float px) => d <= 0f ? col : Clear;

        private static Color Over(Color under, Color top)
        {
            if (top.a <= 0f) return under;
            if (top.a >= 1f || under.a <= 0f) return top.a >= 1f ? top : new Color(top.r, top.g, top.b, top.a + under.a * (1 - top.a));
            float a = top.a + under.a * (1f - top.a);
            return new Color((top.r * top.a + under.r * under.a * (1 - top.a)) / a,
                             (top.g * top.a + under.g * under.a * (1 - top.a)) / a,
                             (top.b * top.a + under.b * under.a * (1 - top.a)) / a, a);
        }

        private static Color Hex(int rgb) => new Color(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, 1f);

        // ------------------------------------------------------------------ files

        private static void Write(string name, Texture2D tex)
        {
            File.WriteAllBytes(Path.Combine(Dir, name), tex.EncodeToPNG());
            UnityEngine.Object.DestroyImmediate(tex);
        }

        private static Texture2D Import(string name, bool sprite)
        {
            string path = Dir + "/" + name;
            var imp = (TextureImporter)AssetImporter.GetAtPath(path);
            if (imp != null)
            {
                imp.textureType = sprite ? TextureImporterType.Sprite : TextureImporterType.Default;
                imp.alphaIsTransparency = true;
                imp.mipmapEnabled = false;
                imp.npotScale = TextureImporterNPOTScale.None;
                imp.textureCompression = TextureImporterCompression.Uncompressed;
                imp.SaveAndReimport();
            }
            return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        }
    }
}
