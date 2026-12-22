// CoachInterior — what you see from inside a passenger coach (coach view) and the open doorway you
// lean out of (door view). Port of web/src/game/components/Train/CoachInterior.jsx with the web's
// default setting interior: 'classic' (buildCoachInterior, createInteriorMaterials, buildDoorway,
// coachEye, doorEye), built to the same dimensions as the exterior shells:
//   LHB AC 3-tier — 8 bays at 2.16 m pitch, sealed tinted windows with curtains, LED light strip,
//                   folding middle berths as backrests
//   ICF Sleeper   — 9 bays at 1.8 m pitch, open windows with steel bars, ceiling fans, tube lights
// As on the web (Train.jsx: playerCoachType = consist.type === 'icf' ? 'icf' : 'lhb') every coach
// type other than "icf" gets the LHB 3AC interior, whatever its livery: the web has no chair-car
// interior. The livery argument is kept for when it does.
//
// Geometry is written in the WEB coach frame (x forward, y up from the rail top, z right; main berth
// bays on the LEFT, −z) with the web's numbers, and converted on the way out to the Unity vehicle
// frame of Train/VehicleContract.cs: Unity (web.z, web.y, web.x). Every triangle is then oriented
// from its own outward normal, so the axis swap cannot leave a face wound the wrong way.
//
// Cost (built lazily on the first SetActive(true), meshes shared per coach type):
//   saloon  LHB: 2 draw calls (body + lamps merged in one opaque mesh, glass), see the report for triangles
//   saloon  ICF: 1 draw call (no glass)
//   doorway    : 1 draw call
// The web uses 3 (body, glass, lamp) + passengers for the saloon and 1 for the doorway.
//
// NOT ported:
//   TODO interior: 'model' — the owner's GLB seen from inside (Door_* / Berth_M_* nodes, folded
//        middle berths, the door swinging open; web MODEL_LAYOUTS, modelCoachEye, modelDoorEye).
//   TODO passengers — the web seats people (people v1/v2) on the berths; crowds are not on mobile yet.
//        Seat positions: Train.jsx `passengers` (x = xb + 0.32 / xf − 0.32, z = −1.1, −0.62, −0.15, 1.12).
//   Shadows inside (web body casts/receives): replaced by the shader's _SunShare (game assumption).

using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace BharatRailSim.Train
{
    [DefaultExecutionOrder(10000)] // after CameraRig: see LateUpdate
    public sealed class CoachInterior : MonoBehaviour
    {
        // ── web constants (CoachInterior.jsx) ──
        public const float Floor = 1.28f;      // FLOOR / INTERIOR_FLOOR: coach floor above rail top
        private const float WallIn = 1.5f;     // inner face of the side walls (exterior skin is at 1.62)
        private const float WallOut = 1.585f;
        private const float MainZ0 = -1.47f, MainZ1 = 0.12f; // main berths: window wall → aisle
        private const float SideZ0 = 0.76f, SideZ1 = 1.47f;  // side berths
        private const float AisleZ = 0.44f;
        public const float CoachLookPitchDeg = -3f; // COACH_LOOK_PITCH_DEG

        private const string Steel = "#a9b0b6", Dark = "#3a3d42", FloorVinyl = "#4b4f55";

        /// <summary>Web COACH_LAYOUTS entry.</summary>
        public sealed class Layout
        {
            public float ceil, bayPitch, bayStart, endX, winHalf, winY0, winY1;
            public int bays;
            public float[] windows;
            public bool glazed;
            public string berth, berthEdge, wall, trim, curtain; // curtain null = none
            public int eyeBay;
            public float eyeHeight, eyeYawDeg;
        }

        private static float[] Windows(int n, float mid, float pitch)
        {
            var w = new float[n];
            for (int i = 0; i < n; i++) w[i] = (i - mid) * pitch;
            return w;
        }

        public static readonly Layout Lhb = new Layout
        {
            ceil = 3.56f, bayPitch = 2.16f, bayStart = -8.64f, bays = 8, endX = 8.95f,
            windows = Windows(8, 3.5f, 2.16f), winHalf = 0.68f, winY0 = 2.08f, winY1 = 2.94f, glazed = true,
            berth = "#2f4473", berthEdge = "#1d2b4d", wall = "#dcd7cb", trim = "#9aa1a8", curtain = "#304f86",
            eyeBay = 4, eyeHeight = 1.2f, eyeYawDeg = 38f,
        };

        public static readonly Layout Icf = new Layout
        {
            ceil = 3.5f, bayPitch = 1.8f, bayStart = -8.55f, bays = 9, endX = 9.0f,
            windows = Windows(19, 9f, 0.9f), winHalf = 0.31f, winY0 = 2.13f, winY1 = 2.67f, glazed = false,
            berth = "#2a5291", berthEdge = "#183460", wall = "#d6d2bd", trim = "#6b5434", curtain = null,
            eyeBay = 4, eyeHeight = 1.12f, eyeYawDeg = 40f,
        };

        /// <summary>Web modelCoachEye('vb'): the right-hand window seat of row 8 of the chair car (seat rows from
        /// -6.936 at 0.93 m), 1.28 m above the 1.32 m floor, looking forward and out (yaw -30°).</summary>
        public static bool IsVb(string coachType) => coachType == "vb";
        private static readonly Vector3 VbEye = new Vector3(1.1f, 1.32f + 1.28f, -6.936f + 0.93f * 7f - 0.17f);

        /// <summary>Web: consist.type === 'icf' ? 'icf' : 'lhb'.</summary>
        public static bool IsIcf(string coachType) => coachType == "icf";
        public static Layout LayoutFor(string coachType) => IsIcf(coachType) ? Icf : Lhb;

        // Door view (web DOORS): door position from the coach's front end, matching the exterior textures.
        private struct Door { public float length, from, to; public string leaf; }
        private static Door DoorFor(string coachType) => IsIcf(coachType)
            ? new Door { length = 21.337f, from = 1.2f, to = 0.45f, leaf = "#24448f" }
            : new Door { length = 23.54f, from = 1.75f, to = 0.85f, leaf = "#c3c7cb" };

        /// <summary>
        /// Web coachEye(type): the seated passenger's eye beside the window on the rear lower berth, in the
        /// UNITY vehicle frame (y from the rail top), and the default yaw. LHB = (-1.0, 2.48, 0.36), 38°;
        /// ICF = (-1.0, 2.40, -0.99), 40°. Pitch is CoachLookPitchDeg for both.
        /// </summary>
        public static Vector3 CoachEye(string coachType, out float yawDeg)
        {
            if (IsVb(coachType)) { yawDeg = -30f; return VbEye; }
            Layout c = LayoutFor(coachType);
            yawDeg = c.eyeYawDeg;
            float xb = c.bayStart + c.eyeBay * c.bayPitch;
            return new Vector3(-1.0f, Floor + c.eyeHeight, xb + 0.36f);
        }

        /// <summary>
        /// Web doorEye(type): standing in the front-left doorway, leaning out a little, in the UNITY vehicle
        /// frame; yaw 12°. coachLength &lt;= 0 uses the web's length for the type (LHB 23.54, ICF 21.337).
        /// LHB = (-1.78, 2.90, L/2 − 1.3); ICF = (-1.78, 2.90, L/2 − 0.825).
        /// </summary>
        public static Vector3 DoorEye(string coachType, float coachLength, out float yawDeg)
        {
            Door d = DoorFor(coachType);
            float hl = (coachLength > 0f ? coachLength : d.length) * 0.5f;
            yawDeg = 12f;
            return new Vector3(-1.78f, Floor + 1.62f, hl - (d.from + d.to) * 0.5f);
        }

        // ───────────────────────────────────────────────────────────── geometry (pure: no engine calls)

        /// <summary>One merged mesh's data, already in the Unity vehicle frame.</summary>
        public sealed class Geo
        {
            public readonly List<Vector3> verts = new List<Vector3>();
            public readonly List<Vector3> normals = new List<Vector3>();
            public readonly List<Color32> colors = new List<Color32>();
            public readonly List<int> tris = new List<int>();
            public int Triangles => tris.Count / 3;

            // web (x fwd, y up, z right) -> Unity (x right, y up, z fwd); linear, so directions too
            private static Vector3 U(Vector3 w) => new Vector3(w.z, w.y, w.x);

            private static Color32 Hex(string hex, bool lamp)
            {
                int v = System.Convert.ToInt32(hex.Substring(1), 16);
                return new Color32((byte)(v >> 16), (byte)((v >> 8) & 255), (byte)(v & 255), lamp ? (byte)255 : (byte)0);
            }

            private int Vert(Vector3 web, Vector3 webNormal, Color32 c)
            {
                verts.Add(U(web));
                normals.Add(U(webNormal));
                colors.Add(c);
                return verts.Count - 1;
            }

            // Unity front faces: Cross(b − a, c − a) points out of the face.
            private void Tri(int a, int b, int c, Vector3 outwardUnity)
            {
                bool ok = Vector3.Dot(Vector3.Cross(verts[b] - verts[a], verts[c] - verts[a]), outwardUnity) > 0f;
                tris.Add(a);
                tris.Add(ok ? b : c);
                tris.Add(ok ? c : b);
            }

            /// <summary>Box by extents in the web frame (ModelBuilder.box).</summary>
            public void Box(float x0, float x1, float y0, float y1, float z0, float z1, string color, bool lamp = false)
            {
                OrientedBox(new Vector3((x0 + x1) * 0.5f, (y0 + y1) * 0.5f, (z0 + z1) * 0.5f),
                    new Vector3(Mathf.Abs(x1 - x0), Mathf.Abs(y1 - y0), Mathf.Abs(z1 - z0)), 0f, color, lamp);
            }

            /// <summary>Box of the given size centred at `centre`, turned `rotX` radians about the web x axis (ModelBuilder.add).</summary>
            public void OrientedBox(Vector3 centre, Vector3 size, float rotX, string color, bool lamp = false)
            {
                float cs = Mathf.Cos(rotX), sn = Mathf.Sin(rotX);
                Vector3 ex = new Vector3(1, 0, 0), ey = new Vector3(0, cs, sn), ez = new Vector3(0, -sn, cs);
                Vector3 hx = ex * (size.x * 0.5f), hy = ey * (size.y * 0.5f), hz = ez * (size.z * 0.5f);
                Color32 c = Hex(color, lamp);
                Face(centre, ex, hx, hy, hz, c);
                Face(centre, ey, hy, hz, hx, c);
                Face(centre, ez, hz, hx, hy, c);
            }

            // the two faces across axis n (half extent h), spanned by half extents a and b
            private void Face(Vector3 centre, Vector3 n, Vector3 h, Vector3 a, Vector3 b, Color32 c)
            {
                for (int s = -1; s <= 1; s += 2)
                {
                    Vector3 o = centre + h * s, nn = n * s;
                    int i0 = Vert(o - a - b, nn, c);
                    int i1 = Vert(o + a - b, nn, c);
                    int i2 = Vert(o + a + b, nn, c);
                    int i3 = Vert(o - a + b, nn, c);
                    Vector3 nu = U(nn);
                    Tri(i0, i1, i2, nu);
                    Tri(i0, i2, i3, nu);
                }
            }

            /// <summary>Capped cylinder (ModelBuilder.cylinder): axis along web y, or web x when alongX.</summary>
            public void Cylinder(float radius, float length, Vector3 pos, string color, bool alongX = false, int segments = 12)
            {
                Vector3 a = alongX ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
                Vector3 u = alongX ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1);
                Vector3 v = alongX ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
                Vector3 half = a * (length * 0.5f);
                Color32 c = Hex(color, false);
                int side = verts.Count;
                for (int k = 0; k <= segments; k++)
                {
                    float t = k * 2f * Mathf.PI / segments;
                    Vector3 r = u * Mathf.Cos(t) + v * Mathf.Sin(t);
                    Vert(pos + half + r * radius, r, c);
                    Vert(pos - half + r * radius, r, c);
                }
                for (int k = 0; k < segments; k++)
                {
                    int i = side + k * 2;
                    Vector3 mid = (normals[i] + normals[i + 2]);
                    Tri(i, i + 1, i + 2, mid);
                    Tri(i + 2, i + 1, i + 3, mid);
                }
                for (int s = -1; s <= 1; s += 2)
                {
                    Vector3 n = a * s, nu = U(n);
                    int centre = Vert(pos + half * s, n, c);
                    int ring = verts.Count;
                    for (int k = 0; k <= segments; k++)
                    {
                        float t = k * 2f * Mathf.PI / segments;
                        Vert(pos + half * s + (u * Mathf.Cos(t) + v * Mathf.Sin(t)) * radius, n, c);
                    }
                    for (int k = 0; k < segments; k++) Tri(centre, ring + k, ring + k + 1, nu);
                }
            }
        }

        /// <summary>Side wall with rectangular openings at the windows (web sideWall).</summary>
        private static void SideWall(Geo b, int side, Layout c)
        {
            float z0 = side < 0 ? -WallOut : WallIn, z1 = side < 0 ? -WallIn : WallOut;
            float xA = -c.endX, xB = c.endX;
            b.Box(xA, xB, Floor, c.winY0, z0, z1, c.wall);
            b.Box(xA, xB, c.winY1, c.ceil, z0, z1, c.wall);
            float x = xA;
            foreach (float wx in c.windows)
            {
                float w0 = wx - c.winHalf, w1 = wx + c.winHalf;
                if (w0 > x + 0.001f) b.Box(x, w0, c.winY0, c.winY1, z0, z1, c.wall);
                x = w1;
            }
            if (x < xB) b.Box(x, xB, c.winY0, c.winY1, z0, z1, c.wall);
        }

        /// <summary>Frame, sill, glazing + curtains (LHB) or bars + raised shutter (ICF) (web windowDetail).</summary>
        private static void WindowDetail(Geo b, Geo glass, int s, float wx, Layout c)
        {
            float y0 = c.winY0, y1 = c.winY1, h = c.winHalf;
            float zi = s * WallIn; // inner face
            // a box d deep, sticking into the room
            void Zr(float xa, float xb, float ya, float yb, float d, string col)
            {
                if (s < 0) b.Box(xa, xb, ya, yb, zi, zi + d, col);
                else b.Box(xa, xb, ya, yb, zi - d, zi, col);
            }
            Zr(wx - h - 0.05f, wx + h + 0.05f, y1, y1 + 0.05f, 0.06f, c.trim);
            Zr(wx - h - 0.05f, wx - h, y0, y1, 0.06f, c.trim);
            Zr(wx + h, wx + h + 0.05f, y0, y1, 0.06f, c.trim);
            Zr(wx - h - 0.08f, wx + h + 0.08f, y0 - 0.04f, y0, 0.13f, c.trim);
            if (c.glazed)
            {
                // sealed double glazing, set back in the wall
                if (s < 0) glass.Box(wx - h, wx + h, y0, y1, -WallOut + 0.005f, -WallOut + 0.015f, "#a9c1cc");
                else glass.Box(wx - h, wx + h, y0, y1, WallOut - 0.015f, WallOut - 0.005f, "#a9c1cc");
                if (c.curtain != null)
                {
                    // curtains tied back at both sides of the window
                    for (int k = -1; k <= 1; k += 2)
                    {
                        float cx = wx + k * (h + 0.12f);
                        Zr(cx - 0.1f, cx + 0.1f, y0 - 0.15f, y1 + 0.08f, 0.08f, c.curtain);
                        Zr(cx - 0.11f, cx + 0.11f, y0 + 0.25f, y0 + 0.29f, 0.09f, "#c9a54a"); // tie band
                    }
                    b.Cylinder(0.012f, 2 * h + 0.6f, new Vector3(wx, y1 + 0.1f, s * (WallIn - 0.06f)), Steel, alongX: true);
                }
            }
            else
            {
                // ICF: open window with four horizontal steel bars and the raised louvre shutter
                for (int k = 1; k <= 4; k++)
                {
                    float by = y0 + (y1 - y0) * k / 5f;
                    b.Cylinder(0.011f, 2 * h, new Vector3(wx, by, s * (WallIn + 0.03f)), "#c3c8cc", alongX: true);
                }
                Zr(wx - h, wx + h, y1 + 0.02f, y1 + 0.24f, 0.03f, "#b9bec2");
            }
        }

        /// <summary>One berth cushion slab with a darker edge band (web cushion).</summary>
        private static void Cushion(Geo b, float x0, float x1, float y0, float y1, float z0, float z1, Layout c)
        {
            b.Box(x0, x1, y0, y1, z0, z1, c.berth);
            b.Box(x0, x1, y0 - 0.015f, y0, z0 + 0.01f, z1 - 0.01f, c.berthEdge);
        }

        private static readonly string[] BagColors = { "#7a2a24", "#2d3b52", "#5a4632", "#2e4d3a", "#46385e" };

        /// <summary>
        /// Web buildCoachInterior(type). body = the web's 'body' and 'lamp' groups (lamp vertices carry
        /// alpha 255); glass = the web's 'glass' group (empty for ICF).
        /// </summary>
        public static void BuildSaloonGeometry(string coachType, out Geo body, out Geo glass)
        {
            Layout c = LayoutFor(coachType);
            var b = body = new Geo();
            glass = new Geo();
            float F = Floor, P = c.bayPitch, xA = -c.endX, xB = c.endX;

            // shell: floor, ceiling, side walls with window openings, end walls
            b.Box(xA, xB, F - 0.05f, F, -WallIn, WallIn, FloorVinyl);
            b.Box(xA, xB, F, F + 0.004f, MainZ1 + 0.02f, SideZ0 - 0.02f, "#5d6168"); // aisle runner
            b.Box(xA, xB, c.ceil, c.ceil + 0.05f, -WallIn, WallIn, "#ecebe6");
            // sloping cove panels where the ceiling meets the walls
            for (int s = -1; s <= 1; s += 2)
                b.OrientedBox(new Vector3(0, c.ceil - 0.12f, s * (WallIn - 0.18f)), new Vector3(2 * c.endX, 0.03f, 0.42f), s * 0.62f, "#e3e1da");
            SideWall(b, -1, c);
            SideWall(b, 1, c);
            foreach (float wx in c.windows)
            {
                WindowDetail(b, glass, -1, wx, c);
                WindowDetail(b, glass, 1, wx, c);
            }
            for (int end = -1; end <= 1; end += 2)
            {
                float x = end * c.endX;
                float xr0 = end > 0 ? x : x - 0.06f, xr1 = end > 0 ? x + 0.06f : x;
                b.Box(xr0, xr1, F, c.ceil, -WallIn, AisleZ - 0.5f, c.wall);
                b.Box(xr0, xr1, F, c.ceil, AisleZ + 0.5f, WallIn, c.wall);
                b.Box(xr0, xr1, F + 2.05f, c.ceil, AisleZ - 0.5f, AisleZ + 0.5f, c.wall);
                // vestibule door (glazed sliding door on AC coaches)
                float dx0 = end > 0 ? x + 0.01f : x - 0.03f, dx1 = end > 0 ? x + 0.03f : x - 0.01f;
                if (c.glazed) glass.Box(dx0, dx1, F, F + 2.05f, AisleZ - 0.5f, AisleZ + 0.5f, "#6f7c84");
                else b.Box(dx0, dx1, F, F + 2.05f, AisleZ - 0.5f, AisleZ + 0.5f, "#8b8f86");
                float tx0 = end > 0 ? x - 0.02f : x, tx1 = end > 0 ? x : x + 0.02f;
                b.Box(tx0, tx1, F + 2.0f, F + 2.08f, AisleZ - 0.56f, AisleZ + 0.56f, c.trim);
                // fire extinguisher and a sign over the door
                b.Cylinder(0.075f, 0.5f, new Vector3(x - end * 0.12f, F + 0.6f, AisleZ + 0.75f), "#c4161c");
                b.Box(tx0, tx1, F + 2.2f, F + 2.38f, AisleZ - 0.35f, AisleZ + 0.35f, "#1d4f91");
            }

            // bays
            for (int k = 0; k < c.bays; k++)
            {
                float xb = c.bayStart + k * P; // rear partition of this bay
                float xf = xb + P;             // front partition
                // partition behind the rear berths (main side) and a short screen on the side-berth side
                b.Box(xb - 0.035f, xb + 0.035f, F, c.ceil - 0.12f, -WallIn, MainZ1 + 0.02f, c.wall);
                b.Box(xb - 0.045f, xb + 0.045f, F, c.ceil - 0.12f, MainZ1 - 0.02f, MainZ1 + 0.05f, c.trim); // aisle edge pillar
                b.Box(xb - 0.03f, xb + 0.03f, F, F + 1.95f, SideZ0, WallIn, c.wall);
                if (k == c.bays - 1) b.Box(xf - 0.035f, xf + 0.035f, F, c.ceil - 0.12f, -WallIn, MainZ1 + 0.02f, c.wall);

                for (int dir = 1; dir >= -1; dir -= 2)
                {
                    // dir = 1: rear berth facing forward (against xb); −1: front berth facing back (against xf)
                    float wallX = dir > 0 ? xb : xf;
                    float bx0 = Mathf.Min(wallX + dir * 0.04f, wallX + dir * 0.66f), bx1 = Mathf.Max(wallX + dir * 0.04f, wallX + dir * 0.66f);
                    // lower berth: storage base + cushion
                    b.Box(bx0, bx1, F, F + 0.37f, MainZ0, MainZ1 - 0.06f, Dark);
                    Cushion(b, bx0, bx1, F + 0.37f, F + 0.47f, MainZ0, MainZ1, c);
                    // backrest = the folded-down middle berth
                    float k0 = Mathf.Min(wallX + dir * 0.04f, wallX + dir * 0.13f), k1 = Mathf.Max(wallX + dir * 0.04f, wallX + dir * 0.13f);
                    Cushion(b, k0, k1, F + 0.52f, F + 1.12f, MainZ0 + 0.02f, MainZ1 - 0.02f, c);
                    // middle-berth chains hanging from the upper berth
                    b.Cylinder(0.01f, 0.72f, new Vector3(wallX + dir * 0.6f, F + 1.48f, MainZ0 + 0.12f), Steel);
                    b.Cylinder(0.01f, 0.72f, new Vector3(wallX + dir * 0.6f, F + 1.48f, MainZ1 - 0.06f), Steel);
                    // upper berth with an aisle-side guard rail
                    Cushion(b, bx0, bx1, F + 1.86f, F + 1.95f, MainZ0, MainZ1, c);
                    b.Box(bx0, bx1, F + 1.95f, F + 2.12f, MainZ1 - 0.05f, MainZ1 - 0.02f, Steel);
                    // side berths: two seats facing each other (lower side berth by day)
                    float sx0 = Mathf.Min(wallX + dir * 0.05f, wallX + dir * 0.62f), sx1 = Mathf.Max(wallX + dir * 0.05f, wallX + dir * 0.62f);
                    b.Box(sx0, sx1, F, F + 0.37f, SideZ0 + 0.03f, SideZ1, Dark);
                    Cushion(b, sx0, sx1, F + 0.37f, F + 0.47f, SideZ0, SideZ1, c);
                    Cushion(b, Mathf.Min(wallX + dir * 0.05f, wallX + dir * 0.13f), Mathf.Max(wallX + dir * 0.05f, wallX + dir * 0.13f),
                        F + 0.52f, F + 1.05f, SideZ0, SideZ1, c);
                }
                // side upper berth across the whole bay
                Cushion(b, xb + 0.06f, xf - 0.06f, F + 1.78f, F + 1.87f, SideZ0, SideZ1, c);
                b.Box(xb + 0.06f, xf - 0.06f, F + 1.87f, F + 2.0f, SideZ0, SideZ0 + 0.03f, Steel);
                // ladder at the aisle end of the rear berths (rungs at F + 0.62, 0.92, 1.22, 1.52)
                b.Cylinder(0.013f, 1.86f, new Vector3(xb + 0.42f, F + 0.93f, MainZ1 + 0.03f), Steel);
                b.Cylinder(0.013f, 1.86f, new Vector3(xb + 0.62f, F + 0.93f, MainZ1 + 0.03f), Steel);
                for (int r = 0; r < 4; r++)
                    b.Cylinder(0.011f, 0.2f, new Vector3(xb + 0.52f, F + 0.62f + 0.3f * r, MainZ1 + 0.03f), Steel, alongX: true);
                // fold-down window table between the facing lower berths
                float xm = (xb + xf) * 0.5f;
                b.Box(xm - 0.24f, xm + 0.24f, F + 0.7f, F + 0.735f, -WallIn, -WallIn + 0.34f, c.glazed ? "#8a9097" : "#6b4a2d");
                b.Box(xm - 0.03f, xm + 0.03f, F + 0.4f, F + 0.7f, -WallIn, -WallIn + 0.04f, Steel);
                // berth number plate + charging socket + reading lamp on the partition
                b.Box(xb + 0.035f, xb + 0.05f, F + 1.4f, F + 1.5f, MainZ1 - 0.32f, MainZ1 - 0.08f, "#f2f2f2");
                b.Box(xb + 0.035f, xb + 0.05f, F + 0.82f, F + 0.92f, MainZ0 + 0.12f, MainZ0 + 0.24f, "#ececec");
                b.Box(xb + 0.04f, xb + 0.1f, F + 1.7f, F + 1.74f, MainZ0 + 0.5f, MainZ0 + 0.62f, "#fff4d8", lamp: true);
                // privacy curtain bunched at the aisle (AC coaches)
                if (c.curtain != null)
                {
                    b.Box(xb + 0.07f, xb + 0.2f, F + 0.55f, F + 2.3f, MainZ1 + 0.04f, MainZ1 + 0.12f, c.curtain);
                    b.Box(xb + 0.07f, xb + 0.18f, F + 0.55f, F + 1.8f, SideZ0 - 0.08f, SideZ0, c.curtain);
                }
                // luggage: a suitcase under the berth, bags on an upper berth
                b.Box(xb + 0.15f, xb + 0.55f, F, F + 0.3f, MainZ0 + 0.2f, MainZ0 + 0.8f, BagColors[k % BagColors.Length]);
                if (k % 2 == 0) b.Box(xf - 0.6f, xf - 0.15f, F + 1.95f, F + 2.2f, MainZ0 + 0.3f, MainZ0 + 0.75f, BagColors[(k + 2) % BagColors.Length]);

                // ceiling: AC diffuser slots (LHB) or a fan per bay (ICF)
                if (c.glazed)
                {
                    b.Box(xb + 0.1f, xf - 0.1f, c.ceil - 0.015f, c.ceil, -0.95f, -0.8f, "#8e959c");
                    b.Box(xb + 0.1f, xf - 0.1f, c.ceil - 0.015f, c.ceil, 1.0f, 1.12f, "#8e959c");
                }
                else
                {
                    for (int f = 0; f < 2; f++)
                    {
                        float fz = f == 0 ? -0.55f : 1.05f, fx = xm;
                        b.Cylinder(0.018f, 0.18f, new Vector3(fx, c.ceil - 0.09f, fz), "#2a2c2e");
                        b.Cylinder(0.075f, 0.1f, new Vector3(fx, c.ceil - 0.22f, fz), "#2a2c2e");
                        b.Cylinder(0.22f, 0.05f, new Vector3(fx, c.ceil - 0.27f, fz), "#4e5357");
                        b.Box(fx - 0.2f, fx + 0.2f, c.ceil - 0.285f, c.ceil - 0.265f, fz - 0.035f, fz + 0.035f, "#6c727a");
                        b.Box(fx - 0.035f, fx + 0.035f, c.ceil - 0.285f, c.ceil - 0.265f, fz - 0.2f, fz + 0.2f, "#6c727a");
                    }
                    b.Box(xm - 0.6f, xm + 0.6f, c.ceil - 0.05f, c.ceil, AisleZ - 0.06f, AisleZ + 0.06f, "#f4f2ea", lamp: true); // tube light
                }
            }
            // continuous LED light strip down the aisle (AC coaches)
            if (c.glazed) b.Box(xA + 0.3f, xB - 0.3f, c.ceil - 0.025f, c.ceil, AisleZ - 0.09f, AisleZ + 0.09f, "#fbf8ee", lamp: true);
        }

        /// <summary>
        /// Web buildDoorway(type): doorway frame, grab rails, step and the door leaf folded back against the
        /// body, at the front-left door. coachLength &lt;= 0 uses the web's length for the type.
        /// </summary>
        public static Geo BuildDoorwayGeometry(string coachType, float coachLength)
        {
            Door d = DoorFor(coachType);
            float HL = (coachLength > 0f ? coachLength : d.length) * 0.5f;
            float d0 = HL - d.from, d1 = HL - d.to;
            var b = new Geo();
            const float Z = -1.62f; // outer skin, left side
            b.Box(d0, d1, Floor - 0.16f, Floor, Z, Z + 0.32f, "#5a5f66"); // floor + step edge
            b.Box(d0 + 0.05f, d1 - 0.05f, Floor - 0.45f, Floor - 0.38f, Z - 0.12f, Z + 0.02f, "#3c4046"); // footstep below
            b.Box(d0 - 0.05f, d0, Floor - 0.15f, 3.4f, Z, Z + 0.1f, "#1d1f22"); // door frame
            b.Box(d1, d1 + 0.05f, Floor - 0.15f, 3.4f, Z, Z + 0.1f, "#1d1f22");
            b.Box(d0, d1, 3.32f, 3.42f, Z, Z + 0.1f, "#1d1f22");
            b.Box(d0, d1, Floor, 3.32f, Z + 0.25f, Z + 0.29f, "#3b3f44"); // vestibule wall behind the doorway
            // vertical grab rails beside the doorway (yellow on ICF, steel on LHB)
            string rail = IsIcf(coachType) ? "#e8b400" : "#c9ced3";
            for (int i = 0; i < 2; i++)
            {
                float x = i == 0 ? d0 - 0.07f : d1 + 0.07f;
                b.Cylinder(0.018f, 1.55f, new Vector3(x, 2.35f, Z - 0.07f), rail, segments: 8);
                b.Box(x - 0.012f, x + 0.012f, 1.6f - 0.012f, 1.6f + 0.012f, Z - 0.07f, Z, rail);
                b.Box(x - 0.012f, x + 0.012f, 3.1f - 0.012f, 3.1f + 0.012f, Z - 0.07f, Z, rail);
            }
            // door leaf swung open and latched flat against the body, behind the doorway
            float lw = d1 - d0;
            b.Box(d0 - lw - 0.03f, d0 - 0.03f, Floor - 0.12f, 3.32f, Z - 0.06f, Z - 0.02f, d.leaf);
            b.Box(d0 - lw + 0.2f, d0 - 0.23f, 2.35f, 2.95f, Z - 0.065f, Z - 0.055f, "#1b252d");
            return b;
        }

        // ───────────────────────────────────────────────────────────── Unity side

        public enum Part { Saloon, Doorway }

        private Part part;
        private string coachType;
        private float coachLength;
        private bool built;
        private Renderer[] renderers;

        private static readonly Dictionary<string, Mesh> meshCache = new Dictionary<string, Mesh>();
        private static Material bodyMat, glassMat;
        private static float envLamps, envNight;

        /// <summary>
        /// The saloon interior for the coach the coach-view camera sits in (web: the player's first coach,
        /// vehicles[1]). Nothing is built until the first SetActive(true). coachVehicle is the coach's
        /// GameObject in the Unity vehicle frame (VehicleContract.cs). livery is unused for now (the web's
        /// interiors depend on the coach type only).
        /// </summary>
        public static CoachInterior Create(Transform coachVehicle, string coachType, string livery, float coachLength)
            => Make(coachVehicle, coachType, coachLength, Part.Saloon);

        /// <summary>
        /// The open doorway (frame, step, grab rails, folded-back leaf) at the front-left door of the coach
        /// the door-view camera leans out of (web: the player's second coach, vehicles[2]). Drawn over the
        /// exterior body, which stays visible.
        /// </summary>
        public static CoachInterior CreateDoorway(Transform coachVehicle, string coachType, string livery, float coachLength)
            => Make(coachVehicle, coachType, coachLength, Part.Doorway);

        private static CoachInterior Make(Transform coachVehicle, string coachType, float coachLength, Part part)
        {
            var go = new GameObject(part == Part.Saloon ? "CoachInterior" : "CoachDoorway");
            go.SetActive(false);
            go.transform.SetParent(coachVehicle, false);
            var ci = go.AddComponent<CoachInterior>();
            ci.part = part;
            ci.coachType = IsIcf(coachType) ? "icf" : IsVb(coachType) ? "vb" : "lhb";
            ci.coachLength = coachLength;
            return ci;
        }

        /// <summary>Show or hide; the meshes are built on the first true.</summary>
        public void SetActive(bool on)
        {
            if (on && !built) Build();
            if (gameObject.activeSelf != on) gameObject.SetActive(on);
        }

        public bool IsActive => gameObject.activeSelf;

        /// <summary>
        /// Web createInteriorMaterials' environment hook: lamps = Env.lamps (lamp glow 0.8 + 1.6 × lamps),
        /// night = Env.night (fill 0.22 + 0.2 × (1 − night) + 0.28 × night). night &lt; 0 = use lamps for both.
        /// Shared by every interior (one material set); call when the environment changes.
        /// </summary>
        public void SetLampLevel(float lamps, float night = -1f) => SetEnvironment(night < 0f ? lamps : night, lamps);

        public static void SetEnvironment(float night, float lamps)
        {
            envNight = Mathf.Clamp01(night);
            envLamps = Mathf.Clamp01(lamps);
            ApplyEnvironment();
        }

        private static void ApplyEnvironment()
        {
            float fill = 0.22f + 0.2f * (1f - envNight) + 0.28f * envNight;
            float lamp = 0.8f + 1.6f * envLamps;
            if (bodyMat != null) { bodyMat.SetFloat("_Fill", fill); bodyMat.SetFloat("_LampGain", lamp); }
            if (glassMat != null) glassMat.SetFloat("_Fill", fill);
        }

        private static void EnsureMaterials()
        {
            if (bodyMat != null && glassMat != null) return;
            Shader shader = Resources.Load<Shader>("BharatRailInterior");
            if (shader == null) shader = Shader.Find("BharatRail/Interior");
            if (shader == null || !shader.isSupported)
            {
                Debug.LogWarning("[interior] BharatRail/Interior shader missing or unsupported: plain vertex colours (no lighting).");
                shader = Shader.Find("Sprites/Default");
            }
            if (bodyMat == null) bodyMat = new Material(shader) { name = "CoachInteriorBody" };
            if (glassMat == null)
            {
                // web glass: transparent, opacity 0.16, no depth write
                glassMat = new Material(shader) { name = "CoachInteriorGlass", renderQueue = (int)RenderQueue.Transparent };
                glassMat.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha);
                glassMat.SetFloat("_DstBlend", (float)BlendMode.OneMinusSrcAlpha);
                glassMat.SetFloat("_ZWrite", 0f);
                glassMat.SetFloat("_Opacity", 0.16f);
                glassMat.SetShaderPassEnabled("DepthOnly", false);
            }
            ApplyEnvironment();
        }

        private static Mesh ToMesh(Geo g, string name)
        {
            var m = new Mesh { name = name };
            if (g.verts.Count > 65535) m.indexFormat = IndexFormat.UInt32;
            m.SetVertices(g.verts);
            m.SetNormals(g.normals);
            m.SetColors(g.colors);
            m.SetTriangles(g.tris, 0);
            m.RecalculateBounds();
            m.UploadMeshData(true);
            return m;
        }

        private static bool Cached(string key, out Mesh mesh) => meshCache.TryGetValue(key, out mesh) && mesh != null;

        private void Build()
        {
            built = true;
            EnsureMaterials();
            var list = new List<Renderer>(2);
            if (part == Part.Saloon && IsVb(coachType))
            {
                BuildModelSaloon(list);
            }
            else if (part == Part.Saloon)
            {
                string kb = "saloon-" + coachType, kg = "saloon-glass-" + coachType;
                if (!Cached(kb, out Mesh body) || (!IsIcf(coachType) && !Cached(kg, out _)))
                {
                    BuildSaloonGeometry(coachType, out Geo gb, out Geo gg);
                    meshCache[kb] = body = ToMesh(gb, "CoachInterior-" + coachType);
                    if (gg.tris.Count > 0) meshCache[kg] = ToMesh(gg, "CoachInteriorGlass-" + coachType);
                }
                list.Add(AddRenderer(gameObject, body, bodyMat));
                if (Cached(kg, out Mesh glass))
                {
                    var child = new GameObject("Glass");
                    child.transform.SetParent(transform, false);
                    list.Add(AddRenderer(child, glass, glassMat));
                }
            }
            else
            {
                string key = "door-" + coachType + "-" + coachLength.ToString("F3", System.Globalization.CultureInfo.InvariantCulture);
                if (!Cached(key, out Mesh door))
                    meshCache[key] = door = ToMesh(BuildDoorwayGeometry(coachType, coachLength), "CoachDoorway-" + coachType);
                list.Add(AddRenderer(gameObject, door, bodyMat));
            }
            renderers = list.ToArray();
        }

        /// <summary>Vande Bharat: its own saloon GLB (web COACH_MODELS[...].interiorFile), loaded the first time the
        /// Coach camera is used, in the frame of the chair car's body model.</summary>
        private void BuildModelSaloon(List<Renderer> list)
        {
            var cm = BharatRailSim.Core.ConfigLoader.CoachModelFor("vb-white");
            var model = cm != null && !string.IsNullOrEmpty(cm.interiorFile) ? VehicleModels.Load("Stock", cm.interiorFile) : null;
            if (model == null) return;
            var go = VehicleModels.Instantiate(model, transform, "Saloon_" + model.file);
            go.transform.localPosition = new Vector3(0f, -cm.treadDrop, 0f);
            list.Add(go.GetComponent<MeshRenderer>());
        }

        private static Renderer AddRenderer(GameObject go, Mesh mesh, Material mat)
        {
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = mat;
            r.shadowCastingMode = ShadowCastingMode.Off;
            r.receiveShadows = false;
            return r;
        }

        // CameraRig.SetHiddenVehicle switches off every Renderer under the coach the camera sits in,
        // this one included (it is a child of that coach). While shown, switch ours back on; this runs
        // after CameraRig (execution order), so the interior never misses a frame.
        private void LateUpdate()
        {
            if (renderers == null) return;
            for (int i = 0; i < renderers.Length; i++)
                if (renderers[i] != null && !renderers[i].enabled) renderers[i].enabled = true;
        }
    }
}
