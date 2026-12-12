// TripGoldenTests — the Bharat Network trip (web src/game/network/trip.js) against NetworkTripManager.cs.
// TestData/trip.json is recorded by web/scripts/golden/trip.mjs from the real web modules: the trip clock's
// time of day and "Day N · HH:MM" format, and six trips played step by step (drive = complete the current leg,
// skip = ride it as a passenger; Drive all and Highlights mode, a connecting trip, a one-leg trip).

using System;
using System.Collections.Generic;
using System.IO;
using BharatRailSim.Network;
using NUnit.Framework;
using UnityEngine;

namespace BharatRailSim.Tests
{
    public class TripGoldenTests
    {
        [Serializable] private class Clock { public float clockMin; public string timeOfDay; public string formatted; }

        [Serializable]
        private class Step
        {
            public string action;
            public int index;
            public double clockMin;
            public string timeOfDay;
            public string formatted;
            public bool finished;
            public string currentLeg;
            public List<string> done;
        }

        [Serializable]
        private class Scenario
        {
            public string name;
            public List<string> stops;
            public bool highlights;
            public List<string> legIds;
            public List<string> legHighlights;
            public List<Step> steps;
        }

        [Serializable]
        private class Golden
        {
            public float realAvgKmh;
            public float departMin;
            public List<Clock> clocks;
            public List<Scenario> scenarios;
        }

        private Golden golden;
        private GameObject host;

        [SetUp]
        public void Load()
        {
            string net = Path.Combine(Application.dataPath, "_Game", "Data", "Network", "india-network.json");
            IndiaNetwork.Load(File.ReadAllText(net));
            string path = Path.Combine(Application.dataPath, "Tests", "EditMode", "TestData", "trip.json");
            Assert.IsTrue(File.Exists(path), $"golden file not found: {path} (run web/scripts/golden/trip.mjs)");
            golden = JsonUtility.FromJson<Golden>(File.ReadAllText(path));
            host = new GameObject("TripGoldenTests");
        }

        [TearDown]
        public void Cleanup()
        {
            if (host != null) UnityEngine.Object.DestroyImmediate(host);
        }

        [Test]
        public void Constants_MatchWeb()
        {
            Assert.AreEqual(golden.realAvgKmh, NetworkTripManager.RealAvgKmh, "REAL_AVG_KMH");
            Assert.AreEqual(golden.departMin, NetworkTripManager.DepartMin, "DEPART_MIN");
        }

        [Test]
        public void Clock_TimeOfDayAndFormat_MatchWeb()
        {
            Assert.Greater(golden.clocks.Count, 20);
            foreach (var c in golden.clocks)
            {
                Assert.AreEqual(c.timeOfDay, NetworkTripManager.TimeOfDayAt(c.clockMin), $"timeOfDayAt({c.clockMin})");
                Assert.AreEqual(c.formatted, NetworkTripManager.FormatClock(c.clockMin), $"formatClock({c.clockMin})");
            }
        }

        [Test]
        public void Trips_PlayedStepByStep_MatchWeb()
        {
            Assert.AreEqual(6, golden.scenarios.Count);
            foreach (var s in golden.scenarios)
            {
                var trip = TripPlanner.PlanConnecting(s.stops);
                Assert.IsNotNull(trip, s.name);
                Assert.AreEqual(s.legIds.Count, trip.legs.Count, $"{s.name}: legs");
                for (int i = 0; i < trip.legs.Count; i++)
                {
                    Assert.AreEqual(s.legIds[i], trip.legs[i].routeId, $"{s.name}: leg {i}");
                    Assert.AreEqual(s.legHighlights[i], trip.legs[i].highlight ?? "", $"{s.name}: leg {i} highlight");
                }

                var tm = host.AddComponent<NetworkTripManager>();
                foreach (var step in s.steps)
                {
                    string at = $"{s.name}: {step.action} -> {step.index}";
                    switch (step.action)
                    {
                        case "start":
                            tm.StartTrip(trip, s.highlights);
                            break;
                        case "drive":
                            if (tm.state == TripState.Interlude) tm.NextLeg();
                            tm.CompleteLeg(90f, 600f, 100f);
                            break;
                        case "skip":
                            tm.SkipLeg();
                            break;
                        default:
                            Assert.Fail($"{at}: unknown action");
                            break;
                    }
                    Assert.AreEqual(step.index, tm.NextIndex, $"{at}: index");
                    Assert.AreEqual(step.clockMin, tm.clockMin, 1e-3, $"{at}: clock");
                    Assert.AreEqual(step.timeOfDay, tm.timeOfDay, $"{at}: time of day");
                    Assert.AreEqual(step.formatted, NetworkTripManager.FormatClock(tm.clockMin), $"{at}: formatted");
                    Assert.AreEqual(step.finished, tm.state == TripState.Completed, $"{at}: finished");
                    Assert.AreEqual(step.currentLeg ?? "", tm.UpcomingLeg?.routeId ?? "", $"{at}: current leg");
                    Assert.AreEqual(step.done.Count, tm.legResults.Count, $"{at}: legs done");
                    foreach (var r in tm.legResults)
                    {
                        Assert.Less(r.legIndex, step.done.Count, $"{at}: leg {r.legIndex} done too early");
                        Assert.AreEqual(step.done[r.legIndex], r.skipped ? "skipped" : "driven", $"{at}: leg {r.legIndex}");
                    }

                    // a save taken now resumes to the same place (web: one trip in progress in localStorage)
                    if (!step.finished)
                    {
                        var save = tm.SaveProgress();
                        var back = host.AddComponent<NetworkTripManager>();
                        Assert.IsTrue(back.ResumeTrip(save), $"{at}: resume");
                        Assert.AreEqual(tm.NextIndex, back.NextIndex, $"{at}: resumed index");
                        Assert.AreEqual(tm.clockMin, back.clockMin, 1e-3, $"{at}: resumed clock");
                        Assert.AreEqual(tm.legResults.Count, back.legResults.Count, $"{at}: resumed results");
                        UnityEngine.Object.DestroyImmediate(back);
                    }
                }
                UnityEngine.Object.DestroyImmediate(tm);
            }
        }

        [Test]
        public void Departure_OtherTimesOfDay_StartInThatTime()
        {
            foreach (var key in new[] { "morning", "noon", "evening", "night" })
            {
                float dep = NetworkTripManager.DepartureFor(key);
                Assert.AreEqual(key, NetworkTripManager.TimeOfDayAt(dep), key);
            }
            Assert.AreEqual(NetworkTripManager.DepartMin, NetworkTripManager.DepartureFor("morning"), "the web's 06:00 departure");
        }
    }
}
