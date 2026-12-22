// CoachBodies — the procedural coach and wagon bodies (web world/models/coaches.js with the canvas side
// textures of world/textures.js, plus trainModels.js buildCoachExtras / buildWagonProxy / rear-end
// indicators). Owned by the coach-bodies agent; keep these signatures (VehicleModels calls them).
// Frame: see VehicleContract.cs. Bodies only: bogies and wheelsets come from VehicleModels.
//
// Geometry is written in the WEB vehicle frame (x forward, y up from the rail top, z right) with the web's
// own numbers, then converted once: Unity (web.z, web.y, web.x), every triangle reversed.
//
// COST. Each variant is ONE mesh and ONE material (shader BharatRail/CoachSide), built on first use and
// shared by every coach of that variant: the textured side panels, the end walls in the livery colours, the
// roof and its fittings, and the under-body "extras" (sole bars, tanks, headstocks, couplers, gangway
// bellows) are merged, with the paint baked into vertex colours. So a procedural coach is 1 draw call
// (+1 in the shadow pass where shadows are on). Triangles: LHB 888, ICF 1,464, BOXN 480; wagon stand-ins
// BCNA 96, BTPN 312, BVZI 120; rear-end markers 420 (coach) / 396 (wagon) / 348 (brake van).
// Texture: one 2048 x 256 RGBA32 side per textured variant (2.67 MB with mipmaps; alpha = window glow).
// The faces are one-sided (back-face culled), so the shell is invisible from inside, as on the web.

using System;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;

namespace BharatRailSim.Train
{
    public static class CoachBodies
    {
        // ------------------------------------------------------------------ web tables

        /// <summary>Web LIVERIES (config/gameConfig.js): primary body colour, secondary band. Not in
        /// game-config.json yet, so copied here; coach liveries only.</summary>
        private static readonly Dictionary<string, int[]> Liveries = new Dictionary<string, int[]>
        {
            { "lhb", new[] { 0xd8262b, 0xb9bdc1 } },         // standard red-grey LHB scheme
            { "lhbBlue", new[] { 0x3a8ee2, 0xbcc1c6 } },     // sky blue over grey (Shatabdi/Gatimaan chair cars)
            { "vandeBharat", new[] { 0x0a2e7a, 0xeaecef } },  // royal blue bands on off-white (stand-in)
            { "tejas", new[] { 0xf6a326, 0xec7a1b } },       // golden orange (stand-in beyond the LOD distance)
            { "duronto", new[] { 0x9cbd3a, 0xb9bcbe } },     // meadow green-yellow over a grey foot (stand-in)
            { "humsafar", new[] { 0x27b2d3, 0xec9a35 } },    // turquoise body, orange/yellow foot (stand-in)
            { "icfBlue", new[] { 0x24448f, 0xa9d3e0 } },     // classic ICF: dark blue body, pale-blue window band
            { "icfBrick", new[] { 0x8a3726, 0x7d3022 } },    // historic ICF brick red
            { "icfUtkrisht", new[] { 0xe6d4a6, 0xe6d4a6 } }, // cream (the maroon stripe is on the GLB coach only)
        };

        /// <summary>Web LIVERIES[livery].paint, or grey.</summary>
        public static int Paint(string livery) => livery != null && Liveries.TryGetValue(livery, out var c) ? c[0] : 0x6b6f75;

        private struct SideVariant { public string type, livery, label; }

        /// <summary>Web SIDE_VARIANTS: key -> coach type, LIVERIES key, LHB side label.</summary>
        private static readonly Dictionary<string, SideVariant> SideVariants = new Dictionary<string, SideVariant>
        {
            { "lhb-red", new SideVariant { type = "lhb", livery = "lhb", label = "AC 3 TIER" } },
            { "lhb-blue", new SideVariant { type = "lhb", livery = "lhbBlue", label = "AC CHAIR CAR" } },
            { "lhb-humsafar", new SideVariant { type = "lhb", livery = "humsafar", label = "AC 3 TIER" } },
            { "lhb-tejas", new SideVariant { type = "lhb", livery = "tejas", label = "AC CHAIR CAR" } },
            { "lhb-duronto", new SideVariant { type = "lhb", livery = "duronto", label = "AC 3 TIER" } },
            // Vande Bharat chair car stand-in (far away): the LHB body in white with blue bands
            { "vb-white", new SideVariant { type = "lhb", livery = "vandeBharat", label = "AC CHAIR CAR" } },
            { "icf-blue", new SideVariant { type = "icf", livery = "icfBlue" } },
            { "icf-blue-slr", new SideVariant { type = "icf", livery = "icfBlue" } },
            { "icf-brick", new SideVariant { type = "icf", livery = "icfBrick" } },
            { "icf-brick-slr", new SideVariant { type = "icf", livery = "icfBrick" } },
            { "icf-utkrisht", new SideVariant { type = "icf", livery = "icfUtkrisht" } },
            { "icf-utkrisht-slr", new SideVariant { type = "icf", livery = "icfUtkrisht" } },
            // LHB vans (VanModels.cs): the grey generator car and LSLRD, and generator cars painted like their train
            { "lhb-eog", new SideVariant { type = "lhb", livery = "lhb" } },
            { "lhb-slr", new SideVariant { type = "lhb", livery = "lhb" } },
            { "lhb-eog-humsafar", new SideVariant { type = "lhb", livery = "humsafar" } },
            { "lhb-eog-tejas", new SideVariant { type = "lhb", livery = "tejas" } },
            { "lhb-eog-duronto", new SideVariant { type = "lhb", livery = "duronto" } },
        };

        /// <summary>Web trainModels.js COACH_DIM and COACH_BODY_LIFT (LHB body side bottom above the rail top).</summary>
        public const float CoachHalfLength = 11.77f, CoachHalfWidth = 1.62f, CoachBodyLift = 1.05f;

        private const float HW = 1.62f;

        // ------------------------------------------------------------------ public API

        /// <summary>Web vanSpec(key, LIVERIES[...]).</summary>
        internal static VanModels.Spec VanSpecOf(string key)
        {
            int[] l = Liveries[SideVariants[key].livery];
            return VanModels.SpecOf(key, l[0], l[1]);
        }

        /// <summary>The far body's material of a variant (a van's close-up body shares it).</summary>
        internal static Material MaterialOf(string key) => Get(key).material;

        /// <summary>The destination boards of a route (web routeBoards(r)).</summary>
        public struct Boards
        {
            public string[] route;   // [FIRST, LAST] station names, upper case
            public string routeHi;   // "<first hindi> ⇄ <last hindi>"
            public string codes;     // "<LAST code> ⇄ <FIRST code>"
        }

        public static Boards RouteBoards(RouteJson r)
        {
            StationJson a = r.stations[0], b = r.stations[r.stations.Length - 1];
            return new Boards
            {
                route = new[] { (a.name ?? "").ToUpperInvariant(), (b.name ?? "").ToUpperInvariant() },
                routeHi = a.hindi + " ⇄ " + b.hindi,
                codes = b.code + " ⇄ " + a.code,
            };
        }

        /// <summary>The procedural body of a coach/wagon variant as a child of <paramref name="parent"/>:
        /// one MeshRenderer, shared mesh and material. Types with their own GLB (bvzi, bcna, btpn) get the
        /// web's distant stand-in body (buildWagonProxy).</summary>
        public static GameObject CreateProcedural(string type, string livery, string van, Transform parent)
        {
            bool proxy = type == "bvzi" || type == "bcna" || type == "btpn";
            string key = proxy ? "proxy-" + type : RakeLayout.CoachVariantKey(type, livery, van);
            return Make("Body_" + key, Get(key), parent);
        }

        /// <summary>Web buildWagonProxy(type, length): the cheap stand-in for a GLB wagon seen from far away.</summary>
        public static GameObject CreateWagonProxy(string type, Transform parent) => Make("Body_proxy-" + type, Get("proxy-" + type), parent);

        /// <summary>Web buildRearEndIndicators(type): the X, the LV board and the tail lamp bracket of the last
        /// vehicle. type: "lhb", "icf", "boxn" or "van" (brake van: no X). Origin = centre of the rear end
        /// wall at rail level, the vehicle body towards +Z (Unity).</summary>
        public static GameObject CreateRearEnd(string type, Transform parent)
        {
            string t = type == "icf" || type == "boxn" || type == "van" ? type : "lhb";
            return Make("RearEnd_" + t, Get("rear-" + t), parent);
        }

        /// <summary>Web tailLampPosition(type), in the rear end's Unity frame (see CreateRearEnd).</summary>
        public static Vector3 TailLampPosition(string type)
        {
            if (type == "boxn" || type == "van") return new Vector3(-1.1f, 1.98f, 0.13f);
            float vw = type == "icf" ? 0.55f : 0.66f;
            return new Vector3(-(vw + 0.4f), 1.98f, -0.09f);
        }

        /// <summary>Set the current route's destination boards on every coach side (web routeBoards(r)).
        /// Sides already built are repainted; the others read the boards when first built.</summary>
        public static void SetRoute(RouteJson r)
        {
            if (r == null || r.stations == null || r.stations.Length == 0) return;
            Boards b = RouteBoards(r);
            if (hasBoards && b.routeHi == boards.routeHi && b.codes == boards.codes && b.route[0] == boards.route[0] && b.route[1] == boards.route[1]) return;
            boards = b;
            hasBoards = true;
            foreach (var kv in built)
            {
                if (kv.Value.texture == null || VanModels.IsVanKey(kv.Key)) continue; // no destination boards on the vans
                var old = kv.Value.texture;
                kv.Value.texture = SideTexture(kv.Key);
                kv.Value.material.mainTexture = kv.Value.texture;
                UnityEngine.Object.Destroy(old);
            }
        }

        /// <summary>Window glow at dusk (web sideMaterial emissiveIntensity = env.lamps × 1.25 ICF / 1.5 LHB).
        /// One global shader value; the per-type factor is on each material. Also dims the saloon lights of
        /// repainted GLB coaches (CoachLiveries).</summary>
        public static void SetLampLevel(float lamps)
        {
            if (lamps == lampLevel) return;
            lampLevel = lamps;
            Shader.SetGlobalFloat(GlowId, lamps);
            CoachLiveries.SetLampLevel(lamps);
        }

        /// <summary>Triangles of a built variant's mesh (0 if not built).</summary>
        public static int TriangleCount(string variantKey) => built.TryGetValue(variantKey, out var v) ? v.triangles : 0;

        /// <summary>Destroy every cached mesh, material and texture (e.g. when leaving the driving scene).</summary>
        public static void ReleaseAll()
        {
            VanModels.ReleaseAll();
            foreach (var v in built.Values)
            {
                if (v.mesh != null) UnityEngine.Object.Destroy(v.mesh);
                if (v.material != null && v.material != plainMaterial) UnityEngine.Object.Destroy(v.material);
                if (v.texture != null) UnityEngine.Object.Destroy(v.texture);
            }
            built.Clear();
            if (plainMaterial != null) UnityEngine.Object.Destroy(plainMaterial);
            plainMaterial = null;
        }

        // ------------------------------------------------------------------ variants (built once, shared)

        private sealed class Variant
        {
            public Mesh mesh;
            public Material material;
            public Texture2D texture;
            public int triangles;
        }

        private static readonly Dictionary<string, Variant> built = new Dictionary<string, Variant>();
        private const string GlowId = "_BharatCoachGlow";
        private static Boards boards;
        private static bool hasBoards;
        private static float lampLevel = -1f;
        private static Material plainMaterial;
        private static Shader shader;

        private static Shader BodyShader()
        {
            if (shader == null) shader = Resources.Load<Shader>("BharatRailCoachSide");
            if (shader == null) shader = Shader.Find("BharatRail/CoachSide");
            if (shader == null)
            {
                Debug.LogWarning("[CoachBodies] shader BharatRail/CoachSide not found; coaches use Simple Lit (no vertex colours)");
                shader = Shader.Find("Universal Render Pipeline/Simple Lit");
            }
            return shader;
        }

        private static GameObject Make(string name, Variant v, Transform parent)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = v.mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = v.material;
            return go;
        }

        private static Variant Get(string key)
        {
            if (built.TryGetValue(key, out var v) && v.mesh != null) return v;
            v = new Variant();
            MeshData data = BuildData(key);
            v.mesh = data.ToMesh("Coach_" + key);
            v.triangles = data.TriangleCount;
            if (SideVariants.TryGetValue(key, out var sv))
            {
                v.texture = SideTexture(key);
                v.material = new Material(BodyShader()) { name = "CoachSide_" + key, mainTexture = v.texture };
                bool icf = sv.type == "icf";
                v.material.SetColor("_GlowTint", icf ? CoachTextures.IcfGlowTint : CoachTextures.LhbGlowTint);
                v.material.SetFloat("_GlowScale", icf ? 1.25f : 1.5f);
            }
            else
            {
                if (plainMaterial == null) plainMaterial = new Material(BodyShader()) { name = "CoachPlain", mainTexture = Texture2D.whiteTexture };
                v.material = plainMaterial;
            }
            built[key] = v;
            return v;
        }

        /// <summary>The side texture of one variant, painted with the current route's boards (web sideTexture).</summary>
        private static Texture2D SideTexture(string key)
        {
            SideVariant sv = SideVariants[key];
            int[] l = Liveries[sv.livery];
            CoachCanvas c;
            if (VanModels.IsVanKey(key)) c = VanModels.PaintVan(VanSpecOf(key));
            else if (key == "vb-white")
                c = CoachTextures.PaintLhb(l[1], l[1], sv.label, hasBoards ? boards.route : new[] { "NEW DELHI", "GHAZIABAD" },
                    hasBoards ? boards.routeHi : "नई दिल्ली ⇄ गाज़ियाबाद", stripe: l[0]);
            else if (sv.type == "lhb")
                c = hasBoards
                    ? CoachTextures.PaintLhb(l[0], l[1], sv.label, boards.route, boards.routeHi)
                    : CoachTextures.PaintLhb(l[0], l[1], sv.label, new[] { "NEW DELHI", "GHAZIABAD" }, "नई दिल्ली ⇄ गाज़ियाबाद");
            else
                c = CoachTextures.PaintIcf(l[0], l[1], hasBoards ? boards.codes : "GZB ⇄ NDLS");
            return CoachTextures.ToTexture(c, "CoachSide_" + key);
        }

        // ------------------------------------------------------------------ geometry

        /// <summary>The merged geometry of a variant, already in the Unity vehicle frame. Keys: the coach
        /// variant keys, "boxn", "proxy-bvzi|bcna|btpn", "rear-lhb|icf|boxn|van".</summary>
        public static MeshData BuildData(string key)
        {
            var b = new MeshData();
            if (key == "boxn") Boxn(b);
            else if (key.StartsWith("proxy-")) WagonProxy(b, key.Substring(6));
            else if (key.StartsWith("rear-")) RearEnd(b, key.Substring(5));
            else if (VanModels.IsVanKey(key)) VanModels.FarBody(b, VanSpecOf(key), key);
            else
            {
                if (!SideVariants.TryGetValue(key, out var sv)) sv = SideVariants["lhb-red"];
                int[] l = Liveries[sv.livery];
                CoachTypeJson ct = ConfigLoader.CoachTypeFor(sv.type);
                if (sv.type == "icf")
                {
                    float gap = ct != null && ct.id == "icf" ? ct.gap : 0.7f;
                    IcfShell(b, l[0], l[1]);
                    CoachExtras(b, gap, CoachTextures.IcfLength, true);
                }
                else
                {
                    float gap = ct != null && ct.id == "lhb" ? ct.gap : 0.5f;
                    LhbShell(b, l[0], l[1]);
                    CoachExtras(b, gap, CoachTextures.LhbLength, false);
                }
            }
            return b;
        }

        /// <summary>Web roofArc(top, rise): the roof cross-section as (z, y) points.</summary>
        private static float[] RoofArc(float top, float rise)
        {
            float R = (HW * HW + rise * rise) / (2 * rise);
            float yc = top + rise - R;
            float a = MathF.Asin(HW / R);
            var pts = new float[2 * 15];
            for (int i = 0; i <= 12; i++)
            {
                float t = -a + 2 * a * i / 12;
                pts[i * 2] = R * MathF.Sin(t);
                pts[i * 2 + 1] = yc + R * MathF.Cos(t);
            }
            pts[26] = HW; pts[27] = top - 0.01f;
            pts[28] = -HW; pts[29] = top - 0.01f;
            return pts;
        }

        /// <summary>Web buildShell: textured side panels + painted end walls + roof (roof details by the caller).</summary>
        /// endColor >= 0 (vans): plain end walls, and the sides take their row of the two-row texture.
        internal static void Shell(MeshData b, float length, float bottom, float top, float bandTop, float rise, int roofColor, int paint, int paint2, int endColor = -1)
        {
            float HL = length / 2;
            // the two side panels (PlaneGeometry): u runs left to right as seen from outside
            float r0 = 0, r1 = 1, l0 = 0, l1 = 1;
            if (endColor >= 0) { VanModels.RowV(true, out r0, out r1); VanModels.RowV(false, out l0, out l1); }
            b.Side(-HL, HL, bottom, top, HW, r0, r1);
            b.Side(HL, -HL, bottom, top, -HW, l0, l1);
            for (int end = 1; end >= -1; end -= 2)
            {
                float ex = end * HL;
                float x0 = end > 0 ? ex - 0.04f : ex, x1 = end > 0 ? ex : ex + 0.04f;
                if (endColor >= 0) { b.Box(x0, x1, bottom, top, -HW + 0.005f, HW - 0.005f, endColor); continue; }
                b.Box(x0, x1, bandTop, top, -HW + 0.005f, HW - 0.005f, paint);    // end walls, upper part (body colour)
                b.Box(x0, x1, bottom, bandTop, -HW + 0.005f, HW - 0.005f, paint2); // end walls, lower part (second colour)
            }
            b.SweepX(RoofArc(top, rise), -HL, HL, roofColor);
            b.Box(-HL, HL, top - 0.015f, top + 0.02f, HW - 0.02f, HW + 0.025f, 0x8f959a);
            b.Box(-HL, HL, top - 0.015f, top + 0.02f, -HW - 0.025f, -HW + 0.02f, 0x8f959a);
            for (int end = 1; end >= -1; end -= 2)
            {
                float ex = end * HL;
                foreach (float z in new[] { -1.2f, 1.2f })
                    b.Box(end > 0 ? ex : ex - 0.04f, end > 0 ? ex + 0.04f : ex, 1.3f, 2.9f, z - 0.02f, z + 0.02f, 0xd0d0d0);
                b.Cylinder(0.07f, 0.07f, 0.05f, 'x', 12, end * (HL + 0.03f), 1.45f, 1.25f, 0x9e1b1b);
            }
        }

        private static void LhbShell(MeshData b, int paint, int paint2)
        {
            const float L = CoachTextures.LhbLength, top = CoachTextures.LhbTop, rise = 0.39f;
            Shell(b, L, CoachTextures.LhbBottom, top, 1.79f, rise, 0xbcc1c5, paint, paint2);
            LhbRoof(b, L / 2, top + rise);
        }

        /// <summary>Web lhbRoof: two AC packages and the hatches between them (coaches and vans alike).</summary>
        internal static void LhbRoof(MeshData b, float HL, float crown)
        {
            foreach (float x in new[] { -HL + 3.0f, HL - 3.0f })
            {
                b.Box(x - 1.3f, x + 1.3f, crown - 0.08f, crown + 0.26f, -0.95f, 0.95f, 0xd0d3d6); // AC package (RMPU)
                for (int q = -3; q <= 3; q++) b.Box(x + q * 0.32f - 0.1f, x + q * 0.32f + 0.1f, crown + 0.26f, crown + 0.28f, -0.7f, 0.7f, 0x8b9095);
            }
            foreach (float x in new[] { -4f, -1.3f, 1.3f, 4f }) b.Box(x - 0.25f, x + 0.25f, crown - 0.04f, crown + 0.06f, -0.25f, 0.25f, 0xa7acb1);
        }

        private static void IcfShell(MeshData b, int paint, int paint2)
        {
            const float L = CoachTextures.IcfLength, top = CoachTextures.IcfTop, rise = 0.4f;
            Shell(b, L, CoachTextures.IcfBottom, top, 2.05f, rise, 0xc4c0b6, paint, paint2); // weathered silver roof
            double HL = L / 2.0;
            float crown = top + rise;
            for (double x = -HL + 1.6; x < HL - 1.2; x += 2.15) b.Cylinder(0.2f, 0.16f, 0.14f, 'y', 10, (float)x, crown + 0.04f, 0, 0x8f8c84); // ventilators
        }

        /// <summary>Web buildCoachExtras(gap, length, type): everything under and between the coach bodies.
        /// closedEnd (+1/-1, a van's outer end): no gangway there.</summary>
        internal static void CoachExtras(MeshData b, float gap, float length, bool icf, int closedEnd = 0)
        {
            float HL = length / 2;
            const float L = CoachBodyLift;
            float reach = gap / 2 + 0.02f; // bellows/couplers reach just past the midpoint -> neighbours touch
            // underside plate + sole bars along both sides
            b.Box(-HL + 0.2f, HL - 0.2f, L - 0.06f, L + 0.02f, -1.15f, 1.15f, 0x2a2c2e);
            b.Box(-HL + 0.1f, HL - 0.1f, L - 0.16f, L + 0.02f, -1.18f, -1.05f, 0x33363a);
            b.Box(-HL + 0.1f, HL - 0.1f, L - 0.16f, L + 0.02f, 1.05f, 1.18f, 0x33363a);
            // underslung equipment between the bogies
            b.Cylinder(0.36f, 0.36f, 3.6f, 'x', 12, -3.2f, L - 0.42f, 0.55f, 0x3a3d40); // water tank
            b.Cylinder(0.36f, 0.36f, 3.6f, 'x', 12, 2.4f, L - 0.42f, -0.5f, 0x3a3d40);
            b.Box(0.2f, 1.6f, L - 0.62f, L - 0.08f, 0.1f, 1.15f, 0x303336);    // battery box
            b.Box(-1.2f, -0.1f, L - 0.5f, L - 0.08f, -1.2f, -0.3f, 0x2d3033);  // brake equipment
            b.Box(4.2f, 5.4f, L - 0.45f, L - 0.08f, -1.1f, 1.1f, 0x34373a);    // AC control box
            b.Box(-5.6f, -4.6f, L - 0.4f, L - 0.08f, -0.9f, 0.9f, 0x2f3134);
            for (int end = 1; end >= -1; end -= 2)
            {
                float x0 = end * HL;
                void Span(float a, float c, float y0, float y1, float z0, float z1, int col)
                {
                    if (end > 0) b.Box(x0 + a, x0 + c, y0, y1, z0, z1, col); else b.Box(x0 - c, x0 - a, y0, y1, z0, z1, col);
                }
                Span(-0.2f, 0, L - 0.15f, L + 0.32f, -1.45f, 1.45f, 0x232527); // headstock
                if (icf)
                {
                    // ICF: side buffers + screw coupling + brake hoses
                    foreach (float z in new[] { -0.95f, 0.95f })
                    {
                        b.Cylinder(0.09f, 0.09f, reach, 'x', 10, x0 + end * (reach / 2), 1.105f, z, 0x2a2a2a);
                        b.Cylinder(0.2f, 0.2f, 0.05f, 'x', 14, x0 + end * (reach - 0.025f), 1.105f, z, 0x333333);
                    }
                    Span(0, reach, 1.04f, 1.12f, -0.05f, 0.05f, 0x1f2022);
                    b.Cylinder(0.03f, 0.03f, 0.5f, 'y', 6, x0 + end * 0.12f, 0.95f, 0.35f, 0xb02020);
                    b.Cylinder(0.03f, 0.03f, 0.5f, 'y', 6, x0 + end * 0.12f, 0.95f, -0.35f, 0x2d7a2d);
                }
                else
                {
                    Span(-0.1f, reach, L + 0.03f, L + 0.23f, -0.16f, 0.16f, 0x1f2022);        // CBC coupler
                    Span(reach - 0.06f, reach, L - 0.02f, L + 0.28f, -0.24f, 0.24f, 0x1f2022); // coupler head
                }
                if (end == closedEnd) continue;
                // gangway: rubber bellows with fold ridges, meeting the neighbouring coach
                float vw = icf ? 0.55f : 0.66f; // vestibule half-width
                Span(-0.05f, reach, L + 0.3f, L + 2.45f, -vw, vw, 0x151515);
                foreach (float q in new[] { 0.25f, 0.5f, 0.75f }) Span(reach * q - 0.02f, reach * q + 0.02f, L + 0.27f, L + 2.48f, -vw - 0.03f, vw + 0.03f, 0x0e0e0e);
                Span(-0.04f, 0.02f, L + 0.25f, L + 2.52f, -vw - 0.12f, vw + 0.12f, 0x2a2a2a); // gangway frame on the end wall
            }
        }

        /// <summary>Web boxnGeometry: BOXN open wagon (body + heaped coal load).</summary>
        private static void Boxn(MeshData b)
        {
            CoachTypeJson ct = ConfigLoader.CoachTypeFor("boxn");
            double Ld = (ct != null && ct.id == "boxn" ? ct.length : 10.713f) - 0.6; // body length (couplers excluded)
            float L = (float)Ld, HL = L / 2;
            const float W = 1.6f, y0 = 1.12f, y1 = 3.2f;
            const int RUST = 0x6a3a25, RUST_D = 0x552c1c;
            b.Box(-HL, HL, y0 - 0.25f, y0, -W + 0.1f, W - 0.1f, 0x2a2420);                 // underframe
            b.Box(-HL - 0.25f, HL + 0.25f, y0 - 0.35f, y0 - 0.1f, -0.45f, 0.45f, 0x262220); // centre sill + headstocks
            foreach (float z in new[] { -W, W })
            {
                bool p = z > 0;
                b.Box(-HL, HL, y0, y1, p ? W - 0.05f : -W, p ? W : -W + 0.05f, RUST);
                b.Box(-HL, HL, y1 - 0.12f, y1, p ? W - 0.02f : -W - 0.06f, p ? W + 0.06f : -W + 0.02f, RUST_D); // top chord
                // vertical stanchions on the outside
                for (double x = -Ld / 2 + 0.35; x <= Ld / 2 - 0.3; x += (Ld - 0.7) / 8)
                    b.Box((float)x - 0.06f, (float)x + 0.06f, y0 - 0.05f, y1 - 0.12f, p ? W : -W - 0.07f, p ? W + 0.07f : -W, RUST_D);
                b.Box(-HL, HL, y0 + 0.05f, y0 + 0.17f, p ? W : -W - 0.08f, p ? W + 0.08f : -W, RUST_D); // bottom rail
            }
            foreach (float x in new[] { -HL, HL })
            {
                bool p = x > 0;
                b.Box(p ? HL - 0.05f : -HL, p ? HL : -HL + 0.05f, y0, y1, -W, W, RUST);
                foreach (float z in new[] { -0.8f, 0f, 0.8f }) b.Box(p ? HL : -HL - 0.06f, p ? HL + 0.06f : -HL, y0, y1 - 0.12f, z - 0.06f, z + 0.06f, RUST_D);
            }
            // CBC coupler heads at both ends
            b.Box(-HL - 0.32f, -HL - 0.05f, 0.95f, 1.18f, -0.18f, 0.18f, 0x1d1d1d);
            b.Box(HL + 0.05f, HL + 0.32f, 0.95f, 1.18f, -0.18f, 0.18f, 0x1d1d1d);
            // white wagon number panel
            b.Box(-1.1f, 0.4f, 2.1f, 2.55f, -W - 0.085f, -W - 0.07f, 0xd9d2c2);
            b.Box(-1.1f, 0.4f, 2.1f, 2.55f, W + 0.07f, W + 0.085f, 0xd9d2c2);
            // heaped coal: a flat bed plus a low ridge
            b.Box(-HL + 0.08f, HL - 0.08f, y1 - 0.35f, y1 - 0.15f, -W + 0.08f, W - 0.08f, 0x191818);
            b.Prism(new[] { -HL + 0.4f, y1 - 0.16f, HL - 0.4f, y1 - 0.16f, HL - 1.2f, y1 + 0.18f, -HL + 1.2f, y1 + 0.18f }, -W + 0.3f, W - 0.3f, 0x141313);
        }

        /// <summary>Web buildWagonProxy(type, length): a few boxes / one tank in the GLB wagon's main colours.</summary>
        private static void WagonProxy(MeshData b, string type)
        {
            CoachTypeJson ct = ConfigLoader.CoachTypeFor(type);
            float length = ct != null && ct.id == type ? ct.length : type == "btpn" ? 12.42f : type == "bvzi" ? 10.34f : 16.89f;
            float HL = length / 2 - 0.3f; // body ends (couplers excluded)
            const float W = 1.55f, y0 = 1.12f;
            const int UNDER = 0x1f1d1c;
            b.Box(-HL, HL, y0 - 0.25f, y0, -W + 0.15f, W - 0.15f, UNDER); // underframe
            b.Box(-HL - 0.3f, -HL, 0.95f, 1.18f, -0.18f, 0.18f, 0x1d1d1d); // couplers
            b.Box(HL, HL + 0.3f, 0.95f, 1.18f, -0.18f, 0.18f, 0x1d1d1d);
            if (type == "btpn")
            {
                // petrol tank wagon: a long tank on a low frame, a dome on top
                const int TANK = 0x304b19;
                b.Cylinder(1.3f, 1.3f, 2 * HL - 1.0f, 'x', 18, 0, y0 + 1.42f, 0, TANK);
                b.Cylinder(1.22f, 1.22f, 0.2f, 'x', 18, -(HL - 0.4f), y0 + 1.42f, 0, 0x26391a); // dished ends
                b.Cylinder(1.22f, 1.22f, 0.2f, 'x', 18, HL - 0.4f, y0 + 1.42f, 0, 0x26391a);
                b.Cylinder(0.45f, 0.45f, 0.45f, 'y', 12, 0, y0 + 2.8f, 0, TANK); // dome
                b.Box(-HL, HL, y0, y0 + 0.12f, -W, W, UNDER); // frame
            }
            else if (type == "bvzi")
            {
                // brake van: silver body, grey roof, end platforms and dark windows
                b.Box(-HL + 1.1f, HL - 1.1f, y0, 3.45f, -1.45f, 1.45f, 0xe0e2e4);
                b.Box(-HL + 1.0f, HL - 1.0f, 3.45f, 3.6f, -1.5f, 1.5f, 0xd4d7da); // roof
                b.Box(-HL, HL, y0, y0 + 0.12f, -W, W, 0x3a3b3d);                  // platforms
                b.Box(-1.6f, 1.6f, 2.3f, 2.9f, -1.47f, -1.45f, 0x2a3238);          // side windows
                b.Box(-1.6f, 1.6f, 2.3f, 2.9f, 1.45f, 1.47f, 0x2a3238);
                b.Box(-HL + 1.08f, -HL + 1.12f, 2.3f, 2.9f, -0.9f, 0.9f, 0x2a3238); // end windows
                b.Box(HL - 1.12f, HL - 1.08f, 2.3f, 2.9f, -0.9f, 0.9f, 0x2a3238);
            }
            else
            {
                // BCNA covered wagon: tall brown box, low-arched roof, darker sliding doors
                b.Box(-HL, HL, y0, 3.55f, -W, W, 0x5e3a1c);
                b.Box(-HL + 0.05f, HL - 0.05f, 3.55f, 3.72f, -W + 0.08f, W - 0.08f, 0x4a2e17); // roof
                b.Box(-HL + 0.1f, HL - 0.1f, 3.72f, 3.82f, -W + 0.6f, W - 0.6f, 0x4a2e17);
                b.Box(-1.3f, 1.3f, y0 + 0.1f, 3.35f, -W - 0.04f, -W, 0x3e2613); // doors
                b.Box(-1.3f, 1.3f, y0 + 0.1f, 3.35f, W, W + 0.04f, 0x3e2613);
            }
        }

        /// <summary>Web buildRearEndIndicators(type) / buildWagonRearEnd. The web's 'reflect' parts (they glow a
        /// little at night) are merged with the rest here.</summary>
        private static void RearEnd(MeshData b, string type)
        {
            if (type == "boxn" || type == "van") { WagonRearEnd(b, type == "boxn"); return; }
            bool icf = type == "icf";
            float reach = (icf ? 0.7f : 0.5f) / 2 + 0.02f; // how far the gangway bellows stick out
            float vw = icf ? 0.55f : 0.66f;
            float y0 = CoachBodyLift + 0.3f, y1 = CoachBodyLift + 2.45f;
            float xf = -reach - 0.012f; // face of the gangway door
            // 1. closed gangway door over the bellows
            b.Box(-reach - 0.01f, -reach + 0.02f, y0, y1, -vw, vw, 0x2c2f33);
            b.Box(-reach - 0.012f, -reach - 0.008f, y0 + 0.15f, y1 - 0.15f, -vw + 0.12f, vw - 0.12f, 0x34383d);
            // 2. the "X": two diagonal yellow bars with a white border, corner to corner
            float dy = y1 - y0 - 0.25f, dz = 2 * vw - 0.2f;
            float len = MathF.Sqrt(dy * dy + dz * dz), ang = MathF.Atan2(dy, dz), yc = (y0 + y1) / 2;
            for (int sgn = 1; sgn >= -1; sgn -= 2)
            {
                b.BoxRotX(0.008f, 0.24f, len + 0.06f, xf - 0.004f, yc, 0, sgn * ang, 0xf4f2ea);
                b.BoxRotX(0.008f, 0.16f, len, xf - 0.012f, yc, 0, sgn * ang, 0xf7c600);
            }
            // 3. "LV" board on the end wall, right of the gangway (black letters on yellow)
            float lz = vw + 0.42f, ly = CoachBodyLift + 0.75f;
            LvBoard(b, -0.025f, -0.035f, -0.05f, -0.044f, -0.047f, ly, lz);
            // 4. tail lamp bracket + housing on the left of the gangway
            float tz = -(vw + 0.4f);
            b.Box(-0.05f, 0.02f, 1.9f, 1.96f, tz - 0.05f, tz + 0.05f, 0x1f2022);
            b.Cylinder(0.075f, 0.075f, 0.08f, 'x', 16, -0.04f, 1.98f, tz, 0x1a1a1a);
        }

        private static void LvBoard(MeshData b, float xRim, float xDisc, float lx0, float lx1, float xV, float ly, float lz)
        {
            b.Cylinder(0.27f, 0.27f, 0.02f, 'x', 28, xRim, ly, lz, 0x111111);
            b.Cylinder(0.25f, 0.25f, 0.02f, 'x', 28, xDisc, ly, lz, 0xf5c316);
            // L
            b.Box(lx0, lx1, ly - 0.11f, ly + 0.11f, lz - 0.15f, lz - 0.115f, 0x111111);
            b.Box(lx0, lx1, ly - 0.11f, ly - 0.075f, lz - 0.15f, lz - 0.04f, 0x111111);
            // V (two slanted strokes)
            for (int sgn = -1; sgn <= 1; sgn += 2) b.BoxRotX(0.006f, 0.24f, 0.035f, xV, ly, lz + 0.075f + sgn * 0.03f, sgn * 0.27f, 0x111111);
        }

        private static void WagonRearEnd(MeshData b, bool withX)
        {
            const float xf = 0.215f, y0 = 1.35f, y1 = 3.05f, hz = 1.3f; // just proud of the end stanchions
            float len = MathF.Sqrt((y1 - y0) * (y1 - y0) + 4 * hz * hz), ang = MathF.Atan2(y1 - y0, 2 * hz);
            if (withX)
                for (int sgn = 1; sgn >= -1; sgn -= 2)
                {
                    b.BoxRotX(0.008f, 0.24f, len + 0.06f, xf, (y0 + y1) / 2, 0, sgn * ang, 0xf4f2ea);
                    b.BoxRotX(0.008f, 0.16f, len, xf - 0.008f, (y0 + y1) / 2, 0, sgn * ang, 0xf7c600);
                }
            const float lz = 0.95f, ly = 1.05f;
            LvBoard(b, xf - 0.01f, xf - 0.02f, xf - 0.036f, xf - 0.03f, xf - 0.033f, ly, lz);
            b.Box(xf - 0.07f, xf, 1.9f, 1.96f, -1.15f, -1.05f, 0x1f2022);
            b.Cylinder(0.075f, 0.075f, 0.08f, 'x', 16, xf - 0.04f, 1.98f, -1.1f, 0x1a1a1a);
        }

        // ------------------------------------------------------------------ mesh builder

        /// <summary>The web ModelBuilder, merged into one vertex-coloured mesh. Shapes are given in the WEB
        /// vehicle frame; vertices are stored in the Unity frame (web.z, web.y, web.x) and each triangle is
        /// reversed. Colour alpha: 255 = side panel (textured), 0 = plain paint.</summary>
        public sealed class MeshData
        {
            public readonly List<Vector3> positions = new List<Vector3>();
            public readonly List<Vector3> normals = new List<Vector3>();
            public readonly List<Color32> colors = new List<Color32>();
            public readonly List<Vector2> uvs = new List<Vector2>();
            public readonly List<int> triangles = new List<int>();

            public int TriangleCount => triangles.Count / 3;

            private static Color32 Paint(int rgb, byte a = 0) => new Color32((byte)((rgb >> 16) & 255), (byte)((rgb >> 8) & 255), (byte)(rgb & 255), a);

            private int Vert(Vector3 web, Vector3 n, Color32 c, Vector2 uv)
            {
                positions.Add(new Vector3(web.z, web.y, web.x));
                normals.Add(new Vector3(n.z, n.y, n.x));
                colors.Add(c);
                uvs.Add(uv);
                return positions.Count - 1;
            }

            /// <summary>A triangle wound counter-clockwise seen from outside in the WEB frame.</summary>
            private void Tri(int a, int b, int c)
            {
                triangles.Add(a); triangles.Add(c); triangles.Add(b); // reversed for Unity
            }

            /// <summary>Quad a, b, c, d counter-clockwise seen from outside (web frame), flat normal.</summary>
            private void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Color32 col)
            {
                Vector3 n = Vector3.Cross(b - a, c - a).normalized;
                int i = Vert(a, n, col, Vector2.zero);
                Vert(b, n, col, Vector2.zero); Vert(c, n, col, Vector2.zero); Vert(d, n, col, Vector2.zero);
                Tri(i, i + 1, i + 2); Tri(i, i + 2, i + 3);
            }

            /// <summary>One textured side panel at z, from x = xLeft (u = 0) to xRight (u = 1).</summary>
            public void Side(float xLeft, float xRight, float bottom, float top, float z, float v0 = 0, float v1 = 1)
            {
                var col = new Color32(255, 255, 255, 255);
                Vector3 n = new Vector3(0, 0, z > 0 ? 1 : -1);
                int i = Vert(new Vector3(xLeft, bottom, z), n, col, new Vector2(0, v0));
                Vert(new Vector3(xRight, bottom, z), n, col, new Vector2(1, v0));
                Vert(new Vector3(xRight, top, z), n, col, new Vector2(1, v1));
                Vert(new Vector3(xLeft, top, z), n, col, new Vector2(0, v1));
                Tri(i, i + 1, i + 2); Tri(i, i + 2, i + 3);
            }

            /// <summary>A textured quad seen from outside: top left, top right, bottom left, bottom right (web frame).</summary>
            public void TexQuad(Vector3 tl, Vector3 tr, Vector3 bl, Vector3 br, Vector2 uTl, Vector2 uTr, Vector2 uBl, Vector2 uBr)
            {
                var col = new Color32(255, 255, 255, 255);
                Vector3 n = Vector3.Cross(bl - tl, tr - tl).normalized;
                int i = Vert(tl, n, col, uTl);
                Vert(tr, n, col, uTr); Vert(bl, n, col, uBl); Vert(br, n, col, uBr);
                Tri(i, i + 2, i + 1); Tri(i + 2, i + 3, i + 1);
            }

            private void BoxCorners(Vector3[] p, Color32 col)
            {
                // p index: bit 0 = +x, bit 1 = +y, bit 2 = +z
                Quad(p[1], p[3], p[7], p[5], col); // +x
                Quad(p[0], p[4], p[6], p[2], col); // -x
                Quad(p[2], p[6], p[7], p[3], col); // +y
                Quad(p[0], p[1], p[5], p[4], col); // -y
                Quad(p[4], p[5], p[7], p[6], col); // +z
                Quad(p[0], p[2], p[3], p[1], col); // -z
            }

            /// <summary>Box by extents (ModelBuilder.box).</summary>
            public void Box(float x0, float x1, float y0, float y1, float z0, float z1, int rgb)
            {
                var p = new Vector3[8];
                for (int i = 0; i < 8; i++) p[i] = new Vector3((i & 1) != 0 ? x1 : x0, (i & 2) != 0 ? y1 : y0, (i & 4) != 0 ? z1 : z0);
                BoxCorners(p, Paint(rgb));
            }

            /// <summary>BoxGeometry(w, h, d) rotated about X by rx, then moved to (px, py, pz).</summary>
            public void BoxRotX(float w, float h, float d, float px, float py, float pz, float rx, int rgb)
            {
                float c = MathF.Cos(rx), s = MathF.Sin(rx);
                var p = new Vector3[8];
                for (int i = 0; i < 8; i++)
                {
                    float x = ((i & 1) != 0 ? w : -w) / 2, y = ((i & 2) != 0 ? h : -h) / 2, z = ((i & 4) != 0 ? d : -d) / 2;
                    p[i] = new Vector3(px + x, py + y * c - z * s, pz + y * s + z * c);
                }
                BoxCorners(p, Paint(rgb));
            }

            /// <summary>CylinderGeometry along 'x', 'y' or 'z' (ModelBuilder.cylinder): smooth side, flat caps.</summary>
            public void Cylinder(float radiusTop, float radiusBottom, float length, char axis, int segments, float px, float py, float pz, int rgb)
            {
                Color32 col = Paint(rgb);
                Vector3 Map(float lx, float ly, float lz) =>
                    axis == 'x' ? new Vector3(-ly, lx, lz) : axis == 'z' ? new Vector3(lx, -lz, ly) : new Vector3(lx, ly, lz);
                Vector3 pos = new Vector3(px, py, pz);
                float h = length / 2, slope = (radiusBottom - radiusTop) / length;
                int start = positions.Count;
                for (int i = 0; i <= segments; i++)
                {
                    float t = i * MathF.PI * 2 / segments, sn = MathF.Sin(t), cs = MathF.Cos(t);
                    Vector3 n = Map(sn, slope, cs).normalized;
                    Vert(pos + Map(radiusBottom * sn, -h, radiusBottom * cs), n, col, Vector2.zero);
                    Vert(pos + Map(radiusTop * sn, h, radiusTop * cs), n, col, Vector2.zero);
                }
                for (int i = 0; i < segments; i++)
                {
                    int b0 = start + i * 2, t0 = b0 + 1, b1 = b0 + 2, t1 = b0 + 3;
                    Tri(b0, b1, t1); Tri(b0, t1, t0);
                }
                for (int cap = 0; cap < 2; cap++)
                {
                    bool top = cap == 0;
                    float r = top ? radiusTop : radiusBottom, y = top ? h : -h;
                    if (r <= 0f) continue;
                    Vector3 n = Map(0, top ? 1 : -1, 0);
                    int c = Vert(pos + Map(0, y, 0), n, col, Vector2.zero);
                    for (int i = 0; i <= segments; i++)
                    {
                        float t = i * MathF.PI * 2 / segments;
                        Vert(pos + Map(r * MathF.Sin(t), y, r * MathF.Cos(t)), n, col, Vector2.zero);
                    }
                    for (int i = 0; i < segments; i++)
                    {
                        if (top) Tri(c, c + 1 + i, c + 2 + i); else Tri(c, c + 2 + i, c + 1 + i);
                    }
                }
            }

            /// <summary>A convex outline (u, v pairs) extruded from w0 to w1; `at` maps (u, v, w) to the web
            /// frame and must keep handedness (u x v = +w).</summary>
            private void Extrude(float[] uv, float w0, float w1, Func<float, float, float, Vector3> at, Color32 col)
            {
                int n = uv.Length / 2;
                float area = 0;
                for (int i = 0; i < n; i++)
                {
                    int j = (i + 1) % n;
                    area += uv[i * 2] * uv[j * 2 + 1] - uv[j * 2] * uv[i * 2 + 1];
                }
                var pts = new float[uv.Length];
                for (int i = 0; i < n; i++)
                {
                    int s = area >= 0 ? i : n - 1 - i; // counter-clockwise in (u, v)
                    pts[i * 2] = uv[s * 2]; pts[i * 2 + 1] = uv[s * 2 + 1];
                }
                for (int cap = 0; cap < 2; cap++)
                {
                    float w = cap == 0 ? w1 : w0;
                    Vector3 nrm = (at(0, 0, 1) - at(0, 0, 0)) * (cap == 0 ? 1 : -1);
                    int c = positions.Count;
                    for (int i = 0; i < n; i++) Vert(at(pts[i * 2], pts[i * 2 + 1], w), nrm, col, Vector2.zero);
                    for (int i = 1; i + 1 < n; i++)
                    {
                        if (cap == 0) Tri(c, c + i, c + i + 1); else Tri(c, c + i + 1, c + i);
                    }
                }
                for (int i = 0; i < n; i++)
                {
                    int j = (i + 1) % n;
                    Quad(at(pts[i * 2], pts[i * 2 + 1], w0), at(pts[j * 2], pts[j * 2 + 1], w0), at(pts[j * 2], pts[j * 2 + 1], w1), at(pts[i * 2], pts[i * 2 + 1], w1), col);
                }
            }

            /// <summary>ModelBuilder.prism: an outline in the X/Y plane (x, y pairs) extruded along Z.</summary>
            public void Prism(float[] xy, float z0, float z1, int rgb) => Extrude(xy, z0, z1, (u, v, w) => new Vector3(u, v, w), Paint(rgb));

            /// <summary>ModelBuilder.sweepX: a cross-section in the Y/Z plane (z, y pairs) extruded along X.</summary>
            public void SweepX(float[] zy, float x0, float x1, int rgb) => Extrude(zy, -x1, -x0, (u, v, w) => new Vector3(-w, v, u), Paint(rgb));

            public Mesh ToMesh(string name)
            {
                var mesh = new Mesh { name = name };
                mesh.SetVertices(positions);
                mesh.SetNormals(normals);
                mesh.SetColors(colors);
                mesh.SetUVs(0, uvs);
                mesh.SetTriangles(triangles, 0);
                mesh.RecalculateBounds();
                mesh.UploadMeshData(true);
                return mesh;
            }
        }
    }
}
