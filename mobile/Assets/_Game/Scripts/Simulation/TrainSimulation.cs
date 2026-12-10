// Train physics — C# port of web/src/game/simulation/trainSimulation.js
// Pure math: no Unity imports except Mathf. Testable without a scene.
//
// Model (all forces in kN, masses in tonnes -> a = F / m gives m/s^2):
//   traction  = lever * min(startingTE_kN, power_kW / v)
//   regen     = -lever * min(regenMax_kN, power_kW / v), fades < regenFadeBelowKmh
//   resistance= RDSO Davis-type formulas + curve resistance
//   air brake = A9 handle -> BP -> BC -> braking force
//   gradient  = m * g * grade
//   a = (traction - regen - resistance - airBrake +/- gradient) / (mass * rot factor)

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
        // Loco
        public float startingTE_kN;
        public float power_kW;
        public float regenMax_kN;
        public float regenFadeBelowKmh;
        public float locoMaxKmh; // 0 = no limit

        // Loco mass (from LOCOMOTIVES)
        public LocoMassConfig loco;
        public CoachMassConfig coach;

        // TE/BE lever
        public float leverRate;
        public float teRamp_kNps;

        // A9 brake handle
        public float brakeHandleRate;

        // Air brake
        public float bpNormal;
        public float bpMinReduction;
        public float bpFullService;
        public float bpChargeRate;
        public float bpServiceRate;
        public float bpEmergencyRate;
        public float bpAlarmVentRate;
        public float tractionCutBp;

        // Brake cylinder
        public float bcPerBpDrop;
        public float bcServiceMax;
        public float bcEmergencyMax;
        public float signalTau;
        public float bcApplyTau;
        public float bcReleaseTau;
        public float decelAtEmergency;

        // Resistance (Davis formula coefficients: a + b*V + c*V^2)
        public float[] locoRes; // [a, b, c] in kgf/t
        public float[] coachRes;
        public float startResLoco_kgpt;
        public float startResCoach_kgpt;
        public float curveRes_kgpt_R;

        // Movement
        public float directionChangeMaxSpeed;
        public float stopSnapSpeed;

        // Banker
        public float bankerMassT;

        [Serializable]
        public class LocoMassConfig
        {
            public float massT;
            public float rotFactor;
        }

        [Serializable]
        public class CoachMassConfig
        {
            public float massT;
            public float rotFactor;
        }
    }

    // ───────────────────── Train mass ─────────────────────

    public struct TrainMass
    {
        public float locoT;
        public float coachT;
        public float staticT;
        public float effectiveT;
    }

    // ───────────────────── Train state ─────────────────────

    public class TrainState
    {
        public float speedMps;
        public Direction direction;
        public float routeDistance;
        public float previousRouteDistance;
        public float minDistance;
        public float maxDistance;
        public TrainMass mass;

        // Driver's controls
        public float lever;
        public float leverZeroDwell;
        public float brakeHandle;
        public bool emergency;

        // Equipment state
        public float teActual;
        public float bp;
        public float brakeSignal;
        public float bc;
        public bool tractionCut;

        // Forces (kN, for HUD)
        public float forceTraction;
        public float forceRegen;
        public float forceResistance;
        public float forceAirBrake;
        public float forceGradient;

        public float grade;

        // Stats
        public float maxSpeedReachedMps;
        public float distanceTravelled;
        public bool hitBufferStop;
        public bool slipping;

        // Computed properties (match JS getters)
        public float Throttle => Mathf.Max(lever, 0f);
        public float Brake => emergency ? 1f : brakeHandle;
    }

    // ───────────────────── Inputs ─────────────────────

    public struct TrainInputs
    {
        public bool leverUp;
        public bool leverDown;
        public bool brakeApply;
        public bool brakeRelease;
    }

    public struct TrainEnv
    {
        public float curveRadius; // Infinity for straight
        public float grade;
        public float bankerTE_kN;
        public float mu; // 0 = no adhesion model
        public float extraBrake; // 0..1, Kavach/VCD
        public bool cutTraction;
        public bool ventBp; // alarm chain pulled
    }

    // ───────────────────── Adhesion ─────────────────────

    public static class Adhesion
    {
        public const float Dry = 0.4f;
        public const float Wet = 0.25f;
        public const float Damp = 0.33f;
        public const float Sand = 0.08f;

        public static float ComputeMu(float rain = 0f, float fog = 0f, bool sanding = false)
        {
            float mu = Dry
                - (Dry - Wet) * Mathf.Min(1f, rain)
                - (Dry - Damp) * Mathf.Min(1f, fog) * (1f - Mathf.Min(1f, rain));
            if (sanding) mu = Mathf.Min(Dry + 0.02f, mu + Sand);
            return mu;
        }
    }

    // ───────────────────── Core physics ─────────────────────

    public static class TrainSimulation
    {
        private const float G = 9.81f;
        private const float KGF_PER_T_TO_KN_PER_T = G / 1000f;

        private static float Clamp(float v, float lo, float hi)
        {
            return v < lo ? lo : v > hi ? hi : v;
        }

        public static TrainMass ComputeMass(TrainConfig cfg, int coachCount)
        {
            float locoT = cfg.loco.massT + cfg.bankerMassT;
            float coachT = cfg.coach.massT * coachCount;
            return new TrainMass
            {
                locoT = locoT,
                coachT = coachT,
                staticT = locoT + coachT,
                effectiveT = locoT * cfg.loco.rotFactor + coachT * cfg.coach.rotFactor
            };
        }

        public static TrainState CreateState(float startDistance, float minDistance,
            float maxDistance, int coachCount, TrainConfig cfg)
        {
            return new TrainState
            {
                speedMps = 0f,
                direction = Direction.Forward,
                routeDistance = startDistance,
                previousRouteDistance = startDistance,
                minDistance = minDistance,
                maxDistance = maxDistance,
                mass = ComputeMass(cfg, coachCount),
                lever = 0f,
                leverZeroDwell = 0f,
                brakeHandle = 1f, // starts applied
                emergency = false,
                teActual = 0f,
                bp = cfg.bpFullService,
                brakeSignal = cfg.bcServiceMax,
                bc = cfg.bcServiceMax,
                tractionCut = false,
                grade = 0f,
                maxSpeedReachedMps = 0f,
                distanceTravelled = 0f,
                hitBufferStop = false,
                slipping = false
            };
        }

        /// <summary>Resistance to motion in kN (always opposes motion).</summary>
        public static float ResistanceKN(TrainState train, TrainConfig cfg,
            float curveRadius = float.PositiveInfinity)
        {
            float V = train.speedMps * 3.6f;
            float locoT = train.mass.locoT;
            float coachT = train.mass.coachT;

            float locoKgpt = cfg.locoRes[0] + cfg.locoRes[1] * V + cfg.locoRes[2] * V * V;
            float coachKgpt = cfg.coachRes[0] + cfg.coachRes[1] * V + cfg.coachRes[2] * V * V;

            // Starting resistance blends into Davis formula by 8 km/h
            float blend = Clamp(V / 8f, 0f, 1f);
            locoKgpt = cfg.startResLoco_kgpt * (1f - blend) + locoKgpt * blend;
            coachKgpt = cfg.startResCoach_kgpt * (1f - blend) + coachKgpt * blend;

            // 0 or less means "no curve" (a default TrainEnv has curveRadius 0; web passes Infinity)
            float curveKgpt = float.IsFinite(curveRadius) && curveRadius > 0f ? cfg.curveRes_kgpt_R / curveRadius : 0f;

            return ((locoKgpt + curveKgpt) * locoT + (coachKgpt + curveKgpt) * coachT)
                   * KGF_PER_T_TO_KN_PER_T;
        }

        /// <summary>Maximum available tractive effort (kN) at speed v (m/s).</summary>
        public static float MaxTractiveEffort(float v, TrainConfig cfg)
        {
            return Mathf.Min(cfg.startingTE_kN, cfg.power_kW / Mathf.Max(v, 0.1f));
        }

        public static float MaxRegenEffort(float v, TrainConfig cfg)
        {
            float fade = Clamp(v * 3.6f / cfg.regenFadeBelowKmh, 0f, 1f);
            return Mathf.Min(cfg.regenMax_kN, cfg.power_kW / Mathf.Max(v, 0.1f)) * fade;
        }

        /// <summary>BP target for the current A9 handle position.</summary>
        private static float BpTarget(TrainState train, TrainConfig cfg, float extraBrake = 0f)
        {
            if (train.emergency) return 0f;
            float handle = Mathf.Max(train.brakeHandle, extraBrake);
            if (handle < 0.04f) return cfg.bpNormal; // Release
            float t = (handle - 0.04f) / 0.96f;
            return cfg.bpMinReduction + (cfg.bpFullService - cfg.bpMinReduction) * t;
        }

        /// <summary>Human label for the A9 handle position.</summary>
        public static string BrakeHandleLabel(TrainState train)
        {
            if (train.emergency) return "Emergency";
            if (train.brakeHandle < 0.04f) return "Release";
            if (train.brakeHandle < 0.2f) return "Min. reduction";
            if (train.brakeHandle < 0.95f) return "Service";
            return "Full service";
        }

        /// <summary>
        /// Advance the train by one fixed timestep. Line-by-line port of the JS version.
        /// </summary>
        public static void StepTrain(TrainState train, TrainInputs input,
            float dt, TrainConfig cfg, TrainEnv env = default)
        {
            // --- 1. Driver's controls -----------------------------------------------
            if (input.leverUp || input.leverDown)
            {
                float dir = input.leverUp ? 1f : -1f;
                float next = train.lever + dir * cfg.leverRate * dt;
                if (Mathf.Sign(train.lever) != 0f &&
                    Mathf.Sign(next) != Mathf.Sign(train.lever))
                {
                    train.lever = 0f;
                    train.leverZeroDwell = 0.35f;
                }
                else if (train.lever == 0f && train.leverZeroDwell > 0f)
                {
                    train.leverZeroDwell -= dt;
                }
                else
                {
                    train.lever = Clamp(next, -1f, 1f);
                }
            }
            else
            {
                train.leverZeroDwell = 0f;
            }

            if (input.brakeApply) train.brakeHandle += cfg.brakeHandleRate * dt;
            if (input.brakeRelease) train.brakeHandle -= cfg.brakeHandleRate * dt;
            train.brakeHandle = Clamp(train.brakeHandle, 0f, 1f);

            // --- 2. Air brake: BP -> (propagation) -> BC ----------------------------
            bool vent = env.ventBp && !train.emergency;
            float bpT = vent ? 0f : BpTarget(train, cfg, env.extraBrake);
            float rate;
            if (train.emergency) rate = cfg.bpEmergencyRate;
            else if (vent) rate = cfg.bpAlarmVentRate > 0f ? cfg.bpAlarmVentRate : 0.5f;
            else rate = bpT > train.bp ? cfg.bpChargeRate : cfg.bpServiceRate;

            float dBp = bpT - train.bp;
            train.bp += Clamp(dBp, -rate * dt, rate * dt);

            float bcDemand;
            if (train.emergency)
            {
                bcDemand = cfg.bcEmergencyMax;
            }
            else
            {
                bcDemand = Clamp(
                    cfg.bcPerBpDrop * (cfg.bpNormal - train.bp - 0.1f),
                    0f, cfg.bcServiceMax);
            }

            train.brakeSignal += (bcDemand - train.brakeSignal)
                                 * Mathf.Min(1f, dt / cfg.signalTau);
            float tau = train.brakeSignal > train.bc ? cfg.bcApplyTau : cfg.bcReleaseTau;
            train.bc += (train.brakeSignal - train.bc) * Mathf.Min(1f, dt / tau);

            // --- 3. Traction / regen (with interlocks) ------------------------------
            float v = train.speedMps;
            train.tractionCut = train.emergency || train.bp < cfg.tractionCutBp || env.cutTraction;

            float teTarget = 0f;
            if (train.direction != Direction.Neutral)
            {
                bool overMax = cfg.locoMaxKmh > 0f && v * 3.6f >= cfg.locoMaxKmh;
                if (train.lever > 0f && !train.tractionCut && !overMax)
                    teTarget = train.lever * MaxTractiveEffort(v, cfg);
                if (train.lever < 0f)
                    teTarget = train.lever * MaxRegenEffort(v, cfg);
            }

            float ramp = cfg.teRamp_kNps * dt * (teTarget == 0f ? 2f : 1f);
            train.teActual += Clamp(teTarget - train.teActual, -ramp, ramp);
            if (train.lever > 0f && train.teActual < 0f) train.teActual = 0f;
            if (train.teActual < 0f)
                train.teActual = Mathf.Max(train.teActual, -MaxRegenEffort(v, cfg));

            // --- 3b. Adhesion (optional) --------------------------------------------
            train.slipping = false;
            if (env.mu > 0f)
            {
                float fAdh = env.mu * cfg.loco.massT * G;
                if (train.teActual > fAdh)
                {
                    train.slipping = true;
                    train.teActual = fAdh * 0.85f;
                }
                else if (train.teActual < -fAdh)
                {
                    train.slipping = true;
                    train.teActual = -fAdh * 0.85f;
                }
            }

            // --- 4. Forces -> acceleration ------------------------------------------
            float banker = (train.lever > 0f && !train.tractionCut &&
                            train.direction != Direction.Neutral)
                ? Mathf.Max(0f, env.bankerTE_kN) * train.lever
                : 0f;

            float traction = Mathf.Max(train.teActual, 0f) + banker;
            float regen = Mathf.Max(-train.teActual, 0f);
            float resistance = ResistanceKN(train, cfg, env.curveRadius);
            float airBrake = (train.bc / cfg.bcEmergencyMax)
                             * cfg.decelAtEmergency * train.mass.staticT;

            train.grade = env.grade;
            float travelSign = train.direction == Direction.Reverse ? -1f : 1f;
            float gradient = -train.mass.staticT * G * train.grade * travelSign;

            train.forceTraction = traction;
            train.forceRegen = regen;
            train.forceResistance = resistance;
            train.forceAirBrake = airBrake;
            train.forceGradient = gradient;

            float driving = traction + Mathf.Max(gradient, 0f);
            float retarding = regen + resistance + airBrake + Mathf.Max(-gradient, 0f);

            float newV;
            if (v == 0f && driving <= retarding)
            {
                newV = 0f; // static: brakes/resistance hold the train
            }
            else
            {
                newV = v + (driving - retarding) / train.mass.effectiveT * dt;
            }

            if (newV < 0f) newV = 0f;
            if (newV < cfg.stopSnapSpeed && driving <= retarding) newV = 0f;
            if (train.emergency && newV == 0f && train.brakeHandle < 0.04f)
                train.emergency = false;

            // --- 5. Move along the route --------------------------------------------
            float moveSign = train.direction == Direction.Reverse ? -1f : 1f;
            float ds = (v + newV) / 2f * dt;
            train.previousRouteDistance = train.routeDistance;
            train.routeDistance += moveSign * ds;
            train.distanceTravelled += ds;
            train.speedMps = newV;

            train.hitBufferStop = false;
            if (train.routeDistance > train.maxDistance)
            {
                train.routeDistance = train.maxDistance;
                train.speedMps = 0f;
                train.hitBufferStop = true;
            }
            else if (train.routeDistance < train.minDistance)
            {
                train.routeDistance = train.minDistance;
                train.speedMps = 0f;
                train.hitBufferStop = true;
            }

            if (train.speedMps > train.maxSpeedReachedMps)
                train.maxSpeedReachedMps = train.speedMps;
        }

        /// <summary>Emergency brake: vents BP and cuts traction.</summary>
        public static void ApplyEmergency(TrainState train)
        {
            train.emergency = true;
            train.brakeHandle = 1f;
            train.lever = 0f;
        }

        /// <summary>Reverser: F -> N -> R. Only when stopped with lever at 0.</summary>
        public static (bool ok, string message) CycleDirection(TrainState train, TrainConfig cfg)
        {
            if (train.speedMps > cfg.directionChangeMaxSpeed)
                return (false, "Stop the train before changing direction");
            if (train.lever > 0.02f)
                return (false, "Bring the TE/BE lever to 0 before using the reverser");

            train.direction = train.direction switch
            {
                Direction.Forward => Direction.Neutral,
                Direction.Neutral => Direction.Reverse,
                Direction.Reverse => Direction.Forward,
                _ => Direction.Neutral
            };

            string label = train.direction switch
            {
                Direction.Forward => "Forward",
                Direction.Neutral => "Neutral",
                Direction.Reverse => "Reverse",
                _ => "Unknown"
            };
            return (true, $"Reverser: {label}");
        }

        /// <summary>
        /// Estimated stopping distance from current speed with full-service brake.
        /// </summary>
        public static float EstimateStoppingDistance(TrainState train, TrainConfig cfg)
        {
            float v = train.speedMps;
            if (v < 0.1f) return 0f;

            float travelSign = train.direction == Direction.Reverse ? -1f : 1f;
            float gradeDecel = G * train.grade * travelSign * train.mass.staticT
                               / train.mass.effectiveT;
            float decel = Mathf.Max(0.05f,
                (cfg.bcServiceMax / cfg.bcEmergencyMax) * cfg.decelAtEmergency
                + ResistanceKN(train, cfg) / train.mass.effectiveT
                + gradeDecel);
            float buildUp = Mathf.Max(0f,
                (cfg.bcServiceMax - train.bc) / cfg.bcServiceMax) * 3f;

            return v * buildUp * 0.6f + v * v / (2f * decel);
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

        /// <summary>Next lower restriction ahead of the front.</summary>
        public static SpeedLimit? NextSpeedLimit(SpeedLimit[] limits,
            float front, float currentLimit)
        {
            for (int i = 0; i < limits.Length; i++)
            {
                if (limits[i].from > front && limits[i].kmh < currentLimit)
                    return limits[i];
            }
            return null;
        }
    }

    // ───────────────────── Speed limit data ─────────────────────

    [Serializable]
    public struct SpeedLimit
    {
        public float from;
        public float to;
        public float kmh;
        public string reason;
    }

    // ───────────────────── Fixed timestep driver ─────────────────────

    public class FixedStepper
    {
        private float accumulator;
        private readonly float fixedDt;
        private readonly float maxFrameDelta;

        public FixedStepper(float fixedDt, float maxFrameDelta)
        {
            this.fixedDt = fixedDt;
            this.maxFrameDelta = maxFrameDelta;
        }

        public (float alpha, int steps) Advance(float frameDelta, Action<float> step)
        {
            accumulator += Mathf.Clamp(frameDelta, 0f, maxFrameDelta);
            int steps = 0;
            while (accumulator >= fixedDt)
            {
                step(fixedDt);
                accumulator -= fixedDt;
                steps++;
            }
            return (accumulator / fixedDt, steps);
        }

        public void Reset() => accumulator = 0f;
    }
}
