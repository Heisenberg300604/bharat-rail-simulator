# Bharat Rail Simulator --- Web Folder Audit

> **Scope:** `web/` only\
> **Repository:** https://github.com/zishan049/bharat-rail-simulator\
> **Document type:** Static-source audit notes and verification
> checklist\
> **Status:** Preliminary findings. Every finding must be independently
> verified against the current checkout before implementation.

------------------------------------------------------------------------

## 1. Purpose

This document identifies areas in the Web application that deserve
investigation for performance, rendering efficiency, UI reliability,
accessibility, asset delivery, and maintainability.

It is not permission to blindly implement every suggestion. Some items
are confirmed observations from source inspection; others are hypotheses
that require runtime profiling or reproduction.

The primary objective is to improve the existing implementation while
preserving its current architecture, gameplay behaviour, visual
identity, and supported devices.

## 2. Mandatory: Verify Findings Before Doing Anything

**This section is mandatory. Do not skip it. Do not modify code until
the verification report is complete.**

Before making any code changes, the agent must:

1.  Pull or inspect the latest repository state and identify the exact
    commit/branch being audited.
2.  Read the current `web/` source, package scripts, dependencies,
    configuration, and relevant documentation. Do not assume this report
    perfectly matches the latest code.
3.  Trace each reported item to the actual implementation and its
    callers/dependencies.
4.  Reproduce suspected bugs where possible.
5.  Run the existing checks available in the project: build, lint,
    tests, type checks (if configured), and relevant browser/device
    checks.
6.  Profile performance claims rather than treating theoretical costs as
    proven bottlenecks.
7.  Record evidence, including file paths, line numbers, reproduction
    steps, console output, measurements, and screenshots/traces where
    useful.
8.  Classify each item using the verification statuses below.
9.  Identify possible regressions and compatibility implications before
    proposing a fix.

### Verification status definitions

  -----------------------------------------------------------------------
  Status                  Meaning                 Permitted action
  ----------------------- ----------------------- -----------------------
  Confirmed               Reproduced or           May propose a targeted
                          conclusively            fix
                          demonstrated by         
                          source/runtime evidence 

  Partially confirmed     The underlying          Investigate further; do
                          behaviour exists, but   not overstate
                          impact or conditions    
                          are uncertain           

  Not reproduced          Could not reproduce     Do not change code
                          with the available      without new evidence
                          environment             

  Not applicable          The relevant code has   Mark stale and move on
                          changed or the finding  
                          does not apply          

  Optimization            No defect established;  Benchmark before and
  opportunity             a measurable            after
                          improvement may be      
                          possible                

  Needs measurement       Cannot be decided by    Collect runtime/profile
                          source inspection alone data first
  -----------------------------------------------------------------------

### Required verification report --- before implementation

Produce this table first and show it to the user/requester before
editing files:

  -----------------------------------------------------------------------------
  ID          Finding      Evidence /       Status      Impact      Proposed
                           reproduction                             action
  ----------- ------------ ---------------- ----------- ----------- -----------
  V-01        Adaptive DPR Record device,   Pending     Unknown     Measure
              behaviour    DPR, frame-time                          first
                           trace                                    

  V-02        Shadow       Capture shadow   Pending     Unknown     Measure
              workload     map/render stats                         first

  V-03        Terrain      Profile route    Pending     Unknown     Measure
              generation   initialization                           first
              cost                                                  

  V-04        Chunk        CPU profile      Pending     Unknown     Measure
              visibility   while moving                             first
              overhead                                              

  V-05        GLB geometry Compare          Pending     Unknown     Inspect
              expansion    source/output                            assets
                           buffer sizes                             

  V-06        GLB cache    Trace            Pending     Unknown     Verify
              and disposal route/model                              ownership
              lifecycle    switching                                

  V-07        Simulation   CPU profile      Pending     Unknown     Measure
              hot paths    representative                           first
                           gameplay                                 

  V-08        AI traffic   Profile varying  Pending     Unknown     Measure
              update cost  AI counts                                first

  V-09        Loading      Compare          Pending     Unknown     Reproduce
              progress     displayed                                
              accuracy     progress with                            
                           actual asset                             
                           readiness                                

  V-10        Network map  Test             Pending     Unknown     Reproduce
              keyboard     keyboard-only                            
              access       interaction                              

  V-11        HUD layout   Test supported   Pending     Unknown     Reproduce
              at viewport  viewport sizes                           
              extremes                                              

  V-12        Asset        Inspect          Pending     Unknown     Measure
              delivery and production                               first
              caching      network                                  
                           waterfall and                            
                           headers                                  
  -----------------------------------------------------------------------------

**Stop condition:** If a finding cannot be verified, do not implement a
speculative fix for it. Report what was checked, what could not be
tested, and what evidence would be needed.

After verification, present the proposed changes and their expected
effects. Do not proceed with broad or risky changes without approval.
Small, clearly scoped fixes may be implemented only when they are
confirmed, low-risk, and consistent with the repository's conventions.

## 3. Audit summary

The inspected implementation shows a number of good architectural
choices:

-   Instanced rendering for repeated objects.
-   Chunk-oriented world rendering and visibility handling.
-   Simulation work separated from React's UI update cycle.
-   HUD snapshot publication at a throttled interval.
-   Quality presets and adaptive pixel ratio.
-   GLB loading with Meshopt support and geometry merging.
-   A small external game store with `useSyncExternalStore`.

These are strengths to preserve. The audit should focus on reducing
unnecessary work and proving bottlenecks, not replacing the
architecture.

### Preliminary attention chart

This is a qualitative review priority, not a count of confirmed defects.

  Area                                    Preliminary attention   Priority
  --------------------------------------- ----------------------- ----------
  Terrain and scenery generation          High                    P1
  GLB geometry processing and lifecycle   High                    P1
  Simulation CPU hot paths                High                    P1
  AI traffic calculations                 Medium--High            P1
  Asset delivery and initial loading      High                    P1
  Mobile/responsive UI validation         Medium--High            P1
  Network map accessibility               Medium                  P1
  Rendering/DPR/shadow tuning             Medium                  P2
  HUD and React update efficiency         Medium                  P2
  General component cleanup               Low unless measured     P3

**Priority definitions:** P0 = release-blocking or severe; P1 =
important; P2 = worthwhile improvement; P3 = optional cleanup. Do not
assign a severity until evidence supports it.

## 4. Rendering and Three.js

**Primary file:** `web/src/game/GameCanvas.jsx`

### Existing strengths to preserve

-   Memoization around the canvas component.
-   Quality-based pixel-ratio limits.
-   Adaptive resolution scaling.
-   Capability detection for rendering features.
-   Paused/demand rendering behaviour where applicable.
-   Scene and renderer references kept outside frequently changing React
    state.

### Items to verify

  ----------------------------------------------------------------------------
  ID                Investigation     Why it matters    Verification
  ----------------- ----------------- ----------------- ----------------------
  R-01              Adaptive DPR      Rapid quality     Record DPR and
                    threshold         changes can cause frame-time over a
                    stability         oscillation       sustained scene

  R-02              Renderer          Recreation may    Toggle
                    recreation on     cause visible     antialiasing/quality
                    settings changes  stalls or         repeatedly and inspect
                                      resource churn    cleanup

  R-03              Shadow map        Shadow-casting    Capture renderer stats
                    workload          lights/objects    and GPU frame time
                                      can be expensive  with shadows on/off

  R-04              GPU preference    Some devices have Test integrated GPU
                    fallback          limited or shared and mobile browser
                                      graphics          
                                      resources         

  R-05              Paused rendering  Demand rendering  Pause/resume and
                    lifecycle         should not leave  inspect frame activity
                                      stale animation   
                                      or input          
                                      behaviour         
  ----------------------------------------------------------------------------

### Recommendations, only if supported by evidence

-   Smooth frame-time measurements and use hysteresis before changing
    DPR.
-   Keep shadow-casting objects and shadow-map updates limited to what
    materially affects the view.
-   Ensure renderer resources are correctly released when the renderer
    is intentionally recreated.
-   Retain graceful fallback paths for unsupported capabilities.

Do not remove visual features solely to improve a synthetic benchmark.
Compare perceived quality and frame pacing as well as average FPS.

## 5. Terrain, scenery, chunks, and instancing

**Files to inspect:**

-   `web/src/game/components/Environment/Terrain.jsx`
-   `web/src/game/components/Environment/Scenery.jsx`
-   `web/src/game/world/ChunkedInstances.jsx`
-   `web/src/game/world/ChunkedMeshes.jsx`
-   Related geometry and route-generation modules.

The current use of chunks and instancing is a sound foundation.

### Items to verify

  -----------------------------------------------------------------------
  ID                Investigation     Potential impact  Evidence required
  ----------------- ----------------- ----------------- -----------------
  W-01              Terrain geometry  Startup CPU time  Profile
                    creation and      and memory        route/scene
                    normal                              initialization
                    calculation                         

  W-02              Repeated scenery  CPU time and      Compare repeated
                    generation        allocations       route loads

  W-03              Chunk visibility  Per-frame CPU     CPU profile while
                    checks            cost              moving through
                                                        dense scenery

  W-04              Instance counts   GPU submission    Renderer
                    and draw calls    cost              statistics by
                                                        quality preset

  W-05              Material          GPU state changes Inspect material
                    duplication       and memory        identities and
                                                        draw calls

  W-06              Resource disposal Memory growth     Heap/GPU memory
                    on world          over repeated     observations
                    replacement       route changes     across repeated
                                                        switches

  W-07              Distance detail   GPU/CPU cost at   Compare
                                      long viewing      near/mid/far
                                      distances         scene profiles
  -----------------------------------------------------------------------

### Potential improvements

-   Cache deterministic, route-specific generated data when reuse is
    beneficial.
-   Reuse compatible materials and geometry.
-   Consider distance-based levels of detail for dense scenery.
-   Reduce far-distance instance density only when visual testing
    confirms acceptable results.
-   Consider worker-based preprocessing for expensive CPU-only geometry
    work if profiling shows main-thread stalls.
-   Confirm that chunk eviction and route changes dispose owned GPU
    resources without disposing shared resources still in use.

### Suggested visual detail tiers

  -----------------------------------------------------------------------
  Distance band                       Possible representation
  ----------------------------------- -----------------------------------
  Near                                Full detail, important objects and
                                      animation

  Mid                                 Simplified geometry and reduced
                                      vegetation density

  Far                                 Low-detail silhouettes, merged
                                      static geometry, terrain colour
                                      variation
  -----------------------------------------------------------------------

These tiers are a design proposal, not an instruction to implement a new
LOD system without profiling.

## 6. GLB model loading and memory

**Primary file:** `web/src/game/world/models/loadGlbModel.js`

### Existing strengths

-   `GLTFLoader` and Meshopt decoder integration.
-   Promise-based model cache.
-   Geometry merging by material.
-   Removal of unused vertex attributes.
-   Bounding-volume calculation.

### Important investigation: indexed versus non-indexed geometry

The loader currently converts indexed geometry with `toNonIndexed()`
before processing. This can expand vertex data substantially, depending
on the model and vertex sharing.

Do not assume this is necessarily a bug: merging, transforms, material
grouping, or model-specific data may make a particular representation
necessary.

Verify by comparing:

-   Original index count and vertex count.
-   Processed vertex count.
-   Position/normal/UV buffer byte sizes.
-   Merge compatibility and resulting draw calls.
-   Visual correctness, especially normals and UV seams.

### Other checks

  -----------------------------------------------------------------------
  ID                      Investigation           Verification
  ----------------------- ----------------------- -----------------------
  G-01                    Float32 attribute       Compare input/output
                          expansion               byte sizes and visual
                                                  correctness

  G-02                    Geometry cloning for    Measure peak memory
                          separated nodes         during model processing

  G-03                    Cache lifetime          Inspect whether unused
                                                  cached models remain
                                                  retained indefinitely

  G-04                    Geometry/material       Trace every consumer
                          disposal ownership      and cleanup path

  G-05                    Texture compression     Inspect texture
                                                  formats, dimensions,
                                                  and transfer sizes

  G-06                    GLB compression and     Inspect file sizes and
                          delivery                network waterfall

  G-07                    Worker preprocessing    Measure main-thread
                                                  stalls before proposing
                                                  worker complexity
  -----------------------------------------------------------------------

### Potential improvements

-   Preserve indexed geometry where the processing pipeline supports it
    correctly.
-   Consider KTX2/Basis textures for suitable assets.
-   Use Meshopt/Draco only where they provide a net benefit for the
    actual assets and supported decoder path.
-   Avoid loading optional models before they are needed.
-   Make cache ownership and disposal rules explicit.
-   Consider worker-based preprocessing only if measured main-thread
    work justifies it.

## 7. Simulation and CPU workload

**Primary files:**

-   `web/src/game/SimulationDriver.jsx`
-   `web/src/game/state/gameStore.js`
-   `web/src/game/simulation/` and its imported modules.

The architecture separates simulation state from React's presentation
snapshots. Preserve that separation.

### Hot paths to profile

-   Train physics and state updates.
-   AI train iteration and proximity checks.
-   Signal and Kavach calculations.
-   Incident updates.
-   Station and route proximity calculations.
-   Weather/environment updates.
-   Audio parameter updates.
-   Repeated route data traversal and object allocation.

### Update-frequency guidance

These are candidate frequencies for non-critical systems, not blanket
requirements. Verify gameplay and simulation correctness before changing
any update cadence.

  Subsystem                                                              Candidate cadence
  ---------------------------------------- -----------------------------------------------
  Train physics                              Existing fixed timestep; preserve correctness
  Train rendering                                                     Display refresh rate
  HUD snapshots                                      Existing approximately 10 Hz approach
  Nearby AI presentation/ambient checks                         Consider 10--20 Hz if safe
  Distant AI presentation/ambient checks                          Consider 2--5 Hz if safe
  Non-critical ambience                                          Event-driven or throttled

**Safety/correctness constraint:** Do not reduce the update frequency of
train physics, signalling, Kavach, collision/incident logic, or any
gameplay-critical calculation merely to save CPU. First identify whether
the calculation is safety-critical, presentation-only, or ambient.

### Required measurements

-   Main-thread frame time.
-   Simulation callback duration.
-   Long tasks and garbage-collection pauses.
-   CPU usage with different AI train counts.
-   Performance in dense station and weather scenarios.
-   Behaviour at variable display refresh rates and under tab
    throttling.

## 8. React state, HUD, and UI rendering

**Files to inspect:**

-   `web/src/app/App.jsx`
-   `web/src/ui/HUD.jsx`
-   `web/src/ui/StartScreen.jsx`
-   `web/src/ui/NetworkMap.jsx`
-   Other menu, modal, and overlay components.

### Existing strengths

The game store uses mutable simulation state with immutable snapshots
for UI subscribers. It throttles HUD-oriented publication rather than
forcing React to render on every simulation frame.

### Items to verify

  -----------------------------------------------------------------------
  ID                      Investigation           Recommendation
  ----------------------- ----------------------- -----------------------
  U-01                    HUD snapshot            Subscribe components
                          subscription breadth    only to the state they
                                                  need

  U-02                    Expensive HUD           Memoize or precompute
                          formatting              only where profiling
                                                  supports it

  U-03                    Route/menu rerender     Avoid rerendering
                          coupling                unrelated screens on
                                                  selection changes

  U-04                    Network map             Memoize expensive
                          calculations            derived data; verify
                                                  current memoization
                                                  first

  U-05                    Modal focus management  Verify focus entry,
                                                  trapping where
                                                  appropriate, and
                                                  restoration

  U-06                    Pointer-event layering  Confirm overlays do not
                                                  block intended canvas
                                                  controls

  U-07                    Small viewport overflow Test narrow and short
                                                  screens, landscape and
                                                  portrait

  U-08                    Keyboard operation      Test every interactive
                                                  control without a mouse
  -----------------------------------------------------------------------

Do not add memoization indiscriminately. Memoization itself has
complexity and overhead; use React Profiler evidence to justify it.

## 9. UI and accessibility findings to verify

### Network map

**File:** `web/src/ui/NetworkMap.jsx`

The inspected SVG station groups use click handlers. Verify whether
keyboard users can focus and activate these station controls.

If confirmed, provide:

-   Keyboard focusability.
-   Enter/Space activation.
-   An accessible name for each interactive station.
-   A visible focus indicator.
-   Appropriate semantic role/element behaviour.
-   No regression to pointer/touch interaction.

### Loading screen

**File:** `web/src/ui/LoadingScreen.jsx`

The inspected component advances its displayed progress using timers.
Verify whether this is still the current implementation and whether the
progress is intended to be illustrative or represents actual readiness.

If it is presented as real progress, connect it to meaningful loading
milestones or actual loader progress. Avoid displaying a percentage that
implies completion while required assets are still pending.

Potential milestones include:

-   Required model assets loaded.
-   Required textures loaded.
-   Audio initialization completed or safely deferred.
-   Terrain/world preparation completed.
-   Scene initialization completed.
-   Shader compilation/warm-up completed, where applicable.

Do not block the start of gameplay on optional assets unless that is an
intentional product decision.

### HUD and overlays

Test:

-   16:9 desktop.
-   Ultrawide desktop.
-   4:3 or constrained window.
-   Small mobile portrait.
-   Mobile landscape.
-   Browser zoom at 125% and 150%.
-   Long labels, large values, and translated text if supported.
-   Menus opened while gameplay is active.
-   Touch controls and pointer interactions.

Check for clipped text, overlapping controls, unreachable buttons,
z-index conflicts, and accidental input passing through overlays.

## 10. Asset delivery and startup performance

Inspect the production build and deployed application, not only the
development server.

### Asset audit

  -----------------------------------------------------------------------
  Asset category          What to inspect         Possible optimization
  ----------------------- ----------------------- -----------------------
  GLB models              Transfer size,          Meshopt/Draco,
                          geometry, texture       asset-specific
                          payload                 simplification

  Textures                Dimensions, format,     KTX2/Basis where
                          mipmaps                 appropriate

  Audio                   File size, duration,    Selective preload and
                          format, decode timing   suitable encoding

  Fonts                   Number of weights and   Subset and load only
                          file sizes              used weights

  Images/icons            Dimensions and format   SVG/WebP/AVIF as
                                                  appropriate

  JavaScript              Bundle size and         Lazy loading and
                          dependency contribution dependency review
  -----------------------------------------------------------------------

### Network and caching checks

-   Inspect the initial network waterfall.
-   Identify assets loaded before the player chooses a route.
-   Identify optional assets that can be deferred.
-   Verify cache headers for versioned/static assets.
-   Check for duplicate downloads.
-   Check failed requests and retry behaviour.
-   Confirm that production asset paths work under the deployed base
    path.
-   Inspect compressed transfer size as well as uncompressed size.

Do not add a new asset pipeline or compression dependency without
confirming that the current pipeline cannot meet the measured
requirement.

## 11. Performance test matrix

Run the same scenarios before and after any accepted change. Record
hardware, browser, operating system, quality preset, route, weather,
camera, and test duration.

  -----------------------------------------------------------------------
  Scenario                            What to measure
  ----------------------------------- -----------------------------------
  Cold application start              Time to interactive, required asset
                                      load, long tasks

  Warm application start              Cache effectiveness and startup
                                      time

  Route selection                     CPU time, asset transfer, memory

  Dense station approach              Frame time, draw calls, CPU/GPU
                                      bottleneck

  Heavy rain at night                 Frame time, shader cost, GPU memory

  Cab/interior/exterior/drone camera  Frame pacing and resource churn
  changes                             

  Repeated route changes              Memory retention and disposal

  Repeated menu/modal use             UI responsiveness and layout
                                      stability

  Low quality preset                  Integrated-GPU/low-end performance

  Mobile portrait and landscape       Usability, thermal behaviour, frame
                                      pacing
  -----------------------------------------------------------------------

### Suggested targets

Targets should be adapted to the supported device tier and measured
baseline. They are goals, not claims about current performance.

  -----------------------------------------------------------------------
  Metric                              Suggested target
  ----------------------------------- -----------------------------------
  Desktop frame rate                  Stable 60 FPS where hardware
                                      permits

  Low-end mode                        Stable 30 FPS where hardware
                                      permits

  Frame pacing                        Avoid recurring long frames and
                                      visible stutter

  HUD update cadence                  Preserve the existing approximately
                                      10 Hz design unless evidence
                                      supports a change

  Startup                             Minimize blocking work and defer
                                      optional assets

  Memory                              No unbounded growth during repeated
                                      route/model changes

  UI input                            Responsive controls with no
                                      avoidable main-thread stalls
  -----------------------------------------------------------------------

Report average FPS alongside 1% low FPS or frame-time percentiles.
Average FPS alone can hide stutter.

## 12. Files to prioritize during verification

This is an investigation shortlist, not an instruction to edit all
listed files.

  ---------------------------------------------------------------------------------------
  File                                                Verification focus
  --------------------------------------------------- -----------------------------------
  `web/src/game/GameCanvas.jsx`                       Renderer lifecycle, DPR, shadows

  `web/src/game/SimulationDriver.jsx`                 CPU hot paths and update cadence

  `web/src/game/state/gameStore.js`                   Snapshot publishing and
                                                      subscription behaviour

  `web/src/game/components/Environment/Terrain.jsx`   Terrain generation and memory

  `web/src/game/components/Environment/Scenery.jsx`   Scenery generation and density

  `web/src/game/world/ChunkedInstances.jsx`           Instancing and culling

  `web/src/game/world/ChunkedMeshes.jsx`              Chunk lifecycle and visibility

  `web/src/game/world/models/loadGlbModel.js`         Geometry processing, cache,
                                                      disposal

  `web/src/game/components/Train/Train.jsx`           Train rendering cost

  `web/src/ui/HUD.jsx`                                UI update cost and layout

  `web/src/ui/NetworkMap.jsx`                         Keyboard accessibility and SVG
                                                      interaction

  `web/src/ui/LoadingScreen.jsx`                      Progress accuracy

  `web/src/styles/global.css`                         Responsive layout and global
                                                      interactions

  `web/src/styles/hud.css`                            HUD overflow and positioning
  ---------------------------------------------------------------------------------------

## 13. Regression and implementation constraints

After verification and approval, any implementation must follow these
rules:

1.  **Scope restriction:** Modify files inside `web/` only. Do not
    modify root-level files, other application folders, deployment
    configuration, or unrelated documentation unless explicitly
    approved.
2.  Preserve existing game mechanics, train physics, signalling, Kavach,
    route logic, audio behaviour, save data, and user settings.
3.  Preserve the current React, Vite, Three.js, and React Three Fiber
    architecture unless a specific, verified blocker proves a change is
    necessary and approval is obtained.
4.  Do not replace the game store or introduce a new state-management
    library for speculative performance gains.
5.  Do not add dependencies without explaining why existing APIs/tools
    are insufficient.
6.  Do not reduce visual quality globally to hide a performance issue.
    Use the existing quality system and evidence-based device-specific
    tuning.
7.  Do not reduce the precision of gameplay-critical simulation logic.
8.  Do not delete features, assets, routes, or compatibility paths as an
    optimization shortcut.
9.  Do not perform broad formatting, renaming, or unrelated refactoring.
10. Keep changes small, isolated, and reviewable.
11. Preserve existing coding style and naming conventions.
12. Add or update tests for behaviour changed by a fix where the project
    has a suitable test setup.
13. Run the relevant build, lint, and test commands after changes.
14. Compare before/after measurements using the same test conditions.
15. If a fix causes a regression or cannot be validated, revert that
    change rather than leaving an unverified optimization.

## 14. Required final report from the coding agent

After verification, return a report with:

### A. Verification results

  ID   Original finding   Status   Evidence   Decision
  ---- ------------------ -------- ---------- ----------

### B. Confirmed bugs

For each confirmed bug:

-   Exact file and line.
-   Reproduction steps.
-   Actual versus expected behaviour.
-   Root cause.
-   User-visible impact.

### C. Performance measurements

  Scenario     Before   After Hardware/browser   Notes
  ---------- -------- ------- ------------------ -------

If no before/after measurement could be collected, state that
explicitly. Do not invent numbers.

### D. Changes made

  File   Change   Reason   Verification
  ------ -------- -------- --------------

### E. Remaining risks

List unverified items, unsupported devices, missing test coverage, and
follow-up measurements.

### F. Final checks

-   [ ] No changes outside `web/`.
-   [ ] No unrelated refactoring.
-   [ ] Existing gameplay behaviour preserved.
-   [ ] Build succeeds.
-   [ ] Relevant tests/lint pass, or failures are documented.
-   [ ] UI interactions manually checked where applicable.
-   [ ] Performance compared under repeatable conditions.
-   [ ] No new console errors or resource leaks observed.

------------------------------------------------------------------------

## 15. Final instruction

**Verify first. Explain the evidence. Propose the smallest safe fix.
Only then make changes.**

The goal is not to maximize the number of optimizations or rewrite
working systems. The goal is to make the Web version of Bharat Rail
Simulator measurably faster, more reliable, more accessible, and more
efficient while preserving the experience and architecture that already
work.
