// Driver school guide: shown near top edge without blocking the central track view.
import { LESSONS, lessonById } from '../game/simulation/driverSchool.js';
import { startLesson, endLesson, returnToTitle } from '../game/state/gameStore.js';

export default function LessonPanel({ lesson }) {
  const def = lessonById(lesson.id);
  if (!def) return null;
  const idx = LESSONS.indexOf(def);
  const next = LESSONS[idx + 1];
  const progressRatio = (lesson.done ? def.steps.length : lesson.step) / Math.max(1, def.steps.length);

  return (
    <div className="lesson" role="status" aria-live="polite">
      <div className="lesson__head">
        <span className="eyebrow">Driver school</span>
        <strong>{def.title}</strong>
        <span className="lesson__count num">{lesson.done ? 'Complete' : `Step ${lesson.step + 1} / ${def.steps.length}`}</span>
      </div>
      <div className="lesson__bar" aria-hidden="true">
        <div style={{ transform: `scaleX(${progressRatio})` }} />
      </div>
      {lesson.done ? (
        <>
          <p>Well done — lesson complete.</p>
          <div className="lesson__buttons">
            {next && (
              <button type="button" className="btn btn--primary" onClick={() => startLesson(next.id)}>
                Next: {next.title}
              </button>
            )}
            <button type="button" className="btn" onClick={endLesson}>
              Keep driving
            </button>
            <button type="button" className="btn" onClick={returnToTitle}>
              Title screen
            </button>
          </div>
        </>
      ) : (
        <p>{def.steps[lesson.step].text}</p>
      )}
    </div>
  );
}
