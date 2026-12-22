// Turnout and crossover state machine + smooth lateral pathing.
// Pure JS (no Three.js / React) — unit-tested in turnouts.test.js.
import { yardTrackSpans, YARD_TRANSITION } from '../routes/buildRoute.js';
import { DOWN_LINE_OFFSET } from '../routes/stationLayouts.js';
import { RECEPTION } from './reception.js';

const smoothstep = (a, b, x) => {
  if (b <= a) return x >= b ? 1 : 0;
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export const CROSSOVER_LEN = 120;
export const BLADE_LEN = 14;
const LOCK_MARGIN = 25;

/**
 * Build all switchable turnouts and inter-station crossovers for a route.
 * Each diversion pairs an entry turnout (`in`) and exit turnout (`out`) so
 * automatic dispatch can route trains onto loops or across double-line
 * crossovers while moving, with continuous C1 lateral geometry.
 */
export function buildTurnouts(route) {
  const turnouts = [];
  const diversions = [];

  // 1. Station yard / loop diversions reachable from the UP main (base === 0)
  for (const sp of yardTrackSpans(route)) {
    if (sp.base !== 0) continue;
    const inStart = Math.max(0, sp.fanStart);
    const inEnd = inStart + YARD_TRANSITION;
    const outEnd = Math.min(route.journey.bufferStop, sp.fanEnd);
    const outStart = Math.max(inEnd + 20, outEnd - YARD_TRANSITION);
    const divId = `div-${sp.station.id}-${sp.track.id}`;
    const inId = `${divId}-in`;
    const outId = `${divId}-out`;

    turnouts.push(
      {
        id: inId,
        diversionId: divId,
        kind: 'yard-in',
        stationId: sp.station.id,
        trackId: sp.track.id,
        sStart: inStart,
        sEnd: inEnd,
        bladeLen: BLADE_LEN,
        fromOffset: 0,
        toOffset: sp.track.offset,
        state: 'normal',
        locked: false,
        anim: 0,
        justChangedAt: -1,
      },
      {
        id: outId,
        diversionId: divId,
        kind: 'yard-out',
        stationId: sp.station.id,
        trackId: sp.track.id,
        sStart: outStart,
        sEnd: outEnd,
        bladeLen: BLADE_LEN,
        fromOffset: sp.track.offset,
        toOffset: 0,
        state: 'normal',
        locked: false,
        anim: 0,
        justChangedAt: -1,
      },
    );

    diversions.push({
      id: divId,
      kind: 'yard',
      stationId: sp.station.id,
      trackId: sp.track.id,
      inId,
      outId,
      sStart: inStart,
      sFlatStart: inEnd,
      sFlatEnd: outStart,
      sEnd: outEnd,
      offset: sp.track.offset,
    });
  }

  // 2. Inter-station crossovers on double-line routes (between stations)
  if (route.double && route.stations.length >= 2) {
    for (let i = 0; i < route.stations.length - 1; i++) {
      const stA = route.stations[i];
      const stB = route.stations[i + 1];
      const gapStart = stA.platformEnd + 500;
      const gapEnd = stB.platformStart - 800;
      if (gapEnd - gapStart < 600) continue;

      const mid = (gapStart + gapEnd) / 2;
      const inStart = mid - 220;
      const inEnd = inStart + CROSSOVER_LEN;
      const outStart = mid + 100;
      const outEnd = outStart + CROSSOVER_LEN;
      const divId = `xover-${i}`;
      const inId = `${divId}-in`;
      const outId = `${divId}-out`;

      turnouts.push(
        {
          id: inId,
          diversionId: divId,
          kind: 'crossover',
          stationId: null,
          trackId: 'down',
          sStart: inStart,
          sEnd: inEnd,
          bladeLen: BLADE_LEN,
          fromOffset: 0,
          toOffset: DOWN_LINE_OFFSET,
          state: 'normal',
          locked: false,
          anim: 0,
          justChangedAt: -1,
        },
        {
          id: outId,
          diversionId: divId,
          kind: 'crossover',
          stationId: null,
          trackId: 'main',
          sStart: outStart,
          sEnd: outEnd,
          bladeLen: BLADE_LEN,
          fromOffset: DOWN_LINE_OFFSET,
          toOffset: 0,
          state: 'normal',
          locked: false,
          anim: 0,
          justChangedAt: -1,
        },
      );

      diversions.push({
        id: divId,
        kind: 'crossover',
        stationId: null,
        trackId: 'down',
        inId,
        outId,
        sStart: inStart,
        sFlatStart: inEnd,
        sFlatEnd: outStart,
        sEnd: outEnd,
        offset: DOWN_LINE_OFFSET,
      });
    }
  }

  return { turnouts, diversions, activeCount: 0, animating: false };
}

/** Check whether any occupied [min, max] span overlaps a turnout's lock zone. */
export function isTurnoutOccupied(turnout, occupiedSpans = []) {
  const lo = turnout.sStart - LOCK_MARGIN;
  const hi = turnout.sEnd + LOCK_MARGIN;
  for (const span of occupiedSpans) {
    if (!span) continue;
    if (span[1] >= lo && span[0] <= hi) return true;
  }
  return false;
}

/**
 * Automatic dispatch helper: set a turnout's state if unlocked.
 * Returns true if the state actually changed.
 */
export function setTurnoutState(system, turnoutId, state, occupiedSpans = [], now = 0) {
  const t = system.turnouts.find((x) => x.id === turnoutId);
  if (!t || t.state === state) return false;
  if (isTurnoutOccupied(t, occupiedSpans)) {
    t.locked = true;
    return false;
  }
  t.state = state;
  t.justChangedAt = now;
  system.animating = true;
  system.activeCount = system.turnouts.reduce((n, x) => n + (x.state === 'reverse' || x.anim > 0 ? 1 : 0), 0);
  return true;
}

/** Align both entry and exit turnouts of a diversion together (atomic lock check). */
export function setDiversionState(system, diversionId, state, occupiedSpans = [], now = 0) {
  const d = system.diversions.find((x) => x.id === diversionId);
  if (!d) return false;
  const inT = system.turnouts.find((x) => x.id === d.inId);
  const outT = system.turnouts.find((x) => x.id === d.outId);
  if ((inT && isTurnoutOccupied(inT, occupiedSpans)) || (outT && isTurnoutOccupied(outT, occupiedSpans))) {
    if (inT) inT.locked = true;
    if (outT) outT.locked = true;
    return false;
  }
  const a = setTurnoutState(system, d.inId, state, occupiedSpans, now);
  const b = setTurnoutState(system, d.outId, state, occupiedSpans, now);
  return a || b;
}

/** Update lock flags and smooth switch-blade animation (0 = normal, 1 = reverse). */
export function stepTurnouts(system, dt, occupiedSpans = []) {
  if (!system) return;
  const rate = dt * 3.5; // ~0.28s point-motor throw
  let active = 0;
  let animating = false;
  for (const t of system.turnouts) {
    t.locked = isTurnoutOccupied(t, occupiedSpans);
    const target = t.state === 'reverse' ? 1 : 0;
    if (t.anim < target) {
      t.anim = Math.min(target, t.anim + rate);
      animating = true;
    } else if (t.anim > target) {
      t.anim = Math.max(target, t.anim - rate);
      animating = true;
    }
    if (t.state === 'reverse' || t.anim > 0) active++;
  }
  system.activeCount = active;
  system.animating = animating;
}

/**
 * Lateral offset at route distance `s` for the player's UP train given active
 * diversions. Returns 0 (mainline) when no active diversion spans `s`.
 */
export function activeOffsetAt(system, s) {
  if (!system?.activeCount || !system?.diversions?.length) return 0;
  const byId = system._byId ?? (system._byId = Object.fromEntries(system.turnouts.map((t) => [t.id, t])));
  for (const d of system.diversions) {
    if (s < d.sStart || s > d.sEnd) continue;
    const tIn = byId[d.inId];
    const tOut = byId[d.outId];
    if (tIn?.state !== 'reverse' && tOut?.state !== 'reverse') continue;
    const enter = tIn?.state === 'reverse' ? smoothstep(d.sStart, d.sFlatStart, s) : 0;
    const exit = tOut?.state === 'reverse' ? 1 - smoothstep(d.sFlatEnd, d.sEnd, s) : 1;
    const w = Math.min(enter, exit);
    if (w > 0) return d.offset * w;
  }
  return 0;
}

/** Find the turnout whose switch blades are within `radius` m of `s`. */
export function nearestTurnout(system, s, radius = 40) {
  if (!system?.turnouts?.length) return null;
  let best = null;
  let bestDist = radius;
  for (const t of system.turnouts) {
    const d = Math.abs(s - t.sStart);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

/**
 * Automatic dispatch controller:
 *  1. Aligns station loop/yard turnouts for assigned diverging platforms.
 *  2. Dynamically aligns inter-station crossovers ahead of the player when clear
 *     of opposing DOWN AI trains, and restores them after passage.
 *  3. Express Priority: when an UP AI express approaches behind a regular player
 *     train, routes the player onto an upcoming station loop and holds the
 *     starter signal RED until the express passes on the mainline.
 */
export function stepDispatch(system, signalling, aiTrains = [], playerFront = 0, playerRear = 0, occupiedSpans = [], now = 0) {
  const result = { changed: [], expressHoldStarted: false, expressCleared: false };
  if (!system) return result;

  // 1. Align station yard turnouts for assigned platforms > 1
  if (signalling?.up) {
    for (const sig of signalling.up) {
      if (sig.kind !== 'home' || !sig.stationId || !sig.assignedPlatform || sig.assignedPlatform <= 1) continue;
      const div = system.diversions.find((d) => d.kind === 'yard' && d.stationId === sig.stationId);
      if (div && setDiversionState(system, div.id, 'reverse', occupiedSpans, now)) {
        result.changed.push(div);
      }
    }
  }

  // 2. Dynamic inter-station crossover alignment while moving
  for (const div of system.diversions) {
    if (div.kind !== 'crossover') continue;
    const approaching = playerFront >= div.sStart - 700 && playerRear <= div.sEnd + 50;
    const downBlocked = aiTrains.some(
      (ai) => ai.state === 'running' && ai.dir !== 1 && ai.front + ai.length >= div.sStart - 1200 && ai.front <= div.sEnd + 1500,
    );
    const desired = approaching && !downBlocked ? 'reverse' : 'normal';
    if (setDiversionState(system, div.id, desired, occupiedSpans, now)) {
      result.changed.push(div);
    }
  }

  // 3. Express train priority: hold regular player in loop to let UP express pass
  const express = aiTrains.find((ai) => ai.state === 'running' && ai.dir === 1 && ai.priority === 'express');
  if (express && signalling?.up) {
    for (const sig of signalling.up) {
      if (sig.kind !== 'starter' || !sig.stationId) continue;
      const div = system.diversions.find((d) => d.kind === 'yard' && d.stationId === sig.stationId);
      if (!div) continue;
      const expressBehind = express.front < sig.s + 400 && sig.s - express.front < 4500;
      const playerNear = playerFront >= div.sStart - 1200 && playerFront <= sig.s + 20;
      if (expressBehind && playerNear) {
        if (setDiversionState(system, div.id, 'reverse', occupiedSpans, now)) {
          result.changed.push(div);
        }
        if (!sig.heldForExpress) {
          sig.held = true;
          sig.heldForExpress = true;
          signalling.version++;
          result.expressHoldStarted = true;
        }
      } else if (sig.heldForExpress && express.front > sig.s + 400) {
        sig.heldForExpress = false;
        sig.held = false;
        signalling.version++;
        result.expressCleared = true;
      }
    }
  }

  return result;
}

/** Notice (m) a driver needs to slow for the loop: below this no limit is set, so points changed late never trip Kavach. */
export const LOOP_LIMIT_NOTICE_M = 900;

/**
 * Speed limits after dispatch changed some diversions: a station loop set for the player gets the web game's
 * 30 km/h over its entry turnout (RECEPTION.kmh, a game assumption); set back to normal, the limit goes.
 * Mid-section crossovers get none: they are set by themselves about 700 m ahead, too late to brake for.
 * Returns the new list, or null if nothing changed.
 */
export function syncLoopLimits(system, limits, changed, playerFront) {
  let out = limits;
  for (const d of changed) {
    if (d.kind !== 'yard') continue;
    const reverse = system.turnouts.find((t) => t.id === d.inId)?.state === 'reverse';
    const has = out.some((l) => l.loop === d.id);
    if (reverse && !has && d.sStart - playerFront >= LOOP_LIMIT_NOTICE_M) out = [...out, { from: d.sStart, to: d.sFlatStart, kmh: RECEPTION.kmh, loop: d.id, reason: 'Loop line' }];
    else if (!reverse && has) out = out.filter((l) => l.loop !== d.id);
  }
  return out === limits ? null : out;
}
