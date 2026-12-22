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
        // MT2 (extra running lines): the line it runs on, its direction, where it stands sideways
        public int line = -1;        // index into route.extraLines; -1 = the down main
        public int dir = -1;         // +1 runs UP (towards higher s, front = the highest-s end)
        public double lat;           // lateral offset of its line (0 = not set: the down main)
        public string appear;        // "start" = on the line at departAt wherever the player is
        public bool vanish;          // taken off the line once arrived and the player is over 2.5 km away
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
        public int line = -1;
        public int dir = -1;
        public double lat;
        public string appear;
        public bool vanish;
        public string state;       // "waiting" -> "running" -> "arrived" (-> "gone" when it vanishes)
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
                        if (def.dir == 1 ? h.front < def.stopFront && h.front > def.startFront
                                         : h.front > def.stopFront && h.front < def.startFront) halts.Add(h);
                    }
                }
                // JS Array.sort is stable: descending `front`, equal fronts keep their order
                for (int i = 1; i < halts.Count; i++)
                {
                    var x = halts[i];
                    int j = i - 1;
                    while (j >= 0 && (def.dir == 1 ? halts[j].front > x.front : halts[j].front < x.front))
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
                    line = def.line, dir = def.dir == 1 ? 1 : -1, lat = def.lat, appear = def.appear, vanish = def.vanish,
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
                int dir = tr.dir;
                if (tr.state == "waiting")
                {
                    // Only appear while the player is far away (out of sight), or at once when asked to.
                    bool away = dir < 0 ? playerFront < tr.startFront - 2500.0 : Math.Abs(playerFront - tr.startFront) > 2500.0;
                    if (t >= tr.departAt && (away || tr.appear == "start")) tr.state = "running";
                    continue;
                }
                if (tr.state == "arrived" && tr.vanish && Math.Abs(playerFront - tr.front) > 2500.0) tr.state = "gone";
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
                while (tr.haltIndex < haltCount && dir * (tr.front - halts[tr.haltIndex].front) > 1.0) tr.haltIndex++; // already past it
                AiHalt halt = tr.haltIndex < haltCount ? halts[tr.haltIndex] : null;
                double stopAt = halt != null ? halt.front : tr.stopFront;

                double rearLo = dir < 0 ? tr.front : tr.front - tr.length;
                double target = Math.Min(tr.maxKmh, LimitFor(limits, rearLo, rearLo + tr.length)) / 3.6;
                // lower restrictions ahead (ahead = lower s going down, higher s going up)
                for (int i = 0; i < limits.Length; i++)
                {
                    double lk = limits[i].kmh;
                    double d = dir < 0 ? tr.front - limits[i].to : limits[i].from - tr.front;
                    if (d >= 0 && lk / 3.6 < target)
                    {
                        target = Math.Min(target, Math.Sqrt((lk / 3.6) * (lk / 3.6) + 2.0 * Plan * d));
                    }
                }
                // stop at the platform
                double toStop = dir * (stopAt - tr.front);
                target = Math.Min(target, Math.Sqrt(2.0 * Plan * Math.Max(0.0, toStop)) + (toStop > 1.0 ? 0.3 : 0.0));

                if (tr.speed < target) tr.speed = Math.Min(target, tr.speed + Accel * dt);
                else tr.speed = Math.Max(target, tr.speed - Brake * dt);
                tr.front += dir * tr.speed * dt;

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
            return SpanExact(tr, out double lo, out double hi) ? new[] { (float)lo, (float)hi } : null;
        }

        /// <summary>The same span in double (what the golden tests compare).</summary>
        public static bool SpanExact(AiTrain tr, out double lo, out double hi)
        {
            lo = tr.dir == 1 ? tr.front - tr.length : tr.front;
            hi = lo + tr.length;
            if (tr.dir == 1) hi = tr.front;
            return tr.state != "waiting" && tr.state != "gone";
        }

        /// <summary>Web EXTRA_FOUL_M: the fouling point, metres outside each end of the diverged span.</summary>
        public const double ExtraFoulM = 170;

        /// <summary>
        /// Web mainSpan: the part of a train on an extra line that still stands on its main line (before the point
        /// where the line leaves, or after the one where it rejoins); false = none. from/to = the diverged span.
        /// </summary>
        public static bool MainSpan(AiTrain tr, double from, double to, out double lo, out double hi)
        {
            if (!SpanExact(tr, out lo, out hi)) return false;
            double a = from - ExtraFoulM, b = to + ExtraFoulM;
            if (lo < a) { hi = Math.Min(hi, a); return true; }
            if (hi > b) { lo = Math.Max(lo, b); return true; }
            return false;
        }
    }
}
