import test from 'node:test';
import assert from 'node:assert/strict';
import { VARIETY, pickVariety, varietyWeight, rememberVariety } from './varietyPicker.js';

const stream = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

test('V4 picker: never none when something is possible, at most two, only possible events', () => {
  const rand = stream(7);
  const possible = ['departure', 'reception', 'slowLine'];
  let two = 0;
  for (let i = 0; i < 2000; i++) {
    const p = pickVariety(possible, [], rand);
    assert.ok(p.length >= 1 && p.length <= 2);
    for (const e of p) assert.ok(possible.includes(e));
    assert.equal(new Set(p).size, p.length);
    if (p.length === 2) two++;
  }
  assert.ok(Math.abs(two / 2000 - VARIETY.secondChance) < 0.04, `second event in ${two / 20} % of runs`);
  assert.deepEqual(pickVariety([], [], rand), []);
  assert.deepEqual(pickVariety(['haltLoop'], [], rand), ['haltLoop']);
});

test('V4 picker: prefers what the route has not shown lately', () => {
  const rand = stream(11);
  const history = [['departure'], ['departure'], ['departure']];
  assert.ok(varietyWeight('departure', history) < varietyWeight('reception', history));
  let dep = 0;
  for (let i = 0; i < 2000; i++) {
    const p = pickVariety(['departure', 'reception'], history, rand);
    if (p.length === 1 && p[0] === 'departure') dep++; // (results are listed in VARIETY.events order)
  }
  assert.ok(dep / 2000 < 0.1, `departure alone in ${dep / 20} % of runs`);
  assert.equal(varietyWeight('slowLine', []), 1);
});

test('V4 picker: remembers the last few runs and always uses three dice', () => {
  let h = [];
  for (let i = 0; i < 10; i++) h = rememberVariety(h, [`e${i}`]);
  assert.equal(h.length, VARIETY.remember);
  assert.deepEqual(h[h.length - 1], ['e9']);
  let n = 0;
  pickVariety([], [], () => (n++, 0.5));
  assert.equal(n, 3);
});
