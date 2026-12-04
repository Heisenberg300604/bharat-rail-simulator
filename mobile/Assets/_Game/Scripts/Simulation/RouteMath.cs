// Route geometry — C# port of web/src/game/simulation/routeMath.js
// Pure math: no Unity imports except Mathf. Testable without a scene.
//
// The route lies on the ground plane (x, z). "heading" h is the direction of
// travel: direction vector = (cos h, sin h) in (x, z).
// Any point on the route is identified by s = distance along the track.

using System;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    // ───────────────────── Data structures ─────────────────────

    public struct ProfilePoint
    {
        public float s;
        public float z; // elevation in metres
    }

    public struct SegmentDef
    {
        public enum SegType { Straight, Arc }
        public SegType type;
        public float length;
        public float radius; // arc only
        public bool turnLeft; // arc only
    }

    public struct RouteStart
    {
        public float x;
        public float z;
        public float heading;
    }

    public struct SampleResult
    {
        public float x;
        public float z;
        public float y; // elevation
        public float heading;
        public float lx; // lateral left vector x
        public float lz; // lateral left vector z
    }

    public struct VehiclePoseResult
    {
        public float x;
        public float z;
        public float y;
        public float heading;
        public float yaw;
        public float pitch;
    }

    public struct FormationVehicle
    {
        public enum Kind { Locomotive, Coach }
        public Kind kind;
        public int index;
        public float length;
        public float bogieSpacing;
        public float centerOffset;
    }

    public struct FormationResult
    {
        public FormationVehicle[] vehicles;
        public float totalLength;
    }

    // ───────────────────── Segment (internal) ─────────────────────

    internal struct Segment
    {
        public float length;
        public float curvature; // 1/radius, signed
        public float startS;
        public float x0, z0, h0;
    }

    // ───────────────────── Vertical profile ─────────────────────

    public class VerticalProfile
    {
        private readonly ProfilePoint[] pts;
        private readonly float[] grades;
        private readonly float[] curves;

        public VerticalProfile(ProfilePoint[] points, float maxCurve = 240f)
        {
            if (points == null || points.Length == 0)
            {
                pts = Array.Empty<ProfilePoint>();
                grades = Array.Empty<float>();
                curves = Array.Empty<float>();
                return;
            }

            pts = (ProfilePoint[])points.Clone();
            Array.Sort(pts, (a, b) => a.s.CompareTo(b.s));

            int n = pts.Length;
            if (n < 2)
            {
                grades = Array.Empty<float>();
                curves = new float[n];
                return;
            }

            grades = new float[n - 1];
            for (int i = 0; i < n - 1; i++)
            {
                float ds = Mathf.Max(1e-6f, pts[i + 1].s - pts[i].s);
                grades[i] = (pts[i + 1].z - pts[i].z) / ds;
            }

            curves = new float[n];
            for (int i = 1; i < n - 1; i++)
            {
                float half1 = 0.45f * (pts[i].s - pts[i - 1].s);
                float half2 = 0.45f * (pts[i + 1].s - pts[i].s);
                curves[i] = Mathf.Min(maxCurve, Mathf.Min(half1, half2));
            }
        }

        private int Span(float s)
        {
            int i = 0;
            while (i < pts.Length - 2 && s >= pts[i + 1].s) i++;
            return i;
        }

        public float HeightAt(float s)
        {
            int n = pts.Length;
            if (n == 0) return 0f;
            if (n == 1) return pts[0].z;
            if (s <= pts[0].s) return pts[0].z;
            if (s >= pts[n - 1].s) return pts[n - 1].z;

            // Inside a vertical curve?
            for (int k = 1; k < n - 1; k++)
            {
                float L = curves[k];
                if (L > 0f && Mathf.Abs(s - pts[k].s) < L / 2f)
                {
                    float g1 = grades[k - 1];
                    float g2 = grades[k];
                    float x = s - pts[k].s;
                    float xPlusHalfL = x + L / 2f;
                    return pts[k].z + g1 * x + (g2 - g1) * xPlusHalfL * xPlusHalfL / (2f * L);
                }
            }

            int idx = Span(s);
            return pts[idx].z + grades[idx] * (s - pts[idx].s);
        }

        public float GradeAt(float s)
        {
            int n = pts.Length;
            if (n < 2) return 0f;
            if (s <= pts[0].s || s >= pts[n - 1].s) return 0f;

            for (int k = 1; k < n - 1; k++)
            {
                float L = curves[k];
                if (L > 0f && Mathf.Abs(s - pts[k].s) < L / 2f)
                {
                    float g1 = grades[k - 1];
                    float g2 = grades[k];
                    return g1 + (g2 - g1) * (s - pts[k].s + L / 2f) / L;
                }
            }

            return grades[Span(s)];
        }
    }

    // ───────────────────── Route ─────────────────────

    public class Route
    {
        public readonly Segment[] segments;
        public readonly float length;
        private readonly VerticalProfile profile;

        // Reusable scratch for vehiclePose
        private SampleResult tmpFront;
        private SampleResult tmpRear;

        public Route(SegmentDef[] segmentDefs, RouteStart start, ProfilePoint[] profilePoints)
        {
            float x = start.x;
            float z = start.z;
            float heading = start.heading;
            float s = 0f;

            segments = new Segment[segmentDefs.Length];

            for (int i = 0; i < segmentDefs.Length; i++)
            {
                var def = segmentDefs[i];
                if (def.length <= 0f)
                    throw new ArgumentException("Route segment needs a positive length");

                float curvature = 0f;
                if (def.type == SegmentDef.SegType.Arc)
                {
                    if (def.radius <= 0f)
                        throw new ArgumentException("Arc segment needs a positive radius");
                    curvature = (def.turnLeft ? -1f : 1f) / def.radius;
                }

                segments[i] = new Segment
                {
                    length = def.length,
                    curvature = curvature,
                    startS = s,
                    x0 = x,
                    z0 = z,
                    h0 = heading
                };

                PointOnSegment(ref segments[i], def.length, out float ex, out float ez, out float eh);
                x = ex;
                z = ez;
                heading = eh;
                s += def.length;
            }

            length = s;
            profile = new VerticalProfile(profilePoints);
        }

        private int FindSegment(float dist)
        {
            for (int i = segments.Length - 1; i >= 0; i--)
            {
                if (dist >= segments[i].startS) return i;
            }
            return 0;
        }

        /// <summary>
        /// Position and heading at distance s along the route.
        /// </summary>
        public SampleResult Sample(float dist)
        {
            float d = Mathf.Clamp(dist, 0f, length);
            int idx = FindSegment(d);
            ref Segment seg = ref segments[idx];
            PointOnSegment(ref seg, d - seg.startS, out float px, out float pz, out float ph);

            return new SampleResult
            {
                x = px,
                z = pz,
                y = profile.HeightAt(d),
                heading = ph,
                lx = Mathf.Sin(ph),
                lz = -Mathf.Cos(ph)
            };
        }

        /// <summary>Signed curvature (1/radius) at distance s; 0 on straights.</summary>
        public float CurvatureAt(float dist)
        {
            int idx = FindSegment(Mathf.Clamp(dist, 0f, length));
            return segments[idx].curvature;
        }

        /// <summary>Track elevation (m) at distance s.</summary>
        public float HeightAt(float dist) => profile.HeightAt(Mathf.Clamp(dist, 0f, length));

        /// <summary>Gradient (rise per metre) at distance s.</summary>
        public float GradeAt(float dist) => profile.GradeAt(Mathf.Clamp(dist, 0f, length));

        /// <summary>
        /// Vehicle pose: body sits between two bogies (chord on a curve).
        /// </summary>
        public VehiclePoseResult VehiclePose(float centerS, float bogieSpacing)
        {
            tmpFront = Sample(centerS + bogieSpacing / 2f);
            tmpRear = Sample(centerS - bogieSpacing / 2f);

            float heading = Mathf.Atan2(tmpFront.z - tmpRear.z, tmpFront.x - tmpRear.x);
            float yf = tmpFront.y;
            float yr = tmpRear.y;

            return new VehiclePoseResult
            {
                x = (tmpFront.x + tmpRear.x) / 2f,
                z = (tmpFront.z + tmpRear.z) / 2f,
                y = (yf + yr) / 2f,
                heading = heading,
                yaw = -heading,
                pitch = Mathf.Atan2(yf - yr, Mathf.Max(1e-6f, bogieSpacing))
            };
        }

        // ───────── Static helpers ─────────

        private static void PointOnSegment(ref Segment seg, float t,
            out float x, out float z, out float heading)
        {
            float k = seg.curvature;
            if (k == 0f)
            {
                x = seg.x0 + Mathf.Cos(seg.h0) * t;
                z = seg.z0 + Mathf.Sin(seg.h0) * t;
                heading = seg.h0;
            }
            else
            {
                float h = seg.h0 + k * t;
                x = seg.x0 + (Mathf.Sin(h) - Mathf.Sin(seg.h0)) / k;
                z = seg.z0 - (Mathf.Cos(h) - Mathf.Cos(seg.h0)) / k;
                heading = h;
            }
        }
    }

    // ───────────────────── Formation ─────────────────────

    public static class Formation
    {
        public struct LocoSpec
        {
            public float length;
            public float bogieSpacing;
        }

        public struct CoachSpec
        {
            public float length;
            public float bogieSpacing;
        }

        /// <summary>
        /// Compute centre offsets (distance behind locomotive front) for each vehicle.
        /// </summary>
        public static FormationResult Compute(LocoSpec loco, CoachSpec coach,
            int coachCount, float couplingGap)
        {
            var vehicles = new FormationVehicle[1 + coachCount];
            float back = 0f;

            vehicles[0] = new FormationVehicle
            {
                kind = FormationVehicle.Kind.Locomotive,
                index = 0,
                length = loco.length,
                bogieSpacing = loco.bogieSpacing,
                centerOffset = loco.length / 2f
            };
            back = loco.length;

            for (int i = 0; i < coachCount; i++)
            {
                back += couplingGap;
                vehicles[1 + i] = new FormationVehicle
                {
                    kind = FormationVehicle.Kind.Coach,
                    index = i,
                    length = coach.length,
                    bogieSpacing = coach.bogieSpacing,
                    centerOffset = back + coach.length / 2f
                };
                back += coach.length;
            }

            return new FormationResult { vehicles = vehicles, totalLength = back };
        }
    }
}
