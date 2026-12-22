// OtherTrains — draws every train that is not the player's: the parked rakes on station yard lines and the AI
// trains on the DOWN line. With RakePlacer (below; shared with TrainController) it is the C# port of the
// per-frame half of web/src/game/components/Train/Train.jsx: updateAll, poseVehicle, ensureGear, addLocoGlows
// and the LOD rules. The list of vehicles is Train/RakeLayout.cs (web buildVehicleList).
//
// Use (from Core/DrivingScene):
//   otherTrains.Build(routeJson, track.Lines, settings.coachLivery);   // once per leg; builds no GameObject yet
//   otherTrains.BuildNear(cameraPos, viewDistance);                    // optional, on the loading screen
//   otherTrains.Tick(gm.State.run, cameraPos, night, viewDistance);    // every frame (Update), after the sim
//
// Mobile cost design (the web draws every train as instances; here each vehicle is a GameObject):
//  - a vehicle's GameObject is built only when it first comes within viewDistance + 60 m of the camera
//    (at most `buildsPerFrame` a frame) and is switched off beyond that distance (web: `inRange`, camera.far + 60);
//  - a whole train is skipped with ONE test (its middle against viewDistance + half its length), so a goods
//    train 15 km away costs one track sample a frame, a parked one nothing;
//  - a pose is recomputed only when the vehicle moved (web poseVehicle cache): parked and waiting trains cost a
//    distance test per vehicle and nothing else;
//  - no per-frame allocation.

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using BharatRailSim.World;

namespace BharatRailSim.Train
{
    public sealed class OtherTrains : MonoBehaviour
    {
        [Header("Web quality preset switches (gameConfig.js QUALITY); -1 = not set (web: undefined)")]
        [Tooltip("coachModelLod: 0 = always the procedural coach body; -1 = COACH_MODELS lodM / COACH_MODEL_LOD_M")]
        public float coachModelLod = -1f;
        [Tooltip("locoModelLod (m): other trains' GLB locos only this close; -1 = at any distance")]
        public float locoModelLod = -1f;
        [Tooltip("wagonModelLod (m): GLB wagons and brake vans only this close; -1 = at any distance")]
        public float wagonModelLod = -1f;
        [Tooltip("Vehicle GameObjects built per frame when a train comes into view")]
        public int buildsPerFrame = 2;

        private struct Group
        {
            public int first, count;
            public RakeOwner owner;
            public int trainIndex;
            public TrackLine line;
            public double length;      // front of the loco to the rear of the last vehicle
            public int dir;            // -1 runs towards s = 0 (down line), +1 towards higher s (an extra up line)
            public double startFront;  // AI: where it waits before the run starts (web AI_TRAINS[i].startFront)
            public double midS;        // route distance of the train's middle, when midPos was computed
            public Vector3 midPos;
            public bool shown;
        }

        private readonly List<PlacedVehicle> vehicles = new();
        private Group[] groups = new Group[0];

        /// <summary>All other vehicles, in web list order (parked trains, then AI trains).</summary>
        public int VehicleCount => vehicles.Count;
        /// <summary>The drawn vehicle, or null while it has not come into view yet.</summary>
        public VehicleVisual Visual(int i) => i >= 0 && i < vehicles.Count ? vehicles[i].visual : null;
        public RakeVehicle Vehicle(int i) => vehicles[i].def;
        /// <summary>How many vehicle GameObjects exist / are switched on now (for the cost log).</summary>
        public int BuiltCount { get; private set; }
        public int ActiveCount { get; private set; }

        /// <summary>
        /// Lay out the parked and AI trains of route r (web buildVehicleList parts 2 and 3). `lines` =
        /// TrackBuilder.Lines. playerConsistId decides the 'contrast' livery of parked rakes. Destroys what a
        /// previous Build drew. Builds no GameObject: Tick (or BuildNear) does, when a train comes into view.
        /// </summary>
        /// extraLines (Rich scenery): MT1 lines; their trains (route.extraTraffic) are laid out too.
        public void Build(RouteJson r, IReadOnlyList<TrackLine> lines, string playerConsistId, IReadOnlyList<TrackLine> extraLines = null)
        {
            Clear();
            if (r == null || lines == null) return;
            var byId = new Dictionary<string, TrackLine>();
            TrackLine down = null;
            for (int i = 0; i < lines.Count; i++)
            {
                byId[lines[i].id] = lines[i];
                if (lines[i].isDown) down = lines[i];
            }

            var list = new List<RakeVehicle>();
            RakeLayout.AddParked(list, r.parkedTrains, playerConsistId, byId.Keys);
            RakeLayout.AddAi(list, r.aiTrains, r.@double && down != null);
            if (extraLines != null && extraLines.Count > 0)
            {
                foreach (var l in extraLines) byId[l.id] = l;
                RakeLayout.AddExtra(list, r.extraTraffic, r.extraLines, r.@double);
            }

            var gs = new List<Group>();
            for (int i = 0; i < list.Count; i++)
            {
                var d = list[i];
                var line = d.owner == RakeOwner.Ai ? down : byId[d.line];
                vehicles.Add(new PlacedVehicle { def = d, line = line });
                if (gs.Count == 0 || gs[gs.Count - 1].owner != d.owner || gs[gs.Count - 1].trainIndex != d.trainIndex)
                {
                    gs.Add(new Group
                    {
                        first = i, owner = d.owner, trainIndex = d.trainIndex, line = line, midS = double.NaN, dir = d.reverseHeading ? -1 : 1,
                        startFront = d.owner == RakeOwner.Ai ? RunGeometry.Widen(r.aiTrains[d.trainIndex].startFront) : 0,
                    });
                }
                var g = gs[gs.Count - 1];
                g.count++;
                // rear of this vehicle, metres behind the train's front
                double back = d.owner == RakeOwner.Ai || d.owner == RakeOwner.Extra
                    ? d.offsetFromFront + d.spec.length * 0.5
                    : list[g.first].centerS + list[g.first].spec.length * 0.5 - (d.centerS - d.spec.length * 0.5);
                if (back > g.length) g.length = back;
                gs[gs.Count - 1] = g;
            }
            groups = gs.ToArray();
        }

        /// <summary>Destroy every drawn vehicle and forget the list.</summary>
        public void Clear()
        {
            for (int i = 0; i < vehicles.Count; i++)
                if (vehicles[i].go != null) Destroy(vehicles[i].go);
            vehicles.Clear();
            groups = new Group[0];
            BuiltCount = 0;
            ActiveCount = 0;
        }

        /// <summary>Build at once every vehicle within view of cameraPos (loading screen: no pop-in at the start).</summary>
        public void BuildNear(Vector3 cameraPos, float viewDistance, RunState run = null)
        {
            int keep = buildsPerFrame;
            buildsPerFrame = int.MaxValue;
            Tick(run, cameraPos, 0f, viewDistance);
            buildsPerFrame = keep;
        }

        /// <summary>
        /// Place every other train (web updateAll). run: AI fronts come from run.aiTrains (null = each AI train at
        /// its startFront, as the web shows them before a run). night = Atmosphere Env.lamps (0 day .. 1 night).
        /// viewDistance = the camera's far distance (QualityTier.ViewDistance): vehicles beyond it + 60 m are off.
        /// </summary>
        public void Tick(RunState run, Vector3 cameraPos, float night, float viewDistance)
        {
            int budget = buildsPerFrame;
            float farM = viewDistance + 60f; // web: camera.far + 60 (the longest vehicle and a margin)
            float far2 = farM * farM;
            bool lit = night > 0.02f;        // web: envState.lamps > 0.02
            var ai = run != null ? run.aiTrains : null;
            var extra = run != null ? run.extraAi : null;
            int active = 0;

            for (int gi = 0; gi < groups.Length; gi++)
            {
                ref Group g = ref groups[gi];
                // the train's front: lowest s for an AI train (it runs towards s = 0), highest for a parked one
                double front = 0;
                double midS;
                bool hidden = false;
                bool moving = g.owner == RakeOwner.Ai || g.owner == RakeOwner.Extra;
                if (g.owner == RakeOwner.Extra)
                {
                    // on its line only between setting off and being taken away (web: hidden while waiting / gone)
                    var t = extra != null && g.trainIndex < extra.Count ? extra[g.trainIndex] : null;
                    hidden = t == null || t.state == "waiting" || t.state == "gone";
                    if (t != null) front = t.front;
                    midS = front - g.dir * g.length * 0.5;
                }
                else if (g.owner == RakeOwner.Ai)
                {
                    front = ai != null && g.trainIndex < ai.Count ? ai[g.trainIndex].front : g.startFront;
                    midS = front + g.length * 0.5;
                }
                else
                {
                    var loco = vehicles[g.first].def;
                    midS = loco.centerS + loco.spec.length * 0.5 - g.length * 0.5;
                }
                if (!hidden && midS != g.midS)
                {
                    g.midS = midS;
                    LineSample m = g.line.Sample((float)midS);
                    g.midPos = RouteSpace.FromWeb(m.x, m.y + TrackBuilder.RailTop, m.z);
                }
                // every point of the train is within length / 2 of its middle (a chord is never longer than its arc)
                float reach = farM + (float)(g.length * 0.5) + 2f;
                if (hidden || (cameraPos - g.midPos).sqrMagnitude > reach * reach)
                {
                    if (g.shown)
                    {
                        g.shown = false;
                        for (int i = g.first; i < g.first + g.count; i++) RakePlacer.SetActive(vehicles[i], false);
                    }
                    continue;
                }
                g.shown = true;

                for (int i = g.first; i < g.first + g.count; i++)
                {
                    var v = vehicles[i];
                    double centerS, dist;
                    if (moving)
                    {
                        centerS = front - g.dir * v.def.offsetFromFront; // web: centerS = front - dir * offsetFromFront, dist = front
                        dist = front;
                    }
                    else
                    {
                        centerS = v.def.centerS;                 // web: centerS = dist = v.centerS
                        dist = v.def.centerS;
                    }
                    RakePlacer.Pose(v, null, centerS, dist);
                    float camD2 = (cameraPos - v.pos).sqrMagnitude;
                    if (camD2 >= far2)
                    {
                        RakePlacer.SetActive(v, false);
                        continue;
                    }
                    if (v.visual == null)
                    {
                        if (budget <= 0) continue;
                        budget--;
                        RakePlacer.Create(v, transform);
                        BuiltCount++;
                    }
                    RakePlacer.SetActive(v, true);
                    active++;
                    RakePlacer.Apply(v);
                    RakePlacer.Detail(v, Mathf.Sqrt(camD2), coachModelLod, locoModelLod, wagonModelLod, false);

                    // web addLocoGlows: running (AI) locos show their headlight and warm markers; parked ones only
                    // red marker lamps; nothing by day. Coaches and wagons of other trains carry no lamp.
                    if (v.def.spec.kind == VehicleKind.Locomotive)
                    {
                        bool isAi = moving;
                        RakePlacer.Lamps(v, lit && isAi, lit, lit && !isAi, false, false, night);
                    }
                }
            }
            ActiveCount = active;
        }
    }

    /// <summary>One vehicle being drawn: its list entry, its GameObject (once built) and its cached pose.</summary>
    internal sealed class PlacedVehicle
    {
        public RakeVehicle def;
        public TrackLine line;          // the line it stands on (null: the player's train samples the Route itself)
        public GameObject go;
        public Transform tr;
        public VehicleVisual visual;

        // pose cache (web poseVehicle: recomputed only when centerS or dist changed)
        public double cS = double.NaN, cD = double.NaN;
        public int ver, appliedVer = -1;
        public Vector3 pos;
        public Quaternion rot, rotFront, rotRear; // body; the bogie at local +Z; the bogie at local -Z
        public float wheelAngle;

        public bool isActive;
        public bool lodSet, lodNear;
        public bool lampsSet;
        public LampState lamps;
    }

    /// <summary>
    /// Placement shared by TrainController and OtherTrains: web Train.jsx poseVehicle + ensureGear + the LOD rule,
    /// in the Unity vehicle frame (VehicleContract.cs), through Core/RouteSpace.
    /// </summary>
    internal static class RakePlacer
    {
        private const double TwoPi = System.Math.PI * 2.0;

        public static void Create(PlacedVehicle v, Transform parent)
        {
            v.visual = VehicleModels.Create(in v.def.spec, parent);
            v.go = v.visual.gameObject;
            v.tr = v.visual.transform;
            v.isActive = v.go.activeSelf;
            v.appliedVer = -1;
            v.lodSet = false;
            v.lampsSet = false;
        }

        public static void SetActive(PlacedVehicle v, bool on)
        {
            if (v.go == null || v.isActive == on) return;
            v.isActive = on;
            v.go.SetActive(on);
        }

        /// <summary>
        /// Web poseVehicle (routeMath.js vehiclePose) + the rotations of ensureGear: the body is the chord between
        /// its two bogie points (it leans into curves), lifted to the rail top, pitched with the gradient; each
        /// bogie takes the track heading at its OWN point. centerS = route distance of the body centre; dist = what
        /// the wheels have rolled (the train's front). route is read when v.line is null (the main line).
        /// </summary>
        public static bool Pose(PlacedVehicle v, Route route, double centerS, double dist)
        {
            if (centerS == v.cS && dist == v.cD) return false;
            v.cS = centerS;
            v.cD = dist;
            v.ver++;
            float spacing = v.def.spec.bogieSpacing;
            double half = spacing * 0.5;
            float fx, fy, fz, fh, rx, ry, rz, rh;
            if (v.line != null)
            {
                LineSample f = v.line.Sample((float)(centerS + half));
                LineSample r = v.line.Sample((float)(centerS - half));
                fx = f.x; fy = f.y; fz = f.z; fh = f.heading;
                rx = r.x; ry = r.y; rz = r.z; rh = r.heading;
            }
            else
            {
                SampleResult f = route.Sample((float)(centerS + half));
                SampleResult r = route.Sample((float)(centerS - half));
                fx = f.x; fy = f.y; fz = f.z; fh = f.heading;
                rx = r.x; ry = r.y; rz = r.z; rh = r.heading;
            }
            float heading = Mathf.Atan2(fz - rz, fx - rx);
            float pitch = Mathf.Atan2(fy - ry, Mathf.Max(1e-6f, spacing)); // + = nose up (in the direction of s)
            bool rev = v.def.reverseHeading;
            // web: yaw = -heading (+ PI reversed), pitch about the vehicle's own right axis (negated reversed).
            // Unity: RouteSpace.Rotation turns +Z along the heading; a nose-up pitch is a NEGATIVE turn about +X.
            float turn = rev ? Mathf.PI : 0f;
            Quaternion nose = Quaternion.Euler((rev ? pitch : -pitch) * Mathf.Rad2Deg, 0f, 0f);
            v.pos = RouteSpace.FromWeb((fx + rx) * 0.5f, TrackBuilder.RailTop + (fy + ry) * 0.5f, (fz + rz) * 0.5f);
            v.rot = RouteSpace.Rotation(heading + turn) * nose;
            // web ensureGear: bogie b = 0 is at cS + spacing / 2 * (rev ? -1 : 1), i.e. always the vehicle's own front
            v.rotFront = RouteSpace.Rotation((rev ? rh : fh) + turn) * nose;
            v.rotRear = RouteSpace.Rotation((rev ? fh : rh) + turn) * nose;
            // web wheel roll: (-dist / wheelRadius) * (rev ? -1 : 1) about the web right axis (+z, right-handed)
            // = +dist / wheelRadius about Unity's +X (left-handed): positive = rolling towards local +Z.
            double a = dist / v.def.spec.wheelRadius % TwoPi;
            v.wheelAngle = (float)(rev ? -a : a);
            return true;
        }

        /// <summary>Write the cached pose to the GameObject (only when it changed since the last write).</summary>
        public static void Apply(PlacedVehicle v)
        {
            if (v.appliedVer == v.ver || v.tr == null) return;
            v.appliedVer = v.ver;
            v.tr.SetPositionAndRotation(v.pos, v.rot);
            var bogies = v.visual.bogies;
            if (bogies != null && bogies.Length >= 2)
            {
                if (bogies[0] != null) bogies[0].rotation = v.rotFront;
                if (bogies[1] != null) bogies[1].rotation = v.rotRear;
            }
            v.visual.SpinWheels(v.wheelAngle);
        }

        /// <summary>
        /// Web LOD (updateAll): the detailed GLB body near the camera, the procedural stand-in beyond, +10 m to
        /// switch back (no flicker). Coaches: lodLimit = COACH_MODELS lodM ?? COACH_MODEL_LOD_M, preset
        /// coachModelLod 0 = never near, &gt; 0 = near only within min(that, lodM) metres (mobile Low). Other trains' locos: preset locoModelLod (unset = any distance); the
        /// player's loco is always the detailed one. GLB wagons/vans: preset wagonModelLod (unset = any distance).
        /// forceFar: the coach whose classic interior the camera is in keeps its procedural shell (web `saloon`).
        /// </summary>
        public static void Detail(PlacedVehicle v, float camD, float coachLod, float locoLod, float wagonLod, bool forceFar, float lodScale = 1f)
        {
            if (v.visual == null) return;
            bool near;
            float hyst = v.lodNear ? 10f : 0f;
            switch (v.def.spec.kind)
            {
                case VehicleKind.Locomotive:
                    near = v.def.owner == RakeOwner.Player || locoLod < 0f || camD < locoLod + hyst;
                    break;
                case VehicleKind.Glb:
                    near = wagonLod < 0f || camD < wagonLod + hyst;
                    break;
                default:
                    // coachLod > 0 (mobile Low tier, the player's train): a shorter limit than lodM
                    near = !forceFar && camD < (coachLod == 0f ? 0f : (coachLod > 0f ? Mathf.Min(coachLod, v.def.lodM) : v.def.lodM * lodScale) + hyst);
                    break;
            }
            if (v.lodSet && near == v.lodNear) return;
            v.lodSet = true;
            v.lodNear = near;
            v.visual.SetDetail(near);
        }

        /// <summary>VehicleVisual.SetLamps, only when something changed (night in steps of 1 %).</summary>
        public static void Lamps(PlacedVehicle v, bool head, bool markers, bool markersRed, bool tail, bool tailOn, float night)
        {
            if (v.visual == null) return;
            if (v.lampsSet && v.lamps.head == head && v.lamps.markers == markers && v.lamps.markersRed == markersRed
                && v.lamps.tail == tail && v.lamps.tailOn == tailOn && Mathf.Abs(v.lamps.night - night) < 0.01f) return;
            v.lampsSet = true;
            v.lamps.head = head;
            v.lamps.markers = markers;
            v.lamps.markersRed = markersRed;
            v.lamps.tail = tail;
            v.lamps.tailOn = tailOn;
            v.lamps.night = night;
            v.visual.SetLamps(in v.lamps);
        }
    }
}
