// HornPlayer — the player's horn with the recording's loop points, sample-accurate
// (web audioEngine.js hornStart / startHornVoice / hornStop).
//
// The web plays the horn recording from its start, loops [loopStart, loopEnd) (horns.json, measured
// on the recording) for as long as the horn is held, and on release crossfades over 45 ms into exactly
// `releaseS` of the recording's natural decay that follows loopEnd (fade the last 20 %), or, without a
// measured release, fades out over 120 ms. Unity's AudioSource has no loop region, so this plays the
// decoded samples itself on the audio thread (OnAudioFilterRead), with linear interpolation for the
// clip/output sample-rate ratio. The clip must be "Decompress On Load" so AudioClip.GetData works.
// Bus gain (loco bus, or 1 for the in-coach onboard horn that goes straight to the master) is folded in
// per sample; the bus low-pass is the AudioLowPassFilter after this component.

using UnityEngine;

namespace BharatRailSim.Audio.Runtime
{
    /// <summary>A decoded horn recording (mono) and its loop points in source frames.</summary>
    public sealed class HornPcm
    {
        public float[] data;
        public int frames;
        public int rate;          // the clip's sample rate
        public double loopStart, loopEnd;
        public float releaseS;
        public float duration => (float)frames / rate;

        /// <summary>Decode `clip` (Decompress On Load). Null when its samples cannot be read.</summary>
        public static HornPcm From(AudioClip clip, float loopStart, float loopEnd, float releaseS)
        {
            if (clip == null) return null;
            if (clip.loadType != AudioClipLoadType.DecompressOnLoad) return null; // compressed samples cannot be read
            if (clip.loadState != AudioDataLoadState.Loaded && !clip.LoadAudioData()) return null;
            int ch = Mathf.Max(1, clip.channels), n = clip.samples;
            var raw = new float[n * ch];
            if (!clip.GetData(raw, 0)) return null;
            var mono = ch == 1 ? raw : new float[n];
            if (ch > 1)
                for (int i = 0; i < n; i++)
                {
                    float s = 0f;
                    for (int c = 0; c < ch; c++) s += raw[i * ch + c];
                    mono[i] = s / ch;
                }
            var p = new HornPcm { data = mono, frames = n, rate = clip.frequency, releaseS = releaseS };
            float dur = p.duration;
            // web fetchHorn: keep the measured loop when it is sane, else 30 %–70 % of the recording
            bool ok = loopEnd - loopStart > 0.2f && loopEnd < dur && loopStart >= 0f;
            p.loopStart = (ok ? loopStart : dur * 0.3f) * p.rate;
            p.loopEnd = (ok ? loopEnd : dur * 0.7f) * p.rate;
            return p;
        }
    }

    [RequireComponent(typeof(AudioSource))]
    public sealed class HornPlayer : MonoBehaviour
    {
        private sealed class Voice
        {
            public HornPcm pcm;
            public bool active, looping;
            public double pos, step;
            public float gain;
            // envelope: up to 3 linear segments (samples, target); stop after the last if `stopAfter`
            public readonly int[] segLen = new int[3];
            public readonly float[] segTo = new float[3];
            public int segCount, seg, segDone;
            public float segFrom;
            public bool stopAfter;

            public void Envelope(bool stop, params float[] lenTo)
            {
                segCount = lenTo.Length / 2;
                for (int i = 0; i < segCount; i++)
                {
                    segLen[i] = Mathf.Max(1, (int)lenTo[2 * i]);
                    segTo[i] = lenTo[2 * i + 1];
                }
                seg = 0;
                segDone = 0;
                segFrom = gain;
                stopAfter = stop;
            }
        }

        private readonly object gate = new object();
        private readonly Voice main = new Voice();
        private readonly Voice[] tails = { new Voice(), new Voice() };
        private int sr;
        public volatile float busGain = 1f;
        private float bg = 1f;

        /// <summary>True while the held loop or a release tail is sounding.</summary>
        public bool Sounding { get { lock (gate) return main.active || tails[0].active || tails[1].active; } }

        private void Awake() { sr = AudioSettings.outputSampleRate; }

        /// <summary>web startHornVoice: natural attack, then the loop for as long as the horn is held.</summary>
        public void StartHorn(HornPcm pcm, float level)
        {
            if (pcm == null) return;
            lock (gate)
            {
                if (main.active) ReleaseLocked(); // web hornStart: a horn already sounding is stopped first
                main.pcm = pcm;
                main.pos = 0;
                main.step = (double)pcm.rate / sr;
                main.looping = true;
                main.gain = level;
                main.segCount = 0;
                main.stopAfter = false;
                main.active = true;
            }
        }

        /// <summary>web hornStop: crossfade into the measured release, or a short fade.</summary>
        public void StopHorn()
        {
            lock (gate) ReleaseLocked();
        }

        private void ReleaseLocked()
        {
            if (!main.active || main.stopAfter) return;
            var pcm = main.pcm;
            float release = Mathf.Min(pcm.releaseS, 1.5f, (float)((pcm.frames - pcm.loopEnd) / pcm.rate));
            bool tail = release > 0.05f;
            float X = tail ? 0.045f : 0.12f;
            float level = main.gain;
            main.Envelope(true, X * sr, 0f);
            if (!tail) return;
            var t = tails[0].active ? tails[1] : tails[0];
            t.pcm = pcm;
            t.pos = pcm.loopEnd;
            t.step = main.step;
            t.looping = false;
            t.gain = 0f;
            t.active = true;
            t.Envelope(true, X * sr, level, Mathf.Max(1f, (release * 0.8f - X) * sr), level, release * 0.2f * sr, 0f);
        }

        public void StopAll()
        {
            lock (gate) main.active = tails[0].active = tails[1].active = false;
        }

        private void OnAudioFilterRead(float[] data, int channels)
        {
            int frames = data.Length / channels;
            System.Array.Clear(data, 0, data.Length);
            float kB = 1f - Mathf.Exp(-1f / (sr * 0.12f));
            float bt = busGain;
            lock (gate)
            {
                if (!main.active && !tails[0].active && !tails[1].active) { bg = bt; return; }
                Mix(main, data, channels, frames, kB, bt, true);
                Mix(tails[0], data, channels, frames, kB, bt, false);
                Mix(tails[1], data, channels, frames, kB, bt, false);
                for (int i = 0; i < frames; i++) bg += (bt - bg) * kB;
            }
        }

        private void Mix(Voice v, float[] data, int channels, int frames, float kB, float bt, bool first)
        {
            if (!v.active) return;
            var d = v.pcm.data;
            int n = v.pcm.frames;
            float g = bg;
            for (int i = 0; i < frames; i++)
            {
                g += (bt - g) * kB;
                if (v.segCount > 0 && v.seg < v.segCount)
                {
                    v.segDone++;
                    float t = (float)v.segDone / v.segLen[v.seg];
                    v.gain = v.segFrom + (v.segTo[v.seg] - v.segFrom) * Mathf.Min(1f, t);
                    if (v.segDone >= v.segLen[v.seg])
                    {
                        v.segFrom = v.segTo[v.seg];
                        v.seg++;
                        v.segDone = 0;
                        if (v.seg >= v.segCount && v.stopAfter) { v.active = false; return; }
                    }
                }
                int k = (int)v.pos;
                if (k + 1 >= n) { v.active = false; return; }
                float frac = (float)(v.pos - k);
                float s = d[k] + (d[k + 1] - d[k]) * frac;
                float o = s * v.gain * g;
                for (int c = 0; c < channels; c++) data[i * channels + c] += o;
                v.pos += v.step;
                if (v.looping && v.pos >= v.pcm.loopEnd) v.pos -= v.pcm.loopEnd - v.pcm.loopStart;
            }
        }
    }

    /// <summary>
    /// A horn whose samples cannot be read (a compressed clip): plays its attack, then repeats loopStart…loopEnd by
    /// chaining two AudioSources with PlayScheduled (the same hard loop jump as the web's BufferSource
    /// loopStart/loopEnd); release = a 120 ms fade (the web, when the horn has no measured release).
    /// </summary>
    public sealed class ClipLoopHorn
    {
        private readonly VoiceSource a, b;
        private AudioClip clip;
        private double loopStart, loopEnd, segStart, segEnd, fadeFrom;
        private bool nextQueued, onA, fading, active;
        private float level;

        public ClipLoopHorn(Transform parent, Bus bus)
        {
            a = new VoiceSource(parent, "HornLoopA", bus, false, 0);
            b = new VoiceSource(parent, "HornLoopB", bus, false, 0);
        }

        public bool Active => active;

        public void SetBus(Bus bus) { a.bus = bus; b.bus = bus; }

        public void Start(AudioClip c, float lvl, double loopS, double loopE, double now)
        {
            Stop();
            clip = c;
            level = lvl;
            loopStart = Mathf.Clamp((float)loopS, 0f, c.length - 0.2f);
            loopEnd = Mathf.Clamp((float)loopE, (float)loopStart + 0.1f, c.length);
            double t0 = now + 0.02;
            Play(a, 0, t0, t0 + loopEnd);
            onA = true;
            segStart = t0;
            segEnd = t0 + loopEnd;
            nextQueued = false;
            fading = false;
            active = true;
        }

        private void Play(VoiceSource v, double from, double at, double until)
        {
            v.src.Stop();
            v.src.clip = clip;
            v.src.loop = false;
            v.ForgetSent();
            v.Apply(level);
            v.src.time = (float)from;
            v.src.PlayScheduled(at);
            v.src.SetScheduledEndTime(until);
        }

        /// <summary>Each frame: queue the next loop segment once the current one has begun; follow the bus; fade.</summary>
        public void Tick(double now)
        {
            if (!active) return;
            float g = level;
            if (fading)
            {
                float k = (float)((now - fadeFrom) / 0.12);
                if (k >= 1f) { Stop(); return; }
                g = level * (1f - k);
            }
            a.Apply(g);
            b.Apply(g);
            if (fading) return;
            if (!nextQueued && now >= segStart)
            {
                var v = onA ? b : a;
                Play(v, loopStart, segEnd, segEnd + (loopEnd - loopStart));
                nextQueued = true;
            }
            if (nextQueued && now >= segEnd)
            {
                onA = !onA;
                segStart = segEnd;
                segEnd = segStart + (loopEnd - loopStart);
                nextQueued = false;
            }
        }

        public void Release(double now)
        {
            if (!active || fading) return;
            fading = true;
            fadeFrom = now;
            // nothing after the fade: cancel a queued segment that has not started
            var next = onA ? b : a;
            if (nextQueued && now < segEnd) next.src.Stop();
            nextQueued = true;
        }

        public void Stop()
        {
            a.src.Stop();
            b.src.Stop();
            active = false;
            fading = false;
        }
    }
}
