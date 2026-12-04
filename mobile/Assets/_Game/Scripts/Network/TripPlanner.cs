// TripPlanner — find the shortest path between two hubs on the network.
// Uses Dijkstra on the corridor graph (weighted by game_km).

using System;
using System.Collections.Generic;

namespace BharatRailSim.Network
{
    public class PlannedTrip
    {
        public string fromHub;
        public string toHub;
        public string name;
        public List<PlannedLeg> legs = new();
        public int[] highlights;
        public float totalGameKm;
        public float estimatedMinutes;
    }

    public class PlannedLeg
    {
        public int index;
        public string fromHub;
        public string toHub;
        public NetworkCorridor corridor;
        public float gameKm;
        public float estimatedMinutes;
        public bool isHighlight;
    }

    public static class TripPlanner
    {
        /// <summary>
        /// Plan a trip from one hub to another using Dijkstra shortest path.
        /// Returns null if no path exists.
        /// </summary>
        public static PlannedTrip Plan(string fromCode, string toCode)
        {
            if (!IndiaNetwork.IsLoaded) return null;
            if (fromCode == toCode) return null;

            // Check for a pre-defined trip first
            var predef = IndiaNetwork.GetTrip($"{fromCode}-{toCode}")
                      ?? IndiaNetwork.GetTrip($"{toCode}-{fromCode}");
            if (predef != null)
                return BuildFromPredef(predef, fromCode);

            // Dijkstra
            var path = ShortestPath(fromCode, toCode);
            if (path == null || path.Count < 2) return null;

            return BuildFromPath(path, fromCode, toCode);
        }

        private static PlannedTrip BuildFromPredef(NetworkTrip trip, string fromCode)
        {
            var planned = new PlannedTrip
            {
                fromHub = fromCode,
                name = trip.name,
                highlights = trip.highlights,
                legs = new List<PlannedLeg>()
            };

            bool reversed = trip.legs.Length > 0 && !trip.legs[0].StartsWith(fromCode);
            var legIds = new List<string>(trip.legs);
            if (reversed) legIds.Reverse();

            float totalKm = 0f;
            float totalMin = 0f;

            for (int i = 0; i < legIds.Count; i++)
            {
                var parts = legIds[i].Split('-');
                if (parts.Length < 2) continue;
                string from = reversed ? parts[1] : parts[0];
                string to = reversed ? parts[0] : parts[1];
                var corridor = IndiaNetwork.GetCorridor(from, to);
                if (corridor == null) continue;

                float mins = corridor.gameKm / (corridor.speedLimit / 3.6f / 1000f * 60f);
                mins = Math.Max(12f, Math.Min(25f, mins)); // clamp to reasonable play time

                bool highlight = trip.highlights != null && Array.IndexOf(trip.highlights, i) >= 0;

                planned.legs.Add(new PlannedLeg
                {
                    index = i,
                    fromHub = from,
                    toHub = to,
                    corridor = corridor,
                    gameKm = corridor.gameKm,
                    estimatedMinutes = mins,
                    isHighlight = highlight
                });

                totalKm += corridor.gameKm;
                totalMin += mins;
                planned.toHub = to;
            }

            planned.totalGameKm = totalKm;
            planned.estimatedMinutes = totalMin;
            return planned;
        }

        private static PlannedTrip BuildFromPath(List<string> path, string from, string to)
        {
            var planned = new PlannedTrip
            {
                fromHub = from,
                toHub = to,
                name = $"{from} → {to}",
                legs = new List<PlannedLeg>()
            };

            float totalKm = 0f;
            float totalMin = 0f;

            for (int i = 0; i < path.Count - 1; i++)
            {
                var corridor = IndiaNetwork.GetCorridor(path[i], path[i + 1]);
                if (corridor == null) continue;

                float mins = Math.Max(12f, Math.Min(25f, corridor.gameKm * 0.8f));

                planned.legs.Add(new PlannedLeg
                {
                    index = i,
                    fromHub = path[i],
                    toHub = path[i + 1],
                    corridor = corridor,
                    gameKm = corridor.gameKm,
                    estimatedMinutes = mins,
                    isHighlight = false
                });

                totalKm += corridor.gameKm;
                totalMin += mins;
            }

            // Mark the top 3 scenic legs as highlights
            var byKm = new List<PlannedLeg>(planned.legs);
            byKm.Sort((a, b) => b.gameKm.CompareTo(a.gameKm));
            var highlightList = new List<int>();
            for (int i = 0; i < Math.Min(3, byKm.Count); i++)
            {
                byKm[i].isHighlight = true;
                highlightList.Add(byKm[i].index);
            }
            planned.highlights = highlightList.ToArray();

            planned.totalGameKm = totalKm;
            planned.estimatedMinutes = totalMin;
            return planned;
        }

        /// <summary>
        /// Dijkstra shortest path on the network graph.
        /// </summary>
        private static List<string> ShortestPath(string from, string to)
        {
            var dist = new Dictionary<string, float>();
            var prev = new Dictionary<string, string>();
            var visited = new HashSet<string>();

            // Priority queue (simple sorted set for small graphs)
            var queue = new SortedSet<(float d, string code)>(
                Comparer<(float d, string code)>.Create((a, b) =>
                {
                    int cmp = a.d.CompareTo(b.d);
                    return cmp != 0 ? cmp : string.Compare(a.code, b.code, StringComparison.Ordinal);
                }));

            dist[from] = 0f;
            queue.Add((0f, from));

            while (queue.Count > 0)
            {
                var (d, current) = queue.Min;
                queue.Remove(queue.Min);

                if (current == to) break;
                if (visited.Contains(current)) continue;
                visited.Add(current);

                foreach (var neighbor in IndiaNetwork.Neighbors(current))
                {
                    var corridor = IndiaNetwork.GetCorridor(current, neighbor);
                    if (corridor == null) continue;

                    float newDist = d + corridor.gameKm;
                    if (!dist.ContainsKey(neighbor) || newDist < dist[neighbor])
                    {
                        if (dist.ContainsKey(neighbor))
                            queue.Remove((dist[neighbor], neighbor));
                        dist[neighbor] = newDist;
                        prev[neighbor] = current;
                        queue.Add((newDist, neighbor));
                    }
                }
            }

            if (!prev.ContainsKey(to) && from != to) return null;

            var path = new List<string>();
            string node = to;
            while (node != null)
            {
                path.Add(node);
                node = prev.TryGetValue(node, out var p) ? p : null;
            }
            path.Reverse();
            return path;
        }
    }
}
