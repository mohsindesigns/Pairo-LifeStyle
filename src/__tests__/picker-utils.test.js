import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  changeEvent,
  contrastInk,
  daysInMonth,
  displayDate,
  displayDateTime,
  formatDate,
  formatDateTime,
  formatTime,
  hexToHsv,
  hexToRgb,
  hsvToHex,
  inRange,
  monthGrid,
  normalizeHex,
  parseDate,
  parseDateTime,
  parseTime,
  rgbToHex,
  splitDateTime,
  todayValue,
  weekday,
} from "../components/ui/picker-utils";
import { previewKind } from "../components/ui/preview-panel";

describe("date values (native type=date format YYYY-MM-DD)", () => {
  it("parses and formats round-trip", () => {
    expect(parseDate("2026-12-07")).toEqual({ year: 2026, month: 12, day: 7 });
    expect(formatDate({ year: 2026, month: 3, day: 9 })).toBe("2026-03-09");
    expect(formatDate(parseDate("0999-01-31"))).toBe("0999-01-31");
  });
  it("rejects malformed and impossible dates", () => {
    for (const bad of ["", "2026-2-07", "2026-13-01", "2026-02-30", "2025-02-29", "07/12/2026", null, undefined, 20261207]) {
      expect(parseDate(bad)).toBeNull();
    }
    expect(parseDate("2024-02-29")).toEqual({ year: 2024, month: 2, day: 29 });
  });
  it("does calendar arithmetic without time-zone drift", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(addMonths("2026-06-10", 12)).toBe("2027-06-10");
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(weekday("2026-12-07")).toBe(1); // Monday
  });
  it("builds a 6-week month grid starting on the requested weekday", () => {
    const g = monthGrid(2026, 12, 0);
    expect(g).toHaveLength(42);
    expect(g[0]).toBe("2026-11-29"); // Sunday before Tue 1 Dec
    expect(g).toContain("2026-12-31");
    const m = monthGrid(2026, 12, 1);
    expect(m[0]).toBe("2026-11-30"); // Monday
  });
  it("compares against min / max lexically, open when empty", () => {
    expect(inRange("2026-12-07", "2026-12-01", "2026-12-31")).toBe(true);
    expect(inRange("2026-11-30", "2026-12-01", "")).toBe(false);
    expect(inRange("2027-01-01", "", "2026-12-31")).toBe(false);
    expect(inRange("", "2026-12-01", "2026-12-31")).toBe(true);
  });
  it("reports today in local time", () => {
    expect(todayValue(new Date(2026, 11, 7, 23, 59))).toBe("2026-12-07");
  });
  it("formats for display", () => {
    expect(displayDate("2026-12-07")).toBe("7 Dec 2026");
    expect(displayDate("nope")).toBe("");
  });
});

describe("time values (native type=time format HH:mm)", () => {
  it("parses, formats and drops seconds", () => {
    expect(parseTime("09:05")).toEqual({ hour: 9, minute: 5 });
    expect(parseTime("23:59:30")).toEqual({ hour: 23, minute: 59 });
    expect(formatTime({ hour: 7, minute: 0 })).toBe("07:00");
  });
  it("rejects invalid times", () => {
    for (const bad of ["24:00", "12:60", "9:05", "", "ab:cd", null]) expect(parseTime(bad)).toBeNull();
  });
});

describe("datetime-local values (YYYY-MM-DDTHH:mm)", () => {
  it("parses and formats round-trip", () => {
    const p = parseDateTime("2026-12-07T14:30");
    expect(p).toEqual({ year: 2026, month: 12, day: 7, hour: 14, minute: 30 });
    expect(formatDateTime(p)).toBe("2026-12-07T14:30");
    expect(formatDateTime(parseDateTime("2026-12-07T14:30:15"))).toBe("2026-12-07T14:30");
  });
  it("splits partial values", () => {
    expect(splitDateTime("2026-12-07T14:30")).toEqual({ date: "2026-12-07", time: "14:30" });
    expect(splitDateTime("")).toEqual({ date: "", time: "" });
    expect(splitDateTime("2026-12-07")).toEqual({ date: "2026-12-07", time: "" });
    expect(parseDateTime("2026-12-07")).toBeNull();
  });
  it("compares lexically with min", () => {
    expect(inRange("2026-12-07T10:00", "2026-12-07T09:59", "")).toBe(true);
    expect(inRange("2026-12-07T09:00", "2026-12-07T09:59", "")).toBe(false);
  });
  it("formats for display", () => {
    expect(displayDateTime("2026-12-07T08:05")).toBe("7 Dec 2026, 08:05");
  });
});

describe("colour values (native type=color format #rrggbb)", () => {
  it("normalises hex input to lower-case #rrggbb", () => {
    expect(normalizeHex("#ABCDEF")).toBe("#abcdef");
    expect(normalizeHex("abc")).toBe("#aabbcc");
    expect(normalizeHex(" #FfF ")).toBe("#ffffff");
    for (const bad of ["", "#abcd", "#ggg000", "red", null, 123]) expect(normalizeHex(bad)).toBeNull();
  });
  it("converts hex <-> rgb", () => {
    expect(hexToRgb("#4a2e1d")).toEqual({ r: 74, g: 46, b: 29 });
    expect(rgbToHex({ r: 74, g: 46, b: 29 })).toBe("#4a2e1d");
    expect(rgbToHex({ r: 300, g: -4, b: 10.4 })).toBe("#ff000a");
  });
  it("round-trips hex through HSV for every channel extreme", () => {
    for (const hex of ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#4a2e1d", "#2271b1", "#ee3823", "#7f7f7f"]) {
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    }
    expect(hexToHsv("#ff0000")).toEqual({ h: 0, s: 1, v: 1 });
    expect(hsvToHex({ h: 120, s: 1, v: 1 })).toBe("#00ff00");
    expect(hsvToHex({ h: 360, s: 1, v: 1 })).toBe("#ff0000");
  });
  it("picks a readable ink", () => {
    expect(contrastInk("#ffffff")).toBe("#000000");
    expect(contrastInk("#0b1017")).toBe("#ffffff");
  });
});

describe("change events", () => {
  it("mimic the native input's e.target", () => {
    const e = changeEvent("2026-12-07", { name: "deliveryDate", id: "d", type: "date" });
    expect(e.target).toEqual({ value: "2026-12-07", name: "deliveryDate", id: "d", type: "date" });
    expect(e.currentTarget).toBe(e.target);
    expect(() => e.preventDefault()).not.toThrow();
  });
});

describe("preview panel kinds", () => {
  const origin = "https://shop.example";
  it("frames our own pages and API documents", () => {
    expect(previewKind("/blog/hello", { origin })).toBe("frame");
    expect(previewKind("/api/admin/orders/1/refunds/2/receipt", { origin })).toBe("frame");
    expect(previewKind("https://shop.example/x", { origin })).toBe("frame");
  });
  it("shows media from any host directly", () => {
    expect(previewKind("https://res.cloudinary.com/demo/image/upload/v1/a", { origin })).toBe("image");
    expect(previewKind("/uploads/reviews/a.webp", { origin })).toBe("image");
    expect(previewKind("https://cdn.example/clip.mp4?x=1", { origin })).toBe("video");
  });
  it("marks other sites' pages as external", () => {
    expect(previewKind("https://dashboard.stripe.com/payments/pi_1", { origin })).toBe("external");
    expect(previewKind("https://x.example/a", { origin, kind: "frame" })).toBe("frame");
  });
});
