// IndiaNetwork — the Bharat Network: 49 hubs, 52 legs, 7 corridors, exported from the web game
// (web/src/game/network, via web/scripts/export-shared.mjs -> shared/network/india-network.json
// -> Data/Network/india-network.json). Pure data + lookups, no MonoBehaviour.
//
// Every leg exists as a route in both directions: `routeId` is the corridor orientation
// ("net-ndls-agc"), `reverseRouteId` the other way ("net-agc-ndls"). Route JSON for each lives in
// Resources/Routes/<routeId>.json. Use RouteIdFor(...) to get the id for the direction of travel.
//
// JSON field names below match the export exactly (JsonUtility). Fields the game does not use yet
// (corridor leg features, station sheds/bankers) are left out; JsonUtility ignores them.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.Network
{
    [Serializable] public class NetworkRegional { public string script; public string text; }
    [Serializable] public class NetworkFood { public string hi; public string en; }
    [Serializable] public class NetworkBankers { public string toward; }

    [Serializable]
    public class NetworkStationInfo
    {
        public int platforms;
        public string signature;
        public int longestPfM;
        public string shedSize;
        public string[] sheds;
        public NetworkFood food;
        public NetworkBankers bankers;
    }

    [Serializable]
    public class NetworkHub
    {
        public string code;       // "NDLS"
        public string name;       // "New Delhi"
        public string @short;     // "New Delhi", "Nagpur Jn"
        public string hindi;
        public string state;
        public string zone;
        public string division;
        public float elevationM;
        public string category;   // "NSG1" ... (may be empty)
        public bool metro;
        public bool terminus;
        public string[] src;
        public NetworkRegional regional;   // regional-script name (script/text); text is null when absent
        public NetworkStationInfo station; // platform/shed/food data; null-ish fields when absent
    }

    [Serializable]
    public class NetworkStop
    {
        public string code;
        public string name;
        public string hindi;
        public float km;
        public NetworkRegional regional;
    }

    [Serializable]
    public class NetworkCorridorLeg
    {
        public string from;
        public string to;
        public float realKm;
        public float maxKmh;
        public bool @double;
        public bool electrified;
        public string terrain;
        public string[] src;
        public NetworkStop[] stations;
    }

    [Serializable]
    public class NetworkCorridor
    {
        public string id;     // "gt"
        public string name;   // "Grand Trunk route"
        public string color;  // "#f08c2e"
        public NetworkCorridorLeg[] legs;
    }

    /// <summary>One leg of the network, as listed in india-network.json "legs".</summary>
    [Serializable]
    public class NetworkLeg
    {
        public string id;             // "NDLS-AGC" (corridor orientation, hub codes)
        public string routeId;        // "net-ndls-agc" (route for from -> to)
        public string reverseRouteId; // "net-agc-ndls" (route for to -> from)
        public string from;
        public string to;
        public string corridorId;
        public string corridorName;
        public float realKm;
        public float maxKmh;
        public bool @double;
        public bool electrified;
        public string terrain;
        public float lengthM;         // game length of the condensed leg
        public float minutes;         // planner minutes (web legMinutes)
        public string highlight;      // ghat/tunnel/long-bridge name, "" = none
        public bool isHighlight;
    }

    [Serializable] public class NetworkViewBox { public float x; public float y; public float w; public float h; }
    /// <summary>A hub on the schematic map (web mapLayout hubXY); labelLeft = its name sits left of the dot (web LABEL_LEFT).</summary>
    [Serializable] public class NetworkMapHub { public string code; public float x; public float y; public bool labelLeft; }

    [Serializable]
    public class NetworkMap
    {
        public float w;
        public float h;
        public NetworkViewBox viewBox;
        public NetworkViewBox indiaViewBox;
        public NetworkMapHub[] hubs;
        public string mainlandPath;
        public string[] islandsPaths;
    }

    [Serializable]
    public class NetworkData
    {
        public NetworkHub[] hubs;
        public NetworkCorridor[] corridors;
        public NetworkLeg[] legs;
        public string[] defaultTrip;
        public NetworkMap map;
    }

    /// <summary>A directed edge of the hub graph (planner adjacency).</summary>
    public struct NetworkEdge
    {
        public string to;
        public float km;
        public string corridorId;
    }

    public static class IndiaNetwork
    {
        private static NetworkData data;
        private static readonly Dictionary<string, NetworkHub> hubMap = new();
        private static readonly Dictionary<string, NetworkCorridor> corridorMap = new();
        private static readonly Dictionary<string, NetworkLeg> legById = new();   // "NDLS-AGC"
        private static readonly Dictionary<string, NetworkLeg> legByRoute = new(); // route id or reverse route id
        private static readonly Dictionary<string, NetworkLeg> legByPair = new();  // "A|B" and "B|A" -> first leg (web findLeg)
        private static readonly Dictionary<string, List<NetworkEdge>> adjacency = new();
        private static readonly List<NetworkEdge> noEdges = new();

        public static bool IsLoaded => data != null;

        public static void Load(TextAsset asset)
        {
            if (asset == null) return;
            Load(asset.text);
        }

        public static void Load(string json)
        {
            if (string.IsNullOrEmpty(json)) return;
            var parsed = JsonUtility.FromJson<NetworkData>(json);
            if (parsed == null || parsed.hubs == null || parsed.legs == null) return;
            data = parsed;

            hubMap.Clear();
            foreach (var h in data.hubs)
                hubMap[h.code] = h;

            corridorMap.Clear();
            if (data.corridors != null)
                foreach (var c in data.corridors)
                    corridorMap[c.id] = c;

            legById.Clear();
            legByRoute.Clear();
            legByPair.Clear();
            adjacency.Clear();
            // Same order as the web's networkAdjacency(): legs in corridor order, from->to then to->from.
            foreach (var leg in data.legs)
            {
                legById[leg.id] = leg;
                legByRoute[leg.routeId] = leg;
                legByRoute[leg.reverseRouteId] = leg;
                string ab = leg.from + "|" + leg.to;
                string ba = leg.to + "|" + leg.from;
                if (!legByPair.ContainsKey(ab)) legByPair[ab] = leg;
                if (!legByPair.ContainsKey(ba)) legByPair[ba] = leg;
                AddEdge(leg.from, leg.to, leg);
                AddEdge(leg.to, leg.from, leg);
            }
        }

        private static void AddEdge(string a, string b, NetworkLeg leg)
        {
            if (!adjacency.TryGetValue(a, out var list))
            {
                list = new List<NetworkEdge>();
                adjacency[a] = list;
            }
            list.Add(new NetworkEdge { to = b, km = leg.realKm, corridorId = leg.corridorId });
        }

        // ── Hubs ──

        public static NetworkHub GetHub(string code)
        {
            if (string.IsNullOrEmpty(code)) return null;
            if (hubMap.TryGetValue(code, out var h)) return h;
            return hubMap.TryGetValue(code.ToUpperInvariant(), out h) ? h : null;
        }

        public static bool HasHub(string code) => GetHub(code) != null;
        public static NetworkHub[] AllHubs() => data?.hubs ?? Array.Empty<NetworkHub>();
        public static int HubCount => data?.hubs?.Length ?? 0;

        // ── Corridors ──

        public static NetworkCorridor GetCorridor(string corridorId)
        {
            return corridorId != null && corridorMap.TryGetValue(corridorId, out var c) ? c : null;
        }

        public static NetworkCorridor[] AllCorridors() => data?.corridors ?? Array.Empty<NetworkCorridor>();

        // ── Legs ──

        public static NetworkLeg[] AllLegs() => data?.legs ?? Array.Empty<NetworkLeg>();
        public static int LegCount => data?.legs?.Length ?? 0;

        /// <summary>The web's default trip (hub codes), e.g. { "NDLS", "MAS" }.</summary>
        public static string[] DefaultTrip => data?.defaultTrip ?? Array.Empty<string>();

        public static NetworkMap Map => data?.map;

        /// <summary>
        /// A leg by "FROM-TO" hub-code id in either direction ("NDLS-AGC" or "AGC-NDLS"), or by route id
        /// ("net-ndls-agc" / "net-agc-ndls"). Null when the network has no such leg.
        /// </summary>
        public static NetworkLeg GetLeg(string id)
        {
            if (string.IsNullOrEmpty(id) || data == null) return null;
            if (legById.TryGetValue(id, out var leg)) return leg;
            if (legByRoute.TryGetValue(id.ToLowerInvariant(), out leg)) return leg;
            var parts = id.Split('-');
            if (parts.Length == 2) return GetLeg(parts[0], parts[1]);
            return null;
        }

        /// <summary>The leg joining two adjacent hubs, either direction (first match in corridor order, like web findLeg).</summary>
        public static NetworkLeg GetLeg(string fromHub, string toHub)
        {
            if (data == null || string.IsNullOrEmpty(fromHub) || string.IsNullOrEmpty(toHub)) return null;
            return legByPair.TryGetValue(fromHub.ToUpperInvariant() + "|" + toHub.ToUpperInvariant(), out var leg) ? leg : null;
        }

        /// <summary>The leg that owns a route id (either direction); reversed = the id is the reverse route.</summary>
        public static NetworkLeg GetLegByRoute(string routeId, out bool reversed)
        {
            reversed = false;
            if (string.IsNullOrEmpty(routeId) || data == null) return null;
            if (!legByRoute.TryGetValue(routeId.ToLowerInvariant(), out var leg)) return null;
            reversed = string.Equals(routeId, leg.reverseRouteId, StringComparison.OrdinalIgnoreCase)
                       && !string.Equals(routeId, leg.routeId, StringComparison.OrdinalIgnoreCase);
            return leg;
        }

        /// <summary>The route id for driving a leg starting at fromHub (corridor direction -> routeId, otherwise reverseRouteId).</summary>
        public static string RouteIdFor(NetworkLeg leg, string fromHub)
        {
            if (leg == null) return null;
            return string.Equals(leg.from, fromHub, StringComparison.OrdinalIgnoreCase) ? leg.routeId : leg.reverseRouteId;
        }

        /// <summary>The route id for driving from one hub to an adjacent hub, or null if no leg joins them.</summary>
        public static string RouteIdFor(string fromHub, string toHub)
        {
            return RouteIdFor(GetLeg(fromHub, toHub), fromHub);
        }

        /// <summary>
        /// Resolve either a route id ("net-ndls-agc") or a leg id ("NDLS-AGC", read as from-to in that
        /// direction of travel) to a route id. Returns null if the network has no such leg.
        /// </summary>
        public static string ResolveRouteId(string idOrRouteId)
        {
            if (string.IsNullOrEmpty(idOrRouteId) || data == null) return null;
            string id = idOrRouteId.Trim();
            if (id.StartsWith("net-", StringComparison.OrdinalIgnoreCase))
                return legByRoute.ContainsKey(id.ToLowerInvariant()) ? id.ToLowerInvariant() : null;
            var parts = id.Split('-');
            if (parts.Length == 2) return RouteIdFor(parts[0], parts[1]);
            return null;
        }

        /// <summary>Parse "net-ndls-agc" to hub codes ("NDLS", "AGC"); false if not of that form (web parseLegId).</summary>
        public static bool TryParseRouteId(string routeId, out string from, out string to)
        {
            from = to = null;
            if (string.IsNullOrEmpty(routeId)) return false;
            var parts = routeId.Split('-');
            if (parts.Length != 3 || parts[0] != "net" || parts[1].Length == 0 || parts[2].Length == 0) return false;
            from = parts[1].ToUpperInvariant();
            to = parts[2].ToUpperInvariant();
            return true;
        }

        // ── Graph ──

        /// <summary>Edges out of a hub in web adjacency order (a hub with two legs to one neighbour lists both).</summary>
        public static List<NetworkEdge> Edges(string hubCode)
        {
            return hubCode != null && adjacency.TryGetValue(hubCode, out var e) ? e : noEdges;
        }

        /// <summary>Distinct neighbour hub codes of a hub, nearest first (web neighborsOf).</summary>
        public static List<string> Neighbors(string hubCode)
        {
            var best = new Dictionary<string, float>();
            var order = new List<string>();
            foreach (var e in Edges(hubCode))
            {
                if (!best.TryGetValue(e.to, out var km))
                {
                    best[e.to] = e.km;
                    order.Add(e.to);
                }
                else if (e.km < km)
                    best[e.to] = e.km;
            }
            order.Sort((a, b) => best[a].CompareTo(best[b])); // List.Sort is unstable; ties are rare, order is cosmetic
            return order;
        }
    }
}
