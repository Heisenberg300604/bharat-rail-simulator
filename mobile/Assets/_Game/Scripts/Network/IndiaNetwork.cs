// IndiaNetwork — the graph of India's main rail lines.
// Loaded from Data/Network/india-network.json (from shared/network/).
// Pure data + graph queries, no MonoBehaviour.

using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace BharatRailSim.Network
{
    [Serializable]
    public class NetworkHub
    {
        public string code;
        public string name;
        public float lat;
        public float lng;
        public string zone;
        public string @class; // "NSG1", "A1", etc.
        public string style;  // "delhi-sandstone", "mumbai-gothic", etc.
    }

    [Serializable]
    public class NetworkCorridor
    {
        public string from;
        public string to;
        public float distanceKm;
        public float gameKm;
        public string terrain;
        public float speedLimit;
        public string line; // "single", "double"
        public bool electrified;
        public string[] stations;
        public string signature;
        public string biome;
    }

    [Serializable]
    public class NetworkTrip
    {
        public string id;
        public string name;
        public string service;
        public string[] legs; // corridor IDs: "NDLS-AGC", "AGC-JHS", ...
        public int[] highlights;
    }

    [Serializable]
    public class NetworkData
    {
        public NetworkHub[] hubs;
        public NetworkCorridor[] corridors;
        public NetworkTrip[] trips;
    }

    public static class IndiaNetwork
    {
        private static NetworkData data;
        private static Dictionary<string, NetworkHub> hubMap = new();
        private static Dictionary<string, NetworkCorridor> corridorMap = new();
        private static Dictionary<string, List<string>> adjacency = new();

        public static bool IsLoaded => data != null;

        public static void Load(TextAsset asset)
        {
            if (asset == null) return;
            Load(asset.text);
        }

        public static void Load(string json)
        {
            if (string.IsNullOrEmpty(json)) return;
            data = JsonUtility.FromJson<NetworkData>(json);

            hubMap.Clear();
            foreach (var h in data.hubs)
                hubMap[h.code] = h;

            corridorMap.Clear();
            adjacency.Clear();
            foreach (var c in data.corridors)
            {
                string id = $"{c.from}-{c.to}";
                string idRev = $"{c.to}-{c.from}";
                corridorMap[id] = c;
                corridorMap[idRev] = c;

                if (!adjacency.ContainsKey(c.from))
                    adjacency[c.from] = new List<string>();
                adjacency[c.from].Add(c.to);

                if (!adjacency.ContainsKey(c.to))
                    adjacency[c.to] = new List<string>();
                adjacency[c.to].Add(c.from);
            }
        }

        public static NetworkHub GetHub(string code)
        {
            return hubMap.TryGetValue(code, out var h) ? h : null;
        }

        public static NetworkCorridor GetCorridor(string fromCode, string toCode)
        {
            string id = $"{fromCode}-{toCode}";
            return corridorMap.TryGetValue(id, out var c) ? c : null;
        }

        /// <summary>A corridor by id "FROM-TO" (either direction).</summary>
        public static NetworkCorridor GetCorridor(string corridorId)
        {
            return corridorId != null && corridorMap.TryGetValue(corridorId, out var c) ? c : null;
        }

        public static NetworkHub[] AllHubs() => data?.hubs ?? Array.Empty<NetworkHub>();
        public static NetworkCorridor[] AllCorridors() => data?.corridors ?? Array.Empty<NetworkCorridor>();

        public static NetworkTrip GetTrip(string id)
        {
            if (data?.trips == null) return null;
            foreach (var t in data.trips)
                if (t.id == id) return t;
            return null;
        }

        public static List<string> Neighbors(string hubCode)
        {
            return adjacency.TryGetValue(hubCode, out var n) ? n : new List<string>();
        }
    }
}
