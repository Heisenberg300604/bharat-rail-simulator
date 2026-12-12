// TitleSelfTest — `-titleshot <dir>`: walks the out-of-drive screens and saves a PNG of each (the screens panel
// renders into a texture, composited over the main camera like HudSelfTest's -hudshot), then starts a real trip to
// capture the loading card while the Driving scene loads (logging the longest frame, so a freeze shows) and the
// first frame of the drive after the fade, then quits. Saved trips stay in memory only (NetworkPersistence.Volatile).
//
//   -titleshot <dir>         the shots: title, map-picked, chooser, stations, records, school, settings, planner,
//                            planner-setup, quickplay, quickplay-setup, title-resume, interlude, interlude-ride,
//                            interlude-done, loading-1..3, drive
//   -hudsafe l t r b         pretend the screen has these safe-area insets in pixels (a punch-hole / notch)
//   -titlenodrive            skip the real load at the end

using System;
using System.Collections;
using System.IO;
using BharatRailSim.Core;
using BharatRailSim.Network;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Title
{
    public class TitleSelfTest : MonoBehaviour
    {
        private static RenderTexture panelTexture;
        private static Rect? safeOverride;
        private ScreenHost host;
        private string dir;

        private static bool HasArg(string name) => Array.IndexOf(Environment.GetCommandLineArgs(), name) >= 0;

        private static string Arg(string name, int offset = 1)
        {
            var args = Environment.GetCommandLineArgs();
            int i = Array.IndexOf(args, name);
            return i >= 0 && i + offset < args.Length ? args[i + offset] : null;
        }

        private static float ArgF(string name, float fallback, int offset = 1) =>
            float.TryParse(Arg(name, offset), System.Globalization.NumberStyles.Float,
                System.Globalization.CultureInfo.InvariantCulture, out float v) ? v : fallback;

        public static bool Active => HasArg("-titleshot");

        /// <summary>Called by ScreenHost while it builds its panel.</summary>
        public static void Attach(ScreenHost host, PanelSettings ps)
        {
            if (!Active) return;
            NetworkPersistence.Volatile = true;
            int w = Mathf.RoundToInt(ArgF("-screen-width", Screen.width));
            int h = Mathf.RoundToInt(ArgF("-screen-height", Screen.height));
            panelTexture = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32) { name = "TitleShotPanel" };
            panelTexture.Create();
            ps.targetTexture = panelTexture;
            ps.clearColor = true;
            ps.colorClearValue = new Color(0f, 0f, 0f, 0f);
            if (HasArg("-hudsafe"))
            {
                float l = ArgF("-hudsafe", 0f, 1), t = ArgF("-hudsafe", 0f, 2), r = ArgF("-hudsafe", 0f, 3), b = ArgF("-hudsafe", 0f, 4);
                safeOverride = new Rect(l, b, w - l - r, h - t - b);
            }
            var test = host.gameObject.AddComponent<TitleSelfTest>();
            test.host = host;
            test.dir = Arg("-titleshot") ?? ".";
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

        private IEnumerator Start()
        {
            Directory.CreateDirectory(dir);
            var gm = host.Gm;
            float t0 = Time.realtimeSinceStartup;
            while ((host.home == null || gm.State.screen != GameScreen.Title) && Time.realtimeSinceStartup - t0 < 30f) yield return null;
            if (host.home == null) { Debug.LogError("[TitleShot] the title never showed"); Quit(); yield break; }
            yield return Settle(0.6f);
            yield return Shot("title");

            // From / To on the map: From = Mumbai CSMT, To = Howrah (as taps on the dots)
            var home = host.home;
            home.SetSlotForTest(false);
            yield return null;
            home.map.SimulateTapAt("CSMT", new Vector2(2f, 1f));
            yield return null;
            home.map.SimulateTapAt("HWH", new Vector2(-2f, 2f));
            yield return Settle(0.7f);
            Debug.Log($"[TitleShot] picked {home.From} -> {home.To}: {home.Plan?.legs.Count ?? 0} legs");
            yield return Shot("map-picked");

            // a crowded spot asks which station (Kalyan and Igatpuri sit 11 map units apart)
            home.map.ResetView(true);
            yield return null;
            if (home.map.TryHubLocal("KYN", out var kyn) && home.map.TryHubLocal("IGP", out var igp))
            {
                var mid = (kyn + igp) / 2f;
                var near = home.map.HubsNear(mid);
                Debug.Log($"[TitleShot] tap between KYN and IGP finds {string.Join(",", near)}");
                host.OpenPopup(home.map.LocalToWorld(mid), card => home.Chooser(card, near));
                yield return Settle(0.4f);
                yield return Shot("chooser");
                host.CloseTopSheet();
            }

            home.OpenStationList();
            yield return Settle(0.4f);
            yield return Shot("stations");
            host.CloseTopSheet();

            host.home.OpenRecordsForTest();
            yield return Settle(0.3f);
            yield return Shot("records");
            host.CloseTopSheet();

            host.home.OpenSchoolForTest();
            yield return Settle(0.3f);
            yield return Shot("school");
            host.CloseTopSheet();

            host.OpenSettings();
            yield return Settle(0.5f);
            yield return Shot("settings");
            host.CloseSettings();

            // the planner on the web's default trip (New Delhi -> Chennai Central)
            var def = IndiaNetwork.DefaultTrip;
            var trip = TripPlanner.Plan(def[0], def[def.Length - 1]);
            host.ShowPlanner(trip);
            yield return Settle(0.6f);
            yield return Shot("planner");
            host.planner.SetHighlights(true);
            host.planner.setupScroll.scrollOffset = new Vector2(0f, 10000f);
            yield return Settle(0.4f);
            yield return Shot("planner-setup");
            host.planner.SetHighlights(false);

            host.BackToHome();
            host.home.OpenQuickPlay();
            yield return Settle(0.6f);
            yield return Shot("quickplay");
            host.quickPlay.setup.timeOfDay.SimulatePick("evening");
            host.quickPlay.setup.weather.SimulatePick("fog");
            yield return null;
            host.quickPlay.setupScroll.scrollOffset = new Vector2(0f, 10000f);
            yield return Settle(0.4f);
            yield return Shot("quickplay-setup");
            host.quickPlay.setup.timeOfDay.SimulatePick("noon");
            host.quickPlay.setup.weather.SimulatePick("clear");

            // a trip three legs in: the interlude, riding a leg, the saved trip on the title, the end of the trip
            var tm = gm.TripManager;
            tm.StartTrip(trip);
            float[] scores = { 94f, 81f, 88f };
            for (int i = 0; i < 3; i++)
            {
                if (tm.state == TripState.Interlude) tm.NextLeg();
                tm.CompleteLeg(scores[i], 900f + 120f * i, 180f + 40f * i);
                NetworkPersistence.RecordDriven(trip.legs[i].routeId);
            }
            NetworkPersistence.SaveTrip(tm.SaveProgress());
            gm.State.screen = GameScreen.LegInterlude;
            yield return Settle(2.2f); // the train marker glides in
            yield return Shot("interlude");
            host.interlude.rideButton.SimulateClick();
            yield return Settle(2.2f);
            yield return Shot("interlude-ride");
            gm.SaveAndQuit();
            yield return WaitFor(() => host.home != null && gm.State.screen == GameScreen.Title, 10f);
            yield return Settle(0.8f);
            yield return Shot("title-resume");

            gm.RestoreTrip(NetworkPersistence.CurrentTrip);
            while (tm.state != TripState.Completed)
            {
                if (tm.state == TripState.Interlude) tm.NextLeg();
                tm.CompleteLeg(90f, 1000f, 200f);
            }
            gm.State.screen = GameScreen.LegInterlude;
            yield return Settle(2.2f);
            yield return Shot("interlude-done");
            gm.AbandonTrip();
            tm.ClearTrip();

            if (HasArg("-titlenodrive")) { Quit(); yield break; }

            // a real start: the loading card while the Driving scene loads, then the first frame of the drive
            host.ShowPlanner(TripPlanner.Plan("NDLS", "AGC"));
            yield return Settle(0.3f);
            float longest = 0f;
            int shot = 0;
            host.planner.Start();
            float start = Time.realtimeSinceStartup, next = start + 0.15f;
            while (!(gm.State.screen == GameScreen.Driving && gm.LegReady) && Time.realtimeSinceStartup - start < 60f)
            {
                yield return null;
                longest = Mathf.Max(longest, Time.unscaledDeltaTime);
                if (shot < 3 && Time.realtimeSinceStartup >= next && gm.State.screen == GameScreen.Loading)
                {
                    shot++;
                    yield return Shot("loading-" + shot);
                    Debug.Log($"[TitleShot] loading progress {gm.LoadProgress:0.00}");
                    next = Time.realtimeSinceStartup + 0.8f;
                }
            }
            Debug.Log($"[TitleShot] drive ready after {Time.realtimeSinceStartup - start:0.0} s; longest frame while loading {longest * 1000f:0} ms");
            yield return Settle(LoadingView.FadeSeconds * 0.5f);
            yield return Shot("drive-fading");
            yield return Settle(LoadingView.FadeSeconds + 0.3f);
            yield return Shot("drive");
            Quit();
        }

        private static IEnumerator Settle(float seconds)
        {
            float t = Time.realtimeSinceStartup + seconds;
            while (Time.realtimeSinceStartup < t) yield return null;
        }

        private static IEnumerator WaitFor(Func<bool> cond, float cap)
        {
            float t = Time.realtimeSinceStartup + cap;
            while (!cond() && Time.realtimeSinceStartup < t) yield return null;
        }

        private static void Quit()
        {
            Debug.Log("[TitleShot] done");
            Application.Quit();
        }

        /// <summary>Main camera + screens panel, composited on the CPU (the panel texture holds premultiplied colour).</summary>
        private IEnumerator Shot(string name)
        {
            yield return new WaitForEndOfFrame();
            if (panelTexture == null) yield break;
            int w = panelTexture.width, h = panelTexture.height;
            var cam = Camera.main;
            var camRt = RenderTexture.GetTemporary(w, h, 24, RenderTextureFormat.ARGB32);
            var prevActive = RenderTexture.active;
            RenderTexture.active = camRt;
            GL.Clear(true, true, Color.black);
            RenderTexture.active = prevActive;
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
            string path = Path.Combine(dir, name + ".png");
            File.WriteAllBytes(path, world.EncodeToPNG());
            Destroy(world);
            Destroy(ui);
            Debug.Log($"[TitleShot] saved {path} ({w}x{h})");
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
