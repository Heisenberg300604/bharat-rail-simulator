// TrackBuilder — renders ballast, rails, overhead wires, sleepers and OHE masts along the route.
// Port of web TrackRoute.jsx / gameConfig TRACK.
//
// Vertical convention (same as the web game): sample.y is the GROUND / formation level at the track
// (TerrainGenerator keeps the formation flat at sample.y). From there:
//   ballast top 0.35, sleeper top 0.50, rail top 0.66 (railHeight 0.16 above the sleeper top).
// Rail-top height is exposed as TrackBuilder.RailTop; vehicles must sit at sample.y + RailTop.
//
// Every position goes through RouteSpace (route coordinates are right-handed web numbers; Unity is
// left-handed), and mesh winding is derived from outward hints, so nothing is mirrored or inside-out.
//
// Per chunk (200 m): 1 merged mesh with 3 submeshes (ballast, both rails, contact+messenger wires) =
// 3 draw calls, + sleepers (1 instanced draw) + OHE masts (1 instanced draw) = 5 draw calls per chunk.
// Chunks are distance-culled (CullChunks), so ~6 chunks = ~30 draw calls for the whole track.
//
// WHY RAILS WERE MISSING (old code): rails were 5 m instanced boxes 0.172 m tall CENTRED on sample.y,
// i.e. spanning y-0.086..y+0.086, while the sleepers (0.21 m tall, centred y-0.01) reached y+0.095 and
// are 2.75 m wide, so every rail was completely buried inside the sleepers. The boxes also left gaps on
// curves and the instancer allocated arrays every frame.

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public class TrackBuilder : MonoBehaviour
    {
        // ── Web numbers (web/src/game/config/gameConfig.js TRACK) ──
        public const float Gauge = 1.676f;          // Indian broad gauge, between rail inner faces ~ centre-to-centre in web
        public const float BallastTop = 0.35f;
        public const float SleeperTop = 0.50f;
        public const float RailHeight = 0.16f;
        /// <summary>Rail-top height above the track ground (sample.y). Vehicles run at sample.y + RailTop.</summary>
        public const float RailTop = SleeperTop + RailHeight; // 0.66
        public const float SleeperSpacingM = 0.7f;
        private const float SleeperThickness = 0.21f;       // asset mesh height
        private const float ContactWireHeight = RailTop + 5.5f;
        private const float MessengerHeight = ContactWireHeight + 1.2f;
        private const float MastLat = -3.6f;               // right of the line (platforms are on the left)
        private const float MastScaleX = 3.6f / 2.5f;      // stretch the 2.5 m arm of the asset to reach the track
        private const float MastScaleY = 6.4f / 5.5f;      // arm at ~6.4 m, just above the contact wire

        [Header("Meshes")]
        // The three mesh fields below are intentionally unused (kept so the saved scene still binds):
        // sleepers, masts and rails are all generated at runtime.
        public Mesh sleeperMesh;
        public Mesh oheMastMesh;
        public Mesh railMesh;

        [Header("Materials")]
        public Material sleeperMaterial;
        public Material railMaterial;
        public Material ballastMaterial;
        public Material oheMaterial;

        [Header("Spacing")]
        public float oheSpacing = 60f;         // metres between OHE masts

        [Header("LOD")]
        public float maxDrawDistance = 1000f;
        public float chunkLength = 200f;

        // Runtime
        private Route route;
        private readonly List<TrackChunk> chunks = new();
        private readonly List<Mesh> ownedMeshes = new();
        private Mesh runtimeSleeperMesh;
        private Mesh runtimeMastMesh;

        // Profiles (x = lateral from centre line, + = left; y = height above ground)
        private static readonly Vector2[] BallastProfile =
        {
            new(3.0f, 0f), new(1.85f, BallastTop), new(-1.85f, BallastTop), new(-3.0f, 0f),
        };

        private static Vector2[] WireProfile(float y) => new Vector2[]
        {
            new(0.015f, y + 0.015f), new(-0.015f, y + 0.015f), new(-0.015f, y - 0.015f),
            new(0.015f, y - 0.015f), new(0.015f, y + 0.015f),
        };

        /// <summary>60 kg/m rail section (foot 150 mm, web 17 mm, head 72 mm), centred on lateral c.</summary>
        private static Vector2[] RailProfile(float c)
        {
            float b = SleeperTop - 0.005f;         // foot bottom, just sunk into the sleeper top
            float foot = b + 0.03f;                // top of the foot
            float headBot = RailTop - 0.04f;       // underside of the head
            return new Vector2[]
            {
                new(c + 0.075f, b), new(c + 0.075f, foot), new(c + 0.0085f, foot + 0.01f),
                new(c + 0.0085f, headBot), new(c + 0.036f, headBot), new(c + 0.036f, RailTop),
                new(c - 0.036f, RailTop), new(c - 0.036f, headBot), new(c - 0.0085f, headBot),
                new(c - 0.0085f, foot + 0.01f), new(c - 0.075f, foot), new(c - 0.075f, b),
            };
        }

        public void Build(Route route)
        {
            this.route = route;
            Clear();
            if (route == null) return;

            EnsureMaterials();
            // Sleeper and mast meshes are always generated here (the saved prefab-folder assets are
            // ignored): the old assets were saved with inside-out triangle winding, and generating them
            // means no Setup Project re-run is needed.
            runtimeSleeperMesh = ProceduralMeshFactory.CreateSleeper(2.75f, SleeperThickness, 0.26f);
            runtimeMastMesh = ProceduralMeshFactory.CreateOHEMast(5.5f);
            ownedMeshes.Add(runtimeSleeperMesh);
            ownedMeshes.Add(runtimeMastMesh);

            int chunkCount = Mathf.CeilToInt(route.length / chunkLength);
            for (int i = 0; i < chunkCount; i++)
            {
                float startS = i * chunkLength;
                float endS = Mathf.Min((i + 1) * chunkLength, route.length);
                chunks.Add(BuildChunk(i, startS, endS));
            }
        }

        public void Clear()
        {
            foreach (var chunk in chunks)
                if (chunk.go != null) Destroy(chunk.go);
            chunks.Clear();
            foreach (var m in ownedMeshes)
                if (m != null) Destroy(m);
            ownedMeshes.Clear();
        }

        /// <summary>
        /// Cull track chunks by camera distance. Called each frame.
        /// </summary>
        public void CullChunks(float cameraS)
        {
            float behind = 100f;
            for (int i = 0; i < chunks.Count; i++)
            {
                var c = chunks[i];
                bool visible = c.endS > cameraS - behind && c.startS < cameraS + maxDrawDistance;
                if (c.go.activeSelf != visible) c.go.SetActive(visible);
            }
        }

        private void EnsureMaterials()
        {
            ballastMaterial = ballastMaterial != null ? ballastMaterial : Fallback("Ballast", new Color(0.5f, 0.45f, 0.4f));
            railMaterial = railMaterial != null ? railMaterial : Fallback("Rail", new Color(0.4f, 0.38f, 0.36f));
            sleeperMaterial = sleeperMaterial != null ? sleeperMaterial : Fallback("Sleeper", new Color(0.6f, 0.58f, 0.55f));
            oheMaterial = oheMaterial != null ? oheMaterial : Fallback("OHE", new Color(0.5f, 0.5f, 0.5f));
            sleeperMaterial.enableInstancing = true;
            oheMaterial.enableInstancing = true;
        }

        private static Material Fallback(string name, Color color)
        {
            var shader = Shader.Find("Universal Render Pipeline/Simple Lit")
                         ?? Shader.Find("Universal Render Pipeline/Lit")
                         ?? Shader.Find("Standard");
            return new Material(shader) { name = name + "_Fallback", color = color, enableInstancing = true };
        }

        private TrackChunk BuildChunk(int index, float startS, float endS)
        {
            var go = new GameObject($"TrackChunk_{index}");
            go.transform.SetParent(transform, false);

            BuildTrackMesh(go.transform, index, startS, endS);   // ballast + rails + wires (3 draw calls)
            BuildSleepers(go.transform, startS, endS);           // 1 instanced draw
            BuildOHE(go.transform, startS, endS);                // 1 instanced draw

            return new TrackChunk { go = go, startS = startS, endS = endS };
        }

        /// <summary>One mesh, three submeshes: 0 ballast, 1 rails (both), 2 overhead wires.</summary>
        private void BuildTrackMesh(Transform parent, int index, float startS, float endS)
        {
            var mb = new StripMeshBuilder(3);
            float half = Gauge * 0.5f;

            ProceduralMeshFactory.AddSweep(mb, 0, route, startS, endS, 5f, BallastProfile, 0.2f);
            ProceduralMeshFactory.AddSweep(mb, 1, route, startS, endS, 4f, RailProfile(half), 0.5f);
            ProceduralMeshFactory.AddSweep(mb, 1, route, startS, endS, 4f, RailProfile(-half), 0.5f);
            ProceduralMeshFactory.AddSweep(mb, 2, route, startS, endS, 10f, WireProfile(ContactWireHeight), 0.1f);
            ProceduralMeshFactory.AddSweep(mb, 2, route, startS, endS, 10f, WireProfile(MessengerHeight), 0.1f);

            var mesh = mb.ToMesh($"Track_{index}");
            ownedMeshes.Add(mesh);

            var trackGo = new GameObject("Track");
            trackGo.transform.SetParent(parent, false);
            trackGo.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = trackGo.AddComponent<MeshRenderer>();
            mr.sharedMaterials = new[] { ballastMaterial, railMaterial, oheMaterial };
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        }

        private void BuildSleepers(Transform parent, float startS, float endS)
        {
            // Global grid (k * spacing) so chunk borders neither double up nor leave a gap
            int k0 = Mathf.CeilToInt(startS / SleeperSpacingM);
            int k1 = Mathf.CeilToInt(endS / SleeperSpacingM);
            if (k1 <= k0) return;

            var matrices = new Matrix4x4[k1 - k0];
            float centreH = SleeperTop - SleeperThickness * 0.5f;
            for (int i = 0; i < matrices.Length; i++)
            {
                float s = (k0 + i) * SleeperSpacingM + 0.4f;
                SampleResult sample = route.Sample(Mathf.Min(s, route.length));
                matrices[i] = Matrix4x4.TRS(RouteSpace.At(sample, 0f, centreH), RouteSpace.Rotation(sample), Vector3.one);
            }

            var sleeperGo = new GameObject("Sleepers");
            sleeperGo.transform.SetParent(parent, false);
            var instancer = sleeperGo.AddComponent<MeshInstancer>();
            instancer.mesh = runtimeSleeperMesh;
            instancer.material = sleeperMaterial;
            instancer.matrices = matrices;
        }

        private void BuildOHE(Transform parent, float startS, float endS)
        {
            if (runtimeMastMesh == null || oheSpacing <= 1f) return;

            // global grid starting at 20 m, as on the web
            int k0 = Mathf.CeilToInt((startS - 20f) / oheSpacing);
            int k1 = Mathf.CeilToInt((endS - 20f) / oheSpacing);
            if (k1 <= k0) return;

            var matrices = new Matrix4x4[k1 - k0];
            Vector3 scale = new(MastScaleX, MastScaleY, 1f);
            for (int i = 0; i < matrices.Length; i++)
            {
                float s = 20f + (k0 + i) * oheSpacing;
                SampleResult sample = route.Sample(Mathf.Clamp(s, 0f, route.length));
                // mast arm points along local +X; rotate 180 deg so it reaches over to the track
                Quaternion rot = RouteSpace.Rotation(sample) * Quaternion.Euler(0f, 180f, 0f);
                matrices[i] = Matrix4x4.TRS(RouteSpace.At(sample, MastLat, 0f), rot, scale);
            }

            var oheGo = new GameObject("OHE");
            oheGo.transform.SetParent(parent, false);
            var instancer = oheGo.AddComponent<MeshInstancer>();
            instancer.mesh = runtimeMastMesh;
            instancer.material = oheMaterial;
            instancer.matrices = matrices;
        }

        private struct TrackChunk
        {
            public GameObject go;
            public float startS;
            public float endS;
        }
    }

    /// <summary>
    /// Simple GPU instancing component: draws a mesh at multiple positions, one draw call per
    /// 1023-instance batch. Batches are prepared once (no per-frame allocation).
    /// </summary>
    public class MeshInstancer : MonoBehaviour
    {
        public Mesh mesh;
        public Material material;
        public Matrix4x4[] matrices;

        private const int BatchSize = 1023;
        private Matrix4x4[] source;
        private Matrix4x4[][] batches;

        private void Update()
        {
            if (mesh == null || material == null || matrices == null || matrices.Length == 0) return;

            if (!ReferenceEquals(source, matrices) || batches == null)
            {
                source = matrices;
                int n = (matrices.Length + BatchSize - 1) / BatchSize;
                batches = new Matrix4x4[n][];
                for (int b = 0; b < n; b++)
                {
                    int start = b * BatchSize;
                    int count = Mathf.Min(BatchSize, matrices.Length - start);
                    batches[b] = new Matrix4x4[count];
                    System.Array.Copy(matrices, start, batches[b], 0, count);
                }
            }

            if (!material.enableInstancing) material.enableInstancing = true;
            for (int b = 0; b < batches.Length; b++)
            {
                Graphics.DrawMeshInstanced(mesh, 0, material, batches[b], batches[b].Length, null,
                    UnityEngine.Rendering.ShadowCastingMode.Off, true);
            }
        }
    }
}
