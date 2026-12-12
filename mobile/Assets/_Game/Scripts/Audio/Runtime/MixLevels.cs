// MixLevels — the web MIX (audioManifest.js), read from the exported manifest (AudioManifest.Mix). The web's
// own numbers below are used only when the manifest has not been imported, so the game is never silent.

using BharatRailSim.Audio;

namespace BharatRailSim.Audio.Runtime
{
    public static class MixLevels
    {
        /// <summary>AudioManifest.Mix, or the web's MIX if the manifest is missing.</summary>
        public static AudioMix Load(AudioManifest m) => m != null && m.Mix != null && m.Mix.rolling > 0f ? m.Mix : WebDefaults();

        /// <summary>web HORN.synthFrequencies (the three-chime synth horn).</summary>
        public static float[] HornSynthFrequencies(AudioManifest m) =>
            m?.HornSynth?.synthFrequencies != null && m.HornSynth.synthFrequencies.Length > 0 ? m.HornSynth.synthFrequencies : new[] { 311f, 370f, 466f };

        public static AudioMix WebDefaults() => new AudioMix
        {
            master = 1f, rolling = 0.9f, joint = 0.85f, frog = 1.6f, heel = 1.15f, lc = 1.25f,
            squeal = 0.22f, brakeSqueal = 0.32f, horn = 0.75f, hornSynth = 0.3f, brakeRelease = 0.6f, brakeHiss = 0.1f,
            announcement = 0.75f, passby = 1f, aiRoll = 0.55f, hum = 0.05f, blower = 0.22f, inverter = 0.035f,
            compressor = 0.16f, wind = 0.55f, station = 0.45f, birds = 0.55f, insects = 0.5f, rain = 0.7f, rainRoof = 0.6f,
            traffic = 0.55f, honk = 0.35f, lcBell = 0.4f, thunder = 0.9f, whistle = 0.55f, click = 0.35f, buzzer = 0.9f, kids = 0.6f,
        };
    }
}
