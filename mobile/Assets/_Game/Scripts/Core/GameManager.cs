// GameManager — top-level MonoBehaviour that owns the GameState and manages screen flow.
// Lives in the Boot scene (DontDestroyOnLoad). Coordinates scene loading,
// trip setup, and leg transitions.

using System.Collections;
using UnityEngine;
using UnityEngine.SceneManagement;
using BharatRailSim.Network;

namespace BharatRailSim.Core
{
    public class GameManager : MonoBehaviour
    {
        public static GameManager Instance { get; private set; }

        [Header("Scene Names")]
        public string drivingScene = "Driving";
        public string networkMapScene = "NetworkMap";

        // The single runtime state
        public GameState State { get; private set; }

        // Network trip manager (optional — null for quick play)
        public NetworkTripManager TripManager { get; private set; }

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

            TripManager = GetComponent<NetworkTripManager>();
            if (TripManager == null)
                TripManager = gameObject.AddComponent<NetworkTripManager>();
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
        }

        public void SaveSettings()
        {
            PlayerPrefs.SetString("brs-settings", JsonUtility.ToJson(State.settings));
            PlayerPrefs.Save();
        }

        // ── Screen flow ──

        public void GoToTitle()
        {
            State.screen = GameScreen.Title;
            // Title UI is shown via UI controller reacting to screen state
        }

        /// <summary>
        /// Drive a single network leg. Accepts a route id ("net-ndls-agc") or a leg id ("NDLS-AGC", driven
        /// from -> to as written); both resolve through IndiaNetwork to the route id for that direction.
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
            State.settings.locomotive = locoId;
            State.settings.coachLivery = rakeId;
            State.screen = GameScreen.Loading;
            StartCoroutine(LoadDrivingScene(routeId, routeId, 1));
        }

        public void StartNetworkTrip(PlannedTrip trip, bool highlightsOnly = false)
        {
            if (trip == null || trip.legs.Count == 0) return;
            TripManager.StartTrip(trip, highlightsOnly);
            State.screen = GameScreen.Loading;
            StartCoroutine(LoadDrivingScene(TripManager.CurrentRouteId, trip.Key, TripManager.currentLegIndex + 1));
        }

        /// <summary>Resume a saved trip and drive its next leg. False if the save cannot be resumed.</summary>
        public bool ResumeNetworkTrip(NetworkSaveData save)
        {
            if (!TripManager.ResumeTrip(save)) return false;
            // ResumeTrip leaves the trip at the last finished leg (Interlude) or at leg 0 (Planning): drive the next one.
            if (TripManager.state == TripState.Completed) return false;
            if (TripManager.state == TripState.Interlude) TripManager.NextLeg();
            else TripManager.StartLeg(0);
            State.screen = GameScreen.Loading;
            StartCoroutine(LoadDrivingScene(TripManager.CurrentRouteId, TripManager.currentTrip.Key, TripManager.currentLegIndex + 1));
            return true;
        }

        public void StartNextLeg()
        {
            TripManager.NextLeg();
            if (TripManager.state != TripState.Driving || TripManager.currentLeg == null) return;
            State.screen = GameScreen.Loading;
            StartCoroutine(LoadDrivingScene(TripManager.CurrentRouteId, TripManager.currentTrip.Key, TripManager.currentLegIndex + 1));
        }

        public void CompleteLeg(float score, float elapsed, float energyKwh)
        {
            if (TripManager.currentTrip == null)
            {
                State.screen = GameScreen.JourneyComplete; // quick play: a single leg, no interlude
                return;
            }
            TripManager.CompleteLeg(score, elapsed, energyKwh);
            if (TripManager.state == TripState.Completed)
            {
                State.screen = GameScreen.JourneyComplete;
            }
            else
            {
                State.screen = GameScreen.LegInterlude;
            }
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

        public void QuitToTitle()
        {
            Time.timeScale = 1f;
            State.screen = GameScreen.Title;
            SceneManager.LoadScene("Boot");
        }

        // ── Scene loading ──

        private IEnumerator LoadDrivingScene(string routeId, string tripId, int legNumber)
        {
            // Store the route to drive for DrivingScene to pick up
            State.routeId = routeId;
            State.tripId = tripId;
            State.currentLeg = legNumber;

            Debug.Log($"[GameManager] Loading driving scene for {routeId}");
            var op = SceneManager.LoadSceneAsync(drivingScene, LoadSceneMode.Single);
            float lastLog = Time.realtimeSinceStartup;
            while (!op.isDone)
            {
                if (Time.realtimeSinceStartup - lastLog > 5f)
                {
                    lastLog = Time.realtimeSinceStartup;
                    Debug.Log($"[GameManager] still loading: {op.progress:0.00}");
                }
                yield return null;
            }
            Debug.Log("[GameManager] Driving scene loaded");

            State.screen = GameScreen.Driving;
        }
    }
}
