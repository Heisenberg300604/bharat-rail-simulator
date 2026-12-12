// Incidents — C# port of web/src/game/simulation/incidents.js (line by line).
// Pure logic: no Unity imports except Mathf. Testable without a scene.
// Golden test: Tests/EditMode/SignallingJourneyGoldenTests.cs.
//
// Occasional events a loco pilot has to handle by the rulebook (ENHANCEMENTS_PLAN B5).
// Sources and game assumptions: web incidents.js header and web/docs/DRIVING_RULES.md §9.
// 1. CAUTION ORDER / TEMPORARY SPEED RESTRICTION for permanent-way work, GR 15.09(1)(d):
//    speed indicator 30 m before, caution indicator ≥ 800 m before, termination
//    indicators T/P and T/G beyond the end (IRFCA signalling FAQ pt 5). GAME ASSUMPTIONS:
//    30 km/h, site 250–550 m, T/P 600 m / T/G 700 m.
// 2. AUTOMATIC SIGNAL FAILED AT 'ON' — GR 9.02 (double line): stop in rear, wait
//    1 min by day / 2 min by night, whistle '-----', proceed with great caution to the
//    next stop signal; 8 km/h when the view is obscured (9.02(3)). GAME ASSUMPTION:
//    15 km/h with a clear view.
// 3. ALARM CHAIN PULLING (ACP): the vent valve drains the brake pipe until the coach is
//    reset by hand (CAMTECH; indiarailinfo FAQ 1949). Whistle 'o o --' (IRFCA). GAME
//    ASSUMPTION: 120 s to reset.
// 4. DERAILMENT SITE ON THE ADJACENT LINE (practice scenario): a caution order past
//    a derailed rake on the loop. GAME ASSUMPTIONS: 30 km/h, 520 m, main line clear.
//
// All planning arithmetic is double and uses the web's seeded PRNG
// (Signalling.Seeded), so the same seed gives the same plan as the web.

using System;
using System.Collections.Generic;

namespace BharatRailSim.Simulation
{
    public static class IncidentRules
    {
        public const float TsrKmh = 30f;
        public static readonly float[] TsrLength = { 250f, 550f };
        public const float CautionBefore = 800f;     // GR 15.09(1)(d): at least 800 m before the obstruction
        public const float SpeedBoardBefore = 30f;   // GR 15.09(1)(d)
        public const float TerminationP = 600f;      // beyond the end: longest passenger train (assumption)
        public const float TerminationG = 700f;      // longest goods train (assumption)
        public const float AutoWaitDay = 60f;        // GR 9.02(1)
        public const float AutoWaitNight = 120f;
        public const float AutoKmhObscured = 8f;     // GR 9.02(3)
        public const float AutoKmhClear = 15f;       // game assumption
        public const float AcpResetSeconds = 120f;   // game assumption
        public const double OccasionalChance = 0.5;
        public const float DerailKmh = 30f;          // game assumption
        public const float DerailHalf = 260f;        // restricted length either side of the site centre (game assumption)
        public const float DerailLoopHalf = 330f;    // the loop line the derailed rake stands on
        public const float DerailLat = 9f;           // loop centre-line, left of the up line
    }

    public static class IncidentModes
    {
        public static readonly string[] All = { "off", "occasional", "always", "derailment" };
        public static bool IsValid(string mode) => Array.IndexOf(All, mode) >= 0;
    }

    [Serializable]
    public class TsrData
    {
        public float from;
        public float to;
        public float kmh;
        public string reason;
        public double maxOverKmh;
    }

    [Serializable]
    public class TsrBoard
    {
        public float s;
        public string kind; // "caution", "tsrSpeed", "termination"
        public string label;
    }

    [Serializable]
    public class FailedSignalData
    {
        public float s;
        public string name;
        public float waitS;
        public bool codeSounded;
        public bool passed;
    }

    [Serializable]
    public class AcpData
    {
        public float s;
        public int coach;
        public string phase; // "pending", "venting", "resetting", "done"
        public double resetLeft;
        public bool codeSounded;
    }

    [Serializable]
    public class DerailmentSite
    {
        public float s;
        public float from;
        public float to;
        public float lat;
        public int seed;
    }

    [Serializable]
    public class RestrictionData
    {
        public float from;
        public float to;
        public float kmh;
    }

    public class IncidentState
    {
        public TsrData tsr;
        public List<TsrBoard> boards = new();
        public FailedSignalData failedSignal;
        public AcpData acp;
        public RestrictionData restriction;
        public DerailmentSite derailment;
    }

    public class IncidentEvent
    {
        public string type;
        // "acpPulled", "acpStopped", "acpReset", "restrictionEnded", "acpCode", "signalCode"
    }

    /// <summary>
    /// One step (web SimulationDriver: after updateJourney, before updateSignalling):
    /// front = train.routeDistance, rear = front − formation.totalLength (null = front, as the web default),
    /// speed (m/s), dt, hornCode = the code the horn reader finished THIS step (or null),
    /// waitingAtFailed = failedSignal exists, not passed, 0 &lt; fs.s − front &lt; 450 and speed &lt; 0.5.
    /// </summary>
    public struct IncidentContext
    {
        public double front;
        public double? rear;
        public double speed; // m/s
        public double dt;
        public string hornCode; // finished code or null
        public bool waitingAtFailed;
    }

    [Serializable]
    public class IncidentSummary
    {
        public string kind;
        public string title;
        public bool ok;
        public string note;
    }

    public struct IncidentInputs
    {
        public bool ventBp;
    }

    /// <summary>The route fields planIncidents reads (route.journey, stations, speedLimits, double, levelCrossings).</summary>
    public struct IncidentRouteInfo
    {
        public float startDistance;    // route.journey.startDistance
        public float stopMarker;       // route.journey.stopMarker
        public StationDef[] stations;
        public SpeedLimit[] speedLimits;
        public bool doubleLine;
        public float[] levelCrossingPositions; // route.levelCrossings[].s
    }

    public struct AutoSignalInfo
    {
        public float s;
        public string name;
    }

    public static class Incidents
    {
        private static readonly IReadOnlyList<IncidentEvent> NoEvents = Array.Empty<IncidentEvent>();

        public static IncidentState CreateState() => new IncidentState();

        // web speedLimitFor (trainSimulation.js), in double so the plan matches the web exactly
        private static double SpeedLimitFor(SpeedLimit[] limits, double rear, double front)
        {
            double limit = double.PositiveInfinity;
            if (limits != null)
                foreach (var l in limits) if (l.to > rear && l.from < front) limit = Math.Min(limit, l.kmh);
            return limit;
        }

        private static bool NearStation(StationDef[] stations, double a, double b, double margin)
        {
            foreach (var st in stations)
                if (b > st.platformStart - margin && a < st.platformEnd + margin) return true;
            return false;
        }

        /// <summary>
        /// Site for the derailment scenario; null when the route has no room.
        /// siteOk(s) → true where the ground beside the line is level enough for the loop.
        /// </summary>
        public static (DerailmentSite site, TsrData tsr)? PlanDerailment(
            IncidentRouteInfo route, Func<double> rand,
            Func<double, bool> blocked = null, Func<double, bool> siteOk = null)
        {
            blocked ??= _ => false;
            siteOk ??= _ => true;
            double start = route.startDistance;
            double end = route.stopMarker;
            var lcs = route.levelCrossingPositions ?? Array.Empty<float>();
            for (int i = 0; i < 160; i++)
            {
                double s = start + 700 + IncidentRules.CautionBefore + IncidentRules.DerailHalf + rand() * (end - start);
                double from = s - IncidentRules.DerailHalf;
                double to = s + IncidentRules.DerailHalf;
                if (from - IncidentRules.CautionBefore < start + 300 || to + IncidentRules.TerminationG > end - 400) continue;
                if (NearStation(route.stations, s - IncidentRules.DerailLoopHalf - 300, s + IncidentRules.DerailLoopHalf + 300, 0)) continue;
                bool lcNear = false;
                foreach (float lc in lcs) if (Math.Abs(lc - s) < IncidentRules.DerailLoopHalf + 150) { lcNear = true; break; }
                if (lcNear) continue;
                if (SpeedLimitFor(route.speedLimits, from - IncidentRules.CautionBefore, to) < IncidentRules.DerailKmh + 20) continue;
                bool ok = true;
                for (double k = -IncidentRules.DerailLoopHalf; k <= IncidentRules.DerailLoopHalf && ok; k += 40) ok = !blocked(s + k) && siteOk(s + k);
                foreach (double b in new[] { from - IncidentRules.CautionBefore, from - IncidentRules.SpeedBoardBefore, to + IncidentRules.TerminationP, to + IncidentRules.TerminationG })
                    if (blocked(b)) ok = false;
                if (!ok) continue;
                var site = new DerailmentSite
                {
                    s = (float)RulesJs.Round(s),
                    from = (float)RulesJs.Round(s - IncidentRules.DerailLoopHalf),
                    to = (float)RulesJs.Round(s + IncidentRules.DerailLoopHalf),
                    lat = IncidentRules.DerailLat,
                    seed = (int)Math.Floor(rand() * 1e6),
                };
                var tsr = new TsrData
                {
                    from = (float)RulesJs.Round(from),
                    to = (float)RulesJs.Round(to),
                    kmh = IncidentRules.DerailKmh,
                    reason = "Caution order: derailed coaches on the adjacent loop line, staff on line",
                };
                return (site, tsr);
            }
            return null;
        }

        /// <summary>Pick a site for a temporary restriction; null when the route has no room.</summary>
        private static TsrData PlanTsr(IncidentRouteInfo route, Func<double> rand, Func<double, bool> blocked)
        {
            double start = route.startDistance;
            double end = route.stopMarker;
            for (int i = 0; i < 80; i++)
            {
                double len = IncidentRules.TsrLength[0] + rand() * (IncidentRules.TsrLength[1] - IncidentRules.TsrLength[0]);
                double from = start + 900 + IncidentRules.CautionBefore + rand() * (end - start);
                double to = from + len;
                double boardsTo = to + IncidentRules.TerminationG;
                if (boardsTo > end - 400) continue;
                if (NearStation(route.stations, from - IncidentRules.CautionBefore, boardsTo, 250)) continue;
                if (SpeedLimitFor(route.speedLimits, from - IncidentRules.CautionBefore, to) < IncidentRules.TsrKmh + 20) continue;
                if (blocked(from - IncidentRules.CautionBefore) || blocked(from - IncidentRules.SpeedBoardBefore)
                    || blocked(to + IncidentRules.TerminationP) || blocked(to + IncidentRules.TerminationG)) continue;
                return new TsrData { from = (float)RulesJs.Round(from), to = (float)RulesJs.Round(to), kmh = IncidentRules.TsrKmh, reason = "Caution order: P-way work" };
            }
            return null;
        }

        /// <summary>Boards for a restriction: caution indicator, speed indicator, T/P and T/G.</summary>
        public static List<TsrBoard> TsrBoards(TsrData tsr)
        {
            if (tsr == null) return new List<TsrBoard>();
            return new List<TsrBoard>
            {
                new() { s = tsr.from - IncidentRules.CautionBefore, kind = "caution", label = "" },
                new() { s = tsr.from - IncidentRules.SpeedBoardBefore, kind = "tsrSpeed", label = RulesJs.Num(tsr.kmh) },
                new() { s = tsr.to + IncidentRules.TerminationP, kind = "termination", label = "T/P" },
                new() { s = tsr.to + IncidentRules.TerminationG, kind = "termination", label = "T/G" },
            };
        }

        /// <summary>
        /// web planIncidents(route, { seed, mode, passenger, coachCount, night, autoSignals, blocked, siteOk }).
        /// mode: "off" | "occasional" | "always" | "derailment" (anything else = off).
        /// autoSignals = Signalling.AutoSignals(signalling); blocked(s) = tunnelAt(s, 15) || bridgeAt(s, 15).
        /// Web resetJourney then calls Signalling.FailSignal(sg, failedSignal.s, failedSignal.waitS)
        /// and runLimits = RunSpeedLimits(route limits, state).
        /// </summary>
        public static IncidentState Plan(IncidentRouteInfo route, int seed = 1,
            string mode = "off", bool passenger = true, int coachCount = 12,
            bool night = false, AutoSignalInfo[] autoSignals = null,
            Func<double, bool> blocked = null, Func<double, bool> siteOk = null)
        {
            var st = CreateState();
            if (!IncidentModes.IsValid(mode) || mode == "off") return st;
            blocked ??= _ => false;
            siteOk ??= _ => true;
            autoSignals ??= Array.Empty<AutoSignalInfo>();
            var rand = Signalling.Seeded(seed);
            if (mode == "derailment")
            {
                var d = PlanDerailment(route, rand, blocked, siteOk);
                if (d.HasValue)
                {
                    st.derailment = d.Value.site;
                    st.tsr = d.Value.tsr;
                    st.tsr.maxOverKmh = 0;
                    st.boards = TsrBoards(d.Value.tsr);
                }
                return st;
            }
            double start = route.startDistance;
            double end = route.stopMarker;

            var kinds = new List<string>();
            var tsr = PlanTsr(route, rand, blocked);
            if (tsr != null) kinds.Add("tsr");
            // an automatic signal well clear of the start, so its approach aspects are seen
            var autos = new List<AutoSignalInfo>();
            if (route.doubleLine)
                foreach (var sg in autoSignals)
                    if (sg.s > start + 1800 && sg.s < end - 600) autos.Add(sg);
            if (autos.Count > 0) kinds.Add("signal");
            // alarm chain: passenger trains only, mid-section, off bridges and out of tunnels
            double? acpS = null;
            if (passenger)
            {
                for (int i = 0; i < 60 && acpS == null; i++)
                {
                    double s = start + 1200 + rand() * (end - start - 2400);
                    if (!NearStation(route.stations, s - 900, s + 1500, 0) && !blocked(s) && !blocked(s - 400)) acpS = RulesJs.Round(s);
                }
                if (acpS != null) kinds.Add("acp");
            }

            var chosen = kinds;
            if (mode == "occasional")
                chosen = rand() < IncidentRules.OccasionalChance && kinds.Count > 0
                    ? new List<string> { kinds[(int)Math.Floor(rand() * kinds.Count)] }
                    : new List<string>();

            if (chosen.Contains("tsr"))
            {
                st.tsr = new TsrData { from = tsr.from, to = tsr.to, kmh = tsr.kmh, reason = tsr.reason, maxOverKmh = 0 };
                st.boards = TsrBoards(tsr);
            }
            if (chosen.Contains("signal"))
            {
                var sg = autos[(int)Math.Floor(rand() * autos.Count)];
                st.failedSignal = new FailedSignalData { s = sg.s, name = sg.name, waitS = night ? IncidentRules.AutoWaitNight : IncidentRules.AutoWaitDay, codeSounded = false, passed = false };
            }
            if (chosen.Contains("acp"))
            {
                st.acp = new AcpData { s = (float)acpS.Value, coach = 1 + (int)Math.Floor(rand() * Math.Max(1, coachCount)), phase = "pending", resetLeft = IncidentRules.AcpResetSeconds, codeSounded = false };
            }
            return st;
        }

        /// <summary>The route's speed restrictions plus this run's caution order (web runSpeedLimits).</summary>
        public static SpeedLimit[] RunSpeedLimits(SpeedLimit[] baseLimits, IncidentState st)
        {
            if (st?.tsr == null) return baseLimits;
            var result = new SpeedLimit[baseLimits.Length + 1];
            Array.Copy(baseLimits, result, baseLimits.Length);
            result[baseLimits.Length] = new SpeedLimit { from = st.tsr.from, to = st.tsr.to, kmh = st.tsr.kmh, reason = st.tsr.reason };
            return result;
        }

        /// <summary>Extra speed ceiling (km/h) at the front after passing a failed automatic signal.</summary>
        public static float IncidentLimitAt(IncidentState st, double front)
        {
            var r = st?.restriction;
            return r != null && front < r.to ? r.kmh : float.PositiveInfinity;
        }

        /// <summary>Inputs the incidents give the physics: the alarm-chain vent valve.</summary>
        public static IncidentInputs GetIncidentInputs(IncidentState st)
        {
            string p = st?.acp?.phase;
            return new IncidentInputs { ventBp = p == "venting" || p == "resetting" };
        }

        /// <summary>
        /// The train passed the failed automatic signal with authority (after the wait).
        /// nextStopSignalS = Signalling.NextStopSignalAfter(sg, signalS)?.s; the restriction ends there.
        /// </summary>
        public static RestrictionData StartCautiousRun(IncidentState st, float signalS, float? nextStopSignalS, bool obscured)
        {
            if (st.failedSignal != null) st.failedSignal.passed = true;
            st.restriction = new RestrictionData
            {
                from = signalS,
                to = nextStopSignalS ?? signalS + 1500f,
                kmh = obscured ? IncidentRules.AutoKmhObscured : IncidentRules.AutoKmhClear
            };
            return st.restriction;
        }

        /// <summary>Advance one step. The returned list is read-only and may be shared.</summary>
        public static IReadOnlyList<IncidentEvent> Update(IncidentState st, IncidentContext ctx)
        {
            List<IncidentEvent> ev = null;
            void Emit(string type) => (ev ??= new List<IncidentEvent>()).Add(new IncidentEvent { type = type });
            double front = ctx.front, rear = ctx.rear ?? ctx.front, speed = ctx.speed, dt = ctx.dt;
            string hornCode = ctx.hornCode;
            if (st.tsr != null)
            {
                bool inZone = st.tsr.to > rear && st.tsr.from < front; // speedLimitFor([tsr], rear, front) < Infinity
                if (inZone) st.tsr.maxOverKmh = Math.Max(st.tsr.maxOverKmh, speed * 3.6 - st.tsr.kmh);
            }
            var a = st.acp;
            if (a != null)
            {
                if (a.phase == "pending" && front >= a.s && speed > 4)
                {
                    a.phase = "venting";
                    Emit("acpPulled");
                }
                else if (a.phase == "venting" && speed < 0.1)
                {
                    a.phase = "resetting";
                    Emit("acpStopped");
                }
                else if (a.phase == "resetting")
                {
                    a.resetLeft = Math.Max(0, a.resetLeft - dt);
                    if (a.resetLeft == 0)
                    {
                        a.phase = "done";
                        Emit("acpReset");
                    }
                }
                if (!string.IsNullOrEmpty(hornCode) && (a.phase == "venting" || a.phase == "resetting") && hornCode.Contains("o o --") && !a.codeSounded)
                {
                    a.codeSounded = true;
                    Emit("acpCode");
                }
            }
            var f = st.failedSignal;
            if (f != null && !f.passed && !string.IsNullOrEmpty(hornCode) && hornCode.Contains("-----") && ctx.waitingAtFailed && !f.codeSounded)
            {
                f.codeSounded = true;
                Emit("signalCode");
            }
            if (st.restriction != null && front >= st.restriction.to)
            {
                st.restriction = null;
                Emit("restrictionEnded");
            }
            return (IReadOnlyList<IncidentEvent>)ev ?? NoEvents;
        }

        /// <summary>For the run card (web summarizeIncidents).</summary>
        public static List<IncidentSummary> Summarize(IncidentState st)
        {
            var @out = new List<IncidentSummary>();
            if (st == null) return @out;
            if (st.tsr != null)
            {
                double over = st.tsr.maxOverKmh;
                string what = st.derailment != null ? "Derailment site" : "Caution order";
                @out.Add(new IncidentSummary
                {
                    kind = "tsr",
                    title = what + " · " + RulesJs.Num(st.tsr.kmh) + " km/h at km " + RulesJs.ToFixed(st.tsr.from / 1000.0, 1),
                    ok = over <= 1,
                    note = over > 1 ? "exceeded by " + RulesJs.Num(RulesJs.Round(over)) + " km/h" : "observed"
                });
            }
            if (st.failedSignal != null)
            {
                var fs = st.failedSignal;
                @out.Add(new IncidentSummary
                {
                    kind = "signal",
                    title = fs.name + " failed at 'On' (GR 9.02)",
                    ok = fs.passed,
                    note = fs.passed
                        ? (fs.codeSounded ? "waited, whistled '-----', passed with authority" : "waited and passed with authority (no whistle code)")
                        : "not passed with authority"
                });
            }
            if (st.acp != null && st.acp.phase != "pending")
            {
                @out.Add(new IncidentSummary
                {
                    kind = "acp",
                    title = "Alarm chain pulled · coach " + RulesJs.Num(st.acp.coach),
                    ok = st.acp.phase == "done",
                    note = st.acp.codeSounded ? "stopped, whistled 'o o --'" : "stopped (no whistle code)"
                });
            }
            return @out;
        }
    }
}
