// SceneryWorld — WHERE the lineside scenery stands. Pure placement code (no meshes for Unity, no scene),
// ported line by line from the web game so the same seeds give the same world:
//   SceneryRouteData   the route JSON read again in double precision (the fields scenery needs, including a
//                      few RouteJson does not carry: road, sea, bridge lat/track/depth, zone abs)
//   SceneryGeometry    web simulation/routeMath.js createRoute().sample / heightAt in double
//   SceneryGround      web world/terrain.js createTerrain (row, naturalAt, groundAt, surfaceAt, underwater)
//   Occupancy          web world/occupancy.js
//   SceneryBiomes      web world/biomes.js
//   SceneryWorld       web world/roadLayout.js + world/placement.js + routes/buildRoute.js junction branch
//                      lines + components/Environment/Scenery.jsx generate() (classic scenery, seed 2024)
//                      + world/richScenery.js buildRichScenery (rich scenery, seed 9001)
//
// Why its own double-precision geometry and ground: placement is a chain of seeded random decisions, each
// gated by "is this spot level / dry / off the yard". One decision that differs from the web shifts every
// later random number, so the inputs must be the web's doubles (Simulation/Route is float: 4 mm off).
// World/TerrainGenerator.cs draws the ground; SceneryGround is the same web function and must agree with it.
//
// Everything is in WEB coordinates (x, y, z right-handed; lat > 0 = left of the line). Only SceneryBuilder
// converts to Unity (z negated, as Core/RouteSpace does).
// Checked against the web by Tests/EditMode/SceneryWorldTests.cs (golden: web/scripts/golden/scenery.mjs).
// Do not reorder statements that call rand(): the order IS the port.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.World
{
    // =====================================================================================================
    // route JSON in double precision (JsonUtility: public fields named as the JSON keys)

    [Serializable]
    public class SceneryRouteData
    {
        public string id;
        public bool @double = true;
        public double length;
        public SrGeometry geometry;
        public SrProfilePoint[] profile;
        public SrStation[] stations;
        public SrBridge[] bridges;
        public SrTunnel[] tunnels;
        public SrLevelCrossing[] levelCrossings;
        public SrTerrain terrain;
        public SrScenery scenery;
        public SrRoad road;
        public SrJourney journey;
        public SrSignal[] signals;
        public SrExtraLine[] extraLines;

        public static SceneryRouteData Parse(string json)
        {
            var r = JsonUtility.FromJson<SceneryRouteData>(json);
            if (r.stations == null) r.stations = new SrStation[0];
            if (r.bridges == null) r.bridges = new SrBridge[0];
            if (r.tunnels == null) r.tunnels = new SrTunnel[0];
            if (r.levelCrossings == null) r.levelCrossings = new SrLevelCrossing[0];
            if (r.profile == null) r.profile = new SrProfilePoint[0];
            if (r.terrain == null) r.terrain = new SrTerrain();
            if (r.terrain.zones == null) r.terrain.zones = new SrZone[0];
            if (r.scenery == null) r.scenery = new SrScenery();
            if (r.scenery.villages == null) r.scenery.villages = new double[0];
            if (string.IsNullOrEmpty(r.scenery.biome)) r.scenery.biome = null;
            return r;
        }

        /// <summary>web `ROAD` (null when the route has no highway; every network leg today).</summary>
        public SrRoad Road => road != null && !double.IsNaN(road.from) ? road : null;
        /// <summary>web `terrain.sea` (null when the route has no sea).</summary>
        public SrSea Sea => terrain.sea != null && !double.IsNaN(terrain.sea.level) ? terrain.sea : null;
    }

    [Serializable] public class SrGeometry { public double length; public SrSegment[] segments; }
    [Serializable] public class SrSegment { public double length, curvature, startS, x0, z0, h0; }
    [Serializable] public class SrProfilePoint { public double s, z; }
    [Serializable] public class SrTrack { public string id; public double offset; }
    [Serializable] public class SrLayout { public SrTrack[] tracks; }
    [Serializable] public class SrJunction { public string[] toward; }
    [Serializable]
    public class SrStation
    {
        public string id, size, regionalScript;
        public double platformStart, platformEnd, centerS, elevation;
        public double clearLeft = double.NaN, clearRight = double.NaN;
        public SrLayout layout;
        public SrJunction junction;
        public bool HasJunction => junction != null && junction.toward != null;
    }
    [Serializable] public class SrRiver { public double level = double.NaN; public bool sandbanks; }
    [Serializable]
    public class SrBridge
    {
        public double from, to;
        public double lat = double.NaN;   // web: b.lat ?? 0
        public bool track = true;         // web: b.track !== false
        public double depth;              // viaduct ravine depth (0 = none)
        public SrRiver river;
        public bool HasRiver => river != null && !double.IsNaN(river.level);
        public double Lat => double.IsNaN(lat) ? 0 : lat;
    }
    [Serializable] public class SrTunnel { public double from, to; }
    [Serializable] public class SrLevelCrossing { public string id; public double s; public double closeAhead = 650, whistleBoard = 600; }
    [Serializable] public class SrSide { public double rel; public double abs = double.NaN; }
    [Serializable] public class SrZone { public double from, to; public double ramp = double.NaN; public SrSide left, right; }
    [Serializable] public class SrSeaZone { public double from, to; public double left = double.NaN, right = double.NaN; }
    [Serializable] public class SrSea { public double level = double.NaN, bed; public SrSeaZone[] zones; }
    [Serializable]
    public class SrTerrain
    {
        public double noise;                    // web: t.noise ?? 0
        public double baseLevel = double.NaN;   // web: t.baseLevel ?? …
        public SrZone[] zones;
        public SrSea sea;
    }
    [Serializable] public class SrScenery { public string biome; public double[] villages; }
    [Serializable] public class SrRoad { public double lateral, width; public double from = double.NaN, to; }
    [Serializable] public class SrSignal { public double s, lat; }
    [Serializable] public class SrExtraLine { public string side; public double from, to; }
    [Serializable] public class SrJourney { public double bufferStop; }

    // =====================================================================================================
    // routeMath.js: createProfile + createRoute.sample, in double, from the exported geometry

    public sealed class SceneryGeometry
    {
        public struct Sample { public double x, z, y, heading, lx, lz; }

        public readonly double length;
        readonly SrSegment[] segs;
        readonly double[] ps, pz, grades, curves;

        public SceneryGeometry(SceneryRouteData r)
        {
            segs = r.geometry.segments;
            length = r.geometry.length;
            var pts = (SrProfilePoint[])r.profile.Clone();
            // stable sort by s (the exported profile is already sorted; insertion sort keeps ties in order)
            for (int i = 1; i < pts.Length; i++)
            {
                var p = pts[i];
                int j = i - 1;
                while (j >= 0 && pts[j].s > p.s) { pts[j + 1] = pts[j]; j--; }
                pts[j + 1] = p;
            }
            int n = pts.Length;
            ps = new double[n];
            pz = new double[n];
            for (int i = 0; i < n; i++) { ps[i] = pts[i].s; pz[i] = pts[i].z; }
            grades = new double[Math.Max(0, n - 1)];
            for (int i = 0; i < n - 1; i++) grades[i] = (pz[i + 1] - pz[i]) / Math.Max(1e-6, ps[i + 1] - ps[i]);
            curves = new double[n];
            for (int i = 1; i < n - 1; i++) curves[i] = Math.Min(240, Math.Min(0.45 * (ps[i] - ps[i - 1]), 0.45 * (ps[i + 1] - ps[i])));
        }

        public SrSegment[] Segments => segs;

        double ProfileHeight(double s)
        {
            int n = ps.Length;
            if (n == 0) return 0;
            if (n == 1) return pz[0];
            if (s <= ps[0]) return pz[0];
            if (s >= ps[n - 1]) return pz[n - 1];
            for (int k = 1; k < n - 1; k++)
            {
                double L = curves[k];
                if (L > 0 && Math.Abs(s - ps[k]) < L / 2)
                {
                    double g1 = grades[k - 1], g2 = grades[k];
                    double x = s - ps[k];
                    double q = x + L / 2;
                    return pz[k] + g1 * x + (g2 - g1) * (q * q) / (2 * L);
                }
            }
            int i = 0;
            while (i < n - 2 && s >= ps[i + 1]) i++;
            return pz[i] + grades[i] * (s - ps[i]);
        }

        /// <summary>Signed curvature (1/radius) at s.</summary>
        public double CurvatureAt(double dist)
        {
            double d = Math.Min(Math.Max(dist, 0), length);
            for (int i = segs.Length - 1; i >= 0; i--) if (d >= segs[i].startS) return segs[i].curvature;
            return segs[0].curvature;
        }

        /// <summary>Gradient (rise per metre) at s, linear through each vertical curve (routeMath.js gradeAt).</summary>
        public double GradeAt(double dist)
        {
            int n = ps.Length;
            double s = Math.Min(Math.Max(dist, 0), length);
            if (n < 2 || s <= ps[0] || s >= ps[n - 1]) return 0;
            for (int k = 1; k < n - 1; k++)
            {
                double L = curves[k];
                if (L > 0 && Math.Abs(s - ps[k]) < L / 2) return grades[k - 1] + (grades[k] - grades[k - 1]) * (s - ps[k] + L / 2) / L;
            }
            int i = 0;
            while (i < n - 2 && s >= ps[i + 1]) i++;
            return grades[i];
        }

        /// <summary>Track (formation) elevation at s; s is clamped to the line.</summary>
        public double HeightAt(double s) => ProfileHeight(Math.Min(Math.Max(s, 0), length));

        public void SampleAt(double dist, out Sample o)
        {
            double d = Math.Min(Math.Max(dist, 0), length);
            SrSegment seg = segs[0];
            for (int i = segs.Length - 1; i >= 0; i--)
                if (d >= segs[i].startS) { seg = segs[i]; break; }
            double t = d - seg.startS, k = seg.curvature;
            if (k == 0)
            {
                o.x = seg.x0 + Math.Cos(seg.h0) * t;
                o.z = seg.z0 + Math.Sin(seg.h0) * t;
                o.heading = seg.h0;
            }
            else
            {
                double h = seg.h0 + k * t;
                o.x = seg.x0 + (Math.Sin(h) - Math.Sin(seg.h0)) / k;
                o.z = seg.z0 - (Math.Cos(h) - Math.Cos(seg.h0)) / k;
                o.heading = h;
            }
            o.lx = Math.Sin(o.heading);
            o.lz = -Math.Cos(o.heading);
            o.y = ProfileHeight(d);
        }
    }

    // =====================================================================================================
    // terrain.js

    public sealed class SceneryGround
    {
        public const double CORRIDOR = 1800;
        public const double ROAD_END_VEER = 420;

        public sealed class Row
        {
            public double s, ty, ramp, farL, farR, tunnelH, valley, valleyD, river, riverBed, flat, flatY, shoreL, shoreR, road;
            public bool hasRoad, onBridge, inTunnel, sandbanks;
            public int lcCount;
            public double[] lcD, lcLo, lcHi;
        }

        struct Arc { public double from, to, R; public int inner; }

        readonly SceneryRouteData r;
        readonly SceneryGeometry g;
        readonly SceneryWorld world;
        readonly double amp, noiseSeed;
        readonly double boreCrown;
        readonly double formLo, formHi;
        readonly SrSea sea;
        readonly Arc[] arcs;
        public readonly double baseLevel, roadBase;

        public SceneryGround(SceneryRouteData route, SceneryGeometry geometry, SceneryWorld w)
        {
            r = route;
            g = geometry;
            world = w;
            double L = g.length;
            noiseSeed = r.id.Length * 31 + 7;
            amp = r.terrain.noise;
            boreCrown = r.@double ? 9.4 : 8.3;
            formLo = r.@double ? -5.3 - 4.2 : -4.2;
            formHi = 4.2;
            sea = r.Sea;
            double minTrack = double.PositiveInfinity;
            for (int i = 0; i <= 4; i++) minTrack = Math.Min(minTrack, g.HeightAt(i * 0.25 * L));
            foreach (var sg in g.Segments) minTrack = Math.Min(minTrack, g.HeightAt(sg.startS));
            baseLevel = !double.IsNaN(r.terrain.baseLevel) ? r.terrain.baseLevel : sea != null ? sea.bed : minTrack - 8;
            // routes/validateRoute.js roadBaseHeight
            var road = r.Road;
            double rs = road != null ? (road.from + road.to) / 2 : r.levelCrossings.Length > 0 ? r.levelCrossings[0].s : 0;
            roadBase = g.HeightAt(rs);
            var list = new List<Arc>();
            foreach (var sg in g.Segments)
                if (sg.curvature != 0) list.Add(new Arc { from = sg.startS, to = sg.startS + sg.length, R = 1 / Math.Abs(sg.curvature), inner = sg.curvature < 0 ? 1 : -1 });
            arcs = list.ToArray();
        }

        static double Clamp(double v, double lo, double hi) => v < lo ? lo : v > hi ? hi : v;
        static double Smoothstep(double a, double b, double x)
        {
            double t = Clamp((x - a) / (b - a), 0, 1);
            return t * t * (3 - 2 * t);
        }
        static double Lerp(double a, double b, double t) => a + (b - a) * t;

        double Hash(double i, double j)
        {
            // JS: (i * 374761393 + j * 668265263 + seed * 2246822519) | 0 — exact in doubles, then ToInt32
            double sum = i * 374761393.0 + j * 668265263.0 + noiseSeed * 2246822519.0;
            int h = unchecked((int)(long)sum);
            h = unchecked((h ^ (int)((uint)h >> 13)) * 1274126177);
            return (uint)(h ^ (int)((uint)h >> 16)) / 4294967295.0;
        }

        double VNoise(double x, double y)
        {
            double xi = Math.Floor(x), yi = Math.Floor(y);
            double fx = x - xi, fy = y - yi;
            double u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
            double a = Hash(xi, yi), b = Hash(xi + 1, yi), c = Hash(xi, yi + 1), d = Hash(xi + 1, yi + 1);
            return Lerp(Lerp(a, b, u), Lerp(c, d, u), v) * 2 - 1;
        }

        double Noise(double x, double y) => 0.72 * VNoise(x / 260, y / 210) + 0.28 * VNoise(x / 110 + 17.3, y / 95 - 4.1);

        public double CorridorLimit(double s, int side)
        {
            double lim = CORRIDOR;
            for (int i = 0; i < arcs.Length; i++)
                if (arcs[i].inner == side) lim = Math.Min(lim, 0.85 * arcs[i].R + Math.Max(0, Math.Max(arcs[i].from - s, s - arcs[i].to)));
            return lim;
        }

        static double Target(SrSide side, double ty) => side != null && !double.IsNaN(side.abs) ? side.abs : ty + (side != null ? side.rel : 0);

        /// <summary>Everything that depends only on s (terrain.js row()).</summary>
        public Row RowAt(double s)
        {
            double ty = g.HeightAt(s);
            var c = new Row { s = s, ty = ty, ramp = 300, farL = ty, farR = ty, flatY = ty, shoreL = 1e9, shoreR = 1e9 };
            double wSum = 0, farL = 0, farR = 0, ramp = 0;
            foreach (var z in r.terrain.zones)
            {
                double w = Smoothstep(z.from - 200, z.from + 200, s) * (1 - Smoothstep(z.to - 200, z.to + 200, s));
                if (w <= 0) continue;
                farL += w * Target(z.left, ty);
                farR += w * Target(z.right, ty);
                ramp += w * (double.IsNaN(z.ramp) ? 300 : z.ramp);
                wSum += w;
            }
            if (wSum > 1)
            {
                farL /= wSum;
                farR /= wSum;
                ramp /= wSum;
                wSum = 1;
            }
            c.farL = farL + (1 - wSum) * ty;
            c.farR = farR + (1 - wSum) * ty;
            c.ramp = ramp + (1 - wSum) * 300;
            foreach (var tn in r.tunnels)
            {
                double full = 17 + Math.Min(28, (tn.to - tn.from) * 0.03);
                double portal = boreCrown + 4;
                double inside = Math.Min(s - tn.from, tn.to - s);
                double h;
                if (inside >= 0) h = portal + (full - portal) * Smoothstep(0, 140, inside);
                else h = portal * (1 - Smoothstep(0, 170, -inside)) + 3 * (1 - Smoothstep(0, 60, -inside));
                if (h > c.tunnelH) c.tunnelH = h;
                if (inside >= 0) c.inTunnel = true;
            }
            foreach (var b in r.bridges)
            {
                if (b.depth != 0)
                {
                    double len = b.to - b.from;
                    double f = Smoothstep(b.from - 20, b.from + len * 0.38, s) * (1 - Smoothstep(b.to - len * 0.38, b.to + 20, s));
                    if (f > c.valley)
                    {
                        c.valley = f;
                        c.valleyD = b.depth;
                    }
                }
            }
            foreach (var b in r.bridges)
            {
                if (!b.HasRiver) continue;
                double f = Smoothstep(b.from + 10, b.from + 70, s) * (1 - Smoothstep(b.to - 70, b.to - 10, s));
                if (f > c.river)
                {
                    c.river = f;
                    c.riverBed = b.river.level - (b.river.sandbanks ? 2 : 3.5);
                    c.sandbanks = b.river.sandbanks;
                }
            }
            foreach (var b in r.bridges)
                if (b.track && s > b.from - 4 && s < b.to + 4) c.onBridge = true;
            foreach (var st in r.stations)
            {
                double f = Smoothstep(st.platformStart - 700, st.platformStart - 380, s) * (1 - Smoothstep(st.platformEnd + 380, st.platformEnd + 700, s));
                if (f > c.flat)
                {
                    c.flat = f;
                    c.flatY = st.elevation;
                }
            }
            if (sea != null && sea.zones != null)
            {
                double wS = 0, sl = 0, sr = 0;
                foreach (var z in sea.zones)
                {
                    double w = Smoothstep(z.from - 150, z.from + 150, s) * (1 - Smoothstep(z.to - 150, z.to + 150, s));
                    if (w <= 0) continue;
                    sl += w * Math.Min(double.IsNaN(z.left) ? 5000 : z.left, 5000);
                    sr += w * Math.Min(double.IsNaN(z.right) ? 5000 : z.right, 5000);
                    wS += w;
                }
                if (wS > 0)
                {
                    c.shoreL = sl / Math.Max(wS, 1) + (1 - Math.Min(wS, 1)) * 5000;
                    c.shoreR = sr / Math.Max(wS, 1) + (1 - Math.Min(wS, 1)) * 5000;
                }
            }
            var road = r.Road;
            if (road != null && s > road.from - ROAD_END_VEER - 60 && s < road.to + ROAD_END_VEER + 60)
            {
                c.hasRoad = true;
                c.road = world.HighwayOffset(s);
            }
            foreach (var lc in r.levelCrossings)
            {
                if (Math.Abs(s - lc.s) < 40)
                {
                    if (c.lcD == null)
                    {
                        c.lcD = new double[r.levelCrossings.Length];
                        c.lcLo = new double[r.levelCrossings.Length];
                        c.lcHi = new double[r.levelCrossings.Length];
                    }
                    world.CrossRoadSpan(lc, out double lo, out double hi);
                    c.lcD[c.lcCount] = Math.Abs(s - lc.s);
                    c.lcLo[c.lcCount] = lo;
                    c.lcHi[c.lcCount] = hi;
                    c.lcCount++;
                }
            }
            return c;
        }

        public double NaturalAt(Row c, double lat)
        {
            double a = Math.Abs(lat);
            double far = lat >= 0 ? c.farL : c.farR;
            double h = c.ty + (far - c.ty) * Smoothstep(25, 25 + c.ramp, a);
            h += amp * Noise(c.s, lat) * Smoothstep(18, 80, a);
            if (c.tunnelH > 0)
            {
                double hill = c.ty + c.tunnelH * (1 - 0.5 * Smoothstep(90, 520, a)) + amp * 0.4 * Noise(c.s + 999, lat);
                h = Math.Max(h, hill);
            }
            if (c.valley > 0)
            {
                double f = c.valley * (1 - Smoothstep(160, 700, a));
                h = Lerp(h, Math.Min(h, c.ty - c.valleyD + a * 0.03), f);
            }
            if (c.river > 0) h = Lerp(h, Math.Min(h, c.riverBed + (c.sandbanks ? 1.6 * Math.Max(0, Noise(c.s * 2.2, lat * 1.4)) : 0)), c.river);
            if (sea != null)
            {
                double shore = lat >= 0 ? c.shoreL : c.shoreR;
                double beach = Clamp(shore * 0.35, 0, 80);
                if (shore < 20) h = sea.bed + amp * 0.3 * Noise(c.s, lat);
                else if (a > shore - beach - 1)
                {
                    if (beach > 2) h = Lerp(h, sea.level + 0.5, Smoothstep(shore - beach, shore - beach * 0.1, a));
                    h = Lerp(h, sea.bed + amp * 0.3 * Noise(c.s, lat), Smoothstep(shore, shore + Math.Max(8, beach), a));
                }
            }
            if (c.flat > 0) h = Lerp(h, c.flatY - 0.05, c.flat * (1 - Smoothstep(75, 170, a)));
            if (c.hasRoad) h = Lerp(h, roadBase - 0.05, 1 - Smoothstep(14, 40, Math.Abs(lat - c.road)));
            for (int i = 0; i < c.lcCount; i++)
                if (lat > c.lcLo[i] - 30 && lat < c.lcHi[i] + 30) h = Lerp(h, roadBase - 0.05, 1 - Smoothstep(8, 30, c.lcD[i]));
            return h;
        }

        public double GroundAt(Row c, double lat)
        {
            double n = NaturalAt(c, lat);
            if (c.inTunnel) return Math.Max(n, c.ty + boreCrown + 2.5);
            if (c.onBridge) return lat > formLo - 4 && lat < formHi + 4 ? Math.Min(n, c.ty - 3) : n;
            double d = lat > formHi ? lat - formHi : lat < formLo ? formLo - lat : 0;
            double b = c.ty - 0.05;
            if (d == 0) return b;
            return b + Clamp(n - b, -d * 0.66, d * 1.45);
        }

        /// <summary>The rendered surface (terrain.js surfaceAt).</summary>
        public double SurfaceAt(Row c, double lat)
        {
            double lim = CorridorLimit(c.s, lat >= 0 ? 1 : -1);
            double l = Clamp(lat, -lim, lim);
            double h = GroundAt(c, l);
            return h + (baseLevel - h) * Smoothstep(Math.Min(lim * 0.45, lim - 380), lim, Math.Abs(l));
        }

        public bool UnderwaterAt(Row c, double lat)
        {
            double h = NaturalAt(c, lat);
            if (sea != null && h < sea.level - 0.3) return true;
            return c.river > 0.5 && h < c.riverBed + 2.5;
        }

        /// <summary>Ground height at route coordinates (s, lat), exactly as rendered on the web.</summary>
        public double GroundY(double s, double lat) => SurfaceAt(RowAt(s), lat);
        public bool Underwater(double s, double lat) => UnderwaterAt(RowAt(s), lat);
    }

    // =====================================================================================================
    // occupancy.js

    public sealed class Occupancy
    {
        const int TB = 6;
        const int TM = (1 << TB) - 1;
        readonly double cell;
        readonly Dictionary<long, byte[]> tiles = new Dictionary<long, byte[]>();

        public Occupancy(double cell = 2) { this.cell = cell; }

        byte[] Tile(int ti, int tj, bool create)
        {
            long key = (long)ti * 100003 + tj;
            if (!tiles.TryGetValue(key, out byte[] t) && create) tiles[key] = t = new byte[1 << (2 * TB)];
            return t;
        }

        /// <summary>Mark a w (along s) × d (across) rectangle centred on (s, lat).</summary>
        public void Mark(double s, double lat, double w, double d, int level = 2, double pad = 0)
        {
            int i0 = (int)Math.Floor((s - w / 2 - pad) / cell), i1 = (int)Math.Floor((s + w / 2 + pad) / cell);
            int j0 = (int)Math.Floor((lat - d / 2 - pad) / cell), j1 = (int)Math.Floor((lat + d / 2 + pad) / cell);
            for (int i = i0; i <= i1; i++)
            {
                int ti = i >> TB, row = (i & TM) << TB;
                for (int j = j0; j <= j1;)
                {
                    int tj = j >> TB;
                    byte[] t = Tile(ti, tj, true);
                    int end = Math.Min(j1, (tj << TB) + TM);
                    for (; j <= end; j++)
                    {
                        int k = row | (j & TM);
                        if (t[k] < level) t[k] = (byte)level;
                    }
                }
            }
        }

        /// <summary>True if no cell of the rectangle (grown by pad) is marked at `level` or above.</summary>
        public bool Free(double s, double lat, double w, double d, double pad = 0, int level = 1)
        {
            int i0 = (int)Math.Floor((s - w / 2 - pad) / cell), i1 = (int)Math.Floor((s + w / 2 + pad) / cell);
            int j0 = (int)Math.Floor((lat - d / 2 - pad) / cell), j1 = (int)Math.Floor((lat + d / 2 + pad) / cell);
            for (int i = i0; i <= i1; i++)
            {
                int ti = i >> TB, row = (i & TM) << TB;
                for (int j = j0; j <= j1;)
                {
                    int tj = j >> TB;
                    byte[] t = Tile(ti, tj, false);
                    int end = Math.Min(j1, (tj << TB) + TM);
                    if (t == null)
                    {
                        if (level <= 0) return false;
                        j = end + 1;
                        continue;
                    }
                    for (; j <= end; j++) if (t[row | (j & TM)] >= level) return false;
                }
            }
            return true;
        }

        /// <summary>Level marked at a single point (0 if nothing).</summary>
        public int At(double s, double lat)
        {
            int i = (int)Math.Floor(s / cell), j = (int)Math.Floor(lat / cell);
            byte[] t = Tile(i >> TB, j >> TB, false);
            return t != null ? t[((i & TM) << TB) | (j & TM)] : 0;
        }
    }

    // =====================================================================================================
    // biomes.js (the scenery half: what grows and stands; ground colours belong to the terrain)

    public sealed class SceneryBiome
    {
        public string kit;                       // rich-scenery tables to borrow (network biomes)
        public double wRound, wTall, wPalm;      // trees: { round, tall, palm }
        public double treeDensity, fieldDensity, buildingDensity, rocks, ponds;
        public string[] fields, plaster;
        public string water;
    }

    public static class SceneryBiomes
    {
        static SceneryBiome B(string kit, double r, double t, double p, double treeD, double fieldD, string[] fields, double buildD, string[] plaster, double rocks, double ponds, string water) =>
            new SceneryBiome { kit = kit, wRound = r, wTall = t, wPalm = p, treeDensity = treeD, fieldDensity = fieldD, fields = fields, buildingDensity = buildD, plaster = plaster, rocks = rocks, ponds = ponds, water = water };

        static readonly Dictionary<string, SceneryBiome> All = new Dictionary<string, SceneryBiome>
        {
            ["plains"] = B(null, 0.62, 0.33, 0.05, 0.6, 0.7, new[] { "#d9c037", "#cfb52e", "#7aa03e", "#6b9136", "#8c6f49", "#9fad55", "#5f8a33" }, 1,
                new[] { "#f4ead2", "#f6d6c8", "#d6e6ee", "#f3e7a6", "#ececec", "#e3c39f", "#d3e2c0", "#f6dcdc", "#e9e0f0" }, 0, 0.04, "#4f7b78"),
            ["ghats"] = B(null, 0.78, 0.12, 0.1, 1.05, 0.12, new[] { "#7fb34a", "#6ea13f", "#8fbf55" }, 0.35,
                new[] { "#f1ece0", "#e8d9b5", "#d9e4ea", "#f0d6c4" }, 0.7, 0, "#4b6e66"),
            ["konkan"] = B(null, 0.42, 0.08, 0.5, 0.95, 0.4, new[] { "#8fbf4a", "#a6c95a", "#76a03c", "#9cb85a" }, 0.6,
                new[] { "#f4f0e6", "#f2d36b", "#e8e2d0", "#9fc7d6", "#e9b8a0", "#f1f1ea" }, 0.25, 0.05, "#3f6f74"),
            ["coastal"] = B(null, 0.3, 0.04, 0.66, 0.55, 0.08, new[] { "#b4b06a", "#9fa65c" }, 0.45,
                new[] { "#f6f1e2", "#e6f0f2", "#f3e2a8", "#cfe6d8", "#f4d7cf", "#bcd7ea" }, 0.05, 0, "#2f7f8c"),
            ["bengal"] = B(null, 0.45, 0.07, 0.48, 0.95, 0.75, new[] { "#8cc04c", "#a2c85a", "#c9c25a", "#79a83e", "#6c9a38" }, 1.25,
                new[] { "#e9dcc3", "#c9a27a", "#b25a40", "#f0e6d2", "#d9e3d0", "#e6cfa6" }, 0, 0.55, "#4a6f62"),
            ["ravines"] = B("plains", 0.72, 0.2, 0.08, 0.4, 0.3, new[] { "#cdb75a", "#a99a55", "#8c7a4f" }, 0.45,
                new[] { "#e6d2b0", "#d9c19c", "#efe3cc", "#c99f7c" }, 0.35, 0, "#56736a"),
            ["scrub"] = B("plains", 0.75, 0.15, 0.1, 0.45, 0.35, new[] { "#bfb05a", "#a3a25a", "#8e8a55", "#c7a95a" }, 0.55,
                new[] { "#efe6d2", "#e3d4b8", "#d8e2e6", "#f0dcc8" }, 0.65, 0.02, "#4f6f6c"),
            ["forest"] = B("ghats", 0.7, 0.28, 0.02, 1.25, 0.12, new[] { "#8fae55", "#a4b45f" }, 0.3,
                new[] { "#e8dcc0", "#d8c3a0", "#efe7d6" }, 0.35, 0.03, "#4a6a60"),
            ["blacksoil"] = B("plains", 0.7, 0.25, 0.05, 0.5, 0.85, new[] { "#3e3630", "#4a4038", "#dfe0cf", "#7f9a4a", "#5a4d42", "#c9c7a5" }, 0.7,
                new[] { "#f1e8d4", "#e2ecf0", "#f2dcc8", "#e8e8e0" }, 0.05, 0.03, "#4f6f6c"),
            ["delta"] = B("coastal", 0.42, 0.06, 0.52, 0.85, 0.85, new[] { "#8fc94c", "#a6d45a", "#79b43e", "#b9cf62" }, 0.8,
                new[] { "#f4efe2", "#f2d9a8", "#d8ecf0", "#f3d0c4", "#e5f0d8" }, 0, 0.45, "#3f7a74"),
            ["odisha"] = B("bengal", 0.45, 0.05, 0.5, 0.9, 0.75, new[] { "#8cc44c", "#a3cd5a", "#78ab3e", "#c2c65a" }, 0.85,
                new[] { "#efe6d0", "#e8c9a0", "#dce8e4", "#f2e2c8", "#c9a27a" }, 0, 0.5, "#466f64"),
            ["plateau"] = B("coastal", 0.72, 0.12, 0.16, 0.55, 0.4, new[] { "#9fb45a", "#c7b05a", "#7f9a46", "#a9643e" }, 0.6,
                new[] { "#f3ede0", "#e7d8f0", "#d8eef0", "#f2dcc0", "#f0c8c8" }, 0.9, 0.04, "#4a7470"),
        };

        /// <summary>web biomeFor(route): BIOMES[route.scenery?.biome] ?? BIOMES.plains.</summary>
        public static SceneryBiome For(string biome) => biome != null && All.TryGetValue(biome, out var b) ? b : All["plains"];
    }

    // =====================================================================================================
    // results

    /// <summary>One classic scenery item (Scenery.jsx generate()). Web coordinates.</summary>
    public sealed class ClassicItem
    {
        public double x, y, z, yaw, sx, sy, sz, r, s, lat, baseY, rad;
        public string color, kind;
        public bool isShort, big, hasYaw, hasR;
        public int floors;
        public ClassicItem building; // tanks: the house they stand on
    }

    public sealed class ClassicScenery
    {
        public readonly List<ClassicItem> roundTrees = new List<ClassicItem>(), tallTrees = new List<ClassicItem>(), palms = new List<ClassicItem>(),
            fields = new List<ClassicItem>(), ponds = new List<ClassicItem>(), buildings = new List<ClassicItem>(), tanks = new List<ClassicItem>(),
            kmPosts = new List<ClassicItem>(), rocks = new List<ClassicItem>();

        /// <summary>The lists in the golden file's order.</summary>
        public List<ClassicItem> List(string name)
        {
            switch (name)
            {
                case "roundTrees": return roundTrees;
                case "tallTrees": return tallTrees;
                case "palms": return palms;
                case "fields": return fields;
                case "ponds": return ponds;
                case "buildings": return buildings;
                case "tanks": return tanks;
                case "rocks": return rocks;
                case "kmPosts": return kmPosts;
                default: return null;
            }
        }
    }

    /// <summary>A villager (web richScenery people[] entry; person = models/people.js randomPerson).</summary>
    public sealed class SceneryPerson
    {
        public double x, y, z, yaw, phase, speed, range, scale;
        public int anim;            // 0 stand, 1 walk, 2 sit, 3 wave (people.js ANIM)
        public string kind, top, bottom, skin;
        public int sari, headLoad, bag;
    }

    /// <summary>One Kit.place() of the rich scenery: what was put where (web coordinates).</summary>
    public struct ScenerySpot
    {
        public bool near;
        public string kind;         // label only (house kind, plant, prop…); not part of the web data
        public double x, y, z, yaw;
        public int verts;           // corners the item added to its patch, counted as the web does
    }

    public sealed class SceneryPatch
    {
        public int cx, cz;          // floor(x / 600), floor(z / 600) in web coordinates
        public Kit kit;
    }

    public sealed class RichScenery
    {
        public int gangs; // track gangs placed (10d)
        public readonly List<SceneryPatch> far = new List<SceneryPatch>(), near = new List<SceneryPatch>();
        public readonly HashSet<ClassicItem> removed = new HashSet<ClassicItem>();
        public readonly List<SceneryPerson> people = new List<SceneryPerson>();
        public readonly List<ScenerySpot> spots = new List<ScenerySpot>();
    }

    // =====================================================================================================

    public sealed partial class SceneryWorld
    {
        public const double RICH_CELL = 600;
        public const double CROSS_FROM = 300, CROSS_TO = -260, CROSS_HALF_WIDTH = 3.8;
        const double YARD_TRANSITION = 260, DOWN_LINE_OFFSET = -5.3;
        const double BRANCH_RADIUS = 700, BRANCH_MAX_SLOPE = 0.3, BRANCH_LENGTH = 800;

        public readonly SceneryRouteData R;
        public readonly SceneryGeometry route;
        public readonly SceneryGround terrain;
        public readonly SceneryBiome biome;
        public readonly string biomeName;
        readonly SrRoad ROAD;
        readonly SrStation[] STATIONS;

        struct Branch { public double from, to, split, baseOff; public int dir; }
        readonly Branch[] branchLines;

        public SceneryWorld(string routeJson) : this(SceneryRouteData.Parse(routeJson)) { }

        public SceneryWorld(SceneryRouteData r)
        {
            R = r;
            route = new SceneryGeometry(r);
            ROAD = r.Road;
            STATIONS = r.stations;
            biomeName = r.scenery.biome;
            biome = SceneryBiomes.For(biomeName);
            branchLines = BuildBranches();
            terrain = new SceneryGround(r, route, this);
        }

        /// <summary>'deva' unless a station names another regional script (Scenery.jsx kitAtlas).</summary>
        public string RegionalScript
        {
            get
            {
                foreach (var st in STATIONS)
                    if (!string.IsNullOrEmpty(st.regionalScript) && st.regionalScript != "deva") return st.regionalScript;
                return "deva";
            }
        }

        // ---------------------------------------------------------------- seededRandom (world/geometry.js, mulberry32)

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

        // ---------------------------------------------------------------- junction branch lines (buildRoute.js 123–179, trackLayout.js)

        Branch[] BuildBranches()
        {
            var list = new List<Branch>();
            for (int i = 0; i < STATIONS.Length; i++)
            {
                var st = STATIONS[i];
                if (!st.HasJunction || st.layout == null || st.layout.tracks == null || st.layout.tracks.Length == 0) continue;
                int outer = 0;
                for (int k = 1; k < st.layout.tracks.Length; k++)
                    if (st.layout.tracks[k].offset < st.layout.tracks[outer].offset) outer = k;
                double stagger = outer * 70;
                double fanStart = st.platformStart - 60 - stagger - YARD_TRANSITION;
                double fanEnd = st.platformEnd + 60 + stagger + YARD_TRANSITION;
                int dir = i == 0 ? 1 : -1;
                double split = dir > 0 ? fanEnd - YARD_TRANSITION : fanStart + YARD_TRANSITION;
                double from = dir > 0 ? split : split - BRANCH_LENGTH;
                double to = dir > 0 ? split + BRANCH_LENGTH : split;
                if (from < 0 || to > R.length) continue;
                list.Add(new Branch { from = from, to = to, split = split, dir = dir, baseOff = st.layout.tracks[outer].offset });
            }
            return list.ToArray();
        }

        static double BranchOffset(double d)
        {
            if (d <= 0) return 0;
            double d1 = BRANCH_RADIUS * BRANCH_MAX_SLOPE;
            return d <= d1 ? d * d / (2 * BRANCH_RADIUS) : d1 * d1 / (2 * BRANCH_RADIUS) + (d - d1) * BRANCH_MAX_SLOPE;
        }

        // ---------------------------------------------------------------- roadLayout.js

        static double Smoothstep(double a, double b, double x)
        {
            double t = Math.Min(Math.Max((x - a) / (b - a), 0), 1);
            return t * t * (3 - 2 * t);
        }

        /// <summary>Highway centre-line offset from the track; +Infinity when the route has no highway.</summary>
        public double HighwayOffset(double s)
        {
            if (ROAD == null) return double.PositiveInfinity;
            return ROAD.lateral + 360 * (Smoothstep(ROAD.from, ROAD.from - SceneryGround.ROAD_END_VEER, s) + Smoothstep(ROAD.to, ROAD.to + SceneryGround.ROAD_END_VEER, s));
        }

        /// <summary>Lateral span [lo, hi] of a level crossing's cross road, clipped away from station platforms.</summary>
        public void CrossRoadSpan(SrLevelCrossing lc, out double lo, out double hi)
        {
            bool nearStation = false;
            foreach (var st in STATIONS)
                if (lc.s > st.platformStart - 120 && lc.s < st.platformEnd + 120) { nearStation = true; break; }
            lo = nearStation ? CROSS_TO * 0.5 : CROSS_TO;
            hi = nearStation ? CROSS_FROM * 0.5 : CROSS_FROM;
        }

        /// <summary>Clearance between a round object of `radius` at (s, lat) and the nearest road edge (+Infinity: no road).</summary>
        public double RoadClearance(double s, double lat, double radius = 0)
        {
            double best = double.PositiveInfinity;
            if (ROAD != null && s > ROAD.from - SceneryGround.ROAD_END_VEER && s < ROAD.to + SceneryGround.ROAD_END_VEER)
                best = Math.Min(best, Math.Abs(lat - HighwayOffset(s)) - ROAD.width / 2 - radius);
            foreach (var lc in R.levelCrossings)
            {
                CrossRoadSpan(lc, out double lo, out double hi);
                if (lat > lo - radius && lat < hi + radius) best = Math.Min(best, Math.Abs(s - lc.s) - CROSS_HALF_WIDTH - radius);
            }
            return best;
        }

        public bool OnRoad(double s, double lat, double radius = 0, double verge = 2.5) => RoadClearance(s, lat, radius) < verge;

        // ---------------------------------------------------------------- placement.js

        bool OnBranch(double s, double lat)
        {
            for (int i = 0; i < branchLines.Length; i++)
            {
                var l = branchLines[i];
                if (s > l.from - 10 && s < l.to + 10 && Math.Abs(lat - (l.baseOff - BranchOffset(l.dir * (s - l.split)))) < 14) return true;
            }
            return false;
        }

        public bool InStationYard(double s, double lat)
        {
            foreach (var st in STATIONS)
                if (s > st.platformStart - 450 && s < st.platformEnd + 450 && lat < (double.IsNaN(st.clearLeft) ? 55 : st.clearLeft) && lat > -(double.IsNaN(st.clearRight) ? 60 : st.clearRight)) return true;
            return branchLines.Length > 0 && OnBranch(s, lat);
        }

        /// <summary>1 inside a town (around big stations), 0.6 for halts, 0 in the country.</summary>
        public double TownAt(double s)
        {
            double t = 0;
            foreach (var st in STATIONS)
            {
                bool major = st.size == "major";
                double r = major ? 1400 : 600;
                if (Math.Abs(s - st.centerS) < r) t = Math.Max(t, major ? 1 : 0.6);
            }
            return t;
        }

        public bool OnBridgeOrPortal(double s, double lat)
        {
            foreach (var b in R.bridges)
                if (s > b.from - 30 && s < b.to + 30 && Math.Abs(lat - b.Lat) < 26) return true;
            foreach (var t in R.tunnels)
                if ((Math.Abs(s - t.from) < 40 || Math.Abs(s - t.to) < 40) && Math.Abs(lat) < 30) return true;
            return false;
        }

        public bool OverTunnelOrBridge(double s)
        {
            foreach (var t in R.tunnels)
                if (s > t.from - 60 && s < t.to + 60) return true;
            foreach (var b in R.bridges)
                if (b.track && s > b.from - 40 && s < b.to + 40) return true;
            return false;
        }

        SceneryGeometry.Sample _p;

        /// <summary>World position (web x, z) of route point (s, lat) and the yaw that lines an object up with the track.</summary>
        public void Place(double s, double lat, out double x, out double z, out double yaw)
        {
            route.SampleAt(s, out _p);
            x = _p.x + _p.lx * lat;
            z = _p.z + _p.lz * lat;
            yaw = -_p.heading;
        }

        static readonly int[] FP_I = { 0, -1, 1, -1, 1 };
        static readonly int[] FP_J = { 0, -1, -1, 1, 1 };

        /// <summary>Ground under a w (along s) × d (across) footprint; false if any corner is wet.</summary>
        public bool Footprint(double s, double lat, double w, double d, out double min, out double max)
        {
            SceneryGround.Row r0 = null, rm = null, rp = null;
            min = double.PositiveInfinity;
            max = double.NegativeInfinity;
            for (int k = 0; k < 5; k++)
            {
                int i = FP_I[k], j = FP_J[k];
                double ss = s + i * w / 2;
                double ll = lat + j * d / 2;
                SceneryGround.Row c = i == 0 ? (r0 ?? (r0 = terrain.RowAt(ss))) : i < 0 ? (rm ?? (rm = terrain.RowAt(ss))) : (rp ?? (rp = terrain.RowAt(ss)));
                if (terrain.UnderwaterAt(c, ll)) return false;
                double h = terrain.SurfaceAt(c, ll);
                min = Math.Min(min, h);
                max = Math.Max(max, h);
            }
            return true;
        }

        // ---------------------------------------------------------------- classic scenery (Scenery.jsx generate(), 30–141)

        static readonly string[] LeafTints = { "#ffffff", "#e8f5d8", "#f4ffe6", "#dbe9c8", "#fff8e0" };
        static readonly string[] RockKonkan = { "#8a4a32", "#9b5a3c", "#7a4330" };
        static readonly string[] RockBasalt = { "#5b5850", "#6a665c", "#4f4c45" };

        string PickTree(Func<double> rand)
        {
            double total = biome.wRound + biome.wTall + biome.wPalm;
            double r = rand() * total;
            if ((r -= biome.wRound) <= 0) return "round";
            if ((r -= biome.wTall) <= 0) return "tall";
            if ((r -= biome.wPalm) <= 0) return "palm";
            return "round";
        }

        public ClassicScenery GenerateClassic()
        {
            var rand = SeededRandom(2024);
            double L = route.length;
            var o = new ClassicScenery();

            // trees
            const double treeStep = 8;
            for (double s = -400; s < L + 400; s += treeStep)
            {
                double town = TownAt(s);
                for (int side = 1; side >= -1; side -= 2)
                {
                    if (rand() > biome.treeDensity * (town != 0 ? 0.4 : 0.6)) continue;
                    double lat = side * (14 + rand() * rand() * 360);
                    double ts = s + rand() * treeStep;
                    if (InStationYard(ts, lat) || OnRoad(ts, lat, 3.2) || OnBridgeOrPortal(ts, lat)) continue;
                    if (!Footprint(ts, lat, 2, 2, out double fmin, out double fmax) || fmax - fmin > 2.2) continue;
                    Place(ts, lat, out double px, out double pz, out _);
                    string kind = PickTree(rand);
                    double scale = 0.75 + rand() * 0.6;
                    var list = kind == "palm" ? o.palms : kind == "tall" ? o.tallTrees : o.roundTrees;
                    bool isShort = kind == "palm" && biomeName == "bengal" && rand() < 0.35;
                    var it = new ClassicItem { x = px, z = pz, y = fmin, hasYaw = true, hasR = true, s = ts, lat = lat, kind = kind, isShort = isShort };
                    it.yaw = rand() * Math.PI * 2;
                    it.sx = scale;
                    it.sy = scale * (isShort ? 0.35 : 0.85 + rand() * 0.3);
                    it.sz = scale;
                    it.color = LeafTints[(int)Math.Floor(rand() * LeafTints.Length)];
                    it.r = rand();
                    list.Add(it);
                }
            }

            // fields and ponds on level ground away from towns
            for (double s = -300; s < L + 300; s += 55)
            {
                if (TownAt(s) >= 1) continue;
                for (int side = 1; side >= -1; side -= 2)
                {
                    if (rand() > biome.fieldDensity) continue;
                    double w = 40 + rand() * 90;
                    double d = 30 + rand() * 80;
                    double lat = side * (24 + d / 2 + rand() * 230);
                    bool blocked = InStationYard(s, lat) || OnBridgeOrPortal(s, lat);
                    for (int i = -2; i <= 2 && !blocked; i++)
                        for (int j = -2; j <= 2 && !blocked; j++) blocked = OnRoad(s + i * w / 4, lat + j * d / 4, 0, 4);
                    if (blocked) continue;
                    if (!Footprint(s, lat, w, d, out double fmin, out double fmax) || fmax - fmin > 1.4) continue;
                    bool pond = rand() < biome.ponds;
                    Place(s, lat, out double px, out double pz, out double pyaw);
                    if (pond)
                    {
                        double r = Math.Min(w, d) * 0.35;
                        var it = new ClassicItem { x = px, z = pz, yaw = pyaw, hasYaw = true, hasR = true, y = fmax + 0.04, sx = r, sy = 1, s = s, lat = lat, rad = r };
                        it.sz = r * (0.7 + rand() * 0.5);
                        it.r = rand();
                        o.ponds.Add(it);
                    }
                    else
                    {
                        var it = new ClassicItem { x = px, z = pz, yaw = pyaw, hasYaw = true, hasR = true, y = (fmin + fmax) / 2 + 0.02, sx = w, sy = fmax - fmin + 0.12, sz = d, s = s, lat = lat };
                        it.color = biome.fields[(int)Math.Floor(rand() * biome.fields.Length)];
                        it.r = rand();
                        o.fields.Add(it);
                    }
                }
            }

            // towns around stations
            for (double s = 0; s < L; s += 13)
            {
                double town = TownAt(s);
                if (town == 0) continue;
                for (int side = 1; side >= -1; side -= 2)
                    if (rand() < 0.75 * town * biome.buildingDensity)
                    {
                        double lat = side * (26 + rand() * 280 * town);
                        AddBuilding(o, rand, s, lat, town >= 1);
                    }
            }
            // villages along the line
            foreach (double vs in R.scenery.villages)
            {
                for (int k = 0; k < 2; k++)
                {
                    int side = rand() < 0.5 ? 1 : -1;
                    double lat0 = 60 + rand() * 200;
                    int n = (int)Math.Floor((6 + Math.Floor(rand() * 10)) * Math.Min(1.4, biome.buildingDensity + 0.2) + 0.5); // Math.round
                    for (int j = 0; j < n; j++)
                    {
                        double bs = vs + (rand() - 0.5) * 160;
                        double bl = side * (lat0 + rand() * 80);
                        AddBuilding(o, rand, bs, bl, false);
                    }
                }
            }

            // boulders on hillsides
            if (biome.rocks > 0)
            {
                string[] rockCols = biomeName == "konkan" ? RockKonkan : RockBasalt;
                for (double s = 0; s < L; s += 14)
                {
                    if (rand() > biome.rocks) continue;
                    int side = rand() < 0.5 ? 1 : -1;
                    double lat = side * (10 + rand() * 260);
                    if (InStationYard(s, lat) || OnRoad(s, lat, 3) || OnBridgeOrPortal(s, lat)) continue;
                    if (!Footprint(s, lat, 3, 3, out double fmin, out _)) continue;
                    double sc = 0.8 + rand() * rand() * 4;
                    Place(s, lat, out double px, out double pz, out _);
                    var it = new ClassicItem { x = px, z = pz, y = fmin + sc * 0.3, hasYaw = true, hasR = true, s = s, lat = lat };
                    it.yaw = rand() * 6.3;
                    it.sx = sc * (0.8 + rand() * 0.6);
                    it.sy = sc * (0.5 + rand() * 0.5);
                    it.sz = sc;
                    it.color = rockCols[(int)Math.Floor(rand() * rockCols.Length)];
                    it.r = rand();
                    o.rocks.Add(it);
                }
            }

            for (double s = 1000; s < L; s += 1000)
            {
                bool skip = false;
                foreach (var t in R.tunnels) if (s > t.from - 5 && s < t.to + 5) skip = true;
                foreach (var b in R.bridges) if (b.track && s > b.from - 5 && s < b.to + 5) skip = true;
                if (skip) continue;
                Place(s, 3.4, out double px, out double pz, out double pyaw);
                o.kmPosts.Add(new ClassicItem { x = px, z = pz, yaw = pyaw, hasYaw = true, y = route.HeightAt(s) + 0.6, sx = 0.25, sy = 1.2, sz = 0.25, s = s, lat = 3.4 });
            }
            return o;
        }

        void AddBuilding(ClassicScenery o, Func<double> rand, double s, double lat, bool big)
        {
            if (InStationYard(s, lat) || OnBridgeOrPortal(s, lat)) return;
            int floors = big ? 2 + (int)Math.Floor(rand() * 4) : 1 + (int)Math.Floor(rand() * 2);
            double h = floors * 3 + 0.6;
            double w = 4 * (2 + Math.Floor(rand() * (big ? 3 : 2)));
            double d = 6 + rand() * 8;
            if (OnRoad(s, lat, Kit.Hypot(w, d) / 2, 3)) return;
            if (!Footprint(s, lat, w, d, out double fmin, out double fmax) || fmax - fmin > 2.5) return;
            Place(s, lat, out double px, out double pz, out double pyaw);
            double baseY = fmin - 0.3;
            double hh = h + (fmax - baseY);
            var b = new ClassicItem { x = px, z = pz, yaw = pyaw, hasYaw = true, hasR = true, y = baseY + hh / 2, sx = w, sy = hh, sz = d, s = s, lat = lat, floors = floors, baseY = baseY, big = big };
            b.color = biome.plaster[(int)Math.Floor(rand() * biome.plaster.Length)];
            b.r = rand();
            o.buildings.Add(b);
            if (rand() < 0.6)
            {
                route.SampleAt(s, out _p);
                double off = (rand() - 0.5) * (w * 0.5);
                var t = new ClassicItem { x = px + Math.Cos(_p.heading) * off, y = baseY + hh + 0.75, z = pz + Math.Sin(_p.heading) * off, hasR = true, building = b, sx = 1, sy = 1, sz = 1 };
                t.r = rand();
                o.tanks.Add(t);
            }
        }

        // ---------------------------------------------------------------- rich scenery (richScenery.js)

        struct W { public string k; public double w; public W(string k, double w) { this.k = k; this.w = w; } }
        sealed class Mix { public W[] village, town; }
        sealed class TreeMix { public W[] round, palm; }

        static readonly Dictionary<string, Mix> MIX = new Dictionary<string, Mix>
        {
            ["plains"] = new Mix { village = new[] { new W("flat", 0.4), new W("brick", 0.35), new W("hut", 0.15), new W("shack", 0.1) }, town = new[] { new W("flat", 0.6), new W("brick", 0.25), new W("apartment", 0.15) } },
            ["ghats"] = new Mix { village = new[] { new W("tiled", 0.45), new W("flat", 0.35), new W("hut", 0.1), new W("brick", 0.1) }, town = new[] { new W("flat", 0.55), new W("tiled", 0.25), new W("apartment", 0.2) } },
            ["konkan"] = new Mix { village = new[] { new W("tiled", 0.65), new W("flat", 0.25), new W("hut", 0.1) }, town = new[] { new W("flat", 0.5), new W("tiled", 0.3), new W("apartment", 0.2) } },
            ["coastal"] = new Mix { village = new[] { new W("flat", 0.45), new W("hut", 0.3), new W("tiled", 0.2), new W("shack", 0.05) }, town = new[] { new W("flat", 0.7), new W("tiled", 0.15), new W("apartment", 0.15) } },
            ["bengal"] = new Mix { village = new[] { new W("brick", 0.35), new W("flat", 0.3), new W("hut", 0.3), new W("shack", 0.05) }, town = new[] { new W("flat", 0.45), new W("brick", 0.35), new W("apartment", 0.2) } },
        };
        static readonly Dictionary<string, TreeMix> TREE_MIX = new Dictionary<string, TreeMix>
        {
            ["plains"] = new TreeMix { round = new[] { new W("peepal", 0.18), new W("banyan", 0.06), new W("mango", 0.18), new W("neem", 0.18) }, palm = new W[0] },
            ["ghats"] = new TreeMix { round = new[] { new W("mango", 0.3), new W("peepal", 0.1), new W("banyan", 0.05) }, palm = new[] { new W("areca", 0.3) } },
            ["konkan"] = new TreeMix { round = new[] { new W("mango", 0.35), new W("peepal", 0.08), new W("banyan", 0.04) }, palm = new[] { new W("areca", 0.35) } },
            ["coastal"] = new TreeMix { round = new[] { new W("neem", 0.15), new W("scrub", 0.3), new W("banyan", 0.05) }, palm = new[] { new W("palmyra", 0.5) } },
            ["bengal"] = new TreeMix { round = new[] { new W("mango", 0.3), new W("peepal", 0.1), new W("banyan", 0.06), new W("bamboo", 0.15) }, palm = new W[0] },
        };
        static readonly Dictionary<string, W[]> WORSHIP = new Dictionary<string, W[]>
        {
            ["plains"] = new[] { new W("temple", 0.7), new W("mosque", 0.3) },
            ["ghats"] = new[] { new W("temple", 0.85), new W("mosque", 0.15) },
            ["konkan"] = new[] { new W("chapel", 0.5), new W("temple", 0.5) },
            ["coastal"] = new[] { new W("templeSouth", 0.6), new W("chapel", 0.2), new W("mosque", 0.2) },
            ["bengal"] = new[] { new W("temple", 0.6), new W("mosque", 0.4) },
        };
        static readonly Dictionary<string, W[]> HERD = new Dictionary<string, W[]>
        {
            ["plains"] = new[] { new W("cow", 0.5), new W("buffalo", 0.35), new W("goat", 0.15) },
            ["ghats"] = new[] { new W("cow", 0.7), new W("buffalo", 0.2), new W("goat", 0.1) },
            ["konkan"] = new[] { new W("cow", 0.7), new W("buffalo", 0.2), new W("goat", 0.1) },
            ["coastal"] = new[] { new W("goat", 0.5), new W("cow", 0.5) },
            ["bengal"] = new[] { new W("cow", 0.5), new W("buffalo", 0.3), new W("goat", 0.2) },
        };
        static readonly Dictionary<string, string[]> EXTRA = new Dictionary<string, string[]>
        {
            ["ghats"] = new[] { "bamboo", "mango" },
            ["konkan"] = new[] { "areca", "areca", "bamboo" },
            ["coastal"] = new[] { "palmyra", "scrub", "scrub" },
            ["bengal"] = new[] { "bamboo", "banana", "mango" },
            ["plains"] = new[] { "scrub", "neem", "peepal" },
        };
        static readonly Dictionary<string, string> GRASS = new Dictionary<string, string>
        {
            ["bengal"] = "#7d9a45", ["konkan"] = "#7f9b48", ["ghats"] = "#6f8f40", ["coastal"] = "#a8a067", ["plains"] = "#9a9a5a",
        };

        static string PickWeighted(Func<double> rand, W[] weights)
        {
            double total = 0;
            for (int i = 0; i < weights.Length; i++) total += weights[i].w;
            double r = rand() * total;
            for (int i = 0; i < weights.Length; i++) if ((r -= weights[i].w) <= 0) return weights[i].k;
            return weights[0].k;
        }
        static string Pick(Func<double> rand, string[] a) => a[(int)Math.Floor(rand() * a.Length)];

        // models/people.js randomPerson
        static readonly string[] SKIN = { "#8d5524", "#a0662f", "#c68642", "#7a4a26", "#b5835a", "#6b4226", "#9a6a44" };
        static readonly string[] MEN_TOP = { "#f4f1ea", "#bcd3e6", "#e8e1d0", "#3c5a8a", "#7a2e2e", "#2f6b4f", "#d9a441", "#9aa3ad", "#f2f2f2", "#c8b28a", "#5b4e7a" };
        static readonly string[] MEN_BOTTOM = { "#2b2f3a", "#4a4f5a", "#7d6a50", "#efe9dc", "#1f2a44", "#2a2a2a", "#5e5545" };
        static readonly string[] SARI = { "#c2185b", "#e65100", "#2e7d32", "#6a1b9a", "#f9a825", "#00838f", "#d84315", "#ad1457", "#1565c0", "#ef6c00" };
        static readonly string[] KAMEEZ = { "#e91e63", "#ff7043", "#26a69a", "#7e57c2", "#ffca28", "#ec407a", "#42a5f5", "#8d6e63" };
        static readonly string[] CHILD_TOP = { "#e91e63", "#ff7043", "#26a69a", "#7e57c2", "#ffca28", "#ec407a", "#42a5f5", "#8d6e63",
            "#f4f1ea", "#bcd3e6", "#e8e1d0", "#3c5a8a", "#7a2e2e", "#2f6b4f", "#d9a441", "#9aa3ad", "#f2f2f2", "#c8b28a", "#5b4e7a" };

        internal static void RandomPerson(Func<double> rand, string kind, SceneryPerson p)
        {
            string k = kind ?? (rand() < 0.08 ? "porter" : rand() < 0.12 ? "child" : rand() < 0.5 ? "woman" : "man");
            string skin = Pick(rand, SKIN);
            p.skin = skin;
            p.kind = k;
            if (k == "porter")
            {
                p.top = "#c4161c"; p.bottom = "#efe9dc"; p.headLoad = 1;
                p.scale = 0.97 + rand() * 0.06;
                return;
            }
            if (k == "woman")
            {
                bool sari = rand() < 0.6;
                string c = sari ? Pick(rand, SARI) : Pick(rand, KAMEEZ);
                p.top = c;
                p.bottom = sari ? c : rand() < 0.5 ? "#f3efe6" : Pick(rand, KAMEEZ);
                p.sari = sari ? 1 : 0;
                p.bag = rand() < 0.15 ? 1 : 0;
                p.scale = 0.92 + rand() * 0.07;
                return;
            }
            if (k == "child")
            {
                p.top = Pick(rand, CHILD_TOP);
                p.bottom = Pick(rand, MEN_BOTTOM);
                p.scale = 0.58 + rand() * 0.12;
                return;
            }
            p.kind = "man";
            p.top = Pick(rand, MEN_TOP);
            p.bottom = Pick(rand, MEN_BOTTOM);
            p.bag = rand() < 0.25 ? 1 : 0;
            p.scale = 0.97 + rand() * 0.08;
        }

        const int ANIM_STAND = 0, ANIM_WALK = 1, ANIM_SIT = 2, ANIM_WAVE = 3;

        sealed class HouseRec { public double s, lat, w, d; public string face; }
        sealed class Outskirt { public double s, lat, lat0; public int side; }

        // --- state of one BuildRich run
        Func<double> rand;
        Occupancy occ;
        RichScenery outp;
        Dictionary<long, Kit> farMap, nearMap;
        string biomeKey;
        double density;
        Kit lastKit;
        int lastN0;

        Kit KitAt(bool near, double x, double z)
        {
            var map = near ? nearMap : farMap;
            int cx = (int)Math.Floor(x / RICH_CELL), cz = (int)Math.Floor(z / RICH_CELL);
            long key = ((long)cx << 32) ^ (uint)cz;
            if (!map.TryGetValue(key, out Kit kit))
            {
                kit = new Kit();
                map[key] = kit;
                (near ? outp.near : outp.far).Add(new SceneryPatch { cx = cx, cz = cz, kit = kit });
            }
            return kit;
        }

        /// <summary>kit.place(…) with the spot logged (what the golden test compares).</summary>
        void PlaceKit(Kit kit, bool near, string kind, double x, double y, double z, double yaw)
        {
            CloseSpot();
            lastKit = kit;
            lastN0 = kit.WebVerts;
            outp.spots.Add(new ScenerySpot { near = near, kind = kind, x = x, y = y, z = z, yaw = yaw });
            kit.Place(x, y, z, yaw);
        }

        void CloseSpot()
        {
            if (lastKit == null) return;
            int i = outp.spots.Count - 1;
            var sp = outp.spots[i];
            sp.verts = lastKit.WebVerts - lastN0;
            outp.spots[i] = sp;
        }

        double Heading(double s)
        {
            route.SampleAt(s, out _p);
            return _p.heading;
        }

        /// <summary>yaw for a front (local −z) facing 'track' | 'lat+' | 'lat-' | 's+' | 's-'.</summary>
        double FaceYaw(double s, double lat, string face)
        {
            double h = Heading(s);
            string f = face == "track" ? (lat > 0 ? "lat-" : "lat+") : face;
            if (f == "lat-") return -h + Math.PI;
            if (f == "lat+") return -h;
            if (f == "s-") return -h + Math.PI / 2;
            return -h - Math.PI / 2;
        }

        static double PersonYaw(double dx, double dz) => Math.Atan2(-dz, dx);

        bool ClearOfRoads(double s, double lat, double ws, double dl, double verge = 1)
        {
            for (int k = 0; k < 5; k++)
                if (OnRoad(s + FP_I[k] * ws / 2, lat + FP_J[k] * dl / 2, 0, verge)) return false;
            return true;
        }

        /// <summary>Ground under the rectangle if something may be built there.</summary>
        bool Fits(double s, double lat, double ws, double dl, out double min, out double max, double pad = 0.8, double slope = 2.5, int level = 1, double trackClear = 14)
        {
            min = max = 0;
            double L = route.length;
            if (s < -250 || s > L + 250) return false;
            if (Math.Abs(lat) - dl / 2 < trackClear) return false;
            double nearEdge = lat - Math.Sign(lat) * (dl / 2);
            if (InStationYard(s, lat) || InStationYard(s, nearEdge) || InStationYard(s - ws / 2, nearEdge) || InStationYard(s + ws / 2, nearEdge)) return false;
            if (OnBridgeOrPortal(s, lat) || OnBridgeOrPortal(s, nearEdge)) return false;
            if (!occ.Free(s, lat, ws, dl, pad, level)) return false;
            if (!ClearOfRoads(s, lat, ws, dl)) return false;
            if (!Footprint(s, lat, ws, dl, out min, out max) || max - min > slope) return false;
            return true;
        }

        /// <summary>A house of `kind` centred at (s, lat). w = frontage, d = depth. Returns the record or null.</summary>
        HouseRec House(string kind, double s, double lat, double w, double d, int floors, string face = "track", string color = null,
            bool hasFp = false, double fpMin = 0, double fpMax = 0, bool shop = false, double pad = 0.8, double slope = 2.5, double trackClear = 14)
        {
            bool alongS = face == "s+" || face == "s-";
            double ws = alongS ? d : w;
            double dl = alongS ? w : d;
            double extra = kind == "tiled" ? 2.4 : 0; // verandah in front
            if (!hasFp && !Fits(s, lat, ws + (alongS ? extra : 0), dl + (alongS ? 0 : extra), out fpMin, out fpMax, pad, slope, 1, trackClear)) return null;
            double baseY = fpMin - 0.3;
            double plinth = fpMax - baseY;
            Place(s, lat, out double px, out double pz, out _);
            Kit kit = KitAt(false, px, pz);
            kit.seed = rand();
            PlaceKit(kit, false, kind, px, baseY, pz, FaceYaw(s, lat, face));
            var o = new HouseOpts { w = w, d = d, floors = floors, plinth = plinth, rand = rand, shop = shop };
            o.color = color ?? Pick(rand, biome.plaster);
            o.grille = rand() < 0.4;
            o.laterite = biomeKey == "konkan" && rand() < 0.3;
            o.roof = biomeKey == "bengal" || biomeKey == "coastal" ? (rand() < 0.55 ? "thatch" : "tin") : rand() < 0.4 ? "tin" : "thatch";
            SceneryHouses.Build(kind, kit, o);
            occ.Mark(s, lat, ws + (alongS ? extra : 0), dl + (alongS ? 0 : extra), 2);
            return new HouseRec { s = s, lat = lat, w = w, d = d, face = face };
        }

        int FloorsFor(string kind, bool town = false)
        {
            if (kind == "apartment") return 5 + (int)Math.Floor(rand() * 5);
            if (kind == "flat") return town ? 2 + (int)Math.Floor(rand() * 3) : 1 + (int)Math.Floor(rand() * 2);
            if (kind == "brick") return 1 + (int)Math.Floor(rand() * (town ? 3 : 2));
            if (kind == "tiled") return rand() < 0.15 ? 2 : 1;
            return 1;
        }

        /// <summary>A prop at (s, lat) built by fn(kit); level-2 occupancy of w × d. True if it was placed.</summary>
        bool Prop(bool near, string kind, double s, double lat, double w, double d, Action<Kit> fn, string face = null, bool mark = true, bool check = true, double slope = 3, double trackClear = 12)
        {
            double fmin;
            if (check)
            {
                if (!Fits(s, lat, w, d, out fmin, out _, 0.3, slope, 1, trackClear)) return false;
            }
            else
            {
                fmin = terrain.GroundY(s, lat);
            }
            Place(s, lat, out double px, out double pz, out _);
            Kit kit = KitAt(near, px, pz);
            kit.seed = rand();
            PlaceKit(kit, near, kind, px, fmin, pz, face != null ? FaceYaw(s, lat, face) : rand() * Math.PI * 2);
            fn(kit);
            if (mark) occ.Mark(s, lat, w, d, 2);
            return true;
        }

        void AddPerson(double s, double lat, string kind, int anim = ANIM_STAND, bool hasFace = false, double faceX = 0, double faceZ = 0, double speed = 0, double range = 0)
        {
            if (InStationYard(s, lat) || terrain.Underwater(s, lat) || OnRoad(s, lat, 0, 0.3)) return;
            Place(s, lat, out double px, out double pz, out _);
            double yaw;
            if (hasFace) yaw = PersonYaw(faceX, faceZ);
            else
            {
                route.SampleAt(s, out _p);
                double sg = lat == 0 ? 1 : Math.Sign(lat);
                yaw = PersonYaw(-_p.lx * sg, -_p.lz * sg) + (rand() - 0.5) * 1.2; // roughly towards the track
            }
            var p = new SceneryPerson { x = px, y = terrain.GroundY(s, lat), z = pz, yaw = yaw, anim = anim, speed = speed, range = range };
            RandomPerson(rand, kind, p);
            p.phase = rand();
            outp.people.Add(p);
        }

        void Animal(string kind, double s, double lat, Action<Kit> build)
        {
            if (terrain.Underwater(s, lat) || OnRoad(s, lat, 1, 0.5) || InStationYard(s, lat)) return;
            Place(s, lat, out double px, out double pz, out _);
            Kit kit = KitAt(true, px, pz);
            kit.seed = rand();
            PlaceKit(kit, true, kind, px, terrain.GroundY(s, lat), pz, rand() * Math.PI * 2);
            build(kit);
        }

        void HerdAnimal(string kind, double s, double lat)
        {
            string pose = rand() < 0.7 ? "graze" : rand() < 0.5 ? "stand" : "lie";
            if (kind == "cow") Animal("cow", s, lat, k => SceneryAnimals.Cow(k, Pick(rand, SceneryAnimals.COW_COLOURS), pose));
            else if (kind == "buffalo") Animal("buffalo", s, lat, k => SceneryAnimals.Buffalo(k, pose));
            else Animal("goat", s, lat, k => SceneryAnimals.Goat(k, Pick(rand, SceneryAnimals.GOAT_COLOURS), pose == "lie" ? "stand" : pose));
        }

        /// <summary>
        /// Build the rich scenery on top of the classic placement (web buildRichScenery(classic, density)).
        /// density: the quality tier's scenery density (web presets: 0.45 Low, 0.75 Medium, 1 High).
        /// </summary>
        public RichScenery BuildRich(ClassicScenery classic, double densityIn = 1) => BuildRich(classic, densityIn, RichOptions.Full);

        public RichScenery BuildRich(ClassicScenery classic, double densityIn, RichOptions opt)
        {
            rand = SeededRandom(9001);
            density = densityIn;
            biomeKey = biome.kit ?? biomeName ?? "plains";
            Mix mix = MIX.TryGetValue(biomeKey, out var mx) ? mx : MIX["plains"];
            W[] worship = WORSHIP[MIX.ContainsKey(biomeKey) ? biomeKey : "plains"];
            double L = route.length;
            occ = new Occupancy(2);
            outp = new RichScenery();
            farMap = new Dictionary<long, Kit>();
            nearMap = new Dictionary<long, Kit>();
            lastKit = null;
            var removed = outp.removed;
            var villageHouses = new List<HouseRec>();
            var shops = new List<HouseRec>();
            var T = terrain;
            bool urban = biomeKey == "plains" || biomeKey == "bengal";
            double[] villages = R.scenery.villages;

            // ---- 0. what's already there: classic fields and ponds (soft), houses (solid)
            BuildSideLines();
            MarkExtraLines();
            foreach (var f in classic.fields) occ.Mark(f.s, f.lat, f.sx, f.sz, 1);
            foreach (var pd in classic.ponds) occ.Mark(pd.s, pd.lat, pd.rad * 2.2, pd.rad * 2.2, 2);

            // ---- 1. classic houses become Indian houses where they stand
            var tankOf = new Dictionary<ClassicItem, ClassicItem>();
            foreach (var t in classic.tanks) tankOf[t.building] = t;
            foreach (var b in classic.buildings)
            {
                double town = TownAt(b.s);
                bool keepBox = b.big ? rand() < 0.3 : rand() < 0.2;
                string kind = b.big && b.floors >= 3 ? (rand() < 0.5 ? "apartment" : "flat") : PickWeighted(rand, town != 0 ? mix.town : mix.village);
                if (keepBox || b.r >= density)
                {
                    occ.Mark(b.s, b.lat, b.sx, b.sz, 2);
                    continue;
                }
                removed.Add(b);
                if (tankOf.TryGetValue(b, out var tk)) removed.Add(tk);
                double fpMin = b.baseY + 0.3, fpMax = b.baseY + 0.3 + (b.sy - b.floors * 3 - 0.6);
                bool small = kind == "hut" || kind == "shack";
                int floors = kind == "apartment" ? Math.Max(b.floors, 4) : kind == "tiled" || small ? 1 : b.floors;
                double w = small ? Math.Min(b.sx, 6) : b.sx;
                double d = small ? Math.Min(b.sz, 5) : b.sz;
                bool shop = kind == "flat" && town >= 1 && rand() < 0.3;
                House(kind, b.s, b.lat, w, d, floors, color: b.color, hasFp: true, fpMin: fpMin, fpMax: fpMax, shop: shop);
            }

            // ---- 2. railway boundary walls with painted ads near the big stations
            foreach (var st in STATIONS)
            {
                if (st.size != "major") continue;
                for (int seg = 0; seg < 2; seg++)
                {
                    double from = seg == 0 ? st.platformEnd + 455 : st.platformStart - 1500;
                    double to = seg == 0 ? st.platformEnd + 1500 : st.platformStart - 455;
                    for (int side = 1; side >= -1; side -= 2)
                    {
                        int k = 0;
                        for (double s = Math.Max(-200, from); s < Math.Min(L + 200, to);)
                        {
                            int ad = k % 9 == 4 ? (int)Math.Floor(rand() * 4) : -1;
                            double len = ad >= 0 ? 6 : 3;
                            double sc = s + len / 2;
                            k++;
                            s += len;
                            // MT1: the wall stands beyond an extra running line (and its masts) on this side
                            double lat = side * 19;
                            foreach (var l in extras)
                                if (sc > l.from && sc < l.to && Sgn(l.offset) == side) lat = side * Math.Max(Math.Abs(lat), Math.Abs(l.OffsetAt(sc)) + 6.2);
                            if (OverTunnelOrBridge(sc) || OnBridgeOrPortal(sc, lat) || OnRoad(sc, lat, len / 2, 1) || T.Underwater(sc, lat)) continue;
                            if (Math.Abs(T.GroundY(sc, lat) - T.GroundY(sc, side * 8)) > 2.5) continue; // cutting / embankment
                            Place(sc, lat, out double px, out double pz, out _);
                            Kit kit = KitAt(false, px, pz);
                            kit.seed = rand();
                            PlaceKit(kit, false, "wall", px, T.GroundY(sc, lat), pz, FaceYaw(sc, lat, "track"));
                            SceneryProps.BoundaryWall(kit, len, 2.1, ad);
                            occ.Mark(sc, lat, len, 1.2, 2);
                        }
                    }
                }
            }

            // ---- 3. towns round the big stations: streets of shops and houses, a skyline, slums
            foreach (var st in STATIONS)
            {
                if (st.size != "major") continue;
                double dens = 0.42 * density * Math.Min(1.3, biome.buildingDensity);
                for (int side = 1; side >= -1; side -= 2)
                {
                    for (int row = 0; row < 7; row++)
                    {
                        double lat = side * (34 + row * 24);
                        string face = row % 2 != 0 ? (side > 0 ? "lat+" : "lat-") : "track";
                        for (double s = st.centerS - 1150; s < st.centerS + 1150;)
                        {
                            double w = 7 + rand() * 7;
                            double d = 9 + rand() * 4;
                            if (rand() < dens)
                            {
                                string kind = PickWeighted(rand, mix.town);
                                bool shop = kind != "apartment" && kind != "tiled" && rand() < 0.3;
                                int fl = FloorsFor(kind, true);
                                var h = House(kind == "brick" && shop ? "flat" : kind, s + w / 2, lat, w, d, fl, face: face, shop: shop, pad: 0.4);
                                if (h != null && shop) shops.Add(h);
                            }
                            s += w + 0.6 + rand() * 2;
                        }
                    }
                }
                if (urban)
                {
                    for (int k = 0; k < 26 * density; k++)
                    {
                        int side = rand() < 0.5 ? 1 : -1;
                        double hs = st.centerS + (rand() - 0.5) * 2600;
                        double hl = side * (230 + rand() * 420);
                        double hw = 16 + rand() * 10;
                        double hd = 13 + rand() * 5;
                        int hf = 7 + (int)Math.Floor(rand() * 8);
                        House("apartment", hs, hl, hw, hd, hf, slope: 3);
                    }
                    // slums on railway land just outside the yard
                    for (int seg = 0; seg < 2; seg++)
                    {
                        double from = seg == 0 ? st.platformEnd + 470 : st.platformStart - 1050;
                        double to = seg == 0 ? st.platformEnd + 1050 : st.platformStart - 470;
                        for (int side = 1; side >= -1; side -= 2)
                        {
                            if (rand() < 0.35) continue;
                            double a = from + rand() * 120;
                            double b = Math.Min(to, a + 250 + rand() * 300);
                            for (int row = 0; row < 3; row++)
                            {
                                for (double s = a; s < b; s += 3.4 + rand() * 0.8)
                                {
                                    if (rand() > 0.85 * density + 0.1) continue;
                                    double sw = 2.8 + rand() * 0.8;
                                    double sd = 3 + rand() * 0.5;
                                    var h = House("shack", s, side * (22.5 + row * 4.2), sw, sd, 1, pad: 0.15, trackClear: 18, face: row % 2 != 0 ? (side > 0 ? "lat+" : "lat-") : "track");
                                    if (h != null && rand() < 0.12)
                                    {
                                        string pk = rand() < 0.5 ? "child" : "woman";
                                        int pa = rand() < 0.4 ? ANIM_WAVE : ANIM_STAND;
                                        AddPerson(s, side * (20.4 + row * 4.2), pk, pa);
                                    }
                                }
                            }
                        }
                    }
                }
                // a temple / mosque / chapel and a couple of mobile towers in each town
                for (int k = 0; k < 2; k++)
                {
                    int side = rand() < 0.5 ? 1 : -1;
                    double ws = st.centerS + (rand() - 0.5) * 2000;
                    double wl = side * (60 + rand() * 180);
                    Prop(false, "worship", ws, wl, 13, 13, kit => SceneryProps.Worship(kit, PickWeighted(rand, worship), rand), face: "track");
                    double ts = st.centerS + (rand() - 0.5) * 2200;
                    double tl = side * (80 + rand() * 300);
                    Prop(false, "mobileTower", ts, tl, 9, 6, kit => SceneryProps.MobileTower(kit, 30 + rand() * 12, rand), face: "track");
                }
            }

            // ---- 4. the highway: a ribbon of shops, dhabas and houses, with an electric line
            if (ROAD != null)
            {
                double[][] lastPole = null;
                for (double s = ROAD.from + 20; s < ROAD.to - 20;)
                {
                    double off = HighwayOffset(s);
                    int sg = Math.Sign(off) == 0 ? 1 : Math.Sign(off);
                    double town = TownAt(s);
                    bool nearVillage = false;
                    foreach (double v in villages) if (Math.Abs(v - s) < 400) { nearVillage = true; break; }
                    double w = 6 + rand() * 6;
                    double d = 7 + rand() * 4;
                    double p = (town >= 1 ? 0.8 : nearVillage || town != 0 ? 0.5 : 0.16) * density;
                    for (int sideOfRoad = 1; sideOfRoad >= -1; sideOfRoad -= 2)
                    {
                        if (rand() > p) continue;
                        double lat = off + sg * sideOfRoad * (ROAD.width / 2 + 3 + d / 2);
                        if (sideOfRoad < 0 && Math.Abs(lat) - d / 2 < 15) continue;
                        string face = sg * sideOfRoad > 0 ? "lat-" : "lat+";
                        if (rand() < 0.08)
                        {
                            Prop(false, "chaiStall", s, lat, 3, 3, kit => SceneryProps.ChaiStall(kit), face: face);
                            AddPerson(s, lat - sg * sideOfRoad * 2.2, "man", ANIM_STAND);
                            continue;
                        }
                        bool shop = rand() < (town != 0 ? 0.6 : 0.4);
                        string kind = shop ? "flat" : PickWeighted(rand, town != 0 ? mix.town : mix.village);
                        int fl = FloorsFor(kind, town >= 1);
                        var h = House(kind == "apartment" ? "flat" : kind, s + w / 2, lat, w, d, fl, face: face, shop: shop, pad: 0.5);
                        if (h != null && shop) shops.Add(h);
                    }
                    s += w + 1 + rand() * 6;
                }
                // poles on the far verge, 40 m apart, three wires
                for (double s = ROAD.from; s < ROAD.to; s += 40)
                {
                    double off = HighwayOffset(s);
                    double lat = off + (Math.Sign(off) == 0 ? 1 : Math.Sign(off)) * (ROAD.width / 2 + 1.6);
                    if (InStationYard(s, lat) || OnRoad(s, lat, 0, 0.5) || T.Underwater(s, lat))
                    {
                        lastPole = null;
                        continue;
                    }
                    lastPole = Pole(s, lat, 9, 0.6, lastPole);
                    occ.Mark(s, lat, 1, 1, 2);
                }
            }

            // ---- 5. level-crossing bazaars along the cross road
            foreach (var lc in R.levelCrossings)
            {
                if (InStationYard(lc.s, 30) && InStationYard(lc.s, -30)) continue;
                CrossRoadSpan(lc, out double lo, out double hi);
                for (int latSide = 1; latSide >= -1; latSide -= 2)
                {
                    double limit = latSide > 0 ? Math.Min(hi - 4, 140) : Math.Max(lo + 4, -140);
                    for (int sSide = 1; sSide >= -1; sSide -= 2)
                    {
                        for (double a = 17; a < Math.Abs(limit);)
                        {
                            double w = 5 + rand() * 5;
                            double d = 7 + rand() * 3;
                            double lat = latSide * (a + w / 2);
                            double s = lc.s + sSide * (CROSS_HALF_WIDTH + 2.6 + d / 2);
                            if (rand() < (a < 60 ? 0.85 : 0.5) * density)
                            {
                                bool shop = rand() < (a < 60 ? 0.7 : 0.35);
                                string kind = shop ? "flat" : PickWeighted(rand, mix.village);
                                int fl = kind == "flat" ? 1 + (int)Math.Floor(rand() * 2) : FloorsFor(kind);
                                var h = House(kind == "apartment" ? "flat" : kind, s, lat, w, d, fl, face: sSide > 0 ? "s-" : "s+", shop: shop, pad: 0.4, trackClear: 15);
                                if (h != null && shop) shops.Add(h);
                            }
                            a += w + 0.5 + rand() * 1.5;
                        }
                    }
                    // walkers on the cross road: they pace AWAY from the line and back
                    double room = Math.Abs(limit) - 45;
                    for (int k = 0; k < 2 && room > 10; k++)
                    {
                        double lat = latSide * (20 + rand() * 15);
                        route.SampleAt(lc.s, out _p);
                        double ax = _p.lx * latSide, az = _p.lz * latSide;
                        double speed = 1.1 + rand() * 0.3;
                        double range = Math.Min(room, 25 + rand() * 40);
                        AddPerson(lc.s + (k != 0 ? 1 : -1) * (CROSS_HALF_WIDTH + 0.8), lat, null, ANIM_WALK, true, ax, az, speed, range);
                    }
                }
            }

            // ---- 6. villages: lanes of houses, a place of worship, a water tank, a tower,
            //         a peepal with its shrine, hay, dung cakes, hand pumps, cots, animals
            W[] villageMix = mix.village;
            var outskirts = new List<Outskirt>();
            foreach (double vs in villages)
            {
                int side = rand() < 0.5 ? 1 : -1;
                double lat0 = side * (55 + rand() * 110);
                int lanes = 4 + (int)Math.Floor(rand() * 3);
                for (int row = 0; row < lanes; row++)
                {
                    double lat = lat0 + side * row * 22;
                    string face = row % 2 != 0 ? (side > 0 ? "lat-" : "lat+") : side > 0 ? "lat+" : "lat-";
                    for (double s = vs - 120 - rand() * 30; s < vs + 120;)
                    {
                        string kind = PickWeighted(rand, villageMix);
                        bool small = kind == "hut" || kind == "shack";
                        double w = small ? 4 + rand() * 2 : 6 + rand() * 6;
                        double d = small ? 4 + rand() : 7 + rand() * 4;
                        if (rand() < 0.85 * Math.Min(1.2, density + 0.15))
                        {
                            int fl = FloorsFor(kind);
                            var h = House(kind, s + w / 2, lat, w, d, fl, face: face, pad: 0.6);
                            if (h != null) villageHouses.Add(h);
                        }
                        s += w + 1.5 + rand() * 4;
                    }
                }
                double edge = lat0 + side * (lanes * 22 + 18);
                {
                    double ws = vs + 140 + rand() * 30;
                    Prop(false, "worship", ws, lat0 + side * 30, 13, 13, kit => SceneryProps.Worship(kit, PickWeighted(rand, worship), rand), face: "track");
                }
                if (rand() < 0.6) Prop(false, "waterTower", vs - 150, lat0 + side * 40, 10, 10, kit => SceneryProps.WaterTower(kit, rand));
                if (rand() < 0.6)
                {
                    double ts = vs + (rand() - 0.5) * 200;
                    Prop(false, "mobileTower", ts, edge + side * 20, 9, 6, kit => SceneryProps.MobileTower(kit, 28 + rand() * 12, rand), face: "track");
                }
                // the village peepal and its shrine
                double ps = vs - 135 - rand() * 20;
                double pl = lat0 + side * (10 + rand() * 30);
                if (Prop(false, "peepal", ps, pl, 10, 10, kit => SceneryPlants.Peepal(kit, rand, 1.1)))
                    Prop(false, "shrine", ps + 3.5, pl - side * 4, 2.2, 2.2, kit => SceneryProps.Shrine(kit, biomeKey == "coastal" ? "south" : "north", rand), face: "track", check: false, mark: false);
                outskirts.Add(new Outskirt { s = vs, lat = edge, side = side, lat0 = lat0 });
                // a transformer and a feeder line from the village towards the line
                Prop(false, "transformer", vs - 100, lat0 - side * 6, 3, 2, kit => SceneryProps.Transformer(kit), face: "track");
            }

            // ---- 7. hamlets: a few houses, a haystack, a tethered cow, every so often
            for (double s = 500; s < L - 400; s += 600 + rand() * 300)
            {
                bool byVillage = false;
                foreach (double v in villages) if (Math.Abs(v - s) < 450) { byVillage = true; break; }
                if (TownAt(s) > 0 || byVillage || OverTunnelOrBridge(s)) continue;
                if (rand() > 0.5 * Math.Min(1.2, biome.buildingDensity + 0.3)) continue;
                int side = rand() < 0.5 ? 1 : -1;
                double lat0 = side * (40 + rand() * 220);
                int n = 3 + (int)Math.Floor(rand() * 5 * density + 1);
                for (int k = 0; k < n; k++)
                {
                    string kind = PickWeighted(rand, villageMix);
                    bool small = kind == "hut" || kind == "shack";
                    double hs = s + (rand() - 0.5) * 70;
                    double hl = lat0 + (rand() - 0.5) * 40;
                    double hw = small ? 4 + rand() * 2 : 6 + rand() * 5;
                    double hd = small ? 4 + rand() : 7 + rand() * 3;
                    int fl = FloorsFor(kind);
                    string face = rand() < 0.6 ? "track" : side > 0 ? "lat+" : "lat-";
                    var h = House(kind, hs, hl, hw, hd, fl, face: face);
                    if (h != null) villageHouses.Add(h);
                }
                outskirts.Add(new Outskirt { s = s, lat = lat0 + side * 30, side = side, lat0 = lat0 });
            }

            // haystacks, dung stacks, bananas and bamboo on village outskirts; pumps and cots by houses
            foreach (var o in outskirts)
            {
                int nHay = biomeKey == "coastal" ? 1 : 3 + (int)Math.Floor(rand() * 4);
                for (int k = 0; k < nHay; k++)
                {
                    double ps = o.s + (rand() - 0.5) * 220;
                    double pl = o.lat + o.side * rand() * 30;
                    Prop(false, "haystack", ps, pl, 6, 6, kit => SceneryProps.Haystack(kit, rand));
                }
                if (urban || biomeKey == "ghats")
                    for (int k = 0; k < 3 + rand() * 4; k++)
                    {
                        double ps = o.s + (rand() - 0.5) * 200;
                        double pl = o.lat + o.side * (rand() - 0.3) * 30;
                        Prop(false, "dungStack", ps, pl, 3.5, 3.5, kit => SceneryProps.DungStack(kit, rand));
                    }
                if (biomeKey == "bengal" || biomeKey == "konkan" || biomeKey == "coastal")
                    for (int k = 0; k < 4 + rand() * 5; k++)
                    {
                        double ps = o.s + (rand() - 0.5) * 240;
                        double pl = o.lat0 + o.side * (rand() * 90 - 15);
                        Prop(false, "banana", ps, pl, 3, 3, kit => SceneryPlants.Banana(kit, rand, 0.9 + rand() * 0.3));
                    }
                if (biomeKey != "coastal")
                    for (int k = 0; k < 1 + rand() * 3; k++)
                    {
                        double ps = o.s + (rand() - 0.5) * 260;
                        double pl = o.lat + o.side * rand() * 40;
                        Prop(false, "bamboo", ps, pl, 8, 8, kit => SceneryPlants.Bamboo(kit, rand));
                    }
            }
            foreach (var h in villageHouses)
            {
                int fwd = h.face == "lat+" ? 1 : h.face == "lat-" ? -1 : h.lat > 0 ? -1 : 1; // front direction in lat
                double fl = h.lat + fwd * (h.d / 2 + 2.2);
                double r = rand();
                if (r < 0.1)
                {
                    double ps = h.s + (rand() - 0.5) * h.w;
                    Prop(true, "handPump", ps, fl, 2, 2, kit => SceneryProps.HandPump(kit), check: false);
                }
                else if (r < 0.28)
                {
                    double ps = h.s + (rand() - 0.5) * h.w;
                    Prop(true, "charpai", ps, fl, 2.2, 1.2, kit => SceneryProps.Charpai(kit, rand), check: false, face: "track");
                }
                if (rand() < 0.2)
                {
                    string ak = rand() < 0.6 ? "cow" : "buffalo";
                    double al = h.lat + (rand() - 0.5) * h.d;
                    HerdAnimal(ak, h.s + h.w / 2 + 2, al);
                }
                if (rand() < 0.07)
                {
                    double ds = h.s + (rand() - 0.5) * h.w;
                    Animal("dog", ds, fl + fwd * 1.5, k => SceneryAnimals.Dog(k, Pick(rand, SceneryAnimals.DOG_COLOURS), "lie"));
                }
                if (rand() < 0.22 * density)
                {
                    double ps = h.s + (rand() - 0.5) * h.w;
                    double pl = fl + fwd * rand() * 2;
                    string pk = rand() < 0.25 ? "child" : rand() < 0.55 ? "woman" : "man";
                    int pa = rand() < 0.3 ? ANIM_SIT : ANIM_STAND;
                    AddPerson(ps, pl, pk, pa);
                }
            }
            foreach (var h in shops)
            {
                int f0, f1;
                if (h.face == "lat+") { f0 = 1; f1 = 0; }
                else if (h.face == "lat-") { f0 = -1; f1 = 0; }
                else if (h.face == "s+") { f0 = 0; f1 = 1; }
                else if (h.face == "s-") { f0 = 0; f1 = -1; }
                else { f0 = h.lat > 0 ? -1 : 1; f1 = 0; }
                double fs = h.s + f1 * (h.d / 2 + 0.9);
                double fl = h.lat + f0 * (h.d / 2 + 0.9);
                if (rand() < 0.6 * density) AddPerson(fs, fl, rand() < 0.6 ? "man" : "woman", ANIM_STAND);
                if (rand() < 0.4 * density)
                {
                    double ps = fs + (rand() - 0.5) * 3;
                    AddPerson(ps, fl + f0 * 1.2, null, ANIM_STAND);
                }
                if (rand() < 0.06) Animal("dog", fs + 2, fl + f0 * 1.5, k => SceneryAnimals.Dog(k, Pick(rand, SceneryAnimals.DOG_COLOURS), rand() < 0.6 ? "lie" : "stand"));
            }

            // ---- 8. rural electric lines across the fields, mobile towers, brick kilns
            for (int k = 0; k < 2; k++)
            {
                int side = rand() < 0.5 ? 1 : -1;
                double lat = side * (70 + rand() * 150);
                double s0 = 600 + rand() * Math.Max(1, L - 2400);
                double[][] last = null;
                for (double s = s0; s < Math.Min(L - 300, s0 + 800 + rand() * 700); s += 50)
                {
                    if (!Fits(s, lat, 1.2, 1.2, out _, out _, 0, 4, 2, 8))
                    {
                        last = null;
                        continue;
                    }
                    last = Pole(s, lat, 8.5, 0.8, last);
                    occ.Mark(s, lat, 1.2, 1.2, 2);
                }
            }
            if (urban)
            {
                for (double s = 1500 + rand() * 800; s < L - 900; s += 3000 + rand() * 1600)
                {
                    if (TownAt(s) >= 1) continue;
                    int side = rand() < 0.5 ? 1 : -1;
                    for (int t = 0; t < 4; t++)
                    {
                        double lat = side * (240 + rand() * 300);
                        double ks = s + (rand() - 0.5) * 200;
                        if (Prop(false, "brickKiln", ks, lat, 92, 58, kit => SceneryProps.BrickKiln(kit, rand), face: "track", slope: 2)) break;
                    }
                }
            }
            for (double s = 900 + rand() * 600; s < L - 500; s += 2200 + rand() * 1500)
            {
                int side = rand() < 0.5 ? 1 : -1;
                double lat = side * (90 + rand() * 300);
                Prop(false, "mobileTower", s, lat, 9, 6, kit => SceneryProps.MobileTower(kit, 30 + rand() * 10, rand), face: "track", slope: 2);
            }

            // ---- 9. regional trees: convert classic ones, then fill in
            TreeMix tm = TREE_MIX.TryGetValue(biomeKey, out var tmx) ? tmx : TREE_MIX["plains"];
            foreach (var t in classic.roundTrees)
            {
                double r = rand();
                double acc = 0;
                foreach (var e in tm.round)
                {
                    acc += e.w;
                    if (r < acc)
                    {
                        Convert(t, e.k);
                        break;
                    }
                }
            }
            foreach (var t in classic.palms)
            {
                if (t.isShort)
                {
                    if (biomeKey == "bengal") Convert(t, "banana");
                    continue;
                }
                double r = rand();
                double acc = 0;
                foreach (var e in tm.palm)
                {
                    acc += e.w;
                    if (r < acc)
                    {
                        Convert(t, e.k);
                        break;
                    }
                }
            }
            // clumps of areca / palmyra / bamboo / scrub along the line
            string[] extraKinds = EXTRA.TryGetValue(biomeKey, out var ek) ? ek : new[] { "neem" };
            for (double s = -200; s < L + 200; s += 70)
            {
                if (rand() > 0.45 * density) continue;
                int side = rand() < 0.5 ? 1 : -1;
                double lat = side * (18 + rand() * rand() * 320);
                string kind = Pick(rand, extraKinds);
                int n = kind == "areca" || kind == "palmyra" ? 2 + (int)Math.Floor(rand() * 5) : 1;
                double size = kind == "bamboo" ? 8 : 4;
                for (int k = 0; k < n; k++)
                {
                    double ps = s + (rand() - 0.5) * 12 * n;
                    double pl = lat + (rand() - 0.5) * 10 * n;
                    Prop(false, kind, ps, pl, size, size, kit => SceneryPlants.Build(kind, kit, rand, 0.85 + rand() * 0.35), slope: 2.5, trackClear: 15);
                }
            }

            // ---- 10. bushes and grass by the line (near layer)
            string grassCol = GRASS.TryGetValue(biomeKey, out var gc) ? gc : "#8a9a52";
            for (double s = -100; s < L + 100; s += 5)
            {
                if (rand() > 0.55 * density || OverTunnelOrBridge(s)) continue;
                int side = rand() < 0.5 ? 1 : -1;
                double lat = side * (8.5 + rand() * rand() * 40);
                if (InStationYard(s, lat) || OnRoad(s, lat, 1, 0.5) || T.Underwater(s, lat) || occ.At(s, lat) >= 2) continue;
                Place(s, lat, out double px, out double pz, out _);
                Kit kit = KitAt(true, px, pz);
                kit.seed = rand();
                double gy = T.GroundY(s, lat);
                double yaw = rand() * 6.28;
                bool bush = rand() < 0.3;
                PlaceKit(kit, true, bush ? "bush" : "grass", px, gy, pz, yaw);
                if (bush) SceneryPlants.Bush(kit, rand, 0.7 + rand() * 0.6);
                else SceneryPlants.Grass(kit, rand, 0.8 + rand() * 0.6, grassCol);
            }

            if (opt.verge > 0) VergeGrass(opt.verge);
            LinesideProps();
            TrackGangs();
            if (opt.litter) Litter();

            // ---- 11. herds in the fields (with egrets and a herder), farmers at work, cows on the verge
            W[] herdMix = HERD.TryGetValue(biomeKey, out var hm) ? hm : HERD["plains"];
            foreach (var f in classic.fields)
            {
                if (f.r >= density) continue;
                double r = rand();
                if (r < (biomeKey == "coastal" ? 0.05 : 0.12))
                {
                    int n = 2 + (int)Math.Floor(rand() * 5);
                    string kind = PickWeighted(rand, herdMix);
                    for (int k = 0; k < n; k++)
                    {
                        string ak = rand() < 0.8 ? kind : PickWeighted(rand, herdMix);
                        double a_s = f.s + (rand() - 0.5) * f.sx * 0.7;
                        double a_l = f.lat + (rand() - 0.5) * f.sz * 0.7;
                        HerdAnimal(ak, a_s, a_l);
                    }
                    if (biomeKey != "coastal")
                        for (int k = 0; k < 2 + rand() * 4; k++)
                        {
                            double e_s = f.s + (rand() - 0.5) * f.sx * 0.7;
                            double e_l = f.lat + (rand() - 0.5) * f.sz * 0.7;
                            Animal("egret", e_s, e_l, kit => SceneryAnimals.Egret(kit));
                        }
                    if (rand() < 0.7) AddPerson(f.s + f.sx * 0.4, f.lat + (rand() - 0.5) * f.sz * 0.5, "man", ANIM_STAND);
                }
                else if (r < 0.2)
                {
                    for (int k = 0; k < 1 + rand() * 3; k++)
                    {
                        double p_s = f.s + (rand() - 0.5) * f.sx * 0.7;
                        double p_l = f.lat + (rand() - 0.5) * f.sz * 0.7;
                        AddPerson(p_s, p_l, rand() < 0.5 ? "woman" : "man", ANIM_STAND);
                    }
                }
            }
            if (ROAD != null)
            {
                for (double s = ROAD.from + 100; s < ROAD.to - 100; s += 180)
                {
                    if (rand() > 0.3) continue;
                    double off = HighwayOffset(s);
                    int sg = Math.Sign(off) == 0 ? 1 : Math.Sign(off);
                    double lat = off + sg * (rand() < 0.5 ? 1 : -1) * (ROAD.width / 2 + 1.9);
                    HerdAnimal("cow", s, lat);
                    // and somebody walking along the road
                    route.SampleAt(s, out _p);
                    double hd = _p.heading;
                    bool fwd = rand() < 0.5;
                    double dx = fwd ? Math.Cos(hd) : -Math.Cos(hd), dz = fwd ? Math.Sin(hd) : -Math.Sin(hd);
                    double speed = 1.1 + rand() * 0.3;
                    double range = 60 + rand() * 60;
                    AddPerson(s + 8, off + sg * (ROAD.width / 2 + 1.2), null, ANIM_WALK, true, dx, dz, speed, range);
                }
            }

            CabinsAndYards();

            // ---- 12. classic trees now standing inside a building are removed
            foreach (var t in classic.roundTrees) if (!removed.Contains(t) && occ.At(t.s, t.lat) >= 2) removed.Add(t);
            foreach (var t in classic.tallTrees) if (!removed.Contains(t) && occ.At(t.s, t.lat) >= 2) removed.Add(t);
            foreach (var t in classic.palms) if (!removed.Contains(t) && occ.At(t.s, t.lat) >= 2) removed.Add(t);

            if (opt.lastTreePass) LastTreePass(classic, tm);

            CloseSpot();
            lastKit = null;
            var result = outp;
            outp = null;
            occ = null;
            farMap = nearMap = null;
            rand = null;
            return result;
        }

        void Convert(ClassicItem t, string kind)
        {
            outp.removed.Add(t);
            if (t.r >= density) return;
            Kit kit = KitAt(false, t.x, t.z);
            kit.seed = rand();
            PlaceKit(kit, false, kind, t.x, t.y, t.z, t.yaw);
            SceneryPlants.Build(kind, kit, rand, kind == "banyan" ? 0.8 + rand() * 0.4 : t.sx);
        }

        /// <summary>A PSC pole at (s, lat) and three wires from the previous pole (richScenery.js sections 4 and 8).</summary>
        double[][] Pole(double s, double lat, double poleH, double sag, double[][] last)
        {
            Place(s, lat, out double px, out double pz, out _);
            double y = terrain.GroundY(s, lat);
            Kit kit = KitAt(false, px, pz);
            PlaceKit(kit, false, "pole", px, y, pz, FaceYaw(s, lat, "s+"));
            double top = SceneryProps.Psc(kit, poleH);
            double h = Heading(s);
            var ends = new double[3][];
            for (int i = 0; i < 3; i++)
            {
                double o = (i - 1) * 0.8;
                ends[i] = new[] { px + Math.Sin(h) * o, y + top, pz - Math.Cos(h) * o };
            }
            if (last != null)
            {
                Kit wk = KitAt(true, px, pz);
                PlaceKit(wk, true, "wire", 0, 0, 0, 0);
                for (int i = 0; i < 3; i++) SceneryProps.Wire(wk, last[i], ends[i], sag);
            }
            return ends;
        }
    }
}
