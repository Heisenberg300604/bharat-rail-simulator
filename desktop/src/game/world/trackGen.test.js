// Track generation: pieces are order-independent, sleepers partition the same set as a
// whole-line loop, and the ribbon normals are unit length.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { trackParams, generateTrackPiece, buildTrackRoute, PIECE_M } from './trackGen.js';

const TRACK = { gauge: 1.435, railTop: 0.16, sleeperTop: 0.11, ballastTop: 0.1, sleeperSpacing: 0.7 };

/** A straight line along +x with a gentle height profile; left (+lat) is −z, as on the real routes. */
function straightLine(id, from, to) {
  return {
    id,
    from,
    to,
    length: to,
    sample(s, out = {}) {
      out.x = s;
      out.y = 0.01 * Math.sin(s / 100);
      out.z = 0;
      out.heading = 0;
      out.lx = 0;
      out.lz = -1;
      return out;
    },
  };
}

function makeParams(extra = {}) {
  const main = straightLine('main', 0, 2500);
  const down = straightLine('down', 300, 1200);
  return trackParams({
    lines: [main, down],
    mainLine: main,
    levelCrossings: [{ s: 600 }],
    track: TRACK,
    quality: { trackStepM: 8 },
    ballastUvScale: 4,
    ...extra,
  });
}

function sameMesh(a, b) {
  for (const key of ['position', 'normal', 'uv', 'index']) {
    assert.deepEqual(Array.from(a[key]), Array.from(b[key]), `${key} differs`);
  }
}

test('track pieces: piece count and the index ranges are contiguous', () => {
  const P = makeParams();
  assert.equal(P.pieceCount, Math.ceil(2500 / PIECE_M));
  const pk = buildTrackRoute(P);
  for (const kind of ['ballast', 'rails', 'heads', 'wires']) {
    let sum = 0;
    for (let k = 0; k < pk.n; k++) {
      assert.equal(pk[kind].start[k], sum, `${kind} piece ${k} starts at the wrong index`);
      sum += pk[kind].count[k];
    }
    assert.equal(sum, pk[kind].index.length, `${kind} ranges do not cover the index buffer`);
  }
});

test('a piece is identical whatever the generation order', () => {
  const P = makeParams();
  const last = P.pieceCount - 1;
  const first = generateTrackPiece(P, last);
  generateTrackPiece(P, 0);
  generateTrackPiece(P, 1);
  const again = generateTrackPiece(P, last);
  for (const kind of ['ballast', 'rails', 'heads', 'wires']) sameMesh(first[kind], again[kind]);
  assert.deepEqual(Array.from(first.sleepers), Array.from(again.sleepers));
});

test('sleepers of the pieces are the same set as a whole-line loop', () => {
  const P = makeParams();
  const sp = TRACK.sleeperSpacing;
  const ref = [];
  const p = {};
  for (const line of P.lines) {
    for (let k = Math.ceil((line.from + 0.4) / sp); k * sp < line.to; k++) {
      line.sample(k * sp, p);
      ref.push([p.x, TRACK.sleeperTop - 0.1 + p.y, p.z, -p.heading]);
    }
  }
  const got = [];
  const flat = buildTrackRoute(P).sleepers;
  for (let i = 0; i < flat.length; i += 4) got.push([flat[i], flat[i + 1], flat[i + 2], flat[i + 3]]);
  assert.equal(got.length, ref.length, 'sleeper count differs');
  const byX = (a, b) => a[0] - b[0] || a[2] - b[2];
  ref.sort(byX);
  got.sort(byX);
  for (let i = 0; i < ref.length; i++) {
    for (let c = 0; c < 4; c++) assert.ok(Math.abs(ref[i][c] - got[i][c]) < 1e-4, `sleeper ${i} component ${c}`);
  }
});

test('ribbon normals are finite and unit length', () => {
  const P = makeParams();
  const pc = generateTrackPiece(P, 0);
  for (const kind of ['ballast', 'rails', 'heads', 'wires']) {
    const n = pc[kind].normal;
    for (let v = 0; v < n.length; v += 3) {
      const len = Math.hypot(n[v], n[v + 1], n[v + 2]);
      assert.ok(Number.isFinite(len) && Math.abs(len - 1) < 1e-4, `${kind} vertex ${v / 3} normal length ${len}`);
    }
  }
});

test('level-crossing check rails add rail geometry only on main and down lines', () => {
  const withLc = makeParams();
  const without = makeParams({ levelCrossings: [] });
  const a = generateTrackPiece(withLc, 0).rails.index.length;
  const b = generateTrackPiece(without, 0).rails.index.length;
  assert.ok(a > b, 'check rails missing at the level crossing');
});
