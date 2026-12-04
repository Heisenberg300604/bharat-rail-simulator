// Vigilance Control Device (VCD) — C# port of web/src/game/simulation/vcd.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// WAP-7/WAG-9: driver must act every 60 s. After 8 s warning, emergency brake.
// Active above 1.5 km/h. After penalty: lever to 0, wait 160 s, then reset.

using UnityEngine;

namespace BharatRailSim.Simulation
{
    public static class VcdConstants
    {
        public const float Cycle = 60f;
        public const float Warn = 8f;
        public const float ActiveAboveKmh = 1.5f;
        public const float ResetWait = 160f;
    }

    public enum VcdPhase { Ok, Warning, Penalty }

    public class VcdState
    {
        public VcdPhase phase;
        public float timer;
        public float warnT;
        public float penaltyT;
        public int penalties;
    }

    public struct VcdContext
    {
        public float speedKmh;
        public bool ack;       // driver acted this step
        public bool leverZero;
        public float dt;
    }

    public enum VcdEvent { None, Warn, Penalty, Reset }

    public static class Vcd
    {
        public static VcdState Create()
        {
            return new VcdState
            {
                phase = VcdPhase.Ok,
                timer = 0f,
                warnT = 0f,
                penaltyT = 0f,
                penalties = 0
            };
        }

        public static VcdEvent Update(VcdState v, VcdContext ctx,
            float cycle = VcdConstants.Cycle,
            float warn = VcdConstants.Warn,
            float activeAboveKmh = VcdConstants.ActiveAboveKmh,
            float resetWait = VcdConstants.ResetWait)
        {
            float dt = ctx.dt;

            if (v.phase == VcdPhase.Penalty)
            {
                v.penaltyT += dt;
                if (v.penaltyT >= resetWait && ctx.leverZero && ctx.ack)
                {
                    v.phase = VcdPhase.Ok;
                    v.timer = 0f;
                    v.warnT = 0f;
                    return VcdEvent.Reset;
                }
                return VcdEvent.None;
            }

            if (ctx.speedKmh <= activeAboveKmh)
            {
                v.phase = VcdPhase.Ok;
                v.timer = 0f;
                v.warnT = 0f;
                return VcdEvent.None;
            }

            if (ctx.ack)
            {
                v.phase = VcdPhase.Ok;
                v.timer = 0f;
                v.warnT = 0f;
                return VcdEvent.None;
            }

            if (v.phase == VcdPhase.Ok)
            {
                v.timer += dt;
                if (v.timer >= cycle)
                {
                    v.phase = VcdPhase.Warning;
                    v.warnT = 0f;
                    return VcdEvent.Warn;
                }
                return VcdEvent.None;
            }

            // Warning phase
            v.warnT += dt;
            if (v.warnT >= warn)
            {
                v.phase = VcdPhase.Penalty;
                v.penaltyT = 0f;
                v.penalties++;
                return VcdEvent.Penalty;
            }
            return VcdEvent.None;
        }

        /// <summary>Seconds left before the next event (for HUD lamp).</summary>
        public static float SecondsLeft(VcdState v,
            float cycle = VcdConstants.Cycle,
            float warn = VcdConstants.Warn,
            float resetWait = VcdConstants.ResetWait)
        {
            return v.phase switch
            {
                VcdPhase.Ok => cycle - v.timer,
                VcdPhase.Warning => warn - v.warnT,
                _ => Mathf.Max(0f, resetWait - v.penaltyT)
            };
        }
    }
}
