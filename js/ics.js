import { addDays, zonedTimeToUtc } from "./time.js";
import { TZ } from "./util.js";

function unescapeText(s) {
  return String(s || "")
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

export function parseIcsDate(value, params = "") {
  const raw = String(value || "").trim();
  const paramText = String(params || "");
  if (/VALUE=DATE/i.test(paramText) || /^\d{8}$/.test(raw)) {
    if (!/^\d{8}/.test(raw)) return null;
    return { allDay: true, date: `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}` };
  }
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (!m) return null;
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  const h = +m[4];
  const mi = +m[5];
  if (m[7] === "Z") {
    return { allDay: false, iso: new Date(Date.UTC(y, mo - 1, d, h, mi, +m[6] || 0)).toISOString() };
  }
  const tz = (paramText.match(/TZID=([^;]+)/i) || [])[1];
  if (!tz || tz === TZ || tz === "America/Philadelphia") {
    return { allDay: false, iso: zonedTimeToUtc(y, mo, d, h, mi).toISOString() };
  }
  return null;
}

export function parseIcs(text) {
  const unfolded = String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n[ \t]/g, "");
  const events = [];
  for (const raw of unfolded.split("BEGIN:VEVENT").slice(1)) {
    const body = raw.split("END:VEVENT")[0];
    const fields = {};
    for (const line of body.split("\n")) {
      if (!line.includes(":")) continue;
      const idx = line.indexOf(":");
      const left = line.slice(0, idx);
      const value = line.slice(idx + 1).trim();
      const [name, ...paramParts] = left.split(";");
      const key = name.toUpperCase();
      if (!fields[key]) fields[key] = [];
      fields[key].push({ value, params: paramParts.join(";") });
    }
    const start = fields.DTSTART?.[0];
    if (!start) continue;
    const end = fields.DTEND?.[0];
    events.push({
      uid: fields.UID?.[0]?.value || "",
      summary: unescapeText(fields.SUMMARY?.[0]?.value || ""),
      location: unescapeText(fields.LOCATION?.[0]?.value || ""),
      start: parseIcsDate(start.value, start.params),
      end: end ? parseIcsDate(end.value, end.params) : null,
    });
  }
  return events;
}

export function inclusiveEndDate(end) {
  if (!end?.allDay) return null;
  return addDays(end.date, -1);
}
