// Drone — C# port of web/src/game/components/Cameras/drone.js (plan C1): pure, doubles, no Unity types, so it is
// golden-tested in EditMode (DroneGoldenTests, data from web/scripts/golden/drone.mjs).
//
// The drone lives in WEB world coordinates (x, y, z; heading/yaw: forward = (cos yaw, sin yaw) on the ground, as
// route headings) and keeps its projection onto the line (s = metres along the route, lat = metres to the LEFT of
// the track) so its limits are simple:
//   - never below the ground (+1.5 m) or through the train/OHE (rail + 7.5 m within 3.6 m of the line),
//   - at most 250 m above the ground,
//   - inside the terrain corridor (1.5 km either side, 300 m inside the corridor limit).
// Three states: Fly (the player steers it), Hover (it holds still where it is), Follow (it keeps its offset to the
// train front and travels with it). Look: Train (turns to keep the train in frame) or Free (drag to look).
// CameraRig converts to Unity (RouteSpace: Unity z = -web z) only when it places the camera.

using System;
using BharatRailSim.Simulation;

namespace BharatRailSim.Cameras
{
    /// <summary>web DRONE constants.</summary>
    public static class DroneConst
    {
        public const double Speed = 14;          // m/s, normal flight
        public const double Boost = 45;          // m/s with Shift
        public const double Climb = 7;           // m/s, Q / Z
        public const double BoostClimb = 22;
        public const double Response = 2.2;      // how quickly it reaches the commanded speed (1/s)
        public const double MaxHeight = 250;     // above the ground
        public const double MinClearance = 1.5;  // above the ground
        public const double TrackHalfWidth = 3.6;  // within this of the line…
        public const double TrackClearance = 7.5;  // …stay this high above the rail
        public const double MaxLat = 1500;       // m either side of the line
        public const double LatMargin = 300;     // keep this far inside the terrain corridor limit
        public const double WheelClimb = 0.035;  // m per wheel unit (a mouse notch is ~100 units)
        public const double MaxRoll = 0.22;      // rad, banking when sliding sideways
    }

    public enum DroneMode { Fly, Hover, Follow }
    public enum DroneLook { Free, Train }

    /// <summary>route.sample(s) in web numbers.</summary>
    public struct PathSample
    {
        public double x, z, y, heading, lx, lz;
    }

    /// <summary>The line the drone projects onto (web mainLine).</summary>
    public interface IDronePath
    {
        double Length { get; }
        void Sample(double s, ref PathSample p);
    }

    /// <summary>web ctx = { route, groundY(s, lat), corridorLimit(s, side), railY(s) }.</summary>
    public interface IDroneWorld
    {
        IDronePath Route { get; }
        double GroundY(double s, double lat);
        double CorridorLimit(double s, int side);
        double RailY(double s);
    }

    /// <summary>web input = { fwd, back, left, right, up, down, boost, wheel }.</summary>
    public struct DroneInput
    {
        public bool fwd, back, left, right, up, down, boost;
        public double wheel;
    }

    /// <summary>web createDrone().</summary>
    public sealed class DroneState
    {
        public bool ready;            // false = place it on the next frame (from the current camera)
        public DroneMode mode = DroneMode.Fly;
        public DroneLook look = DroneLook.Free;
        public double x, y, z, vx, vy, vz;
        public double yaw, pitch, roll;
        public double s, lat;
        public bool hasFollow;        // web follow !== null
        public double followDs, followLat, followH; // offset to the train front while following
        // telemetry for the HUD
        public double height, distance, speed;
    }

    public static class Drone
    {
        public static readonly DroneMode[] Modes = { DroneMode.Fly, DroneMode.Hover, DroneMode.Follow };

        public static string Label(DroneMode m) => m == DroneMode.Fly ? "Fly" : m == DroneMode.Hover ? "Hover" : "Follow";

        public static DroneMode NextMode(DroneMode m) => Modes[(Array.IndexOf(Modes, m) + 1) % Modes.Length];

        private static double Clamp(double v, double lo, double hi) => Math.Min(Math.Max(v, lo), hi);

        /// <summary>Project a world point onto the line, starting from a guess (a few Newton steps).</summary>
        public static void ProjectToRoute(IDronePath route, double x, double z, double sGuess, out double s, out double lat)
        {
            var p = new PathSample();
            s = Clamp(sGuess, 0, route.Length);
            for (int i = 0; i < 6; i++)
            {
                route.Sample(s, ref p);
                double ds = (x - p.x) * Math.Cos(p.heading) + (z - p.z) * Math.Sin(p.heading);
                s = Clamp(s + ds, 0, route.Length);
                if (Math.Abs(ds) < 0.01) break;
            }
            route.Sample(s, ref p);
            lat = (x - p.x) * p.lx + (z - p.z) * p.lz;
        }

        /// <summary>Point at route coordinates (s, lat) on the ground plane.</summary>
        public static void RoutePoint(IDronePath route, double s, double lat, out double x, out double z)
        {
            var p = new PathSample();
            route.Sample(s, ref p);
            x = p.x + p.lx * lat;
            z = p.z + p.lz * lat;
        }

        /// <summary>Keep the drone inside the world; zeroes velocity into a wall.</summary>
        public static void Confine(DroneState d, IDroneWorld w)
        {
            var route = w.Route;
            ProjectToRoute(route, d.x, d.z, d.s, out double ps, out double plat);
            d.s = ps;
            d.lat = plat;
            int side = d.lat >= 0 ? 1 : -1;
            double latMax = Math.Max(50, Math.Min(DroneConst.MaxLat, w.CorridorLimit(d.s, side) - DroneConst.LatMargin));
            if (Math.Abs(d.lat) > latMax)
            {
                d.lat = side * latMax;
                RoutePoint(route, d.s, d.lat, out d.x, out d.z);
                d.vx = d.vz = 0;
            }
            double ground = w.GroundY(d.s, d.lat);
            double floor = ground + DroneConst.MinClearance;
            if (Math.Abs(d.lat) < DroneConst.TrackHalfWidth) floor = Math.Max(floor, w.RailY(d.s) + DroneConst.TrackClearance);
            double ceiling = ground + DroneConst.MaxHeight;
            if (d.y < floor)
            {
                d.y = floor;
                if (d.vy < 0) d.vy = 0;
            }
            else if (d.y > ceiling)
            {
                d.y = ceiling;
                if (d.vy > 0) d.vy = 0;
            }
            d.height = d.y - ground;
        }

        /// <summary>One frame of flight (web fly) from keys.</summary>
        public static void Fly(DroneState d, in DroneInput input, double dt, IDroneWorld w)
        {
            double f = (input.fwd ? 1 : 0) - (input.back ? 1 : 0);
            double r = (input.right ? 1 : 0) - (input.left ? 1 : 0);
            double u = (input.up ? 1 : 0) - (input.down ? 1 : 0);
            FlyAxes(d, f, r, u, input.boost, input.wheel, dt, w);
        }

        /// <summary>
        /// web fly with the command as numbers: f forward (+) / back, r right (+) / left, u up (+) / down, each -1..1
        /// (a touch stick gives fractions; keys give -1, 0 or 1 and then this is exactly web fly).
        /// </summary>
        public static void FlyAxes(DroneState d, double f, double r, double u, bool boost, double wheel, double dt, IDroneWorld w)
        {
            double sp = boost ? DroneConst.Boost : DroneConst.Speed;
            double cl = boost ? DroneConst.BoostClimb : DroneConst.Climb;
            double c = Math.Cos(d.yaw);
            double sn = Math.Sin(d.yaw);
            // forward along the view heading, right = (−sin, cos) (route convention: left = (sin, −cos))
            double tx = (c * f - sn * r) * sp;
            double tz = (sn * f + c * r) * sp;
            double n = Hypot(f, r);
            if (n > 1)
            {
                tx /= n;
                tz /= n;
            }
            double k = 1 - Math.Exp(-DroneConst.Response * dt);
            d.vx += (tx - d.vx) * k;
            d.vz += (tz - d.vz) * k;
            d.vy += (u * cl - d.vy) * k;
            d.x += d.vx * dt;
            d.z += d.vz * dt;
            d.y += d.vy * dt - wheel * DroneConst.WheelClimb;
            // bank into sideways motion (velocity across the view direction)
            double side = -d.vx * sn + d.vz * c;
            d.roll += (Clamp(-side * 0.012, -DroneConst.MaxRoll, DroneConst.MaxRoll) - d.roll) * k;
            Confine(d, w);
            d.speed = Hypot(d.vx, d.vy, d.vz);
        }

        /// <summary>Hover: bleed off any speed smoothly, then hold position.</summary>
        public static void Settle(DroneState d, double dt, IDroneWorld w)
        {
            double k = 1 - Math.Exp(-DroneConst.Response * 1.5 * dt);
            d.vx -= d.vx * k;
            d.vy -= d.vy * k;
            d.vz -= d.vz * k;
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            d.z += d.vz * dt;
            d.roll -= d.roll * k;
            Confine(d, w);
            d.speed = Hypot(d.vx, d.vy, d.vz);
        }

        /// <summary>Remember the drone's offset to the train front (route coordinates).</summary>
        public static void CaptureFollow(DroneState d, double trainS, IDroneWorld w)
        {
            d.hasFollow = true;
            d.followDs = d.s - trainS;
            d.followLat = d.lat;
            d.followH = d.y - w.RailY(d.s);
        }

        /// <summary>Follow: sit at the remembered offset from the train front; scale moves it nearer or farther.</summary>
        public static void FollowTrain(DroneState d, double trainS, double dt, IDroneWorld w, double scale = 1)
        {
            if (!d.hasFollow) CaptureFollow(d, trainS, w);
            if (scale != 1)
            {
                double sc = Clamp(scale, 0.5, 2);
                double reach = Hypot(d.followDs, d.followLat, d.followH);
                double next = Clamp(reach * sc, 8, 600);
                double f = next / Math.Max(reach, 0.001);
                d.followDs *= f;
                d.followLat *= f;
                d.followH *= f;
            }
            double s = Clamp(trainS + d.followDs, 0, w.Route.Length);
            RoutePoint(w.Route, s, d.followLat, out double qx, out double qz);
            double px = d.x, py = d.y, pz = d.z;
            d.x = qx;
            d.z = qz;
            d.y = w.RailY(s) + d.followH;
            d.s = s;
            Confine(d, w);
            if (dt > 0)
            {
                d.vx = (d.x - px) / dt;
                d.vy = (d.y - py) / dt;
                d.vz = (d.z - pz) / dt;
            }
            d.roll -= d.roll * (1 - Math.Exp(-3 * dt));
            d.speed = Hypot(d.vx, d.vy, d.vz);
        }

        /// <summary>Yaw/pitch that look from (x, y, z) to a world point.</summary>
        public static void AimAt(double x, double y, double z, double tx, double ty, double tz, out double yaw, out double pitch)
        {
            double dx = tx - x, dy = ty - y, dz = tz - z;
            yaw = Math.Atan2(dz, dx);
            pitch = Math.Atan2(dy, Hypot(dx, dz));
        }

        /// <summary>Turn smoothly towards a yaw/pitch (shortest way round).</summary>
        public static void TurnTowards(DroneState d, double yaw, double pitch, double k)
        {
            double dy = yaw - d.yaw;
            dy = Math.Atan2(Math.Sin(dy), Math.Cos(dy));
            d.yaw += dy * k;
            d.pitch += (pitch - d.pitch) * k;
        }

        // Math.hypot as V8 computes it: scaled by the largest magnitude, summed with Kahan compensation
        // (src/builtins/math.tq MathHypot), so the last bit matches the web.
        public static double Hypot(double a, double b) => Hypot3(a, b, 0, 2);
        public static double Hypot(double a, double b, double c) => Hypot3(a, b, c, 3);

        private static double Hypot3(double a, double b, double c, int n)
        {
            a = Math.Abs(a); b = Math.Abs(b); c = Math.Abs(c);
            if (double.IsInfinity(a) || double.IsInfinity(b) || double.IsInfinity(c)) return double.PositiveInfinity;
            if (double.IsNaN(a) || double.IsNaN(b) || double.IsNaN(c)) return double.NaN;
            double max = Math.Max(a, Math.Max(b, c));
            if (max == 0) return 0;
            double sum = 0, comp = 0;
            for (int i = 0; i < n; i++)
            {
                double v = (i == 0 ? a : i == 1 ? b : c) / max;
                double summand = v * v - comp;
                double prelim = sum + summand;
                comp = (prelim - sum) - summand;
                sum = prelim;
            }
            return Math.Sqrt(sum) * max;
        }
    }

    /// <summary>
    /// web createRoute(segments, {}, profile).sample in doubles: straights and arcs from x = z = heading = 0, and the
    /// vertical profile (RunGeometry.HeightAt, the same createProfile port the run loop uses).
    /// </summary>
    public sealed class DronePath : IDronePath
    {
        private readonly double[] startS, len, curv, x0, z0, h0;
        private readonly RunGeometry geo;
        public double Length { get; }

        /// <param name="turnLeft">per segment: arc to the left (web turn 'left'); ignored for straights (radius 0)</param>
        public DronePath(double[] lengths, double[] radii, bool[] turnLeft, double[] profileS, double[] profileZ)
        {
            int n = lengths.Length;
            startS = new double[n]; len = new double[n]; curv = new double[n];
            x0 = new double[n]; z0 = new double[n]; h0 = new double[n];
            double x = 0, z = 0, heading = 0, s = 0;
            for (int i = 0; i < n; i++)
            {
                double k = radii[i] > 0 ? (turnLeft[i] ? -1.0 : 1.0) / radii[i] : 0;
                startS[i] = s; len[i] = lengths[i]; curv[i] = k; x0[i] = x; z0[i] = z; h0[i] = heading;
                Point(i, lengths[i], out x, out z, out heading);
                s += lengths[i];
            }
            Length = s;
            geo = new RunGeometry(lengths, curv, profileS, profileZ);
        }

        private void Point(int i, double t, out double x, out double z, out double heading)
        {
            double k = curv[i];
            if (k == 0)
            {
                x = x0[i] + Math.Cos(h0[i]) * t;
                z = z0[i] + Math.Sin(h0[i]) * t;
                heading = h0[i];
            }
            else
            {
                double h = h0[i] + k * t;
                x = x0[i] + (Math.Sin(h) - Math.Sin(h0[i])) / k;
                z = z0[i] - (Math.Cos(h) - Math.Cos(h0[i])) / k;
                heading = h;
            }
        }

        public void Sample(double dist, ref PathSample p)
        {
            double d = Math.Min(Math.Max(dist, 0), Length);
            int i = startS.Length - 1;
            while (i > 0 && d < startS[i]) i--;
            Point(i, d - startS[i], out p.x, out p.z, out p.heading);
            p.lx = Math.Sin(p.heading);
            p.lz = -Math.Cos(p.heading);
            p.y = geo.HeightAt(d);
        }
    }
}
