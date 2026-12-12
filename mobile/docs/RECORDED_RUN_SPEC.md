# Recorded whole-run golden data — spec for the C# replay

Data: `shared/golden-tests/recorded-runs.json` (copy: `mobile/Assets/Tests/EditMode/TestData/recorded-runs.json`).
Generator: `web/scripts/golden/recorded-run.mjs` (`cd web && node scripts/golden/recorded-run.mjs`; pass a run id to
print one run without writing). Deterministic: two runs give identical files except `_generated`.

The script drives four complete runs through the web simulation in the exact order of the game's frame loop and
records (a) the **control timeline** the C# side must replay and (b) the state it must then reproduce.
A "driver" rule in the script decided the controls; **replay the recorded controls, never the rule**.

Source references: **SD** = `web/src/game/SimulationDriver.jsx`, **GS** = `web/src/game/state/gameStore.js`,
**KB** = `web/src/game/hooks/useKeyboardControls.js` (line numbers as of 2026-12-11).

---

## 1. Run setup (the `resetJourney` equivalent)

For a run's `setup` = `{ routeId, locomotive, coachLivery, difficulty, kavach, incidents, timeOfDay, weather,
signalSeed, incidentSeed, holdChance, rain, fog, dt, sampleEverySteps }`, in this order:

| # | What | Web source |
| --- | --- | --- |
| 1 | Load the route `routeId` (`ROUTE`, `JOURNEY`, `STATIONS`, `SPEED_LIMITS`, `AI_TRAINS`, geometry `route`) | `setActiveRoute`, GS 190 |
| 2 | `formation = formationFor(coachLivery, locomotive)`: `computeFormation({ locomotive: {…FORMATION.locomotive, length: locoLength(loco)}, coach: COACH_TYPES[type], coachCount, couplingGap: type.gap ?? 0.5 })`; a consist with `brakeVan` adds `gap + COACH_TYPES[brakeVan].length` | GS 53–60 |
| 3 | `journeyCfg`: the route journey; if `DIFFICULTY[d].stopZoneHalf` is set, `stopZoneHalfLength` and every stop's `halfLength` become it (realistic: 15) | GS 75–78 |
| 4 | `trainCfg = trainConfigFor(locomotive, coachLivery)` (+ `bankerMassT` if the route has a banker and the train is heavy enough; no network leg has one, so `banker = null` in all four runs) | GS 105–120, 549–550 |
| 5 | `stats = createRunStats()` | GS 554 |
| 6 | `signalling = createSignalling(ROUTE, { seed: signalSeed, holdChance: 0.35 })` — **seed 1 of 2** (the game uses `(Math.random()*1e9)\|0`) | GS 556 |
| 7 | `incidents = planIncidents(ROUTE, { seed: incidentSeed, mode: incidents, passenger: !!consist.passenger, coachCount: consist.count, night: timeOfDay === 'night', autoSignals: signalling.up.filter(kind === 'auto'), blocked: s => tunnelAt(s, 15) \|\| bridgeAt(s, 15) })` — **seed 2 of 2**. (`siteOk` is only read in mode `derailment`, not recorded.) | GS 559–572 |
| 8 | if `incidents.failedSignal`: `failSignal(signalling, failedSignal.s, failedSignal.waitS)` | GS 573 |
| 9 | `runLimits = runSpeedLimits(SPEED_LIMITS, incidents)` (route limits + the caution order appended last) | GS 574 |
| 10 | `kavach = createKavach()`, `vcd = createVcd()`, `vcdAck = false` | GS 576–577, 584 |
| 11 | `train = createTrainState({ startDistance: JOURNEY.startDistance, minDistance: formation.totalLength + 5, maxDistance: JOURNEY.bufferStop, coachCount: consist.count, cfg: trainCfg })` (brake applied: handle 1, BP 3.4, BC 3.0; direction Forward) | GS 122–130, 585 |
| 12 | `journey = createJourney()`, `aiTrains = createAiTrains(AI_TRAINS, lengthOfAiTrain)` where length = `locoLength(def.loco ?? 'wap7') + coaches × (type.length + (type.gap ?? 0.5)) + (boxn ? gap + bvzi.length : 0)` | GS 91–99, 586–587 |
| 13 | `input = { leverUp, leverDown, brakeApply, brakeRelease, horn, sand }` all false | GS 204, 467 |
| 14 | Driver-side run state: `prevLever = 0` (SD 147 `prev.lever`), `horn = createHornReader()`, `depart = null`, `playing = 0`, `whistled = false` (SD 317–323 `runFor`), step counter 0 | SD |

The third seed in `resetJourney` (weather timeline, GS 579) is **not used**: every run has a fixed weather, so
`updateWeather` (SD 243–249) never runs.

`initial` in the JSON is what steps 1–12 must produce (formation length, masses, stop zone, which protections are
active, every signal with kind/name/held/holdWait/failed/failWait, `runLimits`, the incident plan and its boards, AI
train lengths). Check it before replaying: a mismatch here means the seeded setup differs, not the loop.

Settings → flags (`initial`): `kavachActive` = setting `on`/`off`, or `DIFFICULTY[d].kavach` for `auto` (GS 81–85);
`vcdActive` = `DIFFICULTY[d].vcd`; `adhesionActive` = `DIFFICULTY[d].adhesion`; `spadMode` = `DIFFICULTY[d].spad`.

## 2. Frames and steps

The game's stepper (SD 381, 399; `createFixedStepper(1/60, 0.1)`) runs 0..n fixed steps per display frame.
The recording fixes **one frame = one physics step, frame delta = `dt` = 1/60 s**: key events are applied, one step
runs, then the per-frame part. `step` numbers are 1-based; `t = step × dt`. Count steps as integers and derive times
from them (do not accumulate a float `t`).

## 3. Controls → input (before each step)

`controls` is columnar (`controlColumns` order): `step, leverUp, leverDown, brakeApply, brakeRelease, horn, sand, ack,
emergency, reverser, rain, fog`. One row = the complete held state **from physics step `step` on** (it stays until the
next row) plus one-shot presses that happen **once, just before step `step`**. Rows are written only when something
changes; the first row is always step 1. For step N, take the last row with `step ≤ N`; apply its one-shots only when
`step == N`.

This is exactly the browser's input path: held keys set flags in `game.input` (KB 29–38, 127–134, 146–150);
press keys call store actions between frames (KB 40–60, 136–140).

| Column | Kind | Effect | Source |
| --- | --- | --- | --- |
| `leverUp`, `leverDown`, `brakeApply`, `brakeRelease`, `horn`, `sand` | held 0/1 | `input.<name> = value` | KB HELD_KEYS (W/↑, S/↓, Space, X, H, B) |
| `ack` | one-shot | `vcdAck = true` (consumed by `protection` in this step) | GS 845–848 `acknowledgeVcd` (V) |
| `emergency` | one-shot | `if (!train.emergency) applyEmergency(train)` | GS 862–868 `emergencyBrake` (E) |
| `reverser` | one-shot | `cycleDirection(train, trainCfg)` | GS 870–874 (F) |
| `rain`, `fog` | held 0…1 | the weather the physics sees (`envState.rain` / `envState.fog`), see §6 | SD 156, 253 |

Order when several one-shots share a row: `ack`, `emergency`, `reverser`. (`emergency` and `reverser` are 0 in all
four recorded runs; they are in the schema so later recordings need no change.)

How held inputs become lever/brake movement is **inside `stepTrain`** (trainSimulation.js 128–150), nothing is
pre-processed: lever moves `cfg.leverRate × dt` per step while `leverUp`/`leverDown` is held, with the 0.35 s pause at
the 0 detent, `leverUp` ignored and the lever wound back while `env.throttleOff`; the A9 handle moves
`cfg.brakeHandleRate × dt` per step while `brakeApply`/`brakeRelease` is held, clamped 0…1.

## 4. One physics step (SD 399–456), `dt = 1/60`

Exactly this order. `front` = `train.routeDistance`.

1. `speedBefore = train.speedMps` (SD 400)
2. `k = |route.curvatureAt(front − 100)|`; `curveRadius = k > 0 ? 1/k : ∞` (SD 401, 408)
3. `len = formation.totalLength`; `grade = (route.heightAt(front) − route.heightAt(front − len)) / len` (SD 403–404)
4. `bankerTE = banker && front > banker.from && front < banker.to ? banker.count × maxTractiveEffort(speed, banker.loco) : 0` (SD 405–406; 0 in these runs)
5. **`env = protection(train, dt)`** (SD 148–240), in this order:
   1. `env.mu = adhesionActive ? adhesionMu({ rain, fog: weather === 'fog' ? 1 : fog, sanding: input.sand }) : undefined` (SD 156)
   2. Kavach, if `kavachActive` (SD 160–207):
      - `limitsAhead` = for each `l` of `runLimits` **in list order** with `l.from > front && l.from − front < 2000`: `{ distance: l.from − front, kmh: l.kmh, label: l.reason }`
      - `redAhead = { distance: JOURNEY.bufferStop − front, name: 'Buffer stop' }`; `passedRedBy = 0`; then for each `sig` of `signalling.up` in order: `if (sig.spad) passedRedBy = max(passedRedBy, front − sig.s)`; `if (sig.s > front && sig.aspect === 'red' && !sig.authorised && sig.s − front < redAhead.distance) { redAhead = { sig.s − front, sig.name }; break; }` (the `break` also ends the `passedRedBy` scan)
      - `ev = updateKavach(kavach, { speedMps, front, lineLimitKmh: currentSpeedLimit(train), limitsAhead, redAhead, passedRedBy })` — `currentSpeedLimit` evaluated at the **pre-step** position
      - `ev === 'intervene'` → `stats.kavachInterventions++`
      - `if (kavach.emergency && !train.emergency) applyEmergency(train)`
      - `if (kavach.brakeDemand > 0) { env.extraBrake = kavach.brakeDemand; env.cutTraction = true }`
      - `if (kavach.throttleOff) env.throttleOff = true`
      - else (Kavach not active) `if (kavach.state !== 'normal') { state = 'normal'; brakeDemand = 0; throttleOff = false }` (SD 208–212)
   3. VCD, if `vcdActive` (SD 216–231):
      - `leverMoved = |train.lever − prevLever| > 0.03`; `if (leverMoved) prevLever = train.lever`
      - `ack = vcdAck || leverMoved || input.sand`; `vcdAck = false`
      - `ev = updateVcd(vcd, { speedKmh: speed × 3.6, ack, leverZero: |train.lever| < 0.02, dt })`
      - `ev === 'penalty'` → `applyEmergency(train)`; `stats.vcdPenalties++`
      - `if (vcd.phase === 'penalty') env.cutTraction = true`
      - else (VCD off) `vcdAck = false; prevLever = train.lever` (SD 232–236)
   4. `if (incidentInputs(incidents).ventBp) env.ventBp = true` (SD 238)
6. `env.curveRadius`, `env.grade`, `env.bankerTE_kN` set from 2–4 (SD 408–410)
7. **`stepTrain(train, input, dt, trainCfg, env)`** (SD 411)
8. **`updateJourney(journey, train, dt, journeyCfg, currentSpeedLimit(train))`** — limit at the **post-step** position (SD 412)
9. **`updateRunStats(stats, train, dt)`** (SD 413)
10. `hornCode = updateHornReader(horn, input.horn, dt)` (SD 415)
11. `fs = incidents.failedSignal`; `waitingAtFailed = fs && !fs.passed && fs.s − front > 0 && fs.s − front < 450 && speed < 0.5` (SD 416–417)
12. **`updateIncidents(incidents, { front, rear: front − formation.totalLength, speed, dt, hornCode, waitingAtFailed })`**; its events only produce toasts/sounds in the game (SD 418, 257–282)
13. Guard acknowledgement (SD 420–426): `if (depart) { if (hornCode && hasLongBlast(hornCode)) { stats.guardAcks++; depart = null } else if (journey.elapsed − depart.at > 30 && front − depart.s > 300) depart = null }`
14. **Signalling** (SD 427–449): `aiSpans` = `[ai.front, ai.front + ai.length]` for every AI train whose state is not `'waiting'` (list order); `updateSignalling(signalling, { front, speed, dt, stopIndex: journey.stopIndex, rightAway: journey.rightAway, dwellDone: journey.state === DWELL && journey.dwellTimer < 4, aiSpans })`; then for each returned event **in order** `handleSignalEvent` (SD 285–308):
    - `spad`: `stats.spads++`; `if (!train.emergency) applyEmergency(train)`; then by `spadMode`: `'end'` → `failJourney("Signal passed at danger: <name>")` and stop handling this event; `'penalty'` → `journey.spadPenalties++`; `'warn'` → nothing more
    - `passedAuthorised`: `next = nextStopSignalAfter(signalling, signal.s)`; `startCautiousRun(incidents, { signalS: signal.s, nextStopSignalS: next?.s, obscured: weather === 'fog' || viewHidden({ fog, rain }) })`
    - `authorised`, `cleared`, `passed`: toast only
15. **`stepAiTrains(aiTrains, dt, journey.elapsed, { limits: SPEED_LIMITS, playerFront: front })`** — the route's own limits, not `runLimits` (SD 450–454)
16. `if (train.hitBufferStop && speedBefore > 0.5)` → toast (event `bufferStop`) (SD 455)

`currentSpeedLimit(train)` (GS 300–303) = `min( speedLimitFor(runLimits, front − formation.totalLength, front), incidentLimitAt(incidents, front), trainCfg.locoMaxKmh ?? ∞ )`.

`failJourney(reason)` (GS 697–719): if not already completed, `journey.state = COMPLETED` and `journey.result = { failed: true, reason, elapsed, maxSpeedKmh: train.maxSpeedReachedMps × 3.6, stopOffset: 0, stopRating: '—', overspeedSeconds, maxOverspeedKmh, emergencyUsed, stops: copy of stopResults, missedStops, earlyDepartures, scheduled: null, lateSeconds: 0, score: 0 }`, then `completeJourney()`. The rest of that physics step (15, 16) still runs.

## 5. After the step, once per frame (SD 460–531)

1. Drain `journey.events` in order (SD 461–475). For `'rightAway'`: `depart = { at: journey.elapsed, s: front }`, `stats.guardSignals++`. `'arrived'`, `'missed'`, `'early'`: toast only. (The station recorded with the event: `stops[stopIndex]` for `arrived`, else `stops[max(0, stopIndex − 1)]`.)
2. `if (journey.state === COMPLETED) completeJourney()` (SD 491; GS 631–641): `result.incidents = summarizeIncidents(incidents)`, screen → `completed`. **The run ends here**: no further frames.
3. Only while still playing (SD 522–531): `playing += delta`; `if (!whistled && playing > 2.5) { whistled = true; depart = { at: journey.elapsed, s: front }; stats.guardSignals++ }`. With delta = 1/60 this fires in the frame of **step 151** in every run (event `guardWhistle`); use the step number.

Not simulation state, left out: render interpolation, audio, toasts, HUD publish, lesson, AI pass thump/`hornSounded`,
announcements, kids, level-crossing bell, records/bests/trip (`completeJourney`).

## 6. What could not be imported, and how it was handled

| In the game | Why not importable | Here |
| --- | --- | --- |
| `SimulationDriver.jsx` step callback, `protection`, `handleSignalEvent`, journey-event loop, start whistle | imports React Three Fiber, Three, audio | re-implemented line by line in the script (`physicsStep`, `protection`, `handleSignalEvent`, `afterSteps`), each block citing SD lines |
| `gameStore.js`: `resetJourney`, `newTrain`, `formationFor`, `refreshJourneyCfg`, `kavachActive`, `bankerFor`, `lengthOfAiTrain`, `currentSpeedLimit`, `emergencyBrake`, `failJourney`, `completeJourney` | imports React, audio, `world/terrain` | re-implemented line by line (`createGame` etc.), citing GS lines |
| `envState.rain` / `envState.fog` (`world/environment.js`, blended over time by a React component in `Atmosphere.jsx`) | imports Three; value depends on render frames | a **recorded input**: `rain`/`fog` columns of `controls`. Fixed `clear` weather settles at rain 0, fog 0; run 2 feeds rain 0.3 for the first 600 s (a value the game reaches in Changing weather) so adhesion and slip are exercised |
| `prev.lever` (SD 147) is module-level and survives a restart | — | starts at 0 (a fresh page load) |
| `terrain`-based `siteOk` for `planIncidents` | `world/terrain.js` | only read in mode `derailment`; not recorded |
| Multi-step frames (a slow display runs several steps before the per-frame part) | — | fixed at one step per frame (§2) |

## 7. JSON schema (JsonUtility-friendly: no nulls, no dictionaries, no nested arrays)

Conventions: `-1` = "none / Infinity" for numbers, `""` for absent strings. Floats are rounded to **7 significant
digits** (`Number(x.toPrecision(7))`); the simulation itself ran in doubles.

```
{ _generated, _source, fixedDt, sampleColumns: string[], controlColumns: string[], runs: Run[] }

Run {
  id, description,
  setup    { routeId, locomotive, coachLivery, difficulty, kavach, incidents, timeOfDay, weather,
             signalSeed:int, incidentSeed:int, holdChance, rain, fog, dt, sampleEverySteps:int },
  initial  { formationLength, trainStaticT, trainEffectiveT, startDistance, minDistance, maxDistance, stopZoneHalf,
             kavachActive:bool, vcdActive:bool, adhesionActive:bool, spadMode, fourAspect:bool,
             signals: [{ id:int, s, rev:bool, kind, name, stationId, stopIdx:int, final:bool, held:bool, holdWait,
                         failed:bool, failWait }],          // up signals by s ascending, then down signals by s descending
             runLimits: [{ from, to, kmh, reason }],
             hasTsr:bool, tsrFrom, tsrTo, tsrKmh, hasFailedSignal:bool, failedSignalS, failedSignalWaitS,
             hasAcp:bool, acpS, acpCoach, boards: [{ s, kind, label }] },
  controls { step:int[], leverUp:int[], leverDown:int[], brakeApply:int[], brakeRelease:int[], horn:int[], sand:int[],
             ack:int[], emergency:int[], reverser:int[], rain:float[], fog:float[] },      // §3
  samples  { one array per name in sampleColumns, all the same length },
  ai       [{ id, length, departAt, startFront, stopFront, maxKmh,
              front:float[], speed:float[], state:int[], dwellLeft:float[], haltIndex:int[] }],  // one entry per sample row
  aspectChanges [{ step:int, id:int, aspect }],
  events   [{ step:int, t, kind, name, signalId:int, value, station }],
  result   { ended ('completed'|'failed'|'timeLimit'), steps:int, seconds, finalFront, distanceTravelled, maxSpeedKmh,
             hasResult:bool, failed:bool, reason, elapsed, stopOffset, stopRating, overspeedSeconds, maxOverspeedKmh,
             emergencyUsed:bool, missedStops:int, earlyDepartures:int, spads:int, lateSeconds, score:int,
             stops: [{ stationId, name, missed:bool, offset, rating, arrivedAt, scheduled, late }],
             incidents: [{ kind, title, ok:bool, note }], hornLastCode }
}
```

### Samples

A row is written for step 0 (the state setup leaves, before any step), then at the **end of the frame** (after §5) of
every step with `step % 60 == 0` (1.0 s), of every step that produced at least one event, and of the last step.
Row `i` of every column and of every `ai[].front/speed/state/dwellLeft/haltIndex` belongs together.

| Column | Value |
| --- | --- |
| `step`, `t` | step number, `step × dt` |
| `front`, `speedMps`, `lever`, `brakeHandle`, `bp`, `bc`, `brakeSignal`, `teActual`, `direction` | `train.routeDistance`, …, `train.direction` (1/0/−1) |
| `emergency`, `tractionCut`, `slipping` | train flags 0/1 (`slipping` is true only in the step it happens: compare `slipSeconds` instead) |
| `grade`, `curvature`, `mu` | the `env.grade`, `k` (§4.2) and `env.mu` given to `stepTrain` in this step (`mu` −1 = no adhesion model; row 0: 0, 0, −1). For diagnosing route-geometry differences |
| `limitKmh` | `currentSpeedLimit(train)` after the step |
| `kavachState`, `kavachPermittedKmh`, `kavachBrakeDemand`, `kavachThrottleOff`, `kavachTargetKind` (`''`/`PSR`/`EoA`), `kavachTargetDistance`, `kavachInterventionsK` | `kavach.state` (normal/warning/service/full/emergency/trip), `.permittedKmh` (−1 = ∞: never updated when Kavach is off), `.brakeDemand`, `.throttleOff`, `.target.label`, `.target.distance`, `.interventions` |
| `vcdPhase`, `vcdTimer`, `vcdWarnT`, `vcdPenaltyT` | `vcd.phase` (ok/warning/penalty) and its timers |
| `journeyState`, `stopIndex`, `dwellTimer`, `stopTimer`, `elapsed`, `overspeedSeconds`, `maxOverspeedKmh`, `emergencyUsed`, `earlyDepartures`, `spadPenalties`, `rightAwayCount` | journey fields (`rightAwayCount` = `journey.rightAway.length`) |
| `nextSignalId`, `nextSignalAspect`, `nextSignalDistance` | `nextSignal(signalling, front)` (range 2500 m; −1/`''` if none) |
| `signalsPassed` | `signalling.passed` |
| `acpPhase`, `acpResetLeft`, `restrictionKmh`, `tsrMaxOverKmh` | `incidents.acp.phase` (`''` = no ACP planned), `.resetLeft`, `incidents.restriction.kmh` (−1 none), `incidents.tsr.maxOverKmh` (−1 no caution order) |
| `energyKWh`, `regenKWh`, `distanceM`, `peakAccel`, `peakDecel`, `peakJerk`, `spads`, `emergencies`, `vcdPenalties`, `kavachInterventions`, `slipSeconds`, `guardSignals`, `guardAcks` | run-stat totals (`stats.*`) |
| `ai[].state` | 0 waiting, 1 running, 2 arrived |

### Aspect changes

`aspectChanges` lists every change of any signal's aspect (up and down lines), detected after each step, with the
exact step. Every signal starts `green` (`createSignalling`); the first real aspects appear as changes at step 1.
`id` = the signal's index in the route's `signals` list (`initial.signals[].id`).

### Events (`kind` / `name`)

| kind | name | Meaning (where) |
| --- | --- | --- |
| `kavach` | `warn` / `intervene` / `trip` | return value of `updateKavach` (§4.5.2); `value` = permitted km/h |
| `kavachState` | new state | `kavach.state` changed in this step (recorder only) |
| `vcd` | `warn` / `penalty` / `reset` | return value of `updateVcd` |
| `emergency` | `kavach` / `spad` / `driver` | `applyEmergency` was called by Kavach, by SPAD handling, or by the `emergency` control |
| `spad`, `passed`, `cleared`, `authorised`, `passedAuthorised` | signal name | `updateSignalling` events; `signalId` set; `passedAuthorised.value` = the cautious-run km/h |
| `failed` | reason | `failJourney` (SPAD on Realistic) |
| `incident` | `acpPulled` / `acpStopped` / `acpReset` / `acpCode` / `signalCode` / `restrictionEnded` | `updateIncidents` events |
| `hornCode` | the code (`--`, `-----`, `o o --`) | `updateHornReader` returned a finished code |
| `guardAck` | the code | §4.13 |
| `journey` | `arrived` / `rightAway` / `missed` / `early` | drained in §5.1; `station` = station id |
| `guardWhistle` | `start` | §5.3 |
| `completed` | stop rating | §5.2 on a normal finish; `value` = score |
| `bufferStop` | | §4.16 |
| `reverser` | `ok` / `refused` | the `reverser` control |

## 8. The four runs

| id | Setup | Seeds (signal / incident) | What happens |
| --- | --- | --- | --- |
| `ndls-agc-wap7-pilot` | net-ndls-agc, WAP-7 + `red` LHB (8), pilot, Kavach auto (= off), incidents off | 12 / 1 (unused) | 1033 s, 18 566 m, max 126 km/h. Faridabad home held at danger (13.4 s wait, `cleared`), stop at Faridabad (+1.40 m), right-away + `--` acknowledged, 18 signals passed, stop at Agra Cantt (+1.40 m), score 98 |
| `csmt-pune-wag9-freight-realistic` | net-csmt-pune, WAG-9 + `freight` (20 BOXN + BVZI, 1743 t), realistic, Kavach on, rain 0.3 until 600 s | 4242 / 1 (unused) | 1610.7 s, 18 266 m, max 75 km/h. VCD acknowledged every 40 s (40 `ack` presses), wheel slip while starting (24 slip steps = 0.4 s `slipSeconds`, at 430–480 m, 1.2–1.3 km and leaving Thane) with 4 s of sand after each, stop at Thane, 1 in 41 Bhor Ghat incline at ~35 km/h under the 60 km/h limit, Pune home held at danger (`cleared`), Kavach supervising (no intervention), stop at Pune, score 84 (late) |
| `ndls-agc-careless-kavach-vcd` | net-ndls-agc, WAP-7 + `red`, realistic, Kavach on | 5 / 1 (unused) | 459.3 s, 2908 m. Lever held up through the 30 km/h yard: 3 × Kavach warn (+5) → service brake + throttle off (+10) → release; lever left at 0.2 untouched: VCD warn (151.5 s), penalty brake (159.5 s), reset after 160 s (321.5 s); then power held at the Faridabad starter at danger: Kavach warn → service → full → emergency twice, a third intervention, SPAD at 3338 m → run failed (Realistic) |
| `ndls-agc-incidents-always` | net-ndls-agc, WAP-7 + `red`, pilot, Kavach auto (= off), incidents `always` | 99 / 20261211 | 1863.8 s, 18 566 m. Held Faridabad home (26.5 s), stop + right-away; Automatic 9.1 km failed at 'On': stop, 60 s wait, `authorised`, `-----` (`signalCode`), `passedAuthorised` → 15 km/h cautious run to the next stop signal (`restrictionEnded`); caution order 30 km/h at 11 048–11 489 m observed; alarm chain at 13 616 m (coach 6): `acpPulled`, `o o --` (`acpCode`), `acpStopped`, 120 s, `acpReset`; stop at Agra Cantt, score 83 |

## 9. Suggested comparison

Replay the controls step by step; at each sample row's `step` compare. Discrete columns (states, phases, counters,
flags, signal ids/aspects, `aspectChanges`, the `events` list with their steps) should match **exactly**. Continuous
columns were produced in doubles and are stored to 7 significant digits; with `float` physics, errors accumulate over
up to 110 000 steps, and one step of difference at a threshold (a stop, a Kavach level, a signal passed) moves every
later discrete event by a step. If that happens, report the first row that differs with `grade`/`curvature`/`mu` of
that row: a difference there points at route geometry, not at the loop.
