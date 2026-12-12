// EnvironmentModel — time of day + weather as numbers: a port of web/src/game/world/environment.js
// (TIME_OF_DAY, WEATHER, computeEnvironment, blendEnvironment, snapEnvironment).
//
// Pure C# (no scene). World/Atmosphere.cs applies an EnvironmentState to the Unity sky, sun, ambient
// light and fog. Checked against the web by Tests/EditMode/TerrainWorldTests.cs (terrain.json).
//
// Colours are LINEAR (LinearRgb), as THREE.Color holds them: the web blends in linear light.
// sunDir is in WEB world space (x, y up, z); Unity z = −web z (Core/RouteSpace).

using System;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public sealed class TimeOfDayPreset
    {
        public string key, label;
        public double clock;                 // in-game seconds after midnight when the journey starts
        public double sunX, sunY, sunZ;      // unit vector towards the sun (the moon at night), web space
        public LinearRgb sunColor, hemiSky, hemiGround, horizon, zenith, glowColor;
        public double sunIntensity, hemiIntensity, night, lamps, exposure, stars, envIntensity;
    }

    public sealed class EnvironmentState
    {
        public string timeKey = "noon", weatherKey = "clear";
        public double sunX, sunY, sunZ;
        public LinearRgb sunColor, hemiSky, hemiGround, horizon, zenith, fogColor, sunGlow;
        public double sunIntensity, hemiIntensity, fogNear, fogFar, sunVisible, night, lamps, exposure, stars, envIntensity;
        public double rain, halo, fog, cloud;
        /// <summary>Weather speed limit in km/h; 0 = none (web null).</summary>
        public double speedLimitKmh;
        /// <summary>0…1 lightning flash, set by the rain system (web envState.lightning).</summary>
        public double lightning;

        public EnvironmentState Clone() { return (EnvironmentState)MemberwiseClone(); }
    }

    public static class EnvironmentModel
    {
        private const double Deg = Math.PI / 180;

        private static void SunVector(double elevationDeg, double azimuthDeg, out double x, out double y, out double z)
        {
            double el = elevationDeg * Deg, az = azimuthDeg * Deg;
            x = Math.Cos(el) * Math.Cos(az); y = Math.Sin(el); z = Math.Cos(el) * Math.Sin(az);
            Normalize(ref x, ref y, ref z);
        }

        private static void Normalize(ref double x, ref double y, ref double z)
        {
            double l = Math.Sqrt(x * x + y * y + z * z);
            if (l == 0) l = 1; // three.js: divideScalar(length() || 1)
            x /= l; y /= l; z /= l;
        }

        private static TimeOfDayPreset Make(string key, string label, double clock, double sx, double sy, double sz, string sunColor,
            double sunIntensity, string hemiSky, string hemiGround, double hemiIntensity, string horizon, string zenith, string glow,
            double night, double lamps, double exposure, double stars, double envIntensity)
        {
            return new TimeOfDayPreset
            {
                key = key, label = label, clock = clock, sunX = sx, sunY = sy, sunZ = sz,
                sunColor = LinearRgb.Hex(sunColor), sunIntensity = sunIntensity, hemiSky = LinearRgb.Hex(hemiSky),
                hemiGround = LinearRgb.Hex(hemiGround), hemiIntensity = hemiIntensity, horizon = LinearRgb.Hex(horizon),
                zenith = LinearRgb.Hex(zenith), glowColor = LinearRgb.Hex(glow), night = night, lamps = lamps, exposure = exposure,
                stars = stars, envIntensity = envIntensity
            };
        }

        public static readonly TimeOfDayPreset Morning, Noon, Evening, Night;

        static EnvironmentModel()
        {
            double x, y, z;
            SunVector(14, -30, out x, out y, out z);
            Morning = Make("morning", "Morning · 07:10", 7 * 3600 + 10 * 60, x, y, z, "#ffd2a1", 2.1, "#dbe3ee", "#7c7356", 0.62,
                "#efd7b7", "#7fa6d4", "#ffcf9a", 0, 0.15, 1.0, 0, 0.5);
            x = 0.55; y = 0.78; z = 0.3; Normalize(ref x, ref y, ref z);
            Noon = Make("noon", "Afternoon · 13:00", 13 * 3600, x, y, z, "#fff0d4", 2.8, "#e3ebf2", "#7a7250", 0.75,
                "#d9dccf", "#6a9bd0", "#fff1d6", 0, 0, 1.0, 0, 0.55);
            SunVector(6, 160, out x, out y, out z);
            Evening = Make("evening", "Evening · 17:50", 17 * 3600 + 50 * 60, x, y, z, "#ffad66", 1.7, "#c7b9c9", "#5e5242", 0.5,
                "#f2a96f", "#4a68a3", "#ff9c52", 0.35, 0.75, 1.05, 0, 0.4);
            SunVector(48, 110, out x, out y, out z); // the moon
            Night = Make("night", "Night · 22:15", 22 * 3600 + 15 * 60, x, y, z, "#93a9e8", 0.45, "#34466d", "#11141c", 0.5,
                "#262a3a", "#03060f", "#d6e0ff", 1, 1, 1.3, 1, 0.08);
        }

        /// <summary>TIME_OF_DAY[key] ?? TIME_OF_DAY.noon.</summary>
        public static TimeOfDayPreset TimeOfDay(string key)
        {
            switch (key)
            {
                case "morning": return Morning;
                case "evening": return Evening;
                case "night": return Night;
                default: return Noon;
            }
        }

        private static readonly LinearRgb FogTintDay = LinearRgb.Hex("#c8ccc9");
        private static readonly LinearRgb FogTintNight = LinearRgb.Hex("#1d222c");
        private static readonly LinearRgb RainTintDay = LinearRgb.Hex("#8f979e");
        private static readonly LinearRgb RainTintNight = LinearRgb.Hex("#151a22");

        /// <summary>
        /// Target environment for a time/weather choice (web computeEnvironment). weatherKey: clear | fog | rain |
        /// changing. qualityFogFar = the quality tier's view distance. For 'changing', liveFog/Rain/Cloud = the
        /// run's weather timeline mix (WeatherRun.live).
        /// </summary>
        public static EnvironmentState Compute(string timeKey, string weatherKey, double qualityFogFar = 1500,
            double liveFog = 0, double liveRain = 0, double liveCloud = 0)
        {
            var t = TimeOfDay(timeKey);
            bool dynamic = weatherKey == "changing";
            // WEATHER presets (clear when unknown)
            double fogNear, fogFar, sunScale, hemiScale, haze, rain, halo, speedLimit = 0, rainTintK = 0, wFog = 0, wCloud = 0;
            if (dynamic)
            {
                var w = WeatherTimeline.ParamsFor(liveFog, liveRain, liveCloud);
                fogNear = w.fogNear; fogFar = w.fogFar; sunScale = w.sunScale; hemiScale = w.hemiScale; haze = w.haze;
                rain = w.rain; halo = w.halo; rainTintK = w.rainTint; wFog = w.fog; wCloud = w.cloud;
            }
            else if (weatherKey == "fog")
            {   // Dense North-Indian winter fog: visibility ~150–250 m. Railways cap speeds in fog.
                fogNear = 8; fogFar = 240; sunScale = 0.3; hemiScale = 1.15; haze = 0.85; rain = 0; halo = 2.2; speedLimit = 75;
            }
            else if (weatherKey == "rain")
            {
                fogNear = 40; fogFar = 650; sunScale = 0.25; hemiScale = 0.8; haze = 0.55; rain = 1; halo = 1.5;
            }
            else
            {
                fogNear = 300; fogFar = double.PositiveInfinity; sunScale = 1; hemiScale = 1; haze = 0; rain = 0; halo = 1;
            }

            LinearRgb fogTint = FogTintDay.Lerp(FogTintNight, t.night);
            LinearRgb rainTint = RainTintDay.Lerp(RainTintNight, t.night);
            LinearRgb tint = dynamic ? fogTint.Lerp(rainTint, rainTintK) : weatherKey == "rain" ? rainTint : fogTint;
            // Haze pulls the whole sky towards the fog colour
            LinearRgb horizon = t.horizon.Lerp(tint, haze);
            LinearRgb zenith = t.zenith.Lerp(tint, haze * 0.9);
            double far = Math.Min(qualityFogFar, fogFar);
            return new EnvironmentState
            {
                timeKey = timeKey, weatherKey = weatherKey,
                sunX = t.sunX, sunY = t.sunY, sunZ = t.sunZ,
                sunColor = t.sunColor,
                sunIntensity = t.sunIntensity * sunScale,
                hemiSky = t.hemiSky.Lerp(tint, haze * 0.5),
                hemiGround = t.hemiGround,
                hemiIntensity = t.hemiIntensity * hemiScale,
                horizon = horizon, zenith = zenith, fogColor = horizon,
                fogNear = Math.Min(fogNear, far * 0.3),
                fogFar = far,
                sunGlow = t.glowColor,
                sunVisible = 1 - haze,
                night = t.night,
                lamps = Math.Max(t.lamps, haze > 0.5 ? 0.6 : 0), // lamps come on in fog/rain too
                exposure = t.exposure,
                stars = t.stars * (1 - haze),
                envIntensity = t.envIntensity * (1 - haze * 0.4),
                rain = rain, halo = halo, speedLimitKmh = speedLimit,
                // fog amount (adhesion, GR 9.02) and cloud cover (sky); fixed presets: fog is all or nothing, no clouds
                fog = dynamic ? wFog : weatherKey == "fog" ? 1 : 0,
                cloud = dynamic ? wCloud : 0,
            };
        }

        /// <summary>Frame-rate independent smoothing factor (web Cameras/cameraConstants.js damp).</summary>
        public static double Damp(double lambda, double dt) { return 1 - Math.Exp(-lambda * dt); }

        private static bool Num(ref double value, double to, double k)
        {
            if (double.IsNaN(to) || double.IsInfinity(to)) { value = to; return false; }
            double next = value + (to - value) * k;
            bool moving = Math.Abs(next - to) > 1e-3 * Math.Max(1, Math.Abs(to));
            value = Math.Abs(next - to) < 1e-4 ? to : next;
            return moving;
        }

        private static bool Col(ref LinearRgb value, LinearRgb to, double k)
        {
            value = value.Lerp(to, k);
            return Math.Abs(value.r - to.r) + Math.Abs(value.g - to.g) + Math.Abs(value.b - to.b) > 2e-3;
        }

        /// <summary>Blend `state` towards `target` by factor k (0..1). Returns true if anything is still changing.</summary>
        public static bool Blend(EnvironmentState e, EnvironmentState target, double k)
        {
            bool moving = false;
            moving |= Num(ref e.sunIntensity, target.sunIntensity, k);
            moving |= Num(ref e.hemiIntensity, target.hemiIntensity, k);
            moving |= Num(ref e.fogNear, target.fogNear, k);
            moving |= Num(ref e.fogFar, target.fogFar, k);
            moving |= Num(ref e.sunVisible, target.sunVisible, k);
            moving |= Num(ref e.night, target.night, k);
            moving |= Num(ref e.lamps, target.lamps, k);
            moving |= Num(ref e.exposure, target.exposure, k);
            moving |= Num(ref e.stars, target.stars, k);
            moving |= Num(ref e.envIntensity, target.envIntensity, k);
            moving |= Num(ref e.rain, target.rain, k);
            moving |= Num(ref e.halo, target.halo, k);
            moving |= Num(ref e.fog, target.fog, k);
            moving |= Num(ref e.cloud, target.cloud, k);
            moving |= Col(ref e.sunColor, target.sunColor, k);
            moving |= Col(ref e.hemiSky, target.hemiSky, k);
            moving |= Col(ref e.hemiGround, target.hemiGround, k);
            moving |= Col(ref e.horizon, target.horizon, k);
            moving |= Col(ref e.zenith, target.zenith, k);
            moving |= Col(ref e.fogColor, target.fogColor, k);
            moving |= Col(ref e.sunGlow, target.sunGlow, k);
            e.sunX += (target.sunX - e.sunX) * k; e.sunY += (target.sunY - e.sunY) * k; e.sunZ += (target.sunZ - e.sunZ) * k;
            Normalize(ref e.sunX, ref e.sunY, ref e.sunZ);
            double dx = e.sunX - target.sunX, dy = e.sunY - target.sunY, dz = e.sunZ - target.sunZ;
            if (Math.Sqrt(dx * dx + dy * dy + dz * dz) > 1e-3) moving = true;
            e.timeKey = target.timeKey;
            e.weatherKey = target.weatherKey;
            e.speedLimitKmh = target.speedLimitKmh;
            return moving;
        }

        /// <summary>Snap instantly (first frame, or when a new journey starts).</summary>
        public static void Snap(EnvironmentState e, EnvironmentState target) { Blend(e, target, 1); }

        // ------------------------------------------------------------------ rain layout (web Weather.jsx makeRain)

        public const double RainBox = 70;    // metres around the camera (x/z)
        public const double RainHeight = 32;

        /// <summary>Drop offsets (x, y, z per drop) inside the rain box: seededRandom(5), as the web makes them.</summary>
        public static float[] RainOffsets(int count)
        {
            var rand = new Mulberry32(5);
            var o = new float[count * 3];
            for (int i = 0; i < count; i++)
            {
                o[i * 3] = (float)(rand.Next() * RainBox);
                o[i * 3 + 1] = (float)(rand.Next() * RainHeight);
                o[i * 3 + 2] = (float)(rand.Next() * RainBox);
            }
            return o;
        }
    }
}
