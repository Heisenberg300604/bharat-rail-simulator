// Road Traffic — C# port of web/src/game/simulation/roadTraffic.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// Vehicles following lanes with the Intelligent Driver Model (IDM).
// Queues build naturally at level-crossing gates and dissolve when they lift.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    public static class IdmConstants
    {
        public const float A = 1.3f;   // max acceleration m/s^2
        public const float B = 2.2f;   // comfortable deceleration m/s^2
        public const float T = 1.2f;   // desired time gap s
        public const float S0 = 2.2f;  // minimum bumper gap m
    }

    [Serializable]
    public class TrafficLane
    {
        public string id;
        public float length;
    }

    [Serializable]
    public class TrafficVehicle
    {
        public int id;
        public string type;
        public string lane;
        public float d;       // distance along lane
        public float length;
        public float v0;      // desired cruising speed
        public float v;       // current speed
        public bool active;
        public float waiting;
    }

    public class TrafficState
    {
        public List<TrafficLane> lanes;
        public List<TrafficVehicle> vehicles;
    }

    public static class RoadTraffic
    {
        public static TrafficState Create(TrafficLane[] lanes, TrafficVehicle[] vehicles)
        {
            var state = new TrafficState
            {
                lanes = new List<TrafficLane>(),
                vehicles = new List<TrafficVehicle>()
            };
            foreach (var l in lanes)
                state.lanes.Add(new TrafficLane { id = l.id, length = l.length });

            for (int i = 0; i < vehicles.Length; i++)
            {
                var v = vehicles[i];
                state.vehicles.Add(new TrafficVehicle
                {
                    id = i,
                    type = v.type,
                    lane = v.lane,
                    d = v.d,
                    length = v.length,
                    v0 = v.v0,
                    v = v.v0 * 0.8f,
                    active = true,
                    waiting = 0f
                });
            }
            return state;
        }

        private static float IdmAccel(float v, float v0, float gap, float dv)
        {
            float sStar = IdmConstants.S0 + Mathf.Max(0f, v * IdmConstants.T + (v * dv) / (2f * Mathf.Sqrt(IdmConstants.A * IdmConstants.B)));
            float free = 1f - Mathf.Pow(v / Mathf.Max(v0, 0.1f), 4f);
            float inter = gap > 0.01f ? (sStar / gap) * (sStar / gap) : 100f;
            return IdmConstants.A * (free - inter);
        }

        /// <summary>
        /// Advance traffic by dt.
        /// stops: lane ID -> list of stop-line distances where vehicles must stop now.
        /// </summary>
        public static void Step(TrafficState traffic, float dt, Dictionary<string, List<float>> stops = null)
        {
            stops ??= new Dictionary<string, List<float>>();

            var byLane = new Dictionary<string, List<TrafficVehicle>>();
            foreach (var veh in traffic.vehicles)
            {
                if (!veh.active) continue;
                if (!byLane.ContainsKey(veh.lane))
                    byLane[veh.lane] = new List<TrafficVehicle>();
                byLane[veh.lane].Add(veh);
            }

            foreach (var lane in traffic.lanes)
            {
                if (!byLane.TryGetValue(lane.id, out var list)) continue;
                list.Sort((a, b) => b.d.CompareTo(a.d)); // leader first

                stops.TryGetValue(lane.id, out var laneStops);
                laneStops ??= new List<float>();

                for (int i = 0; i < list.Count; i++)
                {
                    var veh = list[i];
                    var leader = i > 0 ? list[i - 1] : null;

                    float gap = leader != null
                        ? leader.d - leader.length / 2f - (veh.d + veh.length / 2f)
                        : float.PositiveInfinity;
                    float dv = leader != null ? veh.v - leader.v : 0f;

                    // Closest stop line ahead
                    foreach (float sd in laneStops)
                    {
                        float toLine = sd - (veh.d + veh.length / 2f);
                        bool canStop = toLine > (veh.v * veh.v) / (2f * 4.5f) - 0.5f;
                        if (toLine > -0.5f && canStop && toLine < gap)
                        {
                            gap = Mathf.Max(0.01f, toLine + IdmConstants.S0 * 0.4f);
                            dv = veh.v;
                        }
                    }

                    float acc = Mathf.Max(-7f, IdmAccel(veh.v, veh.v0, gap, dv));
                    veh.v = Mathf.Max(0f, veh.v + acc * dt);
                    veh.d += veh.v * dt;
                    veh.waiting = veh.v < 0.3f ? veh.waiting + dt : 0f;
                }

                // Vehicles leaving the end re-enter at the start
                foreach (var veh in list)
                {
                    if (veh.d - veh.length / 2f <= lane.length) continue;
                    bool entryClear = true;
                    foreach (var o in list)
                    {
                        if (o == veh) continue;
                        if (o.d <= veh.length + 12f + o.length / 2f && o.d <= lane.length)
                        {
                            entryClear = false;
                            break;
                        }
                    }
                    if (entryClear)
                    {
                        veh.d = 0f;
                        veh.v = veh.v0 * 0.85f;
                    }
                }
            }
        }

        /// <summary>
        /// Spread count vehicles evenly (with jitter) along a lane.
        /// </summary>
        public static float[] PlaceAlongLane(float laneLength, int count, Func<float> rand)
        {
            var @out = new float[count];
            float spacing = laneLength / Mathf.Max(1f, count);
            for (int i = 0; i < count; i++)
                @out[i] = i * spacing + rand() * spacing * 0.5f;
            return @out;
        }
    }
}
