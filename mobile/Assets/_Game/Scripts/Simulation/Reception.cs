// Reception — loop-line reception (MT4), C# port of web/src/game/simulation/reception.js (line by line; the JS is
// the truth), plus the web gameStore.js planPlayerReception() glue. Pure logic, double, no UnityEngine.
//
// At a station with platform loops the home signal may take the player's train off the up main: over a crossover
// onto the down main, then through the yard turnout into a loop beside a platform, instead of platform 1.
// Speed over the points: 30 km/h is the web's GAME ASSUMPTION (see the note in reception.js).

using System;
using System.Collections.Generic;

namespace BharatRailSim.Simulation
{
    /// <summary>A range along the route, metres.</summary>
    public struct SRange { public double from, to; public SRange(double f, double t) { from = f; to = t; } }

    /// <summary>One platform of a station: id as on the layout ("1", "2 3") and its two edges (lat, m).</summary>
    public sealed class PlatformDef { public string id; public double[] lat; }

    /// <summary>What reception and boarding read of a station.</summary>
    public sealed class ReceptionStation
    {
        public string id;
        public double platformStart, platformEnd;
        public PlatformDef[] platforms = Array.Empty<PlatformDef>();
    }

    /// <summary>A yard track with its offset function (web yardTrackSpans entry + its trackLayout line).</summary>
    public sealed class YardTrackDef
    {
        public string stationId, trackId;
        public double offset, fanStart;
        public Func<double, double> offsetAt;
        public string LineId => stationId + "-" + trackId;
    }

    /// <summary>Web planReception result (game.reception).</summary>
    public sealed class ReceptionPlan
    {
        public string stationId, lineId, trackId, platform; // platform "" = none (web null)
        public double lat, xFrom, xTo, limitFrom, limitTo, kmh;
        public int side;
        public bool told; // the driver has been told the home signal is set for the loop
    }

    /// <summary>Everything planPlayerReception reads (null in RunSetupInput = no reception, e.g. Classic scenery).</summary>
    public sealed class ReceptionInput
    {
        public bool doubleLine;
        public double downOffset;
        public ReceptionStation[] stations = Array.Empty<ReceptionStation>();
        public YardTrackDef[] yard = Array.Empty<YardTrackDef>();
        public string[] parkedLines = Array.Empty<string>();
        public SRange[] avoid = Array.Empty<SRange>();
        /// <summary>One 0…1 draw (the web's Math.random).</summary>
        public Func<double> rand = () => 1.0;
        public double chance = Reception.Chance;
    }

    public static class Reception
    {
        public const double Kmh = 30, XoLength = 130, XoGap = 20, Chance = 0.5; // web RECEPTION

        private static double Smooth(double a, double b, double s)
        {
            double t = Math.Min(1, Math.Max(0, (s - a) / (b - a)));
            return t * t * (3 - 2 * t);
        }

        /// <summary>Where a station's entry crossover lies: before its first yard turnout, clear of `avoid` by 20 m.</summary>
        public static SRange CrossoverSpan(double fanStart, IReadOnlyList<SRange> avoid)
        {
            double to = fanStart - XoGap;
            for (int i = 0; i < 12; i++)
            {
                bool hit = false;
                double hitFrom = 0;
                if (avoid != null)
                    for (int k = 0; k < avoid.Count; k++)
                        if (avoid[k].to > to - XoLength - 20 && avoid[k].from < to + 20) { hit = true; hitFrom = avoid[k].from; break; }
                if (!hit) break;
                to = hitFrom - 20;
            }
            return new SRange(to - XoLength, to);
        }

        /// <summary>The crossover's offset: from the up main (0) to the down main.</summary>
        public static double CrossoverOffset(double from, double to, double downOffset, double s) => downOffset * Smooth(from, to, s);

        /// <summary>Which platform edge is next to a track at `lat`: +1 left, -1 right, 0 none within reach.</summary>
        public static int PlatformSideAt(PlatformDef[] platforms, double lat, double reach = 3)
        {
            int best = 0;
            double bestD = reach;
            if (platforms == null) return 0;
            foreach (var p in platforms)
                if (p.lat != null)
                    foreach (double edge in p.lat)
                    {
                        double d = edge - lat;
                        if (Math.Abs(d) < bestD) { bestD = Math.Abs(d); best = Math.Sign(d); }
                    }
            return best;
        }

        /// <summary>This run's reception, or null (stay on the main). fits(y) = false when the standing train would
        /// still foul the down main.</summary>
        public static ReceptionPlan Plan(ReceptionInput o, string destinationId, Func<YardTrackDef, bool> fits)
        {
            if (o == null || !o.doubleLine) return null;
            ReceptionStation st = null;
            foreach (var x in o.stations) if (x.id == destinationId) { st = x; break; }
            if (st == null || st == o.stations[0]) return null;
            double firstFan = double.PositiveInfinity;
            YardTrackDef pick = null;
            int pickSide = 0;
            bool any = false;
            foreach (var y in o.yard)
            {
                if (y.stationId != st.id || !(y.offset < 0)) continue;
                any = true;
                firstFan = Math.Min(firstFan, y.fanStart);
                if (pick != null) continue;
                if (Array.IndexOf(o.parkedLines, y.LineId) >= 0 || (fits != null && !fits(y))) continue;
                int side = PlatformSideAt(st.platforms, y.offset);
                if (side != 0) { pick = y; pickSide = side; }
            }
            if (!any || pick == null || o.rand() >= o.chance) return null;
            var xo = CrossoverSpan(firstFan, o.avoid);
            // the platform face beside the loop: an island "2 3" names its two faces in the order of its edges
            string platform = null;
            foreach (var p in st.platforms)
            {
                int k = -1;
                if (p.lat != null) for (int i = 0; i < p.lat.Length; i++) if (Math.Abs(p.lat[i] - pick.offset) < 3) { k = i; break; }
                if (k < 0) continue;
                var faces = (p.id ?? "").Split(' ');
                platform = faces.Length == p.lat.Length ? faces[k] : p.id;
                break;
            }
            return new ReceptionPlan
            {
                stationId = st.id, lineId = pick.LineId, trackId = pick.trackId, lat = pick.offset, side = pickSide,
                xFrom = xo.from, xTo = xo.to, limitFrom = xo.from, limitTo = st.platformEnd, kmh = Kmh, platform = platform ?? "",
            };
        }

        /// <summary>The player's offset along a reception: up main → crossover → down main → the yard line's own fan.</summary>
        public static double Offset(ReceptionPlan rec, double downOffset, Func<double, double> yardOffsetAt, double s) =>
            s < rec.xTo ? CrossoverOffset(rec.xFrom, rec.xTo, downOffset, s) : yardOffsetAt(s);

        /// <summary>The speed limit over the points (joins the run's limits).</summary>
        public static SpeedLimit Limit(ReceptionPlan rec) => new SpeedLimit
        {
            from = rec.limitFrom, to = rec.limitTo, kmh = (float)rec.kmh,
            reason = "Loop line · PF " + (rec.platform != "" ? rec.platform : rec.trackId),
        };

        /// <summary>
        /// Web gameStore planPlayerReception(): sets run.reception, the player's path and the 30 km/h limit.
        /// </summary>
        public static void PlanForRun(RunState run, ReceptionInput o)
        {
            run.reception = null;
            run.playerDiversion = null;
            if (o == null) return;
            var stops = run.routeJourney != null ? run.routeJourney.stops : null;
            double marker = stops != null && stops.Length > 0 ? RunGeometry.Widen(stops[stops.Length - 1].marker) : 0;
            double rearAt = marker - run.formationLength;
            // standing at the platform, the rear must be >= 4.5 m from the down main (a coach is 3.2 m wide)
            var rec = Plan(o, run.routeJourney?.destinationId,
                y => y.offsetAt != null && rearAt > y.fanStart && Math.Abs(y.offsetAt(rearAt) - o.downOffset) >= 4.5);
            if (rec == null) return;
            Func<double, double> yardAt = null;
            foreach (var y in o.yard) if (y.LineId == rec.lineId) { yardAt = y.offsetAt; break; }
            double down = o.downOffset;
            run.playerDiversion = s => Offset(rec, down, yardAt, s);
            var limits = new SpeedLimit[run.runLimits.Length + 1];
            Array.Copy(run.runLimits, limits, run.runLimits.Length);
            limits[limits.Length - 1] = Limit(rec);
            run.runLimits = limits;
            run.reception = rec;
            foreach (var st in o.stations)
                if (st.id == rec.stationId)
                {
                    // the platform edges as seen from that track, nearest edge first (web SimulationDriver platformsOf)
                    run.loopPlatforms = new PlatformDef[st.platforms.Length];
                    for (int i = 0; i < st.platforms.Length; i++)
                    {
                        var src = st.platforms[i].lat ?? Array.Empty<double>();
                        var lat = new double[src.Length];
                        for (int k = 0; k < lat.Length; k++) lat[k] = src[k] - rec.lat;
                        for (int k = 1; k < lat.Length; k++) // stable sort by |lat|
                        {
                            double v = lat[k];
                            int j = k - 1;
                            while (j >= 0 && Math.Abs(lat[j]) > Math.Abs(v)) { lat[j + 1] = lat[j]; j--; }
                            lat[j + 1] = v;
                        }
                        run.loopPlatforms[i] = new PlatformDef { id = st.platforms[i].id, lat = lat };
                    }
                    break;
                }
        }
    }
}
