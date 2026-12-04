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

    // Kavach
    [Serializable]
    public class KavachCase
    {
        public string name;
        public KavachInput input;
        public KavachExpected expected;
    }
    [Serializable]
    public class KavachInput
    {
        public float speedMps;
        public float lineLimitKmh;
        public float permittedKmh;
        public float passedRedBy;
    }
    [Serializable]
    public class KavachExpected
    {
        public string state;
        public float brakeDemand = -1;
        public bool emergency;
    }

    // VCD
    [Serializable]
    public class VcdCase
    {
        public string name;
        public VcdInput input;
        public VcdExpected expected;
    }
    [Serializable]
    public class VcdInput
    {
        public string phase;
        public float timer;
        public float warnT;
        public float speedKmh;
        public bool ack;
        public float dt;
    }
    [Serializable]
    public class VcdExpected
    {
        public string phase;
        public float timerDelta = float.NaN;
        public string @event;
        public float timer = float.NaN;
    }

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

        // ── Default WAP-7 config for physics tests ──
        private static TrainConfig DefaultWap7Config()
        {
            return new TrainConfig
            {
                startingTE_kN = 322f,
                power_kW = 4500f,
                regenMax_kN = 260f,
                regenFadeBelowKmh = 10f,
                locoMaxKmh = 140f,
                loco = new TrainConfig.LocoMassConfig { massT = 123f, rotFactor = 1.1f },
                coach = new TrainConfig.CoachMassConfig { massT = 50f, rotFactor = 1.04f },
                leverRate = 1f,
                teRamp_kNps = 100f,
                brakeHandleRate = 1f,
                bpNormal = 5f,
                bpMinReduction = 4.75f,
                bpFullService = 3.4f,
                bpChargeRate = 0.15f,
                bpServiceRate = 0.5f,
                bpEmergencyRate = 2f,
                bpAlarmVentRate = 0.5f,
                tractionCutBp = 4.75f,
                bcPerBpDrop = 2.5f,
                bcServiceMax = 3.8f,
                bcEmergencyMax = 5f,
                signalTau = 1.2f,
                bcApplyTau = 0.4f,
                bcReleaseTau = 0.6f,
                decelAtEmergency = 0.9f,
                locoRes = new float[] { 1.6f, 0.009f, 0.000154f },
                coachRes = new float[] { 0.8f, 0.006f, 0.00011f },
                startResLoco_kgpt = 6f,
                startResCoach_kgpt = 4f,
                curveRes_kgpt_R = 700f,
                directionChangeMaxSpeed = 0.5f,
                stopSnapSpeed = 0.05f,
                bankerMassT = 0f
            };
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

        // ══════════════════════ KAVACH TESTS ══════════════════════

        private KavachData RunKavachCase(KavachInput input, float permittedKmh)
        {
            var k = Kavach.Create();
            // Pre-set the permitted speed (simulates what Update computes from limits)
            k.permittedKmh = permittedKmh;

            var ctx = new KavachContext
            {
                speedMps = input.speedMps,
                lineLimitKmh = input.lineLimitKmh,
                passedRedBy = input.passedRedBy
            };
            Kavach.Update(k, ctx);
            return k;
        }

        [Test]
        public void Kavach_Normal()
        {
            var file = LoadGolden<GoldenFile<KavachCase>>("kavach-cases.json");
            var c = file.cases[0];
            var k = RunKavachCase(c.input, c.input.permittedKmh);
            Assert.AreEqual(c.expected.state, k.state.ToString(), c.name);
            if (c.expected.brakeDemand >= 0)
                Assert.AreEqual(c.expected.brakeDemand, k.brakeDemand, 0.01f, c.name);
        }

        [Test]
        public void Kavach_Warning()
        {
            var file = LoadGolden<GoldenFile<KavachCase>>("kavach-cases.json");
            var c = file.cases[1];
            var k = RunKavachCase(c.input, c.input.permittedKmh);
            Assert.AreEqual(c.expected.state, k.state.ToString(), c.name);
        }

        [Test]
        public void Kavach_Service()
        {
            var file = LoadGolden<GoldenFile<KavachCase>>("kavach-cases.json");
            var c = file.cases[2];
            var k = RunKavachCase(c.input, c.input.permittedKmh);
            Assert.AreEqual(c.expected.state, k.state.ToString(), c.name);
            Assert.AreEqual(c.expected.brakeDemand, k.brakeDemand, 0.01f, c.name);
        }

        [Test]
        public void Kavach_Trip()
        {
            var file = LoadGolden<GoldenFile<KavachCase>>("kavach-cases.json");
            var c = file.cases[3];
            var k = RunKavachCase(c.input, c.input.lineLimitKmh);
            Assert.AreEqual(c.expected.state, k.state.ToString(), c.name);
            Assert.IsTrue(k.emergency, $"{c.name}: should be emergency");
        }

        // ══════════════════════ VCD TESTS ══════════════════════

        private static VcdPhase ParsePhase(string s) => s switch
        {
            "ok" => VcdPhase.Ok,
            "warning" => VcdPhase.Warning,
            "penalty" => VcdPhase.Penalty,
            _ => throw new ArgumentException($"Unknown VCD phase: {s}")
        };

        [Test]
        public void Vcd_OkTimerIncrements()
        {
            var file = LoadGolden<GoldenFile<VcdCase>>("vcd-cases.json");
            var c = file.cases[0]; // ok phase: timer increments

            var v = Vcd.Create();
            v.phase = ParsePhase(c.input.phase);
            float timerBefore = v.timer;
            var ctx = new VcdContext
            {
                speedKmh = c.input.speedKmh,
                ack = c.input.ack,
                dt = c.input.dt
            };
            Vcd.Update(v, ctx);

            Assert.AreEqual(c.expected.phase, v.phase.ToString().ToLower(), c.name);
            if (!float.IsNaN(c.expected.timerDelta))
                Assert.AreEqual(c.expected.timerDelta, v.timer - timerBefore, 0.01f, c.name);
        }

        [Test]
        public void Vcd_WarnAfter60s()
        {
            var file = LoadGolden<GoldenFile<VcdCase>>("vcd-cases.json");
            var c = file.cases[1]; // warn after 60s without ack

            var v = Vcd.Create();
            v.phase = ParsePhase(c.input.phase);
            v.timer = c.input.timer;
            var ctx = new VcdContext
            {
                speedKmh = c.input.speedKmh,
                ack = c.input.ack,
                dt = c.input.dt
            };
            var evt = Vcd.Update(v, ctx);

            Assert.AreEqual(c.expected.phase, v.phase.ToString().ToLower(), c.name);
            if (c.expected.@event != null)
                Assert.AreEqual(c.expected.@event, evt.ToString().ToLower(), c.name);
        }

        [Test]
        public void Vcd_PenaltyAfterWarning()
        {
            var file = LoadGolden<GoldenFile<VcdCase>>("vcd-cases.json");
            var c = file.cases[2]; // penalty after 8s warning without ack

            var v = Vcd.Create();
            v.phase = ParsePhase(c.input.phase);
            v.warnT = c.input.warnT;
            var ctx = new VcdContext
            {
                speedKmh = c.input.speedKmh,
                ack = c.input.ack,
                dt = c.input.dt
            };
            var evt = Vcd.Update(v, ctx);

            Assert.AreEqual(c.expected.phase, v.phase.ToString().ToLower(), c.name);
            if (c.expected.@event != null)
                Assert.AreEqual(c.expected.@event, evt.ToString().ToLower(), c.name);
        }

        [Test]
        public void Vcd_AckResetsToOk()
        {
            var file = LoadGolden<GoldenFile<VcdCase>>("vcd-cases.json");
            var c = file.cases[3]; // ack resets to ok

            var v = Vcd.Create();
            v.phase = ParsePhase(c.input.phase);
            var ctx = new VcdContext
            {
                speedKmh = c.input.speedKmh,
                ack = c.input.ack,
                dt = c.input.dt
            };
            Vcd.Update(v, ctx);

            Assert.AreEqual(c.expected.phase, v.phase.ToString().ToLower(), c.name);
            if (!float.IsNaN(c.expected.timer))
                Assert.AreEqual(c.expected.timer, v.timer, 0.01f, c.name);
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
