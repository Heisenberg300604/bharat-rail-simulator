// Depth-reconstructed velocity / per-object motion blur pass with explicit cab dead-zone mask.
// Uses prevViewProj * invCurrViewProj on the composer's FloatType DepthTexture so static world
// motion blur costs zero extra geometry draw calls. Cab interior & gauges (< 3.5 m) stay sharp.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export function createMotionBlurPass({ taps = 8, reversed = true } = {}) {
  const safeTaps = Math.max(4, Math.min(12, taps | 0));
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uCurrToPrev: { value: new THREE.Matrix4() },
      uStrength: { value: 0.65 },
      uReversedDepth: { value: reversed ? 1.0 : 0.0 },
      uCabMask: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tDepth;
      uniform mat4 uCurrToPrev;
      uniform float uStrength;
      uniform float uReversedDepth;
      uniform float uCabMask;
      varying vec2 vUv;

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        if (uStrength <= 0.005 || uCabMask <= 0.005) {
          gl_FragColor = base;
          return;
        }
        float rawD = texture2D(tDepth, vUv).r;
        // Skip sky & very close cab interior/gauges so dials & Kavach screen remain crisp.
        float ndcZ = uReversedDepth > 0.5 ? rawD : rawD * 2.0 - 1.0;
        bool isSky = uReversedDepth > 0.5 ? (rawD <= 1e-6) : (rawD >= 0.99995);
        bool isCab = uReversedDepth > 0.5 ? (rawD > 0.075) : (rawD < 0.92);
        if (isSky || isCab) {
          gl_FragColor = base;
          return;
        }
        vec4 currClip = vec4(vUv * 2.0 - 1.0, ndcZ, 1.0);
        vec4 prevClip = uCurrToPrev * currClip;
        vec2 prevUv = (prevClip.xy / max(prevClip.w, 1e-5)) * 0.5 + 0.5;
        vec2 vel = (vUv - prevUv) * (uStrength * uCabMask * 0.55);
        float len = length(vel);
        if (len < 0.0008) {
          gl_FragColor = base;
          return;
        }
        vel = (vel / len) * min(len, 0.018);

        vec3 sum = base.rgb;
        float wSum = 1.0;
        for (int i = 1; i <= ${safeTaps}; i++) {
          float t = (float(i) / ${safeTaps}.0) - 0.5;
          vec2 suv = clamp(vUv + vel * t * 2.0, vec2(0.001), vec2(0.999));
          float sd = texture2D(tDepth, suv).r;
          bool sampleIsCab = uReversedDepth > 0.5 ? (sd > 0.075) : (sd < 0.92);
          float w = sampleIsCab ? 0.0 : (1.0 - abs(t));
          sum += texture2D(tDiffuse, suv).rgb * w;
          wSum += w;
        }
        gl_FragColor = vec4(sum / max(wSum, 1e-4), base.a);
      }`,
  });

  const quad = new FullScreenQuad(mat);
  const prevViewProj = new THREE.Matrix4();
  const invCurrViewProj = new THREE.Matrix4();
  const currViewProj = new THREE.Matrix4();
  let hasPrev = false;
  let depthTexture = null;

  class MotionBlurPass extends Pass {
    constructor() {
      super();
      this.needsSwap = true;
    }
    setDepthTexture(tex) {
      depthTexture = tex;
    }
    setParams({ strength, cabMask, reversedDepth }) {
      if (strength != null) mat.uniforms.uStrength.value = strength;
      if (cabMask != null) mat.uniforms.uCabMask.value = cabMask;
      if (reversedDepth != null) mat.uniforms.uReversedDepth.value = reversedDepth ? 1.0 : 0.0;
    }
    updateCamera(camera) {
      currViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (!hasPrev) {
        prevViewProj.copy(currViewProj);
        hasPrev = true;
      }
      invCurrViewProj.copy(currViewProj).invert();
      mat.uniforms.uCurrToPrev.value.multiplyMatrices(prevViewProj, invCurrViewProj);
      prevViewProj.copy(currViewProj);
    }
    render(renderer, writeBuffer, readBuffer) {
      mat.uniforms.tDiffuse.value = readBuffer.texture;
      mat.uniforms.tDepth.value = depthTexture ?? readBuffer.depthTexture;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      quad.render(renderer);
    }
    dispose() {
      quad.dispose();
      mat.dispose();
    }
  }

  return new MotionBlurPass();
}
