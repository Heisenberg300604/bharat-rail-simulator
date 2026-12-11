// TerrainGenerator — builds terrain mesh chunks along the route corridor.
// Port of web/src/game/world/terrain.js concepts for Unity mesh generation.
//
// The terrain is a corridor strip centred on the track, divided into chunks.
// Each chunk is a mesh grid with heights from the route's vertical profile
// plus procedural terrain features (cuttings, embankments, rivers, etc.)

using UnityEngine;
using BharatRailSim.Simulation;
using BharatRailSim.Core;

namespace BharatRailSim.World
{
    public class TerrainGenerator : MonoBehaviour
    {
        [Header("Configuration")]
        public float corridorHalfWidth = 300f;   // metres either side of track
        public float chunkLength = 200f;          // metres along route per chunk
        public int lateralSteps = 24;             // grid divisions across
        public int longitudinalSteps = 20;        // grid divisions along
        public float formationWidth = 6f;         // cleared area for the track bed
        public float formationShoulder = 2f;      // slope from formation to natural ground

        [Header("Materials")]
        public Material terrainMaterial;

        [Header("Far Plane")]
        public float farPlaneDistance = 2000f;
        public Material farPlaneMaterial;

        // Runtime
        private Route route;
        private TerrainChunk[] chunks;
        private int activeChunkStart;
        private int activeChunkEnd;
        private float viewDistance = 1200f;

        public void Generate(Route route, string biome = "north-plains")
        {
            this.route = route;
            int chunkCount = Mathf.CeilToInt(route.length / chunkLength);
            chunks = new TerrainChunk[chunkCount];

            for (int i = 0; i < chunkCount; i++)
            {
                float startS = i * chunkLength;
                float endS = Mathf.Min((i + 1) * chunkLength, route.length);
                chunks[i] = BuildChunk(i, startS, endS, biome);
            }

            // Start with all inactive (CullChunks will activate visible ones)
            for (int i = 0; i < chunks.Length; i++)
                chunks[i].go.SetActive(false);
        }

        /// <summary>
        /// Show/hide chunks based on camera distance. Called each frame.
        /// </summary>
        public void CullChunks(float cameraS)
        {
            if (chunks == null) return;

            float behind = 200f; // keep some terrain behind the camera
            float sMin = cameraS - behind;
            float sMax = cameraS + viewDistance;

            int iMin = Mathf.Max(0, Mathf.FloorToInt(sMin / chunkLength));
            int iMax = Mathf.Min(chunks.Length - 1, Mathf.CeilToInt(sMax / chunkLength));

            for (int i = 0; i < chunks.Length; i++)
                chunks[i].go.SetActive(i >= iMin && i <= iMax);
        }

        public void SetViewDistance(float distance)
        {
            viewDistance = distance;
        }

        // ── Chunk construction ──

        private TerrainChunk BuildChunk(int index, float startS, float endS, string biome)
        {
            int rows = longitudinalSteps + 1;
            int cols = lateralSteps + 1;
            int vertCount = rows * cols;

            var vertices = new Vector3[vertCount];
            var normals = new Vector3[vertCount];
            var uvs = new Vector2[vertCount];
            var colors = new Color[vertCount]; // for biome tinting

            float dS = (endS - startS) / longitudinalSteps;
            float dLat = corridorHalfWidth * 2f / lateralSteps;

            for (int row = 0; row < rows; row++)
            {
                float s = startS + row * dS;
                var sample = route.Sample(s);

                for (int col = 0; col < cols; col++)
                {
                    float lat = -corridorHalfWidth + col * dLat;
                    int vi = row * cols + col;

                    // World position: route sample gives (x, z) on the ground plane,
                    // lateral offset perpendicular to the track heading
                    // (RouteSpace: Unity z = -web z, lat > 0 = left of the line)
                    Vector3 wp = RouteSpace.At(sample, lat, 0f);
                    wp.y = GroundHeight(s, lat, sample.y, biome);

                    vertices[vi] = wp;
                    uvs[vi] = new Vector2(s / 100f, (lat + corridorHalfWidth) / 50f);
                    colors[vi] = BiomeColor(biome, lat, s);
                }
            }

            // Triangles: clockwise seen from above (Unity front face). In RouteSpace +s is
            // forward and +lat is to the LEFT, so tl -> tr -> bl is clockwise from above.
            int triCount = longitudinalSteps * lateralSteps * 6;
            var triangles = new int[triCount];
            int ti = 0;
            for (int row = 0; row < longitudinalSteps; row++)
            {
                for (int col = 0; col < lateralSteps; col++)
                {
                    int tl = row * cols + col;
                    int tr = tl + 1;
                    int bl = tl + cols;
                    int br = bl + 1;

                    triangles[ti++] = tl;
                    triangles[ti++] = tr;
                    triangles[ti++] = bl;
                    triangles[ti++] = tr;
                    triangles[ti++] = br;
                    triangles[ti++] = bl;
                }
            }

            var mesh = new Mesh();
            mesh.name = $"Terrain_{index}";
            mesh.vertices = vertices;
            mesh.triangles = triangles;
            mesh.uv = uvs;
            mesh.colors = colors;
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();

            var go = new GameObject($"TerrainChunk_{index}");
            go.transform.SetParent(transform, false);
            var mf = go.AddComponent<MeshFilter>();
            mf.mesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = terrainMaterial;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            mr.receiveShadows = true;

            return new TerrainChunk { go = go, startS = startS, endS = endS, mesh = mesh };
        }

        /// <summary>
        /// Ground height at (s, lat) — the rendered terrain surface.
        /// Formation is level, then slopes to natural ground using IR standard slopes:
        ///   - Cutting (track above natural): 1:0.66 (rise:run) per RDSO
        ///   - Embankment (track below natural): 1:1.45 (rise:run) per RDSO
        /// </summary>
        public float GroundHeight(float s, float lat, float trackY, string biome)
        {
            float absLat = Mathf.Abs(lat);

            // Formation: flat track bed
            if (absLat < formationWidth * 0.5f)
                return trackY;

            float naturalY = NaturalHeight(s, lat, trackY, biome);
            float diff = trackY - naturalY; // positive = embankment, negative = cutting

            // Compute slope width based on height difference and IR slope ratios
            float slopeRun;
            if (diff > 0.1f)
            {
                // Embankment: slope ratio 1:1.45 (vertical:horizontal)
                slopeRun = diff * 1.45f;
            }
            else if (diff < -0.1f)
            {
                // Cutting: slope ratio 1:0.66
                slopeRun = -diff * 0.66f;
            }
            else
            {
                // Nearly level — use the basic shoulder blend
                slopeRun = formationShoulder;
            }

            // Clamp minimum slope width to formationShoulder
            slopeRun = Mathf.Max(slopeRun, formationShoulder);

            float edgeDist = absLat - formationWidth * 0.5f;
            if (edgeDist < slopeRun)
            {
                float t = edgeDist / slopeRun;
                return Mathf.Lerp(trackY, naturalY, t);
            }

            return naturalY;
        }

        private float NaturalHeight(float s, float lat, float trackY, string biome)
        {
            // Basic procedural terrain: gentle rolling hills
            float noise1 = Mathf.PerlinNoise(s * 0.001f + 42f, lat * 0.003f + 17f);
            float noise2 = Mathf.PerlinNoise(s * 0.004f + 7f, lat * 0.008f + 31f);

            float amplitude = biome switch
            {
                "ravines" => 15f,
                "central-plateau" or "satpura" => 10f,
                "deccan" => 8f,
                "coastal-plains" => 3f,
                _ => 5f // north-plains
            };

            float natural = trackY + (noise1 - 0.5f) * amplitude + noise2 * amplitude * 0.3f;

            // Cuttings: when track is below natural ground, terrain stays high
            // Embankments: when track is above, terrain stays low
            float absLat = Mathf.Abs(lat);
            float cuttingFade = Mathf.Clamp01((absLat - 10f) / 20f);
            return Mathf.Lerp(trackY, natural, cuttingFade);
        }

        private Color BiomeColor(string biome, float lat, float s)
        {
            // Vertex colors for biome tinting (shader multiplies this)
            return biome switch
            {
                "north-plains" => new Color(0.55f, 0.65f, 0.35f),  // green-brown
                "ravines" => new Color(0.65f, 0.50f, 0.35f),       // dusty brown
                "central-plateau" => new Color(0.60f, 0.55f, 0.40f),
                "satpura" => new Color(0.40f, 0.60f, 0.30f),       // forested green
                "deccan" => new Color(0.55f, 0.45f, 0.35f),        // red-brown
                "coastal-plains" => new Color(0.50f, 0.65f, 0.40f), // lush green
                _ => new Color(0.55f, 0.60f, 0.38f)
            };
        }

        private struct TerrainChunk
        {
            public GameObject go;
            public float startS;
            public float endS;
            public Mesh mesh;
        }
    }
}
