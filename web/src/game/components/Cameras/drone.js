// The drone camera (C1 in docs/CAMERAS_INTERIORS_PLAN.md). Pure JS: no
// Three.js or React, so it is unit-tested (drone.test.js).
//
// The drone lives in WORLD coordinates (x, y, z), like a real one, and keeps
// its projection onto the line (s = metres along the route, lat = metres to
// the LEFT of the track, as in routeMath) so the limits are simple:
//   - never below the ground (terrain.groundY) or through the train/OHE,
//   - at most DRONE.maxHeight above the ground,
//   - inside the terrain corridor (the world ends 1.8 km from the line).
//
// Three states, cycled with G:
//   fly    – the player steers it (W A S D, Q up, Z down, Shift fast, wheel)
//   hover  – it stops where it is and stays there ("park and watch")
//   follow – it keeps its offset to the train and travels with it
// Look mode, toggled with T: 'train' (it turns to keep the train in frame) or
// 'free' (mouse look).

export const DRONE = {
  speed: 14, // m/s, normal flight
  boost: 45, // m/s with Shift
  climb: 7, // m/s, Q / Z
  boostClimb: 22,
  response: 2.2, // how quickly it reaches the commanded speed (1/s): smooth starts and stops
  maxHeight: 250, // above the ground
  minClearance: 1.5, // above the ground
  trackHalfWidth: 3.6, // within this of the line…
  trackClearance: 7.5, // …stay this high above the rail (above the train and the contact wire)
  maxLat: 1500, // m either side of the line
  latMargin: 300, // keep this far inside the terrain corridor limit
  wheelClimb: 0.035, // m per wheel unit (a mouse notch is ~100 units)
  maxRoll: 0.22, // rad, banking when sliding sideways
};

export const DRONE_MODES = ['fly', 'hover', 'follow'];
export const DRONE_MODE_LABELS = { fly: 'Fly', hover: 'Hover', follow: 'Follow' };

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export function createDrone() {
  return {
    ready: false, // false = place it on the next frame (from the current camera)
    mode: 'fly',
    look: 'free',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0, // world heading of the view: forward = (cos yaw, sin yaw) on the ground, as route headings
    pitch: 0,
    roll: 0,
    s: 0,
    lat: 0,
    follow: null, // { ds, lat, h } offset to the train front while following
    // telemetry for the HUD
    height: 0,
    distance: 0,
    speed: 0,
  };
}

/**
 * Project a world point onto the line, starting from a guess (a few Newton
 * steps: move s by the along-track part of the offset). Returns { s, lat }.
 */
export function projectToRoute(route, x, z, sGuess, p = {}) {
  let s = clamp(sGuess, 0, route.length);
  for (let i = 0; i < 6; i++) {
    route.sample(s, p);
    const ds = (x - p.x) * Math.cos(p.heading) + (z - p.z) * Math.sin(p.heading);
    s = clamp(s + ds, 0, route.length);
    if (Math.abs(ds) < 0.01) break;
  }
  route.sample(s, p);
  return { s, lat: (x - p.x) * p.lx + (z - p.z) * p.lz };
}

/** Point at route coordinates (s, lat) on the ground plane. */
export function routePoint(route, s, lat, p = {}) {
  route.sample(s, p);
  return { x: p.x + p.lx * lat, z: p.z + p.lz * lat };
}

/**
 * Keep the drone inside the world. ctx = { route, groundY(s, lat),
 * corridorLimit(s, side), railY(s) } (railY = world height of the rail top).
 * Mutates d (x, y, z, s, lat) and zeroes velocity into a wall.
 */
export function confine(d, ctx, p = {}) {
  const { route } = ctx;
  const pr = projectToRoute(route, d.x, d.z, d.s, p);
  d.s = pr.s;
  d.lat = pr.lat;
  const side = d.lat >= 0 ? 1 : -1;
  const latMax = Math.max(50, Math.min(DRONE.maxLat, ctx.corridorLimit(d.s, side) - DRONE.latMargin));
  if (Math.abs(d.lat) > latMax) {
    d.lat = side * latMax;
    const q = routePoint(route, d.s, d.lat, p);
    d.x = q.x;
    d.z = q.z;
    d.vx = d.vz = 0;
  }
  const ground = ctx.groundY(d.s, d.lat);
  let floor = ground + DRONE.minClearance;
  if (Math.abs(d.lat) < DRONE.trackHalfWidth) floor = Math.max(floor, ctx.railY(d.s) + DRONE.trackClearance);
  const ceiling = ground + DRONE.maxHeight;
  if (d.y < floor) {
    d.y = floor;
    if (d.vy < 0) d.vy = 0;
  } else if (d.y > ceiling) {
    d.y = ceiling;
    if (d.vy > 0) d.vy = 0;
  }
  d.height = d.y - ground;
  return d;
}

/**
 * One frame of flight. input = { fwd, back, left, right, up, down, boost,
 * wheel } (booleans / wheel units). Only used in 'fly'; hover and follow call
 * settle() / followTrain().
 */
export function fly(d, input, dt, ctx, p = {}) {
  const sp = input.boost ? DRONE.boost : DRONE.speed;
  const cl = input.boost ? DRONE.boostClimb : DRONE.climb;
  const f = (input.fwd ? 1 : 0) - (input.back ? 1 : 0);
  const r = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const u = (input.up ? 1 : 0) - (input.down ? 1 : 0);
  const c = Math.cos(d.yaw);
  const sn = Math.sin(d.yaw);
  // forward along the view heading, right = (−sin, cos) (route convention: left = (sin, −cos))
  let tx = (c * f - sn * r) * sp;
  let tz = (sn * f + c * r) * sp;
  const n = Math.hypot(f, r);
  if (n > 1) {
    tx /= n;
    tz /= n;
  }
  const k = 1 - Math.exp(-DRONE.response * dt);
  d.vx += (tx - d.vx) * k;
  d.vz += (tz - d.vz) * k;
  d.vy += (u * cl - d.vy) * k;
  d.x += d.vx * dt;
  d.z += d.vz * dt;
  d.y += d.vy * dt - (input.wheel ?? 0) * DRONE.wheelClimb;
  // bank into sideways motion (velocity across the view direction)
  const side = -d.vx * sn + d.vz * c;
  d.roll += (clamp(-side * 0.012, -DRONE.maxRoll, DRONE.maxRoll) - d.roll) * k;
  confine(d, ctx, p);
  d.speed = Math.hypot(d.vx, d.vy, d.vz);
  return d;
}

/** Hover: bleed off any speed smoothly, then hold position. */
export function settle(d, dt, ctx, p = {}) {
  const k = 1 - Math.exp(-DRONE.response * 1.5 * dt);
  d.vx -= d.vx * k;
  d.vy -= d.vy * k;
  d.vz -= d.vz * k;
  d.x += d.vx * dt;
  d.y += d.vy * dt;
  d.z += d.vz * dt;
  d.roll -= d.roll * k;
  confine(d, ctx, p);
  d.speed = Math.hypot(d.vx, d.vy, d.vz);
  return d;
}

/** Remember the drone's offset to the train front (route coordinates). */
export function captureFollow(d, trainS, ctx) {
  d.follow = { ds: d.s - trainS, lat: d.lat, h: d.y - ctx.railY(d.s) };
  return d.follow;
}

/**
 * Follow: sit at the remembered offset from the train front, moving with it.
 * scale (from the mouse wheel) moves it nearer or farther.
 */
export function followTrain(d, trainS, dt, ctx, scale = 1, p = {}) {
  if (!d.follow) captureFollow(d, trainS, ctx);
  const o = d.follow;
  if (scale !== 1) {
    const sc = clamp(scale, 0.5, 2);
    const reach = Math.hypot(o.ds, o.lat, o.h);
    const next = clamp(reach * sc, 8, 600);
    const f = next / Math.max(reach, 0.001);
    o.ds *= f;
    o.lat *= f;
    o.h *= f;
  }
  const s = clamp(trainS + o.ds, 0, ctx.route.length);
  const q = routePoint(ctx.route, s, o.lat, p);
  const px = d.x;
  const py = d.y;
  const pz = d.z;
  d.x = q.x;
  d.z = q.z;
  d.y = ctx.railY(s) + o.h;
  d.s = s;
  confine(d, ctx, p);
  if (dt > 0) {
    d.vx = (d.x - px) / dt;
    d.vy = (d.y - py) / dt;
    d.vz = (d.z - pz) / dt;
  }
  d.roll -= d.roll * (1 - Math.exp(-3 * dt));
  d.speed = Math.hypot(d.vx, d.vy, d.vz);
  return d;
}

/** Yaw/pitch that look from the drone to a world point. */
export function aimAt(d, tx, ty, tz) {
  const dx = tx - d.x;
  const dy = ty - d.y;
  const dz = tz - d.z;
  return { yaw: Math.atan2(dz, dx), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** Turn smoothly towards a yaw/pitch (shortest way round). */
export function turnTowards(d, yaw, pitch, k) {
  let dy = yaw - d.yaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  d.yaw += dy * k;
  d.pitch += (pitch - d.pitch) * k;
  return d;
}

export function nextDroneMode(mode) {
  return DRONE_MODES[(DRONE_MODES.indexOf(mode) + 1) % DRONE_MODES.length];
}
