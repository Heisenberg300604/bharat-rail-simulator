// DrivingScene — the MonoBehaviour that owns the driving scene.
// Loads route data, builds terrain/track/stations, spawns train, wires camera.
// Lives on a root GameObject in the Driving scene.

using UnityEngine;
using BharatRailSim.Cameras;
using BharatRailSim.Network;
using BharatRailSim.Simulation;
using BharatRailSim.Train;
using BharatRailSim.World;

namespace BharatRailSim.Core
{
    public class DrivingScene : MonoBehaviour
    {
        [Header("Scene References")]
        public SimulationDriver simDriver;
        public TrainController trainController;
        public CameraRig cameraRig;
        public TerrainGenerator terrain;
        public TrackBuilder track;
        public StationBuilder stations;
        public SignalRenderer signals;
        public SceneryBuilder scenery;
        public TouchInput touchInput;

        [Header("Lighting")]
        public Light sunLight;
        public Material skyboxMaterial;

        // Runtime
        private GameManager gm;
        private Route route;
        private GeneratedLeg generatedLeg;
        private Signal[] playerSignals; // the player's line (signalling "up" list), same objects every frame

        private void Start()
        {
            gm = GameManager.Instance;
            if (gm == null)
            {
                Debug.LogError("DrivingScene: GameManager not found. Was Boot scene loaded first?");
                return;
            }

            // Load network data
            // Loaded once at boot (BootScene); Resources is only a fallback.
            if (!IndiaNetwork.IsLoaded)
            {
                var networkJson = Resources.Load<TextAsset>("Data/Network/india-network");
                if (networkJson != null)
                    IndiaNetwork.Load(networkJson.text);
            }

            // Build the leg
            string corridorId = gm.State.tripId ?? "NDLS-AGC";
            int seed = gm.State.currentLeg > 0 ? gm.State.currentLeg : 1;

            var corridor = IndiaNetwork.GetCorridor(corridorId);
            if (corridor != null)
            {
                generatedLeg = LegGenerator.Generate(corridor, seed);
                var sw = System.Diagnostics.Stopwatch.StartNew();
                BuildFromGeneratedLeg();
                Debug.Log($"[DrivingScene] Built {corridorId} ({route.length:0} m) in {sw.ElapsedMilliseconds} ms");
            }
            else
            {
                Debug.LogWarning($"DrivingScene: corridor '{corridorId}' not found, using default");
                BuildDefaultTestTrack();
            }
        }

        private void BuildFromGeneratedLeg()
        {
            // Build route from generated segments
            var start = new RouteStart { x = 0f, z = 0f, heading = 0f };
            route = new Route(generatedLeg.segments, start, generatedLeg.profile);

            // Set up the route sampler for cameras
            CameraRig.SetRouteSampler(s => ToRouteSample(route.Sample(s)));
            cameraRig.train = trainController;
            string groundBiome = generatedLeg.biome ?? "north-plains";
            CameraRig.SetGroundSampler((s, lat) => terrain.GroundHeight(s, lat, route.Sample(s).y, groundBiome));

            // Load train config
            string locoId = gm.State.settings.locomotive;
            string consistId = gm.State.settings.coachLivery;
            int coachCount = ConfigLoader.CoachCountFor(consistId);
            var trainCfg = ConfigLoader.TrainConfigFor(locoId, consistId);
            gm.State.trainCfg = trainCfg;

            // Build the world
            string biome = generatedLeg.biome ?? "north-plains";
            terrain.Generate(route, biome);
            track.Build(route);

            // Convert generated stations to StationConfig for the builder
            if (generatedLeg.stations != null)
            {
                var stationCfgs = new StationConfig[generatedLeg.stations.Length];
                for (int i = 0; i < stationCfgs.Length; i++)
                {
                    var gs = generatedLeg.stations[i];
                    stationCfgs[i] = new StationConfig
                    {
                        name = gs.name,
                        s = (gs.platformStart + gs.platformEnd) * 0.5f,
                        platformLength = gs.platformEnd - gs.platformStart,
                        style = gs.style ?? "standard"
                    };
                }
                stations.Build(route, stationCfgs);

                // Build scenery with station data for yard avoidance
                if (scenery != null)
                    scenery.Build(route, biome, stationCfgs);
            }
            else
            {
                // No stations — build scenery without yard data
                if (scenery != null)
                    scenery.Build(route, biome);
            }
            if (generatedLeg.signals != null && generatedLeg.journey != null)
            {
                // Build station defs for signalling
                var stationDefs = new StationDef[generatedLeg.stations?.Length ?? 0];
                for (int i = 0; i < stationDefs.Length; i++)
                {
                    var gs = generatedLeg.stations[i];
                    stationDefs[i] = new StationDef
                    {
                        id = gs.id,
                        code = gs.code,
                        platformStart = gs.platformStart,
                        platformEnd = gs.platformEnd
                    };
                }

                string destId = generatedLeg.journey.stops.Length > 0
                    ? generatedLeg.journey.stops[^1].stationId : "";

                var sigs = Signalling.Create(
                    generatedLeg.signals, stationDefs,
                    generatedLeg.journey.stops, destId,
                    generatedLeg.doubleLine, false, generatedLeg.seed);
                gm.State.signalling = sigs;
                playerSignals = sigs.up.ToArray();
                signals.Build(route, playerSignals);
            }

            // Build train
            trainController.BuildConsist();

            // Initialize simulation state
            float startS = generatedLeg.journey.startDistance;
            gm.State.train = TrainSimulation.CreateState(
                startS, 0f, route.length, coachCount, trainCfg);

            // Initialize journey
            gm.State.journeyCfg = generatedLeg.journey;
            gm.State.journey = new Journey();

            // Initialize protection systems
            gm.State.kavach = Kavach.Create();
            gm.State.vcd = Vcd.Create();
            gm.State.hornReader = new HornReader();
            gm.State.runStats = RunStats.Create();

            // Speed limits
            gm.State.runLimits = generatedLeg.speedLimits;

            // Wire SimulationDriver
            simDriver.state = gm.State;
            simDriver.route = route;
            simDriver.enabled = true;

            // Apply time of day
            ApplyTimeOfDay(gm.TripManager?.timeOfDay ?? "morning");
        }

        private void BuildDefaultTestTrack()
        {
            // Fallback: a simple straight 10km test track
            var segs = new SegmentDef[]
            {
                new() { type = SegmentDef.SegType.Straight, length = 10000f }
            };
            var start = new RouteStart { x = 0f, z = 0f, heading = 0f };
            var profile = new ProfilePoint[]
            {
                new() { s = 0f, z = 0f },
                new() { s = 10000f, z = 0f }
            };

            route = new Route(segs, start, profile);
            CameraRig.SetRouteSampler(s => ToRouteSample(route.Sample(s)));
            cameraRig.train = trainController;
            CameraRig.SetGroundSampler((s, lat) => terrain.GroundHeight(s, lat, route.Sample(s).y, "north-plains"));

            var trainCfg = ConfigLoader.TrainConfigFor("wap7", "red");
            gm.State.trainCfg = trainCfg;

            terrain.Generate(route, "north-plains");
            track.Build(route);

            trainController.BuildConsist();
            gm.State.train = TrainSimulation.CreateState(200f, 0f, route.length, 8, trainCfg);

            simDriver.state = gm.State;
            simDriver.route = route;
            simDriver.enabled = true;
        }

        private void Update()
        {
            if (route == null || gm == null) return;

            var train = gm.State.train;
            if (train == null) return;

            float routeDistance = train.routeDistance;
            float cameraS = routeDistance; // TODO: use actual camera s for drone

            // Update train visuals
            trainController.UpdatePositions(routeDistance,
                s => ToRouteSample(route.Sample(s)),
                cameraRig.cameraTransform.position);

            // Cull world chunks
            terrain.CullChunks(cameraS);
            track.CullChunks(cameraS);
            if (scenery != null)
                scenery.CullCells(cameraS);
            if (signals != null)
            {
                signals.CullByDistance(cameraS, 800f);
                if (gm.State.signalling != null)
                    signals.UpdateLamps(playerSignals);
            }

            // Update camera
            var headSample = ToRouteSample(route.Sample(routeDistance));
            var rearSample = ToRouteSample(route.Sample(routeDistance - trainController.TotalLength));
            cameraRig.UpdateCamera(Time.deltaTime, headSample, rearSample,
                train.speedMps, routeDistance, route.length,
                trainController.locoLength, trainController.TotalLength);

            // Feed touch input to game state
            if (touchInput != null && touchInput.isActiveAndEnabled)
            {
                var input = touchInput.ToGameInput();
                gm.State.input.leverUp = input.leverUp;
                gm.State.input.leverDown = input.leverDown;
                gm.State.input.brakeApply = input.brakeApply;
                gm.State.input.brakeRelease = input.brakeRelease;
                gm.State.input.horn = input.horn;
                gm.State.input.vcdAck = input.vcdAck;
                gm.State.input.emergency = input.emergency;
                gm.State.input.teLeverValue = input.teLeverValue;
                gm.State.input.brakeLeverValue = input.brakeLeverValue;
            }

            // Handle camera swipe
            if (touchInput != null && touchInput.cameraSwipe != 0)
                cameraRig.CycleMode(touchInput.cameraSwipe);
        }

        private void ApplyTimeOfDay(string tod)
        {
            if (sunLight == null) return;

            float sunAngle;
            float intensity;
            Color sunColor;

            switch (tod)
            {
                case "dawn":
                    sunAngle = 10f; intensity = 0.6f;
                    sunColor = new Color(1f, 0.7f, 0.4f);
                    break;
                case "morning":
                    sunAngle = 35f; intensity = 0.9f;
                    sunColor = new Color(1f, 0.95f, 0.85f);
                    break;
                case "noon":
                    sunAngle = 70f; intensity = 1.1f;
                    sunColor = Color.white;
                    break;
                case "afternoon":
                    sunAngle = 50f; intensity = 0.95f;
                    sunColor = new Color(1f, 0.95f, 0.9f);
                    break;
                case "evening":
                    sunAngle = 20f; intensity = 0.7f;
                    sunColor = new Color(1f, 0.65f, 0.3f);
                    break;
                case "dusk":
                    sunAngle = 5f; intensity = 0.4f;
                    sunColor = new Color(1f, 0.4f, 0.2f);
                    break;
                default: // night
                    sunAngle = -15f; intensity = 0.1f;
                    sunColor = new Color(0.3f, 0.3f, 0.5f);
                    break;
            }

            sunLight.transform.rotation = Quaternion.Euler(sunAngle, -30f, 0f);
            sunLight.intensity = intensity;
            sunLight.color = sunColor;
        }

        private static RouteSample ToRouteSample(SampleResult s)
        {
            return new RouteSample
            {
                position = RouteSpace.Position(s),
                rotation = RouteSpace.Rotation(s),
                heading = s.heading,
                y = s.y
            };
        }
    }
}
