// TouchInput — translates touch gestures into simulation inputs.
// Maps vertical sliders (TE/A9), horn hold, VCD tap, emergency double-tap,
// and camera swipes to the same inputs the simulation expects.

using UnityEngine;

namespace BharatRailSim.Core
{
    public enum ControlHand { Right, Left }

    public class TouchInput : MonoBehaviour
    {
        [Header("Configuration")]
        public ControlHand hand = ControlHand.Right;
        public float sliderWidth = 120f;  // dp
        public float deadZone = 8f;       // dp, ignore micro-drags

        // Output: simulation reads these every frame
        [HideInInspector] public float teLever;        // 0..1
        [HideInInspector] public float brakeLever;     // 0..1
        [HideInInspector] public bool hornDown;
        [HideInInspector] public bool vcdAck;
        [HideInInspector] public bool emergencyTap;
        [HideInInspector] public int cameraSwipe;      // -1 left, +1 right, 0 none
        [HideInInspector] public Vector2 cameraPinch;   // pinch delta
        [HideInInspector] public Vector2 cameraPan;     // two-finger pan delta

        // Slider tracking
        private int teFingerID = -1;
        private float teAnchorY;
        private float teStartValue;

        private int brakeFingerID = -1;
        private float brakeAnchorY;
        private float brakeStartValue;

        private int hornFingerID = -1;

        // Swipe detection
        private int swipeFingerID = -1;
        private Vector2 swipeStart;
        private const float SwipeThreshold = 60f;

        // Emergency: double-tap on brake slider
        private float lastBrakeTapTime;
        private const float DoubleTapWindow = 0.35f;

        // Screen regions (computed in dp)
        private float dpi;
        private float dpScale;

        private void Start()
        {
            dpi = Screen.dpi > 0 ? Screen.dpi : 160f;
            dpScale = dpi / 160f;
        }

        private void Update()
        {
            // Reset per-frame signals
            vcdAck = false;
            emergencyTap = false;
            cameraSwipe = 0;
            cameraPinch = Vector2.zero;
            cameraPan = Vector2.zero;

            for (int i = 0; i < Input.touchCount; i++)
            {
                Touch t = Input.GetTouch(i);
                ProcessTouch(t);
            }

            // Horn is based on finger tracking
            hornDown = hornFingerID >= 0 && IsFingerActive(hornFingerID);
            if (hornFingerID >= 0 && !IsFingerActive(hornFingerID))
                hornFingerID = -1;
        }

        private void ProcessTouch(Touch t)
        {
            Vector2 pos = t.position;
            float screenW = Screen.width;
            float screenH = Screen.height;

            // Convert to dp
            float xDp = pos.x / dpScale;
            float yDp = pos.y / dpScale;
            float wDp = screenW / dpScale;
            float hDp = screenH / dpScale;

            bool isRight = hand == ControlHand.Right;

            // TE slider zone: right edge (or left if left-handed)
            float teEdge = isRight ? wDp - sliderWidth : sliderWidth;
            bool inTeZone = isRight ? xDp > teEdge : xDp < sliderWidth;
            // Brake slider zone: next to TE
            float brakeEdge = isRight ? wDp - sliderWidth * 2f : sliderWidth * 2f;
            bool inBrakeZone = isRight
                ? xDp > brakeEdge && xDp <= teEdge
                : xDp >= sliderWidth && xDp < brakeEdge;

            // Horn zone: center bottom 30%
            bool inHornZone = yDp < hDp * 0.3f
                && xDp > wDp * 0.3f && xDp < wDp * 0.7f;

            // VCD zone: just above horn
            bool inVcdZone = yDp >= hDp * 0.3f && yDp < hDp * 0.4f
                && xDp > wDp * 0.35f && xDp < wDp * 0.65f;

            // Camera viewport: everything else
            bool inViewport = !inTeZone && !inBrakeZone && !inHornZone && !inVcdZone;

            switch (t.phase)
            {
                case TouchPhase.Began:
                    if (inTeZone && teFingerID < 0)
                    {
                        teFingerID = t.fingerId;
                        teAnchorY = yDp;
                        teStartValue = teLever;
                    }
                    else if (inBrakeZone && brakeFingerID < 0)
                    {
                        brakeFingerID = t.fingerId;
                        brakeAnchorY = yDp;
                        brakeStartValue = brakeLever;

                        // Double-tap detection
                        if (Time.unscaledTime - lastBrakeTapTime < DoubleTapWindow)
                            emergencyTap = true;
                        lastBrakeTapTime = Time.unscaledTime;
                    }
                    else if (inHornZone && hornFingerID < 0)
                    {
                        hornFingerID = t.fingerId;
                    }
                    else if (inVcdZone)
                    {
                        vcdAck = true;
                    }
                    else if (inViewport && swipeFingerID < 0)
                    {
                        swipeFingerID = t.fingerId;
                        swipeStart = pos;
                    }
                    break;

                case TouchPhase.Moved:
                    if (t.fingerId == teFingerID)
                    {
                        float deltaY = (yDp - teAnchorY) / (hDp * 0.4f); // 40% of screen = full range
                        teLever = Mathf.Clamp01(teStartValue + deltaY);
                    }
                    else if (t.fingerId == brakeFingerID)
                    {
                        float deltaY = (brakeAnchorY - yDp) / (hDp * 0.4f);
                        brakeLever = Mathf.Clamp01(brakeStartValue + deltaY);
                    }
                    else if (t.fingerId == swipeFingerID && inViewport)
                    {
                        float dx = pos.x - swipeStart.x;
                        if (Mathf.Abs(dx) > SwipeThreshold * dpScale)
                        {
                            cameraSwipe = dx > 0 ? 1 : -1;
                            swipeFingerID = -1; // consumed
                        }
                    }
                    break;

                case TouchPhase.Ended:
                case TouchPhase.Canceled:
                    if (t.fingerId == teFingerID) teFingerID = -1;
                    if (t.fingerId == brakeFingerID) brakeFingerID = -1;
                    if (t.fingerId == hornFingerID) hornFingerID = -1;
                    if (t.fingerId == swipeFingerID) swipeFingerID = -1;
                    break;
            }
        }

        private bool IsFingerActive(int fingerID)
        {
            for (int i = 0; i < Input.touchCount; i++)
            {
                if (Input.GetTouch(i).fingerId == fingerID)
                    return true;
            }
            return false;
        }

        /// <summary>
        /// Build TrainInputs from current touch state for SimulationDriver.
        /// </summary>
        public GameInput ToGameInput()
        {
            return new GameInput
            {
                leverUp = teLever > 0.02f,
                leverDown = false,
                brakeApply = brakeLever > 0.02f,
                brakeRelease = brakeLever < 0.02f && brakeFingerID >= 0,
                horn = hornDown,
                vcdAck = vcdAck,
                emergency = emergencyTap,
                teLeverValue = teLever,
                brakeLeverValue = brakeLever
            };
        }
    }
}
