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
        public string tripId;
        public int currentLeg;
        public List<int> legsCompleted = new();
        public List<float> scores = new();
        public string gameClock;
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
