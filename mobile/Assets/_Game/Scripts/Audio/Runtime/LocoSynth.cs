// LocoSynth — the loco's synthesized machinery, generated on the audio thread (OnAudioFilterRead):
//   * transformer hum: 100 Hz + 200/300/400 Hz partials at 0.55/0.30/0.16/0.06 (web HUM PeriodicWave);
//   * the WAP-7 three-phase converter "song" (web audioEngine.js inverter): three triangle oscillators
//     (carrier f0 = motorHz × pulses, sidebands f0 ∓ 2·motorHz, gains 0.55/0.22/0.22) through a 900 Hz
//     band-pass (Q 0.4). Within a pulse mode the pitch glides (time constant 50 ms); when the converter
//     changes mode it jumps (web setV), which is what makes it "sing" in steps. Tones from
//     RailAcoustics.InverterTone (web railAcoustics.inverterTone).
// Both feed the loco bus on the web; here the bus gain is folded into the per-sample gain and the bus
// low-pass is the AudioLowPassFilter added after this component on the same GameObject.
// Cost: 7 oscillators + one biquad per output sample, ~0.2 ms per 10 ms DSP block on a phone core.

using UnityEngine;

namespace BharatRailSim.Audio.Runtime
{
    [RequireComponent(typeof(AudioSource))]
    public sealed class LocoSynth : MonoBehaviour
    {
        // set from the main thread (floats are written atomically; a torn update between fields only
        // matters for one 10 ms block)
        public volatile float humTarget, humTau = 0.4f;
        public volatile float invTarget, invTau = 0.08f;
        public volatile float busGain = 1f;
        private volatile float f0T = 200f, f1T = 200f, f2T = 200f;
        private volatile int jump; // incremented when the pulse mode changes: frequencies snap

        private int sr;
        private double humPh, ph0, ph1, ph2;
        private float hum, inv, bg = 1f, f0 = 200f, f1 = 200f, f2 = 200f;
        private int seenJump;
        // band-pass biquad (900 Hz, Q 0.4)
        private float b0, b2, a1, a2, x1, x2, y1, y2;
        public bool Silent => humTarget <= 1e-5f && invTarget <= 1e-5f && hum < 1e-5f && inv < 1e-5f;

        private void Awake()
        {
            sr = AudioSettings.outputSampleRate;
            double w0 = 2 * Mathf.PI * 900.0 / sr, alpha = System.Math.Sin(w0) / (2 * 0.4), a0 = 1 + alpha;
            b0 = (float)(alpha / a0);
            b2 = (float)(-alpha / a0);
            a1 = (float)(-2 * System.Math.Cos(w0) / a0);
            a2 = (float)((1 - alpha) / a0);
        }

        /// <summary>Set the converter tone. `modeChanged`: the pulse pattern switched, so the pitch jumps.</summary>
        public void SetTone(float carrier, float lower, float upper, bool modeChanged)
        {
            f0T = carrier;
            f1T = lower;
            f2T = upper;
            if (modeChanged) jump++;
        }

        private static float Tri(double ph)
        {
            float p = (float)(ph - System.Math.Floor(ph));
            return p < 0.5f ? 4f * p - 1f : 3f - 4f * p;
        }

        private void OnAudioFilterRead(float[] data, int channels)
        {
            int frames = data.Length / channels;
            float dt = 1f / sr;
            float kHum = 1f - Mathf.Exp(-dt / Mathf.Max(1e-3f, humTau));
            float kInv = 1f - Mathf.Exp(-dt / Mathf.Max(1e-3f, invTau));
            float kF = 1f - Mathf.Exp(-dt / 0.05f);
            float kB = 1f - Mathf.Exp(-dt / 0.12f);
            float ht = humTarget, it = invTarget, bt = busGain;
            float t0 = f0T, t1 = f1T, t2 = f2T;
            if (jump != seenJump)
            {
                seenJump = jump;
                f0 = t0; f1 = t1; f2 = t2;
            }
            // fully silent and settled: write silence cheaply
            if (ht <= 1e-6f && it <= 1e-6f && hum < 1e-6f && inv < 1e-6f)
            {
                hum = inv = 0f;
                System.Array.Clear(data, 0, data.Length);
                return;
            }
            double invSr = 1.0 / sr;
            for (int i = 0; i < frames; i++)
            {
                hum += (ht - hum) * kHum;
                inv += (it - inv) * kInv;
                bg += (bt - bg) * kB;
                f0 += (t0 - f0) * kF;
                f1 += (t1 - f1) * kF;
                f2 += (t2 - f2) * kF;

                humPh += 100.0 * invSr;
                if (humPh >= 1.0) humPh -= 1.0;
                double w = 2 * System.Math.PI * humPh;
                float h = 0.55f * (float)System.Math.Sin(w) + 0.30f * (float)System.Math.Sin(2 * w)
                        + 0.16f * (float)System.Math.Sin(3 * w) + 0.06f * (float)System.Math.Sin(4 * w);

                float x = 0f;
                if (inv > 1e-6f || it > 1e-6f)
                {
                    ph0 += f0 * invSr; if (ph0 >= 1.0) ph0 -= System.Math.Floor(ph0);
                    ph1 += f1 * invSr; if (ph1 >= 1.0) ph1 -= System.Math.Floor(ph1);
                    ph2 += f2 * invSr; if (ph2 >= 1.0) ph2 -= System.Math.Floor(ph2);
                    x = (0.55f * Tri(ph0) + 0.22f * Tri(ph1) + 0.22f * Tri(ph2)) * inv;
                }
                float y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
                x2 = x1; x1 = x; y2 = y1; y1 = y;

                float s = (h * hum + y) * bg;
                for (int c = 0; c < channels; c++) data[i * channels + c] = s;
            }
        }
    }
}
