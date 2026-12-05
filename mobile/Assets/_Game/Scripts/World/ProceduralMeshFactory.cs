// ProceduralMeshFactory — generates runtime meshes for track, station and scenery objects.
// These are used when no imported GLB model is available (the default on first setup).
// Every mesh is minimal-triangle, flat-shaded, and GPU-instancing-friendly.

using UnityEngine;

namespace BharatRailSim.World
{
    public static class ProceduralMeshFactory
    {
        // ── Track primitives ──

        /// <summary>
        /// PSC sleeper: 2.75m x 0.25m x 0.21m concrete block.
        /// </summary>
        public static Mesh CreateSleeper(float width = 2.75f, float height = 0.21f, float depth = 0.25f)
        {
            return CreateBox(width, height, depth, "Sleeper");
        }

        /// <summary>
        /// Rail segment: 5m long, 60 kg/m IRS profile approximated as a T-beam.
        /// Head: 72mm wide, 40mm tall. Web: 17mm wide, 100mm tall. Foot: 150mm wide, 32mm tall.
        /// Simplified to a thin box for instancing.
        /// </summary>
        public static Mesh CreateRailSegment(float length = 5f)
        {
            // Simplified: a thin tall box
            float headWidth = 0.072f;
            float totalHeight = 0.172f;
            return CreateBox(headWidth, totalHeight, length, "Rail");
        }

        /// <summary>
        /// OHE mast: a tapered pole ~5.5m tall with a horizontal cantilever arm.
        /// </summary>
        public static Mesh CreateOHEMast(float height = 5.5f)
        {
            // Pole (tapered cylinder approximation using a prism)
            int sides = 6;
            float botRadius = 0.12f;
            float topRadius = 0.08f;
            float armLength = 2.5f;
            float armHeight = 0.08f;

            int vertCount = sides * 2 + 8; // pole + arm box
            var verts = new Vector3[vertCount];
            var norms = new Vector3[vertCount];

            // Pole vertices
            for (int i = 0; i < sides; i++)
            {
                float angle = i * Mathf.PI * 2f / sides;
                float cos = Mathf.Cos(angle);
                float sin = Mathf.Sin(angle);
                verts[i] = new Vector3(cos * botRadius, 0f, sin * botRadius);
                verts[i + sides] = new Vector3(cos * topRadius, height, sin * topRadius);
                norms[i] = new Vector3(cos, 0f, sin).normalized;
                norms[i + sides] = norms[i];
            }

            // Arm vertices (box at top)
            int armBase = sides * 2;
            float halfArm = armHeight * 0.5f;
            verts[armBase + 0] = new Vector3(0f, height - halfArm, 0f);
            verts[armBase + 1] = new Vector3(armLength, height - halfArm, 0f);
            verts[armBase + 2] = new Vector3(armLength, height + halfArm, 0f);
            verts[armBase + 3] = new Vector3(0f, height + halfArm, 0f);
            verts[armBase + 4] = new Vector3(0f, height - halfArm, armHeight);
            verts[armBase + 5] = new Vector3(armLength, height - halfArm, armHeight);
            verts[armBase + 6] = new Vector3(armLength, height + halfArm, armHeight);
            verts[armBase + 7] = new Vector3(0f, height + halfArm, armHeight);
            for (int i = armBase; i < vertCount; i++)
                norms[i] = Vector3.up;

            // Triangles
            int triCount = sides * 6 + 36; // pole sides + arm box
            var tris = new int[triCount];
            int ti = 0;

            // Pole sides
            for (int i = 0; i < sides; i++)
            {
                int next = (i + 1) % sides;
                tris[ti++] = i; tris[ti++] = i + sides; tris[ti++] = next;
                tris[ti++] = next; tris[ti++] = i + sides; tris[ti++] = next + sides;
            }

            // Arm box (6 faces)
            int a = armBase;
            // Front
            tris[ti++] = a + 0; tris[ti++] = a + 2; tris[ti++] = a + 1;
            tris[ti++] = a + 0; tris[ti++] = a + 3; tris[ti++] = a + 2;
            // Back
            tris[ti++] = a + 4; tris[ti++] = a + 5; tris[ti++] = a + 6;
            tris[ti++] = a + 4; tris[ti++] = a + 6; tris[ti++] = a + 7;
            // Top
            tris[ti++] = a + 3; tris[ti++] = a + 7; tris[ti++] = a + 6;
            tris[ti++] = a + 3; tris[ti++] = a + 6; tris[ti++] = a + 2;
            // Bottom
            tris[ti++] = a + 0; tris[ti++] = a + 1; tris[ti++] = a + 5;
            tris[ti++] = a + 0; tris[ti++] = a + 5; tris[ti++] = a + 4;
            // Left
            tris[ti++] = a + 0; tris[ti++] = a + 4; tris[ti++] = a + 7;
            tris[ti++] = a + 0; tris[ti++] = a + 7; tris[ti++] = a + 3;
            // Right
            tris[ti++] = a + 1; tris[ti++] = a + 2; tris[ti++] = a + 6;
            tris[ti++] = a + 1; tris[ti++] = a + 6; tris[ti++] = a + 5;

            var mesh = new Mesh { name = "OHEMast" };
            mesh.vertices = verts;
            mesh.normals = norms;
            mesh.triangles = tris;
            mesh.RecalculateBounds();
            return mesh;
        }

        // ── Signal ──

        /// <summary>
        /// Signal post with 3 lamp positions (Lamp_Top, Lamp_Mid, Lamp_Bot).
        /// Returns a GameObject hierarchy (not just a mesh).
        /// </summary>
        public static GameObject CreateSignalPost(Material postMaterial, Material lampOffMaterial)
        {
            var root = new GameObject("SignalPost");

            // Pole
            float poleHeight = 6f;
            float poleRadius = 0.08f;
            var poleMesh = CreateCylinder(poleRadius, poleHeight, 6, "SignalPole");
            var poleGo = CreateMeshGO("Pole", poleMesh, postMaterial, root.transform);
            poleGo.transform.localPosition = new Vector3(0f, poleHeight * 0.5f, 0f);

            // Lamp housing (black box behind the lamps)
            float housingW = 0.4f, housingH = 1.2f, housingD = 0.25f;
            var housingMesh = CreateBox(housingW, housingH, housingD, "LampHousing");
            var housingGo = CreateMeshGO("Housing", housingMesh, postMaterial, root.transform);
            housingGo.transform.localPosition = new Vector3(0f, poleHeight + housingH * 0.5f, 0f);

            // Three lamp spheres
            float lampRadius = 0.12f;
            var lampMesh = CreateSphere(lampRadius, 8, 6, "Lamp");
            float[] lampY = { poleHeight + housingH - 0.2f, poleHeight + housingH * 0.5f, poleHeight + 0.2f };
            string[] names = { "Lamp_Top", "Lamp_Mid", "Lamp_Bot" };
            for (int i = 0; i < 3; i++)
            {
                var lampGo = CreateMeshGO(names[i], lampMesh, lampOffMaterial, root.transform);
                lampGo.transform.localPosition = new Vector3(0f, lampY[i], housingD * 0.5f + lampRadius);
            }

            return root;
        }

        // ── Station primitives ──

        /// <summary>
        /// Name board: a rectangular sign with a TextMeshPro child.
        /// </summary>
        public static GameObject CreateNameBoard(Material boardMaterial)
        {
            var root = new GameObject("NameBoard");

            // Board
            float w = 4f, h = 1.2f, d = 0.05f;
            var boardMesh = CreateBox(w, h, d, "NameBoardMesh");
            var boardGo = CreateMeshGO("Board", boardMesh, boardMaterial, root.transform);

            // Pole
            var poleMesh = CreateCylinder(0.04f, 2.5f, 4, "NameBoardPole");
            var poleGo = CreateMeshGO("Pole", poleMesh, boardMaterial, root.transform);
            poleGo.transform.localPosition = new Vector3(0f, -1.25f, 0f);

            // TMPro text (added at runtime by StationBuilder if TMPro is available)
            var textGo = new GameObject("Text");
            textGo.transform.SetParent(root.transform, false);
            textGo.transform.localPosition = new Vector3(0f, 0f, d * 0.5f + 0.01f);

            return root;
        }

        /// <summary>
        /// Simple platform shelter: 4 pillars + roof.
        /// </summary>
        public static GameObject CreateShelter(Material roofMaterial, Material pillarMaterial)
        {
            var root = new GameObject("Shelter");

            float w = 10f, d = 4f, roofH = 3.5f, pillarR = 0.1f;
            var pillarMesh = CreateCylinder(pillarR, roofH, 6, "Pillar");

            // 4 pillars
            float hw = w * 0.45f, hd = d * 0.45f;
            foreach (var pos in new[] {
                new Vector3(-hw, roofH * 0.5f, -hd),
                new Vector3(hw, roofH * 0.5f, -hd),
                new Vector3(-hw, roofH * 0.5f, hd),
                new Vector3(hw, roofH * 0.5f, hd)
            })
            {
                var p = CreateMeshGO("Pillar", pillarMesh, pillarMaterial, root.transform);
                p.transform.localPosition = pos;
            }

            // Roof slab
            var roofMesh = CreateBox(w, 0.15f, d, "ShelterRoof");
            var roofGo = CreateMeshGO("Roof", roofMesh, roofMaterial, root.transform);
            roofGo.transform.localPosition = new Vector3(0f, roofH, 0f);

            return root;
        }

        /// <summary>
        /// Simple station building: a box with a pitched roof.
        /// </summary>
        public static GameObject CreateStationBuilding(Material wallMaterial, Material roofMaterial)
        {
            var root = new GameObject("StationBuilding");

            float w = 12f, h = 4f, d = 8f;
            var wallMesh = CreateBox(w, h, d, "BuildingWalls");
            var wallGo = CreateMeshGO("Walls", wallMesh, wallMaterial, root.transform);
            wallGo.transform.localPosition = new Vector3(0f, h * 0.5f, 0f);

            // Pitched roof (simple triangle prism)
            float roofPeak = 2f;
            var roofMesh = CreatePrism(w + 0.5f, roofPeak, d + 0.5f, "Roof");
            var roofGo = CreateMeshGO("Roof", roofMesh, roofMaterial, root.transform);
            roofGo.transform.localPosition = new Vector3(0f, h, 0f);

            return root;
        }

        // ── Scenery primitives ──

        /// <summary>
        /// Simple tree: a brown cylinder trunk + green sphere/cone canopy.
        /// </summary>
        public static GameObject CreateTree(string kind, Material trunkMaterial, Material leafMaterial)
        {
            var root = new GameObject($"Tree_{kind}");

            float trunkH = kind == "palm" ? 8f : 3f;
            float trunkR = kind == "banyan" ? 0.3f : 0.15f;
            float canopyR = kind switch
            {
                "banyan" => 4f,
                "peepal" => 3f,
                "neem" => 2.5f,
                "mango" => 3.5f,
                _ => 2f
            };

            var trunkMesh = CreateCylinder(trunkR, trunkH, 6, "Trunk");
            var trunkGo = CreateMeshGO("Trunk", trunkMesh, trunkMaterial, root.transform);
            trunkGo.transform.localPosition = new Vector3(0f, trunkH * 0.5f, 0f);

            if (kind == "palm")
            {
                // Palm: cluster of 6 flat quads as fronds
                for (int i = 0; i < 6; i++)
                {
                    float angle = i * 60f;
                    var frondMesh = CreateQuad(3f, 0.6f, "Frond");
                    var frondGo = CreateMeshGO($"Frond_{i}", frondMesh, leafMaterial, root.transform);
                    frondGo.transform.localPosition = new Vector3(0f, trunkH, 0f);
                    frondGo.transform.localRotation = Quaternion.Euler(-30f, angle, 0f);
                }
            }
            else if (kind == "bamboo")
            {
                // Bamboo: cluster of thin tall cylinders
                for (int i = 0; i < 5; i++)
                {
                    float ox = (i - 2) * 0.4f;
                    float h = 6f + i * 0.5f;
                    var stalkMesh = CreateCylinder(0.03f, h, 4, "Stalk");
                    var stalkGo = CreateMeshGO($"Stalk_{i}", stalkMesh, leafMaterial, root.transform);
                    stalkGo.transform.localPosition = new Vector3(ox, h * 0.5f, 0f);
                }
            }
            else
            {
                // Deciduous: sphere canopy
                var canopyMesh = CreateSphere(canopyR, 10, 8, "Canopy");
                var canopyGo = CreateMeshGO("Canopy", canopyMesh, leafMaterial, root.transform);
                canopyGo.transform.localPosition = new Vector3(0f, trunkH + canopyR * 0.7f, 0f);
            }

            return root;
        }

        /// <summary>
        /// Simple house: a box + flat or pitched roof.
        /// </summary>
        public static GameObject CreateHouse(string kind, Material wallMaterial, Material roofMaterial)
        {
            var root = new GameObject($"House_{kind}");

            float w, h, d;
            switch (kind)
            {
                case "apartment":
                    w = 10f; h = 18f; d = 10f;
                    break;
                case "flat":
                    w = 8f; h = 6f; d = 8f;
                    break;
                case "brick":
                    w = 6f; h = 4f; d = 6f;
                    break;
                default: // hut
                    w = 4f; h = 2.5f; d = 4f;
                    break;
            }

            var wallMesh = CreateBox(w, h, d, "Walls");
            var wallGo = CreateMeshGO("Walls", wallMesh, wallMaterial, root.transform);
            wallGo.transform.localPosition = new Vector3(0f, h * 0.5f, 0f);

            if (kind == "hut")
            {
                // Pitched roof
                var roofMesh2 = CreatePrism(w + 0.3f, 1.5f, d + 0.3f, "Roof");
                var roofGo = CreateMeshGO("Roof", roofMesh2, roofMaterial, root.transform);
                roofGo.transform.localPosition = new Vector3(0f, h, 0f);
            }
            else
            {
                // Flat roof slab
                var slabMesh = CreateBox(w + 0.1f, 0.15f, d + 0.1f, "Roof");
                var slabGo = CreateMeshGO("Roof", slabMesh, roofMaterial, root.transform);
                slabGo.transform.localPosition = new Vector3(0f, h + 0.075f, 0f);
            }

            return root;
        }

        // ── Prop primitives ──

        public static GameObject CreateElectricPole(Material material)
        {
            var root = new GameObject("ElectricPole");
            var poleMesh = CreateCylinder(0.06f, 9f, 6, "Pole");
            var go = CreateMeshGO("Pole", poleMesh, material, root.transform);
            go.transform.localPosition = new Vector3(0f, 4.5f, 0f);

            // Cross-arm
            var armMesh = CreateBox(1.8f, 0.06f, 0.06f, "CrossArm");
            var armGo = CreateMeshGO("Arm", armMesh, material, root.transform);
            armGo.transform.localPosition = new Vector3(0f, 8.5f, 0f);
            return root;
        }

        public static GameObject CreateMobileTower(Material material)
        {
            var root = new GameObject("MobileTower");
            // Lattice tower approximated as 3 thin cylinders
            float h = 30f;
            for (int i = 0; i < 3; i++)
            {
                float angle = i * 120f;
                float r = 0.6f;
                float x = Mathf.Cos(angle * Mathf.Deg2Rad) * r;
                float z = Mathf.Sin(angle * Mathf.Deg2Rad) * r;
                var legMesh = CreateCylinder(0.04f, h, 4, "Leg");
                var legGo = CreateMeshGO($"Leg_{i}", legMesh, material, root.transform);
                legGo.transform.localPosition = new Vector3(x, h * 0.5f, z);
            }
            // Dish at top
            var dishMesh = CreateBox(1f, 0.3f, 0.1f, "Dish");
            var dishGo = CreateMeshGO("Dish", dishMesh, material, root.transform);
            dishGo.transform.localPosition = new Vector3(0f, h - 1f, 0f);
            return root;
        }

        public static GameObject CreateHaystack(Material material)
        {
            var root = new GameObject("Haystack");
            var mesh = CreateSphere(1.5f, 8, 6, "Haystack");
            var go = CreateMeshGO("Mesh", mesh, material, root.transform);
            go.transform.localPosition = new Vector3(0f, 0.8f, 0f);
            go.transform.localScale = new Vector3(1f, 0.6f, 1f); // squashed
            return root;
        }

        public static GameObject CreateBoundaryWall(Material material)
        {
            var root = new GameObject("BoundaryWall");
            var mesh = CreateBox(3f, 2.1f, 0.2f, "Wall");
            var go = CreateMeshGO("Mesh", mesh, material, root.transform);
            go.transform.localPosition = new Vector3(0f, 1.05f, 0f);
            return root;
        }

        public static GameObject CreateWaterTower(Material material)
        {
            var root = new GameObject("WaterTower");
            // Tank
            var tankMesh = CreateCylinder(1.5f, 2f, 8, "Tank");
            var tankGo = CreateMeshGO("Tank", tankMesh, material, root.transform);
            tankGo.transform.localPosition = new Vector3(0f, 7f, 0f);
            // 4 legs
            for (int i = 0; i < 4; i++)
            {
                float angle = i * 90f + 45f;
                float x = Mathf.Cos(angle * Mathf.Deg2Rad) * 1f;
                float z = Mathf.Sin(angle * Mathf.Deg2Rad) * 1f;
                var legMesh = CreateCylinder(0.08f, 6f, 4, "Leg");
                var legGo = CreateMeshGO($"Leg_{i}", legMesh, material, root.transform);
                legGo.transform.localPosition = new Vector3(x, 3f, z);
            }
            return root;
        }

        public static GameObject CreateShrine(Material material)
        {
            var root = new GameObject("Shrine");
            // Base
            var baseMesh = CreateBox(2f, 1f, 2f, "Base");
            var baseGo = CreateMeshGO("Base", baseMesh, material, root.transform);
            baseGo.transform.localPosition = new Vector3(0f, 0.5f, 0f);
            // Spire
            var spireMesh = CreateCylinder(0.3f, 2f, 6, "Spire");
            var spireGo = CreateMeshGO("Spire", spireMesh, material, root.transform);
            spireGo.transform.localPosition = new Vector3(0f, 2f, 0f);
            return root;
        }

        public static GameObject CreateBush(Material material)
        {
            var root = new GameObject("Bush");
            var mesh = CreateSphere(0.6f, 6, 4, "Bush");
            var go = CreateMeshGO("Mesh", mesh, material, root.transform);
            go.transform.localPosition = new Vector3(0f, 0.4f, 0f);
            go.transform.localScale = new Vector3(1.2f, 0.8f, 1.1f);
            return root;
        }

        public static GameObject CreateGrassPatch(Material material)
        {
            var root = new GameObject("GrassPatch");
            // 3 crossed quads
            for (int i = 0; i < 3; i++)
            {
                float angle = i * 60f;
                var quadMesh = CreateQuad(0.8f, 0.5f, "Grass");
                var go = CreateMeshGO($"Blade_{i}", quadMesh, material, root.transform);
                go.transform.localPosition = new Vector3(0f, 0.25f, 0f);
                go.transform.localRotation = Quaternion.Euler(0f, angle, 0f);
            }
            return root;
        }

        /// <summary>
        /// Loco placeholder body (orange box + cab shape). Used until GLB loads.
        /// </summary>
        public static GameObject CreateLocoPlaceholder(Material bodyMaterial, Material cabMaterial)
        {
            var root = new GameObject("LocoPlaceholder");

            // Body
            var bodyMesh = CreateBox(3.2f, 3.2f, 20.56f, "LocoBody");
            var bodyGo = CreateMeshGO("Body", bodyMesh, bodyMaterial, root.transform);
            bodyGo.transform.localPosition = new Vector3(0f, 2.17f, 0f);

            // Cab (raised section at front)
            var cabMesh = CreateBox(3.0f, 1.0f, 4f, "LocoCab");
            var cabGo = CreateMeshGO("Cab", cabMesh, cabMaterial, root.transform);
            cabGo.transform.localPosition = new Vector3(0f, 4.17f, 7f);

            // Wheels child (for rotation)
            var wheels = new GameObject("Wheels");
            wheels.transform.SetParent(root.transform, false);

            return root;
        }

        /// <summary>
        /// Coach placeholder body (blue/red box). Used until GLB loads.
        /// </summary>
        public static GameObject CreateCoachPlaceholder(Material material)
        {
            var root = new GameObject("CoachPlaceholder");

            var bodyMesh = CreateBox(3.25f, 3.0f, 23.54f, "CoachBody");
            var bodyGo = CreateMeshGO("Body", bodyMesh, material, root.transform);
            bodyGo.transform.localPosition = new Vector3(0f, 2.07f, 0f);

            // Wheels child
            var wheels = new GameObject("Wheels");
            wheels.transform.SetParent(root.transform, false);

            // LOD children (both point to the same mesh for now)
            bodyGo.name = "Detail";
            var simple = CreateMeshGO("Simple", bodyMesh, material, root.transform);
            simple.transform.localPosition = bodyGo.transform.localPosition;
            simple.SetActive(false);

            return root;
        }

        // ── Primitive mesh builders ──

        public static Mesh CreateBox(float w, float h, float d, string name = "Box")
        {
            float hw = w * 0.5f, hh = h * 0.5f, hd = d * 0.5f;
            var verts = new Vector3[]
            {
                // Front
                new(-hw, -hh, hd), new(hw, -hh, hd), new(hw, hh, hd), new(-hw, hh, hd),
                // Back
                new(hw, -hh, -hd), new(-hw, -hh, -hd), new(-hw, hh, -hd), new(hw, hh, -hd),
                // Top
                new(-hw, hh, hd), new(hw, hh, hd), new(hw, hh, -hd), new(-hw, hh, -hd),
                // Bottom
                new(-hw, -hh, -hd), new(hw, -hh, -hd), new(hw, -hh, hd), new(-hw, -hh, hd),
                // Left
                new(-hw, -hh, -hd), new(-hw, -hh, hd), new(-hw, hh, hd), new(-hw, hh, -hd),
                // Right
                new(hw, -hh, hd), new(hw, -hh, -hd), new(hw, hh, -hd), new(hw, hh, hd),
            };
            var tris = new int[]
            {
                0,2,1, 0,3,2,   4,6,5, 4,7,6,   8,10,9, 8,11,10,
                12,14,13, 12,15,14,  16,18,17, 16,19,18,  20,22,21, 20,23,22
            };
            var mesh = new Mesh { name = name, vertices = verts, triangles = tris };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreateCylinder(float radius, float height, int sides, string name = "Cylinder")
        {
            int vertCount = sides * 2 + 2; // sides top + sides bottom + 2 caps
            var verts = new Vector3[sides * 4 + 2];
            var tris = new int[sides * 12];
            int vi = 0, ti = 0;

            // Side vertices (duplicated for normals)
            for (int i = 0; i < sides; i++)
            {
                float a = i * Mathf.PI * 2f / sides;
                float c = Mathf.Cos(a), s = Mathf.Sin(a);
                verts[vi++] = new Vector3(c * radius, -height * 0.5f, s * radius);
                verts[vi++] = new Vector3(c * radius, height * 0.5f, s * radius);
            }

            // Side triangles
            for (int i = 0; i < sides; i++)
            {
                int b = i * 2;
                int n = ((i + 1) % sides) * 2;
                tris[ti++] = b; tris[ti++] = b + 1; tris[ti++] = n;
                tris[ti++] = n; tris[ti++] = b + 1; tris[ti++] = n + 1;
            }

            // Top and bottom caps
            int topCenter = vi;
            verts[vi++] = new Vector3(0f, height * 0.5f, 0f);
            int botCenter = vi;
            verts[vi++] = new Vector3(0f, -height * 0.5f, 0f);

            for (int i = 0; i < sides; i++)
            {
                int cur = i * 2 + 1;
                int nxt = ((i + 1) % sides) * 2 + 1;
                tris[ti++] = topCenter; tris[ti++] = cur; tris[ti++] = nxt;
            }
            for (int i = 0; i < sides; i++)
            {
                int cur = i * 2;
                int nxt = ((i + 1) % sides) * 2;
                tris[ti++] = botCenter; tris[ti++] = nxt; tris[ti++] = cur;
            }

            var mesh = new Mesh { name = name };
            mesh.SetVertices(verts, 0, vi);
            mesh.SetTriangles(tris, 0, ti, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreateSphere(float radius, int lonSegments, int latSegments, string name = "Sphere")
        {
            int vertCount = (lonSegments + 1) * (latSegments + 1);
            var verts = new Vector3[vertCount];
            var uvs = new Vector2[vertCount];
            int vi = 0;

            for (int lat = 0; lat <= latSegments; lat++)
            {
                float theta = lat * Mathf.PI / latSegments;
                float sinT = Mathf.Sin(theta), cosT = Mathf.Cos(theta);
                for (int lon = 0; lon <= lonSegments; lon++)
                {
                    float phi = lon * 2f * Mathf.PI / lonSegments;
                    float x = sinT * Mathf.Cos(phi);
                    float z = sinT * Mathf.Sin(phi);
                    verts[vi] = new Vector3(x * radius, cosT * radius, z * radius);
                    uvs[vi] = new Vector2((float)lon / lonSegments, (float)lat / latSegments);
                    vi++;
                }
            }

            int triCount = latSegments * lonSegments * 6;
            var tris = new int[triCount];
            int ti = 0;
            for (int lat = 0; lat < latSegments; lat++)
            {
                for (int lon = 0; lon < lonSegments; lon++)
                {
                    int a = lat * (lonSegments + 1) + lon;
                    int b = a + lonSegments + 1;
                    tris[ti++] = a; tris[ti++] = b; tris[ti++] = a + 1;
                    tris[ti++] = a + 1; tris[ti++] = b; tris[ti++] = b + 1;
                }
            }

            var mesh = new Mesh { name = name, vertices = verts, triangles = tris, uv = uvs };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreateQuad(float w, float h, string name = "Quad")
        {
            float hw = w * 0.5f, hh = h * 0.5f;
            var verts = new Vector3[]
            {
                new(-hw, -hh, 0f), new(hw, -hh, 0f), new(hw, hh, 0f), new(-hw, hh, 0f)
            };
            var tris = new int[] { 0, 2, 1, 0, 3, 2 };
            var uvs = new Vector2[] { new(0, 0), new(1, 0), new(1, 1), new(0, 1) };
            var mesh = new Mesh { name = name, vertices = verts, triangles = tris, uv = uvs };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh CreatePrism(float w, float h, float d, string name = "Prism")
        {
            float hw = w * 0.5f, hd = d * 0.5f;
            var verts = new Vector3[]
            {
                // Front triangle
                new(-hw, 0f, hd), new(hw, 0f, hd), new(0f, h, hd),
                // Back triangle
                new(hw, 0f, -hd), new(-hw, 0f, -hd), new(0f, h, -hd),
                // Left face
                new(-hw, 0f, -hd), new(-hw, 0f, hd), new(0f, h, hd), new(0f, h, -hd),
                // Right face
                new(hw, 0f, hd), new(hw, 0f, -hd), new(0f, h, -hd), new(0f, h, hd),
                // Bottom face
                new(-hw, 0f, -hd), new(hw, 0f, -hd), new(hw, 0f, hd), new(-hw, 0f, hd),
            };
            var tris = new int[]
            {
                0,2,1,  3,5,4,  6,8,7, 6,9,8,  10,12,11, 10,13,12,  14,16,15, 14,17,16
            };
            var mesh = new Mesh { name = name, vertices = verts, triangles = tris };
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        // ── Helper ──

        private static GameObject CreateMeshGO(string goName, Mesh mesh, Material mat, Transform parent)
        {
            var go = new GameObject(goName);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return go;
        }
    }
}
