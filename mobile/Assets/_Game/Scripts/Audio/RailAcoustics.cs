// RailAcoustics — C# port of web/src/game/audio/railAcoustics.js, plus the pure part of audioEngine.js
// scheduleJoints/setFormation (JointScheduler) and the joint impact gain. No Unity calls except Mathf/Vector2
// overloads for callers. Golden-tested (AudioGoldenTests, TestData/audio.json from web/scripts/golden/audio.mjs).
//
// The "dhak-dhak" is not a loop: it is every wheelset hitting every rail joint, so its rhythm depends on speed AND
// on the bogie geometry (WAP-7 Co-Co: three axles 1.85 m apart "da-da-dak"; LHB: two axles 2.56 m apart "da-dak";
// ICF 2.896 m), 13 m fishplated rails vs. long welded rail (a joint every 260 m), and turnouts (heel + a heavier frog)
// and level crossings. The engine asks "when does each axle reach its next joint?" and schedules one impact sample
// for each (AudioSource.PlayScheduled). Positions are doubles, as the web's numbers are.

using System;
using System.Collections.Generic;
using System.Linq;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using UnityEngine;

namespace BharatRailSim.Audio
{
    // ───────────── exact (double) types: the web's numbers. Golden-tested; JointScheduler uses these.

    [Serializable]
    public class RailJointSpan
    {
        public double from;
        public double to;
    }

    /// <summary>Web route.railJoints (buildRoute.js buildRailJoints), in doubles.</summary>
    [Serializable]
    public class RailJoints
    {
        public double spacing = 13;
        public RailJointSpan[] lwr = Array.Empty<RailJointSpan>();
        public double lwrSpacing = 260;
        public double[][] turnouts = Array.Empty<double[]>(); // [heel, frog] pairs
        public double[] levelCrossings = Array.Empty<double>();
        public double[][] bridges = Array.Empty<double[]>();  // [from, to] pairs (not used by the joints)

        private static double W(float f) => RunGeometry.Widen(f);

        /// <summary>From the exported route JSON (turnouts/bridges are { from, to } there).</summary>
        public static RailJoints FromRoute(RouteRailJointsJson j)
        {
            var c = new RailJoints();
            if (j == null) return c;
            if (j.spacing > 0f) c.spacing = W(j.spacing);
            if (j.lwrSpacing > 0f) c.lwrSpacing = W(j.lwrSpacing);
            c.lwr = j.lwr?.Select(r => new RailJointSpan { from = W(r.from), to = W(r.to) }).ToArray() ?? Array.Empty<RailJointSpan>();
            c.turnouts = j.turnouts?.Select(t => new[] { W(t.from), W(t.to) }).ToArray() ?? Array.Empty<double[]>();
            c.levelCrossings = j.levelCrossings?.Select(W).ToArray() ?? Array.Empty<double>();
            c.bridges = j.bridges?.Select(b => new[] { W(b.from), W(b.to) }).ToArray() ?? Array.Empty<double[]>();
            return c;
        }
    }

    /// <summary>A rail joint: kind "joint" (ordinary grid joint), "heel", "frog" (turnout) or "lc" (level crossing).</summary>
    public struct RailJoint
    {
        public double s;
        public string kind;
        public RailJoint(double s, string kind) { this.s = s; this.kind = kind; }
    }

    /// <summary>One axle (wheelset) of the player's train (web trainAxles item), in doubles.</summary>
    public struct Wheelset
    {
        public double offset;        // distance behind the loco front (m)
        public int vehicle;          // 0 = loco, 1+ = coaches
        public int bogie;            // 0 = front, 1 = rear
        public int axle;             // axle index on the bogie, front-most first
        public string kind;          // "loco" or "coach"
        public double vehicleCenter;
        public bool IsLoco => kind == "loco";
    }

    /// <summary>Bogie geometry of one vehicle type (web FORMATION.locomotive / COACH_TYPES[x]).</summary>
    public struct AxleSpec
    {
        public double length;
        public double bogieSpacing;
        public double[] axleOffsets;
        public double gap; // coaches: coupling gap in front of each coach
    }

    // ───────────── float types (the first port's API, kept for existing callers; same logic)

    [Serializable]
    public class RailJointConfig
    {
        public float spacing = 13f;
        public LwrStretch[] lwr;
        public float lwrSpacing = 260f;
        public float[][] turnouts; // [heel, frog] pairs
        public float[] levelCrossings;
        public float[][] bridges; // [from, to] pairs
    }

    [Serializable]
    public class LwrStretch
    {
        public float from;
        public float to;
    }

    public struct SpecialJoint
    {
        public float s;
        public string kind; // "heel", "frog", "lc"
    }

    public struct JointResult
    {
        public float s;
        public string kind; // "joint", "heel", "frog", "lc"
    }

    public struct TrainAxle
    {
        public float offset;        // distance behind loco front
        public int vehicle;          // 0 = loco, 1+ = coaches
        public int bogie;            // 0 = front, 1 = rear
        public int axle;             // axle index on bogie
        public string kind;          // "loco" or "coach"
        public float vehicleCenter;
    }

    public struct InverterToneResult
    {
        public float freq;
        public int pulses;
        public float motorHz;
    }

    public static class RailAcoustics
    {
        public const double SpeedOfSound = 343; // m/s in air at 20 °C

        /// <summary>Every special (non-grid) joint, sorted (web specialJoints).</summary>
        public static RailJoint[] SpecialJoints(RailJoints cfg)
        {
            if (cfg == null) return Array.Empty<RailJoint>();
            var list = new List<RailJoint>();
            foreach (var t in cfg.turnouts)
            {
                list.Add(new RailJoint(t[0], "heel"));
                list.Add(new RailJoint(t[1], "frog"));
            }
            foreach (double s in cfg.levelCrossings)
            {
                list.Add(new RailJoint(s - 4, "lc"));
                list.Add(new RailJoint(s + 4, "lc"));
            }
            return list.OrderBy(j => j.s).ToArray(); // stable, as Array.prototype.sort
        }

        private static RailJointSpan LwrAt(double s, RailJoints cfg)
        {
            foreach (var r in cfg.lwr)
                if (s >= r.from && s < r.to) return r;
            return null;
        }

        /// <summary>The first joint strictly beyond s in direction dir (+1 forward, −1 back) (web nextJoint).</summary>
        public static RailJoint NextJoint(double s, int dir, RailJoints cfg, RailJoint[] specials = null)
        {
            specials ??= SpecialJoints(cfg);
            const double eps = 1e-6;
            // periodic grid (13 m, or sparse inside LWR stretches)
            var r = LwrAt(s, cfg);
            double sp = r != null ? cfg.lwrSpacing : cfg.spacing;
            double anchor = r != null ? r.from : 0;
            double grid = dir > 0
                ? anchor + (Math.Floor((s - anchor) / sp + eps) + 1) * sp
                : anchor + (Math.Ceiling((s - anchor) / sp - eps) - 1) * sp;
            // don't skip over the edge of an LWR stretch: the grid changes there
            foreach (var lr in cfg.lwr)
            {
                if (dir > 0 && s < lr.from && grid > lr.from) grid = lr.from;
                if (dir > 0 && r == lr && grid > lr.to) grid = Math.Ceiling(lr.to / cfg.spacing) * cfg.spacing;
                if (dir < 0 && s > lr.to && grid < lr.to) grid = lr.to;
                if (dir < 0 && r == lr && grid < lr.from) grid = Math.Floor(lr.from / cfg.spacing) * cfg.spacing;
            }
            var best = new RailJoint(grid, "joint");
            foreach (var j in specials)
            {
                if (dir > 0 && j.s > s + eps && j.s < best.s) best = j;
                if (dir < 0 && j.s < s - eps && j.s > best.s) best = j;
            }
            return best;
        }

        /// <summary>The loco's axle spec (web FORMATION.locomotive: every loco is drawn on WAP-7 bogies here).</summary>
        public static AxleSpec LocoSpec()
        {
            var f = ConfigLoader.Formation?.locomotive;
            if (f == null) throw new InvalidOperationException("RailAcoustics: game-config.json not loaded (ConfigLoader.Load)");
            return new AxleSpec { length = W(f.length), bogieSpacing = W(f.bogieSpacing), axleOffsets = f.axleOffsets.Select(W).ToArray() };
        }

        /// <summary>COACH_TYPES[coachType] ?? COACH_TYPES.lhb, gap ?? FORMATION.couplingGap.</summary>
        public static AxleSpec CoachSpec(string coachType)
        {
            var ct = ConfigLoader.CoachTypeFor(coachType);
            if (ct == null) throw new InvalidOperationException("RailAcoustics: game-config.json not loaded (ConfigLoader.Load)");
            double gap = ct.gap > 0f ? W(ct.gap) : W(ConfigLoader.Formation.couplingGap);
            return new AxleSpec { length = W(ct.length), bogieSpacing = W(ct.bogieSpacing), axleOffsets = ct.axleOffsets.Select(W).ToArray(), gap = gap };
        }

        private static double W(float f) => RunGeometry.Widen(f);

        /// <summary>Every axle of the player's train, sorted front to rear (web trainAxles(coachType, coachCount)).
        /// coachCount &lt; 0 = FORMATION.coachCount. Needs ConfigLoader loaded.</summary>
        public static Wheelset[] TrainAxles(string coachType = "lhb", int coachCount = -1)
        {
            if (coachCount < 0) coachCount = ConfigLoader.Formation?.coachCount ?? 8;
            return TrainAxles(LocoSpec(), CoachSpec(coachType), coachCount);
        }

        /// <summary>Web trainAxles with the specs given.</summary>
        public static Wheelset[] TrainAxles(AxleSpec loco, AxleSpec coach, int coachCount)
        {
            var axles = new List<Wheelset>();
            void Add(int vehicle, double center, AxleSpec spec, string kind)
            {
                var offs = spec.axleOffsets.OrderByDescending(x => x).ToArray(); // front-most axle of each bogie first
                for (int bogie = 0; bogie < 2; bogie++)
                {
                    double sign = bogie == 0 ? 1 : -1;
                    double bogieCenter = center - sign * spec.bogieSpacing / 2; // offsets grow towards the rear
                    for (int a = 0; a < offs.Length; a++)
                        axles.Add(new Wheelset { offset = bogieCenter - offs[a], vehicle = vehicle, bogie = bogie, axle = a, kind = kind, vehicleCenter = center });
                }
            }
            Add(0, loco.length / 2, loco, "loco");
            double back = loco.length;
            for (int i = 0; i < coachCount; i++)
            {
                back += coach.gap;
                Add(i + 1, back + coach.length / 2, coach, "coach");
                back += coach.length;
            }
            return axles.OrderBy(a => a.offset).ToArray(); // stable
        }

        /// <summary>Seconds until an axle at axleS (v m/s, direction dir) reaches jointS; Infinity when stopped or behind.</summary>
        public static double TimeToJoint(double axleS, double jointS, double v, int dir)
        {
            if (v <= 0.05) return double.PositiveInfinity;
            double d = (jointS - axleS) * dir;
            return d < 0 ? double.PositiveInfinity : d / v;
        }

        private static readonly double[,] PulseModes = { { 0, 27 }, { 12, 21 }, { 22, 15 }, { 36, 9 }, { 56, 5 }, { 80, 3 } };

        /// <summary>WAP-7 traction converter tone for a train speed in m/s: the pulse pattern steps as the motor
        /// frequency rises, so the whine climbs and drops back in steps (web inverterTone).</summary>
        public static InverterToneResult InverterTone(double v)
        {
            double motorHz = 2.2 + v * 3.1; // stator frequency ≈ proportional to speed (+ slip)
            int pulses = 1;
            for (int i = 0; i < PulseModes.GetLength(0); i++)
                if (motorHz >= PulseModes[i, 0]) pulses = (int)PulseModes[i, 1];
            return new InverterToneResult { freq = (float)(motorHz * pulses), pulses = pulses, motorHz = (float)motorHz };
        }

        /// <summary>Equal-power weights for speed bands (log-speed interpolation between neighbours), written into
        /// `w` (length = bandSpeeds.Count) (web bandWeights).</summary>
        public static double[] BandWeights(IReadOnlyList<double> bandSpeeds, double kmh, double[] w = null)
        {
            int n = bandSpeeds.Count;
            if (w == null || w.Length != n) w = new double[n];
            Array.Clear(w, 0, n);
            if (n == 0) return w;
            if (n == 1) { w[0] = 1; return w; }
            if (kmh <= bandSpeeds[0]) { w[0] = 1; return w; }
            if (kmh >= bandSpeeds[n - 1]) { w[n - 1] = 1; return w; }
            for (int i = 0; i < n - 1; i++)
            {
                double a = bandSpeeds[i];
                double b = bandSpeeds[i + 1];
                if (kmh >= a && kmh <= b)
                {
                    double t = b > a ? (Math.Log(kmh) - Math.Log(a)) / (Math.Log(b) - Math.Log(a)) : 1;
                    w[i] = Math.Cos(t * Math.PI / 2);
                    w[i + 1] = Math.Sin(t * Math.PI / 2);
                }
            }
            return w;
        }

        /// <summary>Doppler pitch factor for a moving source and listener (positions/velocities in the route's x/z
        /// plane), clamped to 0.5…2 (web dopplerFactor).</summary>
        public static double DopplerFactor(double sx, double sz, double svx, double svz, double lx, double lz, double lvx, double lvz, double c = SpeedOfSound)
        {
            double dx = lx - sx;
            double dz = lz - sz;
            double d = Math.Sqrt(dx * dx + dz * dz);
            if (d < 1e-6) return 1;
            double ux = dx / d;
            double uz = dz / d; // unit vector source → listener
            double vs = svx * ux + svz * uz; // source speed towards the listener
            double vl = -(lvx * ux + lvz * uz); // listener speed towards the source
            double f = (c + vl) / (c - Math.Min(vs, c * 0.9));
            return Math.Min(2, Math.Max(0.5, f));
        }

        public static float DopplerFactor(Vector2 srcPos, Vector2 srcVel, Vector2 lisPos, Vector2 lisVel, float c = (float)SpeedOfSound) =>
            (float)DopplerFactor(srcPos.x, srcPos.y, srcVel.x, srcVel.y, lisPos.x, lisPos.y, lisVel.x, lisVel.y, c);

        /// <summary>The point of a train occupying [sMin, sMax] nearest to a listener at s (web nearestOnSpan).</summary>
        public static double NearestOnSpan(double s, double sMin, double sMax) => Math.Min(sMax, Math.Max(sMin, s));

        // ───────────── float API (the first port's signatures, kept for existing callers). Same logic as the
        // double API above; positions are computed in double and returned as float.

        /// <summary>Float version of SpecialJoints.</summary>
        public static SpecialJoint[] GetSpecialJoints(RailJointConfig cfg)
        {
            if (cfg == null) return Array.Empty<SpecialJoint>();
            var list = new List<SpecialJoint>();
            if (cfg.turnouts != null)
                foreach (var t in cfg.turnouts)
                    if (t.Length >= 2)
                    {
                        list.Add(new SpecialJoint { s = t[0], kind = "heel" });
                        list.Add(new SpecialJoint { s = t[1], kind = "frog" });
                    }
            if (cfg.levelCrossings != null)
                foreach (float lc in cfg.levelCrossings)
                {
                    list.Add(new SpecialJoint { s = lc - 4f, kind = "lc" });
                    list.Add(new SpecialJoint { s = lc + 4f, kind = "lc" });
                }
            return list.OrderBy(j => j.s).ToArray();
        }

        /// <summary>Float version of NextJoint (computed in double).</summary>
        public static JointResult NextJoint(float s, int dir, RailJointConfig cfg, SpecialJoint[] specials = null)
        {
            specials ??= GetSpecialJoints(cfg);
            const double eps = 1e-6;
            LwrStretch r = null;
            if (cfg.lwr != null)
                foreach (var x in cfg.lwr)
                    if (s >= x.from && s < x.to) { r = x; break; }
            double sp = r != null ? cfg.lwrSpacing : cfg.spacing;
            double anchor = r != null ? r.from : 0;
            double grid = dir > 0
                ? anchor + (Math.Floor((s - anchor) / sp + eps) + 1) * sp
                : anchor + (Math.Ceiling((s - anchor) / sp - eps) - 1) * sp;
            if (cfg.lwr != null)
                foreach (var lr in cfg.lwr)
                {
                    if (dir > 0 && s < lr.from && grid > lr.from) grid = lr.from;
                    if (dir > 0 && r == lr && grid > lr.to) grid = Math.Ceiling(lr.to / (double)cfg.spacing) * cfg.spacing;
                    if (dir < 0 && s > lr.to && grid < lr.to) grid = lr.to;
                    if (dir < 0 && r == lr && grid < lr.from) grid = Math.Floor(lr.from / (double)cfg.spacing) * cfg.spacing;
                }
            double bestS = grid;
            string bestKind = "joint";
            foreach (var j in specials)
            {
                if (dir > 0 && j.s > s + eps && j.s < bestS) { bestS = j.s; bestKind = j.kind; }
                if (dir < 0 && j.s < s - eps && j.s > bestS) { bestS = j.s; bestKind = j.kind; }
            }
            return new JointResult { s = (float)bestS, kind = bestKind };
        }

        /// <summary>Float version of TrainAxles with explicit specs (web trainAxles).</summary>
        public static TrainAxle[] GetTrainAxles(float locoLength, float locoBogieSpacing, float[] locoAxleOffsets, float coachLength,
            float coachBogieSpacing, float[] coachAxleOffsets, float coachGap, int coachCount)
        {
            double[] D(float[] a) => a.Select(x => (double)x).ToArray();
            var w = TrainAxles(
                new AxleSpec { length = locoLength, bogieSpacing = locoBogieSpacing, axleOffsets = D(locoAxleOffsets) },
                new AxleSpec { length = coachLength, bogieSpacing = coachBogieSpacing, axleOffsets = D(coachAxleOffsets), gap = coachGap },
                coachCount);
            return w.Select(a => new TrainAxle { offset = (float)a.offset, vehicle = a.vehicle, bogie = a.bogie, axle = a.axle, kind = a.kind, vehicleCenter = (float)a.vehicleCenter }).ToArray();
        }

        public static float TimeToJoint(float axleS, float jointS, float v, int dir) => (float)TimeToJoint((double)axleS, jointS, v, dir);

        public static float[] BandWeights(float[] bandSpeeds, float kmh)
        {
            var w = BandWeights(bandSpeeds.Select(x => (double)x).ToArray(), kmh);
            return w.Select(x => (float)x).ToArray();
        }

        public static float NearestOnSpan(float s, float sMin, float sMax) => Mathf.Clamp(s, sMin, sMax);

        // ------------------------------------------------------------- listener

        /// <summary>Route position (web x, z) at distance s: route.sample(s) in route (web) coordinates.</summary>
        public delegate void LineSampler(double s, out double x, out double z);

        /// <summary>A sampler over the C# Route (web numbers, float precision).</summary>
        public static LineSampler SamplerFor(Route route) => (double s, out double x, out double z) =>
        {
            var p = route.Sample((float)s);
            x = p.x;
            z = p.z;
        };

        private static double DistSq(LineSampler sample, double s, double cx, double cz)
        {
            sample(s, out double x, out double z);
            return (x - cx) * (x - cx) + (z - cz) * (z - cz);
        }

        /// <summary>
        /// Route distance of the point of the line nearest to (cx, cz), on a 1 m lattice anchored at `around`
        /// (web nearestLineS). Full search (from = null): ±320 m in 16 m steps, then ±16 m in 1 m steps. With `from`
        /// (last frame's answer): ±24 m in 2 m steps, then ±1 m; falls back to the full search when the best sample
        /// is at the window's edge or 300 m or more from `around`.
        /// </summary>
        public static double NearestLineS(LineSampler sample, double cx, double cz, double around, double? from = null)
        {
            if (from.HasValue)
            {
                double c = around + JsRound(from.Value - around);
                double best0 = c;
                double bestD0 = double.PositiveInfinity;
                int bestK = 0;
                for (int k = -12; k <= 12; k++)
                {
                    double s = c + 2 * k;
                    double d = DistSq(sample, s, cx, cz);
                    if (d < bestD0) { bestD0 = d; best0 = s; bestK = k; }
                }
                if (bestK > -12 && bestK < 12 && Math.Abs(best0 - around) < 300)
                {
                    double mid = best0;
                    if (DistSq(sample, mid - 1, cx, cz) < bestD0) return mid - 1;
                    if (DistSq(sample, mid + 1, cx, cz) < bestD0) return mid + 1;
                    return mid;
                }
            }
            double best = around;
            double bestD = double.PositiveInfinity;
            for (double s = around - 320; s <= around + 320; s += 16)
            {
                double d = DistSq(sample, s, cx, cz);
                if (d < bestD) { bestD = d; best = s; }
            }
            // (as on the web, the bound follows `best` while it moves)
            for (double s = best - 16; s <= best + 16; s += 1)
            {
                double d = DistSq(sample, s, cx, cz);
                if (d < bestD) { bestD = d; best = s; }
            }
            return best;
        }

        /// <summary>JS Math.round (halves round up, towards +Infinity).</summary>
        public static double JsRound(double x) => Math.Floor(x + 0.5);

        // ------------------------------------------------------------- impact level

        public static double Smoothstep(double a, double b, double x)
        {
            double t = Math.Min(1, Math.Max(0, (x - a) / (b - a)));
            return t * t * (3 - 2 * t);
        }

        /// <summary>
        /// Level of one wheel-over-joint impact (web scheduleJoints): MIX.joint × kind (frog/heel/lc) × hardness
        /// (0.25 + 0.75·smoothstep(0, 24, v)) × 1.12 for loco axles, over 1 + (d/4.5)^1.6 where d is the listener's
        /// distance from the joint (along, lat, h). The web skips impacts below 0.012.
        /// </summary>
        public static double JointGain(AudioMix mix, string kind, bool locoAxle, double v, double along, double lat, double h)
        {
            double d = Math.Sqrt(along * along + lat * lat + h * h);
            double kindGain = kind == "frog" ? mix.frog : kind == "heel" ? mix.heel : kind == "lc" ? mix.lc : 1;
            double hard = 0.25 + 0.75 * Smoothstep(0, 24, v);
            double heavy = locoAxle ? 1.12 : 1;
            return mix.joint * kindGain * hard * heavy / (1 + Math.Pow(d / 4.5, 1.6));
        }

        /// <summary>The web's threshold below which an impact is not played.</summary>
        public const double MinJointGain = 0.012;
    }

    /// <summary>One scheduled wheel-over-joint impact: axle `axle` reaches `joint` in `t` seconds.</summary>
    public struct JointImpact
    {
        public int axle;
        public Wheelset axleInfo;
        public RailJoint joint;
        public double t;
    }

    /// <summary>
    /// The pure part of web audioEngine.js setFormation + scheduleJoints: every axle's next joint, and the impacts
    /// that fall inside the lookahead window this frame. The engine plays each impact (gain: RailAcoustics.JointGain,
    /// sample: a random joint/turnout clip, PlayScheduled at dspTime + t (+ distance / speed of sound outside)).
    /// </summary>
    public sealed class JointScheduler
    {
        public Wheelset[] Axles { get; private set; } = Array.Empty<Wheelset>();
        public string CoachType { get; private set; }
        public int CoachCount { get; private set; }
        public int CoachIndex { get; private set; } = 1;
        /// <summary>Centre of the coach the listener sits in (web firstCoachCenter; 33 without coaches).</summary>
        public double FirstCoachCenter { get; private set; } = 33;
        public RailJoints Joints { get; private set; }
        public RailJoint[] Specials { get; private set; } = Array.Empty<RailJoint>();
        /// <summary>The heels and frogs of Specials (web TURNOUT_JOINTS, for the flange squeal).</summary>
        public RailJoint[] TurnoutJoints { get; private set; } = Array.Empty<RailJoint>();

        private bool formationSet;
        private RailJoint?[] next = Array.Empty<RailJoint?>();
        private double? lastFront;
        private int lastDir;

        /// <summary>The route's joints (web onRouteChange: SPECIALS, TURNOUT_JOINTS).</summary>
        public void SetJoints(RailJoints cfg)
        {
            Joints = cfg;
            Specials = RailAcoustics.SpecialJoints(cfg);
            TurnoutJoints = Specials.Where(j => j.kind == "frog" || j.kind == "heel").ToArray();
            lastFront = null;
        }

        /// <summary>Rebuild the axle list when the coach type or count changes (web setFormation).</summary>
        /// coachIndex = the vehicle the coach view's listener sits in (RakeLayout.ViewCoachIndex).
        public void SetFormation(string coachType, int count, int coachIndex = 1)
        {
            if (formationSet && coachType == CoachType && count == CoachCount && coachIndex == CoachIndex) return;
            SetFormation(RailAcoustics.TrainAxles(coachType, count), coachType, count, coachIndex);
        }

        /// <summary>SetFormation with an axle list computed elsewhere (tests).</summary>
        public void SetFormation(Wheelset[] axles, string coachType, int count, int coachIndex = 1)
        {
            CoachIndex = coachIndex;
            formationSet = true;
            CoachCount = count;
            CoachType = coachType;
            Axles = axles;
            lastFront = null; // re-seed every axle's next joint
            next = new RailJoint?[axles.Length];
            FirstCoachCenter = 33;
            foreach (var a in axles)
                if (a.vehicle == coachIndex) { FirstCoachCenter = a.vehicleCenter; break; }
        }

        /// <summary>
        /// Impacts within `lookahead` seconds (web LOOKAHEAD 0.14 s), appended to `impacts` in the web's order (axle
        /// by axle, up to 4 per axle per call). front = route distance of the loco front, v = speed (m/s),
        /// dir = +1/−1. Returns the number added. A jump of more than 30 m or a direction change re-seeds every axle.
        /// </summary>
        public int Schedule(double front, double v, int dir, double lookahead, List<JointImpact> impacts)
        {
            if (Joints == null) return 0;
            bool jumped = lastFront == null || Math.Abs(front - lastFront.Value) > 30 || dir != lastDir;
            lastFront = front;
            lastDir = dir;
            if (v < 0.25) return 0;
            int added = 0;
            for (int i = 0; i < Axles.Length; i++)
            {
                var ax = Axles[i];
                double a = front - ax.offset;
                if (jumped || next[i] == null || (next[i].Value.s - a) * dir < -0.05) next[i] = RailAcoustics.NextJoint(a, dir, Joints, Specials);
                int guard = 0;
                while (guard++ < 4)
                {
                    double t = RailAcoustics.TimeToJoint(a, next[i].Value.s, v, dir);
                    if (!(t < lookahead)) break;
                    var j = next[i].Value;
                    next[i] = RailAcoustics.NextJoint(j.s, dir, Joints, Specials);
                    impacts.Add(new JointImpact { axle = i, axleInfo = ax, joint = j, t = t });
                    added++;
                }
            }
            return added;
        }
    }
}
