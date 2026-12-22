// Realistic night (docs/NIGHT_PLAN.md): exactly off by day and in the evening, and lamp light only where a lamp can reach.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { computeEnvironment, TIME_OF_DAY, WEATHER } from './environment.js';
import { lampLightAt, addLampLight } from './stationLight.js';
import { ModelBuilder } from './modelBuilder.js';

test('the realistic night is exactly 0 in Morning, Afternoon and Evening in every weather, and 1 at Night', () => {
  for (const time of Object.keys(TIME_OF_DAY)) {
    for (const weather of Object.keys(WEATHER)) {
      assert.equal(computeEnvironment(time, weather, 1500, { fog: 1, rain: 1, cloud: 1 }).nightFx, time === 'night' ? 1 : 0, `${time} ${weather}`);
    }
  }
});

const light = { roofs: [{ x0: -50, x1: 50, z0: -10, z1: -2, y: 5.4 }], posts: [{ x: 100, y: 5.8, z: -6 }] };

test('station lamps light the floor, walls and ceiling under a roof, not the top of it', () => {
  const floor = lampLightAt(light, 0, 0.84, -6, 0, 1, 0);
  assert.ok(floor > 0.1 && floor < 0.4, `floor ${floor}`);
  assert.ok(lampLightAt(light, 0, 5.4, -6, 0, -1, 0) > 0.05, 'ceiling');
  assert.equal(lampLightAt(light, 0, 5.58, -6, 0, 1, 0), 0, 'roof top');
});

test('beyond the platform only faces turned towards it are lit, and far away nothing is', () => {
  assert.ok(lampLightAt(light, 0, 3, -13, 0, 0, 1) > 0.03, 'wall facing the platform');
  assert.equal(lampLightAt(light, 0, 3, -13, 0, 0, -1), 0, 'its back');
  assert.equal(lampLightAt(light, 0, 3, -40, 0, 0, 1), 0, 'far away');
});

test('a mast lights the ground under it, fading out with distance', () => {
  const under = lampLightAt(light, 100, 0.84, -6, 0, 1, 0);
  assert.ok(under > lampLightAt(light, 108, 0.84, -6, 0, 1, 0));
  assert.equal(lampLightAt(light, 125, 0.84, -6, 0, 1, 0), 0);
});

test('a long box cut along x keeps its size and texture scale, and carries lamp light per corner', () => {
  const make = (segX) => new ModelBuilder().box([-60, 60], [0, 1], [-10, -2], '#ffffff', { uvScale: 6, segX }).build().body;
  const plain = make(1);
  const cut = make(12);
  assert.deepEqual(cut.boundingBox, plain.boundingBox);
  const range = (g) => { // texture repeats over the whole box
    const b = new THREE.Box2().setFromPoints(Array.from({ length: g.attributes.uv.count }, (_, i) => new THREE.Vector2().fromBufferAttribute(g.attributes.uv, i)));
    return [b.min.x, b.min.y, b.max.x, b.max.y].map((v) => Math.round(v * 1000) / 1000);
  };
  assert.deepEqual(range(cut), range(plain));
  addLampLight(cut, light);
  assert.equal(cut.attributes.aLamp.count, cut.attributes.position.count);
  assert.ok(cut.attributes.aLamp.array.some((v) => v > 20));
});
