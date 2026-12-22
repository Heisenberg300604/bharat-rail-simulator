// StationBuilder — draws every station of the route as the web game does.
//
// Geometry: World/StationGeometry.cs (StationPlan.BuildReal = web buildRealStation, the default "realistic"
// station; StationPlan.BuildClassic = web buildStation + the classic boards) on World/StationMeshBuilder.cs
// (the web ModelBuilder + Three.js primitives). Those work in the web's station-local frame
// (x along the track, y up, z to the right). Here each station becomes ONE GameObject placed like the web's
// <group position=[pose.x, station.elevation, pose.z] rotation=[0, -heading, 0]> (Station.jsx): at the route
// sample of station.centerS through RouteSpace, +Z along the track, +X to the right. A web-local vertex
// (x, y, z) is the Unity-local vertex (z, y, x); that swap mirrors the triangle, so the winding is reversed.
// The station is rigid (straight), exactly as on the web.
//
// Materials (URP Simple Lit, made in code; no vertex-colour shader is needed):
//   body + roof  one material; per-vertex colours come from a shared palette texture (one texel per colour)
//   lamp         same palette, plus the web's constant warm emission (0.45 by day; SetLampLevel for night)
//   platform     the web's speckle texture (tiles every 6 m), one material per colour (2, 3 with sheds)
//   facade       the web's window-bay texture, one material per wall colour (1-3 per station, shared by all)
//   signs        the station's own sign atlas (World/StationSigns.cs), drawn when the station first comes
//                within maxDrawDistance and freed beyond textureReleaseDistance
//   stop         the STOP plate at each stop marker (one small shared texture)
// => 7-10 draw calls for the station in view; New Delhi (the largest kind) is about 28,000 triangles.
// The web's roof material is a little glossier than the body (roughness 0.6, metalness 0.3); it is merged into
// the body here to save a draw call. Night glow sprites / light pools (web glow.js) are not drawn yet: the lamp
// positions are kept in Models[i].lights for the lighting phase.

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    /// <summary>Legacy station description (still used by SceneryBuilder for yard avoidance and by the old Build overload).</summary>
    [System.Serializable]
    public class StationConfig
    {
        public string name;
        public float s;             // route distance of station centre
        public float platformLength = 300f;
        public int platformSide = 1; // +1 = left of the direction of travel (web lat > 0), -1 = right
        public string style = "standard"; // standard, junction, terminus, halt, or a hub region style

        // the first platform's edges, signed lat from the running line as on the web
        // (route stations[].layout.platforms[0].lat = [edge, far side]; lat > 0 = left)
        public float platformInnerLat;
        public float platformOuterLat;
        public float canopyLength;        // web layout.canopy
        public string code;               // station code (e.g. "NDLS")
    }

    public class StationBuilder : MonoBehaviour
    {
        /// <summary>Platform top above the station's ground level (web PLATFORM_TOP = rail top + 0.76 = 1.42).</summary>
        public const float PlatformTop = 0.66f + 0.76f; // web TRACK.railTop (0.66, = TrackBuilder.RailTop) + 0.76

        [Header("Materials (only the shader of platformMaterial is used; colours and textures are the web's)")]
        public Material platformMaterial;
        public Material edgeMaterial;       // unused, kept for the scene's serialized references
        public Material roofMaterial;       // unused

        [Header("Prefabs (unused: every station is generated into one mesh)")]
        public GameObject nameBoardPrefab;
        public GameObject shelterPrefab;
        public GameObject buildingPrefab;

        [Header("Look")]
        [Tooltip("Web setting stations: 'classic'. Off = the realistic stations (the web default).")]
        public bool classicStations;
        [Tooltip("Segments of the round tertiary boards and clock faces (web: 32).")]
        public int discSegments = 16;

        [Header("LOD")]
        public float maxDrawDistance = 1500f;
        [Tooltip("A station's sign atlas texture is freed when the camera is further than this.")]
        public float textureReleaseDistance = 3000f;

        private sealed class Built
        {
            public StationModel model;
            public GameObject go;
            public Bounds bounds;          // world space
            public Material signMat, ledMat;
            public Texture2D atlas;
        }

        private Route route;
        private readonly List<Built> built = new List<Built>();
        private readonly List<StationModel> models = new List<StationModel>();
        private readonly List<Object> owned = new List<Object>();
        private float cullTimer;

        // shared across the stations of a route
        private Shader shader;
        private Texture2D palette, noiseTex, facadeTex, stopTex;
        private Color32[] palettePixels;
        private readonly Dictionary<int, int> paletteIndex = new Dictionary<int, int>();
        private bool paletteDirty;
        private const int PaletteSize = 32; // 1024 colours
        private Material bodyMat, lampMat, stopMat;
        private readonly Dictionary<int, Material> platformMats = new Dictionary<int, Material>();
        private readonly Dictionary<int, Material> facadeMats = new Dictionary<int, Material>();
        private float lampLevel;

        /// <summary>The built stations in route order (geometry groups, lamp positions, floor plans, sign list).</summary>
        public IReadOnlyList<StationModel> Models => models;

        // ------------------------------------------------------------------------------------------ entry points

        /// <summary>
        /// Builds every station of the exported route `r` (web route.stations) along `route`.
        /// stopHalfLength > 0 overrides the stop zone half length of journey.stops (the web sizes it by difficulty).
        /// routeJsonText: the route's JSON text if the caller has it (saves loading it again for the fields
        /// StationJson lacks: food, absent msl); null = loaded from Resources/Routes/<r.id>.
        /// </summary>
        public void Build(Route route, RouteJson r, float stopHalfLength = 0f, string routeJsonText = null)
        {
            this.route = route;
            Clear();
            if (route == null || r == null || r.stations == null) return;
            MakeShared();

            StationExtrasFile extras = null;
            if (routeJsonText == null && !string.IsNullOrEmpty(r.id))
            {
                var asset = Resources.Load<TextAsset>(RouteLoader.ResourcesFolder + "/" + r.id);
                if (asset != null) { routeJsonText = asset.text; Resources.UnloadAsset(asset); }
            }
            if (!string.IsNullOrEmpty(routeJsonText))
            {
                try { extras = JsonUtility.FromJson<StationExtrasFile>(routeJsonText); }
                catch (System.Exception e) { Debug.LogWarning("[StationBuilder] station extras not read: " + e.Message); }
            }

            StationPlan.DiscSegments = Mathf.Clamp(discSegments, 8, 32);
            StationPlan.Clutter = QualityTier.Current != Tier.Low;
            try
            {
                foreach (var sj in r.stations)
                {
                    if (sj == null || sj.layout == null || sj.layout.platforms == null || sj.layout.platforms.Length == 0) continue;
                    StationExtrasJson ex = null;
                    if (extras != null && extras.stations != null)
                        foreach (var e in extras.stations) if (e != null && e.id == sj.id) { ex = e; break; }
                    var input = StationInput.From(sj, ex);
                    var model = classicStations ? StationPlan.BuildClassic(input) : StationPlan.BuildReal(input);
                    AddStops(model, r.journey != null ? r.journey.stops : null, stopHalfLength);
                    Place(model);
                }
            }
            finally { StationPlan.DiscSegments = 32; StationPlan.Clutter = true; }
            ApplyPalette();
            int tris = 0;
            foreach (var m in models) tris += m.b.TriangleCount;
            Debug.Log($"[StationBuilder] {models.Count} stations ({(classicStations ? "classic" : "realistic")}), {tris} triangles in all");
        }

        /// <summary>
        /// Legacy entry point (single platform known only by its edge lats): builds a wayside station from each
        /// config through the same web builder. Use Build(Route, RouteJson) for the real stations.
        /// </summary>
        public void Build(Route route, StationConfig[] stations)
        {
            this.route = route;
            Clear();
            if (route == null || stations == null) return;
            MakeShared();
            StationPlan.DiscSegments = Mathf.Clamp(discSegments, 8, 32);
            try
            {
                foreach (var cfg in stations)
                {
                    if (cfg == null) continue;
                    float len = Mathf.Max(100f, cfg.platformLength);
                    float side = cfg.platformSide < 0 ? -1f : 1f;
                    float la = cfg.platformInnerLat != 0f ? cfg.platformInnerLat : side * 1.78f;
                    float lb = cfg.platformOuterLat != 0f ? cfg.platformOuterLat : side * 7.78f;
                    var sj = new StationJson
                    {
                        id = string.IsNullOrEmpty(cfg.code) ? cfg.name : cfg.code.ToLowerInvariant(),
                        name = cfg.name, hindi = cfg.name, code = cfg.code, category = "NSG5",
                        platformStart = cfg.s - len * 0.5f, platformEnd = cfg.s + len * 0.5f, centerS = cfg.s,
                        elevation = route.Sample(Mathf.Clamp(cfg.s, 0f, route.length)).y,
                        layout = new StationLayoutJson
                        {
                            platforms = new[] { new StationPlatformJson { id = "1", lat = new[] { la, lb } } },
                            tracks = new StationTrackJson[0],
                            canopy = cfg.canopyLength > 0f ? cfg.canopyLength : 110f,
                            building = "small", fob = false,
                        },
                    };
                    Place(StationPlan.BuildReal(StationInput.From(sj)));
                }
            }
            finally { StationPlan.DiscSegments = 32; }
            ApplyPalette();
        }

        public void Clear()
        {
            foreach (var st in built)
            {
                if (st.go != null) Destroy(st.go);
                if (st.atlas != null) Destroy(st.atlas);
                if (st.signMat != null) Destroy(st.signMat);
                if (st.ledMat != null) Destroy(st.ledMat);
            }
            built.Clear();
            models.Clear();
            foreach (var o in owned) if (o != null) Destroy(o);
            owned.Clear();
            platformMats.Clear();
            facadeMats.Clear();
            paletteIndex.Clear();
            palette = noiseTex = facadeTex = stopTex = null;
            bodyMat = lampMat = stopMat = null;
        }

        private void OnDestroy() => Clear();

        /// <summary>
        /// Night lamps, 0..1 (web env.lamps): lamp emission 0.45 + 2.4 * lamps, signs softly lit (0.3 * lamps).
        /// Day = 0 (the default).
        /// </summary>
        public void SetLampLevel(float lamps)
        {
            lampLevel = Mathf.Clamp01(lamps);
            if (lampMat != null) lampMat.SetColor("_EmissionColor", HexColor(0xfff4d6) * (0.45f + 2.4f * lampLevel));
            foreach (var st in built) ApplySignGlow(st);
        }

        private void ApplySignGlow(Built st)
        {
            if (st.signMat == null) return;
            if (lampLevel > 0.001f && st.atlas != null)
            {
                st.signMat.EnableKeyword("_EMISSION");
                st.signMat.SetTexture("_EmissionMap", st.atlas);
                st.signMat.SetColor("_EmissionColor", Color.white * (0.3f * lampLevel));
            }
            else st.signMat.DisableKeyword("_EMISSION");
        }

        private void Update()
        {
            cullTimer -= Time.unscaledDeltaTime;
            if (cullTimer > 0f || built.Count == 0) return;
            cullTimer = 0.5f;
            var cam = Camera.main;
            if (cam != null) Cull(cam.transform.position);
        }

        /// <summary>
        /// Shows the stations within maxDrawDistance of the camera, hides the others, and draws / frees their sign
        /// atlases (at most one atlas is drawn per call). Called twice a second from Update with Camera.main;
        /// call it directly after moving the camera a long way.
        /// </summary>
        public void Cull(Vector3 cameraPosition)
        {
            float max2 = maxDrawDistance * maxDrawDistance;
            float rel2 = Mathf.Max(textureReleaseDistance, maxDrawDistance * 1.2f);
            rel2 *= rel2;
            bool drew = false;
            for (int i = 0; i < built.Count; i++)
            {
                var st = built[i];
                if (st.go == null) continue;
                float d2 = st.bounds.SqrDistance(cameraPosition);
                bool visible = d2 < max2;
                if (visible && st.atlas == null && st.signMat != null)
                {
                    if (drew) visible = false; // next tick
                    else
                    {
                        drew = true;
                        st.atlas = StationSigns.BuildAtlas(st.model.input, st.model.atlas);
                        st.signMat.mainTexture = st.atlas;
                        if (st.ledMat != null) st.ledMat.mainTexture = st.atlas;
                        ApplySignGlow(st);
                    }
                }
                else if (!visible && d2 > rel2 && st.atlas != null)
                {
                    st.signMat.mainTexture = null;
                    if (st.ledMat != null) st.ledMat.mainTexture = Texture2D.blackTexture;
                    Destroy(st.atlas);
                    st.atlas = null;
                }
                if (st.go.activeSelf != visible) st.go.SetActive(visible);
            }
        }

        // ------------------------------------------------------------------------------------------ materials

        private static Color HexColor(int rgb) => new Color(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, 1f);

        private Material NewMat(string name, Texture tex, Color color, bool own = true)
        {
            var m = new Material(shader) { name = name };
            m.color = color;
            if (tex != null) m.mainTexture = tex;
            if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", 0f);
            if (own) owned.Add(m);
            return m;
        }

        private void MakeShared()
        {
            shader = platformMaterial != null ? platformMaterial.shader : null;
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Simple Lit");
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Lit");
            if (shader == null) shader = Shader.Find("Standard");

            palettePixels = new Color32[PaletteSize * PaletteSize];
            for (int i = 0; i < palettePixels.Length; i++) palettePixels[i] = new Color32(255, 255, 255, 255);
            palette = new Texture2D(PaletteSize, PaletteSize, TextureFormat.RGBA32, false)
            {
                name = "StationPalette", filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp,
            };
            owned.Add(palette);
            paletteDirty = true;

            noiseTex = StationSigns.BuildPlatformNoise(); owned.Add(noiseTex);
            facadeTex = StationSigns.BuildFacade(); owned.Add(facadeTex);

            bodyMat = NewMat("StationBody", palette, Color.white);
            lampMat = NewMat("StationLamps", palette, Color.white);
            lampMat.EnableKeyword("_EMISSION");
            lampMat.SetColor("_EmissionColor", HexColor(0xfff4d6) * (0.45f + 2.4f * lampLevel));
        }

        private Vector2 PaletteUv(int color)
        {
            if (!paletteIndex.TryGetValue(color, out int i))
            {
                i = paletteIndex.Count;
                if (i >= PaletteSize * PaletteSize) i = PaletteSize * PaletteSize - 1;
                paletteIndex[color] = i;
                palettePixels[i] = new Color32((byte)((color >> 16) & 255), (byte)((color >> 8) & 255), (byte)(color & 255), 255);
                paletteDirty = true;
            }
            return new Vector2((i % PaletteSize + 0.5f) / PaletteSize, (i / PaletteSize + 0.5f) / PaletteSize);
        }

        private void ApplyPalette()
        {
            if (!paletteDirty || palette == null) return;
            palette.SetPixels32(palettePixels);
            palette.Apply(false, false);
            paletteDirty = false;
        }

        private Material TintedMat(Dictionary<int, Material> cache, string name, Texture tex, int color)
        {
            if (cache.TryGetValue(color, out var m)) return m;
            m = NewMat($"{name}_{color:x6}", tex, HexColor(color));
            cache[color] = m;
            return m;
        }

        // ------------------------------------------------------------------------------------------ stops

        /// <summary>Station.jsx: STOP board and green stop zone for every halt the train makes at this station.</summary>
        private void AddStops(StationModel model, JourneyStopJson[] stops, float halfOverride)
        {
            if (stops == null) return;
            var st = model.input;
            double pt = StationPlan.PlatformTop;
            double pf1Edge = -st.platforms[0].la;
            foreach (var stop in stops)
            {
                if (stop == null || stop.stationId != st.id) continue;
                double x = stop.marker - st.centerS;
                double half = halfOverride > 0f ? halfOverride : stop.halfLength;
                StationPlan.AddStopBoardPost(model, x);
                // the plate: 1.1 m square, 2.9 m above the platform, facing the arriving train (towards -x)
                model.b.SignFace(false, 1.1, 1.1, x - 0.06, pt + 2.9, pf1Edge - 0.9, -System.Math.PI / 2, 0, 1, 0, 1, 32, "stop");
                // the stop zone: a green strip 0.35 m wide along the platform edge (web: a plane 15 mm above the floor)
                model.b.Box(x - half, x + half, pt + 0.009, pt + 0.016, pf1Edge - 0.3 - 0.175, pf1Edge - 0.3 + 0.175, 0x2fbf5b);
            }
        }

        // ------------------------------------------------------------------------------------------ mesh

        private void Place(StationModel model)
        {
            var st = model.input;
            var verts = new List<Vector3>();
            var normals = new List<Vector3>();
            var uvs = new List<Vector2>();
            var subs = new List<List<int>>();
            var mats = new List<Material>();
            Material signMat = null, ledMat = null;

            // body + roof share the palette material
            var bodyTris = new List<int>();
            AppendPalette(model.b.FindGroup("body"), verts, normals, uvs, bodyTris);
            AppendPalette(model.b.FindGroup("roof"), verts, normals, uvs, bodyTris);
            if (bodyTris.Count > 0) { subs.Add(bodyTris); mats.Add(bodyMat); }

            var lampTris = new List<int>();
            AppendPalette(model.b.FindGroup("lamp"), verts, normals, uvs, lampTris);
            if (lampTris.Count > 0) { subs.Add(lampTris); mats.Add(lampMat); }

            AppendTinted(model.b.FindGroup("platform"), verts, normals, uvs, subs, mats, platformMats, "StationPlatform", noiseTex);
            AppendTinted(model.b.FindGroup("facade"), verts, normals, uvs, subs, mats, facadeMats, "StationFacade", facadeTex);

            var signs = model.b.FindGroup("signs");
            if (signs != null && signs.triangles.Count > 0)
            {
                var t = new List<int>();
                AppendRaw(signs, verts, normals, uvs, t);
                signMat = NewMat("StationSigns_" + st.code, null, Color.white, false);
                subs.Add(t); mats.Add(signMat);
            }
            // ST3 coach guidance LED faces: the same atlas, unlit, so they read in daylight under the canopy (+1 draw call)
            var led = model.b.FindGroup("led");
            if (led != null && led.triangles.Count > 0)
            {
                var t = new List<int>();
                AppendRaw(led, verts, normals, uvs, t);
                ledMat = LinesideModel.NewTrackMaterial("StationLed_" + st.code, Texture2D.blackTexture);
                if (ledMat != null) ledMat.SetFloat("_Emit", 1f);
                subs.Add(t); mats.Add(ledMat);
            }
            var stop = model.b.FindGroup("stop");
            if (stop != null && stop.triangles.Count > 0)
            {
                if (stopMat == null)
                {
                    stopTex = StationSigns.BuildStopPlate(); owned.Add(stopTex);
                    stopMat = NewMat("StationStopPlate", stopTex, Color.white);
                    stopMat.EnableKeyword("_EMISSION"); // web: emissive white 0.2 through the plate texture
                    stopMat.SetTexture("_EmissionMap", stopTex);
                    stopMat.SetColor("_EmissionColor", Color.white * 0.2f);
                }
                var t = new List<int>();
                AppendRaw(stop, verts, normals, uvs, t);
                subs.Add(t); mats.Add(stopMat);
            }
            if (verts.Count == 0) return;

            var mesh = new Mesh { name = "Station_" + st.code };
            if (verts.Count > 65000) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(verts);
            mesh.SetNormals(normals);
            mesh.SetUVs(0, uvs);
            mesh.subMeshCount = subs.Count;
            for (int i = 0; i < subs.Count; i++) mesh.SetTriangles(subs[i], i, false);
            mesh.RecalculateBounds();
            mesh.UploadMeshData(true);
            owned.Add(mesh);

            // web: <group position={[pose.x, station.elevation, pose.z]} rotation={[0, -pose.heading, 0]}>
            SampleResult pose = route.Sample(Mathf.Clamp((float)st.centerS, 0f, route.length));
            Vector3 pos = RouteSpace.Position(pose);
            pos.y = (float)st.elevation;
            var go = new GameObject("Station_" + (string.IsNullOrEmpty(st.code) ? st.name : st.code));
            go.transform.SetParent(transform, false);
            go.transform.SetPositionAndRotation(pos, RouteSpace.Rotation(pose));
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterials = mats.ToArray();
            // Shadows: the buildings, canopies, FOBs (body + roof) and facades cast the sun's shadow (web Station.jsx:
            // roof + building model castShadow); platforms, lamps, signs and the stop plate only receive, so their
            // materials skip the shadow pass. URP only draws casters inside the tier's shadow distance (none on Low).
            foreach (var m in mats)
                if (m != null && m != bodyMat && !facadeMats.ContainsValue(m)) m.SetShaderPassEnabled("ShadowCaster", false);
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On;
            mr.receiveShadows = true;

            models.Add(model);
            built.Add(new Built { model = model, go = go, bounds = mr.bounds, signMat = signMat, ledMat = ledMat });
        }

        // web-local (x, y, z) -> Unity-local (z, y, x); the swap is a mirror, so triangles are reversed
        private static int AppendVertices(StationMeshBuilder.Group g, List<Vector3> verts, List<Vector3> normals)
        {
            int baseIndex = verts.Count;
            for (int i = 0; i < g.positions.Count; i++)
            {
                Vector3 p = g.positions[i], n = g.normals[i];
                verts.Add(new Vector3(p.z, p.y, p.x));
                normals.Add(new Vector3(n.z, n.y, n.x));
            }
            return baseIndex;
        }

        private static void AppendTriangles(StationMeshBuilder.Group g, int baseIndex, List<int> tris)
        {
            for (int i = 0; i < g.triangles.Count; i += 3)
            {
                tris.Add(baseIndex + g.triangles[i]);
                tris.Add(baseIndex + g.triangles[i + 2]);
                tris.Add(baseIndex + g.triangles[i + 1]);
            }
        }

        private void AppendPalette(StationMeshBuilder.Group g, List<Vector3> verts, List<Vector3> normals, List<Vector2> uvs, List<int> tris)
        {
            if (g == null) return;
            int baseIndex = AppendVertices(g, verts, normals);
            int last = -1; Vector2 uv = default;
            for (int i = 0; i < g.colors.Count; i++)
            {
                if (g.colors[i] != last) { last = g.colors[i]; uv = PaletteUv(last); }
                uvs.Add(uv);
            }
            AppendTriangles(g, baseIndex, tris);
        }

        private static void AppendRaw(StationMeshBuilder.Group g, List<Vector3> verts, List<Vector3> normals, List<Vector2> uvs, List<int> tris)
        {
            int baseIndex = AppendVertices(g, verts, normals);
            uvs.AddRange(g.uvs);
            AppendTriangles(g, baseIndex, tris);
        }

        // textured groups: the web multiplies the texture by the vertex colour; here one submesh + material per colour
        private void AppendTinted(StationMeshBuilder.Group g, List<Vector3> verts, List<Vector3> normals, List<Vector2> uvs,
            List<List<int>> subs, List<Material> mats, Dictionary<int, Material> cache, string name, Texture tex)
        {
            if (g == null || g.triangles.Count == 0) return;
            int baseIndex = AppendVertices(g, verts, normals);
            uvs.AddRange(g.uvs);
            var byColor = new Dictionary<int, List<int>>();
            var order = new List<int>();
            for (int i = 0; i < g.triangles.Count; i += 3)
            {
                int color = g.colors[g.triangles[i]];
                if (!byColor.TryGetValue(color, out var t)) { t = new List<int>(); byColor[color] = t; order.Add(color); }
                t.Add(baseIndex + g.triangles[i]);
                t.Add(baseIndex + g.triangles[i + 2]);
                t.Add(baseIndex + g.triangles[i + 1]);
            }
            foreach (int color in order)
            {
                subs.Add(byColor[color]);
                mats.Add(TintedMat(cache, name, tex, color));
            }
        }
    }
}
