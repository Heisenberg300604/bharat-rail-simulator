// Horn codes — C# port of web/src/game/simulation/hornCodes.js
// Pure logic: no Unity imports. Testable without a scene.
//
// IRFCA signalling FAQ part 5, "Whistle and Horn Codes" from the G&SR.
// Game assumption: short < 0.8 s, long 0.8-2.5 s, longer >= 2.5 s.
// A code ends after 1.6 s of silence.

using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace BharatRailSim.Simulation
{
    public static class HornTiming
    {
        public const float ShortMax = 0.8f;
        public const float LongMax = 2.5f;
        public const float Gap = 1.6f;
    }

    public static class HornCodeMeaning
    {
        private static readonly Dictionary<string, string> Meanings = new()
        {
            { "--", "Normal departure" },
            { "-----", "Acknowledging the guard / passing an automatic signal at 'On'" },
            { "o o --", "Sudden loss of brake pressure (alarm chain)" },
            { "o o", "Calling for the guard's signal" },
            { "o o o o", "Train cannot proceed - protect in rear" }
        };

        public static string Get(string code)
        {
            return Meanings.TryGetValue(code, out var meaning) ? meaning : null;
        }
    }

    public class HornReader
    {
        public bool on;
        public float held;
        public float silence;
        public List<string> blasts = new();
        public string lastCode;

        public static string BlastSymbol(float seconds)
        {
            if (seconds < HornTiming.ShortMax) return "o";
            if (seconds < HornTiming.LongMax) return "--";
            return "-----";
        }

        /// <summary>
        /// Feed the horn button state every step.
        /// Returns a finished code string (e.g. "o o --") once silent for Gap, else null.
        /// </summary>
        public string Update(bool hornDown, float dt)
        {
            if (hornDown)
            {
                held += dt;
                silence = 0f;
                on = true;
                return null;
            }

            if (on)
            {
                blasts.Add(BlastSymbol(held));
                held = 0f;
                on = false;
            }

            if (blasts.Count == 0) return null;

            silence += dt;
            if (silence < HornTiming.Gap) return null;

            string code = string.Join(" ", blasts);
            blasts.Clear();
            silence = 0f;
            lastCode = code;
            return code;
        }

        /// <summary>Does a finished code contain at least one long blast?</summary>
        public static bool HasLongBlast(string code)
        {
            if (string.IsNullOrEmpty(code)) return false;
            return Regex.IsMatch(code, "--");
        }
    }
}
