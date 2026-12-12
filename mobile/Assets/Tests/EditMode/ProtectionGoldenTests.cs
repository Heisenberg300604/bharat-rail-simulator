// ProtectionGoldenTests — the C# train physics, Kavach and VCD replayed against the web game.
//
// Data: Tests/EditMode/TestData/{physics,kavach,vcd}-run-cases.json, written by
// web/scripts/golden/protection.mjs, which runs the web modules (trainSimulation.js, kavach.js,
// vcd.js) and mirrors SimulationDriver.protection(). Nothing here is typed by hand.
//
// Timelines: a list of input segments (held keys, grade, curve, env inputs, weather, VCD presses,
// emergency / reverser at a segment start). RunTimeline below replays them step by step exactly as
// the generator does (same order: protection -> env -> StepTrain -> SPAD flag), and compares every
// recorded sample (state after `step` steps) and every event (step, source, name).
//
// Tolerances: both sides compute in double from bit-identical float inputs, so continuous values
// must agree to |a - b| <= 1e-6 + 1e-6 * |b| (the JSON keeps 9 significant digits). Discrete state
// (flags, Kavach state, VCD phase, counters, labels, event steps) must match exactly.

using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using NUnit.Framework;
using UnityEngine;

namespace BharatRailSim.Tests
{
    // ── JSON classes (match web/scripts/golden/protection.mjs) ──

    [Serializable] public class PgLimit { public float from; public float to; public float kmh; public string reason; }

    [Serializable]
    public class PgInit
    {
        public float speedMps, routeDistance, minDistance, maxDistance, lever, brakeHandle, bp, brakeSignal, bc, teActual;
        public int direction;
        public bool emergency;
    }

    [Serializable]
    public class PgSegment
    {
        public int steps;
        public bool leverUp, leverDown, brakeApply, brakeRelease;
        public float grade, curveRadius, mu, extraBrake, rain, fog;
        public bool banker, cutTraction, throttleOff, ventBp, sand;
        public bool vcdAckAtStart;
        public int vcdAckEvery;
        public bool emergencyAtStart, cycleDirectionAtStart, kavachOff;
    }

    [Serializable]
    public class PgSample
    {
        public int step;
        public float speedMps, routeDistance, previousRouteDistance, lever, leverZeroDwell, brakeHandle, teActual, bp, brakeSignal, bc;
        public bool emergency, tractionCut, slipping, hitBufferStop;
        public int slipSteps, direction;
        public float fTraction, fRegen, fResistance, fAirBrake, fGradient, distanceTravelled, maxSpeedReachedMps, stopDist, brakeEffective, mu;
        public string brakeLabel;
        // Kavach (only when the timeline has Kavach on)
        public string kState, kTargetLabel, kTargetName;
        public float kPermitted, kBrakeDemand, kTargetKmh, kTargetDistance;
        public bool kThrottleOff, kEmergency, kTripped;
        public int kInterventions;
        // VCD (only when the timeline has the VCD on)
        public string vPhase;
        public float vTimer, vWarnT, vPenaltyT, vSecondsLeft;
        public int vPenalties;
    }

    [Serializable] public class PgEvent { public int step; public string source; public string name; }
    [Serializable] public class PgReverser { public int step; public bool ok; public string message; public int direction; }

    [Serializable]
    public class PgTimeline
    {
        public string name, loco, consist, bankerLoco, redSignalName;
        public int coachCount, bankerCount, sampleEvery, totalSteps;
        public float trainLength, redSignalS, bufferStopS;
        public bool kavach, vcd, adhesion;
        public PgLimit[] limits;
        public PgInit init;
        public PgSegment[] segments;
        public PgSample[] samples;
        public PgEvent[] events;
        public PgReverser[] reverser;
    }

    [Serializable] public class PgEffort { public string loco, consist; public int coachCount; public float speedMps, curveRadius, resistance, maxTE, maxRegen; }
    [Serializable] public class PgAdhesion { public float rain, fog, mu; public bool sanding; }
    [Serializable] public class PgLabel { public float brakeHandle; public bool emergency; public string label; }
    [Serializable] public class PgStepper { public float frameDelta, alpha; public int steps; }
    [Serializable] public class PgLimitCall { public float rear, front, limit, nextKmh, nextDistance; public bool hasNext; public string nextReason; }

    [Serializable]
    public class PgPhysicsFile
    {
        public float dt, stepperFixedDt, stepperMaxFrameDelta;
        public PgTimeline[] timelines;
        public PgEffort[] effort;
        public PgAdhesion[] adhesion;
        public PgLabel[] labels;
        public PgStepper[] stepper;
        public PgLimit[] limits;
        public PgLimitCall[] limitCalls;
    }

    [Serializable] public class PgKLimit { public float distance, kmh; public string label; }

    [Serializable]
    public class PgKCall
    {
        public float speedMps, front, lineLimitKmh, redDistance, passedRedBy;
        public PgKLimit[] limitsAhead;
        public bool hasRed;
        public string redName;
        // after the call
        public string @event, state, targetLabel, targetName;
        public float permittedKmh, brakeDemand, targetKmh, targetDistance;
        public bool throttleOff, emergency, tripped;
        public int interventions;
    }

    [Serializable] public class PgKSequence { public string name; public PgKCall[] calls; }
    [Serializable] public class PgCurve { public float distance, vTkmh, speedMps, permitted; }

    [Serializable]
    public class PgKavachConsts
    {
        public float limitWarnOver, limitBrakeOver, limitFullOver, limitWarnClear, warnOver, serviceOver, fullOver, emergencyOver, tripPast, planDecel, reactionS, range;
    }

    [Serializable]
    public class PgKavachFile
    {
        public PgKavachConsts kavach;
        public float dt;
        public PgKSequence[] sequences;
        public PgCurve[] curve;
        public PgTimeline[] timelines;
    }

    [Serializable] public class PgVcdInit { public string phase; public float timer, warnT, penaltyT; public int penalties; }
    [Serializable] public class PgVcdSegment { public int calls; public float speedKmh, dt; public bool ack, leverZero; }
    [Serializable] public class PgVcdSample { public int call, penalties; public string phase; public float timer, warnT, penaltyT, secondsLeft; }
    [Serializable] public class PgVcdEvent { public int call; public string name; }

    [Serializable]
    public class PgVcdSequence
    {
        public string name;
        public PgVcdInit init;
        public int sampleEvery, totalCalls;
        public PgVcdSegment[] segments;
        public PgVcdSample[] samples;
        public PgVcdEvent[] events;
    }

    [Serializable] public class PgVcdConsts { public float cycle, warn, activeAboveKmh, resetWait; }

    [Serializable]
    public class PgVcdFile
    {
        public PgVcdConsts vcd;
        public float dt;
        public PgVcdSequence[] sequences;
        public PgTimeline[] timelines;
    }

    /// <summary>First mismatch of a replay (thrown to stop at the first sample that differs).</summary>
    public class PgMismatch : Exception
    {
        public PgMismatch(string m) : base(m) { }
    }

    [TestFixture]
    public class ProtectionGoldenTests
    {
        private const double Rel = 1e-6, Abs = 1e-6;

        private static T Load<T>(string file)
        {
            string path = Path.Combine(Application.dataPath, "Tests/EditMode/TestData", file);
            Assert.IsTrue(File.Exists(path), $"Golden test file not found: {path} (run web/scripts/golden/protection.mjs and copy it)");
            return JsonUtility.FromJson<T>(File.ReadAllText(path));
        }

        private static void LoadConfig()
        {
            string path = Path.Combine(Application.dataPath, "_Game", "Data", "Config", "game-config.json");
            ConfigLoader.LoadFromJson(File.ReadAllText(path));
        }

        // ── comparison helpers ──

        private static void Num(string where, string field, double expected, double actual)
        {
            if (double.IsNaN(actual) || Math.Abs(actual - expected) > Abs + Rel * Math.Abs(expected))
                throw new PgMismatch($"{where}: {field} expected {expected:R} got {actual:R}");
        }

        private static void Same<T>(string where, string field, T expected, T actual)
        {
            if (!EqualityComparer<T>.Default.Equals(expected, actual))
                throw new PgMismatch($"{where}: {field} expected '{expected}' got '{actual}'");
        }

        private static string Lower(KavachState s) => s.ToString().ToLowerInvariant();
        private static string Lower(VcdPhase p) => p.ToString().ToLowerInvariant();
        private static string EventName(KavachEvent e) => e == KavachEvent.None ? "" : e.ToString().ToLowerInvariant();
        private static string EventName(VcdEvent e) => e == VcdEvent.None ? "" : e.ToString().ToLowerInvariant();

        private static void Const(string name, float web, double port)
        {
            Assert.AreEqual((double)web, port, 1e-6, $"{name}: C# constant differs from the web");
        }

        private static void Report(List<string> failures, string what)
        {
            if (failures.Count > 0)
                Assert.Fail($"{failures.Count} {what} differ from the web:\n" + string.Join("\n", failures));
        }

        // ── the timeline harness (mirrors runTimeline in protection.mjs = web protection() + physics loop) ──

        /// <summary>web speedLimitFor in double (the generator compares double positions with float limits).</summary>
        private static double LimitFor(PgLimit[] limits, double rear, double front)
        {
            double limit = double.PositiveInfinity;
            foreach (var l in limits)
                if (l.to > rear && l.from < front) limit = Math.Min(limit, l.kmh);
            return limit;
        }

        private static void RunTimeline(PgTimeline sc, double dt)
        {
            var cfg = ConfigLoader.TrainConfigFor(sc.loco, sc.consist);
            if (sc.bankerCount > 0) cfg.bankerMassT = sc.bankerCount * cfg.loco.massT;
            var bankerCfg = ConfigLoader.TrainConfigFor(sc.bankerLoco, null);
            var init = sc.init;
            var train = TrainSimulation.CreateState(init.routeDistance, init.minDistance, init.maxDistance, sc.coachCount, cfg);
            train.speedMpsD = init.speedMps;
            train.leverD = init.lever;
            train.brakeHandleD = init.brakeHandle;
            if (init.bp >= 0) train.bpD = init.bp;
            if (init.brakeSignal >= 0) train.brakeSignalD = init.brakeSignal;
            if (init.bc >= 0) train.bcD = init.bc;
            train.direction = (Direction)init.direction;
            train.emergency = init.emergency;
            train.teActualD = init.teActual;

            var k = Kavach.Create();
            var v = Vcd.Create();
            var prot = new ProtectionState();
            bool hasSig = sc.redSignalS > 0;
            bool spad = false;
            double locoMax = cfg.locoMaxKmh != 0 ? cfg.locoMaxKmh : double.PositiveInfinity;
            var limits = sc.limits ?? new PgLimit[0];
            var limitsAhead = new List<KavachLimitAhead>();
            var samples = sc.samples ?? new PgSample[0];
            var events = sc.events ?? new PgEvent[0];
            var reverser = sc.reverser ?? new PgReverser[0];
            int step = 0, sampleIdx = 0, eventIdx = 0, revIdx = 0, slipSteps = 0;
            double lastMu = 0;

            void Event(string source, string name)
            {
                string where = $"{sc.name}: step {step}";
                if (eventIdx >= events.Length) throw new PgMismatch($"{where}: unexpected {source} event '{name}' (the web has no more events)");
                var e = events[eventIdx++];
                if (e.step != step || e.source != source || e.name != name)
                    throw new PgMismatch($"{where}: event {source}:{name}, the web has {e.source}:{e.name} at step {e.step}");
            }

            foreach (var seg in sc.segments)
            {
                for (int n = 0; n < seg.steps; n++)
                {
                    if (n == 0)
                    {
                        if (seg.emergencyAtStart) TrainSimulation.ApplyEmergency(train);
                        if (seg.cycleDirectionAtStart)
                        {
                            var r = TrainSimulation.CycleDirection(train, cfg);
                            string where = $"{sc.name}: step {step}: reverser";
                            if (revIdx >= reverser.Length) throw new PgMismatch($"{where}: not in the web data");
                            var er = reverser[revIdx++];
                            Same(where, "step", er.step, step);
                            Same(where, "ok", er.ok, r.ok);
                            Same(where, "message", er.message, r.message);
                            Same(where, "direction", er.direction, (int)train.direction);
                        }
                    }
                    var input = new TrainInputs { leverUp = seg.leverUp, leverDown = seg.leverDown, brakeApply = seg.brakeApply, brakeRelease = seg.brakeRelease };
                    bool vcdAck = (seg.vcdAckAtStart && n == 0) || (seg.vcdAckEvery > 0 && n % seg.vcdAckEvery == seg.vcdAckEvery - 1);

                    // ---- SimulationDriver.protection() ----
                    var env = new TrainEnv { extraBrake = seg.extraBrake, cutTraction = seg.cutTraction, throttleOff = seg.throttleOff };
                    env.mu = sc.adhesion ? Adhesion.ComputeMu(seg.rain, seg.fog, seg.sand) : seg.mu;
                    lastMu = env.mu;
                    if (sc.kavach && !seg.kavachOff)
                    {
                        double front = train.routeDistanceD;
                        limitsAhead.Clear();
                        foreach (var l in limits)
                            if (l.from > front && l.from - front < 2000)
                                limitsAhead.Add(new KavachLimitAhead { distance = l.from - front, kmh = l.kmh, label = l.reason });
                        var red = new KavachRedAhead { distance = sc.bufferStopS - front, name = "Buffer stop" };
                        double passedRedBy = 0;
                        if (hasSig)
                        {
                            if (spad) passedRedBy = Math.Max(passedRedBy, front - sc.redSignalS);
                            if (sc.redSignalS > front && sc.redSignalS - front < red.distance)
                            {
                                red.distance = sc.redSignalS - front;
                                red.name = sc.redSignalName;
                            }
                        }
                        var ctx = new KavachContext
                        {
                            speedMps = train.speedMpsD,
                            front = front,
                            lineLimitKmh = Math.Min(LimitFor(limits, train.routeDistanceD - sc.trainLength, train.routeDistanceD), locoMax),
                            limitsAhead = limitsAhead.ToArray(),
                            redAhead = red,
                            passedRedBy = passedRedBy,
                        };
                        var ke = Protection.StepKavach(k, ctx, train, ref env);
                        if (ke != KavachEvent.None) Event("kavach", EventName(ke));
                    }
                    else Protection.KavachInactive(k);
                    if (sc.vcd)
                    {
                        var ve = Protection.StepVcd(v, prot, train, vcdAck, seg.sand, dt, ref env);
                        if (ve != VcdEvent.None) Event("vcd", EventName(ve));
                    }
                    else Protection.VcdInactive(prot, train);
                    if (seg.ventBp) env.ventBp = true;
                    // ---- the rest of the step env ----
                    env.curveRadius = seg.curveRadius > 0 ? seg.curveRadius : double.PositiveInfinity;
                    env.grade = seg.grade;
                    env.bankerTE_kN = seg.banker && sc.bankerCount > 0 ? sc.bankerCount * TrainSimulation.MaxTractiveEffort(train.speedMpsD, bankerCfg) : 0;
                    TrainSimulation.StepTrain(train, input, dt, cfg, env);
                    if (hasSig && !spad && train.routeDistanceD > sc.redSignalS) spad = true; // signalling marks the SPAD
                    if (train.slipping) slipSteps++;

                    step++;
                    if (sampleIdx < samples.Length && samples[sampleIdx].step == step)
                        CompareSample($"{sc.name}: after step {step}", samples[sampleIdx++], sc, train, cfg, k, v, slipSteps, lastMu);
                }
            }
            Same(sc.name, "total steps", sc.totalSteps, step);
            Same(sc.name, "samples compared", samples.Length, sampleIdx);
            Same(sc.name, "events", events.Length, eventIdx);
            Same(sc.name, "reverser uses", reverser.Length, revIdx);
        }

        private static void CompareSample(string w, PgSample s, PgTimeline sc, TrainState t, TrainConfig cfg, KavachData k, VcdState v, int slipSteps, double mu)
        {
            // discrete first: a flipped flag explains the numbers that follow
            Same(w, "emergency", s.emergency, t.emergency);
            Same(w, "tractionCut", s.tractionCut, t.tractionCut);
            Same(w, "slipping", s.slipping, t.slipping);
            Same(w, "slipSteps", s.slipSteps, slipSteps);
            Same(w, "hitBufferStop", s.hitBufferStop, t.hitBufferStop);
            Same(w, "direction", s.direction, (int)t.direction);
            Same(w, "brakeLabel", s.brakeLabel, TrainSimulation.BrakeHandleLabel(t));
            if (sc.kavach)
            {
                Same(w, "kavach state", s.kState, Lower(k.state));
                Same(w, "kavach throttleOff", s.kThrottleOff, k.throttleOff);
                Same(w, "kavach emergency", s.kEmergency, k.emergency);
                Same(w, "kavach tripped", s.kTripped, k.tripped);
                Same(w, "kavach interventions", s.kInterventions, k.interventions);
                Same(w, "kavach target label", s.kTargetLabel, k.target.HasValue ? k.target.Value.label : "");
                Same(w, "kavach target name", s.kTargetName, k.target.HasValue ? k.target.Value.name ?? "" : "");
            }
            if (sc.vcd)
            {
                Same(w, "vcd phase", s.vPhase, Lower(v.phase));
                Same(w, "vcd penalties", s.vPenalties, v.penalties);
            }
            Num(w, "speedMps", s.speedMps, t.speedMpsD);
            Num(w, "routeDistance", s.routeDistance, t.routeDistanceD);
            Num(w, "previousRouteDistance", s.previousRouteDistance, t.previousRouteDistanceD);
            Num(w, "lever", s.lever, t.leverD);
            Num(w, "leverZeroDwell", s.leverZeroDwell, t.leverZeroDwellD);
            Num(w, "brakeHandle", s.brakeHandle, t.brakeHandleD);
            Num(w, "teActual", s.teActual, t.teActualD);
            Num(w, "bp", s.bp, t.bpD);
            Num(w, "brakeSignal", s.brakeSignal, t.brakeSignalD);
            Num(w, "bc", s.bc, t.bcD);
            Num(w, "forces.traction", s.fTraction, t.forceTractionD);
            Num(w, "forces.regen", s.fRegen, t.forceRegenD);
            Num(w, "forces.resistance", s.fResistance, t.forceResistanceD);
            Num(w, "forces.airBrake", s.fAirBrake, t.forceAirBrakeD);
            Num(w, "forces.gradient", s.fGradient, t.forceGradientD);
            Num(w, "distanceTravelled", s.distanceTravelled, t.distanceTravelledD);
            Num(w, "maxSpeedReachedMps", s.maxSpeedReachedMps, t.maxSpeedReachedMpsD);
            Num(w, "stopping distance", s.stopDist, TrainSimulation.EstimateStoppingDistanceD(t, cfg));
            Num(w, "brakeEffective", s.brakeEffective, t.BrakeEffective(cfg));
            Num(w, "mu", s.mu, mu);
            if (sc.kavach)
            {
                Num(w, "kavach permittedKmh", s.kPermitted, double.IsInfinity(k.permittedKmhD) ? -1 : k.permittedKmhD);
                Num(w, "kavach brakeDemand", s.kBrakeDemand, k.brakeDemandD);
                Num(w, "kavach target kmh", s.kTargetKmh, k.target.HasValue ? k.target.Value.kmh : -1);
                Num(w, "kavach target distance", s.kTargetDistance, k.target.HasValue ? k.target.Value.distance : -1);
            }
            if (sc.vcd)
            {
                Num(w, "vcd timer", s.vTimer, v.timer);
                Num(w, "vcd warnT", s.vWarnT, v.warnT);
                Num(w, "vcd penaltyT", s.vPenaltyT, v.penaltyT);
                Num(w, "vcd secondsLeft", s.vSecondsLeft, Vcd.SecondsLeftD(v));
            }
        }

        private static void RunAll(PgTimeline[] timelines, float dt)
        {
            LoadConfig();
            Assert.IsNotNull(timelines, "no timelines in the golden file");
            Assert.Greater(timelines.Length, 0);
            var failures = new List<string>();
            foreach (var t in timelines)
            {
                try { RunTimeline(t, dt); }
                catch (PgMismatch m) { failures.Add(m.Message); }
            }
            Report(failures, "timelines");
        }

        // ══════════════════════ physics ══════════════════════

        [Test]
        public void Physics_Timelines()
        {
            var f = Load<PgPhysicsFile>("physics-run-cases.json");
            Assert.AreEqual(1f / 60f, f.dt, "dt is the C# FixedDt");
            RunAll(f.timelines, f.dt);
        }

        [Test]
        public void Physics_ResistanceAndEffortTables()
        {
            LoadConfig();
            var f = Load<PgPhysicsFile>("physics-run-cases.json");
            var failures = new List<string>();
            foreach (var r in f.effort)
            {
                string w = $"{r.loco}+{r.consist} at {r.speedMps * 3.6f:F2} km/h, R {r.curveRadius}";
                try
                {
                    var cfg2 = ConfigLoader.TrainConfigFor(r.loco, r.consist);
                    var t = TrainSimulation.CreateState(0, 0, 1, r.coachCount, cfg2);
                    t.speedMpsD = r.speedMps;
                    Num(w, "resistance", r.resistance, TrainSimulation.ResistanceKN(t, cfg2, r.curveRadius > 0 ? r.curveRadius : double.PositiveInfinity));
                    var cfg = ConfigLoader.TrainConfigFor(r.loco, "red");
                    Num(w, "maxTE", r.maxTE, TrainSimulation.MaxTractiveEffort(r.speedMps, cfg));
                    Num(w, "maxRegen", r.maxRegen, TrainSimulation.MaxRegenEffort(r.speedMps, cfg));
                }
                catch (PgMismatch m) { failures.Add(m.Message); }
            }
            Report(failures, "effort rows");
        }

        [Test]
        public void Physics_AdhesionMu()
        {
            var f = Load<PgPhysicsFile>("physics-run-cases.json");
            foreach (var a in f.adhesion)
                Num($"adhesionMu(rain {a.rain}, fog {a.fog}, sand {a.sanding})", "mu", a.mu, Adhesion.ComputeMu(a.rain, a.fog, a.sanding));
        }

        [Test]
        public void Physics_BrakeHandleLabels()
        {
            LoadConfig();
            var f = Load<PgPhysicsFile>("physics-run-cases.json");
            var cfg = ConfigLoader.TrainConfigFor("wap7", "red");
            foreach (var l in f.labels)
            {
                var t = TrainSimulation.CreateState(0, 0, 1, 8, cfg);
                t.brakeHandleD = l.brakeHandle;
                t.emergency = l.emergency;
                Assert.AreEqual(l.label, TrainSimulation.BrakeHandleLabel(t), $"handle {l.brakeHandle}, emergency {l.emergency}");
            }
        }

        [Test]
        public void Physics_FixedStepper()
        {
            var f = Load<PgPhysicsFile>("physics-run-cases.json");
            var st = new FixedStepper(f.stepperFixedDt, f.stepperMaxFrameDelta);
            for (int i = 0; i < f.stepper.Length; i++)
            {
                var c = f.stepper[i];
                int calls = 0;
                var r = st.Advance(c.frameDelta, _ => calls++);
                string w = $"stepper call {i} (frame {c.frameDelta})";
                Assert.AreEqual(c.steps, r.steps, $"{w}: steps");
                Assert.AreEqual(c.steps, calls, $"{w}: step callbacks");
                Num(w, "alpha", c.alpha, r.alpha);
            }
        }

        [Test]
        public void Physics_SpeedLimits()
        {
            var f = Load<PgPhysicsFile>("physics-run-cases.json");
            var lims = new SpeedLimit[f.limits.Length];
            for (int i = 0; i < lims.Length; i++)
                lims[i] = new SpeedLimit { from = f.limits[i].from, to = f.limits[i].to, kmh = f.limits[i].kmh, reason = f.limits[i].reason };
            foreach (var c in f.limitCalls)
            {
                string w = $"limits rear {c.rear} front {c.front}";
                float cur = TrainSimulation.SpeedLimitFor(lims, c.rear, c.front);
                Num(w, "limit", c.limit, float.IsInfinity(cur) ? -1 : cur);
                var nx = TrainSimulation.NextSpeedLimit(lims, c.front, cur);
                Assert.AreEqual(c.hasNext, nx.HasValue, $"{w}: has next");
                if (nx.HasValue)
                {
                    Num(w, "next kmh", c.nextKmh, nx.Value.kmh);
                    Num(w, "next distance", c.nextDistance, nx.Value.distance);
                    Assert.AreEqual(c.nextReason, nx.Value.reason, $"{w}: next reason");
                }
            }
        }

        // ══════════════════════ Kavach ══════════════════════

        [Test]
        public void Kavach_ConstantsMatchWeb()
        {
            var c = Load<PgKavachFile>("kavach-run-cases.json").kavach;
            var d = KavachConfig.Default;
            Const("limitWarnOver", c.limitWarnOver, d.limitWarnOver);
            Const("limitBrakeOver", c.limitBrakeOver, d.limitBrakeOver);
            Const("limitFullOver", c.limitFullOver, d.limitFullOver);
            Const("limitWarnClear", c.limitWarnClear, d.limitWarnClear);
            Const("warnOver", c.warnOver, d.warnOver);
            Const("serviceOver", c.serviceOver, d.serviceOver);
            Const("fullOver", c.fullOver, d.fullOver);
            Const("emergencyOver", c.emergencyOver, d.emergencyOver);
            Const("tripPast", c.tripPast, d.tripPast);
            Const("planDecel", c.planDecel, d.planDecel);
            Const("reactionS", c.reactionS, d.reactionS);
            Const("range", c.range, d.range);
        }

        [Test]
        public void Kavach_CurveSpeed()
        {
            var f = Load<PgKavachFile>("kavach-run-cases.json");
            foreach (var c in f.curve)
                Num($"curveSpeed({c.distance}, {c.vTkmh}, {c.speedMps})", "permitted", c.permitted, Kavach.CurveSpeed(c.distance, c.vTkmh, c.speedMps));
        }

        [Test]
        public void Kavach_Sequences()
        {
            var f = Load<PgKavachFile>("kavach-run-cases.json");
            var failures = new List<string>();
            foreach (var sq in f.sequences)
            {
                var k = Kavach.Create();
                try
                {
                    for (int i = 0; i < sq.calls.Length; i++)
                    {
                        var c = sq.calls[i];
                        string w = $"{sq.name}: call {i} ({c.speedMps * 3.6f:F2} km/h)";
                        var la = new KavachLimitAhead[c.limitsAhead?.Length ?? 0];
                        for (int j = 0; j < la.Length; j++)
                            la[j] = new KavachLimitAhead { distance = c.limitsAhead[j].distance, kmh = c.limitsAhead[j].kmh, label = c.limitsAhead[j].label };
                        var ctx = new KavachContext
                        {
                            speedMps = c.speedMps,
                            front = c.front,
                            lineLimitKmh = c.lineLimitKmh,
                            limitsAhead = la,
                            redAhead = c.hasRed ? new KavachRedAhead { distance = c.redDistance, name = c.redName } : (KavachRedAhead?)null,
                            passedRedBy = c.passedRedBy,
                        };
                        var e = Kavach.Update(k, ctx);
                        Same(w, "event", c.@event, EventName(e));
                        Same(w, "state", c.state, Lower(k.state));
                        Same(w, "throttleOff", c.throttleOff, k.throttleOff);
                        Same(w, "emergency", c.emergency, k.emergency);
                        Same(w, "tripped", c.tripped, k.tripped);
                        Same(w, "interventions", c.interventions, k.interventions);
                        Same(w, "target label", c.targetLabel, k.target.HasValue ? k.target.Value.label : "");
                        Same(w, "target name", c.targetName, k.target.HasValue ? k.target.Value.name ?? "" : "");
                        Num(w, "permittedKmh", c.permittedKmh, double.IsInfinity(k.permittedKmhD) ? -1 : k.permittedKmhD);
                        Num(w, "brakeDemand", c.brakeDemand, k.brakeDemandD);
                        Num(w, "target kmh", c.targetKmh, k.target.HasValue ? k.target.Value.kmh : -1);
                        Num(w, "target distance", c.targetDistance, k.target.HasValue ? k.target.Value.distance : -1);
                    }
                }
                catch (PgMismatch m) { failures.Add(m.Message); }
            }
            Report(failures, "Kavach sequences");
        }

        [Test]
        public void Kavach_Timelines()
        {
            var f = Load<PgKavachFile>("kavach-run-cases.json");
            RunAll(f.timelines, f.dt);
        }

        // ══════════════════════ VCD ══════════════════════

        [Test]
        public void Vcd_ConstantsMatchWeb()
        {
            var c = Load<PgVcdFile>("vcd-run-cases.json").vcd;
            var d = VcdConfig.Default;
            Const("cycle", c.cycle, d.cycle);
            Const("warn", c.warn, d.warn);
            Const("activeAboveKmh", c.activeAboveKmh, d.activeAboveKmh);
            Const("resetWait", c.resetWait, d.resetWait);
        }

        private static VcdPhase ParsePhase(string s) => s switch
        {
            "ok" => VcdPhase.Ok,
            "warning" => VcdPhase.Warning,
            "penalty" => VcdPhase.Penalty,
            _ => throw new ArgumentException($"Unknown VCD phase: {s}"),
        };

        [Test]
        public void Vcd_Sequences()
        {
            var f = Load<PgVcdFile>("vcd-run-cases.json");
            var failures = new List<string>();
            foreach (var sq in f.sequences)
            {
                var v = Vcd.Create();
                v.phase = ParsePhase(sq.init.phase);
                v.timer = sq.init.timer;
                v.warnT = sq.init.warnT;
                v.penaltyT = sq.init.penaltyT;
                v.penalties = sq.init.penalties;
                int call = 0, sampleIdx = 0, eventIdx = 0;
                try
                {
                    foreach (var seg in sq.segments)
                    {
                        for (int i = 0; i < seg.calls; i++)
                        {
                            var e = Vcd.Update(v, new VcdContext { speedKmh = seg.speedKmh, ack = seg.ack, leverZero = seg.leverZero, dt = seg.dt });
                            string w = $"{sq.name}: call {call}";
                            if (e != VcdEvent.None)
                            {
                                if (eventIdx >= sq.events.Length) throw new PgMismatch($"{w}: unexpected event '{EventName(e)}'");
                                var ee = sq.events[eventIdx++];
                                if (ee.call != call || ee.name != EventName(e))
                                    throw new PgMismatch($"{w}: event '{EventName(e)}', the web has '{ee.name}' at call {ee.call}");
                            }
                            call++;
                            if (sampleIdx < sq.samples.Length && sq.samples[sampleIdx].call == call)
                            {
                                var s = sq.samples[sampleIdx++];
                                w = $"{sq.name}: after call {call}";
                                Same(w, "phase", s.phase, Lower(v.phase));
                                Same(w, "penalties", s.penalties, v.penalties);
                                Num(w, "timer", s.timer, v.timer);
                                Num(w, "warnT", s.warnT, v.warnT);
                                Num(w, "penaltyT", s.penaltyT, v.penaltyT);
                                Num(w, "secondsLeft", s.secondsLeft, Vcd.SecondsLeftD(v));
                            }
                        }
                    }
                    Same(sq.name, "calls", sq.totalCalls, call);
                    Same(sq.name, "samples compared", sq.samples.Length, sampleIdx);
                    Same(sq.name, "events", sq.events.Length, eventIdx);
                }
                catch (PgMismatch m) { failures.Add(m.Message); }
            }
            Report(failures, "VCD sequences");
        }

        [Test]
        public void Vcd_Timelines()
        {
            var f = Load<PgVcdFile>("vcd-run-cases.json");
            RunAll(f.timelines, f.dt);
        }
    }
}
