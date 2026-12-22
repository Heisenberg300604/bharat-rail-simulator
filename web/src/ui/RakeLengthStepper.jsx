// − / + picker for the number of coaches (passenger) or wagons (freight) in the player's train.
// Limits: RAKE_LIMITS (gameConfig). Trainsets (Vande Bharat) have a fixed length: the picker shows it, greyed.
import { updateSettings } from '../game/state/gameStore.js';
import { consistFor, rakeLimits, rakeCount, rakeSettingKey, rakeKind, RAKE_MIXES } from '../game/config/gameConfig.js';

/** Options of the blue ICF's "Coach mix" select (title screen and in-run Settings). */
export const RAKE_MIX_OPTIONS = Object.entries(RAKE_MIXES).map(([value, m]) => ({ value, ...m }));

export default function RakeLengthStepper({ settings, compact = false }) {
  const id = settings.coachLivery;
  const lim = rakeLimits(id);
  const n = rakeCount(id, settings);
  const key = rakeSettingKey(id);
  const unit = rakeKind(id) === 'freight' ? 'wagons' : 'coaches';
  const isDefault = n === consistFor(id).count;
  const shown = lim ? n : n + (consistFor(id).rearCab ? 2 : 0); // a trainset counts its two driving cars too
  const set = (v) => key && updateSettings({ [key]: Math.min(lim.max, Math.max(lim.min, v)) });

  return (
    <div className={`stepper${compact ? ' stepper--compact' : ''}`} role="group" aria-label={`Number of ${unit}`}>
      <button type="button" className="stepper__btn" aria-label={`Fewer ${unit}`} disabled={!lim || n <= lim.min} onClick={() => set(n - 1)}>
        −
      </button>
      <span className="stepper__value num" aria-live="polite">
        {shown} <span className="stepper__unit">{lim ? unit : 'cars (fixed)'}</span>
      </span>
      <button type="button" className="stepper__btn" aria-label={`More ${unit}`} disabled={!lim || n >= lim.max} onClick={() => set(n + 1)}>
        +
      </button>
      {lim && (
        <span className="stepper__hint">
          {lim.min}–{lim.max}
          {!isDefault && (
            <button type="button" className="stepper__reset" onClick={() => updateSettings({ [key]: null })}>
              reset
            </button>
          )}
        </span>
      )}
    </div>
  );
}
