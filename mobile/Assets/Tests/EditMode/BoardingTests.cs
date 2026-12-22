// BoardingTests — Simulation/Boarding.cs against web simulation/boarding.js (TestData/boarding.json, written by
// web/scripts/golden/boarding.mjs): the halt's timeline, door leaves, who uses which door, where they walk.

using System;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.Tests
{
    [Serializable] public class BdPlatform { public string id; public double[] lat; }
    [Serializable] public class BdPlatforms { public string name; public BdPlatform[] list; }
    [Serializable]
    public class BdState { public string platforms, phase; public double dwell, dwellTimer, alightFrac, boardFrac, openT, openW; public bool completed; public int doors, side; }
    [Serializable] public class BdPart { public double x, y, z, yaw, w, h; }
    [Serializable] public class BdPose { public string id; public double x, open; public int zSign; public bool shown; public BdPart doorway, leaf; }
    [Serializable] public class BdWalker { public int door, k, dir; public bool alight; public double off, rise; }
    [Serializable] public class BdPlan { public int doorCount, max; public double[] rand; public BdWalker[] walkers; }
    [Serializable]
    public class BdWalk { public string id, phase; public double x, openW, openT, px, py, pz, yaw; public int zSign; public BdWalker walker; public bool shown, moving; }
    [Serializable] public class BdFile { public BdPlatforms[] platforms; public BdState[] states; public BdPose[] poses; public BdPlan[] plans; public BdWalk[] walks; }

    public class BoardingTests
    {
        private static BdFile file;

        private static BdFile Data()
        {
            if (file != null) return file;
            ConfigLoader.LoadFromJson(File.ReadAllText(Path.Combine(Application.dataPath, "_Game", "Data", "Config", "game-config.json")));
            return file = JsonUtility.FromJson<BdFile>(File.ReadAllText(Path.Combine(Application.dataPath, "Tests/EditMode/TestData/boarding.json")));
        }

        private static WalkerPlan Plan(BdWalker w) => new WalkerPlan { door = w.door, alight = w.alight, k = w.k, dir = w.dir, off = w.off, rise = w.rise };

        [Test]
        public void HaltTimeline_MatchesWeb()
        {
            var d = Data();
            Assert.Greater(d.states.Length, 100);
            foreach (var e in d.states)
            {
                PlatformDef[] list = null;
                foreach (var p in d.platforms)
                    if (p.name == e.platforms) list = Array.ConvertAll(p.list, x => new PlatformDef { id = x.id, lat = x.lat });
                var cfg = new JourneyConfig { stops = new[] { new JourneyStop { stationId = "x", marker = 100, dwell = (float)e.dwell } } };
                var j = new Journey { state = e.completed ? JourneyState.Completed : JourneyState.Dwell, dwellTimer = e.dwellTimer };
                var b = Boarding.StateOf(j, cfg, _ => list);
                string at = $"{e.platforms} dwell {e.dwell}, {e.dwellTimer} s left{(e.completed ? ", completed" : "")}";
                Assert.AreEqual(e.phase, b.phase.ToString().ToLowerInvariant(), at);
                Assert.AreEqual(e.doors, b.doors, at + " doors");
                Assert.AreEqual(e.side, b.side, at + " side");
                Assert.AreEqual(e.alightFrac, b.alightFrac, 1e-9, at + " alightFrac");
                Assert.AreEqual(e.boardFrac, b.boardFrac, 1e-9, at + " boardFrac");
                Assert.AreEqual(e.openT, b.openT, 1e-9, at + " openT");
                Assert.AreEqual(e.openW, b.openW, 1e-9, at + " openW");
            }
        }

        private static void Part(BdPart e, DoorPart g, string at)
        {
            Assert.AreEqual(e.x, g.x, 1e-9, at + " x");
            Assert.AreEqual(e.y, g.y, 1e-9, at + " y");
            Assert.AreEqual(e.z, g.z, 1e-9, at + " z");
            Assert.AreEqual(e.yaw, g.yaw, 1e-9, at + " yaw");
            Assert.AreEqual(e.w, g.w, 1e-9, at + " w");
            Assert.AreEqual(e.h, g.h, 1e-9, at + " h");
        }

        [Test]
        public void DoorLeaves_EveryCoachType_MatchWeb()
        {
            foreach (var e in Data().poses)
            {
                var door = ConfigLoader.CoachDoors(e.id);
                Assert.IsNotNull(door, e.id);
                var g = Boarding.DoorPose(door, e.x, e.zSign, e.open);
                string at = $"{e.id} x {e.x} side {e.zSign} open {e.open}";
                Assert.AreEqual(e.shown, g.leaf.shown, at);
                if (!e.shown) continue;
                Part(e.doorway, g.doorway, at + " doorway");
                Part(e.leaf, g.leaf, at + " leaf");
            }
        }

        [Test]
        public void Walkers_PlanAndPaths_MatchWeb()
        {
            var d = Data();
            foreach (var p in d.plans)
            {
                int n = 0;
                var got = Boarding.PlanWalkers(p.doorCount, p.max, () => p.rand[n++]);
                string at = $"{p.doorCount} doors, {p.max} people";
                Assert.AreEqual(p.walkers.Length, got.Count, at);
                Assert.AreEqual(p.rand.Length, n, at + ": random numbers drawn");
                for (int i = 0; i < got.Count; i++)
                {
                    var e = p.walkers[i];
                    Assert.AreEqual(e.door, got[i].door, $"{at} walker {i} door");
                    Assert.AreEqual(e.alight, got[i].alight, $"{at} walker {i} alight");
                    Assert.AreEqual(e.k, got[i].k, $"{at} walker {i} k");
                    Assert.AreEqual(e.dir, got[i].dir, $"{at} walker {i} dir");
                    Assert.AreEqual(e.off, got[i].off, 1e-9, $"{at} walker {i} off");
                    Assert.AreEqual(e.rise, got[i].rise, 1e-9, $"{at} walker {i} rise");
                }
            }
            foreach (var e in d.walks)
            {
                var door = ConfigLoader.CoachDoors(e.id);
                var b = new BoardingState { phase = (BoardingPhase)Enum.Parse(typeof(BoardingPhase), e.phase, true), side = 1, openW = e.openW, openT = e.openT };
                bool shown = Boarding.WalkerPose(Plan(e.walker), door, e.x, e.zSign, b, out var g);
                string at = $"{e.id} walker of door {e.walker.door} (alight {e.walker.alight}, k {e.walker.k}) side {e.zSign}, {e.phase} {e.openT} s";
                Assert.AreEqual(e.shown, shown, at);
                if (!shown) continue;
                Assert.AreEqual(e.px, g.x, 1e-9, at + " x");
                Assert.AreEqual(e.py, g.y, 1e-9, at + " y");
                Assert.AreEqual(e.pz, g.z, 1e-9, at + " z");
                Assert.AreEqual(e.yaw, g.yaw, 1e-9, at + " yaw");
                Assert.AreEqual(e.moving, g.moving, at + " moving");
            }
        }
    }
}
