// Announcements — C# port of web/src/game/audio/announcements.js (arrivalAnnouncement; checked line by line
// 2026-12-12 and golden-tested by AudioGoldenTests on real stations). Pure text builder. Speaking it (the web uses the
// browser's speech synthesiser: Hindi voice first if the system has one, then English, rate 0.92, ducking the
// background via audioEngine.duckAnnouncement) is the runtime's job (Android TextToSpeech).
// Web `x.hindi ?? x.name`: JsonUtility turns an absent hindi into "" (never null), so "" counts as absent here.
//
// Real Indian Railways announcements open with "yatriganh kripaya dhyan dein"
// and are given in Hindi, English and the regional language.

using System;

namespace BharatRailSim.Audio
{
    public struct AnnouncementStation
    {
        public string id;
        public string name;
        public string hindi; // Hindi script name (nullable)

        public static AnnouncementStation From(BharatRailSim.Core.StationJson st) =>
            new AnnouncementStation { id = st.id, name = st.name, hindi = st.hindi };
    }

    public struct AnnouncementText
    {
        public string hindi;
        public string english;
    }

    public static class Announcements
    {
        private static readonly string[] HindiNumbers =
            { "शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ" };

        /// <summary>
        /// Platform announcement text in Hindi and English (pure, tested).
        /// </summary>
        public static AnnouncementText ArrivalAnnouncement(
            AnnouncementStation origin,
            AnnouncementStation destination,
            AnnouncementStation station,
            int platform = 1)
        {
            bool final = station.id == destination.id;
            string pfHi = platform >= 0 && platform < HindiNumbers.Length
                ? HindiNumbers[platform]
                : platform.ToString();

            string originHi = !string.IsNullOrEmpty(origin.hindi) ? origin.hindi : origin.name;
            string destHi = !string.IsNullOrEmpty(destination.hindi) ? destination.hindi : destination.name;

            string hindi = final
                ? $"यात्रीगण कृपया ध्यान दें। {originHi} से आने वाली गाड़ी प्लेटफ़ॉर्म संख्या {pfHi} पर आ रही है।"
                : $"यात्रीगण कृपया ध्यान दें। {originHi} से चलकर {destHi} को जाने वाली गाड़ी प्लेटफ़ॉर्म संख्या {pfHi} पर आ रही है।";

            string english = final
                ? $"May I have your attention please. The train from {origin.name} is arriving on platform number {platform}."
                : $"May I have your attention please. The train from {origin.name} to {destination.name} is arriving on platform number {platform}.";

            return new AnnouncementText { hindi = hindi, english = english };
        }
    }
}
