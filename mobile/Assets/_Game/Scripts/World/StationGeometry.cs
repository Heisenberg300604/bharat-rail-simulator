// StationGeometry — line-by-line C# port of the web station builders:
//   web/src/game/world/stationBuild.js      buildRealStation (the default "realistic" station), buildStation
//                                           (classic), buildFob, buildGrandBuilding, buildSmallBuilding
//   web/src/game/world/stationBuildings.js  signature buildings (CSMT, Chennai Central, Howrah, New Delhi, Mumbai
//                                           Central, Jhansi, Surat), loco sheds / workshops / stabling yard (seeded),
//                                           Vijayawada's long FOB, the country-halt hut, hand pump, escalator
//   web/src/game/world/stationSigns.js      atlas layout (shelf packer) and addSign
//   web/src/game/routes/stationRules.js     amenitiesFor, boardNames
//   web/src/game/routes/stationLayouts.js   platformSpan
//   web/src/game/components/Stations/Station.jsx  classic name / number boards, STOP board and stop zone
//
// Pure code in the web's station-local frame (x along the track, y up from the station's ground level, z to the
// RIGHT; web lat = -z). Doubles throughout, like the JS, so loops and comparisons take the same branches.
// StationWorldTests compares every station of 12 real routes with the web (TestData/stations.json).
//
// GLB note: for wayside stations the web swaps the procedural office for a GLB model once it has loaded
// (Station.jsx STATION_MODEL_URL). No GLB import in this phase, so the procedural office — the web's own
// stand-in while the model loads — is always built.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;
using BharatRailSim.Core;
using UnityEngine;

namespace BharatRailSim.World
{
    // ---------------------------------------------------------------------------------------------- inputs

    /// <summary>Fields of the exported route station that RouteLoader.StationJson does not carry yet (food, and msl with "absent" kept).</summary>
    [Serializable]
    public class StationExtrasFile { public StationExtrasJson[] stations; }

    [Serializable]
    public class StationExtrasJson
    {
        public string id;
        public float msl = float.NaN;
        public StationFoodJson food;
    }

    [Serializable]
    public class StationFoodJson { public string hi; public string en; }

    public sealed class StationPlatformInput { public string id; public double la, lb; }

    /// <summary>One built station as the web builders see it (buildRoute's station object).</summary>
    public sealed class StationInput
    {
        public string id, name, hindi, regional, regionalScript, category, signature, building, shedSize;
        public string code;
        public int side = 1;
        public double length;           // platformEnd - platformStart
        public double centerS, elevation, platformStart;
        public double canopy;           // layout.canopy
        public bool fob;                // layout.fob
        public StationPlatformInput[] platforms;
        public double[] tracks;         // layout.tracks[].offset
        public int cBuilding, cTrim, cCanopy, cRoof; // style colours
        public double msl = double.NaN; // NaN = none
        public string foodHi, foodEn;   // null = none
        public int realPlatforms;
        public string[] sheds;
        public double otherPfLength;    // 0 = none
        public double ghatEnd;          // 0 = none
        public string size;             // "major" | "halt"
        public double crowd = double.NaN; // station.crowd; NaN = none

        public bool HasFood => !string.IsNullOrEmpty(foodEn) || !string.IsNullOrEmpty(foodHi);

        private static double R3(float v) => Math.Round((double)v, 3);

        /// <summary>From the exported route JSON. `extras` (may be null) supplies food and msl.</summary>
        public static StationInput From(StationJson s, StationExtrasJson extras = null)
        {
            var layout = s.layout ?? new StationLayoutJson();
            var pfs = layout.platforms ?? Array.Empty<StationPlatformJson>();
            var st = new StationInput
            {
                id = s.id, name = s.name, hindi = s.hindi, code = s.code,
                regional = string.IsNullOrEmpty(s.regional) ? null : s.regional,
                regionalScript = string.IsNullOrEmpty(s.regionalScript) ? null : s.regionalScript,
                category = string.IsNullOrEmpty(s.category) ? null : s.category,
                signature = string.IsNullOrEmpty(s.signature) ? null : s.signature,
                building = layout.building ?? "small",
                shedSize = s.shedSize,
                side = s.side < 0 ? -1 : 1,
                length = R3(s.platformEnd) - R3(s.platformStart),
                centerS = s.centerS, elevation = s.elevation, platformStart = s.platformStart,
                canopy = R3(layout.canopy),
                fob = layout.fob,
                realPlatforms = s.realPlatforms,
                sheds = s.sheds,
                otherPfLength = R3(s.otherPfLength),
                ghatEnd = s.ghatEnd,
                size = s.size, crowd = R3(s.crowd),
            };
            st.platforms = new StationPlatformInput[pfs.Length];
            for (int i = 0; i < pfs.Length; i++)
                st.platforms[i] = new StationPlatformInput { id = pfs[i].id, la = R3(pfs[i].lat[0]), lb = R3(pfs[i].lat[1]) };
            var tr = layout.tracks ?? Array.Empty<StationTrackJson>();
            st.tracks = new double[tr.Length];
            for (int i = 0; i < tr.Length; i++) st.tracks[i] = R3(tr[i].offset);
            var style = s.style ?? new StationStyleJson();
            st.cBuilding = StationPlan.Hex(style.building, 0xb4573f);
            st.cTrim = StationPlan.Hex(style.trim, 0xefe4c8);
            st.cCanopy = StationPlan.Hex(style.canopy, 0xa33a2c);
            st.cRoof = StationPlan.Hex(style.roof, 0x8d9894);
            if (extras != null)
            {
                if (!float.IsNaN(extras.msl)) st.msl = Math.Round((double)extras.msl, 4);
                if (extras.food != null && !string.IsNullOrEmpty(extras.food.en)) { st.foodHi = extras.food.hi; st.foodEn = extras.food.en; }
            }
            else if (s.msl != 0f) st.msl = Math.Round((double)s.msl, 4); // StationJson cannot tell "no msl" from 0
            return st;
        }
    }

    // ---------------------------------------------------------------------------------------------- rules

    /// <summary>Web stationRules.js amenitiesFor.</summary>
    public struct StationAmenities
    {
        public double benchEvery;
        public int waterBooths;
        public double canopyMax;
        public string fob; // covered | open | none
        public bool escalators, cctv, indicators, tactile;

        public static StationAmenities For(string category)
        {
            int taps, seats, roof; string fob; bool esc, cctv, ind, tact;
            switch (category)
            {
                case "NSG1": case "NSG2": taps = 20; seats = 150; roof = 500; fob = "covered"; esc = true; cctv = true; ind = true; tact = true; break;
                case "NSG3": taps = 20; seats = 125; roof = 400; fob = "covered"; esc = true; cctv = false; ind = true; tact = false; break;
                case "NSG4": taps = 20; seats = 100; roof = 200; fob = "covered"; esc = false; cctv = false; ind = false; tact = false; break;
                case "NSG5": taps = 8; seats = 50; roof = 50; fob = "open"; esc = false; cctv = false; ind = false; tact = false; break;
                case "NSG6": taps = 2; seats = 10; roof = 50; fob = "none"; esc = false; cctv = false; ind = false; tact = false; break;
                default:
                    return new StationAmenities { benchEvery = 28, waterBooths = 1, canopyMax = double.PositiveInfinity, fob = "covered", indicators = true };
            }
            return new StationAmenities
            {
                benchEvery = seats >= 150 ? 10 : seats >= 100 ? 20 : seats >= 50 ? 30 : 60,
                waterBooths = taps >= 20 ? 2 : 1,
                canopyMax = roof >= 400 ? double.PositiveInfinity : roof >= 200 ? 160 : roof >= 50 && seats >= 50 ? 110 : 40,
                fob = fob, escalators = esc, cctv = cctv, indicators = ind, tactile = tact,
            };
        }
    }

    // ---------------------------------------------------------------------------------------------- sign atlas layout

    /// <summary>Web buildSignAtlas layout: where every sign of one station sits in its 2048 px wide atlas (web canvas pixels).</summary>
    public sealed class StationSignLayout
    {
        public struct Rect { public string key; public int x, y, w, h; }

        public const int Width = 2048;
        public int height;
        public readonly List<Rect> rects = new List<Rect>();
        public bool threeLines;      // regional line on the board
        public bool mslStrip;
        /// <summary>ST3 coach guidance per platform; empty without indicators.</summary>
        public List<CoachGuidance> guidance = new List<CoachGuidance>();

        private int px, py, rowH;

        private Rect Pack(string key, int w, int h)
        {
            if (px + w > Width) { px = 0; py += rowH + 4; rowH = 0; }
            var r = new Rect { key = key, x = px, y = py, w = w, h = h };
            px += w + 4;
            rowH = Math.Max(rowH, h);
            rects.Add(r);
            return r;
        }

        public bool TryGet(string key, out Rect r)
        {
            for (int i = 0; i < rects.Count; i++) if (rects[i].key == key) { r = rects[i]; return true; }
            r = default;
            return false;
        }

        public static StationSignLayout For(StationInput st)
        {
            var a = new StationSignLayout();
            a.threeLines = !string.IsNullOrEmpty(st.regional) && st.regional != st.hindi;
            a.mslStrip = !double.IsNaN(st.msl);
            a.Pack("board", 1024, (a.threeLines ? 440 : 320) + (a.mslStrip ? 84 : 0)); // textures.js drawStationBoard
            a.Pack("disc", 512, 512);
            a.Pack("clock", 256, 256);
            foreach (var pf in st.platforms) a.Pack("pf:" + pf.id, 256, 256);
            a.Pack("way", 512, 128);
            a.Pack("wait", 512, 128);
            a.Pack("book", 512, 128);
            if (st.HasFood) a.Pack("food", 1024, 256);
            if (st.signature == "igatpuri") a.Pack("brake", 512, 256);
            // ST3: one cell per platform's train number and per coach code (web: Object.entries order)
            a.guidance = CoachGuidance.For(st);
            foreach (var cg in a.guidance)
            {
                a.Pack("cgTrain:" + cg.platform, 192, 96);
                foreach (var code in cg.codes) if (!a.TryGet("cg:" + code, out _)) a.Pack("cg:" + code, 192, 96);
            }
            int H = 0;
            foreach (var r in a.rects) H = Math.Max(H, r.y + r.h);
            a.height = (int)Math.Ceiling(H / 64.0) * 64;
            return a;
        }
    }

    /// <summary>ST3 coach guidance display boards (web stationSigns.js coachGuidance): the train due at a platform and
    /// the coach that stops under each board. Trains, numbers and rake orders are the game's own.</summary>
    public sealed class CoachGuidance
    {
        public string platform, train;
        public string[] codes;

        static readonly string[][] RAKES =
        {
            new[] { "EOG", "GEN", "GEN", "S1", "S2", "S3", "S4", "S5", "S6", "PC", "B1", "B2", "B3", "B4", "B5", "A1", "A2", "H1", "GEN", "GEN", "SLR" },
            new[] { "EOG", "H1", "A1", "A2", "A3", "A4", "PC", "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "B9", "B10", "EOG" },
            new[] { "EOG", "E1", "C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10", "EOG" },
        };
        static readonly string[] PREFIX = { "12", "12", "22", "20", "11" };

        public static List<CoachGuidance> For(StationInput st)
        {
            var list = new List<CoachGuidance>();
            if (!StationAmenities.For(st.category).indicators) return list;
            foreach (var pf in st.platforms)
            {
                var r = StationPlan.SeededRandom(StationPlan.HashSeed("st3:" + st.id + ":" + pf.id));
                string[] rake = RAKES[(int)Math.Floor(r() * RAKES.Length)];
                string train = PREFIX[(int)Math.Floor(r() * PREFIX.Length)];
                train += (100 + (int)Math.Floor(r() * 900)).ToString(CultureInfo.InvariantCulture);
                var codes = (string[])rake.Clone();
                if (r() >= 0.5) Array.Reverse(codes);
                list.Add(new CoachGuidance { platform = pf.id, train = train, codes = codes });
            }
            // a JS object lists its whole-number keys first, in ascending order, then the others as added
            var sorted = new List<CoachGuidance>();
            foreach (var c in list) if (int.TryParse(c.platform, NumberStyles.None, CultureInfo.InvariantCulture, out _)) sorted.Add(c);
            sorted.Sort((a, b) => int.Parse(a.platform, CultureInfo.InvariantCulture).CompareTo(int.Parse(b.platform, CultureInfo.InvariantCulture)));
            foreach (var c in list) if (!sorted.Contains(c)) sorted.Add(c);
            return sorted;
        }
    }

    /// <summary>One sign face (web addSign): for the tests and for anything that wants to know where boards are.</summary>
    public struct StationSign
    {
        public string key;
        public bool disc;
        public float w, h, x, y, z, rotY;
    }

    public struct StationLight { public float x, y, z; public bool small; }

    public sealed class StationLights
    {
        public readonly List<StationLight> tubes = new List<StationLight>();
        public readonly List<StationLight> posts = new List<StationLight>();
        public readonly List<StationLight> boards = new List<StationLight>();
    }

    /// <summary>A built station: merged geometry per material key plus everything the web builder returns.</summary>
    public sealed class StationModel
    {
        public StationInput input;
        public StationMeshBuilder b;
        public StationSignLayout atlas;
        public readonly StationLights lights = new StationLights();
        public readonly StationFloor floor = new StationFloor();
        public readonly List<StationSign> signs = new List<StationSign>();
        public bool clockTower;
        public double fobX = double.NaN; // NaN = no FOB
    }

    // ---------------------------------------------------------------------------------------------- the builders

    public static class StationPlan
    {
        public const double PlatformTop = 0.5 + 0.16 + 0.76; // TRACK.railTop + 0.76 (high-level platform ≈ 760 mm above rail)
        public const double CanopyH = PlatformTop + 4.6;
        public const double FobDeck = 9.0;
        private const double PT = PlatformTop;
        private const double PI = Math.PI;

        /// <summary>Segments of the round tertiary boards and clock faces (web: 32). Lower on phones to save triangles.</summary>
        public static int DiscSegments = 32;

        public static int Hex(string s, int fallback = 0xffffff)
        {
            if (string.IsNullOrEmpty(s)) return fallback;
            s = s.Trim().TrimStart('#');
            if (s.Length == 3) s = new string(new[] { s[0], s[0], s[1], s[1], s[2], s[2] });
            return int.TryParse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int v) ? v : fallback;
        }

        private static double ZOf(double lat) => -lat;
        private static double JsRound(double v) => Math.Floor(v + 0.5);

        /// <summary>Web world/geometry.js seededRandom (mulberry32).</summary>
        public static Func<double> SeededRandom(uint seed)
        {
            uint a = seed;
            return () =>
            {
                unchecked
                {
                    a += 0x6d2b79f5u;
                    uint t = a;
                    t = (t ^ (t >> 15)) * (t | 1u);
                    t ^= t + (t ^ (t >> 7)) * (t | 61u);
                    return (t ^ (t >> 14)) / 4294967296.0;
                }
            };
        }

        /// <summary>Web stationBuild.js hashSeed (FNV-1a over UTF-16 code units).</summary>
        public static uint HashSeed(string str)
        {
            unchecked
            {
                uint h = 2166136261u;
                for (int i = 0; i < str.Length; i++) h = (h ^ str[i]) * 16777619u;
                uint r = h % 2147483647u;
                return r == 0 ? 1u : r;
            }
        }

        /// <summary>Web stationLayouts.js platformSpan.</summary>
        public static void PlatformSpan(StationInput st, int i, out double x0, out double x1)
        {
            double L = st.length;
            if (i == 0 || st.otherPfLength <= 0) { x0 = -L / 2; x1 = L / 2; return; }
            double l = Math.Min(L, st.otherPfLength);
            x0 = -l / 2; x1 = l / 2;
        }

        // ---- board text (web stationRules.js boardNames + textures.js drawStationBoard)

        private static readonly Regex JunctionEn = new Regex(@"\s+Junction\b", RegexOptions.IgnoreCase);
        private static readonly Regex JunctionHi = new Regex(@"\s*जंक्शन");

        public static string BoardEnglish(StationInput st) => JunctionEn.Replace(st.name ?? "", " Jn.", 1);
        public static string BoardHindi(StationInput st) => JunctionHi.Replace(st.hindi ?? st.name ?? "", " जं.", 1);

        public static string MslText(double msl)
        {
            double m = Math.Floor(msl * 100 + 0.5) / 100;
            return m.ToString("0.##", CultureInfo.InvariantCulture);
        }

        public static string MslLine(double msl)
        {
            string m = MslText(msl);
            return "समुद्र तल से ऊँचाई " + m + " मी.  ·  MSL " + m + " M";
        }

        /// <summary>The lines of the yellow name board, top to bottom: [regional], Hindi, ENGLISH, [MSL strip].</summary>
        public static List<string> BoardLines(StationInput st)
        {
            var lines = new List<string>();
            if (!string.IsNullOrEmpty(st.regional) && st.regional != st.hindi) lines.Add(st.regional);
            lines.Add(BoardHindi(st));
            lines.Add(BoardEnglish(st).ToUpperInvariant());
            if (!double.IsNaN(st.msl)) lines.Add(MslLine(st.msl));
            return lines;
        }

        // ---- shared helpers

        private static void Bx(StationMeshBuilder b, double x0, double x1, double y0, double y1, double z0, double z1, int col, string mat = "body", double uvScale = 0)
            => b.Box(x0, x1, y0, y1, Math.Min(z0, z1), Math.Max(z0, z1), col, mat, uvScale);

        private static void Light(List<StationLight> list, double x, double y, double z, bool small = false)
            => list.Add(new StationLight { x = (float)x, y = (float)y, z = (float)z, small = small });

        /// <summary>Web addSign.</summary>
        private static void Sign(StationModel m, string key, double w, double h, double x, double y, double z, double rotY, bool dbl, bool disc = false, double gap = 0.02, string mat = "signs")
        {
            if (m.atlas == null || !m.atlas.TryGet(key, out var r)) return;
            double W = StationSignLayout.Width, H = m.atlas.height;
            double u0 = r.x / W, u1 = (r.x + r.w) / W, vTop = 1 - r.y / H, vBot = 1 - (r.y + r.h) / H;
            for (int flip = 0; flip < (dbl ? 2 : 1); flip++)
            {
                double a = rotY + flip * PI;
                double off = flip == 1 ? -gap : gap;
                double sx = x + Math.Sin(rotY) * off, sz = z + Math.Cos(rotY) * off;
                m.b.SignFace(disc, w, h, sx, y, sz, a, u0, u1, vBot, vTop, DiscSegments, mat);
                if (mat == "signs") m.signs.Add(new StationSign { key = key, disc = disc, w = (float)w, h = (float)(disc ? w : h), x = (float)sx, y = (float)y, z = (float)sz, rotY = (float)a });
            }
        }

        private static void ChaiStall(StationMeshBuilder b, double x, double zm)
        {
            b.Box(x - 2.2, x + 2.2, PT, PT + 1.05, zm - 1.2, zm + 1.2, 0x1d487a);
            b.Box(x - 2.3, x + 2.3, PT + 1.05, PT + 1.12, zm - 1.25, zm + 1.25, 0xb4bac0);
            b.Box(x - 2.4, x + 2.4, PT + 2.35, PT + 2.45, zm - 1.35, zm + 1.35, 0xf2b528);
            foreach (double sx in new[] { -2.2, 2.2 })
                foreach (double sz in new[] { -1.2, 1.2 })
                    b.Box(x + sx - 0.04, x + sx + 0.04, PT + 1.05, PT + 2.35, zm + sz - 0.04, zm + sz + 0.04, 0x333333);
            b.Cyl(0.22, 0.55, x - 1.1, PT + 1.4, zm + 0.4, 0xd09530, 14);
            b.Box(x - 0.3, x + 1.6, PT + 1.12, PT + 1.6, zm - 0.8, zm + 0.8, 0xa5cbe2, "lamp");
        }

        // order of the two spout cylinders differs between the classic (+z then -z) and the realistic (+z then -z) station: same
        private static void WaterBooth(StationMeshBuilder b, double x, double zm)
        {
            b.Box(x - 1.6, x + 1.6, PT, PT + 0.85, zm - 0.8, zm + 0.8, 0x235999);
            b.Box(x - 1.5, x + 1.5, PT + 0.85, PT + 0.95, zm - 0.7, zm + 0.7, 0xcfd4da);
            foreach (double tapX in new[] { -0.9, 0.0, 0.9 })
            {
                b.Cyl(0.025, 0.35, x + tapX, PT + 1.12, zm, 0xb0b8c0, 8);
                b.Cyl(0.02, 0.12, x + tapX, PT + 1.25, zm + 0.06, 0xb0b8c0, 6, 'z');
                b.Cyl(0.02, 0.12, x + tapX, PT + 1.25, zm - 0.06, 0xb0b8c0, 6, 'z');
            }
            b.Box(x - 1.4, x + 1.4, PT + 2.1, PT + 2.45, zm - 0.05, zm + 0.05, 0x1d5e9f);
            foreach (double legX in new[] { -1.3, 1.3 })
                b.Box(x + legX - 0.03, x + legX + 0.03, PT + 0.95, PT + 2.1, zm - 0.03, zm + 0.03, 0x444444);
        }

        private static void Bench(StationMeshBuilder b, double x, double zm)
        {
            b.Box(x - 1.1, x - 0.95, PT, PT + 0.85, zm - 0.35, zm + 0.35, 0x6e1f1f);
            b.Box(x + 0.95, x + 1.1, PT, PT + 0.85, zm - 0.35, zm + 0.35, 0x6e1f1f);
            b.Box(x - 0.95, x + 0.95, PT + 0.42, PT + 0.47, zm - 0.32, zm + 0.32, 0xab6b34);
            b.Box(x - 0.95, x + 0.95, PT + 0.65, PT + 0.82, zm - 0.05, zm + 0.05, 0xab6b34);
        }

        private static void GuidanceBoard(StationModel m, double x, double zm, CoachGuidance cg = null, int k = 0)
        {
            var b = m.b;
            b.Box(x - 0.03, x + 0.03, CanopyH - 1.1, CanopyH, zm - 0.4, zm - 0.35, 0x222222);
            b.Box(x - 0.03, x + 0.03, CanopyH - 1.1, CanopyH, zm + 0.35, zm + 0.4, 0x222222);
            b.Box(x - 0.45, x + 0.45, CanopyH - 1.42, CanopyH - 1.1, zm - 0.7, zm + 0.7, 0x141414);
            if (cg != null)
            {
                // ST3: dark LED face with the train number (left) and the coach that stops here (right); blank beyond the rake
                b.Box(x - 0.43, x + 0.43, CanopyH - 1.4, CanopyH - 1.12, zm - 0.72, zm + 0.72, 0x0b0b0b);
                if (k < cg.codes.Length)
                    foreach (int s in new[] { -1, 1 })
                    {
                        double rotY = s > 0 ? 0 : PI, dir = Math.Cos(rotY), zf = zm + s * 0.725;
                        Sign(m, "cgTrain:" + cg.platform, 0.4, 0.2, x - dir * 0.21, CanopyH - 1.26, zf, rotY, false, false, 0.004, "led");
                        Sign(m, "cg:" + cg.codes[k], 0.4, 0.2, x + dir * 0.21, CanopyH - 1.26, zf, rotY, false, false, 0.004, "led");
                    }
            }
            else
            {
                b.Box(x - 0.43, x + 0.43, CanopyH - 1.4, CanopyH - 1.12, zm - 0.72, zm - 0.69, 0xff9500, "lamp");
                b.Box(x - 0.43, x + 0.43, CanopyH - 1.4, CanopyH - 1.12, zm + 0.69, zm + 0.72, 0xff9500, "lamp");
            }
            Light(m.lights.boards, x, CanopyH - 1.26, zm - 0.78);
            Light(m.lights.boards, x, CanopyH - 1.26, zm + 0.78);
        }

        private static void PlatformClock(StationMeshBuilder b, double zm)
        {
            b.Cyl(0.45, 0.16, 0, CanopyH - 1.15, zm, 0xf8f8f4, 24, 'x');
            b.Cyl(0.48, 0.12, 0, CanopyH - 1.15, zm, 0x1a1a1a, 24, 'x');
            b.Box(-0.02, 0.02, CanopyH - 0.7, CanopyH, zm - 0.03, zm + 0.03, 0x222222);
        }

        private static void LampPost(StationModel m, double x, double zm)
        {
            m.b.Box(x - 0.08, x + 0.08, PT, PT + 5.2, zm - 0.08, zm + 0.08, 0x5b6066);
            m.b.Box(x - 0.25, x + 0.25, PT + 5.1, PT + 5.3, zm - 0.5, zm + 0.5, 0xe9e6dc, "lamp");
            Light(m.lights.posts, x, PT + 5.0, zm);
        }

        private static void PlatformSlab(StationMeshBuilder b, double x0, double x1, double z0, double z1)
        {
            b.Box(x0, x1, 0, PT - 0.05, z0, z1, 0xb9b1a4, "platform", 6);
            b.Box(x0, x1, PT - 0.05, PT, z0 + 0.5, z1 - 0.5, 0xd9d3c8, "platform", 6);
        }

        // ============================================================================ classic station

        /// <summary>
        /// Web buildStation (the classic station) plus the boards Station.jsx adds to it: yellow name boards along each
        /// platform, blue platform-number boards under the canopy and the name board on the building (drawn here from
        /// the same sign atlas as the realistic station, so they cost no extra draw calls).
        /// `webOnly` = only what buildStation itself makes (for the golden test).
        /// </summary>
        public static StationModel BuildClassic(StationInput st, bool webOnly = false)
        {
            var m = new StationModel { input = st, b = new StationMeshBuilder(), atlas = StationSignLayout.For(st) };
            var b = m.b;
            b.floor = m.floor; b.floorTop = PT;
            double L = st.length;
            double canopyLen = Math.Min(st.canopy, L - 60);
            var PF = st.platforms;

            foreach (var pf in PF)
            {
                double z0 = Math.Min(ZOf(pf.la), ZOf(pf.lb));
                double z1 = Math.Max(ZOf(pf.la), ZOf(pf.lb));
                double zm = (z0 + z1) / 2;
                double width = z1 - z0;
                PlatformSlab(b, -L / 2, L / 2, z0, z1);
                for (int e = 0; e < 2; e++)
                {
                    double edge = e == 0 ? z0 : z1;
                    int inward = e == 0 ? 1 : -1;
                    if (e == 0) b.Box(-L / 2, L / 2, PT - 0.05, PT + 0.005, z0, z0 + 0.5, 0xe8e4da);
                    else b.Box(-L / 2, L / 2, PT - 0.05, PT + 0.005, z1 - 0.5, z1, 0xe8e4da);
                    double zl = edge + inward * 0.75;
                    b.Box(-L / 2, L / 2, PT, PT + 0.01, zl - 0.08, zl + 0.08, 0xf2c230);
                }
                for (double x = -canopyLen / 2; x <= canopyLen / 2; x += 10)
                {
                    b.Box(x - 0.15, x + 0.15, PT, CanopyH, zm - 0.15, zm + 0.15, st.cCanopy);
                    b.Box(x - 0.08, x + 0.08, CanopyH - 0.6, CanopyH, zm - width / 2 + 1, zm + width / 2 - 1, st.cCanopy);
                }
                b.Box(-canopyLen / 2 - 2, canopyLen / 2 + 2, CanopyH, CanopyH + 0.18, z0 + 0.3, z1 - 0.3, st.cRoof, "roof");
                b.Box(-canopyLen / 2 - 2, canopyLen / 2 + 2, CanopyH - 0.35, CanopyH, z0 + 0.3, z0 + 0.45, st.cTrim);
                b.Box(-canopyLen / 2 - 2, canopyLen / 2 + 2, CanopyH - 0.35, CanopyH, z1 - 0.45, z1 - 0.3, st.cTrim);
                for (double x = -canopyLen / 2 + 5; x < canopyLen / 2; x += 10)
                {
                    foreach (double zt in new[] { z0 + 2.2, z1 - 2.2 })
                    {
                        b.Box(x - 0.6, x + 0.6, CanopyH - 0.62, CanopyH - 0.56, zt - 0.05, zt + 0.05, 0xf4f1e6, "lamp");
                        Light(m.lights.tubes, x, CanopyH - 0.66, zt);
                    }
                }
                for (double x = -canopyLen / 2 + 15; x < canopyLen / 2; x += 28)
                {
                    m.floor.seats.Add(new StationFloor.Spot(x, zm));
                    Bench(b, x, zm);
                }
                for (double x = -canopyLen / 2 + 18; x < canopyLen / 2; x += 24) GuidanceBoard(m, x, zm);
                PlatformClock(b, zm);
                const double stallX = -28;
                m.floor.stalls.Add(new StationFloor.Spot(stallX, zm));
                ChaiStall(b, stallX, zm);
                WaterBooth(b, 35, zm);
                for (double x = -L / 2 + 12; x < L / 2; x += 24)
                {
                    if (Math.Abs(x) < canopyLen / 2 + 3) continue;
                    LampPost(m, x, zm);
                }
            }

            if (st.fob) { BuildFob(m, L, st.cCanopy, true, st.cRoof, false); }
            if (st.building == "grand") BuildGrandBuilding(m, st.side);
            else BuildSmallBuilding(m, st.side);

            if (!webOnly)
            {
                // Station.jsx: three name boards along every platform, two posts each (4.2 m wide, bottom 2.45 m up)
                m.atlas.TryGet("board", out var br);
                double boardW = 4.2, boardH = boardW / ((double)br.w / br.h);
                double pfBoardX = Math.Min(60, canopyLen / 2 - 6);
                foreach (var pf in PF)
                {
                    double zm = (ZOf(pf.la) + ZOf(pf.lb)) / 2;
                    foreach (double x in new[] { -L / 2 + 30, L / 2 - 30, -40.0 })
                    {
                        double ph = 3 + boardH - 1.3;
                        foreach (double px in new[] { -1.7, 1.7 })
                            b.Box(x + px - 0.05, x + px + 0.05, PT + 1.5 + (boardH - 1.3) / 2 - ph / 2, PT + 1.5 + (boardH - 1.3) / 2 + ph / 2, zm - 0.05, zm + 0.05, 0x2d2d2d);
                        Sign(m, "board", boardW, boardH, x, PT + 2.45 + boardH / 2, zm, 0, true, false, 0.03);
                    }
                    // blue platform-number boards hanging under each canopy, facing along the track (double sided)
                    foreach (double x in new[] { -pfBoardX, pfBoardX })
                        Sign(m, "pf:" + pf.id, 0.8, 0.8, x, CanopyH - 1.0, zm, -PI / 2, true, false, 0);
                }
                double zB = ZOf(PF[0].lb);
                if (st.building == "grand") Sign(m, "board", 16, 16 / ((double)br.w / br.h), 0, 7.2, zB - 1 + 0.04, 0, false, false, 0);
                else Sign(m, "board", 7, 7 / ((double)br.w / br.h), 0, PT + 5.6, zB - 0.4, 0, false, false, 0);
            }
            return m;
        }

        /// <summary>Web buildFob / the FOB block of buildRealStation. `escalators`: NSG-1..3 on platforms at least 7.5 m wide.</summary>
        private static void BuildFob(StationModel m, double L, int canopyCol, bool covered, int roofCol, bool escalators)
        {
            var b = m.b;
            var PF = m.input.platforms;
            double fobX = L / 2 - Math.Min(70, L * 0.22);
            m.fobX = fobX;
            double maxLat = double.NegativeInfinity, minLat = double.PositiveInfinity;
            foreach (var p in PF) { maxLat = Math.Max(maxLat, Math.Max(p.la, p.lb)); minLat = Math.Min(minLat, Math.Min(p.la, p.lb)); }
            double zMin = ZOf(maxLat) - 2;
            double zMax = ZOf(minLat) + 1;
            b.Box(fobX - 2, fobX + 2, FobDeck, FobDeck + 0.4, zMin, zMax, 0xc9c2b4);
            b.Box(fobX - 2, fobX + 2, FobDeck + 0.4, FobDeck + 1.5, zMin, zMin + 0.12, 0xd8d0c0);
            b.Box(fobX - 2, fobX + 2, FobDeck + 0.4, FobDeck + 1.5, zMax - 0.12, zMax, 0xd8d0c0);
            if (covered) b.Box(fobX - 2.3, fobX + 2.3, FobDeck + 3.0, FobDeck + 3.15, zMin, zMax, roofCol, "roof");
            double run = (FobDeck - PT) * 1.6;
            foreach (var pf in PF)
            {
                double zm = (ZOf(pf.la) + ZOf(pf.lb)) / 2;
                b.Box(fobX - 0.3, fobX + 0.3, PT, FobDeck, zm - 0.3, zm + 0.3, canopyCol);
                double len = Math.Sqrt(run * run + (FobDeck - PT) * (FobDeck - PT));
                double ang = Math.Atan2(FobDeck - PT, run);
                m.floor.blocks.Add(new StationFloor.Block((fobX - 2 - run), (fobX - 1.7), (zm + 0.5), (zm + 2.7)));
                b.RotBox(len, 0.3, 2.2, fobX - 2 - run / 2, (PT + FobDeck) / 2, zm + 1.6, 0, 0, ang, 0xbfb7a8);
                if (escalators && Math.Abs(pf.lb - pf.la) >= 7.5)
                {
                    Escalator(b, fobX - 2, zm - 1.7, FobDeck);
                    m.floor.blocks.Add(new StationFloor.Block((fobX - 3 - (FobDeck - PT) * 1.73), (fobX - 1), (zm - 2.5), (zm - 0.9)));
                }
            }
        }

        /// <summary>Web buildGrandBuilding.</summary>
        private static void BuildGrandBuilding(StationModel m, int side)
        {
            var b = m.b; var st = m.input;
            double pf1Far = st.platforms[0].lb;
            double bz0 = ZOf(pf1Far) - 16 * side;
            double bz1 = ZOf(pf1Far) - 1 * side;
            double zA = Math.Min(bz0, bz1), zB = Math.Max(bz0, bz1);
            b.Box(-60, 60, 0, 10, zA, zB, st.cBuilding, "facade", 3.4);
            b.Box(-61, 61, 10, 11, zA - 0.5, zB + 0.5, st.cTrim);
            b.Box(-61, 61, 3.6, 4.0, zA - 0.3, zB + 0.3, st.cTrim);
            b.Box(-16, 16, 11, 15, zA + 2, zB - 2, st.cBuilding);
            b.Box(-17, 17, 15, 15.8, zA + 1.5, zB - 1.5, st.cTrim);
            foreach (double x in new[] { -55.0, 55, -14, 14 })
            {
                b.Box(x - 1.5, x + 1.5, 11, 13.5, zA + 1, zA + 4, st.cTrim);
                b.Sphere(1.8, 10, 6, 0, PI / 2, x, 13.5, zA + 2.5, st.cTrim);
            }
            for (double x = -54; x <= 54; x += 12) Light(m.lights.posts, x, 4.6, ZOf(pf1Far) - 0.5 * side, true);
        }

        /// <summary>Web buildSmallBuilding.</summary>
        private static void BuildSmallBuilding(StationModel m, int side)
        {
            var b = m.b; var st = m.input;
            double pf1Far = st.platforms[0].lb;
            double z0 = ZOf(pf1Far) - 9 * side;
            double z1 = ZOf(pf1Far) - 0.6 * side;
            double zA = Math.Min(z0, z1), zB = Math.Max(z0, z1);
            double zFront = ZOf(pf1Far) - 0.6 * side;
            b.Box(-16, 16, 0, PT + 4.2, zA + 2.2, zB - 0.2, st.cBuilding, "facade", 3.4);
            b.Box(-16.3, 16.3, PT + 4.2, PT + 4.5, zA + 2, zB, st.cTrim);
            for (int k = 0; k < 2; k++)
            {
                double za = k == 0 ? zA - 0.5 : (zA + zB) / 2;
                double zb = k == 0 ? (zA + zB) / 2 : zB + 2.4;
                double tilt = k == 0 ? 0.32 : -0.32;
                double w = zb - za;
                b.RotBox(34, 0.25, w / Math.Cos(0.32), 0, PT + 5.2, (za + zb) / 2, tilt * side, 0, 0, st.cRoof, "roof");
            }
            for (double x = -14; x <= 14; x += 4)
                b.Box(x - 0.12, x + 0.12, PT, PT + 4.2, zFront - 0.12 + side * 0.3, zFront + 0.12 + side * 0.3, st.cTrim);
            b.Box(-3, 3, PT + 2.9, PT + 3.6, zFront - 0.06, zFront + 0.06, 0xf5c518);
            for (double x = -12; x <= 12; x += 6) Light(m.lights.posts, x, PT + 3.9, zFront + side * 0.4, true);
        }

        // ============================================================================ realistic station

        private const double SignClear = 2.6; // RB: hanging signs ≥ 2.5 m clear of the floor

        private static void HangingSign(StationModel m, string key, double x, double zm, double w, double h)
        {
            double yc = PT + SignClear + h / 2;
            foreach (int s in new[] { -1, 1 })
                m.b.Box(x - 0.02, x + 0.02, yc + h / 2, CanopyH, zm + s * (w / 2 - 0.08) - 0.02, zm + s * (w / 2 - 0.08) + 0.02, 0x2b2b2b);
            m.b.Box(x - 0.03, x + 0.03, yc - h / 2 - 0.03, yc + h / 2 + 0.03, zm - w / 2 - 0.03, zm + w / 2 + 0.03, 0x1b1b1b);
            Sign(m, key, w, h, x, yc, zm, PI / 2, true, false, 0.035);
        }

        private sealed class Ctx
        {
            public StationModel m; public StationMeshBuilder b; public StationInput station;
            public double L, zBack, zRight, fobX, fobX2;
            public double[] platformZs;
        }

        /// <summary>ST1 clutter and ST2 platform life (fans, bins, trolleys, luggage, dogs, handcarts). Off on the Low tier.</summary>
        public static bool Clutter = true;

        // ST1 platform clutter (web stationBuild.js); numbers and places are game assumptions
        private static void PlatformClutter(StationModel m, int i, double x0, double x1, double C, double zm, double width, Func<double, double, bool> free)
        {
            var b = m.b;
            var r1 = SeededRandom(HashSeed("st1:" + m.input.id + ":" + i.ToString(CultureInfo.InvariantCulture)));
            // ceiling fans in every other canopy bay, one or two across the platform
            double[] fanZ = width > 7 ? new[] { zm - width / 4, zm + width / 4 } : new[] { zm + 1.2 };
            for (double x = -C / 2 + 5; x < C / 2; x += 20)
                foreach (double fz in fanZ)
                {
                    b.Box(x - 0.02, x + 0.02, CanopyH - 0.75, CanopyH, fz - 0.02, fz + 0.02, 0x3b3b3b); // down-rod
                    b.Cyl(0.11, 0.14, x, CanopyH - 0.8, fz, 0xe9e6dc, 10);
                    for (int k = 0; k < 3; k++)
                    {
                        double a = k * 2 * PI / 3 + x * 0.37;
                        b.RotBox(0.62, 0.015, 0.11, x + Math.Cos(a) * 0.42, CanopyH - 0.84, fz + Math.Sin(a) * 0.42, 0, -a, 0, 0xece9df);
                    }
                }
            // twin dustbins (green wet, blue dry) beside every other canopy post
            for (double x = -C / 2 + 10; x < C / 2 - 1; x += 20)
            {
                double bx = x + 0.55;
                if (!free(bx, 0.6)) continue;
                for (int e = 0; e < 2; e++)
                {
                    double dz = e == 0 ? 0.45 : 0.98;
                    b.Box(bx - 0.22, bx + 0.22, PT, PT + 0.72, zm + dz - 0.22, zm + dz + 0.22, e == 0 ? 0x2e7d32 : 0x1f5aa8);
                    b.Box(bx - 0.24, bx + 0.24, PT + 0.72, PT + 0.78, zm + dz - 0.24, zm + dz + 0.24, 0x2a2a2a); // lid
                }
                b.Box(bx - 0.03, bx + 0.03, PT, PT + 0.78, zm + 0.69, zm + 0.74, 0x555555); // the stand
            }
            // iron parcel trolleys beyond the canopy, some loaded with gunny bags and cartons
            void Trolley(double x, double z, bool load)
            {
                b.Box(x - 1.25, x + 1.25, PT + 0.38, PT + 0.45, z - 0.6, z + 0.6, 0x4a4d50); // deck
                foreach (int s in new[] { -1, 1 })
                {
                    b.Box(x - 1.25, x + 1.25, PT + 0.45, PT + 0.62, z + s * 0.6 - 0.03, z + s * 0.6 + 0.03, 0x4a4d50); // side rail
                    foreach (double wx in new[] { -0.85, 0.85 }) b.Cyl(0.17, 0.08, x + wx, PT + 0.19, z + s * 0.5, 0x1e1e1e, 10, 'z');
                }
                b.Box(x + 1.25, x + 1.32, PT + 0.45, PT + 1.05, z - 0.55, z + 0.55, 0x4a4d50); // handle frame
                m.floor.blocks.Add(new StationFloor.Block((x - 1.3), (x + 1.35), (z - 0.65), (z + 0.65)));
                if (!load) return;
                int n = 3 + (int)Math.Floor(r1() * 4);
                for (int k = 0; k < n; k++)
                {
                    double lx = x - 0.85 + (k % 3) * 0.85;
                    double lz = z + (k < 3 ? -0.27 : 0.27);
                    double h = 0.35 + r1() * 0.25;
                    bool bag = r1() < 0.6;
                    b.Box(lx - 0.36, lx + 0.36, PT + 0.45, PT + 0.45 + h, lz - 0.26, lz + 0.26, bag ? (r1() < 0.5 ? 0xc7b48a : 0xb8a57c) : 0xa8743f);
                }
                if (r1() < 0.5) b.Box(x - 0.5, x + 0.4, PT + 0.95, PT + 1.3, z - 0.3, z + 0.3, 0xd6d1c4); // a white bale on top
            }
            for (int e = 0; e < 2; e++)
            {
                double a = e == 0 ? x0 + 12 : C / 2 + 6, c = e == 0 ? -C / 2 - 6 : x1 - 12;
                if (c - a < 6) continue;
                int count = 1 + (int)Math.Floor(r1() * 2);
                for (int k = 0; k < count; k++)
                {
                    double tx = a + r1() * (c - a);
                    double tz = zm + (r1() - 0.5) * Math.Max(0, width - 4);
                    Trolley(tx, tz, r1() < 0.7);
                    if (r1() < 0.6)
                        for (int j = 0; j < 4; j++)
                        {
                            double px = tx - 0.8 + j * 0.55;
                            b.Box(px - 0.25, px + 0.25, PT, PT + 0.35 + (j % 2) * 0.3, tz + 0.9, tz + 1.4, j % 2 != 0 ? 0xb8a57c : 0x9c6a3a);
                        }
                }
            }
        }

        private static readonly int[] Shawls = { 0x7a2e2e, 0x3b4f7a, 0x5b6b3a, 0x8a6a3a, 0x4a3a5a, 0x9a8a70 };
        private static readonly int[] DogCols = { 0xb78a55, 0xc9a06a, 0x2a2522, 0x8a6a48, 0xd8c3a0 };
        private static readonly int[] Goods = { 0xe8a33a, 0xd64a2a, 0x7cae3a, 0xc9a06a, 0xe8d27a };

        // ST2 platform life (web stationBuild.js): luggage heaps, sleepers in shawls, stray dogs, a vendor's handcart
        private static void PlatformLife(StationModel m, int i, double x0, double x1, double z0, double z1, double C, double zm, double width,
            List<double> trackZ, Func<double, double, bool> free, List<double[]> reserved)
        {
            var b = m.b;
            var floor = m.floor;
            var r2 = SeededRandom(HashSeed("st2:" + m.input.id + ":" + i.ToString(CultureInfo.InvariantCulture)));
            bool Clear(double x, double z, double hx, double hz)
            {
                foreach (var q in floor.blocks)
                    if (x + hx > q.x - 0.4 && x - hx < q.y + 0.4 && z + hz > q.z - 0.4 && z - hz < q.w + 0.4) return false;
                return true;
            }
            bool OnTrack(double e)
            {
                foreach (double tz in trackZ) if (Math.Abs(tz - e) < 2.5) return true;
                return false;
            }
            void Block(double a, double c, double d, double e) => floor.blocks.Add(new StationFloor.Block(a, c, d, e));
            // well behind the yellow line where a track runs along the edge, close to a wall otherwise
            double zLo = z0 + (OnTrack(z0) ? 2.3 : 1.1), zHi = z1 - (OnTrack(z1) ? 2.3 : 1.1);
            double PickZ() => zLo + r2() * Math.Max(0, zHi - zLo);
            int Shawl() => Shawls[(int)Math.Floor(r2() * Shawls.Length)];
            // families camped on the floor with their luggage (bedroll, steel trunk, cloth bundles)
            double camps = JsRound((C / 60) * (0.6 + r2() * 0.8));
            for (int k = 0; k < camps; k++)
            {
                double x = -C / 2 + 6 + r2() * (C - 12);
                double z = PickZ();
                if (!Clear(x, z, 1.2, 0.9) || !free(x, 1.2)) continue;
                b.Box(x - 0.45, x + 0.45, PT, PT + 0.42, z - 0.28, z + 0.28, r2() < 0.5 ? 0x2f4a6a : 0x3a3a3a); // steel trunk
                b.Box(x - 0.47, x + 0.47, PT + 0.3, PT + 0.33, z - 0.3, z + 0.3, 0x9aa0a6); // its band
                b.Cyl(0.17, 0.8, x + 0.05, PT + 0.59, z, Shawl(), 8, 'x'); // bedroll on top
                for (int j = 0; j < 2; j++)
                {
                    double bx = x + 0.7 + j * 0.42;
                    int col = Shawl();
                    b.Sphere(0.2, 8, 6, 0, PI, bx, PT + 0.16, z + (r2() - 0.5) * 0.3, col, 0.75); // cloth bundles
                }
                Block(x - 0.5, x + 1.2, z - 0.35, z + 0.35);
                // who sits here: one on the trunk, one or two on the floor beside it
                int o = r2() < 0.5 ? 1 : -1;
                floor.squats.Add(new StationFloor.Squat { x = (x - 0.1), z = z, side = o, onLuggage = true });
                int n = 1 + (int)Math.Floor(r2() * 2);
                for (int j = 0; j < n; j++) floor.squats.Add(new StationFloor.Squat { x = (x - 0.4 + j * 0.8), z = (z + o * 0.85), side = -o });
            }
            // sleepers, wrapped head to foot in a shawl
            int sleepers = (int)Math.Floor(r2() * 3);
            for (int k = 0; k < sleepers; k++)
            {
                double x = -C / 2 + 6 + r2() * (C - 12);
                var walls = new List<double>();
                if (!OnTrack(z0)) walls.Add(z0 + 1.15);
                if (!OnTrack(z1)) walls.Add(z1 - 1.15);
                double z = walls.Count > 0 ? walls[(int)Math.Floor(r2() * walls.Count)] : zm + (r2() < 0.5 ? -0.75 : 0.75);
                if (z < zLo - 0.2 || z > zHi + 0.2 || !Clear(x, z, 1.1, 0.4)) continue;
                int col = Shawl();
                b.CylLying(0.15, 0.17, 0.85, 8, x - 0.45, PT + 0.15, z + 0.06, 0.85, col); // legs
                b.Sphere(0.24, 8, 6, 0, PI, x + 0.02, PT + 0.2, z, col, 0.95, 1.1, 0.85); // hip
                b.Sphere(0.22, 8, 6, 0, PI, x + 0.5, PT + 0.21, z, col, 0.95, 1.2, 1); // shoulders
                b.Sphere(0.14, 8, 6, 0, PI, x + 0.86, PT + 0.25, z, col); // covered head
                b.Box(x + 0.72, x + 1.1, PT, PT + 0.14, z - 0.2, z + 0.2, 0x6b5a44); // bag for a pillow
                b.Box(x - 0.95, x - 0.6, PT, PT + 0.08, z - 0.12, z + 0.12, 0x2a2a2a); // chappals by the feet
                Block(x - 1.0, x + 1.05, z - 0.3, z + 0.3);
            }
            // stray dogs: curled up asleep, or standing about
            int dogs = (int)Math.Floor(r2() * 3);
            for (int k = 0; k < dogs; k++)
            {
                double x = x0 + 8 + r2() * (x1 - x0 - 16);
                double z = PickZ();
                if (!Clear(x, z, 0.6, 0.6)) continue;
                int col = DogCols[(int)Math.Floor(r2() * 5)];
                double yaw = r2() * PI * 2, cy = Math.Cos(yaw), sy = Math.Sin(yaw);
                // parts sit in the dog's own frame (+x = nose), turned by yaw
                double X(double lx, double lz) => x + cy * lx + sy * lz;
                double Z(double lx, double lz) => z - sy * lx + cy * lz;
                void Ell(double rx, double ry, double rz, double lx, double ly, double lz) =>
                    b.Sphere(1, 8, 6, 0, PI, X(lx, lz), PT + ly, Z(lx, lz), col, ry, rx, rz, yaw);
                if (r2() < 0.6)
                {
                    Ell(0.34, 0.15, 0.26, 0, 0.14, 0);
                    Ell(0.13, 0.09, 0.1, 0.2, 0.2, 0.18);
                    Ell(0.05, 0.05, 0.14, -0.2, 0.08, 0.2); // tail curled round
                }
                else
                {
                    for (int l = 0; l < 4; l++)
                    {
                        double lx = l < 2 ? -0.2 : 0.2, lz = l % 2 == 0 ? -0.07 : 0.07;
                        b.RotBox(0.06, 0.32, 0.06, X(lx, lz), PT + 0.16, Z(lx, lz), 0, yaw, 0, col);
                    }
                    Ell(0.3, 0.12, 0.11, 0, 0.4, 0); // body
                    Ell(0.07, 0.08, 0.07, 0.3, 0.48, 0); // neck
                    Ell(0.11, 0.08, 0.08, 0.38, 0.55, 0); // head
                    b.RotBox(0.1, 0.05, 0.06, X(0.49, 0), PT + 0.53, Z(0.49, 0), 0, yaw, 0, col); // muzzle
                    foreach (double ez in new[] { -0.04, 0.04 }) b.Cone(0.03, 0.08, 4, X(0.35, ez), PT + 0.65, Z(0.35, ez), yaw, col); // ears
                    b.CylArc(0.02, 0.025, 0.3, 5, 0, PI * 2, X(-0.4, 0), PT + 0.5, Z(-0.4, 0), 0, yaw, -0.9, col); // tail up
                }
                Block(x - 0.5, x + 0.5, z - 0.5, z + 0.5);
            }
            // a vendor's handcart on the bigger platforms, at the edge of the canopy
            if (width >= 6 && r2() < 0.75)
            {
                int end = r2() < 0.5 ? -1 : 1;
                double x = double.NaN;
                for (int t = 0; t < 12 && double.IsNaN(x); t++)
                {
                    double cx = end * (C / 2 - 3 - t * 2.5) * (t % 2 != 0 ? -1 : 1);
                    if (free(cx, 1.6) && Clear(cx, zm, 1.05, 0.7)) x = cx;
                }
                if (double.IsNaN(x)) return;
                foreach (int s in new[] { -1, 1 }) b.Cyl(0.3, 0.05, x - 0.3, PT + 0.3, zm + s * 0.62, 0x222222, 12, 'z');
                b.Box(x + 0.85, x + 0.95, PT, PT + 0.55, zm - 0.05, zm + 0.05, 0x4a3a2a); // stand leg
                b.Box(x - 1.0, x + 1.0, PT + 0.55, PT + 0.66, zm - 0.55, zm + 0.55, 0x7a5232); // deck
                for (double gx = -0.8; gx <= 0.81; gx += 0.4)
                    foreach (double gz in new[] { -0.3, 0, 0.3 })
                        b.Box(x + gx - 0.17, x + gx + 0.17, PT + 0.66, PT + 0.8 + r2() * 0.1, zm + gz - 0.13, zm + gz + 0.13, Goods[(int)Math.Floor(r2() * Goods.Length)]);
                b.Box(x - 1.0, x - 0.95, PT + 0.66, PT + 2.0, zm - 0.03, zm + 0.03, 0x555555); // umbrella pole
                b.Cyl(0, 0.35, x - 0.97, PT + 2.15, zm, r2() < 0.5 ? 0xc62828 : 0x1f5aa8, 10, 'y', 1.0, 0.05);
                Block(x - 1.05, x + 1.05, zm - 0.7, zm + 0.7);
                floor.stalls.Add(new StationFloor.Spot(x, zm));
                reserved.Add(new[] { x - 1.3, x + 1.3 });
            }
        }

        /// <summary>Web buildRealStation(station, atlas, { modelBuilding: false }).</summary>
        public static StationModel BuildReal(StationInput st)
        {
            var m = new StationModel { input = st, b = new StationMeshBuilder(), atlas = StationSignLayout.For(st) };
            var b = m.b;
            b.floor = m.floor; b.floorTop = PT;
            var PF = st.platforms;
            double L = st.length;
            var am = StationAmenities.For(st.category);
            bool country = st.building == "hut";
            var rand = SeededRandom(HashSeed("stn:" + st.id));
            m.atlas.TryGet("board", out var boardRect);
            double boardAspect = (double)boardRect.w / boardRect.h;
            double fobX = L / 2 - Math.Min(70, L * 0.22);
            double fobX2 = -fobX;
            bool wantFob = st.fob && am.fob != "none";
            double run = (FobDeck - PT) * 1.6;
            double zBack = ZOf(PF[0].lb);
            double zRight = double.NegativeInfinity;
            foreach (var p in PF) zRight = Math.Max(zRight, Math.Max(ZOf(p.la), ZOf(p.lb)));
            foreach (double t in st.tracks) zRight = Math.Max(zRight, ZOf(t) + 2);
            var trackZ = new List<double> { ZOf(0), ZOf(-5.3) };
            foreach (double t in st.tracks) trackZ.Add(ZOf(t));

            for (int i = 0; i < PF.Length; i++)
            {
                var pf = PF[i];
                PlatformSpan(st, i, out double x0, out double x1);
                double Lp = x1 - x0;
                double z0 = Math.Min(ZOf(pf.la), ZOf(pf.lb));
                double z1 = Math.Max(ZOf(pf.la), ZOf(pf.lb));
                double zm = (z0 + z1) / 2;
                double width = z1 - z0;
                double C = Math.Max(20, Math.Min(Math.Min(st.canopy, Lp - 60), am.canopyMax));
                Func<double, double> bay = (x) => -C / 2 + 5 + 10 * JsRound((x + C / 2 - 5) / 10);
                Func<double, double, bool> inCanopy = (x, mg) => Math.Abs(x) <= C / 2 - mg;
                var reserved = new List<double[]>();
                Func<double, double, bool> free = (x, hw) =>
                {
                    foreach (var r in reserved) if (x + hw > r[0] && x - hw < r[1]) return false;
                    return true;
                };

                PlatformSlab(b, x0, x1, z0, z1);
                for (int e = 0; e < 2; e++)
                {
                    double edge = e == 0 ? z0 : z1;
                    int inward = e == 0 ? 1 : -1;
                    if (e == 0) b.Box(x0, x1, PT - 0.05, PT + 0.005, z0, z0 + 0.5, 0xe8e4da);
                    else b.Box(x0, x1, PT - 0.05, PT + 0.005, z1 - 0.5, z1, 0xe8e4da);
                    double zl = edge + inward * 0.75;
                    b.Box(x0, x1, PT, PT + 0.01, zl - 0.08, zl + 0.08, 0xf2c230);
                    bool nearTrack = false;
                    foreach (double tz in trackZ) if (Math.Abs(tz - edge) < 2.5) { nearTrack = true; break; }
                    if (am.tactile && nearTrack)
                    {
                        double zt = edge + inward * 1.8;
                        b.Box(-C / 2, C / 2, PT, PT + 0.012, zt - 0.15, zt + 0.15, 0xe3b22a);
                    }
                }

                // canopy (a tin shelter at a country halt)
                int roofCol = country ? 0x8d9499 : st.cRoof;
                int postCol = country ? 0x5a6066 : st.cCanopy;
                for (double x = -C / 2; x <= C / 2 + 1e-6; x += 10)
                {
                    b.Box(x - 0.15, x + 0.15, PT, CanopyH, zm - 0.15, zm + 0.15, postCol);
                    b.Box(x - 0.08, x + 0.08, CanopyH - 0.6, CanopyH, zm - width / 2 + 1, zm + width / 2 - 1, postCol);
                    // tertiary name boards: round, tricolour, centre 2 m above the platform, on every other post (RB 2023)
                    if (JsRound((x + C / 2) / 10) % 2 == 0 && Math.Abs(x) > 0.5)
                        foreach (int s in new[] { -1, 1 })
                            Sign(m, "disc", 1, 1, x, PT + 2.0, zm + s * 0.17, s > 0 ? 0 : PI, false, true);
                }
                b.Box(-C / 2 - 2, C / 2 + 2, CanopyH, CanopyH + 0.18, z0 + 0.3, z1 - 0.3, roofCol, "roof");
                if (!country)
                {
                    b.Box(-C / 2 - 2, C / 2 + 2, CanopyH - 0.35, CanopyH, z0 + 0.3, z0 + 0.45, st.cTrim);
                    b.Box(-C / 2 - 2, C / 2 + 2, CanopyH - 0.35, CanopyH, z1 - 0.45, z1 - 0.3, st.cTrim);
                }
                for (double x = -C / 2 + 5; x < C / 2; x += 10)
                {
                    for (int k = 0; k < 2; k++)
                    {
                        if (country && k == 1) continue;
                        double zt = k == 0 ? z0 + 2.2 : z1 - 2.2;
                        b.Box(x - 0.6, x + 0.6, CanopyH - 0.62, CanopyH - 0.56, zt - 0.05, zt + 0.05, 0xf4f1e6, "lamp");
                        Light(m.lights.tubes, x, CanopyH - 0.66, zt);
                    }
                }

                // FOB stairs (and escalators) keep the platform clear around them
                if (wantFob) reserved.Add(new[] { fobX - 2 - run - 1.5, fobX + 1 });
                // the secondary name board, mid-platform, parallel to the track (RB: on long platforms)
                double xs = bay(-45);
                if (inCanopy(xs, 4) && !country)
                {
                    reserved.Add(new[] { xs - 2.3, xs + 2.3 });
                    double sbw = Math.Min(4.2, width - 1.4);
                    double sbh = sbw / boardAspect;
                    foreach (int s in new[] { -1, 1 })
                        b.Box(xs + s * (sbw / 2 - 0.2) - 0.05, xs + s * (sbw / 2 - 0.2) + 0.05, PT, PT + 2.45 + sbh, zm - 0.05, zm + 0.05, 0x2d2d2d);
                    Sign(m, "board", sbw, sbh, xs, PT + 2.45 + sbh / 2, zm, 0, true, false, 0.03);
                }
                // food stall with the station's own dish, else the chai stall; water booths / hand pump by category
                if (!country)
                {
                    double sx = bay(-25);
                    ChaiStall(b, sx, zm);
                    m.floor.stalls.Add(new StationFloor.Spot(sx, zm));
                    if (st.HasFood)
                    {
                        b.Box(sx - 1.7, sx - 1.6, PT + 2.45, PT + 3.4, zm - 0.05, zm + 0.05, 0x333333);
                        b.Box(sx + 1.6, sx + 1.7, PT + 2.45, PT + 3.4, zm - 0.05, zm + 0.05, 0x333333);
                        Sign(m, "food", 3.4, 0.85, sx, PT + 2.95, zm, 0, true, false, 0.03);
                    }
                    reserved.Add(new[] { sx - 2.7, sx + 2.7 });
                    double[] booths = { 35, -75 };
                    for (int k = 0; k < Math.Min(am.waterBooths, booths.Length); k++)
                    {
                        double x = bay(booths[k]);
                        if (!inCanopy(x, 4) || !free(x, 1.8)) continue;
                        WaterBooth(b, x, zm);
                        reserved.Add(new[] { x - 1.9, x + 1.9 });
                        // ST1: a stainless-steel water cooler beside the booth
                        if (free(x + 2.6, 0.5))
                        {
                            b.Box(x + 2.2, x + 2.95, PT, PT + 1.35, zm - 0.35, zm + 0.35, 0xc3c8cc);
                            b.Box(x + 2.15, x + 2.2, PT + 0.85, PT + 0.95, zm - 0.25, zm + 0.25, 0x8d949b); // taps panel
                            reserved.Add(new[] { x + 2.1, x + 3.05 });
                        }
                    }
                }
                else
                {
                    double x = bay(5);
                    HandPump(b, x, zm);
                    reserved.Add(new[] { x - 1, x + 1 });
                }
                // benches between the canopy posts, as many as the category's seats need (scaled)
                for (double x = -C / 2 + 5; x < C / 2; x += am.benchEvery)
                {
                    if (!free(x, 1.2)) continue;
                    m.floor.seats.Add(new StationFloor.Spot(x, zm));
                    Bench(b, x, zm);
                }
                if (!country && Clutter)
                {
                    PlatformClutter(m, i, x0, x1, C, zm, width, free);
                    PlatformLife(m, i, x0, x1, z0, z1, C, zm, width, trackZ, free, reserved);
                }
                // coach guidance display boards (NSG-1–3: electronic train indicators)
                if (am.indicators)
                {
                    CoachGuidance cg = null;
                    foreach (var g in m.atlas.guidance) if (g.platform == pf.id) cg = g;
                    int k = 0;
                    for (double x = -C / 2 + 18; x < C / 2; x += 24, k++) GuidanceBoard(m, x, zm, cg, k);
                }
                // CCTV domes along the canopy fascia (NSG-1/2)
                if (am.cctv)
                {
                    for (double x = -C / 2 + 20; x < C / 2; x += 40)
                    {
                        foreach (double zc in new[] { z0 + 0.9, z1 - 0.9 })
                        {
                            b.Box(x - 0.05, x + 0.05, CanopyH - 0.5, CanopyH, zc - 0.05, zc + 0.05, 0x333333);
                            b.Sphere(0.12, 8, 4, PI / 2, PI / 2, x, CanopyH - 0.5, zc, 0x1d1d1d);
                        }
                    }
                }
                // platform clock (as classic)
                if (!country)
                {
                    PlatformClock(b, zm);
                    foreach (int s in new[] { -1, 1 })
                        Sign(m, "clock", 0.86, 0.86, s * 0.085, CanopyH - 1.15, zm, s * PI / 2, false, true);
                }
                // platform number boards, 25 × 25 in, hanging under the canopy every 100 m (RB 2023)
                var numberXs = new List<double>();
                for (int k = 0; ; k++)
                {
                    double x = bay(-C / 2 + 30 + 100 * k);
                    if (x > C / 2 - 5) break;
                    numberXs.Add(x);
                    HangingSign(m, "pf:" + pf.id, x, zm, 0.635, 0.635);
                }
                // direction signs (RB colour codes): Way Out on every platform near the FOB; on PF1 also Waiting Hall and Booking
                var dirKeys = new List<string>(); var dirAt = new List<double>();
                if (i == 0) { dirKeys.Add("way"); dirAt.Add(-15); dirKeys.Add("wait"); dirAt.Add(15); dirKeys.Add("book"); dirAt.Add(45); }
                else if (wantFob) { dirKeys.Add("way"); dirAt.Add(fobX - 25); }
                for (int k = 0; k < dirKeys.Count; k++)
                {
                    double x = bay(dirAt[k]);
                    if (numberXs.Contains(x)) x += 10;
                    if (inCanopy(x, 5)) HangingSign(m, dirKeys[k], x, zm, 1.6, 0.4);
                }
                // lamp posts beyond the canopy, with a tertiary board on each; none where the end boards stand
                for (double x = x0 + 12; x < x1; x += 24)
                {
                    if (Math.Abs(x) < C / 2 + 3 || x > x1 - 9) continue;
                    LampPost(m, x, zm);
                    foreach (int s in new[] { -1, 1 })
                        Sign(m, "disc", 1, 1, x, PT + 2.0, zm + s * 0.1, s > 0 ? 0 : PI, false, true);
                }
                // primary name boards at both ends of the platform, at right angles to the track (RB 2023)
                double bw = Math.Min(4.2, width - 1.4);
                double bh = bw / boardAspect;
                foreach (double xe in new[] { x0 + 5, x1 - 5 })
                {
                    foreach (int s in new[] { -1, 1 })
                        b.Box(xe - 0.05, xe + 0.05, PT, PT + 2.45 + bh, zm + s * (bw / 2 - 0.15) - 0.05, zm + s * (bw / 2 - 0.15) + 0.05, 0x2d2d2d);
                    Sign(m, "board", bw, bh, xe, PT + 2.45 + bh / 2, zm, PI / 2, true, false, 0.03);
                }
            }

            // ---- foot-over-bridge: covered / open by category; escalators at NSG-1–3
            if (wantFob) BuildFob(m, L, st.cCanopy, am.fob == "covered", st.cRoof, am.escalators);

            // ---- buildings: signature (S3/S4), else the grand block / wayside office / country hut
            var platformZs = new double[PF.Length];
            for (int i = 0; i < PF.Length; i++) platformZs[i] = (ZOf(PF[i].la) + ZOf(PF[i].lb)) / 2;
            var ctx = new Ctx { m = m, b = b, station = st, L = L, zBack = zBack, zRight = zRight, fobX = fobX, fobX2 = fobX2, platformZs = platformZs };
            double[] board = null; // x, y, z, w
            bool sig = false;
            if (st.building == "grand")
            {
                board = BuildSignature(ctx);
                sig = board != null;
            }
            if (!sig)
            {
                if (st.building == "grand")
                {
                    BuildGrandBuilding(m, 1);
                    board = new[] { 0, 7.2, zBack - 1 + 0.04, 16 };
                }
                else if (country)
                {
                    BuildHut(m, zBack);
                    board = new[] { 0, PT + 2.6, zBack - 1 + 0.07, 2.6 };
                }
                else
                {
                    BuildSmallBuilding(m, 1);
                    board = new[] { 0, PT + 5.6, zBack - 0.4, 7 };
                }
            }
            if (board != null) Sign(m, "board", board[3], board[3] / boardAspect, board[0], board[1], board[2], 0, false);
            if (st.signature == "vijayawada") BuildLongFob(ctx);

            // ---- Igatpuri: brake-power-test board for trains leaving towards the ghat (game wording)
            if (st.signature == "igatpuri" && st.ghatEnd != 0)
            {
                double x = st.ghatEnd * (L / 2 + 12);
                b.Box(x - 0.06, x + 0.06, 0, 3.4, -3.26, -3.14, 0x2d2d2d);
                Sign(m, "brake", 1.8, 0.9, x - st.ghatEnd * 0.08, 3.6, -3.2, st.ghatEnd > 0 ? -PI / 2 : PI / 2, false);
            }

            // ---- sheds, workshops and the stabling yard (S5)
            if (st.building == "grand") BuildYardAndSheds(ctx, rand);
            return m;
        }

        // ============================================================================ stationBuildings.js

        /// <summary>A row of windows on a wall facing +z at zFace. arch: 'p' pointed, 'r' round, 0 none.</summary>
        private static void Windows(StationMeshBuilder b, double x0, double x1, double step, double y0, double h, double w, double zFace, int col, char arch = '\0')
        {
            for (double x = x0; x <= x1 + 1e-6; x += step)
            {
                Bx(b, x - w / 2, x + w / 2, y0, y0 + h, zFace, zFace + 0.12, col);
                if (arch == 'p') b.Prism(x - w / 2, y0 + h, x + w / 2, y0 + h, x, y0 + h + w * 0.7, zFace, zFace + 0.12, col);
                else if (arch == 'r') b.Cyl(w / 2, 0.12, x, y0 + h, zFace + 0.06, col, 10, 'z');
            }
        }

        private static void Pitched(StationMeshBuilder b, double x0, double x1, double za, double zb, double y0, double h, int col)
            => b.SweepX(za, y0, zb, y0, (za + zb) / 2, y0 + h, x0, x1, col, "roof");

        private static void Merlons(StationMeshBuilder b, double from, double to, double at, double y, int col, bool alongZ = false, double step = 2.2)
        {
            for (double t = from; t <= to; t += step)
            {
                if (alongZ) Bx(b, at - 0.4, at + 0.4, y, y + 1.3, t - 0.6, t + 0.6, col);
                else Bx(b, t - 0.6, t + 0.6, y, y + 1.3, at - 0.4, at + 0.4, col);
            }
        }

        private static void Dome(StationMeshBuilder b, double x, double y, double z, double r, int col, double hScale = 1, int segs = 10)
            => b.Sphere(r, segs, 6, 0, PI / 2, x, y, z, col, hScale);

        private static void TowerClocks(Ctx c, double x, double y, double z, double hw, double d)
        {
            Sign(c.m, "clock", d, d, x, y, z + hw + 0.05, 0, false, true);
            Sign(c.m, "clock", d, d, x, y, z - hw - 0.05, PI, false, true);
            Sign(c.m, "clock", d, d, x + hw + 0.05, y, z, PI / 2, false, true);
            Sign(c.m, "clock", d, d, x - hw - 0.05, y, z, -PI / 2, false, true);
        }

        /// <summary>Web buildSignature: → board {x, y, z, w} or null when the station has no signature building.</summary>
        private static double[] BuildSignature(Ctx c)
        {
            switch (c.station.signature)
            {
                case "csmt": return Csmt(c);
                case "chennai": return Chennai(c);
                case "howrah": return Howrah(c);
                case "newdelhi": return NewDelhi(c);
                case "mumbaicentral": return MumbaiCentral(c);
                case "jhansi": return Jhansi(c);
                case "surat": return Surat(c);
                default: return null;
            }
        }

        /// <summary>Mumbai CSMT: Victorian Gothic stone block, central ribbed dome with a finial, corner turrets with spires.</summary>
        private static double[] Csmt(Ctx c)
        {
            var b = c.b;
            double zF = c.zBack - 2, zB = zF - 24;
            const int stone = 0xd6c299, dark = 0x5b5650, band = 0xb8653d, trim = 0xf1e8d2;
            Bx(b, -72, 72, 0, 2.2, zB, zF + 0.3, dark);
            Bx(b, -72, 72, 2.2, 17, zB, zF, stone, "facade", 3.4);
            foreach (double y in new[] { 6.4, 11.6 }) Bx(b, -72.3, 72.3, y, y + 0.45, zB - 0.3, zF + 0.3, band);
            Bx(b, -73, 73, 17, 17.8, zB - 0.5, zF + 0.5, trim);
            Windows(b, -66, -24, 6, 3.2, 2.4, 1.6, zF, 0x3a3530, 'p');
            Windows(b, 24, 66, 6, 3.2, 2.4, 1.6, zF, 0x3a3530, 'p');
            Windows(b, -66, 66, 6, 8.2, 2.4, 1.6, zF, 0x3a3530, 'p');
            Windows(b, -66, 66, 6, 13.2, 2.0, 1.4, zF, 0x3a3530, 'p');
            Bx(b, -16, 16, 0, 22, zF - 6, zF + 3, stone, "facade", 3.4);
            b.Prism(-16, 22, 16, 22, 0, 29, zF + 1, zF + 3, stone);
            Windows(b, 0, 0, 1, 2.5, 7, 6, zF + 3, 0x2e2a26, 'p');
            foreach (double x in new[] { -46.0, 46 }) b.Prism(x - 11, 17.8, x + 11, 17.8, x, 25, zF - 0.6, zF + 0.4, stone);
            Pitched(b, -72, 72, zB, zF, 17.8, 6, 0x8c4b3a);
            Bx(b, -9, 9, 22, 30, zF - 15, zF - 1, stone);
            Bx(b, -9.4, 9.4, 30, 30.8, zF - 15.4, zF - 0.6, trim);
            b.Cyl(7.6, 8, 0, 34.8, zF - 8, stone, 8);
            for (int i = 0; i < 8; i++)
            {
                double a = i / 8.0 * PI * 2 + PI / 8;
                Bx(b, Math.Cos(a) * 7.3 - 0.7, Math.Cos(a) * 7.3 + 0.7, 32, 37, zF - 8 + Math.Sin(a) * 7.3 - 0.7, zF - 8 + Math.Sin(a) * 7.3 + 0.7, 0x3a3530);
            }
            Dome(b, 0, 38.8, zF - 8, 8.2, 0xc9b58c, 1.35, 8);
            b.Cyl(1.6, 3.2, 0, 51.4, zF - 8, trim, 8);
            b.Cyl(0.45, 4.5, 0, 55.2, zF - 8, 0xa89878, 8, 'y', 0.7);
            b.Sphere(0.7, 8, 6, 0, PI, 0, 57.8, zF - 8, 0xa89878);
            foreach (double x in new[] { -72.0, -16, 16, 72 })
            {
                b.Cyl(2.3, 24, x, 12, zF, stone, 8);
                b.Cone(2.8, 9, 8, x, 28.5, zF, 0, 0x7d6f5c);
            }
            return new[] { 0, 19.6, zF + 3.06, 13 };
        }

        /// <summary>Chennai Central: brick-red Romanesque block with white trim and the 41.5 m four-faced clock tower.</summary>
        private static double[] Chennai(Ctx c)
        {
            var b = c.b;
            double zF = c.zBack - 2, zB = zF - 18;
            const int red = 0xa63c2b, white = 0xf6efe0;
            Bx(b, -66, 66, 0, 14, zB, zF, red, "facade", 3.4);
            foreach (double y in new[] { 0.0, 6.8, 13.4 }) Bx(b, -66.3, 66.3, y, y + 0.6, zB - 0.3, zF + 0.3, white);
            Windows(b, -62, 62, 5, 2, 3.2, 1.8, zF, 0x2b2f33, 'r');
            Windows(b, -62, 62, 5, 8.6, 3.0, 1.6, zF, 0x2b2f33, 'r');
            for (double x = -64.5; x <= 64.5; x += 5) Bx(b, x - 0.35, x + 0.35, 0, 14, zF, zF + 0.25, white);
            foreach (double x in new[] { -66.0, -32, 32, 66 })
            {
                Bx(b, x - 3.2, x + 3.2, 0, 19, zF - 3.2, zF + 3.2, red, "facade", 3.4);
                Bx(b, x - 3.5, x + 3.5, 19, 19.6, zF - 3.5, zF + 3.5, white);
                Dome(b, x, 19.6, zF, 2.9, white, 1.1);
                b.Cyl(0.15, 2, x, 23.6, zF, white, 6);
            }
            double tz = zF - 1;
            Bx(b, -5.5, 5.5, 0, 31, tz - 5.5, tz + 5.5, red, "facade", 3.4);
            foreach (double y in new[] { 14.0, 24, 30.4 }) Bx(b, -5.8, 5.8, y, y + 0.6, tz - 5.8, tz + 5.8, white);
            foreach (var q in new[] { new[] { -1, -1 }, new[] { 1, -1 }, new[] { -1, 1 }, new[] { 1, 1 } })
                Bx(b, q[0] * 5.5 - 0.5, q[0] * 5.5 + 0.5, 0, 31, tz + q[1] * 5.5 - 0.5, tz + q[1] * 5.5 + 0.5, white);
            Bx(b, -6.2, 6.2, 31, 36.5, tz - 6.2, tz + 6.2, white);
            TowerClocks(c, 0, 33.7, tz, 6.2, 4.2);
            b.Cone(8.4, 5.2, 4, 0, 39.1, tz, PI / 4, red);
            b.Cyl(0.25, 2.4, 0, 42.6, tz, white, 6);
            c.m.clockTower = true;
            return new[] { 0, 11.2, tz + 5.62, 9.5 };
        }

        /// <summary>Howrah: long red-brick front with eight towers (six with wide eaves, two flat-topped) and the twin-faced big clock.</summary>
        private static double[] Howrah(Ctx c)
        {
            var b = c.b;
            double zF = c.zBack - 2, zB = zF - 20;
            const int brick = 0x9b3d2b, cream = 0xefe2c4;
            Bx(b, -88, 88, 0, 15, zB, zF, brick, "facade", 3.4);
            foreach (double y in new[] { 5.2, 10.6 }) Bx(b, -88.3, 88.3, y, y + 0.5, zB - 0.3, zF + 0.3, cream);
            Bx(b, -89, 89, 15, 15.8, zB - 0.6, zF + 0.6, cream);
            Windows(b, -84, 84, 4, 1.4, 3, 1.5, zF, 0x2a2c2e, 'r');
            Windows(b, -84, 84, 4, 6.6, 3, 1.5, zF, 0x2a2c2e, 'r');
            Windows(b, -84, 84, 4, 11.6, 2.4, 1.3, zF, 0x2a2c2e);
            Pitched(b, -88, 88, zB, zF, 15.8, 4, 0x6e7270);
            double[] towers = { -84, -60, -36, -12, 12, 36, 60, 84 };
            for (int i = 0; i < towers.Length; i++)
            {
                double x = towers[i];
                bool flat = i == 3 || i == 4;
                double h = flat ? 25 : 27;
                Bx(b, x - 4, x + 4, 0, h, zF - 4.5, zF + 1.2, brick, "facade", 3.4);
                Bx(b, x - 4.2, x + 4.2, h - 4, h - 3.4, zF - 4.7, zF + 1.4, cream);
                if (flat) Bx(b, x - 4.4, x + 4.4, h, h + 1.2, zF - 4.9, zF + 1.6, cream);
                else
                {
                    Bx(b, x - 6.2, x + 6.2, h, h + 0.4, zF - 6.7, zF + 3.4, 0x5d615f);
                    b.Cone(6.2, 3.2, 4, x, h + 2, zF - 1.65, PI / 4, 0x5d615f, "roof");
                }
            }
            Bx(b, -0.3, 0.3, 0, 9.5, zF + 2.3, zF + 2.9, 0x2a2a2a);
            Bx(b, -0.25, 0.25, 9.5, 10, zF + 0.5, zF + 2.9, 0x2a2a2a);
            b.Cyl(1.45, 0.5, 0, 8.2, zF + 2.6, 0x1d1d1d, 24, 'x');
            Sign(c.m, "clock", 2.5, 2.5, 0.27, 8.2, zF + 2.6, PI / 2, false, true);
            Sign(c.m, "clock", 2.5, 2.5, -0.27, 8.2, zF + 2.6, -PI / 2, false, true);
            return new[] { 24, 12.9, zF + 0.06, 10 };
        }

        /// <summary>New Delhi: two modern frontages — Paharganj (behind PF1) and Ajmeri Gate (beyond the last platform).</summary>
        private static double[] NewDelhi(Ctx c)
        {
            var b = c.b;
            const int alu = 0xb8bdc2, glass = 0x4f6f86, sand = 0xb9785a;
            double zF = c.zBack - 2;
            Bx(b, -62, 62, 0, 14, zF - 18, zF, alu, "facade", 3.4);
            foreach (double y in new[] { 3.4, 7.8, 12.2 }) Bx(b, -62, 62, y - 1.6, y, zF, zF + 0.15, glass);
            for (double x = -60; x <= 60; x += 4) Bx(b, x - 0.12, x + 0.12, 0, 14, zF + 0.15, zF + 0.4, 0xd9dde0);
            Bx(b, -18, 18, 5.6, 6.2, zF, zF + 7, alu);
            foreach (double x in new[] { -17.0, -6, 6, 17 }) Bx(b, x - 0.3, x + 0.3, 0, 5.6, zF + 6.2, zF + 6.8, alu);
            double zA = c.zRight + 4;
            Bx(b, -52, 52, 0, 15, zA, zA + 20, 0xe7e3dc, "facade", 3.4);
            Bx(b, -52.3, 52.3, 9.4, 11, zA - 0.3, zA + 20.3, sand);
            foreach (double y in new[] { 3.6, 8.2, 14 }) Bx(b, -50, 50, y - 2, y, zA - 0.15, zA, glass);
            const double fx = -40;
            Bx(b, fx - 3, fx + 3, 9, 9.45, zF, zA, 0xc4bdb0);
            Bx(b, fx - 3.1, fx + 3.1, 12.2, 12.4, zF, zA, 0x8d9894, "roof");
            foreach (double z in c.platformZs) Bx(b, fx - 0.25, fx + 0.25, 0, 9, z - 0.25, z + 0.25, 0x9aa0a6);
            foreach (double z in new[] { zF, zA }) Bx(b, fx - 3, fx + 3, 9.45, 10.6, z - 0.1, z + 0.1, 0xd8d0c0);
            return new[] { 0, 10.6, zF + 0.45, 12 };
        }

        /// <summary>Mumbai Central: 1930s front with tall glazed windows and a stepped tower; a small heritage loco in the garden.</summary>
        private static double[] MumbaiCentral(Ctx c)
        {
            var b = c.b;
            double zF = c.zBack - 2, zB = zF - 16;
            const int cream = 0xe8dcc0;
            Bx(b, -56, 56, 0, 12, zB, zF, cream, "facade", 3.4);
            Bx(b, -56.3, 56.3, 12, 12.7, zB - 0.3, zF + 0.3, 0xd2c4a4);
            int[] glassCols = { 0x4a6585, 0x9a8448, 0x8a5248, 0x4d7364 };
            int k = 0;
            for (double x = -52; x <= 52; x += 4.5)
            {
                if (Math.Abs(x) < 12) continue;
                Bx(b, x - 0.75, x + 0.75, 2.2, 10.4, zF, zF + 0.12, 0x2d3a48);
                for (double y = 2.6; y < 10; y += 1.25) Bx(b, x - 0.75, x + 0.75, y, y + 0.08, zF + 0.12, zF + 0.16, 0xd6c8a6);
                Bx(b, x - 0.65, x + 0.65, 9.2, 10.2, zF + 0.12, zF + 0.15, glassCols[k++ % 4]);
            }
            Bx(b, -11, 11, 0, 17, zF - 10, zF + 1.5, cream, "facade", 3.4);
            Bx(b, -7, 7, 17, 22, zF - 8, zF + 0.5, cream);
            Bx(b, -4, 4, 22, 25.5, zF - 6, zF - 0.5, cream);
            for (double x = -9; x <= 9; x += 2.25) Bx(b, x - 0.2, x + 0.2, 3, 16, zF + 1.5, zF + 1.9, 0xd6c8a6);
            Bx(b, -7.5, 7.5, 2, 13, zF + 1.5, zF + 1.55, 0x34506e);
            const double gx = 66;
            double gz = zF - 6;
            Bx(b, gx - 10, gx + 10, 0, 0.25, gz - 8, gz + 6, 0x5d8a3e);
            Bx(b, gx - 4.5, gx + 4.5, 0.25, 1.1, gz - 1.6, gz + 1.6, 0x9a958c);
            const double y0 = 1.1;
            b.Cyl(0.75, 4.2, gx - 0.6, y0 + 1.75, gz, 0xa3261d, 14, 'x');
            b.Cyl(0.8, 0.6, gx - 2.9, y0 + 1.75, gz, 0x1b1b1b, 14, 'x');
            b.Cyl(0.22, 1.2, gx - 2.6, y0 + 3.0, gz, 0x1b1b1b, 8, 'y', 0.28);
            b.Cyl(0.3, 0.5, gx - 0.4, y0 + 2.7, gz, 0xc9a23a, 8);
            Bx(b, gx + 1.6, gx + 3.6, y0 + 0.9, y0 + 3.6, gz - 1.0, gz + 1.0, 0xa3261d);
            Bx(b, gx + 1.5, gx + 3.7, y0 + 3.6, y0 + 3.8, gz - 1.1, gz + 1.1, 0x1b1b1b);
            Bx(b, gx - 3.4, gx + 3.8, y0 + 0.6, y0 + 0.95, gz - 0.9, gz + 0.9, 0x1b1b1b);
            foreach (double x in new[] { -1.8, -0.2, 1.4 })
                foreach (int s in new[] { -1, 1 })
                    b.Cyl(0.55, 0.12, gx + x, y0 + 0.55, gz + s * 0.78, 0x7a1c16, 12, 'z');
            return new[] { 0, 14.4, zF + 1.6, 9 };
        }

        /// <summary>Jhansi: fort-like front in maroon and off-white: battlements, round corner bastions, a gateway between two towers.</summary>
        private static double[] Jhansi(Ctx c)
        {
            var b = c.b;
            double zF = c.zBack - 2, zB = zF - 16;
            const int maroon = 0x7b2633, off = 0xefe6d2;
            Bx(b, -60, 60, 0, 12, zB, zF, maroon, "facade", 3.4);
            Bx(b, -60.3, 60.3, 0, 1.2, zB - 0.3, zF + 0.3, off);
            Bx(b, -60.3, 60.3, 11.2, 12, zB - 0.3, zF + 0.3, off);
            Merlons(b, -58, 58, zF - 0.4, 12, maroon);
            Windows(b, -55, 55, 5, 2.6, 3.2, 1.6, zF, 0x2b2424, 'p');
            foreach (double x in new[] { -60.0, 60 })
            {
                b.Cyl(4.2, 16, x, 8, zF - 3, maroon, 12, 'y', 4.8);
                b.Cyl(4.5, 0.8, x, 16.4, zF - 3, off, 12);
                for (int i = 0; i < 10; i++)
                {
                    double a = i / 10.0 * PI * 2;
                    Bx(b, x + Math.Cos(a) * 4.2 - 0.5, x + Math.Cos(a) * 4.2 + 0.5, 16.8, 18.1, zF - 3 + Math.Sin(a) * 4.2 - 0.5, zF - 3 + Math.Sin(a) * 4.2 + 0.5, maroon);
                }
            }
            foreach (double x in new[] { -9.0, 9 })
            {
                Bx(b, x - 3.2, x + 3.2, 0, 19, zF - 3, zF + 2, maroon, "facade", 3.4);
                Bx(b, x - 3.5, x + 3.5, 19, 19.6, zF - 3.3, zF + 2.3, off);
                Merlons(b, x - 2.6, x + 2.6, zF + 1.8, 19.6, maroon, false, 1.7);
                foreach (double sx in new[] { -2.0, 2 })
                    foreach (double sz in new[] { -2, 1.3 })
                        b.Cyl(0.18, 2.2, x + sx, 20.7, zF + sz - 0.4, off, 6);
                Bx(b, x - 2.6, x + 2.6, 21.8, 22.2, zF - 2.8, zF + 1.8, off);
                Dome(b, x, 22.2, zF - 0.5, 2.3, off, 1.15);
            }
            Bx(b, -5.8, 5.8, 0, 15, zF - 2, zF + 1.4, maroon);
            Windows(b, 0, 0, 1, 0.2, 7.5, 6.4, zF + 1.4, 0x231c1c, 'p');
            Bx(b, -6, 6, 15, 15.6, zF - 2.2, zF + 1.6, off);
            Merlons(b, -5, 5, zF + 1.1, 15.6, maroon, false, 2);
            return new[] { 30, 9.4, zF + 0.06, 9.5 };
        }

        /// <summary>Surat: the station level is on the first floor: a glazed concourse on columns, a grand stair down to the street side.</summary>
        private static double[] Surat(Ctx c)
        {
            var b = c.b;
            double zF = c.zBack - 2, zB = zF - 20;
            const int white = 0xebe8e2, glass = 0x5a7d93;
            for (double x = -48; x <= 48; x += 8)
                foreach (double z in new[] { zF - 1, zB + 1 })
                    Bx(b, x - 0.5, x + 0.5, 0, 6, z - 0.5, z + 0.5, 0xc9c4bb);
            Bx(b, -44, 44, 0, 5.6, zB + 4, zF - 4, 0x3c4146);
            Bx(b, -50, 50, 6, 7, zB, zF, white);
            Bx(b, -50, 50, 7, 13.5, zB, zF, white, "facade", 3.4);
            Bx(b, -48, 48, 7.6, 12.6, zF, zF + 0.12, glass);
            Bx(b, -48, 48, 7.6, 12.6, zB - 0.12, zB, glass);
            Bx(b, -51, 51, 13.5, 14.3, zB - 1, zF + 1, 0x9da3a8, "roof");
            const double run = 12;
            double ang = Math.Atan2(6.5, run);
            b.RotBox(Math.Sqrt(run * run + 6.5 * 6.5), 0.5, 10, 0, 3.25, zB - run / 2 - 0.5, -ang, PI / 2, 0, 0xbdb6aa);
            Bx(b, -6, 6, 6, 6.5, zF, c.zBack + 0.2, 0xc4bdb0);
            return new[] { 0, 15.4, zF + 1.06, 10 };
        }

        // ---------------------------------------------------------------- loco sheds, stabling, workshops

        private static readonly int[][] ElectricLiveries = { new[] { 0xb3261e, 0xefe6d2 }, new[] { 0x1f4f8f, 0xe6e1d4 }, new[] { 0x6b1d22, 0xd8c9a8 } };
        private static readonly int[][] DieselLiveries = { new[] { 0x1f4f8f, 0xf2c230 }, new[] { 0x2a5d9a, 0xe8e4da }, new[] { 0x8a2b1f, 0xe3c27a } };

        private static void ElectricLoco(StationMeshBuilder b, double x, double z, double y0, int[] liv)
        {
            Bx(b, x - 10.25, x + 10.25, y0 + 0.9, y0 + 1.5, z - 1.4, z + 1.4, 0x222222);
            foreach (double sx in new[] { -6.5, 6.5 }) Bx(b, x + sx - 1.6, x + sx + 1.6, y0 + 0.1, y0 + 1.0, z - 1.3, z + 1.3, 0x1c1c1c);
            Bx(b, x - 10.2, x + 10.2, y0 + 1.5, y0 + 4.2, z - 1.52, z + 1.52, liv[0]);
            Bx(b, x - 10.22, x + 10.22, y0 + 2.2, y0 + 2.6, z - 1.55, z + 1.55, liv[1]);
            foreach (int s in new[] { -1, 1 }) Bx(b, x + s * 10.21 - 0.05, x + s * 10.21 + 0.05, y0 + 3.0, y0 + 3.8, z - 1.2, z + 1.2, 0x1e2a33);
            Bx(b, x - 8, x + 8, y0 + 4.2, y0 + 4.5, z - 1.0, z + 1.0, 0x7d858c);
            foreach (int s in new[] { -1, 1 })
            {
                Bx(b, x + s * 6 - 0.8, x + s * 6 + 0.8, y0 + 4.5, y0 + 4.62, z - 0.8, z + 0.8, 0x444444);
                Bx(b, x + s * 6 - 1.0, x + s * 6 + 1.0, y0 + 4.9, y0 + 4.97, z - 0.9, z + 0.9, 0x555555);
            }
        }

        private static void DieselLoco(StationMeshBuilder b, double x, double z, double y0, int[] liv)
        {
            Bx(b, x - 9.75, x + 9.75, y0 + 0.9, y0 + 1.5, z - 1.45, z + 1.45, 0x222222);
            foreach (double sx in new[] { -6.2, 6.2 }) Bx(b, x + sx - 1.9, x + sx + 1.9, y0 + 0.1, y0 + 1.0, z - 1.3, z + 1.3, 0x1c1c1c);
            Bx(b, x - 9.5, x + 5.2, y0 + 1.5, y0 + 3.9, z - 1.25, z + 1.25, liv[0]);
            Bx(b, x - 9.52, x + 5.22, y0 + 2.3, y0 + 2.7, z - 1.28, z + 1.28, liv[1]);
            Bx(b, x + 5.2, x + 8.4, y0 + 1.5, y0 + 4.4, z - 1.5, z + 1.5, liv[0]);
            Bx(b, x + 8.4, x + 9.6, y0 + 1.5, y0 + 2.9, z - 1.2, z + 1.2, liv[0]);
            Bx(b, x + 8.38, x + 8.44, y0 + 3.3, y0 + 4.1, z - 1.2, z + 1.2, 0x1e2a33);
            Bx(b, x - 6, x - 4.6, y0 + 3.9, y0 + 4.3, z - 0.5, z + 0.5, 0x333333);
        }

        private static void StabledCoach(StationMeshBuilder b, double x, double z, double y0, int col)
        {
            Bx(b, x - 11.2, x + 11.2, y0 + 1.05, y0 + 3.9, z - 1.45, z + 1.45, col);
            Bx(b, x - 11.2, x + 11.2, y0 + 3.9, y0 + 4.15, z - 1.3, z + 1.3, 0x6f7579);
            Bx(b, x - 10.5, x + 10.5, y0 + 2.5, y0 + 3.2, z - 1.47, z + 1.47, 0x283038);
            foreach (double sx in new[] { -7.6, 7.6 }) Bx(b, x + sx - 1.3, x + sx + 1.3, y0 + 0.1, y0 + 1.05, z - 1.2, z + 1.2, 0x1c1c1c);
        }

        private static void Siding(StationMeshBuilder b, double x0, double x1, double z)
        {
            Bx(b, x0, x1, -0.6, 0.24, z - 1.6, z + 1.6, 0x8a8278, "platform", 3);
            foreach (double s in new[] { -0.8, 0.8 }) Bx(b, x0, x1, 0.24, 0.42, z + s - 0.04, z + s + 0.04, 0x5e5650);
        }

        private static void Plinth(StationMeshBuilder b, double x0, double x1, double z0, double z1) => Bx(b, x0, x1, -4, -0.55, z0, z1, 0x8a8278);

        /// <summary>Web buildYardAndSheds: sheds / workshops and (more than 6 real platforms) a stabling yard, right of the line.</summary>
        private static void BuildYardAndSheds(Ctx c, Func<double> rand)
        {
            var b = c.b; var station = c.station;
            double L = c.L;
            double z = c.zRight + 7;
            double xLo = -L / 2 + 30;
            double xHi = L / 2 - 30;
            if (station.realPlatforms > 6)
            {
                Plinth(b, xLo, xHi, z - 2, z + 12.6);
                for (int k = 0; k < 3; k++)
                {
                    double tz = z + k * 5.3;
                    Siding(b, xLo, xHi, tz);
                    int n = 6 + (int)Math.Floor(rand() * 6);
                    double start = xLo + 10 + rand() * Math.Max(1, xHi - xLo - n * 23 - 20);
                    int col = rand() < 0.5 ? 0x24448f : 0xa33a2c;
                    for (int i = 0; i < n; i++) StabledCoach(b, start + i * 23 + 11.2, tz, 0.42, col);
                }
                z += 3 * 5.3 + 6;
            }
            var kinds = new List<string>();
            if (station.sheds != null) foreach (var s in station.sheds) if (!kinds.Contains(s)) kinds.Add(s);
            if (kinds.Count == 0) return;
            bool big = station.shedSize == "big";
            double depth = big ? 34 : 24;
            int roads = big ? 5 : 3;
            double z0 = z + 4;
            double z1 = z0 + depth;
            double span = (xHi - xLo) / kinds.Count;
            Plinth(b, xLo, xHi, z0 - 6, z1 + 2);
            for (int i = 0; i < kinds.Count; i++)
            {
                string kind = kinds[i];
                double sx0 = xLo + i * span + 6;
                double sx1 = xLo + (i + 1) * span - 6;
                double len = Math.Min(big ? 170 : 120, (sx1 - sx0) * 0.6);
                double hx0 = (sx0 + sx1) / 2 - len / 2;
                double hx1 = hx0 + len;
                int wall = kind == "workshop" ? 0xb7a58c : kind == "diesel" || kind == "demu" ? 0xc9c1b2 : 0xbfb6a3;
                Bx(b, hx0, hx1, 0, 9, z1 - 0.5, z1, wall, "facade", 4);
                Bx(b, hx0, hx1, 0, 9, z0, z0 + 0.5, wall, "facade", 4);
                Bx(b, hx0, hx1, 6.4, 7.6, z0 - 0.02, z0 + 0.52, 0x3c4a52);
                for (double x = hx0; x <= hx1; x += 12)
                    foreach (double zz in new[] { z0, z1 - 0.5 })
                        Bx(b, x - 0.3, x + 0.3, 0, 9, zz, zz + 0.5, 0x8d8a84);
                if (kind == "workshop")
                {
                    for (double x = hx0; x < hx1 - 1; x += 8) b.Prism(x, 9, x + 8, 9, x + 8, 12.2, z0, z1, 0x7d878c, "roof");
                }
                else Pitched(b, hx0, hx1, z0 - 0.6, z1 + 0.6, 9, 3.6, 0x7f8a8c);
                var liveries = kind == "electric" ? ElectricLiveries : DieselLiveries;
                for (int r = 0; r < roads; r++)
                {
                    double tz = z0 + depth / (roads + 1) * (r + 1);
                    Siding(b, sx0, sx1, tz);
                    for (int e = 0; e < 2; e++)
                    {
                        double a = e == 0 ? sx0 + 2 : hx1 + 2;
                        double cc = e == 0 ? hx0 - 2 : sx1 - 2;
                        double room = cc - a;
                        double per = kind == "workshop" ? 23 : 21.5;
                        int n = (int)Math.Max(0, Math.Min(3, Math.Floor(room / per)));
                        int mm = (int)Math.Floor(rand() * (n + 1));
                        for (int k = 0; k < mm; k++)
                        {
                            double x = a + per / 2 + k * per;
                            var liv = liveries[(int)Math.Floor(rand() * liveries.Length)];
                            if (kind == "workshop") StabledCoach(b, x, tz, 0.42, rand() < 0.5 ? 0x24448f : 0x7d1f1f);
                            else if (kind == "electric" || (kind == "mixed" && rand() < 0.5)) ElectricLoco(b, x, tz, 0.42, liv);
                            else DieselLoco(b, x, tz, 0.42, liv);
                        }
                    }
                }
            }
        }

        /// <summary>Vijayawada: the long, 6 m wide FOB running on over the stabling yard and sheds.</summary>
        private static void BuildLongFob(Ctx c)
        {
            var b = c.b;
            double fx = c.fobX2;
            double zBack = c.zBack, zRight = c.zRight;
            double z1 = zRight + (c.station.realPlatforms > 6 ? 30 : 8);
            Bx(b, fx - 3, fx + 3, 9, 9.45, zBack - 1, z1, 0xc9c2b4);
            Bx(b, fx - 3, fx + 3, 9.45, 10.5, zBack - 1, zBack - 0.9, 0xd8d0c0);
            foreach (int s in new[] { -1, 1 }) Bx(b, fx + s * 3 - 0.1, fx + s * 3 + 0.1, 9.45, 10.5, zBack - 1, z1, 0xd8d0c0);
            Bx(b, fx - 3.3, fx + 3.3, 12.1, 12.3, zBack - 1, z1, 0x8d9894, "roof");
            var piers = new List<double>(c.platformZs) { zRight + 4.5, z1 - 3 };
            foreach (double z in piers) Bx(b, fx - 0.3, fx + 0.3, -3, 9, z - 0.3, z + 0.3, 0x9aa0a6);
            for (int i = 1; i < c.platformZs.Length; i++)
            {
                double z = c.platformZs[i];
                double r = (9 - PT) * 1.6;
                b.RotBox(Math.Sqrt(r * r + (9 - PT) * (9 - PT)), 0.3, 2.2, fx + 3 + r / 2, (PT + 9) / 2, z + 1.6, 0, 0, -Math.Atan2(9 - PT, r), 0xbfb7a8);
            }
            const double run = 14;
            b.RotBox(Math.Sqrt(run * run + 81), 0.35, 2.6, fx - 3 - run / 2, 4.5, z1 - 1.5, 0, 0, Math.Atan2(9, run), 0xbfb7a8);
        }

        /// <summary>Country halt: a small office with a corrugated tin roof behind PF1.</summary>
        private static void BuildHut(StationModel m, double zBack)
        {
            var b = m.b;
            double zF = zBack - 1;
            Bx(b, -4, 4, 0, PT + 3.0, zF - 5, zF, 0xe9e4d6, "facade", 3.4);
            Bx(b, -4.05, 4.05, 0, 1.0, zF - 5.05, zF + 0.05, m.input.cBuilding);
            Bx(b, -0.6, 0.6, PT, PT + 2.2, zF, zF + 0.06, 0x5a3b22);
            Bx(b, 1.6, 2.8, PT + 1.0, PT + 2.0, zF, zF + 0.06, 0x26313a);
            b.RotBox(9.2, 0.08, 6.8, 0, PT + 3.35, zF - 2.4, -0.12, 0, 0, 0x8d9499, "roof");
            Light(m.lights.posts, 0, PT + 2.6, zF + 0.4, true);
        }

        /// <summary>Hand pump (NSG-6 halts): a cast-iron pump on a small concrete apron.</summary>
        private static void HandPump(StationMeshBuilder b, double x, double z)
        {
            Bx(b, x - 0.8, x + 0.8, PT, PT + 0.12, z - 0.6, z + 0.6, 0xb9b2a6);
            b.Cyl(0.1, 1.1, x, PT + 0.67, z, 0x2f4a3c, 8);
            b.Cyl(0.035, 0.35, x, PT + 0.85, z + 0.17, 0x2f4a3c, 6, 'z');
            b.RotBox(0.9, 0.05, 0.05, x - 0.35, PT + 1.25, z, 0, 0, 0.35, 0x2f4a3c);
        }

        /// <summary>Escalator beside a FOB stair: truss, glass balustrades, black handrails. Rises towards +x to deckX.</summary>
        private static void Escalator(StationMeshBuilder b, double deckX, double z, double deckY)
        {
            double rise = deckY - PT;
            double run = rise * 1.73;
            double len = Math.Sqrt(run * run + rise * rise);
            double ang = Math.Atan2(rise, run);
            double cx = deckX - run / 2;
            double cy = PT + rise / 2;
            b.RotBox(len + 2, 0.7, 1.4, cx, cy - 0.2, z, 0, 0, ang, 0x6d747a);
            foreach (double s in new[] { -0.62, 0.62 })
            {
                b.RotBox(len + 2, 0.9, 0.04, cx, cy + 0.55, z + s, 0, 0, ang, 0xa9c6d4);
                b.RotBox(len + 2, 0.08, 0.1, cx, cy + 1.02, z + s, 0, 0, ang, 0x141414);
            }
        }

        // ============================================================================ STOP board + stop zone (Station.jsx)

        /// <summary>
        /// Station.jsx, per halt the train makes here: a post with the STOP plate (1.1 m square, facing the arriving
        /// train) at the marker, 0.9 m in from platform 1's edge, and the green stop zone strip on the platform.
        /// Adds the post to `body`; returns the plate and the strip for the caller's own materials.
        /// markerX = stop.marker - station.centerS.
        /// </summary>
        public static void AddStopBoardPost(StationModel m, double markerX)
        {
            double pf1Edge = ZOf(m.input.platforms[0].la);
            m.b.Box(markerX - 0.05, markerX + 0.05, PT, PT + 2.6, pf1Edge - 0.9 - 0.05, pf1Edge - 0.9 + 0.05, 0x333333);
        }
    }
}
