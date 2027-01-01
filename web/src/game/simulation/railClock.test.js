import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runStartClock, clockAt, rebaseStart, formatRailClock, DAY_S } from './railClock.js';

test('run start: the preset time, or the trip clock on a network leg', () => {
  assert.equal(runStartClock({ presetClock: 7 * 3600 + 10 * 60 }), 25800);
  assert.equal(runStartClock({ presetClock: 13 * 3600, tripClockMin: null }), 46800);
  // trip clock 6:00 + 3 h 25 min
  assert.equal(runStartClock({ presetClock: 13 * 3600, tripClockMin: 9 * 60 + 25 }), (9 * 60 + 25) * 60);
  // day 2 of a trip, 03:40
  assert.equal(runStartClock({ presetClock: 0, tripClockMin: 1440 + 220 }), 220 * 60);
  // fractional trip minutes are rounded to the second
  assert.equal(runStartClock({ presetClock: 0, tripClockMin: 10.25 }), 615);
});

test('clock ticks with played time and wraps past midnight', () => {
  const start = 22 * 3600 + 15 * 60;
  assert.equal(clockAt(start, 0), start);
  assert.equal(clockAt(start, 90), start + 90);
  assert.equal(clockAt(start, 2 * 3600), 15 * 60); // 00:15 next day
  assert.equal(clockAt(start, -5), start); // never runs backwards
  assert.ok(clockAt(DAY_S - 1, 1) === 0);
});

test('a mid-run preset change: the clock shows the new preset time from now on', () => {
  const played = 600;
  const start = rebaseStart(22 * 3600 + 15 * 60, played);
  assert.equal(clockAt(start, played), 22 * 3600 + 15 * 60);
  // earlier than the time played: wraps to the day before
  assert.equal(clockAt(rebaseStart(60, 600), 600), 60);
});

test('24-hour format', () => {
  assert.equal(formatRailClock(0), '00:00:00');
  assert.equal(formatRailClock(7 * 3600 + 14 * 60 + 32), '07:14:32');
  assert.equal(formatRailClock(23 * 3600 + 59 * 60 + 59.9), '23:59:59');
  assert.equal(formatRailClock(DAY_S + 61), '00:01:01');
});
