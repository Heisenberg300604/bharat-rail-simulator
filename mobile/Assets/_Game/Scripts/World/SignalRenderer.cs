// SignalRenderer — colour-light signals with live aspects. Port of web components/Environment/Signals.jsx.
// Indian four-aspect head, top to bottom: yellow (the upper lamp of double yellow), green, yellow, red.
// Automatic signals carry the white "A" marker plate, distant signals a "P" plate (SEM §7.1.12, §7.1.14).
// Posts stand for BOTH directions: the player's on the left of the up line (lat 3.8) facing back down the
// line, the opposite direction's right of the down line (lat -9.2) facing the other way. Where each post
// stands is TrackLayout.SignalPosts (golden-tested against the web).
//
// Draw calls: posts 1 per 600 m cell in view (web cellSize 600; palette material shared with the track),
// A/P plates 1, lamp faces 1, glows 1. Lamp faces and glows are two small dynamic meshes that are rewritten
// only when SignallingState.version changes (as the web does), from preallocated arrays: no per-frame garbage.
//
// Differences from the web, on purpose: thin round members use fewer sides (mast 8, hoods 8, ladder 4 instead
// of 12) to save triangles on phones; the glow does not fade with fog (no fog uniforms here yet).

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Simulation;
using BharatRailSim.Core;

namespace BharatRailSim.World
{
    public class SignalRenderer : MonoBehaviour
    {
        // Old prefab-based fields: unused, kept so the saved scene still binds.
        [Header("Prefabs")]
        public GameObject signalPostPrefab;

        [Header("Lamp Materials")]
        public Material lampRed;
        public Material lampYellow;
        public Material lampGreen;
        public Material lampOff;

        [Header("Placement")]
        public float lateralOffset = 3f;     // unused: every signal stands at its web lat
        public float postHeight = 7f;        // unused: web post geometry

        [Header("LOD")]
        public float cellSize = 600f;        // web ChunkedInstances cellSize
        public float viewDistance = 1000f;   // web quality.sceneryDistance (Medium)

        // web Signals.jsx
        private const float LampRadius = 0.085f;
        private const float GlowSize = 1.3f;
        private const float GlowDay = 0.45f, GlowNight = 1.5f;
        private const int SphereLon = 10, SphereLat = 8;

        private SignalPost[] posts = System.Array.Empty<SignalPost>();
        private readonly List<Cell> cells = new();
        private readonly List<Object> owned = new();
        private GameObject root;

        // lamps: 2 slots per post
        private Mesh faceMesh, glowMesh;
        private Vector3[] faceVerts, glowVerts;
        private Color32[] faceCols, glowCols;
        private Vector2[] glowSize;
        private Vector3[] sphere;            // unit-sphere template
        private Material faceMat, glowMat;
        private Signal[] byId;               // post id -> the run's signal (null: no live state, shows green)
        private SignallingState seenState;
        private Signal[] seenArray;
        private int seenVersion = -1;
        private bool dirty;
        private readonly LitLamp[] lit = new LitLamp[2];
        private static readonly Color32[] LampColor32 =
        {
            TrackMaterials.Hex(TrackLayout.LampColors[0]), TrackMaterials.Hex(TrackLayout.LampColors[1]), TrackMaterials.Hex(TrackLayout.LampColors[2]),
        };

        private LinesideModel model;

        private struct Cell
        {
            public GameObject go;
            public float from, to;
        }

        /// <summary>Every signal of the web route (both directions). Call UpdateLamps(state) each frame.</summary>
        public void Build(Route route, RouteJson r, bool rich = false)
        {
            // Rich scenery, Medium and High: the web's Blender post (signal-cls.glb), merged per cell like the plain one
            model = rich && QualityTier.Current != Tier.Low ? LinesideModel.Load("signal-cls") : null;
            BuildPosts(r == null || route == null ? System.Array.Empty<SignalPost>() : TrackLayout.SignalPosts(route, r));
        }

        /// <summary>
        /// Old entry point (the player's signals only, from the run's Signal objects). Kept so existing callers
        /// compile; prefer Build(route, routeJson), which also draws the opposite direction's signals.
        /// </summary>
        public void Build(Route route, Signal[] signals)
        {
            if (route == null || signals == null) { BuildPosts(System.Array.Empty<SignalPost>()); return; }
            int n = 0;
            foreach (var sg in signals) n = Mathf.Max(n, sg.id + 1);
            var list = new SignalPost[n];
            for (int i = 0; i < n; i++) list[i] = new SignalPost { id = -1, plate = "" };
            foreach (var sg in signals)
            {
                string plate = sg.rev ? "" : sg.kind == SignalKind.Auto ? "A" : sg.kind == SignalKind.Distant ? "P" : "";
                list[sg.id] = TrackLayout.SignalPostAt(route, sg.id, sg.s, sg.lat, sg.rev, plate);
            }
            BuildPosts(list);
        }

        public void Clear()
        {
            if (root != null) Destroy(root);
            root = null;
            cells.Clear();
            foreach (var o in owned)
                if (o != null) Destroy(o);
            owned.Clear();
            posts = System.Array.Empty<SignalPost>();
            faceMesh = glowMesh = null;
            byId = null;
            seenState = null;
            seenArray = null;
            seenVersion = -1;
        }

        private void OnDestroy() => Clear();

        private void BuildPosts(SignalPost[] list)
        {
            Clear();
            posts = list;
            if (posts.Length == 0) return;
            root = new GameObject("Signals");
            root.transform.SetParent(transform, false);

            // ── posts, merged per 600 m cell ──
            var builders = new SortedDictionary<int, TrackMeshBuilder>();
            var plates = new TrackMeshBuilder(1);
            bool anyPlate = false;
            var modelAt = new SortedDictionary<int, List<CombineInstance>>();
            foreach (var p in posts)
            {
                if (p.id < 0) continue;
                int ci = Mathf.FloorToInt(p.s / Mathf.Max(50f, cellSize));
                if (model != null)
                {
                    if (!modelAt.TryGetValue(ci, out var copies)) modelAt[ci] = copies = new List<CombineInstance>();
                    copies.Add(new CombineInstance { mesh = model.mesh, transform = LinesideModel.Matrix(p.x, p.y, p.z, p.yaw) });
                }
                else
                {
                    if (!builders.TryGetValue(ci, out var mb)) builders[ci] = mb = new TrackMeshBuilder(1);
                    AddPost(mb, TrackFrame.FromWeb(p.x, p.y, p.z, p.yaw));
                }
                if (!string.IsNullOrEmpty(p.plate))
                {
                    AddPlate(plates, TrackFrame.FromWeb(p.px, p.py, p.pz, p.yaw), p.plate == "A" ? 0 : 1);
                    anyPlate = true;
                }
            }
            foreach (var kv in builders)
            {
                var mesh = kv.Value.ToMesh($"SignalPosts_{kv.Key}");
                owned.Add(mesh);
                var go = NewRenderer($"SignalCell_{kv.Key}", mesh, TrackMaterials.Palette);
                float size = Mathf.Max(50f, cellSize);
                cells.Add(new Cell { go = go, from = kv.Key * size, to = (kv.Key + 1) * size });
            }
            foreach (var kv in modelAt)
            {
                var mesh = new Mesh { name = $"SignalPosts_{kv.Key}", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                mesh.CombineMeshes(kv.Value.ToArray(), true, true);
                owned.Add(mesh);
                float size = Mathf.Max(50f, cellSize);
                cells.Add(new Cell { go = NewRenderer($"SignalCell_{kv.Key}", mesh, model.material), from = kv.Key * size, to = (kv.Key + 1) * size });
            }
            if (anyPlate)
            {
                Texture2D tex = TrackSignArt.MakePlateAtlas();
                owned.Add(tex);
                var mat = TrackMaterials.NewLit("SignalPlates", tex, Color.white);
                owned.Add(mat);
                var mesh = plates.ToMesh("SignalPlates");
                owned.Add(mesh);
                NewRenderer("Plates", mesh, mat);
            }

            BuildLampMeshes();
            dirty = true;
        }

        private GameObject NewRenderer(string name, Mesh mesh, Material mat)
        {
            var go = new GameObject(name);
            go.transform.SetParent(root.transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return go;
        }

        /// <summary>web buildSignalPost(): local +x faces the approaching train.</summary>
        private static void AddPost(TrackMeshBuilder b, in TrackFrame f)
        {
            Vector2 baseUv = TrackMaterials.Uv(TrackColor.SignalBase);
            Vector2 mast = TrackMaterials.Uv(TrackColor.SignalMast);
            Vector2 black = TrackMaterials.Uv(TrackColor.SignalBlack);
            Vector2 hood = TrackMaterials.Uv(TrackColor.SignalHood);
            Vector2 ladder = TrackMaterials.Uv(TrackColor.SignalLadder);
            b.BoxExt(0, f, -0.4f, 0.4f, 0f, 0.6f, -0.4f, 0.4f, baseUv);                                   // concrete base
            b.Cylinder(0, f.P(0f, 2.9f, 0f), f.ay, f.ax, f.az, 0.1f, 4.8f, 8, mast);                      // mast
            b.Cylinder(0, f.P(0.12f, 4.1f, 0f), f.ax, f.ay, f.az, 0.45f, 0.08f, 12, black);               // target board
            b.BoxExt(0, f, 0.08f, 0.16f, 3.2f, 5.0f, -0.35f, 0.35f, black);
            b.Cylinder(0, f.P(0.18f, TrackLayout.LampTopYellow, 0f), f.ax, f.ay, f.az, 0.1f, 0.15f, 8, hood); // hoods
            b.Cylinder(0, f.P(0.18f, TrackLayout.LampGreen, 0f), f.ax, f.ay, f.az, 0.1f, 0.15f, 8, hood);
            b.Cylinder(0, f.P(0.18f, TrackLayout.LampYellow, 0f), f.ax, f.ay, f.az, 0.1f, 0.15f, 8, hood);
            b.Cylinder(0, f.P(0.18f, TrackLayout.LampRed, 0f), f.ax, f.ay, f.az, 0.1f, 0.15f, 8, hood);
            b.Cylinder(0, f.P(-0.25f, 2.8f, -0.18f), f.ay, f.ax, f.az, 0.015f, 4.6f, 4, ladder);          // ladder
            b.Cylinder(0, f.P(-0.25f, 2.8f, 0.18f), f.ay, f.ax, f.az, 0.015f, 4.6f, 4, ladder);
            for (int k = 0; k <= 10; k++)   // web: for (y = 0.8; y <= 4.8; y += 0.4)
                b.Cylinder(0, f.P(-0.25f, 0.8f + 0.4f * k, 0f), f.az, f.ax, f.ay, 0.012f, 0.36f, 4, ladder);
        }

        /// <summary>web plateGeo BoxGeometry(0.03, 0.34, 0.34): the letter on both big faces, readable from outside.</summary>
        private static void AddPlate(TrackMeshBuilder b, in TrackFrame f, int which)
        {
            float u0 = which * 0.5f, u1 = u0 + 0.5f;
            const float h = 0.17f, t = 0.015f;
            // +x face (towards the train): seen from +x, the web's +z is on the LEFT
            b.Quad(0, f.P(t, -h, h), f.P(t, -h, -h), f.P(t, h, -h), f.P(t, h, h), f.ax,
                new Vector2(u0, 0f), new Vector2(u1, 0f), new Vector2(u1, 1f), new Vector2(u0, 1f));
            // -x face
            b.Quad(0, f.P(-t, -h, -h), f.P(-t, -h, h), f.P(-t, h, h), f.P(-t, h, -h), -f.ax,
                new Vector2(u0, 0f), new Vector2(u1, 0f), new Vector2(u1, 1f), new Vector2(u0, 1f));
            // thin edges: the plate's black border
            var edge = new Vector2(u0 + 0.5f * (6f / 128f), 0.5f);
            b.Quad(0, f.P(-t, h, -h), f.P(-t, h, h), f.P(t, h, h), f.P(t, h, -h), f.ay, edge);
            b.Quad(0, f.P(-t, -h, -h), f.P(-t, -h, h), f.P(t, -h, h), f.P(t, -h, -h), -f.ay, edge);
            b.Quad(0, f.P(-t, -h, h), f.P(t, -h, h), f.P(t, h, h), f.P(-t, h, h), f.az, edge);
            b.Quad(0, f.P(-t, -h, -h), f.P(t, -h, -h), f.P(t, h, -h), f.P(-t, h, -h), -f.az, edge);
        }

        // ───────────────────────────────────────────────────────────── lamps

        private void BuildLampMeshes()
        {
            int slots = posts.Length * 2;

            // unit sphere template (web SphereGeometry(0.085, 10, 8))
            int ring = SphereLon + 1;
            sphere = new Vector3[ring * (SphereLat + 1)];
            for (int la = 0; la <= SphereLat; la++)
            {
                float phi = Mathf.PI * la / SphereLat;
                for (int lo = 0; lo <= SphereLon; lo++)
                {
                    float th = 2f * Mathf.PI * lo / SphereLon;
                    sphere[la * ring + lo] = new Vector3(Mathf.Sin(phi) * Mathf.Cos(th), Mathf.Cos(phi), Mathf.Sin(phi) * Mathf.Sin(th));
                }
            }
            int sv = sphere.Length;
            faceVerts = new Vector3[slots * sv];
            faceCols = new Color32[slots * sv];
            var tris = new int[slots * SphereLat * SphereLon * 6];
            int ti = 0;
            for (int s = 0; s < slots; s++)
            {
                int o = s * sv;
                for (int la = 0; la < SphereLat; la++)
                    for (int lo = 0; lo < SphereLon; lo++)
                    {
                        int a = o + la * ring + lo, b = a + 1, c = a + ring, d = c + 1;
                        // both windings are fine for an unlit, uncullled lamp; the shader draws both sides
                        tris[ti++] = a; tris[ti++] = b; tris[ti++] = c;
                        tris[ti++] = b; tris[ti++] = d; tris[ti++] = c;
                    }
            }
            Bounds bounds = PostBounds();
            faceMesh = new Mesh { name = "SignalLamps" };
            if (faceVerts.Length > 65000) faceMesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            faceMesh.MarkDynamic();
            faceMesh.SetVertices(faceVerts);
            faceMesh.SetColors(faceCols);
            faceMesh.SetTriangles(tris, 0, false);
            faceMesh.bounds = bounds;
            owned.Add(faceMesh);

            Shader lampShader = Resources.Load<Shader>("Shaders/SignalLamp");
            if (lampShader == null) lampShader = Shader.Find("Sprites/Default");   // built in, vertex-coloured, unlit
            if (lampShader != null)
            {
                faceMat = new Material(lampShader) { name = "SignalLamps" };
                owned.Add(faceMat);
                NewRenderer("Lamps", faceMesh, faceMat);
            }

            // glow sprites: 4 corners at the lamp centre, expanded towards the camera in the shader
            glowVerts = new Vector3[slots * 4];
            glowCols = new Color32[slots * 4];
            glowSize = new Vector2[slots * 4];
            var corner = new Vector2[slots * 4];
            var gt = new int[slots * 6];
            for (int s = 0; s < slots; s++)
            {
                int o = s * 4;
                corner[o] = new Vector2(0f, 0f); corner[o + 1] = new Vector2(1f, 0f);
                corner[o + 2] = new Vector2(1f, 1f); corner[o + 3] = new Vector2(0f, 1f);
                gt[s * 6] = o; gt[s * 6 + 1] = o + 1; gt[s * 6 + 2] = o + 2;
                gt[s * 6 + 3] = o; gt[s * 6 + 4] = o + 2; gt[s * 6 + 5] = o + 3;
            }
            Shader glowShader = Resources.Load<Shader>("Shaders/SignalGlow");
            if (glowShader != null)
            {
                glowMesh = new Mesh { name = "SignalGlows" };
                glowMesh.MarkDynamic();
                glowMesh.SetVertices(glowVerts);
                glowMesh.SetUVs(0, corner);
                glowMesh.SetUVs(1, glowSize);
                glowMesh.SetColors(glowCols);
                glowMesh.SetTriangles(gt, 0, false);
                glowMesh.bounds = bounds;
                owned.Add(glowMesh);
                glowMat = new Material(glowShader) { name = "SignalGlow" };
                glowMat.SetFloat("_Intensity", GlowDay);
                glowMat.SetFloat("_Halo", 1f);
                owned.Add(glowMat);
                NewRenderer("Glows", glowMesh, glowMat);
            }
        }

        private Bounds PostBounds()
        {
            bool any = false;
            var b = new Bounds();
            foreach (var p in posts)
            {
                if (p.id < 0) continue;
                var v = new Vector3(p.x, p.y + 2.5f, -p.z);
                if (!any) { b = new Bounds(v, Vector3.zero); any = true; }
                else b.Encapsulate(v);
            }
            b.Expand(12f);
            return b;
        }

        /// <summary>
        /// Night level 0..1 (web env.lamps) and fog/rain halo factor (web env.halo): glow brightness =
        /// lerp(0.45 day, 1.5 night). Signal lamps are visible by day too.
        /// </summary>
        public void SetLampLevel(float lamps01, float halo = 1f)
        {
            if (glowMat == null) return;
            glowMat.SetFloat("_Intensity", GlowDay + (GlowNight - GlowDay) * Mathf.Clamp01(lamps01));
            glowMat.SetFloat("_Halo", halo);
        }

        /// <summary>
        /// Light the lamps from the run's live signalling (GameState.signalling): both the player's signals
        /// (up) and the opposite direction's (down). Call every frame; it only does work when the state
        /// object or its version changed (web Signals.jsx useFrame).
        /// </summary>
        public void UpdateLamps(SignallingState st)
        {
            if (st == null || faceMesh == null) return;
            if (!dirty && ReferenceEquals(seenState, st) && seenVersion == st.version) return;
            if (!ReferenceEquals(seenState, st) || byId == null)
            {
                byId = new Signal[posts.Length];
                Index(st.up);
                Index(st.down);
            }
            seenState = st;
            seenArray = null;
            seenVersion = st.version;
            WriteLamps();
        }

        /// <summary>Old entry point: the given signals only (others show green). Rewrites the lamps when an aspect changed.</summary>
        public void UpdateLamps(Signal[] signalState)
        {
            if (signalState == null || faceMesh == null) return;
            if (!ReferenceEquals(seenArray, signalState) || byId == null)
            {
                byId = new Signal[posts.Length];
                foreach (var sg in signalState)
                    if (sg != null && sg.id >= 0 && sg.id < byId.Length) byId[sg.id] = sg;
                seenArray = signalState;
                seenState = null;
                dirty = true;
            }
            // no version here: compare a cheap hash of the aspects (same string constants -> same references)
            int h = 17;
            for (int i = 0; i < signalState.Length; i++)
                h = h * 31 + (signalState[i]?.aspect == null ? 0 : signalState[i].aspect.Length * 7 + signalState[i].aspect[0]);
            if (!dirty && h == seenVersion) return;
            seenVersion = h;
            WriteLamps();
        }

        private void Index(List<Signal> list)
        {
            if (list == null) return;
            for (int i = 0; i < list.Count; i++)
            {
                Signal sg = list[i];
                if (sg != null && sg.id >= 0 && sg.id < byId.Length) byId[sg.id] = sg;
            }
        }

        private void WriteLamps()
        {
            dirty = false;
            int sv = sphere.Length;
            for (int i = 0; i < posts.Length; i++)
            {
                SignalPost p = posts[i];
                int n = 0;
                if (p.id >= 0)
                {
                    Signal sg = byId != null ? byId[i] : null;
                    n = TrackLayout.LitLamps(sg != null ? sg.aspect : Aspect.GREEN, lit);
                }
                // local +x in the web world = (cos yaw, 0, -sin yaw); Unity z = -web z
                float c = Mathf.Cos(p.yaw), s = -Mathf.Sin(p.yaw);
                for (int slot = 0; slot < 2; slot++)
                {
                    int fo = (i * 2 + slot) * sv;
                    int go = (i * 2 + slot) * 4;
                    if (slot < n)
                    {
                        Color32 col = LampColor32[lit[slot].color];
                        var centre = new Vector3(p.x + c * TrackLayout.LampFaceX, p.y + lit[slot].y, -(p.z + s * TrackLayout.LampFaceX));
                        for (int v = 0; v < sv; v++)
                        {
                            faceVerts[fo + v] = centre + sphere[v] * LampRadius;
                            faceCols[fo + v] = col;
                        }
                        if (glowVerts != null)
                        {
                            var g = new Vector3(centre.x + c * 0.05f, centre.y, centre.z - s * 0.05f);
                            var size = new Vector2(GlowSize, 0f);
                            for (int v = 0; v < 4; v++) { glowVerts[go + v] = g; glowCols[go + v] = col; glowSize[go + v] = size; }
                        }
                    }
                    else
                    {
                        // an unlit slot: collapsed to a point (draws nothing)
                        var hidden = new Vector3(p.x, p.y, -p.z);
                        for (int v = 0; v < sv; v++) faceVerts[fo + v] = hidden;
                        if (glowVerts != null)
                            for (int v = 0; v < 4; v++) { glowVerts[go + v] = hidden; glowSize[go + v] = Vector2.zero; }
                    }
                }
            }
            faceMesh.SetVertices(faceVerts);
            faceMesh.SetColors(faceCols);
            if (glowMesh != null)
            {
                glowMesh.SetVertices(glowVerts);
                glowMesh.SetColors(glowCols);
                glowMesh.SetUVs(1, glowSize);
            }
        }

        /// <summary>Show only the post cells near the camera (web ChunkedInstances maxDistance = sceneryDistance).</summary>
        public void Cull(float cameraS) => CullByDistance(cameraS, viewDistance);

        /// <summary>Cull signal post cells by camera distance (lamps and glows always draw, as on the web).</summary>
        public void CullByDistance(float cameraS, float viewDistance)
        {
            for (int i = 0; i < cells.Count; i++)
            {
                Cell c = cells[i];
                bool visible = c.to > cameraS - viewDistance && c.from < cameraS + viewDistance;
                if (c.go.activeSelf != visible) c.go.SetActive(visible);
            }
        }
    }
}
