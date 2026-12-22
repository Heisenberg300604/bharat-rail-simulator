// CrowdPlan — who stands, sits and walks where: C# port of web/src/game/components/People/Crowds.jsx
// (stationPeopleV2, tracksidePeople) and world/models/people.js (styleFor), checked against the web by
// CrowdGoldenTests (web/scripts/golden/crowd.mjs). Pure code: station people are in the web's station-local frame
// (x along the track, y up, z right), trackside people in web world coordinates. World/CrowdRenderer.cs draws them.

using System;
using System.Collections.Generic;
using BharatRailSim.Core;

namespace BharatRailSim.World
{
    /// <summary>One person of a crowd (web people[] entry with its person and styleFor merged in).</summary>
    public struct CrowdPerson
    {
        public double x, y, z, yaw, phase, speed, range, scale, light;
        public int anim;                 // Crowd.Stand … (people.js ANIM2 / SEATED)
        public int top, bottom, skin;    // 0xRRGGBB
        public bool sari, headLoad, bag;
        public int hair, beard, garment; // web styleFor
    }

    public static class CrowdPlan
    {
        // people.js ANIM, ANIM2, SEATED, WALK_IN_PLACE
        public const int Stand = 0, Walk = 1, Sit = 2, Wave = 3, Phone = 4, Hips = 5, Chat = 6, Watch = 7;
        public const int SeatPhone = 8, SeatDoze = 11, SeatFold = 12, WalkInPlace = 13;
        private static readonly int[] Idle = { Stand, Stand, Stand, Stand, Phone, Hips, Watch, Stand };
        private static readonly int[] SquatPose = { Sit, SeatPhone, SeatDoze, SeatFold, Sit };

        private const double PI = Math.PI;
        private static double ZOf(double lat) => -lat;
        private static double FaceZ(int dir) => dir > 0 ? -PI / 2 : PI / 2; // yaw that turns local +X towards ±Z
        private static double JsRound(double v) => Math.Floor(v + 0.5);

        // ------------------------------------------------------------------ styleFor

        private static double Hash(double a, double b)
        {
            double x = Math.Sin(a * 127.1 + b * 311.7) * 43758.5453;
            return x - Math.Floor(x);
        }

        private static bool SouthEast(string script) =>
            script == "taml" || script == "telu" || script == "knda" || script == "mlym" || script == "beng" || script == "orya" || script == "asm";

        /// <summary>A scenery person (randomPerson already applied) as a crowd person, with web styleFor hair and clothes.</summary>
        public static CrowdPerson From(SceneryPerson p, string script, double light)
        {
            double h1 = Hash(p.phase, 1), h2 = Hash(p.phase, 2), h3 = Hash(p.phase, 3);
            bool se = SouthEast(script);
            string kind = p.kind ?? (p.sari != 0 ? "woman" : p.headLoad != 0 ? "porter" : p.scale < 0.75 ? "child" : "man");
            var c = new CrowdPerson
            {
                x = p.x, y = p.y, z = p.z, yaw = p.yaw, phase = p.phase, speed = p.speed, range = p.range, scale = p.scale, light = light,
                anim = p.anim, top = StationPlan.Hex(p.top), bottom = StationPlan.Hex(p.bottom), skin = StationPlan.Hex(p.skin),
                sari = p.sari != 0, headLoad = p.headLoad != 0, bag = p.bag != 0,
            };
            if (kind == "woman") { c.hair = h1 < 0.55 ? 1 : 2; c.garment = c.sari ? 0 : h2 < 0.7 ? 2 : 1; }
            else if (kind == "child") c.hair = h1 < 0.5 ? 0 : 2;
            else if (kind == "porter") c.beard = h2 < 0.5 ? 1 : 0;
            else
            {
                c.beard = h2 < 0.35 ? 1 : h2 < 0.5 ? 2 : 0;
                c.garment = h3 < (se ? 0.3 : 0.06) ? 3 : h3 < (se ? 0.42 : 0.24) ? 1 : 0;
            }
            return c;
        }

        private static SceneryPerson Random(Func<double> rand, string kind)
        {
            var p = new SceneryPerson();
            SceneryWorld.RandomPerson(rand, kind, p);
            return p;
        }

        /// <summary>A passenger getting off or on (web Train.jsx boardWalkers): phase first, then the person.</summary>
        public static CrowdPerson Boarder(Func<double> rand, bool alight, string script)
        {
            double phase = rand();
            var p = Random(rand, alight && rand() < 0.15 ? "porter" : null);
            p.phase = phase;
            return From(p, script, 1);
        }

        // ------------------------------------------------------------------ free space on a platform

        private struct Block { public double a, b, c, d; }
        private struct Placed { public double x, z, r; }
        private struct Span { public double a, b; }

        private sealed class Lane { public double z; public List<Span> free; }

        private static bool Free(List<Block> blocks, List<Placed> placed, double zLo, double zHi, double x, double z, double r = 0.3)
        {
            if (z - r < zLo || z + r > zHi) return false;
            foreach (var k in blocks) if (x + r > k.a && x - r < k.b && z + r > k.c && z - r < k.d) return false;
            foreach (var p in placed) if ((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) < (r + p.r) * (r + p.r)) return false;
            return true;
        }

        /// <summary>Stable sort (Array.prototype.sort is stable, List.Sort is not).</summary>
        private static void StableSort(List<Span> list, Func<Span, Span, double> cmp)
        {
            for (int i = 1; i < list.Count; i++)
            {
                var v = list[i];
                int j = i - 1;
                while (j >= 0 && cmp(list[j], v) > 0) { list[j + 1] = list[j]; j--; }
                list[j + 1] = v;
            }
        }

        private static List<Span> LaneIntervals(List<Block> blocks, double z, double hw, double x0, double x1)
        {
            var cuts = new List<Span>();
            foreach (var k in blocks) if (z + hw > k.c && z - hw < k.d) cuts.Add(new Span { a = k.a, b = k.b });
            StableSort(cuts, (p, q) => p.a - q.a);
            var list = new List<Span>();
            double x = x0;
            foreach (var c in cuts)
            {
                if (c.a > x) list.Add(new Span { a = x, b = Math.Min(c.a, x1) });
                x = Math.Max(x, c.b);
                if (x >= x1) break;
            }
            if (x < x1) list.Add(new Span { a = x, b = x1 });
            list.RemoveAll(s => !(s.b - s.a > 6));
            return list;
        }

        // ------------------------------------------------------------------ station people

        /// <summary>Web stationPeopleV2 for a realistic station. density = web crowdDensity, seed = 100 + station index.</summary>
        public static List<CrowdPerson> Station(StationInput st, StationFloor floor, double density, uint seed, bool doubleLine)
        {
            var rand = StationPlan.SeededRandom(seed);
            double busy = double.IsNaN(st.crowd) ? (st.size == "major" ? 0.95 : 0.75) : st.crowd;
            var people = new List<CrowdPerson>();
            double y = StationPlan.PlatformTop;
            string script = st.regionalScript;
            var trackZ = new List<double> { 0 };
            if (doubleLine) trackZ.Add(ZOf(TrackLayout.DownLineOffsetD));
            foreach (double o in st.tracks) trackZ.Add(ZOf(o));
            bool Edge(double e) { foreach (double tz in trackZ) if (Math.Abs(tz - e) < 2.5) return true; return false; }
            var am = StationAmenities.For(st.category);

            for (int pi = 0; pi < st.platforms.Length; pi++)
            {
                var pf = st.platforms[pi];
                StationPlan.PlatformSpan(st, pi, out double px0, out double px1);
                double z0 = Math.Min(ZOf(pf.la), ZOf(pf.lb)), z1 = Math.Max(ZOf(pf.la), ZOf(pf.lb));
                double zm = (z0 + z1) / 2, W = z1 - z0;
                double C = Math.Max(20, Math.Min(Math.Min(st.canopy, px1 - px0 - 60), am.canopyMax));
                double LightAt(double lx) => Math.Abs(lx) < C / 2 + 1 ? 1 : 0.55; // tube lights under the canopy, lamp posts beyond
                bool e0 = Edge(z0), e1 = Edge(z1);
                double zLo = z0 + (e0 ? 1.05 : 0.4), zHi = z1 - (e1 ? 1.05 : 0.4);
                var blocks = new List<Block>();
                foreach (var f in floor.blocks)
                {
                    var k = new Block { a = (double)f.x - 0.3, b = (double)f.y + 0.3, c = (double)f.z - 0.3, d = (double)f.w + 0.3 };
                    if (k.d > z0 - 0.5 && k.c < z1 + 0.5 && k.b > px0 && k.a < px1) blocks.Add(k);
                }
                var placed = new List<Placed>();
                double xMin = px0 + 10, xMax = px1 - 10;

                void Add(SceneryPerson p, double x, double py, double z, double yaw, int anim, double phase, double light, double speed = 0, double range = 0)
                {
                    p.x = x; p.y = py; p.z = z; p.yaw = yaw; p.anim = anim; p.phase = phase; p.speed = speed; p.range = range;
                    people.Add(From(p, script, light));
                }

                // 1. seated on the benches
                foreach (var seat in floor.seats)
                {
                    if (Math.Abs(seat.y - zm) > 0.5 || seat.x < px0 || seat.x > px1) continue;
                    for (int side = 1; side >= -1; side -= 2)
                    {
                        if (rand() > 0.6 * Math.Min(1, density + 0.3)) continue;
                        int n = rand() < 0.4 ? 2 : 1;
                        for (int k = 0; k < n; k++)
                        {
                            var p = Random(rand, rand() < 0.5 ? "woman" : "man");
                            p.headLoad = 0; p.bag = 0;
                            double x = seat.x + (n == 2 ? (k - 0.5) * 0.9 : (rand() - 0.5) * 0.8);
                            Add(p, x, y, seat.y + side * 0.22, FaceZ(side), Sit, rand(), LightAt(x));
                        }
                    }
                }

                // 2. the stall: vendor inside, customers at the counter facing it
                foreach (var s in floor.stalls)
                {
                    if (Math.Abs(s.y - zm) > 0.5 || s.x < px0 || s.x > px1) continue;
                    double vy = FaceZ(rand() < 0.5 ? 1 : -1);
                    Add(Random(rand, "man"), s.x + 0.3, y, s.y, vy, Stand, rand(), 1);
                    int m = (int)JsRound(3 * density + 0.5);
                    for (int k = 0; k < m; k++)
                    {
                        int side = rand() < 0.5 ? 1 : -1;
                        double x = s.x + (rand() - 0.5) * 3.4;
                        double z = s.y + side * (1.6 + rand() * 0.3);
                        if (!Free(blocks, placed, zLo, zHi, x, z)) continue;
                        placed.Add(new Placed { x = x, z = z, r = 0.3 });
                        var p = Random(rand, null);
                        int anim = rand() < 0.3 ? Chat : Stand;
                        Add(p, x, y, z, FaceZ(-side), anim, rand(), 1);
                    }
                }

                // 3. walkers (and porters) in lanes that no furniture crosses; each has its own stretch
                double[] laneOff = W >= 7 ? new[] { 1.9, -1.9 } : W >= 5 ? new[] { 1.25 } : new double[0];
                var lanes = new List<Lane>();
                foreach (double o in laneOff)
                {
                    double z = zm + o;
                    if (z - 0.3 > zLo - 0.6 && z + 0.3 < zHi + 0.6) lanes.Add(new Lane { z = z, free = LaneIntervals(blocks, z, 0.3, xMin, xMax) });
                }
                int walkers = lanes.Count > 0 ? (int)JsRound(13 * density * busy) : 0;
                for (int i = 0; i < walkers; i++)
                {
                    var lane = lanes[i % lanes.Count];
                    StableSort(lane.free, (a, b) => b.b - b.a - (a.b - a.a));
                    if (lane.free.Count == 0) continue;
                    var iv = lane.free[0];
                    double len = iv.b - iv.a;
                    double range = Math.Min(len - 2, 18 + rand() * 60);
                    if (range < 6) continue;
                    double start = iv.a + 1 + rand() * (len - 2 - range);
                    lane.free.RemoveAt(0);
                    var after = new Span { a = start + range + 1, b = iv.b };
                    var before = new Span { a = iv.a, b = start - 1 };
                    if (after.b - after.a > 6) lane.free.Insert(0, after);
                    if (before.b - before.a > 6) lane.free.Insert(0, before);
                    var p = Random(rand, rand() < 0.18 ? "porter" : null);
                    bool forward = rand() < 0.5;
                    double speed = p.headLoad != 0 ? 0.75 + rand() * 0.25 : 0.85 + rand() * 0.6;
                    Add(p, forward ? start : start + range, y, lane.z, forward ? 0 : PI, Walk, rand(), 0.8, speed, range);
                    blocks.Add(new Block { a = start - 0.4, b = start + range + 0.4, c = lane.z - 0.35, d = lane.z + 0.35 });
                }

                // 4. waiting passengers in little groups behind the yellow line, facing the track
                for (int e = 0; e < 2; e++)
                {
                    if (!(e == 0 ? e0 : e1)) continue;
                    double edge = e == 0 ? z0 : z1;
                    int inward = e == 0 ? 1 : -1;
                    double zA = edge + inward * 1.05;
                    double depth = Math.Min(0.9, Math.Max(0.3, W * 0.12));
                    int groups = (int)JsRound(18 * density * busy);
                    for (int g = 0; g < groups; g++)
                    {
                        double cx = (rand() - 0.5) * C * 1.15;
                        int n = 1 + (int)Math.Floor(rand() * 3);
                        for (int k = 0; k < n; k++)
                        {
                            var p = Random(rand, null);
                            bool ok = false;
                            double x = 0, z = 0;
                            for (int tries = 0; tries < 8 && !ok; tries++)
                            {
                                x = cx + (rand() - 0.5) * (2.2 + tries * 0.5);
                                z = zA + inward * (0.3 + rand() * depth);
                                ok = x > xMin && x < xMax && Free(blocks, placed, zLo, zHi, x, z);
                            }
                            if (!ok) continue;
                            placed.Add(new Placed { x = x, z = z, r = 0.3 });
                            bool chatting = n > 1 && rand() < 0.35;
                            bool child = p.scale < 0.75;
                            double yaw = chatting ? rand() * PI * 2 : FaceZ(-inward) + (rand() - 0.5) * 0.7;
                            int anim = child && rand() < 0.6 ? Wave : chatting ? Chat : Idle[(int)Math.Floor(rand() * Idle.Length)];
                            Add(p, x, y, z, yaw, anim, rand(), LightAt(x));
                        }
                    }
                }

                // 5. ST2: families sitting on their luggage or on the floor beside it (own random stream; on the
                //    floor the seated pose is lowered by 0.46 m, as if the legs were folded)
                var r5 = StationPlan.SeededRandom((uint)(seed * 7919 + pi * 131 + 5));
                foreach (var sq in floor.squats)
                {
                    if (sq.x < px0 || sq.x > px1 || sq.z < z0 || sq.z > z1) continue;
                    if (r5() > Math.Min(1, density + 0.35)) continue;
                    var p = Random(r5, r5() < 0.55 ? "woman" : r5() < 0.3 ? "child" : "man");
                    p.headLoad = 0; p.bag = 0;
                    int pose = SquatPose[(int)Math.Floor(r5() * 5)];
                    double yaw = FaceZ(sq.side) + (r5() - 0.5) * 0.5;
                    Add(p, sq.x, sq.onLuggage ? y : y - 0.46, sq.z, yaw, pose, r5(), LightAt(sq.x));
                }
            }
            return people;
        }

        // ------------------------------------------------------------------ beside the line

        /// <summary>
        /// Web tracksidePeople: level-crossing bystanders with the gateman, and waving village children. World (web)
        /// coordinates. kidSpots gets the route positions of the children (the audio plays their shouts).
        /// </summary>
        public static List<CrowdPerson> Trackside(SceneryWorld w, double density, List<float> kidSpots)
        {
            var rand = StationPlan.SeededRandom(404);
            var people = new List<CrowdPerson>();
            string script = w.R.stations.Length > 0 ? w.R.stations[0].regionalScript : null;

            void At(double s, double lat, SceneryPerson p, int anim, double light = 0.3)
            {
                w.route.SampleAt(s, out var q);
                double lx = q.lx, lz = q.lz, x = q.x + lx * lat, z = q.z + lz * lat;
                int sg = Math.Sign(lat);
                p.x = x; p.z = z; p.y = w.terrain.GroundY(s, lat);
                p.yaw = Math.Atan2(lz * sg, -lx * sg) + (rand() - 0.5) * 0.5;
                p.anim = anim;
                p.phase = rand();
                people.Add(From(p, script, light));
            }

            foreach (var lc in w.R.levelCrossings)
            {
                foreach (double lat in new[] { 8.5, -14.0 })
                {
                    foreach (double ds in new[] { -5.5, 5.5 })
                    {
                        int n = 1 + (int)Math.Floor(rand() * 2 * density + 0.5);
                        for (int k = 0; k < n; k++)
                        {
                            double s = lc.s + ds + (rand() - 0.5) * 2, l = lat + Math.Sign(lat) * rand() * 2.5;
                            At(s, l, Random(rand, null), Stand);
                        }
                    }
                    At(lc.s + 7.5, lat, Random(rand, "child"), Wave);
                }
                At(lc.s - 9, 6.8, new SceneryPerson { top = "#2f4a7a", bottom = "#2f4a7a", skin = "#8d5524", scale = 1 }, Stand);
            }

            kidSpots?.Clear();
            var seen = new HashSet<double>();
            double L = w.route.length;
            int spots = (int)JsRound(7 * Math.Max(0.5, density) * (L / 8000));
            for (int i = 0; i < spots; i++)
            {
                double s = 1500 + rand() * (L - 3000);
                double lat = (rand() < 0.5 ? 1 : -1) * (13 + rand() * 10);
                bool skip = false;
                foreach (var st in w.R.stations) if (s > st.platformStart - 500 && s < st.platformEnd + 500) { skip = true; break; }
                if (skip) continue;
                foreach (var t in w.R.tunnels) if (s > t.from - 150 && s < t.to + 150) skip = true;
                foreach (var b in w.R.bridges) if (s > b.from - 80 && s < b.to + 80) skip = true;
                if (skip) continue;
                if (w.terrain.Underwater(s, lat) || Math.Abs(w.terrain.GroundY(s, lat) - w.terrain.GroundY(s, 0)) > 4) continue;
                int n = 2 + (int)Math.Floor(rand() * 3);
                if (seen.Add(JsRound(s))) kidSpots?.Add((float)JsRound(s));
                for (int k = 0; k < n; k++)
                {
                    double ps = s + (rand() - 0.5) * 6, pl = lat + (rand() - 0.5) * 3;
                    At(ps, pl, Random(rand, rand() < 0.75 ? "child" : null), Wave, 0.06);
                }
            }
            return people;
        }
    }
}
