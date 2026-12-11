// TrainController — renders the player's train along the route.
// Each vehicle (loco + coaches) is chorded between its two bogie points,
// so it leans into curves like a real coach. Same logic as web Train.jsx.

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Cameras;

namespace BharatRailSim.Train
{
    [System.Serializable]
    public class VehicleSpec
    {
        public float length;        // metres
        public float bogieSpacing;  // between bogie pivots
        public float gap;           // gap to next vehicle
        public string prefabId;     // which prefab to instantiate
        public bool isLoco;
    }

    public class TrainController : MonoBehaviour
    {
        [Header("Configuration")]
        public float locoLength = 20.56f;
        public float locoBogieSpacing = 11.2f;
        public float coachLength = 23.54f;    // LHB
        public float coachBogieSpacing = 14.9f;
        public float coachGap = 0.5f;         // LHB gap
        public float firstCoachGap = 0.3f;    // tighter behind loco
        public int coachCount = 8;
        public float wheelRadius = 0.5715f;   // IRS broad gauge wheel radius (metres)

        [Header("Prefabs")]
        public GameObject locoPrefab;
        public GameObject coachPrefab;
        public GameObject brakeVanPrefab;

        [Header("LOD")]
        public float detailLodDistance = 150f;  // beyond this, use simplified mesh

        // Runtime
        private List<VehicleInstance> vehicles = new();
        private float totalLength;
        private float lastRouteDistance;
        private float cumulativeWheelAngle;    // radians, for wheel spin

        public float TotalLength => totalLength;

        // ── Read-only access for the cameras (CameraRig) ──
        // Index 0 = loco, 1 = first coach behind it, ..., VehicleCount - 1 = last vehicle (brake van if any).

        public int VehicleCount => vehicles.Count;

        private bool ValidIndex(int i) => i >= 0 && i < vehicles.Count;

        /// <summary>Vehicle transform (origin = body centre on the track line, +Z forward), or null.</summary>
        public Transform VehicleTransform(int i) => ValidIndex(i) ? vehicles[i].transform : null;

        /// <summary>Body length in metres (front to rear).</summary>
        public float VehicleLength(int i) => ValidIndex(i) ? vehicles[i].rearOffset - vehicles[i].frontOffset : 0f;

        /// <summary>Distance from the loco front to this vehicle's front, metres.</summary>
        public float VehicleFrontOffset(int i) => ValidIndex(i) ? vehicles[i].frontOffset : 0f;

        /// <summary>Distance from the loco front to this vehicle's rear, metres.</summary>
        public float VehicleRearOffset(int i) => ValidIndex(i) ? vehicles[i].rearOffset : 0f;

        public bool VehicleIsLoco(int i) => ValidIndex(i) && vehicles[i].isLoco;

        public struct VehicleInstance
        {
            public GameObject go;
            public Transform transform;
            public float frontOffset;   // distance behind loco front to vehicle front
            public float rearOffset;    // distance behind loco front to vehicle rear
            public float bogieSpacing;
            public bool isLoco;
        }

        public void BuildConsist()
        {
            // Clear existing
            foreach (var v in vehicles)
                if (v.go != null) Destroy(v.go);
            vehicles.Clear();

            float offset = 0f;

            // Locomotive
            AddVehicle(locoPrefab, offset, locoLength, locoBogieSpacing, true);
            offset += locoLength;

            // Coaches
            for (int i = 0; i < coachCount; i++)
            {
                float gap = i == 0 ? firstCoachGap : coachGap;
                offset += gap;

                bool isBrakeVan = (i == coachCount - 1) && brakeVanPrefab != null;
                GameObject prefab = isBrakeVan ? brakeVanPrefab : coachPrefab;
                float len = coachLength; // brake van may differ

                AddVehicle(prefab, offset, len, coachBogieSpacing, false);
                offset += len;
            }

            totalLength = offset;
        }

        private void AddVehicle(GameObject prefab, float frontOffset, float length,
            float bogieSpacing, bool isLoco)
        {
            GameObject go = null;
            if (prefab != null)
            {
                go = Instantiate(prefab, transform);
                go.name = isLoco ? "Loco" : $"Coach_{vehicles.Count}";
            }

            vehicles.Add(new VehicleInstance
            {
                go = go,
                transform = go != null ? go.transform : null,
                frontOffset = frontOffset,
                rearOffset = frontOffset + length,
                bogieSpacing = bogieSpacing,
                isLoco = isLoco
            });
        }

        /// <summary>
        /// Update all vehicle positions along the route. Called each frame.
        /// The loco front is at routeDistance; everything else trails behind.
        /// </summary>
        public void UpdatePositions(float routeDistance, System.Func<float, RouteSample> sample,
            Vector3 cameraPos)
        {
            // Accumulate wheel rotation: -deltaDistance / wheelRadius
            float deltaDistance = routeDistance - lastRouteDistance;
            cumulativeWheelAngle -= deltaDistance / wheelRadius; // negative = forward roll
            lastRouteDistance = routeDistance;

            for (int i = 0; i < vehicles.Count; i++)
            {
                var v = vehicles[i];
                if (v.transform == null) continue;

                // Centre of the vehicle
                float centreS = routeDistance - (v.frontOffset + v.rearOffset) * 0.5f;
                float halfBogie = v.bogieSpacing * 0.5f;

                // Sample at front and rear bogie pivots
                RouteSample front = sample(centreS + halfBogie);
                RouteSample rear = sample(centreS - halfBogie);

                // Chord: position at midpoint, rotation from front->rear
                Vector3 midPos = (front.position + rear.position) * 0.5f;
                // Route y is the formation (ground); wheels stand on the rail top (web TRACK.railTop).
                midPos.y += BharatRailSim.World.TrackBuilder.RailTop;
                Vector3 dir = front.position - rear.position;

                if (dir.sqrMagnitude > 0.001f)
                {
                    Quaternion rot = Quaternion.LookRotation(dir.normalized, Vector3.up);
                    v.transform.SetPositionAndRotation(midPos, rot);
                }
                else
                {
                    v.transform.position = midPos;
                }

                // Spin wheel children (convention: child named "Wheels" has X-axis rotation)
                SpinWheels(v.go);

                // LOD: disable detailed mesh if far from camera
                float dist = Vector3.Distance(midPos, cameraPos);
                SetLOD(v.go, dist < detailLodDistance);
            }
        }

        private void SpinWheels(GameObject go)
        {
            if (go == null) return;
            var wheels = go.transform.Find("Wheels");
            if (wheels == null) return;
            float angleDeg = cumulativeWheelAngle * Mathf.Rad2Deg;
            wheels.localRotation = Quaternion.Euler(angleDeg, 0f, 0f);
        }

        private static void SetLOD(GameObject go, bool detailed)
        {
            if (go == null) return;
            // Convention: child named "Detail" for high-res, "Simple" for low-res
            var detail = go.transform.Find("Detail");
            var simple = go.transform.Find("Simple");
            if (detail != null) detail.gameObject.SetActive(detailed);
            if (simple != null) simple.gameObject.SetActive(!detailed);
        }

        /// <summary>
        /// Get the route sample at the loco's front position.
        /// </summary>
        public RouteSample GetHeadSample(float routeDistance, System.Func<float, RouteSample> sample)
        {
            return sample(routeDistance);
        }

        /// <summary>
        /// Get the route sample at the last coach's rear position.
        /// </summary>
        public RouteSample GetRearSample(float routeDistance, System.Func<float, RouteSample> sample)
        {
            return sample(routeDistance - totalLength);
        }
    }
}
