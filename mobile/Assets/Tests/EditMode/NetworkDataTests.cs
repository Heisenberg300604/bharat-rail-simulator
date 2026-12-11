// NetworkDataTests — the exported Bharat Network (Data/Network/india-network.json) and the C# planner.
// Expected plans below were computed by the web's planTrip (web/src/game/network/planner.js) on
// 2026-12-11 with node; they are the web's answer, not hand-derived.

using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Network;

namespace BharatRailSim.Tests
{
    public class NetworkDataTests
    {
        private static string DataPath(params string[] parts)
        {
            var all = new string[parts.Length + 2];
            all[0] = Application.dataPath;
            all[1] = "_Game";
            parts.CopyTo(all, 2);
            return Path.Combine(all);
        }

        [SetUp]
        public void LoadNetwork()
        {
            string path = DataPath("Data", "Network", "india-network.json");
            Assert.IsTrue(File.Exists(path), $"network file not found: {path}");
            IndiaNetwork.Load(File.ReadAllText(path));
            Assert.IsTrue(IndiaNetwork.IsLoaded);
        }

        [Test]
        public void Network_HasExpectedSize()
        {
            Assert.AreEqual(49, IndiaNetwork.AllHubs().Length, "hubs");
            Assert.AreEqual(52, IndiaNetwork.AllLegs().Length, "legs");
            Assert.AreEqual(7, IndiaNetwork.AllCorridors().Length, "corridors");
            Assert.AreEqual(new[] { "NDLS", "MAS" }, IndiaNetwork.DefaultTrip);
            Assert.IsNotNull(IndiaNetwork.Map);
            Assert.AreEqual(49, IndiaNetwork.Map.hubs.Length, "map hubs");
        }

        [Test]
        public void EveryLeg_JoinsHubs_AndHasRouteFilesBothWays()
        {
            foreach (var leg in IndiaNetwork.AllLegs())
            {
                Assert.IsNotNull(IndiaNetwork.GetHub(leg.from), $"{leg.id}: unknown hub {leg.from}");
                Assert.IsNotNull(IndiaNetwork.GetHub(leg.to), $"{leg.id}: unknown hub {leg.to}");
                Assert.AreEqual($"net-{leg.from}-{leg.to}".ToLowerInvariant(), leg.routeId);
                Assert.AreEqual($"net-{leg.to}-{leg.from}".ToLowerInvariant(), leg.reverseRouteId);
                foreach (var id in new[] { leg.routeId, leg.reverseRouteId })
                {
                    string file = DataPath("Data", "Resources", "Routes", id + ".json");
                    Assert.IsTrue(File.Exists(file), $"{leg.id}: missing route file {file}");
                }
            }
        }

        [Test]
        public void Lookups_ReturnTheRouteForTheDirectionOfTravel()
        {
            var leg = IndiaNetwork.GetLeg("NDLS-AGC");
            Assert.IsNotNull(leg);
            Assert.AreSame(leg, IndiaNetwork.GetLeg("AGC", "NDLS"));
            Assert.AreSame(leg, IndiaNetwork.GetLeg("AGC-NDLS"));
            Assert.AreSame(leg, IndiaNetwork.GetLeg("net-agc-ndls"));
            Assert.AreEqual("net-ndls-agc", IndiaNetwork.RouteIdFor("NDLS", "AGC"));
            Assert.AreEqual("net-agc-ndls", IndiaNetwork.RouteIdFor("AGC", "NDLS"));
            Assert.AreEqual("net-ndls-agc", IndiaNetwork.ResolveRouteId("NDLS-AGC"));
            Assert.AreEqual("net-agc-ndls", IndiaNetwork.ResolveRouteId("AGC-NDLS"));
            Assert.AreEqual("net-ndls-agc", IndiaNetwork.ResolveRouteId("net-ndls-agc"));
            Assert.IsNull(IndiaNetwork.ResolveRouteId("NDLS-MAS"), "not adjacent");
            Assert.IsNull(IndiaNetwork.ResolveRouteId("net-xxx-yyy"));
            Assert.IsTrue(IndiaNetwork.TryParseRouteId("net-ndls-agc", out var f, out var t));
            Assert.AreEqual("NDLS", f);
            Assert.AreEqual("AGC", t);
        }

        // Computed by the web's planTrip(NETWORK, from, to) on 2026-12-11: the leg route ids in order.
        private static readonly string[] WebNdlsToMas =
        {
            "net-ndls-agc", "net-agc-vglj", "net-vglj-bpl", "net-bpl-et", "net-et-ngp",
            "net-ngp-bpq", "net-bpq-kzj", "net-kzj-bza", "net-bza-gdr", "net-gdr-mas",
        };
        private static readonly string[] WebMasToNdls =
        {
            "net-mas-gdr", "net-gdr-bza", "net-bza-kzj", "net-kzj-bpq", "net-bpq-ngp",
            "net-ngp-et", "net-et-bpl", "net-bpl-vglj", "net-vglj-agc", "net-agc-ndls",
        };
        private static readonly string[] WebHwhToCsmt =
        {
            "net-hwh-kgp", "net-kgp-tata", "net-tata-jsg", "net-jsg-bsp", "net-bsp-r", "net-r-ngp",
            "net-ngp-bsl", "net-bsl-mmr", "net-mmr-igp", "net-igp-kyn", "net-kyn-csmt",
        };

        private static void AssertPlan(string from, string to, string[] webRouteIds)
        {
            var trip = TripPlanner.Plan(from, to);
            Assert.IsNotNull(trip, $"{from}->{to}: no plan");
            var got = new string[trip.legs.Count];
            for (int i = 0; i < got.Length; i++) got[i] = trip.legs[i].routeId;
            Assert.AreEqual(webRouteIds, got, $"{from}->{to}: leg sequence differs from the web's");

            // Path validity: contiguous hubs, every leg a real network leg, route id for the direction of travel.
            Assert.AreEqual(from, trip.legs[0].fromHub);
            Assert.AreEqual(to, trip.legs[trip.legs.Count - 1].toHub);
            for (int i = 0; i < trip.legs.Count; i++)
            {
                var l = trip.legs[i];
                if (i > 0) Assert.AreEqual(trip.legs[i - 1].toHub, l.fromHub, $"leg {i} not contiguous");
                Assert.AreEqual(IndiaNetwork.RouteIdFor(l.fromHub, l.toHub), l.routeId);
                Assert.AreEqual(l.leg.minutes, l.minutes, $"{l.routeId}: minutes differ from the exported web value");
                Assert.AreEqual(l.leg.lengthM / 1000f, l.gameKm, 1e-3f, $"{l.routeId}: game length");
            }
        }

        [Test]
        public void Planner_NdlsToMas_MatchesWeb()
        {
            AssertPlan("NDLS", "MAS", WebNdlsToMas);
            var trip = TripPlanner.Plan("NDLS", "MAS");
            // web: realKm 2181, gameKm 219.1, minutes 210
            Assert.AreEqual(2181, trip.realKm);
            Assert.AreEqual(219.1f, trip.gameKm, 1e-3f);
            Assert.AreEqual(210f, trip.minutes);
            // web highlights: Leaving first, ghats in the middle, Arriving last
            Assert.AreEqual("Leaving New Delhi", trip.legs[0].highlight);
            Assert.AreEqual("Budni ghat", trip.legs[3].highlight);
            Assert.AreEqual("Dharakhoh-Maramjhiri ghat", trip.legs[4].highlight);
            Assert.AreEqual("Arriving at Chennai Central", trip.legs[9].highlight);
            Assert.IsFalse(trip.legs[1].isHighlight);
        }

        [Test]
        public void Planner_DefaultTrip_IsThePlannedTrip()
        {
            var d = IndiaNetwork.DefaultTrip;
            AssertPlan(d[0], d[1], WebNdlsToMas);
        }

        [Test]
        public void Planner_ReverseAndOtherTrips_MatchWeb()
        {
            AssertPlan("MAS", "NDLS", WebMasToNdls);
            AssertPlan("HWH", "CSMT", WebHwhToCsmt);
        }

        [Test]
        public void Planner_RejectsSameAndUnknownHubs()
        {
            Assert.IsNull(TripPlanner.Plan("NDLS", "NDLS"));
            Assert.IsNull(TripPlanner.Plan("NDLS", "NOPE"));
        }

        [Test]
        public void Planner_ConnectingTrip_ViaStop()
        {
            var trip = TripPlanner.PlanConnecting(new[] { "NDLS", "BPL", "MAS" });
            Assert.IsNotNull(trip);
            Assert.AreEqual(WebNdlsToMas.Length, trip.legs.Count);
            Assert.AreEqual("Connect at Bhopal Jn", trip.legs[2].highlight); // web: planConnectingTrip(['NDLS','BPL','MAS'])
            Assert.AreEqual("BPL", trip.legs[3].viaHub);
            Assert.AreEqual("NDLS-BPL-MAS", trip.Key);
        }

        [Test]
        public void TripManager_SaveAndResume_RoundTrips()
        {
            var go = new GameObject("trip-test");
            try
            {
                var tm = go.AddComponent<NetworkTripManager>();
                var trip = TripPlanner.Plan("NDLS", "MAS");
                tm.StartTrip(trip);
                Assert.AreEqual("net-ndls-agc", tm.CurrentRouteId);
                Assert.AreEqual(NetworkTripManager.DepartMin, tm.clockMin);

                tm.CompleteLeg(90f, 1000f, 50f);
                Assert.AreEqual(TripState.Interlude, tm.state);
                Assert.AreEqual(NetworkTripManager.DepartMin + 195f / 62f * 60f, tm.clockMin, 1e-3f);
                tm.NextLeg();
                Assert.AreEqual("net-agc-vglj", tm.CurrentRouteId);
                tm.SkipLeg(); // skips the leg being driven
                Assert.AreEqual(TripState.Interlude, tm.state);
                Assert.AreEqual(1, tm.currentLegIndex);

                var save = tm.SaveProgress();
                Assert.AreEqual("NDLS-MAS", save.tripId);
                Assert.AreEqual(2, save.currentLeg);
                string json = JsonUtility.ToJson(save);
                var loaded = JsonUtility.FromJson<NetworkSaveData>(json);

                var tm2 = go.AddComponent<NetworkTripManager>();
                Assert.IsTrue(tm2.ResumeTrip(loaded));
                Assert.AreEqual(TripState.Interlude, tm2.state);
                Assert.AreEqual(2, tm2.legResults.Count);
                Assert.IsTrue(tm2.legResults[1].skipped);
                Assert.AreEqual(tm.clockMin, tm2.clockMin, 1e-3f);
                tm2.NextLeg();
                Assert.AreEqual("net-vglj-bpl", tm2.CurrentRouteId);
            }
            finally
            {
                Object.DestroyImmediate(go);
            }
        }
    }
}
