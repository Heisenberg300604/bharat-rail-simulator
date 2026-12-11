// SignallingJourneyGoldenTests — Signalling.cs, JourneyManager.cs and Incidents.cs against
// the web modules (signalling.js, journeyManager.js, incidents.js).
//
// Data: TestData/signalling-journey.json, written by web/scripts/golden/signalling-journey.mjs
// (every expected value computed by the web code; inputs are float-exact so both sides
// see identical numbers). Runs replay a recorded front/speed timeline step by step in the
// web SimulationDriver order: updateJourney → updateIncidents → updateSignalling → SPAD /
// passedAuthorised handling → journey events.
//
// Tolerances: discrete state (aspects, flags, counters, strings, events) exact; doubles
// (timers, scores' inputs, distances) 1e-9 relative (the C# keeps the web's double
// arithmetic, so they should be bit-identical); nextSignal distance (a float field) 1e-3 m.

using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Simulation;

namespace BharatRailSim.Tests
{
    public class SignallingJourneyGoldenTests
    {
        // ───────────────────────── JSON (JsonUtility) ─────────────────────────

        [Serializable] public class Root
        {
            public RouteIn[] routes;
            public PrngCase[] prng;
            public SignalList[] signalLists;
            public CreateCase[] creates;
            public NextCase[] nextCases;
            public PlanCase[] plans;
            public BoardCase[] boardCases;
            public XYd[] lateness;
            public XYs[] ratings;
            public SummaryCase[] summaryCases;
            public RunCase[] runs;
        }
        [Serializable] public class Span { public float a; public float b; }
        [Serializable] public class StopIn { public string stationId; public string name; public float marker; public float halfLength; public float dwell; public float scheduled; public bool final; }
        [Serializable] public class JourneyIn
        {
            public float startDistance; public float stopMarker; public float stopZoneHalfLength; public float approachDistance;
            public float stopHoldSeconds; public string destinationId; public float bufferStop; public StopIn[] stops;
        }
        [Serializable] public class LimitIn { public float from; public float to; public float kmh; public string reason; }
        [Serializable] public class RouteIn
        {
            public string id; public bool @double; public SignalDef[] signals; public StationDef[] stations; public JourneyIn journey;
            public LimitIn[] speedLimits; public float[] levelCrossings; public Span[] blocked;
        }
        [Serializable] public class PrngCase { public int seed; public double[] values; }
        [Serializable] public class SigOut { public int id; public float s; public float lat; public bool rev; public string kind; public string stationId; public string name; public int stopIdx; public bool final; }
        [Serializable] public class SignalList { public string route; public bool fourAspect; public float bufferStop; public SigOut[] up; public SigOut[] down; }
        [Serializable] public class CreateCase { public int route; public int seed; public double holdChance; public string held; public double[] holdWaits; }
        [Serializable] public class NextCase { public int route; public float front; public float range; public int id; public double distance; }
        [Serializable] public class TsrOut { public float from; public float to; public float kmh; public string reason; public double maxOverKmh; }
        [Serializable] public class BoardOut { public float s; public string kind; public string label; }
        [Serializable] public class FailedOut { public float s; public string name; public float waitS; public bool codeSounded; public bool passed; }
        [Serializable] public class AcpOut { public float s; public int coach; public string phase; public double resetLeft; public bool codeSounded; }
        [Serializable] public class DerailOut { public float s; public float from; public float to; public float lat; public int seed; }
        [Serializable] public class SumOut { public string kind; public string title; public bool ok; public string note; }
        [Serializable] public class PlanOut
        {
            public bool hasTsr; public TsrOut tsr; public BoardOut[] boards; public bool hasFailed; public FailedOut failed;
            public bool hasAcp; public AcpOut acp; public bool hasDerail; public DerailOut derail; public int limitsCount; public SumOut[] summary;
        }
        [Serializable] public class PlanCase
        {
            public int route; public string mode; public int seed; public bool passenger; public int coachCount; public bool night;
            public Span[] badSite; public PlanOut expected;
        }
        [Serializable] public class TsrIn { public float from; public float to; public float kmh; }
        [Serializable] public class BoardCase { public TsrIn tsr; public BoardOut[] boards; }
        [Serializable] public class XYd { public double x; public double y; }
        [Serializable] public class XYs { public double x; public string y; }
        [Serializable] public class SummaryCase
        {
            public bool hasTsr; public float tsrFrom; public float tsrKmh; public double tsrMaxOver; public bool derailment;
            public bool hasFailed; public string failedName; public bool failedPassed; public bool failedCode;
            public bool hasAcp; public string acpPhase; public int acpCoach; public bool acpCode; public SumOut[] summary;
        }
        [Serializable] public class HornIn { public int k; public string code; }
        [Serializable] public class AiIn { public double startFront; public double speed; public double length; public int departStep; }
        [Serializable] public class CtrlIn { public float brake; public int direction; public float bp; public float throttle; }
        [Serializable] public class Sample
        {
            public int k; public float f; public string st; public int si; public double dw; public double sto; public double el;
            public double os; public double mo; public bool eu; public int ed; public int sp; public int nr; public string ra; public string h;
            public string u; public string d; public string hd; public string sd; public int ps; public int v; public double fw; public bool au;
            public double lm; public double il; public double rt; public string ap; public double ar; public double tm;
            public bool fp; public bool fc; public bool ac;
        }
        [Serializable] public class Ev { public int k; public string src; public string type; public int sig; }
        [Serializable] public class ResOut
        {
            public double elapsed; public double maxSpeedKmh; public double stopOffset; public string stopRating; public double overspeedSeconds;
            public double maxOverspeedKmh; public bool emergencyUsed; public int missedStops; public int earlyDepartures; public int spads;
            public float scheduled; public double lateSeconds; public int score;
        }
        [Serializable] public class StopOut { public string stationId; public string name; public bool missed; public double offset; public string rating; public double arrivedAt; public float scheduled; public double late; }
        [Serializable] public class RunCase
        {
            public string name; public int route; public int seed; public double holdChance; public string incMode; public int incSeed;
            public bool passenger; public int coachCount; public bool night; public bool obscured; public string spadMode; public string presetState;
            public float trainLength; public float dt; public int steps; public float startFront; public float[] speedVals; public int[] speedRuns;
            public string ctrl; public string emergency; public HornIn[] horn; public AiIn[] ai; public CtrlIn[] ctrlTable;
            public Sample[] samples; public Ev[] events; public bool completed; public ResOut result; public StopOut[] stops; public int scoreNow;
            public SumOut[] summary;
        }

        private static Root _data;
        private static Root Data
        {
            get
            {
                if (_data != null) return _data;
                string path = Path.Combine(Application.dataPath, "Tests/EditMode/TestData/signalling-journey.json");
                Assert.IsTrue(File.Exists(path), $"Golden file missing: {path} (run web/scripts/golden/signalling-journey.mjs and copy it)");
                _data = JsonUtility.FromJson<Root>(File.ReadAllText(path));
                return _data;
            }
        }

        // ───────────────────────── helpers ─────────────────────────

        // Unity's JsonUtility can parse a 17-digit double 1 ulp away from the value JS printed, so
        // "bit-identical" checks allow a few ulps (seen: 1 ulp on Mulberry32 draws and hold waits).
        private const double JsonParseUlps = 1e-15;

        private static bool Close(double e, double a, double rel = 1e-9)
        {
            if (double.IsInfinity(e) || double.IsInfinity(a)) return e == a;
            return Math.Abs(e - a) <= rel * Math.Max(1.0, Math.Abs(e));
        }

        /// <summary>Collects the first mismatch per case ("what: expected X, got Y").</summary>
        private sealed class Diff
        {
            public string first;
            public void Eq<T>(string what, T e, T a) { if (first == null && !EqualityComparer<T>.Default.Equals(e, a)) first = $"{what}: expected '{e}', got '{a}'"; }
            public void Near(string what, double e, double a, double rel = 1e-9) { if (first == null && !Close(e, a, rel)) first = $"{what}: expected {e:R}, got {a:R}"; }
        }

        private static string KindId(SignalKind k) => k switch
        {
            SignalKind.Home => "home",
            SignalKind.Distant => "distant",
            SignalKind.Starter => "starter",
            _ => "auto"
        };

        private static char AspectChar(string a) => a switch { Aspect.RED => 'r', Aspect.YELLOW => 'y', Aspect.YY => 'd', _ => 'g' };

        private static string Aspects(List<Signal> list)
        {
            var sb = new StringBuilder(list.Count);
            foreach (var s in list) sb.Append(AspectChar(s.aspect));
            return sb.ToString();
        }

        private static string Flags(List<Signal> list, Func<Signal, bool> f)
        {
            var sb = new StringBuilder(list.Count);
            foreach (var s in list) sb.Append(f(s) ? '1' : '0');
            return sb.ToString();
        }

        private static double Fin(double x) => double.IsInfinity(x) ? -1 : x;

        private static bool InSpan(Span[] spans, double s)
        {
            if (spans == null) return false;
            foreach (var b in spans) if (s > b.a && s < b.b) return true;
            return false;
        }

        // web speedLimitFor(limits, rear, front), double
        private static double SpeedLimitFor(SpeedLimit[] limits, double rear, double front)
        {
            double limit = double.PositiveInfinity;
            foreach (var l in limits) if (l.to > rear && l.from < front) limit = Math.Min(limit, l.kmh);
            return limit;
        }

        // JS Math.round
        private static double JsRound(double x)
        {
            double r = Math.Floor(x);
            if (x - r >= 0.5) r += 1;
            return r;
        }

        private static float Q(double x, double k) => (float)(JsRound(x * k) / k);

        private static JourneyConfig Cfg(RouteIn r)
        {
            var j = r.journey;
            var stops = new JourneyStop[j.stops?.Length ?? 0];
            for (int i = 0; i < stops.Length; i++)
            {
                var s = j.stops[i];
                stops[i] = new JourneyStop { stationId = s.stationId, name = s.name, marker = s.marker, halfLength = s.halfLength, dwell = s.dwell, scheduled = s.scheduled, final = s.final };
            }
            return new JourneyConfig
            {
                startDistance = j.startDistance, stopMarker = j.stopMarker, stopZoneHalfLength = j.stopZoneHalfLength,
                approachDistance = j.approachDistance, stopHoldSeconds = j.stopHoldSeconds, destinationId = j.destinationId, stops = stops
            };
        }

        private static SpeedLimit[] Limits(RouteIn r)
        {
            var a = new SpeedLimit[r.speedLimits.Length];
            for (int i = 0; i < a.Length; i++) a[i] = new SpeedLimit { from = r.speedLimits[i].from, to = r.speedLimits[i].to, kmh = r.speedLimits[i].kmh, reason = r.speedLimits[i].reason };
            return a;
        }

        private static IncidentRouteInfo RouteInfo(RouteIn r) => new IncidentRouteInfo
        {
            startDistance = r.journey.startDistance,
            stopMarker = r.journey.stopMarker,
            stations = r.stations,
            speedLimits = Limits(r),
            doubleLine = r.@double,
            levelCrossingPositions = r.levelCrossings ?? Array.Empty<float>(),
        };

        private static SignallingState CreateSig(RouteIn r, int seed, double holdChance)
        {
            var cfg = Cfg(r);
            return Signalling.Create(r.signals, r.stations, cfg.stops, r.journey.destinationId, r.@double, r.journey.bufferStop, seed, holdChance);
        }

        private static void CompareSummary(Diff d, string what, SumOut[] e, List<IncidentSummary> a)
        {
            d.Eq(what + " count", e.Length, a.Count);
            for (int i = 0; i < Math.Min(e.Length, a.Count); i++)
            {
                d.Eq($"{what}[{i}].kind", e[i].kind, a[i].kind);
                d.Eq($"{what}[{i}].title", e[i].title, a[i].title);
                d.Eq($"{what}[{i}].ok", e[i].ok, a[i].ok);
                d.Eq($"{what}[{i}].note", e[i].note, a[i].note);
            }
        }

        private static void Report(List<string> failures, int total, string label)
        {
            if (failures.Count > 0)
                Assert.Fail($"{failures.Count}/{total} {label} differ from the web. First ones:\n" + string.Join("\n", failures.GetRange(0, Math.Min(12, failures.Count))));
        }

        // ───────────────────────── tests ─────────────────────────

        [Test]
        public void Prng_MatchesWebMulberry32()
        {
            var failures = new List<string>();
            foreach (var c in Data.prng)
            {
                var r = Signalling.Seeded(c.seed);
                for (int i = 0; i < c.values.Length; i++)
                {
                    double a = r();
                    if (!Close(c.values[i], a, JsonParseUlps)) { failures.Add($"seed {c.seed} draw {i}: expected {c.values[i]:R}, got {a:R}"); break; }
                }
            }
            Report(failures, Data.prng.Length, "PRNG seeds");
        }

        [Test]
        public void CreateSignalling_ClassifiesNamesAndHoldsLikeWeb()
        {
            var failures = new List<string>();
            for (int ri = 0; ri < Data.routes.Length; ri++)
            {
                var r = Data.routes[ri];
                var e = Data.signalLists[ri];
                var st = CreateSig(r, 1, 0);
                var d = new Diff();
                d.Eq("fourAspect", e.fourAspect, st.fourAspect);
                d.Near("bufferStop", e.bufferStop, st.bufferStop);
                d.Eq("up count", e.up.Length, st.up.Count);
                d.Eq("down count", e.down.Length, st.down.Count);
                void Cmp(string dir, SigOut[] es, List<Signal> acts)
                {
                    for (int i = 0; i < Math.Min(es.Length, acts.Count); i++)
                    {
                        var x = es[i]; var y = acts[i];
                        string w = $"{dir}[{i}]";
                        d.Eq(w + ".id", x.id, y.id);
                        d.Eq(w + ".s", x.s, y.s);
                        d.Eq(w + ".rev", x.rev, y.rev);
                        d.Eq(w + ".kind", x.kind, KindId(y.kind));
                        d.Eq(w + ".stationId", x.stationId, y.stationId ?? "");
                        d.Eq(w + ".name", x.name, y.name);
                        d.Eq(w + ".stopIdx", x.stopIdx, y.stopIdx);
                        d.Eq(w + ".final", x.final, y.final);
                    }
                }
                Cmp("up", e.up, st.up);
                Cmp("down", e.down, st.down);
                if (d.first != null) failures.Add($"{r.id}: {d.first}");
            }
            foreach (var c in Data.creates)
            {
                var r = Data.routes[c.route];
                var st = CreateSig(r, c.seed, c.holdChance);
                var d = new Diff();
                d.Eq("held", c.held, Flags(st.up, s => s.held));
                int h = 0;
                foreach (var s in st.up)
                {
                    if (!s.held) continue;
                    if (h < c.holdWaits.Length) d.Near($"holdWait[{h}]", c.holdWaits[h], s.holdWait, JsonParseUlps);
                    h++;
                }
                d.Eq("held count", c.holdWaits.Length, h);
                if (d.first != null) failures.Add($"{r.id} seed {c.seed} holdChance {c.holdChance}: {d.first}");
            }
            Report(failures, Data.routes.Length + Data.creates.Length, "signalling creations");
        }

        [Test]
        public void NextSignal_AndNextStopSignalAfter_MatchWeb()
        {
            var failures = new List<string>();
            var cache = new Dictionary<int, SignallingState>();
            foreach (var c in Data.nextCases)
            {
                if (!cache.TryGetValue(c.route, out var st)) cache[c.route] = st = CreateSig(Data.routes[c.route], 1, 0);
                int id; double dist = 0;
                if (c.range < 0) id = Signalling.NextStopSignalAfter(st, c.front)?.id ?? -1;
                else
                {
                    var n = Signalling.NextSignal(st, c.front, c.range);
                    id = n.HasValue ? n.Value.signal.id : -1;
                    dist = n.HasValue ? n.Value.distance : 0;
                }
                if (id != c.id || Math.Abs(dist - c.distance) > 1e-3)
                    failures.Add($"{Data.routes[c.route].id} front {c.front:R} range {c.range}: expected #{c.id} at {c.distance:R}, got #{id} at {dist:R}");
            }
            Report(failures, Data.nextCases.Length, "next-signal lookups");
        }

        [Test]
        public void PlanIncidents_AllModesAndSeeds_MatchWeb()
        {
            var failures = new List<string>();
            foreach (var c in Data.plans)
            {
                var r = Data.routes[c.route];
                var info = RouteInfo(r);
                var autos = Signalling.AutoSignals(CreateSig(r, 1, 0));
                var bad = c.badSite;
                var st = Incidents.Plan(info, c.seed, c.mode, c.passenger, c.coachCount, c.night, autos,
                    s => InSpan(r.blocked, s), s => !InSpan(bad, s));
                var e = c.expected;
                var d = new Diff();
                d.Eq("hasTsr", e.hasTsr, st.tsr != null);
                if (e.hasTsr && st.tsr != null)
                {
                    d.Eq("tsr.from", e.tsr.from, st.tsr.from);
                    d.Eq("tsr.to", e.tsr.to, st.tsr.to);
                    d.Eq("tsr.kmh", e.tsr.kmh, st.tsr.kmh);
                    d.Eq("tsr.reason", e.tsr.reason, st.tsr.reason);
                    d.Near("tsr.maxOverKmh", e.tsr.maxOverKmh, st.tsr.maxOverKmh);
                }
                d.Eq("boards", e.boards.Length, st.boards.Count);
                for (int i = 0; i < Math.Min(e.boards.Length, st.boards.Count); i++)
                {
                    d.Eq($"board[{i}].s", e.boards[i].s, st.boards[i].s);
                    d.Eq($"board[{i}].kind", e.boards[i].kind, st.boards[i].kind);
                    d.Eq($"board[{i}].label", e.boards[i].label, st.boards[i].label);
                }
                d.Eq("hasFailed", e.hasFailed, st.failedSignal != null);
                if (e.hasFailed && st.failedSignal != null)
                {
                    d.Eq("failed.s", e.failed.s, st.failedSignal.s);
                    d.Eq("failed.name", e.failed.name, st.failedSignal.name);
                    d.Eq("failed.waitS", e.failed.waitS, st.failedSignal.waitS);
                    d.Eq("failed.codeSounded", e.failed.codeSounded, st.failedSignal.codeSounded);
                    d.Eq("failed.passed", e.failed.passed, st.failedSignal.passed);
                }
                d.Eq("hasAcp", e.hasAcp, st.acp != null);
                if (e.hasAcp && st.acp != null)
                {
                    d.Eq("acp.s", e.acp.s, st.acp.s);
                    d.Eq("acp.coach", e.acp.coach, st.acp.coach);
                    d.Eq("acp.phase", e.acp.phase, st.acp.phase);
                    d.Near("acp.resetLeft", e.acp.resetLeft, st.acp.resetLeft);
                }
                d.Eq("hasDerail", e.hasDerail, st.derailment != null);
                if (e.hasDerail && st.derailment != null)
                {
                    d.Eq("derail.s", e.derail.s, st.derailment.s);
                    d.Eq("derail.from", e.derail.from, st.derailment.from);
                    d.Eq("derail.to", e.derail.to, st.derailment.to);
                    d.Eq("derail.lat", e.derail.lat, st.derailment.lat);
                    d.Eq("derail.seed", e.derail.seed, st.derailment.seed);
                }
                var lim = Incidents.RunSpeedLimits(info.speedLimits, st);
                d.Eq("runSpeedLimits count", e.limitsCount, lim.Length);
                if (st.tsr != null && lim.Length > 0)
                {
                    var last = lim[lim.Length - 1];
                    d.Eq("runSpeedLimits last", $"{st.tsr.from}-{st.tsr.to}@{st.tsr.kmh} {st.tsr.reason}", $"{last.from}-{last.to}@{last.kmh} {last.reason}");
                }
                CompareSummary(d, "summary", e.summary, Incidents.Summarize(st));
                if (d.first != null) failures.Add($"{r.id} mode {c.mode} seed {c.seed} (passenger {c.passenger}, coaches {c.coachCount}, night {c.night}, badSite {c.badSite.Length}): {d.first}");
            }
            Report(failures, Data.plans.Length, "incident plans");
        }

        [Test]
        public void SmallRules_BoardsLatenessRatingsSummaries_MatchWeb()
        {
            var failures = new List<string>();
            foreach (var c in Data.boardCases)
            {
                var b = Incidents.TsrBoards(new TsrData { from = c.tsr.from, to = c.tsr.to, kmh = c.tsr.kmh });
                var d = new Diff();
                d.Eq("count", c.boards.Length, b.Count);
                for (int i = 0; i < Math.Min(b.Count, c.boards.Length); i++)
                {
                    d.Eq($"[{i}].s", c.boards[i].s, b[i].s);
                    d.Eq($"[{i}].kind", c.boards[i].kind, b[i].kind);
                    d.Eq($"[{i}].label", c.boards[i].label, b[i].label);
                }
                if (d.first != null) failures.Add($"tsrBoards {c.tsr.from}: {d.first}");
            }
            foreach (var c in Data.lateness)
                if (!Close(c.y, Journey.LatenessPenalty(c.x))) failures.Add($"latenessPenalty({c.x:R}): expected {c.y:R}, got {Journey.LatenessPenalty(c.x):R}");
            foreach (var c in Data.ratings)
                if (c.y != Journey.RateStop(c.x)) failures.Add($"rateStop({c.x:R}): expected {c.y}, got {Journey.RateStop(c.x)}");
            for (int i = 0; i < Data.summaryCases.Length; i++)
            {
                var c = Data.summaryCases[i];
                var st = new IncidentState();
                if (c.hasTsr) st.tsr = new TsrData { from = c.tsrFrom, to = c.tsrFrom + 400, kmh = c.tsrKmh, maxOverKmh = c.tsrMaxOver };
                if (c.derailment) st.derailment = new DerailmentSite();
                if (c.hasFailed) st.failedSignal = new FailedSignalData { name = c.failedName, passed = c.failedPassed, codeSounded = c.failedCode };
                if (c.hasAcp) st.acp = new AcpData { phase = c.acpPhase, coach = c.acpCoach, codeSounded = c.acpCode };
                var d = new Diff();
                CompareSummary(d, "summary", c.summary, Incidents.Summarize(st));
                if (d.first != null) failures.Add($"summary case {i}: {d.first}");
            }
            Report(failures, Data.boardCases.Length + Data.lateness.Length + Data.ratings.Length + Data.summaryCases.Length, "small rule cases");
        }

        [Test]
        public void RecordedRuns_JourneySignallingIncidents_MatchWebStepByStep()
        {
            var failures = new List<string>();
            foreach (var run in Data.runs)
            {
                string diff = ReplayRun(run);
                if (diff != null) failures.Add($"[{run.name}] {diff}");
            }
            Report(failures, Data.runs.Length, "recorded runs");
        }

        /// <summary>Replays one run; returns the first difference or null.</summary>
        private static string ReplayRun(RunCase run)
        {
            var r = Data.routes[run.route];
            var cfg = Cfg(r);
            var info = RouteInfo(r);
            var sg = Signalling.Create(r.signals, r.stations, cfg.stops, r.journey.destinationId, r.@double, r.journey.bufferStop, run.seed, run.holdChance);
            var inc = Incidents.Plan(info, run.incSeed, run.incMode, run.passenger, run.coachCount, run.night,
                Signalling.AutoSignals(sg), s => InSpan(r.blocked, s));
            if (inc.failedSignal != null) Signalling.FailSignal(sg, inc.failedSignal.s, inc.failedSignal.waitS);
            var limits = Incidents.RunSpeedLimits(info.speedLimits, inc);
            var journey = new Journey();
            if (!string.IsNullOrEmpty(run.presetState))
                foreach (JourneyState s in Enum.GetValues(typeof(JourneyState)))
                    if (Journey.StateId(s) == run.presetState) journey.state = s;

            double dt = run.dt;
            double L = run.trainLength;
            var horn = new Dictionary<int, string>();
            foreach (var h in run.horn) horn[h.k] = h.code;
            var speeds = new float[run.steps];
            for (int i = 0, k = 0; i < run.speedVals.Length; i++)
                for (int n = 0; n < run.speedRuns[i]; n++) speeds[k++] = run.speedVals[i];

            float front = run.startFront;
            double maxSpeed = 0;
            int si = 0, ei = 0;
            var spans = new List<float[]>();
            var d = new Diff();

            for (int k = 0; k < run.steps; k++)
            {
                // ---- recorded inputs (the scripted driver's output on the web)
                float speed = speeds[k];
                int c = run.ctrl[k] - '0';
                bool reverse = c >= 5;
                var ctrl = run.ctrlTable[c % 5];
                bool emergency = run.emergency[k] == '1';
                front = Q(reverse ? (double)front - (double)speed * dt : (double)front + (double)speed * dt, 256);
                maxSpeed = Math.Max(maxSpeed, speed);
                horn.TryGetValue(k, out string hornCode);

                // ---- the modules, in SimulationDriver order
                double lim = Math.Min(SpeedLimitFor(limits, front - L, front), Incidents.IncidentLimitAt(inc, front));
                journey.Update((double)front, speed, emergency, maxSpeed, dt, cfg, lim);
                var fsg = inc.failedSignal;
                bool waitingAtFailed = fsg != null && !fsg.passed && (double)fsg.s - front > 0 && (double)fsg.s - front < 450 && speed < 0.5;
                var ie = Incidents.Update(inc, new IncidentContext { front = front, rear = front - L, speed = speed, dt = dt, hornCode = hornCode, waitingAtFailed = waitingAtFailed });
                spans.Clear();
                foreach (var a in run.ai)
                {
                    if (k < a.departStep) continue;
                    float af = (float)(a.startFront - a.speed * dt * (k - a.departStep));
                    if (af + a.length < 0) continue;
                    spans.Add(new[] { af, (float)(af + a.length) });
                }
                var se = Signalling.Update(sg, new SignallingContext
                {
                    front = front,
                    speed = speed,
                    dt = dt,
                    stopIndex = journey.stopIndex,
                    rightAway = journey.rightAway,
                    dwellDone = journey.state == JourneyState.Dwell && journey.dwellTimer < 4,
                    aiSpans = spans,
                });

                var got = new List<string>();
                foreach (var e in ie) got.Add($"inc:{e.type}:-1");
                foreach (var e in se)
                {
                    got.Add($"sig:{e.type}:{e.signal.id}");
                    if (e.type == "spad")
                    {
                        if (run.spadMode == "penalty") journey.spadPenalties++;
                    }
                    else if (e.type == "passedAuthorised")
                    {
                        var next = Signalling.NextStopSignalAfter(sg, e.signal.s);
                        Incidents.StartCautiousRun(inc, e.signal.s, next?.s, run.obscured);
                    }
                }
                foreach (var e in journey.events) got.Add($"jour:{e}:-1");
                journey.events.Clear();

                var want = new List<string>();
                while (ei < run.events.Length && run.events[ei].k == k) { var e = run.events[ei++]; want.Add($"{e.src}:{e.type}:{e.sig}"); }
                d.Eq($"step {k} events", string.Join(" ", want), string.Join(" ", got));

                if (si < run.samples.Length && run.samples[si].k == k)
                {
                    var s = run.samples[si++];
                    string w = $"step {k} ";
                    d.Eq(w + "front", s.f, front);
                    d.Eq(w + "state", s.st, Journey.StateId(journey.state));
                    d.Eq(w + "stopIndex", s.si, journey.stopIndex);
                    d.Near(w + "dwellTimer", s.dw, journey.dwellTimer);
                    d.Near(w + "stopTimer", s.sto, journey.stopTimer);
                    d.Near(w + "elapsed", s.el, journey.elapsed);
                    d.Near(w + "overspeedSeconds", s.os, journey.overspeedSeconds);
                    d.Near(w + "maxOverspeedKmh", s.mo, journey.maxOverspeedKmh);
                    d.Eq(w + "emergencyUsed", s.eu, journey.emergencyUsed);
                    d.Eq(w + "earlyDepartures", s.ed, journey.earlyDepartures);
                    d.Eq(w + "spadPenalties", s.sp, journey.spadPenalties);
                    d.Eq(w + "stopResults", s.nr, journey.stopResults.Count);
                    d.Eq(w + "rightAway", s.ra, string.Join(",", journey.rightAway));
                    d.Eq(w + "hint", s.h, Journey.JourneyHint(journey, cfg, front, speed, emergency ? 1 : ctrl.brake, ctrl.direction, ctrl.bp, ctrl.throttle));
                    d.Eq(w + "up aspects", s.u, Aspects(sg.up));
                    d.Eq(w + "down aspects", s.d, Aspects(sg.down));
                    d.Eq(w + "held", s.hd, Flags(sg.up, x => x.held));
                    d.Eq(w + "spad flags", s.sd, Flags(sg.up, x => x.spad));
                    d.Eq(w + "passed", s.ps, sg.passed);
                    d.Eq(w + "version", s.v, sg.version);
                    Signal failed = null;
                    foreach (var x in sg.up) if (x.failed) { failed = x; break; }
                    d.Near(w + "failWaited", s.fw, failed?.failWaited ?? 0);
                    d.Eq(w + "authorised", s.au, failed?.authorised ?? false);
                    d.Near(w + "limit", s.lm, Fin(lim));
                    d.Near(w + "incidentLimit", s.il, Fin(Incidents.IncidentLimitAt(inc, front)));
                    d.Near(w + "restriction.to", s.rt, inc.restriction != null ? inc.restriction.to : -1);
                    d.Eq(w + "acp.phase", s.ap, inc.acp?.phase ?? "");
                    d.Near(w + "acp.resetLeft", s.ar, inc.acp?.resetLeft ?? 0);
                    d.Near(w + "tsr.maxOverKmh", s.tm, inc.tsr?.maxOverKmh ?? 0);
                    d.Eq(w + "failed.passed", s.fp, inc.failedSignal?.passed ?? false);
                    d.Eq(w + "failed.codeSounded", s.fc, inc.failedSignal?.codeSounded ?? false);
                    d.Eq(w + "acp.codeSounded", s.ac, inc.acp?.codeSounded ?? false);
                }
                if (d.first != null) return d.first;
            }
            d.Eq("samples replayed", run.samples.Length, si);
            d.Eq("events replayed", run.events.Length, ei);

            // ---- the run card
            d.Eq("completed", run.completed, journey.result != null);
            if (run.completed && journey.result != null)
            {
                var e = run.result; var a = journey.result;
                d.Near("result.elapsed", e.elapsed, a.elapsed);
                d.Near("result.maxSpeedKmh", e.maxSpeedKmh, a.maxSpeedKmh);
                d.Near("result.stopOffset", e.stopOffset, a.stopOffset);
                d.Eq("result.stopRating", e.stopRating, a.stopRating);
                d.Near("result.overspeedSeconds", e.overspeedSeconds, a.overspeedSeconds);
                d.Near("result.maxOverspeedKmh", e.maxOverspeedKmh, a.maxOverspeedKmh);
                d.Eq("result.emergencyUsed", e.emergencyUsed, a.emergencyUsed);
                d.Eq("result.missedStops", e.missedStops, a.missedStops);
                d.Eq("result.earlyDepartures", e.earlyDepartures, a.earlyDepartures);
                d.Eq("result.spads", e.spads, a.spads);
                d.Eq("result.scheduled", e.scheduled, a.scheduled);
                d.Near("result.lateSeconds", e.lateSeconds, a.lateSeconds);
                d.Eq("result.score", e.score, a.score);
                d.Eq("result.stops", run.stops.Length, a.stops.Count);
            }
            d.Eq("stopResults", run.stops.Length, journey.stopResults.Count);
            for (int i = 0; i < Math.Min(run.stops.Length, journey.stopResults.Count); i++)
            {
                var e = run.stops[i]; var a = journey.stopResults[i];
                d.Eq($"stop[{i}].stationId", e.stationId, a.stationId);
                d.Eq($"stop[{i}].missed", e.missed, a.missed);
                d.Near($"stop[{i}].offset", e.offset, a.offset);
                d.Eq($"stop[{i}].rating", e.rating, a.rating ?? "");
                d.Near($"stop[{i}].arrivedAt", e.arrivedAt, a.arrivedAt);
                d.Eq($"stop[{i}].scheduled", e.scheduled, a.scheduled);
                d.Near($"stop[{i}].late", e.late, a.late);
            }
            d.Eq("scoreJourney(0, journey)", run.scoreNow, Journey.ScoreJourney(0, journey));
            CompareSummary(d, "summarizeIncidents", run.summary, Incidents.Summarize(inc));
            return d.first;
        }
    }
}
