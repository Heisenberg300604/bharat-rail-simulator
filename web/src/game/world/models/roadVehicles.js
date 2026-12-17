// Indian road vehicles, built from simple shapes (original models).
//
// Paint mask: every part that should take the vehicle's own body colour is
// built in pure white (#ffffff). The material's shader multiplies ONLY those
// vertices by the per-instance colour, so a single InstancedMesh per type
// draws a whole fleet of differently coloured cars, with glass, tyres and
// trim untouched. Lamps are a second mesh (key 'lamp') that glows at night.
//
// Every model faces +X, sits on y = 0, and is centred on its wheelbase.
import * as THREE from 'three';
import { ModelBuilder } from '../modelBuilder.js';

const PAINT = '#ffffff';
const GLASS = '#1b252d';
const TYRE = '#161616';
const TRIM = '#2a2d31';
const CHROME = '#b9bfc5';
const HEAD = '#fff4d2';
const TAIL = '#d81d14';

function wheels(b, xs, zs, r, w) {
  for (const x of xs) {
    for (const z of zs) {
      b.cylinder({ radius: r, length: w, axis: 'z', position: [x, r, z], color: TYRE, segments: 12 });
      b.cylinder({ radius: r * 0.55, length: w + 0.01, axis: 'z', position: [x, r, z], color: '#8d949b', segments: 8 });
    }
  }
}
function lamps(b, x, y, zs, color, r = 0.08) {
  for (const z of zs) b.cylinder({ radius: r, length: 0.04, axis: 'x', position: [x, y, z], color, mat: 'lamp', segments: 10 });
}

/** Maruti-style hatchback (the most common car on Indian roads). */
function hatchback() {
  const b = new ModelBuilder();
  b.box([-1.85, 1.85], [0.3, 0.86], [-0.82, 0.82], PAINT);
  b.prism(
    [
      [-1.75, 0.86],
      [0.55, 0.86],
      [1.0, 0.86],
      [0.35, 1.42],
      [-1.55, 1.44],
      [-1.8, 1.0],
    ],
    -0.76,
    0.76,
    PAINT,
  );
  b.box([-1.5, 0.3], [0.92, 1.36], [-0.775, 0.775], GLASS); // side windows
  b.add(new THREE.BoxGeometry(0.03, 0.5, 1.38), { color: GLASS, position: [0.72, 1.12, 0], rotation: [0, 0, 0.88] }); // windscreen
  b.box([-1.82, -1.78], [0.98, 1.34], [-0.62, 0.62], GLASS);
  b.box([1.82, 1.9], [0.28, 0.5], [-0.84, 0.84], TRIM); // bumpers
  b.box([-1.9, -1.82], [0.28, 0.5], [-0.84, 0.84], TRIM);
  wheels(b, [-1.2, 1.2], [-0.78, 0.78], 0.3, 0.18);
  lamps(b, 1.86, 0.7, [-0.6, 0.6], HEAD, 0.09);
  lamps(b, -1.86, 0.78, [-0.66, 0.66], TAIL, 0.07);
  return b.build();
}

/** Compact SUV (Bolero/Scorpio-style boxy profile). */
function suv() {
  const b = new ModelBuilder();
  b.box([-2.15, 2.15], [0.42, 1.12], [-0.9, 0.9], PAINT);
  b.box([-2.05, 0.9], [1.12, 1.82], [-0.86, 0.86], PAINT);
  b.box([-1.9, 0.75], [1.2, 1.72], [-0.875, 0.875], GLASS);
  b.add(new THREE.BoxGeometry(0.03, 0.62, 1.5), { color: GLASS, position: [1.05, 1.45, 0], rotation: [0, 0, 0.3] });
  b.box([2.1, 2.2], [0.35, 0.62], [-0.92, 0.92], TRIM);
  b.box([2.12, 2.18], [0.7, 1.0], [-0.4, 0.4], CHROME); // grille
  b.box([-2.2, -2.1], [0.35, 0.62], [-0.92, 0.92], TRIM);
  b.cylinder({ radius: 0.34, length: 0.22, axis: 'x', position: [-2.25, 1.0, 0], color: TYRE }); // spare wheel
  b.box([-1.6, 0.5], [1.84, 1.88], [-0.7, 0.7], TRIM); // roof rails
  wheels(b, [-1.4, 1.35], [-0.84, 0.84], 0.36, 0.24);
  lamps(b, 2.16, 0.86, [-0.68, 0.68], HEAD, 0.11);
  lamps(b, -2.16, 1.0, [-0.78, 0.78], TAIL, 0.08);
  return b.build();
}

/** CNG auto-rickshaw: green body, yellow canopy (Delhi colours). */
function autoRickshaw() {
  const b = new ModelBuilder();
  b.box([-1.1, 1.0], [0.32, 0.95], [-0.66, 0.66], '#1d7a35');
  b.box([0.5, 1.32], [0.38, 0.92], [-0.42, 0.42], '#1d7a35');
  b.box([-1.15, 0.62], [0.95, 1.72], [-0.67, 0.67], '#f2c21a');
  b.cylinder({ radius: 0.66, length: 0.62, axis: 'x', position: [0.82, 1.12, 0], color: '#f2c21a', segments: 14 });
  b.box([-1.18, 0.82], [1.72, 1.78], [-0.69, 0.69], '#202326');
  b.box([0.66, 0.7], [1.0, 1.52], [-0.52, 0.52], GLASS);
  b.box([-0.9, 0.5], [0.95, 1.6], [-0.672, 0.672], '#141819'); // open sides
  b.box([-0.5, 0.2], [0.55, 0.95], [-0.3, 0.3], '#1a1a1a'); // seat
  b.cylinder({ radius: 0.24, length: 0.12, axis: 'z', position: [1.0, 0.24, 0], color: TYRE });
  wheels(b, [-0.7], [-0.6, 0.6], 0.24, 0.12);
  lamps(b, 1.34, 0.76, [0], HEAD, 0.09);
  lamps(b, -1.12, 0.6, [-0.56, 0.56], TAIL, 0.05);
  return b.build();
}

/** State transport bus: body colour from the instance (red/orange/green/blue). */
function bus() {
  const b = new ModelBuilder();
  const HL = 5.2;
  const HW = 1.27;
  b.box([-HL, HL], [0.55, 1.75], [-HW, HW], PAINT);
  b.box([-HL, HL], [1.75, 2.75], [-HW, HW], '#ebe4d2');
  b.box([-HL, HL], [2.75, 3.15], [-HW, HW], '#d9d1bd');
  for (const z of [-HW - 0.005, HW + 0.005]) {
    b.box([-HL + 0.7, HL - 1.1], [1.85, 2.6], [z - 0.01, z + 0.01], GLASS);
    for (let x = -HL + 1.6; x <= HL - 1.6; x += 1.35) b.box([x - 0.06, x + 0.06], [1.85, 2.6], [z - 0.015, z + 0.015], '#ebe4d2');
  }
  b.box([HL - 0.02, HL + 0.02], [1.7, 2.62], [-HW + 0.08, HW - 0.08], GLASS);
  b.box([HL - 0.03, HL + 0.035], [2.66, 2.92], [-0.85, 0.85], '#f3c623'); // destination board
  b.box([HL, HL + 0.12], [0.42, 0.78], [-HW, HW], TRIM);
  b.box([-HL - 0.1, -HL], [0.42, 0.78], [-HW, HW], TRIM);
  b.box([HL - 2.8, HL - 1.9], [0.6, 2.6], [HW, HW + 0.02], '#3a3f45'); // door
  wheels(b, [-HL + 2.3, HL - 2.3], [-HW + 0.12, HW - 0.12], 0.5, 0.3);
  lamps(b, HL + 0.06, 0.88, [-0.9, 0.9], HEAD, 0.13);
  lamps(b, -HL - 0.06, 0.95, [-1.0, 1.0], TAIL, 0.1);
  return b.build();
}

/** Tata-style goods truck: painted cab and tall wooden body. */
function truck() {
  const b = new ModelBuilder();
  const HL = 4.2;
  b.box([-HL, HL], [0.55, 0.95], [-1.05, 1.05], TRIM);
  b.box([HL - 2.3, HL], [0.95, 2.75], [-1.15, 1.15], PAINT); // cab in the instance colour
  b.box([HL - 0.08, HL + 0.04], [0.95, 1.4], [-1.18, 1.18], '#e8aa12'); // decorated bumper
  b.box([HL - 0.35, HL + 0.02], [1.8, 2.5], [-1.0, 1.0], GLASS);
  b.box([HL - 2.0, HL - 0.6], [1.85, 2.45], [-1.155, 1.155], GLASS);
  b.box([HL - 2.32, HL - 2.28], [2.75, 3.3], [-1.15, 1.15], PAINT); // painted crown over the cab
  b.box([-HL, HL - 2.42], [0.95, 2.85], [-1.22, 1.22], '#7d5a35'); // wooden body
  for (let x = -HL + 0.4; x < HL - 2.5; x += 0.7) b.box([x - 0.03, x + 0.03], [0.95, 2.85], [-1.235, 1.235], '#5b3f22');
  b.box([-HL - 0.02, HL - 2.4], [1.8, 1.92], [-1.24, 1.24], '#f0c018');
  b.box([-HL - 0.05, -HL], [0.95, 2.85], [-1.22, 1.22], '#6a4b2b'); // tailgate ("HORN OK PLEASE")
  b.box([-HL - 0.06, -HL - 0.05], [1.4, 1.75], [-0.85, 0.85], '#f2d64a');
  wheels(b, [HL - 1.25], [-1.08, 1.08], 0.5, 0.26);
  wheels(b, [-HL + 1.7], [-1.0, 1.0], 0.5, 0.42);
  lamps(b, HL + 0.05, 1.05, [-0.85, 0.85], HEAD, 0.12);
  lamps(b, -HL - 0.07, 0.85, [-1.0, 1.0], TAIL, 0.09);
  return b.build();
}

/** Motorcycle with a rider (helmet) — paint = fuel tank & panels. */
function motorcycle() {
  const b = new ModelBuilder();
  wheels(b, [-0.68, 0.68], [0], 0.31, 0.1);
  b.box([-0.55, 0.45], [0.35, 0.6], [-0.12, 0.12], TRIM);
  b.box([0.05, 0.55], [0.62, 0.86], [-0.17, 0.17], PAINT); // tank
  b.box([-0.62, 0.05], [0.7, 0.8], [-0.14, 0.14], '#111'); // seat
  b.box([-0.75, -0.45], [0.55, 0.72], [-0.18, 0.18], PAINT); // tail panel
  b.add(new THREE.BoxGeometry(0.05, 0.6, 0.05), { color: CHROME, position: [0.62, 0.62, 0], rotation: [0, 0, -0.35] }); // fork
  b.cylinder({ radius: 0.015, length: 0.66, axis: 'z', position: [0.5, 1.0, 0], color: '#222' }); // handlebar
  // rider
  b.box([-0.42, -0.08], [0.8, 1.42], [-0.2, 0.2], '#3b4a6b'); // torso (shirt)
  b.box([-0.35, 0.25], [0.66, 0.84], [-0.24, 0.24], '#2a2f3a'); // thighs
  b.add(new THREE.BoxGeometry(0.62, 0.08, 0.08), { color: '#3b4a6b', position: [0.18, 1.18, 0.2], rotation: [0, 0, -0.5] });
  b.add(new THREE.BoxGeometry(0.62, 0.08, 0.08), { color: '#3b4a6b', position: [0.18, 1.18, -0.2], rotation: [0, 0, -0.5] });
  b.add(new THREE.SphereGeometry(0.15, 10, 8), { color: '#222', position: [-0.22, 1.58, 0] }); // helmet
  lamps(b, 0.72, 0.92, [0], HEAD, 0.08);
  lamps(b, -0.78, 0.68, [0], TAIL, 0.05);
  return b.build();
}

/** Tractor (paint) pulling a trolley — slow, very common near villages. */
function tractor() {
  const b = new ModelBuilder();
  b.box([0.4, 2.0], [0.7, 1.35], [-0.42, 0.42], PAINT); // bonnet
  b.box([-0.4, 0.45], [0.6, 1.0], [-0.55, 0.55], PAINT);
  b.box([-0.45, -0.2], [1.0, 1.55], [-0.2, 0.2], '#222'); // seat back
  b.box([1.95, 2.05], [0.75, 1.25], [-0.32, 0.32], '#cfd4d8'); // grille
  b.cylinder({ radius: 0.04, length: 0.7, position: [1.6, 1.7, 0.25], color: '#333' }); // exhaust
  b.cylinder({ radius: 0.62, length: 0.38, axis: 'z', position: [-0.1, 0.62, 0.62], color: TYRE });
  b.cylinder({ radius: 0.62, length: 0.38, axis: 'z', position: [-0.1, 0.62, -0.62], color: TYRE });
  b.cylinder({ radius: 0.36, length: 0.2, axis: 'z', position: [1.6, 0.36, 0.5], color: TYRE });
  b.cylinder({ radius: 0.36, length: 0.2, axis: 'z', position: [1.6, 0.36, -0.5], color: TYRE });
  // trolley full of sugarcane / straw
  b.box([-4.6, -1.0], [0.75, 1.35], [-1.0, 1.0], '#3f6e8c');
  b.box([-4.5, -1.1], [1.35, 2.3], [-0.95, 0.95], '#c8a24e');
  b.box([-1.0, -0.4], [0.75, 0.82], [-0.06, 0.06], TRIM);
  b.cylinder({ radius: 0.42, length: 0.25, axis: 'z', position: [-2.8, 0.42, 1.0], color: TYRE });
  b.cylinder({ radius: 0.42, length: 0.25, axis: 'z', position: [-2.8, 0.42, -1.0], color: TYRE });
  lamps(b, 2.06, 1.1, [-0.3, 0.3], HEAD, 0.08);
  lamps(b, -4.62, 0.9, [-0.85, 0.85], TAIL, 0.06);
  return b.build();
}

// ---- A3 (docs/WORLD_AND_FLEET_PLAN.md §6), Rich scenery only: two-wheelers and slow road users ----
const SKIN = '#8a5a3c';
function rider(b, x, seatY, shirt, { legsForward = 0.3, lean = -0.2 } = {}) {
  b.box([x - 0.17, x + 0.13], [seatY, seatY + 0.6], [-0.19, 0.19], shirt); // torso
  b.box([x - 0.12, x + legsForward], [seatY - 0.08, seatY + 0.08], [-0.2, 0.2], '#2a2f3a'); // thighs
  b.add(new THREE.BoxGeometry(0.5, 0.07, 0.07), { color: shirt, position: [x + 0.2, seatY + 0.42, 0.2], rotation: [0, 0, lean] });
  b.add(new THREE.BoxGeometry(0.5, 0.07, 0.07), { color: shirt, position: [x + 0.2, seatY + 0.42, -0.2], rotation: [0, 0, lean] });
  b.add(new THREE.SphereGeometry(0.12, 10, 8), { color: SKIN, position: [x - 0.02, seatY + 0.76, 0] }); // head
  b.add(new THREE.SphereGeometry(0.125, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), { color: '#1b1b1b', position: [x - 0.03, seatY + 0.79, 0] }); // hair
}

/** Scooter with a rider and, on most, a pillion in a sari (paint = the scooter's body). */
function scooter() {
  const b = new ModelBuilder();
  wheels(b, [-0.58, 0.6], [0], 0.24, 0.1);
  b.box([-0.35, 0.45], [0.28, 0.36], [-0.16, 0.16], PAINT); // floorboard
  b.box([-0.82, -0.25], [0.32, 0.72], [-0.2, 0.2], PAINT); // rear cowl over the engine
  b.box([0.45, 0.6], [0.3, 0.95], [-0.2, 0.2], PAINT); // front apron
  b.box([0.5, 0.72], [0.86, 1.02], [-0.12, 0.12], PAINT); // headset
  b.box([-0.75, -0.1], [0.72, 0.8], [-0.15, 0.15], '#141414'); // seat
  b.cylinder({ radius: 0.015, length: 0.6, axis: 'z', position: [0.58, 1.0, 0], color: '#222' }); // handlebar
  rider(b, -0.25, 0.8, '#2f4f7f', { legsForward: 0.55 });
  // pillion, side-saddle in a sari
  b.box([-0.72, -0.48], [0.8, 1.35], [-0.18, 0.18], '#c2185b');
  b.box([-0.7, -0.5], [0.42, 0.82], [0.18, 0.34], '#c2185b'); // legs to one side
  b.add(new THREE.SphereGeometry(0.11, 10, 8), { color: SKIN, position: [-0.6, 1.47, 0] });
  b.add(new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), { color: '#1b1b1b', position: [-0.61, 1.5, 0] });
  lamps(b, 0.73, 0.94, [0], HEAD, 0.07);
  lamps(b, -0.84, 0.6, [0], TAIL, 0.045);
  return b.build();
}

/** Bicycle and rider (paint = the rider's shirt). */
function bicycle() {
  const b = new ModelBuilder();
  for (const x of [-0.53, 0.53]) {
    b.cylinder({ radius: 0.34, length: 0.04, axis: 'z', position: [x, 0.34, 0], color: TYRE, segments: 14 });
    b.cylinder({ radius: 0.3, length: 0.045, axis: 'z', position: [x, 0.34, 0], color: '#9aa0a6', segments: 14 });
  }
  const bar = (x0, y0, x1, y1, color = '#1e1e1e') => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    b.add(new THREE.BoxGeometry(len, 0.035, 0.035), { color, position: [(x0 + x1) / 2, (y0 + y1) / 2, 0], rotation: [0, 0, Math.atan2(y1 - y0, x1 - x0)] });
  };
  bar(-0.53, 0.34, -0.1, 0.36); // chain stay
  bar(-0.1, 0.36, -0.22, 0.86); // seat tube
  bar(-0.22, 0.82, 0.42, 0.86); // top tube
  bar(-0.1, 0.36, 0.42, 0.8); // down tube
  bar(0.42, 0.95, 0.53, 0.34, '#9aa0a6'); // fork
  bar(-0.53, 0.34, -0.22, 0.86);
  b.box([-0.32, -0.12], [0.88, 0.93], [-0.08, 0.08], '#141414'); // saddle
  b.cylinder({ radius: 0.013, length: 0.55, axis: 'z', position: [0.4, 1.0, 0], color: '#222' });
  b.box([-0.7, -0.4], [0.75, 0.8], [-0.12, 0.12], '#3a3a3a'); // carrier
  rider(b, -0.2, 0.92, PAINT, { legsForward: 0.25, lean: -0.5 });
  b.box([-0.05, 0.08], [0.25, 0.85], [-0.2, -0.12], '#2a2f3a'); // a leg down to the pedal
  b.box([-0.05, 0.08], [0.25, 0.85], [0.12, 0.2], '#2a2f3a');
  return b.build();
}

/** Cycle-rickshaw: rider in front, a passenger under the folding hood (paint = the hood). */
function cycleRickshaw() {
  const b = new ModelBuilder();
  b.cylinder({ radius: 0.33, length: 0.04, axis: 'z', position: [1.05, 0.33, 0], color: TYRE, segments: 14 });
  for (const z of [-0.5, 0.5]) b.cylinder({ radius: 0.33, length: 0.05, axis: 'z', position: [-0.6, 0.33, z], color: TYRE, segments: 14 });
  b.cylinder({ radius: 0.03, length: 1.05, axis: 'z', position: [-0.6, 0.33, 0], color: '#333' }); // rear axle
  b.box([-0.25, 1.05], [0.5, 0.55], [-0.04, 0.04], '#1e1e1e'); // frame to the front wheel
  b.box([0.35, 0.6], [0.9, 0.95], [-0.08, 0.08], '#141414'); // rider's saddle
  b.box([-0.95, -0.25], [0.55, 0.75], [-0.55, 0.55], '#5c3b23'); // footboard and body
  b.box([-1.0, -0.5], [0.75, 0.95], [-0.5, 0.5], '#2d5aa0'); // passenger seat
  b.box([-1.05, -0.95], [0.95, 1.3], [-0.5, 0.5], '#2d5aa0'); // seat back
  // folding hood: three bows covered by the paint
  b.box([-1.1, -0.3], [1.85, 1.9], [-0.55, 0.55], PAINT);
  b.box([-1.15, -1.05], [1.0, 1.9], [-0.55, 0.55], PAINT);
  for (const z of [-0.55, 0.55]) {
    b.box([-1.1, -0.75], [1.0, 1.9], [z - 0.01, z + 0.01], PAINT); // hood side, closed only at the back
    b.box([-0.75, -0.3], [1.82, 1.9], [z - 0.02, z + 0.02], PAINT); // front bow
    b.box([-0.36, -0.3], [1.3, 1.9], [z - 0.02, z + 0.02], '#2a2a2a'); // hood strut
  }
  rider(b, 0.45, 0.95, '#e8e3d3', { legsForward: 0.3, lean: -0.5 });
  rider(b, -0.75, 0.88, '#7a4a8a', { legsForward: 0.45, lean: 0.4 }); // passenger
  return b.build();
}

/** Bullock cart: a pair of white bullocks, wooden cart with big spoked wheels, a load of straw (paint = the load). */
function bullockCart() {
  const b = new ModelBuilder();
  for (const z of [-0.42, 0.42]) {
    b.box([1.15, 2.45], [0.75, 1.3], [z - 0.24, z + 0.24], '#e7e1d4'); // body
    b.box([1.6, 1.95], [1.3, 1.5], [z - 0.14, z + 0.14], '#e7e1d4'); // hump
    b.box([2.35, 2.85], [1.0, 1.35], [z - 0.13, z + 0.13], '#d9d2c4'); // head
    b.add(new THREE.ConeGeometry(0.04, 0.35, 6), { color: '#3b2e25', position: [2.45, 1.48, z + Math.sign(z) * 0.1], rotation: [Math.sign(z) * 0.5, 0, 0] }); // horn
    for (const lx of [1.3, 2.3]) for (const lz of [-0.13, 0.13]) b.box([lx - 0.06, lx + 0.06], [0, 0.78], [z + lz - 0.06, z + lz + 0.06], '#cfc7b8'); // legs
  }
  b.box([1.9, 2.0], [1.45, 1.55], [-0.75, 0.75], '#6b4a2a'); // yoke
  b.box([-0.2, 1.95], [0.9, 0.98], [-0.05, 0.05], '#6b4a2a'); // pole
  b.box([-2.3, 0.2], [0.85, 0.97], [-0.85, 0.85], '#7a5232'); // deck
  for (const z of [-0.85, 0.85]) b.box([-2.3, 0.2], [0.97, 1.3], [z - 0.03, z + 0.03], '#6b4a2a'); // side rails
  for (const z of [-0.98, 0.98]) {
    b.cylinder({ radius: 0.72, length: 0.08, axis: 'z', position: [-1.0, 0.72, z], color: '#5a3d22', segments: 16 });
    b.cylinder({ radius: 0.6, length: 0.09, axis: 'z', position: [-1.0, 0.72, z], color: '#8a6a48', segments: 16 });
  }
  b.cylinder({ radius: 0.05, length: 2.0, axis: 'z', position: [-1.0, 0.72, 0], color: '#3b2e25' });
  b.box([-2.2, -0.2], [0.97, 1.75], [-0.8, 0.8], PAINT); // the load
  rider(b, 0.05, 1.0, '#e8e3d3', { legsForward: 0.35, lean: -0.3 }); // driver on the pole end
  return b.build();
}

/**
 * Vehicle catalogue. length = bumper to bumper (m) for spacing in traffic,
 * speed = typical cruising speed (km/h), weight = share of traffic,
 * colors = body colours picked per vehicle.
 */
export const VEHICLE_TYPES = {
  car: { build: hatchback, length: 3.9, speed: [45, 70], weight: 30, colors: ['#f2f2f0', '#c9ccd0', '#8f959b', '#b3242b', '#1f4f8f', '#2c2f33', '#e9e3d3', '#7a1f2a', '#d76a1e'] },
  suv: { build: suv, length: 4.5, speed: [45, 70], weight: 12, colors: ['#f2f2f0', '#2c2f33', '#8f959b', '#53361f', '#b3242b'] },
  auto: { build: autoRickshaw, length: 2.6, speed: [30, 45], weight: 18, colors: ['#ffffff'] },
  bike: { build: motorcycle, length: 2.0, speed: [40, 65], weight: 18, colors: ['#b3242b', '#1b1b1b', '#1f4f8f', '#e8e8e8', '#5a5f66'] },
  bus: { build: bus, length: 10.6, speed: [40, 55], weight: 6, colors: ['#b8321d', '#d2691e', '#2f7d3b', '#2459a3'] },
  truck: { build: truck, length: 8.6, speed: [30, 50], weight: 8, colors: ['#e3542a', '#2a6fb3', '#d63a8a', '#e3b01c', '#2f8a4a'] },
  tractor: { build: tractor, length: 6.8, speed: [18, 28], weight: 4, colors: ['#c4221a', '#2c6a3a', '#1f5aa8'] },
  // A3, Rich scenery only (weight 0 keeps the Classic fleet exactly as it was; richWeight is used instead).
  // kerb: rides at the left edge of the lane; faster traffic passes it (simulation/roadTraffic.js).
  scooter: { build: scooter, length: 1.8, speed: [35, 55], weight: 0, richWeight: 12, colors: ['#e8e8e8', '#b3242b', '#1f4f8f', '#2c2f33', '#8fb7c9', '#e3b01c'] },
  bicycle: { build: bicycle, length: 1.75, speed: [12, 18], weight: 0, richWeight: 7, kerb: true, colors: ['#f2f2f0', '#3b6ea8', '#c9b27a', '#7a3a3a', '#5f8a5a'] },
  rickshaw: { build: cycleRickshaw, length: 2.7, speed: [9, 14], weight: 0, richWeight: 3, kerb: true, colors: ['#1f4f8f', '#2f7d3b', '#b3242b', '#2c2f33'] },
  cart: { build: bullockCart, length: 5.3, speed: [6, 9], weight: 0, richWeight: 2, kerb: true, colors: ['#d8b866', '#c9a24e', '#b5a17a'] },
};

/** Body material: per-instance colour only on painted (white) vertices. */
export function createVehicleMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>',
      `vColor = vec4(1.0);
      vColor.rgb *= color;
      #ifdef USE_INSTANCING_COLOR
        float isPaint = step(2.995, color.r + color.g + color.b);
        vColor.rgb = mix(vColor.rgb, instanceColor.rgb, isPaint);
      #endif`,
    );
  };
  mat.customProgramCacheKey = () => 'brs-vehicle-paint';
  return mat;
}
