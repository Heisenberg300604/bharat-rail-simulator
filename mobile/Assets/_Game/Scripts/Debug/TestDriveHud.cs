// TestDriveHud — a plain on-screen control panel for test builds, until the real
// UI Toolkit HUD (DrivingHUD) is wired up. Big buttons, readable on a phone.
// Hold a button to keep it pressed (power, brake, horn); tap the others.
// It only ORs its presses into GameState.input, so the real touch controls keep working.

using BharatRailSim.Cameras;
using BharatRailSim.Core;
using UnityEngine;

namespace BharatRailSim.Diagnostics
{
    public class TestDriveHud : MonoBehaviour
    {
        public CameraRig cameraRig;

        private GUIStyle button, label, big;
        private float scale = 1f;

        // Self-test for desktop/dev builds (never active on a phone):
        //   -autodrive <dir>   release the brakes, power up, then save one screenshot per camera
        //                      mode to <dir>/cam-<Mode>.png, log train/camera positions, and quit.
        //   -view s lat h lookS lookLat lookH   also save <dir>/view.png from a pinned camera at
        //                      web route coordinates (same meaning as the web dev helper
        //                      window.__BRS__.view: lat > 0 = left of the line, h = metres above
        //                      the track at s). May be given several times: view.png, view2.png …
        //   -halt n            begin standing at stop n with its dwell just started; the train is not driven off.
        //   -tour Cab,Orbit    only these camera modes ("none": only the -view shots).
        //   -startat <s>       the train starts here instead of at the journey's start (DrivingScene).
        //   -drive <seconds>   how long to drive before the camera tour (default 14).
        private string autoDir;
        private bool showButtons;
        private float autoT;
        private float driveSeconds = 14f;
        private readonly System.Collections.Generic.List<float[]> views = new System.Collections.Generic.List<float[]>(); // s, lat, h, lookS, lookLat, lookH
        private int tourIndex = -1;
        private float nextShotAt;
        private int viewIndex = -1;
        private const float ShotGap = 1.5f;
        private readonly bool standing = System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-halt") >= 0; // stay at the platform
        private bool shotTaken;

        private CameraMode[] Tour =
        {
            CameraMode.Cab, CameraMode.Coach, CameraMode.Door, CameraMode.LastCoach,
            CameraMode.Orbit, CameraMode.Trackside, CameraMode.Bird, CameraMode.Chase, CameraMode.Drone
        };

        private void Start()
        {
            var args = System.Environment.GetCommandLineArgs();
            var ci = System.Globalization.CultureInfo.InvariantCulture;
            foreach (var a in args) if (a == "-testhud") showButtons = true;
            for (int i = 0; i < args.Length - 1; i++)
            {
                if (args[i] == "-autodrive") autoDir = args[i + 1];
                if (args[i] == "-drive") float.TryParse(args[i + 1], System.Globalization.NumberStyles.Float, ci, out driveSeconds);
                if (args[i] == "-tour")
                {
                    var modes = new System.Collections.Generic.List<CameraMode>();
                    foreach (var n in args[i + 1].Split(','))
                        if (System.Enum.TryParse(n, out CameraMode m)) modes.Add(m);
                    Tour = modes.ToArray();
                }
                if (args[i] == "-view" && i + 6 < args.Length)
                {
                    var pinned = new float[6];
                    views.Add(pinned);
                    for (int k = 0; k < 6; k++)
                        float.TryParse(args[i + 1 + k], System.Globalization.NumberStyles.Float, ci, out pinned[k]);
                }
            }

            // Game messages (SPAD, VCD penalty, station calls…) have no UI yet: show them here.
            if (GameManager.Instance != null)
                GameManager.Instance.State.OnToast += OnToast;

        }

        // Held buttons are re-set every frame by OnGUI while the finger is down; clear them first.
        private void Update()
        {
            var gm = GameManager.Instance;
            if (gm == null) return;
            var input = gm.State.input;
            input.leverUp = input.leverDown = input.brakeApply = input.brakeRelease = input.horn = false;
            // Emergency is a one-shot: clear it once the simulation has applied it.
            if (input.emergency && gm.State.train != null && gm.State.train.emergency) input.emergency = false;

            if (autoDir == null || gm.State.screen != GameScreen.Driving) return;
            autoT += Time.deltaTime;
            if (autoT < 10f) input.brakeRelease = true;               // charge the brake pipe
            else if (autoT < 14f && !standing) input.leverUp = true;               // notch up
            if (autoT < driveSeconds || cameraRig == null) return;

            if (Time.time < nextShotAt) return;

            // Two steps, one frame apart, so a shot never sees the next mode's camera:
            // 1) queue the shot of the current (settled) view; LateUpdate takes it this frame.
            if (!shotTaken)
            {
                if (tourIndex >= 0 && tourIndex < Tour.Length)
                    pendingShot = $"cam-{Tour[tourIndex]}.png";
                else if (tourIndex >= Tour.Length && viewIndex >= 0 && viewIndex < views.Count)
                    pendingShot = viewIndex == 0 ? "view.png" : $"view{viewIndex + 1}.png";
                shotTaken = true;
                return;
            }
            shotTaken = false;

            // 2) next frame: move on to the next mode (each gets ShotGap seconds to settle).
            cameraRig.UnpinView();
            tourIndex++;
            if (tourIndex < Tour.Length)
            {
                cameraRig.SetMode(Tour[tourIndex]);
            }
            else if (++viewIndex < views.Count)
            {
                var pinned = views[viewIndex];
                var sd = FindFirstObjectByType<SimulationDriver>();
                var route = sd != null ? sd.route : null;
                if (route != null)
                {
                    var a = route.Sample(pinned[0]);
                    var b = route.Sample(pinned[3]);
                    cameraRig.PinView(RouteSpace.At(a, pinned[1], pinned[2]), RouteSpace.At(b, pinned[4], pinned[5]));
                }
            }
            else
            {
                quitAfterShot = true;
                return;
            }
            nextShotAt = Time.time + ShotGap;
        }

        private void Capture(GameManager gm, string file)
        {
            var t = gm.State.train;
            Debug.Log($"[AutoDrive] {file} t={autoT:0.0}s speed={(t != null ? t.speedMps * 3.6f : -1):0.0} km/h bp={(t != null ? t.bp : -1):0.00} " +
                      $"s={(t != null ? t.routeDistance : -1):0} cam={cameraRig.mode} signal={gm.State.hud.nextSignalAspect} in {gm.State.hud.nextSignalDistanceM:0} m emergency={gm.State.hud.emergency}");
            var loco = GameObject.Find("Loco");
            if (loco != null) Debug.Log($"[AutoDrive] loco pos={loco.transform.position} fwd={loco.transform.forward}");
            var cam = Camera.main;
            if (cam != null) Debug.Log($"[AutoDrive] camera pos={cam.transform.position} fwd={cam.transform.forward} fov={cam.fieldOfView:0}");
            string path = System.IO.Path.Combine(autoDir, file);
            if (offscreen == null || cam == null) { ScreenCapture.CaptureScreenshot(path); return; }
            // Batch mode (no window, e.g. the Mac is locked): the camera draws into a RenderTexture.
            cam.Render(); // batch mode draws nothing by itself
            var prev = RenderTexture.active;
            RenderTexture.active = offscreen;
            var tex = new Texture2D(offscreen.width, offscreen.height, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, offscreen.width, offscreen.height), 0, 0);
            tex.Apply();
            RenderTexture.active = prev;
            System.IO.File.WriteAllBytes(path, tex.EncodeToPNG());
            Destroy(tex);
        }

        // In batch mode there is no window to present to, so the main camera renders off-screen.
        private RenderTexture offscreen;
        private string pendingShot;
        private bool quitAfterShot;

        // Captures run here, after every Update (instanced sleepers/masts queue their draws in Update).
        // The mode only changes on the frame after a shot (see Update), so the shot is the settled view.
        private void LateUpdate()
        {
            if (autoDir == null) return;
            var gm = GameManager.Instance;
            if (pendingShot != null && gm != null)
            {
                Capture(gm, pendingShot);
                pendingShot = null;
            }
            if (quitAfterShot) { Application.Quit(); return; }
            if (!Application.isBatchMode || offscreen != null) return;
            var cam = Camera.main;
            if (cam == null) return;
            // URP takes the MSAA of a camera's target texture (not the pipeline asset's), so match the tier's MSAA
            var urp = UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline as UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset;
            offscreen = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32)
            {
                name = "AutoDriveShot",
                antiAliasing = urp != null ? Mathf.Max(1, urp.msaaSampleCount) : 1,
            };
            offscreen.Create();
            cam.targetTexture = offscreen;
        }

        private string toast;
        private float toastUntil;
        private void OnToast(string message)
        {
            toast = message;
            toastUntil = Time.unscaledTime + 5f;
            Debug.Log($"[Toast] {message}");
        }

        private void OnDestroy()
        {
            if (GameManager.Instance != null)
                GameManager.Instance.State.OnToast -= OnToast;
        }

        private void MakeStyles()
        {
            scale = Mathf.Max(1f, Screen.dpi > 0 ? Screen.dpi / 160f : Screen.height / 720f);
            button = new GUIStyle(GUI.skin.button) { fontSize = Mathf.RoundToInt(16 * scale), fontStyle = FontStyle.Bold };
            label = new GUIStyle(GUI.skin.label) { fontSize = Mathf.RoundToInt(14 * scale) };
            label.normal.textColor = Color.white;
            big = new GUIStyle(label) { fontSize = Mathf.RoundToInt(30 * scale), fontStyle = FontStyle.Bold };
        }

        private void OnGUI()
        {
            var gm = GameManager.Instance;
            if (gm == null || gm.State.screen != GameScreen.Driving) return;
            if (!showButtons) return; // the touch HUD (UI/DrivingHUD) is the real panel; -testhud brings these back
            if (button == null) MakeStyles();

            var input = gm.State.input;
            var hud = gm.State.hud;
            float w = 110 * scale, h = 64 * scale, pad = 10 * scale;
            float right = Screen.width - pad - w;
            float bottom = Screen.height - pad - h;

            // ── Readout (top left) ──
            GUI.color = new Color(0, 0, 0, 0.55f);
            GUI.DrawTexture(new Rect(pad, pad, 300 * scale, 150 * scale), Texture2D.whiteTexture);
            GUI.color = Color.white;
            GUI.Label(new Rect(pad * 2, pad, 300 * scale, 40 * scale), $"{hud.speedKmh:0} km/h", big);
            GUI.Label(new Rect(pad * 2, pad + 40 * scale, 300 * scale, 24 * scale),
                $"Power {hud.lever * 100:0}%   A9 {hud.brakeHandle * 100:0}%   BP {hud.bp:0.00}", label);
            GUI.Label(new Rect(pad * 2, pad + 64 * scale, 300 * scale, 24 * scale),
                $"Signal {hud.nextSignalAspect ?? "-"} in {hud.nextSignalDistanceM:0} m", label);
            GUI.Label(new Rect(pad * 2, pad + 88 * scale, 300 * scale, 24 * scale),
                $"Next: {hud.nextStopName ?? "-"}  {hud.remainingM / 1000f:0.0} km", label);
            GUI.Label(new Rect(pad * 2, pad + 112 * scale, 300 * scale, 24 * scale),
                $"Reverser {hud.direction}{(hud.emergency ? "  EMERGENCY" : "")}", label);

            // ── Message (top centre) ──
            if (toast != null && Time.unscaledTime < toastUntil)
            {
                float tw = Mathf.Min(Screen.width - 2 * pad, 560 * scale), th = 40 * scale;
                var r = new Rect((Screen.width - tw) / 2f, pad, tw, th);
                GUI.color = new Color(0, 0, 0, 0.7f);
                GUI.DrawTexture(r, Texture2D.whiteTexture);
                GUI.color = Color.white;
                var centred = new GUIStyle(label) { alignment = TextAnchor.MiddleCenter, fontStyle = FontStyle.Bold };
                GUI.Label(r, toast, centred);
            }

            // ── Right column: power and brake (hold) ──
            if (GUI.RepeatButton(new Rect(right, bottom - 3 * (h + pad), w, h), "POWER +", button)) input.leverUp = true;
            if (GUI.RepeatButton(new Rect(right, bottom - 2 * (h + pad), w, h), "POWER -", button)) input.leverDown = true;
            if (GUI.RepeatButton(new Rect(right - w - pad, bottom - 3 * (h + pad), w, h), "BRAKE\nrelease", button)) input.brakeRelease = true;
            if (GUI.RepeatButton(new Rect(right - w - pad, bottom - 2 * (h + pad), w, h), "BRAKE\napply", button)) input.brakeApply = true;
            if (GUI.Button(new Rect(right - w - pad, bottom - (h + pad), w * 2 + pad, h), "EMERGENCY", button)) input.emergency = true;

            // ── Bottom left: horn, reverser, VCD, camera ──
            if (GUI.RepeatButton(new Rect(pad, bottom, w, h), "HORN", button)) input.horn = true;
            if (GUI.Button(new Rect(pad + (w + pad), bottom, w, h), "REVERSER", button)) input.reverser = true;
            if (GUI.Button(new Rect(pad + 2 * (w + pad), bottom, w, h), "VCD", button)) input.vcdAck = true;
            if (GUI.Button(new Rect(pad + 3 * (w + pad), bottom, w, h), "CAMERA", button) && cameraRig != null)
                cameraRig.CycleMode(1);
        }
    }
}
