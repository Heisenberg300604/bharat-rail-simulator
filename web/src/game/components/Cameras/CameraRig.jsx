// All camera views. One scene camera, moved by whichever view is active:
//   cab       – driver's seat; drag to look around, wheel to zoom
//   chase     – smooth elevated follow camera behind the locomotive
//   orbit     – drag to circle the train, wheel to zoom (8–300 m)
//   trackside – camera waits beside the line ahead and the train passes it
//   drone     – fly anywhere while the train runs; hover; follow (drone.js)
//   chase     – (key 9) smooth follow behind the train
//   bird      – (key 8) bird's-eye: high above and behind, turns with the track; wheel 40–220 m, drag to circle/tilt
// The title screen uses a slow automatic orbit.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { game, useGameValue, formation, toggleDroneLook } from '../../state/gameStore.js';
import { sceneRefs } from '../../state/sceneRefs.js';
import { mainLine, playerLine } from '../../world/trackLayout.js';
import { terrain } from '../../world/terrain.js';
import { tunnelAt } from '../../routes/activeRoute.js';
import { CAB_EYE, CAB_LOOK_PITCH_DEG } from '../Train/CabInterior.jsx';
import { COACH_EYE, COACH_LOOK_PITCH_DEG, COACH_DEFAULT_YAW_DEG } from '../Train/CoachInterior.jsx';
import { TRACK, FORMATION, COACH_TYPES, consistFor } from '../../config/gameConfig.js';
import { vehiclePose } from '../../simulation/routeMath.js';
import { attachPointer, consumePointer } from '../../hooks/pointerInput.js';
import { FRAME_PRIORITY_CAMERA, damp } from './cameraConstants.js';
import { photoKeys } from './photoInput.js';
import { droneKeys } from './droneInput.js';
import { DRONE, confine, fly, settle, followTrain, aimAt, turnTowards } from './drone.js';

const DEG = Math.PI / 180;
// Bird's eye: tilted, not straight down (buildings and trees still read), capped at 220 m so the
// edge of the scenery corridor (±1.5 km) stays out of view.
const BIRD_START = { yaw: 0, pitch: 35 * DEG, dist: 110 };
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const smoothstep = (v, lo, hi) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
const _coachMat = new THREE.Matrix4();

export const CAMERA_MODES = ['cab', 'interior', 'door', 'rear', 'orbit', 'trackside'];
export const CAMERA_LABELS = { cab: 'Cab', interior: 'Coach', door: 'Door', rear: 'Last coach', orbit: 'Orbit', trackside: 'Trackside', drone: 'Drone', chase: 'Chase', bird: "Bird's eye" };

// Limits and heights the drone needs, from the active route (null while a route loads).
const _droneP = {};
function droneWorld() {
  if (!mainLine || !terrain) return null;
  return {
    route: mainLine,
    groundY: terrain.groundY,
    corridorLimit: terrain.corridorLimit,
    railY: (s) => TRACK.railTop + mainLine.sample(s, _droneP).y,
  };
}

// Every FOV in this file is the vertical FOV a 16:9 window would use. In a
// narrower window (half-screen, 4:3, portrait phone) a fixed vertical FOV
// crops the sides and the view looks zoomed in, so there we widen the
// vertical FOV until the HORIZONTAL view matches 16:9. 16:9 and wider screens
// are unchanged.
const REF_ASPECT = 16 / 9; // (DEG is declared above)
export function fovForAspect(vfov16x9, aspect) {
  if (!(aspect > 0) || aspect >= REF_ASPECT) return vfov16x9;
  const halfH = Math.atan(Math.tan((vfov16x9 * DEG) / 2) * REF_ASPECT); // horizontal half-angle at 16:9
  return Math.min(120, (2 * Math.atan(Math.tan(halfH) / aspect)) / DEG);
}

function setFov(camera, fov16x9, near = 0.25) {
  const fov = fovForAspect(fov16x9, camera.aspect);
  if (Math.abs(camera.fov - fov) > 0.01 || camera.near !== near) {
    camera.fov = fov;
    camera.near = near;
    camera.updateProjectionMatrix();
  }
}

export default function CameraRig() {
  const screen = useGameValue((s) => s.screen);
  const mode = useGameValue((s) => s.cameraMode);
  const fovSetting = useGameValue((s) => s.settings.fov);
  const { camera, gl } = useThree();
  useEffect(() => attachPointer(gl.domElement), [gl]);

  // Per-view state that survives between frames (and view switches)
  const st = useRef({
    cab: { yaw: 0, pitch: 0, zoom: 1 },
    interior: { yaw: COACH_DEFAULT_YAW_DEG * DEG, pitch: 0, zoom: 1 },
    orbit: { yaw: -140 * DEG, pitch: 18 * DEG, dist: 45 },
    bird: { ...BIRD_START },
    door: { yaw: 12 * DEG, pitch: -4 * DEG, zoom: 1 },
    rear: { yaw: 0, pitch: -7 * DEG, zoom: 1 },
    trackside: { s: null, side: 1 },
    photo: { yaw: -140 * DEG, pitch: 12 * DEG, dist: 40, pivot: new THREE.Vector3(), ready: false },
    initialised: false,
    lastMode: null,
  });
  sceneRefs.cameraState = st.current; // lets the dev console/tests aim the orbit camera
  const v = useMemo(
    () => ({ eye: new THREE.Vector3(), look: new THREE.Vector3(), smoothLook: new THREE.Vector3(), tmp: new THREE.Vector3(), p: {} }),
    [],
  );

  useFrame((state, delta) => {
    const loco = sceneRefs.locomotive;
    if (!loco) return;
    if (import.meta.env.DEV && sceneRefs.debugCam) {
      // dev-only fixed camera (window.__BRS__.view) for repeatable screenshots
      camera.position.set(...sceneRefs.debugCam.pos);
      camera.lookAt(...sceneRefs.debugCam.look);
      return;
    }
    const s = st.current;
    const input = consumePointer();
    const dt = Math.min(delta, 0.1);
    // close-pass jolt (set by SimulationDriver), decaying over ~1 s
    const shake = (sceneRefs.shake ?? 0) > 0.002 ? sceneRefs.shake : 0;
    if (shake) sceneRefs.shake *= Math.exp(-dt * 3.5);
    const tt = state.clock.elapsedTime;
    const jolt = (e) => shake && e.set(e.x + Math.sin(tt * 29) * 0.012 * shake, e.y + Math.sin(tt * 23 + 1) * 0.008 * shake, e.z + Math.sin(tt * 37 + 2) * 0.035 * shake);
    const view = screen === 'title' || screen === 'loading' ? 'title' : screen === 'photo' ? 'photo' : mode;
    const prevView = s.lastMode;
    const snap = view !== s.lastMode || !s.initialised;
    s.lastMode = view;
    s.initialised = true;

    if (view === 'cab') {
      const c = s.cab;
      if (input.reset) Object.assign(c, { yaw: 0, pitch: 0, zoom: 1 });
      c.yaw = clamp(c.yaw - input.dx * 0.004, -115 * DEG, 115 * DEG);
      c.pitch = clamp(c.pitch - input.dy * 0.004, -40 * DEG, 35 * DEG);
      c.zoom = clamp(c.zoom * (1 + input.wheel * 0.001), 0.45, 1);
      const sway = Math.min(game.train.speedMps / 25, 1);
      const t = state.clock.elapsedTime;
      const [ex0, ey, ez] = CAB_EYE;
      const ex = ex0 + (sceneRefs.cabShift ?? 0); // shorter locos: the cab sits at their real nose
      v.eye.set(ex, ey + Math.sin(t * 9.1) * 0.006 * sway, ez + Math.sin(t * 1.7) * 0.012 * sway);
      const pitch = CAB_LOOK_PITCH_DEG * DEG + c.pitch;
      v.look.set(Math.cos(c.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.sin(c.yaw) * Math.cos(pitch)).add(v.eye);
      jolt(v.eye);
      loco.localToWorld(v.eye);
      loco.localToWorld(v.look);
      camera.position.copy(v.eye);
      camera.lookAt(v.look);
      setFov(camera, fovSetting * c.zoom);
      return;
    }

    if (view === 'interior') {
      const c = s.interior;
      const seat = sceneRefs.coachEyes?.[game.coachSeat] ?? sceneRefs.coachEye ?? { eye: COACH_EYE, yawDeg: COACH_DEFAULT_YAW_DEG };
      // a different seat (another place in the coach, or classic ↔ the owner's model) starts looking out of its own window
      if (input.reset || c.seatYawDeg !== seat.yawDeg) Object.assign(c, { yaw: seat.yawDeg * DEG, pitch: 0, zoom: 1, seatYawDeg: seat.yawDeg });
      c.yaw -= input.dx * 0.004;
      if (!seat.round) c.yaw = clamp(c.yaw, -150 * DEG, 150 * DEG);
      c.pitch = clamp(c.pitch - input.dy * 0.004, -35 * DEG, 32 * DEG);
      c.zoom = clamp(c.zoom * (1 + input.wheel * 0.001), 0.5, 1);
      const sway = Math.min(game.train.speedMps / 25, 1);
      const t = state.clock.elapsedTime;
      const [ex, ey, ez] = seat.eye;
      v.eye.set(ex, ey + Math.sin(t * 8.5) * 0.008 * sway, ez + Math.sin(t * 1.5) * 0.015 * sway);
      const pitch = (seat.pitchDeg ?? COACH_LOOK_PITCH_DEG) * DEG + c.pitch;
      v.look.set(Math.cos(c.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.sin(c.yaw) * Math.cos(pitch)).add(v.eye);

      jolt(v.eye);
      const coach = sceneRefs.coachInterior;
      if (coach) {
        coach.localToWorld(v.eye);
        coach.localToWorld(v.look);
        camera.position.copy(v.eye);
        camera.lookAt(v.look);
      } else {
        const isIcf = consistFor(game.settings.coachLivery).type === 'icf';
        const coachSpec = isIcf ? COACH_TYPES.icf : COACH_TYPES.lhb;
        const coachOffset = FORMATION.locomotive.length + (coachSpec.gap ?? FORMATION.couplingGap) + coachSpec.length / 2;
        const coachDist = game.renderDistance - coachOffset;
        vehiclePose(playerLine, coachDist, coachSpec.bogieSpacing, v.p);
        _coachMat.makeRotationY(v.p.yaw);
        _coachMat.setPosition(v.p.x, TRACK.railTop + (v.p.y ?? 0), v.p.z);
        v.eye.applyMatrix4(_coachMat);
        v.look.applyMatrix4(_coachMat);
        camera.position.copy(v.eye);
        camera.lookAt(v.look);
      }
      setFov(camera, fovSetting * c.zoom, 0.1); // the backrest is 25 cm away
      return;
    }

    // Standing in the open doorway of the second coach, looking along the train
    if (view === 'door' && sceneRefs.doorway) {
      const c = s.door;
      const seat = sceneRefs.doorEye ?? { eye: [10.5, 2.9, -1.78], yawDeg: 12 };
      if (input.reset || snap) Object.assign(c, { yaw: seat.yawDeg * DEG, pitch: -4 * DEG, zoom: input.reset ? 1 : c.zoom });
      const round = seat.insideZ != null; // a real coach behind you: turn all the way round
      c.yaw -= input.dx * 0.004;
      if (!round) c.yaw = clamp(c.yaw, -20 * DEG, 200 * DEG); // forward along the train … back down it
      c.pitch = clamp(c.pitch - input.dy * 0.004, -45 * DEG, 35 * DEG);
      c.zoom = clamp(c.zoom * (1 + input.wheel * 0.001), 0.45, 1);
      const sway = Math.min(game.train.speedMps / 25, 1);
      const t = state.clock.elapsedTime;
      const [ex, ey] = seat.eye;
      // leaning out while you look along the train or away from it, a step inside when you turn to the coach
      const turnIn = round ? smoothstep(-Math.sin(c.yaw), -0.05, 0.6) : 0;
      const ez = seat.eye[2] + ((seat.insideZ ?? 0) - seat.eye[2]) * turnIn;
      v.eye.set(ex, ey + Math.sin(t * 7.3) * 0.01 * sway, ez + Math.sin(t * 1.3) * 0.02 * sway);
      v.look.set(Math.cos(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.sin(c.yaw) * Math.cos(c.pitch)).add(v.eye);
      jolt(v.eye);
      sceneRefs.doorway.localToWorld(v.eye);
      sceneRefs.doorway.localToWorld(v.look);
      camera.position.copy(v.eye);
      camera.lookAt(v.look);
      setFov(camera, fovSetting * c.zoom, round ? 0.1 : 0.25);
      return;
    }

    // From the back of the last coach: the track running away behind the train.
    // Drag round 180° to see the "X", the LV board and the tail lamp.
    if (view === 'rear' && sceneRefs.rearEnd) {
      const c = s.rear;
      if (input.reset) Object.assign(c, { yaw: 0, pitch: -7 * DEG, zoom: 1 });
      c.yaw = clamp(c.yaw - input.dx * 0.004, -185 * DEG, 185 * DEG);
      c.pitch = clamp(c.pitch - input.dy * 0.004, -50 * DEG, 30 * DEG);
      c.zoom = clamp(c.zoom * (1 + input.wheel * 0.001), 0.4, 1);
      const sway = Math.min(game.train.speedMps / 25, 1);
      const t = state.clock.elapsedTime;
      v.eye.set(-3.8, 3.05 + Math.sin(t * 6.1) * 0.012 * sway, Math.sin(t * 1.1) * 0.03 * sway);
      // base direction = backwards (−X); yaw turns round towards the coach
      v.look.set(-Math.cos(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.sin(c.yaw) * Math.cos(c.pitch)).add(v.eye);
      sceneRefs.rearEnd.localToWorld(v.eye);
      sceneRefs.rearEnd.localToWorld(v.look);
      camera.position.copy(v.eye);
      camera.lookAt(v.look);
      setFov(camera, fovSetting * c.zoom);
      return;
    }

    // The drone: Fly (W A S D, Q / Z, Shift, wheel), Hover, Follow — see drone.js
    if (view === 'drone') {
      const d = game.drone;
      const w = droneWorld();
      if (!w) return;
      // what the drone watches: just behind the loco's nose
      v.tmp.set(-6, 2.6, 0);
      loco.localToWorld(v.tmp);
      if (!d.ready || input.reset) {
        if (input.reset || (!d.ready && ['cab', 'interior', 'door', 'rear'].includes(prevView))) {
          // behind and above the train, looking at it (double-click brings it back here)
          v.eye.set(-38, 16, 22);
          loco.localToWorld(v.eye);
          Object.assign(d, { x: v.eye.x, y: v.eye.y, z: v.eye.z }, aimAt({ x: v.eye.x, y: v.eye.y, z: v.eye.z }, v.tmp.x, v.tmp.y, v.tmp.z));
        } else {
          // take off from wherever the camera is now
          camera.getWorldDirection(v.look);
          Object.assign(d, { x: camera.position.x, y: camera.position.y, z: camera.position.z });
          d.yaw = Math.atan2(v.look.z, v.look.x);
          d.pitch = Math.asin(clamp(v.look.y, -1, 1));
        }
        Object.assign(d, { vx: 0, vy: 0, vz: 0, roll: 0, s: game.renderDistance, follow: null, ready: true });
        confine(d, w, v.p);
      }
      if (d.mode === 'fly') {
        const k = droneKeys;
        fly(
          d,
          { fwd: k.KeyW, back: k.KeyS, left: k.KeyA, right: k.KeyD, up: k.KeyQ || k.PageUp, down: k.KeyZ || k.PageDown, boost: k.ShiftLeft || k.ShiftRight, wheel: input.wheel },
          dt,
          w,
          v.p,
        );
      } else if (d.mode === 'hover') {
        if (input.wheel) d.y -= input.wheel * DRONE.wheelClimb;
        settle(d, dt, w, v.p);
      } else {
        followTrain(d, game.renderDistance, dt, w, input.wheel ? 1 + input.wheel * 0.001 : 1, v.p);
      }
      // looking: dragging always means "I want to look myself"
      // (a real drag of a few pixels, not a stray nudge)
      s.droneDrag = d.look === 'train' ? (s.droneDrag ?? 0) + Math.abs(input.dx) + Math.abs(input.dy) : 0;
      if (s.droneDrag > 6 && d.look === 'train') toggleDroneLook('free');
      if (d.look === 'train') {
        const a = aimAt(d, v.tmp.x, v.tmp.y, v.tmp.z);
        turnTowards(d, a.yaw, a.pitch, snap ? 1 : damp(4, dt));
      } else {
        d.yaw += input.dx * 0.004;
        d.pitch = clamp(d.pitch - input.dy * 0.004, -88 * DEG, 60 * DEG);
      }
      d.distance = Math.hypot(d.x - v.tmp.x, d.y - v.tmp.y, d.z - v.tmp.z);
      // a real drone never hangs perfectly still: a slight drift while hovering
      const t = state.clock.elapsedTime;
      const drift = d.mode === 'fly' ? 0 : 1 / (1 + d.speed);
      camera.position.set(d.x + Math.sin(t * 0.63) * 0.09 * drift, d.y + Math.sin(t * 0.91 + 1) * 0.06 * drift, d.z + Math.sin(t * 0.47 + 2) * 0.09 * drift);
      const cp = Math.cos(d.pitch);
      v.look.set(d.x + Math.cos(d.yaw) * cp, d.y + Math.sin(d.pitch), d.z + Math.sin(d.yaw) * cp);
      camera.lookAt(v.look);
      camera.rotateZ(d.roll);
      setFov(camera, fovSetting);
      return;
    }

    // Photo mode: orbit a free pivot (starts at the loco); drag to orbit, wheel
    // to zoom, W/A/S/D to move the pivot, Q/E down/up, Shift = faster
    if (view === 'photo') {
      const o = s.photo;
      if ((snap || !o.ready) && prevView === 'drone' && game.drone.ready) {
        // from the drone: start exactly where it is, looking where it looks
        const d = game.drone;
        const cp = Math.cos(d.pitch);
        const F = [Math.cos(d.yaw) * cp, Math.sin(d.pitch), Math.sin(d.yaw) * cp];
        o.dist = 40;
        o.pivot.set(d.x + F[0] * o.dist, d.y + F[1] * o.dist, d.z + F[2] * o.dist);
        o.yaw = Math.atan2(-F[2], -F[0]);
        o.pitch = clamp(Math.asin(-F[1]), -20 * DEG, 89 * DEG);
        o.ready = true;
      } else if (snap || !o.ready) {
        o.pivot.set(0, 2.4, 0);
        loco.localToWorld(o.pivot);
        o.ready = true;
        o.dist = 40;
      }
      if (input.reset) Object.assign(o, { yaw: -140 * DEG, pitch: 12 * DEG, dist: 40, ready: false });
      o.yaw -= input.dx * 0.005;
      o.pitch = clamp(o.pitch + input.dy * 0.004, -20 * DEG, 89 * DEG);
      o.dist = clamp(o.dist * (1 + input.wheel * 0.0012), 1.5, 900);
      const speed = (photoKeys.ShiftLeft ? 60 : 15) * dt * Math.max(1, o.dist / 40);
      const fx = -Math.cos(o.yaw);
      const fz = -Math.sin(o.yaw);
      if (photoKeys.KeyW) o.pivot.add(v.tmp.set(fx, 0, fz).multiplyScalar(speed));
      if (photoKeys.KeyS) o.pivot.add(v.tmp.set(fx, 0, fz).multiplyScalar(-speed));
      if (photoKeys.KeyA) o.pivot.add(v.tmp.set(fz, 0, -fx).multiplyScalar(speed));
      if (photoKeys.KeyD) o.pivot.add(v.tmp.set(-fz, 0, fx).multiplyScalar(speed));
      if (photoKeys.KeyE) o.pivot.y += speed;
      if (photoKeys.KeyQ) o.pivot.y -= speed;
      v.eye.set(Math.cos(o.yaw) * Math.cos(o.pitch), Math.sin(o.pitch), Math.sin(o.yaw) * Math.cos(o.pitch)).multiplyScalar(o.dist).add(o.pivot);
      camera.position.copy(v.eye);
      camera.lookAt(o.pivot);
      setFov(camera, fovSetting);
      return;
    }
    s.photo.ready = false;

    let k = damp(5, dt);
    if (view === 'title') {
      const a = state.clock.elapsedTime * 0.05;
      v.eye.set(-40 + Math.cos(a) * 70, 20 + Math.sin(a * 0.7) * 5, 25 + Math.sin(a) * 45);
      v.look.set(-50, 2.5, 0);
      loco.localToWorld(v.eye);
      loco.localToWorld(v.look);
      k = damp(2, dt);
    } else if (view === 'chase') {
      // directly behind/above the train: stays clear of station canopies
      v.eye.set(-32, 8.5, 1.5);
      v.look.set(40, 3, 0);
      loco.localToWorld(v.eye);
      loco.localToWorld(v.look);
    } else if (view === 'bird') {
      const b = s.bird;
      if (input.reset) Object.assign(b, BIRD_START);
      b.yaw -= input.dx * 0.005;
      b.pitch = clamp(b.pitch - input.dy * 0.004, 25 * DEG, 85 * DEG);
      b.dist = clamp(b.dist * (1 + input.wheel * 0.0012), 40, 220);
      // aim just ahead of the loco, in its frame (so the view turns with the track); the train fills the lower half
      v.look.set(15, 2, 0);
      v.eye.set(-Math.cos(b.yaw) * Math.cos(b.pitch), Math.sin(b.pitch), Math.sin(b.yaw) * Math.cos(b.pitch)).multiplyScalar(b.dist).add(v.look);
      loco.localToWorld(v.look);
      loco.localToWorld(v.eye);
      k = damp(4, dt);
    } else if (view === 'orbit') {
      const o = s.orbit;
      if (input.reset) Object.assign(o, { yaw: -140 * DEG, pitch: 18 * DEG, dist: 45 });
      o.yaw -= input.dx * 0.005;
      o.pitch = clamp(o.pitch + input.dy * 0.004, 2 * DEG, 85 * DEG);
      o.dist = clamp(o.dist * (1 + input.wheel * 0.0012), 8, 300);
      // pivot moves from the loco to the middle of the train as you zoom out
      const pivotBack = o.pivot ?? clamp((o.dist - 30) / 150, 0, 1) * formation.totalLength * 0.5;
      v.look.set(-pivotBack, 2.4, 0);
      v.eye.set(Math.cos(o.yaw) * Math.cos(o.pitch), Math.sin(o.pitch), Math.sin(o.yaw) * Math.cos(o.pitch)).multiplyScalar(o.dist).add(v.look);
      loco.localToWorld(v.look);
      loco.localToWorld(v.eye);
      // never below the track, and rise as you zoom out so buildings don't block the view
      const base = loco.position.y - TRACK.railTop;
      v.eye.y = Math.max(v.eye.y, base + 1.2, base + o.dist * 0.18);
      k = damp(10, dt);
    } else if (view === 'trackside') {
      const t = s.trackside;
      const front = game.renderDistance;
      const rear = front - formation.totalLength;
      // Pick a new spot once the whole train has passed (or the spot is too far ahead)
      if (t.s === null || rear > t.s + 40 || t.s - front > 900 || front > t.s + 900 || snap) {
        t.s = Math.min(front + 70 + game.train.speedMps * 6, mainLine.length - 5);
        // never stand inside a tunnel: wait at the far portal instead
        const tn = tunnelAt(t.s, 25);
        if (tn) t.s = Math.min(tn.to + 40, mainLine.length - 5);
        t.side = -t.side;
      }
      mainLine.sample(t.s, v.p);
      const lat = t.side * 9;
      // on the ground beside the line (or level with the deck on a bridge)
      const ground = Math.max(terrain.groundY(t.s, lat), v.p.y - 1);
      v.eye.set(v.p.x + v.p.lx * lat, ground + 2.2, v.p.z + v.p.lz * lat);
      v.look.set(0, 2.5, 0);
      loco.localToWorld(v.look);
      camera.position.copy(v.eye);
      v.smoothLook.lerp(v.look, snap ? 1 : damp(8, dt));
      camera.lookAt(v.smoothLook);
      setFov(camera, Math.max(25, fovSetting - 25));
      return;
    }

    if (snap) {
      camera.position.copy(v.eye);
      v.smoothLook.copy(v.look);
    } else {
      camera.position.lerp(v.eye, k);
      v.smoothLook.lerp(v.look, k);
    }
    camera.lookAt(v.smoothLook);
    setFov(camera, fovSetting - 10);
  }, FRAME_PRIORITY_CAMERA);

  return null;
}
