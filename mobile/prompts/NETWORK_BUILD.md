# Agent prompt: Bharat Network implementation

Use this prompt when building the network trip system for the mobile app.

---

## Context

The mobile app's main mode is the **Bharat Network**: pick any two cities on
India's main rail lines, the game plans the trip through real junctions and
generates condensed legs to drive. Based on `../web/docs/NETWORK_PLAN.md`.

The web game has 6 classic fixed routes. The mobile app does NOT port those
individually. The same corridors appear as network legs.

## Architecture

```
india-network.json (shared/)
       |
       v
IndiaNetwork.cs (graph: hubs + corridors)
       |
       v
TripPlanner.cs (shortest path: From -> To -> leg list)
       |
       v
LegGenerator.cs (corridor + seed -> playable route)
       |
       v
RouteLoader.cs (loads the generated route)
       |
       v
SimulationDriver.cs (drives the leg)
       |
       v
NetworkTripManager.cs (leg complete -> interlude -> next leg -> save)
```

## Rules

1. **Data from `shared/network/`.** Never hardcode stations or distances in C#.
2. **Every IR fact must be cited.** Station codes, distances, zones, speeds.
   Mark unverified data as `(assumption)`.
3. **LegGenerator is pure and deterministic.** Same corridor + seed = same route.
   No Unity dependencies. Unit-tested.
4. **LegGenerator output = same format as buildRoute.** Downstream systems
   (signalling, Kavach, journey, audio) work unchanged.
5. **Save after every leg.** Kill the app mid-trip, resume at the next leg.
6. **Continuous clock.** Time advances across legs. Night falls, dawn arrives.
7. **Highlights mode.** Each trip defines 3 scenic legs. "Drive highlights"
   skips the rest as "ride as passenger".

## Network data schema

```json
{
  "hubs": [
    {
      "code": "NDLS",
      "name": { "en": "New Delhi", "hi": "नई दिल्ली" },
      "lat": 28.64, "lng": 77.22,
      "zone": "NR", "class": "NSG1",
      "style": "delhi-sandstone", "terminus": true
    }
  ],
  "corridors": [
    {
      "id": "NDLS-AGC",
      "from": "NDLS", "to": "AGC",
      "distance_km": 195, "game_km": 20,
      "terrain": "yamuna-plains", "max_speed": 160,
      "line": "double", "electrified": true,
      "stations": [
        { "code": "NDLS", "km": 0, "stop": true },
        { "code": "GZB", "km": 4, "stop": true },
        { "code": "AGC", "km": 20, "stop": true }
      ],
      "biome": "north-plains",
      "signature": { "en": "160 km/h corridor" }
    }
  ],
  "trips": {
    "NDLS-MAS": {
      "name": { "en": "Grand Trunk" },
      "corridors": ["NDLS-AGC", "AGC-JHS", "JHS-BPL", "BPL-ET",
                     "ET-NGP", "NGP-BPQ", "BPQ-KZJ", "KZJ-BZA",
                     "BZA-GDR", "GDR-MAS"],
      "highlights": [0, 4, 9],
      "default_loco": "wap7",
      "default_rake": "lhb-rajdhani"
    }
  }
}
```

## Implementation order

1. Network data JSON (all starter hubs + corridors, cited)
2. TripPlanner (shortest path, pure, tested)
3. LegGenerator (start with NDLS-AGC, the simplest)
4. NetworkTripManager (leg transitions, interludes, save/resume)
5. Map UI (schematic India map on home screen)
6. Remaining corridors (one at a time, each with biome + signature)
