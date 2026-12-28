// Procedural single-arm high-speed pantograph (Brecknell Willis / Schunk WBL style)
// for Indian Railways Vande Bharat trainsets (vb-mid.glb / vb-mid-orange.glb lack
// roof pantographs). Mounted on the two Trailer Cars (cars 2 and 7 of an 8-car rake).
// Vehicle frame: x forward, y up (0 = rail top), z right.
// Raised carbon contact strips touch exactly y = 5.50 m (TRACK.railTop + 5.5 OHE wire).
import { ModelBuilder } from '../modelBuilder.js';

export const VB_PANTO_MOUNT_X = -3.6; // clear of AC pods (|x| >= 8 m) and orange service hatch (+1 m)
export const VB_PANTO_ROOF_Y = 4.10; // slightly recessed into 4.12–4.14 m crown so there is no gap
export const VB_PANTO_WIRE_Y = 5.50; // matches CONTACT_WIRE_HEIGHT above rail top
export const VB_PANTO_FOLDED_Y = 4.62; // carbon strip top when parked on rubber rest pads
export const VB_PANTO_RAISE_S = 2.2; // pneumatic lift duration (s)
export const VB_PANTO_LOWER_S = 1.6; // controlled gravity drop duration (s)
export const VB_PANTO_ARC_THRESHOLD = 0.96; // lift needed before OHE sparks may fire

const STEEL_DARK = '#2a2e33';
const FRAME_GREY = '#464b52';
const ARM_RED = '#c42822';
const INSULATOR = '#7a3f28';
const ALU = '#bcc2c8';
const CARBON = '#1e2024';
const BUS = '#9aa0a6';
const CRADLE_DROP = 0.08;
const LOWER_ARM_LEN = Math.hypot(1.66, 0.08);
const UPPER_ARM_LEN = 1.04;

/** Smooth zero-velocity, zero-acceleration easing for pneumatic end cushioning. */
export function easePanto(u) {
  const c = Math.max(0, Math.min(1, u));
  return c * c * c * (c * (6 * c - 15) + 10);
}

/** Step normalised pantograph lift [0..1] towards target with realistic raise/lower speeds. */
export function stepPantoLift(current, target, dt) {
  const safeDt = Math.min(Math.max(dt, 0), 0.1);
  if (safeDt === 0 || current === target) return Math.max(0, Math.min(1, current));
  const rate = target > current ? 1 / VB_PANTO_RAISE_S : 1 / VB_PANTO_LOWER_S;
  const next = current < target ? Math.min(target, current + rate * safeDt) : Math.max(target, current - rate * safeDt);
  return Math.max(0, Math.min(1, next));
}

/**
 * Exact 2-bar IK solver keeping rigid arm lengths `L1`, `L2` and a strictly horizontal panhead
 * centred over `rig.headX`. Writes into `out` when provided to avoid per-frame allocations.
 */
export function solveVbPantoRig(lift, rig, out = {}) {
  const eased = easePanto(lift);
  const headY = rig.foldedHeadY + (rig.raisedHeadY - rig.foldedHeadY) * eased;
  const cradleY = headY - CRADLE_DROP;
  const dx = rig.headX - rig.pivotX;
  const dy = cradleY - rig.pivotY;
  const rawDist = Math.hypot(dx, dy);
  const minDist = Math.abs(rig.L1 - rig.L2) + 1e-4;
  const maxDist = rig.L1 + rig.L2 - 1e-4;
  const d = Math.max(minDist, Math.min(maxDist, rawDist));
  const ux = rawDist > 1e-6 ? dx / rawDist : 1;
  const uy = rawDist > 1e-6 ? dy / rawDist : 0;
  const a = (rig.L1 * rig.L1 - rig.L2 * rig.L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, rig.L1 * rig.L1 - a * a));
  // Elbow stays on the +X (folded-back) side of pivot -> cradle
  const kneeX = rig.pivotX + a * ux + h * uy;
  const kneeY = rig.pivotY + a * uy - h * ux;

  out.kneeX = kneeX;
  out.kneeY = kneeY;
  out.headX = rig.headX;
  out.headY = headY;
  out.lowerAngle = Math.atan2(kneeY - rig.pivotY, kneeX - rig.pivotX);
  out.upperAngle = Math.atan2(cradleY - kneeY, rig.headX - kneeX);
  return out;
}

/** Ribbed ceramic standoff insulator along Y. */
function insulator(b, x, z, y0, h, r = 0.068) {
  b.cylinder({ radius: r * 0.72, length: h, position: [x, y0 + h * 0.5, z], color: INSULATOR, segments: 10 });
  for (let i = 1; i <= 3; i++) {
    b.cylinder({ radius: r * 1.18, length: 0.022, position: [x, y0 + (h * i) / 4, z], color: '#8f4d33', segments: 10 });
  }
  b.cylinder({ radius: r * 0.9, length: 0.028, position: [x, y0 + h + 0.012, z], color: STEEL_DARK, segments: 10 });
}

/**
 * Build an articulated 4-part single-arm pantograph rig sharing one vertex-coloured material:
 *  - `base`: plinth, insulators, HV busbar, arrester, H-frame, actuator, rest pads & pivot axle
 *  - `lowerArm`: local origin at `[pivotX, pivotY, 0]`, extends along +X by `L1` with knee hinge
 *  - `upperArm`: local origin at `[kneeX, kneeY, 0]`, extends along +X by `L2`
 *  - `head`: local origin at `[headX, headY, 0]` (carbon rubbing strips flush at local `y = 0`)
 */
export function buildVbPantographRig({ mountX = VB_PANTO_MOUNT_X } = {}) {
  const y0 = VB_PANTO_ROOF_Y;
  const baseY = y0 + 0.28; // 4.38 m
  const pivotX = mountX - 0.58;
  const pivotY = baseY + 0.08; // 4.46 m
  const headX = mountX + 0.04;
  const L1 = LOWER_ARM_LEN;
  const L2 = UPPER_ARM_LEN;

  // 1. Static roof base frame & insulators
  const baseBuilder = new ModelBuilder();
  baseBuilder.box([mountX - 1.08, mountX + 1.08], [y0 - 0.03, y0 + 0.08], [-0.72, 0.72], '#373b40');
  baseBuilder.box([mountX - 0.98, mountX + 0.98], [y0 + 0.08, y0 + 0.11], [-0.64, 0.64], FRAME_GREY);
  for (const dx of [-0.78, 0.78]) {
    for (const dz of [-0.52, 0.52]) {
      insulator(baseBuilder, mountX + dx, dz, y0 + 0.08, 0.2);
    }
  }
  insulator(baseBuilder, mountX - 1.38, 0.0, y0, 0.26, 0.062);
  baseBuilder.beam([mountX - 1.38, y0 + 0.28, 0], [mountX - 0.78, baseY, 0], 0.035, 0.035, BUS);
  baseBuilder.cylinder({ radius: 0.048, length: 0.22, position: [mountX - 1.38, y0 + 0.11, -0.34], color: '#5c6168', segments: 8 });
  baseBuilder.beam([mountX - 1.38, y0 + 0.24, -0.34], [mountX - 1.38, y0 + 0.28, 0], 0.024, 0.024, BUS);
  for (const dz of [-0.52, 0.52]) {
    baseBuilder.box([mountX - 0.86, mountX + 0.86], [baseY - 0.03, baseY + 0.05], [dz - 0.06, dz + 0.06], STEEL_DARK);
  }
  for (const dx of [-0.72, 0.05, 0.72]) {
    baseBuilder.box([mountX + dx - 0.055, mountX + dx + 0.055], [baseY - 0.02, baseY + 0.055], [-0.54, 0.54], STEEL_DARK);
  }
  baseBuilder.cylinder({ radius: 0.095, length: 0.28, axis: 'x', position: [mountX - 0.36, baseY + 0.08, 0], color: '#222529', segments: 10 });
  for (const dz of [-0.34, 0.34]) {
    baseBuilder.box([mountX - 0.08, mountX + 0.08], [baseY + 0.05, baseY + 0.12], [dz - 0.06, dz + 0.06], '#1c1d1f');
  }
  baseBuilder.cylinder({ radius: 0.048, length: 0.76, axis: 'z', position: [pivotX, pivotY, 0], color: STEEL_DARK, segments: 10 });

  // 2. Lower arm (origin at pivot, tip at [+L1, 0, 0])
  const lowerBuilder = new ModelBuilder();
  for (const dz of [-0.28, 0.28]) {
    lowerBuilder.beam([0, 0, dz], [L1, 0, dz * 0.85], 0.068, 0.082, ARM_RED);
  }
  lowerBuilder.beam([0.15, 0, -0.27], [L1 - 0.15, 0, 0.23], 0.032, 0.032, ARM_RED);
  lowerBuilder.beam([0.12, -0.02, 0], [L1 - 0.06, -0.06, 0], 0.032, 0.032, '#6c727a');
  lowerBuilder.cylinder({ radius: 0.052, length: 0.58, axis: 'z', position: [L1, 0, 0], color: STEEL_DARK, segments: 10 });

  // 3. Upper twin V-arm (origin at knee, tip at [+L2, 0, 0])
  const upperBuilder = new ModelBuilder();
  for (const dz of [-0.23, 0.23]) {
    upperBuilder.beam([0, 0, dz], [L2, 0, dz * 0.7], 0.046, 0.052, ARM_RED);
  }
  // Offset on local -Y so when rotated ~156–180° (pointing back toward -X), rod rides cleanly on top
  upperBuilder.beam([0, -0.03, 0], [L2 - 0.06, 0.02, 0], 0.024, 0.024, '#6c727a');

  // 4. Twin-strip collector head (origin at carbon rubbing strip top centre)
  const headBuilder = new ModelBuilder();
  headBuilder.box([-0.18, 0.18], [-CRADLE_DROP - 0.03, -CRADLE_DROP + 0.02], [-0.28, 0.28], STEEL_DARK);
  for (const dx of [-0.11, 0.11]) {
    headBuilder.box([dx - 0.032, dx + 0.032], [-0.065, -0.026], [-0.82, 0.82], ALU);
    headBuilder.box([dx - 0.026, dx + 0.026], [-0.026, 0], [-0.76, 0.76], CARBON);
  }
  for (const dz of [-0.78, -0.32, 0.32, 0.78]) {
    headBuilder.box([-0.14, 0.14], [-0.068, -0.028], [dz - 0.02, dz + 0.02], ALU);
  }
  for (const side of [-1, 1]) {
    headBuilder.beam([0, -0.042, side * 0.80], [0, -0.16, side * 1.00], 0.032, 0.044, ALU);
    headBuilder.beam([-0.11, -0.045, side * 0.78], [0, -0.05, side * 0.83], 0.024, 0.032, ALU);
    headBuilder.beam([0.11, -0.045, side * 0.78], [0, -0.05, side * 0.83], 0.024, 0.032, ALU);
  }

  return {
    base: baseBuilder.build().body,
    lowerArm: lowerBuilder.build().body,
    upperArm: upperBuilder.build().body,
    head: headBuilder.build().body,
    pivotX,
    pivotY,
    headX,
    foldedHeadY: VB_PANTO_FOLDED_Y,
    raisedHeadY: VB_PANTO_WIRE_Y,
    L1,
    L2,
  };
}

