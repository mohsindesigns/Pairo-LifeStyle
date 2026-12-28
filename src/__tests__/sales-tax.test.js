import { describe, it, expect } from "vitest";
import {
  taxWindows, thresholdProgress, evaluateNexus, resolveTaxSettings, cleanStateRule, cleanRegistration, cleanAlertPercent,
  orderUsState, TAX_STATE_CODES, ruleText, defaultRule,
} from "@/lib/salesTax";
import { salesTaxXlsx } from "@/lib/salesTaxXlsx";
import { buildSalesTaxPdf } from "@/lib/salesTaxPdf";

const NOW = new Date("2026-12-28T15:00:00Z");
const TZ = "America/New_York";

let n = 0;
const order = (state, total, date, over = {}) => ({
  _id: `o${++n}`,
  createdAt: new Date(date),
  financials: { total },
  payment: { refundedAmount: 0 },
  shippingAddress: { country: "US", state, city: "X" },
  ...over,
});

describe("rules", () => {
  it("covers 50 states and DC, with no rule for states without sales tax", () => {
    expect(TAX_STATE_CODES).toHaveLength(51);
    expect(TAX_STATE_CODES).not.toContain("PR");
    expect(defaultRule("OR")).toBeNull();
    expect(defaultRule("TX")).toMatchObject({ amount: 500000, transactions: 0, period: "rolling12" });
    expect(defaultRule("NY")).toMatchObject({ amount: 500000, transactions: 100, rule: "and" });
    expect(defaultRule("KY").transactions).toBe(0);
    expect(ruleText(defaultRule("GA"))).toBe("$100,000 or 200 sales");
    expect(ruleText(defaultRule("CT"))).toBe("$100,000 and 200 sales");
  });

  it("measures progress by either or both tests", () => {
    expect(thresholdProgress(50000, 150, { amount: 100000, transactions: 200, rule: "or" })).toBe(0.75);
    expect(thresholdProgress(50000, 150, { amount: 100000, transactions: 200, rule: "and" })).toBe(0.5);
    expect(thresholdProgress(250000, 0, { amount: 500000, transactions: 0, rule: "or" })).toBe(0.5);
  });

  it("finds the state of US orders only", () => {
    expect(orderUsState({ shippingAddress: { country: "US", state: "tx" } })).toBe("TX");
    expect(orderUsState({ shippingAddress: { country: "United States", state: "New York" } })).toBe("NY");
    expect(orderUsState({ shippingAddress: { country: "US", state: "" , city: "Austin" } })).toBe("");
    expect(orderUsState({ shippingAddress: { country: "GB", state: "England" } })).toBeNull();
    expect(orderUsState({ shippingAddress: {}, customer: { ipLocation: { countryCode: "US", state: "Florida" } } })).toBe("FL");
  });
});

describe("windows", () => {
  it("builds the counting windows in the store time zone", () => {
    const w = taxWindows(NOW, TZ);
    expect([w.curYear.first, w.prevYear.first, w.prevYear.last]).toEqual(["2026-01-01", "2025-01-01", "2025-12-31"]);
    expect([w.rolling12.first, w.rolling12.last]).toEqual(["2025-12-29", "2026-12-28"]);
    expect([w.sepDone.first, w.sepDone.last, w.sepNow.first]).toEqual(["2025-10-01", "2026-09-30", "2026-10-01"]);
    const spring = taxWindows(new Date("2026-04-10T15:00:00Z"), TZ);
    expect([spring.sepDone.first, spring.sepDone.last, spring.sepNow.first]).toEqual(["2024-10-01", "2025-09-30", "2025-10-01"]);
  });
});

describe("evaluateNexus", () => {
  const orders = [
    // Georgia: 210 small orders this year → over by number of sales (either test)
    ...Array.from({ length: 210 }, () => order("GA", 50, "2026-06-01T15:00:00Z")),
    // Florida (last year only): 120k this year → register soon, nothing last year
    order("FL", 120000, "2026-03-01T15:00:00Z"),
    // Texas: 420k in last 12 months of 500k → close at 80%
    order("TX", 420000, "2026-02-01T15:00:00Z"),
    // Texas sale 13 months ago doesn't count
    order("TX", 200000, "2025-11-01T15:00:00Z"),
    // New York: 600k but only 2 sales → under (both tests needed)
    order("NY", 300000, "2026-05-01T15:00:00Z"),
    order("NY", 300000, "2026-05-02T15:00:00Z"),
    // California 600k but registered
    order("CA", 600000, "2026-07-01T15:00:00Z"),
    // Oregon: no sales tax
    order("OR", 5000, "2026-07-01T15:00:00Z"),
    // Refund taken off
    order("WA", 120000, "2026-08-01T15:00:00Z", { payment: { refundedAmount: 30000 } }),
    // US order without state, and a foreign order
    order("", 100, "2026-08-01T15:00:00Z"),
    { ...order("England", 9999, "2026-08-01T15:00:00Z"), shippingAddress: { country: "GB", state: "England" } },
  ];
  const settings = resolveTaxSettings({ registrations: { CA: { registered: true, since: "2026-07-15" } } });
  const r = evaluateNexus({ orders, settings, now: NOW, tz: TZ });
  const by = Object.fromEntries(r.states.map((s) => [s.code, s]));

  it("sets each state's status", () => {
    expect(by.GA.status).toBe("over");
    expect(by.GA.orders).toBe(210);
    expect(by.FL.status).toBe("soon");
    expect(by.FL.message).toMatch(/register by Jan 1, 2027/);
    expect(by.TX.status).toBe("close");
    expect(by.TX.net).toBe(420000);
    expect(by.NY.status).toBe("under");
    expect(by.NY.progress).toBeCloseTo(0.02);
    expect(by.CA.status).toBe("registered");
    expect(by.OR.status).toBe("noTax");
    expect(by.WA.net).toBe(90000);
    expect(by.WA.status).toBe("close");
    expect(by.WA.remaining).toBe(10000);
  });

  it("sorts and counts", () => {
    expect(r.states[0].code).toBe("GA");
    expect(r.states[1].code).toBe("FL");
    expect(r.totals).toMatchObject({ over: 1, soon: 1, close: 2, registered: 1, noState12: 1 });
    expect(r.totals.usOrders12).toBe(210 + 1 + 1 + 2 + 1 + 1 + 1 + 1);
  });

  it("uses a staff rule over the built-in one", () => {
    const s = resolveTaxSettings({ states: { TX: { amount: 400000, transactions: 0, rule: "or", period: "rolling12" } }, alertPercent: 90 });
    const r2 = evaluateNexus({ orders, settings: s, now: NOW, tz: TZ });
    const tx = r2.states.find((x) => x.code === "TX");
    expect(tx.custom).toBe(true);
    expect(tx.status).toBe("over");
    expect(r2.alertPercent).toBe(90);
    expect(r2.states.find((x) => x.code === "WA").status).toBe("close"); // 90%
  });

  it("builds the PDF and the Excel file", async () => {
    const pdf = await buildSalesTaxPdf({ ...r, generatedAt: NOW.toISOString() });
    expect(pdf.slice(0, 4).toString()).toBe("%PDF");
    const xlsx = salesTaxXlsx(r);
    expect(xlsx.slice(0, 2).toString()).toBe("PK");
  });
});

describe("settings input", () => {
  it("only accepts valid rules, registrations and warning levels", () => {
    expect(cleanStateRule({ amount: "$100,000", transactions: "200", rule: "and", period: "calendar" }).value).toEqual({ amount: 100000, transactions: 200, rule: "and", period: "calendar" });
    expect(cleanStateRule({ amount: 0, transactions: 0, period: "calendar" }).error).toBeTruthy();
    expect(cleanStateRule({ amount: 5, transactions: 1.5, period: "calendar" }).error).toBeTruthy();
    expect(cleanStateRule({ amount: 5, period: "weekly" }).error).toBeTruthy();
    expect(cleanStateRule({ amount: -1, period: "calendar" }).error).toBeTruthy();
    expect(cleanRegistration({ registered: "yes", since: "2026-01-01" })).toEqual({ registered: false, since: "", note: "" });
    expect(cleanRegistration({ registered: true, since: "2026-02-30", note: "  a\u0000b ", extra: 1 })).toEqual({ registered: true, since: "", note: "a b" });
    expect(cleanAlertPercent(80)).toBe(80);
    expect(cleanAlertPercent(100)).toBeNull();
    expect(cleanAlertPercent("abc")).toBeNull();
  });
});
