#!/usr/bin/env node
// announcer.mjs — golden data for the mobile port of the station announcer (Scripts/Audio/StationAnnouncer.cs):
// audio/stationAnnouncer.js (constants, ownTrainLine, fillerLines, hasChime and whole announcer sequences) and
// audio/announcementClips.js (welcome codes), plus the list of recordings that exist.
//
// Usage: cd web && node scripts/golden/announcer.mjs   → ../shared/golden-tests/announcer.json
// Every sequence is played by the web's createAnnouncer with a seeded random; the draws it used are recorded, so the C#
// gets the same ones. JsonUtility cannot read null: no state / no id = ''.
import { writeFileSync, mkdirSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(out, { recursive: true });
const { ANNOUNCE, GENERAL_LINES, OTHER_TRAINS, hasChime, ownTrainLine, fillerLines, createAnnouncer } = await import('../../src/game/audio/stationAnnouncer.js');
const { WELCOME_CODES } = await import('../../src/game/audio/announcementClips.js');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CTX = { near: 1, code: 'NDLS', origin: 'NDLS', destination: 'GZB', state: 'standing', late: 0, loop: false, freight: false, welcome: true };
const ctxOut = (c) => ({ ...CTX, ...c, state: c.state ?? '', origin: c.origin ?? '', destination: c.destination ?? '' });

// what the station says about our own train, over every combination that matters
const own = [];
for (const state of ['standing', 'approach', null])
  for (const code of ['NDLS', 'FDB', 'GZB'])
    for (const late of [0, 60, 60.5, 90])
      for (const loop of [false, true])
        for (const freight of [false, true]) {
          const c = { ...CTX, state, code, late, loop, freight };
          own.push({ ctx: ctxOut(c), line: ownTrainLine(c) ?? '' });
        }
for (const c of [{ ...CTX, origin: undefined }, { ...CTX, destination: undefined }]) own.push({ ctx: ctxOut(c), line: ownTrainLine(c) ?? '' });

const fillers = [];
for (const [code, origin, destination, welcome] of [
  ['NDLS', 'NDLS', 'GZB', true], ['HWH', 'NDLS', 'HWH', true], ['XYZ', 'PUNE', 'CSMT', false], ['BPL', 'ADI', 'LKO', true],
]) {
  const c = { ...CTX, code, origin, destination, welcome };
  fillers.push({ ctx: ctxOut(c), lines: fillerLines(c), chime: fillerLines(c).map(hasChime) });
}

// Whole sequences. Each part holds a ctx for `seconds` (off = announcements off: ctx null; reset = a new run begins).
// dt varies by scenario (the audio clock moves in uneven steps on a phone); clip lengths cycle through `lens`.
const SCENARIOS = [
  { id: 'standing at the origin for ten minutes', seed: 7, dts: [0.05], lens: [7], parts: [{ seconds: 600, ctx: CTX }] },
  { id: 'an hour at one station', seed: 99, dts: [0.05], lens: [9.8, 12.7, 7.3], parts: [{ seconds: 3600, ctx: { ...CTX, state: null } }] },
  {
    id: 'a run: origin, open line, halt (late), loop at the terminus', seed: 2024, dts: [1 / 60, 1 / 60, 0.0341, 0.21], lens: [11.3, 8.1],
    parts: [
      { seconds: 70, ctx: CTX },
      { seconds: 30, ctx: { ...CTX, state: null, near: 0.4 } },
      { seconds: 90, ctx: { ...CTX, state: null, near: 0.05 } },
      { seconds: 25, ctx: { ...CTX, code: 'FDB', state: 'approach', near: 0.16, late: 75, welcome: false } },
      { seconds: 60, ctx: { ...CTX, code: 'FDB', state: 'standing', late: 95, welcome: false } },
      { seconds: 40, ctx: { ...CTX, code: 'FDB', state: null, near: 0.149, welcome: false } },
      { seconds: 90, ctx: { ...CTX, code: 'GZB', state: 'approach', near: 0.8, loop: true } },
      { seconds: 60, ctx: { ...CTX, code: 'GZB', state: 'standing', loop: true } },
    ],
  },
  {
    id: 'restarts keep what was heard, and Off is silent', seed: 5, dts: [0.02], lens: [6],
    parts: [
      { seconds: 60, ctx: CTX }, { seconds: 60, ctx: CTX, reset: true }, { seconds: 20, ctx: CTX, off: true },
      { seconds: 45, ctx: CTX }, { seconds: 3, ctx: CTX, reset: true }, { seconds: 90, ctx: CTX, reset: true },
    ],
  },
  { id: 'goods train', seed: 11, dts: [0.05], lens: [8], parts: [{ seconds: 300, ctx: { ...CTX, freight: true } }] },
];
const sequences = SCENARIOS.map((sc) => {
  const src = mulberry32(sc.seed);
  const draws = [];
  const a = createAnnouncer(() => {
    draws.push(src());
    return draws[draws.length - 1];
  });
  const parts = [];
  const plays = [];
  let t = 0;
  let end = -1;
  let step = 0;
  for (const p of sc.parts) {
    const until = t + p.seconds;
    let steps = 0;
    if (p.reset) {
      a.reset();
      end = -1;
    }
    while (t < until) {
      const dt = sc.dts[step % sc.dts.length];
      t += dt;
      const id = a.update(dt, t < end, p.off ? null : { ...p.ctx });
      if (id) {
        plays.push({ step, id, t });
        end = t + sc.lens[(plays.length - 1) % sc.lens.length];
      }
      step++;
      steps++;
    }
    parts.push({ steps, reset: !!p.reset, off: !!p.off, ctx: ctxOut(p.ctx) });
  }
  return { id: sc.id, dts: sc.dts, lens: sc.lens, draws, parts, plays };
});

const recorded = readdirSync(join(here, '..', '..', 'public', 'assets', 'audio', 'announcements')).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)).sort();
writeFileSync(
  join(out, 'announcer.json'),
  JSON.stringify({ _source: 'web/scripts/golden/announcer.mjs (audio/stationAnnouncer.js, announcementClips.js)', announce: ANNOUNCE, general: GENERAL_LINES, others: OTHER_TRAINS, welcome: WELCOME_CODES, recorded, own, fillers, sequences }),
);
console.log(`announcer.json: ${own.length} own-train cases, ${sequences.length} sequences with ${sequences.reduce((n, s) => n + s.plays.length, 0)} announcements, ${recorded.length} recordings`);
