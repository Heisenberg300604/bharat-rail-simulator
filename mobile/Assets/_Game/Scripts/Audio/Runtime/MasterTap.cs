// MasterTap — the end of the mix, on the AudioListener's GameObject (OnAudioFilterRead sees the whole
// mixed output there). Ports the web master chain (audioEngine.js init):
//   * tunnel slap-back echo: 75 ms delay, feedback 0.42 through a 2400 Hz low-pass, send 0.5 × enclosure
//     (on the web only the train and loco buses feed it; here the whole mix does, but in a tunnel the
//     outside ambience is already down 88 %);
//   * limiter: DynamicsCompressor threshold −9 dB, ratio 10, attack 3 ms, release 200 ms.
// Also the self-test instruments: peak/RMS meters for -audiolog and a WAV recorder for -audiorec.
// Cost: a few multiply-adds per sample (< 0.1 ms per 10 ms block).

using System.IO;
using UnityEngine;

namespace BharatRailSim.Audio.Runtime
{
    [DefaultExecutionOrder(200)]
    public sealed class MasterTap : MonoBehaviour
    {
        public volatile float echoSend;          // 0 … 0.5
        public bool limiter = true;

        private int sr;
        // echo
        private float[] delay;
        private int dw;
        private int delayLen;
        private float send, lpY, lpK, sendK;
        // limiter
        private float env, lgain = 1f, atk, rel;
        private const float Threshold = 0.3548f; // −9 dB
        // meters (read and reset by the main thread)
        private readonly object meterGate = new object();
        private float peak;
        private double sumSq;
        private long meterFrames, totalFrames;
        public long TotalFrames { get { lock (meterGate) return totalFrames; } }

        // recorder
        private readonly object recGate = new object();
        private float[] ring;
        private int ringW, ringR, ringCount, recChannels = 2;
        private FileStream rec;
        private long recFrames;
        private string recPath;

        private void Awake()
        {
            sr = AudioSettings.outputSampleRate;
            delayLen = Mathf.Max(1, (int)(0.075f * sr));
            delay = new float[delayLen];
            lpK = 1f - Mathf.Exp(-2f * Mathf.PI * 2400f / sr);
            sendK = 1f - Mathf.Exp(-1f / (0.2f * sr)); // web setT(echoSend, …, 0.2)
            atk = 1f - Mathf.Exp(-1f / (0.003f * sr));
            rel = 1f - Mathf.Exp(-1f / (0.2f * sr));
        }

        /// <summary>Start writing the mixed output to a 16-bit WAV (self-test).</summary>
        public void StartRecording(string path)
        {
            lock (recGate)
            {
                if (rec != null) return;
                recPath = path;
                Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path)));
                rec = new FileStream(path, FileMode.Create, FileAccess.Write);
                rec.Write(new byte[44], 0, 44); // header written at the end
                ring = new float[sr * 2 * 4];   // 4 s of stereo
                ringW = ringR = ringCount = 0;
                recFrames = 0;
            }
        }

        public string RecordingPath => recPath;
        public long RecordedFrames => recFrames;

        /// <summary>Peak (linear) and RMS since the last call, and how many frames were mixed.</summary>
        public void ReadMeters(out float pk, out float rms, out long frames)
        {
            lock (meterGate)
            {
                pk = peak;
                rms = meterFrames > 0 ? (float)System.Math.Sqrt(sumSq / meterFrames) : 0f;
                frames = meterFrames;
                peak = 0f;
                sumSq = 0;
                meterFrames = 0;
            }
        }

        // Self-test runs (batch mode, or -mute) are silent on the speakers; meters and -audiorec still see the mix.
        private bool silent;
        private void Start()
        {
            silent = Application.isBatchMode || System.Array.IndexOf(System.Environment.GetCommandLineArgs(), "-mute") >= 0;
        }

        private void OnAudioFilterRead(float[] data, int channels)
        {
            Process(data, channels);
            if (silent) System.Array.Clear(data, 0, data.Length);
        }

        private void Process(float[] data, int channels)
        {
            int frames = data.Length / channels;
            float target = echoSend;
            float pk = 0f;
            double sq = 0;
            for (int i = 0; i < frames; i++)
            {
                int o = i * channels;
                // tunnel echo
                send += (target - send) * sendK;
                if (send > 1e-5f || lpY * lpY > 1e-12f)
                {
                    float mono = 0f;
                    for (int c = 0; c < channels; c++) mono += data[o + c];
                    mono /= channels;
                    float dOut = delay[dw];
                    lpY += (dOut - lpY) * lpK;
                    delay[dw] = mono * send + 0.42f * lpY;
                    dw = (dw + 1) % delayLen;
                    for (int c = 0; c < channels; c++) data[o + c] += lpY;
                }
                // limiter
                if (limiter)
                {
                    float a = 0f;
                    for (int c = 0; c < channels; c++) { float v = data[o + c]; if (v < 0) v = -v; if (v > a) a = v; }
                    env += (a - env) * (a > env ? atk : rel);
                    float g = env > Threshold ? Threshold * Mathf.Pow(env / Threshold, 0.1f) / env : 1f;
                    lgain += (g - lgain) * (g < lgain ? atk : rel);
                    for (int c = 0; c < channels; c++) data[o + c] *= lgain;
                }
                for (int c = 0; c < channels; c++)
                {
                    float v = data[o + c];
                    sq += v * v;
                    if (v < 0) v = -v;
                    if (v > pk) pk = v;
                }
            }
            lock (meterGate)
            {
                if (pk > peak) peak = pk;
                sumSq += sq / channels;
                meterFrames += frames;
                totalFrames += frames;
            }
            if (ring != null)
            {
                lock (recGate)
                {
                    if (ring == null) return;
                    recChannels = 2;
                    for (int i = 0; i < frames; i++)
                    {
                        if (ringCount + 2 > ring.Length) break; // main thread fell behind: drop
                        float l = data[i * channels], r = channels > 1 ? data[i * channels + 1] : l;
                        ring[ringW] = l; ringW = (ringW + 1) % ring.Length;
                        ring[ringW] = r; ringW = (ringW + 1) % ring.Length;
                        ringCount += 2;
                    }
                }
            }
        }

        private byte[] chunk = new byte[16384];

        /// <summary>Move recorded samples from the audio thread's ring to the file (main thread, each frame).</summary>
        private void Update() { Drain(); }

        private void Drain()
        {
            if (rec == null) return;
            lock (recGate)
            {
                while (ringCount > 0)
                {
                    int n = Mathf.Min(ringCount, chunk.Length / 2);
                    for (int i = 0; i < n; i++)
                    {
                        float v = Mathf.Clamp(ring[ringR], -1f, 1f);
                        short s = (short)(v * 32767f);
                        chunk[2 * i] = (byte)(s & 0xff);
                        chunk[2 * i + 1] = (byte)((s >> 8) & 0xff);
                        ringR = (ringR + 1) % ring.Length;
                    }
                    ringCount -= n;
                    rec.Write(chunk, 0, n * 2);
                    recFrames += n / 2;
                }
            }
        }

        /// <summary>Finish the WAV (header) and close it.</summary>
        public void StopRecording()
        {
            Drain();
            lock (recGate)
            {
                if (rec == null) return;
                long dataBytes = recFrames * recChannels * 2;
                rec.Seek(0, SeekOrigin.Begin);
                var w = new BinaryWriter(rec);
                w.Write(System.Text.Encoding.ASCII.GetBytes("RIFF"));
                w.Write((int)(36 + dataBytes));
                w.Write(System.Text.Encoding.ASCII.GetBytes("WAVEfmt "));
                w.Write(16);
                w.Write((short)1);
                w.Write((short)recChannels);
                w.Write(sr);
                w.Write(sr * recChannels * 2);
                w.Write((short)(recChannels * 2));
                w.Write((short)16);
                w.Write(System.Text.Encoding.ASCII.GetBytes("data"));
                w.Write((int)dataBytes);
                w.Flush();
                rec.Dispose();
                rec = null;
                ring = null;
            }
        }

        private void OnDestroy() { StopRecording(); }
        private void OnApplicationQuit() { StopRecording(); }
    }
}
