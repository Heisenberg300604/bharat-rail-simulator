// RouteLoader — load route JSON from Data/Routes/ or accept a generated leg.
// Parses the web game's route data format into C# structures.

using System;
using System.Collections.Generic;
using BharatRailSim.Simulation;
using UnityEngine;

namespace BharatRailSim.Core
{
    [Serializable]
    public class RouteJson
    {
        public string id;
        public string name;
        public SegmentJson[] segments;
        public ProfilePointJson[] profile;
        public StationJson[] stations;
        public SpeedLimitJson[] speedLimits;
        public SignalJson[] signals;
        public JourneyJson journey;
        public bool doubleLine;
        public AiTrainJson[] aiTrains;
    }

    [Serializable]
    public class SegmentJson
    {
        public string type; // "straight", "arc"
        public float length;
        public float radius;
        public string turn; // "left" | "right" (arc only), as in web routeMath.js
    }

    [Serializable]
    public class ProfilePointJson
    {
        public float s;
        public float z; // elevation in metres, as in web routeMath.js
    }

    [Serializable]
    public class StationJson
    {
        public string id;
        public string code;
        public string name;
        public float platformStart;
        public float platformEnd;
    }

    [Serializable]
    public class SpeedLimitJson
    {
        public float from;
        public float to;
        public float kmh;
        public string reason;
    }

    [Serializable]
    public class SignalJson
    {
        public float s;
        public float lat;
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
        public bool bufferStop;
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
        public float startFront;
        public float stopFront;
        public float departAt;
        public float maxKmh;
    }

    public static class RouteLoader
    {
        /// <summary>
        /// Load a route from a TextAsset (JSON file in Data/Routes/).
        /// </summary>
        public static RouteJson Load(TextAsset asset)
        {
            if (asset == null) return null;
            return JsonUtility.FromJson<RouteJson>(asset.text);
        }

        /// <summary>
        /// Convert parsed JSON into simulation-ready structures.
        /// </summary>
        public static SegmentDef[] ToSegments(RouteJson route)
        {
            var segs = new SegmentDef[route.segments.Length];
            for (int i = 0; i < route.segments.Length; i++)
            {
                segs[i] = new SegmentDef
                {
                    type = route.segments[i].type == "arc" ? SegmentDef.SegType.Arc : SegmentDef.SegType.Straight,
                    length = route.segments[i].length,
                    radius = route.segments[i].radius,
                    turnLeft = route.segments[i].turn == "left"
                };
            }
            return segs;
        }

        public static ProfilePoint[] ToProfile(RouteJson route)
        {
            var pts = new ProfilePoint[route.profile.Length];
            for (int i = 0; i < route.profile.Length; i++)
            {
                pts[i] = new ProfilePoint
                {
                    s = route.profile[i].s,
                    z = route.profile[i].z
                };
            }
            return pts;
        }

        public static SpeedLimit[] ToSpeedLimits(RouteJson route)
        {
            var lims = new SpeedLimit[route.speedLimits.Length];
            for (int i = 0; i < route.speedLimits.Length; i++)
            {
                lims[i] = new SpeedLimit
                {
                    from = route.speedLimits[i].from,
                    to = route.speedLimits[i].to,
                    kmh = route.speedLimits[i].kmh
                };
            }
            return lims;
        }

        public static JourneyConfig ToJourneyConfig(RouteJson route)
        {
            var j = route.journey;
            var stops = new JourneyStop[j.stops.Length];
            for (int i = 0; i < j.stops.Length; i++)
            {
                var src = j.stops[i];
                stops[i] = new JourneyStop
                {
                    stationId = src.stationId,
                    name = src.name,
                    marker = src.marker,
                    halfLength = src.halfLength,
                    dwell = src.dwell,
                    scheduled = src.scheduled,
                    final = src.final
                };
            }
            return new JourneyConfig
            {
                startDistance = j.startDistance,
                stopMarker = j.stopMarker,
                stopZoneHalfLength = j.stopZoneHalfLength,
                approachDistance = j.approachDistance,
                stopHoldSeconds = j.stopHoldSeconds,
                destinationId = j.destinationId,
                stops = stops
            };
        }

        public static StationDef[] ToStationDefs(RouteJson route)
        {
            var defs = new StationDef[route.stations.Length];
            for (int i = 0; i < route.stations.Length; i++)
            {
                defs[i] = new StationDef
                {
                    id = route.stations[i].id,
                    code = route.stations[i].code,
                    platformStart = route.stations[i].platformStart,
                    platformEnd = route.stations[i].platformEnd
                };
            }
            return defs;
        }

        public static SignalDef[] ToSignalDefs(RouteJson route)
        {
            var defs = new SignalDef[route.signals.Length];
            for (int i = 0; i < route.signals.Length; i++)
            {
                defs[i] = new SignalDef
                {
                    s = route.signals[i].s,
                    lat = route.signals[i].lat,
                    rev = route.signals[i].rev
                };
            }
            return defs;
        }
    }
}
