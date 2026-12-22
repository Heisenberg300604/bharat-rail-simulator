// VehicleContract — the shared types between the rake (Train/TrainController.cs, Train/OtherTrains.cs,
// Train/RakeLayout.cs) and the vehicle models (Train/VehicleModels.cs, Train/VehicleVisual.cs).
// Lead-owned (P4 of prompts/PORT_ORCHESTRATOR.md): don't change a signature here without the lead.
//
// UNITY VEHICLE FRAME (every vehicle GameObject): origin = body centre, y = 0 at the RAIL TOP,
// +Z forward (towards the loco's leading end), +X right, +Y up. Web vehicle frame (Train.jsx,
// trainModels.js): x forward, y up from the rail top, z right  ->  Unity (web.z, web.y, web.x).
// That swaps two axes, so a triangle copied index-for-index from the web is wound the wrong way:
// reverse every triangle when porting procedural geometry.

using UnityEngine;

namespace BharatRailSim.Train
{
    /// <summary>Web buildVehicleList entry kinds.</summary>
    public enum VehicleKind
    {
        Locomotive, // GLB loco (LOCOMOTIVES[model].model), procedural fallback body
        Coach,      // procedural coach (coaches.js) or a COACH_MODELS GLB body within its lodM
        Glb,        // a COACH_TYPES entry with its own GLB (bvzi, bcna, btpn): wagons and the brake van
    }

    /// <summary>One vehicle to draw (web buildVehicleList item, without the placement fields).</summary>
    public struct VehicleSpec
    {
        public VehicleKind kind;
        public string type;          // coach type id ("lhb", "icf", "boxn", "bvzi", ...) or "locomotive"
        public string locoId;        // for locomotives: LOCOMOTIVES id ("wap7", "wag9", "wap4", "wcam1", ...)
        public string livery;        // web livery id ("lhb", "lhbBlue", "humsafar", "icfBlue", "boxn", ...)
        public string van;           // "eog" | "slr": the luggage/generator van at an end of the rake (RakeLayout.VanAt); null = none
        public bool turned;          // runs with its own rear (-Z) leading, so its +Z end faces the back of the train
        public bool isVan;           // goods train's brake van (bvzi)
        public bool isPlayer;
        public bool isAi;
        public bool parked;          // standing at a station yard (web '-parked' variants: no shadows, markers only)
        public bool rearCab;         // a trainset's rear driving car: its own red lamps, no X / LV board
        public bool lastVehicle;     // rear of its train: carries the tail lamp / end-of-train indicators
        public float length;         // body length, metres
        public float bogieSpacing;   // between bogie pivots, metres
        public float wheelRadius;
        public float[] axleOffsets;  // per bogie, from its pivot, metres
    }

    /// <summary>Lamp state for one vehicle, set by the rake every frame it changes.</summary>
    public struct LampState
    {
        public bool head;            // white head lamp lit (leading loco, running)
        public bool markers;         // marker lamps lit at the leading end
        public bool markersRed;      // markers show red (a parked or trailing end)
        public bool tail;            // tail lamp / EOT flasher on the last vehicle
        public bool tailOn;          // the flasher's current phase
        public float night;          // 0 day .. 1 night (Atmosphere Env.lamps): glow strength and the headlight
    }
}
