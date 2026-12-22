// Boarding — L4 doors and boarding, C# port of web/src/game/simulation/boarding.js (line by line; the JS is the
// truth). When the doors are open at a halt, how far boarding has got, where each door's parts sit and where each
// passenger getting off or on is. Pure logic, double, no UnityEngine; Train/BoardingView.cs draws it.
// The times are the web's game assumptions (web/docs/LIVING_WORLD_PLAN.md §7).

using System;
using System.Collections.Generic;

namespace BharatRailSim.Simulation
{
    public enum BoardingPhase { None, Arrived, Open, Closing, Terminus }

    /// <summary>Web game.boarding. A struct: made fresh every step without garbage.</summary>
    public struct BoardingState
    {
        public BoardingPhase phase;
        public int doors;            // 0 | 1: the target; the drawing eases it
        public double alightFrac, boardFrac;
        public int side;             // +1 left of the track (positive lat), -1 the other side, 0 none
        public string stationId;
        public double openT, openW;  // s since the doors began to open; s the doors stay open
    }

    /// <summary>Web COACH_DOORS entry (game-config.json "coachDoors").</summary>
    [Serializable]
    public class CoachDoorDef
    {
        public string id;
        public double[] xs;
        public double w, y0, y1, z;
        public string style;         // "inward" | "swing" | "slide"
        public double plug, along, maxDeg;
        public string paint;
    }

    public struct DoorPart { public bool shown; public double x, y, z, yaw, w, h; }
    public struct DoorPoseResult { public DoorPart doorway, leaf; }

    public struct WalkerPlan { public int door; public bool alight; public int k, dir; public double off, rise; }
    public struct WalkerAt { public double x, y, z, yaw; public bool moving; }

    public static class Boarding
    {
        public const double OpenDelay = 1.5, CloseLead = 5, AlightShare = 0.35; // web BOARDING
        public const double WalkSpeed = 1.3, WalkGap = 1.5, PlatformY = 0.76;   // web WALK

        /// <summary>Door side of the platform next to the player's track (lat 0): +1 positive lat, -1, 0 none.</summary>
        public static int PlatformSide(PlatformDef[] platforms, double reach = 3)
        {
            int best = 0;
            double bestD = reach;
            if (platforms == null) return 0;
            foreach (var p in platforms)
            {
                if (p.lat == null || p.lat.Length == 0) continue;
                double edge = p.lat[0];
                if (Math.Abs(edge) > bestD) continue;
                bestD = Math.Abs(edge);
                best = Math.Sign(edge);
            }
            return best;
        }

        /// <summary>The timeline numbers for a halt of `dwell` seconds (short halts are squeezed).</summary>
        public static void Times(double dwell, out double openDelay, out double closeAt)
        {
            double d = Math.Max(0, dwell);
            openDelay = Math.Min(OpenDelay, d * 0.1);
            double closeLead = Math.Min(CloseLead, d * 0.3);
            closeAt = Math.Max(openDelay, d - closeLead);
        }

        /// <summary>Where boarding stands now (web boardingState).</summary>
        public static BoardingState StateOf(Journey journey, JourneyConfig cfg, Func<string, PlatformDef[]> platformsOf)
        {
            if (journey == null || cfg == null) return default;
            if (journey.state != JourneyState.Completed && journey.state != JourneyState.Dwell) return default;
            var stops = Journey.StopsOf(cfg);
            if (stops == null || stops.Length == 0) return default;
            var stop = stops[Math.Min(journey.stopIndex, stops.Length - 1)];
            int side = PlatformSide(platformsOf != null ? platformsOf(stop.stationId) : null);
            if (journey.state == JourneyState.Completed)
                return new BoardingState { phase = BoardingPhase.Terminus, doors = side != 0 ? 1 : 0, alightFrac = 1, boardFrac = 0, side = side, stationId = stop.stationId, openT = 1e3, openW = 1e3 };
            double dwell = stop.dwell;
            double t = dwell - Math.Max(0, journey.dwellTimer); // seconds into the halt
            Times(dwell, out double openDelay, out double closeAt);
            var b = new BoardingState { side = side, stationId = stop.stationId, openW = closeAt - openDelay };
            if (t < openDelay) { b.phase = BoardingPhase.Arrived; return b; }
            if (t >= closeAt) { b.phase = BoardingPhase.Closing; b.alightFrac = 1; b.boardFrac = 1; b.openT = b.openW; return b; }
            double f = closeAt > openDelay ? (t - openDelay) / (closeAt - openDelay) : 1;
            b.phase = BoardingPhase.Open;
            b.doors = side != 0 ? 1 : 0;
            b.openT = t - openDelay;
            b.alightFrac = Math.Min(1, f / AlightShare);
            b.boardFrac = Math.Max(0, Math.Min(1, (f - AlightShare) / (1 - AlightShare)));
            return b;
        }

        /// <summary>Is route position s alongside the platform? (a long rake at a short halt keeps the other doors shut)</summary>
        public static bool AlongPlatform(double s, double platformStart, double platformEnd, double margin = 1) =>
            s >= platformStart - margin && s <= platformEnd + margin;

        /// <summary>Where one boarding door's parts sit, WEB vehicle frame (x forward, y up from rail top, z right).</summary>
        public static DoorPoseResult DoorPose(CoachDoorDef door, double x, int zSign, double open)
        {
            var r = new DoorPoseResult();
            if (!(open > 0.01)) return r;
            double h = door.y1 - door.y0, y = (door.y0 + door.y1) / 2;
            r.doorway = new DoorPart { shown = true, x = x, y = y, z = zSign * (door.z + 0.018), w = door.w, h = h };
            int sx = x == 0 ? 1 : Math.Sign(x); // +1: door at the front end
            if (door.style == "swing")
            {
                double a = (door.maxDeg > 0 ? door.maxDeg : 85) * Math.PI / 180 * open;
                double hx = x + sx * door.w / 2; // hinge on the end-side edge
                double dx = -sx * Math.Cos(a), dz = zSign * Math.Sin(a);
                r.leaf = new DoorPart { shown = true, x = hx + dx * door.w / 2, y = y, z = zSign * (door.z + 0.045) + dz * door.w / 2, yaw = Math.Atan2(-dz, dx), w = door.w, h = h };
                return r;
            }
            if (door.style == "slide")
            {
                double plugT = Math.Min(1, open / 0.25);
                double alongT = Math.Max(0, (open - 0.25) / 0.75);
                double ease = 1 - Math.Pow(1 - alongT, 3);
                r.leaf = new DoorPart { shown = true, x = x - sx * door.along * ease, y = y, z = zSign * (door.z + 0.02 + door.plug * (1 - (1 - plugT) * (1 - plugT))), w = door.w, h = h };
                return r;
            }
            // 'inward' (LHB, ICF): only the leaf's edge shows, a thin strip just inside the hinge jamb
            double edge = 0.07 * open;
            r.leaf = new DoorPart { shown = true, x = x + sx * (door.w / 2 - edge / 2), y = y, z = zSign * (door.z + 0.03), w = edge, h = h };
            return r;
        }

        /// <summary>Who uses which door at this halt; deterministic from `rand` (0…1).</summary>
        public static List<WalkerPlan> PlanWalkers(int doorCount, int max, Func<double> rand)
        {
            var list = new List<WalkerPlan>();
            if (doorCount <= 0 || max <= 0) return list;
            var order = new int[doorCount];
            for (int i = 0; i < doorCount; i++) order[i] = i;
            for (int i = doorCount - 1; i > 0; i--)
            {
                int j = (int)Math.Floor(rand() * (i + 1));
                (order[i], order[j]) = (order[j], order[i]);
            }
            for (int round = 0; round < 3 && list.Count < max; round++)
                foreach (int door in order)
                {
                    if (list.Count >= max) break;
                    bool alight = round == 0 ? rand() < 0.7 : round == 1 ? false : rand() < 0.35;
                    int k = 0;
                    foreach (var w in list) if (w.door == door && w.alight == alight) k++;
                    int dir = rand() < 0.5 ? -1 : 1;
                    double off = (rand() - 0.5) * 0.8;
                    list.Add(new WalkerPlan { door = door, alight = alight, k = k, dir = dir, off = off, rise = rand() * 0.6 });
                }
            return list;
        }

        private struct P3 { public double u, y, n; public P3(double a, double b, double c) { u = a; y = b; n = c; } }

        private static P3 PathPoint(CoachDoorDef door, in WalkerPlan w, int i)
        {
            if (!w.alight) i = 3 - i; // boarders walk the same path the other way
            double queue = w.k * 0.9;
            switch (i)
            {
                case 0: return new P3(0, door.y0, -0.55);
                case 1: return new P3(0, PlatformY, 0.4);
                case 2: return new P3(w.dir * 0.9 + w.off * 0.5, PlatformY, 1.9 + w.rise);
                default: return new P3(w.dir * (3 + queue) + w.off, PlatformY, 3 + w.rise + queue * 0.4);
            }
        }

        private static double Seg(in P3 a, in P3 b)
        {
            double du = b.u - a.u, dn = b.n - a.n, dy = (b.y - a.y) * 0.3;
            return Math.Sqrt(du * du + dn * dn + dy * dy);
        }

        /// <summary>Where one walker is now, WEB vehicle frame; false when not drawn (web walkerPose).</summary>
        public static bool WalkerPose(in WalkerPlan w, CoachDoorDef door, double x, int zSign, in BoardingState b, out WalkerAt at)
        {
            at = default;
            if (b.phase == BoardingPhase.None || b.side == 0) return false;
            P3 p0 = PathPoint(door, w, 0), p1 = PathPoint(door, w, 1), p2 = PathPoint(door, w, 2), p3 = PathPoint(door, w, 3);
            double l1 = Seg(p0, p1), l2 = Seg(p1, p2), l3 = Seg(p2, p3), len = l1 + l2 + l3;
            double W = Math.Max(0.1, b.openW);
            double split = W * AlightShare;
            double start = w.alight ? Math.Min(w.k * WalkGap, split * 0.6) : split + Math.Min(w.k * WalkGap, (W - split) * 0.5);
            double avail = (w.alight ? W : W - 0.4) - start; // boarders are in before the doors shut
            double speed = Math.Max(WalkSpeed, len / Math.Max(0.5, avail));
            double d = Math.Max(0, Math.Min(len, (b.openT - start) * speed));
            if (w.alight && d <= 0) return false; // still inside
            if (!w.alight && d >= len) return false; // boarded
            at.moving = d > 0 && d < len;
            P3 a = p0, c = p1;
            double seg = l1;
            if (d > seg) { d -= seg; a = p1; c = p2; seg = l2; if (d > seg) { d -= seg; a = p2; c = p3; seg = l3; } }
            double t = Math.Min(1, d / Math.Max(1e-6, seg));
            double du = c.u - a.u, dn = c.n - a.n, dz = zSign * dn;
            at.x = x + a.u + du * t;
            at.y = a.y + (c.y - a.y) * t;
            at.z = zSign * (door.z + a.n + dn * t);
            at.yaw = Math.Atan2(-dz, du);
            return true;
        }
    }
}
