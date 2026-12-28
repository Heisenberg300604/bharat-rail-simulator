// Heat haze distortion pass: diesel exhaust shimmer, summer rail/ballast mirage
// (depth-gated 60..600 m so near cab/sleepers stay crisp), and heavy brake heat.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export function createHeatHazePass({ reversed = true } = {}) {
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uTime: { value: 0 },
      uStrength: { value: 0 },
      uNear: { value: 0.25 },
      uFar: { value: 2600 },
      uReversedDepth: { value: reversed ? 1.0 : 0.0 },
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
      uniform float uTime;
      uniform float uStrength;
      uniform float uNear;
      uniform float uFar;
      uniform float uReversedDepth;
      varying vec2 vUv;

      float linearDist(float rawDepth) {
        if (uReversedDepth > 0.5) {
          return (uNear * uFar) / max(rawDepth * (uFar - uNear) + uNear, 1e-4);
        }
        float z = rawDepth * 2.0 - 1.0;
        return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-4);
      }

      void main() {
        if (uStrength <= 0.002) {
          gl_FragColor = texture2D(tDiffuse, vUv);
          return;
        }
        float band = smoothstep(0.18, 0.52, vUv.y) * smoothstep(0.88, 0.54, vUv.y);
        float distMask = 1.0;
        float rawD = texture2D(tDepth, vUv).r;
        float dist = linearDist(rawD);
        distMask = smoothstep(60.0, 140.0, dist) * (1.0 - smoothstep(550.0, 950.0, dist));

        float w1 = sin(vUv.x * 42.0 + uTime * 3.8 + sin(vUv.y * 28.0 - uTime * 2.9));
        float w2 = cos(vUv.y * 65.0 - uTime * 5.2 + vUv.x * 21.0);
        vec2 offset = vec2(w1 * 0.0014, w2 * 0.0009) * uStrength * band * distMask;
        vec2 uv = clamp(vUv + offset, vec2(0.001), vec2(0.999));
        gl_FragColor = texture2D(tDiffuse, uv);
      }`,
  });

  const quad = new FullScreenQuad(mat);
  let depthTexture = null;

  class HeatHazePass extends Pass {
    constructor() {
      super();
      this.needsSwap = true;
    }
    setDepthTexture(tex) {
      depthTexture = tex;
    }
    setParams({ time, strength, near, far, reversedDepth }) {
      if (time != null) mat.uniforms.uTime.value = time;
      if (strength != null) mat.uniforms.uStrength.value = strength;
      if (near != null) mat.uniforms.uNear.value = near;
      if (far != null) mat.uniforms.uFar.value = far;
      if (reversedDepth != null) mat.uniforms.uReversedDepth.value = reversedDepth ? 1.0 : 0.0;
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

  return new HeatHazePass();
}
