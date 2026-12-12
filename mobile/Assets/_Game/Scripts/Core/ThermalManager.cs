// ThermalManager — kept as a read-only monitor so the Boot scene's (unassigned) prefab field still resolves.
// It no longer changes quality: Core/AdaptiveQuality.cs is the ONE owner of the tier and the render scale.
// A phone that heats up and throttles shows it as longer frame times, which AdaptiveQuality measures while
// driving and answers by stepping the render scale, then the tier, down (rules in Core/FrameRateGovernor.cs).
// (Unity Adaptive Performance's Samsung thermal provider is not installed; if it is added later, its warnings
// should feed AdaptiveQuality, not change the tier here.)

using UnityEngine;

namespace BharatRailSim.Core
{
    public class ThermalManager : MonoBehaviour
    {
        /// <summary>Median frame time of the last measured second while driving (ms), -1 if none.</summary>
        public float SmoothFrameMs => AdaptiveQuality.LastChunkMs;
        /// <summary>True when Auto has stepped below the detected tier's own level.</summary>
        public bool IsDowngraded => AdaptiveQuality.IsAuto && QualityTier.RenderScale < QualityTier.DefaultScale(QualityTier.Current) - 0.01f;
    }
}
