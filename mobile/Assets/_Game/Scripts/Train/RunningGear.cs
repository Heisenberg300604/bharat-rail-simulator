// RunningGear — the procedural rolling-stock parts (web world/models/trainModels.js, built with a small
// port of world/modelBuilder.js): the fallback locomotive body (buildLocomotive + addPantograph), bogie
// frames (buildBogieFrame / buildIcfBogie), wheelsets (buildWheelset), the distant GLB-wagon stand-in
// (buildWagonProxy), the last-vehicle markings (buildRearEndIndicators) and tailLampPosition.
// (buildCoachExtras belongs to Train/CoachBodies.cs.)
//
// Everything is authored in the WEB vehicle frame (x forward, y up from the rail top, z right) with the
// web's numbers, and converted once in WebMeshBuilder.Build to the Unity vehicle frame
// (VehicleContract.cs: Unity = (web.z, web.y, web.x)); the winding is fixed there per triangle from its
// normal, so nothing here can come out inside-out or mirrored.
//
// Each model is ONE mesh (the web has one geometry per material key); what the web's material keys did
// is carried per vertex for the BharatRail/Vehicle shader: COLOR.rgb = paint (sRGB), COLOR.a = gloss
// (1 - web roughness), uv.x = retro-reflective paint, uv.y = lamp lens. Meshes are built once and shared.

using System;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;

namespace BharatRailSim.Train
{
    /// <summary>Web material keys of trainModels.js (Train.jsx makeMaterials).</summary>
    internal enum PartKey { Body, Paint, Paint2, Glass, Lamp, Reflect }

    /// <summary>Plain mesh arrays in the Unity vehicle frame (no engine calls: testable outside Unity).</summary>
    internal sealed class MeshData
    {
        public Vector3[] vertices;
        public Vector3[] normals;
        public Color32[] colors;
        public Vector2[] uv;
        public int[] triangles;

        public Mesh ToMesh(string name)
        {
            var m = new Mesh { name = name };
            if (vertices.Length > 65535) m.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            m.vertices = vertices;
            m.normals = normals;
            m.colors32 = colors;
            m.uv = uv;
            m.triangles = triangles;
            m.RecalculateBounds();
            m.UploadMeshData(true); // never read again: free the CPU copy
            return m;
        }
    }

    /// <summary>Port of web ModelBuilder (box, cylinder, prism, any rotated box), in web coordinates.</summary>
    internal sealed class WebMeshBuilder
    {
        private readonly List<Vector3> pos = new List<Vector3>(2048);
        private readonly List<Vector3> nrm = new List<Vector3>(2048);
        private readonly List<Color32> col = new List<Color32>(2048);
        private readonly List<Vector2> uvs = new List<Vector2>(2048);
        private readonly List<int> tri = new List<int>(4096);

        /// <summary>Livery colours of the `paint` / `paint2` parts (the web tints them per instance).</summary>
        public uint paint = 0xffffff, paint2 = 0xffffff;
        /// <summary>Gloss of `body` parts: 0.25 = web mats.body (roughness 0.75), 0.4 = mats.running.</summary>
        public float bodyGloss = 0.25f;

        // current part transform (three.js Euler XYZ rotation, then translation)
        private float m00 = 1, m01, m02, m10, m11 = 1, m12, m20, m21, m22 = 1, tx, ty, tz;

        private void SetTransform(float px, float py, float pz, float rx, float ry, float rz)
        {
            double a = Math.Cos(rx), b = Math.Sin(rx), c = Math.Cos(ry), d = Math.Sin(ry), e = Math.Cos(rz), f = Math.Sin(rz);
            m00 = (float)(c * e); m01 = (float)(-c * f); m02 = (float)d;
            m10 = (float)(a * f + b * e * d); m11 = (float)(a * e - b * f * d); m12 = (float)(-b * c);
            m20 = (float)(b * f - a * e * d); m21 = (float)(b * e + a * f * d); m22 = (float)(a * c);
            tx = px; ty = py; tz = pz;
        }

        private void ResetTransform() { m00 = m11 = m22 = 1; m01 = m02 = m10 = m12 = m20 = m21 = 0; tx = ty = tz = 0; }

        private Color32 curColor;
        private Vector2 curMask;

        private void Style(uint hex, PartKey key)
        {
            float gloss = bodyGloss;
            curMask = Vector2.zero;
            switch (key)
            {
                case PartKey.Paint: hex = paint; gloss = 0.58f; break;   // roughness 0.42
                case PartKey.Paint2: hex = paint2; gloss = 0.55f; break; // roughness 0.45
                case PartKey.Glass: gloss = 0.94f; break;                // roughness 0.06
                case PartKey.Lamp: gloss = 0.3f; curMask = new Vector2(0f, 1f); break;
                case PartKey.Reflect: gloss = 0.6f; curMask = new Vector2(1f, 0f); break; // roughness 0.4
            }
            curColor = new Color32((byte)(hex >> 16), (byte)(hex >> 8), (byte)hex, (byte)Mathf.RoundToInt(gloss * 255f));
        }

        private int Vert(float x, float y, float z, float nx, float ny, float nz)
        {
            pos.Add(new Vector3(m00 * x + m01 * y + m02 * z + tx, m10 * x + m11 * y + m12 * z + ty, m20 * x + m21 * y + m22 * z + tz));
            nrm.Add(new Vector3(m00 * nx + m01 * ny + m02 * nz, m10 * nx + m11 * ny + m12 * nz, m20 * nx + m21 * ny + m22 * nz));
            col.Add(curColor);
            uvs.Add(curMask);
            return pos.Count - 1;
        }

        private void Quad(int a, int b, int c, int d)
        {
            tri.Add(a); tri.Add(b); tri.Add(c);
            tri.Add(a); tri.Add(c); tri.Add(d);
        }

        /// <summary>A box centred on the current transform's origin (three BoxGeometry(w, h, d)).</summary>
        private void BoxLocal(float w, float h, float d)
        {
            float x = w * 0.5f, y = h * 0.5f, z = d * 0.5f;
            Quad(Vert(x, -y, -z, 1, 0, 0), Vert(x, y, -z, 1, 0, 0), Vert(x, y, z, 1, 0, 0), Vert(x, -y, z, 1, 0, 0));
            Quad(Vert(-x, -y, -z, -1, 0, 0), Vert(-x, y, -z, -1, 0, 0), Vert(-x, y, z, -1, 0, 0), Vert(-x, -y, z, -1, 0, 0));
            Quad(Vert(-x, y, -z, 0, 1, 0), Vert(x, y, -z, 0, 1, 0), Vert(x, y, z, 0, 1, 0), Vert(-x, y, z, 0, 1, 0));
            Quad(Vert(-x, -y, -z, 0, -1, 0), Vert(x, -y, -z, 0, -1, 0), Vert(x, -y, z, 0, -1, 0), Vert(-x, -y, z, 0, -1, 0));
            Quad(Vert(-x, -y, z, 0, 0, 1), Vert(x, -y, z, 0, 0, 1), Vert(x, y, z, 0, 0, 1), Vert(-x, y, z, 0, 0, 1));
            Quad(Vert(-x, -y, -z, 0, 0, -1), Vert(x, -y, -z, 0, 0, -1), Vert(x, y, -z, 0, 0, -1), Vert(-x, y, -z, 0, 0, -1));
        }

        /// <summary>Web b.box(x, y, z, colour): a box by its extents.</summary>
        public void Box(float x0, float x1, float y0, float y1, float z0, float z1, uint color, PartKey key = PartKey.Body)
        {
            Style(color, key);
            SetTransform((x0 + x1) * 0.5f, (y0 + y1) * 0.5f, (z0 + z1) * 0.5f, 0, 0, 0);
            BoxLocal(Mathf.Abs(x1 - x0), Mathf.Abs(y1 - y0), Mathf.Abs(z1 - z0));
            ResetTransform();
        }

        /// <summary>Web b.add(new THREE.BoxGeometry(w, h, d), { position, rotation }): a box turned by Euler XYZ.</summary>
        public void RBox(float w, float h, float d, uint color, float px, float py, float pz, float rx, float ry, float rz, PartKey key = PartKey.Body)
        {
            Style(color, key);
            SetTransform(px, py, pz, rx, ry, rz);
            BoxLocal(w, h, d);
            ResetTransform();
        }

        /// <summary>Web b.cylinder({ radius, length, axis, segments, position }); axis 0 = x, 1 = y, 2 = z.</summary>
        public void Cyl(float radius, float length, int axis, int segments, float px, float py, float pz, uint color, PartKey key = PartKey.Body)
        {
            Style(color, key);
            // three CylinderGeometry runs along y with x = r sin, z = r cos; the web turns it by
            // [0, 0, PI/2] for the x axis and [PI/2, 0, 0] for the z axis
            if (axis == 0) SetTransform(px, py, pz, 0, 0, Mathf.PI * 0.5f);
            else if (axis == 2) SetTransform(px, py, pz, Mathf.PI * 0.5f, 0, 0);
            else SetTransform(px, py, pz, 0, 0, 0);
            float h = length * 0.5f;
            int top = Vert(0, h, 0, 0, 1, 0), bottom = Vert(0, -h, 0, 0, -1, 0);
            for (int i = 0; i < segments; i++)
            {
                double a0 = i * 2.0 * Math.PI / segments, a1 = (i + 1) * 2.0 * Math.PI / segments;
                float s0 = (float)Math.Sin(a0), c0 = (float)Math.Cos(a0), s1 = (float)Math.Sin(a1), c1 = (float)Math.Cos(a1);
                Quad(Vert(radius * s0, -h, radius * c0, s0, 0, c0), Vert(radius * s1, -h, radius * c1, s1, 0, c1),
                     Vert(radius * s1, h, radius * c1, s1, 0, c1), Vert(radius * s0, h, radius * c0, s0, 0, c0));
                int t0 = Vert(radius * s0, h, radius * c0, 0, 1, 0), t1 = Vert(radius * s1, h, radius * c1, 0, 1, 0);
                tri.Add(top); tri.Add(t0); tri.Add(t1);
                int b0 = Vert(radius * s0, -h, radius * c0, 0, -1, 0), b1 = Vert(radius * s1, -h, radius * c1, 0, -1, 0);
                tri.Add(bottom); tri.Add(b0); tri.Add(b1);
            }
            ResetTransform();
        }

        /// <summary>Web b.prism(points, z0, z1): a CONVEX outline in the x/y plane extruded along z.</summary>
        public void Prism(float[] xy, float z0, float z1, uint color, PartKey key = PartKey.Body)
        {
            Style(color, key);
            int n = xy.Length / 2;
            float cx = 0, cy = 0;
            for (int i = 0; i < n; i++) { cx += xy[i * 2]; cy += xy[i * 2 + 1]; }
            cx /= n; cy /= n;
            for (int cap = 0; cap < 2; cap++)
            {
                float z = cap == 0 ? z0 : z1, nz = cap == 0 ? -1 : 1;
                int first = Vert(xy[0], xy[1], z, 0, 0, nz);
                int prev = Vert(xy[2], xy[3], z, 0, 0, nz);
                for (int i = 2; i < n; i++)
                {
                    int cur = Vert(xy[i * 2], xy[i * 2 + 1], z, 0, 0, nz);
                    tri.Add(first); tri.Add(prev); tri.Add(cur);
                    prev = cur;
                }
            }
            for (int i = 0; i < n; i++)
            {
                int j = (i + 1) % n;
                float ax = xy[i * 2], ay = xy[i * 2 + 1], bx = xy[j * 2], by = xy[j * 2 + 1];
                float nx = by - ay, ny = -(bx - ax);
                float len = Mathf.Sqrt(nx * nx + ny * ny);
                if (len < 1e-6f) continue;
                nx /= len; ny /= len;
                if (nx * ((ax + bx) * 0.5f - cx) + ny * ((ay + by) * 0.5f - cy) < 0) { nx = -nx; ny = -ny; }
                Quad(Vert(ax, ay, z0, nx, ny, 0), Vert(bx, by, z0, nx, ny, 0), Vert(bx, by, z1, nx, ny, 0), Vert(ax, ay, z1, nx, ny, 0));
            }
        }

        /// <summary>A small sphere (the tail lamp bulb: web sphereGeometry(0.045, 12, 12), here 8 x 6).</summary>
        public void Sphere(float radius, float px, float py, float pz, uint color, PartKey key, int segments = 8, int rings = 6)
        {
            Style(color, key);
            SetTransform(px, py, pz, 0, 0, 0);
            for (int r = 0; r < rings; r++)
            {
                double v0 = Math.PI * r / rings, v1 = Math.PI * (r + 1) / rings;
                for (int s = 0; s < segments; s++)
                {
                    double u0 = 2 * Math.PI * s / segments, u1 = 2 * Math.PI * (s + 1) / segments;
                    int a = SphereVert(radius, u0, v0), b = SphereVert(radius, u1, v0), c = SphereVert(radius, u1, v1), d = SphereVert(radius, u0, v1);
                    if (r > 0) { tri.Add(a); tri.Add(b); tri.Add(c); }
                    if (r < rings - 1) { tri.Add(a); tri.Add(c); tri.Add(d); }
                }
            }
            ResetTransform();
        }

        private int SphereVert(float radius, double u, double v)
        {
            float nx = (float)(Math.Sin(v) * Math.Cos(u)), ny = (float)Math.Cos(v), nz = (float)(Math.Sin(v) * Math.Sin(u));
            return Vert(nx * radius, ny * radius, nz * radius, nx, ny, nz);
        }

        /// <summary>
        /// To the Unity vehicle frame: (x, y, z) -> (z, y, x). That is a reflection, so every triangle is
        /// re-wound from its own normal: Unity draws a face whose (b - a) x (c - a) points at the viewer.
        /// </summary>
        public MeshData Build()
        {
            int n = pos.Count;
            var data = new MeshData
            {
                vertices = new Vector3[n], normals = new Vector3[n], colors = col.ToArray(), uv = uvs.ToArray(), triangles = tri.ToArray(),
            };
            for (int i = 0; i < n; i++)
            {
                Vector3 p = pos[i], q = nrm[i];
                data.vertices[i] = new Vector3(p.z, p.y, p.x);
                float len = Mathf.Sqrt(q.x * q.x + q.y * q.y + q.z * q.z);
                data.normals[i] = len > 1e-6f ? new Vector3(q.z / len, q.y / len, q.x / len) : Vector3.up;
            }
            int[] t = data.triangles;
            for (int i = 0; i < t.Length; i += 3)
            {
                Vector3 a = data.vertices[t[i]], b = data.vertices[t[i + 1]], c = data.vertices[t[i + 2]];
                Vector3 g = Vector3.Cross(b - a, c - a);
                Vector3 want = data.normals[t[i]] + data.normals[t[i + 1]] + data.normals[t[i + 2]];
                if (Vector3.Dot(g, want) < 0f) { int s = t[i + 1]; t[i + 1] = t[i + 2]; t[i + 2] = s; }
            }
            pos.Clear(); nrm.Clear(); col.Clear(); uvs.Clear(); tri.Clear();
            return data;
        }
    }

    public static class RunningGear
    {
        // web trainModels.js
        public const float LocoHalfLength = 10.28f;   // LOCO_DIM.halfLength
        public const float LocoHalfWidth = 1.576f;    // LOCO_DIM.halfWidth
        public const float CoachBodyLift = 1.05f;     // COACH_BODY_LIFT
        public const float Gauge = 1.676f;            // TRACK.gauge (Indian broad gauge, 1676 mm)

        private const uint White = 0xffffff, Dark = 0x232527;

        private static readonly Dictionary<string, Mesh> cache = new Dictionary<string, Mesh>();

        private static Mesh Cached(string key, Func<MeshData> build)
        {
            if (cache.TryGetValue(key, out var m) && m != null) return m;
            m = build().ToMesh(key);
            cache[key] = m;
            return m;
        }

        // ------------------------------------------------------------------ liveries (procedural loco)

        /// <summary>Web LIVERIES[id].paint / paint2 for the locomotive classes (gameConfig.js; the table is
        /// not in the shared config export). Unknown or empty = the WAP-7 colours, as on the web.</summary>
        public static void LocoLivery(string livery, out uint paint, out uint paint2)
        {
            switch (livery)
            {
                case "wap5": paint = 0xecebe6; paint2 = 0xe0552d; break; // off-white, red-orange bands
                case "wap4": paint = 0x7a1f22; paint2 = 0xe9d27a; break; // deep red, yellow-cream band
                case "wdm3d": paint = 0x34445e; paint2 = 0xe6dfcf; break; // navy lower body, cream upper
                case "vandeBharat": paint = 0x0a2e7a; paint2 = 0xeaecef; break; // royal blue bands on off-white
                default: paint = 0xf2f2ee; paint2 = 0xd8232a; break;     // wap7: white body, red waist band
            }
        }

        // ------------------------------------------------------------------ public meshes (cached)

        /// <summary>Web buildLocomotive(): the stand-in body (one mesh, 1 draw call) in a class livery.</summary>
        public static Mesh Locomotive(string livery)
        {
            string id = livery == "wap5" || livery == "wap4" || livery == "wdm3d" || livery == "vandeBharat" ? livery : "wap7";
            return Cached("ProcLoco_" + id, () => LocomotiveData(id));
        }

        /// <summary>The body shell + underframe only: the shadow caster of a GLB loco (web locoShadowGeo, simplified).</summary>
        public static Mesh LocomotiveShadow() => Cached("ProcLocoShadow", () =>
        {
            var b = new WebMeshBuilder();
            b.Box(-LocoHalfLength + 0.15f, LocoHalfLength - 0.15f, 0.95f, 1.3f, -1.5f, 1.5f, Dark);
            b.Prism(LocoProfile(LocoHalfLength), -LocoHalfWidth, LocoHalfWidth, White);
            return b.Build();
        });

        /// <summary>Web buildBogieFrame(kind): "loco", "coach" (LHB / FIAT) or "icf" (also under wagons).</summary>
        public static Mesh BogieFrame(string kind)
        {
            string k = kind == "loco" || kind == "icf" ? kind : "coach";
            return Cached("Bogie_" + k, () => BogieData(k));
        }

        /// <summary>Web buildWheelset(radius); the axle runs along Unity local X, centred on the origin.</summary>
        public static Mesh Wheelset(float radius) =>
            Cached("Wheelset_" + Mathf.RoundToInt(radius * 10000f), () => WheelsetData(radius));

        /// <summary>Web buildWagonProxy(type, length): the cheap stand-in of a GLB wagon ("btpn", "bvzi", else BCNA).</summary>
        public static Mesh WagonProxy(string type, float length) =>
            Cached("WagonProxy_" + type + "_" + Mathf.RoundToInt(length * 1000f), () => WagonProxyData(type, length));

        /// <summary>Web buildRearEndIndicators(type): "lhb", "icf", "boxn" (X on the wagon wall) or "van" (no X).
        /// Origin = centre of the rear end wall at rail level, the body towards +Z.</summary>
        public static Mesh RearEnd(string type)
        {
            string t = type == "icf" || type == "boxn" || type == "van" || VanTail(type, out _) ? type : "lhb";
            return Cached("RearEnd_" + t, () => RearEndData(t));
        }

        /// <summary>The tail lamp bulb (web sphere r 0.045, red, emissive when on), centred on the origin.</summary>
        public static Mesh TailBulb() => Cached("TailBulb", () =>
        {
            var b = new WebMeshBuilder();
            b.Sphere(0.045f, 0, 0, 0, 0xff1111, PartKey.Lamp);
            return b.Build();
        });

        /// <summary>A box in the Unity vehicle frame (shadow-only stand-ins); not cached.</summary>
        public static Mesh BoxMesh(string name, Vector3 centre, Vector3 size)
        {
            var b = new WebMeshBuilder();
            b.Box(centre.z - size.z * 0.5f, centre.z + size.z * 0.5f, centre.y - size.y * 0.5f, centre.y + size.y * 0.5f,
                  centre.x - size.x * 0.5f, centre.x + size.x * 0.5f, White);
            return b.Build().ToMesh(name);
        }

        /// <summary>Web tailLampPosition(type) in the rear-end frame, converted to Unity (x right, y up, z forward).</summary>
        public static Vector3 TailLampPosition(string type)
        {
            if (type == "boxn" || type == "van") return new Vector3(-1.1f, 1.98f, 0.13f);
            if (VanTail(type, out var v)) return new Vector3(0f, v.lampY, v.lampOn - 0.085f);
            float vw = type == "icf" ? 0.55f : 0.66f;
            return new Vector3(-(vw + 0.4f), 1.98f, -0.09f);
        }

        /// <summary>Which rear end a vehicle carries (web lastVehicleType: brake van = "van", else the consist type).
        /// Game assumption: GLB wagons without a brake van behind them take the wagon markings ("boxn"), not a
        /// coach's gangway door.</summary>
        public static string RearEndType(in VehicleSpec spec)
        {
            if (spec.isVan || spec.type == "bvzi") return "van";
            if (spec.kind == VehicleKind.Glb || spec.type == "boxn") return "boxn";
            if (!string.IsNullOrEmpty(spec.van)) return spec.type + "-" + spec.van; // X painted on the van, LV disc, lamp on the X
            return spec.type == "icf" ? "icf" : "lhb";
        }

        // ------------------------------------------------------------------ builders (web numbers)

        /// <summary>Side profile of the body (x, y): vertical lower front, raked windscreen, rounded roof edge.</summary>
        private static float[] LocoProfile(float HL) => new[]
        {
            -HL, 1.3f, HL, 1.3f, HL, 2.62f, HL - 0.42f, 3.72f, HL - 0.62f, 3.92f, HL - 0.9f, 4.0f,
            -(HL - 0.9f), 4.0f, -(HL - 0.62f), 3.92f, -(HL - 0.42f), 3.72f, -HL, 2.62f,
        };

        internal static MeshData LocomotiveData(string livery)
        {
            var b = new WebMeshBuilder();
            LocoLivery(livery, out b.paint, out b.paint2);
            const float HL = LocoHalfLength, HW = LocoHalfWidth;
            float slope = Mathf.Atan2(0.42f, 1.1f); // windscreen rake

            // underframe + body shell
            b.Box(-HL + 0.15f, HL - 0.15f, 0.95f, 1.3f, -1.5f, 1.5f, Dark);
            b.Prism(LocoProfile(HL), -HW, HW, White, PartKey.Paint);

            // livery bands (secondary colour) on both sides and both ends
            b.Box(-HL - 0.006f, HL + 0.006f, 1.95f, 2.35f, -HW - 0.006f, HW + 0.006f, White, PartKey.Paint2);
            b.Box(-HL - 0.004f, HL + 0.004f, 1.3f, 1.62f, -HW - 0.004f, HW + 0.004f, 0x6e7378); // grey skirt

            // machine-room louvres along both sides
            foreach (float x in new[] { -6.3f, -3.4f, -0.5f, 2.4f, 5.3f })
            {
                for (int side = 1; side >= -1; side -= 2)
                {
                    if (side > 0) b.Box(x - 1.2f, x + 1.2f, 2.75f, 3.6f, HW, HW + 0.025f, 0x3a3e43);
                    else b.Box(x - 1.2f, x + 1.2f, 2.75f, 3.6f, -HW - 0.025f, -HW, 0x3a3e43);
                    for (int k = 0; k < 6; k++)
                    {
                        if (side > 0) b.Box(x - 1.15f, x + 1.15f, 2.8f + k * 0.13f, 2.84f + k * 0.13f, HW + 0.025f, HW + 0.035f, 0x5a5f66);
                        else b.Box(x - 1.15f, x + 1.15f, 2.8f + k * 0.13f, 2.84f + k * 0.13f, -HW - 0.035f, -HW - 0.025f, 0x5a5f66);
                    }
                }
            }

            for (int end = 1; end >= -1; end -= 2)
            {
                float fx = end * HL; // front face x
                // web xr(a, c) = end > 0 ? [a, c] : [-c, -a]; out(d) = fx + end * d
                void XBox(float a, float c, float y0, float y1, float z0, float z1, uint color, PartKey key = PartKey.Body)
                {
                    if (end > 0) b.Box(a, c, y0, y1, z0, z1, color, key);
                    else b.Box(-c, -a, y0, y1, z0, z1, color, key);
                }
                float Out(float d) => fx + end * d;

                // raked windscreen: two panes split by a centre pillar
                foreach (float z in new[] { -0.68f, 0.68f })
                    b.RBox(0.04f, 1.02f, 1.2f, 0x10181f, fx - end * 0.215f, 3.16f, z, 0, 0, end * slope, PartKey.Glass);
                b.RBox(0.06f, 1.05f, 0.12f, Dark, fx - end * 0.2f, 3.16f, 0, 0, 0, end * slope);
                // wiper arms
                foreach (float z in new[] { -0.68f, 0.68f })
                    b.RBox(0.03f, 0.7f, 0.03f, 0x111111, fx - end * 0.12f, 2.95f, z + 0.2f, end * 0.5f, 0, end * slope);

                // roof-front headlamp housing + lamp (WAP-7 style central headlight)
                XBox(HL - 1.0f, HL - 0.55f, 3.95f, 4.18f, -0.32f, 0.32f, 0x2c2f33);
                b.Cyl(0.17f, 0.06f, 0, 16, fx - end * 0.53f, 4.065f, 0, 0xfffbe8, end > 0 ? PartKey.Lamp : PartKey.Body);
                // marker / tail lamps at the lower front corners
                foreach (float z in new[] { -1.12f, 1.12f })
                {
                    b.Cyl(0.09f, 0.05f, 0, 12, Out(0.02f), 2.35f, z, end > 0 ? 0xfffbe8u : 0xc81b1bu, end > 0 ? PartKey.Lamp : PartKey.Body);
                    b.Cyl(0.07f, 0.05f, 0, 10, Out(0.02f), 2.12f, z, 0xd23a1a);
                }
                // headstock: black lower front, buffers, centre-buffer coupler, cowcatcher
                XBox(HL - 0.05f, HL + 0.04f, 0.95f, 1.3f, -1.5f, 1.5f, 0x1b1c1e);
                foreach (float z in new[] { -0.98f, 0.98f })
                {
                    b.Cyl(0.11f, 0.45f, 0, 10, Out(0.25f), 1.105f, z, 0x333333);
                    b.Cyl(0.24f, 0.06f, 0, 16, Out(0.48f), 1.105f, z, 0x2b2b2b);
                }
                XBox(HL, HL + 0.62f, 0.98f, 1.22f, -0.17f, 0.17f, 0x2a2a2a);
                b.RBox(0.08f, 0.75f, 2.7f, 0x2b2b2b, Out(0.3f), 0.55f, 0, 0, 0, -end * 0.35f);
                // cab side windows & doors (driver's door near each cab)
                for (int z = 1; z >= -1; z -= 2)
                {
                    float za = z > 0 ? HW + 0.004f : -HW - 0.02f, zb = z > 0 ? HW + 0.02f : -HW - 0.004f;
                    XBox(HL - 1.45f, HL - 0.6f, 2.85f, 3.55f, za, zb, 0x10181f, PartKey.Glass);
                    XBox(HL - 2.55f, HL - 1.7f, 1.45f, 3.6f, za, zb, 0x7d1414);
                    if (z > 0) XBox(HL - 2.4f, HL - 1.85f, 2.95f, 3.45f, HW + 0.02f, HW + 0.03f, 0x10181f, PartKey.Glass);
                    else XBox(HL - 2.4f, HL - 1.85f, 2.95f, 3.45f, -HW - 0.03f, -HW - 0.02f, 0x10181f, PartKey.Glass);
                    // grab handles
                    foreach (float hx in new[] { HL - 2.65f, HL - 1.6f })
                    {
                        if (z > 0) XBox(hx - 0.025f, hx + 0.025f, 1.6f, 3.3f, HW + 0.03f, HW + 0.08f, 0xcfcfcf);
                        else XBox(hx - 0.025f, hx + 0.025f, 1.6f, 3.3f, -HW - 0.08f, -HW - 0.03f, 0xcfcfcf);
                    }
                    // steps under the door
                    if (z > 0) XBox(HL - 2.55f, HL - 1.7f, 0.75f, 0.82f, HW - 0.2f, HW + 0.05f, 0x3a3a3a);
                    else XBox(HL - 2.55f, HL - 1.7f, 0.75f, 0.82f, -HW - 0.05f, -HW + 0.2f, 0x3a3a3a);
                }
            }

            // roof: raised central hatches, equipment, two pantographs on insulators
            b.Box(-7.6f, 7.6f, 4.0f, 4.22f, -1.05f, 1.05f, 0x6e7378);
            b.Box(-2.5f, 2.5f, 4.22f, 4.42f, -0.7f, 0.7f, 0x4e5358);
            foreach (float x in new[] { -1.6f, 0f, 1.6f }) b.Cyl(0.09f, 0.35f, 1, 12, x, 4.6f, 0, 0x8a4b2a);
            b.Box(-3.6f, 3.6f, 4.74f, 4.8f, -0.05f, 0.05f, 0x9aa0a6); // roof bus bar
            AddPantograph(b, -5.4f, true);
            AddPantograph(b, 5.4f, false);
            return b.Build();
        }

        /// <summary>Single-arm pantograph; the raised one reaches the contact wire (5.5 m above rail).</summary>
        private static void AddPantograph(WebMeshBuilder b, float x, bool raised)
        {
            const float baseY = 4.42f;
            b.Box(x - 0.9f, x + 0.9f, baseY - 0.2f, baseY, -0.75f, 0.75f, 0x3d4045);
            foreach (float z in new[] { -0.6f, 0.6f })
                foreach (float dx in new[] { -0.75f, 0.75f })
                    b.Cyl(0.07f, 0.22f, 1, 12, x + dx, baseY - 0.31f + 0.2f, z, 0x8a4b2a);
            float kneeX = raised ? x + 1.05f : x + 1.35f, kneeY = raised ? 5.05f : 4.62f;
            float headX = x + 0.1f, headY = raised ? 5.5f : 4.7f;
            void Strut(float fx, float fy, float tx, float ty, float z, float t)
            {
                float len = Mathf.Sqrt((tx - fx) * (tx - fx) + (ty - fy) * (ty - fy));
                b.RBox(len, t, t, 0x2f3235, (fx + tx) * 0.5f, (fy + ty) * 0.5f, z, 0, 0, Mathf.Atan2(ty - fy, tx - fx));
            }
            foreach (float z in new[] { -0.32f, 0.32f })
            {
                Strut(x - 0.55f, baseY + 0.05f, kneeX, kneeY, z, 0.07f);
                Strut(kneeX, kneeY, headX, headY, z * 0.5f, 0.05f);
            }
            b.Box(headX - 0.12f, headX + 0.12f, headY - 0.02f, headY + 0.03f, -0.95f, 0.95f, 0xb5b8bb);
        }

        internal static MeshData BogieData(string kind)
        {
            if (kind == "icf") return IcfBogieData();
            var b = new WebMeshBuilder { bodyGloss = 0.4f }; // web mats.running (roughness 0.6)
            bool loco = kind == "loco";
            float len = loco ? 4.6f : 3.4f;
            float r = loco ? 0.546f : 0.4575f;
            float[] axles = loco ? new[] { -1.9f, 0f, 1.9f } : new[] { -1.28f, 1.28f };
            for (int z = 1; z >= -1; z -= 2)
            {
                float zc = z * 1.08f;
                b.Box(-len / 2, len / 2, r + 0.05f, r + 0.35f, zc - 0.12f, zc + 0.12f, 0x2a2c2f);
                foreach (float ax in axles)
                {
                    b.Box(ax - 0.22f, ax + 0.22f, r - 0.15f, r + 0.15f, zc - 0.14f, zc + 0.14f, 0x36393c); // axle box
                    // primary coil springs: tall on the loco bogie, low over the axle boxes on the LHB bogie
                    if (loco) b.Cyl(0.11f, 0.35f, 1, 8, ax, r + 0.5f, zc, 0x8c2020);
                    else b.Cyl(0.1f, 0.18f, 1, 8, ax, r + 0.24f, zc, 0x3c3f42);
                }
            }
            b.Box(-0.35f, 0.35f, r + 0.1f, r + 0.4f, -1.08f, 1.08f, 0x2a2c2f); // transom
            if (!loco)
            {
                // LHB (FIAT) bogie: bolster beam + two large black air springs that carry the body
                b.Box(-0.45f, 0.45f, r + 0.35f, r + 0.47f, -1.3f, 1.3f, 0x2a2c2f);
                foreach (float z in new[] { -1.0f, 1.0f }) b.Cyl(0.26f, 0.14f, 1, 14, 0, CoachBodyLift - 0.05f, z, 0x1b1b1b);
                // brake discs on each axle (LHB coaches have disc brakes)
                foreach (float ax in new[] { -1.28f, 1.28f })
                    foreach (float z in new[] { -0.35f, 0.35f })
                        b.Cyl(0.3f, 0.06f, 2, 14, ax, r, z, 0x4b4f53);
            }
            else
            {
                foreach (float ax in new[] { -0.95f, 0.95f }) b.Box(ax - 0.4f, ax + 0.4f, 0.25f, 0.85f, -0.6f, 0.6f, 0x232527); // traction motors
            }
            return b.Build();
        }

        /// <summary>ICF all-coil bogie: big black dashpot springs at each axle box, bolster springs, tread brakes.</summary>
        private static MeshData IcfBogieData()
        {
            var b = new WebMeshBuilder { bodyGloss = 0.4f };
            const float r = 0.4575f, ax = 1.448f;
            for (int z = 1; z >= -1; z -= 2)
            {
                float zc = z * 1.1f;
                b.Box(-ax - 0.45f, ax + 0.45f, r + 0.08f, r + 0.36f, zc - 0.11f, zc + 0.11f, 0x2b2d30); // side frame
                foreach (float x in new[] { -ax, ax })
                {
                    b.Box(x - 0.2f, x + 0.2f, r - 0.14f, r + 0.12f, zc - 0.13f, zc + 0.13f, 0x34373a); // axle box
                    foreach (float dx in new[] { -0.32f, 0.32f }) b.Cyl(0.1f, 0.32f, 1, 10, x + dx, r + 0.22f, zc, 0x1b1c1e); // dashpot springs
                    b.Box(x - 0.55f, x - 0.42f, r - 0.25f, r + 0.15f, zc - 0.25f, zc - 0.05f, 0x3a3c3e); // brake block
                }
                foreach (float dx in new[] { -0.35f, 0.35f }) b.Cyl(0.15f, 0.42f, 1, 12, dx, CoachBodyLift - 0.27f, zc - z * 0.15f, 0x1b1c1e); // bolster springs
            }
            b.Box(-0.5f, 0.5f, r + 0.2f, r + 0.42f, -1.25f, 1.25f, 0x2b2d30); // bolster
            b.Box(-ax + 0.3f, ax - 0.3f, r + 0.15f, r + 0.3f, -0.12f, 0.12f, 0x2b2d30); // transoms
            return b.Build();
        }

        internal static MeshData WheelsetData(float radius)
        {
            var b = new WebMeshBuilder { bodyGloss = 0.4f };
            float half = Gauge / 2;
            foreach (float z in new[] { half, -half })
            {
                b.Cyl(radius, 0.13f, 2, 20, 0, 0, z, 0x3b3836);
                b.Cyl(radius * 1.06f, 0.025f, 2, 20, 0, 0, z - Mathf.Sign(z) * 0.07f, 0x2e2c2a); // flange
                b.Box(-0.04f, 0.04f, 0, radius * 0.85f, z - 0.075f, z + 0.075f, 0x8f8a82); // marker so rotation is visible
            }
            b.Cyl(0.08f, Gauge, 2, 8, 0, 0, 0, 0x222222);
            return b.Build();
        }

        internal static MeshData WagonProxyData(string type, float length)
        {
            var b = new WebMeshBuilder();
            float HL = length / 2 - 0.3f; // body ends (couplers excluded)
            const float W = 1.55f;
            const float y0 = 1.12f; // floor
            const uint Under = 0x1f1d1c;
            b.Box(-HL, HL, y0 - 0.25f, y0, -W + 0.15f, W - 0.15f, Under); // underframe
            b.Box(-HL - 0.3f, -HL, 0.95f, 1.18f, -0.18f, 0.18f, 0x1d1d1d); // couplers
            b.Box(HL, HL + 0.3f, 0.95f, 1.18f, -0.18f, 0.18f, 0x1d1d1d);
            if (type == "btpn")
            {
                // petrol tank wagon: a long tank on a low frame, a dome on top, walkway frames at the ends
                const uint Tank = 0x304b19;
                b.Cyl(1.3f, 2 * HL - 1.0f, 0, 18, 0, y0 + 1.42f, 0, Tank);
                foreach (float e in new[] { -1f, 1f }) b.Cyl(1.22f, 0.2f, 0, 18, e * (HL - 0.4f), y0 + 1.42f, 0, 0x26391a); // dished ends
                b.Cyl(0.45f, 0.45f, 1, 12, 0, y0 + 2.8f, 0, Tank); // dome
                b.Box(-HL, HL, y0, y0 + 0.12f, -W, W, Under); // frame
            }
            else if (type == "bvzi")
            {
                // brake van: silver body, grey roof, end platforms and dark windows
                b.Box(-HL + 1.1f, HL - 1.1f, y0, 3.45f, -1.45f, 1.45f, 0xe0e2e4);
                b.Box(-HL + 1.0f, HL - 1.0f, 3.45f, 3.6f, -1.5f, 1.5f, 0xd4d7da); // roof
                b.Box(-HL, HL, y0, y0 + 0.12f, -W, W, 0x3a3b3d); // platforms
                b.Box(-1.6f, 1.6f, 2.3f, 2.9f, 1.45f, 1.47f, 0x2a3238); // side windows
                b.Box(-1.6f, 1.6f, 2.3f, 2.9f, -1.47f, -1.45f, 0x2a3238);
                b.Box(HL - 1.12f, HL - 1.08f, 2.3f, 2.9f, -0.9f, 0.9f, 0x2a3238); // end windows
                b.Box(-HL + 1.08f, -HL + 1.12f, 2.3f, 2.9f, -0.9f, 0.9f, 0x2a3238);
            }
            else
            {
                // BCNA covered wagon: tall brown box, low-arched roof, darker sliding doors
                b.Box(-HL, HL, y0, 3.55f, -W, W, 0x5e3a1c);
                b.Box(-HL + 0.05f, HL - 0.05f, 3.55f, 3.72f, -W + 0.08f, W - 0.08f, 0x4a2e17); // roof
                b.Box(-HL + 0.1f, HL - 0.1f, 3.72f, 3.82f, -W + 0.6f, W - 0.6f, 0x4a2e17);
                b.Box(-1.3f, 1.3f, y0 + 0.1f, 3.35f, W, W + 0.04f, 0x3e2613); // doors
                b.Box(-1.3f, 1.3f, y0 + 0.1f, 3.35f, -W - 0.04f, -W, 0x3e2613);
            }
            return b.Build();
        }

        /// <summary>Web VAN_TAIL: where a luggage/generator van carries its LV disc and tail lamp. wall/lampOn = x of what they
        /// hang on, from the coach type's end (inwards +); the X is painted on the van itself (VanModels.cs).</summary>
        internal struct VanTailSpec { public float wall, lampOn, lampY, lvY, lvZ; }
        internal static bool VanTail(string type, out VanTailSpec t)
        {
            t = default;
            switch (type)
            {
                case "lhb-eog": t = new VanTailSpec { lampOn = -0.07f, lampY = 2.61f, lvY = 2.41f, lvZ = 1.32f }; return true;
                case "lhb-slr": t = new VanTailSpec { lampOn = -0.07f, lampY = 2.61f, lvY = 2.2f, lvZ = 1.3f }; return true;
                case "icf-slr": t = new VanTailSpec { wall = 0.1245f, lampOn = 0.1245f, lampY = 1.87f, lvY = 1.62f, lvZ = 1.28f }; return true;
                default: return false;
            }
        }

        /// <summary>Web buildVanRearEnd: the red LV disc on its hook and the round tail lamp on the X.</summary>
        private static MeshData VanRearEndData(VanTailSpec t)
        {
            var b = new WebMeshBuilder();
            float wall = t.wall, ly = t.lvY, lz = t.lvZ;
            b.Box(wall - 0.03f, wall, ly + 0.1f, ly + 0.34f, lz - 0.02f, lz + 0.02f, 0xc9ccce);
            b.Cyl(0.165f, 0.012f, 0, 28, wall - 0.036f, ly, lz, 0xb3221f, PartKey.Reflect);
            b.Box(wall - 0.046f, wall - 0.041f, ly - 0.075f, ly + 0.075f, lz - 0.1f, lz - 0.072f, 0xf6f3ec, PartKey.Reflect);
            b.Box(wall - 0.046f, wall - 0.041f, ly - 0.075f, ly - 0.047f, lz - 0.1f, lz - 0.015f, 0xf6f3ec, PartKey.Reflect);
            for (int d = -1; d <= 1; d += 2)
                b.RBox(0.005f, 0.155f, 0.028f, 0xf6f3ec, wall - 0.0435f, ly, lz + 0.055f + d * 0.025f, d * 0.32f, 0, 0, PartKey.Reflect);
            b.Cyl(0.145f, 0.05f, 0, 24, t.lampOn - 0.025f, t.lampY, 0, 0x2a2b2d);
            b.Cyl(0.118f, 0.05f, 0, 24, t.lampOn - 0.035f, t.lampY, 0, 0x8f1518);
            return b.Build();
        }

        internal static MeshData RearEndData(string type)
        {
            if (type == "boxn") return WagonRearEndData(true);
            if (type == "van") return WagonRearEndData(false); // brake van: LV board + tail lamp, no X
            if (VanTail(type, out var tail)) return VanRearEndData(tail);
            var b = new WebMeshBuilder();
            bool icf = type == "icf";
            float reach = (icf ? 0.7f : 0.5f) / 2 + 0.02f; // how far the gangway bellows stick out
            float vw = icf ? 0.55f : 0.66f;
            float y0 = CoachBodyLift + 0.3f;
            float y1 = CoachBodyLift + 2.45f;
            float xf = -reach - 0.012f; // face of the gangway door

            // 1. closed gangway door over the bellows
            b.Box(-reach - 0.01f, -reach + 0.02f, y0, y1, -vw, vw, 0x2c2f33);
            b.Box(-reach - 0.012f, -reach - 0.008f, y0 + 0.15f, y1 - 0.15f, -vw + 0.12f, vw - 0.12f, 0x34383d);

            // 2. the "X": two diagonal yellow bars with a white border, corner to corner
            float dy = y1 - y0 - 0.25f;
            float dz = 2 * vw - 0.2f;
            float len = Mathf.Sqrt(dy * dy + dz * dz);
            float ang = Mathf.Atan2(dy, dz);
            float yc = (y0 + y1) / 2;
            for (int sgn = 1; sgn >= -1; sgn -= 2)
            {
                b.RBox(0.008f, 0.24f, len + 0.06f, 0xf4f2ea, xf - 0.004f, yc, 0, sgn * ang, 0, 0, PartKey.Reflect);
                b.RBox(0.008f, 0.16f, len, 0xf7c600, xf - 0.012f, yc, 0, sgn * ang, 0, 0, PartKey.Reflect);
            }

            // 3. "LV" board on the end wall, right of the gangway (black letters on yellow)
            float lz = vw + 0.42f;
            float ly = CoachBodyLift + 0.75f;
            b.Cyl(0.27f, 0.02f, 0, 28, -0.025f, ly, lz, 0x111111);
            b.Cyl(0.25f, 0.02f, 0, 28, -0.035f, ly, lz, 0xf5c316, PartKey.Reflect);
            LvLetters(b, -0.05f, -0.044f, -0.047f, ly, lz);

            // 4. tail lamp bracket + housing on the left of the gangway
            float tz = -(vw + 0.4f);
            b.Box(-0.05f, 0.02f, 1.9f, 1.96f, tz - 0.05f, tz + 0.05f, 0x1f2022);
            b.Cyl(0.075f, 0.08f, 0, 16, -0.04f, 1.98f, tz, 0x1a1a1a);
            return b.Build();
        }

        private static void LvLetters(WebMeshBuilder b, float x0, float x1, float xv, float ly, float lz)
        {
            // L
            b.Box(x0, x1, ly - 0.11f, ly + 0.11f, lz - 0.15f, lz - 0.115f, 0x111111);
            b.Box(x0, x1, ly - 0.11f, ly - 0.075f, lz - 0.15f, lz - 0.04f, 0x111111);
            // V (two slanted strokes)
            for (int sgn = -1; sgn <= 1; sgn += 2)
                b.RBox(0.006f, 0.24f, 0.035f, 0x111111, xv, ly, lz + 0.075f + sgn * 0.03f, sgn * 0.27f, 0, 0);
        }

        /// <summary>Last wagon of a goods train: the X painted on the end wall (there is no gangway), the LV
        /// board and the tail lamp bracket. The wall is 0.3 m in from the coupler face (the rear-end origin).</summary>
        private static MeshData WagonRearEndData(bool withX)
        {
            var b = new WebMeshBuilder();
            const float xf = 0.215f; // just proud of the end stanchions
            const float y0 = 1.35f, y1 = 3.05f, hz = 1.3f;
            float len = Mathf.Sqrt((y1 - y0) * (y1 - y0) + 4 * hz * hz);
            float ang = Mathf.Atan2(y1 - y0, 2 * hz);
            if (withX)
            {
                for (int sgn = 1; sgn >= -1; sgn -= 2)
                {
                    b.RBox(0.008f, 0.24f, len + 0.06f, 0xf4f2ea, xf, (y0 + y1) / 2, 0, sgn * ang, 0, 0, PartKey.Reflect);
                    b.RBox(0.008f, 0.16f, len, 0xf7c600, xf - 0.008f, (y0 + y1) / 2, 0, sgn * ang, 0, 0, PartKey.Reflect);
                }
            }
            const float lz = 0.95f, ly = 1.05f;
            b.Cyl(0.27f, 0.02f, 0, 28, xf - 0.01f, ly, lz, 0x111111);
            b.Cyl(0.25f, 0.02f, 0, 28, xf - 0.02f, ly, lz, 0xf5c316, PartKey.Reflect);
            LvLetters(b, xf - 0.036f, xf - 0.03f, xf - 0.033f, ly, lz);
            b.Box(xf - 0.07f, xf, 1.9f, 1.96f, -1.15f, -1.05f, 0x1f2022);
            b.Cyl(0.075f, 0.08f, 0, 16, xf - 0.04f, 1.98f, -1.1f, 0x1a1a1a);
            return b.Build();
        }
    }
}
