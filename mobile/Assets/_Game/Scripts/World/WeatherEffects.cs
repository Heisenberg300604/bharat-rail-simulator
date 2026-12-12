// WeatherEffects — rain and lightning: the Unity side of web/src/game/components/Environment/Weather.jsx.
//
// Rain is ONE draw call of line segments (BharatRail/Rain, Shaders/Resources): each drop is a short streak
// whose position is computed in the vertex shader from time and the camera position, so the CPU does no
// per-drop work. Drop layout = the web's (seededRandom(5), golden-tested in TerrainWorldTests).
// Drops: 3,200 on Low, 6,000 on Medium, 9,000 on High (the web's counts) = 6,400–18,000 line vertices, drawn
// only while it rains and not inside a tunnel.
// Lightning (only in heavy rain, > 0.6): a bright double flash through Atmosphere (sun, ambient, sky), and
// the Thunder event a few seconds later for the audio side.
// Fog has no particles on the web either: it is the distance fog, driven by Atmosphere.

using System;
using UnityEngine;
using UnityEngine.Rendering;
using BharatRailSim.Core;

namespace BharatRailSim.World
{
    public class WeatherEffects : MonoBehaviour
    {
        public Atmosphere atmosphere;
        public Camera targetCamera;
        [Tooltip("True in cab / coach-interior views: no rain within 4.2 m of the camera (web uInner).")]
        public bool insideVehicle;

        /// <summary>Thunder for a lightning strike: (delay in seconds, volume 0…1). Web audioEngine.playThunder.</summary>
        public event Action<float, float> Thunder;

        private static readonly LinearRgb RainDay = LinearRgb.Hex("#c9d4e0");
        private static readonly LinearRgb RainNight = LinearRgb.Hex("#7d8796");

        private GameObject rainGo;
        private MeshRenderer rainRenderer;
        private Mesh rainMesh;
        private Material rainMat;
        private Vector3 lastCam, vel;
        private bool haveLast;
        private float nextStrike = 8f, strike = -1f;
        private int flashes;
        private int colourNight = -1;

        private static readonly int ColorId = Shader.PropertyToID("_Color");
        private static readonly int AmountId = Shader.PropertyToID("_Amount");
        private static readonly int InnerId = Shader.PropertyToID("_Inner");
        private static readonly int VelId = Shader.PropertyToID("_Vel");

        /// <summary>The web's drop counts by scenery density (1 / 0.7 / less).</summary>
        public static int DropCountFor(Tier tier)
        {
            switch (tier)
            {
                case Tier.High: return 9000;
                case Tier.Medium: return 6000;
                default: return 3200;
            }
        }

        /// <summary>Build the rain for this run. Call once after Atmosphere.Begin.</summary>
        public void Begin(Atmosphere atm, Camera cam, int dropCount)
        {
            atmosphere = atm;
            targetCamera = cam;
            nextStrike = 8f;
            strike = -1f;
            haveLast = false;
            vel = Vector3.zero;
            BuildRain(Mathf.Clamp(dropCount, 100, 30000));
        }

        private void BuildRain(int count)
        {
            if (rainGo != null) Destroy(rainGo);
            if (rainMesh != null) Destroy(rainMesh);
            rainGo = null;
            var shader = Resources.Load<Shader>("BharatRailRain");
            if (shader == null || !shader.isSupported)
            {
                Debug.LogWarning("[Weather] BharatRail/Rain shader missing or unsupported: no rain streaks (fog and light still change)");
                return;
            }
            if (rainMat == null) rainMat = new Material(shader) { name = "Rain" };

            float[] o = EnvironmentModel.RainOffsets(count);
            var verts = new Vector3[count * 2];
            var uvs = new Vector2[count * 2];
            var idx = new int[count * 2];
            for (int i = 0; i < count; i++)
            {
                var p = new Vector3(o[i * 3], o[i * 3 + 1], o[i * 3 + 2]);
                verts[i * 2] = p; verts[i * 2 + 1] = p;
                uvs[i * 2] = new Vector2(0f, 0f); uvs[i * 2 + 1] = new Vector2(1f, 0f);
                idx[i * 2] = i * 2; idx[i * 2 + 1] = i * 2 + 1;
            }
            rainMesh = new Mesh { name = "Rain" };
            rainMesh.vertices = verts;
            rainMesh.uv = uvs;
            rainMesh.SetIndices(idx, MeshTopology.Lines, 0, false);
            rainMesh.bounds = new Bounds(Vector3.zero, Vector3.one * 2e6f); // drawn around the camera wherever it is
            rainMesh.UploadMeshData(true);

            rainGo = new GameObject("Rain");
            rainGo.transform.SetParent(transform, false);
            rainGo.transform.position = Vector3.zero;
            rainGo.transform.rotation = Quaternion.identity;
            rainGo.AddComponent<MeshFilter>().sharedMesh = rainMesh;
            rainRenderer = rainGo.AddComponent<MeshRenderer>();
            rainRenderer.sharedMaterial = rainMat;
            rainRenderer.shadowCastingMode = ShadowCastingMode.Off;
            rainRenderer.receiveShadows = false;
            rainRenderer.lightProbeUsage = LightProbeUsage.Off;
            rainRenderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            rainRenderer.enabled = false;
            colourNight = -1;
        }

        // after the cameras have moved
        private void LateUpdate()
        {
            if (atmosphere == null) return;
            var env = atmosphere.Env;
            float amount = (float)env.rain;
            bool visible = amount > 0.01f && atmosphere.tunnelDark < 0.5f; // no rain inside a tunnel
            if (rainRenderer != null && rainRenderer.enabled != visible) rainRenderer.enabled = visible;
            if (!visible)
            {
                env.lightning = 0;
                haveLast = false;
                return;
            }
            float dt = Mathf.Min(Time.deltaTime, 0.1f);
            if (targetCamera != null && rainMat != null)
            {
                Vector3 cam = targetCamera.transform.position;
                // camera velocity, smoothed (cab: the train's speed); a camera cut (> 80 m/s) is ignored
                if (dt > 0f && haveLast)
                {
                    Vector3 v = (cam - lastCam) / dt;
                    if (v.sqrMagnitude < 80f * 80f) vel = Vector3.Lerp(vel, v, 0.2f);
                }
                lastCam = cam;
                haveLast = true;
                rainMat.SetVector(VelId, vel);
                rainMat.SetFloat(AmountId, amount);
                rainMat.SetFloat(InnerId, insideVehicle ? 4.2f : 0.5f);
                int night = env.night > 0.5 ? 1 : 0;
                if (night != colourNight)
                {
                    colourNight = night;
                    var c = night == 1 ? RainNight : RainDay;
                    // the web writes this colour's linear numbers straight to the screen (its shader has no
                    // colour-space step), so the same numbers are given here as the on-screen colour
                    rainMat.SetColor(ColorId, new Color((float)c.r, (float)c.g, (float)c.b, 1f));
                }
            }

            // Lightning: a bright double flash, then thunder a few seconds later
            if (!atmosphere.playing) return;
            if (amount > 0.6f) nextStrike -= dt; // thunderstorms only in heavy rain (showers can be light)
            if (nextStrike <= 0f)
            {
                nextStrike = 12f + UnityEngine.Random.value * 22f;
                strike = 0f;
                flashes = 1 + (UnityEngine.Random.value < 0.6f ? 1 : 0);
                float distanceKm = 0.8f + UnityEngine.Random.value * 3.5f;
                if (Thunder != null) Thunder(distanceKm * 2.9f, Mathf.Min(1f, 1.6f / distanceKm));
            }
            if (strike >= 0f)
            {
                strike += dt;
                float k = strike;
                float f = Mathf.Exp(-k * 14f);
                if (flashes > 1) f = Mathf.Max(f, k > 0.18f ? Mathf.Exp(-(k - 0.18f) * 10f) * 0.8f : 0f);
                env.lightning = f;
                if (k > 1.2f)
                {
                    strike = -1f;
                    env.lightning = 0;
                }
            }
        }

        private void OnDestroy()
        {
            if (rainMesh != null) Destroy(rainMesh);
            if (rainMat != null) Destroy(rainMat);
        }
    }
}
