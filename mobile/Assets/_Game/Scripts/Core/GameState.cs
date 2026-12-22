// GameState — C# equivalent of web/src/game/state/gameStore.js
// The single mutable runtime state object. No MonoBehaviour state scattered around.
// SimulationDriver writes it in FixedUpdate; the HUD reads snapshots.

using System;
using System.Collections.Generic;
using BharatRailSim.Simulation;
using UnityEngine;

namespace BharatRailSim.Core
{
    [Serializable]
    public class GameSettings
    {
        public float volume = 0.8f;
        public bool muted;
        public string quality = "auto"; // "low", "medium", "high", "auto"
        public bool showFps;
        public string coachLivery = "red";
        public int coachCount;   // chosen passenger train length (web settings.coachCount); 0 = the consist's own
        public int wagonCount;   // chosen goods train length (web settings.wagonCount); 0 = the consist's own
        public string timeOfDay = "noon";
        public string weather = "clear";
        public string kavach = "auto"; // "auto", "on", "off"
        public string difficulty = "pilot"; // "trainee", "pilot", "realistic"
        public string locomotive = "wap7";
        public string horn = "auto";
        public string incidents = "off"; // "off", "occasional", "always"
        public bool spokenAnnouncements;
        public string ambience = "occasional"; // background sounds: "occasional" (they come and go), "always", "off" (web settings.ambience)
        public string scenery = "rich"; // "rich", "classic"
        public string controls = "right"; // "right", "left" hand
        public bool haptics = true;
        public string language = "en"; // "en", "hi"
    }

    [Serializable]
    public class GameInput
    {
        public float lever;       // -1..1 (negative = regen)
        public float brakeHandle; // 0..1
        public bool leverUp;
        public bool leverDown;
        public bool brakeApply;
        public bool brakeRelease;
        public float teLeverValue;    // 0..1 from touch slider
        public float brakeLeverValue; // 0..1 from touch slider
        public bool horn;
        public bool sand;
        public bool emergency;
        public bool vcdAck;
        public bool reverser;     // true = toggle
        public bool wiper;
    }

    public enum GameScreen
    {
        Loading, Title, TripPlanner, Driving, Paused, LegInterlude, JourneyComplete,
        /// <summary>Photo mode (web screen 'photo', UI/PhotoMode.cs): the run is frozen (SimulationDriver steps only
        /// while Driving), the HUD hides, a free camera orbits a pivot (Cameras/CameraRig).</summary>
        Photo
    }

    /// <summary>
    /// The single source of truth at runtime. Mutated by SimulationDriver in
    /// FixedUpdate; the HUD subscribes via snapshot events.
    /// </summary>
    public class GameState
    {
        // ── Screen state ──
        public GameScreen screen = GameScreen.Title;

        // ── Settings (persisted) ──
        public GameSettings settings = new();

        // ── Input (written by touch controls each frame) ──
        public GameInput input = new();

        // ── Simulation ──
        /// <summary>The run in progress (Simulation/RunLoop.cs): RunSetup.Create makes it, RunLoop.Step advances it.
        /// The fields below are the same objects, kept for the HUD, cameras and world code (see AttachRun).</summary>
        public RunState run;
        public TrainState train;
        public TrainConfig trainCfg;
        public Journey journey;
        public JourneyConfig journeyCfg;
        public SignallingState signalling;
        public KavachData kavach;
        public VcdState vcd;
        public RunStats runStats;
        public IncidentState incidents;
        public HornReader hornReader;
        public List<AiTrain> aiTrains;
        public List<AiTrain> extraAi;   // trains on the extra running lines (MT2)

        // ── Run state ──
        public SpeedLimit[] runLimits;  // route limits + caution order
        public SpeedLimit[] routeLimits; // the route's own limits (web SPEED_LIMITS): AI trains use these, never the caution order
        public float elapsed;
        public float maxSpeedKmh;

        // ── Camera ──
        public string cameraMode = "cab";
        public int cameraIndex;

        // ── Network trip ──
        public string routeId;   // route to drive, direction of travel: "net-ndls-agc" (Resources/Routes/<routeId>.json)
        public string tripId;    // network trip key ("NDLS-MAS") or the route id for quick play
        public int currentLeg;   // 1-based number of the leg being driven (1 for quick play)
        public List<float> legScores = new();

        // ── HUD snapshot (published ~10x/s) ──
        public HudSnapshot hud = new();

        // ── Events ──
        public event Action<string> OnToast;
        public event Action OnHudUpdated;
        public event Action OnJourneyComplete;

        /// <summary>Start using a fresh run (web resetJourney): point the per-module fields at its objects.</summary>
        public void AttachRun(RunState r)
        {
            run = r;
            train = r.train;
            trainCfg = r.trainCfg;
            journey = r.journey;
            journeyCfg = r.journeyCfg;
            signalling = r.signalling;
            kavach = r.kavach;
            vcd = r.vcd;
            runStats = r.stats;
            incidents = r.incidents;
            hornReader = r.horn;
            aiTrains = r.aiTrains;
            extraAi = r.extraAi;
            runLimits = r.runLimits;
            routeLimits = r.routeLimits;
            elapsed = 0f;
            maxSpeedKmh = 0f;
            input.vcdAck = input.emergency = input.reverser = false;
        }

        public void ShowToast(string message) => OnToast?.Invoke(message);
        public void NotifyHudUpdated() => OnHudUpdated?.Invoke();
        public void NotifyJourneyComplete() => OnJourneyComplete?.Invoke();
    }

    /// <summary>
    /// Immutable snapshot of the state the HUD needs, published ~10x/s.
    /// </summary>
    [Serializable]
    public class HudSnapshot
    {
        public float speedKmh;
        public float speedMps;
        public float lever;
        public float brakeHandle;
        public float bp;
        public float bc;
        public string direction;
        public bool emergency;
        public bool slipping;

        // Journey
        public string journeyState;
        public float remainingM;
        public float journeyProgress;
        public string nextStopName;
        public float stoppingDistanceM;
        public string hint;            // web journeyHint: one line of guidance ("" = nothing to say)
        public float speedLimitKmh;    // limit that applies to the whole train now (Infinity = none)

        // Signal
        public string nextSignalAspect;
        public float nextSignalDistanceM;
        public string nextSignalName;

        // Kavach
        public string kavachState;
        public float kavachPermittedKmh;

        // VCD
        public string vcdPhase;
        public float vcdSecondsLeft;

        // Run
        public float elapsed;
        public float energyKwh;
        public float regenKwh;
        public string comfortRating;

        // Camera
        public string cameraMode;
    }
}
