// TouchInput — finger and mouse gestures on the 3D view (not on the HUD controls), for the camera:
//   one finger / left mouse drag   orbit around the train (orbit view) or look around (cab, coach, door, last coach)
//   two-finger pinch / mouse wheel zoom (orbit distance, trackside distance, interior FOV, drone reach)
//   double tap / double click      back to the view's default angle (web: double-click)
// The driving controls themselves live in the UI Toolkit HUD (UI/DrivingHUD); a touch that starts on one of
// them is ignored here (BlockedAt). Rates follow the web CameraRig (0.004-0.005 rad per CSS pixel); phone
// pixels are converted to density-independent points first, so a drag turns the view the same on any screen.

using BharatRailSim.Cameras;
using UnityEngine;

namespace BharatRailSim.Core
{
    public enum ControlHand { Right, Left }

    public class TouchInput : MonoBehaviour
    {
        [Tooltip("The camera the gestures steer (set by DrivingScene).")]
        public CameraRig cameraRig;

        /// <summary>Screen point (pixels, bottom-left origin) → true when it is on a HUD control or open sheet.
        /// Set by the driving scene from the HUD; null = nothing blocks.</summary>
        public static System.Func<Vector2, bool> BlockedAt;

        private const float DoubleTapWindow = 0.3f;
        private const float DoubleTapSlopDp = 24f;
        private const float WheelToPinch = 60f; // one wheel notch ≈ a 60-point pinch

        private float dpScale = 1f;
        private int dragFinger = -1;        // the finger that steers (first one down on the view)
        private Vector2 dragLast;
        private bool pinching;
        private float pinchLastDp;
        private bool mouseDragging;
        private Vector2 mouseLast;
        private float lastTapTime = -1f;
        private Vector2 lastTapPos;

        private void Start()
        {
            float dpi = Screen.dpi > 0 ? Screen.dpi : 160f;
            dpScale = Mathf.Max(0.5f, dpi / 160f);
            if (cameraRig == null) cameraRig = FindFirstObjectByType<CameraRig>();
        }

        private static bool Blocked(Vector2 screenPos) => BlockedAt != null && BlockedAt(screenPos);

        private void Update()
        {
            if (cameraRig == null) return;
            if (Input.touchCount > 0) Touches();
            else
            {
                dragFinger = -1;
                pinching = false;
                viewFingers.Clear();
                if (!Application.isMobilePlatform) Mouse();
            }
        }

        private void Touches()
        {
            // Only fingers that went down on the 3D view steer the camera; fingers on the HUD never do.
            Touch a = default, b = default;
            int n = 0;
            for (int i = 0; i < Input.touchCount; i++)
            {
                Touch t = Input.GetTouch(i);
                if (t.phase == TouchPhase.Began && !Blocked(t.position))
                {
                    viewFingers.Add(t.fingerId);
                    if (viewFingers.Count == 1) DoubleTap(t.position);
                }
                bool onView = viewFingers.Contains(t.fingerId);
                if (t.phase == TouchPhase.Ended || t.phase == TouchPhase.Canceled) { viewFingers.Remove(t.fingerId); continue; }
                if (!onView) continue;
                if (n == 0) a = t; else if (n == 1) b = t;
                n++;
            }

            if (n >= 2)
            {
                float d = Vector2.Distance(a.position, b.position) / dpScale;
                if (pinching) cameraRig.HandlePinch(d - pinchLastDp);
                pinchLastDp = d;
                pinching = true;
                dragFinger = -1; // the drag restarts cleanly when one finger lifts
                return;
            }
            pinching = false;
            if (n == 0) { dragFinger = -1; return; }
            if (a.fingerId != dragFinger) { dragFinger = a.fingerId; dragLast = a.position; return; }
            Vector2 delta = (a.position - dragLast) / dpScale;
            dragLast = a.position;
            if (delta.sqrMagnitude > 0f) cameraRig.HandleOrbitDrag(delta.x, delta.y);
        }

        private readonly System.Collections.Generic.HashSet<int> viewFingers = new();

        private void Mouse()
        {
            Vector2 pos = Input.mousePosition;
            if (Input.GetMouseButtonDown(0) && !Blocked(pos))
            {
                mouseDragging = true;
                mouseLast = pos;
                DoubleTap(pos);
            }
            if (!Input.GetMouseButton(0)) mouseDragging = false;
            if (mouseDragging)
            {
                Vector2 delta = pos - mouseLast;
                mouseLast = pos;
                if (delta.sqrMagnitude > 0f) cameraRig.HandleOrbitDrag(delta.x, delta.y);
            }

            float wheel = Input.mouseScrollDelta.y;
            if (wheel != 0f && !Blocked(pos)) cameraRig.HandlePinch(wheel * WheelToPinch);
        }

        private void DoubleTap(Vector2 pos)
        {
            float now = Time.unscaledTime;
            if (lastTapTime >= 0f && now - lastTapTime < DoubleTapWindow && Vector2.Distance(pos, lastTapPos) / dpScale < DoubleTapSlopDp)
            {
                cameraRig.ResetView();
                lastTapTime = -1f;
                return;
            }
            lastTapTime = now;
            lastTapPos = pos;
        }
    }
}
