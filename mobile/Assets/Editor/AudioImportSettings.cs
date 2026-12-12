// AudioImportSettings — import settings for the web game's sounds (Assets/_Game/Audio/Resources/Audio/**).
//
// The clips are WAV sources written by scripts/convert-audio.mjs, which also writes Audio/clips.json: one row per
// clip with its length and the import policy it chose (it is the only step that knows each clip's length and role):
//   format pcm        player horns (lossless, sample-accurate loopStart/loopEnd from horns.json)
//   format vorbis     everything else (Unity's libvorbis, quality from clips.json)
//   load decompress   short clips (<= 3 s) and the rail/loco loops that play all the time: PCM in RAM, no per-voice
//                     decoding on the phone's CPU, ready for AudioSource.PlayScheduled at once
//   load compressed   long ambience beds and long one-shots: Vorbis in RAM, decoded while playing (one voice each)
//   preload           false for clips the web fetches only on demand (ON_DEMAND groups, rail alternates, fallbacks):
//                     the runtime calls clip.LoadAudioData() when the web's trigger fires
//   loadInBackground  long compressed clips (>= 8 s)
// Every clip is already mono where the web's file is mono (convert-audio keeps the channel count; only the stereo
// fallback horn-india is stereo, as the web plays it), so Force To Mono stays off: turning it on would also turn
// on Unity's peak normalisation and change the web's loudness-matched levels.
// Default and Android get the same settings (iOS uses the default).
//
// Menu Bharat Rail > Audio > Reimport Audio re-applies clips.json; ... > Report Audio Sizes logs the size every clip
// adds to the build for the active build target (batch: -executeMethod BharatRailSim.Editor.AudioImportSettings.ReportSizes).

#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEngine;

namespace BharatRailSim.Editor
{
    public class AudioImportSettings : AssetPostprocessor
    {
        public const string Root = "Assets/_Game/Audio/Resources/Audio/";
        private const string ClipsJson = Root + "clips.json";
        private const int Version = 1; // bump when the rules below change: every clip re-imports

        [Serializable]
        private class ClipRow
        {
            public string resource;
            public string role;
            public string group;
            public float seconds;
            public int channels;
            public bool looped;
            public string format;
            public string load;
            public float quality;
            public bool preload;
            public bool loadInBackground;
        }

        [Serializable] private class ClipFile { public ClipRow[] clips; }

        private static Dictionary<string, ClipRow> rows;
        private static DateTime rowsTime;

        private static Dictionary<string, ClipRow> Rows()
        {
            string path = Path.Combine(Directory.GetCurrentDirectory(), ClipsJson);
            if (!File.Exists(path)) return null;
            var t = File.GetLastWriteTimeUtc(path);
            if (rows != null && t == rowsTime) return rows;
            var file = JsonUtility.FromJson<ClipFile>(File.ReadAllText(path));
            rows = new Dictionary<string, ClipRow>();
            if (file?.clips != null)
                foreach (var r in file.clips) rows[r.resource] = r;
            rowsTime = t;
            return rows;
        }

        public override uint GetVersion() => Version;

        /// <summary>"Assets/_Game/Audio/Resources/Audio/rail/joint-ext-1.wav" -> "Audio/rail/joint-ext-1".</summary>
        public static string ResourceOf(string assetPath)
        {
            if (!assetPath.StartsWith(Root, StringComparison.Ordinal)) return null;
            string rel = assetPath.Substring(Root.Length - "Audio/".Length);
            int dot = rel.LastIndexOf('.');
            return dot > 0 ? rel.Substring(0, dot) : rel;
        }

        private void OnPreprocessAudio()
        {
            string res = ResourceOf(assetPath);
            if (res == null) return;
            var importer = (AudioImporter)assetImporter;
            ClipRow row = null;
            Rows()?.TryGetValue(res, out row);
            if (row == null)
            {
                // not in clips.json (run scripts/convert-audio.mjs): a safe default by folder
                row = new ClipRow { format = "vorbis", load = res.StartsWith("Audio/rail/") ? "decompress" : "compressed", quality = 0.6f, preload = true };
                Debug.LogWarning($"[AudioImportSettings] {res} is not in clips.json; using defaults");
            }

            importer.forceToMono = false;
            importer.loadInBackground = row.loadInBackground;
            importer.ambisonic = false;

            var s = importer.defaultSampleSettings;
            s.loadType = row.load == "compressed" ? AudioClipLoadType.CompressedInMemory : AudioClipLoadType.DecompressOnLoad;
            s.compressionFormat = row.format == "pcm" ? AudioCompressionFormat.PCM : AudioCompressionFormat.Vorbis;
            s.quality = Mathf.Clamp01(row.quality > 0f ? row.quality : 0.6f);
            s.sampleRateSetting = AudioSampleRateSetting.PreserveSampleRate;
            s.preloadAudioData = row.preload;
            importer.defaultSampleSettings = s;
            importer.SetOverrideSampleSettings("Android", s);
        }

        [MenuItem("Bharat Rail/Audio/Reimport Audio")]
        public static void ReimportAll()
        {
            rows = null;
            foreach (string guid in AssetDatabase.FindAssets("t:AudioClip", new[] { Root.TrimEnd('/') }))
                AssetDatabase.ImportAsset(AssetDatabase.GUIDToAssetPath(guid), ImportAssetOptions.ForceUpdate);
            AssetDatabase.Refresh();
        }

        /// <summary>Logs each clip's imported (build) size for the active build target, and the total.</summary>
        [MenuItem("Bharat Rail/Audio/Report Audio Sizes")]
        public static void ReportSizes()
        {
            var compSize = typeof(AudioImporter).GetProperty("compSize", BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);
            var origSize = typeof(AudioImporter).GetProperty("origSize", BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);
            long total = 0, orig = 0;
            var lines = new List<string>();
            foreach (string guid in AssetDatabase.FindAssets("t:AudioClip", new[] { Root.TrimEnd('/') }))
            {
                string path = AssetDatabase.GUIDToAssetPath(guid);
                var imp = AssetImporter.GetAtPath(path) as AudioImporter;
                if (imp == null) continue;
                var s = imp.GetOverrideSampleSettings("Android");
                long c = compSize != null ? Convert.ToInt64(compSize.GetValue(imp)) : -1;
                long o = origSize != null ? Convert.ToInt64(origSize.GetValue(imp)) : -1;
                total += Math.Max(0, c);
                orig += Math.Max(0, o);
                lines.Add($"{ResourceOf(path),-40} {s.compressionFormat,-7} {s.loadType,-18} q{s.quality:0.00} preload={s.preloadAudioData} {c / 1024.0,8:0.0} KB");
            }
            lines.Sort(StringComparer.Ordinal);
            Debug.Log("[AudioImportSettings] imported audio (" + EditorUserBuildSettings.activeBuildTarget + "):\n" + string.Join("\n", lines) +
                      $"\nTOTAL {lines.Count} clips: {total / 1048576.0:0.00} MB imported (sources {orig / 1048576.0:0.00} MB)");
        }
    }
}
#endif
