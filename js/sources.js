import { zonedTimeToUtc } from "./time.js";

const UA = "WalnutDash/1.0 (university-city; static-dashboard)";
const LAT = 39.954;
const LON = -75.2036;

const NWS_HOURLY = "https://api.weather.gov/gridpoints/PHI/48,79/forecast/hourly";
const NWS_GRID = "https://api.weather.gov/gridpoints/PHI/48,79";
const NWS_ALERTS = `https://api.weather.gov/alerts/active?point=${LAT},${LON}`;
const OM = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&current=temperature_2m,precipitation,snowfall,weather_code,wind_speed_10m,wind_gusts_10m&hourly=temperature_2m,precipitation_probability,precipitation,snowfall,weather_code,wind_speed_10m,wind_gusts_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%2FNew_York&forecast_days=7`;
const AQI_URL = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${LAT}&longitude=${LON}&current=us_aqi&hourly=us_aqi&timezone=America%2FNew_York&forecast_days=3`;

function baseHeaders() {
  const headers = { Accept: "application/geo+json, application/json" };
  if (typeof navigator === "undefined") headers["User-Agent"] = UA;
  return headers;
}

async function getJson(url, timeout = 15000) {
  const res = await fetch(url, { headers: baseHeaders(), signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

async function attempt(name, url, timeout) {
  try {
    const data = await getJson(url, timeout);
    return { name, ok: true, data, error: null };
  } catch (err) {
    return { name, ok: false, data: null, error: err?.message || "failed" };
  }
}

function flagsFromCode(code) {
  const c = Number(code);
  if (!Number.isFinite(c)) return {};
  if ([56, 57, 66, 67].includes(c)) return { ice: true, rain: true };
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { snow: true };
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95) return { rain: true };
  return {};
}

function flagsFromText(text) {
  const t = text || "";
  return {
    ice: /freezing rain|sleet|\bice\b|\bicy\b/i.test(t),
    snow: /snow|flurr/i.test(t),
    rain: /rain|shower|drizzle|thunder/i.test(t),
  };
}

function parseWind(text) {
  const nums = String(text || "").match(/\d+/g)?.map(Number) || [];
  if (!nums.length) return {};
  return { windMph: nums[0], gustMph: nums.length > 1 ? nums[nums.length - 1] : null };
}

function parseDuration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || "");
  if (!m) return 0;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  return ((days * 24 + hours) * 60 + mins) * 60000 + secs * 1000;
}

function gridIntervals(prop, convert) {
  const out = [];
  for (const v of prop?.values || []) {
    if (v.value == null || !v.validTime) continue;
    const [start, dur] = v.validTime.split("/");
    const ms = Date.parse(start);
    const len = parseDuration(dur);
    if (!Number.isFinite(ms) || !len) continue;
    out.push({ start: ms, end: ms + len, value: convert(v.value) });
  }
  return out;
}

function valueAt(intervals, ms) {
  const hit = intervals.find((i) => ms >= i.start && ms < i.end);
  return hit ? hit.value : null;
}

function blankHour(partial = {}) {
  return {
    tempF: null,
    pop: null,
    precipIn: 0,
    snowIn: 0,
    windMph: null,
    gustMph: null,
    rain: false,
    snow: false,
    ice: false,
    text: "",
    ...partial,
  };
}

export function mergeWeather({ om, nwsHourly, nwsGrid, alerts, aqi }) {
  const hours = {};
  const sources = {};

  if (om?.ok) {
    sources.openMeteo = { ok: true, error: null };
    const h = om.data.hourly || {};
    const units = om.data.hourly_units || {};
    const snowDiv = /cm/i.test(units.snowfall || "") ? 2.54 : 1;
    const times = h.time || [];
    times.forEach((stamp, i) => {
      const key = String(stamp).slice(0, 13);
      const codeFlags = flagsFromCode(h.weather_code?.[i]);
      hours[key] = blankHour({
        tempF: num(h.temperature_2m?.[i]),
        pop: num(h.precipitation_probability?.[i]),
        precipIn: num(h.precipitation?.[i]) || 0,
        snowIn: (num(h.snowfall?.[i]) || 0) / snowDiv,
        windMph: num(h.wind_speed_10m?.[i]),
        gustMph: num(h.wind_gusts_10m?.[i]),
        ...codeFlags,
      });
      if (hours[key].snowIn > 0.01) hours[key].snow = true;
      if (hours[key].precipIn > 0.01 && !hours[key].snow) hours[key].rain = true;
    });
  } else {
    sources.openMeteo = { ok: false, error: om?.error || "unavailable" };
  }

  if (nwsHourly?.ok) {
    sources.nwsHourly = { ok: true, error: null, updatedAt: nwsHourly.data?.properties?.generatedAt || null };
    for (const p of nwsHourly.data?.properties?.periods || []) {
      const key = etKey(p.startTime);
      if (!key) continue;
      const textFlags = flagsFromText(p.shortForecast);
      const wind = parseWind(p.windSpeed);
      const prev = hours[key] || blankHour();
      hours[key] = {
        ...prev,
        tempF: num(p.temperature) ?? prev.tempF,
        pop: p.probabilityOfPrecipitation?.value ?? prev.pop,
        windMph: wind.windMph ?? prev.windMph,
        gustMph: wind.gustMph ?? prev.gustMph,
        text: p.shortForecast || prev.text,
        rain: prev.rain || textFlags.rain,
        snow: prev.snow || textFlags.snow,
        ice: prev.ice || textFlags.ice,
      };
    }
  } else {
    sources.nwsHourly = { ok: false, error: nwsHourly?.error || "unavailable" };
  }

  if (nwsGrid?.ok) {
    sources.nwsGrid = { ok: true, error: null, updatedAt: nwsGrid.data?.properties?.updateTime || null };
    const props = nwsGrid.data.properties || {};
    const ice = gridIntervals(props.iceAccumulation, (mm) => mm / 25.4);
    const snow = gridIntervals(props.snowfallAmount, (mm) => mm / 25.4);
    const gust = gridIntervals(props.windGust, (kmh) => kmh * 0.621371);
    for (const key of Object.keys(hours)) {
      const ms = keyToMs(key);
      if (!Number.isFinite(ms)) continue;
      const iceIn = valueAt(ice, ms);
      const snowIn = valueAt(snow, ms);
      const gustMph = valueAt(gust, ms);
      if (iceIn > 0.01) hours[key].ice = true;
      if (snowIn > (hours[key].snowIn || 0)) hours[key].snowIn = Math.round(snowIn * 100) / 100;
      if (snowIn > 0.05) hours[key].snow = true;
      if (gustMph && (!hours[key].gustMph || gustMph > hours[key].gustMph)) {
        hours[key].gustMph = Math.round(gustMph);
      }
    }
  } else {
    sources.nwsGrid = { ok: false, error: nwsGrid?.error || "unavailable" };
  }

  let alertList = [];
  if (alerts?.ok) {
    sources.nwsAlerts = { ok: true, error: null };
    alertList = (alerts.data.features || []).map((f) => ({
      event: f.properties?.event || "",
      severity: f.properties?.severity || "",
      headline: f.properties?.headline || "",
      onset: f.properties?.onset || null,
      ends: f.properties?.ends || null,
    }));
  } else {
    sources.nwsAlerts = { ok: false, error: alerts?.error || "unavailable" };
  }

  let aqiValue = null;
  if (aqi?.ok) {
    sources.aqi = { ok: true, error: null };
    aqiValue = num(aqi.data.current?.us_aqi);
    const times = aqi.data.hourly?.time || [];
    const values = aqi.data.hourly?.us_aqi || [];
    times.forEach((stamp, i) => {
      const key = String(stamp).slice(0, 13);
      if (hours[key]) hours[key].aqi = num(values[i]);
    });
  } else {
    sources.aqi = { ok: false, error: aqi?.error || "unavailable" };
  }

  const live = Boolean(sources.openMeteo?.ok || sources.nwsHourly?.ok);
  return {
    hours,
    alerts: alertList,
    aqi: aqiValue,
    sources,
    live,
    fetchedAt: new Date().toISOString(),
  };
}

function num(v) {
  return Number.isFinite(v) ? v : v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null;
}

function keyToMs(key) {
  const [date, hour] = String(key).split("T");
  if (!date || hour == null) return NaN;
  const [y, m, d] = date.split("-").map(Number);
  return zonedTimeToUtc(y, m, d, Number(hour), 0).getTime();
}

function etKey(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const bag = {};
  for (const p of fmt.formatToParts(d)) bag[p.type] = p.value;
  let hour = bag.hour;
  if (hour === "24") hour = "00";
  return `${bag.year}-${bag.month}-${bag.day}T${hour}`;
}

export async function fetchLiveWeather() {
  const [om, nwsHourly, nwsGrid, alerts, aqi] = await Promise.all([
    attempt("open-meteo", OM, 12000),
    attempt("nws-hourly", NWS_HOURLY, 12000),
    attempt("nws-grid", NWS_GRID, 15000),
    attempt("nws-alerts", NWS_ALERTS, 12000),
    attempt("aqi", AQI_URL, 12000),
  ]);
  return mergeWeather({ om, nwsHourly, nwsGrid, alerts, aqi });
}

export async function fetchArchiveWeather(startDate, endDate) {
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${LAT}&longitude=${LON}&start_date=${startDate}&end_date=${endDate}&hourly=temperature_2m,precipitation,snowfall,wind_speed_10m,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%2FNew_York`;
  const data = await getJson(url, 15000);
  const hours = {};
  const h = data.hourly || {};
  const snowDiv = /cm/i.test(data.hourly_units?.snowfall || "") ? 2.54 : 1;
  (h.time || []).forEach((stamp, i) => {
    const key = String(stamp).slice(0, 13);
    const codeFlags = flagsFromCode(h.weather_code?.[i]);
    hours[key] = blankHour({
      tempF: num(h.temperature_2m?.[i]),
      precipIn: num(h.precipitation?.[i]) || 0,
      snowIn: (num(h.snowfall?.[i]) || 0) / snowDiv,
      windMph: num(h.wind_speed_10m?.[i]),
      pop: (num(h.precipitation?.[i]) || 0) > 0.01 ? 60 : 0,
      ...codeFlags,
    });
  });
  return hours;
}

const SCOREBOARDS = {
  nfl: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
  nba: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
  nhl: "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard",
  mlb: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard",
};

export async function fetchScoreboard(league) {
  const url = SCOREBOARDS[league];
  if (!url) return null;
  return getJson(url, 12000);
}

export function compactHours(hours) {
  const out = {};
  for (const [key, wx] of Object.entries(hours || {})) {
    out[key] = {
      tempF: wx.tempF,
      pop: wx.pop,
      precipIn: wx.precipIn || 0,
      snowIn: wx.snowIn || 0,
      windMph: wx.windMph,
      gustMph: wx.gustMph,
      rain: Boolean(wx.rain),
      snow: Boolean(wx.snow),
      ice: Boolean(wx.ice),
      text: wx.text || "",
    };
  }
  return out;
}
