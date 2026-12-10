import assert from "node:assert/strict";
import test from "node:test";
import { isQuiet, planPush } from "../js/push-plan.js";
import { zonedTimeToUtc } from "../js/time.js";

function current(score, extra = {}) {
  return {
    score,
    verdict: score >= 83 ? "On fire" : "Hot",
    why: "Test.",
    safety: { level: "good", label: "Fine" },
    ...extra,
  };
}

test("crossing into a high score sends once, not on every tick", () => {
  const now = zonedTimeToUtc(2027, 1, 22, 18, 0);
  const first = planPush({
    now,
    current: current(82),
    hours: [],
    windows: [],
    prefs: {},
    prev: { lastScore: 60, sent: {} },
  });
  assert.equal(first.send, true);
  assert.equal(first.primary.type, "high-score");
  const again = planPush({
    now,
    current: current(84),
    hours: [],
    windows: [],
    prefs: {},
    prev: { lastScore: 82, sent: { highScore: now.toISOString() } },
  });
  assert.equal(again.send, false);
});

test("quiet hours hold a score alert and still send a safety alert", () => {
  const late = zonedTimeToUtc(2027, 1, 22, 23, 30);
  assert.equal(isQuiet(late, { quietEnabled: true, quietStart: "23:00", quietEnd: "08:00" }), true);
  const held = planPush({
    now: late,
    current: current(90),
    hours: [],
    windows: [],
    prefs: { quietEnabled: true, quietStart: "23:00", quietEnd: "08:00" },
    prev: { lastScore: 40, sent: {} },
  });
  assert.equal(held.send, false);
  assert.equal(held.quiet, true);
  const danger = planPush({
    now: late,
    current: current(90, { safety: { level: "stop", label: "Ice." } }),
    hours: [],
    windows: [],
    prefs: { quietEnabled: true, quietStart: "23:00", quietEnd: "08:00" },
    prev: { lastScore: 90, safety: "good", sent: {} },
  });
  assert.equal(danger.send, true);
  assert.equal(danger.primary.type, "safety");
});

test("a disabled spike toggle sends nothing for a ramp", () => {
  const now = zonedTimeToUtc(2027, 1, 22, 15, 0);
  const plan = planPush({
    now,
    current: current(40, { verdict: "Okay" }),
    hours: [{ at: new Date(now.getTime() + 60 * 60000).toISOString(), score: 70, safety: { level: "good" } }],
    windows: [],
    prefs: { spike: false, highScore: false, window: false },
    prev: { lastScore: 40, sent: {} },
  });
  assert.equal(plan.send, false);
});

test("an upcoming ramp is a spike alert", () => {
  const now = zonedTimeToUtc(2027, 1, 22, 15, 0);
  const plan = planPush({
    now,
    current: current(48, { verdict: "Okay" }),
    hours: [{ at: new Date(now.getTime() + 45 * 60000).toISOString(), score: 74, safety: { level: "good" } }],
    windows: [],
    prefs: { highScore: false },
    prev: { lastScore: 48, sent: {} },
  });
  assert.equal(plan.primary.type, "spike");
});
