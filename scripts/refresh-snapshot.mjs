import { writeFileSync } from "node:fs";
import { gamesFromEspn, localEventsFromIcs } from "../js/events.js";
import { parseIcs } from "../js/ics.js";
import { compactHours, fetchLiveWeather } from "../js/sources.js";
import { HOME, distToLineMi } from "../js/util.js";

const UA = "WalnutDash/1.0 (university-city; static-dashboard)";
const NOW = Date.now();
const FROM = NOW - 3 * 86400000;
const TO = NOW + 150 * 86400000;

async function grab(name, url, timeout = 25000) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "*/*" },
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw new Error(String(res.status));
    const text = await res.text();
    return { name, ok: true, text, error: null };
  } catch (err) {
    return { name, ok: false, text: "", error: err?.message || "failed" };
  }
}

function parseRss(xml) {
  const items = [];
  for (const m of xml.matchAll(/<item[\s\S]*?<\/item>/gi)) {
    const block = m[0];
    const grabTag = (tag) => {
      const cdata = block.match(new RegExp(`<${tag}[^>]*>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tag}>`, "i"));
      if (cdata) return decode(cdata[1].trim());
      const plain = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
      return plain ? decode(plain[1].trim()) : "";
    };
    const title = grabTag("title");
    if (!title) continue;
    items.push({ title, link: grabTag("link"), published: grabTag("pubDate") });
  }
  return items;
}

function decode(s) {
  return s
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function loadHolidays() {
  const years = [new Date().getUTCFullYear(), new Date().getUTCFullYear() + 1];
  const holidays = [];
  const errors = [];
  for (const year of years) {
    const res = await grab("nager", `https://date.nager.at/api/v3/PublicHolidays/${year}/US`);
    if (!res.ok) {
      errors.push({ source: `holidays-${year}`, error: res.error });
      continue;
    }
    let rows = [];
    try {
      rows = JSON.parse(res.text);
    } catch (err) {
      errors.push({ source: `holidays-${year}`, error: "bad json" });
      continue;
    }
    for (const row of rows) {
      const counties = row.counties || null;
      const pa = !counties || counties.includes("US-PA") || row.global;
      if (!pa) continue;
      holidays.push({ date: row.date, name: row.localName || row.name, global: Boolean(row.global) });
    }
  }
  const seen = new Set();
  const unique = [];
  for (const h of holidays) {
    const key = `${h.date}|${h.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(h);
  }
  return { holidays: unique, errors };
}

async function loadGames() {
  const leagues = [
    ["nfl", "https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/phi/schedule"],
    ["nba", "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/phi/schedule"],
    ["nhl", "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/teams/phi/schedule"],
    ["mlb", "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/teams/phi/schedule"],
  ];
  const games = [];
  const errors = [];
  for (const [league, url] of leagues) {
    const res = await grab(league, url, 30000);
    if (!res.ok) {
      errors.push({ source: league, error: res.error });
      continue;
    }
    try {
      const data = JSON.parse(res.text);
      for (const game of gamesFromEspn(data, league)) {
        const start = Date.parse(game.start);
        if (start >= FROM && start <= TO) games.push(game);
      }
    } catch (err) {
      errors.push({ source: league, error: "bad json" });
    }
  }
  games.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return { games, errors };
}

async function loadCampus() {
  const feeds = [
    ["penn", "https://pennathletics.com/calendar.ashx/calendar.ics"],
    ["drexel", "https://drexeldragons.com/calendar.ashx/calendar.ics"],
  ];
  const events = [];
  const errors = [];
  for (const [school, url] of feeds) {
    const res = await grab(school, url, 30000);
    if (!res.ok) {
      errors.push({ source: `${school}-athletics`, error: res.error });
      continue;
    }
    try {
      const parsed = parseIcs(res.text);
      events.push(...localEventsFromIcs(parsed, school, FROM, TO));
    } catch (err) {
      errors.push({ source: `${school}-athletics`, error: err?.message || "parse" });
    }
  }
  return { events, errors };
}

const FEEDS = [
  ["Billy Penn", "https://billypenn.com/feed/"],
  ["The Triangle", "https://www.thetriangle.org/feed/"],
  ["WHYY", "https://whyy.org/feed/"],
  ["6abc", "https://6abc.com/feed/"],
  ["The Inquirer", "https://www.inquirer.com/arc/outboundfeeds/rss/?outputType=xml"],
];

async function loadNews() {
  const headlines = [];
  const errors = [];
  for (const [source, url] of FEEDS) {
    const res = await grab(source, url, 25000);
    if (!res.ok) {
      errors.push({ source, error: res.error });
      continue;
    }
    try {
      for (const item of parseRss(res.text).slice(0, 12)) {
        const published = item.published ? new Date(item.published).toISOString() : null;
        if (published === "Invalid Date" || !item.title) continue;
        headlines.push({ source, title: item.title.slice(0, 180), link: item.link, published });
      }
    } catch (err) {
      errors.push({ source, error: "parse" });
    }
  }
  const bySource = new Map();
  for (const item of headlines) {
    if (!bySource.has(item.source)) bySource.set(item.source, []);
    bySource.get(item.source).push(item);
  }
  for (const list of bySource.values()) {
    list.sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0));
  }
  const mixed = [];
  const lists = [...bySource.values()];
  for (let i = 0; i < 8; i++) {
    for (const list of lists) {
      if (list[i]) mixed.push(list[i]);
    }
  }
  return { headlines: mixed.slice(0, 36), errors };
}

async function loadClosures() {
  const base = "https://services.arcgis.com/fLeGjb7u4uXqeF9q/arcgis/rest/services/LaneClosure_Master/FeatureServer/0/query";
  const features = [];
  try {
    let offset = 0;
    for (let page = 0; page < 5; page++) {
      const params = new URLSearchParams({
        where: "1=1",
        outFields: "permittype,occupancytype,purpose,status,effectivedate,expirationdate,address",
        returnGeometry: "true",
        resultOffset: String(offset),
        resultRecordCount: "2000",
        f: "geojson",
        outSR: "4326",
        geometry: "-75.26,39.92,-75.15,39.99",
        geometryType: "esriGeometryEnvelope",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects",
      });
      const res = await fetch(`${base}?${params}`, {
        headers: { "User-Agent": UA },
        signal: AbortSignal.timeout(40000),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const batch = data.features || [];
      features.push(...batch);
      if (!batch.length || batch.length < 2000) break;
      offset += batch.length;
    }
  } catch (err) {
    return { closures: [], errors: [{ source: "street-closures", error: err?.message || "failed" }] };
  }

  const windowStart = NOW - 86400000;
  const windowEnd = NOW + 7 * 86400000;
  const closures = [];
  for (const feature of features) {
    const p = feature.properties || {};
    const start = num(p.effectivedate);
    const end = num(p.expirationdate);
    const status = String(p.status || "");
    const current = /current/i.test(status);
    const overlaps = (start == null || start <= windowEnd) && (end == null || end >= windowStart);
    if (!current && !overlaps) continue;
    if (end != null && end < NOW) continue;
    if (start != null && start > windowEnd) continue;
    const coords = lineCoords(feature.geometry);
    const distanceMi = distToLineMi(HOME.lat, HOME.lon, coords);
    if (!Number.isFinite(distanceMi) || distanceMi > 2) continue;
    const occupancy = String(p.occupancytype || "").trim();
    closures.push({
      street: String(p.address || "Nearby closure").trim(),
      occupancy,
      purpose: String(p.purpose || "").replace(/\s+/g, " ").trim().slice(0, 80),
      full: /full/i.test(occupancy),
      distanceMi: Math.round(distanceMi * 100) / 100,
      start: start ? new Date(start).toISOString() : null,
      end: end ? new Date(end).toISOString() : null,
    });
  }
  closures.sort((a, b) => a.distanceMi - b.distanceMi);
  return { closures: closures.slice(0, 30), count: closures.length, errors: [] };
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function lineCoords(geometry) {
  if (!geometry) return [];
  if (geometry.type === "LineString") return geometry.coordinates || [];
  if (geometry.type === "MultiLineString") return (geometry.coordinates || []).flat();
  if (geometry.type === "Point") return [geometry.coordinates];
  if (geometry.type === "Polygon") return (geometry.coordinates || []).flat();
  if (geometry.type === "MultiPolygon") return (geometry.coordinates || []).flat(2);
  return [];
}

const weather = await fetchLiveWeather().catch((err) => ({
  hours: {},
  alerts: [],
  aqi: null,
  sources: {},
  live: false,
  fetchedAt: new Date().toISOString(),
  error: err?.message || "weather failed",
}));

const [campus, sports, holidayPack, news, closures] = await Promise.all([
  loadCampus(),
  loadGames(),
  loadHolidays(),
  loadNews(),
  loadClosures(),
]);

const errors = [
  ...campus.errors,
  ...sports.errors,
  ...holidayPack.errors,
  ...news.errors,
  ...closures.errors,
];
if (weather.error) errors.push({ source: "weather", error: weather.error });
for (const [name, status] of Object.entries(weather.sources || {})) {
  if (status && status.ok === false) errors.push({ source: name, error: status.error || "unavailable" });
}

const snapshot = {
  generatedAt: new Date().toISOString(),
  area: { label: "40th & Walnut, University City", lat: HOME.lat, lon: HOME.lon, radiusMi: 2 },
  events: campus.events,
  games: sports.games,
  holidays: holidayPack.holidays,
  headlines: news.headlines,
  closures: closures.closures,
  closureCount: closures.count || closures.closures.length,
  weatherHours: compactHours(weather.hours),
  alerts: weather.alerts || [],
  aqi: weather.aqi,
  weatherFetchedAt: weather.fetchedAt,
  errors,
};

writeFileSync(new URL("../data/snapshot.json", import.meta.url), JSON.stringify(snapshot));
console.log(
  `snapshot events=${snapshot.events.length} games=${snapshot.games.length} holidays=${snapshot.holidays.length} headlines=${snapshot.headlines.length} closures=${snapshot.closures.length} weatherHours=${Object.keys(snapshot.weatherHours).length} errors=${errors.length}`
);
if (errors.length) console.log(errors.map((e) => `${e.source}: ${e.error}`).join("\n"));
