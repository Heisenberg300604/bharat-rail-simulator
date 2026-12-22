// Signalling — C# port of web/src/game/simulation/signalling.js (line by line).
// Pure logic: no Unity imports except Mathf. Testable without a scene.
// Golden test: Tests/EditMode/SignallingJourneyGoldenTests.cs (data from
// web/scripts/golden/signalling-journey.mjs).
//
// Live colour-light signalling (Multiple Aspect Colour Light Signalling).
// Aspects, as on Indian Railways:
//   RED      stop — never pass it (a SPAD: Signal Passed At Danger)
//   YELLOW   caution — proceed, prepared to stop at the next signal
//   YY       attention (double yellow) — the next signal is at caution
//   GREEN    proceed at line speed
// Each signal's aspect follows from the one after it (next red → yellow,
// next yellow → double yellow on 4-aspect lines, else green), unless the
// signal itself is held at danger:
//   • the STARTER of a station where the train is booked to stop stays red
//     until the right-away (the station master clears it to dispatch you);
//   • a HOME signal may be held at danger when the platform is occupied; it
//     clears once the train has waited at it (or after a while, regardless);
//   • at a terminus the buffer stop counts as a red ahead;
//   • for the opposite direction, any block occupied by an AI train is red.
//
// Numbers: positions stay float (route data, train front), but every
// computation and every timer is double, exactly like the JS (so held-signal
// and GR 9.02 waits end on the same step as on the web).

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Numerics;

namespace BharatRailSim.Simulation
{
    public static class Aspect
    {
        public const string RED = "red";
        public const string YELLOW = "yellow";
        public const string YY = "yy";
        public const string GREEN = "green";
    }

    public static class AspectLabel
    {
        public static string Get(string aspect) => aspect switch
        {
            Aspect.RED => "Red · stop",
            Aspect.YELLOW => "Yellow · caution",
            Aspect.YY => "Double yellow · attention",
            Aspect.GREEN => "Green · proceed",
            _ => aspect
        };
    }

    [Serializable]
    public class SignalDef
    {
        public float s;
        public float lat;
        public bool rev;
    }

    [Serializable]
    public class StationDef
    {
        public string id;
        public string code;
        public float platformStart;
        public float platformEnd;
    }

    public enum SignalKind { Home, Distant, Starter, Auto }

    public class Signal
    {
        public int id;
        public float s;
        public float lat;
        public bool rev;
        public SignalKind kind;
        public string stationId;      // null: an automatic signal (web: null)
        public string name;
        public int stopIdx;           // index in journey.stops of the halt this signal belongs to (-1: none)
        public bool final;
        public string aspect = Aspect.GREEN;
        public bool held;
        public double holdWait;       // seconds the driver must wait at a held home
        public double waited;
        public double approachTime;
        public bool spad;
        public bool failed;           // an automatic signal stuck at 'on' (Incidents, GR 9.02)
        public double failWait;
        public double failWaited;
        public bool authorised;       // may be passed at 'on' after the GR 9.02 wait
    }

    public class SignallingState
    {
        public List<Signal> up;       // player's direction, ascending s
        public List<Signal> down;     // opposite direction, descending s
        public bool fourAspect;       // automatic 4-aspect on double lines, 3-aspect on single
        public float bufferStop;      // web route.journey.bufferStop (NaN when created through the legacy bool overload)
        public int passed;            // signals passed at a proceed aspect (driver school uses it)
        public int version;           // bumps whenever any aspect changes (rendering updates then)
        public double? lastFront;
    }

    public class SignalEvent
    {
        public string type; // "spad", "passed", "cleared", "authorised", "passedAuthorised"
        public Signal signal;
    }

    /// <summary>
    /// One step's inputs. Fill it exactly like web SimulationDriver.jsx does, AFTER
    /// updateJourney (and updateIncidents) in the same physics step:
    /// front = train.routeDistance, speed = train.speedMps, dt, stopIndex = journey.stopIndex,
    /// rightAway = journey.rightAway, dwellDone = journey.state == Dwell &amp;&amp; journey.dwellTimer &lt; 4,
    /// aiSpans = [ai.front, ai.front + ai.length] for every AI train not 'waiting'.
    /// </summary>
    public struct SignallingContext
    {
        public double front;   // double like the web (TrainState.routeDistanceD); a float still converts
        public double speed;
        public double dt;
        public int stopIndex;
        public bool dwellDone;
        public List<int> rightAway;
        public List<float[]> aiSpans; // [sMin, sMax] pairs
        /// <summary>The same spans in double, as the web has them; used instead of aiSpans when set
        /// (the run loop passes these, so an opposing train enters a block on the same step as on the web).</summary>
        public List<double[]> aiSpansExact;
        /// <summary>[sMin, sMax] of trains on the player's OWN line (MT3 a slower train ahead, MT4 a held crossover).</summary>
        public List<double[]> aheadSpans;
    }

    public struct NextSignalResult
    {
        public Signal signal;
        public float distance;
    }

    public static class Signalling
    {
        private static readonly IReadOnlyList<SignalEvent> NoEvents = Array.Empty<SignalEvent>();

        private static string KindLabel(SignalKind k) => k switch
        {
            SignalKind.Home => "Home",
            SignalKind.Distant => "Distant",
            SignalKind.Starter => "Starter",
            _ => "Automatic"
        };

        /// <summary>The web's seeded PRNG (mulberry32), bit for bit; returns doubles in [0, 1).</summary>
        public static Func<double> Seeded(int seed)
        {
            uint a = unchecked((uint)seed); // seed >>> 0
            return () =>
            {
                unchecked
                {
                    a += 0x6d2b79f5u;
                    uint t = a;
                    t = (t ^ (t >> 15)) * (t | 1u);              // Math.imul
                    t ^= t + (t ^ (t >> 7)) * (t | 61u);
                    return (t ^ (t >> 14)) / 4294967296.0;
                }
            };
        }

        /// <summary>What a signal is, from where it stands relative to the stations.</summary>
        private static (SignalKind kind, StationDef station) Classify(SignalDef sig, StationDef[] stations)
        {
            double s = sig.s;
            foreach (var st in stations)
            {
                double ps = st.platformStart, pe = st.platformEnd;
                if (!sig.rev)
                {
                    if (s < ps && s > ps - 700) return (SignalKind.Home, st);
                    if (s <= ps - 700 && s > ps - 2200) return (SignalKind.Distant, st);
                    if (s >= pe - 5 && s < pe + 400) return (SignalKind.Starter, st);
                }
                else
                {
                    if (s > pe && s < pe + 700) return (SignalKind.Home, st);
                    if (s <= ps + 5 && s > ps - 400) return (SignalKind.Starter, st);
                }
            }
            return (SignalKind.Auto, null);
        }

        /// <summary>
        /// web createSignalling(route, { seed, holdChance }): signals = route.signals,
        /// stations = route.stations, stops = route.journey.stops, destinationId =
        /// route.journey.destinationId, doubleLine = route.double, bufferStop =
        /// route.journey.bufferStop. holdChance = probability that a station's home
        /// signal is held at danger (web passes 0.35; pass the double 0.35, not 0.35f).
        /// </summary>
        public static SignallingState Create(SignalDef[] signals, StationDef[] stations,
            JourneyStop[] stops, string destinationId, bool doubleLine,
            float bufferStop, int seed = 1, double holdChance = 0.35)
        {
            var rand = Seeded(seed);
            stops ??= Array.Empty<JourneyStop>();
            var all = new List<Signal>(signals.Length);

            for (int i = 0; i < signals.Length; i++)
            {
                var def = signals[i];
                var (kind, station) = Classify(def, stations);
                int stopIdx = -1;
                if (station != null)
                    stopIdx = Array.FindIndex(stops, x => x.stationId == station.id);
                bool isOrigin = station != null && station.id == stations[0].id;

                var sig = new Signal
                {
                    id = i,
                    s = def.s,
                    lat = def.lat,
                    rev = def.rev,
                    kind = kind,
                    stationId = station?.id,
                    name = station != null
                        ? KindLabel(kind) + " · " + station.code
                        : "Automatic " + RulesJs.TenthsString(RulesJs.Round(def.s / 100.0)) + " km",
                    stopIdx = stopIdx,
                    final = station != null && station.id == destinationId,
                    aspect = Aspect.GREEN,
                };
                if (!sig.rev && kind == SignalKind.Home && !isOrigin && stopIdx >= 0 && rand() < holdChance)
                {
                    sig.held = true;
                    sig.holdWait = 12 + rand() * 18;
                }
                all.Add(sig);
            }

            var up = new List<Signal>();
            var down = new List<Signal>();
            foreach (var x in all)
            {
                if (x.rev) down.Add(x);
                else up.Add(x);
            }
            StableSort(up, (a, b) => a.s.CompareTo(b.s));
            StableSort(down, (a, b) => b.s.CompareTo(a.s));
            return new SignallingState
            {
                up = up,
                down = down,
                fourAspect = doubleLine,
                bufferStop = bufferStop,
                passed = 0,
                version = 0,
                lastFront = null
            };
        }

        /// <summary>Legacy overload (bufferStop as a flag). Prefer the float overload with route.journey.bufferStop.</summary>
        public static SignallingState Create(SignalDef[] signals, StationDef[] stations,
            JourneyStop[] stops, string destinationId, bool doubleLine,
            bool bufferStop, int seed = 1, double holdChance = 0.35)
        {
            return Create(signals, stations, stops, destinationId, doubleLine, float.NaN, seed, holdChance);
        }

        // JS Array.prototype.sort is stable; List.Sort is not.
        private static void StableSort(List<Signal> list, Comparison<Signal> cmp)
        {
            for (int i = 1; i < list.Count; i++)
            {
                var x = list[i];
                int j = i - 1;
                while (j >= 0 && cmp(list[j], x) > 0) { list[j + 1] = list[j]; j--; }
                list[j + 1] = x;
            }
        }

        private static string Chain(string next, bool four)
        {
            if (next == Aspect.RED) return Aspect.YELLOW;
            if (next == Aspect.YELLOW) return four ? Aspect.YY : Aspect.GREEN;
            return Aspect.GREEN;
        }

        private static bool Contains(List<int> xs, int v)
        {
            if (xs == null) return false;
            for (int i = 0; i < xs.Count; i++) if (xs[i] == v) return true;
            return false;
        }

        /// <summary>
        /// Advance one step. Returns events in web order (cleared, authorised, then
        /// passedAuthorised / spad / passed). The returned list is read-only and may be shared.
        /// </summary>
        public static IReadOnlyList<SignalEvent> Update(SignallingState st, SignallingContext ctx)
        {
            List<SignalEvent> events = null;
            void Emit(string type, Signal sig) => (events ??= new List<SignalEvent>()).Add(new SignalEvent { type = type, signal = sig });
            double front = ctx.front;
            double speed = ctx.speed;
            double dt = ctx.dt;
            bool changed = false;

            // held home signals: clear once the driver has waited at it (or after a while)
            foreach (var sig in st.up)
            {
                if (!sig.held) continue;
                double d = sig.s - front;
                if (d > 0 && d < 1500) sig.approachTime += dt;
                if (d > 0 && d < 450 && speed < 0.1) sig.waited += dt;
                if (sig.waited >= sig.holdWait || sig.approachTime > 150 || d < -50)
                {
                    sig.held = false;
                    Emit("cleared", sig);
                }
            }

            // failed automatic signal: stop in rear, wait 1 min by day / 2 by night (GR 9.02)
            foreach (var sig in st.up)
            {
                if (!sig.failed || sig.authorised) continue;
                double d = sig.s - front;
                if (d > 0 && d < 450 && speed < 0.1) sig.failWaited += dt;
                if (sig.failWaited >= sig.failWait)
                {
                    sig.authorised = true;
                    Emit("authorised", sig);
                }
            }

            // player's direction: walk back from the end of the line
            string next = Aspect.RED; // the buffer stop beyond the last signal
            for (int i = st.up.Count - 1; i >= 0; i--)
            {
                var sig = st.up[i];
                bool danger = sig.held || sig.failed;
                // MT3: a train in the block this signal protects (up to the next signal) holds it at danger
                if (ctx.aheadSpans != null && ctx.aheadSpans.Count > 0)
                {
                    double upEnd = i + 1 < st.up.Count ? st.up[i + 1].s : double.PositiveInfinity;
                    for (int k = 0; k < ctx.aheadSpans.Count; k++)
                        if (ctx.aheadSpans[k][1] >= sig.s && ctx.aheadSpans[k][0] < upEnd) danger = true;
                }
                // the starter at a booked halt stays at danger until the right-away
                // (leaving early or running through doesn't clear it — passing it then is a SPAD)
                if (sig.kind == SignalKind.Starter && sig.stopIdx >= 0)
                {
                    if (sig.final) danger = true;
                    else if (!Contains(ctx.rightAway, sig.stopIdx) && !(ctx.stopIndex == sig.stopIdx && ctx.dwellDone)) danger = true;
                }
                string a = danger ? Aspect.RED : Chain(next, st.fourAspect);
                if (sig.aspect != a) { sig.aspect = a; changed = true; }
                next = a;
            }

            // opposite direction: blocks occupied by AI trains are protected by red
            next = Aspect.GREEN;
            var spans = ctx.aiSpans;
            for (int i = st.down.Count - 1; i >= 0; i--)
            {
                var sig = st.down[i]; // down is sorted by descending s; walk from the far end (low s)
                float blockEnd = i + 1 < st.down.Count ? st.down[i + 1].s : float.NegativeInfinity;
                bool occupied = false;
                if (ctx.aiSpansExact != null)
                {
                    var exact = ctx.aiSpansExact;
                    for (int k = 0; k < exact.Count && !occupied; k++)
                        occupied = exact[k][1] >= blockEnd && exact[k][0] <= sig.s;
                }
                else if (spans != null)
                    for (int k = 0; k < spans.Count && !occupied; k++)
                        occupied = spans[k][1] >= blockEnd && spans[k][0] <= sig.s;
                string a = occupied ? Aspect.RED : Chain(next, st.fourAspect);
                if (sig.aspect != a) { sig.aspect = a; changed = true; }
                next = a;
            }

            // passing signals: SPAD if at danger
            if (st.lastFront.HasValue && front > st.lastFront.Value)
            {
                double last = st.lastFront.Value;
                foreach (var sig in st.up)
                {
                    if (sig.s > last && sig.s <= front)
                    {
                        if (sig.aspect == Aspect.RED && sig.authorised)
                            Emit("passedAuthorised", sig);
                        else if (sig.aspect == Aspect.RED && !sig.spad)
                        {
                            sig.spad = true;
                            Emit("spad", sig);
                        }
                        else if (sig.aspect != Aspect.RED)
                        {
                            st.passed++;
                            Emit("passed", sig);
                        }
                    }
                }
            }
            st.lastFront = ctx.front;
            if (changed) st.version++;
            return (IReadOnlyList<SignalEvent>)events ?? NoEvents;
        }

        /// <summary>Make the automatic signal at route distance s fail at 'on' (B5 incidents).</summary>
        public static Signal FailSignal(SignallingState st, float s, double waitSeconds)
        {
            Signal sig = null;
            foreach (var x in st.up) if (x.s == s && x.kind == SignalKind.Auto) { sig = x; break; }
            if (sig == null) return null;
            sig.failed = true;
            sig.failWait = waitSeconds;
            sig.failWaited = 0;
            sig.authorised = false;
            return sig;
        }

        /// <summary>The next stop signal beyond route distance s (where a GR 9.02 cautious run ends).</summary>
        public static Signal NextStopSignalAfter(SignallingState st, double s)
        {
            foreach (var x in st.up) if (x.s > s + 0.5 && x.kind != SignalKind.Distant) return x;
            return null;
        }

        /// <summary>The next signal ahead of the train (player's direction), with its distance.</summary>
        public static NextSignalResult? NextSignal(SignallingState st, double front, double range = 2500)
        {
            foreach (var sig in st.up)
            {
                if (sig.s > front + 0.5)
                {
                    double distance = sig.s - front;
                    return distance <= range ? new NextSignalResult { signal = sig, distance = (float)distance } : (NextSignalResult?)null;
                }
            }
            return null;
        }

        /// <summary>web: game.signalling.up.filter((x) => x.kind === 'auto') — the autoSignals planIncidents needs.</summary>
        public static AutoSignalInfo[] AutoSignals(SignallingState st)
        {
            var list = new List<AutoSignalInfo>();
            foreach (var x in st.up) if (x.kind == SignalKind.Auto) list.Add(new AutoSignalInfo { s = x.s, name = x.name });
            return list.ToArray();
        }
    }

    /// <summary>JavaScript number semantics the rules modules need (Math.round, toFixed, number → string).</summary>
    internal static class RulesJs
    {
        /// <summary>JS Math.round: nearest integer, halves towards +∞ (Mathf.Round rounds halves to even).</summary>
        public static double Round(double x)
        {
            double r = Math.Floor(x);
            if (x - r >= 0.5) r += 1;
            return r;
        }

        /// <summary>String(k / 10) for an integer k, as JS prints it ("6.9", "8", "11.3").</summary>
        public static string TenthsString(double k)
        {
            long n = (long)k;
            string sign = n < 0 ? "-" : "";
            n = Math.Abs(n);
            long whole = n / 10, tenth = n % 10;
            return sign + whole.ToString(CultureInfo.InvariantCulture) + (tenth != 0 ? "." + tenth.ToString(CultureInfo.InvariantCulture) : "");
        }

        /// <summary>String(x) for the integer-valued numbers these modules print; other values use round-trip format.</summary>
        public static string Num(double x)
        {
            if (x == Math.Floor(x) && Math.Abs(x) < 1e15) return ((long)x).ToString(CultureInfo.InvariantCulture);
            return x.ToString("R", CultureInfo.InvariantCulture);
        }

        /// <summary>
        /// Number.prototype.toFixed(digits), exactly: the binary value of x is used
        /// (12.35 → "12.3" because the double is 12.3499…), ties pick the larger n.
        /// </summary>
        public static string ToFixed(double x, int digits)
        {
            if (double.IsNaN(x)) return "NaN";
            if (x < 0) return "-" + ToFixed(-x, digits);
            long bits = BitConverter.DoubleToInt64Bits(x);
            int exp = (int)((bits >> 52) & 0x7FF);
            long man = bits & 0xFFFFFFFFFFFFFL;
            if (exp == 0) exp = 1; else man |= 1L << 52;
            exp -= 1075; // x = man · 2^exp
            BigInteger num = man * BigInteger.Pow(10, digits);
            BigInteger den = BigInteger.One;
            if (exp >= 0) num <<= exp; else den <<= -exp;
            BigInteger n = BigInteger.DivRem(num, den, out BigInteger rem);
            if (rem * 2 >= den) n += 1;
            string s = n.ToString(CultureInfo.InvariantCulture);
            if (digits == 0) return s;
            s = s.PadLeft(digits + 1, '0');
            return s.Substring(0, s.Length - digits) + "." + s.Substring(s.Length - digits);
        }
    }
}
