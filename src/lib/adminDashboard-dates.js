// Calendar-day helpers in a given IANA time zone, shared by the Dashboard (src/lib/adminDashboard.js) and the
// Sales Report (src/lib/salesReport.js). No database imports, so browser code may use them too.

export const DEFAULT_TIME_ZONE = "America/New_York";

const formatters = new Map();
function formatter(tz) {
  if (!formatters.has(tz)) {
    formatters.set(tz, new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }));
  }
  return formatters.get(tz);
}

/** A valid IANA time zone, else the default. */
export function cleanTimeZone(tz) {
  if (typeof tz !== "string" || !tz || tz.length > 64) return DEFAULT_TIME_ZONE;
  try {
    formatter(tz);
    return tz;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

function zoneParts(date, tz = DEFAULT_TIME_ZONE) {
  const p = Object.fromEntries(formatter(tz).formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, min: +p.minute, s: +p.second };
}

// Offset of the zone from UTC at `date`, in ms (negative in the US).
function zoneOffset(date, tz) {
  const p = zoneParts(date, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/** "YYYY-MM-DD" of `date` in the zone. */
export function dayKey(date, tz = DEFAULT_TIME_ZONE) {
  const p = zoneParts(date, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** Midnight (in the zone) starting day "YYYY-MM-DD", as a Date. */
export function dayStart(key, tz = DEFAULT_TIME_ZONE) {
  const [y, m, d] = key.split("-").map(Number);
  let t = Date.UTC(y, m - 1, d);
  for (let i = 0; i < 2; i++) t = Date.UTC(y, m - 1, d) - zoneOffset(new Date(t), tz);
  return new Date(t);
}

/** The day `n` days after "YYYY-MM-DD" (n may be negative). */
export function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

