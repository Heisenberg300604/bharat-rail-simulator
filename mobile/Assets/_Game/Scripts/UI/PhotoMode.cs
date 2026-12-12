// PhotoMode — the photo mode of the driving scene (web ui/PhotoMode.jsx + gameStore enterPhotoMode/exitPhotoMode):
// the run is frozen (GameScreen.Photo: SimulationDriver steps only while Driving), the driving HUD hides, and a free
// camera orbits a pivot (Cameras/CameraRig: drag to orbit, pinch to zoom, the stick moves the pivot, the arrows raise
// or lower it, FAST moves it quicker; the Mac keys W A S D / Q E / Shift too).
//
//   Bar         time of day + weather (Atmosphere.SetConditions, saved like the settings screen), the lens (FOV
//               20-90°, CameraRig.baseFov), Take photo, Hide bar, Back to driving. Android Back = back to driving.
//   Take photo  renders the camera alone (no UI) into a PNG: on Android 10+ it goes into the phone's gallery
//               (Pictures/Bharat Rail, MediaStore, no permission needed); on Android 9 into the app's own Pictures
//               folder (no permission); on the desktop into Application.persistentDataPath/Photos. A toast says where.
//
// DrivingHUD owns it: it is built into the HUD's UIDocument (a sibling of the HUD root, which hides in photo mode) and
// ticked from DrivingHUD.Update; open it with PhotoMode.Enter() (pause menu, camera sheet).

using System;
using System.IO;
using BharatRailSim.Cameras;
using BharatRailSim.Core;
using BharatRailSim.UI.Hud;
using BharatRailSim.World;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI
{
    public sealed class PhotoMode
    {
        private static readonly UiOption[] TimeOpts =
        {
            new UiOption("morning", "Morning"), new UiOption("noon", "Afternoon"),
            new UiOption("evening", "Evening"), new UiOption("night", "Night"),
        };
        private static readonly UiOption[] WeatherOpts =
        {
            new UiOption("clear", "Clear"), new UiOption("fog", "Fog"),
            new UiOption("rain", "Rain"), new UiOption("changing", "Changing"),
        };
        private const float ToastSeconds = 4f;

        private readonly VisualElement layer, bar, controls, showBtnWrap;
        internal readonly HudStick stick;
        internal readonly HudButton upBtn, downBtn, fastBtn;
        internal readonly Segmented time, weather;
        internal readonly HudSlider lens;
        private readonly Label lensValue, toast;
        internal UiButton shotBtn, hideBtn, backBtn, showBtn;
        private bool open, hidden, fast;
        private float toastUntil;
        private readonly Action backAction;

        public bool IsOpen => open;
        public bool BarHidden => hidden;
        public string LastSavedPath { get; private set; }

        public PhotoMode(VisualElement docRoot)
        {
            // not UiKit.Layer: that one blocks the whole screen; here only the controls block the 3D view
            layer = UiKit.El("ui-layer photo-layer", docRoot);
            layer.pickingMode = PickingMode.Ignore;
            UiKit.AddSheet(layer, "Hud/UiKit");
            UiKit.AddSheet(layer, "Photo/PhotoMode");
            layer.style.unityFontDefinition = UiKit.Font();
            var safe = UiKit.SafeArea(layer, "photo-safe");

            controls = UiKit.El("photo-controls", safe);
            var head = UiKit.El("photo-head", controls);
            UiKit.Text("PHOTO MODE", "ui-eyebrow", head);
            UiKit.Text("Drag to orbit · pinch to zoom · stick to move", "photo-head__hint", head);

            stick = new HudStick("photo-stick");
            controls.Add(stick);
            var lift = UiKit.El("photo-lift", controls);
            upBtn = new HudButton(null, HudIconKind.Up, 20f, "btn-round", "photo-lift__btn");
            downBtn = new HudButton(null, HudIconKind.Down, 20f, "btn-round", "photo-lift__btn");
            fastBtn = new HudButton("FAST", HudIconKind.Fast, 14f, "btn-round", "photo-lift__btn", "photo-fast");
            fastBtn.Pressed += () => { UiKit.Feedback(); SetFast(!fast); };
            lift.Add(upBtn);
            lift.Add(downBtn);
            lift.Add(fastBtn);

            bar = UiKit.El("ui-sheet photo-bar", controls);
            bar.AddToClassList(HudButton.HitClass);
            bar.pickingMode = PickingMode.Position;
            var gm = GameManager.Instance;
            var settings = gm != null ? gm.State.settings : new GameSettings();

            var row1 = UiKit.El("photo-row", bar);
            UiKit.Text("TIME", "photo-label", row1);
            time = new Segmented(TimeOpts, settings.timeOfDay);
            time.AddToClassList("photo-seg");
            time.Changed += v => { Settings().timeOfDay = v; ApplyConditions(); };
            row1.Add(time);
            UiKit.Text("WEATHER", "photo-label photo-label--gap", row1);
            weather = new Segmented(WeatherOpts, settings.weather);
            weather.AddToClassList("photo-seg");
            weather.Changed += v => { Settings().weather = v; ApplyConditions(); };
            row1.Add(weather);

            var row2 = UiKit.El("photo-row photo-row--2", bar);
            UiKit.Text("LENS", "photo-label", row2);
            lens = new HudSlider(20f, 90f, 1f, 65f, "photo-lens");
            lens.Changed += v => { var rig = Rig; if (rig != null) rig.baseFov = v; ShowLens(v); };
            row2.Add(lens);
            lensValue = UiKit.Text("65°", "photo-lens__value", row2);
            UiKit.El("spacer", row2);
            shotBtn = new UiButton("Take photo", HudIconKind.Shutter, 20f, "ui-btn--primary photo-btn photo-btn--shot");
            shotBtn.icon.Color = new Color32(0x17, 0x10, 0x03, 0xff);
            shotBtn.Click = "switch";
            shotBtn.Clicked += () => TakePhoto();
            row2.Add(shotBtn);
            hideBtn = new UiButton("Hide bar", HudIconKind.None, 0f, "photo-btn");
            hideBtn.Clicked += () => SetHidden(true);
            row2.Add(hideBtn);
            backBtn = new UiButton("Back to driving", HudIconKind.Play, 16f, "photo-btn");
            backBtn.Clicked += Exit;
            row2.Add(backBtn);

            showBtnWrap = UiKit.El("photo-show-wrap", safe);
            showBtn = new UiButton("Show controls", HudIconKind.Camera, 18f, "photo-show");
            showBtn.Clicked += () => SetHidden(false);
            showBtnWrap.Add(showBtn);

            toast = UiKit.Text("", "photo-toast", safe);

            UiKit.ApplyFont(layer);
            backAction = Exit;
            layer.style.display = DisplayStyle.None;
        }

        private static GameSettings Settings() => GameManager.Instance != null ? GameManager.Instance.State.settings : new GameSettings();

        private static CameraRig rig;
        private static CameraRig Rig
        {
            get
            {
                if (rig == null) rig = UnityEngine.Object.FindAnyObjectByType<CameraRig>();
                return rig;
            }
        }

        private static void ApplyConditions()
        {
            var s = Settings();
            var atm = UnityEngine.Object.FindAnyObjectByType<Atmosphere>();
            if (atm != null) atm.SetConditions(s.timeOfDay, s.weather);
            GameManager.Instance?.SaveSettings(); // the web saves on every updateSettings
        }

        private void ShowLens(float v) => UiKit.SetText(lensValue, Mathf.RoundToInt(v) + "°");

        // ───────────────────────── open / close (web enterPhotoMode / exitPhotoMode)

        /// <summary>From the drive or the pause menu: freeze the run and hand the camera to photo mode.</summary>
        public static bool Enter()
        {
            var gm = GameManager.Instance;
            if (gm == null) return false;
            var st = gm.State;
            if (st.screen != GameScreen.Driving && st.screen != GameScreen.Paused) return false;
            st.screen = GameScreen.Photo;
            Time.timeScale = 1f; // the run is frozen by the screen; the camera, sky and rain keep moving
            return true;
        }

        /// <summary>Back to driving (web exitPhotoMode: always to 'playing').</summary>
        public static void Exit()
        {
            var gm = GameManager.Instance;
            if (gm == null || gm.State.screen != GameScreen.Photo) return;
            gm.ResumeGame();
        }

        /// <summary>Every frame from DrivingHUD.Update: follow the screen, feed the camera's move controls.</summary>
        public void Tick(GameState st)
        {
            bool want = st.screen == GameScreen.Photo;
            if (want != open)
            {
                open = want;
                layer.style.display = want ? DisplayStyle.Flex : DisplayStyle.None;
                if (want)
                {
                    layer.BringToFront();
                    time.SetValue(st.settings.timeOfDay);
                    weather.SetValue(st.settings.weather);
                    var r = Rig;
                    float fov = r != null ? r.baseFov : 65f;
                    lens.SetValue(fov, false);
                    ShowLens(fov);
                    SetHidden(false);
                    SetFast(false);
                    UiBack.Push(backAction);
                }
                else
                {
                    UiBack.Remove(backAction);
                    stick.End();
                    upBtn.End();
                    downBtn.End();
                    toast.RemoveFromClassList("is-shown");
                    toastUntil = 0f;
                }
            }
            if (!open) return;
            CameraControls.Stick = hidden ? Vector2.zero : stick.Value;
            CameraControls.Lift = hidden ? 0 : upBtn.IsDown ? 1 : downBtn.IsDown ? -1 : 0;
            CameraControls.Boost = fast;
            if (toastUntil > 0f && Time.unscaledTime > toastUntil)
            {
                toastUntil = 0f;
                toast.RemoveFromClassList("is-shown");
            }
        }

        internal void SetHidden(bool hide)
        {
            hidden = hide;
            controls.style.display = hide ? DisplayStyle.None : DisplayStyle.Flex;
            showBtnWrap.style.display = hide ? DisplayStyle.Flex : DisplayStyle.None;
            if (hide) { stick.End(); upBtn.End(); downBtn.End(); }
        }

        private void SetFast(bool on)
        {
            fast = on;
            fastBtn.EnableInClassList("is-on", on);
        }

        public void ShowToast(string text)
        {
            UiKit.SetText(toast, text);
            toast.AddToClassList("is-shown");
            toastUntil = Time.unscaledTime + ToastSeconds;
        }

        // ───────────────────────── take photo

        /// <summary>Render the camera alone (no UI) and save it; returns where it went (null on failure).</summary>
        public string TakePhoto()
        {
            var cam = Rig != null && Rig.mainCamera != null ? Rig.mainCamera : Camera.main;
            if (cam == null) { ShowToast("No camera to take a photo with"); return null; }
            byte[] png;
            var target = cam.targetTexture;
            try { png = Capture(cam, target != null ? target.width : Screen.width, target != null ? target.height : Screen.height); }
            catch (Exception e)
            {
                Debug.LogWarning("[Photo] capture failed: " + e.Message);
                ShowToast("Could not take the photo");
                return null;
            }
            string name = FileName();
            string where = Save(png, name, out string shown);
            LastSavedPath = where;
            if (where == null) ShowToast("Could not save the photo");
            else ShowToast("Photo saved · " + shown);
            HapticFeedback.Play(HapticPattern.UiTick);
            Debug.Log($"[Photo] {(where ?? "not saved")} ({png.Length / 1024} KB)");
            return where;
        }

        internal static string FileName()
        {
            var scene = UnityEngine.Object.FindAnyObjectByType<DrivingScene>();
            string route = scene != null && scene.RouteData != null && !string.IsNullOrEmpty(scene.RouteData.id) ? scene.RouteData.id : "drive";
            return $"bharat-rail-{route}-{DateTime.Now:yyyy-MM-dd-HH-mm-ss}.png";
        }

        /// <summary>The camera's view at w x h, without any UI (UI Toolkit panels draw after the cameras, on top).</summary>
        internal static byte[] Capture(Camera cam, int w, int h)
        {
            w = Mathf.Max(16, w);
            h = Mathf.Max(16, h);
            // URP takes the MSAA of the target texture, not the pipeline asset's: match the quality tier
            var urp = UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline as UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset;
            int msaa = urp != null ? Mathf.Max(1, urp.msaaSampleCount) : 1;
            var rt = RenderTexture.GetTemporary(w, h, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Default, msaa);
            var prevTarget = cam.targetTexture;
            var prevActive = RenderTexture.active;
            Texture2D tex = null;
            try
            {
                cam.targetTexture = rt;
                cam.Render();
                RenderTexture.active = rt;
                tex = new Texture2D(w, h, TextureFormat.RGB24, false);
                tex.ReadPixels(new Rect(0, 0, w, h), 0, 0);
                tex.Apply();
                return tex.EncodeToPNG();
            }
            finally
            {
                cam.targetTexture = prevTarget;
                cam.ResetAspect();
                RenderTexture.active = prevActive;
                RenderTexture.ReleaseTemporary(rt);
                if (tex != null) UnityEngine.Object.Destroy(tex);
            }
        }

        /// <summary>Write the PNG where the player can find it; shown = the place in words for the toast.</summary>
        internal static string Save(byte[] png, string name, out string shown)
        {
            shown = null;
#if UNITY_ANDROID && !UNITY_EDITOR
            try
            {
                return SaveAndroid(png, name, out shown);
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Photo] gallery save failed: " + e.Message);
            }
            // last resort: the app's own folder (always writable)
#endif
            try
            {
                string dir = Path.Combine(Application.persistentDataPath, "Photos");
                Directory.CreateDirectory(dir);
                string path = Path.Combine(dir, name);
                File.WriteAllBytes(path, png);
                shown = Application.isMobilePlatform ? "in the app's Photos folder" : "Photos/" + name; // the full path is in the log
                return path;
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Photo] save failed: " + e.Message);
                return null;
            }
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        /// <summary>
        /// Android 10+ (API 29): a new image row in MediaStore under Pictures/Bharat Rail (scoped storage: an app may add
        /// its own media without any permission). Android 9: the app-specific Pictures folder (no permission either).
        /// </summary>
        private static string SaveAndroid(byte[] png, string name, out string shown)
        {
            int sdk;
            using (var version = new AndroidJavaClass("android.os.Build$VERSION")) sdk = version.GetStatic<int>("SDK_INT");
            using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
            using var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
            var bytes = new sbyte[png.Length];
            Buffer.BlockCopy(png, 0, bytes, 0, png.Length);
            if (sdk >= 29)
            {
                using var resolver = activity.Call<AndroidJavaObject>("getContentResolver");
                using var values = new AndroidJavaObject("android.content.ContentValues");
                values.Call("put", "_display_name", name);               // MediaStore.MediaColumns.DISPLAY_NAME
                values.Call("put", "mime_type", "image/png");            // MediaStore.MediaColumns.MIME_TYPE
                values.Call("put", "relative_path", "Pictures/Bharat Rail"); // MediaStore.MediaColumns.RELATIVE_PATH
                using var media = new AndroidJavaClass("android.provider.MediaStore$Images$Media");
                using var collection = media.GetStatic<AndroidJavaObject>("EXTERNAL_CONTENT_URI");
                using var item = resolver.Call<AndroidJavaObject>("insert", collection, values);
                if (item == null) throw new Exception("MediaStore insert returned null");
                using (var stream = resolver.Call<AndroidJavaObject>("openOutputStream", item))
                {
                    if (stream == null) throw new Exception("no output stream");
                    stream.Call("write", bytes);
                    stream.Call("flush");
                    stream.Call("close");
                }
                shown = "Gallery, Pictures/Bharat Rail";
                return item.Call<string>("toString");
            }
            using (var env = new AndroidJavaClass("android.os.Environment"))
            {
                string pictures = env.GetStatic<string>("DIRECTORY_PICTURES");
                using var dirObj = activity.Call<AndroidJavaObject>("getExternalFilesDir", pictures);
                string dir = dirObj != null ? dirObj.Call<string>("getAbsolutePath") : Path.Combine(Application.persistentDataPath, "Photos");
                Directory.CreateDirectory(dir);
                string path = Path.Combine(dir, name);
                File.WriteAllBytes(path, png);
                shown = "in the app's Pictures folder";
                return path;
            }
        }
#endif
    }
}
