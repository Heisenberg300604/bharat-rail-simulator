// Atmosphere — sky, sun, ambient light, fog, time of day and weather: the Unity side of
// web/src/game/components/Environment/Atmosphere.jsx (EnvironmentController, Sky, Lighting).
//
// The numbers come from World/EnvironmentModel.cs (web world/environment.js, golden-tested). This component
// blends the live environment towards the chosen time/weather (web: damp(1.6, dt), a ~2 s change) and pushes
// it into Unity: RenderSettings fog (linear, colour = the sky's horizon colour, so they meet seamlessly),
// trilight ambient (the web hemisphere light), one directional light (sun, or the moon at night) and the
// BharatRail/Sky skybox (gradient, sun/moon disc, dawn/dusk band, stars, cloud deck, lightning).
// With weather "changing" it also owns the run's weather timeline (Simulation/WeatherTimeline.cs WeatherRun):
// advances its clock every frame, recomputes the target at most 4×/s, and raises WeatherNews for crew toasts.
//
// It works only while something changes (as on the web): a steady scene costs a few comparisons per frame.
// Cost: 0 draw calls of its own (the skybox replaces the camera's clear).
//
// Differences from the web (stated, not hidden):
//  - The web renders in linear light with ACES tone mapping and `exposure`. This project is in Gamma colour
//    space with no post-processing, so each light level is put through the web's exposure + ACES + sRGB for a
//    reference grey (ApplyLights, ScreenGain): sun and shade match the web's brightness; colour saturation and
//    contrast from ACES are not reproduced.
//  - The web's sky reflection map (EnvironmentLighting) adds diffuse sky light; here it is folded into the
//    trilight ambient as an approximation (no specular reflections: Simple Lit has none).
//  - The shadow box that follows the camera is the web's own trick; here URP's shadow distance does that.

using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public class Atmosphere : MonoBehaviour
    {
        [Header("Scene (set by Begin)")]
        public Light sun;
        public Camera targetCamera;
        [Tooltip("Optional: gets the wet-ground darkening in rain.")]
        public TerrainGenerator terrain;
        [Tooltip("Optional: its rain / fog (0…1, what the physics sees) are set every frame.")]
        public SimulationDriver simDriver;

        [Header("Live inputs")]
        [Tooltip("True while the run is being played (not paused, not on a menu): the weather clock runs.")]
        public bool playing = true;
        [Tooltip("0…1: how far inside a tunnel an on-train camera is (web sceneRefs.tunnelDark). Daylight is shut out.")]
        [Range(0f, 1f)] public float tunnelDark;

        /// <summary>The live (blended) environment. Read-only for others; lamps/night/halo drive lamp brightness.</summary>
        public EnvironmentState Env { get; } = new EnvironmentState();
        /// <summary>The run's weather timeline (null before Begin).</summary>
        public WeatherRun Weather { get; private set; }
        public string TimeKey { get; private set; } = "noon";
        public string WeatherKey { get; private set; } = "clear";
        /// <summary>The view distance used as the clear-weather fog end (web quality.fogFar).</summary>
        public float QualityFogFar { get; private set; } = 1500f;

        /// <summary>Rain 0…1 as the physics sees it (web envState.rain).</summary>
        public float Rain { get { return (float)Env.rain; } }
        /// <summary>Fog 0…1 as the physics sees it (web envState.fog).</summary>
        public float Fog { get { return (float)Env.fog; } }

        /// <summary>Raised whenever the environment was re-applied (first frame, during a change, lightning).</summary>
        public event Action<EnvironmentState> Changed;
        /// <summary>Crew toast text when the weather starts to change ("Fog ahead…"), weather 'changing' only.</summary>
        public event Action<string> WeatherNews;

        private EnvironmentState fixedTarget, dynTarget;
        private bool first = true, moving = true, flash, begun;
        private float dynAt = -1f, lastTunnelDark;
        private int kFog = -1, kRain = -1, kCloud = -1;
        private Material skyMat;
        private readonly List<string> news = new List<string>(4);

        private static readonly int HorizonId = Shader.PropertyToID("_Horizon");
        private static readonly int ZenithId = Shader.PropertyToID("_Zenith");
        private static readonly int SunDirId = Shader.PropertyToID("_SunDir");
        private static readonly int SunColorId = Shader.PropertyToID("_SunColor");
        private static readonly int SunVisibleId = Shader.PropertyToID("_SunVisible");
        private static readonly int NightId = Shader.PropertyToID("_Night");
        private static readonly int StarsId = Shader.PropertyToID("_Stars");
        private static readonly int FlashId = Shader.PropertyToID("_Flash");
        private static readonly int CloudId = Shader.PropertyToID("_Cloud");

        /// <summary>Clear-weather view distance per quality tier (mobile CLAUDE.md §8.1; the web's phone preset is 750 m).</summary>
        public static float FogFarFor(Tier tier)
        {
            switch (tier)
            {
                case Tier.Low: return 800f;
                case Tier.High: return 1500f;
                default: return 1200f;
            }
        }

        /// <summary>
        /// Start (or restart) the atmosphere for a run: the web resetJourney + EnvironmentController first frame.
        /// timeKey: morning | noon | evening | night. weatherKey: clear | fog | rain | changing.
        /// weatherSeed: a fresh random int per run (web: (Math.random() * 1e9) | 0).
        /// </summary>
        public void Begin(string timeKey, string weatherKey, string routeId, string biome, int weatherSeed,
            Light sunLight, Camera cam, float qualityFogFar)
        {
            sun = sunLight != null ? sunLight : sun;
            targetCamera = cam != null ? cam : targetCamera;
            QualityFogFar = qualityFogFar > 0f ? qualityFogFar : 1500f;
            TimeKey = string.IsNullOrEmpty(timeKey) ? "noon" : timeKey;
            WeatherKey = string.IsNullOrEmpty(weatherKey) ? "clear" : weatherKey;
            Weather = WeatherRun.Create(weatherSeed, WeatherTimeline.ClimateFor(routeId, biome), TimeKey);
            fixedTarget = EnvironmentModel.Compute(TimeKey, WeatherKey, QualityFogFar);
            dynTarget = null;
            Env.lightning = 0;
            first = true; // a new journey starts in the right conditions instantly
            moving = true;
            begun = true;
            EnsureSky();
            Step(0f);
        }

        /// <summary>Change the time of day and/or weather mid-run (settings): blends over ~2 s like the web.</summary>
        public void SetConditions(string timeKey, string weatherKey)
        {
            if (!string.IsNullOrEmpty(timeKey)) TimeKey = timeKey;
            if (!string.IsNullOrEmpty(weatherKey)) WeatherKey = weatherKey;
            fixedTarget = EnvironmentModel.Compute(TimeKey, WeatherKey, QualityFogFar);
            dynTarget = null;
            moving = true;
        }

        /// <summary>Change the clear-weather view distance (quality tier changed).</summary>
        public void SetQualityFogFar(float metres)
        {
            if (metres <= 0f || Mathf.Approximately(metres, QualityFogFar)) return;
            QualityFogFar = metres;
            SetConditions(null, null);
        }

        private void Update()
        {
            if (begun) Step(Time.deltaTime);
        }

        private void Step(float delta)
        {
            bool dynamic = WeatherKey == "changing";
            // the weather's own clock: it moves even while standing at a platform (web SimulationDriver l.394)
            if (playing && Weather != null && delta > 0f)
            {
                news.Clear();
                Weather.Tick(delta, dynamic, news);
                if (WeatherNews != null) for (int i = 0; i < news.Count; i++) WeatherNews(news[i]);
            }

            EnvironmentState target = fixedTarget;
            if (dynamic && Weather != null)
            {
                float now = Time.time;
                var w = Weather.live;
                if (dynTarget == null || first || now - dynAt > 0.25f)
                {
                    int f = (int)Math.Round(w.fog * 1000), r = (int)Math.Round(w.rain * 1000), c = (int)Math.Round(w.cloud * 1000);
                    if (dynTarget == null || first || f != kFog || r != kRain || c != kCloud)
                    {
                        kFog = f; kRain = r; kCloud = c;
                        dynTarget = EnvironmentModel.Compute(TimeKey, WeatherKey, QualityFogFar, w.fog, w.rain, w.cloud);
                        dynAt = now;
                        moving = true;
                    }
                }
                target = dynTarget;
            }
            if (target == null) return;

            bool tunnelChanged = Mathf.Abs(tunnelDark - lastTunnelDark) > 0.002f;
            if (first)
            {
                EnvironmentModel.Snap(Env, target);
                first = false;
                moving = true;
            }
            else if (moving || Env.lightning > 0 || flash)
            {
                moving = EnvironmentModel.Blend(Env, target, EnvironmentModel.Damp(1.6, Math.Min(delta, 0.1f)));
            }
            else if (!tunnelChanged)
            {
                PushPhysics();
                return;
            }
            flash = Env.lightning > 0; // one more update after a flash ends
            lastTunnelDark = tunnelDark;
            Apply();
            PushPhysics();
            if (Changed != null) Changed(Env);
        }

        private void PushPhysics()
        {
            if (simDriver == null) return;
            simDriver.rain = Rain;
            simDriver.fog = Fog;
        }

        // ------------------------------------------------------------------ applying to Unity

        private void EnsureSky()
        {
            if (skyMat == null)
            {
                var shader = Resources.Load<Shader>("BharatRailSky");
                if (shader != null && shader.isSupported) skyMat = new Material(shader) { name = "Sky" };
                else Debug.LogWarning("[Atmosphere] BharatRail/Sky shader missing or unsupported: the sky is the plain horizon colour");
            }
            if (skyMat != null)
            {
                RenderSettings.skybox = skyMat;
                if (targetCamera != null) targetCamera.clearFlags = CameraClearFlags.Skybox;
            }
            else if (targetCamera != null) targetCamera.clearFlags = CameraClearFlags.SolidColor;
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.ambientMode = AmbientMode.Trilight;
        }

        private static Color Display(LinearRgb c, double scale = 1)
        {
            return new Color((float)LinearRgb.ToSrgb(Math.Max(0, c.r * scale)), (float)LinearRgb.ToSrgb(Math.Max(0, c.g * scale)),
                (float)LinearRgb.ToSrgb(Math.Max(0, c.b * scale)), 1f);
        }

        private static readonly LinearRgb EnvGround = LinearRgb.Hex("#7d7a5a");
        private const double RefAlbedo = 0.25; // linear; a typical ground/ballast/coach grey

        private static LinearRgb Add(LinearRgb a, LinearRgb b) { return new LinearRgb(a.r + b.r, a.g + b.g, a.b + b.b); }

        /// <summary>three.js ACESFilmicToneMapping per channel (its colour matrices are left out: near-neutral).</summary>
        private static double Aces(double v)
        {
            v = Math.Max(0, v / 0.6);
            double a = v * (v + 0.0245786) - 0.000090537;
            double b = v * (0.983729 * v + 0.4329510) + 0.238081;
            return Math.Min(1, Math.Max(0, a / b));
        }

        /// <summary>How much a light level brightens a surface on screen, relative to its albedo, on the web
        /// (exposure, ACES, sRGB) for the reference albedo. Unity Gamma: screen ≈ albedo(sRGB) × this.</summary>
        private static double ScreenGain(double light, double exposure)
        {
            return LinearRgb.ToSrgb(Aces(RefAlbedo * Math.Max(0, light) * exposure)) / LinearRgb.ToSrgb(RefAlbedo);
        }

        private static Color Gain(LinearRgb c, double exposure)
        {
            return new Color((float)ScreenGain(c.r, exposure), (float)ScreenGain(c.g, exposure), (float)ScreenGain(c.b, exposure), 1f);
        }

        private static Vector4 Vec(LinearRgb c) { return new Vector4((float)c.r, (float)c.g, (float)c.b, 1f); }

        private void Apply()
        {
            var e = Env;
            // fog: the horizon colour, so distant ground melts into the sky (web scene.fog + scene.background)
            Color fogColor = Display(e.fogColor);
            RenderSettings.fogColor = fogColor;
            RenderSettings.fogStartDistance = (float)e.fogNear;
            RenderSettings.fogEndDistance = (float)e.fogFar;
            if (targetCamera != null && skyMat == null) targetCamera.backgroundColor = fogColor;

            if (skyMat != null)
            {
                skyMat.SetVector(HorizonId, Vec(e.horizon));
                skyMat.SetVector(ZenithId, Vec(e.zenith));
                skyMat.SetVector(SunDirId, new Vector4((float)e.sunX, (float)e.sunY, (float)e.sunZ, 0f));
                skyMat.SetVector(SunColorId, Vec(e.sunGlow));
                skyMat.SetFloat(SunVisibleId, (float)e.sunVisible);
                skyMat.SetFloat(NightId, (float)e.night);
                skyMat.SetFloat(StarsId, (float)e.stars);
                skyMat.SetFloat(FlashId, (float)(e.lightning * 0.35));
                skyMat.SetFloat(CloudId, (float)(e.cloud * (1 - 0.95 * e.fog))); // fog hides the cloud deck (white-out)
            }

            ApplyLights();
            if (terrain != null) terrain.SetRain((float)e.rain);
        }

        /// <summary>
        /// Sun and ambient. Web: surface = albedo × (sun × N·L + hemisphere + sky reflection map) / π in linear light,
        /// then × exposure / 0.6 → ACES filmic (three's fit) → sRGB. sun = sunColor × sunIntensity, hemisphere =
        /// hemiSky/hemiGround × hemiIntensity (three.js units); the reflection map is the sky dome + a dim ground baked
        /// into a PMREM (Atmosphere.jsx makeEnvBaker) at scene.environmentIntensity = envIntensity, which on the web is
        /// MORE diffuse light than the hemisphere light. Inside a tunnel (on-train views) daylight is shut out:
        /// sun × (1 − 0.92 t), hemisphere and sky × (1 − 0.85 t).
        /// Gamma projects add lights on screen values, so each light level is put through the web's exposure + ACES
        /// + sRGB for a reference albedo (ScreenGain): a grey surface shows the web's brightness in sun and in shade.
        /// The sky light is an approximation: the dome gradient averaged over each facing (no clouds, no sun glow).
        /// The web skips the reflection map on its Low preset; the app always adds it (it is only an ambient colour).
        /// </summary>
        private void ApplyLights()
        {
            var e = Env;
            double t = Mathf.Clamp01(tunnelDark);
            double sunK = (e.sunIntensity + e.lightning * 3) * (1 - 0.92 * t) / Math.PI;
            double hemiK = (e.hemiIntensity + e.lightning * 2.5) * (1 - 0.85 * t) / Math.PI;
            LinearRgb s = e.sunColor.Scaled(sunK);
            LinearRgb sky = e.hemiSky.Scaled(hemiK), ground = e.hemiGround.Scaled(hemiK);
            LinearRgb mid = sky.Lerp(ground, 0.5);

            // the baked sky: dome = mix(horizon, zenith, sqrt(up)); cosine-weighted that is mix(…, 0.8) facing up,
            // about mix(…, 0.45) half-and-half with the ground facing sideways; the ground disc is #7d7a5a, dimmed at night
            double envK = e.envIntensity * (1 - 0.85 * t);
            LinearRgb envGround = EnvGround.Scaled(0.25 + 0.75 * (1 - e.night));
            LinearRgb envUp = e.horizon.Lerp(e.zenith, 0.8).Scaled(envK);
            LinearRgb envSide = e.horizon.Lerp(e.zenith, 0.45).Lerp(envGround, 0.5).Scaled(envK);
            LinearRgb envDown = envGround.Scaled(envK);
            LinearRgb ambUp = Add(sky, envUp), ambSide = Add(mid, envSide), ambDown = Add(ground, envDown);

            bool linear = QualitySettings.activeColorSpace == ColorSpace.Linear;
            double x = e.exposure;
            RenderSettings.ambientSkyColor = linear ? Display(ambUp) : Gain(ambUp, x);
            RenderSettings.ambientEquatorColor = linear ? Display(ambSide) : Gain(ambSide, x);
            RenderSettings.ambientGroundColor = linear ? Display(ambDown) : Gain(ambDown, x);
            mid = ambSide;

            if (sun == null) return;
            double r, g, b;
            if (QualitySettings.activeColorSpace == ColorSpace.Linear)
            {
                r = s.r; g = s.g; b = s.b;
            }
            else
            {
                // Gamma space adds lights on screen values. Choose the sun so that full sun on a surface facing
                // it shows the web's brightness: gain(sun + ambient) − gain(ambient), per channel.
                r = ScreenGain(s.r + mid.r, x) - ScreenGain(mid.r, x);
                g = ScreenGain(s.g + mid.g, x) - ScreenGain(mid.g, x);
                b = ScreenGain(s.b + mid.b, x) - ScreenGain(mid.b, x);
            }
            double m = Math.Max(1e-4, Math.Max(r, Math.Max(g, b)));
            if (QualitySettings.activeColorSpace == ColorSpace.Linear)
                sun.color = new Color((float)LinearRgb.ToSrgb(Math.Max(0, r / m)), (float)LinearRgb.ToSrgb(Math.Max(0, g / m)), (float)LinearRgb.ToSrgb(Math.Max(0, b / m)), 1f);
            else
                sun.color = new Color((float)Math.Max(0, r / m), (float)Math.Max(0, g / m), (float)Math.Max(0, b / m), 1f);
            sun.intensity = (float)m;

            // the light shines from the sun towards the ground; web sunDir is in web space (Unity z = −web z),
            // and the web keeps the light at least a little above the horizon (max(d.y, 0.08))
            var toSun = new Vector3((float)e.sunX, Mathf.Max((float)e.sunY, 0.08f), -(float)e.sunZ);
            sun.transform.rotation = Quaternion.LookRotation(-toSun.normalized, Vector3.up);
        }

        private void OnDestroy()
        {
            if (skyMat != null)
            {
                if (RenderSettings.skybox == skyMat) RenderSettings.skybox = null;
                Destroy(skyMat);
            }
        }
    }
}
