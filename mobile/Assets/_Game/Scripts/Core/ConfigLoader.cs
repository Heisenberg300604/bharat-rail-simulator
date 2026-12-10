// ConfigLoader — load train configs, consists, and locomotive data from JSON.
// Equivalent of web/src/game/config/gameConfig.js data loading.

using System;
using System.Collections.Generic;
using BharatRailSim.Simulation;
using UnityEngine;

namespace BharatRailSim.Core
{
    [Serializable]
    public class LocomotiveJson
    {
        public string id;
        public string label;
        public float length;
        public bool standIn;
        public TrainConfig config; // web trainConfigFor(id): TRAIN with this loco's figures
    }

    [Serializable]
    public class ConsistJson
    {
        public string id;
        public string type;    // "lhb", "icf", "boxn", etc.
        public int count;
        public float massT;    // per vehicle, loaded
        public bool passenger;
        public string brakeVan;
    }

    [Serializable]
    public class CoachTypeJson
    {
        public string id;
        public float length;
        public float gap;
    }

    [Serializable]
    public class GameConfigJson
    {
        public TrainConfig train;
        public LocomotiveJson[] locomotives;
        public ConsistJson[] consists;
        public CoachTypeJson[] coachTypes;
    }

    public static class ConfigLoader
    {
        private static Dictionary<string, LocomotiveJson> locos = new();
        private static Dictionary<string, ConsistJson> consists = new();
        private static Dictionary<string, CoachTypeJson> coachTypes = new();

        public static void Load(TextAsset configAsset)
        {
            if (configAsset == null) return;
            var cfg = JsonUtility.FromJson<GameConfigJson>(configAsset.text);
            trainDefaults = cfg.train;

            locos.Clear();
            if (cfg.locomotives != null)
                foreach (var l in cfg.locomotives)
                    locos[l.id] = l;

            consists.Clear();
            if (cfg.consists != null)
                foreach (var c in cfg.consists)
                    consists[c.id] = c;

            coachTypes.Clear();
            if (cfg.coachTypes != null)
                foreach (var ct in cfg.coachTypes)
                    coachTypes[ct.id] = ct;
        }

        private static TrainConfig trainDefaults;

        /// <summary>A fresh copy (callers may change it).</summary>
        private static TrainConfig Copy(TrainConfig c) => JsonUtility.FromJson<TrainConfig>(JsonUtility.ToJson(c));

        /// <summary>Like web trainConfigFor(loco, consist): the loco's full config plus the consist's vehicle mass.
        /// Every number comes from shared/config/game-config.json (exported from the web game).</summary>
        public static TrainConfig TrainConfigFor(string locoId, string consistId = "red")
        {
            TrainConfig cfg;
            if (locos.TryGetValue(locoId ?? "", out var loco) && loco.config != null) cfg = Copy(loco.config);
            else if (trainDefaults != null) cfg = Copy(trainDefaults);
            else
            {
                Debug.LogError("[ConfigLoader] game-config.json not loaded");
                cfg = new TrainConfig();
            }

            if (consistId != null && consists.TryGetValue(consistId, out var consist) && cfg.coach != null)
                cfg.coach.massT = consist.massT;
            return cfg;
        }

        /// <summary>Number of vehicles in a consist (8 if unknown).</summary>
        public static int CoachCountFor(string consistId)
        {
            return consistId != null && consists.TryGetValue(consistId, out var c) ? c.count : 8;
        }

        /// <summary>Load from a JSON string (e.g. Resources TextAsset.text).</summary>
        public static void LoadFromJson(string json)
        {
            if (string.IsNullOrEmpty(json)) return;
            Load(new TextAsset(json));
        }

        public static LocomotiveJson GetLocomotive(string id)
        {
            return locos.TryGetValue(id, out var l) ? l : null;
        }

        public static ConsistJson GetConsist(string id)
        {
            return consists.TryGetValue(id, out var c) ? c : null;
        }

        public static float LocoLength(string locoId)
        {
            return locos.TryGetValue(locoId, out var l) ? l.length : 21.5f;
        }
    }
}
