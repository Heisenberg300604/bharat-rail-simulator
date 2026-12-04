// Run statistics — C# port of web/src/game/simulation/runStats.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// Energy: TE * v (kN * m/s = kW), integrated to kWh.
// Comfort: longitudinal acceleration (smoothed 0.4 s) and jerk (m/s^3).

using UnityEngine;

namespace BharatRailSim.Simulation
{
    public class RunStats
    {
        public float energyKWh;
        public float regenKWh;
        public float distanceM;
        public float peakAccel;   // m/s^2, forward
        public float peakDecel;   // m/s^2, braking (positive)
        public float peakJerk;    // m/s^3
        public int spads;
        public int emergencies;
        public int vcdPenalties;
        public int kavachInterventions;
        public float slipSeconds;
        public int guardSignals;
        public int guardAcks;

        // Private smoothing state
        internal float? prevV;
        internal float smoothA;
        internal bool wasEmergency;

        private const float AccelTau = 0.4f;

        public static RunStats Create()
        {
            return new RunStats
            {
                energyKWh = 0f,
                regenKWh = 0f,
                distanceM = 0f,
                peakAccel = 0f,
                peakDecel = 0f,
                peakJerk = 0f,
                spads = 0,
                emergencies = 0,
                vcdPenalties = 0,
                kavachInterventions = 0,
                slipSeconds = 0f,
                guardSignals = 0,
                guardAcks = 0,
                prevV = null,
                smoothA = 0f,
                wasEmergency = false
            };
        }

        public void Update(TrainState train, float dt)
        {
            float v = train.speedMps;
            energyKWh += train.forceTraction * v * dt / 3600f;
            regenKWh += train.forceRegen * v * dt / 3600f;
            distanceM += v * dt;

            // Skip teleports (> 4 m/s^2 jump)
            if (prevV.HasValue && dt > 0f && Mathf.Abs(v - prevV.Value) / dt > 4f)
                prevV = v;

            if (prevV.HasValue && dt > 0f)
            {
                float raw = (v - prevV.Value) / dt;
                float a = smoothA + (raw - smoothA) * Mathf.Min(1f, dt / AccelTau);

                // Only count jerk while moving
                if (v > 0.5f)
                    peakJerk = Mathf.Max(peakJerk, Mathf.Abs(a - smoothA) / dt);

                smoothA = a;
                if (a > 0f) peakAccel = Mathf.Max(peakAccel, a);
                else peakDecel = Mathf.Max(peakDecel, -a);
            }

            prevV = v;

            if (train.emergency && !wasEmergency && v > 0.5f)
                emergencies++;
            wasEmergency = train.emergency;

            if (train.slipping) slipSeconds += dt;
        }

        public string ComfortRating()
        {
            float j = peakJerk;
            float d = Mathf.Max(peakDecel, peakAccel);
            if (j < 0.35f && d < 0.75f) return "Smooth";
            if (j < 0.7f && d < 1.0f) return "Comfortable";
            if (j < 1.2f && d < 1.3f) return "Noticeable jolts";
            return "Rough ride";
        }

        public float RegenShare => energyKWh > 0f ? regenKWh / energyKWh : 0f;
    }
}
