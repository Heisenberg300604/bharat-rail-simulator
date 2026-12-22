// PersonMesh — the two people meshes the crowd shader animates (Shaders/Resources/BharatRailCrowd.shader).
//   Full:   web world/models/peopleGeometry.js buildPersonGeometryFar, part by part (about 600 triangles)
//   Simple: a mobile-only stand-in for people further off (about 170 triangles): the same joints and codes, one
//           box per leg, no hands, eyes or folds. The web's 2.6k-triangle near person is not used on phones.
// Built in the web person frame (faces +x, y up, z right), stored with x negated (winding reversed), as glTFast
// imports the web's models; uv0 = (part, limb, baked shade).

using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.World
{
    public static class PersonMesh
    {
        private const int Skin = 0, Top = 1, Bottom = 2, Hair = 3, Shoes = 4, Load = 5, Shadow = 6, Skirt = 7, Dupatta = 8; // part
        private const int None = 0, LThigh = 1, LArm = 3, SkirtL = 5, HeadLoad = 6, Bag = 7, Head = 8, LShin = 9, LFore = 11, HairLong = 13,
            Beard = 15, Pallu = 16, DupattaL = 17, Kurta = 18, Lungi = 19, Bun = 21, Plait = 22, Moustache = 23;             // limb (right = left + 1)

        private static Mesh full, simple;
        public static Mesh Full => full != null ? full : full = BuildFull();
        public static Mesh Simple => simple != null ? simple : simple = BuildSimple();

        private sealed class B
        {
            private readonly List<Vector3> v = new(), n = new(), code = new();
            private readonly List<int> t = new();
            private int part, limb;
            private Vector3 at;
            private Matrix4x4 rot = Matrix4x4.identity;

            public B Part(int p, int l, float x, float y, float z, float rotX = 0f)
            {
                part = p; limb = l; at = new Vector3(x, y, z);
                float c = Mathf.Cos(rotX), s = Mathf.Sin(rotX);
                rot = Matrix4x4.identity;
                rot.m11 = c; rot.m12 = -s; rot.m21 = s; rot.m22 = c;
                return this;
            }

            private int V(Vector3 p, Vector3 nor)
            {
                v.Add(rot.MultiplyVector(p) + at);
                n.Add(rot.MultiplyVector(nor).normalized);
                code.Add(new Vector3(part, limb, 0));
                return v.Count - 1;
            }

            // counter-clockwise seen from outside, in the web's right-handed frame
            private void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 nor)
            {
                int i = V(a, nor); V(b, nor); V(c, nor); V(d, nor);
                t.Add(i); t.Add(i + 1); t.Add(i + 2); t.Add(i); t.Add(i + 2); t.Add(i + 3);
            }

            public void Box(float lx, float ly, float lz)
            {
                float x = lx / 2, y = ly / 2, z = lz / 2;
                Quad(new(x, -y, z), new(x, -y, -z), new(x, y, -z), new(x, y, z), Vector3.right);
                Quad(new(-x, -y, -z), new(-x, -y, z), new(-x, y, z), new(-x, y, -z), Vector3.left);
                Quad(new(-x, y, z), new(x, y, z), new(x, y, -z), new(-x, y, -z), Vector3.up);
                Quad(new(-x, -y, -z), new(x, -y, -z), new(x, -y, z), new(-x, -y, z), Vector3.down);
                Quad(new(-x, -y, z), new(x, -y, z), new(x, y, z), new(-x, y, z), Vector3.forward);
                Quad(new(x, -y, -z), new(-x, -y, -z), new(-x, y, -z), new(x, y, -z), Vector3.back);
            }

            /// <summary>Side of a cylinder or cone (no caps), smooth.</summary>
            public void Tube(float rTop, float rBottom, float h, int seg)
            {
                int i0 = v.Count;
                float slope = (rBottom - rTop) / h;
                for (int i = 0; i <= seg; i++)
                {
                    float a = i * Mathf.PI * 2 / seg, s = Mathf.Sin(a), c = Mathf.Cos(a);
                    var nor = new Vector3(s, slope, c);
                    V(new Vector3(rTop * s, h / 2, rTop * c), nor);
                    V(new Vector3(rBottom * s, -h / 2, rBottom * c), nor);
                }
                for (int i = 0; i < seg; i++)
                {
                    int a = i0 + i * 2;
                    t.Add(a); t.Add(a + 1); t.Add(a + 2);
                    t.Add(a + 1); t.Add(a + 3); t.Add(a + 2);
                }
            }

            public void Disc(float r, int seg, bool up)
            {
                var nor = up ? Vector3.up : Vector3.down;
                int c = V(Vector3.zero, nor);
                for (int i = 0; i <= seg; i++)
                {
                    float a = i * Mathf.PI * 2 / seg;
                    V(new Vector3(r * Mathf.Sin(a), 0, r * Mathf.Cos(a)), nor);
                }
                for (int i = 0; i < seg; i++)
                {
                    t.Add(c); t.Add(up ? c + 1 + i : c + 2 + i); t.Add(up ? c + 2 + i : c + 1 + i);
                }
            }

            /// <summary>Icosahedron, split once when detail = 1 (three's IcosahedronGeometry).</summary>
            public void Ico(float r, int detail)
            {
                float g = (1f + Mathf.Sqrt(5f)) / 2f;
                var p = new Vector3[] { new(-1, g, 0), new(1, g, 0), new(-1, -g, 0), new(1, -g, 0), new(0, -1, g), new(0, 1, g), new(0, -1, -g), new(0, 1, -g), new(g, 0, -1), new(g, 0, 1), new(-g, 0, -1), new(-g, 0, 1) };
                int[] f = { 0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1 };
                for (int i = 0; i < f.Length; i += 3)
                {
                    Vector3 a = p[f[i]].normalized, b = p[f[i + 1]].normalized, c = p[f[i + 2]].normalized;
                    if (detail == 0) { Tri(a, b, c, r); continue; }
                    Vector3 ab = ((a + b) / 2).normalized, bc = ((b + c) / 2).normalized, ca = ((c + a) / 2).normalized;
                    Tri(a, ab, ca, r); Tri(ab, b, bc, r); Tri(ca, bc, c, r); Tri(ab, bc, ca, r);
                }
            }

            private void Tri(Vector3 a, Vector3 b, Vector3 c, float r)
            {
                int i = V(a * r, a); V(b * r, b); V(c * r, c);
                t.Add(i); t.Add(i + 1); t.Add(i + 2);
            }

            /// <summary>The top of a sphere down to polar angle thetaMax.</summary>
            public void Cap(float r, int seg, int rings, float thetaMax)
            {
                int i0 = v.Count;
                for (int j = 0; j <= rings; j++)
                    for (int i = 0; i <= seg; i++)
                    {
                        float th = thetaMax * j / rings, a = i * Mathf.PI * 2 / seg;
                        var d = new Vector3(Mathf.Sin(th) * Mathf.Sin(a), Mathf.Cos(th), Mathf.Sin(th) * Mathf.Cos(a));
                        V(d * r, d);
                    }
                int w = seg + 1;
                for (int j = 0; j < rings; j++)
                    for (int i = 0; i < seg; i++)
                    {
                        int a = i0 + j * w + i;
                        if (j > 0) { t.Add(a); t.Add(a + w); t.Add(a + 1); }
                        t.Add(a + 1); t.Add(a + w); t.Add(a + w + 1);
                    }
            }

            /// <summary>Web bakeShade, then the mesh (x negated, winding reversed).</summary>
            public Mesh Build(string name)
            {
                for (int i = 0; i < v.Count; i++)
                {
                    var c = code[i];
                    if ((int)c.x != Shadow)
                    {
                        float q = Mathf.Clamp01((v[i].y - 0.05f) / 1.1f), low = 1 - q * q * (3 - 2 * q), down = Mathf.Max(0, -n[i].y);
                        bool face = (int)c.x == Skin && v[i].y > 1.45f;
                        c.z = Mathf.Min(0.55f, 0.3f * low + (face ? 0.06f : 0.28f) * down);
                        code[i] = c;
                    }
                    v[i] = new Vector3(-v[i].x, v[i].y, v[i].z);
                    n[i] = new Vector3(-n[i].x, n[i].y, n[i].z);
                }
                // on screen the figure looks as on the web (right-handed -> left-handed), and Unity's front is clockwise
                for (int i = 0; i < t.Count; i += 3) (t[i + 1], t[i + 2]) = (t[i + 2], t[i + 1]);
                var m = new Mesh { name = name };
                m.SetVertices(v);
                m.SetNormals(n);
                m.SetUVs(0, code);
                m.SetTriangles(t, 0);
                m.bounds = new Bounds(new Vector3(0, 1, 0), Vector3.one * 6);
                m.UploadMeshData(true);
                return m;
            }
        }

        private static void Carried(B b, int discSegments)
        {
            b.Part(Shadow, None, 0, 0.012f, 0).Disc(0.25f, discSegments, true);
            b.Part(Load, HeadLoad, 0, 1.86f, 0).Box(0.5f, 0.26f, 0.36f);
            b.Part(Load, HeadLoad, 0.02f, 2.09f, 0).Box(0.4f, 0.2f, 0.3f);
            b.Part(Load, Bag, 0, 0.58f, 0.33f).Box(0.38f, 0.44f, 0.13f);
        }

        private static Mesh BuildFull()
        {
            var b = new B();
            Carried(b, 12);
            for (int k = 0; k < 2; k++)
            {
                float sd = k == 0 ? -1 : 1, z = sd * 0.1f, az = sd * 0.235f;
                b.Part(Bottom, LThigh + k, 0, 0.69f, z).Box(0.14f, 0.44f, 0.15f);
                b.Part(Bottom, LShin + k, 0, 0.26f, z).Box(0.12f, 0.44f, 0.13f);
                b.Part(Shoes, LShin + k, 0.05f, 0.035f, z).Box(0.25f, 0.07f, 0.12f);
                b.Part(Top, LArm + k, 0, 1.29f, az).Box(0.1f, 0.3f, 0.1f);
                b.Part(Skin, LFore + k, 0, 0.99f, az).Box(0.08f, 0.3f, 0.08f);
            }
            b.Part(Bottom, None, 0, 0.89f, 0).Box(0.22f, 0.14f, 0.34f);
            b.Part(Top, None, 0, 1.2f, 0).Box(0.24f, 0.5f, 0.38f);
            b.Part(Skin, Head, 0, 1.49f, 0).Tube(0.05f, 0.055f, 0.1f, 8);
            b.Part(Skin, Head, 0.01f, 1.6f, 0).Ico(0.11f, 1);
            b.Part(Hair, Head, -0.022f, 1.622f, 0).Cap(0.117f, 10, 5, Mathf.PI * 0.4f);
            b.Part(Hair, Head, -0.075f, 1.6f, 0).Box(0.08f, 0.13f, 0.2f);
            foreach (float ez in new[] { -0.038f, 0.038f }) b.Part(Hair, Head, 0.108f, 1.615f, ez).Box(0.012f, 0.016f, 0.022f);
            b.Part(Hair, HairLong, -0.085f, 1.47f, 0).Box(0.07f, 0.24f, 0.2f);
            b.Part(Hair, Bun, -0.11f, 1.62f, 0).Ico(0.055f, 0);
            b.Part(Hair, Plait, -0.11f, 1.25f, 0).Box(0.04f, 0.45f, 0.04f);
            b.Part(Hair, Beard, 0.075f, 1.53f, 0).Box(0.06f, 0.08f, 0.16f);
            b.Part(Hair, Moustache, 0.108f, 1.565f, 0).Box(0.02f, 0.015f, 0.07f);
            b.Part(Skirt, SkirtL, 0, 0.46f, 0).Tube(0.2f, 0.31f, 0.86f, 12);
            b.Part(Skirt, SkirtL, 0, 0.03f, 0).Disc(0.31f, 12, false);
            b.Part(Skirt, Pallu, 0.13f, 1.16f, 0, -0.55f).Box(0.03f, 0.6f, 0.16f);
            b.Part(Skirt, Pallu, -0.13f, 1.18f, -0.08f).Box(0.03f, 0.55f, 0.22f);
            b.Part(Top, Kurta, 0, 0.74f, 0).Tube(0.2f, 0.24f, 0.45f, 10);
            b.Part(Dupatta, DupattaL, 0.135f, 1.3f, 0).Box(0.03f, 0.1f, 0.36f);
            b.Part(Dupatta, DupattaL, -0.135f, 1.15f, 0).Box(0.03f, 0.6f, 0.1f);
            b.Part(Bottom, Lungi, 0, 0.55f, 0).Tube(0.19f, 0.22f, 0.75f, 10);
            return b.Build("PersonFull");
        }

        private static Mesh BuildSimple()
        {
            var b = new B();
            b.Part(Load, HeadLoad, 0, 1.95f, 0).Box(0.5f, 0.42f, 0.36f);
            b.Part(Load, Bag, 0, 0.58f, 0.33f).Box(0.38f, 0.44f, 0.13f);
            for (int k = 0; k < 2; k++)
            {
                float sd = k == 0 ? -1 : 1, z = sd * 0.1f;
                b.Part(Bottom, LThigh + k, 0, 0.69f, z).Box(0.14f, 0.44f, 0.15f);
                b.Part(Bottom, LShin + k, 0, 0.24f, z).Box(0.13f, 0.48f, 0.13f);
                b.Part(Top, LArm + k, 0, 1.14f, sd * 0.235f).Box(0.09f, 0.6f, 0.09f);
            }
            b.Part(Top, None, 0, 1.13f, 0).Box(0.24f, 0.62f, 0.38f);
            b.Part(Skin, Head, 0.01f, 1.58f, 0).Box(0.18f, 0.24f, 0.17f);
            b.Part(Hair, Head, -0.03f, 1.67f, 0).Box(0.2f, 0.1f, 0.2f);
            b.Part(Skirt, SkirtL, 0, 0.46f, 0).Tube(0.2f, 0.31f, 0.86f, 6);
            b.Part(Bottom, Lungi, 0, 0.55f, 0).Tube(0.19f, 0.22f, 0.75f, 6);
            return b.Build("PersonSimple");
        }
    }
}
