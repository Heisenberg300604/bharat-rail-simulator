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
        public string model;         // GLB file name in Resources/Models/Locomotive ("" = procedural body)
        public string livery;        // web LOCOMOTIVES[id].livery ("" = the WAP-7 colours)
        public float couplerReach;   // how far the model's couplers/buffers reach past each end of `length`
        public bool ownRunningGear;  // the model has its own bogies and wheels (procedural ones hidden)
        public string trainset;      // the only consist it runs with (Vande Bharat); "" = any
        public bool isNew;           // NEW tag in the pickers
        public float bogieSpacing;   // real bogie centres; 0 = scaled from the WAP-7's by length
        public float treadDrop;      // the model's wheel flanges reach this far below the rail top
        public LocoLampsJson lamps;  // head empty = not given
        public TrainConfig config; // web trainConfigFor(id): TRAIN with this loco's figures
    }

    /// <summary>Web LOCOMOTIVES[id].lamps: the lamp housings on the model, [x forward, y above the rail, z right], metres.</summary>
    [Serializable]
    public class LocoLampsJson
    {
        public float[] head;
        public LampAtJson[] markers; // white, running; empty = the model has none
        public LampAtJson[] tails;   // red, on a parked loco or a rear driving car
    }

    [Serializable]
    public class LampAtJson { public float[] at; }

    [Serializable]
    public class ConsistJson
    {
        public string id;
        public string label;   // web CONSISTS[id].label, for the pickers ("Red-grey LHB (standard)")
        public string type;    // "lhb", "icf", "boxn", etc.
        public string livery;  // web CONSISTS[id].livery
        public int count;
        public float massT;    // per vehicle, loaded
        public bool passenger;
        public string brakeVan;
        public string loco;    // trainset: the loco it belongs to ("" = any)
        public string rearCab; // trainset: the second driving car at the rear ("" = none)
        public bool noDoorView;// no Door camera
        public bool isNew;
        public string paint;   // web LIVERIES[livery].paint: body colour ("" for wagons), for the rake picker
        public string paint2;  // web LIVERIES[livery].paint2: band colour
    }

    [Serializable]
    public class CoachTypeJson
    {
        public string id;
        public float length;
        public float gap;
        public float bogieSpacing;
        public float wheelRadius;
        public float[] axleOffsets;  // per bogie, metres from the bogie pivot
        public float couplerReach;
        public string model;         // GLB in Resources/Models/Stock ("" = procedural body)
    }

    /// <summary>Web FORMATION (gameConfig.js): default dimensions of a loco and a coach.</summary>
    [Serializable]
    public class VehicleDimJson
    {
        public float length;
        public float width;
        public float bogieSpacing;
        public float wheelRadius;
        public float[] axleOffsets;
    }

    [Serializable]
    public class FormationJson
    {
        public VehicleDimJson locomotive;
        public VehicleDimJson coach;
        public int coachCount;
        public float couplingGap;
    }

    [Serializable]
    public class ColourSwapJson
    {
        public string from;
        public string to;
    }

    /// <summary>Web COACH_MODELS entry: a GLB coach body for one variant key (e.g. "lhb-humsafar").</summary>
    [Serializable]
    public class CoachModelJson
    {
        public string id;
        public string file;          // GLB in Resources/Models/Stock
        public float treadDrop;      // wheel flanges reach this far below the rail top
        public float lodM;           // drawn within this distance of the camera; procedural body beyond
        public int vanOuter;         // luggage/generator vans: which end is the closed wall (+1 = the guard's end), 0 = a coach
        public bool vanBody;         // the van is a whole model of its own (the app adds the lettering)
        public string interiorFile;  // the saloon GLB for the Coach camera (Vande Bharat)
        public string livery;        // repaint with this livery's colours / artwork ("" = own colours)
        public string[] recolour;    // the model's own colours that take the livery
        public ColourSwapJson[] swap;
    }

    /// <summary>One row of the web DIFFICULTY table (gameConfig.js), as exported to game-config.json.</summary>
    [Serializable]
    public class DifficultyJson
    {
        public string id;
        public string label;
        public string blurb;         // one line for the picker (web DIFFICULTY[id].blurb)
        public float stopZoneHalf;   // 0 = the route's own stop zone (web: null)
        public string spad;          // "warn" | "penalty" | "end"
        public bool kavach;          // Kavach when the setting is "auto"
        public bool vcd;
        public bool adhesion;
        public bool stoppingHud;
        public bool hints;
    }

    /// <summary>Web RAKE_LIMITS row: how many coaches/wagons the player may choose.</summary>
    [Serializable]
    public class RakeLimitJson
    {
        public string id; // "lhb", "icf", "freight"
        public int min, max;
    }

    [Serializable]
    public class GameConfigJson
    {
        public TrainConfig train;
        public LocomotiveJson[] locomotives;
        public ConsistJson[] consists;
        public CoachTypeJson[] coachTypes;
        public DifficultyJson[] difficulty;
        public FormationJson formation;
        public float coachModelLodM;
        public CoachModelJson[] coachModels;
        public RakeLimitJson[] rakeLimits;
        public CoachDoorDef[] coachDoors;
    }

    public static class ConfigLoader
    {
        private static Dictionary<string, LocomotiveJson> locos = new();
        private static Dictionary<string, ConsistJson> consists = new();
        private static Dictionary<string, CoachTypeJson> coachTypes = new();
        private static Dictionary<string, DifficultyRules> difficulties = new();
        private static Dictionary<string, CoachModelJson> coachModels = new();
        private static List<DifficultyJson> difficultyRows = new();
        private static readonly Dictionary<string, RakeLimitJson> rakeLimits = new();
        private static readonly Dictionary<string, CoachDoorDef> coachDoors = new();

        /// <summary>Web FORMATION (null before Load or with an old export).</summary>
        public static FormationJson Formation { get; private set; }
        /// <summary>Web COACH_MODEL_LOD_M (150 m).</summary>
        public static float CoachModelLodM { get; private set; } = 150f;

        public static LocomotiveJson LocoFor(string id) =>
            id != null && locos.TryGetValue(id, out var l) ? l : locos.TryGetValue("wap7", out var w) ? w : null;
        /// <summary>COACH_TYPES[type] || COACH_TYPES.lhb (web fallback).</summary>
        public static CoachTypeJson CoachTypeFor(string type) =>
            type != null && coachTypes.TryGetValue(type, out var ct) ? ct : coachTypes.TryGetValue("lhb", out var l) ? l : null;
        /// <summary>COACH_MODELS[variantKey], or null when the variant is procedural only.</summary>
        public static CoachModelJson CoachModelFor(string variantKey) =>
            variantKey != null && coachModels.TryGetValue(variantKey, out var m) ? m : null;
        public static IEnumerable<LocomotiveJson> Locomotives => locos.Values;
        public static IEnumerable<ConsistJson> Consists => consists.Values;
        public static IEnumerable<CoachTypeJson> CoachTypes => coachTypes.Values;
        /// <summary>The web DIFFICULTY rows in their order (id, label, blurb) for the pickers.</summary>
        public static IReadOnlyList<DifficultyJson> Difficulties => difficultyRows;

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

            Formation = cfg.formation;
            if (cfg.coachModelLodM > 0f) CoachModelLodM = cfg.coachModelLodM;
            coachModels.Clear();
            if (cfg.coachModels != null)
                foreach (var m in cfg.coachModels)
                    coachModels[m.id] = m;

            rakeLimits.Clear();
            if (cfg.rakeLimits != null) foreach (var l in cfg.rakeLimits) rakeLimits[l.id] = l;
            coachDoors.Clear();
            if (cfg.coachDoors != null) foreach (var d in cfg.coachDoors) coachDoors[d.id] = d;

            difficulties.Clear();
            difficultyRows.Clear();
            if (cfg.difficulty != null) difficultyRows.AddRange(cfg.difficulty);
            if (cfg.difficulty != null)
                foreach (var d in cfg.difficulty)
                    difficulties[d.id] = new DifficultyRules
                    {
                        id = d.id, stopZoneHalf = d.stopZoneHalf, spad = string.IsNullOrEmpty(d.spad) ? "penalty" : d.spad,
                        kavach = d.kavach, vcd = d.vcd, adhesion = d.adhesion, stoppingHud = d.stoppingHud, hints = d.hints
                    };
        }

        /// <summary>Web difficultyFor(id): the preset, or "pilot" for an unknown id. If game-config.json has no
        /// difficulty table (an old export), the web's pilot flags are used.</summary>
        public static DifficultyRules DifficultyFor(string id)
        {
            if (id != null && difficulties.TryGetValue(id, out var d)) return d;
            if (difficulties.TryGetValue("pilot", out var pilot)) return pilot;
            Debug.LogWarning("[ConfigLoader] game-config.json has no difficulty table; using Loco Pilot rules");
            return new DifficultyRules();
        }

        // Web FORMATION fallbacks (gameConfig.js): loco 20.56 m, LHB coach 23.54 m, coupling gap 0.5 m.
        private const double DefaultLocoLength = 20.56;
        private const double DefaultCoachLength = 23.54;
        private const double DefaultGap = 0.5;

        private static double W(float f) => RunGeometry.Widen(f);
        private static double LocoLengthExact(string locoId) =>
            locoId != null && locos.TryGetValue(locoId, out var l) && l.length > 0f ? W(l.length) : DefaultLocoLength;
        private static double CoachLengthExact(string type) =>
            type != null && coachTypes.TryGetValue(type, out var ct) ? W(ct.length)
            : coachTypes.TryGetValue("lhb", out var lhb) ? W(lhb.length) : DefaultCoachLength;
        // web `ct.gap ?? 0.5` (every exported coach type has a gap)
        private static double GapExact(string type) =>
            type != null && coachTypes.TryGetValue(type, out var ct) ? W(ct.gap)
            : coachTypes.TryGetValue("lhb", out var lhb) ? W(lhb.gap) : DefaultGap;

        /// <summary>Web consistFor(id): unknown or retired ids fall back to the red LHB rake.</summary>
        public static ConsistJson ConsistFor(string consistId)
        {
            if (consistId != null && consists.TryGetValue(consistId, out var c)) return c;
            return consists.TryGetValue("red", out var red) ? red : null;
        }

        // ── train length and trainsets (web gameConfig.js rakeKind … pairTrain) ──

        /// <summary>Web COACH_DOORS[id]: "lhb", "icf", "vb", "vbCab"; null = no boarding doors.</summary>
        public static CoachDoorDef CoachDoors(string id) => id != null && coachDoors.TryGetValue(id, out var d) ? d : null;

        /// <summary>Web rakeKind: "passenger", "freight", or null (a trainset: fixed length).</summary>
        public static string RakeKind(string consistId)
        {
            var c = ConsistFor(consistId);
            if (c == null || !string.IsNullOrEmpty(c.rearCab)) return null;
            return c.passenger ? "passenger" : "freight";
        }

        /// <summary>Web rakeLimits: false = its length is fixed.</summary>
        public static bool RakeLimits(string consistId, out int min, out int max)
        {
            min = max = 0;
            string kind = RakeKind(consistId);
            if (kind == null) return false;
            string key = kind == "freight" ? "freight" : ConsistFor(consistId).type;
            if (!rakeLimits.TryGetValue(key ?? "", out var l) && !rakeLimits.TryGetValue("lhb", out l)) return false;
            min = l.min;
            max = l.max;
            return true;
        }

        /// <summary>Web rakeCount: coaches/wagons for this consist and these choices (0 = its own number).</summary>
        public static int RakeCount(string consistId, int coachCount, int wagonCount)
        {
            var c = ConsistFor(consistId);
            int own = c != null ? c.count : 8;
            if (!RakeLimits(consistId, out int min, out int max)) return own;
            int want = RakeKind(consistId) == "freight" ? wagonCount : coachCount;
            return want <= 0 ? own : Math.Min(max, Math.Max(min, want));
        }

        public static int RakeCount(string consistId, GameSettings s) => RakeCount(consistId, s != null ? s.coachCount : 0, s != null ? s.wagonCount : 0);

        /// <summary>Web updateSettings from the stepper: remember the length (0 = the consist's own again); passenger and
        /// goods trains are remembered apart.</summary>
        public static void SetRakeCount(GameSettings s, int n)
        {
            if (!RakeLimits(s.coachLivery, out int min, out int max)) return;
            int v = n <= 0 ? 0 : Math.Min(max, Math.Max(min, n));
            if (RakeKind(s.coachLivery) == "freight") s.wagonCount = v;
            else s.coachCount = v;
        }

        /// <summary>Web pairTrain: a trainset runs only with its own cars, and its cars only behind it.</summary>
        public static void PairTrain(ref string loco, ref string consist, bool locoChanged)
        {
            var l = GetLocomotive(loco ?? "");
            var c = GetConsist(consist ?? "");
            bool trainset = l != null && !string.IsNullOrEmpty(l.trainset);
            bool bound = c != null && !string.IsNullOrEmpty(c.loco);
            if (locoChanged)
            {
                if (trainset) consist = l.trainset;
                else if (bound) consist = "red";
            }
            else if (bound) loco = c.loco;
            else if (trainset) loco = "wap7";
        }

        /// <summary>Web formationFor(consist, loco).totalLength: loco + coaches with their coupling gaps (+ brake van, + rear
        /// driving car). count &lt;= 0 = the consist's own number.</summary>
        public static double FormationLength(string locoId, string consistId, int count = 0)
        {
            var c = ConsistFor(consistId);
            string type = c != null ? c.type : "lhb";
            if (count <= 0) count = c != null ? c.count : 8;
            double coach = CoachLengthExact(type), gap = GapExact(type);
            double back = LocoLengthExact(locoId);
            for (int i = 0; i < count; i++)
            {
                back += gap;
                back += coach;
            }
            if (c != null && !string.IsNullOrEmpty(c.brakeVan) && coachTypes.TryGetValue(c.brakeVan, out var van))
                back += gap + W(van.length);
            if (c != null && !string.IsNullOrEmpty(c.rearCab))
                back += Train.RakeLayout.FirstCoachGap(c.rearCab, type) + LocoLengthExact(c.rearCab);
            return back;
        }

        /// <summary>Web lengthOfAiTrain(def).</summary>
        public static double AiTrainLength(string type, string loco, int coaches)
        {
            string t = type != null && coachTypes.ContainsKey(type) ? type : "lhb";
            double gap = GapExact(t);
            double van = type == "boxn" && coachTypes.TryGetValue("bvzi", out var bv) ? gap + W(bv.length) : 0;
            return LocoLengthExact(string.IsNullOrEmpty(loco) ? "wap7" : loco) + coaches * (CoachLengthExact(t) + gap) + van;
        }

        /// <summary>
        /// Everything RunSetup.Create needs for a run on route r with these settings: what web resetJourney reads
        /// from the active route, gameConfig.js and game.settings. The web draws both seeds from Math.random.
        /// richWorld (web richWorldOn(), i.e. not Classic scenery) adds the extra lines' trains and loop reception;
        /// rand = the web's Math.random for "is this run received on a loop".
        /// </summary>
        public static RunSetupInput RunInputFor(RouteJson r, GameSettings settings, int signalSeed, int incidentSeed,
            Func<double, bool> siteOk = null, bool richWorld = false, Func<double> rand = null)
        {
            if (r == null) throw new ArgumentNullException(nameof(r));
            settings ??= new GameSettings();
            var consist = ConsistFor(settings.coachLivery);

            var segs = r.segments ?? Array.Empty<SegmentJson>();
            var segLen = new double[segs.Length];
            var segCurv = new double[segs.Length];
            for (int i = 0; i < segs.Length; i++)
            {
                segLen[i] = segs[i].length;
                segCurv[i] = segs[i].type == "arc" ? (segs[i].turn == "left" ? -1.0 : 1.0) / segs[i].radius : 0.0;
            }
            var prof = r.profile ?? Array.Empty<ProfilePointJson>();
            var ps = new double[prof.Length];
            var pz = new double[prof.Length];
            for (int i = 0; i < prof.Length; i++) { ps[i] = prof[i].s; pz[i] = prof[i].z; }

            var aiSrc = r.aiTrains ?? Array.Empty<AiTrainJson>();
            var ai = new AiTrainDef[aiSrc.Length];
            var aiLen = new double[aiSrc.Length];
            for (int i = 0; i < aiSrc.Length; i++)
            {
                var a = aiSrc[i];
                AiHalt[] halts = null;
                if (a.halts != null)
                {
                    halts = new AiHalt[a.halts.Length];
                    for (int k = 0; k < halts.Length; k++)
                        halts[k] = new AiHalt { front = W(a.halts[k].front), dwell = a.halts[k].dwell > 0f ? W(a.halts[k].dwell) : 30.0 };
                }
                ai[i] = new AiTrainDef
                {
                    id = a.id, type = a.type, livery = a.livery, loco = a.loco, coaches = a.coaches,
                    startFront = W(a.startFront), stopFront = W(a.stopFront), departAt = W(a.departAt), maxKmh = W(a.maxKmh),
                    halts = halts
                };
                aiLen[i] = AiTrainLength(a.type, a.loco, a.coaches);
            }

            // web tunnelAt(s, 15) || bridgeAt(s, 15)
            var from = new List<double>();
            var to = new List<double>();
            if (r.tunnels != null) foreach (var t in r.tunnels) { from.Add(W(t.from)); to.Add(W(t.to)); }
            if (r.bridges != null) foreach (var b in r.bridges) { from.Add(W(b.from)); to.Add(W(b.to)); }

            float[] crossings = null;
            if (r.levelCrossings != null)
            {
                crossings = new float[r.levelCrossings.Length];
                for (int i = 0; i < crossings.Length; i++) crossings[i] = r.levelCrossings[i].s;
            }

            int coachCount = RakeCount(settings.coachLivery, settings);
            AiTrainDef[] extra = null;
            double[] extraLen = null;
            SRange[] extraSpans = null;
            if (richWorld && r.@double && r.extraLines != null && r.extraTraffic != null)
            {
                extraSpans = new SRange[r.extraLines.Length];
                for (int i = 0; i < extraSpans.Length; i++) extraSpans[i] = new SRange(W(r.extraLines[i].from), W(r.extraLines[i].to));
                extra = new AiTrainDef[r.extraTraffic.Length];
                extraLen = new double[extra.Length];
                for (int i = 0; i < extra.Length; i++)
                {
                    var t = r.extraTraffic[i];
                    extra[i] = new AiTrainDef
                    {
                        id = t.id, type = t.type, livery = t.livery, loco = t.loco, coaches = t.coaches,
                        startFront = W(t.startFront), stopFront = W(t.stopFront), departAt = W(t.departAt), maxKmh = W(t.maxKmh),
                        line = t.line, dir = t.dir == 1 ? 1 : -1, lat = W(t.lat), appear = t.appear, vanish = t.vanish,
                    };
                    extraLen[i] = AiTrainLength(t.type, t.loco, t.coaches);
                }
            }

            return new RunSetupInput
            {
                extraTraffic = extra, extraLengths = extraLen, extraLines = extraSpans,
                reception = richWorld ? World.TrackLayout.ReceptionInputFor(r, rand) : null,
                platforms = World.TrackLayout.PlatformsOf(r),
                segmentLength = segLen, segmentCurvature = segCurv, profileS = ps, profileZ = pz,
                signals = RouteLoader.ToSignalDefs(r),
                stations = RouteLoader.ToStationDefs(r),
                journey = RouteLoader.ToJourneyConfig(r),
                bufferStop = r.journey != null ? r.journey.bufferStop : r.length - 40f,
                doubleLine = r.@double,
                speedLimits = RouteLoader.ToSpeedLimits(r),
                aiTrains = ai, aiLengths = aiLen,
                blockedFrom = from.ToArray(), blockedTo = to.ToArray(),
                levelCrossings = crossings,
                trainCfg = TrainConfigExactFor(settings.locomotive, settings.coachLivery),
                coachCount = coachCount,
                passenger = consist == null || consist.passenger,
                formationLength = FormationLength(settings.locomotive, settings.coachLivery, coachCount),
                difficulty = DifficultyFor(settings.difficulty),
                kavach = settings.kavach, incidents = settings.incidents,
                timeOfDay = settings.timeOfDay, weather = settings.weather,
                signalSeed = signalSeed, incidentSeed = incidentSeed, holdChance = 0.35,
                siteOk = siteOk,
            };
        }

        private static TrainConfig trainDefaults;

        /// <summary>A fresh copy (callers may change it).</summary>
        private static TrainConfig Copy(TrainConfig c) => JsonUtility.FromJson<TrainConfig>(JsonUtility.ToJson(c));

        /// <summary>
        /// Web trainConfigFor(loco, consist) with the web's own numbers (double): the loco's full config plus the
        /// consist's vehicle mass. Every number comes from shared/config/game-config.json (exported from the web
        /// game). This is what the game drives with (RunInputFor) and what RecordedRunTests checks.
        /// </summary>
        public static TrainConfig TrainConfigExactFor(string locoId, string consistId = "red")
        {
            TrainConfig cfg;
            if (locos.TryGetValue(locoId ?? "", out var loco) && loco.config != null) cfg = Copy(loco.config);
            else if (trainDefaults != null) cfg = Copy(trainDefaults);
            else
            {
                Debug.LogError("[ConfigLoader] game-config.json not loaded");
                cfg = new TrainConfig();
            }

            // web: `if (consistId) cfg.coach.massT = consistFor(consistId).massT` (unknown ids = the red rake)
            var consist = string.IsNullOrEmpty(consistId) ? null : ConsistFor(consistId);
            if (consist != null && cfg.coach != null)
                cfg.coach.massT = W(consist.massT);
            return cfg;
        }

        /// <summary>The web config for this loco + consist (web trainConfigFor), exact.</summary>
        public static TrainConfig TrainConfigFor(string locoId, string consistId = "red")
            => TrainConfigExactFor(locoId, consistId);

        /// <summary>Number of vehicles in a consist (8 if unknown).</summary>
        public static int CoachCountFor(string consistId)
        {
            var c = ConsistFor(consistId);
            return c != null ? c.count : 8;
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
            return locoId != null && locos.TryGetValue(locoId, out var l) ? l.length : (float)DefaultLocoLength; // web FORMATION.locomotive.length
        }
    }
}
