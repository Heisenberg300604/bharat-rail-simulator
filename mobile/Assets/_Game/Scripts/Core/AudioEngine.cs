// AudioEngine — placeholder for the Unity audio system.
// Will be rebuilt (not ported line-by-line) using Unity AudioSource + Mixer.
// This stub defines the interface that SimulationDriver and other systems use.

using UnityEngine;

namespace BharatRailSim.Core
{
    public class AudioEngine : MonoBehaviour
    {
        [Header("Mixer")]
        [SerializeField] private UnityEngine.Audio.AudioMixer mixer;

        // ── Public API (called by SimulationDriver) ──

        public void SetVolume(float volume, bool muted)
        {
            if (mixer == null) return;
            float db = muted || volume < 0.01f ? -80f : Mathf.Log10(Mathf.Max(0.001f, volume)) * 20f;
            mixer.SetFloat("MasterVolume", db);
        }

        public void UpdateRolling(float speedMps, float speedKmh, bool interior)
        {
            // TODO: schedule rail joints per axle using AudioSource.PlayScheduled
        }

        public void SetHorn(bool on)
        {
            // TODO: horn start/sustain/release
        }

        public void SetBuzzer(bool on, string key)
        {
            // TODO: VCD/ACP buzzer
        }

        public void DuckAnnouncement(bool duck)
        {
            // TODO: lower music/ambience during station announcements
        }

        public void StopAll()
        {
            // TODO: stop all playing sources
        }
    }
}
