// AudioGoldenTests — the pure audio logic (Scripts/Audio: RailSounds, RailAcoustics + JointScheduler, Announcements,
// AudioManifest) against values computed by the web's own modules (TestData/audio.json, written by
// web/scripts/golden/audio.mjs; never typed by hand), plus the exported manifest and the converted clips.
//
//   classification + rail plan: real rail/sounds.json, reversed/shuffled, with additions and junk, empty
//   joints: specialJoints, nextJoint probes and whole walks (real legs' railJoints + synthetic LWR/LC configs)
//   axles: trainAxles for LHB/ICF/freight formations; schedule: the scheduleJoints loop over driven profiles
//   inverter tone, band weights, Doppler, time to joint, joint gain, nearestLineS, announcement texts

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Audio;
using BharatRailSim.Core;

namespace BharatRailSim.Tests
{
    [Serializable] public class AuName { public string name, slot; }
    [Serializable] public class AuEntry { public string file; public float recordedSpeedKmh; public bool containsHorn; }
    [Serializable] public class AuPlanItem { public string file, name, slot, group; public double speed; public bool containsHorn; public string[] alternates; }
    [Serializable] public class AuPlan { public string id; public AuEntry[] entries; public AuPlanItem[] items; }
    [Serializable] public class AuSpan { public double from, to; }
    [Serializable] public class AuConfig { public string id, routeId; public double spacing, lwrSpacing; public AuSpan[] lwr, turnouts; public double[] levelCrossings; }
    [Serializable] public class AuJoint { public double s; public string kind; }
    [Serializable] public class AuSpecials { public string config; public AuJoint[] joints; }
    [Serializable] public class AuWalk { public string config; public int dir; public double start; public double[] s; public string[] kind; }
    [Serializable] public class AuProbe { public string config; public double s; public int dir; public double js; public string kind; }
    [Serializable] public class AuAxle { public double offset, vehicleCenter; public int vehicle, bogie, axle; public string kind; }
    [Serializable] public class AuAxles { public string coachType; public int count; public AuAxle[] axles; }
    [Serializable] public class AuFrame { public double front, v; public int dir; }
    [Serializable] public class AuImpact { public int frame, axle; public double s, t; public string kind; }
    [Serializable] public class AuSchedule { public string id, config, coachType; public int count; public double firstCoachCenter, secondCoachCenter, lookahead; public AuFrame[] frames; public AuImpact[] impacts; }
    [Serializable] public class AuGain { public string kind; public bool loco; public double v, along, lat, h, g; }
    [Serializable] public class AuTone { public double v, freq, motorHz; public int pulses; }
    [Serializable] public class AuBand { public double[] speeds; public double kmh; public double[] w; }
    [Serializable] public class AuDoppler { public double sx, sz, svx, svz, lx, lz, lvx, lvz, f; }
    [Serializable] public class AuTtj { public double axleS, jointS, v, t; public int dir; public bool infinite; }
    [Serializable] public class AuNearest { public string route; public double cx, cz, around, from, s; public bool hasFrom; }
    [Serializable] public class AuStation { public string id, name, hindi; }
    [Serializable] public class AuAnnouncement { public AuStation origin, destination, station; public int platform; public string hindi, english; }

    [Serializable]
    public class AuFile
    {
        public AuName[] classify;
        public AuPlan[] plans;
        public AuConfig[] configs;
        public AuSpecials[] specials;
        public AuWalk[] walks;
        public AuProbe[] nextJoint;
        public AuAxles[] axles;
        public AuSchedule[] schedules;
        public AuGain[] gains;
        public AuTone[] tones;
        public AuBand[] bands;
        public AuDoppler[] doppler;
        public AuTtj[] timeToJoint;
        public AuNearest[] nearest;
        public AuAnnouncement[] announcements;
    }

    public class AudioGoldenTests
    {
        private static AuFile file;
        private static readonly string AudioRoot = Path.Combine(Application.dataPath, "_Game", "Audio", "Resources", "Audio");

        private static AuFile Data()
        {
            if (file != null) return file;
            string cfg = Path.Combine(Application.dataPath, "_Game", "Data", "Config", "game-config.json");
            ConfigLoader.LoadFromJson(File.ReadAllText(cfg));
            file = JsonUtility.FromJson<AuFile>(File.ReadAllText(Path.Combine(Application.dataPath, "Tests/EditMode/TestData/audio.json")));
            return file;
        }

        private static AudioManifest Manifest() => AudioManifest.FromJson(
            File.ReadAllText(Path.Combine(AudioRoot, "audio.json")),
            File.ReadAllText(Path.Combine(AudioRoot, "rail", "sounds.json")),
            File.ReadAllText(Path.Combine(AudioRoot, "horns", "horns.json")),
            File.ReadAllText(Path.Combine(AudioRoot, "clips.json")));

        private static void Near(double exp, double got, double rel, string what)
        {
            double tol = Math.Max(1e-12, Math.Abs(exp) * rel);
            if (Math.Abs(exp - got) > tol) Assert.Fail($"{what}: expected {exp:R}, got {got:R}");
        }

        private static Dictionary<string, RailJoints> configs;

        private static RailJoints Cfg(string id)
        {
            if (configs == null)
            {
                configs = new Dictionary<string, RailJoints>();
                foreach (var c in Data().configs)
                    configs[c.id] = new RailJoints
                    {
                        spacing = c.spacing,
                        lwrSpacing = c.lwrSpacing,
                        lwr = c.lwr.Select(r => new RailJointSpan { from = r.from, to = r.to }).ToArray(),
                        turnouts = c.turnouts.Select(t => new[] { t.from, t.to }).ToArray(),
                        levelCrossings = c.levelCrossings ?? Array.Empty<double>(),
                    };
            }
            return configs[id];
        }

        // ------------------------------------------------------------ rail recordings

        [Test]
        public void ClassifyRailSound_MatchesWeb()
        {
            var d = Data();
            Assert.Greater(d.classify.Length, 30);
            foreach (var c in d.classify)
                Assert.AreEqual(c.slot, RailSounds.Classify(c.name)?.slot ?? "", c.name);
        }

        private static void ComparePlan(string what, AuPlanItem[] exp, List<RailPlanItem> got)
        {
            Assert.AreEqual(exp.Length, got.Count, what + ": plan length (" + string.Join(",", got.Select(g => g.name)) + ")");
            for (int i = 0; i < exp.Length; i++)
            {
                var e = exp[i];
                var g = got[i];
                string at = $"{what} item {i} ({e.name})";
                Assert.AreEqual(e.file, g.file, at + " file");
                Assert.AreEqual(e.name, g.name, at + " name");
                Assert.AreEqual(e.slot, g.slot, at + " slot");
                Assert.AreEqual(e.group, g.group, at + " group");
                Assert.AreEqual(e.speed, g.speed, 1e-9, at + " speed");
                Assert.AreEqual(e.containsHorn, g.entry.containsHorn, at + " containsHorn");
                CollectionAssert.AreEqual(e.alternates, g.alternates.Select(a => a.name).ToArray(), at + " alternates");
            }
        }

        [Test]
        public void PlanRailSounds_IndicesFromTheWeb_MatchWeb()
        {
            var d = Data();
            Assert.AreEqual(5, d.plans.Length);
            foreach (var p in d.plans)
            {
                var index = p.entries.Select(e => new RailIndexEntry { file = e.file, recordedSpeedKmh = e.recordedSpeedKmh, containsHorn = e.containsHorn }).ToList();
                ComparePlan(p.id, p.items, RailSounds.Plan(index));
            }
        }

        [Test]
        public void PlanRailSounds_ImportedSoundsJson_MatchesWebRealPlan()
        {
            var real = Data().plans.First(p => p.id == "real");
            var m = Manifest();
            ComparePlan("Resources Audio/rail/sounds.json", real.items, m.RailPlan);
            // every planned file (and alternate) was converted into Resources
            foreach (var p in m.RailPlan)
                foreach (var it in new[] { p }.Concat(p.alternates))
                    Assert.IsTrue(File.Exists(Path.Combine(AudioRoot, "rail", it.name + ".wav")), it.Resource + " missing");
        }

        // ------------------------------------------------------------ joints

        [Test]
        public void RouteRailJoints_FromRouteJson_MatchWeb()
        {
            foreach (var c in Data().configs.Where(c => c.routeId != ""))
            {
                var r = RouteLoader.LoadById(c.routeId);
                Assert.IsNotNull(r, c.routeId);
                var got = RailJoints.FromRoute(r.railJoints);
                var exp = Cfg(c.id);
                Assert.AreEqual(exp.spacing, got.spacing, c.id + " spacing");
                Assert.AreEqual(exp.lwrSpacing, got.lwrSpacing, c.id + " lwrSpacing");
                CollectionAssert.AreEqual(exp.lwr.Select(x => x.from).ToArray(), got.lwr.Select(x => x.from).ToArray(), c.id + " lwr from");
                CollectionAssert.AreEqual(exp.lwr.Select(x => x.to).ToArray(), got.lwr.Select(x => x.to).ToArray(), c.id + " lwr to");
                CollectionAssert.AreEqual(exp.turnouts.SelectMany(t => t).ToArray(), got.turnouts.SelectMany(t => t).ToArray(), c.id + " turnouts");
                CollectionAssert.AreEqual(exp.levelCrossings, got.levelCrossings, c.id + " levelCrossings");
                Assert.Greater(got.turnouts.Length, 0, c.id + " has turnouts");
            }
        }

        [Test]
        public void SpecialJoints_MatchWeb()
        {
            foreach (var sp in Data().specials)
            {
                var got = RailAcoustics.SpecialJoints(Cfg(sp.config));
                Assert.AreEqual(sp.joints.Length, got.Length, sp.config);
                for (int i = 0; i < got.Length; i++)
                {
                    Assert.AreEqual(sp.joints[i].s, got[i].s, 1e-9, $"{sp.config} special {i}");
                    Assert.AreEqual(sp.joints[i].kind, got[i].kind, $"{sp.config} special {i}");
                }
            }
        }

        [Test]
        public void NextJoint_Probes_MatchWeb()
        {
            var d = Data();
            Assert.Greater(d.nextJoint.Length, 1000);
            foreach (var p in d.nextJoint)
            {
                var j = RailAcoustics.NextJoint(p.s, p.dir, Cfg(p.config));
                string at = $"{p.config} nextJoint({p.s:R}, {p.dir})";
                Near(p.js, j.s, 1e-12, at);
                Assert.AreEqual(p.kind, j.kind, at + " kind");
            }
        }

        [Test]
        public void NextJoint_WholeWalks_MatchWeb()
        {
            int n = 0;
            foreach (var w in Data().walks)
            {
                var cfg = Cfg(w.config);
                var sp = RailAcoustics.SpecialJoints(cfg);
                double x = w.start;
                for (int i = 0; i < w.s.Length; i++)
                {
                    var j = RailAcoustics.NextJoint(x, w.dir, cfg, sp);
                    string at = $"{w.config} walk dir {w.dir} from {w.start} step {i}";
                    Near(w.s[i], j.s, 1e-12, at);
                    Assert.AreEqual(w.kind[i], j.kind, at + " kind");
                    x = w.s[i];
                    n++;
                }
            }
            Assert.Greater(n, 10000);
        }

        [Test]
        public void TrainAxles_Formations_MatchWeb()
        {
            foreach (var f in Data().axles)
            {
                var got = RailAcoustics.TrainAxles(f.coachType, f.count);
                Assert.AreEqual(f.axles.Length, got.Length, $"{f.coachType} x{f.count} axle count");
                for (int i = 0; i < got.Length; i++)
                {
                    var e = f.axles[i];
                    var g = got[i];
                    string at = $"{f.coachType} x{f.count} axle {i}";
                    Assert.AreEqual(e.offset, g.offset, 1e-9, at + " offset");
                    Assert.AreEqual(e.vehicleCenter, g.vehicleCenter, 1e-9, at + " vehicleCenter");
                    Assert.AreEqual(e.vehicle, g.vehicle, at + " vehicle");
                    Assert.AreEqual(e.bogie, g.bogie, at + " bogie");
                    Assert.AreEqual(e.axle, g.axle, at + " axle");
                    Assert.AreEqual(e.kind, g.kind, at + " kind");
                }
            }
        }

        [Test]
        public void JointScheduler_DrivenProfiles_MatchWeb()
        {
            foreach (var sc in Data().schedules)
            {
                var s = new JointScheduler();
                s.SetJoints(Cfg(sc.config));
                s.SetFormation(sc.coachType, sc.count);
                Assert.AreEqual(sc.firstCoachCenter, s.FirstCoachCenter, 1e-9, sc.id + " firstCoachCenter");
                s.SetFormation(sc.coachType, sc.count, 2); // a van behind the loco: the listener sits one coach further back
                Assert.AreEqual(sc.secondCoachCenter, s.FirstCoachCenter, 1e-9, sc.id + " secondCoachCenter");
                s.SetFormation(sc.coachType, sc.count);
                var got = new List<(int frame, JointImpact imp)>();
                var buf = new List<JointImpact>();
                for (int f = 0; f < sc.frames.Length; f++)
                {
                    buf.Clear();
                    s.Schedule(sc.frames[f].front, sc.frames[f].v, sc.frames[f].dir, sc.lookahead, buf);
                    foreach (var imp in buf) got.Add((f, imp));
                }
                Assert.AreEqual(sc.impacts.Length, got.Count, sc.id + " impact count");
                for (int i = 0; i < got.Count; i++)
                {
                    var e = sc.impacts[i];
                    var g = got[i];
                    string at = $"{sc.id} impact {i}";
                    Assert.AreEqual(e.frame, g.frame, at + " frame");
                    Assert.AreEqual(e.axle, g.imp.axle, at + " axle");
                    Near(e.s, g.imp.joint.s, 1e-12, at + " joint s");
                    Assert.AreEqual(e.kind, g.imp.joint.kind, at + " kind");
                    Near(e.t, g.imp.t, 1e-9, at + " t");
                }
                Assert.Greater(got.Count, 50, sc.id); // every scenario really schedules impacts
            }
        }

        [Test]
        public void JointGain_MatchesWeb()
        {
            var mix = Manifest().Mix;
            foreach (var c in Data().gains)
                Near(c.g, RailAcoustics.JointGain(mix, c.kind, c.loco, c.v, c.along, c.lat, c.h), 1e-6, $"gain {c.kind} v={c.v}");
        }

        // ------------------------------------------------------------ tones, bands, Doppler

        [Test]
        public void InverterTone_MatchesWeb()
        {
            foreach (var t in Data().tones)
            {
                var g = RailAcoustics.InverterTone(t.v);
                Assert.AreEqual(t.pulses, g.pulses, $"pulses at v={t.v}");
                Near(t.freq, g.freq, 1e-6, $"freq at v={t.v}");
                Near(t.motorHz, g.motorHz, 1e-6, $"motorHz at v={t.v}");
            }
        }

        [Test]
        public void BandWeights_MatchWeb()
        {
            foreach (var b in Data().bands)
            {
                var w = RailAcoustics.BandWeights(b.speeds, b.kmh);
                Assert.AreEqual(b.w.Length, w.Length);
                for (int i = 0; i < w.Length; i++) Assert.AreEqual(b.w[i], w[i], 1e-12, $"bands [{string.Join(",", b.speeds)}] at {b.kmh} km/h, band {i}");
            }
        }

        [Test]
        public void DopplerFactor_MatchesWeb()
        {
            foreach (var c in Data().doppler)
                Near(c.f, RailAcoustics.DopplerFactor(c.sx, c.sz, c.svx, c.svz, c.lx, c.lz, c.lvx, c.lvz), 1e-12, "doppler");
        }

        [Test]
        public void TimeToJoint_MatchesWeb()
        {
            foreach (var c in Data().timeToJoint)
            {
                double t = RailAcoustics.TimeToJoint(c.axleS, c.jointS, c.v, c.dir);
                if (c.infinite) Assert.IsTrue(double.IsPositiveInfinity(t), "infinite");
                else Near(c.t, t, 1e-12, "timeToJoint");
            }
        }

        // ------------------------------------------------------------ listener

        // the curved test route of web railAcoustics.test.js (R 600 m, then 400 m the other way, then straight)
        private static void TestRoute(double s, out double x, out double z)
        {
            const double R1 = 600, R2 = 400, A = 900, B = 1500;
            double h;
            if (s < A)
            {
                x = R1 * Math.Sin(s / R1);
                z = R1 * (1 - Math.Cos(s / R1));
            }
            else
            {
                double x0 = R1 * Math.Sin(A / R1);
                double z0 = R1 * (1 - Math.Cos(A / R1));
                double h0 = A / R1;
                double u = Math.Min(s, B) - A;
                double cx = x0 + R2 * Math.Sin(h0);
                double cz = z0 - R2 * Math.Cos(h0);
                h = h0 - u / R2;
                x = cx - R2 * Math.Sin(h);
                z = cz + R2 * Math.Cos(h);
                if (s > B)
                {
                    x += (s - B) * Math.Cos(h);
                    z += (s - B) * Math.Sin(h);
                }
            }
        }

        [Test]
        public void NearestLineS_CurvedTestRoute_MatchesWebExactly()
        {
            var cases = Data().nearest.Where(c => c.route == "test").ToArray();
            Assert.Greater(cases.Length, 200);
            foreach (var c in cases)
            {
                double got = RailAcoustics.NearestLineS(TestRoute, c.cx, c.cz, c.around, c.hasFrom ? c.from : (double?)null);
                Assert.AreEqual(c.s, got, 1e-9, $"nearestLineS({c.cx:R}, {c.cz:R}, around {c.around:R}, from {(c.hasFrom ? c.from.ToString("R") : "null")})");
            }
        }

        [Test]
        public void NearestLineS_RealLegs_MatchWebWithinTheFloatSampler()
        {
            // the C# Route samples in float: a near-tie between two lattice points may resolve 1 m apart
            foreach (var g in Data().nearest.Where(c => c.route != "test").GroupBy(c => c.route))
            {
                var route = RouteLoader.BuildRoute(RouteLoader.LoadById(g.Key));
                var sampler = RailAcoustics.SamplerFor(route);
                int exact = 0, n = 0;
                foreach (var c in g)
                {
                    double got = RailAcoustics.NearestLineS(sampler, c.cx, c.cz, c.around, c.hasFrom ? c.from : (double?)null);
                    Assert.LessOrEqual(Math.Abs(got - c.s), 1.0 + 1e-9, $"{g.Key}: nearestLineS around {c.around:R} expected {c.s:R} got {got:R}");
                    if (Math.Abs(got - c.s) < 1e-9) exact++;
                    n++;
                }
                Assert.GreaterOrEqual(exact, n * 95 / 100, $"{g.Key}: {exact}/{n} exact");
            }
        }

        // ------------------------------------------------------------ announcements

        [Test]
        public void ArrivalAnnouncement_RealStations_MatchWeb()
        {
            var d = Data();
            Assert.Greater(d.announcements.Length, 10);
            AnnouncementStation S(AuStation s) => new AnnouncementStation { id = s.id, name = s.name, hindi = s.hindi };
            foreach (var a in d.announcements)
            {
                var got = Announcements.ArrivalAnnouncement(S(a.origin), S(a.destination), S(a.station), a.platform);
                Assert.AreEqual(a.hindi, got.hindi, $"{a.origin.id}->{a.destination.id} at {a.station.id} pf {a.platform} (Hindi)");
                Assert.AreEqual(a.english, got.english, $"{a.origin.id}->{a.destination.id} at {a.station.id} pf {a.platform} (English)");
            }
        }

        // ------------------------------------------------------------ manifest + converted clips

        [Test]
        public void Manifest_LevelsGroupsAndFiles_AreComplete()
        {
            var m = Manifest();
            Assert.Greater(m.Levels.Count, 30);
            var typed = new HashSet<string>(AudioManifest.TypedMixNames());
            foreach (var kv in m.Levels)
            {
                Assert.IsTrue(typed.Contains(kv.Key), $"MIX.{kv.Key} has no AudioMix field");
                Assert.AreEqual(kv.Value, AudioManifest.TypedMix(m.Mix, kv.Key), 0f, $"MIX.{kv.Key}");
                Assert.AreEqual(kv.Value, m.Level(kv.Key), 0f);
            }
            Assert.AreEqual(m.Levels.Count, typed.Count, "AudioMix has a field the web MIX lacks");
            CollectionAssert.AreEquivalent(new[] { "rain", "night", "day", "wind", "road", "kids", "aiPass" }, m.OnDemand.Keys.ToArray());
            Assert.AreEqual(RailSounds.Rules.Length, m.RailRules.Length);
            for (int i = 0; i < m.RailRules.Length; i++)
            {
                Assert.AreEqual(m.RailRules[i].slot, RailSounds.Rules[i].slot, "rule order");
                Assert.AreEqual(m.RailRules[i].multi, RailSounds.Rules[i].multi, m.RailRules[i].slot);
                Assert.AreEqual(m.RailRules[i].bed, RailSounds.Rules[i].bed, m.RailRules[i].slot);
                Assert.AreEqual(m.RailRules[i].group, RailSounds.Rules[i].group, m.RailRules[i].slot);
            }
            Assert.AreEqual(0.14f, m.Engine.lookahead, 1e-6f, "LOOKAHEAD");
            Assert.IsNotNull(m.Engine.Perspective("cab"));
            foreach (var key in m.OnDemand.Values.SelectMany(k => k))
                Assert.IsNotNull(m.FileFor(key), $"ON_DEMAND key {key} has no file");
            foreach (var key in m.Looped)
            {
                var f = m.FileFor(key);
                Assert.IsNotNull(f, key);
                Assert.IsTrue(m.Clip(f.resource).seamlessBaked, key + " loop is baked");
            }
            Assert.AreEqual(4, m.Horns.Count); // three player horns (the CC0 one added 2026-12) and one distant
            Assert.IsNotNull(m.Horn("kerala-single"));
        }

        [Test]
        public void ConvertedClips_EveryFileExistsWithItsCredits()
        {
            var m = Manifest();
            foreach (var f in m.Files)
            {
                string wav = Path.Combine(AudioRoot, f.folder, f.name + ".wav");
                Assert.IsTrue(File.Exists(wav), wav);
                var c = m.Clip(f.resource);
                Assert.IsNotNull(c, f.resource + " in clips.json");
                Assert.Greater(c.samples, 0, f.resource);
                long bytes = new FileInfo(wav).Length;
                Assert.AreEqual(44 + (long)c.samples * c.channels * 2, bytes, f.resource + " WAV size");
            }
            foreach (var folder in new[] { "rail", "horns", "ambience", "misc" })
                Assert.IsTrue(File.Exists(Path.Combine(AudioRoot, folder, "CREDITS.md")), folder + "/CREDITS.md");
            // player horn loop points inside the clip, in samples (sample-accurate WAV, PCM import)
            foreach (var h in m.Horns.Where(h => h.IsPlayer))
            {
                var c = m.Clip(h.resource);
                Assert.AreEqual(Math.Round(h.loopStart * c.sampleRate), c.loopStartSample, 1, h.id);
                Assert.Less(c.loopEndSample, c.samples, h.id);
                Assert.AreEqual("pcm", c.format, h.id);
            }
        }
    }
}
