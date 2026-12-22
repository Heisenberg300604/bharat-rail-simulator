import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../routes/buildRoute.js';
import ndlsGzb from '../routes/ndls-gzb.js';
import pamban from '../routes/pamban.js';
import { buildTurnouts, setDiversionState, stepTurnouts, activeOffsetAt, stepDispatch, syncLoopLimits } from './turnouts.js';
import { accessiblePlatformsForStation, createSignalling, freePlatformsForSignal } from './signalling.js';

test('buildTurnouts creates inter-station crossovers on double-line routes and yard turnouts on single-line routes', () => {
  const dbl = buildRoute(ndlsGzb);
  const dblSys = buildTurnouts(dbl);
  assert.ok(dblSys.turnouts.some((t) => t.kind === 'crossover'), 'double-line route should have crossovers');

  const sgl = buildRoute(pamban);
  const sglSys = buildTurnouts(sgl);
  assert.ok(sglSys.turnouts.some((t) => t.kind === 'yard-in'), 'single-line route should have yard-in turnouts');
  assert.equal(sglSys.turnouts.some((t) => t.kind === 'crossover'), false, 'single-line route has no double-line crossovers');
});

test('activeOffsetAt transitions smoothly across an aligned diversion and locks when occupied', () => {
  const route = buildRoute(ndlsGzb);
  const sys = buildTurnouts(route);
  const xover = sys.diversions.find((d) => d.kind === 'crossover');
  assert.ok(xover);

  // Before alignment, offset is 0 everywhere
  assert.equal(activeOffsetAt(sys, (xover.sFlatStart + xover.sFlatEnd) / 2), 0);

  // Align crossover
  assert.equal(setDiversionState(sys, xover.id, 'reverse', [], 10), true);
  stepTurnouts(sys, 0.5, []);
  const inT = sys.turnouts.find((t) => t.id === xover.inId);
  assert.equal(inT.anim, 1);

  // Continuous transition across entry, flat, exit
  const midIn = (xover.sStart + xover.sFlatStart) / 2;
  const midFlat = (xover.sFlatStart + xover.sFlatEnd) / 2;
  const oStart = activeOffsetAt(sys, xover.sStart);
  const oMid = activeOffsetAt(sys, midIn);
  const oFlat = activeOffsetAt(sys, midFlat);
  assert.equal(oStart, 0);
  assert.ok(oMid < 0 && oMid > xover.offset, `expected intermediate offset, got ${oMid}`);
  assert.equal(oFlat, xover.offset);

  // Cannot throw turnout while a train occupies it
  const blocked = setDiversionState(sys, xover.id, 'normal', [[xover.sStart, xover.sStart + 100]], 12);
  assert.equal(blocked, false);
  assert.equal(inT.locked, true);
  assert.equal(inT.state, 'reverse');
});

test('accessiblePlatformsForStation filters out unreachable platforms on opposing tracks', () => {
  const dbl = buildRoute(ndlsGzb);
  const sigSys = createSignalling(dbl);
  // A double-line halt has PF 1 (main) and PF 2 (down main, no yard tracks) -> only [1] accessible
  const haltHome = sigSys.up.find((s) => s.kind === 'home' && dbl.stations.find((st) => st.id === s.stationId)?.layoutId === 'halt');
  if (haltHome) {
    assert.deepEqual(freePlatformsForSignal(haltHome), [1]);
  }
  // A double-line terminal has PF 1 (main), PF 2 (down main), PF 3 (T3), PF 4 (T4) -> [1, 3, 4] accessible
  const term = dbl.stations.find((st) => st.layoutId === 'terminal');
  if (term) {
    assert.deepEqual(accessiblePlatformsForStation(term), [1, 3, 4]);
  }
});

test('stepDispatch holds regular player at loop starter for overtaking express and clears after passage', () => {
  const sgl = buildRoute(pamban);
  const tSys = buildTurnouts(sgl);
  const sigSys = createSignalling(sgl, { holdChance: 0 });
  const loopDiv = tSys.diversions.find((d) => d.kind === 'yard');
  assert.ok(loopDiv);
  const starter = sigSys.up.find((s) => s.kind === 'starter' && s.stationId === loopDiv.stationId);
  assert.ok(starter);

  const express = { id: 'exp', dir: 1, priority: 'express', state: 'running', front: starter.s - 800, length: 200 };
  const resHold = stepDispatch(tSys, sigSys, [express], starter.s - 100, starter.s - 300, [], 50);
  assert.equal(resHold.expressHoldStarted, true);
  assert.equal(starter.held, true);

  // Express passes starter + 500 m
  express.front = starter.s + 500;
  const resClear = stepDispatch(tSys, sigSys, [express], starter.s - 100, starter.s - 300, [], 80);
  assert.equal(resClear.expressCleared, true);
  assert.equal(starter.held, false);
});

test('syncLoopLimits: 30 km/h over a yard loop turnout, only with fair notice and only while it is set', () => {
  const sys = buildTurnouts(buildRoute(pamban));
  const loop = sys.diversions.find((d) => d.kind === 'yard' && d.sStart > 2000);
  assert.ok(loop);
  const base = [{ from: 0, to: 9000, kmh: 60 }];
  assert.equal(syncLoopLimits(sys, base, [loop], 0), null, 'points normal: no limit');

  sys.turnouts.find((t) => t.id === loop.inId).state = 'reverse';
  assert.equal(syncLoopLimits(sys, base, [loop], loop.sStart - 300), null, 'too close to brake for: no limit');
  const set = syncLoopLimits(sys, base, [loop], loop.sStart - 1500);
  assert.equal(set.length, 2);
  assert.deepEqual([set[1].from, set[1].to, set[1].kmh], [loop.sStart, loop.sFlatStart, 30]);
  assert.equal(syncLoopLimits(sys, set, [loop], loop.sStart - 1500), null, 'not added twice');

  sys.turnouts.find((t) => t.id === loop.inId).state = 'normal';
  assert.deepEqual(syncLoopLimits(sys, set, [loop], 0), base, 'removed when the points go back');
});
