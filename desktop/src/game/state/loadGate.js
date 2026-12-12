// When the game may start downloading 3D models (CDN budget: see CLAUDE.md §5).
// Every model fetch waits for `whenLoadAllowed()` (loadGlbModel.js):
//  - dev server: at once (nothing changes while developing);
//  - a tab nobody is looking at (background tab, browser prerender): once it becomes visible;
//  - a visitor that looks automated (crawler, Lighthouse, headless browser): only after the
//    first real (trusted) input. A real person with an unusual user agent is never locked out:
//    their first touch, click, key or mouse move opens the gate; until then they see the
//    procedural stand-ins that are drawn anyway while a model loads.
// A normal visible visitor is let through immediately: no delay for real players.
// Plain JS, no DOM access at import time, so it imports cleanly under node.

const BOT_UA =
  /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|ptst|gtmetrix|pingdom|screenshot|prerender|phantom|puppeteer|playwright|selenium/i;

/**
 * Does this visitor look automated? Pure (tested).
 * Note: "CUBOT" (a phone brand) contains "bot": such phones wait for their first touch,
 * which every player makes anyway.
 * @param {{ webdriver?: boolean, userAgent?: string }} nav
 */
export function looksAutomated({ webdriver, userAgent } = {}) {
  return webdriver === true || BOT_UA.test(userAgent ?? '');
}

const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'];

function waitVisible(doc) {
  return new Promise((resolve) => {
    if (doc.visibilityState !== 'hidden' && doc.visibilityState !== 'prerender') return resolve();
    const on = () => {
      if (doc.visibilityState === 'hidden' || doc.visibilityState === 'prerender') return;
      doc.removeEventListener('visibilitychange', on);
      resolve();
    };
    doc.addEventListener('visibilitychange', on);
  });
}

function waitTrustedInput(target) {
  return new Promise((resolve) => {
    const opts = { capture: true, passive: true };
    const on = (e) => {
      if (!e.isTrusted) return;
      for (const t of INPUT_EVENTS) target.removeEventListener(t, on, opts);
      resolve();
    };
    for (const t of INPUT_EVENTS) target.addEventListener(t, on, opts);
  });
}

let gate = null;

/** Resolves once models may be downloaded; one shared promise that stays resolved. */
export function whenLoadAllowed() {
  if (gate) return gate;
  const dev = !!import.meta.env?.DEV;
  if (dev || typeof document === 'undefined' || typeof window === 'undefined') {
    gate = Promise.resolve();
  } else {
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    gate = waitVisible(document).then(() => (looksAutomated(nav) ? waitTrustedInput(window) : undefined));
  }
  return gate;
}
