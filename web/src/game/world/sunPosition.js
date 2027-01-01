// FB6: where the sun is, from latitude, longitude, date and Indian Standard Time.
// Pure maths, no Three.js (tested with node --test).
//
// Source: NOAA Global Monitoring Laboratory, "NOAA Solar Calculator" and its spreadsheet
// (https://gml.noaa.gov/grad/solcalc/, calculation details https://gml.noaa.gov/grad/solcalc/calcdetails.html),
// itself after Jean Meeus, "Astronomical Algorithms". Accurate to about a minute for sunrise/sunset
// between 1901 and 2099 at latitudes within ±72°. Sunrise/sunset use the NOAA zenith of 90.833°
// (refraction + the sun's radius). Atmospheric refraction in the elevation is left out (it only
// lifts the sun by under 0.6° at the horizon, and the game's sky blends that away).

const RAD = Math.PI / 180;
export const IST_HOURS = 5.5; // India uses one time zone, UTC+5:30, no daylight saving

/** Julian day number at 00:00 UTC of a calendar date (Meeus ch. 7, Gregorian). */
function julianDay(year, month, day) {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + b - 1524.5;
}

/** Sun declination (deg) and equation of time (minutes) for a Julian century. */
function sunCore(T) {
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360; // geometric mean longitude
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T); // mean anomaly
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T); // orbit eccentricity
  const C = Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * RAD) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD); // apparent longitude
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD); // corrected obliquity
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) / RAD;
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const eqTime =
    4 *
    (y * Math.sin(2 * L0 * RAD) -
      2 * e * Math.sin(M * RAD) +
      4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD) -
      0.5 * y * y * Math.sin(4 * L0 * RAD) -
      1.25 * e * e * Math.sin(2 * M * RAD)) /
    RAD;
  return { decl, eqTime };
}

/**
 * The sun at a place and time.
 * @param {number} lat degrees north, @param {number} lon degrees east
 * @param {{year:number, month:number, day:number}} date calendar date (in IST)
 * @param {number} istSec seconds after midnight IST
 * @returns {{ elevation: number, azimuth: number }} degrees; azimuth clockwise from north (90 = east)
 */
export function sunPosition(lat, lon, date, istSec) {
  const jd = julianDay(date.year, date.month, date.day) + (istSec / 3600 - IST_HOURS) / 24;
  const T = (jd - 2451545) / 36525;
  const { decl, eqTime } = sunCore(T);
  const minutes = istSec / 60;
  const trueSolar = (((minutes + eqTime + 4 * lon - 60 * IST_HOURS) % 1440) + 1440) % 1440;
  const hourAngle = trueSolar / 4 < 0 ? trueSolar / 4 + 180 : trueSolar / 4 - 180;
  const cosZen = Math.sin(lat * RAD) * Math.sin(decl * RAD) + Math.cos(lat * RAD) * Math.cos(decl * RAD) * Math.cos(hourAngle * RAD);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZen))) / RAD;
  const den = Math.cos(lat * RAD) * Math.sin(zenith * RAD);
  let azimuth;
  if (Math.abs(den) < 1e-9) azimuth = lat > 0 ? 180 : 0;
  else {
    const c = Math.min(1, Math.max(-1, (Math.sin(lat * RAD) * Math.cos(zenith * RAD) - Math.sin(decl * RAD)) / den));
    const a = Math.acos(c) / RAD;
    azimuth = hourAngle > 0 ? (a + 180) % 360 : (540 - a) % 360;
  }
  return { elevation: 90 - zenith, azimuth };
}

/**
 * Sunrise, solar noon and sunset (seconds after midnight IST) for a place and date.
 * Two passes (the second at the first answer's time), as the NOAA spreadsheet does.
 * Returns null times for polar day/night (never in India).
 */
export function sunTimes(lat, lon, date) {
  const at = (istSec) => {
    const jd = julianDay(date.year, date.month, date.day) + (istSec / 3600 - IST_HOURS) / 24;
    return sunCore((jd - 2451545) / 36525);
  };
  const solve = (guessSec, sign) => {
    const { decl, eqTime } = at(guessSec);
    const noonMin = 720 - 4 * lon - eqTime + 60 * IST_HOURS;
    if (sign === 0) return noonMin * 60;
    const cosH = Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(decl * RAD)) - Math.tan(lat * RAD) * Math.tan(decl * RAD);
    if (cosH < -1 || cosH > 1) return null;
    const H = Math.acos(cosH) / RAD;
    return (noonMin - sign * 4 * H) * 60;
  };
  const pass = (sign, first) => {
    const a = solve(first, sign);
    return a == null ? null : solve(a, sign);
  };
  return { sunrise: pass(1, 6 * 3600), noon: pass(0, 12 * 3600), sunset: pass(-1, 18 * 3600) };
}
