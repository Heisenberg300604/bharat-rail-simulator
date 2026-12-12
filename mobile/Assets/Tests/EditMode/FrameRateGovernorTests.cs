// FrameRateGovernorTests — adaptive quality decisions (Core/FrameRateGovernor.cs) fed with synthetic frame times,
// and the GPU name -> starting tier table (QualityTier.Classify). Not golden tests: the web has no equivalent.

using BharatRailSim.Core;
using NUnit.Framework;

namespace BharatRailSim.Tests
{
    public class FrameRateGovernorTests
    {
        private const int High = 6, HighScaled = 5, Medium = 4;

        /// <summary>Feed `seconds` of frames of `ms` each (and work time `workMs`); returns the changes seen.</summary>
        private static (int downs, int ups) Feed(FrameRateGovernor g, float ms, float seconds, float workMs = -1f)
        {
            int downs = 0, ups = 0;
            for (float t = 0; t < seconds; t += ms / 1000f)
            {
                var c = g.Push(ms, workMs);
                if (c == FrameRateGovernor.Change.Down) downs++;
                if (c == FrameRateGovernor.Change.Up) ups++;
            }
            return (downs, ups);
        }

        [Test]
        public void LadderStepsScaleBeforeTier()
        {
            var l = FrameRateGovernor.Ladder;
            Assert.AreEqual(Tier.High, l[High].tier); Assert.AreEqual(1f, l[High].scale, 1e-6);
            Assert.AreEqual(Tier.High, l[HighScaled].tier); Assert.Less(l[HighScaled].scale, 1f);
            Assert.AreEqual(Tier.Medium, l[Medium].tier);
            for (int i = 1; i < l.Length; i++)
                Assert.IsTrue(l[i].tier > l[i - 1].tier || l[i].tier == l[i - 1].tier && l[i].scale > l[i - 1].scale, $"ladder order at {i}");
            Assert.AreEqual(High, FrameRateGovernor.StartLevel(Tier.High));
            Assert.AreEqual(QualityTier.DefaultScale(Tier.Medium), l[FrameRateGovernor.StartLevel(Tier.Medium)].scale, 1e-6);
            Assert.AreEqual(QualityTier.DefaultScale(Tier.Low), l[FrameRateGovernor.StartLevel(Tier.Low)].scale, 1e-6);
        }

        [Test]
        public void StaysPutAtSixtyFps()
        {
            var g = new FrameRateGovernor(High);
            var (d, u) = Feed(g, 16.67f, 120f);
            Assert.AreEqual(0, d); Assert.AreEqual(0, u);
            Assert.AreEqual(High, g.LevelIndex);
        }

        [Test]
        public void VsyncHalfRateStepsDownAfterAboutFiveSeconds()
        {
            var g = new FrameRateGovernor(High);
            // 2 s settle + 5 slow 1 s chunks: still on High after 6.5 s, one step down by 7.5 s
            Feed(g, 33.3f, 6.5f);
            Assert.AreEqual(High, g.LevelIndex);
            var (d, _) = Feed(g, 33.3f, 1.0f);
            Assert.AreEqual(1, d);
            Assert.AreEqual(HighScaled, g.LevelIndex, "first the render scale, same tier");
            Assert.AreEqual(Tier.High, g.Current.tier);
        }

        [Test]
        public void KeepsSteppingDownToTheFloorWhileSlow()
        {
            var g = new FrameRateGovernor(High);
            var (d, u) = Feed(g, 33.3f, 120f);
            Assert.AreEqual(High, d, "six steps, High 100% to Low 50%");
            Assert.AreEqual(0, u);
            Assert.AreEqual(0, g.LevelIndex);
            Assert.AreEqual(Tier.Low, g.Current.tier);
        }

        [Test]
        public void HitchesAndSpikesDoNotStepDown()
        {
            var g = new FrameRateGovernor(High);
            int downs = 0;
            for (int i = 0; i < 60 * 30; i++)
            {
                float ms = i % 10 == 0 ? 40f : 16.67f;    // one janky frame in ten: the median stays on budget
                if (i % 600 == 0) ms = 900f;               // a loading hitch now and then: ignored
                if (g.Push(ms) == FrameRateGovernor.Change.Down) downs++;
            }
            Assert.AreEqual(0, downs);
            Assert.AreEqual(High, g.LevelIndex);
        }

        [Test]
        public void BorderlineBetweenThresholdsDoesNothing()
        {
            // 17.6 ms: above "good" (17.2) but not "slow" (18): neither streak builds
            var g = new FrameRateGovernor(Medium);
            var (d, u) = Feed(g, 17.6f, 300f);
            Assert.AreEqual(0, d); Assert.AreEqual(0, u);
        }

        [Test]
        public void StepsUpOnlyAfterLongStableHeadroom()
        {
            var g = new FrameRateGovernor(Medium);
            // 30 s on target with clear headroom: not yet
            var (_, u) = Feed(g, 16.67f, 30f, 9f);
            Assert.AreEqual(0, u);
            // no headroom (work 15 ms of 16.7): never, however long
            g.Interrupt();
            (_, u) = Feed(g, 16.67f, 200f, 15f);
            Assert.AreEqual(0, u);
            Assert.AreEqual(Medium, g.LevelIndex);
            // clear headroom for 40+ s: one step
            (_, u) = Feed(g, 16.67f, 45f, 9f);
            Assert.AreEqual(1, u);
            Assert.AreEqual(Medium + 1, g.LevelIndex);
        }

        [Test]
        public void NeverOscillatesWhenTheLevelAboveIsTooSlow()
        {
            // a phone that holds 60 at Medium 85% and drops to 30 at High 85%, work time unknown (frame time only)
            var g = new FrameRateGovernor(Medium);
            int changes = 0;
            for (float t = 0; t < 600f;)
            {
                float ms = g.LevelIndex > Medium ? 33.3f : 16.67f;
                if (g.Push(ms) != FrameRateGovernor.Change.None) changes++;
                t += ms / 1000f;
            }
            Assert.AreEqual(Medium, g.LevelIndex);
            Assert.AreEqual(2, changes, "one probe up, straight back down, then never again in 10 minutes");
            Assert.IsTrue(g.Blocked(Medium + 1));
        }

        [Test]
        public void ThermalDropRecoversOnlyAfterTwiceTheWait()
        {
            // slow for a while (heat), steps down; cool again with headroom: back up, but only after 80 s
            var g = new FrameRateGovernor(High);
            Feed(g, 33.3f, 8f);
            Assert.AreEqual(HighScaled, g.LevelIndex);
            Assert.AreEqual(1, g.Failures(High));
            var (_, u) = Feed(g, 16.67f, 60f, 8f);
            Assert.AreEqual(0, u, "a level that failed once needs 80 good seconds");
            (_, u) = Feed(g, 16.67f, 30f, 8f);
            Assert.AreEqual(1, u);
            Assert.AreEqual(High, g.LevelIndex);
            // fails a second time: blocked for the session
            Feed(g, 33.3f, 8f);
            Assert.AreEqual(HighScaled, g.LevelIndex);
            (_, u) = Feed(g, 16.67f, 400f, 8f);
            Assert.AreEqual(0, u);
            Assert.IsTrue(g.Blocked(High));
        }

        [Test]
        public void InterruptForgetsAPartialSlowStreak()
        {
            // 4 slow seconds, a pause, 4 slow seconds: never 5 in a row, so no step
            var g = new FrameRateGovernor(High);
            Feed(g, 33.3f, 2f + 4.2f);
            g.Interrupt();
            Feed(g, 33.3f, 2f + 4.2f);
            Assert.AreEqual(High, g.LevelIndex);
        }

        [Test]
        public void ThirtyFpsTargetUsesItsOwnBudget()
        {
            var g = new FrameRateGovernor(High, new FrameRateGovernor.Config { targetFps = 30f });
            var (d, _) = Feed(g, 33.3f, 60f);
            Assert.AreEqual(0, d);
        }

        // ── GPU name -> starting tier

        [TestCase("Adreno (TM) 750", 12000, Tier.High)]
        [TestCase("Adreno (TM) 740", 8000, Tier.High)]
        [TestCase("Adreno (TM) 830", 12000, Tier.High)]
        [TestCase("Adreno (TM) 730", 8000, Tier.Medium)]
        [TestCase("Adreno (TM) 725", 8000, Tier.Medium)]
        [TestCase("Adreno (TM) 660", 8000, Tier.Medium)]
        [TestCase("Adreno (TM) 619", 6000, Tier.Medium)]
        [TestCase("Adreno (TM) 610", 4000, Tier.Low)]
        [TestCase("Adreno (TM) 506", 3000, Tier.Low)]
        [TestCase("Adreno (TM) 750", 4000, Tier.Medium)]   // RAM caps
        [TestCase("Mali-G57 MC2", 4000, Tier.Low)]
        [TestCase("Mali-G57 MC3", 6000, Tier.Low)]
        [TestCase("Mali-G57", 6000, Tier.Low)]
        [TestCase("Mali-G68 MC4", 6000, Tier.Medium)]
        [TestCase("Mali-G68 MP5", 8000, Tier.Medium)]
        [TestCase("Mali-G68 MP2", 4000, Tier.Low)]
        [TestCase("Mali-G77 MC9", 8000, Tier.Medium)]
        [TestCase("Mali-G78 MP14", 8000, Tier.Medium)]
        [TestCase("Mali-G610 MC6", 8000, Tier.Medium)]
        [TestCase("Mali-G710 MC10", 12000, Tier.Medium)]
        [TestCase("Mali-G715 MC7", 12000, Tier.Medium)]
        [TestCase("Mali-G720 MC7", 12000, Tier.Medium)]
        [TestCase("Mali-G76 MP12", 8000, Tier.Medium)]
        [TestCase("Mali-G76 MC4", 6000, Tier.Low)]
        [TestCase("Mali-G52 MC2", 4000, Tier.Low)]
        [TestCase("Mali-T830 MP2", 3000, Tier.Low)]
        [TestCase("Immortalis-G715 MC11", 12000, Tier.High)]
        [TestCase("Immortalis-G720 MC12", 12000, Tier.High)]
        [TestCase("Samsung Xclipse 920", 8000, Tier.Medium)]
        [TestCase("Samsung Xclipse 940", 8000, Tier.High)]
        [TestCase("Samsung Xclipse 530", 8000, Tier.Medium)]
        [TestCase("Samsung Xclipse 540", 8000, Tier.Medium)]
        [TestCase("PowerVR Rogue GE8320", 3000, Tier.Low)]
        [TestCase("PowerVR B-Series BXM-8-256", 6000, Tier.Low)]
        [TestCase("Apple M4", 16000, Tier.High)]
        [TestCase("Apple A15 GPU", 6000, Tier.High)]
        [TestCase("Apple A12 GPU", 3000, Tier.Medium)]
        [TestCase("Some New GPU 9000", 8000, Tier.Medium)]
        [TestCase("", 0, Tier.Medium)]
        [TestCase("Adreno (TM) 750", 2000, Tier.Low)]
        public void DetectTable(string gpu, int ramMb, Tier expected)
        {
            Assert.AreEqual(expected, QualityTier.Classify(gpu, ramMb, out string why), why);
        }
    }
}
