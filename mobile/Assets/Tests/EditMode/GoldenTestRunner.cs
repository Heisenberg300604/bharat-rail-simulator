// GoldenTestRunner — loads shared/golden-tests/*.json and validates C# simulation output.
// Unity Test Framework (EditMode): run via Unity > Window > General > Test Runner.
//
// Each golden test case specifies input parameters and expected outputs.
// The C# simulation must match the JS output within tolerance.

using System;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Simulation;

namespace BharatRailSim.Tests
{
    // ── JSON data classes (matches export-shared.mjs output) ──

    [Serializable] public class GoldenFile<T> { public T[] cases; }

    // Physics
    [Serializable]
    public class PhysicsCase
    {
        public string name;
        public PhysicsInput input;
        public PhysicsExpected expected;
    }
    [Serializable]
    public class PhysicsInput
    {
        public float speedMps;
        public float lever;
        public float brakeHandle;
        public float bp;
        public float bc;
        public float dt;
        public bool emergency;
        public SpeedLimitInput[] limits;
        public float rear;
        public float front;
    }
    [Serializable]
    public class SpeedLimitInput
    {
        public float from;
        public float to;
        public float kmh;
    }
    [Serializable]
    public class PhysicsExpected
    {
        public float speedMps = -1;
        public float routeDistanceDelta = float.NaN;
        public SpeedLossRange speedLossKmh;
        public float speedKmhMin = -1;
        public float speedLimitKmh = float.NaN;
    }
    [Serializable]
    public class SpeedLossRange
    {
        public float min;
        public float max;
    }

    // Kavach and VCD: replaced by web-computed timelines and call sequences in
    // ProtectionGoldenTests.cs (kavach-run-cases.json, vcd-run-cases.json).

    // Horn
    [Serializable]
    public class HornCase
    {
        public string name;
        public HornInput input;
        public HornExpected expected;
    }
    [Serializable]
    public class HornInput
    {
        public float blastDuration;
        public float[] sequence;
        public float[] gaps;
    }
    [Serializable]
    public class HornExpected
    {
        public string symbol;
        public string code;
        public string meaning;
    }

    // ── Test runner ──

    [TestFixture]
    public class GoldenTestRunner
    {
        private static string TestDataPath =>
            Path.Combine(Application.dataPath, "Tests", "EditMode", "TestData");

        private static T LoadGolden<T>(string filename)
        {
            string path = Path.Combine(TestDataPath, filename);
            Assert.IsTrue(File.Exists(path), $"Golden test file not found: {path}");
            string json = File.ReadAllText(path);
            return JsonUtility.FromJson<T>(json);
        }

        // ── WAP-7 + LHB config for physics tests: the web game's real figures ──
        // Read from Data/Config/game-config.json (exported from web gameConfig.js), never typed here.
        private static TrainConfig DefaultWap7Config()
        {
            string path = Path.Combine(Application.dataPath, "_Game", "Data", "Config", "game-config.json");
            BharatRailSim.Core.ConfigLoader.LoadFromJson(File.ReadAllText(path));
            return BharatRailSim.Core.ConfigLoader.TrainConfigFor("wap7", "red");
        }

        // ══════════════════════ PHYSICS TESTS ══════════════════════

        [Test]
        public void Physics_StationaryWithBrakes()
        {
            var file = LoadGolden<GoldenFile<PhysicsCase>>("physics-cases.json");
            var c = file.cases[0]; // stationary train stays stationary with brakes on
            Assert.AreEqual("stationary train stays stationary with brakes on", c.name);

            var cfg = DefaultWap7Config();
            var train = TrainSimulation.CreateState(5000f, 0f, 10000f, 8, cfg);
            train.speedMps = c.input.speedMps;
            train.lever = c.input.lever;
            train.brakeHandle = c.input.brakeHandle;
            train.bp = c.input.bp;
            train.bc = c.input.bc;
            float sBefore = train.routeDistance;

            TrainSimulation.StepTrain(train, default, c.input.dt, cfg);

            Assert.AreEqual(c.expected.speedMps, train.speedMps, 1e-6f,
                $"{c.name}: speed should be {c.expected.speedMps}");
            Assert.AreEqual(c.expected.routeDistanceDelta, train.routeDistance - sBefore, 1e-6f,
                $"{c.name}: distance delta should be {c.expected.routeDistanceDelta}");
        }

        [Test]
        public void Physics_CoastingLosesSpeed()
        {
            var file = LoadGolden<GoldenFile<PhysicsCase>>("physics-cases.json");
            var c = file.cases[1]; // coasting at 110 km/h loses speed slowly

            var cfg = DefaultWap7Config();
            var train = TrainSimulation.CreateState(5000f, 0f, 100000f, 8, cfg);
            train.speedMps = c.input.speedMps;
            train.lever = c.input.lever;
            train.brakeHandle = c.input.brakeHandle;
            train.bp = c.input.bp;
            train.bc = c.input.bc;

            // Step many small steps (fixed timestep)
            float remaining = c.input.dt;
            float step = 1f / 60f;
            while (remaining > 0f)
            {
                float dt = Mathf.Min(step, remaining);
                TrainSimulation.StepTrain(train, default, dt, cfg);
                remaining -= dt;
            }

            float lossKmh = (c.input.speedMps - train.speedMps) * 3.6f;
            Assert.Greater(lossKmh, c.expected.speedLossKmh.min,
                $"{c.name}: loss {lossKmh:F3} should be > {c.expected.speedLossKmh.min}");
            Assert.Less(lossKmh, c.expected.speedLossKmh.max,
                $"{c.name}: loss {lossKmh:F3} should be < {c.expected.speedLossKmh.max}");
        }

        [Test]
        public void Physics_EmergencyBrakeStillFast()
        {
            var file = LoadGolden<GoldenFile<PhysicsCase>>("physics-cases.json");
            var c = file.cases[2]; // emergency brake at 100 km/h: speed still > 97 after 1 second

            var cfg = DefaultWap7Config();
            var train = TrainSimulation.CreateState(5000f, 0f, 100000f, 8, cfg);
            train.speedMps = c.input.speedMps;
            train.emergency = c.input.emergency;
            train.brakeHandle = 0f;
            train.bp = 5f;
            train.bc = 0f;

            float remaining = c.input.dt;
            float step = 1f / 60f;
            while (remaining > 0f)
            {
                float dt = Mathf.Min(step, remaining);
                TrainSimulation.StepTrain(train, default, dt, cfg);
                remaining -= dt;
            }

            float kmh = train.speedMps * 3.6f;
            Assert.GreaterOrEqual(kmh, c.expected.speedKmhMin,
                $"{c.name}: speed {kmh:F1} should be >= {c.expected.speedKmhMin}");
        }

        [Test]
        public void Physics_SpeedLimitRearInZone()
        {
            var file = LoadGolden<GoldenFile<PhysicsCase>>("physics-cases.json");
            var c = file.cases[3]; // rear at 800, front at 1013 in 30 zone returns 30

            var limits = new SpeedLimit[c.input.limits.Length];
            for (int i = 0; i < limits.Length; i++)
            {
                limits[i] = new SpeedLimit
                {
                    from = c.input.limits[i].from,
                    to = c.input.limits[i].to,
                    kmh = c.input.limits[i].kmh
                };
            }

            float result = TrainSimulation.SpeedLimitFor(limits, c.input.rear, c.input.front);
            Assert.AreEqual(c.expected.speedLimitKmh, result, 1e-6f, c.name);
        }

        [Test]
        public void Physics_SpeedLimitRearCleared()
        {
            var file = LoadGolden<GoldenFile<PhysicsCase>>("physics-cases.json");
            var c = file.cases[4]; // rear at 950, front at 1163 returns 110

            var limits = new SpeedLimit[c.input.limits.Length];
            for (int i = 0; i < limits.Length; i++)
            {
                limits[i] = new SpeedLimit
                {
                    from = c.input.limits[i].from,
                    to = c.input.limits[i].to,
                    kmh = c.input.limits[i].kmh
                };
            }

            float result = TrainSimulation.SpeedLimitFor(limits, c.input.rear, c.input.front);
            Assert.AreEqual(c.expected.speedLimitKmh, result, 1e-6f, c.name);
        }

        // ══════════════════════ HORN TESTS ══════════════════════

        [Test]
        public void Horn_BlastSymbols()
        {
            var file = LoadGolden<GoldenFile<HornCase>>("horn-cases.json");
            // Cases 0-2 are single blast symbol tests
            for (int i = 0; i < 3; i++)
            {
                var c = file.cases[i];
                string symbol = HornReader.BlastSymbol(c.input.blastDuration);
                Assert.AreEqual(c.expected.symbol, symbol, c.name);
            }
        }

        [Test]
        public void Horn_TwoShorts()
        {
            var file = LoadGolden<GoldenFile<HornCase>>("horn-cases.json");
            var c = file.cases[3]; // two shorts = "o o"

            var reader = new HornReader();
            string result = null;
            float step = 1f / 60f;

            // Simulate: blast 1, gap, blast 2, silence until code fires
            SimulateHornSequence(reader, c.input.sequence, c.input.gaps, step, out result);

            Assert.AreEqual(c.expected.code, result, c.name);
            string meaning = HornCodeMeaning.Get(result);
            Assert.AreEqual(c.expected.meaning, meaning, $"{c.name}: meaning");
        }

        [Test]
        public void Horn_TwoLongs()
        {
            var file = LoadGolden<GoldenFile<HornCase>>("horn-cases.json");
            var c = file.cases[4]; // two longs = "-- --"

            var reader = new HornReader();
            string result = null;
            float step = 1f / 60f;

            SimulateHornSequence(reader, c.input.sequence, c.input.gaps, step, out result);

            Assert.AreEqual(c.expected.code, result, c.name);
            string meaning = HornCodeMeaning.Get(result);
            Assert.AreEqual(c.expected.meaning, meaning, $"{c.name}: meaning");
        }

        private static void SimulateHornSequence(HornReader reader,
            float[] blasts, float[] gaps, float step, out string result)
        {
            result = null;
            for (int b = 0; b < blasts.Length; b++)
            {
                // Horn down for blast duration
                float t = 0f;
                while (t < blasts[b])
                {
                    string r = reader.Update(true, step);
                    if (r != null) result = r;
                    t += step;
                }
                // Horn up for gap (or final silence)
                float gapDur = b < gaps.Length ? gaps[b] : 2f; // 2s > Gap threshold
                t = 0f;
                while (t < gapDur)
                {
                    string r = reader.Update(false, step);
                    if (r != null) result = r;
                    t += step;
                }
            }
        }
    }
}
