// Keys held while the drone is FLYING (moved by CameraRig). Only taken from the
// driving controls in Fly: W / S then steer the drone, and ↑ / ↓ still move the
// TE/BE lever. Safety keys (E emergency, Space brake, H horn) are never taken.
export const droneKeys = {
  KeyW: false,
  KeyA: false,
  KeyS: false,
  KeyD: false,
  KeyQ: false, // up
  KeyZ: false, // down
  PageUp: false,
  PageDown: false,
  ShiftLeft: false,
  ShiftRight: false,
};

export function releaseDroneKeys() {
  for (const k in droneKeys) droneKeys[k] = false;
}
