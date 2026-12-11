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

        public void StartQuickPlay(string corridorId, string locoId, string rakeId)
        {
            State.settings.locomotive = locoId;
            State.settings.coachLivery = rakeId;
            State.screen = GameScreen.Loading;
            StartCoroutine(LoadDrivingScene(corridorId, 1));
        }

        public void StartNetworkTrip(PlannedTrip trip)
        {
            TripManager.StartTrip(trip);
            State.screen = GameScreen.Loading;
            var leg = trip.legs[0];
            StartCoroutine(LoadDrivingScene($"{leg.fromHub}-{leg.toHub}", leg.index + 1));
        }

        public void StartNextLeg()
        {
            TripManager.NextLeg();
            var leg = TripManager.currentTrip.legs[TripManager.currentLegIndex];
            State.screen = GameScreen.Loading;
            StartCoroutine(LoadDrivingScene($"{leg.fromHub}-{leg.toHub}", leg.index + 1));
        }

        public void CompleteLeg(float score, float elapsed, float energyKwh)
        {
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

        private IEnumerator LoadDrivingScene(string corridorId, int seed)
        {
            // Store corridor info for SimulationDriver to pick up
            State.tripId = corridorId;
            State.currentLeg = seed;

            Debug.Log($"[GameManager] Loading driving scene for {corridorId}");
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
