// Kavach ATP — C# port of web/src/game/simulation/kavach.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// Source: RDSO/SPN/196 (Kavach specification), Annexure A2 defaults.
// Warning +2, service +5, full service +8, emergency +10 km/h over permitted.
// Trip: 30 m past a red signal. Braking curve: 0.45 m/s^2 planned decel.

using System;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    public static class KavachConstants
    {
        public const float WarnOver = 2f;
        public const float ServiceOver = 5f;
        public const float FullOver = 8f;
        public const float EmergencyOver = 10f;
        public const float TripPast = 30f;
        public const float PlanDecel = 0.45f; // m/s^2
        public const float ReactionS = 6f;    // 2 s warning + 4 s driver reaction
        public const float Range = 2000f;      // metres the display looks ahead
    }

    public enum KavachState { Normal, Warning, Service, Full, Emergency, Trip }

    public struct KavachTarget
    {
        public float distance;
        public float kmh;
        public string label;
        public string name;
    }

    public class KavachData
    {
        public KavachState state;
        public float permittedKmh;
        public KavachTarget? target;
        public int interventions;
        public float brakeDemand; // 0..1 A9-equivalent
        public bool emergency;
        public bool tripped;
    }

    public struct KavachLimitAhead
    {
        public float distance;
        public float kmh;
        public string label;
    }

    public struct KavachRedAhead
    {
        public float distance;
        public string name;
    }

    public struct KavachContext
    {
        public float speedMps;
        public float front;
        public float lineLimitKmh;
        public KavachLimitAhead[] limitsAhead;
        public KavachRedAhead? redAhead;
        public float passedRedBy; // metres past a red signal (0 if none)
    }

    public enum KavachEvent { None, Warn, Intervene, Trip }

    public static class Kavach
    {
        public static KavachData Create()
        {
            return new KavachData
            {
                state = KavachState.Normal,
                permittedKmh = float.PositiveInfinity,
                target = null,
                interventions = 0,
                brakeDemand = 0f,
                emergency = false,
                tripped = false
            };
        }

        /// <summary>
        /// Permitted speed (km/h) given a target distance m ahead with speed vTkmh.
        /// </summary>
        public static float CurveSpeed(float distance, float vTkmh, float speedMps,
            float planDecel = KavachConstants.PlanDecel,
            float reactionS = KavachConstants.ReactionS)
        {
            float d = Mathf.Max(0f, distance - speedMps * reactionS);
            float vt = vTkmh / 3.6f;
            return Mathf.Sqrt(vt * vt + 2f * planDecel * d) * 3.6f;
        }

        public static KavachEvent Update(KavachData k, KavachContext ctx,
            float warnOver = KavachConstants.WarnOver,
            float serviceOver = KavachConstants.ServiceOver,
            float fullOver = KavachConstants.FullOver,
            float emergencyOver = KavachConstants.EmergencyOver,
            float tripPast = KavachConstants.TripPast,
            float planDecel = KavachConstants.PlanDecel,
            float reactionS = KavachConstants.ReactionS,
            float range = KavachConstants.Range)
        {
            float v = ctx.speedMps * 3.6f;
            float permitted = ctx.lineLimitKmh;
            KavachTarget? bestTarget = null;

            void Consider(float distance, float kmh, string label, string name)
            {
                if (distance > range || distance < 0f || kmh >= ctx.lineLimitKmh) return;
                float p = CurveSpeed(distance, kmh, ctx.speedMps, planDecel, reactionS);
                if (bestTarget == null || kmh < bestTarget.Value.kmh || p < permitted)
                {
                    bestTarget = new KavachTarget
                    {
                        distance = distance, kmh = kmh, label = label, name = name
                    };
                }
                permitted = Mathf.Min(permitted, Mathf.Max(kmh, p));
            }

            if (ctx.limitsAhead != null)
            {
                for (int i = 0; i < ctx.limitsAhead.Length; i++)
                {
                    var l = ctx.limitsAhead[i];
                    Consider(l.distance, l.kmh, "PSR", l.label);
                }
            }

            if (ctx.redAhead.HasValue)
            {
                var r = ctx.redAhead.Value;
                Consider(r.distance, 0f, "EoA", r.name);
            }

            k.permittedKmh = permitted;
            k.target = bestTarget;

            KavachState prev = k.state;
            KavachEvent evt = KavachEvent.None;

            // Trip check
            if (ctx.passedRedBy > tripPast)
            {
                if (!k.tripped) evt = KavachEvent.Trip;
                k.tripped = true;
            }

            if (k.tripped)
            {
                k.state = KavachState.Trip;
                k.emergency = true;
                k.brakeDemand = 1f;
                return evt;
            }

            // Escalation levels
            float over = v - permitted;
            int level;
            if (over > emergencyOver) level = 4;
            else if (over > fullOver) level = 3;
            else if (over > serviceOver) level = 2;
            else if (over > warnOver) level = 1;
            else level = 0;

            int prevLevel = StateToLevel(prev);
            // Once braking, hold until speed is back at permitted
            if (prevLevel >= 2 && over > 0f)
                level = Mathf.Max(level, prevLevel);

            k.state = LevelToState(level);
            k.emergency = level == 4;
            k.brakeDemand = level == 2 ? 0.45f : level >= 3 ? 1f : 0f;

            if (level >= 2 && prevLevel < 2)
            {
                k.interventions++;
                evt = KavachEvent.Intervene;
            }
            else if (level == 1 && prevLevel == 0)
            {
                evt = KavachEvent.Warn;
            }

            return evt;
        }

        private static int StateToLevel(KavachState s) => s switch
        {
            KavachState.Normal => 0,
            KavachState.Warning => 1,
            KavachState.Service => 2,
            KavachState.Full => 3,
            KavachState.Emergency => 4,
            KavachState.Trip => 4,
            _ => 0
        };

        private static KavachState LevelToState(int level) => level switch
        {
            0 => KavachState.Normal,
            1 => KavachState.Warning,
            2 => KavachState.Service,
            3 => KavachState.Full,
            4 => KavachState.Emergency,
            _ => KavachState.Normal
        };
    }
}
