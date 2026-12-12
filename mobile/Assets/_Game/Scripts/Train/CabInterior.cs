// CabInterior — driver's cab of a three-phase loco (WAP-7 / WAG-9), shown only in cab view (the exterior
// body is hidden then). Port of web/src/game/components/Train/CabInterior.jsx: same geometry, same numbers.
// Original procedural model; layout after the IRFCA "Under the hood – WAP7" album captions (K. Kagzi, 2009)
// and RDSO documents — every source is listed in web/docs/ASSET_CREDITS.md "Cab interior":
//   · LP on the LEFT, assistant (ALP) on the right with his own truncated desk
//   · light-grey desk; black Panels B (gauges) · A (meters, lamps, switches, red-on-yellow EMERGENCY STOP)
//     · C (DDU, switches, buzzer), angled to the LP
//   · yellow SA9 independent-brake handle on a low pedestal at the far left, the A9 train-brake plate with
//     its zones, the black-ball TE/BE stick
//   · speedometer box on the centre pillar, Kavach DMI above Panel B (RDSO RM/0197)
//   · floor pedals SANDING · PVEF · VIGILANCE, blue high-back seats, corner fans, back-wall door to the
//     machine-room corridor, folding inspector's seat 75 cm above the floor (RDSO MS/0494)
// GAME APPROXIMATIONS (as on the web): all dimensions (no cab drawing was found), the side of the corridor
// door, the TE/BE sense (TE forward) and the reverser's form.
//
// As on the web EVERY player loco gets this one cab; it was built for the 20.56 m body and is moved along
// the loco so it sits at a shorter or longer loco's real nose (web cabShift).
//
// CabGeometry builds everything in WEB vehicle coordinates (x forward, y up from the rail top, z right) with
// the web's own numbers, then converts to the Unity vehicle frame (web.z, web.y, web.x) and winds every
// triangle for Unity. It is pure C# (no engine objects), so it can be checked outside Unity.
//
// Cost in cab view: 9 draw calls (static cab 1, panel faces 1, handles 4, wipers 2, lamp 1), about 2.8k
// triangles, one 1024 x 512 RGBA32 texture without mipmaps (2 MB on the GPU, 2 MB CPU copy) plus two
// 2 MB pixel buffers in CabDisplays. Nothing is built until cab view is first shown; nothing runs outside it.

using System;
using System.Collections.Generic;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using UnityEngine;

namespace BharatRailSim.Train
{
    /// <summary>Plain mesh arrays (Unity vehicle frame after CabBuilder.Finish).</summary>
    public sealed class CabMeshData
    {
        public readonly List<Vector3> vertices = new List<Vector3>();
        public readonly List<Vector3> normals = new List<Vector3>();
        public readonly List<Color32> colors = new List<Color32>();
        public readonly List<Vector2> uvs = new List<Vector2>();
        public readonly List<int> triangles = new List<int>();
    }

    /// <summary>A rotation/scale + translation in web coordinates (three.js Matrix4 without the last row).</summary>
    public struct CabXf
    {
        public Vector3 c0, c1, c2, t; // columns

        public static readonly CabXf Identity = new CabXf { c0 = new Vector3(1, 0, 0), c1 = new Vector3(0, 1, 0), c2 = new Vector3(0, 0, 1) };

        public Vector3 Dir(Vector3 p) => c0 * p.x + c1 * p.y + c2 * p.z;
        public Vector3 Point(Vector3 p) => c0 * p.x + c1 * p.y + c2 * p.z + t;

        public static CabXf Mul(CabXf a, CabXf b) =>
            new CabXf { c0 = a.Dir(b.c0), c1 = a.Dir(b.c1), c2 = a.Dir(b.c2), t = a.Point(b.t) };

        public static CabXf Translate(Vector3 p)
        {
            CabXf m = Identity;
            m.t = p;
            return m;
        }

        /// <summary>three.js compose(position, Euler(x, y, z, 'XYZ'), scale): R = Rx · Ry · Rz.</summary>
        public static CabXf Trs(Vector3 pos, float ex, float ey, float ez, Vector3 scale)
        {
            float a = (float)Math.Cos(ex), b = (float)Math.Sin(ex);
            float c = (float)Math.Cos(ey), d = (float)Math.Sin(ey);
            float e = (float)Math.Cos(ez), f = (float)Math.Sin(ez);
            // three.js Matrix4.makeRotationFromEuler, order XYZ
            return new CabXf
            {
                c0 = new Vector3(c * e, a * f + b * d * e, b * f - a * d * e) * scale.x,
                c1 = new Vector3(-c * f, a * e - b * d * f, b * e + a * d * f) * scale.y,
                c2 = new Vector3(d, -b * c, a * c) * scale.z,
                t = pos,
            };
        }

        /// <summary>three.js makeBasis(x, y, z).setPosition(p).</summary>
        public static CabXf Basis(Vector3 x, Vector3 y, Vector3 z, Vector3 p) => new CabXf { c0 = x, c1 = y, c2 = z, t = p };

        /// <summary>three.js compose(p, Quaternion.setFromUnitVectors((0,1,0), dir), 1): the shortest turn of +Y onto dir.</summary>
        public static CabXf YTo(Vector3 dir, Vector3 p)
        {
            Vector3 y = new Vector3(0, 1, 0);
            float cos = Vector3.Dot(y, dir);
            Vector3 k = Vector3.Cross(y, dir);
            float sin = k.magnitude;
            if (sin < 1e-6f)
            {
                CabXf m = Identity;
                if (cos < 0f) { m.c1 = new Vector3(0, -1, 0); m.c2 = new Vector3(0, 0, -1); }
                m.t = p;
                return m;
            }
            k /= sin;
            return new CabXf { c0 = Rodrigues(new Vector3(1, 0, 0), k, cos, sin), c1 = Rodrigues(y, k, cos, sin), c2 = Rodrigues(new Vector3(0, 0, 1), k, cos, sin), t = p };
        }

        private static Vector3 Rodrigues(Vector3 v, Vector3 k, float cos, float sin) =>
            v * cos + Vector3.Cross(k, v) * sin + k * (Vector3.Dot(k, v) * (1f - cos));
    }

    /// <summary>The web ModelBuilder for the shapes the cab uses: boxes, cylinders, spheres, merged with a
    /// colour per vertex. Works in web coordinates; Finish() converts to the Unity vehicle frame.</summary>
    public sealed class CabBuilder
    {
        private readonly CabMeshData d = new CabMeshData();
        private readonly List<Vector3> lp = new List<Vector3>(), ln = new List<Vector3>();
        private readonly List<int> lt = new List<int>();
        private static readonly Vector3 One = new Vector3(1, 1, 1);

        private void Commit(uint color, CabXf m, Vector3 scale)
        {
            int b0 = d.vertices.Count;
            Color32 c = CabCanvas.Hex(color);
            Vector3 inv = new Vector3(1f / (scale.x * scale.x), 1f / (scale.y * scale.y), 1f / (scale.z * scale.z));
            for (int i = 0; i < lp.Count; i++)
            {
                d.vertices.Add(m.Point(lp[i]));
                Vector3 n = ln[i];
                d.normals.Add(m.Dir(new Vector3(n.x * inv.x, n.y * inv.y, n.z * inv.z)).normalized);
                d.colors.Add(c);
                d.uvs.Add(new Vector2(0, 0));
            }
            for (int i = 0; i < lt.Count; i++) d.triangles.Add(b0 + lt[i]);
            lp.Clear(); ln.Clear(); lt.Clear();
        }

        private void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 e, Vector3 n)
        {
            int i = lp.Count;
            lp.Add(a); lp.Add(b); lp.Add(c); lp.Add(e);
            ln.Add(n); ln.Add(n); ln.Add(n); ln.Add(n);
            lt.Add(i); lt.Add(i + 1); lt.Add(i + 2); lt.Add(i); lt.Add(i + 2); lt.Add(i + 3);
        }

        private void BoxGeo(float w, float h, float dd)
        {
            float x = w / 2f, y = h / 2f, z = dd / 2f;
            Quad(new Vector3(x, -y, -z), new Vector3(x, y, -z), new Vector3(x, y, z), new Vector3(x, -y, z), new Vector3(1, 0, 0));
            Quad(new Vector3(-x, -y, -z), new Vector3(-x, -y, z), new Vector3(-x, y, z), new Vector3(-x, y, -z), new Vector3(-1, 0, 0));
            Quad(new Vector3(-x, y, -z), new Vector3(-x, y, z), new Vector3(x, y, z), new Vector3(x, y, -z), new Vector3(0, 1, 0));
            Quad(new Vector3(-x, -y, -z), new Vector3(x, -y, -z), new Vector3(x, -y, z), new Vector3(-x, -y, z), new Vector3(0, -1, 0));
            Quad(new Vector3(-x, -y, z), new Vector3(x, -y, z), new Vector3(x, y, z), new Vector3(-x, y, z), new Vector3(0, 0, 1));
            Quad(new Vector3(-x, -y, -z), new Vector3(-x, y, -z), new Vector3(x, y, -z), new Vector3(x, -y, -z), new Vector3(0, 0, -1));
        }

        /// <summary>Web b.box([x0, x1], [y0, y1], [z0, z1], color).</summary>
        public void Box(float x0, float x1, float y0, float y1, float z0, float z1, uint color)
        {
            BoxGeo(x1 - x0, y1 - y0, z1 - z0);
            Commit(color, CabXf.Translate(new Vector3((x0 + x1) / 2f, (y0 + y1) / 2f, (z0 + z1) / 2f)), One);
        }

        /// <summary>Web b.add(new BoxGeometry(w, h, d), { color, position, rotation }).</summary>
        public void BoxAt(float w, float h, float dd, uint color, Vector3 pos, float ex = 0f, float ey = 0f, float ez = 0f)
        {
            BoxGeo(w, h, dd);
            Commit(color, CabXf.Trs(pos, ex, ey, ez, One), One);
        }

        /// <summary>Web b.add(new BoxGeometry(w, h, d), { color, position, rotation, matrix }).</summary>
        public void BoxIn(CabXf outer, float w, float h, float dd, uint color, Vector3 pos, float ex = 0f, float ey = 0f, float ez = 0f)
        {
            BoxGeo(w, h, dd);
            Commit(color, CabXf.Mul(outer, CabXf.Trs(pos, ex, ey, ez, One)), One);
        }

        // three.js CylinderGeometry(radiusTop, radiusBottom, height, radialSegments): axis +Y, with both caps
        private void CylGeo(float rTop, float rBot, float len, int seg)
        {
            float h = len / 2f, slope = (rBot - rTop) / len;
            int b0 = lp.Count;
            for (int i = 0; i <= seg; i++)
            {
                float th = i / (float)seg * 2f * (float)Math.PI;
                float s = (float)Math.Sin(th), c = (float)Math.Cos(th);
                Vector3 n = new Vector3(s, slope, c).normalized;
                lp.Add(new Vector3(rTop * s, h, rTop * c)); ln.Add(n);
                lp.Add(new Vector3(rBot * s, -h, rBot * c)); ln.Add(n);
            }
            for (int i = 0; i < seg; i++)
            {
                int a = b0 + i * 2;
                lt.Add(a); lt.Add(a + 1); lt.Add(a + 3);
                lt.Add(a); lt.Add(a + 3); lt.Add(a + 2);
            }
            for (int cap = 0; cap < 2; cap++)
            {
                float r = cap == 0 ? rTop : rBot, y = cap == 0 ? h : -h;
                if (r <= 0f) continue;
                Vector3 n = new Vector3(0, cap == 0 ? 1 : -1, 0);
                int c0 = lp.Count;
                lp.Add(new Vector3(0, y, 0)); ln.Add(n);
                for (int i = 0; i <= seg; i++)
                {
                    float th = i / (float)seg * 2f * (float)Math.PI;
                    lp.Add(new Vector3(r * (float)Math.Sin(th), y, r * (float)Math.Cos(th))); ln.Add(n);
                }
                for (int i = 0; i < seg; i++) { lt.Add(c0); lt.Add(c0 + 1 + i); lt.Add(c0 + 2 + i); }
            }
        }

        /// <summary>Web b.cylinder({ radius | radiusTop/radiusBottom, length, axis, segments, position, color }).</summary>
        public void Cylinder(float rTop, float rBot, float len, Vector3 pos, uint color, int seg = 12, char axis = 'y')
        {
            CylGeo(rTop, rBot, len, seg);
            float half = (float)Math.PI / 2f;
            Commit(color, axis == 'x' ? CabXf.Trs(pos, 0, 0, half, One) : axis == 'z' ? CabXf.Trs(pos, half, 0, 0, One) : CabXf.Translate(pos), One);
        }

        /// <summary>Web b.add(new CylinderGeometry(rTop, rBot, len, seg), { color, matrix }).</summary>
        public void CylinderIn(CabXf m, float rTop, float rBot, float len, int seg, uint color)
        {
            CylGeo(rTop, rBot, len, seg);
            Commit(color, m, One);
        }

        /// <summary>Web b.add(new SphereGeometry(r, wSeg, hSeg, 0, 2π, 0, thetaLength), { color, position, scale, matrix }).</summary>
        public void Sphere(float r, int wSeg, int hSeg, float thetaLength, uint color, Vector3 pos, Vector3 scale, CabXf outer)
        {
            int b0 = lp.Count;
            for (int iy = 0; iy <= hSeg; iy++)
            {
                float th = iy / (float)hSeg * thetaLength;
                for (int ix = 0; ix <= wSeg; ix++)
                {
                    float ph = ix / (float)wSeg * 2f * (float)Math.PI;
                    Vector3 n = new Vector3(-(float)Math.Cos(ph) * (float)Math.Sin(th), (float)Math.Cos(th), (float)Math.Sin(ph) * (float)Math.Sin(th));
                    lp.Add(n * r); ln.Add(n);
                }
            }
            for (int iy = 0; iy < hSeg; iy++)
                for (int ix = 0; ix < wSeg; ix++)
                {
                    int a = b0 + iy * (wSeg + 1) + ix, b = a + wSeg + 1;
                    if (iy != 0) { lt.Add(a); lt.Add(b); lt.Add(a + 1); }
                    lt.Add(a + 1); lt.Add(b); lt.Add(b + 1);
                }
            Commit(color, CabXf.Mul(outer, CabXf.Trs(pos, 0, 0, 0, scale)), scale);
        }

        /// <summary>A textured quad (panel face): corners in web coordinates, UVs, one normal.</summary>
        public void TexturedQuad(Vector3 p00, Vector3 p10, Vector3 p11, Vector3 p01, Vector2 u00, Vector2 u10, Vector2 u11, Vector2 u01, Vector3 normal)
        {
            int i = d.vertices.Count;
            d.vertices.Add(p00); d.vertices.Add(p10); d.vertices.Add(p11); d.vertices.Add(p01);
            d.uvs.Add(u00); d.uvs.Add(u10); d.uvs.Add(u11); d.uvs.Add(u01);
            Color32 white = new Color32(255, 255, 255, 255);
            for (int k = 0; k < 4; k++) { d.normals.Add(normal); d.colors.Add(white); }
            d.triangles.Add(i); d.triangles.Add(i + 1); d.triangles.Add(i + 2);
            d.triangles.Add(i); d.triangles.Add(i + 2); d.triangles.Add(i + 3);
        }

        /// <summary>Web vehicle frame -> Unity vehicle frame (VehicleContract.cs).</summary>
        public static Vector3 ToUnity(Vector3 web) => new Vector3(web.z, web.y, web.x);

        /// <summary>Convert to the Unity frame and wind every triangle so its front faces along its normals
        /// (the axis swap mirrors the model, which would turn every web triangle inside out).</summary>
        public CabMeshData Finish()
        {
            for (int i = 0; i < d.vertices.Count; i++)
            {
                d.vertices[i] = ToUnity(d.vertices[i]);
                d.normals[i] = ToUnity(d.normals[i]);
            }
            for (int i = 0; i < d.triangles.Count; i += 3)
            {
                int a = d.triangles[i], b = d.triangles[i + 1], c = d.triangles[i + 2];
                Vector3 face = Vector3.Cross(d.vertices[b] - d.vertices[a], d.vertices[c] - d.vertices[a]);
                // Unity front face: clockwise, i.e. cross(b - a, c - a) points at the viewer
                if (Vector3.Dot(face, d.normals[a] + d.normals[b] + d.normals[c]) < 0f)
                {
                    d.triangles[i + 1] = c;
                    d.triangles[i + 2] = b;
                }
            }
            return d;
        }
    }

    /// <summary>A panel frame: canvas pixel (px, py) -> cab coordinates (web CabInterior.jsx frame()).</summary>
    public sealed class CabFrame
    {
        public readonly Vector3 origin, right, up, normal;
        public readonly int[] region;

        public CabFrame(Vector3 origin, Vector3 right, Vector3 up, int[] region)
        {
            this.origin = origin; this.right = right; this.up = up; this.region = region;
            normal = Vector3.Cross(right, up).normalized;
        }

        public Vector3 At(float px, float py, float outBy = 0f) =>
            origin + right * ((px - region[0]) / CabDisplays.PxPerM) + up * ((region[3] - py) / CabDisplays.PxPerM) + normal * outBy;

        public float MidX => (region[0] + region[2]) / 2f;
        public float MidY => (region[1] + region[3]) / 2f;
    }

    /// <summary>The cab's geometry, in the web's numbers. All inputs and frames are web coordinates; the
    /// returned meshes and the *Unity pivots are in the Unity vehicle frame.</summary>
    public static class CabGeometry
    {
        public const float HL = 10.28f;             // web LOCO_DIM.halfLength
        public const float WebLocoLength = 20.56f;  // web FORMATION.locomotive.length (the body the cab was built for)
        // Indian locos have the driver's desk on the LEFT (web local -z).
        public static readonly Vector3 CabEyeWeb = new Vector3(HL - 1.3f, 3.12f, -0.6f);
        public const float CabLookPitchDeg = -3f;

        private const uint WALL = 0xc3c6c1, CEIL = 0xdcd9cf, DESK = 0xc9ccc8, TRIM = 0x7d8388, BLACK = 0x17191b, SEAT = 0x3f5f8f;
        private const float W = 1.48f;   // inner half width
        private const float FLOOR = 1.2f;
        // the instrument band: from the desk's rear edge up to the ledge under the windscreen
        private const float XB = HL - 0.46f; // panel bottom edge (x)
        private const float YB = 2.16f;      // desk top
        private const float XT = HL - 0.25f; // panel top edge (x)
        private const float YT = 2.6f;
        private const float Z_B0 = -1.12f;   // left edge of Panel B
        private const float PPM = CabDisplays.PxPerM;
        private static readonly float CAngle = 25f * (float)Math.PI / 180f; // Panel C turned towards the LP
        public static readonly float WindscreenSlope = (float)Math.Atan2(0.42, 1.1);

        private static Vector3 V(float x, float y, float z) => new Vector3(x, y, z);
        private static Vector3 YawRight(float theta) => V(-(float)Math.Sin(theta), 0, (float)Math.Cos(theta)); // face turned towards the LP
        private static readonly Vector3 UpAB = V(XT - XB, YT - YB, 0).normalized;
        private static readonly Vector3 UpC = V((XT - XB) * (float)Math.Cos(CAngle), YT - YB, (XT - XB) * (float)Math.Sin(CAngle)).normalized;
        private static readonly Vector3 RightC = V(-(float)Math.Sin(CAngle), 0, (float)Math.Cos(CAngle));

        // where every textured face sits
        public static readonly CabFrame FrameB = new CabFrame(V(XB, YB, Z_B0), V(0, 0, 1), UpAB, CabDisplays.RegionB);
        public static readonly CabFrame FrameA = new CabFrame(V(XB, YB, Z_B0 + CabDisplays.RegionA[0] / PPM), V(0, 0, 1), UpAB, CabDisplays.RegionA);
        public static readonly CabFrame FrameC = new CabFrame(V(XB, YB, Z_B0 + CabDisplays.RegionC[0] / PPM), RightC, UpC, CabDisplays.RegionC);
        public static readonly CabFrame FrameD = new CabFrame(V(XB, YB, 0.8f), V(0, 0, 1), UpAB, CabDisplays.RegionD);
        // speedometer box on the centre pillar, turned ~30° towards the LP
        public static readonly CabFrame FrameSpeedo = new CabFrame(V(HL - 0.43f, 2.78f, -0.08f), YawRight(0.52f), V(0, 1, 0), CabDisplays.RegionSpeedo);
        // Kavach DMI on a bracket above Panel B (RDSO RM/0197 Scheme-II)
        public static readonly CabFrame FrameDmi = new CabFrame(V(XT - 0.03f, 2.7f, -1.07f), YawRight(-0.18f), V(0.17f, 1, 0).normalized, CabDisplays.RegionDmi);
        // flat plates on the desk top: canvas "up" = forward (+x)
        public static readonly CabFrame FrameA9 = new CabFrame(V(HL - 0.83f, YB + 0.004f, -1.11f), V(0, 0, 1), V(1, 0, 0), CabDisplays.RegionA9);
        public static readonly CabFrame FrameTebe = new CabFrame(V(HL - 0.89f, YB + 0.004f, -0.22f), V(0, 0, 1), V(1, 0, 0), CabDisplays.RegionTebe);
        // AR PR gauge on a small plate angled up at the left end of the desk
        public static readonly CabFrame FrameArpr = new CabFrame(V(HL - 0.62f, YB + 0.02f, -1.42f), V(0, 0, 1), V(0.5f, 0.86f, 0).normalized, CabDisplays.RegionArpr);
        // pedal labels on the knee-well's back plate
        public static readonly CabFrame FramePedals = new CabFrame(V(HL - 0.603f, 1.5f, -0.97f), V(0, 0, 1), V(0, 1, 0), CabDisplays.RegionPedals);

        public static readonly CabFrame[] Frames = { FrameB, FrameA, FrameC, FrameD, FrameSpeedo, FrameDmi, FrameA9, FrameTebe, FrameArpr, FramePedals };

        // pivots of the moving parts (web coordinates)
        public static Vector3 ThrottlePivotWeb => FrameTebe.At(FrameTebe.MidX, FrameTebe.MidY);
        public static Vector3 ReverserPivotWeb => FrameTebe.At(CabDisplays.RegionTebe[0] + 10, FrameTebe.MidY) + V(0, 0, -0.02f);
        public static Vector3 A9PivotWeb => FrameA9.At(FrameA9.MidX, FrameA9.MidY);
        public static readonly Vector3 HornPivotWeb = V(HL - 0.6f, YB + 0.045f, -0.82f);
        public static readonly float[] WiperZ = { -0.62f, 0.55f };
        public static Vector3 WiperPivotWeb(int i) => V(HL - 0.13f, 2.7f, WiperZ[i]);
        public static readonly Vector3 LampWeb = V(HL - 1.4f, 4.0f, -0.2f);

        /// <summary>Windscreen x at height y.</summary>
        private static float Xs(float y) => HL - 0.08f - (y - 2.62f) / 1.1f * 0.42f;

        /// <summary>Static cab: walls, desks, seats, fittings — one vertex-coloured mesh (web buildCabInterior).</summary>
        public static CabMeshData BuildStatic()
        {
            var b = new CabBuilder();
            float slope = WindscreenSlope;

            // ---- shell: floor, front wall, header, pillars, side walls with windows, back wall, ceiling
            b.Box(HL - 2.6f, HL - 0.05f, FLOOR - 0.05f, FLOOR, -W, W, 0x3a3d40);
            b.Box(HL - 2.55f, HL - 1.0f, FLOOR, FLOOR + 0.01f, -1.2f, 1.2f, 0x2c2f31); // rubber mat
            b.Box(HL - 0.08f, HL, FLOOR, 2.62f, -W, W, WALL);
            b.Box(Xs(3.72f) - 0.5f, Xs(3.72f) + 0.02f, 3.72f, 4.02f, -W, W, WALL);
            // the wide centre pillar between the two panes, and the corner pillars
            b.BoxAt(0.06f, 1.18f, 0.14f, TRIM, V(Xs(3.17f), 3.17f, 0), 0, 0, slope);
            b.BoxAt(0.06f, 1.18f, 0.08f, TRIM, V(Xs(3.17f), 3.17f, -W + 0.04f), 0, 0, slope);
            b.BoxAt(0.06f, 1.18f, 0.08f, TRIM, V(Xs(3.17f), 3.17f, W - 0.04f), 0, 0, slope);
            b.BoxAt(0.28f, 0.02f, 1.1f, 0x22272b, V(Xs(3.65f) - 0.2f, 3.66f, -0.7f), 0, 0, -0.15f); // sun visor
            for (int s = 1; s >= -1; s -= 2)
            {
                float z0 = s > 0 ? W : -W - 0.05f, z1 = s > 0 ? W + 0.05f : -W;
                b.Box(HL - 2.6f, HL - 0.05f, FLOOR, 2.82f, z0, z1, WALL);
                b.Box(HL - 2.6f, HL - 0.05f, 3.58f, 4.02f, z0, z1, WALL);
                b.Box(HL - 2.6f, HL - 1.5f, 2.82f, 3.58f, z0, z1, WALL);
                // window frame and the sliding pane's mullion
                float i0 = s > 0 ? W - 0.03f : -W, i1 = s > 0 ? W : -W + 0.03f;
                b.Box(HL - 1.5f, HL - 0.05f, 2.8f, 2.84f, i0, i1, TRIM);
                b.Box(HL - 1.5f, HL - 0.05f, 3.56f, 3.6f, i0, i1, TRIM);
                b.Box(HL - 0.9f, HL - 0.86f, 2.84f, 3.56f, i0, i1, TRIM);
            }
            b.Box(HL - 2.66f, HL - 2.6f, FLOOR, 4.02f, -W, W, WALL);
            b.Box(HL - 2.66f, HL, 4.02f, 4.08f, -W - 0.05f, W + 0.05f, CEIL);
            // ceiling: an air duct along the cab and two light fittings
            b.Box(HL - 2.6f, HL - 0.6f, 3.9f, 4.02f, -0.16f, 0.16f, 0xaeb1ad);
            b.Box(HL - 1.7f, HL - 1.25f, 3.98f, 4.02f, -0.75f - 0.13f, -0.75f + 0.13f, 0xf4f1e6);
            b.Box(HL - 1.7f, HL - 1.25f, 3.98f, 4.02f, 0.75f - 0.13f, 0.75f + 0.13f, 0xf4f1e6);

            // ---- back wall: corridor door to the machine room, folding inspector's seat (MS/0494)
            b.Box(HL - 2.6f, HL - 2.57f, FLOOR, 3.15f, 0.45f, 1.2f, 0xb7bab5);
            b.Box(HL - 2.57f, HL - 2.56f, 2.4f, 2.95f, 0.62f, 1.03f, 0x2b3036); // door window
            b.Box(HL - 2.57f, HL - 2.53f, 2.0f, 2.06f, 1.05f, 1.12f, 0x8a8d90); // handle
            b.Box(HL - 2.6f, HL - 2.56f, 1.6f, 2.4f, -0.62f - 0.025f, -0.62f + 0.025f, 0x8a8d90); // channels
            b.Box(HL - 2.6f, HL - 2.56f, 1.6f, 2.4f, -0.18f - 0.025f, -0.18f + 0.025f, 0x8a8d90);
            b.Box(HL - 2.56f, HL - 2.5f, 1.95f, 2.42f, -0.6f, -0.2f, 0x3b4a5e); // the seat, folded up

            // ---- LP desk: top, front with a knee-well, pedals
            b.Box(HL - 1.02f, XB + 0.02f, YB - 0.05f, YB, -1.12f, 0.46f, DESK);
            b.Box(HL - 0.75f, XB + 0.02f, YB - 0.05f, YB, -W, -1.12f, DESK); // left end, behind the SA9 pedestal
            b.Box(HL - 1.0f, HL - 0.47f, FLOOR, YB - 0.05f, -1.12f, -0.95f, DESK);
            b.Box(HL - 1.0f, HL - 0.47f, FLOOR, YB - 0.05f, -0.25f, 0.46f, DESK);
            b.Box(HL - 1.0f, HL - 0.47f, 1.95f, YB - 0.05f, -0.95f, -0.25f, DESK); // over the knee-well
            b.Box(HL - 0.6f, HL - 0.47f, FLOOR, 1.95f, -0.95f, -0.25f, 0xb5b8b4); // knee-well back plate
            for (int i = 0; i < 3; i++)
            {
                float z = -0.908f + i * 0.123f;
                b.Cylinder(0.035f, 0.035f, 0.06f, V(HL - 0.62f, 1.36f, z), 0x5c6064, 12, 'x');
                b.Cylinder(0.022f, 0.022f, 0.03f, V(HL - 0.665f, 1.36f, z), 0x9a9ea2, 12, 'x');
            }
            // the ledge under the windscreen, above the panels
            b.Box(XT - 0.005f, HL - 0.08f, YT - 0.005f, 2.625f, -W, W, DESK);
            // black band behind the panels where there is no instrument face (leans with the panels)
            Slab(b, -W, Z_B0);
            // left pedestal with the SA9 independent brake (yellow rotary handle)
            b.Box(HL - 1.2f, HL - 0.75f, FLOOR, 1.98f, -W, -1.12f, DESK);
            b.Box(HL - 1.07f, HL - 0.87f, 1.98f, 1.99f, -1.4f, -1.2f, 0x1c1d1f);
            b.Cylinder(0.07f, 0.07f, 0.05f, V(HL - 0.97f, 2.015f, -1.3f), 0xe8b51c);
            b.Cylinder(0.035f, 0.035f, 0.09f, V(HL - 0.97f, 2.08f, -1.3f), 0xe8b51c);
            b.BoxAt(0.16f, 0.035f, 0.04f, 0x1b1b1b, V(HL - 1.04f, 2.12f, -1.3f), 0, 0.3f, 0);
            // AR PR plate support
            b.Box(HL - 0.66f, HL - 0.5f, YB, YB + 0.03f, -1.44f, -1.26f, 0xa9aca8);
            // emergency stop: a red mushroom on Panel A (the yellow ring is drawn on the canvas)
            {
                CabFrame f = FrameA;
                Vector3 p = f.At(CabDisplays.EmergencyStopX, CabDisplays.EmergencyStopY, 0.012f);
                CabXf m = CabXf.YTo(f.normal, p);
                b.CylinderIn(m, 0.018f, 0.018f, 0.025f, 12, 0x2b2b2b);
                b.Sphere(0.03f, 14, 6, (float)Math.PI / 2f, 0xc81e1e, V(0, 0.012f, 0), V(1, 0.55f, 1), m);
                // toggle levers on Panel A
                for (int i = 0; i < CabDisplays.PanelAToggles.Length; i++)
                {
                    bool up = CabDisplays.PanelAToggleUp(i);
                    Vector3 bas = f.At(CabDisplays.PanelAToggleX0 + i * CabDisplays.PanelAToggleDx, CabDisplays.PanelAToggleY, 0.004f);
                    Vector3 tip = bas + f.normal * 0.022f + f.up * (up ? 0.012f : -0.012f);
                    b.CylinderIn(CabXf.YTo((tip - bas).normalized, (bas + tip) * 0.5f), 0.004f, 0.003f, (tip - bas).magnitude, 6, 0xe1e3e5);
                }
            }
            // speedometer box and its bracket
            {
                CabFrame f = FrameSpeedo;
                float w = (f.region[2] - f.region[0]) / PPM, h = (f.region[3] - f.region[1]) / PPM;
                CabXf m = CabXf.Basis(f.right, f.up, f.normal, f.At(f.MidX, f.MidY));
                b.BoxIn(m, w + 0.04f, h + 0.05f, 0.17f, 0xb9bcb8, V(0, 0.01f, -0.087f));
                b.BoxIn(m, w + 0.04f, 0.03f, 0.08f, 0x8f9396, V(0, h / 2f + 0.05f, -0.05f), 0.5f, 0, 0); // louvred hood
                b.Box(HL - 0.36f, HL - 0.3f, 2.62f, 2.79f, -0.04f, 0.02f, TRIM); // bracket to the pillar
            }
            // Kavach DMI housing
            {
                CabFrame f = FrameDmi;
                float w = (f.region[2] - f.region[0]) / PPM, h = (f.region[3] - f.region[1]) / PPM;
                CabXf m = CabXf.Basis(f.right, f.up, f.normal, f.At(f.MidX, f.MidY));
                b.BoxIn(m, w + 0.03f, h + 0.03f, 0.06f, 0x232527, V(0, 0, -0.032f));
                b.Box(XT, XT + 0.04f, 2.62f, 2.72f, -0.94f, -0.9f, 0x3a3d40); // slim bracket on the ledge
            }
            // horn joystick (rubber boot) in front of Panel B
            b.Cylinder(0.012f, 0.035f, 0.05f, V(HL - 0.6f, YB + 0.025f, -0.82f), 0x1b1b1b, 10);
            b.Cylinder(0.05f, 0.05f, 0.006f, V(HL - 0.6f, YB + 0.003f, -0.82f), 0xb9a46a, 14);

            // ---- ALP desk (truncated) with Panel D and a horn handle
            b.Box(HL - 0.88f, XB + 0.02f, FLOOR, YB, 0.62f, W, DESK);
            Slab(b, 0.46f, W);
            b.BoxAt(0.03f, 0.2f, 0.03f, 0x1b1b1b, V(HL - 0.7f, YB + 0.1f, 1.15f), 0, 0, -0.35f);
            b.Cylinder(0.025f, 0.025f, 0.04f, V(HL - 0.735f, YB + 0.2f, 1.15f), 0xc81e1e);

            // ---- seats: blue fabric, high back, on a pedestal (LP and ALP)
            for (int k = 0; k < 2; k++)
            {
                float z = k == 0 ? -0.6f : 0.98f;
                b.Cylinder(0.06f, 0.06f, 0.42f, V(HL - 1.5f, FLOOR + 0.21f, z), 0x2a2c2e);
                b.Box(HL - 1.75f, HL - 1.25f, FLOOR + 0.42f, FLOOR + 0.56f, z - 0.26f, z + 0.26f, SEAT);
                b.BoxAt(0.12f, 0.9f, 0.5f, SEAT, V(HL - 1.82f, FLOOR + 1.0f, z), 0, 0, 0.12f);
                b.BoxAt(0.1f, 0.16f, 0.34f, SEAT, V(HL - 1.9f, FLOOR + 1.52f, z), 0, 0, 0.12f); // head rest
                for (int s = -1; s <= 1; s += 2)
                    b.Box(HL - 1.75f, HL - 1.4f, FLOOR + 0.78f, FLOOR + 0.82f, z + s * 0.27f - 0.03f, z + s * 0.27f + 0.03f, 0x2a2c2e);
            }

            // ---- cab fans in the upper corners, LP and ALP side (110 V DC wire-cage fans)
            for (int k = 0; k < 2; k++)
            {
                float z = k == 0 ? -1.25f : 1.25f;
                b.Cylinder(0.018f, 0.018f, 0.16f, V(HL - 1.1f, 3.65f, z), 0x2a2d30);
                b.Cylinder(0.14f, 0.14f, 0.04f, V(HL - 1.02f, 3.55f, z), 0x3c4045, 12, 'x');
                b.Box(HL - 1.04f, HL - 1.0f, 3.44f, 3.66f, z - 0.01f, z + 0.01f, 0x50565c);
            }
            return b.Finish();
        }

        private static void Slab(CabBuilder b, float z0, float z1)
        {
            Vector3 n = V(-UpAB.y, UpAB.x, 0);
            Vector3 c = V((XB + XT) / 2f, (YB + YT) / 2f, (z0 + z1) / 2f) - n * 0.008f;
            float len = (float)Math.Sqrt((XT - XB) * (XT - XB) + (YT - YB) * (YT - YB));
            b.BoxAt(0.01f, len, z1 - z0, BLACK, c, 0, 0, -(float)Math.Atan2(XT - XB, YT - YB));
        }

        /// <summary>The panel faces: one mesh, UV-mapped to the regions of the live texture (web buildPanelFaces).</summary>
        public static CabMeshData BuildPanelFaces()
        {
            var b = new CabBuilder();
            foreach (CabFrame f in Frames)
            {
                float x0 = f.region[0], y0 = f.region[1], x1 = f.region[2], y1 = f.region[3];
                b.TexturedQuad(f.At(x0, y1, 0.002f), f.At(x1, y1, 0.002f), f.At(x1, y0, 0.002f), f.At(x0, y0, 0.002f),
                    Uv(x0, y1), Uv(x1, y1), Uv(x1, y0), Uv(x0, y0), f.normal);
            }
            return b.Finish();
        }

        private static Vector2 Uv(float x, float y) => new Vector2(x / CabDisplays.CanvasW, 1f - y / CabDisplays.CanvasH);

        private static readonly Vector3 One = new Vector3(1, 1, 1);

        /// <summary>TE/BE stick: pivots in its slot.</summary>
        public static CabMeshData BuildThrottle()
        {
            var b = new CabBuilder();
            b.Cylinder(0.008f, 0.03f, 0.04f, V(0, 0.02f, 0), 0x111111, 10);
            b.Cylinder(0.011f, 0.011f, 0.19f, V(0, 0.115f, 0), 0x2a2a2a, 8);
            b.Sphere(0.035f, 14, 10, (float)Math.PI, 0x0d0d0d, V(0, 0.225f, 0), One, CabXf.Identity);
            return b.Finish();
        }

        /// <summary>Reverser lever at the plate's left edge (F / 0 / R).</summary>
        public static CabMeshData BuildReverser()
        {
            var b = new CabBuilder();
            b.Box(-0.008f, 0.008f, 0, 0.07f, -0.008f, 0.008f, 0x3a3d40);
            b.Box(-0.03f, 0.03f, 0.065f, 0.085f, -0.01f, 0.01f, 0xd6d6d0);
            return b.Finish();
        }

        /// <summary>A9 train-brake handle: a horizontal lever with a black knob, sweeping the zones.</summary>
        public static CabMeshData BuildA9()
        {
            var b = new CabBuilder();
            b.Cylinder(0.022f, 0.022f, 0.05f, V(0, 0.025f, 0), 0x4a4d50, 12);
            b.Box(-0.012f, 0.012f, 0.04f, 0.06f, 0, 0.2f, 0x9a9ea2);
            b.Sphere(0.028f, 12, 8, (float)Math.PI, 0x0d0d0d, V(0, 0.055f, 0.21f), One, CabXf.Identity);
            return b.Finish();
        }

        public static CabMeshData BuildHorn()
        {
            var b = new CabBuilder();
            b.Cylinder(0.006f, 0.006f, 0.07f, V(0, 0.035f, 0), 0x2a2a2a, 6);
            b.Sphere(0.014f, 10, 8, (float)Math.PI, 0x0d0d0d, V(0, 0.074f, 0), One, CabXf.Identity);
            return b.Finish();
        }

        /// <summary>One wiper blade, in its arm's frame (pivot at the bottom, +Y up along the glass).</summary>
        public static CabMeshData BuildWiperBlade()
        {
            var b = new CabBuilder();
            b.BoxAt(0.012f, 0.62f, 0.018f, 0x141414, V(0, 0.31f, 0));
            return b.Finish();
        }

        /// <summary>Cab ceiling lamp: a small glowing panel.</summary>
        public static CabMeshData BuildLamp()
        {
            var b = new CabBuilder();
            b.BoxAt(0.3f, 0.02f, 0.14f, 0xfff3d6, V(0, 0, 0));
            return b.Finish();
        }
    }

    /// <summary>
    /// The cab in the scene. Lead:
    ///   cab = CabInterior.Create(trainController.VehicleTransform(0), locoId, locoLength);   // once per loco
    ///   cab.SetActive(cameraMode == Cab &amp;&amp; playing);                                    // when the view changes
    ///   cab.Tick(state, night, rain, Time.deltaTime);                                        // every frame (cheap no-op outside cab view)
    /// </summary>
    public sealed class CabInterior : MonoBehaviour
    {
        /// <summary>Web game.cabLight (key K): the ceiling lamp, for night running. Not in GameState yet.</summary>
        public bool cabLight;
        /// <summary>Web game.headlight (default on): only moves the HL switch on Panel C.</summary>
        public bool headlight = true;
        /// <summary>Seconds between instrument redraws (web quality.cabRedraw: 0.12, ultraLow 0.2).</summary>
        public float redrawInterval = 0.12f;

        public string LocoId { get; private set; }
        public bool IsActive { get; private set; }
        /// <summary>The live instrument texture (null until the cab is first shown).</summary>
        public Texture2D InstrumentTexture => texture;

        private bool built;
        private CabDisplays displays;
        private Texture2D texture;
        private Material bodyMat, handleMat, panelMat, lampMat;
        private readonly List<Mesh> meshes = new List<Mesh>();
        private Renderer[] renderers;
        private Transform throttle, reverser, a9, horn;
        private readonly Transform[] wiperArms = new Transform[2];

        // web buildCabMoving `st`
        private float speed, wipe, redraw = 1f, time, flow;
        private float lastBp;
        private bool hasLastBp;
        private bool lampLit;
        private bool hotelLoad;
        private string hotelKey;

        private static readonly int GlowId = Shader.PropertyToID("_Glow");
        private static readonly Color CabWarm = new Color(1f, 0.847f, 0.627f); // web CAB_WARM #ffd8a0

        /// <param name="locoVehicle">the loco's vehicle transform (VehicleContract frame)</param>
        /// <param name="locoLength">this loco's body length; the cab is moved to its nose (web cabShift)</param>
        public static CabInterior Create(Transform locoVehicle, string locoId, float locoLength)
        {
            var go = new GameObject("CabInterior");
            go.transform.SetParent(locoVehicle, false);
            go.transform.localPosition = new Vector3(0f, 0f, (locoLength - CabGeometry.WebLocoLength) / 2f);
            go.transform.localRotation = Quaternion.identity;
            go.SetActive(false);
            var cab = go.AddComponent<CabInterior>();
            cab.LocoId = locoId;
            return cab;
        }

        /// <summary>Show the cab (cab view) or hide it. Built on the first show.</summary>
        public void SetActive(bool cabView)
        {
            if (cabView && !built) Build();
            if (IsActive == cabView && gameObject.activeSelf == cabView) return;
            IsActive = cabView;
            gameObject.SetActive(cabView);
            if (cabView) redraw = 0f; // fresh instruments on the first frame
        }

        private void Build()
        {
            built = true;
            Shader shader = Resources.Load<Shader>("BharatRailCab");
            if (shader == null) shader = Shader.Find("BharatRail/Cab");
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Unlit");

            displays = new CabDisplays();
            texture = new Texture2D(CabDisplays.CanvasW, CabDisplays.CanvasH, TextureFormat.RGBA32, false)
            {
                name = "CabInstruments",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
            };

            bodyMat = new Material(shader) { name = "CabBody" };
            handleMat = new Material(shader) { name = "CabHandles" };
            panelMat = new Material(shader) { name = "CabPanels", mainTexture = texture };
            panelMat.SetFloat("_Emission", 0.45f); // web: emissiveMap = the canvas, intensity 0.32 (linear) -> the dials read at night
            lampMat = new Material(shader) { name = "CabLamp" };

            Transform root = transform;
            Part("Static", root, CabGeometry.BuildStatic(), bodyMat, Vector3.zero);
            Part("Panels", root, CabGeometry.BuildPanelFaces(), panelMat, Vector3.zero);
            throttle = Part("Throttle", root, CabGeometry.BuildThrottle(), handleMat, CabGeometry.ThrottlePivotWeb);
            reverser = Part("Reverser", root, CabGeometry.BuildReverser(), handleMat, CabGeometry.ReverserPivotWeb);
            a9 = Part("A9", root, CabGeometry.BuildA9(), handleMat, CabGeometry.A9PivotWeb);
            horn = Part("Horn", root, CabGeometry.BuildHorn(), handleMat, CabGeometry.HornPivotWeb);
            // wipers: pivot at the bottom of the windscreen, local +Y up along the glass
            Mesh blade = ToMesh("WiperBlade", CabGeometry.BuildWiperBlade());
            for (int i = 0; i < 2; i++)
            {
                var pivot = new GameObject("Wiper" + i).transform;
                pivot.SetParent(root, false);
                pivot.localPosition = CabBuilder.ToUnity(CabGeometry.WiperPivotWeb(i));
                // web rotation.z = slope; the axis swap mirrors the model, so every web angle changes sign
                pivot.localRotation = Quaternion.AngleAxis(-CabGeometry.WindscreenSlope * Mathf.Rad2Deg, Vector3.right);
                wiperArms[i] = MeshObject("Arm", pivot, blade, handleMat);
            }
            Part("Lamp", root, CabGeometry.BuildLamp(), lampMat, CabGeometry.LampWeb);

            renderers = GetComponentsInChildren<Renderer>(true);
            bodyMat.SetColor(GlowId, Color.black);
            lampMat.SetColor(GlowId, Color.black);
        }

        private Transform Part(string partName, Transform parent, CabMeshData data, Material mat, Vector3 pivotWeb)
        {
            Transform t = MeshObject(partName, parent, ToMesh(partName, data), mat);
            t.localPosition = CabBuilder.ToUnity(pivotWeb);
            return t;
        }

        private Transform MeshObject(string partName, Transform parent, Mesh mesh, Material mat)
        {
            var go = new GameObject(partName);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = mat;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off; // as on the web: the cab casts and takes no shadows
            r.receiveShadows = false;
            r.lightProbeUsage = UnityEngine.Rendering.LightProbeUsage.Off;
            r.reflectionProbeUsage = UnityEngine.Rendering.ReflectionProbeUsage.Off;
            return go.transform;
        }

        private Mesh ToMesh(string meshName, CabMeshData d)
        {
            var m = new Mesh { name = "Cab" + meshName };
            m.SetVertices(d.vertices);
            m.SetNormals(d.normals);
            m.SetColors(d.colors);
            m.SetUVs(0, d.uvs);
            m.SetTriangles(d.triangles, 0);
            m.RecalculateBounds();
            m.UploadMeshData(true);
            meshes.Add(m);
            return m;
        }

        /// <summary>
        /// Every frame (web buildCabMoving().update): moves the handles and wipers, and redraws the instruments
        /// about 8 times a second. Does nothing outside cab view.
        /// night: 0 day .. 1 night (web envState.night; the cab lamp uses the same value where the web uses
        /// envState.lamps). rain: 0..1 (web envState.rain).
        /// </summary>
        public void Tick(GameState state, float night, float rain, float dt)
        {
            if (!IsActive || !built || state == null) return;
            TrainState tr = state.train;
            if (tr == null) return;
            if (dt > 0.1f) dt = 0.1f;
            // if something hid the loco's renderers wholesale, the cab must still show
            for (int i = 0; i < renderers.Length; i++)
                if (!renderers[i].enabled) renderers[i].enabled = true;

            time += dt;
            // speedometer needle lag, like a real gauge
            speed += (tr.speedMps * 3.6f - speed) * Mathf.Min(1f, dt / 0.35f);

            // handles follow the controls (web angles; signs flipped by the axis swap)
            const float Deg = Mathf.Rad2Deg;
            throttle.localRotation = Quaternion.AngleAxis(0.45f * Mathf.Clamp(tr.lever, -1f, 1f) * Deg, Vector3.right);
            reverser.localRotation = Quaternion.AngleAxis(0.45f * (int)tr.direction * Deg, Vector3.right);
            float ang = tr.emergency ? 0.38f : -2.12f + 2.05f * Mathf.Clamp01(tr.brakeHandle); // canvas zone angle
            a9.localRotation = Quaternion.AngleAxis(ang * Deg, Vector3.up);
            GameInput input = state.input;
            horn.localRotation = Quaternion.AngleAxis(input != null && input.horn ? -0.3f * Deg : 0f, Vector3.forward);

            // wipers sweep while it rains (or while the wiper control is held), and park when it stops
            bool raining = rain > 0.15f || (input != null && input.wiper);
            if (raining || Mathf.Abs(Mathf.Sin(wipe)) > 0.02f)
            {
                wipe += dt * (Mathf.PI / 0.75f);
                if (wipe > 2f * Mathf.PI) wipe -= 2f * Mathf.PI;
            }
            float w = -1.25f + 1.15f * (0.5f - 0.5f * Mathf.Cos(wipe));
            wiperArms[0].localRotation = Quaternion.AngleAxis(w * Deg, Vector3.forward);
            wiperArms[1].localRotation = Quaternion.AngleAxis(-w * Deg, Vector3.forward);

            // air flow: how fast the brake pipe is recharging (feeds the indicator and LSAF)
            float bp = tr.bp;
            if (hasLastBp && dt > 0f)
            {
                float rise = (bp - lastBp) / dt;
                flow += (Mathf.Clamp01(rise / 0.45f) - flow) * Mathf.Min(1f, dt * 3f);
            }
            lastBp = bp;
            hasLastBp = true;

            // cab light (K) after dark: the lamp glows and gives a warm fill on the cab walls
            bool lit = cabLight && night > 0.3f;
            if (lit != lampLit)
            {
                lampLit = lit;
                lampMat.SetColor(GlowId, lit ? new Color(1f, 0.93f, 0.78f) : Color.black);
                bodyMat.SetColor(GlowId, lit ? CabWarm * 0.3f : Color.black);
            }

            // redraw the instruments ~8x a second
            redraw -= dt;
            if (redraw > 0f) return;
            redraw = redrawInterval;

            // LHB rakes take hotel load from the loco (web consistFor(coachLivery).type === 'lhb')
            string consistKey = state.settings != null ? state.settings.coachLivery : null;
            if (!ReferenceEquals(consistKey, hotelKey) || hotelKey == null)
            {
                hotelKey = consistKey ?? "";
                ConsistJson consist = ConfigLoader.ConsistFor(consistKey);
                hotelLoad = consist != null && consist.type == "lhb";
            }

            float mr = 9.3f + 0.45f * Mathf.Sin(time / 37f) - 0.8f * flow; // GAME ASSUMPTION: compressor cycle 8.5–9.8 kg/cm²
            float oheKv = 25.0f + 0.35f * Mathf.Sin(time * 0.13f) + 0.12f * Mathf.Sin(time * 0.71f); // GAME ASSUMPTION
            VcdState vcd = state.vcd;
            bool vcdWarn = vcd != null && vcd.phase == VcdPhase.Warning;
            KavachData k = state.kavach;
            var v = new CabValues
            {
                speedKmh = speed,
                bp = bp,
                bc = tr.bc,
                mr = mr,
                fp = 6.0f,      // GAME ASSUMPTION
                parking = 6.0f, // spring parking brake held off by air (GAME ASSUMPTION for the figure)
                airflow = flow,
                te = tr.teActual,
                oheKv = oheKv,
                battV = 110f,
                LSDJ = tr.emergency, // the emergency stop opens the VCB (IRFCA brakes doc)
                LSHO = hotelLoad,
                LSP = tr.slipping,
                LSAF = flow > 0.6f || tr.emergency,
                LSVW = vcdWarn,
                LSCE = false,
                LSFI = vcd != null && vcd.phase == VcdPhase.Penalty,
                headlight = headlight,
                cabLight = cabLight,
                night = night > 0.5f,
                slipping = tr.slipping,
                vcdWarn = vcdWarn,
                tractionCut = tr.tractionCut,
                emergency = tr.emergency,
                kavachOn = state.run != null && state.run.kavachActive,
                kavachState = k != null ? (int)k.state : 0,
                kavachPermitted = k != null ? k.permittedKmh : float.PositiveInfinity,
                kavachHasTarget = k != null && k.target.HasValue,
                kavachTargetDist = k != null && k.target.HasValue ? k.target.Value.distance : 0f,
                kavachTargetKmh = k != null && k.target.HasValue ? k.target.Value.kmh : 0f,
            };
            displays.Draw(v);
            texture.SetPixelData(displays.canvas.pixels, 0);
            texture.Apply(false, false);
        }

        private void OnDestroy()
        {
            foreach (Mesh m in meshes) if (m != null) Destroy(m);
            meshes.Clear();
            if (texture != null) Destroy(texture);
            if (bodyMat != null) Destroy(bodyMat);
            if (handleMat != null) Destroy(handleMat);
            if (panelMat != null) Destroy(panelMat);
            if (lampMat != null) Destroy(lampMat);
        }
    }
}
