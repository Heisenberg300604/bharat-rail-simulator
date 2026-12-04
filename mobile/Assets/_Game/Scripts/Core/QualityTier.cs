// QualityTier — auto-detect and apply quality settings based on the GPU.
// Reads configs/quality-tiers.json at startup.

using UnityEngine;

namespace BharatRailSim.Core
{
    public enum Tier { Low, Medium, High }

    public static class QualityTier
    {
        public static Tier Current { get; private set; } = Tier.Medium;

        public static Tier Detect()
        {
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

        public static void Apply(Tier tier)
        {
            Current = tier;
            int level = tier switch
            {
                Tier.Low => 0,
                Tier.Medium => 1,
                Tier.High => 2,
                _ => 1
            };
            QualitySettings.SetQualityLevel(level, true);

            // Resolution scaling
            float dpr = tier switch
            {
                Tier.Low => 0.7f,
                Tier.Medium => 0.85f,
                Tier.High => 1.0f,
                _ => 0.85f
            };
            // Apply via dynamic resolution if available, or manual render scale
            Screen.SetResolution(
                Mathf.RoundToInt(Screen.width * dpr),
                Mathf.RoundToInt(Screen.height * dpr),
                Screen.fullScreenMode);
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
