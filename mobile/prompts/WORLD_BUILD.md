# Agent prompt: world and scenery generation

Use this prompt when building terrain, track, scenery, stations and roads.

---

## Context

The mobile app rebuilds the web game's procedural world generation in Unity's
mesh API. The same seeds produce the same placement (villages appear at the
same spots), but the rendering uses Unity's pipeline (URP materials, GPU
instancing, LODs).

## Rules

1. **Same seeds.** The web game uses seed 9001 for rich scenery. The mobile
   app uses the same seeds for the same placement. Test by comparing object
   counts and positions at the same `s` values.
2. **Terrain = corridor mesh.** Chunked, generated from the route's vertical
   profile and terrain zones. Same groundY function, same edge fade.
3. **Counter-clockwise winding.** Terrain triangles must be CCW from above,
   same as the web game, or back-face culling hides the ground.
4. **Scenery height = terrain.groundY.** Never place objects with raw height.
5. **Platforms on level track only.** Enforced by route validation.
6. **Draw-call budget per tier.** See PERFORMANCE_OPT.md.
7. **Biome kits per corridor.** Each corridor's `biome` field selects the
   scenery kit: north-plains, chambal-ravines, deccan-scrub, central-forest,
   delta-paddy, odisha-coast, bengaluru-plateau, western-ghats, konkan-coast,
   tamil-plains.

## Station variety (from NETWORK_PLAN)

| Style | Region | Architecture |
| :-- | :-- | :-- |
| `delhi-sandstone` | Northern | Sandstone-coloured, Mughal arches |
| `mumbai-gothic` | Western | Indo-Gothic, pointed arches |
| `chennai-saracenic` | Southern | Indo-Saracenic, red and white |
| `howrah-brick` | Eastern | Red brick, wide canopy |
| `odisha-temple` | Odisha | Temple motifs, carved stone |
| `bengaluru-granite` | Karnataka | Granite, modern canopy |
| `generic-wayside` | Everywhere | The existing station building |

Station class (NSG1-6, SG, HG) sets platform count, crowd density, building
size and dwell time.

## Implementation order

1. TerrainGenerator — chunked mesh from route profile
2. TrackBuilder — rails, sleepers, ballast, OHE
3. StationBuilder — platforms, buildings, boards (using station style + class)
4. SceneryBuilder — biome-driven houses, trees, props
5. RoadBuilder — road, traffic, level crossings
