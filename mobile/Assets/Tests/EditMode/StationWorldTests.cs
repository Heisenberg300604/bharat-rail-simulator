// StationWorldTests — the C# station builders (World/StationGeometry.cs on World/StationMeshBuilder.cs) against
// the web builders, for every station of 12 real Bharat Network routes (44 stations: every signature building,
// shed kind, script, layout, the country halt, Kharagpur's long platform 1, Igatpuri's brake board both ways).
// Expected values: TestData/stations.json, written by web/scripts/golden/stations.mjs, which runs the web's own
// buildRealStation / buildStation / buildSignAtlas and records every shape after its transform — never typed.
//
// Compared per station, realistic (the default) and classic:
//   - platforms: count, x/z extents, top height; canopy roof span and height
//   - foot-over-bridge: present, x, z span, deck height
//   - building: main block footprint, height and side of the line
//   - every sign face in order: atlas key, disc/quad, size, position, facing
//   - name-board text lines (regional / Hindi / ENGLISH / MSL strip), tertiary board regional line, food board
//   - sign atlas: size and every rect
//   - per geometry type + material: shape count, vertex count, sum of colours, sums of box centres and sizes,
//     overall bounding box (this covers every post, bench, stall, lamp, window, tower, shed, parked loco...)
//   - lamp positions (count and sums), floor plan sizes
// Tolerances: single values 2 mm (C# mesh data is float32); sums 0.05 + 1e-5 relative (they add up to ~1200
// float32 boxes); counts, colours and text exact.

using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.World;

namespace BharatRailSim.Tests
{
    [Serializable] public class SwPlatform { public string id; public double x0, x1, z0, z1, top, canopyX0, canopyX1, canopyZ0, canopyZ1, canopyY; }
    [Serializable] public class SwFob { public bool present; public double x, z0, z1, deckY; }
    [Serializable] public class SwBuilding { public string kind; public double x0, x1, y1, z0, z1; public int side; }
    [Serializable] public class SwRect { public string key; public int x, y, w, h; }
    [Serializable] public class SwSign { public string key; public bool disc; public double w, h, x, y, z, rotY; }
    [Serializable] public class SwGroup { public string key; public int count; public int verts; public long colorSum; public double cx, cy, cz, sx, sy, sz, x0, y0, z0, x1, y1, z1; }
    [Serializable] public class SwLightSum { public int count; public double x, y, z; }
    [Serializable] public class SwLights { public SwLightSum tubes, posts, boards; public int smallPosts; }

    [Serializable]
    public class SwStation
    {
        public string route, id, code, category, signature, layoutId;
        public double length;
        public bool canopyMaxFinite; public double benchEvery;
        public SwPlatform[] platforms; public SwFob fob; public SwBuilding building;
        public string[] boardLines; public string discRegional; public string[] food;
        public int atlasW, atlasH; public SwRect[] rects; public SwSign[] signs;
        public bool clockTower;
        public int shapes; public SwGroup[] groups; public SwLights lights;
        public int floorBlocks, seats, stalls;
        public int classicShapes; public SwGroup[] classicGroups; public SwLights classicLights;
    }

    [Serializable]
    public class SwFile { public double platformTop, canopyH, fobDeck; public string[] routes; public SwStation[] stations; }

    [TestFixture]
    public class StationWorldTests
    {
        private const double Tol = 2e-3;

        private static SwFile file;
        private static readonly Dictionary<string, StationInput> inputs = new Dictionary<string, StationInput>();

        private static SwFile Load()
        {
            if (file != null) return file;
            string path = Path.Combine(Application.dataPath, "Tests", "EditMode", "TestData", "stations.json");
            Assert.IsTrue(File.Exists(path), $"Station golden file not found: {path}");
            file = JsonUtility.FromJson<SwFile>(File.ReadAllText(path));
            Assert.IsNotNull(file?.stations, "stations.json has no stations");
            Assert.GreaterOrEqual(file.stations.Length, 40, "stations.json: too few stations");
            return file;
        }

        private static StationInput Input(SwStation g)
        {
            string key = g.route + "|" + g.id;
            if (inputs.TryGetValue(key, out var cached)) return cached;
            string path = Path.Combine(Application.dataPath, "_Game", "Data", "Resources", "Routes", g.route + ".json");
            Assert.IsTrue(File.Exists(path), $"Route file not found: {path}");
            string json = File.ReadAllText(path);
            var r = RouteLoader.Parse(json);
            var extras = JsonUtility.FromJson<StationExtrasFile>(json);
            foreach (var sj in r.stations)
            {
                StationExtrasJson ex = null;
                foreach (var e in extras.stations) if (e.id == sj.id) ex = e;
                inputs[g.route + "|" + sj.id] = StationInput.From(sj, ex);
            }
            Assert.IsTrue(inputs.ContainsKey(key), $"{key}: station not in the exported route");
            return inputs[key];
        }

        private static void Near(double expected, double actual, string what, double tol = Tol)
        {
            if (Math.Abs(expected - actual) > tol) Assert.Fail($"{what}: expected {expected} got {actual}");
        }

        private static void NearSum(double expected, double actual, string what)
        {
            if (Math.Abs(expected - actual) > 0.05 + 1e-5 * Math.Abs(expected)) Assert.Fail($"{what}: expected {expected} got {actual}");
        }

        private static bool Eq(double a, double b) => Math.Abs(a - b) < 1e-4;

        private static void CompareGroups(string where, SwGroup[] expected, List<StationShape> shapes)
        {
            var got = new Dictionary<string, SwGroup>();
            foreach (var s in shapes)
            {
                string key = s.type + "|" + s.mat;
                if (!got.TryGetValue(key, out var g))
                {
                    g = new SwGroup { key = key, x0 = double.PositiveInfinity, y0 = double.PositiveInfinity, z0 = double.PositiveInfinity, x1 = double.NegativeInfinity, y1 = double.NegativeInfinity, z1 = double.NegativeInfinity };
                    got[key] = g;
                }
                g.count++; g.verts += s.verts; g.colorSum += s.color;
                g.cx += ((double)s.min.x + s.max.x) / 2; g.cy += ((double)s.min.y + s.max.y) / 2; g.cz += ((double)s.min.z + s.max.z) / 2;
                g.sx += (double)s.max.x - s.min.x; g.sy += (double)s.max.y - s.min.y; g.sz += (double)s.max.z - s.min.z;
                g.x0 = Math.Min(g.x0, s.min.x); g.y0 = Math.Min(g.y0, s.min.y); g.z0 = Math.Min(g.z0, s.min.z);
                g.x1 = Math.Max(g.x1, s.max.x); g.y1 = Math.Max(g.y1, s.max.y); g.z1 = Math.Max(g.z1, s.max.z);
            }
            Assert.AreEqual(expected.Length, got.Count, $"{where}: number of (geometry type, material) groups");
            foreach (var e in expected)
            {
                Assert.IsTrue(got.ContainsKey(e.key), $"{where}: no {e.key} shapes built");
                var g = got[e.key];
                string w = $"{where} {e.key}";
                Assert.AreEqual(e.count, g.count, $"{w}: shape count");
                Assert.AreEqual(e.verts, g.verts, $"{w}: vertex count");
                Assert.AreEqual(e.colorSum, g.colorSum, $"{w}: sum of colours");
                NearSum(e.cx, g.cx, w + " sum centre x"); NearSum(e.cy, g.cy, w + " sum centre y"); NearSum(e.cz, g.cz, w + " sum centre z");
                NearSum(e.sx, g.sx, w + " sum size x"); NearSum(e.sy, g.sy, w + " sum size y"); NearSum(e.sz, g.sz, w + " sum size z");
                Near(e.x0, g.x0, w + " min x"); Near(e.y0, g.y0, w + " min y"); Near(e.z0, g.z0, w + " min z");
                Near(e.x1, g.x1, w + " max x"); Near(e.y1, g.y1, w + " max y"); Near(e.z1, g.z1, w + " max z");
            }
        }

        private static void CompareLights(string where, SwLights e, StationLights l)
        {
            CompareLightList(where + " tube lights", e.tubes, l.tubes);
            CompareLightList(where + " lamp posts", e.posts, l.posts);
            CompareLightList(where + " board lights", e.boards, l.boards);
            int small = 0;
            foreach (var p in l.posts) if (p.small) small++;
            Assert.AreEqual(e.smallPosts, small, where + ": small lamps");
        }

        private static void CompareLightList(string where, SwLightSum e, List<StationLight> list)
        {
            Assert.AreEqual(e.count, list.Count, where + ": count");
            double x = 0, y = 0, z = 0;
            foreach (var l in list) { x += l.x; y += l.y; z += l.z; }
            NearSum(e.x, x, where + " sum x"); NearSum(e.y, y, where + " sum y"); NearSum(e.z, z, where + " sum z");
        }

        [Test]
        public void Constants_MatchWeb()
        {
            var f = Load();
            Assert.AreEqual(f.platformTop, StationPlan.PlatformTop, 1e-12, "PLATFORM_TOP");
            Assert.AreEqual(f.canopyH, StationPlan.CanopyH, 1e-12, "CANOPY_H");
            Assert.AreEqual(f.fobDeck, StationPlan.FobDeck, 1e-12, "FOB_DECK");
            Assert.AreEqual((double)StationBuilder.PlatformTop, StationPlan.PlatformTop, 1e-6, "StationBuilder.PlatformTop");
        }

        [Test]
        public void RealisticStations_PlatformsCanopiesFobBuilding_MatchWeb()
        {
            foreach (var g in Load().stations)
            {
                string w = $"{g.route} {g.code}";
                var st = Input(g);
                Near(g.length, st.length, w + " platform length");
                var am = StationAmenities.For(st.category);
                Assert.AreEqual(g.canopyMaxFinite, !double.IsInfinity(am.canopyMax), w + ": canopy limit by category");
                Near(g.benchEvery, am.benchEvery, w + " bench spacing");
                var m = StationPlan.BuildReal(st);

                var bodies = new List<StationShape>();
                var roofs = new List<StationShape>();
                StationShape deck = null, main = null;
                foreach (var s in m.b.shapes)
                {
                    if (s.mat == "platform" && s.color == 0xb9b1a4 && Eq(s.min.y, 0)) bodies.Add(s);
                    if (s.mat == "roof" && s.type == "BoxGeometry" && Eq(s.min.y, StationPlan.CanopyH) && Eq(s.max.y, StationPlan.CanopyH + 0.18)) roofs.Add(s);
                    if (deck == null && s.color == 0xc9c2b4 && Eq(s.min.y, StationPlan.FobDeck) && Eq(s.max.y, StationPlan.FobDeck + 0.4) && Eq(s.max.x - s.min.x, 4)) deck = s;
                    if (main == null && s.mat == "facade") main = s;
                }
                Assert.AreEqual(g.platforms.Length, bodies.Count, w + ": platform count");
                Assert.AreEqual(g.platforms.Length, roofs.Count, w + ": canopy count");
                for (int i = 0; i < g.platforms.Length; i++)
                {
                    var e = g.platforms[i]; string pw = $"{w} platform {e.id}";
                    Assert.AreEqual(e.id, st.platforms[i].id, pw + ": id");
                    Near(e.x0, bodies[i].min.x, pw + " start"); Near(e.x1, bodies[i].max.x, pw + " end");
                    Near(e.z0, bodies[i].min.z, pw + " z0"); Near(e.z1, bodies[i].max.z, pw + " z1");
                    Near(e.top, bodies[i].max.y + 0.05, pw + " top");
                    Near(e.canopyX0, roofs[i].min.x, pw + " canopy start"); Near(e.canopyX1, roofs[i].max.x, pw + " canopy end");
                    Near(e.canopyZ0, roofs[i].min.z, pw + " canopy z0"); Near(e.canopyZ1, roofs[i].max.z, pw + " canopy z1");
                    Near(e.canopyY, roofs[i].min.y, pw + " canopy height");
                }
                Assert.AreEqual(g.fob.present, deck != null, w + ": foot-over-bridge present");
                Assert.AreEqual(g.fob.present, !double.IsNaN(m.fobX), w + ": fobX set");
                if (deck != null)
                {
                    Near(g.fob.x, m.fobX, w + " FOB x"); Near(g.fob.x, (deck.min.x + deck.max.x) / 2.0, w + " FOB deck x");
                    Near(g.fob.z0, deck.min.z, w + " FOB z0"); Near(g.fob.z1, deck.max.z, w + " FOB z1"); Near(g.fob.deckY, deck.min.y, w + " FOB deck height");
                }
                Assert.IsNotNull(main, w + ": no building");
                Assert.AreEqual(g.building.kind, st.building, w + ": building kind");
                Near(g.building.x0, main.min.x, w + " building x0"); Near(g.building.x1, main.max.x, w + " building x1");
                Near(g.building.z0, main.min.z, w + " building z0"); Near(g.building.z1, main.max.z, w + " building z1");
                Near(g.building.y1, main.max.y, w + " building height");
                Assert.AreEqual(g.building.side, Math.Sign(-(main.min.z + main.max.z) / 2), w + ": building side");
                Assert.AreEqual(g.clockTower, m.clockTower, w + ": clock tower");
            }
        }

        [Test]
        public void RealisticStations_SignsAndBoardText_MatchWeb()
        {
            foreach (var g in Load().stations)
            {
                string w = $"{g.route} {g.code}";
                var st = Input(g);
                var m = StationPlan.BuildReal(st);

                var lines = StationPlan.BoardLines(st);
                Assert.AreEqual(g.boardLines.Length, lines.Count, w + ": number of lines on the name board");
                for (int i = 0; i < lines.Count; i++) Assert.AreEqual(g.boardLines[i], lines[i], $"{w}: name board line {i + 1}");
                Assert.AreEqual(g.discRegional ?? "", m.atlas.threeLines ? st.regional : "", w + ": regional line of the round board");
                Assert.AreEqual(g.food.Length == 2, st.HasFood, w + ": food board");
                if (st.HasFood)
                {
                    Assert.AreEqual(g.food[0], st.foodHi, w + ": food board Hindi");
                    Assert.AreEqual(g.food[1], st.foodEn.ToUpperInvariant(), w + ": food board English");
                }

                Assert.AreEqual(g.atlasW, StationSignLayout.Width, w + ": atlas width");
                Assert.AreEqual(g.atlasH, m.atlas.height, w + ": atlas height");
                Assert.AreEqual(g.rects.Length, m.atlas.rects.Count, w + ": atlas rect count");
                foreach (var e in g.rects)
                {
                    Assert.IsTrue(m.atlas.TryGet(e.key, out var r), $"{w}: atlas has no '{e.key}'");
                    Assert.IsTrue(e.x == r.x && e.y == r.y && e.w == r.w && e.h == r.h, $"{w}: atlas rect '{e.key}' expected {e.x},{e.y} {e.w}x{e.h} got {r.x},{r.y} {r.w}x{r.h}");
                }

                Assert.AreEqual(g.signs.Length, m.signs.Count, w + ": number of sign faces");
                for (int i = 0; i < g.signs.Length; i++)
                {
                    var e = g.signs[i]; var s = m.signs[i]; string sw = $"{w} sign {i} ({e.key})";
                    Assert.AreEqual(e.key, s.key, sw + ": key");
                    Assert.AreEqual(e.disc, s.disc, sw + ": round");
                    Near(e.w, s.w, sw + " width"); Near(e.h, s.h, sw + " height");
                    Near(e.x, s.x, sw + " x"); Near(e.y, s.y, sw + " y"); Near(e.z, s.z, sw + " z"); Near(e.rotY, s.rotY, sw + " facing");
                }
            }
        }

        [Test]
        public void RealisticStations_EveryShape_MatchesWeb()
        {
            foreach (var g in Load().stations)
            {
                string w = $"{g.route} {g.code} realistic";
                var m = StationPlan.BuildReal(Input(g));
                Assert.AreEqual(g.shapes, m.b.shapes.Count, w + ": number of shapes");
                CompareGroups(w, g.groups, m.b.shapes);
                CompareLights(w, g.lights, m.lights);
                Assert.AreEqual(g.floorBlocks, m.floor.blocks.Count, w + ": floor plan blocks");
                Assert.AreEqual(g.seats, m.floor.seats.Count, w + ": benches");
                Assert.AreEqual(g.stalls, m.floor.stalls.Count, w + ": stalls");
                // mesh data is consistent: every triangle index valid, one colour and normal per vertex
                foreach (var grp in m.b.groups)
                {
                    Assert.AreEqual(grp.positions.Count, grp.normals.Count, $"{w} {grp.key}: normals");
                    Assert.AreEqual(grp.positions.Count, grp.uvs.Count, $"{w} {grp.key}: uvs");
                    Assert.AreEqual(grp.positions.Count, grp.colors.Count, $"{w} {grp.key}: colours");
                    Assert.AreEqual(0, grp.triangles.Count % 3, $"{w} {grp.key}: triangle list");
                    foreach (int t in grp.triangles) if (t < 0 || t >= grp.positions.Count) Assert.Fail($"{w} {grp.key}: triangle index {t} out of range");
                }
            }
        }

        [Test]
        public void ClassicStations_EveryShape_MatchesWeb()
        {
            foreach (var g in Load().stations)
            {
                string w = $"{g.route} {g.code} classic";
                var m = StationPlan.BuildClassic(Input(g), true);
                Assert.AreEqual(g.classicShapes, m.b.shapes.Count, w + ": number of shapes");
                CompareGroups(w, g.classicGroups, m.b.shapes);
                CompareLights(w, g.classicLights, m.lights);
            }
        }

        [Test]
        public void SeededRandomAndHash_MatchWebNumbers()
        {
            // the stabling yards and sheds are placed with the web PRNG seeded from the station id; their shapes are in
            // the golden sums above. Here: the generator is deterministic and in range, and the seed is never 0.
            var a = StationPlan.SeededRandom(StationPlan.HashSeed("stn:ndls"));
            var b = StationPlan.SeededRandom(StationPlan.HashSeed("stn:ndls"));
            for (int i = 0; i < 100; i++)
            {
                double x = a();
                Assert.AreEqual(x, b(), 0, "same seed, same sequence");
                Assert.IsTrue(x >= 0 && x < 1, "random in [0, 1)");
            }
            Assert.IsTrue(StationPlan.HashSeed("") != 0, "seed is never 0");
        }
    }
}
