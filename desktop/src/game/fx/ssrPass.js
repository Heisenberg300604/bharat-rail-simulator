// Reversed-depth-safe Screen Space Reflections (SSR) post-processing pass.
// Uses the composer's FloatType DepthTexture (handling reversed vs normal depth explicitly).
// Falls back cleanly to unreflected scene color at screen edges, sky, or steep grazing angles.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export function createSsrPass({ steps = 16, reversed = true, maxDistance = 120, strength = 0.42 } = {}) {
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uProj: { value: new THREE.Matrix4() },
      uInvProj: { value: new THREE.Matrix4() },
      uReversedDepth: { value: reversed ? 1.0 : 0.0 },
      uMaxDistance: { value: maxDistance },
      uStrength: { value: strength },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uRain: { value: 0.0 },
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
      uniform mat4 uProj;
      uniform mat4 uInvProj;
      uniform float uReversedDepth;
      uniform float uMaxDistance;
      uniform float uStrength;
      uniform vec2 uResolution;
      uniform float uRain;
      varying vec2 vUv;

      vec3 viewPosFromDepth(vec2 uv, float rawDepth) {
        float ndcZ = uReversedDepth > 0.5 ? rawDepth : rawDepth * 2.0 - 1.0;
        vec4 clip = vec4(uv * 2.0 - 1.0, ndcZ, 1.0);
        vec4 vp = uInvProj * clip;
        return vp.xyz / max(vp.w, 1e-5);
      }

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        float d = texture2D(tDepth, vUv).r;
        bool isSky = uReversedDepth > 0.5 ? (d <= 1e-6) : (d >= 0.99995);
        if (isSky || uStrength <= 0.001) {
          gl_FragColor = base;
          return;
        }

        vec3 p = viewPosFromDepth(vUv, d);
        if (-p.z > uMaxDistance) {
          gl_FragColor = base;
          return;
        }

        // Reconstruct view-space normal from depth derivatives (guard against degenerate zero cross products -> NaN in bloom).
        vec2 texel = 1.0 / max(uResolution, vec2(1.0));
        vec3 px = viewPosFromDepth(vUv + vec2(texel.x, 0.0), texture2D(tDepth, vUv + vec2(texel.x, 0.0)).r) - p;
        vec3 py = viewPosFromDepth(vUv + vec2(0.0, texel.y), texture2D(tDepth, vUv + vec2(0.0, texel.y)).r) - p;
        vec3 nRaw = cross(px, py);
        float nLen = length(nRaw);
        if (!(nLen > 1e-6)) {
          gl_FragColor = base;
          return;
        }
        vec3 n = nRaw / nLen;
        if (dot(n, -p) < 0.0) n = -n;

        // Concentrate SSR on horizontal wet/glossy surfaces (rails, platforms, water, puddles) & grazing view angles.
        float glossMask = smoothstep(0.55, 0.92, abs(n.y)) * mix(0.65, 1.0, uRain);
        float pLen = length(p);
        if (!(pLen > 1e-5)) {
          gl_FragColor = base;
          return;
        }
        vec3 vDir = p / pLen;
        float fresnel = pow(max(1.0 - clamp(dot(-vDir, n), 0.0, 1.0), 1e-4), 3.0);
        float weight = glossMask * fresnel * uStrength;
        if (!(weight >= 0.01)) {
          gl_FragColor = base;
          return;
        }

        vec3 refl = reflect(vDir, n);
        float stepLen = clamp((-p.z) * 0.06, 0.6, 5.5);
        vec3 hitColor = base.rgb;
        float hitAlpha = 0.0;

        for (int i = 1; i <= ${Math.max(8, Math.min(32, steps))}; i++) {
          vec3 sp = p + refl * (float(i) * stepLen);
          vec4 clip = uProj * vec4(sp, 1.0);
          vec2 suv = clip.xy / max(clip.w, 1e-5) * 0.5 + 0.5;
          if (suv.x <= 0.01 || suv.x >= 0.99 || suv.y <= 0.01 || suv.y >= 0.99) break;
          float sd = texture2D(tDepth, suv).r;
          vec3 sceneP = viewPosFromDepth(suv, sd);
          float dz = sp.z - sceneP.z;
          if (dz <= 0.0 && dz > -stepLen * 2.5) {
            vec2 edge = smoothstep(vec2(0.0), vec2(0.12), suv) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - suv);
            hitColor = texture2D(tDiffuse, suv).rgb;
            hitAlpha = edge.x * edge.y * (1.0 - float(i) / ${Math.max(8, Math.min(32, steps))}.0);
            break;
          }
        }

        gl_FragColor = vec4(mix(base.rgb, hitColor, clamp(weight * hitAlpha, 0.0, 0.65)), base.a);
      }`,
  });

  const quad = new FullScreenQuad(mat);
  let camera = null;
  let depthTexture = null;

  class SsrPass extends Pass {
    constructor() {
      super();
      this.needsSwap = true;
    }
    setCamera(cam) {
      camera = cam;
    }
    setDepthTexture(tex) {
      depthTexture = tex;
    }
    setRain(rain) {
      mat.uniforms.uRain.value = rain;
    }
    setReversedDepth(rev) {
      mat.uniforms.uReversedDepth.value = rev ? 1.0 : 0.0;
    }
    setSize(w, h) {
      mat.uniforms.uResolution.value.set(Math.max(1, w), Math.max(1, h));
    }
    render(renderer, writeBuffer, readBuffer) {
      mat.uniforms.tDiffuse.value = readBuffer.texture;
      mat.uniforms.tDepth.value = depthTexture ?? readBuffer.depthTexture;
      if (camera) {
        mat.uniforms.uProj.value.copy(camera.projectionMatrix);
        mat.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
      }
      if (!mat.uniforms.tDepth.value) {
        if (this.renderToScreen) {
          renderer.setRenderTarget(null);
        } else {
          renderer.setRenderTarget(writeBuffer);
        }
        quad.render(renderer);
        return;
      }
      if (this.renderToScreen) {
        renderer.setRenderTarget(null);
      } else {
        renderer.setRenderTarget(writeBuffer);
      }
      quad.render(renderer);
    }
    dispose() {
      quad.dispose();
      mat.dispose();
    }
  }

  return new SsrPass();
}
