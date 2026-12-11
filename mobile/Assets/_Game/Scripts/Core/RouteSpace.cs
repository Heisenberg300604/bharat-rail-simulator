// RouteSpace — the ONE place where route coordinates (web/Three.js, right-handed)
// become Unity world coordinates (left-handed).
//
// The C# RouteMath port returns exactly the web numbers: forward = (cos h, sin h) in (x, z),
// left = (sin h, -cos h). Copying x/z straight into Unity would give a MIRROR image of the
// web world (web "left" would be Unity's right, curves would bend the other way). So:
//   Unity.x = web.x, Unity.y = web.y, Unity.z = -web.z.
// Every position or rotation built from a route sample must go through these helpers.
// Vehicle/object local frame: +Z = forward along the track, +X = right, +Y = up.

using UnityEngine;
using BharatRailSim.Simulation;

namespace BharatRailSim.Core
{
    public static class RouteSpace
    {
        /// <summary>Unity world position of route point (s sample) on the track centre line.</summary>
        public static Vector3 Position(in SampleResult r) => new(r.x, r.y, -r.z);

        /// <summary>Unity rotation whose +Z points along the track (direction of increasing s).</summary>
        public static Quaternion Rotation(in SampleResult r) => Quaternion.Euler(0f, r.heading * Mathf.Rad2Deg + 90f, 0f);

        /// <summary>Same as Rotation, from a heading in radians.</summary>
        public static Quaternion Rotation(float heading) => Quaternion.Euler(0f, heading * Mathf.Rad2Deg + 90f, 0f);

        /// <summary>Unit vector pointing to the LEFT of the direction of travel (web lat &gt; 0).</summary>
        public static Vector3 Left(in SampleResult r) => new(r.lx, 0f, -r.lz);

        /// <summary>Unit vector along the track (increasing s).</summary>
        public static Vector3 Forward(in SampleResult r) => new(Mathf.Cos(r.heading), 0f, -Mathf.Sin(r.heading));

        /// <summary>
        /// Position at web route coordinates (s, lat, h): lat &gt; 0 is left of the line, as in the web
        /// game's scenery code; h is metres above the track centre line height at s.
        /// </summary>
        public static Vector3 At(in SampleResult r, float lat, float h) =>
            Position(r) + Left(r) * lat + Vector3.up * h;

        /// <summary>Convert a raw web (x, y, z) world point into Unity.</summary>
        public static Vector3 FromWeb(float x, float y, float z) => new(x, y, -z);
    }
}
