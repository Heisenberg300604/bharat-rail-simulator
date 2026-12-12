// NetworkSaveData — the Bharat Network trip in progress and the legs driven, kept on the phone (PlayerPrefs =
// Android SharedPreferences / iOS NSUserDefaults). Same model as the web's localStorage "brs-network"
// (web/src/game/network/trip.js): ONE trip in progress (starting a new trip replaces it) and a count of how
// often each leg was driven to the end on a trip (the map lights those legs up).
//
//   PlayerPrefs "brs-network" = NetworkProgress { v, hasTrip, trip: NetworkSaveData, driven: [{id, count}], tripsFinished }
//
// The trip is saved every time it changes (start, a leg finished or ridden as a passenger), so "Save & quit" and
// quitting from the pause menu lose nothing; a leg left half-driven is driven again from its start.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.Network
{
    [Serializable]
    public class NetworkSaveData
    {
        public int version = 2;             // 2 = real Bharat Network (route ids); older saves cannot be resumed
        public string tripId;               // stop codes joined: "NDLS-MAS", "NDLS-BPL-MAS"
        public List<string> stops = new();  // hub codes [from, ...vias, to]; the trip is re-planned from these
        public List<string> routeIds = new(); // route id of every leg in direction of travel (checked on resume)
        public int currentLeg;              // index of the next leg to drive (web trip.index)
        public List<int> legsCompleted = new(); // leg indices finished (driven or skipped), in order
        public List<float> scores = new();      // parallel to legsCompleted; -1 = skipped
        public List<float> elapsed = new();     // parallel; seconds driven
        public List<float> energy = new();      // parallel; kWh
        public List<bool> skipped = new();      // parallel
        public bool highlightsOnly;         // ride the plain legs as a passenger
        public float clockMin;              // trip clock, minutes since midnight of day 1 (web trip.clockMin)
        public string gameClock;            // "Day 2 · 03:40" for display
        public string locoId;
        public string rakeId;
        public string difficulty;
        public string timestamp;
    }

    [Serializable]
    public class DrivenCount
    {
        public string id;   // route id in the direction driven ("net-ndls-agc")
        public int count;
    }

    /// <summary>Everything kept under "brs-network" (JsonUtility cannot store null or dictionaries, hence hasTrip and a list).</summary>
    [Serializable]
    public class NetworkProgress
    {
        public int v = 1;
        public bool hasTrip;
        public NetworkSaveData trip = new();
        public List<DrivenCount> driven = new();
        public int tripsFinished;
    }

    public static class NetworkPersistence
    {
        private const string Key = "brs-network";

        /// <summary>Self-tests: keep everything in memory and never read or write PlayerPrefs.</summary>
        public static bool Volatile;

        private static NetworkProgress data;

        public static NetworkProgress Data => data ??= Load();

        private static NetworkProgress Load()
        {
            if (Volatile) return new NetworkProgress();
            string json = PlayerPrefs.GetString(Key, "");
            if (string.IsNullOrEmpty(json)) return new NetworkProgress();
            try
            {
                var p = JsonUtility.FromJson<NetworkProgress>(json);
                if (p == null || p.v != 1) return new NetworkProgress();
                p.trip ??= new NetworkSaveData();
                p.driven ??= new List<DrivenCount>();
                return p;
            }
            catch
            {
                return new NetworkProgress(); // corrupt: start fresh (web does the same)
            }
        }

        private static void Write()
        {
            if (Volatile) return;
            PlayerPrefs.SetString(Key, JsonUtility.ToJson(Data));
            PlayerPrefs.Save();
        }

        /// <summary>The trip in progress, or null.</summary>
        public static NetworkSaveData CurrentTrip => Data.hasTrip && Data.trip != null && Data.trip.stops.Count >= 2 ? Data.trip : null;

        public static void SaveTrip(NetworkSaveData trip)
        {
            if (trip == null) return;
            Data.trip = trip;
            Data.hasTrip = true;
            Write();
        }

        /// <summary>Forget the trip in progress (abandoned or finished).</summary>
        public static void ClearTrip()
        {
            Data.hasTrip = false;
            Data.trip = new NetworkSaveData();
            Write();
        }

        public static void TripFinished()
        {
            Data.tripsFinished++;
            ClearTrip();
        }

        /// <summary>A trip leg was driven to the end (web trips.completeLeg: driven[id] += 1).</summary>
        public static void RecordDriven(string routeId)
        {
            if (string.IsNullOrEmpty(routeId)) return;
            var e = Data.driven.Find(d => d.id == routeId);
            if (e == null) Data.driven.Add(new DrivenCount { id = routeId, count = 1 });
            else e.count++;
            Write();
        }

        public static int DrivenCountOf(string routeId)
        {
            var e = Data.driven.Find(d => d.id == routeId);
            return e != null ? e.count : 0;
        }

        /// <summary>Has this leg been driven in either direction (web trips.drivenEither)?</summary>
        public static bool DrivenEither(string fromHub, string toHub)
        {
            string a = $"net-{fromHub}-{toHub}".ToLowerInvariant();
            string b = $"net-{toHub}-{fromHub}".ToLowerInvariant();
            return DrivenCountOf(a) + DrivenCountOf(b) > 0;
        }

        /// <summary>How many network legs (either direction counted once) have been driven at least once.</summary>
        public static int DrivenLegCount()
        {
            int n = 0;
            foreach (var leg in IndiaNetwork.AllLegs())
                if (DrivenEither(leg.from, leg.to)) n++;
            return n;
        }

        /// <summary>Drop the cached copy (tests, or after Volatile changes).</summary>
        public static void Reload() => data = null;
    }
}
