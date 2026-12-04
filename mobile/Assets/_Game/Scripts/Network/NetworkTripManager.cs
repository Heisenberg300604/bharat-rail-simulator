// NetworkTripManager — manages the Bharat Network trip at runtime.
// Handles leg transitions, interludes, continuous clock, save/resume.

using System;
using System.Collections.Generic;
using BharatRailSim.Core;
using UnityEngine;

namespace BharatRailSim.Network
{
    public enum TripState
    {
        Planning, Driving, Interlude, Completed
    }

    public class NetworkTripManager : MonoBehaviour
    {
        public TripState state = TripState.Planning;
        public PlannedTrip currentTrip;
        public int currentLegIndex;
        public GeneratedLeg currentLeg;
        public List<LegResult> legResults = new();
        public float gameClock; // seconds since trip start (continuous across legs)
        public string timeOfDay = "morning"; // advances with gameClock

        // Events
        public event Action<GeneratedLeg> OnLegStart;
        public event Action<LegResult> OnLegComplete;
        public event Action<PlannedTrip> OnTripComplete;

        /// <summary>
        /// Start a new trip. Called from the trip planner screen.
        /// </summary>
        public void StartTrip(PlannedTrip trip, string startTime = "06:30")
        {
            currentTrip = trip;
            currentLegIndex = 0;
            legResults.Clear();
            gameClock = ParseTimeToSeconds(startTime);
            state = TripState.Planning;

            StartLeg(0);
        }

        /// <summary>
        /// Start driving a specific leg.
        /// </summary>
        public void StartLeg(int index)
        {
            if (currentTrip == null || index >= currentTrip.legs.Count) return;

            currentLegIndex = index;
            var planned = currentTrip.legs[index];
            currentLeg = LegGenerator.Generate(planned.corridor, planned.index + 1);
            state = TripState.Driving;

            UpdateTimeOfDay();
            OnLegStart?.Invoke(currentLeg);
        }

        /// <summary>
        /// Called when the journey within a leg completes (from SimulationDriver).
        /// </summary>
        public void CompleteLeg(float score, float elapsed, float energyKwh)
        {
            var result = new LegResult
            {
                legIndex = currentLegIndex,
                fromHub = currentTrip.legs[currentLegIndex].fromHub,
                toHub = currentTrip.legs[currentLegIndex].toHub,
                score = score,
                elapsed = elapsed,
                energyKwh = energyKwh
            };
            legResults.Add(result);

            gameClock += elapsed;
            UpdateTimeOfDay();

            if (currentLegIndex >= currentTrip.legs.Count - 1)
            {
                state = TripState.Completed;
                OnTripComplete?.Invoke(currentTrip);
            }
            else
            {
                state = TripState.Interlude;
                OnLegComplete?.Invoke(result);
            }
        }

        /// <summary>
        /// Skip a leg (ride as passenger). The clock advances, no score.
        /// </summary>
        public void SkipLeg()
        {
            if (currentTrip == null) return;
            var planned = currentTrip.legs[currentLegIndex];
            gameClock += planned.estimatedMinutes * 60f;

            legResults.Add(new LegResult
            {
                legIndex = currentLegIndex,
                fromHub = planned.fromHub,
                toHub = planned.toHub,
                score = -1, // -1 = skipped
                elapsed = planned.estimatedMinutes * 60f,
                skipped = true
            });

            UpdateTimeOfDay();

            if (currentLegIndex >= currentTrip.legs.Count - 1)
            {
                state = TripState.Completed;
                OnTripComplete?.Invoke(currentTrip);
            }
            else
            {
                currentLegIndex++;
                state = TripState.Interlude;
            }
        }

        /// <summary>
        /// Proceed to the next leg from the interlude screen.
        /// </summary>
        public void NextLeg()
        {
            currentLegIndex++;
            if (currentLegIndex < currentTrip.legs.Count)
                StartLeg(currentLegIndex);
        }

        /// <summary>
        /// Save current trip progress for later.
        /// </summary>
        public NetworkSaveData SaveProgress()
        {
            return new NetworkSaveData
            {
                tripId = $"{currentTrip.fromHub}-{currentTrip.toHub}",
                currentLeg = currentLegIndex,
                legsCompleted = legResults.ConvertAll(r => r.legIndex),
                scores = legResults.ConvertAll(r => r.score),
                gameClock = FormatTime(gameClock),
                difficulty = "pilot", // TODO: from GameState
                timestamp = DateTime.UtcNow.ToString("o")
            };
        }

        /// <summary>
        /// Resume a saved trip.
        /// </summary>
        public void ResumeTrip(NetworkSaveData save, PlannedTrip trip)
        {
            currentTrip = trip;
            currentLegIndex = save.currentLeg;
            gameClock = ParseTimeToSeconds(save.gameClock);
            legResults.Clear();
            for (int i = 0; i < save.scores.Count; i++)
            {
                legResults.Add(new LegResult
                {
                    legIndex = save.legsCompleted[i],
                    score = save.scores[i]
                });
            }
            state = TripState.Interlude;
        }

        // ── Time helpers ──

        private void UpdateTimeOfDay()
        {
            float hours = (gameClock / 3600f) % 24f;
            timeOfDay = hours switch
            {
                < 6f => "night",
                < 8f => "dawn",
                < 11f => "morning",
                < 14f => "noon",
                < 17f => "afternoon",
                < 19f => "evening",
                < 20.5f => "dusk",
                _ => "night"
            };
        }

        private static float ParseTimeToSeconds(string time)
        {
            var parts = time.Split(':');
            if (parts.Length >= 2 && float.TryParse(parts[0], out float h) && float.TryParse(parts[1], out float m))
                return h * 3600f + m * 60f;
            return 6.5f * 3600f; // default 06:30
        }

        private static string FormatTime(float seconds)
        {
            float hours = (seconds / 3600f) % 24f;
            int h = Mathf.FloorToInt(hours);
            int m = Mathf.FloorToInt((hours - h) * 60f);
            return $"{h:D2}:{m:D2}";
        }

        // ── Trip stats ──

        public float AverageScore()
        {
            int count = 0;
            float sum = 0f;
            foreach (var r in legResults)
            {
                if (!r.skipped) { sum += r.score; count++; }
            }
            return count > 0 ? sum / count : 0f;
        }

        public int CompletedLegs => legResults.FindAll(r => !r.skipped).Count;
        public int SkippedLegs => legResults.FindAll(r => r.skipped).Count;

        public float TotalEnergy
        {
            get
            {
                float sum = 0f;
                foreach (var r in legResults)
                    if (!r.skipped) sum += r.energyKwh;
                return sum;
            }
        }
    }

    [Serializable]
    public class LegResult
    {
        public int legIndex;
        public string fromHub;
        public string toHub;
        public float score;
        public float elapsed;
        public float energyKwh;
        public bool skipped;
    }
}
