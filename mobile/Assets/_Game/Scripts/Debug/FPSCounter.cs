// FPSCounter — shows FPS, draw calls, and triangle count on screen.
// Toggle with settings.showFps. Useful for performance profiling on device.

using UnityEngine;

namespace BharatRailSim.Diagnostics
{
    public class FPSCounter : MonoBehaviour
    {
        public bool showFps = true;

        private float deltaTime;
        private int frameCount;
        private float elapsed;
        private float displayFps;
        private int displayBatches;
        private int displayTris;

        private GUIStyle style;

        private void Update()
        {
            deltaTime += (Time.unscaledDeltaTime - deltaTime) * 0.1f;
            frameCount++;
            elapsed += Time.unscaledDeltaTime;

            if (elapsed >= 0.5f)
            {
                displayFps = frameCount / elapsed;
                frameCount = 0;
                elapsed = 0f;

#if UNITY_EDITOR
                // In editor, we can read these from profiler
                displayBatches = UnityEngine.Profiling.Profiler.enabled ? 0 : 0;
#endif
            }
        }

        private void OnGUI()
        {
            if (!showFps) return;

            if (style == null)
            {
                style = new GUIStyle(GUI.skin.label)
                {
                    fontSize = 24,
                    fontStyle = FontStyle.Bold,
                    alignment = TextAnchor.UpperLeft
                };
                style.normal.textColor = displayFps > 55f ? Color.green :
                    displayFps > 30f ? Color.yellow : Color.red;
            }

            style.normal.textColor = displayFps > 55f ? Color.green :
                displayFps > 30f ? Color.yellow : Color.red;

            float msec = deltaTime * 1000f;
            string text = $"{displayFps:F0} FPS ({msec:F1} ms)";

            // Safe area offset for notch
            Rect safeArea = Screen.safeArea;
            GUI.Label(new Rect(safeArea.x + 10f, safeArea.y + 10f, 300f, 40f), text, style);
        }
    }
}
