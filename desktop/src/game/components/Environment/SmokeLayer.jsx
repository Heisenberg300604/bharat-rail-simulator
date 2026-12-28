// Mounts native volumetric smoke systems:
//  - WDM-3D diesel exhaust driven by game.diesel (dark soot)
//  - Air-brake release mist exiting near the player train's bogies when holding X / venting BC
// Automatically scales across 'raymarch' (ultra), 'billboard' (medium/high), and 'sprite' (low).
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LOCOMOTIVES } from '../../config/gameConfig.js';
import { game, useGameValue, useQuality } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { envState } from '../../world/environment.js';
import { createVolumetricSmokeSystem } from '../../fx/volumetricSmoke.js';
import { brakeReleaseSmokeIntensity, smokeEmissionRate, smokeModeFor } from '../../fx/fxLogic.js';

const STACK_OFFSET = new THREE.Vector3();
const BRAKE_SMOKE_RANGE_SQ = 160 * 160;
const BRAKE_SMOKE_Y = 0.45;
const BRAKE_SMOKE_Z = 1.22;

export default function SmokeLayer() {
  const quality = useQuality();
  const smokePref = useGameValue((s) => s.settings.volumetricSmoke);
  const locoId = useGameValue((s) => s.settings.locomotive);
  const mode = smokeModeFor(quality, { volumetricSmoke: smokePref });
  const isDiesel = LOCOMOTIVES[locoId]?.sound === 'diesel' || locoId === 'wdm3d';

  const system = useMemo(() => {
    if (mode === 'off') return null;
    return createVolumetricSmokeSystem({ mode });
  }, [mode]);

  const brakeSmoke = useMemo(() => {
    if (mode === 'off') return null;
    return createVolumetricSmokeSystem({ mode, color: '#dce4ec' });
  }, [mode]);

  useEffect(() => () => system?.dispose(), [system]);
  useEffect(() => () => brakeSmoke?.dispose(), [brakeSmoke]);

  const carryRef = useRef(0);
  const brakeRef = useRef({ carry: 0, prevBc: null, cursor: 0, near: [] });

  useFrame((state, delta) => {
    if (!system && !brakeSmoke) return;
    const dt = Math.min(delta, 0.1);
    if (dt <= 0) return;

    const loco = sceneRefs.locomotive;
    if (system) {
      const dieselSmoke = game.diesel?.smoke ?? null;
      const throttle = dieselSmoke != null ? Math.max(game.train?.throttle ?? 0, dieselSmoke) : game.train?.throttle ?? 0;
      const rate = smokeEmissionRate({
        throttle,
        speedMps: game.train?.speedMps ?? 0,
        isDiesel: isDiesel && !!loco,
      });
      if (rate > 0 && loco) {
        const ex = LOCOMOTIVES[locoId]?.exhaust;
        if (ex) STACK_OFFSET.set(ex[0], ex[1], ex[2]).applyQuaternion(loco.quaternion).add(loco.position);
        else STACK_OFFSET.set(loco.position.x, loco.position.y + 4.25, loco.position.z);
        carryRef.current += rate * dt;
        while (carryRef.current >= 1) {
          carryRef.current -= 1;
          const jitterX = (Math.random() - 0.5) * 0.22;
          const jitterZ = (Math.random() - 0.5) * 0.22;
          system.emit(
            STACK_OFFSET.x + jitterX,
            STACK_OFFSET.y,
            STACK_OFFSET.z + jitterZ,
            (Math.random() - 0.5) * 0.8,
            2.1 + throttle * 2.6,
            (Math.random() - 0.5) * 0.8,
            1.2 + Math.random() * 0.6 + (dieselSmoke ?? 0) * 0.5,
            2.4 + Math.random() * 1.4,
          );
        }
      }
      system.step(dt, state.clock.elapsedTime, envState.sunDir, envState.sunColor);
    }

    if (brakeSmoke) {
      const train = game.train;
      const st = brakeRef.current;
      const bc = train?.bc ?? 0;
      if (st.prevBc === null) st.prevBc = bc;
      const intensity = train
        ? brakeReleaseSmokeIntensity({
            brakeReleasing: !!game.input?.brakeRelease,
            bc,
            prevBc: st.prevBc,
            bp: train.bp ?? 5,
            dt,
          })
        : 0;
      st.prevBc = bc;

      const vehicles = sceneRefs.playerVehicles;
      if (intensity > 0.01 && vehicles?.length) {
        const camPos = state.camera.position;
        const near = st.near;
        near.length = 0;
        for (let i = 0; i < vehicles.length; i++) {
          const v = vehicles[i];
          if (!v?.pos || !v.spec?.bogieSpacing) continue;
          if (camPos.distanceToSquared(v.pos) <= BRAKE_SMOKE_RANGE_SQ) near.push(v);
        }
        if (near.length > 0) {
          const rate = intensity * (mode === 'sprite' ? 14 : 34);
          st.carry += rate * dt;
          while (st.carry >= 1) {
            st.carry -= 1;
            const v = near[st.cursor % near.length];
            const bogieSign = (Math.floor(st.cursor / near.length) & 1) === 0 ? 1 : -1;
            st.cursor = (st.cursor + 1) % (near.length * 2);
            const fwdX = Math.cos(v.yaw);
            const fwdZ = -Math.sin(v.yaw);
            const rightX = Math.sin(v.yaw);
            const rightZ = Math.cos(v.yaw);
            const bx = v.pos.x + fwdX * (bogieSign * v.spec.bogieSpacing * 0.5);
            const bz = v.pos.z + fwdZ * (bogieSign * v.spec.bogieSpacing * 0.5);
            const by = v.pos.y + BRAKE_SMOKE_Y;
            for (const side of [-1, 1]) {
              const outSpeed = (1.3 + Math.random() * 1.3) * (0.55 + intensity * 0.55);
              brakeSmoke.emit(
                bx + rightX * (side * BRAKE_SMOKE_Z) + (Math.random() - 0.5) * 0.35,
                by + Math.random() * 0.14,
                bz + rightZ * (side * BRAKE_SMOKE_Z) + (Math.random() - 0.5) * 0.35,
                rightX * side * outSpeed + (Math.random() - 0.5) * 0.5,
                0.35 + Math.random() * 0.45,
                rightZ * side * outSpeed + (Math.random() - 0.5) * 0.5,
                0.34 + intensity * 0.22 + Math.random() * 0.14,
                0.75 + Math.random() * 0.55,
              );
            }
          }
        }
      } else {
        st.carry = 0;
      }
      brakeSmoke.step(dt, state.clock.elapsedTime, envState.sunDir, envState.sunColor);
    }
  });

  if (!system && !brakeSmoke) return null;
  return (
    <>
      {system && <primitive object={system.mesh} />}
      {brakeSmoke && <primitive object={brakeSmoke.mesh} />}
    </>
  );
}
