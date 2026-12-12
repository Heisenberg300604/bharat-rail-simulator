// HudSelfTest — headless checks of the driving HUD for desktop/dev builds (never active without these args):
//
//   -hudshot <dir>      render the HUD panel into a texture and save, composited over the main camera:
//                       <dir>/hud.png, then hud-camsheet.png (camera sheet open) and hud-pause.png (pause sheet).
//                       Batch-mode players draw nothing to the screen, so ScreenCapture cannot see UI Toolkit;
//                       the panel is given a target texture instead (size = -screen-width x -screen-height).
//   -hudshot-at <s>     seconds after the drive starts to take hud.png (default 12)
//   -hudsafe l t r b    pretend the screen has these safe-area insets in pixels (a punch-hole / notch)
//   -hudtest            drive the train through the HUD's own controls (A9 detents, power target, reverser)
//                       and log the input flags, lever, brake and speed once a second
//                       then drags the A9 handle part-way past Service (must NOT trip) and right to the bottom
//                       (must trip the emergency brake), saving hud-toast.png and hud-emergency.png
//   -huddifficulty <id> / -hudkavach <auto|on|off> / -hudhand <right|left>   settings for this run only
//   -uishot <dir>       the touch screens, composited the same way: ui-trainee.png (combined lever), ui-pause.png,
//                       ui-controls.png (controls help), ui-credits.png (about/credits), ui-settings-<tab>.png (every tab, in-run), ui-settings-picker.png
//                       (horn list), ui-confirm.png (restart question), ui-runcard.png (sample trip run) and
//                       ui-runcard-failed.png; then checks the trainee lever's input flags and the Back stack
//                       ([UiTest] lines in the log)
//   -camtest <dir>      cameras (P7): drives off with the HUD's own levers, then cam-chase.png, the drone taking off
//                       from the chase view, Fly along a scripted stick (forward, strafe right + climb, FAST) with
//                       drone-fly.png, Watch the train, Hover (drone-hover.png), Follow (drone-follow.png), the camera
//                       sheet (cam-sheet.png), photo mode (photo-bar.png, orbit + zoom + stick, evening, lens 35°:
//                       photo-evening.png, Take photo (the PNG is checked), photo-hidden.png), back to driving and the
//                       pause menu (cam-pause.png); [CamTest] lines log every drone position. Quits at the end.
//   -hudquit            quit after the shots / test (when no -autodrive does it)

using System;
using System.Collections;
using System.Globalization;
using System.IO;
using BharatRailSim.Core;
using UnityEngine;
using UnityEngine.UIElements;
using Direction = BharatRailSim.Simulation.Direction;

namespace BharatRailSim.UI.Hud
{
    public class HudSelfTest : MonoBehaviour
    {
        private static RenderTexture panelTexture;
        private static Rect? safeOverride;

        public static bool HasArg(string name) => Array.IndexOf(Environment.GetCommandLineArgs(), name) >= 0;

        public static string Arg(string name, int offset = 1)
        {
            var args = Environment.GetCommandLineArgs();
            int i = Array.IndexOf(args, name);
            return i >= 0 && i + offset < args.Length ? args[i + offset] : null;
        }

        private static float ArgF(string name, float fallback, int offset = 1)
        {
            var s = Arg(name, offset);
            return s != null && float.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : fallback;
        }

        /// <summary>Boot scene loaded: apply -huddifficulty / -hudkavach to this run's settings (not saved).</summary>
        public static void ApplySettingArgs()
        {
            var gm = GameManager.Instance;
            if (gm == null) return;
            var d = Arg("-huddifficulty");
            if (d != null) gm.State.settings.difficulty = d;
            var k = Arg("-hudkavach");
            if (k != null) gm.State.settings.kavach = k;
            var hand = Arg("-hudhand");
            if (hand != null) gm.State.settings.controls = hand;
        }

        /// <summary>Called by DrivingHUD while it builds: sets up the shot texture and the test runner when asked.</summary>
        public static void Attach(DrivingHUD hud, PanelSettings ps)
        {
            bool shot = HasArg("-hudshot") || HasArg("-uishot") || HasArg("-camtest"), test = HasArg("-hudtest");
            if (!shot && !test) return;
            if (shot)
            {
                int w = Mathf.RoundToInt(ArgF("-screen-width", Screen.width));
                int h = Mathf.RoundToInt(ArgF("-screen-height", Screen.height));
                if (panelTexture == null || panelTexture.width != w || panelTexture.height != h)
                {
                    panelTexture = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32) { name = "HudShotPanel" };
                    panelTexture.Create();
                }
                ps.targetTexture = panelTexture;
                ps.clearColor = true;
                ps.colorClearValue = new Color(0f, 0f, 0f, 0f);
                if (HasArg("-hudsafe"))
                {
                    float l = ArgF("-hudsafe", 0f, 1), t = ArgF("-hudsafe", 0f, 2), r = ArgF("-hudsafe", 0f, 3), b = ArgF("-hudsafe", 0f, 4);
                    safeOverride = new Rect(l, b, w - l - r, h - t - b);
                }
            }
            hud.gameObject.AddComponent<HudSelfTest>().hud = hud;
        }

        /// <summary>The shot's screen size and safe area, when the panel renders into the shot texture.</summary>
        public static bool ScreenOverride(out int w, out int h, out Rect safe)
        {
            w = h = 0;
            safe = default;
            if (panelTexture == null) return false;
            w = panelTexture.width;
            h = panelTexture.height;
            safe = safeOverride ?? new Rect(0, 0, w, h);
            return true;
        }

        private DrivingHUD hud;

        private IEnumerator Start()
        {
            var gm = GameManager.Instance;
            while (gm == null || gm.State.screen != GameScreen.Driving || gm.State.train == null)
            {
                yield return null;
                gm = GameManager.Instance;
            }
            float t0 = Time.time;
            if (HasArg("-hudtest")) StartCoroutine(DriveTest(gm));

            string dir = Arg("-hudshot");
            if (dir != null)
            {
                Directory.CreateDirectory(dir);
                float at = ArgF("-hudshot-at", 12f);
                while (Time.time - t0 < at) yield return null;
                yield return Shot(Path.Combine(dir, "hud.png"));
                hud.ShowCameraSheet(true);
                for (int i = 0; i < 5; i++) yield return null;
                yield return Shot(Path.Combine(dir, "hud-camsheet.png"));
                hud.ShowCameraSheet(false);
                hud.forcePauseSheet = true;
                for (int i = 0; i < 5; i++) yield return null;
                yield return Shot(Path.Combine(dir, "hud-pause.png"));
                hud.forcePauseSheet = false;
            }
            string ui = Arg("-uishot");
            if (ui != null)
            {
                Directory.CreateDirectory(ui);
                float at = ArgF("-hudshot-at", 8f);
                while (Time.time - t0 < at) yield return null;
                while (testRunning) yield return null; // after the drive test (it uses the levers)
                yield return UiShots(gm, ui);
            }
            string cam = Arg("-camtest");
            if (cam != null)
            {
                Directory.CreateDirectory(cam);
                while (testRunning) yield return null;
                yield return CamTest(gm, cam);
                Application.Quit();
                yield break;
            }
            while (testRunning) yield return null;
            if (HasArg("-hudquit")) Application.Quit();
        }

        private bool testRunning;

        /// <summary>Drive with the HUD's own controls; the HUD turns them into GameState.input as it would for a finger.</summary>
        private IEnumerator DriveTest(GameManager gm)
        {
            testRunning = true;
            DrivingHUD.InputEnabled = true;
            var st = gm.State;
            float t0 = Time.time, nextLog = 0f;
            int stage = -1;
            while (Time.time - t0 < 26f)
            {
                float t = Time.time - t0;
                int s = t < 0.5f ? 0 : t < 9f ? 1 : t < 15f ? 2 : t < 19f ? 3 : t < 21f ? 4 : 5;
                if (s != stage)
                {
                    stage = s;
                    switch (s)
                    {
                        case 1: hud.brake.SetDetent(A9Detent.Release); break;                     // charge the brake pipe
                        case 2: hud.brake.SetDetent(A9Detent.Lap); hud.power.SetTarget(0.6f); break; // notch up to 60 %
                        case 3: hud.power.SetTarget(-0.3f); break;                                   // 30 % regen
                        case 4: hud.brake.SetDetent(A9Detent.Service); hud.power.SetTarget(0f); break;
                        case 5: Press(hud, "N"); break;                                              // reverser while moving: refused
                    }
                    Debug.Log($"[HudTest] stage {s} at {t:0.0}s");
                }
                if (t >= nextLog)
                {
                    nextLog += 1f;
                    var tr = st.train;
                    var inp = st.input;
                    Debug.Log($"[HudTest] t={t:0.0} target={hud.power.Target:0.00} lever={tr.lever:0.000} A9={hud.brake.Detent} " +
                              $"handle={tr.brakeHandle:0.00} bp={tr.bp:0.00} bc={tr.bc:0.00} speed={tr.speedMps * 3.6f:0.0} dir={tr.direction} " +
                              $"in: up={inp.leverUp} down={inp.leverDown} apply={inp.brakeApply} release={inp.brakeRelease}");
                }
                yield return null;
            }
            string dir = Arg("-hudshot");
            if (dir != null) yield return Shot(Path.Combine(dir, "hud-toast.png"));

            LogLayoutChecks(hud);

            // pointer path: a synthetic mouse drag on the power lever must move its target
            float before = hud.power.Target;
            bool dragged = SimulateDrag(hud.power, -60f);
            Debug.Log($"[HudTest] synthetic drag sent={dragged} power target {before:0.00} -> {hud.power.Target:0.00}");
            hud.power.SetTarget(0f);

            // A9: from Lap, drag 55 % of the track down (past Service, short of the bottom): no emergency
            hud.brake.SetDetent(A9Detent.Lap);
            var tr2 = st.train;
            float len = hud.brake.Q(className: "lever__track").layout.height;
            SimulateDragFrom(hud.brake, 0f, len * 0.55f);
            yield return null; yield return null;
            Debug.Log($"[HudTest] A9 part drag -> {hud.brake.Detent} emergency={tr2.emergency} (expect Service, False)");
            // and right to the bottom: emergency
            hud.brake.SetDetent(A9Detent.Lap);
            SimulateDragFrom(hud.brake, 0f, len);
            for (int i = 0; i < 4; i++) yield return null;
            Debug.Log($"[HudTest] A9 full drag -> {hud.brake.Detent} emergency={tr2.emergency} (expect Emergency, True)");
            for (float w = 0f; w < 1.2f; w += Time.deltaTime) yield return null;
            if (dir != null) yield return Shot(Path.Combine(dir, "hud-emergency.png"));
            testRunning = false;
        }

        /// <summary>Sizes of the two control corners and IsOverControl's picking: true on every control, false
        /// on the strip and everywhere in the clear middle (28-80 % wide, 25-85 % tall, mirrored left-handed).</summary>
        private static void LogLayoutChecks(DrivingHUD hud)
        {
            var size = hud.document.rootVisualElement.layout.size;
            string Pct(Rect r) => $"x {r.xMin / size.x * 100f:0.0}-{r.xMax / size.x * 100f:0.0}% (w {r.width / size.x * 100f:0.0}%), " +
                                  $"y {r.yMin / size.y * 100f:0.0}-{r.yMax / size.y * 100f:0.0}% (h {r.height / size.y * 100f:0.0}%)";
            var levers = Rect.MinMaxRect(Mathf.Min(hud.power.worldBound.xMin, hud.brake.worldBound.xMin), hud.power.worldBound.yMin,
                                         Mathf.Max(hud.power.worldBound.xMax, hud.brake.worldBound.xMax), hud.power.worldBound.yMax);
            Debug.Log($"[HudTest] panel {size.x:0}x{size.y:0} units; right group {Pct(hud.rightGroup.worldBound)}; levers {Pct(levers)}; " +
                      $"left group {Pct(hud.leftGroup.worldBound)}");

            var controls = new (string, VisualElement)[]
            {
                ("power", hud.power), ("brake", hud.brake), ("horn", hud.hornButton), ("sand", hud.sandButton), ("vcd", hud.vcdButton),
                ("emg", hud.emgButton), ("F", hud.ReverserSegments[0]), ("N", hud.ReverserSegments[1]), ("R", hud.ReverserSegments[2]),
            };
            var sb = new System.Text.StringBuilder();
            bool allOn = true;
            foreach (var (name, e) in controls)
            {
                bool on = hud.IsOverPanelPoint(Centre(e));
                allOn &= on;
                sb.Append(name).Append('=').Append(on).Append(' ');
            }
            bool stripOff = !hud.IsOverPanelPoint(Centre(hud.strip));
            bool left = GameManager.Instance != null && GameManager.Instance.State.settings.controls == "left";
            int hits = 0, n = 0;
            string firstHit = "";
            for (float fx = 0.28f; fx <= 0.8001f; fx += 0.02f)
                for (float fy = 0.25f; fy <= 0.8501f; fy += 0.02f)
                {
                    float x = left ? 1f - fx : fx;
                    n++;
                    if (hud.IsOverPanelPoint(new Vector2(x * size.x, fy * size.y)))
                    {
                        if (hits == 0) firstHit = $" first at {x * 100f:0}%,{fy * 100f:0}%";
                        hits++;
                    }
                }
            Debug.Log($"[HudTest] over control: {sb}-> all {allOn}; strip {(stripOff ? "off" : "ON")}; clear middle: {hits}/{n} points on a control{firstHit}");
        }

        private IEnumerator Frames(int n)
        {
            for (int i = 0; i < n; i++) yield return null;
        }

        /// <summary>-uishot: every touch screen in turn, then the trainee lever and Back stack checks.</summary>
        private IEnumerator UiShots(GameManager gm, string dir)
        {
            var st = gm.State;
            // trainee HUD: the combined lever, part-way into power
            hud.forceCombined = true;
            yield return Frames(3);
            hud.combined.SetValue(0.55f);
            yield return Frames(30);
            yield return Shot(Path.Combine(dir, "ui-trainee.png"));
            yield return CombinedChecks(st);
            hud.combined.SetValue(0f);
            hud.forceCombined = false;
            yield return Frames(3);

            // pause menu, controls help, restart confirm
            hud.forcePauseSheet = true;
            yield return Frames(5);
            yield return Shot(Path.Combine(dir, "ui-pause.png"));
            var pm = hud.pauseMenu;
            pm.OpenHelp();
            yield return Frames(5);
            yield return Shot(Path.Combine(dir, "ui-controls.png"));
            pm.CloseHelp();
            pm.restartBtn.SimulateClick();
            yield return Frames(5);
            yield return Shot(Path.Combine(dir, "ui-confirm.png"));
            UiBack.Handle(); // Back = Cancel
            yield return Frames(2);
            Debug.Log($"[UiTest] restart confirm closed by Back: {hud.document.rootVisualElement.Q(className: "ui-dialog-layer") == null} (expect True)");

            // about / credits from the pause menu; Back closes it and the menu comes back
            pm.creditsBtn.SimulateClick();
            yield return Frames(5);
            yield return Shot(Path.Combine(dir, "ui-credits.png"));
            UiBack.Handle();
            yield return Frames(2);
            Debug.Log($"[UiTest] credits closed by Back {CreditsScreen.Current == null}, pause still open {pm.IsOpen} (expect True True)");

            // settings, every tab, then the horn picker
            pm.OpenSettings();
            yield return Frames(5);
            var set = SettingsScreen.Current;
            foreach (var tab in new[] { "run", "driving", "graphics", "sound", "game" })
            {
                set.SelectTab(tab);
                yield return Frames(4);
                yield return Shot(Path.Combine(dir, $"ui-settings-{tab}.png"));
            }
            set.SelectTab("sound");
            yield return Frames(2);
            var horn = hud.document.rootVisualElement.Q<UiButton>(className: "set-pick-btn");
            horn?.SimulateClick();
            yield return Frames(5);
            yield return Shot(Path.Combine(dir, "ui-settings-picker.png"));
            // Back closes the picker, then the settings window
            UiBack.Handle();
            yield return Frames(2);
            bool pickerGone = hud.document.rootVisualElement.Q(className: "set-picker") == null;
            UiBack.Handle();
            yield return Frames(2);
            Debug.Log($"[UiTest] Back: picker closed {pickerGone}, settings closed {SettingsScreen.Current == null}, pause still open {pm.IsOpen} (expect True True True)");
            hud.forcePauseSheet = false;
            yield return Frames(3);

            // run cards from sample stats (nothing is recorded)
            hud.ShowRunCard(RunCardData.Sample(true), st.run);
            yield return Frames(6);
            yield return Shot(Path.Combine(dir, "ui-runcard.png"));
            hud.HideRunCard();
            var failed = RunCardData.Sample(false);
            failed.failed = true;
            failed.reason = "Signal passed at danger (SPAD)";
            failed.spads = 1; failed.emergencies = 1;
            failed.result.score = 0;
            failed.record = null;
            hud.ShowRunCard(failed, st.run);
            yield return Frames(6);
            yield return Shot(Path.Combine(dir, "ui-runcard-failed.png"));
            hud.HideRunCard();
            yield return Frames(2);

            // Back with nothing open pauses for real; Back again resumes
            UiBack.Handle();
            yield return Frames(3);
            bool paused = st.screen == GameScreen.Paused && pm.IsOpen;
            UiBack.Handle();
            yield return Frames(3);
            Debug.Log($"[UiTest] Back pauses {paused}, Back again resumes {st.screen == GameScreen.Driving && !pm.IsOpen} (expect True True)");
        }

        // ─────────────────────────── -camtest (P7 cameras) ───────────────────────────

        private IEnumerator Wait(float seconds)
        {
            for (float t = 0f; t < seconds; t += Time.unscaledDeltaTime) yield return null;
        }

        private static void LogDrone(string what, Cameras.CameraRig rig, GameState st)
        {
            var d = rig.Drone;
            var c = rig.cameraTransform;
            Debug.Log($"[CamTest] {what}: mode={d.mode} look={d.look} web=({d.x:0.0}, {d.y:0.0}, {d.z:0.0}) s={d.s:0.0} lat={d.lat:0.0} " +
                      $"h={d.height:0.0} v={d.speed:0.0} roll={d.roll * Mathf.Rad2Deg:0.0}° yaw={d.yaw * Mathf.Rad2Deg:0.0}° pitch={d.pitch * Mathf.Rad2Deg:0.0}° " +
                      $"dist={d.distance:0.0} train s={st.train.routeDistanceD:0.0} {st.train.speedMps * 3.6f:0.0} km/h cam={c.position} fov={rig.mainCamera.fieldOfView:0.0}");
        }

        private IEnumerator Fly(Cameras.CameraRig rig, GameState st, string what, Vector2 stick, int lift, bool fast, float seconds)
        {
            hud.droneStick.Simulate(stick);
            hud.testLift = lift;
            if (fast != hud.droneFast.ClassListContains("is-on")) SimulateTap(hud.droneFast);
            float next = 0f;
            for (float t = 0f; t < seconds; t += Time.unscaledDeltaTime)
            {
                if (t >= next) { next += 0.5f; LogDrone($"{what} t={t:0.0}", rig, st); }
                yield return null;
            }
            hud.droneStick.Simulate(Vector2.zero);
            hud.testLift = 0;
            LogDrone(what + " end", rig, st);
        }

        private IEnumerator CamTest(GameManager gm, string dir)
        {
            var st = gm.State;
            var rig = hud.cameraRig != null ? hud.cameraRig : FindAnyObjectByType<Cameras.CameraRig>();
            if (rig == null) { Debug.LogError("[CamTest] no CameraRig"); yield break; }
            if (Application.isBatchMode && panelTexture != null && rig.mainCamera != null && rig.mainCamera.targetTexture == null)
            {
                // batch mode has a 640 x 480 "screen": draw into a texture of the shot's size, so the camera's aspect
                // (and so its FOV, CameraRig.FovForAspect) is the real one
                var urp = UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline as UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset;
                var view = new RenderTexture(panelTexture.width, panelTexture.height, 24, RenderTextureFormat.ARGB32)
                { name = "CamTestView", antiAliasing = urp != null ? Mathf.Max(1, urp.msaaSampleCount) : 1 };
                view.Create();
                rig.mainCamera.targetTexture = view;
            }
            Debug.Log($"[CamTest] screen {Screen.width}x{Screen.height}, shots {panelTexture?.width}x{panelTexture?.height}");
            // drive off with the HUD's own controls (as a finger would)
            DrivingHUD.InputEnabled = true;
            hud.brake.SetDetent(A9Detent.Release);
            yield return Wait(6f);
            hud.brake.SetDetent(A9Detent.Lap);
            hud.power.SetTarget(0.7f);
            yield return Wait(10f);
            Debug.Log($"[CamTest] moving at {st.train.speedMps * 3.6f:0.0} km/h, s={st.train.routeDistanceD:0.0}");

            // chase (web numbers) on the open line
            rig.SetMode(Cameras.CameraMode.Chase);
            yield return Wait(1.5f);
            Debug.Log($"[CamTest] chase cam={rig.cameraTransform.position} fwd={rig.cameraTransform.forward} fov={rig.mainCamera.fieldOfView:0.0}");
            yield return Shot(Path.Combine(dir, "cam-chase.png"));

            // drone: takes off from the chase view, Fly with the stick
            hud.PickCamera(Cameras.CameraMode.Drone, (int)Cameras.DroneMode.Fly);
            yield return Frames(3);
            LogDrone("take-off", rig, st);
            yield return Shot(Path.Combine(dir, "drone-takeoff.png"));
            yield return Fly(rig, st, "fly forward", new Vector2(0f, 1f), 0, false, 3f);
            yield return Fly(rig, st, "fly right + up", new Vector2(1f, 0f), 1, false, 1.2f);
            hud.droneStick.Simulate(new Vector2(0.7f, 0.5f)); // hold for the shot: the knob and the bank show
            yield return Frames(20);
            LogDrone("fly shot", rig, st);
            yield return Shot(Path.Combine(dir, "drone-fly.png"));
            yield return Fly(rig, st, "fly FAST back + down", new Vector2(0f, -1f), -1, true, 2f);
            if (hud.droneFast.ClassListContains("is-on")) SimulateTap(hud.droneFast);
            // free look by dragging (as TouchInput sends it), then watch the train
            for (int i = 0; i < 20; i++) { rig.HandleOrbitDrag(6f, -1.5f); yield return null; }
            LogDrone("after drag look", rig, st);
            rig.SetDroneLook(Cameras.DroneLook.Train);
            yield return Wait(1.5f);
            LogDrone("watch train", rig, st);
            yield return Shot(Path.Combine(dir, "drone-watch.png"));

            // hover: holds still while the train runs away
            hud.PickCamera(Cameras.CameraMode.Drone, (int)Cameras.DroneMode.Hover);
            for (int i = 0; i < 6; i++) { yield return Wait(0.5f); LogDrone($"hover {i}", rig, st); }
            yield return Shot(Path.Combine(dir, "drone-hover.png"));

            // follow: keeps the offset to the train front
            hud.PickCamera(Cameras.CameraMode.Drone, (int)Cameras.DroneMode.Follow);
            for (int i = 0; i < 8; i++)
            {
                yield return Wait(0.5f);
                LogDrone($"follow {i} (s - train = {rig.Drone.s - st.train.routeDistanceD:0.0})", rig, st);
            }
            yield return Shot(Path.Combine(dir, "drone-follow.png"));

            // the camera sheet
            hud.ShowCameraSheet(true);
            yield return Frames(5);
            yield return Shot(Path.Combine(dir, "cam-sheet.png"));
            hud.ShowCameraSheet(false);

            // photo mode from the chase view
            hud.PickCamera(Cameras.CameraMode.Chase);
            yield return Wait(1f);
            hud.EnterPhoto();
            yield return Frames(6);
            double frozenAt = st.train.routeDistanceD;
            Debug.Log($"[CamTest] photo screen={st.screen} hud shown={hud.root.resolvedStyle.display} {rig.PhotoInfo()}");
            yield return Shot(Path.Combine(dir, "photo-bar.png"));
            for (int i = 0; i < 30; i++) { rig.HandleOrbitDrag(-8f, 2f); yield return null; }   // orbit round to the front
            for (int i = 0; i < 10; i++) { rig.HandlePinch(-12f); yield return null; }          // zoom out a little
            hud.photo.stick.Simulate(new Vector2(0f, 1f));
            yield return Wait(0.8f);
            hud.photo.stick.Simulate(Vector2.zero);
            hud.photo.time.SimulatePick("evening");
            hud.photo.lens.SetValue(35f, true);
            yield return Wait(4f); // the sky moves to evening
            Debug.Log($"[CamTest] photo after orbit/zoom/move: {rig.PhotoInfo()} fov={rig.mainCamera.fieldOfView:0.0} train moved {st.train.routeDistanceD - frozenAt:0.000} m (expect 0)");
            yield return Shot(Path.Combine(dir, "photo-evening.png"));
            string saved = hud.photo.TakePhoto();
            yield return Frames(3);
            bool exists = saved != null && File.Exists(saved);
            Debug.Log($"[CamTest] take photo -> {saved} exists={exists} size={(exists ? new FileInfo(saved).Length / 1024 : 0)} KB");
            if (exists) File.Copy(saved, Path.Combine(dir, "photo-taken.png"), true);
            yield return Frames(3);
            yield return Shot(Path.Combine(dir, "photo-toast.png"));
            hud.photo.SetHidden(true);
            yield return Frames(4);
            yield return Shot(Path.Combine(dir, "photo-hidden.png"));
            hud.photo.SetHidden(false);
            hud.photo.time.SimulatePick("noon");
            hud.photo.lens.SetValue(65f, true);
            UiBack.Handle(); // Android Back = back to driving
            yield return Frames(4);
            Debug.Log($"[CamTest] Back -> screen={st.screen} (expect Driving)");

            // the pause menu with its Photo button
            hud.forcePauseSheet = true;
            yield return Frames(5);
            yield return Shot(Path.Combine(dir, "cam-pause.png"));
            hud.forcePauseSheet = false;
            yield return Frames(3);
            hud.PickCamera(Cameras.CameraMode.Chase);
            yield return Wait(4f);
            yield return Shot(Path.Combine(dir, "cam-chase-2.png"));
            Debug.Log("[CamTest] done");
        }

        /// <summary>The trainee lever writes the same held flags as the two levers.</summary>
        private IEnumerator CombinedChecks(GameState st)
        {
            bool was = DrivingHUD.InputEnabled;
            DrivingHUD.InputEnabled = true;
            var c = hud.combined;
            c.SetValue(0.55f);
            yield return Frames(2);
            var inp = st.input;
            bool p1 = inp.leverUp || st.train.lever >= 0.53f;
            bool r1 = inp.brakeRelease || st.train.brakeHandle <= 0f;
            c.SetValue(-0.6f);
            yield return Frames(2);
            // the A9 heads for the lever's brake target from wherever it is (the drive may start with it applied)
            float bh = st.train.brakeHandle, bt = c.BrakeTarget;
            bool towards = bh < bt - 0.03f ? inp.brakeApply && !inp.brakeRelease
                         : bh > bt + 0.03f ? inp.brakeRelease && !inp.brakeApply
                         : !inp.brakeApply && !inp.brakeRelease;
            bool p2 = (inp.leverDown || st.train.lever <= c.LeverTarget + 0.02f) && towards;
            Debug.Log($"[UiTest] trainee lever: power -> up/at {p1}, release {r1}; brake -> regen down + A9 towards target {p2} " +
                      $"(targets lever {c.LeverTarget:0.00}, A9 {bt:0.00}, A9 now {bh:0.00}) (expect True True True)");
            c.SetValue(0f);
            yield return Frames(2);
            DrivingHUD.InputEnabled = was;
        }

        private static void Press(DrivingHUD h, string seg)
        {
            var b = h.document.rootVisualElement.Q<HudButton>(className: "rev-seg");
            foreach (var e in h.document.rootVisualElement.Query<HudButton>(className: "rev-seg").ToList())
                if (e.label != null && e.label.text == seg) b = e;
            SimulateTap(b);
        }

        private static Vector2 Centre(VisualElement e) => e.worldBound.center;

        private static void SendMouse(VisualElement any, EventType type, Vector2 panelPos)
        {
            var ev = new Event { type = type, mousePosition = panelPos, button = 0, clickCount = 1, pressure = 1f };
            EventBase pe = type == EventType.MouseDown ? PointerDownEvent.GetPooled(ev)
                : type == EventType.MouseUp ? PointerUpEvent.GetPooled(ev)
                : (EventBase)PointerMoveEvent.GetPooled(ev);
            any.panel.visualTree.SendEvent(pe);
            pe.Dispose();
        }

        private static void SimulateTap(VisualElement e)
        {
            try
            {
                var c = Centre(e);
                SendMouse(e, EventType.MouseDown, c);
                SendMouse(e, EventType.MouseUp, c);
            }
            catch (Exception ex) { Debug.LogWarning("[HudTest] tap failed: " + ex.Message); }
        }

        private static bool SimulateDrag(VisualElement e, float dy)
        {
            try
            {
                var c = Centre(e);
                SendMouse(e, EventType.MouseDown, c);
                for (int i = 1; i <= 6; i++) SendMouse(e, EventType.MouseDrag, c + new Vector2(0f, dy * i / 6f));
                SendMouse(e, EventType.MouseUp, c + new Vector2(0f, dy));
                return true;
            }
            catch (Exception ex) { Debug.LogWarning("[HudTest] drag failed: " + ex.Message); return false; }
        }

        /// <summary>Press at the lever's thumb-free centre line, move down by dy panel units, release.</summary>
        private static void SimulateDragFrom(VisualElement e, float y0, float dy)
        {
            try
            {
                var c = Centre(e);
                SendMouse(e, EventType.MouseDown, c);
                for (int i = 1; i <= 10; i++) SendMouse(e, EventType.MouseDrag, c + new Vector2(0f, dy * i / 10f));
                SendMouse(e, EventType.MouseUp, c + new Vector2(0f, dy));
            }
            catch (Exception ex) { Debug.LogWarning("[HudTest] drag failed: " + ex.Message); }
        }

        /// <summary>Main camera + HUD panel, composited on the CPU (the panel texture holds premultiplied colour).</summary>
        private IEnumerator Shot(string path)
        {
            yield return new WaitForEndOfFrame();
            if (panelTexture == null) yield break;
            int w = panelTexture.width, h = panelTexture.height;
            var cam = Camera.main;
            var camRt = RenderTexture.GetTemporary(w, h, 24, RenderTextureFormat.ARGB32);
            if (cam != null)
            {
                var prev = cam.targetTexture;
                cam.targetTexture = camRt;
                cam.Render();
                cam.targetTexture = prev;
                cam.ResetAspect();
            }
            var world = Read(camRt, w, h);
            var ui = Read(panelTexture, w, h);
            RenderTexture.ReleaseTemporary(camRt);
            var wp = world.GetPixels32();
            var up = ui.GetPixels32();
            for (int i = 0; i < wp.Length; i++)
            {
                var u = up[i];
                float a = u.a / 255f;
                wp[i] = new Color32(
                    (byte)Mathf.Min(255, u.r + wp[i].r * (1f - a)),
                    (byte)Mathf.Min(255, u.g + wp[i].g * (1f - a)),
                    (byte)Mathf.Min(255, u.b + wp[i].b * (1f - a)), 255);
            }
            world.SetPixels32(wp);
            File.WriteAllBytes(path, world.EncodeToPNG());
            Destroy(world);
            Destroy(ui);
            Debug.Log($"[HudShot] saved {path} ({w}x{h}) font {DrivingHUD.FontInfo()}");
        }

        private static Texture2D Read(RenderTexture rt, int w, int h)
        {
            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false);
            tex.ReadPixels(new Rect(0, 0, w, h), 0, 0);
            tex.Apply();
            RenderTexture.active = prev;
            return tex;
        }
    }
}
