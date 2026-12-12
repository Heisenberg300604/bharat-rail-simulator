// CameraControls — the touch controls the drone (Fly) and photo mode read, written by the HUD / photo bar every
// frame (web droneInput.js / photoInput.js, which hold the keys): a virtual stick, up/down buttons and a fast toggle.
// CameraRig adds the Mac keyboard on top (W A S D, Q / Z or E, Shift). Nothing here touches the train's controls.
//
// DroneRuntimeWorld — the drone's limits from the live scene (web CameraRig droneWorld()): the route the train runs
// on (Simulation Route, float, widened), the rendered ground (TerrainField.GroundY), the corridor limit and the rail
// top (TrackBuilder.RailTop + route y).

using UnityEngine;
using BharatRailSim.Simulation;
using BharatRailSim.World;

namespace BharatRailSim.Cameras
{
    public static class CameraControls
    {
        /// <summary>Virtual stick: x = right (+) / left, y = forward (+) / back, length ≤ 1.</summary>
        public static Vector2 Stick;
        /// <summary>+1 while "up" is held, -1 while "down" is held, 0 otherwise.</summary>
        public static int Lift;
        /// <summary>Fast flight / fast pivot move (web Shift).</summary>
        public static bool Boost;

        public static void Clear()
        {
            Stick = Vector2.zero;
            Lift = 0;
            Boost = false;
        }
    }

    internal sealed class DroneRuntimeWorld : IDroneWorld, IDronePath
    {
        private readonly Route route;
        private readonly TerrainField field;

        public DroneRuntimeWorld(Route route, TerrainField field)
        {
            this.route = route;
            this.field = field;
        }

        public bool Matches(Route r, TerrainField f) => r == route && f == field;

        public IDronePath Route => this;
        public double Length => route.length;

        public void Sample(double s, ref PathSample p)
        {
            var r = route.Sample((float)s);
            p.x = r.x; p.z = r.z; p.y = r.y; p.heading = r.heading; p.lx = r.lx; p.lz = r.lz;
        }

        public double GroundY(double s, double lat) => field != null ? field.GroundY(s, lat) : route.Sample((float)s).y - 1.0;

        public double CorridorLimit(double s, int side) => field != null ? field.CorridorLimit(s, side) : 1800.0;

        public double RailY(double s) => TrackBuilder.RailTop + route.Sample((float)s).y;
    }
}
