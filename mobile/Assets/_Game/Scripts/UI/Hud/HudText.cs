// HudText — number strings for the HUD without per-update garbage: small integers, one-decimal values and
// percentages come from tables built once; distances and clocks are formatted only when the shown value
// changes (a few times a second at most).

using System.Collections.Generic;
using UnityEngine;

namespace BharatRailSim.UI.Hud
{
    public static class HudText
    {
        private static readonly string[] Ints = Build(1000, i => i.ToString());
        private static readonly string[] Tenths = Build(100, i => (i / 10).ToString() + "." + (i % 10).ToString());
        private static readonly string[] Percents = Build(101, i => i.ToString() + "%");
        public static readonly string[] TePercents = Build(101, i => "TE " + i.ToString() + "%");
        public static readonly string[] BePercents = Build(101, i => "BE " + i.ToString() + "%");
        public static readonly string[] A9Percents = Build(101, i => "A9 " + i.ToString() + "%");

        private static string[] Build(int n, System.Func<int, string> f)
        {
            var a = new string[n];
            for (int i = 0; i < n; i++) a[i] = f(i);
            return a;
        }

        // The simulation's messages name the web game's keys; on a phone the same action is a HUD control.
        private static readonly string[,] TouchWords =
        {
            { "hold X to reset", "set the A9 to REL to reset" },
            { "A9 brake (hold X)", "A9 brake (handle to REL)" },
            { "A9 (hold X)", "A9 (handle to REL)" },
            { "(hold X)", "(A9 to REL)" },
            { "Hold X", "Set the A9 to REL" },
            { "(hold W)", "(drag POWER up)" },
            { "Hold W", "Drag POWER up" },
            { "Hold S", "Drag POWER down" },
            { "press V", "tap VCD" },
            { "Reverse (F)", "R on the reverser" },
        };

        /// <summary>Swap keyboard wording for the touch controls (only when a message arrives, so rarely).</summary>
        public static string ForTouch(string s)
        {
            if (string.IsNullOrEmpty(s)) return s;
            for (int i = 0; i < TouchWords.GetLength(0); i++)
                if (s.IndexOf(TouchWords[i, 0], System.StringComparison.Ordinal) >= 0)
                    s = s.Replace(TouchWords[i, 0], TouchWords[i, 1]);
            return Safe(s);
        }

        /// <summary>Every character the HUD font has in its atlas from the start (DrivingHUD.HudFont). Glyphs
        /// added on the fly while the panel draws can come out missing, so the HUD shows only these.</summary>
        public const string Extra = "—–·→←↑↓°…’";

        private static readonly (char from, string to)[] Swaps =
        {
            ('\u2212', "-"), ('\u00b2', "2"), ('\u21c4', "<>"), ('\u2018', "'"), ('\u201c', "\""), ('\u201d', "\""),
            ('\u00a0', " "),
        };

        private static readonly HashSet<char> warned = new HashSet<char>();

        /// <summary>Returns s unchanged when the font has all its characters (no allocation), else a copy with
        /// look-alikes swapped in (− → -, ² → 2) and anything else dropped.</summary>
        public static string Safe(string s)
        {
            if (string.IsNullOrEmpty(s)) return s;
            int i = 0;
            for (; i < s.Length; i++) if (!Known(s[i])) break;
            if (i == s.Length) return s;
            var sb = new System.Text.StringBuilder(s.Length + 4);
            foreach (char c in s)
            {
                if (Known(c)) { sb.Append(c); continue; }
                string to = null;
                foreach (var (f, t) in Swaps) if (f == c) { to = t; break; }
                if (to != null) sb.Append(to);
                if (warned.Add(c)) Debug.Log($"[HUD] character U+{(int)c:X4} is not in the HUD font; shown as '{to ?? ""}'");
            }
            return sb.ToString();
        }

        private static bool Known(char c) => (c >= ' ' && c <= '~') || (c > '~' && Extra.IndexOf(c) >= 0);

        public static string Int(int v) => v >= 0 && v < Ints.Length ? Ints[v] : v.ToString();

        /// <summary>0.0 … 9.9 from the table (pressures in kg/cm²).</summary>
        public static string OneDecimal(float v)
        {
            int k = Mathf.RoundToInt(v * 10f);
            return k >= 0 && k < Tenths.Length ? Tenths[k] : v.ToString("0.0");
        }

        public static string Percent(float fraction) => Percent(Percents, fraction);

        /// <summary>A percentage from one of the prefixed tables (TePercents, BePercents, A9Percents).</summary>
        public static string Percent(string[] table, float fraction)
        {
            int k = Mathf.Clamp(Mathf.RoundToInt(fraction * 100f), 0, 100);
            return table[k];
        }
    }

    /// <summary>"820 m" / "1.24 km" / "12.4 km": formatted only when the rounded value changes.</summary>
    public sealed class DistanceText
    {
        private int key = int.MinValue;
        private string text = "";

        public string Get(float metres)
        {
            if (float.IsNaN(metres) || float.IsInfinity(metres)) metres = 0f;
            metres = Mathf.Max(0f, metres);
            int k;
            if (metres < 1000f) k = Mathf.RoundToInt(metres / 10f);                    // 10 m steps
            else if (metres < 10000f) k = 100000 + Mathf.RoundToInt(metres / 10f);     // 0.01 km steps
            else k = 200000 + Mathf.RoundToInt(metres / 100f);                         // 0.1 km steps
            if (k == key) return text;
            key = k;
            if (metres < 1000f) text = HudText.Int(Mathf.RoundToInt(metres / 10f) * 10) + " m";
            else if (metres < 10000f) text = (metres / 1000f).ToString("0.00") + " km";
            else text = (metres / 1000f).ToString("0.0") + " km";
            return text;
        }
    }

    /// <summary>Web formatClock: mm:ss, or hh:mm:ss past an hour; formatted once a second.</summary>
    public sealed class ClockText
    {
        private int key = -1;
        private string text = "00:00";

        public string Get(float seconds)
        {
            int s = Mathf.Max(0, Mathf.RoundToInt(seconds));
            if (s == key) return text;
            key = s;
            int h = s / 3600, m = (s % 3600) / 60, r = s % 60;
            text = h > 0 ? $"{h:00}:{m:00}:{r:00}" : $"{m:00}:{r:00}";
            return text;
        }
    }
}
