// SimulationDriver — C# equivalent of web/src/game/SimulationDriver.jsx
// Runs in FixedUpdate (1/60 s): physics -> journey -> signals -> protection -> audio -> HUD.
// This is the heartbeat of the game — exactly one instance in the scene.

using System.Collections.Generic;
using BharatRailSim.Simulation;
using UnityEngine;

namespace BharatRailSim.Core
{
    public class SimulationDriver : MonoBehaviour
    {
        [Header("References")]
        [SerializeField] private AudioEngine audioEngine;

        // Set by DrivingScene before enabling
        [HideInInspector] public GameState state;
        [HideInInspector] public Route route;

        private GameState game;
        private float hudTimer;
        private const float HudInterval = 0.1f;
        private const float FixedDt = 1f / 60f;

        public void Init(GameState state)
        {
            game = state;
        }

        private void OnEnable()
        {
            if (state != null) game = state;
        }

        private void FixedUpdate()
        {
            // DrivingScene sets `state` after this component may already be enabled (OnEnable ran
            // with state == null), so pick it up here too.
            if (game == null) game = state;
            if (game == null || game.screen != GameScreen.Driving) return;
            if (game.train == null || game.trainCfg == null) return;

            float dt = FixedDt;
            var train = game.train;
            var input = game.input;

            // ── 1. Build physics inputs ──
            var env = new TrainEnv
            {
                grade = route != null ? route.GradeAt(train.routeDistance) : 0f,
                curveRadius = route != null
                    ? (route.CurvatureAt(train.routeDistance) != 0f
                        ? 1f / Mathf.Abs(route.CurvatureAt(train.routeDistance))
                        : float.PositiveInfinity)
                    : float.PositiveInfinity,
            };

            var inputs = new TrainInputs
            {
                leverUp = input.leverUp || input.teLeverValue > 0.02f,
                leverDown = input.leverDown || input.teLeverValue < -0.02f,
                brakeApply = input.brakeApply || input.brakeLeverValue > 0.02f,
                brakeRelease = input.brakeRelease,
            };

            // Emergency brake
            if (input.emergency && !train.emergency)
                TrainSimulation.ApplyEmergency(train);

            // Reverser toggle
            if (input.reverser)
            {
                TrainSimulation.CycleDirection(train, game.trainCfg);
                input.reverser = false;
            }

            // ── 2. Protection systems ──
            float extraBrake = 0f;
            bool cutTraction = false;

            // Kavach
            if (game.kavach != null && KavachActive(game.settings))
            {
                var kCtx = BuildKavachContext(train);
                var kEvt = Kavach.Update(game.kavach, kCtx);
                if (game.kavach.brakeDemand > 0f)
                    extraBrake = Mathf.Max(extraBrake, game.kavach.brakeDemand);
                if (game.kavach.emergency)
                    TrainSimulation.ApplyEmergency(train);
            }

            // VCD
            if (game.vcd != null)
            {
                var vCtx = new VcdContext
                {
                    speedKmh = train.speedMps * 3.6f,
                    ack = input.vcdAck,
                    leverZero = Mathf.Abs(input.lever) < 0.01f,
                    dt = dt
                };
                var vEvt = Vcd.Update(game.vcd, vCtx);
                if (vEvt == VcdEvent.Penalty)
                {
                    TrainSimulation.ApplyEmergency(train);
                    game.ShowToast("VCD penalty — emergency brake applied");
                }
                input.vcdAck = false;
            }

            // Incident inputs (alarm chain vent)
            if (game.incidents != null)
            {
                var ii = Incidents.GetIncidentInputs(game.incidents);
                if (ii.ventBp) env.ventBp = true;
            }

            env.extraBrake = extraBrake;
            env.cutTraction = cutTraction;

            // ── 3. Step physics ──
            TrainSimulation.StepTrain(train, inputs, dt, game.trainCfg, env);

            // ── 4. Journey rules ──
            if (game.journey != null && game.journeyCfg != null)
            {
                float speedLimitKmh = CurrentSpeedLimit(train);
                game.journey.Update(train, dt, game.journeyCfg, speedLimitKmh);

                // Process journey events
                foreach (var evt in game.journey.events)
                {
                    switch (evt)
                    {
                        case "arrived":
                            var stop = Journey.CurrentStop(game.journey, game.journeyCfg);
                            game.ShowToast($"Arrived at {stop.name} — passengers boarding");
                            break;
                        case "rightAway":
                            game.ShowToast("Right away! Guard's whistle");
                            break;
                        case "missed":
                            game.ShowToast("Ran through without stopping (-20)");
                            break;
                        case "early":
                            game.ShowToast("Left before the right-away (-8)");
                            break;
                    }
                }
                game.journey.events.Clear();

                if (game.journey.state == JourneyState.Completed)
                    game.NotifyJourneyComplete();
            }

            // ── 5. Signalling ──
            if (game.signalling != null)
            {
                var sCtx = new SignallingContext
                {
                    front = train.routeDistance,
                    speed = train.speedMps,
                    dt = dt,
                    stopIndex = game.journey?.stopIndex ?? 0,
                    dwellDone = game.journey?.state == JourneyState.Dwell,
                    rightAway = game.journey?.rightAway,
                    aiSpans = BuildAiSpans()
                };
                var sigEvents = Signalling.Update(game.signalling, sCtx);
                foreach (var e in sigEvents)
                {
                    if (e.type == "spad")
                    {
                        game.ShowToast($"SPAD! Signal passed at danger: {e.signal.name}");
                        if (game.journey != null) game.journey.spadPenalties++;
                        if (game.runStats != null) game.runStats.spads++;
                    }
                }
            }

            // ── 6. AI traffic ──
            if (game.aiTrains != null && game.runLimits != null)
            {
                AiTraffic.Step(game.aiTrains, dt, game.elapsed,
                    game.runLimits, train.routeDistance);
            }

            // ── 7. Incidents ──
            if (game.incidents != null)
            {
                var iCtx = new IncidentContext
                {
                    front = train.routeDistance,
                    rear = train.routeDistance, // TODO: subtract formation length
                    speed = train.speedMps,
                    dt = dt,
                    hornCode = game.hornReader?.lastCode,
                };
                Incidents.Update(game.incidents, iCtx);
            }

            // ── 8. Horn codes ──
            if (game.hornReader != null)
                game.hornReader.Update(input.horn, dt);

            // ── 9. Run stats ──
            if (game.runStats != null)
                game.runStats.Update(train, dt);

            // ── 10. Elapsed time ──
            game.elapsed += dt;

            // ── 11. HUD snapshot ──
            hudTimer += dt;
            if (hudTimer >= HudInterval)
            {
                hudTimer -= HudInterval;
                PublishHud();
            }
        }

        private void PublishHud()
        {
            var train = game.train;
            var hud = game.hud;

            hud.speedKmh = train.speedMps * 3.6f;
            hud.speedMps = train.speedMps;
            hud.lever = train.lever;
            hud.brakeHandle = train.brakeHandle;
            hud.bp = train.bp;
            hud.bc = train.bc;
            hud.direction = train.direction.ToString();
            hud.emergency = train.emergency;
            hud.slipping = train.slipping;

            if (game.journey != null)
            {
                hud.journeyState = game.journey.state.ToString();
                hud.remainingM = Journey.RemainingDistance(train, game.journeyCfg, game.journey);
                hud.journeyProgress = Journey.JourneyProgress(train, game.journeyCfg);
                var stop = Journey.CurrentStop(game.journey, game.journeyCfg);
                hud.nextStopName = stop?.name;
                hud.stoppingDistanceM = TrainSimulation.EstimateStoppingDistance(
                    train, game.trainCfg);
            }

            if (game.signalling != null)
            {
                var ns = Signalling.NextSignal(game.signalling, train.routeDistance);
                if (ns.HasValue)
                {
                    hud.nextSignalAspect = ns.Value.signal.aspect;
                    hud.nextSignalDistanceM = ns.Value.distance;
                    hud.nextSignalName = ns.Value.signal.name;
                }
                else
                {
                    hud.nextSignalAspect = null;
                    hud.nextSignalDistanceM = 0f;
                    hud.nextSignalName = null;
                }
            }

            if (game.kavach != null)
            {
                hud.kavachState = game.kavach.state.ToString();
                hud.kavachPermittedKmh = game.kavach.permittedKmh;
            }

            if (game.vcd != null)
            {
                hud.vcdPhase = game.vcd.phase.ToString();
                hud.vcdSecondsLeft = Vcd.SecondsLeft(game.vcd);
            }

            hud.elapsed = game.elapsed;
            if (game.runStats != null)
            {
                hud.energyKwh = game.runStats.energyKWh;
                hud.regenKwh = game.runStats.regenKWh;
                hud.comfortRating = game.runStats.ComfortRating();
            }
            hud.cameraMode = game.cameraMode;

            game.NotifyHudUpdated();
        }

        private float CurrentSpeedLimit(TrainState train)
        {
            if (game.runLimits == null) return float.PositiveInfinity;
            float rear = train.routeDistance; // TODO: subtract formation length
            float front = train.routeDistance;
            float limit = TrainSimulation.SpeedLimitFor(game.runLimits, rear, front);
            float incidentLimit = Incidents.IncidentLimitAt(game.incidents, front);
            return Mathf.Min(limit, incidentLimit);
        }

        private bool KavachActive(GameSettings settings)
        {
            if (settings.kavach == "on") return true;
            if (settings.kavach == "off") return false;
            // "auto" follows difficulty
            return settings.difficulty != "trainee";
        }

        private KavachContext BuildKavachContext(TrainState train)
        {
            float front = train.routeDistance;
            float lineLimit = CurrentSpeedLimit(train);

            var limitsAhead = new List<KavachLimitAhead>();
            if (game.runLimits != null)
            {
                foreach (var l in game.runLimits)
                {
                    if (l.from > front && l.from - front < KavachConstants.Range)
                        limitsAhead.Add(new KavachLimitAhead
                        {
                            distance = l.from - front,
                            kmh = l.kmh,
                            label = ""
                        });
                }
            }

            KavachRedAhead? redAhead = null;
            float passedRedBy = 0f;
            if (game.signalling != null)
            {
                foreach (var sig in game.signalling.up)
                {
                    if (sig.spad)
                        passedRedBy = Mathf.Max(passedRedBy, front - sig.s);
                    if (sig.s > front && sig.aspect == Aspect.RED && !sig.authorised)
                    {
                        redAhead = new KavachRedAhead { distance = sig.s - front, name = sig.name };
                        break;
                    }
                }
            }

            return new KavachContext
            {
                speedMps = train.speedMps,
                front = front,
                lineLimitKmh = lineLimit,
                limitsAhead = limitsAhead.ToArray(),
                redAhead = redAhead,
                passedRedBy = passedRedBy
            };
        }

        private List<float[]> BuildAiSpans()
        {
            var spans = new List<float[]>();
            if (game.aiTrains == null) return spans;
            foreach (var tr in game.aiTrains)
            {
                var span = AiTraffic.Span(tr);
                if (span != null) spans.Add(span);
            }
            return spans;
        }
    }
}
