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
            bool shot = HasArg("-hudshot"), test = HasArg("-hudtest");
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

            // IsOverControl's picking: on the controls true, on the open 3D view false
            var size = hud.document.rootVisualElement.layout.size;
            Debug.Log($"[HudTest] over control: power={hud.IsOverPanelPoint(Centre(hud.power))} horn={hud.IsOverPanelPoint(Centre(hud.hornButton))} " +
                      $"brake={hud.IsOverPanelPoint(Centre(hud.brake))} view={hud.IsOverPanelPoint(new Vector2(size.x * 0.5f, size.y * 0.45f))} " +
                      $"statusCard={hud.IsOverPanelPoint(new Vector2(60f, size.y - 40f))} (expect True True True False False)");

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
            Debug.Log($"[HudShot] saved {path} ({w}x{h})");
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
