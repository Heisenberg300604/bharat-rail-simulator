// TrackLayout — WHERE every piece of the railway stands. Pure placement code (no scene objects, no meshes),
// so it runs in EditMode tests and is compared number by number with the web game
// (Tests/EditMode/TrackWorldTests.cs against web/scripts/golden/track.mjs).
//
// Line-by-line port of:
//   web/src/game/world/trackLayout.js            createLine, buildLines (main, down, yard tracks, junction branches)
//   web/src/game/routes/buildRoute.js            yardTrackSpans, junctionBranchSpans, branchOffset, BRANCH, YARD_TRANSITION
//   web/src/game/routes/activeRoute.js           tunnelAt, bridgeAt
//   web/src/game/components/Track/TrackRoute.jsx stationZones, OHE steel, buffer stops, sleeper positions
//   web/src/game/components/Environment/Signals.jsx       posts, A/P marker plates, lit lamps per aspect
//   web/src/game/components/Environment/SpeedBoards.jsx   which boards, where
//   web/src/game/components/Environment/IncidentBoards.jsx where a caution-order board stands
//   web/src/game/components/Environment/Structures.jsx    bridge decks/piers/truss spans, tunnel bore + portals
//
// ALL numbers here are WEB numbers: positions are web world x/y/z (right-handed; Unity z = -web z), yaw is the
// web yaw about +Y, and a box item's sx/sy/sz are its sizes along the web local x (ALONG the track when
// yaw = -heading), y (up) and z (ACROSS the track). TrackFrame (TrackBuilder.cs) turns them into Unity.
//
// Terrain: three things read the ground — junction branch lines (they leave the formation), bridge pier feet
// and tunnel portal headwalls. They take delegates (groundY = web terrain.groundY(s, lat), naturalY = web
// terrain.naturalAt(terrain.row(s), lat)); with null delegates they fall back to the values noted below.

using System;
using System.Collections.Generic;
using System.Globalization;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    /// <summary>web line.sample(s): a point of a track at its lateral offset from the route.</summary>
    public struct LineSample
    {
        public float x, y, z;     // web world
        public float heading;     // of this track (differs from the route's where the track fans out)
        public float lx, lz;      // this track's own left vector
        public float offset;      // lateral offset from the route at s (lat > 0 = left)
    }

    /// <summary>web fillInstances item: a unit box at (x, y, z), turned by yaw, scaled (sx, sy, sz).</summary>
    public struct BoxItem
    {
        public float x, y, z, yaw, sx, sy, sz;
        public float s;           // route distance it belongs to (for chunking; not a web field)
    }

    /// <summary>One track (web createLine).</summary>
    public sealed class TrackLine
    {
        public string id;
        public float from, to;
        public bool branch;
        public bool isMain, isDown;
        // MT1 extra running lines (web line.extra): dir != 0
        public int extraIndex = -1, dir;
        public double baseLat, extraLat, divFrom, divTo; // the main it leaves, its own offset, the fully diverged span
        public bool Extra => extraIndex >= 0;
        // MT4 crossovers (web line.crossover): the station it leads into, or null
        public string crossoverOf;

        internal Route geo;
        public Func<double, double> offsetFn;
        internal Func<float, float, float> groundY;   // branch lines only
        internal double branchBase;

        public float OffsetAt(double s) => (float)offsetFn(s);

        public LineSample Sample(float s)
        {
            SampleResult b = geo.Sample(s);
            double o = offsetFn(s);
            double slope = offsetFn(s + 0.5) - offsetFn(s - 0.5); // lateral change per metre
            float heading = (float)(b.heading - Math.Atan(slope));
            float y = b.y;
            if (branch)
            {
                // level with the yard near the split, then on the ground (web yFn)
                double w = TrackLayout.Smoothstep(20, 60, branchBase - o);
                if (w > 0 && groundY != null) y = (float)(b.y + w * (groundY(s, (float)o) - b.y));
            }
            return new LineSample
            {
                offset = (float)o,
                heading = heading,
                x = (float)(b.x + b.lx * o),
                z = (float)(b.z + b.lz * o),
                y = y,
                lx = (float)Math.Sin(heading),
                lz = (float)-Math.Cos(heading),
            };
        }
    }

    public struct YardSpan
    {
        public int station;       // index in route.stations
        public int index;         // index in station.layout.tracks
        public string trackId;
        public float offset;      // the track's lateral offset when fully diverged
        public float baseLat;     // the running line it leaves: 0 (up) or -5.3 (down)
        public float fanStart, fanEnd;
        public bool atStart, atEnd;
    }

    public struct BranchSpan
    {
        public int station;
        public float from, to, split;
        public int dir;
        public float baseLat;
    }

    /// <summary>OHE portal zone of a station (web stationZones).</summary>
    public struct StationZone
    {
        public float from, to, farLat, nearLat;
    }

    public struct SignalPost
    {
        public int id;            // index in route.signals = Signal.id of the simulation
        public float s, lat;
        public bool rev;
        public float x, y, z, yaw;
        public string plate;      // "A" (automatic), "P" (distant) or "" (none)
        public float px, py, pz;  // plate centre
    }

    public struct LitLamp
    {
        public float y;           // above the post's foot
        public int color;         // 0 red, 1 yellow, 2 green (TrackLayout.LampColors)
    }

    public struct BoardPlace
    {
        public float s;
        public string kind;       // speed boards: "speed" | "end"; caution order: "caution" | "tsrSpeed" | "termination"
        public string label;
        public float x, y, z, yaw;
    }

    public struct TrussSpan
    {
        public float len;         // span length rounded to 0.1 m (the web's truss key)
        public int panels;
        public float x, y, z, yaw;
    }

    public sealed class BridgePlan
    {
        public float from, to, span, depth;
        public string type;
        public float deckLo, deckHi;       // lateral edges of the deck slab
        public float deckFrom, deckTo;
        public readonly List<BoxItem> piers = new();
        public readonly List<TrussSpan> trusses = new();
    }

    public struct PortalSlice
    {
        public float la, lb, yArch, top;
    }

    public sealed class PortalPlan
    {
        public float s;
        public int dir;                    // -1 entry (tunnel.from), +1 exit
        public float x, y, z, heading;     // web frame of the portal (route sample at s)
        public float x0, x1;               // headwall extent along the track, relative to s
        public float topMax;
        public PortalSlice[] slices;
    }

    public sealed class TunnelPlan
    {
        public float from, to, tubeFrom, tubeTo, floorFrom, floorTo;
        public PortalPlan[] portals;
    }

    public struct Bore
    {
        public float c, hw, wall, crown;
    }

    public static class TrackLayout
    {
        // ── web constants ──
        public const float DownLineOffset = -5.3f;          // routes/stationLayouts.js DOWN_LINE_OFFSET
        public const float YardTransition = 260f;           // buildRoute.js YARD_TRANSITION
        public const float BranchRadius = 700f, BranchMaxSlope = 0.3f, BranchLength = 800f; // buildRoute.js BRANCH
        public const float Gauge = 1.676f, BallastTop = 0.35f, SleeperTop = 0.5f, RailHeight = 0.16f; // gameConfig TRACK
        public const float RailTop = SleeperTop + RailHeight;
        public const float SleeperSpacing = 0.7f;
        public const float OheSpacing = 60f;                // TrackRoute.jsx
        public const float MastUp = 3.6f;
        public const float MastDown = -5.3f - 3.6f;
        public const float ContactWireHeight = RailTop + 5.5f;
        public const float MessengerHeight = ContactWireHeight + 1.2f;
        public const float BoardLat = 4.6f, BoardY = 2.6f;  // SpeedBoards.jsx / IncidentBoards.jsx
        public const float LampTopYellow = 4.7f, LampGreen = 4.3f, LampYellow = 3.9f, LampRed = 3.5f; // Signals.jsx LAMP_Y
        public const float LampFaceX = 0.27f;               // Signals.jsx FACE_X
        public static readonly string[] LampColors = { "#ff2414", "#ffb000", "#19e676" }; // red, yellow, green

        /// <summary>web terrain.js BORE.</summary>
        public static Bore BoreFor(bool doubleLine) => doubleLine
            ? new Bore { c = -2.65f, hw = 6.7f, wall = 4.4f, crown = 9.4f }
            : new Bore { c = 0f, hw = 3.8f, wall = 4.6f, crown = 8.3f };

        public static double Smoothstep(double a, double b, double x)
        {
            double t = Math.Min(Math.Max((x - a) / (b - a), 0), 1);
            return t * t * (3 - 2 * t);
        }

        public static bool HasJunction(StationJson st) =>
            st != null && st.junction != null && st.junction.toward != null && st.junction.toward.Length > 0;

        // ───────────────────────────────────────────────────────────── lines

        /// <summary>web yardTrackSpans(route).</summary>
        public static List<YardSpan> YardTrackSpans(RouteJson r)
        {
            var spans = new List<YardSpan>();
            if (r.stations == null) return spans;
            for (int si = 0; si < r.stations.Length; si++)
            {
                var st = r.stations[si];
                var tracks = st.layout?.tracks;
                if (tracks == null) continue;
                for (int i = 0; i < tracks.Length; i++)
                {
                    float stagger = i * 70f;
                    float fanStart = st.platformStart - 60f - stagger - YardTransition;
                    float fanEnd = st.platformEnd + 60f + stagger + YardTransition;
                    spans.Add(new YardSpan
                    {
                        station = si, index = i, trackId = tracks[i].id, offset = tracks[i].offset,
                        baseLat = r.@double && tracks[i].offset < 0 ? DownLineOffset : 0f,
                        fanStart = fanStart, fanEnd = fanEnd,
                        atStart = fanStart < 0, atEnd = fanEnd > r.journey.bufferStop,
                    });
                }
            }
            return spans;
        }

        /// <summary>web branchOffset(d).</summary>
        public static double BranchOffset(double d)
        {
            if (d <= 0) return 0;
            double d1 = (double)BranchRadius * BranchMaxSlope;
            return d <= d1 ? d * d / (2.0 * BranchRadius) : d1 * d1 / (2.0 * BranchRadius) + (d - d1) * BranchMaxSlope;
        }

        /// <summary>web junctionBranchSpans(route).</summary>
        public static List<BranchSpan> JunctionBranchSpans(RouteJson r)
        {
            var spans = new List<BranchSpan>();
            if (r.stations == null) return spans;
            var yard = YardTrackSpans(r);
            for (int i = 0; i < r.stations.Length; i++)
            {
                if (!HasJunction(r.stations[i])) continue;
                bool any = false;
                YardSpan outer = default;
                foreach (var y in yard)
                {
                    if (y.station != i) continue;
                    if (!any || y.offset < outer.offset) outer = y;   // reduce: strictly smaller replaces
                    any = true;
                }
                if (!any) continue;
                int dir = i == 0 ? 1 : -1;
                float split = dir > 0 ? outer.fanEnd - YardTransition : outer.fanStart + YardTransition;
                float from = dir > 0 ? split : split - BranchLength;
                float to = dir > 0 ? split + BranchLength : split;
                if (from < 0 || to > r.length) continue;
                spans.Add(new BranchSpan { station = i, from = from, to = to, split = split, dir = dir, baseLat = outer.offset });
            }
            return spans;
        }

        /// <summary>
        /// web buildLines(r): [0] the main line, then the down main (double routes), every station's yard
        /// tracks, then the junction branch lines. groundY (web terrain.groundY) is only read by branch lines;
        /// null keeps them level with the formation.
        /// </summary>
        public static List<TrackLine> BuildLines(Route geo, RouteJson r, Func<float, float, float> groundY = null)
        {
            float end = r.journey.bufferStop + 10f;
            var list = new List<TrackLine>
            {
                new TrackLine { id = "main", from = 0f, to = geo.length, geo = geo, offsetFn = _ => 0.0, isMain = true },
            };
            if (r.@double)
                list.Add(new TrackLine { id = "down", from = 0f, to = end, geo = geo, offsetFn = _ => DownLineOffsetD, isDown = true });
            foreach (var sp0 in YardTrackSpans(r))
            {
                var sp = sp0;
                var fn = YardOffset(sp);
                list.Add(new TrackLine
                {
                    id = r.stations[sp.station].id + "-" + sp.trackId,
                    from = sp.atStart ? 0f : Math.Max(0f, sp.fanStart),
                    to = sp.atEnd ? end : Math.Min(end, sp.fanEnd),
                    geo = geo, offsetFn = fn,
                });
            }
            foreach (var b0 in JunctionBranchSpans(r))
            {
                var b = b0;
                double bb = b.baseLat, split = b.split;
                int dir = b.dir;
                list.Add(new TrackLine
                {
                    id = "branch-" + r.stations[b.station].id, from = b.from, to = b.to, branch = true,
                    geo = geo, offsetFn = s => bb - BranchOffset(dir * (s - split)), groundY = groundY, branchBase = bb,
                });
            }
            return list;
        }

        private static double W(float f) => RunGeometry.Widen(f);
        public const double DownLineOffsetD = -5.3;
        public const double ExtraUpLat = 9.0, ExtraDownLat = -14.3, ExtraFan = 260; // web EXTRA_LINE

        /// <summary>web buildExtraLines(r): MT1 third/fourth running lines ("xup-i" / "xdn-i"). Rich scenery only.</summary>
        public static List<TrackLine> BuildExtraLines(Route geo, RouteJson r)
        {
            var list = new List<TrackLine>();
            if (!r.@double || r.extraLines == null) return list;
            for (int i = 0; i < r.extraLines.Length; i++)
            {
                var x = r.extraLines[i];
                bool up = x.side == "up";
                double bs = up ? 0 : DownLineOffsetD, o = up ? ExtraUpLat : ExtraDownLat;
                double from = W(x.from), to = W(x.to), a0 = from - ExtraFan, b1 = to + ExtraFan;
                list.Add(new TrackLine
                {
                    id = (up ? "xup-" : "xdn-") + i, from = (float)a0, to = (float)b1, geo = geo,
                    offsetFn = s => bs + (o - bs) * Math.Min(Smoothstep(a0, from, s), 1 - Smoothstep(to, b1, s)),
                    extraIndex = i, dir = up ? 1 : -1, baseLat = bs, extraLat = o, divFrom = from, divTo = to,
                });
            }
            return list;
        }

        /// <summary>web crossoverAvoid(route): level crossings ± 8 m, bridges, tunnels.</summary>
        public static SRange[] CrossoverAvoid(RouteJson r)
        {
            var list = new List<SRange>();
            if (r.levelCrossings != null) foreach (var lc in r.levelCrossings) list.Add(new SRange(W(lc.s) - 8, W(lc.s) + 8));
            if (r.bridges != null) foreach (var b in r.bridges) list.Add(new SRange(W(b.from), W(b.to)));
            if (r.tunnels != null) foreach (var t in r.tunnels) list.Add(new SRange(W(t.from), W(t.to)));
            return list.ToArray();
        }

        /// <summary>web buildCrossovers(r): MT4 up main -> down main before stations with down-side loops ("xo-id").</summary>
        public static List<TrackLine> BuildCrossovers(Route geo, RouteJson r)
        {
            var list = new List<TrackLine>();
            if (!r.@double) return list;
            var order = new List<int>();
            var fan = new Dictionary<int, double>();
            foreach (var sp in YardTrackSpans(r))
            {
                if (sp.offset >= 0 || sp.atStart) continue;
                if (!fan.TryGetValue(sp.station, out double f)) { order.Add(sp.station); f = double.PositiveInfinity; }
                fan[sp.station] = Math.Min(f, W(sp.fanStart));
            }
            var avoid = CrossoverAvoid(r);
            foreach (int st in order)
            {
                var span = Reception.CrossoverSpan(fan[st], avoid);
                if (span.from < 10) continue;
                list.Add(new TrackLine
                {
                    id = "xo-" + r.stations[st].id, from = (float)(span.from - 2), to = (float)(span.to + 2), geo = geo,
                    offsetFn = s => Reception.CrossoverOffset(span.from, span.to, DownLineOffsetD, s),
                    crossoverOf = r.stations[st].id,
                });
            }
            return list;
        }

        /// <summary>web playerLine: the player's own track. offsetAt = RunState.PlayerOffsetAt.</summary>
        public static TrackLine PlayerLine(Route geo, Func<double, double> offsetAt) =>
            new TrackLine { id = "player", from = 0f, to = geo.length, geo = geo, offsetFn = offsetAt };

        /// <summary>Station ids and platform edges (web STATIONS[i].layout.platforms).</summary>
        public static ReceptionStation[] PlatformsOf(RouteJson r)
        {
            var src = r.stations ?? Array.Empty<StationJson>();
            var o = new ReceptionStation[src.Length];
            for (int i = 0; i < o.Length; i++)
            {
                var pfs = src[i].layout?.platforms ?? Array.Empty<StationPlatformJson>();
                o[i] = new ReceptionStation { id = src[i].id, platformStart = W(src[i].platformStart), platformEnd = W(src[i].platformEnd), platforms = new PlatformDef[pfs.Length] };
                for (int k = 0; k < pfs.Length; k++)
                {
                    var lat = pfs[k].lat ?? Array.Empty<float>();
                    var d = new double[lat.Length];
                    for (int j = 0; j < d.Length; j++) d[j] = W(lat[j]);
                    o[i].platforms[k] = new PlatformDef { id = pfs[k].id, lat = d };
                }
            }
            return o;
        }

        /// <summary>What web planPlayerReception reads from the active route.</summary>
        public static ReceptionInput ReceptionInputFor(RouteJson r, Func<double> rand)
        {
            var yards = new List<YardTrackDef>();
            var lines = BuildYardOffsets(r);
            int n = 0;
            foreach (var sp in YardTrackSpans(r))
                yards.Add(new YardTrackDef { stationId = r.stations[sp.station].id, trackId = sp.trackId, offset = W(sp.offset), fanStart = W(sp.fanStart), offsetAt = lines[n++] });
            var parked = r.parkedTrains ?? Array.Empty<RouteParkedTrainJson>();
            var ids = new string[parked.Length];
            for (int i = 0; i < ids.Length; i++) ids[i] = parked[i].line;
            return new ReceptionInput
            {
                doubleLine = r.@double, downOffset = DownLineOffsetD, stations = PlatformsOf(r), yard = yards.ToArray(),
                parkedLines = ids, avoid = CrossoverAvoid(r), rand = rand ?? (() => 1.0),
            };
        }

        private static List<Func<double, double>> BuildYardOffsets(RouteJson r)
        {
            var list = new List<Func<double, double>>();
            foreach (var sp in YardTrackSpans(r)) list.Add(YardOffset(sp));
            return list;
        }

        /// <summary>web createLine offsetFn of a yard track: fans out of its running line and merges back.</summary>
        private static Func<double, double> YardOffset(YardSpan sp)
        {
            double o = W(sp.offset), bs = W(sp.baseLat);
            double fanStart = W(sp.fanStart), fanEnd = W(sp.fanEnd);
            double a1 = fanStart + YardTransition;  // fully diverged
            double b0 = fanEnd - YardTransition;    // starts merging back
            bool atStart = sp.atStart, atEnd = sp.atEnd;
            return s =>
            {
                double outW = atStart ? 1 : Smoothstep(fanStart, a1, s);
                double back = atEnd ? 1 : 1 - Smoothstep(b0, fanEnd, s);
                return bs + (o - bs) * Math.Min(outW, back);
            };
        }

        /// <summary>web TrackRoute.jsx sleepers: for (s = line.from + 0.4; s &lt; line.to; s += 0.7).</summary>
        public static int SleeperCount(TrackLine line)
        {
            int n = 0;
            for (double s = line.from + 0.4; s < line.to; s += 0.7) n++;
            return n;
        }

        /// <summary>MT4 crossover: where it still lies over a main line, that line's sleepers carry it.</summary>
        public static bool SleeperOnMain(TrackLine line, double offset) =>
            line.crossoverOf != null && (Math.Abs(offset) < 2 || Math.Abs(offset - DownLineOffsetD) < 2);

        // ───────────────────────────────────────────────────────────── tunnels / bridges lookup

        /// <summary>web tunnelAt(s, margin).</summary>
        public static bool TunnelAt(RouteJson r, float s, float margin = 0f)
        {
            if (r.tunnels == null) return false;
            foreach (var t in r.tunnels) if (s > t.from - margin && s < t.to + margin) return true;
            return false;
        }

        /// <summary>web bridgeAt(s, margin) (every exported bridge carries the track).</summary>
        public static bool BridgeAt(RouteJson r, float s, float margin = 0f)
        {
            if (r.bridges == null) return false;
            foreach (var b in r.bridges) if (s > b.from - margin && s < b.to + margin) return true;
            return false;
        }

        // ───────────────────────────────────────────────────────────── OHE steel, buffers

        /// <summary>web stationZones(): where OHE portal frames span every track.</summary>
        public static List<StationZone> StationZones(RouteJson r, List<TrackLine> lines)
        {
            var zones = new List<StationZone>();
            if (r.stations == null) return zones;
            foreach (var st in r.stations)
            {
                string prefix = st.id + "-";
                float minFrom = st.platformStart - 30f;
                float maxTo = st.platformEnd + 30f;
                foreach (var l in lines)
                {
                    if (!l.id.StartsWith(prefix, StringComparison.Ordinal)) continue;
                    minFrom = Math.Min(minFrom, l.from);
                    maxTo = Math.Max(maxTo, l.to);
                }
                float lo = r.@double ? -5.3f : 0f;
                float hi = float.NegativeInfinity;
                if (st.layout?.platforms != null)
                    foreach (var pf in st.layout.platforms)
                        if (pf.lat != null)
                            foreach (float v in pf.lat) { lo = Math.Min(lo, v); hi = Math.Max(hi, v); }
                zones.Add(new StationZone { from = Math.Max(0f, minFrom), to = maxTo, farLat = lo - 1.5f, nearLat = hi + 0.8f });
            }
            return zones;
        }

        private static BoxItem OnMain(Route geo, float s, float lat, float y, float sx, float sy, float sz)
        {
            SampleResult p = geo.Sample(s);
            return new BoxItem { s = s, x = p.x + p.lx * lat, y = y + p.y, z = p.z + p.lz * lat, yaw = -p.heading, sx = sx, sy = sy, sz = sz };
        }

        /// <summary>
        /// web TrackRoute.jsx `ohe`: cantilever masts on the open line (both sides on double track), portal
        /// frames over station yards, nothing in tunnels; then the junction branch masts.
        /// extra (MT1, Rich): over a turnout one long cantilever carries both wires; along the extra line it has its
        /// own mast. masts != null (Rich): every cantilever is put there as one model instance (yaw: arm towards the
        /// track, sx = sy = sz = 1) instead of three boxes.
        /// </summary>
        public static List<BoxItem> OheItems(Route geo, RouteJson r, List<TrackLine> lines, List<TrackLine> extra = null, List<BoxItem> masts = null)
        {
            var items = new List<BoxItem>();
            var zones = StationZones(r, lines);
            const float mh = MessengerHeight, cw = ContactWireHeight;
            for (float s = 20f; s < geo.length; s += OheSpacing)
            {
                if (TunnelAt(r, s, 6f)) continue;
                int zi = -1;
                for (int i = 0; i < zones.Count; i++) if (s >= zones[i].from && s <= zones[i].to) { zi = i; break; }
                if (zi >= 0)
                {
                    var zone = zones[zi];
                    // a junction branch leaving the yard: widen the portal so its far post stands clear of it
                    float farLat = zone.farLat;
                    foreach (var l in lines)
                    {
                        if (!l.branch || s < l.from || s > l.to) continue;
                        float o = l.OffsetAt(s);
                        if (o > farLat - 4.5f && o < farLat + 4.5f) farLat = o - 4.5f;
                    }
                    float span = zone.nearLat - farLat;
                    items.Add(OnMain(geo, s, zone.nearLat, 4.6f, 0.45f, 9.2f, 0.45f));
                    items.Add(OnMain(geo, s, farLat, 4.6f, 0.45f, 9.2f, 0.45f));
                    items.Add(OnMain(geo, s, (zone.nearLat + farLat) / 2f, mh + 0.9f, 0.35f, 0.6f, span));
                }
                else
                {
                    int sides = r.@double ? 2 : 1;
                    for (int k = 0; k < sides; k++)
                    {
                        float mast = k == 0 ? MastUp : MastDown;
                        float track = k == 0 ? 0f : -5.3f;
                        TrackLine xl = null;
                        if (extra != null)
                            foreach (var l in extra)
                                if (l.baseLat == (k == 0 ? 0 : DownLineOffsetD) && s > l.from && s < l.to) { xl = l; break; }
                        if (xl != null)
                        {
                            float e = xl.OffsetAt(s);
                            float o = Math.Sign(mast - track);      // +1: masts stand on the +lat side of this track
                            float sep = Math.Abs(e - track);
                            if (sep >= 1.5f && sep < 6f)
                            {
                                // over the turnout: the mast moves out beyond the extra line, one long arm carries both wires
                                float far = e + o * 3.6f;
                                items.Add(OnMain(geo, s, far, 4.15f, 0.32f, 8.3f, 0.32f));
                                items.Add(OnMain(geo, s, (far + track) / 2f, mh + 0.3f, 0.12f, 0.12f, Math.Abs(far - track) + 0.6f));
                                items.Add(OnMain(geo, s, track, (mh + cw) / 2f, 0.05f, mh - cw, 0.05f));
                                items.Add(OnMain(geo, s, e, (mh + cw) / 2f, 0.05f, mh - cw, 0.05f));
                                continue;
                            }
                            if (sep >= 6f) Cantilever(geo, s, e + o * 3.6f, e, items, masts);
                        }
                        Cantilever(geo, s, mast, track, items, masts);
                    }
                }
            }
            // junction branch lines: a cantilever mast on the outer side every 60 m once clear of the yard portals
            foreach (var l in lines)
            {
                if (!l.branch) continue;
                for (float s = l.from + 30f; s < l.to; s += OheSpacing)
                {
                    bool under = false;
                    foreach (var z in zones)
                        if (s >= z.from && s <= z.to) { under = l.OffsetAt(s) > z.farLat - 4.5f; break; }
                    if (under) continue;
                    LineSample p = l.Sample(s);
                    if (masts != null)
                    {
                        var m = OnLine(p, s, -3.6f, 0f, 1f, 1f, 1f);
                        m.yaw += (float)Math.PI; // the branch track is on this mast's left
                        masts.Add(m);
                        continue;
                    }
                    items.Add(OnLine(p, s, -3.6f, 4.15f, 0.32f, 8.3f, 0.32f));
                    items.Add(OnLine(p, s, -1.8f, mh + 0.3f, 0.12f, 0.12f, 4.2f));
                    items.Add(OnLine(p, s, 0f, (mh + cw) / 2f, 0.05f, mh - cw, 0.05f));
                }
            }
            return items;
        }

        private static void Cantilever(Route geo, float s, float mast, float track, List<BoxItem> items, List<BoxItem> masts)
        {
            const float mh = MessengerHeight, cw = ContactWireHeight;
            if (masts != null)
            {
                var m = OnMain(geo, s, mast, 0f, 1f, 1f, 1f);
                if (track > mast) m.yaw += (float)Math.PI; // the track is on the mast's left: turn the model round
                masts.Add(m);
                return;
            }
            items.Add(OnMain(geo, s, mast, 4.15f, 0.32f, 8.3f, 0.32f));
            items.Add(OnMain(geo, s, (mast + track) / 2f, mh + 0.3f, 0.12f, 0.12f, Math.Abs(mast - track) + 0.6f));
            items.Add(OnMain(geo, s, track, (mh + cw) / 2f, 0.05f, mh - cw, 0.05f));
        }

        private static BoxItem OnLine(in LineSample p, float s, float lat, float y, float sx, float sy, float sz) =>
            new BoxItem { s = s, x = p.x + p.lx * lat, y = y + p.y, z = p.z + p.lz * lat, yaw = -p.heading, sx = sx, sy = sy, sz = sz };

        /// <summary>web TrackRoute.jsx `buffers`: a buffer stop at the end of every line that ends.</summary>
        public static List<BoxItem> BufferItems(RouteJson r, List<TrackLine> lines)
        {
            var items = new List<BoxItem>();
            float bufferStop = r.journey.bufferStop;
            foreach (var line in lines)
            {
                if (line.from <= 1f) items.Add(Buffer(line, 2f));
                if (line.to >= bufferStop) items.Add(Buffer(line, bufferStop + 1.5f));
            }
            return items;
        }

        private static BoxItem Buffer(TrackLine line, float s)
        {
            LineSample p = line.Sample(s);
            return new BoxItem { s = s, x = p.x, y = RailTop + 0.6f + p.y, z = p.z, yaw = -p.heading, sx = 0.7f, sy = 1.2f, sz = 2.6f };
        }

        // ───────────────────────────────────────────────────────────── signals

        /// <summary>web Signals.jsx signalKind(def): "home" | "distant" | "starter" | "auto".</summary>
        public static string SignalKindOf(RouteJson r, float s)
        {
            if (r.stations != null)
                foreach (var st in r.stations)
                {
                    if (s < st.platformStart && s > st.platformStart - 700f) return "home";
                    if (s <= st.platformStart - 700f && s > st.platformStart - 2200f) return "distant";
                    if (s >= st.platformEnd - 5f && s < st.platformEnd + 400f) return "starter";
                }
            return "auto";
        }

        /// <summary>web Signals.jsx `posts` + `plates`: one post per route signal (both directions).</summary>
        public static SignalPost[] SignalPosts(Route geo, RouteJson r)
        {
            var defs = r.signals ?? Array.Empty<SignalJson>();
            var posts = new SignalPost[defs.Length];
            for (int id = 0; id < defs.Length; id++)
            {
                var def = defs[id];
                string plate = "";
                if (!def.rev)
                {
                    string kind = SignalKindOf(r, def.s);
                    if (kind == "auto") plate = "A";
                    else if (kind == "distant") plate = "P";
                }
                posts[id] = SignalPostAt(geo, id, def.s, def.lat, def.rev, plate);
            }
            return posts;
        }

        /// <summary>One post: where it stands, which way it faces, where its marker plate ("A" / "P" / "") hangs.</summary>
        public static SignalPost SignalPostAt(Route geo, int id, float s, float lat, bool rev, string plate)
        {
            SampleResult p = geo.Sample(s);
            // face the train that reads it: the player's signals face back down the line
            float yaw = -p.heading + (rev ? 0f : (float)Math.PI);
            var post = new SignalPost
            {
                id = id, s = s, lat = lat, rev = rev,
                x = p.x + p.lx * lat, y = p.y, z = p.z + p.lz * lat, yaw = yaw, plate = plate ?? "",
            };
            if (post.plate != "")
            {
                float c = (float)Math.Cos(yaw), sn = (float)-Math.Sin(yaw);
                post.px = post.x + c * 0.2f;
                post.py = post.y + 2.75f;
                post.pz = post.z + sn * 0.2f;
            }
            return post;
        }

        /// <summary>web Signals.jsx litLamps(aspect): fills `lamps` (length >= 2), returns how many are lit.</summary>
        public static int LitLamps(string aspect, LitLamp[] lamps)
        {
            switch (aspect)
            {
                case Aspect.RED:
                    lamps[0] = new LitLamp { y = LampRed, color = 0 };
                    return 1;
                case Aspect.YELLOW:
                    lamps[0] = new LitLamp { y = LampYellow, color = 1 };
                    return 1;
                case Aspect.YY:
                    lamps[0] = new LitLamp { y = LampYellow, color = 1 };
                    lamps[1] = new LitLamp { y = LampTopYellow, color = 1 };
                    return 2;
                default:
                    lamps[0] = new LitLamp { y = LampGreen, color = 2 };
                    return 1;
            }
        }

        // ───────────────────────────────────────────────────────────── boards

        private static BoardPlace Board(Route geo, float s, string kind, string label)
        {
            SampleResult p = geo.Sample(s);
            return new BoardPlace
            {
                s = s, kind = kind, label = label,
                x = p.x + p.lx * BoardLat, y = p.y, z = p.z + p.lz * BoardLat,
                yaw = (float)(-p.heading + Math.PI / 2 + Math.PI),
            };
        }

        /// <summary>
        /// web SpeedBoards.jsx: a yellow triangle with the speed 30 m before a lower limit, a yellow "T" disc
        /// where a higher limit begins (GR 15.09); none within 20 m of the start, in tunnels or on bridges.
        /// </summary>
        public static List<BoardPlace> SpeedBoards(Route geo, RouteJson r)
        {
            var outList = new List<BoardPlace>();
            if (r.speedLimits == null) return outList;
            var lim = new List<SpeedLimitJson>(r.speedLimits);
            // stable sort by `from` (JS Array.sort is stable)
            for (int i = 1; i < lim.Count; i++)
            {
                var v = lim[i];
                int j = i - 1;
                while (j >= 0 && lim[j].from > v.from) { lim[j + 1] = lim[j]; j--; }
                lim[j + 1] = v;
            }
            for (int i = 1; i < lim.Count; i++)
            {
                var before = lim[i - 1];
                var l = lim[i];
                float s;
                string kind, label;
                if (l.kmh < before.kmh) { s = (float)(l.from - 30); kind = "speed"; label = ((double)l.kmh).ToString("R", CultureInfo.InvariantCulture); }
                else if (l.kmh > before.kmh) { s = (float)before.to; kind = "end"; label = "T"; }
                else continue;
                if (!(s > 20f) || TunnelAt(r, s, 10f) || BridgeAt(r, s, 10f)) continue;
                outList.Add(Board(geo, s, kind, label));
            }
            return outList;
        }

        /// <summary>web IncidentBoards.jsx: where this run's caution-order boards stand (plan: IncidentState.boards).</summary>
        public static List<BoardPlace> IncidentBoards(Route geo, IList<TsrBoard> boards)
        {
            var outList = new List<BoardPlace>();
            if (boards == null) return outList;
            foreach (var b in boards) outList.Add(Board(geo, b.s, b.kind, b.label ?? ""));
            return outList;
        }

        // ───────────────────────────────────────────────────────────── bridges

        /// <summary>web Structures.jsx DECK_DEPTH.</summary>
        public static float DeckDepth(string type) => type switch
        {
            "girder" => 2.6f, "viaduct" => 2.4f, "sea" => 1.8f, "truss" => 1.4f, _ => 2.4f,
        };

        /// <summary>web deckLats(double): lateral extent of the deck for the route's tracks.</summary>
        public static void DeckLats(bool doubleLine, out float lo, out float hi)
        {
            lo = doubleLine ? -5.3f - 3.4f : -3.4f;
            hi = 3.4f;
        }

        /// <summary>
        /// web buildBridges() for bridges that carry the track (all network bridges do; the Pamban lift span,
        /// the old bridge and the road bridge alongside exist only on the classic routes and are not ported).
        /// naturalY = web terrain.naturalAt(terrain.row(s), lat); null = 8 m below the rails (no river bed known).
        /// </summary>
        public static List<BridgePlan> Bridges(Route geo, RouteJson r, Func<float, float, float> naturalY = null)
        {
            var list = new List<BridgePlan>();
            if (r.bridges == null) return list;
            DeckLats(r.@double, out float lo, out float hi);
            foreach (var b in r.bridges)
            {
                float D = DeckDepth(b.type);
                var plan = new BridgePlan
                {
                    from = b.from, to = b.to, span = b.span, type = b.type, depth = D,
                    deckLo = lo - 0.6f, deckHi = hi + 0.6f, deckFrom = b.from - 2f, deckTo = b.to + 2f,
                };
                int n = Math.Max(1, JsRound((b.to - b.from) / (double)b.span));
                float mid = (lo + hi) / 2f;
                for (int k = 0; k <= n; k++)
                {
                    float s = b.from + (b.to - b.from) * k / n;
                    SampleResult p = geo.Sample(s);
                    float natural = naturalY != null ? naturalY(s, mid) : p.y - 8f;
                    // piers: down to the ground, river bed or sea bed
                    float ground = k == 0 || k == n ? p.y - D - 1f : Math.Min(natural, p.y - D) - 3f;
                    float top = p.y - D;
                    float h = Math.Max(0.5f, top - ground);
                    float width = hi - lo + (b.type == "viaduct" ? 0.4f : -0.6f);
                    float thick = b.type == "viaduct" ? 3.2f : b.type == "sea" ? 1.6f : 2.6f;
                    plan.piers.Add(new BoxItem { s = s, x = p.x + p.lx * mid, y = ground + h / 2f, z = p.z + p.lz * mid, yaw = -p.heading, sx = thick, sy = h, sz = width });
                    if (b.type == "viaduct" && h > 25f) // tall viaduct piers flare out at the bottom
                        plan.piers.Add(new BoxItem { s = s, x = p.x + p.lx * mid, y = ground + 6f, z = p.z + p.lz * mid, yaw = -p.heading, sx = thick + 1.6f, sy = 12f, sz = width + 2.2f });
                    if (k < n && b.type == "truss")
                    {
                        float sm = b.from + (b.to - b.from) * (k + 0.5f) / n;
                        SampleResult q = geo.Sample(sm);
                        double len = (b.to - b.from) / (double)n - 1;
                        float key = (float)(JsRound(len * 10) / 10.0);
                        plan.trusses.Add(new TrussSpan { len = key, panels = Math.Max(4, JsRound(key / 8.0)), x = q.x, y = q.y, z = q.z, yaw = -q.heading });
                    }
                }
                list.Add(plan);
            }
            return list;
        }

        /// <summary>JS Math.round (halves round up).</summary>
        public static int JsRound(double v) => (int)Math.Floor(v + 0.5);

        // ───────────────────────────────────────────────────────────── tunnels

        /// <summary>web boreProfile(bore): [lat, height] points of the tunnel lining, left wall foot to right wall foot.</summary>
        public static float[] BoreProfile(Bore bore)
        {
            var pts = new List<float> { bore.c + bore.hw, -0.1f, bore.c + bore.hw, bore.wall };
            for (int k = 1; k < 12; k++)
            {
                double a = k / 12.0 * Math.PI;
                pts.Add((float)(bore.c + bore.hw * Math.Cos(a)));
                pts.Add((float)(bore.wall + (bore.crown - bore.wall) * Math.Sin(a)));
            }
            pts.Add(bore.c - bore.hw); pts.Add(bore.wall);
            pts.Add(bore.c - bore.hw); pts.Add(-0.1f);
            return pts.ToArray();
        }

        /// <summary>
        /// web buildTunnels(): bore + floor spans and the two masonry portals of every tunnel. groundY = web
        /// terrain.groundY; null = the web's hill height over a portal (crown + 4 m above the rails' ground).
        /// </summary>
        public static List<TunnelPlan> Tunnels(Route geo, RouteJson r, Func<float, float, float> groundY = null)
        {
            var list = new List<TunnelPlan>();
            if (r.tunnels == null) return list;
            Bore bore = BoreFor(r.@double);
            foreach (var tn in r.tunnels)
            {
                var plan = new TunnelPlan
                {
                    from = tn.from, to = tn.to, tubeFrom = tn.from - 0.4f, tubeTo = tn.to + 0.4f,
                    floorFrom = tn.from - 0.8f, floorTo = tn.to + 0.8f, portals = new PortalPlan[2],
                };
                for (int e = 0; e < 2; e++)
                {
                    float s = e == 0 ? tn.from : tn.to;
                    int dir = e == 0 ? -1 : 1;
                    SampleResult p = geo.Sample(s);
                    float lo = bore.c - bore.hw - 1.4f;
                    float hi = bore.c + bore.hw + 1.4f;
                    const int N = 18;
                    var portal = new PortalPlan
                    {
                        s = s, dir = dir, x = p.x, y = p.y, z = p.z, heading = p.heading,
                        x0 = dir < 0 ? -1.4f : 0f, x1 = dir < 0 ? 0f : 1.4f, slices = new PortalSlice[N],
                    };
                    float topMax = 0f;
                    for (int k = 0; k < N; k++)
                    {
                        float la = lo + (hi - lo) * k / N;
                        float lb = lo + (hi - lo) * (k + 1) / N;
                        float lm = (la + lb) / 2f;
                        float u = (lm - bore.c) / bore.hw;
                        float yArch = Math.Abs(u) < 1f ? bore.wall + (bore.crown - bore.wall) * (float)Math.Sqrt(1 - u * u) : -0.2f;
                        float ground = groundY != null ? groundY(s - dir * 3f, lm) : p.y + bore.crown + 4f;
                        float top = Math.Max(bore.crown + 2f, ground - p.y + 1.2f);
                        topMax = Math.Max(topMax, top);
                        portal.slices[k] = new PortalSlice { la = la, lb = lb, yArch = yArch, top = top };
                    }
                    portal.topMax = topMax;
                    plan.portals[e] = portal;
                }
                list.Add(plan);
            }
            return list;
        }
    }
}
