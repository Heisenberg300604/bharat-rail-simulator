// Unit tests for the rail-recording plan (run with `npm test`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planRailSounds, classifyRailSound } from './railSounds.js';

const INDEX = JSON.parse(readFileSync(new URL('../../../assets/audio/rail/sounds.json', import.meta.url), 'utf8'));
const names = (plan) => plan.map((p) => p.name);

// the engine's name rules before 2026-12-09 (loadRail's if/else chain), as the reference
function oldSlot(name) {
  if (name.startsWith('roll-ext')) return 'rollExt';
  if (name.startsWith('roll-int')) return 'rollInt';
  if (name.startsWith('joint-ext')) return 'jointExt';
  if (name.startsWith('joint-int')) return 'jointInt';
  if (name.startsWith('turnout')) return 'turnout';
  if (name.startsWith('brake-squeal')) return 'brakeSqueal';
  if (name.startsWith('squeal')) return 'squeal';
  if (name.startsWith('passby')) return 'passby';
  if (name.startsWith('horn-alt-onboard')) return 'hornOnboard';
  if (/^loco-.*(traction-idle|transformer)/.test(name)) return 'locoIdle';
  if (/^loco-.*(aux|blower|fan)/.test(name)) return 'locoBlower';
  if (/^loco-.*compressor/.test(name)) return 'locoCompressor';
  return null;
}

test('name rules match the original classification', () => {
  const probes = [
    ...INDEX.map((e) => e.file.replace(/\.[^.]+$/, '')),
    'loco-wap7-transformer', 'loco-blower-2', 'loco-fan', 'loco-x-compressor', 'brake-squeal-3', 'squealy', 'passby-9', 'roll-ext', 'loco-traction-accel', 'rain', 'horn-alt-onboard-2',
  ];
  for (const n of probes) assert.equal(classifyRailSound(n)?.slot ?? null, oldSlot(n), n);
});

test('real sounds.json: unused files are never fetched', () => {
  const plan = planRailSounds(INDEX);
  const got = names(plan);
  assert.ok(!got.includes('loco-traction-accel'), 'matches no rule');
  assert.ok(!got.includes('roll-ext-fast-b'), 'duplicate 100 km/h bed');
  assert.ok(got.includes('roll-ext-fast'));
  assert.ok(got.includes('squeal-1') && !got.includes('squeal-2'));
  assert.ok(got.includes('brake-squeal-1') && !got.includes('brake-squeal-2'));
  const withAlt = planRailSounds([
    ...INDEX,
    { file: 'squeal-2.mp3', dir: 'rail', role: 'flange squeal', loopable: true },
  ]);
  assert.deepEqual(withAlt.find((p) => p.name === 'squeal-1').alternates.map((p) => p.name), ['squeal-2']);
  for (const n of ['loco-traction-idle', 'loco-aux-hum', 'loco-compressor', 'horn-alt-onboard']) assert.ok(got.includes(n), n);
  // every kept file is classified, and every single slot has exactly one file
  const slots = plan.map((p) => p.slot);
  for (const s of ['squeal', 'brakeSqueal', 'locoIdle', 'locoBlower', 'locoCompressor', 'hornOnboard']) assert.equal(slots.filter((x) => x === s).length, 1, s);
  assert.equal(slots.filter((x) => x === 'jointExt').length, 8);
  assert.equal(slots.filter((x) => x === 'jointInt').length, 5);
  assert.equal(slots.filter((x) => x === 'turnout').length, 4);
});

test('pass-by recordings are held back for the aiPass group', () => {
  const plan = planRailSounds(INDEX);
  const passby = plan.filter((p) => p.group === 'aiPass');
  assert.deepEqual(names(passby), ['passby-1', 'passby-2', 'passby-3']);
  assert.ok(passby.every((p) => p.slot === 'passby'));
  assert.ok(plan.filter((p) => p.group === null).every((p) => p.slot !== 'passby'));
});

test('the choice is deterministic whatever the index order', () => {
  const ref = names(planRailSounds(INDEX)).sort();
  for (let k = 0; k < 5; k++) {
    const shuffled = [...INDEX].sort(() => Math.random() - 0.5);
    assert.deepEqual(names(planRailSounds(shuffled)).sort(), ref);
  }
  const rev = planRailSounds([...INDEX].reverse());
  assert.equal(rev.find((p) => p.slot === 'squeal').name, 'squeal-1');
  assert.equal(rev.find((p) => p.slot === 'rollExt' && p.speed === 100).name, 'roll-ext-fast');
});

test('a new recording needs no code change; junk is ignored', () => {
  const plan = planRailSounds([
    ...INDEX,
    { file: 'roll-ext-slow.ogg', recordedSpeedKmh: 30 },
    { file: 'rail/joint-ext-9.mp3', recordedSpeedKmh: 42 },
    { file: 'roll-int-mid.mp3' }, // no speed: counts as 70 km/h
    { file: 'notes.txt' },
    { file: 'mystery.mp3' },
    {},
  ]);
  const got = names(plan);
  assert.ok(got.includes('roll-ext-slow') && got.includes('joint-ext-9') && got.includes('roll-int-mid'));
  assert.equal(plan.find((p) => p.name === 'joint-ext-9').file, 'joint-ext-9.mp3');
  assert.equal(plan.find((p) => p.name === 'roll-int-mid').speed, null);
  assert.ok(!got.includes('mystery') && !got.includes('notes'));
  assert.deepEqual(planRailSounds(null), []);
});
