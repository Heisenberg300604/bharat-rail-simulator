// TerrainField — the terrain height function, a line-by-line port of web/src/game/world/terrain.js
// (createTerrain), and TerrainGrid — the pure part of web components/Environment/Terrain.jsx
// (buildRows, buildColumns, buildTerrain: positions, normals, vertex colours, portal holes).
//
// Pure C# (no scene, no GameObjects): checked against the web by Tests/EditMode/TerrainWorldTests.cs
// with shared/golden-tests/terrain.json (recorded by web/scripts/golden/terrain.mjs).
//
// Heights are in ROUTE coordinates (s along the line, lat = lateral offset, + = LEFT), exactly as on
// the web:
//   NaturalAt(row, lat)  hills/valleys per zone + noise, tunnel hills, river channels, flat station ground
//   GroundAt(row, lat)   natural ground clamped to the formation: level under the tracks, 1:0.66 cutting
//                        walls, 1:1.45 embankment slopes; untouched on bridges / in tunnels
//   SurfaceAt / GroundY  the RENDERED surface (corridor clamp on the inside of tight curves + fade to the
//                        far plane at the corridor edge). Scenery, cameras and the mesh all use this.
//
// Not ported, because no Bharat Network route has the data and RouteJson does not carry it (checked
// over all 104 exported legs): the sea (terrain.sea), viaduct ravines (bridge.depth), the highway
// (route.road), level-crossing roads, zone sides with `abs`, terrain.baseLevel, bridges with
// track:false. If the exporter ever adds them, port the matching blocks of terrain.js here.

using System;
using System.Collections.Generic;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    /// <summary>Tunnel bore (web terrain.js BORE): lateral centre c, half-width hw, wall top and crown above formation.</summary>
    public readonly struct TunnelBore
    {
        public readonly double c, hw, wall, crown;
        public TunnelBore(double c, double hw, double wall, double crown) { this.c = c; this.hw = hw; this.wall = wall; this.crown = crown; }
        public static readonly TunnelBore Single = new TunnelBore(0, 3.8, 4.6, 8.3);
        public static readonly TunnelBore Double = new TunnelBore(-2.65, 6.7, 4.4, 9.4);
    }

    /// <summary>Web terrain.js row(s): everything that depends only on s.</summary>
    public sealed class TerrainRow
    {
        public double s, ty, ramp, farL, farR, tunnelH, river, riverBed, flat, flatY;
        public bool sandbanks, onBridge, inTunnel;
    }

    public sealed class TerrainField
    {
        public const double Corridor = 1800; // terrain half-width either side of the line (m)

        public readonly Route route;
        public readonly RouteJson data;
        public readonly double length;
        public readonly double formationLo, formationHi;
        public readonly TunnelBore bore;
        public readonly double baseLevel;
        public readonly double roadBase;
        public readonly bool hasWater;
        /// <summary>Web terrain.waterLevel: the sea level, null without a sea. No network route has a sea.</summary>
        public readonly double? waterLevel = null;

        private readonly double amp;
        private readonly int noiseSeed;
        private readonly ArcInfo[] arcs;
        private readonly RouteTerrainZoneJson[] zones;
        private readonly RouteTunnelJson[] tunnels;
        private readonly RouteBridgeJson[] bridges;
        private readonly StationJson[] stations;
        private readonly TerrainRow scratch = new TerrainRow();
        private double scratchS = double.NaN;

        private struct ArcInfo { public double from, to, R; public int inner; }

        public TerrainField(RouteJson r, Route route)
        {
            data = r ?? throw new ArgumentNullException(nameof(r));
            this.route = route ?? throw new ArgumentNullException(nameof(route));
            length = route.length;
            zones = r.terrain?.zones ?? Array.Empty<RouteTerrainZoneJson>();
            tunnels = r.tunnels ?? Array.Empty<RouteTunnelJson>();
            bridges = r.bridges ?? Array.Empty<RouteBridgeJson>();
            stations = r.stations ?? Array.Empty<StationJson>();
            noiseSeed = (r.id ?? "").Length * 31 + 7;
            amp = r.terrain != null ? r.terrain.noise : 0;
            bore = r.@double ? TunnelBore.Double : TunnelBore.Single;
            formationLo = r.@double ? -5.3 - 4.2 : -4.2;
            formationHi = 4.2;

            // minTrack: lowest of 5 points along the line and every segment start
            double minTrack = double.PositiveInfinity;
            for (int i = 0; i <= 4; i++) minTrack = Math.Min(minTrack, HeightAt(i * 0.25 * length));
            var gs = route.segments;
            for (int i = 0; i < gs.Length; i++) minTrack = Math.Min(minTrack, HeightAt(gs[i].startS));
            baseLevel = minTrack - 8;                       // no sea, no terrain.baseLevel in the network export
            roadBase = HeightAt(0);                         // validateRoute.js roadBaseHeight: no road, no level crossings -> s = 0
            bool anyRiver = false;
            for (int i = 0; i < bridges.Length; i++) if (HasRiver(bridges[i])) anyRiver = true;
            hasWater = anyRiver;

            // arcs: inner side clamp so the corridor never folds over itself.
            // Radii from the route definition (doubles) when it lines up with the built geometry.
            var list = new List<ArcInfo>();
            var defs = r.segments;
            bool aligned = defs != null && defs.Length == gs.Length;
            double startS = 0;
            for (int i = 0; i < gs.Length; i++)
            {
                double len = aligned ? defs[i].length : gs[i].length;
                double from = aligned ? startS : gs[i].startS;
                if (gs[i].curvature != 0f)
                {
                    double R = aligned && defs[i].radius > 0 ? defs[i].radius : 1.0 / Math.Abs(gs[i].curvature);
                    list.Add(new ArcInfo { from = from, to = from + len, R = R, inner = gs[i].curvature < 0f ? 1 : -1 });
                }
                startS += len;
            }
            arcs = list.ToArray();
        }

        /// <summary>A bridge over water. JsonUtility makes an empty `river` object when the key is missing,
        /// so a real river is one with a level or a name (every exported bridge has one).</summary>
        public static bool HasRiver(RouteBridgeJson b)
        {
            return b != null && b.river != null && (b.river.level != 0f || !string.IsNullOrEmpty(b.river.name));
        }

        private double HeightAt(double s) { return route.HeightAt((float)s); }

        // ------------------------------------------------------------------ helpers (terrain.js l.26-56)

        public static double Clamp(double v, double lo, double hi) { return v < lo ? lo : v > hi ? hi : v; }

        public static double Smoothstep(double a, double b, double x)
        {
            double t = Clamp((x - a) / (b - a), 0, 1);
            return t * t * (3 - 2 * t);
        }

        private static double Lerp(double a, double b, double t) { return a + (b - a) * t; }

        private double Hash(double i, double j)
        {
            // JS: (i * 374761393 + j * 668265263 + seed * 2246822519) | 0 — exact in doubles, then wrapped to int32
            unchecked
            {
                long sum = (long)i * 374761393L + (long)j * 668265263L + noiseSeed * 2246822519L;
                int h = (int)sum;
                h = (h ^ (int)((uint)h >> 13)) * 1274126177;      // Math.imul
                uint u = (uint)(h ^ (int)((uint)h >> 16));
                return u / 4294967295.0;
            }
        }

        private double VNoise(double x, double y)
        {
            double xi = Math.Floor(x), yi = Math.Floor(y);
            double fx = x - xi, fy = y - yi;
            double u = fx * fx * (3 - 2 * fx);
            double v = fy * fy * (3 - 2 * fy);
            double a = Hash(xi, yi), b = Hash(xi + 1, yi), c = Hash(xi, yi + 1), d = Hash(xi + 1, yi + 1);
            return Lerp(Lerp(a, b, u), Lerp(c, d, u), v) * 2 - 1;
        }

        /// <summary>Smooth 2D value noise in −1…1 (web makeNoise).</summary>
        public double Noise(double x, double y)
        {
            return 0.72 * VNoise(x / 260, y / 210) + 0.28 * VNoise(x / 110 + 17.3, y / 95 - 4.1);
        }

        // ------------------------------------------------------------------ corridor (terrain.js l.76-82)

        /// <summary>How far the terrain may reach on one side (side +1 = left, −1 = right) before a tight curve would fold it.</summary>
        public double CorridorLimit(double s, int side)
        {
            double lim = Corridor;
            for (int i = 0; i < arcs.Length; i++)
            {
                if (arcs[i].inner != side) continue;
                double outside = Math.Max(0, Math.Max(arcs[i].from - s, s - arcs[i].to));
                lim = Math.Min(lim, 0.85 * arcs[i].R + outside);
            }
            return lim;
        }

        // ------------------------------------------------------------------ row (terrain.js l.85-170)

        /// <summary>Per-row context for s (0…length). Pass `into` to reuse an object (no allocation).</summary>
        public TerrainRow Row(double s, TerrainRow into = null)
        {
            var c = into ?? new TerrainRow();
            double ty = HeightAt(s);
            c.s = s; c.ty = ty; c.ramp = 300; c.farL = ty; c.farR = ty; c.tunnelH = 0;
            c.river = 0; c.riverBed = 0; c.sandbanks = false; c.flat = 0; c.flatY = ty; c.onBridge = false; c.inTunnel = false;

            // zones (blended with a 400 m taper)
            double wSum = 0, farL = 0, farR = 0, ramp = 0;
            for (int i = 0; i < zones.Length; i++)
            {
                var z = zones[i];
                double w = Smoothstep(z.from - 200.0, z.from + 200.0, s) * (1 - Smoothstep(z.to - 200.0, z.to + 200.0, s));
                if (w <= 0) continue;
                farL += w * (ty + (z.left != null ? z.left.rel : 0));
                farR += w * (ty + (z.right != null ? z.right.rel : 0));
                ramp += w * (z.ramp != 0f ? z.ramp : 300);   // z.ramp ?? 300 (every exported zone has one)
                wSum += w;
            }
            if (wSum > 1) { farL /= wSum; farR /= wSum; ramp /= wSum; wSum = 1; }
            c.farL = farL + (1 - wSum) * ty;
            c.farR = farR + (1 - wSum) * ty;
            c.ramp = ramp + (1 - wSum) * 300;

            // tunnel hills: low over the portals, rising to full cover inside, falling away outside
            for (int i = 0; i < tunnels.Length; i++)
            {
                var tn = tunnels[i];
                double full = 17 + Math.Min(28, ((double)tn.to - tn.from) * 0.03);
                double portal = bore.crown + 4;
                double inside = Math.Min(s - tn.from, tn.to - s);
                double h;
                if (inside >= 0) h = portal + (full - portal) * Smoothstep(0, 140, inside);
                else h = portal * (1 - Smoothstep(0, 170, -inside)) + 3 * (1 - Smoothstep(0, 60, -inside));
                if (h > c.tunnelH) c.tunnelH = h;
                if (inside >= 0) c.inTunnel = true;
            }

            // river channels
            for (int i = 0; i < bridges.Length; i++)
            {
                var b = bridges[i];
                if (HasRiver(b))
                {
                    double f = Smoothstep(b.from + 10.0, b.from + 70.0, s) * (1 - Smoothstep(b.to - 70.0, b.to - 10.0, s));
                    if (f > c.river)
                    {
                        c.river = f;
                        c.riverBed = b.river.level - (b.river.sandbanks ? 2 : 3.5);
                        c.sandbanks = b.river.sandbanks;
                    }
                }
                if (s > b.from - 4.0 && s < b.to + 4.0) c.onBridge = true; // every exported bridge carries the track
            }

            // flat ground around stations
            for (int i = 0; i < stations.Length; i++)
            {
                var st = stations[i];
                double f = Smoothstep(st.platformStart - 700.0, st.platformStart - 380.0, s) * (1 - Smoothstep(st.platformEnd + 380.0, st.platformEnd + 700.0, s));
                if (f > c.flat) { c.flat = f; c.flatY = st.elevation; }
            }
            return c;
        }

        // ------------------------------------------------------------------ heights (terrain.js l.173-226)

        /// <summary>Natural ground for a row context and lateral offset.</summary>
        public double NaturalAt(TerrainRow c, double lat)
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
            if (c.river > 0)
                h = Lerp(h, Math.Min(h, c.riverBed + (c.sandbanks ? 1.6 * Math.Max(0, Noise(c.s * 2.2, lat * 1.4)) : 0)), c.river);
            if (c.flat > 0) h = Lerp(h, c.flatY - 0.05, c.flat * (1 - Smoothstep(75, 170, a)));
            return h;
        }

        /// <summary>Ground: natural clamped to the formation.</summary>
        public double GroundAt(TerrainRow c, double lat)
        {
            double n = NaturalAt(c, lat);
            double lo = formationLo, hi = formationHi;
            if (c.inTunnel) return Math.Max(n, c.ty + bore.crown + 2.5);
            if (c.onBridge) return lat > lo - 4 && lat < hi + 4 ? Math.Min(n, c.ty - 3) : n;
            double d = lat > hi ? lat - hi : lat < lo ? lo - lat : 0;
            double b = c.ty - 0.05;
            if (d == 0) return b;
            return b + Clamp(n - b, -d * 0.66, d * 1.45);
        }

        /// <summary>The rendered surface: ground clamped to the corridor and blended into the far plane near its edge.</summary>
        public double SurfaceAt(TerrainRow c, double lat, double lim)
        {
            double l = Clamp(lat, -lim, lim);
            double h = GroundAt(c, l);
            return h + (baseLevel - h) * Smoothstep(Math.Min(lim * 0.45, lim - 380), lim, Math.Abs(l)); // a gentle slope, never a cliff
        }

        public double SurfaceAt(TerrainRow c, double lat) { return SurfaceAt(c, lat, CorridorLimit(c.s, lat >= 0 ? 1 : -1)); }

        private TerrainRow Scratch(double s)
        {
            if (s != scratchS) { Row(s, scratch); scratchS = s; }
            return scratch;
        }

        /// <summary>Ground height at route coordinates (s, lat), exactly as rendered (web terrain.groundY).
        /// Main thread only (one cached row: several lat at the same s cost one row).</summary>
        public double GroundY(double s, double lat) { return SurfaceAt(Scratch(s), lat); }

        public bool UnderwaterAt(TerrainRow c, double lat)
        {
            double h = NaturalAt(c, lat);
            return c.river > 0.5 && h < c.riverBed + 2.5;
        }

        /// <summary>Is (s, lat) under water (a river)?</summary>
        public bool Underwater(double s, double lat) { return UnderwaterAt(Scratch(s), lat); }

        /// <summary>Like route.Sample but continues straight beyond both ends of the line (web extSample). Web numbers.</summary>
        public SampleResult ExtSample(double s)
        {
            double cs = Clamp(s, 0, length);
            var o = route.Sample((float)cs);
            double over = s - cs;
            if (over != 0)
            {
                o.x += (float)(Math.Cos(o.heading) * over);
                o.z += (float)(Math.Sin(o.heading) * over);
            }
            return o;
        }
    }

    // ====================================================================== colours

    /// <summary>A colour in LINEAR light (as THREE.Color holds it); web hex strings are sRGB.</summary>
    public struct LinearRgb
    {
        public double r, g, b;
        public LinearRgb(double r, double g, double b) { this.r = r; this.g = g; this.b = b; }

        /// <summary>THREE.Color('#rrggbb'): sRGB hex to linear.</summary>
        public static LinearRgb Hex(string hex)
        {
            int v = Convert.ToInt32(hex.TrimStart('#'), 16);
            return new LinearRgb(ToLinear(((v >> 16) & 255) / 255.0), ToLinear(((v >> 8) & 255) / 255.0), ToLinear((v & 255) / 255.0));
        }

        /// <summary>three.js SRGBToLinear.</summary>
        public static double ToLinear(double c) { return c < 0.04045 ? c * 0.0773993808 : Math.Pow(c * 0.9478672986 + 0.0521327014, 2.4); }

        /// <summary>three.js LinearToSRGB.</summary>
        public static double ToSrgb(double c) { return c < 0.0031308 ? c * 12.92 : 1.055 * Math.Pow(c, 0.41666) - 0.055; }

        public LinearRgb Lerp(LinearRgb to, double t)
        {
            return new LinearRgb(r + (to.r - r) * t, g + (to.g - g) * t, b + (to.b - b) * t);
        }

        public LinearRgb Scaled(double k) { return new LinearRgb(r * k, g * k, b * k); }
    }

    /// <summary>Ground colours of a biome (web world/biomes.js BIOMES[x].ground + water).</summary>
    public sealed class GroundPalette
    {
        public LinearRgb grass, dust, rock, cut, sand, bed, far, water;

        private static GroundPalette P(string grass, string dust, string rock, string cut, string sand, string bed, string far, string water)
        {
            return new GroundPalette
            {
                grass = LinearRgb.Hex(grass), dust = LinearRgb.Hex(dust), rock = LinearRgb.Hex(rock), cut = LinearRgb.Hex(cut),
                sand = LinearRgb.Hex(sand), bed = LinearRgb.Hex(bed), far = LinearRgb.Hex(far), water = LinearRgb.Hex(water)
            };
        }

        /// <summary>web biomeFor(route): the route's biome, plains when unknown.</summary>
        public static GroundPalette For(string biome)
        {
            switch (biome)
            {
                case "ghats": return P("#5f8f3e", "#7f9150", "#57534b", "#615a50", "#8c8466", "#4d4a40", "#6c8d4c", "#4b6e66");
                case "konkan": return P("#7aa04c", "#a8603f", "#8a4a32", "#a2532f", "#d8c08f", "#6e5a45", "#86995a", "#3f6f74");
                case "coastal": return P("#a3a76a", "#d9cb9c", "#9c9280", "#bfae86", "#eadfb9", "#b8a77e", "#c4bb8c", "#2f7f8c");
                case "bengal": return P("#78a948", "#a49d64", "#7d7563", "#9a8a64", "#c9b98a", "#6f6a50", "#80a252", "#4a6f62");
                case "ravines": return P("#a59a62", "#b98f62", "#9a7452", "#a8805a", "#d1b58a", "#8a7052", "#b1a170", "#56736a");
                case "scrub": return P("#a7a066", "#bfae84", "#87807a", "#9e8f74", "#cfc09a", "#857a64", "#aaa577", "#4f6f6c");
                case "forest": return P("#6e8a44", "#8d8a5a", "#6b6458", "#7a6a52", "#a99a76", "#5c5444", "#728d4e", "#4a6a60");
                case "blacksoil": return P("#8d9a5c", "#6e6352", "#5f5a52", "#5a4e42", "#a99a7c", "#4f473d", "#8f9662", "#4f6f6c");
                case "delta": return P("#7fad4a", "#a9a070", "#8a8270", "#9a8a66", "#d1c49a", "#73694f", "#86a85a", "#3f7a74");
                case "odisha": return P("#7aab49", "#ac9f6a", "#857c66", "#a08a62", "#d2c294", "#716a4e", "#82a656", "#466f64");
                case "plateau": return P("#98a05e", "#b5764e", "#8f8a84", "#a8643e", "#cfa57c", "#7c5a44", "#9ea36c", "#4a7470");
                default: return P("#9aa865", "#c2b48a", "#8d8573", "#a8946e", "#d6c69c", "#8f8466", "#a9ad76", "#4f7b78"); // plains
            }
        }
    }

    // ====================================================================== mesh grid

    /// <summary>
    /// The terrain mesh data, as web Terrain.jsx buildTerrain makes it: one grid of rows (s) × columns (lat,
    /// left to right), positions already in UNITY world space (x, y, −web z), normals from the whole grid
    /// (no seams between chunks), vertex colours in linear light.
    /// </summary>
    public sealed class TerrainGrid
    {
        public const int ChunkRows = 40;
        public const double Extend = 1600; // terrain continues this far beyond both ends of the line

        // dense near the line (cuttings, embankments, scenery), coarser towards the horizon
        private static readonly double[] Cols =
        {
            0, 1.5, 3, 4.2, 5.6, 7.2, 9, 11.5, 14, 17, 21, 26, 32, 40, 50, 62, 76, 92, 110, 130, 152, 176, 202, 230, 262, 298, 338,
            384, 436, 496, 566, 650, 750, 870, 1010, 1180, 1380, 1590, TerrainField.Corridor
        };

        public double[] rows;      // s of every row
        public double[] cols;      // lateral offset of every column, left (+) to right (−)
        public int nr, nc;
        public float[] pos;        // nr*nc*3, Unity world space
        public float[] nrm;        // nr*nc*3, Unity world space
        public float[] col;        // nr*nc*3, linear rgb
        public float[] lats;       // nr*nc, the (corridor-clamped) lateral offset of each vertex
        public float[] tyRow;      // nr, formation height of each row
        public bool[] holeRow;     // nr, rows whose quads in front of a tunnel bore are left open
        public LinearRgb farColor;
        public float minX, maxX, minZ, maxZ; // web bounds (every 7th vertex), z in UNITY space
        public float farSize;      // side of the far plane

        public int ChunkCount { get { return (nr - 1 + ChunkRows - 1) / ChunkRows; } }

        /// <summary>Is the quad between columns j and j+1 in front of the tunnel bore?</summary>
        public bool InBore(int j, TunnelBore bore)
        {
            return cols[j] <= bore.c + bore.hw + 0.01 && cols[j + 1] >= bore.c - bore.hw - 0.01;
        }

        public static double[] BuildColumns(TerrainField T)
        {
            var set = new List<double>(Cols);
            for (int i = 0; i < Cols.Length; i++) set.Add(-Cols[i]);
            set.Add(T.formationLo);
            set.Add(T.formationHi);
            if (T.data.tunnels != null && T.data.tunnels.Length > 0)
            {
                double c = T.bore.c, hw = T.bore.hw;
                set.Add(c - hw); set.Add(c + hw); set.Add(c - hw - 1.4); set.Add(c + hw + 1.4);
            }
            set.Sort((a, b) => b.CompareTo(a)); // left (+) to right (−)
            var res = new List<double>(set.Count);
            for (int i = 0; i < set.Count; i++)
                if (i == 0 || Math.Abs(set[i] - set[i - 1]) > 0.35) res.Add(set[i]);
            return res.ToArray();
        }

        public static double[] BuildRows(TerrainField T)
        {
            double L = T.length;
            var rows = new List<double>();
            for (double s = -Extend; s < 0; s += 40) rows.Add(s);
            for (double s = 0; s <= L; s += 12) rows.Add(s);
            for (double s = L + 40; s <= L + Extend; s += 40) rows.Add(s);
            var tunnels = T.data.tunnels;
            if (tunnels != null)
                for (int i = 0; i < tunnels.Length; i++)
                {
                    rows.Add(tunnels[i].from - 0.6); rows.Add(tunnels[i].from); rows.Add(tunnels[i].to); rows.Add(tunnels[i].to + 0.6);
                }
            var bridges = T.data.bridges;
            if (bridges != null)
                for (int i = 0; i < bridges.Length; i++) { rows.Add(bridges[i].from); rows.Add(bridges[i].to); }
            rows.Sort();
            var res = new List<double>(rows.Count);
            for (int i = 0; i < rows.Count; i++)
                if (i == 0 || rows[i] - rows[i - 1] > 0.2) res.Add(rows[i]);
            return res.ToArray();
        }

        /// <summary>A river's water surface (web Terrain.jsx buildWater): a flat strip across the whole corridor.</summary>
        public struct RiverStrip
        {
            public double x, zWeb;   // centre, WEB world space (Unity z = −zWeb)
            public double level;     // water surface height
            public double heading;   // web heading of the line at the bridge centre
            public double length;    // along the line; the width is Corridor * 2
        }

        public static List<RiverStrip> RiverStrips(TerrainField T)
        {
            var list = new List<RiverStrip>();
            var bridges = T.data.bridges;
            if (bridges == null) return list;
            for (int i = 0; i < bridges.Length; i++)
            {
                var b = bridges[i];
                if (!TerrainField.HasRiver(b)) continue;
                var p = T.route.Sample((b.from + b.to) / 2f);
                list.Add(new RiverStrip { x = p.x, zWeb = p.z, level = b.river.level, heading = p.heading, length = (double)b.to - b.from + 220 });
            }
            return list;
        }

        public static TerrainGrid Build(TerrainField T, GroundPalette pal)
        {
            var g = new TerrainGrid();
            double[] rows = g.rows = BuildRows(T);
            double[] cols = g.cols = BuildColumns(T);
            int nr = g.nr = rows.Length, nc = g.nc = cols.Length;
            float[] pos = g.pos = new float[nr * nc * 3];
            float[] lats = g.lats = new float[nr * nc];
            float[] tyRow = g.tyRow = new float[nr];
            var ctx = new TerrainRow();
            for (int i = 0; i < nr; i++)
            {
                double s = rows[i];
                T.Row(TerrainField.Clamp(s, 0, T.length), ctx);
                ctx.s = s; // noise keeps varying beyond the ends
                var p = T.ExtSample(s);
                tyRow[i] = (float)ctx.ty;
                double limL = T.CorridorLimit(s, 1), limR = T.CorridorLimit(s, -1);
                for (int j = 0; j < nc; j++)
                {
                    double lim = cols[j] >= 0 ? limL : limR;
                    double lat = Math.Max(-lim, Math.Min(lim, cols[j]));
                    double h = T.SurfaceAt(ctx, lat, lim); // the same surface scenery stands on
                    int k = i * nc + j;
                    pos[k * 3] = (float)(p.x + p.lx * lat);
                    pos[k * 3 + 1] = (float)h;
                    pos[k * 3 + 2] = -(float)(p.z + p.lz * lat); // RouteSpace: Unity z = −web z
                    lats[k] = (float)lat;
                }
            }

            // normals from the whole grid (central differences) → no seams between chunks.
            // n = b × a flipped to point up; mirroring z keeps "up", so the same rule works in Unity space.
            float[] nrm = g.nrm = new float[nr * nc * 3];
            for (int i = 0; i < nr; i++)
            {
                for (int j = 0; j < nc; j++)
                {
                    int ka = (Math.Min(nr - 1, i + 1) * nc + j) * 3, kb = (Math.Max(0, i - 1) * nc + j) * 3;
                    double ax = (double)pos[ka] - pos[kb], ay = (double)pos[ka + 1] - pos[kb + 1], az = (double)pos[ka + 2] - pos[kb + 2]; // along the line
                    int kc = (i * nc + Math.Max(0, j - 1)) * 3, kd = (i * nc + Math.Min(nc - 1, j + 1)) * 3;
                    double bx = (double)pos[kc] - pos[kd], by = (double)pos[kc + 1] - pos[kd + 1], bz = (double)pos[kc + 2] - pos[kd + 2]; // towards the left
                    double nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax;
                    double len = Math.Sqrt(nx * nx + ny * ny + nz * nz);
                    if (len > 0) { nx /= len; ny /= len; nz /= len; } else { nx = 0; ny = 0; nz = 0; } // three.js normalize(): zero stays zero
                    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
                    if (double.IsNaN(ny) || double.IsInfinity(ny)) { nx = 0; ny = 1; nz = 0; }
                    int o = (i * nc + j) * 3;
                    nrm[o] = (float)nx; nrm[o + 1] = (float)ny; nrm[o + 2] = (float)nz;
                }
            }

            // vertex colours: grass/dust patches, rock on steep faces (no sea on network routes: no shore sand here)
            float[] col = g.col = new float[nr * nc * 3];
            for (int i = 0; i < nr; i++)
            {
                for (int j = 0; j < nc; j++)
                {
                    int k = i * nc + j;
                    double x = pos[k * 3], h = pos[k * 3 + 1], zWeb = -pos[k * 3 + 2];
                    double ny = nrm[k * 3 + 1];
                    double lat = lats[k];
                    double patch = 0.5 + 0.5 * Math.Sin(x * 0.0071 + Math.Cos(zWeb * 0.0053) * 2.1) * Math.Cos(zWeb * 0.0047);
                    LinearRgb c = pal.grass.Lerp(pal.dust, patch * 0.8);
                    // bare rock on cutting walls and steep hillsides near the line; grass further out
                    double steep = TerrainField.Smoothstep(0.86, 0.6, ny) * (1 - TerrainField.Smoothstep(250, 450, Math.Abs(lat)));
                    if (steep > 0) c = c.Lerp(Math.Abs(lat) < 40 && Math.Abs(h - tyRow[i]) < 25 ? pal.cut : pal.rock, steep * 0.85);
                    if (Math.Abs(lat) < 5 && Math.Abs(h - tyRow[i] + 0.05) < 0.02) c = c.Lerp(pal.dust, 0.5); // trodden cess beside the track
                    c = c.Lerp(pal.far, TerrainField.Smoothstep(900, TerrainField.Corridor, Math.Abs(lat)) * 0.8);
                    col[k * 3] = (float)c.r; col[k * 3 + 1] = (float)c.g; col[k * 3 + 2] = (float)c.b;
                }
            }
            // river beds: sand where the ground dips under the river level
            var bridges = T.data.bridges;
            if (bridges != null)
                for (int bi = 0; bi < bridges.Length; bi++)
                {
                    var br = bridges[bi];
                    if (!TerrainField.HasRiver(br)) continue;
                    double level = br.river.level;
                    for (int i = 0; i < nr; i++)
                    {
                        if (rows[i] < br.from - 120.0 || rows[i] > br.to + 120.0) continue;
                        for (int j = 0; j < nc; j++)
                        {
                            int k = i * nc + j;
                            double h = pos[k * 3 + 1];
                            double t = TerrainField.Smoothstep(level + 2.5, level + 0.4, h);
                            if (t > 0)
                            {
                                var c = new LinearRgb(col[k * 3], col[k * 3 + 1], col[k * 3 + 2]).Lerp(h < level - 0.3 ? pal.bed : pal.sand, t);
                                col[k * 3] = (float)c.r; col[k * 3 + 1] = (float)c.g; col[k * 3 + 2] = (float)c.b;
                            }
                        }
                    }
                }

            // tunnel portals: leave the ground open in front of the bore
            g.holeRow = new bool[nr];
            var tunnels = T.data.tunnels;
            if (tunnels != null)
                for (int ti = 0; ti < tunnels.Length; ti++)
                {
                    double from = tunnels[ti].from, to = tunnels[ti].to;
                    for (int i = 0; i < nr - 1; i++)
                        if ((rows[i] >= from - 0.7 && rows[i + 1] <= from + 0.01) || (rows[i] >= to - 0.01 && rows[i + 1] <= to + 0.7)) g.holeRow[i] = true;
                }

            // bounds for the far plane (the web samples every 7th vertex)
            float minX = float.PositiveInfinity, maxX = float.NegativeInfinity, minZ = float.PositiveInfinity, maxZ = float.NegativeInfinity;
            for (int k = 0; k < nr * nc; k += 7)
            {
                minX = Math.Min(minX, pos[k * 3]); maxX = Math.Max(maxX, pos[k * 3]);
                minZ = Math.Min(minZ, pos[k * 3 + 2]); maxZ = Math.Max(maxZ, pos[k * 3 + 2]);
            }
            g.minX = minX; g.maxX = maxX; g.minZ = minZ; g.maxZ = maxZ;
            g.farSize = Math.Max(maxX - minX, maxZ - minZ) + 9000;
            g.farColor = pal.far;
            return g;
        }
    }
}
