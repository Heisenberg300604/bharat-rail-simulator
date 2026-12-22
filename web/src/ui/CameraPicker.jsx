import { setCamera, setCoachSeat, toggleCameraPicker, availableCameras } from '../game/state/gameStore.js';
import { COACH_SEATS } from '../game/config/gameConfig.js';
import { IconClose } from './HudIcons.jsx';

const GROUPS = [
  {
    title: 'On the train',
    items: [
      ['cab', 'Cab', '1'],
      ['interior', 'Coach', '2'],
      ['door', 'Door', '3'],
      ['rear', 'Last coach', '4'],
    ],
  },
  {
    title: 'Outside',
    items: [
      ['orbit', 'Orbit', '5'],
      ['trackside', 'Trackside', '6'],
      ['bird', "Bird's eye", '8'],
      ['chase', 'Chase', '9'],
    ],
  },
  { title: 'Drone', items: [['drone', 'Drone · fly anywhere', '7']] },
];

export default function CameraPicker({ current, coachSeat }) {
  const ok = new Set(availableCameras());
  const pick = (mode) => {
    setCamera(mode);
    toggleCameraPicker(false);
  };
  return (
    <div className="camera-picker" role="dialog" aria-label="Cameras">
      <div className="camera-picker__head">
        <strong>Cameras</strong>
        <button type="button" className="camera-picker__close" onClick={() => toggleCameraPicker(false)} aria-label="Close cameras">
          <IconClose size={14} />
        </button>
      </div>
      {GROUPS.map((g) => (
        <div key={g.title} className="camera-picker__group">
          <div className="camera-picker__title">{g.title}</div>
          {g.items
            .filter(([m]) => ok.has(m))
            .map(([m, label, key]) => (
              <button key={m} type="button" className={`camera-picker__item ${current === m ? 'is-active' : ''}`} onClick={() => pick(m)}>
                <span>{label}</span>
                <kbd>{key}</kbd>
              </button>
            ))}
          {g.title === 'On the train' && coachSeat && current === 'interior' && (
            <div className="camera-picker__seats" role="group" aria-label="Place in the coach">
              {COACH_SEATS.map((seat) => (
                <button key={seat.id} type="button" className={`camera-picker__item ${coachSeat === seat.id ? 'is-active' : ''}`} aria-pressed={coachSeat === seat.id} onClick={() => setCoachSeat(seat.id)}>
                  {seat.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      <div className="camera-picker__foot">Tab / Esc to close</div>
    </div>
  );
}
