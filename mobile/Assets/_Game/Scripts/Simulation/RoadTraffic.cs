// Road Traffic - C# port of web/src/game/simulation/roadTraffic.js (line by line; the JS is the truth).
// Pure logic: no UnityEngine. double throughout (like the JS): a vehicle advances by v*dt (~0.2 m) along lanes up to
// 5 km long, and the IDM is a feedback loop, so float rounding would not stay inside a tight golden tolerance.
//
// Vehicles follow lanes with the Intelligent Driver Model (IDM), the standard car-following model. Each vehicle
// accelerates towards its own cruising speed, keeps a safe time gap to the vehicle ahead, and brakes smoothly for
// red stop lines (the level-crossing gates), so queues build up naturally when a train is coming and dissolve
// when the gates lift.

using System;
using System.Collections.Generic;

namespace BharatRailSim.Simulation
{
    public static class IdmConstants
    {
        public const double A = 1.3;   // max acceleration m/s^2
        public const double B = 2.2;   // comfortable deceleration m/s^2
        public const double T = 1.2;   // desired time gap s
        public const double S0 = 2.2;  // minimum bumper gap m
    }

    [Serializable]
    public class TrafficLane
    {
        public string id;
        public double length;
    }

    [Serializable]
    public class TrafficVehicle
    {
        public int id;
        public string type;
        public string lane;
        public double d;       // distance along the lane
        public double length;
        public double v0;      // desired cruising speed (m/s)
        public double v;       // current speed
        public bool active;
        public bool kerb;      // rides at the left edge of the lane (bicycles, cycle-rickshaws, bullock carts)
        public double waiting; // seconds spent (almost) standing
    }

    public class TrafficState
    {
        public List<TrafficLane> lanes;
        public List<TrafficVehicle> vehicles;

        // Per-lane working lists, reused every step so stepping allocates nothing (JS: scratchOf WeakMap).
        internal Dictionary<string, LaneScratch> scratchById;
        internal List<LaneScratch> scratchEntries;
        internal int scratchLaneCount = -1;
    }

    internal sealed class LaneScratch
    {
        public string id;
        public int count;
        public List<TrafficVehicle> list = new List<TrafficVehicle>();
    }

    public static class RoadTraffic
    {
        private static readonly List<double> NoStops = new List<double>();

        /// <summary>
        /// lanes: [{ id, length }]. vehicles: [{ type, lane, d, length, v0 }] initial placement (d = distance along the lane).
        /// </summary>
        public static TrafficState Create(TrafficLane[] lanes, TrafficVehicle[] vehicles)
        {
            var state = new TrafficState
            {
                lanes = new List<TrafficLane>(),
                vehicles = new List<TrafficVehicle>()
            };
            foreach (var l in lanes) state.lanes.Add(new TrafficLane { id = l.id, length = l.length });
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
                    kerb = v.kerb,
                    v = v.v0 * 0.8,
                    active = true,
                    waiting = 0.0
                });
            }
            return state;
        }

        private static double IdmAccel(double v, double v0, double gap, double dv)
        {
            double sStar = IdmConstants.S0 + Math.Max(0.0, v * IdmConstants.T + (v * dv) / (2.0 * Math.Sqrt(IdmConstants.A * IdmConstants.B)));
            double free = 1.0 - Math.Pow(v / Math.Max(v0, 0.1), 4.0);
            double ratio = sStar / gap;
            double inter = gap > 0.01 ? ratio * ratio : 100.0;
            return IdmConstants.A * (free - inter);
        }

        private static void EnsureScratch(TrafficState traffic)
        {
            if (traffic.scratchById != null && traffic.scratchLaneCount == traffic.lanes.Count) return;
            traffic.scratchById = new Dictionary<string, LaneScratch>();
            traffic.scratchEntries = new List<LaneScratch>();
            foreach (var lane in traffic.lanes)
            {
                if (traffic.scratchById.ContainsKey(lane.id)) continue;
                var e = new LaneScratch { id = lane.id };
                traffic.scratchById[lane.id] = e;
                traffic.scratchEntries.Add(e);
            }
            traffic.scratchLaneCount = traffic.lanes.Count;
        }

        /// <summary>Leader-first order: larger d first; equal d keeps the order of traffic.vehicles (as a stable sort would).</summary>
        private static bool GoesBefore(List<TrafficVehicle> vehicles, TrafficVehicle a, TrafficVehicle b)
        {
            if (a.d != b.d) return a.d > b.d;
            return vehicles.IndexOf(a) < vehicles.IndexOf(b);
        }

        /// <summary>Bring each lane's list up to date (members, then order) without allocating.</summary>
        private static List<TrafficVehicle> LaneList(TrafficState traffic, LaneScratch e)
        {
            var vehicles = traffic.vehicles;
            var list = e.list;
            bool valid = list.Count == e.count;
            for (int i = 0; valid && i < list.Count; i++) valid = list[i].active && list[i].lane == e.id;
            if (!valid)
            {
                list.Clear();
                for (int i = 0; i < vehicles.Count; i++)
                    if (vehicles[i].active && vehicles[i].lane == e.id) list.Add(vehicles[i]);
            }
            for (int i = 1; i < list.Count; i++)
            {
                var x = list[i];
                int j = i - 1;
                while (j >= 0 && GoesBefore(vehicles, x, list[j]))
                {
                    list[j + 1] = list[j];
                    j--;
                }
                list[j + 1] = x;
            }
            return list;
        }

        /// <summary>
        /// Advance traffic by dt.
        /// stops: lane id -> distances along that lane where vehicles must stop right now (red lights / closed gates).
        /// A vehicle that is already past a stop line (or too close to stop) keeps going. May be null.
        /// </summary>
        public static TrafficState Step(TrafficState traffic, double dt, Dictionary<string, List<double>> stops = null)
        {
            EnsureScratch(traffic);
            var vehicles = traffic.vehicles;
            for (int i = 0; i < traffic.scratchEntries.Count; i++) traffic.scratchEntries[i].count = 0;
            for (int i = 0; i < vehicles.Count; i++)
            {
                var veh = vehicles[i];
                if (!veh.active) continue;
                if (traffic.scratchById.TryGetValue(veh.lane ?? "", out var e)) e.count++;
            }
            for (int li = 0; li < traffic.lanes.Count; li++)
            {
                var lane = traffic.lanes[li];
                var list = LaneList(traffic, traffic.scratchById[lane.id]); // leader first
                List<double> laneStops = null;
                if (stops != null) stops.TryGetValue(lane.id, out laneStops);
                if (laneStops == null) laneStops = NoStops;
                // kerbside vehicles follow only each other, and the rest of the traffic passes them
                TrafficVehicle lastMain = null, lastKerb = null;
                for (int i = 0; i < list.Count; i++)
                {
                    var veh = list[i];
                    TrafficVehicle leader = veh.kerb ? lastKerb : lastMain;
                    if (veh.kerb) lastKerb = veh; else lastMain = veh;
                    double gap = leader != null ? leader.d - leader.length / 2.0 - (veh.d + veh.length / 2.0) : double.PositiveInfinity;
                    double dv = leader != null ? veh.v - leader.v : 0.0;
                    // closest stop line ahead that we can still stop for
                    for (int k = 0; k < laneStops.Count; k++)
                    {
                        double toLine = laneStops[k] - (veh.d + veh.length / 2.0);
                        bool canStop = toLine > (veh.v * veh.v) / (2.0 * 4.5) - 0.5;
                        if (toLine > -0.5 && canStop && toLine < gap)
                        {
                            gap = Math.Max(0.01, toLine + IdmConstants.S0 * 0.4);
                            dv = veh.v;
                        }
                    }
                    double acc = Math.Max(-7.0, IdmAccel(veh.v, veh.v0, gap, dv));
                    veh.v = Math.Max(0.0, veh.v + acc * dt);
                    veh.d += veh.v * dt;
                    veh.waiting = veh.v < 0.3 ? veh.waiting + dt : 0.0;
                }
                // vehicles leaving the end of the lane re-enter at the start (out of sight),
                // as long as the entry isn't blocked
                for (int i = 0; i < list.Count; i++)
                {
                    var veh = list[i];
                    if (veh.d - veh.length / 2.0 <= lane.length) continue;
                    bool entryClear = true;
                    for (int k = 0; entryClear && k < list.Count; k++)
                    {
                        var o = list[k];
                        entryClear = ReferenceEquals(o, veh) || o.d > veh.length + 12.0 + o.length / 2.0 || o.d > lane.length;
                    }
                    if (entryClear)
                    {
                        veh.d = 0.0;
                        veh.v = veh.v0 * 0.85;
                    }
                }
            }
            return traffic;
        }

        /// <summary>Spread `count` vehicles evenly (with jitter) along a lane.</summary>
        public static double[] PlaceAlongLane(double laneLength, int count, Func<double> rand)
        {
            var result = new double[Math.Max(0, count)];
            double spacing = laneLength / Math.Max(1.0, count);
            for (int i = 0; i < count; i++) result[i] = i * spacing + rand() * spacing * 0.5;
            return result;
        }
    }
}
