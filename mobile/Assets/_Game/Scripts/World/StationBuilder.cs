// StationBuilder — builds station platforms, shelters, name boards along the route.
// Port of web Station.jsx concepts for Unity.
//
// Each station from the route's journey config gets a platform with:
// - Raised platform mesh (Indian standard height)
// - Name board with the station name
// - Shelter/building prefab
// - Platform edge marking

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    [System.Serializable]
    public class StationConfig
    {
        public string name;
        public float s;             // route distance of station centre
        public float platformLength = 300f;
        public int platformSide = 1; // +1 = left, -1 = right
        public string style = "standard"; // standard, junction, terminus
    }

    public class StationBuilder : MonoBehaviour
    {
        [Header("Dimensions (Indian Railways standard)")]
        public float platformHeight = 0.84f;   // metres above rail
        public float platformWidth = 6f;        // metres
        public float platformEdgeOffset = 1.75f; // from track centre
        public float shelterLength = 20f;

        [Header("Materials")]
        public Material platformMaterial;
        public Material edgeMaterial;       // yellow safety line
        public Material roofMaterial;

        [Header("Prefabs")]
        public GameObject nameBoardPrefab;
        public GameObject shelterPrefab;
        public GameObject buildingPrefab;

        // Runtime
        private Route route;
        private List<GameObject> stationObjects = new();

        public void Build(Route route, StationConfig[] stations)
        {
            this.route = route;
            Clear();

            foreach (var station in stations)
                BuildStation(station);
        }

        public void Clear()
        {
            foreach (var go in stationObjects)
                if (go != null) Destroy(go);
            stationObjects.Clear();
        }

        private void BuildStation(StationConfig cfg)
        {
            var root = new GameObject($"Station_{cfg.name}");
            root.transform.SetParent(transform, false);
            stationObjects.Add(root);

            float halfLen = cfg.platformLength * 0.5f;
            float startS = cfg.s - halfLen;
            float endS = cfg.s + halfLen;
            int side = cfg.platformSide;

            // ── Platform mesh ──
            BuildPlatformMesh(root.transform, startS, endS, side);

            // ── Name boards (at 1/3 and 2/3 of platform) ──
            PlaceNameBoard(root.transform, cfg.name, cfg.s - halfLen * 0.33f, side);
            PlaceNameBoard(root.transform, cfg.name, cfg.s + halfLen * 0.33f, side);

            // ── Shelter ──
            if (shelterPrefab != null)
                PlacePrefab(shelterPrefab, root.transform, cfg.s, side, platformWidth * 0.3f);

            // ── Station building (at one end) ──
            if (buildingPrefab != null && cfg.style != "halt")
                PlacePrefab(buildingPrefab, root.transform, startS + 10f, side, platformWidth * 0.5f);
        }

        private void BuildPlatformMesh(Transform parent, float startS, float endS, int side)
        {
            int steps = Mathf.CeilToInt((endS - startS) / 3f); // 3m resolution
            int vertCount = (steps + 1) * 4; // inner-bottom, inner-top, outer-top, outer-bottom
            var verts = new Vector3[vertCount];
            var tris = new int[steps * 18]; // 3 quads per step, 6 indices each
            var uvs = new Vector2[vertCount];

            float innerEdge = side * platformEdgeOffset;
            float outerEdge = side * (platformEdgeOffset + platformWidth);

            for (int i = 0; i <= steps; i++)
            {
                float s = Mathf.Lerp(startS, endS, (float)i / steps);
                var sample = route.Sample(s);
                float trackY = sample.y;

                // 4 vertices per cross-section
                int vi = i * 4;

                // Inner edge, rail level
                verts[vi + 0] = RouteWorldPos(sample, innerEdge, trackY);
                // Inner edge, platform top
                verts[vi + 1] = RouteWorldPos(sample, innerEdge, trackY + platformHeight);
                // Outer edge, platform top
                verts[vi + 2] = RouteWorldPos(sample, outerEdge, trackY + platformHeight);
                // Outer edge, rail level
                verts[vi + 3] = RouteWorldPos(sample, outerEdge, trackY);

                float u = s / 10f;
                uvs[vi + 0] = new Vector2(0f, u);
                uvs[vi + 1] = new Vector2(0.1f, u);
                uvs[vi + 2] = new Vector2(0.9f, u);
                uvs[vi + 3] = new Vector2(1f, u);
            }

            int ti = 0;
            for (int i = 0; i < steps; i++)
            {
                int b = i * 4;
                int n = b + 4;

                // Face: inner wall (vertical)
                tris[ti++] = b + 0; tris[ti++] = n + 0; tris[ti++] = b + 1;
                tris[ti++] = b + 1; tris[ti++] = n + 0; tris[ti++] = n + 1;

                // Face: top surface
                tris[ti++] = b + 1; tris[ti++] = n + 1; tris[ti++] = b + 2;
                tris[ti++] = b + 2; tris[ti++] = n + 1; tris[ti++] = n + 2;

                // Face: outer wall (optional — often not visible)
                tris[ti++] = b + 2; tris[ti++] = n + 2; tris[ti++] = b + 3;
                tris[ti++] = b + 3; tris[ti++] = n + 2; tris[ti++] = n + 3;
            }

            var mesh = new Mesh { name = "Platform" };
            mesh.vertices = verts;
            mesh.triangles = tris;
            mesh.uv = uvs;
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();

            var go = new GameObject("PlatformMesh");
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().mesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = platformMaterial;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        }

        private void PlaceNameBoard(Transform parent, string stationName, float s, int side)
        {
            if (nameBoardPrefab == null) return;

            var sample = route.Sample(s);
            float lat = side * (platformEdgeOffset + 1f);
            Vector3 pos = RouteWorldPos(sample, lat, sample.y + platformHeight + 2.5f);
            Quaternion rot = Quaternion.Euler(0f, -sample.heading * Mathf.Rad2Deg + 90f, 0f);

            var go = Instantiate(nameBoardPrefab, pos, rot, parent);
            go.name = $"NameBoard_{stationName}";

            // Set text if the prefab has a TextMesh or TMPro component
            var tm = go.GetComponentInChildren<TMPro.TextMeshPro>();
            if (tm != null) tm.text = stationName;
        }

        private void PlacePrefab(GameObject prefab, Transform parent, float s, int side, float latOffset)
        {
            var sample = route.Sample(s);
            float lat = side * (platformEdgeOffset + latOffset);
            Vector3 pos = RouteWorldPos(sample, lat, sample.y + platformHeight);
            Quaternion rot = Quaternion.Euler(0f, -sample.heading * Mathf.Rad2Deg + 90f, 0f);

            var go = Instantiate(prefab, pos, rot, parent);
        }

        private static Vector3 RouteWorldPos(SampleResult sample, float lat, float y)
        {
            return new Vector3(
                sample.x + sample.lx * lat,
                y,
                sample.z + sample.lz * lat);
        }
    }
}
