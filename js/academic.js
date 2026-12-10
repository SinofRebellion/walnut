/**
 * Term dates transcribed from official calendars on Dec 10, 2026.
 * Penn: https://almanac.upenn.edu/penn-academic-calendar
 * Drexel: https://drexel.edu/provost/policies-calendars/academic-calendars/
 *
 * Drexel's page lists winter break as ending "Sunday, January 3, 2026", which
 * is before December 13, 2026. January 3, 2027 is the Sunday that follows, and
 * winter classes start January 4, 2027, so the end date is stored as 2027-01-03.
 */
export const academic = {
  verified: "2026-12-10",
  sources: [
    { name: "Penn Almanac", url: "https://almanac.upenn.edu/penn-academic-calendar" },
    { name: "Drexel Office of the Provost", url: "https://drexel.edu/provost/policies-calendars/academic-calendars/" },
  ],
  penn: [
    { kind: "orientation", start: "2026-08-19", end: "2026-08-24", label: "move-in and orientation" },
    { kind: "session", start: "2026-08-25", end: "2026-12-07", label: "fall classes" },
    { kind: "break", start: "2026-10-01", end: "2026-10-04", label: "fall break" },
    { kind: "break", start: "2026-11-26", end: "2026-11-29", label: "Thanksgiving break" },
    { kind: "reading", start: "2026-12-08", end: "2026-12-09", label: "reading days" },
    { kind: "finals", start: "2026-12-10", end: "2026-12-17", label: "fall finals" },
    { kind: "break", start: "2026-12-18", end: "2027-01-19", label: "winter break" },
    { kind: "session", start: "2027-01-20", end: "2027-05-04", label: "spring classes" },
    { kind: "break", start: "2027-03-06", end: "2027-03-14", label: "spring break" },
    { kind: "reading", start: "2027-05-05", end: "2027-05-06", label: "reading days" },
    { kind: "finals", start: "2027-05-07", end: "2027-05-17", label: "spring finals" },
    { kind: "commencement", start: "2027-05-22", end: "2027-05-24", label: "Alumni Weekend and Commencement" },
    { kind: "summer", start: "2027-06-01", end: "2027-08-13", label: "summer sessions" },
    { kind: "orientation", start: "2027-08-25", end: "2027-08-30", label: "move-in and orientation" },
    { kind: "session", start: "2027-08-31", end: "2027-12-13", label: "fall classes" },
    { kind: "break", start: "2027-10-07", end: "2027-10-10", label: "fall break" },
    { kind: "break", start: "2027-11-25", end: "2027-11-28", label: "Thanksgiving break" },
    { kind: "reading", start: "2027-12-14", end: "2027-12-15", label: "reading days" },
    { kind: "finals", start: "2027-12-16", end: "2027-12-22", label: "fall finals" },
    { kind: "session", start: "2028-01-12", end: "2028-04-26", label: "spring classes" },
    { kind: "break", start: "2028-03-04", end: "2028-03-12", label: "spring break" },
    { kind: "reading", start: "2028-04-27", end: "2028-04-30", label: "reading days" },
    { kind: "finals", start: "2028-05-01", end: "2028-05-09", label: "spring finals" },
    { kind: "commencement", start: "2028-05-13", end: "2028-05-15", label: "Alumni Day and Commencement" },
  ],
  drexel: [
    { kind: "session", start: "2026-09-22", end: "2026-12-05", label: "fall classes" },
    { kind: "break", start: "2026-11-25", end: "2026-11-27", label: "Thanksgiving break" },
    { kind: "finals", start: "2026-12-07", end: "2026-12-12", label: "fall exams" },
    { kind: "break", start: "2026-12-13", end: "2027-01-03", label: "winter break" },
    { kind: "session", start: "2027-01-04", end: "2027-03-13", label: "winter classes" },
    { kind: "finals", start: "2027-03-15", end: "2027-03-20", label: "winter exams" },
    { kind: "break", start: "2027-03-22", end: "2027-03-28", label: "spring break" },
    { kind: "session", start: "2027-03-29", end: "2027-06-05", label: "spring classes" },
    { kind: "finals", start: "2027-06-07", end: "2027-06-12", label: "spring exams" },
    { kind: "commencement", start: "2027-06-10", end: "2027-06-10", label: "Commencement" },
    { kind: "break", start: "2027-06-13", end: "2027-06-20", label: "break between quarters" },
    { kind: "summer", start: "2027-06-21", end: "2027-08-07", label: "summer classes" },
    { kind: "finals", start: "2027-08-09", end: "2027-08-14", label: "summer exams" },
  ],
};

const RANK = {
  commencement: 70,
  finals: 60,
  reading: 50,
  break: 40,
  orientation: 30,
  summer: 20,
  session: 10,
};

export function periodOn(periods, isoDate) {
  let best = null;
  for (const p of periods || []) {
    if (isoDate >= p.start && isoDate <= p.end) {
      if (!best || (RANK[p.kind] || 0) > (RANK[best.kind] || 0)) best = p;
    }
  }
  return best;
}
