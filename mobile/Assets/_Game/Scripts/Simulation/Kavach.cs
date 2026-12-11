// Kavach — C# port of web/src/game/simulation/kavach.js (line by line), plus `Protection`:
// the coupling half of web SimulationDriver.protection() (Kavach/VCD -> stepTrain env).
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// Source for the numbers: RDSO/SPN/196 (Kavach specification), Annexure A2
// "Onboard Kavach configurable parameters" (Amdt-3, 2024), defaults:
//   warning at 2 km/h over the permitted speed, then brake intervention;
//   normal service brake margin 5, full service 3, emergency 2 km/h (stacked as
//   escalation steps: +5 service, +8 full service, +10 emergency); TRIP 30 m past the EoA.
//
// Speed limits use the game's own margins (owner's rule, 2026-12-10; not the RDSO
// defaults): more than 5 km/h over the limit warns the driver; more than 10 km/h over,
// Kavach takes the throttle back to 0 and applies a service brake until the train is
// down to the limit (full service if it still gains past +15). The end of authority
// keeps the tight RDSO ladder above, so the train still stops before a red signal.
//
// Computed in double like the web (see TrainSimulation.cs); KavachData keeps float
// views (permittedKmh, brakeDemand) for the HUD and old callers.

using System;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    /// <summary>Web KAVACH constants (float, for existing callers). The logic reads KavachConfig.</summary>
    public static class KavachConstants
    {
        public const float LimitWarnOver = 5f;
        public const float LimitBrakeOver = 10f;
        public const float LimitFullOver = 15f;
        public const float LimitWarnClear = 3f;
        public const float WarnOver = 2f;
        public const float ServiceOver = 5f;
        public const float FullOver = 8f;
        public const float EmergencyOver = 10f;
        public const float TripPast = 30f;
        public const float PlanDecel = 0.45f; // m/s^2
        public const float ReactionS = 6f; // 2 s warning + 4 s driver reaction
        public const float Range = 2000f; // metres the display looks ahead
    }

    /// <summary>Web KAVACH object (the defaults are the web's numbers, in double).</summary>
    public sealed class KavachConfig
    {
        // speed limits (line speed, restrictions ahead)
        public double limitWarnOver = 5;
        public double limitBrakeOver = 10;
        public double limitFullOver = 15;
        public double limitWarnClear = 3; // a warning clears only below +3, so hovering at +5 doesn't flicker the buzzer
        // end of authority (signal at danger, buffer stop): RDSO/SPN/196 defaults
        public double warnOver = 2;
        public double serviceOver = 5;
        public double fullOver = 8;
        public double emergencyOver = 10;
        public double tripPast = 30;
        public double planDecel = 0.45; // m/s² used for the braking curve (below the train's full service)
        public double reactionS = 6; // 2 s warning + 4 s driver reaction before the curve bites
        public double range = 2000; // metres the display looks ahead

        public static readonly KavachConfig Default = new KavachConfig();
    }

    public enum KavachState { Normal, Warning, Service, Full, Emergency, Trip }

    public struct KavachTarget
    {
        public float distance;
        public float kmh;
        public string label; // "PSR" | "EoA"
        public string name;
    }

    public class KavachData
    {
        public KavachState state;
        public double permittedKmhD;
        public KavachTarget? target;
        public int interventions;
        public double brakeDemandD; // 0…1 A9-equivalent
        public bool throttleOff; // take the TE/BE lever back to 0 (stepTrain env.throttleOff)
        public bool emergency;
        public bool tripped;

        public float permittedKmh { get => (float)permittedKmhD; set => permittedKmhD = value; }
        public float brakeDemand { get => (float)brakeDemandD; set => brakeDemandD = value; }
    }

    public struct KavachLimitAhead
    {
        public double distance;
        public double kmh;
        public string label;
    }

    public struct KavachRedAhead
    {
        public double distance;
        public string name;
    }

    /// <summary>Web ctx: { speedMps, front, lineLimitKmh, limitsAhead, redAhead, passedRedBy }.</summary>
    public struct KavachContext
    {
        public double speedMps;
        public double front;
        public double lineLimitKmh;
        public KavachLimitAhead[] limitsAhead;
        public KavachRedAhead? redAhead; // first signal at danger ahead (or the buffer stop), null if none
        public double passedRedBy; // metres past a red signal (0 if none)
    }

    public enum KavachEvent { None, Warn, Intervene, Trip }

    public static class Kavach
    {
        public static KavachData Create()
        {
            return new KavachData
            {
                state = KavachState.Normal,
                permittedKmhD = double.PositiveInfinity,
                target = null,
                interventions = 0,
                brakeDemandD = 0,
                throttleOff = false,
                emergency = false,
                tripped = false,
            };
        }

        /// <summary>Permitted speed (km/h) now, given a target `distance` m ahead with speed `vTkmh`.</summary>
        public static double CurveSpeed(double distance, double vTkmh, double speedMps, KavachConfig k = null)
        {
            k ??= KavachConfig.Default;
            double d = Math.Max(0, distance - speedMps * k.reactionS);
            double vt = vTkmh / 3.6;
            return Math.Sqrt(vt * vt + 2 * k.planDecel * d) * 3.6;
        }

        private static readonly KavachState[] Levels =
            { KavachState.Normal, KavachState.Warning, KavachState.Service, KavachState.Full, KavachState.Emergency };

        /// <summary>
        /// Web updateKavach. Sets k.brakeDemand (0…1 A9-equivalent), k.throttleOff, k.emergency,
        /// k.state, k.permittedKmh, k.target. Returns Intervene | Trip | Warn when that starts this step.
        /// </summary>
        public static KavachEvent Update(KavachData k, KavachContext ctx, KavachConfig cfg = null)
        {
            cfg ??= KavachConfig.Default;
            double v = ctx.speedMps * 3.6;
            // permitted speed from the speed limits, and from the end of authority, kept apart:
            // each has its own margins (see the top of this file)
            double limitPermitted = ctx.lineLimitKmh;
            double eoaPermitted = double.PositiveInfinity;
            bool hasTarget = false;
            double tDistance = 0, tKmh = 0;
            string tLabel = null, tName = null;

            void Consider(double distance, double kmh, string label, string name)
            {
                if (distance > cfg.range || distance < 0 || kmh >= ctx.lineLimitKmh) return; // only lower targets matter
                double p = CurveSpeed(distance, kmh, ctx.speedMps, cfg);
                if (!hasTarget || kmh < tKmh || p < Math.Min(limitPermitted, eoaPermitted))
                {
                    hasTarget = true;
                    tDistance = distance;
                    tKmh = kmh;
                    tLabel = label;
                    tName = name;
                }
                if (label == "EoA") eoaPermitted = Math.Min(eoaPermitted, Math.Max(kmh, p));
                else limitPermitted = Math.Min(limitPermitted, Math.Max(kmh, p));
            }

            if (ctx.limitsAhead != null)
                for (int i = 0; i < ctx.limitsAhead.Length; i++)
                    Consider(ctx.limitsAhead[i].distance, ctx.limitsAhead[i].kmh, "PSR", ctx.limitsAhead[i].label);
            if (ctx.redAhead.HasValue)
                Consider(ctx.redAhead.Value.distance, 0, "EoA", ctx.redAhead.Value.name);
            double permitted = Math.Min(limitPermitted, eoaPermitted);
            k.permittedKmhD = permitted;
            k.target = hasTarget
                ? new KavachTarget { distance = (float)tDistance, kmh = (float)tKmh, label = tLabel, name = tName }
                : (KavachTarget?)null;

            KavachState prev = k.state;
            KavachEvent evt = KavachEvent.None;
            if (ctx.passedRedBy > cfg.tripPast)
            {
                if (!k.tripped) evt = KavachEvent.Trip;
                k.tripped = true;
            }
            if (k.tripped)
            {
                k.state = KavachState.Trip;
                k.emergency = true;
                k.brakeDemandD = 1;
                k.throttleOff = true;
                return evt;
            }
            // speed limits: warn past +5, service brake past +10, full service past +15 (never emergency)
            double overLimit = v - limitPermitted;
            int limitLevel = overLimit > cfg.limitFullOver ? 3 : overLimit > cfg.limitBrakeOver ? 2 : overLimit > cfg.limitWarnOver ? 1 : 0;
            // end of authority: the RDSO ladder, up to emergency
            double overEoa = v - eoaPermitted;
            int eoaLevel = overEoa > cfg.emergencyOver ? 4 : overEoa > cfg.fullOver ? 3 : overEoa > cfg.serviceOver ? 2 : overEoa > cfg.warnOver ? 1 : 0;
            int level = Math.Max(limitLevel, eoaLevel);
            int prevLevel = Array.IndexOf(Levels, prev); // 'trip' is -1, as LEVELS.indexOf in the web
            if (prevLevel == 1 && level == 0 && overLimit > cfg.limitWarnClear) level = 1;
            // once braking, Kavach holds the brake (and the throttle at 0) until the speed is back at the permitted speed
            if (prevLevel >= 2 && v - permitted > 0) level = Math.Max(level, prevLevel);
            k.state = Levels[level];
            k.emergency = level == 4;
            k.brakeDemandD = level == 2 ? 0.45 : level >= 3 ? 1 : 0;
            k.throttleOff = level >= 2;
            if (level >= 2 && prevLevel < 2)
            {
                k.interventions++;
                evt = KavachEvent.Intervene;
            }
            else if (level == 1 && prevLevel == 0) evt = KavachEvent.Warn;
            return evt;
        }
    }

    /// <summary>SimulationDriver's per-run protection memory (web module-level `prev.lever`).</summary>
    public sealed class ProtectionState
    {
        public double prevLever;
    }

    /// <summary>
    /// The coupling half of web SimulationDriver.protection(), without toasts/audio/stats.
    /// Call once per physics step, BEFORE StepTrain, on a fresh TrainEnv, in this order:
    ///   env.mu = difficulty.adhesion ? Adhesion.ComputeMu(rain, fog (1 if weather 'fog'), sanding) : 0;
    ///   Kavach active ? StepKavach(...) : KavachInactive(k);
    ///   difficulty.vcd ? StepVcd(...) : VcdInactive(...);
    ///   if (alarm chain vent) env.ventBp = true;
    ///   then set env.curveRadius / grade / bankerTE_kN and call StepTrain.
    /// The order matters: a Kavach emergency sets the lever to 0, which the VCD then sees as a lever move.
    /// </summary>
    public static class Protection
    {
        /// <summary>Kavach is active: update it and couple it to the train (web protection(), Kavach branch).</summary>
        public static KavachEvent StepKavach(KavachData k, KavachContext ctx, TrainState train, ref TrainEnv env, KavachConfig cfg = null)
        {
            var ev = Kavach.Update(k, ctx, cfg);
            if (k.emergency && !train.emergency) TrainSimulation.ApplyEmergency(train);
            if (k.brakeDemandD > 0)
            {
                env.extraBrake = k.brakeDemandD;
                env.cutTraction = true;
            }
            if (k.throttleOff) env.throttleOff = true; // lever back to 0 until the speed is down to the limit
            return ev;
        }

        /// <summary>Kavach switched off (setting / difficulty): web protection()'s else branch.</summary>
        public static void KavachInactive(KavachData k)
        {
            if (k.state != KavachState.Normal)
            {
                k.state = KavachState.Normal;
                k.brakeDemandD = 0;
                k.throttleOff = false;
            }
        }

        /// <summary>
        /// VCD is on (difficulty.vcd): acting = the V button this step, moving the lever more than 3 %
        /// since the last move, or sanding. Applies the penalty brake and cuts traction while in penalty.
        /// </summary>
        public static VcdEvent StepVcd(VcdState v, ProtectionState p, TrainState train, bool vcdAckPressed, bool sanding, double dt, ref TrainEnv env, VcdConfig cfg = null)
        {
            bool leverMoved = Math.Abs(train.leverD - p.prevLever) > 0.03;
            if (leverMoved) p.prevLever = train.leverD;
            bool ack = vcdAckPressed || leverMoved || sanding;
            var ev = Vcd.Update(v, new VcdContext { speedKmh = train.speedMpsD * 3.6, ack = ack, leverZero = Math.Abs(train.leverD) < 0.02, dt = dt }, cfg);
            if (ev == VcdEvent.Penalty) TrainSimulation.ApplyEmergency(train);
            if (v.phase == VcdPhase.Penalty) env.cutTraction = true;
            return ev;
        }

        /// <summary>VCD off: web keeps `prev.lever` following the lever.</summary>
        public static void VcdInactive(ProtectionState p, TrainState train)
        {
            p.prevLever = train.leverD;
        }
    }
}
