// Pure preset & capability gating helpers for post-FX, smoke, reflections, and motion blur.
// Zero Three.js/React/DOM imports so `node --test` verifies every tier directly.

export function hasMrtSupport(caps = {}) {
  return Boolean(caps.isWebGL2 && (caps.maxColorAttachments ?? 0) >= 2);
}

export function shouldEnableSsr(quality = {}, settings = {}, caps = {}) {
  const mode = quality?.ssr ?? 'off';
  if (mode === 'off') return false;
  if (mode === 'optin' && settings?.ssr !== 'on') return false;
  if (caps.reversedDepth === false && settings?.ssr !== 'on') return false;
  return Boolean(caps.hasFloatDepth || caps.hasHalfFloat);
}

export function shouldEnableHeatHaze(quality = {}, settings = {}) {
  const mode = quality?.heatHaze ?? 'off';
  if (mode === 'off') return false;
  if (settings?.heatHaze === 'off') return false;
  if (mode === 'optin' && settings?.heatHaze !== 'on') return false;
  return true;
}

export function motionBlurTapsFor(quality = {}, settings = {}) {
  const pref = settings?.motionBlur ?? (quality?.motionBlur === 'on' ? 'medium' : 'off');
  if (pref === 'off' || quality?.motionBlur === 'off') return 0;
  const maxTaps = quality?.motionBlurTaps ?? 0;
  if (maxTaps <= 0) return 0;
  if (pref === 'low') return Math.min(4, maxTaps);
  if (pref === 'high') return maxTaps;
  return Math.min(8, maxTaps);
}

export function motionBlurStrengthFor(pref) {
  if (pref === 'low') return 0.35;
  if (pref === 'medium') return 0.65;
  if (pref === 'high') return 1.0;
  return 0;
}

export function smokeModeFor(quality = {}, settings = {}) {
  if (settings?.volumetricSmoke === 'off') return 'off';
  return quality?.volumetricSmoke ?? 'off';
}

export function smokeEmissionRate({ throttle = 0, speedMps = 0, isDiesel = false } = {}) {
  if (!isDiesel) return 0;
  const load = Math.max(0.08, Math.min(1, throttle));
  const speedBoost = Math.min(0.6, Math.max(0, speedMps) / 30);
  return 4 + load * 26 + speedBoost * 8;
}

export function heatHazeStrengthFor({ isSummerMidday = false, isDiesel = false, brakeHeat = 0, rain = 0 } = {}) {
  if (rain > 0.35) return 0;
  let strength = 0;
  if (isSummerMidday) strength += 0.55;
  if (isDiesel) strength += 0.35;
  strength += Math.max(0, Math.min(1, brakeHeat)) * 0.4;
  return Math.min(1.0, strength);
}

export function isElectricLoco(locoId) {
  return Boolean(locoId && locoId !== 'wdm3d');
}

/**
 * Pantograph-to-OHE arc probability per second (0 = no arc).
 * Boosts sharply during rain/monsoon, fog, high speed + traction load, and neutral sections.
 */
export function pantographArcChance({
  isElectric = false,
  speedMps = 0,
  teAbs = 0,
  rain = 0,
  fog = 0,
  inNeutralSection = false,
} = {}) {
  if (!isElectric || speedMps < 3) return 0;
  if (inNeutralSection) return 14;
  const speedFactor = Math.min(1, Math.max(0, (speedMps - 4) / 30));
  const loadFactor = Math.min(1, Math.max(0, teAbs) / 220);
  const weatherBoost = 1 + rain * 4.5 + fog * 1.4;
  return (0.18 + speedFactor * 0.85 + loadFactor * 0.75) * weatherBoost;
}

/** Heavy braking wheel-rail spark emission rate (particles/sec). */
export function wheelSparkRate({ speedMps = 0, emergency = false, brakeHandle = 0 } = {}) {
  if (speedMps < 10) return 0;
  if (!emergency && brakeHandle < 0.72) return 0;
  const severity = emergency ? 1.0 : (brakeHandle - 0.72) / 0.28;
  const speedFactor = Math.min(1, speedMps / 32);
  return 10 + severity * speedFactor * 42;
}

/**
 * Normalised bogie air-brake exhaust/mist intensity [0..1] while releasing A9 (X)
 * or while brake cylinders are actively venting down.
 */
export function brakeReleaseSmokeIntensity({ brakeReleasing = false, bc = 0, prevBc = bc, bp = 5, dt = 0.016 } = {}) {
  const dropRate = dt > 1e-4 ? Math.max(0, prevBc - bc) / dt : 0;
  const hasPressure = bc > 0.04 || bp < 4.94;
  if (!hasPressure && dropRate < 0.05) return 0;
  if (!brakeReleasing && dropRate < 0.08) return 0;
  const pressureFactor = Math.max(0, Math.min(1, Math.max(bc / 2.2, (5.0 - bp) / 1.4)));
  const ventFactor = Math.min(1, dropRate / 0.75);
  return Math.min(1, Math.max(brakeReleasing ? 0.35 * pressureFactor : 0, ventFactor * 0.85 + pressureFactor * 0.35));
}
