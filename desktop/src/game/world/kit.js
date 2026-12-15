// Main-thread THREE.BufferGeometry wrapper over pure KitCore (worldGen.worker uses kitCore.js directly).
import * as THREE from 'three';
import { Kit as KitCore, yawFacing } from './kitCore.js';

export { yawFacing };

export class Kit extends KitCore {
  /**
   * Turn the parts into the finished BufferGeometry (null if nothing was added),
   * kept on the kit: later calls (and build()) return the same geometry, so a
   * memo that runs twice (React StrictMode) never builds it twice. The working
   * arrays are dropped, so the geometry's exact-size arrays are the only CPU
   * copy (kept after upload: WebGL context-loss recovery re-uploads from them).
   * No parts can be added afterwards.
   */
  finish() {
    if (this.geometry !== undefined) return this.geometry;
    const g = kitGeometryFromRaw(this.finishRaw());
    this.geometry = g;
    return g;
  }

  /** Finished BufferGeometry (or null if nothing was added); see finish(). */
  build() {
    return this.finish();
  }
}

/**
 * Wrap transferred buffers from Kit.finishRaw() into a THREE.BufferGeometry with zero copy.
 * Returns null if raw is null or empty.
 */
export function kitGeometryFromRaw(raw) {
  if (!raw || !raw.vertexCount) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(raw.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(raw.normal, 4, true)); // Int8, normalised
  g.setAttribute('color', new THREE.BufferAttribute(raw.color, 4, true)); // Uint8, normalised
  g.setAttribute('uv', new THREE.BufferAttribute(raw.uv, 2));
  g.setAttribute('aTile', new THREE.BufferAttribute(raw.aTile, 1));
  g.setIndex(new THREE.BufferAttribute(raw.index, 1));
  if (raw.boundingSphere) {
    const [cx, cy, cz] = raw.boundingSphere.center;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), raw.boundingSphere.radius);
  } else {
    g.computeBoundingSphere();
  }
  return g;
}
