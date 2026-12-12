// AudioBank — which recordings exist and loading them, without blocking a frame (web audioEngine.js
// loadSamples / loadRail / loadHorns / loadOnDemand / loadAiPass and audioManifest.js AUDIO_FILES).
//
// Clips live in Resources/Audio/{rail|horns|ambience|misc}/<web base name> (converted from web
// public/assets/audio by the sound-import script); the rail and horn index JSONs are TextAssets beside
// them. Only what a run needs at the origin is loaded at once; ON_DEMAND groups (rain, night, day, wind,
// road, kids, aiPass) load when their trigger fires (AudioEngine.RequestOnDemand), as on the web.
// Loads are Resources.LoadAsync + LoadAudioData: a missing file just leaves its slot empty and the
// engine keeps the synth fallback, so the game is never silent.

using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Audio;

namespace BharatRailSim.Audio.Runtime
{
    /// <summary>A loaded rolling bed (one speed band).</summary>
    public sealed class Bed
    {
        public string name;
        public float speed;
        public AudioClip clip;
        public LoopVoice voice;
    }

    /// <summary>A loaded pass-by recording (web rail.passby).</summary>
    public sealed class Passby
    {
        public string name;
        public AudioClip clip;
        public bool containsHorn;
    }

    /// <summary>A horns.json entry (AudioManifest.Horns) with its loaded clip.</summary>
    public sealed class LoadedHorn
    {
        public string id, file, fallbackFile, label, kind;
        public float loopStart, loopEnd, releaseS, gain = 1f;
        public bool bakedDoppler;
        public int order;
        public AudioClip clip;
        public HornPcm pcm;        // decoded for the loop-point player (player horns)
        public bool loading, failed;
        public bool Distant => kind == "distant";
    }

    /// <summary>Everything the rail plan filled (web this.rail).</summary>
    public sealed class RailClips
    {
        public readonly List<Bed> rollExt = new List<Bed>(), rollInt = new List<Bed>();
        public readonly List<AudioClip> jointExt = new List<AudioClip>(), jointInt = new List<AudioClip>(), turnout = new List<AudioClip>();
        public readonly List<Passby> passby = new List<Passby>();
        public AudioClip squeal, brakeSqueal, locoIdle, locoBlower, locoCompressor, hornOnboard;
    }

    public sealed class AudioBank
    {
        public const string Root = "Audio/";

        /// <summary>The exported manifest (web audioManifest.js + rail plan + horns.json); null if not imported.</summary>
        public readonly AudioManifest manifest;
        private static readonly string[] NoKeys = new string[0];

        /// <summary>web AUDIO_FILES keys (manifest "fixed" files), resource path under Resources.</summary>
        public string ResourceFor(string key) => manifest?.FileFor(key)?.resource;
        public string[] GroupKeys(string group) => manifest != null && manifest.OnDemand.TryGetValue(group, out var k) ? k : NoKeys;
        public bool IsLooped(string key) => manifest != null && manifest.IsLooped(key);
        public IEnumerable<string> LoopedKeys => manifest != null ? (IEnumerable<string>)manifest.Looped : NoKeys;

        public readonly Dictionary<string, AudioClip> clips = new Dictionary<string, AudioClip>();
        public readonly RailClips rail = new RailClips();
        public readonly List<LoadedHorn> horns = new List<LoadedHorn>();
        public readonly HashSet<string> demandRequested = new HashSet<string>();
        public bool railLoaded, fixedLoaded, hornIndexLoaded;
        public int loadsInFlight, loadsDone, loadsFailed;
        /// <summary>Called on the main thread when a key or group arrives (the engine makes loop voices).</summary>
        public Action<string> Arrived;

        private readonly MonoBehaviour host;
        private List<RailPlanItem> plan = new List<RailPlanItem>();

        public AudioBank(MonoBehaviour host)
        {
            this.host = host;
            manifest = AudioManifest.Load();
        }

        // ───────────────────────── loading primitives

        /// <summary>Load one clip (resource path "Audio/…") asynchronously; `done(null)` when missing.</summary>
        public IEnumerator LoadClip(string path, Action<AudioClip> done)
        {
            loadsInFlight++;
            var req = Resources.LoadAsync<AudioClip>(path);
            yield return req;
            var clip = req.asset as AudioClip;
            if (clip != null && clip.loadState != AudioDataLoadState.Loaded)
            {
                if (clip.loadState == AudioDataLoadState.Unloaded) clip.LoadAudioData();
                float until = Time.realtimeSinceStartup + 10f;
                while (clip.loadState == AudioDataLoadState.Loading && Time.realtimeSinceStartup < until) yield return null;
                if (clip.loadState != AudioDataLoadState.Loaded) clip = null;
            }
            loadsInFlight--;
            if (clip == null)
            {
                loadsFailed++;
                Debug.LogWarning($"[Audio] \"{path}\" unavailable (synth fallback where the web has one)");
            }
            else loadsDone++;
            done(clip);
        }

        private IEnumerator LoadKey(string key)
        {
            var path = ResourceFor(key);
            if (clips.ContainsKey(key) || path == null) yield break;
            AudioClip got = null;
            yield return LoadClip(path, c => got = c);
            if (got != null) clips[key] = got;
        }

        // ───────────────────────── the first wave (web loadSamples)

        /// <summary>The rail recordings and the player horn first, then the fixed files every run needs.</summary>
        public IEnumerator LoadStart(Func<string> wantedHorn)
        {
            if (manifest != null) plan = manifest.RailPlan ?? plan;
            LoadHornIndex();
            int pending = 0;
            foreach (var p in plan)
            {
                if (!string.IsNullOrEmpty(p.group)) continue;
                pending++;
                host.StartCoroutine(Counted(LoadRailItem(p), () => pending--));
            }
            var hornId = wantedHorn();
            var he = FindHorn(hornId);
            if (he != null) { pending++; host.StartCoroutine(Counted(LoadHorn(he), () => pending--)); }
            while (pending > 0) yield return null;
            SortBands(rail.rollExt);
            SortBands(rail.rollInt);
            railLoaded = true;
            Debug.Log($"[Audio] rail: {rail.rollExt.Count} exterior beds, {rail.rollInt.Count} interior beds, " +
                      $"{rail.jointExt.Count}+{rail.jointInt.Count} joint impacts, {rail.turnout.Count} turnout, " +
                      $"squeal {(rail.squeal != null ? "yes" : "no")}, brake squeal {(rail.brakeSqueal != null ? "yes" : "no")}, " +
                      $"loco idle/blower/compressor {(rail.locoIdle != null ? 1 : 0)}/{(rail.locoBlower != null ? 1 : 0)}/{(rail.locoCompressor != null ? 1 : 0)}; " +
                      $"{horns.Count} horns listed");
            Arrived?.Invoke("rail");
            // no player horn in the library (or it failed): the original recording
            if (!AnyPlayerHornLoaded()) yield return LoadKey("horn");

            pending = 0;
            var files = manifest != null ? manifest.Files : (IReadOnlyList<AudioFileRow>)new AudioFileRow[0];
            foreach (var f in files)
            {
                var key = f.key;
                if (f.role != "fixed" || key == "horn" || !string.IsNullOrEmpty(f.group)) continue;
                pending++;
                host.StartCoroutine(Counted(LoadKey(key), () => pending--));
            }
            while (pending > 0) yield return null;
            fixedLoaded = true;
            Arrived?.Invoke("fixed");
        }

        private static IEnumerator Counted(IEnumerator inner, Action done)
        {
            yield return inner;
            done();
        }

        /// <summary>web loadOnDemand(group): once per group, after the first wave.</summary>
        public void RequestGroup(string group)
        {
            if (GroupKeys(group).Length == 0 || !demandRequested.Add(group)) return;
            host.StartCoroutine(LoadGroup(group));
        }

        private IEnumerator LoadGroup(string group)
        {
            while (!railLoaded) yield return null; // the rail recordings and the horn still go first
            if (group == "aiPass") yield return LoadAiPass();
            else
            {
                int pending = 0;
                foreach (var key in GroupKeys(group))
                {
                    pending++;
                    host.StartCoroutine(Counted(LoadKey(key), () => pending--));
                }
                while (pending > 0) yield return null;
            }
            Arrived?.Invoke(group);
        }

        /// <summary>web loadAiPass: the rail pass-bys, the distant horns, and the fallback pass-by only if none loaded.</summary>
        private IEnumerator LoadAiPass()
        {
            int pending = 0;
            foreach (var p in plan)
            {
                if (p.group != "aiPass") continue;
                pending++;
                host.StartCoroutine(Counted(LoadRailItem(p), () => pending--));
            }
            foreach (var h in horns)
            {
                if (!h.Distant) continue;
                pending++;
                host.StartCoroutine(Counted(LoadHorn(h), () => pending--));
            }
            while (pending > 0) yield return null;
            rail.passby.Sort((a, b) => string.CompareOrdinal(a.name, b.name));
            if (rail.passby.Count == 0) yield return LoadKey("passby");
        }

        // ───────────────────────── rail

        private IEnumerator LoadRailItem(RailPlanItem p)
        {
            // a single slot tries its alternates if the chosen file fails (web loadRailSound)
            for (int i = -1; i < (p.alternates?.Count ?? 0); i++)
            {
                var item = i < 0 ? p : p.alternates[i];
                AudioClip got = null;
                yield return LoadClip(item.Resource, c => got = c);
                if (got == null) continue;
                Store(item, got);
                yield break;
            }
        }

        /// <summary>web storeRailSound.</summary>
        private void Store(RailPlanItem it, AudioClip clip)
        {
            var r = rail;
            switch (it.slot)
            {
                case "rollExt": r.rollExt.Add(new Bed { name = it.name, speed = (float)it.BedSpeed, clip = clip }); break;
                case "rollInt": r.rollInt.Add(new Bed { name = it.name, speed = (float)it.BedSpeed, clip = clip }); break;
                case "jointExt": r.jointExt.Add(clip); break;
                case "jointInt": r.jointInt.Add(clip); break;
                case "turnout": r.turnout.Add(clip); break;
                case "brakeSqueal": r.brakeSqueal = clip; break;
                case "squeal": r.squeal = clip; break;
                case "passby": r.passby.Add(new Passby { name = it.name, clip = clip, containsHorn = it.entry != null && it.entry.containsHorn }); break;
                case "hornOnboard": r.hornOnboard = clip; break;
                case "locoIdle": r.locoIdle = clip; break;
                case "locoBlower": r.locoBlower = clip; break;
                case "locoCompressor": r.locoCompressor = clip; break;
            }
        }

        /// <summary>One bed per speed band; the alphabetically first wins a tie (web sortBands).</summary>
        private static void SortBands(List<Bed> list)
        {
            list.Sort((a, b) => a.speed != b.speed ? a.speed.CompareTo(b.speed) : string.CompareOrdinal(a.name, b.name));
            for (int i = list.Count - 1; i > 0; i--) if (list[i].speed == list[i - 1].speed) list.RemoveAt(i);
        }

        // ───────────────────────── horns

        private void LoadHornIndex()
        {
            hornIndexLoaded = true;
            if (manifest?.Horns == null) return;
            for (int i = 0; i < manifest.Horns.Count; i++)
            {
                var h = manifest.Horns[i];
                horns.Add(new LoadedHorn
                {
                    id = h.id, file = h.file, fallbackFile = h.fallbackFile, label = h.label,
                    kind = string.IsNullOrEmpty(h.kind) ? "player" : h.kind,
                    loopStart = h.loopStart, loopEnd = h.loopEnd, releaseS = h.releaseS,
                    gain = h.gain > 0f ? h.gain : 1f, bakedDoppler = h.bakedDoppler, order = i,
                });
            }
        }

        public LoadedHorn FindHorn(string id)
        {
            foreach (var h in horns) if (h.id == id) return h;
            return null;
        }

        public bool AnyPlayerHornLoaded()
        {
            foreach (var h in horns) if (!h.Distant && h.clip != null) return true;
            return false;
        }

        private static string BaseName(string file)
        {
            if (string.IsNullOrEmpty(file)) return null;
            int slash = file.LastIndexOf('/');
            string f = slash >= 0 ? file.Substring(slash + 1) : file;
            int dot = f.LastIndexOf('.');
            return dot > 0 ? f.Substring(0, dot) : f;
        }

        /// <summary>web fetchHorn: `file`, else `fallbackFile`; player horns are decoded for the loop-point player.</summary>
        public IEnumerator LoadHorn(LoadedHorn e)
        {
            if (e == null || e.clip != null || e.loading || e.failed) yield break;
            e.loading = true;
            foreach (var f in new[] { e.file, e.fallbackFile })
            {
                var name = BaseName(f);
                if (name == null) continue;
                AudioClip got = null;
                yield return LoadClip("Audio/horns/" + name, c => got = c);
                if (got == null) continue;
                e.clip = got;
                if (!e.Distant)
                {
                    e.pcm = HornPcm.From(got, e.loopStart, e.loopEnd, e.releaseS);
                    if (e.pcm == null) Debug.LogWarning($"[Audio] horn \"{e.id}\": samples unreadable (import as Decompress On Load); looping the whole clip");
                }
                break;
            }
            e.loading = false;
            if (e.clip == null) e.failed = true;
        }
    }
}
