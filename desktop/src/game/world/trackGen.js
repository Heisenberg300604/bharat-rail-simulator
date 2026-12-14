// Track generation: ballast, rails, rail heads, OHE contact/messenger wires,
// sleeper positions and level-crossing check rails, as typed arrays in 1 km pieces
// in route order. Pure JS: no React, no state/ imports, no three.js.
//
// Each piece depends only on the lines and the parameters, so any piece can be
// generated alone and in any order with identical output. Output per kind is
// { position: Float32Array(n×3), normal: Float32Array(n×3), uv: Float32Array(n×2),
//   index: Uint32Array } (vertices are not shared between edges, so corners stay crisp).

export const PIECE_M = 1000;
export const BALLAST_TILE_M = 2.1;
const CONTACT_CLEARANCE = 5.5; // contact wire above rail top (m)
const MESSENGER_DROP = 1.2; // messenger wire above the contact wire (m)
const LC_HALF_SPAN = 6.5; // check rails run this far either side of a level crossing (m)

/**
 * Parameters for every track generator.
 * lines: the track lines (each { id, from, to, sample(s, out) }, from trackLayout.js);
 * mainLine: the main line (its ballast sits at the full ballast height);
 * levelCrossings: [{ s }]; track: TRACK constants (gauge, railTop, sleeperTop, ballastTop,
 * sleeperSpacing); quality: the QUALITY_PRESETS entry (trackStepM: rail step, ballast step is
 * trackStepM too; defaults 3 and 5); ballastUvScale: metres per ballast texture repeat.
 */
export function trackParams({ lines, mainLine = null, levelCrossings = [], track, quality = {}, ballastUvScale = 4, settings = undefined }) {
  if (!track) throw new TypeError('trackParams: track constants are required');
  let L = 0;
  for (const l of lines) if (l.to > L) L = l.to;
  const contactWireHeight = track.railTop + CONTACT_CLEARANCE;
  return {
    lines,
    mainLine,
    levelCrossings,
    track,
    quality,
    settings,
    ballastUvScale,
    L,
    pieceCount: Math.max(1, Math.ceil(L / PIECE_M)),
    contactWireHeight,
    messengerHeight: contactWireHeight + MESSENGER_DROP,
    railStep: quality.trackStepM ?? 3,
    ballastStep: quality.trackStepM ?? 5,
  };
}

const ballastProfile = (top) => [
  [3.0, 0],
  [1.85, top],
  [-1.85, top],
  [-3.0, 0],
];
const railProfile = (T, c) => [
  [c + 0.045, T.sleeperTop],
  [c + 0.032, T.railTop - 0.005],
  [c - 0.032, T.railTop - 0.005],
  [c - 0.045, T.sleeperTop],
];
const railHeadProfile = (T, c) => [
  [c + 0.034, T.railTop],
  [c - 0.034, T.railTop],
];
const wireProfile = (y) => [
  [0.015, y + 0.015],
  [-0.015, y + 0.015],
  [-0.015, y - 0.015],
  [0.015, y - 0.015],
  [0.015, y + 0.015],
];

/**
 * A profile (lateral, height) swept along `route` from `from` to `to` every `step` metres
 * (the same geometry as the old buildRibbonGeometry, with typed-array output).
 * Winding: each edge strip is (a, d, b) and (d, c, b), with normals summed per face like three's computeVertexNormals.
 */
function ribbon(route, profile, from, to, step, uvScale) {
  const count = Math.max(2, Math.ceil((to - from) / step) + 1);
  const edges = profile.length - 1;
  const vCount = count * edges * 2;
  const position = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const index = new Uint32Array((count - 1) * edges * 6);
  const p = {};
  for (let i = 0; i < count; i++) {
    const s = Math.min(from + i * step, to);
    route.sample(s, p);
    for (let e = 0; e < edges; e++) {
      for (let k = 0; k < 2; k++) {
        const [lat, y] = profile[e + k];
        const v = (i * edges + e) * 2 + k;
        position[v * 3] = p.x + p.lx * lat;
        position[v * 3 + 1] = y + (p.y ?? 0);
        position[v * 3 + 2] = p.z + p.lz * lat;
        uv[v * 2] = s / uvScale;
        uv[v * 2 + 1] = k;
      }
    }
  }
  let q = 0;
  for (let i = 0; i < count - 1; i++) {
    for (let e = 0; e < edges; e++) {
      const a = (i * edges + e) * 2;
      const d = a + 1;
      const b = ((i + 1) * edges + e) * 2;
      const c = b + 1;
      index[q++] = a;
      index[q++] = d;
      index[q++] = b;
      index[q++] = d;
      index[q++] = c;
      index[q++] = b;
    }
  }
  return { position, uv, index, normal: vertexNormals(position, index) };
}

/** Area-weighted vertex normals, as three's BufferGeometry.computeVertexNormals (then normalised). */
function vertexNormals(position, index) {
  const acc = new Float64Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3;
    const b = index[t + 1] * 3;
    const c = index[t + 2] * 3;
    // cb = C - B, ab = A - B, n = cb × ab
    const cbx = position[c] - position[b];
    const cby = position[c + 1] - position[b + 1];
    const cbz = position[c + 2] - position[b + 2];
    const abx = position[a] - position[b];
    const aby = position[a + 1] - position[b + 1];
    const abz = position[a + 2] - position[b + 2];
    const nx = cby * abz - cbz * aby;
    const ny = cbz * abx - cbx * abz;
    const nz = cbx * aby - cby * abx;
    for (const v of [a, b, c]) {
      acc[v] += nx;
      acc[v + 1] += ny;
      acc[v + 2] += nz;
    }
  }
  const out = new Float32Array(position.length);
  for (let v = 0; v < acc.length; v += 3) {
    const len = Math.sqrt(acc[v] * acc[v] + acc[v + 1] * acc[v + 1] + acc[v + 2] * acc[v + 2]) || 1;
    out[v] = acc[v] / len;
    out[v + 1] = acc[v + 1] / len;
    out[v + 2] = acc[v + 2] / len;
  }
  return out;
}

/** Join typed-array meshes into one (index values offset by the vertices before them). */
function joinMeshes(parts) {
  let nv = 0;
  let ni = 0;
  for (const p of parts) {
    nv += p.position.length / 3;
    ni += p.index.length;
  }
  const position = new Float32Array(nv * 3);
  const normal = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const index = new Uint32Array(ni);
  let vo = 0;
  let io = 0;
  for (const p of parts) {
    position.set(p.position, vo * 3);
    normal.set(p.normal, vo * 3);
    uv.set(p.uv, vo * 2);
    for (let t = 0; t < p.index.length; t++) index[io++] = p.index[t] + vo;
    vo += p.position.length / 3;
  }
  return { position, normal, uv, index };
}

/** Sleepers of every line inside [a, b) of route metres: stride-4 Float32Array (x, y, z, yaw). */
function sleeperPiece(P, a, b) {
  const T = P.track;
  const sp = T.sleeperSpacing;
  const p = {};
  const out = [];
  for (const line of P.lines) {
    const lo = Math.max(a, line.from + 0.4);
    const hi = Math.min(b, line.to);
    for (let k = Math.ceil(lo / sp); k * sp < hi; k++) {
      line.sample(k * sp, p);
      out.push(p.x, T.sleeperTop - 0.1 + p.y, p.z, -p.heading);
    }
  }
  return Float32Array.from(out);
}

/**
 * One 1 km piece: { ballast, rails, heads, wires } (each { position, normal, uv, index }),
 * sleepers (stride-4 Float32Array). Ballast is at ballastTop on the main line and 0.03 m lower elsewhere.
 */
export function generateTrackPiece(P, pieceIndex) {
  if (!Number.isInteger(pieceIndex) || pieceIndex < 0 || pieceIndex >= P.pieceCount) {
    throw new RangeError(`track piece ${pieceIndex} out of range (0..${P.pieceCount - 1})`);
  }
  const a = pieceIndex * PIECE_M;
  const b = Math.min(P.L, a + PIECE_M);
  const T = P.track;
  const half = T.gauge / 2;
  const ballast = [];
  const rails = [];
  const heads = [];
  const wires = [];
  for (const line of P.lines) {
    const from = Math.max(a, line.from);
    const to = Math.min(b, line.to);
    if (to <= from) continue;
    const top = line === P.mainLine ? T.ballastTop : T.ballastTop - 0.03;
    ballast.push(ribbon(line, ballastProfile(top), from, to, P.ballastStep, P.ballastUvScale));
    rails.push(ribbon(line, railProfile(T, half), from, to, P.railStep, 4));
    rails.push(ribbon(line, railProfile(T, -half), from, to, P.railStep, 4));
    heads.push(ribbon(line, railHeadProfile(T, half), from, to, P.railStep, 4));
    heads.push(ribbon(line, railHeadProfile(T, -half), from, to, P.railStep, 4));
    wires.push(ribbon(line, wireProfile(P.contactWireHeight), from, to, 10, 4));
    wires.push(ribbon(line, wireProfile(P.messengerHeight), from, to, 10, 4));
    // level crossings: check rails inside each running rail (51 mm flangeway) under the road
    if (line.id === 'main' || line.id === 'down') {
      for (const lc of P.levelCrossings) {
        const lo = Math.max(from, lc.s - LC_HALF_SPAN);
        const hi = Math.min(to, lc.s + LC_HALF_SPAN);
        if (hi <= lo) continue;
        for (const c of [half - 0.12, -(half - 0.12)]) {
          rails.push(ribbon(line, railProfile(T, c), lo, hi, 1, 4));
        }
      }
    }
  }
  return {
    ballast: joinMeshes(ballast),
    rails: joinMeshes(rails),
    heads: joinMeshes(heads),
    wires: joinMeshes(wires),
    sleepers: sleeperPiece(P, a, b),
  };
}

function packKind(pieces, key) {
  const parts = pieces.map((p) => p[key]);
  const joined = joinMeshes(parts);
  const start = new Uint32Array(parts.length);
  const count = new Uint32Array(parts.length);
  let off = 0;
  parts.forEach((p, k) => {
    start[k] = off;
    count[k] = p.index.length;
    off += p.index.length;
  });
  return { ...joined, start, count };
}

/**
 * Whole route (sync helper): every piece plus the kinds joined in route order.
 * Each kind also has start/count per piece, in index units, for setDrawRange.
 */
export function buildTrackRoute(P) {
  const pieces = [];
  for (let k = 0; k < P.pieceCount; k++) pieces.push(generateTrackPiece(P, k));
  let n = 0;
  for (const p of pieces) n += p.sleepers.length;
  const sleepers = new Float32Array(n);
  let o = 0;
  for (const p of pieces) {
    sleepers.set(p.sleepers, o);
    o += p.sleepers.length;
  }
  return {
    n: P.pieceCount,
    L: P.L,
    pieces,
    ballast: packKind(pieces, 'ballast'),
    rails: packKind(pieces, 'rails'),
    heads: packKind(pieces, 'heads'),
    wires: packKind(pieces, 'wires'),
    sleepers,
  };
}
