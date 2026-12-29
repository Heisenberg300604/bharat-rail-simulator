// F3 performance overlay, available in release builds (plan 0.1).
// - PerfProbe lives INSIDE <Canvas>: one useFrame at priority 0 that writes frame
//   times into a ring buffer and copies gl.info counters into `perfStore`. No React
//   state is touched per frame.
// - PerfOverlay is the DOM panel OUTSIDE the Canvas. While it is open, a 500 ms timer
//   writes the text into a <pre> through its ref (textContent), so nothing re-renders.
import { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { game } from './state/gameStore.js';

const RING = 600; // frames kept for the average and the 1 % low (10 s at 60 FPS)
// Frames longer than this are idle gaps (paused, hidden tab, debugger), not slow frames.
const IDLE_S = 0.25;

/** Plain mutable record shared by the probe (Canvas) and the panel (DOM). */
export const perfStore = {
  ring: new Float32Array(RING), // frame durations, ms
  head: 0,
  count: 0,
  calls: 0,
  tris: 0,
  geos: 0,
  texs: 0,
  dpr: 1,
  renderer: '',
};

function rendererName(gl) {
  try {
    const ctx = gl.getContext();
    const ext = ctx.getExtension('WEBGL_debug_renderer_info');
    return String(ctx.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : ctx.RENDERER));
  } catch {
    return 'unknown';
  }
}

/** Inside <Canvas>. Renders nothing. */
export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    // Draw calls are summed over the whole frame (post-processing adds passes), so the
    // counters are reset by the probe, not by each render call. Read at priority 0,
    // before this frame's draws, so they hold the previous frame's totals.
    const info = gl.info;
    const prevAuto = info?.autoReset;
    if (info) info.autoReset = false;
    perfStore.renderer = rendererName(gl);
    return () => {
      if (info && prevAuto !== undefined) info.autoReset = prevAuto;
    };
  }, [gl]);
  useFrame((state, delta) => {
    const s = perfStore;
    if (delta <= IDLE_S) {
      s.ring[s.head] = delta * 1000;
      s.head = (s.head + 1) % RING;
      if (s.count < RING) s.count++;
    }
    const info = state.gl.info;
    s.calls = info?.render?.calls ?? 0;
    s.tris = info?.render?.triangles ?? 0;
    s.geos = info?.memory?.geometries ?? 0;
    s.texs = info?.memory?.textures ?? 0;
    s.dpr = state.gl.getPixelRatio?.() ?? 1;
    info?.reset?.();
  }, 0);
  return null;
}

/** Numbers for the panel, computed from the ring buffer (called every 500 ms, never per frame). */
function snapshot() {
  const s = perfStore;
  const n = s.count;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += s.ring[i];
  const avg = n ? sum / n : 0;
  const sorted = s.ring.slice(0, n).sort();
  const p99 = n ? sorted[Math.min(n - 1, Math.floor(n * 0.99))] : 0;
  const heap = performance.memory?.usedJSHeapSize;
  return {
    fps: avg ? 1000 / avg : 0,
    avgMs: avg,
    lowMs: p99,
    lowFps: p99 ? 1000 / p99 : 0,
    heapMb: heap ? heap / 1048576 : null,
    calls: s.calls,
    tris: s.tris,
    geos: s.geos,
    texs: s.texs,
    dpr: s.dpr,
    preset: game.settings?.quality ?? '?',
    renderer: s.renderer || '?',
    frames: n,
  };
}

function formatStats() {
  const v = snapshot();
  return [
    `FPS ${v.fps.toFixed(1)}   frame ${v.avgMs.toFixed(1)} ms avg   1% low ${v.lowMs.toFixed(1)} ms (${v.lowFps.toFixed(0)} fps)`,
    `JS heap ${v.heapMb == null ? 'n/a' : v.heapMb.toFixed(0) + ' MB'}`,
    `Draw calls ${v.calls}   triangles ${v.tris.toLocaleString('en-US')}`,
    `Geometries ${v.geos}   textures ${v.texs}`,
    `Preset ${v.preset}   DPR ${v.dpr.toFixed(2)}   Backend WebGL2`,
    `Renderer ${v.renderer}`,
    `Frames sampled ${v.frames} of ${RING}`,
  ].join('\n');
}

const panelStyle = {
  position: 'fixed',
  top: 8,
  left: 8,
  zIndex: 9999,
  maxWidth: 'calc(100vw - 16px)',
  padding: '8px 10px',
  borderRadius: 6,
  background: 'rgba(0, 0, 0, 0.78)',
  color: '#e8f0e8',
  font: '12px/1.45 Consolas, "Courier New", monospace',
  pointerEvents: 'auto',
};

/** DOM panel outside <Canvas>. Hidden until F3. */
export default function PerfOverlay() {
  const [open, setOpen] = useState(false);
  const text = useRef(null);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'F3') return;
      e.preventDefault(); // F3 is the browser's find-next otherwise
      if (!e.repeat) setOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const update = () => {
      if (text.current) text.current.textContent = formatStats();
    };
    update();
    const id = setInterval(update, 500);
    return () => clearInterval(id);
  }, [open]);

  if (!open) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formatStats());
      setCopied('Copied');
    } catch {
      setCopied('Copy failed');
    }
    setTimeout(() => setCopied(''), 1500);
  };

  return (
    <div style={panelStyle} role="status" aria-label="Performance stats">
      <pre ref={text} style={{ margin: 0, whiteSpace: 'pre' }} />
      <button type="button" onClick={copy} style={{ marginTop: 6, font: 'inherit', cursor: 'pointer' }}>
        Copy stats
      </button>
      {copied && <span style={{ marginLeft: 8 }}>{copied}</span>}
    </div>
  );
}
