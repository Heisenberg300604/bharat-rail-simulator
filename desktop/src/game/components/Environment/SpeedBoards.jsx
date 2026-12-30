// Lineside speed boards, as on Indian Railways (GR 15.09; IRFCA signalling
// FAQ): a yellow triangle with the speed in km/h 30 m before a lower speed
// restriction, an advance yellow caution indicator (800 m / 1200 m before
// drops >= 20 km/h on a black-and-white banded post), and a yellow disc with
// "T" (termination) where normal speed resumes. One instanced mesh per board
// face + instanced posts (grey for speed/T, black-and-white banded for caution).
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { SPEED_LIMITS } from '../../config/gameConfig.js';
import { game, useQuality, useGameValue } from '../../state/gameStore.js';
import { mainLine } from '../../world/trackLayout.js';
import ChunkedInstances from '../../world/ChunkedInstances.jsx';
import { tunnelAt, bridgeAt } from '../../routes/activeRoute.js';

const LAT = 4.6; // left of the line, outside the OHE masts
const BOARD_Y = 2.6;

function boardTexture(kind, label) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#f2c230';
  g.strokeStyle = '#111';
  g.lineWidth = 12;
  g.beginPath();
  if (kind === 'speed') {
    g.moveTo(128, 18);
    g.lineTo(242, 230);
    g.lineTo(14, 230);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (kind === 'caution') {
    // High-visibility yellow diamond caution board with black border and speed
    g.moveTo(128, 14);
    g.lineTo(242, 128);
    g.lineTo(128, 242);
    g.lineTo(14, 128);
    g.closePath();
    g.fill();
    g.stroke();
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(128, 34);
    g.lineTo(222, 128);
    g.lineTo(128, 222);
    g.lineTo(34, 128);
    g.closePath();
    g.stroke();
  } else {
    g.arc(128, 128, 112, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.fillStyle = '#111';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (kind === 'speed') {
    g.font = `bold ${label.length > 2 ? 64 : 84}px Helvetica, Arial, sans-serif`;
    g.fillText(label, 128, 160);
  } else if (kind === 'caution') {
    g.font = `bold ${label.length > 2 ? 70 : 88}px Helvetica, Arial, sans-serif`;
    g.fillText(label, 128, 124);
    g.fillRect(88, 170, 80, 14);
  } else {
    g.font = 'bold 130px Helvetica, Arial, sans-serif';
    g.fillText(label, 128, 136);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function bandedPostTexture() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#111' : '#f4f4f0';
    g.fillRect(0, i * 8, 8, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function clearSpot(targetS, maxShift = 80, preferBack = true) {
  const minS = 20;
  const maxS = mainLine.length - 20;
  const ok = (s) => s >= minS && s <= maxS && !tunnelAt(s, 10) && !bridgeAt(s, 10);
  if (ok(targetS)) return targetS;
  for (let d = 10; d <= maxShift; d += 10) {
    const first = preferBack ? targetS - d : targetS + d;
    if (ok(first)) return first;
    const second = preferBack ? targetS + d : targetS - d;
    if (ok(second)) return second;
  }
  return null;
}

function activeLimitAt(limits, s) {
  let minKmh = Infinity;
  for (let i = 0; i < limits.length; i++) {
    const x = limits[i];
    if (x.from <= s && s < x.to && x.kmh < minKmh) minKmh = x.kmh;
  }
  return minKmh === Infinity ? null : minKmh;
}

export default function SpeedBoards() {
  const quality = useQuality();
  const routeId = useGameValue((s) => s.routeId);
  const runLimitsVersion = useGameValue((s) => s.runLimitsVersion);
  const boards = useMemo(() => {
    const tsr = game.incidents?.tsr;
    const source = game.runLimits ?? SPEED_LIMITS;
    const lim = source
      .filter((l) => l !== tsr && l.tsr !== true && !/^Caution order:/i.test(l.reason ?? ''))
      .sort((a, b) => a.from - b.from);
    const out = [];
    for (let i = 0; i < lim.length; i++) {
      const l = lim[i];
      const upstreamKmh = activeLimitAt(lim, l.from - 1);
      if (upstreamKmh != null && l.kmh < upstreamKmh) {
        const drop = upstreamKmh - l.kmh;
        const speedS = clearSpot(l.from - 30, 80, true);
        if (speedS != null) {
          out.push({ s: speedS, kind: 'speed', label: String(l.kmh) });
        }
        if (drop >= 20) {
          const lead = upstreamKmh >= 110 ? 1200 : 800;
          const cautionTarget = l.from - lead;
          if (cautionTarget > 20) {
            const upstreamAtCaution = activeLimitAt(lim, cautionTarget);
            if (upstreamAtCaution == null || upstreamAtCaution > l.kmh) {
              const cautionS = clearSpot(cautionTarget, 80, true);
              if (cautionS != null) {
                out.push({ s: cautionS, kind: 'caution', label: String(l.kmh) });
              }
            }
          }
        }
      }
      if (!l.loop) {
        const nextKmh = activeLimitAt(lim, l.to + 1);
        if (nextKmh != null && l.kmh < nextKmh) {
          const endS = clearSpot(l.to, 80, false);
          if (endS != null) {
            out.push({ s: endS, kind: 'end', label: 'T' });
          }
        }
      }
    }
    const p = {};
    return out.map((b) => {
      mainLine.sample(b.s, p);
      return { ...b, x: p.x + p.lx * LAT, y: p.y, z: p.z + p.lz * LAT, yaw: -p.heading + Math.PI / 2 + Math.PI };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId, runLimitsVersion]);
  const res = useMemo(() => {
    const groups = new Map();
    const standardPosts = [];
    const cautionPosts = [];
    for (const b of boards) {
      const key = `${b.kind}:${b.label}`;
      if (!groups.has(key)) groups.set(key, { tex: boardTexture(b.kind, b.label), items: [] });
      groups.get(key).items.push({ x: b.x, y: b.y + BOARD_Y, z: b.z, yaw: b.yaw });
      const postItem = { x: b.x, y: b.y, z: b.z };
      if (b.kind === 'caution') cautionPosts.push(postItem);
      else standardPosts.push(postItem);
    }
    const plane = new THREE.PlaneGeometry(1.3, 1.3);
    // cut out with alphaTest, drawn opaque: a transparent double-sided material costs two passes
    const mats = [...groups.values()].map((g) => new THREE.MeshStandardMaterial({ map: g.tex, alphaTest: 0.5, side: THREE.DoubleSide }));
    const post = new THREE.CylinderGeometry(0.05, 0.05, BOARD_Y, 6);
    post.translate(0, BOARD_Y / 2, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: '#2f3336' });
    const bandedTex = bandedPostTexture();
    const bandedPostMat = new THREE.MeshStandardMaterial({ map: bandedTex });
    return { groups: [...groups.values()], standardPosts, cautionPosts, plane, mats, post, postMat, bandedTex, bandedPostMat };
  }, [boards]);
  useEffect(
    () => () => {
      res.groups.forEach((g) => g.tex.dispose());
      res.mats.forEach((m) => m.dispose());
      res.plane.dispose();
      res.post.dispose();
      res.postMat.dispose();
      res.bandedTex.dispose();
      res.bandedPostMat.dispose();
    },
    [res],
  );
  const far = quality.detailDistance + 300;
  if (!boards.length) return null;
  return (
    <group>
      {res.standardPosts.length > 0 && (
        <ChunkedInstances items={res.standardPosts} geometry={res.post} material={res.postMat} cellSize={800} maxDistance={far} />
      )}
      {res.cautionPosts.length > 0 && (
        <ChunkedInstances items={res.cautionPosts} geometry={res.post} material={res.bandedPostMat} cellSize={800} maxDistance={far} />
      )}
      {res.groups.map((g, i) => (
        <ChunkedInstances key={i} items={g.items} geometry={res.plane} material={res.mats[i]} cellSize={800} maxDistance={far} />
      ))}
    </group>
  );
}
