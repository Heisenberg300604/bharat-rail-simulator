// Signalling — C# port of web/src/game/simulation/signalling.js
// Pure logic: no Unity imports except Mathf. Testable without a scene.
//
// Live colour-light signalling (Multiple Aspect Colour Light Signalling).
// Aspects: RED (stop), YELLOW (caution), YY (double yellow / attention), GREEN (proceed).
// Each signal's aspect chains from the one after it.

using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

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
        public string stationId;
        public string name;
        public int stopIdx;
        public bool final;
        public string aspect = Aspect.GREEN;
        public bool held;
        public float holdWait;
        public float waited;
        public float approachTime;
        public bool spad;
        public bool failed;
        public float failWait;
        public float failWaited;
        public bool authorised;
    }

    public class SignallingState
    {
        public List<Signal> up;
        public List<Signal> down;
        public bool fourAspect;
        public bool bufferStop;
        public int passed;
        public int version;
        public float? lastFront;
    }

    public class SignalEvent
    {
        public string type; // "spad", "passed", "cleared", "authorised", "passedAuthorised"
        public Signal signal;
    }

    public struct SignallingContext
    {
        public float front;
        public float speed;
        public float dt;
        public int stopIndex;
        public bool dwellDone;
        public List<int> rightAway;
        public List<float[]> aiSpans; // [sMin, sMax] pairs
    }

    public struct NextSignalResult
    {
        public Signal signal;
        public float distance;
    }

    public static class Signalling
    {
        private static readonly Dictionary<SignalKind, string> KindLabel = new()
        {
            { SignalKind.Home, "Home" },
            { SignalKind.Distant, "Distant" },
            { SignalKind.Starter, "Starter" },
            { SignalKind.Auto, "Automatic" }
        };

        public static Func<float> Seeded(int seed)
        {
            uint a = (uint)seed;
            return () =>
            {
                a = (a + 0x6d2b79f5);
                uint t = a;
                t = (uint)((long)(t ^ (t >> 15)) * (long)(t | 1));
                t ^= (uint)((long)(t + (long)((long)(t ^ (t >> 7)) * (long)(t | 61))));
                return ((t ^ (t >> 14))) / 4294967296f;
            };
        }

        private static (SignalKind kind, StationDef station) Classify(SignalDef sig, StationDef[] stations)
        {
            foreach (var st in stations)
            {
                if (!sig.rev)
                {
                    if (sig.s < st.platformStart && sig.s > st.platformStart - 700)
                        return (SignalKind.Home, st);
                    if (sig.s <= st.platformStart - 700 && sig.s > st.platformStart - 2200)
                        return (SignalKind.Distant, st);
                    if (sig.s >= st.platformEnd - 5 && sig.s < st.platformEnd + 400)
                        return (SignalKind.Starter, st);
                }
                else
                {
                    if (sig.s > st.platformEnd && sig.s < st.platformEnd + 700)
                        return (SignalKind.Home, st);
                    if (sig.s <= st.platformStart + 5 && sig.s > st.platformStart - 400)
                        return (SignalKind.Starter, st);
                }
            }
            return (SignalKind.Auto, null);
        }

        public static SignallingState Create(SignalDef[] signals, StationDef[] stations,
            JourneyStop[] stops, string destinationId, bool doubleLine,
            bool bufferStop = false, int seed = 1, float holdChance = 0.35f)
        {
            var rand = Seeded(seed);
            var all = new List<Signal>();

            for (int i = 0; i < signals.Length; i++)
            {
                var def = signals[i];
                var (kind, station) = Classify(def, stations);
                int stopIdx = -1;
                if (station != null)
                    stopIdx = Array.FindIndex(stops, x => x.stationId == station.id);

                bool isOrigin = station != null && stations.Length > 0 && station.id == stations[0].id;

                string name = station != null
                    ? $"{KindLabel[kind]} · {station.code}"
                    : $"Automatic {Mathf.Round(def.s / 100f) / 10f} km";

                var sig = new Signal
                {
                    id = i,
                    s = def.s,
                    lat = def.lat,
                    rev = def.rev,
                    kind = kind,
                    stationId = station?.id,
                    name = name,
                    stopIdx = stopIdx,
                    final = station?.id == destinationId,
                    aspect = Aspect.GREEN,
                    held = false,
                    holdWait = 0f,
                    waited = 0f,
                    approachTime = 0f,
                    spad = false,
                    failed = false,
                    failWait = 0f,
                    failWaited = 0f,
                    authorised = false
                };

                if (!sig.rev && kind == SignalKind.Home && !isOrigin && stopIdx >= 0 && rand() < holdChance)
                {
                    sig.held = true;
                    sig.holdWait = 12f + rand() * 18f;
                }

                all.Add(sig);
            }

            return new SignallingState
            {
                up = all.Where(x => !x.rev).OrderBy(x => x.s).ToList(),
                down = all.Where(x => x.rev).OrderByDescending(x => x.s).ToList(),
                fourAspect = doubleLine,
                bufferStop = bufferStop,
                passed = 0,
                version = 0,
                lastFront = null
            };
        }

        private static string Chain(string next, bool four)
        {
            if (next == Aspect.RED) return Aspect.YELLOW;
            if (next == Aspect.YELLOW) return four ? Aspect.YY : Aspect.GREEN;
            return Aspect.GREEN;
        }

        public static List<SignalEvent> Update(SignallingState st, SignallingContext ctx)
        {
            var events = new List<SignalEvent>();
            float front = ctx.front;
            float speed = ctx.speed;
            float dt = ctx.dt;
            bool changed = false;

            void Set(Signal sig, string a)
            {
                if (sig.aspect != a)
                {
                    sig.aspect = a;
                    changed = true;
                }
            }

            // Held home signals: clear once the driver has waited
            foreach (var sig in st.up)
            {
                if (!sig.held) continue;
                float d = sig.s - front;
                if (d > 0 && d < 1500) sig.approachTime += dt;
                if (d > 0 && d < 450 && speed < 0.1f) sig.waited += dt;
                if (sig.waited >= sig.holdWait || sig.approachTime > 150f || d < -50f)
                {
                    sig.held = false;
                    events.Add(new SignalEvent { type = "cleared", signal = sig });
                }
            }

            // Failed automatic signal: GR 9.02 wait
            foreach (var sig in st.up)
            {
                if (!sig.failed || sig.authorised) continue;
                float d = sig.s - front;
                if (d > 0 && d < 450 && speed < 0.1f) sig.failWaited += dt;
                if (sig.failWaited >= sig.failWait)
                {
                    sig.authorised = true;
                    events.Add(new SignalEvent { type = "authorised", signal = sig });
                }
            }

            // Player's direction: walk back from the end of the line
            string next = Aspect.RED; // buffer stop beyond last signal
            for (int i = st.up.Count - 1; i >= 0; i--)
            {
                var sig = st.up[i];
                bool danger = sig.held || sig.failed;

                if (sig.kind == SignalKind.Starter && sig.stopIdx >= 0)
                {
                    if (sig.final)
                        danger = true;
                    else if (!(ctx.rightAway?.Contains(sig.stopIdx) ?? false)
                             && !(ctx.stopIndex == sig.stopIdx && ctx.dwellDone))
                        danger = true;
                }

                string a = danger ? Aspect.RED : Chain(next, st.fourAspect);
                Set(sig, a);
                next = a;
            }

            // Opposite direction: blocks occupied by AI trains
            next = Aspect.GREEN;
            var spans = ctx.aiSpans ?? new List<float[]>();
            for (int i = st.down.Count - 1; i >= 0; i--)
            {
                var sig = st.down[i];
                float blockEnd = i + 1 < st.down.Count ? st.down[i + 1].s : float.NegativeInfinity;
                bool occupied = spans.Any(span => span[1] >= blockEnd && span[0] <= sig.s);
                string a = occupied ? Aspect.RED : Chain(next, st.fourAspect);
                Set(sig, a);
                next = a;
            }

            // Passing signals: SPAD if at danger
            if (st.lastFront.HasValue && front > st.lastFront.Value)
            {
                foreach (var sig in st.up)
                {
                    if (sig.s > st.lastFront.Value && sig.s <= front)
                    {
                        if (sig.aspect == Aspect.RED && sig.authorised)
                            events.Add(new SignalEvent { type = "passedAuthorised", signal = sig });
                        else if (sig.aspect == Aspect.RED && !sig.spad)
                        {
                            sig.spad = true;
                            events.Add(new SignalEvent { type = "spad", signal = sig });
                        }
                        else if (sig.aspect != Aspect.RED)
                        {
                            st.passed++;
                            events.Add(new SignalEvent { type = "passed", signal = sig });
                        }
                    }
                }
            }

            st.lastFront = front;
            if (changed) st.version++;
            return events;
        }

        public static Signal FailSignal(SignallingState st, float s, float waitSeconds)
        {
            var sig = st.up.FirstOrDefault(x => Mathf.Approximately(x.s, s) && x.kind == SignalKind.Auto);
            if (sig == null) return null;
            sig.failed = true;
            sig.failWait = waitSeconds;
            sig.failWaited = 0f;
            sig.authorised = false;
            return sig;
        }

        public static Signal NextStopSignalAfter(SignallingState st, float s)
        {
            return st.up.FirstOrDefault(x => x.s > s + 0.5f && x.kind != SignalKind.Distant);
        }

        public static NextSignalResult? NextSignal(SignallingState st, float front, float range = 2500f)
        {
            foreach (var sig in st.up)
            {
                if (sig.s > front + 0.5f)
                {
                    float distance = sig.s - front;
                    if (distance <= range)
                        return new NextSignalResult { signal = sig, distance = distance };
                    return null;
                }
            }
            return null;
        }
    }
}
