import { zonedParts } from "./time.js";

export const DEFAULT_PREFS = {
  highScore: true,
  spike: true,
  window: true,
  safety: true,
  threshold: 75,
  quietEnabled: false,
  quietStart: "23:00",
  quietEnd: "08:00",
};

function minutes(hhmm) {
  const [h, m] = String(hhmm || "0:0").split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function isQuiet(date, prefs) {
  if (!prefs?.quietEnabled) return false;
  const parts = zonedParts(date);
  const now = parts.hour * 60 + parts.minute;
  const start = minutes(prefs.quietStart);
  const end = minutes(prefs.quietEnd);
  if (start === end) return false;
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

function ageOk(iso, now, hours) {
  if (!iso) return true;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return true;
  return now.getTime() - t >= hours * 3600000;
}

export function planPush({ now, current, hours, windows, prefs, prev }) {
  const p = { ...DEFAULT_PREFS, ...(prefs || {}) };
  const state = prev || {};
  const sent = state.sent || {};
  const score = current?.score ?? 0;
  const safety = current?.safety?.level || "unknown";
  const alerts = [];

  if (p.safety && safety === "stop" && state.safety !== "stop") {
    alerts.push({
      type: "safety",
      title: "Walnut · don't ride",
      body: current.safety?.label || "Scooter conditions just turned unsafe.",
      dedupeKey: "safety",
    });
  }

  const crossed = (state.lastScore == null || state.lastScore < p.threshold) && score >= p.threshold;
  if (p.highScore && crossed && safety !== "stop" && ageOk(sent.highScore, now, 3)) {
    alerts.push({
      type: "high-score",
      title: `Walnut · ${score} ${current.verdict || ""}`.trim(),
      body: current.why || "The score just moved into a high range.",
      dedupeKey: "high-score",
    });
  }

  const soon = (hours || []).filter((h) => {
    const dt = new Date(h.at).getTime() - now.getTime();
    return dt >= 20 * 60000 && dt <= 120 * 60000;
  });
  const spike = soon.find((h) => h.score >= score + 12 && h.safety?.level !== "stop");
  if (p.spike && spike && safety !== "stop") {
    const key = spike.at;
    if (sent.spikeKey !== key) {
      alerts.push({
        type: "spike",
        title: `Walnut · rising to ${spike.score}`,
        body: `Around ${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(new Date(spike.at))} the score climbs about ${spike.score - score} points.`,
        dedupeKey: key,
      });
    }
  }

  const windowHit = (windows || []).find((w) => {
    const dt = new Date(w.start).getTime() - now.getTime();
    return dt >= 30 * 60000 && dt <= 80 * 60000 && w.avg >= Math.max(68, p.threshold - 5);
  });
  if (p.window && windowHit && sent.windowKey !== windowHit.start && safety !== "stop") {
    alerts.push({
      type: "window",
      title: `Walnut · ${windowHit.label} looks like ${windowHit.avg}`,
      body: "That's the best upcoming block on the forecast.",
      dedupeKey: windowHit.start,
    });
  }

  const quiet = isQuiet(now, p);
  const ranked = alerts.sort((a, b) => rank(b.type) - rank(a.type));
  const primary = ranked[0] || null;
  const send = Boolean(primary) && (!quiet || primary.type === "safety");
  return {
    send,
    quiet,
    primary: send ? primary : null,
    suppressed: quiet && primary && primary.type !== "safety" ? primary : null,
    alerts: ranked,
    score,
    verdict: current?.verdict || "",
  };
}

function rank(type) {
  return { safety: 4, "high-score": 3, spike: 2, window: 1 }[type] || 0;
}

export function nextPushState(prev, plan, nowIso, safetyLevel) {
  const state = {
    lastScore: plan.score,
    safety: safetyLevel ?? prev?.safety ?? null,
    sent: { ...(prev?.sent || {}) },
    updatedAt: nowIso,
  };
  if (!plan.send || !plan.primary) return state;
  const type = plan.primary.type;
  if (type === "high-score") state.sent.highScore = nowIso;
  if (type === "spike") state.sent.spikeKey = plan.primary.dedupeKey;
  if (type === "window") state.sent.windowKey = plan.primary.dedupeKey;
  if (type === "safety") state.sent.safety = nowIso;
  return state;
}
