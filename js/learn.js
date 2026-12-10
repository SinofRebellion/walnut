import { clamp, finite } from "./util.js";
import { DAY_NAMES } from "./time.js";

export const FACTORS = [
  "weather",
  "campus",
  "local",
  "pro",
  "holiday",
  "payday",
  "news",
  "competition",
  "hospital",
  "friction",
];

export const EMPTY_LEARNING = {
  n: 0,
  factorScale: {},
  factorN: {},
  bucketBias: {},
  bucketN: {},
  globalOffset: 0,
};

const PRIOR_SCALE = 12;
const PRIOR_BUCKET = 12;
const PRIOR_OFFSET = 18;

export function earningsToScore(perHour) {
  const anchors = [
    [8, 22],
    [12, 38],
    [18, 58],
    [24, 76],
    [32, 90],
    [42, 97],
  ];
  if (perHour <= anchors[0][0]) return anchors[0][1];
  const last = anchors[anchors.length - 1];
  if (perHour >= last[0]) return last[1];
  for (let i = 1; i < anchors.length; i++) {
    const [x0, y0] = anchors[i - 1];
    const [x1, y1] = anchors[i];
    if (perHour <= x1) {
      const t = (perHour - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return last[1];
}

export function realizedFromShift(shift) {
  const hours = finite(shift.hours, 0);
  const hasUser = Number.isFinite(shift.userScore);
  const hasPay = Number.isFinite(shift.earnings) && hours >= 0.25;
  const hasOrders = Number.isFinite(shift.orders) && hours >= 0.25;
  if (!hasUser && !hasPay && !hasOrders) return { value: null, weight: 0 };
  if (hasUser && hasPay) {
    const blended =
      0.7 * clamp(shift.userScore, 0, 100) + 0.3 * earningsToScore(shift.earnings / hours);
    return { value: blended, weight: 1 };
  }
  if (hasUser) return { value: clamp(shift.userScore, 0, 100), weight: 1 };
  if (hasPay) return { value: earningsToScore(shift.earnings / hours), weight: 1 };
  const oph = shift.orders / hours;
  const ordersScore = clamp(25 + ((oph - 0.5) / 2.5) * 60, 20, 85);
  return { value: ordersScore, weight: 0.45 };
}

function fitScale(pairs) {
  let sw = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of pairs) {
    const w = p.w;
    sw += w;
    sxx += w * p.x * p.x;
    sxy += w * p.x * p.y;
  }
  if (sw < 0.8 || sxx < 8) return { scale: 1, n: sw };
  const beta = clamp(sxy / sxx, -0.6, 0.6);
  const shrink = sw / (sw + PRIOR_SCALE);
  const scale = clamp(1 + shrink * beta, 0.65, 1.35);
  return { scale, n: sw };
}

function weightedMean(pairs) {
  let sw = 0;
  let sy = 0;
  for (const p of pairs) {
    sw += p.w;
    sy += p.w * p.y;
  }
  if (sw <= 0) return { mean: 0, n: 0 };
  return { mean: sy / sw, n: sw };
}

export function deriveLearning(shifts) {
  const usable = (shifts || []).filter(
    (s) => s && Number.isFinite(s.structural) && Number.isFinite(s.realized) && (s.weight || 0) > 0 && s.components
  );
  if (!usable.length) return { ...EMPTY_LEARNING, factorScale: {}, factorN: {}, bucketBias: {}, bucketN: {} };

  const factorScale = {};
  const factorN = {};
  for (const factor of FACTORS) {
    const pairs = usable.map((s) => ({
      x: finite(s.components[factor], 0),
      y: s.realized - s.structural,
      w: s.weight,
    }));
    const fit = fitScale(pairs);
    factorScale[factor] = Math.round(fit.scale * 1000) / 1000;
    factorN[factor] = Math.round(fit.n * 10) / 10;
  }

  const afterScale = usable.map((s) => {
    let predicted = 0;
    for (const [k, v] of Object.entries(s.components)) {
      const scale = k === "baseline" ? 1 : factorScale[k] ?? 1;
      predicted += Math.round(finite(v) * scale);
    }
    return { ...s, residual: s.realized - predicted };
  });

  const byBucket = new Map();
  for (const s of afterScale) {
    const key = s.bucket || "unknown";
    if (!byBucket.has(key)) byBucket.set(key, []);
    byBucket.get(key).push({ y: s.residual, w: s.weight });
  }
  const bucketBias = {};
  const bucketN = {};
  for (const [key, pairs] of byBucket) {
    const { mean, n } = weightedMean(pairs);
    const shrink = n / (n + PRIOR_BUCKET);
    bucketBias[key] = Math.round(clamp(shrink * mean, -8, 8) * 10) / 10;
    bucketN[key] = Math.round(n * 10) / 10;
  }

  const offsetPairs = afterScale.map((s) => ({
    y: s.residual - (bucketBias[s.bucket] || 0),
    w: s.weight,
  }));
  const offsetMean = weightedMean(offsetPairs);
  const offsetShrink = offsetMean.n / (offsetMean.n + PRIOR_OFFSET);
  const globalOffset = Math.round(clamp(offsetShrink * offsetMean.mean, -8, 8) * 10) / 10;
  const n = Math.round(usable.reduce((sum, s) => sum + s.weight, 0) * 10) / 10;

  return { n, factorScale, factorN, bucketBias, bucketN, globalOffset };
}

export function applyLearning(components, bucket, learning = EMPTY_LEARNING) {
  const scaled = {};
  let sum = 0;
  for (const [k, v] of Object.entries(components)) {
    const scale = k === "baseline" ? 1 : learning.factorScale?.[k] ?? 1;
    const adj = Math.round(finite(v) * scale);
    scaled[k] = adj;
    sum += adj;
  }
  const bucketPoints = Math.round(learning.bucketBias?.[bucket] || 0);
  const offset = Math.round(learning.globalOffset || 0);
  sum += bucketPoints + offset;
  return { scaled, bucketPoints, offset, sum };
}

const FACTOR_WORDS = {
  weather: "Weather",
  campus: "The campus calendar",
  local: "Nearby games",
  pro: "Pro sports",
  holiday: "Holidays",
  payday: "Payday",
  news: "Local news",
  competition: "The competition guess",
  hospital: "Hospital shift changes",
  friction: "Scooter slowdowns",
};

export function explainLearning(learning) {
  const lines = [];
  const n = learning?.n || 0;
  if (n < 1) {
    lines.push("Nothing in the log yet. A shift with your score or your earnings gives the model something to learn.");
    return lines;
  }
  const shown = n === 1 ? "1 shift is" : `${n} shifts are`;
  if (n < 8) {
    lines.push(`${shown} in the log. The score still mostly follows the defaults. It starts leaning on your numbers after about 8 shifts.`);
  } else {
    lines.push(`${shown} in the fit. Your log now moves the score, still pulled toward the defaults so one odd night can't take over.`);
  }
  for (const [k, scale] of Object.entries(learning.factorScale || {})) {
    if (!Number.isFinite(scale) || Math.abs(scale - 1) < 0.08) continue;
    if ((learning.factorN?.[k] || 0) < 3) continue;
    const pct = Math.round(Math.abs(scale - 1) * 100);
    const dir = scale < 1 ? "less" : "more";
    lines.push(`${FACTOR_WORDS[k] || k} counts about ${pct}% ${dir} than the default, from your log.`);
  }
  for (const [bucket, bias] of Object.entries(learning.bucketBias || {})) {
    if (!Number.isFinite(bias) || Math.abs(bias) < 3) continue;
    if ((learning.bucketN?.[bucket] || 0) < 3) continue;
    const [dow, part] = bucket.split("-");
    const day = DAY_NAMES[Number(dow)] || "That slot";
    const dir = bias > 0 ? "higher" : "lower";
    lines.push(`${day} ${part} runs about ${Math.abs(Math.round(bias))} points ${dir} than the default curve.`);
  }
  if (Math.abs(learning.globalOffset || 0) >= 2 && n >= 6) {
    const o = Math.round(learning.globalOffset);
    lines.push(
      o > 0
        ? `Overall your shifts ran hotter than the forecast, so scores are nudged up ${o}.`
        : `Overall your shifts ran cooler than the forecast, so scores are nudged down ${Math.abs(o)}.`
    );
  }
  return lines;
}
