// When is a freshly built route world ready to be shown? (pure: no Three.js / React; +test)
//
// A route switch rebuilds the whole world, then models finish downloading, get parsed and warmed
// (Train.jsx, Station.jsx) for a moment afterwards. Revealing the scene on a fixed timer showed
// those hitches as a stutter. Instead the loading cover stays until no model load is in flight AND
// a run of frames has been smooth, or a time cap passes (a slow GPU or a stalled download must
// never keep the player waiting for ever).

/** frames: smooth frames in a row needed; smoothS: longest frame that still counts as smooth; capS: give up waiting after this. */
export const SETTLE = { frames: 15, smoothS: 0.05, capS: 5 };

let pending = 0;

/**
 * Count a model load (download + parse + warm-up + hand-over) as in flight until `promise`
 * settles, whether it resolves or rejects. Returns `promise` unchanged.
 */
export function trackLoad(promise) {
  pending++;
  const done = () => {
    pending--;
  };
  promise.then(done, done);
  return promise;
}

/** Model loads still in flight. */
export function pendingLoads() {
  return pending;
}

export function createSettle() {
  return { since: 0, smooth: 0, done: false };
}

/**
 * Feed one frame (its length in seconds, and the loads still in flight). Returns true exactly
 * once: on the frame the world counts as settled.
 */
export function settleStep(st, delta, loadsInFlight, cfg = SETTLE) {
  if (st.done) return false;
  st.since += delta;
  st.smooth = delta < cfg.smoothS && loadsInFlight === 0 ? st.smooth + 1 : 0;
  if (st.smooth >= cfg.frames || st.since >= cfg.capS) {
    st.done = true;
    return true;
  }
  return false;
}
