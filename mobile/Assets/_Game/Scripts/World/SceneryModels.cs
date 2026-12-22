// SceneryModels — the rich-scenery model kit, ported line by line from the web game:
//   Kit            web/src/game/world/kit.js            (merged flat-shaded mesh builder, one per 600 m patch)
//   SceneryTile    web/src/game/world/sceneryAtlas.js   (TILE ids of the scenery atlas)
//   SceneryHouses  web/src/game/world/models/houses.js
//   SceneryPlants  web/src/game/world/models/plants.js
//   SceneryAnimals web/src/game/world/models/animals.js
//   SceneryProps   web/src/game/world/models/props.js
//
// Pure C# (no UnityEngine): everything is built in WEB world coordinates (right-handed, y up) with the web's
// double arithmetic, so the same seeded random stream gives the same houses with the same corners.
// SceneryBuilder turns a finished Kit into Unity meshes (z negated there, the one mirror RouteSpace defines).
// Every random call is in the same order as the web source: do not reorder statements here.
//
// One difference in storage only: a web quad is two triangles with six corners; here it is four corners and
// two index triangles (a third less memory). `WebVerts` and the position sums still count the web's corners,
// which is what the golden test (Tests/EditMode/SceneryWorldTests.cs) compares.

using System;
using System.Collections.Generic;

namespace BharatRailSim.World
{
    /// <summary>Atlas tile ids (web sceneryAtlas.js TILE).</summary>
    public static class SceneryTile
    {
        public const int PLAIN = 0, WIN = 1, WIN_GRILLE = 2, BRICK = 3, BRICK_WIN = 4, SHUTTER = 5, SHOP = 6, MUD = 7,
            ROOF_TILES = 8, THATCH = 9, TIN = 10, TARP = 11, CONCRETE = 12, WALL = 13, HAY = 14, DUNG = 15,
            SIGN = 16, AD = 24, LEAVES = 28, STONE = 29, BARK = 30, STRIPES = 31;
        public const int SIGN_COUNT = 8, AD_COUNT = 4;
    }

    /// <summary>
    /// Builds one big static mesh out of thousands of small parts (web kit.js). Each corner carries a position,
    /// a flat normal, a colour (sRGB bytes; the shader makes it linear), a uv (texture repeats) and the atlas
    /// tile + a per-object seed (tile + 0.05 + seed × 0.9, as on the web).
    /// </summary>
    public sealed class Kit
    {
        // corners
        public float[] pos = new float[3 * 512];
        public float[] nor = new float[3 * 512];
        public float[] uvt = new float[3 * 512];   // u, v, tile + seed
        public byte[] col = new byte[4 * 512];     // r, g, b, 255 (sRGB)
        public int count;                          // corners stored
        // primitives: 3 = triangle (3 corners), 4 = quad (4 corners, triangles 0-1-2 and 0-2-3)
        public byte[] prims = new byte[256];
        public int primCount;

        /// <summary>Corners the web kit would hold (3 a triangle, 6 a quad): web kit.vertexCount.</summary>
        public int WebVerts;
        /// <summary>Sum of the web kit's corner positions (web coordinates), for the golden test.</summary>
        public double SumX, SumY, SumZ;

        public double seed = 0.5;

        /// <summary>Draw nothing (web NULL_KIT): used to spend the random numbers of an old tree builder.</summary>
        public bool mute;
        /// <summary>Colour used when a part is given color = null (computed tones, not worth a string each).</summary>
        public int rgb;
        /// <summary>A stream of its own for the thing at the current frame (web plants.js localRand).</summary>
        public Func<double> LocalRand()
        {
            unchecked
            {
                double X = Math.Floor(frame[9] * 8 + 0.5) * 73856093.0, Z = Math.Floor(frame[11] * 8 + 0.5) * 19349663.0;
                uint h = (uint)(int)(long)X ^ (uint)(int)(long)Z ^ (uint)(int)(long)(WebVerts * 83492791.0);
                return () =>
                {
                    unchecked
                    {
                        h += 0x6d2b79f5u;
                        uint t = (h ^ (h >> 15)) * (1u | h);
                        t = (t + (t ^ (t >> 7)) * (61u | t)) ^ t;
                        return (t ^ (t >> 14)) / 4294967296.0;
                    }
                };
            }
        }

        readonly List<double[]> frames = new List<double[]>();
        int depth;
        double[] frame;
        static readonly double[] Local = new double[12];

        string lastHex;
        byte lr, lg, lb;
        static readonly Dictionary<string, int> ColorCache = new Dictionary<string, int>();

        public Kit()
        {
            frames.Add(SetFrame(new double[12], 0, 0, 0, 0, 0, 0));
            frame = frames[0];
        }

        // ---- frames (kit.js setFrame / composeInto)

        static double[] SetFrame(double[] f, double x, double y, double z, double yaw, double pitch, double roll)
        {
            double cy = Math.Cos(yaw), sy = Math.Sin(yaw);
            double cp = Math.Cos(pitch), sp = Math.Sin(pitch);
            double cr = Math.Cos(roll), sr = Math.Sin(roll);
            double xr1 = cp * sr, xr2 = sp * sr;
            double yr0 = -sr, yr1 = cp * cr, yr2 = sp * cr;
            double zr0 = 0, zr1 = -sp, zr2 = cp;
            f[0] = cy * cr + sy * xr2;
            f[1] = xr1;
            f[2] = -sy * cr + cy * xr2;
            f[3] = cy * yr0 + sy * yr2;
            f[4] = yr1;
            f[5] = -sy * yr0 + cy * yr2;
            f[6] = cy * zr0 + sy * zr2;
            f[7] = zr1;
            f[8] = -sy * zr0 + cy * zr2;
            f[9] = x;
            f[10] = y;
            f[11] = z;
            return f;
        }

        static void ComposeInto(double[] o, double[] P, double[] C)
        {
            for (int c = 0; c < 3; c++)
            {
                double vx = C[c * 3], vy = C[c * 3 + 1], vz = C[c * 3 + 2];
                o[c * 3] = P[0] * vx + P[3] * vy + P[6] * vz;
                o[c * 3 + 1] = P[1] * vx + P[4] * vy + P[7] * vz;
                o[c * 3 + 2] = P[2] * vx + P[5] * vy + P[8] * vz;
            }
            double tx = C[9], ty = C[10], tz = C[11];
            o[9] = P[0] * tx + P[3] * ty + P[6] * tz + P[9];
            o[10] = P[1] * tx + P[4] * ty + P[7] * tz + P[10];
            o[11] = P[2] * tx + P[5] * ty + P[8] * tz + P[11];
        }

        /// <summary>Put the following parts at world (x, y, z) turned by yaw (radians about +Y).</summary>
        public Kit Place(double x, double y, double z, double yaw = 0)
        {
            depth = 0;
            frame = SetFrame(frames[0], x, y, z, yaw, 0, 0);
            return this;
        }

        /// <summary>Push a child frame (kit.js sub() before fn runs). Pair with Pop().</summary>
        public void Push(double x, double y, double z, double yaw, double pitch, double roll)
        {
            double[] parent = frame;
            int d = ++depth;
            if (frames.Count <= d) frames.Add(new double[12]);
            double[] f = frames[d];
            ComposeInto(f, parent, SetFrame(Local, x, y, z, yaw, pitch, roll));
            frame = f;
        }

        public void Pop()
        {
            depth--;
            frame = frames[depth];
        }

        // ---- storage

        void Grow(int corners)
        {
            int need = count + corners;
            if (need * 3 > pos.Length)
            {
                int cap = Math.Max(need, count * 2);
                Array.Resize(ref pos, cap * 3);
                Array.Resize(ref nor, cap * 3);
                Array.Resize(ref uvt, cap * 3);
                Array.Resize(ref col, cap * 4);
            }
            if (primCount + 1 > prims.Length) Array.Resize(ref prims, prims.Length * 2);
        }

        void SetColor(string hex)
        {
            if (hex == null)
            {
                lastHex = null;
                lr = (byte)(this.rgb >> 16);
                lg = (byte)(this.rgb >> 8);
                lb = (byte)this.rgb;
                return;
            }
            if ((object)hex == (object)lastHex) return;
            lastHex = hex;
            if (!ColorCache.TryGetValue(hex, out int rgb))
            {
                rgb = ParseHex(hex);
                ColorCache[hex] = rgb;
            }
            lr = (byte)(rgb >> 16);
            lg = (byte)(rgb >> 8);
            lb = (byte)rgb;
        }

        /// <summary>'#rrggbb' or '#rgb' → 0xRRGGBB.</summary>
        public static int ParseHex(string hex)
        {
            int v = 0;
            if (hex.Length == 4)
            {
                for (int i = 1; i < 4; i++)
                {
                    int h = HexDigit(hex[i]);
                    v = (v << 8) | (h * 17);
                }
                return v;
            }
            for (int i = 1; i < 7; i++) v = (v << 4) | HexDigit(hex[i]);
            return v;
        }

        static int HexDigit(char c) => c <= '9' ? c - '0' : (c | 0x20) - 'a' + 10;

        void Corner(int k, double lx, double ly, double lz, float u, float v, float tv)
        {
            double[] m = frame;
            int o = k * 3;
            pos[o] = (float)(m[0] * lx + m[3] * ly + m[6] * lz + m[9]);
            pos[o + 1] = (float)(m[1] * lx + m[4] * ly + m[7] * lz + m[10]);
            pos[o + 2] = (float)(m[2] * lx + m[5] * ly + m[8] * lz + m[11]);
            uvt[o] = u;
            uvt[o + 1] = v;
            uvt[o + 2] = tv;
            int c = k * 4;
            col[c] = lr;
            col[c + 1] = lg;
            col[c + 2] = lb;
            col[c + 3] = 255;
        }

        /// <summary>Flat normal of corners k, k+1, k+2 (from the stored float corners, as kit.js), written to n corners.</summary>
        void Normal(int k, int n)
        {
            int o = k * 3;
            float ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
            float vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
            double nx = (double)uy * vz - (double)uz * vy, ny = (double)uz * vx - (double)ux * vz, nz = (double)ux * vy - (double)uy * vx;
            double l = Math.Sqrt(nx * nx + ny * ny + nz * nz);
            if (l == 0) l = 1;
            float fx = (float)(nx / l), fy = (float)(ny / l), fz = (float)(nz / l);
            for (int i = 0; i < n; i++)
            {
                nor[o + i * 3] = fx;
                nor[o + i * 3 + 1] = fy;
                nor[o + i * 3 + 2] = fz;
            }
        }

        void TriRaw(double ax, double ay, double az, double bx, double by, double bz, double cx, double cy, double cz,
            string color, int tile, bool hasUv, double u0, double v0, double u1, double v1, double u2, double v2)
        {
            if (mute) return;
            Grow(3);
            SetColor(color);
            float tv = (float)(tile + 0.05 + seed * 0.9);
            int k = count;
            if (hasUv)
            {
                Corner(k, ax, ay, az, (float)u0, (float)v0, tv);
                Corner(k + 1, bx, by, bz, (float)u1, (float)v1, tv);
                Corner(k + 2, cx, cy, cz, (float)u2, (float)v2, tv);
            }
            else
            {
                Corner(k, ax, ay, az, 0.5f, 0.5f, tv);
                Corner(k + 1, bx, by, bz, 0.5f, 0.5f, tv);
                Corner(k + 2, cx, cy, cz, 0.5f, 0.5f, tv);
            }
            Normal(k, 3);
            int o = k * 3;
            SumX += (double)pos[o] + pos[o + 3] + pos[o + 6];
            SumY += (double)pos[o + 1] + pos[o + 4] + pos[o + 7];
            SumZ += (double)pos[o + 2] + pos[o + 5] + pos[o + 8];
            count += 3;
            prims[primCount++] = 3;
            WebVerts += 3;
        }

        void QuadRaw(double x0, double y0, double z0, double x1, double y1, double z1, double x2, double y2, double z2, double x3, double y3, double z3,
            string color, int tile, double uw, double uh, double u0, double v0)
        {
            if (mute) return;
            Grow(4);
            SetColor(color);
            float tv = (float)(tile + 0.05 + seed * 0.9);
            int k = count;
            Corner(k, x0, y0, z0, (float)u0, (float)v0, tv);
            Corner(k + 1, x1, y1, z1, (float)(u0 + uw), (float)v0, tv);
            Corner(k + 2, x2, y2, z2, (float)(u0 + uw), (float)(v0 + uh), tv);
            Corner(k + 3, x3, y3, z3, (float)u0, (float)(v0 + uh), tv);
            Normal(k, 4);
            int o = k * 3;
            // the web stores p0 p1 p2 + p0 p2 p3
            SumX += 2.0 * pos[o] + pos[o + 3] + 2.0 * pos[o + 6] + pos[o + 9];
            SumY += 2.0 * pos[o + 1] + pos[o + 4] + 2.0 * pos[o + 7] + pos[o + 10];
            SumZ += 2.0 * pos[o + 2] + pos[o + 5] + 2.0 * pos[o + 8] + pos[o + 11];
            count += 4;
            prims[primCount++] = 4;
            WebVerts += 6;
        }

        // ---- parts (kit.js public API)

        /// <summary>One triangle in local coordinates (counter-clockwise seen from the front, web handedness).</summary>
        public Kit Tri(double ax, double ay, double az, double bx, double by, double bz, double cx, double cy, double cz, string color, int tile = 0)
        {
            TriRaw(ax, ay, az, bx, by, bz, cx, cy, cz, color, tile, false, 0, 0, 0, 0, 0, 0);
            return this;
        }

        /// <summary>Quad p0..p3 counter-clockwise from the front (p0 bottom-left); texture repeats uw × uh times.</summary>
        public Kit Quad(double x0, double y0, double z0, double x1, double y1, double z1, double x2, double y2, double z2, double x3, double y3, double z3,
            string color, int tile = 0, double uw = 1, double uh = 1, double u0 = 0, double v0 = 0)
        {
            QuadRaw(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, color, tile, uw, uh, u0, v0);
            return this;
        }

        static double Rep(double len, double unit) => unit != 0 ? Math.Max(len / unit, 0.0001) : 1;

        /// <summary>
        /// Axis-aligned box in the current frame (kit.js box). top / front &lt; 0 = same as tile; topColor null = color.
        /// faces: which of 'xXyYzZ' to draw (x = −x … Z = +z; default all but the bottom).
        /// </summary>
        public Kit Box(double x0, double x1, double y0, double y1, double z0, double z1, string color,
            int tile = 0, int top = -1, string topColor = null, double tw = 0, double th = 0, string faces = "xXYzZ", int front = -1)
        {
            if (top < 0) top = tile;
            if (front < 0) front = tile;
            if (topColor == null) topColor = color;
            double w = x1 - x0, h = y1 - y0, d = z1 - z0;
            double vh = Rep(h, th);
            if (faces.IndexOf('z') >= 0) QuadRaw(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, color, front, Rep(w, tw), vh, 0, 0);
            if (faces.IndexOf('Z') >= 0) QuadRaw(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, color, tile, Rep(w, tw), vh, 0, 0);
            if (faces.IndexOf('X') >= 0) QuadRaw(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, color, tile, Rep(d, tw), vh, 0, 0);
            if (faces.IndexOf('x') >= 0) QuadRaw(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, color, tile, Rep(d, tw), vh, 0, 0);
            if (faces.IndexOf('Y') >= 0) QuadRaw(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, topColor, top, tw != 0 ? Rep(w, tw) : 1, tw != 0 ? Rep(d, tw) : 1, 0, 0);
            if (faces.IndexOf('y') >= 0) QuadRaw(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, color, tile, 1, 1, 0, 0);
            return this;
        }

        /// <summary>Box by centre + size, rotated (yaw, pitch, roll) about its centre.</summary>
        public Kit OBox(double cx, double cy, double cz, double sx, double sy, double sz, double yaw, double pitch, double roll, string color)
        {
            Push(cx, cy, cz, yaw, pitch, roll);
            Box(-sx / 2, sx / 2, -sy / 2, sy / 2, -sz / 2, sz / 2, color);
            Pop();
            return this;
        }

        /// <summary>Pitched roof, ridge along local x; gable ends filled with endColor (null = open).</summary>
        public Kit Gable(double x0, double x1, double y0, double y1, double z0, double z1, string color, int tile = 0, string endColor = null, int endTile = 0, double tw = 0)
        {
            double zm = (z0 + z1) / 2;
            double slope = Hypot(zm - z0, y1 - y0);
            double uw = tw != 0 ? (x1 - x0) / tw : 1;
            double uh = tw != 0 ? slope / tw : 1;
            QuadRaw(x1, y0, z0, x0, y0, z0, x0, y1, zm, x1, y1, zm, color, tile, uw, uh, 0, 0);
            QuadRaw(x0, y0, z1, x1, y0, z1, x1, y1, zm, x0, y1, zm, color, tile, uw, uh, 0, 0);
            if (endColor != null)
            {
                Tri(x1, y0, z1, x1, y0, z0, x1, y1, zm, endColor, endTile);
                Tri(x0, y0, z0, x0, y0, z1, x0, y1, zm, endColor, endTile);
            }
            return this;
        }

        /// <summary>Hipped (four-sided) roof.</summary>
        public Kit Hip(double x0, double x1, double y0, double y1, double z0, double z1, string color, int tile = 0, double tw = 0)
        {
            double zm = (z0 + z1) / 2;
            double inset = Math.Min((x1 - x0) / 2 - 0.01, (z1 - z0) / 2);
            double rx0 = x0 + inset, rx1 = x1 - inset;
            double uw = tw != 0 ? (x1 - x0) / tw : 1;
            double uh = tw != 0 ? Hypot(zm - z0, y1 - y0) / tw : 1;
            QuadRaw(x1, y0, z0, x0, y0, z0, rx0, y1, zm, rx1, y1, zm, color, tile, uw, uh, 0, 0);
            QuadRaw(x0, y0, z1, x1, y0, z1, rx1, y1, zm, rx0, y1, zm, color, tile, uw, uh, 0, 0);
            TriRaw(x1, y0, z1, x1, y0, z0, rx1, y1, zm, color, tile, true, 0, 0, uh, 0, uh / 2, uh);
            TriRaw(x0, y0, z0, x0, y0, z1, rx0, y1, zm, color, tile, true, 0, 0, uh, 0, uh / 2, uh);
            return this;
        }

        /// <summary>Mono-pitch (lean-to) sheet from front edge (z0, y0) up to back edge (z1, y1).</summary>
        public Kit Slope(double x0, double x1, double z0, double y0, double z1, double y1, string color, int tile = 0, double tw = 0)
        {
            double uw = tw != 0 ? (x1 - x0) / tw : 1;
            double uh = tw != 0 ? Hypot(z1 - z0, y1 - y0) / tw : 1;
            QuadRaw(x1, y0, z0, x0, y0, z0, x0, y1, z1, x1, y1, z1, color, tile, uw, uh, 0, 0);
            return this;
        }

        /// <summary>
        /// A unit shape ('cyl:8', 'tube:8', 'cone:6', 'ico', 'dome:8', 'sphere:8'; tables in SceneryShapes.cs)
        /// scaled, rotated, at (x, y, z) in the current frame. jitter &gt; 0 roughens it, consistently per corner.
        /// </summary>
        public Kit Shape(string key, double x, double y, double z, double sx, double sy, double sz, string color,
            double yaw = 0, double pitch = 0, double roll = 0, int tile = 0, double jitter = 0, double uvScale = 1)
        {
            if (mute) return this;
            if (!SceneryShapes.TryGet(key, out float[] P, out float[] U)) throw new ArgumentException("unknown shape " + key);
            double js = seed * 97.13;
            bool hasUv = tile != 0;
            Push(x, y, z, yaw, pitch, roll);
            for (int i = 0; i < P.Length; i += 9)
            {
                double ax = P[i], ay = P[i + 1], az = P[i + 2];
                double bx = P[i + 3], by = P[i + 4], bz = P[i + 5];
                double cx = P[i + 6], cy = P[i + 7], cz = P[i + 8];
                double ja = 1, jb = 1, jc = 1;
                if (jitter != 0)
                {
                    ja = Jit(ax, ay, az, js, jitter);
                    jb = Jit(bx, by, bz, js, jitter);
                    jc = Jit(cx, cy, cz, js, jitter);
                }
                int ui = i / 3 * 2;
                TriRaw(ax * sx * ja, ay * sy * ja, az * sz * ja, bx * sx * jb, by * sy * jb, bz * sz * jb, cx * sx * jc, cy * sy * jc, cz * sz * jc,
                    color, tile, hasUv, U[ui] * uvScale, U[ui + 1] * uvScale, U[ui + 2] * uvScale, U[ui + 3] * uvScale, U[ui + 4] * uvScale, U[ui + 5] * uvScale);
            }
            Pop();
            return this;
        }

        static double Jit(double vx, double vy, double vz, double js, double jitter)
        {
            double h = Math.Sin(vx * 12.9898 + vy * 78.233 + vz * 37.719 + js) * 43758.5453;
            return 1 + (h - Math.Floor(h) - 0.5) * 2 * jitter;
        }

        /// <summary>Cylinder standing on y0 up to y1 (radius r0 at the bottom, r1 at the top).</summary>
        public Kit Cyl(double x, double y0, double z, double r0, double r1, double y1, string color, int segs = 8, int tile = 0, bool open = false)
        {
            if (mute) return this;
            if (r0 == r1) return Shape((open ? "tube:" : "cyl:") + segs, x, (y0 + y1) / 2, z, r0, y1 - y0, r0, color, tile: tile);
            int n = segs;
            double h = y1 - y0;
            bool cap = !open && r1 > 0;
            for (int i = 0; i < n; i++)
            {
                double a0 = (double)i / n * Math.PI * 2, a1 = (double)(i + 1) / n * Math.PI * 2;
                double c0 = Math.Cos(a0), s0 = Math.Sin(a0), c1 = Math.Cos(a1), s1 = Math.Sin(a1);
                QuadRaw(x + r0 * s0, y0, z + r0 * c0, x + r0 * s1, y0, z + r0 * c1, x + r1 * s1, y0 + h, z + r1 * c1, x + r1 * s0, y0 + h, z + r1 * c0, color, tile, 1, 1, 0, 0);
                if (cap) TriRaw(x, y1, z, x + r1 * s0, y1, z + r1 * c0, x + r1 * s1, y1, z + r1 * c1, color, tile, false, 0, 0, 0, 0, 0, 0);
            }
            return this;
        }

        /// <summary>A thin straight member (pole, rod, wire) from point a to point b, square section t.</summary>
        public Kit Rod(double ax, double ay, double az, double bx, double by, double bz, double t, string color)
        {
            if (mute) return this;
            double dx = bx - ax, dy = by - ay, dz = bz - az;
            double len = Math.Sqrt(dx * dx + dy * dy + dz * dz);
            if (len < 1e-4) return this;
            double yaw = Math.Atan2(dx, dz);
            double pitch = Math.Acos(Math.Max(-1, Math.Min(1, dy / len)));
            Push((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, yaw, pitch, 0);
            Box(-t / 2, t / 2, -len / 2, len / 2, -t / 2, t / 2, color, faces: "xXzZ");
            Pop();
            return this;
        }

        public static double Hypot(double a, double b) => Math.Sqrt(a * a + b * b);
    }

    // =====================================================================================================
    // houses.js

    public class HouseOpts
    {
        public double w, d, plinth;
        public int floors;
        public string color;
        public Func<double> rand;
        public bool shop, grille, laterite;
        public string roof; // 'tin' | 'thatch'
    }

    public static class SceneryHouses
    {
        const string CONC = "#bdb6aa";
        const string SLAB = "#c9c2b5";
        const string REBAR = "#6b3f2a";
        const string TANK = "#1d1d1d";
        static string Pick(Func<double> rand, string[] a) => a[(int)Math.Floor(rand() * a.Length)];

        static readonly string[] ClothCols = { "#c2185b", "#f9a825", "#1565c0", "#2e7d32", "#ffffff", "#e65100", "#6a1b9a" };
        static readonly string[] AwningCols = { "#2f6db3", "#c62828", "#2e7d32", "#f9a825", "#e0e0e0" };
        static readonly string[] CurtainCols = { "#c2185b", "#1565c0", "#f9a825" };
        static readonly string[] BandCols = { "#c9b48f", "#a65d4e", "#8d9aa6", "#e8e2d6" };

        /// <summary>Black plastic roof tank on a little stand.</summary>
        public static void RoofTank(Kit kb, double x, double y, double z, Func<double> rand)
        {
            string col = rand() < 0.8 ? TANK : rand() < 0.5 ? "#2f5f9e" : "#e4e1d8";
            kb.Box(x - 0.55, x + 0.55, y, y + 0.35, z - 0.55, z + 0.55, CONC);
            kb.Cyl(x, y + 0.35, z, 0.62, 0.62, y + 1.55, col, 8);
        }

        static void RebarStub(Kit kb, double x, double y, double z)
        {
            kb.Box(x - 0.15, x + 0.15, y, y + 0.35, z - 0.15, z + 0.15, CONC); // column stub
            kb.Rod(x - 0.07, y + 0.3, z, x - 0.07 * 1.6, y + 1.5, z + 0.04, 0.03, REBAR);
            kb.Rod(x + 0.07, y + 0.3, z, x + 0.07 * 1.6, y + 1.5, z + 0.04, 0.03, REBAR);
        }

        static void Rebar(Kit kb, double x0, double x1, double y, double z0, double z1)
        {
            RebarStub(kb, x0 + 0.15, y, z0 + 0.15);
            RebarStub(kb, x1 - 0.15, y, z0 + 0.15);
            RebarStub(kb, x0 + 0.15, y, z1 - 0.15);
            RebarStub(kb, x1 - 0.15, y, z1 - 0.15);
        }

        static void Parapet(Kit kb, double x0, double x1, double y, double z0, double z1, string color, double h = 0.9)
        {
            const double t = 0.15;
            kb.Box(x0, x1, y, y + h, z0, z0 + t, color, faces: "xXYzZ");
            kb.Box(x0, x1, y, y + h, z1 - t, z1, color, faces: "xXYzZ");
            kb.Box(x0, x0 + t, y, y + h, z0 + t, z1 - t, color, faces: "xXY");
            kb.Box(x1 - t, x1, y, y + h, z0 + t, z1 - t, color, faces: "xXY");
        }

        static void ClothesLine(Kit kb, double x0, double x1, double y, double z, Func<double> rand)
        {
            kb.Rod(x0, y, z, x0, y + 1.6, z, 0.05, "#555");
            kb.Rod(x1, y, z, x1, y + 1.6, z, 0.05, "#555");
            kb.Rod(x0, y + 1.55, z, x1, y + 1.5, z, 0.015, "#333");
            int n = 2 + (int)Math.Floor(rand() * 4);
            for (int k = 0; k < n; k++)
            {
                double x = x0 + (k + 0.5) / n * (x1 - x0);
                double w = 0.4 + rand() * 0.7;
                string c = Pick(rand, ClothCols);
                kb.Quad(x - w / 2, y + 0.75, z, x + w / 2, y + 0.75, z, x + w / 2, y + 1.5, z, x - w / 2, y + 1.5, z, c);
                kb.Quad(x + w / 2, y + 0.75, z, x - w / 2, y + 0.75, z, x - w / 2, y + 1.5, z, x + w / 2, y + 1.5, z, c);
            }
        }

        static void Dish(Kit kb, double x, double y, double z, Func<double> rand)
        {
            kb.Rod(x, y, z, x, y + 0.7, z, 0.04, "#777");
            kb.Shape("cyl:8", x, y + 0.8, z - 0.05, 0.35, 0.04, 0.35, "#e8e8e8", pitch: -1.0, yaw: rand() * 6.28);
        }

        /// <summary>Shop front on the ground floor's −z face.</summary>
        static void ShopFront(Kit kb, double w, double d, double plinth, Func<double> rand)
        {
            double z = -d / 2;
            kb.Box(-w / 2, w / 2, plinth, plinth + 3, -d / 2, d / 2, "#e9e3d6", tile: SceneryTile.WIN, tw: 4, th: 3, front: rand() < 0.55 ? SceneryTile.SHOP : SceneryTile.SHUTTER, faces: "xXzZ");
            int sign = SceneryTile.SIGN + (int)Math.Floor(rand() * SceneryTile.SIGN_COUNT);
            kb.Box(-w / 2 + 0.2, w / 2 - 0.2, plinth + 2.45, plinth + 3.25, z - 0.18, z - 0.02, "#ffffff", tile: sign, faces: "z");
            if (rand() < 0.55)
            {
                string c = Pick(rand, AwningCols);
                kb.Slope(-w / 2, w / 2, z - 1.7, plinth + 2.25, z - 0.02, plinth + 2.45, c, rand() < 0.5 ? SceneryTile.TARP : SceneryTile.PLAIN);
                kb.Slope(w / 2, -w / 2, z - 0.02, plinth + 2.45, z - 1.7, plinth + 2.25, c); // underside
            }
        }

        /// <summary>Flat-roofed RCC house.</summary>
        public static void Flat(Kit kb, HouseOpts o)
        {
            double w = o.w, d = o.d, plinth = o.plinth;
            int floors = o.floors;
            string color = o.color;
            Func<double> rand = o.rand;
            int tile = o.grille ? SceneryTile.WIN_GRILLE : SceneryTile.WIN;
            kb.Box(-w / 2 - 0.15, w / 2 + 0.15, 0, plinth + 0.2, -d / 2 - 0.15, d / 2 + 0.15, CONC, faces: "xXzZ");
            double y0 = plinth;
            int first = 0;
            if (o.shop)
            {
                ShopFront(kb, w, d, y0, rand);
                first = 1;
            }
            double top = y0 + floors * 3;
            if (floors > first) kb.Box(-w / 2, w / 2, y0 + first * 3, top, -d / 2, d / 2, color, tile: tile, tw: 4, th: 3, top: SceneryTile.CONCRETE, topColor: SLAB);
            else kb.Box(-w / 2, w / 2, top - 0.01, top, -d / 2, d / 2, color, tile: SceneryTile.CONCRETE, topColor: SLAB, faces: "Y");
            for (int f = 1; f <= floors; f++) kb.Box(-w / 2 - 0.12, w / 2 + 0.12, y0 + f * 3 - 0.14, y0 + f * 3 + 0.02, -d / 2 - 0.3, d / 2 + 0.12, SLAB, tile: SceneryTile.CONCRETE);
            if (floors >= 2 && rand() < 0.45)
            {
                for (int f = 1; f < floors; f++)
                {
                    double bw = Math.Min(w - 1, 3 + rand() * 3);
                    double bx = (rand() - 0.5) * (w - bw - 0.5);
                    kb.Box(bx - bw / 2, bx + bw / 2, y0 + f * 3 - 0.15, y0 + f * 3 + 0.05, -d / 2 - 1.2, -d / 2, SLAB, tile: SceneryTile.CONCRETE);
                    kb.Box(bx - bw / 2, bx + bw / 2, y0 + f * 3 + 0.05, y0 + f * 3 + 1.0, -d / 2 - 1.2, -d / 2 - 1.1, rand() < 0.5 ? color : "#5f6a6e", faces: "zZY");
                }
            }
            Parapet(kb, -w / 2, w / 2, top, -d / 2, d / 2, color);
            double sx = (rand() < 0.5 ? -1 : 1) * (w / 2 - 1.7);
            if (rand() < 0.75)
            {
                kb.Box(sx - 1.5, sx + 1.5, top, top + 2.6, d / 2 - 3.2, d / 2, color, tile: SceneryTile.PLAIN, top: SceneryTile.CONCRETE, topColor: SLAB);
                RoofTank(kb, sx, top + 2.6, d / 2 - 1.6, rand);
            }
            else RoofTank(kb, -sx * 0.6, top, 0, rand);
            if (rand() < 0.35) Rebar(kb, -w / 2, w / 2, top + 0.9, -d / 2, d / 2);
            if (rand() < 0.35) ClothesLine(kb, -w / 2 + 0.8, Math.Min(w / 2 - 0.8, -w / 2 + 5), top, -d / 2 + 1.2, rand);
            if (rand() < 0.3) Dish(kb, w / 2 - 0.6, top + 0.9, -d / 2 + 0.4, rand);
        }

        /// <summary>Exposed-brick house.</summary>
        public static void Brick(Kit kb, HouseOpts o)
        {
            double w = o.w, d = o.d, plinth = o.plinth;
            int floors = o.floors;
            string color = o.color;
            Func<double> rand = o.rand;
            kb.Box(-w / 2 - 0.12, w / 2 + 0.12, 0, plinth + 0.15, -d / 2 - 0.12, d / 2 + 0.12, CONC, faces: "xXzZ");
            double y0 = plinth;
            double top = y0 + floors * 3;
            bool plasteredGround = floors >= 2 && rand() < 0.5;
            if (plasteredGround) kb.Box(-w / 2, w / 2, y0, y0 + 3, -d / 2, d / 2, color, tile: SceneryTile.WIN, tw: 4, th: 3, faces: "xXzZ");
            kb.Box(-w / 2, w / 2, plasteredGround ? y0 + 3 : y0, top, -d / 2, d / 2, "#ffffff", tile: SceneryTile.BRICK_WIN, tw: 4, th: 3, top: SceneryTile.CONCRETE, topColor: SLAB);
            for (int f = 1; f <= floors; f++) kb.Box(-w / 2 - 0.08, w / 2 + 0.08, y0 + f * 3 - 0.14, y0 + f * 3 + 0.02, -d / 2 - 0.08, d / 2 + 0.08, SLAB, tile: SceneryTile.CONCRETE);
            if (rand() < 0.5)
            {
                double hw = Math.Min(w - 1, 3.5 + rand() * 2);
                kb.Box(-w / 2, -w / 2 + hw, top, top + 1.4 + rand() * 1.4, d / 2 - 3.5, d / 2, "#ffffff", tile: SceneryTile.BRICK, tw: 4, th: 3);
            }
            else Parapet(kb, -w / 2, w / 2, top, -d / 2, d / 2, "#ffffff", 0.7);
            Rebar(kb, -w / 2, w / 2, top, -d / 2, d / 2);
            if (rand() < 0.6) RoofTank(kb, w / 4, top, -d / 4, rand);
            if (rand() < 0.4) ClothesLine(kb, 0, Math.Min(w / 2 - 0.5, 4), top, 0, rand);
        }

        /// <summary>Tiled-roof house with a verandah.</summary>
        public static void Tiled(Kit kb, HouseOpts o)
        {
            double w = o.w, d = o.d, plinth = o.plinth;
            int floors = o.floors;
            string color = o.color;
            Func<double> rand = o.rand;
            bool laterite = o.laterite;
            string wallCol = laterite ? "#b5603d" : color;
            int wallTile = laterite ? SceneryTile.STONE : SceneryTile.WIN;
            kb.Box(-w / 2 - 0.2, w / 2 + 0.2, 0, plinth + 0.45, -d / 2 - 2.0, d / 2 + 0.2, "#9a8f80", tile: SceneryTile.CONCRETE, top: SceneryTile.CONCRETE);
            double y0 = plinth + 0.45;
            double h = floors * 3;
            kb.Box(-w / 2, w / 2, y0, y0 + h, -d / 2, d / 2, wallCol, tile: wallTile, tw: laterite ? 2 : 4, th: laterite ? 1 : 3, faces: "xXzZ");
            if (laterite)
            {
                kb.Box(-w / 4 - 0.55, -w / 4 + 0.55, y0 + 1, y0 + 2.1, -d / 2 - 0.03, -d / 2, "#2b2620", faces: "z");
                kb.Box(w / 4 - 0.55, w / 4 + 0.55, y0 + 1, y0 + 2.1, -d / 2 - 0.03, -d / 2, "#2b2620", faces: "z");
            }
            const double ov = 0.8;
            double ridge = y0 + h + Math.Max(1.6, d * 0.32);
            bool tin = rand() < 0.15;
            string roofCol = tin ? "#8a8f92" : "#ffffff";
            int roofTile = tin ? SceneryTile.TIN : SceneryTile.ROOF_TILES;
            if (rand() < 0.5) kb.Hip(-w / 2 - ov, w / 2 + ov, y0 + h - 0.2, ridge, -d / 2 - ov, d / 2 + ov, roofCol, roofTile, 2);
            else kb.Gable(-w / 2 - ov, w / 2 + ov, y0 + h - 0.2, ridge, -d / 2 - ov, d / 2 + ov, roofCol, roofTile, wallCol, wallTile, 2);
            double vz = -d / 2 - 2.2;
            kb.Slope(-w / 2, w / 2, vz, y0 + 2.3, -d / 2, y0 + h - 0.3, roofCol, roofTile, 2);
            kb.Slope(w / 2, -w / 2, vz, y0 + 2.26, -d / 2, y0 + h - 0.34, "#6f6a62"); // its underside (seen from below)
            double[] xs = { -w / 2 + 0.3, 0, w / 2 - 0.3 };
            for (int i = 0; i < 3; i++) kb.Box(xs[i] - 0.12, xs[i] + 0.12, y0, y0 + 2.3, vz + 0.2, vz + 0.44, rand() < 0.5 ? "#f1ece0" : "#6b4a2e");
        }

        /// <summary>Hut: mud walls, thatch or tin roof.</summary>
        public static void Hut(Kit kb, HouseOpts o)
        {
            double w = o.w, d = o.d, plinth = o.plinth;
            Func<double> rand = o.rand;
            double h = 2.3 + rand() * 0.4;
            kb.Box(-w / 2 - 0.2, w / 2 + 0.2, 0, plinth + 0.3, -d / 2 - 0.2, d / 2 + 0.2, "#8a6a48", tile: SceneryTile.MUD);
            double y0 = plinth + 0.3;
            kb.Box(-w / 2, w / 2, y0, y0 + h, -d / 2, d / 2, rand() < 0.3 ? "#d9c7a0" : "#ffffff", tile: SceneryTile.MUD, tw: 3, th: 3, faces: "xXzZ");
            kb.Box(-0.45, 0.45, y0, y0 + 1.7, -d / 2 - 0.03, -d / 2, "#3a2a1c", faces: "z"); // doorway
            const double ov = 0.6;
            if (o.roof == "tin")
            {
                kb.Slope(-w / 2 - ov, w / 2 + ov, -d / 2 - ov, y0 + h - 0.1, d / 2 + ov, y0 + h + 0.7, "#ffffff", SceneryTile.TIN, 2);
                kb.Slope(w / 2 + ov, -w / 2 - ov, d / 2 + ov, y0 + h + 0.7, -d / 2 - ov, y0 + h - 0.1, "#6d7275");
                kb.Box(-w / 2, w / 2, y0 + h, y0 + h + 0.6, d / 2 - 0.1, d / 2, "#ffffff", tile: SceneryTile.MUD, faces: "Z");
            }
            else
            {
                double ridge = y0 + h + Math.Max(1.4, d * 0.42);
                kb.Gable(-w / 2 - ov, w / 2 + ov, y0 + h - 0.3, ridge, -d / 2 - ov, d / 2 + ov, "#ffffff", SceneryTile.THATCH, "#ffffff", SceneryTile.MUD, 2.5);
            }
        }

        /// <summary>Slum shack.</summary>
        public static void Shack(Kit kb, HouseOpts o)
        {
            double w = o.w, d = o.d, plinth = o.plinth;
            Func<double> rand = o.rand;
            double h = 2.1 + rand() * 0.6;
            double wall = rand();
            int wallTile = wall < 0.45 ? SceneryTile.BRICK : wall < 0.75 ? SceneryTile.TIN : SceneryTile.MUD;
            kb.Box(-w / 2, w / 2, 0, plinth + h, -d / 2, d / 2, "#ffffff", tile: wallTile, tw: 3, th: 3, faces: "xXzZ");
            kb.Box(-0.4, 0.4, plinth, plinth + 1.7, -d / 2 - 0.03, -d / 2, rand() < 0.5 ? "#3a2a1c" : Pick(rand, CurtainCols), faces: "z"); // door / curtain
            bool tarp = rand() < 0.55;
            double y = plinth + h;
            kb.Slope(-w / 2 - 0.25, w / 2 + 0.25, -d / 2 - 0.4, y, d / 2 + 0.2, y + 0.35, "#ffffff", tarp ? SceneryTile.TARP : SceneryTile.TIN, 2);
            kb.Slope(w / 2 + 0.25, -w / 2 - 0.25, d / 2 + 0.2, y + 0.35, -d / 2 - 0.4, y, "#555b5e");
            int weights = 1 + (int)Math.Floor(rand() * 3);
            for (int k = 0; k < weights; k++)
            {
                double x = (rand() - 0.5) * (w - 0.6);
                double z = (rand() - 0.5) * (d - 0.6);
                double yy = y + 0.2 + (z + d / 2) / d * 0.2;
                if (rand() < 0.5) kb.Cyl(x, yy, z, 0.32, 0.32, yy + 0.18, "#1b1b1b", 8);
                else kb.Box(x - 0.12, x + 0.12, yy, yy + 0.08, z - 0.06, z + 0.06, "#9c4a32");
            }
        }

        /// <summary>Apartment block.</summary>
        public static void Apartment(Kit kb, HouseOpts o)
        {
            double w = o.w, d = o.d, plinth = o.plinth;
            int floors = o.floors;
            string color = o.color;
            Func<double> rand = o.rand;
            kb.Box(-w / 2 - 0.2, w / 2 + 0.2, 0, plinth + 0.2, -d / 2 - 0.2, d / 2 + 0.2, CONC, faces: "xXzZ");
            double y0 = plinth;
            double top = y0 + floors * 3;
            kb.Box(-w / 2, w / 2, y0, top, -d / 2, d / 2, color, tile: SceneryTile.WIN_GRILLE, tw: 4, th: 3, top: SceneryTile.CONCRETE, topColor: SLAB);
            bool band = rand() < 0.6;
            if (band) kb.Box(-1.6, 1.6, y0, top + 2.8, -d / 2 - 0.25, -d / 2 + 2.5, Pick(rand, BandCols), tile: SceneryTile.WIN, tw: 3.2, th: 3, top: SceneryTile.CONCRETE, topColor: SLAB);
            for (int f = 1; f < floors; f++)
            {
                double y = y0 + f * 3;
                kb.Box(-w / 2 + 0.4, w / 2 - 0.4, y - 0.15, y + 0.05, -d / 2 - 1.1, -d / 2, SLAB, tile: SceneryTile.CONCRETE);
                kb.Box(-w / 2 + 0.4, w / 2 - 0.4, y + 0.05, y + 1.0, -d / 2 - 1.1, -d / 2 - 1.0, color, faces: "zZY");
            }
            Parapet(kb, -w / 2, w / 2, top, -d / 2, d / 2, color, 1.0);
            if (!band) kb.Box(-1.6, 1.6, top, top + 2.8, d / 2 - 4, d / 2 - 0.5, color, top: SceneryTile.CONCRETE, topColor: SLAB);
            int tanks = 2 + (int)Math.Floor(rand() * 4);
            for (int k = 0; k < tanks; k++) RoofTank(kb, -w / 2 + 1.2 + k * (w - 2.4) / Math.Max(1, tanks - 1), top, d / 2 - 1.3, rand);
            if (rand() < 0.5)
            {
                kb.Rod(w / 2 - 1.5, top, -d / 2 + 1.5, w / 2 - 1.5, top + 6, -d / 2 + 1.5, 0.14, "#9aa0a3");
                for (int a = 0; a < 3; a++) kb.OBox(w / 2 - 1.5 + Math.Sin(a * 2.1) * 0.3, top + 5.2, -d / 2 + 1.5 + Math.Cos(a * 2.1) * 0.3, 0.3, 1.2, 0.12, a * 2.1, 0, 0, "#eeeeee");
            }
        }

        /// <summary>HOUSES[kind] (flat, brick, tiled, hut, shack, apartment).</summary>
        public static void Build(string kind, Kit kb, HouseOpts o)
        {
            switch (kind)
            {
                case "flat": Flat(kb, o); break;
                case "brick": Brick(kb, o); break;
                case "tiled": Tiled(kb, o); break;
                case "hut": Hut(kb, o); break;
                case "shack": Shack(kb, o); break;
                case "apartment": Apartment(kb, o); break;
                default: throw new ArgumentException("unknown house " + kind);
            }
        }
    }

    // =====================================================================================================
    // plants.js

    public static class SceneryPlants
    {
        const int LEAVES = SceneryTile.LEAVES; // LEAF = { tile: LEAVES, uvScale: 2 }
        static string Shade(Func<double> rand, string[] cols) => cols[(int)Math.Floor(rand() * cols.Length)];

        static readonly string[] PeepalCols = { "#6f9a3c", "#7aa647", "#628f35", "#86b052" };
        static readonly string[] BanyanCols = { "#3f6a2a", "#466f2e", "#365e24", "#4d7a33" };
        static readonly string[] MangoCols = { "#2f5a24", "#36632a", "#2a5220", "#3c6a2e" };
        static readonly string[] NeemCols = { "#5d8a35", "#6c983f", "#557f30", "#7aa249" };
        static readonly string[] ScrubCols = { "#56613a", "#4c5833", "#606b40" };
        static readonly string[] BushCols = { "#4f7a2e", "#5c8536", "#6a8f3e", "#47702a" };

        static void Trunk(Kit kb, double x0, double z0, double x1, double y1, double z1, double r0, double r1, string color)
        {
            double mx = (x0 + x1) / 2 + 0.2, mz = (z0 + z1) / 2, my = y1 * 0.5;
            kb.Rod(x0, 0, z0, mx, my, mz, r0 * 2, color);
            kb.Rod(mx, my - 0.1, mz, x1, y1, z1, r0 + r1, color);
        }

        static void Crown(Kit kb, Func<double> rand, int n, double cx, double cy, double cz, double rx, double ry, string[] cols, double jitter = 0.18)
        {
            for (int k = 0; k < n; k++)
            {
                double a = rand() * Math.PI * 2;
                double d = k == 0 ? 0 : 0.35 + rand() * 0.45;
                double s = k == 0 ? 1 : 0.55 + rand() * 0.35;
                double py = cy + (rand() - 0.3) * ry * 0.5;
                string c = Shade(rand, cols);
                double yaw = rand() * 6;
                kb.Shape("ico", cx + Math.Cos(a) * rx * d, py, cz + Math.Sin(a) * rx * d, rx * 0.62 * s, ry * 0.62 * s, rx * 0.62 * s, c, tile: LEAVES, uvScale: 2, jitter: jitter, yaw: yaw);
            }
        }

        static void PeepalV1(Kit kb, Func<double> rand, double sc = 1)
        {
            double h = 7 * sc;
            Trunk(kb, 0, 0, 0.3, h * 0.6, 0.2, 0.55 * sc, 0.35 * sc, "#8a7d6b");
            kb.Rod(0.3, h * 0.55, 0.2, -1.8 * sc, h * 0.8, 0.6, 0.35 * sc, "#8a7d6b");
            kb.Rod(0.3, h * 0.55, 0.2, 2.2 * sc, h * 0.85, -0.5, 0.35 * sc, "#8a7d6b");
            Crown(kb, rand, 6, 0, h, 0, 6.5 * sc, 4.5 * sc, PeepalCols);
        }

        static void BanyanV1(Kit kb, Func<double> rand, double sc = 1)
        {
            double h = 8 * sc;
            for (int k = 0; k < 3; k++)
            {
                double z0 = (rand() - 0.5) * 1.2;
                double z1 = (rand() - 0.5) * 2;
                Trunk(kb, (k - 1) * 1.4 * sc, z0, (k - 1) * 2.4 * sc, h * 0.7, z1, 0.6 * sc, 0.4 * sc, "#7d7061");
            }
            double R = 10 * sc;
            Crown(kb, rand, 8, 0, h + 1, 0, R, 5 * sc, BanyanCols, 0.15);
            int roots = 10 + (int)Math.Floor(rand() * 8);
            for (int k = 0; k < roots; k++)
            {
                double a = rand() * Math.PI * 2;
                double d = R * (0.3 + rand() * 0.55);
                double x = Math.Cos(a) * d, z = Math.Sin(a) * d;
                bool thick = rand() < 0.3;
                double y0 = thick ? 0 : 1.5 + rand() * 2.5;
                double x1 = x + (rand() - 0.5) * 0.4;
                kb.Rod(x, y0, z, x1, h * 0.85, z, thick ? 0.28 * sc : 0.07, "#8a7a66");
            }
        }

        static void MangoV1(Kit kb, Func<double> rand, double sc = 1)
        {
            double h = 4.5 * sc;
            Trunk(kb, 0, 0, 0.1, h * 0.7, 0, 0.35 * sc, 0.25 * sc, "#5b4633");
            Crown(kb, rand, 5, 0, h + 1.2 * sc, 0, 4.6 * sc, 4.4 * sc, MangoCols, 0.12);
        }

        static void NeemV1(Kit kb, Func<double> rand, double sc = 1)
        {
            double h = 6 * sc;
            Trunk(kb, 0, 0, -0.2, h * 0.7, 0.1, 0.3 * sc, 0.2 * sc, "#4f4034");
            for (int k = 0; k < 9; k++)
            {
                double a = rand() * Math.PI * 2;
                double d = rand() * 3.2 * sc;
                double py = h + (rand() - 0.2) * 2.2 * sc;
                string c = Shade(rand, NeemCols);
                double yaw = rand() * 6;
                kb.Shape("ico", Math.Cos(a) * d, py, Math.Sin(a) * d, 1.7 * sc, 1.3 * sc, 1.7 * sc, c, tile: LEAVES, uvScale: 2, jitter: 0.25, yaw: yaw);
            }
        }

        static void ArecaV1(Kit kb, Func<double> rand, double sc = 1)
        {
            double h = (11 + rand() * 5) * sc;
            double lean = (rand() - 0.5) * 0.6;
            kb.Rod(0, 0, 0, lean, h, 0, 0.2, "#9c9484");
            for (int f = 0; f < 7; f++)
            {
                double a = f / 7.0 * Math.PI * 2 + rand();
                kb.Push(lean, h, 0, a, 0, 0);
                kb.OBox(1.1, -0.35, 0, 2.4, 0.05, 0.5, 0, 0, -0.5, f % 2 != 0 ? "#5f8f33" : "#6c9c3b");
                kb.Pop();
            }
            kb.Shape("ico", lean, h - 0.4, 0, 0.35, 0.6, 0.35, "#4f7a2c");
        }

        public static void Palmyra(Kit kb, Func<double> rand, double sc = 1)
        {
            double h = (12 + rand() * 6) * sc;
            kb.Cyl(0, -0.2, 0, 0.42, 0.3, h, "#3d3530", 6, tile: SceneryTile.BARK);
            for (int f = 0; f < 18; f++)
            {
                double a = rand() * Math.PI * 2;
                double tilt = -0.6 + rand() * 1.6;
                kb.Push(0, h + 0.3, 0, a, 0, 0);
                kb.Push(0.2, 0, 0, 0, 0, tilt);
                string colr = f % 3 != 0 ? "#4f6b3a" : "#5e7a45";
                kb.Rod(0, 0, 0, 1.0, 0.1, 0, 0.06, "#4a4a35"); // stalk
                for (int k = 0; k < 6; k++)
                {
                    double t0 = -1.0 + k * 0.34, t1 = t0 + 0.34;
                    kb.Tri(1, 0, 0, 1 + 2.6 * Math.Cos(t0), 0.3, 2.6 * Math.Sin(t0), 1 + 2.6 * Math.Cos(t1), 0.3, 2.6 * Math.Sin(t1), colr);
                    kb.Tri(1, 0, 0, 1 + 2.6 * Math.Cos(t1), 0.3, 2.6 * Math.Sin(t1), 1 + 2.6 * Math.Cos(t0), 0.3, 2.6 * Math.Sin(t0), colr);
                }
                kb.Pop();
                kb.Pop();
            }
            kb.Shape("ico", 0, h + 0.2, 0, 0.8, 0.7, 0.8, "#3b3a2a");
        }

        public static void Banana(Kit kb, Func<double> rand, double sc = 1)
        {
            double h = (2.4 + rand()) * sc;
            kb.Cyl(0, -0.1, 0, 0.18, 0.12, h, "#7f9a4c", 6);
            int n = 6 + (int)Math.Floor(rand() * 3);
            for (int f = 0; f < n; f++)
            {
                double a = (double)f / n * Math.PI * 2 + rand() * 0.5;
                bool torn = rand() < 0.3;
                kb.Push(0, h, 0, a, 0, 0);
                kb.OBox(1.0 * sc, -0.1, 0, 2.2 * sc, 0.04, torn ? 0.45 : 0.75, 0, 0, -0.35 - rand() * 0.5, f % 2 != 0 ? "#78a83a" : "#8bbb45");
                kb.Pop();
            }
        }

        public static void Bamboo(Kit kb, Func<double> rand, double sc = 1)
        {
            int n = 22 + (int)Math.Floor(rand() * 14);
            for (int k = 0; k < n; k++)
            {
                double a = rand() * Math.PI * 2;
                double r0 = rand() * 1.0;
                double h = (8 + rand() * 6) * sc;
                double lean = 0.8 + rand() * 2.6;
                double x0 = Math.Cos(a) * r0, z0 = Math.Sin(a) * r0;
                double x1 = Math.Cos(a) * (r0 + lean), z1 = Math.Sin(a) * (r0 + lean);
                kb.Rod(x0, 0, z0, x1, h, z1, 0.09, k % 3 != 0 ? "#8fa04e" : "#a3a95a");
                for (int j = 0; j < 3; j++)
                {
                    double t = 0.62 + j * 0.15;
                    double ox = x0 + (x1 - x0) * t + Math.Cos(a) * 0.6, oz = z0 + (z1 - z0) * t + Math.Sin(a) * 0.6;
                    kb.Shape("ico", ox, h * t, oz, 0.75, 0.45, 0.75, j % 2 != 0 ? "#86ad4c" : "#9cbf5c", tile: LEAVES, uvScale: 2, jitter: 0.35, yaw: a + j);
                }
            }
        }

        static void ScrubV1(Kit kb, Func<double> rand, double sc = 1)
        {
            double h = (2.6 + rand() * 1.4) * sc;
            for (int k = 0; k < 3; k++)
            {
                double a = rand() * Math.PI * 2;
                kb.Rod(0, 0, 0, Math.Cos(a) * 1.4 * sc, h, Math.Sin(a) * 1.4 * sc, 0.12, "#4a3d30");
            }
            for (int k = 0; k < 4; k++)
            {
                double a = rand() * Math.PI * 2;
                double d = rand() * 1.8 * sc;
                kb.Shape("ico", Math.Cos(a) * d, h + 0.2, Math.Sin(a) * d, 2.0 * sc, 0.7 * sc, 2.0 * sc, Shade(rand, ScrubCols), tile: LEAVES, uvScale: 2, jitter: 0.25);
            }
        }

        public static void Bush(Kit kb, Func<double> rand, double sc = 1)
        {
            int n = 2 + (int)Math.Floor(rand() * 2);
            for (int k = 0; k < n; k++)
            {
                double x = (rand() - 0.5) * 1.4 * sc;
                double z = (rand() - 0.5) * 1.4 * sc;
                string c = Shade(rand, BushCols);
                double yaw = rand() * 6;
                kb.Shape("ico", x, 0.6 * sc, z, 0.9 * sc, 0.7 * sc, 0.9 * sc, c, tile: LEAVES, uvScale: 2, jitter: 0.25, yaw: yaw);
            }
        }

        public static void Grass(Kit kb, Func<double> rand, double sc = 1, string color = "#8a9a52")
        {
            int n = 5 + (int)Math.Floor(rand() * 4);
            for (int k = 0; k < n; k++)
            {
                double a = rand() * Math.PI * 2;
                double h = (0.7 + rand() * 0.9) * sc;
                double x = Math.Cos(a) * 0.35 * h, z = Math.Sin(a) * 0.35 * h;
                kb.Tri(-0.05, 0, 0, 0.05, 0, 0, x, h, z, color);
                kb.Tri(0.05, 0, 0, -0.05, 0, 0, x, h, z, color);
            }
        }

        // ---- TR1/TR3: realistic crowns and more species (web plants.js). Each tree first runs its old builder on a
        // mute kit, which draws nothing but takes the same numbers from the shared stream, so everything placed after
        // it stays where it was; the new shape uses its own stream (Kit.LocalRand).

        /// <summary>Low tier: the old light trees (about a third of the triangles). The placement is the same.</summary>
        public static bool Simple;

        [ThreadStatic] static Kit nullKit;
        static Kit Null => nullKit ?? (nullKit = new Kit { mute = true });

        static readonly string[] GulmoharCols = { "#6f9a3c", "#7da84a" }, GulmoharFlowers = { "#d8451f", "#c9391c", "#e8642a" };
        static readonly string[] EucalyptusCols = { "#7d9470", "#88a07a", "#6f8a63" };

        static int Ch(double v, double f, double warm) =>
            (int)Math.Max(0, Math.Min(255, Math.Floor((f > 1 ? v * f + warm * (f - 1) * 120 : v * f) + 0.5)));

        /// <summary>A colour lightened (f &gt; 1, towards warm yellow-green, sunlit) or darkened (f &lt; 1, shaded).</summary>
        static int Tone(int n, double f) => (Ch(n >> 16, f, 0.5) << 16) | (Ch((n >> 8) & 255, f, 0.35) << 8) | Ch(n & 255, f, 0);

        static void Leaf(Kit kb, double x, double y, double z, double sx, double sy, double sz, int rgb, double jitter, double yaw)
        {
            kb.rgb = rgb;
            kb.Shape("ico", x, y, z, sx, sy, sz, null, tile: LEAVES, uvScale: 2, jitter: jitter, yaw: yaw);
        }

        /// <summary>A crown on visible branches: limbs fork out of the trunk top, each carrying a few clumps; inner and
        /// lower clumps darker, the top ones lighter, with gaps between. flat &lt; 1 squashes it into an umbrella.</summary>
        static void BranchyCrown(Kit kb, Func<double> r, double x, double y, double z, double R, double H, string[] cols, int branches, int perBranch,
            double limb, string bark, double flat = 1, double jitter = 0.2, double flowerShare = 0, string[] flowerCols = null, double size = 1)
        {
            int bas = Kit.ParseHex(cols[(int)Math.Floor(r() * cols.Length)]);
            Leaf(kb, x, y + H * 0.35 * flat, z, R * 0.42 * size, H * 0.36 * flat, R * 0.42 * size, Tone(bas, 0.62), jitter, r() * 6);
            for (int b = 0; b < branches; b++)
            {
                double a = ((b + r() * 0.6) / branches) * Math.PI * 2;
                double reach = R * (0.45 + r() * 0.25);
                double ex = x + Math.Cos(a) * reach, ez = z + Math.Sin(a) * reach, ey = y + H * (0.25 + r() * 0.35) * flat;
                kb.Rod(x, y - 0.2, z, ex, ey, ez, limb, bark);
                kb.Rod(ex, ey, ez, ex + Math.Cos(a + 0.7) * reach * 0.35, ey + H * 0.15 * flat, ez + Math.Sin(a + 0.7) * reach * 0.35, limb * 0.55, bark);
                for (int k = 0; k < perBranch; k++)
                {
                    double s = R * (0.24 + r() * 0.14) * size;
                    double cx = ex + (r() - 0.5) * R * 0.45, cz = ez + (r() - 0.5) * R * 0.45;
                    double cy = ey + (r() - 0.25) * H * 0.35 * flat;
                    double up = (cy - y) / (H * flat + 1e-3); // 0 at the fork, ~1 at the top
                    double sy = s * (0.62 + r() * 0.2) * Math.Max(flat, 0.75);
                    Leaf(kb, cx, cy, cz, s, sy, s, Tone(bas, 0.78 + up * 0.42), jitter, r() * 6);
                    // flower clusters sit on top of the leaves (gulmohar)
                    if (flowerCols != null && r() < flowerShare)
                    {
                        double fx = cx + (r() - 0.5) * s, fz = cz + (r() - 0.5) * s;
                        int fc = Kit.ParseHex(flowerCols[(int)Math.Floor(r() * flowerCols.Length)]);
                        Leaf(kb, fx, cy + s * 0.45, fz, s * 0.45, s * 0.3, s * 0.45, fc, 0.35, r() * 6);
                    }
                }
            }
            // two sunlit clumps on top
            for (int k = 0; k < 2; k++)
            {
                double a = r() * Math.PI * 2, d = R * r() * 0.3;
                Leaf(kb, x + Math.Cos(a) * d, y + H * 0.75 * flat, z + Math.Sin(a) * d, R * 0.32, H * 0.22 * flat, R * 0.32, Tone(bas, 1.22), jitter, r() * 6);
            }
        }

        static void MainTrunk(Kit kb, Func<double> r, double h, double r0, string color, out double tx, out double tz, double lean = 0.4)
        {
            tx = (r() - 0.5) * lean;
            tz = (r() - 0.5) * lean;
            kb.Cyl(0, -0.2, 0, r0, r0 * 0.6, h * 0.55, color, 6, tile: SceneryTile.BARK);
            kb.Rod(0, h * 0.5, 0, tx, h, tz, r0 * 1.3, color);
        }

        /// <summary>Peepal (sacred fig): a broad, airy, light-green crown on a thick pale trunk.</summary>
        public static void Peepal(Kit kb, Func<double> rand, double sc = 1)
        {
            if (Simple) { PeepalV1(kb, rand, sc); return; }
            PeepalV1(Null, rand, sc);
            var r = kb.LocalRand();
            double h = 6.2 * sc;
            MainTrunk(kb, r, h, 0.6 * sc, "#8a7d6b", out double tx, out double tz);
            BranchyCrown(kb, r, tx, h, tz, 6.5 * sc, 5.2 * sc, PeepalCols, 5, 3, 0.32 * sc, "#8a7d6b", jitter: 0.26);
        }

        /// <summary>Banyan: very wide dark crown, several trunks, aerial roots dropping to the ground.</summary>
        public static void Banyan(Kit kb, Func<double> rand, double sc = 1)
        {
            if (Simple) { BanyanV1(kb, rand, sc); return; }
            BanyanV1(Null, rand, sc);
            var r = kb.LocalRand();
            double h = 7 * sc, R = 10 * sc;
            for (int k = 0; k < 3; k++) kb.Cyl((k - 1) * 1.6 * sc, -0.2, (r() - 0.5) * 1.4, 0.65 * sc, 0.45 * sc, h, "#7d7061", 6, tile: SceneryTile.BARK);
            BranchyCrown(kb, r, 0, h, 0, R, 5 * sc, BanyanCols, 8, 4, 0.45 * sc, "#7d7061", 0.9, 0.22, size: 0.85);
            int roots = 12 + (int)Math.Floor(r() * 8);
            for (int k = 0; k < roots; k++)
            {
                double a = r() * Math.PI * 2, d = R * (0.3 + r() * 0.5);
                double x = Math.Cos(a) * d, z = Math.Sin(a) * d;
                bool thick = r() < 0.15;
                double y0 = thick ? 0 : 1.5 + r() * 2.5;
                kb.Rod(x, y0, z, x + (r() - 0.5) * 0.4, h + 1.2, z, thick ? 0.24 * sc : 0.06, "#8a7a66");
            }
        }

        /// <summary>Mango: a dense, dark, rounded dome on a short trunk. One in five is a gulmohar (flame tree).</summary>
        public static void Mango(Kit kb, Func<double> rand, double sc = 1)
        {
            if (Simple) { MangoV1(kb, rand, sc); return; }
            MangoV1(Null, rand, sc);
            var r = kb.LocalRand();
            if (r() < 0.2)
            {
                double gh = 4.2 * sc;
                MainTrunk(kb, r, gh, 0.32 * sc, "#6b5d4c", out double gx, out double gz, 1);
                BranchyCrown(kb, r, gx, gh, gz, 6 * sc, 3.2 * sc, GulmoharCols, 6, 2, 0.2 * sc, "#6b5d4c", 0.7, 0.3, 0.7, GulmoharFlowers);
                return;
            }
            double h = 3.4 * sc;
            MainTrunk(kb, r, h, 0.38 * sc, "#5b4633", out double tx, out double tz);
            BranchyCrown(kb, r, tx, h, tz, 4.8 * sc, 4.8 * sc, MangoCols, 4, 3, 0.26 * sc, "#5b4633", jitter: 0.14);
        }

        /// <summary>Eucalyptus: tall, straight, pale peeling trunk, a narrow open crown of grey-green leaves high up.</summary>
        static void EucalyptusTree(Kit kb, Func<double> r, double sc)
        {
            double h = (13 + r() * 6) * sc;
            kb.Cyl(0, -0.2, 0, 0.28 * sc, 0.12 * sc, h, "#d9d2c2", 6, tile: SceneryTile.BARK);
            for (int k = 0; k < 11; k++)
            {
                double y = h * (0.55 + k * 0.04 + r() * 0.04), a = r() * Math.PI * 2, d = (0.5 + r() * 1.1) * sc;
                double ex = Math.Cos(a) * d, ez = Math.Sin(a) * d;
                kb.Rod(0, y - 1.4 * sc, 0, ex, y, ez, 0.14 * sc, "#cfc6b3");
                double sz = (0.8 + r() * 0.5) * sc;
                Leaf(kb, ex * 1.15, y + 0.3 * sc, ez * 1.15, sz, sz * 1.4, sz, Tone(Kit.ParseHex(EucalyptusCols[k % 3]), 0.8 + (k / 11.0) * 0.4), 0.4, r() * 6);
            }
            // a leading clump on the top of the trunk
            Leaf(kb, 0, h + 0.4 * sc, 0, 0.9 * sc, 1.4 * sc, 0.9 * sc, Tone(0x88a07a, 1.15), 0.4, r() * 6);
        }

        /// <summary>Neem: a lighter, feathery crown made of many small clumps. One in three is a eucalyptus.</summary>
        public static void Neem(Kit kb, Func<double> rand, double sc = 1)
        {
            if (Simple) { NeemV1(kb, rand, sc); return; }
            NeemV1(Null, rand, sc);
            var r = kb.LocalRand();
            if (r() < 0.33) { EucalyptusTree(kb, r, sc); return; }
            double h = 5.2 * sc;
            MainTrunk(kb, r, h, 0.3 * sc, "#4f4034", out double tx, out double tz);
            BranchyCrown(kb, r, tx, h, tz, 3.8 * sc, 3.6 * sc, NeemCols, 5, 3, 0.18 * sc, "#4f4034", jitter: 0.3);
        }

        /// <summary>Areca nut palm (slender, small tuft), or half the time a coconut palm (curved trunk, long fronds).</summary>
        public static void Areca(Kit kb, Func<double> rand, double sc = 1)
        {
            if (Simple) { ArecaV1(kb, rand, sc); return; }
            var r = kb.LocalRand();
            if (r() >= 0.5) { ArecaV1(kb, rand, sc); return; }
            ArecaV1(Null, rand, sc);
            double h = (9 + r() * 6) * sc;
            double lean = (0.8 + r() * 1.6) * sc, a = r() * Math.PI * 2;
            double lx = Math.Cos(a) * lean, lz = Math.Sin(a) * lean;
            // a gently curved, ringed grey trunk in three pieces
            kb.Rod(0, 0, 0, lx * 0.2, h * 0.4, lz * 0.2, 0.34, "#8d8273");
            kb.Rod(lx * 0.2, h * 0.4, lz * 0.2, lx * 0.6, h * 0.75, lz * 0.6, 0.34 - 0.05, "#8d8273");
            kb.Rod(lx * 0.6, h * 0.75, lz * 0.6, lx, h, lz, 0.34 - 2 * 0.05, "#8d8273");
            for (int f = 0; f < 14; f++)
            {
                double fa = (f / 14.0) * Math.PI * 2 + r() * 0.4, droop = 0.45 + r() * 0.8, len = (3.6 + r() * 1.4) * sc;
                kb.Push(lx, h, lz, fa, 0, 0);
                double mx = len * 0.5, my = len * 0.18 - droop * 0.4, ex = len, ey = -droop * len * 0.45;
                kb.Rod(0, 0, 0, mx, my, 0, 0.07, "#7a7a45");
                kb.Rod(mx, my, 0, ex, ey, 0, 0.05, "#7a7a45");
                string col = f % 3 != 0 ? "#4f7a2a" : "#5c8a32";
                kb.Tri(0.2, 0, 0, mx, my - 0.15, 1.0, mx, my - 0.15, -1.0, col).Tri(0.2, 0, 0, mx, my - 0.15, -1.0, mx, my - 0.15, 1.0, col);
                kb.Tri(mx, my - 0.15, 1.0, ex, ey, 0, mx, my - 0.15, -1.0, col).Tri(mx, my - 0.15, -1.0, ex, ey, 0, mx, my - 0.15, 1.0, col);
                kb.Pop();
            }
            kb.Shape("ico", lx, h - 0.3, lz, 0.45, 0.4, 0.45, "#6b6a3a"); // nuts
        }

        /// <summary>Thorny scrub (babool / prosopis): crooked multi-stemmed, a flat, airy dark-olive umbrella.</summary>
        public static void Scrub(Kit kb, Func<double> rand, double sc = 1)
        {
            if (Simple) { ScrubV1(kb, rand, sc); return; }
            ScrubV1(Null, rand, sc);
            var r = kb.LocalRand();
            double h = (2.4 + r() * 1.4) * sc;
            for (int k = 0; k < 3; k++)
            {
                double a = r() * Math.PI * 2, mx = Math.Cos(a) * 0.6 * sc, mz = Math.Sin(a) * 0.6 * sc;
                kb.Rod(0, 0, 0, mx, h * 0.55, mz, 0.17, "#4a3d30");
                kb.Rod(mx, h * 0.55, mz, mx * 1.8, h, mz * 1.8, 0.11, "#4a3d30");
            }
            for (int k = 0; k < 10; k++)
            {
                double a = r() * Math.PI * 2, d = r() * 1.9 * sc, s = (0.75 + r() * 0.5) * sc;
                double y = h + 0.2 + r() * 0.5;
                int c = Tone(Kit.ParseHex(ScrubCols[k % 3]), 0.75 + r() * 0.5);
                Leaf(kb, Math.Cos(a) * d, y, Math.Sin(a) * d, s, s * 0.6, s, c, 0.35, r() * 6);
            }
        }

        /// <summary>Low verge grass by the track (doob grass and weeds, T2): a short clump of blades in mixed shades.</summary>
        public static void Verge(Kit kb, Func<double> rand, double sc, string[] cols)
        {
            int n = 9 + (int)Math.Floor(rand() * 7);
            for (int k = 0; k < n; k++)
            {
                double a = rand() * Math.PI * 2;
                double h = (0.22 + rand() * 0.45) * sc;
                double bx = (rand() - 0.5) * 0.55 * sc, bz = (rand() - 0.5) * 0.55 * sc;
                double x = bx + Math.Cos(a) * 0.4 * h, z = bz + Math.Sin(a) * 0.4 * h;
                double w = 0.05 * sc;
                string c = Shade(rand, cols);
                kb.Tri(bx - w, 0, bz, bx + w, 0, bz, x, h, z, c);
                kb.Tri(bx + w, 0, bz, bx - w, 0, bz, x, h, z, c);
            }
        }

        /// <summary>PLANTS[kind](kit, rand, sc).</summary>
        public static void Build(string kind, Kit kb, Func<double> rand, double sc)
        {
            switch (kind)
            {
                case "peepal": Peepal(kb, rand, sc); break;
                case "banyan": Banyan(kb, rand, sc); break;
                case "mango": Mango(kb, rand, sc); break;
                case "neem": Neem(kb, rand, sc); break;
                case "areca": Areca(kb, rand, sc); break;
                case "palmyra": Palmyra(kb, rand, sc); break;
                case "banana": Banana(kb, rand, sc); break;
                case "bamboo": Bamboo(kb, rand, sc); break;
                case "scrub": Scrub(kb, rand, sc); break;
                case "bush": Bush(kb, rand, sc); break;
                case "grass": Grass(kb, rand, sc); break;
                case "eucalyptus": EucalyptusTree(kb, kb.LocalRand(), sc); break;
                default: throw new ArgumentException("unknown plant " + kind);
            }
        }
    }

    // =====================================================================================================
    // animals.js (the animal faces local −z, origin on the ground)

    public static class SceneryAnimals
    {
        public static readonly string[] COW_COLOURS = { "#ece9e0", "#d9d3c6", "#bcb5a8", "#8c6a4a", "#a0805c", "#e6e0d2" };
        public static readonly string[] GOAT_COLOURS = { "#2a2522", "#7b5636", "#e7e2d6", "#4a3a2c", "#a07850" };
        public static readonly string[] DOG_COLOURS = { "#b78a55", "#c9a06a", "#2a2522", "#8a6a48", "#d8c3a0" };

        static void Leg(Kit kb, double x, double z, double h, double t, string c) => kb.Box(x - t / 2, x + t / 2, 0, h, z - t / 2, z + t / 2, c, faces: "xXzZ");

        static void Legs(Kit kb, double x, double z, double h, double t, string c)
        {
            Leg(kb, -x, -z, h, t, c);
            Leg(kb, x, -z, h, t, c);
            Leg(kb, -x, z, h, t, c);
            Leg(kb, x, z, h, t, c);
        }

        /// <summary>Zebu cow. pose: 'graze' | 'stand' | 'lie'.</summary>
        public static void Cow(Kit kb, string color, string pose = "stand")
        {
            const string dark = "#3b3631";
            bool lie = pose == "lie";
            double y = lie ? 0.15 : 0.78;
            if (!lie) Legs(kb, 0.22, 0.55, 0.85, 0.14, color);
            kb.Shape("sphere:8", 0, y + 0.42, 0, 0.36, 0.38, 0.85, color);
            kb.Shape("ico", 0, y + 0.8, -0.45, 0.22, 0.2, 0.25, color); // hump
            bool graze = pose == "graze";
            double hy = graze ? y + 0.05 : y + 0.75, hz = graze ? -1.15 : -1.05;
            kb.Rod(0, y + 0.55, -0.7, 0, hy + 0.05, hz + 0.1, 0.28, color); // neck
            kb.OBox(0, hy, hz, 0.24, 0.26, 0.5, 0, graze ? 1.1 : 0.2, 0, color); // head
            kb.OBox(0, hy - (graze ? 0.22 : 0.08), hz - (graze ? 0.1 : 0.24), 0.18, 0.14, 0.14, 0, 0, 0, dark); // muzzle
            for (int s = -1; s <= 1; s += 2) kb.Rod(s * 0.08, hy + 0.12, hz + 0.15, s * 0.2, hy + 0.35, hz + 0.2, 0.05, "#c9bba0"); // horns
            kb.Rod(0, y + 0.7, 0.8, 0, y - 0.15, 0.95, 0.05, color); // tail
        }

        /// <summary>Water buffalo.</summary>
        public static void Buffalo(Kit kb, string pose = "stand")
        {
            const string c = "#262422";
            bool lie = pose == "lie";
            double y = lie ? 0.15 : 0.72;
            if (!lie) Legs(kb, 0.25, 0.6, 0.8, 0.17, c);
            kb.Shape("sphere:8", 0, y + 0.45, 0, 0.46, 0.45, 0.95, c);
            bool graze = pose == "graze";
            double hy = graze ? y + 0.05 : y + 0.55, hz = graze ? -1.2 : -1.15;
            kb.Rod(0, y + 0.5, -0.8, 0, hy + 0.05, hz + 0.1, 0.34, c);
            kb.OBox(0, hy, hz, 0.3, 0.3, 0.55, 0, graze ? 1.1 : 0.3, 0, c);
            for (int s = -1; s <= 1; s += 2)
            {
                kb.Rod(s * 0.12, hy + 0.15, hz + 0.1, s * 0.45, hy + 0.18, hz + 0.35, 0.07, "#4a453e");
                kb.Rod(s * 0.45, hy + 0.18, hz + 0.35, s * 0.35, hy + 0.35, hz + 0.6, 0.06, "#4a453e");
            }
        }

        /// <summary>Goat.</summary>
        public static void Goat(Kit kb, string color, string pose = "graze")
        {
            Legs(kb, 0.1, 0.25, 0.45, 0.06, "#3a332c");
            kb.Shape("sphere:6", 0, 0.62, 0, 0.18, 0.2, 0.4, color);
            bool graze = pose == "graze";
            kb.OBox(0, graze ? 0.32 : 0.82, -0.5, 0.13, 0.15, 0.28, 0, graze ? 1.2 : 0.4, 0, color);
            for (int s = -1; s <= 1; s += 2) kb.Rod(s * 0.05, graze ? 0.45 : 0.95, -0.42, s * 0.12, graze ? 0.55 : 1.08, -0.3, 0.025, "#5a5048"); // horns
        }

        /// <summary>Pariah dog, standing or curled up asleep.</summary>
        public static void Dog(Kit kb, string color, string pose = "lie")
        {
            if (pose == "lie")
            {
                kb.Shape("sphere:6", 0, 0.2, 0, 0.32, 0.2, 0.45, color);
                kb.Shape("sphere:6", 0.15, 0.22, -0.4, 0.13, 0.12, 0.17, color);
                return;
            }
            Legs(kb, 0.08, 0.25, 0.38, 0.06, color);
            kb.Shape("sphere:6", 0, 0.48, 0, 0.14, 0.15, 0.36, color);
            kb.OBox(0, 0.65, -0.42, 0.13, 0.13, 0.25, 0, 0.2, 0, color);
            for (int s = -1; s <= 1; s += 2) kb.Tri(s * 0.04, 0.72, -0.38, s * 0.1, 0.72, -0.4, s * 0.07, 0.84, -0.39, color);
            kb.Rod(0, 0.55, 0.33, 0, 0.72, 0.5, 0.04, color);
        }

        /// <summary>Cattle egret.</summary>
        public static void Egret(Kit kb)
        {
            const string w = "#f4f2ea";
            kb.Rod(-0.03, 0, 0, -0.03, 0.32, 0.02, 0.015, "#3a3a30");
            kb.Rod(0.03, 0, 0, 0.03, 0.32, 0.02, 0.015, "#3a3a30");
            kb.Shape("sphere:6", 0, 0.42, 0.02, 0.09, 0.1, 0.17, w);
            kb.Rod(0, 0.45, -0.1, 0, 0.6, -0.14, 0.035, w);
            kb.OBox(0, 0.62, -0.19, 0.05, 0.05, 0.1, 0, 0, 0, w);
            kb.OBox(0, 0.61, -0.27, 0.02, 0.02, 0.08, 0, 0, 0, "#e3b13d");
        }
    }

    // =====================================================================================================
    // props.js (local origin on the ground, front = −z)

    public static class SceneryProps
    {
        const string CONC = "#b9b3a8";

        /// <summary>One straight run of railway boundary wall, len long along local x. ad: index or −1.</summary>
        public static void BoundaryWall(Kit kb, double len, double h, int ad, string color = "#ffffff")
        {
            const double t = 0.23;
            int tile = ad >= 0 ? SceneryTile.AD + ad % SceneryTile.AD_COUNT : SceneryTile.WALL;
            kb.Box(-len / 2, len / 2, -0.6, h, -t / 2, t / 2, color, tile: SceneryTile.WALL, tw: ad >= 0 ? 0 : 3, th: ad >= 0 ? 0 : h + 0.6, front: tile, top: SceneryTile.CONCRETE, topColor: "#a9a39a", faces: "zZY");
            kb.Box(-len / 2 - 0.15, -len / 2 + 0.15, -0.6, h + 0.12, -t / 2 - 0.05, t / 2 + 0.05, "#cfc9be", tile: SceneryTile.CONCRETE); // pillar
        }

        /// <summary>PSC distribution pole with a cross-arm and insulators. Returns the wire attach height.</summary>
        public static double Psc(Kit kb, double h = 9)
        {
            kb.Cyl(0, -0.3, 0, 0.16, 0.09, h, "#a7a39b", 4);
            kb.Box(-0.9, 0.9, h - 0.6, h - 0.5, -0.06, 0.06, "#5d5a55");
            kb.Cyl(-0.8, h - 0.5, 0, 0.05, 0.04, h - 0.3, "#e8e2d6", 5);
            kb.Cyl(0, h - 0.5, 0, 0.05, 0.04, h - 0.3, "#e8e2d6", 5);
            kb.Cyl(0.8, h - 0.5, 0, 0.05, 0.04, h - 0.3, "#e8e2d6", 5);
            return h - 0.32;
        }

        /// <summary>Sagging wire between two world points (kit placed at the origin, yaw 0). a, b = [x, y, z].</summary>
        public static void Wire(Kit kb, double[] a, double[] b, double sag = 0.7, string color = "#262626")
        {
            const int n = 4;
            double px = a[0], py = a[1], pz = a[2];
            for (int i = 1; i <= n; i++)
            {
                double t = (double)i / n;
                double x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), z = a[2] + (b[2] - a[2]) * t;
                kb.Rod(px, py, pz, x, y, z, 0.035, color);
                px = x;
                py = y;
                pz = z;
            }
        }

        /// <summary>Pole-mounted village transformer.</summary>
        public static void Transformer(Kit kb)
        {
            kb.Cyl(-1.2, -0.3, 0, 0.15, 0.09, 9, "#a7a39b", 4);
            kb.Cyl(1.2, -0.3, 0, 0.15, 0.09, 9, "#a7a39b", 4);
            kb.Box(-1.4, 1.4, 3.6, 3.75, -0.5, 0.5, "#4a4a48");
            kb.Box(-0.55, 0.55, 3.75, 5.0, -0.45, 0.45, "#6f7b6c");
            kb.Cyl(-0.3, 5.0, -0.1, 0.06, 0.05, 5.5, "#c79a5b", 5);
            kb.Cyl(0, 5.0, -0.1, 0.06, 0.05, 5.5, "#c79a5b", 5);
            kb.Cyl(0.3, 5.0, -0.1, 0.06, 0.05, 5.5, "#c79a5b", 5);
            kb.Box(-1.4, 1.4, 8.4, 8.5, -0.06, 0.06, "#5d5a55");
        }

        static readonly int[,] Corners4 = { { -1, -1 }, { 1, -1 }, { 1, 1 }, { -1, 1 } };
        static readonly int[,] Sides4 = { { -1, -1, 1, -1 }, { 1, -1, 1, 1 }, { 1, 1, -1, 1 }, { -1, 1, -1, -1 } };

        /// <summary>Lattice mobile tower with antenna panels and a dish, plus its equipment shelter.</summary>
        public static void MobileTower(Kit kb, double h, Func<double> rand)
        {
            double b = h * 0.09;
            const int levels = 6;
            double Half(double y) => b * (1 - y / h * 0.75);
            for (int i = 0; i < 4; i++)
            {
                int sx = Corners4[i, 0], sz = Corners4[i, 1];
                kb.Rod(sx * Half(0), 0, sz * Half(0), sx * Half(h), h, sz * Half(h), 0.18, "#8e9498");
            }
            for (int l = 1; l <= levels; l++)
            {
                double y0 = (double)(l - 1) / levels * h, y1 = (double)l / levels * h;
                double a = Half(y0), c = Half(y1);
                for (int i = 0; i < 4; i++)
                {
                    int x0 = Sides4[i, 0], z0 = Sides4[i, 1], x1 = Sides4[i, 2], z1 = Sides4[i, 3];
                    kb.Rod(x0 * c, y1, z0 * c, x1 * c, y1, z1 * c, 0.08, "#8e9498");
                    kb.Rod(x0 * a, y0, z0 * a, x1 * c, y1, z1 * c, 0.06, "#8e9498");
                }
            }
            double t = Half(h);
            for (int k = 0; k < 6; k++)
            {
                double ang = k / 6.0 * Math.PI * 2;
                kb.OBox(Math.Sin(ang) * (t + 0.4), h - 1.6 - k % 2 * 2.2, Math.Cos(ang) * (t + 0.4), 0.45, 1.8, 0.14, ang, 0, 0, "#f1f1ee");
            }
            kb.Shape("cyl:10", t + 0.3, h - 6, 0, 0.6, 0.12, 0.6, "#e8e8e4", roll: Math.PI / 2, yaw: rand() * 6.28);
            kb.Cyl(0, h, 0, 0.05, 0.05, h + 1.2, "#c62828", 4); // aviation-light mast
            kb.Box(b + 1, b + 4.2, 0, 2.7, -1.6, 1.6, "#e7e3da", top: SceneryTile.CONCRETE);
        }

        /// <summary>Fixed-chimney brick kiln (bhatta).</summary>
        public static void BrickKiln(Kit kb, Func<double> rand)
        {
            double L = 55 + rand() * 25, W = 22 + rand() * 6;
            kb.Box(-L / 2, L / 2, -0.5, 3.6, -W / 2, W / 2, "#ffffff", tile: SceneryTile.BRICK, tw: 4, th: 3, top: SceneryTile.PLAIN, topColor: "#5d4a3d");
            kb.Box(-L / 2 + 3, L / 2 - 3, 3.6, 4.4, -W / 2 + 3, W / 2 - 3, "#4b3d33"); // ash cover on top
            double cx = (rand() - 0.5) * L * 0.4;
            kb.Cyl(cx, 0, W / 2 + 6, 2.6, 1.3, 33 + rand() * 6, "#ffffff", 10, tile: SceneryTile.BRICK);
            kb.Cyl(cx, 32, W / 2 + 6, 1.45, 1.45, 34 + rand() * 6, "#2a2522", 10);
            for (int k = 0; k < 6; k++)
            {
                double x = -L / 2 + 6 + k * (L / 6);
                kb.Box(x - 3.5, x + 3.5, -0.2, 1.4, -W / 2 - 14, -W / 2 - 10, k % 2 != 0 ? "#c49a76" : "#ffffff", tile: k % 2 != 0 ? SceneryTile.PLAIN : SceneryTile.BRICK, tw: 4, th: 3);
            }
            kb.Box(L / 2 + 3, L / 2 + 7, 0, 2.4, -3, 3, "#2a2522"); // coal heap
        }

        /// <summary>Haystack.</summary>
        public static void Haystack(Kit kb, Func<double> rand)
        {
            double r = 1.6 + rand() * 1.4;
            double h = 2.4 + rand() * 1.6;
            kb.Cyl(0, -0.2, 0, r, r * 1.05, h * 0.55, "#ffffff", 8, tile: SceneryTile.HAY);
            kb.Shape("cone:8", 0, h * 0.55 + h * 0.25, 0, r * 1.08, h * 0.5, r * 1.08, "#ffffff", tile: SceneryTile.HAY, uvScale: 3);
            kb.Cyl(0, h * 0.9, 0, 0.07, 0.04, h + 0.6, "#6b4a2e", 4);
        }

        /// <summary>Dung cakes stacked into a beehive.</summary>
        public static void DungStack(Kit kb, Func<double> rand)
        {
            double r = 1.1 + rand() * 0.8;
            kb.Cyl(0, -0.1, 0, r, r * 0.92, 1.3, "#ffffff", 8, tile: SceneryTile.DUNG);
            kb.Shape("dome:8", 0, 1.3, 0, r * 0.92, r * 0.9, r * 0.92, "#ffffff", tile: SceneryTile.DUNG, uvScale: 3);
        }

        /// <summary>Hand pump on a little concrete apron.</summary>
        public static void HandPump(Kit kb)
        {
            kb.Box(-0.9, 0.9, -0.1, 0.12, -0.9, 0.9, "#a9a49b", tile: SceneryTile.CONCRETE);
            kb.Cyl(0, 0.12, 0, 0.09, 0.09, 1.0, "#2f5aa0", 6);
            kb.Box(-0.13, 0.13, 0.95, 1.25, -0.13, 0.13, "#2f5aa0");
            kb.Rod(0, 0.75, -0.12, 0, 0.75, -0.5, 0.05, "#2f5aa0"); // spout
            kb.Rod(0, 1.15, 0.1, 0, 1.4, 1.0, 0.05, "#2f5aa0"); // handle
        }

        /// <summary>Rope cot (charpai).</summary>
        public static void Charpai(Kit kb, Func<double> rand)
        {
            const string c = "#7a5634";
            if (rand() < 0.5)
            {
                kb.Box(-0.9 - 0.05, -0.9 + 0.05, 0, 0.45, -0.42 - 0.05, -0.42 + 0.05, c);
                kb.Box(0.9 - 0.05, 0.9 + 0.05, 0, 0.45, -0.42 - 0.05, -0.42 + 0.05, c);
                kb.Box(-0.9 - 0.05, -0.9 + 0.05, 0, 0.45, 0.42 - 0.05, 0.42 + 0.05, c);
                kb.Box(0.9 - 0.05, 0.9 + 0.05, 0, 0.45, 0.42 - 0.05, 0.42 + 0.05, c);
                kb.Box(-0.95, 0.95, 0.4, 0.46, -0.45, 0.45, "#cdbb92");
            }
            else
            {
                kb.OBox(0, 0.85, 0, 1.9, 0.08, 0.9, 0, 0, 1.25, "#cdbb92");
            }
        }

        /// <summary>Small roadside shrine. style: 'north' | 'south'.</summary>
        public static void Shrine(Kit kb, string style, Func<double> rand)
        {
            kb.Box(-0.9, 0.9, -0.1, 0.4, -0.9, 0.9, "#d8d2c6", tile: SceneryTile.CONCRETE);
            kb.Box(-0.6, 0.6, 0.4, 1.6, -0.6, 0.6, style == "south" ? "#ffffff" : "#f2ede2", tile: style == "south" ? SceneryTile.STRIPES : SceneryTile.PLAIN, tw: 1.2, th: 1.2);
            kb.Box(-0.3, 0.3, 0.6, 1.3, -0.63, -0.6, "#2a1e16", faces: "z");
            kb.Shape("cone:6", 0, 2.1, 0, 0.62, 1.0, 0.62, "#e8701a");
            kb.Cyl(0.7, 0, 0.7, 0.03, 0.03, 4.2, "#6b4a2e", 4);
            kb.Tri(0.7, 4.2, 0.7, 0.7, 3.6, 0.7, 1.6 + rand() * 0.2, 3.95, 0.7, "#ff7a00");
            kb.Tri(0.7, 3.6, 0.7, 0.7, 4.2, 0.7, 1.6, 3.95, 0.7, "#ff7a00");
        }

        static readonly string[] GopuramCols = { "#e7c28a", "#d79a6a", "#efd8a6", "#dba273" };

        /// <summary>Village place of worship. kind: 'temple' | 'templeSouth' | 'mosque' | 'chapel'.</summary>
        public static void Worship(Kit kb, string kind, Func<double> rand)
        {
            const int PLAIN = SceneryTile.PLAIN, CONCRETE = SceneryTile.CONCRETE;
            if (kind == "temple")
            {
                kb.Box(-5, 5, -0.3, 0.9, -5, 5, "#d9d2c4", tile: CONCRETE, top: CONCRETE);
                kb.Box(-2.6, 2.6, 0.9, 5, -2.6, 2.6, "#f4efe4", top: PLAIN);
                kb.Box(-1.8, 1.8, 0.9, 4, -5, -2.6, "#f4efe4"); // mandapa porch
                kb.Box(-0.6, 0.6, 0.9, 2.8, -5.03, -5, "#3b2a1d", faces: "z");
                for (int k = 0; k < 6; k++)
                {
                    double r = 2.5 - k * 0.36;
                    kb.Box(-r, r, 5 + k * 1.1, 5 + (k + 1) * 1.1, -r, r, k % 2 != 0 ? "#f0e6cf" : "#f6efde", top: PLAIN);
                }
                kb.Shape("ico", 0, 12, 0, 0.55, 0.4, 0.55, "#d6a640");
                kb.Cyl(0, 12.2, 0, 0.04, 0.04, 15.2, "#6b4a2e", 4);
                kb.Tri(0, 15.2, 0, 0, 14.3, 0, 1.6, 14.75, 0, "#ff6f00");
                kb.Tri(0, 14.3, 0, 0, 15.2, 0, 1.6, 14.75, 0, "#ff6f00");
            }
            else if (kind == "templeSouth")
            {
                kb.Box(-6, 6, -0.4, 3.2, -6, 6, "#ffffff", tile: SceneryTile.STRIPES, tw: 2, th: 3.6, faces: "xXzZ");
                double w = 4.2, d = 3, y = 3.2;
                kb.Box(-w, w, -0.2, y, -6.3, -6 + d, "#efe0c0", top: PLAIN);
                for (int k = 0; k < 4; k++)
                {
                    kb.Box(-w, w, y, y + 1.6, -6.3, -6 + d, GopuramCols[k], top: PLAIN);
                    y += 1.6;
                    w *= 0.82;
                    d *= 0.82;
                }
                kb.Gable(-w, w, y, y + 1.4, -6.3, -6 + d, "#d79a6a", PLAIN, "#d79a6a");
                kb.Box(-2.5, 2.5, 0, 4, -1, 4, "#f3ead6", top: PLAIN);
            }
            else if (kind == "mosque")
            {
                kb.Box(-5, 5, -0.3, 0.6, -5, 5, "#d9d2c4", tile: CONCRETE, top: CONCRETE);
                kb.Box(-4, 4, 0.6, 5, -3, 4, "#f4f2ec", top: PLAIN);
                for (int k = -1; k <= 1; k++) kb.Box(k * 2.6 - 0.8, k * 2.6 + 0.8, 0.6, 3.2, -3.03, -3, "#2f6f4f", faces: "z");
                kb.Shape("dome:10", 0, 5, 0.5, 2.6, 2.9, 2.6, "#f4f2ec");
                kb.Shape("cone:6", 0, 8.4, 0.5, 0.15, 0.8, 0.15, "#d6a640");
                for (int i = -1; i <= 1; i += 2)
                {
                    double x = i * 4.4;
                    kb.Cyl(x, 0.6, -3.4, 0.45, 0.35, 10, "#f4f2ec", 8);
                    kb.Shape("dome:8", x, 10, -3.4, 0.5, 0.7, 0.5, "#2f8f5f");
                }
            }
            else
            {
                kb.Box(-3.5, 3.5, 0, 6, -6, 6, "#f6f4ee", top: PLAIN);
                kb.Gable(-3.9, 3.9, 6, 8.6, -6.3, 6.3, "#ffffff", SceneryTile.ROOF_TILES, "#f6f4ee", PLAIN, 2);
                kb.Box(-3.6, 3.6, 0, 9.5, -6.4, -5.9, "#f6f4ee");
                kb.Box(-0.12, 0.12, 9.5, 11.3, -6.25, -6.0, "#d2b057");
                kb.Box(-0.55, 0.55, 10.5, 10.75, -6.25, -6.0, "#d2b057");
                kb.Box(-0.9, 0.9, 0, 3.2, -6.43, -6.4, "#4a3020", faces: "z");
            }
        }

        /// <summary>Village overhead water tank on concrete columns.</summary>
        public static void WaterTower(Kit kb, Func<double> rand)
        {
            double h = 13 + rand() * 6;
            const int legs = 6;
            for (int k = 0; k < legs; k++)
            {
                double a = (double)k / legs * Math.PI * 2;
                kb.Cyl(Math.Sin(a) * 2.6, -0.3, Math.Cos(a) * 2.6, 0.28, 0.28, h, CONC, 5);
            }
            kb.Cyl(0, h * 0.35, 0, 2.9, 2.9, h * 0.35 + 0.3, CONC, 8, open: true);
            kb.Cyl(0, h * 0.7, 0, 2.9, 2.9, h * 0.7 + 0.3, CONC, 8, open: true);
            kb.Cyl(0, h, 0, 2.2, 4.2, h + 2.2, "#c8c2b6", 10, tile: SceneryTile.CONCRETE);
            kb.Cyl(0, h + 2.2, 0, 4.2, 4.2, h + 5.5, "#d6d0c4", 10, tile: SceneryTile.CONCRETE);
            kb.Shape("cone:10", 0, h + 6.1, 0, 4.3, 1.2, 4.3, "#bdb7ab");
        }

        /// <summary>Chai stall.</summary>
        public static void ChaiStall(Kit kb)
        {
            kb.Box(-1.2, 1.2, 0, 1.05, -0.6, 0.6, "#7a5634");
            kb.Box(-1.25, 1.25, 1.05, 1.12, -0.65, 0.65, "#bfa27a");
            kb.Cyl(-0.6, 1.12, 0, 0.2, 0.2, 1.25, "#3a3a3a", 6);
            kb.Cyl(-0.6, 1.25, 0, 0.16, 0.12, 1.5, "#b8b8b0", 6); // kettle
            for (int i = -1; i <= 1; i += 2)
                for (int j = -1; j <= 1; j += 2)
                {
                    double x = i * 1.15, z = j * 0.55;
                    kb.Box(x - 0.05, x + 0.05, 0, 2.3, z - 0.05, z + 0.05, "#6b4a2e");
                }
            kb.Slope(-1.5, 1.5, -1.3, 2.2, 0.9, 2.5, "#ffffff", SceneryTile.TIN, 2);
            kb.Slope(1.5, -1.5, 0.9, 2.5, -1.3, 2.2, "#6d7275");
            kb.Box(-1.3, 1.3, 2.25, 2.65, -1.32, -1.28, "#ffffff", tile: SceneryTile.SIGN + 1, faces: "z"); // "CHAI" board
            kb.Box(-1.0, 1.0, 0.42, 0.5, -2.1, -1.8, "#6b4a2e"); // bench
            kb.Box(-0.9 - 0.05, -0.9 + 0.05, 0, 0.42, -2.0, -1.9, "#6b4a2e");
            kb.Box(0.9 - 0.05, 0.9 + 0.05, 0, 0.42, -2.0, -1.9, "#6b4a2e");
        }
    }
}
