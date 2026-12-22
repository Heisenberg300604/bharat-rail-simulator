// RouteLoader — loads the web game's exported routes (Resources/Routes/net-<from>-<to>.json).
// Each file is the web `buildRoute(getRouteDef(id))` object minus its functions (web/scripts/export-shared.mjs).
// The classes below mirror that JSON shape for Unity's JsonUtility: [Serializable], public fields named
// exactly as the JSON keys. Keys a class leaves out are ignored; keys missing from a file keep the C#
// default (initialisers below = the web buildRoute defaults where it has one).
//
// `double` (the JSON key for "double line") is a C# keyword, so the field is declared as `@double`. The `@`
// is only a lexical escape: the field's real (metadata / reflection) name is `double`, and that is the name
// Unity's serializer and JsonUtility match against. RouteDataTests.JsonUtility_ReadsVerbatimDoubleField
// checks it (all 104 exported legs are double line, so the per-route check alone could not tell).
//
// Route samples stay in web numbers; Core/RouteSpace.cs is the only conversion to Unity coordinates.

using System;
using BharatRailSim.Simulation;
using UnityEngine;

namespace BharatRailSim.Core
{
    [Serializable]
    public class RouteJson
    {
        public string id;
        public RouteMetaJson meta;
        public SegmentJson[] segments;
        public ProfilePointJson[] profile;      // web routeMath createProfile points: z = elevation (m)
        public RouteGeometryJson geometry;      // web route.geometry (createRoute) without its functions
        public float length;
        public bool @double = true;             // JSON key "double"; web: def.double !== false
        public StationJson[] stations;
        public JourneyJson journey;
        public SpeedLimitJson[] speedLimits;
        public SignalJson[] signals;
        public RouteBridgeJson[] bridges;
        public RouteTunnelJson[] tunnels;
        public RouteLevelCrossingJson[] levelCrossings;
        public AiTrainJson[] aiTrains;
        public RouteParkedTrainJson[] parkedTrains;
        public RouteTerrainJson terrain;
        public RouteSceneryJson scenery;
        public RouteAmbienceJson ambience;
        public RouteThemeJson theme;
        public RouteRailJointsJson railJoints;
        public RouteTimetableRowJson[] timetable;
        public RouteExtraLineJson[] extraLines;      // MT1: third/fourth running lines (Rich scenery only)
        public RouteExtraTrainJson[] extraTraffic;   // MT2/MT3: the trains on them
    }

    /// <summary>MT1: an extra running line; from/to = the fully diverged stretch (a 260 m fan lies outside each end).</summary>
    [Serializable]
    public class RouteExtraLineJson
    {
        public string side; // "up" (left of the up main, lat 9) | "down" (right of the down main, lat -14.3)
        public float from;
        public float to;
    }

    /// <summary>MT2/MT3: a train on extraLines[line]. dir +1 runs up, -1 down; lat = the line's offset.</summary>
    [Serializable]
    public class RouteExtraTrainJson
    {
        public int line;
        public string id;
        public string type;
        public string livery;
        public string loco;
        public int coaches;
        public float maxKmh;
        public float departAt;
        public float startFront;
        public float stopFront;
        public bool vanish;
        public string appear;
        public int dir;
        public float lat;
    }

    [Serializable]
    public class RouteMetaJson
    {
        public string name;
        public string shortName;
        public string tagline;
        public string inspiredBy;
        public string region;
        public string difficulty;
        public string accent;
        public string[] features;
        public RouteSuggestedJson suggested;
        public RouteNetworkMetaJson network;
        public float lengthKm;
        public float maxKmh;
        public int stopsCount;
    }

    [Serializable]
    public class RouteSuggestedJson
    {
        public string weather;
        public string timeOfDay;
    }

    [Serializable]
    public class RouteNetworkMetaJson
    {
        public string corridor;
        public string from;
        public string to;
        public float realKm;
    }

    [Serializable]
    public class SegmentJson
    {
        public string type; // "straight", "arc"
        // double: the run loop (Simulation/RunLoop.cs RunGeometry) needs the web's exact numbers
        public double length;
        public double radius;
        public string turn; // "left" | "right" (arc only), as in web routeMath.js
    }

    [Serializable]
    public class ProfilePointJson
    {
        // double: elevations like 208.4088205128205 lose 1e-5 m in float, which shifts the gradient
        // under the train and, over a run, where it stops (Simulation/RunLoop.cs RunGeometry)
        public double s;
        public double z; // elevation in metres, as in web routeMath.js
    }

    [Serializable]
    public class RouteGeometryJson
    {
        public float length;
        public RouteGeometrySegmentJson[] segments;
    }

    [Serializable]
    public class RouteGeometrySegmentJson
    {
        public string type;
        public float length;
        public float curvature;
        public float startS;
        public float x0;
        public float z0;
        public float h0;
    }

    [Serializable]
    public class StationJson
    {
        public string id;
        public string name;
        public string hindi;
        public string code;
        public string regional;
        public string regionalScript;
        public int side = 1;
        public string size;
        public float dwell = 20f;
        public bool stop = true;
        public float platformStart;
        public float platformEnd;
        public float centerS;
        public float elevation;
        public string layoutId;
        public StationLayoutJson layout;
        public StationStyleJson style;
        public string category;
        public float crowd = 1f;
        public float msl;
        public string signature;
        public int realPlatforms;
        public float clearLeft;
        public float clearRight;
        public StationJunctionJson junction;
        public string[] sheds;
        public string shedSize;
        public float otherPfLength;
        public float ghatEnd;
        public float stopMarker = float.NaN; // never present in the network export; journey.stops carry the markers
    }

    [Serializable]
    public class StationLayoutJson
    {
        public StationPlatformJson[] platforms;
        public StationTrackJson[] tracks;
        public float canopy;
        public string building;
        public bool fob;
    }

    [Serializable]
    public class StationPlatformJson
    {
        public string id;
        public float[] lat; // [edge, far side] metres from the running line; > 0 = left (web convention)
    }

    [Serializable]
    public class StationTrackJson
    {
        public string id;
        public float offset;
    }

    [Serializable]
    public class StationStyleJson
    {
        public string building;
        public string trim;
        public string canopy;
        public string roof;
        public string dome;
    }

    [Serializable]
    public class StationJunctionJson
    {
        public string[] toward;
    }

    [Serializable]
    public class SpeedLimitJson
    {
        public double from;   // double: see Simulation SpeedLimit
        public double to;
        public float kmh;
        public string reason;
    }

    [Serializable]
    public class SignalJson
    {
        public float s;
        public float lat;
        public string aspect;
        public bool rev;
    }

    [Serializable]
    public class JourneyJson
    {
        public string originId;
        public string destinationId;
        public float startDistance;
        public float stopMarker;
        public float stopZoneHalfLength;
        public float approachDistance;
        public float stopHoldSeconds;
        public float bufferStop;   // route distance of the buffer stop (web: def.bufferStop ?? length - 40)
        public JourneyStopJson[] stops;
    }

    [Serializable]
    public class JourneyStopJson
    {
        public string stationId;
        public string name;
        public float marker;
        public float halfLength;
        public float dwell;
        public float scheduled;
        public bool final;
    }

    [Serializable]
    public class AiTrainJson
    {
        public string id;
        public string type;
        public string livery;
        public string loco;
        public int coaches;
        public float startFront;
        public float stopFront;
        public float departAt;
        public float maxKmh;
        public float dwell;
        public string[] haltAt;
        public AiHaltJson[] halts;
    }

    [Serializable]
    public class AiHaltJson
    {
        public float front;
        public float dwell;
        public string station;
    }

    [Serializable]
    public class RouteParkedTrainJson
    {
        public string line;
        public float frontS;
        public int coaches;
        public string livery;
        public string type;
        public string loco;
    }

    [Serializable]
    public class RouteBridgeJson
    {
        public string type = "girder";
        public float span = 30f;
        public float from;
        public float to;
        public string name;
        public RouteRiverJson river;
    }

    [Serializable]
    public class RouteRiverJson
    {
        public string name;
        public bool sandbanks;
        public float level;
    }

    [Serializable]
    public class RouteTunnelJson
    {
        public float from;
        public float to;
        public string name;
    }

    [Serializable]
    public class RouteLevelCrossingJson
    {
        public string id;
        public float s;
        public float closeAhead;
        public float whistleBoard;
    }

    [Serializable]
    public class RouteTerrainJson
    {
        public float noise = 2f;
        public RouteTerrainZoneJson[] zones;
    }

    [Serializable]
    public class RouteTerrainZoneJson
    {
        public float from;
        public float to;
        public float ramp;
        public RouteTerrainSideJson left;
        public RouteTerrainSideJson right;
    }

    [Serializable]
    public class RouteTerrainSideJson
    {
        public float rel;
    }

    [Serializable]
    public class RouteSceneryJson
    {
        public string biome = "plains";
        public float[] villages;
    }

    [Serializable]
    public class RouteAmbienceJson
    {
        public float sea;
    }

    [Serializable]
    public class RouteThemeJson
    {
        public string stationStyle;
    }

    [Serializable]
    public class RouteRailJointsJson
    {
        public float spacing = 13f;
        public RouteSpanJson[] lwr;
        public float lwrSpacing = 260f;
        public RouteSpanJson[] turnouts;     // web [a, b] pairs, exported as { from, to }
        public float[] levelCrossings;
        public RouteSpanJson[] bridges;      // web [a, b] pairs, exported as { from, to }
    }

    [Serializable]
    public class RouteSpanJson
    {
        public float from;
        public float to;
    }

    [Serializable]
    public class RouteTimetableRowJson
    {
        public string stationId;
        public float runSeconds;
        public float arrive;
        public float depart;   // absent on the last row (0 here)
    }

    public static class RouteLoader
    {
        public const string ResourcesFolder = "Routes";

        /// <summary>Load an exported route from Resources/Routes/&lt;routeId&gt;.json; null if there is none.</summary>
        public static RouteJson LoadById(string routeId)
        {
            if (string.IsNullOrEmpty(routeId)) return null;
            var asset = Resources.Load<TextAsset>(ResourcesFolder + "/" + routeId);
            if (asset == null) return null;
            var r = Parse(asset.text);
            Resources.UnloadAsset(asset); // the parsed classes are all we keep
            return r;
        }

        /// <summary>Load a route from a TextAsset (route JSON).</summary>
        public static RouteJson Load(TextAsset asset)
        {
            if (asset == null) return null;
            return Parse(asset.text);
        }

        /// <summary>Parse route JSON text.</summary>
        public static RouteJson Parse(string json)
        {
            if (string.IsNullOrEmpty(json)) return null;
            return JsonUtility.FromJson<RouteJson>(json);
        }

        /// <summary>
        /// The route geometry, exactly as the web buildRoute makes it: createRoute(segments, def.start ?? {}, profile).
        /// No network leg has a `start`, so it begins at x = 0, z = 0, heading = 0.
        /// </summary>
        public static Route BuildRoute(RouteJson r)
        {
            if (r == null) throw new ArgumentNullException(nameof(r));
            var start = new RouteStart { x = 0f, z = 0f, heading = 0f };
            return new Route(ToSegments(r), start, ToProfile(r));
        }

        /// <summary>Convert parsed JSON into simulation-ready structures.</summary>
        public static SegmentDef[] ToSegments(RouteJson route)
        {
            var src = route.segments ?? Array.Empty<SegmentJson>();
            var segs = new SegmentDef[src.Length];
            for (int i = 0; i < src.Length; i++)
            {
                segs[i] = new SegmentDef
                {
                    type = src[i].type == "arc" ? SegmentDef.SegType.Arc : SegmentDef.SegType.Straight,
                    length = (float)src[i].length,
                    radius = (float)src[i].radius,
                    turnLeft = src[i].turn == "left"
                };
            }
            return segs;
        }

        public static ProfilePoint[] ToProfile(RouteJson route)
        {
            var src = route.profile ?? Array.Empty<ProfilePointJson>();
            var pts = new ProfilePoint[src.Length];
            for (int i = 0; i < src.Length; i++)
                pts[i] = new ProfilePoint { s = (float)src[i].s, z = (float)src[i].z };
            return pts;
        }

        public static SpeedLimit[] ToSpeedLimits(RouteJson route)
        {
            var src = route.speedLimits ?? Array.Empty<SpeedLimitJson>();
            var lims = new SpeedLimit[src.Length];
            for (int i = 0; i < src.Length; i++)
            {
                lims[i] = new SpeedLimit
                {
                    from = src[i].from,
                    to = src[i].to,
                    kmh = src[i].kmh,
                    reason = src[i].reason
                };
            }
            return lims;
        }

        public static JourneyStop[] ToJourneyStops(RouteJson route)
        {
            var src = route.journey?.stops ?? Array.Empty<JourneyStopJson>();
            var stops = new JourneyStop[src.Length];
            for (int i = 0; i < src.Length; i++)
            {
                stops[i] = new JourneyStop
                {
                    stationId = src[i].stationId,
                    name = src[i].name,
                    marker = src[i].marker,
                    halfLength = src[i].halfLength,
                    dwell = src[i].dwell,
                    scheduled = src[i].scheduled,
                    final = src[i].final
                };
            }
            return stops;
        }

        public static JourneyConfig ToJourneyConfig(RouteJson route)
        {
            var j = route.journey;
            if (j == null) return null;
            return new JourneyConfig
            {
                startDistance = j.startDistance,
                stopMarker = j.stopMarker,
                stopZoneHalfLength = j.stopZoneHalfLength,
                approachDistance = j.approachDistance,
                stopHoldSeconds = j.stopHoldSeconds,
                destinationId = j.destinationId,
                stops = ToJourneyStops(route)
            };
        }

        public static StationDef[] ToStationDefs(RouteJson route)
        {
            var src = route.stations ?? Array.Empty<StationJson>();
            var defs = new StationDef[src.Length];
            for (int i = 0; i < src.Length; i++)
            {
                defs[i] = new StationDef
                {
                    id = src[i].id,
                    code = src[i].code,
                    platformStart = src[i].platformStart,
                    platformEnd = src[i].platformEnd
                };
            }
            return defs;
        }

        public static SignalDef[] ToSignalDefs(RouteJson route)
        {
            var src = route.signals ?? Array.Empty<SignalJson>();
            var defs = new SignalDef[src.Length];
            for (int i = 0; i < src.Length; i++)
            {
                defs[i] = new SignalDef
                {
                    s = src[i].s,
                    lat = src[i].lat,
                    rev = src[i].rev
                };
            }
            return defs;
        }
    }
}
