// VanTests - the luggage / generator vans and the loco lamps (Train/VanModels.cs, RunningGear, VehicleVisual) against
// TestData/vans.json, which web/scripts/golden/vans.mjs writes by running the web's own vans.js, coaches.js,
// runningGear.js and gameConfig.js.
//   letterings: the lettering quads (position, texture coordinate) and every line of text on their canvas
//   far: the two textured sides (as above) and the body: triangle count, area, area-weighted colour, box
//   rearEnds: LV disc + tail lamp; lamps: LOCOMOTIVES[id].lamps; nearIcf: the Utkrisht SLR's close-up body
// Web x/z are Unity z/x here. Texture coordinates agree to float precision, text positions to 0.02 of a web pixel.

using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Train;

namespace BharatRailSim.Tests
{
    [Serializable] public class VnText { public string str, align; public double x, y, size, max; public bool deva; }
    [Serializable] public class VnBody { public int tris; public double area, r, g, b; public double[] min, max; }
    [Serializable] public class VnLetter { public string key; public int width, height; public VnText[] texts; public double[] positions, uvs; }
    [Serializable] public class VnFar { public string key; public VnText[] texts; public double[] positions, uvs; public VnBody body; }
    [Serializable] public class VnRear { public string type; public double[] lamp; public VnBody all; }
    [Serializable] public class VnLamps { public string loco; public bool has; public double[] head, markers, tails; }
    [Serializable] public class VnFile { public VnLetter[] letterings; public VnFar[] far; public VnRear[] rearEnds; public VnLamps[] lamps; public VnBody nearIcf; }

    public class VanTests
    {
        private static VnFile Data()
        {
            ConfigLoader.LoadFromJson(File.ReadAllText(Path.Combine(Application.dataPath, "_Game", "Data", "Config", "game-config.json")));
            return JsonUtility.FromJson<VnFile>(File.ReadAllText(Path.Combine(Application.dataPath, "Tests/EditMode/TestData/vans.json")));
        }

        private static void Log(Action paint, List<(string str, float x, float y, float size, int align, float max, bool deva)> lines)
        {
            VanModels.TextLog = (str, x, y, size, align, max, deva) => lines.Add((str, x, y, size, align, max, deva));
            CoachTextures.Engine = new CoachTextures.PixelText(); // glyph shapes do not matter here; the font engine needs a running game
            try { paint(); } finally { VanModels.TextLog = null; CoachTextures.Engine = null; }
        }

        private static void Texts(string at, VnText[] exp, Action paint)
        {
            var got = new List<(string str, float x, float y, float size, int align, float max, bool deva)>();
            Log(paint, got);
            Assert.AreEqual(exp.Length, got.Count, at + ": lines of text");
            for (int i = 0; i < exp.Length; i++)
            {
                var e = exp[i];
                string t = $"{at} line {i} '{e.str}'";
                Assert.AreEqual(e.str, got[i].str, t);
                Assert.AreEqual(e.deva, got[i].deva, t + " font");
                Assert.AreEqual(e.align == "left" ? -1 : e.align == "right" ? 1 : 0, got[i].align, t + " align");
                Assert.AreEqual(e.x, got[i].x, 0.02, t + " x");
                Assert.AreEqual(e.y, got[i].y, 0.02, t + " y");
                Assert.AreEqual(e.size, got[i].size, 0.011, t + " size");
                Assert.AreEqual(e.max, got[i].max, 0.02, t + " max width");
            }
        }

        /// <summary>Each web corner (one per triangle corner) must be one of the C# vertices, with its texture coordinate and
        /// (through the triangles) the same area on the same side.</summary>
        private static void Quads(string at, double[] pos, double[] uv, CoachBodies.MeshData m, bool texturedOnly)
        {
            var have = new List<int>();
            for (int t = 0; t < m.triangles.Count; t++)
                if (!texturedOnly || m.colors[m.triangles[t]].a == 255) have.Add(m.triangles[t]);
            Assert.AreEqual(pos.Length / 3, have.Count, at + ": triangle corners");
            for (int i = 0; i < pos.Length / 3; i++)
            {
                double best = 9;
                foreach (int j in have)
                {
                    Vector3 p = m.positions[j];
                    double d = Math.Abs(pos[3 * i] - p.z) + Math.Abs(pos[3 * i + 1] - p.y) + Math.Abs(pos[3 * i + 2] - p.x)
                               + Math.Abs(uv[2 * i] - m.uvs[j].x) + Math.Abs(uv[2 * i + 1] - m.uvs[j].y);
                    best = Math.Min(best, d);
                }
                Assert.Less(best, 1e-4, $"{at}: corner {i} ({pos[3 * i]}, {pos[3 * i + 1]}, {pos[3 * i + 2]}) uv ({uv[2 * i]}, {uv[2 * i + 1]})");
            }
            Outward(at, m.positions, m.normals, m.triangles);
        }

        /// <summary>The visible side of every triangle (Unity: clockwise) is the side its normal points to.</summary>
        private static void Outward(string at, IList<Vector3> p, IList<Vector3> n, IList<int> t)
        {
            for (int i = 0; i < t.Count; i += 3)
            {
                Vector3 c = Vector3.Cross(p[t[i + 1]] - p[t[i]], p[t[i + 2]] - p[t[i]]);
                if (c.magnitude < 1e-9f) continue;
                Assert.Greater(Vector3.Dot(c.normalized, n[t[i]]), 0f, $"{at}: triangle {i / 3} winding");
            }
        }

        private static void Body(string at, VnBody e, IList<Vector3> p, IList<Color32> col, IList<int> tri, bool textured)
        {
            int tris = 0;
            double area = 0, r = 0, g = 0, b = 0;
            Vector3 lo = Vector3.positiveInfinity, hi = Vector3.negativeInfinity;
            for (int i = 0; i < tri.Count; i += 3)
            {
                Color32 c = col[tri[i]];
                if (!textured && c.a == 255) continue; // the textured sides are compared one by one
                Vector3 A = p[tri[i]], B = p[tri[i + 1]], C = p[tri[i + 2]];
                double s = Vector3.Cross(B - A, C - A).magnitude / 2;
                tris++; area += s; r += s * c.r; g += s * c.g; b += s * c.b;
                foreach (var q in new[] { A, B, C }) { lo = Vector3.Min(lo, q); hi = Vector3.Max(hi, q); }
            }
            Assert.AreEqual(e.tris, tris, at + " triangles");
            Assert.AreEqual(e.area, area, e.area * 1e-3, at + " area");
            Assert.AreEqual(e.r, r / area, 0.6, at + " red");
            Assert.AreEqual(e.g, g / area, 0.6, at + " green");
            Assert.AreEqual(e.b, b / area, 0.6, at + " blue");
            Assert.AreEqual(e.min[0], lo.z, 2e-3, at + " min x"); Assert.AreEqual(e.max[0], hi.z, 2e-3, at + " max x");
            Assert.AreEqual(e.min[1], lo.y, 2e-3, at + " min y"); Assert.AreEqual(e.max[1], hi.y, 2e-3, at + " max y");
            Assert.AreEqual(e.min[2], lo.x, 2e-3, at + " min z"); Assert.AreEqual(e.max[2], hi.x, 2e-3, at + " max z");
        }

        [Test]
        public void Lettering_EveryVanWithAModel_MatchesWeb()
        {
            var d = Data();
            Assert.Greater(d.letterings.Length, 0);
            foreach (var e in d.letterings)
            {
                var van = CoachBodies.VanSpecOf(e.key);
                var m = VanModels.LetteringMesh(van, out int h, out int strip);
                Assert.AreEqual(e.height, h, e.key + " canvas height");
                Quads("lettering " + e.key, e.positions, e.uvs, m, false);
                Texts("lettering " + e.key, e.texts, () => VanModels.PaintLettering(van, h, strip));
            }
        }

        [Test]
        public void FarBodies_EveryVan_MatchWeb()
        {
            var d = Data();
            Assert.Greater(d.far.Length, 0);
            foreach (var e in d.far)
            {
                var m = CoachBodies.BuildData(e.key);
                Quads("far " + e.key, e.positions, e.uvs, m, true);
                Body("far " + e.key, e.body, m.positions, m.colors, m.triangles, false);
                Texts("far " + e.key, e.texts, () => VanModels.PaintVan(CoachBodies.VanSpecOf(e.key)));
            }
        }

        [Test]
        public void RearEnds_LvDiscAndTailLamp_MatchWeb()
        {
            foreach (var e in Data().rearEnds)
            {
                var m = RunningGear.RearEndData(e.type);
                Body("rear end " + e.type, e.all, m.vertices, m.colors, m.triangles, true);
                Outward("rear end " + e.type, m.vertices, m.normals, m.triangles);
                Vector3 l = RunningGear.TailLampPosition(e.type);
                Assert.AreEqual(e.lamp[0], l.z, 1e-5, e.type + " lamp x");
                Assert.AreEqual(e.lamp[1], l.y, 1e-5, e.type + " lamp y");
                Assert.AreEqual(e.lamp[2], l.x, 1e-5, e.type + " lamp z");
            }
        }

        [Test]
        public void LocoLamps_MatchWeb()
        {
            var d = Data();
            Assert.Greater(d.lamps.Length, 0);
            foreach (var e in d.lamps)
            {
                var l = ConfigLoader.LocoFor(e.loco).lamps;
                Assert.AreEqual(e.has, l?.head != null && l.head.Length == 3, e.loco + " has lamps");
                if (!e.has) continue;
                for (int k = 0; k < 3; k++) Assert.AreEqual(e.head[k], l.head[k], 1e-5, e.loco + " head");
                Same(e.loco + " markers", e.markers, l.markers);
                Same(e.loco + " tails", e.tails, l.tails);
            }
        }

        private static void Same(string at, double[] exp, LampAtJson[] got)
        {
            Assert.AreEqual(exp.Length / 3, got?.Length ?? 0, at);
            for (int i = 0; i < exp.Length; i++) Assert.AreEqual(exp[i], got[i / 3].at[i % 3], 1e-5, at);
        }

        [Test]
        public void UtkrishtSlr_CloseUpBody_IsTheWebs()
        {
            var e = Data().nearIcf;
            VanModels.ReadBody(Resources.Load<TextAsset>("Models/Stock/van-body-icf").bytes, out var pos, out var nor, out _, out var col, out var tri);
            Body("near ICF", e, pos, col, tri, true);
            Outward("near ICF", pos, nor, tri);
        }
    }
}
