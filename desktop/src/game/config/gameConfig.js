// Central place for tunable numbers. Change values here, not inside components.
// All distances are metres, speeds m/s unless the name says Kmh, times seconds.

export const KMH_PER_MPS = 3.6;

// ---------------------------------------------------------------------------
// Route data lives in src/game/routes/ (one file per route). These are LIVE
// re-exports of the active route: they change when the player picks another
// route, and every importer sees the new values (ES-module live bindings).
// ---------------------------------------------------------------------------
export { ROUTE, ROUTE_SEGMENTS, STATIONS, JOURNEY, SPEED_LIMITS, AI_TRAINS, EXTRA_TRAFFIC, PARKED_TRAINS, ROAD, LEVEL_CROSSINGS, SIGNALS, BRIDGES, TUNNELS, DOUBLE_LINE } from '../routes/activeRoute.js';
export { DOWN_LINE_OFFSET } from '../routes/stationLayouts.js';
export { YARD_TRANSITION } from '../routes/buildRoute.js';
import ndlsGzb from '../routes/ndls-gzb.js';
/** The original LC-42 on the Delhi route (kept for the unit tests). */
export const LEVEL_CROSSING = { ...ndlsGzb.levelCrossings[1], farLateral: -150 };

// ---------------------------------------------------------------------------
// Train physics — based on published Indian Railways / RDSO figures
// (WAP-7 + LHB rake). Values are approximate; see docs/SIMULATION.md.
// Units: kN, tonnes, m/s, kg/cm² (brake pressures), seconds.
// ---------------------------------------------------------------------------
export const TRAIN = {
  loco: { massT: 123, rotFactor: 1.15, axles: 6 },
  coach: { massT: 50, rotFactor: 1.04 }, // LHB AC 3-tier tare ≈45 t + passengers
  // Traction: TE(v) = lever × min(322 kN, power / v)
  startingTE_kN: 322,
  power_kW: 4500,
  teRamp_kNps: 50, // how fast actual effort follows the lever
  leverRate: 0.45, // TE/BE lever travel per second while W/S held
  // Regenerative (electric) braking on the same lever, fading below 10 km/h
  regenMax_kN: 260,
  regenFadeBelowKmh: 10,
  // RDSO resistance (kgf per tonne, V in km/h)
  coachRes: [0.6855, 0.02112, 0.000082],
  locoRes: [0.647 + 13.17 / 20.5, 0.00933, 0.057 / (20.5 * 6)],
  startResCoach_kgpt: 4,
  startResLoco_kgpt: 6,
  curveRes_kgpt_R: 700, // curve resistance = 700 / radius(m) kgf/t
  // A9 automatic air brake (brake pipe BP, brake cylinder BC, kg/cm²)
  bpNormal: 5.0,
  bpMinReduction: 4.4,
  bpFullService: 3.4,
  bpChargeRate: 1.5,
  bpServiceRate: 0.7,
  bpEmergencyRate: 8,
  bpAlarmVentRate: 0.5, // kg/cm²/s through an alarm-chain vent valve (game assumption: slower than an emergency application)
  bcServiceMax: 3.0,
  bcEmergencyMax: 3.8,
  bcPerBpDrop: 2.14, // BC ≈ 2.14 × (5.0 − BP − 0.1)
  signalTau: 0.7, // brake signal propagation down the train (s)
  bcApplyTau: 1.5,
  bcReleaseTau: 5,
  decelAtEmergency: 0.7, // m/s² on level track at full emergency BC
  brakeHandleRate: 0.55, // A9 handle travel per second while Space/X held
  tractionCutBp: 4.75, // traction interlock: no power while BP below this
  // Limits
  sectionalSpeedKmh: 110,
  designMaxKmh: 140,
  locoMaxKmh: 140, // traction cuts off above the loco's maximum service speed
  directionChangeMaxSpeed: 0.1,
  stopSnapSpeed: 0.03,
};

// Locomotives the player can drive. Both are Indian three-phase electric
// locos built by CLW on the same body (21 m, 123 t, Co-Co); they differ in
// gearing: the WAP-7 is geared for 140 km/h passenger work, the WAG-9 for
// heavy freight (much more pulling force, but only 100 km/h).
// `physics` overrides values in TRAIN.
// `lamps`: where the lamps are on the loco's GLB (vehicle frame [x forward, y above rail, z right], metres,
// measured on the model, 5 cm in front of the lens). head = headlight; markers = white marker lamps;
// tails = the red ones, lit on a parked loco or a rear driving car. Which housing is which follows photos
// (docs/ASSET_CREDITS.md "Loco lamp positions"): WAP-7/WAG-9 carry the twin-beam headlight at waist height,
// the box on their cab roof is NOT the headlight; WAP-4/WCAM-1 carry it on the roof. A GLB without `lamps`
// gets a guess (measureLampAnchors).
export const LOCOMOTIVES = {
  wap7: {
    label: 'WAP-7 · passenger',
    model: 'wap7.glb',
    lamps: {
      head: [9.93, 2.29, 0],
      markers: [[9.92, 2.16, 1.01], [9.92, 2.16, -1.01]],
      tails: [[9.92, 2.33, 1.01], [9.92, 2.33, -1.01]],
    },
    horn: null, // default horn id from assets/audio/horns/horns.json
    couplerReach: 0.384, // model is 21.33 m against its 20.56 m slot: buffers/couplers reach this far past each end
    physics: {},
  },
  wag9: {
    label: 'WAG-9 · freight',
    model: 'wag9.glb',
    lamps: {
      head: [9.93, 2.29, 0],
      markers: [[9.92, 2.16, 1.01], [9.92, 2.16, -1.01]],
      tails: [[9.92, 2.33, 1.01], [9.92, 2.33, -1.01]],
    },
    horn: null,
    couplerReach: 0.384,
    physics: { startingTE_kN: 460, power_kW: 4350, regenMax_kN: 260, locoMaxKmh: 100, teRamp_kNps: 70 },
  },
  // Wave 3 fleet. Figures from the IRFCA electric-loco FAQ and Wikipedia (see
  // docs/ASSET_CREDITS.md). `standIn`: no licensed model in the repo yet, so
  // the pickers hide them unless the player ticks "show stand-in locos", which
  // drives them with the procedural body in their livery. When the GLB is added
  // to assets/models/locomotive/, remove `standIn` (the game no longer
  // probes for the file with a HEAD request).
  wap5: {
    label: 'WAP-5 · 160 km/h',
    model: 'wap5.glb',
    standIn: true, // hidden from the pickers (unless the player opts in); remove when wap5.glb is added
    livery: 'wap5',
    horn: null,
    // Bo-Bo, 78 t, 258 kN starting TE, 4,474 kW, 160 km/h, regen 160 kN
    physics: { loco: { massT: 78, rotFactor: 1.15, axles: 4 }, startingTE_kN: 258, power_kW: 4474, regenMax_kN: 160, locoMaxKmh: 160, teRamp_kNps: 45 },
  },
  wap4: {
    label: 'WAP-4 · classic DC, no regen',
    model: 'wap4.glb', // "WAP-4 | Indian Electric Engine Locomotive" by Prabhu Ram (virtualmakes), CC BY 4.0
    lamps: {
      head: [8.17, 3.72, 0],
      markers: [[8.95, 2.08, 0.84], [8.93, 2.08, -0.89]],
      tails: [[8.95, 2.21, 0.84], [8.93, 2.21, -0.89]],
    },
    livery: 'wap4',
    length: 18.75, // model scaled to the real 18,794 mm over buffers
    ownRunningGear: true, // the model has its own bogies and wheels
    horn: null,
    // Co-Co, 112.8 t, 302 kN starting TE, 3,766 kW, 140 km/h, no regenerative braking
    physics: { loco: { massT: 112.8, rotFactor: 1.15, axles: 6 }, startingTE_kN: 302, power_kW: 3766, regenMax_kN: 0, locoMaxKmh: 140, teRamp_kNps: 35 },
  },
  // Heritage dual-current loco (1500 V DC / 25 kV AC, CLW 1973–79, withdrawn 2015),
  // driven here in AC mode. Figures: Wikipedia "Indian locomotive class WCAM-1".
  wcam1: {
    label: 'WCAM-1 · heritage dual-current (AC mode)',
    model: 'wcam1.glb', // "WAM-4 | Indian Electric Engine Locomotive" (actually a WCAM-1) by Prabhu Ram (virtualmakes), CC BY 4.0
    lamps: {
      head: [8.59, 3.85, 0],
      markers: [[8.71, 1.7, 0.88], [8.71, 1.7, -0.86]],
      tails: [[8.73, 1.82, 0.88], [8.73, 1.82, -0.86]],
    },
    length: 18.28, // the artist's model is short for its width: scaled to the real width (3.055 m), so ~18.3 m vs 20.95 m over couplers
    ownRunningGear: true,
    horn: null,
    // Co-Co, 112.8 t; AC: 331.9 kN starting TE, 2,714 kW continuous, 120 km/h; no dynamic brakes
    physics: { loco: { massT: 112.8, rotFactor: 1.15, axles: 6 }, startingTE_kN: 331.9, power_kW: 2714, regenMax_kN: 0, locoMaxKmh: 120, teRamp_kNps: 35 },
  },
  // ALCO-design diesel (BLW, 2003–2016). Model: the owner's friend (RailGameAssets pack), repainted for this
  // game: fleet number 11926 and shed name "भारत" are fictional (see ASSET_CREDITS). Figures: Wikipedia
  // "Indian locomotive class WDM-3D" (117 t, 378.6 kN starting TE at 33 % adhesion, 120 km/h), indiarailinfo
  // WDM-3D data sheet (3,300 hp, 18,650 mm over buffers). Game assumptions: power_kW is the 3,300 hp
  // engine rating (2,460 kW), not power at the rail; dynamic braking is left out (no sourced figure).
  // Diesel engine sounds are not modelled yet: it uses the shared loco sounds.
  wdm3d: {
    label: 'WDM-3D · diesel (ALCO)',
    model: 'wdm3d.glb', // owner's friend's model, repainted (incoming-models/wdm3d/)
    lamps: { head: [8.61, 3.84, 0], markers: [], tails: [] }, // the model has no marker lamp housings
    isNew: true, // "NEW" tag in the pickers; remove when it is no longer new
    livery: 'wdm3d',
    length: 18.65, // model scaled to the real 18,650 mm over buffers
    ownRunningGear: true, // the model has its own bogies and wheels
    sound: 'diesel', // ALCO engine sound & smoke (simulation/dieselEngine.js)
    exhaust: [-3.07, 4.32, 0], // top of the model's exhaust stack (vehicle frame)
    horn: null,
    // Co-Co, 117 t, 378.6 kN starting TE, 3,300 hp, 120 km/h, no dynamic brake modelled
    physics: { loco: { massT: 117, rotFactor: 1.15, axles: 6 }, startingTE_kN: 378.6, power_kW: 2460, regenMax_kN: 0, locoMaxKmh: 120, teRamp_kNps: 30 },
  },
  // Vande Bharat (Train 18) chair-car trainset, 8 cars (VB 2.0 "mini"): an EMU, no locomotive. The game
  // draws it as this "loco" (the driving trailer car, vb-cab.glb) + the `vandeBharat` consist of chair cars
  // (vb-mid.glb) + a second driving car at the rear, turned round (`rearCab` in CONSISTS). Choosing it
  // also chooses its own cars (pairTrain). Sources: docs/train-research/vande-bharat-spec.md.
  vb: {
    label: 'Vande Bharat · 8-car trainset',
    model: 'vb-cab.glb', // original model made for this project (ASSET_CREDITS)
    lamps: {
      head: [9.85, 3.88, 0], // twin lamps above the windscreen (heights after treadDrop)
      markers: [[11.14, 2.02, 1.05], [11.14, 2.02, -1.05]],
      tails: [[10.97, 2.23, 1.11], [10.97, 2.23, -1.11]],
    },
    isNew: true, // "NEW" tag in the pickers; remove when it is no longer new
    trainset: 'vandeBharat', // the only consist it runs with
    livery: 'vandeBharat', // procedural stand-in body (before the model loads / far away)
    length: 23.54, // 24.0 m car pitch (ICF GA drawings) less the inter-car gap, as the chair cars
    bogieSpacing: 14.9, // bogie centres (ICF GA drawings)
    couplerReach: 0.23, // the model is 23.99 m over nose tip and gangway (as the chair cars: 24.0 m pitch)
    treadDrop: 0.028, // wheel flanges 28 mm below the rail top (the loader sits the lowest point on the rail)
    ownRunningGear: true,
    horn: null,
    // 8-car VB 2.0: 3,360 kW (16 x 210 kW motors) [WP], 160 km/h service [IR spec 2022], ~196 t tare (half
    // of the 392 t 16-car set [PIB 2022]). Game assumptions: physics treats the 4 motor cars (4 x 27 t)
    // as the "loco" (its mass is the adhesive weight; the 2 driving cars and 2 trailer cars are the
    // remaining 88 t, spread over the 6 middle cars in CONSISTS.vandeBharat). Starting TE and regen are
    // set for the sourced 0.8 m/s² acceleration and service deceleration [IRIMEE-SSB].
    physics: { loco: { massT: 108, rotFactor: 1.08, axles: 16 }, startingTE_kN: 175, power_kW: 3360, regenMax_kN: 160, locoMaxKmh: 160, teRamp_kNps: 80 },
  },
};
// Orange (saffron-grey) Vande Bharat set: same figures, its own bodies (vb-cab-orange.glb / vb-mid-orange.glb)
LOCOMOTIVES.vbOrange = {
  ...LOCOMOTIVES.vb,
  label: 'Vande Bharat (orange) · 8-car trainset',
  model: 'vb-cab-orange.glb',
  lamps: {
    head: [9.85, 3.88, 0],
    markers: [[10.97, 2.23, 1.11], [10.97, 2.23, -1.11]],
    tails: [[11.14, 2.02, 1.05], [11.14, 2.02, -1.05]],
  },
  trainset: 'vandeBharatOrange',
  livery: 'vandeBharatOrange',
};

/**
 * What the player's locomotive hauls (the "Coaches" picker). `massT` is per
 * vehicle, loaded: a BOXN full of coal weighs ~81 t against ~50 t for a
 * passenger coach, so the freight train is three times heavier.
 */
export const CONSISTS = {
  icfBlue: { label: 'Classic Blue ICF (Mail/Express)', type: 'icf', livery: 'icfBlue', count: 8, massT: 50, passenger: true },
  red: { label: 'Red-grey LHB (standard)', type: 'lhb', livery: 'lhb', count: 8, massT: 50, passenger: true },
  // new, additive: the all-3AC Humsafar Express rake in its turquoise livery
  humsafar: { label: 'Humsafar Express LHB (3AC)', type: 'lhb', livery: 'humsafar', count: 8, massT: 50, passenger: true },
  // new, additive: blue-grey LHB chair cars, as on the Shatabdi and Gatimaan Expresses
  shatabdi: { label: 'Shatabdi Express LHB (blue chair cars)', type: 'lhb', livery: 'lhbBlue', count: 8, massT: 50, passenger: true },
  // new, additive: vinyl-wrapped LHB rakes (artwork painted by the game, liveryArt.js)
  tejas: { label: 'Tejas Express LHB (golden-orange)', type: 'lhb', livery: 'tejas', count: 8, massT: 50, passenger: true },
  duronto: { label: 'Duronto Express LHB (meadow livery)', type: 'lhb', livery: 'duronto', count: 8, massT: 50, passenger: true },
  freight: { label: 'Freight: BOXN coal wagons + BVZI brake van', type: 'boxn', livery: 'boxn', count: 20, massT: 81, passenger: false, brakeVan: 'bvzi' },
  // BCNA loaded: tare 24.55 t + payload 56.73 t = 81.28 t gross (IRIMEE wagon notes)
  freightBcna: { label: 'Freight: BCNA covered wagons + BVZI brake van', type: 'bcna', livery: 'bcna', count: 20, massT: 81.28, passenger: false, brakeVan: 'bvzi' },
  // BTPN petrol tank wagons, loaded: gross 81.28 t each (IRIMEE: tare 27.0 t + payload 54.28 t)
  freightBtpn: { label: 'Freight: BTPN petrol tank wagons + BVZI brake van', type: 'btpn', livery: 'bcna', count: 20, massT: 81.28, passenger: false, brakeVan: 'bvzi' },
  // new, additive: ICF rakes. (`slr` is read only by scripts/export-shared.mjs; the vans come from vanAt below.)
  icfBrick: { label: 'Heritage brick-red ICF (1955–1990s) + SLR', type: 'icf', livery: 'icfBrick', count: 8, massT: 50, passenger: true, slr: true },
  icfUtkrisht: { label: 'Utkrisht ICF, beige & maroon (2018) + SLR', type: 'icf', livery: 'icfUtkrisht', count: 8, massT: 50, passenger: true, slr: true },
  // new, additive: the 8-car Vande Bharat set = `vb` (front driving car) + 6 chair cars + `rearCab` turned
  // round. massT 14.67: the 88 t of non-motor cars spread over the 6 middle cars (see LOCOMOTIVES.vb).
  vandeBharat: { label: 'Vande Bharat chair cars (white & blue)', type: 'vb', livery: 'vandeBharat', count: 6, massT: 14.67, passenger: true, loco: 'vb', rearCab: 'vb', isNew: true, noDoorView: true },
  vandeBharatOrange: { label: 'Vande Bharat chair cars (orange & grey)', type: 'vb', livery: 'vandeBharatOrange', count: 6, massT: 14.67, passenger: true, loco: 'vbOrange', rearCab: 'vbOrange', isNew: true, noDoorView: true },
};

/**
 * A trainset (Vande Bharat) runs only with its own cars, and its cars only behind it. Given the
 * loco and consist the player has, and which of the two was just chosen, returns a matching pair:
 * choosing a trainset (or its cars) brings the other half along; choosing an ordinary loco or rake
 * while a trainset is set falls back to the WAP-7 / red-grey LHB. Ordinary pairs are unchanged.
 */
export function pairTrain(locoId, consistId, changed = 'loco') {
  const loco = LOCOMOTIVES[locoId];
  const consist = CONSISTS[consistId];
  if (changed === 'loco') {
    if (loco?.trainset) return { locomotive: locoId, coachLivery: loco.trainset };
    if (consist?.loco) return { locomotive: locoId, coachLivery: 'red' };
  } else {
    if (consist?.loco) return { locomotive: consist.loco, coachLivery: consistId };
    if (loco?.trainset) return { locomotive: 'wap7', coachLivery: consistId };
  }
  return { locomotive: locoId, coachLivery: consistId };
}
/**
 * Gap between a locomotive and the first vehicle behind it, as drawn. The coach gap assumes
 * the loco's couplers reach past its length (WAP-7/WAG-9 do); behind a loco whose model ends
 * exactly at its length (WAP-4, WCAM-1) that left 0.27–0.35 m of daylight, so the slack is
 * taken out and the couplers/buffers meet. Never widens a gap. Drawing only: physics keeps
 * the formation length.
 */
export function firstCoachGap(locoId, type) {
  const ct = COACH_TYPES[type] || COACH_TYPES.lhb;
  const gap = ct.gap ?? FORMATION.couplingGap;
  const slack = gap - (ct.couplerReach ?? 0) - (LOCOMOTIVES[locoId]?.couplerReach ?? 0);
  return slack > 0 ? gap - slack : gap;
}

/** Length of a locomotive (its model's real length; the default body otherwise). */
export function locoLength(id) {
  return LOCOMOTIVES[id]?.length ?? FORMATION.locomotive.length;
}

/** Locos the pickers offer: every loco with its model, plus stand-ins if the player opted in. */
export function pickableLocos(available = {}, showStandIns = false) {
  return Object.entries(LOCOMOTIVES).filter(([id, l]) => !l.standIn || available[id] || showStandIns);
}

/** The consist for a picker value; unknown/retired values (e.g. old 'blue') fall back to LHB. */
export function consistFor(id) {
  return CONSISTS[id] ?? CONSISTS.red;
}

/**
 * How many coaches/wagons the player may choose (Settings → number beside Coaches). Game limits, not IR rules:
 * the longest passenger rake that still fits the 410–460 m platforms of the hand-built routes' big stations
 * (16 LHB ≈ 404 m, 18 ICF ≈ 417 m with the loco; real IR rakes run to about 24). At short halts (260–380 m:
 * Howrah–Bandel, Khandala, Pamban) the rear coaches stand off the platform and keep their doors shut.
 * Freight: up to 40 wagons (a real BOXN rake is ~58). Trainsets (Vande Bharat) keep their fixed length.
 * Missing setting (null) = the consist's own `count`, i.e. exactly as before.
 */
export const RAKE_LIMITS = { lhb: { min: 4, max: 16 }, icf: { min: 4, max: 18 }, freight: { min: 10, max: 40 } };

/**
 * The luggage/brake/generator van at place `i` (0 = behind the loco) of a passenger rake, or null: 'eog' | 'slr'.
 * It takes the place of the end coach, so train length, mass and platforms do not change.
 *   ICF: an SLR at each end. Red-grey LHB: generator car (EOG) behind the loco, LSLRD at the rear (the mixed
 *   pair of trains on head-on generation; which one leads is a game assumption). Other LHB trains: an EOG at each end.
 */
export function vanAt(type, livery, i, count) {
  if ((type !== 'icf' && type !== 'lhb') || count < 4 || (i !== 0 && i !== count - 1)) return null;
  if (type === 'icf') return 'slr';
  return i > 0 && livery === 'lhb' ? 'slr' : 'eog';
}

/** Is that van turned round? Van frame: guard's end forward. SLRs have the guard outermost, the EOG its luggage end (photos). */
export const vanTurned = (van, i) => (van === 'eog' ? i === 0 : van === 'slr' && i > 0);

/** 'passenger' | 'freight' | null (a trainset: fixed length). */
export function rakeKind(consistId) {
  const c = consistFor(consistId);
  if (c.rearCab || c.trainset) return null;
  return c.passenger ? 'passenger' : 'freight';
}

/** { min, max } the player may choose for this consist, or null if its length is fixed. */
export function rakeLimits(consistId) {
  const kind = rakeKind(consistId);
  if (!kind) return null;
  return kind === 'freight' ? RAKE_LIMITS.freight : (RAKE_LIMITS[consistFor(consistId).type] ?? RAKE_LIMITS.lhb);
}

/** Settings key that holds the chosen number for this consist: passenger and freight are remembered apart. */
export function rakeSettingKey(consistId) {
  const kind = rakeKind(consistId);
  return kind === 'freight' ? 'wagonCount' : kind === 'passenger' ? 'coachCount' : null;
}

/** Number of coaches/wagons (brake van / rear cab not counted) for this consist and these settings. */
export function rakeCount(consistId, settings = {}) {
  const c = consistFor(consistId);
  const lim = rakeLimits(consistId);
  const want = lim ? settings[rakeSettingKey(consistId)] : null;
  if (!lim || !Number.isFinite(want)) return c.count;
  return Math.min(lim.max, Math.max(lim.min, Math.round(want)));
}

/** The player's consist with the chosen number of coaches (same object when nothing is chosen). */
export function playerConsist(settings = {}) {
  const c = consistFor(settings.coachLivery);
  const n = rakeCount(settings.coachLivery, settings);
  return n === c.count ? c : { ...c, count: n };
}

/** TRAIN with the chosen locomotive's figures (and the consist's vehicle mass) applied. */
export function trainConfigFor(locoId, consistId) {
  const cfg = { ...TRAIN, ...(LOCOMOTIVES[locoId]?.physics ?? {}) };
  if (consistId) cfg.coach = { ...cfg.coach, massT: consistFor(consistId).massT };
  return cfg;
}

/**
 * Difficulty presets: one object of flags, so the same routes serve a first-
 * time visitor and a sim driver. "pilot" is the default and is today's game.
 *   stopZoneHalf  ± metres of the stop zone (null = the route's own, 30 m)
 *   spad          passing a signal at danger: 'warn' | 'penalty' | 'end'
 *   kavach        Kavach (ATP) when the player's setting is 'auto'
 *   vcd           vigilance control device must be acknowledged
 *   adhesion      wheel slip on poor rail (wet / gradient) — sand to recover
 *   stoppingHud   show the full-service stopping distance readout
 *   hints         one-line guidance on the HUD
 */
export const DIFFICULTY = {
  trainee: {
    label: 'Trainee',
    blurb: 'Kavach guides you and brakes for you, a generous stop zone, and a red signal only warns.',
    stopZoneHalf: 45,
    spad: 'warn',
    kavach: true,
    vcd: false,
    adhesion: false,
    stoppingHud: true,
    hints: true,
  },
  pilot: {
    label: 'Loco Pilot',
    blurb: 'The standard game. Passing a red signal costs 25 points.',
    stopZoneHalf: null,
    spad: 'penalty',
    kavach: false,
    vcd: false,
    adhesion: false,
    stoppingHud: true,
    hints: true,
  },
  realistic: {
    label: 'Realistic',
    blurb: 'Tight stop zone, vigilance device, wheel slip on wet rail, no stopping-distance readout. A SPAD ends the run.',
    stopZoneHalf: 15,
    spad: 'end',
    kavach: false,
    vcd: true,
    adhesion: true,
    stoppingHud: false,
    hints: false,
  },
};
export function difficultyFor(id) {
  return DIFFICULTY[id] ?? DIFFICULTY.pilot;
}

export const FIXED_TIMESTEP = 1 / 60;
export const MAX_FRAME_DELTA = 0.1; // ignore larger browser hiccups

// ---------------------------------------------------------------------------
// Train formation (dimensions approximate a WAP-7 locomotive and LHB coaches)
// ---------------------------------------------------------------------------
export const FORMATION = {
  locomotive: { length: 20.56, width: 3.15, bogieSpacing: 12.0, wheelRadius: 0.546, axleOffsets: [-1.85, 0, 1.85] },
  coach: { length: 23.54, width: 3.24, bogieSpacing: 14.9, wheelRadius: 0.4575, axleOffsets: [-1.28, 1.28] },
  coachCount: 8,
  couplingGap: 0.5, // LHB: 23.54 m body, 24.0 m between coupler faces → ~0.46 m
};

// Coach types. LHB: modern (Germany-designed, 2000s+). ICF: the classic
// Integral Coach Factory design, still common in blue livery.
export const COACH_TYPES = {
  // couplerReach: how far the coach model's couplers/buffers reach past each end of `length`
  // (lhb-red.glb: 24.00 m over couplers; icf-blue.glb: 22.037 m over buffers). See firstCoachGap().
  lhb: { length: 23.54, bogieSpacing: 14.9, wheelRadius: 0.4575, axleOffsets: [-1.28, 1.28], gap: 0.5, couplerReach: 0.23 },
  icf: { length: 21.337, bogieSpacing: 14.783, wheelRadius: 0.4575, axleOffsets: [-1.448, 1.448], gap: 0.7, couplerReach: 0.35 },
  // BOXN open wagon (bulk coal/ore), CASNUB bogies, centre-buffer couplers
  boxn: { length: 10.713, bogieSpacing: 6.524, wheelRadius: 0.5, axleOffsets: [-1.0, 1.0], gap: 0.3 },
  // BVZI brake van (guard's van at the rear of goods trains): "BVZI_ Brake_ Van_indian_train" by
  // GameChangz (krupesh2736), CC BY 4.0 — assets/models/stock/bvzi.glb (length from the model)
  bvzi: { length: 10.34, bogieSpacing: 5.5, wheelRadius: 0.5, axleOffsets: [-0.9, 0.9], gap: 0.3, model: 'bvzi.glb' },
  // BCNA covered wagon (bagged cement, grain, fertiliser): "Train Freight Compartment" by Prabhu Ram
  // (virtualmakes), CC BY 4.0 — stock/bcna.glb. Real (IRIMEE): 14,450 mm over couplers, 3,200 wide,
  // 4,017 high, bogie centres 9,500 mm. The model is long for its height: scaled to the real height,
  // it is 16.9 m long, and the formation uses that so wagons never overlap.
  bcna: { length: 16.89, bogieSpacing: 11.1, wheelRadius: 0.5, axleOffsets: [-1.0, 1.0], gap: 0.3, model: 'bcna.glb' },
  // BTPN bogie petrol tank wagon: "Authentic 3D Indian Petrol-Wagon Train Model" by
  // lakshyasharma11052002, CC BY 4.0 — stock/btpn.glb (3.04M → 38.6k triangles). Real (IRIMEE
  // BTPN notes): 12,420 mm over couplers, barrel 2,850 mm inside dia × 11,458 mm. The model's
  // proportions match: scaled to 12.42 m its barrel is ~2.8 m. Bogie centres measured on the
  // model (8.43 m); the length already includes the couplers, hence the small gap.
  btpn: { length: 12.42, bogieSpacing: 8.43, wheelRadius: 0.5, axleOffsets: [-1.0, 1.0], gap: 0.1, model: 'btpn.glb' },
  // Vande Bharat chair car (ICF GA drawings: 23.1 m body, 24.0 m pitch, bogie centres 14.9 m, 952 mm wheels;
  // wheelbase ~2.5 m scaled from the drawing). The 23.54 m slot + 0.46 m gap keeps the sourced 24.0 m pitch;
  // vb-mid.glb is 24.0 m over its gangways. Procedurally it is drawn on the LHB body (`vb-white` variant).
  vb: { length: 23.54, bogieSpacing: 14.9, wheelRadius: 0.476, axleOffsets: [-1.25, 1.25], gap: 0.46, couplerReach: 0.23 },
};

// GLB bodies that replace a procedural coach variant (coaches.js) once loaded; the
// procedural coach stays as the fallback. They bring their own bogies, wheels, buffers
// and couplers, so the procedural running gear and extras are hidden under them.
// treadDrop: how far the wheel flanges reach below the rail top (the loader sits the
// lowest point on the rail). lodM: detail distance (default COACH_MODEL_LOD_M).
// recolour + livery / swap: repaint some of the model's own colours (coachLiveries.js).
// Both models are the owner's own Blender work (see ASSET_CREDITS):
//   icf-blue.glb: blue ICF; icf-utkrisht repaints its blue body and band cream + maroon
//   lhb-red.glb: red-grey LHB 3AC (LWACCN); lhb-blue, -humsafar, -tejas and -duronto repaint it
const LHB_RED = '#c4222b'; // lhb-red.glb: red band and doors
const LHB_GREY_BAND = '#b4b7bb'; // lhb-red.glb: grey lower and upper bands
const EOG_PAINT = ['#b4b7bb', '#c8262b', '#4f9fdc', '#e9ad1b']; // lhb-eog.glb: body, red band, blue band, end strips
export const COACH_MODELS = {
  'icf-blue': { file: 'icf-blue.glb', treadDrop: 0.028, lodM: 100 }, // 76.5k triangles
  'icf-utkrisht': {
    file: 'icf-blue.glb',
    treadDrop: 0.028,
    lodM: 100,
    livery: 'icfUtkrisht',
    recolour: ['#24448f', '#a9d3e0'], // the blue body and band
    swap: [
      ['#84c6cc', '#4b4f53'], // teal window frames → dark grey
      ['#8ccdd2', '#5a5e62'], // teal shutters → grey
      ['#e6c63a', '#22409a'], // gold lettering → blue, as on the Utkrisht coaches
    ],
  },
  'lhb-red': { file: 'lhb-red.glb', treadDrop: 0.028, lodM: 100 }, // 63.6k triangles, own colours
  // Shatabdi/Gatimaan chair cars (player + AI): the red-grey layout in sky blue
  'lhb-blue': { file: 'lhb-red.glb', treadDrop: 0.028, lodM: 100, swap: [[LHB_RED, '#3a8ee2']] },
  'lhb-humsafar': {
    file: 'lhb-red.glb',
    treadDrop: 0.028,
    lodM: 100,
    livery: 'humsafar',
    recolour: [LHB_RED, LHB_GREY_BAND], // the whole side takes the Humsafar artwork
    swap: [
      ['#a7a9ab', '#eef0ef'], // grey roof → white
      ['#8f9296', '#d9dcdc'], // end walls → light grey
    ],
  },
  // Tejas and Duronto: the whole side takes painted artwork (world/models/liveryArt.js)
  'lhb-tejas': { file: 'lhb-red.glb', treadDrop: 0.028, lodM: 100, livery: 'tejas', recolour: [LHB_RED, LHB_GREY_BAND] },
  'lhb-duronto': { file: 'lhb-red.glb', treadDrop: 0.028, lodM: 100, livery: 'duronto', recolour: [LHB_RED, LHB_GREY_BAND] },
  // Luggage/generator vans. The LHB ones are whole models assembled from the owner's coaches (incoming-models/build-lhb-vans.mjs);
  // the game adds the lettering. vanOuter: which end is the closed outer wall (+1 = the guard's end)
  'lhb-eog': { file: 'lhb-eog.glb', treadDrop: 0.028, lodM: 100, vanOuter: -1, vanBody: true }, // grey with red and blue bands (also the Shatabdi's)
  'lhb-eog-humsafar': { file: 'lhb-eog.glb', treadDrop: 0.028, lodM: 100, vanOuter: -1, vanBody: true, livery: 'humsafar', recolour: EOG_PAINT, swap: [['#a7a9ab', '#eef0ef'], ['#a3a7ab', '#d9dcdc']] },
  'lhb-eog-tejas': { file: 'lhb-eog.glb', treadDrop: 0.028, lodM: 100, vanOuter: -1, vanBody: true, livery: 'tejas', recolour: EOG_PAINT },
  'lhb-eog-duronto': { file: 'lhb-eog.glb', treadDrop: 0.028, lodM: 100, vanOuter: -1, vanBody: true, livery: 'duronto', recolour: EOG_PAINT },
  'lhb-slr': { file: 'lhb-slr.glb', treadDrop: 0.028, lodM: 100, vanOuter: 1, vanBody: true },
  // the blue ICF SLR is a whole model, assembled from the owner's coach (incoming-models/build-icf-slr.mjs); the game adds the lettering
  'icf-blue-slr': { file: 'icf-slr.glb', treadDrop: 0.028, lodM: 100, vanOuter: 1, vanBody: true },
  'icf-utkrisht-slr': { file: 'icf-blue.glb', treadDrop: 0.028, lodM: 100, vanOuter: 1 },
  // Vande Bharat chair car (original model, ASSET_CREDITS): 18.8k triangles, own colours
  // interiorFile: the saloon for the Coach/Door cameras (always on the model, whatever the `interior` setting), fetched
  // the first time one of those cameras is used with this rake (CDN budget); same frame as `file`
  'vb-white': { file: 'vb-mid.glb', treadDrop: 0.028, interiorFile: 'vb-mid-interior.glb' },
  'vb-orange': { file: 'vb-mid-orange.glb', treadDrop: 0.028, interiorFile: 'vb-mid-interior.glb' },
};
// The GLB body (tens of thousands of triangles) is drawn only for coaches this close to the
// camera; further away the procedural body (a few hundred) stands in. Every ICF in the world
// as a GLB measured 5.2 M triangles a frame against 1.9 M (2026-11-21).
export const COACH_MODEL_LOD_M = 150;

// CDN budget: which 3D models are downloaded when. The player's own loco and coaches always
// load at once. A model used only by OTHER trains (parked at a station, or an AI train), or the
// wayside station building, is downloaded once that train/station is within this distance
// (metres along the route) of the player's train:
//  - title/loading screen: only what is near the start, i.e. what the title camera can show, so
//    a visitor who never presses Start downloads nothing else;
//  - once a journey starts: everything on the route (Infinity), while the train is still standing
//    at the platform. A finite value (e.g. 4000 = about a minute of lead at the highest closing
//    speeds) would also spare short sessions the far trains' models, but a model that arrives
//    mid-run is parsed and uploaded to the GPU while driving, which can cost a dropped frame or
//    two: measure before switching.
// Once requested a model stays (Train.jsx, Station.jsx; checked ~1×/s by a timer, never per frame).
export const MODEL_LOAD_RADIUS_M = { title: 800, playing: Infinity };

// Livery colours (primary body, secondary band). Applied per vehicle instance,
// so one coach model serves every scheme.
/**
 * L4 B2 boarding doors, per coach type, in the vehicle frame (x forward from the centre, y up from rail top,
 * z right). Measured from the models' Door_* nodes (lhb-red.glb, icf-blue.glb, vb-mid.glb, 2026-12-17).
 * `xs`: door centres along the coach (both ends; one door per end on each side). `z`: outer face.
 * `inward`: opens into the vestibule, the doorway and the leaf's edge show (LHB, ICF); `swing`: hinged leaf opening
 * outward (unused since 2026-12-17); `slide`: plug door, out `plug` m then `along` m towards the middle of the car
 * (Vande Bharat: drawn with the real Door_* parts of vb-mid.glb once loaded, else a box).
 * Game approximations of the real door sizes; the leaf takes `paint`, else the vehicle's livery `paint` colour.
 */
export const COACH_DOORS = {
  // luggage vans: only the passenger section's doors (positions from VAN_LAYOUT, world/models/vans.js); an EOG has none
  'lhb-slr': { xs: [-0.33, -3.63], w: 0.8, y0: 1.35, y1: 3.24, z: 1.62, style: 'inward', paint: '#93969b' },
  'icf-slr': { xs: [1.184, -1.036], w: 0.78, y0: 1.35, y1: 3.27, z: 1.62, style: 'inward' },
  lhb: { xs: [9.565, -9.565], w: 0.8, y0: 1.35, y1: 3.24, z: 1.62, style: 'inward' }, // IR coach doors open into the vestibule (owner, 2026-12-17)
  icf: { xs: [8.962, -8.962], w: 0.74, y0: 1.35, y1: 3.27, z: 1.615, style: 'inward' },
  vb: { xs: [10.73, -10.73], w: 1.01, y0: 1.15, y1: 3.4, z: 1.633, style: 'slide', plug: 0.065, along: 1.03 },
  // the Vande Bharat driving car: one passenger door per side, behind the cab (its rear end)
  vbCab: { xs: [-10.73], w: 1.01, y0: 1.15, y1: 3.4, z: 1.633, style: 'slide', plug: 0.065, along: 1.03, paint: '#0a2e7a' },
  vbOrange: { xs: [10.73, -10.73], w: 1.01, y0: 1.15, y1: 3.32, z: 1.633, style: 'slide', plug: 0.065, along: 1.03 },
  vbOrangeCab: { xs: [-10.73], w: 1.01, y0: 1.15, y1: 3.32, z: 1.633, style: 'slide', plug: 0.065, along: 1.03 },
};

export const LIVERIES = {
  wap7: { paint: '#f2f2ee', paint2: '#d8232a' }, // white body, red waist band (procedural fallback only)
  wap5: { paint: '#ecebe6', paint2: '#e0552d' }, // off-white body, red-orange bands (Ghaziabad shed scheme)
  wap4: { paint: '#7a1f22', paint2: '#e9d27a' }, // deep red/maroon body, yellow-cream waist band
  wdm3d: { paint: '#34445e', paint2: '#e6dfcf' }, // navy lower body, cream upper (procedural stand-in only)
  lhb: { paint: '#d8262b', paint2: '#b9bdc1' }, // standard red-grey LHB scheme
  lhbBlue: { paint: '#3a8ee2', paint2: '#bcc1c6' }, // sky blue over grey (Shatabdi/Gatimaan LHB chair cars; owner's photo 2026-11-21)
  vandeBharat: { paint: '#0a2e7a', paint2: '#eaecef' }, // Vande Bharat: royal blue bands on off-white (procedural stand-in)
  vandeBharatOrange: { paint: '#ec6a1e', paint2: '#26282e' }, // orange set: orange on charcoal (stand-in)
  tejas: { paint: '#f6a326', paint2: '#ec7a1b' }, // golden orange (procedural stand-in beyond the LOD distance)
  duronto: { paint: '#9cbd3a', paint2: '#b9bcbe' }, // meadow green-yellow over a grey foot (stand-in)
  humsafar: { paint: '#27b2d3', paint2: '#ec9a35' }, // turquoise body, orange/yellow foot (procedural stand-in beyond the LOD distance)
  icfBlue: { paint: '#24448f', paint2: '#a9d3e0' }, // classic ICF: dark blue body, pale-blue window band
  // Historic ICF brick red (1955–1990s) and the 2018 "Utkrisht" beige & maroon
  // (colours per Wikipedia "ICF coach" / Business Standard 2018; the exact
  // stripe layout of Utkrisht is approximated as a maroon window band).
  icfBrick: { paint: '#8a3726', paint2: '#7d3022' },
  icfUtkrisht: { paint: '#e6d4a6', paint2: '#e6d4a6' }, // cream (owner's photo 2026-11-21; the maroon stripe is on the GLB coach only)
};

// ---------------------------------------------------------------------------
// Track geometry. Indian broad gauge = 1676 mm.
// ---------------------------------------------------------------------------
export const TRACK = {
  gauge: 1.676,
  ballastTop: 0.35,
  sleeperTop: 0.5,
  railHeight: 0.16,
  sleeperSpacing: 0.7,
  get railTop() {
    return this.sleeperTop + this.railHeight;
  },
};

// Graphics presets. "low" targets Intel UHD/Iris laptops (i5/i7 integrated
// graphics); "high" targets Apple Silicon and discrete GPUs. Resolution is
// additionally adjusted automatically at runtime to hold the frame rate.
// "ultraLow" is for the weakest hardware (old Intel HD, phones/tablets, software
// rendering, 2 GB RAM / 2-core machines). Besides smaller numbers it sets a few
// extra switches that the other presets leave out (= today's behaviour):
//   forceClassic     classic scenery + classic people, whatever the settings say
//   coachModelLod    0 = always the procedural coach body (no 64k–77k-triangle GLB coaches)
//   maxAnisotropy    cap on anisotropic texture filtering (1 = off)
//   hudBlur          false = no CSS backdrop blur over the 3D view
//   headlightLight   'night' = the headlight's real-time spot light only after dark
//   cabRedraw        seconds between cab-instrument canvas redraws (default 0.12)
//   cabMipmaps       false = cab canvas uploaded without mipmap regeneration
//   fpsDown / fpsUp  AdaptiveResolution thresholds (default 48 / 57)
// Performance switches shared by several presets (missing = old behaviour):
//   locoModelLod     metres: other trains' (AI, parked) GLB locos are drawn only this close to
//                    the camera, the procedural loco beyond (0 = always procedural). The
//                    player's own loco always uses its GLB.
//   wagonModelLod    metres: GLB freight wagons (BTPN, BCNA, BVZI) only this close, the
//                    procedural wagon beyond (0 = always procedural)
//   maxTextureSize   GLB textures larger than this are downscaled before upload (px)
//   cheapMaterials   true = rough non-metal world surfaces use MeshLambertMaterial
// Overhaul matrix (DESKTOP_OVERHAUL_PLAN 3.1) keys; missing = fallback in the reader (`?? …`):
//   coachCanvas        px, side canvas of the coach model
//   sceneryAtlasMax    px cap on the scenery atlas (null = no cap)
//   sleeperBoxDistance metres: sleeper boxes drawn within this distance
//   terrainRowStep     metres between terrain rows (smaller = finer, costlier)
//   trackStepM         metres between track segments
//   shadowMode         'off' | 'train' (train-only PCF) | 'full' | 'csm' (cascaded)
//   postFx             'off' | 'optin' (High: only when settings.postFx is 'on') | 'on'
//   pbr                roughness / normal maps on ballast, sleepers, terrain
//   windSway, wetSheen vertex wind sway; monsoon wet sheen (Medium+)
//   nearTrees          near 3D trees and grass; envRebake: PMREM re-bake during weather (High+)
//   lruCells           residency cache size for 1D cells
// Keep these values in one place: the matrix itself lives in DESKTOP_OVERHAUL_PLAN 3.1.
export const QUALITY_PRESETS = {
  ultraLow: {
    label: 'Ultra Low (old laptops, phones)',
    maxDpr: 0.85,
    minDpr: 0.5,
    antialias: false,
    shadows: false,
    shadowMode: 'off',
    shadowMapSize: 512,
    environment: false,
    fogFar: 750,
    cameraFar: 950,
    sceneryDensity: 0.3,
    crowdDensity: 0.25,
    detailDistance: 280,
    sceneryDistance: 750,
    forceClassic: true,
    coachModelLod: 0,
    coachCanvas: 2048,
    maxAnisotropy: 1,
    hudBlur: false,
    headlightLight: 'night',
    cabRedraw: 0.2,
    cabMipmaps: false,
    fpsDown: 55,
    fpsUp: 58.5,
    locoModelLod: 0,
    wagonModelLod: 0,
    maxTextureSize: 512,
    cheapMaterials: true,
    sceneryAtlasMax: 1024,
    sleeperBoxDistance: 60,
    terrainRowStep: 24,
    trackStepM: 8,
    postFx: 'off',
    pbr: false,
    windSway: false,
    wetSheen: false,
    nearTrees: false,
    volumetricTrees: false,
    treeDetailLat: 0,
    treeBacklight: false,
    grassClumps: 0,
    grassFadeStart: 0,
    grassFadeEnd: 0,
    grassSlipstream: false,
    grassCards: false,
    envRebake: false,
    lruCells: 6,
    csmCascades: 0,
    csmMaxFar: 0,
    foliageLod2: true,
    dynamicProbe: 0,
    planarWater: false,
    ssr: 'off',
    ssrSteps: 0,
    volumetricSmoke: 'off',
    heatHaze: 'off',
    motionBlur: 'off',
    motionBlurTaps: 0,
    electricSparks: 'off',
  },
  low: {
    label: 'Low (integrated GPUs)',
    maxDpr: 1,
    minDpr: 0.6,
    antialias: false,
    shadows: false,
    shadowMode: 'off',
    shadowMapSize: 1024,
    environment: false,
    fogFar: 1000,
    cameraFar: 1300,
    sceneryDensity: 0.45,
    crowdDensity: 0.45,
    detailDistance: 450, // sleepers/small props drawn within this distance
    sceneryDistance: 1000,
    headlightLight: 'night',
    coachCanvas: 1024,
    fpsDown: 48,
    fpsUp: 57,
    locoModelLod: 250,
    wagonModelLod: 100,
    maxAnisotropy: 2,
    maxTextureSize: 1024,
    cheapMaterials: true,
    sceneryAtlasMax: 1024,
    sleeperBoxDistance: 100,
    terrainRowStep: 18,
    trackStepM: 6,
    postFx: 'off',
    pbr: false,
    windSway: false,
    wetSheen: false,
    nearTrees: false,
    volumetricTrees: false,
    treeDetailLat: 0,
    treeBacklight: false,
    grassClumps: 0,
    grassFadeStart: 0,
    grassFadeEnd: 0,
    grassSlipstream: false,
    grassCards: false,
    envRebake: false,
    lruCells: 6,
    csmCascades: 0,
    csmMaxFar: 0,
    foliageLod2: true,
    dynamicProbe: 0,
    planarWater: false,
    ssr: 'off',
    ssrSteps: 0,
    volumetricSmoke: 'sprite',
    heatHaze: 'off',
    motionBlur: 'off',
    motionBlurTaps: 0,
    electricSparks: 'capped',
  },
  medium: {
    label: 'Medium',
    maxDpr: 1, // GT 710 class: 40–50 FPS target
    minDpr: 0.75,
    antialias: false,
    shadows: true,
    shadowMode: 'train',
    shadowMapSize: 1024,
    environment: true,
    fogFar: 1500,
    cameraFar: 1900,
    sceneryDensity: 0.75,
    crowdDensity: 0.75,
    detailDistance: 650,
    sceneryDistance: 1500,
    headlightLight: 'night',
    coachCanvas: 1024,
    fpsDown: 36, // below this FPS step DPR down; 36 keeps 40–50 FPS from ever stepping the preset
    fpsUp: 46,
    locoModelLod: 400,
    wagonModelLod: 150,
    maxAnisotropy: 4,
    maxTextureSize: 1024,
    cheapMaterials: true,
    sceneryAtlasMax: 1024,
    sleeperBoxDistance: 100,
    terrainRowStep: 12,
    trackStepM: 3,
    postFx: 'off',
    pbr: false,
    windSway: true,
    wetSheen: true,
    nearTrees: false,
    volumetricTrees: true,
    treeDetailLat: 100,
    treeBacklight: false,
    grassClumps: 3000,
    grassFadeStart: 45,
    grassFadeEnd: 70,
    grassSlipstream: false,
    grassCards: false,
    envRebake: false,
    lruCells: 8,
    csmCascades: 0,
    csmMaxFar: 0,
    foliageLod2: true,
    dynamicProbe: 0,
    planarWater: false,
    ssr: 'off',
    ssrSteps: 0,
    volumetricSmoke: 'billboard',
    heatHaze: 'off',
    motionBlur: 'off',
    motionBlurTaps: 0,
    electricSparks: 'capped',
  },
  high: {
    label: 'High',
    maxDpr: 1.5, // spec: pixel ratio capped at 1.5
    minDpr: 0.8,
    antialias: true,
    shadows: true,
    shadowMode: 'csm',
    shadowMapSize: 2048,
    environment: true,
    fogFar: 2200,
    cameraFar: 2600,
    sceneryDensity: 1,
    crowdDensity: 1,
    detailDistance: 900,
    sceneryDistance: 2200,
    coachCanvas: 4096,
    fpsDown: 48,
    fpsUp: 57,
    maxAnisotropy: 8,
    cheapMaterials: false,
    sceneryAtlasMax: null,
    sleeperBoxDistance: 180,
    terrainRowStep: 12,
    trackStepM: 3,
    postFx: 'optin',
    pbr: true,
    windSway: true,
    wetSheen: true,
    nearTrees: true,
    volumetricTrees: true,
    treeDetailLat: 150,
    treeBacklight: false,
    grassClumps: 6000,
    grassFadeStart: 60,
    grassFadeEnd: 95,
    grassSlipstream: true,
    grassCards: true,
    envRebake: true,
    lruCells: 24,
    locoModelLod: 600,
    wagonModelLod: 200,
    csmCascades: 2,
    csmMaxFar: 220,
    foliageLod2: true,
    dynamicProbe: 128,
    planarWater: false,
    ssr: 'optin',
    ssrSteps: 16,
    volumetricSmoke: 'billboard',
    heatHaze: 'optin',
    motionBlur: 'optin',
    motionBlurTaps: 8,
    electricSparks: 'full',
  },
  ultra: {
    label: 'Ultra',
    maxDpr: 2,
    minDpr: 1,
    antialias: true, // SMAA or MSAA (3.2.6)
    shadows: true,
    shadowMode: 'csm',
    shadowMapSize: 2048,
    environment: true,
    fogFar: 3000,
    cameraFar: 3400,
    sceneryDensity: 1,
    crowdDensity: 1,
    detailDistance: 900,
    sceneryDistance: 2200,
    coachCanvas: 4096,
    fpsDown: 48,
    fpsUp: 57,
    maxAnisotropy: 16,
    cheapMaterials: false,
    sceneryAtlasMax: null,
    sleeperBoxDistance: 250,
    terrainRowStep: 8,
    trackStepM: 2,
    postFx: 'on',
    pbr: true,
    windSway: true,
    wetSheen: true,
    nearTrees: true,
    volumetricTrees: true,
    treeDetailLat: 200,
    treeBacklight: true,
    grassClumps: 10000,
    grassFadeStart: 70,
    grassFadeEnd: 110,
    grassSlipstream: true,
    grassCards: true,
    envRebake: true,
    lruCells: 32,
    locoModelLod: 800,
    wagonModelLod: 300,
    csmCascades: 4,
    csmMaxFar: 550,
    foliageLod2: true,
    dynamicProbe: 256,
    planarWater: true,
    ssr: 'on',
    ssrSteps: 32,
    volumetricSmoke: 'raymarch',
    heatHaze: 'on',
    motionBlur: 'on',
    motionBlurTaps: 12,
    electricSparks: 'full',
  },
};
