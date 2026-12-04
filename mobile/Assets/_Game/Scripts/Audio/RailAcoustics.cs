// RailAcoustics — C# port of web/src/game/audio/railAcoustics.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// Where the rail joints are and where every axle of the train is.
// The "dhak-dhak" is not a loop — it is every wheelset hitting every joint,
// scheduled sample-accurately by the audio engine.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.Audio
{
    [Serializable]
    public class RailJointConfig
    {
        public float spacing = 13f;
        public LwrStretch[] lwr;
        public float lwrSpacing = 260f;
        public float[][] turnouts; // [heel, frog] pairs
        public float[] levelCrossings;
        public float[][] bridges; // [from, to] pairs
    }

    [Serializable]
    public class LwrStretch
    {
        public float from;
        public float to;
    }

    public struct SpecialJoint
    {
        public float s;
        public string kind; // "heel", "frog", "lc"
    }

    public struct JointResult
    {
        public float s;
        public string kind; // "joint", "heel", "frog", "lc"
    }

    public struct TrainAxle
    {
        public float offset;        // distance behind loco front
        public int vehicle;          // 0 = loco, 1+ = coaches
        public int bogie;            // 0 = front, 1 = rear
        public int axle;             // axle index on bogie
        public string kind;          // "loco" or "coach"
        public float vehicleCenter;
    }

    public struct InverterToneResult
    {
        public float freq;
        public int pulses;
        public float motorHz;
    }

    public static class RailAcoustics
    {
        public const float SpeedOfSound = 343f; // m/s at 20 C

        public static SpecialJoint[] GetSpecialJoints(RailJointConfig cfg)
        {
            if (cfg == null) return Array.Empty<SpecialJoint>();
            var list = new List<SpecialJoint>();
            if (cfg.turnouts != null)
            {
                foreach (var t in cfg.turnouts)
                {
                    if (t.Length >= 2)
                    {
                        list.Add(new SpecialJoint { s = t[0], kind = "heel" });
                        list.Add(new SpecialJoint { s = t[1], kind = "frog" });
                    }
                }
            }
            if (cfg.levelCrossings != null)
            {
                foreach (float lc in cfg.levelCrossings)
                {
                    list.Add(new SpecialJoint { s = lc - 4f, kind = "lc" });
                    list.Add(new SpecialJoint { s = lc + 4f, kind = "lc" });
                }
            }
            list.Sort((a, b) => a.s.CompareTo(b.s));
            return list.ToArray();
        }

        private static LwrStretch LwrAt(float s, RailJointConfig cfg)
        {
            if (cfg.lwr == null) return null;
            foreach (var r in cfg.lwr)
                if (s >= r.from && s < r.to) return r;
            return null;
        }

        public static JointResult NextJoint(float s, int dir, RailJointConfig cfg,
            SpecialJoint[] specials = null)
        {
            specials ??= GetSpecialJoints(cfg);
            const float eps = 1e-6f;

            var r = LwrAt(s, cfg);
            float sp = r != null ? cfg.lwrSpacing : cfg.spacing;
            float anchor = r != null ? r.from : 0f;

            float grid;
            if (dir > 0)
                grid = anchor + (Mathf.Floor((s - anchor) / sp + eps) + 1f) * sp;
            else
                grid = anchor + (Mathf.Ceil((s - anchor) / sp - eps) - 1f) * sp;

            // Don't skip over LWR edges
            if (cfg.lwr != null)
            {
                foreach (var lr in cfg.lwr)
                {
                    if (dir > 0 && s < lr.from && grid > lr.from) grid = lr.from;
                    if (dir > 0 && r == lr && grid > lr.to)
                        grid = Mathf.Ceil(lr.to / cfg.spacing) * cfg.spacing;
                    if (dir < 0 && s > lr.to && grid < lr.to) grid = lr.to;
                    if (dir < 0 && r == lr && grid < lr.from)
                        grid = Mathf.Floor(lr.from / cfg.spacing) * cfg.spacing;
                }
            }

            var best = new JointResult { s = grid, kind = "joint" };
            foreach (var j in specials)
            {
                if (dir > 0 && j.s > s + eps && j.s < best.s)
                    best = new JointResult { s = j.s, kind = j.kind };
                if (dir < 0 && j.s < s - eps && j.s > best.s)
                    best = new JointResult { s = j.s, kind = j.kind };
            }
            return best;
        }

        /// <summary>
        /// Every axle of the player's train as a distance behind the locomotive front.
        /// </summary>
        public static TrainAxle[] GetTrainAxles(float locoLength, float locoBogieSpacing,
            float[] locoAxleOffsets, float coachLength, float coachBogieSpacing,
            float[] coachAxleOffsets, float coachGap, int coachCount)
        {
            var axles = new List<TrainAxle>();

            void AddVehicle(int vehicle, float center, float bogieSpacing, float[] offs, string kind)
            {
                for (int bogie = 0; bogie < 2; bogie++)
                {
                    float sign = bogie == 0 ? 1f : -1f;
                    float bogieCenter = center - (sign * bogieSpacing) / 2f;
                    // Sort axle offsets descending (front-most first)
                    var sorted = new float[offs.Length];
                    Array.Copy(offs, sorted, offs.Length);
                    Array.Sort(sorted);
                    Array.Reverse(sorted);

                    for (int a = 0; a < sorted.Length; a++)
                    {
                        axles.Add(new TrainAxle
                        {
                            offset = bogieCenter - sorted[a],
                            vehicle = vehicle,
                            bogie = bogie,
                            axle = a,
                            kind = kind,
                            vehicleCenter = center
                        });
                    }
                }
            }

            AddVehicle(0, locoLength / 2f, locoBogieSpacing, locoAxleOffsets, "loco");

            float back = locoLength;
            for (int i = 0; i < coachCount; i++)
            {
                back += coachGap;
                AddVehicle(i + 1, back + coachLength / 2f, coachBogieSpacing, coachAxleOffsets, "coach");
                back += coachLength;
            }

            axles.Sort((a, b) => a.offset.CompareTo(b.offset));
            return axles.ToArray();
        }

        /// <summary>
        /// Seconds until an axle at axleS reaches jointS. Infinity when stopped or behind.
        /// </summary>
        public static float TimeToJoint(float axleS, float jointS, float v, int dir)
        {
            if (v <= 0.05f) return float.PositiveInfinity;
            float d = (jointS - axleS) * dir;
            return d < 0f ? float.PositiveInfinity : d / v;
        }

        /// <summary>
        /// WAP-7 traction converter tone. The three-phase drive switches its pulse
        /// pattern as the motor frequency rises — the "singing" of Indian locos.
        /// </summary>
        public static InverterToneResult InverterTone(float v)
        {
            float motorHz = 2.2f + v * 3.1f;
            int[][] modes = {
                new[] { 0, 27 },
                new[] { 12, 21 },
                new[] { 22, 15 },
                new[] { 36, 9 },
                new[] { 56, 5 },
                new[] { 80, 3 }
            };
            int pulses = 1;
            foreach (var m in modes)
                if (motorHz >= m[0]) pulses = m[1];
            return new InverterToneResult
            {
                freq = motorHz * pulses,
                pulses = pulses,
                motorHz = motorHz
            };
        }

        /// <summary>
        /// Equal-power weights for speed bands (log-speed interpolation).
        /// </summary>
        public static float[] BandWeights(float[] bandSpeeds, float kmh)
        {
            var w = new float[bandSpeeds.Length];
            if (bandSpeeds.Length == 1)
            {
                w[0] = 1f;
                return w;
            }
            if (kmh <= bandSpeeds[0])
            {
                w[0] = 1f;
                return w;
            }
            if (kmh >= bandSpeeds[^1])
            {
                w[^1] = 1f;
                return w;
            }
            for (int i = 0; i < bandSpeeds.Length - 1; i++)
            {
                float a = bandSpeeds[i];
                float b = bandSpeeds[i + 1];
                if (kmh >= a && kmh <= b)
                {
                    float t = b > a
                        ? (Mathf.Log(kmh) - Mathf.Log(a)) / (Mathf.Log(b) - Mathf.Log(a))
                        : 1f;
                    w[i] = Mathf.Cos(t * Mathf.PI / 2f);
                    w[i + 1] = Mathf.Sin(t * Mathf.PI / 2f);
                }
            }
            return w;
        }

        /// <summary>
        /// Doppler pitch factor for a moving source and listener.
        /// </summary>
        public static float DopplerFactor(Vector2 srcPos, Vector2 srcVel,
            Vector2 lisPos, Vector2 lisVel, float c = SpeedOfSound)
        {
            float dx = lisPos.x - srcPos.x;
            float dy = lisPos.y - srcPos.y;
            float d = Mathf.Sqrt(dx * dx + dy * dy);
            if (d < 1e-6f) return 1f;
            float ux = dx / d;
            float uy = dy / d;
            float vs = srcVel.x * ux + srcVel.y * uy;
            float vl = -(lisVel.x * ux + lisVel.y * uy);
            float f = (c + vl) / (c - Mathf.Min(vs, c * 0.9f));
            return Mathf.Clamp(f, 0.5f, 2f);
        }

        /// <summary>
        /// Nearest point on a train [sMin, sMax] to a listener at s.
        /// </summary>
        public static float NearestOnSpan(float s, float sMin, float sMax)
        {
            return Mathf.Clamp(s, sMin, sMax);
        }
    }
}
