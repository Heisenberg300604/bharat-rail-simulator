// AudioEngine — the game's sound, a port of web/src/game/audio/audioEngine.js (the Web Audio graph).
//
//   1. ROLLING BEDS  per speed band (exterior / in-coach sets), crossfaded by speed, ±15 % pitch.
//   2. JOINTS        every axle of the train against every rail joint (RailAcoustics), scheduled on the
//                    DSP clock 140 ms ahead with AudioSource.PlayScheduled: sample-accurate "da-da-dak".
//                    Turnout heels/frogs clank, level crossings thump, LWR stretches go quiet.
//   3. PERSPECTIVE   cab / coach (AC sealed vs ICF open) / door / outside: per-bus balance and muffling;
//                    outside, impacts are panned and delayed by their real distance.
//   4. LOCO          transformer hum + the WAP-7 three-phase converter song (synthesized, LocoSynth),
//                    aux/blower, compressor (25 s in every 90 s), brake hiss and release, squeals, horn.
//   5. WORLD         birds by day, insects at night (both come and go: "occasional"), rain and roof rain,
//                    thunder, wind, road traffic/honks/LC bell, station ambience measured at the listener,
//                    the recorded station announcement, AI trains (Doppler roll, horn, pass-by, thump),
//                    guard's whistle, cab clicks and the shared buzzer (VCD / ACP / Kavach).
//
// Unity mapping: Bus = gain + low-pass applied per AudioSource (Runtime/AudioVoices.cs); loops sleep while
// silent and wake at a random offset (web fadeVoice); one-shots come from fixed pools (no GameObjects are
// made after Awake); the master limiter and the tunnel echo run on the AudioListener (MasterTap).
// The engine drives itself: it reads GameManager.Instance.State every frame (LateUpdate, after the camera
// has moved) and consumes RunLoop's events after each physics step (FixedUpdate, execution order after
// SimulationDriver). Nothing else has to call it; the public methods are for UI (clicks, horn picker,
// spoken announcements) and future systems (kids by the line, other ambience).
//
// Self-test flags (desktop builds): -audiolog (a line per second in the player log), -audiorec <file.wav>
// (records the mixed output), -audiohorn (presses the horn at fixed times during -autodrive).

using System.Collections.Generic;
using BharatRailSim.Audio;
using BharatRailSim.Audio.Runtime;
using BharatRailSim.Cameras;
using BharatRailSim.Simulation;
using BharatRailSim.World;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace BharatRailSim.Core
{
    [DefaultExecutionOrder(100)] // after SimulationDriver (0): FixedUpdate sees each step's events
    public partial class AudioEngine : MonoBehaviour
    {
        public static AudioEngine Instance { get; private set; }

        /// <summary>
        /// Hook for spoken platform announcements (web announcements.js speakAnnouncement, Web Speech API).
        /// Set it from a TTS integration: it gets the Hindi + English text and a volume 0…1 and returns true
        /// if it speaks. While it speaks it should call DuckAnnouncement(true), then (false) when done.
        /// Null (today): only the recorded station announcement plays.
        /// </summary>
        public static System.Func<AnnouncementText, float, bool> SpeakAnnouncement;

        /// <summary>
        /// Route positions of waving children by the line (web Crowds.jsx KID_SPOTS). Filled by whoever
        /// draws them (crowds are not ported yet); the engine loads the shouts 1.5 km ahead and plays them
        /// as the train passes, as the web SimulationDriver does.
        /// </summary>
        public readonly List<float> kidSpots = new List<float>();

        // ───────────────────────── constants (web audioEngine.js)
        // (the web's numbers; replaced by the exported AudioManifest.Engine values in BuildGraph)
        private float Lookahead = 0.14f;     // s: joint impacts are scheduled this far ahead
        private float RailTop = 0.66f;
        private float SpeedOfSound = 343f;
        private float MixSea = 0.5f;
        private const float SectionalMaxMps = 110f / 3.6f; // web MAX_SPEED_MPS = TRAIN.sectionalSpeedKmh / 3.6
        private const float StationFadeM = 400f;   // web STATION_FADE_M
        private const float AiLat = -5.3f;         // the down line, where AI trains run

        private struct Perspective
        {
            public float train, trainLp, loco, locoLp, amb, ambLp, wind, roof;
            public Perspective(float train, float trainLp, float loco, float locoLp, float amb, float ambLp, float wind, float roof)
            { this.train = train; this.trainLp = trainLp; this.loco = loco; this.locoLp = locoLp; this.amb = amb; this.ambLp = ambLp; this.wind = wind; this.roof = roof; }
        }

        // web PERSPECTIVE
        private Perspective PCab = new Perspective(0.62f, 4200, 1.0f, 9000, 0.5f, 3800, 0.45f, 0.8f);
        private Perspective PInteriorAc = new Perspective(0.85f, 1700, 0.1f, 900, 0.22f, 1500, 0.06f, 0.6f);
        private Perspective PInteriorOpen = new Perspective(1.05f, 5200, 0.16f, 1600, 0.85f, 9000, 0.75f, 0.45f);
        private Perspective PExterior = new Perspective(1.0f, 16000, 0.85f, 16000, 1.0f, 18000, 0.35f, 0f);

        private enum PKey { Cab, InteriorAc, InteriorOpen, Exterior }

        /// <summary>Where the ears are, in route coordinates (web L).</summary>
        private struct Listener { public float s, lat, h, pLat; // pLat: the player's own track (off the main in a loop), outside views only
            public bool ext; }

        // ───────────────────────── refs
        private GameManager gm;
        private GameState G;
        private DrivingScene scene;
        private SimulationDriver sim;
        private Route route;
        private RouteJson rd;
        private CameraRig rig;
        private Transform camT;
        private WeatherEffects weatherFx;
        private LevelCrossings crossings;
        private RunState run;
        private float nextFind;

        // ───────────────────────── graph
        private int sr;
        private Bus trainBus, locoBus, ambBus, roofBus, uiBus, masterBus;
        private readonly List<LoopVoice> loops = new List<LoopVoice>();
        private ShotPool jointPool, shotPool;
        private LocoSynth locoSynth;
        private VoiceSource locoSynthSrc;
        private HornPlayer hornPlayer;
        private VoiceSource hornSrc, announceSrc;
        private ClipLoopHorn clipHorn; // a horn imported compressed (no PCM): scheduled loop segments
        private MasterTap tap;
        private AudioBank bank;
        private AudioMix MIX = MixLevels.WebDefaults();
        private float[] hornSynthFreqs = { 311f, 370f, 466f };

        // synth clips and voices (web fallbacks)
        private AudioClip brownClip, thumpClip;
        private AudioClip[] synthJoints, synthFrog;
        private LoopVoice synthRoll, blowerSynth, compressorSynth, hiss, flangeSynth, brakeSqSynth, hornSynthVoice, sea;
        // recorded loops
        private LoopVoice flangeSample, brakeSqSample, locoIdle, locoBlower, locoCompressor, aiRoll;
        private readonly Dictionary<string, LoopVoice> amb = new Dictionary<string, LoopVoice>();
        private Bed[] bedsExt = new Bed[0], bedsInt = new Bed[0];
        private float[] bandW = new float[0];

        // ───────────────────────── per-frame state
        private bool paused = true, wasPaused = true;
        private double now, lastNow = -1;
        private float dt;
        private int frame;
        private PKey pKey = PKey.Exterior;
        private Listener L;
        private float sentListenerVolume = -1f;
        private bool sentPause;

        public bool Ready { get; private set; }

        // ───────────────────────── bootstrapping: one engine in the Driving scene, even without ProjectSetup

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void Boot()
        {
            SceneManager.sceneLoaded -= OnSceneLoaded;
            SceneManager.sceneLoaded += OnSceneLoaded;
            OnSceneLoaded(SceneManager.GetActiveScene(), LoadSceneMode.Single);
            ApplyTestEnvironment(); // -audioenv: after every Awake, before DrivingScene.Start reads the settings
        }

        private static void OnSceneLoaded(Scene s, LoadSceneMode mode)
        {
            if (Instance != null) return;
            if (FindAnyObjectByType<DrivingScene>() == null) return;
            if (FindAnyObjectByType<AudioEngine>() != null) return;
            new GameObject("AudioEngine").AddComponent<AudioEngine>();
        }

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(this);
                return;
            }
            Instance = this;
            sr = AudioSettings.outputSampleRate;
            BuildGraph();
            ParseArgs();
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
            if (weatherFx != null) weatherFx.Thunder -= OnThunder;
            AudioListener.pause = false;
            FinishDiagnostics();
        }

        private void BuildGraph()
        {
            var t = transform;
            trainBus = new Bus("train", 1f, true, 16000);
            locoBus = new Bus("loco", 1f, true, 16000);
            ambBus = new Bus("amb", 1f, true, 18000);
            roofBus = new Bus("roof", 0f, false);
            uiBus = new Bus("ui", 1f, false);
            masterBus = new Bus("master", 1f, false);
            bank = new AudioBank(this);
            bank.Arrived += OnArrived;
            MIX = MixLevels.Load(bank.manifest);
            hornSynthFreqs = MixLevels.HornSynthFrequencies(bank.manifest);
            var eng = bank.manifest != null ? bank.manifest.Engine : null;
            if (eng != null)
            {
                if (eng.lookahead > 0f) Lookahead = eng.lookahead;
                if (eng.railTop > 0f) RailTop = eng.railTop;
                if (eng.speedOfSound > 0f) SpeedOfSound = eng.speedOfSound;
                if (eng.mixSea > 0f) MixSea = eng.mixSea;
                PCab = FromRow(eng.Perspective("cab"), PCab);
                PInteriorAc = FromRow(eng.Perspective("interiorAc"), PInteriorAc);
                PInteriorOpen = FromRow(eng.Perspective("interiorOpen"), PInteriorOpen);
                PExterior = FromRow(eng.Perspective("exterior"), PExterior);
            }
            lineSampler = null;

            // synthesized sounds (web makeBrownNoise / makeWhiteNoise … rendered once)
            var brown = SynthClips.Brown(sr, 4f);
            var white = SynthClips.White(sr, 2f);
            brownClip = SynthClips.BrownClip(sr, brown);
            thumpClip = SynthClips.Thump(sr, brown, white);
            synthJoints = new AudioClip[4];
            for (int i = 0; i < 4; i++) synthJoints[i] = SynthClips.Impact(sr, i, false);
            synthFrog = new[] { SynthClips.Impact(sr, 0, true), SynthClips.Impact(sr, 1, true) };

            synthRoll = Loop("synthRoll", brownClip, trainBus, 140);
            synthRoll.ownLp = 250f;
            blowerSynth = Loop("blowerSynth", SynthClips.Blower(sr, brown), locoBus, 150);
            compressorSynth = Loop("compressorSynth", SynthClips.Compressor(sr, brown), locoBus, 150);
            hiss = Loop("hiss", SynthClips.Hiss(sr, white), locoBus, 120);
            flangeSynth = Loop("flangeSynth", SynthClips.Squeal(sr, new[] { 2850f, 4120f, 5600f }, "synth-flange"), trainBus, 130);
            brakeSqSynth = Loop("brakeSqSynth", SynthClips.Squeal(sr, new[] { 1930f, 3870f }, "synth-brake-squeal"), trainBus, 130);
            hornSynthVoice = Loop("hornSynth", SynthClips.Horn(sr, hornSynthFreqs), locoBus, 10);
            hornSynthVoice.fromStart = true;
            sea = Loop("sea", SynthClips.Sea(sr, brown), ambBus, 150);

            // loco machinery synth (hum + converter) and the player horn: generators on the audio thread
            var silence = SynthClips.Silence(sr);
            locoSynthSrc = new VoiceSource(t, "LocoSynth", locoBus, true, 20, deferFilter: true);
            locoSynth = locoSynthSrc.src.gameObject.AddComponent<LocoSynth>();
            locoSynthSrc.EnsureFilter();
            locoSynthSrc.src.clip = silence;
            locoSynthSrc.src.volume = 1f;
            hornSrc = new VoiceSource(t, "Horn", locoBus, true, 0, deferFilter: true);
            hornPlayer = hornSrc.src.gameObject.AddComponent<HornPlayer>();
            hornSrc.EnsureFilter();
            hornSrc.src.clip = silence;
            hornSrc.src.volume = 1f;

            clipHorn = new ClipLoopHorn(t, locoBus);
            announceSrc = new VoiceSource(t, "Announcement", ambBus, false, 40);

            jointPool = new ShotPool(t, "Joint", 12, trainBus, 160);
            shotPool = new ShotPool(t, "Shot", 8, ambBus, 30);
        }

        private static Perspective FromRow(PerspectiveRow r, Perspective fallback) =>
            r == null ? fallback : new Perspective(r.train, r.trainLp, r.loco, r.locoLp, r.amb, r.ambLp, r.wind, r.roof);

        private LoopVoice Loop(string key, AudioClip clip, Bus bus, int priority)
        {
            var v = new LoopVoice(transform, key, clip, bus, priority);
            loops.Add(v);
            return v;
        }

        private void Start()
        {
            StartCoroutine(bank.LoadStart(WantedHornId));
            Ready = true;
        }

        // ───────────────────────── public API (web audioEngine methods called by the UI / game)

        /// <summary>Cab control clicks: "lever" | "switch" | "handle" | "heavy" (web playClick).</summary>
        public void PlayClick(string kind = "switch")
        {
            string key = kind == "lever" ? "click3" : kind == "handle" ? "click2" : kind == "heavy" ? "click4" : "click1";
            OneShot(Clip(key), MIX.click, uiBus, rate: 0.95f + Random.value * 0.1f);
        }

        private readonly HashSet<string> buzzers = new HashSet<string>();

        /// <summary>The shared cab buzzer: sounds while any key ("vcd", "acp", "kavach") is on (web setBuzzer).</summary>
        public void SetBuzzer(bool on, string key = "vcd")
        {
            if (on) buzzers.Add(key);
            else buzzers.Remove(key);
            if (amb.TryGetValue("buzzer", out var bz)) bz.Fade(buzzers.Count > 0 ? MIX.buzzer : 0f, 0.02f, AudioSettings.dspTime);
        }

        /// <summary>Thunder `delay` seconds from now (web playThunder; WeatherEffects.Thunder calls it).</summary>
        public void PlayThunder(float delay = 3f, float level = 1f)
        {
            bank.RequestGroup("rain"); // thunder recordings come with the rain group
            var clip = Random.value < 0.5f ? Clip("thunder1") : Clip("thunder2");
            double n = AudioSettings.dspTime;
            OneShot(clip, MIX.thunder * level, masterBus, n + delay, 0.9f + Random.value * 0.15f);
        }

        /// <summary>The guard's right-away whistle from the rear of the train.</summary>
        public void PlayGuardWhistle(float level = 1f) => OneShot(Clip("guardWhistle"), MIX.whistle * level, ambBus);

        /// <summary>Children shouting as the train passes (silent with background sounds off).</summary>
        public void PlayKids(float level = 1f)
        {
            if (AmbienceMode == "off") return;
            OneShot(Clip("kids"), MIX.kids * level, ambBus);
        }

        public void PlayHonk(float level = 1f, float pan = 0f)
        {
            var key = HonkKeys[Random.Range(0, 6)];
            OneShot(Clip(key), MIX.honk * level, ambBus, 0, 0.96f + Random.value * 0.08f, pan);
        }

        private static readonly string[] HonkKeys = { "honk1", "honk2", "honk3", "honk4", "honk5", "honk6" };

        private float announcementDuck = 1f;

        /// <summary>Lower the recorded announcement while a spoken one plays (web duckAnnouncement).</summary>
        public void DuckAnnouncement(bool on) { announcementDuck = on ? 0.12f : 1f; }

        /// <summary>Fetch an ON_DEMAND group now (web loadOnDemand): "rain", "night", "day", "wind", "road", "kids", "aiPass".</summary>
        public void LoadOnDemand(string group)
        {
            if (group == "kids" && AmbienceMode == "off") return;
            bank.RequestGroup(group);
        }

        /// <summary>The horns.json list (for a horn picker), in file order.</summary>
        public IReadOnlyList<LoadedHorn> HornIndex => bank.horns;

        /// <summary>Start loading a horn as it is picked (web preloadHorn). id = a horns.json id or null for the default.</summary>
        public void PreloadHorn(string id)
        {
            var e = bank.FindHorn(id) ?? FirstPlayerHorn();
            if (e != null) StartCoroutine(bank.LoadHorn(e));
        }

        /// <summary>Stop everything at once (leaving the scene).</summary>
        public void StopAll()
        {
            for (int i = 0; i < loops.Count; i++) loops[i].Sleep();
            jointPool.StopAll();
            shotPool.StopAll();
            hornPlayer.StopAll();
            clipHorn.Stop();
            announceSrc.src.Stop();
        }

        // ───────────────────────── helpers

        private AudioClip Clip(string key) => bank.clips.TryGetValue(key, out var c) ? c : null;

        private Shot OneShot(AudioClip clip, float level, Bus bus, double when = 0, float rate = 1f, float pan = 0f)
        {
            if (clip == null) return null;
            double n = AudioSettings.dspTime;
            var s = shotPool.Play(clip, level, bus, n, when, rate, pan);
            if (s != null) CountEvent(clip);
            return s;
        }

        private string AmbienceMode => G != null && !string.IsNullOrEmpty(G.settings.ambience) ? G.settings.ambience : "occasional";

        private void FindRefs()
        {
            if (gm == null) gm = GameManager.Instance;
            if (gm != null) G = gm.State;
            if (scene == null) scene = FindAnyObjectByType<DrivingScene>();
            if (sim == null) sim = FindAnyObjectByType<SimulationDriver>();
            if (scene != null)
            {
                if (rd == null) rd = scene.RouteData;
                if (rig == null) rig = scene.cameraRig;
                if (weatherFx == null && scene.weatherFx != null)
                {
                    weatherFx = scene.weatherFx;
                    weatherFx.Thunder += OnThunder;
                }
            }
            if (sim != null && sim.route != null && sim.route != route) { route = sim.route; lineSampler = null; }
            if (crossings == null) crossings = FindAnyObjectByType<LevelCrossings>();
            if (camT == null)
            {
                if (rig != null && rig.cameraTransform != null) camT = rig.cameraTransform;
                else if (Camera.main != null) camT = Camera.main.transform;
            }
            if (tap == null)
            {
                var lis = FindAnyObjectByType<AudioListener>();
                if (lis == null && Camera.main != null) lis = Camera.main.gameObject.AddComponent<AudioListener>();
                if (lis != null)
                {
                    tap = lis.GetComponent<MasterTap>() ?? lis.gameObject.AddComponent<MasterTap>();
                    if (recPath != null) tap.StartRecording(recPath);
                }
            }
        }

        private void OnThunder(float delay, float level) => PlayThunder(delay, level);

        // ───────────────────────── the frame

        private void LateUpdate()
        {
            if (Time.unscaledTime >= nextFind || G == null || route == null || camT == null || tap == null)
            {
                if (Time.unscaledTime >= nextFind) { nextFind = Time.unscaledTime + 1f; FindRefs(); }
            }
            if (G == null) return;
            now = AudioSettings.dspTime;
            dt = lastNow < 0 ? 0f : Mathf.Clamp((float)(now - lastNow), 0f, 0.25f);
            lastNow = now;

            if (G.run != run) ResetRun(G.run);

            // master volume (web setVolume) and pause (web setPaused: every screen but 'playing' is silent)
            float vol = G.settings.muted ? 0f : Mathf.Clamp01(G.settings.volume) * MIX.master;
            if (vol != sentListenerVolume) { AudioListener.volume = vol; sentListenerVolume = vol; }
            paused = G.screen != GameScreen.Driving || run == null || run.completed;
            if (paused != sentPause) { AudioListener.pause = paused; sentPause = paused; }

            SelfTestInput();
            // horn: press/release events on every screen (pausing releases a held horn)
            UpdateHorn(!paused && G.input.horn);
            if (paused || run == null || run.train == null || route == null)
            {
                wasPaused = true;
                Diagnostics();
                return;
            }
            if (wasPaused) { wasPaused = false; dt = 0f; }
            frame++;
            FrameUpdate();
            TickVoices();
            Diagnostics();
        }

        /// <summary>Glide every live voice and pool entry towards its targets (only changes reach Unity).</summary>
        private void TickVoices()
        {
            trainBus.Tick(dt); locoBus.Tick(dt); ambBus.Tick(dt); roofBus.Tick(dt);
            for (int i = 0; i < loops.Count; i++) loops[i].Tick(dt, now);
            jointPool.Tick(now);
            clipHorn.Tick(now);
            shotPool.Tick(now);
            // generators: bus gain folded in on the audio thread; the bus low-pass on their filter
            locoSynth.busGain = locoBus.gain;
            locoSynthSrc.ApplyCutoff();
            bool onboard = hornOnMaster;
            hornPlayer.busGain = onboard ? 1f : locoBus.gain;
            hornSrc.bus = onboard ? masterBus : locoBus;
            hornSrc.ApplyCutoff();
            // the horn generator's source plays only while the horn sounds (a voice saved the rest of the time)
            if (!hornOn && hornSrc.src.isPlaying && !hornPlayer.Sounding) hornSrc.src.Stop();
            // the loco synth's source sleeps while it is silent (paused screens, nothing to say)
            if (!locoSynthSrc.src.isPlaying) locoSynthSrc.src.Play();
        }

        /// <summary>A new run (web resetJourney): forget the last one's per-run state.</summary>
        private void ResetRun(RunState r)
        {
            run = r;
            if (sim != null && sim.route != null && sim.route != route) { route = sim.route; lineSampler = null; }
            if (scene != null) rd = scene.RouteData;
            buzzers.Remove("acp");
            buzzers.Remove("vcd");
            buzzers.Remove("kavach");
            announced.Clear();
            kidsPlayed.Clear();
            aiLastRel = r != null && r.aiTrains != null ? new double[r.aiTrains.Count] : new double[0];
            for (int i = 0; i < aiLastRel.Length; i++) aiLastRel[i] = double.NaN;
            lastSeenStep = -1;
            BuildRailJoints();
        }

        private void OnArrived(string what)
        {
            if (what == "rail") SetUpRailVoices();
            AddLoopVoices();
        }

        /// <summary>A silent loop voice for each looped recording that has loaded and has none yet (web addLoopVoices).</summary>
        private void AddLoopVoices()
        {
            foreach (var key in bank.LoopedKeys)
            {
                if (amb.ContainsKey(key) || !bank.clips.TryGetValue(key, out var clip)) continue;
                var bus = key == "rainRoof" ? roofBus : key == "wind" ? trainBus : key == "buzzer" ? uiBus : ambBus;
                var v = Loop(key, clip, bus, key == "buzzer" ? 5 : 140);
                // the bell and the buzzer start from the top when they restart after sleeping
                if (key == "lcBell" || key == "buzzer") v.fromStart = true;
                amb[key] = v;
                if (key == "buzzer" && buzzers.Count > 0) v.Fade(MIX.buzzer, 0.02f, AudioSettings.dspTime);
            }
        }

        // ───────────────────────── events of each physics step (FixedUpdate runs after SimulationDriver's)

        private int lastSeenStep = -1;

        private void FixedUpdate()
        {
            if (G == null || run == null || run != G.run) return;
            if (run.step == lastSeenStep) return;
            lastSeenStep = run.step;
            var evs = run.events;
            for (int i = 0; i < evs.Count; i++) HandleRunEvent(evs[i]);
            // buzzers that follow a device's state (web protection(): kavach while warning/braking, VCD while warning)
            bool kav = run.kavachActive && run.kavach != null && run.kavach.state != KavachState.Normal;
            if (kav != buzzers.Contains("kavach")) SetBuzzer(kav, "kavach");
            bool vcd = run.difficulty != null && run.difficulty.vcd && run.vcd != null && run.vcd.phase == VcdPhase.Warning;
            if (vcd != buzzers.Contains("vcd")) SetBuzzer(vcd, "vcd");
        }

        private bool CabView => pKey == PKey.Cab;
        private bool CoachView => rig != null ? rig.mode == CameraMode.Coach : G != null && G.cameraMode == "interior";

        /// <summary>What the web SimulationDriver/gameStore play for each simulation event.</summary>
        private void HandleRunEvent(in RunEvent e)
        {
            switch (e.kind)
            {
                case "journey":
                    if (e.name == "rightAway") PlayGuardWhistle(CabView ? 0.45f : 0.8f);
                    else if (e.name == "arrived") PlayClick("switch");
                    break;
                case "guardWhistle":
                    PlayGuardWhistle(CabView ? 0.45f : 0.8f);
                    break;
                case "kavach":
                    if (e.name == "intervene") PlayClick("heavy");
                    else if (e.name == "warn") PlayClick("lever");
                    break;
                case "spad":
                    PlayClick("heavy");
                    break;
                case "emergency":
                    if (e.name == "driver") PlayClick("heavy");
                    break;
                case "reverser":
                    if (e.name == "ok") PlayClick("heavy");
                    break;
                case "incident":
                    if (e.name == "acpPulled") { SetBuzzer(true, "acp"); PlayClick("heavy"); }
                    else if (e.name == "acpReset") SetBuzzer(false, "acp");
                    break;
            }
            CountEvent(e.kind, e.name);
        }
    }
}
