#!/usr/bin/env node
// boarding.mjs — golden data for the mobile port of doors and boarding (simulation/boarding.js): the timeline of
// a halt, the door leaves of every COACH_DOORS type, who walks through which door and where they are.
// Usage: cd web && node scripts/golden/boarding.mjs   → ../shared/golden-tests/boarding.json
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(outDir, { recursive: true });
const B = await import('../../src/game/simulation/boarding.js');
const { JOURNEY_STATE } = await import('../../src/game/simulation/journeyManager.js');
const { COACH_DOORS } = await import('../../src/game/config/gameConfig.js');

// platform side + timeline: every second of halts of several lengths, on either side and with no platform
const PLATFORMS = [
  { name: 'left', list: [{ id: '1', lat: [1.75, 9] }, { id: '2 3', lat: [-7.05, -13] }] },
  { name: 'right', list: [{ id: '1', lat: [-1.75, -9] }] },
  { name: 'none', list: [{ id: '4', lat: [-7.05, -13] }] },
];
const states = [];
for (const p of PLATFORMS)
  for (const dwell of [0, 6, 20, 45]) {
    const cfg = { stops: [{ stationId: 'x', marker: 100, dwell }] };
    for (let left = dwell; left >= 0; left -= dwell > 20 ? 1.5 : 0.5) {
      const b = B.boardingState({ state: JOURNEY_STATE.DWELL, stopIndex: 0, dwellTimer: left }, cfg, () => p.list);
      states.push({ platforms: p.name, dwell, dwellTimer: left, completed: false, phase: b.phase, doors: b.doors, side: b.side, alightFrac: b.alightFrac, boardFrac: b.boardFrac, openT: b.openT, openW: b.openW });
      if (dwell === 0) break;
    }
    const b = B.boardingState({ state: JOURNEY_STATE.COMPLETED, stopIndex: 0, dwellTimer: 0 }, cfg, () => p.list);
    states.push({ platforms: p.name, dwell, dwellTimer: 0, completed: true, phase: b.phase, doors: b.doors, side: b.side, alightFrac: b.alightFrac, boardFrac: b.boardFrac, openT: b.openT, openW: b.openW });
  }

const NONE = { x: 0, y: 0, z: 0, yaw: 0, w: 0, h: 0 };
const poses = [];
for (const [id, door] of Object.entries(COACH_DOORS))
  for (const x of door.xs)
    for (const zSign of [1, -1])
      for (const open of [0, 0.1, 0.3, 0.6, 1]) {
        const p = B.doorPose(door, x, zSign, open);
        poses.push({ id, x, zSign, open, shown: !!p.leaf, doorway: { ...NONE, ...p.doorway }, leaf: { ...NONE, ...p.leaf } });
      }

// the random numbers are recorded, so the port draws the same ones
const mulberry = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const plans = [];
for (const [doorCount, max, seed] of [[0, 10, 1], [4, 6, 2], [16, 40, 3], [36, 24, 4], [36, 120, 5]]) {
  const rand = [];
  const src = mulberry(seed);
  const walkers = B.planWalkers(doorCount, max, () => {
    const v = src();
    rand.push(v);
    return v;
  });
  plans.push({ doorCount, max, rand, walkers });
}

const walks = [];
for (const [id, door] of Object.entries(COACH_DOORS))
  for (const w of plans[2].walkers.slice(0, 12))
    for (const zSign of [1, -1])
      for (const [phase, openW, openT] of [['arrived', 13.5, 0], ['open', 13.5, 0.4], ['open', 13.5, 2.2], ['open', 13.5, 5.1], ['open', 13.5, 7.4], ['open', 13.5, 10.2], ['closing', 13.5, 13.5], ['terminus', 1000, 1000], ['open', 30, 14]]) {
        const x = door.xs[w.door % door.xs.length];
        const p = B.walkerPose(w, door, x, zSign, { phase, side: 1, openW, openT });
        walks.push({ id, x, zSign, phase, openW, openT, walker: w, shown: !!p, px: p?.x ?? 0, py: p?.y ?? 0, pz: p?.z ?? 0, yaw: p?.yaw ?? 0, moving: !!p?.moving });
      }

const r = (k, v) => (k !== 'rand' && typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(14)) : v);
writeFileSync(join(outDir, 'boarding.json'), JSON.stringify({ _generated: 'web/scripts/golden/boarding.mjs', platforms: PLATFORMS, states, poses, plans, walks }, r));
console.log(`boarding.json: ${states.length} states, ${poses.length} door poses, ${plans.length} walker plans, ${walks.length} walker poses`);
