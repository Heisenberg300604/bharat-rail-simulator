// MultiTrackTests — MT1-MT4 and the neutral section against web values (TestData/multi-track.json, written by
// web/scripts/golden/multi-track.mjs from the web modules themselves), on every network leg:
// extra running lines and crossovers (TrackLayout), loop reception (Reception), the trains on the extra lines
// and the part of them that stands on a main line (AiTraffic), and the neutral section's place and boards.
// The whole loop with all of it is RecordedRunTests.Run5.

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
    [Serializable] public class MtLine { public string id; public double from, to; public double[] s, offset; }
    [Serializable]
    public class MtPlan
    {
        public double trainLength, rand, lat, xFrom, xTo, limitTo; public bool on; public string lineId, platform; public int side;
        public double[] s, offset;
    }
    [Serializable]
    public class MtTraffic { public string id; public int line, dir; public double length; public double[] t, front, speed, lo, hi; public string[] state; public int[] onMain; }
    [Serializable]
    public class MtRoute
    {
        public string id; public bool hasNeutral; public double neutral, playerFront0; public MtLine[] extraLines, crossovers; public MtPlan[] plans; public MtTraffic[] traffic;
    }
    [Serializable] public class MtBoard { public string kind; public double s; public int dir; }
    [Serializable] public class MtBoards { public double s; public MtBoard[] boards; }
    [Serializable] public class MtFile { public MtRoute[] routes; public MtBoards[] boards; }

    public class MultiTrackTests
    {
        private static MtFile file;
        private static readonly Dictionary<string, RouteJson> loaded = new();

        private static MtFile Data()
        {
            if (file != null) return file;
            ConfigLoader.LoadFromJson(File.ReadAllText(Path.Combine(Application.dataPath, "_Game", "Data", "Config", "game-config.json")));
            file = JsonUtility.FromJson<MtFile>(File.ReadAllText(Path.Combine(Application.dataPath, "Tests/EditMode/TestData/multi-track.json")));
            Assert.Greater(file.routes.Length, 100);
            return file;
        }

        private static RouteJson Load(string id)
        {
            if (!loaded.TryGetValue(id, out var r)) loaded[id] = r = RouteLoader.LoadById(id);
            Assert.IsNotNull(r, id);
            return r;
        }

        private static void Lines(string what, MtLine[] exp, List<TrackLine> got)
        {
            Assert.AreEqual(exp.Length, got.Count, what + " count");
            for (int i = 0; i < exp.Length; i++)
            {
                string at = $"{what} {exp[i].id}";
                Assert.AreEqual(exp[i].id, got[i].id, at);
                Assert.AreEqual(exp[i].from, got[i].from, 2e-3, at + " from"); // the line stores its ends as floats
                Assert.AreEqual(exp[i].to, got[i].to, 2e-3, at + " to");
                for (int k = 0; k < exp[i].s.Length; k++)
                    Assert.AreEqual(exp[i].offset[k], got[i].offsetFn(exp[i].s[k]), 1e-6, $"{at} offset at {exp[i].s[k]}");
            }
        }

        [Test]
        public void ExtraLinesAndCrossovers_EveryLeg_MatchWeb()
        {
            foreach (var e in Data().routes)
            {
                var r = Load(e.id);
                var geo = RouteLoader.BuildRoute(r);
                Lines(e.id + " extra line", e.extraLines, TrackLayout.BuildExtraLines(geo, r));
                Lines(e.id + " crossover", e.crossovers, TrackLayout.BuildCrossovers(geo, r));
            }
        }

        [Test]
        public void Reception_EveryLeg_MatchesWeb()
        {
            int on = 0;
            foreach (var e in Data().routes)
            {
                var r = Load(e.id);
                foreach (var p in e.plans)
                {
                    string at = $"{e.id} train {p.trainLength} m, rand {p.rand}";
                    var input = ConfigLoader.RunInputFor(r, new GameSettings(), 1, 1, null, true, () => p.rand);
                    input.formationLength = p.trainLength;
                    var run = RunSetup.Create(input);
                    Assert.AreEqual(p.on, run.reception != null, at);
                    if (!p.on)
                    {
                        Assert.AreEqual(0, run.PlayerOffsetAt(r.length - 100), at + " stays on the main");
                        continue;
                    }
                    on++;
                    var rec = run.reception;
                    Assert.AreEqual(p.lineId, rec.lineId, at + " line");
                    Assert.AreEqual(p.platform, rec.platform, at + " platform");
                    Assert.AreEqual(p.side, rec.side, at + " side");
                    Assert.AreEqual(p.lat, rec.lat, 1e-6, at + " lat");
                    Assert.AreEqual(p.xFrom, rec.xFrom, 1e-6, at + " xFrom");
                    Assert.AreEqual(p.xTo, rec.xTo, 1e-6, at + " xTo");
                    Assert.AreEqual(p.limitTo, rec.limitTo, 1e-6, at + " limitTo");
                    for (int k = 0; k < p.s.Length; k++)
                        Assert.AreEqual(p.offset[k], run.PlayerOffsetAt(p.s[k]), 1e-6, $"{at} offset at {p.s[k]}");
                    // the limit over the points joins the run's limits
                    Assert.AreEqual(30, RunLoop.SpeedLimitFor(run.runLimits, rec.xFrom + 1, rec.xFrom + 2), at + " limit");
                }
            }
            Assert.Greater(on, 50, "receptions checked");
        }

        [Test]
        public void ExtraLineTraffic_EveryLeg_MatchesWeb()
        {
            int trains = 0;
            foreach (var e in Data().routes)
            {
                if (e.traffic.Length == 0) continue;
                var r = Load(e.id);
                var run = RunSetup.Create(ConfigLoader.RunInputFor(r, new GameSettings(), 1, 1, null, true, () => 1));
                Assert.AreEqual(e.traffic.Length, run.extraAi.Count, e.id + " trains");
                for (int k = 0; k <= 1800; k++)
                {
                    double t = k * 0.5, player = t < 800 ? e.playerFront0 : e.playerFront0 + 60000;
                    if (k % 100 == 0)
                        for (int i = 0; i < e.traffic.Length; i++)
                        {
                            var x = e.traffic[i];
                            var a = run.extraAi[i];
                            int n = k / 100;
                            string at = $"{e.id} {x.id} at {t} s";
                            Assert.AreEqual(x.id, a.id, at);
                            Assert.AreEqual(x.dir, a.dir, at + " dir");
                            Assert.AreEqual(x.length, a.length, 1e-6, at + " length");
                            Assert.AreEqual(x.state[n], a.state, at + " state");
                            Assert.AreEqual(x.front[n], a.front, 1e-5, at + " front");
                            Assert.AreEqual(x.speed[n], a.speed, 1e-6, at + " speed");
                            var line = run.extraLines[a.line];
                            bool on = AiTraffic.MainSpan(a, line.from, line.to, out double lo, out double hi);
                            Assert.AreEqual(x.onMain[n] != 0, on, at + " on a main line");
                            if (on)
                            {
                                Assert.AreEqual(x.lo[n], lo, 1e-5, at + " main span from");
                                Assert.AreEqual(x.hi[n], hi, 1e-5, at + " main span to");
                            }
                        }
                    AiTraffic.Step(run.extraAi, 0.5, t, run.routeLimits, player);
                }
                trains += e.traffic.Length;
            }
            Assert.Greater(trains, 150, "trains checked");
        }

        [Test]
        public void NeutralSection_EveryLeg_MatchesWeb()
        {
            foreach (var e in Data().routes)
            {
                var r = Load(e.id);
                var run = RunSetup.Create(ConfigLoader.RunInputFor(r, new GameSettings(), 1, 1));
                double? s = NeutralSection.Pick(run.geometry, r);
                Assert.AreEqual(e.hasNeutral, s.HasValue, e.id + " has a neutral section");
                if (s.HasValue) Assert.AreEqual(e.neutral, s.Value, 1e-6, e.id + " neutral section");
            }
            foreach (var b in Data().boards)
            {
                var got = NeutralSection.Boards(b.s);
                Assert.AreEqual(b.boards.Length, got.Count);
                for (int i = 0; i < got.Count; i++)
                {
                    Assert.AreEqual(b.boards[i].kind, got[i].kind);
                    Assert.AreEqual(b.boards[i].s, got[i].s, 1e-9);
                    Assert.AreEqual(b.boards[i].dir, got[i].dir);
                }
            }
        }
    }
}
