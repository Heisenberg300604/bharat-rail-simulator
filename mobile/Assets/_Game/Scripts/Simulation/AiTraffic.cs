// AI Traffic - C# port of web/src/game/simulation/aiTraffic.js (line by line; the JS is the truth).
// Pure logic: no UnityEngine. Everything is double, like the JS: route distances reach 28 km and an AI train
// advances by tiny steps (speed * 1/60 s), which float cannot hold without drifting.
//
// Other trains on the DOWN main (running towards New Delhi, i.e. towards lower route distance). Kinematic
// "AI drivers": accelerate to the line speed, obey the same speed restrictions as the player (over the whole
// train length), brake in time for lower limits ahead, stop at their platform - and, when the def lists `halts`
// ([{ front, dwell }]), call at intermediate stations on the down-side platform first, wait `dwell` seconds,
// then carry on.
//
// Callers: SimulationDriver passes float dt / t / playerFront (they convert to double implicitly); Span() still
// returns float[] for Signalling's aiSpans.

using System;
using System.Collections.Generic;

namespace BharatRailSim.Simulation
{
    /// <summary>One intermediate halt: the nose stops at route distance `front` for `dwell` seconds.</summary>
    [Serializable]
    public class AiHalt
    {
        public double front;
        /// <summary>Seconds standing (JS: `halt.dwell ?? 30`, so an AiHalt that is not given a dwell waits 30 s).</summary>
        public double dwell = 30.0;
    }

    /// <summary>A def from route.aiTrains (buildRoute output). Only the first six fields drive the simulation.</summary>
    [Serializable]
    public class AiTrainDef
    {
        public string id;
        public string type;
        public string livery;
        public string loco;
        public int coaches;
        public double startFront;
        public double stopFront;
        public double departAt;
        public double maxKmh;
        public AiHalt[] halts;
    }

    public class AiTrain
    {
        // copied from the def (JS: `...def`), used by the renderer and audio
        public string id;
        public string type;
        public string livery;
        public string loco;
        public int coaches;
        public double startFront;
        public double stopFront;
        public double departAt;
        public double maxKmh;

        public double length;
        public string state;       // "waiting" -> "running" -> "arrived"
        public double front;       // leading end (lowest route distance, since it runs towards s = 0)
        public double speed;
        public bool hornSounded;
        public List<AiHalt> halts; // after the filter (stopFront < front < startFront) and sort (nearest the start first)
        public int haltIndex;
        public double dwellLeft;   // > 0 while standing at an intermediate halt
    }

    public static class AiTraffic
    {
        private const double Accel = 0.35; // m/s^2
        private const double Brake = 0.6;  // m/s^2 (actual)
        private const double Plan = 0.42;  // m/s^2 (planning - less than actual, so they always make it)

        public static List<AiTrain> Create(AiTrainDef[] defs, Func<AiTrainDef, double> lengthOf)
        {
            var trains = new List<AiTrain>();
            foreach (var def in defs)
            {
                var halts = new List<AiHalt>();
                if (def.halts != null)
                {
                    foreach (var h in def.halts)
                    {
                        if (h.front > def.stopFront && h.front < def.startFront) halts.Add(h);
                    }
                }
                // JS Array.sort is stable: descending `front`, equal fronts keep their order
                for (int i = 1; i < halts.Count; i++)
                {
                    var x = halts[i];
                    int j = i - 1;
                    while (j >= 0 && halts[j].front < x.front)
                    {
                        halts[j + 1] = halts[j];
                        j--;
                    }
                    halts[j + 1] = x;
                }

                trains.Add(new AiTrain
                {
                    id = def.id,
                    type = def.type,
                    livery = def.livery,
                    loco = def.loco,
                    coaches = def.coaches,
                    startFront = def.startFront,
                    stopFront = def.stopFront,
                    departAt = def.departAt,
                    maxKmh = def.maxKmh,
                    length = lengthOf(def),
                    state = "waiting",
                    front = def.startFront,
                    speed = 0.0,
                    hornSounded = false,
                    halts = halts,
                    haltIndex = 0,
                    dwellLeft = 0.0
                });
            }
            return trains;
        }

        /// <summary>JS speedLimitFor(limits, rear, front) in double: the lowest limit overlapping [rear, front].</summary>
        private static double LimitFor(SpeedLimit[] limits, double rear, double front)
        {
            double limit = double.PositiveInfinity;
            for (int i = 0; i < limits.Length; i++)
            {
                if (limits[i].to > rear && limits[i].from < front) limit = Math.Min(limit, limits[i].kmh);
            }
            return limit;
        }

        /// <param name="trains">from Create (mutated)</param>
        /// <param name="dt">seconds</param>
        /// <param name="t">seconds since the journey started</param>
        /// <param name="limits">the route's static speed limits (the web passes SPEED_LIMITS, not the player's run limits)</param>
        /// <param name="playerFront">the player's route distance</param>
        public static void Step(List<AiTrain> trains, double dt, double t, SpeedLimit[] limits, double playerFront)
        {
            for (int ti = 0; ti < trains.Count; ti++)
            {
                var tr = trains[ti];
                if (tr.state == "waiting")
                {
                    // Only appear at the far end while the player is far away (out of sight).
                    if (t >= tr.departAt && playerFront < tr.startFront - 2500.0) tr.state = "running";
                    continue;
                }
                if (tr.state != "running") continue;
                if (tr.dwellLeft > 0.0)
                {
                    // standing at a halt (state stays "running": it still occupies the line)
                    tr.speed = 0.0;
                    tr.dwellLeft -= dt;
                    if (tr.dwellLeft <= 0.0)
                    {
                        tr.dwellLeft = 0.0;
                        tr.haltIndex++;
                    }
                    continue;
                }
                var halts = tr.halts;
                int haltCount = halts != null ? halts.Count : 0;
                while (tr.haltIndex < haltCount && tr.front < halts[tr.haltIndex].front - 1.0) tr.haltIndex++; // already past it
                AiHalt halt = tr.haltIndex < haltCount ? halts[tr.haltIndex] : null;
                double stopAt = halt != null ? halt.front : tr.stopFront;

                double rear = tr.front + tr.length;
                double target = Math.Min(tr.maxKmh, LimitFor(limits, tr.front, rear)) / 3.6;
                // lower restrictions ahead (ahead = lower s for this direction)
                for (int i = 0; i < limits.Length; i++)
                {
                    double lt = limits[i].to;
                    double lk = limits[i].kmh;
                    if (lt <= tr.front && lk / 3.6 < target)
                    {
                        double d = tr.front - lt;
                        target = Math.Min(target, Math.Sqrt((lk / 3.6) * (lk / 3.6) + 2.0 * Plan * d));
                    }
                }
                // stop at the platform
                double toStop = tr.front - stopAt;
                target = Math.Min(target, Math.Sqrt(2.0 * Plan * Math.Max(0.0, toStop)) + (toStop > 1.0 ? 0.3 : 0.0));

                if (tr.speed < target) tr.speed = Math.Min(target, tr.speed + Accel * dt);
                else tr.speed = Math.Max(target, tr.speed - Brake * dt);
                tr.front -= tr.speed * dt;

                if (toStop < 0.5 && tr.speed < 0.3)
                {
                    tr.speed = 0.0;
                    if (halt != null) tr.dwellLeft = halt.dwell;
                    else tr.state = "arrived";
                }
            }
        }

        /// <summary>
        /// Route-distance span [min, max] occupied by a train that is on the track; null while it is still waiting.
        /// </summary>
        public static float[] Span(AiTrain tr)
        {
            return tr.state == "waiting" ? null : new[] { (float)tr.front, (float)(tr.front + tr.length) };
        }

        /// <summary>The same span in double (what the golden tests compare).</summary>
        public static bool SpanExact(AiTrain tr, out double lo, out double hi)
        {
            lo = tr.front;
            hi = tr.front + tr.length;
            return tr.state != "waiting";
        }
    }
}
