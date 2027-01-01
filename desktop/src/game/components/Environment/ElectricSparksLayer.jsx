// Mounts electric pantograph arc flashes & heavy-braking wheel sparks on the player locomotive.
// Preset-gated via `quality.electricSparks` ('off' | 'capped' | 'full').
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { STATIONS, SIGNALS, LEVEL_CROSSINGS, BRIDGES, TUNNELS, LOCOMOTIVES, TRACK } from '../../config/gameConfig.js';
import { route as routeGeometry } from '../../routes/activeRoute.js';
import { game, useGameValue, useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { envState } from '../../world/environment.js';
import { NS_HALF, pickNeutralSection } from '../../world/neutralSection.js';
import { createElectricSparksSystem } from '../../fx/electricSparks.js';
import { isElectricLoco, pantographArcChance, wheelSparkRate } from '../../fx/fxLogic.js';

const PANTO_LOCAL = new THREE.Vector3(-5.4, 5.5, 0); // rear raised pantograph at 5.5 m contact wire
const BACK_LOCAL = new THREE.Vector3(-1, 0, 0);
const RAIL_HALF = (TRACK?.gauge ?? 1.676) * 0.5;
const OUT_L = new THREE.Vector3(0, 0, 1);
const OUT_R = new THREE.Vector3(0, 0, -1);

function buildWheelContacts(locoId) {
  // Align spark emitters strictly with the active vehicle's actual bogie wheelsets
  const spacing = LOCOMOTIVES[locoId]?.bogieSpacing ?? 10.8;
  const bx = spacing * 0.5;
  const y = 0.26; // right at the steel wheel/rail contact tread
  return [
    { pos: new THREE.Vector3(bx, y, RAIL_HALF), out: OUT_L },
    { pos: new THREE.Vector3(bx, y, -RAIL_HALF), out: OUT_R },
    { pos: new THREE.Vector3(-bx, y, RAIL_HALF), out: OUT_L },
    { pos: new THREE.Vector3(-bx, y, -RAIL_HALF), out: OUT_R },
  ];
}

export default function ElectricSparksLayer() {
  const quality = useQuality();
  const locoId = useGameValue((s) => s.settings.locomotive);
  const routeId = useGameValue((s) => s.routeId);
  const mode = quality.electricSparks ?? 'off';
  const isElectric = isElectricLoco(locoId);
  const wheelContacts = useMemo(() => buildWheelContacts(locoId), [locoId]);

  const neutralSectionAt = useMemo(
    () =>
      pickNeutralSection(routeGeometry, {
        stations: STATIONS,
        signals: SIGNALS,
        levelCrossings: LEVEL_CROSSINGS,
        bridges: BRIDGES,
        tunnels: TUNNELS,
      }),
    [routeId], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const system = useMemo(() => {
    if (mode === 'off') return null;
    const isFull = mode === 'full';
    return createElectricSparksSystem({
      maxSparks: isFull ? 180 : 72,
      enableLight: isFull,
    });
  }, [mode]);

  useEffect(() => () => system?.dispose(), [system]);

  const scratch = useRef({
    panto: new THREE.Vector3(),
    back: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    wL: new THREE.Vector3(),
    wR: new THREE.Vector3(),
    wheelCarry: 0,
    arcCooldown: 0,
    lastTouchSeq: sceneRefs.pantoTouchSeq ?? 0,
  });

  useFrame((state, delta) => {
    if (!system) return;
    const dt = Math.min(delta, 0.1);
    if (dt <= 0) return;

    const loco = sceneRefs.locomotive;
    const train = game.train;
    const s = scratch.current;

    if (loco && train) {
      const speed = Math.abs(train.speedMps ?? 0);
      const dist = game.renderDistance ?? train.routeDistance ?? 0;
      const inNeutral = typeof neutralSectionAt === 'number' && Math.abs(dist - neutralSectionAt) <= NS_HALF + 2;
      const dirSign = train.direction === -1 ? -1 : 1;

      const firePantoArc = (targetObj, strength) => {
        if (targetObj) {
          targetObj.getWorldPosition(s.panto);
          targetObj.getWorldQuaternion(s.q);
          const yawFlip = targetObj.userData?.yawFlip ?? 1;
          s.back.copy(BACK_LOCAL).multiplyScalar(dirSign * yawFlip).applyQuaternion(s.q);
        } else {
          const anchor = sceneRefs.pantoAnchors?.[locoId];
          if (anchor) s.panto.set(anchor.x, anchor.y, anchor.z);
          else s.panto.copy(PANTO_LOCAL);
          s.panto.applyQuaternion(loco.quaternion).add(loco.position);
          s.back.copy(BACK_LOCAL).multiplyScalar(dirSign).applyQuaternion(loco.quaternion);
        }
        system.triggerArc(s.panto.x, s.panto.y, s.panto.z, s.back.x, s.back.z, speed, strength);
      };

      s.back.copy(BACK_LOCAL).multiplyScalar(dirSign).applyQuaternion(loco.quaternion);
      s.arcCooldown = Math.max(0, s.arcCooldown - dt);

      // Make-contact blue arc burst when a raising pantograph first kisses the 5.50 m OHE wire (even while stopped)
      const touchSeq = sceneRefs.pantoTouchSeq ?? 0;
      if (touchSeq !== s.lastTouchSeq) {
        s.lastTouchSeq = touchSeq;
        if (isElectric && sceneRefs.pantoTouchObj) {
          firePantoArc(sceneRefs.pantoTouchObj, 1.4);
          s.arcCooldown = 0.22;
        }
      }

      const arcRate = pantographArcChance({
        isElectric,
        speedMps: speed,
        teAbs: Math.abs(train.teActual ?? 0),
        rain: envState.rain ?? 0,
        fog: envState.fog ?? 0,
        inNeutralSection: inNeutral,
      });
      if (arcRate > 0 && s.arcCooldown <= 0 && Math.random() < arcRate * dt) {
        firePantoArc(
          sceneRefs.activePantoObj,
          inNeutral ? 1.35 : Math.min(1.2, 0.45 + (envState.rain ?? 0) * 0.65 + (speed / 45) * 0.35),
        );
        s.arcCooldown = inNeutral ? 0.08 : 0.16;
      }

      const sample = routeGeometry?.sample ? routeGeometry.sample(dist, (s.routePt ??= {})) : null;
      const grade = sample?.grade ?? train.grade ?? 0;
      const wRate = wheelSparkRate({
        speedMps: speed,
        emergency: !!train.emergency,
        brakeHandle: train.brakeHandle ?? 0,
        throttle: train.throttle ?? 0,
        teActual: train.teActual ?? 0,
        grade,
        wheelSlip: !!train.wheelSlip,
      });
      if (wRate > 0) {
        const sparkIntensity = Math.min(1.5, 0.85 + wRate / 42);
        s.wheelCarry += wRate * 2.2 * dt; // bursty visible spray from outer wheel edges
        const outVec = (s.outVec ??= new THREE.Vector3());
        while (s.wheelCarry >= 1) {
          s.wheelCarry -= 1;
          const contact = wheelContacts[Math.floor(Math.random() * wheelContacts.length)];
          const pt = s.wL.copy(contact.pos).applyQuaternion(loco.quaternion).add(loco.position);
          outVec.copy(contact.out).applyQuaternion(loco.quaternion);
          system.emitWheelSpark(pt.x, pt.y, pt.z, outVec.x, outVec.z, s.back.x, s.back.z, speed, sparkIntensity);
        }
      }
    }

    system.step(dt, state.size.height * state.gl.getPixelRatio(), envState.night ?? 0);
  });

  if (!system) return null;
  return <primitive object={system.group} />;
}
