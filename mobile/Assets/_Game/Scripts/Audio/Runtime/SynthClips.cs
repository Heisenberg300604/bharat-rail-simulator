// SynthClips — the web audio engine's synthesized sounds, rendered ONCE into AudioClips at start
// (web audioEngine.js makeBrownNoise / makeWhiteNoise / makeSynthImpact / makeSqueal / hornSynth /
// makeSea / playThump / the brake hiss, blower and compressor fallbacks).
//
// On the web these are live node chains (noise -> BiquadFilter -> gain, oscillators with LFOs). Their
// filters and LFOs never change at run time except where noted, so baking them costs nothing per frame:
// the filter runs once over the buffer here. Loops are made seamless (integer LFO/carrier cycles, or
// noise faded tail-into-head). Total memory: ~1.6 MB of PCM at 48 kHz.

using UnityEngine;

namespace BharatRailSim.Audio.Runtime
{
    public static class SynthClips
    {
        private static System.Random rng = new System.Random(20261212);
        private static float R() => (float)(rng.NextDouble() * 2.0 - 1.0);

        /// <summary>RBJ biquad, run in place over a buffer (web BiquadFilterNode: lowpass | highpass | bandpass).</summary>
        public static void Biquad(float[] d, int sr, string type, float freq, float q)
        {
            double w0 = 2 * Mathf.PI * freq / sr, cw = System.Math.Cos(w0), sw = System.Math.Sin(w0);
            double alpha = sw / (2 * q);
            double b0, b1, b2, a0 = 1 + alpha, a1 = -2 * cw, a2 = 1 - alpha;
            switch (type)
            {
                case "highpass": b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; break;
                case "bandpass": b0 = alpha; b1 = 0; b2 = -alpha; break; // constant 0 dB peak gain (web bandpass)
                default: b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; break;
            }
            b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
            double x1 = 0, x2 = 0, y1 = 0, y2 = 0;
            // two passes over a looped buffer settle the filter state, so the loop seam stays clean
            for (int pass = 0; pass < 2; pass++)
            {
                for (int i = 0; i < d.Length; i++)
                {
                    double x = d[i];
                    double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
                    x2 = x1; x1 = x; y2 = y1; y1 = y;
                    if (pass == 1) d[i] = (float)y;
                }
            }
        }

        private static AudioClip Make(string name, float[] d, int sr)
        {
            var clip = AudioClip.Create(name, d.Length, 1, sr, false);
            clip.SetData(d, 0);
            return clip;
        }

        /// <summary>Fade the last `fade` seconds into the first ones (equal power), shortening the loop.</summary>
        private static float[] Seamless(float[] s, int sr, float fade)
        {
            int X = Mathf.Min((int)(fade * sr), s.Length / 3);
            int L = s.Length - X;
            var o = new float[L];
            for (int j = 0; j < L; j++) o[j] = s[j + X];
            for (int j = L - X; j < L; j++)
            {
                int k = j - (L - X);
                float t = (float)k / X;
                // o[j] = s[j+X] fading out, the loop's head s[k] fading in (so o wraps to o[0] = s[X] cleanly)
                o[j] = s[j + X] * Mathf.Cos(t * Mathf.PI * 0.5f) + s[k] * Mathf.Sin(t * Mathf.PI * 0.5f);
            }
            return o;
        }

        /// <summary>web makeBrownNoise: rumble (never hiss), 0.25 s seamless loop crossfade.</summary>
        public static float[] Brown(int sr, float seconds)
        {
            var d = new float[(int)(sr * seconds)];
            float last = 0f;
            for (int i = 0; i < d.Length; i++)
            {
                last = (last + 0.02f * R()) / 1.02f;
                d[i] = last * 3.5f;
            }
            return Seamless(d, sr, 0.25f);
        }

        public static float[] White(int sr, float seconds)
        {
            var d = new float[(int)(sr * seconds)];
            for (int i = 0; i < d.Length; i++) d[i] = R();
            return d;
        }

        private static float[] Filtered(float[] src, int sr, string type, float freq, float q)
        {
            var d = (float[])src.Clone();
            Biquad(d, sr, type, freq, q);
            return d;
        }

        public static AudioClip BrownClip(int sr, float[] brown) => Make("synth-brown", brown, sr);

        /// <summary>Brake air hiss (A9 exhaust): white noise, high-passed at 2600 Hz.</summary>
        public static AudioClip Hiss(int sr, float[] white) => Make("synth-hiss", Filtered(white, sr, "highpass", 2600, 0.7f), sr);

        /// <summary>Traction-motor blower fallback: brown noise band-passed at 420 Hz (web 380 + 160·TE, fixed here).</summary>
        public static AudioClip Blower(int sr, float[] brown) => Make("synth-blower", Filtered(brown, sr, "bandpass", 420, 0.7f), sr);

        /// <summary>
        /// Compressor fallback: brown noise low-passed at 220 Hz, chugging with the web's 6.5 Hz square LFO
        /// (its LFO amount equals the base gain, so the level swings 0 … 2× base). Loop = 26 LFO cycles.
        /// </summary>
        public static AudioClip Compressor(int sr, float[] brown)
        {
            int n = (int)(sr * 26 / 6.5f); // 4 s
            var d = new float[n];
            for (int i = 0; i < n; i++) d[i] = brown[i % brown.Length];
            Biquad(d, sr, "lowpass", 220, 0.7f);
            for (int i = 0; i < n; i++)
            {
                float ph = (i * 6.5f / sr) % 1f;
                d[i] *= ph < 0.5f ? 2f : 0f;
            }
            return Make("synth-compressor", d, sr);
        }

        /// <summary>web makeSynthImpact: one wheel over a joint (steel crack + ring + sleeper thud).</summary>
        public static AudioClip Impact(int sr, int variant, bool heavy)
        {
            int len = (int)(sr * 0.32f);
            var d = new float[len];
            float f1 = new[] { 620f, 560f, 690f, 590f }[variant % 4] * (heavy ? 0.8f : 1f);
            float f2 = new[] { 1480f, 1710f, 1390f, 1620f }[variant % 4] * (heavy ? 0.85f : 1f);
            float lp = 0f;
            for (int i = 0; i < len; i++)
            {
                float t = (float)i / sr;
                lp += (R() - lp) * 0.35f;
                float crack = lp * Mathf.Exp(-t * 160f);
                float ring = (Mathf.Sin(2 * Mathf.PI * f1 * t) * 0.5f + Mathf.Sin(2 * Mathf.PI * f2 * t) * 0.22f) * Mathf.Exp(-t * 42f);
                float thud = Mathf.Sin(2 * Mathf.PI * (78f - 25f * t) * t) * Mathf.Exp(-t * 26f) * (heavy ? 1.3f : 0.95f);
                d[i] = (crack * 0.9f + ring * 0.55f + thud) * 0.6f;
            }
            return Make((heavy ? "synth-frog-" : "synth-joint-") + variant, d, sr);
        }

        /// <summary>
        /// web makeSqueal: sines at `freqs` (gains 0.5/(i+1)) with a 5.3 Hz ±25 Hz vibrato. The loop holds a
        /// whole number of vibrato cycles and each carrier is nudged to a whole number of cycles, so it is seamless.
        /// </summary>
        public static AudioClip Squeal(int sr, float[] freqs, string name)
        {
            const float lfo = 5.3f, dev = 25f;
            float L = 20f / lfo; // 3.77 s
            int n = (int)(L * sr);
            L = (float)n / sr;
            float lfoHz = 20f / L;
            var d = new float[n];
            for (int k = 0; k < freqs.Length; k++)
            {
                float f = Mathf.Round(freqs[k] * L) / L;
                float g = 0.5f / (k + 1);
                for (int i = 0; i < n; i++)
                {
                    float t = (float)i / sr;
                    // FM: phase = 2πft + (dev/lfo)·(1 − cos 2π·lfo·t)
                    float ph = 2 * Mathf.PI * f * t + dev / lfoHz * (1f - Mathf.Cos(2 * Mathf.PI * lfoHz * t));
                    d[i] += g * Mathf.Sin(ph);
                }
            }
            return Make(name, d, sr);
        }

        /// <summary>web hornSynth: three sawtooth chimes (311/370/466 Hz) through a 2200 Hz low-pass. 1 s loop.</summary>
        public static AudioClip Horn(int sr, float[] freqs)
        {
            int n = sr;
            var d = new float[n];
            foreach (float f0 in freqs)
            {
                float f = Mathf.Round(f0); // whole cycles in 1 s
                for (int i = 0; i < n; i++)
                {
                    float ph = (i * f / sr) % 1f;
                    d[i] += 2f * ph - 1f;
                }
            }
            Biquad(d, sr, "lowpass", 2200, 0.7f);
            return Make("synth-horn", d, sr);
        }

        /// <summary>
        /// web makeSea: brown noise low-passed at 900 Hz, swelling with a 0.09 Hz "wave" (gain 0.55 ± 0.45).
        /// Loop = one whole wave (11.1 s).
        /// </summary>
        public static AudioClip Sea(int sr, float[] brown)
        {
            int n = (int)(sr / 0.09f);
            var d = new float[n];
            for (int i = 0; i < n; i++) d[i] = brown[i % brown.Length];
            Biquad(d, sr, "lowpass", 900, 0.7f);
            for (int i = 0; i < n; i++) d[i] *= 0.55f + 0.45f * Mathf.Sin(2 * Mathf.PI * i / n);
            return Make("synth-sea", d, sr);
        }

        /// <summary>
        /// web playThump: the air-pressure thump of a close pass. Two bursts mixed: brown noise low-passed at
        /// 130 Hz (peak 0.9, decay 0.18 s) and white noise band-passed at 900 Hz (peak 0.22, decay 0.35 s),
        /// both rising over 30 ms and decaying from 50 ms. Level = 1; the caller scales it.
        /// </summary>
        public static AudioClip Thump(int sr, float[] brown, float[] white)
        {
            int n = (int)(sr * (0.35f * 6 + 0.2f));
            var a = new float[n];
            var b = new float[n];
            int off = rng.Next(0, sr);
            for (int i = 0; i < n; i++)
            {
                a[i] = brown[(i + off) % brown.Length];
                b[i] = white[(i + off) % white.Length];
            }
            Biquad(a, sr, "lowpass", 130, 0.7f);
            Biquad(b, sr, "bandpass", 900, 0.7f);
            var d = new float[n];
            for (int i = 0; i < n; i++)
            {
                float t = (float)i / sr;
                float ea = Env(t, 0.9f, 0.18f), eb = Env(t, 0.22f, 0.35f);
                d[i] = a[i] * ea + b[i] * eb;
            }
            return Make("synth-thump", d, sr);
        }

        private static float Env(float t, float peak, float decay)
        {
            if (t < 0.03f) return peak * t / 0.03f;
            if (t < 0.05f) return peak;
            return peak * Mathf.Exp(-(t - 0.05f) / decay);
        }

        /// <summary>A short silent looping clip: gives a generator source (OnAudioFilterRead) something to play.</summary>
        public static AudioClip Silence(int sr) => Make("synth-silence", new float[Mathf.Max(256, sr / 10)], sr);
    }
}
