// Time of day and weather: minimal monochrome line SVG segmented controls (no emojis or sparkles).
import { updateSettings } from '../game/state/gameStore.js';
import { TIME_OF_DAY, WEATHER } from '../game/world/environment.js';

function SvgIcon({ children }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const TIME_ICONS = {
  morning: (
    <SvgIcon>
      <path d="M2 11h12" />
      <path d="M4.5 11a3.5 3.5 0 0 1 7 0" />
      <path d="M8 3.5v2" />
    </SvgIcon>
  ),
  noon: (
    <SvgIcon>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.8 3.8l1 1M11.2 11.2l1 1M12.2 3.8l-1 1M4.8 11.2l-1 1" />
    </SvgIcon>
  ),
  evening: (
    <SvgIcon>
      <path d="M2 11.5h12" />
      <path d="M4.5 11.5a3.5 3.5 0 0 1 7 0" />
      <path d="M5 6.5h6" />
    </SvgIcon>
  ),
  night: (
    <SvgIcon>
      <path d="M10.8 2.8A5.2 5.2 0 1 0 13.2 10.6 4 4 0 1 1 10.8 2.8z" />
    </SvgIcon>
  ),
};

const WEATHER_ICONS = {
  clear: (
    <SvgIcon>
      <circle cx="8" cy="8" r="3.2" />
    </SvgIcon>
  ),
  fog: (
    <SvgIcon>
      <path d="M2.5 5.5h11M4 8h8M2.5 10.5h11" />
    </SvgIcon>
  ),
  rain: (
    <SvgIcon>
      <path d="M4 8.5h8a2.5 2.5 0 0 0-.4-5 3.2 3.2 0 0 0-6.1-.8A2.2 2.2 0 0 0 4 8.5z" />
      <path d="M5.5 11l-.8 2.2M8.5 11l-.8 2.2M11.5 11l-.8 2.2" />
    </SvgIcon>
  ),
  changing: (
    <SvgIcon>
      <path d="M3 8a5 5 0 0 1 8.8-3.2M13 8a5 5 0 0 1-8.8 3.2" />
      <path d="M11.8 2.5v2.4H9.4" />
    </SvgIcon>
  ),
};

function Segmented({ label, options, value, onChange, icons }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      <span className="segmented__label">{label}</span>
      <div className="segmented__options">
        {Object.entries(options).map(([id, o]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            className={`segmented__btn ${value === id ? 'is-active' : ''}`}
            onClick={() => onChange(id)}
            title={o.label}
          >
            {icons[id]} <span>{o.label.split(' · ')[0]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function EnvironmentPicker({ settings }) {
  return (
    <div className="env-picker">
      <Segmented label="Time" options={TIME_OF_DAY} value={settings.timeOfDay} icons={TIME_ICONS} onChange={(timeOfDay) => updateSettings({ timeOfDay })} />
      <Segmented label="Weather" options={WEATHER} value={settings.weather} icons={WEATHER_ICONS} onChange={(weather) => updateSettings({ weather })} />
    </div>
  );
}
