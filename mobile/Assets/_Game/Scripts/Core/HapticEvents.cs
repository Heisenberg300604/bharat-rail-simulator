// HapticEvents — WHEN the driving events of mobile/CLAUDE.md §6.4 vibrate (HapticFeedback decides how).
// Mobile-only: the web game has no vibration, so nothing here touches the simulation; it only reads the run.
//
//   run event / state (RunLoop)                       pattern            fired
//   ─────────────────────────────────────────────────  ─────────────────  ──────────────────────────────────────────
//   "spad"                                             SPAD               on the event
//   "emergency" (kavach / spad / vcd …, not "driver")  EmergencyBrake     on the event (the HUD's EMG already buzzes)
//   "kavach" intervene, then state Service/Full/Emerg  KavachBrake        on the event, then every 1.1 s while braking
//   "kavach" warn, journey overspeed (> limit + 1)     Overspeed          on the edge, then every 2.5 s while over
//   train.slipping                                     WheelSlip          on the edge, then every 0.9 s while slipping
//   "journey" arrived (stopped in the zone)            StationStop        on the event
//   horn (HornReader.on rising edge)                   HornPress          on the press
//   AudioEngine.JointPassed (cab axle, joint)          RailJoint          at the impact time, ≥ 0.3 s apart
//   AudioEngine.JointPassed (cab axle, heel/frog)      Turnout            at the impact time
//
// Joints and turnouts only while the camera is on the train (cab, coach, door, last coach). The HUD already ticks
// lever detents / buttons / its own EMG and the run card's success, so those are not repeated here.
// Events are read in FixedUpdate after SimulationDriver (each step's run.events, as AudioEngine does); states in
// Update. Created by itself in the Driving scene (RuntimeInitializeOnLoadMethod + sceneLoaded, like DrivingHUD).
//
// -haptictest: log every pattern (HapticFeedback.Log), and during an -autodrive run force one of each event at
// fixed times after the drive starts (a SPAD, a Kavach intervention + braking, overspeed, wheel slip, an emergency)
// through the same handlers — the simulation is not touched. A summary of plays/drops is logged every 10 s.

using BharatRailSim.Cameras;
using BharatRailSim.Simulation;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace BharatRailSim.Core
{
    [DefaultExecutionOrder(110)] // after SimulationDriver (0) and AudioEngine (100): FixedUpdate sees each step's events
    public sealed class HapticEvents : MonoBehaviour
    {
        private const float KavachRepeat = 1.1f, OverspeedRepeat = 2.5f, SlipRepeat = 0.9f, JointGap = 0.3f;

        private RunState run;
        private int lastSeenStep = -1;
        private CameraRig rig;
        private float nextFind;

        // state edges
        private bool kavachBraking, overspeed, slipping, hornOn;
        private double lastOverspeedSeconds;
        private float nextKavach, nextOverspeed, nextSlip, lastOverAt = -100f;
        private const float OverHold = 1.5f;

        // joints: a tiny ring of impacts due (seconds, unscaled time), filled from AudioEngine.JointPassed
        private readonly float[] jointAt = new float[4];
        private readonly bool[] jointTurnout = new bool[4];
        private int jointCount;
        private float lastJoint = -100f;

        // -haptictest
        private bool test;
        private float testStart = -1f, nextSummary;
        private bool forceSlip, forceOverspeed, forceKavach;
        private int forceStage;

        // ───────────────────────── auto-create

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void InstallAutoCreate()
        {
            SceneManager.sceneLoaded -= OnSceneLoaded;
            SceneManager.sceneLoaded += OnSceneLoaded;
            if (SceneManager.GetActiveScene().name == "Driving") Ensure();
        }

        private static void OnSceneLoaded(Scene scene, LoadSceneMode mode)
        {
            if (scene.name == "Driving") Ensure();
        }

        private static void Ensure()
        {
            if (FindAnyObjectByType<HapticEvents>() == null) new GameObject("HapticEvents").AddComponent<HapticEvents>();
        }

        private void OnEnable()
        {
            AudioEngine.JointPassed += OnJoint;
            test = System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-haptictest") >= 0;
            if (test) HapticFeedback.Log = true;
        }

        private void OnDisable() => AudioEngine.JointPassed -= OnJoint;

        // ───────────────────────── helpers

        private bool Driving(out GameState st)
        {
            var gm = GameManager.Instance;
            st = gm != null ? gm.State : null;
            return st != null && st.screen == GameScreen.Driving && st.run != null && !st.run.completed && st.run.train != null;
        }

        private bool CameraOnTrain
        {
            get
            {
                if (rig == null)
                {
                    if (Time.unscaledTime < nextFind) return true; // cab until the rig is found
                    nextFind = Time.unscaledTime + 1f;
                    rig = FindAnyObjectByType<CameraRig>();
                    if (rig == null) return true;
                }
                var m = rig.mode;
                return m == CameraMode.Cab || m == CameraMode.Coach || m == CameraMode.Door || m == CameraMode.LastCoach;
            }
        }

        private static void Fire(HapticPattern p, string reason) => HapticFeedback.Play(p, reason);

        // ───────────────────────── events of each physics step

        private void FixedUpdate()
        {
            if (!Driving(out var st)) return;
            if (st.run != run) ResetRun(st.run);
            if (run.step == lastSeenStep) return;
            lastSeenStep = run.step;
            var evs = run.events;
            for (int i = 0; i < evs.Count; i++) OnRunEvent(evs[i].kind, evs[i].name);
        }

        private void OnRunEvent(string kind, string name)
        {
            switch (kind)
            {
                case "spad":
                    Fire(HapticPattern.SPAD, "spad");
                    break;
                case "emergency":
                    if (name != "driver") Fire(HapticPattern.EmergencyBrake, name == "kavach" ? "emergency:kavach" : name == "spad" ? "emergency:spad" : "emergency:other");
                    break;
                case "kavach":
                    if (name == "intervene") { Fire(HapticPattern.KavachBrake, "kavach:intervene"); kavachBraking = true; nextKavach = Time.unscaledTime + KavachRepeat; }
                    else if (name == "warn") { Fire(HapticPattern.Overspeed, "kavach:warn"); nextOverspeed = Time.unscaledTime + OverspeedRepeat; }
                    break;
                case "journey":
                    if (name == "arrived") Fire(HapticPattern.StationStop, "journey:arrived");
                    break;
            }
        }

        private void ResetRun(RunState r)
        {
            run = r;
            lastSeenStep = -1;
            kavachBraking = overspeed = slipping = hornOn = false;
            lastOverAt = -100f;
            lastOverspeedSeconds = r.journey != null ? r.journey.overspeedSeconds : 0;
            jointCount = 0;
        }

        // ───────────────────────── states, joints

        private void Update()
        {
            if (!Driving(out var st)) { jointCount = 0; return; }
            if (st.run != run) ResetRun(st.run);
            float now = Time.unscaledTime;
            if (test) SelfTest(now);

            // Kavach braking: a rumble every KavachRepeat while it holds the brakes
            var k = run.kavachActive ? run.kavach : null;
            bool kb = forceKavach || (k != null && (k.state == KavachState.Service || k.state == KavachState.Full || k.state == KavachState.Emergency));
            if (kb && (!kavachBraking || now >= nextKavach)) { Fire(HapticPattern.KavachBrake, kavachBraking ? "kavach:braking" : "kavach:brake-start"); nextKavach = now + KavachRepeat; }
            kavachBraking = kb;

            // overspeed: the journey's own overspeed clock (> limit + 1 km/h) is running
            double os = run.journey != null ? run.journey.overspeedSeconds : 0;
            // (with 1.5 s of hold: hovering at the limit flickers the clock on and off, which must not restart the pulse)
            if (forceOverspeed || os > lastOverspeedSeconds) lastOverAt = now;
            lastOverspeedSeconds = os;
            bool over = now - lastOverAt < OverHold;
            if (over && !kb && (!overspeed || now >= nextOverspeed)) { Fire(HapticPattern.Overspeed, overspeed ? "overspeed:pulse" : "overspeed:start"); nextOverspeed = now + OverspeedRepeat; }
            overspeed = over;

            // wheel slip (adhesion model)
            bool sl = forceSlip || run.train.slipping;
            if (sl && (!slipping || now >= nextSlip)) { Fire(HapticPattern.WheelSlip, slipping ? "slip:repeat" : "slip:start"); nextSlip = now + SlipRepeat; }
            slipping = sl;

            // horn press
            bool h = run.horn != null && run.horn.on;
            if (h && !hornOn) Fire(HapticPattern.HornPress, "horn");
            hornOn = h;

            // joints due now
            for (int i = 0; i < jointCount;)
            {
                if (now < jointAt[i]) { i++; continue; }
                bool turnout = jointTurnout[i];
                jointCount--;
                jointAt[i] = jointAt[jointCount];
                jointTurnout[i] = jointTurnout[jointCount];
                if (turnout) { Fire(HapticPattern.Turnout, "turnout"); lastJoint = now; }
                else if (now - lastJoint >= JointGap) { Fire(HapticPattern.RailJoint, "joint"); lastJoint = now; }
            }
        }

        private void OnJoint(float seconds, bool turnout)
        {
            if (!CameraOnTrain || !HapticFeedback.Wanted) return;
            if (jointCount == jointAt.Length) return; // full: at most four impacts pending
            jointAt[jointCount] = Time.unscaledTime + seconds;
            jointTurnout[jointCount] = turnout;
            jointCount++;
        }

        // ───────────────────────── -haptictest

        private void SelfTest(float now)
        {
            // the drive starts once the train first moves (the -autodrive self-test releases the brakes first)
            if (testStart < 0f)
            {
                if (run.train.speedMpsD < 0.5) return;
                testStart = now;
                nextSummary = now + 10f;
                Debug.Log($"[Haptics] test: train moving at t={now:0.00}; forced events from +20 s");
            }
            float t = now - testStart;
            if (now >= nextSummary)
            {
                nextSummary = now + 10f;
                var sb = new System.Text.StringBuilder("[Haptics] summary t=").Append(now.ToString("0.0")).Append(':');
                for (int p = 0; p <= (int)HapticPattern.UiTick; p++)
                    sb.Append(' ').Append((HapticPattern)p).Append(' ').Append(HapticFeedback.Played[p]).Append('/').Append(HapticFeedback.Dropped[p]);
                Debug.Log(sb.Append(" (played/dropped)").ToString());
            }
            // a scripted sequence of the events an -autodrive run never meets on its own
            if (forceStage == 0 && t >= 20f) { forceStage++; Debug.Log("[Haptics] test: force SPAD + emergency"); OnRunEvent("spad", "S1"); OnRunEvent("emergency", "spad"); }
            else if (forceStage == 1 && t >= 24f) { forceStage++; Debug.Log("[Haptics] test: force Kavach intervene + 4 s braking"); OnRunEvent("kavach", "intervene"); forceKavach = true; }
            else if (forceStage == 2 && t >= 28f) { forceStage++; forceKavach = false; Debug.Log("[Haptics] test: force overspeed 6 s"); forceOverspeed = true; }
            else if (forceStage == 3 && t >= 34f) { forceStage++; forceOverspeed = false; Debug.Log("[Haptics] test: force wheel slip 3 s"); forceSlip = true; }
            else if (forceStage == 4 && t >= 37f) { forceStage++; forceSlip = false; Debug.Log("[Haptics] test: force emergency (vcd)"); OnRunEvent("emergency", "vcd"); }
            else if (forceStage == 5 && t >= 39f) { forceStage++; Debug.Log("[Haptics] test: force station stop (arrived)"); OnRunEvent("journey", "arrived"); }
            else if (forceStage == 6 && t >= 41f) { forceStage++; Debug.Log("[Haptics] test: forced sequence done"); }
        }
    }
}
