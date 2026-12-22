// TrafficStatsGoldenTests - the C# ports of aiTraffic.js, roadTraffic.js, runStats.js, hornCodes.js and
// weatherTimeline.js against recorded timelines of the web modules (TestData/traffic-stats.json, written by
// web/scripts/golden/traffic-stats.mjs: every expected value is computed by the web code, never typed).
//
// Each test replays the same inputs the script fed the web module, step by step, and reports the FIRST sample
// that differs with expected vs actual. Tolerances (the C# ports use double like the JS, so the real difference
// is ~1e-12; the slack only covers the 11-12 significant digits the expected values were rounded to):
//   AI trains: front abs 1e-4 m (+1e-9 rel), speed/dwell abs 1e-8; state and halt index exact
//   road traffic: d, v, waiting abs 1e-6 (+1e-8 rel)
//   run stats: rel 1e-9 (+1e-12 abs); counters exact; comfort rating exact
//   horn: codes, events and counts exact; held/silence abs 1e-9
//   weather: keyframes rel 1e-11, samples/params rel 1e-9..1e-11; news text and counts exact

using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Simulation;

namespace BharatRailSim.Tests
{
    // ── JSON mirrors (field names match the script's output) ──
    [Serializable] public class TsHornTiming { public double shortMax; public double longMax; public double gap; }
    [Serializable] public class TsBlast { public double seconds; public string symbol; }

    [Serializable] public class TsLimit { public float from; public float to; public float kmh; }
    [Serializable] public class TsHalt { public double front; public double dwell; public bool dwellGiven; }
    [Serializable]
    public class TsAiExpect { public double[] front; public double[] speed; public double[] dwell; public int[] code; public double[] spanHi; }
    [Serializable]
    public class TsAiTrain
    {
        public string id; public string type; public string livery; public string loco; public int coaches;
        public double startFront; public double stopFront; public double departAt; public double maxKmh; public double length;
        public TsHalt[] halts;
        public double[] keptHaltFronts; public double[] keptHaltDwells;
        public TsAiExpect expect;
    }
    [Serializable]
    public class TsAi { public string name; public double dt; public int samples; public TsLimit[] limits; public double[] player; public TsAiTrain[] trains; }

    [Serializable] public class TsLane { public string id; public double length; }
    [Serializable] public class TsVeh { public string type; public string lane; public double d; public double length; public double v0; public bool kerb; }
    [Serializable]
    public class TsRoad
    {
        public string name; public double dt; public int steps; public int longEvery; public double longDt;
        public int shutPeriod; public int shutFrom; public int shutTo; public int sampleEvery; public int samples;
        public TsLane[] lanes; public TsVeh[] vehicles;
        public string[] stopLanes; public double[] stopPos;
        public int[] toggleStep; public int[] toggleVehicle; public int[] toggleActive;
        public double[] expectD; public double[] expectV; public double[] expectWaiting;
    }
    [Serializable] public class TsPlace { public int seed; public double laneLength; public int count; public double[] expected; public double nextDraw; }

    [Serializable]
    public class TsStatsExpect
    {
        public double[] energyKWh; public double[] regenKWh; public double[] distanceM;
        public double[] peakAccel; public double[] peakDecel; public double[] peakJerk;
        public int[] emergencies; public double[] slipSeconds; public string[] comfort;
        public string finalComfort; public double finalRegenShare; public double finalEnergyKWh; public double finalRegenKWh; public double finalDistanceM;
    }
    [Serializable]
    public class TsStats
    {
        public string name; public double dt; public int sampleEvery; public int steps;
        public float[] speed; public float[] traction; public float[] regen;
        public int[] emergencyRanges; public int[] slipRanges; public int[] zeroDtSteps;
        public TsStatsExpect expect;
    }

    [Serializable] public class TsHornEvent { public int step; public string code; public int hasLong; public string meaning; }
    [Serializable]
    public class TsHorn
    {
        public string name; public double dt; public int sampleEvery; public int[] runs; public int totalSteps;
        public TsHornEvent[] events; public double[] held; public double[] silence;
        public int finalOn; public string finalBlasts; public int finalBlastCount; public string lastCode;
    }

    [Serializable] public class TsClimate { public string routeId; public string biome; public bool hasBiome; public string expected; }
    [Serializable]
    public class TsWeather
    {
        public double seed; public string climate; public string timeKey; public bool hasLength; public double lengthS;
        public double[] keyT; public double[] keyFog; public double[] keyRain; public double[] keyCloud; public string[] keySay;
        public double[] times; public double[] fog; public double[] rain; public double[] cloud; public int[] hidden;
        public double newsHorizon; public int[] newsStep; public string[] newsMsg; public string[] newsAll;
    }
    [Serializable]
    public class TsParams
    {
        public double[] fogNear; public double[] fogFar; public double[] sunScale; public double[] hemiScale;
        public double[] haze; public double[] halo; public double[] rainTint; public int[] hidden;
    }
    [Serializable]
    public class TsParamDefault { public double fogNear; public double fogFar; public double sunScale; public double hemiScale; public double haze; public double halo; public double rainTint; }
    [Serializable]
    public class TsWeatherRun
    {
        public string name; public int seed; public string climate; public string timeKey;
        public int changingFrom; public int offsetFrame; public double offsetValue; public int sampleEvery;
        public int frames; public int deltaSeed;
        public double initialFog; public double initialRain; public double initialCloud;
        public double[] fog; public double[] rain; public double[] cloud; public double[] clock; public double[] told;
        public int[] newsFrame; public string[] newsMsg;
    }

    [Serializable]
    public class TsFile
    {
        public double dt;
        public TsHornTiming hornTiming; public string[] hornMeaningCodes; public string[] hornMeaningTexts; public TsBlast[] blastDurations;
        public TsAi[] ai; public TsRoad[] road; public TsPlace[] place; public TsStats[] stats; public TsHorn[] horn;
        public TsClimate[] climates; public TsWeather[] weather;
        public double[] weatherParamFog; public double[] weatherParamRain; public double[] weatherParamCloud;
        public TsParams weatherParams; public TsParamDefault weatherParamDefault;
        public string[] weatherSayKeys; public string[] weatherSayTexts;
        public TsWeatherRun[] weatherRuns;
    }

    public class TrafficStatsGoldenTests
    {
        private static TsFile file;

        [OneTimeSetUp]
        public void Load()
        {
            string path = Path.Combine(Application.dataPath, "Tests/EditMode/TestData/traffic-stats.json");
            Assert.IsTrue(File.Exists(path), "missing " + path + " (run web/scripts/golden/traffic-stats.mjs and copy shared/golden-tests/traffic-stats.json)");
            file = JsonUtility.FromJson<TsFile>(File.ReadAllText(path));
            Assert.IsNotNull(file, "traffic-stats.json did not parse");
        }

        // ── helpers ──
        private static void Near(double expected, double actual, double absTol, double relTol, string what)
        {
            double tol = absTol + relTol * Math.Abs(expected);
            if (!(Math.Abs(expected - actual) <= tol))
                Assert.Fail($"{what}: expected {expected:R}, actual {actual:R} (diff {Math.Abs(expected - actual):E2}, tol {tol:E2})");
        }

        private static void Same(string expected, string actual, string what)
        {
            if ((expected ?? "") != (actual ?? "")) Assert.Fail($"{what}: expected \"{expected}\", actual \"{actual}\"");
        }

        private static void SameInt(int expected, int actual, string what)
        {
            if (expected != actual) Assert.Fail($"{what}: expected {expected}, actual {actual}");
        }

        private static bool InRange(int[] ranges, int i)
        {
            for (int k = 0; k + 1 < ranges.Length; k += 2)
                if (i >= ranges[k] && i < ranges[k + 1]) return true;
            return false;
        }

        // ══════════════════════ AI TRAINS ══════════════════════

        [Test]
        public void Ai_WholeRuns_MatchTheWeb()
        {
            Assert.Greater(file.ai.Length, 0);
            foreach (var sc in file.ai)
            {
                var limits = new SpeedLimit[sc.limits.Length];
                for (int i = 0; i < limits.Length; i++) limits[i] = new SpeedLimit { from = sc.limits[i].from, to = sc.limits[i].to, kmh = sc.limits[i].kmh };

                var lengths = new Dictionary<AiTrainDef, double>();
                var defs = new AiTrainDef[sc.trains.Length];
                for (int k = 0; k < defs.Length; k++)
                {
                    var j = sc.trains[k];
                    var halts = new AiHalt[j.halts.Length];
                    for (int h = 0; h < halts.Length; h++)
                    {
                        halts[h] = new AiHalt { front = j.halts[h].front };
                        if (j.halts[h].dwellGiven) halts[h].dwell = j.halts[h].dwell; // else the default (JS `dwell ?? 30`)
                    }
                    defs[k] = new AiTrainDef
                    {
                        id = j.id, type = j.type, livery = j.livery, loco = j.loco, coaches = j.coaches,
                        startFront = j.startFront, stopFront = j.stopFront, departAt = j.departAt, maxKmh = j.maxKmh, halts = halts
                    };
                    lengths[defs[k]] = j.length;
                }
                var trains = AiTraffic.Create(defs, d => lengths[d]);
                Assert.AreEqual(sc.trains.Length, trains.Count, sc.name);

                // the halt filter (stopFront < front < startFront) and the sort (nearest the start first)
                for (int k = 0; k < trains.Count; k++)
                {
                    var j = sc.trains[k];
                    SameInt(j.keptHaltFronts.Length, trains[k].halts.Count, $"{sc.name} train {k}: kept halts");
                    for (int h = 0; h < j.keptHaltFronts.Length; h++)
                    {
                        Near(j.keptHaltFronts[h], trains[k].halts[h].front, 0, 0, $"{sc.name} train {k}: kept halt {h} front");
                        Near(j.keptHaltDwells[h], trains[k].halts[h].dwell, 0, 0, $"{sc.name} train {k}: kept halt {h} dwell");
                    }
                }

                double dt = sc.dt;
                for (int step = 0; ; step++)
                {
                    if (step % 60 == 0)
                    {
                        int sec = step / 60;
                        for (int k = 0; k < trains.Count; k++)
                        {
                            var tr = trains[k];
                            var e = sc.trains[k].expect;
                            string at = $"{sc.name} | train {k} ({sc.trains[k].id}) at {sec} s (step {step})";
                            int code = (tr.state == "waiting" ? 0 : tr.state == "running" ? 1 : 2) * 10000 + tr.haltIndex;
                            SameInt(e.code[sec], code, at + " state*10000+haltIndex");
                            Near(e.front[sec], tr.front, 1e-4, 1e-9, at + " front");
                            Near(e.speed[sec], tr.speed, 1e-8, 1e-9, at + " speed");
                            Near(e.dwell[sec], tr.dwellLeft, 1e-8, 1e-9, at + " dwellLeft");
                            if (sec % 10 == 0)
                            {
                                double hi = e.spanHi[sec / 10];
                                var span = AiTraffic.Span(tr);
                                bool onTrack = AiTraffic.SpanExact(tr, out double lo, out double hiExact);
                                if (tr.state == "waiting")
                                {
                                    Assert.IsNull(span, at + " span must be null while waiting");
                                    Assert.IsFalse(onTrack, at);
                                }
                                else
                                {
                                    Assert.IsNotNull(span, at + " span must exist on the track");
                                    Near(e.front[sec], lo, 1e-4, 1e-9, at + " span lo");
                                    Near(hi, hiExact, 1e-4, 1e-9, at + " span hi");
                                    Near(hi, span[1], 0.02, 1e-6, at + " float span hi");
                                }
                            }
                        }
                        if (sec == sc.samples - 1) break;
                    }
                    AiTraffic.Step(trains, dt, step * dt, limits, sc.player[step / 60]);
                }
            }
        }

        // ══════════════════════ ROAD TRAFFIC ══════════════════════

        [Test]
        public void Road_Idm_MatchesTheWeb()
        {
            Assert.Greater(file.road.Length, 0);
            foreach (var sc in file.road)
            {
                var lanes = new TrafficLane[sc.lanes.Length];
                for (int i = 0; i < lanes.Length; i++) lanes[i] = new TrafficLane { id = sc.lanes[i].id, length = sc.lanes[i].length };
                var vehicles = new TrafficVehicle[sc.vehicles.Length];
                for (int i = 0; i < vehicles.Length; i++)
                {
                    var v = sc.vehicles[i];
                    vehicles[i] = new TrafficVehicle { type = v.type, lane = v.lane, d = v.d, length = v.length, v0 = v.v0, kerb = v.kerb };
                }
                var traffic = RoadTraffic.Create(lanes, vehicles);

                var stops = new Dictionary<string, List<double>>();
                for (int k = 0; k < sc.stopLanes.Length; k++)
                {
                    if (!stops.TryGetValue(sc.stopLanes[k], out var l)) stops[sc.stopLanes[k]] = l = new List<double>();
                    l.Add(sc.stopPos[k]);
                }

                int count = vehicles.Length;
                int sample = 0;
                for (int i = 0; i <= sc.steps; i++)
                {
                    for (int k = 0; k < sc.toggleStep.Length; k++)
                        if (sc.toggleStep[k] == i) traffic.vehicles[sc.toggleVehicle[k]].active = sc.toggleActive[k] != 0;
                    if (i % sc.sampleEvery == 0)
                    {
                        for (int k = 0; k < count; k++)
                        {
                            var veh = traffic.vehicles[k];
                            string at = $"{sc.name} | vehicle {k} ({veh.lane}) at step {i} (sample {sample})";
                            Near(sc.expectD[sample * count + k], veh.d, 1e-6, 1e-8, at + " d");
                            Near(sc.expectV[sample * count + k], veh.v, 1e-6, 1e-8, at + " v");
                            Near(sc.expectWaiting[sample * count + k], veh.waiting, 1e-6, 1e-8, at + " waiting");
                        }
                        sample++;
                    }
                    if (i == sc.steps) break;
                    bool shut = sc.shutPeriod > 0 ? (i / sc.shutPeriod) % 2 == 1 : (i >= sc.shutFrom && i < sc.shutTo);
                    double dt = sc.longEvery > 0 && i % sc.longEvery == 0 ? sc.longDt : sc.dt;
                    RoadTraffic.Step(traffic, dt, shut && sc.stopLanes.Length > 0 ? stops : null);
                }
                SameInt(sc.samples, sample, sc.name + " sample count");
            }
        }

        [Test]
        public void Road_PlaceAlongLane_MatchesTheWeb()
        {
            foreach (var c in file.place)
            {
                var rng = new Mulberry32(c.seed);
                var got = RoadTraffic.PlaceAlongLane(c.laneLength, c.count, rng.Next);
                SameInt(c.expected.Length, got.Length, $"seed {c.seed}: count");
                for (int i = 0; i < got.Length; i++) Near(c.expected[i], got[i], 1e-12, 1e-12, $"seed {c.seed}: place {i}");
                Near(c.nextDraw, rng.Next(), 1e-12, 1e-12, $"seed {c.seed}: next random draw after placing");
            }
        }

        // ══════════════════════ RUN STATS ══════════════════════

        [Test]
        public void RunStats_Timelines_MatchTheWeb()
        {
            Assert.Greater(file.stats.Length, 0);
            foreach (var sc in file.stats)
            {
                var st = RunStats.Create();
                var e = sc.expect;
                int sample = 0;

                void Compare(int afterStep)
                {
                    string at = $"{sc.name} | after step {afterStep} (sample {sample})";
                    Near(e.energyKWh[sample], st.EnergyKWhExact, 1e-12, 1e-9, at + " energyKWh");
                    Near(e.regenKWh[sample], st.RegenKWhExact, 1e-12, 1e-9, at + " regenKWh");
                    Near(e.distanceM[sample], st.DistanceMExact, 1e-12, 1e-9, at + " distanceM");
                    Near(e.peakAccel[sample], st.PeakAccelExact, 1e-12, 1e-9, at + " peakAccel");
                    Near(e.peakDecel[sample], st.PeakDecelExact, 1e-12, 1e-9, at + " peakDecel");
                    Near(e.peakJerk[sample], st.PeakJerkExact, 1e-12, 1e-9, at + " peakJerk");
                    SameInt(e.emergencies[sample], st.emergencies, at + " emergencies");
                    Near(e.slipSeconds[sample], st.SlipSecondsExact, 1e-12, 1e-9, at + " slipSeconds");
                    Same(e.comfort[sample], st.ComfortRating(), at + " comfort");
                    sample++;
                }

                var train = new TrainState();
                for (int i = 0; i < sc.steps; i++)
                {
                    train.speedMps = sc.speed[i];
                    train.forceTraction = i < sc.traction.Length ? sc.traction[i] : 0f;
                    train.forceRegen = i < sc.regen.Length ? sc.regen[i] : 0f;
                    train.emergency = InRange(sc.emergencyRanges, i);
                    train.slipping = InRange(sc.slipRanges, i);
                    bool zero = Array.IndexOf(sc.zeroDtSteps, i) >= 0;
                    st.Update(train, zero ? 0.0 : sc.dt);
                    if ((i + 1) % sc.sampleEvery == 0) Compare(i);
                }
                Compare(sc.steps - 1); // the end
                SameInt(e.energyKWh.Length, sample, sc.name + " sample count");
                Same(e.finalComfort, st.ComfortRating(), sc.name + " final comfort");
                Near(e.finalRegenShare, st.RegenShareExact, 1e-12, 1e-9, sc.name + " regenShare");
                Near(e.finalEnergyKWh, st.EnergyKWhExact, 1e-12, 1e-9, sc.name + " final energy");
                Near(e.finalRegenKWh, st.RegenKWhExact, 1e-12, 1e-9, sc.name + " final regen");
                Near(e.finalDistanceM, st.DistanceMExact, 1e-12, 1e-9, sc.name + " final distance");
            }
        }

        // ══════════════════════ HORN ══════════════════════

        [Test]
        public void Horn_Timing_And_Meanings_MatchTheWeb()
        {
            Near(file.hornTiming.shortMax, HornTiming.ShortMax, 0, 0, "ShortMax");
            Near(file.hornTiming.longMax, HornTiming.LongMax, 0, 0, "LongMax");
            Near(file.hornTiming.gap, HornTiming.Gap, 0, 0, "Gap");
            for (int i = 0; i < file.hornMeaningCodes.Length; i++)
                Same(file.hornMeaningTexts[i], HornCodeMeaning.Get(file.hornMeaningCodes[i]), "meaning of '" + file.hornMeaningCodes[i] + "'");
            Assert.IsNull(HornCodeMeaning.Get("-- --"));
            foreach (var b in file.blastDurations) Same(b.symbol, HornReader.BlastSymbol(b.seconds), $"BlastSymbol({b.seconds:R})");
        }

        [Test]
        public void Horn_Reader_Timelines_MatchTheWeb()
        {
            Assert.Greater(file.horn.Length, 0);
            foreach (var sc in file.horn)
            {
                var reader = new HornReader();
                var events = new List<TsHornEvent>();
                int step = 0, sample = 0;
                for (int k = 0; k < sc.runs.Length; k++)
                {
                    bool down = k % 2 == 0;
                    for (int j = 0; j < sc.runs[k]; j++, step++)
                    {
                        string code = reader.Update(down, sc.dt);
                        if (code != null) events.Add(new TsHornEvent { step = step, code = code });
                        if ((step + 1) % sc.sampleEvery == 0)
                        {
                            string at = $"{sc.name} | step {step}";
                            Near(sc.held[sample], reader.held, 1e-9, 0, at + " held");
                            Near(sc.silence[sample], reader.silence, 1e-9, 0, at + " silence");
                            sample++;
                        }
                    }
                }
                SameInt(sc.totalSteps, step, sc.name + " total steps");
                SameInt(sc.events.Length, events.Count, sc.name + " number of finished codes");
                for (int i = 0; i < events.Count; i++)
                {
                    string at = $"{sc.name} | code #{i}";
                    SameInt(sc.events[i].step, events[i].step, at + " step");
                    Same(sc.events[i].code, events[i].code, at + " code");
                    SameInt(sc.events[i].hasLong, HornReader.HasLongBlast(events[i].code) ? 1 : 0, at + " HasLongBlast");
                    Same(sc.events[i].meaning, HornCodeMeaning.Get(events[i].code), at + " meaning");
                }
                SameInt(sc.finalOn, reader.on ? 1 : 0, sc.name + " on");
                SameInt(sc.finalBlastCount, reader.blasts.Count, sc.name + " pending blasts");
                Same(sc.finalBlasts, string.Join("|", reader.blasts), sc.name + " pending blasts");
                Same(sc.lastCode, reader.lastCode, sc.name + " lastCode");
            }
            Assert.IsFalse(HornReader.HasLongBlast(null));
            Assert.IsFalse(HornReader.HasLongBlast("o o"));
            Assert.IsTrue(HornReader.HasLongBlast("o --"));
        }

        // ══════════════════════ WEATHER ══════════════════════

        [Test]
        public void Weather_ClimateFor_MatchesTheWeb()
        {
            Assert.Greater(file.climates.Length, 0);
            foreach (var c in file.climates)
                Same(c.expected, WeatherTimeline.ClimateFor(c.routeId, c.hasBiome ? c.biome : null), $"ClimateFor('{c.routeId}', '{(c.hasBiome ? c.biome : "undefined")}')");
        }

        [Test]
        public void Weather_Timelines_MatchTheWeb()
        {
            Assert.Greater(file.weather.Length, 0);
            foreach (var c in file.weather)
            {
                string name = $"{c.climate}/{c.timeKey}/seed {c.seed:R}{(c.hasLength ? "/len " + c.lengthS : "")}";
                int seed = unchecked((int)(uint)(long)c.seed);
                var tl = c.hasLength ? WeatherTimeline.Create(seed, c.climate, c.timeKey, c.lengthS) : WeatherTimeline.Create(seed, c.climate, c.timeKey);

                // the keyframes (proves the PRNG and every draw, in order)
                SameInt(c.keyT.Length, tl.keys.Count, name + " keyframe count");
                for (int i = 0; i < tl.keys.Count; i++)
                {
                    var k = tl.keys[i];
                    string at = $"{name} key {i}";
                    Near(c.keyT[i], k.t, 1e-12, 1e-11, at + " t");
                    Near(c.keyFog[i], k.fog, 1e-12, 1e-11, at + " fog");
                    Near(c.keyRain[i], k.rain, 1e-12, 1e-11, at + " rain");
                    Near(c.keyCloud[i], k.cloud, 1e-12, 1e-11, at + " cloud");
                    Same(c.keySay[i], k.say, at + " say");
                }

                // weatherAt and viewHidden at many times (key times and +-0.25 s around them, the far end)
                var mix = new WeatherMix();
                for (int i = 0; i < c.times.Length; i++)
                {
                    tl.WeatherAt(c.times[i], mix);
                    string at = $"{name} t={c.times[i]:R}";
                    Near(c.fog[i], mix.fog, 1e-12, 1e-9, at + " fog");
                    Near(c.rain[i], mix.rain, 1e-12, 1e-9, at + " rain");
                    Near(c.cloud[i], mix.cloud, 1e-12, 1e-9, at + " cloud");
                    SameInt(c.hidden[i], WeatherTimeline.ViewHidden(mix.fog, mix.rain) ? 1 : 0, at + " ViewHidden");
                }

                // news in 0.5 s windows (t0, t1]
                var gotStep = new List<int>();
                var gotMsg = new List<string>();
                var buf = new List<string>();
                for (int i = 0; i * 0.5 < c.newsHorizon; i++)
                {
                    buf.Clear();
                    tl.News(i * 0.5, i * 0.5 + 0.5, buf);
                    foreach (var m in buf) { gotStep.Add(i); gotMsg.Add(m); }
                }
                SameInt(c.newsStep.Length, gotStep.Count, name + " number of announcements");
                for (int i = 0; i < gotStep.Count; i++)
                {
                    SameInt(c.newsStep[i], gotStep[i], $"{name} announcement {i} window");
                    Same(c.newsMsg[i], gotMsg[i], $"{name} announcement {i} text");
                }
                var all = tl.News(-1, 1e12);
                SameInt(c.newsAll.Length, all.Count, name + " all announcements");
                for (int i = 0; i < all.Count; i++) Same(c.newsAll[i], all[i], $"{name} all announcement {i}");
            }
        }

        [Test]
        public void Weather_Params_And_Say_MatchTheWeb()
        {
            var p = file.weatherParams;
            for (int i = 0; i < file.weatherParamFog.Length; i++)
            {
                double f = file.weatherParamFog[i], r = file.weatherParamRain[i], c = file.weatherParamCloud[i];
                var w = WeatherTimeline.ParamsFor(f, r, c);
                string at = $"ParamsFor(fog {f:R}, rain {r:R}, cloud {c:R})";
                Near(p.fogNear[i], w.fogNear, 1e-12, 1e-11, at + " fogNear");
                Near(p.fogFar[i], w.fogFar, 1e-12, 1e-11, at + " fogFar");
                Near(p.sunScale[i], w.sunScale, 1e-12, 1e-11, at + " sunScale");
                Near(p.hemiScale[i], w.hemiScale, 1e-12, 1e-11, at + " hemiScale");
                Near(p.haze[i], w.haze, 1e-12, 1e-11, at + " haze");
                Near(p.halo[i], w.halo, 1e-12, 1e-11, at + " halo");
                Near(p.rainTint[i], w.rainTint, 1e-12, 1e-11, at + " rainTint");
                SameInt(p.hidden[i], WeatherTimeline.ViewHidden(f, r) ? 1 : 0, at + " ViewHidden");
            }
            var d = WeatherTimeline.ParamsFor(0, 0, 0);
            var e = file.weatherParamDefault;
            Near(e.fogNear, d.fogNear, 1e-12, 1e-11, "default fogNear");
            Near(e.fogFar, d.fogFar, 1e-12, 1e-11, "default fogFar");
            Near(e.sunScale, d.sunScale, 0, 0, "default sunScale");
            Near(e.haze, d.haze, 0, 0, "default haze");

            for (int i = 0; i < file.weatherSayKeys.Length; i++)
                Same(file.weatherSayTexts[i], WeatherTimeline.Say[file.weatherSayKeys[i]], "WEATHER_SAY." + file.weatherSayKeys[i]);
            SameInt(file.weatherSayKeys.Length, WeatherTimeline.Say.Count, "number of WEATHER_SAY entries");
        }

        [Test]
        public void Weather_Run_FrameByFrame_MatchesTheWeb()
        {
            Assert.Greater(file.weatherRuns.Length, 0);
            foreach (var sc in file.weatherRuns)
            {
                var run = WeatherRun.Create(sc.seed, sc.climate, sc.timeKey);
                Near(sc.initialFog, run.live.fog, 1e-12, 1e-9, sc.name + " initial fog");
                Near(sc.initialRain, run.live.rain, 1e-12, 1e-9, sc.name + " initial rain");
                Near(sc.initialCloud, run.live.cloud, 1e-12, 1e-9, sc.name + " initial cloud");

                var rng = new Mulberry32(sc.deltaSeed);
                var news = new List<string>();
                var gotFrames = new List<int>();
                var gotMsg = new List<string>();
                int sample = 0;
                for (int i = 0; i < sc.frames; i++)
                {
                    // the script's rule: a 0.6 s hiccup every 211th frame, a zero frame every 97th, else 8-48 ms; as a float
                    double raw = i % 211 == 210 ? 0.6 : i % 97 == 96 ? 0.0 : 0.008 + rng.Next() * 0.04;
                    double delta = (double)(float)raw;
                    if (i == sc.offsetFrame) run.offset = sc.offsetValue;
                    news.Clear();
                    run.Tick(delta, i >= sc.changingFrom, news);
                    foreach (var m in news) { gotFrames.Add(i); gotMsg.Add(m); }
                    if ((i + 1) % sc.sampleEvery == 0)
                    {
                        string at = $"{sc.name} | frame {i}";
                        Near(sc.fog[sample], run.live.fog, 1e-12, 1e-9, at + " fog");
                        Near(sc.rain[sample], run.live.rain, 1e-12, 1e-9, at + " rain");
                        Near(sc.cloud[sample], run.live.cloud, 1e-12, 1e-9, at + " cloud");
                        Near(sc.clock[sample], run.clock, 1e-9, 1e-12, at + " clock");
                        Near(sc.told[sample], run.told, 1e-9, 1e-12, at + " told");
                        sample++;
                    }
                }
                SameInt(sc.fog.Length, sample, sc.name + " sample count");
                SameInt(sc.newsFrame.Length, gotFrames.Count, sc.name + " number of toasts");
                for (int i = 0; i < gotFrames.Count; i++)
                {
                    SameInt(sc.newsFrame[i], gotFrames[i], $"{sc.name} toast {i} frame");
                    Same(sc.newsMsg[i], gotMsg[i], $"{sc.name} toast {i} text");
                }
            }
        }
    }
}
