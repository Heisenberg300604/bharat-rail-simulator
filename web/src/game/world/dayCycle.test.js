// FB5 day cycle: timeAtClock / skyKeyAt / nightAt (world/environment.js) and the sky clock (simulation/railClock.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { computeEnvironment, TIME_OF_DAY, timeAtClock, skyKeyAt, nightAt, DAY_KEYS } from './environment.js';
import { skyClockAt, DAY_CYCLE_SPEED } from '../simulation/railClock.js';

const NUMS = ['sunIntensity', 'hemiIntensity', 'night', 'lamps', 'exposure', 'stars', 'envIntensity'];
const COLS = ['sunColor', 'hemiSky', 'hemiGround', 'horizon', 'zenith'];

test('at each preset own clock the day cycle gives exactly that preset (so the fixed looks stay identical)', () => {
  for (const [key, p] of Object.entries(TIME_OF_DAY)) {
    const fixed = computeEnvironment(key, 'clear');
    const cyc = computeEnvironment(timeAtClock(p.clock), 'clear');
    assert.equal(cyc.timeKey, key);
    for (const n of [...NUMS.filter((x) => x !== 'night' && x !== 'lamps' && x !== 'stars'), 'night', 'lamps', 'stars', 'nightFx', 'fogFar', 'fogNear']) {
      assert.ok(Math.abs(cyc[n] - fixed[n]) < 1e-9, `${key}.${n}: ${cyc[n]} vs ${fixed[n]}`);
    }
    for (const c of [...COLS, 'fogColor', 'sunGlow']) assert.ok(cyc[c].equals(fixed[c]), `${key}.${c}`);
    assert.ok(cyc.sunDir.distanceTo(fixed.sunDir) < 1e-9, `${key}.sunDir`);
  }
});

test('the light changes smoothly: no big step between neighbouring minutes, all day', () => {
  let prev = timeAtClock(0);
  let worstNight = 0;
  let worstSun = 0;
  let worstDir = 0;
  for (let m = 1; m <= 24 * 60; m++) {
    const cur = timeAtClock(m * 60);
    worstNight = Math.max(worstNight, Math.abs(cur.night - prev.night));
    worstSun = Math.max(worstSun, Math.abs(cur.sunIntensity - prev.sunIntensity));
    worstDir = Math.max(worstDir, cur.sunDir.angleTo(prev.sunDir));
    prev = cur;
  }
  assert.ok(worstNight < 0.02, `night step ${worstNight}`);
  assert.ok(worstSun < 0.06, `sun step ${worstSun}`);
  // the steepest swing is the dim key light changing from the low sun to the high moon (dusk → night, night → dawn): ~3.4° a minute
  assert.ok(worstDir < THREE.MathUtils.degToRad(4), `sun direction step ${THREE.MathUtils.radToDeg(worstDir).toFixed(2)}°`);
});

test('night at midnight, day at noon, twilight in between; keys for "is it night?"', () => {
  assert.equal(nightAt(0), 1);
  assert.equal(nightAt(3 * 3600), 1);
  assert.equal(nightAt(12 * 3600), 0);
  assert.equal(skyKeyAt(0), 'night');
  assert.equal(skyKeyAt(8 * 3600), 'morning');
  assert.equal(skyKeyAt(14 * 3600), 'noon');
  assert.equal(skyKeyAt(17.5 * 3600), 'evening');
  assert.equal(skyKeyAt(20 * 3600), 'night');
  const dusk = nightAt(18 * 3600 + 45 * 60);
  assert.ok(dusk > 0.35 && dusk < 1);
  // keys in order around the day
  for (let i = 1; i < DAY_KEYS.length; i++) assert.ok(DAY_KEYS[i].at > DAY_KEYS[i - 1].at);
  // the key light never goes below the horizon in daylight looks
  for (let m = 5 * 60 + 45; m <= 18 * 60 + 45; m += 5) assert.ok(timeAtClock(m * 60).sunDir.y > 0, `sun up at ${m} min`);
});

test('sky clock: off holds, real follows the played time, fast runs 10x, wraps past midnight', () => {
  const sky = { base: 17 * 3600 + 50 * 60, from: 100 };
  assert.equal(skyClockAt(sky, 400, 'off'), sky.base);
  assert.equal(skyClockAt(sky, 400, 'real'), sky.base + 300);
  assert.equal(skyClockAt(sky, 400, 'fast'), sky.base + 3000);
  assert.equal(DAY_CYCLE_SPEED.fast, 10);
  assert.equal(skyClockAt({ base: 23.5 * 3600, from: 0 }, 3600, 'real'), 0.5 * 3600);
});

// ---- FB6: the day placed by the route and date ----
import { refClockAt, REF_SUN } from './environment.js';
import { placeFor, skyPlaceFor, gameDateFor } from './skyPlace.js';
import { NETWORK } from '../network/indiaNetwork.js';

test('places: every classic route and every network hub has one, in India', () => {
  for (const id of ['ndls-gzb', 'bhor-ghat', 'konkan', 'pamban', 'gatimaan', 'howrah-bandel', 'net-ndls-agc', 'net-agc-ndls', 'net-hwh-kgp']) {
    const p = placeFor(id);
    assert.ok(p && p.lat > 8 && p.lat < 30 && p.lon > 72 && p.lon < 89, `${id}: ${JSON.stringify(p)}`);
  }
  for (const h of Object.values(NETWORK.hubs)) assert.ok(h.lat > 8 && h.lat < 30 && h.lon > 72 && h.lon < 89, h.code);
  assert.equal(placeFor('lesson-x'), null);
  assert.deepEqual(gameDateFor('winter', new Date(2027, 4, 2)), { year: 2027, month: 12, day: 21 });
  assert.deepEqual(gameDateFor('today', new Date(2027, 4, 2)), { year: 2027, month: 5, day: 2 });
  assert.deepEqual(gameDateFor('nonsense', new Date(2027, 4, 2)), { year: 2027, month: 5, day: 2 });
});

test('with a place, the looks land on the real sunrise/noon/sunset; without one, the FB5 day is unchanged', () => {
  const now = new Date(2026, 11, 24);
  const sky = skyPlaceFor('howrah-bandel', 'winter', now);
  const t = sky.times;
  assert.ok(Math.abs(refClockAt(t.sunrise, sky) - REF_SUN.sunrise) < 1e-6);
  assert.ok(Math.abs(refClockAt(t.noon, sky) - REF_SUN.noon) < 1e-6);
  assert.ok(Math.abs(refClockAt(t.sunset, sky) - REF_SUN.sunset) < 1e-6);
  for (let m = 0; m < 1440; m += 7) assert.equal(refClockAt(m * 60, null), m * 60);
  // Howrah, 21 Dec: sunset ~16:57, so 17:50 (the Evening preset) is already dusk going on night there
  assert.ok(t.sunset > 16.8 * 3600 && t.sunset < 17.1 * 3600, `HWH winter sunset ${(t.sunset / 3600).toFixed(2)}`);
  assert.equal(skyKeyAt(17 * 3600 + 50 * 60, null), 'evening');
  assert.ok(nightAt(17 * 3600 + 50 * 60, sky) > nightAt(17 * 3600 + 50 * 60, null));
  // Mumbai's (Bhor Ghat) winter sunset comes about an hour after Howrah's
  const mum = skyPlaceFor('bhor-ghat', 'winter', now);
  assert.ok(mum.times.sunset - t.sunset > 50 * 60, `Bhor Ghat ${(mum.times.sunset / 3600).toFixed(2)} vs Howrah ${(t.sunset / 3600).toFixed(2)}`);
  // smooth all day with a place too
  let prev = timeAtClock(0, sky);
  for (let m = 1; m <= 1440; m++) {
    const cur = timeAtClock(m * 60, sky);
    assert.ok(Math.abs(cur.night - prev.night) < 0.03, `night step at ${m}`);
    assert.ok(cur.sunDir.angleTo(prev.sunDir) < THREE.MathUtils.degToRad(4), `sun step at ${m}`);
    prev = cur;
  }
  // by day the key light is the real sun: higher at a summer noon than a winter noon
  const sum = skyPlaceFor('ndls-gzb', 'summer', now);
  const win = skyPlaceFor('ndls-gzb', 'winter', now);
  const yS = timeAtClock(sum.times.noon, sum).sunDir.y;
  const yW = timeAtClock(win.times.noon, win).sunDir.y;
  assert.ok(Math.abs(Math.asin(yS) / (Math.PI / 180) - 84.8) < 1, `Delhi summer noon ${Math.asin(yS) / (Math.PI / 180)}`);
  assert.ok(Math.abs(Math.asin(yW) / (Math.PI / 180) - 37.9) < 1, `Delhi winter noon ${Math.asin(yW) / (Math.PI / 180)}`);
});
