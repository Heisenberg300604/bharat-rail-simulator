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
        public string horn;
        public float length;
        public PhysicsJson physics;
    }

    [Serializable]
    public class PhysicsJson
    {
        public float massT;
        public int axles;
        public float maxSpeedKmh;
        public float sectionalSpeedKmh;
        public float startingTe;
        public float continuousTe;
        public float continuousSpeed;
        public float maxRegenBrake;
        public float regenFadeSpeed;
        public float powerKw;
    }

    [Serializable]
    public class ConsistJson
    {
        public string id;
        public string type;    // "lhb", "icf", "boxn", etc.
        public int count;
        public float massT;    // per coach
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

        public static TrainConfig TrainConfigFor(string locoId, string consistId = "red")
        {
            var cfg = new TrainConfig();

            if (locos.TryGetValue(locoId, out var loco) && loco.physics != null)
            {
                var p = loco.physics;
                cfg.massT = p.massT;
                cfg.axles = p.axles;
                cfg.maxSpeedKmh = p.maxSpeedKmh;
                cfg.sectionalSpeedKmh = p.sectionalSpeedKmh;
                cfg.startingTe = p.startingTe;
                cfg.continuousTe = p.continuousTe;
                cfg.continuousSpeed = p.continuousSpeed;
                cfg.maxRegenBrake = p.maxRegenBrake;
                cfg.regenFadeSpeed = p.regenFadeSpeed;
                cfg.powerKw = p.powerKw;
            }

            if (consists.TryGetValue(consistId, out var consist))
            {
                cfg.coachCount = consist.count;
                cfg.coachMassT = consist.massT;
            }

            return cfg;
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
