import assert from "node:assert/strict";
import test from "node:test";
import { localEventsFromIcs } from "../js/events.js";
import { inclusiveEndDate, parseIcs } from "../js/ics.js";

const SAMPLE = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:palestra-1
DTSTART:20261211T220000Z
DTEND:20261212T000000Z
SUMMARY:[W] University of Pennsylvania Men's Basketball vs Example
LOCATION:The Palestra
END:VEVENT
BEGIN:VEVENT
UID:away-1
DTSTART:20261211T230000Z
DTEND:20261212T010000Z
SUMMARY:Penn at Somebody
LOCATION:Princess Anne\\, Md.
END:VEVENT
BEGIN:VEVENT
UID:allday-1
DTSTART;VALUE=DATE:20261204
DTEND;VALUE=DATE:20261206
SUMMARY:[N] Track opener
LOCATION:Philadelphia\\, Pa.\\, The Ott Center
END:VEVENT
END:VCALENDAR`;

test("ICS keeps the Palestra and drops an away gym", () => {
  const parsed = parseIcs(SAMPLE.replace("Princess Anne\\\\, Md.", "Princess Anne\\, Md."));
  assert.equal(parsed.length, 3);
  const local = localEventsFromIcs(parsed, "penn", Date.parse("2026-12-01T00:00:00Z"), Date.parse("2027-01-15T00:00:00Z"));
  assert.ok(local.some((e) => e.venue === "The Palestra"));
  assert.ok(!local.some((e) => /Somebody/.test(e.title)));
  const track = local.find((e) => e.allDay);
  assert.ok(track);
  assert.equal(track.startDate, "2026-12-04");
  assert.equal(track.endDate, "2026-12-05");
  assert.ok(track.weight < 0.6);
});

test("all-day DTEND is exclusive", () => {
  assert.equal(inclusiveEndDate({ allDay: true, date: "2026-12-06" }), "2026-12-05");
});
