// AudioEngine — Unity audio system for the train simulator.
// Manages rolling sound beds, per-axle rail joint scheduling, horn,
// loco traction motor, buzzer, and ambience.
// Uses AudioSource.PlayScheduled for sample-accurate rail joints.

using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Audio;
using BharatRailSim.Audio;
using BharatRailSim.Simulation;

namespace BharatRailSim.Core
{
    public class AudioEngine : MonoBehaviour
    {
        [Header("Mixer")]
        [SerializeField] private AudioMixer mixer;

        [Header("Audio Clips")]
        public AudioClip rollExterior;
        public AudioClip rollInterior;
        public AudioClip jointExterior;
        public AudioClip jointInterior;
        public AudioClip turnoutClip;
        public AudioClip hornClip;
        public AudioClip hornReleaseClip;
        public AudioClip locoMotorClip;
        public AudioClip buzzerClip;
        public AudioClip brakeSquealClip;

        [Header("Ambience")]
        public AudioClip[] ambienceClips;

        [Header("Settings")]
        public int maxJointSources = 8;
        public float jointCooldown = 0.04f; // min seconds between joint sounds
        public float rollFadeSpeed = 3f;

        // Runtime sources
        private AudioSource rollSource;
        private AudioSource locoSource;
        private AudioSource hornSource;
        private AudioSource buzzerSource;
        private AudioSource brakeSource;
        private AudioSource ambienceSource;
        private List<AudioSource> jointPool = new();
        private int nextJointIndex;
        private float lastJointTime;

        // State
        private bool hornActive;
        private bool buzzerActive;
        private bool isInterior;
        private float targetRollVolume;
        private float currentRollVolume;
        private float targetMotorPitch = 1f;
        private float ambienceTimer;
        private float nextAmbienceTime;

        private void Awake()
        {
            // Rolling bed
            rollSource = CreateSource("Roll", true);
            rollSource.clip = rollExterior;
            rollSource.volume = 0f;
            rollSource.Play();

            // Loco motor
            locoSource = CreateSource("Motor", true);
            locoSource.clip = locoMotorClip;
            locoSource.volume = 0f;
            locoSource.Play();

            // Horn
            hornSource = CreateSource("Horn", false);
            hornSource.clip = hornClip;

            // Buzzer (VCD/ACP)
            buzzerSource = CreateSource("Buzzer", true);
            buzzerSource.clip = buzzerClip;
            buzzerSource.volume = 0f;

            // Brake squeal
            brakeSource = CreateSource("BrakeSqueal", true);
            brakeSource.clip = brakeSquealClip;
            brakeSource.volume = 0f;
            brakeSource.Play();

            // Ambience
            ambienceSource = CreateSource("Ambience", false);
            ambienceSource.volume = 0.3f;
            nextAmbienceTime = Random.Range(30f, 90f);

            // Joint pool
            for (int i = 0; i < maxJointSources; i++)
            {
                var src = CreateSource($"Joint_{i}", false);
                src.clip = jointExterior;
                jointPool.Add(src);
            }
        }

        private AudioSource CreateSource(string sourceName, bool loop)
        {
            var go = new GameObject($"Audio_{sourceName}");
            go.transform.SetParent(transform, false);
            var src = go.AddComponent<AudioSource>();
            src.loop = loop;
            src.playOnAwake = false;
            src.spatialBlend = 0f; // 2D
            return src;
        }

        // ── Public API ──

        public void SetVolume(float volume, bool muted)
        {
            if (mixer == null) return;
            float db = muted || volume < 0.01f ? -80f : Mathf.Log10(Mathf.Max(0.001f, volume)) * 20f;
            mixer.SetFloat("MasterVolume", db);
        }

        /// <summary>
        /// Update the rolling bed and loco motor sound each frame.
        /// </summary>
        public void UpdateRolling(float speedMps, float speedKmh, bool interior)
        {
            isInterior = interior;

            // Rolling bed volume scales with speed
            if (speedKmh < 2f)
                targetRollVolume = 0f;
            else
                targetRollVolume = Mathf.Clamp01(speedKmh / 120f) * 0.7f;

            currentRollVolume = Mathf.MoveTowards(currentRollVolume, targetRollVolume,
                Time.deltaTime * rollFadeSpeed);
            rollSource.volume = currentRollVolume;

            // Pitch rises slightly with speed
            rollSource.pitch = 0.8f + speedKmh * 0.003f;

            // Switch interior/exterior clip
            var targetClip = interior ? rollInterior : rollExterior;
            if (rollSource.clip != targetClip && targetClip != null)
            {
                rollSource.clip = targetClip;
                if (currentRollVolume > 0.01f) rollSource.Play();
            }

            // Loco motor (inverter tone approximation)
            if (locoMotorClip != null)
            {
                var tone = RailAcoustics.InverterTone(speedMps);
                targetMotorPitch = Mathf.Clamp(tone.motorHz / 30f, 0.5f, 3f);
                locoSource.pitch = Mathf.Lerp(locoSource.pitch, targetMotorPitch, Time.deltaTime * 5f);
                float motorVol = speedKmh > 5f ? 0.3f : 0f;
                locoSource.volume = Mathf.MoveTowards(locoSource.volume, motorVol, Time.deltaTime * 2f);
            }
        }

        /// <summary>
        /// Schedule a rail joint sound. Called by the driving scene when an axle
        /// crosses a joint.
        /// </summary>
        public void PlayJoint(string kind = "joint", float delay = 0f)
        {
            float now = (float)AudioSettings.dspTime;
            if (now - lastJointTime < jointCooldown) return;
            lastJointTime = now;

            var src = jointPool[nextJointIndex];
            nextJointIndex = (nextJointIndex + 1) % jointPool.Count;

            AudioClip clip = kind switch
            {
                "heel" or "frog" => turnoutClip ?? jointExterior,
                _ => isInterior ? (jointInterior ?? jointExterior) : jointExterior
            };
            if (clip == null) return;

            src.clip = clip;
            if (delay > 0.001f)
                src.PlayScheduled(AudioSettings.dspTime + delay);
            else
                src.Play();

            // Louder for turnouts
            src.volume = kind is "heel" or "frog" ? 0.8f : 0.5f;
            // Slight random pitch variation
            src.pitch = 0.95f + Random.Range(0f, 0.1f);
        }

        public void SetHorn(bool on)
        {
            if (on && !hornActive)
            {
                hornActive = true;
                if (hornClip != null)
                {
                    hornSource.clip = hornClip;
                    hornSource.loop = true;
                    hornSource.volume = 0.9f;
                    hornSource.Play();
                }
            }
            else if (!on && hornActive)
            {
                hornActive = false;
                hornSource.loop = false;
                // Play release tail if available
                if (hornReleaseClip != null)
                {
                    hornSource.clip = hornReleaseClip;
                    hornSource.loop = false;
                    hornSource.Play();
                }
                else
                {
                    hornSource.Stop();
                }
            }
        }

        public void SetBuzzer(bool on, string key = "vcd")
        {
            if (on && !buzzerActive)
            {
                buzzerActive = true;
                if (buzzerClip != null)
                {
                    buzzerSource.volume = 0.6f;
                    if (!buzzerSource.isPlaying) buzzerSource.Play();
                }
            }
            else if (!on && buzzerActive)
            {
                buzzerActive = false;
                buzzerSource.volume = 0f;
            }
        }

        /// <summary>
        /// Update brake squeal (plays when braking hard at speed).
        /// </summary>
        public void UpdateBrake(float bc, float speedKmh)
        {
            float targetVol = (bc > 2f && speedKmh > 15f) ? Mathf.Clamp01(bc / 5f) * 0.4f : 0f;
            brakeSource.volume = Mathf.MoveTowards(brakeSource.volume, targetVol, Time.deltaTime * 3f);
            brakeSource.pitch = 0.9f + speedKmh * 0.002f;
        }

        /// <summary>
        /// Occasional ambience (birds, wind, village sounds). Comes and goes.
        /// </summary>
        public void UpdateAmbience(float dt)
        {
            if (ambienceClips == null || ambienceClips.Length == 0) return;

            ambienceTimer += dt;
            if (ambienceTimer >= nextAmbienceTime && !ambienceSource.isPlaying)
            {
                var clip = ambienceClips[Random.Range(0, ambienceClips.Length)];
                if (clip != null)
                {
                    ambienceSource.clip = clip;
                    ambienceSource.volume = Random.Range(0.15f, 0.35f);
                    ambienceSource.Play();
                }
                ambienceTimer = 0f;
                nextAmbienceTime = Random.Range(30f, 120f); // occasional, never constant
            }
        }

        public void DuckAnnouncement(bool duck)
        {
            if (mixer == null) return;
            float db = duck ? -6f : 0f;
            mixer.SetFloat("MusicVolume", db);
        }

        public void StopAll()
        {
            rollSource.volume = 0f;
            locoSource.volume = 0f;
            hornSource.Stop();
            buzzerSource.volume = 0f;
            brakeSource.volume = 0f;
            ambienceSource.Stop();
            hornActive = false;
            buzzerActive = false;
        }
    }
}
