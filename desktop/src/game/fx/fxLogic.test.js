import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasMrtSupport,
  shouldEnableSsr,
  shouldEnableHeatHaze,
  motionBlurTapsFor,
  smokeModeFor,
  smokeEmissionRate,
  heatHazeStrengthFor,
  isElectricLoco,
  pantographArcChance,
  wheelSparkRate,
  brakeReleaseSmokeIntensity,
} from './fxLogic.js';

test('preset gating disables heavy PostFX on low/medium and scales on high/ultra', () => {
  assert.equal(hasMrtSupport({ isWebGL2: true, maxColorAttachments: 4 }), true);
  assert.equal(hasMrtSupport({ isWebGL2: false, maxColorAttachments: 4 }), false);
  assert.equal(shouldEnableSsr({ ssr: 'off' }, { ssr: 'on' }, { hasFloatDepth: true }), false);
  assert.equal(shouldEnableSsr({ ssr: 'optin' }, { ssr: 'on' }, { hasFloatDepth: true, reversedDepth: true }), true);
  assert.equal(shouldEnableSsr({ ssr: 'on' }, {}, { hasFloatDepth: true, reversedDepth: true }), true);
  assert.equal(shouldEnableHeatHaze({ heatHaze: 'on' }, { heatHaze: 'off' }), false);
  assert.equal(shouldEnableHeatHaze({ heatHaze: 'on' }, {}), true);
  assert.equal(motionBlurTapsFor({ motionBlur: 'on', motionBlurTaps: 12 }, { motionBlur: 'medium' }), 8);
  assert.equal(motionBlurTapsFor({ motionBlur: 'on', motionBlurTaps: 12 }, { motionBlur: 'high' }), 12);
  assert.equal(motionBlurTapsFor({ motionBlur: 'off', motionBlurTaps: 0 }, { motionBlur: 'high' }), 0);
  assert.equal(smokeModeFor({ volumetricSmoke: 'raymarch' }, { volumetricSmoke: 'off' }), 'off');
  assert.ok(smokeEmissionRate({ throttle: 1, speedMps: 25, isDiesel: true }) > smokeEmissionRate({ throttle: 0.1, speedMps: 0, isDiesel: true }));
  assert.equal(smokeEmissionRate({ throttle: 1, speedMps: 25, isDiesel: false }), 0);
  assert.equal(heatHazeStrengthFor({ isSummerMidday: true, rain: 0.8 }), 0);
});

test('pantograph arc & wheel spark helpers scale realistically', () => {
  assert.equal(isElectricLoco('wap7'), true);
  assert.equal(isElectricLoco('vb'), true);
  assert.equal(isElectricLoco('wdm3d'), false);
  assert.equal(pantographArcChance({ isElectric: false, speedMps: 30, rain: 1 }), 0);
  assert.equal(pantographArcChance({ isElectric: true, speedMps: 1, rain: 1 }), 0);
  assert.ok(
    pantographArcChance({ isElectric: true, speedMps: 25, teAbs: 180, rain: 0.8 }) >
      pantographArcChance({ isElectric: true, speedMps: 25, teAbs: 180, rain: 0 }),
  );
  assert.ok(
    pantographArcChance({ isElectric: true, speedMps: 20, inNeutralSection: true }) >
      pantographArcChance({ isElectric: true, speedMps: 20, rain: 0 }),
  );
  assert.equal(wheelSparkRate({ speedMps: 5, emergency: true }), 0);
  assert.equal(wheelSparkRate({ speedMps: 25, emergency: false, brakeHandle: 0.4 }), 0);
  assert.ok(wheelSparkRate({ speedMps: 25, emergency: true }) > wheelSparkRate({ speedMps: 25, brakeHandle: 0.8 }));
  assert.ok(wheelSparkRate({ speedMps: 20, throttle: 0.9, grade: 0.015 }) > wheelSparkRate({ speedMps: 20, throttle: 0.9, grade: 0 }));
  assert.ok(wheelSparkRate({ speedMps: 20, brakeHandle: 0.65, grade: -0.015 }) > 0);
  assert.equal(wheelSparkRate({ speedMps: 20, brakeHandle: 0.65, grade: 0 }), 0);
  assert.equal(brakeReleaseSmokeIntensity({ brakeReleasing: true, bc: 0, prevBc: 0, bp: 5, dt: 0.016 }), 0);
  assert.equal(brakeReleaseSmokeIntensity({ brakeReleasing: false, bc: 2.5, prevBc: 2.5, bp: 3.6, dt: 0.016 }), 0);
  assert.ok(brakeReleaseSmokeIntensity({ brakeReleasing: true, bc: 2.5, prevBc: 2.5, bp: 3.6, dt: 0.016 }) > 0.3);
  assert.ok(brakeReleaseSmokeIntensity({ brakeReleasing: true, bc: 1.8, prevBc: 1.82, bp: 4.1, dt: 0.016 }) > 0.8);
  assert.ok(brakeReleaseSmokeIntensity({ brakeReleasing: false, bc: 1.4, prevBc: 1.42, bp: 4.4, dt: 0.016 }) > 0.5);
});
