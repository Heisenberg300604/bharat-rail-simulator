import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qualityFor } from './detectQuality.js';

test('discrete and Apple GPUs get high', () => {
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
  assert.equal(qualityFor('Apple M2'), 'high');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
});

test('Iris Xe / Arc get medium', () => {
  assert.equal(qualityFor('Intel Iris Xe Graphics'), 'medium');
  assert.equal(qualityFor('Intel(R) Arc(TM) A370M Graphics'), 'medium');
});

test('UHD, integrated Radeon and unknown GPUs get low', () => {
  assert.equal(qualityFor('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'low');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'low');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'low');
  assert.equal(qualityFor(''), 'low');
  assert.equal(qualityFor('WebKit WebGL'), 'low');
});

test('phones, old Intel HD, software rendering and tiny machines get ultraLow', () => {
  assert.equal(qualityFor('Mali-G57 MC2'), 'ultraLow');
  assert.equal(qualityFor('Adreno (TM) 610'), 'ultraLow');
  assert.equal(qualityFor('ANGLE (Intel, Intel(R) HD Graphics 520 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'ultraLow');
  assert.equal(qualityFor('Google SwiftShader'), 'ultraLow');
  assert.equal(qualityFor('llvmpipe (LLVM 15.0.7, 256 bits)'), 'ultraLow');
  assert.equal(qualityFor('ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)'), 'ultraLow');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce GTX 1650)', { memoryGb: 2 }), 'ultraLow');
  assert.equal(qualityFor('ANGLE (Intel, Intel(R) UHD Graphics 620)', { cores: 2 }), 'ultraLow');
  assert.equal(qualityFor('ANGLE (Intel, Intel(R) UHD Graphics 620)', { memoryGb: 8, cores: 8 }), 'low');
});
