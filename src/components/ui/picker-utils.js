// Pure value helpers for the app's own date / time / colour pickers (DatePicker, TimePicker,
// DateTimePicker, ColorPicker). They read and write exactly the strings the native inputs used:
//   date            "YYYY-MM-DD"
//   time            "HH:mm"
//   datetime-local  "YYYY-MM-DDTHH:mm"
//   color           "#rrggbb" (lower case)
// No Date objects are involved in the stored values, so there is no time-zone drift.

const pad2 = (n) => String(n).padStart(2, "0");
const pad4 = (n) => String(n).padStart(4, "0");

export function daysInMonth(year, month /* 1-12 */) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** "YYYY-MM-DD" -> { year, month (1-12), day } or null when it is not a real calendar date. */
export function parseDate(value) {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function formatDate({ year, month, day }) {
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
}

/** "HH:mm" (seconds tolerated and dropped) -> { hour, minute } or null. */
export function parseTime(value) {
  if (typeof value !== "string") return null;
  const m = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

export function formatTime({ hour, minute }) {
  return `${pad2(hour)}:${pad2(minute)}`;
}

/** "YYYY-MM-DDTHH:mm" -> { year, month, day, hour, minute } or null. */
export function parseDateTime(value) {
  if (typeof value !== "string") return null;
  const [d, t] = value.trim().split("T");
  const date = parseDate(d || "");
  const time = parseTime(t || "");
  if (!date || !time) return null;
  return { ...date, ...time };
}

export function formatDateTime(parts) {
  return `${formatDate(parts)}T${formatTime(parts)}`;
}

/** Splits a datetime-local value into its date and time strings ("" for a missing half). */
export function splitDateTime(value) {
  const p = parseDateTime(value);
  if (!p) {
    const [d = "", t = ""] = typeof value === "string" ? value.split("T") : [];
    return { date: parseDate(d) ? d : "", time: parseTime(t) ? t.slice(0, 5) : "" };
  }
  return { date: formatDate(p), time: formatTime(p) };
}

/** Adds days to a "YYYY-MM-DD" value (calendar arithmetic, no time zones). */
export function addDays(value, n) {
  const p = parseDate(value);
  if (!p) return value;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + n));
  return formatDate({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}

/** Adds months, clamping the day to the target month's length (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(value, n) {
  const p = parseDate(value);
  if (!p) return value;
  const total = p.year * 12 + (p.month - 1) + n;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return formatDate({ year, month, day: Math.min(p.day, daysInMonth(year, month)) });
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(value) {
  const p = parseDate(value);
  if (!p) return 0;
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
}

/** The 6×7 grid of "YYYY-MM-DD" strings shown for a month, weeks starting on `weekStart`. */
export function monthGrid(year, month, weekStart = 0) {
  const first = formatDate({ year, month, day: 1 });
  const lead = (weekday(first) - weekStart + 7) % 7;
  const start = addDays(first, -lead);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Is `value` ("YYYY-MM-DD…") within [min, max]? Empty bounds are open. Works for date and
 *  datetime-local strings alike because both sort lexically. */
export function inRange(value, min, max) {
  if (!value) return true;
  if (min && value < min) return false;
  if (max && value > max) return false;
  return true;
}

/** Today in the viewer's local calendar, as "YYYY-MM-DD" (what a native date input calls today). */
export function todayValue(now = new Date()) {
  return formatDate({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
export const WEEKDAYS_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
export const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function monthName(month) {
  return MONTHS[month - 1] || "";
}

/** "2026-12-07" -> "7 Dec 2026" (shown on the trigger). */
export function displayDate(value) {
  const p = parseDate(value);
  if (!p) return "";
  return `${p.day} ${MONTHS_SHORT[p.month - 1]} ${p.year}`;
}

/** "2026-12-07" -> "Monday, 7 December 2026" (screen-reader label for a day cell). */
export function longDate(value) {
  const p = parseDate(value);
  if (!p) return "";
  return `${WEEKDAYS_LONG[weekday(value)]}, ${p.day} ${MONTHS[p.month - 1]} ${p.year}`;
}

/** "14:05" -> "14:05" (24-hour, as stored). */
export function displayTime(value) {
  const p = parseTime(value);
  return p ? formatTime(p) : "";
}

export function displayDateTime(value) {
  const { date, time } = splitDateTime(value);
  if (!date) return "";
  return time ? `${displayDate(date)}, ${time}` : displayDate(date);
}

// ─── colour ────────────────────────────────────────────────────────────────────────────────────

/** Accepts "#rgb", "#rrggbb", "rgb", "rrggbb" (any case, surrounding spaces) -> "#rrggbb" or null. */
export function normalizeHex(value) {
  if (typeof value !== "string") return null;
  let s = value.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(s)) s = s.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(s)) return null;
  return `#${s.toLowerCase()}`;
}

export function hexToRgb(hex) {
  const h = normalizeHex(hex);
  if (!h) return null;
  return { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) };
}

export function rgbToHex({ r, g, b }) {
  const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** r,g,b 0-255 -> h 0-360, s 0-1, v 0-1. */
export function rgbToHsv({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToRgb({ h, s, v }) {
  const hh = (((h % 360) + 360) % 360) / 60;
  const c = v * s;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = v - c;
  let rgb;
  if (hh < 1) rgb = [c, x, 0];
  else if (hh < 2) rgb = [x, c, 0];
  else if (hh < 3) rgb = [0, c, x];
  else if (hh < 4) rgb = [0, x, c];
  else if (hh < 5) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return { r: Math.round((rgb[0] + m) * 255), g: Math.round((rgb[1] + m) * 255), b: Math.round((rgb[2] + m) * 255) };
}

export function hexToHsv(hex) {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHsv(rgb) : null;
}

export function hsvToHex(hsv) {
  return rgbToHex(hsvToRgb(hsv));
}

/** Black or white, whichever reads better on the given colour. */
export function contrastInk(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return "#000000";
  const lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return lum > 0.6 ? "#000000" : "#ffffff";
}

/** Builds the event-like object the native input's onChange used to receive, so handlers that read
 *  e.target.value / e.target.name keep working unchanged. */
export function changeEvent(value, { name, id, type } = {}) {
  const target = { value, name, id, type };
  return {
    target,
    currentTarget: target,
    type: "change",
    preventDefault() {},
    stopPropagation() {},
    persist() {},
    isDefaultPrevented: () => false,
    isPropagationStopped: () => false,
  };
}
