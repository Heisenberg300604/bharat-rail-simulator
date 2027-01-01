// Lightweight onBeforeCompile wind sway hook for instanced cluster trees and corridor grass.
// Keeps per-frame CPU matrix updates at zero.

export function applyTreeWindHook(material, sharedTimeUniform) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float windPhase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
        #else
          float windPhase = 0.0;
        #endif
        float heightWeight = clamp(position.y * 0.15, 0.0, 1.0);
        heightWeight *= heightWeight;
        transformed.x += sin(uTime * 1.1 + windPhase + position.y * 0.4) * 0.18 * heightWeight;
        transformed.z += cos(uTime * 0.85 + windPhase * 1.3) * 0.10 * heightWeight;`
      );
  };
  return material;
}

export const CORRIDOR_GRASS_VERTEX_SHADER = /* glsl */ `
  attribute vec4 aOffsetScale;
  attribute float aWindPhase;

  uniform float uTime;
  uniform sampler2D uHeightmap;
  uniform float uCellSize;
  uniform float uHeightScale;
  uniform float uFadeStart;
  uniform float uFadeEnd;

  varying vec2 vUv;
  varying float vTipMask;

  void main() {
    vUv = uv;
    float c = cos(aOffsetScale.w);
    float s = sin(aOffsetScale.w);
    vec2 bladeXZ = mat2(c, -s, s, c) * (position.xz * aOffsetScale.z);

    vec3 worldPos = vec3(aOffsetScale.x + bladeXZ.x, position.y * aOffsetScale.z, aOffsetScale.y + bladeXZ.y);
    vec2 hUv = (worldPos.xz / uCellSize) + 0.5;
    worldPos.y += texture(uHeightmap, hUv).r * uHeightScale;

    float camDist = length(cameraPosition - worldPos);
    float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, camDist);

    float bend = uv.y * uv.y;
    float gust = sin(uTime * 1.8 + aWindPhase + worldPos.x * 0.25 + worldPos.z * 0.18);
    worldPos.x += gust * 0.12 * bend;
    worldPos.z += cos(uTime * 1.3 + aWindPhase) * 0.06 * bend;
    worldPos.y = mix(worldPos.y - 0.15, worldPos.y, fade);

    vTipMask = uv.y * fade;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;
