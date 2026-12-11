// SimulationDriver — the Unity side of web/src/game/SimulationDriver.jsx.
// Runs in FixedUpdate (1/60 s). It only translates: GameState.input → RunControls, one
// RunLoop.Step (Simulation/RunLoop.cs, the web frame loop in pure C#, checked against recorded web
// runs by Tests/EditMode/RecordedRunTests.cs), then toasts, the journey-complete notification and
// the HUD snapshot. No simulation logic lives here.
// This is the heartbeat of the game — exactly one instance in the scene.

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

        /// <summary>Weather the physics sees, 0…1 (web envState.rain / envState.fog). Nothing drives these yet:
        /// the weather visuals are not ported, so a run is dry and clear unless the weather setting is "fog".</summary>
        [HideInInspector] public float rain;
        [HideInInspector] public float fog;

        private GameState game;
        private RunState notifiedRun; // the run whose end has been announced
        private double hudTimer;
        private const double HudInterval = 0.1;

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
            var run = game.run;
            if (run == null || run.train == null || run.trainCfg == null) return;
            if (run.completed)
            {
                AnnounceEnd(run);
                return;
            }

            var input = game.input;
            // Held controls: buttons/keys, or the touch sliders (pushed past 2 % = held).
            // Presses (VCD, emergency, reverser) act once and are cleared here.
            var controls = new RunControls
            {
                leverUp = input.leverUp || input.teLeverValue > 0.02f,
                leverDown = input.leverDown || input.teLeverValue < -0.02f,
                brakeApply = input.brakeApply || input.brakeLeverValue > 0.02f,
                brakeRelease = input.brakeRelease,
                horn = input.horn,
                sand = input.sand,
                ack = input.vcdAck,
                emergency = input.emergency,
                reverser = input.reverser,
                rain = rain,
                fog = fog,
            };
            input.vcdAck = false;
            input.emergency = false;
            input.reverser = false;

            RunLoop.Step(run, controls, RunLoop.FixedDt);

            for (int i = 0; i < run.toasts.Count; i++) game.ShowToast(run.toasts[i]);

            game.elapsed = (float)run.journey.elapsed;
            game.maxSpeedKmh = (float)(run.train.maxSpeedReachedMpsD * 3.6);

            if (run.completed)
            {
                AnnounceEnd(run);
                PublishHud();
                return;
            }

            hudTimer += RunLoop.FixedDt;
            if (hudTimer >= HudInterval)
            {
                hudTimer = 0;
                PublishHud();
            }
        }

        /// <summary>The run is over (arrived, or failed on Realistic): tell the game once.</summary>
        private void AnnounceEnd(RunState run)
        {
            if (notifiedRun == run) return;
            notifiedRun = run;
            if (run.failed) game.ShowToast("Run ended — " + run.failReason);
            game.NotifyJourneyComplete();
        }

        private void PublishHud()
        {
            var run = game.run;
            var train = run.train;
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
            hud.speedLimitKmh = (float)RunLoop.CurrentSpeedLimit(run);

            if (run.journey != null && run.journeyCfg != null)
            {
                hud.journeyState = run.journey.state.ToString();
                hud.remainingM = Journey.RemainingDistance(train, run.journeyCfg, run.journey);
                hud.journeyProgress = Journey.JourneyProgress(train, run.journeyCfg);
                var stop = Journey.CurrentStop(run.journey, run.journeyCfg);
                hud.nextStopName = stop?.name;
                hud.stoppingDistanceM = TrainSimulation.EstimateStoppingDistance(train, run.trainCfg);
                // web: hints on Trainee/Loco Pilot, and always before the first move
                hud.hint = run.difficulty.hints || run.journey.state == JourneyState.Ready
                    ? Journey.JourneyHint(run.journey, train, run.journeyCfg)
                    : "";
            }

            if (run.signalling != null)
            {
                var ns = Signalling.NextSignal(run.signalling, train.routeDistanceD);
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

            if (run.kavach != null)
            {
                hud.kavachState = run.kavach.state.ToString();
                hud.kavachPermittedKmh = run.kavach.permittedKmh;
            }

            if (run.vcd != null)
            {
                hud.vcdPhase = run.vcd.phase.ToString();
                hud.vcdSecondsLeft = Vcd.SecondsLeft(run.vcd);
            }

            hud.elapsed = game.elapsed;
            if (run.stats != null)
            {
                hud.energyKwh = run.stats.energyKWh;
                hud.regenKwh = run.stats.regenKWh;
                hud.comfortRating = run.stats.ComfortRating();
            }
            hud.cameraMode = game.cameraMode;

            game.NotifyHudUpdated();
        }
    }
}
