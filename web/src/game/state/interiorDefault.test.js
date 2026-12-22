import test from 'node:test';
import assert from 'node:assert/strict';
import { interiorFor, INTERIOR_VERSION } from './interiorDefault.js';

test("coach interior: the owner's model is the default, except on the weakest preset", () => {
  assert.equal(interiorFor({}, 'medium').interior, 'model');
  assert.equal(interiorFor({}, 'ultraLow').interior, 'classic');
  assert.equal(interiorFor({ interior: 'nonsense', interiorVersion: INTERIOR_VERSION }, 'low').interior, 'model');
});

test('coach interior: an old saved "classic" moves over once, a later choice stays', () => {
  assert.equal(interiorFor({ interior: 'classic' }, 'medium').interior, 'model');
  assert.equal(interiorFor({ interior: 'classic', interiorVersion: INTERIOR_VERSION }, 'medium').interior, 'classic');
  assert.equal(interiorFor({ interior: 'model' }, 'ultraLow').interior, 'model');
});
