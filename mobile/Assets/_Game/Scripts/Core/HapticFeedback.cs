// HapticFeedback — vibration patterns for driving events per §6.4.
// Uses Android VibrationEffect API via JNI; falls back to Handheld.Vibrate.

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
        KavachBrake     // continuous rumble, strong
    }

    public static class HapticFeedback
    {
        private static bool enabled = true;

        public static void SetEnabled(bool on) => enabled = on;

        public static void Play(HapticPattern pattern)
        {
            if (!enabled) return;

#if UNITY_ANDROID && !UNITY_EDITOR
            PlayAndroid(pattern);
#elif UNITY_IOS && !UNITY_EDITOR
            PlayiOS(pattern);
#endif
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        private static void PlayAndroid(HapticPattern pattern)
        {
            try
            {
                using var unityPlayer = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = unityPlayer.GetStatic<AndroidJavaObject>("currentActivity");
                using var vibrator = activity.Call<AndroidJavaObject>("getSystemService", "vibrator");

                long[] timings;
                int[] amplitudes;

                switch (pattern)
                {
                    case HapticPattern.RailJoint:
                        timings = new long[] { 0, 15 };
                        amplitudes = new int[] { 0, 60 };
                        break;
                    case HapticPattern.Turnout:
                        timings = new long[] { 0, 15, 30, 15 };
                        amplitudes = new int[] { 0, 100, 0, 100 };
                        break;
                    case HapticPattern.HornPress:
                        timings = new long[] { 0, 30 };
                        amplitudes = new int[] { 0, 120 };
                        break;
                    case HapticPattern.WheelSlip:
                        timings = new long[] { 0, 10, 10, 10, 10, 10, 10, 10 };
                        amplitudes = new int[] { 0, 180, 0, 180, 0, 180, 0, 180 };
                        break;
                    case HapticPattern.EmergencyBrake:
                        timings = new long[] { 0, 300 };
                        amplitudes = new int[] { 0, 255 };
                        break;
                    case HapticPattern.StationStop:
                        timings = new long[] { 0, 20, 40, 40 };
                        amplitudes = new int[] { 0, 80, 0, 120 };
                        break;
                    case HapticPattern.Overspeed:
                        timings = new long[] { 0, 50, 100, 50 };
                        amplitudes = new int[] { 0, 100, 0, 100 };
                        break;
                    case HapticPattern.SPAD:
                        timings = new long[] { 0, 100 };
                        amplitudes = new int[] { 0, 255 };
                        break;
                    case HapticPattern.KavachBrake:
                        timings = new long[] { 0, 500 };
                        amplitudes = new int[] { 0, 200 };
                        break;
                    default:
                        return;
                }

                // VibrationEffect.createWaveform (API 26+)
                using var effectClass = new AndroidJavaClass("android.os.VibrationEffect");
                using var effect = effectClass.CallStatic<AndroidJavaObject>(
                    "createWaveform", timings, amplitudes, -1);
                vibrator.Call("vibrate", effect);
            }
            catch
            {
                // Fallback
                Handheld.Vibrate();
            }
        }
#endif

#if UNITY_IOS && !UNITY_EDITOR
        private static void PlayiOS(HapticPattern pattern)
        {
            // iOS: use UIImpactFeedbackGenerator via native plugin (TODO)
            // For now, basic vibration
            Handheld.Vibrate();
        }
#endif
    }
}
