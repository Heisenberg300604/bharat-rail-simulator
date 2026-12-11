// RouteDataTests — every exported Bharat Network route (Resources/Routes/net-*.json) must load and give
// the same numbers as the web game. Expected values come from TestData/route-cases.json, computed by
// web/scripts/export-shared.mjs with the web code itself (buildRoute + route.geometry.sample(s)).
// Samples are compared in raw route numbers (web x/z/heading, y = elevation), NOT through RouteSpace.

using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.Tests
{
    [Serializable]
    public class RouteGoldenFile
    {
        public RouteGoldenCase[] cases;
    }

    [Serializable]
    public class RouteGoldenCase
    {
        public string id;
        public float length;
        public int stationCount;
        public int signalCount;
        public int stopCount;
        public float startDistance;
        public float stopMarker;
        public bool @double;   // JSON key "double"
        public RouteGoldenSample[] samples;
    }

    [Serializable]
    public class RouteGoldenSample
    {
        public float s;
        public float x;
        public float y;
        public float z;
        public float heading;
    }

    [TestFixture]
    public class RouteDataTests
    {
        private const float LengthTol = 0.01f;   // m
        private const float PosTol = 0.05f;      // m (x, z)
        private const float HeightTol = 0.05f;   // m (y)
        private const float HeadingTol = 1e-4f;  // rad
        private const float MarkerTol = 0.001f;  // m (journey numbers are copied, not computed)

        private static RouteGoldenFile LoadCases()
        {
            string path = Path.Combine(Application.dataPath, "Tests", "EditMode", "TestData", "route-cases.json");
            Assert.IsTrue(File.Exists(path), $"Route golden file not found: {path}");
            var file = JsonUtility.FromJson<RouteGoldenFile>(File.ReadAllText(path));
            Assert.IsNotNull(file?.cases, "route-cases.json has no cases");
            Assert.Greater(file.cases.Length, 0, "route-cases.json has no cases");
            return file;
        }

        [Test]
        public void JsonUtility_ReadsVerbatimDoubleField()
        {
            // `@double` is the C# spelling of a field named "double": reflection sees the name without '@'.
            Assert.IsNotNull(typeof(RouteJson).GetField("double"), "RouteJson has no field named 'double'");

            // The C# default is true (web: def.double !== false), so only "false" proves JsonUtility maps the key.
            var single = RouteLoader.Parse("{\"id\":\"t\",\"double\":false}");
            Assert.IsFalse(single.@double, "JsonUtility did not map JSON key 'double' onto RouteJson.@double");
            var dbl = RouteLoader.Parse("{\"id\":\"t\",\"double\":true}");
            Assert.IsTrue(dbl.@double);

            var golden = JsonUtility.FromJson<RouteGoldenCase>("{\"double\":true}");
            Assert.IsTrue(golden.@double, "JsonUtility did not map JSON key 'double' onto RouteGoldenCase.@double");
        }

        [Test]
        public void EveryExportedRoute_MatchesWebNumbers()
        {
            var file = LoadCases();
            var failures = new List<string>();

            float worstLen = 0f, worstXZ = 0f, worstY = 0f, worstHeading = 0f, worstSegStart = 0f;
            string worstXZAt = "-", worstYAt = "-", worstHeadingAt = "-";
            int samplesChecked = 0;

            void Fail(string id, string msg) => failures.Add($"{id}: {msg}");

            foreach (var c in file.cases)
            {
                RouteJson r = RouteLoader.LoadById(c.id);
                if (r == null) { Fail(c.id, "Resources/Routes file did not load"); continue; }
                if (r.id != c.id) Fail(c.id, $"id in file is '{r.id}'");

                Route route;
                try { route = RouteLoader.BuildRoute(r); }
                catch (Exception e) { Fail(c.id, $"BuildRoute threw {e.GetType().Name}: {e.Message}"); continue; }

                // Length
                float dl = Mathf.Abs(route.length - c.length);
                worstLen = Mathf.Max(worstLen, dl);
                if (dl > LengthTol) Fail(c.id, $"route length {route.length} vs web {c.length}");
                if (Mathf.Abs(r.length - c.length) > LengthTol) Fail(c.id, $"JSON length {r.length} vs web {c.length}");

                // Counts and journey numbers
                int stations = r.stations?.Length ?? -1;
                int signals = r.signals?.Length ?? -1;
                int stops = r.journey?.stops?.Length ?? -1;
                if (stations != c.stationCount) Fail(c.id, $"stations {stations} vs web {c.stationCount}");
                if (signals != c.signalCount) Fail(c.id, $"signals {signals} vs web {c.signalCount}");
                if (stops != c.stopCount) Fail(c.id, $"stops {stops} vs web {c.stopCount}");
                if (r.journey == null) Fail(c.id, "no journey");
                else
                {
                    if (Mathf.Abs(r.journey.startDistance - c.startDistance) > MarkerTol)
                        Fail(c.id, $"startDistance {r.journey.startDistance} vs web {c.startDistance}");
                    if (Mathf.Abs(r.journey.stopMarker - c.stopMarker) > MarkerTol)
                        Fail(c.id, $"stopMarker {r.journey.stopMarker} vs web {c.stopMarker}");
                }
                if (r.@double != c.@double) Fail(c.id, $"double {r.@double} vs web {c.@double}");

                // The conversions DrivingScene uses must keep every signal / stop
                if (r.journey != null && r.signals != null && r.stations != null)
                {
                    var jc = RouteLoader.ToJourneyConfig(r);
                    var sig = Signalling.Create(RouteLoader.ToSignalDefs(r), RouteLoader.ToStationDefs(r),
                        jc.stops, jc.destinationId, r.@double, true, 1, 0.35f);
                    if (sig.up.Count + sig.down.Count != c.signalCount)
                        Fail(c.id, $"signalling has {sig.up.Count}+{sig.down.Count} signals vs web {c.signalCount}");
                    if (jc.stops.Length != c.stopCount) Fail(c.id, $"journey config stops {jc.stops.Length}");
                }

                // Segment starts vs the exported web geometry (route.geometry.segments)
                var gsegs = r.geometry?.segments;
                if (gsegs == null || gsegs.Length != route.segments.Length)
                    Fail(c.id, $"geometry.segments {gsegs?.Length ?? -1} vs built {route.segments.Length}");
                else
                {
                    for (int i = 0; i < gsegs.Length; i++)
                    {
                        var a = route.segments[i];
                        var b = gsegs[i];
                        float d = Mathf.Max(Mathf.Abs(a.x0 - b.x0), Mathf.Abs(a.z0 - b.z0));
                        worstSegStart = Mathf.Max(worstSegStart, d);
                        if (d > PosTol || Mathf.Abs(a.h0 - b.h0) > HeadingTol || Mathf.Abs(a.startS - b.startS) > LengthTol
                            || Mathf.Abs(a.curvature - b.curvature) > 1e-7f)
                            Fail(c.id, $"segment {i} start ({a.x0}, {a.z0}, h {a.h0}, s {a.startS}, k {a.curvature}) " +
                                       $"vs web ({b.x0}, {b.z0}, h {b.h0}, s {b.startS}, k {b.curvature})");
                    }
                }

                // Samples: position, elevation, heading
                if (c.samples == null || c.samples.Length == 0) Fail(c.id, "no golden samples");
                else
                {
                    foreach (var p in c.samples)
                    {
                        var q = route.Sample(p.s);
                        samplesChecked++;
                        float dxz = Mathf.Max(Mathf.Abs(q.x - p.x), Mathf.Abs(q.z - p.z));
                        float dy = Mathf.Abs(q.y - p.y);
                        float dh = Mathf.Abs(q.heading - p.heading);
                        if (dxz > worstXZ) { worstXZ = dxz; worstXZAt = $"{c.id} s={p.s:0.#}"; }
                        if (dy > worstY) { worstY = dy; worstYAt = $"{c.id} s={p.s:0.#}"; }
                        if (dh > worstHeading) { worstHeading = dh; worstHeadingAt = $"{c.id} s={p.s:0.#}"; }
                        if (dxz > PosTol)
                            Fail(c.id, $"s={p.s}: x,z ({q.x}, {q.z}) vs web ({p.x}, {p.z})");
                        if (dy > HeightTol)
                            Fail(c.id, $"s={p.s}: y {q.y} vs web {p.y}");
                        if (dh > HeadingTol)
                            Fail(c.id, $"s={p.s}: heading {q.heading} vs web {p.heading}");
                    }
                }
            }

            string report =
                $"[RouteDataTests] {file.cases.Length} routes, {samplesChecked} samples. Worst errors: " +
                $"length {worstLen:0.####} m; x/z {worstXZ:0.#####} m ({worstXZAt}); y {worstY:0.#####} m ({worstYAt}); " +
                $"heading {worstHeading:0.########} rad ({worstHeadingAt}); segment start {worstSegStart:0.#####} m";
            Debug.Log(report);
            TestContext.WriteLine(report);

            if (failures.Count > 0)
            {
                int shown = Mathf.Min(40, failures.Count);
                Assert.Fail($"{failures.Count} route mismatches (first {shown}):\n" +
                            string.Join("\n", failures.GetRange(0, shown)) + "\n" + report);
            }
        }
    }
}
