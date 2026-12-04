// AI Traffic — C# port of web/src/game/simulation/aiTraffic.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// Other trains on the DOWN main (running towards lower route distance).
// Kinematic "AI drivers": accelerate to line speed, obey speed restrictions,
// brake for lower limits ahead, stop at their platform, call at intermediate
// halts with dwell times.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    [Serializable]
    public class AiHalt
    {
        public float front;
        public float dwell;
    }

    [Serializable]
    public class AiTrainDef
    {
        public float startFront;
        public float stopFront;
        public float departAt;
        public float maxKmh;
        public AiHalt[] halts;
    }

    public class AiTrain
    {
        public float startFront;
        public float stopFront;
        public float departAt;
        public float maxKmh;
        public float length;
        public string state; // "waiting", "running", "arrived"
        public float front;
        public float speed;
        public bool hornSounded;
        public List<AiHalt> halts;
        public int haltIndex;
        public float dwellLeft;
    }

    public static class AiTraffic
    {
        private const float Accel = 0.35f; // m/s^2
        private const float Brake = 0.6f;  // m/s^2 actual
        private const float Plan = 0.42f;  // m/s^2 planning

        public static List<AiTrain> Create(AiTrainDef[] defs, Func<AiTrainDef, float> lengthOf)
        {
            var trains = new List<AiTrain>();
            foreach (var def in defs)
            {
                var filteredHalts = new List<AiHalt>();
                if (def.halts != null)
                {
                    foreach (var h in def.halts)
                    {
                        if (h.front > def.stopFront && h.front < def.startFront)
                            filteredHalts.Add(h);
                    }
                }
                filteredHalts.Sort((a, b) => b.front.CompareTo(a.front));

                trains.Add(new AiTrain
                {
                    startFront = def.startFront,
                    stopFront = def.stopFront,
                    departAt = def.departAt,
                    maxKmh = def.maxKmh,
                    length = lengthOf(def),
                    state = "waiting",
                    front = def.startFront,
                    speed = 0f,
                    hornSounded = false,
                    halts = filteredHalts,
                    haltIndex = 0,
                    dwellLeft = 0f
                });
            }
            return trains;
        }

        public static void Step(List<AiTrain> trains, float dt, float t,
            SpeedLimit[] limits, float playerFront)
        {
            foreach (var tr in trains)
            {
                if (tr.state == "waiting")
                {
                    if (t >= tr.departAt && playerFront < tr.startFront - 2500f)
                        tr.state = "running";
                    continue;
                }
                if (tr.state != "running") continue;

                if (tr.dwellLeft > 0f)
                {
                    tr.speed = 0f;
                    tr.dwellLeft -= dt;
                    if (tr.dwellLeft <= 0f)
                    {
                        tr.dwellLeft = 0f;
                        tr.haltIndex++;
                    }
                    continue;
                }

                // Skip past halts we've already passed
                while (tr.haltIndex < tr.halts.Count && tr.front < tr.halts[tr.haltIndex].front - 1f)
                    tr.haltIndex++;

                AiHalt halt = tr.haltIndex < tr.halts.Count ? tr.halts[tr.haltIndex] : null;
                float stopAt = halt != null ? halt.front : tr.stopFront;

                float rear = tr.front + tr.length;
                float target = Mathf.Min(tr.maxKmh, TrainSimulation.SpeedLimitFor(limits, tr.front, rear)) / 3.6f;

                // Lower restrictions ahead (ahead = lower s for down direction)
                foreach (var l in limits)
                {
                    if (l.to <= tr.front && l.kmh / 3.6f < target)
                    {
                        float d = tr.front - l.to;
                        target = Mathf.Min(target, Mathf.Sqrt((l.kmh / 3.6f) * (l.kmh / 3.6f) + 2f * Plan * d));
                    }
                }

                // Stop at the platform
                float toStop = tr.front - stopAt;
                float stopTarget = Mathf.Sqrt(2f * Plan * Mathf.Max(0f, toStop)) + (toStop > 1f ? 0.3f : 0f);
                target = Mathf.Min(target, stopTarget);

                if (tr.speed < target)
                    tr.speed = Mathf.Min(target, tr.speed + Accel * dt);
                else
                    tr.speed = Mathf.Max(target, tr.speed - Brake * dt);

                tr.front -= tr.speed * dt;

                if (toStop < 0.5f && tr.speed < 0.3f)
                {
                    tr.speed = 0f;
                    if (halt != null)
                        tr.dwellLeft = halt.dwell > 0f ? halt.dwell : 30f;
                    else
                        tr.state = "arrived";
                }
            }
        }

        /// <summary>
        /// Route-distance span [min, max] occupied by a train on the track.
        /// Returns null if the train is waiting.
        /// </summary>
        public static float[] Span(AiTrain tr)
        {
            return tr.state == "waiting" ? null : new[] { tr.front, tr.front + tr.length };
        }
    }
}
