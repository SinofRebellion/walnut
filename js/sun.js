function norm360(x) {
  let v = x % 360;
  if (v < 0) v += 360;
  return v;
}

function norm24(x) {
  let v = x % 24;
  if (v < 0) v += 24;
  return v;
}

function dayOfYear(y, m, d) {
  const dt = Date.UTC(y, m - 1, d);
  const start = Date.UTC(y, 0, 0);
  return Math.round((dt - start) / 86400000);
}

/** NOAA solar approximation. Returns sunrise and sunset as Dates. */
export function sunTimes(y, m, d, lat, lon) {
  const N = dayOfYear(y, m, d);
  const lngHour = lon / 15;
  const zenith = 90.833;

  function calc(isRise) {
    const t = N + ((isRise ? 6 : 18) - lngHour) / 24;
    const M = 0.9856 * t - 3.289;
    let L = M + 1.916 * Math.sin((M * Math.PI) / 180) + 0.02 * Math.sin((2 * M * Math.PI) / 180) + 282.634;
    L = norm360(L);
    let RA = (Math.atan(0.91764 * Math.tan((L * Math.PI) / 180)) * 180) / Math.PI;
    RA = norm360(RA);
    const Lq = Math.floor(L / 90) * 90;
    const RAq = Math.floor(RA / 90) * 90;
    RA = (RA + (Lq - RAq)) / 15;
    const sinDec = 0.39782 * Math.sin((L * Math.PI) / 180);
    const cosDec = Math.cos(Math.asin(sinDec));
    const cosH =
      (Math.cos((zenith * Math.PI) / 180) - sinDec * Math.sin((lat * Math.PI) / 180)) /
      (cosDec * Math.cos((lat * Math.PI) / 180));
    if (cosH > 1 || cosH < -1) return null;
    let H = isRise ? 360 - (Math.acos(cosH) * 180) / Math.PI : (Math.acos(cosH) * 180) / Math.PI;
    H /= 15;
    const T = H + RA - 0.06571 * t - 6.622;
    const UT = norm24(T - lngHour);
    const hours = Math.floor(UT);
    const minutes = Math.floor((UT - hours) * 60);
    const seconds = Math.round((((UT - hours) * 60) - minutes) * 60);
    return new Date(Date.UTC(y, m - 1, d, hours, minutes, seconds));
  }

  return { sunrise: calc(true), sunset: calc(false) };
}

export function sunTimesLocal(dateParts, lat, lon) {
  return sunTimes(dateParts.year, dateParts.month, dateParts.day, lat, lon);
}

export function windChillF(tempF, windMph) {
  if (tempF == null || tempF > 50 || windMph < 3) return null;
  const v = windMph ** 0.16;
  return 35.74 + 0.6215 * tempF - 35.75 * v + 0.4275 * tempF * v;
}

export function ridingFeelsLike(tempF, windMph) {
  if (tempF == null) return null;
  const flow = Math.max(windMph || 0, 12);
  const wc = windChillF(tempF, flow);
  return wc == null ? Math.round(tempF) : Math.round(wc);
}
