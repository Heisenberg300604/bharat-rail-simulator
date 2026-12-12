// BootScene — the first scene loaded. Creates the GameManager singleton, detects quality, loads the shared data
// and shows the title screen (UI/Title/ScreenHost draws it). Coming back from a drive (QuitToTitle loads this
// scene again) it only shows the title.
//
// Self-tests and dev runs still boot straight into a drive: any of -autodrive, -route, -hudshot, -hudtest,
// -testhud, -audiolog, -audiorec, -audioenv, -audiohorn, -view, -drive drives `-route <id>` (or quickStartCorridor).
// -titleshot <dir> never does (UI/Title/TitleSelfTest takes screenshots of the screens instead).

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
        [Tooltip("Self-test runs (-autodrive, -hudshot ...): the leg driven straight away when no -route is given. A route id (net-ndls-agc) or a leg id (NDLS-AGC). Normal runs show the title.")]
        public string quickStartCorridor = "net-ndls-agc";

        /// <summary>Command-line flags of the self-tests that drive straight away (no title screen).</summary>
        public static readonly string[] DriveFlags =
        {
            "-autodrive", "-route", "-hudshot", "-hudtest", "-testhud", "-audiolog", "-audiorec", "-audioenv", "-audiohorn",
            "-view", "-drive",
        };

        /// <summary>True when the command line asks for a self-test drive (and not for -titleshot).</summary>
        public static bool SelfTestDrive()
        {
            var args = System.Environment.GetCommandLineArgs();
            if (System.Array.IndexOf(args, "-titleshot") >= 0) return false;
            foreach (var f in DriveFlags) if (System.Array.IndexOf(args, f) >= 0) return true;
            return false;
        }

        private IEnumerator Start()
        {
            Application.targetFrameRate = 60;
            Screen.sleepTimeout = SleepTimeout.NeverSleep;

            // Back from a drive: the boot work is done, just show the title
            if (GameManager.Instance != null && GameManager.Instance.Booted)
            {
                GameManager.Instance.GoToTitle();
                yield break;
            }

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

            GameManager.Instance.Booted = true;
            bool selfTest = SelfTestDrive();
            GameManager.Instance.State.screen = GameScreen.Loading; // the splash: the loading card, no title yet

            // Show splash for minimum duration
            yield return new WaitForSeconds(minSplashDuration);

            // Go to title screen, or (self-tests) straight into a drive
            GameManager.Instance.GoToTitle();
            if (!selfTest) yield break;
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
                // the self-tests always drive the WAP-7 + red LHB rake they were written for (settings not saved)
                GameManager.Instance.State.settings.locomotive = "wap7";
                GameManager.Instance.State.settings.coachLivery = "red";
                for (int i = 0; i < args.Length - 1; i++)   // "-rake duronto": test another coach set
                    if (args[i] == "-rake") GameManager.Instance.State.settings.coachLivery = args[i + 1];
                GameManager.Instance.StartQuickPlay(routeId, null, null);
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
