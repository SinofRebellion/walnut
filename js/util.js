export const TZ = "America/New_York";
export const HOME = { lat: 39.954, lon: -75.2036, label: "40th & Walnut" };

export function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n));
}

export function finite(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

export function haversineMi(lat1, lon1, lat2, lon2) {
  const R = 3958.7613;
  const p = Math.PI / 180;
  const dlat = (lat2 - lat1) * p;
  const dlon = (lon2 - lon1) * p;
  const a =
    Math.sin(dlat / 2) ** 2 +
    Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(dlon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function distToLineMi(lat, lon, coords) {
  if (!coords?.length) return Infinity;
  let best = Infinity;
  for (let i = 0; i < coords.length; i++) {
    best = Math.min(best, haversineMi(lat, lon, coords[i][1], coords[i][0]));
    if (i === 0) continue;
    for (let k = 1; k <= 4; k++) {
      const t = k / 4;
      const lonx = coords[i - 1][0] * (1 - t) + coords[i][0] * t;
      const latx = coords[i - 1][1] * (1 - t) + coords[i][1] * t;
      best = Math.min(best, haversineMi(lat, lon, latx, lonx));
    }
  }
  return best;
}

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function signed(n) {
  const v = Math.round(n);
  if (v > 0) return `+${v}`;
  if (v < 0) return `−${Math.abs(v)}`;
  return "0";
}
