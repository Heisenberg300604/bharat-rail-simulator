// FrameRateGovernor — the decisions of adaptive quality (Quality: Auto), pure C# with no Unity calls so the
// EditMode tests can feed it synthetic frame times (Tests/EditMode/FrameRateGovernorTests.cs).
// Core/AdaptiveQuality.cs feeds it real frames while driving and applies what it decides.
//
// The ladder (index 0 = cheapest). Inside a tier the render scale drops first (dynamic resolution), then the tier:
//   6 High 100%   5 High 85%   4 Medium 85%   3 Medium 72%   2 Low 70%   1 Low 60%   0 Low 50%
// A tier's own start is its URP asset's scale (High 6, Medium 4, Low 2).
//
// Frames are grouped into 1 s chunks; a chunk's value is the MEDIAN frame time (hitches do not count).
// At 60 FPS (16.7 ms budget):
//   slow chunk   median > 18 ms
//   good chunk   median <= 17.2 ms AND, when the GPU/CPU work time is known (FrameTimingManager), its median
//                <= 12.5 ms (75 % of the budget: clear headroom). Unknown work time: frame time only.
//   step down    5 slow chunks in a row (~5 s).
//   step up      40 good chunks in a row (~40 s; 80 s to a level that has failed once), never to a level
//                that failed twice or failed its probation.
//   probation    the 10 chunks after a step up: 2 slow chunks in a row there go straight back down and block
//                that level for the rest of the session (no oscillation).
//   settle       2 s after any change, resume or start are not measured (tier switch hitches, loading).
// Each step down counts a failure for the level left. A chunk in between (neither slow nor good) breaks both
// streaks.

using System;
using System.Collections.Generic;

namespace BharatRailSim.Core
{
    public sealed class FrameRateGovernor
    {
        public struct Level
        {
            public Tier tier;
            public float scale;
            public Level(Tier tier, float scale) { this.tier = tier; this.scale = scale; }
            public override string ToString() => $"{tier} {Math.Round(scale * 100)}%";
        }

        /// <summary>The ladder, cheapest first.</summary>
        public static readonly Level[] Ladder =
        {
            new Level(Tier.Low, 0.5f), new Level(Tier.Low, 0.6f), new Level(Tier.Low, 0.7f),
            new Level(Tier.Medium, 0.72f), new Level(Tier.Medium, 0.85f),
            new Level(Tier.High, 0.85f), new Level(Tier.High, 1f),
        };

        /// <summary>The ladder index a tier starts on (its own render scale).</summary>
        public static int StartLevel(Tier tier) => tier switch { Tier.Low => 2, Tier.High => 6, _ => 4 };

        public sealed class Config
        {
            public float targetFps = 60f;
            /// <summary>A chunk is slow above budget x this (18 ms at 60 FPS).</summary>
            public float slowFactor = 1.08f;
            /// <summary>A chunk is good at or below budget x this (17.2 ms at 60 FPS).</summary>
            public float okFactor = 1.03f;
            /// <summary>Clear headroom: work time at or below budget x this (12.5 ms at 60 FPS).</summary>
            public float headroomFactor = 0.75f;
            public float chunkSeconds = 1f;
            public int downChunks = 5;
            public int upChunks = 40;
            public int probationChunks = 10;
            public int probationSlowChunks = 2;
            public float settleSeconds = 2f;
            /// <summary>Frames longer than this are loading hitches, not load (ignored).</summary>
            public float hitchMs = 250f;

            public float BudgetMs => 1000f / targetFps;
            public float SlowMs => BudgetMs * slowFactor;
            public float OkMs => BudgetMs * okFactor;
            public float HeadroomMs => BudgetMs * headroomFactor;
        }

        public enum Change { None, Down, Up }

        public readonly Config config;
        public int LevelIndex { get; private set; }
        public Level Current => Ladder[LevelIndex];
        /// <summary>Why the last change happened (for the log).</summary>
        public string LastReason { get; private set; } = "";
        /// <summary>Median frame time of the last finished chunk (ms), -1 before the first.</summary>
        public float LastChunkMs { get; private set; } = -1f;
        /// <summary>Median work time of the last finished chunk (ms), -1 when unknown.</summary>
        public float LastChunkWorkMs { get; private set; } = -1f;

        private readonly int[] fails = new int[Ladder.Length];
        private readonly List<float> frames = new List<float>(128);
        private readonly List<float> work = new List<float>(128);
        private float chunkT, settleT;
        private int slowRun, goodRun, probationLeft;

        public FrameRateGovernor(int startLevel, Config config = null)
        {
            this.config = config ?? new Config();
            LevelIndex = Clamp(startLevel);
            settleT = this.config.settleSeconds;
        }

        public static int Clamp(int level) => Math.Max(0, Math.Min(Ladder.Length - 1, level));

        /// <summary>True when the governor will never step up to this level again this session.</summary>
        public bool Blocked(int level) => fails[Clamp(level)] >= 2;
        public int Failures(int level) => fails[Clamp(level)];

        /// <summary>Not measuring (paused, loading, menus): forget the open chunk and the streaks, settle again.</summary>
        public void Interrupt()
        {
            frames.Clear();
            work.Clear();
            chunkT = 0f;
            slowRun = goodRun = 0;
            settleT = config.settleSeconds;
        }

        /// <summary>Jump to a level (a manual choice went back to Auto, a remembered level): no failures change.</summary>
        public void Reset(int level)
        {
            LevelIndex = Clamp(level);
            probationLeft = 0;
            Interrupt();
        }

        /// <summary>
        /// One rendered frame: its frame time and (when known, else below 0) its work time (max of GPU and CPU
        /// frame work, without the vsync wait). Returns the change to apply now (LevelIndex already moved).
        /// </summary>
        public Change Push(float frameMs, float workMs = -1f)
        {
            if (frameMs <= 0f || frameMs > config.hitchMs) return Change.None;
            float dt = frameMs / 1000f;
            if (settleT > 0f) { settleT -= dt; return Change.None; }

            frames.Add(frameMs);
            if (workMs > 0f) work.Add(workMs);
            chunkT += dt;
            if (chunkT < config.chunkSeconds) return Change.None;

            float med = Median(frames);
            // work time counts only if most frames had it
            float wmed = work.Count * 2 >= frames.Count ? Median(work) : -1f;
            frames.Clear();
            work.Clear();
            chunkT = 0f;
            LastChunkMs = med;
            LastChunkWorkMs = wmed;
            return Chunk(med, wmed);
        }

        private Change Chunk(float med, float wmed)
        {
            bool slow = med > config.SlowMs;
            bool good = med <= config.OkMs && (wmed < 0f || wmed <= config.HeadroomMs);
            slowRun = slow ? slowRun + 1 : 0;
            goodRun = good ? goodRun + 1 : 0;

            if (probationLeft > 0)
            {
                probationLeft--;
                if (slowRun >= config.probationSlowChunks && LevelIndex > 0)
                {
                    fails[LevelIndex] = 2; // this level does not hold: never again this session
                    return Step(-1, $"probation failed ({slowRun} slow s, median {med:0.0} ms)");
                }
            }

            if (slowRun >= config.downChunks && LevelIndex > 0)
            {
                fails[LevelIndex]++;
                return Step(-1, $"median {med:0.0} ms > {config.SlowMs:0.0} ms for {slowRun} s");
            }

            int up = LevelIndex + 1;
            if (up < Ladder.Length && fails[up] < 2 && goodRun >= config.upChunks * (1 + fails[up]))
            {
                probationLeft = config.probationChunks;
                return Step(+1, $"{goodRun} s at <= {config.OkMs:0.0} ms" + (wmed >= 0f ? $", work {wmed:0.0} ms" : ", work time unknown"));
            }
            return Change.None;
        }

        private Change Step(int dir, string why)
        {
            LevelIndex = Clamp(LevelIndex + dir);
            LastReason = why;
            if (dir < 0) probationLeft = 0;
            slowRun = goodRun = 0;
            frames.Clear();
            work.Clear();
            chunkT = 0f;
            settleT = config.settleSeconds;
            return dir < 0 ? Change.Down : Change.Up;
        }

        private static readonly List<float> sortBuf = new List<float>(128);
        private static float Median(List<float> v)
        {
            if (v.Count == 0) return -1f;
            sortBuf.Clear();
            sortBuf.AddRange(v);
            sortBuf.Sort();
            int n = sortBuf.Count;
            return n % 2 == 1 ? sortBuf[n / 2] : 0.5f * (sortBuf[n / 2 - 1] + sortBuf[n / 2]);
        }
    }
}
