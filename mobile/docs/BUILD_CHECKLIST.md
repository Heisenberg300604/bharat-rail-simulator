# Build checklist

Run through before every Play Store submission.

## Pre-build

- [ ] `export-shared.mjs` run, `shared/` up to date
- [ ] All golden tests pass (`EditMode`)
- [ ] All play-mode tests pass
- [ ] No compiler warnings
- [ ] `ASSET_CREDITS.md` up to date for every model and sound

## Performance

- [ ] Benchmarked on budget Mali device (target: 30+ FPS Low)
- [ ] Benchmarked on mid-range device (target: 60 FPS Medium)
- [ ] Thermal test: 40 min drive, no throttling below 30 FPS
- [ ] Memory under 1.5 GB on Low tier
- [ ] No GC spikes during gameplay (Profiler check)
- [ ] Load time under 5 s on budget device

## Functionality

- [ ] Drive NDLS -> AGC end to end, no crashes
- [ ] All touch controls responsive
- [ ] Camera switching works (all 7 modes)
- [ ] Save & resume works (kill app mid-leg, reopen)
- [ ] Settings persist across app restart
- [ ] Horn, VCD, Kavach all functional
- [ ] Audio plays correctly (rail joints, horn, ambience)
- [ ] Haptic feedback fires on correct events
- [ ] Portrait and landscape both work (driving = landscape only)
- [ ] Safe area insets correct on notch devices

## Store requirements

- [ ] Target API 36+
- [ ] AAB size under 150 MB (with Play Asset Delivery)
- [ ] Privacy policy URL set (no data collected)
- [ ] Content rating questionnaire filled (PEGI 3 / Everyone)
- [ ] Store screenshots (at least 4): title screen, network map, driving, run card
- [ ] Feature graphic (1024x500)
- [ ] Short description (80 chars)
- [ ] Full description (4000 chars)
- [ ] No "Made with Unity" splash unless required by licence tier

## Final

- [ ] Internal testing track uploaded
- [ ] Tested by at least 2 devices (budget + mid-range)
- [ ] Version number incremented
- [ ] Git tag created
