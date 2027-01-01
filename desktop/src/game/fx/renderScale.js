// Zero-reallocation render scale helper for EffectComposer + sceneRt.
// Allocate targets once at maxDpr on mount/resize, then scale viewport & scissor rect.

export function applyRenderScale(renderer, sceneRt, postFxUniforms, baseW, baseH, scale) {
  const vw = Math.max(1, Math.floor(baseW * scale));
  const vh = Math.max(1, Math.floor(baseH * scale));

  renderer.setRenderTarget(sceneRt);
  renderer.setViewport(0, 0, vw, vh);
  renderer.setScissor(0, 0, vw, vh);
  renderer.setScissorTest(true);

  if (postFxUniforms?.uUvScale?.value) {
    postFxUniforms.uUvScale.value.set(vw / baseW, vh / baseH);
  }
  return { vw, vh };
}

export function resetRenderScissor(renderer) {
  renderer.setScissorTest(false);
}
