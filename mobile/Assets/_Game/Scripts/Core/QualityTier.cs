// QualityTier — auto-detect and apply quality settings based on the GPU.
//
// Each tier is one quality level in ProjectSettings/QualitySettings.asset, found BY NAME ("Low", "Medium",
// "High"), and each level carries its own URP asset (Assets/Settings/URP_Low|Medium|High.asset):
//   Low     MSAA off, no shadows, render scale 0.7, half-resolution textures (mobile CLAUDE.md §8.1: Shadows Off)
//   Medium  MSAA 2x, hard main-light shadows to 80 m (1 cascade, 1024 map), render scale 0.85, anisotropic 2x
//   High    MSAA 4x, soft shadows to 150 m (2 cascades, 2048 map; the web's High shadow box reaches ~140 m
//           ahead of the camera), render scale 1.0, anisotropic 4-8x
// The render scale lives in the URP asset (not Screen.SetResolution, which shrank the screen again on every
// call), so Apply can be called any number of times (boot, settings, ThermalManager) without drifting.
//
// Self-tests / dev: "-quality low|medium|high" on the command line forces the tier: Detect returns it and
// Apply keeps it whatever the saved setting asks for; ThermalManager then leaves the tier alone.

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

        public static Tier Detect()
        {
            if (Forced.HasValue)
            {
                Current = Forced.Value;
                return Current;
            }

            string gpu = SystemInfo.graphicsDeviceName.ToLowerInvariant();
            int vram = SystemInfo.graphicsMemorySize;

            // Apple A-series / M-series
            if (gpu.Contains("apple"))
            {
                Current = Tier.High;
                return Current;
            }

            // High-end Adreno (600+) or Mali G-series with decent VRAM
            if ((gpu.Contains("adreno") && (gpu.Contains("7") || gpu.Contains("6"))) ||
                (gpu.Contains("mali-g7") || gpu.Contains("mali-g6")))
            {
                Current = vram >= 4096 ? Tier.High : Tier.Medium;
                return Current;
            }

            // Budget Mali or old Adreno
            if (gpu.Contains("mali") || gpu.Contains("adreno"))
            {
                Current = vram >= 2048 ? Tier.Medium : Tier.Low;
                return Current;
            }

            // Fallback: use VRAM as a rough proxy
            if (vram >= 4096) Current = Tier.High;
            else if (vram >= 2048) Current = Tier.Medium;
            else Current = Tier.Low;

            return Current;
        }

        public static string LevelName(Tier tier) => tier switch
        {
            Tier.Low => "Low",
            Tier.High => "High",
            _ => "Medium",
        };

        public static void Apply(Tier tier)
        {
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
                Debug.Log($"[Quality] tier {tier}: level {QualitySettings.names[level]}, URP {urp.name}, MSAA {urp.msaaSampleCount}x, " +
                          $"render scale {urp.renderScale:0.##}, shadows {(urp.supportsMainLightShadows ? $"{urp.shadowDistance:0} m, {urp.shadowCascadeCount} cascade(s), {urp.mainLightShadowmapResolution} map, soft {urp.supportsSoftShadows}" : "off")}, " +
                          $"aniso {QualitySettings.anisotropicFiltering}");
            else
                Debug.Log($"[Quality] tier {tier}: level {QualitySettings.names[level]} (no URP asset on the level)");
        }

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
