// SceneryBuilder — procedural lineside scenery along the route corridor.
// Port of web/src/game/world/richScenery.js concepts for Unity GPU instancing.
//
// Places trees, houses, village clusters, props (poles, towers, haystacks),
// boundary walls and bushes using seeded randomness (same world every run).
// All repeated objects are drawn via MeshInstancer (1 draw call per type).
// Placement respects formation clearance, station yards and biome weights.

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    [System.Serializable]
    public class SceneryPrefabSet
    {
        [Header("Trees")]
        public GameObject peepalTree;
        public GameObject mangoTree;
        public GameObject neemTree;
        public GameObject banyanTree;
        public GameObject palmTree;
        public GameObject bambooClump;

        [Header("Houses")]
        public GameObject flatHouse;       // 1-3 floors, concrete
        public GameObject brickHouse;      // 1-2 floors, brick
        public GameObject hutHouse;        // 1 floor, mud/thatch
        public GameObject apartment;       // 4-8 floors

        [Header("Props")]
        public GameObject electricPole;
        public GameObject mobileTower;
        public GameObject haystack;
        public GameObject boundaryWall;
        public GameObject waterTower;
        public GameObject shrine;

        [Header("Vegetation")]
        public GameObject bush;
        public GameObject grassPatch;
    }

    public class SceneryBuilder : MonoBehaviour
    {
        [Header("Configuration")]
        public float cellLength = 600f;          // metres along route per scenery cell
        public float minTrackClearance = 14f;     // no objects closer than this to track centre
        public float maxLateralDistance = 280f;    // how far from the track objects can be placed
        public float viewDistance = 1000f;         // cull distance for scenery cells
        public float detailViewDistance = 200f;    // cull distance for near-layer (bushes, grass)

        [Header("Prefabs")]
        public SceneryPrefabSet prefabs;

        [Header("Materials")]
        public Material sceneryMaterial;

        // Runtime
        private Route route;
        private string biome;
        private float density;
        private SceneryCell[] cells;
        private StationConfig[] stations;

        // Seeded RNG (matches web's seededRandom(9001))
        private uint rngState;

        public void Build(Route route, string biome, StationConfig[] stations = null,
            float density = 1f)
        {
            this.route = route;
            this.biome = biome ?? "north-plains";
            this.density = Mathf.Clamp(density, 0.3f, 1.5f);
            this.stations = stations;
            Clear();

            rngState = 9001; // same seed as web

            int cellCount = Mathf.CeilToInt(route.length / cellLength);
            cells = new SceneryCell[cellCount];

            for (int i = 0; i < cellCount; i++)
            {
                float startS = i * cellLength;
                float endS = Mathf.Min((i + 1) * cellLength, route.length);
                cells[i] = BuildCell(i, startS, endS);
            }

            // Start all inactive
            for (int i = 0; i < cells.Length; i++)
            {
                cells[i].farGo.SetActive(false);
                if (cells[i].nearGo != null)
                    cells[i].nearGo.SetActive(false);
            }
        }

        public void Clear()
        {
            if (cells != null)
            {
                foreach (var c in cells)
                {
                    if (c.farGo != null) Destroy(c.farGo);
                    if (c.nearGo != null) Destroy(c.nearGo);
                }
            }
            cells = null;
        }

        public void CullCells(float cameraS)
        {
            if (cells == null) return;

            float behind = 200f;
            float farMin = cameraS - behind;
            float farMax = cameraS + viewDistance;
            float nearMin = cameraS - 100f;
            float nearMax = cameraS + detailViewDistance;

            for (int i = 0; i < cells.Length; i++)
            {
                float s = cells[i].startS;
                float e = cells[i].endS;
                bool farVisible = e >= farMin && s <= farMax;
                bool nearVisible = e >= nearMin && s <= nearMax;

                cells[i].farGo.SetActive(farVisible);
                if (cells[i].nearGo != null)
                    cells[i].nearGo.SetActive(nearVisible);
            }
        }

        // ---- Cell construction ----

        private SceneryCell BuildCell(int index, float startS, float endS)
        {
            var farGo = new GameObject($"SceneryCell_Far_{index}");
            farGo.transform.SetParent(transform, false);

            var nearGo = new GameObject($"SceneryCell_Near_{index}");
            nearGo.transform.SetParent(transform, false);

            float midS = (startS + endS) * 0.5f;

            // Determine what's near this cell
            bool nearStation = IsNearStation(midS, 500f);
            bool inTown = IsNearStation(midS, 1200f);

            // 1. Trees along the line
            PlaceTrees(farGo, startS, endS, inTown);

            // 2. Houses / village clusters
            PlaceHouses(farGo, startS, endS, inTown, nearStation);

            // 3. Props (poles, towers, haystacks)
            PlaceProps(farGo, startS, endS, inTown);

            // 4. Bushes and grass (near layer)
            PlaceVegetation(nearGo, startS, endS);

            // 5. Boundary walls near stations
            if (nearStation)
                PlaceBoundaryWalls(farGo, startS, endS);

            return new SceneryCell
            {
                farGo = farGo,
                nearGo = nearGo,
                startS = startS,
                endS = endS
            };
        }

        private void PlaceTrees(GameObject parent, float startS, float endS, bool inTown)
        {
            float spacing = inTown ? 40f : 25f;
            float treeChance = inTown ? 0.3f : 0.55f;

            for (float s = startS; s < endS; s += spacing)
            {
                if (Rand() > treeChance * density) continue;

                float side = Rand() < 0.5f ? 1f : -1f;
                float lat = side * (minTrackClearance + 4f + Rand() * Rand() * (maxLateralDistance - minTrackClearance));

                if (IsInStationYard(s, lat)) continue;

                PlaceObject(parent, PickTree(), s, lat, Rand() * 360f,
                    0.8f + Rand() * 0.5f);
            }
        }

        private void PlaceHouses(GameObject parent, float startS, float endS,
            bool inTown, bool nearStation)
        {
            // Villages: clusters of houses at intervals
            float villageSpacing = 400f + Rand() * 200f;
            float nextVillage = startS + Rand() * villageSpacing * 0.5f;

            for (float s = startS; s < endS; s += 20f + Rand() * 15f)
            {
                bool isVillage = Mathf.Abs(s - nextVillage) < 120f;
                if (s > nextVillage + 120f)
                    nextVillage += villageSpacing + Rand() * 200f;

                float houseChance;
                if (inTown) houseChance = 0.6f;
                else if (isVillage) houseChance = 0.5f;
                else houseChance = 0.08f;

                if (Rand() > houseChance * density) continue;

                float side = Rand() < 0.5f ? 1f : -1f;
                float baseLat = inTown ? 25f : (isVillage ? 45f : 60f);
                float lat = side * (baseLat + Rand() * (inTown ? 160f : 200f));

                if (Mathf.Abs(lat) < minTrackClearance || IsInStationYard(s, lat))
                    continue;

                GameObject prefab = PickHouse(inTown);
                float yaw = Rand() * 360f;
                // Houses tend to face the track
                if (Rand() < 0.6f)
                    yaw = lat > 0 ? 180f : 0f;

                float scale = 0.9f + Rand() * 0.3f;
                PlaceObject(parent, prefab, s, lat, yaw, scale);

                // Town: sometimes place adjacent houses
                if (inTown && Rand() < 0.4f * density)
                {
                    PlaceObject(parent, PickHouse(true), s + 8f + Rand() * 4f,
                        lat + side * (8f + Rand() * 4f), yaw + (Rand() - 0.5f) * 30f, scale);
                }
            }
        }

        private void PlaceProps(GameObject parent, float startS, float endS, bool inTown)
        {
            // Electric poles along the line
            if (prefabs.electricPole != null)
            {
                for (float s = startS; s < endS; s += 50f + Rand() * 10f)
                {
                    if (Rand() > 0.7f * density) continue;
                    float side = Rand() < 0.5f ? 1f : -1f;
                    float lat = side * (18f + Rand() * 60f);
                    if (!IsInStationYard(s, lat))
                        PlaceObject(parent, prefabs.electricPole, s, lat, 0f, 1f);
                }
            }

            // Mobile towers (sparse)
            if (prefabs.mobileTower != null)
            {
                for (float s = startS + Rand() * 300f; s < endS; s += 800f + Rand() * 600f)
                {
                    if (Rand() > 0.5f) continue;
                    float side = Rand() < 0.5f ? 1f : -1f;
                    float lat = side * (80f + Rand() * 200f);
                    PlaceObject(parent, prefabs.mobileTower, s, lat, Rand() * 360f, 1f);
                }
            }

            // Haystacks in rural areas
            if (prefabs.haystack != null && !inTown)
            {
                for (float s = startS + Rand() * 100f; s < endS; s += 150f + Rand() * 200f)
                {
                    if (Rand() > 0.3f * density) continue;
                    float side = Rand() < 0.5f ? 1f : -1f;
                    float lat = side * (30f + Rand() * 120f);
                    if (!IsInStationYard(s, lat))
                        PlaceObject(parent, prefabs.haystack, s, lat, Rand() * 360f,
                            0.7f + Rand() * 0.6f);
                }
            }

            // Water towers near villages
            if (prefabs.waterTower != null)
            {
                for (float s = startS + Rand() * 400f; s < endS; s += 600f + Rand() * 400f)
                {
                    if (Rand() > 0.3f) continue;
                    float side = Rand() < 0.5f ? 1f : -1f;
                    float lat = side * (50f + Rand() * 100f);
                    PlaceObject(parent, prefabs.waterTower, s, lat, Rand() * 360f, 1f);
                }
            }

            // Shrines
            if (prefabs.shrine != null)
            {
                for (float s = startS + Rand() * 300f; s < endS; s += 500f + Rand() * 500f)
                {
                    if (Rand() > 0.25f) continue;
                    float side = Rand() < 0.5f ? 1f : -1f;
                    float lat = side * (20f + Rand() * 60f);
                    if (!IsInStationYard(s, lat))
                        PlaceObject(parent, prefabs.shrine, s, lat, Rand() * 360f,
                            0.8f + Rand() * 0.4f);
                }
            }
        }

        private void PlaceVegetation(GameObject parent, float startS, float endS)
        {
            // Bushes and grass near the track
            for (float s = startS; s < endS; s += 5f)
            {
                if (Rand() > 0.5f * density) continue;
                float side = Rand() < 0.5f ? 1f : -1f;
                float lat = side * (8f + Rand() * Rand() * 35f);
                if (IsInStationYard(s, lat)) continue;

                GameObject prefab = Rand() < 0.3f ? prefabs.bush : prefabs.grassPatch;
                if (prefab != null)
                    PlaceObject(parent, prefab, s, lat, Rand() * 360f,
                        0.6f + Rand() * 0.8f);
            }
        }

        private void PlaceBoundaryWalls(GameObject parent, float startS, float endS)
        {
            if (prefabs.boundaryWall == null) return;

            for (float side = -1f; side <= 1f; side += 2f)
            {
                float lat = side * 19f;
                for (float s = startS; s < endS; s += 3.5f)
                {
                    if (Rand() > 0.85f) continue;
                    if (IsInStationYard(s, lat)) continue;
                    PlaceObject(parent, prefabs.boundaryWall, s, lat,
                        0f, 1f); // walls align with track
                }
            }
        }

        // ---- Object placement ----

        private void PlaceObject(GameObject parent, GameObject prefab,
            float s, float lat, float yawDeg, float scale)
        {
            if (prefab == null || route == null) return;

            var sample = route.Sample(s);
            float wx = sample.x + sample.lx * lat;
            float wz = sample.z + sample.lz * lat;
            float wy = sample.y; // TODO: use terrain.GroundHeight when available

            Vector3 pos = new(wx, wy, wz);
            float trackYaw = -sample.heading * Mathf.Rad2Deg + 90f;
            Quaternion rot = Quaternion.Euler(0f, trackYaw + yawDeg, 0f);

            var go = Instantiate(prefab, pos, rot, parent.transform);
            if (Mathf.Abs(scale - 1f) > 0.01f)
                go.transform.localScale = Vector3.one * scale;
        }

        // ---- Biome-specific picking ----

        private GameObject PickTree()
        {
            // Biome-weighted tree selection (matches web TREE_MIX)
            float r = Rand();
            return biome switch
            {
                "north-plains" => r < 0.25f ? prefabs.peepalTree
                    : r < 0.45f ? prefabs.mangoTree
                    : r < 0.65f ? prefabs.neemTree
                    : r < 0.72f ? prefabs.banyanTree
                    : prefabs.palmTree,

                "satpura" or "central-plateau" => r < 0.35f ? prefabs.mangoTree
                    : r < 0.50f ? prefabs.peepalTree
                    : r < 0.60f ? prefabs.bambooClump
                    : r < 0.70f ? prefabs.banyanTree
                    : prefabs.neemTree,

                "coastal-plains" => r < 0.50f ? prefabs.palmTree
                    : r < 0.65f ? prefabs.neemTree
                    : r < 0.80f ? prefabs.mangoTree
                    : prefabs.banyanTree,

                "ravines" => r < 0.40f ? prefabs.neemTree
                    : r < 0.60f ? prefabs.peepalTree
                    : prefabs.mangoTree,

                "deccan" => r < 0.35f ? prefabs.neemTree
                    : r < 0.55f ? prefabs.peepalTree
                    : r < 0.75f ? prefabs.mangoTree
                    : prefabs.palmTree,

                _ => r < 0.30f ? prefabs.peepalTree
                    : r < 0.55f ? prefabs.mangoTree
                    : r < 0.75f ? prefabs.neemTree
                    : prefabs.palmTree
            } ?? prefabs.peepalTree ?? prefabs.mangoTree;
        }

        private GameObject PickHouse(bool inTown)
        {
            // Biome + town-weighted house selection (matches web MIX)
            float r = Rand();

            if (inTown)
            {
                return r < 0.15f ? prefabs.apartment
                    : r < 0.55f ? prefabs.flatHouse
                    : r < 0.80f ? prefabs.brickHouse
                    : prefabs.hutHouse;
            }

            return biome switch
            {
                "north-plains" => r < 0.40f ? prefabs.flatHouse
                    : r < 0.75f ? prefabs.brickHouse
                    : r < 0.90f ? prefabs.hutHouse
                    : prefabs.flatHouse,

                "coastal-plains" => r < 0.45f ? prefabs.flatHouse
                    : r < 0.75f ? prefabs.hutHouse
                    : prefabs.brickHouse,

                _ => r < 0.35f ? prefabs.brickHouse
                    : r < 0.70f ? prefabs.flatHouse
                    : r < 0.85f ? prefabs.hutHouse
                    : prefabs.flatHouse
            } ?? prefabs.flatHouse ?? prefabs.brickHouse;
        }

        // ---- Helpers ----

        private bool IsNearStation(float s, float radius)
        {
            if (stations == null) return false;
            foreach (var st in stations)
                if (Mathf.Abs(s - st.s) < radius)
                    return true;
            return false;
        }

        private bool IsInStationYard(float s, float lat)
        {
            if (stations == null) return false;
            foreach (var st in stations)
            {
                float halfPlatform = st.platformLength * 0.5f;
                float yardExtent = halfPlatform + 200f; // yard extends beyond platforms
                if (Mathf.Abs(s - st.s) < yardExtent && Mathf.Abs(lat) < 25f)
                    return true;
            }
            return false;
        }

        /// <summary>
        /// Seeded random: xorshift32, same as web's seededRandom.
        /// Returns [0, 1).
        /// </summary>
        private float Rand()
        {
            rngState ^= rngState << 13;
            rngState ^= rngState >> 17;
            rngState ^= rngState << 5;
            return (rngState & 0x7FFFFFFF) / (float)0x7FFFFFFF;
        }

        private struct SceneryCell
        {
            public GameObject farGo;
            public GameObject nearGo;
            public float startS;
            public float endS;
        }
    }
}
