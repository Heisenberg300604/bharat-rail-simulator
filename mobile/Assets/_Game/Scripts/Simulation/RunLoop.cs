// RunLoop — the web game's frame loop and run setup, as pure C# (no scene, no MonoBehaviour).
//
//   RunSetup.Create  = web gameStore.js resetJourney() (+ newTrain, refreshJourneyCfg, kavachActive)
//   RunLoop.Step     = one frame of web SimulationDriver.jsx with exactly one physics step:
//                      key presses → protection() → stepTrain → updateJourney → updateRunStats →
//                      horn reader → updateIncidents → guard acknowledgement → updateSignalling
//                      (+ handleSignalEvent) → stepAiTrains → buffer stop, then the per-frame part
//                      (journey events, completeJourney, the guard's start whistle).
//
// Reference implementation: web/scripts/golden/recorded-run.mjs (spec: mobile/docs/RECORDED_RUN_SPEC.md).
// Golden test: Tests/EditMode/RecordedRunTests.cs replays four recorded web runs through this file.
//
// Everything is double, like the JS. Nothing here touches UnityEngine: what the game should show or
// play comes back as RunState.toasts (text) and RunState.events (what happened this step).

using System;
using System.Collections.Generic;
using System.Globalization;

namespace BharatRailSim.Simulation
{
    // ───────────────────── Settings and inputs ─────────────────────

    /// <summary>One row of the web DIFFICULTY table (game-config.json "difficulty").</summary>
    public sealed class DifficultyRules
    {
        public string id = "pilot";
        public double stopZoneHalf;      // ± metres of the stop zone; 0 = the route's own (web: null)
        public string spad = "penalty";  // "warn" | "penalty" | "end"
        public bool kavach;              // Kavach when the player's setting is "auto"
        public bool vcd;
        public bool adhesion;
        public bool stoppingHud = true;
        public bool hints = true;
    }

    /// <summary>Everything web resetJourney reads: the route, the train, the settings and the two seeds.</summary>
    public sealed class RunSetupInput
    {
        // route geometry (web route.segments / route profile), in double
        public double[] segmentLength;
        public double[] segmentCurvature; // signed 1/radius, 0 on straights
        public double[] profileS;
        public double[] profileZ;

        // route data (web ROUTE)
        public SignalDef[] signals;
        public StationDef[] stations;
        public JourneyConfig journey;     // the route's own journey (web JOURNEY)
        public float bufferStop;          // web JOURNEY.bufferStop
        public bool doubleLine = true;
        public SpeedLimit[] speedLimits;  // web SPEED_LIMITS
        public AiTrainDef[] aiTrains;
        public double[] aiLengths;        // web lengthOfAiTrain(def), one per aiTrains entry
        public double[] blockedFrom;      // tunnels and bridges carrying the track (web tunnelAt / bridgeAt)
        public double[] blockedTo;
        public float[] levelCrossings;

        // MT2-MT4 (web Rich scenery only: null = no extra lines, no reception)
        public AiTrainDef[] extraTraffic;
        public double[] extraLengths;
        public SRange[] extraLines;       // route.extraLines[i].from / .to (the fully diverged span)
        public ReceptionInput reception;
        public ReceptionStation[] platforms; // every station's platforms (boarding: which side the doors open)

        // train
        public TrainConfig trainCfg;      // web trainConfigFor(loco, consist)
        public int coachCount = 8;
        public bool passenger = true;
        public double formationLength;    // web formationFor(consist, loco).totalLength

        // settings
        public DifficultyRules difficulty = new DifficultyRules();
        public string kavach = "auto";    // "auto" | "on" | "off"
        public string incidents = "off";
        public string timeOfDay = "noon";
        public string weather = "clear";

        // seeds (the web draws both from Math.random)
        public int signalSeed = 1;
        public int incidentSeed = 1;
        public double holdChance = 0.35;

        /// <summary>Is the ground beside the line level enough for a derailment site? (incidents mode "derailment" only)</summary>
        public Func<double, bool> siteOk;
    }

    /// <summary>
    /// What the driver's desk gives one step. Held flags are the state of the keys/buttons during the
    /// step; ack / emergency / reverser are presses that happen once, just before it; rain and fog are
    /// the weather the physics sees (web envState.rain / envState.fog, 0…1).
    /// </summary>
    public struct RunControls
    {
        public bool leverUp;
        public bool leverDown;
        public bool brakeApply;
        public bool brakeRelease;
        public bool horn;
        public bool sand;
        public bool ack;
        public bool emergency;
        public bool reverser;
        public double rain;
        public double fog;
    }

    /// <summary>Something that happened in a step (the kinds and names of RECORDED_RUN_SPEC.md §7).</summary>
    public struct RunEvent
    {
        public int step;
        public string kind;
        public string name;
        public int signalId; // -1 = none
        public double value;
        public string station;
    }

    // ───────────────────── Route geometry in double ─────────────────────

    /// <summary>
    /// The two things the physics reads from the route, exactly as web routeMath.js computes them:
    /// curvatureAt(s) and heightAt(s). Route (RouteMath.cs) stays float for drawing.
    /// </summary>
    public sealed class RunGeometry
    {
        private readonly double[] segStart;
        private readonly double[] segCurvature;
        public readonly double length;
        private readonly double[] ps;
        private readonly double[] pz;
        private readonly double[] grades;
        private readonly double[] curves;

        public RunGeometry(double[] segmentLength, double[] segmentCurvature, double[] profileS, double[] profileZ, double maxCurve = 240)
        {
            int n = segmentLength != null ? segmentLength.Length : 0;
            segStart = new double[n];
            segCurvature = new double[n];
            double s = 0;
            for (int i = 0; i < n; i++)
            {
                segStart[i] = s;
                segCurvature[i] = segmentCurvature != null && i < segmentCurvature.Length ? segmentCurvature[i] : 0;
                s += segmentLength[i];
            }
            length = s;

            int m = profileS != null ? profileS.Length : 0;
            ps = new double[m];
            pz = new double[m];
            for (int i = 0; i < m; i++) { ps[i] = profileS[i]; pz[i] = profileZ[i]; }
            // sort by s (stable, like the JS)
            for (int i = 1; i < m; i++)
            {
                double xs = ps[i], xz = pz[i];
                int j = i - 1;
                while (j >= 0 && ps[j] > xs) { ps[j + 1] = ps[j]; pz[j + 1] = pz[j]; j--; }
                ps[j + 1] = xs; pz[j + 1] = xz;
            }
            if (m < 2)
            {
                grades = Array.Empty<double>();
                curves = new double[m];
                return;
            }
            grades = new double[m - 1];
            for (int i = 0; i < m - 1; i++) grades[i] = (pz[i + 1] - pz[i]) / Math.Max(1e-6, ps[i + 1] - ps[i]);
            curves = new double[m];
            for (int i = 1; i < m - 1; i++)
                curves[i] = Math.Min(maxCurve, Math.Min(0.45 * (ps[i] - ps[i - 1]), 0.45 * (ps[i + 1] - ps[i])));
        }

        private static double Clamp(double v, double lo, double hi) => Math.Min(Math.Max(v, lo), hi);

        /// <summary>Gradient (rise per metre) at s, web profile gradeAt: linear through each vertical curve.</summary>
        public double GradeAt(double dist)
        {
            int n = ps.Length;
            if (n < 2) return 0;
            double s = Clamp(dist, 0, length);
            if (s <= ps[0] || s >= ps[n - 1]) return 0;
            for (int k = 1; k < n - 1; k++)
            {
                double L = curves[k];
                if (L > 0 && Math.Abs(s - ps[k]) < L / 2)
                    return grades[k - 1] + ((grades[k] - grades[k - 1]) * (s - ps[k] + L / 2)) / L;
            }
            int i = 0;
            while (i < n - 2 && s >= ps[i + 1]) i++;
            return grades[i];
        }

        /// <summary>Signed curvature (1/radius) at distance s; 0 on straights.</summary>
        public double CurvatureAt(double dist)
        {
            if (segStart.Length == 0) return 0;
            double d = Clamp(dist, 0, length);
            for (int i = segStart.Length - 1; i >= 0; i--)
                if (d >= segStart[i]) return segCurvature[i];
            return segCurvature[0];
        }

        /// <summary>Track elevation (m) at distance s.</summary>
        public double HeightAt(double dist)
        {
            int n = ps.Length;
            if (n == 0) return 0;
            if (n == 1) return pz[0];
            double s = Clamp(dist, 0, length);
            if (s <= ps[0]) return pz[0];
            if (s >= ps[n - 1]) return pz[n - 1];
            for (int k = 1; k < n - 1; k++)
            {
                double L = curves[k];
                if (L > 0 && Math.Abs(s - ps[k]) < L / 2)
                {
                    double g1 = grades[k - 1];
                    double g2 = grades[k];
                    double x = s - ps[k];
                    double h = x + L / 2;
                    return pz[k] + g1 * x + ((g2 - g1) * (h * h)) / (2 * L);
                }
            }
            int i = 0;
            while (i < n - 2 && s >= ps[i + 1]) i++;
            return pz[i] + grades[i] * (s - ps[i]);
        }

        /// <summary>
        /// A float read from JSON, as the decimal number that was written there (20.56f → 20.56, not
        /// 20.559999465942383). Exact for numbers of up to 7 significant digits; setup only (it formats a string).
        /// </summary>
        public static double Widen(float f)
        {
            if (float.IsNaN(f) || float.IsInfinity(f)) return f;
            return double.Parse(f.ToString("R", CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture);
        }
    }

    // ───────────────────── Run state ─────────────────────

    /// <summary>One run: what web `game` holds between resetJourney and the run card, plus the driver-side run state.</summary>
    public sealed class RunState
    {
        // setup
        public RunGeometry geometry;
        public double formationLength;
        public TrainConfig trainCfg;
        public JourneyConfig routeJourney;  // web JOURNEY
        public JourneyConfig journeyCfg;    // with the difficulty's stop zone
        public SpeedLimit[] routeLimits;    // web SPEED_LIMITS (AI trains use these)
        public SpeedLimit[] runLimits;      // + this run's caution order
        public float bufferStop;
        public DifficultyRules difficulty;
        public bool kavachActive;
        public string weather;
        public string timeOfDay;

        // simulation
        public TrainState train;
        public Journey journey;
        public SignallingState signalling;
        public IncidentState incidents;
        public KavachData kavach;
        public VcdState vcd;
        public ProtectionState protection;
        public RunStats stats;
        public HornReader horn;
        public List<AiTrain> aiTrains;
        public List<AiTrain> extraAi;       // trains on the extra running lines (empty = none)
        public SRange[] extraLines = Array.Empty<SRange>();
        public ReceptionPlan reception;     // MT4: this run is received on a platform loop, or null
        public BoardingState boarding;      // L4: doors and passengers at a halt
        internal Func<double, double> playerDiversion;
        internal PlatformDef[] loopPlatforms;
        internal ReceptionStation[] platforms;
        internal Func<string, PlatformDef[]> platformsOf;

        /// <summary>Web playerOffsetAt(s): how far left of the main line the player's track is at s (0 on the main).</summary>
        public double PlayerOffsetAt(double s) =>
            playerDiversion != null && s >= reception.xFrom ? playerDiversion(s) : 0;

        public bool vcdAck;

        // driver-side run state (web SimulationDriver runFor)
        public bool hasDepart;       // the guard has given the right-away and waits for the long blast
        public double departAt;
        public double departS;
        public double playing;       // seconds of play
        public bool whistled;
        public int step;             // physics steps done

        // outcome
        public bool completed;       // web screen 'completed': the run is over (finished or failed)
        public bool failed;
        public string failReason;
        public List<IncidentSummary> resultIncidents;

        // what the last step gave stepTrain (diagnostics, golden test)
        public double lastGrade;
        public double lastCurvature;
        public double lastMu = -1;   // -1 = no adhesion model

        // what the last Step produced (cleared at the start of every Step)
        public readonly List<RunEvent> events = new List<RunEvent>();
        public readonly List<string> toasts = new List<string>();

        // scratch, reused every step
        internal KavachLimitAhead[][] limitPool;
        internal readonly List<double[]> aiSpans = new List<double[]>();
        internal readonly List<double[]> spanPool = new List<double[]>();
        internal readonly List<double[]> aheadSpans = new List<double[]>();
        internal readonly List<double[]> aheadPool = new List<double[]>();
    }

    // ───────────────────── Setup ─────────────────────

    public static class RunSetup
    {
        /// <summary>Web kavachActive(): the setting, or the difficulty's choice on "auto".</summary>
        public static bool KavachActive(string setting, DifficultyRules difficulty)
        {
            if (setting == "on") return true;
            if (setting == "off") return false;
            return difficulty != null && difficulty.kavach;
        }

        /// <summary>Web refreshJourneyCfg(): the route's journey with the difficulty's stop zone.</summary>
        public static JourneyConfig JourneyCfgFor(JourneyConfig journey, DifficultyRules difficulty)
        {
            double half = difficulty != null ? difficulty.stopZoneHalf : 0;
            if (journey == null || !(half > 0)) return journey;
            var src = journey.stops ?? Array.Empty<JourneyStop>();
            var stops = new JourneyStop[src.Length];
            for (int i = 0; i < src.Length; i++)
            {
                var st = src[i];
                stops[i] = new JourneyStop
                {
                    stationId = st.stationId, name = st.name, marker = st.marker, halfLength = (float)half,
                    dwell = st.dwell, scheduled = st.scheduled, final = st.final
                };
            }
            return new JourneyConfig
            {
                startDistance = journey.startDistance, stopMarker = journey.stopMarker, stopZoneHalfLength = (float)half,
                approachDistance = journey.approachDistance, stopHoldSeconds = journey.stopHoldSeconds,
                destinationId = journey.destinationId, stops = stops
            };
        }

        /// <summary>A fresh run (web resetJourney), in the web's order. See RECORDED_RUN_SPEC.md §1.</summary>
        public static RunState Create(RunSetupInput i)
        {
            if (i == null) throw new ArgumentNullException(nameof(i));
            var diff = i.difficulty ?? new DifficultyRules();
            var run = new RunState
            {
                geometry = new RunGeometry(i.segmentLength, i.segmentCurvature, i.profileS, i.profileZ),
                formationLength = i.formationLength,
                trainCfg = i.trainCfg,
                routeJourney = i.journey,
                journeyCfg = JourneyCfgFor(i.journey, diff),
                routeLimits = i.speedLimits ?? Array.Empty<SpeedLimit>(),
                bufferStop = i.bufferStop,
                difficulty = diff,
                kavachActive = KavachActive(i.kavach, diff),
                weather = i.weather ?? "clear",
                timeOfDay = i.timeOfDay ?? "noon",
            };
            run.stats = RunStats.Create();

            // signalling: seed 1 of 2
            var stations = i.stations ?? Array.Empty<StationDef>();
            run.signalling = Signalling.Create(i.signals ?? Array.Empty<SignalDef>(), stations,
                i.journey?.stops, i.journey?.destinationId, i.doubleLine, i.bufferStop, i.signalSeed, i.holdChance);

            // incidents: seed 2 of 2
            var info = new IncidentRouteInfo
            {
                startDistance = i.journey != null ? i.journey.startDistance : 0f,
                stopMarker = i.journey != null ? i.journey.stopMarker : 0f,
                stations = stations,
                speedLimits = run.routeLimits,
                doubleLine = i.doubleLine,
                levelCrossingPositions = i.levelCrossings ?? Array.Empty<float>(),
            };
            double[] bf = i.blockedFrom ?? Array.Empty<double>(), bt = i.blockedTo ?? Array.Empty<double>();
            Func<double, bool> blocked = s =>
            {
                for (int k = 0; k < bf.Length; k++)
                    if (s > bf[k] - 15 && s < bt[k] + 15) return true;
                return false;
            };
            run.incidents = Incidents.Plan(info, i.incidentSeed, i.incidents ?? "off", i.passenger, i.coachCount,
                i.timeOfDay == "night", Signalling.AutoSignals(run.signalling), blocked, i.siteOk);
            var fs = run.incidents.failedSignal;
            if (fs != null) Signalling.FailSignal(run.signalling, fs.s, fs.waitS);
            run.runLimits = Incidents.RunSpeedLimits(run.routeLimits, run.incidents);
            Reception.PlanForRun(run, i.reception);
            run.platforms = i.platforms;
            run.platformsOf = id =>
            {
                if (run.reception != null && run.reception.stationId == id) return run.loopPlatforms;
                if (run.platforms != null) foreach (var p in run.platforms) if (p.id == id) return p.platforms;
                return null;
            };

            run.kavach = Kavach.Create();
            run.vcd = Vcd.Create();
            run.vcdAck = false;
            run.protection = new ProtectionState();

            // web newTrain
            float start = i.journey != null ? i.journey.startDistance : 0f;
            double minDistance = i.formationLength + 5; // rear of the train can't pass the route start
            run.train = TrainSimulation.CreateState(start, (float)minDistance, i.bufferStop, i.coachCount, i.trainCfg);
            // the exact start (a float start distance is whole metres in every route; this keeps it exact anyway)
            // a long rake (chosen coach count) may not fit behind the usual start: it starts just far enough ahead
            run.train.routeDistanceD = Math.Max(RunGeometry.Widen(start), minDistance);
            run.train.previousRouteDistanceD = run.train.routeDistanceD;

            run.journey = new Journey();
            var defs = i.aiTrains ?? Array.Empty<AiTrainDef>();
            var lengths = i.aiLengths ?? Array.Empty<double>();
            run.aiTrains = AiTraffic.Create(defs, def =>
            {
                int k = Array.IndexOf(defs, def);
                return k >= 0 && k < lengths.Length ? lengths[k] : 0;
            });
            var xdefs = i.extraTraffic ?? Array.Empty<AiTrainDef>();
            var xlen = i.extraLengths ?? Array.Empty<double>();
            run.extraLines = i.extraLines ?? Array.Empty<SRange>();
            run.extraAi = AiTraffic.Create(xdefs, def =>
            {
                int k = Array.IndexOf(xdefs, def);
                return k >= 0 && k < xlen.Length ? xlen[k] : 0;
            });
            run.horn = new HornReader();
            run.limitPool = new KavachLimitAhead[run.runLimits.Length + 1][];
            return run;
        }
    }

    // ───────────────────── The loop ─────────────────────

    public static class RunLoop
    {
        public const double FixedDt = 1.0 / 60.0; // web FIXED_TIMESTEP

        private static void Ev(RunState run, string kind, string name = "", int signalId = -1, double value = 0, string station = "")
        {
            run.events.Add(new RunEvent { step = run.step, kind = kind, name = name ?? "", signalId = signalId, value = value, station = station ?? "" });
        }

        private static void AddSpan(List<double[]> spans, List<double[]> pool, double lo, double hi)
        {
            int n = spans.Count;
            if (pool.Count <= n) pool.Add(new double[2]);
            pool[n][0] = lo;
            pool[n][1] = hi;
            spans.Add(pool[n]);
        }

        private static string Int(double x) => RulesJs.Num(RulesJs.Round(x));

        /// <summary>Web speedLimitFor(limits, rear, front), in double.</summary>
        public static double SpeedLimitFor(SpeedLimit[] limits, double rear, double front)
        {
            double limit = double.PositiveInfinity;
            if (limits != null)
                for (int i = 0; i < limits.Length; i++)
                    if (limits[i].to > rear && limits[i].from < front) limit = Math.Min(limit, limits[i].kmh);
            return limit;
        }

        /// <summary>Web currentSpeedLimit(train): run limits over the whole train, the GR 9.02 cautious run, the loco's top speed.</summary>
        public static double CurrentSpeedLimit(RunState run)
        {
            double front = run.train.routeDistanceD;
            double route = SpeedLimitFor(run.runLimits ?? run.routeLimits, front - run.formationLength, front);
            double locoMax = run.trainCfg != null && run.trainCfg.locoMaxKmh > 0 ? run.trainCfg.locoMaxKmh : double.PositiveInfinity;
            return Math.Min(route, Math.Min(Incidents.IncidentLimitAt(run.incidents, front), locoMax));
        }

        /// <summary>Web viewObscured(): is the weather hiding the line ahead? (GR 9.02(3))</summary>
        private static bool ViewObscured(RunState run, RunControls c)
        {
            return run.weather == "fog" || (c.fog > 0.65 || c.rain > 0.3); // weatherTimeline.js viewHidden
        }

        /// <summary>Web emergencyBrake() store action.</summary>
        private static bool EmergencyBrake(RunState run)
        {
            if (run.train.emergency) return false;
            TrainSimulation.ApplyEmergency(run.train);
            run.toasts.Add("EMERGENCY BRAKE — brake pipe vented. Stop, then hold X to reset.");
            return true;
        }

        /// <summary>Web failJourney(reason), then completeJourney().</summary>
        public static void FailJourney(RunState run, string reason)
        {
            var j = run.journey;
            if (j.state == JourneyState.Completed) return;
            j.state = JourneyState.Completed;
            int missed = 0;
            var copies = new List<StopResult>(j.stopResults.Count);
            foreach (var r in j.stopResults)
            {
                if (r.missed) missed++;
                copies.Add(new StopResult
                {
                    stationId = r.stationId, name = r.name, offset = r.offset, rating = r.rating,
                    arrivedAt = r.arrivedAt, scheduled = r.scheduled, late = r.late, missed = r.missed
                });
            }
            j.result = new JourneyResult
            {
                elapsed = j.elapsed,
                maxSpeedKmh = run.train.maxSpeedReachedMpsD * 3.6,
                stopOffset = 0,
                stopRating = "—",
                overspeedSeconds = j.overspeedSeconds,
                maxOverspeedKmh = j.maxOverspeedKmh,
                emergencyUsed = j.emergencyUsed,
                stops = copies,
                missedStops = missed,
                earlyDepartures = j.earlyDepartures,
                spads = j.spadPenalties, // (the web leaves it out of a failed result)
                scheduled = 0,
                lateSeconds = 0,
                score = 0,
            };
            run.failed = true;
            run.failReason = reason;
            CompleteJourney(run);
        }

        /// <summary>Web completeJourney(): the simulation part (records, bests and trips belong to the game).</summary>
        private static void CompleteJourney(RunState run)
        {
            if (run.journey.result != null) run.resultIncidents = Incidents.Summarize(run.incidents);
            run.completed = true;
        }

        // ── protection(): Kavach, VCD, adhesion → extra inputs for stepTrain ──
        private static TrainEnv ProtectionStep(RunState run, RunControls c, double dt)
        {
            var train = run.train;
            var diff = run.difficulty;
            var env = new TrainEnv();
            env.mu = diff.adhesion ? Adhesion.ComputeMu(c.rain, run.weather == "fog" ? 1 : c.fog, c.sand) : 0;
            run.lastMu = diff.adhesion ? env.mu : -1;

            var k = run.kavach;
            if (run.kavachActive)
            {
                double front = train.routeDistanceD;
                var limits = run.runLimits ?? run.routeLimits;
                int n = 0;
                for (int i = 0; i < limits.Length; i++)
                    if (limits[i].from > front && limits[i].from - front < 2000) n++;
                if (run.limitPool == null || run.limitPool.Length <= n) run.limitPool = new KavachLimitAhead[Math.Max(n, limits.Length) + 1][];
                var ahead = run.limitPool[n] ?? (run.limitPool[n] = new KavachLimitAhead[n]);
                n = 0;
                for (int i = 0; i < limits.Length; i++)
                {
                    if (limits[i].from > front && limits[i].from - front < 2000)
                        ahead[n++] = new KavachLimitAhead { distance = limits[i].from - front, kmh = limits[i].kmh, label = limits[i].reason };
                }
                var red = new KavachRedAhead { distance = run.bufferStop - front, name = "Buffer stop" };
                double passedRedBy = 0;
                var up = run.signalling != null ? run.signalling.up : null;
                if (up != null)
                {
                    for (int i = 0; i < up.Count; i++)
                    {
                        var sig = up[i];
                        if (sig.spad) passedRedBy = Math.Max(passedRedBy, front - sig.s);
                        // a failed automatic signal passed with GR 9.02 authority is no longer the end of authority
                        if (sig.s > front && sig.aspect == Aspect.RED && !sig.authorised && sig.s - front < red.distance)
                        {
                            red.distance = sig.s - front;
                            red.name = sig.name;
                            break;
                        }
                    }
                }
                var before = k.state;
                var ctx = new KavachContext
                {
                    speedMps = train.speedMpsD, front = front, lineLimitKmh = CurrentSpeedLimit(run),
                    limitsAhead = ahead, redAhead = red, passedRedBy = passedRedBy
                };
                bool wasEmergency = train.emergency;
                var e = Protection.StepKavach(k, ctx, train, ref env);
                if (e == KavachEvent.Intervene)
                {
                    run.stats.kavachInterventions++;
                    run.toasts.Add("Kavach: overspeed — throttle off, brakes applied until " + Int(k.permittedKmhD) + " km/h");
                    Ev(run, "kavach", "intervene", -1, k.permittedKmhD);
                }
                else if (e == KavachEvent.Warn)
                {
                    run.toasts.Add("Kavach warning: overspeed — slow down to " + Int(k.permittedKmhD) + " km/h");
                    Ev(run, "kavach", "warn", -1, k.permittedKmhD);
                }
                else if (e == KavachEvent.Trip)
                {
                    run.toasts.Add("Kavach TRIP — emergency brake");
                    Ev(run, "kavach", "trip", -1, k.permittedKmhD);
                }
                if (k.state != before) Ev(run, "kavachState", StateId(k.state), -1, k.permittedKmhD);
                if (!wasEmergency && train.emergency) Ev(run, "emergency", "kavach");
            }
            else Protection.KavachInactive(k);

            if (diff.vcd)
            {
                var e = Protection.StepVcd(run.vcd, run.protection, train, run.vcdAck, c.sand, dt, ref env);
                run.vcdAck = false;
                if (e == VcdEvent.Warn)
                {
                    run.toasts.Add("VCD — press V (vigilance) within 8 seconds");
                    Ev(run, "vcd", "warn");
                }
                else if (e == VcdEvent.Penalty)
                {
                    run.stats.vcdPenalties++;
                    run.toasts.Add("VCD penalty brake! Throttle to 0, wait 160 s, then press V to reset.");
                    Ev(run, "vcd", "penalty");
                }
                else if (e == VcdEvent.Reset)
                {
                    run.toasts.Add("VCD reset");
                    Ev(run, "vcd", "reset");
                }
            }
            else
            {
                run.vcdAck = false;
                Protection.VcdInactive(run.protection, train);
            }
            // alarm chain pulled: the coach's vent valve drains the brake pipe until reset
            if (Incidents.GetIncidentInputs(run.incidents).ventBp) env.ventBp = true;
            return env;
        }

        /// <summary>The web's ids for the Kavach states.</summary>
        public static string StateId(KavachState s) => s switch
        {
            KavachState.Normal => "normal",
            KavachState.Warning => "warning",
            KavachState.Service => "service",
            KavachState.Full => "full",
            KavachState.Emergency => "emergency",
            _ => "trip"
        };

        /// <summary>The web's ids for the VCD phases.</summary>
        public static string PhaseId(VcdPhase p) => p == VcdPhase.Ok ? "ok" : p == VcdPhase.Warning ? "warning" : "penalty";

        // ── handleIncidentEvent: what the crew is told ──
        private static void HandleIncidentEvent(RunState run, IncidentEvent ev)
        {
            var acp = run.incidents.acp;
            string coach = acp != null ? RulesJs.Num(acp.coach) : "";
            switch (ev.type)
            {
                case "acpPulled":
                    run.toasts.Add("ALARM CHAIN PULLED (coach " + coach + ") — brake pipe falling. Bring the train to a stand; whistle o o -- (short, short, long).");
                    break;
                case "acpStopped":
                    run.toasts.Add("At a stand. The guard and assistant loco pilot are going to coach " + coach + " to reset the alarm device…");
                    break;
                case "acpReset":
                    run.toasts.Add("Coach " + coach + " reset. Release the A9 (hold X) and recharge the brake pipe to 5.0 before starting.");
                    break;
                case "acpCode":
                    run.toasts.Add("Whistle code 'o o --' — guard alerted to the loss of brake pressure");
                    break;
                case "signalCode":
                    run.toasts.Add("Whistle code '-----' — passing an automatic signal at 'On'");
                    break;
                case "restrictionEnded":
                    run.toasts.Add("Reached the next stop signal — obey its aspect");
                    break;
            }
            Ev(run, "incident", ev.type);
        }

        // ── handleSignalEvent: SPAD consequences follow the difficulty ──
        private static void HandleSignalEvent(RunState run, SignalEvent e, RunControls c)
        {
            var sig = e.signal;
            if (e.type == "spad")
            {
                run.stats.spads++;
                if (EmergencyBrake(run)) Ev(run, "emergency", "spad");
                string mode = run.difficulty.spad;
                Ev(run, "spad", sig.name, sig.id);
                if (mode == "end")
                {
                    string reason = "Signal passed at danger: " + sig.name;
                    FailJourney(run, reason);
                    Ev(run, "failed", reason, sig.id);
                    return;
                }
                if (mode == "penalty") run.journey.spadPenalties++;
                run.toasts.Add(mode == "penalty"
                    ? "SPAD — " + sig.name + " passed at danger (−25). Never pass a red signal."
                    : "SPAD — you passed " + sig.name + " at danger! Stop before a red signal.");
            }
            else if (e.type == "authorised")
            {
                bool night = run.timeOfDay == "night";
                run.toasts.Add("Waited " + (night ? "2 minutes (night)" : "1 minute") + " at " + sig.name +
                               ". GR 9.02: whistle '-----' (hold the horn ~3 s), then proceed with great caution to the next stop signal.");
                Ev(run, "authorised", sig.name, sig.id);
            }
            else if (e.type == "passedAuthorised")
            {
                var next = Signalling.NextStopSignalAfter(run.signalling, sig.s);
                var r = Incidents.StartCautiousRun(run.incidents, sig.s, next != null ? next.s : (float?)null, ViewObscured(run, c));
                run.toasts.Add("Passing " + sig.name + " at 'On' with authority — max " + RulesJs.Num(r.kmh) + " km/h" +
                               (next != null ? " until " + next.name : "") + ", ready to stop short of any obstruction.");
                Ev(run, "passedAuthorised", sig.name, sig.id, r.kmh);
            }
            else if (e.type == "cleared")
            {
                if (sig.s - run.train.routeDistanceD < 1500) run.toasts.Add(sig.name + " cleared — proceed with caution");
                Ev(run, "cleared", sig.name, sig.id);
            }
            else if (e.type == "passed")
            {
                Ev(run, "passed", sig.name, sig.id);
            }
        }

        /// <summary>
        /// One frame with one physics step, as the web game runs it at 60 Hz: the presses, the step,
        /// then the per-frame part. Fills run.events and run.toasts with what happened. Does nothing once
        /// the run is over (run.completed).
        /// </summary>
        public static void Step(RunState run, RunControls c, double dt)
        {
            run.events.Clear();
            run.toasts.Clear();
            if (run.completed) return;
            ApplyPresses(run, c);
            PhysicsStep(run, c, dt);
            EndFrame(run, dt);
        }

        /// <summary>The one-shot keys (web store actions between frames), in the web's order: V, E, F.</summary>
        public static void ApplyPresses(RunState run, RunControls c)
        {
            if (c.ack) run.vcdAck = true; // acknowledgeVcd
            if (c.emergency && EmergencyBrake(run))
                run.events.Add(new RunEvent { step = run.step + 1, kind = "emergency", name = "driver", signalId = -1, station = "" });
            if (c.reverser)
            {
                var res = TrainSimulation.CycleDirection(run.train, run.trainCfg);
                run.toasts.Add(res.message);
                run.events.Add(new RunEvent { step = run.step + 1, kind = "reverser", name = res.ok ? "ok" : "refused", signalId = -1, value = (int)run.train.direction, station = "" });
            }
        }

        /// <summary>One physics step (the callback web SimulationDriver gives its fixed stepper).</summary>
        public static void PhysicsStep(RunState run, RunControls c, double dt)
        {
            var train = run.train;
            var geo = run.geometry;
            run.step++;
            double speedBefore = train.speedMpsD;
            double kCurv = Math.Abs(geo.CurvatureAt(train.routeDistanceD - 100));
            // average gradient under the whole train (rise over its length)
            double len = run.formationLength;
            double grade = (geo.HeightAt(train.routeDistanceD) - geo.HeightAt(train.routeDistanceD - len)) / len;
            // (banking locos: no exported route has a banker section, so bankerTE stays 0)
            var env = ProtectionStep(run, c, dt);
            env.curveRadius = kCurv > 0 ? 1 / kCurv : double.PositiveInfinity;
            env.grade = grade;
            env.bankerTE_kN = 0;
            run.lastGrade = grade;
            run.lastCurvature = kCurv;

            var input = new TrainInputs { leverUp = c.leverUp, leverDown = c.leverDown, brakeApply = c.brakeApply, brakeRelease = c.brakeRelease };
            TrainSimulation.StepTrain(train, input, dt, run.trainCfg, env);

            var j = run.journey;
            j.Update(train.routeDistanceD, train.speedMpsD, train.emergency, train.maxSpeedReachedMpsD, dt, run.journeyCfg, CurrentSpeedLimit(run));
            // L4 boarding: doors and passengers at a halt (Train/BoardingView.cs draws them)
            run.boarding = Boarding.StateOf(j, run.journeyCfg, run.platformsOf);
            run.stats.Update(train, dt);

            // horn codes (IRFCA notation) and the incidents that listen for them
            string hornCode = run.horn.Update(c.horn, dt);
            if (!string.IsNullOrEmpty(hornCode)) Ev(run, "hornCode", hornCode);
            double front = train.routeDistanceD;
            var fs = run.incidents != null ? run.incidents.failedSignal : null;
            bool waitingAtFailed = fs != null && !fs.passed && fs.s - front > 0 && fs.s - front < 450 && train.speedMpsD < 0.5;
            var incEvents = Incidents.Update(run.incidents, new IncidentContext
            {
                front = front, rear = front - run.formationLength, speed = train.speedMpsD, dt = dt,
                hornCode = hornCode, waitingAtFailed = waitingAtFailed
            });
            for (int i = 0; i < incEvents.Count; i++) HandleIncidentEvent(run, incEvents[i]);

            // MT4: the home signal ahead is set for the loop (told once, about 700 m before the crossover)
            var recp = run.reception;
            if (recp != null && !recp.told && front > recp.xFrom - 700 && front < recp.xFrom)
            {
                recp.told = true;
                run.toasts.Add("Home signal set for the loop line · PF " + (recp.platform != "" ? recp.platform : recp.trackId) + " · " + RulesJs.Num(recp.kmh) + " km/h over the points");
            }

            // the driver acknowledges the guard's right-away with a long blast ('--', IRFCA)
            if (run.hasDepart)
            {
                if (!string.IsNullOrEmpty(hornCode) && HornReader.HasLongBlast(hornCode))
                {
                    run.stats.guardAcks++;
                    run.hasDepart = false;
                    run.toasts.Add("Horn '--' — right-away acknowledged");
                    Ev(run, "guardAck", hornCode);
                }
                else if (j.elapsed - run.departAt > 30 && front - run.departS > 300) run.hasDepart = false;
            }

            if (run.signalling != null)
            {
                // opposing trains on the down line as [sMin, sMax] spans (pooled arrays)
                run.aiSpans.Clear();
                if (run.aiTrains != null)
                {
                    for (int i = 0; i < run.aiTrains.Count; i++)
                    {
                        var ai = run.aiTrains[i];
                        if (ai.state == "waiting") continue;
                        int n = run.aiSpans.Count;
                        if (run.spanPool.Count <= n) run.spanPool.Add(new double[2]);
                        var span = run.spanPool[n];
                        span[0] = ai.front;
                        span[1] = ai.front + ai.length;
                        run.aiSpans.Add(span);
                    }
                }
                // MT2/MT3: the parts of extra-line trains still on a main line
                run.aheadSpans.Clear();
                if (recp != null)
                {
                    // MT4: an opposing train on the down main over the crossover holds the home signal before it
                    double a = recp.xFrom - 60, b = recp.xTo + 300;
                    for (int i = 0; i < run.aiSpans.Count; i++)
                        if (run.aiSpans[i][1] > a && run.aiSpans[i][0] < b) { AddSpan(run.aheadSpans, run.aheadPool, recp.xFrom, recp.xTo); break; }
                }
                for (int i = 0; i < run.extraAi.Count; i++)
                {
                    var ai = run.extraAi[i];
                    if (ai.line < 0 || ai.line >= run.extraLines.Length) continue;
                    var line = run.extraLines[ai.line];
                    if (!AiTraffic.MainSpan(ai, line.from, line.to, out double lo, out double hi)) continue;
                    if (ai.dir == 1) AddSpan(run.aheadSpans, run.aheadPool, lo, hi); // on the player's line
                    else AddSpan(run.aiSpans, run.spanPool, lo, hi);                 // on the down main: an opposing train
                }
                var evs = Signalling.Update(run.signalling, new SignallingContext
                {
                    front = front, speed = train.speedMpsD, dt = dt, stopIndex = j.stopIndex, rightAway = j.rightAway,
                    // the starter clears a few seconds before the guard's whistle
                    dwellDone = j.state == JourneyState.Dwell && j.dwellTimer < 4,
                    aiSpansExact = run.aiSpans, aheadSpans = run.aheadSpans
                });
                for (int i = 0; i < evs.Count; i++) HandleSignalEvent(run, evs[i], c);
            }
            // AI trains obey the route's own limits, never the player's caution order
            if (run.aiTrains != null) AiTraffic.Step(run.aiTrains, dt, j.elapsed, run.routeLimits, train.routeDistanceD);
            // MT2: trains on the extra running lines
            if (run.extraAi.Count > 0) AiTraffic.Step(run.extraAi, dt, j.elapsed, run.routeLimits, train.routeDistanceD);
            if (train.hitBufferStop && speedBefore > 0.5)
            {
                run.toasts.Add("End of the line — the train hit the buffer stop");
                Ev(run, "bufferStop");
            }
        }

        /// <summary>The rest of the frame that touches the simulation: halts, the run's end, the guard's start whistle.</summary>
        public static void EndFrame(RunState run, double delta)
        {
            if (run.completed) return;
            var train = run.train;
            var j = run.journey;
            var events = j.events;
            if (events.Count > 0)
            {
                var stops = Journey.StopsOf(run.routeJourney);
                for (int n = 0; n < events.Count; n++)
                {
                    string e = events[n];
                    int i = Math.Min(j.stopIndex, stops.Length - 1);
                    var st = e == "arrived" ? stops[i] : stops[Math.Max(0, i - 1)];
                    if (e == "rightAway")
                    {
                        run.hasDepart = true;
                        run.departAt = j.elapsed;
                        run.departS = train.routeDistanceD;
                        run.stats.guardSignals++;
                    }
                    switch (e)
                    {
                        case "arrived": run.toasts.Add("Arrived at " + st.name + " — passengers boarding"); break;
                        case "rightAway": run.toasts.Add("Right away! Guard's whistle — next stop " + stops[i].name); break;
                        case "missed": run.toasts.Add("Ran through " + st.name + " without stopping (−20)"); break;
                        case "early": run.toasts.Add("Left " + st.name + " before the right-away (−8)"); break;
                    }
                    Ev(run, "journey", e, -1, 0, st.stationId);
                }
                events.Clear();
            }
            if (j.state == JourneyState.Completed)
            {
                CompleteJourney(run);
                Ev(run, "completed", j.result != null ? j.result.stopRating : "", -1, j.result != null ? j.result.score : 0);
                return;
            }
            // the guard's "right away" whistle from the rear, shortly after the start
            run.playing += delta;
            if (!run.whistled && run.playing > 2.5)
            {
                run.whistled = true;
                run.hasDepart = true;
                run.departAt = j.elapsed;
                run.departS = train.routeDistanceD;
                run.stats.guardSignals++;
                Ev(run, "guardWhistle", "start");
            }
        }
    }
}
