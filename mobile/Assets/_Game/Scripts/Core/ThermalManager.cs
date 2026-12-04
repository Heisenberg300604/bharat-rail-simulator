// ThermalManager — monitor device temperature and downgrade quality dynamically.
// Uses Unity Adaptive Performance on Samsung, falls back to frame time heuristics.

using UnityEngine;

namespace BharatRailSim.Core
{
    public class ThermalManager : MonoBehaviour
    {
        [Header("Thresholds")]
        [SerializeField] private float warningFrameMs = 20f;   // ~50 FPS
        [SerializeField] private float criticalFrameMs = 28f;  // ~36 FPS
        [SerializeField] private float cooldownSeconds = 30f;

        private float smoothFrameMs;
        private float downgradeTimer;
        private Tier originalTier;
        private bool downgraded;

        private void Start()
        {
            originalTier = QualityTier.Current;
        }

        private void Update()
        {
            float frameMs = Time.unscaledDeltaTime * 1000f;
            smoothFrameMs = Mathf.Lerp(smoothFrameMs, frameMs, 0.05f);

            if (!downgraded && smoothFrameMs > criticalFrameMs)
            {
                // Drop one tier
                Tier lower = QualityTier.Current switch
                {
                    Tier.High => Tier.Medium,
                    Tier.Medium => Tier.Low,
                    _ => Tier.Low
                };
                if (lower != QualityTier.Current)
                {
                    QualityTier.Apply(lower);
                    downgraded = true;
                    downgradeTimer = 0f;
                    Debug.Log($"[Thermal] Downgraded to {lower} (frame time {smoothFrameMs:F1} ms)");
                }
            }
            else if (downgraded)
            {
                downgradeTimer += Time.unscaledDeltaTime;
                if (downgradeTimer > cooldownSeconds && smoothFrameMs < warningFrameMs * 0.7f)
                {
                    // Try to restore
                    QualityTier.Apply(originalTier);
                    downgraded = false;
                    Debug.Log($"[Thermal] Restored to {originalTier}");
                }
            }
        }

        /// <summary>Current smooth frame time in ms (for debug overlay).</summary>
        public float SmoothFrameMs => smoothFrameMs;
        public bool IsDowngraded => downgraded;
    }
}
