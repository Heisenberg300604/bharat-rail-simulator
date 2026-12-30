// Kavach, VCD and adhesion (run with: npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKavach, updateKavach, curveSpeed, KAVACH } from './kavach.js';
import { createVcd, updateVcd, VCD } from './vcd.js';
import { createTrainState, stepTrain, adhesionMu, ADHESION } from './trainSimulation.js';
import { TRAIN, FIXED_TIMESTEP, trainConfigFor } from '../config/gameConfig.js';

const DT = FIXED_TIMESTEP;
const NO = { leverUp: false, leverDown: false, brakeApply: false, brakeRelease: false };

// ---------------------------------------------------------------- Kavach
test('Kavach on a speed limit: up to +5 nothing, over +5 warns, over +10 throttle off + brake, never emergency', () => {
  const k = createKavach();
  const at = (kmh) => updateKavach(k, { speedMps: kmh / 3.6, lineLimitKmh: 100, limitsAhead: [] });
  at(104);
  assert.equal(k.state, 'normal');
  assert.equal(at(106), 'warn');
  assert.equal(k.brakeDemand, 0);
  assert.equal(k.throttleOff, false, 'a warning leaves the throttle to the driver');
  at(109);
  assert.equal(k.state, 'warning');
  assert.equal(at(111), 'intervene');
  assert.ok(k.brakeDemand > 0);
  assert.equal(k.throttleOff, true);
  at(130);
  assert.equal(k.state, 'full', 'far over the limit: full service, not emergency');
  assert.equal(k.emergency, false);
  assert.equal(k.interventions, 1);
});

test('Kavach brakes (throttle held at 0) until the train is back at the limit', () => {
  const k = createKavach();
  updateKavach(k, { speedMps: 112 / 3.6, lineLimitKmh: 100, limitsAhead: [] });
  updateKavach(k, { speedMps: 103 / 3.6, lineLimitKmh: 100, limitsAhead: [] });
  assert.ok(k.brakeDemand > 0, 'still braking at +3');
  assert.equal(k.throttleOff, true);
  updateKavach(k, { speedMps: 99.5 / 3.6, lineLimitKmh: 100, limitsAhead: [] });
  assert.equal(k.brakeDemand, 0);
  assert.equal(k.throttleOff, false);
});

test('a Kavach warning clears only below +3 (no flicker around +5)', () => {
  const k = createKavach();
  const at = (kmh) => updateKavach(k, { speedMps: kmh / 3.6, lineLimitKmh: 100, limitsAhead: [] });
  at(106);
  at(104);
  assert.equal(k.state, 'warning');
  assert.equal(at(106), null, 'no second warning');
  at(102);
  assert.equal(k.state, 'normal');
});

test('Kavach approaching a red signal keeps the tight margins (brakes at +5 over the curve)', () => {
  const k = createKavach();
  const red = { distance: 400, name: 'Home' };
  // the curve itself depends on speed (reaction distance): find a speed just past +5 over it
  const over = (v) => v - curveSpeed(400, 0, v / 3.6);
  let v = 20;
  while (over(v) <= 5.5) v += 0.25;
  assert.ok(over(v) < 10, 'well below the +10 a speed limit allows');
  assert.equal(updateKavach(k, { speedMps: v / 3.6, lineLimitKmh: 110, limitsAhead: [], redAhead: red }), 'intervene');
  assert.equal(k.throttleOff, true);
});

test('throttleOff winds the lever back to 0 and blocks notching up', () => {
  const cfg = trainConfigFor('wap7');
  const t = createTrainState({ startDistance: 300, minDistance: 0, maxDistance: 1e5, coachCount: 8, cfg });
  t.lever = 0.8;
  for (let s = 0; s < 5; s += DT) stepTrain(t, { ...NO, leverUp: true }, DT, cfg, { throttleOff: true });
  assert.equal(t.lever, 0);
  for (let s = 0; s < 1; s += DT) stepTrain(t, { ...NO, leverDown: true }, DT, cfg, { throttleOff: true });
  assert.ok(t.lever < 0, 'regen still allowed');
});

test('Kavach: a red signal ahead lowers the permitted speed along a braking curve to 0', () => {
  const k = createKavach();
  updateKavach(k, { speedMps: 25, lineLimitKmh: 110, limitsAhead: [], redAhead: { distance: 300, name: 'Home' } });
  assert.equal(k.target.label, 'EoA');
  assert.ok(k.permittedKmh < 110 && k.permittedKmh < curveSpeed(1000, 0, 25));
  updateKavach(k, { speedMps: 0, lineLimitKmh: 110, limitsAhead: [], redAhead: { distance: 0.5, name: 'Home' } });
  assert.ok(k.permittedKmh < 5);
});

test('Kavach trips (emergency) 30 m past a red signal', () => {
  const k = createKavach();
  assert.equal(updateKavach(k, { speedMps: 5, lineLimitKmh: 30, limitsAhead: [], passedRedBy: KAVACH.tripPast + 1 }), 'trip');
  assert.equal(k.emergency, true);
});

test('Kavach keeps closer urgent 80 km/h PSR as k.target over distant 60 km/h PSR regardless of order', () => {
  const k1 = createKavach();
  updateKavach(k1, {
    speedMps: 90 / 3.6,
    lineLimitKmh: 110,
    limitsAhead: [
      { distance: 300, kmh: 80, label: 'Near' },
      { distance: 1900, kmh: 60, label: 'Far' },
    ],
  });
  assert.equal(k1.target.kmh, 80);
  assert.equal(k1.target.distance, 300);
  assert.equal(k1.target.label, 'PSR');

  const k2 = createKavach();
  updateKavach(k2, {
    speedMps: 90 / 3.6,
    lineLimitKmh: 110,
    limitsAhead: [
      { distance: 1900, kmh: 60, label: 'Far' },
      { distance: 300, kmh: 80, label: 'Near' },
    ],
  });
  assert.equal(k2.target.kmh, 80);
  assert.equal(k2.target.distance, 300);
  assert.equal(k2.target.label, 'PSR');
});

test('Kavach keeps closer urgent 80 km/h PSR as k.target over distant red signal EoA at 1900 m', () => {
  const k = createKavach();
  updateKavach(k, {
    speedMps: 90 / 3.6,
    lineLimitKmh: 110,
    limitsAhead: [{ distance: 300, kmh: 80, label: 'Near' }],
    redAhead: { distance: 1900, name: 'Distant' },
  });
  assert.equal(k.target.kmh, 80);
  assert.equal(k.target.distance, 300);
  assert.equal(k.target.label, 'PSR');
});

// ---------------------------------------------------------------- VCD
test('VCD: 60 s without acting → 8 s warning → penalty; acting resets it', () => {
  const v = createVcd();
  const run = (s, ack = false) => {
    const evs = [];
    for (let t = 0; t < s; t += 0.5) {
      const e = updateVcd(v, { speedKmh: 60, ack, leverZero: false, dt: 0.5 });
      if (e) evs.push(e);
    }
    return evs;
  };
  assert.deepEqual(run(59.5), []);
  assert.deepEqual(run(1), ['warn']);
  run(1, true);
  assert.equal(v.phase, 'ok');
  assert.deepEqual(run(VCD.cycle + VCD.warn + 0.5), ['warn', 'penalty']);
  assert.equal(v.penalties, 1);
});

test('VCD is idle below 1.5 km/h and needs 160 s + throttle at 0 to reset after a penalty', () => {
  const v = createVcd();
  for (let t = 0; t < 200; t++) updateVcd(v, { speedKmh: 1, ack: false, dt: 1 });
  assert.equal(v.phase, 'ok');
  v.phase = 'penalty';
  v.penaltyT = 0;
  assert.equal(updateVcd(v, { speedKmh: 0, ack: true, leverZero: true, dt: 100 }), null);
  assert.equal(updateVcd(v, { speedKmh: 0, ack: true, leverZero: false, dt: 70 }), null);
  assert.equal(updateVcd(v, { speedKmh: 0, ack: true, leverZero: true, dt: 1 }), 'reset');
});

// ---------------------------------------------------------------- adhesion
test('dry rail: the WAP-7 never slips; wet rail: full power from a stand slips', () => {
  for (const [mu, expectSlip] of [
    [adhesionMu({}), false],
    [adhesionMu({ rain: 1 }), true],
  ]) {
    const t = createTrainState({ startDistance: 300, minDistance: 0, maxDistance: 1e5, coachCount: 8, cfg: TRAIN });
    for (let s = 0; s < 6; s += DT) stepTrain(t, { ...NO, brakeRelease: true }, DT, TRAIN, { mu });
    let slipped = false;
    for (let s = 0; s < 8; s += DT) {
      stepTrain(t, { ...NO, leverUp: true }, DT, TRAIN, { mu });
      slipped ||= t.slipping;
    }
    assert.equal(slipped, expectSlip, `µ=${mu}`);
  }
});

test('sand restores adhesion on wet rail', () => {
  assert.ok(adhesionMu({ rain: 1, sanding: true }) > adhesionMu({ rain: 1 }) + 0.05);
  assert.ok(adhesionMu({ sanding: true }) <= ADHESION.dry + 0.02);
});

test('extraBrake from Kavach applies the train brake; cutTraction removes power', () => {
  const cfg = trainConfigFor('wap7');
  const t = createTrainState({ startDistance: 300, minDistance: 0, maxDistance: 1e5, coachCount: 8, cfg });
  t.brakeHandle = 0;
  t.bp = 5;
  t.bc = 0;
  t.brakeSignal = 0;
  t.speedMps = 20;
  for (let s = 0; s < 5; s += DT) stepTrain(t, NO, DT, cfg, { extraBrake: 1, cutTraction: true });
  assert.ok(t.bc > 1.5, `bc ${t.bc}`);
  assert.ok(t.speedMps < 20);
});

// ---------------------------------------------------------------- new locos (sourced figures)
test('WAP-4 has no regenerative brake: BE on the lever gives no braking effort', () => {
  const cfg = trainConfigFor('wap4');
  const t = createTrainState({ startDistance: 300, minDistance: 0, maxDistance: 1e5, coachCount: 8, cfg });
  t.brakeHandle = 0;
  t.bp = 5;
  t.bc = 0;
  t.brakeSignal = 0;
  t.speedMps = 25;
  for (let s = 0; s < 4; s += DT) stepTrain(t, { ...NO, leverDown: true }, DT, cfg);
  assert.equal(t.forces.regen, 0);
});

test('WAP-5 runs to 160 km/h; the WAP-7 is held at 140', () => {
  for (const [id, max] of [
    ['wap5', 160],
    ['wap7', 140],
  ]) {
    const cfg = { ...trainConfigFor(id), coach: { ...TRAIN.coach, massT: 50 } };
    const t = createTrainState({ startDistance: 300, minDistance: 0, maxDistance: 1e6, coachCount: 4, cfg });
    t.brakeHandle = 0;
    t.bp = 5;
    t.bc = 0;
    t.brakeSignal = 0;
    for (let s = 0; s < 900; s += DT) stepTrain(t, { ...NO, leverUp: t.lever < 1 }, DT, cfg);
    assert.ok(Math.abs(t.speedMps * 3.6 - max) < 4, `${id} reached ${(t.speedMps * 3.6).toFixed(1)}`);
  }
});

test('the light WAP-5 slips on wet rail where it would not on dry', () => {
  const cfg = trainConfigFor('wap5');
  const t = createTrainState({ startDistance: 300, minDistance: 0, maxDistance: 1e5, coachCount: 8, cfg });
  for (let s = 0; s < 6; s += DT) stepTrain(t, { ...NO, brakeRelease: true }, DT, cfg, { mu: adhesionMu({ rain: 1 }) });
  let slipped = false;
  for (let s = 0; s < 8; s += DT) {
    stepTrain(t, { ...NO, leverUp: true }, DT, cfg, { mu: adhesionMu({ rain: 1 }) });
    slipped ||= t.slipping;
  }
  assert.ok(slipped);
});

test('WCAM-1 (AC mode): 120 km/h maximum and no dynamic brake', () => {
  const cfg = trainConfigFor('wcam1');
  assert.equal(cfg.locoMaxKmh, 120);
  assert.equal(cfg.regenMax_kN, 0);
  assert.equal(cfg.loco.massT, 112.8);
});
