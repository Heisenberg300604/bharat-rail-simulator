// TrackBuilder — the railway itself: ballast, rails with polished heads, overhead wires, sleepers, OHE steel
// and buffer stops for EVERY line of the route: the main (up) line, the down main on double routes, each
// station's yard tracks (they fan out of and merge back into the running lines) and junction branch lines.
// Port of web components/Track/TrackRoute.jsx; where things stand comes from World/TrackLayout.cs (the port
// of web world/trackLayout.js, golden-tested against the web).
//
// Vertical convention (same as the web game): a line's sample y is the GROUND / formation level under it.
// From there: ballast top 0.35 (0.32 on every line but the main), sleeper top 0.50, rail top 0.66.
// Rail-top height is exposed as TrackBuilder.RailTop; vehicles must sit at sample.y + RailTop.
//
// Draw calls. The web merges the whole railway into 4 meshes + 3 instanced sets. A 20 km route in one mesh
// would never be culled on a phone, so the track is cut into chunks (200 m) and each chunk is:
//   1 mesh, 2 submeshes: ballast (the web's procedural ballast texture) + "metal" (rails, rail heads, both
//     wires, OHE masts/portals/droppers and buffer stops of ALL lines; colours come from one small palette
//     texture, so everything untextured in the track/signal/bridge/tunnel code shares ONE material)
//   1 instanced draw of sleepers (all lines), only within sleeperDrawDistance (web quality.detailDistance)
// = 3 draw calls per near chunk, 2 per far chunk. With 1000 m ahead + 100 m behind: 6 chunks = ~15 draw calls
// (the old single-line track cost 30).
//
// The web has no separate turnout geometry: a yard track's rails simply run into the running line's rails
// along its smooth fan-out curve, and that is what is built here. Level-crossing check rails are not built:
// no network route has a level crossing.

using System;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public class TrackBuilder : MonoBehaviour
    {
        // ── Web numbers (web/src/game/config/gameConfig.js TRACK), see TrackLayout ──
        public const float Gauge = TrackLayout.Gauge;
        public const float BallastTop = TrackLayout.BallastTop;
        public const float SleeperTop = TrackLayout.SleeperTop;
        public const float RailHeight = TrackLayout.RailHeight;
        /// <summary>Rail-top height above the track ground (sample.y). Vehicles run at sample.y + RailTop.</summary>
        public const float RailTop = SleeperTop + RailHeight; // 0.66
        public const float SleeperSpacingM = TrackLayout.SleeperSpacing;

        [Header("Meshes")]
        // The three mesh fields below are intentionally unused (kept so the saved scene still binds):
        // everything is generated at runtime.
        public Mesh sleeperMesh;
        public Mesh oheMastMesh;
        public Mesh railMesh;

        [Header("Materials")]
        // Used only as templates (their shader is known to be in the build); colours/textures are the web's.
        public Material sleeperMaterial;
        public Material railMaterial;
        public Material ballastMaterial;
        public Material oheMaterial;

        [Header("Spacing")]
        public float oheSpacing = 60f;         // unused: the web's 60 m (TrackLayout.OheSpacing) is always used

        [Header("LOD")]
        public float maxDrawDistance = 1000f;
        public float chunkLength = 200f;
        public float sleeperDrawDistance = 450f;   // web quality.detailDistance (Medium preset)

        /// <summary>Every track of the built route (web trackLayout.lines): [0] main, "down", "&lt;station&gt;-&lt;track&gt;", "branch-&lt;station&gt;".</summary>
        public IReadOnlyList<TrackLine> Lines => lines;

        /// <summary>Line by web id ("main", "down", "ndls-T3"…), or null.</summary>
        public TrackLine Line(string id)
        {
            foreach (var l in lines) if (l.id == id) return l;
            return null;
        }

        /// <summary>MT1 extra running lines (web extraLines); empty on Classic scenery and on legs without them.</summary>
        public IReadOnlyList<TrackLine> ExtraLines => extraLines;
        /// <summary>MT4 crossovers up main -> down main before stations with loops (web crossoverLines).</summary>
        public IReadOnlyList<TrackLine> Crossovers => crossovers;

        // Runtime
        private List<TrackLine> extraLines = new(), crossovers = new(), drawn = new();
        private bool rich;
        private Route route;
        private List<TrackLine> lines = new();
        private readonly List<TrackChunk> chunks = new();
        private readonly List<UnityEngine.Object> owned = new();
        private Mesh sleeperBox;
        private Material ballastMat, sleeperMat;

        // ── Profiles: [lateral, height] pairs from LEFT to RIGHT (web TrackRoute.jsx) ──
        private static float[] BallastProfile(float top) => new[] { 3.0f, 0f, 1.85f, top, -1.85f, top, -3.0f, 0f };

        private static float[] RailProfile(float c) => new[]
        {
            c + 0.045f, SleeperTop, c + 0.032f, RailTop - 0.005f, c - 0.032f, RailTop - 0.005f, c - 0.045f, SleeperTop,
        };

        private static float[] RailHeadProfile(float c) => new[] { c + 0.034f, RailTop, c - 0.034f, RailTop };

        private static float[] WireProfile(float y) => new[]
        {
            0.015f, y + 0.015f, -0.015f, y + 0.015f, -0.015f, y - 0.015f, 0.015f, y - 0.015f, 0.015f, y + 0.015f,
        };

        // Rich scenery (web T1): extra points across the top, so vertex colours can darken the strip between and under
        // the rails while the shoulders stay clean grey.
        private static float[] RichBallastProfile(float top) => new[]
        {
            3.0f, 0f, 1.85f, top, 1.0f, top, 0f, top, -1.0f, top, -1.85f, top, -3.0f, 0f,
        };

        /// <summary>Web ballastTint x its slow light/dark drift along the line, as a display colour (the web multiplies
        /// in linear light). The drift is a smooth function of s here (a random walk per row on the web).</summary>
        private static Color32 BallastTint(float lat, float s)
        {
            float a = Mathf.Abs(lat);
            Vector3 t = a >= 2.9f ? new Vector3(0.9f, 0.8f, 0.66f)      // toe: earth splashed up from the cess
                : a >= 1.8f ? Vector3.one                               // shoulder: clean stone
                : a >= 0.9f ? new Vector3(0.6f, 0.52f, 0.45f)           // outside the rails
                : new Vector3(0.36f, 0.27f, 0.2f);                      // between the rails: rust-brown grime
            t *= 0.98f + 0.05f * Mathf.Sin(s * 0.041f) + 0.04f * Mathf.Sin(s * 0.113f + 1.7f);
            return new Color32(Gamma(t.x), Gamma(t.y), Gamma(t.z), 255);
        }

        private static byte Gamma(float linear) => (byte)Mathf.RoundToInt(255f * Mathf.LinearToGammaSpace(Mathf.Clamp01(linear)));

        /// <summary>Single line with no stations (the built-in test track).</summary>
        public void Build(Route route)
        {
            Build(route, null, null);
        }

        /// <summary>
        /// Build the whole railway of a web route. groundY = web terrain.groundY(s, lat) (the rendered ground);
        /// only junction branch lines read it (they leave the formation); null keeps them level.
        /// </summary>
        /// richWorld (web Rich scenery): also the extra running lines and the crossovers.
        public void Build(Route route, RouteJson r, Func<float, float, float> groundY = null, bool richWorld = false)
        {
            rich = richWorld;
            this.route = route;
            Clear();
            if (route == null) return;
            if (r == null)
                r = new RouteJson { @double = false, length = route.length, journey = new JourneyJson { bufferStop = route.length - 40f } };

            TrackMaterials.Template = railMaterial != null ? railMaterial : ballastMaterial;
            Texture2D ballastTex = rich ? TrackTextures.MakeRichBallast() : TrackTextures.MakeBallast();
            owned.Add(ballastTex);
            ballastMat = rich ? LinesideModel.NewTrackMaterial("TrackBallast", ballastTex) : null;
            if (ballastMat == null) ballastMat = TrackMaterials.NewLit("TrackBallast", ballastTex, Color.white);
            sleeperMat = TrackMaterials.NewLit("TrackSleeper", null, TrackMaterials.Hex("#a29d93"));
            sleeperMat.enableInstancing = true;
            owned.Add(ballastMat);
            owned.Add(sleeperMat);
            // web sleeperBox: BoxGeometry(0.26 along, 0.2 high, 2.75 across); here local X = across, Z = along
            sleeperBox = ProceduralMeshFactory.CreateBox(2.75f, 0.2f, 0.26f, "Sleeper");
            owned.Add(sleeperBox);

            lines = TrackLayout.BuildLines(route, r, groundY);
            extraLines = richWorld ? TrackLayout.BuildExtraLines(route, r) : new List<TrackLine>();
            crossovers = richWorld ? TrackLayout.BuildCrossovers(route, r) : new List<TrackLine>();
            drawn = new List<TrackLine>(lines);
            drawn.AddRange(extraLines);
            drawn.AddRange(crossovers);
            // Rich scenery, Medium and High: the web's Blender cantilever mast near the camera, boxes beyond
            LinesideModel mastModel = rich && QualityTier.Current != Tier.Low ? LinesideModel.Load("ohe-mast") : null;
            List<BoxItem> masts = mastModel != null ? new List<BoxItem>() : null;
            List<BoxItem> ohe = TrackLayout.OheItems(route, r, lines, extraLines, masts);
            List<BoxItem> oheAll = mastModel != null ? TrackLayout.OheItems(route, r, lines, extraLines) : ohe;
            List<BoxItem> buffers = TrackLayout.BufferItems(r, lines);

            float len = Mathf.Max(50f, chunkLength);
            int chunkCount = Mathf.Max(1, Mathf.CeilToInt(route.length / len));
            var oheBy = new List<BoxItem>[chunkCount];
            var bufBy = new List<BoxItem>[chunkCount];
            var cantBy = new List<BoxItem>[chunkCount];
            foreach (var it in ohe) Bucket(oheBy, it, len);
            if (mastModel != null)
            {
                var portals = new HashSet<BoxItem>(ohe);
                foreach (var it in oheAll) if (!portals.Contains(it)) Bucket(cantBy, it, len);
                float back = -0.3f + mastModel.mesh.bounds.extents.z; // the back of its foundation is at the web model's z = -0.3
                var items = new List<(float, Matrix4x4)>();
                foreach (var m in masts) items.Add((m.s, LinesideModel.Matrix(m.x, m.y, m.z, m.yaw, back)));
                mastInstancer = NewInstancer("OheMasts", mastModel.mesh, mastModel.material, items);
            }
            if (rich && QualityTier.Current != Tier.Low && groundY != null) BuildSpill(r, groundY);
            foreach (var it in buffers) Bucket(bufBy, it, len);

            for (int i = 0; i < chunkCount; i++)
            {
                float startS = i * len;
                float endS = i == chunkCount - 1 ? route.length + 1f : (i + 1) * len;
                chunks.Add(BuildChunk(i, startS, endS, oheBy[i], bufBy[i], cantBy[i]));
            }
        }

        private RangeInstancer mastInstancer, spillInstancer;
        private float mastDistance, spillDistance;

        private RangeInstancer NewInstancer(string name, Mesh mesh, Material mat, List<(float, Matrix4x4)> items)
        {
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            var ri = go.AddComponent<RangeInstancer>();
            ri.Set(mesh, mat, items);
            return ri;
        }

        /// <summary>
        /// Loose ballast spilled at the foot of the bank on the open line (web T1 spill), 10 m patches on both outer sides:
        /// none at stations, on bridges, in tunnels, at level crossings, under an extra line or off the level formation.
        /// One instanced draw. The web has 140 chips a patch to 300 m; here 45 to 120 m (Medium) or 100 to 200 m (High).
        /// </summary>
        private void BuildSpill(RouteJson r, Func<float, float, float> groundY)
        {
            bool high = QualityTier.Current == Tier.High;
            spillDistance = high ? 200f : 120f;
            Mesh patch = SpillPatch(high ? 100 : 45);
            owned.Add(patch);
            Material mat = LinesideModel.NewTrackMaterial("TrackSpill", Texture2D.whiteTexture);
            if (mat == null) return;
            owned.Add(mat);
            var zones = TrackLayout.StationZones(r, lines);
            var rand = new TrackTextures.SeededRandom(41);
            var items = new List<(float, Matrix4x4)>();
            for (float s = 15f; s < route.length - 15f; s += 10f)
            {
                if (TrackLayout.TunnelAt(r, s, 10f) || TrackLayout.BridgeAt(r, s, 10f)) continue;
                bool skip = false;
                foreach (var z in zones) skip |= s > z.from - 40f && s < z.to + 40f;
                if (r.levelCrossings != null) foreach (var lc in r.levelCrossings) skip |= Mathf.Abs(lc.s - s) < 14f;
                if (skip) continue;
                for (int side = 0; side < 2; side++)
                {
                    float lat = side == 0 ? 3f : (r.@double ? TrackLayout.DownLineOffset : 0f) - 3f;
                    if (rand.Next() < 0.15) continue;
                    float ss = s + (float)((rand.Next() - 0.5) * 2);
                    bool under = false;
                    foreach (var l in extraLines) under |= ss > l.from && ss < l.to && Mathf.Abs(l.OffsetAt(ss) - lat) < 4.2f;
                    if (under) continue;
                    var p = lines[0].Sample(ss);
                    if (Mathf.Abs(groundY(ss, lat + (side == 0 ? 0.5f : -0.5f)) - p.y) > 0.08f) continue;
                    items.Add((ss, LinesideModel.Matrix(p.x + p.lx * lat, p.y, p.z + p.lz * lat, -p.heading + (side == 0 ? Mathf.PI : 0f))));
                }
            }
            if (items.Count > 0) spillInstancer = NewInstancer("BallastSpill", patch, mat, items);
        }

        /// <summary>Web makeSpillPatch: +x along the track, +z outward, z = 0 at the ballast toe (mesh x is negated, as LinesideModel).</summary>
        private static Mesh SpillPatch(int count)
        {
            var rand = new TrackTextures.SeededRandom(31);
            var v = new Vector3[count * 24];
            var c = new Color32[count * 24];
            var t = new int[count * 24];
            float[][] tones = { new[] { 0.24f, 0.23f, 0.21f }, new[] { 0.19f, 0.18f, 0.17f }, new[] { 0.29f, 0.27f, 0.24f }, new[] { 0.22f, 0.2f, 0.18f }, new[] { 0.15f, 0.15f, 0.14f } };
            Vector3[] corner = { Vector3.right, Vector3.forward, Vector3.left, Vector3.back };
            float R() => (float)rand.Next();
            int o = 0;
            for (int i = 0; i < count; i++)
            {
                float z = -0.6f + (R() + R()) / 2f * 1.05f, r = 0.02f + R() * 0.025f;
                float y = (z < 0 ? -z * BallastTop / 1.15f : 0f) + r * 0.25f;
                var q = Quaternion.Euler(R() * 180f, R() * 180f, R() * 180f);
                var at = new Vector3(5f - R() * 10f, y, z);
                var size = new Vector3(r * (0.8f + R() * 0.6f), r * (0.4f + R() * 0.25f), r * (0.8f + R() * 0.6f));
                float[] tone = tones[(int)(R() * 5f) % 5];
                var col = new Color32(Gamma(tone[0]), Gamma(tone[1]), Gamma(tone[2]), 255);
                for (int f = 0; f < 8; f++)
                {
                    Vector3 a = corner[f % 4], b = corner[(f + 1) % 4], top = f < 4 ? Vector3.up : Vector3.down;
                    if (Vector3.Dot(Vector3.Cross(b - a, top - a), a + b + top) < 0) (a, b) = (b, a);
                    foreach (var p in new[] { a, b, top })
                    {
                        v[o] = at + q * Vector3.Scale(p, size);
                        c[o] = col;
                        t[o] = o++;
                    }
                }
            }
            var mesh = new Mesh { name = "BallastSpill", vertices = v, colors32 = c, uv = new Vector2[v.Length], triangles = t };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        private static void Bucket(List<BoxItem>[] by, BoxItem it, float len)
        {
            int i = Mathf.Clamp(Mathf.FloorToInt(it.s / len), 0, by.Length - 1);
            (by[i] ??= new List<BoxItem>()).Add(it);
        }

        public void Clear()
        {
            foreach (var chunk in chunks)
                if (chunk.go != null) Destroy(chunk.go);
            chunks.Clear();
            if (mastInstancer != null) Destroy(mastInstancer.gameObject);
            if (spillInstancer != null) Destroy(spillInstancer.gameObject);
            mastInstancer = spillInstancer = null;
            foreach (var o in owned)
                if (o != null) Destroy(o);
            owned.Clear();
            lines = new List<TrackLine>();
        }

        private void OnDestroy()
        {
            foreach (var o in owned)
                if (o != null) Destroy(o);
            owned.Clear();
        }

        /// <summary>Cull track chunks by camera distance. Called each frame (no allocation).</summary>
        public void CullChunks(float cameraS)
        {
            const float behind = 100f;
            float mastFrom = float.MaxValue, mastTo = float.MinValue;
            mastDistance = QualityTier.Current == Tier.High ? 420f : 220f;
            if (spillInstancer != null) spillInstancer.SetRange(cameraS - spillDistance * 0.5f, cameraS + spillDistance);
            for (int i = 0; i < chunks.Count; i++)
            {
                var c = chunks[i];
                bool visible = c.endS > cameraS - behind && c.startS < cameraS + maxDrawDistance;
                if (c.go.activeSelf != visible) c.go.SetActive(visible);
                if (c.farMasts != null)
                {
                    bool model = visible && c.startS < cameraS + mastDistance;
                    if (c.farMasts.activeSelf == model) c.farMasts.SetActive(!model);
                    if (model) { mastFrom = Mathf.Min(mastFrom, c.startS); mastTo = Mathf.Max(mastTo, c.endS); }
                }
                if (visible && c.sleepers != null)
                {
                    bool near = c.endS > cameraS - sleeperDrawDistance && c.startS < cameraS + sleeperDrawDistance;
                    if (c.sleepers.activeSelf != near) c.sleepers.SetActive(near);
                }
            }
            if (mastInstancer != null) mastInstancer.SetRange(mastFrom, mastTo);
        }

        private TrackChunk BuildChunk(int index, float startS, float endS, List<BoxItem> ohe, List<BoxItem> buffers, List<BoxItem> cant)
        {
            var go = new GameObject($"TrackChunk_{index}");
            go.transform.SetParent(transform, false);

            // ── one mesh: submesh 0 ballast, submesh 1 everything metal (palette) ──
            var mb = new TrackMeshBuilder(2);
            float half = Gauge / 2f;
            Vector2 railUv = TrackMaterials.Uv(TrackColor.Rail);
            Vector2 headUv = TrackMaterials.Uv(TrackColor.RailHead);
            Vector2 wireUv = TrackMaterials.Uv(TrackColor.Wire);
            foreach (var line in drawn)
            {
                float a = Mathf.Max(startS, line.from);
                float b = Mathf.Min(endS, line.to);
                if (b - a < 0.01f) continue;
                float top = line.isMain ? BallastTop : BallastTop - 0.03f;
                mb.SweepTextured(0, line, a, b, 5f, rich ? RichBallastProfile(top) : BallastProfile(top), 3f, rich ? BallastTint : null);
                mb.Sweep(1, line, a, b, 3f, RailProfile(half), railUv);
                mb.Sweep(1, line, a, b, 3f, RailProfile(-half), railUv);
                mb.Sweep(1, line, a, b, 3f, RailHeadProfile(half), headUv);
                mb.Sweep(1, line, a, b, 3f, RailHeadProfile(-half), headUv);
                mb.Sweep(1, line, a, b, 10f, WireProfile(TrackLayout.ContactWireHeight), wireUv);
                mb.Sweep(1, line, a, b, 10f, WireProfile(TrackLayout.MessengerHeight), wireUv);
            }
            if (ohe != null)
            {
                Vector2 steel = TrackMaterials.Uv(TrackColor.OheSteel);
                foreach (var it in ohe) mb.Box(1, it, steel);
            }
            if (buffers != null)
            {
                Vector2 red = TrackMaterials.Uv(TrackColor.Buffer);
                foreach (var it in buffers) mb.Box(1, it, red);
            }
            if (mb.VertexCount > 0)
            {
                var mesh = mb.ToMesh($"Track_{index}", rich);
                owned.Add(mesh);
                var trackGo = new GameObject("Track");
                trackGo.transform.SetParent(go.transform, false);
                trackGo.AddComponent<MeshFilter>().sharedMesh = mesh;
                var mr = trackGo.AddComponent<MeshRenderer>();
                mr.sharedMaterials = new[] { ballastMat, TrackMaterials.Palette };
                mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off; // rails/wires: thinner than a shadow texel
            }

            // OHE masts and portals cast the sun's shadow through a shadow-only copy of just their boxes, so the
            // ballast, rails and wires above stay out of the shadow pass. 0 extra draw calls in the colour pass;
            // in the shadow pass 1 per chunk inside the shadow distance (none on Low).
            GameObject farMasts = null;
            if (cant != null)
            {
                // the open-line masts as boxes: beyond the model's distance, and always as the shadow
                var fb = new TrackMeshBuilder(1);
                Vector2 steel = TrackMaterials.Uv(TrackColor.OheSteel);
                foreach (var it in cant) fb.Box(0, it, steel);
                var farMesh = fb.ToMesh($"OheFar_{index}");
                owned.Add(farMesh);
                farMasts = new GameObject("OheFar");
                farMasts.transform.SetParent(go.transform, false);
                farMasts.AddComponent<MeshFilter>().sharedMesh = farMesh;
                var fmr = farMasts.AddComponent<MeshRenderer>();
                fmr.sharedMaterial = TrackMaterials.Palette;
                fmr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                ohe = ohe == null ? cant : new List<BoxItem>(ohe);
                if (!ReferenceEquals(ohe, cant)) ohe.AddRange(cant);
            }
            if (ohe != null && ohe.Count > 0)
            {
                var sb = new TrackMeshBuilder(1);
                Vector2 steel = TrackMaterials.Uv(TrackColor.OheSteel);
                foreach (var it in ohe) sb.Box(0, it, steel);
                var shadowMesh = sb.ToMesh($"OheShadow_{index}");
                owned.Add(shadowMesh);
                var shadowGo = new GameObject("OheShadow");
                shadowGo.transform.SetParent(go.transform, false);
                shadowGo.AddComponent<MeshFilter>().sharedMesh = shadowMesh;
                var smr = shadowGo.AddComponent<MeshRenderer>();
                smr.sharedMaterial = TrackMaterials.Palette;
                smr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.ShadowsOnly;
                smr.receiveShadows = false;
            }

            // ── sleepers of every line (web: s = line.from + 0.4 + k * 0.7 while s < line.to) ──
            var matrices = new List<Matrix4x4>();
            foreach (var line in drawn)
            {
                double first = line.from + 0.4;
                int k0 = Mathf.Max(0, Mathf.CeilToInt((float)((startS - first) / SleeperSpacingM)));
                for (int k = k0; ; k++)
                {
                    float s = (float)(first + k * (double)SleeperSpacingM);
                    if (s >= line.to || s >= endS) break;
                    if (s < startS) continue;
                    LineSample p = line.Sample(s);
                    if (TrackLayout.SleeperOnMain(line, p.offset)) continue;
                    matrices.Add(Matrix4x4.TRS(new Vector3(p.x, SleeperTop - 0.1f + p.y, -p.z), RouteSpace.Rotation(p.heading), Vector3.one));
                }
            }
            GameObject sleepersGo = null;
            if (matrices.Count > 0)
            {
                sleepersGo = new GameObject("Sleepers");
                sleepersGo.transform.SetParent(go.transform, false);
                var instancer = sleepersGo.AddComponent<MeshInstancer>();
                instancer.mesh = sleeperBox;
                instancer.material = sleeperMat;
                instancer.matrices = matrices.ToArray();
            }

            return new TrackChunk { go = go, sleepers = sleepersGo, farMasts = farMasts, startS = startS, endS = endS };
        }

        private struct TrackChunk
        {
            public GameObject go;
            public GameObject sleepers;
            public GameObject farMasts;   // box masts, hidden while the models are drawn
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

    // ═════════════════════════════════════════════════════════════════════════════════════════════════
    // Shared by TrackBuilder, SignalRenderer, StructuresBuilder and TrackBoards
    // ═════════════════════════════════════════════════════════════════════════════════════════════════

    /// <summary>Every flat colour used by the track, signals, bridges, tunnels and board posts (web hex values).</summary>
    public enum TrackColor
    {
        Rail, RailHead, Wire, OheSteel, Buffer,
        SignalBase, SignalMast, SignalBlack, SignalHood, SignalLadder,
        Concrete, TrussSteel,
        TunnelTube, TunnelFloor, PortalWall, PortalPilaster, PortalCornice, PortalPlate,
        BoardPost,
        Count,
    }

    /// <summary>
    /// One material for every untextured part: a 32x1 palette texture, each mesh vertex's UV picks its colour.
    /// Parts of different colours can then be merged into one mesh = one draw call, and the SRP Batcher sees
    /// one material.
    /// </summary>
    public static class TrackMaterials
    {
        private static readonly string[] HexOf =
        {
            "#5e5650", "#d6d4d0", "#3a302a", "#79808a", "#c4161c",             // TrackRoute.jsx rail, head, wire, steel, buffer
            "#8c8880", "#5c636a", "#1a1a1a", "#2a2d30", "#7a828a",             // Signals.jsx buildSignalPost
            "#b9b4aa", "#6f7f86",                                              // Structures.jsx concrete, truss steel
            "#4a463f", "#2f2c28", "#7c7366", "#948a7a", "#a0968a", "#2d2a26",  // Structures.jsx tunnel tube, floor, portal parts
            "#2f3336",                                                         // SpeedBoards.jsx postMat
        };

        private const int PaletteWidth = 32;

        /// <summary>A material whose shader is certainly in the build (set by TrackBuilder from its inspector slots).</summary>
        public static Material Template;

        private static Material palette;
        private static Texture2D paletteTex;

        public static Color32 Hex(string hex)
        {
            int v = Convert.ToInt32(hex.Substring(1), 16);
            return new Color32((byte)(v >> 16), (byte)((v >> 8) & 255), (byte)(v & 255), 255);
        }

        public static Color32 ColorOf(TrackColor c) => Hex(HexOf[(int)c]);

        public static Vector2 Uv(TrackColor c) => new(((int)c + 0.5f) / PaletteWidth, 0.5f);

        public static Material Palette
        {
            get
            {
                if (palette != null) return palette;
                paletteTex = new Texture2D(PaletteWidth, 1, TextureFormat.RGBA32, false)
                {
                    name = "TrackPalette", filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp,
                };
                var px = new Color32[PaletteWidth];
                for (int i = 0; i < PaletteWidth; i++) px[i] = i < HexOf.Length ? Hex(HexOf[i]) : new Color32(255, 0, 255, 255);
                paletteTex.SetPixels32(px);
                paletteTex.Apply(false, true);
                palette = NewLit("TrackPalette", paletteTex, Color.white);
                return palette;
            }
        }

        /// <summary>A lit URP material (Simple Lit, as the other World builders) with the given texture and colour.</summary>
        public static Material NewLit(string name, Texture tex, Color color)
        {
            Material m;
            if (Template != null) m = new Material(Template);
            else
            {
                var shader = Shader.Find("Universal Render Pipeline/Simple Lit")
                             ?? Shader.Find("Universal Render Pipeline/Lit")
                             ?? Shader.Find("Standard");
                m = new Material(shader);
            }
            m.name = name;
            m.color = color;
            m.mainTexture = tex;
            return m;
        }
    }

    /// <summary>
    /// A web local frame in Unity: origin + the directions of the web object's local x, y and z axes.
    /// Web objects are placed with a yaw about +Y in a right-handed world; Unity's z is the web's -z.
    /// Building geometry from web-local coordinates through this frame can never mirror it.
    /// </summary>
    public struct TrackFrame
    {
        public Vector3 o, ax, ay, az;

        public static TrackFrame FromWeb(float x, float y, float z, float yaw)
        {
            float c = Mathf.Cos(yaw), s = Mathf.Sin(yaw);
            return new TrackFrame
            {
                o = new Vector3(x, y, -z),
                ax = new Vector3(c, 0f, s),     // web R_y(yaw)·(1,0,0) = (cos, 0, -sin), z flipped
                ay = Vector3.up,
                az = new Vector3(s, 0f, -c),    // web R_y(yaw)·(0,0,1) = (sin, 0, cos), z flipped
            };
        }

        /// <summary>Unity point of web-local (x, y, z).</summary>
        public Vector3 P(float x, float y, float z) => o + ax * x + ay * y + az * z;

        /// <summary>Unity direction of web-local (x, y, z).</summary>
        public Vector3 D(float x, float y, float z) => ax * x + ay * y + az * z;
    }

    /// <summary>
    /// Mesh builder for the railway: flat-shaded quads/boxes/cylinders and profiles swept along a TrackLine.
    /// Each face is given an outward direction and wound so that it is a front face from that side
    /// (Unity: clockwise seen from outside), whatever the handedness of the frame it came from.
    /// </summary>
    public sealed class TrackMeshBuilder
    {
        private readonly List<Vector3> verts = new();
        private readonly List<Vector2> uvs = new();
        private readonly List<int>[] subs;
        private readonly Dictionary<int, Color32> tints = new();   // vertex -> colour; every other vertex is white

        public TrackMeshBuilder(int submeshCount)
        {
            subs = new List<int>[submeshCount];
            for (int i = 0; i < submeshCount; i++) subs[i] = new List<int>();
        }

        public int VertexCount => verts.Count;

        private int V(Vector3 p, Vector2 uv)
        {
            verts.Add(p);
            uvs.Add(uv);
            return verts.Count - 1;
        }

        public void Tri(int sub, Vector3 p0, Vector3 p1, Vector3 p2, Vector3 outward, Vector2 uv0, Vector2 uv1, Vector2 uv2)
        {
            int a = V(p0, uv0), b = V(p1, uv1), c = V(p2, uv2);
            var t = subs[sub];
            if (Vector3.Dot(Vector3.Cross(p1 - p0, p2 - p0), outward) >= 0f) { t.Add(a); t.Add(b); t.Add(c); }
            else { t.Add(a); t.Add(c); t.Add(b); }
        }

        /// <summary>Quad p0..p3 in cyclic order, its own 4 vertices.</summary>
        public void Quad(int sub, Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, Vector3 outward,
            Vector2 uv0, Vector2 uv1, Vector2 uv2, Vector2 uv3)
        {
            int a = V(p0, uv0), b = V(p1, uv1), c = V(p2, uv2), d = V(p3, uv3);
            var t = subs[sub];
            if (Vector3.Dot(Vector3.Cross(p2 - p0, p3 - p1), outward) >= 0f)
            {
                t.Add(a); t.Add(b); t.Add(c);
                t.Add(a); t.Add(c); t.Add(d);
            }
            else
            {
                t.Add(a); t.Add(c); t.Add(b);
                t.Add(a); t.Add(d); t.Add(c);
            }
        }

        public void Quad(int sub, Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, Vector3 outward, Vector2 uv) =>
            Quad(sub, p0, p1, p2, p3, outward, uv, uv, uv, uv);

        /// <summary>Closed box centred at c with half extents hx/hy/hz along unit axes ax/ay/az; one colour.</summary>
        public void Box(int sub, Vector3 c, Vector3 ax, Vector3 ay, Vector3 az, float hx, float hy, float hz, Vector2 uv,
            bool skipBottom = false)
        {
            Vector3 x = ax * hx, y = ay * hy, z = az * hz;
            Face(sub, c + x, y, z, x, uv);
            Face(sub, c - x, y, z, -x, uv);
            Face(sub, c + y, x, z, y, uv);
            if (!skipBottom) Face(sub, c - y, x, z, -y, uv);
            Face(sub, c + z, x, y, z, uv);
            Face(sub, c - z, x, y, -z, uv);
        }

        private void Face(int sub, Vector3 centre, Vector3 u, Vector3 v, Vector3 outward, Vector2 uv) =>
            Quad(sub, centre - u - v, centre + u - v, centre + u + v, centre - u + v, outward, uv);

        /// <summary>A web instanced unit box (TrackLayout.BoxItem).</summary>
        public void Box(int sub, in BoxItem it, Vector2 uv)
        {
            TrackFrame f = TrackFrame.FromWeb(it.x, it.y, it.z, it.yaw);
            Box(sub, f.o, f.ax, f.ay, f.az, it.sx / 2f, it.sy / 2f, it.sz / 2f, uv);
        }

        /// <summary>Box by web-local extents in a frame (web ModelBuilder.box([x0,x1],[y0,y1],[z0,z1])).</summary>
        public void BoxExt(int sub, in TrackFrame f, float x0, float x1, float y0, float y1, float z0, float z1, Vector2 uv)
        {
            Vector3 c = f.P((x0 + x1) / 2f, (y0 + y1) / 2f, (z0 + z1) / 2f);
            Box(sub, c, f.ax, f.ay, f.az, Mathf.Abs(x1 - x0) / 2f, Mathf.Abs(y1 - y0) / 2f, Mathf.Abs(z1 - z0) / 2f, uv);
        }

        /// <summary>
        /// Cylinder of the given radius and length centred at c, its axis along the unit vector `axis`
        /// (u, v = any two unit vectors square to it and to each other). Capped at both ends.
        /// </summary>
        public void Cylinder(int sub, Vector3 c, Vector3 axis, Vector3 u, Vector3 v, float radius, float length, int segs, Vector2 uv)
        {
            Vector3 h = axis * (length / 2f);
            for (int i = 0; i < segs; i++)
            {
                float a0 = i * 2f * Mathf.PI / segs, a1 = (i + 1) * 2f * Mathf.PI / segs;
                Vector3 r0 = (u * Mathf.Cos(a0) + v * Mathf.Sin(a0)) * radius;
                Vector3 r1 = (u * Mathf.Cos(a1) + v * Mathf.Sin(a1)) * radius;
                Quad(sub, c - h + r0, c - h + r1, c + h + r1, c + h + r0, r0 + r1, uv);
                Tri(sub, c + h, c + h + r0, c + h + r1, axis, uv, uv, uv);
                Tri(sub, c - h, c - h + r0, c - h + r1, -axis, uv, uv, uv);
            }
        }

        /// <summary>
        /// Sweep a profile along a line (web buildRibbonGeometry). profile = [lat, height] pairs from LEFT to
        /// RIGHT; each profile edge is its own strip (crisp corners). A face looks to the side
        /// (left·dh − up·dlat) of its edge, exactly as the web's winding; inward = the other side (tunnel
        /// linings, the bridge deck box); twoSided = both.
        /// </summary>
        public void Sweep(int sub, TrackLine line, float from, float to, float step, float[] profile, Vector2 uv,
            bool twoSided = false, bool inward = false)
        {
            SweepCore(sub, line, from, to, step, profile, uv, 0f, twoSided, inward);
        }

        /// <summary>As Sweep, with the web's ribbon UVs: u = s / uvScale, v = 0 / 1 across each profile edge.</summary>
        public void SweepTextured(int sub, TrackLine line, float from, float to, float step, float[] profile, float uvScale,
            Func<float, float, Color32> tint = null)
        {
            SweepCore(sub, line, from, to, step, profile, Vector2.zero, uvScale, false, false, tint);
        }

        private void SweepCore(int sub, TrackLine line, float from, float to, float step, float[] profile, Vector2 uv,
            float uvScale, bool twoSided, bool inward, Func<float, float, Color32> tint = null)
        {
            int edges = profile.Length / 2 - 1;
            if (edges < 1 || to <= from) return;
            int n = Mathf.Max(1, Mathf.CeilToInt((to - from) / step));
            int sides = twoSided ? 2 : 1;
            var t = subs[sub];
            int prevBase = -1;
            for (int j = 0; j <= n; j++)
            {
                float s = j == n ? to : from + (to - from) * j / n;
                LineSample p = line.Sample(s);
                var centre = new Vector3(p.x, p.y, -p.z);
                var left = new Vector3(p.lx, 0f, -p.lz);
                int ringBase = verts.Count;
                for (int side = 0; side < sides; side++)
                    for (int e = 0; e < edges; e++)
                        for (int k = 0; k < 2; k++)
                        {
                            float lat = profile[(e + k) * 2], h = profile[(e + k) * 2 + 1];
                            V(centre + left * lat + Vector3.up * h, uvScale > 0f ? new Vector2(s / uvScale, k) : uv);
                            if (tint != null) tints[verts.Count - 1] = tint(lat, s);
                        }
                if (prevBase >= 0)
                {
                    for (int side = 0; side < sides; side++)
                        for (int e = 0; e < edges; e++)
                        {
                            float dl = profile[(e + 1) * 2] - profile[e * 2];
                            float dh = profile[(e + 1) * 2 + 1] - profile[e * 2 + 1];
                            Vector3 outward = left * dh - Vector3.up * dl;
                            if (inward != (side == 1)) outward = -outward;
                            int o = (side * edges + e) * 2;
                            int a = prevBase + o, b = prevBase + o + 1, c = ringBase + o + 1, d = ringBase + o;
                            if (Vector3.Dot(Vector3.Cross(verts[c] - verts[a], verts[d] - verts[b]), outward) >= 0f)
                            {
                                t.Add(a); t.Add(b); t.Add(c);
                                t.Add(a); t.Add(c); t.Add(d);
                            }
                            else
                            {
                                t.Add(a); t.Add(c); t.Add(b);
                                t.Add(a); t.Add(d); t.Add(c);
                            }
                        }
                }
                prevBase = ringBase;
            }
        }

        /// <summary>colours: write vertex colours (white where no tint was given).</summary>
        public Mesh ToMesh(string name, bool colours = false)
        {
            var mesh = new Mesh { name = name };
            if (verts.Count > 65000) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(verts);
            mesh.SetUVs(0, uvs);
            if (colours)
            {
                var cols = new Color32[verts.Count];
                for (int i = 0; i < cols.Length; i++) cols[i] = tints.TryGetValue(i, out var c) ? c : new Color32(255, 255, 255, 255);
                mesh.SetColors(cols);
            }
            mesh.subMeshCount = subs.Length;
            for (int i = 0; i < subs.Length; i++)
                mesh.SetTriangles(subs[i], i, false);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }
    }

    /// <summary>Procedural textures of the track (ports of web world/textures.js canvas drawings).</summary>
    public static class TrackTextures
    {
        /// <summary>web seededRandom(seed) (world/geometry.js): the same numbers in the same order.</summary>
        public sealed class SeededRandom
        {
            private uint a;
            public SeededRandom(uint seed) { a = seed; }

            public double Next()
            {
                unchecked
                {
                    a += 0x6d2b79f5u;
                    uint t = a;
                    t = (t ^ (t >> 15)) * (t | 1u);
                    t ^= t + (t ^ (t >> 7)) * (t | 61u);
                    return (t ^ (t >> 14)) / 4294967296.0;
                }
            }
        }

        /// <summary>
        /// web makeRichBallastTexture(): 512x512, angular crushed granite with dark gaps, lit from the upper left (same
        /// seed and order of random numbers). Hard polygon edges (mipmaps soften them); the web's bump map is not made.
        /// </summary>
        public static Texture2D MakeRichBallast()
        {
            const int size = 512;
            var px = new Color32[size * size];
            Color32 gap = TrackMaterials.Hex("#3a3632");
            for (int i = 0; i < px.Length; i++) px[i] = gap;
            var rnd = new SeededRandom(17);
            double R() => rnd.Next();
            int[][] tones =
            {
                new[] { 128, 124, 118 }, new[] { 112, 108, 103 }, new[] { 142, 138, 131 }, new[] { 98, 95, 92 }, new[] { 120, 118, 116 },
                new[] { 104, 106, 110 }, new[] { 135, 126, 114 }, new[] { 88, 85, 82 }, new[] { 150, 146, 139 },
            };
            var xs = new double[8];
            var ys = new double[8];
            var hit = new double[8];
            void Fill(int n, double cx, double cy, double k, double off, Color32 c)
            {
                double lo = double.MaxValue, hi = double.MinValue;
                for (int i = 0; i < n; i++) { double y = cy + (ys[i] - cy) * k + off; lo = Math.Min(lo, y); hi = Math.Max(hi, y); }
                for (int py = Math.Max(0, (int)Math.Ceiling(lo - 0.5)); py <= Math.Min(size - 1, (int)Math.Floor(hi - 0.5)); py++)
                {
                    double yy = py + 0.5;
                    int m = 0;
                    for (int i = 0; i < n; i++)
                    {
                        int j = (i + 1) % n;
                        double y0 = cy + (ys[i] - cy) * k + off, y1 = cy + (ys[j] - cy) * k + off;
                        if (y0 <= yy == y1 <= yy) continue;
                        double x0 = cx + (xs[i] - cx) * k + off, x1 = cx + (xs[j] - cx) * k + off;
                        hit[m++] = x0 + (x1 - x0) * (yy - y0) / (y1 - y0);
                    }
                    Array.Sort(hit, 0, m);
                    for (int h = 0; h + 1 < m; h += 2)
                        for (int qx = Math.Max(0, (int)Math.Ceiling(hit[h] - 0.5)); qx <= Math.Min(size - 1, (int)Math.Floor(hit[h + 1] - 0.5)); qx++)
                            px[(size - 1 - py) * size + qx] = c;
                }
            }
            void Stone(double cx, double cy, double r)
            {
                int n = 5 + (int)Math.Floor(R() * 3);
                double rot = R() * Math.PI * 2;
                for (int i = 0; i < n; i++)
                {
                    double a = rot + (double)i / n * Math.PI * 2 + (R() - 0.5) * 0.6;
                    double rr = r * (0.7 + R() * 0.45);
                    xs[i] = cx + Math.Cos(a) * rr;
                    ys[i] = cy + Math.Sin(a) * rr * (0.75 + R() * 0.3);
                }
                int[] t = tones[(int)Math.Floor(R() * tones.Length)];
                double v = 0.85 + R() * 0.3;
                Color32 C(double m) => new Color32((byte)Math.Min(255, t[0] * v * m), (byte)Math.Min(255, t[1] * v * m), (byte)Math.Min(255, t[2] * v * m), 255);
                Fill(n, cx, cy, 1, 0, C(0.78));
                Fill(n, cx, cy, 0.78, -r * 0.12, C(1.0));
                Fill(n, cx, cy, 0.4, -r * 0.25, C(1.18));
            }
            void Wrapped(double cx, double cy, double r)
            {
                for (int dx = -size; dx <= size; dx += size)
                    for (int dy = -size; dy <= size; dy += size)
                    {
                        if (cx + dx + r * 1.3 < 0 || cx + dx - r * 1.3 > size || cy + dy + r * 1.3 < 0 || cy + dy - r * 1.3 > size) continue;
                        Stone(cx + dx, cy + dy, r);
                    }
            }
            for (int i = 0; i < 1700; i++) { double x = R() * size, y = R() * size; Wrapped(x, y, 6 + R() * 6); }
            for (int i = 0; i < 1400; i++) { double x = R() * size, y = R() * size; Wrapped(x, y, 3 + R() * 3); }
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, true)
            {
                name = "RichBallast", wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Trilinear, anisoLevel = 4,
            };
            tex.SetPixels32(px);
            tex.Apply(true, true);
            return tex;
        }

        /// <summary>
        /// web makeBallastTexture(): 256x256, base #6f6860, 5200 seeded stone-coloured ellipses (same seed, same
        /// order of random numbers, so the same stones), then the brown stain across the middle. Canvas
        /// anti-aliasing of the stone edges is not reproduced (hard edges; mipmaps soften them).
        /// </summary>
        public static Texture2D MakeBallast()
        {
            const int size = 256;
            var px = new Color32[size * size];
            Color32 baseCol = TrackMaterials.Hex("#6f6860");
            for (int i = 0; i < px.Length; i++) px[i] = baseCol;
            var rand = new SeededRandom(5);
            string[] hex = { "#5a544d", "#857d73", "#9a9288", "#4c4742", "#7a7168", "#a69f95", "#635b52" };
            var tones = new Color32[hex.Length];
            for (int i = 0; i < hex.Length; i++) tones[i] = TrackMaterials.Hex(hex[i]);
            for (int i = 0; i < 5200; i++)
            {
                Color32 tone = tones[(int)Math.Floor(rand.Next() * tones.Length)];
                double x = rand.Next() * size;
                double y = rand.Next() * size;
                double r = 1.2 + rand.Next() * 2.8;
                double ry = r * (0.6 + rand.Next() * 0.5);
                double rot = rand.Next() * Math.PI;
                double cs = Math.Cos(rot), sn = Math.Sin(rot);
                int x0 = Math.Max(0, (int)Math.Floor(x - r - 1)), x1 = Math.Min(size - 1, (int)Math.Ceiling(x + r + 1));
                int y0 = Math.Max(0, (int)Math.Floor(y - r - 1)), y1 = Math.Min(size - 1, (int)Math.Ceiling(y + r + 1));
                for (int py = y0; py <= y1; py++)
                    for (int qx = x0; qx <= x1; qx++)
                    {
                        double dx = qx + 0.5 - x, dy = py + 0.5 - y;
                        double u = (dx * cs + dy * sn) / r, v = (-dx * sn + dy * cs) / ry;
                        if (u * u + v * v <= 1.0) px[py * size + qx] = tone;
                    }
            }
            // linear gradient down the canvas: rgba(60,40,25,0) -> rgba(70,45,25,0.18) at the middle -> rgba(60,40,25,0)
            for (int py = 0; py < size; py++)
            {
                float t = (py + 0.5f) / size;
                float k = 1f - Mathf.Abs(2f * t - 1f);          // 0 at the edges, 1 in the middle
                float alpha = 0.18f * k;
                float gr = 60f + 10f * k, gg = 40f + 5f * k, gb = 25f;
                for (int qx = 0; qx < size; qx++)
                {
                    Color32 c = px[py * size + qx];
                    px[py * size + qx] = new Color32(
                        (byte)Mathf.RoundToInt(c.r + (gr - c.r) * alpha),
                        (byte)Mathf.RoundToInt(c.g + (gg - c.g) * alpha),
                        (byte)Mathf.RoundToInt(c.b + (gb - c.b) * alpha), 255);
                }
            }
            // canvas row 0 is the TOP; Texture2D row 0 is the bottom (three.js flipY does the same)
            var flipped = new Color32[px.Length];
            for (int py = 0; py < size; py++)
                Array.Copy(px, py * size, flipped, (size - 1 - py) * size, size);
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, true)
            {
                name = "Ballast", wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Trilinear, anisoLevel = 4,
            };
            tex.SetPixels32(flipped);
            tex.Apply(true, true);
            return tex;
        }
    }
}
