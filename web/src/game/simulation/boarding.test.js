import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardingState, boardingTimes, platformSide, BOARDING, doorPose } from './boarding.js';
import { COACH_DOORS } from '../config/gameConfig.js';
import { createJourney, JOURNEY_STATE } from './journeyManager.js';

const cfg = {
  stops: [
    { stationId: 'A', name: 'A', marker: 1000, halfLength: 50, dwell: 20 },
    { stationId: 'B', name: 'B', marker: 5000, halfLength: 50, dwell: 0, final: true },
  ],
};
const PF = { A: [{ id: '1', lat: [1.78, 10.78] }, { id: '2', lat: [-7.08, -16.08] }], B: [{ id: '1', lat: [-1.78, -8] }] };
const pf = (id) => PF[id];

function at(t, dwell = 20) {
  const j = createJourney();
  j.state = JOURNEY_STATE.DWELL;
  j.stopIndex = 0;
  j.dwellTimer = dwell - t;
  return boardingState(j, { stops: [{ ...cfg.stops[0], dwell }, cfg.stops[1]] }, pf);
}

test('platformSide: the platform edge next to the player track decides the door side', () => {
  assert.equal(platformSide(PF.A), 1);
  assert.equal(platformSide(PF.B), -1);
  assert.equal(platformSide([{ lat: [-7.08, -16] }]), 0); // far platform only: no doors
  assert.equal(platformSide(null), 0);
});

test('doors stay shut while running, approaching or holding', () => {
  const j = createJourney();
  for (const s of [JOURNEY_STATE.READY, JOURNEY_STATE.RUNNING, JOURNEY_STATE.APPROACHING, JOURNEY_STATE.STOPPED]) {
    j.state = s;
    const b = boardingState(j, cfg, pf);
    assert.equal(b.doors, 0, s);
    assert.equal(b.phase, 'none', s);
  }
});

test('a 20 s halt: shut, then open (alight then board), then shut before the right-away', () => {
  assert.equal(at(0.5).phase, 'arrived');
  assert.equal(at(0.5).doors, 0);
  const early = at(3);
  assert.equal(early.phase, 'open');
  assert.equal(early.doors, 1);
  assert.equal(early.side, 1);
  assert.ok(early.alightFrac > 0 && early.alightFrac < 1);
  assert.equal(early.boardFrac, 0);
  const late = at(13);
  assert.equal(late.alightFrac, 1);
  assert.ok(late.boardFrac > 0 && late.boardFrac < 1);
  const closing = at(20 - BOARDING.closeLead + 0.1);
  assert.equal(closing.phase, 'closing');
  assert.equal(closing.doors, 0);
  assert.equal(closing.boardFrac, 1);
});

test('boarding fractions only grow during a halt', () => {
  let prev = { alightFrac: 0, boardFrac: 0 };
  for (let t = 0; t <= 20; t += 0.25) {
    const b = at(t);
    assert.ok(b.alightFrac >= prev.alightFrac && b.boardFrac >= prev.boardFrac, `t=${t}`);
    prev = b;
  }
});

test('short halts are squeezed but still open and close in order', () => {
  const { openDelay, closeAt } = boardingTimes(6);
  assert.ok(openDelay < closeAt && closeAt < 6);
  assert.equal(at(3, 6).phase, 'open');
  assert.deepEqual(boardingTimes(0), { openDelay: 0, closeAt: 0 });
});

test('terminus: doors open on the platform side and stay open', () => {
  const j = createJourney();
  j.state = JOURNEY_STATE.COMPLETED;
  j.stopIndex = 1;
  const b = boardingState(j, cfg, pf);
  assert.equal(b.phase, 'terminus');
  assert.equal(b.doors, 1);
  assert.equal(b.side, -1);
});

test('no platform next to the train: doors never open', () => {
  const b = boardingState(Object.assign(createJourney(), { state: JOURNEY_STATE.DWELL, dwellTimer: 10 }), cfg, () => []);
  assert.equal(b.doors, 0);
});

test('doorPose: shut doors draw nothing', () => {
  assert.deepEqual(doorPose(COACH_DOORS.lhb, 9.565, -1, 0), { doorway: null, leaf: null });
});

test('doorPose: a swing door turns outward on its end-side hinge', () => {
  const d = { xs: [9.565, -9.565], w: 0.8, y0: 1.35, y1: 3.24, z: 1.62, style: 'swing', maxDeg: 85 };
  for (const [x, zs] of [[9.565, -1], [-9.565, -1], [9.565, 1]]) {
    const { doorway, leaf } = doorPose(d, x, zs, 1);
    assert.ok(Math.abs(doorway.z) > d.z && Math.sign(doorway.z) === zs);
    assert.ok(Math.abs(leaf.z) > d.z + 0.3, 'leaf stands out from the body');
    assert.ok(Math.abs(leaf.x) > Math.abs(x), 'leaf is on the coach-end side of the doorway');
    const hingeX = x + (Math.sign(x) * d.w) / 2;
    assert.ok(Math.abs(Math.hypot(leaf.x - hingeX, Math.abs(leaf.z) - (d.z + 0.045)) - d.w / 2) < 1e-9, 'leaf centre half a width from the hinge');
  }
});

test('doorPose: a Vande Bharat plug door steps out, then slides towards the middle of the car', () => {
  const d = COACH_DOORS.vb;
  const half = doorPose(d, 10.73, 1, 0.25).leaf;
  assert.ok(Math.abs(half.x - 10.73) < 1e-9 && half.z > d.z + d.plug);
  const full = doorPose(d, 10.73, 1, 1).leaf;
  assert.ok(Math.abs(full.x - (10.73 - d.along)) < 1e-9);
  assert.ok(doorPose(d, -10.73, 1, 1).leaf.x > -10.73, 'rear door slides forward');
});

test('doorPose: LHB and ICF doors open inward: the doorway and the leaf edge at the end-side jamb', () => {
  for (const [d, x] of [[COACH_DOORS.lhb, 9.565], [COACH_DOORS.icf, -8.962]]) {
    assert.equal(d.style, 'inward');
    const p = doorPose(d, x, -1, 1);
    assert.ok(p.doorway && p.leaf.w < 0.1, 'only a thin edge');
    assert.ok(Math.abs(p.leaf.x) > Math.abs(x) && Math.abs(p.leaf.x) < Math.abs(x) + d.w / 2, 'inside the opening, end side');
    assert.ok(Math.abs(p.leaf.z) < d.z + 0.05, 'not standing out from the body');
  }
});

import { planWalkers, walkerPose, WALK } from './boarding.js';

function seeded(seed = 1) {
  let x = seed;
  return () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
}
const LHB = { xs: [9.565, -9.565], w: 0.8, y0: 1.35, y1: 3.24, z: 1.62, style: 'swing', maxDeg: 85 };
const openAt = (openT) => ({ phase: 'open', doors: 1, side: 1, openT, openW: 13.5 });

test('B3 planWalkers: deterministic, capped, spread over the doors', () => {
  const a = planWalkers(16, 10, seeded(7));
  const b = planWalkers(16, 10, seeded(7));
  assert.deepEqual(a, b);
  assert.equal(a.length, 10);
  assert.equal(new Set(a.map((w) => w.door)).size, 10); // first round: one person per door
  assert.deepEqual(planWalkers(0, 10, seeded(1)), []);
  assert.equal(planWalkers(4, 40, seeded(3)).length, 12); // 3 rounds at most
});

test('B3 walkerPose: alighter steps out onto the platform side and stays', () => {
  const w = { door: 0, alight: true, k: 0, dir: 1, off: 0, rise: 0 };
  assert.equal(walkerPose(w, LHB, 9.565, -1, { ...openAt(0), phase: 'none' }), null);
  assert.equal(walkerPose(w, LHB, 9.565, -1, openAt(0)), null); // not started: still inside
  const mid = walkerPose(w, LHB, 9.565, -1, openAt(1.2));
  assert.ok(mid.moving && mid.z < -LHB.z, 'outside the left side');
  const end = walkerPose(w, LHB, 9.565, -1, openAt(13));
  assert.equal(end.moving, false);
  assert.ok(Math.abs(end.y - WALK.platformY) < 1e-9 && end.z < -LHB.z - 2.5);
});

test('B3 walkerPose: boarder waits, walks to the door, then is gone before the doors shut', () => {
  const w = { door: 0, alight: false, k: 1, dir: -1, off: 0.2, rise: 0.3 };
  const wait = walkerPose(w, LHB, -9.565, 1, { phase: 'arrived', side: 1, openT: 0, openW: 13.5 });
  assert.ok(wait && !wait.moving && wait.z > LHB.z + 2);
  const go = walkerPose(w, LHB, -9.565, 1, openAt(8));
  assert.ok(go && go.moving);
  assert.ok(Math.abs(go.z) < Math.abs(wait.z), 'closer to the door');
  assert.equal(walkerPose(w, LHB, -9.565, 1, openAt(13.2)), null);
  assert.equal(walkerPose(w, LHB, -9.565, 1, { phase: 'closing', side: 1, openT: 13.5, openW: 13.5 }), null);
});
