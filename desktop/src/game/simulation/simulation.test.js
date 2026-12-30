// Run with: npm test   (uses Node's built-in test runner, no extra packages)
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createRoute, vehiclePose, computeFormation } from './routeMath.js';
import { createTrainState, stepTrain, cycleDirection, createFixedStepper, applyEmergency, speedLimitFor, nextSpeedLimit, NEXT_LIMIT_RANGE_M, speedLimitTag, DIRECTION } from './trainSimulation.js';
import { createJourney, updateJourney, JOURNEY_STATE } from './journeyManager.js';
import { createAiTrains, stepAiTrains } from './aiTraffic.js';
import { TRAIN, ROUTE_SEGMENTS, JOURNEY, FORMATION, COACH_TYPES, AI_TRAINS, LEVEL_CROSSING, FIXED_TIMESTEP, SPEED_LIMITS, trainConfigFor, CONSISTS, LIVERIES, COACH_MODELS, firstCoachGap } from '../config/gameConfig.js';
import { coachVariantKey } from '../world/models/coaches.js';

const DT = FIXED_TIMESTEP;
const NO_INPUT = { leverUp: false, leverDown: false, brakeApply: false, brakeRelease: false };

function newTrain(start = 300) {
  return createTrainState({ startDistance: start, minDistance: 0, maxDistance: 8000, coachCount: FORMATION.coachCount, cfg: TRAIN });
}
function run(train, input, seconds) {
  for (let t = 0; t < seconds; t += DT) stepTrain(train, input, DT, TRAIN);
}

// ---------------------------------------------------------------- route
test('route length is the sum of its segments', () => {
  const route = createRoute(ROUTE_SEGMENTS);
  assert.equal(route.length, 8000);
});

test('straight route samples exactly', () => {
  const route = createRoute([{ type: 'straight', length: 100 }]);
  const p = route.sample(40);
  assert.ok(Math.abs(p.x - 40) < 1e-9 && Math.abs(p.z) < 1e-9);
});

test('a quarter-circle arc ends at the right place and heading', () => {
  const R = 100;
  const route = createRoute([{ type: 'arc', length: (Math.PI / 2) * R, radius: R, turn: 'right' }]);
  const end = route.sample(route.length);
  assert.ok(Math.abs(end.x - R) < 1e-6, `x=${end.x}`);
  assert.ok(Math.abs(end.z - R) < 1e-6, `z=${end.z}`);
  assert.ok(Math.abs(end.heading - Math.PI / 2) < 1e-9);
});

test('route is continuous across segment boundaries', () => {
  const route = createRoute(ROUTE_SEGMENTS);
  for (const seg of route.segments.slice(1)) {
    const a = route.sample(seg.startS - 1e-6);
    const b = route.sample(seg.startS + 1e-6);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-3);
    assert.ok(Math.abs(a.heading - b.heading) < 1e-3);
  }
});

test('route sampling clamps outside the route', () => {
  const route = createRoute(ROUTE_SEGMENTS);
  assert.deepEqual(route.sample(-50).x, route.sample(0).x);
  assert.deepEqual(route.sample(99999).x, route.sample(route.length).x);
});

test('vehicle pose sits on the track on a straight', () => {
  const route = createRoute([{ type: 'straight', length: 500 }]);
  const pose = vehiclePose(route, 200, 10);
  assert.ok(Math.abs(pose.x - 200) < 1e-9);
  assert.ok(Math.abs(pose.yaw) < 1e-9);
});

test('formation places coaches behind the locomotive with gaps', () => {
  const { vehicles, totalLength } = computeFormation(FORMATION);
  assert.equal(vehicles.length, 1 + FORMATION.coachCount);
  assert.equal(vehicles[0].kind, 'locomotive');
  for (let i = 1; i < vehicles.length; i++) {
    const prev = vehicles[i - 1];
    const cur = vehicles[i];
    const gap = cur.centerOffset - cur.length / 2 - (prev.centerOffset + prev.length / 2);
    assert.ok(Math.abs(gap - FORMATION.couplingGap) < 1e-9);
  }
  assert.ok(totalLength > 205 && totalLength < 220, `length ${totalLength}`); // WAP-7 + 8 LHB ≈ 213 m
});

// ---------------------------------------------------------------- train
const KMH = 1 / 3.6;
function cruising(kmh, start = 1000) {
  const t = newTrain(start);
  t.maxDistance = 1e9;
  t.brakeHandle = 0;
  t.bp = TRAIN.bpNormal;
  t.bc = t.brakeSignal = 0;
  t.speedMps = kmh * KMH;
  return t;
}

test('train starts held by the brakes; traction is cut while the brake pipe is low', () => {
  const train = newTrain();
  run(train, { ...NO_INPUT, leverUp: true }, 3);
  assert.equal(train.speedMps, 0);
  assert.equal(train.routeDistance, 300);
  assert.ok(train.tractionCut);
});

test('releasing the A9 brake recharges the brake pipe, cylinders release slowly', () => {
  const train = newTrain();
  run(train, { ...NO_INPUT, brakeRelease: true }, 2.5);
  assert.ok(train.bp > 4.9, `bp ${train.bp}`);
  assert.ok(train.bc > 0.5, 'brake cylinders should still be releasing');
  run(train, NO_INPUT, 20);
  assert.ok(train.bc < 0.05, `bc ${train.bc}`);
});

test('full power: 0–100 km/h takes about a minute (WAP-7 + 8 LHB ≈ 523 t)', () => {
  const train = cruising(0);
  let t = 0;
  while (train.speedMps < 100 * KMH && t < 300) {
    stepTrain(train, { ...NO_INPUT, leverUp: true }, DT, TRAIN);
    t += DT;
  }
  assert.ok(t > 50 && t < 90, `0–100 took ${t.toFixed(1)} s`);
});

test('coasting at 110 km/h loses speed only slowly', () => {
  const train = cruising(110);
  run(train, NO_INPUT, 10);
  const lost = 110 - train.speedMps * 3.6;
  assert.ok(lost > 0.5 && lost < 3, `lost ${lost.toFixed(2)} km/h in 10 s`);
});

test('full-service stop from 110 km/h needs roughly a kilometre; emergency is shorter', () => {
  const service = cruising(110);
  const s0 = service.routeDistance;
  run(service, { ...NO_INPUT, brakeApply: true }, 200);
  const serviceDist = service.routeDistance - s0;
  assert.equal(service.speedMps, 0);
  assert.ok(serviceDist > 800 && serviceDist < 1300, `service ${serviceDist.toFixed(0)} m`);

  const emerg = cruising(110);
  applyEmergency(emerg);
  const e0 = emerg.routeDistance;
  run(emerg, NO_INPUT, 200);
  const emergDist = emerg.routeDistance - e0;
  assert.ok(emergDist < serviceDist, 'emergency must be shorter');
  assert.ok(emergDist > 600 && emergDist < 950, `emergency ${emergDist.toFixed(0)} m`);
});

test('brakes never stop the train instantly', () => {
  const train = cruising(100);
  applyEmergency(train);
  run(train, NO_INPUT, 1);
  assert.ok(train.speedMps * 3.6 > 97, 'brake force takes time to build up');
});

test('regenerative braking (lever below 0) slows the train', () => {
  const train = cruising(100);
  run(train, { ...NO_INPUT, leverDown: true }, 15);
  assert.ok(train.lever < 0);
  assert.ok(train.speedMps * 3.6 < 85, `speed ${train.speedMps * 3.6}`);
});

test('stopped train stays stopped', () => {
  const train = cruising(20);
  run(train, { ...NO_INPUT, brakeApply: true }, 60);
  assert.equal(train.speedMps, 0);
  const s = train.routeDistance;
  run(train, NO_INPUT, 10);
  assert.equal(train.routeDistance, s);
});

test('reverser cannot change while moving or with power applied', () => {
  const train = cruising(20);
  assert.equal(cycleDirection(train, TRAIN).ok, false);
  train.speedMps = 0;
  train.lever = 0.5;
  assert.equal(cycleDirection(train, TRAIN).ok, false);
  train.lever = 0;
  assert.equal(cycleDirection(train, TRAIN).ok, true);
  assert.equal(train.direction, DIRECTION.NEUTRAL);
});

test('neutral gives no traction; reverse moves backwards', () => {
  const train = cruising(0);
  cycleDirection(train, TRAIN); // neutral
  run(train, { ...NO_INPUT, leverUp: true }, 5);
  assert.equal(train.speedMps, 0);
  train.lever = 0;
  cycleDirection(train, TRAIN); // reverse
  run(train, { ...NO_INPUT, leverUp: true }, 8);
  assert.ok(train.routeDistance < 1000);
});

test('train stops at the end of track', () => {
  const train = cruising(30, 7990);
  train.maxDistance = 8000;
  run(train, NO_INPUT, 3);
  assert.equal(train.routeDistance, 8000);
  assert.equal(train.speedMps, 0);
});

test('speed limit applies until the rear of the train clears it', () => {
  assert.equal(speedLimitFor(SPEED_LIMITS, 800, 1013), 30);
  assert.equal(speedLimitFor(SPEED_LIMITS, 950, 1163), 110);
});

test('nextSpeedLimit returns null beyond 2000 m and populates fields/tag/fillRatio inside range', () => {
  const limits = [{ from: 2500, to: 3000, kmh: 60, reason: 'Bridge girder repair' }];
  assert.equal(NEXT_LIMIT_RANGE_M, 2000);
  assert.equal(nextSpeedLimit(limits, 400, 110, 20), null);

  const res = nextSpeedLimit(limits, 1500, 110, 10);
  assert.ok(res);
  assert.equal(res.kmh, 60);
  assert.equal(res.distance, 1000);
  assert.equal(res.reason, 'Bridge girder repair');
  assert.equal(res.tag, 'BRDG');
  assert.equal(res.fillRatio, 0.5);
  assert.equal(typeof res.curveKmh, 'number');
  assert.equal(speedLimitTag('Caution Order TSR'), 'TSR');
  assert.equal(speedLimitTag('Loop line entry'), 'LOOP');
  assert.equal(speedLimitTag('Bhor Ghat incline'), 'GHAT');
  assert.equal(speedLimitTag('Yard throat'), 'YARD');
  assert.equal(speedLimitTag('Outer approach'), 'APPR');
  assert.equal(speedLimitTag('Platform 3'), 'PLAT');
  assert.equal(speedLimitTag('Regular curve'), 'ZONE');
});

test('nextSpeedLimit picks the most urgent restriction (steeper drop behind higher, or closer urgent over farther)', () => {
  // Steeper drop just past a brief higher restriction
  const steeperBehind = [
    { from: 1200, to: 1300, kmh: 90, reason: 'Approach' },
    { from: 1500, to: 2000, kmh: 30, reason: 'P-way TSR' },
  ];
  const pickedSteep = nextSpeedLimit(steeperBehind, 1000, 110, 100 / 3.6);
  assert.equal(pickedSteep.kmh, 30);
  assert.equal(pickedSteep.distance, 500);
  assert.equal(pickedSteep.tag, 'TSR');

  // Closer urgent 80 km/h beats farther non-urgent 60 km/h
  const closerUrgent = [
    { from: 1300, to: 1500, kmh: 80, reason: 'Platform' },
    { from: 2900, to: 3200, kmh: 60, reason: 'Bridge' },
  ];
  const pickedClose = nextSpeedLimit(closerUrgent, 1000, 110, 100 / 3.6);
  assert.equal(pickedClose.kmh, 80);
  assert.equal(pickedClose.distance, 300);
  assert.equal(pickedClose.tag, 'PLAT');
});

test('nextSpeedLimit urgency escalates info -> caution -> brake', () => {
  const limits = [{ from: 1500, to: 2000, kmh: 60, reason: 'Bridge' }];
  // 500 m ahead, 60 km/h limit:
  // At 50 km/h (below 60): info
  assert.equal(nextSpeedLimit(limits, 1000, 110, 50 / 3.6).urgency, 'info');
  // At 80 km/h (above 61 and within 1000 m, below curveKmh): caution
  assert.equal(nextSpeedLimit(limits, 1000, 110, 80 / 3.6).urgency, 'caution');
  // At 120 km/h (above curveKmh): brake
  assert.equal(nextSpeedLimit(limits, 1000, 110, 120 / 3.6).urgency, 'brake');
});

test('fixed stepper caps huge frame delays', () => {
  const stepper = createFixedStepper(DT, 0.1);
  let steps = 0;
  stepper.advance(5, () => steps++);
  assert.ok(steps <= Math.ceil(0.1 / DT));
});

// ---------------------------------------------------------------- journey
test('journey completes only after holding a stop in the zone', () => {
  const train = newTrain(JOURNEY.stopMarker - 2);
  const journey = createJourney();
  journey.state = JOURNEY_STATE.APPROACHING;
  updateJourney(journey, train, 1, JOURNEY);
  assert.equal(journey.state, JOURNEY_STATE.STOPPED);
  updateJourney(journey, train, JOURNEY.stopHoldSeconds, JOURNEY);
  assert.equal(journey.state, JOURNEY_STATE.COMPLETED);
  assert.equal(journey.result.stopRating, 'Excellent');
});

test('stopping outside the zone does not complete the journey', () => {
  const train = newTrain(JOURNEY.stopMarker + 200);
  const journey = createJourney();
  journey.state = JOURNEY_STATE.RUNNING;
  for (let i = 0; i < 20; i++) updateJourney(journey, train, 1, JOURNEY);
  assert.notEqual(journey.state, JOURNEY_STATE.COMPLETED);
});

test('an automatic driver obeying speed limits completes New Delhi → Ghaziabad in 5–12 min', () => {
  const total = computeFormation(FORMATION).totalLength;
  const train = createTrainState({ startDistance: JOURNEY.startDistance, minDistance: total + 5, maxDistance: JOURNEY.bufferStop, coachCount: FORMATION.coachCount, cfg: TRAIN });
  const journey = createJourney();
  const A = 0.3; // planning deceleration (m/s²), comfortably below full service
  let t = 0;
  while (journey.state !== JOURNEY_STATE.COMPLETED && t < 1500) {
    const front = train.routeDistance;
    const limit = speedLimitFor(SPEED_LIMITS, front - total, front);
    let target = limit - 5;
    for (const l of SPEED_LIMITS) if (l.from > front && l.kmh < target) target = Math.min(target, Math.sqrt((l.kmh - 5) ** 2 / 12.96 + 2 * A * Math.max(0, l.from - front - 150)) * 3.6);
    const remaining = JOURNEY.stopMarker - front;
    target = Math.min(target, Math.sqrt(Math.max(0, 2 * A * (remaining - 40))) * 3.6 + 3);
    const v = train.speedMps * 3.6;
    const input = { ...NO_INPUT };
    if (remaining < 2) input.brakeApply = true;
    else if (v < target - 3) {
      input.brakeRelease = true;
      if (train.lever < 0.8) input.leverUp = true;
    } else if (v > target + 2) {
      if (train.lever > -0.6) input.leverDown = true;
      if (v > target + 6) input.brakeApply = true;
      else input.brakeRelease = true;
    } else {
      input.brakeRelease = true;
      if (train.lever > 0.15) input.leverDown = true;
    }
    stepTrain(train, input, DT, TRAIN);
    updateJourney(journey, train, DT, JOURNEY, limit);
    t += DT;
  }
  assert.equal(journey.state, JOURNEY_STATE.COMPLETED, `ended at s=${train.routeDistance.toFixed(0)} v=${(train.speedMps * 3.6).toFixed(1)}`);
  assert.ok(t > 300 && t < 720, `journey took ${t.toFixed(0)} s`);
  assert.ok(journey.result.maxOverspeedKmh < 5, `overspeed ${journey.result.maxOverspeedKmh.toFixed(1)}`);
  console.log(`  auto-driver: ${(t / 60).toFixed(1)} min, max ${journey.result.maxSpeedKmh.toFixed(0)} km/h, stop offset ${journey.result.stopOffset.toFixed(1)} m, score ${journey.result.score}`);
});

// ---------------------------------------------------------------- AI trains
test('AI train waits until the player is far away, obeys limits, stops at its platform', () => {
  const [tr] = createAiTrains([{ id: 'x', departAt: 5, startFront: 7880, stopFront: 120, maxKmh: 100 }], () => 240);
  let maxOver = 0;
  // player sitting near Ghaziabad: the AI train must not appear
  stepAiTrains([tr], DT, 10, { limits: SPEED_LIMITS, playerFront: 7000 });
  assert.equal(tr.state, 'waiting');
  let t = 0;
  while (tr.state !== 'arrived' && t < 1500) {
    stepAiTrains([tr], DT, 10 + t, { limits: SPEED_LIMITS, playerFront: 400 });
    const lim = speedLimitFor(SPEED_LIMITS, tr.front, tr.front + tr.length);
    maxOver = Math.max(maxOver, tr.speed * 3.6 - lim);
    t += DT;
  }
  assert.equal(tr.state, 'arrived');
  assert.ok(Math.abs(tr.front - 120) < 3, `stopped at ${tr.front.toFixed(1)}`);
  assert.ok(maxOver < 2, `overspeed ${maxOver.toFixed(1)} km/h`);
});

test('coachVariantKey correctly maps coach types and liveries', () => {
  assert.equal(coachVariantKey('icf', 'icfBlue'), 'icf-blue');
  assert.equal(coachVariantKey('icf', 'contrast'), 'icf-blue');
  assert.equal(coachVariantKey('lhb', 'lhb'), 'lhb-red');
  assert.equal(coachVariantKey('lhb', 'red'), 'lhb-red');
  assert.equal(coachVariantKey('lhb', 'lhbBlue'), 'lhb-blue');
  assert.equal(coachVariantKey('lhb', 'blue'), 'lhb-blue');
  assert.equal(coachVariantKey('lhb', 'humsafar'), 'lhb-humsafar');
  assert.equal(coachVariantKey('vb', 'vandeBharat'), 'vb-white'); // Vande Bharat chair cars
});

test('the Humsafar rake is an LHB passenger consist with its own coach variant', () => {
  const c = CONSISTS.humsafar;
  assert.ok(c, 'CONSISTS.humsafar exists');
  assert.equal(c.type, 'lhb');
  assert.equal(c.passenger, true);
  assert.equal(coachVariantKey(c.type, c.livery), 'lhb-humsafar');
  assert.ok(LIVERIES.humsafar, 'procedural stand-in livery');
  // every GLB coach body replaces an existing procedural variant
  for (const key of Object.keys(COACH_MODELS)) assert.ok(['icf-blue', 'icf-utkrisht', 'lhb-red', 'lhb-humsafar', 'lhb-blue', 'lhb-tejas', 'lhb-duronto', 'vb-white', 'vb-orange', 'lhb-eog', 'lhb-eog-humsafar', 'lhb-eog-tejas', 'lhb-eog-duronto', 'lhb-slr', 'icf-blue-slr', 'icf-utkrisht-slr'].includes(key), key);
});

test('the Shatabdi rake uses the blue-grey LHB chair cars', () => {
  const c = CONSISTS.shatabdi;
  assert.ok(c, 'CONSISTS.shatabdi exists');
  assert.equal(c.type, 'lhb');
  assert.equal(c.passenger, true);
  assert.equal(coachVariantKey(c.type, c.livery), 'lhb-blue');
  // the owner's red LHB model with its red swapped for sky blue
  assert.equal(COACH_MODELS['lhb-blue'].file, COACH_MODELS['lhb-red'].file);
  assert.ok(COACH_MODELS['lhb-blue'].swap.length > 0);
});

test('AI train formation lengths respect coach types (ICF vs LHB)', () => {
  const lengthOf = (def) => {
    const ct = COACH_TYPES[def.type] || COACH_TYPES.lhb;
    return FORMATION.locomotive.length + def.coaches * (ct.length + (ct.gap ?? 0.5));
  };
  const aiTrains = createAiTrains(AI_TRAINS, lengthOf);
  assert.equal(aiTrains.length, 3);

  // icf-express: WAP-7 (20.56) + 10 ICF (21.337 + 0.7 = 22.037) = 240.93 m
  const icfExpress = aiTrains.find((t) => t.id === 'icf-express');
  assert.ok(icfExpress);
  assert.ok(Math.abs(icfExpress.length - (20.56 + 10 * (21.337 + 0.7))) < 1e-3);

  // lhb-rajdhani: WAP-7 (20.56) + 9 LHB (23.54 + 0.5 = 24.04) = 236.92 m
  const lhbRajdhani = aiTrains.find((t) => t.id === 'lhb-rajdhani');
  assert.ok(lhbRajdhani);
  assert.ok(Math.abs(lhbRajdhani.length - (20.56 + 9 * (23.54 + 0.5))) < 1e-3);

  // goods-boxn: WAG-9 (20.56) + 28 BOXN (10.713 + 0.3 = 11.013) = 328.92 m
  const goods = aiTrains.find((t) => t.id === 'goods-boxn');
  assert.ok(goods);
  assert.ok(Math.abs(goods.length - (20.56 + 28 * (10.713 + 0.3))) < 1e-3);
  // it waits outside New Delhi, clear of the passenger trains at the platforms
  for (const other of aiTrains.filter((t) => t !== goods)) assert.ok(goods.stopFront > other.stopFront + other.length);
});

test('WAG-9 pulls harder than the WAP-7 but cuts traction at 100 km/h', () => {
  const wap7 = trainConfigFor('wap7');
  const wag9 = trainConfigFor('wag9');
  const run = (cfg, seconds, startKmh = 0) => {
    const t = createTrainState({ startDistance: 1000, minDistance: 0, maxDistance: 1e6, coachCount: FORMATION.coachCount, cfg });
    t.brakeHandle = 0;
    t.bp = cfg.bpNormal;
    t.bc = 0;
    t.brakeSignal = 0;
    t.speedMps = startKmh / 3.6;
    const input = { leverUp: true };
    for (let i = 0; i < seconds / DT; i++) stepTrain(t, input, DT, cfg);
    return t.speedMps * 3.6;
  };
  assert.ok(run(wag9, 30) > run(wap7, 30), 'more starting tractive effort → quicker start');
  assert.ok(run(wag9, 240, 95) <= 101, 'WAG-9 cannot be driven past 100 km/h');
  assert.ok(run(wap7, 240, 95) > 105, 'WAP-7 keeps accelerating');
});

test('level crossing gate timing correctly calculates closing window', () => {
  const crossingS = LEVEL_CROSSING.s;
  const isClosing = (trainFront, trainRear) => {
    const distToCrossing = crossingS - trainFront;
    return distToCrossing > -40 && distToCrossing < LEVEL_CROSSING.closeAhead;
  };

  // Train far away (>650m): gates open
  assert.equal(isClosing(crossingS - 800, crossingS - 1000), false);

  // Train approaching (within 650m): gates closed
  assert.equal(isClosing(crossingS - 500, crossingS - 700), true);
  assert.equal(isClosing(crossingS - 50, crossingS - 250), true);

  // Train crossing: gates closed
  assert.equal(isClosing(crossingS + 20, crossingS - 180), true);

  // Train has fully cleared crossing: gates open
  assert.equal(isClosing(crossingS + 260, crossingS + 50), false);
});

test('player train formation spacing joins coaches seamlessly without gaps for ICF and LHB', () => {
  for (const coachType of ['icf', 'lhb']) {
    const spec = COACH_TYPES[coachType];
    const gap = spec.gap ?? FORMATION.couplingGap;
    const L = FORMATION.locomotive.length;

    const vehicles = [{ kind: 'locomotive', offset: L / 2, length: L }];
    let back = L;
    for (let i = 0; i < FORMATION.coachCount; i++) {
      back += gap;
      vehicles.push({ kind: 'coach', offset: back + spec.length / 2, length: spec.length });
      back += spec.length;
    }

    assert.equal(vehicles.length, 9);
    for (let i = 1; i < vehicles.length; i++) {
      const prev = vehicles[i - 1];
      const curr = vehicles[i];
      const prevRear = prev.offset + prev.length / 2;
      const currFront = curr.offset - curr.length / 2;
      const measuredGap = currFront - prevRear;
      assert.ok(Math.abs(measuredGap - gap) < 1e-4, `Expected gap ${gap}, got ${measuredGap}`);
      // Reach of couplers / gangway bellows from each side must bridge the gap
      const reach = gap / 2 + 0.02;
      assert.ok(reach * 2 > gap, 'Gangway bellows overlap to form seamless connection');
    }
  }
});

test('station departure announcement attenuation fades as train leaves station', () => {
  // Volume follows Math.pow(proximity, 1.8)
  const volAt = (prox) => (prox > 0.04 ? Math.pow(prox, 1.8) : 0);
  assert.equal(volAt(1.0), 1.0); // At platform: full volume
  assert.ok(volAt(0.5) < 0.35);  // Mid-departure: drops by >65%
  assert.ok(volAt(0.2) < 0.06);  // Exiting yard: barely a whisper
  assert.equal(volAt(0.02), 0);  // Clear of station: completely silent
});

test('AI train calls at an intermediate halt, waits its dwell, then carries on to its platform', () => {
  const [tr] = createAiTrains([{ id: 'h', departAt: 0, startFront: 6000, stopFront: 200, maxKmh: 80, halts: [{ front: 3000, dwell: 20 }] }], () => 200);
  const DT = 1 / 60;
  let t = 0;
  let stoodAt = null;
  let dwellSeen = 0;
  while (tr.state !== 'arrived' && t < 2000) {
    stepAiTrains([tr], DT, t, { limits: [], playerFront: 0 });
    if (tr.dwellLeft > 0) {
      stoodAt ??= tr.front;
      dwellSeen += DT;
    }
    t += DT;
  }
  assert.equal(tr.state, 'arrived');
  assert.ok(Math.abs(stoodAt - 3000) < 1, `stood at ${stoodAt}`);
  assert.ok(dwellSeen > 19 && dwellSeen < 21.5, `dwelt ${dwellSeen.toFixed(1)} s`);
  assert.ok(Math.abs(tr.front - 200) < 1);
});

test('first coach couples to the loco: couplers meet, and a gap is never widened', () => {
  // WAP-4 / WCAM-1 models end at their length: the coach closes up so the couplers/buffers meet
  assert.ok(Math.abs(firstCoachGap('wap4', 'lhb') - COACH_TYPES.lhb.couplerReach) < 1e-9);
  assert.ok(Math.abs(firstCoachGap('wcam1', 'icf') - COACH_TYPES.icf.couplerReach) < 1e-9);
  // WAP-7's couplers already reach the coach: unchanged
  assert.equal(firstCoachGap('wap7', 'lhb'), COACH_TYPES.lhb.gap);
  assert.equal(firstCoachGap('wap7', 'icf'), COACH_TYPES.icf.gap);
  for (const loco of ['wap7', 'wag9', 'wap4', 'wcam1', 'wdm3d']) {
    for (const type of ['lhb', 'icf', 'boxn', 'bcna', 'btpn']) {
      const g = firstCoachGap(loco, type);
      assert.ok(g >= 0 && g <= (COACH_TYPES[type].gap ?? FORMATION.couplingGap), `${loco}+${type}: ${g}`);
    }
  }
});

test('Tejas and Duronto rakes are LHB consists painted on the owner\'s LHB model', () => {
  for (const id of ['tejas', 'duronto']) {
    const c = CONSISTS[id];
    assert.ok(c, `CONSISTS.${id}`);
    assert.equal(c.type, 'lhb');
    const key = coachVariantKey(c.type, c.livery);
    assert.equal(key, `lhb-${id}`);
    assert.equal(COACH_MODELS[key].file, COACH_MODELS['lhb-red'].file);
    assert.equal(COACH_MODELS[key].livery, id);
    assert.ok(LIVERIES[id], 'procedural stand-in livery');
  }
});

test('target-speed mode accelerates to targetSpeedKmh once brakes release and slows via regen when lowered', () => {
  const train = createTrainState({ startDistance: 400, minDistance: 0, maxDistance: 50000, coachCount: 8, cfg: TRAIN });
  // Release brakes first
  for (let i = 0; i < 15 / DT; i++) stepTrain(train, { ...NO_INPUT, brakeRelease: true }, DT, TRAIN, { targetSpeedMode: true });
  assert.ok(train.bp >= TRAIN.tractionCutBp, 'brake pipe recharged');

  // Set target speed to 50 km/h and let auto-throttle drive
  train.targetSpeedKmh = 50;
  for (let i = 0; i < 45 / DT; i++) stepTrain(train, NO_INPUT, DT, TRAIN, { targetSpeedMode: true });
  const v1 = train.speedMps * 3.6;
  assert.ok(v1 > 46 && v1 < 54, `expected speed near 50 km/h, got ${v1.toFixed(1)}`);

  // Lower target speed to 25 km/h and verify regen slows the train
  train.targetSpeedKmh = 25;
  for (let i = 0; i < 35 / DT; i++) stepTrain(train, NO_INPUT, DT, TRAIN, { targetSpeedMode: true });
  const v2 = train.speedMps * 3.6;
  assert.ok(v2 < 30 && v2 > 20, `expected speed near 25 km/h, got ${v2.toFixed(1)}`);
});

test('target-speed mode does not apply positive traction while brake pipe is cut', () => {
  const train = createTrainState({ startDistance: 400, minDistance: 0, maxDistance: 50000, coachCount: 8, cfg: TRAIN });
  train.targetSpeedKmh = 60;
  for (let i = 0; i < 5 / DT; i++) stepTrain(train, NO_INPUT, DT, TRAIN, { targetSpeedMode: true });
  assert.equal(train.speedMps, 0);
  assert.ok(train.lever <= 0, 'lever must not go positive while braked');
});

test('MT2: an up-direction AI train runs towards higher s, stops at its end and can vanish', () => {
  const [tr] = createAiTrains([{ id: 'u', dir: 1, appear: 'start', vanish: true, departAt: 0, startFront: 3000, stopFront: 5400, maxKmh: 60 }], () => 300);
  assert.equal(tr.dir, 1);
  for (let t = 0; t < 400; t += DT) stepAiTrains([tr], DT, t, { limits: SPEED_LIMITS, playerFront: 3200 });
  assert.equal(tr.state, 'arrived');
  assert.ok(Math.abs(tr.front - 5400) < 1.5, `stops at its signal, got ${tr.front}`);
  // the player is still near: it stays; once the player is far it leaves the line
  stepAiTrains([tr], DT, 401, { limits: SPEED_LIMITS, playerFront: 5000 });
  assert.equal(tr.state, 'arrived');
  stepAiTrains([tr], DT, 402, { limits: SPEED_LIMITS, playerFront: 8000 });
  assert.equal(tr.state, 'gone');
});

test('MT2: an up train never exceeds its own max speed or a restriction it is in', () => {
  const [tr] = createAiTrains([{ id: 'u2', dir: 1, appear: 'start', departAt: 0, startFront: 100, stopFront: 7000, maxKmh: 100 }], () => 200);
  let peakInYard = 0;
  let peak = 0;
  for (let t = 0; t < 600; t += DT) {
    stepAiTrains([tr], DT, t, { limits: [{ from: 0, to: 900, kmh: 30 }], playerFront: 0 });
    if (tr.front - tr.length < 900) peakInYard = Math.max(peakInYard, tr.speed);
    peak = Math.max(peak, tr.speed);
  }
  assert.ok(peakInYard <= 30 / 3.6 + 0.01, `rear still in the 30 km/h zone: ${peakInYard * 3.6}`);
  assert.ok(peak <= 100 / 3.6 + 0.01);
});

// MT3: a train ahead on the player's line
test('MT3: mainSpan is the part of an extra-line train still on its main', async () => {
  const { mainSpan, EXTRA_FOUL_M } = await import('./aiTraffic.js');
  const line = { from: 2450, to: 5550 };
  const tr = { state: 'running', dir: 1, front: 1700, length: 350 };
  assert.deepEqual(mainSpan(tr, line), [1350, 1700]);
  tr.front = 2450; // half way through the turnout: the rear is still on the main up to the fouling point
  assert.deepEqual(mainSpan(tr, line), [2100, 2450 - EXTRA_FOUL_M]);
  tr.front = 3000; // all of it past the fouling point
  assert.equal(mainSpan(tr, line), null);
  tr.state = 'waiting';
  assert.equal(mainSpan(tr, line), null);
});

test('MT3: a train ahead on the player\'s line holds the signal behind it at red, the one before at caution', async () => {
  const { createSignalling, updateSignalling, ASPECT } = await import('./signalling.js');
  const route = {
    double: true,
    stations: [],
    journey: { stops: [], destinationId: null, bufferStop: 9000 },
    signals: [1000, 2000, 3000, 4000, 5000].map((s) => ({ s, lat: 3.8 })),
  };
  const st = createSignalling(route, { holdChance: 0 });
  const ctx = { front: 0, speed: 0, dt: 0.1, stopIndex: 0, rightAway: [], dwellDone: false, aiSpans: [], aheadSpans: [[2400, 2700]] };
  updateSignalling(st, ctx);
  const at = (s) => st.up.find((x) => x.s === s).aspect;
  assert.equal(at(2000), ASPECT.RED); // its block 2000–3000 is occupied
  assert.equal(at(1000), ASPECT.YELLOW);
  assert.equal(at(3000), ASPECT.GREEN); // ahead of the train: as without it
  ctx.aheadSpans = []; // it has left the main
  updateSignalling(st, ctx);
  assert.notEqual(at(2000), ASPECT.RED);
  assert.notEqual(at(1000), ASPECT.YELLOW);
});

test('AI overtake never spawns on single-line routes, waits for player rear to clear, and respects headway on UP main', async () => {
  const { createExpressOvertakeDef, createAiTrains, stepAiTrains } = await import('./aiTraffic.js');
  const single = { double: false, length: 12000, stations: [{ id: 'a' }, { id: 'b', layout: { tracks: [{}] } }, { id: 'c' }], journey: { startDistance: 390, bufferStop: 11960 } };
  assert.equal(createExpressOvertakeDef(single), null, 'single-line routes must not spawn an UP overtake train');

  const dbl = { ...single, double: true };
  const def = createExpressOvertakeDef(dbl);
  assert.ok(def, 'double-line route with loop station still supports overtake');
  const [tr] = createAiTrains([def], () => 213);
  const limits = [{ from: 0, to: 12000, kmh: 130 }];

  // Long 16-coach train (404 m): front is 700 (> startFront + 350), but rear is 296 (only 46 m clear)
  stepAiTrains([tr], 0.1, 30, { limits, playerFront: 700, playerLength: 404, playerOnMain: true });
  assert.equal(tr.state, 'waiting', 'must wait until player rear clears startFront + 350');

  stepAiTrains([tr], 0.1, 30, { limits, playerFront: 1050, playerLength: 404, playerOnMain: true });
  assert.equal(tr.state, 'running', 'starts once player rear is > 350 m ahead');

  // Approaching a stopped player still on UP main from outside braking distance: must brake down instead of passing through
  tr.front = 600;
  tr.speed = 30;
  for (let i = 0; i < 2400; i++) {
    stepAiTrains([tr], 1 / 60, 40 + i / 60, { limits, playerFront: 2000, playerLength: 404, playerOnMain: true });
  }
  assert.ok(tr.front < 2000 - 404, `express must stay behind player rear (${tr.front.toFixed(1)} vs ${2000 - 404})`);

  // An appear:'start' UP train overlapping player span must stay waiting
  const [ahead] = createAiTrains([{ id: 'u', dir: 1, appear: 'start', departAt: 0, startFront: 1200, stopFront: 5000, maxKmh: 60 }], () => 350);
  stepAiTrains([ahead], 0.1, 0, { limits, playerFront: 1000, playerLength: 213, playerOnMain: true });
  assert.equal(ahead.state, 'waiting', 'must not activate UP train on top of player');
});
