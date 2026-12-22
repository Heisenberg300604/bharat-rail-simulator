// The "Coach interior" setting. Owner, 2026-12-22: the owner's model is the default. Settings saved before that hold the old default
// ('classic') whether or not the player chose it, so they are moved over once; a choice made afterwards is kept.
export const INTERIOR_VERSION = 2;

/** @returns {{ interior: 'model' | 'classic', interiorVersion: number }} */
export function interiorFor(saved = {}, quality = 'high') {
  const fallback = quality === 'ultraLow' ? 'classic' : 'model'; // the weakest machines keep the light one
  const known = saved.interiorVersion === INTERIOR_VERSION && ['model', 'classic'].includes(saved.interior);
  return { interior: known || saved.interior === 'model' ? saved.interior : fallback, interiorVersion: INTERIOR_VERSION };
}
