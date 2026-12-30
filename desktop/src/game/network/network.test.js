import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NETWORK } from './indiaNetwork.js';
import { generateLeg, orientLeg, legId, rngFor, TERRAIN_KINDS, MAX_LEG_M, MIN_LEG_M } from './generateLeg.js';
import { planTrip, planConnectingTrip, neighborsOf, shortestPath, allLegs, findLeg, legRouteDef, parseLegId, legLengthM, legHighlight, hubLinks } from './planner.js';
import { createTrips, timeOfDayAt, formatClock, DEPART_MIN } from './trip.js';
import { hubXY } from './mapLayout.js';
import { buildRoute, junctionBranchSpans, branchOffset, BRANCH } from '../routes/buildRoute.js';
import { validateRoute } from '../routes/validateRoute.js';
import { extraLineProblems } from '../routes/extraLines.js';
import { createTerrain } from '../world/terrain.js';
import { getRouteDef, isRouteId } from '../routes/index.js';
import { BIOMES } from '../world/biomes.js';
import { STATION_STYLES, STATION_LAYOUTS, platformSpan } from '../routes/stationLayouts.js';
import { hubLayoutFor, amenitiesFor, boardNames, haltLookFor, MAX_PLATFORM_FACES } from '../routes/stationRules.js';

const legs = allLegs(NETWORK);

test('network data: every leg joins two known hubs, with a real distance and a known terrain', () => {
  assert.ok(legs.length >= 10, `only ${legs.length} legs`);
  for (const { leg, corridor } of legs) {
    const where = `${corridor.id} ${leg.from}→${leg.to}`;
    assert.ok(NETWORK.hubs[leg.from] && NETWORK.hubs[leg.to], `${where}: unknown hub`);
    assert.ok(leg.realKm > 20 && leg.realKm < 700, `${where}: realKm ${leg.realKm}`);
    assert.ok(TERRAIN_KINDS[leg.terrain], `${where}: terrain ${leg.terrain}`);
    for (const st of leg.stations ?? []) assert.ok(st.km > 0 && st.km < leg.realKm, `${where}: ${st.code} at ${st.km} km`);
  }
  for (const h of Object.values(NETWORK.hubs)) {
    assert.ok(h.name && h.hindi && h.code, `${h.code}: name/hindi/code`);
    assert.ok(hubXY(h.code), `${h.code}: no map position`);
  }
});

test('every leg, in both directions, builds into a valid route (validateRoute)', () => {
  for (const { leg, corridor } of legs) {
    for (const l of [leg, orientLeg(leg, leg.to)]) {
      const r = buildRoute(generateLeg(l, NETWORK.hubs, corridor, { links: hubLinks(NETWORK) }));
      assert.deepEqual(validateRoute(r), [], `${r.id}`);
      assert.ok(r.length >= MIN_LEG_M && r.length <= MAX_LEG_M);
      assert.ok(BIOMES[r.scenery.biome], `${r.id}: biome ${r.scenery.biome}`);
      assert.ok(STATION_STYLES[r.theme.stationStyle], `${r.id}: style ${r.theme.stationStyle}`);
    }
  }
});

test('a leg is generated the same way every time (seeded), and differs from another leg', () => {
  const { leg, corridor } = legs[0];
  const a = generateLeg(leg, NETWORK.hubs, corridor);
  const b = generateLeg(leg, NETWORK.hubs, corridor);
  assert.deepEqual(a, b);
  const other = generateLeg(legs[1].leg, NETWORK.hubs, legs[1].corridor);
  assert.notDeepEqual(a.segments, other.segments);
  const r1 = rngFor('x');
  const r2 = rngFor('x');
  for (let i = 0; i < 5; i++) assert.equal(r1(), r2());
});

test('stations keep the real order; driving a leg backwards reverses them', () => {
  for (const { leg, corridor } of legs) {
    const fwd = generateLeg(leg, NETWORK.hubs, corridor);
    const back = generateLeg(orientLeg(leg, leg.to), NETWORK.hubs, corridor);
    assert.equal(fwd.stations[0].code, NETWORK.hubs[leg.from].code);
    assert.equal(fwd.stations.at(-1).code, NETWORK.hubs[leg.to].code);
    const real = (leg.stations ?? []).map((s) => s.code);
    const mids = fwd.stations.slice(1, -1).map((s) => s.code);
    assert.deepEqual(mids, real.filter((c) => mids.includes(c)), `${fwd.id}: order`);
    assert.equal(back.stations[0].code, fwd.stations.at(-1).code);
  }
});

test('line speed: never above the cited maximum, and the game caps loco-hauled trains at 130', () => {
  for (const { leg, corridor } of legs) {
    const r = generateLeg(leg, NETWORK.hubs, corridor);
    const top = Math.max(...r.speedLimits.map((l) => l.kmh));
    assert.ok(top <= Math.min(130, leg.maxKmh ?? 130), `${r.id}: ${top}`);
  }
});

test('speed limits: integer bounds, contiguous cover, and smooth step-downs (<= 40 km/h drop)', () => {
  for (const { leg, corridor } of legs) {
    for (const l of [leg, orientLeg(leg, leg.to)]) {
      const r = buildRoute(generateLeg(l, NETWORK.hubs, corridor, { links: hubLinks(NETWORK) }));
      const lim = r.speedLimits;
      assert.equal(lim[0].from, 0, `${r.id}: starts at 0`);
      assert.equal(lim.at(-1).to, r.length, `${r.id}: ends at route length`);
      for (let i = 0; i < lim.length; i++) {
        assert.ok(Number.isInteger(lim[i].from) && Number.isInteger(lim[i].to), `${r.id}[${i}]: non-integer bounds ${lim[i].from}..${lim[i].to}`);
        assert.ok(lim[i].to > lim[i].from, `${r.id}[${i}]: empty/reversed span`);
        if (i > 0) {
          assert.equal(lim[i].from, lim[i - 1].to, `${r.id}[${i}]: gap or overlap`);
          assert.ok(lim[i - 1].kmh - lim[i].kmh <= 40, `${r.id}[${i}]: steep drop ${lim[i - 1].kmh} -> ${lim[i].kmh} (${lim[i].reason})`);
        }
      }
    }
  }
  // Explicitly verify CSMT → PUNE steps cleanly into both Bhor Ghat and Pune Jn approach
  const { leg, corridor } = findLeg(NETWORK, 'CSMT', 'PUNE');
  const r = generateLeg(leg, NETWORK.hubs, corridor, { links: hubLinks(NETWORK) });
  const profile = r.speedLimits.map((x) => x.kmh);
  assert.deepEqual(profile, [30, 75, 130, 95, 60, 130, 95, 60, 30]);
});

test('ghats climb steeply but never beyond 1 in 37; plains legs stay gentle', () => {
  for (const { leg, corridor } of legs) {
    const r = buildRoute(generateLeg(leg, NETWORK.hubs, corridor));
    let max = 0;
    for (let s = 0; s <= r.length; s += 25) max = Math.max(max, Math.abs(r.geometry.gradeAt(s)));
    const ghat = (leg.features ?? []).some((f) => f.type === 'ghat');
    assert.ok(max <= 1 / 37 + 1e-4, `${r.id}: 1 in ${Math.round(1 / max)}`);
    if (!ghat) assert.ok(max <= 1 / 100, `${r.id}: 1 in ${Math.round(1 / max)} without a ghat`);
  }
});

test('trip planner: the first trip, New Delhi → Chennai Central, goes down the Grand Trunk route', () => {
  const p = planTrip(NETWORK, 'NDLS', 'MAS');
  assert.ok(p, 'no path');
  assert.equal(p.hubs[0], 'NDLS');
  assert.equal(p.hubs.at(-1), 'MAS');
  for (const hub of ['BPL', 'NGP', 'BZA']) assert.ok(p.hubs.includes(hub), `via ${hub}`);
  assert.ok(p.realKm > 2000 && p.realKm < 2300, `${p.realKm} km`);
  assert.equal(p.legs.length, p.hubs.length - 1);
  for (const l of p.legs) {
    assert.ok(isRouteId(l.id), l.id);
    assert.equal(getRouteDef(l.id).id, l.id);
  }
  // reversed trip, same distance
  assert.equal(planTrip(NETWORK, 'MAS', 'NDLS').realKm, p.realKm);
});

test('trip planner: shortest path, unknown hubs and leg ids', () => {
  assert.equal(planTrip(NETWORK, 'NDLS', 'NDLS'), null);
  assert.equal(shortestPath(NETWORK, 'NDLS', 'XXXX'), null);
  assert.deepEqual(parseLegId('net-ndls-agc'), { from: 'NDLS', to: 'AGC' });
  assert.equal(parseLegId('gatimaan'), null);
  assert.equal(legRouteDef(NETWORK, 'net-ndls-xxxx'), null);
  assert.equal(isRouteId('net-ndls-xxxx'), false);
  assert.equal(isRouteId('gatimaan'), true);
  const { leg } = legs[0];
  assert.equal(findLeg(NETWORK, leg.to, leg.from).leg.from, leg.to);
  assert.equal(legId('NDLS', 'AGC'), 'net-ndls-agc');
  assert.equal(legLengthM(10), MIN_LEG_M);
  assert.equal(legLengthM(5000), MAX_LEG_M);
  assert.equal(legLengthM(195), 19500);
});

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
}

test('trips: drive, skip, the clock carries over, and it survives a reload', () => {
  const storage = memoryStorage();
  const trips = createTrips(storage);
  const plan = planTrip(NETWORK, 'NDLS', 'MAS');
  trips.start(plan);
  assert.equal(trips.currentLeg.id, plan.legs[0].id);
  assert.equal(trips.trip.clockMin, DEPART_MIN);
  assert.equal(trips.completeLeg('net-wrong-leg'), null); // only the current leg counts
  trips.completeLeg(plan.legs[0].id);
  assert.equal(trips.currentLeg.id, plan.legs[1].id);
  assert.ok(trips.trip.clockMin > DEPART_MIN);
  assert.ok(trips.drivenEither(plan.legs[0].to, plan.legs[0].from));
  trips.skipLeg();
  assert.equal(trips.trip.done[1], 'skipped');
  assert.ok(!trips.drivenEither(plan.legs[1].from, plan.legs[1].to));
  const again = createTrips(storage); // reload
  assert.equal(again.currentLeg.id, plan.legs[2].id);
  while (again.currentLeg) again.skipLeg();
  assert.ok(again.finished);
  // ~2,180 km at ~62 km/h: arrives on day 2
  assert.match(formatClock(again.trip.clockMin), /^Day 2 · /);
  again.abandon();
  assert.equal(createTrips(storage).trip, null);
});

test('highlights mode: drive the first and last legs and the ghats; ride the rest, the clock still runs', () => {
  const plan = planTrip(NETWORK, 'NDLS', 'MAS');
  const hl = plan.legs.filter((l) => l.highlight).map((l) => `${l.from}-${l.to}`);
  assert.ok(plan.legs[0].highlight && plan.legs.at(-1).highlight);
  for (const leg of ['BPL-ET', 'ET-NGP']) assert.ok(hl.includes(leg), `${leg} (ghat) is a highlight`);
  assert.ok(hl.length < plan.legs.length, 'some legs are plain');
  const trips = createTrips(memoryStorage());
  trips.start(plan, { highlights: true });
  const full = createTrips(memoryStorage());
  full.start(plan);
  let driven = 0;
  while (trips.currentLeg) {
    assert.ok(trips.currentLeg.highlight, `${trips.currentLeg.id} is a highlight`);
    trips.completeLeg(trips.currentLeg.id);
    driven += 1;
  }
  while (full.currentLeg) full.completeLeg(full.currentLeg.id);
  assert.equal(driven, hl.length);
  assert.equal(Math.round(trips.trip.clockMin), Math.round(full.trip.clockMin), 'same arrival time');
  // a leg with no ghat, tunnel or long bridge is not a highlight on its own
  assert.equal(legHighlight({ features: [{ type: 'bridge', name: 'nala', lengthM: 200 }] }), null);
  assert.equal(legHighlight({ features: [{ type: 'bridge', name: 'Nehru Setu', lengthM: 3064 }] }), 'Nehru Setu');
});

test('junctions: a branch line curves away beyond the platforms, clear of rivers, tunnels and ghats', () => {
  // shape: starts on the yard track, curves gently, never diverges faster than the cap
  assert.equal(branchOffset(0), 0);
  let prev = 0;
  for (let d = 10; d <= BRANCH.length; d += 10) {
    const o = branchOffset(d);
    assert.ok(o > prev && o - prev <= BRANCH.maxSlope * 10 + 1e-9, `d ${d}`);
    prev = o;
  }
  let count = 0;
  for (const { leg } of legs) {
    for (const l of [leg, orientLeg(leg, leg.to)]) {
      const r = buildRoute(legRouteDef(NETWORK, legId(l.from, l.to)));
      for (const b of junctionBranchSpans(r)) {
        count += 1;
        assert.ok(b.from >= 0 && b.to <= r.length, `${r.id}: inside the route`);
        for (const x of [...r.bridges, ...r.tunnels]) assert.ok(x.to < b.from - 200 || x.from > b.to + 200, `${r.id}: branch over ${x.name ?? 'a structure'}`);
      }
    }
  }
  assert.ok(count > 50, `${count} branches`);
  // Itarsi Jn has one; Agra Cantt (a through station on the network, not named Junction) has none
  const et = buildRoute(legRouteDef(NETWORK, 'net-et-ngp'));
  assert.ok(junctionBranchSpans(et).some((b) => b.station.code === 'ET'));
  const agc = buildRoute(legRouteDef(NETWORK, 'net-agc-vglj'));
  assert.ok(!junctionBranchSpans(agc).some((b) => b.station.code === 'AGC'));
});

test('trip clock picks the lighting', () => {
  assert.equal(timeOfDayAt(6 * 60), 'morning');
  assert.equal(timeOfDayAt(13 * 60), 'noon');
  assert.equal(timeOfDayAt(18 * 60), 'evening');
  assert.equal(timeOfDayAt(23 * 60), 'night');
  assert.equal(timeOfDayAt(24 * 60 + 3 * 60), 'night');
  assert.equal(formatClock(DEPART_MIN), 'Day 1 · 06:00');
});

test('station realism rules: layouts by platform count, amenities by category, "Jn." boards, halt looks', () => {
  assert.equal(hubLayoutFor(undefined), 'terminal');
  assert.equal(hubLayoutFor(2), 'terminal3');
  assert.equal(hubLayoutFor(4), 'terminal');
  assert.equal(hubLayoutFor(24), 'terminal6');
  for (const id of ['terminal3', 'terminal', 'terminal6']) {
    const faces = STATION_LAYOUTS[id].platforms.reduce((n, p) => n + p.id.split(' ').length, 0);
    assert.ok(faces <= MAX_PLATFORM_FACES, `${id}: ${faces} faces`);
  }
  // classic (unknown category) = the original station
  assert.deepEqual(
    { b: amenitiesFor(null).benchEvery, w: amenitiesFor(null).waterBooths, i: amenitiesFor(null).indicators, e: amenitiesFor(null).escalators },
    { b: 28, w: 1, i: true, e: false },
  );
  // busier categories get more seats, and only NSG-1–3 escalators / NSG-1–2 CCTV (RB 2018)
  const order = ['NSG1', 'NSG3', 'NSG4', 'NSG5', 'NSG6'].map(amenitiesFor);
  for (let i = 1; i < order.length; i++) assert.ok(order[i].benchEvery >= order[i - 1].benchEvery);
  assert.deepEqual(order.map((a) => a.escalators), [true, true, false, false, false]);
  assert.deepEqual(order.map((a) => a.cctv), [true, false, false, false, false]);
  assert.equal(amenitiesFor('NSG6').fob, 'none');
  assert.deepEqual(boardNames('Itarsi Junction', 'इटारसी जंक्शन'), { en: 'Itarsi Jn.', hi: 'इटारसी जं.' });
  assert.deepEqual(boardNames('Agra Cantt', 'आगरा छावनी'), { en: 'Agra Cantt', hi: 'आगरा छावनी' });
  assert.equal(haltLookFor('BINA', 'Bina Junction'), 'halt');
  assert.equal(haltLookFor('FDB', 'Faridabad'), 'halt');
  assert.equal(haltLookFor('BBU', 'Bhabua Road'), 'countryHalt');
});

test('station facts reach the legs: real platform counts, Kharagpur\'s long platform, Igatpuri bankers, sheds', () => {
  for (const [code, h] of Object.entries(NETWORK.hubs)) assert.ok(h.station && Number.isFinite(h.station.platforms), `${code}: no station facts`);
  const kgp = buildRoute(legRouteDef(NETWORK, 'net-kgp-bls')).stations[0];
  assert.ok(kgp.platformEnd - kgp.platformStart > 1000, 'Kharagpur platform 1 should be over 1 km');
  assert.equal(platformSpan(kgp, 1)[1] - platformSpan(kgp, 1)[0], 600);
  assert.equal(buildRoute(legRouteDef(NETWORK, 'net-ndls-agc')).stations[0].layoutId, 'terminal6');
  assert.equal(buildRoute(legRouteDef(NETWORK, 'net-bpq-kzj')).stations.at(-1).layoutId, 'terminal3');
  for (const id of ['net-kyn-igp', 'net-igp-kyn']) {
    const r = buildRoute(legRouteDef(NETWORK, id));
    const igp = r.stations.find((s) => s.code === 'IGP');
    const bankers = r.parkedTrains.filter((p) => p.coaches === 0);
    assert.equal(bankers.length, 2, id);
    // they wait at the Kalyan (ghat) end of the station
    const mid = igp.centerS;
    assert.ok(bankers.every((p) => Math.sign(p.frontS - mid) === igp.ghatEnd), id);
  }
  const et = buildRoute(legRouteDef(NETWORK, 'net-et-ngp')).stations[0];
  assert.deepEqual(et.sheds, ['electric', 'diesel']);
  assert.ok(et.clearRight >= 100, 'scenery keeps clear of the sheds');
  const halts = legs.flatMap(({ leg }) => buildRoute(legRouteDef(NETWORK, legId(leg.from, leg.to))).stations.slice(1, -1));
  const country = halts.filter((s) => s.layoutId === 'countryHalt');
  assert.ok(country.length > 0 && country.every((s) => / Road$/.test(s.name)), 'country halts are the "Road" stations');
});

test('connecting routes: neighborsOf, multi-via planConnectingTrip, round trips, and saved routes persistence', () => {
  const ndlsAdj = neighborsOf(NETWORK, 'NDLS');
  assert.ok(ndlsAdj.length >= 2 && ndlsAdj.some((n) => n.code === 'AGC'), 'NDLS connects to Agra Cantt');
  assert.deepEqual(neighborsOf(NETWORK, 'XXXX'), []);

  // Invalid / single-stop inputs return null
  assert.equal(planConnectingTrip(NETWORK, ['NDLS']), null);
  assert.equal(planConnectingTrip(NETWORK, ['NDLS', 'NDLS']), null);
  assert.equal(planConnectingTrip(NETWORK, ['NDLS', 'XXXX']), null);

  // Multi-via trip across corridors: New Delhi -> Howrah -> Chennai Central
  const direct = planTrip(NETWORK, 'NDLS', 'MAS');
  const viaHwh = planConnectingTrip(NETWORK, ['NDLS', 'HWH', 'MAS']);
  assert.ok(viaHwh, 'multi-via connecting plan built');
  assert.deepEqual(viaHwh.stops, ['NDLS', 'HWH', 'MAS']);
  assert.equal(viaHwh.segments.length, 2);
  assert.ok(viaHwh.hubs.includes('HWH'));
  assert.ok(viaHwh.realKm > direct.realKm, 'via Howrah is longer than direct Grand Trunk');
  assert.ok(viaHwh.legs.some((l) => l.viaHub === 'HWH'), 'marks junction transfer leg departing Via hub');

  // Round trip visiting an intermediate station and returning to origin
  const rt = planConnectingTrip(NETWORK, ['NDLS', 'AGC', 'NDLS']);
  assert.ok(rt);
  assert.equal(rt.from, 'NDLS');
  assert.equal(rt.to, 'NDLS');
  assert.equal(rt.legs.length, 2);
  assert.equal(rt.legs[1].viaHub, 'AGC');

  // Saved custom connecting routes persist cleanly in localStorage
  const storage = memoryStorage();
  const t1 = createTrips(storage);
  const saved = t1.saveRoute({ name: 'Eastern Swing', stops: viaHwh.stops, realKm: viaHwh.realKm, legCount: viaHwh.legs.length });
  assert.ok(saved && saved.id);
  assert.equal(t1.savedRoutes.length, 1);
  assert.equal(t1.savedRoutes[0].name, 'Eastern Swing');
  t1.renameSavedRoute(saved.id, 'Golden Eastern Loop');
  const t2 = createTrips(storage);
  assert.equal(t2.savedRoutes.length, 1);
  assert.equal(t2.savedRoutes[0].name, 'Golden Eastern Loop');
  t2.start(viaHwh, { name: 'Golden Eastern Loop' });
  assert.deepEqual(t2.trip.stops, ['NDLS', 'HWH', 'MAS']);
  assert.equal(t2.deleteSavedRoute(saved.id), true);
  assert.equal(createTrips(storage).savedRoutes.length, 0);
});

test('MT1–MT3 on every leg (both directions): extra lines clear of stations, bridges, branches; level ground; trains fit', () => {
  let lines = 0;
  let trains = 0;
  let ahead = 0;
  for (const { leg, corridor } of legs) {
    for (const l of [leg, orientLeg(leg, leg.to)]) {
      const r = buildRoute(generateLeg(l, NETWORK.hubs, corridor, { links: hubLinks(NETWORK) }));
      if (!r.double) assert.equal(r.extraLines.length, 0, `${r.id}: extra lines on a single line`);
      assert.deepEqual(extraLineProblems(r, createTerrain(r), junctionBranchSpans(r)), [], r.id);
      lines += r.extraLines.length;
      trains += r.extraTraffic.length;
      ahead += r.extraTraffic.filter((t) => t.appear === 'start').length;
    }
  }
  assert.ok(lines > 30 && trains > 20 && ahead > 3, `too few: ${lines} lines, ${trains} trains, ${ahead} ahead`);
});
