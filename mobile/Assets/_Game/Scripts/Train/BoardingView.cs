// BoardingView — draws a halt of the player's train (web Train.jsx updateBoardingDoors / updateBoardingWalkers): the
// platform-side doors open, people get off, then others get on. The rules are Simulation/Boarding.cs
// (golden-tested); this only places them. The boxes and the people are drawn instanced:
//   doorways and door leaves  one draw each (LHB / ICF: the leaf opens inward, so only its edge shows)
//   Vande Bharat leaves       the model's own Door_* nodes, slid out and along: one draw per leaf, only while open
//   people                    added to the crowd's full-detail batch (World/CrowdRenderer.cs)
// Nothing is drawn unless the train stands at a platform. Coaches of a long rake off the platform keep theirs shut.

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using BharatRailSim.World;

namespace BharatRailSim.Train
{
    public sealed class BoardingView
    {
        private const float DoorOpenS = 1.4f; // web DOOR_OPEN_S
        private const int Slots = 80;

        private readonly TrainController train;
        private readonly StationJson[] stations;
        private readonly CoachDoorDef[] doors; // per vehicle, null = none
        private readonly List<WalkerPlan> plan;
        private readonly Vector4[] p0, p1;
        private readonly double[] scale;
        private readonly Matrix4x4[] ways = new Matrix4x4[Slots], leaves = new Matrix4x4[Slots];
        private readonly Mesh wayMesh, leafMesh, vanLeafMesh; // vanLeaf: doors with a colour of their own (the grey LSLRD)
        private readonly Matrix4x4[] vanLeaves;
        private readonly Material material;
        private readonly GlbModel[] slide = new GlbModel[4]; // FL, FR, RL, RR
        private float open;
        private int side;

        public BoardingView(TrainController train, RouteJson route, string script)
        {
            this.train = train;
            stations = route.stations;
            doors = new CoachDoorDef[train.VehicleCount];
            int doorCount = 0, leafPaint = 0x6b6f75, vanPaint = -1;
            bool slides = false;
            for (int i = 0; i < doors.Length; i++)
            {
                var spec = train.Vehicle(i).spec;
                CoachDoorDef d = null;
                if (spec.kind == VehicleKind.Coach) d = string.IsNullOrEmpty(spec.van) ? ConfigLoader.CoachDoors(spec.type) : spec.van == "eog" ? null : ConfigLoader.CoachDoors(spec.type + "-" + spec.van);
                else if (spec.kind == VehicleKind.Locomotive && !string.IsNullOrEmpty(ConfigLoader.LocoFor(spec.locoId)?.trainset)) d = ConfigLoader.CoachDoors("vbCab");
                doors[i] = d;
                if (d == null) continue;
                doorCount += d.xs.Length;
                slides |= d.style == "slide";
                if (!string.IsNullOrEmpty(d.paint) && ColorUtility.TryParseHtmlString(d.paint, out var own))
                {
                    var o = (Color32)own;
                    vanPaint = o.r << 16 | o.g << 8 | o.b;
                    continue;
                }
                if (spec.kind == VehicleKind.Coach) leafPaint = CoachBodies.Paint(spec.livery);
            }

            // web: 36 x crowd density people, its own random stream
            int max = Mathf.FloorToInt(36f * CrowdRenderer.Density + 0.5f);
            var rand = StationPlan.SeededRandom(91);
            plan = Boarding.PlanWalkers(doorCount, max, rand);
            p0 = new Vector4[plan.Count];
            p1 = new Vector4[plan.Count];
            scale = new double[plan.Count];
            for (int i = 0; i < plan.Count; i++)
            {
                var p = CrowdPlan.Boarder(rand, plan[i].alight, script);
                p.speed = Boarding.WalkSpeed;
                CrowdRenderer.Pack(p, out p0[i], out p1[i]);
                scale[i] = p.scale;
            }

            if (doorCount == 0) return;
            material = LinesideModel.NewTrackMaterial("BoardingDoors", Texture2D.whiteTexture);
            wayMesh = Box(0x1c1d20, 1f);
            leafMesh = Box(leafPaint, 0.9f); // web: the livery colour, a shade darker (0.8 of the linear value)
            if (vanPaint >= 0)
            {
                vanLeafMesh = Box(vanPaint, 0.9f);
                vanLeaves = new Matrix4x4[Slots];
            }
            if (!slides) return;
            string[] names = { "Door_FL", "Door_FR", "Door_RL", "Door_RR" };
            string file = ConfigLoader.CoachModelFor("vb-white")?.file;
            for (int k = 0; k < 4 && file != null; k++) slide[k] = VehicleModels.LoadNode("Stock", file, names[k], true);
        }

        private static Mesh Box(int rgb, float k)
        {
            var m = Object.Instantiate(Resources.GetBuiltinResource<Mesh>("Cube.fbx"));
            m.name = "BoardingDoor";
            var c = new Color32((byte)(((rgb >> 16) & 255) * k), (byte)(((rgb >> 8) & 255) * k), (byte)((rgb & 255) * k), 255);
            var cols = new Color32[m.vertexCount];
            for (int i = 0; i < cols.Length; i++) cols[i] = c;
            m.colors32 = cols;
            return m;
        }

        /// <summary>Web vehicle frame (x forward, y up, z right) → the vehicle's Unity frame (z forward, x right).</summary>
        private static Matrix4x4 Local(in DoorPart p, float depth)
        {
            var q = Quaternion.Euler(0f, -(float)p.yaw * Mathf.Rad2Deg, 0f);
            return Matrix4x4.TRS(new Vector3((float)p.z, (float)p.y, (float)p.x), q, new Vector3(depth, (float)p.h, (float)p.w));
        }

        /// <summary>Every frame, from Update, between crowd.Pick and crowd.Draw. s = drawn position of the train's front.</summary>
        public void Tick(in BoardingState b, bool playing, bool cabView, double s, float dt, CrowdRenderer crowd)
        {
            if (material == null) return;
            float target = playing && b.doors > 0 && b.side != 0 ? 1f : 0f;
            open = Mathf.MoveTowards(open, target, Mathf.Min(dt, 0.1f) / DoorOpenS);
            if (open > 0.01f && b.side != 0) side = b.side; // kept while the doors shut
            bool walkers = b.phase != BoardingPhase.None && b.side != 0;
            if (open <= 0.01f && !walkers) return;

            double from = double.NegativeInfinity, to = double.PositiveInfinity;
            if (b.stationId != null)
                foreach (var st in stations) if (st.id == b.stationId) { from = st.platformStart; to = st.platformEnd; }
            float eased = open * open * (3f - 2f * open);
            int nWay = 0, nLeaf = 0, nVan = 0, doorIndex = 0;
            for (int i = 0; i < doors.Length; i++)
            {
                var d = doors[i];
                if (d == null) continue;
                var v = train.Vehicle(i);
                Matrix4x4 world = train.VehicleTransform(i).localToWorldMatrix;
                int turn = v.reverseHeading ? -1 : 1;
                bool hidden = cabView && i == 0; // its body is hidden in the cab view
                foreach (double x in d.xs)
                {
                    bool along = Boarding.AlongPlatform(s - v.offset + turn * x, from, to);
                    if (along && walkers) Walkers(b, d, doorIndex, x, -b.side * turn, world, crowd, s - v.offset);
                    doorIndex++;
                    if (!along || hidden || open <= 0.01f) continue;
                    int zSign = -side * turn;
                    var p = Boarding.DoorPose(d, x, zSign, eased);
                    if (p.doorway.shown && nWay < Slots) ways[nWay++] = world * Local(p.doorway, 0.012f);
                    if (!p.leaf.shown) continue;
                    var leaf = d.style == "slide" ? slide[(x > 0 ? 0 : 2) + (zSign < 0 ? 0 : 1)] : null;
                    if (leaf != null)
                    {
                        // the model's own leaf, moved from where it sits closed
                        var m = world * Matrix4x4.Translate(new Vector3((float)(p.leaf.z - zSign * (d.z + 0.02)), 0f, (float)(p.leaf.x - x)));
                        for (int k = 0; k < leaf.materials.Length; k++) Graphics.DrawMesh(leaf.mesh, m, leaf.materials[k], 0, null, k, null, false, true);
                    }
                    else if (vanLeaves != null && !string.IsNullOrEmpty(d.paint)) { if (nVan < Slots) vanLeaves[nVan++] = world * Local(p.leaf, 0.045f); }
                    else if (nLeaf < Slots) leaves[nLeaf++] = world * Local(p.leaf, 0.045f);
                }
            }
            if (nWay > 0) Graphics.DrawMeshInstanced(wayMesh, 0, material, ways, nWay, null, UnityEngine.Rendering.ShadowCastingMode.Off, true);
            if (nLeaf > 0) Graphics.DrawMeshInstanced(leafMesh, 0, material, leaves, nLeaf, null, UnityEngine.Rendering.ShadowCastingMode.Off, true);
            if (nVan > 0) Graphics.DrawMeshInstanced(vanLeafMesh, 0, material, vanLeaves, nVan, null, UnityEngine.Rendering.ShadowCastingMode.Off, true);
        }

        private static readonly bool log = System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-halt") >= 0; // self-test

        private void Walkers(in BoardingState b, CoachDoorDef d, int door, double x, int zSign, in Matrix4x4 world, CrowdRenderer crowd, double s)
        {
            for (int i = 0; i < plan.Count; i++)
            {
                var w = plan[i];
                if (w.door != door || !Boarding.WalkerPose(w, d, x, zSign, b, out var at)) continue;
                var frame = new TrackFrame { o = Vector3.zero, ax = Vector3.forward, ay = Vector3.up, az = Vector3.right };
                var m = world * CrowdRenderer.PersonMatrix(frame, at.x, at.y, at.z, at.yaw, scale[i], out _, out _);
                var pose = p1[i];
                pose.w = at.moving ? CrowdPlan.WalkInPlace : CrowdPlan.Stand;
                crowd.Add(m, p0[i], pose);
                if (log && Time.frameCount % 60 == 0) Debug.Log($"[walker] {i} {(w.alight ? "alight" : "board")} s={s + at.x:0.0} z={at.z:0.0} y={at.y:0.00} moving={at.moving} openT={b.openT:0.0}");
            }
        }
    }
}
