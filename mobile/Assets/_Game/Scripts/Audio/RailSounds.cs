// RailSounds — C# port of web/src/game/audio/railSounds.js (RAIL_RULES, classifyRailSound, planRailSounds).
// Pure: no Unity calls. Golden-tested (AudioGoldenTests, TestData/audio.json from web/scripts/golden/audio.mjs).
//
// Which rail recordings (Audio/rail/sounds.json) the engine uses, decided from the index. A recording is found by
// its name prefix, so adding one needs no code change (drop the file in web/public/assets/audio/rail/, register it
// in sounds.json, run scripts/sync-shared.sh). A NEW name pattern needs a rule here AND in RAIL_RULES on the web.

using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using UnityEngine;

namespace BharatRailSim.Audio
{
    /// <summary>One entry of rail/sounds.json (the fields the game reads; the rest are credits/QC notes).</summary>
    [Serializable]
    public class RailIndexEntry
    {
        public string file;
        public float recordedSpeedKmh; // JSON null/absent = 0 (the web's `Number(x) || null` treats 0 as null too)
        public bool loopable;
        public bool containsHorn;      // pass-by recordings that already contain a horn (playAiHorn stays silent)
    }

    [Serializable]
    internal class RailIndexWrapper
    {
        public RailIndexEntry[] sounds;
        public RailIndexEntry[] files;
    }

    /// <summary>A RAIL_RULES row. Multi: every matching file is kept (a list the engine picks from); otherwise one
    /// file fills the slot. Bed: a rolling bed (one per recorded speed). Group: fetched with that ON_DEMAND group.</summary>
    public sealed class RailRule
    {
        public readonly string slot;
        public readonly bool multi;
        public readonly bool bed;
        public readonly string group; // "" = loaded at Start
        private readonly Func<string, bool> test;

        public RailRule(string slot, Func<string, bool> test, bool multi = false, bool bed = false, string group = "")
        {
            this.slot = slot;
            this.test = test;
            this.multi = multi;
            this.bed = bed;
            this.group = group;
        }

        public bool Test(string name) => test(name);
    }

    /// <summary>One recording worth loading (web planRailSounds item).</summary>
    public sealed class RailPlanItem
    {
        public RailIndexEntry entry;
        public string file;   // "joint-ext-1.mp3" (the web file; folder stripped)
        public string name;   // "joint-ext-1"
        public string slot;   // RailRule.slot
        public double speed;  // recordedSpeedKmh, 0 = none (web null)
        public string group;  // "" or "aiPass"
        public List<RailPlanItem> alternates = new List<RailPlanItem>(); // single slots: fallbacks, alphabetical

        public bool HasSpeed => speed != 0;
        /// <summary>The speed a rolling bed is mapped to (web storeRailSound: speed ?? 70).</summary>
        public double BedSpeed => speed != 0 ? speed : 70;
        /// <summary>Resources path of the converted clip: Resources.Load&lt;AudioClip&gt;(Resource).</summary>
        public string Resource => "Audio/rail/" + name;
    }

    public static class RailSounds
    {
        /// <summary>File types the engine will try to decode (web RAIL_AUDIO_EXT).</summary>
        public static readonly Regex AudioExt = new Regex(@"\.(mp3|ogg|wav|m4a)$", RegexOptions.IgnoreCase);

        private static readonly Regex LocoIdle = new Regex("^loco-.*(traction-idle|transformer)");
        private static readonly Regex LocoBlower = new Regex("^loco-.*(aux|blower|fan)");
        private static readonly Regex LocoCompressor = new Regex("^loco-.*compressor");

        /// <summary>Web RAIL_RULES, checked in order (the first match wins).</summary>
        public static readonly RailRule[] Rules =
        {
            new RailRule("rollExt", n => n.StartsWith("roll-ext", StringComparison.Ordinal), multi: true, bed: true),
            new RailRule("rollInt", n => n.StartsWith("roll-int", StringComparison.Ordinal), multi: true, bed: true),
            new RailRule("jointExt", n => n.StartsWith("joint-ext", StringComparison.Ordinal), multi: true),
            new RailRule("jointInt", n => n.StartsWith("joint-int", StringComparison.Ordinal), multi: true),
            new RailRule("turnout", n => n.StartsWith("turnout", StringComparison.Ordinal), multi: true),
            new RailRule("brakeSqueal", n => n.StartsWith("brake-squeal", StringComparison.Ordinal)),
            new RailRule("squeal", n => n.StartsWith("squeal", StringComparison.Ordinal)),
            new RailRule("passby", n => n.StartsWith("passby", StringComparison.Ordinal), multi: true, group: "aiPass"),
            new RailRule("hornOnboard", n => n.StartsWith("horn-alt-onboard", StringComparison.Ordinal)),
            new RailRule("locoIdle", n => LocoIdle.IsMatch(n)),
            new RailRule("locoBlower", n => LocoBlower.IsMatch(n)),
            new RailRule("locoCompressor", n => LocoCompressor.IsMatch(n)),
        };

        private static readonly Dictionary<string, RailRule> RuleBySlot = BuildRuleBySlot();

        private static Dictionary<string, RailRule> BuildRuleBySlot()
        {
            var d = new Dictionary<string, RailRule>();
            foreach (var r in Rules) d[r.slot] = r;
            return d;
        }

        public static RailRule RuleFor(string slot) => slot != null && RuleBySlot.TryGetValue(slot, out var r) ? r : null;

        /// <summary>The rule for a recording name (file name without folder and extension), or null (web classifyRailSound).</summary>
        public static RailRule Classify(string name)
        {
            if (name == null) return null;
            foreach (var r in Rules)
                if (r.Test(name)) return r;
            return null;
        }

        /// <summary>
        /// String order of the web's `a.localeCompare(b)` for recording names (lowercase ASCII, digits, '-'):
        /// case-insensitive first, then lowercase before uppercase, as ICU's root collation does for such names.
        /// </summary>
        public static int CompareNames(string a, string b)
        {
            int c = string.CompareOrdinal(a.ToLowerInvariant(), b.ToLowerInvariant());
            if (c != 0) return c;
            return -string.CompareOrdinal(a, b);
        }

        /// <summary>Parse rail/sounds.json (a bare array, or { sounds } / { files } as the web accepts).</summary>
        public static RailIndexEntry[] ParseIndex(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return Array.Empty<RailIndexEntry>();
            string t = json.TrimStart();
            try
            {
                if (t.StartsWith("[", StringComparison.Ordinal))
                    return JsonUtility.FromJson<RailIndexWrapper>("{\"sounds\":" + json + "}").sounds ?? Array.Empty<RailIndexEntry>();
                var w = JsonUtility.FromJson<RailIndexWrapper>(json);
                return w.sounds ?? w.files ?? Array.Empty<RailIndexEntry>();
            }
            catch (ArgumentException)
            {
                return Array.Empty<RailIndexEntry>();
            }
        }

        private static string KeyOf(RailPlanItem it)
        {
            var rule = RuleBySlot[it.slot];
            if (rule.bed) return it.slot + "|" + Num(it.speed != 0 ? it.speed : 70);
            return rule.multi ? null : it.slot;
        }

        // JS number -> string for whole and simple decimal speeds (key only; equality is all that matters)
        private static string Num(double v) => v.ToString("R", System.Globalization.CultureInfo.InvariantCulture);

        /// <summary>
        /// The rail recordings worth loading, in index order (web planRailSounds):
        ///  - entries that match no rule (or are not audio) are left out;
        ///  - rolling beds: one per (set, recorded speed), the alphabetically first name;
        ///  - single slots: exactly one file, the alphabetically first; the others in `alternates` (alphabetical).
        /// </summary>
        public static List<RailPlanItem> Plan(IList<RailIndexEntry> index)
        {
            var items = new List<RailPlanItem>();
            if (index == null) return items;
            foreach (var entry in index)
            {
                string raw = entry?.file ?? "";
                if (!AudioExt.IsMatch(raw)) continue;
                string file = Regex.Replace(raw, "^.*/", "");
                string name = Regex.Replace(file, @"\.[^.]+$", "");
                var rule = Classify(name);
                if (rule == null) continue;
                double speed = entry.recordedSpeedKmh;
                if (double.IsNaN(speed)) speed = 0;
                items.Add(new RailPlanItem
                {
                    entry = entry, file = file, name = name, slot = rule.slot,
                    speed = speed == 0 ? 0 : BharatRailSim.Simulation.RunGeometry.Widen((float)speed), group = rule.group,
                });
            }
            var winners = new Dictionary<string, List<RailPlanItem>>();
            foreach (var it in items)
            {
                string key = KeyOf(it);
                if (key == null) continue;
                if (!winners.TryGetValue(key, out var list)) winners[key] = list = new List<RailPlanItem>();
                list.Add(it);
            }
            foreach (var list in winners.Values) StableSort(list);
            var plan = new List<RailPlanItem>();
            foreach (var it in items)
            {
                string key = KeyOf(it);
                if (key == null) { plan.Add(it); continue; }
                var list = winners[key];
                if (list[0] != it) continue; // a second bed at the same speed / a spare single: never loaded
                if (!RuleBySlot[it.slot].bed) it.alternates = list.GetRange(1, list.Count - 1);
                plan.Add(it);
            }
            return plan;
        }

        // Array.prototype.sort is stable; List.Sort is not
        private static void StableSort(List<RailPlanItem> list)
        {
            for (int i = 1; i < list.Count; i++)
            {
                var x = list[i];
                int j = i - 1;
                while (j >= 0 && CompareNames(list[j].name, x.name) > 0) { list[j + 1] = list[j]; j--; }
                list[j + 1] = x;
            }
        }
    }
}
