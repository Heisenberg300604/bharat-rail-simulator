// Horn codes - C# port of web/src/game/simulation/hornCodes.js (line by line; the JS is the truth).
// Pure logic: no UnityEngine.
//
// Engine whistle / horn codes, read from how long the driver holds the horn. Notation and meanings: IRFCA
// signalling FAQ part 5, "Whistle and Horn Codes" (https://www.irfca.org/faq/faq-signal5.html), from the G&SR:
//   'o'      a short blast
//   '--'     a comparatively long blast
//   '-----'  a longer blast
// Codes the game listens for:
//   '--'        normal departure on a clear signal; usually followed by another long blast 10-20 s later,
//               after the guard's all-right
//   '-----'     (on the run) acknowledgement of the guard's signal; (before starting) passing an automatic
//               stop signal at 'On'
//   'o o --'    sudden loss of brake pressure (perhaps the alarm chain pulled)
//
// GAME ASSUMPTION: the rulebook gives no durations. Here a blast under 0.8 s is short, 0.8-2.5 s long, 2.5 s or
// more longer; a code ends after 1.6 s of silence.
//
// Precision: the thresholds and the held/silence timers are double like the JS. The edge cases matter: a blast
// of 48 steps of 1/60 s is exactly at 0.8 s, and 0.8f (float) is not 0.8. Callers keep passing float dt, which
// converts to double exactly.

using System;
using System.Collections.Generic;

namespace BharatRailSim.Simulation
{
    public static class HornTiming
    {
        public const double ShortMax = 0.8;
        public const double LongMax = 2.5;
        public const double Gap = 1.6;
    }

    public static class HornCodeMeaning
    {
        private static readonly Dictionary<string, string> Meanings = new Dictionary<string, string>
        {
            { "--", "Normal departure" },
            { "-----", "Acknowledging the guard / passing an automatic signal at 'On'" },
            { "o o --", "Sudden loss of brake pressure (alarm chain)" },
            { "o o", "Calling for the guard's signal" },
            { "o o o o", "Train cannot proceed — protect in rear" }
        };

        /// <summary>Meaning of a finished code, or null (JS undefined) for any other code.</summary>
        public static string Get(string code)
        {
            if (code == null) return null;
            return Meanings.TryGetValue(code, out var meaning) ? meaning : null;
        }
    }

    public class HornReader
    {
        public bool on;
        public double held;
        public double silence;
        public List<string> blasts = new List<string>();
        public string lastCode;

        public static string BlastSymbol(double seconds)
        {
            if (seconds < HornTiming.ShortMax) return "o";
            if (seconds < HornTiming.LongMax) return "--";
            return "-----";
        }

        /// <summary>
        /// Feed the horn button state every step. Returns a finished code string (e.g. "o o --") once the driver
        /// has been silent for HornTiming.Gap, else null.
        /// </summary>
        public string Update(bool hornDown, double dt)
        {
            if (hornDown)
            {
                held += dt;
                silence = 0.0;
                on = true;
                return null;
            }
            if (on)
            {
                blasts.Add(BlastSymbol(held));
                held = 0.0;
                on = false;
            }
            if (blasts.Count == 0) return null;
            silence += dt;
            if (silence < HornTiming.Gap) return null;
            string code = string.Join(" ", blasts);
            blasts.Clear();
            silence = 0.0;
            lastCode = code;
            return code;
        }

        /// <summary>Does a finished code contain at least one long (or longer) blast?</summary>
        public static bool HasLongBlast(string code)
        {
            return code != null && code.Contains("--");
        }
    }
}
