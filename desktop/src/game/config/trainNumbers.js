// Deterministic Indian Railways-style train & locomotive numbering system.
// Every classic route, Bharat Network leg, and connecting trip receives a
// distinct 5-digit train number and locomotive/unit number keyed by line,
// direction, and consist/locomotive class. Pure module (no React/Three.js).

const SERVICE_NAMES = {
  vb: 'Vande Bharat Express',
  vbOrange: 'Vande Bharat Express',
  vandeBharat: 'Vande Bharat Express',
  vandeBharatOrange: 'Vande Bharat Express',
  shatabdi: 'Shatabdi Express',
  tejas: 'Tejas Express',
  duronto: 'Duronto Express',
  humsafar: 'Humsafar Express',
  freight: 'BOXN Coal Freight',
  freightBcna: 'BCNA Covered Freight',
  freightBtpn: 'BTPN Tank Freight',
  red: 'LHB Superfast Express',
  icfBlue: 'Mail / Express',
  icfBrick: 'Heritage Express',
  icfUtkrisht: 'Utkrisht Express',
};

// Base 5-digit train numbers per classic route and service tier.
// Follows IR numbering patterns: 22xxx/20xxx VB & premium, 12xxx Superfast/Shatabdi,
// 11xxx/13xxx/16xxx Mail/Express, 37xxx EMU suburban, 40xxx-46xxx freight.
const ROUTE_TRAIN_NUMBERS = {
  'ndls-gzb': {
    vb: '22436',
    vbOrange: '22416',
    shatabdi: '12004',
    tejas: '22502',
    duronto: '12274',
    humsafar: '22498',
    red: '12418',
    icfBlue: '14042',
    icfBrick: '14164',
    icfUtkrisht: '14218',
    freight: '40102',
    freightBcna: '40214',
    freightBtpn: '40308',
    defaultService: 'Delhi Mail Express',
  },
  gatimaan: {
    vb: '22470',
    vbOrange: '22472',
    shatabdi: '12050',
    tejas: '22182',
    duronto: '12280',
    humsafar: '22486',
    red: '12002',
    icfBlue: '12190',
    icfBrick: '11058',
    icfUtkrisht: '12628',
    freight: '41104',
    freightBcna: '41218',
    freightBtpn: '41306',
    defaultService: 'Gatimaan Express',
  },
  'bhor-ghat': {
    vb: '22226',
    vbOrange: '22228',
    shatabdi: '12124',
    tejas: '22120',
    duronto: '12290',
    humsafar: '22172',
    red: '12128',
    icfBlue: '11008',
    icfBrick: '11026',
    icfUtkrisht: '11302',
    freight: '42108',
    freightBcna: '42212',
    freightBtpn: '42316',
    defaultService: 'Deccan Express',
  },
  konkan: {
    vb: '22230',
    vbOrange: '22232',
    shatabdi: '12052',
    tejas: '22119',
    duronto: '12284',
    humsafar: '22914',
    red: '10104',
    icfBlue: '12618',
    icfBrick: '10112',
    icfUtkrisht: '16346',
    freight: '43106',
    freightBcna: '43224',
    freightBtpn: '43310',
    defaultService: 'Konkan Express',
  },
  pamban: {
    vb: '20682',
    vbOrange: '20684',
    shatabdi: '12638',
    tejas: '22672',
    duronto: '12270',
    humsafar: '22696',
    red: '22662',
    icfBlue: '16714',
    icfBrick: '16102',
    icfUtkrisht: '16852',
    freight: '44104',
    freightBcna: '44216',
    freightBtpn: '44302',
    defaultService: 'Sethu Express',
  },
  'howrah-bandel': {
    vb: '22302',
    vbOrange: '22304',
    shatabdi: '12020',
    tejas: '22348',
    duronto: '12260',
    humsafar: '22318',
    red: '12340',
    icfBlue: '37215',
    icfBrick: '13009',
    icfUtkrisht: '13022',
    freight: '45102',
    freightBcna: '45210',
    freightBtpn: '45318',
    defaultService: 'Howrah Local',
  },
};

// Corridor series prefixes for Bharat Network generated legs & trips.
const CORRIDOR_PREFIX = {
  gt: 126,
  howrah: 123,
  eastcoast: 128,
  mumbai: 129,
  southwest: 165,
  nagpur: 121,
  odisha: 208,
};

// Authentic Indian Railways road-number bands per locomotive class.
const LOCO_NUMBER_RANGE = {
  wap7: { base: 30200, span: 590 },
  wag9: { base: 31000, span: 890 },
  wap5: { base: 30001, span: 180 },
  wap4: { base: 22200, span: 680 },
  wcam1: { base: 21800, span: 95 },
  wdm3d: { base: 11926, span: 70 },
  vb: { base: 20101, span: 90 },
  vbOrange: { base: 20201, span: 90 },
};

function hashText(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function isFreightConsist(coachLivery) {
  return coachLivery === 'freight' || coachLivery === 'freightBcna' || coachLivery === 'freightBtpn';
}

function networkTrainNumber(route, locomotive, coachLivery, trip) {
  const corridor = trip?.legs?.[0]?.corridor ?? route?.meta?.network?.corridor ?? 'gt';
  const from = trip?.from ?? route?.meta?.network?.from ?? 'ORI';
  const to = trip?.to ?? route?.meta?.network?.to ?? 'DST';
  const pair = `${from}-${to}`;
  const isOdd = from > to ? 1 : 0; // opposite parity for reverse direction
  const h = hashText(`${corridor}:${pair}:${coachLivery ?? 'red'}:${locomotive ?? 'wap7'}`);

  let prefix = CORRIDOR_PREFIX[corridor] ?? 124;
  if (locomotive === 'vb' || locomotive === 'vbOrange') {
    prefix = 224 + (hashText(corridor) % 6);
  } else if (isFreightConsist(coachLivery)) {
    prefix = 460 + (hashText(corridor) % 10);
  } else if (coachLivery === 'shatabdi') {
    prefix = 120;
  } else if (coachLivery === 'tejas') {
    prefix = 221 + (hashText(corridor) % 5);
  } else if (coachLivery === 'duronto') {
    prefix = 122;
  } else if (coachLivery === 'humsafar') {
    prefix = 228 + (hashText(corridor) % 2);
  }

  const tail = ((h % 49) * 2 + isOdd) % 100;
  return `${prefix}${String(tail).padStart(2, '0')}`;
}

export function getRoutePairCode(route, originCode = null, destCode = null) {
  if (originCode && destCode) return `${originCode}-${destCode}`;
  const net = route?.meta?.network;
  if (net?.from && net?.to) return `${net.from}-${net.to}`;
  const sts = route?.stations ?? [];
  if (sts.length >= 2) return `${sts[0].code}-${sts[sts.length - 1].code}`;
  return route?.meta?.shortName?.toUpperCase().slice(0, 8) ?? 'IND';
}

export function getTrainNumber(route, locomotive = 'wap7', coachLivery = 'red', trip = null) {
  const routeId = route?.id ?? '';
  const classic = ROUTE_TRAIN_NUMBERS[routeId];
  if (classic) {
    if (locomotive === 'vb' || locomotive === 'vbOrange') return classic[locomotive];
    return classic[coachLivery] ?? classic.red ?? '12418';
  }
  return networkTrainNumber(route, locomotive, coachLivery, trip);
}

export function getLocoNumber(routeId = 'ndls-gzb', locomotive = 'wap7') {
  const band = LOCO_NUMBER_RANGE[locomotive] ?? LOCO_NUMBER_RANGE.wap7;
  // WDM-3D uses 11926 on the flagship Delhi route to match the 3D cab/body texture.
  if (locomotive === 'wdm3d' && routeId === 'ndls-gzb') return '11926';
  const offset = hashText(`${routeId}:${locomotive}`) % band.span;
  return String(band.base + offset);
}

export function getServiceName(route, locomotive = 'wap7', coachLivery = 'red') {
  if (locomotive === 'vb' || locomotive === 'vbOrange') return SERVICE_NAMES[locomotive];
  if (coachLivery && SERVICE_NAMES[coachLivery] && isFreightConsist(coachLivery)) return SERVICE_NAMES[coachLivery];
  if (coachLivery === 'shatabdi' || coachLivery === 'tejas' || coachLivery === 'duronto' || coachLivery === 'humsafar') {
    return SERVICE_NAMES[coachLivery];
  }
  return ROUTE_TRAIN_NUMBERS[route?.id]?.defaultService ?? SERVICE_NAMES[coachLivery] ?? route?.meta?.shortName ?? 'Express';
}

export function resolveTrainIdentity({ route, locomotive = 'wap7', coachLivery = 'red', originCode = null, destCode = null, trip = null }) {
  const trainNumber = getTrainNumber(route, locomotive, coachLivery, trip);
  const locoNumber = getLocoNumber(route?.id ?? '', locomotive);
  const serviceName = getServiceName(route, locomotive, coachLivery);
  const routeCode = getRoutePairCode(route, originCode, destCode);
  return { trainNumber, locoNumber, serviceName, routeCode };
}
