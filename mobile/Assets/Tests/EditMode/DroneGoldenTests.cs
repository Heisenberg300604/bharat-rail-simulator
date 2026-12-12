// DroneGoldenTests - Cameras/Drone.cs (the C# port of web components/Cameras/drone.js) against the numbers the web
// code produced (TestData/drone.json, written by web/scripts/golden/drone.mjs: every expected value is computed by
// running drone.js and routeMath.js createRoute, never typed).
//
//   constants        DRONE limits and rates
//   route samples    the double route (DronePath) = createRoute.sample on straights, both-hand arcs, a profile
//   projections      projectToRoute / routePoint
//   confines         confine from points below ground, over the track, above the ceiling, outside the corridor
//   runs             scripted fly / settle / captureFollow / followTrain / aimAt+turnTowards phases, replayed step by
//                    step; the state after every checked step must match (positions to 1e-6 m, angles to 1e-9)
//   aims, modes      aimAt, turnTowards, nextDroneMode and the labels

using System;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Cameras;

namespace BharatRailSim.Tests
{
    [Serializable] public class DgConstants { public double speed, boost, climb, boostClimb, response, maxHeight, minClearance, trackHalfWidth, trackClearance, maxLat, latMargin, wheelClimb, maxRoll; }
    [Serializable] public class DgGround { public double drop, amp, wave, ramp; }
    [Serializable] public class DgCorridor { public double left, swing, wave, right; }
    [Serializable] public class DgSegment { public string type, turn; public double length, radius; }
    [Serializable] public class DgProfile { public double s, z; }
    [Serializable] public class DgSample { public double s, x, z, y, heading, lx, lz; }
    [Serializable] public class DgRoutePoint { public double s, lat, x, z; }
    [Serializable] public class DgProjection { public double x, z, guess, s, lat; }
    [Serializable]
    public class DgState
    {
        public double x, y, z, vx, vy, vz, yaw, pitch, roll, s, lat, height, speed;
        public bool hasFollow;
        public double fds, flat, fh;
    }
    [Serializable] public class DgConfine { public DgState before, after; }
    [Serializable] public class DgRun { public string name; public double trainS; public DgState start; }
    [Serializable]
    public class DgPhase
    {
        public int run, index, n;
        public string op;
        public double dt, wheel, trainSpeed, scale, tx, ty, tz, k;
        public bool fwd, back, left, right, up, down, boost;
    }
    [Serializable] public class DgCheck { public int phase, i; public double trainS; public DgState after; }
    [Serializable] public class DgAim { public double dx, dy, dz, tx, ty, tz, yaw0, pitch0, k, aimYaw, aimPitch, yaw, pitch; }
    [Serializable] public class DgMode { public string mode, next, label; }
    [Serializable]
    public class DgFile
    {
        public DgConstants constants;
        public double railTop;
        public DgGround ground;
        public DgCorridor corridor;
        public DgSegment[] segments;
        public DgProfile[] profile;
        public double routeLength;
        public DgSample[] samples;
        public DgRoutePoint[] routePoints;
        public DgProjection[] projections;
        public DgConfine[] confines;
        public DgRun[] runs;
        public DgPhase[] phases;
        public DgCheck[] checks;
        public DgAim[] aims;
        public DgMode[] modes;
    }

    /// <summary>The script's test world: groundY / corridorLimit / railY rebuilt from its numbers.</summary>
    internal sealed class DgWorld : IDroneWorld
    {
        private readonly DronePath path;
        private readonly DgFile f;
        public DgWorld(DgFile f, DronePath path) { this.f = f; this.path = path; }
        public IDronePath Route => path;
        public double GroundY(double s, double lat)
        {
            var g = f.ground;
            return Height(s) - g.drop + g.amp * Math.Sin(s / g.wave) * Math.Min(1, Math.Abs(lat) / g.ramp);
        }
        public double CorridorLimit(double s, int side) => side > 0 ? f.corridor.left + f.corridor.swing * Math.Sin(s / f.corridor.wave) : f.corridor.right;
        public double RailY(double s) => f.railTop + Height(s);
        private double Height(double s)
        {
            var p = new PathSample();
            path.Sample(s, ref p);
            return p.y;
        }
    }

    public class DroneGoldenTests
    {
        private static DgFile file;
        private static DronePath path;
        private static DgWorld world;

        private static DgFile Data()
        {
            if (file != null) return file;
            string p = Path.Combine(Application.dataPath, "Tests/EditMode/TestData/drone.json");
            file = JsonUtility.FromJson<DgFile>(File.ReadAllText(p));
            int n = file.segments.Length;
            var len = new double[n];
            var rad = new double[n];
            var left = new bool[n];
            for (int i = 0; i < n; i++)
            {
                len[i] = file.segments[i].length;
                rad[i] = file.segments[i].type == "arc" ? file.segments[i].radius : 0;
                left[i] = file.segments[i].turn == "left";
            }
            var ps = new double[file.profile.Length];
            var pz = new double[file.profile.Length];
            for (int i = 0; i < ps.Length; i++) { ps[i] = file.profile[i].s; pz[i] = file.profile[i].z; }
            path = new DronePath(len, rad, left, ps, pz);
            world = new DgWorld(file, path);
            return file;
        }

        private const double Pos = 1e-6, Ang = 1e-9;

        private static void Near(double exp, double got, double tol, string what)
        {
            double t = tol * Math.Max(1, Math.Abs(exp));
            if (!(Math.Abs(exp - got) <= t)) Assert.Fail($"{what}: expected {exp:R}, got {got:R} (diff {got - exp:E3})");
        }

        private static DroneState FromJson(DgState s) => new DroneState
        {
            x = s.x, y = s.y, z = s.z, vx = s.vx, vy = s.vy, vz = s.vz, yaw = s.yaw, pitch = s.pitch, roll = s.roll,
            s = s.s, lat = s.lat, height = s.height, speed = s.speed,
            hasFollow = s.hasFollow, followDs = s.fds, followLat = s.flat, followH = s.fh,
        };

        private static void Compare(DgState e, DroneState g, string at)
        {
            Near(e.x, g.x, Pos, at + " x"); Near(e.y, g.y, Pos, at + " y"); Near(e.z, g.z, Pos, at + " z");
            Near(e.vx, g.vx, Pos, at + " vx"); Near(e.vy, g.vy, Pos, at + " vy"); Near(e.vz, g.vz, Pos, at + " vz");
            Near(e.yaw, g.yaw, Ang, at + " yaw"); Near(e.pitch, g.pitch, Ang, at + " pitch"); Near(e.roll, g.roll, Ang, at + " roll");
            Near(e.s, g.s, Pos, at + " s"); Near(e.lat, g.lat, Pos, at + " lat");
            Near(e.height, g.height, Pos, at + " height"); Near(e.speed, g.speed, Pos, at + " speed");
            Assert.AreEqual(e.hasFollow, g.hasFollow, at + " hasFollow");
            Near(e.fds, g.followDs, Pos, at + " follow ds"); Near(e.flat, g.followLat, Pos, at + " follow lat"); Near(e.fh, g.followH, Pos, at + " follow h");
        }

        [Test]
        public void Constants_MatchWeb()
        {
            var c = Data().constants;
            Assert.AreEqual(c.speed, DroneConst.Speed); Assert.AreEqual(c.boost, DroneConst.Boost);
            Assert.AreEqual(c.climb, DroneConst.Climb); Assert.AreEqual(c.boostClimb, DroneConst.BoostClimb);
            Assert.AreEqual(c.response, DroneConst.Response); Assert.AreEqual(c.maxHeight, DroneConst.MaxHeight);
            Assert.AreEqual(c.minClearance, DroneConst.MinClearance); Assert.AreEqual(c.trackHalfWidth, DroneConst.TrackHalfWidth);
            Assert.AreEqual(c.trackClearance, DroneConst.TrackClearance); Assert.AreEqual(c.maxLat, DroneConst.MaxLat);
            Assert.AreEqual(c.latMargin, DroneConst.LatMargin); Assert.AreEqual(c.wheelClimb, DroneConst.WheelClimb);
            Assert.AreEqual(c.maxRoll, DroneConst.MaxRoll);
        }

        [Test]
        public void RouteSamples_MatchCreateRoute()
        {
            var f = Data();
            Near(f.routeLength, path.Length, 1e-12, "route length");
            var p = new PathSample();
            foreach (var e in f.samples)
            {
                path.Sample(e.s, ref p);
                string at = $"sample s={e.s}";
                Near(e.x, p.x, 1e-9, at + " x"); Near(e.z, p.z, 1e-9, at + " z"); Near(e.y, p.y, 1e-9, at + " y");
                Near(e.heading, p.heading, 1e-12, at + " heading"); Near(e.lx, p.lx, 1e-12, at + " lx"); Near(e.lz, p.lz, 1e-12, at + " lz");
            }
        }

        [Test]
        public void ProjectToRoute_And_RoutePoint_MatchWeb()
        {
            var f = Data();
            foreach (var e in f.routePoints)
            {
                Drone.RoutePoint(path, e.s, e.lat, out double x, out double z);
                Near(e.x, x, 1e-9, $"routePoint {e.s:0.0}/{e.lat:0.0} x");
                Near(e.z, z, 1e-9, $"routePoint {e.s:0.0}/{e.lat:0.0} z");
            }
            foreach (var e in f.projections)
            {
                Drone.ProjectToRoute(path, e.x, e.z, e.guess, out double s, out double lat);
                Near(e.s, s, 1e-9, $"project ({e.x:0.0}, {e.z:0.0}) s");
                Near(e.lat, lat, 1e-9, $"project ({e.x:0.0}, {e.z:0.0}) lat");
            }
        }

        [Test]
        public void Confine_MatchesWeb()
        {
            var f = Data();
            for (int i = 0; i < f.confines.Length; i++)
            {
                var d = FromJson(f.confines[i].before);
                Drone.Confine(d, world);
                Compare(f.confines[i].after, d, $"confine {i}");
            }
        }

        [Test]
        public void ScriptedRuns_MatchWeb_StepByStep()
        {
            var f = Data();
            int checkIdx = 0, checkedStates = 0;
            for (int r = 0; r < f.runs.Length; r++)
            {
                var run = f.runs[r];
                var d = FromJson(run.start);
                double trainS = run.trainS;
                foreach (var ph in f.phases)
                {
                    if (ph.run != r) continue;
                    var input = new DroneInput
                    {
                        fwd = ph.fwd, back = ph.back, left = ph.left, right = ph.right, up = ph.up, down = ph.down,
                        boost = ph.boost, wheel = ph.wheel,
                    };
                    for (int i = 0; i < ph.n; i++)
                    {
                        switch (ph.op)
                        {
                            case "fly": Drone.Fly(d, input, ph.dt, world); break;
                            case "settle": Drone.Settle(d, ph.dt, world); break;
                            case "capture": Drone.CaptureFollow(d, trainS, world); break;
                            case "follow":
                                trainS += ph.trainSpeed * ph.dt;
                                Drone.FollowTrain(d, trainS, ph.dt, world, ph.scale);
                                break;
                            case "turn":
                                Drone.AimAt(d.x, d.y, d.z, ph.tx, ph.ty, ph.tz, out double ay, out double ap);
                                Drone.TurnTowards(d, ay, ap, ph.k);
                                break;
                            default: Assert.Fail("unknown op " + ph.op); break;
                        }
                        while (checkIdx < f.checks.Length && f.checks[checkIdx].phase == ph.index && f.checks[checkIdx].i == i)
                        {
                            var c = f.checks[checkIdx++];
                            string at = $"run '{run.name}' phase {ph.index} ({ph.op}) step {i}";
                            Near(c.trainS, trainS, 1e-9, at + " trainS");
                            Compare(c.after, d, at);
                            checkedStates++;
                        }
                    }
                }
            }
            Assert.AreEqual(f.checks.Length, checkIdx, "every recorded state was checked");
            Assert.Greater(checkedStates, 500);
        }

        [Test]
        public void AimTurnAndModes_MatchWeb()
        {
            var f = Data();
            foreach (var a in f.aims)
            {
                Drone.AimAt(a.dx, a.dy, a.dz, a.tx, a.ty, a.tz, out double yaw, out double pitch);
                Near(a.aimYaw, yaw, 1e-12, "aimAt yaw");
                Near(a.aimPitch, pitch, 1e-12, "aimAt pitch");
                var d = new DroneState { x = a.dx, y = a.dy, z = a.dz, yaw = a.yaw0, pitch = a.pitch0 };
                Drone.TurnTowards(d, yaw, pitch, a.k);
                Near(a.yaw, d.yaw, 1e-12, "turnTowards yaw");
                Near(a.pitch, d.pitch, 1e-12, "turnTowards pitch");
            }
            Assert.AreEqual(f.modes.Length, Drone.Modes.Length);
            for (int i = 0; i < f.modes.Length; i++)
            {
                var m = Drone.Modes[i];
                Assert.AreEqual(f.modes[i].mode, m.ToString().ToLowerInvariant());
                Assert.AreEqual(f.modes[i].next, Drone.NextMode(m).ToString().ToLowerInvariant());
                Assert.AreEqual(f.modes[i].label, Drone.Label(m));
            }
        }
    }
}
