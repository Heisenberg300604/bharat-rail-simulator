// GameManager — top-level MonoBehaviour that owns the GameState and the screen flow. Lives in the Boot scene
// (DontDestroyOnLoad). The flow follows the web game (web/src/game/state/gameStore.js):
//
//   Title (map, From/To) ─ Plan trip ─> planner ─ Start ─> StartNetworkTrip ─> Loading ─> Driving
//        └─ Quick play ─> leg cards ─ Drive ─> StartQuickPlay ───────────────────┘
//   Driving ── journey ends (SimulationDriver -> GameState.OnJourneyComplete) ──> HandleJourneyComplete
//        = web completeJourney: a finished (not failed) trip leg moves the trip and its clock on and is saved,
//          then screen = JourneyComplete and OnJourneyComplete(outcome) tells the run card.
//   Run card "Next leg" -> CompleteLeg() -> LegInterlude (score, map, clock) -> StartNextLeg() (web driveNetworkLeg:
//        the next leg loads with the trip clock's lighting) / RideNextLegAsPassenger() (web skipNetworkLeg) /
//        SaveAndQuit(). "Drive again" -> RetryLeg(). Title "Continue" -> ResumeSavedTrip().
//
// The trip is saved (NetworkPersistence, PlayerPrefs "brs-network") every time it changes.
// The title / planner / interlude / loading screens are drawn by UI/Title/ScreenHost (created here, persistent).

using System;
using System.Collections;
using UnityEngine;
using UnityEngine.SceneManagement;
using BharatRailSim.Network;
using BharatRailSim.Simulation;

namespace BharatRailSim.Core
{
    /// <summary>How a drive ended, for the run card (GameManager.OnJourneyComplete / LastOutcome).</summary>
    public sealed class JourneyOutcome
    {
        public string routeId;          // the leg just driven ("net-ndls-agc")
        public RunState run;            // the finished run (stats, incidents, journey)
        public JourneyResult result;    // web journey.result (score, stops, punctuality)
        public bool failed;             // the run ended early (SPAD on Realistic)
        public string failReason;
        public int score;
        public float elapsedSeconds;
        public float energyKwh;

        // Bharat Network trip (isTripLeg false = quick play)
        public bool isTripLeg;
        public string tripName;         // "New Delhi → Chennai Central"
        public int legNumber;           // 1-based number of the leg just driven
        public int legCount;
        public PlannedLeg nextLeg;      // the leg to drive next, or null (trip complete, failed run or quick play)
        public bool tripFinished;       // this was the trip's last leg (or the rest were ridden as a passenger)
        public string clock;            // trip clock after the leg, "Day 1 · 09:08" ("" for quick play)

        /// <summary>Show "Next leg" on the run card: a trip leg that was finished (web: next && !result.failed).</summary>
        public bool CanContinue => isTripLeg && !failed;
    }

    public class GameManager : MonoBehaviour
    {
        public static GameManager Instance { get; private set; }

        /// <summary>The drive ended (arrived, or failed on Realistic). Raised once per run, after the trip has been
        /// moved on and saved; GameState.screen is already JourneyComplete. The run card listens to this.</summary>
        public static event Action<JourneyOutcome> OnJourneyComplete;

        [Header("Scene Names")]
        public string drivingScene = "Driving";
        public string bootScene = "Boot";

        // The single runtime state
        public GameState State { get; private set; }

        /// <summary>The Bharat Network trip in memory (null trip = quick play).</summary>
        public NetworkTripManager TripManager { get; private set; }

        /// <summary>The last drive's outcome (null before the first one ends).</summary>
        public JourneyOutcome LastOutcome { get; private set; }

        /// <summary>Boot work (quality, shared data) done: a second visit to the Boot scene only shows the title.</summary>
        public bool Booted { get; set; }

        /// <summary>What the loading screen shows ("Leg 2 of 10", "Agra Cantt → Jhansi").</summary>
        public string LoadingTitle { get; private set; } = "";
        public string LoadingSubtitle { get; private set; } = "";

        private void Awake()
        {
            if (Instance != null)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
            DontDestroyOnLoad(gameObject);

            State = new GameState();
            LoadSettings();
            State.OnJourneyComplete += HandleJourneyComplete;

            TripManager = GetComponent<NetworkTripManager>();
            if (TripManager == null)
                TripManager = gameObject.AddComponent<NetworkTripManager>();

            BharatRailSim.UI.Title.ScreenHost.Create(this);
        }

        private void OnDestroy()
        {
            if (Instance != this) return;
            State.OnJourneyComplete -= HandleJourneyComplete;
            Instance = null;
        }

        // ── Settings persistence ──

        private void LoadSettings()
        {
            string json = PlayerPrefs.GetString("brs-settings", "");
            if (!string.IsNullOrEmpty(json))
            {
                try { JsonUtility.FromJsonOverwrite(json, State.settings); }
                catch { /* use defaults */ }
            }
            BharatRailSim.UI.SettingsScreen.Validate(State.settings); // unknown values from older saves -> defaults
        }

        public void SaveSettings()
        {
            // a self-test drive overrides the train and the time of day: never keep those
            if (System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-autodrive") >= 0) return;
            PlayerPrefs.SetString("brs-settings", JsonUtility.ToJson(State.settings));
            PlayerPrefs.Save();
        }

        // ── Screen flow ──

        public void GoToTitle()
        {
            Time.timeScale = 1f;
            State.screen = GameScreen.Title;
        }

        /// <summary>
        /// Drive a single network leg. Accepts a route id ("net-ndls-agc") or a leg id ("NDLS-AGC", driven
        /// from -> to as written); both resolve through IndiaNetwork to the route id for that direction.
        /// The saved trip (if any) is kept for later.
        /// </summary>
        public void StartQuickPlay(string legOrRouteId, string locoId, string rakeId)
        {
            string routeId = IndiaNetwork.ResolveRouteId(legOrRouteId);
            if (routeId == null)
            {
                Debug.LogWarning($"[GameManager] '{legOrRouteId}' is not a network leg or route id; using net-ndls-agc");
                routeId = "net-ndls-agc";
            }
            TripManager.ClearTrip();
            if (!string.IsNullOrEmpty(locoId)) State.settings.locomotive = locoId;
            if (!string.IsNullOrEmpty(rakeId)) State.settings.coachLivery = rakeId;
            ConfigLoader.PairTrain(ref State.settings.locomotive, ref State.settings.coachLivery, string.IsNullOrEmpty(rakeId));
            SaveSettings();
            Load(routeId, routeId, 1, "Quick play", LegTitle(routeId));
        }

        /// <summary>Start a planned trip (replaces any saved trip, as on the web) and drive its first leg. The loco,
        /// rake and difficulty are the current settings.</summary>
        public void StartNetworkTrip(PlannedTrip trip, bool highlightsOnly = false) =>
            StartNetworkTrip(trip, highlightsOnly, NetworkTripManager.DepartMin);

        /// <summary>Start a planned trip leaving at departMin on the trip clock (NetworkTripManager.DepartureFor).</summary>
        public void StartNetworkTrip(PlannedTrip trip, bool highlightsOnly, float departMin)
        {
            if (trip == null || trip.legs.Count == 0) return;
            TripManager.StartTrip(trip, highlightsOnly, departMin);
            SaveTrip();
            DriveTripLeg();
        }

        /// <summary>Continue the saved trip from the title: re-plan it, restore its loco/rake/difficulty and drive the
        /// next leg. False if there is no save or it cannot be resumed (the network changed).</summary>
        public bool ResumeSavedTrip() => ResumeNetworkTrip(NetworkPersistence.CurrentTrip);

        /// <summary>Resume a saved trip and drive its next leg. False if the save cannot be resumed.</summary>
        public bool ResumeNetworkTrip(NetworkSaveData save)
        {
            if (!RestoreTrip(save)) return false;
            // ResumeTrip leaves the trip at the last finished leg (Interlude) or at leg 0 (Planning): drive the next one.
            if (TripManager.state == TripState.Interlude) TripManager.NextLeg();
            else TripManager.StartLeg(TripManager.currentLegIndex);
            SaveTrip();
            DriveTripLeg();
            return true;
        }

        /// <summary>Load a saved trip into the trip manager (and its loco/rake/difficulty into the settings) without
        /// driving. False if there is no save, it cannot be re-planned, or it is already finished.</summary>
        public bool RestoreTrip(NetworkSaveData save)
        {
            if (save == null || !TripManager.ResumeTrip(save)) return false;
            if (TripManager.state == TripState.Completed) return false;
            var s = State.settings;
            if (!string.IsNullOrEmpty(save.locoId)) s.locomotive = save.locoId;
            if (!string.IsNullOrEmpty(save.rakeId)) s.coachLivery = save.rakeId;
            if (!string.IsNullOrEmpty(save.difficulty)) s.difficulty = save.difficulty;
            return true;
        }

        /// <summary>Interlude "Next leg": drive the trip's next leg (web driveNetworkLeg).</summary>
        public void StartNextLeg()
        {
            if (TripManager.currentTrip == null) { GoToTitle(); return; }
            if (TripManager.state == TripState.Interlude) TripManager.NextLeg();
            if (TripManager.state != TripState.Driving || TripManager.currentLeg == null) return;
            SaveTrip();
            DriveTripLeg();
        }

        /// <summary>Interlude "Ride as passenger" (web skipNetworkLeg): the next leg is ridden, the clock moves on and
        /// the interlude shows the leg after it (or the end of the trip). Stays on the interlude.</summary>
        public void RideNextLegAsPassenger()
        {
            if (TripManager.currentTrip == null || TripManager.state == TripState.Completed) return;
            TripManager.SkipLeg();
            AfterTripMoved();
            State.screen = GameScreen.LegInterlude;
        }

        /// <summary>Run card "Next leg": show the leg interlude (the trip already moved on when the journey ended, as
        /// on the web). For quick play, or when the trip is not waiting for a leg, it goes to the title.</summary>
        public void CompleteLeg()
        {
            Time.timeScale = 1f;
            var tm = TripManager;
            if (tm.currentTrip != null && (tm.state == TripState.Interlude || tm.state == TripState.Completed))
                State.screen = GameScreen.LegInterlude;
            else
                QuitToTitle();
        }

        /// <summary>Same as CompleteLeg(): the score, time and energy were already recorded when the journey ended.</summary>
        public void CompleteLeg(float score, float elapsed, float energyKwh) => CompleteLeg();

        /// <summary>Run card "Drive again" (web confirmRestart): the same leg from the start, same settings.</summary>
        public void RetryLeg()
        {
            Time.timeScale = 1f;
            if (string.IsNullOrEmpty(State.routeId)) { GoToTitle(); return; }
            Load(State.routeId, State.tripId, State.currentLeg, LoadingTitle, LoadingSubtitle);
        }

        /// <summary>Interlude "Save & quit": the trip is already saved; back to the title (Continue picks it up).</summary>
        public void SaveAndQuit()
        {
            SaveTrip();
            QuitToTitle();
        }

        /// <summary>Forget the saved trip (title "Abandon").</summary>
        public void AbandonTrip()
        {
            TripManager.ClearTrip();
            NetworkPersistence.ClearTrip();
        }

        public void PauseGame()
        {
            State.screen = GameScreen.Paused;
            Time.timeScale = 0f;
        }

        public void ResumeGame()
        {
            State.screen = GameScreen.Driving;
            Time.timeScale = 1f;
        }

        /// <summary>Back to the title screen (the Boot scene). A trip in progress stays saved.</summary>
        public void QuitToTitle()
        {
            Time.timeScale = 1f;
            if (TripManager.currentTrip != null && TripManager.state != TripState.Completed) SaveTrip();
            TripManager.ClearTrip();
            State.screen = GameScreen.Title;
            if (SceneManager.GetActiveScene().name != bootScene) SceneManager.LoadScene(bootScene);
        }

        // ── Journey end (web completeJourney) ──

        private void HandleJourneyComplete()
        {
            var run = State.run;
            if (run == null) return;
            var tm = TripManager;
            var result = run.journey?.result;
            bool failed = run.failed || result == null;
            bool tripLeg = tm.currentTrip != null && tm.state == TripState.Driving && tm.CurrentRouteId == State.routeId;

            var o = new JourneyOutcome
            {
                routeId = State.routeId,
                run = run,
                result = result,
                failed = failed,
                failReason = run.failReason,
                score = result?.score ?? 0,
                elapsedSeconds = (float)(run.journey?.elapsed ?? 0),
                energyKwh = run.stats != null ? run.stats.energyKWh : 0f,
                clock = "",
            };

            // a trip leg: the leg being driven, or (Drive again after it ended) the leg the trip just finished
            if (tm.currentTrip != null && tm.CurrentRouteId == State.routeId)
            {
                o.isTripLeg = true;
                o.tripName = tm.currentTrip.name;
                o.legCount = tm.currentTrip.legs.Count;
                o.legNumber = tm.currentLegIndex + 1;
            }

            // a finished trip leg moves the trip and its clock on (web: trips.completeLeg when !result.failed)
            if (tripLeg && !failed)
            {
                int driven = tm.currentLegIndex;
                tm.CompleteLeg(o.score, o.elapsedSeconds, o.energyKwh);
                NetworkPersistence.RecordDriven(tm.currentTrip.legs[driven].routeId);
                o.legNumber = driven + 1;
                AfterTripMoved();
            }
            if (o.isTripLeg)
            {
                o.tripFinished = tm.state == TripState.Completed;
                o.nextLeg = failed ? null : tm.UpcomingLeg;
                o.clock = NetworkTripManager.FormatClock(tm.clockMin);
            }

            LastOutcome = o;
            State.screen = GameScreen.JourneyComplete;
            Debug.Log($"[GameManager] Journey complete: {o.routeId} score {o.score} failed {o.failed}" +
                      (o.isTripLeg ? $" (trip leg {o.legNumber}/{o.legCount}, next {o.nextLeg?.routeId ?? "-"}, {o.clock})" : ""));
            OnJourneyComplete?.Invoke(o);
        }

        /// <summary>The trip changed: save it, or (finished) count it and clear the save.</summary>
        private void AfterTripMoved()
        {
            if (TripManager.state == TripState.Completed) NetworkPersistence.TripFinished();
            else SaveTrip();
        }

        private void SaveTrip()
        {
            var save = TripManager.SaveProgress();
            if (save != null) NetworkPersistence.SaveTrip(save);
        }

        // ── Scene loading ──

        /// <summary>Load the trip's current leg with the trip clock's lighting (web driveNetworkLeg: updateSettings({ timeOfDay })).</summary>
        private void DriveTripLeg()
        {
            var tm = TripManager;
            var leg = tm.currentLeg;
            if (leg == null) return;
            State.settings.timeOfDay = tm.timeOfDay;
            SaveSettings();
            Load(leg.routeId, tm.currentTrip.Key, tm.currentLegIndex + 1,
                $"Leg {tm.currentLegIndex + 1} of {tm.currentTrip.legs.Count}", LegTitle(leg.routeId));
        }

        private static string LegTitle(string routeId)
        {
            if (!IndiaNetwork.TryParseRouteId(routeId, out var a, out var b)) return routeId;
            return $"{HubName(a)} → {HubName(b)}";
        }

        public static string HubName(string code)
        {
            var h = IndiaNetwork.GetHub(code);
            if (h == null) return code;
            return !string.IsNullOrEmpty(h.@short) ? h.@short : !string.IsNullOrEmpty(h.name) ? h.name : code;
        }

        private void Load(string routeId, string tripId, int legNumber, string title, string subtitle)
        {
            Time.timeScale = 1f;
            LoadingTitle = title ?? "";
            LoadingSubtitle = subtitle ?? "";
            State.screen = GameScreen.Loading;
            StartCoroutine(LoadDrivingScene(routeId, tripId, legNumber));
        }

        private RunState runBeforeLoad;

        /// <summary>The new leg's run is built and the world has settled: the drive has begun (the loading card fades).</summary>
        public bool LegReady => State.screen == GameScreen.Driving && State.run != null && State.run != runBeforeLoad;

        /// <summary>Loading progress 0…1 for the loading card: scene load (to 0.6), world built (0.8), settled (1).</summary>
        public float LoadProgress { get; private set; }

        // web state/loadSettle.js: reveal after 15 smooth frames in a row (< 50 ms), or after 5 s at most
        private const int SettleFrames = 15;
        private const float SmoothFrame = 0.05f;
        private const float SettleCap = 5f;

        private IEnumerator LoadDrivingScene(string routeId, string tripId, int legNumber)
        {
            // Store the route to drive for DrivingScene to pick up
            State.routeId = routeId;
            State.tripId = tripId;
            State.currentLeg = legNumber;
            runBeforeLoad = State.run;
            LoadProgress = 0f;

            yield return null; // one frame for the loading screen to show before the scene load starts
            yield return null;
            Debug.Log($"[GameManager] Loading driving scene for {routeId}");
            var op = SceneManager.LoadSceneAsync(drivingScene, LoadSceneMode.Single);
            float lastLog = Time.realtimeSinceStartup;
            while (!op.isDone)
            {
                LoadProgress = Mathf.Max(LoadProgress, Mathf.Clamp01(op.progress / 0.9f) * 0.6f);
                if (Time.realtimeSinceStartup - lastLog > 5f)
                {
                    lastLog = Time.realtimeSinceStartup;
                    Debug.Log($"[GameManager] still loading: {op.progress:0.00}");
                }
                yield return null;
            }
            LoadProgress = 0.6f;
            Debug.Log("[GameManager] Driving scene loaded");

            // DrivingScene.Start builds the world over several frames, then the run (State.run): follow it
            float t0 = Time.realtimeSinceStartup;
            while ((!DrivingScene.WorldReady || State.run == null || State.run == runBeforeLoad)
                   && Time.realtimeSinceStartup - t0 < 30f)
            {
                LoadProgress = Mathf.Max(LoadProgress, 0.6f + 0.2f * DrivingScene.BuildProgress);
                yield return null;
            }
            LoadProgress = 0.8f;

            // then let the first frames settle (shaders, uploads) before the drive starts, as the web does
            t0 = Time.realtimeSinceStartup;
            int smooth = 0;
            while (smooth < SettleFrames && Time.realtimeSinceStartup - t0 < SettleCap)
            {
                yield return null;
                smooth = Time.unscaledDeltaTime < SmoothFrame ? smooth + 1 : 0;
                LoadProgress = Mathf.Max(LoadProgress, 0.8f + 0.2f * smooth / SettleFrames);
            }
            LoadProgress = 1f;
            Debug.Log($"[GameManager] World settled in {Time.realtimeSinceStartup - t0:0.00} s");

            State.screen = GameScreen.Driving;
        }
    }
}
