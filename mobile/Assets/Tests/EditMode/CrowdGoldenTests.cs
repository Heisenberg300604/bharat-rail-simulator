// CrowdGoldenTests — World/CrowdPlan.cs against the web's crowds. Expected values: TestData/crowd.json, written by
// web/scripts/golden/crowd.mjs, which runs stationPeopleV2 / tracksidePeople cut out of the web's Crowds.jsx.

using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.World;

namespace BharatRailSim.Tests
{
    [Serializable]
    public class CwPerson
    {
        public double x, y, z, yaw, phase, speed, range, light, scale;
        public int anim, top, bottom, skin, sari, headLoad, bag, hair, beard, garment;
    }
    [Serializable] public class CwStation { public string route, station; public int index; public double density; public CwPerson[] people; }
    [Serializable] public class CwTrackside { public string route; public double density; public float[] kidSpots; public CwPerson[] people; }
    [Serializable] public class CwFile { public double platformTop; public CwStation[] stations; public CwTrackside[] trackside; }

    [TestFixture]
    public class CrowdGoldenTests
    {
        private static CwFile file;
        private static CwFile Golden() => file ??= JsonUtility.FromJson<CwFile>(File.ReadAllText(Path.Combine(Application.dataPath, "Tests", "EditMode", "TestData", "crowd.json")));
        private static string RouteText(string id) => File.ReadAllText(Path.Combine(Application.dataPath, "_Game", "Data", "Resources", "Routes", id + ".json"));

        private static void Compare(string w, CwPerson[] web, List<CrowdPerson> cs, double tol)
        {
            for (int i = 0; i < Math.Min(web.Length, cs.Count); i++)
            {
                var a = web[i];
                var b = cs[i];
                string p = $"{w} person {i}";
                Assert.AreEqual(a.x, b.x, tol, p + " x");
                Assert.AreEqual(a.y, b.y, tol, p + " y");
                Assert.AreEqual(a.z, b.z, tol, p + " z");
                Assert.AreEqual(a.yaw, b.yaw, 1e-6, p + " yaw");
                Assert.AreEqual(a.phase, b.phase, 1e-9, p + " phase");
                Assert.AreEqual(a.speed, b.speed, 1e-9, p + " speed");
                Assert.AreEqual(a.range, b.range, tol, p + " range");
                Assert.AreEqual(a.light, b.light, 1e-9, p + " light");
                Assert.AreEqual(a.scale, b.scale, 1e-9, p + " scale");
                Assert.AreEqual((a.anim, a.top, a.bottom, a.skin), (b.anim, b.top, b.bottom, b.skin), p + " pose and colours");
                Assert.AreEqual((a.sari != 0, a.headLoad != 0, a.bag != 0), (b.sari, b.headLoad, b.bag), p + " what they carry");
                Assert.AreEqual((a.hair, a.beard, a.garment), (b.hair, b.beard, b.garment), p + " style");
            }
            Assert.AreEqual(web.Length, cs.Count, w + ": people");
        }

        [Test]
        public void StationCrowds_MatchWeb()
        {
            int people = 0;
            foreach (var g in Golden().stations)
            {
                string text = RouteText(g.route);
                var r = JsonUtility.FromJson<RouteJson>(text);
                var ex = JsonUtility.FromJson<StationExtrasFile>(text);
                var st = StationInput.From(r.stations[g.index], ex.stations[g.index]);
                Assert.AreEqual(g.station, st.id);
                var list = CrowdPlan.Station(st, StationPlan.BuildReal(st).floor, g.density, (uint)(100 + g.index), r.@double);
                Compare($"{g.route} {g.station} density {g.density}", g.people, list, 2e-3);
                people += list.Count;
            }
            Assert.Greater(people, 5000);
        }

        [Test]
        public void TracksideChildren_MatchWeb()
        {
            foreach (var g in Golden().trackside)
            {
                var kids = new List<float>();
                var list = CrowdPlan.Trackside(new SceneryWorld(RouteText(g.route)), g.density, kids);
                Compare($"{g.route} beside the line, density {g.density}", g.people, list, 1e-5);
                Assert.AreEqual(g.kidSpots, kids.ToArray(), g.route + ": kid spots");
            }
        }
    }
}
