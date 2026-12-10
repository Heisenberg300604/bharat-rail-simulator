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

        // Self-test for desktop/dev builds: "-autodrive <dir>" releases the brakes, powers up,
        // and saves screenshots to <dir> at a few moments, then quits. Never active on a phone.
        private string autoDir;
        private float autoT;
        private int shot;
        private static readonly float[] ShotTimes = { 3f, 12f, 20f, 28f };

        private void Start()
        {
            var args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == "-autodrive") autoDir = args[i + 1];

            // The invisible touch-zone controls would fight these buttons for the same thumbs.
            var touch = FindFirstObjectByType<TouchInput>();
            if (touch != null) touch.enabled = false;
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
            else if (autoT < 14f) input.leverUp = true;               // notch up
            if (autoT > 18f && autoT < 18.2f && cameraRig != null) cameraRig.CycleMode(1);
            if (autoT > 24f && autoT < 24.2f && cameraRig != null) cameraRig.CycleMode(1);
            if (shot < ShotTimes.Length && autoT >= ShotTimes[shot])
            {
                var t = gm.State.train;
                Debug.Log($"[AutoDrive] t={autoT:0.0}s speed={(t != null ? t.speedMps * 3.6f : -1):0.0} km/h bp={(t != null ? t.bp : -1):0.00} " +
                          $"s={(t != null ? t.routeDistance : -1):0} cam={(cameraRig != null ? cameraRig.mode.ToString() : "-")}");
                var loco = GameObject.Find("Loco");
                var cam = Camera.main;
                if (loco != null)
                {
                    var rs = loco.GetComponentsInChildren<Renderer>(true);
                    string rinfo = "";
                    foreach (var r in rs) rinfo += $" [{r.name} on={r.enabled}/{r.gameObject.activeInHierarchy} mat={(r.sharedMaterial != null ? r.sharedMaterial.shader.name : "null")} b={r.bounds.center}/{r.bounds.size}]";
                    Debug.Log($"[AutoDrive] loco pos={loco.transform.position} active={loco.activeInHierarchy} renderers={rs.Length}{rinfo}");
                }
                else Debug.Log("[AutoDrive] no GameObject named Loco");
                if (cam != null) Debug.Log($"[AutoDrive] camera pos={cam.transform.position} fwd={cam.transform.forward}");
                ScreenCapture.CaptureScreenshot(System.IO.Path.Combine(autoDir, $"shot-{shot}.png"));
                shot++;
            }
            if (autoT > ShotTimes[ShotTimes.Length - 1] + 1f) Application.Quit();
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
