// The engine of a diesel loco: speed, load, turbocharger and smoke, for the sound and the exhaust (no effect on traction).
// Sourced: 16 cylinders, four-stroke, 1,050 rpm at 3,300 hp (Fairbanks Morse ALCO 251 ratings table).
// Game assumptions: idle speed, even steps between the notches, how fast the engine and the turbo follow, how much it smokes.
export const DIESEL = {
  cylinders: 16,
  idleRpm: 400,
  fullRpm: 1050,
  notches: 8,
  upRpmPerS: 60,
  downRpmPerS: 75,
};

/** Throttle notch for a lever position: 0 = idle, 1…8. */
export function notchOf(lever) {
  return lever > 0.01 ? Math.min(DIESEL.notches, Math.ceil(lever * DIESEL.notches - 1e-6)) : 0;
}

export function createDiesel() {
  return { notch: 0, rpm: DIESEL.idleRpm, load: 0, turbo: 0, smoke: 0.1 };
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** lever 0…1; `cut` = traction interlock open (engine drops to idle); `inGear` = reverser not in neutral. Mutates `d`. */
export function stepDiesel(d, { lever, cut = false, inGear = true }, dt) {
  d.notch = cut ? 0 : notchOf(lever);
  const f = d.notch / DIESEL.notches;
  const target = DIESEL.idleRpm + (DIESEL.fullRpm - DIESEL.idleRpm) * f;
  d.rpm += Math.max(-DIESEL.downRpmPerS * dt, Math.min(DIESEL.upRpmPerS * dt, target - d.rpm));
  const loadTo = inGear ? f : 0;
  d.load += (loadTo - d.load) * (1 - Math.exp(-dt / (loadTo > d.load ? 1.2 : 0.5)));
  // the exhaust drives the turbo, so it always lags behind the load: until it catches up there is too little air = black smoke
  d.turbo += (d.load - d.turbo) * (1 - Math.exp(-dt / (d.load > d.turbo ? 4.5 : 3)));
  d.smoke = clamp01(0.1 + 0.22 * d.load + 1.7 * Math.max(0, d.load - d.turbo));
  return d;
}
