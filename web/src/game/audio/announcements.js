// The text of an arrival announcement (pure). The game itself no longer speaks it: since 2026-12-23 it plays
// recorded Hindi announcements (stationAnnouncer.js, scripts/announcements/). Kept for the mobile golden
// data (scripts/golden/audio.mjs) and its test. The wording is a game reconstruction, not a quotation.

const HINDI_NUMBERS = ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ'];

/** The announcement for a train arriving at `station` (pure: tested). */
export function arrivalAnnouncement({ origin, destination, station, platform = 1 }) {
  const final = station.id === destination.id;
  const pfHi = HINDI_NUMBERS[platform] ?? String(platform);
  const hindi = final
    ? `यात्रीगण कृपया ध्यान दें। ${origin.hindi ?? origin.name} से आने वाली गाड़ी प्लेटफ़ॉर्म संख्या ${pfHi} पर आ रही है।`
    : `यात्रीगण कृपया ध्यान दें। ${origin.hindi ?? origin.name} से चलकर ${destination.hindi ?? destination.name} को जाने वाली गाड़ी प्लेटफ़ॉर्म संख्या ${pfHi} पर आ रही है।`;
  const english = final
    ? `May I have your attention please. The train from ${origin.name} is arriving on platform number ${platform}.`
    : `May I have your attention please. The train from ${origin.name} to ${destination.name} is arriving on platform number ${platform}.`;
  return { hindi, english };
}
