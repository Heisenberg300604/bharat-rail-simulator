// StructuresBuilder — bridges and tunnels. Port of web components/Environment/Structures.jsx; what stands
// where is TrackLayout.Bridges / TrackLayout.Tunnels (golden-tested against the web).
//  • Bridges: concrete deck slab + parapets swept along the line, a pier per span down to the ground or
//    river bed, steel through-truss spans (Warren truss with verticals) on "truss" bridges.
//  • Tunnels: the arched bore lining and its floor swept along the line, and masonry portals whose headwall
//    fills the gap between the arch and the hillside above it (pilasters, cornice, dark name plate).
//
// What the network has (all 104 exported routes checked): 132 bridges on 92 routes — 120 "girder" and 12
// "truss" (122 truss spans in all) — and 10 tunnels on 10 routes. Every bridge carries the track. The web's
// Pamban lift span, the old bridge with its Scherzer span and the road bridge alongside exist only on the
// classic Pamban route, which is not exported, so they are not ported.
//
// Draw calls: ONE mesh per bridge and ONE per tunnel (deck + piers + trusses merged; colours from the shared
// track palette material), shown only within maxDistance of the camera = at most 1-2 draw calls in view.
// The web's concrete is double-sided (its deck box is wound facing inwards); here both sides are emitted.

using System;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public class StructuresBuilder : MonoBehaviour
    {
        [Header("LOD")]
        public float maxDistance = 1600f;   // web: quality.sceneryDistance + 600 (Medium)

        private readonly List<Part> parts = new();
        private readonly List<Mesh> ownedMeshes = new();

        private struct Part
        {
            public GameObject go;
            public float from, to;
        }

        /// <summary>
        /// Build every bridge and tunnel of the route.
        /// groundY  = web terrain.groundY(s, lat): the rendered ground (portal headwalls reach up to it).
        /// naturalY = web terrain.naturalAt(terrain.row(s), lat): the natural ground / river bed (pier feet).
        /// Either may be null: portals then get the web's standard hill height, piers stand 8 m tall.
        /// </summary>
        public void Build(Route route, RouteJson r, Func<float, float, float> groundY = null, Func<float, float, float> naturalY = null)
        {
            Clear();
            if (route == null || r == null) return;
            // the main line: every structure follows it (web: mainLine)
            var main = TrackLayout.BuildLines(route, new RouteJson { @double = false, length = route.length, journey = new JourneyJson { bufferStop = route.length - 40f } })[0];

            int i = 0;
            foreach (var plan in TrackLayout.Bridges(route, r, naturalY))
                AddPart($"Bridge_{i++}_{plan.type}", BuildBridge(main, plan, r.@double), plan.deckFrom, plan.deckTo, true);
            i = 0;
            Bore bore = TrackLayout.BoreFor(r.@double);
            foreach (var plan in TrackLayout.Tunnels(route, r, groundY))
                AddPart($"Tunnel_{i++}", BuildTunnel(main, plan, bore), plan.floorFrom - 2f, plan.floorTo + 2f, false);
        }

        public void Clear()
        {
            foreach (var p in parts)
                if (p.go != null) Destroy(p.go);
            parts.Clear();
            foreach (var m in ownedMeshes)
                if (m != null) Destroy(m);
            ownedMeshes.Clear();
        }

        private void OnDestroy() => Clear();

        /// <summary>Show only the structures near the camera. Call each frame (no allocation).</summary>
        public void Cull(float cameraS)
        {
            for (int i = 0; i < parts.Count; i++)
            {
                Part p = parts[i];
                bool visible = p.to > cameraS - maxDistance && p.from < cameraS + maxDistance;
                if (p.go.activeSelf != visible) p.go.SetActive(visible);
            }
        }

        /// <param name="castShadow">bridges cast the sun's shadow (web Structures.jsx: decks and trusses castShadow);
        /// tunnels do not (web: tube, floor and portals only receive).</param>
        private void AddPart(string name, TrackMeshBuilder mb, float from, float to, bool castShadow)
        {
            if (mb.VertexCount == 0) return;
            Mesh mesh = mb.ToMesh(name);
            ownedMeshes.Add(mesh);
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = TrackMaterials.Palette;
            mr.shadowCastingMode = castShadow ? UnityEngine.Rendering.ShadowCastingMode.On : UnityEngine.Rendering.ShadowCastingMode.Off;
            parts.Add(new Part { go = go, from = from, to = to });
        }

        // ───────────────────────────────────────────────────────────── bridges

        private static TrackMeshBuilder BuildBridge(TrackLine main, BridgePlan b, bool doubleLine)
        {
            var mb = new TrackMeshBuilder(1);
            Vector2 concrete = TrackMaterials.Uv(TrackColor.Concrete);
            float hi = b.deckHi, lo = b.deckLo, D = b.depth;
            // deck slab (web: a closed box profile, step 4)
            mb.Sweep(0, main, b.deckFrom, b.deckTo, 4f, new[] { hi, 0.02f, hi, -D, lo, -D, lo, 0.02f, hi, 0.02f }, concrete, twoSided: true);
            // parapets / railings
            for (int k = 0; k < 2; k++)
            {
                float e = k == 0 ? hi : lo;
                float inward = e > 0 ? -0.18f : 0.18f;
                mb.Sweep(0, main, b.deckFrom, b.deckTo, 4f, new[] { e, 0f, e, 1.05f, e + inward, 1.05f, e + inward, 0f }, concrete, twoSided: true);
            }
            foreach (var pier in b.piers) mb.Box(0, pier, concrete);

            // steel through-truss spans (web buildTruss(lo, hi, length, height = 7.2))
            if (b.trusses.Count > 0)
            {
                TrackLayout.DeckLats(doubleLine, out float tlo, out float thi);
                Vector2 steel = TrackMaterials.Uv(TrackColor.TrussSteel);
                foreach (var t in b.trusses) AddTruss(mb, TrackFrame.FromWeb(t.x, t.y, t.z, t.yaw), tlo, thi, t.len, t.panels, 7.2f, steel);
            }
            return mb;
        }

        private static void AddTruss(TrackMeshBuilder mb, in TrackFrame f, float lo, float hi, float length, int panels, float height, Vector2 steel)
        {
            float z0 = -(hi + 0.35f), z1 = -(lo - 0.35f);
            float dx = length / panels;
            float x0 = -length / 2f;
            for (int side = 0; side < 2; side++)
            {
                float z = side == 0 ? z0 : z1;
                mb.BoxExt(0, f, x0, -x0, -0.25f, 0.35f, z - 0.28f, z + 0.28f, steel);                          // bottom chord
                mb.BoxExt(0, f, x0 + dx, -x0 - dx, height - 0.3f, height + 0.25f, z - 0.3f, z + 0.3f, steel); // top chord
                for (int k = 1; k < panels; k++)
                {
                    float x = x0 + k * dx;
                    mb.BoxExt(0, f, x - 0.12f, x + 0.12f, 0f, height, z - 0.2f, z + 0.2f, steel);              // verticals
                }
                for (int k = 0; k < panels; k++)
                {
                    // diagonals alternate direction (Warren); the end panels are the sloping end posts
                    float xa = x0 + k * dx;
                    bool up = k % 2 == 0;
                    float len = Mathf.Sqrt(dx * dx + height * height);
                    float ang = Mathf.Atan2(height, dx) * (up ? 1f : -1f);
                    float ca = Mathf.Cos(ang), sa = Mathf.Sin(ang);
                    // web: BoxGeometry(len, 0.32, 0.36) rotated about local z by ang, at (xa + dx/2, height/2, z)
                    mb.Box(0, f.P(xa + dx / 2f, height / 2f, z), f.D(ca, sa, 0f), f.D(-sa, ca, 0f), f.az, len / 2f, 0.16f, 0.18f, steel);
                }
            }
            // overhead portal bracing between the two trusses
            for (int k = 1; k < panels; k++)
            {
                float x = x0 + k * dx;
                mb.BoxExt(0, f, x - 0.1f, x + 0.1f, height - 0.15f, height + 0.15f, z0, z1, steel);
            }
        }

        // ───────────────────────────────────────────────────────────── tunnels

        private static TrackMeshBuilder BuildTunnel(TrackLine main, TunnelPlan tn, Bore bore)
        {
            var mb = new TrackMeshBuilder(1);
            // lining: seen from inside (web material is double-sided), and from outside where the hill is open
            mb.Sweep(0, main, tn.tubeFrom, tn.tubeTo, 4f, TrackLayout.BoreProfile(bore), TrackMaterials.Uv(TrackColor.TunnelTube), twoSided: true);
            mb.Sweep(0, main, tn.floorFrom, tn.floorTo, 6f, new[] { bore.c + bore.hw, -0.03f, bore.c - bore.hw, -0.03f }, TrackMaterials.Uv(TrackColor.TunnelFloor));

            Vector2 wall = TrackMaterials.Uv(TrackColor.PortalWall);
            Vector2 pilaster = TrackMaterials.Uv(TrackColor.PortalPilaster);
            Vector2 cornice = TrackMaterials.Uv(TrackColor.PortalCornice);
            Vector2 plate = TrackMaterials.Uv(TrackColor.PortalPlate);
            foreach (var p in tn.portals)
            {
                // web: Matrix4.makeRotationY(-heading).setPosition(p): local x along the track, local z = -lat
                TrackFrame f = TrackFrame.FromWeb(p.x, p.y, p.z, -p.heading);
                float x0 = p.x0, x1 = p.x1;
                int dir = p.dir;
                float lo = bore.c - bore.hw - 1.4f, hi = bore.c + bore.hw + 1.4f;
                // headwall: vertical slices from the arch (or the ground) up to the hillside
                foreach (var sl in p.slices)
                    mb.BoxExt(0, f, x0, x1, sl.yArch, sl.top, -sl.lb, -sl.la, wall);
                // stone pilasters, cornice and a dark name plate above the arch
                for (int k = 0; k < 2; k++)
                {
                    float lat = k == 0 ? bore.c + bore.hw + 0.7f : bore.c - bore.hw - 0.7f;
                    mb.BoxExt(0, f, x0 - dir * 0.35f, x1 - dir * 0.35f, -0.2f, bore.crown + 1.6f, -lat - 0.7f, -lat + 0.7f, pilaster);
                }
                if (dir < 0)
                {
                    mb.BoxExt(0, f, x0 - 0.4f, x1, bore.crown + 1.5f, bore.crown + 2.0f, -hi, -lo, cornice);
                    mb.BoxExt(0, f, x0 - 0.05f, x0, bore.crown + 0.4f, bore.crown + 1.3f, -bore.c - 1.6f, -bore.c + 1.6f, plate);
                }
                else
                {
                    mb.BoxExt(0, f, x0, x1 + 0.4f, bore.crown + 1.5f, bore.crown + 2.0f, -hi, -lo, cornice);
                    mb.BoxExt(0, f, x1, x1 + 0.05f, bore.crown + 0.4f, bore.crown + 1.3f, -bore.c - 1.6f, -bore.c + 1.6f, plate);
                }
            }
            return mb;
        }
    }
}
