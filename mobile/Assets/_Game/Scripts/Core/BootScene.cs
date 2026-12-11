// BootScene — the first scene loaded. Creates the GameManager singleton,
// detects quality, loads settings, and transitions to the title screen.

using System.Collections;
using UnityEngine;

namespace BharatRailSim.Core
{
    public class BootScene : MonoBehaviour
    {
        [Header("References")]
        public GameManager gameManagerPrefab;
        public ThermalManager thermalManagerPrefab;

        [Header("Shared data (assigned by Bharat Rail > Setup Project)")]
        public TextAsset networkData;
        public TextAsset gameConfig;

        [Header("Settings")]
        public float minSplashDuration = 1.5f;
        [Tooltip("Test builds: skip the title and drive this leg straight away (empty = show the title). A route id (net-ndls-agc) or a leg id (NDLS-AGC).")]
        public string quickStartCorridor = "net-ndls-agc";

        private IEnumerator Start()
        {
            Application.targetFrameRate = 60;
            Screen.sleepTimeout = SleepTimeout.NeverSleep;

            // Create the persistent GameManager if not already present
            if (GameManager.Instance == null)
            {
                if (gameManagerPrefab != null)
                    Instantiate(gameManagerPrefab);
                else
                    CreateDefaultGameManager();
            }

            // Detect and apply quality tier
            var tier = QualityTier.Detect();
            QualityTier.Apply(tier);
            Debug.Log($"[Boot] Quality tier: {tier} (GPU: {SystemInfo.graphicsDeviceName}, VRAM: {SystemInfo.graphicsMemorySize} MB)");

            // Apply user's quality override if set
            var settings = GameManager.Instance.State.settings;
            if (settings.quality != "auto")
            {
                var overrideTier = settings.quality switch
                {
                    "low" => Tier.Low,
                    "high" => Tier.High,
                    _ => Tier.Medium
                };
                QualityTier.Apply(overrideTier);
            }

            // Spawn thermal manager
            if (thermalManagerPrefab != null)
                Instantiate(thermalManagerPrefab);

            // Load shared data
            LoadSharedData();

            // Show splash for minimum duration
            yield return new WaitForSeconds(minSplashDuration);

            // Go to title screen, or (test builds) straight into a drive
            GameManager.Instance.GoToTitle();
            // Dev/self-test: "-route net-cstm-pune" (or a leg id like "CSMT-PUNE") overrides the quick start.
            var args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == "-route") quickStartCorridor = args[i + 1];

            if (!string.IsNullOrEmpty(quickStartCorridor))
            {
                // The Boot scene may still serialize an old leg id ("NDLS-AGC"); resolve either form to a route id.
                string routeId = BharatRailSim.Network.IndiaNetwork.ResolveRouteId(quickStartCorridor);
                if (routeId == null)
                {
                    Debug.LogWarning($"[Boot] quickStartCorridor '{quickStartCorridor}' is not a network leg; using net-ndls-agc");
                    routeId = "net-ndls-agc";
                }
                Debug.Log($"[Boot] Quick start route {routeId}");
                GameManager.Instance.StartQuickPlay(routeId, "wap7", "red");
            }
        }

        private void CreateDefaultGameManager()
        {
            var go = new GameObject("GameManager");
            go.AddComponent<GameManager>();
        }

        private void LoadSharedData()
        {
            // Load network data
            var networkJson = networkData != null ? networkData : Resources.Load<TextAsset>("Data/Network/india-network");
            if (networkJson != null)
            {
                BharatRailSim.Network.IndiaNetwork.Load(networkJson.text);
                Debug.Log("[Boot] Network data loaded");
            }
            else
            {
                Debug.LogWarning("[Boot] Network data not found at Data/Network/india-network");
            }

            // Load game config
            var configJson = gameConfig != null ? gameConfig : Resources.Load<TextAsset>("Data/Config/game-config");
            if (configJson != null)
            {
                ConfigLoader.LoadFromJson(configJson.text);
                Debug.Log("[Boot] Game config loaded");
            }
        }
    }
}
