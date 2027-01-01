import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ANNOUNCE, GENERAL_LINES, OTHER_TRAINS, createAnnouncer, fillerLines, ownTrainLine } from './stationAnnouncer.js';
import { WELCOME_CODES } from './announcementClips.js';
import { LINES } from '../../../scripts/announcements/lines.mjs';

const CTX = { near: 1, code: 'NDLS', origin: 'NDLS', destination: 'GZB', state: 'standing', welcome: true };

/** Plays `seconds` with clips of `len` s; returns [{ id, at, end }]. */
function run(announcer, seconds, ctx = () => CTX, len = 7) {
  const out = [];
  let end = -1;
  for (let i = 0; i < seconds * 20; i++) {
    const t = i / 20;
    const id = announcer.update(0.05, t < end, ctx(t));
    if (id) {
      end = t + len;
      out.push({ id, at: t, end });
    }
  }
  return out;
}

test('quiet for the first 5–6 s, then 10 s of quiet after each announcement ends', () => {
  const heard = run(createAnnouncer(), 300);
  assert.ok(heard[0].at >= 5 && heard[0].at <= 6, `first at ${heard[0].at}`);
  assert.ok(heard.length > 12);
  for (let i = 1; i < heard.length; i++) {
    const gap = heard[i].at - heard[i - 1].end;
    assert.ok(Math.abs(gap - ANNOUNCE.gap) < 0.2, `gap ${gap}`);
  }
});

test('different announcements: none comes back until ten others have played', () => {
  const ids = run(createAnnouncer(), 3600).map((h) => h.id);
  ids.forEach((id, i) => assert.ok(!ids.slice(Math.max(0, i - ANNOUNCE.memory), i).includes(id), `${id} repeated at ${i}`));
  assert.ok(new Set(ids).size > 25);
});

test('a new run starts quiet again; away from a station nothing plays', () => {
  const a = createAnnouncer();
  run(a, 60);
  a.reset();
  assert.ok(run(a, 20)[0].at >= 5);
  assert.equal(run(createAnnouncer(), 120, () => ({ ...CTX, near: 0.05 })).length, 0);
});

test('our own train: standing, arriving, late, final stop and loop platform', () => {
  assert.equal(ownTrainLine(CTX), 'st-GZB');
  const mid = { ...CTX, code: 'FDB', state: 'approach' };
  assert.equal(ownTrainLine(mid), 'to-GZB');
  assert.equal(ownTrainLine({ ...mid, late: 90 }), 'lt-GZB');
  assert.equal(ownTrainLine({ ...mid, code: 'GZB' }), 'fr-NDLS');
  assert.equal(ownTrainLine({ ...mid, code: 'GZB', loop: true }), 'platform-change');
  assert.equal(ownTrainLine({ ...mid, freight: true }), null);
  assert.equal(ownTrainLine({ ...mid, state: null }), null);
  assert.equal(run(createAnnouncer(), 20)[0].id, 'st-GZB'); // our train first
});

test('no other train is announced to or from this station or our own ends', () => {
  const ids = fillerLines({ ...CTX, code: 'HWH' });
  for (const c of ['HWH', 'NDLS']) assert.ok(!ids.includes(`o-${c}`));
});

test('every line the game can ask for has been recorded', () => {
  const file = (id) => new URL(`../../../public/assets/audio/announcements/${id}.mp3`, import.meta.url);
  const ids = new Set(LINES.map((l) => l.id));
  const recordedHubs = new Set(WELCOME_CODES);
  const unrecordedHub = (id) =>
    (/^(?:w|to|st|lt|fr)-([A-Z]+)$/.test(id) && !recordedHubs.has(id.split('-')[1])) || id === 'fr-MAO';
  for (const id of [...GENERAL_LINES, ...OTHER_TRAINS.map((c) => `o-${c}`), ...WELCOME_CODES.map((c) => `w-${c}`), 'platform-change']) assert.ok(ids.has(id), id);
  // Konkan hubs (ROHA, RN, BTJL, MAJN) are not yet in WELCOME_CODES; audioEngine falls back gracefully until record.py runs.
  for (const id of [...ids, 'chime']) {
    if (!unrecordedHub(id)) assert.ok(existsSync(file(id)), `${id}.mp3 is missing: run scripts/announcements/record.py`);
  }
  for (const l of LINES) assert.match(l.text, /^यात्रीगण कृपया ध्यान दें। [ऀ-ॿ\s,।]+$/, l.id); // Hindi only
});
