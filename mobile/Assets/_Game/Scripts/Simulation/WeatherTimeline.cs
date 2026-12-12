// Weather timeline - C# port of web/src/game/simulation/weatherTimeline.js (line by line; the JS is the truth).
// Pure logic: no UnityEngine. double throughout, like the JS.
//
// LIVING_WORLD_PLAN L2 (D2): weather that changes during a run. A timeline is a seeded list of keyframes
// { t, fog, rain, cloud, say }: t in seconds since the run started; fog/rain/cloud 0..1.
// `WeatherAt(t)` eases between them.
//
// Real-world basis (web/docs/LIVING_WORLD_PLAN.md section 5):
// - IMD: dense fog over the Indo-Gangetic plain forms mainly at night and in the early morning in winter;
//   IMD grades it by visibility (dense 50-200 m).
// - IMD bulletins: the Konkan coast and the Western Ghats get heavy to very heavy south-west monsoon rain
//   (June-September); Bengal and the east coast are wet too.
// GAME ASSUMPTIONS (labelled): which climate each biome gets, and that a whole day's changes are squeezed into
// one 15-40 minute run (fog lifts in minutes, not hours; a shower lasts 2-5 minutes).
//
// JS -> C# names: createWeatherTimeline = WeatherTimeline.Create, weatherAt = WeatherAt, weatherNews = News,
// weatherParams = ParamsFor, viewHidden = ViewHidden, climateFor = ClimateFor. gameStore.resetJourney +
// SimulationDriver.updateWeather = WeatherRun.

using System;
using System.Collections.Generic;

namespace BharatRailSim.Simulation
{
    /// <summary>
    /// mulberry32, the PRNG of the web's weatherTimeline.js `rng` and world/geometry.js `seededRandom`
    /// (same sequence for the same seed).
    /// </summary>
    public sealed class Mulberry32
    {
        private uint a;

        /// <summary>JS: `seed >>> 0` (negative seeds wrap).</summary>
        public Mulberry32(int seed) { a = unchecked((uint)seed); }
        public Mulberry32(uint seed) { a = seed; }

        public double Next()
        {
            unchecked
            {
                a += 0x6d2b79f5u;
                uint t = a;
                t = (t ^ (t >> 15)) * (t | 1u);
                t ^= t + (t ^ (t >> 7)) * (t | 61u);
                return (t ^ (t >> 14)) / 4294967296.0;
            }
        }
    }

    /// <summary>One keyframe. `say` is a key of WeatherTimeline.Say, or null.</summary>
    public sealed class WeatherKey
    {
        public double t;
        public double fog;
        public double rain;
        public double cloud;
        public string say;
    }

    /// <summary>A mix of fog / rain / cloud, each 0..1 (JS { fog, rain, cloud }).</summary>
    public sealed class WeatherMix
    {
        public double fog;
        public double rain;
        public double cloud;
    }

    /// <summary>Environment numbers for a live weather mix (JS weatherParams result).</summary>
    public struct WeatherParams
    {
        public double fog, rain, cloud;
        public double fogNear, fogFar;
        public double sunScale, hemiScale, haze, halo, rainTint;
    }

    public sealed class WeatherTimeline
    {
        private const double Min = 60.0;

        public string climate;
        public List<WeatherKey> keys = new List<WeatherKey>();

        // ------------------------------------------------------------------ climate per biome / route

        /// <summary>Climate profile per scenery biome (game assumption).</summary>
        private static readonly Dictionary<string, string> BiomeClimate = new Dictionary<string, string>
        {
            { "plains", "winter" }, // Indo-Gangetic plain: winter fog
            { "ravines", "dry" },
            { "scrub", "dry" },
            { "blacksoil", "dry" },
            { "plateau", "dry" },
            { "forest", "monsoon" },
            { "ghats", "monsoon" },
            { "konkan", "monsoon" },
            { "coastal", "monsoon" },
            { "bengal", "monsoon" },
            { "delta", "monsoon" },
            { "odisha", "monsoon" }
        };

        /// <summary>Routes whose biome would say otherwise (game assumption): the Gatimaan corridor is dry and hazy.</summary>
        private static readonly Dictionary<string, string> RouteClimate = new Dictionary<string, string>
        {
            { "gatimaan", "dry" }
        };

        public static string ClimateFor(string routeId, string biome)
        {
            if (routeId != null && RouteClimate.TryGetValue(routeId, out var rc)) return rc;
            if (biome != null && BiomeClimate.TryGetValue(biome, out var bc)) return bc;
            return "dry";
        }

        // ------------------------------------------------------------------ building a timeline

        // builder state (JS closure variables)
        private double bt;
        private double curFog, curRain, curCloud;
        private Mulberry32 r;

        private double Between(double a, double b) { return a + (b - a) * r.Next(); }

        // hold the current weather for `hold` s, then ease to `next` over `ease` s (null = unchanged)
        private void Go(double hold, double ease, double? fog = null, double? rain = null, double? cloud = null, string say = null)
        {
            bt += hold;
            keys.Add(new WeatherKey { t = bt, fog = curFog, rain = curRain, cloud = curCloud, say = null });
            bt += ease;
            if (fog.HasValue) curFog = fog.Value;
            if (rain.HasValue) curRain = rain.Value;
            if (cloud.HasValue) curCloud = cloud.Value;
            keys.Add(new WeatherKey { t = bt, fog = curFog, rain = curRain, cloud = curCloud, say = say });
        }

        private void Start(double? fog = null, double? rain = null, double? cloud = null)
        {
            curFog = fog ?? 0.0;
            curRain = rain ?? 0.0;
            curCloud = cloud ?? 0.0;
            keys.Add(new WeatherKey { t = 0.0, fog = curFog, rain = curRain, cloud = curCloud, say = null });
        }

        // a monsoon cycle: broken cloud -> clouds build -> a shower -> it eases -> clearing
        private void Shower(bool heavy)
        {
            Go(Between(2, 5) * Min, Between(1.5, 2.5) * Min, cloud: Between(0.85, 1), say: "clouds");
            Go(Between(0.5, 1.5) * Min, Between(0.8, 1.4) * Min, rain: heavy ? Between(0.8, 1) : Between(0.35, 0.6), fog: 0.1, say: "rain");
            if (heavy && r.Next() < 0.6) Go(Between(1, 2) * Min, 0.5 * Min, rain: 1.0);
            Go(Between(1.5, 4) * Min, Between(1, 2) * Min, rain: Between(0.1, 0.2), say: "easing");
            Go(Between(0.5, 1.5) * Min, Between(1.5, 3) * Min, rain: 0.0, fog: 0.0, cloud: Between(0.35, 0.6), say: "clearing");
        }

        /// <summary>
        /// Build a run's weather. `timeKey` is the run's time of day (morning, noon, evening, night); `lengthS`
        /// how far ahead to plan (the timeline holds its last keyframe after that). Defaults as the JS.
        /// </summary>
        public static WeatherTimeline Create(int seed = 1, string climate = "dry", string timeKey = "noon", double lengthS = 90 * Min)
        {
            var tl = new WeatherTimeline { climate = climate, r = new Mulberry32(seed) };
            tl.Build(climate, timeKey, lengthS);
            tl.r = null;
            return tl;
        }

        private void Build(string climate, string timeKey, double lengthS)
        {
            if (climate == "winter")
            {
                if (timeKey == "morning" || timeKey == "night")
                {
                    double dense = Between(0.85, 1);
                    if (timeKey == "morning")
                    {
                        // starts in fog that lifts through the morning
                        Start(fog: dense, cloud: 0.3);
                        Go(Between(3, 6) * Min, Between(3, 5) * Min, fog: Between(0.4, 0.55), say: "thinning");
                        Go(Between(2, 4) * Min, Between(3, 5) * Min, fog: Between(0.05, 0.15), cloud: Between(0.1, 0.3), say: "lifted");
                    }
                    else
                    {
                        // a clear night, then fog forms and stays
                        Start(fog: Between(0.1, 0.2), cloud: 0.1);
                        Go(Between(3, 7) * Min, Between(3, 5) * Min, fog: Between(0.5, 0.6), say: "fogForming");
                        Go(Between(1, 3) * Min, Between(2, 4) * Min, fog: dense, say: "fogDense");
                    }
                }
                else
                {
                    // winter day: haze, and sometimes the rain of a western disturbance
                    Start(fog: Between(0.15, 0.3), cloud: Between(0.1, 0.3));
                    if (r.Next() < 0.3) Shower(false);
                    else Go(Between(5, 8) * Min, Between(3, 5) * Min, fog: timeKey == "evening" ? Between(0.4, 0.55) : Between(0.05, 0.15), say: timeKey == "evening" ? "haze" : null);
                }
            }
            else if (climate == "monsoon")
            {
                double c0 = Between(0.4, 0.65);
                double rain0 = r.Next() < 0.3 ? Between(0.3, 0.5) : 0.0;
                Start(cloud: c0, rain: rain0);
                if (curRain > 0.0) Go(Between(1.5, 3) * Min, Between(1, 2) * Min, rain: 0.0, cloud: 0.5, say: "clearing");
                while (bt < lengthS) Shower(r.Next() < 0.55);
            }
            else
            {
                // dry: dust haze, clouds come and go, a rare light shower
                double fog0 = Between(0.15, 0.3);
                double cloud0 = Between(0, 0.25);
                Start(fog: fog0, cloud: cloud0);
                if (r.Next() < 0.15) Shower(false);
                Go(Between(4, 8) * Min, Between(3, 5) * Min, cloud: Between(0.2, 0.5), fog: timeKey == "evening" ? Between(0.35, 0.5) : Between(0.15, 0.3), say: timeKey == "evening" ? "haze" : null);
            }
        }

        // ------------------------------------------------------------------ reading it

        private static double Ease(double x) { return x * x * (3.0 - 2.0 * x); }

        /// <summary>Weather at time t (s since the run started): fog, rain, cloud. Holds the ends. `output` is reused if given.</summary>
        public WeatherMix WeatherAt(double t, WeatherMix output = null)
        {
            var o = output ?? new WeatherMix();
            int i = 0;
            while (i < keys.Count - 1 && keys[i + 1].t <= t) i++;
            var a = keys[i];
            var b = keys[Math.Min(i + 1, keys.Count - 1)];
            double u = b.t > a.t ? Ease(Math.Min(1.0, Math.Max(0.0, (t - a.t) / (b.t - a.t)))) : 0.0;
            o.fog = a.fog + (b.fog - a.fog) * u;
            o.rain = a.rain + (b.rain - a.rain) * u;
            o.cloud = a.cloud + (b.cloud - a.cloud) * u;
            return o;
        }

        /// <summary>What the crew is told when a change begins (JS WEATHER_SAY).</summary>
        public static readonly Dictionary<string, string> Say = new Dictionary<string, string>
        {
            { "clouds", "Clouds building up ahead" },
            { "rain", "Rain moving in — wet rail, brake early, sand if the wheels slip" },
            { "easing", "Rain easing off" },
            { "clearing", "Skies clearing" },
            { "thinning", "The fog is thinning" },
            { "lifted", "Fog has lifted" },
            { "fogForming", "Fog forming — visibility dropping" },
            { "fogDense", "Dense fog — Railway Board fog rule: 75 km/h at most, at your judgement" },
            { "haze", "Haze building up" }
        };

        /// <summary>
        /// Messages whose change begins in (t0, t1]: the toasts to show this frame. Appends to `output`
        /// (created if null) and returns it.
        /// </summary>
        public List<string> News(double t0, double t1, List<string> output = null)
        {
            var o = output ?? new List<string>();
            // a change "begins" at the keyframe before the one that carries `say`
            for (int i = 1; i < keys.Count; i++)
            {
                string s = keys[i].say;
                if (!string.IsNullOrEmpty(s) && keys[i - 1].t > t0 && keys[i - 1].t <= t1)
                    o.Add(Say.TryGetValue(s, out var text) ? text : s);
            }
            return o;
        }

        // ------------------------------------------------------------------ environment numbers

        private static double LogLerp(double a, double b, double k)
        {
            return Math.Exp(Math.Log(a) + (Math.Log(b) - Math.Log(a)) * k);
        }

        /// <summary>
        /// Environment numbers for a live weather mix (blend of the fixed Clear, Dense fog and Monsoon rain presets in
        /// world/environment.js). Visibility comes from whichever is thicker: fog (Clear -> 240 m) or rain (-> 650 m),
        /// on a log scale.
        /// </summary>
        public static WeatherParams ParamsFor(double fog, double rain, double cloud)
        {
            double fogFar = Math.Min(LogLerp(4000, 240, fog), LogLerp(4000, 650, rain));
            double fogNear = Math.Min(LogLerp(300, 8, fog), LogLerp(300, 40, rain));
            return new WeatherParams
            {
                fog = fog,
                rain = rain,
                cloud = cloud,
                fogNear = fogNear,
                fogFar = fogFar,
                sunScale = (1 - 0.7 * fog) * (1 - 0.75 * rain) * (1 - 0.45 * cloud * cloud * (1 - rain)), // full rain = the fixed Monsoon preset
                hemiScale = (1 + 0.15 * fog) * (1 - 0.2 * rain) * (1 - 0.08 * cloud * (1 - rain)),
                haze = Math.Min(1.0, Math.Max(0.85 * fog, Math.Max(0.55 * rain, 0.22 * cloud * cloud))),
                halo = 1 + 1.2 * fog + 0.5 * rain,
                rainTint = rain + fog > 0 ? rain / (rain + fog) : 0.0
            };
        }

        public static WeatherParams ParamsFor(WeatherMix w) { return ParamsFor(w.fog, w.rain, w.cloud); }

        /// <summary>GR 9.02(3): is the line ahead hidden? (fog thick enough for well under ~600 m, or real rain)</summary>
        public static bool ViewHidden(double fog, double rain) { return fog > 0.65 || rain > 0.3; }
    }

    /// <summary>
    /// A run's weather as the web game drives it: gameStore.resetJourney makes the timeline with its own clock,
    /// SimulationDriver's useFrame advances the clock and (when the weather setting is 'changing') calls updateWeather.
    /// </summary>
    public sealed class WeatherRun
    {
        /// <summary>gameConfig.js MAX_FRAME_DELTA: ignore larger browser hiccups.</summary>
        public const double MaxFrameDelta = 0.1;

        public WeatherTimeline timeline;
        public double clock;   // seconds played this run
        public double offset;  // seconds to skip ahead (dev)
        public double told;    // time up to which the crew has been told the news
        public WeatherMix live;

        /// <summary>
        /// JS: createWeatherTimeline({ seed, climate: climateFor(routeId, biome), timeKey }) + clock/offset/told = 0
        /// + live = weatherAt(0). Pass the seed from a fresh random int per run.
        /// </summary>
        public static WeatherRun Create(int seed, string climate, string timeKey)
        {
            var w = new WeatherRun { timeline = WeatherTimeline.Create(seed, climate, timeKey) };
            w.live = w.timeline.WeatherAt(0.0);
            return w;
        }

        /// <summary>
        /// One rendered frame (JS: the weatherRun part of useFrame while playing): its own clock, so weather moves even
        /// while standing at a platform. When `changing` (settings.weather == 'changing') the live mix is updated and the
        /// toast texts for changes that began since the last frame are appended to `news`.
        /// </summary>
        public void Tick(double frameDelta, bool changing, List<string> news = null)
        {
            clock += Math.Min(frameDelta, MaxFrameDelta);
            if (!changing) return;
            double t = clock + offset;
            timeline.WeatherAt(t, live);
            // switched to Changing mid-run, or skipped ahead: no backlog of news
            if (t - told > 5 || t < told) told = t;
            if (news != null) timeline.News(told, t, news);
            told = t;
        }
    }
}
