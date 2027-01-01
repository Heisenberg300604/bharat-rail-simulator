import { test } from 'node:test';
import assert from 'node:assert/strict';
import { originDeparture, bookedRows, emptyActuals, dwellToBooked, delay, delayLabel, ORIGIN_READY_S } from './runTimetable.js';

test('origin departure: the first whole minute at least a minute after the start', () => {
  assert.equal(ORIGIN_READY_S, 60);
  assert.equal(originDeparture(7 * 3600 + 10 * 60), 7 * 3600 + 11 * 60); // 07:10:00 → 07:11
  assert.equal(originDeparture(7 * 3600 + 10 * 60 + 1), 7 * 3600 + 12 * 60); // 07:10:01 → 07:12
  assert.equal(originDeparture(86400 - 30), 86400 + 60); // 23:59:30 → 00:01 next day (unwrapped)
});

test('booked rows from the working timetable', () => {
  const stops = [
    { stationId: 'a', name: 'A', scheduled: 300, dwell: 40 },
    { stationId: 'b', name: 'B', scheduled: 900, final: true },
  ];
  const rows = bookedRows({ origin: { stationId: 'o', name: 'O' }, stops, originDepart: 1000 });
  assert.deepEqual(rows, [
    { stationId: 'o', name: 'O', arrive: null, depart: 1000, final: false },
    { stationId: 'a', name: 'A', arrive: 1300, depart: 1340, final: false },
    { stationId: 'b', name: 'B', arrive: 1900, depart: null, final: true },
  ]);
  // missing dwell: journeyManager's default of 20 s
  const r2 = bookedRows({ origin: { stationId: 'o', name: 'O' }, stops: [{ stationId: 'a', name: 'A', scheduled: 60 }, { stationId: 'b', name: 'B', scheduled: 120 }], originDepart: 0 });
  assert.equal(r2[1].depart, 80);
  assert.equal(r2[2].final, true); // the last stop is final even without the flag
  const act = emptyActuals(rows);
  assert.deepEqual(act.arrive, [null, null, null]);
  assert.deepEqual(act.missed, [false, false, false]);
});

test('GR 4.02: an early train waits for its booked departure; a late one keeps its normal dwell', () => {
  assert.equal(dwellToBooked(30, 1340, 1200), 140); // 2 min early: dwell grows to the booked time
  assert.equal(dwellToBooked(30, 1340, 1330), 30); // the normal dwell already reaches past it
  assert.equal(dwellToBooked(30, 1340, 1500), 30); // late: never shorter than the dwell
  assert.equal(dwellToBooked(30, null, 0), 30);
});

test('delay and its label', () => {
  assert.equal(delay(1400, 1300), 100);
  assert.equal(delay(null, 1300), null);
  assert.equal(delayLabel(null), '');
  assert.equal(delayLabel(25), 'on time');
  assert.equal(delayLabel(-30), 'on time');
  assert.equal(delayLabel(125), '+2:05 late');
  assert.equal(delayLabel(-70), '1:10 early');
});
