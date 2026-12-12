import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qualityFor, parseGpu } from './detectQuality.js';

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

test('parseGpu splits vendor, family, model and Apple tier', () => {
  assert.deepEqual(parseGpu('ANGLE (NVIDIA, NVIDIA GeForce GT 710 (0x0000128B) Direct3D11 vs_5_0 ps_5_0, D3D11)'), {
    vendor: 'nvidia',
    family: 'gt',
    model: 710,
    tier: null,
  });
  assert.deepEqual(parseGpu('ANGLE (AMD, AMD Radeon RX 7800 XT (0x744C) Direct3D11)'), { vendor: 'amd', family: 'rx', model: 7800, tier: null });
  assert.deepEqual(parseGpu('Apple M3 Max'), { vendor: 'apple', family: 'm', model: 3, tier: 'max' });
  assert.deepEqual(parseGpu('Intel(R) UHD Graphics 630'), { vendor: 'intel', family: 'uhd', model: null, tier: null });
});

test('GT 710 class is medium (the 40–50 FPS target card)', () => {
  const gt710 = 'ANGLE (NVIDIA, NVIDIA GeForce GT 710 (0x0000128B) Direct3D11 vs_5_0 ps_5_0, D3D11)';
  assert.equal(qualityFor(gt710, { memoryGb: 8, cores: 8 }), 'medium');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce GT 1030 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'medium');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce MX350 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'medium');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce GTX 750 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'medium');
});

test('GTX 1650 is medium and GTX 1660 Super is high (no prefix mix-ups)', () => {
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F82) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'medium');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 SUPER (0x00001F50) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'medium');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER (0x000021C4) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce GTX 970 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce GTX 960 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'medium');
});

test('RTX 3070 and 4070 laptops are ultra; RTX 3060 and 4060 stay high', () => {
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Laptop GPU (0x000025A0) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'ultra');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'ultra');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'ultra');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA GeForce RTX 2080 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
});

test('RX 6600 and 6800 / RX 7800 XT split at the model number', () => {
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon RX 6600 XT (0x73FF) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon RX 6800 XT (0x73BF) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'ultra');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon RX 7800 XT (0x747E) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'ultra');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon RX 7600 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon RX 6500 XT Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'medium');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'high');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon RX 550 Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'medium');
});

test('Apple chips: base is high, Pro / Max / Ultra are ultra', () => {
  assert.equal(qualityFor('Apple M1'), 'high');
  assert.equal(qualityFor('Apple M4'), 'high');
  assert.equal(qualityFor('Apple M1 Pro'), 'ultra');
  assert.equal(qualityFor('Apple M2 Max'), 'ultra');
  assert.equal(qualityFor('Apple M2 Ultra'), 'ultra');
});

test('unlisted or masked GPUs fall to low', () => {
  assert.equal(qualityFor('ANGLE (NVIDIA, NVIDIA Quadro P2000 Direct3D11)'), 'low');
  assert.equal(qualityFor('ANGLE (AMD, AMD Radeon 780M Graphics Direct3D11)'), 'low');
  assert.equal(qualityFor('ANGLE (Intel, Intel(R) Iris(R) Plus Graphics 640 Direct3D11)'), 'low');
  assert.equal(qualityFor('ANGLE (Something Unknown GPU 9000)'), 'low');
});
