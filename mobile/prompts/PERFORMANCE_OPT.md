# Agent prompt: performance optimization

Use this prompt when optimizing the mobile app for budget Android phones.

---

## Context

The mobile app must run at 60 FPS (30 FPS floor) on a budget Mali phone
(MediaTek Helio/Dimensity 6000, ~12k phone). These phones have weak GPUs,
limited memory (3-4 GB shared), and throttle aggressively under heat.

## Per-tier budgets

| Budget | Low | Medium | High |
| :-- | :-: | :-: | :-: |
| Draw calls | <80 | <150 | <250 |
| Triangles/frame | <300k | <800k | <2M |
| Texture memory | <128 MB | <256 MB | <512 MB |
| FPS target | 60 (30 floor) | 60 | 60 |

## Optimization checklist

### Rendering
- [ ] URP SimpleLit on Low tier (not full PBR Lit)
- [ ] ASTC textures everywhere (4-8x less GPU memory)
- [ ] Reversed-Z depth (URP default, early-Z works)
- [ ] Shadows off on Low, train-only on Medium
- [ ] Dynamic resolution scaling (drop to 720p if FPS < 50)
- [ ] SRP Batcher enabled, materials share shader variants
- [ ] GPU instancing for repeated objects (sleepers, trees, OHE)
- [ ] Distance-based LOD for locos and coaches
- [ ] View distance 800m on Low (1.2km Medium, 1.5km High)
- [ ] Scenery density 0.3x on Low

### CPU
- [ ] Physics in FixedUpdate at 1/60s, never in Update
- [ ] Burst compile hot loops (stepTrain, terrain sampling)
- [ ] No GC allocations during gameplay (pre-allocate, pool)
- [ ] Async leg loading (don't freeze during transitions)
- [ ] Object pooling for scenery chunks

### Memory
- [ ] ASTC textures (biggest memory saver)
- [ ] Mesh LODs (fewer vertices at distance)
- [ ] Audio: Vorbis compressed, streaming for long clips
- [ ] Unload previous leg's assets during interlude
- [ ] Total target: <1.5 GB on Low tier

### Thermal
- [ ] 30 FPS cap option (halves GPU work)
- [ ] Adaptive Performance on Samsung (thermal API)
- [ ] Reduce quality tier if thermal state >= 2
- [ ] Log thermal state every 10s during benchmarks

### APK size
- [ ] Play Asset Delivery for models + audio (not in base APK)
- [ ] Base APK < 50 MB
- [ ] Strip unused Unity modules (Physics, XR, etc.)

## Measurement

Use `Scripts/Debug/BenchmarkRunner.cs`: teleport to 5 points per corridor at
100 km/h, record 3s each, cab + orbit. Record results in `docs/PERFORMANCE_LOG.md`.

Always measure BEFORE and AFTER an optimization, on the same device.
