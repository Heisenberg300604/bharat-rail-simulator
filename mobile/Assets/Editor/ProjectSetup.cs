// ProjectSetup — one-click Unity Editor menu that creates everything:
// scenes, materials, procedural prefabs, and wires the driving scene.
// Menu: Bharat Rail > Setup Project

#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using BharatRailSim.Core;
using BharatRailSim.World;
using BharatRailSim.Train;
using BharatRailSim.Cameras;

namespace BharatRailSim.Editor
{
    public static class ProjectSetup
    {
        private const string MatPath = "Assets/_Game/Materials";
        private const string PrefabPath = "Assets/_Game/Prefabs";
        private const string ScenePath = "Assets/_Game/Scenes";
        private const string MeshPath = "Assets/_Game/Meshes";

        [MenuItem("Bharat Rail/Setup Project (Full)", false, 0)]
        public static void SetupAll()
        {
            CreateDirectories();
            var mats = CreateMaterials();
            var prefabs = CreatePrefabs(mats);
            CreateBootScene(prefabs, mats);
            CreateDrivingScene(prefabs, mats);
            SetBuildSettings();
            Debug.Log("[ProjectSetup] Complete! Open Boot scene and press Play.");
        }

        [MenuItem("Bharat Rail/Create Materials Only", false, 20)]
        public static void CreateMaterialsOnly() => CreateMaterials();

        [MenuItem("Bharat Rail/Create Prefabs Only", false, 21)]
        public static void CreatePrefabsOnly() => CreatePrefabs(CreateMaterials());

        // ── Directory setup ──

        private static void CreateDirectories()
        {
            EnsureFolder("Assets/_Game");
            EnsureFolder(MatPath);
            EnsureFolder(PrefabPath);
            EnsureFolder(PrefabPath + "/Track");
            EnsureFolder(PrefabPath + "/Station");
            EnsureFolder(PrefabPath + "/Scenery");
            EnsureFolder(PrefabPath + "/Train");
            EnsureFolder(PrefabPath + "/Signal");
            EnsureFolder(ScenePath);
            EnsureFolder(MeshPath);
            EnsureFolder("Assets/_Game/Data/Config");
            EnsureFolder("Assets/_Game/Data/Network");
            EnsureFolder("Assets/Settings");
        }

        // ── Materials ──

        private struct MaterialSet
        {
            public Material terrain, ballast, rail, sleeper, ohe;
            public Material platform, platformEdge, stationRoof, stationWall, nameBoard;
            public Material signalPost, lampRed, lampYellow, lampGreen, lampOff;
            public Material locoBody, locoCab, coachBlue, coachRed;
            public Material treeTrunk, leafGreen, leafDarkGreen;
            public Material houseWall, houseBrick, houseRoof;
            public Material propMetal, propConcrete;
            public Material bush, grass, haystack;
        }

        private static MaterialSet CreateMaterials()
        {
            var mats = new MaterialSet();
            var shader = Shader.Find("Universal Render Pipeline/Simple Lit")
                      ?? Shader.Find("Universal Render Pipeline/Lit")
                      ?? Shader.Find("Standard");

            Material Make(string name, Color color, bool metallic = false)
            {
                var m = new Material(shader) { name = name, color = color };
                if (metallic) m.SetFloat("_Metallic", 0.6f);
                m.enableInstancing = true;
                AssetDatabase.CreateAsset(m, $"{MatPath}/{name}.mat");
                return m;
            }

            // Terrain
            mats.terrain = Make("Terrain", new Color(0.45f, 0.55f, 0.30f));

            // Track
            mats.ballast = Make("Ballast", new Color(0.5f, 0.45f, 0.4f));
            mats.rail = Make("Rail", new Color(0.4f, 0.38f, 0.36f), true);
            mats.sleeper = Make("Sleeper", new Color(0.6f, 0.58f, 0.55f));
            mats.ohe = Make("OHE", new Color(0.5f, 0.5f, 0.5f), true);

            // Station
            mats.platform = Make("Platform", new Color(0.65f, 0.63f, 0.60f));
            mats.platformEdge = Make("PlatformEdge", new Color(0.9f, 0.85f, 0.1f));
            mats.stationRoof = Make("StationRoof", new Color(0.35f, 0.32f, 0.30f));
            mats.stationWall = Make("StationWall", new Color(0.85f, 0.80f, 0.70f));
            mats.nameBoard = Make("NameBoard", new Color(0.15f, 0.25f, 0.6f));

            // Signal
            mats.signalPost = Make("SignalPost", new Color(0.3f, 0.3f, 0.3f));
            mats.lampRed = Make("LampRed", Color.red);
            mats.lampYellow = Make("LampYellow", Color.yellow);
            mats.lampGreen = Make("LampGreen", Color.green);
            mats.lampOff = Make("LampOff", new Color(0.15f, 0.15f, 0.15f));

            // Train
            mats.locoBody = Make("LocoBody", new Color(0.9f, 0.45f, 0.1f)); // WAP-7 orange
            mats.locoCab = Make("LocoCab", new Color(0.8f, 0.4f, 0.1f));
            mats.coachBlue = Make("CoachBlue", new Color(0.15f, 0.25f, 0.55f));
            mats.coachRed = Make("CoachRed", new Color(0.6f, 0.15f, 0.12f));

            // Scenery - trees
            mats.treeTrunk = Make("TreeTrunk", new Color(0.4f, 0.28f, 0.15f));
            mats.leafGreen = Make("LeafGreen", new Color(0.25f, 0.55f, 0.2f));
            mats.leafDarkGreen = Make("LeafDarkGreen", new Color(0.15f, 0.4f, 0.12f));

            // Scenery - houses
            mats.houseWall = Make("HouseWall", new Color(0.82f, 0.75f, 0.65f));
            mats.houseBrick = Make("HouseBrick", new Color(0.65f, 0.35f, 0.25f));
            mats.houseRoof = Make("HouseRoof", new Color(0.5f, 0.35f, 0.25f));

            // Scenery - props
            mats.propMetal = Make("PropMetal", new Color(0.5f, 0.5f, 0.5f), true);
            mats.propConcrete = Make("PropConcrete", new Color(0.7f, 0.68f, 0.65f));

            // Scenery - vegetation
            mats.bush = Make("Bush", new Color(0.3f, 0.5f, 0.22f));
            mats.grass = Make("Grass", new Color(0.4f, 0.6f, 0.28f));
            mats.haystack = Make("Haystack", new Color(0.75f, 0.7f, 0.4f));

            AssetDatabase.SaveAssets();
            Debug.Log($"[ProjectSetup] Created {30}+ materials in {MatPath}");
            return mats;
        }

        // ── Prefabs ──

        private struct PrefabSet
        {
            public GameObject loco, coach, brakeVan;
            public GameObject signalPost;
            public GameObject nameBoard, shelter, stationBuilding;
            public GameObject[] trees; // peepal, mango, neem, banyan, palm, bamboo
            public GameObject[] houses; // flat, brick, hut, apartment
            public GameObject electricPole, mobileTower, haystack, boundaryWall;
            public GameObject waterTower, shrine, bush, grassPatch;
            public Mesh sleeperMesh, railMesh, oheMastMesh;
        }

        private static PrefabSet CreatePrefabs(MaterialSet mats)
        {
            var p = new PrefabSet();

            // Track meshes (saved as assets, not prefabs)
            p.sleeperMesh = SaveMesh(ProceduralMeshFactory.CreateSleeper(), "Sleeper");
            p.railMesh = SaveMesh(ProceduralMeshFactory.CreateRailSegment(), "Rail");
            p.oheMastMesh = SaveMesh(ProceduralMeshFactory.CreateOHEMast(), "OHEMast");

            // Train
            p.loco = SavePrefab(ProceduralMeshFactory.CreateLocoPlaceholder(mats.locoBody, mats.locoCab),
                "Train/Loco_WAP7");
            p.coach = SavePrefab(ProceduralMeshFactory.CreateCoachPlaceholder(mats.coachRed),
                "Train/Coach_LHB");
            p.brakeVan = SavePrefab(ProceduralMeshFactory.CreateCoachPlaceholder(mats.coachRed),
                "Train/BrakeVan");

            // Signal
            p.signalPost = SavePrefab(ProceduralMeshFactory.CreateSignalPost(mats.signalPost, mats.lampOff),
                "Signal/SignalPost");

            // Station
            p.nameBoard = SavePrefab(ProceduralMeshFactory.CreateNameBoard(mats.nameBoard),
                "Station/NameBoard");
            p.shelter = SavePrefab(ProceduralMeshFactory.CreateShelter(mats.stationRoof, mats.propConcrete),
                "Station/Shelter");
            p.stationBuilding = SavePrefab(ProceduralMeshFactory.CreateStationBuilding(mats.stationWall, mats.stationRoof),
                "Station/Building");

            // Trees
            string[] treeKinds = { "peepal", "mango", "neem", "banyan", "palm", "bamboo" };
            p.trees = new GameObject[treeKinds.Length];
            for (int i = 0; i < treeKinds.Length; i++)
            {
                var leafMat = treeKinds[i] is "bamboo" or "palm" ? mats.leafDarkGreen : mats.leafGreen;
                p.trees[i] = SavePrefab(
                    ProceduralMeshFactory.CreateTree(treeKinds[i], mats.treeTrunk, leafMat),
                    $"Scenery/Tree_{treeKinds[i]}");
            }

            // Houses
            string[] houseKinds = { "flat", "brick", "hut", "apartment" };
            p.houses = new GameObject[houseKinds.Length];
            for (int i = 0; i < houseKinds.Length; i++)
            {
                var wallMat = houseKinds[i] == "brick" ? mats.houseBrick : mats.houseWall;
                p.houses[i] = SavePrefab(
                    ProceduralMeshFactory.CreateHouse(houseKinds[i], wallMat, mats.houseRoof),
                    $"Scenery/House_{houseKinds[i]}");
            }

            // Props
            p.electricPole = SavePrefab(ProceduralMeshFactory.CreateElectricPole(mats.propMetal),
                "Scenery/ElectricPole");
            p.mobileTower = SavePrefab(ProceduralMeshFactory.CreateMobileTower(mats.propMetal),
                "Scenery/MobileTower");
            p.haystack = SavePrefab(ProceduralMeshFactory.CreateHaystack(mats.haystack),
                "Scenery/Haystack");
            p.boundaryWall = SavePrefab(ProceduralMeshFactory.CreateBoundaryWall(mats.propConcrete),
                "Scenery/BoundaryWall");
            p.waterTower = SavePrefab(ProceduralMeshFactory.CreateWaterTower(mats.propMetal),
                "Scenery/WaterTower");
            p.shrine = SavePrefab(ProceduralMeshFactory.CreateShrine(mats.propConcrete),
                "Scenery/Shrine");

            // Vegetation
            p.bush = SavePrefab(ProceduralMeshFactory.CreateBush(mats.bush), "Scenery/Bush");
            p.grassPatch = SavePrefab(ProceduralMeshFactory.CreateGrassPatch(mats.grass),
                "Scenery/GrassPatch");

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            Debug.Log($"[ProjectSetup] Created prefabs in {PrefabPath}");
            return p;
        }

        // ── Scenes ──

        private static void CreateBootScene(PrefabSet prefabs, MaterialSet mats)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            scene.name = "Boot";

            // Camera
            var cam = GameObject.FindFirstObjectByType<Camera>();
            if (cam != null)
            {
                cam.backgroundColor = new Color(0.05f, 0.05f, 0.1f);
                cam.clearFlags = CameraClearFlags.SolidColor;
            }

            // GameManager
            var gmGo = new GameObject("GameManager");
            gmGo.AddComponent<GameManager>();

            // BootScene controller
            var bootGo = new GameObject("BootController");
            var boot = bootGo.AddComponent<BootScene>();
            boot.networkData = AssetDatabase.LoadAssetAtPath<TextAsset>("Assets/_Game/Data/Network/india-network.json");
            boot.gameConfig = AssetDatabase.LoadAssetAtPath<TextAsset>("Assets/_Game/Data/Config/game-config.json");

            // Directional light
            var lightGo = new GameObject("Sun");
            var light = lightGo.AddComponent<Light>();
            light.type = LightType.Directional;
            light.intensity = 1f;
            lightGo.transform.rotation = Quaternion.Euler(50f, -30f, 0f);

            EditorSceneManager.SaveScene(scene, $"{ScenePath}/Boot.unity");
            Debug.Log("[ProjectSetup] Boot scene created");
        }

        private static void CreateDrivingScene(PrefabSet prefabs, MaterialSet mats)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            scene.name = "Driving";

            // ── Camera ──
            var camGo = new GameObject("MainCamera");
            var cam = camGo.AddComponent<Camera>();
            cam.tag = "MainCamera";
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.5f, 0.7f, 0.9f);
            cam.farClipPlane = 2500f;
            cam.nearClipPlane = 0.3f;
            camGo.AddComponent<AudioListener>();

            // Camera rig
            var cameraRig = camGo.AddComponent<CameraRig>();
            cameraRig.cameraTransform = camGo.transform;
            cameraRig.mainCamera = cam;

            // ── Directional light (sun) ──
            var sunGo = new GameObject("Sun");
            var sun = sunGo.AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.intensity = 1f;
            sun.shadows = LightShadows.Soft;
            sunGo.transform.rotation = Quaternion.Euler(50f, -30f, 0f);

            // ── World builders ──
            var worldGo = new GameObject("World");

            // Terrain
            var terrainGo = new GameObject("Terrain");
            terrainGo.transform.SetParent(worldGo.transform);
            var terrainGen = terrainGo.AddComponent<TerrainGenerator>();
            terrainGen.terrainMaterial = mats.terrain;

            // Track
            var trackGo = new GameObject("Track");
            trackGo.transform.SetParent(worldGo.transform);
            var trackBuilder = trackGo.AddComponent<TrackBuilder>();
            trackBuilder.sleeperMesh = prefabs.sleeperMesh;
            trackBuilder.railMesh = prefabs.railMesh;
            trackBuilder.oheMastMesh = prefabs.oheMastMesh;
            trackBuilder.sleeperMaterial = mats.sleeper;
            trackBuilder.railMaterial = mats.rail;
            trackBuilder.ballastMaterial = mats.ballast;
            trackBuilder.oheMaterial = mats.ohe;

            // Stations
            var stationsGo = new GameObject("Stations");
            stationsGo.transform.SetParent(worldGo.transform);
            var stationBuilder = stationsGo.AddComponent<StationBuilder>();
            stationBuilder.platformMaterial = mats.platform;
            stationBuilder.edgeMaterial = mats.platformEdge;
            stationBuilder.roofMaterial = mats.stationRoof;
            stationBuilder.nameBoardPrefab = prefabs.nameBoard;
            stationBuilder.shelterPrefab = prefabs.shelter;
            stationBuilder.buildingPrefab = prefabs.stationBuilding;

            // Signals
            var signalsGo = new GameObject("Signals");
            signalsGo.transform.SetParent(worldGo.transform);
            var signalRenderer = signalsGo.AddComponent<SignalRenderer>();
            signalRenderer.signalPostPrefab = prefabs.signalPost;
            signalRenderer.lampRed = mats.lampRed;
            signalRenderer.lampYellow = mats.lampYellow;
            signalRenderer.lampGreen = mats.lampGreen;
            signalRenderer.lampOff = mats.lampOff;

            // Scenery
            var sceneryGo = new GameObject("Scenery");
            sceneryGo.transform.SetParent(worldGo.transform);
            var sceneryBuilder = sceneryGo.AddComponent<SceneryBuilder>();
            if (sceneryBuilder.prefabs == null)
                sceneryBuilder.prefabs = new SceneryPrefabSet();
            sceneryBuilder.prefabs.peepalTree = prefabs.trees[0];
            sceneryBuilder.prefabs.mangoTree = prefabs.trees[1];
            sceneryBuilder.prefabs.neemTree = prefabs.trees[2];
            sceneryBuilder.prefabs.banyanTree = prefabs.trees[3];
            sceneryBuilder.prefabs.palmTree = prefabs.trees[4];
            sceneryBuilder.prefabs.bambooClump = prefabs.trees[5];
            sceneryBuilder.prefabs.flatHouse = prefabs.houses[0];
            sceneryBuilder.prefabs.brickHouse = prefabs.houses[1];
            sceneryBuilder.prefabs.hutHouse = prefabs.houses[2];
            sceneryBuilder.prefabs.apartment = prefabs.houses[3];
            sceneryBuilder.prefabs.electricPole = prefabs.electricPole;
            sceneryBuilder.prefabs.mobileTower = prefabs.mobileTower;
            sceneryBuilder.prefabs.haystack = prefabs.haystack;
            sceneryBuilder.prefabs.boundaryWall = prefabs.boundaryWall;
            sceneryBuilder.prefabs.waterTower = prefabs.waterTower;
            sceneryBuilder.prefabs.shrine = prefabs.shrine;
            sceneryBuilder.prefabs.bush = prefabs.bush;
            sceneryBuilder.prefabs.grassPatch = prefabs.grassPatch;

            // ── Train ──
            var trainGo = new GameObject("PlayerTrain");
            var trainCtrl = trainGo.AddComponent<TrainController>();
            trainCtrl.locoPrefab = prefabs.loco;
            trainCtrl.coachPrefab = prefabs.coach;
            trainCtrl.brakeVanPrefab = prefabs.brakeVan;

            // ── Simulation ──
            var simGo = new GameObject("SimulationDriver");
            var simDriver = simGo.AddComponent<SimulationDriver>();

            // ── Audio ──
            var audioGo = new GameObject("AudioEngine");
            var audioEngine = audioGo.AddComponent<AudioEngine>();

            // ── Touch Input ──
            var touchGo = new GameObject("TouchInput");
            var touchInput = touchGo.AddComponent<TouchInput>();

            // ── FPS Counter ──
            var fpsGo = new GameObject("FPSCounter");
            fpsGo.AddComponent<BharatRailSim.Diagnostics.FPSCounter>();
            var testHud = fpsGo.AddComponent<BharatRailSim.Diagnostics.TestDriveHud>();
            testHud.cameraRig = cameraRig;

            // ── DrivingScene controller ──
            var drivingGo = new GameObject("DrivingScene");
            var drivingScene = drivingGo.AddComponent<DrivingScene>();
            drivingScene.simDriver = simDriver;
            drivingScene.trainController = trainCtrl;
            drivingScene.cameraRig = cameraRig;
            drivingScene.terrain = terrainGen;
            drivingScene.track = trackBuilder;
            drivingScene.stations = stationBuilder;
            drivingScene.signals = signalRenderer;
            drivingScene.scenery = sceneryBuilder;
            drivingScene.touchInput = touchInput;
            drivingScene.sunLight = sun;

            // ── UI (placeholder — UXML documents attached in Editor) ──
            var uiGo = new GameObject("UI");
            // DrivingHUD, PauseMenu etc. need UIDocument which requires UXML in Editor

            EditorSceneManager.SaveScene(scene, $"{ScenePath}/Driving.unity");
            Debug.Log("[ProjectSetup] Driving scene created with all references wired");
        }

        // ── Build Settings ──

        private static void SetBuildSettings()
        {
            var scenes = new EditorBuildSettingsScene[]
            {
                new($"{ScenePath}/Boot.unity", true),
                new($"{ScenePath}/Driving.unity", true),
            };
            EditorBuildSettings.scenes = scenes;

            // Player settings
            PlayerSettings.companyName = "BharatRailSim";
            PlayerSettings.productName = "Bharat Rail Simulator";
            PlayerSettings.bundleVersion = "0.1.0";

#if UNITY_ANDROID
            PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel28;
            PlayerSettings.Android.targetSdkVersion = AndroidSdkVersions.AndroidApiLevelAuto;
            PlayerSettings.SetScriptingBackend(BuildTargetGroup.Android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            // API compatibility: Unity 6 default (.NET Standard), nothing to set

            // Bundle identifier
            PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.Android, "com.bharatrailsim.game");
#endif

#if UNITY_IOS
            PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.iOS, "com.bharatrailsim.game");
            PlayerSettings.iOS.targetDevice = iOSTargetDevice.iPhoneAndiPad;
#endif

            Debug.Log("[ProjectSetup] Build settings configured");
        }

        // ── Helpers ──

        private static void EnsureFolder(string path)
        {
            if (!AssetDatabase.IsValidFolder(path))
            {
                var parts = path.Split('/');
                var current = parts[0];
                for (int i = 1; i < parts.Length; i++)
                {
                    var next = current + "/" + parts[i];
                    if (!AssetDatabase.IsValidFolder(next))
                        AssetDatabase.CreateFolder(current, parts[i]);
                    current = next;
                }
            }
        }

        private static Mesh SaveMesh(Mesh mesh, string name)
        {
            EnsureFolder(MeshPath);
            AssetDatabase.CreateAsset(mesh, $"{MeshPath}/{name}.asset");
            return mesh;
        }

        private static GameObject SavePrefab(GameObject go, string relativeName)
        {
            var path = $"{PrefabPath}/{relativeName}.prefab";
            // Ensure parent folder exists
            var dir = System.IO.Path.GetDirectoryName(path);
            EnsureFolder(dir);

            // Procedural meshes live only in memory: save each one as an asset first, or the
            // prefab keeps an empty mesh reference and the object is invisible in the game.
            EnsureFolder(MeshPath);
            string baseName = relativeName.Replace('/', '_');
            int n = 0;
            foreach (var mf in go.GetComponentsInChildren<MeshFilter>(true))
            {
                var mesh = mf.sharedMesh;
                if (mesh == null || AssetDatabase.Contains(mesh)) continue;
                string meshPath = $"{MeshPath}/{baseName}_{mf.gameObject.name}_{n++}.asset";
                AssetDatabase.DeleteAsset(meshPath);
                AssetDatabase.CreateAsset(mesh, meshPath);
            }

            var prefab = PrefabUtility.SaveAsPrefabAssetAndConnect(go, path,
                InteractionMode.AutomatedAction);
            Object.DestroyImmediate(go);
            return prefab;
        }
    }
}
#endif
