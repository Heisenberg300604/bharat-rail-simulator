// NeutralSection — C# port of web/src/game/world/neutralSection.js (line by line; the JS is the truth): where a
// leg's one neutral section lies and which boards stand around it (AC Traction Manual rules, cited there).
// Pure placement, no scene objects.

using System;
using System.Collections.Generic;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public struct NeutralBoard
    {
        public string kind; // "warn500" | "warn250" | "open" | "close" | "closeEmu"
        public double s;
        public int dir;     // +1 for trains towards higher s (left of them), -1 for the other direction
    }

    public static class NeutralSection
    {
        public const double Half = 20;
        private const double Scan = 20, BoardRoom = 560, SignalPref = 1600;

        /// <summary>The neutral section's centre, or null when no spot fits (web pickNeutralSection).</summary>
        public static double? Pick(RunGeometry geo, RouteJson r)
        {
            var st = new List<SRange>();
            if (r.stations != null) foreach (var x in r.stations) st.Add(new SRange(RunGeometry.Widen(x.platformStart), RunGeometry.Widen(x.platformEnd)));
            var br = new List<SRange>();
            if (r.bridges != null) foreach (var x in r.bridges) br.Add(new SRange(RunGeometry.Widen(x.from), RunGeometry.Widen(x.to)));
            var tn = new List<SRange>();
            if (r.tunnels != null) foreach (var x in r.tunnels) tn.Add(new SRange(RunGeometry.Widen(x.from), RunGeometry.Widen(x.to)));
            var lc = new List<double>();
            if (r.levelCrossings != null) foreach (var x in r.levelCrossings) lc.Add(RunGeometry.Widen(x.s));
            var sg = new List<double>();
            if (r.signals != null) foreach (var x in r.signals) sg.Add(RunGeometry.Widen(x.s));
            return Pick(geo.length, geo.CurvatureAt, geo.GradeAt, st, sg, lc, br, tn);
        }

        /// <summary>The same from plain numbers (SceneryWorld uses its own double-precision geometry). bridges: only
        /// those that carry the track.</summary>
        public static double? Pick(double length, Func<double, double> curvatureAt, Func<double, double> gradeAt, List<SRange> stations,
            List<double> signals, List<double> levelCrossings, List<SRange> bridges, List<SRange> tunnels)
        {
            double? best = null;
            double bestScore = double.NegativeInfinity;
            double mid = length / 2;
            for (double s = BoardRoom + Half; s <= length - BoardRoom - Half; s += Scan)
            {
                double from = s - Half - 60, to = s + Half + 60;
                bool ok = true;
                for (double x = from; x <= to && ok; x += 10)
                    if (Math.Abs(curvatureAt(x)) > 1e-6 || Math.Abs(gradeAt(x)) > 1.0 / 300) ok = false;
                if (!ok) continue;
                double lo = s - Half - BoardRoom, hi = s + Half + BoardRoom;
                bool bad = false;
                foreach (var st in stations) bad |= Overlaps(st.from - 300, st.to + 300, lo, hi);
                foreach (var b in bridges) bad |= Overlaps(b.from - 20, b.to + 20, lo, hi);
                foreach (var t in tunnels) bad |= Overlaps(t.from - 20, t.to + 20, lo, hi);
                foreach (double lc in levelCrossings) bad |= Math.Abs(lc - s) < 300;
                if (bad) continue;
                double nearest = double.PositiveInfinity;
                foreach (double sg in signals) nearest = Math.Min(nearest, Math.Abs(sg - s));
                if (nearest < 300) continue;
                double score = Math.Min(nearest, SignalPref) - Math.Abs(s - mid) * 0.01;
                if (score > bestScore) { bestScore = score; best = s; }
            }
            return best;
        }

        private static bool Overlaps(double a, double b, double lo, double hi) => a < hi && b > lo;

        /// <summary>The boards for a neutral section centred at s, both directions (web neutralSectionBoards).</summary>
        public static List<NeutralBoard> Boards(double s)
        {
            double from = s - Half, to = s + Half;
            return new List<NeutralBoard>
            {
                new NeutralBoard { kind = "warn500", s = from - 500, dir = 1 },
                new NeutralBoard { kind = "warn250", s = from - 250, dir = 1 },
                new NeutralBoard { kind = "open", s = from - 30, dir = 1 },
                new NeutralBoard { kind = "close", s = to + 30, dir = 1 },
                new NeutralBoard { kind = "closeEmu", s = to + 270, dir = 1 },
                new NeutralBoard { kind = "warn500", s = to + 500, dir = -1 },
                new NeutralBoard { kind = "warn250", s = to + 250, dir = -1 },
                new NeutralBoard { kind = "open", s = to + 30, dir = -1 },
                new NeutralBoard { kind = "close", s = from - 30, dir = -1 },
                new NeutralBoard { kind = "closeEmu", s = from - 270, dir = -1 },
            };
        }
    }
}
