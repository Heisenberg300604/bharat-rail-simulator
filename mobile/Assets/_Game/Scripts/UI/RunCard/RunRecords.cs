// RunRecords — personal records and the driving log (port of web/src/game/state/records.js), kept in PlayerPrefs
// "brs-records" on the phone; nothing ever leaves it.
//
//   runs   one entry per "<route>|<loco>|<consist>|<difficulty>": runs, best score, best time, best stop (cm), last
//   log    started, completed, failed, SPADs, emergencies, km, kWh, regen kWh
//
// JsonUtility has no dictionaries, so the entries are a list with their key; -1 = not set (web: undefined).

using System;
using System.Collections.Generic;
using BharatRailSim.Simulation;
using UnityEngine;

namespace BharatRailSim.UI
{
    [Serializable]
    public class RunRecordEntry
    {
        public string key;
        public int runs;
        public int bestScore = -1;
        public float bestTime = -1f;
        public int bestStopCm = -1;
        public int lastScore = -1;
        public string lastDate = "";

        public RunRecordEntry Copy() => (RunRecordEntry)MemberwiseClone();
    }

    [Serializable]
    public class RunRecordLog
    {
        public int started, completed, failed, spads, emergencies;
        public float km, kWh, regenKWh;
    }

    /// <summary>What a finished run changed (web recordRun's return + entry).</summary>
    public class RunRecordOutcome
    {
        public RunRecordEntry previous; // null on the first run with this train
        public RunRecordEntry entry;    // after this run (null if the run failed and there was none)
        public bool firstRun, newBestScore, newBestTime, newBestStop;
    }

    public static class RunRecords
    {
        private const string Key = "brs-records";

        [Serializable]
        private class Data
        {
            public int v = 1;
            public List<RunRecordEntry> runs = new List<RunRecordEntry>();
            public RunRecordLog log = new RunRecordLog();
        }

        private static Data data;

        private static Data D
        {
            get
            {
                if (data != null) return data;
                data = new Data();
                try
                {
                    var json = PlayerPrefs.GetString(Key, "");
                    if (!string.IsNullOrEmpty(json))
                    {
                        var saved = JsonUtility.FromJson<Data>(json);
                        if (saved != null && saved.v == 1)
                        {
                            data.runs = saved.runs ?? new List<RunRecordEntry>();
                            data.log = saved.log ?? new RunRecordLog();
                        }
                    }
                }
                catch { /* corrupt: start fresh */ }
                return data;
            }
        }

        private static void Save()
        {
            try
            {
                PlayerPrefs.SetString(Key, JsonUtility.ToJson(D));
                PlayerPrefs.Save();
            }
            catch { /* records just won't persist */ }
        }

        public static string KeyFor(string route, string loco, string consist, string difficulty) =>
            $"{route}|{loco}|{consist}|{difficulty}";

        public static RunRecordEntry Entry(string key)
        {
            foreach (var e in D.runs) if (e.key == key) return e;
            return null;
        }

        /// <summary>Best score on a route across every loco / consist / difficulty, or -1.</summary>
        public static int BestForRoute(string route)
        {
            int best = -1;
            foreach (var e in D.runs)
                if (e.key != null && e.key.StartsWith(route + "|", StringComparison.Ordinal) && e.bestScore >= 0) best = Mathf.Max(best, e.bestScore);
            return best;
        }

        public static RunRecordLog Log => D.log;

        public static void NoteStarted()
        {
            D.log.started++;
            Save();
        }

        /// <summary>Record a finished (or failed) run (web recordRun).</summary>
        public static RunRecordOutcome RecordRun(string key, JourneyResult result, bool failed, RunStats stats, DateTime date)
        {
            var existing = Entry(key);
            var prev = existing?.Copy();
            var log = D.log;
            if (stats != null)
            {
                log.spads += stats.spads;
                log.emergencies += stats.emergencies;
                log.km += stats.distanceM / 1000f;
                log.kWh += stats.energyKWh;
                log.regenKWh += stats.regenKWh;
            }
            var outc = new RunRecordOutcome { previous = prev, firstRun = prev == null, entry = existing };
            if (failed || result == null)
            {
                log.failed++;
                Save();
                return outc;
            }
            log.completed++;
            var e = existing ?? new RunRecordEntry { key = key };
            e.runs++;
            int stopCm = Mathf.RoundToInt((float)Math.Abs(result.stopOffset) * 100f);
            if (e.bestScore < 0 || result.score > e.bestScore)
            {
                outc.newBestScore = e.bestScore >= 0;
                e.bestScore = result.score;
            }
            if (e.bestTime < 0f || result.elapsed < e.bestTime)
            {
                outc.newBestTime = e.bestTime >= 0f;
                e.bestTime = (float)result.elapsed;
            }
            if (e.bestStopCm < 0 || stopCm < e.bestStopCm)
            {
                outc.newBestStop = e.bestStopCm >= 0;
                e.bestStopCm = stopCm;
            }
            e.lastScore = result.score;
            e.lastDate = date.ToString("yyyy-MM-dd");
            if (existing == null) D.runs.Add(e);
            outc.entry = e;
            Save();
            return outc;
        }
    }
}
