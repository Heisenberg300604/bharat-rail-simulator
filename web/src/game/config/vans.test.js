// Luggage, brake and generator vans at the ends of passenger rakes (vanAt / vanTurned in gameConfig.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { vanAt, vanTurned, acAt, hasSaloon, CONSISTS, COACH_MODELS, COACH_DOORS, RAKE_LIMITS } from './gameConfig.js';
import { coachVariantKey } from '../world/models/coaches.js';
import { VAN_LAYOUT, VAN_END, vanSpec } from '../world/models/vans.js';

const rake = (type, livery, n) => Array.from({ length: n }, (_, i) => vanAt(type, livery, i, n));

test('every ICF and LHB rake has a van at each end and passenger coaches between', () => {
  for (const [id, c] of Object.entries(CONSISTS)) {
    if (c.type !== 'icf' && c.type !== 'lhb') continue;
    for (const n of [RAKE_LIMITS[c.type].min, c.count, RAKE_LIMITS[c.type].max]) {
      const v = rake(c.type, c.livery, n);
      assert.ok(v[0] && v[n - 1], `${id} × ${n}: vans at both ends`);
      assert.ok(v.slice(1, -1).every((x) => x === null) && n >= 4, `${id}: at least two coaches for the coach and door views`);
    }
  }
});

test('which van: ICF has SLRs, red LHB one EOG + one LSLRD, premium LHB trains two EOGs', () => {
  assert.deepEqual(rake('icf', 'icfBlue', 4), ['slr', null, null, 'slr']);
  assert.deepEqual(rake('lhb', 'lhb', 4), ['eog', null, null, 'slr']);
  for (const liv of ['lhbBlue', 'humsafar', 'tejas', 'duronto']) assert.deepEqual(rake('lhb', liv, 4), ['eog', null, null, 'eog'], liv);
  for (const type of ['vb', 'boxn', 'bcna']) assert.ok(rake(type, type, 20).every((x) => x === null), `${type}: none`);
  assert.ok(rake('icf', 'icfBlue', 3).every((x) => x === null), 'a very short rake keeps its coaches');
});

test('vans face outwards: the SLR by its guard end, the EOG by its luggage end', () => {
  assert.equal(vanTurned('slr', 0), false);
  assert.equal(vanTurned('slr', 7), true);
  assert.equal(vanTurned('eog', 0), true);
  assert.equal(vanTurned('eog', 7), false);
  assert.equal(vanTurned(null, 3), false);
  assert.equal(COACH_MODELS['lhb-slr'].vanOuter, 1);
  assert.equal(COACH_MODELS['lhb-eog'].vanOuter, -1);
});

test('van variants: keys follow the livery, passengers board only the SLRs', () => {
  assert.equal(coachVariantKey('icf', 'icfBlue', 'slr'), 'icf-blue-slr');
  assert.equal(coachVariantKey('lhb', 'lhb', 'slr'), 'lhb-slr');
  assert.equal(coachVariantKey('lhb', 'lhbBlue', 'eog'), 'lhb-eog');
  assert.equal(coachVariantKey('lhb', 'tejas', 'eog'), 'lhb-eog-tejas');
  assert.equal(coachVariantKey('lhb', 'lhb', null), 'lhb-red');
  assert.ok(COACH_DOORS['icf-slr'] && COACH_DOORS['lhb-slr']);
});

test('van layouts: openings never overlap, and the boarding doors sit on the drawn passenger doors', () => {
  for (const [name, lay] of Object.entries(VAN_LAYOUT)) {
    const spans = [...lay.windows.map((w) => w.s), ...lay.doors.map((d) => d.s), ...lay.grilles, ...lay.shutters].sort((a, b) => a[0] - b[0]);
    const length = name.startsWith('icf') ? 21.088 : 23.54;
    assert.ok(spans[0][0] > 0.16 && spans.at(-1)[1] < length - 0.16, `${name}: inside the body`);
    for (let i = 1; i < spans.length; i++) assert.ok(spans[i][0] > spans[i - 1][1] + 0.05, `${name}: ${spans[i - 1]} / ${spans[i]}`);
  }
  for (const [name, length] of [['lhb-slr', 23.54], ['icf-slr', 21.088]]) {
    for (const x of COACH_DOORS[name].xs) {
      const s = length / 2 - x;
      assert.ok(VAN_LAYOUT[name].doors.some((d) => Math.abs((d.s[0] + d.s[1]) / 2 - s) < 0.05), `${name} door at ${s}`);
    }
  }
});

test('the painted X stays on the closed end wall', () => {
  for (const [type, e] of Object.entries(VAN_END)) {
    assert.ok(e.x.y[0] > e.y[0] && e.x.y[1] < e.y[1] && e.x.m < e.w / 2, type);
    if (e.panel) assert.ok(e.x.m < e.panel.m && e.x.y[1] < e.panel.y[1], `${type}: on the gangway panel`);
  }
});

test('the blue ICF SLR and the LHB vans are whole models; every van model file is there', () => {
  for (const [key, m] of Object.entries(COACH_MODELS)) {
    if (!m.vanOuter) continue;
    assert.ok(existsSync(new URL(`../../../public/assets/models/stock/${m.file}`, import.meta.url)), key);
    assert.equal(!!m.vanBody, key !== 'icf-utkrisht-slr', key);
    if (m.vanBody) assert.ok(!['lhb-red.glb', 'icf-blue.glb'].includes(m.file), key);
  }
});

test('a premium generator car repaints every colour of the plain one', () => {
  const { paint } = vanSpec('lhb-eog');
  const all = [paint.body, ...paint.bands.map((b) => b[2]), paint.strip].sort();
  for (const liv of ['humsafar', 'tejas', 'duronto']) assert.deepEqual([...COACH_MODELS[`lhb-eog-${liv}`].recolour].sort(), all, liv);
});

test('AC coaches: only in the blue ICF, and the three coach mixes keep a guard coach at both ends', () => {
  const ac = (n, mix, liv = 'icfBlue', type = 'icf') => Array.from({ length: n }, (_, i) => acAt(type, liv, i, n, mix));
  assert.deepEqual(ac(8), [null, null, null, 'ac2', 'ac3', null, null, null]);
  assert.deepEqual(ac(8, 'mixed'), ac(8));
  assert.deepEqual(ac(8, 'ac'), [null, 'ac2', 'ac2', 'ac3', 'ac3', 'ac3', 'ac3', null]);
  assert.ok(ac(12, 'ac', 'icfUtkrisht').every((x) => x === null) && ac(12, 'ac', 'lhb', 'lhb').every((x) => x === null));
  for (let n = RAKE_LIMITS.icf.min; n <= RAKE_LIMITS.icf.max; n++) {
    const inner = (mix) => ac(n, mix).slice(1, -1);
    for (const mix of ['mixed', 'sleeper', 'ac']) assert.ok(ac(n, mix)[0] === null && ac(n, mix)[n - 1] === null, `${n} ${mix}: guards at the ends`);
    assert.ok(inner('sleeper').every((x) => x === null));
    assert.ok(inner('ac').every(Boolean));
    assert.ok(inner('mixed').some(Boolean) && inner('mixed')[0] === null, `${n}: mixed starts with a sleeper`);
    if (n >= 5) assert.equal(inner('mixed').at(-1), null, `${n}: sleepers again behind the AC coaches`);
  }
  assert.equal(hasSaloon({ coachLivery: 'icfBlue', icfRake: 'ac' }), false, 'no Coach or Door camera without a sleeper');
  assert.ok(hasSaloon({ coachLivery: 'icfBlue', icfRake: 'mixed' }) && hasSaloon({ coachLivery: 'red', icfRake: 'ac' }));
  for (const k of ['ac2', 'ac3']) {
    assert.equal(coachVariantKey('icf', 'icfBlue', k), `icf-blue-${k}`);
    assert.ok(COACH_DOORS[`icf-${k}`] && existsSync(new URL(`../../../public/assets/models/stock/${COACH_MODELS[`icf-blue-${k}`].file}`, import.meta.url)));
  }
});
