// AudioEngine (part 2): the train — web audioEngine.js update() sections 0–4, scheduleJoints,
// setFormation, setSqueal, onTurnout, projectListener, panFor and the horn (hornStart / hornStop).

using BharatRailSim.Audio;
using BharatRailSim.Audio.Runtime;
using BharatRailSim.Cameras;
using BharatRailSim.Simulation;
using BharatRailSim.World;
using UnityEngine;

namespace BharatRailSim.Core
{
    public partial class AudioEngine
    {
        // formation / joints: the pure part is RailAcoustics.JointScheduler (golden-tested against the web)
        private JointScheduler sched = new JointScheduler();
        private readonly System.Collections.Generic.List<JointImpact> impacts = new System.Collections.Generic.List<JointImpact>(64);
        private string coachType = "lhb";
        private float[] turnoutS = new float[0]; // heels and frogs, sorted (web TURNOUT_JOINTS)
        private int turnoutCursor;
        public int JointsScheduled { get; private set; }
        public int JointsSkipped { get; private set; }

        /// <summary>Haptics (HapticEvents): the leading axle of the loco's front bogie will strike a joint in
        /// <c>seconds</c> (≤ the lookahead); <c>turnout</c> for a heel/frog. Raised on the main thread from LateUpdate,
        /// once per joint, whatever the camera; no allocation.</summary>
        public static event System.Action<float, bool> JointPassed;

        // loco / brake
        private float lastBrake;
        private double lastReleaseSound = -10;
        private bool brakeWasMoving;
        private double brakeMovingUntil;
        private int lastLever;
        private bool stopClunkArmed;
        private int pulses;
        private InverterToneResult tone;

        // tunnel / water smoothing (web SimulationDriver t.tunnelTrain, t.water)
        private float tunnelTrain, water, waterT;

        // horn
        private bool hornOn, hornOnMaster, hornSynthOn;
        private LoadedHorn lastHorn;
        private string hornSyncedId;

        // ───────────────────────── setup

        private void BuildRailJoints()
        {
            sched = new JointScheduler();
            turnoutS = new float[0];
            turnoutCursor = 0;
            var rj = rd != null ? rd.railJoints : null;
            if (rj == null) return;
            sched.SetJoints(RailJoints.FromRoute(rj));
            var tj = sched.TurnoutJoints;
            turnoutS = new float[tj.Length];
            for (int i = 0; i < tj.Length; i++) turnoutS[i] = (float)tj[i].s;
        }

        /// <summary>web setFormation: rebuild the axle list when the rake changes.</summary>
        private void SetFormation(string type, int count, int viewCoach)
        {
            coachType = type;
            sched.SetFormation(type, count, viewCoach);
        }

        /// <summary>The bed voices, the recorded squeals and loco loops, once the rail recordings are in (web loadRail).</summary>
        private void SetUpRailVoices()
        {
            var r = bank.rail;
            bedsExt = r.rollExt.ToArray();
            bedsInt = r.rollInt.ToArray();
            foreach (var b in bedsExt) b.voice = Loop(b.name, b.clip, trainBus, 100);
            foreach (var b in bedsInt) b.voice = Loop(b.name, b.clip, trainBus, 100);
            if (r.squeal != null) flangeSample = Loop("squeal", r.squeal, trainBus, 110);
            if (r.brakeSqueal != null) brakeSqSample = Loop("brakeSqueal", r.brakeSqueal, trainBus, 110);
            if (r.locoIdle != null) locoIdle = Loop("locoIdle", r.locoIdle, locoBus, 90);
            if (r.locoBlower != null) locoBlower = Loop("locoBlower", r.locoBlower, locoBus, 90);
            if (r.locoCompressor != null) locoCompressor = Loop("locoCompressor", r.locoCompressor, locoBus, 110);
            // (synth fallbacks whose recording loaded simply stay asleep: web retireSynthFallbacks)
        }

        // ───────────────────────── one frame (web update)

        private void FrameUpdate()
        {
            var train = run.train;
            float v = (float)train.speedMpsD;
            float vk = v * 3.6f;
            float r01 = Mathf.Clamp01(v / SectionalMaxMps);
            int dir = train.direction == Direction.Reverse ? -1 : 1;
            double frontD = train.routeDistanceD;
            float front = (float)frontD;
            var consist = ConfigLoader.ConsistFor(G.settings.coachLivery);
            string ctype = consist != null && !string.IsNullOrEmpty(consist.type) ? consist.type : "lhb";
            int coaches = ConfigLoader.RakeCount(G.settings.coachLivery, G.settings);
            SetFormation(ctype, coaches, Train.RakeLayout.ViewCoachIndex(ctype, consist?.livery, coaches)); // the ears sit in the first passenger coach

            // ---- perspective & listener (route coordinates)
            var mode = rig != null ? rig.mode : CameraMode.Cab;
            bool icf = coachType == "icf";
            // web: cab | interior (AC sealed / ICF open) | everything else outside, the door view included
            pKey = mode == CameraMode.Cab ? PKey.Cab
                 : mode == CameraMode.Coach ? (icf ? PKey.InteriorOpen : PKey.InteriorAc)
                 : PKey.Exterior;
            var P = pKey == PKey.Cab ? PCab : pKey == PKey.InteriorAc ? PInteriorAc : pKey == PKey.InteriorOpen ? PInteriorOpen : PExterior;
            if (pKey == PKey.Cab) { L.s = front - 1.4f; L.lat = 0.4f; L.h = 2.2f; L.ext = false; }
            else if (pKey != PKey.Exterior)
            {
                ProjectListener(front, ref L);
                L.lat = 0.6f; L.h = 1.6f; L.ext = false;
            }
            else ProjectListener(front, ref L);

            // the rest of the train relative to the listener (outside views)
            var axles = sched.Axles;
            float rearOff = axles.Length > 0 ? (float)axles[axles.Length - 1].offset : 200f;
            float rear = front - rearOff;
            L.pLat = L.ext && run != null ? (float)run.PlayerOffsetAt(front) : 0f;
            float pLat = L.lat - L.pLat;
            float dTrain = L.ext ? Mathf.Sqrt(Sq(Mathf.Max(0f, Mathf.Max(L.s - front, rear - L.s))) + pLat * pLat) : 0f;
            float dLoco = L.ext ? Mathf.Sqrt(Sq(L.s - (front - 10f)) + pLat * pLat + Sq(L.h - 3f)) : 0f;
            float trainAtten = L.ext ? 1f / (1f + dTrain / 22f) : 1f;
            float locoAtten = L.ext ? 1f / (1f + dLoco / 14f) : 1f;

            // tunnel enclosure (web SimulationDriver: tunnelAt(front − 30), smoothed; halved for orbit/trackside)
            float inT = rd != null && TrackLayout.TunnelAt(rd, front - 30f) ? 1f : 0f;
            tunnelTrain += (inT - tunnelTrain) * Mathf.Min(1f, Mathf.Min(dt, 0.1f) * 3f);
            float encl = mode == CameraMode.Orbit || mode == CameraMode.Trackside || mode == CameraMode.Bird ? tunnelTrain * 0.5f : tunnelTrain;
            const float k = 0.12f;
            trainBus.Set(P.train * trainAtten * (1f + 0.85f * encl), L.ext ? P.trainLp / (1f + dTrain / 400f) : P.trainLp, k);
            locoBus.Set(P.loco * locoAtten, P.locoLp, k);
            ambBus.Set(P.amb * (1f - 0.88f * encl), P.ambLp, k);
            roofBus.Set(P.roof, 22000f, k);
            if (tap != null) tap.echoSend = 0.5f * encl;

            // ---- 1. rolling beds, crossfaded by speed (a bed silent for a while sleeps)
            float moving = AudioMath.Smoothstep(0.3f, 4f, v);
            bool onBridge = rd != null && TrackLayout.BridgeAt(rd, front - 40f);
            float bedLevel = MIX.rolling * moving * (0.35f + 0.65f * AudioMath.Smoothstep(0f, 30f, v)) * (onBridge ? 1.3f : 1f);
            bool interior = pKey == PKey.InteriorAc || pKey == PKey.InteriorOpen;
            var beds = interior && bedsInt.Length > 0 ? bedsInt : bedsExt;
            var other = beds == bedsInt ? bedsExt : bedsInt;
            for (int i = 0; i < other.Length; i++) other[i].voice.Fade(0f, 0.25f, now);
            if (beds.Length > 0)
            {
                BandWeights(beds, Mathf.Max(vk, 1f));
                for (int i = 0; i < beds.Length; i++)
                {
                    var b = beds[i];
                    float rate = Mathf.Clamp(Mathf.Sqrt(Mathf.Max(vk, 5f) / b.speed), 0.82f, 1.18f);
                    b.voice.Fade(bedLevel * bandW[i], 0.2f, now, rate);
                    b.voice.rateTarget = rate;
                    b.voice.rateTau = 0.3f;
                }
                synthRoll.Fade(0f, 0.3f, now);
            }
            else
            {
                synthRoll.Fade(bedLevel * 0.9f, 0.2f, now, 0.7f + 0.5f * r01);
                synthRoll.ownLp = 160f + 9f * vk;
                synthRoll.rateTarget = 0.7f + 0.5f * r01;
            }

            // ---- 2. joint impacts
            ScheduleJoints(frontD, v, dir);

            // ---- 3. squeals
            float curv = Mathf.Abs(route.CurvatureAt(front - 60f));
            float curveR = curv > 0f ? 1f / curv : float.PositiveInfinity;
            bool onTurnout = OnTurnout(front);
            float flange = MIX.squeal * (curveR < 1700f ? AudioMath.Smoothstep(3f, 8f, v) * (1f - AudioMath.Smoothstep(18f, 28f, v)) * 0.6f : 0f)
                         + (onTurnout ? MIX.squeal * AudioMath.Smoothstep(1.5f, 4f, v) * (1f - AudioMath.Smoothstep(9f, 14f, v)) : 0f);
            SetSqueal(flangeSample, flangeSynth, flange);
            float bc = (float)train.bcD;
            bool stopping = bc > 0.6f && v > 0.05f && v < 3.2f;
            SetSqueal(brakeSqSample, brakeSqSynth, stopping ? MIX.brakeSqueal * (1f - v / 3.2f) * AudioMath.Smoothstep(0.05f, 0.4f, v) : 0f);
            if (stopping) stopClunkArmed = true;
            if (stopClunkArmed && v == 0f)
            {
                // the final stop: couplers settle with a soft clunk down the train
                stopClunkArmed = false;
                for (int i = 0; i < 4; i++)
                    jointPool.Play(synthFrog[Random.Range(0, synthFrog.Length)], 0.18f / (i + 1), trainBus, now, now + i * 0.11, 0.6f);
                CountEvent("stopClunk");
            }

            // ---- 4. loco machinery
            float te = Mathf.Abs((float)train.teActualD) / 322f;
            locoSynth.humTarget = MIX.hum * (locoIdle != null ? 0.3f : 1f);
            locoSynth.humTau = 0.4f;
            if (locoIdle != null) locoIdle.Fade(0.5f, 0.4f, now);
            float blowerLevel = MIX.blower * (0.55f + 0.45f * AudioMath.Smoothstep(0f, 0.4f, te));
            if (locoBlower != null) { locoBlower.Fade(blowerLevel * 1.6f, 0.8f, now); blowerSynth.Fade(0f, 0.5f, now); }
            else blowerSynth.Fade(blowerLevel, 0.8f, now);
            // compressor runs ~25 s in every 90 s (main reservoir topping up)
            float comp = (now % 90.0) < 25.0 ? 1f : 0f;
            if (locoCompressor != null) { locoCompressor.Fade(comp * MIX.compressor * 2f, 0.6f, now); compressorSynth.Fade(0f, 0.6f, now); }
            else compressorSynth.Fade(comp * MIX.compressor * 0.5f, 0.6f, now);
            // converter "song": discrete pulse-mode jumps, glide within a mode
            tone = RailAcoustics.InverterTone(v);
            locoSynth.invTarget = MIX.inverter * AudioMath.Smoothstep(0.02f, 0.25f, te) * (1f - AudioMath.Smoothstep(30f, 40f, v) * 0.6f);
            locoSynth.invTau = 0.08f;
            locoSynth.SetTone(tone.freq, Mathf.Max(30f, tone.freq - 2f * tone.motorHz), tone.freq + 2f * tone.motorHz, tone.pulses != pulses);
            pulses = tone.pulses;

            // brake hiss while the A9 handle moves; "pssh" on release
            float brake = (float)train.brakeHandleD;
            // "moving" holds for 0.15 s: the handle moves once per physics step, and a frame can fall between steps
            if (Mathf.Abs(brake - lastBrake) > 1e-4f) brakeMovingUntil = now + 0.15;
            bool brakeMoving = now < brakeMovingUntil;
            bool releasing = brake < lastBrake - 1e-4f;
            var rel = Clip("brakeRelease");
            if (releasing && rel != null && now - lastReleaseSound > 4)
            {
                OneShot(rel, MIX.brakeRelease, locoBus);
                lastReleaseSound = now;
            }
            if (brakeMoving && !brakeWasMoving) PlayClick("handle");
            brakeWasMoving = brakeMoving;
            lastBrake = brake;
            hiss.Fade(brakeMoving ? MIX.brakeHiss : 0f, brakeMoving ? 0.05f : 0.3f, now);
            // TE/BE lever detent clicks every 10 %
            int notch = Mathf.RoundToInt((float)train.leverD * 10f);
            if (notch != lastLever && pKey == PKey.Cab) PlayClick("lever");
            lastLever = notch;

            // wind past the train
            if (amb.TryGetValue("wind", out var wind)) wind.Fade(MIX.wind * P.wind * Mathf.Pow(AudioMath.Smoothstep(4f, 34f, v), 1.6f), 0.3f, now);

            // ---- 5. world ambience
            WorldUpdate(v, dir, frontD, encl, P);
        }

        private static float Sq(float x) => x * x;

        private double[] bandSpeeds = new double[0], bandWd = new double[0];

        /// <summary>web bandWeights (RailAcoustics.BandWeights), into bandW without allocating.</summary>
        private void BandWeights(Bed[] beds, float kmh)
        {
            if (bandSpeeds.Length != beds.Length)
            {
                bandSpeeds = new double[beds.Length];
                bandWd = new double[beds.Length];
                bandW = new float[beds.Length];
            }
            for (int i = 0; i < beds.Length; i++) bandSpeeds[i] = beds[i].speed;
            RailAcoustics.BandWeights(bandSpeeds, kmh, bandWd);
            for (int i = 0; i < beds.Length; i++) bandW[i] = (float)bandWd[i];
        }

        /// <summary>web setSqueal: the recording when loaded (its synth stays asleep), else the synth.</summary>
        private void SetSqueal(LoopVoice sample, LoopVoice synth, float level)
        {
            if (sample != null) { sample.Fade(level * 2.2f, 0.15f, now); synth.Fade(0f, 0.1f, now); }
            else synth.Fade(level * 0.25f, 0.15f, now);
        }

        /// <summary>web onTurnout: is the front between 5 m short of a heel/frog and 250 m past it?</summary>
        private bool OnTurnout(float front)
        {
            var T = turnoutS;
            int i = Mathf.Min(turnoutCursor, T.Length);
            while (i < T.Length && !(front - T[i] < 250f)) i++;
            while (i > 0 && front - T[i - 1] < 250f) i--;
            turnoutCursor = i;
            return i < T.Length && front - T[i] > -5f;
        }

        // ───────────────────────── joints (web scheduleJoints)

        private void ScheduleJoints(double frontD, float v, int dir)
        {
            impacts.Clear();
            sched.Schedule(frontD, v, dir, Lookahead, impacts);
            if (impacts.Count == 0) return;
            var r = bank.rail;
            bool interior = pKey == PKey.InteriorAc || pKey == PKey.InteriorOpen;
            var list = interior && r.jointInt.Count > 0 ? r.jointInt : r.jointExt.Count > 0 ? r.jointExt : null;
            for (int n = 0; n < impacts.Count; n++)
            {
                var im = impacts[n];
                var j = im.joint;
                if (im.axleInfo.vehicle == 0 && im.axleInfo.bogie == 0 && im.axleInfo.axle == 0)
                    JointPassed?.Invoke((float)im.t, j.kind == "heel" || j.kind == "frog");
                bool loco = im.axleInfo.IsLoco;
                // listener distance at the moment of impact
                float along = (float)j.s - L.s;
                float g = (float)RailAcoustics.JointGain(MIX, j.kind, loco, v, along, L.lat - L.pLat, L.h);
                if (g < RailAcoustics.MinJointGain) continue;
                float d = Mathf.Sqrt(along * along + Sq(L.lat - L.pLat) + L.h * L.h);
                double delay = L.ext ? d / SpeedOfSound : 0;
                bool frog = j.kind == "frog";
                AudioClip clip;
                if (frog) clip = r.turnout.Count > 0 ? r.turnout[Random.Range(0, r.turnout.Count)] : synthFrog[Random.Range(0, synthFrog.Length)];
                else clip = list != null ? list[Random.Range(0, list.Count)] : synthJoints[Random.Range(0, synthJoints.Length)];
                // loco axles are heavier (20.5 t vs ~13 t); the turnout recording is a tram, so lower it
                float rate = (loco ? 0.9f : 1f) * (frog && r.turnout.Count > 0 ? 0.85f : 1f) * (0.94f + Random.value * 0.1f);
                float pan = L.ext ? PanFor((float)j.s) : 0f;
                if (jointPool.Play(clip, g, trainBus, now, now + im.t + delay, rate, pan, 0f, steal: true) != null) JointsScheduled++;
                else JointsSkipped++; // every joint voice busy (web MAX_VOICES)
            }
        }

        // ───────────────────────── listener (web projectListener / nearestLineS / panFor)

        private double lisS = double.NaN;
        private float lisAround, lisCx, lisCz;
        private int lisFrame = -10, lisN;
        private RailAcoustics.LineSampler lineSampler; // cached per route (no per-frame delegate)

        /// <summary>web projectListener: the camera's route distance (RailAcoustics.NearestLineS: local search from
        /// last frame's answer while the camera moves little, the full one every 32nd frame), lateral offset and height.</summary>
        private void ProjectListener(float front, ref Listener o)
        {
            o.ext = true;
            if (route == null || camT == null)
            {
                o.s = front - 40f; o.lat = 12f; o.h = 3f;
                return;
            }
            if (lineSampler == null) lineSampler = RailAcoustics.SamplerFor(route);
            var pos = camT.position;
            float cx = pos.x, cz = -pos.z; // Unity → web route coordinates (RouteSpace: z = −web z)
            float around = front;
            bool local = !double.IsNaN(lisS) && lisFrame == frame - 1 && Mathf.Abs(around - lisAround) <= 50f
                         && Mathf.Sqrt(Sq(cx - lisCx) + Sq(cz - lisCz)) <= 50f && ++lisN % 32 != 0;
            double best = local ? RailAcoustics.NearestLineS(lineSampler, cx, cz, around, lisS)
                                : RailAcoustics.NearestLineS(lineSampler, cx, cz, around);
            lisS = best; lisAround = around; lisCx = cx; lisCz = cz; lisFrame = frame;
            var p = route.Sample((float)best);
            o.s = (float)best;
            o.lat = (cx - p.x) * p.lx + (cz - p.z) * p.lz;
            o.h = pos.y - (p.y + RailTop);
        }

        /// <summary>−1 (left) … +1 (right) for a point on the line, as heard by the camera.</summary>
        private float PanFor(float s)
        {
            if (camT == null) return 0f;
            var p = route.Sample(s);
            var pos = camT.position;
            var right = camT.right; // Unity; web x = x, web z = −z
            float dx = p.x - pos.x, dz = p.z - (-pos.z);
            float dist = Mathf.Sqrt(dx * dx + dz * dz);
            if (dist < 1e-3f) return 0f;
            return Mathf.Clamp((dx * right.x + dz * -right.z) / dist * 0.85f, -0.85f, 0.85f);
        }

        // ───────────────────────── horn (web hornStart / hornStop / syncHorn / hornRecording)

        /// <summary>The horn the player should hear: the chosen one if listed, else the first player horn.</summary>
        private string WantedHornId()
        {
            string choice = G != null ? G.settings.horn : null;
            if (string.IsNullOrEmpty(choice) || choice == "auto") choice = null; // web LOCOMOTIVES[x].horn is null for every loco
            if (choice != null && bank.FindHorn(choice) != null) return choice;
            var first = FirstPlayerHorn();
            return first != null ? first.id : null;
        }

        private LoadedHorn FirstPlayerHorn()
        {
            foreach (var h in bank.horns) if (!h.Distant) return h;
            return null;
        }

        /// <summary>Load the wanted horn when the choice changes (web syncHorn).</summary>
        private void SyncHorn()
        {
            if (!bank.hornIndexLoaded) return;
            string id = WantedHornId();
            if (id == hornSyncedId) return;
            hornSyncedId = id;
            var e = bank.FindHorn(id);
            if (e != null) StartCoroutine(bank.LoadHorn(e));
        }

        /// <summary>web hornRecording: the wanted horn; while a new pick loads, the one in use; else any player horn.</summary>
        private LoadedHorn HornRecording()
        {
            var wanted = bank.FindHorn(WantedHornId());
            if (wanted != null && wanted.clip != null) return lastHorn = wanted;
            if (lastHorn != null) return lastHorn;
            foreach (var h in bank.horns) if (!h.Distant && h.clip != null) return h;
            return null;
        }

        private HornPcm fallbackHornPcm, onboardPcm;

        private void UpdateHorn(bool held)
        {
            SyncHorn();
            if (held == hornOn) return;
            hornOn = held;
            if (held) HornStart();
            else HornStop();
            CountEvent("horn", held ? "on" : "off");
        }

        private void HornStart()
        {
            HornStop();
            hornOnMaster = false;
            if (!hornSrc.src.isPlaying) hornSrc.src.Play();
            // inside the coach: the real recording of a loco horn heard from a coach (web: loop 1.2 s … end − 1 s, master)
            var onboard = bank.rail.hornOnboard;
            if ((pKey == PKey.InteriorAc || pKey == PKey.InteriorOpen) && onboard != null)
            {
                float ls = Mathf.Min(1.2f, onboard.length * 0.2f), le = Mathf.Max(1.7f, onboard.length - 1.0f);
                if (onboardPcm == null) onboardPcm = HornPcm.From(onboard, ls, le, 0f);
                hornOnMaster = true;
                if (onboardPcm != null) { hornPlayer.StartHorn(onboardPcm, MIX.horn * 1.4f); return; }
                // imported compressed: loop it with scheduled sources instead
                clipHorn.SetBus(masterBus);
                clipHorn.Start(onboard, MIX.horn * 1.4f, ls, le, now);
                return;
            }
            var h = HornRecording();
            if (h != null && h.pcm != null)
            {
                hornPlayer.StartHorn(h.pcm, MIX.horn * h.gain);
                return;
            }
            if (h != null && h.clip != null)
            {
                clipHorn.SetBus(locoBus);
                clipHorn.Start(h.clip, MIX.horn * h.gain, h.loopStart, h.loopEnd > h.loopStart ? h.loopEnd : h.clip.length * 0.7, now);
                return;
            }
            // the original recording (no measured release: it simply fades out)
            var orig = Clip("horn");
            if (orig != null)
            {
                if (fallbackHornPcm == null) fallbackHornPcm = HornPcm.From(orig, 1.5f, 6.8f, 0f); // web HORN.loopStart/loopEnd
                if (fallbackHornPcm != null) { hornPlayer.StartHorn(fallbackHornPcm, MIX.horn); return; }
                clipHorn.SetBus(locoBus);
                clipHorn.Start(orig, MIX.horn, 1.5, 6.8, now);
                return;
            }
            // no recording at all: the synthesized three-chime horn
            hornSynthOn = true;
            hornSynthVoice.Fade(MIX.hornSynth, 0.03f, now);
        }

        private void HornStop()
        {
            hornPlayer.StopHorn();
            if (hornSynthOn) { hornSynthVoice.Fade(0f, 0.12f, now); hornSynthOn = false; }
            clipHorn.Release(now);
        }
    }
}
