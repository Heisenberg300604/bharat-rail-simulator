// RoadBuilder — the roadside world of web components/Environment/Road.jsx: the highway beside the line
// (veering away at both ends), the cross roads through level crossings, and Indian road traffic driven by
// the Intelligent Driver Model (Simulation/RoadTraffic.cs, golden-tested against the web).
//
// IMPORTANT: no Bharat Network leg has a highway or a level crossing today (0 of 104 exported routes; the
// route JSON has no `road` and an empty `levelCrossings`), so on every current route Build() finds nothing
// and this component costs nothing. The code is ready for when the network data gains them.
// The centre-line maths (World/SceneryWorld.cs HighwayOffset / CrossRoadSpan) is golden-tested; the meshes
// below are not (cannot be seen on any exported route).
//
// Ported: lanes (left-hand traffic), road ribbons, dashed centre lines, the seeded fleet (seed 91, web
// buildFleet), stop lines at closed gates, drawing only vehicles near the camera, 5 Hz stepping when far.
// Simplified: vehicles are box models in the right sizes and colours per type (the web's detailed
// hatchback / bus / truck shapes are not ported); no streetlights, no night headlight glow.
// Cost when a route has roads: 2 draw calls for the surfaces + 1 instanced draw call per vehicle type (7).

using System;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Simulation;
using BharatRailSim.Core;

namespace BharatRailSim.World
{
    public class RoadBuilder : MonoBehaviour
    {
        public const double LANE = 1.8, GATE_UP = 4.6, GATE_DOWN = -10.2, RAIL_TOP = 0.66;
        const float CULL_MARGIN = 60f, FAR_STEP = 0.2f;

        /// <summary>A lane: a polyline (web x, z) with cumulative length (Road.jsx makePath).</summary>
        public sealed class Lane
        {
            public string id;
            public double[] x, z, cum, lat;   // lat: lateral of each point for cross roads (null on the highway)
            public double length;
            public bool crossing;
            public void Sample(double d, out double px, out double pz, out double yaw, out double latAt)
            {
                d = Math.Min(Math.Max(d, 0), length);
                int lo = 0, hi = x.Length - 1;
                while (hi - lo > 1)
                {
                    int mid = (lo + hi) >> 1;
                    if (cum[mid] <= d) lo = mid; else hi = mid;
                }
                double t = (d - cum[lo]) / Math.Max(1e-9, cum[hi] - cum[lo]);
                px = x[lo] + (x[hi] - x[lo]) * t;
                pz = z[lo] + (z[hi] - z[lo]) * t;
                yaw = Math.Atan2(-(z[hi] - z[lo]), x[hi] - x[lo]);
                latAt = lat != null ? lat[lo] + (lat[hi] - lat[lo]) * t : 1e9;
            }
        }

        sealed class VehicleType { public string id; public double length, width, height, v0, v1, weight; public bool kerb; public string[] colors; public Mesh mesh; }
        static VehicleType VT(string id, double len, double w, double h, double v0, double v1, double weight, params string[] colors) =>
            new VehicleType { id = id, length = len, width = w, height = h, v0 = v0, v1 = v1, weight = weight, colors = colors };
        // web VEHICLE_TYPES (length, speed range km/h, weight, colours); width/height from the web models
        static readonly VehicleType[] Types =
        {
            VT("car", 3.9, 1.64, 1.5, 45, 70, 30, "#f2f2f0", "#c9ccd0", "#8f959b", "#b3242b", "#1f4f8f", "#2c2f33", "#e9e3d3", "#7a1f2a", "#d76a1e"),
            VT("suv", 4.5, 1.8, 1.8, 45, 70, 12, "#f2f2f0", "#2c2f33", "#8f959b", "#53361f", "#b3242b"),
            VT("auto", 2.6, 1.3, 1.7, 30, 45, 18, "#ffffff"),
            VT("bike", 2.0, 0.6, 1.5, 40, 65, 18, "#b3242b", "#1b1b1b", "#1f4f8f", "#e8e8e8", "#5a5f66"),
            VT("bus", 10.6, 2.5, 3.1, 40, 55, 6, "#b8321d", "#d2691e", "#2f7d3b", "#2459a3"),
            VT("truck", 8.6, 2.4, 3.2, 30, 50, 8, "#e3542a", "#2a6fb3", "#d63a8a", "#e3b01c", "#2f8a4a"),
            VT("tractor", 6.8, 2.0, 2.3, 18, 28, 4, "#c4221a", "#2c6a3a", "#1f5aa8"),
            // A3, Rich scenery only (they come after the Classic types, see TypeCount; weight = web richWeight)
            VT("scooter", 1.8, 0.4, 1.6, 35, 55, 12, "#e8e8e8", "#b3242b", "#1f4f8f", "#2c2f33", "#8fb7c9", "#e3b01c"),
            Kerb(VT("bicycle", 1.75, 0.4, 1.7, 12, 18, 7, "#f2f2f0", "#3b6ea8", "#c9b27a", "#7a3a3a", "#5f8a5a")),
            Kerb(VT("rickshaw", 2.7, 1.1, 1.9, 9, 14, 3, "#1f4f8f", "#2f7d3b", "#b3242b", "#2c2f33")),
            Kerb(VT("cart", 5.3, 2.0, 1.75, 6, 9, 2, "#d8b866", "#c9a24e", "#b5a17a")),
        };
        const int ClassicTypes = 7;
        const double KERB_SHIFT = 1.3; // kerbside vehicles ride this far left of the lane centre
        static VehicleType Kerb(VehicleType t) { t.kerb = true; return t; }
        int TypeCount => Rich ? Types.Length : ClassicTypes;

        /// <summary>Rich scenery (web): two-wheelers and slow road users join the traffic. Set before Build.</summary>
        public bool Rich = true;

        /// <summary>True when the built route has a highway or a level crossing.</summary>
        public bool HasRoads { get; private set; }
        public IReadOnlyDictionary<string, Lane> Lanes => lanes;
        public TrafficState Traffic { get; private set; }
        public LevelCrossings Crossings { get; private set; }
        /// <summary>Stop positions per lane while a gate is shut (set by LevelCrossings).</summary>
        public readonly Dictionary<string, List<double>> stops = new Dictionary<string, List<double>>();

        readonly Dictionary<string, Lane> lanes = new Dictionary<string, Lane>();
        SceneryWorld world;
        Material material;
        float roadBase, farClock;
        int[] vehType;
        Vector4[] vehPaint;
        readonly Matrix4x4[] matrices = new Matrix4x4[1023];
        readonly Vector4[] paints = new Vector4[1023];
        MaterialPropertyBlock block;
        static readonly int PaintId = Shader.PropertyToID("_Paint");

        /// <summary>Build roads, crossings and traffic for the route of `world` (SceneryBuilder.World). density: web sceneryDensity.</summary>
        public void Build(SceneryWorld world, float density, Material sceneryMaterial)
        {
            Clear();
            this.world = world;
            material = sceneryMaterial;
            SrRoad road = world.R.Road;
            HasRoads = road != null || world.R.levelCrossings.Length > 0;
            if (!HasRoads) return;
            if (material != null) material.enableInstancing = true;
            roadBase = (float)world.terrain.roadBase;
            block = new MaterialPropertyBlock();

            var surface = new Kit();
            var marking = new Kit();
            surface.Place(0, 0, 0);
            marking.Place(0, 0, 0);
            if (road != null)
            {
                var cx = new List<double>();
                var cz = new List<double>();
                for (double s = road.from - SceneryGround.ROAD_END_VEER; s <= road.to + SceneryGround.ROAD_END_VEER; s += 8)
                {
                    world.Place(s, world.HighwayOffset(s), out double x, out double z, out _);
                    cx.Add(x); cz.Add(z);
                }
                double[] ax = cx.ToArray(), az = cz.ToArray();
                lanes["up"] = MakeLane("up", ax, az, null, LANE, false);
                lanes["down"] = MakeLane("down", Rev(ax), Rev(az), null, LANE, false);
                Ribbon(surface, ax, az, null, road.width / 2, "#2f3134");
                Dashes(marking, ax, az);
            }
            var lcs = world.R.levelCrossings;
            for (int i = 0; i < lcs.Length; i++)
            {
                world.CrossRoadSpan(lcs[i], out double lo, out double hi);
                var px = new List<double>(); var pz = new List<double>(); var pl = new List<double>();
                for (double lat = hi; lat >= lo; lat -= 4)
                {
                    world.Place(lcs[i].s, lat, out double x, out double z, out _);
                    px.Add(x); pz.Add(z); pl.Add(lat);
                }
                double[] ax = px.ToArray(), az = pz.ToArray(), al = pl.ToArray();
                string a = "x" + i + "A", b = "x" + i + "B";
                lanes[a] = MakeLane(a, ax, az, al, LANE, true);
                lanes[b] = MakeLane(b, Rev(ax), Rev(az), Rev(al), LANE, true);
                Ribbon(surface, ax, az, al, 3.8, "#2f3134");
                var dx = new List<double>(); var dz = new List<double>();
                for (int k = 0; k < al.Length; k++) if (Math.Abs(al[k]) > 14) { dx.Add(ax[k]); dz.Add(az[k]); }
                if (dx.Count > 1) Dashes(marking, dx.ToArray(), dz.ToArray());
            }
            AddMesh(surface, "Road surface");
            AddMesh(marking, "Road markings");

            BuildFleet(density, road);
            var go = new GameObject("LevelCrossings");
            go.transform.SetParent(transform, false);
            Crossings = go.AddComponent<LevelCrossings>();
            Crossings.Build(world, this, material);
        }

        /// <summary>
        /// Every frame: gates, traffic and vehicle drawing. frontS = the player's head (m along the route),
        /// direction = reverser (+1 / −1), cameraPosition in Unity world space, viewDistance = scenery distance.
        /// </summary>
        public void Tick(float dt, double frontS, double trainLength, int direction, Vector3 cameraPosition, float viewDistance)
        {
            if (!HasRoads) return;
            dt = Mathf.Min(dt, 0.1f);
            Crossings.Tick(dt, frontS, trainLength, direction);
            float limit = viewDistance + CULL_MARGIN;
            // far from every vehicle nothing is drawn and the traffic steps at 5 Hz
            bool anyNear = Draw(cameraPosition, limit);
            if (anyNear) RoadTraffic.Step(Traffic, dt, stops);
            else
            {
                farClock += dt;
                if (farClock >= FAR_STEP) { RoadTraffic.Step(Traffic, farClock, stops); farClock = 0; }
            }
        }

        // ------------------------------------------------------------------ fleet

        void BuildFleet(float density, SrRoad road)
        {
            var rand = SceneryWorld.SeededRandom(91);
            double total = 0;
            for (int k = 0; k < TypeCount; k++) total += Types[k].weight;
            var vehicles = new List<TrafficVehicle>();
            var typeOf = new List<int>();
            var paint = new List<Vector4>();
            void Add(string lane, int count)
            {
                foreach (double d in RoadTraffic.PlaceAlongLane(lanes[lane].length, count, rand))
                {
                    double r = rand() * total;
                    int ti = 0;
                    for (int k = 0; k < TypeCount; k++) if ((r -= Types[k].weight) <= 0) { ti = k; break; }
                    VehicleType t = Types[ti];
                    double v0 = (t.v0 + rand() * (t.v1 - t.v0)) / 3.6;
                    string color = t.colors[(int)Math.Floor(rand() * t.colors.Length)];
                    vehicles.Add(new TrafficVehicle { lane = lane, d = d, type = t.id, length = t.length, v0 = v0, kerb = t.kerb });
                    typeOf.Add(ti);
                    int c = Kit.ParseHex(color);
                    paint.Add(new Vector4(((c >> 16) & 255) / 255f, ((c >> 8) & 255) / 255f, (c & 255) / 255f, 1));
                }
            }
            if (road != null)
            {
                int n = (int)Math.Floor(44 * density * ((road.to - road.from) / 5100) + 0.5);
                Add("up", n);
                Add("down", n);
            }
            foreach (var kv in lanes)
            {
                if (!kv.Value.crossing) continue;
                bool isShort = kv.Value.length < 400;
                Add(kv.Key, Math.Max(3, (int)Math.Floor((isShort ? 6 : 10) * density + 0.5)));
            }
            var laneList = new List<TrafficLane>();
            foreach (var kv in lanes) laneList.Add(new TrafficLane { id = kv.Key, length = kv.Value.length });
            Traffic = RoadTraffic.Create(laneList.ToArray(), vehicles.ToArray());
            vehType = typeOf.ToArray();
            vehPaint = paint.ToArray();
            foreach (var t in Types) if (t.mesh == null) t.mesh = VehicleMesh(t);
        }

        /// <summary>A simple vehicle facing +X on y = 0: white body (takes the paint), dark glass band, tyres.</summary>
        static Mesh VehicleMesh(VehicleType t)
        {
            var k = new Kit();
            k.Place(0, 0, 0);
            double L = t.length / 2, w = t.width / 2, h = t.height, wheel = Math.Min(0.5, h * 0.22);
            const string all = "xXyYzZ";
            if (SlowRoadUser(k, t.id)) return SceneryBuilder.ToMesh(k, "Vehicle " + t.id, out _);
            if (t.id == "bike")
            {
                k.Box(-0.6, 0.6, 0.45, 0.85, -0.12, 0.12, "#ffffff", faces: all);
                k.Box(-0.25, 0.2, 0.85, 1.5, -0.2, 0.2, "#3a3f45", faces: all);   // rider
            }
            else if (t.id == "truck" || t.id == "tractor")
            {
                k.Box(L - 2.0, L, wheel, h * 0.8, -w, w, "#ffffff", faces: all);        // cab
                k.Box(L - 1.9, L + 0.01, h * 0.5, h * 0.72, -w + 0.1, w - 0.1, "#1b252d", faces: "X");
                k.Box(-L, L - 2.2, wheel + 0.2, h, -w, w, t.id == "truck" ? "#ffffff" : "#7a6a52", faces: all); // load body / trolley
            }
            else
            {
                k.Box(-L, L, wheel * 0.8, h * 0.55, -w, w, "#ffffff", faces: all);
                k.Box(-L * 0.7, L * 0.55, h * 0.55, h, -w * 0.92, w * 0.92, "#ffffff", faces: all);
                k.Box(-L * 0.7 - 0.01, L * 0.55 + 0.01, h * 0.6, h * 0.92, -w * 0.93, w * 0.93, "#1b252d", faces: "xXzZ");
            }
            foreach (double wx in new[] { -L * 0.62, L * 0.62 })
                foreach (double wz in new[] { -w, w })
                    k.Box(wx - wheel, wx + wheel, 0, wheel * 2, wz - 0.12, wz + 0.12, "#161616", faces: all);
            return SceneryBuilder.ToMesh(k, "Vehicle " + t.id, out _);
        }

        // ---- A3 two-wheelers and slow road users (web world/models/roadVehicles.js); #ffffff takes the paint
        static bool SlowRoadUser(Kit k, string id)
        {
            const string all = "xXyYzZ", tyre = "#161616", skin = "#8a5a3c", hair = "#1b1b1b";
            void B(double x0, double x1, double y0, double y1, double z0, double z1, string c) => k.Box(x0, x1, y0, y1, z0, z1, c, faces: all);
            void Wheel(double x, double y, double z, double r, double w, string c) => k.Shape("cyl:10", x, y, z, r, w, r, c, 0, Math.PI / 2, 0);
            void Bar(double x0, double y0, double x1, double y1, string c) => k.Rod(x0, y0, 0, x1, y1, 0, 0.035, c);
            void Rider(double x, double seat, string shirt, double legs, double lean)
            {
                B(x - 0.17, x + 0.13, seat, seat + 0.6, -0.19, 0.19, shirt);
                B(x - 0.12, x + legs, seat - 0.08, seat + 0.08, -0.2, 0.2, "#2a2f3a");
                double c = Math.Cos(lean) * 0.25, s = Math.Sin(lean) * 0.25;
                foreach (double z in new[] { -0.2, 0.2 }) k.Rod(x + 0.2 - c, seat + 0.42 - s, z, x + 0.2 + c, seat + 0.42 + s, z, 0.07, shirt);
                k.Shape("ico", x - 0.02, seat + 0.76, 0, 0.12, 0.12, 0.12, skin);
                k.Shape("ico", x - 0.04, seat + 0.81, 0, 0.125, 0.1, 0.125, hair);
            }
            switch (id)
            {
                case "scooter":
                    Wheel(-0.58, 0.24, 0, 0.24, 0.1, tyre); Wheel(0.6, 0.24, 0, 0.24, 0.1, tyre);
                    B(-0.35, 0.45, 0.28, 0.36, -0.16, 0.16, "#ffffff"); B(-0.82, -0.25, 0.32, 0.72, -0.2, 0.2, "#ffffff");
                    B(0.45, 0.6, 0.3, 0.95, -0.2, 0.2, "#ffffff"); B(0.5, 0.72, 0.86, 1.02, -0.12, 0.12, "#ffffff");
                    B(-0.75, -0.1, 0.72, 0.8, -0.15, 0.15, "#141414"); B(0.565, 0.595, 0.985, 1.015, -0.3, 0.3, "#222222");
                    Rider(-0.25, 0.8, "#2f4f7f", 0.55, -0.2);
                    B(-0.72, -0.48, 0.8, 1.35, -0.18, 0.18, "#c2185b"); B(-0.7, -0.5, 0.42, 0.82, 0.18, 0.34, "#c2185b"); // pillion in a sari
                    k.Shape("ico", -0.6, 1.47, 0, 0.11, 0.11, 0.11, skin); k.Shape("ico", -0.62, 1.52, 0, 0.12, 0.1, 0.12, hair);
                    return true;
                case "bicycle":
                    foreach (double x in new[] { -0.53, 0.53 }) { Wheel(x, 0.34, 0, 0.34, 0.04, tyre); Wheel(x, 0.34, 0, 0.3, 0.045, "#9aa0a6"); }
                    Bar(-0.53, 0.34, -0.1, 0.36, "#1e1e1e"); Bar(-0.1, 0.36, -0.22, 0.86, "#1e1e1e"); Bar(-0.22, 0.82, 0.42, 0.86, "#1e1e1e");
                    Bar(-0.1, 0.36, 0.42, 0.8, "#1e1e1e"); Bar(0.42, 0.95, 0.53, 0.34, "#9aa0a6"); Bar(-0.53, 0.34, -0.22, 0.86, "#1e1e1e");
                    B(-0.32, -0.12, 0.88, 0.93, -0.08, 0.08, "#141414"); B(0.387, 0.413, 0.987, 1.013, -0.275, 0.275, "#222222");
                    B(-0.7, -0.4, 0.75, 0.8, -0.12, 0.12, "#3a3a3a");
                    Rider(-0.2, 0.92, "#ffffff", 0.25, -0.5);
                    B(-0.05, 0.08, 0.25, 0.85, -0.2, -0.12, "#2a2f3a"); B(-0.05, 0.08, 0.25, 0.85, 0.12, 0.2, "#2a2f3a");
                    return true;
                case "rickshaw":
                    Wheel(1.05, 0.33, 0, 0.33, 0.04, tyre); Wheel(-0.6, 0.33, -0.5, 0.33, 0.05, tyre); Wheel(-0.6, 0.33, 0.5, 0.33, 0.05, tyre);
                    B(-0.63, -0.57, 0.3, 0.36, -0.52, 0.52, "#333333"); B(-0.25, 1.05, 0.5, 0.55, -0.04, 0.04, "#1e1e1e");
                    B(0.35, 0.6, 0.9, 0.95, -0.08, 0.08, "#141414"); B(-0.95, -0.25, 0.55, 0.75, -0.55, 0.55, "#5c3b23");
                    B(-1.0, -0.5, 0.75, 0.95, -0.5, 0.5, "#2d5aa0"); B(-1.05, -0.95, 0.95, 1.3, -0.5, 0.5, "#2d5aa0");
                    B(-1.1, -0.3, 1.85, 1.9, -0.55, 0.55, "#ffffff"); B(-1.15, -1.05, 1.0, 1.9, -0.55, 0.55, "#ffffff"); // folding hood
                    foreach (double z in new[] { -0.55, 0.55 })
                    {
                        B(-1.1, -0.75, 1.0, 1.9, z - 0.01, z + 0.01, "#ffffff"); B(-0.75, -0.3, 1.82, 1.9, z - 0.02, z + 0.02, "#ffffff");
                        B(-0.36, -0.3, 1.3, 1.9, z - 0.02, z + 0.02, "#2a2a2a");
                    }
                    Rider(0.45, 0.95, "#e8e3d3", 0.3, -0.5); Rider(-0.75, 0.88, "#7a4a8a", 0.45, 0.4);
                    return true;
                case "cart":
                    foreach (double z in new[] { -0.42, 0.42 })
                    {
                        B(1.15, 2.45, 0.75, 1.3, z - 0.24, z + 0.24, "#e7e1d4"); B(1.6, 1.95, 1.3, 1.5, z - 0.14, z + 0.14, "#e7e1d4");
                        B(2.35, 2.85, 1.0, 1.35, z - 0.13, z + 0.13, "#d9d2c4");
                        k.Rod(2.45, 1.32, z + Math.Sign(z) * 0.06, 2.45, 1.64, z + Math.Sign(z) * 0.16, 0.05, "#3b2e25"); // horn
                        foreach (double lx in new[] { 1.3, 2.3 }) foreach (double lz in new[] { -0.13, 0.13 }) B(lx - 0.06, lx + 0.06, 0, 0.78, z + lz - 0.06, z + lz + 0.06, "#cfc7b8");
                    }
                    B(1.9, 2.0, 1.45, 1.55, -0.75, 0.75, "#6b4a2a"); B(-0.2, 1.95, 0.9, 0.98, -0.05, 0.05, "#6b4a2a"); // yoke and pole
                    B(-2.3, 0.2, 0.85, 0.97, -0.85, 0.85, "#7a5232");
                    foreach (double z in new[] { -0.85, 0.85 }) B(-2.3, 0.2, 0.97, 1.3, z - 0.03, z + 0.03, "#6b4a2a");
                    foreach (double z in new[] { -0.98, 0.98 }) { Wheel(-1.0, 0.72, z, 0.72, 0.08, "#5a3d22"); Wheel(-1.0, 0.72, z, 0.6, 0.09, "#8a6a48"); }
                    B(-1.05, -0.95, 0.67, 0.77, -1.0, 1.0, "#3b2e25"); B(-2.2, -0.2, 0.97, 1.75, -0.8, 0.8, "#ffffff"); // axle, load of straw
                    Rider(0.05, 1.0, "#e8e3d3", 0.35, -0.3);
                    return true;
            }
            return false;
        }

        bool Draw(Vector3 cam, float limit)
        {
            bool any = false;
            float limit2 = limit * limit;
            var list = Traffic.vehicles;
            for (int ti = 0; ti < Types.Length; ti++)
            {
                int n = 0;
                for (int i = 0; i < list.Count && n < 1023; i++)
                {
                    if (vehType[i] != ti) continue;
                    TrafficVehicle v = list[i];
                    Lane lane = lanes[v.lane];
                    lane.Sample(v.d, out double x, out double z, out double yaw, out double lat);
                    if (v.kerb) { x -= Math.Sin(yaw) * KERB_SHIFT; z -= Math.Cos(yaw) * KERB_SHIFT; }
                    var pos = new Vector3((float)x, roadBase + (float)(lane.crossing ? CrossingY(lat) : 0.05), (float)-z);
                    if ((pos - cam).sqrMagnitude > limit2) continue;
                    matrices[n] = Matrix4x4.TRS(pos, Quaternion.Euler(0, (float)(-yaw * Mathf.Rad2Deg), 0), Vector3.one);
                    paints[n] = vehPaint[i];
                    n++;
                }
                if (n == 0) continue;
                any = true;
                block.SetVectorArray(PaintId, paints);
                Graphics.DrawMeshInstanced(Types[ti].mesh, 0, material, matrices, n, block, UnityEngine.Rendering.ShadowCastingMode.On, true); // web Road.jsx: bodies cast and receive
            }
            return any;
        }

        // ------------------------------------------------------------------ geometry

        /// <summary>Road height across a level crossing: ramps up so the road meets the rail tops (Road.jsx crossingY).</summary>
        public static double CrossingY(double lat)
        {
            if (lat < 3.5 && lat > -9) return RAIL_TOP - 0.01;
            if (lat < 6 && lat > -11.5) return 0.35;
            return 0.06;
        }

        static double[] Rev(double[] a)
        {
            var r = (double[])a.Clone();
            Array.Reverse(r);
            return r;
        }

        /// <summary>Offset a polyline sideways (positive = left of travel), Road.jsx offsetPath.</summary>
        static void Offset(double[] x, double[] z, double off, out double[] ox, out double[] oz)
        {
            int n = x.Length;
            ox = new double[n]; oz = new double[n];
            for (int i = 0; i < n; i++)
            {
                int a = Math.Max(0, i - 1), b = Math.Min(n - 1, i + 1);
                double dx = x[b] - x[a], dz = z[b] - z[a];
                double len = Math.Sqrt(dx * dx + dz * dz);
                if (len == 0) len = 1;
                ox[i] = x[i] + dz / len * off;
                oz[i] = z[i] - dx / len * off;
            }
        }

        static Lane MakeLane(string id, double[] cx, double[] cz, double[] lat, double off, bool crossing)
        {
            Offset(cx, cz, off, out double[] x, out double[] z);
            var cum = new double[x.Length];
            for (int i = 1; i < x.Length; i++) cum[i] = cum[i - 1] + Kit.Hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
            return new Lane { id = id, x = x, z = z, cum = cum, lat = lat, length = cum[cum.Length - 1], crossing = crossing };
        }

        void Ribbon(Kit k, double[] x, double[] z, double[] lat, double half, string color)
        {
            Offset(x, z, half, out double[] lx, out double[] lz);
            Offset(x, z, -half, out double[] rx, out double[] rz);
            for (int i = 1; i < x.Length; i++)
            {
                double y0 = roadBase + (lat != null ? CrossingY(lat[i - 1]) : 0.05), y1 = roadBase + (lat != null ? CrossingY(lat[i]) : 0.05);
                // both windings: the web flips the ribbon so that it faces up whatever the direction
                k.Quad(lx[i - 1], y0, lz[i - 1], rx[i - 1], y0, rz[i - 1], rx[i], y1, rz[i], lx[i], y1, lz[i], color);
                k.Quad(lx[i], y1, lz[i], rx[i], y1, rz[i], rx[i - 1], y0, rz[i - 1], lx[i - 1], y0, lz[i - 1], color);
            }
        }

        void Dashes(Kit k, double[] x, double[] z)
        {
            Lane path = MakeLane("", x, z, null, 0, false);
            for (double d = 0; d < path.length - 3; d += 9)
            {
                path.Sample(d, out double ax, out double az, out _, out _);
                path.Sample(d + 3, out double bx, out double bz, out _, out _);
                double dx = bx - ax, dz = bz - az, len = Kit.Hypot(dx, dz);
                if (len == 0) len = 1;
                double nx = dz / len * 0.07, nz = -dx / len * 0.07, y = roadBase + 0.065;
                k.Quad(ax + nx, y, az + nz, ax - nx, y, az - nz, bx - nx, y, bz - nz, bx + nx, y, bz + nz, "#ece8dc");
                k.Quad(bx + nx, y, bz + nz, bx - nx, y, bz - nz, ax - nx, y, az - nz, ax + nx, y, az + nz, "#ece8dc");
            }
        }

        readonly List<GameObject> made = new List<GameObject>();

        void AddMesh(Kit k, string name)
        {
            if (k.count == 0) return;
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = SceneryBuilder.ToMesh(k, name, out _);
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = material;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            made.Add(go);
        }

        void Clear()
        {
            foreach (var go in made)
            {
                var mf = go.GetComponent<MeshFilter>();
                if (mf != null && mf.sharedMesh != null) Destroy(mf.sharedMesh);
                Destroy(go);
            }
            made.Clear();
            if (Crossings != null) Destroy(Crossings.gameObject);
            Crossings = null;
            lanes.Clear();
            stops.Clear();
            Traffic = null;
            HasRoads = false;
        }
    }
}
