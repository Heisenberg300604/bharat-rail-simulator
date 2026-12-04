// TrackBuilder — renders rails, sleepers, ballast, and OHE along the route.
// Port of web TrackRoute.jsx concepts using Unity GPU instancing.
//
// Sleepers (~11k), OHE masts (~250) and rails are instanced — one draw call
// per type, chunked and distance-culled.

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public class TrackBuilder : MonoBehaviour
    {
        [Header("Meshes")]
        public Mesh sleeperMesh;
        public Mesh oheMastMesh;
        public Mesh railMesh;         // extruded rail profile per chunk

        [Header("Materials")]
        public Material sleeperMaterial;
        public Material railMaterial;
        public Material ballastMaterial;
        public Material oheMaterial;

        [Header("Spacing")]
        public float sleeperSpacing = 0.6f;   // metres between sleepers
        public float oheSpacing = 60f;         // metres between OHE masts
        public float railGauge = 1.676f;       // Indian broad gauge (metres)

        [Header("Dimensions")]
        public float sleeperWidth = 2.75f;
        public float sleeperThickness = 0.21f;
        public float ballastWidth = 3.4f;
        public float ballastDepth = 0.3f;
        public float oheHeight = 5.5f;         // catenary wire height
        public float railHeight = 0.172f;       // 60 kg/m rail

        [Header("LOD")]
        public float maxDrawDistance = 1000f;
        public float chunkLength = 200f;

        // Runtime
        private Route route;
        private List<TrackChunk> chunks = new();

        public void Build(Route route)
        {
            this.route = route;
            Clear();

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
                c.go.SetActive(visible);
            }
        }

        private TrackChunk BuildChunk(int index, float startS, float endS)
        {
            var go = new GameObject($"TrackChunk_{index}");
            go.transform.SetParent(transform, false);

            // ── Ballast (single mesh strip) ──
            BuildBallast(go.transform, startS, endS);

            // ── Rails (two instanced lines) ──
            BuildRails(go.transform, startS, endS);

            // ── Sleepers (instanced) ──
            BuildSleepers(go.transform, startS, endS);

            // ── OHE masts (instanced) ──
            BuildOHE(go.transform, startS, endS);

            return new TrackChunk { go = go, startS = startS, endS = endS };
        }

        private void BuildBallast(Transform parent, float startS, float endS)
        {
            int steps = Mathf.CeilToInt((endS - startS) / 2f); // 2m resolution
            var verts = new Vector3[(steps + 1) * 2];
            var tris = new int[steps * 6];
            var uvs = new Vector2[(steps + 1) * 2];

            float halfW = ballastWidth * 0.5f;

            for (int i = 0; i <= steps; i++)
            {
                float s = Mathf.Lerp(startS, endS, (float)i / steps);
                var sample = route.Sample(s);

                // Left and right edge of ballast
                verts[i * 2] = new Vector3(
                    sample.x + sample.lx * halfW,
                    sample.y - ballastDepth,
                    sample.z + sample.lz * halfW);
                verts[i * 2 + 1] = new Vector3(
                    sample.x - sample.lx * halfW,
                    sample.y - ballastDepth,
                    sample.z - sample.lz * halfW);

                uvs[i * 2] = new Vector2(0f, s / 5f);
                uvs[i * 2 + 1] = new Vector2(1f, s / 5f);
            }

            int ti = 0;
            for (int i = 0; i < steps; i++)
            {
                int bl = i * 2;
                int br = bl + 1;
                int tl = bl + 2;
                int tr = bl + 3;

                tris[ti++] = bl; tris[ti++] = tl; tris[ti++] = br;
                tris[ti++] = br; tris[ti++] = tl; tris[ti++] = tr;
            }

            var mesh = new Mesh { name = $"Ballast_{startS:F0}" };
            mesh.vertices = verts;
            mesh.triangles = tris;
            mesh.uv = uvs;
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();

            var ballastGo = new GameObject("Ballast");
            ballastGo.transform.SetParent(parent, false);
            ballastGo.AddComponent<MeshFilter>().mesh = mesh;
            var mr = ballastGo.AddComponent<MeshRenderer>();
            mr.sharedMaterial = ballastMaterial;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        }

        private void BuildRails(Transform parent, float startS, float endS)
        {
            if (railMesh == null) return;

            // Rails are thin extruded meshes along the track
            // For each rail (left/right), instance the rail mesh every few metres
            float halfGauge = railGauge * 0.5f;
            int count = Mathf.CeilToInt((endS - startS) / 5f); // 5m rail segments

            var matrices = new Matrix4x4[count * 2]; // left + right
            for (int i = 0; i < count; i++)
            {
                float s = startS + i * 5f;
                var sample = route.Sample(s);
                float h = sample.heading;
                Quaternion rot = Quaternion.Euler(0f, -h * Mathf.Rad2Deg + 90f, 0f);

                // Left rail
                Vector3 leftPos = new(
                    sample.x + sample.lx * halfGauge,
                    sample.y,
                    sample.z + sample.lz * halfGauge);
                matrices[i * 2] = Matrix4x4.TRS(leftPos, rot, Vector3.one);

                // Right rail
                Vector3 rightPos = new(
                    sample.x - sample.lx * halfGauge,
                    sample.y,
                    sample.z - sample.lz * halfGauge);
                matrices[i * 2 + 1] = Matrix4x4.TRS(rightPos, rot, Vector3.one);
            }

            // Batch render (GPU instancing)
            // For now, store as a list; actual rendering happens via Graphics.DrawMeshInstanced
            var railGo = new GameObject("Rails");
            railGo.transform.SetParent(parent, false);
            var instancer = railGo.AddComponent<MeshInstancer>();
            instancer.mesh = railMesh;
            instancer.material = railMaterial;
            instancer.matrices = matrices;
        }

        private void BuildSleepers(Transform parent, float startS, float endS)
        {
            if (sleeperMesh == null) return;

            int count = Mathf.CeilToInt((endS - startS) / sleeperSpacing);
            var matrices = new Matrix4x4[count];

            for (int i = 0; i < count; i++)
            {
                float s = startS + i * sleeperSpacing;
                var sample = route.Sample(s);
                Quaternion rot = Quaternion.Euler(0f, -sample.heading * Mathf.Rad2Deg + 90f, 0f);
                Vector3 pos = new(sample.x, sample.y - 0.01f, sample.z);
                matrices[i] = Matrix4x4.TRS(pos, rot, Vector3.one);
            }

            var sleeperGo = new GameObject("Sleepers");
            sleeperGo.transform.SetParent(parent, false);
            var instancer = sleeperGo.AddComponent<MeshInstancer>();
            instancer.mesh = sleeperMesh;
            instancer.material = sleeperMaterial;
            instancer.matrices = matrices;
        }

        private void BuildOHE(Transform parent, float startS, float endS)
        {
            if (oheMastMesh == null) return;

            int count = Mathf.CeilToInt((endS - startS) / oheSpacing);
            var matrices = new Matrix4x4[count];
            bool leftSide = true;

            for (int i = 0; i < count; i++)
            {
                float s = startS + i * oheSpacing;
                var sample = route.Sample(s);
                float latOffset = (leftSide ? 1f : -1f) * (railGauge * 0.5f + 1.5f);
                Vector3 pos = new(
                    sample.x + sample.lx * latOffset,
                    sample.y,
                    sample.z + sample.lz * latOffset);
                Quaternion rot = Quaternion.Euler(0f, -sample.heading * Mathf.Rad2Deg + 90f, 0f);
                matrices[i] = Matrix4x4.TRS(pos, rot, Vector3.one);
                leftSide = !leftSide; // alternate sides
            }

            var oheGo = new GameObject("OHE");
            oheGo.transform.SetParent(parent, false);
            var instancer = oheGo.AddComponent<MeshInstancer>();
            instancer.mesh = oheMastMesh;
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
    /// Simple GPU instancing component: draws a mesh at multiple positions.
    /// One draw call for all instances (up to 1023 per batch).
    /// </summary>
    public class MeshInstancer : MonoBehaviour
    {
        public Mesh mesh;
        public Material material;
        public Matrix4x4[] matrices;

        private const int BatchSize = 1023;

        private void Update()
        {
            if (mesh == null || material == null || matrices == null) return;

            for (int i = 0; i < matrices.Length; i += BatchSize)
            {
                int count = Mathf.Min(BatchSize, matrices.Length - i);
                var batch = new Matrix4x4[count];
                System.Array.Copy(matrices, i, batch, 0, count);
                Graphics.DrawMeshInstanced(mesh, 0, material, batch);
            }
        }
    }
}
