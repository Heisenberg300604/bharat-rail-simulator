// CameraRig — C# port of web/src/game/components/Cameras/CameraRig.jsx (placement, aim, FOV, smoothing).
// One camera, moved by whichever view is active:
//   Cab        – driver's seat (LP on the LEFT), 1.3 m behind the nose          (web 'cab')
//   Coach      – window seat in the first coach                                  (web 'interior')
//   Door       – leaning out of the front-left doorway of the second coach      (web 'door')
//   LastCoach  – just behind the last vehicle, looking back down the track      (web 'rear')
//   Orbit      – circle the train; pivot slides from the loco to mid-train as you zoom out
//   Trackside  – waits beside the line ahead; the train passes it
//   Chase      – smooth elevated follow behind the loco
//   Bird       – bird's eye, high above and behind the loco (web 'bird'): drag to circle / tilt, pinch 40-220 m
//   Drone      – web drone.js (Cameras/Drone.cs): Fly (touch stick + up/down, or W A S D Q Z Shift on the Mac),
//                Hover (holds still, drifts a little), Follow (keeps its offset to the train); look Free (drag) or Train
//   Photo      – GameScreen.Photo (web screen 'photo'): the run is frozen, a free camera orbits a pivot (drag orbit,
//                pinch zoom, stick / W A S D move the pivot, up/down or Q / E), FOV = the lens slider (baseFov)
//
// Frames. Web loco/coach frame: +X forward, +Y up, +Z right (y = 0 at RAIL TOP).
// Unity vehicle frame (TrainController): +Z forward, +X right, +Y up, origin = body centre at the
// route centre-line height (RouteSpace.Position = route y, no rail-top added). So a web local point
// [fwd, up, z] becomes Unity local (x = z, y = up + railTop, z = fwd).
// Web yaw/pitch look vector (cos y cos p, sin p, -sin y cos p) → Unity (-sin y cos p, sin p, cos y cos p):
// positive yaw turns LEFT, as in the web.

using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using BharatRailSim.Train;

namespace BharatRailSim.Cameras
{
    public enum CameraMode
    {
        Cab,            // Inside the cab, driver's eye
        Coach,          // Inside a coach, passenger view
        Door,           // Standing at the coach door, looking out
        LastCoach,      // Rear of the last coach, looking back
        Orbit,          // Third person orbit around the train
        Trackside,      // Fixed beside the track, train passes by
        Chase,          // Behind the train, following
        Drone,          // Drone: Fly / Hover / Follow (Drone.cs)
        Bird            // Bird's eye: high above and behind, turns with the track (web 'bird')
    }

    public class CameraRig : MonoBehaviour
    {
        [Header("References")]
        public Transform cameraTransform;
        public Camera mainCamera;
        [Tooltip("Rendered train; the camera rides with its vehicle transforms. Found automatically if empty.")]
        public TrainController train;

        [Header("Settings")]
        public CameraMode mode = CameraMode.Cab;
        [Tooltip("Web settings.fov default (vertical FOV at 16:9).")]
        public float baseFov = 65f;
        [Tooltip("Web GameCanvas near plane.")]
        public float nearClip = 0.25f;
        [Tooltip("Web TRACK.railTop = sleeperTop 0.5 + railHeight 0.16. Web vehicle-local heights are above rail top.")]
        public float railTop = 0f; // 0: TrainController already lifts vehicles to the rail top (TrackBuilder.RailTop)

        // ── Web numbers (CameraRig.jsx, CabInterior.jsx, CoachInterior.jsx, drone.js) ──
        // Cab: CAB_EYE = [HL - 1.3, 3.12, -0.6], CAB_LOOK_PITCH_DEG = -3
        private const float CabEyeBehindNose = 1.3f, CabEyeUp = 3.12f, CabEyeX = -0.6f, CabLookPitch = -3f;
        // Coach (LHB): coachEye('lhb') = [0.36, 1.28 + 1.2, -1.0], yaw 38°, COACH_LOOK_PITCH_DEG = -3
        private static readonly Vector3 CoachEye = new(-1.0f, 2.48f, 0.36f);
        private const float CoachDefaultYaw = 38f, CoachLookPitch = -3f;
        // Door (LHB): doorEye('lhb') = [HL - (1.75 + 0.85)/2, 1.28 + 1.62, -1.78], yaw 12°, pitch -4°
        private const float DoorFromFront = 1.3f, DoorEyeUp = 2.9f, DoorEyeX = -1.78f, DoorDefaultYaw = 12f, DoorDefaultPitch = -4f;
        // Rear: eye [-3.8, 3.05, 0] from the rear end of the last vehicle, looking back, pitch -7°
        private const float RearBehind = 3.8f, RearEyeUp = 3.05f, RearDefaultPitch = -7f;
        // Chase: web eye [-32, 8.5, 1.5], look [40, 3, 0] in the loco frame, damp(5). Mobile moves the eye 12 m nearer
        // (-20): at -32 the camera hangs over the MIDDLE of the first coach (a WAP-7 is 20.6 m long, the coach starts at
        // about -11.5) and that coach's roof fills the bottom third of a phone screen (the web has the same framing; on a
        // big monitor it matters less). At -20 the camera is just behind the coach's front end: the roof is a strip at
        // the bottom, the loco is bigger, and the eye stays 8.5 m up (clear of platform canopies, as the web wants).
        private static readonly Vector3 ChaseEye = new(1.5f, 8.5f, -20f);
        private static readonly Vector3 ChaseLook = new(0f, 3f, 40f);
        // Orbit: yaw -140°, pitch 18°, dist 45 (8..300), pivot [-pivotBack, 2.4, 0], damp(10)
        // Trackside: 70 m + 6 s of travel ahead, 9 m to alternating sides, eye 2.2 m above ground, look [0, 2.5, 0]
        // Drone: start [-38, 16, 22] in the loco frame, watch [-6, 2.6, 0]; limits in Drone.cs (web drone.js)
        // Photo: yaw -140°, pitch 12° (-20..89), dist 40 (1.5..900), pivot [0, 2.4, 0] of the loco; 15 m/s (60 fast) × dist/40

        [Header("Orbit (web st.orbit)")]
        [SerializeField] private float orbitYawDeg = -140f;
        [SerializeField] private float orbitPitchDeg = 18f;
        [SerializeField] private float orbitDist = 45f;

        // Bird's eye (web BIRD_START): yaw 0 = straight behind, tilted so buildings and trees still read
        private float birdYawDeg, birdPitchDeg = 35f, birdDist = 110f;

        [Header("Trackside")]
        [SerializeField] private float tracksideLat = 9f;

        // Optional: (s, lat [web: + = left]) → ground world Y. Without it the ground beside the line is
        // taken as route y - 1 (the web clamps to that on embankments and bridges).
        private static System.Func<float, float, float> _groundSampler;
        public static void SetGroundSampler(System.Func<float, float, float> groundY) => _groundSampler = groundY;
        // (s, lat) → a lateral place clear of the extra running lines; null = none on this leg
        private static System.Func<float, float, float> _sideLine;
        public static void SetSideLineClear(System.Func<float, float, float> clear) => _sideLine = clear;

        // Look-around state per interior view (degrees), as web st.cab / st.interior / st.door / st.rear
        private class LookState
        {
            public float yaw, pitch, zoom = 1f;
            public readonly float defYaw, defPitch, minYaw, maxYaw, minPitch, maxPitch, minZoom;
            public LookState(float defYaw, float defPitch, float minYaw, float maxYaw, float minPitch, float maxPitch, float minZoom)
            {
                this.defYaw = defYaw; this.defPitch = defPitch;
                this.minYaw = minYaw; this.maxYaw = maxYaw; this.minPitch = minPitch; this.maxPitch = maxPitch;
                this.minZoom = minZoom;
                Reset();
            }
            public void Reset() { yaw = defYaw; pitch = defPitch; zoom = 1f; }
        }

        private readonly LookState cabLook = new(0f, 0f, -115f, 115f, -40f, 35f, 0.45f);
        private readonly LookState coachLook = new(CoachDefaultYaw, 0f, -150f, 150f, -35f, 32f, 0.5f);
        private readonly LookState doorLook = new(DoorDefaultYaw, DoorDefaultPitch, -20f, 200f, -45f, 35f, 0.45f);
        private readonly LookState rearLook = new(0f, RearDefaultPitch, -185f, 185f, -50f, 30f, 0.4f);

        // Internal
        private string coachYawFor;
        private bool initialised;
        private CameraMode lastMode;
        private bool forceSnap;
        private float clock;
        private Vector3 smoothLook;
        private bool tsPlaced;
        private float tsS;
        private float tsSide = 1f;
        private bool lastPhoto;
        // the drone (web game.drone): its state lives on, so switching away and back finds it where it was
        public DroneState Drone { get; } = new DroneState();
        private DroneRuntimeWorld droneWorld;
        private float droneDrag;
        // gestures buffered for the drone and photo views, used once per frame (web consumePointer)
        private float pendDx, pendDy, pendWheel;
        private bool pendReset;
        // photo mode (web st.photo), in WEB world coordinates
        private double photoYaw = -140 * Deg, photoPitch = 12 * Deg, photoDist = 40, pivX, pivY, pivZ;
        private bool photoReady;
        private const double Deg = System.Math.PI / 180.0;

        /// <summary>True while GameScreen.Photo drives the camera.</summary>
        public bool InPhoto { get; private set; }
        private bool pinned;
        private Vector3 pinPos, pinLook;
        private Transform hiddenVehicle;
        private Renderer[] hiddenRenderers;
        private bool searchedTrain;

        private static readonly CameraMode[] ModeOrder =
        {
            CameraMode.Cab, CameraMode.Coach, CameraMode.Door,
            CameraMode.LastCoach, CameraMode.Orbit, CameraMode.Trackside,
            CameraMode.Bird, CameraMode.Chase, CameraMode.Drone
        };

        /// <summary>Web cameraAvailable: no coach interior or doorway on a goods train, no Door view on a Vande Bharat.</summary>
        public static bool Available(CameraMode m)
        {
            if (m != CameraMode.Coach && m != CameraMode.Door) return true;
            var gm = GameManager.Instance;
            var c = gm != null ? ConfigLoader.ConsistFor(gm.State.settings.coachLivery) : null;
            return c == null || c.passenger && !(m == CameraMode.Door && c.noDoorView);
        }

        public void CycleMode(int direction)
        {
            int idx = System.Array.IndexOf(ModeOrder, mode);
            if (idx < 0) idx = 0;
            for (int n = 0; n < ModeOrder.Length; n++)
            {
                idx = ((idx + direction) % ModeOrder.Length + ModeOrder.Length) % ModeOrder.Length;
                if (Available(ModeOrder[idx])) break;
            }
            SetMode(ModeOrder[idx]);
        }

        public void SetMode(CameraMode newMode)
        {
            if (!Available(newMode)) newMode = newMode == CameraMode.Door && Available(CameraMode.Coach) ? CameraMode.Coach : CameraMode.Cab;
            mode = newMode;
            forceSnap = true;
        }

        /// <summary>Fixed camera override (self-test / screenshots), like the web dev helper window.__BRS__.view.</summary>
        public void PinView(Vector3 pos, Vector3 lookAt)
        {
            pinned = true;
            pinPos = pos;
            pinLook = lookAt;
        }

        public void UnpinView()
        {
            pinned = false;
            forceSnap = true;
        }

        /// <summary>Back to the current view's default angle / zoom (web: double-click).</summary>
        public void ResetView()
        {
            switch (mode)
            {
                case CameraMode.Cab: cabLook.Reset(); break;
                case CameraMode.Coach: coachLook.Reset(); break;
                case CameraMode.Door: doorLook.Reset(); break;
                case CameraMode.LastCoach: rearLook.Reset(); break;
                case CameraMode.Orbit: orbitYawDeg = -140f; orbitPitchDeg = 18f; orbitDist = 45f; break;
                case CameraMode.Bird: birdYawDeg = 0f; birdPitchDeg = 35f; birdDist = 110f; break;
                case CameraMode.Drone: pendReset = true; break;
            }
            if (InPhoto) pendReset = true;
        }

        /// <summary>web cycleDroneMode / the HUD chip: Fly → Hover → Follow. Following starts from where it is now.</summary>
        public void SetDroneMode(DroneMode m, bool announce = true)
        {
            if (Drone.mode == m) return;
            Drone.mode = m;
            Drone.hasFollow = false;
            if (announce)
                Toast(m == DroneMode.Fly ? "Drone: Fly · stick to move, arrows up / down · the levers still drive"
                    : m == DroneMode.Hover ? "Drone: Hover · parked here · drag to look"
                    : "Drone: Follow · travels with the train · pinch: nearer / farther");
        }

        public void CycleDroneMode() => SetDroneMode(BharatRailSim.Cameras.Drone.NextMode(Drone.mode));

        /// <summary>web toggleDroneLook: keep the train in frame, or look freely (drag).</summary>
        public void SetDroneLook(DroneLook look, bool announce = true)
        {
            if (Drone.look == look) return;
            Drone.look = look;
            if (announce) Toast(look == DroneLook.Train ? "Drone: watching the train" : "Drone: free look · drag to look around");
        }

        private static void Toast(string msg) => GameManager.Instance?.State.ShowToast(msg);

        /// <summary>
        /// Called each frame by the driving scene. trainHead/trainRear are kept for the call site;
        /// the camera follows the rendered vehicle transforms from <see cref="train"/>.
        /// </summary>
        public void UpdateCamera(float dt, RouteSample trainHead, RouteSample trainRear,
            float speedMps, float routeDistance, float routeLength,
            float locoLength, float totalLength)
        {
            if (cameraTransform == null) return;
            if (mainCamera == null) mainCamera = cameraTransform.GetComponent<Camera>();
            if (train == null && !searchedTrain)
            {
                train = FindFirstObjectByType<TrainController>();
                searchedTrain = true;
            }
            if (mainCamera != null && !Mathf.Approximately(mainCamera.nearClipPlane, nearClip))
                mainCamera.nearClipPlane = nearClip;

            dt = Mathf.Min(dt, 0.1f);
            clock += dt;

            if (pinned)
            {
                SetHiddenVehicle(null);
                cameraTransform.position = pinPos;
                Vector3 d = pinLook - pinPos;
                if (d.sqrMagnitude > 1e-6f) cameraTransform.rotation = Quaternion.LookRotation(d, Vector3.up);
                forceSnap = true;
                return;
            }

            var gmi = GameManager.Instance;
            bool photo = gmi != null && gmi.State.screen == GameScreen.Photo;
            InPhoto = photo;
            bool snap = !initialised || forceSnap || mode != lastMode || photo != lastPhoto;
            CameraMode prevView = lastMode;
            bool prevPhoto = lastPhoto;
            initialised = true;
            forceSnap = false;
            lastMode = mode;
            lastPhoto = photo;
            if (mode != CameraMode.Drone && !photo) { pendDx = pendDy = pendWheel = 0f; pendReset = false; }

            if (train != null && train.TotalLength > 0f) totalLength = train.TotalLength;
            float sway = Mathf.Min(speedMps / 25f, 1f);
            float t = clock;

            int count = train != null ? train.VehicleCount : 0;
            Pose loco = VehiclePose(0, routeDistance, locoLength * 0.5f, locoLength, out _);

            if (photo)
            {
                SetHiddenVehicle(null);
                UpdatePhoto(dt, snap, prevView, prevPhoto, loco);
                SetFov(baseFov);
                return;
            }

            switch (mode)
            {
                case CameraMode.Cab:
                {
                    var c = cabLook;
                    float len = VehicleLen(0, locoLength);
                    Vector3 eye = new(
                        CabEyeX + Mathf.Sin(t * 1.7f) * 0.012f * sway,
                        railTop + CabEyeUp + Mathf.Sin(t * 9.1f) * 0.006f * sway,
                        len * 0.5f - CabEyeBehindNose);
                    Vector3 dir = LocalDir(c.yaw, CabLookPitch + c.pitch);
                    Pose p = VehiclePose(0, routeDistance, len * 0.5f, len, out Transform tr);
                    SetHiddenVehicle(tr); // web hides the exterior body in cab view
                    PlaceLocal(p, eye, dir);
                    SetFov(baseFov * c.zoom);
                    return;
                }

                case CameraMode.Coach:
                {
                    var c = coachLook;
                    int idx = Mathf.Max(0, Mathf.Min(train != null ? train.ViewCoach : 1, count - 1)); // the first passenger coach
                    float len = VehicleLen(idx, 23.54f);
                    float centreOff = count > 1 ? (train.VehicleFrontOffset(idx) + train.VehicleRearOffset(idx)) * 0.5f
                                                : locoLength + 0.3f + len * 0.5f;
                    Pose p = VehiclePose(idx, routeDistance, centreOff, len, out Transform tr);
                    // Web: the classic saloon (Train/CoachInterior.cs) sits inside the coach's own procedural shell,
                    // which stays drawn (one-sided panels, invisible from inside); the eye is the interior's seat.
                    SetHiddenVehicle(null);
                    Vector3 seat = CoachEye;
                    if (idx > 0 && idx < count)
                    {
                        string type = train.Vehicle(idx).spec.type;
                        seat = BharatRailSim.Train.CoachInterior.CoachEye(type, out float seatYaw);
                        // the chair car's seat is on the right: look that way when first sitting down
                        if (type == "vb" && coachYawFor != type) c.yaw = seatYaw;
                        else if (type != "vb" && coachYawFor == "vb") c.yaw = c.defYaw;
                        coachYawFor = type;
                    }
                    Vector3 eye = seat + new Vector3(Mathf.Sin(t * 1.5f) * 0.015f * sway,
                                                         railTop + Mathf.Sin(t * 8.5f) * 0.008f * sway, 0f);
                    PlaceLocal(p, eye, LocalDir(c.yaw, CoachLookPitch + c.pitch));
                    SetFov(baseFov * c.zoom);
                    return;
                }

                case CameraMode.Door:
                {
                    var c = doorLook;
                    if (snap) { c.yaw = c.defYaw; c.pitch = c.defPitch; } // web: re-seat on entering, keep zoom
                    int idx = Mathf.Max(0, Mathf.Min(train != null ? train.DoorCoach : 2, count - 1));
                    float len = VehicleLen(idx, 23.54f);
                    float centreOff = count > 0 ? (train.VehicleFrontOffset(idx) + train.VehicleRearOffset(idx)) * 0.5f
                                                : locoLength + 0.8f + 23.54f * 1.5f;
                    Pose p = VehiclePose(idx, routeDistance, centreOff, len, out _);
                    SetHiddenVehicle(null);
                    Vector3 door = new(DoorEyeX, DoorEyeUp, len * 0.5f - DoorFromFront);
                    if (idx > 0 && idx < count)  // web doorEye(type): ICF doors are nearer the coach end than LHB
                        door = BharatRailSim.Train.CoachInterior.DoorEye(train.Vehicle(idx).spec.type, len, out _);
                    Vector3 eye = new(
                        door.x + Mathf.Sin(t * 1.3f) * 0.02f * sway,
                        railTop + door.y + Mathf.Sin(t * 7.3f) * 0.01f * sway,
                        door.z);
                    PlaceLocal(p, eye, LocalDir(c.yaw, c.pitch));
                    SetFov(baseFov * c.zoom);
                    return;
                }

                case CameraMode.LastCoach:
                {
                    var c = rearLook;
                    int idx = Mathf.Max(0, count - 1);
                    float len = VehicleLen(idx, 23.54f);
                    float centreOff = count > 0 ? (train.VehicleFrontOffset(idx) + train.VehicleRearOffset(idx)) * 0.5f
                                                : totalLength - len * 0.5f;
                    Pose p = VehiclePose(idx, routeDistance, centreOff, len, out _);
                    SetHiddenVehicle(null);
                    Vector3 eye = new(
                        Mathf.Sin(t * 1.1f) * 0.03f * sway,
                        railTop + RearEyeUp + Mathf.Sin(t * 6.1f) * 0.012f * sway,
                        -len * 0.5f - RearBehind);
                    float turn = 180f;
                    // a trainset's rear driving car is drawn facing back: its own nose is the rear of the train
                    if (idx > 0 && train.Vehicle(idx).reverseHeading) { eye.z = -eye.z; turn = 0f; }
                    // base direction = backwards; yaw turns round towards the coach
                    PlaceLocal(p, eye, LocalDir(c.yaw + turn, c.pitch));
                    SetFov(baseFov * c.zoom);
                    return;
                }

                case CameraMode.Drone:
                    SetHiddenVehicle(null);
                    UpdateDrone(dt, snap, prevView, prevPhoto, loco, routeDistance);
                    SetFov(baseFov);
                    return;

                case CameraMode.Trackside:
                {
                    SetHiddenVehicle(null);
                    float front = routeDistance;
                    float rear = front - totalLength;
                    if (!tsPlaced || snap || rear > tsS + 40f || tsS - front > 900f || front > tsS + 900f)
                    {
                        tsS = Mathf.Min(front + 70f + speedMps * 6f, routeLength - 5f);
                        tsSide = -tsSide;
                        tsPlaced = true;
                        // TODO (web parity): never stand inside a tunnel — wait at the far portal (tunnelAt)
                    }
                    RouteSample ps = SampleRoute(tsS);
                    float lat = tsSide * tracksideLat;
                    // an extra running line lies there on some legs: stand beyond it, not on it (mobile choice)
                    if (_sideLine != null) lat = _sideLine(tsS, lat);
                    Vector3 left = ps.rotation * Vector3.left;
                    float groundY = ps.position.y - 1f;
                    if (_groundSampler != null) groundY = Mathf.Max(_groundSampler(tsS, lat), ps.position.y - 1f);
                    Vector3 eye = ps.position + left * lat;
                    eye.y = groundY + 2.2f;
                    Vector3 look = Local(loco, new Vector3(0f, railTop + 2.5f, 0f));
                    smoothLook = snap ? look : Vector3.Lerp(smoothLook, look, Damp(8f, dt));
                    cameraTransform.position = eye;
                    Aim(eye, smoothLook);
                    SetFov(Mathf.Max(25f, baseFov - 25f));
                    return;
                }
            }

            // Chase / Orbit: smoothed eye + look point in the loco frame
            SetHiddenVehicle(null);
            Vector3 eyeW, lookW;
            float k;
            if (mode == CameraMode.Orbit)
            {
                float pivotBack = Mathf.Clamp01((orbitDist - 30f) / 150f) * totalLength * 0.5f;
                Vector3 lookL = new(0f, railTop + 2.4f, -pivotBack);
                float yaw = orbitYawDeg * Mathf.Deg2Rad, pitch = orbitPitchDeg * Mathf.Deg2Rad;
                Vector3 off = new Vector3(Mathf.Sin(yaw) * Mathf.Cos(pitch), Mathf.Sin(pitch),
                                          Mathf.Cos(yaw) * Mathf.Cos(pitch)) * orbitDist;
                lookW = Local(loco, lookL);
                eyeW = Local(loco, lookL + off);
                // never below the track, and rise as you zoom out so buildings don't block the view
                float bas = loco.position.y;
                eyeW.y = Mathf.Max(eyeW.y, Mathf.Max(bas + 1.2f, bas + orbitDist * 0.18f));
                k = Damp(10f, dt);
            }
            else if (mode == CameraMode.Bird)
            {
                // web: aim just ahead of the loco, in its frame, so the view turns with the track
                Vector3 aim = new(0f, railTop + 2f, 15f);
                float yaw = birdYawDeg * Mathf.Deg2Rad, pitch = birdPitchDeg * Mathf.Deg2Rad;
                Vector3 off = new Vector3(Mathf.Sin(yaw) * Mathf.Cos(pitch), Mathf.Sin(pitch), -Mathf.Cos(yaw) * Mathf.Cos(pitch)) * birdDist;
                lookW = Local(loco, aim);
                eyeW = Local(loco, aim + off);
                k = Damp(4f, dt);
            }
            else // Chase (and any unknown mode)
            {
                eyeW = Local(loco, ChaseEye + new Vector3(0f, railTop, 0f));
                lookW = Local(loco, ChaseLook + new Vector3(0f, railTop, 0f));
                k = Damp(5f, dt);
            }

            Vector3 pos;
            if (snap)
            {
                pos = eyeW;
                smoothLook = lookW;
            }
            else
            {
                pos = Vector3.Lerp(cameraTransform.position, eyeW, k);
                smoothLook = Vector3.Lerp(smoothLook, lookW, k);
            }
            cameraTransform.position = pos;
            Aim(pos, smoothLook);
            SetFov(baseFov - 10f);
        }

        // ── Drone (web CameraRig.jsx 'drone' + drone.js) ──

        private DroneRuntimeWorld DroneWorld()
        {
            if (scene == null) scene = FindFirstObjectByType<DrivingScene>();
            var route = scene != null && scene.simDriver != null ? scene.simDriver.route : null;
            if (route == null) return null;
            var field = scene.terrain != null ? scene.terrain.Field : null;
            if (droneWorld == null || !droneWorld.Matches(route, field)) droneWorld = new DroneRuntimeWorld(route, field);
            return droneWorld;
        }
        private DrivingScene scene;

        private static Vector3 ToUnity(double x, double y, double z) => new((float)x, (float)y, (float)-z);

        /// <summary>The stick, up/down and fast from the touch controls, plus the Mac keys (web droneKeys / photoKeys).</summary>
        private static void MoveInput(bool photoKeys, out float f, out float r, out float u, out bool boost)
        {
            f = CameraControls.Stick.y;
            r = CameraControls.Stick.x;
            u = CameraControls.Lift;
            boost = CameraControls.Boost;
            if (Application.isMobilePlatform) return;
            if (Input.GetKey(KeyCode.W)) f += 1f;
            if (Input.GetKey(KeyCode.S)) f -= 1f;
            if (Input.GetKey(KeyCode.D)) r += 1f;
            if (Input.GetKey(KeyCode.A)) r -= 1f;
            if (photoKeys)
            {
                if (Input.GetKey(KeyCode.E)) u += 1f;
                if (Input.GetKey(KeyCode.Q)) u -= 1f;
            }
            else
            {
                if (Input.GetKey(KeyCode.Q) || Input.GetKey(KeyCode.PageUp)) u += 1f;
                if (Input.GetKey(KeyCode.Z) || Input.GetKey(KeyCode.PageDown)) u -= 1f;
            }
            if (Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift)) boost = true;
            f = Mathf.Clamp(f, -1f, 1f);
            r = Mathf.Clamp(r, -1f, 1f);
            u = Mathf.Clamp(u, -1f, 1f);
        }

        private void UpdateDrone(float dt, bool snap, CameraMode prevView, bool prevPhoto, Pose loco, float routeDistance)
        {
            var d = Drone;
            var w = DroneWorld();
            // what the drone watches: just behind the loco's nose (web loco-local [-6, 2.6, 0])
            Vector3 tgt = Local(loco, new Vector3(0f, railTop + 2.6f, -6f));
            double tx = tgt.x, ty = tgt.y, tz = -tgt.z;
            float dx = pendDx, dy = pendDy, wheel = pendWheel;
            bool reset = pendReset;
            pendDx = pendDy = pendWheel = 0f;
            pendReset = false;
            if (w == null)
            {
                // no route yet (scene building): sit behind and above the train, looking at it
                Vector3 e = Local(loco, new Vector3(22f, railTop + 16f, -38f));
                cameraTransform.SetPositionAndRotation(e, Quaternion.LookRotation(tgt - e, Vector3.up));
                return;
            }
            if (!d.ready || reset)
            {
                bool fromInside = !prevPhoto && (prevView == CameraMode.Cab || prevView == CameraMode.Coach
                                                 || prevView == CameraMode.Door || prevView == CameraMode.LastCoach);
                if (reset || (!d.ready && fromInside))
                {
                    // behind and above the train, looking at it (double tap brings it back here): web [-38, 16, 22]
                    Vector3 e = Local(loco, new Vector3(22f, railTop + 16f, -38f));
                    d.x = e.x; d.y = e.y; d.z = -e.z;
                    BharatRailSim.Cameras.Drone.AimAt(d.x, d.y, d.z, tx, ty, tz, out d.yaw, out d.pitch);
                }
                else
                {
                    // take off from wherever the camera is now
                    Vector3 cp0 = cameraTransform.position, fw = cameraTransform.forward;
                    d.x = cp0.x; d.y = cp0.y; d.z = -cp0.z;
                    d.yaw = System.Math.Atan2(-fw.z, fw.x);
                    d.pitch = System.Math.Asin(Mathf.Clamp(fw.y, -1f, 1f));
                }
                d.vx = d.vy = d.vz = 0;
                d.roll = 0;
                d.s = routeDistance;
                d.hasFollow = false;
                d.ready = true;
                BharatRailSim.Cameras.Drone.Confine(d, w);
            }
            if (d.mode == DroneMode.Fly)
            {
                MoveInput(false, out float f, out float r, out float u, out bool boost);
                BharatRailSim.Cameras.Drone.FlyAxes(d, f, r, u, boost, wheel, dt, w);
            }
            else if (d.mode == DroneMode.Hover)
            {
                if (wheel != 0f) d.y -= wheel * DroneConst.WheelClimb;
                BharatRailSim.Cameras.Drone.Settle(d, dt, w);
            }
            else
            {
                BharatRailSim.Cameras.Drone.FollowTrain(d, routeDistance, dt, w, wheel != 0f ? 1 + wheel * 0.001 : 1);
            }
            // looking: dragging always means "I want to look myself" (a real drag, not a stray nudge)
            droneDrag = d.look == DroneLook.Train ? droneDrag + Mathf.Abs(dx) + Mathf.Abs(dy) : 0f;
            if (droneDrag > 6f && d.look == DroneLook.Train) SetDroneLook(DroneLook.Free);
            if (d.look == DroneLook.Train)
            {
                BharatRailSim.Cameras.Drone.AimAt(d.x, d.y, d.z, tx, ty, tz, out double ay, out double ap);
                BharatRailSim.Cameras.Drone.TurnTowards(d, ay, ap, snap ? 1 : Damp(4f, dt));
            }
            else
            {
                // web: yaw += dx * 0.004; pitch -= dy * 0.004 with dy down-positive (here dy is up-positive)
                d.yaw += dx * 0.004;
                d.pitch = System.Math.Min(System.Math.Max(d.pitch + dy * 0.004, -88 * Deg), 60 * Deg);
            }
            d.distance = BharatRailSim.Cameras.Drone.Hypot(d.x - tx, d.y - ty, d.z - tz);
            // a real drone never hangs perfectly still: a slight drift while hovering
            double t = clock;
            double drift = d.mode == DroneMode.Fly ? 0 : 1 / (1 + d.speed);
            Vector3 pos = ToUnity(d.x + System.Math.Sin(t * 0.63) * 0.09 * drift,
                                  d.y + System.Math.Sin(t * 0.91 + 1) * 0.06 * drift,
                                  d.z + System.Math.Sin(t * 0.47 + 2) * 0.09 * drift);
            double cpit = System.Math.Cos(d.pitch);
            Vector3 dir = ToUnity(System.Math.Cos(d.yaw) * cpit, System.Math.Sin(d.pitch), System.Math.Sin(d.yaw) * cpit);
            // web camera.rotateZ(roll): the camera's up turns towards its left for a positive roll
            Quaternion rot = Quaternion.LookRotation(dir, Vector3.up) * Quaternion.AngleAxis((float)(d.roll * Mathf.Rad2Deg), Vector3.forward);
            cameraTransform.SetPositionAndRotation(pos, rot);
        }

        // ── Photo mode (web CameraRig.jsx 'photo') ──

        private void UpdatePhoto(float dt, bool snap, CameraMode prevView, bool prevPhoto, Pose loco)
        {
            float dx = pendDx, dy = pendDy, wheel = pendWheel;
            bool reset = pendReset;
            pendDx = pendDy = pendWheel = 0f;
            pendReset = false;
            if (reset) { photoYaw = -140 * Deg; photoPitch = 12 * Deg; photoDist = 40; photoReady = false; }
            if ((snap || !photoReady) && prevView == CameraMode.Drone && !prevPhoto && Drone.ready)
            {
                // from the drone: start exactly where it is, looking where it looks
                var d = Drone;
                double cp = System.Math.Cos(d.pitch);
                double fx = System.Math.Cos(d.yaw) * cp, fy = System.Math.Sin(d.pitch), fz = System.Math.Sin(d.yaw) * cp;
                photoDist = 40;
                pivX = d.x + fx * photoDist; pivY = d.y + fy * photoDist; pivZ = d.z + fz * photoDist;
                photoYaw = System.Math.Atan2(-fz, -fx);
                photoPitch = System.Math.Min(System.Math.Max(System.Math.Asin(-fy), -20 * Deg), 89 * Deg);
                photoReady = true;
            }
            else if (snap || !photoReady)
            {
                Vector3 pv = Local(loco, new Vector3(0f, railTop + 2.4f, 0f));
                pivX = pv.x; pivY = pv.y; pivZ = -pv.z;
                photoReady = true;
                photoDist = 40;
            }
            // web: yaw -= dx * 0.005; pitch += dy * 0.004 (dy down-positive; here up-positive)
            photoYaw -= dx * 0.005;
            photoPitch = System.Math.Min(System.Math.Max(photoPitch - dy * 0.004, -20 * Deg), 89 * Deg);
            photoDist = System.Math.Min(System.Math.Max(photoDist * (1 + wheel * 0.0012), 1.5), 900);
            MoveInput(true, out float f, out float r, out float u, out bool boost);
            double speed = (boost ? 60 : 15) * dt * System.Math.Max(1, photoDist / 40);
            double hx = -System.Math.Cos(photoYaw), hz = -System.Math.Sin(photoYaw);
            pivX += (hx * f - hz * r) * speed;   // web W/S along (fx, fz); D = (-fz, fx), A = (fz, -fx)
            pivZ += (hz * f + hx * r) * speed;
            pivY += u * speed;
            double cpit = System.Math.Cos(photoPitch);
            Vector3 eye = ToUnity(pivX + System.Math.Cos(photoYaw) * cpit * photoDist,
                                  pivY + System.Math.Sin(photoPitch) * photoDist,
                                  pivZ + System.Math.Sin(photoYaw) * cpit * photoDist);
            Vector3 pivot = ToUnity(pivX, pivY, pivZ);
            cameraTransform.position = eye;
            Aim(eye, pivot);
        }

        /// <summary>Photo mode: where the pivot is and how far the camera stands (self-test log).</summary>
        public string PhotoInfo() => $"pivot=({pivX:0.0}, {pivY:0.0}, {pivZ:0.0}) yaw={photoYaw / Deg:0.0} pitch={photoPitch / Deg:0.0} dist={photoDist:0.0}";

        /// <summary>
        /// Pinch zoom. delta &gt; 0 = fingers apart = zoom in.
        /// Orbit: distance 8..300 m; cab/coach/door/rear: FOV zoom; trackside: distance from the line; drone: reach.
        /// </summary>
        public void HandlePinch(float delta)
        {
            if (InPhoto || mode == CameraMode.Drone)
            {
                // web wheel units (a mouse notch ≈ 100; + = away / down); a 60-point pinch ≈ one notch
                pendWheel += -delta * (100f / 60f);
                return;
            }
            switch (mode)
            {
                case CameraMode.Orbit:
                    orbitDist = Mathf.Clamp(orbitDist * (1f - delta * 0.004f), 8f, 300f);
                    break;
                case CameraMode.Bird:
                    birdDist = Mathf.Clamp(birdDist * (1f - delta * 0.004f), 40f, 220f);
                    break;
                case CameraMode.Trackside:
                    tracksideLat = Mathf.Clamp(tracksideLat - delta * 0.05f, 5f, 50f);
                    break;
                case CameraMode.Cab: Zoom(cabLook, delta); break;
                case CameraMode.Coach: Zoom(coachLook, delta); break;
                case CameraMode.Door: Zoom(doorLook, delta); break;
                case CameraMode.LastCoach: Zoom(rearLook, delta); break;
            }
        }

        private static void Zoom(LookState c, float delta)
        {
            c.zoom = Mathf.Clamp(c.zoom * (1f - delta * 0.002f), c.minZoom, 1f);
        }

        /// <summary>
        /// Drag on the viewport, in screen pixels, Unity convention (dy &gt; 0 = finger moved UP).
        /// Orbit: circle the train. Cab/coach/door/rear: look around (web rates 0.004 rad/px).
        /// </summary>
        public void HandleOrbitDrag(float dx, float dy)
        {
            if (InPhoto || mode == CameraMode.Drone)
            {
                pendDx += dx;
                pendDy += dy;
                return;
            }
            const float R2D = Mathf.Rad2Deg;
            switch (mode)
            {
                case CameraMode.Orbit:
                    orbitYawDeg -= dx * 0.005f * R2D;
                    orbitPitchDeg = Mathf.Clamp(orbitPitchDeg - dy * 0.004f * R2D, 2f, 85f);
                    break;
                case CameraMode.Bird:
                    birdYawDeg -= dx * 0.005f * R2D;
                    birdPitchDeg = Mathf.Clamp(birdPitchDeg - dy * 0.004f * R2D, 25f, 85f);
                    break;
                case CameraMode.Cab: Look(cabLook, dx, dy); break;
                case CameraMode.Coach: Look(coachLook, dx, dy); break;
                case CameraMode.Door: Look(doorLook, dx, dy); break;
                case CameraMode.LastCoach: Look(rearLook, dx, dy); break;
            }
        }

        private static void Look(LookState c, float dx, float dy)
        {
            c.yaw = Mathf.Clamp(c.yaw - dx * 0.004f * Mathf.Rad2Deg, c.minYaw, c.maxYaw);
            c.pitch = Mathf.Clamp(c.pitch + dy * 0.004f * Mathf.Rad2Deg, c.minPitch, c.maxPitch);
        }

        // ── Helpers ──

        /// <summary>Web yaw/pitch (degrees, + yaw = left) → Unity vehicle-local direction.</summary>
        private static Vector3 LocalDir(float yawDeg, float pitchDeg)
        {
            float y = yawDeg * Mathf.Deg2Rad, p = pitchDeg * Mathf.Deg2Rad;
            float cp = Mathf.Cos(p);
            return new Vector3(-Mathf.Sin(y) * cp, Mathf.Sin(p), Mathf.Cos(y) * cp);
        }

        private static Vector3 Local(Pose p, Vector3 v) => p.position + p.rotation * v;

        private static float Damp(float lambda, float dt) => 1f - Mathf.Exp(-lambda * dt);

        private float VehicleLen(int i, float fallback)
        {
            float l = train != null ? train.VehicleLength(i) : 0f;
            return l > 0f ? l : fallback;
        }

        /// <summary>
        /// Pose of vehicle i from its rendered transform; without one, a chord across the route
        /// around its centre (centreOffset = metres behind the loco front).
        /// </summary>
        private Pose VehiclePose(int i, float routeDistance, float centreOffset, float length, out Transform tr)
        {
            tr = train != null ? train.VehicleTransform(i) : null;
            if (tr != null) return new Pose(tr.position, tr.rotation);
            float c = routeDistance - centreOffset;
            float half = Mathf.Max(1f, length * 0.35f);
            RouteSample f = SampleRoute(c + half);
            RouteSample r = SampleRoute(c - half);
            Vector3 dir = f.position - r.position;
            Quaternion rot = dir.sqrMagnitude > 1e-4f ? Quaternion.LookRotation(dir.normalized, Vector3.up) : f.rotation;
            return new Pose((f.position + r.position) * 0.5f, rot);
        }

        private void PlaceLocal(Pose p, Vector3 eyeLocal, Vector3 dirLocal)
        {
            Vector3 eye = Local(p, eyeLocal);
            Vector3 dir = p.rotation * dirLocal;
            cameraTransform.SetPositionAndRotation(eye, Quaternion.LookRotation(dir, Vector3.up));
        }

        private void Aim(Vector3 from, Vector3 to)
        {
            Vector3 d = to - from;
            if (d.sqrMagnitude > 1e-6f) cameraTransform.rotation = Quaternion.LookRotation(d, Vector3.up);
        }

        private void SetFov(float fov16x9)
        {
            if (mainCamera == null) return;
            float fov = FovForAspect(fov16x9, mainCamera.aspect);
            if (Mathf.Abs(mainCamera.fieldOfView - fov) > 0.01f) mainCamera.fieldOfView = fov;
        }

        /// <summary>
        /// Web fovForAspect: FOVs are the vertical FOV a 16:9 window would use; narrower windows
        /// (portrait phone, 4:3) widen it until the HORIZONTAL view matches 16:9.
        /// </summary>
        public static float FovForAspect(float vfov16x9, float aspect)
        {
            const float RefAspect = 16f / 9f;
            if (!(aspect > 0f) || aspect >= RefAspect) return vfov16x9;
            float halfH = Mathf.Atan(Mathf.Tan(vfov16x9 * Mathf.Deg2Rad * 0.5f) * RefAspect);
            return Mathf.Min(120f, 2f * Mathf.Atan(Mathf.Tan(halfH) / aspect) * Mathf.Rad2Deg);
        }

        /// <summary>
        /// Hide the body the camera sits inside (web hides the exterior loco in cab view; the coach has
        /// no interior model yet). Only Renderer.enabled is touched, so TrainController's LOD
        /// (GameObject active) is unaffected. null = show everything again.
        /// </summary>
        private void SetHiddenVehicle(Transform vehicle)
        {
            if (vehicle == hiddenVehicle) return;
            if (hiddenVisual != null) hiddenVisual.SetBodyVisible(true);
            hiddenVisual = null;
            if (hiddenRenderers != null)
                foreach (var r in hiddenRenderers)
                    if (r != null) r.enabled = true;
            hiddenRenderers = null;
            hiddenVehicle = vehicle;
            if (vehicle == null) return;
            // A drawn vehicle hides only its exterior (the cab interior parented to it stays visible).
            hiddenVisual = vehicle.GetComponent<BharatRailSim.Train.VehicleVisual>();
            if (hiddenVisual != null) { hiddenVisual.SetBodyVisible(false); return; }
            hiddenRenderers = vehicle.GetComponentsInChildren<Renderer>(true);
            foreach (var r in hiddenRenderers) r.enabled = false;
        }
        private BharatRailSim.Train.VehicleVisual hiddenVisual;

        private void OnDisable() => SetHiddenVehicle(null);

        // Route sampler, set by DrivingScene (returns Unity-space samples via RouteSpace)
        private static System.Func<float, RouteSample> _routeSampler;
        public static void SetRouteSampler(System.Func<float, RouteSample> sampler)
        {
            _routeSampler = sampler;
        }

        private static RouteSample SampleRoute(float s)
        {
            if (_routeSampler != null) return _routeSampler(s);
            return new RouteSample
            {
                position = new Vector3(0f, 0f, s),
                rotation = Quaternion.identity,
                heading = 0f
            };
        }
    }

    /// <summary>
    /// Result of sampling the route at distance s.
    /// </summary>
    public struct RouteSample
    {
        public Vector3 position;
        public Quaternion rotation;
        public float heading; // radians
        public float grade;
        public float y; // elevation
    }
}
