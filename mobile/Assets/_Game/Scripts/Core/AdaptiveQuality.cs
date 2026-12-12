// AdaptiveQuality — the ONE owner of the graphics tier and render scale at runtime.
//
//   settings.quality "auto" (default): starts on the level remembered for this device (PlayerPrefs
//       "brs-gfx-auto", keyed by device model + GPU) or else on QualityTier.Detect's tier, then lets
//       FrameRateGovernor (pure, unit-tested; rules and numbers there) step the render scale and the tier down
//       when driving is slow and, carefully, back up. Every change is applied live (QualityTier.Apply swaps the
//       quality level = URP asset with MSAA/shadows/HDR, and sets the render scale) and remembered.
//   "low" / "medium" / "high": that tier at its own render scale, nothing adapts.
//   "-quality <tier>" on the command line: pinned, nothing adapts (self-tests).
//
// Measured only while driving with the world built (GameScreen.Driving, DrivingScene.WorldReady, time running);
// loading, pause, photo mode, menus and the title are not. Work time (GPU/CPU without the vsync wait) comes
// from FrameTimingManager when the player has Frame Timing Stats on; otherwise only frame time is used.
//
// Live vs next leg: URP asset (MSAA, shadows, HDR, render scale), anisotropic filtering and the model LODs /
// sleeper distance (DrivingScene listens to QualityTier.Changed) change at once. Fog/view distance, scenery
// density and the rain drop count are built with the world and follow the new tier from the next leg.
//
// Self-test flags (dev/test builds):
//   -fakeframems <ms>  add a fake GPU cost per frame (a sleep) of ms x (render scale)^2 x tier weight
//                      (High 1, Medium 0.7, Low 0.45), so a lower level really gets faster
//   -fakeframesfor <s> the fake cost stops after s seconds of driving (a phone cooling down: shows the step up)
//   -aqshots           with -autodrive <dir>: save <dir>/aq-<n>-<Tier>-<scale>.png 2.5 s after every change
//   -aqfresh           ignore the remembered level (start from Detect)
//   -showfps           show the FPS readout for this run (not saved)

using UnityEngine;

namespace BharatRailSim.Core
{
    public class AdaptiveQuality : MonoBehaviour
    {
        public static AdaptiveQuality Instance { get; private set; }

        private const string PrefsKey = "brs-gfx-auto";

        [System.Serializable]
        private class Saved { public string device; public int level = -1; }

        private FrameRateGovernor governor;
        private bool auto;
        private bool measuring;
        private float fakeMs, fakeFor = -1f, drivenT;
        private string shotDir;
        private float shotAt = -1f;
        private int shotN;
        private readonly FrameTiming[] timing = new FrameTiming[1];
        private bool timingChecked, timingOn;

        /// <summary>True while Auto adapts (not a manual tier, not -quality).</summary>
        public static bool IsAuto => Instance != null && Instance.auto;
        /// <summary>Median frame time of the last measured second (ms), -1 if none.</summary>
        public static float LastChunkMs => Instance != null && Instance.governor != null ? Instance.governor.LastChunkMs : -1f;

        /// <summary>Boot: create the controller and apply the starting quality for settings.quality.</summary>
        public static void Boot(string quality)
        {
            if (Instance == null)
            {
                var go = new GameObject("AdaptiveQuality");
                DontDestroyOnLoad(go);
                Instance = go.AddComponent<AdaptiveQuality>();
                Instance.ReadArgs();
            }
            Instance.SetMode(quality);
        }

        /// <summary>The player picked a quality in Settings (applies now).</summary>
        public static void SetQuality(string quality)
        {
            if (Instance == null) Boot(quality);
            else Instance.SetMode(quality);
        }

        private void ReadArgs()
        {
            var args = System.Environment.GetCommandLineArgs();
            var ci = System.Globalization.CultureInfo.InvariantCulture;
            string autoDir = null;
            bool shots = false;
            for (int i = 0; i < args.Length; i++)
            {
                string next = i + 1 < args.Length ? args[i + 1] : null;
                switch (args[i])
                {
                    case "-fakeframems": float.TryParse(next, System.Globalization.NumberStyles.Float, ci, out fakeMs); break;
                    case "-fakeframesfor": float.TryParse(next, System.Globalization.NumberStyles.Float, ci, out fakeFor); break;
                    case "-autodrive": autoDir = next; break;
                    case "-aqshots": shots = true; break;
                    case "-aqfresh": PlayerPrefs.DeleteKey(PrefsKey); break;
                }
            }
            if (shots && autoDir != null) shotDir = autoDir;
            if (fakeMs > 0f) Debug.Log($"[AdaptiveQuality] -fakeframems {fakeMs:0.#}: fake GPU cost on");
        }

        private void SetMode(string quality)
        {
            if (QualityTier.IsForced)
            {
                auto = false;
                QualityTier.Detect();
                QualityTier.Apply(QualityTier.Forced.Value);
                Debug.Log($"[AdaptiveQuality] -quality {QualityTier.Forced.Value}: pinned, not adapting");
                return;
            }
            switch (quality)
            {
                case "low": Manual(Tier.Low); return;
                case "medium": Manual(Tier.Medium); return;
                case "high": Manual(Tier.High); return;
            }

            auto = true;
            Tier detected = QualityTier.Detect();
            int start = FrameRateGovernor.StartLevel(detected);
            var saved = LoadSaved();
            string from = $"detected {detected}";
            if (saved != null) { start = saved.level; from = "remembered for this device"; }
            governor = new FrameRateGovernor(start, new FrameRateGovernor.Config { targetFps = TargetFps() });
            ApplyLevel();
            Debug.Log($"[AdaptiveQuality] Auto: start {governor.Current} (level {governor.LevelIndex}, {from}), " +
                      $"budget {governor.config.BudgetMs:0.0} ms, slow > {governor.config.SlowMs:0.0} ms, good <= {governor.config.OkMs:0.0} ms");
        }

        private void Manual(Tier tier)
        {
            auto = false;
            governor = null;
            QualityTier.Detect(); // for the log and the "picked for this phone" line
            QualityTier.Apply(tier);
            Debug.Log($"[AdaptiveQuality] manual {tier}: not adapting");
        }

        private static float TargetFps()
        {
            int t = Application.targetFrameRate;
            return t > 0 ? t : 60f;
        }

        private void ApplyLevel()
        {
            var l = governor.Current;
            QualityTier.Apply(l.tier, l.scale);
        }

        private static string DeviceKey() => SystemInfo.deviceModel + "|" + SystemInfo.graphicsDeviceName;

        private static Saved LoadSaved()
        {
            string json = PlayerPrefs.GetString(PrefsKey, "");
            if (string.IsNullOrEmpty(json)) return null;
            try
            {
                var s = JsonUtility.FromJson<Saved>(json);
                if (s == null || s.device != DeviceKey() || s.level < 0 || s.level >= FrameRateGovernor.Ladder.Length) return null;
                return s;
            }
            catch { return null; }
        }

        private void Save()
        {
            PlayerPrefs.SetString(PrefsKey, JsonUtility.ToJson(new Saved { device = DeviceKey(), level = governor.LevelIndex }));
            PlayerPrefs.Save();
        }

        private void Start()
        {
            foreach (var a in System.Environment.GetCommandLineArgs())
                if (a == "-showfps" && GameManager.Instance != null) GameManager.Instance.State.settings.showFps = true;
        }

        private void Update()
        {
            var gm = GameManager.Instance;
            bool driving = gm != null && gm.State.screen == GameScreen.Driving && DrivingScene.WorldReady && Time.timeScale > 0f;

            // the fake cost is a GPU stand-in: it applies whenever a frame is drawn, measured or not
            if (driving) drivenT += Time.unscaledDeltaTime;
            if (fakeMs > 0f && driving && (fakeFor < 0f || drivenT < fakeFor))
            {
                float w = QualityTier.Current switch { Tier.High => 1f, Tier.Medium => 0.7f, _ => 0.45f };
                float ms = fakeMs * QualityTier.RenderScale * QualityTier.RenderScale * w;
                System.Threading.Thread.Sleep(Mathf.RoundToInt(ms));
            }

            if (shotAt > 0f && Time.unscaledTime >= shotAt) { shotAt = -1f; Shot(); }

            if (!auto || governor == null) return;
            if (!driving)
            {
                if (measuring) { measuring = false; governor.Interrupt(); }
                return;
            }
            measuring = true;

            float frameMs = Time.unscaledDeltaTime * 1000f;
            var change = governor.Push(frameMs, WorkMs());
            if (change == FrameRateGovernor.Change.None) return;

            ApplyLevel();
            Save();
            Debug.Log($"[AdaptiveQuality] step {(change == FrameRateGovernor.Change.Down ? "DOWN" : "UP")} to {governor.Current} " +
                      $"(level {governor.LevelIndex}): {governor.LastReason}" +
                      (change == FrameRateGovernor.Change.Down ? $"; failures here {governor.Failures(governor.LevelIndex + 1)}" : "") +
                      "; fog/view distance and scenery density follow from the next leg");
            if (shotDir != null) shotAt = Time.unscaledTime + 2.5f;
        }

        /// <summary>Work time of the last frame (GPU, or CPU main/render thread without the present wait), -1 unknown.</summary>
        private float WorkMs()
        {
            if (!timingChecked)
            {
                timingChecked = true;
                timingOn = FrameTimingManager.IsFeatureEnabled();
                Debug.Log($"[AdaptiveQuality] frame timing stats {(timingOn ? "on: work time used for headroom" : "off: frame time only")}");
            }
            if (!timingOn) return -1f;
            FrameTimingManager.CaptureFrameTimings();
            if (FrameTimingManager.GetLatestTimings(1, timing) < 1) return -1f;
            var t = timing[0];
            if (t.gpuFrameTime <= 0.0) return -1f;
            double cpu = System.Math.Max(t.cpuMainThreadFrameTime - t.cpuMainThreadPresentWaitTime, t.cpuRenderThreadFrameTime);
            return (float)System.Math.Max(t.gpuFrameTime, cpu);
        }

        /// <summary>-aqshots: the main camera at the current level into a 1280x720 PNG (URP renders at the level's
        /// render scale and upscales into it, with the tier's MSAA).</summary>
        private void Shot()
        {
            var cam = Camera.main;
            if (cam == null || shotDir == null) return;
            var urp = QualitySettings.renderPipeline as UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset;
            var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32) { antiAliasing = urp != null ? Mathf.Max(1, urp.msaaSampleCount) : 1 };
            rt.Create();
            var prevTarget = cam.targetTexture;
            cam.targetTexture = rt;
            cam.Render();
            cam.targetTexture = prevTarget;
            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            var tex = new Texture2D(1280, 720, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, 1280, 720), 0, 0);
            tex.Apply();
            RenderTexture.active = prev;
            var l = FrameRateGovernor.Ladder[governor != null ? governor.LevelIndex : 0];
            string file = System.IO.Path.Combine(shotDir, $"aq-{++shotN}-{QualityTier.Current}-{Mathf.RoundToInt(QualityTier.RenderScale * 100)}.png");
            System.IO.File.WriteAllBytes(file, tex.EncodeToPNG());
            Destroy(tex);
            rt.Release();
            Destroy(rt);
            Debug.Log($"[AdaptiveQuality] shot {file} ({l})");
        }

        /// <summary>-aqshots: also one shot of the starting level once driving (called by the first measured frames).</summary>
        private void LateUpdate()
        {
            if (shotDir != null && shotN == 0 && shotAt < 0f && measuring) shotAt = Time.unscaledTime + 2.5f;
        }
    }
}
