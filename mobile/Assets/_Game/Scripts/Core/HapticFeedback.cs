// HapticFeedback — vibration patterns for driving events per mobile/CLAUDE.md §6.4, Android only.
//
// Cheap by design: the Vibrator service and the VibrationEffect class are looked up once and kept; a UI tick uses
// the system's predefined EFFECT_TICK (API 29+, tuned by the phone maker, ~10 ms), the rest are short waveforms.
// Nothing vibrates when settings.haptics is off, in the Editor, or on desktop. Ticks closer than 40 ms apart are
// dropped (a lever dragged fast through detents would otherwise buzz continuously).

using UnityEngine;

namespace BharatRailSim.Core
{
    public enum HapticPattern
    {
        RailJoint,      // single tick, light
        Turnout,        // double tick, medium
        HornPress,      // single bump, medium
        WheelSlip,      // rapid vibration, strong
        EmergencyBrake, // long rumble, strong
        StationStop,    // success pattern, medium
        Overspeed,      // pulsing, medium
        SPAD,           // strong burst
        KavachBrake,    // continuous rumble, strong
        UiTick,         // a control clicking into a detent / a UI choice: the lightest tick
    }

    public static class HapticFeedback
    {
        private static bool enabled = true;
        private static float lastTick = -1f;

        /// <summary>Master switch on top of settings.haptics (tests).</summary>
        public static void SetEnabled(bool on) => enabled = on;

        /// <summary>True when the player has haptics on (GameSettings.haptics).</summary>
        public static bool Wanted
        {
            get
            {
                if (!enabled) return false;
                var gm = GameManager.Instance;
                return gm == null || gm.State.settings.haptics;
            }
        }

        public static void Play(HapticPattern pattern)
        {
            if (!Wanted) return;
            if (pattern == HapticPattern.UiTick || pattern == HapticPattern.RailJoint)
            {
                float now = Time.unscaledTime;
                if (now - lastTick < 0.04f) return;
                lastTick = now;
            }
#if UNITY_ANDROID && !UNITY_EDITOR
            PlayAndroid(pattern);
#endif
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        private static AndroidJavaObject vibrator;
        private static AndroidJavaClass effectClass;
        private static bool initTried, broken;

        private static bool Init()
        {
            if (initTried) return !broken;
            initTried = true;
            try
            {
                using var unityPlayer = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = unityPlayer.GetStatic<AndroidJavaObject>("currentActivity");
                vibrator = activity.Call<AndroidJavaObject>("getSystemService", "vibrator");
                effectClass = new AndroidJavaClass("android.os.VibrationEffect");
                broken = vibrator == null || !vibrator.Call<bool>("hasVibrator");
            }
            catch
            {
                broken = true;
            }
            return !broken;
        }

        private static void PlayAndroid(HapticPattern pattern)
        {
            if (!Init()) return;
            try
            {
                if (pattern == HapticPattern.UiTick)
                {
                    // VibrationEffect.EFFECT_TICK = 2 (API 29)
                    using var tick = effectClass.CallStatic<AndroidJavaObject>("createPredefined", 2);
                    vibrator.Call("vibrate", tick);
                    return;
                }

                long[] timings;
                int[] amplitudes;
                switch (pattern)
                {
                    case HapticPattern.RailJoint: timings = new long[] { 0, 15 }; amplitudes = new int[] { 0, 60 }; break;
                    case HapticPattern.Turnout: timings = new long[] { 0, 15, 30, 15 }; amplitudes = new int[] { 0, 100, 0, 100 }; break;
                    case HapticPattern.HornPress: timings = new long[] { 0, 30 }; amplitudes = new int[] { 0, 120 }; break;
                    case HapticPattern.WheelSlip: timings = new long[] { 0, 10, 10, 10, 10, 10, 10, 10 }; amplitudes = new int[] { 0, 180, 0, 180, 0, 180, 0, 180 }; break;
                    case HapticPattern.EmergencyBrake: timings = new long[] { 0, 300 }; amplitudes = new int[] { 0, 255 }; break;
                    case HapticPattern.StationStop: timings = new long[] { 0, 20, 40, 40 }; amplitudes = new int[] { 0, 80, 0, 120 }; break;
                    case HapticPattern.Overspeed: timings = new long[] { 0, 50, 100, 50 }; amplitudes = new int[] { 0, 100, 0, 100 }; break;
                    case HapticPattern.SPAD: timings = new long[] { 0, 100 }; amplitudes = new int[] { 0, 255 }; break;
                    case HapticPattern.KavachBrake: timings = new long[] { 0, 500 }; amplitudes = new int[] { 0, 200 }; break;
                    default: return;
                }
                using var effect = effectClass.CallStatic<AndroidJavaObject>("createWaveform", timings, amplitudes, -1);
                vibrator.Call("vibrate", effect);
            }
            catch
            {
                broken = true; // never retry a failing JNI call every frame
            }
        }

        // Referenced so the Android build adds the VIBRATE permission to the manifest.
        [UnityEngine.Scripting.Preserve]
        private static void PermissionAnchor() => Handheld.Vibrate();
#endif
    }
}
