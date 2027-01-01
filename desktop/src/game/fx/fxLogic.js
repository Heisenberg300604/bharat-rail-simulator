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
export function wheelSparkRate({
  speedMps = 0,
  emergency = false,
  brakeHandle = 0,
  throttle = 0,
  teActual = 0,
  maxTe = 322,
  grade = 0,
  wheelSlip = false,
} = {}) {
  if (speedMps < 1.5) return 0;

  // Grade sensitivity: positive = uphill (incline), negative = downhill (decline)
  const uphill = Math.max(0, Math.min(1, (grade - 0.004) / 0.018));
  const downhill = Math.max(0, Math.min(1, (-grade - 0.004) / 0.018));

  // Braking sparks: heavy/emergency braking (>= 10 m/s flat, or >= 5 m/s on a steep decline)
  let brakeSeverity = 0;
  if (emergency && (speedMps >= 10 || (downhill > 0.25 && speedMps >= 5))) {
    brakeSeverity = 1.0;
  } else if (speedMps >= 10 || (downhill > 0.25 && speedMps >= 5)) {
    const brakeThreshold = 0.72 - downhill * 0.24; // 0.72 flat, down to 0.48 on steep decline
    if (brakeHandle >= brakeThreshold) {
      const t = (brakeHandle - brakeThreshold) / Math.max(0.15, 1.0 - brakeThreshold);
      brakeSeverity = Math.min(1, t * (0.75 + 0.45 * t) * (1 + downhill * 0.55));
    }
  }

  // Hard acceleration / wheel-slip sparks:
  //   - Flat track: only during extreme launch / wheel slip (not normal cruising or mid-speed full throttle)
  //   - Incline: smoothly lowers threshold & ramps up with steepness
  let accelSeverity = 0;
  const teRatio = maxTe > 1 ? Math.min(1.1, Math.abs(teActual) / maxTe) : 0;
  const drive = Math.max(throttle, teRatio);
  if (wheelSlip) {
    accelSeverity = 0.9;
  } else if (brakeHandle < 0.12) {
    if (uphill > 0.01) {
      const accelThreshold = 0.92 - uphill * 0.24; // 0.92 mild incline -> 0.68 steep ghat
      if (drive >= accelThreshold) {
        const t = Math.min(1, (drive - accelThreshold) / Math.max(0.12, 1.0 - accelThreshold));
        accelSeverity = Math.min(1, t * t * (0.45 + uphill * 0.85));
      }
    } else if (drive >= 0.97 && speedMps < 14) {
      // Brief intense launch wheel-slip burst only near standstill on flat track
      const launchFade = 1 - speedMps / 14;
      accelSeverity = Math.min(0.65, launchFade * launchFade * 0.75);
    }
  }

  const severity = Math.max(brakeSeverity, accelSeverity);
  if (severity <= 0.02) return 0;

  const speedFactor = Math.min(1, speedMps / 32);
  if (brakeSeverity > 0 && speedMps >= 10) {
    return 10 + severity * speedFactor * 48;
  }
  return 6 + severity * (0.35 + speedFactor * 0.65) * 34;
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
