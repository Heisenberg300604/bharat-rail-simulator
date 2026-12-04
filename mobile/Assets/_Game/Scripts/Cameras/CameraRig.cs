// CameraRig — C# equivalent of web/src/game/components/Cameras/CameraRig.jsx
// Manages 7+ camera modes, each positioning the camera relative to the train/route.
// Touch: swipe left/right cycles modes, pinch zooms orbit/trackside.

using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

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
        Drone           // Free-fly drone
    }

    public class CameraRig : MonoBehaviour
    {
        [Header("References")]
        public Transform cameraTransform;
        public Camera mainCamera;

        [Header("Settings")]
        public CameraMode mode = CameraMode.Cab;
        public float orbitDistance = 30f;
        public float orbitAngle = 15f;    // degrees above horizon
        public float orbitAzimuth = 180f; // degrees, 180 = behind train
        public float chaseDistance = 25f;
        public float chaseHeight = 6f;
        public float tracksideDistance = 15f;
        public float tracksideAhead = 100f; // metres ahead of train to place camera

        // Cab view offsets (metres from loco origin)
        public Vector3 cabEyeOffset = new(0f, 3.8f, 8f); // WAP-7: high cab, front

        // Coach view
        public int coachIndex = 3;        // which coach to sit in
        public Vector3 coachSeatOffset = new(0.8f, 1.8f, 0f); // window seat

        // Door view
        public Vector3 doorOffset = new(1.3f, 1.4f, 5.5f); // standing at open door

        // Cab sway (subtle body movement at speed, like the web game)
        public float cabSwayAmount = 0.015f;    // metres of lateral sway
        public float cabSwayFreq = 1.2f;        // Hz

        // Smooth follow
        public float followSmoothing = 8f;
        public float lookSmoothing = 10f;

        // Internal
        private Vector3 currentPos;
        private Quaternion currentRot;
        private float tracksideS; // route distance of the trackside camera
        private bool tracksidePlaced;
        private float swayTime;

        private static readonly CameraMode[] ModeOrder =
        {
            CameraMode.Cab, CameraMode.Coach, CameraMode.Door,
            CameraMode.LastCoach, CameraMode.Orbit, CameraMode.Trackside,
            CameraMode.Chase
        };

        public void CycleMode(int direction)
        {
            int idx = System.Array.IndexOf(ModeOrder, mode);
            idx = (idx + direction + ModeOrder.Length) % ModeOrder.Length;
            SetMode(ModeOrder[idx]);
        }

        public void SetMode(CameraMode newMode)
        {
            mode = newMode;
            tracksidePlaced = false;
        }

        /// <summary>
        /// Called each frame by the driving scene with the current train position.
        /// </summary>
        public void UpdateCamera(float dt, RouteSample trainHead, RouteSample trainRear,
            float speedMps, float routeDistance, float routeLength,
            float locoLength, float totalLength)
        {
            Vector3 targetPos;
            Quaternion targetRot;

            switch (mode)
            {
                case CameraMode.Cab:
                    // Sway scales with speed — subtle body rocking in the cab
                    swayTime += dt;
                    float swayScale = Mathf.Clamp01(speedMps / 30f); // ramps up to ~108 km/h
                    float lateralSway = Mathf.Sin(swayTime * cabSwayFreq * Mathf.PI * 2f)
                                        * cabSwayAmount * swayScale;
                    float verticalSway = Mathf.Sin(swayTime * cabSwayFreq * 1.7f * Mathf.PI * 2f)
                                         * cabSwayAmount * 0.5f * swayScale;
                    Vector3 sway = new(lateralSway, verticalSway, 0f);
                    targetPos = trainHead.position + trainHead.rotation * (cabEyeOffset + sway);
                    targetRot = trainHead.rotation;
                    break;

                case CameraMode.Coach:
                    float coachS = routeDistance - locoLength - coachIndex * 24f - 12f;
                    var coachSample = SampleRoute(coachS);
                    targetPos = coachSample.position + coachSample.rotation * coachSeatOffset;
                    targetRot = coachSample.rotation;
                    break;

                case CameraMode.Door:
                    float doorS = routeDistance - locoLength - 2f * 24f; // 2nd coach
                    var doorSample = SampleRoute(doorS);
                    targetPos = doorSample.position + doorSample.rotation * doorOffset;
                    // Look forward along the track
                    targetRot = doorSample.rotation * Quaternion.Euler(0f, 90f, 0f);
                    break;

                case CameraMode.LastCoach:
                    float rearS = routeDistance - totalLength;
                    var rearSample = SampleRoute(rearS);
                    targetPos = rearSample.position + Vector3.up * 3.5f;
                    // Look back along the track (reverse direction)
                    targetRot = rearSample.rotation * Quaternion.Euler(0f, 180f, 0f);
                    break;

                case CameraMode.Orbit:
                    float azRad = orbitAzimuth * Mathf.Deg2Rad;
                    float elRad = orbitAngle * Mathf.Deg2Rad;
                    Vector3 orbitOffset = new(
                        Mathf.Sin(azRad) * Mathf.Cos(elRad) * orbitDistance,
                        Mathf.Sin(elRad) * orbitDistance,
                        Mathf.Cos(azRad) * Mathf.Cos(elRad) * orbitDistance
                    );
                    // Pivot shifts rearward as zoom increases — wide shots
                    // centre on the whole train, close-ups stay near the head
                    float pivotShift = Mathf.Lerp(0f, totalLength * 0.5f,
                        Mathf.InverseLerp(10f, 150f, orbitDistance));
                    float pivotS = routeDistance - pivotShift;
                    var pivotSample = SampleRoute(pivotS);
                    targetPos = pivotSample.position + pivotSample.rotation * orbitOffset;
                    targetRot = Quaternion.LookRotation(pivotSample.position - targetPos);
                    break;

                case CameraMode.Trackside:
                    if (!tracksidePlaced || routeDistance > tracksideS + 50f)
                    {
                        tracksideS = routeDistance + tracksideAhead;
                        tracksidePlaced = true;
                    }
                    var tsSample = SampleRoute(tracksideS);
                    Vector3 tsRight = tsSample.rotation * Vector3.right;
                    targetPos = tsSample.position + tsRight * tracksideDistance + Vector3.up * 1.6f;
                    targetRot = Quaternion.LookRotation(trainHead.position - targetPos);
                    break;

                case CameraMode.Chase:
                    Vector3 behind = trainRear.rotation * new Vector3(0f, chaseHeight, -chaseDistance);
                    targetPos = trainRear.position + behind;
                    targetRot = Quaternion.LookRotation(trainHead.position - targetPos);
                    break;

                default:
                    targetPos = trainHead.position + Vector3.up * 10f;
                    targetRot = Quaternion.LookRotation(trainHead.position - targetPos);
                    break;
            }

            // Smooth follow
            if (mode == CameraMode.Cab)
            {
                // Cab: no smoothing, locked to train
                currentPos = targetPos;
                currentRot = targetRot;
            }
            else
            {
                currentPos = Vector3.Lerp(currentPos, targetPos, dt * followSmoothing);
                currentRot = Quaternion.Slerp(currentRot, targetRot, dt * lookSmoothing);
            }

            cameraTransform.position = currentPos;
            cameraTransform.rotation = currentRot;
        }

        /// <summary>
        /// Handle pinch zoom for orbit/trackside modes.
        /// </summary>
        public void HandlePinch(float delta)
        {
            if (mode == CameraMode.Orbit)
                orbitDistance = Mathf.Clamp(orbitDistance - delta * 0.5f, 10f, 150f);
            else if (mode == CameraMode.Trackside)
                tracksideDistance = Mathf.Clamp(tracksideDistance - delta * 0.3f, 5f, 50f);
        }

        /// <summary>
        /// Handle orbit rotation via touch drag.
        /// </summary>
        public void HandleOrbitDrag(float dx, float dy)
        {
            if (mode == CameraMode.Orbit)
            {
                orbitAzimuth += dx * 0.3f;
                orbitAngle = Mathf.Clamp(orbitAngle + dy * 0.2f, -5f, 60f);
            }
        }

        // Placeholder: in the real scene, this calls the route's sample function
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
