// LevelCrossings — manned level crossings (web components/Environment/Road.jsx): the gatekeeper's cabin,
// whistle boards 600 m before the gate on each side, boom posts with flasher lamps, and two striped booms
// that come down when a train approaches and stay down until its REAR has cleared; shut gates are a red
// light for the road traffic (stop lines handed to RoadBuilder.stops).
//
// No Bharat Network leg has a level crossing today (0 of 104 routes), so nothing is built on them.
// Positions and gate rules are the web's; shapes are box versions of the web models. Not ported: the
// alternating red flashers' glow, gates closing for AI trains (pass their head positions to Tick to add it).
// Cost per crossing: 1 draw call of furniture + 2 booms.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.World
{
    public class LevelCrossings : MonoBehaviour
    {
        sealed class Gate
        {
            public SrLevelCrossing lc;
            public double x, z, lx, lz, heading;
            public string laneA, laneB;
            public List<double> stopA, stopB;
            public float angle = 1.35f;
            public bool closing;
            public Transform up, down;
        }

        static readonly List<double> NoStops = new List<double>();
        readonly List<Gate> gates = new List<Gate>();
        RoadBuilder road;
        float roadBase;

        public int Count => gates.Count;
        /// <summary>Route position (m) of crossing i.</summary>
        public double PositionOf(int i) => gates[i].lc.s;
        /// <summary>True while crossing i is closing or shut.</summary>
        public bool IsShut(int i) => gates[i].closing || gates[i].angle < 1.2f;

        public void Build(SceneryWorld world, RoadBuilder roadBuilder, Material material)
        {
            road = roadBuilder;
            roadBase = (float)world.terrain.roadBase;
            var lcs = world.R.levelCrossings;
            if (lcs.Length == 0) return;
            var k = new Kit();
            Mesh boom = BoomMesh();
            for (int i = 0; i < lcs.Length; i++)
            {
                SrLevelCrossing lc = lcs[i];
                world.CrossRoadSpan(lc, out double lo, out double hi);
                world.route.SampleAt(lc.s, out SceneryGeometry.Sample p);
                var g = new Gate { lc = lc, x = p.x, z = p.z, lx = p.lx, lz = p.lz, heading = p.heading, laneA = "x" + i + "A", laneB = "x" + i + "B" };
                g.stopA = new List<double> { hi - (RoadBuilder.GATE_UP + 3.2) };
                g.stopB = new List<double> { -(RoadBuilder.GATE_DOWN - 3.2) + lo };
                gates.Add(g);

                // cabin
                world.route.SampleAt(lc.s - 14, out SceneryGeometry.Sample c);
                k.Place(c.x + c.lx * 10.5, roadBase, c.z + c.lz * 10.5, -c.heading + Math.PI / 2);
                k.Box(-2.2, 2.2, 0, 3.2, -1.8, 1.8, "#f2ecd8");
                k.Box(-2.3, 2.3, 0, 0.6, -1.9, 1.9, "#8a2c20");
                k.Box(-2.6, 2.6, 3.2, 3.65, -2.1, 2.1, "#b8422e", faces: "xXyYzZ");
                k.Box(-1.2, 1.2, 1.2, 2.4, -1.84, -1.78, "#1a242c");
                k.Box(-1.0, 1.0, 2.55, 2.95, -1.84, -1.8, "#f3c623");
                // whistle boards (skipped on a platform, as on the web)
                for (int side = 0; side < 2; side++)
                {
                    double bs = side == 0 ? lc.s - lc.whistleBoard : lc.s + lc.whistleBoard, bl = side == 0 ? 3.8 : -9.2;
                    if (OnPlatform(world, bs)) continue;
                    world.route.SampleAt(bs, out SceneryGeometry.Sample b);
                    k.Place(b.x + b.lx * bl, world.route.HeightAt(bs), b.z + b.lz * bl, -b.heading + (side == 0 ? 0 : Math.PI));
                    k.Cyl(0, 0, 0, 0.06, 0.06, 2.2, "#f0ece0", 6);
                    k.Cyl(0, 0.525, 0, 0.062, 0.062, 0.875, "#1a1a1a", 6);
                    k.Cyl(0, 1.225, 0, 0.062, 0.062, 1.575, "#1a1a1a", 6);
                    k.Box(-0.03, 0.03, 1.7, 2.5, -0.4, 0.4, "#f2c222", faces: "xXyYzZ");
                    k.Box(-0.04, 0.04, 1.9, 2.3, -0.2, 0.2, "#111111", faces: "xXyYzZ");
                }
                // boom posts with twin flasher lamps
                double fx = Math.Cos(p.heading), fz = Math.Sin(p.heading);
                for (int side = 0; side < 2; side++)
                {
                    double gl = side == 0 ? RoadBuilder.GATE_UP : RoadBuilder.GATE_DOWN, sg = side == 0 ? 1 : -1;
                    double px = p.x + p.lx * gl + sg * fx * 3.5, pz = p.z + p.lz * gl + sg * fz * 3.5;
                    k.Place(px, roadBase, pz, -p.heading + (side == 0 ? 0 : Math.PI));
                    k.Box(-0.3, 0.3, 0, 1.35, -0.3, 0.3, "#33373b");
                    k.Box(-0.1, 0.1, 1.35, 2.2, -0.08, 0.08, "#33373b");
                    k.Box(-0.5, 0.5, 2.15, 2.35, -0.15, 0.15, "#1f2224", faces: "xXyYzZ");
                    k.Box(0.08, 0.14, 2.14, 2.36, -0.46, -0.24, "#ff1744", faces: "X");
                    k.Box(0.08, 0.14, 2.14, 2.36, 0.24, 0.46, "#ff1744", faces: "X");

                    var go = new GameObject("Boom " + lc.id + (side == 0 ? " up" : " down"));
                    go.transform.SetParent(transform, false);
                    go.transform.position = new Vector3((float)px, roadBase + 1.25f, (float)-pz);
                    go.AddComponent<MeshFilter>().sharedMesh = boom;
                    var bmr = go.AddComponent<MeshRenderer>();
                    bmr.sharedMaterial = material;
                    bmr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On; // web Road.jsx gateBoom castShadow
                    if (side == 0) g.up = go.transform; else g.down = go.transform;
                }
            }
            var fgo = new GameObject("Level crossing furniture");
            fgo.transform.SetParent(transform, false);
            fgo.AddComponent<MeshFilter>().sharedMesh = SceneryBuilder.ToMesh(k, fgo.name, out _);
            var mr = fgo.AddComponent<MeshRenderer>();
            mr.sharedMaterial = material;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On; // web: gate cabin and posts castShadow
            Tick(0, -1e9, 0, 1);
        }

        static bool OnPlatform(SceneryWorld world, double s)
        {
            foreach (var st in world.R.stations)
                if (s > st.platformStart - 5 && s < st.platformEnd + 5) return true; // web also tests the platform's lateral span
            return false;
        }

        /// <summary>Striped boom along +X from its pivot, 9.5 m, with a round STOP disc in the middle.</summary>
        static Mesh BoomMesh()
        {
            var k = new Kit();
            k.Place(0, 0, 0);
            const double len = 9.5;
            const int n = 12;
            for (int i = 0; i < n; i++)
                k.Box(len / n * i, len / n * (i + 1), -0.07, 0.07, -0.07, 0.07, i % 2 == 0 ? "#cc1b1b" : "#ffffff", faces: "xXyYzZ");
            k.Shape("cyl:10", len * 0.5, 0, 0, 0.32, 0.03, 0.32, "#cc1b1b", 0, Math.PI / 2, 0);
            k.Shape("cyl:10", len * 0.5, 0, 0, 0.12, 0.04, 0.12, "#ffffff", 0, Math.PI / 2, 0);
            return SceneryBuilder.ToMesh(k, "Gate boom", out _);
        }

        /// <summary>Gate rules (Road.jsx): shut while the crossing is within [rear − 30 m, head + closeAhead].</summary>
        public void Tick(float dt, double frontS, double trainLength, int direction)
        {
            for (int i = 0; i < gates.Count; i++)
            {
                Gate g = gates[i];
                double rear = frontS - trainLength, s = g.lc.s;
                bool closing = s > rear - 30 && s < frontS + g.lc.closeAhead;
                if (direction < 0 && s > rear - g.lc.closeAhead && s < frontS + 30) closing = true;
                g.closing = closing;
                g.angle += ((closing ? 0f : 1.35f) - g.angle) * Mathf.Min(1f, dt * 1.8f);
                bool shut = closing || g.angle < 1.2f;
                road.stops[g.laneA] = shut ? g.stopA : NoStops;
                road.stops[g.laneB] = shut ? g.stopB : NoStops;
                // web: quaternion = Ry(−heading + π) · Rz(angle) (up side), Ry(−heading) · Rz(−angle) (down side);
                // Unity mirrors z, which turns a yaw of θ into −θ and leaves a roll about z as it is
                float h = (float)(g.heading * Mathf.Rad2Deg), a = g.angle * Mathf.Rad2Deg;
                if (g.up != null) g.up.rotation = Quaternion.AngleAxis(h - 180f, Vector3.up) * Quaternion.AngleAxis(a, Vector3.forward);
                if (g.down != null) g.down.rotation = Quaternion.AngleAxis(h, Vector3.up) * Quaternion.AngleAxis(-a, Vector3.forward);
            }
        }
    }
}
