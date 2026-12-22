// RecordedRunTests — the whole game loop (Simulation/RunLoop.cs: RunSetup + RunLoop.Step) against five
// complete runs recorded from the web game (TestData/recorded-runs.json, written by
// web/scripts/golden/recorded-run.mjs; spec: mobile/docs/RECORDED_RUN_SPEC.md). Nothing here is typed by hand.
//
// Each test builds the run from the same route file, loco, rake, settings and seeds, checks the `initial`
// block (what the seeded setup must produce), then replays the recorded control timeline step by step and
// compares every sample row (all 61 columns + the AI trains), every signal aspect change with its step,
// every event with its step, and the final run card.
//
// Tolerances: the expected numbers were stored at 7 significant digits (the web ran in doubles), so
//   continuous values: |actual − expected| ≤ 2e-6 × |expected| + 1e-6
//   discrete values (states, flags, counters, signal ids, aspects, steps, event kinds/names): exact
// On a difference the test reports the FIRST differing step and column with expected vs actual (and that
// row's grade / curvature / mu); a passing run logs the largest error per column.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.Tests
{
    // ── JSON mirrors (RECORDED_RUN_SPEC.md §7) ──
    [Serializable]
    public class RrSetup
    {
        public string routeId; public string locomotive; public string coachLivery; public string difficulty;
        public string kavach; public string incidents; public string timeOfDay; public string weather;
        public int signalSeed; public int incidentSeed; public double holdChance; public double rain; public double fog;
        public double dt; public int sampleEverySteps;
        public bool rich; public int coachCount; public double receptionRand; // run 5: Rich scenery's trains and loop reception
    }
    [Serializable]
    public class RrSignal
    {
        public int id; public double s; public bool rev; public string kind; public string name; public string stationId;
        public int stopIdx; public bool final; public bool held; public double holdWait; public bool failed; public double failWait;
    }
    [Serializable] public class RrLimit { public double from; public double to; public double kmh; public string reason; }
    [Serializable] public class RrBoard { public double s; public string kind; public string label; }
    [Serializable]
    public class RrInitial
    {
        public double formationLength; public double trainStaticT; public double trainEffectiveT;
        public double startDistance; public double minDistance; public double maxDistance; public double stopZoneHalf;
        public bool kavachActive; public bool vcdActive; public bool adhesionActive; public string spadMode; public bool fourAspect;
        public RrSignal[] signals; public RrLimit[] runLimits;
        public bool hasTsr; public double tsrFrom; public double tsrTo; public double tsrKmh;
        public bool hasFailedSignal; public double failedSignalS; public double failedSignalWaitS;
        public bool hasAcp; public double acpS; public int acpCoach; public RrBoard[] boards;
    }
    [Serializable]
    public class RrControls
    {
        public int[] step; public int[] leverUp; public int[] leverDown; public int[] brakeApply; public int[] brakeRelease;
        public int[] horn; public int[] sand; public int[] ack; public int[] emergency; public int[] reverser;
        public double[] rain; public double[] fog;
    }
    [Serializable]
    public class RrSamples
    {
        public double[] step; public double[] t; public double[] front; public double[] speedMps; public double[] lever;
        public double[] brakeHandle; public double[] bp; public double[] bc; public double[] brakeSignal; public double[] teActual;
        public double[] direction; public double[] emergency; public double[] tractionCut; public double[] slipping;
        public double[] grade; public double[] curvature; public double[] mu; public double[] limitKmh;
        public string[] kavachState; public double[] kavachPermittedKmh; public double[] kavachBrakeDemand;
        public double[] kavachThrottleOff; public string[] kavachTargetKind; public double[] kavachTargetDistance;
        public double[] kavachInterventionsK;
        public string[] vcdPhase; public double[] vcdTimer; public double[] vcdWarnT; public double[] vcdPenaltyT;
        public string[] journeyState; public double[] stopIndex; public double[] dwellTimer; public double[] stopTimer;
        public double[] elapsed; public double[] overspeedSeconds; public double[] maxOverspeedKmh; public double[] emergencyUsed;
        public double[] earlyDepartures; public double[] spadPenalties; public double[] rightAwayCount;
        public double[] nextSignalId; public string[] nextSignalAspect; public double[] nextSignalDistance; public double[] signalsPassed;
        public string[] acpPhase; public double[] acpResetLeft; public double[] restrictionKmh; public double[] tsrMaxOverKmh;
        public double[] energyKWh; public double[] regenKWh; public double[] distanceM; public double[] peakAccel;
        public double[] peakDecel; public double[] peakJerk; public double[] spads; public double[] emergencies;
        public double[] vcdPenalties; public double[] kavachInterventions; public double[] slipSeconds;
        public double[] guardSignals; public double[] guardAcks;
    }
    [Serializable]
    public class RrAi
    {
        public string id; public double length; public double departAt; public double startFront; public double stopFront; public double maxKmh;
        public double[] front; public double[] speed; public int[] state; public double[] dwellLeft; public int[] haltIndex;
    }
    /// <summary>MT2-MT4 + L4, sampled with every row: the extra-line trains, the player's own track, the doors.</summary>
    [Serializable]
    public class RrMulti
    {
        public RrAi[] extraAi; public double[] playerOffset; public string[] boardPhase; public int[] boardSide; public int[] doors;
        public double[] alightFrac; public double[] boardFrac; public double[] openT;
    }
    [Serializable]
    public class RrReception
    {
        public bool on; public string stationId; public string lineId; public string trackId; public string platform;
        public double lat; public int side; public double xFrom; public double xTo; public double limitFrom; public double limitTo; public double kmh;
    }
    [Serializable] public class RrAspect { public int step; public int id; public string aspect; }
    [Serializable]
    public class RrEvent { public int step; public double t; public string kind; public string name; public int signalId; public double value; public string station; }
    [Serializable]
    public class RrStop
    {
        public string stationId; public string name; public bool missed; public double offset; public string rating;
        public double arrivedAt; public double scheduled; public double late;
    }
    [Serializable] public class RrIncident { public string kind; public string title; public bool ok; public string note; }
    [Serializable]
    public class RrResult
    {
        public string ended; public int steps; public double seconds; public double finalFront; public double distanceTravelled;
        public double maxSpeedKmh; public bool hasResult; public bool failed; public string reason; public double elapsed;
        public double stopOffset; public string stopRating; public double overspeedSeconds; public double maxOverspeedKmh;
        public bool emergencyUsed; public int missedStops; public int earlyDepartures; public int spads; public double lateSeconds;
        public int score; public RrStop[] stops; public RrIncident[] incidents; public string hornLastCode;
    }
    [Serializable]
    public class RrRun
    {
        public string id; public string description; public RrSetup setup; public RrInitial initial; public RrControls controls;
        public RrSamples samples; public RrAi[] ai; public RrMulti multi; public RrReception reception; public RrAspect[] aspectChanges; public RrEvent[] events; public RrResult result;
    }
    [Serializable]
    public class RrFile { public double fixedDt; public string[] sampleColumns; public string[] controlColumns; public RrRun[] runs; }

    public class RecordedRunTests
    {
        private const double Rel = 2e-6;
        private const double Abs = 1e-6;

        private static RrFile file;

        private static RrFile Data()
        {
            if (file != null) return file;
            string path = Path.Combine(Application.dataPath, "Tests/EditMode/TestData", "recorded-runs.json");
            Assert.IsTrue(File.Exists(path), $"Golden test file not found: {path} (run web/scripts/golden/recorded-run.mjs)");
            file = JsonUtility.FromJson<RrFile>(File.ReadAllText(path));
            string cfg = Path.Combine(Application.dataPath, "_Game", "Data", "Config", "game-config.json");
            ConfigLoader.LoadFromJson(File.ReadAllText(cfg));
            return file;
        }

        [Test] public void Run1_NdlsAgc_Wap7_Pilot() => Replay("ndls-agc-wap7-pilot");
        [Test] public void Run2_CsmtPune_Wag9_Freight_Realistic() => Replay("csmt-pune-wag9-freight-realistic");
        [Test] public void Run3_NdlsAgc_Careless_Kavach_Vcd() => Replay("ndls-agc-careless-kavach-vcd");
        [Test] public void Run4_NdlsAgc_Incidents_Always() => Replay("ndls-agc-incidents-always");
        [Test] public void Run5_BspR_ExtraLines_Reception_LongRake() => Replay("rich-reception-long-rake");

        [Test]
        public void File_Has_All_Sample_Columns()
        {
            var d = Data();
            Assert.AreEqual(61, d.sampleColumns.Length, "sample columns");
            foreach (string c in d.sampleColumns)
                Assert.IsNotNull(typeof(RrSamples).GetField(c), "RrSamples has no field for column " + c);
            Assert.AreEqual(5, d.runs.Length, "runs");
        }

        // ── helpers ──

        private static string F(double x) => x.ToString("R", CultureInfo.InvariantCulture);
        private static double Fin(double x) => double.IsInfinity(x) || double.IsNaN(x) ? -1 : x; // the recorder's p7()
        private static bool Close(double expected, double actual) => Math.Abs(actual - expected) <= Rel * Math.Abs(expected) + Abs;

        private static string KindId(SignalKind k) =>
            k == SignalKind.Home ? "home" : k == SignalKind.Distant ? "distant" : k == SignalKind.Starter ? "starter" : "auto";

        /// <summary>Collects differences for one run; the first one is what the test reports.</summary>
        private sealed class Check
        {
            public string first;
            public readonly Dictionary<string, double> maxErr = new Dictionary<string, double>();
            public readonly List<string> order = new List<string>();

            public void Fail(string where, string what, string expected, string actual)
            {
                if (first == null) first = $"{where}: {what} expected {expected}, got {actual}";
            }
            public void Num(string where, string what, double expected, double actual, bool exact = false)
            {
                actual = Fin(actual);
                double err = Math.Abs(actual - expected);
                if (!maxErr.TryGetValue(what, out double m)) { order.Add(what); m = 0; }
                if (err > m || !maxErr.ContainsKey(what)) maxErr[what] = Math.Max(m, err);
                if (exact ? actual != expected : !Close(expected, actual)) Fail(where, what, F(expected), F(actual));
            }
            public void Str(string where, string what, string expected, string actual)
            {
                if ((expected ?? "") != (actual ?? "")) Fail(where, what, "'" + expected + "'", "'" + actual + "'");
            }
            public void Bool(string where, string what, bool expected, bool actual)
            {
                if (expected != actual) Fail(where, what, expected.ToString(), actual.ToString());
            }
            public string Summary()
            {
                var sb = new StringBuilder();
                foreach (string k in order)
                    if (maxErr[k] > 0) sb.Append(k).Append(' ').Append(maxErr[k].ToString("0.###e+0", CultureInfo.InvariantCulture)).Append("; ");
                return sb.Length > 0 ? sb.ToString() : "every column identical";
            }
        }

        private static List<Signal> AllSignals(RunState run)
        {
            var all = new List<Signal>(run.signalling.up);
            all.AddRange(run.signalling.down);
            return all;
        }

        // ── the `initial` block: what the seeded setup must produce ──
        private static void CheckInitial(Check c, RrRun r, RunState run)
        {
            var x = r.initial;
            const string w = "initial";
            c.Num(w, "formationLength", x.formationLength, run.formationLength);
            c.Num(w, "trainStaticT", x.trainStaticT, run.train.mass.staticT);
            c.Num(w, "trainEffectiveT", x.trainEffectiveT, run.train.mass.effectiveT);
            c.Num(w, "startDistance", x.startDistance, run.train.routeDistanceD);
            c.Num(w, "minDistance", x.minDistance, run.train.minDistance);
            c.Num(w, "maxDistance", x.maxDistance, run.train.maxDistance);
            c.Num(w, "stopZoneHalf", x.stopZoneHalf, Journey.StopsOf(run.journeyCfg)[0].halfLength, true);
            c.Bool(w, "kavachActive", x.kavachActive, run.kavachActive);
            c.Bool(w, "vcdActive", x.vcdActive, run.difficulty.vcd);
            c.Bool(w, "adhesionActive", x.adhesionActive, run.difficulty.adhesion);
            c.Str(w, "spadMode", x.spadMode, run.difficulty.spad);
            c.Bool(w, "fourAspect", x.fourAspect, run.signalling.fourAspect);

            var sigs = AllSignals(run);
            c.Num(w, "signals.length", x.signals.Length, sigs.Count, true);
            for (int i = 0; i < x.signals.Length && i < sigs.Count; i++)
            {
                var e = x.signals[i];
                var a = sigs[i];
                string ws = $"initial signal #{i} (id {e.id}, {e.name})";
                c.Num(ws, "id", e.id, a.id, true);
                c.Num(ws, "s", e.s, a.s);
                c.Bool(ws, "rev", e.rev, a.rev);
                c.Str(ws, "kind", e.kind, KindId(a.kind));
                c.Str(ws, "name", e.name, a.name);
                c.Str(ws, "stationId", e.stationId, a.stationId);
                c.Num(ws, "stopIdx", e.stopIdx, a.stopIdx, true);
                c.Bool(ws, "final", e.final, a.final);
                c.Bool(ws, "held", e.held, a.held);
                c.Num(ws, "holdWait", e.holdWait, a.holdWait);
                c.Bool(ws, "failed", e.failed, a.failed);
                c.Num(ws, "failWait", e.failWait, a.failWait);
            }

            c.Num(w, "runLimits.length", x.runLimits.Length, run.runLimits.Length, true);
            for (int i = 0; i < x.runLimits.Length && i < run.runLimits.Length; i++)
            {
                string wl = $"initial runLimits[{i}]";
                c.Num(wl, "from", x.runLimits[i].from, run.runLimits[i].from);
                c.Num(wl, "to", x.runLimits[i].to, run.runLimits[i].to);
                c.Num(wl, "kmh", x.runLimits[i].kmh, run.runLimits[i].kmh, true);
                c.Str(wl, "reason", x.runLimits[i].reason, run.runLimits[i].reason);
            }

            var inc = run.incidents;
            c.Bool(w, "hasTsr", x.hasTsr, inc.tsr != null);
            if (inc.tsr != null)
            {
                c.Num(w, "tsrFrom", x.tsrFrom, inc.tsr.from);
                c.Num(w, "tsrTo", x.tsrTo, inc.tsr.to);
                c.Num(w, "tsrKmh", x.tsrKmh, inc.tsr.kmh, true);
            }
            c.Bool(w, "hasFailedSignal", x.hasFailedSignal, inc.failedSignal != null);
            if (inc.failedSignal != null)
            {
                c.Num(w, "failedSignalS", x.failedSignalS, inc.failedSignal.s);
                c.Num(w, "failedSignalWaitS", x.failedSignalWaitS, inc.failedSignal.waitS, true);
            }
            c.Bool(w, "hasAcp", x.hasAcp, inc.acp != null);
            if (inc.acp != null)
            {
                c.Num(w, "acpS", x.acpS, inc.acp.s);
                c.Num(w, "acpCoach", x.acpCoach, inc.acp.coach, true);
            }
            c.Num(w, "boards.length", x.boards.Length, inc.boards.Count, true);
            for (int i = 0; i < x.boards.Length && i < inc.boards.Count; i++)
            {
                string wb = $"initial boards[{i}]";
                c.Num(wb, "s", x.boards[i].s, inc.boards[i].s);
                c.Str(wb, "kind", x.boards[i].kind, inc.boards[i].kind);
                c.Str(wb, "label", x.boards[i].label, inc.boards[i].label);
            }

            c.Num(w, "ai.length", r.ai.Length, run.aiTrains.Count, true);
            for (int i = 0; i < r.ai.Length && i < run.aiTrains.Count; i++)
            {
                string wa = $"initial ai[{i}] ({r.ai[i].id})";
                c.Str(wa, "id", r.ai[i].id, run.aiTrains[i].id);
                c.Num(wa, "length", r.ai[i].length, run.aiTrains[i].length);
                c.Num(wa, "departAt", r.ai[i].departAt, run.aiTrains[i].departAt);
                c.Num(wa, "startFront", r.ai[i].startFront, run.aiTrains[i].startFront);
                c.Num(wa, "stopFront", r.ai[i].stopFront, run.aiTrains[i].stopFront);
                c.Num(wa, "maxKmh", r.ai[i].maxKmh, run.aiTrains[i].maxKmh);
            }
        }

        private static void CheckReception(Check c, RrRun r, RunState run)
        {
            const string w = "reception";
            var e = r.reception;
            var a = run.reception;
            c.Bool(w, "on", e.on, a != null);
            if (!e.on || a == null) return;
            c.Str(w, "lineId", e.lineId, a.lineId);
            c.Str(w, "platform", e.platform, a.platform);
            c.Num(w, "side", e.side, a.side, true);
            c.Num(w, "lat", e.lat, a.lat);
            c.Num(w, "xFrom", e.xFrom, a.xFrom);
            c.Num(w, "xTo", e.xTo, a.xTo);
            c.Num(w, "limitFrom", e.limitFrom, a.limitFrom);
            c.Num(w, "limitTo", e.limitTo, a.limitTo);
            c.Num(w, "kmh", e.kmh, a.kmh, true);
        }

        private static int AiStateId(string s) => s == "waiting" ? 0 : s == "running" ? 1 : s == "arrived" ? 2 : 3;

        private static void CheckMulti(Check c, RrMulti m, RunState run, int i, string w)
        {
            c.Num(w, "extraAi.length", m.extraAi.Length, run.extraAi.Count, true);
            c.Num(w, "playerOffset", m.playerOffset[i], run.PlayerOffsetAt(run.train.routeDistanceD));
            var b = run.boarding;
            c.Str(w, "boarding phase", m.boardPhase[i], b.phase.ToString().ToLowerInvariant());
            c.Num(w, "boarding side", m.boardSide[i], b.side, true);
            c.Num(w, "boarding doors", m.doors[i], b.doors, true);
            c.Num(w, "alightFrac", m.alightFrac[i], b.alightFrac);
            c.Num(w, "boardFrac", m.boardFrac[i], b.boardFrac);
            c.Num(w, "openT", m.openT[i], b.openT);
            for (int k = 0; k < m.extraAi.Length && k < run.extraAi.Count; k++)
            {
                var e = m.extraAi[k];
                var x = run.extraAi[k];
                string id = "extra." + e.id + ".";
                c.Num(w, id + "length", e.length, x.length);
                c.Num(w, id + "front", e.front[i], x.front);
                c.Num(w, id + "speed", e.speed[i], x.speed);
                c.Num(w, id + "state", e.state[i], AiStateId(x.state), true);
                c.Num(w, id + "haltIndex", e.haltIndex[i], x.haltIndex, true);
            }
        }

        // ── one sample row: all 61 columns + the AI trains ──
        private static void CheckRow(Check c, RrRun r, RunState run, int i)
        {
            var s = r.samples;
            var t = run.train;
            var k = run.kavach;
            var v = run.vcd;
            var j = run.journey;
            var st = run.stats;
            var inc = run.incidents;
            string w = $"sample row {i} (step {(int)s.step[i]}, t {F(s.t[i])} s; grade {F(run.lastGrade)}, curvature {F(run.lastCurvature)}, mu {F(run.lastMu)})";

            c.Num(w, "step", s.step[i], run.step, true);
            c.Num(w, "t", s.t[i], run.step * r.setup.dt);
            c.Num(w, "front", s.front[i], t.routeDistanceD);
            c.Num(w, "speedMps", s.speedMps[i], t.speedMpsD);
            c.Num(w, "lever", s.lever[i], t.leverD);
            c.Num(w, "brakeHandle", s.brakeHandle[i], t.brakeHandleD);
            c.Num(w, "bp", s.bp[i], t.bpD);
            c.Num(w, "bc", s.bc[i], t.bcD);
            c.Num(w, "brakeSignal", s.brakeSignal[i], t.brakeSignalD);
            c.Num(w, "teActual", s.teActual[i], t.teActualD);
            c.Num(w, "direction", s.direction[i], (int)t.direction, true);
            c.Num(w, "emergency", s.emergency[i], t.emergency ? 1 : 0, true);
            c.Num(w, "tractionCut", s.tractionCut[i], t.tractionCut ? 1 : 0, true);
            c.Num(w, "slipping", s.slipping[i], t.slipping ? 1 : 0, true);
            c.Num(w, "grade", s.grade[i], run.lastGrade);
            c.Num(w, "curvature", s.curvature[i], run.lastCurvature);
            c.Num(w, "mu", s.mu[i], run.lastMu);
            c.Num(w, "limitKmh", s.limitKmh[i], RunLoop.CurrentSpeedLimit(run));
            c.Str(w, "kavachState", s.kavachState[i], RunLoop.StateId(k.state));
            c.Num(w, "kavachPermittedKmh", s.kavachPermittedKmh[i], k.permittedKmhD);
            c.Num(w, "kavachBrakeDemand", s.kavachBrakeDemand[i], k.brakeDemandD);
            c.Num(w, "kavachThrottleOff", s.kavachThrottleOff[i], k.throttleOff ? 1 : 0, true);
            c.Str(w, "kavachTargetKind", s.kavachTargetKind[i], k.target.HasValue ? k.target.Value.label : "");
            c.Num(w, "kavachTargetDistance", s.kavachTargetDistance[i], k.target.HasValue ? k.target.Value.distance : -1);
            c.Num(w, "kavachInterventionsK", s.kavachInterventionsK[i], k.interventions, true);
            c.Str(w, "vcdPhase", s.vcdPhase[i], RunLoop.PhaseId(v.phase));
            c.Num(w, "vcdTimer", s.vcdTimer[i], v.timer);
            c.Num(w, "vcdWarnT", s.vcdWarnT[i], v.warnT);
            c.Num(w, "vcdPenaltyT", s.vcdPenaltyT[i], v.penaltyT);
            c.Str(w, "journeyState", s.journeyState[i], Journey.StateId(j.state));
            c.Num(w, "stopIndex", s.stopIndex[i], j.stopIndex, true);
            c.Num(w, "dwellTimer", s.dwellTimer[i], j.dwellTimer);
            c.Num(w, "stopTimer", s.stopTimer[i], j.stopTimer);
            c.Num(w, "elapsed", s.elapsed[i], j.elapsed);
            c.Num(w, "overspeedSeconds", s.overspeedSeconds[i], j.overspeedSeconds);
            c.Num(w, "maxOverspeedKmh", s.maxOverspeedKmh[i], j.maxOverspeedKmh);
            c.Num(w, "emergencyUsed", s.emergencyUsed[i], j.emergencyUsed ? 1 : 0, true);
            c.Num(w, "earlyDepartures", s.earlyDepartures[i], j.earlyDepartures, true);
            c.Num(w, "spadPenalties", s.spadPenalties[i], j.spadPenalties, true);
            c.Num(w, "rightAwayCount", s.rightAwayCount[i], j.rightAway.Count, true);
            var ns = Signalling.NextSignal(run.signalling, t.routeDistanceD);
            c.Num(w, "nextSignalId", s.nextSignalId[i], ns.HasValue ? ns.Value.signal.id : -1, true);
            c.Str(w, "nextSignalAspect", s.nextSignalAspect[i], ns.HasValue ? ns.Value.signal.aspect : "");
            c.Num(w, "nextSignalDistance", s.nextSignalDistance[i], ns.HasValue ? ns.Value.signal.s - t.routeDistanceD : -1);
            c.Num(w, "signalsPassed", s.signalsPassed[i], run.signalling.passed, true);
            c.Str(w, "acpPhase", s.acpPhase[i], inc.acp != null ? inc.acp.phase : "");
            c.Num(w, "acpResetLeft", s.acpResetLeft[i], inc.acp != null ? inc.acp.resetLeft : -1);
            c.Num(w, "restrictionKmh", s.restrictionKmh[i], inc.restriction != null ? inc.restriction.kmh : -1, true);
            c.Num(w, "tsrMaxOverKmh", s.tsrMaxOverKmh[i], inc.tsr != null ? inc.tsr.maxOverKmh : -1);
            c.Num(w, "energyKWh", s.energyKWh[i], st.EnergyKWhExact);
            c.Num(w, "regenKWh", s.regenKWh[i], st.RegenKWhExact);
            c.Num(w, "distanceM", s.distanceM[i], st.DistanceMExact);
            c.Num(w, "peakAccel", s.peakAccel[i], st.PeakAccelExact);
            c.Num(w, "peakDecel", s.peakDecel[i], st.PeakDecelExact);
            c.Num(w, "peakJerk", s.peakJerk[i], st.PeakJerkExact);
            c.Num(w, "spads", s.spads[i], st.spads, true);
            c.Num(w, "emergencies", s.emergencies[i], st.emergencies, true);
            c.Num(w, "vcdPenalties", s.vcdPenalties[i], st.vcdPenalties, true);
            c.Num(w, "kavachInterventions", s.kavachInterventions[i], st.kavachInterventions, true);
            c.Num(w, "slipSeconds", s.slipSeconds[i], st.SlipSecondsExact);
            c.Num(w, "guardSignals", s.guardSignals[i], st.guardSignals, true);
            c.Num(w, "guardAcks", s.guardAcks[i], st.guardAcks, true);

            CheckMulti(c, r.multi, run, i, w);
            for (int a = 0; a < r.ai.Length && a < run.aiTrains.Count; a++)
            {
                var e = r.ai[a];
                var x = run.aiTrains[a];
                string id = "ai." + e.id + ".";
                c.Num(w, id + "front", e.front[i], x.front);
                c.Num(w, id + "speed", e.speed[i], x.speed);
                c.Num(w, id + "state", e.state[i], x.state == "waiting" ? 0 : x.state == "running" ? 1 : 2, true);
                c.Num(w, id + "dwellLeft", e.dwellLeft[i], x.dwellLeft);
                c.Num(w, id + "haltIndex", e.haltIndex[i], x.haltIndex, true);
            }
        }

        private static void CheckResult(Check c, RrRun r, RunState run)
        {
            var x = r.result;
            var j = run.journey;
            var res = j.result;
            const string w = "result";
            string ended = run.completed ? (run.failed ? "failed" : "completed") : "timeLimit";
            c.Str(w, "ended", x.ended, ended);
            c.Num(w, "steps", x.steps, run.step, true);
            c.Num(w, "finalFront", x.finalFront, run.train.routeDistanceD);
            c.Num(w, "distanceTravelled", x.distanceTravelled, run.train.distanceTravelledD);
            c.Num(w, "maxSpeedKmh", x.maxSpeedKmh, run.train.maxSpeedReachedMpsD * 3.6);
            c.Bool(w, "hasResult", x.hasResult, res != null);
            c.Bool(w, "failed", x.failed, run.failed);
            c.Str(w, "reason", x.reason, run.failReason);
            c.Num(w, "elapsed", x.elapsed, res != null ? res.elapsed : j.elapsed);
            c.Num(w, "stopOffset", x.stopOffset, res != null ? res.stopOffset : 0);
            c.Str(w, "stopRating", x.stopRating, res != null ? res.stopRating : "");
            c.Num(w, "overspeedSeconds", x.overspeedSeconds, res != null ? res.overspeedSeconds : j.overspeedSeconds);
            c.Num(w, "maxOverspeedKmh", x.maxOverspeedKmh, res != null ? res.maxOverspeedKmh : j.maxOverspeedKmh);
            c.Bool(w, "emergencyUsed", x.emergencyUsed, res != null ? res.emergencyUsed : j.emergencyUsed);
            int missed = 0;
            foreach (var sr in j.stopResults) if (sr.missed) missed++;
            c.Num(w, "missedStops", x.missedStops, res != null ? res.missedStops : missed, true);
            c.Num(w, "earlyDepartures", x.earlyDepartures, res != null ? res.earlyDepartures : j.earlyDepartures, true);
            c.Num(w, "spads", x.spads, res != null ? res.spads : j.spadPenalties, true);
            c.Num(w, "lateSeconds", x.lateSeconds, res != null ? res.lateSeconds : 0);
            c.Num(w, "score", x.score, res != null ? res.score : -1, true);

            var stops = res != null ? res.stops : j.stopResults;
            c.Num(w, "stops.length", x.stops.Length, stops.Count, true);
            for (int i = 0; i < x.stops.Length && i < stops.Count; i++)
            {
                string ws = $"result stops[{i}]";
                c.Str(ws, "stationId", x.stops[i].stationId, stops[i].stationId);
                c.Str(ws, "name", x.stops[i].name, stops[i].name);
                c.Bool(ws, "missed", x.stops[i].missed, stops[i].missed);
                c.Num(ws, "offset", x.stops[i].offset, stops[i].offset);
                c.Str(ws, "rating", x.stops[i].rating, stops[i].rating);
                c.Num(ws, "arrivedAt", x.stops[i].arrivedAt, stops[i].arrivedAt);
                c.Num(ws, "scheduled", x.stops[i].scheduled, stops[i].scheduled, true);
                c.Num(ws, "late", x.stops[i].late, stops[i].late);
            }
            var incs = run.resultIncidents ?? Incidents.Summarize(run.incidents);
            c.Num(w, "incidents.length", x.incidents.Length, incs.Count, true);
            for (int i = 0; i < x.incidents.Length && i < incs.Count; i++)
            {
                string wi = $"result incidents[{i}]";
                c.Str(wi, "kind", x.incidents[i].kind, incs[i].kind);
                c.Str(wi, "title", x.incidents[i].title, incs[i].title);
                c.Bool(wi, "ok", x.incidents[i].ok, incs[i].ok);
                c.Str(wi, "note", x.incidents[i].note, incs[i].note);
            }
            c.Str(w, "hornLastCode", x.hornLastCode, run.horn.lastCode);
        }

        /// <summary>Build the run as recorded (RECORDED_RUN_SPEC.md §1).</summary>
        public static RunState Build(RrRun r)
        {
            var route = RouteLoader.LoadById(r.setup.routeId);
            Assert.IsNotNull(route, "route " + r.setup.routeId + " did not load from Resources/Routes");
            var settings = new GameSettings
            {
                locomotive = r.setup.locomotive, coachLivery = r.setup.coachLivery, difficulty = r.setup.difficulty,
                kavach = r.setup.kavach, incidents = r.setup.incidents, timeOfDay = r.setup.timeOfDay, weather = r.setup.weather, coachCount = r.setup.coachCount,
            };
            var input = ConfigLoader.RunInputFor(route, settings, r.setup.signalSeed, r.setup.incidentSeed, null, r.setup.rich, () => r.setup.receptionRand);
            input.holdChance = r.setup.holdChance;
            return RunSetup.Create(input);
        }

        private static void Replay(string id)
        {
            RrRun r = null;
            foreach (var x in Data().runs) if (x.id == id) r = x;
            Assert.IsNotNull(r, "run " + id + " is not in recorded-runs.json");
            var c = new Check();
            var run = Build(r);

            CheckInitial(c, r, run);
            CheckReception(c, r, run);
            if (c.first != null) Assert.Fail($"[{id}] setup differs (seeds/config, not the loop) — {c.first}");

            var all = AllSignals(run);
            var lastAspect = new string[all.Count];
            for (int i = 0; i < all.Count; i++) lastAspect[i] = all[i].aspect;

            var ctl = r.controls;
            var s = r.samples;
            int ci = -1, si = 0, ai = 0, ei = 0;
            double dt = r.setup.dt;

            CheckRow(c, r, run, si++); // step 0: the state the setup leaves

            while (c.first == null && !run.completed && run.step < r.result.steps)
            {
                int n = run.step + 1;
                while (ci + 1 < ctl.step.Length && ctl.step[ci + 1] <= n) ci++;
                bool press = ci >= 0 && ctl.step[ci] == n;
                var controls = new RunControls
                {
                    leverUp = ctl.leverUp[ci] != 0, leverDown = ctl.leverDown[ci] != 0,
                    brakeApply = ctl.brakeApply[ci] != 0, brakeRelease = ctl.brakeRelease[ci] != 0,
                    horn = ctl.horn[ci] != 0, sand = ctl.sand[ci] != 0,
                    ack = press && ctl.ack[ci] != 0, emergency = press && ctl.emergency[ci] != 0, reverser = press && ctl.reverser[ci] != 0,
                    rain = ctl.rain[ci], fog = ctl.fog[ci],
                };
                RunLoop.Step(run, controls, dt);
                string w = $"step {n} (t {F(n * dt)} s)";

                // aspect changes, in the recorder's order (up signals, then down)
                for (int i = 0; i < all.Count; i++)
                {
                    if (all[i].aspect == lastAspect[i]) continue;
                    lastAspect[i] = all[i].aspect;
                    if (ai >= r.aspectChanges.Length || r.aspectChanges[ai].step != n)
                    {
                        string next = ai < r.aspectChanges.Length ? $"next recorded change is at step {r.aspectChanges[ai].step} (signal {r.aspectChanges[ai].id} → {r.aspectChanges[ai].aspect})" : "no more recorded";
                        c.Fail(w, "aspect change", next, $"signal {all[i].id} ({all[i].name}) → {all[i].aspect}");
                        break;
                    }
                    var e = r.aspectChanges[ai++];
                    c.Num(w, "aspectChange.id", e.id, all[i].id, true);
                    c.Str(w, $"aspect of signal {e.id}", e.aspect, all[i].aspect);
                }
                if (c.first == null && ai < r.aspectChanges.Length && r.aspectChanges[ai].step <= n)
                    c.Fail(w, "aspect change", $"signal {r.aspectChanges[ai].id} → {r.aspectChanges[ai].aspect} at step {r.aspectChanges[ai].step}", "no change");

                // events of this step, in order
                for (int i = 0; i < run.events.Count && c.first == null; i++)
                {
                    var a = run.events[i];
                    if (ei >= r.events.Length || r.events[ei].step != n)
                    {
                        string next = ei < r.events.Length ? $"next recorded event is {r.events[ei].kind}/{r.events[ei].name} at step {r.events[ei].step}" : "no more recorded";
                        c.Fail(w, "event", next, $"{a.kind}/{a.name}");
                        break;
                    }
                    var e = r.events[ei++];
                    c.Num(w, "event.step", e.step, a.step, true);
                    c.Str(w, "event.kind", e.kind, a.kind);
                    c.Str(w, $"event {e.kind} name", e.name, a.name);
                    c.Num(w, $"event {e.kind}/{e.name} signalId", e.signalId, a.signalId, true);
                    c.Num(w, $"event {e.kind}/{e.name} value", e.value, a.value);
                    c.Str(w, $"event {e.kind}/{e.name} station", e.station, a.station);
                }
                if (c.first == null && ei < r.events.Length && r.events[ei].step <= n)
                    c.Fail(w, "event", $"{r.events[ei].kind}/{r.events[ei].name} at step {r.events[ei].step}", "none");

                // sample rows
                if (c.first == null && si < s.step.Length && (int)s.step[si] == n) CheckRow(c, r, run, si++);
            }

            if (c.first == null)
            {
                if (si != s.step.Length) c.Fail("end", "sample rows compared", s.step.Length.ToString(), si.ToString());
                if (ai != r.aspectChanges.Length) c.Fail("end", "aspect changes matched", r.aspectChanges.Length.ToString(), ai.ToString());
                if (ei != r.events.Length) c.Fail("end", "events matched", r.events.Length.ToString(), ei.ToString());
                CheckResult(c, r, run);
            }

            string summary = $"[RecordedRun] {id}: {run.step} steps, {si}/{s.step.Length} rows, {ai}/{r.aspectChanges.Length} aspect changes, " +
                             $"{ei}/{r.events.Length} events. Largest |error| per column: {c.Summary()}";
            Debug.Log(summary);
            if (c.first != null) Assert.Fail($"[{id}] first difference — {c.first}\n{summary}");
        }
    }
}
