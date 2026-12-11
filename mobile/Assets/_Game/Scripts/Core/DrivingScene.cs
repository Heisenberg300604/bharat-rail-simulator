// DrivingScene — the MonoBehaviour that owns the driving scene.
// Loads the web route (Resources/Routes/<GameState.routeId>.json), builds terrain/track/stations,
// spawns train, wires camera.
// Lives on a root GameObject in the Driving scene.

using UnityEngine;
using BharatRailSim.Cameras;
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
        /// <summary>The web route (Resources/Routes/net-*.json) this scene was built from; null on the test track.</summary>
        public RouteJson RouteData { get; private set; }
        private Signal[] playerSignals; // the player's line (signalling "up" list), same objects every frame

        /// <summary>Route driven when GameState.routeId is empty or names no exported route.</summary>
        public const string DefaultRouteId = "net-ndls-agc";

        private void Start()
        {
            gm = GameManager.Instance;
            if (gm == null)
            {
                Debug.LogError("DrivingScene: GameManager not found. Was Boot scene loaded first?");
                return;
            }

            // The web game's exported route (web buildRoute output, see RouteLoader)
            var sw = System.Diagnostics.Stopwatch.StartNew();
            string routeId = gm.State.routeId;
            var data = RouteLoader.LoadById(routeId);
            if (data == null)
            {
                if (!string.IsNullOrEmpty(routeId))
                    Debug.LogWarning($"DrivingScene: route '{routeId}' not found in Resources/Routes, using {DefaultRouteId}");
                routeId = DefaultRouteId;
                data = RouteLoader.LoadById(routeId);
            }

            if (data != null && data.segments != null && data.segments.Length > 0)
            {
                BuildFromRoute(data);
                Debug.Log($"[DrivingScene] Built {routeId} ({route.length:0} m) in {sw.ElapsedMilliseconds} ms");
            }
            else
            {
                Debug.LogWarning($"DrivingScene: route '{routeId}' not found, using default");
                BuildDefaultTestTrack();
            }
        }

        /// <summary>
        /// Build the scene and set up the run from a web route, as the web gameStore.resetJourney does:
        /// signalling from the route's signals/stations/stops, run limits = the route's speed limits (no
        /// incidents yet), train placed at journey.startDistance, fresh journey/Kavach/VCD/stats.
        /// </summary>
        private void BuildFromRoute(RouteJson r)
        {
            RouteData = r;
            route = RouteLoader.BuildRoute(r);
            string biome = string.IsNullOrEmpty(r.scenery?.biome) ? "plains" : r.scenery.biome;

            // Set up the route sampler for cameras
            CameraRig.SetRouteSampler(s => ToRouteSample(route.Sample(s)));
            cameraRig.train = trainController;
            CameraRig.SetGroundSampler((s, lat) => terrain.GroundHeight(s, lat, route.Sample(s).y, biome));

            // Load train config
            string locoId = gm.State.settings.locomotive;
            string consistId = gm.State.settings.coachLivery;
            int coachCount = ConfigLoader.CoachCountFor(consistId);
            var trainCfg = ConfigLoader.TrainConfigFor(locoId, consistId);
            gm.State.trainCfg = trainCfg;

            // Build the world
            terrain.Generate(route, biome);
            track.Build(route);

            var stationCfgs = ToStationConfigs(r);
            stations.Build(route, stationCfgs);
            if (scenery != null)
                scenery.Build(route, biome, stationCfgs);   // station data for yard avoidance

            // Journey (web route.journey) and signalling (web createSignalling(route, { seed, holdChance: 0.35 }))
            var journeyCfg = RouteLoader.ToJourneyConfig(r);
            if (journeyCfg != null)
            {
                var sigs = Signalling.Create(
                    RouteLoader.ToSignalDefs(r), RouteLoader.ToStationDefs(r),
                    journeyCfg.stops, r.journey.destinationId,
                    r.@double, r.journey.bufferStop > 0f,
                    UnityEngine.Random.Range(0, 1000000000), 0.35f);   // web: a fresh random seed per run
                gm.State.signalling = sigs;
                playerSignals = sigs.up.ToArray();
                signals.Build(route, playerSignals);
            }

            // Build train
            trainController.BuildConsist();

            // Initialize simulation state (web newTrain: start at journey.startDistance, the rear may not
            // pass the route start, the front stops at the buffer stop)
            float startS = journeyCfg != null ? journeyCfg.startDistance : 200f;
            float maxS = r.journey != null && r.journey.bufferStop > 0f ? r.journey.bufferStop : route.length;
            float minS = Mathf.Min(trainController.TotalLength + 5f, startS);
            gm.State.train = TrainSimulation.CreateState(startS, minS, maxS, coachCount, trainCfg);

            // Initialize journey
            gm.State.journeyCfg = journeyCfg;
            gm.State.journey = new Journey();

            // Initialize protection systems
            gm.State.kavach = Kavach.Create();
            gm.State.vcd = Vcd.Create();
            gm.State.hornReader = new HornReader();
            gm.State.runStats = RunStats.Create();

            // Speed limits (web runSpeedLimits(SPEED_LIMITS, incidents); no incidents yet, so the route's own)
            gm.State.runLimits = RouteLoader.ToSpeedLimits(r);

            // AI trains (r.aiTrains) are parsed but not run yet: nothing draws them, and invisible trains would
            // still occupy blocks through the signalling aiSpans.
            gm.State.aiTrains = null;

            // Wire SimulationDriver
            simDriver.state = gm.State;
            simDriver.route = route;
            simDriver.enabled = true;

            // Apply time of day
            ApplyTimeOfDay(gm.TripManager?.timeOfDay ?? "morning");
        }

        /// <summary>Web stations -> StationBuilder configs (platform 1 of the web layout, in web lat numbers).</summary>
        private static StationConfig[] ToStationConfigs(RouteJson r)
        {
            var src = r.stations ?? System.Array.Empty<StationJson>();
            var cfgs = new StationConfig[src.Length];
            for (int i = 0; i < src.Length; i++)
            {
                var st = src[i];
                var cfg = new StationConfig
                {
                    name = st.name,
                    code = st.code,
                    s = (st.platformStart + st.platformEnd) * 0.5f,   // web centerS
                    platformLength = st.platformEnd - st.platformStart,
                    platformSide = st.side < 0 ? -1 : 1,
                    style = st.size == "major" ? "terminus" : "halt",
                    canopyLength = st.layout != null ? st.layout.canopy : 0f,
                };
                var pf = st.layout?.platforms;
                if (pf != null && pf.Length > 0 && pf[0].lat != null && pf[0].lat.Length >= 2)
                {
                    cfg.platformInnerLat = pf[0].lat[0];
                    cfg.platformOuterLat = pf[0].lat[1];
                    cfg.platformSide = pf[0].lat[0] < 0f ? -1 : 1;
                }
                cfgs[i] = cfg;
            }
            return cfgs;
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

        /// <summary>Lighting for a web time-of-day preset: morning / noon / evening / night
        /// (NetworkTripManager.timeOfDay); dawn / afternoon / dusk are kept as extra presets.</summary>
        private void ApplyTimeOfDay(string tod)
        {
            if (string.IsNullOrEmpty(tod)) tod = "morning";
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
                case "night":
                default: // night (and any unknown preset)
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
