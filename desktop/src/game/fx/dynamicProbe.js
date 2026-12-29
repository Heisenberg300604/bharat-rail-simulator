// Time-sliced dynamic CubeCamera -> PMREM reflection probe (high/ultra) +
// optional half-res planar water reflection render target (ultra only).
// Amortizes 1 cube face per frame so probe refreshes cause zero frame spikes.
import * as THREE from 'three';

const FACE_ORDER = [0, 1, 2, 3, 4, 5];

export function createDynamicProbe(gl, { size = 128, near = 1, far = 1200 } = {}) {
  const cubeSize = Math.max(64, size | 0);
  const cubeRt = new THREE.WebGLCubeRenderTarget(cubeSize, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cubeCam = new THREE.CubeCamera(near, far, cubeRt);
  const pmrem = new THREE.PMREMGenerator(gl);
  pmrem.compileCubemapShader();

  const lastPos = new THREE.Vector3(1e9, 0, 0);
  let pmremRt = null;
  let faceCursor = 0;
  let dirty = true;
  let framesSinceBake = 0;

  return {
    get texture() {
      return pmremRt?.texture ?? null;
    },
    markDirty() {
      dirty = true;
      faceCursor = 0;
    },
    /**
     * Advance probe by at most 1 cube face per frame.
     * Returns the new PMREM texture when a full 6-face cycle finishes, else null.
     */
    update(scene, originPos, { hideObject = null, forceFull = false } = {}) {
      if (!originPos) return null;
      const movedSq = lastPos.distanceToSquared(originPos);
      if (movedSq > 50 * 50) {
        dirty = true;
        faceCursor = 0;
      } else if (!dirty && ++framesSinceBake >= 180) {
        dirty = true;
        faceCursor = 0;
      }
      if (!dirty) return null;

      cubeCam.position.copy(originPos);
      const prevVis = hideObject ? hideObject.visible : false;
      if (hideObject) hideObject.visible = false;

      if (forceFull) {
        cubeCam.update(gl, scene);
        faceCursor = FACE_ORDER.length;
      } else {
        const face = FACE_ORDER[faceCursor++];
        const prevTarget = gl.getRenderTarget();
        const prevAuto = gl.xr?.enabled ?? false;
        if (gl.xr) gl.xr.enabled = false;
        cubeCam.updateMatrixWorld();
        const subCam = cubeCam.children[face];
        if (subCam) {
          gl.setRenderTarget(cubeRt, face);
          gl.render(scene, subCam);
        }
        gl.setRenderTarget(prevTarget);
        if (gl.xr) gl.xr.enabled = prevAuto;
      }

      if (hideObject) hideObject.visible = prevVis;

      if (faceCursor >= FACE_ORDER.length) {
        faceCursor = 0;
        dirty = false;
        framesSinceBake = 0;
        lastPos.copy(originPos);
        const prev = pmremRt;
        pmremRt = pmrem.fromCubemap(cubeRt.texture);
        prev?.dispose();
        return pmremRt.texture;
      }
      return null;
    },
    dispose() {
      pmremRt?.dispose();
      cubeRt.dispose();
      pmrem.dispose();
    },
  };
}

/** Half-res mirrored water reflection target (activated on `ultra` when water is in view). */
export function createPlanarWaterReflection({ width = 512, height = 288 } = {}) {
  const rt = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    stencilBuffer: false,
  });
  const mirrorCam = new THREE.PerspectiveCamera();
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const reflectedPos = new THREE.Vector3();
  const target = new THREE.Vector3();

  return {
    texture: rt.texture,
    render(gl, scene, camera, waterLevel, hideMeshes = []) {
      const prevVis = hideMeshes.map((m) => m.visible);
      for (const m of hideMeshes) m.visible = false;

      reflectedPos.copy(camera.position);
      reflectedPos.y = waterLevel * 2 - camera.position.y;
      camera.getWorldDirection(target).add(camera.position);
      target.y = waterLevel * 2 - target.y;

      mirrorCam.fov = camera.fov;
      mirrorCam.aspect = camera.aspect;
      mirrorCam.near = camera.near;
      mirrorCam.far = camera.far;
      mirrorCam.position.copy(reflectedPos);
      mirrorCam.up.set(0, -1, 0);
      mirrorCam.lookAt(target);
      mirrorCam.updateProjectionMatrix();
      mirrorCam.updateMatrixWorld();

      clipPlane.set(new THREE.Vector3(0, 1, 0), -waterLevel + 0.05);
      const prevTarget = gl.getRenderTarget();
      const prevClip = gl.clippingPlanes;
      gl.clippingPlanes = [clipPlane];
      gl.setRenderTarget(rt);
      gl.clear();
      gl.render(scene, mirrorCam);
      gl.clippingPlanes = prevClip;
      gl.setRenderTarget(prevTarget);

      for (let i = 0; i < hideMeshes.length; i++) hideMeshes[i].visible = prevVis[i];
    },
    setSize(w, h) {
      rt.setSize(Math.max(128, Math.round(w * 0.5)), Math.max(72, Math.round(h * 0.5)));
    },
    dispose() {
      rt.dispose();
    },
  };
}
