// Train physics — C# port of web/src/game/simulation/trainSimulation.js (line by line).
// Pure math: no Unity imports except Mathf. Testable without a scene.
//
// Model (all forces in kN, masses in tonnes -> a = F / m gives m/s^2):
//   traction  = lever * min(startingTE_kN, power_kW / v)        tractive-effort curve
//   regen     = -lever * min(regenMax_kN, power_kW / v), fades below regenFadeBelowKmh
//   resistance= RDSO Davis-type formulas + curve resistance
//   air brake = A9 handle -> brake pipe (BP) -> brake cylinder (BC) (with propagation delay)
//   gradient  = m * g * grade, helps downhill
//   a = (traction - regen - resistance - airBrake +/- gradient) / (mass * rotating-mass factor)
// No roll-back: a train stopped on a rising gradient is held (as if braked).
// Speed is always >= 0; `direction` (the reverser) says which way we move.
//
// Precision: the state is kept in double, exactly like the web game's JS numbers, and every
// step is computed in double (config floats are widened first). Callers see float properties
// (speedMps, routeDistance, lever, bp, bc ...) as before; the `...D` fields are the real state.
// Why: the golden tests replay long runs step by step against the web, and in float the
// accumulated state shifts threshold crossings (Kavach levels, stop snap) by a step.

using System;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    // ───────────────────── Enums ─────────────────────

    public enum Direction { Forward = 1, Neutral = 0, Reverse = -1 }

    // ───────────────────── Config (loaded from JSON) ─────────────────────

    [Serializable]
    public class TrainConfig
    {
        // double, like the web's numbers: 0.45f is 0.449999988…, and over a 20-minute run that drift
        // (a few mm of position) is more than the recorded web runs allow (Tests/EditMode/RecordedRunTests.cs).
        // Loco
        public double startingTE_kN;
        public double power_kW;
        public double regenMax_kN;
        public double regenFadeBelowKmh;
        public double locoMaxKmh; // 0 = no limit (web: undefined)

        // Loco mass (from LOCOMOTIVES)
        public LocoMassConfig loco;
        public CoachMassConfig coach;

        // TE/BE lever
        public double leverRate;
        public double teRamp_kNps;

        // A9 brake handle
        public double brakeHandleRate;

        // Air brake
        public double bpNormal;
        public double bpMinReduction;
        public double bpFullService;
        public double bpChargeRate;
        public double bpServiceRate;
        public double bpEmergencyRate;
        public double bpAlarmVentRate; // 0 = missing (web: `?? 0.5`)
        public double tractionCutBp;

        // Brake cylinder
        public double bcPerBpDrop;
        public double bcServiceMax;
        public double bcEmergencyMax;
        public double signalTau;
        public double bcApplyTau;
        public double bcReleaseTau;
        public double decelAtEmergency;

        // Resistance (Davis formula coefficients: a + b*V + c*V^2)
        public double[] locoRes; // [a, b, c] in kgf/t
        public double[] coachRes;
        public double startResLoco_kgpt;
        public double startResCoach_kgpt;
        public double curveRes_kgpt_R;

        // Movement
        public double directionChangeMaxSpeed;
        public double stopSnapSpeed;

        // Banking locos at the rear count as loco mass (web gameStore: trainCfgWithBanker)
        public double bankerMassT;

        [Serializable]
        public class LocoMassConfig
        {
            public double massT;
            public double rotFactor;
        }

        [Serializable]
        public class CoachMassConfig
        {
            public double massT;
            public double rotFactor;
        }
    }

    // ───────────────────── Train mass ─────────────────────

    public struct TrainMass
    {
        public double locoT;
        public double coachT;
        public double staticT;
        public double effectiveT;
    }

    // ───────────────────── Train state ─────────────────────

    public class TrainState
    {
        // The state (double, like the web). Use these for anything that compares with the web.
        public double speedMpsD;
        public double routeDistanceD; // locomotive front, metres along the route
        public double previousRouteDistanceD;
        public double leverD; // TE/BE lever: +1 full traction … 0 … −1 full regen braking
        public double leverZeroDwellD;
        public double brakeHandleD; // A9: 0 = release … 1 = full service; starts applied
        public double teActualD; // kN, +traction / −regen (ramps towards the lever)
        public double bpD; // brake pipe pressure, kg/cm²
        public double brakeSignalD; // BC demand after propagation delay
        public double bcD; // brake cylinder pressure, kg/cm²
        public double gradeD; // average gradient under the train (rise per metre, + = uphill ahead)
        public double maxSpeedReachedMpsD;
        public double distanceTravelledD;
        // forces for the HUD (kN)
        public double forceTractionD;
        public double forceRegenD;
        public double forceResistanceD;
        public double forceAirBrakeD;
        public double forceGradientD;

        public Direction direction;
        public float minDistance;
        public float maxDistance;
        public TrainMass mass;
        public bool emergency;
        public bool tractionCut;
        public bool hitBufferStop;
        public bool slipping; // wheels slipping (adhesion model)

        // Float views for callers (HUD, journey, audio ...)
        public float speedMps { get => (float)speedMpsD; set => speedMpsD = value; }
        public float routeDistance { get => (float)routeDistanceD; set => routeDistanceD = value; }
        public float previousRouteDistance { get => (float)previousRouteDistanceD; set => previousRouteDistanceD = value; }
        public float lever { get => (float)leverD; set => leverD = value; }
        public float leverZeroDwell { get => (float)leverZeroDwellD; set => leverZeroDwellD = value; }
        public float brakeHandle { get => (float)brakeHandleD; set => brakeHandleD = value; }
        public float teActual { get => (float)teActualD; set => teActualD = value; }
        public float bp { get => (float)bpD; set => bpD = value; }
        public float brakeSignal { get => (float)brakeSignalD; set => brakeSignalD = value; }
        public float bc { get => (float)bcD; set => bcD = value; }
        public float grade { get => (float)gradeD; set => gradeD = value; }
        public float maxSpeedReachedMps { get => (float)maxSpeedReachedMpsD; set => maxSpeedReachedMpsD = value; }
        public float distanceTravelled { get => (float)distanceTravelledD; set => distanceTravelledD = value; }
        public float forceTraction { get => (float)forceTractionD; set => forceTractionD = value; }
        public float forceRegen { get => (float)forceRegenD; set => forceRegenD = value; }
        public float forceResistance { get => (float)forceResistanceD; set => forceResistanceD = value; }
        public float forceAirBrake { get => (float)forceAirBrakeD; set => forceAirBrakeD = value; }
        public float forceGradient { get => (float)forceGradientD; set => forceGradientD = value; }

        // Compatibility helpers for HUD/audio (0..1), the web getters
        public float Throttle => (float)Math.Max(leverD, 0.0);
        public float Brake => emergency ? 1f : (float)brakeHandleD;
        /// <summary>Web getter `brakeEffective`: BC as a fraction of the emergency maximum.</summary>
        public float BrakeEffective(TrainConfig cfg) => (float)TrainSimulation.Clamp(bcD / cfg.bcEmergencyMax, 0.0, 1.0);
    }

    // ───────────────────── Inputs ─────────────────────

    public struct TrainInputs
    {
        public bool leverUp;
        public bool leverDown;
        public bool brakeApply;
        public bool brakeRelease;
    }

    /// <summary>
    /// The web `env` of stepTrain, at the train's position. Defaults read like the web's missing fields:
    /// curveRadius 0 (or Infinity) = straight; mu 0 = no adhesion model; extraBrake 0.
    /// </summary>
    public struct TrainEnv
    {
        public double curveRadius; // m; 0 or Infinity = straight
        public double grade; // average rise per metre under the train (+ = climbing in the +s direction)
        public double bankerTE_kN; // extra push from banking locos at the rear
        public double mu; // wheel–rail adhesion; 0 = no slip model
        public double extraBrake; // 0..1 brake demand applied by Kavach/VCD
        public bool cutTraction; // traction interlock
        public bool throttleOff; // Kavach has taken the throttle: lever winds back to 0, no notching up (regen allowed)
        public bool ventBp; // alarm chain pulled: the coach's vent valve drains the BP
    }

    // ───────────────────── Adhesion ─────────────────────

    /// <summary>
    /// Wheel–rail adhesion µ (game model — no official Indian Railways figures were found).
    /// Dry ≈ 0.40, wet rail ≈ 0.25, morning dew/fog a little lower than dry; sand adds ~0.08.
    /// </summary>
    public static class Adhesion
    {
        public const double Dry = 0.4;
        public const double Wet = 0.25;
        public const double Damp = 0.33;
        public const double Sand = 0.08;

        /// <summary>Web adhesionMu({ rain, fog, sanding }).</summary>
        public static double ComputeMu(double rain = 0.0, double fog = 0.0, bool sanding = false)
        {
            double mu = Dry - (Dry - Wet) * Math.Min(1.0, rain) - (Dry - Damp) * Math.Min(1.0, fog) * (1.0 - Math.Min(1.0, rain));
            if (sanding) mu = Math.Min(Dry + 0.02, mu + Sand);
            return mu;
        }
    }

    // ───────────────────── Core physics ─────────────────────

    public static class TrainSimulation
    {
        private const double G = 9.81;
        private const double KGF_PER_T_TO_KN_PER_T = G / 1000; // 1 kgf/t = 0.00981 kN/t

        internal static double Clamp(double v, double lo, double hi)
        {
            return v < lo ? lo : v > hi ? hi : v;
        }

        public static TrainMass ComputeMass(TrainConfig cfg, int coachCount)
        {
            double locoT = (double)cfg.loco.massT + cfg.bankerMassT; // banking locos at the rear count as loco mass
            double coachT = (double)cfg.coach.massT * coachCount;
            return new TrainMass
            {
                locoT = locoT,
                coachT = coachT,
                staticT = locoT + coachT,
                effectiveT = locoT * cfg.loco.rotFactor + coachT * cfg.coach.rotFactor,
            };
        }

        public static TrainState CreateState(float startDistance, float minDistance,
            float maxDistance, int coachCount, TrainConfig cfg)
        {
            return new TrainState
            {
                speedMpsD = 0,
                direction = Direction.Forward,
                routeDistanceD = startDistance,
                previousRouteDistanceD = startDistance,
                minDistance = minDistance,
                maxDistance = maxDistance,
                mass = ComputeMass(cfg, coachCount),
                leverD = 0,
                leverZeroDwellD = 0,
                brakeHandleD = 1, // starts applied
                emergency = false,
                teActualD = 0,
                bpD = cfg.bpFullService,
                brakeSignalD = cfg.bcServiceMax,
                bcD = cfg.bcServiceMax,
                tractionCut = false,
                gradeD = 0,
                maxSpeedReachedMpsD = 0,
                distanceTravelledD = 0,
                hitBufferStop = false,
                slipping = false,
            };
        }

        private static bool IsStraight(double curveRadius) => !(curveRadius > 0) || double.IsInfinity(curveRadius);

        /// <summary>Resistance to motion in kN (always opposes motion). curveRadius in m; 0 or Infinity = straight.</summary>
        public static double ResistanceKN(TrainState train, TrainConfig cfg, double curveRadius = double.PositiveInfinity)
        {
            double V = train.speedMpsD * 3.6;
            double locoT = train.mass.locoT;
            double coachT = train.mass.coachT;
            double locoKgpt = (double)cfg.locoRes[0] + (double)cfg.locoRes[1] * V + (double)cfg.locoRes[2] * V * V;
            double coachKgpt = (double)cfg.coachRes[0] + (double)cfg.coachRes[1] * V + (double)cfg.coachRes[2] * V * V;
            // Starting resistance (bearings, grease) blends into the formula by 8 km/h
            double blend = Clamp(V / 8, 0, 1);
            locoKgpt = cfg.startResLoco_kgpt * (1 - blend) + locoKgpt * blend;
            coachKgpt = cfg.startResCoach_kgpt * (1 - blend) + coachKgpt * blend;
            double curveKgpt = IsStraight(curveRadius) ? 0 : cfg.curveRes_kgpt_R / curveRadius;
            return ((locoKgpt + curveKgpt) * locoT + (coachKgpt + curveKgpt) * coachT) * KGF_PER_T_TO_KN_PER_T;
        }

        /// <summary>Maximum available tractive effort (kN) at speed v (m/s).</summary>
        public static double MaxTractiveEffort(double v, TrainConfig cfg)
        {
            return Math.Min((double)cfg.startingTE_kN, cfg.power_kW / Math.Max(v, 0.1));
        }

        public static double MaxRegenEffort(double v, TrainConfig cfg)
        {
            double fade = Clamp(v * 3.6 / cfg.regenFadeBelowKmh, 0, 1);
            return Math.Min((double)cfg.regenMax_kN, cfg.power_kW / Math.Max(v, 0.1)) * fade;
        }

        /// <summary>BP target for the current A9 handle position.</summary>
        private static double BpTarget(TrainState train, TrainConfig cfg, double extraBrake)
        {
            if (train.emergency) return 0;
            double handle = Math.Max(train.brakeHandleD, extraBrake); // Kavach can apply the brake on its own
            if (handle < 0.04) return cfg.bpNormal; // Release
            double t = (handle - 0.04) / 0.96; // Minimum reduction … Full service
            return cfg.bpMinReduction + ((double)cfg.bpFullService - cfg.bpMinReduction) * t;
        }

        /// <summary>Human label for the A9 handle position.</summary>
        public static string BrakeHandleLabel(TrainState train)
        {
            if (train.emergency) return "Emergency";
            if (train.brakeHandleD < 0.04) return "Release";
            if (train.brakeHandleD < 0.2) return "Min. reduction";
            if (train.brakeHandleD < 0.95) return "Service";
            return "Full service";
        }

        /// <summary>
        /// Advance the train by one fixed step (web stepTrain).
        /// input: held keys; env: see TrainEnv.
        /// </summary>
        public static void StepTrain(TrainState train, TrainInputs input,
            double dt, TrainConfig cfg, TrainEnv env = default)
        {
            double leverRate = cfg.leverRate;
            double brakeHandleRate = cfg.brakeHandleRate;

            // --- 1. Driver's controls -------------------------------------------------
            bool leverUp = input.leverUp && !env.throttleOff;
            if (env.throttleOff && train.leverD > 0 && !input.leverDown)
            {
                train.leverD = Math.Max(0, train.leverD - leverRate * dt);
                train.leverZeroDwellD = 0;
            }
            else if (leverUp || input.leverDown)
            {
                double dir = leverUp ? 1 : -1;
                double next = train.leverD + dir * leverRate * dt;
                // Like the real lever, it pauses at 0 (the "off" detent) before regen/traction
                // (Math.Sign, not Mathf.Sign: JS Math.sign(0) is 0)
                if (Math.Sign(train.leverD) != 0 && Math.Sign(next) != Math.Sign(train.leverD))
                {
                    train.leverD = 0;
                    train.leverZeroDwellD = 0.35;
                }
                else if (train.leverD == 0 && train.leverZeroDwellD > 0)
                {
                    train.leverZeroDwellD -= dt;
                }
                else
                {
                    train.leverD = Clamp(next, -1, 1);
                }
            }
            else
            {
                train.leverZeroDwellD = 0;
            }
            if (input.brakeApply) train.brakeHandleD += brakeHandleRate * dt;
            if (input.brakeRelease) train.brakeHandleD -= brakeHandleRate * dt;
            train.brakeHandleD = Clamp(train.brakeHandleD, 0, 1);

            // --- 2. Air brake: BP → (propagation) → BC ---------------------------------
            // an open alarm-chain vent valve (ACP) drains the brake pipe until it is reset
            bool vent = env.ventBp && !train.emergency;
            double bpT = vent ? 0 : BpTarget(train, cfg, env.extraBrake);
            double rate = train.emergency ? cfg.bpEmergencyRate
                : vent ? (cfg.bpAlarmVentRate > 0 ? cfg.bpAlarmVentRate : 0.5)
                : bpT > train.bpD ? cfg.bpChargeRate : cfg.bpServiceRate;
            double dBp = bpT - train.bpD;
            train.bpD += Clamp(dBp, -rate * dt, rate * dt);
            double bcDemand = train.emergency
                ? cfg.bcEmergencyMax
                : Clamp(cfg.bcPerBpDrop * (cfg.bpNormal - train.bpD - 0.1), 0, cfg.bcServiceMax);
            train.brakeSignalD += (bcDemand - train.brakeSignalD) * Math.Min(1, dt / cfg.signalTau);
            double tau = train.brakeSignalD > train.bcD ? cfg.bcApplyTau : cfg.bcReleaseTau;
            train.bcD += (train.brakeSignalD - train.bcD) * Math.Min(1, dt / tau);

            // --- 3. Traction / regen (with interlocks) ---------------------------------
            double v = train.speedMpsD;
            train.tractionCut = train.emergency || train.bpD < cfg.tractionCutBp || env.cutTraction;
            double teTarget = 0;
            if (train.direction != Direction.Neutral)
            {
                // traction also cuts out above the loco's maximum speed (WAG-9: 100 km/h)
                bool overMax = cfg.locoMaxKmh != 0 && v * 3.6 >= cfg.locoMaxKmh;
                if (train.leverD > 0 && !train.tractionCut && !overMax) teTarget = train.leverD * MaxTractiveEffort(v, cfg);
                if (train.leverD < 0) teTarget = train.leverD * MaxRegenEffort(v, cfg);
            }
            double ramp = cfg.teRamp_kNps * dt * (teTarget == 0 ? 2 : 1);
            train.teActualD += Clamp(teTarget - train.teActualD, -ramp, ramp);
            if (train.leverD > 0 && train.teActualD < 0) train.teActualD = 0;
            // regen can never exceed what is available at this speed
            if (train.teActualD < 0) train.teActualD = Math.Max(train.teActualD, -MaxRegenEffort(v, cfg));

            // --- 3b. Adhesion (optional): wheel–rail grip limits traction and regen ----
            // F_adh = µ × loco weight. Beyond it the wheels slip (or slide under regen):
            // the slip control cuts effort back below the limit. Sand raises µ.
            train.slipping = false;
            if (env.mu > 0)
            {
                double fAdh = env.mu * cfg.loco.massT * G;
                if (train.teActualD > fAdh)
                {
                    train.slipping = true;
                    train.teActualD = fAdh * 0.85;
                }
                else if (train.teActualD < -fAdh)
                {
                    train.slipping = true;
                    train.teActualD = -fAdh * 0.85;
                }
            }

            // --- 4. Forces → acceleration ----------------------------------------------
            double banker = train.leverD > 0 && !train.tractionCut && train.direction != Direction.Neutral
                ? Math.Max(0, env.bankerTE_kN) * train.leverD
                : 0;
            double traction = Math.Max(train.teActualD, 0) + banker;
            double regen = Math.Max(-train.teActualD, 0);
            double resistance = ResistanceKN(train, cfg, env.curveRadius);
            double airBrake = train.bcD / cfg.bcEmergencyMax * cfg.decelAtEmergency * train.mass.staticT; // kN (t·m/s²)
            // gravity along the direction of travel: + helps (downhill), − holds back (uphill)
            train.gradeD = env.grade;
            double travelSign = train.direction == Direction.Reverse ? -1 : 1;
            double gradient = -train.mass.staticT * G * train.gradeD * travelSign;
            train.forceTractionD = traction;
            train.forceRegenD = regen;
            train.forceResistanceD = resistance;
            train.forceAirBrakeD = airBrake;
            train.forceGradientD = gradient;

            double driving = traction + Math.Max(gradient, 0);
            double retarding = regen + resistance + airBrake + Math.Max(-gradient, 0);
            double newV;
            if (v == 0 && driving <= retarding)
                newV = 0; // static: brakes/resistance hold the train
            else
                newV = v + (driving - retarding) / train.mass.effectiveT * dt;
            if (newV < 0) newV = 0;
            if (newV < cfg.stopSnapSpeed && driving <= retarding) newV = 0;
            if (train.emergency && newV == 0 && train.brakeHandleD < 0.04) train.emergency = false; // reset once stopped & handle released

            // --- 5. Move along the route ------------------------------------------------
            double moveSign = train.direction == Direction.Reverse ? -1 : 1;
            double ds = (v + newV) / 2 * dt;
            train.previousRouteDistanceD = train.routeDistanceD;
            train.routeDistanceD += moveSign * ds;
            train.distanceTravelledD += ds;
            train.speedMpsD = newV;

            train.hitBufferStop = false;
            if (train.routeDistanceD > train.maxDistance)
            {
                train.routeDistanceD = train.maxDistance;
                train.speedMpsD = 0;
                train.hitBufferStop = true;
            }
            else if (train.routeDistanceD < train.minDistance)
            {
                train.routeDistanceD = train.minDistance;
                train.speedMpsD = 0;
                train.hitBufferStop = true;
            }
            if (train.speedMpsD > train.maxSpeedReachedMpsD) train.maxSpeedReachedMpsD = train.speedMpsD;
        }

        /// <summary>Emergency brake: vents the brake pipe and cuts traction.</summary>
        public static void ApplyEmergency(TrainState train)
        {
            train.emergency = true;
            train.brakeHandleD = 1;
            train.leverD = 0;
        }

        /// <summary>
        /// Reverser: Forward → Neutral → Reverse. Only when stopped with the lever at 0,
        /// exactly like the real interlock.
        /// </summary>
        public static (bool ok, string message) CycleDirection(TrainState train, TrainConfig cfg)
        {
            if (train.speedMpsD > cfg.directionChangeMaxSpeed)
                return (false, "Stop the train before changing direction");
            if (train.leverD > 0.02)
                return (false, "Bring the TE/BE lever to 0 before using the reverser");

            train.direction = train.direction switch
            {
                Direction.Forward => Direction.Neutral,
                Direction.Neutral => Direction.Reverse,
                _ => Direction.Forward,
            };
            string label = train.direction switch
            {
                Direction.Forward => "Forward",
                Direction.Neutral => "Neutral",
                _ => "Reverse",
            };
            return (true, $"Reverser: {label}");
        }

        /// <summary>
        /// Distance needed to stop from the current speed with full-service air brake
        /// (+ current regen), including the time for the brakes to build up (HUD).
        /// </summary>
        public static float EstimateStoppingDistance(TrainState train, TrainConfig cfg) => (float)EstimateStoppingDistanceD(train, cfg);

        public static double EstimateStoppingDistanceD(TrainState train, TrainConfig cfg)
        {
            double v = train.speedMpsD;
            if (v < 0.1) return 0;
            double travelSign = train.direction == Direction.Reverse ? -1 : 1;
            double gradeDecel = G * train.gradeD * travelSign * train.mass.staticT / train.mass.effectiveT; // + uphill helps stop
            double decel = Math.Max(0.05, (double)cfg.bcServiceMax / cfg.bcEmergencyMax * cfg.decelAtEmergency + ResistanceKN(train, cfg) / train.mass.effectiveT + gradeDecel);
            double buildUp = Math.Max(0, (cfg.bcServiceMax - train.bcD) / cfg.bcServiceMax) * 3; // seconds until brakes are fully on
            return v * buildUp * 0.6 + v * v / (2 * decel);
        }

        /// <summary>Speed limit (km/h) that applies to a train spanning [rear, front].</summary>
        public static float SpeedLimitFor(SpeedLimit[] limits, float rear, float front)
        {
            float limit = float.PositiveInfinity;
            for (int i = 0; i < limits.Length; i++)
            {
                if (limits[i].to > rear && limits[i].from < front)
                    limit = Mathf.Min(limit, limits[i].kmh);
            }
            return limit;
        }

        /// <summary>Next lower restriction ahead of the front, for HUD warnings (web nextSpeedLimit).</summary>
        public static NextSpeedLimitInfo? NextSpeedLimit(SpeedLimit[] limits, float front, float currentLimit)
        {
            for (int i = 0; i < limits.Length; i++)
            {
                if (limits[i].from > front && limits[i].kmh < currentLimit)
                    return new NextSpeedLimitInfo { kmh = limits[i].kmh, distance = (float)(limits[i].from - front), reason = limits[i].reason };
            }
            return null;
        }
    }

    // ───────────────────── Speed limit data ─────────────────────

    [Serializable]
    public struct SpeedLimit
    {
        // double: a boundary like 8777.291666666668 m is 2 mm off in float, which shows in Kavach's
        // distance to the next restriction
        public double from;
        public double to;
        public float kmh;
        public string reason;
    }

    /// <summary>Web nextSpeedLimit result: { kmh, distance, reason }.</summary>
    public struct NextSpeedLimitInfo
    {
        public float kmh;
        public float distance;
        public string reason;
    }

    // ───────────────────── Fixed timestep driver ─────────────────────

    /// <summary>Web createFixedStepper(fixedDt, maxFrameDelta).</summary>
    public class FixedStepper
    {
        private double accumulator;
        private readonly double fixedDt;
        private readonly double maxFrameDelta;

        public FixedStepper(float fixedDt, float maxFrameDelta)
        {
            this.fixedDt = fixedDt;
            this.maxFrameDelta = maxFrameDelta;
        }

        public (float alpha, int steps) Advance(float frameDelta, Action<float> step)
        {
            accumulator += Math.Min(Math.Max((double)frameDelta, 0), maxFrameDelta);
            int steps = 0;
            while (accumulator >= fixedDt)
            {
                step((float)fixedDt);
                accumulator -= fixedDt;
                steps++;
            }
            return ((float)(accumulator / fixedDt), steps);
        }

        public void Reset() => accumulator = 0;
    }
}
