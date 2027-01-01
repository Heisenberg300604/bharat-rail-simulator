// Lineside boards (T3, docs/WORLD_AND_FLEET_PLAN.md), Rich scenery only:
//  • kilometre posts and gradient posts: RCC posts "fixed at right angles to
//    the track on the cess", figures painted black on white (IRPWM 2020,
//    para 643). Km numbers count from the start of the route (game assumption:
//    the routes carry no real chainage).
//  • OHE mast number plates: on electrified sections the kilometrage is shown
//    on the structure posts (IRPWM 2020, para 643). Format "km/serial", the
//    serial counting masts within each km (as seen on IR masts; the plate
//    style is a game assumption). Both sides of a double line share a number.
//  • neutral-section boards (A2): 500 m and 250 m warnings, OPEN DJ and CLOSE
//    DJ (+ the EMU's CLOSE DJ), for each direction, on the driver's left
//    (placement rules and sources in world/neutralSection.js). Their look,
//    yellow with black Hindi + English lettering, is a game assumption.
// Everything is one merged mesh with one canvas atlas: 1 draw call.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { ROUTE, DOUBLE_LINE, STATIONS, SIGNALS, LEVEL_CROSSINGS, BRIDGES, TUNNELS } from '../../config/gameConfig.js';
import { route } from '../../routes/activeRoute.js';
import { pickNeutralSection, neutralSectionBoards } from '../../world/neutralSection.js';
import { tunnelAt, bridgeAt } from '../../routes/activeRoute.js';
import { mainLine } from '../../world/trackLayout.js';
import { useQuality, useGameValue } from '../../state/gameStore.js';
import { litMaterial, cheapFor } from '../../world/litMaterial.js';
import { stationZones, useHaltLoopsDrawn, OHE_SPACING, MAST_UP, MAST_DOWN } from '../Track/TrackRoute.jsx';

const POST_LAT = 3.95; // on the cess, just outside the OHE masts (3.6 m)
const BIG = { w: 128, h: 64 }; // atlas cell for km and gradient boards
const SMALL = { w: 64, h: 32 }; // atlas cell for mast plates
const ATLAS_W = 1024;

/** Where the boards go: km posts, gradient posts, mast plates (route coordinates + label). */
function planBoards(loops = false) {
  const len = mainLine.length;
  const clear = (s, m) => !tunnelAt(s, m) && !bridgeAt(s, m);
  const km = [];
  for (let s = 1000; s < len - 20; s += 1000) if (clear(s, 5)) km.push({ s, label: String(s / 1000) });
  // gradient posts at every change of gradient (interior profile points)
  const grad = [];
  const pts = [...(ROUTE.profile ?? [])].sort((a, b) => a.s - b.s);
  const g = (a, b) => (b.z - a.z) / Math.max(1e-6, b.s - a.s);
  for (let i = 1; i < pts.length - 1; i++) {
    const before = g(pts[i - 1], pts[i]);
    const after = g(pts[i], pts[i + 1]);
    if (Math.abs(before - after) < 1e-5) continue;
    let s = pts[i].s;
    if (km.some((k) => Math.abs(k.s - s) < 12)) s += 12; // not on top of a km post
    if (s > 10 && s < len - 10 && clear(s, 5)) grad.push({ s, before, after });
  }
  // mast plates, on the same masts TrackRoute draws on the open line
  const zones = stationZones(loops); // FB9: no plates where a halt loop's portal frames replace the masts
  const masts = [];
  for (let s = 20; s < len; s += OHE_SPACING) {
    if (tunnelAt(s, 6) || zones.some((z) => s >= z.from && s <= z.to)) continue;
    const k = Math.floor(s / 1000);
    const serial = Math.floor((s - k * 1000) / OHE_SPACING) + 1;
    masts.push({ s, label: `${k}/${serial}` });
  }
  // neutral section (at most one per route)
  const nsAt = pickNeutralSection(route, { stations: STATIONS, signals: SIGNALS, levelCrossings: LEVEL_CROSSINGS, bridges: BRIDGES, tunnels: TUNNELS });
  const ns = nsAt === null ? [] : neutralSectionBoards(nsAt).map((b) => ({ ...b, s: km.some((k) => Math.abs(k.s - b.s) < 12) ? b.s + 12 * b.dir : b.s }));
  return { km, grad, masts, ns };
}

const NS_TEXT = {
  warn500: ['न्यूट्रल सेक्शन', 'NEUTRAL SECTION', '500 m'],
  warn250: ['न्यूट्रल सेक्शन', 'NEUTRAL SECTION', '250 m'],
  open: ['डीजे खोलें', 'OPEN DJ'],
  close: ['डीजे बंद करें', 'CLOSE DJ'],
  closeEmu: ['डीजे बंद करें', 'CLOSE DJ', 'EMU'],
};

const fmtGrade = (gr) => (Math.abs(gr) < 1 / 5000 ? 'L' : `1/${Math.round(1 / Math.abs(gr))}`);

/** Canvas atlas: cell 0 is plain white (post bodies); then km, gradient and mast cells. */
function buildAtlas(plan) {
  const bigCols = ATLAS_W / BIG.w;
  const smallCols = ATLAS_W / SMALL.w;
  const nBig = 1 + plan.km.length + plan.grad.length * 2 + Object.keys(NS_TEXT).length;
  const bigH = Math.ceil(nBig / bigCols) * BIG.h;
  const smallH = Math.ceil(Math.max(1, plan.masts.length) / smallCols) * SMALL.h;
  let H = 64;
  while (H < bigH + smallH) H *= 2;
  const c = document.createElement('canvas');
  c.width = ATLAS_W;
  c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#f1efe8';
  x.fillRect(0, 0, ATLAS_W, H);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const uvOf = (px, py, w, h) => [px / ATLAS_W, 1 - (py + h) / H, (px + w) / ATLAS_W, 1 - py / H];
  let bi = 0;
  const bigCell = (draw) => {
    const px = (bi % bigCols) * BIG.w;
    const py = Math.floor(bi / bigCols) * BIG.h;
    bi++;
    if (draw) {
      x.save();
      x.translate(px, py);
      draw();
      x.restore();
    }
    return uvOf(px + 1, py + 1, BIG.w - 2, BIG.h - 2);
  };
  const plain = bigCell(null);
  const border = (w, h) => {
    x.strokeStyle = '#1a1a1a';
    x.lineWidth = 3;
    x.strokeRect(3, 3, w - 6, h - 6);
  };
  const kmUv = plan.km.map((k) =>
    bigCell(() => {
      border(BIG.w, BIG.h);
      x.fillStyle = '#111';
      x.font = 'bold 44px Helvetica, Arial, sans-serif';
      x.fillText(k.label, BIG.w / 2, BIG.h / 2 + 2);
    }),
  );
  // a little side view of the profile as the reader travels left → right: the left arm is the track
  // behind them, the right arm the track ahead; an arm tilts up where the line rises that way
  const gradCell = (before, after) =>
    bigCell(() => {
      border(BIG.w, BIG.h);
      x.strokeStyle = '#111';
      x.fillStyle = '#111';
      x.lineWidth = 4;
      // the post in the middle, an arm each side sloping with the gradient on that side
      x.beginPath();
      x.moveTo(64, 10);
      x.lineTo(64, 56);
      const arm = (dir, gr) => {
        const tilt = Math.abs(gr) < 1 / 5000 ? 0 : Math.sign(gr) * 9; // canvas y grows downward
        x.moveTo(64, 22);
        x.lineTo(64 + dir * 52, 22 - tilt); // gr = how much the far end of this arm is above the post
      };
      arm(-1, -before); // behind: a line that rose towards the post starts lower
      arm(1, after);
      x.stroke();
      x.font = 'bold 17px Helvetica, Arial, sans-serif';
      x.fillText(fmtGrade(before), 34, 44);
      x.fillText(fmtGrade(after), 94, 44);
    });
  // one face for each direction: a train coming down the line sees the profile reversed and inverted
  const gradUv = plan.grad.map((gp) => [gradCell(gp.before, gp.after), gradCell(-gp.after, -gp.before)]);
  const nsUv = {};
  for (const [kind, lines] of Object.entries(NS_TEXT))
    nsUv[kind] = bigCell(() => {
      x.fillStyle = '#f2c230';
      x.fillRect(1, 1, BIG.w - 2, BIG.h - 2);
      border(BIG.w, BIG.h);
      x.fillStyle = '#111';
      const rows = lines.length;
      lines.forEach((t, i) => {
        const hindi = /[\u0900-\u097F]/.test(t);
        const size = rows === 2 ? (hindi ? 19 : 22) : hindi ? 15 : i === 2 ? 18 : 14;
        x.font = `bold ${size}px ${hindi ? "'Kohinoor Devanagari', 'Noto Sans Devanagari', " : ''}Helvetica, Arial, sans-serif`;
        x.fillText(t, BIG.w / 2, rows === 2 ? 20 + i * 24 : 14 + i * 18, BIG.w - 16); // squeeze to fit inside the border
      });
    });
  const smallCell = (i, label) => {
    const px = (i % smallCols) * SMALL.w;
    const py = bigH + Math.floor(i / smallCols) * SMALL.h;
    x.save();
    x.translate(px, py);
    x.fillStyle = '#f7f6f0';
    x.fillRect(1, 1, SMALL.w - 2, SMALL.h - 2);
    x.fillStyle = '#111';
    x.font = `bold ${label.length > 5 ? 17 : 20}px Helvetica, Arial, sans-serif`;
    x.fillText(label, SMALL.w / 2, SMALL.h / 2 + 1);
    x.restore();
    return uvOf(px + 1, py + 1, SMALL.w - 2, SMALL.h - 2);
  };
  const mastUv = plan.masts.map((m, i) => smallCell(i, m.label));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, plain, kmUv, gradUv, mastUv, nsUv };
}

/** Collects quads (two triangles each) into one non-indexed geometry. */
function makeMesh() {
  const pos = [];
  const nor = [];
  const uv = [];
  const quad = (a, b, c, d, n, r) => {
    // a b c d counter-clockwise from the front, a = bottom-left; r = [u0, v0, u1, v1]
    const t = [a, b, c, a, c, d];
    const tu = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[1]], [r[2], r[3]], [r[0], r[3]]];
    for (let i = 0; i < 6; i++) {
      pos.push(t[i][0], t[i][1], t[i][2]);
      nor.push(n[0], n[1], n[2]);
      uv.push(tu[i][0], tu[i][1]);
    }
  };
  const build = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    return g;
  };
  return { quad, build };
}

/**
 * A local frame at route distance s, lateral offset lat: f = forward along the
 * track, r = to the right, origin on the formation. at(a, y, b) = origin + f·a + up·y + r·b.
 */
function frameAt(s, lat) {
  const p = {};
  mainLine.sample(s, p);
  const f = [Math.cos(p.heading), 0, Math.sin(p.heading)];
  const r = [-p.lx, 0, -p.lz];
  const o = [p.x + p.lx * lat, p.y, p.z + p.lz * lat];
  const at = (a, y, b) => [o[0] + f[0] * a + r[0] * b, o[1] + y, o[2] + f[2] * a + r[2] * b];
  const neg = (v) => [-v[0], -v[1], -v[2]];
  return { f, r, at, neg, up: [0, 1, 0] };
}

/** Box in a frame: a = along-track half size, b = lateral half size, y from y0 to y1, all faces one uv rect. */
function box(M, F, ha, hb, y0, y1, uvr, ca = 0) {
  const { at, f, r, neg, up } = F;
  const A0 = ca - ha, A1 = ca + ha;
  // counter-clockwise seen from outside (checked: (b−a)×(c−a) points along the normal)
  M.quad(at(A0, y0, -hb), at(A0, y0, hb), at(A0, y1, hb), at(A0, y1, -hb), neg(f), uvr); // facing back down the line
  M.quad(at(A1, y0, hb), at(A1, y0, -hb), at(A1, y1, -hb), at(A1, y1, hb), f, uvr);
  M.quad(at(A0, y0, hb), at(A1, y0, hb), at(A1, y1, hb), at(A0, y1, hb), r, uvr);
  M.quad(at(A1, y0, -hb), at(A0, y0, -hb), at(A0, y1, -hb), at(A1, y1, -hb), neg(r), uvr);
  M.quad(at(A0, y1, -hb), at(A0, y1, hb), at(A1, y1, hb), at(A1, y1, -hb), up, uvr);
}

/** A post with a slab board, figures on both faces (readable from either direction). */
function boardPost(M, F, w, h, top, faceUv, plain, backUv = faceUv) {
  const { at, f, neg } = F;
  const y0 = top - h;
  box(M, F, 0.07, 0.07, 0, y0, plain); // stem
  box(M, F, 0.05, w / 2, y0, top, plain); // slab
  const e = 0.052;
  // face towards a train coming up the line (viewer looks along +f, right = +r)
  M.quad(at(-e, y0, -w / 2 + 0.03), at(-e, y0, w / 2 - 0.03), at(-e, top - 0.03, w / 2 - 0.03), at(-e, top - 0.03, -w / 2 + 0.03), neg(f), faceUv);
  // and towards one coming down it
  M.quad(at(e, y0, w / 2 - 0.03), at(e, y0, -w / 2 + 0.03), at(e, top - 0.03, -w / 2 + 0.03), at(e, top - 0.03, w / 2 - 0.03), f, backUv);
}

export default function LinesideBoards() {
  const quality = useQuality();
  const rich = useGameValue((s) => s.settings.scenery) !== 'classic' && !quality.forceClassic;
  const cheap = cheapFor(quality);
  const loops = useHaltLoopsDrawn(rich);

  const built = useMemo(() => {
    if (!rich) return null;
    const plan = planBoards(loops);
    const atlas = buildAtlas(plan);
    const M = makeMesh();
    plan.km.forEach((k, i) => boardPost(M, frameAt(k.s, POST_LAT), 0.55, 0.42, 1.25, atlas.kmUv[i], atlas.plain));
    plan.grad.forEach((gp, i) => boardPost(M, frameAt(gp.s, POST_LAT), 0.85, 0.42, 1.25, atlas.gradUv[i][0], atlas.plain, atlas.gradUv[i][1]));
    // neutral-section boards face only the trains they are for, on the driver's left
    const downLat = DOUBLE_LINE ? MAST_DOWN - 0.35 : -POST_LAT;
    plan.ns.forEach((b) => {
      const F = frameAt(b.s, b.dir > 0 ? POST_LAT : downLat);
      const cell = atlas.nsUv[b.kind];
      if (b.dir > 0) boardPost(M, F, 0.9, 0.45, 2.1, cell, atlas.plain, atlas.plain);
      else boardPost(M, F, 0.9, 0.45, 2.1, atlas.plain, atlas.plain, cell);
    });
    // mast plates: on the track side of each mast, 2.6 m up, facing the track
    const sides = DOUBLE_LINE ? [MAST_UP, MAST_DOWN] : [MAST_UP];
    plan.masts.forEach((m, i) => {
      for (const lat of sides) {
        const F = frameAt(m.s, lat);
        const toTrack = lat > 0 ? 1 : -1; // +r points to the track from a left-hand mast
        const b = toTrack * 0.165;
        const w = 0.17, y0 = 2.45, y1 = 2.62;
        const n = toTrack > 0 ? F.r : F.neg(F.r);
        // viewer at the track looking at the mast: their right is +f for a left mast, −f for a right one
        if (toTrack > 0) M.quad(F.at(-w, y0, b), F.at(w, y0, b), F.at(w, y1, b), F.at(-w, y1, b), n, atlas.mastUv[i]);
        else M.quad(F.at(w, y0, b), F.at(-w, y0, b), F.at(-w, y1, b), F.at(w, y1, b), n, atlas.mastUv[i]);
      }
    });
    return { geometry: M.build(), tex: atlas.tex };
  }, [rich, loops]);

  const material = useMemo(() => (built ? litMaterial({ map: built.tex, roughness: 0.9 }, cheap) : null), [built, cheap]);
  useEffect(() => () => material?.dispose(), [material]);
  useEffect(
    () => () => {
      built?.geometry.dispose();
      built?.tex.dispose();
    },
    [built],
  );
  if (!built) return null;
  return <mesh geometry={built.geometry} material={material} receiveShadow />;
}
