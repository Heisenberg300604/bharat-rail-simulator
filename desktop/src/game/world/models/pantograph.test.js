import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVbPantographRig,
  easePanto,
  solveVbPantoRig,
  stepPantoLift,
  VB_PANTO_FOLDED_Y,
  VB_PANTO_LOWER_S,
  VB_PANTO_RAISE_S,
  VB_PANTO_WIRE_Y,
} from './pantograph.js';

describe('Vande Bharat articulated pantograph', () => {
  it('hits exact folded/raised heights and conserves rigid link lengths across full travel', () => {
    const rig = buildVbPantographRig();
    const folded = solveVbPantoRig(0, rig);
    const raised = solveVbPantoRig(1, rig);

    assert.equal(folded.headY, VB_PANTO_FOLDED_Y);
    assert.equal(raised.headY, VB_PANTO_WIRE_Y);
    assert.equal(folded.headX, rig.headX);
    assert.equal(raised.headX, rig.headX);

    let prevY = -Infinity;
    for (let i = 0; i <= 100; i++) {
      const t = i / 100;
      const p = solveVbPantoRig(t, rig);
      assert.ok(Number.isFinite(p.kneeX) && Number.isFinite(p.kneeY), `finite knee at t=${t}`);
      assert.ok(Number.isFinite(p.lowerAngle) && Number.isFinite(p.upperAngle), `finite angles at t=${t}`);
      assert.ok(p.headY >= prevY - 1e-12, `monotonic headY at t=${t}`);
      assert.ok(p.kneeY >= 4.5, `knee stays clear above base frame at t=${t} (got ${p.kneeY})`);
      prevY = p.headY;

      const lowerTipX = rig.pivotX + rig.L1 * Math.cos(p.lowerAngle);
      const lowerTipY = rig.pivotY + rig.L1 * Math.sin(p.lowerAngle);
      assert.ok(Math.hypot(lowerTipX - p.kneeX, lowerTipY - p.kneeY) < 1e-9, `lower link length exact at t=${t}`);

      const cradleY = p.headY - 0.08;
      const upperTipX = p.kneeX + rig.L2 * Math.cos(p.upperAngle);
      const upperTipY = p.kneeY + rig.L2 * Math.sin(p.upperAngle);
      assert.ok(Math.hypot(upperTipX - p.headX, upperTipY - cradleY) < 1e-9, `upper link length exact at t=${t}`);
    }
  });

  it('steps smoothly with distinct raise and lower durations and supports mid-stroke reversal', () => {
    assert.equal(easePanto(-0.5), 0);
    assert.equal(easePanto(1.5), 1);

    let lift = 0;
    const steps = 40;
    for (let i = 0; i < steps; i++) lift = stepPantoLift(lift, 1, 0.05);
    assert.ok(lift > 0.85 && lift < 0.96, `after 2.0 s lift should be near raised (${lift})`);
    for (let i = 0; i < 10; i++) lift = stepPantoLift(lift, 1, 0.05);
    assert.equal(lift, 1);

    // Reverse partway through lowering without snapping
    const mid = stepPantoLift(1, 0, 0.1);
    assert.ok(mid < 1 && mid > 0.9);
    const backUp = stepPantoLift(mid, 1, 0.1);
    assert.ok(backUp > mid && backUp <= 1);
    assert.ok(VB_PANTO_LOWER_S < VB_PANTO_RAISE_S, 'gravity-assisted lowering is slightly faster than raising');
    assert.equal(stepPantoLift(0.5, 1, 5.0), 0.5 + Math.min(0.1 / VB_PANTO_RAISE_S, 0.5));
  });
});
