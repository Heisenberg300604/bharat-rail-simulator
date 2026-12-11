// LegGenerator — build a playable route from corridor data + seed.
// Pure C#, deterministic, unit-tested. Output matches buildRoute from the web game.
// A corridor's stations, terrain biome, and speed limit are used to generate
// a condensed route with the right feel.

using System;
using System.Collections.Generic;
using BharatRailSim.Simulation;
using UnityEngine;

namespace BharatRailSim.Network
{
    public class GeneratedLeg
    {
        public string corridorId;
        public string fromHub;
        public string toHub;
        public float totalLength;        // metres
        public SegmentDef[] segments;
        public ProfilePoint[] profile;
        public SpeedLimit[] speedLimits;
        public GeneratedStation[] stations;
        public JourneyConfig journey;
        public SignalDef[] signals;
        public bool doubleLine;
        public string biome;
        public int seed;
    }

    public class GeneratedStation
    {
        public string id;
        public string code;
        public string name;
        public float platformStart;
        public float platformEnd;
        public string style;
    }

    public static class LegGenerator
    {
        private const float PlatformLength = 400f;
        private const float SignalSpacing = 1200f;
        private const float ApproachDistance = 1500f;
        private const float StopHoldSeconds = 3f;

        /// <summary>
        /// Generate a playable leg from a corridor definition.
        /// Deterministic: same seed = same route.
        /// </summary>
        public static GeneratedLeg Generate(NetworkCorridor corridor, int seed = 1)
        {
            var rand = Seeded(seed);
            float totalM = corridor.gameKm * 1000f;
            string[] stationCodes = corridor.stations ?? new[] { corridor.from, corridor.to };

            // ── Stations: evenly spaced along the route ──
            var stations = new List<GeneratedStation>();
            float stationSpacing = totalM / Mathf.Max(1, stationCodes.Length - 1);

            for (int i = 0; i < stationCodes.Length; i++)
            {
                float centre = i * stationSpacing;
                var hub = IndiaNetwork.GetHub(stationCodes[i]);
                stations.Add(new GeneratedStation
                {
                    id = stationCodes[i],
                    code = stationCodes[i],
                    name = hub?.name ?? stationCodes[i],
                    platformStart = centre - PlatformLength / 2f,
                    platformEnd = centre + PlatformLength / 2f,
                    style = hub?.style ?? "generic"
                });
            }

            // Clamp first and last station positions
            if (stations.Count > 0)
            {
                stations[0].platformStart = Mathf.Max(50f, stations[0].platformStart);
                stations[0].platformEnd = stations[0].platformStart + PlatformLength;
            }
            if (stations.Count > 1)
            {
                var last = stations[^1];
                last.platformEnd = Mathf.Min(totalM - 50f, last.platformEnd);
                last.platformStart = last.platformEnd - PlatformLength;
            }

            // ── Segments: mix of straights and gentle curves ──
            var segments = GenerateSegments(totalM, rand);

            // ── Profile: gentle undulations based on biome ──
            var profile = GenerateProfile(totalM, corridor.biome, rand);

            // ── Speed limits ──
            var limits = new List<SpeedLimit>();
            // Yard limits at stations
            foreach (var st in stations)
            {
                float yardFrom = Mathf.Max(0f, st.platformStart - 300f);
                float yardTo = Mathf.Min(totalM, st.platformEnd + 200f);
                limits.Add(new SpeedLimit
                {
                    from = yardFrom,
                    to = yardTo,
                    kmh = 30f
                });
            }
            // Line speed for the corridor
            limits.Insert(0, new SpeedLimit
            {
                from = 0f,
                to = totalM,
                kmh = corridor.speedLimit
            });

            // ── Signals: at regular intervals + near stations ──
            var signals = GenerateSignals(totalM, stations, corridor.line == "double");

            // ── Journey config ──
            var journeyStops = new List<JourneyStop>();
            // As web buildRoute: the origin is not a stop (stations.slice(1)), else its starter would wait
            // for a right-away that never comes; the stop marker is platformEnd - 25.
            for (int i = 1; i < stations.Count; i++)
            {
                bool isFinal = i == stations.Count - 1;
                float marker = stations[i].platformEnd - 25f;
                journeyStops.Add(new JourneyStop
                {
                    stationId = stations[i].id,
                    name = stations[i].name,
                    marker = marker,
                    halfLength = PlatformLength / 2f,
                    dwell = isFinal ? 0f : 20f + rand() * 10f,
                    final = isFinal
                });
            }

            var journey = new JourneyConfig
            {
                startDistance = stations[0].platformEnd - 30f, // web buildRoute: origin.platformEnd - 30
                stopMarker = stations[^1].platformEnd - 25f,
                stopZoneHalfLength = PlatformLength / 2f,
                approachDistance = ApproachDistance,
                stopHoldSeconds = StopHoldSeconds,
                destinationId = stations[^1].id,
                stops = journeyStops.ToArray()
            };

            return new GeneratedLeg
            {
                corridorId = $"{corridor.from}-{corridor.to}",
                fromHub = corridor.from,
                toHub = corridor.to,
                totalLength = totalM,
                segments = segments,
                profile = profile,
                speedLimits = limits.ToArray(),
                stations = stations.ToArray(),
                journey = journey,
                signals = signals,
                doubleLine = corridor.line == "double",
                biome = corridor.biome,
                seed = seed
            };
        }

        private static SegmentDef[] GenerateSegments(float totalM, Func<float> rand)
        {
            var segs = new List<SegmentDef>();
            float remaining = totalM;

            while (remaining > 100f)
            {
                bool curve = rand() < 0.3f && remaining > 800f;
                if (curve)
                {
                    float arcLen = 300f + rand() * 500f;
                    arcLen = Mathf.Min(arcLen, remaining - 100f);
                    float radius = 800f + rand() * 2000f;
                    bool left = rand() < 0.5f;
                    segs.Add(new SegmentDef { type = SegmentDef.SegType.Arc, length = arcLen, radius = radius, turnLeft = left });
                    remaining -= arcLen;
                }
                else
                {
                    float straightLen = 500f + rand() * 1500f;
                    straightLen = Mathf.Min(straightLen, remaining);
                    segs.Add(new SegmentDef { type = SegmentDef.SegType.Straight, length = straightLen });
                    remaining -= straightLen;
                }
            }

            if (remaining > 0f)
                segs.Add(new SegmentDef { type = SegmentDef.SegType.Straight, length = remaining });

            return segs.ToArray();
        }

        private static ProfilePoint[] GenerateProfile(float totalM, string biome, Func<float> rand)
        {
            float maxGrade = biome switch
            {
                "ghat" or "bhor-ghat" or "konkan" => 25f,
                "hills" or "deccan" => 15f,
                _ => 8f
            };

            var points = new List<ProfilePoint>();
            float h = 0f;
            float step = 500f;

            for (float s = 0; s <= totalM; s += step)
            {
                float grade = (rand() - 0.5f) * 2f * maxGrade;
                points.Add(new ProfilePoint { s = s, z = h });
                h += grade / 1000f * step;
            }

            return points.ToArray();
        }

        private static SignalDef[] GenerateSignals(float totalM, List<GeneratedStation> stations,
            bool doubleLine)
        {
            var signals = new List<SignalDef>();
            int id = 0;

            // Up direction signals at regular spacing
            for (float s = SignalSpacing; s < totalM - 200f; s += SignalSpacing)
            {
                bool nearStation = false;
                foreach (var st in stations)
                    if (Mathf.Abs(s - (st.platformStart + st.platformEnd) / 2f) < 600f)
                    { nearStation = true; break; }

                if (!nearStation)
                    signals.Add(new SignalDef { s = s, lat = -4f });
            }

            // Station signals: home, distant, starter
            foreach (var st in stations)
            {
                // Distant
                signals.Add(new SignalDef { s = st.platformStart - 1500f, lat = -4f });
                // Home
                signals.Add(new SignalDef { s = st.platformStart - 300f, lat = -4f });
                // Starter
                signals.Add(new SignalDef { s = st.platformEnd + 50f, lat = -4f });
            }

            // Down direction signals (if double line)
            if (doubleLine)
            {
                for (float s = totalM - SignalSpacing; s > 200f; s -= SignalSpacing)
                    signals.Add(new SignalDef { s = s, lat = 4f, rev = true });
            }

            return signals.ToArray();
        }

        private static Func<float> Seeded(int seed)
        {
            // Same PRNG as signalling.js
            uint a = (uint)seed;
            return () =>
            {
                a = (a + 0x6d2b79f5);
                uint t = a;
                t = (uint)((long)(t ^ (t >> 15)) * (long)(t | 1));
                t ^= (uint)((long)(t + (long)((long)(t ^ (t >> 7)) * (long)(t | 61))));
                return ((t ^ (t >> 14))) / 4294967296f;
            };
        }
    }
}
