// Run statistics - C# port of web/src/game/simulation/runStats.js (line by line; the JS is the truth).
// Pure logic: no UnityEngine.
//
// Energy: traction power = TE x v (kN x m/s = kW), integrated to kWh at the wheel. Regenerative braking is counted
//   the same way (energy returned to the 25 kV line, before converter losses).
// Comfort: what passengers feel is longitudinal acceleration and how quickly it changes (jerk, m/s^3).
//   Acceleration is smoothed (0.4 s) so a single physics step can't spike it.
//
// Precision: the accumulators and the smoothing state are double (like the JS). Energy is a sum of ~2e5 tiny
// terms and jerk is a difference of differences of the speed, both of which float rounds visibly. The public
// energyKWh / regenKWh / peak* members stay float-typed READ-ONLY properties so existing callers compile
// (hud.energyKwh = runStats.energyKWh); the *Exact members give the double values (golden tests).

namespace BharatRailSim.Simulation
{
    public class RunStats
    {
        private const double AccelTau = 0.4; // s

        private double _energyKWh;
        private double _regenKWh;
        private double _distanceM;
        private double _peakAccel;   // m/s^2, forward
        private double _peakDecel;   // m/s^2, braking (positive number)
        private double _peakJerk;    // m/s^3
        private double _slipSeconds;

        public float energyKWh => (float)_energyKWh;
        public float regenKWh => (float)_regenKWh;
        public float distanceM => (float)_distanceM;
        public float peakAccel => (float)_peakAccel;
        public float peakDecel => (float)_peakDecel;
        public float peakJerk => (float)_peakJerk;
        public float slipSeconds => (float)_slipSeconds;

        public double EnergyKWhExact => _energyKWh;
        public double RegenKWhExact => _regenKWh;
        public double DistanceMExact => _distanceM;
        public double PeakAccelExact => _peakAccel;
        public double PeakDecelExact => _peakDecel;
        public double PeakJerkExact => _peakJerk;
        public double SlipSecondsExact => _slipSeconds;

        public int spads;
        public int emergencies;
        public int vcdPenalties;
        public int kavachInterventions;
        public int guardSignals;  // right-away signals given by the guard (D1)
        public int guardAcks;     // ...acknowledged by the driver with a long horn blast

        // private smoothing state (JS _v, _a, _wasEmergency; _v === null before the first update)
        private bool _hasV;
        private double _v;
        private double _a;
        private bool _wasEmergency;

        public static RunStats Create()
        {
            return new RunStats();
        }

        public void Update(TrainState train, double dt)
        {
            // the exact (double) state, as the JS reads it: the float properties round the speed to 7 digits,
            // and the jerk (a second difference of the speed over 1/60 s) then comes out ~4e-5 off
            double v = train.speedMpsD;
            // JS: (f.traction ?? 0) - TrainState always has the forces
            _energyKWh += (train.forceTractionD * v * dt) / 3600.0;
            _regenKWh += (train.forceRegenD * v * dt) / 3600.0;
            _distanceM += v * dt;
            // a jump in speed no train can produce (> 4 m/s^2: a restart, a teleport) is not a jolt - skip it
            if (_hasV && dt > 0.0 && System.Math.Abs(v - _v) / dt > 4.0) _v = v;
            if (_hasV && dt > 0.0)
            {
                double raw = (v - _v) / dt;
                double a = _a + (raw - _a) * System.Math.Min(1.0, dt / AccelTau);
                // only count jerk while moving: the final "settle" at standstill isn't felt as a jerk
                if (v > 0.5) _peakJerk = System.Math.Max(_peakJerk, System.Math.Abs(a - _a) / dt);
                _a = a;
                if (a > 0.0) _peakAccel = System.Math.Max(_peakAccel, a);
                else _peakDecel = System.Math.Max(_peakDecel, -a);
            }
            _v = v;
            _hasV = true;
            if (train.emergency && !_wasEmergency && v > 0.5) emergencies++;
            _wasEmergency = train.emergency;
            if (train.slipping) _slipSeconds += dt;
        }

        /// <summary>
        /// Ride quality for passengers. Thresholds follow common rail-comfort practice: ~0.5 m/s^3 jerk and
        /// ~1 m/s^2 deceleration are where standing passengers start to notice.
        /// </summary>
        public string ComfortRating()
        {
            double j = _peakJerk;
            double d = System.Math.Max(_peakDecel, _peakAccel);
            if (j < 0.35 && d < 0.75) return "Smooth";
            if (j < 0.7 && d < 1.0) return "Comfortable";
            if (j < 1.2 && d < 1.3) return "Noticeable jolts";
            return "Rough ride";
        }

        /// <summary>JS summarizeRunStats().regenShare</summary>
        public float RegenShare => _energyKWh > 0.0 ? (float)(_regenKWh / _energyKWh) : 0f;
        public double RegenShareExact => _energyKWh > 0.0 ? _regenKWh / _energyKWh : 0.0;
    }
}
