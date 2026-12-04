// Incidents — C# port of web/src/game/simulation/incidents.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// 1. Caution order / temporary speed restriction (GR 15.09(1)(d))
// 2. Automatic signal failed at 'On' (GR 9.02)
// 3. Alarm chain pulling (ACP)
// 4. Derailment site on the adjacent line

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    public static class IncidentRules
    {
        public const float TsrKmh = 30f;
        public static readonly float[] TsrLength = { 250f, 550f };
        public const float CautionBefore = 800f;
        public const float SpeedBoardBefore = 30f;
        public const float TerminationP = 600f;
        public const float TerminationG = 700f;
        public const float AutoWaitDay = 60f;
        public const float AutoWaitNight = 120f;
        public const float AutoKmhObscured = 8f;
        public const float AutoKmhClear = 15f;
        public const float AcpResetSeconds = 120f;
        public const float OccasionalChance = 0.5f;
        public const float DerailKmh = 30f;
        public const float DerailHalf = 260f;
        public const float DerailLoopHalf = 330f;
        public const float DerailLat = 9f;
    }

    [Serializable]
    public class TsrData
    {
        public float from;
        public float to;
        public float kmh;
        public string reason;
        public float maxOverKmh;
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
        public float resetLeft;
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

    public struct IncidentContext
    {
        public float front;
        public float rear;
        public float speed; // m/s
        public float dt;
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

    // Route info needed for incident planning
    public struct IncidentRouteInfo
    {
        public float startDistance;
        public float stopMarker;
        public StationDef[] stations;
        public SpeedLimit[] speedLimits;
        public bool doubleLine;
        public float[] levelCrossingPositions;
    }

    public struct AutoSignalInfo
    {
        public float s;
        public string name;
    }

    public static class Incidents
    {
        public static IncidentState CreateState()
        {
            return new IncidentState();
        }

        private static bool NearStation(StationDef[] stations, float a, float b, float margin)
        {
            foreach (var st in stations)
            {
                if (b > st.platformStart - margin && a < st.platformEnd + margin)
                    return true;
            }
            return false;
        }

        public static List<TsrBoard> TsrBoards(TsrData tsr)
        {
            if (tsr == null) return new List<TsrBoard>();
            return new List<TsrBoard>
            {
                new() { s = tsr.from - IncidentRules.CautionBefore, kind = "caution", label = "" },
                new() { s = tsr.from - IncidentRules.SpeedBoardBefore, kind = "tsrSpeed", label = tsr.kmh.ToString() },
                new() { s = tsr.to + IncidentRules.TerminationP, kind = "termination", label = "T/P" },
                new() { s = tsr.to + IncidentRules.TerminationG, kind = "termination", label = "T/G" }
            };
        }

        private static TsrData PlanTsr(IncidentRouteInfo route, Func<float> rand, Func<float, bool> blocked)
        {
            float start = route.startDistance;
            float end = route.stopMarker;
            for (int i = 0; i < 80; i++)
            {
                float len = IncidentRules.TsrLength[0] + rand() * (IncidentRules.TsrLength[1] - IncidentRules.TsrLength[0]);
                float from = start + 900f + IncidentRules.CautionBefore + rand() * (end - start);
                float to = from + len;
                float boardsTo = to + IncidentRules.TerminationG;
                if (boardsTo > end - 400f) continue;
                if (NearStation(route.stations, from - IncidentRules.CautionBefore, boardsTo, 250f)) continue;
                if (TrainSimulation.SpeedLimitFor(route.speedLimits, from - IncidentRules.CautionBefore, to) < IncidentRules.TsrKmh + 20f) continue;
                float[] boardS = {
                    from - IncidentRules.CautionBefore,
                    from - IncidentRules.SpeedBoardBefore,
                    to + IncidentRules.TerminationP,
                    to + IncidentRules.TerminationG
                };
                bool anyBlocked = false;
                foreach (float s in boardS)
                    if (blocked(s)) { anyBlocked = true; break; }
                if (anyBlocked) continue;

                return new TsrData
                {
                    from = Mathf.Round(from),
                    to = Mathf.Round(to),
                    kmh = IncidentRules.TsrKmh,
                    reason = "Caution order: P-way work",
                    maxOverKmh = 0f
                };
            }
            return null;
        }

        public static (DerailmentSite site, TsrData tsr)? PlanDerailment(
            IncidentRouteInfo route, Func<float> rand,
            Func<float, bool> blocked = null, Func<float, bool> siteOk = null)
        {
            blocked ??= _ => false;
            siteOk ??= _ => true;

            float start = route.startDistance;
            float end = route.stopMarker;

            for (int i = 0; i < 160; i++)
            {
                float s = start + 700f + IncidentRules.CautionBefore + IncidentRules.DerailHalf + rand() * (end - start);
                float from = s - IncidentRules.DerailHalf;
                float to = s + IncidentRules.DerailHalf;
                if (from - IncidentRules.CautionBefore < start + 300f || to + IncidentRules.TerminationG > end - 400f) continue;
                if (NearStation(route.stations, s - IncidentRules.DerailLoopHalf - 300f, s + IncidentRules.DerailLoopHalf + 300f, 0f)) continue;

                bool lcNear = false;
                if (route.levelCrossingPositions != null)
                {
                    foreach (float lc in route.levelCrossingPositions)
                        if (Mathf.Abs(lc - s) < IncidentRules.DerailLoopHalf + 150f) { lcNear = true; break; }
                }
                if (lcNear) continue;

                if (TrainSimulation.SpeedLimitFor(route.speedLimits, from - IncidentRules.CautionBefore, to) < IncidentRules.DerailKmh + 20f) continue;

                bool ok = true;
                for (float k = -IncidentRules.DerailLoopHalf; k <= IncidentRules.DerailLoopHalf && ok; k += 40f)
                    ok = !blocked(s + k) && siteOk(s + k);

                float[] boardPositions = {
                    from - IncidentRules.CautionBefore,
                    from - IncidentRules.SpeedBoardBefore,
                    to + IncidentRules.TerminationP,
                    to + IncidentRules.TerminationG
                };
                foreach (float b in boardPositions)
                    if (blocked(b)) { ok = false; break; }
                if (!ok) continue;

                var site = new DerailmentSite
                {
                    s = Mathf.RoundToInt(s),
                    from = Mathf.RoundToInt(s - IncidentRules.DerailLoopHalf),
                    to = Mathf.RoundToInt(s + IncidentRules.DerailLoopHalf),
                    lat = IncidentRules.DerailLat,
                    seed = Mathf.FloorToInt(rand() * 1e6f)
                };
                var tsr = new TsrData
                {
                    from = Mathf.RoundToInt(from),
                    to = Mathf.RoundToInt(to),
                    kmh = IncidentRules.DerailKmh,
                    reason = "Caution order: derailed coaches on the adjacent loop line, staff on line",
                    maxOverKmh = 0f
                };
                return (site, tsr);
            }
            return null;
        }

        public static IncidentState Plan(IncidentRouteInfo route, int seed = 1,
            string mode = "off", bool passenger = true, int coachCount = 12,
            bool night = false, AutoSignalInfo[] autoSignals = null,
            Func<float, bool> blocked = null, Func<float, bool> siteOk = null)
        {
            var st = CreateState();
            if (mode == "off") return st;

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
                    st.boards = TsrBoards(d.Value.tsr);
                }
                return st;
            }

            float start = route.startDistance;
            float end = route.stopMarker;
            var kinds = new List<string>();

            var tsr = PlanTsr(route, rand, blocked);
            if (tsr != null) kinds.Add("tsr");

            var autos = new List<AutoSignalInfo>();
            if (route.doubleLine)
            {
                foreach (var sg in autoSignals)
                    if (sg.s > start + 1800f && sg.s < end - 600f)
                        autos.Add(sg);
            }
            if (autos.Count > 0) kinds.Add("signal");

            float? acpS = null;
            if (passenger)
            {
                for (int i = 0; i < 60 && !acpS.HasValue; i++)
                {
                    float s = start + 1200f + rand() * (end - start - 2400f);
                    if (!NearStation(route.stations, s - 900f, s + 1500f, 0f) && !blocked(s) && !blocked(s - 400f))
                        acpS = Mathf.Round(s);
                }
                if (acpS.HasValue) kinds.Add("acp");
            }

            var chosen = new List<string>(kinds);
            if (mode == "occasional")
            {
                if (rand() < IncidentRules.OccasionalChance && kinds.Count > 0)
                    chosen = new List<string> { kinds[Mathf.FloorToInt(rand() * kinds.Count)] };
                else
                    chosen.Clear();
            }

            if (chosen.Contains("tsr"))
            {
                st.tsr = tsr;
                st.boards = TsrBoards(tsr);
            }
            if (chosen.Contains("signal") && autos.Count > 0)
            {
                var sg = autos[Mathf.FloorToInt(rand() * autos.Count)];
                st.failedSignal = new FailedSignalData
                {
                    s = sg.s,
                    name = sg.name,
                    waitS = night ? IncidentRules.AutoWaitNight : IncidentRules.AutoWaitDay,
                    codeSounded = false,
                    passed = false
                };
            }
            if (chosen.Contains("acp") && acpS.HasValue)
            {
                st.acp = new AcpData
                {
                    s = acpS.Value,
                    coach = 1 + Mathf.FloorToInt(rand() * Mathf.Max(1, coachCount)),
                    phase = "pending",
                    resetLeft = IncidentRules.AcpResetSeconds,
                    codeSounded = false
                };
            }

            return st;
        }

        /// <summary>
        /// The route's speed restrictions plus this run's caution order.
        /// </summary>
        public static SpeedLimit[] RunSpeedLimits(SpeedLimit[] baseLimits, IncidentState st)
        {
            if (st?.tsr == null) return baseLimits;
            var result = new SpeedLimit[baseLimits.Length + 1];
            Array.Copy(baseLimits, result, baseLimits.Length);
            result[baseLimits.Length] = new SpeedLimit
            {
                from = st.tsr.from,
                to = st.tsr.to,
                kmh = st.tsr.kmh
            };
            return result;
        }

        /// <summary>
        /// Extra speed ceiling (km/h) at the front after passing a failed automatic signal.
        /// </summary>
        public static float IncidentLimitAt(IncidentState st, float front)
        {
            if (st?.restriction != null && front < st.restriction.to)
                return st.restriction.kmh;
            return float.PositiveInfinity;
        }

        /// <summary>
        /// Inputs the incidents give the physics: the alarm-chain vent valve.
        /// </summary>
        public static IncidentInputs GetIncidentInputs(IncidentState st)
        {
            if (st?.acp == null) return new IncidentInputs { ventBp = false };
            string p = st.acp.phase;
            return new IncidentInputs { ventBp = p == "venting" || p == "resetting" };
        }

        /// <summary>
        /// The train passed the failed automatic signal with authority.
        /// </summary>
        public static RestrictionData StartCautiousRun(IncidentState st,
            float signalS, float? nextStopSignalS, bool obscured)
        {
            if (st.failedSignal != null)
                st.failedSignal.passed = true;
            st.restriction = new RestrictionData
            {
                from = signalS,
                to = nextStopSignalS ?? signalS + 1500f,
                kmh = obscured ? IncidentRules.AutoKmhObscured : IncidentRules.AutoKmhClear
            };
            return st.restriction;
        }

        public static List<IncidentEvent> Update(IncidentState st, IncidentContext ctx)
        {
            var ev = new List<IncidentEvent>();

            if (st.tsr != null)
            {
                bool inZone = TrainSimulation.SpeedLimitFor(
                    new[] { new SpeedLimit { from = st.tsr.from, to = st.tsr.to, kmh = st.tsr.kmh } },
                    ctx.rear, ctx.front) < float.PositiveInfinity;
                // The original checks < Infinity which is true when SpeedLimitFor returns the TSR kmh
                if (inZone)
                    st.tsr.maxOverKmh = Mathf.Max(st.tsr.maxOverKmh, ctx.speed * 3.6f - st.tsr.kmh);
            }

            var a = st.acp;
            if (a != null)
            {
                if (a.phase == "pending" && ctx.front >= a.s && ctx.speed > 4f)
                {
                    a.phase = "venting";
                    ev.Add(new IncidentEvent { type = "acpPulled" });
                }
                else if (a.phase == "venting" && ctx.speed < 0.1f)
                {
                    a.phase = "resetting";
                    ev.Add(new IncidentEvent { type = "acpStopped" });
                }
                else if (a.phase == "resetting")
                {
                    a.resetLeft = Mathf.Max(0f, a.resetLeft - ctx.dt);
                    if (a.resetLeft == 0f)
                    {
                        a.phase = "done";
                        ev.Add(new IncidentEvent { type = "acpReset" });
                    }
                }
                if (ctx.hornCode != null && (a.phase == "venting" || a.phase == "resetting")
                    && ctx.hornCode.Contains("o o --") && !a.codeSounded)
                {
                    a.codeSounded = true;
                    ev.Add(new IncidentEvent { type = "acpCode" });
                }
            }

            var f = st.failedSignal;
            if (f != null && !f.passed && ctx.hornCode != null
                && ctx.hornCode.Contains("-----") && ctx.waitingAtFailed && !f.codeSounded)
            {
                f.codeSounded = true;
                ev.Add(new IncidentEvent { type = "signalCode" });
            }

            if (st.restriction != null && ctx.front >= st.restriction.to)
            {
                st.restriction = null;
                ev.Add(new IncidentEvent { type = "restrictionEnded" });
            }

            return ev;
        }

        public static List<IncidentSummary> Summarize(IncidentState st)
        {
            var @out = new List<IncidentSummary>();
            if (st == null) return @out;

            if (st.tsr != null)
            {
                float over = st.tsr.maxOverKmh;
                string what = st.derailment != null ? "Derailment site" : "Caution order";
                @out.Add(new IncidentSummary
                {
                    kind = "tsr",
                    title = $"{what} · {st.tsr.kmh} km/h at km {(st.tsr.from / 1000f):F1}",
                    ok = over <= 1f,
                    note = over > 1f ? $"exceeded by {Mathf.RoundToInt(over)} km/h" : "observed"
                });
            }
            if (st.failedSignal != null)
            {
                var fs = st.failedSignal;
                string note = fs.passed
                    ? (fs.codeSounded ? "waited, whistled '-----', passed with authority" : "waited and passed with authority (no whistle code)")
                    : "not passed with authority";
                @out.Add(new IncidentSummary
                {
                    kind = "signal",
                    title = $"{fs.name} failed at 'On' (GR 9.02)",
                    ok = fs.passed,
                    note = note
                });
            }
            if (st.acp != null && st.acp.phase != "pending")
            {
                @out.Add(new IncidentSummary
                {
                    kind = "acp",
                    title = $"Alarm chain pulled · coach {st.acp.coach}",
                    ok = st.acp.phase == "done",
                    note = st.acp.codeSounded ? "stopped, whistled 'o o --'" : "stopped (no whistle code)"
                });
            }

            return @out;
        }
    }
}
