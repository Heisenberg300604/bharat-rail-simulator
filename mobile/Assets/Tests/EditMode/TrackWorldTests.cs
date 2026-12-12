// TrackWorldTests — the railway stands where the web game puts it.
// World/TrackLayout.cs (pure placement) is compared with TestData/track.json, recorded from the web code by
// web/scripts/golden/track.mjs on four real network routes: both running lines, yard tracks and junction
// branches (offsets, positions, headings), sleeper counts, every OHE mast/portal/dropper, buffer stops, every
// signal post with its side, facing and A/P plate, the lamps lit per aspect, speed boards, caution-order
// board positions, bridge decks/piers/truss spans and tunnel portals.
// Numbers are raw web numbers (x/z/yaw as on the web), NOT through RouteSpace.
// Terrain-dependent values (branch-line heights, pier feet, portal headwalls) get the web's recorded terrain
// numbers fed back in, so this test proves the track code and not the terrain port.

using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using BharatRailSim.World;

namespace BharatRailSim.Tests
{
    [Serializable] public class TrackGoldenFile { public TrackGoldenConsts track; public TrackGoldenLamp[] lamps; public TrackGoldenRoute[] routes; }
    [Serializable] public class TrackGoldenConsts { public float gauge, ballastTop, sleeperTop, railTop, sleeperSpacing, contactWire, messenger; }
    [Serializable] public class TrackGoldenLamp { public string aspect; public float[] ys; public string[] colors; }
    [Serializable]
    public class TrackGoldenRoute
    {
        public string id;
        public bool @double;
        public float length;
        public TrackGoldenLine[] lines;
        public TrackGoldenZone[] zones;
        public TrackGoldenItem[] ohe;
        public TrackGoldenItem[] branchOhe;
        public TrackGoldenItem[] buffers;
        public TrackGoldenSignal[] signals;
        public TrackGoldenBoard[] speedBoards;
        public TrackGoldenBoard[] incidentBoards;
        public TrackGoldenBridge[] bridges;
        public TrackGoldenTunnel[] tunnels;
        public TrackGoldenBore bore;
        public TrackGoldenProfilePoint[] boreProfile;
    }
    [Serializable] public class TrackGoldenLine { public string id; public float from, to; public bool branch; public int sleepers; public TrackGoldenLineSample[] samples; }
    [Serializable] public class TrackGoldenLineSample { public float s, x, y, z, heading, offset, ground; }
    [Serializable] public class TrackGoldenZone { public float from, to, farLat, nearLat; }
    [Serializable] public class TrackGoldenItem { public float x, y, z, yaw, sx, sy, sz; public string line; public float s, ground, natural; public bool flare; }
    [Serializable] public class TrackGoldenSignal { public int id; public float s, lat; public bool rev; public float x, y, z, yaw; public string plate; public float px, py, pz; }
    [Serializable] public class TrackGoldenBoard { public float s; public string kind, label; public float x, y, z, yaw; }
    [Serializable]
    public class TrackGoldenBridge
    {
        public float from, to, span, depth, deckLo, deckHi, deckFrom, deckTo;
        public string type;
        public TrackGoldenItem[] piers;
        public TrackGoldenTruss[] trusses;
    }
    [Serializable] public class TrackGoldenTruss { public float len; public int panels; public float x, y, z, yaw; }
    [Serializable] public class TrackGoldenTunnel { public float from, to, tubeFrom, tubeTo, floorFrom, floorTo; public TrackGoldenPortal[] portals; }
    [Serializable] public class TrackGoldenPortal { public float s; public int dir; public float x, y, z, heading, x0, x1, topMax; public TrackGoldenSlice[] slices; }
    [Serializable] public class TrackGoldenSlice { public float la, lb, yArch, ground, top; }
    [Serializable] public class TrackGoldenBore { public float c, hw, wall, crown; }
    [Serializable] public class TrackGoldenProfilePoint { public float lat, y; }

    [TestFixture]
    public class TrackWorldTests
    {
        private const float Pos = 0.03f;     // m: float route samples at x ~ 20 km (RouteDataTests allows 0.05)
        private const float Size = 0.002f;   // m
        private const float Ang = 2e-4f;     // rad

        private static TrackGoldenFile file;
        private static readonly Dictionary<string, (RouteJson r, Route geo)> routes = new();

        private static TrackGoldenFile Golden()
        {
            if (file != null) return file;
            string path = Path.Combine(Application.dataPath, "Tests", "EditMode", "TestData", "track.json");
            Assert.IsTrue(File.Exists(path), $"Track golden file not found: {path}");
            file = JsonUtility.FromJson<TrackGoldenFile>(File.ReadAllText(path));
            Assert.IsNotNull(file?.routes, "track.json has no routes");
            Assert.AreEqual(4, file.routes.Length, "routes in track.json");
            return file;
        }

        private static (RouteJson r, Route geo) Load(string id)
        {
            if (routes.TryGetValue(id, out var v)) return v;
            RouteJson r = RouteLoader.LoadById(id);
            Assert.IsNotNull(r, $"route {id} not found");
            v = (r, RouteLoader.BuildRoute(r));
            routes[id] = v;
            return v;
        }

        private static void Near(float expected, float actual, float tol, string what) =>
            Assert.AreEqual(expected, actual, tol, what);

        private static void NearAngle(float expected, float actual, string what)
        {
            double d = Math.IEEERemainder(expected - actual, 2 * Math.PI);
            Assert.AreEqual(0.0, d, Ang, $"{what}: expected {expected} got {actual}");
        }

        private static void ItemNear(TrackGoldenItem e, BoxItem a, string what)
        {
            Near(e.x, a.x, Pos, what + " x");
            Near(e.y, a.y, Pos, what + " y");
            Near(e.z, a.z, Pos, what + " z");
            NearAngle(e.yaw, a.yaw, what + " yaw");
            Near(e.sx, a.sx, Size, what + " sx");
            Near(e.sy, a.sy, Size, what + " sy");
            Near(e.sz, a.sz, Size, what + " sz");
        }

        [Test]
        public void TrackConstantsMatchWeb()
        {
            var t = Golden().track;
            Near(t.gauge, TrackLayout.Gauge, 1e-6f, "gauge");
            Near(t.ballastTop, TrackLayout.BallastTop, 1e-6f, "ballastTop");
            Near(t.sleeperTop, TrackLayout.SleeperTop, 1e-6f, "sleeperTop");
            Near(t.railTop, TrackLayout.RailTop, 1e-6f, "railTop");
            Near(t.sleeperSpacing, TrackLayout.SleeperSpacing, 1e-6f, "sleeperSpacing");
            Near(t.contactWire, TrackLayout.ContactWireHeight, 1e-5f, "contact wire");
            Near(t.messenger, TrackLayout.MessengerHeight, 1e-5f, "messenger wire");
        }

        [Test]
        public void LinesMatchWeb()
        {
            int samples = 0;
            foreach (var g in Golden().routes)
            {
                var (r, geo) = Load(g.id);
                Assert.AreEqual(g.@double, r.@double, g.id + " double");
                // branch lines read the ground: feed back the web terrain numbers recorded with each sample
                var ground = new Dictionary<int, float>();
                foreach (var gl in g.lines)
                    if (gl.branch) foreach (var sm in gl.samples) ground[Mathf.RoundToInt(sm.s * 100f)] = sm.ground;
                Func<float, float, float> groundY = (s, lat) =>
                    ground.TryGetValue(Mathf.RoundToInt(s * 100f), out float v) ? v : float.NaN;
                List<TrackLine> lines = TrackLayout.BuildLines(geo, r, groundY);
                Assert.AreEqual(g.lines.Length, lines.Count, g.id + " line count");
                for (int i = 0; i < lines.Count; i++)
                {
                    var e = g.lines[i];
                    var a = lines[i];
                    string w = $"{g.id} line {e.id}";
                    Assert.AreEqual(e.id, a.id, w + " id");
                    Near(e.from, a.from, 0.001f, w + " from");
                    Near(e.to, a.to, 0.001f, w + " to");
                    Assert.AreEqual(e.branch, a.branch, w + " branch");
                    Assert.AreEqual(e.sleepers, TrackLayout.SleeperCount(a), w + " sleepers");
                    foreach (var sm in e.samples)
                    {
                        LineSample p = a.Sample(sm.s);
                        string ws = $"{w} s={sm.s}";
                        Near(sm.offset, p.offset, 0.002f, ws + " offset");
                        Near(sm.x, p.x, Pos, ws + " x");
                        Near(sm.z, p.z, Pos, ws + " z");
                        Near(sm.y, p.y, Pos, ws + " y");
                        NearAngle(sm.heading, p.heading, ws + " heading");
                        samples++;
                    }
                }
            }
            TestContext.WriteLine($"lines: {samples} samples checked");
        }

        [Test]
        public void OheAndBuffersMatchWeb()
        {
            int n = 0;
            foreach (var g in Golden().routes)
            {
                var (r, geo) = Load(g.id);
                var ground = new Dictionary<int, float>();
                foreach (var it in g.branchOhe) ground[Mathf.RoundToInt(it.s * 100f)] = it.ground;
                Func<float, float, float> groundY = (s, lat) =>
                    ground.TryGetValue(Mathf.RoundToInt(s * 100f), out float v) ? v : geo.Sample(s).y;
                var lines = TrackLayout.BuildLines(geo, r, groundY);

                var zones = TrackLayout.StationZones(r, lines);
                Assert.AreEqual(g.zones.Length, zones.Count, g.id + " zones");
                for (int i = 0; i < zones.Count; i++)
                {
                    Near(g.zones[i].from, zones[i].from, 0.001f, $"{g.id} zone {i} from");
                    Near(g.zones[i].to, zones[i].to, 0.001f, $"{g.id} zone {i} to");
                    Near(g.zones[i].farLat, zones[i].farLat, 0.001f, $"{g.id} zone {i} farLat");
                    Near(g.zones[i].nearLat, zones[i].nearLat, 0.001f, $"{g.id} zone {i} nearLat");
                }

                var ohe = TrackLayout.OheItems(geo, r, lines);
                Assert.AreEqual(g.ohe.Length + g.branchOhe.Length, ohe.Count, g.id + " OHE part count");
                for (int i = 0; i < g.ohe.Length; i++) ItemNear(g.ohe[i], ohe[i], $"{g.id} OHE {i}");
                for (int i = 0; i < g.branchOhe.Length; i++) ItemNear(g.branchOhe[i], ohe[g.ohe.Length + i], $"{g.id} branch OHE {i}");
                n += ohe.Count;

                var buffers = TrackLayout.BufferItems(r, lines);
                Assert.AreEqual(g.buffers.Length, buffers.Count, g.id + " buffer count");
                for (int i = 0; i < buffers.Count; i++) ItemNear(g.buffers[i], buffers[i], $"{g.id} buffer {i}");
                n += buffers.Count;
            }
            TestContext.WriteLine($"OHE + buffers: {n} parts checked");
        }

        [Test]
        public void SignalsMatchWeb()
        {
            int n = 0;
            foreach (var g in Golden().routes)
            {
                var (r, geo) = Load(g.id);
                SignalPost[] posts = TrackLayout.SignalPosts(geo, r);
                Assert.AreEqual(g.signals.Length, posts.Length, g.id + " signal count");
                for (int i = 0; i < posts.Length; i++)
                {
                    var e = g.signals[i];
                    var a = posts[i];
                    string w = $"{g.id} signal {i}";
                    Assert.AreEqual(e.id, a.id, w + " id");
                    Assert.AreEqual(e.rev, a.rev, w + " rev");
                    Near(e.lat, a.lat, 1e-4f, w + " lat (side)");
                    Near(e.x, a.x, Pos, w + " x");
                    Near(e.y, a.y, Pos, w + " y");
                    Near(e.z, a.z, Pos, w + " z");
                    NearAngle(e.yaw, a.yaw, w + " yaw");
                    Assert.AreEqual(e.plate ?? "", a.plate, w + " plate");
                    if (a.plate != "")
                    {
                        Near(e.px, a.px, Pos, w + " plate x");
                        Near(e.py, a.py, Pos, w + " plate y");
                        Near(e.pz, a.pz, Pos, w + " plate z");
                    }
                    n++;
                }
            }
            TestContext.WriteLine($"signals: {n} posts checked");
        }

        [Test]
        public void LampsMatchWeb()
        {
            var lamps = new LitLamp[2];
            foreach (var e in Golden().lamps)
            {
                int n = TrackLayout.LitLamps(e.aspect, lamps);
                Assert.AreEqual(e.ys.Length, n, e.aspect + " lamp count");
                for (int i = 0; i < n; i++)
                {
                    Near(e.ys[i], lamps[i].y, 1e-5f, $"{e.aspect} lamp {i} height");
                    Assert.AreEqual(e.colors[i], TrackLayout.LampColors[lamps[i].color], $"{e.aspect} lamp {i} colour");
                }
            }
            Near(0.27f, TrackLayout.LampFaceX, 1e-6f, "lamp face offset");
        }

        [Test]
        public void BoardsMatchWeb()
        {
            int n = 0;
            foreach (var g in Golden().routes)
            {
                var (r, geo) = Load(g.id);
                var boards = TrackLayout.SpeedBoards(geo, r);
                Assert.AreEqual(g.speedBoards.Length, boards.Count, g.id + " speed board count");
                for (int i = 0; i < boards.Count; i++)
                {
                    var e = g.speedBoards[i];
                    var a = boards[i];
                    string w = $"{g.id} speed board {i}";
                    Near(e.s, a.s, 0.001f, w + " s");
                    Assert.AreEqual(e.kind, a.kind, w + " kind");
                    Assert.AreEqual(e.label, a.label, w + " label");
                    Near(e.x, a.x, Pos, w + " x");
                    Near(e.y, a.y, Pos, w + " y");
                    Near(e.z, a.z, Pos, w + " z");
                    NearAngle(e.yaw, a.yaw, w + " yaw");
                    n++;
                }
                var plan = new List<TsrBoard>();
                foreach (var e in g.incidentBoards) plan.Add(new TsrBoard { s = e.s, kind = "caution", label = "" });
                var placed = TrackLayout.IncidentBoards(geo, plan);
                Assert.AreEqual(g.incidentBoards.Length, placed.Count, g.id + " incident board count");
                for (int i = 0; i < placed.Count; i++)
                {
                    var e = g.incidentBoards[i];
                    string w = $"{g.id} incident board {i}";
                    Near(e.x, placed[i].x, Pos, w + " x");
                    Near(e.y, placed[i].y, Pos, w + " y");
                    Near(e.z, placed[i].z, Pos, w + " z");
                    NearAngle(e.yaw, placed[i].yaw, w + " yaw");
                    n++;
                }
            }
            TestContext.WriteLine($"boards: {n} checked");
        }

        [Test]
        public void BridgesMatchWeb()
        {
            int piers = 0, trusses = 0;
            foreach (var g in Golden().routes)
            {
                var (r, geo) = Load(g.id);
                var natural = new Dictionary<int, float>();
                foreach (var b in g.bridges) foreach (var p in b.piers) natural[Mathf.RoundToInt(p.s * 100f)] = p.natural;
                Func<float, float, float> naturalY = (s, lat) =>
                    natural.TryGetValue(Mathf.RoundToInt(s * 100f), out float v) ? v : float.NaN;
                var plans = TrackLayout.Bridges(geo, r, naturalY);
                Assert.AreEqual(g.bridges.Length, plans.Count, g.id + " bridge count");
                for (int i = 0; i < plans.Count; i++)
                {
                    var e = g.bridges[i];
                    var a = plans[i];
                    string w = $"{g.id} bridge {i}";
                    Assert.AreEqual(e.type, a.type, w + " type");
                    Near(e.depth, a.depth, 1e-5f, w + " deck depth");
                    Near(e.deckLo, a.deckLo, 1e-4f, w + " deck lo");
                    Near(e.deckHi, a.deckHi, 1e-4f, w + " deck hi");
                    Near(e.deckFrom, a.deckFrom, 1e-3f, w + " deck from");
                    Near(e.deckTo, a.deckTo, 1e-3f, w + " deck to");
                    Assert.AreEqual(e.piers.Length, a.piers.Count, w + " pier count");
                    for (int k = 0; k < a.piers.Count; k++) { ItemNear(e.piers[k], a.piers[k], $"{w} pier {k}"); piers++; }
                    Assert.AreEqual(e.trusses.Length, a.trusses.Count, w + " truss count");
                    for (int k = 0; k < a.trusses.Count; k++)
                    {
                        var et = e.trusses[k];
                        var at = a.trusses[k];
                        Near(et.len, at.len, 1e-3f, $"{w} truss {k} length");
                        Assert.AreEqual(et.panels, at.panels, $"{w} truss {k} panels");
                        Near(et.x, at.x, Pos, $"{w} truss {k} x");
                        Near(et.y, at.y, Pos, $"{w} truss {k} y");
                        Near(et.z, at.z, Pos, $"{w} truss {k} z");
                        NearAngle(et.yaw, at.yaw, $"{w} truss {k} yaw");
                        trusses++;
                    }
                }
            }
            Assert.Greater(piers, 0, "piers checked");
            Assert.Greater(trusses, 0, "truss spans checked");
            TestContext.WriteLine($"bridges: {piers} piers, {trusses} truss spans checked");
        }

        [Test]
        public void TunnelsMatchWeb()
        {
            int portals = 0;
            foreach (var g in Golden().routes)
            {
                var (r, geo) = Load(g.id);
                Bore bore = TrackLayout.BoreFor(r.@double);
                Near(g.bore.c, bore.c, 1e-5f, g.id + " bore c");
                Near(g.bore.hw, bore.hw, 1e-5f, g.id + " bore hw");
                Near(g.bore.wall, bore.wall, 1e-5f, g.id + " bore wall");
                Near(g.bore.crown, bore.crown, 1e-5f, g.id + " bore crown");
                float[] prof = TrackLayout.BoreProfile(bore);
                Assert.AreEqual(g.boreProfile.Length * 2, prof.Length, g.id + " bore profile points");
                for (int i = 0; i < g.boreProfile.Length; i++)
                {
                    Near(g.boreProfile[i].lat, prof[i * 2], 2e-4f, $"{g.id} bore profile {i} lat");
                    Near(g.boreProfile[i].y, prof[i * 2 + 1], 2e-4f, $"{g.id} bore profile {i} y");
                }

                // portal headwalls read the hillside: feed back the recorded web ground per slice
                var ground = new Dictionary<long, float>();
                foreach (var t in g.tunnels) foreach (var p in t.portals) foreach (var sl in p.slices)
                    ground[Key(p.s - p.dir * 3f, (sl.la + sl.lb) / 2f)] = sl.ground;
                Func<float, float, float> groundY = (s, lat) =>
                    ground.TryGetValue(Key(s, lat), out float v) ? v : float.NaN;
                var plans = TrackLayout.Tunnels(geo, r, groundY);
                Assert.AreEqual(g.tunnels.Length, plans.Count, g.id + " tunnel count");
                for (int i = 0; i < plans.Count; i++)
                {
                    var e = g.tunnels[i];
                    var a = plans[i];
                    string w = $"{g.id} tunnel {i}";
                    Near(e.tubeFrom, a.tubeFrom, 1e-3f, w + " tube from");
                    Near(e.tubeTo, a.tubeTo, 1e-3f, w + " tube to");
                    Near(e.floorFrom, a.floorFrom, 1e-3f, w + " floor from");
                    Near(e.floorTo, a.floorTo, 1e-3f, w + " floor to");
                    Assert.AreEqual(e.portals.Length, a.portals.Length, w + " portals");
                    for (int k = 0; k < a.portals.Length; k++)
                    {
                        var ep = e.portals[k];
                        var ap = a.portals[k];
                        string wp = $"{w} portal {k}";
                        Assert.AreEqual(ep.dir, ap.dir, wp + " dir");
                        Near(ep.x, ap.x, Pos, wp + " x");
                        Near(ep.y, ap.y, Pos, wp + " y");
                        Near(ep.z, ap.z, Pos, wp + " z");
                        NearAngle(ep.heading, ap.heading, wp + " heading");
                        Near(ep.x0, ap.x0, 1e-5f, wp + " x0");
                        Near(ep.x1, ap.x1, 1e-5f, wp + " x1");
                        Near(ep.topMax, ap.topMax, Pos, wp + " topMax");
                        Assert.AreEqual(ep.slices.Length, ap.slices.Length, wp + " slices");
                        for (int j = 0; j < ap.slices.Length; j++)
                        {
                            Near(ep.slices[j].la, ap.slices[j].la, 2e-4f, $"{wp} slice {j} la");
                            Near(ep.slices[j].lb, ap.slices[j].lb, 2e-4f, $"{wp} slice {j} lb");
                            Near(ep.slices[j].yArch, ap.slices[j].yArch, 2e-3f, $"{wp} slice {j} arch");
                            Near(ep.slices[j].top, ap.slices[j].top, Pos, $"{wp} slice {j} top");
                        }
                        portals++;
                    }
                }
            }
            Assert.Greater(portals, 0, "portals checked");
            TestContext.WriteLine($"tunnels: {portals} portals checked");
        }

        private static long Key(float s, float lat) => (long)Mathf.RoundToInt(s * 10f) * 100000L + Mathf.RoundToInt(lat * 100f) + 50000L;

        /// <summary>Every exported route builds its lines, OHE, signals, boards, bridges and tunnels without error.</summary>
        [Test]
        public void EveryRouteBuildsItsRailway()
        {
            string dir = Path.Combine(Application.dataPath, "_Game", "Data", "Resources", "Routes");
            string[] files = Directory.GetFiles(dir, "net-*.json");
            Assert.AreEqual(104, files.Length, "exported routes");
            int bridges = 0, tunnels = 0, truss = 0, branches = 0;
            foreach (string f in files)
            {
                string id = Path.GetFileNameWithoutExtension(f);
                RouteJson r = RouteLoader.LoadById(id);
                Route geo = RouteLoader.BuildRoute(r);
                var lines = TrackLayout.BuildLines(geo, r);
                Assert.AreEqual("main", lines[0].id, id);
                foreach (var l in lines)
                {
                    Assert.Less(l.from, l.to, $"{id} line {l.id} span");
                    LineSample p = l.Sample((l.from + l.to) / 2f);
                    Assert.IsFalse(float.IsNaN(p.x) || float.IsNaN(p.y) || float.IsNaN(p.z), $"{id} line {l.id} sample");
                    if (l.branch) branches++;
                }
                Assert.Greater(TrackLayout.OheItems(geo, r, lines).Count, 0, id + " OHE");
                Assert.AreEqual(r.signals.Length, TrackLayout.SignalPosts(geo, r).Length, id + " signals");
                TrackLayout.SpeedBoards(geo, r);
                var bp = TrackLayout.Bridges(geo, r);
                bridges += bp.Count;
                foreach (var b in bp) { Assert.Greater(b.piers.Count, 1, id + " piers"); truss += b.trusses.Count; }
                tunnels += TrackLayout.Tunnels(geo, r).Count;
            }
            Assert.AreEqual(132, bridges, "bridges on the network");
            Assert.AreEqual(10, tunnels, "tunnels on the network");
            TestContext.WriteLine($"104 routes: {bridges} bridges ({truss} truss spans), {tunnels} tunnels, {branches} junction branches");
        }
    }
}
