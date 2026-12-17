import test from 'node:test';
import assert from 'node:assert/strict';
import { pickNeutralSection, neutralSectionBoards, NS_HALF } from './neutralSection.js';

const straight = (length) => ({ length, curvatureAt: () => 0, gradeAt: () => 0 });

test('neutral section: on a plain straight route it sits far from the signals', () => {
  const s = pickNeutralSection(straight(10000), { signals: [{ s: 1000 }, { s: 9000 }] });
  assert.ok(s !== null);
  assert.ok(Math.abs(s - 1000) >= 1600 && Math.abs(s - 9000) >= 1600, `got ${s}`);
});

test('neutral section: never on a curve, a gradient, a station or near a level crossing', () => {
  const geo = { length: 6000, curvatureAt: (x) => (x > 2000 && x < 3000 ? 1 / 800 : 0), gradeAt: (x) => (x > 4000 ? 1 / 100 : 0) };
  const s = pickNeutralSection(geo, { stations: [{ platformStart: 500, platformEnd: 900 }], levelCrossings: [{ s: 1700 }] });
  if (s !== null) {
    assert.ok(!(s > 2000 - 80 && s < 3000 + 80), 'not on the curve');
    assert.ok(s < 4000 - 80, 'not on the gradient');
    assert.ok(Math.abs(s - 1700) >= 300, 'clear of the level crossing');
    assert.ok(s - NS_HALF - 560 > 900 + 300, 'boards clear of the station');
  }
});

test('neutral section: none when the route is too short for the 500 m boards', () => {
  assert.equal(pickNeutralSection(straight(1000), {}), null);
});

test('neutral section boards: 500 m and 250 m warnings, OPEN DJ before, CLOSE DJ after, each direction', () => {
  const b = neutralSectionBoards(5000);
  const up = Object.fromEntries(b.filter((x) => x.dir === 1).map((x) => [x.kind, x.s]));
  const down = Object.fromEntries(b.filter((x) => x.dir === -1).map((x) => [x.kind, x.s]));
  assert.equal(5000 - NS_HALF - up.warn500, 500);
  assert.equal(5000 - NS_HALF - up.warn250, 250);
  assert.ok(up.open < 5000 - NS_HALF && up.close > 5000 + NS_HALF && up.closeEmu > up.close);
  assert.equal(down.warn500 - (5000 + NS_HALF), 500);
  assert.ok(down.open > 5000 + NS_HALF && down.close < 5000 - NS_HALF && down.closeEmu < down.close);
});
