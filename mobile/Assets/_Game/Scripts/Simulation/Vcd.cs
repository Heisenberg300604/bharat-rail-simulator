// Vigilance Control Device (VCD) — C# port of web/src/game/simulation/vcd.js (line by line).
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// As described for the ABB-derived WAP-7/WAG-9 (loco pilot training handbook, IRFCA):
//   • the driver must act at least every 60 s — the VCD foot switch / push button,
//     moving the throttle by more than 3 %, or sanding resets it;
//   • otherwise a buzzer and lamp warn for 8 s, then the emergency brake is applied
//     and traction goes to zero;
//   • the VCD is only active above 1.5 km/h;
//   • after a penalty: throttle to 0, wait 160 s (WAP-7/WAG-9), then reset.
//
// Timers are double: summing 1/60 s steps in float reaches 60 s one step late
// (step 3601 instead of the web's 3600), so the warning came a step after the web's.

using System;
using UnityEngine;

namespace BharatRailSim.Simulation
{
    public static class VcdConstants
    {
        public const double Cycle = 60;
        public const double Warn = 8;
        public const double ActiveAboveKmh = 1.5;
        public const double ResetWait = 160;
    }

    /// <summary>Web VCD object.</summary>
    public sealed class VcdConfig
    {
        public double cycle = VcdConstants.Cycle;
        public double warn = VcdConstants.Warn;
        public double activeAboveKmh = VcdConstants.ActiveAboveKmh;
        public double resetWait = VcdConstants.ResetWait;

        public static readonly VcdConfig Default = new VcdConfig();
    }

    public enum VcdPhase { Ok, Warning, Penalty }

    public class VcdState
    {
        public VcdPhase phase;
        public double timer;
        public double warnT;
        public double penaltyT;
        public int penalties;
    }

    /// <summary>Web ctx: { speedKmh, ack (driver acted this step), leverZero, dt }.</summary>
    public struct VcdContext
    {
        public double speedKmh;
        public bool ack;
        public bool leverZero;
        public double dt;
    }

    public enum VcdEvent { None, Warn, Penalty, Reset }

    public static class Vcd
    {
        public static VcdState Create()
        {
            return new VcdState { phase = VcdPhase.Ok, timer = 0, warnT = 0, penaltyT = 0, penalties = 0 };
        }

        /// <summary>Web updateVcd. Returns Warn | Penalty | Reset when that happens this step.</summary>
        public static VcdEvent Update(VcdState v, VcdContext ctx, VcdConfig cfg = null)
        {
            cfg ??= VcdConfig.Default;
            double dt = ctx.dt;
            if (v.phase == VcdPhase.Penalty)
            {
                v.penaltyT += dt;
                if (v.penaltyT >= cfg.resetWait && ctx.leverZero && ctx.ack)
                {
                    v.phase = VcdPhase.Ok;
                    v.timer = 0;
                    v.warnT = 0;
                    return VcdEvent.Reset;
                }
                return VcdEvent.None;
            }
            if (ctx.speedKmh <= cfg.activeAboveKmh)
            {
                v.phase = VcdPhase.Ok;
                v.timer = 0;
                v.warnT = 0;
                return VcdEvent.None;
            }
            if (ctx.ack)
            {
                v.phase = VcdPhase.Ok;
                v.timer = 0;
                v.warnT = 0;
                return VcdEvent.None;
            }
            if (v.phase == VcdPhase.Ok)
            {
                v.timer += dt;
                if (v.timer >= cfg.cycle)
                {
                    v.phase = VcdPhase.Warning;
                    v.warnT = 0;
                    return VcdEvent.Warn;
                }
                return VcdEvent.None;
            }
            v.warnT += dt;
            if (v.warnT >= cfg.warn)
            {
                v.phase = VcdPhase.Penalty;
                v.penaltyT = 0;
                v.penalties++;
                return VcdEvent.Penalty;
            }
            return VcdEvent.None;
        }

        /// <summary>Seconds left before the next event (for the HUD lamp).</summary>
        public static float SecondsLeft(VcdState v, VcdConfig cfg = null) => (float)SecondsLeftD(v, cfg);

        public static double SecondsLeftD(VcdState v, VcdConfig cfg = null)
        {
            cfg ??= VcdConfig.Default;
            if (v.phase == VcdPhase.Ok) return cfg.cycle - v.timer;
            if (v.phase == VcdPhase.Warning) return cfg.warn - v.warnT;
            return Math.Max(0, cfg.resetWait - v.penaltyT);
        }
    }
}
