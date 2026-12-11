// NetworkSaveData — trip progress persistence.
// Stored in Android SharedPreferences / iOS NSUserDefaults (via PlayerPrefs).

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
        public int currentLeg;              // index of the next leg to drive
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
    public class SaveDataList
    {
        public List<NetworkSaveData> saves = new();
    }

    public static class NetworkPersistence
    {
        private const string SaveKey = "brs-network-saves";

        public static void Save(NetworkSaveData data)
        {
            if (data == null) return;
            var all = LoadAll();
            // Replace existing save for the same trip, or add new
            int idx = all.saves.FindIndex(s => s.tripId == data.tripId);
            if (idx >= 0)
                all.saves[idx] = data;
            else
                all.saves.Add(data);

            PlayerPrefs.SetString(SaveKey, JsonUtility.ToJson(all));
            PlayerPrefs.Save();
        }

        public static SaveDataList LoadAll()
        {
            string json = PlayerPrefs.GetString(SaveKey, "");
            if (string.IsNullOrEmpty(json))
                return new SaveDataList();
            try
            {
                return JsonUtility.FromJson<SaveDataList>(json);
            }
            catch
            {
                return new SaveDataList();
            }
        }

        public static NetworkSaveData LoadTrip(string tripId)
        {
            var all = LoadAll();
            return all.saves.Find(s => s.tripId == tripId);
        }

        public static void DeleteTrip(string tripId)
        {
            var all = LoadAll();
            all.saves.RemoveAll(s => s.tripId == tripId);
            PlayerPrefs.SetString(SaveKey, JsonUtility.ToJson(all));
            PlayerPrefs.Save();
        }

        public static void DeleteAll()
        {
            PlayerPrefs.DeleteKey(SaveKey);
            PlayerPrefs.Save();
        }
    }
}
