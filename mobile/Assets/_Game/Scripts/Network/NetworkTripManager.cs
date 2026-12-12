// NetworkTripManager — manages the Bharat Network trip at runtime (port of web trip.js):
// the planned legs (each with a route id), legs driven or skipped, a clock that carries over from
// leg to leg (night falls somewhere around Itarsi), Highlights mode, save/resume.
//
// Index convention (the interlude UI relies on it): while Driving, currentLegIndex is the leg being
// driven; while in Interlude/Completed it is the leg that was just finished (driven or skipped), so
// "next" is currentLegIndex + 1.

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
        /// <summary>Average speed of a long-distance express over the real leg, halts included (web REAL_AVG_KMH, game assumption).</summary>
        public const float RealAvgKmh = 62f;
        /// <summary>Trips leave at 06:00 (web DEPART_MIN, game assumption).</summary>
        public const float DepartMin = 6f * 60f;

        public TripState state = TripState.Planning;
        public PlannedTrip currentTrip;
        public int currentLegIndex;
        public PlannedLeg currentLeg;
        public bool highlightsOnly;
        public List<LegResult> legResults = new();
        public float clockMin = DepartMin;     // minutes since midnight of day 1; grows past 1440 on later days
        public string timeOfDay = "morning";   // web TIME_OF_DAY preset for clockMin: morning/noon/evening/night

        // Events
        public event Action<PlannedLeg> OnLegStart;
        public event Action<LegResult> OnLegComplete;
        public event Action<PlannedTrip> OnTripComplete;

        /// <summary>Route id of the leg being driven (direction of travel), or null.</summary>
        public string CurrentRouteId => currentLeg?.routeId;

        /// <summary>Index of the next leg to drive (web trip.index): the leg being driven, the one after the interlude's
        /// finished leg, or legs.Count when the trip is complete.</summary>
        public int NextIndex =>
            currentTrip == null ? 0
            : state == TripState.Completed ? currentTrip.legs.Count
            : state == TripState.Interlude ? currentLegIndex + 1
            : currentLegIndex;

        /// <summary>The leg to drive next (web trips.currentLeg), or null when the trip is complete.</summary>
        public PlannedLeg UpcomingLeg =>
            currentTrip != null && NextIndex < currentTrip.legs.Count ? currentTrip.legs[NextIndex] : null;

        /// <summary>The most recently finished leg (driven or ridden), or null.</summary>
        public LegResult LastResult => legResults.Count > 0 ? legResults[legResults.Count - 1] : null;

        /// <summary>The leg that comes after the one at currentLegIndex, or null at the end of the trip.</summary>
        public PlannedLeg NextPlannedLeg =>
            currentTrip != null && currentLegIndex + 1 < currentTrip.legs.Count ? currentTrip.legs[currentLegIndex + 1] : null;

        /// <summary>Start a new trip and begin its first leg. highlightsOnly = drive only highlight legs (the first leg
        /// always is one). departMin = the trip clock at departure (web: always DepartMin, 06:00; the mobile planner
        /// lets the player leave at another time of day — a game choice, the clock then runs exactly as on the web).</summary>
        public void StartTrip(PlannedTrip trip, bool highlightsOnly = false, float departMin = DepartMin)
        {
            currentTrip = trip;
            this.highlightsOnly = highlightsOnly;
            currentLegIndex = 0;
            legResults.Clear();
            clockMin = departMin;
            state = TripState.Planning;
            StartLeg(0);
        }

        /// <summary>Forget the trip (quick play, quit to title).</summary>
        public void ClearTrip()
        {
            currentTrip = null;
            currentLeg = null;
            currentLegIndex = 0;
            legResults.Clear();
            clockMin = DepartMin;
            state = TripState.Planning;
            UpdateTimeOfDay();
        }

        /// <summary>Start driving a specific leg.</summary>
        public void StartLeg(int index)
        {
            if (currentTrip == null || index < 0 || index >= currentTrip.legs.Count) return;

            currentLegIndex = index;
            currentLeg = currentTrip.legs[index];
            state = TripState.Driving;

            UpdateTimeOfDay();
            OnLegStart?.Invoke(currentLeg);
        }

        /// <summary>Called when the journey within a leg completes (from SimulationDriver).</summary>
        public void CompleteLeg(float score, float elapsed, float energyKwh)
        {
            if (currentTrip == null) return;
            var planned = currentTrip.legs[currentLegIndex];
            var result = Record(planned, currentLegIndex, false, score, elapsed, energyKwh);
            FinishedAt(currentLegIndex, result);
        }

        /// <summary>
        /// Ride a leg as a passenger: the clock moves on, no score. At the interlude it skips the NEXT
        /// leg; while driving (or planning) it skips the current one.
        /// </summary>
        public void SkipLeg()
        {
            if (currentTrip == null) return;
            int target = state == TripState.Interlude ? currentLegIndex + 1 : currentLegIndex;
            if (target >= currentTrip.legs.Count) return;
            var result = Record(currentTrip.legs[target], target, true, -1f, 0f, 0f);
            FinishedAt(target, result);
        }

        /// <summary>Proceed to the next leg from the interlude screen.</summary>
        public void NextLeg()
        {
            if (currentTrip == null) return;
            int next = currentLegIndex + 1;
            if (next < currentTrip.legs.Count)
                StartLeg(next);
        }

        // Record a finished leg and move the clock by the real running time (web trip.js advance()).
        private LegResult Record(PlannedLeg planned, int index, bool wasSkipped, float score, float elapsed, float energyKwh)
        {
            var result = new LegResult
            {
                legIndex = index,
                routeId = planned.routeId,
                fromHub = planned.fromHub,
                toHub = planned.toHub,
                score = score,
                elapsed = wasSkipped ? planned.minutes * 60f : elapsed,
                energyKwh = energyKwh,
                skipped = wasSkipped
            };
            legResults.Add(result);
            clockMin += planned.realKm / RealAvgKmh * 60f;
            UpdateTimeOfDay();
            return result;
        }

        // Leg `index` is done: in Highlights mode ride the plain legs that follow, then enter the interlude or finish.
        private void FinishedAt(int index, LegResult result)
        {
            while (highlightsOnly && index + 1 < currentTrip.legs.Count && !currentTrip.legs[index + 1].isHighlight)
            {
                index++;
                var plain = currentTrip.legs[index];
                result = Record(plain, index, true, -1f, 0f, 0f);
            }
            currentLegIndex = index;

            if (index >= currentTrip.legs.Count - 1)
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

        // ── Save / resume ──

        /// <summary>Save current trip progress for later. Null when there is no trip.</summary>
        public NetworkSaveData SaveProgress()
        {
            if (currentTrip == null) return null;
            var gm = GameManager.Instance;
            var save = new NetworkSaveData
            {
                tripId = currentTrip.Key,
                stops = new List<string>(currentTrip.stops),
                currentLeg = state == TripState.Driving || state == TripState.Planning ? currentLegIndex : currentLegIndex + 1,
                highlightsOnly = highlightsOnly,
                clockMin = clockMin,
                gameClock = FormatClock(clockMin),
                locoId = gm?.State.settings.locomotive,
                rakeId = gm?.State.settings.coachLivery,
                difficulty = gm?.State.settings.difficulty ?? "pilot",
                timestamp = DateTime.UtcNow.ToString("o")
            };
            foreach (var l in currentTrip.legs) save.routeIds.Add(l.routeId);
            foreach (var r in legResults)
            {
                save.legsCompleted.Add(r.legIndex);
                save.scores.Add(r.score);
                save.elapsed.Add(r.elapsed);
                save.energy.Add(r.energyKwh);
                save.skipped.Add(r.skipped);
            }
            return save;
        }

        /// <summary>
        /// Resume a saved trip: re-plans it from the saved stops and checks the route ids still match.
        /// False (and nothing changed) for old saves or when the network changed.
        /// </summary>
        public bool ResumeTrip(NetworkSaveData save)
        {
            if (save == null || save.stops == null || save.stops.Count < 2) return false;
            var trip = TripPlanner.PlanConnecting(save.stops);
            if (trip == null) return false;
            if (save.routeIds != null && save.routeIds.Count > 0)
            {
                if (save.routeIds.Count != trip.legs.Count) return false;
                for (int i = 0; i < trip.legs.Count; i++)
                    if (save.routeIds[i] != trip.legs[i].routeId) return false;
            }
            return ResumeTrip(save, trip);
        }

        /// <summary>Resume a saved trip on an already planned trip. State becomes Interlude (next leg waiting) or Planning (nothing driven yet).</summary>
        public bool ResumeTrip(NetworkSaveData save, PlannedTrip trip)
        {
            if (save == null || trip == null || save.currentLeg < 0 || save.currentLeg > trip.legs.Count) return false;
            currentTrip = trip;
            highlightsOnly = save.highlightsOnly;
            clockMin = save.clockMin > 0f ? save.clockMin : DepartMin;
            legResults.Clear();
            for (int i = 0; i < save.legsCompleted.Count; i++)
            {
                int idx = save.legsCompleted[i];
                if (idx < 0 || idx >= trip.legs.Count) continue;
                legResults.Add(new LegResult
                {
                    legIndex = idx,
                    routeId = trip.legs[idx].routeId,
                    fromHub = trip.legs[idx].fromHub,
                    toHub = trip.legs[idx].toHub,
                    score = i < save.scores.Count ? save.scores[i] : 0f,
                    elapsed = i < save.elapsed.Count ? save.elapsed[i] : 0f,
                    energyKwh = i < save.energy.Count ? save.energy[i] : 0f,
                    skipped = i < save.skipped.Count && save.skipped[i]
                });
            }

            if (save.currentLeg >= trip.legs.Count)
            {
                currentLegIndex = trip.legs.Count - 1;
                currentLeg = trip.legs[currentLegIndex];
                state = TripState.Completed;
            }
            else if (save.currentLeg == 0)
            {
                currentLegIndex = 0;
                currentLeg = trip.legs[0];
                state = TripState.Planning;
            }
            else
            {
                currentLegIndex = save.currentLeg - 1; // the last finished leg; NextLeg() drives save.currentLeg
                currentLeg = trip.legs[currentLegIndex];
                state = TripState.Interlude;
            }
            UpdateTimeOfDay();
            return true;
        }

        // ── Time helpers (web trip.js) ──

        private void UpdateTimeOfDay() => timeOfDay = TimeOfDayAt(clockMin);

        /// <summary>Lighting preset for a clock time in minutes after midnight (web timeOfDayAt).</summary>
        public static string TimeOfDayAt(float clockMinutes)
        {
            float h = ((clockMinutes / 60f) % 24f + 24f) % 24f;
            if (h >= 5f && h < 10f) return "morning";
            if (h >= 10f && h < 16f) return "noon";
            if (h >= 16f && h < 19.5f) return "evening";
            return "night";
        }

        /// <summary>"Day 2 · 03:40" (web formatClock).</summary>
        public static string FormatClock(float clockMinutes)
        {
            int day = Mathf.FloorToInt(clockMinutes / 1440f) + 1;
            int m = Mathf.RoundToInt(clockMinutes % 1440f);
            return $"Day {day} · {m / 60:D2}:{m % 60:D2}";
        }

        /// <summary>Trip clock when leg `index` starts (driving or riding a leg moves the clock by the same amount,
        /// so this does not depend on how the earlier legs were done).</summary>
        public static float ClockAtLegStart(PlannedTrip trip, int index, float departMin = DepartMin)
        {
            float clock = departMin;
            for (int i = 0; i < index && i < trip.legs.Count; i++) clock += trip.legs[i].realKm / RealAvgKmh * 60f;
            return clock;
        }

        /// <summary>The hub where the first night leg of the trip starts ("Night falls near Itarsi"), or null when
        /// every leg runs in daylight. Display only.</summary>
        public static string NightFallsAt(PlannedTrip trip, float departMin = DepartMin)
        {
            if (trip == null) return null;
            for (int i = 1; i < trip.legs.Count; i++)
                if (TimeOfDayAt(ClockAtLegStart(trip, i, departMin)) == "night" && TimeOfDayAt(ClockAtLegStart(trip, i - 1, departMin)) != "night")
                    return trip.legs[i].fromHub;
            return null;
        }

        /// <summary>Departure clock for a time-of-day choice in the planner: morning = the web's 06:00 departure, the
        /// others the clock time of the web's lighting preset (environment.js TIME_OF_DAY: 13:00, 17:50, 22:15).</summary>
        public static float DepartureFor(string timeOfDay)
        {
            if (timeOfDay == null || timeOfDay == "morning") return DepartMin;
            var preset = BharatRailSim.World.EnvironmentModel.TimeOfDay(timeOfDay);
            return preset != null ? (float)(preset.clock / 60.0) : DepartMin;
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
        public string routeId;
        public string fromHub;
        public string toHub;
        public float score;
        public float elapsed;
        public float energyKwh;
        public bool skipped;
    }
}
