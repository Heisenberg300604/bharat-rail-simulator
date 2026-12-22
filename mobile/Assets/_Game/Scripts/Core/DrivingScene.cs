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
        private LinesideBoards linesideBoards;
        private TrackMachines machines;
        private CrowdRenderer crowd;
        private BoardingView boarding;
        public Landmarks landmarks;
        public Atmosphere atmosphere;
        public WeatherEffects weatherFx;
        public OtherTrains otherTrains;          // parked + AI trains (P4)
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
        private CoachInterior saloon, doorway;
        private bool vbSaloon;
        private CabInterior cab;                 // web CabInterior + cabDisplays: the player's loco, cab view only   // web classic coach interior: coach view (vehicle 1), door view (vehicle 2)

        private T Part<T>(T existing) where T : Component
            => existing != null ? existing : (GetComponent<T>() ?? gameObject.AddComponent<T>());

        /// <summary>Route driven when GameState.routeId is empty or names no exported route.</summary>
        public const string DefaultRouteId = "net-ndls-agc";

        /// <summary>World build progress 0…1 while Start builds the scene over several frames (loading card).</summary>
        public static float BuildProgress { get; private set; }
        /// <summary>True once the whole world, the train and the run are built and the simulation is wired.</summary>
        public static bool WorldReady { get; private set; }
        private bool worldReady;

        private System.Collections.IEnumerator Start()
        {
            BuildProgress = 0f;
            WorldReady = false;
            // The touch driving HUD (UI Toolkit) and the camera gestures on the 3D view around it.
            var hud = FindFirstObjectByType<BharatRailSim.UI.DrivingHUD>();
            if (hud == null) hud = gameObject.AddComponent<BharatRailSim.UI.DrivingHUD>();
            hud.cameraRig = cameraRig;
            TouchInput.BlockedAt = hud.IsOverControl;
            if (touchInput == null) touchInput = gameObject.AddComponent<TouchInput>();
            touchInput.cameraRig = cameraRig;

            gm = GameManager.Instance;
            if (gm == null)
            {
                Debug.LogError("DrivingScene: GameManager not found. Was Boot scene loaded first?");
                yield break;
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
                yield return BuildFromRoute(data);
                Debug.Log($"[DrivingScene] Built {routeId} ({route.length:0} m) in {sw.ElapsedMilliseconds} ms");
            }
            else
            {
                Debug.LogWarning($"DrivingScene: route '{routeId}' not found, using default");
                BuildDefaultTestTrack();
            }
            BuildProgress = 1f;
            worldReady = true;
            WorldReady = true;
        }

        /// <summary>Hand the next frame to the loading card (it animates while the world builds in steps).</summary>
        private static object Step(float progress)
        {
            BuildProgress = progress;
            return null;
        }

        /// <summary>
        /// Build the scene and set up the run from a web route, as the web gameStore.resetJourney does:
        /// the whole run comes from RunSetup.Create (signalling, incidents, run limits, Kavach, VCD, the train at
        /// journey.startDistance, AI trains); this method builds the world around it.
        /// </summary>
        private System.Collections.IEnumerator BuildFromRoute(RouteJson r)
        {
            RouteData = r;
            var args = System.Environment.GetCommandLineArgs();
            int at = System.Array.IndexOf(args, "-startat"); // self-test: start further along the line
            if (at >= 0 && at + 1 < args.Length && r.journey != null && float.TryParse(args[at + 1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float startAt))
                r.journey.startDistance = startAt;
            // self-test: begin standing at stop n (0 = the first halt), its dwell just started (doors, boarding)
            int haltAt = System.Array.IndexOf(args, "-halt"), halt = -1;
            if (haltAt >= 0 && haltAt + 1 < args.Length && int.TryParse(args[haltAt + 1], out halt) && r.journey?.stops != null && halt < r.journey.stops.Length)
                r.journey.startDistance = r.journey.stops[halt].marker;
            else halt = -1;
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
            // web richWorldOn(): extra running lines, their trains, crossovers and loop reception
            bool rich = gm.State.settings.scenery != "classic";
            var input = ConfigLoader.RunInputFor(r, gm.State.settings, signalSeed, incidentSeed, null, rich, () => UnityEngine.Random.value);
            if (input.reception != null && System.Array.IndexOf(args, "-reception") >= 0)
                input.reception.chance = 2; // self-test: always received on the loop when the station has one free
            var run = RunSetup.Create(input);
            if (halt >= 0)
            {
                run.journey.stopIndex = halt;
                run.journey.state = JourneyState.Dwell;
                run.journey.dwellTimer = Mathf.Max(20f, r.journey.stops[halt].dwell);
            }
            gm.State.AttachRun(run);
            playerLine = TrackLayout.PlayerLine(route, run.PlayerOffsetAt);
            if (run.reception != null)
                Debug.Log($"[DrivingScene] Reception: {run.reception.lineId} PF {run.reception.platform}, points {run.reception.xFrom:0}-{run.reception.xTo:0}, lat {run.reception.lat:0.0}");
            Debug.Log($"[DrivingScene] Run: {gm.State.settings.locomotive} + {gm.State.settings.coachLivery} " +
                      $"({run.formationLength:0.0} m, {run.train.mass.staticT:0} t), difficulty {run.difficulty.id}, " +
                      $"Kavach {(run.kavachActive ? "on" : "off")}, VCD {(run.difficulty.vcd ? "on" : "off")}, " +
                      $"incidents {gm.State.settings.incidents}, {run.signalling.up.Count} signals, " +
                      $"{run.aiTrains.Count} + {run.extraAi.Count} AI trains, seeds {signalSeed}/{incidentSeed}");

            yield return Step(0.1f);

            // Build the world (P3: each part is a port of the web builder, golden-tested in EditMode), one part
            // per frame so the loading card keeps moving (nothing per-frame runs until worldReady).
            terrain.Generate(route, r);
            yield return Step(0.25f);
            CameraRig.SetGroundSampler((s, lat) => terrain.GroundHeight(s, lat));
            var field = terrain.Field;
            System.Func<float, float, float> groundY = (s, lat) => (float)field.GroundY(s, lat);
            System.Func<float, float, float> naturalY = (s, lat) => (float)field.NaturalAt(field.Row(s), lat);

            track.Build(route, r, groundY, rich);          // first: sets the shared material template
            CameraRig.SetSideLineClear(track.ExtraLines.Count > 0 ? ClearOfExtraLines : null);
            signals.Build(route, r, rich);                 // both lines; lamps follow the run's signalling
            playerSignals = run.signalling.up.ToArray();
            yield return Step(0.4f);
            structures = Part(structures);
            structures.Build(route, r, groundY, naturalY);
            boards = Part(boards);
            boards.Build(route, r);
            boards.SetIncidentBoards(run.incidents?.boards);
            machines = Part(machines);
            machines.Build(r, track.Lines, rich);
            linesideBoards = Part(linesideBoards);
            if (rich) linesideBoards.Build(route, run.geometry, r, (System.Collections.Generic.List<TrackLine>)track.Lines, track.ExtraLines);
            yield return Step(0.5f);

            stations.classicStations = gm.State.settings.scenery == "classic";
            stations.Build(route, r);
            landmarks = Part(landmarks);
            landmarks.Build(route, r, groundY);
            yield return Step(0.6f);

            if (scenery != null)
                scenery.Build(r.id, -1f, gm.State.settings.scenery != "classic");   // web richScenery / classic, tier density
            crowd = Part(crowd);
            crowd.Build(route, stations.Models, r.@double, scenery);
            var audioEngine = FindFirstObjectByType<AudioEngine>();
            if (audioEngine != null) { audioEngine.kidSpots.Clear(); audioEngine.kidSpots.AddRange(crowd.kidSpots); }
            yield return Step(0.75f);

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
            yield return Step(0.8f);

            // The player's train (web Train.jsx buildVehicleList + updateAll), then the parked and AI trains.
            CoachBodies.SetRoute(r);                 // destination boards on the coach sides (web routeBoards)
            BuildPlayerTrain(gm.State.settings.locomotive, gm.State.settings.coachLivery);
            boarding = new BoardingView(trainController, r, r.stations.Length > 0 ? r.stations[0].regionalScript : null);
            yield return Step(0.9f);
            otherTrains = Part(otherTrains);
            ApplyModelLods();
            otherTrains.Build(r, track.Lines, gm.State.settings.coachLivery, track.ExtraLines);
            viewDistance = QualityTier.ViewDistance;   // kept for this leg (fog is built with it), whatever AdaptiveQuality does
            otherTrains.BuildNear(cam.transform.position, viewDistance, run);
            QualityTier.Changed += OnQualityChanged;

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

            BuildPlayerTrain("wap7", "red");

            simDriver.state = gm.State;
            simDriver.route = route;
            simDriver.enabled = true;
        }

        private void Update()
        {
            if (!worldReady || route == null || gm == null) return;

            var train = gm.State.train;
            if (train == null) return;

            // Drawn position: interpolated between the last two physics steps (web SimulationDriver), so the
            // train, its camera and the culling all use the same distance.
            bool stepping = gm.State.screen == GameScreen.Driving;
            double drawD = TrainController.RenderDistance(train, stepping);
            float routeDistance = (float)drawD;
            // Cull around where the CAMERA is along the line (last-coach, trackside, chase and drone views can be
            // hundreds of metres from the loco), not around the loco.
            float cameraS = CameraRouteS(routeDistance);

            // Update train visuals
            Vector3 camPos = cameraRig.cameraTransform.position;
            float night = atmosphere != null ? (float)atmosphere.Env.lamps : 0f;
            var camMode = cameraRig.mode;
            // web: the saloon's own shell (the Vande Bharat keeps its model: it has its own interior)
            trainController.forceProceduralIndex = camMode == CameraMode.Coach && !vbSaloon ? trainController.ViewCoach : -1;
            // web BIRD_LOD_FACTOR 3.5: the whole train detailed from above; High only on phones
            trainController.coachLodScale = camMode == CameraMode.Bird && QualityTier.Current == Tier.High ? 3.5f : 1f;
            trainController.Tick(drawD, camPos, night);
            if (otherTrains != null && RouteData != null)
                otherTrains.Tick(gm.State.run, camPos, night, viewDistance);
            if (cab != null)
            {
                cab.SetActive(camMode == CameraMode.Cab);
                cab.Tick(gm.State, night, atmosphere != null ? atmosphere.Rain : 0f, Time.deltaTime);
            }
            if (saloon != null) saloon.SetActive(camMode == CameraMode.Coach);
            if (doorway != null) doorway.SetActive(camMode == CameraMode.Door);

            // Cull world chunks
            terrain.CullChunks(cameraS);
            track.CullChunks(cameraS);
            if (scenery != null)
            {
                if (RouteData != null) scenery.Cull(cameraRig.cameraTransform.position);
                else scenery.CullCells(cameraS);
            }
            if (structures != null) structures.Cull(cameraS);
            if (machines != null) machines.Cull(cameraS, viewDistance);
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
                    CoachBodies.SetLampLevel(lamps);     // coach windows glow at dusk
                    VehicleModels.SetLampLevel(lamps);
                    float nightLevel = (float)atmosphere.Env.night;
                    if (saloon != null) saloon.SetLampLevel(lamps, nightLevel);
                    if (doorway != null) doorway.SetLampLevel(lamps, nightLevel);
                }
            }

            // Update camera
            var headSample = ToRouteSample(route.Sample(routeDistance));
            var rearSample = ToRouteSample(route.Sample(routeDistance - trainController.TotalLength));
            cameraRig.UpdateCamera(Time.deltaTime, headSample, rearSample,
                train.speedMps, routeDistance, route.length,
                trainController.locoLength, trainController.TotalLength);

            // People and the open doors: after the camera moved, still inside Update (see CrowdRenderer.Draw)
            if (crowd != null)
            {
                var view = cameraRig.mainCamera != null ? cameraRig.mainCamera : Camera.main;
                float t = Time.time;
                crowd.Pick(view, t);
                if (boarding != null) boarding.Tick(gm.State.run.boarding, stepping, camMode == CameraMode.Cab, drawD, Time.deltaTime, crowd);
                var env = atmosphere != null ? atmosphere.Env : null;
                crowd.Draw(t, trainController.VehicleTransform(0) != null ? trainController.VehicleTransform(0).position : Vector3.zero,
                    train.speedMps > 2f, env != null ? (float)env.night : 0f, night);
            }

            // Camera gestures on the 3D view (drag / pinch / wheel) are read by TouchInput itself;
            // the driving controls write GameState.input from the HUD (UI/DrivingHUD).
            if (touchInput != null && touchInput.cameraRig == null) touchInput.cameraRig = cameraRig;
        }

        private TrackLine playerLine; // web playerLine: the main line, or the crossover + loop on a reception

        /// <summary>The trackside camera stands beyond an extra running line on its side, not on it.</summary>
        private float ClearOfExtraLines(float s, float lat)
        {
            foreach (var l in track.ExtraLines)
                if (s > l.from && s < l.to)
                {
                    float o = l.OffsetAt(s);
                    if (Mathf.Abs(lat - o) < 5f) lat = o + (lat < 0f ? -5f : 5f);
                }
            return lat;
        }

        /// <summary>The player's rake (TrainController.Build) and the classic coach interiors on it.</summary>
        private void BuildPlayerTrain(string locoId, string consistId)
        {
            trainController.Build(route, locoId, consistId, RouteData != null ? ConfigLoader.RakeCount(consistId, gm.State.settings) : 0, playerLine);
            saloon = doorway = null;
            vbSaloon = false;
            cab = trainController.VehicleCount > 0
                ? CabInterior.Create(trainController.VehicleTransform(0), locoId, trainController.locoLength) : null;
            int view = trainController.ViewCoach, door = trainController.DoorCoach;
            if (trainController.VehicleCount > view)
            {
                var c = trainController.Vehicle(view);
                vbSaloon = c.spec.type == "vb";
                saloon = CoachInterior.Create(trainController.VehicleTransform(view), c.spec.type, c.spec.livery, c.spec.length);
            }
            if (trainController.VehicleCount > door && !vbSaloon)
            {
                var c = trainController.Vehicle(door);
                doorway = CoachInterior.CreateDoorway(trainController.VehicleTransform(door), c.spec.type, c.spec.livery, c.spec.length);
            }
        }

        /// <summary>Web quality switches coachModelLod / wagonModelLod / locoModelLod (-1 = web default), per tier
        /// (mobile CLAUDE.md §8.1). Per-tier detail (mobile CLAUDE.md §8.1). Low = the web's ultraLow preset (gameConfig.js
        /// QUALITY_PRESETS.ultraLow, "phones"): other trains' coaches, wagons AND locos always procedural
        /// (locoModelLod 0: a GLB loco is 130-150k triangles, half the Low budget), sleepers only within
        /// detailDistance 280 m; the player's own coaches GLB only within 40 m of the camera (mobile choice,
        /// the web ultraLow draws them all procedural). Medium/High unchanged (every GLB at any distance, sleepers 450 m).
        /// The player's loco always keeps its GLB body.</summary>
        /// <summary>The view distance this leg's fog and terrain were built with (QualityTier.ViewDistance at build).</summary>
        private float viewDistance = 1200f;

        /// <summary>AdaptiveQuality (or Settings) changed the tier mid-leg: the model LODs and sleeper distance follow
        /// at once; fog/view distance, scenery density and rain drops stay until the next leg.</summary>
        private void OnQualityChanged()
        {
            if (trainController != null) ApplyModelLods();
        }

        private void OnDestroy() => QualityTier.Changed -= OnQualityChanged;

        private void ApplyModelLods()
        {
            bool low = QualityTier.Current == Tier.Low;
            // the player's coaches: the GLB body only within 40 m of the camera on Low (the coach beside it), else lodM
            trainController.coachModelLod = low ? 40f : -1f;
            trainController.wagonModelLod = -1f;
            if (track != null) track.sleeperDrawDistance = low ? 280f : 450f;
            if (otherTrains == null) return;
            otherTrains.coachModelLod = low ? 0f : -1f;
            otherTrains.wagonModelLod = low ? 0f : -1f;
            otherTrains.locoModelLod = low ? 0f : -1f;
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
