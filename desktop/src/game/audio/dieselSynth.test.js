import test from 'node:test';
import assert from 'node:assert/strict';
import { DIESEL_BANDS, dieselWeights, firingHz, renderDieselLoop } from './dieselSynth.js';

const RATE = 22050;

test('every loop is whole engine cycles, equally loud, unclipped and without a seam', () => {
  for (const band of DIESEL_BANDS) {
    const x = renderDieselLoop(band, RATE, 2);
    const cycles = (x.length / RATE / 120) * band.rpm;
    assert.ok(Math.abs(cycles - Math.round(cycles)) < 0.001, `${band.rpm}: ${cycles} cycles`);
    let sum = 0;
    let peak = 0;
    let step = 0;
    for (let i = 0; i < x.length; i++) {
      sum += x[i] * x[i];
      peak = Math.max(peak, Math.abs(x[i]));
      if (i) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
    }
    const rms = Math.sqrt(sum / x.length);
    assert.ok(rms > 0.15 && rms < 0.22 && peak < 1, `${band.rpm}: rms ${rms} peak ${peak}`);
    assert.ok(Math.abs(x[0] - x.at(-1)) <= step, 'no jump where the loop closes');
  }
});

test('sixteen cylinders fire 53 times a second at idle and 140 at full speed', () => {
  assert.equal(Math.round(firingHz(400)), 53);
  assert.equal(firingHz(1050), 140);
});

test('the loops crossfade at constant power', () => {
  for (let rpm = 380; rpm <= 1080; rpm += 35) {
    const w = dieselWeights(rpm);
    assert.ok(Math.abs(w.reduce((a, g) => a + g * g, 0) - 1) < 1e-9, `${rpm}`);
  }
});
