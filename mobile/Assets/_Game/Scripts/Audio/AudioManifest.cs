// AudioManifest — the web game's sound files, mix levels and load groups, as exported data (never typed here).
// Port of web/src/game/audio/audioManifest.js (MIX, ON_DEMAND, LOOPED, AUDIO_FILES, HORN) + the rail plan
// (railSounds.js planRailSounds) + horns.json + a few audioEngine.js constants (LOOKAHEAD, MAX_VOICES, RAIL_TOP,
// MIX_SEA, PERSPECTIVE). Golden-tested by AudioGoldenTests.
//
// ─── API note for the runtime audio engine ─────────────────────────────────────────────────────────────────────
//  var m = AudioManifest.Load();                 // Resources: Audio/audio, Audio/rail/sounds, Audio/horns/horns, Audio/clips
//  Clips (Resources.Load<AudioClip>(path)), named as on the web, folder = web folder ("misc" for the root files):
//    Audio/rail/<name>      rolling beds, joints, turnouts, squeals, loco loops, pass-bys, onboard horn
//    Audio/horns/<name>     horn-kerala, horn-rajasthan (player, PCM, loop points), horn-passing-kerala (distant)
//    Audio/ambience/<name>  birds, insects, rain, traffic, honks, bell, whistle, station beds, clicks, buzzer, wind, kids
//    Audio/misc/<name>      horn-india (fallback), brake-release, station-new-delhi, announcement-india, train-passby-india
//  m.FileFor("birds").resource  -> "Audio/ambience/day-birds"   (web AUDIO_FILES key -> clip; also .looped, .group)
//  m.RailPlan                   -> List<RailPlanItem> (web planRailSounds on rail/sounds.json): .slot ("rollExt",
//                                  "rollInt", "jointExt", "jointInt", "turnout", "brakeSqueal", "squeal", "passby",
//                                  "hornOnboard", "locoIdle", "locoBlower", "locoCompressor"), .BedSpeed (km/h, beds),
//                                  .group ("aiPass" = load with that group), .entry.containsHorn, .Resource, .alternates
//  m.Horns / m.Horn(id)         -> HornLibraryEntry (horns.json rows): kind "player" (loopStart/loopEnd s, releaseS, gain) | "distant"
//                                  (bakedDoppler, gain); .resource; m.Clip(resource).loopStartSample/loopEndSample
//  m.Mix.joint, m.Mix.horn …    -> web MIX (typed); m.Level("joint") by name. Names: master rolling joint frog heel lc
//                                  squeal brakeSqueal horn hornSynth brakeRelease brakeHiss announcement passby aiRoll
//                                  hum blower inverter compressor wind station birds insects rain rainRoof traffic honk
//                                  lcBell thunder whistle click buzzer kids
//  m.OnDemand["rain"]           -> AUDIO_FILES keys of a group (rain night day wind road kids aiPass); m.GroupOf(key)
//  m.Engine.lookahead/maxVoices/railTop/mixSea/speedOfSound, m.Engine.Perspective("cab") (train/trainLp/loco/…)
//  m.HornSynth                  -> synth fallback (loopStart, loopEnd, synthFrequencies)
//  m.Clip(resource)             -> clips.json row: seconds, samples, looped, seamlessBaked, preload, load …
//  LOOPS ARE ALREADY SEAMLESS: scripts/convert-audio.mjs baked the web's makeSeamless (same fades) into every
//  looped clip (Clip(r).seamlessBaked): set AudioSource.loop = true, never crossfade them again. Player horns are not
//  baked: loop between loopStartSample and loopEndSample (horns.json), release = play on from loopEnd.
//  Clips with preload == false (ON_DEMAND groups, rail alternates, fallbacks) load when the web's trigger fires:
//  call clip.LoadAudioData() then (web audioEngine.requestOnDemand).
//  Joints: JointScheduler (RailAcoustics.cs) + RailAcoustics.JointGain; inverter: RailAcoustics.InverterTone;
//  speed bands: RailAcoustics.BandWeights; listener: RailAcoustics.NearestLineS; announcements: Announcements.cs.
// ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

using System;
using System.Collections.Generic;
using System.Reflection;
using UnityEngine;

namespace BharatRailSim.Audio
{
    /// <summary>Web MIX (audioManifest.js): every level by name (filled from the exported "mix" object).</summary>
    [Serializable]
    public class AudioMix
    {
        public float master, rolling, joint, frog, heel, lc, squeal, brakeSqueal, horn, hornSynth, brakeRelease, brakeHiss,
            announcement, passby, aiRoll, hum, blower, inverter, compressor, wind, station, birds, insects, rain, rainRoof,
            traffic, honk, lcBell, thunder, whistle, click, buzzer, kids;
    }

    [Serializable] public class AudioLevel { public string key; public float value; }
    [Serializable] public class AudioGroup { public string group; public string[] keys; }
    [Serializable] public class HornSynthSpec { public float loopStart, loopEnd; public float[] synthFrequencies; }

    /// <summary>Web RAIL_RULES row as exported (the C# rules themselves are in RailSounds.Rules).</summary>
    [Serializable]
    public class RailRuleRow { public string slot; public bool multi, bed; public string group; public float seamlessFade; }

    /// <summary>One sound file the web can load (export-shared.mjs "files").</summary>
    [Serializable]
    public class AudioFileRow
    {
        public string key;        // AUDIO_FILES key / rail recording name / horn id
        public string web;        // path under web/public/assets/audio/
        public string role;       // fixed | rail | railAlternate | hornPlayer | hornDistant
        public string slot;       // rail slot ("" otherwise)
        public string group;      // ON_DEMAND group ("" = at Start)
        public bool looped;
        public float seamlessFade; // web makeSeamless fade, baked into the clip (0 = not baked)
        public bool lossless;
        public float loopStart, loopEnd; // player horns (s)
        public string folder, name, resource;
    }

    /// <summary>audioEngine.js PERSPECTIVE row: bus levels and low-pass cutoffs per listening position.</summary>
    [Serializable]
    public class PerspectiveRow { public string id; public float train, trainLp, loco, locoLp, amb, ambLp, wind, roof; }

    [Serializable]
    public class AudioEngineConstants
    {
        public float lookahead;   // s: schedule joint impacts this far ahead
        public int maxVoices;
        public float railTop;     // m above the formation
        public float mixSea;
        public float speedOfSound;
        public PerspectiveRow[] perspective;

        /// <summary>"cab" | "interiorAc" | "interiorOpen" | "exterior".</summary>
        public PerspectiveRow Perspective(string id)
        {
            if (perspective != null)
                foreach (var p in perspective)
                    if (p.id == id) return p;
            return null;
        }
    }

    /// <summary>A clips.json row (scripts/convert-audio.mjs): the converted clip and its import policy.</summary>
    [Serializable]
    public class AudioClipRow
    {
        public string resource, key, role, slot, group;
        public double seconds;
        public int samples, sampleRate, channels;
        public bool looped, seamlessBaked;
        public int loopStartSample, loopEndSample;
        public string format, load;
        public float quality;
        public bool preload, loadInBackground;
    }

    /// <summary>A horns.json row.</summary>
    [Serializable]
    public class HornLibraryEntry
    {
        public string id, file, fallbackFile, label, kind, tone, source, licence;
        public float loopStart, loopEnd, releaseS, gain;
        public bool bakedDoppler;
        /// <summary>"Audio/horns/horn-kerala".</summary>
        public string resource => "Audio/horns/" + System.IO.Path.GetFileNameWithoutExtension(file);
        public bool IsPlayer => kind != "distant";
    }

    [Serializable] internal class HornIndexJson { public HornLibraryEntry[] horns; }
    [Serializable] internal class ClipsJson { public AudioClipRow[] clips; }

    [Serializable]
    internal class AudioManifestJson
    {
        public AudioMix mix;
        public string[] mixKeys;
        public AudioLevel[] mixLevels;
        public AudioGroup[] onDemand;
        public string[] looped;
        public HornSynthSpec hornSynth;
        public string railAudioExt;
        public RailRuleRow[] railRules;
        public AudioEngineConstants engine;
        public AudioFileRow[] files;
    }

    public sealed class AudioManifest
    {
        public const string ManifestResource = "Audio/audio";
        public const string RailIndexResource = "Audio/rail/sounds";
        public const string HornIndexResource = "Audio/horns/horns";
        public const string ClipsResource = "Audio/clips";

        public AudioMix Mix { get; private set; }
        public IReadOnlyDictionary<string, float> Levels => levels;
        public IReadOnlyDictionary<string, string[]> OnDemand => onDemand;
        public IReadOnlyCollection<string> Looped => looped;
        public HornSynthSpec HornSynth { get; private set; }
        public AudioEngineConstants Engine { get; private set; }
        public RailRuleRow[] RailRules { get; private set; }
        public IReadOnlyList<AudioFileRow> Files { get; private set; }
        public List<RailPlanItem> RailPlan { get; private set; }
        public RailIndexEntry[] RailIndex { get; private set; }
        public IReadOnlyList<HornLibraryEntry> Horns { get; private set; }
        public IReadOnlyDictionary<string, AudioClipRow> Clips => clips;

        private readonly Dictionary<string, float> levels = new Dictionary<string, float>();
        private readonly Dictionary<string, string[]> onDemand = new Dictionary<string, string[]>();
        private readonly Dictionary<string, string> groupOf = new Dictionary<string, string>();
        private readonly HashSet<string> looped = new HashSet<string>();
        private readonly Dictionary<string, AudioFileRow> fixedFiles = new Dictionary<string, AudioFileRow>();
        private readonly Dictionary<string, AudioClipRow> clips = new Dictionary<string, AudioClipRow>();

        private static AudioManifest cached;

        /// <summary>The manifest from Resources (cached). Null when the audio has not been imported.</summary>
        public static AudioManifest Load()
        {
            if (cached != null) return cached;
            var audio = Resources.Load<TextAsset>(ManifestResource);
            if (audio == null)
            {
                Debug.LogWarning("[AudioManifest] Resources/Audio/audio.json missing: run scripts/sync-shared.sh");
                return null;
            }
            var rail = Resources.Load<TextAsset>(RailIndexResource);
            var horns = Resources.Load<TextAsset>(HornIndexResource);
            var clipsAsset = Resources.Load<TextAsset>(ClipsResource);
            cached = FromJson(audio.text, rail != null ? rail.text : null, horns != null ? horns.text : null, clipsAsset != null ? clipsAsset.text : null);
            return cached;
        }

        /// <summary>Build from the four JSON texts (tests read them from disk).</summary>
        public static AudioManifest FromJson(string audioJson, string railIndexJson, string hornsJson, string clipsJson)
        {
            var j = JsonUtility.FromJson<AudioManifestJson>(audioJson);
            var m = new AudioManifest
            {
                Mix = j.mix ?? new AudioMix(),
                HornSynth = j.hornSynth,
                Engine = j.engine,
                RailRules = j.railRules ?? Array.Empty<RailRuleRow>(),
                Files = j.files ?? Array.Empty<AudioFileRow>(),
            };
            if (j.mixLevels != null)
                foreach (var l in j.mixLevels) m.levels[l.key] = l.value;
            if (j.onDemand != null)
                foreach (var g in j.onDemand)
                {
                    m.onDemand[g.group] = g.keys ?? Array.Empty<string>();
                    foreach (var k in m.onDemand[g.group]) m.groupOf[k] = g.group;
                }
            if (j.looped != null)
                foreach (var k in j.looped) m.looped.Add(k);
            foreach (var f in m.Files)
                if (f.role == "fixed") m.fixedFiles[f.key] = f;
            m.RailIndex = RailSounds.ParseIndex(railIndexJson);
            m.RailPlan = RailSounds.Plan(m.RailIndex);
            m.Horns = string.IsNullOrEmpty(hornsJson) ? Array.Empty<HornLibraryEntry>() : JsonUtility.FromJson<HornIndexJson>(hornsJson).horns ?? Array.Empty<HornLibraryEntry>();
            if (!string.IsNullOrEmpty(clipsJson))
            {
                var c = JsonUtility.FromJson<ClipsJson>(clipsJson);
                if (c?.clips != null)
                    foreach (var row in c.clips) m.clips[row.resource] = row;
            }
            return m;
        }

        /// <summary>A MIX level by name (web MIX[name]); NaN if the web has no such level.</summary>
        public float Level(string name) => name != null && levels.TryGetValue(name, out float v) ? v : float.NaN;

        /// <summary>The ON_DEMAND group of an AUDIO_FILES key, or "" (loaded at Start).</summary>
        public string GroupOf(string key) => key != null && groupOf.TryGetValue(key, out var g) ? g : "";

        public bool IsLooped(string key) => key != null && looped.Contains(key);

        /// <summary>The AUDIO_FILES entry for a web key ("birds", "honk3", "station" …), or null.</summary>
        public AudioFileRow FileFor(string key) => key != null && fixedFiles.TryGetValue(key, out var f) ? f : null;

        public HornLibraryEntry Horn(string id)
        {
            foreach (var h in Horns)
                if (h.id == id) return h;
            return null;
        }

        public AudioClipRow Clip(string resource) => resource != null && clips.TryGetValue(resource, out var c) ? c : null;

        /// <summary>The planned rail recordings of one slot, in plan order.</summary>
        public List<RailPlanItem> RailSlot(string slot) => RailPlan.FindAll(p => p.slot == slot);

        /// <summary>Names of the AudioMix fields (for the test that every web MIX key has a typed field).</summary>
        public static IEnumerable<string> TypedMixNames()
        {
            foreach (var f in typeof(AudioMix).GetFields(BindingFlags.Public | BindingFlags.Instance)) yield return f.Name;
        }

        public static float TypedMix(AudioMix mix, string name)
        {
            var f = typeof(AudioMix).GetField(name, BindingFlags.Public | BindingFlags.Instance);
            return f != null ? (float)f.GetValue(mix) : float.NaN;
        }
    }
}
