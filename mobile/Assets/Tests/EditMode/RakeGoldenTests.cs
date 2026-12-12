// RakeGoldenTests - Train/RakeLayout.cs (the C# port of web Train.jsx buildVehicleList) against the lists the
// web code builds (TestData/rake.json, written by web/scripts/golden/rake.mjs: every expected value is computed
// by the web's own config functions, never typed).
//
//   player: every consist x every locomotive (and an unknown consist id) -> loco, coaches, brake van
//   routes: the parked and AI trains of real network legs, for three player consists (the 'contrast' livery)
// Offsets (offset / centerS / offsetFromFront) to 1e-6 m; kind, type, livery, flags, line and order exact;
// spec dimensions to float precision. The FIRST vehicle that differs is reported with expected vs actual.

using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Train;

namespace BharatRailSim.Tests
{
    [Serializable]
    public class RkVehicle
    {
        public string kind, type, loco, livery, owner, line, variantKey;
        public bool slr, isVan, dynamic, reverseHeading;
        public int trainIndex, axles;
        public double offset, centerS, offsetFromFront, length, bogieSpacing, wheelRadius, lodM;
    }
    [Serializable] public class RkPlayer { public string consist, loco; public double firstCoachGap; public RkVehicle[] vehicles; }
    [Serializable] public class RkRoute { public string id, consist; public string[] lineIds; public RkVehicle[] vehicles; }
    [Serializable] public class RkFile { public RkPlayer[] player; public RkRoute[] routes; }

    public class RakeGoldenTests
    {
        private static RkFile file;

        private static RkFile Data()
        {
            if (file != null) return file;
            string cfg = Path.Combine(Application.dataPath, "_Game", "Data", "Config", "game-config.json");
            ConfigLoader.LoadFromJson(File.ReadAllText(cfg));
            string path = Path.Combine(Application.dataPath, "Tests/EditMode/TestData/rake.json");
            file = JsonUtility.FromJson<RkFile>(File.ReadAllText(path));
            return file;
        }

        private static string KindName(VehicleKind k) => k == VehicleKind.Locomotive ? "locomotive" : k == VehicleKind.Coach ? "coach" : "glb";
        private static string OwnerName(RakeOwner o) => o == RakeOwner.Player ? "player" : o == RakeOwner.Ai ? "ai" : "parked";

        private static void Compare(string what, RkVehicle[] exp, List<RakeVehicle> got)
        {
            Assert.AreEqual(exp.Length, got.Count, what + ": vehicle count");
            for (int i = 0; i < exp.Length; i++)
            {
                var e = exp[i];
                var g = got[i];
                string at = $"{what} vehicle {i}";
                Assert.AreEqual(e.kind, KindName(g.spec.kind), at + " kind");
                Assert.AreEqual(e.type, g.spec.type, at + " type");
                Assert.AreEqual(e.loco, g.spec.locoId ?? "", at + " loco");
                Assert.AreEqual(e.livery, g.spec.livery ?? "", at + " livery");
                Assert.AreEqual(e.slr, g.spec.slr, at + " slr");
                Assert.AreEqual(e.isVan, g.spec.isVan, at + " isVan");
                Assert.AreEqual(e.owner, OwnerName(g.owner), at + " owner");
                Assert.AreEqual(e.owner == "player", g.spec.isPlayer, at + " isPlayer");
                Assert.AreEqual(e.owner == "ai", g.spec.isAi, at + " isAi");
                Assert.AreEqual(!e.dynamic, g.spec.parked, at + " parked");
                Assert.AreEqual(e.line, g.line, at + " line");
                Assert.AreEqual(e.dynamic, g.dynamic, at + " dynamic");
                Assert.AreEqual(e.reverseHeading, g.reverseHeading, at + " reverseHeading");
                Assert.AreEqual(e.trainIndex, g.trainIndex, at + " trainIndex");
                Assert.AreEqual(e.offset, g.offset, 1e-6, at + " offset");
                Assert.AreEqual(e.centerS, g.centerS, 1e-6, at + " centerS");
                Assert.AreEqual(e.offsetFromFront, g.offsetFromFront, 1e-6, at + " offsetFromFront");
                Assert.AreEqual(e.length, g.spec.length, 1e-5, at + " length");
                Assert.AreEqual(e.bogieSpacing, g.spec.bogieSpacing, 1e-5, at + " bogieSpacing");
                Assert.AreEqual(e.wheelRadius, g.spec.wheelRadius, 1e-6, at + " wheelRadius");
                Assert.AreEqual(e.axles, g.spec.axleOffsets.Length, at + " axles per bogie");
                Assert.AreEqual(e.variantKey, g.variantKey ?? "", at + " variantKey");
                Assert.AreEqual(e.lodM, g.lodM, 1e-4, at + " lodM");
                // the rear of each train is marked (C# only: the web finds it when it places the tail lamp)
                bool last = i == exp.Length - 1 || exp[i + 1].owner != e.owner || exp[i + 1].trainIndex != e.trainIndex;
                Assert.AreEqual(last, g.spec.lastVehicle, at + " lastVehicle");
            }
        }

        [Test]
        public void PlayerTrain_EveryConsistAndLoco_MatchesWeb()
        {
            var d = Data();
            Assert.Greater(d.player.Length, 0);
            foreach (var p in d.player)
            {
                var list = new List<RakeVehicle>();
                RakeLayout.AddPlayer(list, p.consist, p.loco);
                Compare($"player {p.consist}/{p.loco}", p.vehicles, list);
                Assert.AreEqual(p.firstCoachGap, RakeLayout.FirstCoachGap(p.loco, ConfigLoader.ConsistFor(p.consist).type), 1e-9,
                    $"firstCoachGap {p.consist}/{p.loco}");
            }
        }

        [Test]
        public void ParkedAndAiTrains_RealLegs_MatchWeb()
        {
            var d = Data();
            Assert.Greater(d.routes.Length, 0);
            foreach (var rt in d.routes)
            {
                RouteJson r = RouteLoader.LoadById(rt.id);
                Assert.IsNotNull(r, rt.id);
                var list = new List<RakeVehicle>();
                RakeLayout.AddParked(list, r.parkedTrains, rt.consist, new HashSet<string>(rt.lineIds));
                RakeLayout.AddAi(list, r.aiTrains, r.@double);
                Compare($"{rt.id} ({rt.consist})", rt.vehicles, list);
            }
        }

        [Test]
        public void ParkedTrains_LineIdsMatchTheBuiltLines()
        {
            // the yard lines the C# track builds have the ids the web's lines have (a parked train finds its line)
            var d = Data();
            foreach (var rt in d.routes)
            {
                RouteJson r = RouteLoader.LoadById(rt.id);
                var lines = BharatRailSim.World.TrackLayout.BuildLines(RouteLoader.BuildRoute(r), r);
                var ids = new List<string>();
                foreach (var l in lines) ids.Add(l.id);
                CollectionAssert.AreEqual(rt.lineIds, ids, rt.id + " line ids");
            }
        }

        [Test]
        public void WholeList_IsPlayerThenParkedThenAi()
        {
            var d = Data();
            var rt = d.routes[0];
            RouteJson r = RouteLoader.LoadById(rt.id);
            var all = RakeLayout.Build(rt.consist, "wap7", r, new HashSet<string>(rt.lineIds));
            var player = new List<RakeVehicle>();
            RakeLayout.AddPlayer(player, rt.consist, "wap7");
            Assert.AreEqual(player.Count + rt.vehicles.Length, all.Count);
            for (int i = 0; i < all.Count; i++)
                Assert.AreEqual(i < player.Count ? RakeOwner.Player : rt.vehicles[i - player.Count].owner == "ai" ? RakeOwner.Ai : RakeOwner.Parked,
                    all[i].owner, "owner of vehicle " + i);
        }
    }
}
