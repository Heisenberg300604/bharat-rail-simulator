import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as THREE from 'three';
import { BAY_HALF, BAY_XS, assembleSaloon, clearSaloon } from './coachBay.js';
import { COACH_MODELS, CONSISTS, COACH_SEATS, hasCoachSeats } from '../../config/gameConfig.js';
import { coachVariantKey } from './coaches.js';

const box = (x, y, z, size = 0.1) => new THREE.BoxGeometry(size, size, size).translate(x, y, z);

test('every coach bay model named in the config is in the repo', () => {
  for (const [key, m] of Object.entries(COACH_MODELS)) {
    if (m.bayFile) assert.ok(existsSync(new URL(`../../../../public/assets/models/stock/${m.bayFile}`, import.meta.url)), key);
  }
});

test('clearSaloon removes the fittings and keeps the shell', () => {
  const material = new THREE.MeshBasicMaterial();
  const kept = (g) => clearSaloon([{ geometry: g, material }])[0].geometry.index.count;
  assert.equal(kept(box(0, 2, 0.5)), 0, 'a berth goes');
  assert.equal(kept(box(BAY_XS[8], 2, 0.5)), 0, 'so does one in the last bay');
  assert.equal(kept(box(9.8, 2, 1)), 0, 'and the toilet wall');
  assert.equal(kept(box(0, 2, 1.7)), 36, 'the outer skin stays');
  assert.equal(kept(box(0, 0.8, 0)), 36, 'the underframe stays');
  assert.equal(kept(box(10.55, 2, 0)), 36, 'the gangway door stays');
});

test('assembleSaloon: your bay in full, eight light ones, eight partitions, fans that know their axle', () => {
  const piece = () => [{ geometry: box(0, 2, 0), material: new THREE.MeshBasicMaterial() }];
  const model = { Bay: piece(), BayLite: piece(), Part: piece(), PartLite: piece(), EndA: piece(), EndB: piece(), Labels: piece() };
  model.fans = [{ geometry: box(0, 3.6, 0.6), material: new THREE.MeshBasicMaterial(), pivot: [0, 3.6, 0.6], axis: [0, 1, 0] }];
  const parts = assembleSaloon(model);
  const count = (m) => parts.find((p) => p.material === m.material).geometry.index.count / 36;
  assert.equal(count(model.Bay[0]), 1);
  assert.equal(count(model.BayLite[0]), 8);
  assert.equal(count(model.Part[0]), 2);
  assert.equal(count(model.PartLite[0]), 6);
  const fans = parts.find((p) => p.material === model.fans[0].material).geometry;
  assert.equal(fans.index.count / 36, 9);
  assert.ok(Math.abs(fans.attributes.aPivot.getX(0) - 4 * 2 * BAY_HALF) < 1e-5);
  assert.ok(Math.abs(fans.attributes.aPivot.getY(0) - 3.6) < 1e-5);
});

test('the places in the coach are offered exactly on trains with the realistic saloon', () => {
  for (const [key, c] of Object.entries(CONSISTS)) {
    const bay = !!COACH_MODELS[coachVariantKey(c.type, c.livery)]?.bayFile;
    assert.equal(c.seats === true, bay, key);
    assert.equal(hasCoachSeats({ coachLivery: key, interior: 'model', icfRake: 'mixed' }), bay, key);
    assert.equal(hasCoachSeats({ coachLivery: key, interior: 'classic', icfRake: 'mixed' }), false, key);
  }
  assert.equal(hasCoachSeats({ coachLivery: 'icfBlue', interior: 'model', icfRake: 'ac' }), false, 'no saloon on an all-AC train');
  assert.equal(new Set(COACH_SEATS.map((s) => s.id)).size, 4);
});
