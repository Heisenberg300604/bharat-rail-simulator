// Journey manager — C# port of web/src/game/simulation/journeyManager.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// A run from origin through every scheduled halt to destination.
// At each halt: stop in zone, hold, dwell until guard's right-away, depart.

using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    public enum JourneyState
    {
        Ready, Running, Approaching, Stopped, Dwell, Completed
    }

    [Serializable]
    public class JourneyStop
    {
        public string stationId;
        public string name;
        public float marker;
        public float halfLength;
        public float dwell;
        public float scheduled; // elapsed time the train should arrive (0 = not set)
        public bool final;
    }

    [Serializable]
    public class JourneyConfig
    {
        public float startDistance;
        public float stopMarker;
        public float stopZoneHalfLength;
        public float approachDistance;
        public float stopHoldSeconds;
        public string destinationId;
        public JourneyStop[] stops;
    }

    public class StopResult
    {
        public string stationId;
        public string name;
        public float offset;
        public string rating;
        public float arrivedAt;
        public float scheduled;
        public float late;
        public bool missed;
    }

    public class JourneyResult
    {
        public float elapsed;
        public float maxSpeedKmh;
        public float stopOffset;
        public string stopRating;
        public float overspeedSeconds;
        public float maxOverspeedKmh;
        public bool emergencyUsed;
        public List<StopResult> stops;
        public int missedStops;
        public int earlyDepartures;
        public int spads;
        public float scheduled;
        public float lateSeconds;
        public int score;
    }

    public class Journey
    {
        public JourneyState state = JourneyState.Ready;
        public float elapsed;
        public float stopTimer;
        public float overspeedSeconds;
        public float maxOverspeedKmh;
        public bool emergencyUsed;
        public JourneyResult result;
        public int stopIndex;
        public float dwellTimer;
        public List<StopResult> stopResults = new();
        public int earlyDepartures;
        public int spadPenalties;
        public List<int> rightAway = new();
        public List<string> events = new(); // "arrived", "rightAway", "missed", "early"

        private const float StoppedSpeed = 0.1f;
        private const float MissedBeyond = 150f;

        public static JourneyStop[] StopsOf(JourneyConfig cfg)
        {
            if (cfg.stops != null && cfg.stops.Length > 0) return cfg.stops;
            return new[]
            {
                new JourneyStop
                {
                    stationId = cfg.destinationId,
                    name = "destination",
                    marker = cfg.stopMarker,
                    halfLength = cfg.stopZoneHalfLength,
                    dwell = 0,
                    final = true
                }
            };
        }

        public static JourneyStop CurrentStop(Journey journey, JourneyConfig cfg)
        {
            var stops = StopsOf(cfg);
            int idx = Mathf.Min(journey?.stopIndex ?? stops.Length - 1, stops.Length - 1);
            return stops[idx];
        }

        public static (float start, float end) StopZone(JourneyConfig cfg, JourneyStop stop)
        {
            float half = stop.halfLength > 0 ? stop.halfLength : cfg.stopZoneHalfLength;
            return (stop.marker - half, stop.marker + half);
        }

        public static float RemainingDistance(TrainState train, JourneyConfig cfg, Journey journey)
        {
            return CurrentStop(journey, cfg).marker - train.routeDistance;
        }

        public static float JourneyProgress(TrainState train, JourneyConfig cfg)
        {
            float p = (train.routeDistance - cfg.startDistance) /
                      (cfg.stopMarker - cfg.startDistance);
            return Mathf.Clamp01(p);
        }

        public void Update(TrainState train, float dt, JourneyConfig cfg,
            float speedLimitKmh = float.PositiveInfinity)
        {
            if (state == JourneyState.Completed) return;

            if (train.emergency && train.speedMps > 0.5f)
                emergencyUsed = true;

            float over = train.speedMps * 3.6f - speedLimitKmh;
            if (over > 1f)
            {
                overspeedSeconds += dt;
                maxOverspeedKmh = Mathf.Max(maxOverspeedKmh, over);
            }

            if (state == JourneyState.Ready)
            {
                if (train.speedMps > StoppedSpeed)
                    state = JourneyState.Running;
                else return;
            }

            elapsed += dt;
            var stops = StopsOf(cfg);
            bool stopped = train.speedMps < StoppedSpeed;

            // Dwell at intermediate halt
            if (state == JourneyState.Dwell)
            {
                dwellTimer -= dt;
                if (!stopped)
                {
                    earlyDepartures++;
                    events.Add("early");
                    Advance(stops);
                }
                else if (dwellTimer <= 0f)
                {
                    events.Add("rightAway");
                    rightAway.Add(stopIndex);
                    Advance(stops);
                }
                return;
            }

            var stop = stops[stopIndex];
            var zone = StopZone(cfg, stop);
            float front = train.routeDistance;
            bool inZone = front >= zone.start && front <= zone.end;
            bool approaching = front >= stop.marker - cfg.approachDistance;

            // Ran through an intermediate halt
            if (!stop.final && front > zone.end + MissedBeyond && !stopped)
            {
                stopResults.Add(new StopResult
                {
                    stationId = stop.stationId,
                    name = stop.name,
                    missed = true,
                    scheduled = stop.scheduled
                });
                events.Add("missed");
                Advance(stops);
                return;
            }

            if (inZone && stopped)
            {
                state = JourneyState.Stopped;
                stopTimer += dt;

                if (stopTimer >= cfg.stopHoldSeconds)
                {
                    float offset = front - stop.marker;
                    stopResults.Add(new StopResult
                    {
                        stationId = stop.stationId,
                        name = stop.name,
                        offset = offset,
                        rating = RateStop(Mathf.Abs(offset)),
                        arrivedAt = elapsed,
                        scheduled = stop.scheduled,
                        late = stop.scheduled > 0 ? elapsed - stop.scheduled : 0f
                    });

                    if (stop.final || stopIndex >= stops.Length - 1)
                    {
                        state = JourneyState.Completed;
                        float late = stop.scheduled > 0 ? elapsed - stop.scheduled : 0f;
                        var arrived = stopResults.Where(r => !r.missed).ToList();

                        result = new JourneyResult
                        {
                            elapsed = elapsed,
                            maxSpeedKmh = train.maxSpeedReachedMps * 3.6f,
                            stopOffset = offset,
                            stopRating = RateStop(Mathf.Abs(offset)),
                            overspeedSeconds = overspeedSeconds,
                            maxOverspeedKmh = maxOverspeedKmh,
                            emergencyUsed = emergencyUsed,
                            stops = stopResults.Select(r => new StopResult
                            {
                                stationId = r.stationId, name = r.name,
                                offset = r.offset, rating = r.rating,
                                arrivedAt = r.arrivedAt, scheduled = r.scheduled,
                                late = r.late, missed = r.missed
                            }).ToList(),
                            missedStops = stopResults.Count(r => r.missed),
                            earlyDepartures = earlyDepartures,
                            spads = spadPenalties,
                            scheduled = stop.scheduled,
                            lateSeconds = late,
                            score = ScoreJourney(Mathf.Abs(offset))
                        };
                    }
                    else
                    {
                        state = JourneyState.Dwell;
                        dwellTimer = stop.dwell > 0 ? stop.dwell : 20f;
                        stopTimer = 0f;
                        events.Add("arrived");
                    }
                }
            }
            else
            {
                stopTimer = 0f;
                state = approaching ? JourneyState.Approaching : JourneyState.Running;
            }
        }

        private void Advance(JourneyStop[] stops)
        {
            stopIndex = Mathf.Min(stopIndex + 1, stops.Length - 1);
            dwellTimer = 0f;
            stopTimer = 0f;
            state = JourneyState.Running;
        }

        // ───────── Scoring ─────────

        public static float LatenessPenalty(float lateSeconds)
        {
            return Mathf.Min(15f, Mathf.Max(0f, (lateSeconds - 30f) / 10f));
        }

        public int ScoreJourney(float absOffset)
        {
            var arrived = stopResults.Where(r => !r.missed).ToList();
            float accuracy;
            if (arrived.Count > 0)
                accuracy = arrived.Sum(r => Mathf.Min(40f, Mathf.Abs(r.offset) * 1.2f)) / arrived.Count;
            else
                accuracy = Mathf.Min(40f, absOffset * 1.2f);

            float score = 100f - accuracy;
            score -= Mathf.Min(40f, overspeedSeconds * 2f + maxOverspeedKmh);
            if (emergencyUsed) score -= 15f;
            score -= 20f * stopResults.Count(r => r.missed);
            score -= 8f * earlyDepartures;
            score -= 25f * spadPenalties;

            if (arrived.Count > 0)
            {
                var last = arrived[^1];
                if (last.scheduled > 0f)
                    score -= LatenessPenalty(last.late);
            }

            return Mathf.Max(0, Mathf.RoundToInt(score));
        }

        public static string RateStop(float absOffset)
        {
            if (absOffset <= 5f) return "Excellent";
            if (absOffset <= 15f) return "Good";
            return "Within stop zone";
        }
    }
}
