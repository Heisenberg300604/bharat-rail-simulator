import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherTimeline, weatherAt, weatherNews, weatherParams, climateFor, viewHidden } from './weatherTimeline.js';

const sample = (tl, every = 10, until = 3600) => {
  const out = [];
  for (let t = 0; t <= until; t += every) out.push({ t, ...weatherAt(tl, t) });
  return out;
};

test('weather timeline: same seed, same weather; another seed differs', () => {
  const a = createWeatherTimeline({ seed: 7, climate: 'monsoon' });
  const b = createWeatherTimeline({ seed: 7, climate: 'monsoon' });
  const c = createWeatherTimeline({ seed: 8, climate: 'monsoon' });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.keys, c.keys);
});

test('weather timeline: values stay in 0..1 and never change faster than 0.2 per 5 s', () => {
  for (const climate of ['winter', 'monsoon', 'dry'])
    for (const timeKey of ['morning', 'noon', 'evening', 'night'])
      for (let seed = 1; seed < 30; seed++) {
        const s = sample(createWeatherTimeline({ seed, climate, timeKey }), 5);
        for (let i = 0; i < s.length; i++) {
          for (const k of ['fog', 'rain', 'cloud']) {
            assert.ok(s[i][k] >= 0 && s[i][k] <= 1, `${climate} ${timeKey} ${k}=${s[i][k]}`);
            if (i) assert.ok(Math.abs(s[i][k] - s[i - 1][k]) < 0.2, `${climate} ${timeKey} seed ${seed}: ${k} jumped at ${s[i].t}s`);
          }
        }
      }
});

test('winter morning starts in dense fog that lifts; winter night fog forms', () => {
  for (let seed = 1; seed < 20; seed++) {
    const m = createWeatherTimeline({ seed, climate: 'winter', timeKey: 'morning' });
    assert.ok(weatherAt(m, 0).fog >= 0.85);
    assert.ok(weatherAt(m, 30 * 60).fog <= 0.15);
    const n = createWeatherTimeline({ seed, climate: 'winter', timeKey: 'night' });
    assert.ok(weatherAt(n, 0).fog <= 0.2);
    assert.ok(weatherAt(n, 30 * 60).fog >= 0.85);
  }
});

test('monsoon: it rains and clears again within the first hour', () => {
  for (let seed = 1; seed < 20; seed++) {
    const s = sample(createWeatherTimeline({ seed, climate: 'monsoon', timeKey: 'noon' }), 10);
    assert.ok(s.some((x) => x.rain > 0.3), `seed ${seed}: no rain`);
    const wet = s.findIndex((x) => x.rain > 0.3);
    assert.ok(s.slice(wet).some((x) => x.rain === 0), `seed ${seed}: never cleared`);
  }
});

test('weather news: each message is announced once, when its change begins', () => {
  const tl = createWeatherTimeline({ seed: 3, climate: 'monsoon' });
  let all = [];
  for (let t = 0; t < 3600; t += 0.5) all = all.concat(weatherNews(tl, t, t + 0.5));
  const says = tl.keys.filter((k, i) => i > 0 && k.say && tl.keys[i - 1].t < 3600).length;
  assert.equal(all.length, says);
  assert.ok(all.some((m) => m.startsWith('Rain moving in')));
});

test('weather params: the ends match the fixed presets', () => {
  const clear = weatherParams({});
  assert.equal(clear.haze, 0);
  assert.equal(clear.sunScale, 1);
  assert.ok(clear.fogFar >= 1500); // clear: the quality preset decides
  const fog = weatherParams({ fog: 1 });
  assert.ok(Math.abs(fog.fogFar - 240) < 1e-6 && Math.abs(fog.fogNear - 8) < 1e-6);
  assert.ok(Math.abs(fog.haze - 0.85) < 1e-9 && Math.abs(fog.sunScale - 0.3) < 1e-9);
  const rain = weatherParams({ rain: 1, cloud: 1 });
  assert.ok(Math.abs(rain.fogFar - 650) < 1e-6 && Math.abs(rain.fogNear - 40) < 1e-6);
  assert.ok(Math.abs(rain.haze - 0.55) < 1e-9 && Math.abs(rain.sunScale - 0.25) < 1e-9);
  assert.ok(viewHidden({ fog: 0.9, rain: 0 }) && viewHidden({ fog: 0, rain: 0.5 }) && !viewHidden({ fog: 0.3, rain: 0.1 }));
});

test('climate per route: Delhi plains winter, Konkan monsoon, Gatimaan dry', () => {
  assert.equal(climateFor('ndls-gzb', 'plains'), 'winter');
  assert.equal(climateFor('konkan', 'konkan'), 'monsoon');
  assert.equal(climateFor('gatimaan', 'plains'), 'dry');
  assert.equal(climateFor('net-x-y', 'unknown'), 'dry');
});
