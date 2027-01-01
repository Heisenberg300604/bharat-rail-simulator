import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTraffic, trafficForRun, effectiveLevel, inLevel, seededRandom, TRAFFIC, FOLLOW_GAP_M, MEET } from './trafficGraph.js';
import { createAiTrains, stepAiTrains, gapAhead, startBlocked } from './aiTraffic.js';

const ROUTE = {
  id: 'test-route',
  length: 14000,
  stations: [
    { id: 'o', platformStart: 40, platformEnd: 460 },
    { id: 'h', platformStart: 6000, platformEnd: 6400 },
    { id: 'd', platformStart: 13400, platformEnd: 13800 },
  ],
  V: 130,
  runSeconds: 900,
  startDistance: 430,
};

test('planned traffic is stable per route and tagged by level', () => {
  const a = planTraffic(ROUTE);
  const b = planTraffic(ROUTE);
  assert.deepEqual(a, b);
  assert.ok(a.length > 0);
  assert.equal(new Set(a.map((t) => t.id)).size, a.length);
  const busy = a.filter((t) => t.level === 'busy');
  const real = a.filter((t) => t.level === 'real');
  // roughly one departure per `every` seconds over the run, plus one already running
  assert.ok(busy.length >= 3 && busy.length <= Math.ceil((ROUTE.runSeconds + 60) / (TRAFFIC.busy.every * 0.7)) + 1, `busy ${busy.length}`);
  assert.ok(real.length > busy.length, `real ${real.length} > busy ${busy.length}`);
  for (const t of a) {
    assert.ok(t.planned && t.vanish);
    assert.ok(t.startFront <= ROUTE.length - 120 && t.stopFront < t.startFront, t.id);
    assert.ok(t.stopFront > 0);
    if (t.type === 'boxn') assert.equal(t.stopFront, 460 + 400); // goods: held at the outer
  }
  // the running-ahead train starts out of sight of the player's start
  for (const t of a.filter((x) => x.appear === 'start')) assert.ok(t.startFront > ROUTE.startDistance + 2500);
  // a different route gives a different plan
  assert.notDeepEqual(planTraffic({ ...ROUTE, id: 'other' }), a);
});

test('levels: light keeps exactly the route trains, real includes busy', () => {
  const base = [{ id: 'icf-express', startFront: 7880, stopFront: 120, departAt: 12 }];
  const defs = [...base, ...planTraffic(ROUTE)];
  const light = trafficForRun(defs, 'light', seededRandom(1));
  assert.equal(light[0], base[0]); // the same object: nothing about today's trains changes
  assert.ok(light.slice(1).every((d) => d.off));
  const busy = trafficForRun(defs, 'busy', seededRandom(1));
  assert.ok(busy.filter((d) => d.level === 'busy').every((d) => !d.off));
  assert.ok(busy.filter((d) => d.level === 'real').every((d) => d.off));
  const real = trafficForRun(defs, 'real', seededRandom(1));
  assert.ok(real.every((d) => !d.off));
  // departures jitter by at most ±15 %
  const plan = defs.filter((d) => d.planned && d.appear !== 'start');
  real.filter((d) => d.planned && d.appear !== 'start').forEach((d, i) => assert.ok(Math.abs(d.departAt - plan[i].departAt) <= plan[i].departAt * 0.15 + 1));
  assert.equal(inLevel({ planned: true, level: 'busy' }, 'real'), true);
  assert.equal(inLevel({ planned: true, level: 'real' }, 'busy'), false);
});

test('Low is capped at busy and Ultra Low at light', () => {
  assert.equal(effectiveLevel('real', 'high'), 'real');
  assert.equal(effectiveLevel('real', 'low'), 'busy');
  assert.equal(effectiveLevel('busy', 'low'), 'busy');
  assert.equal(effectiveLevel('real', 'ultraLow'), 'light');
  assert.equal(effectiveLevel('nonsense', 'high'), 'light');
});

test('follow: a faster train stays behind the one ahead, and a train waits to appear until its start is clear', () => {
  const defs = [
    { id: 'slow', startFront: 9000, stopFront: 100, departAt: 0, maxKmh: 40 },
    { id: 'fast', startFront: 9000, stopFront: 100, departAt: 0, maxKmh: 120 },
  ];
  const trains = createAiTrains(defs, () => 300);
  const ctx = { limits: [{ from: 0, to: 10000, kmh: 130 }], playerFront: 0, follow: true };
  stepAiTrains(trains, 1 / 60, 0, ctx);
  assert.equal(trains[0].state, 'running');
  assert.equal(trains[1].state, 'waiting'); // its start is occupied by the slow train
  assert.ok(startBlocked(trains, trains[1]));
  let minGap = Infinity;
  for (let k = 0; k < 60 * 400; k++) {
    stepAiTrains(trains, 1 / 60, k / 60, ctx);
    if (trains[1].state === 'running') minGap = Math.min(minGap, gapAhead(trains, trains[1]));
  }
  assert.equal(trains[1].state === 'running' || trains[1].state === 'arrived', true);
  assert.ok(minGap >= FOLLOW_GAP_M - 5, `closest ${minGap.toFixed(1)} m`);
  // without follow (light) the old behaviour: both start at once and the fast one runs through
  const old = createAiTrains(defs, () => 300);
  stepAiTrains(old, 1 / 60, 0, { ...ctx, follow: false });
  assert.equal(old[1].state, 'running');
});

test('an off train never runs or occupies the line', () => {
  const trains = createAiTrains([{ id: 'x', startFront: 9000, stopFront: 100, departAt: 0, maxKmh: 100, off: true }], () => 300);
  for (let k = 0; k < 600; k++) stepAiTrains(trains, 1 / 60, k / 60, { limits: [], playerFront: 0, follow: true });
  assert.equal(trains[0].state, 'off');
  assert.equal(trains[0].front, 9000);
});

test('every double-line classic route: real traffic runs its whole timetable with no two trains closer than the follow gap', async () => {
  const { ROUTE_DEFS } = await import('../routes/index.js');
  const { buildRoute } = await import('../routes/buildRoute.js');
  for (const def of ROUTE_DEFS) {
    const route = buildRoute(def);
    if (!route.double) {
      assert.deepEqual(route.plannedTraffic, [], `${def.id}: single line has no planned traffic`);
      continue;
    }
    const defs = trafficForRun([...route.aiTrains, ...route.plannedTraffic], 'real', seededRandom(7));
    // lengths as gameStore's lengthOfAiTrain would give, roughly (loco 20 m + coaches)
    const trains = createAiTrains(defs, (d) => 20 + d.coaches * (d.type === 'boxn' ? 11 : 24) + (d.rearCab ? 24 : 0));
    const ctx = { limits: route.speedLimits, playerFront: route.journey.startDistance, follow: true };
    const lastDepart = Math.max(...defs.map((d) => d.departAt));
    let minGap = Infinity;
    const end = Math.max(lastDepart, ...defs.map((d) => d.meet?.latestAt ?? 0)) + 1800; // FB4: a meet may stand until its deadline
    for (let k = 0; k < end * 10; k++) {
      const t = k / 10;
      ctx.playerFront = Math.min(route.journey.startDistance + t * 12, route.length - 2700); // the player drives off; trains appear only out of sight
      stepAiTrains(trains, 0.1, t, ctx);
      for (const tr of trains) if (tr.state === 'running') minGap = Math.min(minGap, gapAhead(trains, tr));
    }
    assert.ok(minGap >= FOLLOW_GAP_M - 10, `${def.id}: closest ${minGap.toFixed(0)} m`);
    const stuck = trains.filter((tr) => tr.state === 'waiting' || (tr.state === 'running' && tr.speed < 0.5 && !(tr.dwellLeft > 0))); // still moving at the end is fine
    assert.ok(stuck.length <= 2, `${def.id}: ${stuck.length} trains never finished: ${stuck.map((s) => `${s.id}:${s.state}@${Math.round(s.front)}`).join(' ')}`);
  }
});

test('FB4 meets: one per halt that fits, about half chosen per run (at least one), none on light', async () => {
  const { planMeets, MEET } = await import('./trafficGraph.js');
  const stations = [
    { id: 'o', platformStart: 40, platformEnd: 460 },
    { id: 'a', platformStart: 3000, platformEnd: 3400 },
    { id: 'b', platformStart: 6000, platformEnd: 6400 },
    { id: 'c', platformStart: 9000, platformEnd: 9400 },
    { id: 'short', platformStart: 11000, platformEnd: 11100 },
    { id: 'd', platformStart: 13400, platformEnd: 13800 },
  ];
  const stops = ['a', 'b', 'c', 'short', 'd'].map((id, i) => ({ stationId: id, scheduled: 200 * (i + 1), final: id === 'd' }));
  const meets = planMeets({ id: 'm', stations, stops, V: 110 });
  assert.deepEqual(meets.map((m) => m.meet.station), ['a', 'b', 'c', 'd']); // the 100 m platform is too short
  assert.equal(meets[3].meet.approach, MEET.approachM); // the destination's train pulls out as the player runs in
  assert.ok(meets.slice(0, 3).every((m) => m.meet.approach === undefined));
  for (const m of meets) {
    const st = stations.find((s) => s.id === m.meet.station);
    assert.ok(20 + m.coaches * 24.5 <= st.platformEnd - st.platformStart - 24, `${m.id} fits its platform`);
    assert.equal(m.meet.latestAt, stops.find((s) => s.stationId === st.id).scheduled + MEET.latePad);
  }
  for (let seed = 1; seed < 20; seed++) {
    const on = trafficForRun(meets, 'busy', seededRandom(seed)).filter((d) => !d.off);
    assert.equal(on.length, Math.round(4 * MEET.share.busy)); // 2 of 4
  }
  assert.equal(trafficForRun(meets.slice(0, 1), 'busy', seededRandom(1)).filter((d) => !d.off).length, 1); // at least one
  assert.ok(trafficForRun(meets, 'light', seededRandom(1)).every((d) => d.off));
});

test('FB4 meets: standing when the player arrives, leaves a few seconds after the player stops, never blocks if the player is late', () => {
  const def = { id: 'meet-a', startFront: 6012, stopFront: 52, departAt: 0, maxKmh: 100, meet: { station: 'a', leaveAfter: 10, latestAt: 600 }, planned: true };
  const limits = [{ from: 0, to: 14000, kmh: 110 }];
  // on time: the player comes in from 430 m and stops at the up platform at about 300 s
  const trains = createAiTrains([def], () => 300);
  const tr = trains[0];
  let seenStanding = false;
  let leftAt = null;
  for (let k = 0; k < 4000; k++) {
    const t = k / 10;
    const player = Math.min(430 + t * 20, 6350);
    const dwellAt = t >= 300 ? 'a' : null;
    stepAiTrains(trains, 0.1, t, { limits, playerFront: player, follow: true, dwellAt });
    if (tr.startFront - player > MEET.appearM + MEET.leadM) assert.equal(tr.state, 'waiting', 'not yet: the player is still more than 6 km away');
    if (player > 5000 && player < 6000 && tr.standing) seenStanding = true;
    if (leftAt == null && tr.state === 'running' && tr.speed > 0.1) leftAt = t;
  }
  assert.ok(seenStanding, 'standing at the platform as the player runs in');
  // far away it waits; inside 6 km (and over 2.5 km) it appears
  const far = createAiTrains([{ ...def, startFront: 9000 }], () => 300);
  stepAiTrains(far, 0.1, 0, { limits, playerFront: 430, follow: true });
  assert.equal(far[0].state, 'waiting', 'over 6 km away: not yet');
  const near = createAiTrains([{ ...def, startFront: 6000 }], () => 300);
  stepAiTrains(near, 0.1, 0, { limits, playerFront: 430, follow: true });
  assert.notEqual(near[0].state, 'waiting', '5.6 km away: appears (early, so trains through the station have time to clear it)');
  assert.ok(leftAt > 300 + 9 && leftAt < 300 + 12, `left ${leftAt} s, ~10 s after the player stopped`);
  // very late: the player never comes; it leaves at its deadline
  const late = createAiTrains([def], () => 300);
  for (let k = 0; k < 7000; k++) stepAiTrains(late, 0.1, k / 10, { limits, playerFront: k / 10 < 1 ? 430 : 2000, follow: true, dwellAt: null });
  assert.ok(late[0].state === 'running' || late[0].state === 'arrived');
  assert.ok(late[0].front < 6012 - 100, 'it has left');
});

test('FB4 destination meet: pulls out when the player is about 1 km away and keeps its distance from nothing (no player stop needed)', () => {
  const def = { id: 'meet-d', startFront: 13412, stopFront: 52, departAt: 0, maxKmh: 100, meet: { station: 'd', leaveAfter: 10, latestAt: 2000, approach: 1000 }, planned: true };
  const trains = createAiTrains([def], () => 300);
  let leftAtPlayer = null;
  for (let k = 0; k < 12000; k++) {
    const t = k / 10;
    const player = 6000 + t * 15;
    stepAiTrains(trains, 0.1, t, { limits: [{ from: 0, to: 14000, kmh: 110 }], playerFront: player, follow: true, dwellAt: null });
    if (leftAtPlayer == null && trains[0].state === 'running' && !trains[0].standing && trains[0].speed > 0) leftAtPlayer = player;
  }
  assert.ok(leftAtPlayer >= 13412 - 1000 - 2 && leftAtPlayer <= 13412 - 1000 + 2, `left with the player at ${leftAtPlayer}`);
});

test('FB7: while the player crosses from a loop to the up main, a down train stops short of the crossover, then goes on', () => {
  const trains = createAiTrains([{ id: 'dn', startFront: 6000, stopFront: 100, departAt: 0, maxKmh: 110 }], () => 300);
  const ctx = { limits: [{ from: 0, to: 10000, kmh: 130 }], playerFront: 0, follow: false, holdAt: 1130 };
  for (let k = 0; k < 60 * 300; k++) stepAiTrains(trains, 1 / 60, k / 60, ctx);
  assert.ok(trains[0].front >= 1130 && trains[0].front < 1160, `held at ${trains[0].front.toFixed(1)}`);
  assert.ok(trains[0].speed < 0.05);
  for (let k = 0; k < 60 * 300; k++) stepAiTrains(trains, 1 / 60, 300 + k / 60, { ...ctx, holdAt: null });
  assert.equal(trains[0].state, 'arrived');
});

test('FB4 meets on busy network legs: every chosen meet appears (these used to miss their platform on Trunk line)', async () => {
  const { getRouteDef } = await import('../routes/index.js');
  const { buildRoute } = await import('../routes/buildRoute.js');
  for (const id of ['net-ndls-agc', 'net-agc-ndls', 'net-et-ngp', 'net-kzj-bza', 'net-bpq-ngp']) {
    const route = buildRoute(getRouteDef(id));
    assert.equal(route.id ?? id, id);
    for (const level of ['busy', 'real']) {
      const defs = trafficForRun([...route.aiTrains, ...route.plannedTraffic], level, seededRandom(3)).filter((d) => !d.off);
      const trains = createAiTrains(defs, (d) => 20 + d.coaches * (d.type === 'boxn' ? 11 : 24) + (d.rearCab ? 24 : 0));
      const ctx = { limits: route.speedLimits, playerFront: route.journey.startDistance, follow: true };
      const end = Math.max(...defs.map((d) => d.departAt), ...defs.map((d) => d.meet?.latestAt ?? 0)) + 2400;
      let minGap = Infinity;
      for (let k = 0; k < end * 10; k++) {
        const t = k / 10;
        ctx.playerFront = Math.min(route.journey.startDistance + t * 16, route.journey.stopMarker);
        stepAiTrains(trains, 0.1, t, ctx);
        for (const tr of trains) if (tr.state === 'running') minGap = Math.min(minGap, gapAhead(trains, tr));
      }
      const missed = trains.filter((tr) => tr.meet && tr.state === 'waiting').map((tr) => tr.id);
      assert.deepEqual(missed, [], `${id}/${level}: meets that never appeared`);
      assert.ok(minGap >= FOLLOW_GAP_M - 10, `${id}/${level}: closest ${minGap.toFixed(0)} m`);
    }
  }
});
