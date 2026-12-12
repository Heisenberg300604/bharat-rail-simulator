// AmbientGlobals — hands Unity's trilight ambient colours to the BharatRail/* shaders as global vectors
// (_BharatAmbSky / _BharatAmbEquator / _BharatAmbGround, w = 1), so they light each normal with exactly
// n.y > 0 ? lerp(equator, sky, n.y) : lerp(equator, ground, -n.y) (Shaders/BharatRailLighting.hlsl) instead of the
// L0+L1 part of the ambient probe (unity_SHAr/g/b), which is only an approximation of that gradient.
//
// Measured (2026-12-12, net-ndls-agc, Low tier, no shadows): the shaded coach side is pixel-identical with the probe
// and with these globals (upper grey band 104 vs sunlit 145 = 0.72; lower band 0.65), so the GPU probe already
// followed the trilight. Note RenderSettings.ambientProbe READ from script is stale at runtime (the scene's saved
// probe, ~0.4x) — don't use it to judge the lighting. Sides that look much darker on Medium/High are in a real
// shadow (canopy/FOB/neighbouring train with the sun ~14° up), not lacking ambient.
//
// No caller needed: it installs itself at startup (a hidden DontDestroyOnLoad object) and every LateUpdate (after
// World/Atmosphere.ApplyLights ran in Update) compares the three RenderSettings colours with what it last pushed —
// three colour compares per frame, three SetGlobalVector calls only when the light changes. Ambient modes other
// than Trilight/Flat set w = 0 and the shaders fall back to the probe.

using UnityEngine;
using UnityEngine.Rendering;

namespace BharatRailSim.Core
{
    public static class AmbientGlobals
    {
        private static readonly int SkyId = Shader.PropertyToID("_BharatAmbSky");
        private static readonly int EquatorId = Shader.PropertyToID("_BharatAmbEquator");
        private static readonly int GroundId = Shader.PropertyToID("_BharatAmbGround");

        private static Color sky, equator, ground;
        private static AmbientMode mode;
        private static ColorSpace space;
        private static bool pushed;

        /// <summary>How many times the globals were written (diagnostics, logged by GfxStats).</summary>
        public static int Pushes { get; private set; }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        private static void Install()
        {
            pushed = false;
            var go = new GameObject("AmbientGlobals") { hideFlags = HideFlags.HideAndDontSave };
            Object.DontDestroyOnLoad(go);
            go.AddComponent<Pusher>();
        }

        private sealed class Pusher : MonoBehaviour
        {
            private void LateUpdate() => Push(false);
        }

        /// <summary>Push the current RenderSettings ambient to the shaders (force: even if unchanged).</summary>
        public static void Push(bool force)
        {
            Color s = RenderSettings.ambientSkyColor, e = RenderSettings.ambientEquatorColor, g = RenderSettings.ambientGroundColor;
            AmbientMode m = RenderSettings.ambientMode;
            ColorSpace cs = QualitySettings.activeColorSpace;
            if (!force && pushed && s == sky && e == equator && g == ground && m == mode && cs == space) return;
            sky = s; equator = e; ground = g; mode = m; space = cs; pushed = true;
            Pushes++;

            float w = 1f;
            if (m == AmbientMode.Flat) { e = s; g = s; }               // Flat: one colour (ambientLight = ambientSkyColor)
            else if (m != AmbientMode.Trilight) w = 0f;                 // Skybox/Custom: let the shaders use the probe
            if (cs == ColorSpace.Linear) { s = s.linear; e = e.linear; g = g.linear; }
            Shader.SetGlobalVector(SkyId, new Vector4(s.r, s.g, s.b, w));
            Shader.SetGlobalVector(EquatorId, new Vector4(e.r, e.g, e.b, w));
            Shader.SetGlobalVector(GroundId, new Vector4(g.r, g.g, g.b, w));
        }
    }
}
