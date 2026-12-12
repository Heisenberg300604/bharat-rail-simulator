// CameraRig — C# port of web/src/game/components/Cameras/CameraRig.jsx (placement, aim, FOV, smoothing).
// One camera, moved by whichever view is active:
//   Cab        – driver's seat (LP on the LEFT), 1.3 m behind the nose          (web 'cab')
//   Coach      – window seat in the first coach                                  (web 'interior')
//   Door       – leaning out of the front-left doorway of the second coach      (web 'door')
//   LastCoach  – just behind the last vehicle, looking back down the track      (web 'rear')
//   Orbit      – circle the train; pivot slides from the loco to mid-train as you zoom out
//   Trackside  – waits beside the line ahead; the train passes it
//   Chase      – smooth elevated follow behind the loco
//   Drone      – P0: follows the train in route coordinates, behind/above it, turning to keep it in frame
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
        Drone           // Drone (P0: follow)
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
        // Chase: eye [-32, 8.5, 1.5], look [40, 3, 0] in the loco frame, damp(5)
        private static readonly Vector3 ChaseEye = new(1.5f, 8.5f, -32f);
        private static readonly Vector3 ChaseLook = new(0f, 3f, 40f);
        // Orbit: yaw -140°, pitch 18°, dist 45 (8..300), pivot [-pivotBack, 2.4, 0], damp(10)
        // Trackside: 70 m + 6 s of travel ahead, 9 m to alternating sides, eye 2.2 m above ground, look [0, 2.5, 0]
        // Drone: start [-38, 16, 22] in the loco frame, watch [-6, 2.6, 0]; trackClearance 7.5 within 3.6 m of the line

        [Header("Orbit (web st.orbit)")]
        [SerializeField] private float orbitYawDeg = -140f;
        [SerializeField] private float orbitPitchDeg = 18f;
        [SerializeField] private float orbitDist = 45f;

        [Header("Trackside")]
        [SerializeField] private float tracksideLat = 9f;

        // Optional: (s, lat [web: + = left]) → ground world Y. Without it the ground beside the line is
        // taken as route y - 1 (the web clamps to that on embankments and bridges).
        private static System.Func<float, float, float> _groundSampler;
        public static void SetGroundSampler(System.Func<float, float, float> groundY) => _groundSampler = groundY;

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
        private bool initialised;
        private CameraMode lastMode;
        private bool forceSnap;
        private float clock;
        private Vector3 smoothLook;
        private bool tsPlaced;
        private float tsS;
        private float tsSide = 1f;
        private bool droneReady;
        private float droneDs, droneLat, droneH; // offset to the train front: along-track, web lat (+ left), above route y
        private Quaternion droneRot = Quaternion.identity;
        private bool pinned;
        private Vector3 pinPos, pinLook;
        private Transform hiddenVehicle;
        private Renderer[] hiddenRenderers;
        private bool searchedTrain;

        private static readonly CameraMode[] ModeOrder =
        {
            CameraMode.Cab, CameraMode.Coach, CameraMode.Door,
            CameraMode.LastCoach, CameraMode.Orbit, CameraMode.Trackside,
            CameraMode.Chase, CameraMode.Drone
        };

        public void CycleMode(int direction)
        {
            int idx = System.Array.IndexOf(ModeOrder, mode);
            if (idx < 0) idx = 0;
            idx = ((idx + direction) % ModeOrder.Length + ModeOrder.Length) % ModeOrder.Length;
            SetMode(ModeOrder[idx]);
        }

        public void SetMode(CameraMode newMode)
        {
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
                case CameraMode.Drone: droneReady = false; break;
            }
        }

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

            bool snap = !initialised || forceSnap || mode != lastMode;
            initialised = true;
            forceSnap = false;
            lastMode = mode;

            if (train != null && train.TotalLength > 0f) totalLength = train.TotalLength;
            float sway = Mathf.Min(speedMps / 25f, 1f);
            float t = clock;

            int count = train != null ? train.VehicleCount : 0;
            Pose loco = VehiclePose(0, routeDistance, locoLength * 0.5f, locoLength, out _);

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
                    int idx = count > 1 ? 1 : Mathf.Max(0, count - 1);
                    float len = VehicleLen(idx, 23.54f);
                    float centreOff = count > 1 ? (train.VehicleFrontOffset(idx) + train.VehicleRearOffset(idx)) * 0.5f
                                                : locoLength + 0.3f + len * 0.5f;
                    Pose p = VehiclePose(idx, routeDistance, centreOff, len, out Transform tr);
                    // Web: the classic saloon (Train/CoachInterior.cs) sits inside the coach's own procedural shell,
                    // which stays drawn (one-sided panels, invisible from inside); the eye is the interior's seat.
                    SetHiddenVehicle(null);
                    Vector3 seat = CoachEye;
                    if (idx > 0 && idx < count)
                        seat = BharatRailSim.Train.CoachInterior.CoachEye(train.Vehicle(idx).spec.type, out _);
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
                    int idx = count > 2 ? 2 : Mathf.Max(0, count - 1);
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
                    // base direction = backwards; yaw turns round towards the coach
                    PlaceLocal(p, eye, LocalDir(c.yaw + 180f, c.pitch));
                    SetFov(baseFov * c.zoom);
                    return;
                }

                case CameraMode.Drone:
                    SetHiddenVehicle(null);
                    UpdateDrone(dt, snap, loco, speedMps, routeDistance, routeLength, locoLength);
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

        // ── Drone (P0: web 'follow' state with look = 'train') ──
        private void UpdateDrone(float dt, bool snap, Pose loco, float speedMps,
            float routeDistance, float routeLength, float locoLength)
        {
            if (!droneReady || snap)
            {
                // behind and above the train, looking at it: web loco-frame [-38, 16, 22] (22 m to the RIGHT)
                float half = VehicleLen(0, locoLength) * 0.5f;
                droneDs = -half - 38f;
                droneLat = -22f;           // web lat: + = left, so right = -22
                droneH = railTop + 16f;
                droneReady = true;
            }
            float s = Mathf.Clamp(routeDistance + droneDs, 0f, routeLength);
            RouteSample p = SampleRoute(s);
            // confine (drone.js): stay above the train/OHE near the line, under maxHeight, inside the corridor
            droneLat = Mathf.Clamp(droneLat, -1500f, 1500f);
            float h = droneH;
            if (Mathf.Abs(droneLat) < 3.6f) h = Mathf.Max(h, railTop + 7.5f);
            h = Mathf.Clamp(h, 1.5f, 250f);
            Vector3 eye = p.position + (p.rotation * Vector3.left) * droneLat + Vector3.up * h;
            if (_groundSampler != null) eye.y = Mathf.Max(eye.y, _groundSampler(s, droneLat) + 1.5f);

            // a real drone never hangs perfectly still
            float drift = 1f / (1f + speedMps);
            float t = clock;
            eye += new Vector3(Mathf.Sin(t * 0.63f) * 0.09f, Mathf.Sin(t * 0.91f + 1f) * 0.06f,
                               Mathf.Sin(t * 0.47f + 2f) * 0.09f) * drift;

            Vector3 target = Local(loco, new Vector3(0f, railTop + 2.6f, -6f)); // just behind the loco's nose
            Vector3 d = target - eye;
            if (d.sqrMagnitude > 1e-6f)
            {
                Quaternion want = Quaternion.LookRotation(d, Vector3.up);
                droneRot = snap ? want : Quaternion.Slerp(droneRot, want, Damp(4f, dt));
            }
            cameraTransform.SetPositionAndRotation(eye, droneRot);
        }

        /// <summary>
        /// Pinch zoom. delta &gt; 0 = fingers apart = zoom in.
        /// Orbit: distance 8..300 m; cab/coach/door/rear: FOV zoom; trackside: distance from the line; drone: reach.
        /// </summary>
        public void HandlePinch(float delta)
        {
            switch (mode)
            {
                case CameraMode.Orbit:
                    orbitDist = Mathf.Clamp(orbitDist * (1f - delta * 0.004f), 8f, 300f);
                    break;
                case CameraMode.Trackside:
                    tracksideLat = Mathf.Clamp(tracksideLat - delta * 0.05f, 5f, 50f);
                    break;
                case CameraMode.Cab: Zoom(cabLook, delta); break;
                case CameraMode.Coach: Zoom(coachLook, delta); break;
                case CameraMode.Door: Zoom(doorLook, delta); break;
                case CameraMode.LastCoach: Zoom(rearLook, delta); break;
                case CameraMode.Drone:
                {
                    float sc = Mathf.Clamp(1f - delta * 0.004f, 0.5f, 2f);
                    float reach = Mathf.Sqrt(droneDs * droneDs + droneLat * droneLat + droneH * droneH);
                    float next = Mathf.Clamp(reach * sc, 8f, 600f);
                    float f = next / Mathf.Max(reach, 0.001f);
                    droneDs *= f; droneLat *= f; droneH *= f;
                    break;
                }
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
            const float R2D = Mathf.Rad2Deg;
            switch (mode)
            {
                case CameraMode.Orbit:
                    orbitYawDeg -= dx * 0.005f * R2D;
                    orbitPitchDeg = Mathf.Clamp(orbitPitchDeg - dy * 0.004f * R2D, 2f, 85f);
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
