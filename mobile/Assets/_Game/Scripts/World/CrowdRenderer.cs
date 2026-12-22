// CrowdRenderer — draws the people of CrowdPlan (platforms, village children) and of the rich scenery (villagers,
// farmers, track gangs), plus the passengers of Train/BoardingView.cs. All motion is in the shader; every frame
// this only chooses who is near enough and in front of the camera, and issues two instanced draws: the full person
// near the camera, the simple one beyond (Graphics.DrawMeshInstanced; Unity splits large batches). No garbage.
//
// How many people per tier is a mobile choice (the web has more; CrowdDensity uses the web's own preset steps):
//   Low    density 0.25, 12 full + 50 simple, seen to 90 m, no shadows
//   Medium density 0.45, 40 full + 200 simple, seen to 220 m
//   High   density 0.75, 80 full + 400 simple, seen to 350 m; the full ones cast shadows

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public sealed class CrowdRenderer : MonoBehaviour
    {
        public static float Density => QualityTier.Current switch { Tier.Low => 0.25f, Tier.High => 0.75f, _ => 0.45f };

        private sealed class Group
        {
            public Vector3 centre;
            public float extent;
            public Matrix4x4[] m;     // world, web-person frame with x negated
            public Vector3[] pos, dir; // where they stand; direction a walker walks (world, scaled as the shader does)
            public Vector4[] p0, p1;
        }

        private const int Cap = 512; // per draw call (Unity splits further if the device's buffers are small)
        private readonly List<Group> groups = new List<Group>();
        private readonly Matrix4x4[] nearM = new Matrix4x4[Cap], farM = new Matrix4x4[Cap];
        private readonly Vector4[] near0 = new Vector4[Cap], near1 = new Vector4[Cap], far0 = new Vector4[Cap], far1 = new Vector4[Cap];
        private MaterialPropertyBlock nearBlock, farBlock;
        private Material material;
        private int nNear, nFar;
        private float farScale = 1f, nearScale = 1f;
        private static readonly int P0 = Shader.PropertyToID("_P0"), P1 = Shader.PropertyToID("_P1");
        private static readonly int GlobalId = Shader.PropertyToID("_BharatCrowd"), TrainId = Shader.PropertyToID("_BharatCrowdTrain");

        public int PeopleCount { get; private set; }
        /// <summary>People drawn this frame (full, simple).</summary>
        public (int full, int simple) Drawn { get; private set; }
        /// <summary>Route positions of the waving children (the audio plays their shouts, web KID_SPOTS).</summary>
        public readonly List<float> kidSpots = new List<float>();

        public void Build(Route route, IReadOnlyList<StationModel> stations, bool doubleLine, SceneryBuilder scenery)
        {
            groups.Clear();
            kidSpots.Clear();
            PeopleCount = 0;
            if (material == null)
            {
                var shader = Resources.Load<Shader>("BharatRailCrowd");
                if (shader == null) return;
                material = new Material(shader) { name = "Crowd", enableInstancing = true };
            }
            nearBlock ??= new MaterialPropertyBlock();
            farBlock ??= new MaterialPropertyBlock();
            float density = Density;

            for (int i = 0; i < stations.Count; i++)
            {
                var st = stations[i].input;
                var list = CrowdPlan.Station(st, stations[i].floor, density, (uint)(100 + i), doubleLine);
                var q = route.Sample((float)st.centerS);
                AddGroup(list, TrackFrame.FromWeb(q.x, (float)st.elevation, q.z, -q.heading));
            }

            if (scenery != null && scenery.World != null)
            {
                var world = new TrackFrame { o = Vector3.zero, ax = Vector3.right, ay = Vector3.up, az = Vector3.back };
                AddCells(CrowdPlan.Trackside(scenery.World, density, kidSpots), 1000, world);
                string script = scenery.World.R.stations.Length > 0 ? scenery.World.R.stations[0].regionalScript : null;
                var villagers = new List<CrowdPerson>(scenery.Villagers.Count);
                foreach (var v in scenery.Villagers) villagers.Add(CrowdPlan.From(v, script, 0.1)); // villages are dark at night
                AddCells(villagers, 600, world);
            }
            Debug.Log($"[Crowd] {PeopleCount} people in {groups.Count} crowds, density {density:0.##}, {kidSpots.Count} groups of children by the line at s = {string.Join(" ", kidSpots)}");
        }

        private void AddCells(List<CrowdPerson> people, double size, TrackFrame frame)
        {
            var cells = new Dictionary<(int, int), List<CrowdPerson>>();
            foreach (var p in people)
            {
                var key = ((int)System.Math.Floor(p.x / size), (int)System.Math.Floor(p.z / size));
                if (!cells.TryGetValue(key, out var list)) cells[key] = list = new List<CrowdPerson>();
                list.Add(p);
            }
            foreach (var list in cells.Values) AddGroup(list, frame);
        }

        private void AddGroup(List<CrowdPerson> list, TrackFrame f)
        {
            int n = list.Count;
            if (n == 0) return;
            var g = new Group { m = new Matrix4x4[n], pos = new Vector3[n], dir = new Vector3[n], p0 = new Vector4[n], p1 = new Vector4[n] };
            for (int i = 0; i < n; i++)
            {
                var p = list[i];
                g.m[i] = PersonMatrix(f, p.x, p.y, p.z, p.yaw, p.scale, out g.pos[i], out g.dir[i]);
                Pack(p, out g.p0[i], out g.p1[i]);
                g.centre += g.pos[i] / n;
            }
            for (int i = 0; i < n; i++)
                g.extent = Mathf.Max(g.extent, Vector3.Distance(g.centre, g.pos[i]) + (list[i].anim == CrowdPlan.Walk ? (float)list[i].range : 0f));
            groups.Add(g);
            PeopleCount += n;
        }

        /// <summary>Matrix of a person at web-local (x, y, z, yaw) of the frame f. forward = its web +x, scaled.</summary>
        public static Matrix4x4 PersonMatrix(in TrackFrame f, double x, double y, double z, double yaw, double scale, out Vector3 pos, out Vector3 forward)
        {
            float c = (float)(System.Math.Cos(yaw) * scale), s = (float)(System.Math.Sin(yaw) * scale), k = (float)scale;
            pos = f.P((float)x, (float)y, (float)z);
            forward = f.D(c, 0, -s);
            return new Matrix4x4(-forward, f.ay * k, f.D(s, 0, c), new Vector4(pos.x, pos.y, pos.z, 1f));
        }

        /// <summary>The two instanced vectors of the shader (see BharatRailCrowd.shader).</summary>
        public static void Pack(in CrowdPerson p, out Vector4 a, out Vector4 b)
        {
            int flags = (p.sari ? 1 : 0) + (p.headLoad ? 2 : 0) + (p.bag ? 4 : 0) + p.hair * 8 + p.beard * 32 + p.garment * 128
                        + Mathf.RoundToInt(Mathf.Clamp01((float)p.light) * 15f) * 512;
            a = new Vector4(p.top, p.bottom, p.skin, flags);
            b = new Vector4((float)p.speed, (float)p.range, (float)p.phase, p.anim);
        }

        /// <summary>Starts a frame: picks the visible people. Then BoardingView may <see cref="Add"/> its own, then <see cref="Draw"/>.</summary>
        public void Pick(Camera cam, float time)
        {
            nNear = nFar = 0;
            if (material == null || cam == null) return;
            Tier tier = QualityTier.Current;
            int nearMax = tier == Tier.Low ? 12 : tier == Tier.High ? 80 : 40;
            int farMax = tier == Tier.Low ? 50 : tier == Tier.High ? 400 : 200;
            float nearD = (tier == Tier.Low ? 15f : tier == Tier.High ? 45f : 30f) * nearScale;
            float farD = (tier == Tier.Low ? 90f : tier == Tier.High ? 350f : 220f) * farScale;
            Vector3 eye = cam.transform.position, ahead = cam.transform.forward;
            float halfV = cam.fieldOfView * 0.5f * Mathf.Deg2Rad;
            float corner = Mathf.Atan(Mathf.Tan(halfV) * Mathf.Sqrt(1f + cam.aspect * cam.aspect)); // a cone round the view
            float cosView = Mathf.Cos(Mathf.Min(corner + 0.03f, 1.5f));
            int wantNear = 0, wantFar = 0;

            foreach (var g in groups)
            {
                if ((eye - g.centre).magnitude - g.extent > farD) continue;
                for (int i = 0; i < g.pos.Length; i++)
                {
                    Vector3 p = g.pos[i];
                    if ((int)g.p1[i].w == CrowdPlan.Walk) p += g.dir[i] * Travel(g.p1[i], time);
                    p.y += 1f;
                    Vector3 to = p - eye;
                    float d = to.magnitude;
                    if (d > farD || (d > 4f && Vector3.Dot(to, ahead) < cosView * d - 1.5f)) continue;
                    if (d < nearD)
                    {
                        wantNear++;
                        if (nNear < nearMax) { nearM[nNear] = g.m[i]; near0[nNear] = g.p0[i]; near1[nNear++] = g.p1[i]; continue; }
                    }
                    wantFar++;
                    if (nFar < farMax) { farM[nFar] = g.m[i]; far0[nFar] = g.p0[i]; far1[nFar++] = g.p1[i]; }
                }
            }
            // more people than the budget: see a little less far (the nearest must never be the ones left out)
            farScale = Mathf.Clamp(farScale * (wantFar > farMax ? 0.95f : wantFar < farMax * 0.85f ? 1.02f : 1f), 0.2f, 1f);
            nearScale = Mathf.Clamp(nearScale * (wantNear > nearMax ? 0.95f : wantNear < nearMax * 0.8f ? 1.02f : 1f), 0.2f, 1f);
        }

        /// <summary>One more person this frame, drawn in full (boarding passengers).</summary>
        public void Add(in Matrix4x4 m, Vector4 p0, Vector4 p1)
        {
            if (nNear >= Cap) return;
            nearM[nNear] = m; near0[nNear] = p0; near1[nNear++] = p1;
        }

        /// <summary>Must run in Update (the self-test renders its shots before the frame's own camera).</summary>
        public void Draw(float time, Vector3 train, bool trainMoving, float night, float lamps)
        {
            Drawn = (nNear, nFar);
            if (material == null) return;
            Shader.SetGlobalVector(GlobalId, new Vector4(time, trainMoving ? 1f : 0f, 0.07f - 0.04f * night, 0.16f * lamps * night)); // web 0.34; the platforms here have no lamp light pools, so people must not outshine them
            Shader.SetGlobalVector(TrainId, train);
            if (nNear > 0)
            {
                nearBlock.SetVectorArray(P0, near0);
                nearBlock.SetVectorArray(P1, near1);
                var cast = QualityTier.Current == Tier.High ? UnityEngine.Rendering.ShadowCastingMode.On : UnityEngine.Rendering.ShadowCastingMode.Off;
                Graphics.DrawMeshInstanced(PersonMesh.Full, 0, material, nearM, nNear, nearBlock, cast, true);
            }
            if (nFar > 0)
            {
                farBlock.SetVectorArray(P0, far0);
                farBlock.SetVectorArray(P1, far1);
                Graphics.DrawMeshInstanced(PersonMesh.Simple, 0, material, farM, nFar, farBlock, UnityEngine.Rendering.ShadowCastingMode.Off, true);
            }
        }

        /// <summary>How far a walker is along its beat now (web localNow; the shader does the same sum).</summary>
        private static float Travel(Vector4 p1, float time)
        {
            float sp = Mathf.Max(p1.x, 0.1f), tw = p1.y / sp;
            const float tt = 0.9f;
            float u = Mathf.Repeat(time + p1.z * 37f, 2f * (tw + tt));
            return u < tw ? u * sp : u < tw + tt ? p1.y : u < 2f * tw + tt ? p1.y - (u - tw - tt) * sp : 0f;
        }

        private void OnDestroy() { if (material != null) Destroy(material); }
    }
}
