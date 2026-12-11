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
        // Added at runtime when not assigned in the scene (P3 world parts).
        public StructuresBuilder structures;
        public TrackBoards boards;
        public Landmarks landmarks;
        public Atmosphere atmosphere;
        public WeatherEffects weatherFx;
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
        private float lastLampLevel = -1f;

        private T Part<T>(T existing) where T : Component
            => existing != null ? existing : (GetComponent<T>() ?? gameObject.AddComponent<T>());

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
        /// the whole run comes from RunSetup.Create (signalling, incidents, run limits, Kavach, VCD, the train at
        /// journey.startDistance, AI trains); this method builds the world around it.
        /// </summary>
        private void BuildFromRoute(RouteJson r)
        {
            RouteData = r;
            route = RouteLoader.BuildRoute(r);
            string biome = string.IsNullOrEmpty(r.scenery?.biome) ? "plains" : r.scenery.biome;

            // Set up the route sampler for cameras
            CameraRig.SetRouteSampler(s => ToRouteSample(route.Sample(s)));
            cameraRig.train = trainController;

            // The run, as the web resetJourney makes it: formation, journey with the difficulty's stop zone,
            // signalling and incidents from two fresh random seeds (web: Math.random), run limits, Kavach, VCD,
            // the train at journey.startDistance, AI trains (Simulation/RunLoop.cs RunSetup).
            int signalSeed = UnityEngine.Random.Range(0, 1000000000);
            int incidentSeed = UnityEngine.Random.Range(0, 1000000000);
            var run = RunSetup.Create(ConfigLoader.RunInputFor(r, gm.State.settings, signalSeed, incidentSeed));
            gm.State.AttachRun(run);
            Debug.Log($"[DrivingScene] Run: {gm.State.settings.locomotive} + {gm.State.settings.coachLivery} " +
                      $"({run.formationLength:0.0} m, {run.train.mass.staticT:0} t), difficulty {run.difficulty.id}, " +
                      $"Kavach {(run.kavachActive ? "on" : "off")}, VCD {(run.difficulty.vcd ? "on" : "off")}, " +
                      $"incidents {gm.State.settings.incidents}, {run.signalling.up.Count} signals, " +
                      $"{run.aiTrains.Count} AI trains, seeds {signalSeed}/{incidentSeed}");

            // Build the world (P3: each part is a port of the web builder, golden-tested in EditMode)
            terrain.Generate(route, r);
            CameraRig.SetGroundSampler((s, lat) => terrain.GroundHeight(s, lat));
            var field = terrain.Field;
            System.Func<float, float, float> groundY = (s, lat) => (float)field.GroundY(s, lat);
            System.Func<float, float, float> naturalY = (s, lat) => (float)field.NaturalAt(field.Row(s), lat);

            track.Build(route, r, groundY);          // first: sets the shared material template
            signals.Build(route, r);                 // both lines; lamps follow the run's signalling
            playerSignals = run.signalling.up.ToArray();
            structures = Part(structures);
            structures.Build(route, r, groundY, naturalY);
            boards = Part(boards);
            boards.Build(route, r);
            boards.SetIncidentBoards(run.incidents?.boards);

            stations.classicStations = gm.State.settings.scenery == "classic";
            stations.Build(route, r);
            landmarks = Part(landmarks);
            landmarks.Build(route, r, groundY);

            if (scenery != null)
                scenery.Build(r.id, -1f, gm.State.settings.scenery != "classic");   // web richScenery / classic, tier density

            // Sky, sun, fog, weather (web Atmosphere/Weather): replaces the old fixed time-of-day presets.
            string timeKey = gm.TripManager != null && gm.TripManager.currentLeg != null
                ? gm.TripManager.timeOfDay : gm.State.settings.timeOfDay;
            var cam = cameraRig.mainCamera != null ? cameraRig.mainCamera : Camera.main;
            float far = Atmosphere.FogFarFor(QualityTier.Current);
            atmosphere = Part(atmosphere);
            atmosphere.terrain = terrain;
            atmosphere.simDriver = simDriver;
            atmosphere.Begin(timeKey, gm.State.settings.weather, r.id, biome,
                UnityEngine.Random.Range(0, 1000000000), sunLight, cam, far);
            terrain.SetViewDistance(far);
            weatherFx = Part(weatherFx);
            weatherFx.Begin(atmosphere, cam, WeatherEffects.DropCountFor(QualityTier.Current));
            atmosphere.WeatherNews += msg => gm.State.ShowToast(msg);
            if (scenery != null) atmosphere.Changed += scenery.OnEnvironment;   // night windows / shop boards

            // Build train
            trainController.BuildConsist();

            // AI trains run in the simulation (they occupy blocks and set the opposite line's signals, as on the
            // web); nothing draws them yet.

            // Wire SimulationDriver
            simDriver.state = gm.State;
            simDriver.route = route;
            simDriver.enabled = true;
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

            // A bare run on the straight: no stations, signals, limits or traffic; the stop marker near the end.
            var journey = new JourneyConfig
            {
                startDistance = 300f, stopMarker = 9800f, stopZoneHalfLength = 30f, approachDistance = 3000f,
                stopHoldSeconds = 3f, destinationId = "end",
                stops = new[] { new JourneyStop { stationId = "end", name = "End of the test track", marker = 9800f, halfLength = 30f, dwell = 0f, final = true } }
            };
            var run = RunSetup.Create(new RunSetupInput
            {
                segmentLength = new[] { 10000.0 }, segmentCurvature = new[] { 0.0 },
                profileS = new[] { 0.0, 10000.0 }, profileZ = new[] { 0.0, 0.0 },
                journey = journey, bufferStop = route.length - 40f,
                trainCfg = ConfigLoader.TrainConfigExactFor("wap7", "red"),
                coachCount = ConfigLoader.CoachCountFor("red"),
                formationLength = ConfigLoader.FormationLength("wap7", "red"),
                difficulty = ConfigLoader.DifficultyFor(gm.State.settings.difficulty),
                kavach = gm.State.settings.kavach,
                signalSeed = UnityEngine.Random.Range(0, 1000000000),
                incidentSeed = UnityEngine.Random.Range(0, 1000000000),
            });
            gm.State.AttachRun(run);

            terrain.Generate(route, "north-plains");
            track.Build(route);
            ApplyTimeOfDay(gm.State.settings.timeOfDay);

            trainController.BuildConsist();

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
            // Cull around where the CAMERA is along the line (last-coach, trackside, chase and drone views can be
            // hundreds of metres from the loco), not around the loco.
            float cameraS = CameraRouteS(routeDistance);

            // Update train visuals
            trainController.UpdatePositions(routeDistance,
                s => ToRouteSample(route.Sample(s)),
                cameraRig.cameraTransform.position);

            // Cull world chunks
            terrain.CullChunks(cameraS);
            track.CullChunks(cameraS);
            if (scenery != null)
            {
                if (RouteData != null) scenery.Cull(cameraRig.cameraTransform.position);
                else scenery.CullCells(cameraS);
            }
            if (structures != null) structures.Cull(cameraS);
            if (signals != null)
            {
                if (RouteData != null)
                {
                    signals.Cull(cameraS);
                    if (gm.State.signalling != null) signals.UpdateLamps(gm.State.signalling);
                }
                else
                {
                    signals.CullByDistance(cameraS, 800f);
                    if (gm.State.signalling != null && playerSignals != null) signals.UpdateLamps(playerSignals);
                }
            }
            if (atmosphere != null)
            {
                atmosphere.playing = gm.State.screen == GameScreen.Driving;
                var mode = cameraRig.mode;
                bool onTrain = mode == CameraMode.Cab || mode == CameraMode.Coach || mode == CameraMode.Door
                               || mode == CameraMode.LastCoach;
                atmosphere.tunnelDark = onTrain && RouteData != null && TrackLayout.TunnelAt(RouteData, cameraS) ? 1f : 0f;
                if (weatherFx != null) weatherFx.insideVehicle = mode == CameraMode.Cab || mode == CameraMode.Coach;
                float lamps = (float)atmosphere.Env.lamps;
                if (Mathf.Abs(lamps - lastLampLevel) > 0.01f)
                {
                    lastLampLevel = lamps;
                    if (signals != null) signals.SetLampLevel(lamps, (float)atmosphere.Env.halo);
                    stations.SetLampLevel(lamps);
                }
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

        private float camS = float.NaN;

        /// <summary>Route distance nearest the camera: a coarse search around the last estimate, then refined.</summary>
        private float CameraRouteS(float trainS)
        {
            var cam = cameraRig.cameraTransform;
            if (cam == null) return trainS;
            Vector3 p = cam.position;
            float centre = float.IsNaN(camS) ? trainS : camS;
            float best = centre, bestD = float.MaxValue;
            for (int pass = 0; pass < 2; pass++)
            {
                float span = pass == 0 ? 400f : 12f, step = pass == 0 ? 10f : 1f;
                float from = Mathf.Max(0f, (pass == 0 ? centre : best) - span);
                float to = Mathf.Min(route.length, (pass == 0 ? centre : best) + span);
                for (float s = from; s <= to; s += step)
                {
                    var q = RouteSpace.Position(route.Sample(s));
                    float dx = q.x - p.x, dz = q.z - p.z, d = dx * dx + dz * dz;
                    if (d < bestD) { bestD = d; best = s; }
                }
            }
            camS = best;
            return best;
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
