// FB2 timetable card (J, or the toolbar button): train number and name, booked and actual times in railway
// time, late or early. Opens above the toolbar like the camera picker; the train keeps running.
import { toggleTimetable } from '../game/state/gameStore.js';
import { formatRailClock } from '../game/simulation/railClock.js';
import { delay, delayLabel } from '../game/simulation/runTimetable.js';
import { IconClose } from './HudIcons.jsx';

/** One cell: booked time, and below it the actual time coloured by how late it was. */
function TimeCell({ booked, actual, start }) {
  if (booked == null) return <td className="tt-card__time">—</td>;
  const d = delay(actual, booked);
  const tone = d == null ? '' : d > 30 ? 'is-late' : d < -30 ? 'is-early' : 'is-ontime';
  return (
    <td className="tt-card__time num">
      <span>{formatRailClock(start + booked)}</span>
      {actual != null && <span className={`tt-card__actual ${tone}`}>{formatRailClock(start + actual)}</span>}
    </td>
  );
}

export default function TimetableCard({ timetable, start, played, stopIndex }) {
  const { identity, rows, actual } = timetable;
  const nextRow = stopIndex + 1;
  return (
    <div className="camera-picker tt-card" role="dialog" aria-label="Timetable">
      <div className="camera-picker__head">
        <strong>
          {identity.number && <span className="num">{identity.number} · </span>}
          {identity.name}
        </strong>
        <button type="button" className="camera-picker__close" onClick={() => toggleTimetable(false)} aria-label="Close timetable">
          <IconClose size={14} />
        </button>
      </div>
      <div className="tt-card__now num">Railway time {formatRailClock(start + played)}</div>
      <table className="tt-card__table">
        <thead>
          <tr>
            <th scope="col">Station</th>
            <th scope="col">Arr</th>
            <th scope="col">Dep</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) => {
            const arr = actual.arrive[k];
            const dep = actual.depart[k];
            let status = '';
            if (actual.missed[k]) status = 'not stopped';
            else if (dep != null) status = delayLabel(delay(dep, r.depart));
            else if (arr != null) status = r.final ? delayLabel(delay(arr, r.arrive)) : 'at platform';
            else if (k === nextRow && played > r.arrive + 30) status = delayLabel(delay(played, r.arrive)); // running late now
            const late = /late/.test(status);
            return (
              <tr key={`${r.stationId}-${k}`} className={k === nextRow ? 'is-next' : ''}>
                <th scope="row">{r.name}</th>
                <TimeCell booked={r.arrive} actual={arr} start={start} />
                <TimeCell booked={r.depart} actual={dep} start={start} />
                <td className={`tt-card__status ${late ? 'is-late' : status === 'on time' ? 'is-ontime' : ''}`}>{status}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="camera-picker__foot">Booked times above, actual times below. A passenger train never leaves before its booked time (GR 4.02).</div>
    </div>
  );
}
