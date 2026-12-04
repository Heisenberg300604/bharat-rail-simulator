import { setCamera, toggleCameraPicker, availableCameras } from '../game/state/gameStore.js';

// Camera picker (Tab, or click "Camera" in the HUD). A small panel above the
// status box: the train keeps running while it is open. Groups follow
// docs/CAMERAS_INTERIORS_PLAN.md §2.5; cinematic shots (C3) join later.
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
      ['chase', 'Chase', '9'],
    ],
  },
  { title: 'Drone', items: [['drone', 'Drone · fly anywhere', '7']] },
];

export default function CameraPicker({ current }) {
  const ok = new Set(availableCameras());
  const pick = (mode) => {
    setCamera(mode);
    toggleCameraPicker(false);
  };
  return (
    <div className="camera-picker panel-glass" role="dialog" aria-label="Cameras">
      <div className="camera-picker__head">
        <strong>Cameras</strong>
        <button className="camera-picker__close" onClick={() => toggleCameraPicker(false)} aria-label="Close">
          ×
        </button>
      </div>
      {GROUPS.map((g) => (
        <div key={g.title} className="camera-picker__group">
          <div className="camera-picker__title">{g.title}</div>
          {g.items
            .filter(([m]) => ok.has(m))
            .map(([m, label, key]) => (
              <button key={m} className={`camera-picker__item ${current === m ? 'is-active' : ''}`} onClick={() => pick(m)}>
                <span>{label}</span>
                <kbd>{key}</kbd>
              </button>
            ))}
        </div>
      ))}
      <div className="camera-picker__foot">Tab / Esc to close</div>
    </div>
  );
}
