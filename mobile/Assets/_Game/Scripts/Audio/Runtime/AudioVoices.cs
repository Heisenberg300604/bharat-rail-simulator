// AudioVoices — the Unity side of the web audio graph's building blocks (web audioEngine.js):
//   Bus        = a GainNode + low-pass BiquadFilter that many sounds feed (train, loco, amb, roof, ui).
//   LoopVoice  = web loopVoice/fadeVoice: a looping AudioSource whose gain glides like
//                AudioParam.setTargetAtTime; silent for 5 time constants -> stopped; restarted at a
//                random point of the loop when it is needed again (web fadeVoice / wakeVoice / sleepVoice).
//   ShotPool   = a fixed set of AudioSources for one-shots (rail joints with PlayScheduled, clicks,
//                whistles...). No GameObject is ever created after setup; a shot that finds no free
//                source is skipped, as the web skips joints beyond MAX_VOICES.
//
// Unity has no audio graph without an AudioMixer asset, so a bus is applied per source: the source's
// volume = voice gain x bus gain (updated only when it changes, web setT), and the bus low-pass is an
// AudioLowPassFilter on the source (disabled while the bus is open, so it costs nothing outdoors).

using UnityEngine;

namespace BharatRailSim.Audio.Runtime
{
    public static class AudioMath
    {
        public static float Clamp(float v, float lo, float hi) => v < lo ? lo : v > hi ? hi : v;

        public static float Smoothstep(float a, float b, float x)
        {
            float t = Clamp((x - a) / (b - a), 0f, 1f);
            return t * t * (3f - 2f * t);
        }

        /// <summary>One step of AudioParam.setTargetAtTime(target, now, tau) over dt seconds.</summary>
        public static float Approach(float cur, float target, float dt, float tau)
        {
            if (tau <= 0f || dt <= 0f) return tau <= 0f ? target : cur;
            return cur + (target - cur) * (1f - Mathf.Exp(-dt / tau));
        }

        /// <summary>web setT's test: is `value` within `rel` of `last` (relative)?</summary>
        public static bool Near(float value, float last, float rel) => Mathf.Abs(value - last) <= rel * Mathf.Abs(last);
    }

    /// <summary>A mix bus: gain and an optional low-pass cutoff, both gliding to their targets.</summary>
    public sealed class Bus
    {
        public readonly string name;
        public readonly bool hasFilter;
        public float gain, gainTarget, gainTau = 0.12f;
        public float lp = 22000f, lpTarget = 22000f, lpTau = 0.12f;

        public Bus(string name, float gain, bool hasFilter, float lp = 22000f)
        {
            this.name = name;
            this.gain = gainTarget = gain;
            this.hasFilter = hasFilter;
            this.lp = lpTarget = lp;
        }

        public void Set(float g, float cutoff, float tau)
        {
            gainTarget = g;
            lpTarget = cutoff;
            gainTau = lpTau = tau;
        }

        public void Tick(float dt)
        {
            gain = AudioMath.Approach(gain, gainTarget, dt, gainTau);
            // the cutoff glides in log space, like a filter sweep heard by the ear
            if (hasFilter) lp = Mathf.Exp(AudioMath.Approach(Mathf.Log(lp), Mathf.Log(Mathf.Max(10f, lpTarget)), dt, lpTau));
        }
    }

    /// <summary>
    /// The plumbing every engine-owned AudioSource shares: its GameObject, optional low-pass filter
    /// (the bus muffling), and cached volume/cutoff/pitch so Unity is only told about real changes.
    /// </summary>
    public class VoiceSource
    {
        public readonly AudioSource src;
        public AudioLowPassFilter lpf { get; private set; }
        public Bus bus;
        private float sentVolume = -1f, sentCutoff = -1f, sentPitch = -1f, sentPan = 99f;
        private bool lpfOn;

        /// <param name="deferFilter">Add the bus filter later (EnsureFilter): a generator (OnAudioFilterRead)
        /// on the same GameObject must come first, because component order is DSP order.</param>
        public VoiceSource(Transform parent, string name, Bus bus, bool loop, int priority, bool deferFilter = false)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            src = go.AddComponent<AudioSource>();
            src.playOnAwake = false;
            src.loop = loop;
            src.spatialBlend = 0f;
            src.dopplerLevel = 0f;
            src.priority = priority;
            src.volume = 0f;
            this.bus = bus;
            if (!deferFilter) EnsureFilter();
        }

        public void EnsureFilter()
        {
            if (lpf != null || bus == null || !bus.hasFilter) return;
            lpf = src.gameObject.AddComponent<AudioLowPassFilter>();
            lpf.lowpassResonanceQ = 0.7f; // web Q 0.5 (Unity's Q scale differs; gentle either way)
            lpf.enabled = false;
        }

        /// <summary>Apply volume (x bus gain), and the bus cutoff (or `ownLp` if lower).</summary>
        public void Apply(float volume, float ownLp = 22000f)
        {
            float v = bus != null ? volume * bus.gain : volume;
            if (v < 0f) v = 0f;
            if (Mathf.Abs(v - sentVolume) > 1e-4f + 1e-3f * sentVolume)
            {
                src.volume = v;
                sentVolume = v;
            }
            ApplyCutoff(ownLp);
        }

        /// <summary>Only the bus (or own) low-pass: for generators that fold the bus gain in themselves.</summary>
        public void ApplyCutoff(float ownLp = 22000f)
        {
            if (lpf != null)
            {
                float c = Mathf.Min(bus.lp, ownLp);
                bool on = c < 15000f;
                if (on != lpfOn)
                {
                    lpf.enabled = on;
                    lpfOn = on;
                }
                if (on && !AudioMath.Near(c, sentCutoff, 0.01f))
                {
                    lpf.cutoffFrequency = c;
                    sentCutoff = c;
                }
            }
        }

        public void SetPitch(float p)
        {
            if (AudioMath.Near(p, sentPitch, 3e-4f)) return;
            src.pitch = p;
            sentPitch = p;
        }

        public void SetPan(float pan)
        {
            if (Mathf.Abs(pan - sentPan) < 0.01f) return;
            src.panStereo = pan;
            sentPan = pan;
        }

        public void ForgetSent() { sentVolume = -1f; }
    }

    /// <summary>web loopVoice + fadeVoice: a looping source that sleeps while silent.</summary>
    public sealed class LoopVoice : VoiceSource
    {
        public const float Silent = 1e-5f;  // web SILENT
        public const float SleepTaus = 5f;  // web SLEEP_TAUS

        public readonly string key;
        public float level, target, tau = 0.2f;
        public float rate = 1f, rateTarget = 1f, rateTau = 0.3f;
        public float ownLp = 22000f;        // the voice's own filter (web loopVoice {filter:'lowpass', freq})
        public bool fromStart;              // restart at the top of the loop (bell, buzzer) instead of anywhere
        public bool asleep = true;
        public float recordedKmh = 80f;     // (rolling beds / the AI roll)
        public bool synthetic;
        private double quietSince = -1;

        public LoopVoice(Transform parent, string key, AudioClip clip, Bus bus, int priority = 128)
            : base(parent, "Loop_" + key, bus, true, priority)
        {
            this.key = key;
            src.clip = clip;
        }

        public bool Playing => !asleep;
        public AudioClip Clip => src.clip;

        /// <summary>web fadeVoice(voice, level, now, tau, rate): glide to `lvl`; wake (at `wakeRate`) if asleep.
        /// Falling asleep after SleepTaus × tau of silence happens in Tick, so a voice nobody fades any more still sleeps.</summary>
        public void Fade(float lvl, float t, double now, float wakeRate = -1f)
        {
            target = lvl;
            tau = t;
            if (lvl > Silent)
            {
                quietSince = -1;
                if (asleep) Wake(wakeRate > 0f ? wakeRate : rate);
            }
        }

        /// <summary>web wakeVoice: start the loop at a random point (or its start), level from silence.</summary>
        public void Wake(float r)
        {
            if (src.clip == null) return;
            rate = rateTarget = r;
            SetPitch(r);
            level = 0f;
            ForgetSent();
            Apply(0f, ownLp);
            float len = src.clip.length;
            src.time = fromStart ? 0f : Random.value * Mathf.Max(0f, len - 0.1f);
            src.Play();
            asleep = false;
            quietSince = -1;
        }

        public void Sleep()
        {
            src.Stop();
            asleep = true;
            level = 0f;
            quietSince = -1;
        }

        /// <summary>Glide gain and pitch, then tell the AudioSource (only what changed); sleep when long silent.</summary>
        public void Tick(float dt, double now)
        {
            if (asleep) return;
            if (target <= Silent)
            {
                if (quietSince < 0) quietSince = now;
                else if (now - quietSince > SleepTaus * tau) { Sleep(); return; }
            }
            level = AudioMath.Approach(level, target, dt, tau);
            rate = AudioMath.Approach(rate, rateTarget, dt, rateTau);
            SetPitch(rate);
            Apply(level, ownLp);
        }
    }

    /// <summary>A one-shot: playing (or scheduled) until `endDsp`, with an optional gain envelope.</summary>
    public sealed class Shot : VoiceSource
    {
        public double startDsp, endDsp;
        public float level;
        // envelope (seconds after start): 0..attack ramps in, holds until holdEnd, ramps out by releaseEnd (0 = none)
        public float attack, holdEnd, releaseEnd;
        public object tag;

        public Shot(Transform parent, string name, Bus bus, int priority) : base(parent, name, bus, false, priority) { }

        public bool Busy(double now) => now < endDsp;

        public void Tick(double now)
        {
            float env = 1f;
            float t = (float)(now - startDsp);
            if (t < 0f) env = attack > 0f ? 0f : 1f;
            else
            {
                if (attack > 0f && t < attack) env = t / attack;
                if (releaseEnd > 0f && t > holdEnd) env = Mathf.Max(0f, 1f - (t - holdEnd) / Mathf.Max(1e-3f, releaseEnd - holdEnd));
            }
            Apply(level * env);
        }
    }

    /// <summary>A fixed pool of one-shot sources. Acquire returns null when every source is busy.</summary>
    public sealed class ShotPool
    {
        public readonly Shot[] shots;
        private int cursor;

        public ShotPool(Transform parent, string name, int count, Bus bus, int priority)
        {
            shots = new Shot[count];
            for (int i = 0; i < count; i++) shots[i] = new Shot(parent, name + "_" + i, bus, priority);
        }

        public int Active(double now)
        {
            int n = 0;
            for (int i = 0; i < shots.Length; i++) if (shots[i].Busy(now)) n++;
            return n;
        }

        public Shot Acquire(double now)
        {
            for (int k = 0; k < shots.Length; k++)
            {
                int i = (cursor + k) % shots.Length;
                if (!shots[i].Busy(now))
                {
                    cursor = (i + 1) % shots.Length;
                    return shots[i];
                }
            }
            return null;
        }

        /// <summary>
        /// Every voice busy: the one with the least sound left (level × fraction of the clip still to play), if
        /// that is quieter than `level` (a far joint's tail gives way to a near impact). Null otherwise.
        /// </summary>
        public Shot Steal(double now, float level)
        {
            Shot best = null;
            float bestLeft = level;
            for (int i = 0; i < shots.Length; i++)
            {
                var s = shots[i];
                double len = s.endDsp - s.startDsp;
                float frac = len > 0 ? (float)System.Math.Min(1.0, (s.endDsp - System.Math.Max(now, s.startDsp)) / len) : 0f;
                float left = s.level * frac;
                if (left < bestLeft) { bestLeft = left; best = s; }
            }
            if (best != null) { best.src.Stop(); best.endDsp = 0; Steals++; }
            return best;
        }

        public int Steals { get; private set; }

        /// <summary>
        /// Play `clip` at `level` on `bus`, at dsp time `when` (0 = now), playback rate, pan. The source keeps
        /// following its bus gain while it plays (web: one-shots feed a live bus GainNode).
        /// </summary>
        public Shot Play(AudioClip clip, float level, Bus bus, double now, double when = 0, float rate = 1f, float pan = 0f, float offset = 0f, bool steal = false)
        {
            if (clip == null) return null;
            var s = Acquire(now);
            if (s == null && steal) s = Steal(now, level);
            if (s == null) return null;
            s.bus = bus;
            s.level = level;
            s.attack = s.holdEnd = s.releaseEnd = 0f;
            s.tag = null;
            s.src.clip = clip;
            s.SetPitch(rate);
            s.SetPan(Mathf.Clamp(pan, -1f, 1f));
            s.ForgetSent();
            double start = when > now ? when : now;
            s.startDsp = start;
            s.endDsp = start + Mathf.Max(0.01f, clip.length - offset) / Mathf.Max(0.05f, rate) + 0.02;
            s.Tick(now);
            if (s.lpf != null) s.Apply(level); // set the cutoff before the first sample
            s.src.time = offset;
            if (when > now + 0.0005) s.src.PlayScheduled(when);
            else s.src.Play();
            return s;
        }

        public void Tick(double now)
        {
            for (int i = 0; i < shots.Length; i++)
                if (shots[i].Busy(now)) shots[i].Tick(now);
        }

        public void StopAll()
        {
            for (int i = 0; i < shots.Length; i++)
            {
                shots[i].src.Stop();
                shots[i].endDsp = 0;
            }
        }
    }
}
