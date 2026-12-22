// SceneryWorld, second part: the later sections of web world/richScenery.js (10b verge, 10c lineside props, 10d track
// gangs, 10e litter, 11b cabins / hoardings / culverts / drains / power yards, 13 the last tree pass), line by line.
// Each section has a random stream of its own, exactly as on the web. Do not reorder statements that draw numbers.

using System;
using System.Collections.Generic;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    /// <summary>What a quality tier leaves out of the rich scenery (the web has no such switches; the defaults are the
    /// web's full scenery). Skipped things never move anything else: every section has its own random stream.</summary>
    public struct RichOptions
    {
        /// <summary>Share of the web's verge clumps (0 = none).</summary>
        public double verge;
        public bool litter;
        /// <summary>Turn the last classic trees into regional species too (TR1).</summary>
        public bool lastTreePass;

        public static readonly RichOptions Full = new RichOptions { verge = 1, litter = true, lastTreePass = true };
    }

    public sealed partial class SceneryWorld
    {
        const double DOWN = -5.3, EXTRA_FAN = 260, EXTRA_UP = 9, EXTRA_DOWN = -14.3, BALLAST_TOP = 0.35;

        /// <summary>A yard, branch or extra running line: what `lines` minus main/down plus `extraLines` hold on the web.</summary>
        sealed class SideLine
        {
            public double from, to, fanA, fanB, baseOff, offset;
            public bool atStart, atEnd, extra;
            public int branch = -1;
            public SceneryWorld w;

            public double OffsetAt(double s)
            {
                if (branch >= 0)
                {
                    var l = w.branchLines[branch];
                    return l.baseOff - BranchOffset(l.dir * (s - l.split));
                }
                double a1 = extra ? from + EXTRA_FAN : fanA + YARD_TRANSITION, b0 = extra ? to - EXTRA_FAN : fanB - YARD_TRANSITION;
                double up = atStart ? 1 : Smoothstep(fanA, a1, s);
                double back = atEnd ? 1 : 1 - Smoothstep(b0, fanB, s);
                return baseOff + (offset - baseOff) * Math.Min(up, back);
            }
        }

        List<SideLine> extras, yards;

        void BuildSideLines()
        {
            extras = new List<SideLine>();
            yards = new List<SideLine>();
            double end = R.journey.bufferStop + 10;
            foreach (var st in STATIONS)
            {
                if (st.layout == null || st.layout.tracks == null) continue;
                for (int i = 0; i < st.layout.tracks.Length; i++)
                {
                    double o = st.layout.tracks[i].offset;
                    double a = st.platformStart - 60 - i * 70 - YARD_TRANSITION, b = st.platformEnd + 60 + i * 70 + YARD_TRANSITION;
                    bool atStart = a < 0, atEnd = b > R.journey.bufferStop;
                    yards.Add(new SideLine
                    {
                        w = this, fanA = a, fanB = b, atStart = atStart, atEnd = atEnd, offset = o, baseOff = R.@double && o < 0 ? DOWN : 0,
                        from = atStart ? 0 : Math.Max(0, a), to = atEnd ? end : Math.Min(end, b),
                    });
                }
            }
            for (int i = 0; i < branchLines.Length; i++)
                yards.Add(new SideLine { w = this, branch = i, from = branchLines[i].from, to = branchLines[i].to });
            if (R.@double && R.extraLines != null)
                foreach (var x in R.extraLines)
                {
                    bool up = x.side == "up";
                    double a0 = x.from - EXTRA_FAN, b1 = x.to + EXTRA_FAN;
                    extras.Add(new SideLine { w = this, extra = true, from = a0, to = b1, fanA = a0, fanB = b1, baseOff = up ? 0 : DOWN, offset = up ? EXTRA_UP : EXTRA_DOWN });
                }
            yards.AddRange(extras);
        }

        static int Sgn(double v) => v > 0 ? 1 : v < 0 ? -1 : 0;

        bool NearStation(double s, double before, double after)
        {
            foreach (var st in STATIONS) if (s > st.platformStart - before && s < st.platformEnd + after) return true;
            return false;
        }

        Kit KitHere(double s, double lat, string kind, double dy, double yaw)
        {
            Place(s, lat, out double px, out double pz, out _);
            Kit kit = KitAt(true, px, pz);
            PlaceKit(kit, true, kind, px, terrain.GroundY(s, lat) + dy, pz, yaw);
            return kit;
        }

        double RangeY(double s, double lat, double w, double d, out double min)
        {
            double lo = double.PositiveInfinity, hi = double.NegativeInfinity;
            for (int a = -1; a <= 1; a += 2)
                for (int b = -1; b <= 1; b += 2)
                {
                    double y = terrain.GroundY(s + a * w / 2, lat + b * d / 2);
                    lo = Math.Min(lo, y);
                    hi = Math.Max(hi, y);
                }
            min = lo;
            return hi - lo;
        }

        // ---- 0. (MT1) extra running lines: their ballast and outer masts are solid ground for everything placed below
        void MarkExtraLines()
        {
            foreach (var l in extras)
            {
                int o = Sgn(l.offset - l.baseOff);
                for (double s = l.from; s < l.to; s += 6) occ.Mark(s, l.OffsetAt(s) + o * 1.4, 7, 11, 2);
            }
        }

        static readonly Dictionary<string, string[]> VERGE = new Dictionary<string, string[]>
        {
            ["bengal"] = new[] { "#86ad4c", "#98b656", "#a9b862", "#b9b46e", "#7aa046" },
            ["konkan"] = new[] { "#80b04a", "#90b853", "#a2bb5c", "#b2b46a", "#74a444" },
            ["ghats"] = new[] { "#78a046", "#8aa84e", "#9eae5c", "#b0aa68", "#6c9440" },
            ["coastal"] = new[] { "#b8b072", "#c4b87c", "#a6ac66", "#cbbd86", "#98a35e" },
            ["plains"] = new[] { "#b0ae68", "#bfb474", "#cbbd84", "#9fa860", "#d2c28e" },
        };
        static readonly string[] VERGE_DEFAULT = { "#9aad5e", "#aab466", "#8ea456", "#bcb874", "#c8bc82" };

        // ---- 10b. verge grass and weeds right by the line (T2)
        void VergeGrass(double share)
        {
            var vr = SeededRandom(9201);
            double L = route.length;
            string[] cols = VERGE.TryGetValue(biomeKey, out var c0) ? c0 : VERGE_DEFAULT;
            double[] toeLat = { 3.0, (R.@double ? DOWN : 0) - 3.0 };
            int[] toeOut = { 1, -1 };
            var near = new List<SideLine>();
            bool Ok(double s, double lat)
            {
                foreach (var l in near) if (Math.Abs(lat - l.OffsetAt(s)) < 3.6) return false;
                return !OnRoad(s, lat, 1, 0.5) && !terrain.Underwater(s, lat) && occ.At(s, lat) < 2;
            }
            for (double s = -50; s < L + 50; s += 0.8)
            {
                if (OverTunnelOrBridge(s)) continue;
                if (NearStation(s, 60, 60)) continue;
                near.Clear();
                foreach (var l in yards) if (s > l.from - 5 && s < l.to + 5) near.Add(l);
                for (int t = 0; t < 2; t++)
                {
                    int o = toeOut[t];
                    double toe = toeLat[t];
                    foreach (var l in near)
                        if (l.extra && Sgn(l.offset - l.baseOff) == o)
                            toe = o > 0 ? Math.Max(toe, l.OffsetAt(s) + 3.0) : Math.Min(toe, l.OffsetAt(s) - 3.0);
                    if (vr() < 0.85 * density * share)
                    {
                        double d = 0.25 + Math.Pow(vr(), 1.4) * 6;
                        double lat = toe + o * d;
                        if (Ok(s, lat))
                        {
                            Place(s, lat, out double px, out double pz, out _);
                            Kit kit = KitAt(true, px, pz);
                            double y = terrain.GroundY(s, lat);
                            if (d > 2 && vr() < 0.07)
                            {
                                PlaceKit(kit, true, "kans", px, y, pz, vr() * 6.28);
                                double sc = 0.6 + vr() * 0.5;
                                SceneryPlants.Grass(kit, vr, sc, cols[0]);
                            }
                            else
                            {
                                int n = 1 + (int)Math.Floor(vr() * 2);
                                for (int k = 0; k < n; k++)
                                {
                                    double vx = px + (vr() - 0.5) * 0.6, vz = pz + (vr() - 0.5) * 0.6;
                                    PlaceKit(kit, true, "verge", vx, y, vz, vr() * 6.28);
                                    double sc = 0.8 + vr() * 0.7;
                                    SceneryPlants.Verge(kit, vr, sc, cols);
                                }
                            }
                        }
                    }
                    // a weed rooted in the ballast slope now and then
                    if (vr() < 0.1 * density * share)
                    {
                        double up = 0.1 + vr() * 0.8; // metres in from the toe, up the slope
                        double lat = toe - o * up;
                        if (Ok(s, lat))
                        {
                            Kit kit = KitHere(s, lat, "weed", (up / 1.15) * BALLAST_TOP - 0.02, vr() * 6.28);
                            double sc = 0.55 + vr() * 0.4;
                            SceneryPlants.Verge(kit, vr, sc, cols);
                        }
                    }
                }
            }
        }

        // ---- 10c. lineside props (T3): relay boxes at the signals, spare rails, sleepers, ballast heaps, trackmen's huts
        void LinesideProps()
        {
            var pr = SeededRandom(9301);
            double L = route.length;
            double leftLat = 5.4, rightLat = (R.@double ? DOWN : 0) - 5.4;
            bool Free(double s, double lat, double w, double d)
            {
                if (OverTunnelOrBridge(s) || NearStation(s, 80, 80)) return false;
                foreach (var l in yards) if (s > l.from - 10 && s < l.to + 10 && Math.Abs(lat - l.OffsetAt(s)) < 6) return false;
                for (int i = -1; i <= 1; i++)
                    for (int j = -1; j <= 1; j += 2)
                    {
                        double ss = s + i * w / 2, ll = lat + j * d / 2;
                        if (OnRoad(ss, ll, 1, 0.5) || terrain.Underwater(ss, ll) || occ.At(ss, ll) >= 2) return false;
                    }
                return RangeY(s, lat, w, d, out _) < 0.25; // level ground only (not halfway down an embankment)
            }
            Kit At(string kind, double s, double lat) => KitHere(s, lat, kind, 0, -Heading(s));

            if (R.signals != null)
                foreach (var sig in R.signals)
                {
                    int o = sig.lat < 0 ? -1 : 1;
                    double lat = sig.lat + o * 0.9, s = sig.s - 2.5;
                    if (!Free(s, lat, 1, 1)) continue;
                    Kit kit = At("relayBox", s, lat);
                    kit.Box(-0.4, 0.4, 0, 0.15, -0.32, 0.32, "#8d8a82"); // concrete plinth
                    kit.Box(-0.32, 0.32, 0.15, 1.35, -0.24, 0.24, "#a7adb2"); // the cabinet
                    kit.Box(-0.36, 0.36, 1.35, 1.42, -0.28, 0.28, "#8e949a"); // its lid
                    occ.Mark(s, lat, 1, 1, 2);
                }
            double Side() => Math.Floor(pr() * 2) == 0 ? leftLat : rightLat;
            // spare rails: two layers of 13 m rails on timber blocks
            for (double s = 400 + pr() * 800; s < L - 100; s += 1400 + pr() * 1600)
            {
                double lat = Side();
                lat += (pr() - 0.5) * 0.6;
                if (!Free(s, lat, 14, 1.2)) continue;
                Kit kit = At("spareRails", s, lat);
                for (int b = -1; b <= 1; b++) kit.Box(b * 5.5 - 0.12, b * 5.5 + 0.12, 0, 0.12, -0.5, 0.5, "#5b4532");
                int n = 3 + (int)Math.Floor(pr() * 3);
                for (int k = 0; k < n; k++)
                {
                    int layer = k < 3 ? 0 : 1;
                    double z = -0.36 + (layer != 0 ? k - 3 + 0.5 : k) * 0.32;
                    double y = 0.12 + layer * 0.16;
                    kit.Box(-6.5, 6.5, y, y + 0.156, z - 0.07, z + 0.07, pr() < 0.5 ? "#6b4a36" : "#5e4636");
                }
                occ.Mark(s, lat, 14, 1.4, 2);
            }
            // concrete (PSC) sleeper stacks, 2.75 m long, laid across the stack
            for (double s = 900 + pr() * 1500; s < L - 100; s += 2500 + pr() * 2500)
            {
                double lat = Side();
                double ll = lat + (lat > 0 ? 1.2 : -1.2);
                if (!Free(s, ll, 3, 3)) continue;
                Kit kit = At("sleeperStack", s, ll);
                int cols = 4 + (int)Math.Floor(pr() * 3);
                int rows = 3 + (int)Math.Floor(pr() * 3);
                for (int r = 0; r < rows; r++)
                    for (int c = 0; c < cols; c++)
                    {
                        double x = (c - (cols - 1) / 2.0) * 0.3;
                        kit.Box(x - 0.13, x + 0.13, r * 0.21, r * 0.21 + 0.2, -1.375, 1.375, r % 2 != 0 ? "#a29d93" : "#9a958b");
                    }
                occ.Mark(s, ll, cols * 0.3 + 0.4, 3, 2);
            }
            // ballast heaps dumped for the next tamping
            for (double s = 600 + pr() * 1200; s < L - 100; s += 1800 + pr() * 2200)
            {
                double lat = Side();
                double ll = lat + (lat > 0 ? 0.8 : -0.8);
                double len = 5 + pr() * 6;
                if (!Free(s, ll, len, 2.8)) continue;
                Kit kit = At("ballastHeap", s, ll);
                double top = 1.0 + pr() * 0.5;
                kit.Hip(-len / 2, len / 2, 0, top, -1.3, 1.3, pr() < 0.5 ? "#5f5b56" : "#56534f");
                occ.Mark(s, ll, len, 2.8, 2);
            }
            // trackman's hut: brick walls, a tin roof, a door towards the line
            for (double s = 2000 + pr() * 2500; s < L - 200; s += 4000 + pr() * 3000)
            {
                bool left = pr() < 0.5;
                double lat = left ? 10 + pr() * 3 : rightLat - 4.5 - pr() * 3;
                if (!Free(s, lat, 3.4, 3)) continue;
                Kit kit = At("trackHut", s, lat);
                kit.Push(0, 0, 0, left ? Math.PI : 0, 0, 0);
                kit.Box(-1.5, 1.5, 0, 0.25, -1.3, 1.3, "#8d8a82"); // plinth
                kit.Box(-1.4, 1.4, 0.25, 2.5, -1.2, 1.2, "#b05a3c", tile: SceneryTile.BRICK, tw: 2);
                kit.Box(-0.4, 0.4, 0.25, 2.1, -1.24, -1.2, "#3f3a36"); // door
                kit.Slope(-1.6, 1.6, -1.45, 2.75, 1.45, 2.45, "#8f969b", SceneryTile.TIN, 1.2);
                kit.Pop();
                occ.Mark(s, lat, 3.6, 3.2, 2);
            }
        }

        static readonly string[] ORANGE = { "#f26a1b", "#ff7a1a", "#e8601a" };

        // ---- 10d. track gangs at work (A4) with a lookout 150 m back; the look and spacing are game assumptions
        void TrackGangs()
        {
            var gr = SeededRandom(9401);
            double L = route.length;
            bool ClearOf(double s, double lat)
            {
                if (OverTunnelOrBridge(s) || NearStation(s, 300, 300)) return false;
                foreach (var l in yards) if (s > l.from - 10 && s < l.to + 10 && Math.Abs(lat - l.OffsetAt(s)) < 8) return false;
                return !OnRoad(s, lat, 3, 0.5) && !terrain.Underwater(s, lat) && occ.At(s, lat) < 2;
            }
            void Trackman(double s, double lat, double fx, double fz, int anim, double speed, double range, int load)
            {
                Place(s, lat, out double px, out double pz, out _);
                var p = new SceneryPerson { x = px, y = terrain.GroundY(s, lat), z = pz, yaw = PersonYaw(fx, fz), anim = anim, speed = speed, range = range };
                RandomPerson(gr, "man", p);
                p.top = ORANGE[(int)Math.Floor(gr() * 3)];
                p.bottom = gr() < 0.6 ? "#2b3550" : "#4a4038";
                p.headLoad = load;
                p.bag = 0;
                p.phase = gr();
                outp.people.Add(p);
            }
            for (double s = 1500 + gr() * 2000; s < L - 400; s += 3000 + gr() * 3000)
            {
                bool left = gr() < 0.5;
                double track = left ? 0 : R.@double ? DOWN : 0;
                int o = left ? 1 : -1; // away from the track
                double lat0 = track + o * 3.3;
                double lookS = s + (left ? -150 : 150); // trains on this line come from here
                if (!ClearOf(s, lat0) || !ClearOf(s + 10, lat0) || !ClearOf(lookS, lat0)) continue;
                route.SampleAt(s, out _p);
                double tx = -_p.lx * o, tz = -_p.lz * o;
                double ax = Math.Cos(_p.heading), az = Math.Sin(_p.heading);
                int n = 4 + (int)Math.Floor(gr() * 3);
                for (int k = 0; k < n; k++)
                {
                    double ss = s + k * (2.2 + gr() * 1.6);
                    double ll = lat0 + o * gr() * 1.3;
                    if (k == n - 1 && gr() < 0.8)
                    {
                        // carrying a basket of ballast along the cess
                        bool fwd = gr() < 0.5;
                        double sp = 0.7 + gr() * 0.2, range = 10 + gr() * 8;
                        Trackman(ss, lat0 + o * 1.6, fwd ? ax : -ax, fwd ? az : -az, ANIM_WALK, sp, range, 1);
                    }
                    else Trackman(ss, ll, tx, tz, ANIM_STAND, 0, 0, 0);
                }
                // tools on the cess: shovels, crowbars, a pickaxe, the gang's tool box
                for (int k = 0; k < 4; k++)
                {
                    double ts = s + gr() * n * 3;
                    double tl = lat0 + o * (0.4 + gr() * 1.2);
                    Kit kit = KitHere(ts, tl, "tool", 0, -Heading(ts) + (gr() - 0.5) * 0.8);
                    if (k == 0)
                    {
                        kit.Rod(-0.6, 0.03, 0, 0.45, 0.03, 0, 0.035, "#7a5a3a"); // shovel handle
                        kit.Box(0.45, 0.75, 0.01, 0.05, -0.13, 0.13, "#5c5f62"); // blade
                    }
                    else if (k == 1) kit.Rod(-0.8, 0.03, 0, 0.8, 0.03, 0.05, 0.03, "#3b3d40"); // crowbar
                    else if (k == 2)
                    {
                        kit.Rod(-0.45, 0.03, 0, 0.45, 0.03, 0, 0.032, "#7a5a3a"); // pickaxe handle
                        kit.Box(0.4, 0.48, 0.0, 0.07, -0.32, 0.32, "#4a4c4f"); // head
                    }
                    else kit.Box(-0.35, 0.35, 0, 0.32, -0.2, 0.2, "#2f5d9b"); // tool box
                }
                occ.Mark(s + n * 1.5, lat0 + o * 0.8, n * 3 + 4, 3, 2);
                // the lookout: faces the oncoming trains, a flag in each hand (red in the right, green in the left)
                double wx = left ? -ax : ax, wz = left ? -az : az, lookLat = lat0 + o * 0.6;
                Trackman(lookS, lookLat, wx, wz, ANIM_STAND, 0, 0, 0);
                Kit fk = KitHere(lookS, lookLat, "lookout", 0, PersonYaw(wx, wz));
                for (int f = 0; f < 2; f++)
                {
                    double z = f == 0 ? 0.27 : -0.27;
                    fk.Rod(0.02, 0.86, z, 0.06, 1.75, z * 1.15, 0.012, "#6b4a2a"); // stick in the hand
                    fk.Box(0.06, 0.4, 1.47, 1.73, z * 1.15 - 0.006, z * 1.15 + 0.006, f == 0 ? "#d4231c" : "#2f9a3a"); // the flag
                }
                occ.Mark(lookS, lookLat, 1.5, 1.5, 2);
                outp.gangs++;
            }
        }

        static readonly string[] BITS = { "#e8e6e0", "#e8e6e0", "#2f62b5", "#d9508a", "#1d1d1d", "#1d1d1d", "#3b8f3b", "#e4c43a", "#a8875a", "#b8322a", "#f0f0ea" };

        // ---- 10e. litter (A11): scraps along the cess in towns and on station approaches, refuse heaps
        void Litter()
        {
            var lr = SeededRandom(9501);
            double L = route.length;
            string Bit() => BITS[(int)Math.Floor(lr() * BITS.Length)];
            bool Ok(double s, double lat)
            {
                if (OverTunnelOrBridge(s) || NearStation(s, 40, 40)) return false;
                foreach (var l in yards) if (s > l.from - 10 && s < l.to + 10 && Math.Abs(lat - l.OffsetAt(s)) < 2.6) return false;
                return !OnRoad(s, lat, 0.5, 0.3) && !terrain.Underwater(s, lat) && occ.At(s, lat) < 2;
            }
            void Scrap(double s, double lat)
            {
                Kit kit = KitHere(s, lat, "scrap", 0.02, lr() * Math.PI * 2);
                double a = 0.12 + lr() * 0.22, b = 0.09 + lr() * 0.15;
                string c = Bit();
                kit.Tri(-a, 0, -b, a, 0, -b * 0.4, 0, lr() * 0.05, b, c);
                kit.Tri(-a, 0, -b, 0, lr() * 0.05, b, a, 0, -b * 0.4, c);
            }
            bool Approach(double s)
            {
                foreach (var st in STATIONS)
                    if ((s > st.platformStart - 250 && s < st.platformStart - 40) || (s > st.platformEnd + 40 && s < st.platformEnd + 250)) return true;
                return false;
            }
            double[] cess = { 0, R.@double ? DOWN : 0 };
            for (double s = 20; s < L - 20; s += 5)
            {
                bool ap = Approach(s);
                double dense = ap ? 0.95 : TownAt(s) > 0 ? 0.6 : 0;
                if (dense == 0) continue;
                for (int t = 0; t < 2; t++)
                {
                    int o = t == 0 ? 1 : -1;
                    if (lr() > dense) continue;
                    int n = 2 + (int)Math.Floor(lr() * (ap ? 6 : 3));
                    for (int k = 0; k < n; k++)
                    {
                        double ss = s + lr() * 5;
                        double lat = cess[t] + o * (2.9 + lr() * 3);
                        if (Ok(ss, lat)) Scrap(ss, lat);
                    }
                }
            }
            // heaps: a low mound of refuse with bags and scraps on it
            void Heap(double s, double lat)
            {
                double w = 2.8 + lr() * 2.8, d = 2 + lr() * 1.8, h = 0.5 + lr() * 0.45;
                if (!Ok(s, lat) || !Ok(s - w / 2, lat) || !Ok(s + w / 2, lat)) return;
                if (RangeY(s, lat, w, d, out double min) > 0.3) return;
                Place(s, lat, out double px, out double pz, out _);
                Kit kit = KitAt(true, px, pz);
                PlaceKit(kit, true, "refuse", px, min, pz, -Heading(s) + (lr() - 0.5) * 0.6);
                string bas = lr() < 0.5 ? "#4b4136" : "#56493b";
                kit.Hip(-w / 2, w / 2, 0, h, -d / 2, d / 2, bas);
                // a second, smaller mound overlapping the first, so the heap is not one neat pyramid
                double ox = (lr() - 0.5) * w * 0.5, oz = (lr() - 0.5) * d * 0.4;
                kit.Hip(ox - w * 0.3, ox + w * 0.3, 0, h * 0.75, oz - d * 0.3, oz + d * 0.3, "#3f372e");
                for (int k = 0; k < 18 + lr() * 12; k++)
                {
                    double x = (lr() - 0.5) * w * 0.85, z = (lr() - 0.5) * d * 0.85, r = 0.1 + lr() * 0.16;
                    double inset = Math.Min(w / 2 - 0.01, d / 2);
                    double y = h * Math.Max(0, Math.Min(1 - Math.Abs(z) / (d / 2), (w / 2 - Math.Abs(x)) / inset));
                    kit.Hip(x - r, x + r, y - 0.05, y + r * 0.55, z - r * 0.8, z + r * 0.8, Bit());
                }
                occ.Mark(s, lat, w + 0.5, d + 0.5, 2);
            }
            for (double s = 200 + lr() * 200; s < L - 100; s += 120 + lr() * 220)
            {
                bool village = false;
                foreach (double v in R.scenery.villages) if (Math.Abs(v - s) < 300) { village = true; break; }
                if (!(TownAt(s) > 0 || (village && lr() < 0.35))) continue;
                int t = (int)Math.Floor(lr() * 2);
                Heap(s, cess[t] + (t == 0 ? 1 : -1) * (6.5 + lr() * 7));
            }
        }

        double OuterLat(double s, int side)
        {
            double lat = side > 0 ? 0 : R.@double ? DOWN : 0;
            foreach (var l in yards)
                if (s > l.from - 5 && s < l.to + 5) lat = side > 0 ? Math.Max(lat, l.OffsetAt(s)) : Math.Min(lat, l.OffsetAt(s));
            return lat;
        }

        bool FitsHere(double s, double lat, double w, double d, double level = 0.5)
        {
            if (OverTunnelOrBridge(s - w / 2) || OverTunnelOrBridge(s + w / 2)) return false;
            double lo = double.PositiveInfinity, hi = double.NegativeInfinity;
            for (int i = -1; i <= 1; i++)
                for (int j = -1; j <= 1; j++)
                {
                    double ss = s + i * w / 2, ll = lat + j * d / 2;
                    if (OnRoad(ss, ll, 1, 0.8) || terrain.Underwater(ss, ll) || occ.At(ss, ll) >= 2) return false;
                    double y = terrain.GroundY(ss, ll);
                    lo = Math.Min(lo, y);
                    hi = Math.Max(hi, y);
                }
            return hi - lo < level;
        }

        /// <summary>The structure is built with the track on its local −z side; on the left of the line it is turned round.</summary>
        void BuildBeside(string kind, double s, double lat, Action<Kit> fn)
        {
            Place(s, lat, out double px, out double pz, out _);
            Kit kit = KitAt(true, px, pz);
            RangeY(s, lat, 6, 4, out double min);
            PlaceKit(kit, true, kind, px, min, pz, -Heading(s));
            kit.Push(0, 0, 0, lat > 0 ? Math.PI : 0, 0, 0);
            fn(kit);
            kit.Pop();
        }

        // A6 signal cabin: brick relay room, glazed operating floor, hipped roof, outside stair
        static void Cabin(Kit k)
        {
            k.Box(-3.8, 3.8, 0, 0.45, -2.5, 2.5, "#8d8a82"); // plinth
            k.Box(-3.6, 3.6, 0.45, 3.4, -2.3, 2.3, "#b9653f", tile: SceneryTile.BRICK, tw: 2); // relay room
            k.Box(-3.75, 3.75, 3.4, 3.6, -2.45, 2.45, "#d9d4c7"); // floor slab
            k.Box(-3.6, 3.6, 3.6, 4.3, -2.3, 2.3, "#e8dcc0"); // sill wall
            k.Box(-3.55, 3.55, 4.3, 5.7, -2.25, 2.25, "#26343c"); // glazing all round
            foreach (double x in new[] { -3.58, -1.8, 0, 1.8, 3.58 })
                foreach (double z in new[] { -2.28, 2.28 }) k.Box(x - 0.06, x + 0.06, 4.3, 5.7, z - 0.04, z + 0.04, "#e8dcc0"); // mullions
            foreach (double z in new[] { -1.1, 0, 1.1 })
                foreach (double x in new[] { -3.58, 3.58 }) k.Box(x - 0.04, x + 0.04, 4.3, 5.7, z - 0.06, z + 0.06, "#e8dcc0");
            k.Box(-3.6, 3.6, 5.7, 6.05, -2.3, 2.3, "#e8dcc0"); // lintel band
            k.Box(-4.3, 4.3, 6.05, 6.2, -3.0, 3.0, "#7a3a2a"); // eaves
            k.Hip(-4.3, 4.3, 6.2, 7.4, -3.0, 3.0, "#8a3e2c", SceneryTile.ROOF_TILES, 1.5);
            for (int i = 0; i < 12; i++)
            {
                double x = -3.2 + i * 0.3, y = 0.45 + i * 0.26;
                k.Box(x, x + 0.32, y, y + 0.26, 2.3, 3.2, "#9a958b");
            }
            k.Box(0.4, 1.9, 3.4, 3.6, 2.3, 3.3, "#9a958b"); // landing
            k.Box(1.0, 1.9, 3.6, 5.6, 2.27, 2.31, "#5a3a24"); // door
            foreach (double x in new[] { -3.2, 0.4, 1.9 }) k.Box(x - 0.03, x + 0.03, 0.45, 4.55, 3.22, 3.26, "#3f4448"); // handrail posts
            k.Box(-3.2, 1.9, 4.5, 4.55, 3.22, 3.26, "#3f4448");
            k.Box(-2.6, 2.6, 2.3, 2.9, -2.33, -2.3, "#f2c230"); // cabin name board (plain)
            k.Box(-2.4, 2.4, 2.4, 2.8, -2.34, -2.33, "#1d1d1d", faces: "z");
        }

        static void Hoarding(Kit k, int ad, double h)
        {
            double top = h, bottom = h - 3.2;
            foreach (double x in new[] { -2.6, 2.6 })
            {
                k.Box(x - 0.15, x + 0.15, 0, 0.3, -0.35, 0.35, "#8d8a82"); // footing
                k.Box(x - 0.09, x + 0.09, 0, top, -0.09, 0.09, "#5d6266"); // post
                k.Box(x - 0.05, x + 0.05, 0.3, bottom, 0.1, 1.4, "#5d6266", faces: "xX"); // back strut
            }
            k.Box(-3.3, 3.3, bottom - 0.12, top + 0.08, 0.1, 0.25, "#4b5054"); // steel frame
            k.Box(-3.2, 3.2, bottom, top, -0.05, 0.1, "#ffffff", front: SceneryTile.AD + ad, faces: "zXxY");
            k.Box(-3.3, 3.3, bottom - 0.35, bottom - 0.25, -0.55, 0.1, "#4b5054"); // walkway
            foreach (double x in new[] { -2.2, 0, 2.2 }) k.Box(x - 0.03, x + 0.03, top + 0.08, top + 0.5, -0.5, -0.44, "#3f4448"); // lamp arms
        }

        static void Headwall(Kit k)
        {
            k.Box(-1.8, 1.8, 0, 1.3, -0.25, 0.1, "#a19c92", tile: SceneryTile.CONCRETE, tw: 2); // headwall
            k.Box(-0.5, 0.5, 0.15, 1.05, 0.08, 0.12, "#151515", faces: "Z"); // pipe mouth
            k.Box(-0.6, 0.6, 1.05, 1.2, 0.08, 0.14, "#8d8a82"); // lintel
            foreach (double x in new[] { -1.8, 1.5 }) k.Box(x, x + 0.3, 0, 1.0, 0.1, 1.6, "#a19c92"); // wing walls
            k.Box(-1.5, 1.5, 0, 0.08, 0.1, 2.4, "#7b7468"); // stone apron
            k.Box(-0.55, 0.55, 0.0, 0.05, 2.4, 7, "#5f6a4f"); // drain channel
        }

        static void Fence(Kit k, double w, double d)
        {
            for (double x = -w / 2; x <= w / 2 + 0.01; x += 2.5)
                for (int e = 0; e < 2; e++) { double z = e * d; k.Box(x - 0.04, x + 0.04, 0, 2.2, z - 0.04, z + 0.04, "#4b5054"); }
            for (double z = 2.5; z < d; z += 2.5)
                for (int e = -1; e <= 1; e += 2) { double x = e * w / 2; k.Box(x - 0.04, x + 0.04, 0, 2.2, z - 0.04, z + 0.04, "#4b5054"); }
            foreach (double y in new[] { 0.3, 1.25, 2.15 })
            {
                for (int e = 0; e < 2; e++) { double z = e * d; k.Box(-w / 2, w / 2, y, y + 0.03, z - 0.02, z + 0.02, "#6d7377"); }
                for (int e = -1; e <= 1; e += 2) { double x = e * w / 2; k.Box(x - 0.02, x + 0.02, y, y + 0.03, 0, d, "#6d7377"); }
            }
            k.Box(-w / 2, w / 2, 0, 0.06, 0, d, "#8f8b84", faces: "Y"); // gravel yard
            k.Box(-1.6, 1.6, 0.06, 1.9, -0.02, 0.02, "#c8a21c", faces: "zZ"); // gate
            k.Box(-0.5, 0.5, 2.25, 2.95, -0.05, -0.03, "#f2f2f2", faces: "z"); // danger board
            k.Box(-0.42, 0.42, 2.33, 2.87, -0.06, -0.05, "#c62828", faces: "z");
        }

        static void TractionTransformer(Kit k, double x, double z)
        {
            k.Box(x - 1.6, x + 1.6, 0, 0.5, z - 1.4, z + 1.4, "#9a958b"); // plinth
            k.Box(x - 1.2, x + 1.2, 0.5, 3.2, z - 1.0, z + 1.0, "#6f7f70"); // tank
            for (int i = -3; i <= 3; i++) k.Box(x - 1.55, x - 1.2, 0.8, 2.9, z + i * 0.28 - 0.05, z + i * 0.28 + 0.05, "#5f6f60"); // radiator fins
            k.Box(x - 0.6, x + 0.6, 3.2, 3.9, z - 0.4, z + 0.4, "#5f6f60"); // conservator
            foreach (double bz in new[] { -0.6, 0, 0.6 }) k.Rod(x + 0.6, 3.2, z + bz, x + 0.6, 4.4, z + bz, 0.09, "#7a4a32"); // bushings
        }

        static void Gantry(Kit k, double x0, double x1, double z, double h)
        {
            foreach (double x in new[] { x0, x1 }) k.Box(x - 0.18, x + 0.18, 0, h, z - 0.18, z + 0.18, "#7b8186");
            k.Box(x0 - 0.2, x1 + 0.2, h - 0.35, h, z - 0.15, z + 0.15, "#7b8186");
            for (double x = x0 + 1; x < x1; x += 1.6) k.Rod(x, h - 0.35, z, x, h - 1.0, z, 0.07, "#7a4a32"); // hanging insulators
        }

        static void ControlRoom(Kit k, double x, double z, double w, double d)
        {
            k.Box(x - w / 2, x + w / 2, 0, 3.2, z, z + d, "#e3dccb", tile: SceneryTile.WIN, tw: 4);
            k.Box(x - w / 2 - 0.3, x + w / 2 + 0.3, 3.2, 3.45, z - 0.3, z + d + 0.3, "#c9c2b2"); // flat roof slab
            k.Box(x - 0.5, x + 0.5, 0, 2.2, z - 0.02, z, "#5a3a24", faces: "z"); // door
        }

        /// <summary>V8's Array.sort with a comparator that ignores its arguments (`sort(() => rand() - 0.5)`): the same
        /// comparisons in the same order (TimSort's first run, then binary insertion; arrays under 64).</summary>
        static void SortByCoin<TItem>(TItem[] a, Func<double> cmp)
        {
            int n = a.Length;
            if (n < 2) return;
            bool desc = cmp() < 0;
            int run = 2;
            for (int i = 2; i < n; i++, run++)
            {
                double o = cmp();
                if (desc ? o >= 0 : o < 0) break;
            }
            if (desc) Array.Reverse(a, 0, run);
            for (int start = run; start < n; start++)
            {
                int left = 0, right = start;
                TItem pivot = a[start];
                while (left < right)
                {
                    int mid = left + ((right - left) >> 1);
                    if (cmp() < 0) right = mid; else left = mid + 1;
                }
                for (int p = start; p > left; p--) a[p] = a[p - 1];
                a[left] = pivot;
            }
        }

        // ---- 11b. signal cabins, hoardings, culverts, side drains, power yards (A6, A7, A10, A12)
        void CabinsAndYards()
        {
            var cr = SeededRandom(9601);
            double L = route.length;
            foreach (var st in STATIONS)
            {
                bool loops = false;
                foreach (var l in yards) if (l.from < st.platformEnd && l.to > st.platformStart) { loops = true; break; }
                if (!loops) continue;
                for (int e = 0; e < 2; e++)
                {
                    double end = e == 0 ? st.platformStart : st.platformEnd;
                    int dir = e == 0 ? -1 : 1;
                    bool done = false;
                    for (int tries = 0; tries < 8 && !done; tries++)
                    {
                        double s = end + dir * (70 + cr() * 90);
                        if (s < 60 || s > L - 60) continue; // not off the ends of the route
                        int side = tries % 2 != 0 ? -1 : 1;
                        double lat = OuterLat(s, side) + side * (7.5 + cr() * 3);
                        if (!FitsHere(s, lat, 9.5, 7, 0.6)) continue;
                        BuildBeside("cabin", s, lat, Cabin);
                        occ.Mark(s, lat, 10, 7.5, 2);
                        done = true;
                    }
                }
            }
            for (double s = 300 + cr() * 400; s < L - 200; s += 300 + cr() * 450)
            {
                if (TownAt(s) <= 0 || NearStation(s, 60, 60)) continue;
                int side0 = cr() < 0.5 ? 1 : -1;
                double h = 6.5 + cr() * 2; // top of the panel
                int ad = (int)Math.Floor(cr() * SceneryTile.AD_COUNT);
                double far = cr() * 6;
                double? found = null;
                for (int t = 0; t < 4; t++)
                {
                    int side = t < 2 ? side0 : -side0;
                    double l = OuterLat(s, side) + side * (h + 3 + 1 + (t % 2 == 0 ? far : far + 5));
                    if (FitsHere(s, l, 7.5, 2.5, 1.2)) { found = l; break; }
                }
                if (found == null) continue;
                double lat = found.Value;
                double turn = 0.6 * (lat > 0 ? -1 : 1);
                BuildBeside("hoarding", s, lat, k =>
                {
                    k.Push(0, 0, 0, turn, 0, 0);
                    Hoarding(k, ad, h);
                    k.Pop();
                });
                occ.Mark(s, lat, 7.5, 2.5, 2);
            }
            // culverts
            double? ToeOf(double s, int side)
            {
                double b = side > 0 ? 0 : R.@double ? DOWN : 0;
                double yTrack = terrain.GroundY(s, b + side * 3.5);
                for (double d = 4; d < 30; d += 0.5)
                {
                    double lat = b + side * d;
                    if (yTrack - terrain.GroundY(s, lat) < 0.6) continue;
                    if (Math.Abs(terrain.GroundY(s, lat + side * 1.5) - terrain.GroundY(s, lat)) < 0.12) return lat + side * 0.6;
                }
                return null;
            }
            double lastCulvert = -1e9;
            for (double s = 300; s < L - 200; s += 50)
            {
                if (s - lastCulvert < 600 + cr() * 600) continue;
                if (OverTunnelOrBridge(s - 20) || OverTunnelOrBridge(s + 20) || NearStation(s, 150, 150)) continue;
                double? a = ToeOf(s, 1), b = ToeOf(s, -1);
                if (a == null || b == null) continue;
                if (!FitsHere(s, a.Value + Sgn(a.Value) * 2, 4, 5, 0.6) || !FitsHere(s, b.Value + Sgn(b.Value) * 2, 4, 5, 0.6)) continue;
                for (int t = 0; t < 2; t++)
                {
                    double lat = t == 0 ? a.Value : b.Value;
                    BuildBeside("culvert", s, lat, Headwall);
                    occ.Mark(s, lat + Sgn(lat) * 2.5, 4, 6, 2);
                }
                lastCulvert = s;
            }
            // side drains
            for (double s = 300 + cr() * 300; s < L - 300; s += 250 + cr() * 500)
            {
                bool near = false;
                foreach (var st in STATIONS)
                    if ((s > st.platformStart - 500 && s < st.platformStart - 60) || (s > st.platformEnd + 60 && s < st.platformEnd + 500)) { near = true; break; }
                if (!near && TownAt(s) <= 0) continue;
                double len = 60 + cr() * 160;
                int side = cr() < 0.5 ? 1 : -1;
                double lat = OuterLat(s, side) + side * (5.6 + cr() * 0.8);
                bool ok = true;
                for (double ds = 0; ds <= len && ok; ds += 10)
                {
                    double ss = s + ds;
                    ok = !OverTunnelOrBridge(ss) && !OnRoad(ss, lat, 1, 1) && !terrain.Underwater(ss, lat) && occ.At(ss, lat) < 2
                        && Math.Abs(terrain.GroundY(ss, lat) - terrain.GroundY(ss, lat - side * 2)) < 0.2;
                    ok = ok && !NearStation(ss, 60, 60);
                    ok = ok && Math.Abs(OuterLat(ss, side) - OuterLat(s, side)) < 0.5; // no yard track swings over it
                }
                if (!ok) continue;
                for (double ds = 0; ds < len; ds += 10)
                {
                    double ss = s + ds + 5;
                    Kit kit = KitHere(ss, lat, "drain", 0, -Heading(ss));
                    kit.Box(-5.05, 5.05, -0.1, 0.16, -0.62, -0.47, "#9b968c"); // kerb
                    kit.Box(-5.05, 5.05, -0.1, 0.16, 0.47, 0.62, "#9b968c");
                    kit.Box(-5.05, 5.05, -0.1, 0.05, -0.47, 0.47, ds % 20 != 0 ? "#3c4232" : "#353b2d", faces: "Y"); // water
                    occ.Mark(ss, lat, 10, 1.4, 2);
                }
            }
            // SP beside the neutral section
            double? nsAt = NeutralAt();
            if (nsAt != null)
            {
                double ns = nsAt.Value;
                for (int side = -1; side <= 1; side += 2)
                {
                    double lat = OuterLat(ns, side) + side * (9 + cr() * 3);
                    if (!FitsHere(ns, lat + side * 5, 15, 11, 0.6)) continue;
                    BuildBeside("sectioningPost", ns, lat, k =>
                    {
                        Fence(k, 14, 10);
                        foreach (double x in new[] { -3.5, 1.5 })
                        {
                            k.Box(x - 0.8, x + 0.8, 0, 0.4, 3, 5, "#9a958b");
                            k.Box(x - 0.5, x + 0.5, 0.4, 1.9, 3.4, 4.6, "#8d9aa3"); // interrupter tank
                            k.Rod(x, 1.9, 4, x, 3.0, 4, 0.1, "#7a4a32");
                        }
                        Gantry(k, -5.5, 3.5, 2.2, 6.5);
                        ControlRoom(k, 4.8, 6.3, 3.6, 3);
                    });
                    occ.Mark(ns, lat + side * 5, 15, 11, 2);
                    break;
                }
            }
            // TSS beside one station
            var order = (SrStation[])STATIONS.Clone();
            SortByCoin(order, () => cr() - 0.5);
            bool placed = false;
            foreach (var st in order)
            {
                for (int e = 0; e < 2; e++)
                {
                    double end = e == 0 ? st.platformEnd : st.platformStart;
                    int dir = e == 0 ? 1 : -1;
                    for (int side = -1; side <= 1; side += 2)
                    {
                        if (placed) break;
                        double s = end + dir * (250 + cr() * 250);
                        if (s < 100 || s > L - 100 || nsAt != null && Math.Abs(s - nsAt.Value) < 2000) continue;
                        double lat = OuterLat(s, side) + side * (14 + cr() * 8);
                        if (!FitsHere(s, lat + side * 13, 38, 27, 0.8)) continue;
                        BuildBeside("substation", s, lat, k =>
                        {
                            Fence(k, 36, 26);
                            TractionTransformer(k, -8, 14);
                            TractionTransformer(k, 4, 14);
                            Gantry(k, -16, 16, 6, 9);
                            Gantry(k, -16, 16, 21, 9);
                            foreach (double x in new[] { -12.0, -2, 9 }) k.Box(x - 0.6, x + 0.6, 0, 2.1, 9.5, 10.3, "#8d9aa3"); // circuit breakers
                            ControlRoom(k, 12.5, 16, 7, 6);
                            foreach (double x in new[] { -10.0, 10 })
                            {
                                k.Box(x - 0.15, x + 0.15, 0, 10.5, -1.5, -1.2, "#7b8186");
                                k.Rod(x, 10.3, -1.35, x, 9.0, 6, 0.04, "#2a2a2a");
                            }
                        });
                        occ.Mark(s, lat + side * 13, 38, 28, 2);
                        placed = true;
                    }
                }
                if (placed) break;
            }
        }

        /// <summary>The neutral section's centre on this route (web pickNeutralSection), or null.</summary>
        double? NeutralAt()
        {
            var st = new List<SRange>();
            foreach (var x in STATIONS) st.Add(new SRange(x.platformStart, x.platformEnd));
            var br = new List<SRange>();
            foreach (var x in R.bridges) br.Add(new SRange(x.from, x.to));
            var tn = new List<SRange>();
            foreach (var x in R.tunnels) tn.Add(new SRange(x.from, x.to));
            var lc = new List<double>();
            foreach (var x in R.levelCrossings) lc.Add(x.s);
            var sg = new List<double>();
            if (R.signals != null) foreach (var x in R.signals) sg.Add(x.s);
            return NeutralSection.Pick(route.length, route.CurvatureAt, route.GradeAt, st, sg, lc, br, tn);
        }

        // ---- 13. TR1: every classic tree still standing becomes a regional species too
        void LastTreePass(ClassicScenery classic, TreeMix tm)
        {
            var tr = SeededRandom(9701);
            var mix = new List<W>();
            foreach (var e in tm.round) if (e.k != "bamboo") mix.Add(e);
            double total = 0;
            foreach (var e in mix) total += e.w;
            string PickRound()
            {
                double x = tr() * total;
                foreach (var e in mix) if ((x -= e.w) < 0) return e.k;
                return "neem";
            }
            void Pass(ClassicItem t, string kind)
            {
                outp.removed.Add(t);
                if (t.r >= density) return;
                Kit kit = KitAt(false, t.x, t.z);
                kit.seed = tr();
                PlaceKit(kit, false, kind, t.x, t.y, t.z, t.yaw);
                SceneryPlants.Build(kind, kit, tr, kind == "banyan" ? 0.8 + tr() * 0.4 : t.sx);
            }
            foreach (var t in classic.roundTrees) if (!outp.removed.Contains(t)) Pass(t, PickRound());
            foreach (var t in classic.tallTrees) if (!outp.removed.Contains(t)) Pass(t, "eucalyptus");
        }
    }
}
