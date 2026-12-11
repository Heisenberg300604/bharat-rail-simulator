// TerrainGenerator — the ground: a port of web/src/game/components/Environment/Terrain.jsx.
//
// A corridor of terrain swept along the line (route coordinates s × lat, heights from World/TerrainField.cs
// = web world/terrain.js), a big far plane beyond it, and a water strip for every river under a bridge.
// The grid, heights, normals, colours, portal holes, chunking (40 rows ≈ 480 m), far plane and river strips
// are the web's, checked by Tests/EditMode/TerrainWorldTests.cs.
//
// Rendering differences from the web (stated, not hidden):
//  - The web multiplies per-vertex colours by a 24 m speckle texture. URP Simple Lit has no vertex colours,
//    so the vertex colours go into ONE small texture (one texel per grid vertex, bilinear = the same
//    interpolation as vertex colours) already multiplied by the speckle texture's average colour. The ground
//    has the web's colours but not its fine grain. All chunks share one material.
//  - Water uses the small BharatRail/Water shader (Shaders/Resources); without it, plain opaque Simple Lit.
//
// Cost on net-ndls-agc: 43 chunks of 3,198 vertices / 6,160 triangles for the whole route (262,878
// triangles); a typical view has 3–5 chunks active = 3–5 draw calls, 18–31k triangles, + 1 far plane
// (2 triangles) + 1 river strip when near the bridge. One 78 × 1708 RGB texture (0.4 MB).

using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public class TerrainGenerator : MonoBehaviour
    {
        [Header("Materials")]
        [Tooltip("A URP Simple Lit material; it is cloned (shader and settings) for the ground and the far plane.")]
        public Material terrainMaterial;
        [Tooltip("Unused: the far plane clones terrainMaterial. Kept so the saved scene still binds.")]
        public Material farPlaneMaterial;

        [Header("Culling")]
        [Tooltip("Chunks further than this along the line from the camera are switched off (metres).")]
        public float viewDistance = 2200f;

        /// <summary>The height function of the built route (null before Generate).</summary>
        public TerrainField Field { get; private set; }
        /// <summary>The mesh grid of the built route (null before Generate).</summary>
        public TerrainGrid Grid { get; private set; }

        private struct Chunk
        {
            public GameObject go;
            public float fromS, toS;
            public bool active;
        }

        private readonly List<Chunk> chunks = new List<Chunk>();
        private readonly List<Object> owned = new List<Object>();
        private readonly List<GameObject> extras = new List<GameObject>();
        private Material groundMat, farMat, waterMat;
        private Color farBase = Color.white;
        private float lastCullS = float.NaN, lastCullDist = float.NaN;
        private float appliedRain = -1f;

        private static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        private static readonly int BaseMapId = Shader.PropertyToID("_BaseMap");

        // ------------------------------------------------------------------ public API

        /// <summary>Build the terrain of a web route. Call once per route (it clears the previous one).</summary>
        public void Generate(Route route, RouteJson data)
        {
            Clear();
            if (route == null || data == null) return;
            Field = new TerrainField(data, route);
            var pal = GroundPalette.For(data.scenery != null ? data.scenery.biome : "plains");
            Grid = TerrainGrid.Build(Field, pal);
            BuildMaterials(pal);
            BuildChunks();
            BuildFarPlane();
            BuildWater();
            lastCullS = float.NaN;
            appliedRain = -1f;
            SetRain(0f);
        }

        /// <summary>
        /// Old entry point (a bare route without web data, e.g. the fallback test track): flat country of the
        /// given biome with the default noise, no stations, bridges or tunnels.
        /// </summary>
        public void Generate(Route route, string biome = "plains")
        {
            if (route == null) { Clear(); return; }
            var stub = new RouteJson
            {
                id = "test",
                length = route.length,
                @double = true,
                terrain = new RouteTerrainJson { noise = 2f, zones = new RouteTerrainZoneJson[0] },
                scenery = new RouteSceneryJson { biome = biome },
            };
            Generate(route, stub);
        }

        /// <summary>Rendered ground height at route coordinates (s, lat; lat &gt; 0 = left), web terrain.groundY.</summary>
        public float GroundHeight(float s, float lat)
        {
            return Field != null ? (float)Field.GroundY(s, lat) : 0f;
        }

        /// <summary>Same, old signature: formationY is returned when no terrain is built; biome is ignored.</summary>
        public float GroundHeight(float s, float lat, float formationY, string biome)
        {
            return Field != null ? (float)Field.GroundY(s, lat) : formationY;
        }

        /// <summary>Is (s, lat) under river water? (web terrain.underwater)</summary>
        public bool Underwater(float s, float lat) { return Field != null && Field.Underwater(s, lat); }

        public void SetViewDistance(float distance)
        {
            viewDistance = distance;
        }

        /// <summary>
        /// Switch chunks on/off by distance along the line from the camera. Call each frame; it does work only
        /// when the camera has moved 20 m. Unity's own frustum culling handles what is behind the camera.
        /// </summary>
        public void CullChunks(float cameraS)
        {
            if (chunks.Count == 0) return;
            if (!float.IsNaN(lastCullS) && Mathf.Abs(cameraS - lastCullS) < 20f && lastCullDist == viewDistance) return;
            lastCullS = cameraS;
            lastCullDist = viewDistance;
            float lo = cameraS - viewDistance - 60f, hi = cameraS + viewDistance + 60f;
            for (int i = 0; i < chunks.Count; i++)
            {
                var c = chunks[i];
                bool on = c.toS >= lo && c.fromS <= hi;
                if (on != c.active)
                {
                    c.active = on;
                    c.go.SetActive(on);
                    chunks[i] = c;
                }
            }
        }

        /// <summary>Rain darkens the soil a little (web Terrain.jsx: ground colour × (1 − rain × 0.28)). rain 0…1.</summary>
        public void SetRain(float rain)
        {
            rain = Mathf.Clamp01(rain);
            if (Mathf.Abs(rain - appliedRain) < 0.002f) return;
            appliedRain = rain;
            float k = Mathf.LinearToGammaSpace(1f - rain * 0.28f); // the web scales in linear light; material colours are sRGB
            if (groundMat != null) groundMat.SetColor(BaseColorId, new Color(k, k, k, 1f));
            if (farMat != null) farMat.SetColor(BaseColorId, new Color(farBase.r * k, farBase.g * k, farBase.b * k, 1f));
        }

        public void Clear()
        {
            for (int i = 0; i < chunks.Count; i++) if (chunks[i].go != null) Destroy(chunks[i].go);
            chunks.Clear();
            for (int i = 0; i < extras.Count; i++) if (extras[i] != null) Destroy(extras[i]);
            extras.Clear();
            for (int i = 0; i < owned.Count; i++) if (owned[i] != null) Destroy(owned[i]);
            owned.Clear();
            groundMat = farMat = waterMat = null;
            Field = null;
            Grid = null;
        }

        private void OnDestroy() { Clear(); }

        // ------------------------------------------------------------------ materials

        private Material CloneLit(string name)
        {
            Material m;
            if (terrainMaterial != null) m = new Material(terrainMaterial);
            else
            {
                var shader = Shader.Find("Universal Render Pipeline/Simple Lit")
                             ?? Shader.Find("Universal Render Pipeline/Lit")
                             ?? Shader.Find("Standard");
                m = new Material(shader);
            }
            m.name = name;
            if (m.HasProperty("_SpecColor")) m.SetColor("_SpecColor", Color.black); // bare earth: no highlight (web roughness 1)
            if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", 0f);
            owned.Add(m);
            return m;
        }

        private static Color ToSrgbColor(LinearRgb c)
        {
            return new Color((float)LinearRgb.ToSrgb(c.r), (float)LinearRgb.ToSrgb(c.g), (float)LinearRgb.ToSrgb(c.b), 1f);
        }

        private void BuildMaterials(GroundPalette pal)
        {
            var g = Grid;
            LinearRgb grain = SpeckleMean();

            // one texel per grid vertex: the web's vertex colours × the speckle texture's average colour
            int nr = g.nr, nc = g.nc;
            if (nr > SystemInfo.maxTextureSize)
                Debug.LogWarning($"[Terrain] {nr} rows exceed the device texture limit {SystemInfo.maxTextureSize}; ground colours will be clipped");
            var tex = new Texture2D(nc, nr, TextureFormat.RGB24, false, false)
            {
                name = "TerrainColours",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                anisoLevel = 0,
            };
            var px = new Color32[nr * nc];
            for (int k = 0; k < nr * nc; k++)
            {
                px[k] = new Color32(
                    ToByte(LinearRgb.ToSrgb(g.col[k * 3] * grain.r)),
                    ToByte(LinearRgb.ToSrgb(g.col[k * 3 + 1] * grain.g)),
                    ToByte(LinearRgb.ToSrgb(g.col[k * 3 + 2] * grain.b)), 255);
            }
            tex.SetPixels32(px);
            tex.Apply(false, true);
            owned.Add(tex);

            groundMat = CloneLit("TerrainGround");
            if (groundMat.HasProperty(BaseMapId)) groundMat.SetTexture(BaseMapId, tex);
            else groundMat.mainTexture = tex;

            farMat = CloneLit("TerrainFar");
            if (farMat.HasProperty(BaseMapId)) farMat.SetTexture(BaseMapId, null);
            farBase = ToSrgbColor(new LinearRgb(pal.far.r * grain.r, pal.far.g * grain.g, pal.far.b * grain.b));

            var waterShader = Resources.Load<Shader>("BharatRailWater");
            if (waterShader != null && waterShader.isSupported)
            {
                waterMat = new Material(waterShader) { name = "RiverWater" };
                owned.Add(waterMat);
            }
            else
            {
                Debug.LogWarning("[Terrain] BharatRail/Water shader missing or unsupported: rivers use plain Simple Lit");
                waterMat = CloneLit("RiverWater");
                if (waterMat.HasProperty(BaseMapId)) waterMat.SetTexture(BaseMapId, null);
            }
            waterMat.SetColor(BaseColorId, ToSrgbColor(pal.water));
        }

        private static byte ToByte(double v)
        {
            return (byte)(v <= 0 ? 0 : v >= 1 ? 255 : (int)(v * 255 + 0.5));
        }

        /// <summary>
        /// Average colour (linear) of the web ground texture: world/textures.js makeNoiseTexture({ base '#d9d9d0',
        /// speckles [...], density 2.5, seed 11 }) — 256 px canvas, 16,384 little squares of 1–3.5 px. Drawn here
        /// the same way (same seeded random numbers, edge pixels by coverage) and averaged.
        /// </summary>
        public static LinearRgb SpeckleMean()
        {
            const int size = 256;
            string[] hex = { "#bfc4a6", "#e8e2c9", "#a9b38a", "#cfc7a3", "#9aa37c" };
            var sp = new float[hex.Length * 3];
            for (int i = 0; i < hex.Length; i++)
            {
                int v = System.Convert.ToInt32(hex[i].Substring(1), 16);
                sp[i * 3] = ((v >> 16) & 255) / 255f; sp[i * 3 + 1] = ((v >> 8) & 255) / 255f; sp[i * 3 + 2] = (v & 255) / 255f;
            }
            var img = new float[size * size * 3]; // sRGB values, as a canvas holds them
            for (int k = 0; k < size * size; k++) { img[k * 3] = 0xd9 / 255f; img[k * 3 + 1] = 0xd9 / 255f; img[k * 3 + 2] = 0xd0 / 255f; }
            var rand = new Mulberry32(11);
            int n = (int)System.Math.Ceiling(size * size * 2.5 * 0.1); // for (i = 0; i < n; i++)
            for (int i = 0; i < n; i++)
            {
                int ci = (int)System.Math.Floor(rand.Next() * hex.Length);
                double r = 1 + rand.Next() * 2.5;
                double x0 = rand.Next() * size, y0 = rand.Next() * size;
                double x1 = System.Math.Min(size, x0 + r), y1 = System.Math.Min(size, y0 + r);
                for (int y = (int)y0; y < y1; y++)
                {
                    double cy = System.Math.Min(y + 1, y1) - System.Math.Max(y, y0);
                    for (int x = (int)x0; x < x1; x++)
                    {
                        float a = (float)((System.Math.Min(x + 1, x1) - System.Math.Max(x, x0)) * cy);
                        int k = (y * size + x) * 3;
                        img[k] += (sp[ci * 3] - img[k]) * a;
                        img[k + 1] += (sp[ci * 3 + 1] - img[k + 1]) * a;
                        img[k + 2] += (sp[ci * 3 + 2] - img[k + 2]) * a;
                    }
                }
            }
            double sr = 0, sg = 0, sb = 0;
            for (int k = 0; k < size * size; k++)
            {
                sr += LinearRgb.ToLinear(img[k * 3]); sg += LinearRgb.ToLinear(img[k * 3 + 1]); sb += LinearRgb.ToLinear(img[k * 3 + 2]);
            }
            double inv = 1.0 / (size * size);
            return new LinearRgb(sr * inv, sg * inv, sb * inv);
        }

        // ------------------------------------------------------------------ meshes

        private GameObject MakeObject(string name, Mesh mesh, Material mat, bool receiveShadows)
        {
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = ShadowCastingMode.Off;
            mr.receiveShadows = receiveShadows;
            mr.lightProbeUsage = LightProbeUsage.Off;
            mr.reflectionProbeUsage = ReflectionProbeUsage.Off;
            owned.Add(mesh);
            return go;
        }

        private void BuildChunks()
        {
            var g = Grid;
            int nr = g.nr, nc = g.nc;
            var tris = new List<int>(TerrainGrid.ChunkRows * (nc - 1) * 6);
            for (int r0 = 0; r0 < nr - 1; r0 += TerrainGrid.ChunkRows)
            {
                int r1 = Mathf.Min(nr - 1, r0 + TerrainGrid.ChunkRows);
                int count = (r1 - r0 + 1) * nc;
                var verts = new Vector3[count];
                var normals = new Vector3[count];
                var uvs = new Vector2[count];
                for (int k = 0; k < count; k++)
                {
                    int src = r0 * nc + k;
                    verts[k] = new Vector3(g.pos[src * 3], g.pos[src * 3 + 1], g.pos[src * 3 + 2]);
                    normals[k] = new Vector3(g.nrm[src * 3], g.nrm[src * 3 + 1], g.nrm[src * 3 + 2]);
                    // texel centre of this vertex in the colour texture (column = across, row = along the line)
                    uvs[k] = new Vector2((src % nc + 0.5f) / nc, (src / nc + 0.5f) / nr);
                }
                tris.Clear();
                for (int i = r0; i < r1; i++)
                {
                    for (int j = 0; j < nc - 1; j++)
                    {
                        if (g.holeRow[i] && g.InBore(j, Field.bore)) continue; // tunnel portal: open ground in front of the bore
                        int A = (i - r0) * nc + j; // this row, left
                        int B = A + 1;             // this row, right
                        int C = A + nc;            // next row (ahead), left
                        int D = C + 1;
                        // clockwise seen from above in Unity (the web's A,B,C is counter-clockwise in its mirrored space)
                        tris.Add(A); tris.Add(C); tris.Add(B);
                        tris.Add(B); tris.Add(C); tris.Add(D);
                    }
                }
                var mesh = new Mesh { name = "Terrain_" + chunks.Count };
                mesh.vertices = verts;
                mesh.normals = normals;
                mesh.uv = uvs;
                mesh.SetTriangles(tris, 0, true);
                mesh.UploadMeshData(true);

                var go = MakeObject("TerrainChunk_" + chunks.Count, mesh, groundMat, true);
                go.SetActive(false); // CullChunks switches on what is near
                chunks.Add(new Chunk { go = go, fromS = (float)g.rows[r0], toS = (float)g.rows[r1], active = false });
            }
        }

        private void BuildFarPlane()
        {
            var g = Grid;
            float cx = (g.minX + g.maxX) * 0.5f, cz = (g.minZ + g.maxZ) * 0.5f, h = g.farSize * 0.5f;
            float y = (float)(Field.baseLevel - 0.25);
            var mesh = new Mesh { name = "TerrainFarPlane" };
            mesh.vertices = new[]
            {
                new Vector3(cx - h, y, cz - h), new Vector3(cx - h, y, cz + h), new Vector3(cx + h, y, cz - h), new Vector3(cx + h, y, cz + h),
            };
            mesh.normals = new[] { Vector3.up, Vector3.up, Vector3.up, Vector3.up };
            mesh.uv = new[] { Vector2.zero, Vector2.up, Vector2.right, Vector2.one };
            mesh.triangles = new[] { 0, 1, 2, 2, 1, 3 };
            mesh.UploadMeshData(true);
            extras.Add(MakeObject("TerrainFarPlane", mesh, farMat, false));
        }

        private void BuildWater()
        {
            var strips = TerrainGrid.RiverStrips(Field);
            for (int i = 0; i < strips.Count; i++)
            {
                var st = strips[i];
                // centre on the line at the middle of the bridge; length along the line, the whole corridor across
                var centre = new Vector3((float)st.x, (float)st.level, -(float)st.zWeb);
                var fwd = new Vector3(Mathf.Cos((float)st.heading), 0f, -Mathf.Sin((float)st.heading));   // RouteSpace.Forward
                var left = new Vector3(Mathf.Sin((float)st.heading), 0f, Mathf.Cos((float)st.heading));   // RouteSpace.Left: (lx, 0, −lz), lx = sin h, lz = −cos h
                Vector3 f = fwd * (float)(st.length * 0.5), l = left * (float)TerrainField.Corridor;
                var mesh = new Mesh { name = "River_" + i };
                // back-left, front-left, back-right, front-right
                mesh.vertices = new[] { centre - f + l, centre + f + l, centre - f - l, centre + f - l };
                mesh.normals = new[] { Vector3.up, Vector3.up, Vector3.up, Vector3.up };
                mesh.uv = new[] { Vector2.zero, Vector2.up, Vector2.right, Vector2.one };
                mesh.triangles = new[] { 0, 1, 2, 2, 1, 3 }; // clockwise seen from above
                mesh.UploadMeshData(true);
                extras.Add(MakeObject("River_" + i, mesh, waterMat, false));
            }
        }
    }
}
