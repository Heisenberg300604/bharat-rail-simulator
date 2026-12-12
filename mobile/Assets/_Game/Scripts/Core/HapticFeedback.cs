// HapticFeedback — vibration patterns for driving events per mobile/CLAUDE.md §6.4, Android only.
// (A mobile-only feature: the web game has no vibration. HapticEvents decides WHEN; this file decides HOW.)
//
// Cheap by design: the Vibrator service and one VibrationEffect per pattern are built once and kept, so a pattern
// costs one JNI call. A UI tick uses the system's predefined EFFECT_TICK (API 29+, tuned by the phone maker); the
// rest are VibrationEffect.createWaveform(timings, amplitudes, -1) (API 26+); older phones get a plain
// vibrate(ms) of the pattern's on-time. Nothing vibrates when settings.haptics is off, in the Editor or on desktop.
//
// Never a constant buzz:
//   • each pattern has its own minimum interval (a lever dragged fast through detents, joints at speed);
//   • while a pattern is playing (+ a short gap) only a higher-priority one may cut in — vibrate() replaces the
//     running vibration, so a UI tick must not chop an emergency rumble;
//   • a duty budget (a leaky bucket of motor-on milliseconds: 1000 ms deep, refilling at 450 ms/s) drops the
//     low-priority patterns once it runs dry, so the motor is on less than half the time over any few seconds.
//     SPAD and emergency (priority ≥ 8) always play.
//
// -haptictest logs every pattern played or dropped, with the time and the caller's reason (Log = true).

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
        KavachBrake,    // continuous rumble, strong (re-fired every ~1 s by HapticEvents while Kavach brakes)
        UiTick,         // a control clicking into a detent / a UI choice: the lightest tick
    }

    public static class HapticFeedback
    {
        private const int Count = (int)HapticPattern.UiTick + 1;

        // Per pattern (HapticPattern order): waveform (off, on, off, on … ms) and amplitudes (1–255), priority,
        // minimum seconds between two plays.
        private static readonly long[][] Timings =
        {
            new long[] { 0, 14 },                                   // RailJoint
            new long[] { 0, 18, 45, 18 },                           // Turnout
            new long[] { 0, 35 },                                   // HornPress
            new long[] { 0, 12, 14, 12, 14, 12, 14, 12, 14, 12 },   // WheelSlip
            new long[] { 0, 260, 0, 220, 0, 200 },                  // EmergencyBrake: 680 ms, fading
            new long[] { 0, 25, 70, 45 },                           // StationStop: short-long "ta-daa"
            new long[] { 0, 60, 110, 60 },                          // Overspeed: two pulses
            new long[] { 0, 110, 50, 110, 50, 160 },                // SPAD
            new long[] { 0, 450 },                                  // KavachBrake
            new long[] { 0, 10 },                                   // UiTick (API 26–28; 29+ uses EFFECT_TICK)
        };
        private static readonly int[][] Amplitudes =
        {
            new[] { 0, 55 },
            new[] { 0, 120, 0, 120 },
            new[] { 0, 130 },
            new[] { 0, 210, 0, 210, 0, 210, 0, 210, 0, 210 },
            new[] { 0, 255, 0, 190, 0, 120 },
            new[] { 0, 90, 0, 150 },
            new[] { 0, 120, 0, 120 },
            new[] { 0, 255, 0, 255, 0, 255 },
            new[] { 0, 190 },
            new[] { 0, 40 },
        };
        private static readonly int[] Priority = { 1, 2, 3, 6, 8, 4, 5, 9, 7, 3 };
        private static readonly float[] MinInterval = { 0.25f, 0.3f, 0.25f, 0.45f, 1.0f, 2.0f, 1.2f, 1.5f, 0.8f, 0.04f };

        private const float BucketMax = 1000f, BucketRefill = 450f, Gap = 0.06f;

        private static readonly float[] lastPlayed = new float[Count];
        private static readonly int[] onMs = new int[Count];
        private static readonly float[] durationS = new float[Count];
        private static bool enabled = true;
        private static float busyUntil = -1f, bucket = BucketMax, bucketAt;
        private static int busyPriority;

        /// <summary>Plays / drops per pattern since start (self-test report).</summary>
        public static readonly int[] Played = new int[Count], Dropped = new int[Count];

        /// <summary>-haptictest: log every play and drop.</summary>
        public static bool Log;

        static HapticFeedback()
        {
            for (int p = 0; p < Count; p++)
            {
                long on = 0, total = 0;
                var t = Timings[p];
                for (int i = 0; i < t.Length; i++) { total += t[i]; if ((i & 1) == 1) on += t[i]; }
                onMs[p] = (int)on;
                durationS[p] = total / 1000f;
                lastPlayed[p] = -100f;
            }
        }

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

        public static void Play(HapticPattern pattern) => Play(pattern, null);

        /// <summary>Plays the pattern unless its interval, a stronger pattern still playing, or the duty budget says
        /// no. <c>reason</c> is only for the -haptictest log (pass a constant: no allocation).</summary>
        public static bool Play(HapticPattern pattern, string reason)
        {
            if (!Wanted) return false;
            int p = (int)pattern;
            float now = Time.unscaledTime;
            int pri = Priority[p];

            bucket = Mathf.Min(BucketMax, bucket + (now - bucketAt) * BucketRefill);
            bucketAt = now;

            string why = null;
            if (now - lastPlayed[p] < MinInterval[p]) why = "interval";
            else if (now < busyUntil && pri <= busyPriority) why = "busy";
            else if (pri < 8 && bucket < onMs[p]) why = "budget";
            if (why != null)
            {
                Dropped[p]++;
                if (Log && pattern != HapticPattern.UiTick)
                    Debug.Log($"[Haptics] t={now:0.00} drop {pattern} ({why}) reason={reason ?? "-"}");
                return false;
            }

            lastPlayed[p] = now;
            busyUntil = now + durationS[p] + Gap;
            busyPriority = pri;
            bucket -= onMs[p];
            Played[p]++;
            if (Log) Debug.Log($"[Haptics] t={now:0.00} play {pattern} ({onMs[p]} ms on) reason={reason ?? "-"}");
#if UNITY_ANDROID && !UNITY_EDITOR
            PlayAndroid(p);
#endif
            return true;
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        private static AndroidJavaObject vibrator;
        private static readonly AndroidJavaObject[] effects = new AndroidJavaObject[Count];
        private static readonly object[] vibrateArg = new object[1];
        private static readonly object[] legacyArg = new object[1];
        private static int sdk;
        private static bool initTried, broken;

        private static bool Init()
        {
            if (initTried) return !broken;
            initTried = true;
            try
            {
                using (var version = new AndroidJavaClass("android.os.Build$VERSION")) sdk = version.GetStatic<int>("SDK_INT");
                using var unityPlayer = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = unityPlayer.GetStatic<AndroidJavaObject>("currentActivity");
                vibrator = activity.Call<AndroidJavaObject>("getSystemService", "vibrator");
                broken = vibrator == null || !vibrator.Call<bool>("hasVibrator");
                if (!broken && sdk >= 26)
                {
                    using var effectClass = new AndroidJavaClass("android.os.VibrationEffect");
                    for (int p = 0; p < Count; p++)
                    {
                        // VibrationEffect.EFFECT_TICK = 2 (API 29)
                        effects[p] = p == (int)HapticPattern.UiTick && sdk >= 29
                            ? effectClass.CallStatic<AndroidJavaObject>("createPredefined", 2)
                            : effectClass.CallStatic<AndroidJavaObject>("createWaveform", Timings[p], Amplitudes[p], -1);
                    }
                }
            }
            catch
            {
                broken = true;
            }
            return !broken;
        }

        private static void PlayAndroid(int p)
        {
            if (!Init()) return;
            try
            {
                if (sdk >= 26 && effects[p] != null)
                {
                    vibrateArg[0] = effects[p];
                    vibrator.Call("vibrate", vibrateArg);
                }
                else
                {
                    // API < 26: no amplitudes; one buzz as long as the pattern's on-time
                    legacyArg[0] = (long)Mathf.Max(8, onMs[p]);
                    vibrator.Call("vibrate", legacyArg);
                }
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
