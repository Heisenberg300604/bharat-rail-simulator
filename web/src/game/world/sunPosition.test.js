// FB6: NOAA sun position. Reference times fetched 2026-12-24 from the sunrise-sunset.org API
// (https://api.sunrise-sunset.org/json?lat=..&lng=..&date=..&tzid=Asia/Kolkata), an independent calculator
// of the same quantities; station coordinates from Wikidata (docs/network-data/coords.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sunPosition, sunTimes } from './sunPosition.js';

const hms = (s) => {
  const [h, m, x] = s.split(':').map(Number);
  return h * 3600 + m * 60 + x;
};
const CASES = [
  { place: 'New Delhi, June solstice', lat: 28.6423, lon: 77.22, date: { year: 2026, month: 6, day: 21 }, rise: '05:23:47', noon: '12:22:54', set: '19:22:01' },
  { place: 'New Delhi, December solstice', lat: 28.6423, lon: 77.22, date: { year: 2026, month: 12, day: 21 }, rise: '07:09:29', noon: '12:19:04', set: '17:28:39' },
  { place: 'Howrah, March equinox', lat: 22.5829, lon: 88.3428, date: { year: 2026, month: 3, day: 20 }, rise: '05:40:42', noon: '11:44:09', set: '17:47:36' },
  { place: 'Chennai, September equinox', lat: 13.0848, lon: 80.2749, date: { year: 2026, month: 9, day: 22 }, rise: '05:57:56', noon: '12:01:41', set: '18:05:26' },
  { place: 'Mumbai CSMT, December solstice', lat: 18.9398, lon: 72.8355, date: { year: 2026, month: 12, day: 21 }, rise: '07:06:51', noon: '12:36:37', set: '18:06:23' },
];

test('sunrise, solar noon and sunset within 2 minutes of the reference', () => {
  for (const c of CASES) {
    const t = sunTimes(c.lat, c.lon, c.date);
    for (const [k, ref] of [['sunrise', c.rise], ['noon', c.noon], ['sunset', c.set]]) {
      const err = Math.abs(t[k] - hms(ref));
      assert.ok(err < 120, `${c.place} ${k}: ${(t[k] / 3600).toFixed(3)} h vs ${ref} (${err.toFixed(0)} s off)`);
    }
  }
});

test('sun position: on the horizon at sunrise, highest at solar noon, east in the morning, south at noon in winter', () => {
  for (const c of CASES) {
    const t = sunTimes(c.lat, c.lon, c.date);
    const rise = sunPosition(c.lat, c.lon, c.date, t.sunrise);
    // NOAA's sunrise is at zenith 90.833° (refraction + radius), i.e. the centre 0.833° below the horizon
    assert.ok(Math.abs(rise.elevation + 0.833) < 0.15, `${c.place} rise elevation ${rise.elevation}`);
    assert.ok(rise.azimuth > 55 && rise.azimuth < 125, `${c.place} rise azimuth ${rise.azimuth}`);
    const set = sunPosition(c.lat, c.lon, c.date, t.sunset);
    assert.ok(set.azimuth > 235 && set.azimuth < 305, `${c.place} set azimuth ${set.azimuth}`);
    const noon = sunPosition(c.lat, c.lon, c.date, t.noon);
    assert.ok(noon.elevation > sunPosition(c.lat, c.lon, c.date, t.noon - 1800).elevation);
    assert.ok(noon.elevation > sunPosition(c.lat, c.lon, c.date, t.noon + 1800).elevation);
  }
  // Delhi, 21 Dec noon: 90 − 28.64 − 23.44 ≈ 37.9°, due south
  const d = sunPosition(28.6423, 77.22, { year: 2026, month: 12, day: 21 }, sunTimes(28.6423, 77.22, { year: 2026, month: 12, day: 21 }).noon);
  assert.ok(Math.abs(d.elevation - 37.9) < 0.3, `Delhi winter noon ${d.elevation}`);
  assert.ok(Math.abs(d.azimuth - 180) < 1, `Delhi winter noon azimuth ${d.azimuth}`);
  // Chennai is south of the June sun: at noon on 21 Jun the sun stands in the north
  const ch = { year: 2026, month: 6, day: 21 };
  assert.ok(sunPosition(13.0848, 80.2749, ch, sunTimes(13.0848, 80.2749, ch).noon).azimuth < 10 || sunPosition(13.0848, 80.2749, ch, sunTimes(13.0848, 80.2749, ch).noon).azimuth > 350);
  // midnight: well below the horizon
  assert.ok(sunPosition(22.58, 88.34, { year: 2026, month: 3, day: 20 }, 0).elevation < -40);
});
