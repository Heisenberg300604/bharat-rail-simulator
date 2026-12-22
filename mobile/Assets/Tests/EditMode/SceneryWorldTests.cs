// SceneryWorldTests — the lineside scenery placement (World/SceneryWorld.cs + World/SceneryModels.cs) must
// give the web game's world. Expected values are in TestData/scenery.json, recorded by
// web/scripts/golden/scenery.mjs from the web code itself (richScenery.js, kit.js, terrain.js, placement.js,
// roadLayout.js and the classic generate() of Scenery.jsx) on real network routes at several densities.
//
// What is compared, per route:
//   terrain  ground height and under-water at ~70 points (placement depends on every one of them)
//   classic  every list's count and sums, and the first 40 items of each list field by field
//   rich     the number of placed items and of mesh corners; a sample of the placed items in order (position,
//            yaw, layer and how many corners the item added, which identifies the model, variant and size);
//            for EVERY 600 m patch of both layers the corner count and the sum of all corner positions;
//            the villagers; how many classic items the rich scenery replaced
//   roads    highway centre-line offset, cross-road spans and road clearance on the classic web routes that
//            have a highway and level crossings (no network leg has either today)
// All numbers are web coordinates (x, z as on the web; Unity negates z when it builds the meshes).

using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.World;

namespace BharatRailSim.Tests
{
    [Serializable] public class ScGoldenFile { public int placeHead, placeStep; public ScCase[] cases; public ScRoadCase[] roads; }
    [Serializable] public class ScCase { public string id, biome; public double density, length; public ScClassicList[] classic; public ScRich rich; public ScTerrainSample[] terrain; }
    [Serializable] public class ScClassicList { public string name; public int count; public double sumX, sumY, sumZ, sumSx, sumSy, sumSz, sumR; public ScClassicItem[] head; }
    [Serializable] public class ScClassicItem { public string color, kind; public bool @short, big; public double x, y, z, yaw, sx, sy, sz, r, s, lat, floors, @base, rad; }
    [Serializable]
    public class ScRich
    {
        public int placeCount, totalVerts, removedTotal, peopleCount;
        public ScPlace[] places;
        public ScCell[] far, near;
        public int[] removedBy;
        public ScPerson[] people;
        public int[] peopleIndex;
    }
    [Serializable] public class ScPlace { public int i, near, verts; public double x, y, z, yaw; }
    [Serializable] public class ScCell { public int cx, cz, verts; public double sumX, sumY, sumZ, sumC; }
    [Serializable] public class ScPerson { public double x, y, z, yaw, phase, speed, range, scale; public int anim, sari, headLoad, bag; public string kind, top, bottom, skin; }
    [Serializable] public class ScTerrainSample { public double s, lat, y; public bool wet; }
    [Serializable]
    public class ScRoadCase
    {
        public string id;
        public bool hasRoad;
        public double roadLateral, roadFrom, roadTo, roadWidth;
        public ScCrossing[] crossings;
        public ScRoadStation[] stations;
        public ScRoadSample[] samples;
    }
    [Serializable] public class ScCrossing { public string id; public double s, lo, hi; }
    [Serializable] public class ScRoadStation { public double platformStart, platformEnd; }
    [Serializable] public class ScRoadSample { public double s, lat, radius, offset, clearance; public bool onRoad; }

    [TestFixture]
    public class SceneryWorldTests
    {
        static ScGoldenFile golden;
        static readonly Dictionary<string, SceneryWorld> worlds = new Dictionary<string, SceneryWorld>();
        static readonly Dictionary<string, ClassicScenery> classics = new Dictionary<string, ClassicScenery>();
        static readonly string[] ClassicLists = { "roundTrees", "tallTrees", "palms", "fields", "ponds", "buildings", "tanks", "rocks", "kmPosts" };

        static ScGoldenFile Golden()
        {
            if (golden == null)
            {
                string path = Path.Combine(Application.dataPath, "Tests", "EditMode", "TestData", "scenery.json");
                golden = JsonUtility.FromJson<ScGoldenFile>(File.ReadAllText(path));
                Assert.IsNotNull(golden.cases, "scenery.json has no cases");
            }
            return golden;
        }

        static SceneryWorld World(string id)
        {
            if (!worlds.TryGetValue(id, out var w))
            {
                string path = Path.Combine(Application.dataPath, "_Game", "Data", "Resources", "Routes", id + ".json");
                worlds[id] = w = new SceneryWorld(File.ReadAllText(path));
            }
            return w;
        }

        static ClassicScenery Classic(string id)
        {
            if (!classics.TryGetValue(id, out var c)) classics[id] = c = World(id).GenerateClassic();
            return c;
        }

        static void Near(double expected, double actual, double tol, string what)
        {
            double t = tol + Math.Abs(expected) * 1e-8;
            if (!(Math.Abs(expected - actual) <= t)) Assert.Fail($"{what}: web {expected:R}, C# {actual:R}");
        }

        [Test]
        public void Terrain_MatchesWeb()
        {
            int n = 0;
            foreach (var c in Golden().cases)
            {
                var w = World(c.id);
                foreach (var t in c.terrain)
                {
                    Near(t.y, w.terrain.GroundY(t.s, t.lat), 1e-7, $"{c.id} groundY({t.s}, {t.lat})");
                    Assert.AreEqual(t.wet, w.terrain.Underwater(t.s, t.lat), $"{c.id} underwater({t.s}, {t.lat})");
                    n++;
                }
            }
            Assert.Greater(n, 300, "terrain samples");
        }

        [Test]
        public void ClassicScenery_MatchesWeb()
        {
            foreach (var c in Golden().cases)
            {
                var all = Classic(c.id);
                foreach (var gl in c.classic)
                {
                    var list = all.List(gl.name);
                    Assert.IsNotNull(list, gl.name);
                    Assert.AreEqual(gl.count, list.Count, $"{c.id} {gl.name} count");
                    double sx = 0, sy = 0, sz = 0, ssx = 0, ssy = 0, ssz = 0, sr = 0;
                    bool tanks = gl.name == "tanks";
                    foreach (var it in list)
                    {
                        sx += it.x; sy += it.y; sz += it.z; sr += it.hasR ? it.r : 0;
                        if (!tanks) { ssx += it.sx; ssy += it.sy; ssz += it.sz; }
                    }
                    double tol = 1e-5 * Math.Max(1, list.Count);
                    Near(gl.sumX, sx, tol, $"{c.id} {gl.name} sum x");
                    Near(gl.sumY, sy, tol, $"{c.id} {gl.name} sum y");
                    Near(gl.sumZ, sz, tol, $"{c.id} {gl.name} sum z");
                    Near(gl.sumSx, ssx, tol, $"{c.id} {gl.name} sum sx");
                    Near(gl.sumSy, ssy, tol, $"{c.id} {gl.name} sum sy");
                    Near(gl.sumSz, ssz, tol, $"{c.id} {gl.name} sum sz");
                    Near(gl.sumR, sr, tol, $"{c.id} {gl.name} sum r");
                    for (int i = 0; i < gl.head.Length; i++)
                    {
                        var e = gl.head[i];
                        var it = list[i];
                        string at = $"{c.id} {gl.name}[{i}]";
                        Near(e.x, it.x, 1e-6, at + " x");
                        Near(e.y, it.y, 1e-6, at + " y");
                        Near(e.z, it.z, 1e-6, at + " z");
                        Near(e.r, it.hasR ? it.r : 0, 1e-9, at + " r");
                        if (tanks) continue;
                        if (gl.name != "kmPosts" && gl.name != "rocks")
                        {
                            Near(e.s, it.s, 1e-6, at + " s");
                            Near(e.lat, it.lat, 1e-6, at + " lat");
                        }
                        Near(e.yaw, it.yaw, 1e-8, at + " yaw");
                        Near(e.sx, it.sx, 1e-8, at + " sx");
                        Near(e.sy, it.sy, 1e-6, at + " sy");
                        Near(e.sz, it.sz, 1e-8, at + " sz");
                        Assert.AreEqual(e.color ?? "", it.color ?? "", at + " colour");
                        Assert.AreEqual(e.kind ?? "", it.kind ?? "", at + " kind");
                        Assert.AreEqual(e.@short, it.isShort, at + " short");
                        Assert.AreEqual(e.big, it.big, at + " big");
                        Assert.AreEqual((int)e.floors, it.floors, at + " floors");
                        Near(e.@base, it.baseY, 1e-6, at + " base");
                        Near(e.rad, it.rad, 1e-8, at + " rad");
                    }
                }
            }
        }

        [Test]
        public void RichScenery_MatchesWeb()
        {
            var g = Golden();
            long items = 0, corners = 0;
            foreach (var c in g.cases)
            {
                var w = World(c.id);
                var classic = Classic(c.id);
                var rich = w.BuildRich(classic, c.density);
                string id = $"{c.id}@{c.density}";

                // every placed item, in order
                Assert.AreEqual(c.rich.placeCount, rich.spots.Count, id + " placed items");
                foreach (var e in c.rich.places)
                {
                    var sp = rich.spots[e.i];
                    string at = $"{id} item {e.i} ({sp.kind})";
                    Assert.AreEqual(e.near != 0, sp.near, at + " layer");
                    Near(e.x, sp.x, 1e-5, at + " x");
                    Near(e.y, sp.y, 1e-5, at + " y");
                    Near(e.z, sp.z, 1e-5, at + " z");
                    Near(e.yaw, sp.yaw, 1e-7, at + " yaw");
                    Assert.AreEqual(e.verts, sp.verts, at + " corners");
                }
                long total = 0;
                foreach (var sp in rich.spots) total += sp.verts;
                Assert.AreEqual(c.rich.totalVerts, (int)total, id + " corners");

                // every patch
                ComparePatches(id + " far", c.rich.far, rich.far);
                ComparePatches(id + " near", c.rich.near, rich.near);

                // classic items the rich scenery replaced
                Assert.AreEqual(c.rich.removedTotal, rich.removed.Count, id + " removed");
                for (int k = 0; k < ClassicLists.Length; k++)
                {
                    int n = 0;
                    foreach (var it in classic.List(ClassicLists[k])) if (rich.removed.Contains(it)) n++;
                    Assert.AreEqual(c.rich.removedBy[k], n, $"{id} removed {ClassicLists[k]}");
                }

                // villagers
                Assert.AreEqual(c.rich.peopleCount, rich.people.Count, id + " people");
                for (int k = 0; k < c.rich.people.Length; k++)
                {
                    var e = c.rich.people[k];
                    var p = rich.people[c.rich.peopleIndex[k]];
                    string at = $"{id} person {c.rich.peopleIndex[k]}";
                    Near(e.x, p.x, 1e-5, at + " x");
                    Near(e.y, p.y, 1e-5, at + " y");
                    Near(e.z, p.z, 1e-5, at + " z");
                    Near(e.yaw, p.yaw, 1e-7, at + " yaw");
                    Near(e.phase, p.phase, 1e-9, at + " phase");
                    Near(e.speed, p.speed, 1e-9, at + " speed");
                    Near(e.range, p.range, 1e-7, at + " range");
                    Near(e.scale, p.scale, 1e-9, at + " scale");
                    Assert.AreEqual(e.anim, p.anim, at + " anim");
                    Assert.AreEqual(e.kind, p.kind, at + " kind");
                    Assert.AreEqual(e.top, p.top, at + " top");
                    Assert.AreEqual(e.bottom, p.bottom, at + " bottom");
                    Assert.AreEqual(e.skin, p.skin, at + " skin");
                    Assert.AreEqual(e.sari, p.sari, at + " sari");
                    Assert.AreEqual(e.headLoad, p.headLoad, at + " headLoad");
                    Assert.AreEqual(e.bag, p.bag, at + " bag");
                }
                items += rich.spots.Count;
                corners += total;
            }
            TestContext.WriteLine($"rich scenery: {g.cases.Length} route builds, {items} items, {corners} corners match the web");
        }

        static void ComparePatches(string what, ScCell[] expected, List<SceneryPatch> actual)
        {
            var byKey = new Dictionary<long, SceneryPatch>();
            foreach (var p in actual) byKey[((long)p.cx << 32) ^ (uint)p.cz] = p;
            Assert.AreEqual(expected.Length, actual.Count, what + " patches");
            foreach (var e in expected)
            {
                Assert.IsTrue(byKey.TryGetValue(((long)e.cx << 32) ^ (uint)e.cz, out var p), $"{what} patch {e.cx},{e.cz} missing");
                string at = $"{what} patch {e.cx},{e.cz}";
                Assert.AreEqual(e.verts, p.kit.WebVerts, at + " corners");
                // float corners summed: allow 1 mm a corner for sin/cos rounding differences between runtimes
                double tol = 1e-3 * Math.Max(1, e.verts);
                Near(e.sumX, p.kit.SumX, tol, at + " sum x");
                Near(e.sumY, p.kit.SumY, tol, at + " sum y");
                Near(e.sumZ, p.kit.SumZ, tol, at + " sum z");
                // paint: the web keeps linear floats, the port sRGB bytes (rounding: under 0.005 a channel)
                double paint = 0;
                for (int i = 0, c = 0; i < p.kit.primCount; i++)
                {
                    int corners = p.kit.prims[i];
                    for (int k = 0; k < 3; k++) paint += (corners == 4 ? 6 : 3) * (double)UnityEngine.Mathf.GammaToLinearSpace(p.kit.col[c * 4 + k] / 255f);
                    c += corners;
                }
                Near(e.sumC, paint, 0.005 * 3 * Math.Max(1, e.verts), at + " sum of paint");
            }
        }

        [Test]
        public void RoadLayout_MatchesWeb()
        {
            var g = Golden();
            Assert.IsNotNull(g.roads, "roads");
            int n = 0;
            foreach (var rc in g.roads)
            {
                var r = new SceneryRouteData
                {
                    id = rc.id,
                    length = 30000,
                    geometry = new SrGeometry { length = 30000, segments = new[] { new SrSegment { length = 30000 } } },
                    profile = new SrProfilePoint[0],
                    bridges = new SrBridge[0],
                    tunnels = new SrTunnel[0],
                    terrain = new SrTerrain { zones = new SrZone[0] },
                    scenery = new SrScenery { villages = new double[0] },
                    road = rc.hasRoad ? new SrRoad { lateral = rc.roadLateral, from = rc.roadFrom, to = rc.roadTo, width = rc.roadWidth } : null,
                };
                r.stations = new SrStation[rc.stations.Length];
                for (int i = 0; i < rc.stations.Length; i++) r.stations[i] = new SrStation { platformStart = rc.stations[i].platformStart, platformEnd = rc.stations[i].platformEnd, size = "halt" };
                r.levelCrossings = new SrLevelCrossing[rc.crossings.Length];
                for (int i = 0; i < rc.crossings.Length; i++) r.levelCrossings[i] = new SrLevelCrossing { id = rc.crossings[i].id, s = rc.crossings[i].s };
                var w = new SceneryWorld(r);
                for (int i = 0; i < rc.crossings.Length; i++)
                {
                    w.CrossRoadSpan(r.levelCrossings[i], out double lo, out double hi);
                    Near(rc.crossings[i].lo, lo, 1e-9, $"{rc.id} {rc.crossings[i].id} span lo");
                    Near(rc.crossings[i].hi, hi, 1e-9, $"{rc.id} {rc.crossings[i].id} span hi");
                }
                foreach (var s in rc.samples)
                {
                    Near(s.offset, w.HighwayOffset(s.s), 1e-8, $"{rc.id} highwayOffset({s.s})");
                    Near(s.clearance, Math.Min(1e9, w.RoadClearance(s.s, s.lat, s.radius)), 1e-8, $"{rc.id} roadClearance({s.s}, {s.lat}, {s.radius})");
                    Assert.AreEqual(s.onRoad, w.OnRoad(s.s, s.lat, s.radius), $"{rc.id} onRoad({s.s}, {s.lat})");
                    n++;
                }
            }
            Assert.Greater(n, 100, "road samples");
        }

        // web world/occupancy.test.js, the cases that pin the behaviour placement relies on
        [Test]
        public void Occupancy_MarksAndLevels()
        {
            var o = new Occupancy(2);
            Assert.IsTrue(o.Free(10, 10, 4, 4));
            o.Mark(10, 10, 4, 4, 1);
            Assert.IsFalse(o.Free(10, 10, 4, 4), "soft mark blocks level 1");
            Assert.IsTrue(o.Free(10, 10, 4, 4, 0, 2), "a tree may stand in a field");
            o.Mark(10, 10, 2, 2, 2);
            Assert.IsFalse(o.Free(10, 10, 1, 1, 0, 2));
            Assert.AreEqual(2, o.At(10, 10));
            o.Mark(10, 10, 2, 2, 1);
            Assert.AreEqual(2, o.At(10, 10), "a lower level never overwrites a higher one");
            Assert.AreEqual(0, o.At(-500, 37));
            Assert.IsTrue(o.Free(20, 10, 4, 4));
            Assert.IsFalse(o.Free(15, 10, 4, 4, 2), "padding reaches the marked cells");
            o.Mark(-131, -65, 6, 6, 2); // across tile borders, negative coordinates
            Assert.AreEqual(2, o.At(-129, -63));
            Assert.AreEqual(2, o.At(-133.5, -67.5));
            Assert.AreEqual(0, o.At(-137, -65));
        }
    }
}
