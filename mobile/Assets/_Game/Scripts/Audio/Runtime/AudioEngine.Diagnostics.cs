// AudioEngine (part 4): self-test instruments for desktop/dev builds (never on by default).
//   -audiolog            one line per second: speed, view, voices, joints scheduled, every audible loop
//                        with its level, one-shots and events of that second, output peak/RMS.
//   -audiorec <file.wav> record the mixed output (MasterTap on the AudioListener) to a 16-bit WAV.
//   -audioenv <time> <weather>  self-test only: start the drive at that time of day ("night", "dawn" …) and
//                        weather ("rain", "fog", "clear") to exercise the night / rain / thunder sounds.
//   -audiohorn           with -autodrive: hold the horn at 20–22.5 s, 33–34 s and 43.6–44.8 s of play
//                        (the last falls in the coach view of the camera tour: the in-coach horn).

using System.Collections.Generic;
using System.Globalization;
using System.Text;
using BharatRailSim.Audio.Runtime;
using UnityEngine;

namespace BharatRailSim.Core
{
    public partial class AudioEngine
    {
        private bool logOn, hornTest;
        private string recPath, logPath;
        private float logT, playT;
        private int lastJoints, lastSkipped, lastSteals;
        private readonly StringBuilder sb = new StringBuilder(1024);
        private readonly Dictionary<string, int> evCount = new Dictionary<string, int>();
        private System.IO.StreamWriter logFile;

        private static void ApplyTestEnvironment()
        {
            var args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i + 2 < args.Length; i++)
                if (args[i] == "-audioenv" && GameManager.Instance != null)
                {
                    GameManager.Instance.State.settings.timeOfDay = args[i + 1];
                    GameManager.Instance.State.settings.weather = args[i + 2];
                    Debug.Log($"[Audio] test environment: {args[i + 1]}, {args[i + 2]}");
                }
        }

        private void ParseArgs()
        {
            var args = System.Environment.GetCommandLineArgs();
            string autoDir = null;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "-audiolog") logOn = true;
                if (args[i] == "-audiohorn") hornTest = true;
                if (args[i] == "-audiorec" && i + 1 < args.Length) recPath = args[i + 1];
                if (args[i] == "-autodrive" && i + 1 < args.Length) autoDir = args[i + 1];
            }
            if (logOn && autoDir != null)
            {
                try
                {
                    System.IO.Directory.CreateDirectory(autoDir);
                    logPath = System.IO.Path.Combine(autoDir, "audio.log");
                    logFile = new System.IO.StreamWriter(logPath, false) { AutoFlush = true };
                }
                catch (System.Exception e) { Debug.LogWarning("[Audio] log file: " + e.Message); }
            }
            if (logOn) Debug.Log($"[Audio] engine up: {sr} Hz, DSP buffer {DspBuffer()}, real voices {AudioSettings.GetConfiguration().numRealVoices}, rec {(recPath ?? "off")}");
        }

        private static string DspBuffer()
        {
            AudioSettings.GetDSPBufferSize(out int len, out int num);
            return len + "x" + num;
        }

        private void CountEvent(string a, string b = null)
        {
            if (!logOn) return;
            string k = b == null ? a : a + ":" + b;
            evCount.TryGetValue(k, out int n);
            evCount[k] = n + 1;
        }

        private void CountEvent(AudioClip clip)
        {
            if (logOn && clip != null) CountEvent(clip.name);
        }

        /// <summary>-audiohorn: press the horn at fixed times of the self-test drive.</summary>
        private void SelfTestInput()
        {
            if (G == null || G.screen != GameScreen.Driving) return;
            playT += Time.unscaledDeltaTime;
            if (!hornTest) return;
            if ((playT > 20f && playT < 22.5f) || (playT > 33f && playT < 34f) || (playT > 43.6f && playT < 44.8f)) G.input.horn = true;
        }

        /// <summary>Active voices: sources that are playing (or scheduled) right now.</summary>
        public int ActiveVoices
        {
            get
            {
                double n = AudioSettings.dspTime;
                int c = jointPool.Active(n) + shotPool.Active(n);
                for (int i = 0; i < loops.Count; i++) if (loops[i].Playing) c++;
                if (locoSynthSrc.src.isPlaying) c++;
                if (hornSrc.src.isPlaying) c++;
                if (announceSrc.src.isPlaying) c++;
                return c;
            }
        }

        private void Diagnostics()
        {
            if (!logOn) return;
            logT += Time.unscaledDeltaTime;
            if (logT < 1f) return;
            logT = 0f;
            var ci = CultureInfo.InvariantCulture;
            sb.Clear();
            sb.Append("[Audio] t=").Append(playT.ToString("0.0", ci));
            if (run == null || run.train == null) sb.Append(" (no run)");
            else
            {
                sb.Append(" v=").Append((run.train.speedMpsD * 3.6).ToString("0.0", ci)).Append("km/h");
                sb.Append(" s=").Append(run.train.routeDistanceD.ToString("0", ci));
            }
            sb.Append(paused ? " PAUSED" : "").Append(" view=").Append(rig != null ? rig.mode.ToString() : "?").Append('/').Append(pKey);
            sb.Append(" L=(").Append(L.s.ToString("0", ci)).Append(',').Append(L.lat.ToString("0.0", ci)).Append(',').Append(L.h.ToString("0.0", ci)).Append(L.ext ? ",ext)" : ",in)");
            sb.Append(" voices=").Append(ActiveVoices);
            sb.Append(" joints=+").Append(JointsScheduled - lastJoints).Append('(').Append(JointsScheduled).Append(')');
            if (JointsSkipped != lastSkipped) sb.Append(" skipped=+").Append(JointsSkipped - lastSkipped);
            if (jointPool.Steals != lastSteals) sb.Append(" stolen=+").Append(jointPool.Steals - lastSteals);
            lastSteals = jointPool.Steals;
            lastJoints = JointsScheduled;
            lastSkipped = JointsSkipped;
            sb.Append(" buses t/l/a=").Append(trainBus.gain.ToString("0.00", ci)).Append('/').Append(locoBus.gain.ToString("0.00", ci))
              .Append('/').Append(ambBus.gain.ToString("0.00", ci)).Append(" lp=").Append(trainBus.lp.ToString("0", ci));
            sb.Append(" env night=").Append(envNight.ToString("0.00", ci)).Append(" rain=").Append(envRain.ToString("0.00", ci));
            sb.Append(" synth hum=").Append(locoSynth.humTarget.ToString("0.000", ci)).Append(" inv=").Append(locoSynth.invTarget.ToString("0.000", ci))
              .Append('@').Append(tone.freq.ToString("0", ci)).Append("Hz/").Append(tone.pulses).Append('p');
            sb.Append(" loops[");
            bool any = false;
            for (int i = 0; i < loops.Count; i++)
            {
                var v = loops[i];
                if (!v.Playing) continue;
                if (any) sb.Append(' ');
                any = true;
                sb.Append(v.key).Append('=').Append((v.level * (v.bus != null ? v.bus.gain : 1f)).ToString("0.000", ci));
                if (Mathf.Abs(v.rate - 1f) > 0.005f) sb.Append('x').Append(v.rate.ToString("0.00", ci));
            }
            sb.Append(']');
            if (hornPlayer.Sounding) sb.Append(" HORN");
            if (clipHorn.Active) sb.Append(" HORN(clip").Append(hornOnMaster ? ",onboard)" : ")");
            if (evCount.Count > 0)
            {
                sb.Append(" ev[");
                bool f = true;
                foreach (var kv in evCount) { if (!f) sb.Append(' '); f = false; sb.Append(kv.Key); if (kv.Value > 1) sb.Append('x').Append(kv.Value); }
                sb.Append(']');
                evCount.Clear();
            }
            sb.Append(" groups[").Append(string.Join(",", bank.demandRequested)).Append(']');
            if (tap != null)
            {
                tap.ReadMeters(out float pk, out float rms, out long frames);
                sb.Append(" out peak=").Append(Db(pk)).Append("dB rms=").Append(Db(rms)).Append("dB frames=").Append(frames);
                if (tap.RecordingPath != null) sb.Append(" rec=").Append(tap.RecordedFrames);
            }
            else sb.Append(" out=(no listener)");
            var line = sb.ToString();
            Debug.Log(line);
            logFile?.WriteLine(line);
        }

        private static string Db(float x) => x <= 1e-6f ? "-inf" : (20f * Mathf.Log10(x)).ToString("0.0", CultureInfo.InvariantCulture);

        private void FinishDiagnostics()
        {
            if (tap != null && tap.RecordingPath != null)
            {
                tap.StopRecording();
                Debug.Log($"[Audio] recorded {tap.RecordedFrames} frames ({tap.RecordedFrames / (float)sr:0.0} s) to {tap.RecordingPath}");
            }
            logFile?.Dispose();
            logFile = null;
        }

        private void OnApplicationQuit() { FinishDiagnostics(); }
    }
}
