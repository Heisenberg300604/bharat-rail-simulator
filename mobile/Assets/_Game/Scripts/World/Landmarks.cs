// Landmarks — the route's famous sights seen from the line, as original low-poly procedural models.
// Port of web/src/game/components/Environment/Landmarks.jsx (MODELS + buildLandmarks): a Taj-like mausoleum,
// a red sandstone fort, a white church, a riverside temple, a gopuram, a lighthouse and a ghat rock pinnacle.
// One merged mesh per landmark (so each is culled on its own), all sharing one palette material = 1 draw call
// per landmark in view.
//
// NOTE: none of the 104 exported Bharat Network routes has a `landmarks` entry today (the classic web routes
// have them), so on the network this builds nothing. RouteJson has no `landmarks` field yet, so the entries are
// read from the route's JSON text here.
// Not ported: waterfalls (animated texture), fishing boats (need the terrain's water test) and the lighthouse's
// night glow. The pinnacle's seeded stretch uses the web PRNG (seed 512) but the web also draws boat positions
// from the same stream, so a pinnacle listed after a `boats` entry would differ slightly in shape.
//
// Placement (web): at route (s, lat), on the ground (terrain.groundY(s, lat) - 0.2; pinnacle - 8), turned so
// that local -z points at the track, scaled by `scale`. The model frame is the station frame (x along the
// track, z to the right) for lat >= 0 and that frame turned half a turn for lat < 0.

using System;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    [Serializable]
    public class LandmarksFile { public LandmarkJson[] landmarks; }

    [Serializable]
    public class LandmarkJson
    {
        public string type;   // taj, fort, church, temple, gopuram, lighthouse, pinnacle (waterfall, boats: not drawn)
        public float s;
        public float lat;
        public float scale = 1f;
    }

    public class Landmarks : MonoBehaviour
    {
        public Material baseMaterial;          // only its shader is used
        public float maxDrawDistance = 6000f;  // landmarks are big and meant to be seen from afar

        private const int Marble = 0xf2eee4, Sandstone = 0xa64b37;

        private readonly List<GameObject> built = new List<GameObject>();
        private readonly List<Bounds> bounds = new List<Bounds>();
        private readonly List<UnityEngine.Object> owned = new List<UnityEngine.Object>();
        private float cullTimer;

        /// <summary>
        /// Builds the landmarks of route `r`. groundY(s, lat) = terrain height there (web terrain.groundY); null =
        /// the track's own height. routeJsonText: the route JSON if the caller has it, else loaded from Resources.
        /// </summary>
        public void Build(Route route, RouteJson r, Func<float, float, float> groundY = null, string routeJsonText = null)
        {
            Clear();
            if (route == null || r == null) return;
            if (routeJsonText == null && !string.IsNullOrEmpty(r.id))
            {
                var asset = Resources.Load<TextAsset>(RouteLoader.ResourcesFolder + "/" + r.id);
                if (asset != null) { routeJsonText = asset.text; Resources.UnloadAsset(asset); }
            }
            if (string.IsNullOrEmpty(routeJsonText)) return;
            LandmarksFile file;
            try { file = JsonUtility.FromJson<LandmarksFile>(routeJsonText); }
            catch (Exception) { return; }
            if (file == null || file.landmarks == null || file.landmarks.Length == 0) return;
            Build(route, file.landmarks, groundY);
        }

        public void Build(Route route, LandmarkJson[] landmarks, Func<float, float, float> groundY = null)
        {
            Clear();
            if (route == null || landmarks == null) return;
            var rand = StationPlan.SeededRandom(512);
            var colors = new Dictionary<int, int>();
            var pending = new List<KeyValuePair<Mesh, StationMeshBuilder.Group>>();
            Shader shader = baseMaterial != null ? baseMaterial.shader : null;
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Simple Lit");
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Lit");
            if (shader == null) shader = Shader.Find("Standard");
            var mat = new Material(shader) { name = "Landmarks" };
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", 0f);
            owned.Add(mat);

            foreach (var lm in landmarks)
            {
                if (lm == null) continue;
                var b = new StationMeshBuilder { recordShapes = false };
                if (!BuildModel(b, lm.type, rand)) continue;
                var g = b.FindGroup("body");
                if (g == null || g.triangles.Count == 0) continue;

                SampleResult pose = route.Sample(Mathf.Clamp(lm.s, 0f, route.length));
                float ground = groundY != null ? groundY(lm.s, lm.lat) : pose.y;
                float y = lm.type == "pinnacle" ? ground - 8f : ground - 0.2f;
                Vector3 pos = RouteSpace.At(pose, lm.lat, 0f);
                pos.y = y;
                Quaternion rot = RouteSpace.Rotation(pose);
                if (lm.lat < 0f) rot *= Quaternion.Euler(0f, 180f, 0f);
                float sc = lm.scale > 0f ? lm.scale : 1f;

                var mesh = new Mesh { name = "Landmark_" + lm.type };
                if (g.positions.Count > 65000) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
                var verts = new List<Vector3>(g.positions.Count);
                var normals = new List<Vector3>(g.positions.Count);
                for (int i = 0; i < g.positions.Count; i++)
                {
                    Vector3 p = g.positions[i], nm = g.normals[i];
                    verts.Add(new Vector3(p.z, p.y, p.x));     // web (x, y, z) -> Unity local (z, y, x)
                    normals.Add(new Vector3(nm.z, nm.y, nm.x));
                }
                var tris = new List<int>(g.triangles.Count);
                for (int i = 0; i < g.triangles.Count; i += 3) { tris.Add(g.triangles[i]); tris.Add(g.triangles[i + 2]); tris.Add(g.triangles[i + 1]); }
                mesh.SetVertices(verts);
                mesh.SetNormals(normals);
                mesh.SetTriangles(tris, 0, false);
                foreach (int c in g.colors) if (!colors.ContainsKey(c)) colors[c] = colors.Count;
                pending.Add(new KeyValuePair<Mesh, StationMeshBuilder.Group>(mesh, g));
                owned.Add(mesh);

                var go = new GameObject("Landmark_" + lm.type);
                go.transform.SetParent(transform, false);
                go.transform.SetPositionAndRotation(pos, rot);
                go.transform.localScale = new Vector3(sc, sc, sc);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = mat;
                mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On; // web Landmarks.jsx castShadow receiveShadow
                built.Add(go);
            }
            if (built.Count == 0) return;

            // one texel per colour (the web uses vertex colours)
            int n = Mathf.Max(1, colors.Count);
            var tex = new Texture2D(n, 1, TextureFormat.RGBA32, false) { name = "LandmarkPalette", filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp };
            var px = new Color32[n];
            foreach (var kv in colors) px[kv.Value] = new Color32((byte)((kv.Key >> 16) & 255), (byte)((kv.Key >> 8) & 255), (byte)(kv.Key & 255), 255);
            tex.SetPixels32(px);
            tex.Apply(false, true);
            owned.Add(tex);
            mat.mainTexture = tex;
            for (int k = 0; k < pending.Count; k++)
            {
                var g = pending[k].Value;
                var uvs = new List<Vector2>(g.colors.Count);
                foreach (int c in g.colors) uvs.Add(new Vector2((colors[c] + 0.5f) / n, 0.5f));
                pending[k].Key.SetUVs(0, uvs);
                pending[k].Key.RecalculateBounds();
                pending[k].Key.UploadMeshData(true);
                bounds.Add(built[k].GetComponent<MeshRenderer>().bounds);
            }
        }

        public void Clear()
        {
            foreach (var go in built) if (go != null) Destroy(go);
            built.Clear();
            bounds.Clear();
            foreach (var o in owned) if (o != null) Destroy(o);
            owned.Clear();
        }

        private void OnDestroy() => Clear();

        private void Update()
        {
            cullTimer -= Time.unscaledDeltaTime;
            if (cullTimer > 0f || built.Count == 0) return;
            cullTimer = 0.5f;
            var cam = Camera.main;
            if (cam != null) Cull(cam.transform.position);
        }

        /// <summary>Shows the landmarks within maxDrawDistance of the camera (called twice a second from Update).</summary>
        public void Cull(Vector3 cameraPosition)
        {
            float max2 = maxDrawDistance * maxDrawDistance;
            for (int i = 0; i < built.Count && i < bounds.Count; i++)
            {
                if (built[i] == null) continue;
                bool visible = bounds[i].SqrDistance(cameraPosition) < max2;
                if (built[i].activeSelf != visible) built[i].SetActive(visible);
            }
        }

        // ------------------------------------------------------------------------------------------ models (web MODELS)

        private static void Dome(StationMeshBuilder b, double r, double y, double x, double z, int color, double squash = 1.15)
        {
            b.Sphere(r, 16, 10, 0, Math.PI * 0.62, x, y, z, color, squash);
            b.Cyl(r * 0.08, r * 0.9, x, y + r * squash + r * 0.3, z, 0xd7b25a, 6);
        }

        /// <summary>Adds the model `type` to the builder in its own frame. False = not a drawn landmark type.</summary>
        public static bool BuildModel(StationMeshBuilder b, string type, Func<double> rand)
        {
            switch (type)
            {
                case "taj":
                {
                    b.Box(-48, 48, 0, 6, -48, 48, Marble);
                    b.Cyl(31, 26, 0, 19, 0, Marble, 8);
                    b.Box(-9, 9, 8, 31, -31.5, -29, 0xe3ddd0); // iwan facing the river side
                    b.Cyl(12.5, 8, 0, 36, 0, Marble, 16);
                    Dome(b, 14.5, 40, 0, 0, Marble, 1.3);
                    foreach (var q in new[] { new[] { -17.0, -17 }, new[] { 17.0, -17 }, new[] { -17.0, 17 }, new[] { 17.0, 17 } })
                    {
                        b.Cyl(4, 5, q[0], 34.5, q[1], Marble, 8);
                        Dome(b, 4.2, 37, q[0], q[1], Marble);
                    }
                    foreach (var q in new[] { new[] { -44.0, -44 }, new[] { 44.0, -44 }, new[] { -44.0, 44 }, new[] { 44.0, 44 } })
                    {
                        b.Cyl(0, 40, q[0], 26, q[1], Marble, 10, 'y', 2.6, 1.9);
                        b.Cyl(3.1, 0.6, q[0], 34, q[1], 0xe6e0d2, 10);
                        Dome(b, 2.4, 46, q[0], q[1], Marble);
                    }
                    foreach (double x in new[] { -95.0, 95 })
                    {
                        b.Box(x - 28, x + 28, 0, 13, -12, 12, Sandstone);
                        foreach (double dx in new[] { -14.0, 0, 14 }) Dome(b, dx == 0 ? 6 : 4.5, 13, x + dx, 0, Marble);
                    }
                    return true;
                }
                case "fort":
                {
                    for (double x = -300; x <= 300; x += 75)
                    {
                        b.Box(x - 37.5, x + 37.5, 0, 20, -5, 5, Sandstone);
                        b.Box(x - 37.5, x + 37.5, 20, 22, -5.5, 5.5, 0x8f3f2e);
                        b.Cyl(9, 25, x - 37.5, 12.5, 0, 0x9d4532, 12);
                    }
                    b.Box(-14, 14, 0, 30, -9, 9, 0xb05540); // gate
                    foreach (double x in new[] { -14.0, 14 }) b.Cyl(6, 34, x, 17, -2, 0xa64b37, 8);
                    foreach (var q in new[] { new[] { -120.0, 60 }, new[] { 40.0, 70 }, new[] { 160.0, 55 } })
                    {
                        b.Box(q[0] - 20, q[0] + 20, 0, 26, q[1] - 15, q[1] + 15, Marble);
                        Dome(b, 7, 26, q[0], q[1], Marble);
                    }
                    return true;
                }
                case "church":
                {
                    const int w = 0xf6f4ee;
                    b.Box(-14, 14, 0, 24, -2, 2, w);       // facade
                    b.Box(-7, 7, 24, 30, -1.6, 1.6, w);    // gable
                    foreach (double x in new[] { -12.0, 12 })
                    {
                        b.Box(x - 4, x + 4, 0, 33, -3, 4, w); // towers
                        b.Box(x - 4.6, x + 4.6, 33, 34, -3.6, 4.6, 0xe2ddd2);
                        Dome(b, 3.2, 34, x, 0.5, w, 0.9);
                    }
                    b.Box(-10, 10, 0, 18, 2, 52, w);       // nave
                    foreach (double tilt in new[] { 0.42, -0.42 })
                        b.RotBox(12.5, 0.4, 50, tilt > 0 ? -4.6 : 4.6, 20.4, 27, 0, 0, tilt, 0xa4492f);
                    b.Box(-1, 1, 26, 33, -1.8, -1.6, 0xd2b057); // cross on the gable
                    b.Box(-2.6, 2.6, 30.6, 31.4, -1.8, -1.6, 0xd2b057);
                    return true;
                }
                case "temple":
                {
                    const int c = 0xefe3c5;
                    b.Box(-30, 30, 0, 3, -22, 22, 0xd9cba8);
                    b.Box(-22, 22, 3, 15, -15, 15, c);
                    b.Cyl(11, 9, 0, 19.5, 0, c, 12);
                    Dome(b, 11, 24, 0, 0, 0xf4ead2, 1.05);
                    foreach (var q in new[] { new[] { -18.0, -12 }, new[] { 18.0, -12 }, new[] { -18.0, 12 }, new[] { 18.0, 12 } })
                    {
                        b.Box(q[0] - 3, q[0] + 3, 15, 20, q[1] - 3, q[1] + 3, c);
                        Dome(b, 3, 20, q[0], q[1], 0xf4ead2);
                    }
                    b.Box(-30, 30, 0, 0.6, -40, -22, 0xcfc3a5); // ghat steps to the river
                    return true;
                }
                case "gopuram":
                {
                    const int tiers = 9;
                    double w = 32, d = 18, y;
                    b.Box(-w / 2, w / 2, 0, 12, -d / 2, d / 2, 0xd8c6a0);
                    y = 12;
                    int[] cols = { 0xe7c28a, 0xd79a6a, 0xe9d39a, 0xc98a5e, 0xefd8a6, 0xdba273, 0xe7c28a, 0xd79a6a, 0xefd8a6 };
                    for (int k = 0; k < tiers; k++)
                    {
                        const double h = 4.2;
                        b.Box(-w / 2, w / 2, y, y + h, -d / 2, d / 2, cols[k]);
                        b.Box(-w / 2 - 0.4, w / 2 + 0.4, y + h - 0.5, y + h, -d / 2 - 0.4, d / 2 + 0.4, 0xf2e6c8);
                        y += h;
                        w *= 0.86;
                        d *= 0.84;
                    }
                    b.CylArc(w * 0.3, w * 0.55, d * 0.9, 12, 0, Math.PI, 0, y + d * 0.2, 0, 0, 0, Math.PI / 2, 0xd79a6a);
                    for (int k = -2; k <= 2; k++) b.Cyl(0.35, 2.2, k * w * 0.18, y + d * 0.55 + 1, 0, 0xd7b25a, 6);
                    b.Box(-90, 90, 0, 7, 10, 13, 0xe2d3b0); // temple walls around the gopuram
                    b.Box(-90, -87, 0, 7, 13, 160, 0xe2d3b0);
                    b.Box(87, 90, 0, 7, 13, 160, 0xe2d3b0);
                    return true;
                }
                case "lighthouse":
                {
                    for (int k = 0; k < 6; k++)
                        b.Cyl(0, 5, 0, 2.5 + k * 5, 0, k % 2 == 1 ? 0xc8322b : 0xf6f2ea, 14, 'y', 3.2 - k * 0.25, 3.2 - (k + 1) * 0.25);
                    b.Cyl(2.4, 3, 0, 31.5, 0, 0x2a3a40, 12);
                    b.Cone(2.6, 2.4, 12, 0, 34.2, 0, 0, 0x7b2a24);
                    b.Box(-6, 6, 0, 4, -8, 0, 0xf1ece0);
                    return true;
                }
                case "pinnacle":
                {
                    b.Icosahedron(1, 0, 55, 0, 22, 70, 18, 0x4f4a43, rand);
                    b.Icosahedron(0, 24, 18, 10, 30, 28, 26, 0x5d574e);
                    b.Icosahedron(0, -20, 10, -6, 34, 22, 30, 0x5a5a48);
                    return true;
                }
                default:
                    return false;
            }
        }
    }
}
