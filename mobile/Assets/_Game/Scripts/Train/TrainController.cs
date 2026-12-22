// TrainController — the player's train: locomotive + coaches (+ the goods brake van) on the main line.
// The list of vehicles is Train/RakeLayout.cs (web Train.jsx buildVehicleList part 1); each vehicle is a
// VehicleVisual from VehicleModels.Create; every frame each one is placed as web Train.jsx updateAll does
// (RakePlacer in Train/OtherTrains.cs): the body chorded between its two bogie points (it leans into curves),
// pitched with the gradient, lifted to the rail top; bogies turned to the track at their own point; wheels
// rolled by distance / wheel radius; head lamp, markers and the flashing tail lamp; GLB/procedural LOD.
//
// Use (from Core/DrivingScene):
//   train.Build(route, settings.locomotive, settings.coachLivery);          // once per run
//   double d = TrainController.RenderDistance(run.train, stepping);         // web game.renderDistance
//   train.Tick(d, cameraPos, night);                                        // every frame (Update)
// The legacy BuildConsist() / UpdatePositions(...) still work (they call the same code).
//
// Cameras (Cameras/CameraRig.cs) read VehicleCount / VehicleTransform / VehicleLength / VehicleFrontOffset /
// VehicleRearOffset / VehicleIsLoco / TotalLength / locoLength. Index 0 = loco, VehicleCount - 1 = last vehicle.

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Cameras;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.Train
{
    public class TrainController : MonoBehaviour
    {
        [Header("The train (web settings.locomotive / settings.coachLivery)")]
        public string locoId = "wap7";
        public string consistId = "red";

        /// <summary>Length of the player's locomotive, metres (web locoLength(playerLoco)). Set by Build.</summary>
        public float locoLength = 20.56f;

        [Header("Lamps")]
        [Tooltip("web game.headlight (default on): head lamp and marker lamps of our loco")]
        public bool headlight = true;

        [Header("Web quality preset switches (gameConfig.js QUALITY); -1 = not set (web: undefined)")]
        [Tooltip("coachModelLod: 0 = always the procedural coach body; -1 = COACH_MODELS lodM / COACH_MODEL_LOD_M")]
        public float coachModelLod = -1f;
        [Tooltip("wagonModelLod (m): GLB wagons and the brake van only this close; -1 = at any distance")]
        public float wagonModelLod = -1f;

        /// <summary>Detailed coach bodies this many times farther than usual (web BIRD_LOD_FACTOR in the bird's-eye view).</summary>
        [HideInInspector] public float coachLodScale = 1f;

        /// <summary>Index of a coach that must keep its procedural body whatever the distance, or -1. The web does
        /// this for coach 1 while the camera is in its classic saloon interior (Train.jsx `saloon`).</summary>
        [HideInInspector] public int forceProceduralIndex = -1;

        // Unused since P4 (vehicles come from VehicleModels.Create); kept because Editor/ProjectSetup.cs assigns them.
        [HideInInspector] public GameObject locoPrefab;
        [HideInInspector] public GameObject coachPrefab;
        [HideInInspector] public GameObject brakeVanPrefab;

        private readonly List<PlacedVehicle> vehicles = new();
        private Route route;
        private float totalLength;
        private float drawnLength;

        /// <summary>Web formation.totalLength (what the simulation and the cameras use): loco + coaches with the
        /// coupling gap (+ brake van). The drawn rear is VehicleRearOffset(VehicleCount - 1): a few cm shorter
        /// where the first coach is drawn closer to the loco (web firstCoachGap).</summary>
        public float TotalLength => totalLength;

        /// <summary>Loco front to the drawn rear of the last vehicle, metres.</summary>
        public float DrawnLength => drawnLength;

        public int VehicleCount => vehicles.Count;

        /// <summary>The coaches of the Coach and Door cameras: the first and second PASSENGER coach (nobody rides in the end vans).</summary>
        public int ViewCoach { get; private set; } = 1;
        public int DoorCoach => ViewCoach + 1;

        private bool ValidIndex(int i) => i >= 0 && i < vehicles.Count;

        /// <summary>Vehicle transform (origin = body centre at the rail top, +Z forward), or null.</summary>
        public Transform VehicleTransform(int i) => ValidIndex(i) ? vehicles[i].tr : null;

        /// <summary>The drawn vehicle (bogies, lamps, SetBodyVisible ...), or null. For the cab / coach-interior wiring.</summary>
        public VehicleVisual Visual(int i) => ValidIndex(i) ? vehicles[i].visual : null;

        /// <summary>The web list entry of vehicle i (spec, offset behind the loco front, variant key).</summary>
        public RakeVehicle Vehicle(int i) => vehicles[i].def;

        /// <summary>Body length in metres (front to rear).</summary>
        public float VehicleLength(int i) => ValidIndex(i) ? vehicles[i].def.spec.length : 0f;

        /// <summary>Distance from the loco front to this vehicle's front, metres.</summary>
        public float VehicleFrontOffset(int i) => ValidIndex(i) ? (float)(vehicles[i].def.offset - vehicles[i].def.spec.length * 0.5) : 0f;

        /// <summary>Distance from the loco front to this vehicle's rear, metres.</summary>
        public float VehicleRearOffset(int i) => ValidIndex(i) ? (float)(vehicles[i].def.offset + vehicles[i].def.spec.length * 0.5) : 0f;

        /// <summary>Distance from the loco front to this vehicle's body centre, metres (web `offset`).</summary>
        public float VehicleCentreOffset(int i) => ValidIndex(i) ? (float)vehicles[i].def.offset : 0f;

        public bool VehicleIsLoco(int i) => ValidIndex(i) && vehicles[i].def.spec.kind == VehicleKind.Locomotive;

        /// <summary>
        /// Build the player's train for this run (web buildVehicleList part 1): loco `loco`, consist `consist`
        /// (unknown ids fall back as on the web), running on `r`. Destroys the previous train. Needs
        /// ConfigLoader to be loaded. All vehicles are built now (the camera starts on them).
        /// </summary>
        /// count &lt;= 0 = the consist's own length. playerLine (TrackLayout.PlayerLine) = the player's own track (main line,
        /// or a crossover and loop on a reception); null = the route itself.
        public void Build(Route r, string loco, string consist, int count = 0, World.TrackLine playerLine = null)
        {
            route = r;
            locoId = string.IsNullOrEmpty(loco) ? "wap7" : loco;
            consistId = consist;
            for (int i = 0; i < vehicles.Count; i++)
                if (vehicles[i].go != null) Destroy(vehicles[i].go);
            vehicles.Clear();

            var list = new List<RakeVehicle>();
            RakeLayout.AddPlayer(list, consistId, locoId, count);
            for (int i = 0; i < list.Count; i++)
            {
                var v = new PlacedVehicle { def = list[i], line = playerLine };
                RakePlacer.Create(v, transform);
                vehicles.Add(v);
            }
            locoLength = (float)RakeLayout.LocoLength(locoId);
            totalLength = (float)ConfigLoader.FormationLength(locoId, consistId, count);
            drawnLength = VehicleRearOffset(vehicles.Count - 1);
            forceProceduralIndex = -1;
            var c = ConfigLoader.ConsistFor(consistId);
            ViewCoach = RakeLayout.ViewCoachIndex(c.type, c.livery, count > 0 ? count : c.count);
        }

        /// <summary>
        /// Web game.renderDistance (SimulationDriver.jsx): the drawn position between the last two physics steps,
        /// so motion is smooth when the display rate is not the 60 Hz step rate. stepping = the simulation is
        /// running (screen Driving, run not completed); otherwise the train's own distance, as on the web.
        /// Unity: alpha = time since the last FixedUpdate / fixed step. Use the result for the cameras too.
        /// </summary>
        public static double RenderDistance(TrainState train, bool stepping)
        {
            if (train == null) return 0;
            if (!stepping) return train.routeDistanceD;
            float alpha = Mathf.Clamp01((Time.time - Time.fixedTime) / Time.fixedDeltaTime);
            return train.previousRouteDistanceD + (train.routeDistanceD - train.previousRouteDistanceD) * alpha;
        }

        /// <summary>
        /// Place the train with the loco front at route distance `renderDistance` (web updateAll for the player's
        /// vehicles + the lamp part of useFrame). night = Atmosphere Env.lamps (0 day .. 1 night).
        /// </summary>
        public void Tick(double renderDistance, Vector3 cameraPos, float night)
        {
            if (route == null) return;
            // Indian Railways tail lamp: 75 flashes a minute (web: sin(t * 7.85) > 0.15)
            bool flash = Mathf.Sin(Time.time * 7.85f) > 0.15f;
            for (int i = 0; i < vehicles.Count; i++)
            {
                var v = vehicles[i];
                RakePlacer.Pose(v, route, renderDistance - v.def.offset, renderDistance); // web: centerS = d - offset, dist = d
                RakePlacer.Apply(v);
                RakePlacer.Detail(v, Vector3.Distance(cameraPos, v.pos), coachModelLod, -1f, wagonModelLod, i == forceProceduralIndex, coachLodScale);
                bool loco = i == 0;
                bool last = v.def.spec.lastVehicle;
                if (v.def.rearCab)
                {
                    // web addLocoGlows for isRearCab: red marker lamps after dark, nothing by day
                    RakePlacer.Lamps(v, false, night > 0.02f, true, false, false, night);
                    continue;
                }
                if (loco || last)
                    RakePlacer.Lamps(v, loco && headlight, loco && headlight, false, last, last && flash, night);
            }
        }

        // ── Legacy entry points (Core/DrivingScene before P4) ──

        /// <summary>Build with the locoId / consistId fields. The route comes with the first UpdatePositions call
        /// unless Build(route, ...) is used instead.</summary>
        public void BuildConsist() => Build(route, locoId, consistId);

        /// <summary>Old per-frame call: same placement as Tick when Build got a Route; otherwise a plain chord
        /// between the two bogie points of `sample` (no gradient pitch from the web formula, no bogie turn).</summary>
        public void UpdatePositions(float routeDistance, System.Func<float, RouteSample> sample, Vector3 cameraPos)
        {
            if (route != null)
            {
                Tick(routeDistance, cameraPos, 0f);
                return;
            }
            for (int i = 0; i < vehicles.Count; i++)
            {
                var v = vehicles[i];
                if (v.tr == null) continue;
                float centreS = routeDistance - (float)v.def.offset;
                float half = v.def.spec.bogieSpacing * 0.5f;
                Vector3 front = sample(centreS + half).position;
                Vector3 rear = sample(centreS - half).position;
                Vector3 mid = (front + rear) * 0.5f;
                mid.y += World.TrackBuilder.RailTop;
                Vector3 dir = front - rear;
                if (dir.sqrMagnitude > 0.001f) v.tr.SetPositionAndRotation(mid, Quaternion.LookRotation(dir.normalized, Vector3.up));
                else v.tr.position = mid;
                v.pos = mid;
                RakePlacer.Detail(v, Vector3.Distance(cameraPos, mid), coachModelLod, -1f, wagonModelLod, i == forceProceduralIndex);
            }
        }

        public RouteSample GetHeadSample(float routeDistance, System.Func<float, RouteSample> sample) => sample(routeDistance);

        public RouteSample GetRearSample(float routeDistance, System.Func<float, RouteSample> sample) => sample(routeDistance - totalLength);
    }
}
