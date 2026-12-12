// QualityTier — auto-detect and apply quality settings based on the GPU.
//
// Each tier is one quality level in ProjectSettings/QualitySettings.asset, found BY NAME ("Low", "Medium",
// "High"), and each level carries its own URP asset (Assets/Settings/URP_Low|Medium|High.asset):
//   Low     MSAA off, no shadows, render scale 0.7, half-resolution textures (mobile CLAUDE.md §8.1: Shadows Off)
//   Medium  MSAA 2x, hard main-light shadows to 80 m (1 cascade, 1024 map), render scale 0.85, anisotropic 2x
//   High    MSAA 4x, soft shadows to 150 m (2 cascades, 2048 map; the web's High shadow box reaches ~140 m
//           ahead of the camera), render scale 1.0, anisotropic 4-8x
// The render scale lives in the URP asset (not Screen.SetResolution, which shrank the screen again on every
// call), so Apply can be called any number of times (boot, settings, AdaptiveQuality) without drifting.
//
// The starting tier comes from Classify (GPU name -> tier, see its table); unknown GPUs start on Medium.
// Core/AdaptiveQuality.cs then owns tier AND render scale while driving (Quality: Auto) and is the only code
// that calls Apply with a render scale.
//
// Self-tests / dev: "-quality low|medium|high" on the command line forces the tier: Detect returns it and
// Apply keeps it whatever the saved setting asks for; AdaptiveQuality then leaves the tier alone.

using UnityEngine;

namespace BharatRailSim.Core
{
    public enum Tier { Low, Medium, High }

    public static class QualityTier
    {
        public static Tier Current { get; private set; } = Tier.Medium;

        private static bool argsRead;
        private static Tier? forced;

        /// <summary>The tier given with "-quality low|medium|high", or null.</summary>
        public static Tier? Forced
        {
            get
            {
                if (!argsRead)
                {
                    argsRead = true;
                    var args = System.Environment.GetCommandLineArgs();
                    for (int i = 0; i < args.Length - 1; i++)
                    {
                        if (args[i] != "-quality") continue;
                        switch (args[i + 1].ToLowerInvariant())
                        {
                            case "low": forced = Tier.Low; break;
                            case "medium": forced = Tier.Medium; break;
                            case "high": forced = Tier.High; break;
                        }
                    }
                }
                return forced;
            }
        }

        public static bool IsForced => Forced.HasValue;

        /// <summary>The reason Detect gave for its tier (logged at boot, shown nowhere else).</summary>
        public static string DetectReason { get; private set; } = "";

        public static Tier Detect()
        {
            if (Forced.HasValue)
            {
                Current = Forced.Value;
                DetectReason = "-quality on the command line";
                return Current;
            }
            Current = Classify(SystemInfo.graphicsDeviceName, SystemInfo.systemMemorySize, out string why);
            DetectReason = why;
            Debug.Log($"[Quality] detect: GPU \"{SystemInfo.graphicsDeviceName}\", RAM {SystemInfo.systemMemorySize} MB, " +
                      $"model {SystemInfo.deviceModel} -> {Current} ({why})");
            return Current;
        }

        /// <summary>
        /// The starting tier for a GPU name (SystemInfo.graphicsDeviceName) and RAM in MB. Pure (unit-tested).
        /// Only GPUs that are clearly flagship start on High; anything unknown or in between starts on Medium
        /// (adaptive quality steps up later if the phone has headroom). VRAM is not used: Android reports shared
        /// memory there, so it said nothing about the GPU (the old rule put a Mali-G68 phone on High).
        ///   Adreno 740+ and 8xx (x >= 20)          High    (8 Gen 2 / 8 Gen 3 / 8 Elite)
        ///   Adreno 615-739, 810                    Medium  (7-series, 6-series mid and old flagships)
        ///   Adreno <= 614 (610/612/613, 5xx, 4xx)  Low
        ///   Immortalis-G715/G720/G925 ...          High    (Dimensity 9200+)
        ///   Mali-G610/G615/G710/G715/G720/G725, G68/G77/G78   Medium
        ///   Mali-G57 MC4+ / G76 MC10+              Medium; fewer cores Low; Mali-G68 MC1-2 Low
        ///   other Mali (G52/G51/G31/G71/G72, T-series)        Low
        ///   Xclipse 940+ (Exynos 2400/2500)        High;  Xclipse 920 (Exynos 2200, runs hot) and 5xx (Exynos 1480/1580) Medium
        ///   PowerVR (GE8320, BXM ...)               Low
        ///   Apple A14+ / M-series                   High;  older Apple Medium
        ///   anything else                           Medium
        /// RAM below 3 GB caps the tier at Low, below 5 GB at Medium.
        /// </summary>
        public static Tier Classify(string gpuName, int systemMemoryMB, out string reason)
        {
            string gpu = (gpuName ?? "").ToLowerInvariant();
            Tier t;
            if (gpu.Contains("adreno"))
            {
                int n = NumberAfter(gpu, "adreno");
                if (n < 0) { t = Tier.Medium; reason = "Adreno, model unknown"; }
                else if (n >= 740 && n < 800 || n >= 820 && n < 900) { t = Tier.High; reason = $"Adreno {n}: flagship"; }
                else if (n >= 615) { t = Tier.Medium; reason = $"Adreno {n}: mid-range"; }
                else { t = Tier.Low; reason = $"Adreno {n}: budget"; }
            }
            else if (gpu.Contains("immortalis"))
            {
                t = Tier.High; reason = "Immortalis: flagship Arm GPU";
            }
            else if (gpu.Contains("mali"))
            {
                int n = NumberAfter(gpu, "mali-g");
                int cores = Cores(gpu);
                if (n < 0) { t = Tier.Low; reason = "Mali T-series or unknown Mali: budget"; }
                else if (n == 68 && cores > 0 && cores <= 2) { t = Tier.Low; reason = $"Mali-G68 {cores} cores (Exynos 1330 class)"; }
                else if (n >= 600 || n == 68 || n == 77 || n == 78) { t = Tier.Medium; reason = $"Mali-G{n}: mid-range"; }
                else if (n == 57) { t = cores >= 4 ? Tier.Medium : Tier.Low; reason = $"Mali-G57 {(cores > 0 ? cores + " cores" : "cores unknown")}"; }
                else if (n == 76) { t = cores >= 10 ? Tier.Medium : Tier.Low; reason = $"Mali-G76 {(cores > 0 ? cores + " cores" : "cores unknown")}"; }
                else { t = Tier.Low; reason = $"Mali-G{n}: budget"; }
            }
            else if (gpu.Contains("xclipse"))
            {
                int n = NumberAfter(gpu, "xclipse");
                if (n >= 940) { t = Tier.High; reason = $"Xclipse {n}: Exynos flagship"; }
                else if (n >= 900) { t = Tier.Medium; reason = $"Xclipse {n}: Exynos 2200, runs hot"; }
                else { t = Tier.Medium; reason = n > 0 ? $"Xclipse {n}: mid-range Exynos" : "Xclipse, model unknown"; }
            }
            else if (gpu.Contains("powervr"))
            {
                t = Tier.Low; reason = "PowerVR: budget";
            }
            else if (gpu.Contains("apple"))
            {
                int a = NumberAfter(gpu, "apple a");
                if (gpu.Contains("apple m") || a >= 14) { t = Tier.High; reason = "Apple A14+/M-series"; }
                else { t = Tier.Medium; reason = "older Apple GPU"; }
            }
            else
            {
                t = Tier.Medium; reason = "unknown GPU: safe default";
            }

            if (systemMemoryMB > 0 && systemMemoryMB < 3000 && t > Tier.Low) { t = Tier.Low; reason += $"; RAM {systemMemoryMB} MB caps at Low"; }
            else if (systemMemoryMB > 0 && systemMemoryMB < 5000 && t > Tier.Medium) { t = Tier.Medium; reason += $"; RAM {systemMemoryMB} MB caps at Medium"; }
            return t;
        }

        /// <summary>The first whole number after `key` in s ("adreno (tm) 740" -> 740), or -1.</summary>
        private static int NumberAfter(string s, string key)
        {
            int i = s.IndexOf(key, System.StringComparison.Ordinal);
            if (i < 0) return -1;
            i += key.Length;
            int skipped = 0;
            while (i < s.Length && !char.IsDigit(s[i]))
            {
                if (++skipped > 8) return -1;   // "adreno (tm) 740": a few characters between name and number
                i++;
            }
            int n = 0, digits = 0;
            while (i < s.Length && char.IsDigit(s[i]) && digits < 5) { n = n * 10 + (s[i] - '0'); i++; digits++; }
            return digits > 0 ? n : -1;
        }

        /// <summary>Shader core count from "mc4" / "mp14" in a Mali name, or 0.</summary>
        private static int Cores(string s)
        {
            foreach (var key in new[] { " mc", " mp", "-mc", "-mp" })
            {
                int i = s.IndexOf(key, System.StringComparison.Ordinal);
                if (i < 0) continue;
                int n = NumberAfter(s.Substring(i), key.Trim());
                if (n > 0) return n;
            }
            return 0;
        }

        public static string LevelName(Tier tier) => tier switch
        {
            Tier.Low => "Low",
            Tier.High => "High",
            _ => "Medium",
        };

        /// <summary>The render scale in use now (the URP asset's, set by Apply).</summary>
        public static float RenderScale { get; private set; } = 1f;

        /// <summary>Raised after Apply changed the tier or the render scale (live world settings follow it).</summary>
        public static event System.Action Changed;

        /// <summary>Each tier's own render scale (the value saved in Settings/URP_<tier>.asset).</summary>
        public static float DefaultScale(Tier tier) => tier switch { Tier.Low => 0.7f, Tier.High => 1f, _ => 0.85f };

        private static readonly System.Collections.Generic.Dictionary<UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset, float> savedScale = new();

        /// <summary>
        /// Switch to a tier (quality level by name: URP asset with its MSAA, shadows, HDR) at a render scale
        /// (below 0 = the tier's own, DefaultScale). Works live: the next frame renders with it. The render
        /// scale is written into the level's URP asset; AdaptiveQuality is the only caller that passes one.
        /// </summary>
        public static void Apply(Tier tier, float renderScale = -1f)
        {
            Tier before = Current;
            float scaleBefore = RenderScale;
            if (Forced.HasValue && tier != Forced.Value)
            {
                Debug.Log($"[Quality] -quality {Forced.Value} kept (asked for {tier})");
                tier = Forced.Value;
            }
            Current = tier;

            string name = LevelName(tier);
            int level = System.Array.IndexOf(QualitySettings.names, name);
            if (level < 0)
            {
                // a QualitySettings.asset without the three named levels: fall back to the order
                level = Mathf.Clamp((int)tier, 0, QualitySettings.names.Length - 1);
                Debug.LogWarning($"[Quality] no quality level named {name}; using level {level} ({QualitySettings.names[level]})");
            }
            if (QualitySettings.GetQualityLevel() != level)
                QualitySettings.SetQualityLevel(level, true);

            // Anisotropic filtering: forced on for every mipmapped texture (ground, ballast, platforms, coach
            // sides, scenery atlas) on Medium/High, off on Low. Limits are (forced minimum, global maximum).
            switch (tier)
            {
                case Tier.Low:
                    QualitySettings.anisotropicFiltering = AnisotropicFiltering.Disable;
                    break;
                case Tier.Medium:
                    QualitySettings.anisotropicFiltering = AnisotropicFiltering.ForceEnable;
                    Texture.SetGlobalAnisotropicFilteringLimits(2, 2);
                    break;
                default:
                    QualitySettings.anisotropicFiltering = AnisotropicFiltering.ForceEnable;
                    Texture.SetGlobalAnisotropicFilteringLimits(4, 8);
                    break;
            }

            var urp = QualitySettings.renderPipeline as UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset;
            if (urp != null)
            {
                if (!savedScale.ContainsKey(urp))
                {
                    savedScale[urp] = urp.renderScale;
                    if (savedScale.Count == 1) Application.quitting += RestoreAssets;
                }
                float scale = renderScale > 0f ? renderScale : savedScale[urp];
                if (Mathf.Abs(urp.renderScale - scale) > 0.001f) urp.renderScale = scale;
                RenderScale = urp.renderScale;
            }
            else RenderScale = renderScale > 0f ? renderScale : 1f;
            if (urp != null)
                Debug.Log($"[Quality] tier {tier}: level {QualitySettings.names[level]}, URP {urp.name}, MSAA {urp.msaaSampleCount}x, " +
                          $"render scale {urp.renderScale:0.##}, shadows {(urp.supportsMainLightShadows ? $"{urp.shadowDistance:0} m, {urp.shadowCascadeCount} cascade(s), {urp.mainLightShadowmapResolution} map, soft {urp.supportsSoftShadows}" : "off")}, " +
                          $"aniso {QualitySettings.anisotropicFiltering}");
            else
                Debug.Log($"[Quality] tier {tier}: level {QualitySettings.names[level]} (no URP asset on the level)");
            if (before != Current || Mathf.Abs(scaleBefore - RenderScale) > 0.001f) Changed?.Invoke();
        }

        /// <summary>Put the URP assets' render scales back as saved (in the Editor a play session would otherwise
        /// leave AdaptiveQuality's scale in the asset file).</summary>
        private static void RestoreAssets()
        {
            foreach (var kv in savedScale)
                if (kv.Key != null) kv.Key.renderScale = kv.Value;
        }

        /// <summary>"High 85%" — tier and render scale, for the FPS readout and the settings.</summary>
        public static string Describe() => $"{LevelName(Current)} {Mathf.RoundToInt(RenderScale * 100f)}%";

        public static int MaxDrawCalls => Current switch
        {
            Tier.Low => 80,
            Tier.Medium => 150,
            Tier.High => 250,
            _ => 150
        };

        public static int MaxTriangles => Current switch
        {
            Tier.Low => 300_000,
            Tier.Medium => 800_000,
            Tier.High => 2_000_000,
            _ => 800_000
        };

        public static float ViewDistance => Current switch
        {
            Tier.Low => 800f,
            Tier.Medium => 1200f,
            Tier.High => 1500f,
            _ => 1200f
        };

        public static float SceneryDensity => Current switch
        {
            Tier.Low => 0.3f,
            Tier.Medium => 0.6f,
            Tier.High => 1.0f,
            _ => 0.6f
        };
    }
}
