// V6 defaults for new players (docs/CORRIDOR_VARIETY_PLAN.md; owner, 2026-12-25, an exception to CLAUDE.md rule 3):
// a player with no saved settings starts with Routing: Varied and Traffic: Busy, so the variety is there from the first run.
// Anyone who already has saved settings keeps today's behaviour, also when those settings were saved before the Routing and
// Traffic settings existed (their saved JSON then has no such keys). Pure: no storage access here.

export const NEW_PLAYER = { departure: 'varied', traffic: 'busy' };
export const RETURNING_PLAYER = { departure: 'pf1', traffic: 'light' };

/** The Routing / Traffic defaults for this browser, from the raw `brs-settings` text (null or '' = a new player). */
export function playerDefaults(savedRaw) {
  if (savedRaw == null || savedRaw === '') return { ...NEW_PLAYER };
  try {
    const saved = JSON.parse(savedRaw);
    if (!saved || typeof saved !== 'object' || !Object.keys(saved).length) return { ...NEW_PLAYER };
  } catch {
    /* unreadable settings: still a returning player */
  }
  return { ...RETURNING_PLAYER };
}
