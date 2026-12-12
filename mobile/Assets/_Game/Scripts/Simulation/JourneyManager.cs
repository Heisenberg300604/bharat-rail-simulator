// Journey manager — C# port of web/src/game/simulation/journeyManager.js (line by line).
// Pure logic: no Unity imports except Mathf. Testable without a scene.
// Golden test: Tests/EditMode/SignallingJourneyGoldenTests.cs.
//
// Journey rules: a run from the origin through every scheduled halt to the
// destination. At each halt the driver must stop with the loco inside the
// stop zone, hold it, wait out the dwell time until the guard gives the
// "right away", then depart.
//
// cfg (route.journey): { startDistance, stops: [{ stationId, name, marker,
// halfLength, dwell, scheduled, final }], approachDistance, stopHoldSeconds }
// A cfg without stops is treated as a single stop at cfg.stopMarker.
//
// Timers and scores are double (as in JS): a float elapsed clock drifts by
// seconds over a long leg at 1/60 s steps, which changes lateness and score.

using System;
using System.Collections.Generic;
using System.Globalization;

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
        public float halfLength = float.NaN; // NaN = not given (web: undefined → cfg.stopZoneHalfLength)
        public float dwell = float.NaN;      // NaN = not given (web: undefined → 20 s)
        public float scheduled;              // elapsed time the train should arrive (0 = not set)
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
        public double offset;
        public string rating;
        public double arrivedAt;
        public float scheduled;
        public double late;
        public bool missed;
    }

    public class JourneyResult
    {
        public double elapsed;
        public double maxSpeedKmh;
        public double stopOffset;
        public string stopRating;
        public double overspeedSeconds;
        public double maxOverspeedKmh;
        public bool emergencyUsed;
        public List<StopResult> stops;
        public int missedStops;
        public int earlyDepartures;
        public int spads;
        public float scheduled;      // web: stop.scheduled ?? null (0 = none)
        public double lateSeconds;
        public int score;
    }

    public class Journey
    {
        public JourneyState state = JourneyState.Ready;
        public double elapsed;
        public double stopTimer;
        public double overspeedSeconds;
        public double maxOverspeedKmh;
        public bool emergencyUsed;
        public JourneyResult result;
        public int stopIndex;
        public double dwellTimer;
        public List<StopResult> stopResults = new();
        public int earlyDepartures;
        public int spadPenalties;     // signals passed at danger that count against the score (−25 each)
        public List<int> rightAway = new(); // halts where the guard gave the right-away (their starter clears)
        public List<string> events = new(); // "arrived", "rightAway", "missed", "early" (consumed by the frame loop)

        private const double StoppedSpeed = 0.1; // m/s
        private const double MissedBeyond = 150; // metres past the zone (and still moving) = stop missed

        /// <summary>The web's state ids: "ready", "running", "approaching", "stopped", "dwell", "completed".</summary>
        public static string StateId(JourneyState s) => s switch
        {
            JourneyState.Ready => "ready",
            JourneyState.Running => "running",
            JourneyState.Approaching => "approaching",
            JourneyState.Stopped => "stopped",
            JourneyState.Dwell => "dwell",
            _ => "completed"
        };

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

        /// <summary>The stop the train is heading for (or standing at). journey null = the last stop.</summary>
        public static JourneyStop CurrentStop(Journey journey, JourneyConfig cfg)
        {
            var stops = StopsOf(cfg);
            int idx = Math.Min(journey?.stopIndex ?? stops.Length - 1, stops.Length - 1);
            return stops[idx];
        }

        public static (double start, double end) StopZone(JourneyConfig cfg, JourneyStop stop = null)
        {
            stop ??= CurrentStop(null, cfg);
            double half = float.IsNaN(stop.halfLength) ? cfg.stopZoneHalfLength : stop.halfLength;
            return (stop.marker - half, stop.marker + half);
        }

        /// <summary>Metres from the loco front to the current stop marker.</summary>
        public static float RemainingDistance(TrainState train, JourneyConfig cfg, Journey journey = null)
        {
            return (float)(CurrentStop(journey, cfg).marker - train.routeDistanceD);
        }

        /// <summary>0…1 over the whole journey (origin → final stop).</summary>
        public static float JourneyProgress(TrainState train, JourneyConfig cfg)
        {
            double p = (train.routeDistanceD - cfg.startDistance) / ((double)cfg.stopMarker - cfg.startDistance);
            return (float)Math.Min(Math.Max(p, 0), 1);
        }

        private void Advance(JourneyStop[] stops)
        {
            stopIndex = Math.Min(stopIndex + 1, stops.Length - 1);
            dwellTimer = 0;
            stopTimer = 0;
            state = JourneyState.Running;
        }

        /// <summary>web updateJourney(journey, train, dt, cfg, speedLimitKmh).</summary>
        public void Update(TrainState train, float dt, JourneyConfig cfg, float speedLimitKmh = float.PositiveInfinity)
        {
            Update(train.routeDistanceD, train.speedMpsD, train.emergency, train.maxSpeedReachedMpsD, dt, cfg, speedLimitKmh);
        }

        /// <summary>The same, from the four train fields updateJourney reads.</summary>
        public void Update(double routeDistance, double speedMps, bool emergency, double maxSpeedReachedMps,
            double dt, JourneyConfig cfg, double speedLimitKmh = double.PositiveInfinity)
        {
            if (state == JourneyState.Completed) return;
            double speed = speedMps;
            if (emergency && speed > 0.5) emergencyUsed = true;
            double over = speed * 3.6 - speedLimitKmh;
            if (over > 1)
            {
                overspeedSeconds += dt;
                maxOverspeedKmh = Math.Max(maxOverspeedKmh, over);
            }

            if (state == JourneyState.Ready)
            {
                if (speed > StoppedSpeed) state = JourneyState.Running;
                else return;
            }

            elapsed += dt;
            var stops = StopsOf(cfg);
            bool stopped = speed < StoppedSpeed;

            // standing at an intermediate halt: wait for the right-away
            if (state == JourneyState.Dwell)
            {
                dwellTimer -= dt;
                if (!stopped)
                {
                    earlyDepartures++;
                    events.Add("early");
                    Advance(stops);
                }
                else if (dwellTimer <= 0)
                {
                    events.Add("rightAway");
                    rightAway.Add(stopIndex);
                    Advance(stops);
                }
                return;
            }

            var stop = stops[stopIndex];
            var zone = StopZone(cfg, stop);
            double front = routeDistance;
            bool inZone = front >= zone.start && front <= zone.end;
            bool approaching = front >= (double)stop.marker - cfg.approachDistance;

            // ran through an intermediate halt
            if (!stop.final && front > zone.end + MissedBeyond && !stopped)
            {
                stopResults.Add(new StopResult { stationId = stop.stationId, name = stop.name, missed = true, scheduled = stop.scheduled });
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
                    double offset = front - stop.marker;
                    stopResults.Add(new StopResult
                    {
                        stationId = stop.stationId,
                        name = stop.name,
                        offset = offset,
                        rating = RateStop(Math.Abs(offset)),
                        arrivedAt = elapsed,
                        scheduled = stop.scheduled,
                        late = stop.scheduled != 0 ? elapsed - stop.scheduled : 0,
                    });
                    if (stop.final || stopIndex >= stops.Length - 1)
                    {
                        state = JourneyState.Completed;
                        double late = stop.scheduled != 0 ? elapsed - stop.scheduled : 0;
                        int missed = 0;
                        var copies = new List<StopResult>(stopResults.Count);
                        foreach (var r in stopResults)
                        {
                            if (r.missed) missed++;
                            copies.Add(new StopResult
                            {
                                stationId = r.stationId, name = r.name, offset = r.offset, rating = r.rating,
                                arrivedAt = r.arrivedAt, scheduled = r.scheduled, late = r.late, missed = r.missed
                            });
                        }
                        result = new JourneyResult
                        {
                            elapsed = elapsed,
                            maxSpeedKmh = maxSpeedReachedMps * 3.6,
                            stopOffset = offset,
                            stopRating = RateStop(Math.Abs(offset)),
                            overspeedSeconds = overspeedSeconds,
                            maxOverspeedKmh = maxOverspeedKmh,
                            emergencyUsed = emergencyUsed,
                            stops = copies,
                            missedStops = missed,
                            earlyDepartures = earlyDepartures,
                            spads = spadPenalties,
                            scheduled = stop.scheduled,
                            lateSeconds = late,
                            score = ScoreJourney(Math.Abs(offset)),
                        };
                    }
                    else
                    {
                        state = JourneyState.Dwell;
                        dwellTimer = float.IsNaN(stop.dwell) ? 20 : stop.dwell;
                        stopTimer = 0;
                        events.Add("arrived");
                    }
                }
            }
            else
            {
                stopTimer = 0;
                state = approaching ? JourneyState.Approaching : JourneyState.Running;
            }
        }

        // ───────── Scoring ─────────

        /// <summary>Punctuality penalty: free up to 30 s late, then −1 per 10 s (max −15).</summary>
        public static double LatenessPenalty(double lateSeconds)
        {
            return Math.Min(15, Math.Max(0, (lateSeconds - 30) / 10));
        }

        /// <summary>
        /// 0–100 driving score: stop accuracy (averaged over every halt), speed
        /// discipline, smooth braking, missed halts, leaving before the right-away,
        /// signals passed at danger, and punctuality at the destination.
        /// </summary>
        public int ScoreJourney(double absOffset) => ScoreJourney(absOffset, this);

        public static int ScoreJourney(double absOffset, Journey journey)
        {
            double sum = 0;
            int arrivedCount = 0, missed = 0;
            StopResult last = null;
            foreach (var r in journey.stopResults)
            {
                if (r.missed) { missed++; continue; }
                sum += Math.Min(40, Math.Abs(r.offset) * 1.2);
                arrivedCount++;
                last = r;
            }
            double accuracy = arrivedCount > 0 ? sum / arrivedCount : Math.Min(40, absOffset * 1.2);
            double score = 100 - accuracy;
            score -= Math.Min(40, journey.overspeedSeconds * 2 + journey.maxOverspeedKmh);
            if (journey.emergencyUsed) score -= 15;
            score -= 20 * missed;
            score -= 8 * journey.earlyDepartures;
            score -= 25 * journey.spadPenalties;
            if (last != null && last.scheduled != 0) score -= LatenessPenalty(last.late);
            return (int)Math.Max(0, RulesJs.Round(score));
        }

        public static string RateStop(double absOffset)
        {
            if (absOffset <= 5) return "Excellent";
            if (absOffset <= 15) return "Good";
            return "Within stop zone";
        }

        // ───────── HUD hint ─────────

        /// <summary>web journeyHint(journey, train, cfg): one-line guidance for the HUD.</summary>
        public static string JourneyHint(Journey journey, TrainState train, JourneyConfig cfg)
        {
            return JourneyHint(journey, cfg, train.routeDistanceD, train.speedMpsD, train.Brake, (int)train.direction, train.bpD, train.Throttle);
        }

        /// <summary>The same, from the train fields journeyHint reads (direction: 1 forward, 0 neutral, −1 reverse).</summary>
        public static string JourneyHint(Journey journey, JourneyConfig cfg, double front, double speedMps,
            double brake, int direction, double bp, double throttle)
        {
            var stop = CurrentStop(journey, cfg);
            var zone = StopZone(cfg, stop);
            bool stopped = speedMps < StoppedSpeed;
            switch (journey.state)
            {
                case JourneyState.Ready:
                    if (brake > 0.04) return "Release the A9 brake (hold X) — brake pipe must recharge to 5.0";
                    if (direction == 0) return "Set the reverser to Forward with F";
                    if (bp < 4.75) return "Wait for the brake pipe to recharge…";
                    if (throttle == 0) return "Notch up the TE/BE lever (hold W)";
                    return "";
                case JourneyState.Approaching:
                    if (stopped && front > zone.end) return "Overshot the stop zone — select Reverse (F) and back up";
                    if (stopped && front < zone.start)
                        return "Move up to the stop marker — " + RulesJs.Num(RulesJs.Round(zone.start - front)) + " m to go";
                    return "Approaching " + stop.name + " — brake to stop at the marker";
                case JourneyState.Stopped:
                    return stop.final ? "Stopped at the platform — hold position…" : "Stopped at " + stop.name + " — hold position…";
                case JourneyState.Dwell:
                    long secs = (long)Math.Max(0, Math.Ceiling(journey.dwellTimer));
                    return "Halt at " + stop.name + ": passengers boarding — right away in " + secs.ToString(CultureInfo.InvariantCulture) + " s (keep the brakes on)";
                default:
                    return "";
            }
        }
    }
}
