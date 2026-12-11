// TripPlanner — port of web/src/game/network/planner.js (shortestPath, planTrip,
// planConnectingTrip, legLengthM, legMinutes). Same Dijkstra (real km weights, same tie-break
// order), same leg minutes, same highlight rules (ghat / tunnel / long bridge from the data, plus
// "Leaving X" on the first leg, "Arriving at Y" on the last, "Connect at Z" at via stops).

using System;
using System.Collections.Generic;

namespace BharatRailSim.Network
{
    /// <summary>One leg of a planned trip, in the direction of travel.</summary>
    public class PlannedLeg
    {
        public int index;
        public string id;          // route id for this direction: "net-ndls-agc" (== routeId)
        public string routeId;     // same as id; Resources/Routes/<routeId>.json
        public string fromHub;
        public string toHub;
        public float realKm;
        public float gameKm;       // condensed length in km (web legLengthM / 1000)
        public float minutes;      // web legMinutes
        public string corridorId;
        public string highlight;   // why it is worth driving, or null (web trip leg.highlight)
        public int segmentIndex;
        public string viaHub;      // set on the first leg after a via stop
        public NetworkLeg leg;     // the network leg (corridor orientation)

        public bool isHighlight => !string.IsNullOrEmpty(highlight);
        public bool reversed => leg != null && !string.Equals(leg.from, fromHub, StringComparison.OrdinalIgnoreCase);
    }

    public class PlannedSegment
    {
        public int index;
        public string from;
        public string to;
        public int realKm;
        public int legCount;
        public float minutes;
        public List<string> hubs = new();
    }

    public class PlannedTrip
    {
        public string fromHub;
        public string toHub;
        public string name;
        public List<string> stops = new();
        public List<string> hubs = new();
        public List<PlannedSegment> segments = new();
        public List<PlannedLeg> legs = new();
        public int realKm;
        public float gameKm;
        public float minutes;

        /// <summary>Stable id for saves: stop codes joined, e.g. "NDLS-MAS" or "NDLS-BPL-MAS".</summary>
        public string Key => string.Join("-", stops);
    }

    /// <summary>Result of shortestPath: hub codes from -> to and the real km total.</summary>
    public class HubPath
    {
        public List<string> hubs = new();
        public double km;
    }

    public static class TripPlanner
    {
        // Web generateLeg.js constants.
        private const double Condense = 10;
        private const double MinLegM = 14000;
        private const double MaxLegM = 28000;
        /// <summary>A bridge at least this long makes a leg a highlight (already applied in the exported data).</summary>
        public const float HighlightBridgeM = 1000f;

        /// <summary>JS Math.round for the non-negative values used here.</summary>
        private static double JsRound(double x) => Math.Floor(x + 0.5);

        /// <summary>Game length (m) of a leg of realKm (web legLengthM).</summary>
        public static int LegLengthM(double realKm)
        {
            double v = Math.Min(Math.Max(realKm * 1000 / Condense, MinLegM), MaxLegM);
            return (int)(JsRound(v / 100) * 100);
        }

        /// <summary>Minutes to drive a leg: ~85 km/h average plus starting, stopping and halts (web legMinutes).</summary>
        public static int LegMinutes(double realKm, double halts = 1)
        {
            return (int)JsRound(LegLengthM(realKm) / 1000.0 / 85.0 * 60.0 + 3 + halts * 1.5);
        }

        /// <summary>Plan a trip from one hub to another (web planTrip). Null when identical or not connected.</summary>
        public static PlannedTrip Plan(string fromCode, string toCode)
        {
            if (fromCode == toCode) return null;
            return PlanConnecting(new[] { fromCode, toCode });
        }

        /// <summary>
        /// Plan through an ordered list of hub codes [from, ...vias, to] (web planConnectingTrip).
        /// Null if any code is unknown, fewer than two distinct stops, or a segment is not connected.
        /// </summary>
        public static PlannedTrip PlanConnecting(IList<string> stops)
        {
            if (!IndiaNetwork.IsLoaded || stops == null) return null;

            var clean = new List<string>();
            foreach (var raw in stops)
            {
                string s = raw?.Trim().ToUpperInvariant();
                if (string.IsNullOrEmpty(s) || !IndiaNetwork.HasHub(s)) return null;
                if (clean.Count == 0 || clean[clean.Count - 1] != s) clean.Add(s);
            }
            if (clean.Count < 2) return null;

            var trip = new PlannedTrip
            {
                fromHub = clean[0],
                toHub = clean[clean.Count - 1],
                stops = clean,
            };
            double totalKm = 0;
            double gameKm = 0;
            double totalMinutes = 0;

            for (int segIdx = 0; segIdx < clean.Count - 1; segIdx++)
            {
                string segFrom = clean[segIdx];
                string segTo = clean[segIdx + 1];
                var path = ShortestPath(segFrom, segTo);
                if (path == null) return null;

                totalKm += path.km;
                for (int k = segIdx == 0 ? 0 : 1; k < path.hubs.Count; k++)
                    trip.hubs.Add(path.hubs[k]);

                double segMinutes = 0;
                for (int i = 1; i < path.hubs.Count; i++)
                {
                    string a = path.hubs[i - 1];
                    string b = path.hubs[i];
                    var leg = IndiaNetwork.GetLeg(a, b);
                    if (leg == null) return null;
                    int lengthM = LegLengthM(leg.realKm);
                    int halts = Math.Min(3, Math.Max(1, lengthM / 7000));
                    int minutes = LegMinutes(leg.realKm, (int)Math.Ceiling(halts / 2.0));
                    segMinutes += minutes;
                    string routeId = IndiaNetwork.RouteIdFor(leg, a);
                    trip.legs.Add(new PlannedLeg
                    {
                        index = trip.legs.Count,
                        id = routeId,
                        routeId = routeId,
                        fromHub = a,
                        toHub = b,
                        realKm = leg.realKm,
                        gameKm = lengthM / 1000f,
                        minutes = minutes,
                        corridorId = leg.corridorId,
                        highlight = string.IsNullOrEmpty(leg.highlight) ? null : leg.highlight,
                        segmentIndex = segIdx,
                        viaHub = segIdx > 0 && i == 1 ? segFrom : null,
                        leg = leg,
                    });
                    gameKm += lengthM / 1000.0;
                    totalMinutes += minutes;
                }

                if (clean.Count > 2 && segIdx < clean.Count - 2 && trip.legs.Count > 0)
                {
                    var last = trip.legs[trip.legs.Count - 1];
                    if (string.IsNullOrEmpty(last.highlight)) last.highlight = "Connect at " + HubName(segTo);
                }

                var seg = new PlannedSegment
                {
                    index = segIdx,
                    from = segFrom,
                    to = segTo,
                    realKm = (int)JsRound(path.km),
                    legCount = path.hubs.Count - 1,
                    minutes = (float)segMinutes,
                    hubs = path.hubs,
                };
                trip.segments.Add(seg);
            }

            var first = trip.legs[0];
            if (string.IsNullOrEmpty(first.highlight)) first.highlight = "Leaving " + HubName(clean[0]);
            var final = trip.legs[trip.legs.Count - 1];
            if (string.IsNullOrEmpty(final.highlight)) final.highlight = "Arriving at " + HubName(clean[clean.Count - 1]);

            trip.realKm = (int)JsRound(totalKm);
            trip.gameKm = (float)(JsRound(gameKm * 10) / 10);
            trip.minutes = (float)totalMinutes;
            trip.name = $"{HubName(clean[0])} → {HubName(clean[clean.Count - 1])}";
            return trip;
        }

        private static string HubName(string code)
        {
            var h = IndiaNetwork.GetHub(code);
            if (h == null) return code;
            if (!string.IsNullOrEmpty(h.@short)) return h.@short;
            return string.IsNullOrEmpty(h.name) ? code : h.name;
        }

        /// <summary>
        /// Shortest path (real km) between two hubs, or null (web shortestPath). Dijkstra with the web's
        /// open-set order: the first node of minimal distance in insertion order wins ties.
        /// </summary>
        public static HubPath ShortestPath(string fromHub, string toHub)
        {
            if (!IndiaNetwork.IsLoaded) return null;
            fromHub = fromHub?.ToUpperInvariant();
            toHub = toHub?.ToUpperInvariant();
            if (!IndiaNetwork.HasHub(fromHub) || !IndiaNetwork.HasHub(toHub)) return null;

            var dist = new Dictionary<string, double> { [fromHub] = 0 };
            var prev = new Dictionary<string, string>();
            var open = new List<string> { fromHub }; // JS Set: insertion order; re-adding an existing member keeps its place

            while (open.Count > 0)
            {
                int ui = 0;
                for (int i = 1; i < open.Count; i++)
                    if (dist[open[i]] < dist[open[ui]]) ui = i;
                string u = open[ui];
                open.RemoveAt(ui);
                if (u == toHub) break;

                foreach (var e in IndiaNetwork.Edges(u))
                {
                    double d = dist[u] + e.km;
                    double cur = dist.TryGetValue(e.to, out var dv) ? dv : double.PositiveInfinity;
                    if (d < cur)
                    {
                        dist[e.to] = d;
                        prev[e.to] = u;
                        if (!open.Contains(e.to)) open.Add(e.to);
                    }
                }
            }

            if (!dist.ContainsKey(toHub)) return null;
            var hubs = new List<string> { toHub };
            while (hubs[0] != fromHub)
                hubs.Insert(0, prev[hubs[0]]);
            return new HubPath { hubs = hubs, km = dist[toHub] };
        }
    }
}
