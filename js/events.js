import { inclusiveEndDate } from "./ics.js";

export const VENUES = [
  { re: /palestra/i, name: "The Palestra", weight: 1, hint: "33rd & Walnut" },
  { re: /franklin field/i, name: "Franklin Field", weight: 1, hint: "33rd & Spruce" },
  { re: /daskalakis/i, name: "Daskalakis Athletic Center", weight: 1, hint: "34th & Market" },
  { re: /meiklejohn/i, name: "Meiklejohn Stadium", weight: 0.7, hint: "Penn Park" },
  { re: /ott center|penn park/i, name: "Penn Park", weight: 0.45, hint: "Penn Park" },
  { re: /hutchinson/i, name: "Hutchinson Gym", weight: 0.5, hint: "33rd & Spruce" },
];

const LEAGUE_HOURS = { nfl: 3.25, nba: 2.33, nhl: 2.5, mlb: 3.1 };

function cleanTitle(summary) {
  return String(summary || "").replace(/^\[[A-Za-z]\]\s*/, "").replace(/\s+/g, " ").trim();
}

export function localEventsFromIcs(rawEvents, school, fromMs, toMs) {
  const out = [];
  for (const ev of rawEvents || []) {
    const loc = ev.location || "";
    const title = cleanTitle(ev.summary);
    const venue = VENUES.find((v) => v.re.test(loc) || v.re.test(title));
    if (!venue) continue;
    const venueInLocation = vMatch(venue, loc);
    const away =
      /,\s*(Md|Va|N\.?J|NY|N\.?Y|Del|D\.?C|Ohio|Mass|Conn|Fla)\b/i.test(loc) &&
      !/Philadelphia|Pa\b|PA\b/i.test(loc);
    if (!venueInLocation && away) continue;

    let weight = venue.weight;
    if (/football/i.test(title) && /franklin/i.test(venue.name)) weight *= 1.15;
    else if (!/basketball/i.test(title)) weight *= 0.6;
    weight = Math.round(weight * 100) / 100;

    if (ev.start?.allDay) {
      const startDate = ev.start.date;
      let endDate = ev.end?.allDay ? inclusiveEndDate(ev.end) : startDate;
      if (!endDate || endDate < startDate) endDate = startDate;
      const fromIso = new Date(fromMs).toISOString().slice(0, 10);
      const toIso = new Date(toMs).toISOString().slice(0, 10);
      if (endDate < fromIso || startDate > toIso) continue;
      out.push({
        id: ev.uid || `${school}-${startDate}-${title}`,
        school,
        title,
        venue: venue.name,
        hint: venue.hint,
        weight,
        allDay: true,
        startDate,
        endDate,
      });
      continue;
    }

    if (!ev.start?.iso) continue;
    const start = Date.parse(ev.start.iso);
    let end = ev.end?.iso ? Date.parse(ev.end.iso) : NaN;
    if (!Number.isFinite(end) || end <= start) end = start + 2.25 * 3600000;
    if (end < fromMs || start > toMs) continue;
    out.push({
      id: ev.uid || `${school}-${ev.start.iso}-${title}`,
      school,
      title,
      venue: venue.name,
      hint: venue.hint,
      weight,
      allDay: false,
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
    });
  }
  return out;
}

function vMatch(venue, text) {
  return venue.re.test(text || "");
}

export function gamesFromEspn(data, league) {
  const hours = LEAGUE_HOURS[league] || 2.5;
  const games = [];
  for (const e of data?.events || []) {
    const comp = e.competitions?.[0];
    if (!comp) continue;
    const startIso = e.date || comp.date;
    if (!startIso) continue;
    const teams = comp.competitors || [];
    const home = teams.find((t) => t.homeAway === "home");
    const away = teams.find((t) => t.homeAway === "away");
    const homeAbbr = home?.team?.abbreviation || "";
    const awayAbbr = away?.team?.abbreviation || "";
    const phiHome = homeAbbr === "PHI";
    const phiAway = awayAbbr === "PHI";
    if (!phiHome && !phiAway) continue;
    const start = new Date(startIso);
    if (Number.isNaN(start.getTime())) continue;
    const end = new Date(start.getTime() + hours * 3600000);
    const opponent = phiHome
      ? away?.team?.shortDisplayName || awayAbbr
      : home?.team?.shortDisplayName || homeAbbr;
    games.push({
      id: String(e.id || comp.id || startIso),
      league,
      name: e.shortName || e.name || `${awayAbbr} @ ${homeAbbr}`,
      start: start.toISOString(),
      end: end.toISOString(),
      phiHome,
      opponent,
      venue: comp.venue?.fullName || "",
      status: comp.status?.type?.name || "",
    });
  }
  return games;
}

export function applyScoreboard(games, scoreboard, league, fetchedAt = new Date()) {
  const events = scoreboard?.events || [];
  if (!events.length) return games;
  const byId = new Map(events.map((e) => [String(e.id), e]));
  return games.map((g) => {
    if (g.league !== league) return g;
    const live = byId.get(String(g.id));
    if (!live) return g;
    const comp = live.competitions?.[0];
    const status = comp?.status?.type?.name || g.status;
    let end = g.end;
    if (status === "STATUS_FINAL") {
      const estimated = Date.parse(g.end);
      const now = fetchedAt.getTime();
      if (Number.isFinite(estimated) && now < estimated) end = new Date(now).toISOString();
    }
    return { ...g, status, end, name: live.shortName || g.name };
  });
}
