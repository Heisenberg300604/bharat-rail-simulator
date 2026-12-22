// LinesideModels — the web's Blender lineside models (web/public/assets/models/lineside: ohe-mast, signal-cls,
// tamping-machine, tower-car), converted into Resources/Models/Lineside, and what draws them:
//   * LinesideModel: one mesh + one BharatRail/Track material (each model has ONE palette texture)
//   * RangeInstancer: many copies in one instanced draw, only those inside a route-distance window
//   * TrackMachines: the tamping machine and the OHE tower car parked in station loops (web TrackMachines.jsx)

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using BharatRailSim.Train;

namespace BharatRailSim.World
{
    public sealed class LinesideModel
    {
        public Mesh mesh;
        public Material material;
        private static readonly Dictionary<string, LinesideModel> cache = new();
        private static Shader shader;

        /// <summary>A material of the BharatRail/Track shader (texture x vertex colour, instanced).</summary>
        public static Material NewTrackMaterial(string name, Texture tex)
        {
            if (shader == null) shader = Resources.Load<Shader>("BharatRailTrack");
            if (shader == null) return null;
            return new Material(shader) { name = name, mainTexture = tex, enableInstancing = true };
        }

        /// <summary>
        /// Resources/Models/Lineside/&lt;file&gt;.glb, or null. The mesh is in the web model's frame with web x negated
        /// (glTFast), centred along x and z as the web's loadMergedModel does; place it with <see cref="Matrix"/>.
        /// </summary>
        public static LinesideModel Load(string file)
        {
            if (cache.TryGetValue(file, out var m) && (m == null || m.mesh != null)) return m;
            m = null;
            var glb = VehicleModels.Load("Lineside", file);
            if (glb?.mesh != null && glb.materials.Length > 0)
            {
                var mat = NewTrackMaterial("Lineside_" + file, glb.materials[0].GetTexture("_BaseMap"));
                if (mat != null)
                {
                    if (glb.mesh.colors32.Length != glb.mesh.vertexCount) // the shader multiplies by the vertex colour
                    {
                        var white = new Color32[glb.mesh.vertexCount];
                        for (int i = 0; i < white.Length; i++) white[i] = new Color32(255, 255, 255, 255);
                        glb.mesh.colors32 = white;
                    }
                    m = new LinesideModel { mesh = glb.mesh, material = mat };
                }
            }
            cache[file] = m;
            return m;
        }

        /// <summary>World matrix of a web-placed model (web position + yaw); shiftZ moves it along the web model's z.</summary>
        public static Matrix4x4 Matrix(float x, float y, float z, float yaw, float shiftZ = 0f)
        {
            TrackFrame f = TrackFrame.FromWeb(x, y, z, yaw);
            Vector3 o = f.o + f.az * shiftZ;
            return new Matrix4x4(-f.ax, f.ay, f.az, new Vector4(o.x, o.y, o.z, 1f));
        }
    }

    /// <summary>Copies of one mesh, sorted along the route; draws only those with from &lt;= s &lt; to (no garbage per frame).</summary>
    public sealed class RangeInstancer : MonoBehaviour
    {
        private Mesh mesh;
        private Material material;
        private float[] at;
        private Matrix4x4[] all;
        private readonly Matrix4x4[] shown = new Matrix4x4[1023];
        private int count, first = -1;
        public int Shown => count;

        /// <summary>items must be sorted by s.</summary>
        public void Set(Mesh mesh, Material material, List<(float s, Matrix4x4 m)> items)
        {
            this.mesh = mesh;
            this.material = material;
            items.Sort((a, b) => a.s.CompareTo(b.s));
            at = new float[items.Count];
            all = new Matrix4x4[items.Count];
            for (int i = 0; i < items.Count; i++) { at[i] = items[i].s; all[i] = items[i].m; }
            count = 0;
            first = -1;
        }

        /// <summary>Call every frame (Update): picks the copies in the window and draws them.</summary>
        public void SetRange(float from, float to)
        {
            if (all == null) return;
            int a = Lower(from), b = Lower(to);
            int n = Mathf.Min(b - a, shown.Length);
            if (a != first || n != count)
            {
                first = a;
                count = n;
                if (n > 0) System.Array.Copy(all, a, shown, 0, n);
            }
            if (count > 0 && mesh != null && material != null)
                Graphics.DrawMeshInstanced(mesh, 0, material, shown, count, null, UnityEngine.Rendering.ShadowCastingMode.Off, true);
        }

        private int Lower(float s)
        {
            int lo = 0, hi = at.Length;
            while (lo < hi) { int mid = (lo + hi) >> 1; if (at[mid] < s) lo = mid + 1; else hi = mid; }
            return lo;
        }
    }

    /// <summary>
    /// Web TrackMachines.jsx (Rich scenery): a tamping machine on the first free loop of the route, an OHE tower car
    /// on the second, on the loop's straight just beyond the platform. Which and where are game assumptions.
    /// Cost: 1 draw each while within the view distance.
    /// </summary>
    public sealed class TrackMachines : MonoBehaviour
    {
        public struct Spot { public string file, line; public float s, x, y, z, yaw; }

        private readonly List<(GameObject go, float s)> machines = new();

        public static List<Spot> Plan(RouteJson r, IReadOnlyList<TrackLine> lines)
        {
            var taken = new HashSet<string>();
            if (r.parkedTrains != null) foreach (var p in r.parkedTrains) taken.Add(p.line);
            var free = new List<(StationJson st, StationTrackJson t, TrackLine line)>();
            foreach (var st in r.stations ?? System.Array.Empty<StationJson>())
                foreach (var t in st.layout?.tracks ?? System.Array.Empty<StationTrackJson>())
                {
                    if (t.id != "T3" && t.id != "T4") continue;
                    string id = st.id + "-" + t.id;
                    if (taken.Contains(id)) continue;
                    foreach (var l in lines) if (l.id == id) { free.Add((st, t, l)); break; }
                }
            var spots = new List<Spot>();
            foreach (var (file, length) in new[] { ("tamping-machine", 24.8f), ("tower-car", 18.9f) })
                for (int i = 0; i < free.Count; i++)
                {
                    var (st, t, line) = free[i];
                    float half = length / 2f + 2f;
                    bool Parallel(float s) => s - half > line.from && s + half < line.to
                        && Mathf.Abs(line.OffsetAt(s - half) - t.offset) < 0.02f && Mathf.Abs(line.OffsetAt(s) - t.offset) < 0.02f
                        && Mathf.Abs(line.OffsetAt(s + half) - t.offset) < 0.02f;
                    float at = st.platformEnd + 15f + half;
                    if (!Parallel(at)) at = st.platformStart - 15f - half;
                    if (!Parallel(at)) continue;
                    LineSample p = line.Sample(at);
                    spots.Add(new Spot { file = file, line = line.id, s = at, x = p.x, y = p.y + TrackBuilder.RailTop, z = p.z, yaw = -p.heading });
                    free.RemoveAt(i);
                    break;
                }
            return spots;
        }

        public void Build(RouteJson r, IReadOnlyList<TrackLine> lines, bool rich)
        {
            foreach (var m in machines) Destroy(m.go);
            machines.Clear();
            if (!rich) return;
            foreach (var sp in Plan(r, lines))
            {
                var model = LinesideModel.Load(sp.file);
                if (model == null) continue;
                var go = new GameObject("Machine_" + sp.file);
                go.transform.SetParent(transform, false);
                Matrix4x4 m = LinesideModel.Matrix(sp.x, sp.y, sp.z, sp.yaw);
                go.transform.SetPositionAndRotation(m.GetPosition(), m.rotation);
                go.AddComponent<MeshFilter>().sharedMesh = model.mesh;
                go.AddComponent<MeshRenderer>().sharedMaterial = model.material;
                machines.Add((go, sp.s));
                Debug.Log($"[machines] {sp.file} on {sp.line} at s = {sp.s:0}");
            }
        }

        public void Cull(float cameraS, float distance)
        {
            foreach (var (go, s) in machines)
            {
                bool on = Mathf.Abs(s - cameraS) < distance;
                if (go.activeSelf != on) go.SetActive(on);
            }
        }
    }
}
