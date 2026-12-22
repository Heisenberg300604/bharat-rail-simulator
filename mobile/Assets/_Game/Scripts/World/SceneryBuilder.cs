// SceneryBuilder — draws the lineside scenery of a route: the web game's Rich scenery (houses, towns,
// slums, walls, poles, towers, kilns, regional trees, bushes, animals) on top of its Classic scenery
// (trees, fields, ponds, box houses with roof tanks, rocks, km posts).
//
// WHERE things stand is decided by World/SceneryWorld.cs (a line-by-line port of the web placement, checked
// item by item against the web by Tests/EditMode/SceneryWorldTests.cs); the shapes come from
// World/SceneryModels.cs. This file only turns the result into Unity meshes:
//   * one merged mesh per 600 m patch and layer (far / near / classic) = ONE draw call per visible patch
//   * one shared material (BharatRail/Scenery: vertex colour x atlas tile, lit windows at night)
//   * patches beyond the scenery distance (near layer: the detail distance) are switched off
// Web coordinates are converted here (Unity z = -web z, as Core/RouteSpace does); triangle order is kept,
// which looks the same on screen, so the web's counter-clockwise fronts are reversed for Unity (front = clockwise).
//
// Call order (DrivingScene): Build(routeId, density, rich) once after the route is loaded, then
// Cull(cameraPosition) every frame (it only does work every 10th call or after a camera jump).

using Math = System.Math;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Simulation;
using BharatRailSim.Core;

namespace BharatRailSim.World
{
    [System.Serializable]
    public class SceneryPrefabSet
    {
        [Header("Trees")]
        public GameObject peepalTree;
        public GameObject mangoTree;
        public GameObject neemTree;
        public GameObject banyanTree;
        public GameObject palmTree;
        public GameObject bambooClump;

        [Header("Houses")]
        public GameObject flatHouse;       // 1-3 floors, concrete
        public GameObject brickHouse;      // 1-2 floors, brick
        public GameObject hutHouse;        // 1 floor, mud/thatch
        public GameObject apartment;       // 4-8 floors

        [Header("Props")]
        public GameObject electricPole;
        public GameObject mobileTower;
        public GameObject haystack;
        public GameObject boundaryWall;
        public GameObject waterTower;
        public GameObject shrine;

        [Header("Vegetation")]
        public GameObject bush;
        public GameObject grassPatch;
    }

    public class SceneryBuilder : MonoBehaviour
    {
        [Header("Configuration")]
        [Tooltip("Route id used by the old Build(route, biome, …) call (e.g. net-ndls-agc).")]
        public string routeId;
        [Tooltip("Rich scenery (web setting scenery: 'rich'); off = Classic only.")]
        public bool rich = true;
        [Tooltip("Far patches are drawn up to this distance (m). 0 = QualityTier.ViewDistance.")]
        public float viewDistance = 0f;
        [Tooltip("Near patches (bushes, grass, animals, wires) are drawn up to this distance (m). 0 = by quality tier.")]
        public float detailViewDistance = 0f;
        [Tooltip("Also draw the regional-script line on shop boards and wall ads (unshaped glyphs).")]
        public bool regionalSignText = false;

        [Header("Prefabs (unused: scenery is procedural; kept for Editor/ProjectSetup)")]
        public SceneryPrefabSet prefabs;

        [Header("Materials")]
        [Tooltip("Optional override; otherwise made from the BharatRail/Scenery shader.")]
        public Material sceneryMaterial;

        /// <summary>The placement world of the built route (terrain heights, road layout, yard tests).</summary>
        public SceneryWorld World { get; private set; }
        /// <summary>Villagers placed by the rich scenery (web richWorld.people), web coordinates, for the crowd renderer.</summary>
        public IReadOnlyList<SceneryPerson> Villagers => villagers;
        /// <summary>Milliseconds the last Build took (placement + meshes).</summary>
        public float LastBuildMs { get; private set; }
        public int PatchCount => patches.Count;
        /// <summary>The shared scenery material (also used by RoadBuilder and LevelCrossings).</summary>
        public Material Material => material;
        public int TotalTriangles { get; private set; }

        const float CELL = 600f;
        static readonly int GlowId = Shader.PropertyToID("_BharatKitGlow");

        sealed class Patch { public GameObject go; public MeshRenderer mr; public Bounds bounds; public bool near; public int tris; }

        readonly List<Patch> patches = new List<Patch>();
        readonly List<SceneryPerson> villagers = new List<SceneryPerson>();
        Material material;
        Texture2D atlas;
        bool ownsMaterial;
        int cullTick;
        Vector3 lastCull = new Vector3(1e9f, 0, 0);

        // ------------------------------------------------------------------ public entry points

        /// <summary>
        /// Build the scenery of an exported route (Resources/Routes/&lt;id&gt;.json).
        /// density: web sceneryDensity (0.3–1; below 0 = QualityTier.SceneryDensity). richScenery false = Classic only.
        /// </summary>
        public void Build(string id, float density = -1f, bool richScenery = true)
        {
            var asset = Resources.Load<TextAsset>("Routes/" + id);
            if (asset == null)
            {
                Debug.LogError("[scenery] route not found: Routes/" + id);
                return;
            }
            routeId = id;
            BuildFromJson(asset.text, density, richScenery);
        }

        /// <summary>Old call kept so existing scenes compile: needs `routeId` set on the component.</summary>
        public void Build(Route route, string biome, StationConfig[] stations = null, float density = -1f)
        {
            if (string.IsNullOrEmpty(routeId))
            {
                Debug.LogWarning("[scenery] SceneryBuilder.Build(route, biome, …) is the old call: use Build(routeId, density, rich). Nothing built.");
                return;
            }
            Build(routeId, density, rich);
        }

        public void BuildFromJson(string routeJson, float density = -1f, bool richScenery = true)
        {
            float t0 = Time.realtimeSinceStartup;
            Clear();
            rich = richScenery;
            if (density < 0) density = QualityTier.SceneryDensity;
            World = new SceneryWorld(routeJson);
            ClassicScenery classic = World.GenerateClassic();
            // The web's newest vegetation is heavy (verge grass, branching trees): by tier. Low keeps the earlier light
            // trees and has no verge, litter or last tree pass; Medium and High take a share of the verge tufts.
            Tier tier = QualityTier.Current;
            var options = tier == Tier.Low ? new RichOptions { verge = 0, litter = false, lastTreePass = false }
                : new RichOptions { verge = tier == Tier.High ? 0.5 : 0.2, litter = true, lastTreePass = true };
            SceneryPlants.Simple = tier == Tier.Low;
            RichScenery richWorld;
            try { richWorld = rich ? World.BuildRich(classic, density, options) : null; }
            finally { SceneryPlants.Simple = false; }
            if (richWorld != null) villagers.AddRange(richWorld.people);

            EnsureMaterial();
            if (richWorld != null)
            {
                foreach (var p in richWorld.far) AddPatch(p.kit, "far", p.cx, p.cz, false);
                foreach (var p in richWorld.near) AddPatch(p.kit, "near", p.cx, p.cz, true);
            }
            foreach (var kv in BuildClassicKits(classic, richWorld != null ? richWorld.removed : null, density))
                AddPatch(kv.Value, "classic", (int)(kv.Key >> 32), (int)(uint)kv.Key, false);

            LastBuildMs = (Time.realtimeSinceStartup - t0) * 1000f;
            Debug.Log($"[scenery] {World.R.id}: {patches.Count} patches, {TotalTriangles} triangles, {villagers.Count} villagers, density {density:0.##}, {(rich ? "rich" : "classic")}, built in {LastBuildMs:0} ms");
            cullTick = 0;
            lastCull = new Vector3(1e9f, 0, 0);
            if (richWorld != null && System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-spots") >= 0) LogSpots(richWorld);
        }

        /// <summary>Self-test (-spots): where the first few of each kind of scenery stand, as s and lat for -view.</summary>
        private void LogSpots(RichScenery w)
        {
            var seen = new Dictionary<string, int>();
            void Log(string kind, double x, double z)
            {
                seen.TryGetValue(kind, out int n);
                if (n >= 3) return;
                seen[kind] = n + 1;
                double best = 1e18, bs = 0, bl = 0;
                for (double s = 0; s <= World.route.length; s += 2)
                {
                    World.route.SampleAt(s, out var q);
                    double dx = x - q.x, dz = z - q.z, d = dx * dx + dz * dz;
                    if (d < best) { best = d; bs = s; bl = dx * q.lx + dz * q.lz; }
                }
                Debug.Log($"[spot] {kind} s={bs:0} lat={bl:0.0}");
            }
            foreach (var s in w.spots) if (s.kind != null) Log(s.kind, s.x, s.z);
            foreach (var p in w.people) Log("person top " + p.top + (p.anim == 0 ? "" : " anim " + p.anim), p.x, p.z);
        }

        /// <summary>Switch patches on/off by distance from the camera (Unity world position). Cheap: every 10th call.</summary>
        public void Cull(Vector3 cameraPosition)
        {
            bool jumped = (cameraPosition - lastCull).sqrMagnitude > 150f * 150f;
            if (cullTick++ % 10 != 0 && !jumped) return;
            lastCull = cameraPosition;
            float far = viewDistance > 0 ? viewDistance : QualityTier.ViewDistance;
            float near = detailViewDistance > 0 ? detailViewDistance : DetailDistanceForTier();
            float far2 = far * far, near2 = near * near;
            for (int i = 0; i < patches.Count; i++)
            {
                Patch p = patches[i];
                bool on = p.bounds.SqrDistance(cameraPosition) < (p.near ? near2 : far2);
                if (p.mr.enabled != on) p.mr.enabled = on;
            }
        }

        /// <summary>Old call: cull around the point of the line at cameraS.</summary>
        public void CullCells(float cameraS)
        {
            if (World == null) return;
            World.Place(cameraS, 0, out double x, out double z, out _);
            Cull(new Vector3((float)x, (float)World.route.HeightAt(cameraS), (float)-z));
        }

        /// <summary>Night windows and shop boards: web kitGlow = 1.4 × lamps × night (0 by day).</summary>
        public static void SetNightGlow(float lamps, float night) { Shader.SetGlobalFloat(GlowId, 1.4f * lamps * night); }

        static readonly int WindId = Shader.PropertyToID("_BharatKitWind");
        void Update() { Shader.SetGlobalFloat(WindId, Mathf.Repeat(Time.time, 3600f)); } // web kitWind: leaves sway (TR5)

        /// <summary>Hook for Atmosphere.Changed.</summary>
        public void OnEnvironment(EnvironmentState e) { SetNightGlow((float)e.lamps, (float)e.night); }

        /// <summary>Draw calls and triangles of the patches switched on right now (before frustum culling).</summary>
        public void VisibleCost(out int drawCalls, out int triangles)
        {
            drawCalls = 0;
            triangles = 0;
            for (int i = 0; i < patches.Count; i++)
                if (patches[i].mr.enabled) { drawCalls++; triangles += patches[i].tris; }
        }

        static float DetailDistanceForTier()
        {
            float d = QualityTier.SceneryDensity; // web presets: detailDistance 280 / 450 / 650 / 900
            return d <= 0.35f ? 280f : d <= 0.65f ? 650f : 900f;
        }

        // ------------------------------------------------------------------ meshes

        void AddPatch(Kit kit, string layer, int cx, int cz, bool near)
        {
            if (kit.count == 0) return;
            Mesh mesh = ToMesh(kit, $"Scenery {layer} {cx},{cz}", out int tris);
            var go = new GameObject(mesh.name);
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = material;
            // houses, trees, walls (far + classic layers) cast the sun's shadow; the near layer (bushes, grass,
            // small props by the line) does not. URP only draws casters inside the shadow distance (0 on Low).
            mr.shadowCastingMode = near ? UnityEngine.Rendering.ShadowCastingMode.Off : UnityEngine.Rendering.ShadowCastingMode.On;
            mr.receiveShadows = true;
            mr.lightProbeUsage = UnityEngine.Rendering.LightProbeUsage.Off;
            mr.reflectionProbeUsage = UnityEngine.Rendering.ReflectionProbeUsage.Off;
            patches.Add(new Patch { go = go, mr = mr, bounds = mesh.bounds, near = near, tris = tris });
            TotalTriangles += tris;
        }

        /// <summary>One Kit → one Unity mesh (web z negated; winding reversed; quads become two triangles).</summary>
        public static Mesh ToMesh(Kit kit, string name, out int triangles)
        {
            int n = kit.count;
            var v = new Vector3[n];
            var nor = new Vector3[n];
            var uv = new Vector3[n];
            var col = new Color32[n];
            float[] P = kit.pos, N = kit.nor, U = kit.uvt;
            byte[] C = kit.col;
            for (int i = 0, j = 0, c = 0; i < n; i++, j += 3, c += 4)
            {
                v[i] = new Vector3(P[j], P[j + 1], -P[j + 2]);
                nor[i] = new Vector3(N[j], N[j + 1], -N[j + 2]);
                uv[i] = new Vector3(U[j], U[j + 1], U[j + 2]);
                col[i] = new Color32(C[c], C[c + 1], C[c + 2], 255);
            }
            int count = 0;
            for (int p = 0; p < kit.primCount; p++) count += kit.prims[p] == 4 ? 6 : 3;
            var idx = new int[count];
            for (int p = 0, b = 0, k = 0; p < kit.primCount; p++)
            {
                idx[k++] = b; idx[k++] = b + 2; idx[k++] = b + 1; // reversed: Unity's front is clockwise
                if (kit.prims[p] == 4)
                {
                    idx[k++] = b; idx[k++] = b + 3; idx[k++] = b + 2;
                    b += 4;
                }
                else b += 3;
            }
            triangles = count / 3;
            var mesh = new Mesh { name = name };
            mesh.indexFormat = n > 65535 ? UnityEngine.Rendering.IndexFormat.UInt32 : UnityEngine.Rendering.IndexFormat.UInt16;
            mesh.SetVertices(v);
            mesh.SetNormals(nor);
            mesh.SetColors(col);
            mesh.SetUVs(0, uv);
            mesh.SetTriangles(idx, 0, false);
            mesh.RecalculateBounds();
            mesh.UploadMeshData(true);
            return mesh;
        }

        void EnsureMaterial()
        {
            if (sceneryMaterial != null) { material = sceneryMaterial; return; }
            if (atlas == null) atlas = SceneryAtlas.Build(World.RegionalScript, regionalSignText);
            if (material == null)
            {
                Shader shader = Resources.Load<Shader>("BharatRailScenery");
                if (shader == null || !shader.isSupported)
                {
                    Debug.LogWarning("[scenery] BharatRail/Scenery shader missing or unsupported: plain vertex colours (no textures, no lighting).");
                    shader = Shader.Find("Sprites/Default");
                }
                material = new Material(shader) { name = "SceneryKit" };
                ownsMaterial = true;
            }
            material.mainTexture = atlas;
        }

        void Clear()
        {
            foreach (var p in patches)
            {
                var mf = p.go.GetComponent<MeshFilter>();
                if (mf != null && mf.sharedMesh != null) Destroy(mf.sharedMesh);
                Destroy(p.go);
            }
            patches.Clear();
            villagers.Clear();
            TotalTriangles = 0;
            if (atlas != null) { Destroy(atlas); atlas = null; }   // the regional script may differ on the next route
        }

        void OnDestroy()
        {
            Clear();
            if (ownsMaterial && material != null) Destroy(material);
        }

        // ------------------------------------------------------------------ classic scenery (Scenery.jsx)
        // The web draws these as instanced meshes; here they are merged into one mesh per 600 m patch with the
        // same material (plain tile; box houses use the window tile, which is the web facade drawing).

        static readonly Dictionary<long, string> TintCache = new Dictionary<long, string>();

        /// <summary>instance colour × vertex colour, as three.js multiplies them (in linear light).</summary>
        static string Tint(string baseHex, string tintHex)
        {
            if (tintHex == null || tintHex == "#ffffff") return baseHex;
            int a = Kit.ParseHex(baseHex), b = Kit.ParseHex(tintHex);
            long key = ((long)a << 24) | (uint)b;
            if (!TintCache.TryGetValue(key, out string hex))
            {
                int r = Mul((a >> 16) & 255, (b >> 16) & 255), g = Mul((a >> 8) & 255, (b >> 8) & 255), bl = Mul(a & 255, b & 255);
                TintCache[key] = hex = "#" + ((r << 16) | (g << 8) | bl).ToString("x6");
            }
            return hex;
        }

        static int Mul(int a, int b)
        {
            float la = Mathf.GammaToLinearSpace(a / 255f), lb = Mathf.GammaToLinearSpace(b / 255f);
            return Mathf.Clamp(Mathf.RoundToInt(Mathf.LinearToGammaSpace(la * lb) * 255f), 0, 255);
        }

        Dictionary<long, Kit> BuildClassicKits(ClassicScenery c, HashSet<ClassicItem> removed, float density)
        {
            var kits = new Dictionary<long, Kit>();
            Kit At(ClassicItem it)
            {
                int cx = Mathf.FloorToInt((float)(it.x / CELL)), cz = Mathf.FloorToInt((float)(it.z / CELL));
                long key = ((long)cx << 32) | (uint)cz;
                if (!kits.TryGetValue(key, out Kit k)) kits[key] = k = new Kit();
                k.seed = 0.5;
                k.Place(it.x, it.y, it.z, it.hasYaw ? it.yaw : 0);
                return k;
            }
            bool Keep(ClassicItem it) => (!it.hasR || it.r < density) && (removed == null || !removed.Contains(it));

            foreach (var it in c.fields)
                if (Keep(it)) At(it).Box(-it.sx / 2, it.sx / 2, -it.sy / 2, it.sy / 2, -it.sz / 2, it.sz / 2, it.color);
            string water = World.biome.water;
            foreach (var it in c.ponds)
                if (Keep(it)) At(it).Shape("cyl:10", 0, 0, 0, it.sx, 0.1, it.sz, water);
            foreach (var it in c.roundTrees)
            {
                if (!Keep(it)) continue;
                Kit k = At(it);
                double s = it.sx, h = it.sy;
                k.Cyl(0, 0, 0, 0.35 * s, 0.22 * s, 3.2 * h, Tint("#5b4633", it.color), 6);
                k.Shape("ico", 0, 4.6 * h, 0, 2.6 * s, 2.6 * 0.8 * h, 2.6 * s, Tint("#4d7a32", it.color));
                k.Shape("ico", 1.4 * s, 5.2 * h, 0.6 * s, 1.9 * s, 1.9 * 0.8 * h, 1.9 * s, Tint("#5a8a3a", it.color));
                k.Shape("ico", -1.2 * s, 5.0 * h, -0.9 * s, 1.8 * s, 1.8 * 0.8 * h, 1.8 * s, Tint("#44702c", it.color));
            }
            foreach (var it in c.tallTrees)
            {
                if (!Keep(it)) continue;
                Kit k = At(it);
                double s = it.sx, h = it.sy;
                k.Cyl(0, 0, 0, 0.25 * s, 0.12 * s, 9 * h, Tint("#cfc4b0", it.color), 5);
                k.Shape("ico", 0, 9.5 * h, 0, 1.7 * s, 1.7 * 1.9 * h, 1.7 * s, Tint("#6b8b4a", it.color));
                k.Shape("ico", 0.6 * s, 7.6 * h, 0.3 * s, 1.2 * s, 1.2 * 1.5 * h, 1.2 * s, Tint("#7a9a55", it.color));
            }
            foreach (var it in c.palms)
            {
                if (!Keep(it)) continue;
                Kit k = At(it);
                double s = it.sx, h = it.sy, lean = 0;
                string trunk = Tint("#8a7a62", it.color);
                for (int seg = 0; seg < 5; seg++)
                {
                    lean = 0.18 * seg * seg;
                    double y0 = seg * 11.0 / 5;
                    // joined pieces (the web's stand side by side with gaps between them)
                    double next = 0.18 * Math.Min(4, seg + 1) * Math.Min(4, seg + 1);
                    k.Rod(lean * s, y0 * h, 0, next * s, (y0 + 11.0 / 5 + 0.05) * h, 0, (0.4 - seg * 0.02) * s, trunk);
                }
                for (int f = 0; f < 8; f++)
                {
                    k.Push(lean * s, 11 * h, 0, f / 8.0 * Mathf.PI * 2, 0, -0.45);
                    k.Box(0, 4.2 * s, -0.03, 0.03, -0.375 * s, 0.375 * s, Tint(f % 2 != 0 ? "#4f7f2e" : "#5d8d36", it.color), faces: "xXyYzZ");
                    k.Pop();
                }
                k.Shape("ico", lean * s, 10.7 * h, 0, 0.55 * s, 0.55 * h, 0.55 * s, Tint("#6e5a2e", it.color));
            }
            foreach (var it in c.rocks)
                if (Keep(it)) At(it).Shape("ico", 0, 0, 0, it.sx, it.sy, it.sz, it.color);
            foreach (var it in c.buildings)
                if (Keep(it)) At(it).Box(-it.sx / 2, it.sx / 2, -it.sy / 2, it.sy / 2, -it.sz / 2, it.sz / 2, it.color, tile: SceneryTile.WIN, top: SceneryTile.PLAIN, tw: 4, th: 3);
            foreach (var it in c.tanks)
                if (Keep(it) && (it.building == null || Keep(it.building))) // no tank in the air over a thinned-out house
                    At(it).Cyl(0, -0.75, 0, 0.75, 0.75, 0.75, "#1c1c1c", 10);
            foreach (var it in c.kmPosts)
                if (!rich && Keep(it)) // Rich scenery: World/LinesideBoards.cs draws the km posts
                    At(it).Box(-it.sx / 2, it.sx / 2, -it.sy / 2, it.sy / 2, -it.sz / 2, it.sz / 2, "#f4f1e8");
            return kits;
        }
    }
}
