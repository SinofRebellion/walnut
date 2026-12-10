import { readFileSync, writeFileSync, existsSync } from "node:fs";
import webpush from "web-push";
import { academic } from "../js/academic.js";
import { buildOutlook } from "../js/outlook.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { DEFAULT_PREFS, nextPushState, planPush } from "../js/push-plan.js";
import { fetchLiveWeather } from "../js/sources.js";

const snapshotPath = new URL("../data/snapshot.json", import.meta.url);
const statePath = new URL("../data/push-state.json", import.meta.url);

function readJson(url, fallback) {
  try {
    return JSON.parse(readFileSync(url, "utf8"));
  } catch {
    return fallback;
  }
}

const publicKey = process.env.VAPID_PUBLIC_KEY || "";
const privateKey = process.env.VAPID_PRIVATE_KEY || "";
const subject = process.env.VAPID_SUBJECT || "mailto:walnut@localhost";
const rawSubs = process.env.PUSH_SUBSCRIPTIONS || "";

if (!publicKey || !privateKey || !rawSubs) {
  console.log("Push secrets are not set. Skipping send. Refresh can still update the snapshot.");
  process.exit(0);
}

let subscriptions;
try {
  const parsed = JSON.parse(rawSubs);
  subscriptions = Array.isArray(parsed) ? parsed : [parsed];
} catch {
  console.error("PUSH_SUBSCRIPTIONS is not valid JSON.");
  process.exit(1);
}

const snapshot = existsSync(snapshotPath) ? readJson(snapshotPath, {}) : {};
const weather = await fetchLiveWeather();
const hours = Object.keys(weather.hours || {}).length ? weather.hours : snapshot.weatherHours || {};
const now = new Date();
const ctx = {
  now,
  academic,
  events: snapshot.events || [],
  games: snapshot.games || [],
  holidays: snapshot.holidays || [],
  headlines: snapshot.headlines || [],
  closures: snapshot.closures || [],
  alerts: weather.alerts?.length ? weather.alerts : snapshot.alerts || [],
  aqi: weather.aqi ?? snapshot.aqi ?? null,
  learning: EMPTY_LEARNING,
  shiftsN: 0,
  weatherLive: Boolean(weather.live),
  usualRangeMi: 18,
  weatherHours: hours,
};

const outlook = buildOutlook(now, ctx, 36);
const prev = readJson(statePath, {});
webpush.setVapidDetails(subject, publicKey, privateKey);

let sent = 0;
const plans = [];
for (const entry of subscriptions) {
  const subscription = entry.subscription || entry;
  const prefs = { ...DEFAULT_PREFS, ...(entry.prefs || {}) };
  const plan = planPush({
    now,
    current: outlook.current,
    hours: outlook.hours,
    windows: outlook.windows,
    prefs,
    prev,
  });
  plans.push(plan);
  if (!plan.send || !plan.primary || !subscription?.endpoint) continue;
  const payload = JSON.stringify({
    score: outlook.current.score,
    verdict: outlook.current.verdict,
    title: plan.primary.title,
    body: plan.primary.body,
    type: plan.primary.type,
  });
  try {
    await webpush.sendNotification(subscription, payload, { TTL: 60 * 60, urgency: "high" });
    sent += 1;
  } catch (err) {
    console.error(`Push failed: ${err?.statusCode || ""} ${err?.message || err}`);
  }
}

const chosen = plans.find((p) => p.send) || plans[0] || { score: outlook.current.score, send: false };
const next = nextPushState(prev, chosen, now.toISOString(), outlook.current.safety?.level);
writeFileSync(statePath, JSON.stringify(next, null, 2));
console.log(`score=${outlook.current.score} sent=${sent} quiet=${Boolean(chosen.quiet)}`);
